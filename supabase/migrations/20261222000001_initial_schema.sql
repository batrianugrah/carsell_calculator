-- AutoPrice Pro — Migrasi 001: Skema Dasar 17 Tabel & View Real-Time
-- Mengacu pada: docs/arsitektur-database-supabase-vercel.md & AGENTS.md
-- Catatan:
--   * Semua uang menggunakan NUMERIC(15,2)
--   * Persentase memakai suffix _pct (mis. 5.00 = 5%)
--   * Rasio desimal memakai suffix _rate (mis. 0.0110 = 1,1%)

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- Helper trigger untuk updated_at
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

-- 1. roles
CREATE TABLE public.roles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE CHECK (code IN ('OWNER', 'APPRAISER', 'ADMIN_OPS', 'SALES')),
  name TEXT NOT NULL,
  description TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO public.roles (code, name, description) VALUES
  ('OWNER', 'Pemilik Showroom', 'Akses penuh konfigurasi, HPP, refund leasing, approval diskon, laporan laba, dan audit log.'),
  ('APPRAISER', 'Appraiser / Inspektor', 'Inspeksi unit masuk, Reverse Appraisal, Forward Deal Predictor, komparator pasar, dan draft unit.'),
  ('ADMIN_OPS', 'Admin Operasional', 'Input nota rekondisi, pajak/surat, komisi, dokumen transaksi, dan materi marketing.'),
  ('SALES', 'Sales', 'Katalog READY/BOOKED, harga iklan, batas nego mandiri, simulator cicilan, pengajuan diskon, dan QR unit.')
ON CONFLICT (code) DO NOTHING;

-- 2. users
CREATE TABLE public.users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  auth_user_id UUID NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  role_id UUID NOT NULL REFERENCES public.roles(id),
  full_name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  phone TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TRIGGER trg_users_updated_at
  BEFORE UPDATE ON public.users
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 3. showroom_configs
CREATE TABLE public.showroom_configs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  showroom_name TEXT NOT NULL DEFAULT 'AutoPrice Pro Showroom',
  monthly_fixed_overhead NUMERIC(15,2) NOT NULL DEFAULT 30000000.00 CHECK (monthly_fixed_overhead >= 0),
  average_stock_capacity INTEGER NOT NULL DEFAULT 20 CHECK (average_stock_capacity > 0),
  is_pkp BOOLEAN NOT NULL DEFAULT FALSE,
  ppn_rate NUMERIC(6,4) NOT NULL DEFAULT 0.0000 CHECK (ppn_rate IN (0.0000, 0.0110)),
  target_margin_pct NUMERIC(6,2) NOT NULL DEFAULT 5.00 CHECK (target_margin_pct >= 0 AND target_margin_pct < 100),
  fast_sell_margin_pct NUMERIC(6,2) NOT NULL DEFAULT 3.50 CHECK (fast_sell_margin_pct >= 0 AND fast_sell_margin_pct < 100),
  high_margin_pct NUMERIC(6,2) NOT NULL DEFAULT 7.50 CHECK (high_margin_pct >= 0 AND high_margin_pct < 100),
  clearance_margin_pct NUMERIC(6,2) NOT NULL DEFAULT 1.00 CHECK (clearance_margin_pct >= 0 AND clearance_margin_pct < 100),
  negotiation_buffer_pct NUMERIC(6,2) NOT NULL DEFAULT 3.50 CHECK (negotiation_buffer_pct >= 0 AND negotiation_buffer_pct < 100),
  cost_overrun_threshold_pct NUMERIC(6,2) NOT NULL DEFAULT 115.00 CHECK (cost_overrun_threshold_pct > 100),
  aging_warning_days INTEGER NOT NULL DEFAULT 31 CHECK (aging_warning_days > 0),
  aging_critical_days INTEGER NOT NULL DEFAULT 46 CHECK (aging_critical_days > aging_warning_days),
  aging_liquidation_days INTEGER NOT NULL DEFAULT 61 CHECK (aging_liquidation_days > aging_critical_days),
  rounding_step_amount NUMERIC(15,2) NOT NULL DEFAULT 500000.00 CHECK (rounding_step_amount > 0),
  installment_rounding_step NUMERIC(15,2) NOT NULL DEFAULT 1000.00 CHECK (installment_rounding_step > 0),
  updated_by UUID REFERENCES public.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_pkp_ppn_consistency CHECK (
    (is_pkp = FALSE AND ppn_rate = 0.0000) OR
    (is_pkp = TRUE AND ppn_rate = 0.0110)
  )
);

