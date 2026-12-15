CREATE TABLE IF NOT EXISTS public.work_order_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  work_order_id uuid NOT NULL REFERENCES public.work_orders(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  item_name text NOT NULL,
  quantity_ordered numeric(10,2) NOT NULL CHECK (quantity_ordered >= 0),
  quantity_returned numeric(10,2) NOT NULL DEFAULT 0
    CHECK (quantity_returned >= 0 AND quantity_returned <= quantity_ordered),
  rate_per_piece numeric(10,2) NOT NULL DEFAULT 0 CHECK (rate_per_piece >= 0),
  total_value numeric(15,2) NOT NULL DEFAULT 0 CHECK (total_value >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (work_order_id, id)
);

CREATE INDEX IF NOT EXISTS idx_work_order_items_work_order
  ON public.work_order_items(work_order_id);

ALTER TABLE public.work_order_items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view own work order items" ON public.work_order_items;
CREATE POLICY "Users can view own work order items"
  ON public.work_order_items FOR SELECT
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can create own work order items" ON public.work_order_items;
CREATE POLICY "Users can create own work order items"
  ON public.work_order_items FOR INSERT
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can update own work order items" ON public.work_order_items;
CREATE POLICY "Users can update own work order items"
  ON public.work_order_items FOR UPDATE
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can delete own work order items" ON public.work_order_items;
CREATE POLICY "Users can delete own work order items"
  ON public.work_order_items FOR DELETE
  USING (auth.uid() = user_id);

INSERT INTO public.work_order_items (
  work_order_id,
  user_id,
  item_name,
  quantity_ordered,
  quantity_returned,
  rate_per_piece,
  total_value
)
SELECT
  wo.id,
  wo.user_id,
  COALESCE(NULLIF(BTRIM(wo.job_name), ''), 'Item'),
  GREATEST(COALESCE(wo.quantity_ordered, 0), 0),
  LEAST(GREATEST(COALESCE(wo.quantity_returned, 0), 0), GREATEST(COALESCE(wo.quantity_ordered, 0), 0)),
  GREATEST(COALESCE(wo.rate_per_piece, 0), 0),
  GREATEST(COALESCE(wo.total_value, 0), 0)
FROM public.work_orders wo
WHERE NOT EXISTS (
  SELECT 1
  FROM public.work_order_items item
  WHERE item.work_order_id = wo.id
);

ALTER TABLE public.work_logs
  ADD COLUMN IF NOT EXISTS work_order_item_id uuid;

ALTER TABLE public.work_logs
  DROP CONSTRAINT IF EXISTS work_logs_work_order_item_id_fkey;

ALTER TABLE public.work_logs
  DROP CONSTRAINT IF EXISTS work_logs_work_order_item_order_fkey;

ALTER TABLE public.work_logs
  ADD CONSTRAINT work_logs_work_order_item_order_fkey
  FOREIGN KEY (work_order_id, work_order_item_id)
  REFERENCES public.work_order_items(work_order_id, id)
  ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_work_logs_work_order_item
  ON public.work_logs(work_order_item_id);

UPDATE public.work_logs wl
SET work_order_item_id = item.id
FROM public.work_order_items item
WHERE wl.work_order_id = item.work_order_id
  AND wl.work_order_item_id IS NULL;

CREATE OR REPLACE FUNCTION public.sync_work_order_item_totals()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  linked_work_order_id uuid;
BEGIN
  IF TG_OP = 'DELETE' THEN
    linked_work_order_id := OLD.work_order_id;
  ELSE
    linked_work_order_id := NEW.work_order_id;
  END IF;

  UPDATE public.work_orders wo
  SET
    job_name = totals.first_item_name,
    rate_per_piece = CASE
      WHEN totals.total_quantity > 0 THEN totals.total_value / totals.total_quantity
      ELSE 0
    END,
    quantity_ordered = totals.total_quantity,
    quantity_returned = totals.total_returned,
    total_value = totals.total_value
  FROM (
    SELECT
      (ARRAY_AGG(item_name ORDER BY created_at, id))[1] AS first_item_name,
      COALESCE(SUM(quantity_ordered), 0) AS total_quantity,
      COALESCE(SUM(quantity_returned), 0) AS total_returned,
      COALESCE(SUM(total_value), 0) AS total_value
    FROM public.work_order_items
    WHERE work_order_id = linked_work_order_id
  ) totals
  WHERE wo.id = linked_work_order_id;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS sync_work_order_item_totals ON public.work_order_items;
CREATE TRIGGER sync_work_order_item_totals
  AFTER INSERT OR UPDATE OR DELETE ON public.work_order_items
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_work_order_item_totals();

CREATE OR REPLACE VIEW public.work_order_items_with_progress
WITH (security_invoker = true)
AS
SELECT
  item.*,
  COALESCE(progress.quantity_completed, 0) AS quantity_completed,
  item.quantity_ordered - COALESCE(progress.quantity_completed, 0) AS quantity_pending
FROM public.work_order_items item
LEFT JOIN LATERAL (
  SELECT COALESCE(SUM(setup_progress.quantity_completed), 0) AS quantity_completed
  FROM (
    SELECT
      CASE
        WHEN logs.setup_number IS NULL THEN SUM(logs.quantity_completed)
        ELSE MAX(logs.quantity_completed)
      END AS quantity_completed
    FROM public.work_logs logs
    WHERE logs.work_order_item_id = item.id
    GROUP BY logs.setup_number
  ) setup_progress
) progress ON true;

CREATE OR REPLACE FUNCTION public.calculate_work_order_completed_quantity(work_order_id_param uuid)
RETURNS numeric
LANGUAGE sql
STABLE
AS $$
  SELECT COALESCE(SUM(item_progress.quantity_completed), 0)
  FROM public.work_order_items_with_progress item_progress
  WHERE item_progress.work_order_id = work_order_id_param;
$$;

CREATE OR REPLACE FUNCTION public.update_work_order_status()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  total_completed numeric;
  order_quantity numeric;
  order_status text;
  linked_work_order_id uuid;
  completed_setups integer;
BEGIN
  IF TG_OP = 'DELETE' THEN
    linked_work_order_id := OLD.work_order_id;
  ELSE
    linked_work_order_id := NEW.work_order_id;
  END IF;

  SELECT quantity_ordered, status
  INTO order_quantity, order_status
  FROM public.work_orders
  WHERE id = linked_work_order_id;

  IF NOT FOUND THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;

  total_completed := public.calculate_work_order_completed_quantity(linked_work_order_id);

  SELECT COUNT(DISTINCT setup_number)
  INTO completed_setups
  FROM public.work_logs
  WHERE work_order_id = linked_work_order_id
    AND setup_number IS NOT NULL
    AND quantity_completed > 0;

  UPDATE public.work_orders
  SET setup_completed = completed_setups
  WHERE id = linked_work_order_id;

  IF total_completed >= order_quantity AND order_quantity > 0 THEN
    UPDATE public.work_orders
    SET status = 'completed', completion_date = CURRENT_DATE
    WHERE id = linked_work_order_id AND status != 'completed';
  ELSIF total_completed > 0 AND order_status = 'pending' THEN
    UPDATE public.work_orders
    SET status = 'in_progress'
    WHERE id = linked_work_order_id;
  END IF;

  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trigger_update_work_order_status ON public.work_logs;
CREATE TRIGGER trigger_update_work_order_status
  AFTER INSERT OR UPDATE OF quantity_completed, setup_number, work_order_id, work_order_item_id OR DELETE
  ON public.work_logs
  FOR EACH ROW
  EXECUTE FUNCTION public.update_work_order_status();

DROP VIEW IF EXISTS public.work_orders_with_progress;
CREATE VIEW public.work_orders_with_progress AS
SELECT
  wo.*,
  COALESCE(SUM(item_progress.quantity_completed), 0) AS quantity_completed,
  wo.quantity_ordered - COALESCE(SUM(item_progress.quantity_completed), 0) AS quantity_pending
FROM public.work_orders wo
LEFT JOIN public.work_order_items_with_progress item_progress
  ON item_progress.work_order_id = wo.id
GROUP BY wo.id;

CREATE OR REPLACE FUNCTION public.replace_work_order_items(
  p_work_order_id uuid,
  p_items jsonb
)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  item_record record;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.work_orders
    WHERE id = p_work_order_id AND user_id = auth.uid()
  ) THEN
    RAISE EXCEPTION 'Work order not found or access denied';
  END IF;

  IF jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'At least one work order item is required';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.work_order_items item
    WHERE item.work_order_id = p_work_order_id
      AND NOT EXISTS (
        SELECT 1
        FROM jsonb_array_elements(p_items) entry
        WHERE entry->>'id' = item.id::text
      )
      AND EXISTS (
        SELECT 1 FROM public.work_logs log
        WHERE log.work_order_item_id = item.id
      )
  ) THEN
    RAISE EXCEPTION 'An item with work tracking history cannot be removed';
  END IF;

  FOR item_record IN
    SELECT *
    FROM jsonb_to_recordset(p_items) AS item(
      id uuid,
      item_name text,
      quantity_ordered numeric,
      quantity_returned numeric,
      rate_per_piece numeric,
      total_value numeric
    )
  LOOP
    IF NULLIF(BTRIM(item_record.item_name), '') IS NULL
      OR item_record.quantity_ordered IS NULL
      OR item_record.quantity_ordered < 0
      OR item_record.quantity_returned IS NULL
      OR item_record.quantity_returned < 0
      OR item_record.quantity_returned > item_record.quantity_ordered
      OR item_record.rate_per_piece IS NULL
      OR item_record.rate_per_piece < 0
      OR item_record.total_value IS NULL
      OR item_record.total_value < 0
    THEN
      RAISE EXCEPTION 'Invalid work order item details';
    END IF;

    IF item_record.id IS NULL THEN
      INSERT INTO public.work_order_items (
        work_order_id, user_id, item_name, quantity_ordered, quantity_returned, rate_per_piece, total_value
      )
      VALUES (
        p_work_order_id, auth.uid(), BTRIM(item_record.item_name), item_record.quantity_ordered,
        item_record.quantity_returned, item_record.rate_per_piece, item_record.total_value
      );
    ELSE
      IF EXISTS (
        SELECT 1
        FROM public.work_order_items_with_progress progress
        WHERE progress.id = item_record.id
          AND progress.work_order_id = p_work_order_id
          AND progress.quantity_completed > item_record.quantity_ordered
      ) THEN
        RAISE EXCEPTION 'Item quantity cannot be lower than its completed quantity';
      END IF;

      UPDATE public.work_order_items
      SET
        item_name = BTRIM(item_record.item_name),
        quantity_ordered = item_record.quantity_ordered,
        quantity_returned = item_record.quantity_returned,
        rate_per_piece = item_record.rate_per_piece,
        total_value = item_record.total_value,
        updated_at = now()
      WHERE id = item_record.id
        AND work_order_id = p_work_order_id;

      IF NOT FOUND THEN
        RAISE EXCEPTION 'Work order item not found';
      END IF;
    END IF;
  END LOOP;

  DELETE FROM public.work_order_items item
  WHERE item.work_order_id = p_work_order_id
    AND NOT EXISTS (
      SELECT 1
      FROM jsonb_array_elements(p_items) entry
      WHERE entry->>'id' = item.id::text
    );
END;
$$;

NOTIFY pgrst, 'reload schema';
