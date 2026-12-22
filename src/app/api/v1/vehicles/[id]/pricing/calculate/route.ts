import { NextRequest } from 'next/server';
import { apiError, apiSuccess, handleRouteError } from '@/lib/api/response';
import { requireRole } from '@/lib/auth/guard';
import {
  calculateFourLayerPricing,
  calculateTotalHpp,
} from '@/lib/pricing/engine';
import { createClient } from '@/lib/supabase/server';
import { calculatePricingSchema } from '@/lib/validations/vehicles';

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireRole(['OWNER', 'ADMIN_OPS']);
    const { id } = await context.params;
    const rawBody = await request.json();
    const parsed = calculatePricingSchema.parse(rawBody);

    if (parsed.force_override && user.role !== 'OWNER') {
      return apiError(
        'FORBIDDEN_FIELD_ACCESS',
        'Hanya OWNER yang diizinkan melakukan force_override margin.',
        403
      );
    }

    const supabase = await createClient();

    const { data: liveHpp, error: hppError } = await supabase
      .from('v_vehicle_live_hpp')
      .select('*')
      .eq('vehicle_id', id)
      .maybeSingle();

    if (hppError) {
      throw hppError;
    }

    if (!liveHpp) {
      return apiError(
        'RESOURCE_NOT_FOUND',
        'Unit kendaraan tidak ditemukan.',
        404
      );
    }

    const { data: config } = await supabase
      .from('showroom_configs')
      .select(
        'is_pkp, target_margin_pct, negotiation_buffer_pct, clearance_margin_pct, rounding_step_amount'
      )
      .order('updated_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    const isPkp = parsed.is_pkp ?? config?.is_pkp ?? false;
    const targetMarginPct =
      parsed.target_margin_pct ??
      (config ? String(config.target_margin_pct) : '5');
    const negotiationBufferPct =
      parsed.negotiation_buffer_pct ??
      (config ? String(config.negotiation_buffer_pct) : '3.5');
    const clearanceMarginPct =
      parsed.clearance_margin_pct ??
      (config ? String(config.clearance_margin_pct) : '1');
    const roundingStepAmount = config
      ? String(config.rounding_step_amount)
      : '500000';

    const hppBreakdown = calculateTotalHpp({
      acquisitionCost: String(liveHpp.acquisition_cost),
      reconditioningCost: String(liveHpp.actual_recond_cost),
      taxDocCost: String(liveHpp.actual_tax_doc_cost),
      brokerCommissionCost: String(liveHpp.actual_broker_fee),
      stockAgeDays: liveHpp.stock_age_days,
      dailyHoldingRate: String(liveHpp.daily_holding_rate),
    });

    const pricing = calculateFourLayerPricing({
      totalHpp: hppBreakdown.totalHpp,
      isPkp,
      targetMarginPct,
      negotiationBufferPct,
      clearanceMarginPct,
      roundingStepAmount,
    });

    if (
      !parsed.force_override &&
      pricing.targetNetPrice.lt(pricing.hardFloorPrice)
    ) {
      return apiError(
        'MARGIN_BELOW_GUARDRAIL',
        'Target net price berada di bawah hard floor (impas). Diperlukan force_override oleh OWNER.',
        422
      );
    }

    // Nonaktifkan snapshot aktif sebelumnya sebelum menyimpan snapshot baru
    await supabase
      .from('pricing_snapshots')
      .update({ is_current: false })
      .eq('vehicle_id', id)
      .eq('is_current', true);

    const { data: inserted, error: insertError } = await supabase
      .from('pricing_snapshots')
      .insert({
        vehicle_id: id,
        acquisition_cost: hppBreakdown.acquisitionCost.toFixed(2),
        reconditioning_cost: hppBreakdown.reconditioningCost.toFixed(2),
        tax_doc_cost: hppBreakdown.taxDocCost.toFixed(2),
        broker_commission_cost: hppBreakdown.brokerCommissionCost.toFixed(2),
        holding_cost: hppBreakdown.holdingCost.toFixed(2),
        stock_age_days: hppBreakdown.stockAgeDays,
        is_pkp: pricing.isPkp,
        ppn_rate: pricing.ppnRate.toFixed(4),
        target_margin_pct: pricing.targetMarginPct.toFixed(2),
        negotiation_buffer_pct: pricing.negotiationBufferPct.toFixed(2),
        hard_floor_price: pricing.hardFloorPrice.toFixed(2),
        target_net_price: pricing.targetNetPrice.toFixed(2),
        listing_price: pricing.listingPrice.toFixed(2),
        clearance_price: pricing.clearancePrice.toFixed(2),
        min_autonomous_nego_price: pricing.minAutonomousNegoPrice.toFixed(2),
        is_current: true,
        override_reason: parsed.override_reason ?? null,
        calculated_by: user.id,
      })
      .select('*')
      .single();

    if (insertError) {
      throw insertError;
    }

    return apiSuccess(
      {
        ...inserted,
        ppn_at_target_net: pricing.ppnAtTargetNet.toFixed(2),
        projected_net_profit_at_target:
          pricing.projectedNetProfitAtTarget.toFixed(2),
      },
      'Snapshot harga 4 lapis berhasil dihitung dan disimpan.',
      { status: 201 }
    );
  } catch (error) {
    return handleRouteError(error);
  }
}
