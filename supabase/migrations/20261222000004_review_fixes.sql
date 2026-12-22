-- AutoPrice Pro — Migrasi 004: Perbaikan hasil review keamanan & integritas data
--
-- Ringkasan perbaikan:
--   1. showroom_configs dibatasi satu baris (view & RPC selalu membaca konfigurasi yang sama).
--   2. negotiation_approvals: SALES tidak lagi mengakses tabel langsung. Kolom
--      hard_floor_price_snapshot = HPP / (1 - PPN) sehingga membocorkan HPP. Selain itu
--      SALES sebelumnya bisa INSERT dengan status 'AUTO_APPROVED' sendiri via PostgREST.
--      Status & snapshot harga kini ditentukan oleh trigger database, bukan oleh klien.
--   3. pricing_snapshots: rotasi is_current dilakukan trigger agar INSERT oleh ADMIN_OPS
--      tidak gagal di partial unique index dan tetap atomik.
--   4. execute_trade_in_atomic ditulis ulang:
--      - klaim Idempotency-Key di awal (aman terhadap request paralel, endpoint & hash dicek);
--      - role aktor dibaca dari database, bukan dipercaya dari parameter;
--      - ppn_rate dibaca dari showroom_configs (PMK 11/2025), HPP dari v_vehicle_live_hpp;
--      - Unit A wajib berstatus READY;
--      - over-allowance hanya boleh dieksekusi oleh OWNER;
--      - margin guardrail: deal_price < hard_floor_price hanya boleh oleh OWNER.

-- ---------------------------------------------------------------------------
-- 1. showroom_configs: satu baris saja
-- ---------------------------------------------------------------------------
CREATE UNIQUE INDEX IF NOT EXISTS idx_showroom_configs_singleton
  ON public.showroom_configs ((TRUE));

-- ---------------------------------------------------------------------------
-- 2. negotiation_approvals
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS negotiations_select ON public.negotiation_approvals;
DROP POLICY IF EXISTS negotiations_insert ON public.negotiation_approvals;

-- SALES wajib melalui Route Handler /api/v1/negotiations (admin client + DTO terfilter).
CREATE POLICY negotiations_select_owner ON public.negotiation_approvals
  FOR SELECT TO authenticated
  USING (public.current_user_role() = 'OWNER');

CREATE POLICY negotiations_insert_owner ON public.negotiation_approvals
  FOR INSERT TO authenticated
  WITH CHECK (public.current_user_role() = 'OWNER');

CREATE OR REPLACE FUNCTION public.enforce_negotiation_insert()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_target NUMERIC(15,2);
  v_floor NUMERIC(15,2);
  v_actor UUID;
BEGIN
  SELECT ps.target_net_price, ps.hard_floor_price
    INTO v_target, v_floor
  FROM public.pricing_snapshots ps
  WHERE ps.vehicle_id = NEW.vehicle_id
    AND ps.is_current = TRUE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'RESOURCE_NOT_FOUND'
      USING DETAIL = 'Unit belum memiliki snapshot harga aktif.';
  END IF;

  -- Snapshot & status selalu dihitung server, tidak pernah dari input klien.
  NEW.target_net_price_snapshot := v_target;
  NEW.hard_floor_price_snapshot := v_floor;
  NEW.status := CASE WHEN NEW.offered_price >= v_target THEN 'AUTO_APPROVED' ELSE 'PENDING' END;
  NEW.decided_by := NULL;
  NEW.decided_at := NULL;
  NEW.decision_note := NULL;

  -- Bila dipanggil dengan JWT pengguna, requested_by dipaksa = pengguna tersebut.
  IF auth.uid() IS NOT NULL THEN
    v_actor := public.current_app_user_id();
    IF v_actor IS NULL THEN
      RAISE EXCEPTION 'UNAUTHORIZED';
    END IF;
    NEW.requested_by := v_actor;
  END IF;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.enforce_negotiation_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.vehicle_id IS DISTINCT FROM OLD.vehicle_id
     OR NEW.requested_by IS DISTINCT FROM OLD.requested_by
     OR NEW.offered_price IS DISTINCT FROM OLD.offered_price
     OR NEW.target_net_price_snapshot IS DISTINCT FROM OLD.target_net_price_snapshot
     OR NEW.hard_floor_price_snapshot IS DISTINCT FROM OLD.hard_floor_price_snapshot THEN
    RAISE EXCEPTION 'NEGOTIATION_FIELDS_IMMUTABLE'
      USING DETAIL = 'Harga penawaran dan snapshot harga tidak boleh diubah setelah diajukan.';
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF OLD.status <> 'PENDING' THEN
      RAISE EXCEPTION 'NEGOTIATION_ALREADY_DECIDED'
        USING DETAIL = 'Pengajuan diskon ini sudah diputuskan sebelumnya.';
    END IF;
    IF NEW.status NOT IN ('APPROVED', 'REJECTED', 'EXPIRED') THEN
      RAISE EXCEPTION 'NEGOTIATION_INVALID_TRANSITION';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_negotiations_enforce_insert ON public.negotiation_approvals;
