import { NextRequest } from 'next/server';
import { z } from 'zod';
import { apiError, apiSuccess, handleRouteError } from '@/lib/api/response';
import { requireRole } from '@/lib/auth/guard';
import { createAdminClient } from '@/lib/supabase/admin';
import { updateUserSchema } from '@/lib/validations/users';

/** PATCH /api/v1/users/[id] — ubah role, status aktif, atau reset kata sandi (khusus OWNER). */
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const owner = await requireRole(['OWNER']);
    const id = z.string().uuid('ID pengguna tidak valid.').parse((await params).id);
    const parsed = updateUserSchema.parse(await request.json());

    // Cegah OWNER mengunci dirinya sendiri dari sistem.
    if (id === owner.id && (parsed.role !== undefined || parsed.is_active === false)) {
      return apiError(
        'FORBIDDEN_FIELD_ACCESS',
        'Anda tidak dapat mengubah role atau menonaktifkan akun Anda sendiri.',
        403
      );
    }

    const adminDb = createAdminClient();
    const { data: target, error: targetError } = await adminDb
      .from('users')
      .select('id, auth_user_id')
      .eq('id', id)
      .maybeSingle();

    if (targetError) {
      throw targetError;
    }
    if (!target) {
      return apiError('RESOURCE_NOT_FOUND', 'Pengguna tidak ditemukan.', 404);
    }

    const updates: { role_id?: string; is_active?: boolean } = {};

    if (parsed.role !== undefined) {
      const { data: role, error: roleError } = await adminDb
        .from('roles')
        .select('id')
        .eq('code', parsed.role)
        .single();
      if (roleError || !role) {
        return apiError('RESOURCE_NOT_FOUND', 'Role tidak ditemukan di database.', 404);
      }
      updates.role_id = role.id;
    }

    if (parsed.is_active !== undefined) {
      updates.is_active = parsed.is_active;
    }

    if (parsed.password !== undefined) {
      const { error: pwError } = await adminDb.auth.admin.updateUserById(
        target.auth_user_id,
        { password: parsed.password }
      );
      if (pwError) {
        return apiError('VALIDATION_ERROR', 'Gagal mengganti kata sandi pengguna.', 422);
      }
    }

    if (Object.keys(updates).length > 0) {
      const { error: updateError } = await adminDb
        .from('users')
        .update(updates)
        .eq('id', id);
      if (updateError) {
        throw updateError;
      }
    }

    return apiSuccess({ id }, 'Data pengguna berhasil diperbarui.');
  } catch (error) {
    return handleRouteError(error);
  }
}
