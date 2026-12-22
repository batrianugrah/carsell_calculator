import { NextRequest } from 'next/server';
import { apiError, apiSuccess, handleRouteError } from '@/lib/api/response';
import { createAdminClient } from '@/lib/supabase/admin';

/**
 * Endpoint Publik QR Kaca Depan (tanpa login).
 * WAJIB hanya mengembalikan data katalog publik — 0% HPP, modal, batas nego, atau dealer_refund.
 */
export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ qr_slug: string }> }
) {
  try {
    const { qr_slug: qrSlug } = await context.params;
    const adminDb = createAdminClient();

    const { data: vehicle, error: vehicleError } = await adminDb
      .from('vehicles')
      .select(
        'id, brand, model, variant, year, transmission, fuel_type, color, mileage_km, stnk_valid_until, bpkb_ready, status, is_flood_free, is_accident_free, public_qr_slug, photo_urls'
      )
      .eq('public_qr_slug', qrSlug)
      .maybeSingle();

    if (vehicleError) {
      throw vehicleError;
    }

    if (!vehicle || !['READY', 'BOOKED'].includes(vehicle.status)) {
      return apiError(
        'RESOURCE_NOT_FOUND',
        'Unit tidak ditemukan atau sudah tidak tersedia.',
        404
      );
    }

    // Hanya ambil listing_price publik! Tidak mengambil target_net/hard_floor/hpp.
    const { data: snapshot } = await adminDb
      .from('pricing_snapshots')
      .select('listing_price')
      .eq('vehicle_id', vehicle.id)
      .eq('is_current', true)
      .maybeSingle();

    // Increment qr_scan_count (non-blocking)
    const { data: marketing } = await adminDb
      .from('marketing_contents')
      .select('id, qr_scan_count')
      .eq('vehicle_id', vehicle.id)
      .maybeSingle();

    if (marketing) {
      await adminDb
        .from('marketing_contents')
        .update({
          qr_scan_count: (marketing.qr_scan_count ?? 0) + 1,
          last_scanned_at: new Date().toISOString(),
        })
        .eq('id', marketing.id);
    } else {
      await adminDb.from('marketing_contents').insert({
        vehicle_id: vehicle.id,
        qr_scan_count: 1,
        last_scanned_at: new Date().toISOString(),
      });
    }

    return apiSuccess(
      {
        public_qr_slug: vehicle.public_qr_slug,
        brand: vehicle.brand,
        model: vehicle.model,
        variant: vehicle.variant,
        year: vehicle.year,
        transmission: vehicle.transmission,
        fuel_type: vehicle.fuel_type,
        color: vehicle.color,
        mileage_km: vehicle.mileage_km,
        stnk_valid_until: vehicle.stnk_valid_until,
        bpkb_ready: vehicle.bpkb_ready,
        status: vehicle.status,
        is_flood_free: vehicle.is_flood_free,
        is_accident_free: vehicle.is_accident_free,
        photo_urls: vehicle.photo_urls,
        listing_price: snapshot ? String(snapshot.listing_price) : null,
      },
      'Informasi publik unit berhasil dimuat.'
    );
  } catch (error) {
    return handleRouteError(error);
  }
}
