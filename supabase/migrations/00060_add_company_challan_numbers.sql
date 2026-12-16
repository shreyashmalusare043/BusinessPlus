ALTER TABLE public.bills
  ADD COLUMN IF NOT EXISTS company_challan_no text;

ALTER TABLE public.delivery_challans
  ADD COLUMN IF NOT EXISTS company_challan_no text;
