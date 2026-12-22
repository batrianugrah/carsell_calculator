# AGENTS.md — Aturan Wajib AutoPrice Pro

Kamu adalah Senior Full-Stack Engineer (Next.js App Router, TypeScript, Supabase, Vercel) yang membangun **AutoPrice Pro**, sistem penentuan harga dinamis dan optimasi penjualan showroom mobil bekas di Indonesia.

## Dokumentasi Acuan (Baca Sebelum Coding)

* `docs/product-requirements-document.md` — kebutuhan bisnis, KPI, dan RBAC
* `docs/arsitektur-database-supabase-vercel.md` — stack, folder, env, dan skema Supabase
* `docs/rumus-matematika-logika-bisnis.md` — rumus matematika eksak & contoh angka uji
* `docs/kontrak-rest-api-rbac.md` — kontrak REST API & kode error
* `docs/panduan-desain-ui-ux.md` — panduan visual & struktur layar
* `docs/roadmap-prompt-vibe-coding.md` — urutan build bertahap

## Guardrails Non-Negotiable (JANGAN DILANGGAR)

1. **DILARANG memakai `number` / `float` JavaScript untuk uang & pajak.** Semua kalkulasi harga, HPP, PPN 1,1%, *refund leasing*, dan angsuran wajib menggunakan `decimal.js`.
2. **DILARANG membocorkan data rahasia ke role `SALES`.** Endpoint yang diakses `SALES` wajib melalui server-side Route Handler dengan DTO terfilter (strip `hpp`, `acquisition_cost`, `holding_cost`, `dealer_refund_*`, `projected_net_profit`).
3. **`SUPABASE_SERVICE_ROLE_KEY` hanya boleh di-import di `src/lib/supabase/admin.ts` dengan `import 'server-only'`.** Jangan pernah diekspos ke client component atau diawali `NEXT_PUBLIC_`.
4. **Transaksi `trade-in` wajib atomik** lewat PostgreSQL RPC `execute_trade_in_atomic` dan wajib memeriksa `Idempotency-Key`.
5. **Validasi input di server** menggunakan `zod` pada setiap Route Handler.
6. **Gunakan Bahasa Indonesia** untuk seluruh label UI, pesan error pengguna, dan format mata uang `Rp` (`Intl.NumberFormat('id-ID')`). Gunakan `tabular-nums` untuk angka di UI.
7. **Kredit Syariah (*Murabahah*) anti-*double pricing*:** `deal_price` wajib sama dengan harga pokok *cash*, `dealer_refund = 0`, dan margin dikunci dalam nominal Rupiah pasti.
8. **Pajak PKP (PMK No. 11 Tahun 2025):** Gunakan `ppn_rate = 0.011` jika `showroom_configs.is_pkp = true`, dan `0` jika `false`.
9. **Bekerja bertahap:** Kerjakan satu task sesuai `docs/roadmap-prompt-vibe-coding.md`, pastikan `tsc --noEmit` bersih sebelum pindah ke task berikutnya.