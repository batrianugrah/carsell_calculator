# AutoPrice Pro — Kontrak API (`/api/v1`) & Aturan RBAC

## 1. Standar Respons

```json
{ "success": true, "message": "...", "data": {}, "meta": {} }
```

Error:

```json
{ "success": false, "error_code": "MARGIN_BELOW_GUARDRAIL", "message": "...", "details": {} }
```

## 2. Daftar Endpoint Inti

| Method | Endpoint | RBAC | Keterangan |
| --- | --- | --- | --- |
| `POST` | `/api/v1/appraisals/predict-profit` | `OWNER`, `APPRAISER` | Simulasi Forward Deal Predictor (opsional simpan ke `pre_purchase_simulations`). |
| `GET` | `/api/v1/appraisals/simulations` | `OWNER`, `APPRAISER` | Riwayat simulasi kandidat beli. |
| `POST` | `/api/v1/appraisals/simulations/[id]/convert-to-stock` | `OWNER`, `ADMIN_OPS` | Konversi simulasi ke `vehicles` (`DRAFT`). |
| `POST` | `/api/v1/appraisals/simulate-max-buy` | `OWNER`, `APPRAISER` | Simulasi Reverse Appraisal (*max buying price*). |
| `POST` | `/api/v1/vehicles/[id]/pricing/calculate` | `OWNER`, `ADMIN_OPS` | Hitung & simpan snapshot 4 lapis harga (`force_override` khusus `OWNER`). |
| `GET` | `/api/v1/vehicles/[id]/pricing/current` | Semua | **Field masking:** `SALES` hanya menerima `listing_price` & `min_autonomous_nego_price`. |
| `POST` | `/api/v1/vehicles/[id]/simulate-payment` | Semua | Simulasi Cash, Kredit Konvensional, Syariah (`owner_profit_summary` khusus `OWNER`). |
| `GET` | `/api/v1/negotiations` | `SALES`, `OWNER` | Daftar negosiasi (`?status=`). `SALES` hanya miliknya tanpa snapshot `target_net`/`hard_floor`. |
| `GET`/`PUT` | `/api/v1/settings/showroom` | `GET`: `OWNER`, `APPRAISER`, `ADMIN_OPS`; `PUT`: `OWNER` | Konfigurasi showroom. `ppn_rate` diturunkan otomatis dari `is_pkp` (guardrail #8). Perubahan dicatat di `audit_logs`. |
| `POST` | `/api/v1/negotiations` | `SALES`, `OWNER` | `>= target_net_price` → `AUTO_APPROVED` (201); `<` → `PENDING` (202). |
| `POST` | `/api/v1/negotiations/[id]/decision` | `OWNER` | Wajib header `Idempotency-Key`. Approve/reject diskon. |
| `GET` | `/api/v1/transactions` | `SALES`, `ADMIN_OPS`, `OWNER` | Daftar transaksi (`?status=`). `SALES` hanya transaksi miliknya, tanpa HPP/refund/komisi/laba. |
| `POST` | `/api/v1/transactions/book` | `SALES`, `ADMIN_OPS`, `OWNER` | RPC `book_vehicle_atomic`. Unit wajib `READY`. Harga < `target_net_price` wajib `negotiation_id` berstatus `AUTO_APPROVED`/`APPROVED` (kecuali `OWNER`). |
| `POST` | `/api/v1/transactions/[id]/settle` | `ADMIN_OPS`, `OWNER` | RPC `settle_transaction_atomic`. Finalisasi `SOLD` + snapshot laba immutable (trigger menolak UPDATE/DELETE transaksi final). |
| `POST` | `/api/v1/transactions/[id]/cancel` | `ADMIN_OPS`, `OWNER` | RPC `cancel_booking_atomic`. Kembali `READY`; booking hangus ke `misc_income_entries` (pengembalian uang booking khusus `OWNER`). |
| `POST` | `/api/v1/transactions/trade-in` | `ADMIN_OPS`, `OWNER` | Wajib `Idempotency-Key` (+ hash SHA-256 body sebagai `p_request_hash`). Memanggil RPC `execute_trade_in_atomic` via admin client. Over-allowance & harga di bawah `hard_floor_price` hanya bisa dieksekusi `OWNER`. Unit A `BOOKED` wajib menyertakan `booking_transaction_id`. |
| `GET` | `/api/v1/public/units/[qr_slug]` | Publik | Data mikro QR unit & increment `qr_scan_count`. |

## 3. Kode Error Bisnis

* `UNAUTHORIZED` (401)
* `FORBIDDEN_FIELD_ACCESS` (403)
* `RESOURCE_NOT_FOUND` (404)
* `VEHICLE_ALREADY_LOCKED` (409)
* `MARGIN_BELOW_GUARDRAIL` (422)
* `TRADE_IN_OVERALLOWANCE` (422)
* `COST_OVERRUN_ACK_REQUIRED` (422)