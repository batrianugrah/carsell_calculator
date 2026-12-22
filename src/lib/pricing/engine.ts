import Decimal from 'decimal.js';

export type DecimalInput = Decimal | string | number;

export const DEFAULT_ROUNDING_STEP = new Decimal('500000');
export const DEFAULT_INSTALLMENT_STEP = new Decimal('1000');
export const PPN_RATE_PKP = new Decimal('0.011');
export const PPN_RATE_NON_PKP = new Decimal('0');
export const DEFAULT_TARGET_MARGIN_PCT = new Decimal('5');
export const DEFAULT_FAST_SELL_MARGIN_PCT = new Decimal('3.5');
export const DEFAULT_HIGH_MARGIN_PCT = new Decimal('7.5');
export const DEFAULT_CLEARANCE_MARGIN_PCT = new Decimal('1');
export const DEFAULT_NEGOTIATION_BUFFER_PCT = new Decimal('3.5');
export const DEFAULT_COST_OVERRUN_THRESHOLD_PCT = new Decimal('115');

export type AgingPhase = 'GREEN' | 'YELLOW' | 'ORANGE' | 'RED';

export function toDecimal(value: DecimalInput): Decimal {
  if (value instanceof Decimal) {
    return value;
  }
  return new Decimal(value);
}

/**
 * Pembulatan ke atas ke kelipatan `step` (default Rp500.000).
 * Menggunakan decimal.js agar bebas dari galat floating point.
 */
export function ceilToStep(
  value: DecimalInput,
  step: DecimalInput = DEFAULT_ROUNDING_STEP
): Decimal {
  const decValue = toDecimal(value);
  const decStep = toDecimal(step);
  if (decStep.lte(0)) {
    throw new Error('Langkah pembulatan harus lebih besar dari 0.');
  }
  return decValue.div(decStep).ceil().mul(decStep);
}

/**
 * Pembulatan ke bawah ke kelipatan `step` (default Rp500.000).
 */
export function floorToStep(
  value: DecimalInput,
  step: DecimalInput = DEFAULT_ROUNDING_STEP
): Decimal {
  const decValue = toDecimal(value);
  const decStep = toDecimal(step);
  if (decStep.lte(0)) {
    throw new Error('Langkah pembulatan harus lebih besar dari 0.');
  }
  return decValue.div(decStep).floor().mul(decStep);
}

/**
 * Pembulatan angsuran ke atas ke kelipatan Rp1.000.
 */
export function ceilInstallment(
  value: DecimalInput,
  step: DecimalInput = DEFAULT_INSTALLMENT_STEP
): Decimal {
  return ceilToStep(value, step);
}

/**
 * PMK No. 11 Tahun 2025:
 * PKP = 0.011 (1,1%), Non-PKP = 0.
 */
export function resolvePpnRate(isPkp: boolean): Decimal {
  return isPkp ? PPN_RATE_PKP : PPN_RATE_NON_PKP;
}

/**
 * DailyHoldingRate = monthlyFixedOverhead / (averageStockCapacity * 30)
 */
export function calculateDailyHoldingRate(
  monthlyFixedOverhead: DecimalInput,
  averageStockCapacity: number
): Decimal {
  if (averageStockCapacity <= 0) {
    throw new Error('Kapasitas rata-rata stok harus lebih besar dari 0.');
  }
  const overhead = toDecimal(monthlyFixedOverhead);
  if (overhead.lt(0)) {
    throw new Error('Overhead bulanan tidak boleh negatif.');
  }
  return overhead.div(new Decimal(averageStockCapacity).mul(30));
}

/**
 * HoldingCost = stockAgeDays * dailyHoldingRate
 */
export function calculateHoldingCost(
  stockAgeDays: number,
  dailyHoldingRate: DecimalInput
): Decimal {
  if (stockAgeDays < 0) {
    throw new Error('Usia stok tidak boleh negatif.');
  }
  return new Decimal(stockAgeDays).mul(toDecimal(dailyHoldingRate));
}