CREATE TRIGGER trg_showroom_configs_updated_at
  BEFORE UPDATE ON public.showroom_configs
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 4. vehicles
CREATE TABLE public.vehicles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  stock_code TEXT NOT NULL UNIQUE,
  brand TEXT NOT NULL,
  model TEXT NOT NULL,
  variant TEXT,
  year SMALLINT NOT NULL CHECK (year BETWEEN 1980 AND 2100),
  transmission TEXT NOT NULL CHECK (transmission IN ('AT', 'MT', 'CVT', 'DCT', 'AMT')),
  fuel_type TEXT NOT NULL CHECK (fuel_type IN ('BENSIN', 'DIESEL', 'HYBRID', 'EV')),
  color TEXT,
  mileage_km INTEGER NOT NULL DEFAULT 0 CHECK (mileage_km >= 0),
  plate_number TEXT,
  stnk_valid_until DATE,
  bpkb_ready BOOLEAN NOT NULL DEFAULT TRUE,
  status TEXT NOT NULL DEFAULT 'DRAFT'
    CHECK (status IN ('DRAFT', 'RECONDITIONING', 'READY', 'BOOKED', 'SOLD', 'CANCELLED')),
  entry_date DATE NOT NULL DEFAULT CURRENT_DATE,
  ready_date DATE,
  sold_date DATE,
  acquisition_cost NUMERIC(15,2) NOT NULL DEFAULT 0.00 CHECK (acquisition_cost >= 0),
  estimated_recond_cost NUMERIC(15,2) NOT NULL DEFAULT 0.00 CHECK (estimated_recond_cost >= 0),
  estimated_tax_doc_cost NUMERIC(15,2) NOT NULL DEFAULT 0.00 CHECK (estimated_tax_doc_cost >= 0),
  estimated_broker_fee NUMERIC(15,2) NOT NULL DEFAULT 0.00 CHECK (estimated_broker_fee >= 0),
  market_listing_ref NUMERIC(15,2) CHECK (market_listing_ref IS NULL OR market_listing_ref >= 0),
  is_flood_free BOOLEAN NOT NULL DEFAULT TRUE,
  is_accident_free BOOLEAN NOT NULL DEFAULT TRUE,
  public_qr_slug TEXT NOT NULL UNIQUE,
  photo_urls JSONB NOT NULL DEFAULT '[]'::jsonb,
  price_tag_pdf_url TEXT,
  trade_in_group_id UUID,
  notes TEXT,
  created_by UUID REFERENCES public.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_vehicles_status ON public.vehicles(status);
CREATE INDEX idx_vehicles_trade_in_group ON public.vehicles(trade_in_group_id) WHERE trade_in_group_id IS NOT NULL;
CREATE INDEX idx_vehicles_entry_date ON public.vehicles(entry_date);

CREATE TRIGGER trg_vehicles_updated_at
  BEFORE UPDATE ON public.vehicles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 5. acquisition_inspections
