'use client';

import { useState, type FormEvent } from 'react';
import { formatIDR } from '@/lib/format';
import type { UserRole } from '@/types/database';

const BOOKING_ROLES: readonly UserRole[] = ['SALES', 'ADMIN_OPS', 'OWNER'];

/** "152000000.00" → "152000000" tanpa konversi ke number (guardrail #1). */
function wholeRupiah(amount: string | null): string {
  return amount ? amount.split('.')[0] ?? '' : '';
}

interface BookingPanelProps {
  vehicleId: string;
  vehicleStatus: string;
  role: UserRole | null;
  listingPrice: string | null;
  minNegoPrice: string | null;
  onBooked: () => void;
}

export function BookingPanel({
  vehicleId,
  vehicleStatus,
  role,
  listingPrice,
  minNegoPrice,
  onBooked,
}: BookingPanelProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [form, setForm] = useState({
    customer_name: '',
    customer_phone: '',
    payment_method: 'CASH',
    deal_price: wholeRupiah(listingPrice),
    booking_fee: '',
    negotiation_id: '',
  });
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  if (!role || !BOOKING_ROLES.includes(role) || vehicleStatus !== 'READY' || !listingPrice) {
    return null;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsSubmitting(true);
    setMessage(null);
    try {
      const response = await fetch('/api/v1/transactions/book', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          vehicle_id: vehicleId,
          customer_name: form.customer_name,
          customer_phone: form.customer_phone || null,
          payment_method: form.payment_method,
          deal_price: form.deal_price,
          booking_fee: form.booking_fee || '0',
          negotiation_id: form.negotiation_id.trim() || null,
        }),
      });
      const json = await response.json();
      if (!response.ok || !json.success) {
        setMessage({ kind: 'error', text: json.message ?? 'Booking gagal diproses.' });
        return;
      }
      setMessage({ kind: 'ok', text: `Booking berhasil: ${json.data.transaction_code}.` });
      setIsOpen(false);
      onBooked();
    } catch {
      setMessage({ kind: 'error', text: 'Gagal terhubung ke server. Coba lagi.' });
    } finally {
      setIsSubmitting(false);
    }
  }

  const inputClass =
    'mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums focus:border-slate-900 focus:outline-none';

  return (
    <section className="mb-6 rounded-2xl border border-emerald-200 bg-emerald-50/40 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">Booking Unit</h2>
          <p className="text-sm text-slate-600">
            Harga iklan <span className="tabular-nums">{formatIDR(listingPrice)}</span>
            {minNegoPrice ? (
              <>
                {' '}· batas nego mandiri <span className="tabular-nums">{formatIDR(minNegoPrice)}</span>
              </>
            ) : null}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setIsOpen((v) => !v)}
          className="rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700"
        >
          {isOpen ? 'Tutup' : 'Booking Sekarang'}
        </button>
      </div>

      {message ? (
        <p role="status" className={`mt-3 rounded-lg px-3 py-2 text-sm ${message.kind === 'ok' ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-50 text-rose-700'}`}>
          {message.text}
        </p>
      ) : null}

      {isOpen ? (
        <form onSubmit={handleSubmit} className="mt-4 grid gap-4 md:grid-cols-3">
          <label className="text-sm font-medium text-slate-700">
            Nama pelanggan
            <input required minLength={2} value={form.customer_name} onChange={(e) => setForm({ ...form, customer_name: e.target.value })} className={inputClass} />
          </label>
          <label className="text-sm font-medium text-slate-700">
            No. HP pelanggan
            <input value={form.customer_phone} onChange={(e) => setForm({ ...form, customer_phone: e.target.value })} className={inputClass} />
          </label>
          <label className="text-sm font-medium text-slate-700">
            Metode pembayaran
            <select value={form.payment_method} onChange={(e) => setForm({ ...form, payment_method: e.target.value })} className={inputClass}>
              <option value="CASH">Tunai</option>
              <option value="CONVENTIONAL">Kredit Konvensional</option>
              <option value="SYARIAH">Kredit Syariah</option>
            </select>
          </label>
          <label className="text-sm font-medium text-slate-700">
            Harga deal (Rp)
            <input required inputMode="numeric" pattern="\d+" value={form.deal_price} onChange={(e) => setForm({ ...form, deal_price: e.target.value })} className={inputClass} />
          </label>
          <label className="text-sm font-medium text-slate-700">
            Uang booking (Rp)
            <input inputMode="numeric" pattern="\d*" value={form.booking_fee} onChange={(e) => setForm({ ...form, booking_fee: e.target.value })} className={inputClass} />
          </label>
          <label className="text-sm font-medium text-slate-700">
            ID negosiasi disetujui (opsional)
            <input value={form.negotiation_id} onChange={(e) => setForm({ ...form, negotiation_id: e.target.value })} placeholder="wajib bila harga < batas nego" className={inputClass} />
          </label>
          <div className="md:col-span-3">
            <button type="submit" disabled={isSubmitting} className="rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60">
              {isSubmitting ? 'Memproses…' : 'Konfirmasi Booking'}
            </button>
          </div>
        </form>
      ) : null}
    </section>
  );
}
