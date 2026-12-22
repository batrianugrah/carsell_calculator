'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  Calculator,
  CheckCircle2,
  Copy,
  QrCode,
  RefreshCw,
  ShieldAlert,
  Wrench,
} from 'lucide-react';
import { formatDateID, formatIDR, formatPercent } from '@/lib/format';
import { NegotiationPanel } from '@/components/negotiations/NegotiationPanel';
import { BookingPanel } from '@/components/transactions/BookingPanel';
import type { UserRole } from '@/types/database';

type TabKey = 'pricing' | 'simulator' | 'expenses' | 'marketing';

interface DetailPayload {
  vehicle: {
    id: string;
    stock_code: string;
    brand: string;
    model: string;
    variant: string | null;
    year: number;
    transmission: string;
    fuel_type: string;
    mileage_km: number;
    plate_number: string | null;
    status: string;
    stock_age_days: number;
    aging_phase: string;
    is_flood_free: boolean;
    is_accident_free: boolean;
    public_qr_slug: string;
  };
  current_pricing: {
    listing_price: string;
    min_autonomous_nego_price: string;
    target_net_price?: string;
    hard_floor_price?: string;
    clearance_price?: string;
    total_hpp?: string;
    acquisition_cost?: string;
    reconditioning_cost?: string;
    tax_doc_cost?: string;
    broker_commission_cost?: string;
    holding_cost?: string;
    is_pkp?: boolean;
    ppn_rate?: string;
    target_margin_pct?: string;
  } | null;
  expenses?: Array<{
    id: string;
    category: string;
    description: string;
    vendor_name: string | null;
    amount: string;
    expense_date: string;
  }>;
  marketing: {
    olx_draft: string | null;
    mobil123_draft: string | null;
    fb_marketplace_draft: string | null;
    whatsapp_draft: string | null;
    qr_scan_count: number;
  } | null;
}

interface PaymentSimResult {
  tenor_months: number;
  cash: {
    deal_price: string;
    total_upfront: string;
  };
  conventional: {
    otr_price: string;
    dp_amount: string;
    principal_loan: string;
    monthly_installment: string;
    tdp_addm: string;
  };
  syariah: {
    deal_price: string;
    dp_amount: string;
    financing_principal: string;
    locked_margin_amount: string;
    akad_price: string;
    monthly_installment: string;
    tdp_syariah: string;
  };
  owner_profit_summary?: {
    total_hpp: string;
    cash_net_profit: string;
    conventional_dealer_refund_gross: string;
    conventional_net_profit: string;
    conventional_profit_without_refund: string;
    conventional_passes_no_refund_guardrail: boolean;
    syariah_dealer_refund_gross: string;
    syariah_net_profit: string;
  };
}

