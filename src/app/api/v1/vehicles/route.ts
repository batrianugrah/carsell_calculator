import { NextRequest } from 'next/server';
import { apiSuccess, handleRouteError } from '@/lib/api/response';
import { requireRole } from '@/lib/auth/guard';
import { isSalesRole } from '@/lib/auth/masking';
import { classifyAgingPhase } from '@/lib/pricing/engine';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';

export async function GET(request: NextRequest) {
  try {
    const user = await requireRole([
      'OWNER',
      'APPRAISER',
      'ADMIN_OPS',
      'SALES',
    ]);
    const statusFilter = request.nextUrl.searchParams.get('status');
    const search = request.nextUrl.searchParams.get('q')?.trim().toLowerCase();

    // SALES diblokir oleh RLS dari tabel vehicles secara langsung, sehingga
    // server-side Route Handler mengambil hanya kolom publik/sales via admin client
    // dan melakukan DTO masking ketat sebelum dikirim ke client.
    const db = isSalesRole(user.role)
      ? createAdminClient()
      : await createClient();

    const baseSelect = isSalesRole(user.role)
      ? 'id, stock_code, brand, model, variant, year, transmission, fuel_type, color, mileage_km, plate_number, stnk_valid_until, bpkb_ready, status, entry_date, ready_date, market_listing_ref, is_flood_free, is_accident_free, public_qr_slug, photo_urls'
      : 'id, stock_code, brand, model, variant, year, transmission, fuel_type, color, mileage_km, plate_number, stnk_valid_until, bpkb_ready, status, entry_date, ready_date, sold_date, acquisition_cost, market_listing_ref, is_flood_free, is_accident_free, public_qr_slug, photo_urls, trade_in_group_id';

    let query = db
      .from('vehicles')
      .select(baseSelect)
      .order('entry_date', { ascending: true });

    if (isSalesRole(user.role)) {
      query = query.in('status', ['READY', 'BOOKED']);
    } else if (statusFilter) {
      query = query.eq('status', statusFilter);
    }

    const { data: vehicles, error } = await query;
    if (error) {
      throw error;
    }

    const vehicleRows = (vehicles ?? []) as unknown as Array<
      Record<string, unknown> & { id: string; entry_date: string }
    >;

    const vehicleIds = vehicleRows.map((v) => v.id);
    const snapshotMap = new Map<
      string,
      { listing_price: string; min_autonomous_nego_price: string; total_hpp?: string }
    >();

    if (vehicleIds.length > 0) {
      const snapSelect = isSalesRole(user.role)
        ? 'vehicle_id, listing_price, min_autonomous_nego_price'
        : 'vehicle_id, listing_price, min_autonomous_nego_price, total_hpp';

      const { data: snapshots } = await db
        .from('pricing_snapshots')
        .select(snapSelect)
        .in('vehicle_id', vehicleIds)
        .eq('is_current', true);

      for (const s of (snapshots ?? []) as unknown as Array<{
        vehicle_id: string;
        listing_price: string;
        min_autonomous_nego_price: string;
        total_hpp?: string;
      }>) {
        snapshotMap.set(s.vehicle_id, {
          listing_price: String(s.listing_price),
          min_autonomous_nego_price: String(s.min_autonomous_nego_price),
          ...(isSalesRole(user.role) || s.total_hpp === undefined
            ? {}
            : { total_hpp: String(s.total_hpp) }),
        });
      }
    }

    const nowMs = Date.now();
    const items = vehicleRows
      .filter((v) => {
        if (!search) return true;
        const haystack = [v.stock_code, v.brand, v.model, v.variant, v.plate_number]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        return haystack.includes(search);
      })
      .map((v) => {
        const entryMs = new Date(v.entry_date).getTime();
        const stockAgeDays = Number.isNaN(entryMs)
          ? 0
          : Math.max(0, Math.floor((nowMs - entryMs) / 86_400_000));
        const pricing = snapshotMap.get(v.id) ?? null;

        return {
          ...v,
          stock_age_days: stockAgeDays,
          aging_phase: classifyAgingPhase(stockAgeDays),
          current_pricing: pricing,
        };
      });

    return apiSuccess(items, 'Daftar inventori kendaraan berhasil dimuat.', {
      meta: { count: items.length, role: user.role },
    });
  } catch (error) {
    return handleRouteError(error);
  }
}