CREATE TABLE public.acquisition_inspections (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  vehicle_id UUID NOT NULL REFERENCES public.vehicles(id) ON DELETE CASCADE,
  appraiser_id UUID REFERENCES public.users(id),
  exterior_score SMALLINT CHECK (exterior_score BETWEEN 1 AND 5),
  interior_score SMALLINT CHECK (interior_score BETWEEN 1 AND 5),
  engine_score SMALLINT CHECK (engine_score BETWEEN 1 AND 5),
  chassis_score SMALLINT CHECK (chassis_score BETWEEN 1 AND 5),
  documents_score SMALLINT CHECK (documents_score BETWEEN 1 AND 5),
  is_flood_free BOOLEAN NOT NULL DEFAULT TRUE,
  is_major_accident_free BOOLEAN NOT NULL DEFAULT TRUE,
  estimated_recond_cost NUMERIC(15,2) NOT NULL DEFAULT 0.00 CHECK (estimated_recond_cost >= 0),
  estimated_tax_doc_cost NUMERIC(15,2) NOT NULL DEFAULT 0.00 CHECK (estimated_tax_doc_cost >= 0),
  estimated_holding_cost NUMERIC(15,2) NOT NULL DEFAULT 0.00 CHECK (estimated_holding_cost >= 0),
  risk_reserve_cost NUMERIC(15,2) NOT NULL DEFAULT 0.00 CHECK (risk_reserve_cost >= 0),
  market_net_ref_price NUMERIC(15,2) NOT NULL DEFAULT 0.00 CHECK (market_net_ref_price >= 0),
  max_buying_price NUMERIC(15,2) NOT NULL DEFAULT 0.00 CHECK (max_buying_price >= 0),
  actual_buying_price NUMERIC(15,2) CHECK (actual_buying_price IS NULL OR actual_buying_price >= 0),
  trade_in_flag BOOLEAN NOT NULL DEFAULT FALSE,
  over_allowance_amount NUMERIC(15,2) NOT NULL DEFAULT 0.00 CHECK (over_allowance_amount >= 0),
  notes TEXT,
  inspected_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_acq_inspections_vehicle ON public.acquisition_inspections(vehicle_id);

CREATE TRIGGER trg_acq_inspections_updated_at
  BEFORE UPDATE ON public.acquisition_inspections
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 6. pre_purchase_simulations
CREATE TABLE public.pre_purchase_simulations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  created_by UUID REFERENCES public.users(id),
  title TEXT NOT NULL,
  brand TEXT,
  model TEXT,
  year SMALLINT CHECK (year IS NULL OR year BETWEEN 1980 AND 2100),
  candidate_buying_price NUMERIC(15,2) NOT NULL CHECK (candidate_buying_price >= 0),
  estimated_recond_cost NUMERIC(15,2) NOT NULL DEFAULT 0.00 CHECK (estimated_recond_cost >= 0),
  estimated_tax_doc_cost NUMERIC(15,2) NOT NULL DEFAULT 0.00 CHECK (estimated_tax_doc_cost >= 0),
  estimated_broker_fee NUMERIC(15,2) NOT NULL DEFAULT 0.00 CHECK (estimated_broker_fee >= 0),
  target_holding_days INTEGER NOT NULL DEFAULT 30 CHECK (target_holding_days >= 0),
  daily_holding_rate NUMERIC(15,2) NOT NULL DEFAULT 0.00 CHECK (daily_holding_rate >= 0),
  market_listing_ref NUMERIC(15,2) NOT NULL CHECK (market_listing_ref >= 0),
  is_pkp BOOLEAN NOT NULL DEFAULT FALSE,
  ppn_rate NUMERIC(6,4) NOT NULL DEFAULT 0.0000 CHECK (ppn_rate IN (0.0000, 0.0110)),
  projected_total_hpp NUMERIC(15,2) NOT NULL CHECK (projected_total_hpp >= 0),
  scenarios_json JSONB NOT NULL,
  feasibility_status TEXT NOT NULL CHECK (feasibility_status IN ('GREEN', 'YELLOW', 'RED')),
  converted_vehicle_id UUID REFERENCES public.vehicles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_pre_purchase_created_by ON public.pre_purchase_simulations(created_by);
CREATE INDEX idx_pre_purchase_converted ON public.pre_purchase_simulations(converted_vehicle_id) WHERE converted_vehicle_id IS NOT NULL;

CREATE TRIGGER trg_pre_purchase_updated_at
  BEFORE UPDATE ON public.pre_purchase_simulations
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 7. reconditioning_expenses
CREATE TABLE public.reconditioning_expenses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  vehicle_id UUID NOT NULL REFERENCES public.vehicles(id) ON DELETE CASCADE,
  category TEXT NOT NULL CHECK (category IN ('RECONDITIONING', 'TAX_DOCUMENT', 'BROKER_COMMISSION', 'OTHER')),
  description TEXT NOT NULL,
  vendor_name TEXT,
  amount NUMERIC(15,2) NOT NULL CHECK (amount > 0),
  expense_date DATE NOT NULL DEFAULT CURRENT_DATE,
  receipt_path TEXT,
  recorded_by UUID REFERENCES public.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_recond_expenses_vehicle ON public.reconditioning_expenses(vehicle_id);
CREATE INDEX idx_recond_expenses_category ON public.reconditioning_expenses(vehicle_id, category);

CREATE TRIGGER trg_recond_expenses_updated_at
  BEFORE UPDATE ON public.reconditioning_expenses
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 8. market_comparators
CREATE TABLE public.market_comparators (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  vehicle_id UUID NOT NULL REFERENCES public.vehicles(id) ON DELETE CASCADE,
  source_platform TEXT NOT NULL CHECK (source_platform IN ('OLX', 'MOBIL123', 'CARSOME', 'FB_MARKETPLACE', 'LAINNYA')),
  listing_url TEXT,
  seller_name TEXT,
  listing_price NUMERIC(15,2) NOT NULL CHECK (listing_price > 0),
  mileage_km INTEGER CHECK (mileage_km IS NULL OR mileage_km >= 0),
  year SMALLINT CHECK (year IS NULL OR year BETWEEN 1980 AND 2100),
  notes TEXT,
  captured_by UUID REFERENCES public.users(id),
  captured_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_market_comparators_vehicle ON public.market_comparators(vehicle_id);

-- 9. pricing_snapshots
CREATE TABLE public.pricing_snapshots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  vehicle_id UUID NOT NULL REFERENCES public.vehicles(id) ON DELETE CASCADE,
  acquisition_cost NUMERIC(15,2) NOT NULL CHECK (acquisition_cost >= 0),
  reconditioning_cost NUMERIC(15,2) NOT NULL DEFAULT 0.00 CHECK (reconditioning_cost >= 0),
  tax_doc_cost NUMERIC(15,2) NOT NULL DEFAULT 0.00 CHECK (tax_doc_cost >= 0),
  broker_commission_cost NUMERIC(15,2) NOT NULL DEFAULT 0.00 CHECK (broker_commission_cost >= 0),
  holding_cost NUMERIC(15,2) NOT NULL DEFAULT 0.00 CHECK (holding_cost >= 0),
  stock_age_days INTEGER NOT NULL DEFAULT 0 CHECK (stock_age_days >= 0),
  total_hpp NUMERIC(15,2) GENERATED ALWAYS AS (
    acquisition_cost + reconditioning_cost + tax_doc_cost + broker_commission_cost + holding_cost
  ) STORED,
  is_pkp BOOLEAN NOT NULL DEFAULT FALSE,
  ppn_rate NUMERIC(6,4) NOT NULL DEFAULT 0.0000 CHECK (ppn_rate IN (0.0000, 0.0110)),
  target_margin_pct NUMERIC(6,2) NOT NULL CHECK (target_margin_pct >= 0 AND target_margin_pct < 100),
  negotiation_buffer_pct NUMERIC(6,2) NOT NULL CHECK (negotiation_buffer_pct >= 0 AND negotiation_buffer_pct < 100),
  hard_floor_price NUMERIC(15,2) NOT NULL CHECK (hard_floor_price >= 0),
  target_net_price NUMERIC(15,2) NOT NULL CHECK (target_net_price >= 0),
  listing_price NUMERIC(15,2) NOT NULL CHECK (listing_price >= 0),
  clearance_price NUMERIC(15,2) NOT NULL CHECK (clearance_price >= 0),
  min_autonomous_nego_price NUMERIC(15,2) NOT NULL CHECK (min_autonomous_nego_price >= 0),
  is_current BOOLEAN NOT NULL DEFAULT TRUE,
  override_reason TEXT,
  calculated_by UUID REFERENCES public.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_snapshot_pkp_ppn CHECK (
    (is_pkp = FALSE AND ppn_rate = 0.0000) OR
    (is_pkp = TRUE AND ppn_rate = 0.0110)
  )
);

-- Partial unique index: hanya boleh ada 1 snapshot is_current = TRUE per unit
CREATE UNIQUE INDEX idx_pricing_snapshots_one_current_per_vehicle
  ON public.pricing_snapshots(vehicle_id)
  WHERE is_current = TRUE;

CREATE INDEX idx_pricing_snapshots_vehicle ON public.pricing_snapshots(vehicle_id, created_at DESC);

-- 10. financing_schemes
CREATE TABLE public.financing_schemes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  partner_name TEXT NOT NULL,
  scheme_type TEXT NOT NULL CHECK (scheme_type IN ('CONVENTIONAL', 'SYARIAH')),
  tenor_months INTEGER NOT NULL CHECK (tenor_months > 0),
  min_dp_pct NUMERIC(6,2) NOT NULL CHECK (min_dp_pct >= 0 AND min_dp_pct < 100),
  annual_rate_pct NUMERIC(6,2) NOT NULL CHECK (annual_rate_pct >= 0),
  admin_fee NUMERIC(15,2) NOT NULL DEFAULT 0.00 CHECK (admin_fee >= 0),
  insurance_rate_pct NUMERIC(6,2) NOT NULL DEFAULT 0.00 CHECK (insurance_rate_pct >= 0),
  dealer_refund_fixed NUMERIC(15,2) NOT NULL DEFAULT 0.00 CHECK (dealer_refund_fixed >= 0),
  dealer_refund_pct NUMERIC(6,2) NOT NULL DEFAULT 0.00 CHECK (dealer_refund_pct >= 0 AND dealer_refund_pct < 100),
  max_otr_discount_pct NUMERIC(6,2) NOT NULL DEFAULT 0.00 CHECK (max_otr_discount_pct >= 0 AND max_otr_discount_pct <= 100),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_syariah_zero_refund CHECK (
    scheme_type <> 'SYARIAH' OR (
      dealer_refund_fixed = 0.00 AND
      dealer_refund_pct = 0.00 AND
      max_otr_discount_pct = 0.00
    )
  )
);

