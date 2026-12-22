-- AutoPrice Pro — Migrasi 005: Trade-in tanpa hitung ganda over-allowance & konversi booking
--
--   1. Anti hitung ganda: acquisition_cost Unit B = LEAST(harga tukar, harga beli maksimal).
--      Over-allowance sudah dibebankan ke laba efektif Unit A, jadi tidak boleh menaikkan
--      HPP & harga jual Unit B. Harga tukar sebenarnya tetap di acquisition_inspections.
--   2. Unit A berstatus BOOKED boleh di-trade-in bila pemanggil menyertakan
--      p_booking_transaction_id milik booking aktif unit tersebut. Baris booking itu
--      dikonversi menjadi SOLD (booking_fee & negotiation_id tetap), bukan transaksi baru.

DROP FUNCTION IF EXISTS public.execute_trade_in_atomic(
  TEXT, TEXT, UUID, UUID, TEXT, TEXT, TEXT, NUMERIC, NUMERIC, NUMERIC,
  TEXT, TEXT, TEXT, TEXT, SMALLINT, TEXT, TEXT, INTEGER, TEXT, NUMERIC, NUMERIC,
  BOOLEAN, UUID, NUMERIC, UUID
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
  p_sales_user_id UUID DEFAULT NULL,
  p_booking_transaction_id UUID DEFAULT NULL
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
  v_booking public.sales_transactions%ROWTYPE;
  v_is_booking_conversion BOOLEAN := FALSE;
  v_ppn_rate NUMERIC(6,4);
  v_total_hpp_a NUMERIC(15,2);
  v_hard_floor_a NUMERIC(15,2);
  v_refund NUMERIC(15,2);
  v_trade_in_group_id UUID := gen_random_uuid();
  v_unit_b_id UUID;
  v_unit_b_cost NUMERIC(15,2);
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

  -- Klaim Idempotency-Key lebih dulu (aman untuk request paralel).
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

  IF v_unit_a.status = 'BOOKED' THEN
    IF p_booking_transaction_id IS NULL THEN
      RAISE EXCEPTION 'VEHICLE_ALREADY_LOCKED'
        USING DETAIL = 'Unit A sedang BOOKED; sertakan booking_transaction_id untuk mengonversi booking.';
    END IF;

    SELECT * INTO v_booking
    FROM public.sales_transactions
    WHERE id = p_booking_transaction_id
      AND vehicle_id = p_unit_a_vehicle_id
      AND status = 'BOOKED'
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'VEHICLE_ALREADY_LOCKED'
        USING DETAIL = 'Booking aktif dengan ID tersebut tidak ditemukan untuk Unit A.';
    END IF;

    v_is_booking_conversion := TRUE;
  ELSIF v_unit_a.status <> 'READY' THEN
    RAISE EXCEPTION 'VEHICLE_ALREADY_LOCKED'
      USING DETAIL = format('Status Unit A saat ini %s, harus READY atau BOOKED.', v_unit_a.status);
  ELSIF p_booking_transaction_id IS NOT NULL THEN
    RAISE EXCEPTION 'VALIDATION_ERROR'
      USING DETAIL = 'booking_transaction_id hanya untuk Unit A berstatus BOOKED.';
  END IF;

  -- PPN dari konfigurasi showroom (PMK No. 11 Tahun 2025).
  SELECT CASE WHEN is_pkp THEN ppn_rate ELSE 0.0000 END
    INTO v_ppn_rate
  FROM public.showroom_configs
  LIMIT 1;

  IF v_ppn_rate IS NULL THEN
    RAISE EXCEPTION 'RESOURCE_NOT_FOUND'
      USING DETAIL = 'Konfigurasi showroom belum diisi.';
  END IF;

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

  -- Anti hitung ganda: modal Unit B = harga wajar (tidak termasuk over-allowance).
  v_unit_b_cost := LEAST(p_unit_b_actual_buy_price, p_unit_b_max_buy_price);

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
    'DRAFT', CURRENT_DATE, v_unit_b_cost, p_unit_b_public_qr_slug,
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

  -- 3. Transaksi Unit A: konversi booking aktif, atau transaksi baru.
  IF v_is_booking_conversion THEN
    UPDATE public.sales_transactions
    SET status = 'SOLD',
        customer_name = p_customer_name,
        customer_phone = COALESCE(p_customer_phone, customer_phone),
        payment_method = p_payment_method,
        financing_scheme_id = p_financing_scheme_id,
        deal_price = p_deal_price_a,
        otr_price = p_deal_price_a,
        ppn_rate = v_ppn_rate,
        ppn_amount = v_ppn_amount,
        dealer_refund_gross = v_refund,
        sales_commission = COALESCE(p_sales_commission, 0.00),
        aging_bonus = COALESCE(p_aging_bonus, 0.00),
        snapshot_total_hpp = v_total_hpp_a,
        projected_net_profit = v_profit_a,
        trade_in_group_id = v_trade_in_group_id,
        over_allowance_amount = v_over_allowance,
        effective_net_profit = v_effective_profit,
        sales_user_id = COALESCE(p_sales_user_id, sales_user_id),
        settled_at = NOW()
    WHERE id = v_booking.id
    RETURNING id, transaction_code INTO v_transaction_id, v_transaction_code;
  ELSE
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
  END IF;

  -- 4. Audit log
  INSERT INTO public.audit_logs (actor_user_id, actor_role, action, entity_type, entity_id, after_data)
  VALUES (
    p_actor_user_id, v_actor_role, 'EXECUTE_TRADE_IN_ATOMIC', 'sales_transactions', v_transaction_id,
    jsonb_build_object(
      'trade_in_group_id', v_trade_in_group_id,
      'unit_a_vehicle_id', p_unit_a_vehicle_id,
      'unit_b_vehicle_id', v_unit_b_id,
      'converted_booking', v_is_booking_conversion,
      'deal_price_a', p_deal_price_a,
      'ppn_rate', v_ppn_rate,
      'ppn_amount', v_ppn_amount,
      'snapshot_total_hpp_a', v_total_hpp_a,
      'unit_b_actual_buy_price', p_unit_b_actual_buy_price,
      'unit_b_acquisition_cost', v_unit_b_cost,
      'over_allowance_amount', v_over_allowance,
      'profit_a', v_profit_a,
      'effective_net_profit', v_effective_profit
    )
  );

  v_result := jsonb_build_object(
    'trade_in_group_id', v_trade_in_group_id,
    'transaction_id', v_transaction_id,
    'transaction_code', v_transaction_code,
    'converted_booking', v_is_booking_conversion,
    'unit_a_vehicle_id', p_unit_a_vehicle_id,
    'unit_a_status', 'SOLD',
    'unit_b_vehicle_id', v_unit_b_id,
    'unit_b_status', 'DRAFT',
    'unit_b_acquisition_cost', v_unit_b_cost,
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
  BOOLEAN, UUID, NUMERIC, UUID, UUID
) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.execute_trade_in_atomic(
  TEXT, TEXT, UUID, UUID, TEXT, TEXT, TEXT, NUMERIC, NUMERIC, NUMERIC,
  TEXT, TEXT, TEXT, TEXT, SMALLINT, TEXT, TEXT, INTEGER, TEXT, NUMERIC, NUMERIC,
  BOOLEAN, UUID, NUMERIC, UUID, UUID
) TO service_role;
