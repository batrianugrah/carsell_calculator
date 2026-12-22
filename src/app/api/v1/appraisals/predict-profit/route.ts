import { NextRequest } from 'next/server';
import { apiSuccess, handleRouteError } from '@/lib/api/response';
import { requireRole } from '@/lib/auth/guard';
import { calculateDailyHoldingRate } from '@/lib/pricing/engine';
import {
  predictForwardDeal,
  type PredictorScenarioResult,
} from '@/lib/pricing/predictor';
import { createClient } from '@/lib/supabase/server';
import { predictProfitSchema } from '@/lib/validations/appraisals';

function serializeScenario(scenario: PredictorScenarioResult) {
  return {
    code: scenario.code,
    label: scenario.label,
    target_margin_pct: scenario.targetMarginPct.toFixed(2),
    net_price: scenario.netPrice.toFixed(2),
    listing_price: scenario.listingPrice.toFixed(2),
    ppn_amount: scenario.ppnAmount.toFixed(2),
    projected_net_profit: scenario.projectedNetProfit.toFixed(2),
    effective_margin_pct: scenario.effectiveMarginPct.toFixed(2),
    dealer_refund_gross: scenario.dealerRefundGross.toFixed(2),
    ...(scenario.financingDetail
      ? {
          financing: {
            otr_price: scenario.financingDetail.otrPrice.toFixed(2),
            dp_amount: scenario.financingDetail.dpAmount.toFixed(2),
            principal_loan: scenario.financingDetail.principalLoan.toFixed(2),
            monthly_installment:
              scenario.financingDetail.monthlyInstallment.toFixed(2),
            tdp_addm: scenario.financingDetail.tdpAddm.toFixed(2),
            profit_without_refund:
              scenario.financingDetail.profitWithoutRefund.toFixed(2),
            passes_no_refund_guardrail:
              scenario.financingDetail.passesNoRefundGuardrail,
          },
        }
      : {}),
  };
}

export async function POST(request: NextRequest) {
  try {
    const user = await requireRole(['OWNER', 'APPRAISER']);
    const rawBody = await request.json();
    const parsed = predictProfitSchema.parse(rawBody);

    const supabase = await createClient();

    // Ambil konfigurasi default showroom bila is_pkp atau daily_holding_rate tidak dikirim
    const { data: config } = await supabase
      .from('showroom_configs')
      .select(
        'monthly_fixed_overhead, average_stock_capacity, is_pkp, rounding_step_amount'
      )
      .order('updated_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    const effectiveIsPkp = parsed.is_pkp ?? config?.is_pkp ?? false;
    const effectiveDailyHoldingRate =
      parsed.daily_holding_rate !== undefined
        ? parsed.daily_holding_rate
        : config
          ? calculateDailyHoldingRate(
              String(config.monthly_fixed_overhead),
              config.average_stock_capacity
            ).toFixed(2)
          : '50000';

    const prediction = predictForwardDeal({
      candidateBuyingPrice: parsed.candidate_buying_price,
      estimatedRecondCost: parsed.estimated_recond_cost,
      estimatedTaxDocCost: parsed.estimated_tax_doc_cost,
      estimatedBrokerFee: parsed.estimated_broker_fee,
      targetHoldingDays: parsed.target_holding_days,
      dailyHoldingRate: effectiveDailyHoldingRate,
      marketListingRef: parsed.market_listing_ref,
      isPkp: effectiveIsPkp,
      fastSellMarginPct: parsed.fast_sell_margin_pct,
      optimalMarginPct: parsed.optimal_margin_pct,
      highMarginPct: parsed.high_margin_pct,
      negotiationBufferPct: parsed.negotiation_buffer_pct,
      roundingStepAmount:
        parsed.rounding_step_amount ??
        (config ? String(config.rounding_step_amount) : '500000'),
      conventionalCredit: parsed.conventional_credit
        ? {
            tenorMonths: parsed.conventional_credit.tenor_months,
            dpPct: parsed.conventional_credit.dp_pct,
            annualFlatRatePct: parsed.conventional_credit.annual_flat_rate_pct,
            adminFee: parsed.conventional_credit.admin_fee,
            insuranceRatePct: parsed.conventional_credit.insurance_rate_pct,
            dealerRefundFixed: parsed.conventional_credit.dealer_refund_fixed,
            dealerRefundPct: parsed.conventional_credit.dealer_refund_pct,
            maxOtrDiscountPct: parsed.conventional_credit.max_otr_discount_pct,
            salesCommission: parsed.conventional_credit.sales_commission,
            agingBonus: parsed.conventional_credit.aging_bonus,
          }
        : undefined,
    });

    const serializedScenarios = prediction.scenarios.map(serializeScenario);
    const serializedOptimal = serializeScenario(prediction.optimalScenario);

    let simulationId: string | null = null;
    if (parsed.save_simulation) {
      const { data: inserted, error: insertError } = await supabase
        .from('pre_purchase_simulations')
        .insert({
          created_by: user.id,
          title: parsed.title,
          brand: parsed.brand ?? null,
          model: parsed.model ?? null,
          year: parsed.year ?? null,
          candidate_buying_price: parsed.candidate_buying_price,
          estimated_recond_cost: parsed.estimated_recond_cost,
          estimated_tax_doc_cost: parsed.estimated_tax_doc_cost,
          estimated_broker_fee: parsed.estimated_broker_fee,
          target_holding_days: parsed.target_holding_days,
          daily_holding_rate: effectiveDailyHoldingRate,
          market_listing_ref: parsed.market_listing_ref,
          is_pkp: prediction.isPkp,
          ppn_rate: prediction.ppnRate.toFixed(4),
          projected_total_hpp: prediction.totalHpp.toFixed(2),
          scenarios_json: serializedScenarios,
          feasibility_status: prediction.feasibilityStatus,
        })
        .select('id')
        .single();

      if (insertError) {
        throw insertError;
      }
      simulationId = inserted.id;
    }

    return apiSuccess(
      {
        simulation_id: simulationId,
        title: parsed.title,
        is_pkp: prediction.isPkp,
        ppn_rate: prediction.ppnRate.toFixed(4),
        daily_holding_rate: String(effectiveDailyHoldingRate),
        holding_cost: prediction.holdingCost.toFixed(2),
        total_hpp: prediction.totalHpp.toFixed(2),
        market_listing_ref: prediction.marketListingRef.toFixed(2),
        feasibility_status: prediction.feasibilityStatus,
        optimal_scenario: serializedOptimal,
        scenarios: serializedScenarios,
      },
      parsed.save_simulation
        ? 'Simulasi Forward Deal berhasil dihitung dan disimpan.'
        : 'Simulasi Forward Deal berhasil dihitung.',
      { status: parsed.save_simulation ? 201 : 200 }
    );
  } catch (error) {
    return handleRouteError(error);
  }
}
