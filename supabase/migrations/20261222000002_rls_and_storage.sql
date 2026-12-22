-- AutoPrice Pro — Migrasi 002: Row Level Security (RLS) & Storage Buckets
-- Guardrail keras: Role SALES dilarang keras membaca HPP, acquisition_cost,
-- holding_cost, komisi makelar, dealer_refund_*, atau projected_net_profit.

-- Helper functions untuk kebijakan RLS
CREATE OR REPLACE FUNCTION public.current_app_user_id()
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT u.id
  FROM public.users u
  WHERE u.auth_user_id = auth.uid()
    AND u.is_active = TRUE
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.current_user_role()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT r.code
  FROM public.users u
  JOIN public.roles r ON r.id = u.role_id
  WHERE u.auth_user_id = auth.uid()
    AND u.is_active = TRUE
  LIMIT 1;
$$;

-- Aktifkan RLS di seluruh 17 tabel
ALTER TABLE public.roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.showroom_configs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vehicles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.acquisition_inspections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pre_purchase_simulations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reconditioning_expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.market_comparators ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pricing_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.financing_schemes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.negotiation_approvals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sales_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.misc_income_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.aging_and_cost_alerts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marketing_contents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.idempotency_keys ENABLE ROW LEVEL SECURITY;

-- roles: user terautentikasi bisa membaca daftar role
CREATE POLICY roles_select_authenticated ON public.roles
  FOR SELECT TO authenticated
  USING (TRUE);

-- users: baca profil sendiri atau OWNER baca semua; tulis khusus OWNER
CREATE POLICY users_select_self_or_owner ON public.users
  FOR SELECT TO authenticated
  USING (auth_user_id = auth.uid() OR public.current_user_role() = 'OWNER');

CREATE POLICY users_manage_owner ON public.users
  FOR ALL TO authenticated
  USING (public.current_user_role() = 'OWNER')
  WITH CHECK (public.current_user_role() = 'OWNER');

-- showroom_configs: OWNER penuh; APPRAISER & ADMIN_OPS hanya baca
CREATE POLICY showroom_configs_select_non_sales ON public.showroom_configs
  FOR SELECT TO authenticated
  USING (public.current_user_role() IN ('OWNER', 'APPRAISER', 'ADMIN_OPS'));

CREATE POLICY showroom_configs_manage_owner ON public.showroom_configs
  FOR ALL TO authenticated
  USING (public.current_user_role() = 'OWNER')
  WITH CHECK (public.current_user_role() = 'OWNER');

-- vehicles: SALES hanya bisa lewat Route Handler / DTO terfilter agar acquisition_cost tidak bocor.
-- Policy langsung ke tabel dibatasi untuk OWNER, APPRAISER, ADMIN_OPS.
CREATE POLICY vehicles_select_non_sales ON public.vehicles
  FOR SELECT TO authenticated
  USING (public.current_user_role() IN ('OWNER', 'APPRAISER', 'ADMIN_OPS'));

CREATE POLICY vehicles_insert_staff ON public.vehicles
  FOR INSERT TO authenticated
  WITH CHECK (public.current_user_role() IN ('OWNER', 'APPRAISER', 'ADMIN_OPS'));

CREATE POLICY vehicles_update_staff ON public.vehicles
  FOR UPDATE TO authenticated
  USING (public.current_user_role() IN ('OWNER', 'APPRAISER', 'ADMIN_OPS'))
  WITH CHECK (public.current_user_role() IN ('OWNER', 'APPRAISER', 'ADMIN_OPS'));

CREATE POLICY vehicles_delete_owner ON public.vehicles
  FOR DELETE TO authenticated
  USING (public.current_user_role() = 'OWNER');

-- acquisition_inspections: khusus OWNER, APPRAISER, ADMIN_OPS
CREATE POLICY acq_inspections_select ON public.acquisition_inspections
  FOR SELECT TO authenticated
  USING (public.current_user_role() IN ('OWNER', 'APPRAISER', 'ADMIN_OPS'));

CREATE POLICY acq_inspections_write ON public.acquisition_inspections
  FOR ALL TO authenticated
  USING (public.current_user_role() IN ('OWNER', 'APPRAISER'))
  WITH CHECK (public.current_user_role() IN ('OWNER', 'APPRAISER'));

