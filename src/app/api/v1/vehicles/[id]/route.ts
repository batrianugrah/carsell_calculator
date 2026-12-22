import { NextRequest } from 'next/server';
import { apiError, apiSuccess, handleRouteError } from '@/lib/api/response';
import { requireRole } from '@/lib/auth/guard';
import {
  isSalesRole,
  maskPricingSnapshotForRole,
  type RawPricingSnapshot,
} from '@/lib/auth/masking';
import { classifyAgingPhase } from '@/lib/pricing/engine';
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

    const vehicleSelect = isSales
      ? 'id, stock_code, brand, model, variant, year, transmission, fuel_type, color, mileage_km, plate_number, stnk_valid_until, bpkb_ready, status, entry_date, ready_date, market_listing_ref, is_flood_free, is_accident_free, public_qr_slug, photo_urls, price_tag_pdf_url, notes'
      : 'id, stock_code, brand, model, variant, year, transmission, fuel_type, color, mileage_km, plate_number, stnk_valid_until, bpkb_ready, status, entry_date, ready_date, sold_date, acquisition_cost, estimated_recond_cost, estimated_tax_doc_cost, estimated_broker_fee, market_listing_ref, is_flood_free, is_accident_free, public_qr_slug, photo_urls, price_tag_pdf_url, trade_in_group_id, notes';

    const { data: vehicle, error: vehicleError } = await db
      .from('vehicles')
      .select(vehicleSelect)
      .eq('id', id)
      .maybeSingle();

    if (vehicleError) {
      throw vehicleError;
    }

    if (!vehicle) {
      return apiError('RESOURCE_NOT_FOUND', 'Unit kendaraan tidak ditemukan.', 404);
    }

    const v = vehicle as unknown as Record<string, unknown> & {
      id: string;
      status: string;
      entry_date: string;
    };

    if (isSales && !['READY', 'BOOKED'].includes(v.status)) {
      return apiError(
        'FORBIDDEN_FIELD_ACCESS',
        'Role SALES hanya dapat mengakses unit berstatus READY atau BOOKED.',
        403
      );
    }

    const { data: snapshot } = await db
      .from('pricing_snapshots')
      .select('*')
      .eq('vehicle_id', id)
      .eq('is_current', true)
      .maybeSingle();

    const entryMs = new Date(v.entry_date).getTime();
    const stockAgeDays = Number.isNaN(entryMs)
      ? 0
      : Math.max(0, Math.floor((Date.now() - entryMs) / 86_400_000));

    let expenses: Array<Record<string, unknown>> = [];
    if (!isSales) {
      const { data: expenseRows } = await db
        .from('reconditioning_expenses')
        .select('id, category, description, vendor_name, amount, expense_date, created_at')
        .eq('vehicle_id', id)
        .order('expense_date', { ascending: false });
      expenses = (expenseRows ?? []) as Array<Record<string, unknown>>;
    }

    const { data: marketing } = await db
      .from('marketing_contents')
      .select('olx_draft, mobil123_draft, fb_marketplace_draft, whatsapp_draft, qr_scan_count')
      .eq('vehicle_id', id)
      .maybeSingle();

    return apiSuccess(
      {
        vehicle: {
          ...v,
          stock_age_days: stockAgeDays,
          aging_phase: classifyAgingPhase(stockAgeDays),
        },
        current_pricing: snapshot
          ? maskPricingSnapshotForRole(
              snapshot as unknown as RawPricingSnapshot,
              user.role
            )
          : null,
        ...(isSales ? {} : { expenses }),
        marketing: marketing ?? null,
      },
      'Detail kendaraan berhasil dimuat.',
      { meta: { role: user.role } }
    );
  } catch (error) {
    return handleRouteError(error);
  }
}