export function VehicleDetail({ vehicleId }: { vehicleId: string }) {
  const [data, setData] = useState<DetailPayload | null>(null);
  const [role, setRole] = useState<UserRole | null>(null);
  const [activeTab, setActiveTab] = useState<TabKey>('pricing');
  const [isLoading, setIsLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Simulator state
  const [tenorMonths, setTenorMonths] = useState('48');
  const [convDpPct, setConvDpPct] = useState('20');
  const [syariahDpPct, setSyariahDpPct] = useState('25');
  const [simResult, setSimResult] = useState<PaymentSimResult | null>(null);
  const [isSimulating, setIsSimulating] = useState(false);
  const [isRecalculating, setIsRecalculating] = useState(false);

  const loadDetail = useCallback(async () => {
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const response = await fetch(`/api/v1/vehicles/${vehicleId}`);
      const json = await response.json();
      if (!response.ok || !json.success) {
        setErrorMsg(json.message ?? 'Detail unit gagal dimuat.');
        return;
      }
      setData(json.data);
      setRole((json.meta?.role as UserRole) ?? null);
    } catch {
      setErrorMsg('Gagal menghubungi API detail unit.');
    } finally {
      setIsLoading(false);
    }
  }, [vehicleId]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  const isSales = role === 'SALES';
  const canRecalculate = role === 'OWNER' || role === 'ADMIN_OPS';

  async function handleRecalculate() {
    setIsRecalculating(true);
    setFeedback(null);
    try {
      const response = await fetch(
        `/api/v1/vehicles/${vehicleId}/pricing/calculate`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({}),
        }
      );
      const json = await response.json();
      if (!response.ok || !json.success) {
        setFeedback({
          type: 'error',
          text: json.message ?? 'Gagal menghitung ulang harga.',
        });
        return;
      }
      setFeedback({
        type: 'success',
        text: 'Snapshot harga 4 lapis berhasil diperbarui.',
      });
      void loadDetail();
    } catch {
      setFeedback({
        type: 'error',
        text: 'Gagal menghubungi API hitung harga.',
      });
    } finally {
      setIsRecalculating(false);
    }
  }

  async function handleSimulatePayment() {
    setIsSimulating(true);
    setFeedback(null);
    try {
      const response = await fetch(
        `/api/v1/vehicles/${vehicleId}/simulate-payment`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            tenor_months: Number(tenorMonths) || 48,
            conventional_dp_pct: convDpPct,
            syariah_dp_pct: syariahDpPct,
          }),
        }
      );
      const json = await response.json();
      if (!response.ok || !json.success) {
        setFeedback({
          type: 'error',
          text: json.message ?? 'Gagal menjalankan simulasi pembayaran.',
        });
        return;
      }
      setSimResult(json.data);
    } catch {
      setFeedback({
        type: 'error',
        text: 'Gagal menghubungi API simulator pembayaran.',
      });
    } finally {
      setIsSimulating(false);
    }
  }

  async function copyText(text: string, label: string) {
    try {
      await navigator.clipboard.writeText(text);
      setFeedback({ type: 'success', text: `${label} berhasil disalin.` });
    } catch {
      setFeedback({ type: 'error', text: `Gagal menyalin ${label}.` });
    }
  }

  if (isLoading) {
    return (
      <div className="mx-auto max-w-6xl px-4 py-12 text-center text-sm text-slate-500">
        Memuat detail kendaraan...
      </div>
    );
  }

  if (errorMsg || !data) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-12">
        <div className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <ShieldAlert className="h-5 w-5 shrink-0" />
          <span>{errorMsg ?? 'Unit tidak ditemukan.'}</span>
        </div>
        <Link
          href="/vehicles"
          className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-slate-700 hover:underline"
        >
          <ArrowLeft className="h-4 w-4" />
          Kembali ke Inventori
        </Link>
      </div>
    );
  }

  const { vehicle, current_pricing: pricing, expenses, marketing } = data;

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 lg:px-8">
      <Link
        href="/vehicles"
        className="mb-4 inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        Kembali ke Daftar Inventori
      </Link>

      <header className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <p className="tabular-nums text-xs font-semibold uppercase tracking-widest text-emerald-600">
            {vehicle.stock_code} · {vehicle.status} · {vehicle.stock_age_days} Hari
          </p>
          <h1 className="mt-1 text-2xl font-bold text-slate-900">
            {vehicle.brand} {vehicle.model} {vehicle.variant ?? ''} ({vehicle.year})
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            {vehicle.transmission} · {vehicle.fuel_type} ·{' '}
            {vehicle.mileage_km.toLocaleString('id-ID')} km
            {vehicle.plate_number ? ` · ${vehicle.plate_number}` : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {vehicle.is_flood_free && (
            <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700">
              Bebas Banjir
            </span>
          )}
          {vehicle.is_accident_free && (
            <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700">
              Bebas Tabrak
            </span>
          )}
        </div>
      </header>

      {feedback && (
        <div
          className={`mb-5 flex items-center gap-2 rounded-xl border px-4 py-3 text-sm ${
            feedback.type === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-rose-200 bg-rose-50 text-rose-800'
          }`}
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{feedback.text}</span>
        </div>
      )}

      <NegotiationPanel vehicleId={vehicle.id} vehicleStatus={vehicle.status} role={role} />

      <BookingPanel
        key={`${vehicle.status}-${data.current_pricing?.listing_price ?? ''}`}
        vehicleId={vehicle.id}
        vehicleStatus={vehicle.status}
        role={role}
        listingPrice={data.current_pricing?.listing_price ?? null}
        minNegoPrice={data.current_pricing?.min_autonomous_nego_price ?? null}
        onBooked={() => void loadDetail()}
      />

      {/* Tabs */}
      <nav className="mb-6 flex flex-wrap gap-2 border-b border-slate-200 pb-2">
        <button
          type="button"
          onClick={() => setActiveTab('pricing')}
          className={`rounded-lg px-3.5 py-2 text-xs font-semibold ${
            activeTab === 'pricing'
              ? 'bg-slate-900 text-white'
              : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          Ringkasan & Harga
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('simulator')}
          className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold ${
            activeTab === 'simulator'
              ? 'bg-slate-900 text-white'
              : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <Calculator className="h-3.5 w-3.5" />
          Simulator Kredit
        </button>
        {!isSales && (
          <button
            type="button"
            onClick={() => setActiveTab('expenses')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold ${
              activeTab === 'expenses'
                ? 'bg-slate-900 text-white'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Wrench className="h-3.5 w-3.5" />
            Pengeluaran Bengkel
          </button>
        )}
        <button
          type="button"
          onClick={() => setActiveTab('marketing')}
          className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold ${
            activeTab === 'marketing'
              ? 'bg-slate-900 text-white'
              : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <QrCode className="h-3.5 w-3.5" />
          Marketing & QR
        </button>
      </nav>

      {/* Tab 1: Ringkasan & Harga */}
      {activeTab === 'pricing' && (
        <section className="space-y-5">
          {!pricing ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-600">
              Snapshot harga aktif belum dibuat untuk unit ini.
              {canRecalculate && (
                <div className="mt-4">
                  <button
                    type="button"
                    disabled={isRecalculating}
                    onClick={() => void handleRecalculate()}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${isRecalculating ? 'animate-spin' : ''}`} />
                    Hitung Harga 4 Lapis
                  </button>
                </div>
              )}
            </div>
          ) : isSales ? (
            /* Tampilan terfilter khusus SALES */
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
                <p className="text-xs font-medium text-slate-500">
                  Harga Iklan Resmi
                </p>
                <p className="tabular-nums mt-2 text-3xl font-bold text-slate-900">
                  {formatIDR(pricing.listing_price)}
                </p>
              </div>
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50/50 p-6 shadow-sm">
                <p className="text-xs font-medium text-emerald-700">
                  Batas Nego Mandiri Sales
                </p>
                <p className="tabular-nums mt-2 text-3xl font-bold text-emerald-700">
                  {formatIDR(pricing.min_autonomous_nego_price)}
                </p>
                <p className="mt-1 text-xs text-emerald-800/80">
                  Penawaran di bawah nominal ini wajib diajukan ke OWNER.
                </p>
              </div>
            </div>
          ) : (
            /* Tampilan lengkap khusus OWNER / APPRAISER / ADMIN_OPS */
            <>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                  <p className="text-xs text-slate-500">Hard Floor (Impas)</p>
                  <p className="tabular-nums mt-1 text-xl font-bold text-rose-700">
                    {pricing.hard_floor_price
                      ? formatIDR(pricing.hard_floor_price)
                      : '-'}
                  </p>
                </div>
                <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                  <p className="text-xs text-slate-500">Clearance (Likuidasi)</p>
                  <p className="tabular-nums mt-1 text-xl font-bold text-amber-700">
                    {pricing.clearance_price
                      ? formatIDR(pricing.clearance_price)
                      : '-'}
                  </p>
                </div>
                <div className="rounded-2xl border border-emerald-200 bg-emerald-50/50 p-4 shadow-sm">
                  <p className="text-xs text-emerald-700">Target Net / Batas Nego</p>
                  <p className="tabular-nums mt-1 text-xl font-bold text-emerald-700">
                    {pricing.target_net_price
                      ? formatIDR(pricing.target_net_price)
                      : formatIDR(pricing.min_autonomous_nego_price)}
                  </p>
                </div>
                <div className="rounded-2xl border border-slate-200 bg-slate-900 p-4 text-white shadow-sm">
                  <p className="text-xs text-slate-300">Harga Iklan (Listing)</p>
                  <p className="tabular-nums mt-1 text-xl font-bold">
                    {formatIDR(pricing.listing_price)}
                  </p>
                </div>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <div className="mb-3 flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-slate-900">
                    Breakdown HPP Riil ({pricing.is_pkp ? 'PKP — PPN 1,1%' : 'Non-PKP — PPN 0%'})
                  </h2>
                  {canRecalculate && (
                    <button
                      type="button"
                      disabled={isRecalculating}
                      onClick={() => void handleRecalculate()}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${isRecalculating ? 'animate-spin' : ''}`} />
                      Hitung Ulang
                    </button>
                  )}
                </div>
                <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
                  <div>
                    <dt className="text-xs text-slate-500">Modal Beli</dt>
                    <dd className="tabular-nums font-semibold">
                      {pricing.acquisition_cost
                        ? formatIDR(pricing.acquisition_cost)
                        : '-'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Rekondisi</dt>
                    <dd className="tabular-nums font-semibold">
                      {pricing.reconditioning_cost
                        ? formatIDR(pricing.reconditioning_cost)
                        : '-'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Pajak / Surat</dt>
                    <dd className="tabular-nums font-semibold">
                      {pricing.tax_doc_cost ? formatIDR(pricing.tax_doc_cost) : '-'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Komisi Makelar</dt>
                    <dd className="tabular-nums font-semibold">
                      {pricing.broker_commission_cost
                        ? formatIDR(pricing.broker_commission_cost)
                        : '-'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Holding Cost</dt>
                    <dd className="tabular-nums font-semibold">
                      {pricing.holding_cost ? formatIDR(pricing.holding_cost) : '-'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Total HPP</dt>
                    <dd className="tabular-nums font-bold text-slate-900">
                      {pricing.total_hpp ? formatIDR(pricing.total_hpp) : '-'}
                    </dd>
                  </div>
                </dl>
                {pricing.target_margin_pct && (
                  <p className="tabular-nums mt-3 text-xs text-slate-500">
                    Target margin snapshot: {formatPercent(pricing.target_margin_pct)}
                  </p>
                )}
              </div>
            </>
          )}
        </section>
      )}

      {/* Tab 2: Simulator Kredit */}
      {activeTab === 'simulator' && (
        <section className="space-y-5">
          <div className="flex flex-wrap items-end gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div>
              <label className="block text-xs font-medium text-slate-700">
                Tenor (Bulan)
              </label>
              <input
                type="number"
                value={tenorMonths}
                onChange={(e) => setTenorMonths(e.target.value)}
                className="tabular-nums mt-1 w-28 rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">
                DP Konvensional (%)
              </label>
              <input
                type="text"
                value={convDpPct}
                onChange={(e) => setConvDpPct(e.target.value)}
                className="tabular-nums mt-1 w-28 rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">
                DP Syariah (%)
              </label>
              <input
                type="text"
                value={syariahDpPct}
                onChange={(e) => setSyariahDpPct(e.target.value)}
                className="tabular-nums mt-1 w-28 rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
              />
            </div>
            <button
              type="button"
              disabled={isSimulating}
              onClick={() => void handleSimulatePayment()}
              className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              {isSimulating ? 'Menghitung...' : 'Bandingkan 3 Skema'}
            </button>
          </div>

          {simResult && (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              {/* Cash */}
              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <p className="text-xs font-semibold uppercase text-slate-500">
                  Cash (Tunai)
                </p>
                <p className="tabular-nums mt-2 text-2xl font-bold text-slate-900">
                  {formatIDR(simResult.cash.deal_price)}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Tanpa cicilan / margin pembiayaan.
                </p>
              </div>

              {/* Konvensional */}
              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <p className="text-xs font-semibold uppercase text-sky-700">
                  Kredit Konvensional
                </p>
                <p className="tabular-nums mt-2 text-2xl font-bold text-slate-900">
                  {formatIDR(simResult.conventional.monthly_installment)}/bln
                </p>
                <dl className="mt-3 space-y-1 text-xs text-slate-600">
                  <div className="flex justify-between">
                    <dt>OTR</dt>
                    <dd className="tabular-nums font-semibold">
                      {formatIDR(simResult.conventional.otr_price)}
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt>TDP ADDM</dt>
                    <dd className="tabular-nums font-semibold">
                      {formatIDR(simResult.conventional.tdp_addm)}
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt>Pokok Hutang</dt>
                    <dd className="tabular-nums">
                      {formatIDR(simResult.conventional.principal_loan)}
                    </dd>
                  </div>
                </dl>
              </div>

              {/* Syariah */}
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50/40 p-5 shadow-sm">
                <p className="text-xs font-semibold uppercase text-emerald-700">
                  Syariah (Murabahah)
                </p>
                <p className="tabular-nums mt-2 text-2xl font-bold text-emerald-800">
                  {formatIDR(simResult.syariah.monthly_installment)}/bln
                </p>
                <dl className="mt-3 space-y-1 text-xs text-slate-700">
                  <div className="flex justify-between">
                    <dt>Harga Pokok (= Cash)</dt>
                    <dd className="tabular-nums font-semibold">
                      {formatIDR(simResult.syariah.deal_price)}
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt>Margin Terkunci (Rp)</dt>
                    <dd className="tabular-nums font-semibold">
                      {formatIDR(simResult.syariah.locked_margin_amount)}
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt>Harga Akad</dt>
                    <dd className="tabular-nums font-semibold">
                      {formatIDR(simResult.syariah.akad_price)}
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt>TDP Syariah</dt>
                    <dd className="tabular-nums font-semibold">
                      {formatIDR(simResult.syariah.tdp_syariah)}
                    </dd>
                  </div>
                </dl>
              </div>
            </div>
          )}

          {/* Ringkasan Laba KHUSUS OWNER */}
          {simResult?.owner_profit_summary && (
            <div className="rounded-2xl border border-slate-900 bg-slate-900 p-5 text-white shadow-sm">
              <p className="text-xs font-semibold uppercase tracking-wider text-emerald-400">
                Ringkasan Laba (Khusus OWNER)
              </p>
              <div className="mt-3 grid grid-cols-1 gap-4 text-sm sm:grid-cols-3">
                <div>
                  <p className="text-xs text-slate-400">Laba Bersih Cash</p>
                  <p className="tabular-nums text-lg font-bold">
                    {formatIDR(simResult.owner_profit_summary.cash_net_profit)}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-400">
                    Laba Konvensional (+ Refund{' '}
                    {formatIDR(
                      simResult.owner_profit_summary
                        .conventional_dealer_refund_gross
                    )}
                    )
                  </p>
                  <p className="tabular-nums text-lg font-bold text-emerald-400">
                    {formatIDR(
                      simResult.owner_profit_summary.conventional_net_profit
                    )}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-400">
                    Laba Syariah (Refund Rp0)
                  </p>
                  <p className="tabular-nums text-lg font-bold">
                    {formatIDR(
                      simResult.owner_profit_summary.syariah_net_profit
                    )}
                  </p>
                </div>
              </div>
            </div>
          )}
        </section>
      )}

      {/* Tab 3: Pengeluaran Bengkel (disembunyikan dari SALES) */}
      {!isSales && activeTab === 'expenses' && (
        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[540px] text-left text-sm">
              <thead className="bg-slate-50 text-xs font-semibold uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Tanggal</th>
                  <th className="px-4 py-3">Kategori</th>
                  <th className="px-4 py-3">Deskripsi</th>
                  <th className="px-4 py-3">Vendor</th>
                  <th className="px-4 py-3 text-right">Nominal</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(!expenses || expenses.length === 0) && (
                  <tr>
                    <td
                      colSpan={5}
                      className="px-4 py-8 text-center text-sm text-slate-500"
                    >
                      Belum ada catatan pengeluaran rekondisi untuk unit ini.
                    </td>
                  </tr>
                )}
                {expenses?.map((exp) => (
                  <tr key={exp.id}>
                    <td className="tabular-nums px-4 py-3 text-slate-600">
                      {formatDateID(exp.expense_date)}
                    </td>
                    <td className="px-4 py-3 text-xs font-semibold text-slate-700">
                      {exp.category}
                    </td>
                    <td className="px-4 py-3 text-slate-900">
                      {exp.description}
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      {exp.vendor_name ?? '-'}
                    </td>
                    <td className="tabular-nums px-4 py-3 text-right font-semibold text-slate-900">
                      {formatIDR(exp.amount)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Tab 4: Marketing & QR */}
      {activeTab === 'marketing' && (
        <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Halaman Mikro Publik QR Kaca Depan
              </h2>
              <p className="tabular-nums text-xs text-slate-500">
                Total scan QR: {marketing?.qr_scan_count ?? 0}x
              </p>
            </div>
            <Link
              href={`/u/${vehicle.public_qr_slug}`}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
            >
              <QrCode className="h-3.5 w-3.5" />
              Buka Halaman Publik /u/{vehicle.public_qr_slug}
            </Link>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {(
              [
                ['WhatsApp', marketing?.whatsapp_draft],
                ['OLX', marketing?.olx_draft],
                ['Mobil123', marketing?.mobil123_draft],
                ['FB Marketplace', marketing?.fb_marketplace_draft],
              ] as const
            ).map(([label, draft]) => (
              <div
                key={label}
                className="rounded-xl border border-slate-200 bg-slate-50 p-3"
              >
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-800">
                    Draf {label}
                  </span>
                  {draft && (
                    <button
                      type="button"
                      onClick={() => void copyText(draft, `Draf ${label}`)}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600 hover:text-slate-900"
                    >
                      <Copy className="h-3 w-3" />
                      Salin
                    </button>
                  )}
                </div>
                <p className="whitespace-pre-wrap text-xs text-slate-600">
                  {draft ?? 'Belum ada draf iklan untuk platform ini.'}
                </p>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
