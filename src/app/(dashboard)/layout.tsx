import Link from 'next/link';
import { redirect } from 'next/navigation';
import { AuthGuardError, requireRole } from '@/lib/auth/guard';
import { USER_ROLES, type AuthenticatedUser, type UserRole } from '@/types/database';

export const dynamic = 'force-dynamic';

const ROLE_LABELS: Record<UserRole, string> = {
  OWNER: 'Pemilik',
  APPRAISER: 'Appraiser',
  ADMIN_OPS: 'Admin Operasional',
  SALES: 'Sales',
};

const NAV_ITEMS: Array<{ href: string; label: string; roles: readonly UserRole[] }> = [
  { href: '/predictor', label: 'Forward Deal Predictor', roles: ['OWNER', 'APPRAISER'] },
  { href: '/vehicles', label: 'Inventori', roles: USER_ROLES },
  { href: '/negotiations', label: 'Negosiasi', roles: ['SALES', 'OWNER'] },
  { href: '/transactions', label: 'Transaksi', roles: ['SALES', 'ADMIN_OPS', 'OWNER'] },
  { href: '/settings', label: 'Pengaturan', roles: ['OWNER', 'APPRAISER', 'ADMIN_OPS'] },
  { href: '/account', label: 'Akun Saya', roles: USER_ROLES },
];

async function getSessionUser(): Promise<AuthenticatedUser | null> {
  try {
    return await requireRole(USER_ROLES);
  } catch (error) {
    if (error instanceof AuthGuardError) {
      return null;
    }
    throw error;
  }
}

/**
 * Layout dashboard: wajib login. Otorisasi data tetap dilakukan per Route Handler
 * (requireRole + DTO masking); layout ini hanya gerbang sesi & navigasi sesuai role.
 */
export default async function DashboardLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const user = await getSessionUser();
  if (!user) {
    redirect('/login');
  }

  const navItems = NAV_ITEMS.filter((item) => item.roles.includes(user.role));

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="border-b border-slate-800 bg-slate-900 text-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-6">
            <Link href="/" className="text-sm font-bold tracking-tight">
              AutoPrice Pro
            </Link>
            <nav className="flex gap-4 text-sm text-slate-300">
              {navItems.map((item) => (
                <Link key={item.href} href={item.href} className="hover:text-white">
                  {item.label}
                </Link>
              ))}
            </nav>
          </div>
          <div className="flex items-center gap-3 text-sm">
            <span className="text-slate-300">
              {user.fullName} · {ROLE_LABELS[user.role]}
            </span>
            <form action="/auth/signout" method="post">
              <button
                type="submit"
                className="rounded-lg border border-slate-600 px-3 py-1 text-slate-200 hover:bg-slate-800"
              >
                Keluar
              </button>
            </form>
          </div>
        </div>
      </header>
      {children}
    </div>
  );
}
