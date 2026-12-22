import { NextRequest } from 'next/server';
import { apiError, apiSuccess, handleRouteError } from '@/lib/api/response';
import { requireRole } from '@/lib/auth/guard';
import { calculateReverseAppraisal } from '@/lib/pricing/trade-in';
import { createAdminClient } from '@/lib/supabase/admin';
import { simulateMaxBuySchema } from '@/lib/validations/settings';

/**
 * POST /api/v1/appraisals/simulate-max-buy — Reverse Appraisal (docs §7).
 * PPN, pembulatan, dan margin default diambil dari showroom_configs.
 */
export async function POST(request: NextRequest) {
  try {
    await requireRole(['OWNER', 'APPRAISER']);
    const parsed = simulateMaxBuySchema.parse(await request.json());

    const { data: config, error: configError } = await createAdminClient()
      .from('showroom_configs')
      .select('is_pkp, target_margin_pct, rounding_step_amount')
      .limit(1)
      .maybeSingle();

    if (configError) {
      throw configError;
    }
    if (!config) {
      return apiError('RESOURCE_NOT_FOUND', 'Konfigurasi showroom belum diisi.', 404);
    }

    const result = calculateReverseAppraisal({
      marketNetRefPrice: parsed.market_net_ref_price,
      targetMarginPct: parsed.target_margin_pct ?? String(config.target_margin_pct),
      isPkp: Boolean(config.is_pkp),
      estimatedRecondCost: parsed.estimated_recond_cost,
      estimatedTaxDocCost: parsed.estimated_tax_doc_cost,
      estimatedHoldingCost: parsed.estimated_holding_cost,
      riskReserveCost: parsed.risk_reserve_cost,
      roundingStepAmount: String(config.rounding_step_amount),
    });

    return apiSuccess(
      {
        is_pkp: Boolean(config.is_pkp),
        market_net_ref_price: result.marketNetRefPrice.toFixed(2),
        target_margin_amount: result.targetMarginAmount.toFixed(2),
        ppn_amount: result.ppnAmount.toFixed(2),
        estimated_recond_cost: result.estimatedRecondCost.toFixed(2),
        estimated_tax_doc_cost: result.estimatedTaxDocCost.toFixed(2),
        estimated_holding_cost: result.estimatedHoldingCost.toFixed(2),
        risk_reserve_cost: result.riskReserveCost.toFixed(2),
        max_buying_price_raw: result.maxBuyingPriceRaw.toFixed(2),
        max_buying_price: result.maxBuyingPrice.toFixed(2),
      },
      'Harga beli maksimal berhasil dihitung.'
    );
  } catch (error) {
    return handleRouteError(error);
  }
}