CREATE TRIGGER trg_financing_schemes_updated_at
  BEFORE UPDATE ON public.financing_schemes
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 11. negotiation_approvals
CREATE TABLE public.negotiation_approvals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  vehicle_id UUID NOT NULL REFERENCES public.vehicles(id) ON DELETE CASCADE,
  requested_by UUID NOT NULL REFERENCES public.users(id),
  customer_name TEXT NOT NULL,
  customer_phone TEXT,
  offered_price NUMERIC(15,2) NOT NULL CHECK (offered_price > 0),
  target_net_price_snapshot NUMERIC(15,2) NOT NULL CHECK (target_net_price_snapshot >= 0),
  hard_floor_price_snapshot NUMERIC(15,2) NOT NULL CHECK (hard_floor_price_snapshot >= 0),
  payment_method TEXT NOT NULL CHECK (payment_method IN ('CASH', 'CONVENTIONAL', 'SYARIAH')),
  status TEXT NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('AUTO_APPROVED', 'PENDING', 'APPROVED', 'REJECTED', 'EXPIRED')),
  decision_note TEXT,
  decided_by UUID REFERENCES public.users(id),
  decided_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_negotiations_vehicle ON public.negotiation_approvals(vehicle_id);
CREATE INDEX idx_negotiations_status ON public.negotiation_approvals(status);

