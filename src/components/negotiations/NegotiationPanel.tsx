'use client';

import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import type { UserRole } from '@/types/database';

const NEGOTIATION_ROLES: readonly UserRole[] = ['SALES', 'OWNER'];

interface NegotiationPanelProps {
  vehicleId: string;
  vehicleStatus: string;
  role: UserRole | null;
}

interface NegotiationResult {
  id: string;
  status: string;
}

/** Pengajuan penawaran pelanggan; hasil AUTO_APPROVED/PENDING menentukan alur booking. */
export function NegotiationPanel({ vehicleId, vehicleStatus, role }: NegotiationPanelProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [form, setForm] = useState({ customer_name: '', customer_phone: '', offered_price: '', payment_method: 'CASH' });
  const [result, setResult] = useState<NegotiationResult | null>(null);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  if (!role || !NEGOTIATION_ROLES.includes(role) || vehicleStatus !== 'READY') {
    return null;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsSubmitting(true);
    setErrorText(null);
    setResult(null);
    try {
      const response = await fetch('/api/v1/negotiations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ vehicle_id: vehicleId, ...form, customer_phone: form.customer_phone || null }),
      });
      const json = await response.json();
      if (!response.ok || !json.success) {
        setErrorText(json.message ?? 'Pengajuan negosiasi gagal.');
        return;
      }
      setResult({ id: json.data.id, status: json.data.status });
      setIsOpen(false);
    } catch {
      setErrorText('Gagal terhubung ke server. Coba lagi.');
    } finally {
      setIsSubmitting(false);
    }
  }

  const inputClass =
    'mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums focus:border-slate-900 focus:outline-none';

  return (
    <section className="mb-6 rounded-2xl border border-amber-200 bg-amber-50/40 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">Ajukan Negosiasi</h2>
          <p className="text-sm text-slate-600">
            Penawaran ≥ batas nego mandiri langsung disetujui; di bawahnya menunggu keputusan OWNER.
          </p>
        </div>
        <button type="button" onClick={() => setIsOpen((v) => !v)} className="rounded-xl bg-amber-600 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-700">
          {isOpen ? 'Tutup' : 'Ajukan Penawaran'}
        </button>
      </div>

      {errorText ? <p role="alert" className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{errorText}</p> : null}

      {result ? (
        <div role="status" className="mt-3 rounded-lg bg-white px-3 py-2 text-sm text-slate-700">
          {result.status === 'AUTO_APPROVED'
            ? 'Penawaran langsung disetujui. Gunakan ID ini di form Booking:'
            : 'Penawaran menunggu persetujuan OWNER. Pantau statusnya di menu Negosiasi. ID:'}{' '}
          <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs">{result.id}</code>{' '}
          <Link href="/negotiations" className="text-amber-700 underline">Lihat Negosiasi</Link>
        </div>
      ) : null}

      {isOpen ? (
        <form onSubmit={handleSubmit} className="mt-4 grid gap-4 md:grid-cols-4">
          <label className="text-sm font-medium text-slate-700">
            Nama pelanggan
            <input required minLength={2} value={form.customer_name} onChange={(e) => setForm({ ...form, customer_name: e.target.value })} className={inputClass} />
          </label>
          <label className="text-sm font-medium text-slate-700">
            No. HP
            <input value={form.customer_phone} onChange={(e) => setForm({ ...form, customer_phone: e.target.value })} className={inputClass} />
          </label>
          <label className="text-sm font-medium text-slate-700">
            Harga ditawar (Rp)
            <input required inputMode="numeric" pattern="\d+" value={form.offered_price} onChange={(e) => setForm({ ...form, offered_price: e.target.value })} className={inputClass} />
          </label>
          <label className="text-sm font-medium text-slate-700">
            Metode bayar
            <select value={form.payment_method} onChange={(e) => setForm({ ...form, payment_method: e.target.value })} className={inputClass}>
              <option value="CASH">Tunai</option>
              <option value="CONVENTIONAL">Kredit Konvensional</option>
              <option value="SYARIAH">Kredit Syariah</option>
            </select>
          </label>
          <div className="md:col-span-4">
            <button type="submit" disabled={isSubmitting} className="rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60">
              {isSubmitting ? 'Memproses…' : 'Kirim Penawaran'}
            </button>
          </div>
        </form>
      ) : null}
    </section>
  );
}
