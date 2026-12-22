'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { formatDateID, formatIDR } from '@/lib/format';
import type { UserRole } from '@/types/database';

type TxStatus = 'BOOKED' | 'SOLD' | 'CANCELLED';

interface TransactionRow {
  id: string;
  transaction_code: string;
  status: TxStatus;
  customer_name: string;
  payment_method: 'CASH' | 'CONVENTIONAL' | 'SYARIAH';
  deal_price: string;
  booking_fee: string;
  booked_at: string;
  settled_at: string | null;
  cancel_reason?: string | null;
  effective_net_profit?: string | null;
  vehicle: { id: string; stock_code: string; brand: string; model: string; year: number } | null;
}

const STATUS_LABELS: Record<TxStatus, string> = { BOOKED: 'Booking', SOLD: 'Terjual', CANCELLED: 'Batal' };
const STATUS_STYLES: Record<TxStatus, string> = {
  BOOKED: 'bg-amber-50 text-amber-800',
  SOLD: 'bg-emerald-50 text-emerald-800',
  CANCELLED: 'bg-slate-100 text-slate-500',
};
const METHOD_LABELS = { CASH: 'Tunai', CONVENTIONAL: 'Kredit Konv.', SYARIAH: 'Syariah' } as const;

async function postJson(url: string, body: unknown) {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const json = await response.json();
  if (!response.ok || !json.success) {
    throw new Error(json.message ?? 'Permintaan gagal diproses.');
  }
  return json;
}

export function TransactionsBoard() {
  const [rows, setRows] = useState<TransactionRow[]>([]);
  const [role, setRole] = useState<UserRole | null>(null);
  const [statusFilter, setStatusFilter] = useState<TxStatus | ''>('BOOKED');
  const [action, setAction] = useState<{ id: string; kind: 'settle' | 'cancel' } | null>(null);
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const query = statusFilter ? `?status=${statusFilter}` : '';
      const response = await fetch(`/api/v1/transactions${query}`);
      const json = await response.json();
      if (!response.ok || !json.success) {
        throw new Error(json.message ?? 'Gagal memuat transaksi.');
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

  const canManage = role === 'OWNER' || role === 'ADMIN_OPS';

  async function submitAction(url: string, body: unknown, successText: string) {
    setIsBusy(true);
    setMessage(null);
    try {
      const json = await postJson(url, body);
      const profit = json.data?.net_profit;
      setMessage({ kind: 'ok', text: profit !== undefined ? `${successText} Laba bersih terkunci ${formatIDR(String(profit))}.` : successText });
      setAction(null);
      await load();
    } catch (error) {
      setMessage({ kind: 'error', text: (error as Error).message });
    } finally {
      setIsBusy(false);
    }
  }

  return (
    <main className="mx-auto max-w-6xl space-y-6 px-4 py-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Transaksi Penjualan</h1>
          <p className="mt-1 text-sm text-slate-600">
            Booking dibuat dari halaman detail unit. Selesaikan (SOLD) atau batalkan booking di sini.
          </p>
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as TxStatus | '')}
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
          aria-label="Filter status"
        >
          <option value="BOOKED">Booking aktif</option>
          <option value="SOLD">Terjual</option>
          <option value="CANCELLED">Batal</option>
          <option value="">Semua</option>
        </select>
      </div>

      {message ? (
        <p role="status" className={`rounded-lg px-3 py-2 text-sm ${message.kind === 'ok' ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-700'}`}>
          {message.text}
        </p>
      ) : null}

      <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-slate-600">
            <tr>
              <th className="px-4 py-3 font-medium">Kode</th>
              <th className="px-4 py-3 font-medium">Unit</th>
              <th className="px-4 py-3 font-medium">Pelanggan</th>
              <th className="px-4 py-3 font-medium">Metode</th>
              <th className="px-4 py-3 text-right font-medium">Harga Deal</th>
              <th className="px-4 py-3 text-right font-medium">Uang Booking</th>
              <th className="px-4 py-3 font-medium">Status</th>
              {canManage ? <th className="px-4 py-3 text-right font-medium">Laba Bersih</th> : null}
              {canManage ? <th className="px-4 py-3 font-medium">Aksi</th> : null}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={canManage ? 9 : 7} className="px-4 py-8 text-center text-slate-500">
                  Belum ada transaksi.
                </td>
              </tr>
            ) : null}
            {rows.map((row) => (
              <TransactionRowView
                key={row.id}
                row={row}
                role={role}
                canManage={canManage}
                isBusy={isBusy}
                activeAction={action?.id === row.id ? action.kind : null}
                onToggle={(kind) => setAction(action?.id === row.id && action.kind === kind ? null : { id: row.id, kind })}
                onSubmit={submitAction}
              />
            ))}
          </tbody>
        </table>
      </div>
    </main>
  );
}

