import Decimal from 'decimal.js';

export type NumericLike = Decimal | string | number;

const idrFormatter = new Intl.NumberFormat('id-ID', {
  style: 'currency',
  currency: 'IDR',
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
});

const percentFormatter = new Intl.NumberFormat('id-ID', {
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

const dateFormatter = new Intl.DateTimeFormat('id-ID', {
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  timeZone: 'Asia/Jakarta',
});

const dateTimeFormatter = new Intl.DateTimeFormat('id-ID', {
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'Asia/Jakarta',
});

function toDecimal(value: NumericLike): Decimal {
  if (value instanceof Decimal) return value;
  return new Decimal(value);
}

/**
 * Memformat nominal Rupiah menggunakan konvensi Indonesia (Rp130.000.000).
 * Pembulatan tampilan menggunakan Decimal.ROUND_HALF_UP agar tidak bias float JS.
 */
export function formatIDR(value: NumericLike): string {
  const rounded = toDecimal(value).toDecimalPlaces(0, Decimal.ROUND_HALF_UP);
  return idrFormatter.format(BigInt(rounded.toFixed(0))).replace(/\u00a0/g, '');
}

/**
 * Memformat persentase untuk tampilan UI (mis. 5 -> "5%", 1.1 -> "1,1%").
 * Parameter `isRate = true` jika input berbentuk rasio desimal (mis. 0.011 -> "1,1%").
 */
export function formatPercent(
  value: NumericLike,
  options?: { isRate?: boolean; fractionDigits?: number }
): string {
  const dec = options?.isRate
    ? toDecimal(value).mul(100)
    : toDecimal(value);
  const digits = options?.fractionDigits ?? 2;
  const rounded = dec.toDecimalPlaces(digits, Decimal.ROUND_HALF_UP);
  const formatted =
    digits === 2
      ? percentFormatter.format(Number(rounded.toFixed(digits)))
      : new Intl.NumberFormat('id-ID', {
          minimumFractionDigits: 0,
          maximumFractionDigits: digits,
        }).format(Number(rounded.toFixed(digits)));
  return `${formatted}%`;
}

/**
 * Memformat tanggal ke Bahasa Indonesia (zona waktu WIB / Asia/Jakarta).
 */
export function formatDateID(
  value: Date | string | number,
  options?: { withTime?: boolean }
): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    return '-';
  }
  return options?.withTime
    ? dateTimeFormatter.format(date)
    : dateFormatter.format(date);
}
