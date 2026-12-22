# Checklist Deploy Vercel & Verifikasi Produksi — AutoPrice Pro

## 1. Setup Supabase (`ap-southeast-1` Singapore)

Jalankan **7 file migrasi** berikut secara berurutan di **Supabase SQL Editor** (004–006 WAJIB — perbaikan keamanan RLS negosiasi, rotasi snapshot harga, RPC trade-in yang dipanggil aplikasi, dan GRANT tabel untuk role API; tanpa 006 semua API gagal `42501 permission denied`):

1. `supabase/migrations/20261222000001_initial_schema.sql`
2. `supabase/migrations/20261222000002_rls_and_storage.sql`
3. `supabase/migrations/20261222000003_execute_trade_in_atomic.sql`
4. `supabase/migrations/20261222000004_review_fixes.sql`
5. `supabase/migrations/20261222000005_trade_in_booking_and_overallowance.sql`
6. `supabase/migrations/20261222000006_api_role_grants.sql`
7. `supabase/migrations/20261222000007_sales_transaction_lifecycle.sql` (booking / settle / cancel)

Verifikasi cepat setelah migrasi (SQL Editor):

```sql
-- harus mengembalikan 26 argumen (signature migrasi 005)
SELECT pronargs FROM pg_proc WHERE proname = 'execute_trade_in_atomic';
-- harus ada 2 trigger
SELECT tgname FROM pg_trigger WHERE tgname IN ('trg_negotiations_enforce_insert', 'trg_pricing_snapshots_rotate_current');
-- harus true (migrasi 006)
SELECT has_table_privilege('service_role', 'public.vehicles', 'SELECT');
```

Pastikan:
- View `v_vehicle_live_hpp` memiliki `security_invoker = true`.
- Partial unique index `idx_pricing_snapshots_one_current_per_vehicle` aktif.
- RPC `execute_trade_in_atomic` hanya dapat dieksekusi oleh `service_role`.
- Storage buckets `vehicle-photos` (publik), `price-tags` (publik), dan `expense-receipts` (privat) sudah terbentuk.

## 2. Environment Variables di Vercel (`sin1` Singapore)

Tambahkan di **Project Settings → Environment Variables**:

```env
NEXT_PUBLIC_SUPABASE_URL=https://xxxxxxxxxxxx.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=eyJhbGciOi...
SUPABASE_SERVICE_ROLE_KEY=eyJhbGciOi...   # SERVER-ONLY!
CRON_SECRET=<string-acak-minimal-32-karakter>
```

> **Peringatan Keamanan:** Jangan pernah menambahkan awalan `NEXT_PUBLIC_` pada `SUPABASE_SERVICE_ROLE_KEY` atau `CRON_SECRET`.

## 3. Verifikasi RBAC Produksi (2 Akun: `OWNER` vs `SALES`)

1. Buat 2 user di Supabase Auth (`owner@showroom.test` & `sales@showroom.test`).
2. Hubungkan keduanya di tabel `public.users` ke `role_id` masing-masing (`OWNER` dan `SALES`):

   ```sql
   INSERT INTO public.users (auth_user_id, role_id, full_name, email)
   SELECT au.id, r.id, 'Pemilik Showroom', au.email
   FROM auth.users au JOIN public.roles r ON r.code = 'OWNER'
   WHERE au.email = 'owner@showroom.test';
   ```
3. Buka `/login`, masuk dengan masing-masing akun; halaman `/predictor` & `/vehicles` tanpa login wajib dialihkan ke `/login`.
4. Uji `GET /api/v1/public/units/slug-tidak-ada` → wajib **404**, bukan 500 (500 berarti `SUPABASE_SERVICE_ROLE_KEY` belum diset atau migrasi belum dijalankan).
5. Login sebagai **`SALES`**, buka DevTools → tab **Network**, lalu periksa response JSON dari:
   - `GET /api/v1/vehicles`
   - `GET /api/v1/vehicles/[id]`
   - `GET /api/v1/vehicles/[id]/pricing/current`
   - `POST /api/v1/vehicles/[id]/simulate-payment`
   - `POST /api/v1/negotiations`
6. Pastikan **0%** response `SALES` memuat salah satu key rahasia berikut:
   - `hpp`, `total_hpp`, `live_total_hpp`, `snapshot_total_hpp`
   - `acquisition_cost`, `holding_cost`, `reconditioning_cost`, `tax_doc_cost`, `broker_commission_cost`
   - `dealer_refund_fixed`, `dealer_refund_pct`, `dealer_refund_gross`
   - `projected_net_profit`, `effective_net_profit`, `owner_profit_summary`
   - `hard_floor_price`, `clearance_price`
7. Pastikan endpoint berikut mengembalikan **403 `FORBIDDEN_FIELD_ACCESS`** jika diakses oleh `SALES`:
   - `POST /api/v1/appraisals/predict-profit`
   - `GET /api/v1/appraisals/simulations`
   - `POST /api/v1/vehicles/[id]/pricing/calculate`
   - `POST /api/v1/negotiations/[id]/decision`
   - `POST /api/v1/transactions/trade-in`
8. Pastikan halaman publik **`/u/[qr_slug]`** dapat dibuka tanpa login dan hanya menampilkan data katalog + `listing_price`.
