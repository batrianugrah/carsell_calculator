import 'server-only';
import { apiError } from '@/lib/api/response';
import type { ApiErrorCode } from '@/types/database';

export interface RpcErrorLike {
  message: string;
  details?: string | null;
  code?: string;
}

/**
 * Exception RPC transaksi (migrasi 005/007) memakai kode error API sebagai pesan
 * dan penjelasan berbahasa Indonesia di DETAIL.
 */
const RPC_ERROR_MAP: Array<{ match: string; code: ApiErrorCode; status: number; message: string }> = [
  { match: 'VEHICLE_ALREADY_LOCKED', code: 'VEHICLE_ALREADY_LOCKED', status: 409, message: 'Unit atau transaksi tidak dapat diproses pada status saat ini.' },
  { match: 'TRADE_IN_OVERALLOWANCE', code: 'TRADE_IN_OVERALLOWANCE', status: 422, message: 'Over-allowance trade-in wajib dieksekusi oleh OWNER.' },
  { match: 'MARGIN_BELOW_GUARDRAIL', code: 'MARGIN_BELOW_GUARDRAIL', status: 422, message: 'Harga di bawah batas yang diizinkan untuk role Anda.' },
  { match: 'FORBIDDEN_FIELD_ACCESS', code: 'FORBIDDEN_FIELD_ACCESS', status: 403, message: 'Anda tidak memiliki hak untuk tindakan ini.' },
  { match: 'RESOURCE_NOT_FOUND', code: 'RESOURCE_NOT_FOUND', status: 404, message: 'Data yang dibutuhkan tidak ditemukan.' },
  { match: 'IDEMPOTENCY_KEY_REUSED', code: 'IDEMPOTENCY_KEY_REUSED', status: 409, message: 'Idempotency-Key sudah dipakai untuk permintaan lain.' },
  { match: 'IDEMPOTENCY_IN_PROGRESS', code: 'IDEMPOTENCY_IN_PROGRESS', status: 409, message: 'Permintaan dengan Idempotency-Key ini sedang diproses.' },
  { match: 'VALIDATION_ERROR', code: 'VALIDATION_ERROR', status: 422, message: 'Data tidak valid.' },
];

/** Mengembalikan response API untuk error RPC yang dikenal, atau null bila tidak dikenal. */
export function mapRpcError(rpcError: RpcErrorLike) {
  if (rpcError.code === '23505') {
    return apiError('VALIDATION_ERROR', 'Data duplikat: kode atau slug sudah dipakai.', 409);
  }
  const mapped = RPC_ERROR_MAP.find((entry) => rpcError.message.includes(entry.match));
  if (!mapped) {
    return null;
  }
  return apiError(mapped.code, rpcError.details || mapped.message, mapped.status);
}
