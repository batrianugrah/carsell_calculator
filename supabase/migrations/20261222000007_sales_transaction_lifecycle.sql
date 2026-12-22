-- =============================================================================
-- 007 — Siklus transaksi penjualan: BOOK → SETTLE (SOLD) / CANCEL
-- -----------------------------------------------------------------------------
-- Kontrak API: POST /transactions/book, /transactions/[id]/settle, /[id]/cancel.
-- Semua fungsi SECURITY DEFINER, role pelaku dibaca dari DB (tidak dipercaya dari
-- klien), dan hanya service_role yang boleh EXECUTE (dipanggil Route Handler).
-- Rumus laba sama dengan execute_trade_in_atomic (docs §7):
--   Π = deal − PPN(deal × t) − HPP_live + refund − komisi − aging_bonus
-- Syariah: refund dipaksa 0 (anti double pricing).
-- =============================================================================

-- Helper: role aktif pelaku (NULL bila tidak ada / nonaktif).
CREATE OR REPLACE FUNCTION public.actor_role_of(p_user_id UUID)
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT r.code
  FROM public.users u
  JOIN public.roles r ON r.id = u.role_id
  WHERE u.id = p_user_id AND u.is_active = TRUE;
$$;

-- -----------------------------------------------------------------------------
-- BOOK
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.book_vehicle_atomic(
  p_actor_user_id UUID,
  p_vehicle_id UUID,
  p_customer_name TEXT,
  p_customer_phone TEXT,
  p_payment_method TEXT,
  p_deal_price NUMERIC(15,2),
  p_booking_fee NUMERIC(15,2),
  p_negotiation_id UUID DEFAULT NULL,
  p_sales_user_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role TEXT;
  v_vehicle RECORD;
  v_snapshot RECORD;
  v_nego RECORD;
  v_sales_user UUID;
  v_tx_id UUID;
  v_tx_code TEXT;
BEGIN
  v_role := public.actor_role_of(p_actor_user_id);
  IF v_role IS NULL OR v_role NOT IN ('OWNER', 'ADMIN_OPS', 'SALES') THEN
    RAISE EXCEPTION 'FORBIDDEN_FIELD_ACCESS'
      USING DETAIL = 'Hanya OWNER, ADMIN_OPS, atau SALES yang dapat melakukan booking.';
  END IF;

  IF p_payment_method NOT IN ('CASH', 'CONVENTIONAL', 'SYARIAH')
     OR p_deal_price IS NULL OR p_deal_price <= 0
     OR COALESCE(p_booking_fee, 0) < 0 OR COALESCE(p_booking_fee, 0) > p_deal_price
     OR length(trim(COALESCE(p_customer_name, ''))) < 2 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR'
      USING DETAIL = 'Data booking tidak valid (nama pelanggan, metode bayar, harga deal, atau uang booking).';
  END IF;

  SELECT id, status INTO v_vehicle
  FROM public.vehicles WHERE id = p_vehicle_id FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'RESOURCE_NOT_FOUND' USING DETAIL = 'Unit tidak ditemukan.';
  END IF;
  IF v_vehicle.status <> 'READY' THEN
    RAISE EXCEPTION 'VEHICLE_ALREADY_LOCKED'
      USING DETAIL = format('Unit berstatus %s; hanya unit READY yang dapat di-booking.', v_vehicle.status);
  END IF;

  SELECT target_net_price, hard_floor_price INTO v_snapshot
  FROM public.pricing_snapshots
  WHERE vehicle_id = p_vehicle_id AND is_current = TRUE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'RESOURCE_NOT_FOUND'
      USING DETAIL = 'Unit belum memiliki snapshot harga aktif. Hitung harga terlebih dahulu.';
  END IF;

  -- Otorisasi harga deal.
  IF p_negotiation_id IS NOT NULL THEN
    SELECT id, vehicle_id, status, offered_price, payment_method, expires_at INTO v_nego
    FROM public.negotiation_approvals WHERE id = p_negotiation_id;

    IF NOT FOUND OR v_nego.vehicle_id <> p_vehicle_id THEN
      RAISE EXCEPTION 'RESOURCE_NOT_FOUND'
        USING DETAIL = 'Negosiasi tidak ditemukan untuk unit ini.';
    END IF;
    IF v_nego.status NOT IN ('AUTO_APPROVED', 'APPROVED')
       OR (v_nego.expires_at IS NOT NULL AND v_nego.expires_at < NOW()) THEN
      RAISE EXCEPTION 'MARGIN_BELOW_GUARDRAIL'
        USING DETAIL = 'Negosiasi belum disetujui atau sudah kedaluwarsa.';
    END IF;
    IF p_deal_price < v_nego.offered_price THEN
      RAISE EXCEPTION 'MARGIN_BELOW_GUARDRAIL'
        USING DETAIL = 'Harga deal lebih rendah dari harga negosiasi yang disetujui.';
    END IF;
    IF EXISTS (
      SELECT 1 FROM public.sales_transactions
      WHERE negotiation_id = p_negotiation_id AND status <> 'CANCELLED'
    ) THEN
      RAISE EXCEPTION 'VEHICLE_ALREADY_LOCKED'
        USING DETAIL = 'Negosiasi ini sudah dipakai untuk transaksi lain.';
    END IF;
  ELSIF p_deal_price < v_snapshot.target_net_price AND v_role <> 'OWNER' THEN
    RAISE EXCEPTION 'MARGIN_BELOW_GUARDRAIL'
      USING DETAIL = 'Harga deal di bawah batas nego mandiri. Ajukan negosiasi ke OWNER terlebih dahulu.';
  END IF;

  -- SALES selalu tercatat sebagai sales unit yang ia booking.
  v_sales_user := CASE WHEN v_role = 'SALES' THEN p_actor_user_id ELSE p_sales_user_id END;
  v_tx_code := 'BKG-' || to_char(NOW(), 'YYYYMMDDHH24MISS') || '-' || substr(gen_random_uuid()::text, 1, 6);

  INSERT INTO public.sales_transactions (
    transaction_code, vehicle_id, negotiation_id, sales_user_id, customer_name, customer_phone,
    payment_method, status, booking_fee, deal_price, created_by
  ) VALUES (
    v_tx_code, p_vehicle_id, p_negotiation_id, v_sales_user, trim(p_customer_name), p_customer_phone,
    p_payment_method, 'BOOKED', COALESCE(p_booking_fee, 0.00), p_deal_price, p_actor_user_id
  )
  RETURNING id INTO v_tx_id;

  UPDATE public.vehicles SET status = 'BOOKED' WHERE id = p_vehicle_id;

  INSERT INTO public.audit_logs (actor_user_id, actor_role, action, entity_type, entity_id, after_data)
  VALUES (p_actor_user_id, v_role, 'BOOK_VEHICLE', 'sales_transactions', v_tx_id,
    jsonb_build_object('vehicle_id', p_vehicle_id, 'deal_price', p_deal_price,
                       'booking_fee', COALESCE(p_booking_fee, 0.00), 'negotiation_id', p_negotiation_id));

  RETURN jsonb_build_object(
    'transaction_id', v_tx_id,
    'transaction_code', v_tx_code,
    'vehicle_id', p_vehicle_id,
    'status', 'BOOKED'
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- SETTLE → SOLD + snapshot laba immutable
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.settle_transaction_atomic(
  p_actor_user_id UUID,
  p_transaction_id UUID,
  p_dealer_refund_gross NUMERIC(15,2) DEFAULT 0.00,
  p_sales_commission NUMERIC(15,2) DEFAULT 0.00,
  p_aging_bonus NUMERIC(15,2) DEFAULT 0.00,
  p_financing_scheme_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role TEXT;
  v_tx RECORD;
  v_ppn_rate NUMERIC(6,4);
  v_ppn_amount NUMERIC(15,2);
  v_hpp NUMERIC(15,2);
  v_refund NUMERIC(15,2);
  v_profit NUMERIC(15,2);
BEGIN
  v_role := public.actor_role_of(p_actor_user_id);
  IF v_role IS NULL OR v_role NOT IN ('OWNER', 'ADMIN_OPS') THEN
    RAISE EXCEPTION 'FORBIDDEN_FIELD_ACCESS'
      USING DETAIL = 'Hanya OWNER atau ADMIN_OPS yang dapat menyelesaikan transaksi.';
  END IF;

  IF COALESCE(p_dealer_refund_gross, 0) < 0 OR COALESCE(p_sales_commission, 0) < 0
     OR COALESCE(p_aging_bonus, 0) < 0 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR' USING DETAIL = 'Nominal tidak boleh negatif.';
  END IF;

  SELECT id, vehicle_id, status, payment_method, deal_price, transaction_code INTO v_tx
  FROM public.sales_transactions WHERE id = p_transaction_id FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'RESOURCE_NOT_FOUND' USING DETAIL = 'Transaksi tidak ditemukan.';
  END IF;
  IF v_tx.status <> 'BOOKED' THEN
    RAISE EXCEPTION 'VEHICLE_ALREADY_LOCKED'
      USING DETAIL = format('Transaksi berstatus %s; hanya booking aktif yang dapat diselesaikan.', v_tx.status);
  END IF;

  PERFORM 1 FROM public.vehicles WHERE id = v_tx.vehicle_id AND status = 'BOOKED' FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'VEHICLE_ALREADY_LOCKED' USING DETAIL = 'Status unit tidak lagi BOOKED.';
  END IF;

  SELECT CASE WHEN is_pkp THEN ppn_rate ELSE 0.0000 END INTO v_ppn_rate
  FROM public.showroom_configs LIMIT 1;
  IF v_ppn_rate IS NULL THEN
    RAISE EXCEPTION 'RESOURCE_NOT_FOUND' USING DETAIL = 'Konfigurasi showroom belum diisi.';
  END IF;

  SELECT live_total_hpp INTO v_hpp FROM public.v_vehicle_live_hpp WHERE vehicle_id = v_tx.vehicle_id;

  v_refund := CASE WHEN v_tx.payment_method = 'SYARIAH' THEN 0.00
                   ELSE COALESCE(p_dealer_refund_gross, 0.00) END;
  v_ppn_amount := ROUND(v_tx.deal_price * v_ppn_rate, 0);
  v_profit := v_tx.deal_price - v_ppn_amount - v_hpp + v_refund
              - COALESCE(p_sales_commission, 0.00) - COALESCE(p_aging_bonus, 0.00);

  UPDATE public.sales_transactions
  SET status = 'SOLD',
      financing_scheme_id = COALESCE(p_financing_scheme_id, financing_scheme_id),
      otr_price = deal_price,
      ppn_rate = v_ppn_rate,
      ppn_amount = v_ppn_amount,
      dealer_refund_gross = v_refund,
      sales_commission = COALESCE(p_sales_commission, 0.00),
      aging_bonus = COALESCE(p_aging_bonus, 0.00),
      snapshot_total_hpp = v_hpp,
      projected_net_profit = v_profit,
      effective_net_profit = v_profit,
      settled_at = NOW()
  WHERE id = p_transaction_id;

  UPDATE public.vehicles SET status = 'SOLD', sold_date = CURRENT_DATE WHERE id = v_tx.vehicle_id;

  INSERT INTO public.audit_logs (actor_user_id, actor_role, action, entity_type, entity_id, after_data)
  VALUES (p_actor_user_id, v_role, 'SETTLE_TRANSACTION', 'sales_transactions', p_transaction_id,
    jsonb_build_object('deal_price', v_tx.deal_price, 'ppn_amount', v_ppn_amount, 'snapshot_total_hpp', v_hpp,
                       'dealer_refund_gross', v_refund, 'net_profit', v_profit));

  RETURN jsonb_build_object(
    'transaction_id', p_transaction_id,
    'transaction_code', v_tx.transaction_code,
    'status', 'SOLD',
    'deal_price', v_tx.deal_price,
    'ppn_amount', v_ppn_amount,
    'snapshot_total_hpp', v_hpp,
    'dealer_refund_gross', v_refund,
    'net_profit', v_profit
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- CANCEL → unit kembali READY; uang booking hangus → misc_income_entries
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.cancel_booking_atomic(
  p_actor_user_id UUID,
  p_transaction_id UUID,
  p_cancel_reason TEXT,
  p_forfeit_booking_fee BOOLEAN DEFAULT TRUE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role TEXT;
  v_tx RECORD;
  v_forfeited NUMERIC(15,2) := 0.00;
BEGIN
  v_role := public.actor_role_of(p_actor_user_id);
  IF v_role IS NULL OR v_role NOT IN ('OWNER', 'ADMIN_OPS') THEN
    RAISE EXCEPTION 'FORBIDDEN_FIELD_ACCESS'
      USING DETAIL = 'Hanya OWNER atau ADMIN_OPS yang dapat membatalkan booking.';
  END IF;

  IF length(trim(COALESCE(p_cancel_reason, ''))) < 3 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR' USING DETAIL = 'Alasan pembatalan wajib diisi.';
  END IF;

  -- Mengembalikan uang booking ke pelanggan = kebijakan diskresi OWNER.
  IF NOT COALESCE(p_forfeit_booking_fee, TRUE) AND v_role <> 'OWNER' THEN
    RAISE EXCEPTION 'FORBIDDEN_FIELD_ACCESS'
      USING DETAIL = 'Hanya OWNER yang dapat mengembalikan uang booking.';
  END IF;

  SELECT id, vehicle_id, status, booking_fee, transaction_code INTO v_tx
  FROM public.sales_transactions WHERE id = p_transaction_id FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'RESOURCE_NOT_FOUND' USING DETAIL = 'Transaksi tidak ditemukan.';
  END IF;
  IF v_tx.status <> 'BOOKED' THEN
    RAISE EXCEPTION 'VEHICLE_ALREADY_LOCKED'
      USING DETAIL = format('Transaksi berstatus %s; hanya booking aktif yang dapat dibatalkan.', v_tx.status);
  END IF;

  UPDATE public.sales_transactions
  SET status = 'CANCELLED', cancelled_at = NOW(), cancel_reason = trim(p_cancel_reason)
  WHERE id = p_transaction_id;

  UPDATE public.vehicles SET status = 'READY'
  WHERE id = v_tx.vehicle_id AND status = 'BOOKED';

  IF COALESCE(p_forfeit_booking_fee, TRUE) AND v_tx.booking_fee > 0 THEN
    v_forfeited := v_tx.booking_fee;
    INSERT INTO public.misc_income_entries (entry_type, vehicle_id, transaction_id, amount, description, recorded_by)
    VALUES ('BOOKING_FORFEITED', v_tx.vehicle_id, p_transaction_id, v_forfeited,
            'Uang booking hangus ' || v_tx.transaction_code || ': ' || trim(p_cancel_reason), p_actor_user_id);
  END IF;

  INSERT INTO public.audit_logs (actor_user_id, actor_role, action, entity_type, entity_id, after_data)
  VALUES (p_actor_user_id, v_role, 'CANCEL_BOOKING', 'sales_transactions', p_transaction_id,
    jsonb_build_object('reason', trim(p_cancel_reason), 'forfeited_amount', v_forfeited));

  RETURN jsonb_build_object(
    'transaction_id', p_transaction_id,
    'transaction_code', v_tx.transaction_code,
    'status', 'CANCELLED',
    'forfeited_amount', v_forfeited
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- Snapshot laba final immutable: transaksi SOLD/CANCELLED tidak boleh diubah
-- atau dihapus. (ADMIN_OPS punya policy tulis langsung di sales_transactions;
-- trigger ini menutup jalur edit manual setelah transaksi final.)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.prevent_final_transaction_update()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.status IN ('SOLD', 'CANCELLED') THEN
    RAISE EXCEPTION 'VEHICLE_ALREADY_LOCKED'
      USING DETAIL = format('Transaksi %s sudah final (%s) dan tidak dapat diubah.', OLD.transaction_code, OLD.status);
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS trg_sales_tx_immutable_final ON public.sales_transactions;
CREATE TRIGGER trg_sales_tx_immutable_final
  BEFORE UPDATE OR DELETE ON public.sales_transactions
  FOR EACH ROW EXECUTE FUNCTION public.prevent_final_transaction_update();

-- Hanya server (service_role) yang boleh memanggil fungsi transaksi.
REVOKE ALL ON FUNCTION public.actor_role_of(UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.book_vehicle_atomic(UUID, UUID, TEXT, TEXT, TEXT, NUMERIC, NUMERIC, UUID, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.settle_transaction_atomic(UUID, UUID, NUMERIC, NUMERIC, NUMERIC, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.cancel_booking_atomic(UUID, UUID, TEXT, BOOLEAN) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.prevent_final_transaction_update() FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.actor_role_of(UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.book_vehicle_atomic(UUID, UUID, TEXT, TEXT, TEXT, NUMERIC, NUMERIC, UUID, UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.settle_transaction_atomic(UUID, UUID, NUMERIC, NUMERIC, NUMERIC, UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.cancel_booking_atomic(UUID, UUID, TEXT, BOOLEAN) TO service_role;
