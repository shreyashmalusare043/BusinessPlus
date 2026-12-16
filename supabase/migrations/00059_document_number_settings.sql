CREATE TABLE public.document_number_settings (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  invoice_mode text NOT NULL DEFAULT 'serial' CHECK (invoice_mode IN ('manual', 'serial')),
  invoice_last_number text,
  challan_mode text NOT NULL DEFAULT 'serial' CHECK (challan_mode IN ('manual', 'serial')),
  challan_last_number text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.document_number_settings ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view own document number settings"
  ON public.document_number_settings FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

CREATE POLICY "Users can insert own document number settings"
  ON public.document_number_settings FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update own document number settings"
  ON public.document_number_settings FOR UPDATE TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);
