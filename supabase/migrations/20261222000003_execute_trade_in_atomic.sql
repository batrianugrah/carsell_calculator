-- AutoPrice Pro — Migrasi 003: RPC Atomik Trade-In
-- HANYA boleh dieksekusi oleh service_role melalui server-side Route Handler
-- POST /api/v1/transactions/trade-in yang sudah memvalidasi Idempotency-Key & RBAC.

CREATE OR REPLACE FUNCTION public.execute_trade_in_atomic(
  p_idempotency_key TEXT,
  p_actor_user_id UUID,
  p_actor_role TEXT,
  p_unit_a_vehicle_id UUID,
  p_customer_name TEXT,
  p_customer_phone TEXT,
  p_payment_method TEXT,
  p_deal_price_a NUMERIC(15,2),
  p_ppn_rate NUMERIC(6,4),
  p_sales_commission NUMERIC(15,2),
  p_aging_bonus NUMERIC(15,2),
  p_snapshot_total_hpp_a NUMERIC(15,2),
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
  v_existing_response JSONB;
  v_unit_a public.vehicles%ROWTYPE;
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
    RAISE EXCEPTION 'IDEMPOTENCY_KEY_REQUIRED' USING ERRCODE = 'P0001';
  END IF;

  -- Cek apakah idempotency key sudah pernah diproses
  SELECT response_body INTO v_existing_response
  FROM public.idempotency_keys
  WHERE key = p_idempotency_key
    AND endpoint = '/api/v1/transactions/trade-in';

  IF FOUND AND v_existing_response IS NOT NULL THEN
    RETURN v_existing_response;
  END IF;

  -- Kunci baris Unit A agar tidak terjadi race condition / double-sell
  SELECT * INTO v_unit_a
  FROM public.vehicles
  WHERE id = p_unit_a_vehicle_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'RESOURCE_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;

  IF v_unit_a.status IN ('SOLD', 'CANCELLED') THEN
    RAISE EXCEPTION 'VEHICLE_ALREADY_LOCKED' USING ERRCODE = 'P0003';
  END IF;

  -- Hitung Over-Allowance Unit B
  v_over_allowance := GREATEST(0.00, p_unit_b_actual_buy_price - p_unit_b_max_buy_price);
  IF v_over_allowance > 0.00 AND NOT COALESCE(p_owner_approved_overallowance, FALSE) THEN
    RAISE EXCEPTION 'TRADE_IN_OVERALLOWANCE' USING ERRCODE = 'P0004';
  END IF;

  -- PPN penjualan Unit A tetap dihitung dari FULL deal_price Unit A
  v_ppn_amount := ROUND(p_deal_price_a * p_ppn_rate, 2);

  -- Kredit Syariah tidak boleh memiliki dealer refund
  IF p_payment_method = 'SYARIAH' THEN
    p_dealer_refund_gross := 0.00;
  END IF;

  v_profit_a := p_deal_price_a - v_ppn_amount - p_snapshot_total_hpp_a + COALESCE(p_dealer_refund_gross, 0.00)
                - COALESCE(p_sales_commission, 0.00) - COALESCE(p_aging_bonus, 0.00);
  v_effective_profit := v_profit_a - v_over_allowance;

  -- 1. Buat Unit B (DRAFT)
  INSERT INTO public.vehicles (
    stock_code,
    brand,
    model,
    variant,
    year,
    transmission,
    fuel_type,
    mileage_km,
    status,
    entry_date,
    acquisition_cost,
    public_qr_slug,
    trade_in_group_id,
    created_by
  ) VALUES (
    p_unit_b_stock_code,
    p_unit_b_brand,
    p_unit_b_model,
    p_unit_b_variant,
    p_unit_b_year,
    p_unit_b_transmission,
    p_unit_b_fuel_type,
    p_unit_b_mileage_km,
    'DRAFT',
    CURRENT_DATE,
    p_unit_b_actual_buy_price,
    p_unit_b_public_qr_slug,
    v_trade_in_group_id,
    p_actor_user_id
  )
  RETURNING id INTO v_unit_b_id;

  -- Catat inspeksi trade-in awal Unit B
  INSERT INTO public.acquisition_inspections (
    vehicle_id,
    appraiser_id,
    max_buying_price,
    actual_buying_price,
    trade_in_flag,
    over_allowance_amount
  ) VALUES (
    v_unit_b_id,
    p_actor_user_id,
    p_unit_b_max_buy_price,
    p_unit_b_actual_buy_price,
    TRUE,
    v_over_allowance
  );

  -- 2. Finalisasi Unit A menjadi SOLD
  UPDATE public.vehicles
  SET status = 'SOLD',
      sold_date = CURRENT_DATE,
      trade_in_group_id = v_trade_in_group_id,
      updated_at = NOW()
  WHERE id = p_unit_a_vehicle_id;

  -- 3. Catat transaksi penjualan Unit A
  v_transaction_code := 'TRD-' || to_char(NOW(), 'YYYYMMDDHH24MISS') || '-' || substr(v_trade_in_group_id::text, 1, 6);

  INSERT INTO public.sales_transactions (
    transaction_code,
    vehicle_id,
    sales_user_id,
    customer_name,
    customer_phone,
    payment_method,
    financing_scheme_id,
    status,
    deal_price,
    otr_price,
    ppn_rate,
    ppn_amount,
    dealer_refund_gross,
    sales_commission,
    aging_bonus,
    snapshot_total_hpp,
    projected_net_profit,
    trade_in_group_id,
    over_allowance_amount,
    effective_net_profit,
    settled_at,
    created_by
  ) VALUES (
    v_transaction_code,
    p_unit_a_vehicle_id,
    p_sales_user_id,
    p_customer_name,
    p_customer_phone,
    p_payment_method,
    p_financing_scheme_id,
    'SOLD',
    p_deal_price_a,
    p_deal_price_a,
    p_ppn_rate,
    v_ppn_amount,
    COALESCE(p_dealer_refund_gross, 0.00),
    COALESCE(p_sales_commission, 0.00),
    COALESCE(p_aging_bonus, 0.00),
    p_snapshot_total_hpp_a,
    v_profit_a,
    v_trade_in_group_id,
    v_over_allowance,
    v_effective_profit,
    NOW(),
    p_actor_user_id
  )
  RETURNING id INTO v_transaction_id;

  -- 4. Catat audit log
  INSERT INTO public.audit_logs (
    actor_user_id,
    actor_role,
    action,
    entity_type,
    entity_id,
    after_data
  ) VALUES (
    p_actor_user_id,
    p_actor_role,
    'EXECUTE_TRADE_IN_ATOMIC',
    'sales_transactions',
    v_transaction_id,
    jsonb_build_object(
      'trade_in_group_id', v_trade_in_group_id,
      'unit_a_vehicle_id', p_unit_a_vehicle_id,
      'unit_b_vehicle_id', v_unit_b_id,
      'deal_price_a', p_deal_price_a,
      'ppn_amount', v_ppn_amount,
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

  -- Simpan response idempotency
  INSERT INTO public.idempotency_keys (
    key,
    endpoint,
    response_status,
    response_body,
    actor_user_id
  ) VALUES (
    p_idempotency_key,
    '/api/v1/transactions/trade-in',
    201,
    v_result,
    p_actor_user_id
  )
  ON CONFLICT (key) DO UPDATE
    SET response_status = EXCLUDED.response_status,
        response_body = EXCLUDED.response_body;

  RETURN v_result;
END;
$$;

-- Keamanan ketat: hanya service_role yang boleh mengeksekusi RPC ini
REVOKE ALL ON FUNCTION public.execute_trade_in_atomic(
  TEXT, UUID, TEXT, UUID, TEXT, TEXT, TEXT, NUMERIC, NUMERIC, NUMERIC, NUMERIC, NUMERIC,
  TEXT, TEXT, TEXT, TEXT, SMALLINT, TEXT, TEXT, INTEGER, TEXT, NUMERIC, NUMERIC, BOOLEAN, UUID, NUMERIC, UUID
) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.execute_trade_in_atomic(
  TEXT, UUID, TEXT, UUID, TEXT, TEXT, TEXT, NUMERIC, NUMERIC, NUMERIC, NUMERIC, NUMERIC,
  TEXT, TEXT, TEXT, TEXT, SMALLINT, TEXT, TEXT, INTEGER, TEXT, NUMERIC, NUMERIC, BOOLEAN, UUID, NUMERIC, UUID
) TO service_role;