export interface HppCalculationInput {
  acquisitionCost: DecimalInput;
  reconditioningCost?: DecimalInput;
  taxDocCost?: DecimalInput;
  brokerCommissionCost?: DecimalInput;
  stockAgeDays?: number;
  dailyHoldingRate?: DecimalInput;
  /** Opsional: jika ingin langsung memasok nominal holding cost */
  holdingCostOverride?: DecimalInput;
}

export interface HppBreakdown {
  acquisitionCost: Decimal;
  reconditioningCost: Decimal;
  taxDocCost: Decimal;
  brokerCommissionCost: Decimal;
  stockAgeDays: number;
  dailyHoldingRate: Decimal;
  holdingCost: Decimal;
  totalHpp: Decimal;
}

export function calculateTotalHpp(input: HppCalculationInput): HppBreakdown {
  const acquisitionCost = toDecimal(input.acquisitionCost);
  const reconditioningCost = toDecimal(input.reconditioningCost ?? 0);
  const taxDocCost = toDecimal(input.taxDocCost ?? 0);
  const brokerCommissionCost = toDecimal(input.brokerCommissionCost ?? 0);
  const stockAgeDays = input.stockAgeDays ?? 0;
  const dailyHoldingRate = toDecimal(input.dailyHoldingRate ?? 0);

  if (
    acquisitionCost.lt(0) ||
    reconditioningCost.lt(0) ||
    taxDocCost.lt(0) ||
    brokerCommissionCost.lt(0)
  ) {
    throw new Error('Komponen biaya HPP tidak boleh bernilai negatif.');
  }

  const holdingCost =
    input.holdingCostOverride !== undefined
      ? toDecimal(input.holdingCostOverride)
      : calculateHoldingCost(stockAgeDays, dailyHoldingRate);

  if (holdingCost.lt(0)) {
    throw new Error('Biaya holding tidak boleh bernilai negatif.');
  }

  const totalHpp = acquisitionCost
    .plus(reconditioningCost)
    .plus(taxDocCost)
    .plus(brokerCommissionCost)
    .plus(holdingCost);

  return {
    acquisitionCost,
    reconditioningCost,
    taxDocCost,
    brokerCommissionCost,
    stockAgeDays,
    dailyHoldingRate,
    holdingCost,
    totalHpp,
  };
}

export interface FourLayerPricingInput {
  totalHpp: DecimalInput;
  isPkp: boolean;
  /** Persentase margin target (mis. 5 untuk 5%) */
  targetMarginPct?: DecimalInput;
  /** Persentase buffer negosiasi (mis. 3.5 untuk 3,5%) */
  negotiationBufferPct?: DecimalInput;
  /** Persentase margin likuidasi/clearance (default 1%) */
  clearanceMarginPct?: DecimalInput;
  /** Kelipatan pembulatan harga (default Rp500.000) */
  roundingStepAmount?: DecimalInput;
}

export interface FourLayerPricingResult {
  totalHpp: Decimal;
  isPkp: boolean;
  ppnRate: Decimal;
  targetMarginPct: Decimal;
  negotiationBufferPct: Decimal;
  clearanceMarginPct: Decimal;
  roundingStepAmount: Decimal;
  hardFloorPrice: Decimal;
  targetNetPrice: Decimal;
  listingPrice: Decimal;
  clearancePrice: Decimal;
  minAutonomousNegoPrice: Decimal;
  /** Estimasi PPN & laba bersih jika terjual tepat di targetNetPrice */
  ppnAtTargetNet: Decimal;
  projectedNetProfitAtTarget: Decimal;
}

/**
 * Menghitung 4 lapis harga:
 * 1. hardFloorPrice  = ceil_s(TotalHPP / (1 - t_PPN))
 * 2. targetNetPrice  = ceil_s(TotalHPP / (1 - m - t_PPN))
 * 3. listingPrice    = ceil_s(targetNetPrice * (1 + b))
 * 4. clearancePrice  = ceil_s(TotalHPP / (1 - 0.01 - t_PPN))
 */
