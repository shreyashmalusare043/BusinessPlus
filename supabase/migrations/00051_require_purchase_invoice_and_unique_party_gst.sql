CREATE TABLE public.party_gst_registry (
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  gst_number text NOT NULL,
  party_type text NOT NULL CHECK (party_type IN ('customers', 'suppliers')),
  party_id uuid NOT NULL,
  PRIMARY KEY (user_id, gst_number)
);

ALTER TABLE public.party_gst_registry ENABLE ROW LEVEL SECURITY;

INSERT INTO public.party_gst_registry (user_id, gst_number, party_type, party_id)
SELECT DISTINCT ON (user_id, gst_number) user_id, gst_number, party_type, party_id
FROM (
  SELECT user_id, upper(btrim(gst_number)) AS gst_number, 'customers' AS party_type, id AS party_id
  FROM public.customers
  WHERE nullif(btrim(gst_number), '') IS NOT NULL
  UNION ALL
  SELECT user_id, upper(btrim(gst_number)) AS gst_number, 'suppliers' AS party_type, id AS party_id
  FROM public.suppliers
  WHERE nullif(btrim(gst_number), '') IS NOT NULL
) AS parties
ORDER BY user_id, gst_number, party_type, party_id
ON CONFLICT (user_id, gst_number) DO NOTHING;

CREATE OR REPLACE FUNCTION public.enforce_unique_party_gst_number()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  duplicate_exists boolean;
BEGIN
  IF TG_OP = 'DELETE' THEN
    DELETE FROM public.party_gst_registry
    WHERE user_id = OLD.user_id
      AND gst_number = upper(nullif(btrim(OLD.gst_number), ''))
      AND party_type = TG_TABLE_NAME
      AND party_id = OLD.id;
    RETURN OLD;
  END IF;

  NEW.gst_number := upper(nullif(btrim(NEW.gst_number), ''));

  IF NEW.gst_number IS NULL THEN
    IF TG_OP = 'UPDATE' THEN
      DELETE FROM public.party_gst_registry
      WHERE user_id = OLD.user_id
        AND gst_number = upper(nullif(btrim(OLD.gst_number), ''))
        AND party_type = TG_TABLE_NAME
        AND party_id = OLD.id;
    END IF;
    RETURN NEW;
  END IF;

  IF TG_TABLE_NAME = 'customers' THEN
    SELECT EXISTS (
      SELECT 1
      FROM public.customers
      WHERE user_id = NEW.user_id
        AND upper(btrim(gst_number)) = NEW.gst_number
        AND id <> NEW.id
      UNION ALL
      SELECT 1
      FROM public.suppliers
      WHERE user_id = NEW.user_id
        AND upper(btrim(gst_number)) = NEW.gst_number
    ) INTO duplicate_exists;
  ELSE
    SELECT EXISTS (
      SELECT 1
      FROM public.suppliers
      WHERE user_id = NEW.user_id
        AND upper(btrim(gst_number)) = NEW.gst_number
        AND id <> NEW.id
      UNION ALL
      SELECT 1
      FROM public.customers
      WHERE user_id = NEW.user_id
        AND upper(btrim(gst_number)) = NEW.gst_number
    ) INTO duplicate_exists;
  END IF;

  IF duplicate_exists THEN
    RAISE EXCEPTION 'GST number % is already registered to another customer or supplier', NEW.gst_number
      USING ERRCODE = '23505';
  END IF;

  IF TG_OP = 'UPDATE'
    AND OLD.user_id = NEW.user_id
    AND upper(nullif(btrim(OLD.gst_number), '')) = NEW.gst_number THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    DELETE FROM public.party_gst_registry
    WHERE user_id = OLD.user_id
      AND gst_number = upper(nullif(btrim(OLD.gst_number), ''))
      AND party_type = TG_TABLE_NAME
      AND party_id = OLD.id;
  END IF;

  INSERT INTO public.party_gst_registry (user_id, gst_number, party_type, party_id)
  VALUES (NEW.user_id, NEW.gst_number, TG_TABLE_NAME, NEW.id);

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS customers_unique_gst_number ON public.customers;
CREATE TRIGGER customers_unique_gst_number
  BEFORE INSERT OR UPDATE OF gst_number, user_id ON public.customers
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_unique_party_gst_number();

DROP TRIGGER IF EXISTS suppliers_unique_gst_number ON public.suppliers;
CREATE TRIGGER suppliers_unique_gst_number
  BEFORE INSERT OR UPDATE OF gst_number, user_id ON public.suppliers
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_unique_party_gst_number();

DROP TRIGGER IF EXISTS customers_release_gst_number ON public.customers;
CREATE TRIGGER customers_release_gst_number
  AFTER DELETE ON public.customers
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_unique_party_gst_number();

DROP TRIGGER IF EXISTS suppliers_release_gst_number ON public.suppliers;
CREATE TRIGGER suppliers_release_gst_number
  AFTER DELETE ON public.suppliers
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_unique_party_gst_number();

ALTER TABLE public.purchase_orders
  ADD CONSTRAINT purchase_orders_invoice_no_required
  CHECK (invoice_no IS NOT NULL AND btrim(invoice_no) <> '') NOT VALID;
