CREATE TABLE public.gst_verification_cache (
  gstin TEXT PRIMARY KEY CHECK (gstin ~ '^[0-9A-Z]{15}$'),
  response JSONB NOT NULL,
  cached_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX idx_gst_verification_cache_expires_at
  ON public.gst_verification_cache(expires_at);

CREATE TABLE public.gst_verification_cache_locks (
  gstin TEXT PRIMARY KEY CHECK (gstin ~ '^[0-9A-Z]{15}$'),
  lock_token UUID NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE public.gst_user_verifications (
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  gstin TEXT NOT NULL CHECK (gstin ~ '^[0-9A-Z]{15}$'),
  response JSONB NOT NULL,
  verified_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, gstin)
);

CREATE TABLE public.gst_verification_usage (
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  gstin TEXT NOT NULL CHECK (gstin ~ '^[0-9A-Z]{15}$'),
  category TEXT NOT NULL CHECK (category IN ('customer', 'supplier')),
  charge_source TEXT NOT NULL CHECK (charge_source IN ('free', 'paid')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'verified')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  verified_at TIMESTAMPTZ,
  PRIMARY KEY (user_id, gstin, category)
);

CREATE INDEX idx_gst_verification_usage_quota
  ON public.gst_verification_usage(user_id, category, charge_source, status);

CREATE TABLE public.gst_verification_credit_balances (
  user_id UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  credits INTEGER NOT NULL DEFAULT 0 CHECK (credits >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE public.gst_verification_credit_purchases (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  razorpay_order_id TEXT NOT NULL UNIQUE,
  razorpay_payment_id TEXT UNIQUE,
  razorpay_signature TEXT,
  amount_paise INTEGER NOT NULL DEFAULT 25000 CHECK (amount_paise = 25000),
  credits INTEGER NOT NULL DEFAULT 250 CHECK (credits = 250),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  paid_at TIMESTAMPTZ
);

CREATE INDEX idx_gst_credit_purchases_user
  ON public.gst_verification_credit_purchases(user_id, created_at DESC);

ALTER TABLE public.gst_verification_cache ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gst_verification_cache_locks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gst_user_verifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gst_verification_usage ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gst_verification_credit_balances ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gst_verification_credit_purchases ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.gst_verification_cache TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.gst_verification_cache_locks TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.gst_user_verifications TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.gst_verification_usage TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.gst_verification_credit_balances TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.gst_verification_credit_purchases TO service_role;

CREATE OR REPLACE FUNCTION public.get_gst_verification_quota(
  p_user_id UUID,
  p_category TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_free_used INTEGER;
  v_paid_credits INTEGER;
BEGIN
  IF p_category NOT IN ('customer', 'supplier') THEN
    RAISE EXCEPTION 'Invalid GST verification category';
  END IF;

  INSERT INTO public.gst_verification_credit_balances(user_id)
  VALUES (p_user_id)
  ON CONFLICT (user_id) DO NOTHING;

  SELECT COUNT(*)::INTEGER
  INTO v_free_used
  FROM public.gst_verification_usage
  WHERE user_id = p_user_id
    AND category = p_category
    AND charge_source = 'free'
    AND status IN ('pending', 'verified');

  SELECT credits
  INTO v_paid_credits
  FROM public.gst_verification_credit_balances
  WHERE user_id = p_user_id;

  RETURN jsonb_build_object(
    'category', p_category,
    'free_limit', 50,
    'free_used', v_free_used,
    'free_remaining', GREATEST(50 - v_free_used, 0),
    'paid_credits', v_paid_credits
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.reserve_gst_verification(
  p_user_id UUID,
  p_gstin TEXT,
  p_category TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_status TEXT;
  v_charge_source TEXT;
  v_created_at TIMESTAMPTZ;
  v_free_used INTEGER;
  v_paid_credits INTEGER;
BEGIN
  IF p_category NOT IN ('customer', 'supplier') THEN
    RAISE EXCEPTION 'Invalid GST verification category';
  END IF;

  INSERT INTO public.gst_verification_credit_balances(user_id)
  VALUES (p_user_id)
  ON CONFLICT (user_id) DO NOTHING;

  PERFORM 1
  FROM public.gst_verification_credit_balances
  WHERE user_id = p_user_id
  FOR UPDATE;

  SELECT status, charge_source, created_at
  INTO v_status, v_charge_source, v_created_at
  FROM public.gst_verification_usage
  WHERE user_id = p_user_id
    AND gstin = p_gstin
    AND category = p_category
  FOR UPDATE;

  IF FOUND AND v_status = 'verified' THEN
    RETURN public.get_gst_verification_quota(p_user_id, p_category)
      || jsonb_build_object(
        'allowed', TRUE,
        'already_verified', TRUE,
        'charge_source', v_charge_source
      );
  END IF;

  IF FOUND AND v_status = 'pending' THEN
    IF v_created_at > NOW() - INTERVAL '2 minutes' THEN
      RETURN public.get_gst_verification_quota(p_user_id, p_category)
        || jsonb_build_object(
          'allowed', FALSE,
          'reason', 'verification_in_progress'
        );
    END IF;

    IF v_charge_source = 'paid' THEN
      UPDATE public.gst_verification_credit_balances
      SET credits = credits + 1,
          updated_at = NOW()
      WHERE user_id = p_user_id;
    END IF;

    DELETE FROM public.gst_verification_usage
    WHERE user_id = p_user_id
      AND gstin = p_gstin
      AND category = p_category;
  END IF;

  SELECT COUNT(*)::INTEGER
  INTO v_free_used
  FROM public.gst_verification_usage
  WHERE user_id = p_user_id
    AND category = p_category
    AND charge_source = 'free'
    AND status IN ('pending', 'verified');

  IF v_free_used < 50 THEN
    v_charge_source := 'free';
  ELSE
    UPDATE public.gst_verification_credit_balances
    SET credits = credits - 1,
        updated_at = NOW()
    WHERE user_id = p_user_id
      AND credits > 0
    RETURNING credits INTO v_paid_credits;

    IF NOT FOUND THEN
      RETURN public.get_gst_verification_quota(p_user_id, p_category)
        || jsonb_build_object(
          'allowed', FALSE,
          'reason', 'verification_credits_exhausted'
        );
    END IF;

    v_charge_source := 'paid';
  END IF;

  INSERT INTO public.gst_verification_usage(user_id, gstin, category, charge_source)
  VALUES (p_user_id, p_gstin, p_category, v_charge_source);

  RETURN public.get_gst_verification_quota(p_user_id, p_category)
    || jsonb_build_object(
      'allowed', TRUE,
      'already_verified', FALSE,
      'charge_source', v_charge_source
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.complete_gst_verification(
  p_user_id UUID,
  p_gstin TEXT,
  p_category TEXT,
  p_response JSONB,
  p_refresh_shared_cache BOOLEAN
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM public.gst_verification_usage
    WHERE user_id = p_user_id
      AND gstin = p_gstin
      AND category = p_category
      AND status IN ('pending', 'verified')
  ) THEN
    RAISE EXCEPTION 'GST verification reservation not found';
  END IF;

  INSERT INTO public.gst_user_verifications(user_id, gstin, response)
  VALUES (p_user_id, p_gstin, p_response)
  ON CONFLICT (user_id, gstin) DO NOTHING;

  UPDATE public.gst_verification_usage
  SET status = 'verified',
      verified_at = COALESCE(verified_at, NOW())
  WHERE user_id = p_user_id
    AND gstin = p_gstin
    AND category = p_category;

  IF p_refresh_shared_cache THEN
    INSERT INTO public.gst_verification_cache(gstin, response, cached_at, expires_at)
    VALUES (p_gstin, p_response, NOW(), NOW() + INTERVAL '30 days')
    ON CONFLICT (gstin) DO UPDATE
    SET response = EXCLUDED.response,
        cached_at = EXCLUDED.cached_at,
        expires_at = EXCLUDED.expires_at;
  END IF;

  RETURN public.get_gst_verification_quota(p_user_id, p_category);
END;
$$;

CREATE OR REPLACE FUNCTION public.cancel_gst_verification(
  p_user_id UUID,
  p_gstin TEXT,
  p_category TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_charge_source TEXT;
  v_status TEXT;
BEGIN
  SELECT charge_source, status
  INTO v_charge_source, v_status
  FROM public.gst_verification_usage
  WHERE user_id = p_user_id
    AND gstin = p_gstin
    AND category = p_category
  FOR UPDATE;

  IF FOUND AND v_status = 'pending' THEN
    DELETE FROM public.gst_verification_usage
    WHERE user_id = p_user_id
      AND gstin = p_gstin
      AND category = p_category;

    IF v_charge_source = 'paid' THEN
      UPDATE public.gst_verification_credit_balances
      SET credits = credits + 1,
          updated_at = NOW()
      WHERE user_id = p_user_id;
    END IF;
  END IF;

  RETURN public.get_gst_verification_quota(p_user_id, p_category);
END;
$$;

CREATE OR REPLACE FUNCTION public.claim_gst_verification_cache_refresh(p_gstin TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_existing_token UUID;
  v_expires_at TIMESTAMPTZ;
  v_lock_token UUID := gen_random_uuid();
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext(p_gstin));

  SELECT lock_token, expires_at
  INTO v_existing_token, v_expires_at
  FROM public.gst_verification_cache_locks
  WHERE gstin = p_gstin
  FOR UPDATE;

  IF FOUND AND v_expires_at > NOW() THEN
    RETURN jsonb_build_object('acquired', FALSE);
  END IF;

  INSERT INTO public.gst_verification_cache_locks(gstin, lock_token, expires_at)
  VALUES (p_gstin, v_lock_token, NOW() + INTERVAL '60 seconds')
  ON CONFLICT (gstin) DO UPDATE
  SET lock_token = EXCLUDED.lock_token,
      expires_at = EXCLUDED.expires_at;

  RETURN jsonb_build_object('acquired', TRUE, 'lock_token', v_lock_token);
END;
$$;

CREATE OR REPLACE FUNCTION public.release_gst_verification_cache_refresh(
  p_gstin TEXT,
  p_lock_token UUID
)
RETURNS VOID
LANGUAGE SQL
SECURITY DEFINER
SET search_path = public
AS $$
  DELETE FROM public.gst_verification_cache_locks
  WHERE gstin = p_gstin
    AND lock_token = p_lock_token;
$$;

CREATE OR REPLACE FUNCTION public.grant_gst_verification_credits(
  p_user_id UUID,
  p_order_id TEXT,
  p_payment_id TEXT,
  p_signature TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_purchase public.gst_verification_credit_purchases%ROWTYPE;
  v_balance INTEGER;
BEGIN
  SELECT *
  INTO v_purchase
  FROM public.gst_verification_credit_purchases
  WHERE user_id = p_user_id
    AND razorpay_order_id = p_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'GST credit purchase not found';
  END IF;

  IF v_purchase.status = 'paid' THEN
    IF v_purchase.razorpay_payment_id <> p_payment_id THEN
      RAISE EXCEPTION 'GST credit purchase was already paid with another payment';
    END IF;
  ELSE
    INSERT INTO public.gst_verification_credit_balances(user_id)
    VALUES (p_user_id)
    ON CONFLICT (user_id) DO NOTHING;

    UPDATE public.gst_verification_credit_balances
    SET credits = credits + v_purchase.credits,
        updated_at = NOW()
    WHERE user_id = p_user_id
    RETURNING credits INTO v_balance;

    UPDATE public.gst_verification_credit_purchases
    SET status = 'paid',
        razorpay_payment_id = p_payment_id,
        razorpay_signature = p_signature,
        paid_at = NOW()
    WHERE id = v_purchase.id;
  END IF;

  SELECT credits
  INTO v_balance
  FROM public.gst_verification_credit_balances
  WHERE user_id = p_user_id;

  RETURN jsonb_build_object(
    'success', TRUE,
    'credits_added', v_purchase.credits,
    'paid_credits', v_balance
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.require_verified_gstin_for_record()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_category TEXT;
  v_gstin TEXT;
BEGIN
  v_category := CASE TG_TABLE_NAME
    WHEN 'customers' THEN 'customer'
    WHEN 'suppliers' THEN 'supplier'
    WHEN 'companies' THEN 'customer'
    ELSE NULL
  END;
  v_gstin := upper(nullif(btrim(NEW.gst_number), ''));

  IF v_gstin IS NULL THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE'
    AND upper(nullif(btrim(OLD.gst_number), '')) IS NOT DISTINCT FROM v_gstin
    AND OLD.user_id = NEW.user_id
  THEN
    RETURN NEW;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.gst_verification_usage
    WHERE user_id = NEW.user_id
      AND gstin = v_gstin
      AND category = v_category
      AND status = 'verified'
  ) THEN
    RAISE EXCEPTION 'Verify GSTIN before saving this record'
      USING ERRCODE = 'check_violation';
  END IF;

  NEW.gst_number := v_gstin;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS customers_require_verified_gstin ON public.customers;
CREATE TRIGGER customers_require_verified_gstin
  BEFORE INSERT OR UPDATE OF gst_number, user_id ON public.customers
  FOR EACH ROW
  EXECUTE FUNCTION public.require_verified_gstin_for_record();

DROP TRIGGER IF EXISTS suppliers_require_verified_gstin ON public.suppliers;
CREATE TRIGGER suppliers_require_verified_gstin
  BEFORE INSERT OR UPDATE OF gst_number, user_id ON public.suppliers
  FOR EACH ROW
  EXECUTE FUNCTION public.require_verified_gstin_for_record();

DROP TRIGGER IF EXISTS companies_require_verified_gstin ON public.companies;
CREATE TRIGGER companies_require_verified_gstin
  BEFORE INSERT OR UPDATE OF gst_number, user_id ON public.companies
  FOR EACH ROW
  EXECUTE FUNCTION public.require_verified_gstin_for_record();

REVOKE ALL ON FUNCTION public.get_gst_verification_quota(UUID, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.reserve_gst_verification(UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.complete_gst_verification(UUID, TEXT, TEXT, JSONB, BOOLEAN) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.cancel_gst_verification(UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.claim_gst_verification_cache_refresh(TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.release_gst_verification_cache_refresh(TEXT, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.grant_gst_verification_credits(UUID, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.get_gst_verification_quota(UUID, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.reserve_gst_verification(UUID, TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.complete_gst_verification(UUID, TEXT, TEXT, JSONB, BOOLEAN) TO service_role;
GRANT EXECUTE ON FUNCTION public.cancel_gst_verification(UUID, TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.claim_gst_verification_cache_refresh(TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.release_gst_verification_cache_refresh(TEXT, UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.grant_gst_verification_credits(UUID, TEXT, TEXT, TEXT) TO service_role;
REVOKE ALL ON FUNCTION public.require_verified_gstin_for_record() FROM PUBLIC, anon, authenticated;
