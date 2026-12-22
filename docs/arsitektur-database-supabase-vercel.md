# AutoPrice Pro — Arsitektur & Skema Database (Supabase + Vercel)

## 1. Tech Stack

* **Framework:** Next.js (App Router, TypeScript, strict mode)
* **Styling:** Tailwind CSS + `lucide-react` + `recharts` (grafik)
* **Validasi:** `zod`
* **Presisi Uang:** `decimal.js` (WAJIB untuk semua kalkulasi Rupiah, DILARANG pakai `number` float)
* **Database & Auth:** Supabase (PostgreSQL 15+, Supabase Auth via `@supabase/ssr`, Supabase Storage)
* **PDF & QR:** `qrcode` + `pdf-lib` atau `@react-pdf/renderer` (ringan di Vercel Serverless)
* **Hosting:** Vercel (`sin1` Singapore) + Supabase (`ap-southeast-1` Singapore)

## 2. Environment Variables

```env
NEXT_PUBLIC_SUPABASE_URL=https://xxxxxxxxxxxx.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=eyJhbGciOi...
SUPABASE_SERVICE_ROLE_KEY=eyJhbGciOi...   # SERVER-ONLY! Jangan diawali NEXT_PUBLIC_
CRON_SECRET=string-acak-minimal-32-karakter
```

## 3. Struktur Folder

```text
src/
├── app/
│   ├── (auth)/login/page.tsx
│   ├── (dashboard)/
│   │   ├── layout.tsx                  # Sidebar + cek role
│   │   ├── page.tsx                    # Dashboard sesuai role
│   │   ├── predictor/page.tsx          # Forward Deal Predictor (simulasi beli)
│   │   ├── vehicles/page.tsx           # Daftar inventori
│   │   ├── vehicles/[id]/page.tsx      # Detail unit, HPP, harga 4 lapis, simulator
│   │   ├── negotiations/page.tsx       # Antrean approval diskon
│   │   ├── transactions/page.tsx       # Booking, settle, cancel, trade-in
│   │   └── settings/page.tsx           # Konfigurasi showroom (OWNER)
│   ├── u/[qr_slug]/page.tsx            # Halaman publik scan QR kaca depan
│   └── api/
│       ├── v1/                         # Route Handlers sesuai kontrak OpenAPI
│       └── cron/daily-ticker/route.ts  # Dilindungi Authorization: Bearer CRON_SECRET
├── components/                         # UI reusable (formatters, badges, cards, charts)
└── lib/
    ├── supabase/
    │   ├── client.ts                   # Browser client (anon key)
    │   ├── server.ts                   # Server client (@supabase/ssr cookie)
    │   └── admin.ts                    # Service role client (import 'server-only')
    ├── auth/guard.ts                   # requireRole(['OWNER', ...])
    ├── format.ts                       # formatIDR(), formatDateID()
    └── pricing/
        ├── engine.ts                   # 4 lapis harga, HPP, holding cost, PPN 1,1%
        ├── predictor.ts                # Forward Deal Predictor (4 skenario)
        ├── financing.ts                # Closed-form Kredit Konvensional & Syariah
        └── trade-in.ts                 # Reverse Appraisal & over-allowance
```

## 4. Ringkasan Tabel Supabase (PostgreSQL)

Gunakan `UUID` untuk Primary Key dan `NUMERIC(15,2)` untuk uang. Persentase memakai `_pct` (mis. `5.00` = 5%) dan rasio desimal memakai `_rate` (mis. `0.0110` = 1,1%).

 1. `roles` (`OWNER`, `APPRAISER`, `ADMIN_OPS`, `SALES`)
 2. `users` (terhubung ke `auth.users` via `auth_user_id`)
 3. `showroom_configs` (overhead bulanan, kapasitas stok, `is_pkp`, `ppn_rate`, target margin, buffer nego, threshold aging 31/46/61, rounding Rp500.000)
 4. `vehicles` (master unit, status `DRAFT`/`RECONDITIONING`/`READY`/`BOOKED`/`SOLD`/`CANCELLED`, `public_qr_slug`, `trade_in_group_id`)
 5. `acquisition_inspections` (skor 1–5, bebas banjir/tabrak, estimasi biaya, `max_buying_price`, `actual_buying_price`, `trade_in_flag`)
 6. `pre_purchase_simulations` (kandidat simulasi *Forward Deal Predictor* + `converted_vehicle_id`)
 7. `reconditioning_expenses` (nota bengkel, pajak, komisi makelar)
 8. `market_comparators` (3–5 iklan kompetitor)
 9. `pricing_snapshots` (4 lapis harga, `is_current = TRUE` partial unique index per unit, `total_hpp` generated column)
10. `financing_schemes` (`CONVENTIONAL` / `SYARIAH`, tenor, min DP, bunga/margin, `dealer_refund_*`)
11. `negotiation_approvals` (`AUTO_APPROVED`, `PENDING`, `APPROVED`, `REJECTED`, `EXPIRED`)
12. `sales_transactions` (`BOOKED`, `SOLD`, `CANCELLED`, `trade_in_group_id`, snapshot laba final immutable)
13. `misc_income_entries` (booking hangus `BOOKING_FORFEITED`, bukan pengurang HPP)
14. `aging_and_cost_alerts` (`COST_OVERRUN`, `AGING_WARNING`, `AGING_CRITICAL`, `AGING_LIQUIDATION`)
15. `marketing_contents` (draf iklan & `qr_scan_count`)
16. `audit_logs` (jejak perubahan harga, biaya, konfigurasi, approval)
17. `idempotency_keys` (cegah duplikasi mutasi serverless)

**View Real-Time:** `v_vehicle_live_hpp` (dengan `security_invoker = true`).\
**Storage Buckets:** `vehicle-photos` (publik), `price-tags` (publik), `expense-receipts` (privat khusus `OWNER`/`ADMIN_OPS`).\
**RPC Atomik:** `execute_trade_in_atomic(...)` hanya boleh dieksekusi oleh `service_role`.