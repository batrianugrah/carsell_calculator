'use client';

import Link from 'next/link';
import { useEffect, useState, type FormEvent } from 'react';

type ConfigForm = Record<string, string | boolean>;

const MONEY_FIELDS: Array<[string, string]> = [
  ['monthly_fixed_overhead', 'Biaya tetap bulanan (Rp)'],
  ['rounding_step_amount', 'Kelipatan pembulatan harga (Rp)'],
  ['installment_rounding_step', 'Kelipatan pembulatan angsuran (Rp)'],
];
const PCT_FIELDS: Array<[string, string]> = [
  ['fast_sell_margin_pct', 'Margin cepat laku (%)'],
  ['target_margin_pct', 'Margin target (%)'],
  ['high_margin_pct', 'Margin tinggi (%)'],
  ['clearance_margin_pct', 'Margin likuidasi (%)'],
  ['negotiation_buffer_pct', 'Buffer negosiasi (%)'],
  ['cost_overrun_threshold_pct', 'Ambang cost overrun (%)'],
];
const INT_FIELDS: Array<[string, string]> = [
  ['average_stock_capacity', 'Rata-rata kapasitas stok (unit)'],
  ['aging_warning_days', 'Aging peringatan (hari)'],
  ['aging_critical_days', 'Aging kritis (hari)'],
  ['aging_liquidation_days', 'Aging likuidasi (hari)'],
];

/** "30000000.00" → "30000000"; "5.50" → "5.5" (tanpa konversi number untuk uang). */
function trimDecimals(value: unknown): string {
  return String(value ?? '').replace(/\.0+$/, '').replace(/(\.\d*[1-9])0+$/, '$1');
}

export function ShowroomSettings() {
  const [form, setForm] = useState<ConfigForm | null>(null);
  const [canEdit, setCanEdit] = useState(false);
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    void (async () => {
      try {
        const response = await fetch('/api/v1/settings/showroom');
        const json = await response.json();
        if (!response.ok || !json.success) {
          throw new Error(json.message ?? 'Gagal memuat konfigurasi.');
        }
        const next: ConfigForm = { showroom_name: json.data.showroom_name, is_pkp: Boolean(json.data.is_pkp) };
        for (const [key] of [...MONEY_FIELDS, ...PCT_FIELDS, ...INT_FIELDS]) {
          next[key] = trimDecimals(json.data[key]);
        }
        setForm(next);
        setCanEdit(Boolean(json.meta?.can_edit));
      } catch (error) {
        setMessage({ kind: 'error', text: (error as Error).message });
      }
    })();
  }, []);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!form) {
      return;
    }
    setIsSaving(true);
    setMessage(null);
    const body: Record<string, unknown> = { ...form };
    for (const [key] of INT_FIELDS) {
      body[key] = Number.parseInt(String(form[key]), 10);
    }
    try {
      const response = await fetch('/api/v1/settings/showroom', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const json = await response.json();
      if (!response.ok || !json.success) {
        const issues = json.details?.issues ? Object.values(json.details.issues).flat().join(' ') : '';
        throw new Error(`${json.message ?? 'Gagal menyimpan.'} ${issues}`.trim());
      }
      setMessage({ kind: 'ok', text: json.message });
    } catch (error) {
      setMessage({ kind: 'error', text: (error as Error).message });
    } finally {
      setIsSaving(false);
    }
  }

  const inputClass =
    'mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums disabled:bg-slate-50 disabled:text-slate-500';

  function renderField([key, label]: [string, string]) {
    return (
      <label key={key} className="text-sm font-medium text-slate-700">
        {label}
        <input
          required
          disabled={!canEdit}
          inputMode="decimal"
          value={String(form?.[key] ?? '')}
          onChange={(e) => setForm((prev) => (prev ? { ...prev, [key]: e.target.value } : prev))}
          className={inputClass}
        />
      </label>
    );
  }

  return (
    <main className="mx-auto max-w-4xl space-y-6 px-4 py-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Pengaturan Showroom</h1>
          <p className="mt-1 text-sm text-slate-600">
            {canEdit ? 'Aturan harga & pajak yang dipakai seluruh perhitungan.' : 'Hanya OWNER yang dapat mengubah pengaturan.'}
          </p>
        </div>
        {canEdit ? (
          <Link href="/settings/users" className="rounded-xl border border-slate-300 px-4 py-2 text-sm hover:bg-white">
            Kelola Pengguna →
          </Link>
        ) : null}
      </div>

      {message ? (
        <p role="status" className={`rounded-lg px-3 py-2 text-sm ${message.kind === 'ok' ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-700'}`}>
          {message.text}
        </p>
      ) : null}

      {form ? (
        <form onSubmit={handleSubmit} className="space-y-6">
          <section className="grid gap-4 rounded-2xl border border-slate-200 bg-white p-6 md:grid-cols-2">
            <h2 className="text-base font-semibold text-slate-900 md:col-span-2">Identitas & Pajak</h2>
            <label className="text-sm font-medium text-slate-700">
              Nama showroom
              <input required disabled={!canEdit} value={String(form.showroom_name)} onChange={(e) => setForm({ ...form, showroom_name: e.target.value })} className={inputClass} />
            </label>
            <label className="flex items-center gap-3 self-end rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-700">
              <input type="checkbox" disabled={!canEdit} checked={Boolean(form.is_pkp)} onChange={(e) => setForm({ ...form, is_pkp: e.target.checked })} />
              Showroom PKP — PPN 1,1% (PMK No. 11 Tahun 2025)
            </label>
          </section>

          <section className="grid gap-4 rounded-2xl border border-slate-200 bg-white p-6 md:grid-cols-3">
            <h2 className="text-base font-semibold text-slate-900 md:col-span-3">Margin & Negosiasi</h2>
            {PCT_FIELDS.map(renderField)}
          </section>

          <section className="grid gap-4 rounded-2xl border border-slate-200 bg-white p-6 md:grid-cols-3">
            <h2 className="text-base font-semibold text-slate-900 md:col-span-3">Biaya Holding & Pembulatan</h2>
            {MONEY_FIELDS.map(renderField)}
          </section>

          <section className="grid gap-4 rounded-2xl border border-slate-200 bg-white p-6 md:grid-cols-4">
            <h2 className="text-base font-semibold text-slate-900 md:col-span-4">Stok & Aging</h2>
            {INT_FIELDS.map(renderField)}
          </section>

          {canEdit ? (
            <button type="submit" disabled={isSaving} className="rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60">
              {isSaving ? 'Menyimpan…' : 'Simpan Pengaturan'}
            </button>
          ) : null}
        </form>
      ) : null}
    </main>
  );
}
