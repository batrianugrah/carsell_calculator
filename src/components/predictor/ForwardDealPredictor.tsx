'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calculator,
  CheckCircle2,
  History,
  PackagePlus,
  RefreshCw,
  Save,
  ShieldAlert,
  TrendingUp,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { formatDateID, formatIDR, formatPercent } from '@/lib/format';
import { predictForwardDeal } from '@/lib/pricing/predictor';
import type { MarketFeasibilityStatus } from '@/types/database';

interface SimulationListItem {
  id: string;
  title: string;
  brand: string | null;
  model: string | null;
  year: number | null;
  candidate_buying_price: string;
  projected_total_hpp: string;
  market_listing_ref: string;
  is_pkp: boolean;
  feasibility_status: MarketFeasibilityStatus;
  converted_vehicle_id: string | null;
  created_at: string;
}

const FEASIBILITY_META: Record<
  MarketFeasibilityStatus,
  {
    label: string;
    desc: string;
    badgeClass: string;
    cardClass: string;
  }
> = {
  GREEN: {
    label: 'GREEN — Layak Beli',
    desc: 'Harga iklan optimal masih di bawah/setara harga pasar lokal.',
    badgeClass: 'bg-emerald-100 text-emerald-800 border-emerald-200',
    cardClass: 'border-emerald-200 bg-emerald-50/50',
  },
  YELLOW: {
    label: 'YELLOW — Nego Ketat',
    desc: 'Harga net optimal kompetitif, namun harga iklan sedikit di atas pasar.',
    badgeClass: 'bg-amber-100 text-amber-800 border-amber-200',
    cardClass: 'border-amber-200 bg-amber-50/50',
  },
  RED: {
    label: 'RED — Risiko Over-Bid',
    desc: 'Harga net optimal melebihi pasar lokal. Turunkan harga beli kandidat.',
    badgeClass: 'bg-rose-100 text-rose-800 border-rose-200',
    cardClass: 'border-rose-200 bg-rose-50/50',
  },
};

function sanitizeNumericInput(raw: string): string {
  const cleaned = raw.replace(/[^0-9.]/g, '');
  return cleaned === '' ? '0' : cleaned;
}

