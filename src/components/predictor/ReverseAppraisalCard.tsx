'use client';

import { useState, type FormEvent } from 'react';
import { formatIDR } from '@/lib/format';

interface MaxBuyResult {
  is_pkp: boolean;
  market_net_ref_price: string;
  target_margin_amount: string;
  ppn_amount: string;
  estimated_recond_cost: string;
  estimated_tax_doc_cost: string;
  estimated_holding_cost: string;
  risk_reserve_cost: string;
  max_buying_price: string;
}

const EMPTY = {
  market_net_ref_price: '',
  target_margin_pct: '',
  estimated_recond_cost: '',
  estimated_tax_doc_cost: '',
  estimated_holding_cost: '',
  risk_reserve_cost: '',
};

const FIELDS: Array<[keyof typeof EMPTY, string]> = [
  ['market_net_ref_price', 'Harga jual net pasar (Rp)'],
  ['target_margin_pct', 'Margin target (%) — kosong = pengaturan'],
  ['estimated_recond_cost', 'Estimasi rekondisi (Rp)'],
  ['estimated_tax_doc_cost', 'Estimasi pajak & surat (Rp)'],
  ['estimated_holding_cost', 'Estimasi holding cost (Rp)'],
  ['risk_reserve_cost', 'Cadangan risiko (Rp)'],
];

/** Reverse Appraisal: berapa harga beli maksimal agar margin target tetap aman. */
export function ReverseAppraisalCard() {
  const [form, setForm] = useState(EMPTY);
  const [result, setResult] = useState<MaxBuyResult | null>(null);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsLoading(true);
    setErrorText(null);
    try {
      const body = Object.fromEntries(Object.entries(form).filter(([, value]) => value.trim() !== ''));
      const response = await fetch('/api/v1/appraisals/simulate-max-buy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const json = await response.json();
      if (!response.ok || !json.success) {
        throw new Error(json.message ?? 'Perhitungan gagal.');
      }
      setResult(json.data);
    } catch (error) {
      setErrorText((error as Error).message);
      setResult(null);
    } finally {
      setIsLoading(false);
    }
  }

  const deductions: Array<[string, string]> = result
    ? [
        ['Margin target', result.target_margin_amount],
        [`PPN ${result.is_pkp ? '1,1%' : '(non-PKP)'}`, result.ppn_amount],
        ['Rekondisi', result.estimated_recond_cost],
        ['Pajak & surat', result.estimated_tax_doc_cost],
        ['Holding cost', result.estimated_holding_cost],
        ['Cadangan risiko', result.risk_reserve_cost],
      ]
    : [];

  return (
    <section className="mx-auto mt-10 max-w-6xl px-4 pb-12">
      <div className="rounded-2xl border border-slate-200 bg-white p-6">
        <h2 className="text-lg font-bold tracking-tight text-slate-900">Reverse Appraisal — Harga Beli Maksimal</h2>
        <p className="mt-1 text-sm text-slate-600">
          Hitung batas atas harga beli dari harga jual pasar, agar margin target tetap terjaga (dibulatkan ke bawah).
        </p>

        <form onSubmit={handleSubmit} className="mt-5 grid gap-4 md:grid-cols-3">
          {FIELDS.map(([key, label]) => (
            <label key={key} className="text-sm font-medium text-slate-700">
              {label}
              <input
                required={key === 'market_net_ref_price'}
                inputMode="decimal"
                value={form[key]}
                onChange={(e) => setForm({ ...form, [key]: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums"
              />
            </label>
          ))}
          <div className="md:col-span-3">
            <button type="submit" disabled={isLoading} className="rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60">
              {isLoading ? 'Menghitung…' : 'Hitung Harga Beli Maksimal'}
            </button>
          </div>
        </form>

        {errorText ? <p role="alert" className="mt-4 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{errorText}</p> : null}

        {result ? (
          <div className="mt-6 grid gap-6 md:grid-cols-2">
            <dl className="space-y-1 text-sm">
              <div className="flex justify-between"><dt className="text-slate-600">Harga jual net pasar</dt><dd className="tabular-nums">{formatIDR(result.market_net_ref_price)}</dd></div>
              {deductions.map(([label, value]) => (
                <div key={label} className="flex justify-between"><dt className="text-slate-600">− {label}</dt><dd className="tabular-nums">{formatIDR(value)}</dd></div>
              ))}
            </dl>
            <div className="rounded-xl bg-emerald-50 p-5">
              <p className="text-sm text-emerald-800">Harga beli maksimal</p>
              <p className="mt-1 text-3xl font-bold tabular-nums text-emerald-900">{formatIDR(result.max_buying_price)}</p>
              <p className="mt-2 text-xs text-emerald-800">Membeli di atas angka ini menggerus margin target.</p>
            </div>
          </div>
        ) : null}
      </div>
    </section>
  );
}
