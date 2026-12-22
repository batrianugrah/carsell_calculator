import { NextRequest } from 'next/server';
import { apiError, apiSuccess, handleRouteError } from '@/lib/api/response';
import { requireRole } from '@/lib/auth/guard';
import { createAdminClient } from '@/lib/supabase/admin';
import { createUserSchema } from '@/lib/validations/users';

const USER_COLUMNS =
  'id, full_name, email, phone, is_active, created_at, role:roles(code)';

/** GET /api/v1/users — daftar pengguna (khusus OWNER). */
export async function GET() {
  try {
    await requireRole(['OWNER']);
    const adminDb = createAdminClient();
    const { data, error } = await adminDb
      .from('users')
      .select(USER_COLUMNS)
      .order('created_at', { ascending: true });

    if (error) {
      throw error;
    }

    return apiSuccess(data ?? [], 'Daftar pengguna berhasil dimuat.');
  } catch (error) {
    return handleRouteError(error);
  }
}

/** POST /api/v1/users — buat akun staf baru (khusus OWNER). */
export async function POST(request: NextRequest) {
  try {
    await requireRole(['OWNER']);
    const parsed = createUserSchema.parse(await request.json());
    const adminDb = createAdminClient();

    const { data: role, error: roleError } = await adminDb
      .from('roles')
      .select('id')
      .eq('code', parsed.role)
      .single();

    if (roleError || !role) {
      return apiError('RESOURCE_NOT_FOUND', 'Role tidak ditemukan di database.', 404);
    }

    const { data: created, error: authError } =
      await adminDb.auth.admin.createUser({
        email: parsed.email,
        password: parsed.password,
        email_confirm: true,
        user_metadata: { full_name: parsed.full_name },
      });

    if (authError || !created.user) {
      const alreadyExists = /already|registered|exists/i.test(authError?.message ?? '');
      return apiError(
        'VALIDATION_ERROR',
        alreadyExists
          ? 'Email sudah terdaftar. Gunakan email lain.'
          : 'Gagal membuat akun login. Periksa email dan kata sandi.',
        alreadyExists ? 409 : 422
      );
    }

    const { data: profile, error: profileError } = await adminDb
      .from('users')
      .insert({
        auth_user_id: created.user.id,
        role_id: role.id,
        full_name: parsed.full_name,
        email: parsed.email,
        phone: parsed.phone ?? null,
      })
      .select(USER_COLUMNS)
      .single();

    if (profileError) {
      // Rollback akun Auth agar tidak ada login tanpa profil/role.
      await adminDb.auth.admin.deleteUser(created.user.id);
      throw profileError;
    }

    return apiSuccess(profile, 'Pengguna baru berhasil dibuat.', { status: 201 });
  } catch (error) {
    return handleRouteError(error);
  }
}