export function ForwardDealPredictor() {
  const [title, setTitle] = useState('Toyota Avanza 1.5 G AT 2021');
  const [brand, setBrand] = useState('Toyota');
  const [model, setModel] = useState('Avanza 1.5 G');
  const [year, setYear] = useState('2021');

  const [buyingPrice, setBuyingPrice] = useState('130000000');
  const [recondCost, setRecondCost] = useState('5000000');
  const [taxDocCost, setTaxDocCost] = useState('1500000');
  const [brokerFee, setBrokerFee] = useState('1000000');
  const [holdingDays, setHoldingDays] = useState('30');
  const [dailyHoldingRate, setDailyHoldingRate] = useState('50000');
  const [marketListingRef, setMarketListingRef] = useState('155000000');
  const [isPkp, setIsPkp] = useState(false);

  // Parameter kredit konvensional untuk skenario ke-4
  const [showCreditParams, setShowCreditParams] = useState(false);
  const [dpPct, setDpPct] = useState('20');
  const [tenorMonths, setTenorMonths] = useState('48');
  const [flatRatePct, setFlatRatePct] = useState('8.5');
  const [refundFixed, setRefundFixed] = useState('2000000');
  const [refundPct, setRefundPct] = useState('5');
  const [maxOtrDiscountPct, setMaxOtrDiscountPct] = useState('50');

  // State API
  const [isSaving, setIsSaving] = useState(false);
  const [savedSimulationId, setSavedSimulationId] = useState<string | null>(
    null
  );
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error' | 'info';
    text: string;
  } | null>(null);

  // Modal/inline konversi stok
  const [showConvertForm, setShowConvertForm] = useState(false);
  const [stockCode, setStockCode] = useState('');
  const [isConverting, setIsConverting] = useState(false);

  // Riwayat simulasi
  const [simulations, setSimulations] = useState<SimulationListItem[]>([]);
  const [historyNote, setHistoryNote] = useState<string | null>(null);
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);

  const predictionResult = useMemo(() => {
    try {
      const data = predictForwardDeal({
        candidateBuyingPrice: sanitizeNumericInput(buyingPrice),
        estimatedRecondCost: sanitizeNumericInput(recondCost),
        estimatedTaxDocCost: sanitizeNumericInput(taxDocCost),
        estimatedBrokerFee: sanitizeNumericInput(brokerFee),
        targetHoldingDays: Math.max(
          0,
          parseInt(holdingDays || '0', 10) || 0
        ),
        dailyHoldingRate: sanitizeNumericInput(dailyHoldingRate),
        marketListingRef: sanitizeNumericInput(marketListingRef),
        isPkp,
        conventionalCredit: {
          tenorMonths: Math.max(6, parseInt(tenorMonths || '48', 10) || 48),
          dpPct: sanitizeNumericInput(dpPct),
          annualFlatRatePct: sanitizeNumericInput(flatRatePct),
          adminFee: '2500000',
          insuranceFee: '4000000',
          dealerRefundFixed: sanitizeNumericInput(refundFixed),
          dealerRefundPct: sanitizeNumericInput(refundPct),
          maxOtrDiscountPct: sanitizeNumericInput(maxOtrDiscountPct),
          salesCommission: '1000000',
          agingBonus: '0',
        },
      });
      return { data, error: null as string | null };
    } catch (err) {
      return {
        data: null,
        error:
          err instanceof Error
            ? err.message
            : 'Periksa kembali nilai angka yang dimasukkan.',
      };
    }
  }, [
    buyingPrice,
    recondCost,
    taxDocCost,
    brokerFee,
    holdingDays,
    dailyHoldingRate,
    marketListingRef,
    isPkp,
    dpPct,
    tenorMonths,
    flatRatePct,
    refundFixed,
    refundPct,
    maxOtrDiscountPct,
  ]);

  const loadHistory = useCallback(async () => {
    setIsLoadingHistory(true);
    setHistoryNote(null);
    try {
      const response = await fetch('/api/v1/appraisals/simulations?limit=10');
      const json = await response.json();
      if (!response.ok || !json.success) {
        if (response.status === 401 || response.status === 403) {
          setHistoryNote(
            'Masuk sebagai OWNER atau APPRAISER untuk melihat riwayat simulasi tersimpan.'
          );
        } else {
          setHistoryNote(
            json.message ?? 'Riwayat simulasi belum dapat dimuat dari database.'
          );
        }
        return;
      }
      setSimulations(json.data ?? []);
    } catch {
      setHistoryNote(
        'Koneksi ke server riwayat simulasi belum tersedia. Kalkulator lokal tetap aktif.'
      );
    } finally {
      setIsLoadingHistory(false);
    }
  }, []);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  async function handleSaveSimulation() {
    setIsSaving(true);
    setFeedback(null);
    try {
      const response = await fetch('/api/v1/appraisals/predict-profit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title,
          brand: brand || null,
          model: model || null,
          year: year ? Number(year) : null,
          candidate_buying_price: sanitizeNumericInput(buyingPrice),
          estimated_recond_cost: sanitizeNumericInput(recondCost),
          estimated_tax_doc_cost: sanitizeNumericInput(taxDocCost),
          estimated_broker_fee: sanitizeNumericInput(brokerFee),
          target_holding_days: Math.max(
            0,
            parseInt(holdingDays || '0', 10) || 0
          ),
          daily_holding_rate: sanitizeNumericInput(dailyHoldingRate),
          market_listing_ref: sanitizeNumericInput(marketListingRef),
          is_pkp: isPkp,
          conventional_credit: {
            tenor_months: Math.max(6, parseInt(tenorMonths || '48', 10) || 48),
            dp_pct: sanitizeNumericInput(dpPct),
            annual_flat_rate_pct: sanitizeNumericInput(flatRatePct),
            dealer_refund_fixed: sanitizeNumericInput(refundFixed),
            dealer_refund_pct: sanitizeNumericInput(refundPct),
            max_otr_discount_pct: sanitizeNumericInput(maxOtrDiscountPct),
          },
          save_simulation: true,
        }),
      });
      const json = await response.json();
      if (!response.ok || !json.success) {
        setFeedback({
          type: 'error',
          text:
            json.message ??
            'Gagal menyimpan simulasi. Pastikan Anda masuk sebagai OWNER/APPRAISER.',
        });
        return;
      }
      setSavedSimulationId(json.data?.simulation_id ?? null);
      setFeedback({
        type: 'success',
        text: 'Simulasi berhasil disimpan ke database.',
      });
      void loadHistory();
    } catch {
      setFeedback({
        type: 'error',
        text: 'Gagal menghubungi API server.',
      });
    } finally {
      setIsSaving(false);
    }
  }

  async function handleConvertToStock(simulationId: string) {
    if (!stockCode.trim()) {
      setFeedback({
        type: 'error',
        text: 'Kode stok wajib diisi (mis. STK-2026-001).',
      });
      return;
    }
    setIsConverting(true);
    setFeedback(null);
    try {
      const response = await fetch(
        `/api/v1/appraisals/simulations/${simulationId}/convert-to-stock`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            stock_code: stockCode.trim(),
            transmission: 'AT',
            fuel_type: 'BENSIN',
            mileage_km: 0,
          }),
        }
      );
      const json = await response.json();
      if (!response.ok || !json.success) {
        setFeedback({
          type: 'error',
          text:
            json.message ??
            'Gagal mengonversi simulasi ke stok. Hanya OWNER/ADMIN_OPS yang diizinkan.',
        });
        return;
      }
      setShowConvertForm(false);
      setStockCode('');
      setFeedback({
        type: 'success',
        text: `Berhasil dikonversi ke stok DRAFT (${json.data?.vehicle?.stock_code}).`,
      });
      void loadHistory();
    } catch {
      setFeedback({
        type: 'error',
        text: 'Gagal menghubungi API konversi stok.',
      });
    } finally {
      setIsConverting(false);
    }
  }

  const prediction = predictionResult.data;
  const chartData = useMemo(() => {
    if (!prediction) return [];
    return prediction.scenarios.map((s) => ({
      name: s.label.replace(' + Refund', ''),
      'Harga Net / OTR (Jt)': Number(s.netPrice.div(1_000_000).toFixed(2)),
      'Laba Bersih (Jt)': Number(
        s.projectedNetProfit.div(1_000_000).toFixed(2)
      ),
    }));
  }, [prediction]);

  const feasibilityMeta = prediction
    ? FEASIBILITY_META[prediction.feasibilityStatus]
    : null;

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
      {/* Header */}
      <header className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-widest text-emerald-600">
            Smart Buying Engine
          </p>
          <h1 className="mt-1 flex items-center gap-2 text-2xl font-bold tracking-tight text-slate-900">
            <Calculator className="h-6 w-6 text-slate-900" />
            Forward Deal Predictor
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Proyeksikan HPP, 4 skenario harga jual, dan kelayakan pasar sebelum
            membeli unit (pembulatan konservatif <code className="rounded bg-slate-100 px-1 py-0.5 text-xs">ceil_s</code> Rp500.000).
          </p>
        </div>

        {/* Toggle Non-PKP / PKP */}
        <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white p-1.5 shadow-sm">
          <button
            type="button"
            onClick={() => setIsPkp(false)}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              !isPkp
                ? 'bg-slate-900 text-white'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            Non-PKP (PPN 0%)
          </button>
          <button
            type="button"
            onClick={() => setIsPkp(true)}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              isPkp
                ? 'bg-emerald-600 text-white'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            PKP (PPN 1,1%)
          </button>
        </div>
      </header>

      {/* Banner Feedback */}
      {feedback && (
        <div
          className={`mb-5 flex items-center gap-2 rounded-xl border px-4 py-3 text-sm ${
            feedback.type === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : feedback.type === 'error'
                ? 'border-rose-200 bg-rose-50 text-rose-800'
                : 'border-slate-200 bg-slate-50 text-slate-700'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="h-4 w-4 shrink-0" />
          ) : (
            <AlertTriangle className="h-4 w-4 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Panel Kiri: Form Input */}
        <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-4">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-500">
            Data Kandidat Unit
          </h2>

          <div className="space-y-3">
            <div>
              <label className="block text-xs font-medium text-slate-700">
                Judul Simulasi
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div className="col-span-1">
                <label className="block text-xs font-medium text-slate-700">
                  Merek
                </label>
                <input
                  type="text"
                  value={brand}
                  onChange={(e) => setBrand(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-2 text-sm focus:border-slate-900 focus:outline-none"
                />
              </div>
              <div className="col-span-1">
                <label className="block text-xs font-medium text-slate-700">
                  Model
                </label>
                <input
                  type="text"
                  value={model}
                  onChange={(e) => setModel(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-2 text-sm focus:border-slate-900 focus:outline-none"
                />
              </div>
              <div className="col-span-1">
                <label className="block text-xs font-medium text-slate-700">
                  Tahun
                </label>
                <input
                  type="number"
                  value={year}
                  onChange={(e) => setYear(e.target.value)}
                  className="tabular-nums mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-2 text-sm focus:border-slate-900 focus:outline-none"
                />
              </div>
            </div>

            <hr className="border-slate-100" />

            <div>
              <label className="block text-xs font-semibold text-slate-800">
                Harga Beli Kandidat (Rp)
              </label>
              <input
                type="text"
                inputMode="numeric"
                value={buyingPrice}
                onChange={(e) => setBuyingPrice(e.target.value)}
                className="tabular-nums mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-900 focus:border-slate-900 focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Estimasi Rekondisi (Rp)
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={recondCost}
                  onChange={(e) => setRecondCost(e.target.value)}
                  className="tabular-nums mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Pajak / Surat (Rp)
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={taxDocCost}
                  onChange={(e) => setTaxDocCost(e.target.value)}
                  className="tabular-nums mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Komisi Perantara (Rp)
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={brokerFee}
                  onChange={(e) => setBrokerFee(e.target.value)}
                  className="tabular-nums mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Target Hari Jual
                </label>
                <input
                  type="number"
                  min={0}
                  max={365}
                  value={holdingDays}
                  onChange={(e) => setHoldingDays(e.target.value)}
                  className="tabular-nums mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Holding Cost / Hari (Rp)
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={dailyHoldingRate}
                  onChange={(e) => setDailyHoldingRate(e.target.value)}
                  className="tabular-nums mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-800">
                  Harga Pasar Lokal (Rp)
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={marketListingRef}
                  onChange={(e) => setMarketListingRef(e.target.value)}
                  className="tabular-nums mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold focus:border-slate-900 focus:outline-none"
                />
              </div>
            </div>

            {/* Accordion Kredit Konvensional */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
              <button
                type="button"
                onClick={() => setShowCreditParams((v) => !v)}
                className="flex w-full items-center justify-between text-xs font-semibold text-slate-700"
              >
                <span>Parameter Skenario Kredit Konvensional</span>
                <span>{showCreditParams ? 'Tutup' : 'Ubah'}</span>
              </button>
              {showCreditParams && (
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] text-slate-600">
                      Tenor (Bln)
                    </label>
                    <input
                      type="number"
                      value={tenorMonths}
                      onChange={(e) => setTenorMonths(e.target.value)}
                      className="tabular-nums mt-0.5 w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-600">
                      DP (%)
                    </label>
                    <input
                      type="text"
                      value={dpPct}
                      onChange={(e) => setDpPct(e.target.value)}
                      className="tabular-nums mt-0.5 w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-600">
                      Bunga Flat (%/thn)
                    </label>
                    <input
                      type="text"
                      value={flatRatePct}
                      onChange={(e) => setFlatRatePct(e.target.value)}
                      className="tabular-nums mt-0.5 w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-600">
                      Konversi Diskon OTR (%)
                    </label>
                    <input
                      type="text"
                      value={maxOtrDiscountPct}
                      onChange={(e) => setMaxOtrDiscountPct(e.target.value)}
                      className="tabular-nums mt-0.5 w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-600">
                      Refund Tetap (Rp)
                    </label>
                    <input
                      type="text"
                      value={refundFixed}
                      onChange={(e) => setRefundFixed(e.target.value)}
                      className="tabular-nums mt-0.5 w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-600">
                      Refund % PH
                    </label>
                    <input
                      type="text"
                      value={refundPct}
                      onChange={(e) => setRefundPct(e.target.value)}
                      className="tabular-nums mt-0.5 w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Tombol Aksi */}
            <div className="flex flex-col gap-2 pt-2">
              <button
                type="button"
                disabled={isSaving || !prediction}
                onClick={() => void handleSaveSimulation()}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:opacity-50"
              >
                <Save className="h-4 w-4" />
                {isSaving ? 'Menyimpan...' : 'Simpan Simulasi'}
              </button>

              <button
                type="button"
                disabled={!savedSimulationId}
                onClick={() => setShowConvertForm((v) => !v)}
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <PackagePlus className="h-4 w-4" />
                Konversi ke Stok
              </button>
              {!savedSimulationId && (
                <p className="text-center text-[11px] text-slate-500">
                  Simpan simulasi terlebih dahulu untuk mengonversi ke stok DRAFT.
                </p>
              )}

              {showConvertForm && savedSimulationId && (
                <div className="space-y-2 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3">
                  <label className="block text-xs font-semibold text-emerald-900">
                    Kode Stok Baru
                  </label>
                  <input
                    type="text"
                    placeholder="mis. STK-2026-001"
                    value={stockCode}
                    onChange={(e) => setStockCode(e.target.value)}
                    className="w-full rounded-lg border border-emerald-300 bg-white px-3 py-1.5 text-sm"
                  />
                  <button
                    type="button"
                    disabled={isConverting}
                    onClick={() => void handleConvertToStock(savedSimulationId)}
                    className="w-full rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                  >
                    {isConverting ? 'Mengonversi...' : 'Buat Stok DRAFT'}
                  </button>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* Panel Kanan: 4 KPI + Chart + Tabel */}
        <section className="space-y-6 lg:col-span-8">
          {predictionResult.error && (
            <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
              <ShieldAlert className="h-5 w-5 shrink-0" />
              <span>{predictionResult.error}</span>
            </div>
          )}

          {prediction && feasibilityMeta && (
            <>
              {/* 4 Kartu KPI */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                  <p className="text-xs font-medium text-slate-500">
                    Total HPP Proyeksi
                  </p>
                  <p className="tabular-nums mt-2 text-xl font-bold text-slate-900">
                    {formatIDR(prediction.totalHpp)}
                  </p>
                  <p className="tabular-nums mt-1 text-[11px] text-slate-500">
                    Termasuk holding {formatIDR(prediction.holdingCost)}
                  </p>
                </div>

                <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                  <p className="text-xs font-medium text-slate-500">
                    Harga Iklan Optimal
                  </p>
                  <p className="tabular-nums mt-2 text-xl font-bold text-slate-900">
                    {formatIDR(prediction.optimalScenario.listingPrice)}
                  </p>
                  <p className="tabular-nums mt-1 text-[11px] text-slate-500">
                    Net: {formatIDR(prediction.optimalScenario.netPrice)}
                  </p>
                </div>

                <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                  <p className="text-xs font-medium text-slate-500">
                    Laba Bersih Optimal
                  </p>
                  <p className="tabular-nums mt-2 text-xl font-bold text-emerald-600">
                    {formatIDR(prediction.optimalScenario.projectedNetProfit)}
                  </p>
                  <p className="tabular-nums mt-1 text-[11px] text-slate-500">
                    Margin efektif{' '}
                    {formatPercent(prediction.optimalScenario.effectiveMarginPct)}
                  </p>
                </div>

                <div
                  className={`rounded-2xl border p-4 shadow-sm ${feasibilityMeta.cardClass}`}
                >
                  <p className="text-xs font-medium text-slate-600">
                    Status Kelayakan Pasar
                  </p>
                  <span
                    className={`mt-2 inline-flex rounded-full border px-2.5 py-0.5 text-xs font-bold ${feasibilityMeta.badgeClass}`}
                  >
                    {feasibilityMeta.label}
                  </span>
                  <p className="mt-1.5 text-[11px] leading-snug text-slate-600">
                    {feasibilityMeta.desc}
                  </p>
                </div>
              </div>

              {/* Bar Chart Perbandingan 4 Skenario */}
              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <div className="mb-4 flex items-center justify-between">
                  <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                    <TrendingUp className="h-4 w-4 text-emerald-600" />
                    Perbandingan 4 Skenario (dalam Juta Rupiah)
                  </h2>
                  <span className="tabular-nums text-xs text-slate-500">
                    Pasar lokal: {formatIDR(prediction.marketListingRef)}
                  </span>
                </div>
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={chartData}
                      margin={{ top: 8, right: 16, left: 0, bottom: 8 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis
                        dataKey="name"
                        tick={{ fontSize: 12, fill: '#334155' }}
                      />
                      <YAxis tick={{ fontSize: 12, fill: '#334155' }} />
                      <Tooltip
                        formatter={(value: number) =>
                          `Rp${value.toLocaleString('id-ID')} jt`
                        }
                      />
                      <Legend wrapperStyle={{ fontSize: '12px' }} />
                      <Bar
                        dataKey="Harga Net / OTR (Jt)"
                        fill="#0f172a"
                        radius={[6, 6, 0, 0]}
                      />
                      <Bar
                        dataKey="Laba Bersih (Jt)"
                        fill="#10b981"
                        radius={[6, 6, 0, 0]}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* Tabel Detail 4 Skenario */}
              <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
                <div className="border-b border-slate-100 px-5 py-3">
                  <h2 className="text-sm font-semibold text-slate-900">
                    Rincian 4 Skenario Penjualan (
                    {prediction.isPkp ? 'PKP — PPN 1,1%' : 'Non-PKP — PPN 0%'})
                  </h2>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[640px] text-left text-sm">
                    <thead className="bg-slate-50 text-xs font-semibold uppercase text-slate-500">
                      <tr>
                        <th className="px-4 py-3">Skenario</th>
                        <th className="px-4 py-3 text-right">Target Margin</th>
                        <th className="px-4 py-3 text-right">Harga Net / OTR</th>
                        <th className="px-4 py-3 text-right">Harga Iklan</th>
                        <th className="px-4 py-3 text-right">PPN</th>
                        <th className="px-4 py-3 text-right">Refund Leasing</th>
                        <th className="px-4 py-3 text-right">Laba Bersih</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {prediction.scenarios.map((scenario) => (
                        <tr
                          key={scenario.code}
                          className={
                            scenario.code === 'OPTIMAL'
                              ? 'bg-emerald-50/40'
                              : 'hover:bg-slate-50/70'
                          }
                        >
                          <td className="px-4 py-3 font-medium text-slate-900">
                            {scenario.label}
                          </td>
                          <td className="tabular-nums px-4 py-3 text-right text-slate-600">
                            {formatPercent(scenario.targetMarginPct)}
                          </td>
                          <td className="tabular-nums px-4 py-3 text-right font-semibold text-slate-900">
                            {formatIDR(scenario.netPrice)}
                          </td>
                          <td className="tabular-nums px-4 py-3 text-right text-slate-700">
                            {formatIDR(scenario.listingPrice)}
                          </td>
                          <td className="tabular-nums px-4 py-3 text-right text-slate-600">
                            {formatIDR(scenario.ppnAmount)}
                          </td>
                          <td className="tabular-nums px-4 py-3 text-right text-slate-600">
                            {formatIDR(scenario.dealerRefundGross)}
                          </td>
                          <td className="tabular-nums px-4 py-3 text-right font-bold text-emerald-700">
                            {formatIDR(scenario.projectedNetProfit)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}

          {/* Riwayat Simulasi Tersimpan */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <History className="h-4 w-4 text-slate-600" />
                Riwayat Simulasi Tersimpan
              </h2>
              <button
                type="button"
                onClick={() => void loadHistory()}
                disabled={isLoadingHistory}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${isLoadingHistory ? 'animate-spin' : ''}`}
                />
                Muat Ulang
              </button>
            </div>

            {historyNote && (
              <p className="rounded-xl bg-slate-50 px-3 py-2.5 text-xs text-slate-600">
                {historyNote}
              </p>
            )}

            {!historyNote && simulations.length === 0 && !isLoadingHistory && (
              <p className="text-xs text-slate-500">
                Belum ada simulasi tersimpan.
              </p>
            )}

            {simulations.length > 0 && (
              <div className="divide-y divide-slate-100">
                {simulations.map((item) => {
                  const meta = FEASIBILITY_META[item.feasibility_status];
                  return (
                    <div
                      key={item.id}
                      className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div>
                        <p className="text-sm font-semibold text-slate-900">
                          {item.title}
                        </p>
                        <p className="tabular-nums text-xs text-slate-500">
                          Beli {formatIDR(item.candidate_buying_price)} · HPP{' '}
                          {formatIDR(item.projected_total_hpp)} ·{' '}
                          {item.is_pkp ? 'PKP 1,1%' : 'Non-PKP'} ·{' '}
                          {formatDateID(item.created_at)}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${meta.badgeClass}`}
                        >
                          {item.feasibility_status}
                        </span>
                        {item.converted_vehicle_id ? (
                          <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-medium text-slate-600">
                            Sudah Jadi Stok
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setSavedSimulationId(item.id);
                              setShowConvertForm(true);
                            }}
                            className="rounded-lg border border-slate-300 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            Konversi
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
