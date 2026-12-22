import 'server-only';
import { createClient } from '@/lib/supabase/server';
import type {
  ApiErrorCode,
  AuthenticatedUser,
  UserRole,
} from '@/types/database';

export class AuthGuardError extends Error {
  public readonly status: number;
  public readonly errorCode: ApiErrorCode;

  constructor(status: number, errorCode: ApiErrorCode, message: string) {
    super(message);
    this.name = 'AuthGuardError';
    this.status = status;
    this.errorCode = errorCode;
  }
}

interface UserProfileRow {
  id: string;
  auth_user_id: string;
  full_name: string;
  email: string;
  is_active: boolean;
  role: { code: UserRole } | { code: UserRole }[] | null;
}

/**
 * Memverifikasi sesi Supabase Auth dan memastikan role pengguna termasuk dalam `allowedRoles`.
 * Melempar `AuthGuardError` (401 UNAUTHORIZED atau 403 FORBIDDEN_FIELD_ACCESS).
 */
export async function requireRole(
  allowedRoles: readonly UserRole[]
): Promise<AuthenticatedUser> {
  const supabase = await createClient();

  const {
    data: { user: authUser },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !authUser) {
    throw new AuthGuardError(
      401,
      'UNAUTHORIZED',
      'Sesi tidak valid atau Anda belum masuk. Silakan login terlebih dahulu.'
    );
  }

  const { data: profile, error: profileError } = await supabase
    .from('users')
    .select('id, auth_user_id, full_name, email, is_active, role:roles(code)')
    .eq('auth_user_id', authUser.id)
    .maybeSingle<UserProfileRow>();

  if (profileError || !profile || !profile.is_active) {
    throw new AuthGuardError(
      401,
      'UNAUTHORIZED',
      'Akun pengguna tidak ditemukan atau tidak aktif.'
    );
  }

  const roleRecord = Array.isArray(profile.role)
    ? profile.role[0]
    : profile.role;
  const roleCode = roleRecord?.code;

  if (!roleCode || !allowedRoles.includes(roleCode)) {
    throw new AuthGuardError(
      403,
      'FORBIDDEN_FIELD_ACCESS',
      'Anda tidak memiliki hak akses untuk melakukan tindakan atau melihat data ini.'
    );
  }

  return {
    id: profile.id,
    authUserId: profile.auth_user_id,
    fullName: profile.full_name,
    email: profile.email,
    role: roleCode,
    isActive: profile.is_active,
  };
}
