import { NextRequest } from 'next/server';
import { apiSuccess, handleRouteError } from '@/lib/api/response';
import { mapRpcError } from '@/lib/api/rpc-errors';
import { requireRole } from '@/lib/auth/guard';
import { createAdminClient } from '@/lib/supabase/admin';
import {
  cancelTransactionSchema,
  transactionIdSchema,
} from '@/lib/validations/sales-transactions';

/** POST /api/v1/transactions/[id]/cancel — booking batal, unit kembali READY. */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireRole(['ADMIN_OPS', 'OWNER']);
    const id = transactionIdSchema.parse((await params).id);
    const parsed = cancelTransactionSchema.parse(await request.json());

    const { data, error } = await createAdminClient().rpc('cancel_booking_atomic', {
      p_actor_user_id: user.id,
      p_transaction_id: id,
      p_cancel_reason: parsed.cancel_reason,
      p_forfeit_booking_fee: parsed.forfeit_booking_fee,
    });

    if (error) {
      const mapped = mapRpcError(error);
      if (mapped) {
        return mapped;
      }
      throw error;
    }

    return apiSuccess(data, 'Booking dibatalkan. Unit kembali READY.');
  } catch (error) {
    return handleRouteError(error);
  }
}