CREATE TRIGGER trg_negotiations_enforce_insert
  BEFORE INSERT ON public.negotiation_approvals
  FOR EACH ROW EXECUTE FUNCTION public.enforce_negotiation_insert();

DROP TRIGGER IF EXISTS trg_negotiations_enforce_update ON public.negotiation_approvals;
CREATE TRIGGER trg_negotiations_enforce_update
  BEFORE UPDATE ON public.negotiation_approvals
  FOR EACH ROW EXECUTE FUNCTION public.enforce_negotiation_update();

-- ---------------------------------------------------------------------------
-- 3. pricing_snapshots: rotasi is_current secara atomik
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rotate_current_pricing_snapshot()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.is_current THEN
    -- Serialisasi kalkulasi paralel untuk unit yang sama.
    PERFORM 1 FROM public.vehicles WHERE id = NEW.vehicle_id FOR UPDATE;

    UPDATE public.pricing_snapshots
    SET is_current = FALSE
    WHERE vehicle_id = NEW.vehicle_id
      AND is_current = TRUE;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_pricing_snapshots_rotate_current ON public.pricing_snapshots;
CREATE TRIGGER trg_pricing_snapshots_rotate_current
  BEFORE INSERT ON public.pricing_snapshots
  FOR EACH ROW EXECUTE FUNCTION public.rotate_current_pricing_snapshot();

-- Fungsi trigger tidak perlu dapat dipanggil sebagai RPC.
REVOKE ALL ON FUNCTION public.enforce_negotiation_insert() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.enforce_negotiation_update() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.rotate_current_pricing_snapshot() FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. execute_trade_in_atomic (tulis ulang)
-- ---------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.execute_trade_in_atomic(
  TEXT, UUID, TEXT, UUID, TEXT, TEXT, TEXT, NUMERIC, NUMERIC, NUMERIC, NUMERIC, NUMERIC,
  TEXT, TEXT, TEXT, TEXT, SMALLINT, TEXT, TEXT, INTEGER, TEXT, NUMERIC, NUMERIC, BOOLEAN, UUID, NUMERIC, UUID
);

