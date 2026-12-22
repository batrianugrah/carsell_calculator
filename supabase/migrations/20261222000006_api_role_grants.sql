-- =============================================================================
-- 006 — Hak akses tabel untuk role Data API Supabase
-- -----------------------------------------------------------------------------
-- Project Supabase baru tidak lagi otomatis memberi GRANT tabel ke role API.
-- Tanpa migrasi ini, setiap query gagal dengan 42501 "permission denied".
--
-- Keamanan:
--  * Batas akses baris tetap dijaga RLS (aktif di semua tabel, migrasi 002/004);
--    SALES tidak punya policy SELECT pada tabel sensitif.
--  * anon TIDAK diberi akses tabel. Halaman publik QR memakai service_role
--    lewat Route Handler dengan DTO terfilter.
--  * Fungsi trigger & execute_trade_in_atomic TIDAK dibuka ke authenticated
--    (REVOKE di migrasi 004/005 tetap berlaku).
-- =============================================================================

GRANT USAGE ON SCHEMA public TO authenticated, service_role;

-- service_role: dipakai server-side (src/lib/supabase/admin.ts) setelah requireRole.
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO service_role;
GRANT EXECUTE ON FUNCTION public.current_user_role() TO service_role;
GRANT EXECUTE ON FUNCTION public.current_app_user_id() TO service_role;

-- authenticated: baris dibatasi RLS per role.
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated;
-- Helper RLS dipanggil dari dalam policy, sehingga wajib bisa dieksekusi.
GRANT EXECUTE ON FUNCTION public.current_user_role() TO authenticated;
GRANT EXECUTE ON FUNCTION public.current_app_user_id() TO authenticated;

-- Tabel/sequence yang dibuat migrasi berikutnya otomatis ikut.
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT ALL ON TABLES TO service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT ALL ON SEQUENCES TO service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO authenticated;
