import { NextRequest } from 'next/server';
import { apiError, apiSuccess, handleRouteError } from '@/lib/api/response';
import { requireRole } from '@/lib/auth/guard';
import { createAdminClient } from '@/lib/supabase/admin';
import { negotiationDecisionSchema } from '@/lib/validations/transactions';

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireRole(['OWNER']);
    const idempotencyKey = request.headers.get('Idempotency-Key')?.trim();

    if (!idempotencyKey) {
      return apiError(
        'IDEMPOTENCY_KEY_REQUIRED',
        'Header Idempotency-Key wajib disertakan untuk keputusan negosiasi.',
        400
      );
    }

    const { id } = await context.params;
    const rawBody = await request.json();
    const parsed = negotiationDecisionSchema.parse(rawBody);

    const adminDb = createAdminClient();
    const endpoint = `/api/v1/negotiations/${id}/decision`;

    // Cek idempotency key
    const { data: existingKey } = await adminDb
      .from('idempotency_keys')
      .select('response_status, response_body')
      .eq('key', idempotencyKey)
      .eq('endpoint', endpoint)
      .maybeSingle();

    if (existingKey?.response_body) {
      return apiSuccess(
        existingKey.response_body,
        'Keputusan negosiasi sudah pernah diproses (idempotent).',
        { status: existingKey.response_status ?? 200 }
      );
    }

    const { data: negotiation, error: fetchError } = await adminDb
      .from('negotiation_approvals')
      .select('*')
      .eq('id', id)
      .maybeSingle();

    if (fetchError) {
      throw fetchError;
    }

    if (!negotiation) {
      return apiError(
        'RESOURCE_NOT_FOUND',
        'Pengajuan negosiasi tidak ditemukan.',
        404
      );
    }

    if (negotiation.status !== 'PENDING') {
      return apiError(
        'VEHICLE_ALREADY_LOCKED',
        `Pengajuan negosiasi sudah berstatus ${negotiation.status}.`,
        409
      );
    }

    const decidedAt = new Date().toISOString();
    const { data: updated, error: updateError } = await adminDb
      .from('negotiation_approvals')
      .update({
        status: parsed.decision,
        decision_note: parsed.decision_note ?? null,
        decided_by: user.id,
        decided_at: decidedAt,
      })
      .eq('id', id)
      .select('id, vehicle_id, status, offered_price, decision_note, decided_at')
      .single();

    if (updateError) {
      throw updateError;
    }

    await adminDb.from('audit_logs').insert({
      actor_user_id: user.id,
      actor_role: user.role,
      action: `NEGOTIATION_${parsed.decision}`,
      entity_type: 'negotiation_approvals',
      entity_id: id,
      before_data: { status: negotiation.status },
      after_data: updated,
    });

    await adminDb.from('idempotency_keys').upsert({
      key: idempotencyKey,
      endpoint,
      response_status: 200,
      response_body: updated,
      actor_user_id: user.id,
    });

    return apiSuccess(
      updated,
      parsed.decision === 'APPROVED'
        ? 'Pengajuan diskon berhasil disetujui OWNER.'
        : 'Pengajuan diskon telah ditolak OWNER.'
    );
  } catch (error) {
    return handleRouteError(error);
  }
}
