import { NextRequest } from 'next/server';
import { apiError, apiSuccess, handleRouteError } from '@/lib/api/response';
import { classifyAgingPhase, checkCostOverrun } from '@/lib/pricing/engine';
import { createAdminClient } from '@/lib/supabase/admin';

/**
 * Cron harian (00:00 WIB / 17:00 UTC) untuk mendeteksi:
 * - Aging Stock (WARNING 31+, CRITICAL 46+, LIQUIDATION 61+)
 * - Cost Overrun (>= 115% dari estimasi awal)
 *
 * Dilindungi header: Authorization: Bearer <CRON_SECRET>
 */
export async function GET(request: NextRequest) {
  try {
    const cronSecret = process.env.CRON_SECRET;
    const authHeader = request.headers.get('authorization');

    if (!cronSecret || authHeader !== `Bearer ${cronSecret}`) {
      return apiError(
        'UNAUTHORIZED',
        'Akses cron ditolak. Header Authorization Bearer CRON_SECRET tidak valid.',
        401
      );
    }

    const adminDb = createAdminClient();

    const { data: liveUnits, error } = await adminDb
      .from('v_vehicle_live_hpp')
      .select(
        'vehicle_id, stock_code, status, stock_age_days, estimated_non_acq_cost, actual_non_acq_cost'
      )
      .in('status', ['RECONDITIONING', 'READY', 'BOOKED']);

    if (error) {
      throw error;
    }

    let createdAlerts = 0;

    for (const unit of liveUnits ?? []) {
      const phase = classifyAgingPhase(unit.stock_age_days);
      if (phase !== 'GREEN') {
        const alertType =
          phase === 'RED'
            ? 'AGING_LIQUIDATION'
            : phase === 'ORANGE'
              ? 'AGING_CRITICAL'
              : 'AGING_WARNING';
        const severity = phase === 'YELLOW' ? 'WARNING' : 'CRITICAL';

        const { data: existing } = await adminDb
          .from('aging_and_cost_alerts')
          .select('id')
          .eq('vehicle_id', unit.vehicle_id)
          .eq('alert_type', alertType)
          .eq('is_resolved', false)
          .maybeSingle();

        if (!existing) {
          await adminDb.from('aging_and_cost_alerts').insert({
            vehicle_id: unit.vehicle_id,
            alert_type: alertType,
            severity,
            message: `Unit ${unit.stock_code} telah berada di stok selama ${unit.stock_age_days} hari (${alertType}).`,
            metric_value: unit.stock_age_days,
            threshold_value:
              alertType === 'AGING_LIQUIDATION'
                ? 61
                : alertType === 'AGING_CRITICAL'
                  ? 46
                  : 31,
          });
          createdAlerts += 1;
        }
      }

      const overrun = checkCostOverrun(
        String(unit.estimated_non_acq_cost),
        String(unit.actual_non_acq_cost)
      );
      if (overrun.isOverrun) {
        const { data: existingOverrun } = await adminDb
          .from('aging_and_cost_alerts')
          .select('id')
          .eq('vehicle_id', unit.vehicle_id)
          .eq('alert_type', 'COST_OVERRUN')
          .eq('is_resolved', false)
          .maybeSingle();

        if (!existingOverrun) {
          await adminDb.from('aging_and_cost_alerts').insert({
            vehicle_id: unit.vehicle_id,
            alert_type: 'COST_OVERRUN',
            severity: 'CRITICAL',
            message: `Realisasi biaya unit ${unit.stock_code} mencapai ${overrun.ratioPct.toFixed(1)}% dari estimasi awal.`,
            metric_value: overrun.ratioPct.toFixed(2),
            threshold_value: overrun.thresholdPct.toFixed(2),
          });
          createdAlerts += 1;
        }
      }
    }

    return apiSuccess(
      {
        checked_units: liveUnits?.length ?? 0,
        created_alerts: createdAlerts,
      },
      'Daily ticker cron berhasil dijalankan.'
    );
  } catch (error) {
    return handleRouteError(error);
  }
}
