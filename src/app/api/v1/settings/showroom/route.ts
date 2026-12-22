import { NextRequest } from 'next/server';
import { apiError, apiSuccess, handleRouteError } from '@/lib/api/response';
import { requireRole } from '@/lib/auth/guard';
import { createAdminClient } from '@/lib/supabase/admin';
import { showroomConfigSchema } from '@/lib/validations/settings';

/** PPN PMK 11/2025 — guardrail #8: hanya ditentukan oleh status PKP. */
const PKP_PPN_RATE = '0.0110';
const NON_PKP_PPN_RATE = '0.0000';

const CONFIG_COLUMNS =
  'id, showroom_name, is_pkp, ppn_rate, monthly_fixed_overhead, average_stock_capacity, target_margin_pct, fast_sell_margin_pct, high_margin_pct, clearance_margin_pct, negotiation_buffer_pct, cost_overrun_threshold_pct, aging_warning_days, aging_critical_days, aging_liquidation_days, rounding_step_amount, installment_rounding_step, updated_at';

/** GET /api/v1/settings/showroom — OWNER, APPRAISER, ADMIN_OPS (SALES tidak boleh). */
export async function GET() {
  try {
    const user = await requireRole(['OWNER', 'APPRAISER', 'ADMIN_OPS']);
    const { data, error } = await createAdminClient()
      .from('showroom_configs')
      .select(CONFIG_COLUMNS)
      .limit(1)
      .maybeSingle();

    if (error) {
      throw error;
    }
    if (!data) {
      return apiError('RESOURCE_NOT_FOUND', 'Konfigurasi showroom belum ada.', 404);
    }

    return apiSuccess(data, 'Konfigurasi showroom berhasil dimuat.', {
      meta: { can_edit: user.role === 'OWNER' },
    });
  } catch (error) {
    return handleRouteError(error);
  }
}

/** PUT /api/v1/settings/showroom — khusus OWNER. */
export async function PUT(request: NextRequest) {
  try {
    const owner = await requireRole(['OWNER']);
    const parsed = showroomConfigSchema.parse(await request.json());
    const adminDb = createAdminClient();

    const { data: current, error: currentError } = await adminDb
      .from('showroom_configs')
      .select(CONFIG_COLUMNS)
      .limit(1)
      .maybeSingle();

    if (currentError) {
      throw currentError;
    }
    if (!current) {
      return apiError('RESOURCE_NOT_FOUND', 'Konfigurasi showroom belum ada.', 404);
    }

    const { data: updated, error: updateError } = await adminDb
      .from('showroom_configs')
      .update({
        ...parsed,
        ppn_rate: parsed.is_pkp ? PKP_PPN_RATE : NON_PKP_PPN_RATE,
        updated_by: owner.id,
      })
      .eq('id', current.id)
      .select(CONFIG_COLUMNS)
      .single();

    if (updateError) {
      throw updateError;
    }

    const { error: auditError } = await adminDb.from('audit_logs').insert({
      actor_user_id: owner.id,
      actor_role: owner.role,
      action: 'UPDATE_SHOWROOM_CONFIG',
      entity_type: 'showroom_configs',
      entity_id: current.id,
      before_data: current,
      after_data: updated,
    });
    if (auditError) {
      console.error('[Settings] Gagal menulis audit log:', auditError.message);
    }

    return apiSuccess(
      updated,
      'Konfigurasi disimpan. Hitung ulang harga unit agar snapshot memakai aturan baru.'
    );
  } catch (error) {
    return handleRouteError(error);
  }
}