interface RowViewProps {
  row: TransactionRow;
  role: UserRole | null;
  canManage: boolean;
  isBusy: boolean;
  activeAction: 'settle' | 'cancel' | null;
  onToggle: (kind: 'settle' | 'cancel') => void;
  onSubmit: (url: string, body: unknown, successText: string) => Promise<void>;
}

function TransactionRowView({ row, role, canManage, isBusy, activeAction, onToggle, onSubmit }: RowViewProps) {
  return (
    <>
      <tr className="border-t border-slate-100 align-top">
        <td className="px-4 py-3 font-mono text-xs text-slate-700">
          {row.transaction_code}
          <div className="font-sans text-slate-400">{formatDateID(row.booked_at)}</div>
        </td>
        <td className="px-4 py-3">
          {row.vehicle ? (
            <Link href={`/vehicles/${row.vehicle.id}`} className="text-slate-900 hover:underline">
              {row.vehicle.brand} {row.vehicle.model} {row.vehicle.year}
              <div className="text-xs text-slate-500">{row.vehicle.stock_code}</div>
            </Link>
          ) : '—'}
        </td>
        <td className="px-4 py-3 text-slate-700">{row.customer_name}</td>
        <td className="px-4 py-3 text-slate-700">{METHOD_LABELS[row.payment_method]}</td>
        <td className="px-4 py-3 text-right tabular-nums">{formatIDR(row.deal_price)}</td>
        <td className="px-4 py-3 text-right tabular-nums">{formatIDR(row.booking_fee)}</td>
        <td className="px-4 py-3">
          <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_STYLES[row.status]}`}>
            {STATUS_LABELS[row.status]}
          </span>
          {row.cancel_reason ? <div className="mt-1 text-xs text-slate-500">{row.cancel_reason}</div> : null}
        </td>
        {canManage ? (
          <td className="px-4 py-3 text-right tabular-nums">
            {row.status === 'SOLD' && row.effective_net_profit ? formatIDR(row.effective_net_profit) : '—'}
          </td>
        ) : null}
        {canManage ? (
          <td className="space-x-2 whitespace-nowrap px-4 py-3">
            {row.status === 'BOOKED' ? (
              <>
                <button type="button" disabled={isBusy} onClick={() => onToggle('settle')} className="rounded-lg bg-emerald-600 px-2 py-1 text-xs font-semibold text-white hover:bg-emerald-700">
                  Selesaikan
                </button>
                <button type="button" disabled={isBusy} onClick={() => onToggle('cancel')} className="rounded-lg border border-slate-300 px-2 py-1 text-xs hover:bg-slate-50">
                  Batalkan
                </button>
              </>
            ) : null}
          </td>
        ) : null}
      </tr>
      {activeAction === 'settle' ? (
        <tr className="bg-emerald-50/40">
          <td colSpan={9} className="px-4 py-4">
            <SettleForm row={row} isBusy={isBusy} onSubmit={onSubmit} />
          </td>
        </tr>
      ) : null}
      {activeAction === 'cancel' ? (
        <tr className="bg-rose-50/40">
          <td colSpan={9} className="px-4 py-4">
            <CancelForm row={row} canRefund={role === 'OWNER'} isBusy={isBusy} onSubmit={onSubmit} />
          </td>
        </tr>
      ) : null}
    </>
  );
}

const fieldClass = 'mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums';

function SettleForm({ row, isBusy, onSubmit }: { row: TransactionRow; isBusy: boolean; onSubmit: RowViewProps['onSubmit'] }) {
  const [values, setValues] = useState({ sales_commission: '', dealer_refund_gross: '', aging_bonus: '' });
  const isSyariah = row.payment_method === 'SYARIAH';

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void onSubmit(
      `/api/v1/transactions/${row.id}/settle`,
      {
        sales_commission: values.sales_commission || '0',
        dealer_refund_gross: isSyariah ? '0' : values.dealer_refund_gross || '0',
        aging_bonus: values.aging_bonus || '0',
      },
      `${row.transaction_code} selesai (SOLD).`
    );
  }

  return (
    <form onSubmit={handleSubmit} className="grid gap-3 md:grid-cols-4">
      <label className="text-sm font-medium text-slate-700">
        Komisi sales (Rp)
        <input inputMode="numeric" pattern="\d*" value={values.sales_commission} onChange={(e) => setValues({ ...values, sales_commission: e.target.value })} className={fieldClass} />
      </label>
      {!isSyariah ? (
        <label className="text-sm font-medium text-slate-700">
          Refund leasing kotor (Rp)
          <input inputMode="numeric" pattern="\d*" value={values.dealer_refund_gross} onChange={(e) => setValues({ ...values, dealer_refund_gross: e.target.value })} className={fieldClass} />
        </label>
      ) : (
        <p className="self-end text-xs text-slate-500">Syariah: refund leasing selalu Rp0 (anti double pricing).</p>
      )}
      <label className="text-sm font-medium text-slate-700">
        Bonus aging (Rp)
        <input inputMode="numeric" pattern="\d*" value={values.aging_bonus} onChange={(e) => setValues({ ...values, aging_bonus: e.target.value })} className={fieldClass} />
      </label>
      <div className="self-end">
        <button type="submit" disabled={isBusy} className="rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60">
          Konfirmasi Terjual
        </button>
      </div>
      <p className="text-xs text-slate-500 md:col-span-4">
        PPN, HPP, dan laba dihitung ulang di server dan dikunci permanen setelah konfirmasi.
      </p>
    </form>
  );
}

function CancelForm({ row, canRefund, isBusy, onSubmit }: { row: TransactionRow; canRefund: boolean; isBusy: boolean; onSubmit: RowViewProps['onSubmit'] }) {
  const [reason, setReason] = useState('');
  const [forfeit, setForfeit] = useState(true);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void onSubmit(
      `/api/v1/transactions/${row.id}/cancel`,
      { cancel_reason: reason, forfeit_booking_fee: forfeit },
      `${row.transaction_code} dibatalkan; unit kembali READY.`
    );
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-wrap items-end gap-3">
      <label className="min-w-64 flex-1 text-sm font-medium text-slate-700">
        Alasan pembatalan
        <input required minLength={3} value={reason} onChange={(e) => setReason(e.target.value)} className={fieldClass} />
      </label>
      {canRefund ? (
        <label className="flex items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" checked={forfeit} onChange={(e) => setForfeit(e.target.checked)} />
          Uang booking hangus ({formatIDR(row.booking_fee)})
        </label>
      ) : (
        <p className="text-xs text-slate-500">Uang booking {formatIDR(row.booking_fee)} otomatis hangus.</p>
      )}
      <button type="submit" disabled={isBusy} className="rounded-xl bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-60">
        Konfirmasi Batal
      </button>
    </form>
  );
}
