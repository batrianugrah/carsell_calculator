import { NextRequest } from 'next/server';
import { apiError, apiSuccess, handleRouteError } from '@/lib/api/response';
import { requireRole } from '@/lib/auth/guard';
import {
  isSalesRole,
  maskPricingSnapshotForRole,
  type RawPricingSnapshot,
} from '@/lib/auth/masking';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';

export async function GET(
  _request: NextRequest,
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
    const isSales = isSalesRole(user.role);

    const db = isSales ? createAdminClient() : await createClient();

    const { data: snapshot, error } = await db
      .from('pricing_snapshots')
      .select('*')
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

    return apiSuccess(
      maskPricingSnapshotForRole(
        snapshot as unknown as RawPricingSnapshot,
        user.role
      ),
      'Harga aktif unit berhasil dimuat.',
      { meta: { role: user.role, masked: isSales } }
    );
  } catch (error) {
    return handleRouteError(error);
  }
}
