'use client';

import { useState, type FormEvent } from 'react';
import { createClient } from '@/lib/supabase/client';

const MIN_PASSWORD_LENGTH = 8;

export default function AccountPage() {
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage(null);

    if (password.length < MIN_PASSWORD_LENGTH) {
      setMessage({ kind: 'error', text: `Kata sandi minimal ${MIN_PASSWORD_LENGTH} karakter.` });
      return;
    }
    if (password !== confirmation) {
      setMessage({ kind: 'error', text: 'Konfirmasi kata sandi tidak sama.' });
      return;
    }

    setIsSubmitting(true);
    try {
      const { error } = await createClient().auth.updateUser({ password });
      if (error) {
        setMessage({ kind: 'error', text: 'Gagal mengganti kata sandi. Coba kata sandi lain.' });
        return;
      }
      setPassword('');
      setConfirmation('');
      setMessage({ kind: 'ok', text: 'Kata sandi berhasil diganti.' });
    } catch {
      setMessage({ kind: 'error', text: 'Gagal terhubung ke layanan login. Coba beberapa saat lagi.' });
    } finally {
      setIsSubmitting(false);
    }
  }

  const inputClass =
    'mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-slate-900 focus:outline-none';

  return (
    <main className="mx-auto max-w-md px-4 py-8">
      <form onSubmit={handleSubmit} className="rounded-2xl border border-slate-200 bg-white p-6">
        <h1 className="text-xl font-bold tracking-tight text-slate-900">Ganti Kata Sandi</h1>
        <label className="mt-5 block text-sm font-medium text-slate-700">
          Kata sandi baru
          <input type="password" autoComplete="new-password" required value={password} onChange={(e) => setPassword(e.target.value)} className={inputClass} />
        </label>
        <label className="mt-4 block text-sm font-medium text-slate-700">
          Ulangi kata sandi baru
          <input type="password" autoComplete="new-password" required value={confirmation} onChange={(e) => setConfirmation(e.target.value)} className={inputClass} />
        </label>
        {message ? (
          <p role="status" className={`mt-4 rounded-lg px-3 py-2 text-sm ${message.kind === 'ok' ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-700'}`}>
            {message.text}
          </p>
        ) : null}
        <button type="submit" disabled={isSubmitting} className="mt-6 w-full rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60">
          {isSubmitting ? 'Memproses…' : 'Simpan Kata Sandi'}
        </button>
      </form>
    </main>
  );
}
