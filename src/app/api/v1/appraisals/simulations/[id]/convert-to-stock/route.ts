import crypto from 'node:crypto';
import { NextRequest } from 'next/server';
import { apiError, apiSuccess, handleRouteError } from '@/lib/api/response';
import { requireRole } from '@/lib/auth/guard';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';
import { convertSimulationToStockSchema } from '@/lib/validations/appraisals';

function buildQrSlug(brand: string, model: string, year: number): string {
  const base = `${brand}-${model}-${year}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
  const suffix = crypto.randomBytes(3).toString('hex');
  return `${base || 'unit'}-${suffix}`;
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireRole(['OWNER', 'ADMIN_OPS']);
    const { id } = await context.params;
    const rawBody = await request.json();
    const parsed = convertSimulationToStockSchema.parse(rawBody);

    const supabase = await createClient();

    const { data: simulation, error: fetchError } = await supabase
      .from('pre_purchase_simulations')
      .select('*')
      .eq('id', id)
      .maybeSingle();

    if (fetchError) {
      throw fetchError;
    }

    if (!simulation) {
      return apiError(
        'RESOURCE_NOT_FOUND',
        'Data simulasi tidak ditemukan.',
        404
      );
    }

    if (simulation.converted_vehicle_id) {
      return apiError(
        'VEHICLE_ALREADY_LOCKED',
        'Simulasi ini sudah pernah dikonversi menjadi stok kendaraan.',
        409,
        { converted_vehicle_id: simulation.converted_vehicle_id }
      );
    }

    const brand = simulation.brand ?? 'Umum';
    const model = simulation.model ?? simulation.title;
    const year = simulation.year ?? new Date().getFullYear();
    const publicQrSlug = buildQrSlug(brand, model, year);

    const { data: vehicle, error: insertError } = await supabase
      .from('vehicles')
      .insert({
        stock_code: parsed.stock_code,
        brand,
        model,
        variant: parsed.variant ?? null,
        year,
        transmission: parsed.transmission,
        fuel_type: parsed.fuel_type,
        color: parsed.color ?? null,
        mileage_km: parsed.mileage_km,
        plate_number: parsed.plate_number ?? null,
        status: 'DRAFT',
        acquisition_cost: simulation.candidate_buying_price,
        estimated_recond_cost: simulation.estimated_recond_cost,
        estimated_tax_doc_cost: simulation.estimated_tax_doc_cost,
        estimated_broker_fee: simulation.estimated_broker_fee,
        market_listing_ref: simulation.market_listing_ref,
        public_qr_slug: publicQrSlug,
        notes: parsed.notes ?? null,
        created_by: user.id,
      })
      .select('id, stock_code, status, public_qr_slug')
      .single();

    if (insertError) {
      throw insertError;
    }

    // RLS pre_purchase_simulations tidak mengizinkan ADMIN_OPS UPDATE, sehingga
    // update via client sesi akan "berhasil" dengan 0 baris. Klaim dilakukan via
    // admin client (role sudah diverifikasi requireRole) dan hanya bila belum dikonversi.
    const adminDb = createAdminClient();
    const { data: claimed, error: updateError } = await adminDb
      .from('pre_purchase_simulations')
      .update({ converted_vehicle_id: vehicle.id })
      .eq('id', simulation.id)
      .is('converted_vehicle_id', null)
      .select('id');

    if (updateError || !claimed || claimed.length === 0) {
      // Batalkan unit DRAFT agar tidak ada stok ganda.
      await adminDb.from('vehicles').delete().eq('id', vehicle.id);
      if (updateError) {
        throw updateError;
      }
      return apiError(
        'VEHICLE_ALREADY_LOCKED',
        'Simulasi ini sudah dikonversi oleh pengguna lain.',
        409
      );
    }

    return apiSuccess(
      {
        simulation_id: simulation.id,
        vehicle,
      },
      'Simulasi berhasil dikonversi menjadi stok DRAFT.',
      { status: 201 }
    );
  } catch (error) {
    return handleRouteError(error);
  }
}
