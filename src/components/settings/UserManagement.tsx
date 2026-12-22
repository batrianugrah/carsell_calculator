'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { UserRole } from '@/types/database';

interface UserRow {
  id: string;
  full_name: string;
  email: string;
  phone: string | null;
  is_active: boolean;
  role: { code: UserRole } | { code: UserRole }[] | null;
}

const ROLE_OPTIONS: Array<{ value: UserRole; label: string }> = [
  { value: 'SALES', label: 'Sales' },
  { value: 'APPRAISER', label: 'Appraiser' },
  { value: 'ADMIN_OPS', label: 'Admin Operasional' },
  { value: 'OWNER', label: 'Pemilik' },
];

const EMPTY_FORM = { full_name: '', email: '', phone: '', role: 'SALES' as UserRole, password: '' };

function roleOf(row: UserRow): UserRole | undefined {
  return Array.isArray(row.role) ? row.role[0]?.code : row.role?.code;
}

async function callApi(url: string, method: string, body?: unknown) {
  const response = await fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await response.json();
  if (!response.ok || !json.success) {
    throw new Error(json.message ?? 'Permintaan gagal diproses.');
  }
  return json.data;
}

export function UserManagement({ currentUserId }: { currentUserId: string }) {
  const [users, setUsers] = useState<UserRow[]>([]);
  const [form, setForm] = useState(EMPTY_FORM);
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  const loadUsers = useCallback(async () => {
    try {
      setUsers(await callApi('/api/v1/users', 'GET'));
    } catch (error) {
      setMessage({ kind: 'error', text: (error as Error).message });
    }
  }, []);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

  async function runAction(action: () => Promise<unknown>, successText: string) {
    setIsBusy(true);
    setMessage(null);
    try {
      await action();
      setMessage({ kind: 'ok', text: successText });
      await loadUsers();
      return true;
    } catch (error) {
      setMessage({ kind: 'error', text: (error as Error).message });
      return false;
    } finally {
      setIsBusy(false);
    }
  }

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const ok = await runAction(
      () => callApi('/api/v1/users', 'POST', { ...form, phone: form.phone || null }),
      `Akun ${form.email} berhasil dibuat. Berikan email & kata sandi awal kepada pengguna.`
    );
    if (ok) {
      setForm(EMPTY_FORM);
    }
  }

  function handleResetPassword(user: UserRow) {
    const password = window.prompt(`Kata sandi baru untuk ${user.full_name} (minimal 8 karakter):`);
    if (!password) {
      return;
    }
    void runAction(
      () => callApi(`/api/v1/users/${user.id}`, 'PATCH', { password }),
      `Kata sandi ${user.full_name} berhasil diganti.`
    );
  }

  const inputClass =
    'mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-slate-900 focus:outline-none';

  return (
    <main className="mx-auto max-w-6xl space-y-6 px-4 py-8">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Pengguna & Hak Akses</h1>
        <p className="mt-1 text-sm text-slate-600">
          Buat akun staf, atur role, nonaktifkan akun, atau reset kata sandi.
        </p>
      </div>

      {message ? (
        <p
          role="status"
          className={`rounded-lg px-3 py-2 text-sm ${message.kind === 'ok' ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-700'}`}
        >
          {message.text}
        </p>
      ) : null}

      <form onSubmit={handleCreate} className="grid gap-4 rounded-2xl border border-slate-200 bg-white p-6 md:grid-cols-5">
        <h2 className="text-base font-semibold text-slate-900 md:col-span-5">Tambah Pengguna</h2>
        <label className="text-sm font-medium text-slate-700">
          Nama lengkap
          <input required value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} className={inputClass} />
        </label>
        <label className="text-sm font-medium text-slate-700">
          Email
          <input required type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className={inputClass} />
        </label>
        <label className="text-sm font-medium text-slate-700">
          No. HP (opsional)
          <input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className={inputClass} />
        </label>
        <label className="text-sm font-medium text-slate-700">
          Role
          <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as UserRole })} className={inputClass}>
            {ROLE_OPTIONS.map((r) => (
              <option key={r.value} value={r.value}>{r.label}</option>
            ))}
          </select>
        </label>
        <label className="text-sm font-medium text-slate-700">
          Kata sandi awal
          <input required minLength={8} type="text" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} className={inputClass} />
        </label>
        <div className="md:col-span-5">
          <button type="submit" disabled={isBusy} className="rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60">
            {isBusy ? 'Memproses…' : 'Buat Akun'}
          </button>
        </div>
      </form>

      <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-slate-600">
            <tr>
              <th className="px-4 py-3 font-medium">Nama</th>
              <th className="px-4 py-3 font-medium">Email</th>
              <th className="px-4 py-3 font-medium">Role</th>
              <th className="px-4 py-3 font-medium">Status</th>
              <th className="px-4 py-3 font-medium">Aksi</th>
            </tr>
          </thead>
          <tbody>
            {users.map((user) => {
              const isSelf = user.id === currentUserId;
              return (
                <tr key={user.id} className="border-t border-slate-100">
                  <td className="px-4 py-3 text-slate-900">{user.full_name}{isSelf ? ' (Anda)' : ''}</td>
                  <td className="px-4 py-3 text-slate-600">{user.email}</td>
                  <td className="px-4 py-3">
                    <select
                      disabled={isSelf || isBusy}
                      value={roleOf(user) ?? 'SALES'}
                      onChange={(e) =>
                        void runAction(
                          () => callApi(`/api/v1/users/${user.id}`, 'PATCH', { role: e.target.value }),
                          `Role ${user.full_name} berhasil diubah.`
                        )
                      }
                      className="rounded-lg border border-slate-300 px-2 py-1 text-sm disabled:bg-slate-50"
                    >
                      {ROLE_OPTIONS.map((r) => (
                        <option key={r.value} value={r.value}>{r.label}</option>
                      ))}
                    </select>
                  </td>
                  <td className="px-4 py-3">
                    <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${user.is_active ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>
                      {user.is_active ? 'Aktif' : 'Nonaktif'}
                    </span>
                  </td>
                  <td className="space-x-2 px-4 py-3">
                    <button type="button" disabled={isBusy} onClick={() => handleResetPassword(user)} className="rounded-lg border border-slate-300 px-2 py-1 text-xs hover:bg-slate-50">
                      Reset sandi
                    </button>
                    {!isSelf ? (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          void runAction(
                            () => callApi(`/api/v1/users/${user.id}`, 'PATCH', { is_active: !user.is_active }),
                            `${user.full_name} berhasil ${user.is_active ? 'dinonaktifkan' : 'diaktifkan'}.`
                          )
                        }
                        className="rounded-lg border border-slate-300 px-2 py-1 text-xs hover:bg-slate-50"
                      >
                        {user.is_active ? 'Nonaktifkan' : 'Aktifkan'}
                      </button>
                    ) : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </main>
  );
}
