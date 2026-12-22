# AutoPrice Pro — Panduan Desain UI/UX

## 1. Gaya Visual

* **Estetika:** Clean, profesional, *high-trust financial dashboard* (nuansa showroom modern).
* **Warna Utama:** Slate/Navy gelap (`#0f172a`) untuk navigasi & teks utama, Emerald (`#10b981`) untuk status `GREEN`/`OPTIMAL`, Amber (`#f59e0b`) untuk `YELLOW`/`WARNING`, Rose/Red (`#ef4444`) untuk `RED`/`LIQUIDATION`.
* **Tipografi:** `Inter` atau `Plus Jakarta Sans`, gunakan `tabular-nums` pada seluruh angka Rupiah dan persentase agar sejajar rapi di tabel & kartu KPI.
* **Responsivitas:** *Mobile-first* untuk halaman **Appraiser** (`/predictor`) dan **QR Publik** (`/u/[qr_slug]`); *desktop-friendly* untuk **Dashboard Owner**.

## 2. Layar Utama

1. **Forward Deal Predictor (`/predictor`):**
   * Kiri/Atas: Form input harga beli kandidat (default Rp130.000.000), rekondisi, pajak, komisi, target hari jual, harga pasar lokal, toggle Non-PKP / PKP 1,1%.
   * Kanan/Bawah: 4 kartu KPI (Total HPP, Harga Iklan Optimal, Laba Bersih Optimal, Badge Kelayakan `GREEN`/`YELLOW`/`RED`) + Bar Chart perbandingan 4 skenario + tombol **"Simpan Simulasi"** & **"Konversi ke Stok"**.
2. **Inventori (`/vehicles`):** Tabel/card unit dengan badge status, usia stok (hari), posisi harga vs pasar, dan filter cepat.
3. **Detail Unit (`/vehicles/[id]`):**
   * Tab *Ringkasan & Harga* (untuk `SALES`: hanya Harga Iklan & Batas Nego Mandiri; untuk `OWNER`: 4 Lapis Harga + Breakdown HPP + *Breakeven Countdown*).
   * Tab *Simulator Kredit* (perbandingan Cash, Kredit Konvensional, Syariah *Murabahah*).
   * Tab *Pengeluaran Bengkel* (sembunyikan dari `SALES`).
   * Tab *Marketing & QR* (preview *Price Tag* PDF + tombol salin teks iklan).
4. **Halaman Publik QR (`/u/[qr_slug]`):** Tanpa login, fokus foto unit, badge Bebas Banjir/Tabrak, harga tayang, dan kalkulator DP/cicilan interaktif + tombol WhatsApp Sales.