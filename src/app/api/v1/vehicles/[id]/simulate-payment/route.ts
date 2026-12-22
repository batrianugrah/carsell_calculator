import Decimal from 'decimal.js';
import { NextRequest } from 'next/server';
import { apiError, apiSuccess, handleRouteError } from '@/lib/api/response';
import { requireRole } from '@/lib/auth/guard';
import { isSalesRole } from '@/lib/auth/masking';
import {
  resolvePpnRate,
  toDecimal,
} from '@/lib/pricing/engine';
import {
  calculateConventionalFinancing,
  calculateSyariahFinancing,
} from '@/lib/pricing/financing';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';
import { simulatePaymentSchema } from '@/lib/validations/vehicles';

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireRole([
      'OWNER',
      'APPRAISER',
      'ADMIN_OPS',
      'SALES',
    ]);
    const { id } = await context.params;
    const rawBody = await request.json();
    const parsed = simulatePaymentSchema.parse(rawBody);

    const isOwner = user.role === 'OWNER';
    const db = isSalesRole(user.role)
      ? createAdminClient()
      : await createClient();

    const { data: snapshot, error } = await db
      .from('pricing_snapshots')
      .select('vehicle_id, total_hpp, is_pkp, target_net_price, listing_price')
      .eq('vehicle_id', id)
      .eq('is_current', true)
      .maybeSingle();

    if (error) {
      throw error;
    }

    if (!snapshot) {
      return apiError(
        'RESOURCE_NOT_FOUND',
        'Snapshot harga aktif belum tersedia untuk unit ini.',
        404
      );
    }

    // Harga yang ditawarkan ke pelanggan default = harga iklan (listing_price).
    const cashPrice = toDecimal(
      parsed.deal_price ?? String(snapshot.listing_price)
    );
    const totalHpp = toDecimal(String(snapshot.total_hpp));
    const isPkp = Boolean(snapshot.is_pkp);
    const ppnRate = resolvePpnRate(isPkp);

    const conventional = calculateConventionalFinancing({
      cashPrice,
      totalHpp,
      isPkp,
      tenorMonths: parsed.tenor_months,
      dpPct: parsed.conventional_dp_pct,
      annualFlatRatePct: parsed.conventional_flat_rate_pct,
      adminFee: parsed.conventional_admin_fee,
      insuranceRatePct: parsed.conventional_insurance_rate_pct,
      dealerRefundFixed: parsed.conventional_dealer_refund_fixed,
      dealerRefundPct: parsed.conventional_dealer_refund_pct,
      maxOtrDiscountPct: parsed.conventional_max_otr_discount_pct,
      salesCommission: parsed.sales_commission,
      agingBonus: parsed.aging_bonus,
    });

    const syariah = calculateSyariahFinancing({
      cashPrice,
      totalHpp,
      isPkp,
      tenorMonths: parsed.tenor_months,
      dpPct: parsed.syariah_dp_pct,
      annualEquivalentMarginPct: parsed.syariah_equiv_margin_pct,
      adminFee: parsed.syariah_admin_fee,
      takafulRatePct: parsed.syariah_takaful_rate_pct,
      salesCommission: parsed.sales_commission,
      agingBonus: parsed.aging_bonus,
    });

    const cashPpnAmount = cashPrice
      .mul(ppnRate)
      .toDecimalPlaces(0, Decimal.ROUND_HALF_UP);
    const cashNetProfit = cashPrice
      .minus(cashPpnAmount)
      .minus(totalHpp)
      .minus(parsed.sales_commission)
      .minus(parsed.aging_bonus);

    return apiSuccess(
      {
        vehicle_id: id,
        tenor_months: parsed.tenor_months,
        cash: {
          scheme_type: 'CASH',
          deal_price: cashPrice.toFixed(2),
          total_upfront: cashPrice.toFixed(2),
          monthly_installment: '0.00',
        },
        conventional: {
          scheme_type: 'CONVENTIONAL',
          otr_price: conventional.otrPrice.toFixed(2),
          dp_amount: conventional.dpAmount.toFixed(2),
          principal_loan: conventional.principalLoan.toFixed(2),
          monthly_installment: conventional.monthlyInstallment.toFixed(2),
          insurance_premium: conventional.insurancePremium.toFixed(2),
          tdp_addm: conventional.tdpAddm.toFixed(2),
        },
        syariah: {
          scheme_type: 'SYARIAH',
          deal_price: syariah.dealPrice.toFixed(2),
          dp_amount: syariah.dpAmount.toFixed(2),
          financing_principal: syariah.financingPrincipal.toFixed(2),
          locked_margin_amount: syariah.lockedMarginAmount.toFixed(2),
          akad_price: syariah.akadPrice.toFixed(2),
          monthly_installment: syariah.monthlyInstallment.toFixed(2),
          takaful_premium: syariah.takafulPremium.toFixed(2),
          tdp_syariah: syariah.tdpSyariah.toFixed(2),
        },
        // owner_profit_summary HANYA untuk role OWNER (zero leak ke SALES!)
        ...(isOwner
          ? {
              owner_profit_summary: {
                is_pkp: isPkp,
                ppn_rate: ppnRate.toFixed(4),
                total_hpp: totalHpp.toFixed(2),
                cash_net_profit: cashNetProfit.toFixed(2),
                conventional_dealer_refund_gross:
                  conventional.dealerRefundGross.toFixed(2),
                conventional_net_profit: conventional.netProfit.toFixed(2),
                conventional_profit_without_refund:
                  conventional.profitWithoutRefund.toFixed(2),
                conventional_passes_no_refund_guardrail:
                  conventional.passesNoRefundGuardrail,
                conventional_is_above_hard_floor: conventional.isAboveHardFloor,
                syariah_dealer_refund_gross: '0.00',
                syariah_net_profit: syariah.netProfit.toFixed(2),
              },
            }
          : {}),
      },
      'Simulasi perbandingan skema pembayaran berhasil dihitung.',
      { meta: { role: user.role } }
    );
  } catch (error) {
    return handleRouteError(error);
  }
}
