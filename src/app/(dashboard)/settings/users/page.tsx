import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { UserManagement } from '@/components/settings/UserManagement';
import { AuthGuardError, requireRole } from '@/lib/auth/guard';

export const metadata: Metadata = {
  title: 'Pengguna — AutoPrice Pro',
};

export default async function UsersSettingsPage() {
  let ownerId: string;
  try {
    ownerId = (await requireRole(['OWNER'])).id;
  } catch (error) {
    if (error instanceof AuthGuardError) {
      redirect(error.status === 401 ? '/login' : '/vehicles');
    }
    throw error;
  }
  return <UserManagement currentUserId={ownerId} />;
}
