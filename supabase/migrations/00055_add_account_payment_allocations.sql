ALTER TYPE public.payment_status
ADD VALUE IF NOT EXISTS 'partially_paid';

ALTER TABLE public.bills
ADD COLUMN IF NOT EXISTS amount_paid numeric(12, 2) NOT NULL DEFAULT 0;

UPDATE public.bills
SET amount_paid = CASE WHEN payment_status = 'paid' THEN grand_total ELSE 0 END;

ALTER TABLE public.purchase_orders
ADD COLUMN IF NOT EXISTS amount_paid numeric(12, 2) NOT NULL DEFAULT 0;

UPDATE public.purchase_orders
SET amount_paid = CASE WHEN payment_status = 'paid' THEN grand_total ELSE 0 END;

ALTER TABLE public.purchase_orders
DROP CONSTRAINT IF EXISTS purchase_orders_payment_status_check;

ALTER TABLE public.purchase_orders
ADD CONSTRAINT purchase_orders_payment_status_check
CHECK (payment_status IN ('paid', 'partially_paid', 'unpaid'));

CREATE TABLE public.account_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  direction text NOT NULL CHECK (direction IN ('receipt', 'payment')),
  party_name text NOT NULL,
  payment_date date NOT NULL,
  amount numeric(12, 2) NOT NULL CHECK (amount > 0),
  payment_method text,
  reference_number text,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.account_payment_allocations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id uuid NOT NULL REFERENCES public.account_payments(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  bill_id uuid REFERENCES public.bills(id) ON DELETE RESTRICT,
  purchase_order_id uuid REFERENCES public.purchase_orders(id) ON DELETE RESTRICT,
  document_number text NOT NULL,
  allocated_amount numeric(12, 2) NOT NULL CHECK (allocated_amount > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (bill_id IS NOT NULL AND purchase_order_id IS NULL)
    OR (bill_id IS NULL AND purchase_order_id IS NOT NULL)
  )
);

CREATE INDEX account_payments_user_date_idx
ON public.account_payments(user_id, payment_date DESC, created_at DESC);

CREATE INDEX account_payment_allocations_payment_idx
ON public.account_payment_allocations(payment_id);

CREATE INDEX account_payment_allocations_bill_idx
ON public.account_payment_allocations(bill_id)
WHERE bill_id IS NOT NULL;

CREATE INDEX account_payment_allocations_purchase_order_idx
ON public.account_payment_allocations(purchase_order_id)
WHERE purchase_order_id IS NOT NULL;

ALTER TABLE public.account_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.account_payment_allocations ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users manage their account payments"
ON public.account_payments
FOR ALL TO authenticated
USING (auth.uid() = user_id)
WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users manage their account payment allocations"
ON public.account_payment_allocations
FOR ALL TO authenticated
USING (auth.uid() = user_id)
WITH CHECK (auth.uid() = user_id);
