'use client';

import { useEffect, useMemo, useState } from 'react';
import Decimal from 'decimal.js';
import {
  BadgeCheck,
  Car,
  Fuel,
  Gauge,
  MessageCircle,
  Settings2,
  ShieldCheck,
} from 'lucide-react';
import { formatIDR } from '@/lib/format';
import { ceilInstallment } from '@/lib/pricing/engine';

interface PublicUnitData {
  public_qr_slug: string;
  brand: string;
  model: string;
  variant: string | null;
  year: number;
  transmission: string;
  fuel_type: string;
  color: string | null;
  mileage_km: number;
  stnk_valid_until: string | null;
  bpkb_ready: boolean;
  status: string;
  is_flood_free: boolean;
  is_accident_free: boolean;
  photo_urls: string[];
  listing_price: string | null;
}

export function PublicUnitView({ qrSlug }: { qrSlug: string }) {
  const [unit, setUnit] = useState<PublicUnitData | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [dpPct, setDpPct] = useState('20');
  const [tenorMonths, setTenorMonths] = useState('48');

  useEffect(() => {
    let active = true;
    async function load() {
      setIsLoading(true);
      try {
        const res = await fetch(`/api/v1/public/units/${qrSlug}`);
        const json = await res.json();
        if (!active) return;
        if (!res.ok || !json.success) {
          setErrorMsg(json.message ?? 'Unit tidak ditemukan.');
          return;
        }
        setUnit(json.data);
      } catch {
        if (active) {
          setErrorMsg('Gagal memuat informasi unit. Silakan coba lagi.');
        }
      } finally {
        if (active) setIsLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [qrSlug]);

  const creditEstimate = useMemo(() => {
    if (!unit?.listing_price) return null;
    try {
      const price = new Decimal(unit.listing_price);
      const d = new Decimal(dpPct || '20').div(100);
      const tenor = Math.max(12, Math.min(72, parseInt(tenorMonths || '48', 10) || 48));
      const dpAmount = price.mul(d);
      const principal = price.minus(dpAmount);
      const flatRate = new Decimal('0.085');
      const totalInterest = principal.mul(flatRate).mul(new Decimal(tenor).div(12));
      const monthly = ceilInstallment(principal.plus(totalInterest).div(tenor));
      return { dpAmount, monthly, tenor };
    } catch {
      return null;
    }
  }, [unit?.listing_price, dpPct, tenorMonths]);

  if (isLoading) {
    return (
      <main className="mx-auto max-w-md px-4 py-12 text-center text-sm text-slate-500">
        Memuat informasi kendaraan...
      </main>
    );
  }

  if (errorMsg || !unit) {
    return (
      <main className="mx-auto max-w-md px-4 py-12 text-center">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <Car className="mx-auto h-10 w-10 text-slate-400" />
          <h1 className="mt-3 text-lg font-bold text-slate-900">
            Unit Tidak Tersedia
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            {errorMsg ?? 'Maaf, halaman unit yang Anda pindai tidak ditemukan.'}
          </p>
        </div>
      </main>
    );
  }

  const unitTitle = `${unit.brand} ${unit.model} ${unit.variant ?? ''} ${unit.year}`.trim();
  const waMessage = encodeURIComponent(
    `Halo, saya tertarik dengan unit ${unitTitle} (${
      unit.listing_price ? formatIDR(unit.listing_price) : 'tanya harga'
    }) yang saya lihat melalui QR Code showroom.`
  );

  return (
    <main className="min-h-screen bg-slate-50 pb-10">
      <div className="mx-auto max-w-md space-y-4 px-4 py-6">
        {/* Card Foto & Identitas */}
        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          {unit.photo_urls?.[0] ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={unit.photo_urls[0]}
              alt={unitTitle}
              className="h-56 w-full object-cover"
            />
          ) : (
            <div className="flex h-48 w-full flex-col items-center justify-center bg-slate-900 text-white">
              <Car className="h-12 w-12 text-emerald-400" />
              <p className="mt-2 text-xs text-slate-300">AutoPrice Pro Showroom</p>
            </div>
          )}

          <div className="p-5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-slate-900 px-2.5 py-0.5 text-[11px] font-semibold text-white">
                {unit.status}
              </span>
              {unit.is_flood_free && (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
                  <ShieldCheck className="h-3 w-3" />
                  Bebas Banjir
                </span>
              )}
              {unit.is_accident_free && (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
                  <BadgeCheck className="h-3 w-3" />
                  Bebas Tabrak
                </span>
              )}
            </div>

            <h1 className="mt-3 text-xl font-bold text-slate-900">
              {unitTitle}
            </h1>

            {unit.listing_price && (
              <p className="tabular-nums mt-2 text-2xl font-extrabold text-emerald-600">
                {formatIDR(unit.listing_price)}
              </p>
            )}

            <div className="mt-4 grid grid-cols-3 gap-2 rounded-xl bg-slate-50 p-3 text-center text-xs">
              <div>
                <Settings2 className="mx-auto h-4 w-4 text-slate-500" />
                <p className="mt-1 font-semibold text-slate-800">
                  {unit.transmission}
                </p>
              </div>
              <div>
                <Fuel className="mx-auto h-4 w-4 text-slate-500" />
                <p className="mt-1 font-semibold text-slate-800">
                  {unit.fuel_type}
                </p>
              </div>
              <div>
                <Gauge className="mx-auto h-4 w-4 text-slate-500" />
                <p className="tabular-nums mt-1 font-semibold text-slate-800">
                  {unit.mileage_km.toLocaleString('id-ID')} km
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Kalkulator Simulasi Cicilan Publik */}
        {creditEstimate && (
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="text-sm font-bold text-slate-900">
              Simulasi Cicilan Indikatif
            </h2>
            <p className="mt-0.5 text-[11px] text-slate-500">
              Estimasi awal (belum termasuk admin & asuransi).
            </p>

            <div className="mt-3 grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  DP (%)
                </label>
                <select
                  value={dpPct}
                  onChange={(e) => setDpPct(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  <option value="20">20%</option>
                  <option value="25">25%</option>
                  <option value="30">30%</option>
                  <option value="40">40%</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Tenor (Bulan)
                </label>
                <select
                  value={tenorMonths}
                  onChange={(e) => setTenorMonths(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  <option value="24">24 bln (2 thn)</option>
                  <option value="36">36 bln (3 thn)</option>
                  <option value="48">48 bln (4 thn)</option>
                  <option value="60">60 bln (5 thn)</option>
                </select>
              </div>
            </div>

            <div className="mt-4 flex items-center justify-between rounded-xl bg-slate-900 p-4 text-white">
              <div>
                <p className="text-[11px] text-slate-300">Estimasi DP</p>
                <p className="tabular-nums text-sm font-bold">
                  {formatIDR(creditEstimate.dpAmount)}
                </p>
              </div>
              <div className="text-right">
                <p className="text-[11px] text-emerald-300">
                  Angsuran / bln ({creditEstimate.tenor}x)
                </p>
                <p className="tabular-nums text-lg font-extrabold text-emerald-400">
                  {formatIDR(creditEstimate.monthly)}
                </p>
              </div>
            </div>
          </section>
        )}

        {/* Tombol WhatsApp Sales */}
        <a
          href={`https://wa.me/?text=${waMessage}`}
          target="_blank"
          rel="noopener noreferrer"
          className="flex w-full items-center justify-center gap-2 rounded-2xl bg-emerald-600 px-5 py-3.5 text-sm font-bold text-white shadow-sm transition hover:bg-emerald-700"
        >
          <MessageCircle className="h-5 w-5" />
          Hubungi Sales via WhatsApp
        </a>
      </div>
    </main>
  );
}
