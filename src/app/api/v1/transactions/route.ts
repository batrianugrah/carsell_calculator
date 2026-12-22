import { NextRequest } from 'next/server';
import { apiSuccess, handleRouteError } from '@/lib/api/response';
import { requireRole } from '@/lib/auth/guard';
import { createAdminClient } from '@/lib/supabase/admin';
import { listTransactionsQuerySchema } from '@/lib/validations/sales-transactions';

const MAX_ROWS = 200;

const FULL_COLUMNS =
  'id, transaction_code, status, customer_name, customer_phone, payment_method, deal_price, booking_fee, ppn_amount, dealer_refund_gross, sales_commission, aging_bonus, snapshot_total_hpp, projected_net_profit, effective_net_profit, trade_in_group_id, booked_at, settled_at, cancelled_at, cancel_reason, vehicle:vehicles(id, stock_code, brand, model, year)';

// SALES: tanpa HPP, refund, komisi, dan laba (guardrail #2).
const SALES_COLUMNS =
  'id, transaction_code, status, customer_name, customer_phone, payment_method, deal_price, booking_fee, booked_at, settled_at, cancelled_at, vehicle:vehicles(id, stock_code, brand, model, year)';

/** GET /api/v1/transactions — daftar transaksi; SALES hanya miliknya dengan DTO terfilter. */
export async function GET(request: NextRequest) {
  try {
    const user = await requireRole(['SALES', 'ADMIN_OPS', 'OWNER']);
    const query = listTransactionsQuerySchema.parse(
      Object.fromEntries(request.nextUrl.searchParams)
    );
    const isSales = user.role === 'SALES';

    let builder = createAdminClient()
      .from('sales_transactions')
      .select(isSales ? SALES_COLUMNS : FULL_COLUMNS)
      .order('booked_at', { ascending: false })
      .limit(MAX_ROWS);

    if (query.status) {
      builder = builder.eq('status', query.status);
    }
    if (isSales) {
      builder = builder.eq('sales_user_id', user.id);
    }

    const { data, error } = await builder;
    if (error) {
      throw error;
    }

    return apiSuccess(data ?? [], 'Daftar transaksi berhasil dimuat.', {
      meta: { role: user.role, count: data?.length ?? 0 },
    });
  } catch (error) {
    return handleRouteError(error);
  }
}
