CREATE OR REPLACE FUNCTION public.record_account_payment(
  p_direction text,
  p_party_name text,
  p_payment_date date,
  p_allocations jsonb,
  p_payment_method text DEFAULT NULL,
  p_reference_number text DEFAULT NULL,
  p_notes text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_payment_id uuid;
  v_allocation jsonb;
  v_document_id uuid;
  v_document_number text;
  v_document_party text;
  v_document_total numeric(12, 2);
  v_amount_paid numeric(12, 2);
  v_amount numeric(12, 2);
  v_total_amount numeric(12, 2) := 0;
  v_allocation_count integer;
  v_unique_document_count integer;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required';
  END IF;

  IF p_direction IS NULL OR p_direction NOT IN ('receipt', 'payment') THEN
    RAISE EXCEPTION 'Payment direction must be receipt or payment';
  END IF;

  IF nullif(trim(p_party_name), '') IS NULL THEN
    RAISE EXCEPTION 'A customer or supplier must be selected';
  END IF;

  IF p_payment_date IS NULL THEN
    RAISE EXCEPTION 'Payment date is required';
  END IF;

  IF p_allocations IS NULL OR jsonb_typeof(p_allocations) <> 'array' THEN
    RAISE EXCEPTION 'Payment allocations must be a list';
  END IF;

  IF jsonb_array_length(p_allocations) = 0 THEN
    RAISE EXCEPTION 'Select at least one invoice or purchase order';
  END IF;

  SELECT count(*), count(DISTINCT value->>'document_id')
  INTO v_allocation_count, v_unique_document_count
  FROM jsonb_array_elements(p_allocations);

  IF v_allocation_count <> v_unique_document_count THEN
    RAISE EXCEPTION 'A document can only be selected once per payment';
  END IF;

  FOR v_allocation IN
    SELECT allocation.value
    FROM jsonb_array_elements(p_allocations) AS allocation(value)
    ORDER BY allocation.value->>'document_id'
  LOOP
    v_document_id := (v_allocation->>'document_id')::uuid;
    v_amount := (v_allocation->>'amount')::numeric;

    IF v_amount IS NULL OR v_amount <= 0 OR round(v_amount, 2) <> v_amount THEN
      RAISE EXCEPTION 'Allocated amounts must be positive and have at most two decimal places';
    END IF;

    IF p_direction = 'receipt' THEN
      SELECT bill_no, customer_name, grand_total, amount_paid
      INTO v_document_number, v_document_party, v_document_total, v_amount_paid
      FROM public.bills
      WHERE id = v_document_id AND user_id = v_user_id
      FOR UPDATE;
    ELSE
      SELECT po_no, supplier_name, grand_total, amount_paid
      INTO v_document_number, v_document_party, v_document_total, v_amount_paid
      FROM public.purchase_orders
      WHERE id = v_document_id AND user_id = v_user_id
      FOR UPDATE;
    END IF;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'An invoice or purchase order was not found for this account';
    END IF;

    IF v_document_party <> trim(p_party_name) THEN
      RAISE EXCEPTION 'All selected documents must belong to the selected company';
    END IF;

    IF v_amount > v_document_total - v_amount_paid THEN
      RAISE EXCEPTION 'Allocated amount exceeds the outstanding balance for %', v_document_number;
    END IF;

    v_total_amount := v_total_amount + v_amount;
  END LOOP;

  IF v_total_amount <= 0 THEN
    RAISE EXCEPTION 'Payment amount must be greater than zero';
  END IF;

  INSERT INTO public.account_payments (
    user_id,
    direction,
    party_name,
    payment_date,
    amount,
    payment_method,
    reference_number,
    notes
  )
  VALUES (
    v_user_id,
    p_direction,
    trim(p_party_name),
    p_payment_date,
    v_total_amount,
    nullif(trim(p_payment_method), ''),
    nullif(trim(p_reference_number), ''),
    nullif(trim(p_notes), '')
  )
  RETURNING id INTO v_payment_id;

  FOR v_allocation IN
    SELECT allocation.value
    FROM jsonb_array_elements(p_allocations) AS allocation(value)
    ORDER BY allocation.value->>'document_id'
  LOOP
    v_document_id := (v_allocation->>'document_id')::uuid;
    v_amount := (v_allocation->>'amount')::numeric;

    IF p_direction = 'receipt' THEN
      SELECT bill_no, grand_total, amount_paid
      INTO v_document_number, v_document_total, v_amount_paid
      FROM public.bills
      WHERE id = v_document_id AND user_id = v_user_id
      FOR UPDATE;

      INSERT INTO public.account_payment_allocations (
        payment_id, user_id, bill_id, document_number, allocated_amount
      )
      VALUES (v_payment_id, v_user_id, v_document_id, v_document_number, v_amount);

      UPDATE public.bills
      SET amount_paid = amount_paid + v_amount,
          payment_status = CASE
            WHEN amount_paid + v_amount >= grand_total THEN 'paid'::public.payment_status
            ELSE 'partially_paid'::public.payment_status
          END,
          payment_confirmed_at = (p_payment_date + time '12:00:00') AT TIME ZONE 'UTC',
          updated_at = now()
      WHERE id = v_document_id AND user_id = v_user_id;
    ELSE
      SELECT po_no, grand_total, amount_paid
      INTO v_document_number, v_document_total, v_amount_paid
      FROM public.purchase_orders
      WHERE id = v_document_id AND user_id = v_user_id
      FOR UPDATE;

      INSERT INTO public.account_payment_allocations (
        payment_id, user_id, purchase_order_id, document_number, allocated_amount
      )
      VALUES (v_payment_id, v_user_id, v_document_id, v_document_number, v_amount);

      UPDATE public.purchase_orders
      SET amount_paid = amount_paid + v_amount,
          payment_status = CASE
            WHEN amount_paid + v_amount >= grand_total THEN 'paid'
            ELSE 'partially_paid'
          END,
          payment_confirmed_at = (p_payment_date + time '12:00:00') AT TIME ZONE 'UTC',
          updated_at = now()
      WHERE id = v_document_id AND user_id = v_user_id;
    END IF;
  END LOOP;

  RETURN v_payment_id;
END;
$$;

REVOKE ALL ON FUNCTION public.record_account_payment(text, text, date, jsonb, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.record_account_payment(text, text, date, jsonb, text, text, text) TO authenticated;