CREATE TRIGGER trg_negotiations_updated_at
  BEFORE UPDATE ON public.negotiation_approvals
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 12. sales_transactions
CREATE TABLE public.sales_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  transaction_code TEXT NOT NULL UNIQUE,
  vehicle_id UUID NOT NULL REFERENCES public.vehicles(id),
  negotiation_id UUID REFERENCES public.negotiation_approvals(id),
  sales_user_id UUID REFERENCES public.users(id),
  customer_name TEXT NOT NULL,
  customer_phone TEXT,
  payment_method TEXT NOT NULL CHECK (payment_method IN ('CASH', 'CONVENTIONAL', 'SYARIAH')),
  financing_scheme_id UUID REFERENCES public.financing_schemes(id),
  status TEXT NOT NULL DEFAULT 'BOOKED' CHECK (status IN ('BOOKED', 'SOLD', 'CANCELLED')),
  booking_fee NUMERIC(15,2) NOT NULL DEFAULT 0.00 CHECK (booking_fee >= 0),
  deal_price NUMERIC(15,2) NOT NULL CHECK (deal_price > 0),
  otr_price NUMERIC(15,2) CHECK (otr_price IS NULL OR otr_price >= 0),
  ppn_rate NUMERIC(6,4) NOT NULL DEFAULT 0.0000 CHECK (ppn_rate IN (0.0000, 0.0110)),
  ppn_amount NUMERIC(15,2) NOT NULL DEFAULT 0.00 CHECK (ppn_amount >= 0),
  dealer_refund_gross NUMERIC(15,2) NOT NULL DEFAULT 0.00 CHECK (dealer_refund_gross >= 0),
  sales_commission NUMERIC(15,2) NOT NULL DEFAULT 0.00 CHECK (sales_commission >= 0),
  aging_bonus NUMERIC(15,2) NOT NULL DEFAULT 0.00 CHECK (aging_bonus >= 0),
  snapshot_total_hpp NUMERIC(15,2),
  projected_net_profit NUMERIC(15,2),
  trade_in_group_id UUID,
  over_allowance_amount NUMERIC(15,2) NOT NULL DEFAULT 0.00 CHECK (over_allowance_amount >= 0),
  effective_net_profit NUMERIC(15,2),
  booked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  settled_at TIMESTAMPTZ,
  cancelled_at TIMESTAMPTZ,
  cancel_reason TEXT,
  created_by UUID REFERENCES public.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_sales_tx_vehicle ON public.sales_transactions(vehicle_id);
