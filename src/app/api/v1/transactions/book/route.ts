import { NextRequest } from 'next/server';
import { apiSuccess, handleRouteError } from '@/lib/api/response';
import { mapRpcError } from '@/lib/api/rpc-errors';
import { requireRole } from '@/lib/auth/guard';
import { createAdminClient } from '@/lib/supabase/admin';
import { bookVehicleSchema } from '@/lib/validations/sales-transactions';

/** POST /api/v1/transactions/book — kunci unit READY menjadi BOOKED (RPC atomik). */
export async function POST(request: NextRequest) {
  try {
    const user = await requireRole(['SALES', 'ADMIN_OPS', 'OWNER']);
    const parsed = bookVehicleSchema.parse(await request.json());

    const { data, error } = await createAdminClient().rpc('book_vehicle_atomic', {
      p_actor_user_id: user.id,
      p_vehicle_id: parsed.vehicle_id,
      p_customer_name: parsed.customer_name,
      p_customer_phone: parsed.customer_phone ?? null,
      p_payment_method: parsed.payment_method,
      p_deal_price: parsed.deal_price,
      p_booking_fee: parsed.booking_fee,
      p_negotiation_id: parsed.negotiation_id ?? null,
      p_sales_user_id: user.role === 'SALES' ? null : parsed.sales_user_id ?? null,
    });

    if (error) {
      const mapped = mapRpcError(error);
      if (mapped) {
        return mapped;
      }
      throw error;
    }

    // Respons booking tidak memuat data rahasia (aman untuk SALES).
    return apiSuccess(data, 'Unit berhasil di-booking.', { status: 201 });
  } catch (error) {
    return handleRouteError(error);
  }
}
