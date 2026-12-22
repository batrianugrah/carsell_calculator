# AutoPrice Pro — Product Requirements Document (PRD)

**Versi:** 1.0\
**Target Stack:** Next.js (App Router, TypeScript) + Tailwind CSS + Supabase (PostgreSQL, Auth, Storage) + Vercel\
**Bahasa UI:** Bahasa Indonesia (format mata uang `Rp`, pemisah ribuan titik)

## 1. Tujuan Bisnis & Masalah yang Diselesaikan

AutoPrice Pro adalah sistem penentuan harga dinamis dan optimasi penjualan untuk showroom mobil bekas di Indonesia yang mengatasi 4 masalah utama:

1. **Salah beli (*over-bidding*):** Membeli mobil terlalu mahal tanpa menghitung rekondisi, pajak, dan *holding cost*.
2. **Kebocoran HPP:** Biaya bengkel, pajak, komisi makelar, dan biaya pegang harian (*holding cost*) tidak terakumulasi per unit.
3. **Stok mengendap (*aging stock* > 45–60 hari):** Harga jual tidak beradaptasi dengan umur stok sehingga menggerus arus kas.
4. **Kurangnya kendali negosiasi:** Tim sales tidak punya batas nego yang jelas atau justru mengetahui modal/HPP showroom.

## 2. Target KPI

* Rata-rata usia stok (*Days in Inventory*): **≤ 30–35 hari**
* Deviasi estimasi vs. realisasi HPP: **≤ 5%**
* Margin laba bersih per unit: **4%–8%**
* Rasio stok tua (> 60 hari): **< 10%** dari total inventori

## 3. Peran Pengguna (RBAC)

| Role | Akses Utama | Batasan Kerahasiaan |
| --- | --- | --- |
| `OWNER` | Penuh (config, margin, HPP, *refund leasing*, approval diskon, laporan laba, audit log). | Tidak ada. |
| `APPRAISER` | Inspeksi unit masuk, *Reverse Appraisal*, *Forward Deal Predictor*, komparator pasar, draft unit. | Tidak melihat laporan laba global showroom. |
| `ADMIN_OPS` | Input nota rekondisi, pajak/surat, komisi, dokumen transaksi, materi marketing. | Tidak bisa mengubah aturan margin/PKP atau *override* margin minimal. |
| `SALES` | Katalog unit `READY`/`BOOKED`, harga iklan, batas nego mandiri, simulator cicilan, pengajuan diskon, cetak *Price Tag* QR. | **WAJIB DIMASKING:** Tidak boleh melihat HPP, modal beli, *holding cost*, komisi makelar, `dealer_refund_*`, atau `projected_net_profit`. |

## 4. Daftar Fitur Inti

1. **Forward Deal & Profit Predictor (`pre_purchase_simulations`):** Input harga beli kandidat (mis. Rp130.000.000) → proyeksikan harga jual & laba bersih pada 4 skenario (Cepat Laku 3,5%, Optimal 5%, Margin Tinggi 7,5%, Kredit Konvensional + *Refund*) beserta status kelayakan terhadap pasar (`GREEN`/`YELLOW`/`RED`).
2. **Reverse Appraisal (*Smart Buying Engine*):** Hitung mundur **Harga Beli Maksimal** dari harga pasar lokal dikurangi margin, pajak, rekondisi, *holding cost*, dan cadangan risiko.
3. **Akumulasi HPP Riil & *Daily Holding Cost*:** Buku besar biaya per unit + peringatan *cost overrun* jika realisasi biaya ≥ 115% dari estimasi awal.
4. **Mesin Harga 4 Lapis & *Margin Guardrail*:** Otomatis menghasilkan `hard_floor_price`, `target_net_price`, `listing_price`, dan `clearance_price`. Mendukung **Non-PKP (PPN 0%)** dan **PKP (PPN besaran tertentu 1,1% sesuai PMK No. 11 Tahun 2025)**.
5. **Simulator Multi-Skema:** Perbandingan *side-by-side* **Cash**, **Kredit Konvensional** (dengan potongan OTR dari sebagian *refund leasing*), dan **Kredit Syariah (*Murabahah*)** (satu harga pokok = harga *cash*).
6. **Transaksi Tukar Tambah (*Trade-In*):** Atomik dua entitas (Unit A `SOLD` + Unit B `DRAFT`) dengan deteksi **Over-Allowance** wajib *approval* `OWNER`.
7. **Approval Diskon & *Aging Stock Alert*:** Notifikasi otomatis untuk penawaran di bawah `target_net_price`, serta fase usia stok (0–30 Hijau, 31–45 Kuning, 46–60 Oranye, >60 Merah).
8. **Sales Enablement:** Halaman mikro publik via **QR Code kaca depan** (`/u/[qr_slug]`), cetak *Price Tag* PDF, dan generator draf iklan (OLX, Mobil123, FB Marketplace, WhatsApp).

## 5. Cakupan MVP (Fase 1)

Fokuskan build pertama pada:

* Auth Supabase + RBAC 4 role
* Konfigurasi Showroom (`showroom_configs`)
* Kalkulator **Forward Deal Predictor** (Rp130 jt) & **Reverse Appraisal**
* Master Inventori Unit + Biaya Rekondisi + Harga 4 Lapis (Non-PKP & PKP 1,1%)
* Simulator Cash / Kredit Konvensional / Syariah
* Transaksi *Booking*, *Settle*, *Cancel*, dan *Trade-In*
* Halaman publik QR unit