CREATE INDEX idx_sales_tx_status ON public.sales_transactions(status);
CREATE INDEX idx_sales_tx_trade_in_group ON public.sales_transactions(trade_in_group_id) WHERE trade_in_group_id IS NOT NULL;

CREATE TRIGGER trg_sales_tx_updated_at
  BEFORE UPDATE ON public.sales_transactions
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 13. misc_income_entries
CREATE TABLE public.misc_income_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  entry_type TEXT NOT NULL CHECK (entry_type IN ('BOOKING_FORFEITED', 'OTHER')),
  vehicle_id UUID REFERENCES public.vehicles(id) ON DELETE SET NULL,
  transaction_id UUID REFERENCES public.sales_transactions(id) ON DELETE SET NULL,
  amount NUMERIC(15,2) NOT NULL CHECK (amount > 0),
  description TEXT NOT NULL,
  recorded_by UUID REFERENCES public.users(id),
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_misc_income_tx ON public.misc_income_entries(transaction_id);

-- 14. aging_and_cost_alerts
CREATE TABLE public.aging_and_cost_alerts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  vehicle_id UUID NOT NULL REFERENCES public.vehicles(id) ON DELETE CASCADE,
  alert_type TEXT NOT NULL CHECK (alert_type IN ('COST_OVERRUN', 'AGING_WARNING', 'AGING_CRITICAL', 'AGING_LIQUIDATION')),
  severity TEXT NOT NULL CHECK (severity IN ('INFO', 'WARNING', 'CRITICAL')),
  message TEXT NOT NULL,
  metric_value NUMERIC(15,2),
  threshold_value NUMERIC(15,2),
  is_resolved BOOLEAN NOT NULL DEFAULT FALSE,
  resolved_by UUID REFERENCES public.users(id),
  resolved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_alerts_vehicle_unresolved ON public.aging_and_cost_alerts(vehicle_id) WHERE is_resolved = FALSE;

-- 15. marketing_contents
CREATE TABLE public.marketing_contents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  vehicle_id UUID NOT NULL UNIQUE REFERENCES public.vehicles(id) ON DELETE CASCADE,
  olx_draft TEXT,
  mobil123_draft TEXT,
  fb_marketplace_draft TEXT,
  whatsapp_draft TEXT,
  qr_scan_count INTEGER NOT NULL DEFAULT 0 CHECK (qr_scan_count >= 0),
  last_scanned_at TIMESTAMPTZ,
  updated_by UUID REFERENCES public.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TRIGGER trg_marketing_contents_updated_at
  BEFORE UPDATE ON public.marketing_contents
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 16. audit_logs
CREATE TABLE public.audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id UUID REFERENCES public.users(id),
  actor_role TEXT,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id UUID,
  before_data JSONB,
  after_data JSONB,
  ip_address TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_audit_logs_entity ON public.audit_logs(entity_type, entity_id);
CREATE INDEX idx_audit_logs_created_at ON public.audit_logs(created_at DESC);

-- 17. idempotency_keys
CREATE TABLE public.idempotency_keys (
  key TEXT PRIMARY KEY,
  endpoint TEXT NOT NULL,
  request_hash TEXT,
  response_status INTEGER,
  response_body JSONB,
  actor_user_id UUID REFERENCES public.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '24 hours')
);

CREATE INDEX idx_idempotency_expires ON public.idempotency_keys(expires_at);

