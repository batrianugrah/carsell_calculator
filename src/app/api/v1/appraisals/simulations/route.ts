import { NextRequest } from 'next/server';
import { apiSuccess, handleRouteError } from '@/lib/api/response';
import { requireRole } from '@/lib/auth/guard';
import { createClient } from '@/lib/supabase/server';

export async function GET(request: NextRequest) {
  try {
    await requireRole(['OWNER', 'APPRAISER']);
    const supabase = await createClient();

    const limitParam = Number(
      request.nextUrl.searchParams.get('limit') ?? '20'
    );
    const limit =
      Number.isFinite(limitParam) && limitParam > 0 && limitParam <= 100
        ? Math.floor(limitParam)
        : 20;

    const { data, error } = await supabase
      .from('pre_purchase_simulations')
      .select(
        'id, title, brand, model, year, candidate_buying_price, estimated_recond_cost, estimated_tax_doc_cost, estimated_broker_fee, target_holding_days, daily_holding_rate, market_listing_ref, is_pkp, ppn_rate, projected_total_hpp, scenarios_json, feasibility_status, converted_vehicle_id, created_at'
      )
      .order('created_at', { ascending: false })
      .limit(limit);

    if (error) {
      throw error;
    }

    return apiSuccess(
      data ?? [],
      'Riwayat simulasi kandidat beli berhasil dimuat.',
      { meta: { count: data?.length ?? 0, limit } }
    );
  } catch (error) {
    return handleRouteError(error);
  }
}