CREATE OR REPLACE FUNCTION public.execute_trade_in_atomic(
  p_idempotency_key TEXT,
  p_request_hash TEXT,
  p_actor_user_id UUID,
  p_unit_a_vehicle_id UUID,
  p_customer_name TEXT,
  p_customer_phone TEXT,
  p_payment_method TEXT,
  p_deal_price_a NUMERIC(15,2),
  p_sales_commission NUMERIC(15,2),
  p_aging_bonus NUMERIC(15,2),
  p_unit_b_stock_code TEXT,
  p_unit_b_brand TEXT,
  p_unit_b_model TEXT,
  p_unit_b_variant TEXT,
  p_unit_b_year SMALLINT,
  p_unit_b_transmission TEXT,
  p_unit_b_fuel_type TEXT,
  p_unit_b_mileage_km INTEGER,
  p_unit_b_public_qr_slug TEXT,
  p_unit_b_actual_buy_price NUMERIC(15,2),
  p_unit_b_max_buy_price NUMERIC(15,2),
  p_owner_approved_overallowance BOOLEAN DEFAULT FALSE,
  p_financing_scheme_id UUID DEFAULT NULL,
  p_dealer_refund_gross NUMERIC(15,2) DEFAULT 0.00,
  p_sales_user_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  c_endpoint CONSTANT TEXT := '/api/v1/transactions/trade-in';
  v_actor_role TEXT;
  v_claimed_key TEXT;
  v_existing_endpoint TEXT;
  v_existing_hash TEXT;
  v_existing_response JSONB;
  v_unit_a public.vehicles%ROWTYPE;
  v_ppn_rate NUMERIC(6,4);
  v_total_hpp_a NUMERIC(15,2);
  v_hard_floor_a NUMERIC(15,2);
  v_refund NUMERIC(15,2);
  v_trade_in_group_id UUID := gen_random_uuid();
  v_unit_b_id UUID;
  v_transaction_id UUID;
  v_transaction_code TEXT;
  v_ppn_amount NUMERIC(15,2);
  v_over_allowance NUMERIC(15,2);
  v_profit_a NUMERIC(15,2);
  v_effective_profit NUMERIC(15,2);
  v_result JSONB;
BEGIN
  IF p_idempotency_key IS NULL OR btrim(p_idempotency_key) = '' THEN
    RAISE EXCEPTION 'IDEMPOTENCY_KEY_REQUIRED';
  END IF;

  -- Role aktor dibaca dari database (tidak dipercaya dari parameter).
  SELECT r.code INTO v_actor_role
  FROM public.users u
  JOIN public.roles r ON r.id = u.role_id
  WHERE u.id = p_actor_user_id
    AND u.is_active = TRUE;

  IF v_actor_role IS NULL OR v_actor_role NOT IN ('OWNER', 'ADMIN_OPS') THEN
    RAISE EXCEPTION 'FORBIDDEN_FIELD_ACCESS';
  END IF;

  -- Klaim Idempotency-Key lebih dulu. Request paralel dengan key sama akan menunggu
  -- di sini hingga transaksi pertama selesai, lalu menerima respons yang tersimpan.
  INSERT INTO public.idempotency_keys (key, endpoint, request_hash, actor_user_id)
  VALUES (p_idempotency_key, c_endpoint, p_request_hash, p_actor_user_id)
  ON CONFLICT (key) DO NOTHING
  RETURNING key INTO v_claimed_key;

  IF v_claimed_key IS NULL THEN
    SELECT endpoint, request_hash, response_body
      INTO v_existing_endpoint, v_existing_hash, v_existing_response
    FROM public.idempotency_keys
    WHERE key = p_idempotency_key
    FOR UPDATE;

    IF v_existing_endpoint <> c_endpoint
       OR v_existing_hash IS DISTINCT FROM p_request_hash THEN
      RAISE EXCEPTION 'IDEMPOTENCY_KEY_REUSED'
        USING DETAIL = 'Idempotency-Key sudah dipakai untuk permintaan lain.';
    END IF;

    IF v_existing_response IS NULL THEN
      RAISE EXCEPTION 'IDEMPOTENCY_IN_PROGRESS';
    END IF;

    RETURN v_existing_response;
  END IF;

  IF p_payment_method NOT IN ('CASH', 'CONVENTIONAL', 'SYARIAH') THEN
    RAISE EXCEPTION 'VALIDATION_ERROR'
      USING DETAIL = 'Metode pembayaran tidak dikenal.';
  END IF;

  -- Kunci Unit A agar tidak terjadi double-sell.
  SELECT * INTO v_unit_a
  FROM public.vehicles
  WHERE id = p_unit_a_vehicle_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'RESOURCE_NOT_FOUND';
  END IF;

  -- Hanya unit READY. Unit BOOKED memiliki transaksi booking aktif yang harus
  -- diselesaikan/dibatalkan terlebih dahulu agar tidak terjadi catatan ganda.
  IF v_unit_a.status <> 'READY' THEN
    RAISE EXCEPTION 'VEHICLE_ALREADY_LOCKED'
      USING DETAIL = format('Status Unit A saat ini %s, harus READY.', v_unit_a.status);
  END IF;

  -- PPN dari konfigurasi showroom (PMK No. 11 Tahun 2025): 0.011 jika PKP, 0 jika tidak.
  SELECT CASE WHEN is_pkp THEN ppn_rate ELSE 0.0000 END
    INTO v_ppn_rate
  FROM public.showroom_configs
  LIMIT 1;

  IF v_ppn_rate IS NULL THEN
    RAISE EXCEPTION 'RESOURCE_NOT_FOUND'
      USING DETAIL = 'Konfigurasi showroom belum diisi.';
  END IF;

  -- HPP riil Unit A pada hari penjualan.
  SELECT live_total_hpp INTO v_total_hpp_a
  FROM public.v_vehicle_live_hpp
  WHERE vehicle_id = p_unit_a_vehicle_id;

  SELECT hard_floor_price INTO v_hard_floor_a
  FROM public.pricing_snapshots
  WHERE vehicle_id = p_unit_a_vehicle_id
    AND is_current = TRUE;

  IF v_hard_floor_a IS NULL THEN
    RAISE EXCEPTION 'RESOURCE_NOT_FOUND'
      USING DETAIL = 'Unit A belum memiliki snapshot harga aktif.';
  END IF;

  IF p_deal_price_a < v_hard_floor_a AND v_actor_role <> 'OWNER' THEN
    RAISE EXCEPTION 'MARGIN_BELOW_GUARDRAIL'
      USING DETAIL = 'Harga deal Unit A di bawah hard floor; wajib dieksekusi OWNER.';
  END IF;

  -- Over-allowance Unit B wajib otorisasi OWNER.
  v_over_allowance := GREATEST(0.00, p_unit_b_actual_buy_price - p_unit_b_max_buy_price);
  IF v_over_allowance > 0.00
     AND (NOT COALESCE(p_owner_approved_overallowance, FALSE) OR v_actor_role <> 'OWNER') THEN
    RAISE EXCEPTION 'TRADE_IN_OVERALLOWANCE';
  END IF;

  -- Kredit Syariah: tidak ada dealer refund (anti double pricing).
  v_refund := CASE WHEN p_payment_method = 'SYARIAH' THEN 0.00
                   ELSE COALESCE(p_dealer_refund_gross, 0.00) END;

  -- PPN penjualan Unit A tetap dari FULL deal_price Unit A.
  v_ppn_amount := ROUND(p_deal_price_a * v_ppn_rate, 2);

  v_profit_a := p_deal_price_a - v_ppn_amount - v_total_hpp_a + v_refund
                - COALESCE(p_sales_commission, 0.00) - COALESCE(p_aging_bonus, 0.00);
  v_effective_profit := v_profit_a - v_over_allowance;

  -- 1. Unit B (DRAFT)
  INSERT INTO public.vehicles (
    stock_code, brand, model, variant, year, transmission, fuel_type, mileage_km,
    status, entry_date, acquisition_cost, public_qr_slug, trade_in_group_id, created_by
  ) VALUES (
    p_unit_b_stock_code, p_unit_b_brand, p_unit_b_model, p_unit_b_variant, p_unit_b_year,
    p_unit_b_transmission, p_unit_b_fuel_type, p_unit_b_mileage_km,
    'DRAFT', CURRENT_DATE, p_unit_b_actual_buy_price, p_unit_b_public_qr_slug,
    v_trade_in_group_id, p_actor_user_id
  )
  RETURNING id INTO v_unit_b_id;

  INSERT INTO public.acquisition_inspections (
    vehicle_id, appraiser_id, max_buying_price, actual_buying_price, trade_in_flag, over_allowance_amount
  ) VALUES (
    v_unit_b_id, p_actor_user_id, p_unit_b_max_buy_price, p_unit_b_actual_buy_price, TRUE, v_over_allowance
  );

  -- 2. Unit A -> SOLD
  UPDATE public.vehicles
  SET status = 'SOLD',
      sold_date = CURRENT_DATE,
      trade_in_group_id = v_trade_in_group_id
  WHERE id = p_unit_a_vehicle_id;

  -- 3. Transaksi penjualan Unit A (snapshot laba immutable)
  v_transaction_code := 'TRD-' || to_char(NOW(), 'YYYYMMDDHH24MISS') || '-' || substr(v_trade_in_group_id::text, 1, 8);

  INSERT INTO public.sales_transactions (
    transaction_code, vehicle_id, sales_user_id, customer_name, customer_phone,
    payment_method, financing_scheme_id, status, deal_price, otr_price,
    ppn_rate, ppn_amount, dealer_refund_gross, sales_commission, aging_bonus,
    snapshot_total_hpp, projected_net_profit, trade_in_group_id, over_allowance_amount,
    effective_net_profit, settled_at, created_by
  ) VALUES (
    v_transaction_code, p_unit_a_vehicle_id, p_sales_user_id, p_customer_name, p_customer_phone,
    p_payment_method, p_financing_scheme_id, 'SOLD', p_deal_price_a, p_deal_price_a,
    v_ppn_rate, v_ppn_amount, v_refund, COALESCE(p_sales_commission, 0.00), COALESCE(p_aging_bonus, 0.00),
    v_total_hpp_a, v_profit_a, v_trade_in_group_id, v_over_allowance,
    v_effective_profit, NOW(), p_actor_user_id
  )
  RETURNING id INTO v_transaction_id;

  -- 4. Audit log
  INSERT INTO public.audit_logs (actor_user_id, actor_role, action, entity_type, entity_id, after_data)
  VALUES (
    p_actor_user_id, v_actor_role, 'EXECUTE_TRADE_IN_ATOMIC', 'sales_transactions', v_transaction_id,
    jsonb_build_object(
      'trade_in_group_id', v_trade_in_group_id,
      'unit_a_vehicle_id', p_unit_a_vehicle_id,
      'unit_b_vehicle_id', v_unit_b_id,
      'deal_price_a', p_deal_price_a,
      'ppn_rate', v_ppn_rate,
      'ppn_amount', v_ppn_amount,
      'snapshot_total_hpp_a', v_total_hpp_a,
      'over_allowance_amount', v_over_allowance,
      'profit_a', v_profit_a,
      'effective_net_profit', v_effective_profit
    )
  );

  v_result := jsonb_build_object(
    'trade_in_group_id', v_trade_in_group_id,
    'transaction_id', v_transaction_id,
    'transaction_code', v_transaction_code,
    'unit_a_vehicle_id', p_unit_a_vehicle_id,
    'unit_a_status', 'SOLD',
    'unit_b_vehicle_id', v_unit_b_id,
    'unit_b_status', 'DRAFT',
    'ppn_amount', v_ppn_amount,
    'over_allowance_amount', v_over_allowance,
    'profit_a', v_profit_a,
    'effective_net_profit', v_effective_profit
  );

  UPDATE public.idempotency_keys
  SET response_status = 201,
      response_body = v_result
  WHERE key = p_idempotency_key;

  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.execute_trade_in_atomic(
  TEXT, TEXT, UUID, UUID, TEXT, TEXT, TEXT, NUMERIC, NUMERIC, NUMERIC,
  TEXT, TEXT, TEXT, TEXT, SMALLINT, TEXT, TEXT, INTEGER, TEXT, NUMERIC, NUMERIC,
  BOOLEAN, UUID, NUMERIC, UUID
) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.execute_trade_in_atomic(
  TEXT, TEXT, UUID, UUID, TEXT, TEXT, TEXT, NUMERIC, NUMERIC, NUMERIC,
  TEXT, TEXT, TEXT, TEXT, SMALLINT, TEXT, TEXT, INTEGER, TEXT, NUMERIC, NUMERIC,
  BOOLEAN, UUID, NUMERIC, UUID
) TO service_role;
