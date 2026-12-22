import { NextRequest } from 'next/server';
import { apiError, apiSuccess, handleRouteError } from '@/lib/api/response';
import { requireRole } from '@/lib/auth/guard';
import { isSalesRole } from '@/lib/auth/masking';
import { toDecimal } from '@/lib/pricing/engine';
import { createAdminClient } from '@/lib/supabase/admin';
import { listNegotiationsQuerySchema } from '@/lib/validations/settings';
import { createNegotiationSchema } from '@/lib/validations/transactions';

const MAX_NEGOTIATION_ROWS = 200;

const OWNER_NEGOTIATION_COLUMNS =
  'id, status, customer_name, customer_phone, offered_price, payment_method, target_net_price_snapshot, hard_floor_price_snapshot, decision_note, decided_at, expires_at, created_at, requester:users!negotiation_approvals_requested_by_fkey(full_name), vehicle:vehicles(id, stock_code, brand, model, year)';

// SALES: tanpa snapshot target net & hard floor (guardrail #2).
const SALES_NEGOTIATION_COLUMNS =
  'id, status, customer_name, customer_phone, offered_price, payment_method, decision_note, decided_at, expires_at, created_at, vehicle:vehicles(id, stock_code, brand, model, year)';

/** GET /api/v1/negotiations — OWNER: semua; SALES: pengajuan miliknya (DTO terfilter). */
export async function GET(request: NextRequest) {
  try {
    const user = await requireRole(['SALES', 'OWNER']);
    const query = listNegotiationsQuerySchema.parse(
      Object.fromEntries(request.nextUrl.searchParams)
    );
    const isSales = isSalesRole(user.role);

    let builder = createAdminClient()
      .from('negotiation_approvals')
      .select(isSales ? SALES_NEGOTIATION_COLUMNS : OWNER_NEGOTIATION_COLUMNS)
      .order('created_at', { ascending: false })
      .limit(MAX_NEGOTIATION_ROWS);

    if (query.status) {
      builder = builder.eq('status', query.status);
    }
    if (isSales) {
      builder = builder.eq('requested_by', user.id);
    }

    const { data, error } = await builder;
    if (error) {
      throw error;
    }

    return apiSuccess(data ?? [], 'Daftar negosiasi berhasil dimuat.', {
      meta: { role: user.role, count: data?.length ?? 0 },
    });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await requireRole(['SALES', 'OWNER']);
    const rawBody = await request.json();
    const parsed = createNegotiationSchema.parse(rawBody);

    const adminDb = createAdminClient();

    const { data: vehicle, error: vehicleError } = await adminDb
      .from('vehicles')
      .select('id, status')
      .eq('id', parsed.vehicle_id)
      .maybeSingle();

    if (vehicleError) {
      throw vehicleError;
    }

    if (!vehicle) {
      return apiError(
        'RESOURCE_NOT_FOUND',
        'Unit kendaraan tidak ditemukan.',
        404
      );
    }

    if (!['READY', 'BOOKED'].includes(vehicle.status)) {
      return apiError(
        'VEHICLE_ALREADY_LOCKED',
        'Unit kendaraan tidak berada pada status yang dapat dinegosiasikan.',
        409
      );
    }

    const { data: snapshot, error: snapError } = await adminDb
      .from('pricing_snapshots')
      .select('target_net_price, hard_floor_price')
      .eq('vehicle_id', parsed.vehicle_id)
      .eq('is_current', true)
      .maybeSingle();

    if (snapError) {
      throw snapError;
    }

    if (!snapshot) {
      return apiError(
        'RESOURCE_NOT_FOUND',
        'Snapshot harga aktif belum tersedia untuk unit ini.',
        404
      );
    }

    const offeredPrice = toDecimal(parsed.offered_price);
    const targetNetPrice = toDecimal(String(snapshot.target_net_price));
    const hardFloorPrice = toDecimal(String(snapshot.hard_floor_price));

    const isAutoApproved = offeredPrice.gte(targetNetPrice);
    const status = isAutoApproved ? 'AUTO_APPROVED' : 'PENDING';
    const httpStatus = isAutoApproved ? 201 : 202;

    const { data: inserted, error: insertError } = await adminDb
      .from('negotiation_approvals')
      .insert({
        vehicle_id: parsed.vehicle_id,
        requested_by: user.id,
        customer_name: parsed.customer_name,
        customer_phone: parsed.customer_phone ?? null,
        offered_price: offeredPrice.toFixed(2),
        target_net_price_snapshot: targetNetPrice.toFixed(2),
        hard_floor_price_snapshot: hardFloorPrice.toFixed(2),
        payment_method: parsed.payment_method,
        status,
        decided_at: isAutoApproved ? new Date().toISOString() : null,
      })
      .select(
        'id, vehicle_id, customer_name, offered_price, payment_method, status, created_at'
      )
      .single();

    if (insertError) {
      throw insertError;
    }

    // Masking ketat: SALES tidak menerima hard_floor_price_snapshot
    const responseData = isSalesRole(user.role)
      ? inserted
      : {
          ...inserted,
          target_net_price_snapshot: targetNetPrice.toFixed(2),
          hard_floor_price_snapshot: hardFloorPrice.toFixed(2),
        };

    return apiSuccess(
      responseData,
      isAutoApproved
        ? 'Penawaran memenuhi batas nego mandiri dan langsung AUTO_APPROVED.'
        : 'Penawaran di bawah target net. Diajukan ke antrean persetujuan OWNER (PENDING).',
      { status: httpStatus }
    );
  } catch (error) {
    return handleRouteError(error);
  }
}