-- pre_purchase_simulations: khusus OWNER & APPRAISER (ADMIN_OPS baca untuk konversi stok)
CREATE POLICY pre_purchase_select ON public.pre_purchase_simulations
  FOR SELECT TO authenticated
  USING (public.current_user_role() IN ('OWNER', 'APPRAISER', 'ADMIN_OPS'));

CREATE POLICY pre_purchase_write ON public.pre_purchase_simulations
  FOR ALL TO authenticated
  USING (public.current_user_role() IN ('OWNER', 'APPRAISER'))
  WITH CHECK (public.current_user_role() IN ('OWNER', 'APPRAISER'));

-- reconditioning_expenses: DILARANG untuk SALES
CREATE POLICY recond_expenses_select ON public.reconditioning_expenses
  FOR SELECT TO authenticated
  USING (public.current_user_role() IN ('OWNER', 'ADMIN_OPS', 'APPRAISER'));

CREATE POLICY recond_expenses_write ON public.reconditioning_expenses
  FOR ALL TO authenticated
  USING (public.current_user_role() IN ('OWNER', 'ADMIN_OPS'))
  WITH CHECK (public.current_user_role() IN ('OWNER', 'ADMIN_OPS'));

-- market_comparators: OWNER, APPRAISER, ADMIN_OPS
CREATE POLICY market_comparators_select ON public.market_comparators
  FOR SELECT TO authenticated
  USING (public.current_user_role() IN ('OWNER', 'APPRAISER', 'ADMIN_OPS'));

CREATE POLICY market_comparators_write ON public.market_comparators
  FOR ALL TO authenticated
  USING (public.current_user_role() IN ('OWNER', 'APPRAISER'))
  WITH CHECK (public.current_user_role() IN ('OWNER', 'APPRAISER'));

-- pricing_snapshots: DILARANG untuk SALES (SALES wajib lewat GET /api/v1/vehicles/[id]/pricing/current)
CREATE POLICY pricing_snapshots_select_non_sales ON public.pricing_snapshots
  FOR SELECT TO authenticated
  USING (public.current_user_role() IN ('OWNER', 'ADMIN_OPS', 'APPRAISER'));

CREATE POLICY pricing_snapshots_write ON public.pricing_snapshots
  FOR INSERT TO authenticated
  WITH CHECK (public.current_user_role() IN ('OWNER', 'ADMIN_OPS'));

CREATE POLICY pricing_snapshots_update_owner ON public.pricing_snapshots
  FOR UPDATE TO authenticated
  USING (public.current_user_role() = 'OWNER')
  WITH CHECK (public.current_user_role() = 'OWNER');

-- financing_schemes: DILARANG langsung ke SALES karena memuat dealer_refund_*
CREATE POLICY financing_schemes_select_non_sales ON public.financing_schemes
  FOR SELECT TO authenticated
  USING (public.current_user_role() IN ('OWNER', 'APPRAISER', 'ADMIN_OPS'));

CREATE POLICY financing_schemes_manage_owner ON public.financing_schemes
  FOR ALL TO authenticated
  USING (public.current_user_role() = 'OWNER')
  WITH CHECK (public.current_user_role() = 'OWNER');

-- negotiation_approvals: OWNER penuh; SALES hanya milik sendiri (melalui Route Handler juga difilter)
CREATE POLICY negotiations_select ON public.negotiation_approvals
  FOR SELECT TO authenticated
  USING (
    public.current_user_role() = 'OWNER'
    OR (public.current_user_role() = 'SALES' AND requested_by = public.current_app_user_id())
  );

CREATE POLICY negotiations_insert ON public.negotiation_approvals
  FOR INSERT TO authenticated
  WITH CHECK (public.current_user_role() IN ('OWNER', 'SALES'));

CREATE POLICY negotiations_update_owner ON public.negotiation_approvals
  FOR UPDATE TO authenticated
  USING (public.current_user_role() = 'OWNER')
  WITH CHECK (public.current_user_role() = 'OWNER');

