'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import {
  Car,
  ChevronRight,
  Clock,
  RefreshCw,
  Search,
  ShieldAlert,
} from 'lucide-react';
import { formatIDR } from '@/lib/format';
import type { AgingPhase } from '@/lib/pricing/engine';
import type { UserRole, VehicleStatus } from '@/types/database';

interface VehicleListItem {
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
  status: VehicleStatus;
  stock_age_days: number;
  aging_phase: AgingPhase;
  market_listing_ref: string | null;
  public_qr_slug: string;
  current_pricing: {
    listing_price: string;
    min_autonomous_nego_price: string;
    total_hpp?: string;
  } | null;
}

const STATUS_BADGE: Record<VehicleStatus, string> = {
  DRAFT: 'bg-slate-100 text-slate-700 border-slate-200',
  RECONDITIONING: 'bg-amber-100 text-amber-800 border-amber-200',
  READY: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  BOOKED: 'bg-sky-100 text-sky-800 border-sky-200',
  SOLD: 'bg-slate-800 text-white border-slate-800',
  CANCELLED: 'bg-rose-100 text-rose-800 border-rose-200',
};

const AGING_BADGE: Record<AgingPhase, string> = {
  GREEN: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  YELLOW: 'bg-amber-50 text-amber-700 border-amber-200',
  ORANGE: 'bg-orange-50 text-orange-700 border-orange-200',
  RED: 'bg-rose-50 text-rose-700 border-rose-200',
};

export function VehicleInventory() {
  const [vehicles, setVehicles] = useState<VehicleListItem[]>([]);
  const [role, setRole] = useState<UserRole | null>(null);
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadVehicles = useCallback(async () => {
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const params = new URLSearchParams();
      if (statusFilter) params.set('status', statusFilter);
      if (searchQuery.trim()) params.set('q', searchQuery.trim());

      const response = await fetch(`/api/v1/vehicles?${params.toString()}`);
      const json = await response.json();
      if (!response.ok || !json.success) {
        setErrorMsg(
          json.message ?? 'Inventori belum dapat dimuat. Pastikan Anda sudah login.'
        );
        setVehicles([]);
        return;
      }
      setVehicles(json.data ?? []);
      setRole((json.meta?.role as UserRole) ?? null);
    } catch {
      setErrorMsg('Gagal terhubung ke server API inventori.');
    } finally {
      setIsLoading(false);
    }
  }, [statusFilter, searchQuery]);

  useEffect(() => {
    void loadVehicles();
  }, [loadVehicles]);

  const isSales = role === 'SALES';

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
      <header className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-widest text-emerald-600">
            Inventori Showroom
          </p>
          <h1 className="mt-1 flex items-center gap-2 text-2xl font-bold tracking-tight text-slate-900">
            <Car className="h-6 w-6 text-slate-900" />
            Daftar Unit Kendaraan
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            {isSales
              ? 'Mode SALES: hanya menampilkan harga iklan dan batas nego mandiri unit READY/BOOKED.'
              : 'Pantau usia stok, status unit, dan harga aktif showroom.'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Link
            href="/predictor"
            className="rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            Forward Deal Predictor
          </Link>
          <button
            type="button"
            onClick={() => void loadVehicles()}
            disabled={isLoading}
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            Muat Ulang
          </button>
        </div>
      </header>

      {/* Filter */}
      <div className="mb-5 flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="text"
            placeholder="Cari kode stok, merek, model, atau plat nomor..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-sm focus:border-slate-900 focus:outline-none"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 focus:border-slate-900 focus:outline-none"
        >
          <option value="">Semua Status</option>
          {!isSales && <option value="DRAFT">DRAFT</option>}
          {!isSales && <option value="RECONDITIONING">RECONDITIONING</option>}
          <option value="READY">READY</option>
          <option value="BOOKED">BOOKED</option>
          {!isSales && <option value="SOLD">SOLD</option>}
        </select>
      </div>

      {errorMsg && (
        <div className="mb-5 flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <ShieldAlert className="h-4 w-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Tabel */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead className="bg-slate-50 text-xs font-semibold uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Unit</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Usia Stok</th>
                <th className="px-4 py-3 text-right">Harga Iklan</th>
                <th className="px-4 py-3 text-right">Batas Nego Mandiri</th>
                {!isSales && <th className="px-4 py-3 text-right">Total HPP</th>}
                <th className="px-4 py-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {!isLoading && vehicles.length === 0 && (
                <tr>
                  <td
                    colSpan={isSales ? 6 : 7}
                    className="px-4 py-8 text-center text-sm text-slate-500"
                  >
                    Belum ada unit kendaraan yang ditampilkan.
                  </td>
                </tr>
              )}
              {vehicles.map((v) => (
                <tr key={v.id} className="hover:bg-slate-50/70">
                  <td className="px-4 py-3">
                    <p className="font-semibold text-slate-900">
                      {v.brand} {v.model} {v.variant ?? ''} ({v.year})
                    </p>
                    <p className="tabular-nums text-xs text-slate-500">
                      {v.stock_code} · {v.transmission} ·{' '}
                      {v.mileage_km.toLocaleString('id-ID')} km
                      {v.plate_number ? ` · ${v.plate_number}` : ''}
                    </p>
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-semibold ${STATUS_BADGE[v.status]}`}
                    >
                      {v.status}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`tabular-nums inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${AGING_BADGE[v.aging_phase]}`}
                    >
                      <Clock className="h-3 w-3" />
                      {v.stock_age_days} hr
                    </span>
                  </td>
                  <td className="tabular-nums px-4 py-3 text-right font-semibold text-slate-900">
                    {v.current_pricing
                      ? formatIDR(v.current_pricing.listing_price)
                      : '-'}
                  </td>
                  <td className="tabular-nums px-4 py-3 text-right text-emerald-700 font-semibold">
                    {v.current_pricing
                      ? formatIDR(v.current_pricing.min_autonomous_nego_price)
                      : '-'}
                  </td>
                  {!isSales && (
                    <td className="tabular-nums px-4 py-3 text-right text-slate-600">
                      {v.current_pricing?.total_hpp
                        ? formatIDR(v.current_pricing.total_hpp)
                        : '-'}
                    </td>
                  )}
                  <td className="px-4 py-3 text-right">
                    <Link
                      href={`/vehicles/${v.id}`}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                    >
                      Detail
                      <ChevronRight className="h-3.5 w-3.5" />
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
