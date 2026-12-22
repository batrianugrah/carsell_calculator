import { NextRequest } from 'next/server';
import { apiSuccess, handleRouteError } from '@/lib/api/response';
import { mapRpcError } from '@/lib/api/rpc-errors';
import { requireRole } from '@/lib/auth/guard';
import { createAdminClient } from '@/lib/supabase/admin';
import {
  settleTransactionSchema,
  transactionIdSchema,
} from '@/lib/validations/sales-transactions';

/** POST /api/v1/transactions/[id]/settle — finalisasi SOLD + snapshot laba immutable. */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireRole(['ADMIN_OPS', 'OWNER']);
    const id = transactionIdSchema.parse((await params).id);
    const parsed = settleTransactionSchema.parse(await request.json());

    const { data, error } = await createAdminClient().rpc('settle_transaction_atomic', {
      p_actor_user_id: user.id,
      p_transaction_id: id,
      p_dealer_refund_gross: parsed.dealer_refund_gross,
      p_sales_commission: parsed.sales_commission,
      p_aging_bonus: parsed.aging_bonus,
      p_financing_scheme_id: parsed.financing_scheme_id ?? null,
    });

    if (error) {
      const mapped = mapRpcError(error);
      if (mapped) {
        return mapped;
      }
      throw error;
    }

    return apiSuccess(data, 'Transaksi selesai. Unit berstatus SOLD dan laba telah dikunci.');
  } catch (error) {
    return handleRouteError(error);
  }
}
