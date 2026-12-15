ALTER TABLE public.material_inventory_movements
  ADD COLUMN IF NOT EXISTS inventory_category TEXT
    CHECK (inventory_category IN ('purchase', 'sales', 'job_work', 'other'));

UPDATE public.material_inventory_movements
SET inventory_category = CASE
  WHEN movement_type = 'in' THEN 'purchase'
  ELSE 'sales'
END
WHERE inventory_category IS NULL;

CREATE OR REPLACE FUNCTION public.set_material_inventory_category()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.inventory_category IS NULL THEN
    NEW.inventory_category := CASE
      WHEN NEW.movement_type = 'in' THEN 'purchase'
      ELSE 'sales'
    END;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS material_inventory_category_default
  ON public.material_inventory_movements;

CREATE TRIGGER material_inventory_category_default
  BEFORE INSERT OR UPDATE OF movement_type, inventory_category
  ON public.material_inventory_movements
  FOR EACH ROW
  EXECUTE FUNCTION public.set_material_inventory_category();

ALTER TABLE public.material_inventory_movements
  ALTER COLUMN inventory_category SET NOT NULL;

CREATE INDEX IF NOT EXISTS idx_material_inventory_user_category_party
  ON public.material_inventory_movements(user_id, inventory_category, party_name);

NOTIFY pgrst, 'reload schema';
