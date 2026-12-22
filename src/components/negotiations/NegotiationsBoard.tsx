'use client';

import Decimal from 'decimal.js';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { formatDateID, formatIDR } from '@/lib/format';
import type { UserRole } from '@/types/database';

type NegoStatus = 'AUTO_APPROVED' | 'PENDING' | 'APPROVED' | 'REJECTED' | 'EXPIRED';

interface NegotiationRow {
  id: string;
  status: NegoStatus;
  customer_name: string;
  offered_price: string;
  payment_method: string;
  target_net_price_snapshot?: string;
  hard_floor_price_snapshot?: string;
  decision_note: string | null;
  created_at: string;
  requester?: { full_name: string } | null;
  vehicle: { id: string; stock_code: string; brand: string; model: string; year: number } | null;
}

const STATUS_LABELS: Record<NegoStatus, string> = {
  AUTO_APPROVED: 'Disetujui otomatis',
  PENDING: 'Menunggu OWNER',
  APPROVED: 'Disetujui',
  REJECTED: 'Ditolak',
  EXPIRED: 'Kedaluwarsa',
};
const STATUS_STYLES: Record<NegoStatus, string> = {
  AUTO_APPROVED: 'bg-emerald-50 text-emerald-800',
  PENDING: 'bg-amber-50 text-amber-800',
  APPROVED: 'bg-emerald-50 text-emerald-800',
  REJECTED: 'bg-rose-50 text-rose-700',
  EXPIRED: 'bg-slate-100 text-slate-500',
};

export function NegotiationsBoard() {
  const [rows, setRows] = useState<NegotiationRow[]>([]);
  const [role, setRole] = useState<UserRole | null>(null);
  const [statusFilter, setStatusFilter] = useState<NegoStatus | ''>('PENDING');
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const response = await fetch(`/api/v1/negotiations${statusFilter ? `?status=${statusFilter}` : ''}`);
      const json = await response.json();
      if (!response.ok || !json.success) {
        throw new Error(json.message ?? 'Gagal memuat negosiasi.');
      }
      setRows(json.data);
      setRole(json.meta?.role ?? null);
    } catch (error) {
      setMessage({ kind: 'error', text: (error as Error).message });
    }
  }, [statusFilter]);

  useEffect(() => {
    void load();
  }, [load]);

  const isOwner = role === 'OWNER';

  async function decide(row: NegotiationRow, decision: 'APPROVED' | 'REJECTED') {
    setBusyId(row.id);
    setMessage(null);
    try {
      const response = await fetch(`/api/v1/negotiations/${row.id}/decision`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': crypto.randomUUID() },
        body: JSON.stringify({ decision, decision_note: notes[row.id]?.trim() || null }),
      });
      const json = await response.json();
      if (!response.ok || !json.success) {
        throw new Error(json.message ?? 'Keputusan gagal diproses.');
      }
      setMessage({ kind: 'ok', text: `Penawaran ${row.customer_name} ${decision === 'APPROVED' ? 'disetujui' : 'ditolak'}.` });
      await load();
    } catch (error) {
      setMessage({ kind: 'error', text: (error as Error).message });
    } finally {
      setBusyId(null);
    }
  }

  return (
    <main className="mx-auto max-w-6xl space-y-6 px-4 py-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Negosiasi Harga</h1>
          <p className="mt-1 text-sm text-slate-600">
            {isOwner
              ? 'Setujui atau tolak penawaran di bawah batas nego mandiri.'
              : 'Status penawaran Anda. Salin ID yang disetujui untuk dipakai saat booking.'}
          </p>
        </div>
        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as NegoStatus | '')} className="rounded-lg border border-slate-300 px-3 py-2 text-sm" aria-label="Filter status">
          <option value="PENDING">Menunggu OWNER</option>
          <option value="APPROVED">Disetujui</option>
          <option value="AUTO_APPROVED">Disetujui otomatis</option>
          <option value="REJECTED">Ditolak</option>
          <option value="">Semua</option>
        </select>
      </div>

      {message ? (
        <p role="status" className={`rounded-lg px-3 py-2 text-sm ${message.kind === 'ok' ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-700'}`}>
          {message.text}
        </p>
      ) : null}

      {rows.length === 0 ? (
        <p className="rounded-2xl border border-slate-200 bg-white px-4 py-8 text-center text-sm text-slate-500">Tidak ada negosiasi.</p>
      ) : null}

      <div className="space-y-3">
        {rows.map((row) => (
          <article key={row.id} className="rounded-2xl border border-slate-200 bg-white p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_STYLES[row.status]}`}>{STATUS_LABELS[row.status]}</span>
                  <span className="text-xs text-slate-500">{formatDateID(row.created_at)}</span>
                </div>
                <h2 className="mt-2 text-base font-semibold text-slate-900">
                  {row.vehicle ? (
                    <Link href={`/vehicles/${row.vehicle.id}`} className="hover:underline">
                      {row.vehicle.brand} {row.vehicle.model} {row.vehicle.year} · {row.vehicle.stock_code}
                    </Link>
                  ) : 'Unit tidak ditemukan'}
                </h2>
                <p className="text-sm text-slate-600">
                  {row.customer_name}
                  {row.requester ? ` · diajukan ${row.requester.full_name}` : ''}
                </p>
              </div>
              <dl className="grid grid-cols-3 gap-4 text-right text-sm">
                <div>
                  <dt className="text-xs text-slate-500">Penawaran</dt>
                  <dd className="font-semibold tabular-nums text-slate-900">{formatIDR(row.offered_price)}</dd>
                </div>
                {row.target_net_price_snapshot ? (
                  <div>
                    <dt className="text-xs text-slate-500">Target net</dt>
                    <dd className="tabular-nums">{formatIDR(row.target_net_price_snapshot)}</dd>
                  </div>
                ) : null}
                {row.hard_floor_price_snapshot ? (
                  <div>
                    <dt className="text-xs text-slate-500">Hard floor</dt>
                    <dd className={`tabular-nums ${new Decimal(row.offered_price).lt(row.hard_floor_price_snapshot) ? 'text-rose-700' : ''}`}>{formatIDR(row.hard_floor_price_snapshot)}</dd>
                  </div>
                ) : null}
              </dl>
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-slate-500">
              ID: <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono">{row.id}</code>
              <button type="button" onClick={() => void navigator.clipboard.writeText(row.id)} className="rounded border border-slate-300 px-2 py-0.5 hover:bg-slate-50">Salin ID</button>
              {row.decision_note ? <span>· Catatan: {row.decision_note}</span> : null}
            </div>

            {isOwner && row.status === 'PENDING' ? (
              <div className="mt-4 flex flex-wrap items-center gap-2">
                <input
                  value={notes[row.id] ?? ''}
                  onChange={(e) => setNotes({ ...notes, [row.id]: e.target.value })}
                  placeholder="Catatan keputusan (opsional)"
                  className="min-w-64 flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                <button type="button" disabled={busyId === row.id} onClick={() => void decide(row, 'APPROVED')} className="rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60">Setujui</button>
                <button type="button" disabled={busyId === row.id} onClick={() => void decide(row, 'REJECTED')} className="rounded-xl bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-60">Tolak</button>
              </div>
            ) : null}
          </article>
        ))}
      </div>
    </main>
  );
}