-- View Real-Time: v_vehicle_live_hpp (wajib security_invoker = true)
CREATE OR REPLACE VIEW public.v_vehicle_live_hpp
WITH (security_invoker = true)
AS
WITH cfg AS (
  SELECT
    monthly_fixed_overhead,
    average_stock_capacity,
    is_pkp,
    ppn_rate,
    cost_overrun_threshold_pct,
    (monthly_fixed_overhead / GREATEST(average_stock_capacity * 30, 1))::NUMERIC(15,2) AS daily_holding_rate
  FROM public.showroom_configs
  ORDER BY updated_at DESC
  LIMIT 1
),
exp AS (
  SELECT
    vehicle_id,
    COALESCE(SUM(amount) FILTER (WHERE category = 'RECONDITIONING'), 0.00)::NUMERIC(15,2) AS reconditioning_cost,
    COALESCE(SUM(amount) FILTER (WHERE category = 'TAX_DOCUMENT'), 0.00)::NUMERIC(15,2) AS tax_doc_cost,
    COALESCE(SUM(amount) FILTER (WHERE category = 'BROKER_COMMISSION'), 0.00)::NUMERIC(15,2) AS broker_commission_cost,
    COALESCE(SUM(amount) FILTER (WHERE category = 'OTHER'), 0.00)::NUMERIC(15,2) AS other_cost
  FROM public.reconditioning_expenses
  GROUP BY vehicle_id
)
SELECT
  v.id AS vehicle_id,
  v.stock_code,
  v.status,
  v.entry_date,
  GREATEST(0, (COALESCE(v.sold_date, CURRENT_DATE) - v.entry_date))::INTEGER AS stock_age_days,
  v.acquisition_cost,
  COALESCE(exp.reconditioning_cost, 0.00)::NUMERIC(15,2) AS actual_recond_cost,
  COALESCE(exp.tax_doc_cost, 0.00)::NUMERIC(15,2) AS actual_tax_doc_cost,
  COALESCE(exp.broker_commission_cost, 0.00)::NUMERIC(15,2) AS actual_broker_fee,
  COALESCE(exp.other_cost, 0.00)::NUMERIC(15,2) AS actual_other_cost,
  COALESCE(cfg.daily_holding_rate, 0.00)::NUMERIC(15,2) AS daily_holding_rate,
  (
    GREATEST(0, (COALESCE(v.sold_date, CURRENT_DATE) - v.entry_date))
    * COALESCE(cfg.daily_holding_rate, 0.00)
  )::NUMERIC(15,2) AS accrued_holding_cost,
  (
    v.acquisition_cost
    + COALESCE(exp.reconditioning_cost, 0.00)
    + COALESCE(exp.tax_doc_cost, 0.00)
    + COALESCE(exp.broker_commission_cost, 0.00)
    + COALESCE(exp.other_cost, 0.00)
    + (
      GREATEST(0, (COALESCE(v.sold_date, CURRENT_DATE) - v.entry_date))
      * COALESCE(cfg.daily_holding_rate, 0.00)
    )
  )::NUMERIC(15,2) AS live_total_hpp,
  (
    v.estimated_recond_cost + v.estimated_tax_doc_cost + v.estimated_broker_fee
  )::NUMERIC(15,2) AS estimated_non_acq_cost,
  (
    COALESCE(exp.reconditioning_cost, 0.00)
    + COALESCE(exp.tax_doc_cost, 0.00)
    + COALESCE(exp.broker_commission_cost, 0.00)
    + COALESCE(exp.other_cost, 0.00)
  )::NUMERIC(15,2) AS actual_non_acq_cost,
  COALESCE(cfg.is_pkp, FALSE) AS is_pkp,
  COALESCE(cfg.ppn_rate, 0.0000) AS ppn_rate
FROM public.vehicles v
LEFT JOIN exp ON exp.vehicle_id = v.id
LEFT JOIN cfg ON TRUE;

-- Seed awal konfigurasi showroom (Non-PKP default sesuai PMK No. 11 Tahun 2025)
INSERT INTO public.showroom_configs (
  showroom_name,
  monthly_fixed_overhead,
  average_stock_capacity,
  is_pkp,
  ppn_rate
)
SELECT 'AutoPrice Pro Showroom', 30000000.00, 20, FALSE, 0.0000
WHERE NOT EXISTS (SELECT 1 FROM public.showroom_configs);
