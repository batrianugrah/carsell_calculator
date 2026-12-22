# AutoPrice Pro — Tahapan & Prompt Vibe Coding

Gunakan urutan ini agar *AI coding agent* membangun aplikasi secara rapi, teruji, dan tidak merusak kode sebelumnya. **Selesaikan dan uji satu fase sebelum lanjut ke fase berikutnya.**

## Fase 0 — Scaffold & Koneksi Supabase

* \[ \] Inisialisasi Next.js App Router + TypeScript + Tailwind CSS + `lucide-react` + `decimal.js` + `zod` + `recharts` + `@supabase/ssr` + `@supabase/supabase-js`.
* \[ \] Siapkan `src/lib/supabase/{client,server,admin}.ts` dan `src/lib/auth/guard.ts`.
* \[ \] Jalankan migrasi SQL di Supabase SQL Editor (`users`, `showroom_configs`, `vehicles`, `pre_purchase_simulations`, `pricing_snapshots`, `financing_schemes`, `sales_transactions`, dll.).

**Prompt siap pakai:**

> "Baca `AGENTS.md` dan `docs/arsitektur-database-supabase-vercel.md`. Setup helper Supabase (`client.ts`, `server.ts`, `admin.ts` dengan `server-only`), `src/lib/format.ts` (`formatIDR`, `formatPercent`), dan `src/lib/auth/guard.ts` (`requireRole`). Jangan membuat halaman UI dulu."

## Fase 1 — Core Math Engine (`decimal.js`) + Unit Test

* \[ \] `src/lib/pricing/engine.ts` (HPP, holding cost, PPN 1,1% PKP, 4 lapis harga).
* \[ \] `src/lib/pricing/predictor.ts` (Forward Deal Predictor 4 skenario).
* \[ \] `src/lib/pricing/financing.ts` (Closed-form Kredit Konvensional & Syariah *Murabahah*).
* \[ \] `src/lib/pricing/trade-in.ts` (Reverse Appraisal & *Over-Allowance*).

**Prompt siap pakai:**

> "Baca `docs/rumus-matematika-logika-bisnis.md`. Buat semua file di `src/lib/pricing/` menggunakan `decimal.js` (tanpa float). Pembulatan harga WAJIB `ceil` ke Rp500.000 per lapis. Sertakan unit test untuk angka uji beli Rp130.000.000 (HPP Rp139 jt; Optimal Non-PKP Net Rp146,5 jt / Iklan Rp152 jt, PKP 1,1% Net Rp148,5 jt / Iklan Rp154 jt — seluruh tabel §4), Kredit Konvensional (OTR Rp149 jt, refund Rp6.587.500, angsuran Rp3.710.000, laba Non-PKP Rp15.587.500), dan Syariah (akad Rp174.344.000, angsuran Rp3.577.000). Input lengkap ada di §5 dan §6 dokumen rumus."

## Fase 2 — Forward Deal Predictor UI & API (Quick Win)

* \[ \] API `POST /api/v1/appraisals/predict-profit` & `GET /api/v1/appraisals/simulations`.
* \[ \] Halaman `/predictor` dengan kartu KPI, grafik `recharts`, badge `GREEN`/`YELLOW`/`RED`, dan simpan ke Supabase.

## Fase 3 — Inventori, Harga 4 Lapis & RBAC Masking

* \[ \] API `/api/v1/vehicles/[id]/pricing/calculate` & `/current` (masking ketat untuk `SALES`).
* \[ \] Halaman `/vehicles` & `/vehicles/[id]` lengkap dengan tab simulator Cash / Konvensional / Syariah.

## Fase 4 — Negosiasi, Trade-In Atomik & Halaman QR Publik

* \[ \] API `/api/v1/negotiations` + `/decision`.
* \[ \] API `/api/v1/transactions/trade-in` (memanggil RPC `execute_trade_in_atomic` dengan `Idempotency-Key`).
* \[ \] Halaman publik `/u/[qr_slug]` dan generator teks iklan / QR.

## Fase 5 — Deploy Vercel & Verifikasi Produksi

* \[ \] Set Environment Variables di Vercel (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `CRON_SECRET`).
* \[ \] Uji login 2 akun berbeda (`OWNER` vs `SALES`) dan pastikan response JSON Network tab akun `SALES` **0% mengandung data HPP atau `dealer_refund`**.