ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS admin_premium_access boolean NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION public.prevent_self_subscription_changes()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF auth.uid() IS NULL OR auth.uid() <> OLD.id OR public.is_admin(auth.uid()) THEN
    RETURN NEW;
  END IF;

  IF ROW(
    NEW.subscription_plan,
    NEW.subscription_status,
    NEW.subscription_start_date,
    NEW.subscription_end_date,
    NEW.admin_premium_access
  ) IS DISTINCT FROM ROW(
    OLD.subscription_plan,
    OLD.subscription_status,
    OLD.subscription_start_date,
    OLD.subscription_end_date,
    OLD.admin_premium_access
  ) THEN
    RAISE EXCEPTION 'Only an administrator can change subscription access'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS prevent_self_subscription_changes ON public.profiles;
CREATE TRIGGER prevent_self_subscription_changes
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_self_subscription_changes();

CREATE OR REPLACE FUNCTION public.set_admin_premium_access(
  p_user_id uuid,
  p_enabled boolean
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Only administrators can change premium access'
      USING ERRCODE = '42501';
  END IF;

  IF p_user_id = auth.uid() THEN
    RAISE EXCEPTION 'Administrators already have full access';
  END IF;

  UPDATE public.profiles
  SET admin_premium_access = p_enabled,
      updated_at = now()
  WHERE id = p_user_id
    AND role = 'user';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Regular user not found';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.set_admin_premium_access(uuid, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.set_admin_premium_access(uuid, boolean) TO authenticated;