export function calculateFourLayerPricing(
  input: FourLayerPricingInput
): FourLayerPricingResult {
  const totalHpp = toDecimal(input.totalHpp);
  const ppnRate = resolvePpnRate(input.isPkp);
  const targetMarginPct = toDecimal(
    input.targetMarginPct ?? DEFAULT_TARGET_MARGIN_PCT
  );
  const negotiationBufferPct = toDecimal(
    input.negotiationBufferPct ?? DEFAULT_NEGOTIATION_BUFFER_PCT
  );
  const clearanceMarginPct = toDecimal(
    input.clearanceMarginPct ?? DEFAULT_CLEARANCE_MARGIN_PCT
  );
  const roundingStepAmount = toDecimal(
    input.roundingStepAmount ?? DEFAULT_ROUNDING_STEP
  );

  if (totalHpp.lt(0)) {
    throw new Error('Total HPP tidak boleh negatif.');
  }

  const targetMarginRate = targetMarginPct.div(100);
  const negotiationBufferRate = negotiationBufferPct.div(100);
  const clearanceMarginRate = clearanceMarginPct.div(100);

  const hardFloorDenominator = new Decimal(1).minus(ppnRate);
  const targetNetDenominator = new Decimal(1)
    .minus(targetMarginRate)
    .minus(ppnRate);
  const clearanceDenominator = new Decimal(1)
    .minus(clearanceMarginRate)
    .minus(ppnRate);

  if (
    hardFloorDenominator.lte(0) ||
    targetNetDenominator.lte(0) ||
    clearanceDenominator.lte(0)
  ) {
    throw new Error('Kombinasi margin dan tarif PPN tidak valid (penyebut <= 0).');
  }

  const hardFloorPrice = ceilToStep(
    totalHpp.div(hardFloorDenominator),
    roundingStepAmount
  );
  const targetNetPrice = ceilToStep(
    totalHpp.div(targetNetDenominator),
    roundingStepAmount
  );
  const listingPrice = ceilToStep(
    targetNetPrice.mul(new Decimal(1).plus(negotiationBufferRate)),
    roundingStepAmount
  );
  const clearancePrice = ceilToStep(
    totalHpp.div(clearanceDenominator),
    roundingStepAmount
  );

  const ppnAtTargetNet = targetNetPrice.mul(ppnRate);
  const projectedNetProfitAtTarget = targetNetPrice
    .minus(ppnAtTargetNet)
    .minus(totalHpp);

  return {
    totalHpp,
    isPkp: input.isPkp,
    ppnRate,
    targetMarginPct,
    negotiationBufferPct,
    clearanceMarginPct,
    roundingStepAmount,
    hardFloorPrice,
    targetNetPrice,
    listingPrice,
    clearancePrice,
    minAutonomousNegoPrice: targetNetPrice,
    ppnAtTargetNet,
    projectedNetProfitAtTarget,
  };
}

/**
 * Cek peringatan cost overrun jika realisasi biaya >= threshold% (default 115%) dari estimasi.
 */
export function checkCostOverrun(
  estimatedNonAcqCost: DecimalInput,
  actualNonAcqCost: DecimalInput,
  thresholdPct: DecimalInput = DEFAULT_COST_OVERRUN_THRESHOLD_PCT
): {
  isOverrun: boolean;
  ratioPct: Decimal;
  thresholdPct: Decimal;
} {
  const estimated = toDecimal(estimatedNonAcqCost);
  const actual = toDecimal(actualNonAcqCost);
  const threshold = toDecimal(thresholdPct);

  if (estimated.lte(0)) {
    return {
      isOverrun: actual.gt(0),
      ratioPct: actual.gt(0) ? new Decimal(100) : new Decimal(0),
      thresholdPct: threshold,
    };
  }

  const ratioPct = actual.div(estimated).mul(100);
  return {
    isOverrun: ratioPct.gte(threshold),
    ratioPct,
    thresholdPct: threshold,
  };
}

/**
 * Klasifikasi fase usia stok:
 * 0–30 Hijau, 31–45 Kuning, 46–60 Oranye, >60 Merah.
 */
export function classifyAgingPhase(
  stockAgeDays: number,
  warningDays = 31,
  criticalDays = 46,
  liquidationDays = 61
): AgingPhase {
  if (stockAgeDays >= liquidationDays) return 'RED';
  if (stockAgeDays >= criticalDays) return 'ORANGE';
  if (stockAgeDays >= warningDays) return 'YELLOW';
  return 'GREEN';
}