-- sales_transactions: DILARANG langsung ke SALES karena memuat dealer_refund_gross, snapshot_total_hpp, projected_net_profit
CREATE POLICY sales_tx_select_non_sales ON public.sales_transactions
  FOR SELECT TO authenticated
  USING (public.current_user_role() IN ('OWNER', 'ADMIN_OPS'));

CREATE POLICY sales_tx_write ON public.sales_transactions
  FOR ALL TO authenticated
  USING (public.current_user_role() IN ('OWNER', 'ADMIN_OPS'))
  WITH CHECK (public.current_user_role() IN ('OWNER', 'ADMIN_OPS'));

-- misc_income_entries: khusus OWNER & ADMIN_OPS
CREATE POLICY misc_income_select ON public.misc_income_entries
  FOR SELECT TO authenticated
  USING (public.current_user_role() IN ('OWNER', 'ADMIN_OPS'));

CREATE POLICY misc_income_write ON public.misc_income_entries
  FOR ALL TO authenticated
  USING (public.current_user_role() IN ('OWNER', 'ADMIN_OPS'))
  WITH CHECK (public.current_user_role() IN ('OWNER', 'ADMIN_OPS'));

-- aging_and_cost_alerts: khusus OWNER, ADMIN_OPS, APPRAISER
CREATE POLICY alerts_select ON public.aging_and_cost_alerts
  FOR SELECT TO authenticated
  USING (public.current_user_role() IN ('OWNER', 'ADMIN_OPS', 'APPRAISER'));

CREATE POLICY alerts_manage ON public.aging_and_cost_alerts
  FOR ALL TO authenticated
  USING (public.current_user_role() IN ('OWNER', 'ADMIN_OPS'))
  WITH CHECK (public.current_user_role() IN ('OWNER', 'ADMIN_OPS'));

-- marketing_contents: semua staff terautentikasi boleh baca; tulis OWNER/ADMIN_OPS
CREATE POLICY marketing_select ON public.marketing_contents
  FOR SELECT TO authenticated
  USING (public.current_user_role() IN ('OWNER', 'APPRAISER', 'ADMIN_OPS', 'SALES'));

CREATE POLICY marketing_write ON public.marketing_contents
  FOR ALL TO authenticated
  USING (public.current_user_role() IN ('OWNER', 'ADMIN_OPS'))
  WITH CHECK (public.current_user_role() IN ('OWNER', 'ADMIN_OPS'));

-- audit_logs: hanya OWNER boleh membaca; penulisan dilakukan oleh server/service_role
CREATE POLICY audit_logs_select_owner ON public.audit_logs
  FOR SELECT TO authenticated
  USING (public.current_user_role() = 'OWNER');

-- idempotency_keys: tidak diekspos ke client (hanya service_role / server-side admin client)
CREATE POLICY idempotency_deny_client ON public.idempotency_keys
  FOR ALL TO authenticated
  USING (FALSE)
  WITH CHECK (FALSE);

-- Storage Buckets
INSERT INTO storage.buckets (id, name, public)
VALUES
  ('vehicle-photos', 'vehicle-photos', TRUE),
  ('price-tags', 'price-tags', TRUE),
  ('expense-receipts', 'expense-receipts', FALSE)
ON CONFLICT (id) DO NOTHING;

-- Storage Policies: vehicle-photos & price-tags (publik read, write OWNER/ADMIN_OPS/APPRAISER)
CREATE POLICY storage_public_photos_read ON storage.objects
  FOR SELECT TO public
  USING (bucket_id IN ('vehicle-photos', 'price-tags'));

CREATE POLICY storage_public_photos_write ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id IN ('vehicle-photos', 'price-tags')
    AND public.current_user_role() IN ('OWNER', 'ADMIN_OPS', 'APPRAISER')
  );

-- Storage Policies: expense-receipts (privat khusus OWNER & ADMIN_OPS)
CREATE POLICY storage_receipts_read ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'expense-receipts'
    AND public.current_user_role() IN ('OWNER', 'ADMIN_OPS')
  );

CREATE POLICY storage_receipts_write ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'expense-receipts'
    AND public.current_user_role() IN ('OWNER', 'ADMIN_OPS')
  );
