import crypto from 'node:crypto';
import { NextRequest } from 'next/server';
import { apiError, apiSuccess, handleRouteError } from '@/lib/api/response';
import { requireRole } from '@/lib/auth/guard';
import { evaluateTradeIn } from '@/lib/pricing/trade-in';
import { createAdminClient } from '@/lib/supabase/admin';
import { tradeInTransactionSchema } from '@/lib/validations/transactions';
import type { ApiErrorCode } from '@/types/database';

function buildQrSlug(brand: string, model: string, year: number): string {
  const base = `${brand}-${model}-${year}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
  const suffix = crypto.randomBytes(3).toString('hex');
  return `${base || 'unit'}-${suffix}`;
}

interface RpcErrorLike {
  message: string;
  details?: string | null;
  code?: string;
}

/**
 * Memetakan exception dari RPC execute_trade_in_atomic (migrasi 005) ke kode error API.
 * DETAIL dari database sudah berbahasa Indonesia, jadi dipakai sebagai pesan bila ada.
 */
const RPC_ERROR_MAP: Array<{
  match: string;
  code: ApiErrorCode;
  status: number;
  message: string;
}> = [
  { match: 'VEHICLE_ALREADY_LOCKED', code: 'VEHICLE_ALREADY_LOCKED', status: 409, message: 'Unit A tidak dapat dijual pada status saat ini.' },
  { match: 'TRADE_IN_OVERALLOWANCE', code: 'TRADE_IN_OVERALLOWANCE', status: 422, message: 'Over-allowance trade-in wajib dieksekusi oleh OWNER.' },
  { match: 'MARGIN_BELOW_GUARDRAIL', code: 'MARGIN_BELOW_GUARDRAIL', status: 422, message: 'Harga deal Unit A di bawah hard floor; wajib dieksekusi OWNER.' },
  { match: 'FORBIDDEN_FIELD_ACCESS', code: 'FORBIDDEN_FIELD_ACCESS', status: 403, message: 'Anda tidak memiliki hak untuk menjalankan trade-in.' },
  { match: 'RESOURCE_NOT_FOUND', code: 'RESOURCE_NOT_FOUND', status: 404, message: 'Data yang dibutuhkan untuk trade-in tidak ditemukan.' },
  { match: 'IDEMPOTENCY_KEY_REUSED', code: 'IDEMPOTENCY_KEY_REUSED', status: 409, message: 'Idempotency-Key sudah dipakai untuk permintaan lain.' },
  { match: 'IDEMPOTENCY_IN_PROGRESS', code: 'IDEMPOTENCY_IN_PROGRESS', status: 409, message: 'Permintaan dengan Idempotency-Key ini sedang diproses.' },
  { match: 'VALIDATION_ERROR', code: 'VALIDATION_ERROR', status: 422, message: 'Data trade-in tidak valid.' },
];

function mapRpcError(rpcError: RpcErrorLike) {
  if (rpcError.code === '23505') {
    return apiError(
      'VALIDATION_ERROR',
      'Kode stok atau QR Unit B sudah dipakai. Gunakan kode stok lain.',
      409
    );
  }
  const mapped = RPC_ERROR_MAP.find((entry) =>
    rpcError.message.includes(entry.match)
  );
  if (!mapped) {
    return null;
  }
  return apiError(mapped.code, rpcError.details || mapped.message, mapped.status);
}

export async function POST(request: NextRequest) {
  try {
    const user = await requireRole(['ADMIN_OPS', 'OWNER']);
    const idempotencyKey = request.headers.get('Idempotency-Key')?.trim();

    if (!idempotencyKey) {
      return apiError(
        'IDEMPOTENCY_KEY_REQUIRED',
        'Header Idempotency-Key wajib disertakan untuk transaksi trade-in.',
        400
      );
    }

    const rawBody = await request.json();
    const parsed = tradeInTransactionSchema.parse(rawBody);

    // Hash payload tervalidasi: key yang sama dengan isi berbeda akan ditolak RPC.
    const requestHash = crypto
      .createHash('sha256')
      .update(JSON.stringify(parsed))
      .digest('hex');

    if (parsed.owner_approved_overallowance && user.role !== 'OWNER') {
      return apiError(
        'FORBIDDEN_FIELD_ACCESS',
        'Hanya OWNER yang dapat menyetujui over-allowance trade-in.',
        403
      );
    }

    const adminDb = createAdminClient();

    // HPP & status PKP hanya dipakai untuk pratinjau error di sini;
    // RPC membaca ulang HPP & PPN langsung dari database.
    const { data: liveHppA, error: hppError } = await adminDb
      .from('v_vehicle_live_hpp')
      .select('vehicle_id, live_total_hpp, is_pkp')
      .eq('vehicle_id', parsed.unit_a_vehicle_id)
      .maybeSingle();

    if (hppError) {
      throw hppError;
    }

    if (!liveHppA) {
      return apiError(
        'RESOURCE_NOT_FOUND',
        'Unit A yang akan dijual tidak ditemukan.',
        404
      );
    }

    const isPkp = Boolean(liveHppA.is_pkp);

    const evaluation = evaluateTradeIn({
      dealPriceA: parsed.deal_price_a,
      totalHppA: String(liveHppA.live_total_hpp),
      isPkp,
      paymentMethodA: parsed.payment_method,
      dealerRefundGrossA: parsed.dealer_refund_gross,
      salesCommissionA: parsed.sales_commission,
      agingBonusA: parsed.aging_bonus,
      actualBuyingPriceB: parsed.unit_b.actual_buying_price,
      unitBAppraisal: {
        marketNetRefPrice: parsed.unit_b.market_net_ref_price,
        targetMarginPct: parsed.unit_b.target_margin_pct,
        isPkp,
        estimatedRecondCost: parsed.unit_b.estimated_recond_cost,
        estimatedTaxDocCost: parsed.unit_b.estimated_tax_doc_cost,
        estimatedHoldingCost: parsed.unit_b.estimated_holding_cost,
        riskReserveCost: parsed.unit_b.risk_reserve_cost,
      },
    });

    if (evaluation.requiresOwnerApproval && !parsed.owner_approved_overallowance) {
      return apiError(
        'TRADE_IN_OVERALLOWANCE',
        'Harga beli Unit B melebihi Harga Beli Maksimal. Diperlukan persetujuan OWNER.',
        422,
        {
          unit_b_max_buying_price: evaluation.unitBMaxBuyingPrice.toFixed(2),
          actual_buying_price_b: evaluation.actualBuyingPriceB.toFixed(2),
          over_allowance_amount: evaluation.overAllowanceAmount.toFixed(2),
          projected_effective_net_profit:
            evaluation.effectiveNetProfit.toFixed(2),
        }
      );
    }

    const qrSlugB = buildQrSlug(
      parsed.unit_b.brand,
      parsed.unit_b.model,
      parsed.unit_b.year
    );

    // Signature RPC sesuai migrasi 20261222000005.
    const { data: rpcResult, error: rpcError } = await adminDb.rpc(
      'execute_trade_in_atomic',
      {
        p_idempotency_key: idempotencyKey,
        p_request_hash: requestHash,
        p_actor_user_id: user.id,
        p_unit_a_vehicle_id: parsed.unit_a_vehicle_id,
        p_customer_name: parsed.customer_name,
        p_customer_phone: parsed.customer_phone ?? null,
        p_payment_method: parsed.payment_method,
        p_deal_price_a: parsed.deal_price_a,
        p_sales_commission: parsed.sales_commission,
        p_aging_bonus: parsed.aging_bonus,
        p_unit_b_stock_code: parsed.unit_b.stock_code,
        p_unit_b_brand: parsed.unit_b.brand,
        p_unit_b_model: parsed.unit_b.model,
        p_unit_b_variant: parsed.unit_b.variant ?? null,
        p_unit_b_year: parsed.unit_b.year,
        p_unit_b_transmission: parsed.unit_b.transmission,
        p_unit_b_fuel_type: parsed.unit_b.fuel_type,
        p_unit_b_mileage_km: parsed.unit_b.mileage_km,
        p_unit_b_public_qr_slug: qrSlugB,
        p_unit_b_actual_buy_price: parsed.unit_b.actual_buying_price,
        p_unit_b_max_buy_price: evaluation.unitBMaxBuyingPrice.toFixed(2),
        p_owner_approved_overallowance: parsed.owner_approved_overallowance,
        p_financing_scheme_id: parsed.financing_scheme_id ?? null,
        p_dealer_refund_gross:
          parsed.payment_method === 'SYARIAH'
            ? '0.00'
            : parsed.dealer_refund_gross,
        p_sales_user_id: parsed.sales_user_id ?? null,
        p_booking_transaction_id: parsed.booking_transaction_id ?? null,
      }
    );

    if (rpcError) {
      const mappedResponse = mapRpcError(rpcError);
      if (mappedResponse) {
        return mappedResponse;
      }
      throw rpcError;
    }

    return apiSuccess(
      rpcResult,
      'Transaksi trade-in atomik berhasil diproses (Unit A SOLD, Unit B DRAFT).',
      { status: 201 }
    );
  } catch (error) {
    return handleRouteError(error);
  }
}
