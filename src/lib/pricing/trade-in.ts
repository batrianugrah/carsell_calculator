import Decimal from 'decimal.js';
import {
  type DecimalInput,
  DEFAULT_ROUNDING_STEP,
  floorToStep,
  resolvePpnRate,
  toDecimal,
} from './engine';

export interface ReverseAppraisalInput {
  /** Harga jual net pasar lokal yang realistis (P_net_pasar) */
  marketNetRefPrice: DecimalInput;
  /** Target margin nominal atau persentase dari harga net pasar */
  targetMarginPct?: DecimalInput;
  targetMarginAmount?: DecimalInput;
  isPkp: boolean;
  estimatedRecondCost: DecimalInput;
  estimatedTaxDocCost: DecimalInput;
  estimatedHoldingCost: DecimalInput;
  riskReserveCost?: DecimalInput;
  roundingStepAmount?: DecimalInput;
}

export interface ReverseAppraisalResult {
  marketNetRefPrice: Decimal;
  targetMarginAmount: Decimal;
  ppnAmount: Decimal;
  estimatedRecondCost: Decimal;
  estimatedTaxDocCost: Decimal;
  estimatedHoldingCost: Decimal;
  riskReserveCost: Decimal;
  maxBuyingPriceRaw: Decimal;
  /** P_beli^max dibulatkan ke bawah (floor_s) agar aman melindungi margin */
  maxBuyingPrice: Decimal;
}

/**
 * Reverse Appraisal (Smart Buying Engine):
 * P_beli^max = floor_s(P_net_pasar - M_target - PPN - C_rekondisi - C_pajak - C_holding - C_risiko)
 */
export function calculateReverseAppraisal(
  input: ReverseAppraisalInput
): ReverseAppraisalResult {
  const marketNetRefPrice = toDecimal(input.marketNetRefPrice);
  const ppnRate = resolvePpnRate(input.isPkp);
  const ppnAmount = marketNetRefPrice.mul(ppnRate);

  const targetMarginAmount =
    input.targetMarginAmount !== undefined
      ? toDecimal(input.targetMarginAmount)
      : marketNetRefPrice.mul(toDecimal(input.targetMarginPct ?? 5).div(100));

  const estimatedRecondCost = toDecimal(input.estimatedRecondCost);
  const estimatedTaxDocCost = toDecimal(input.estimatedTaxDocCost);
  const estimatedHoldingCost = toDecimal(input.estimatedHoldingCost);
  const riskReserveCost = toDecimal(input.riskReserveCost ?? 0);
  const roundingStep = toDecimal(
    input.roundingStepAmount ?? DEFAULT_ROUNDING_STEP
  );

  const maxBuyingPriceRaw = marketNetRefPrice
    .minus(targetMarginAmount)
    .minus(ppnAmount)
    .minus(estimatedRecondCost)
    .minus(estimatedTaxDocCost)
    .minus(estimatedHoldingCost)
    .minus(riskReserveCost);

  const floored = floorToStep(maxBuyingPriceRaw, roundingStep);
  const maxBuyingPrice = floored.lt(0) ? new Decimal(0) : floored;

  return {
    marketNetRefPrice,
    targetMarginAmount,
    ppnAmount,
    estimatedRecondCost,
    estimatedTaxDocCost,
    estimatedHoldingCost,
    riskReserveCost,
    maxBuyingPriceRaw,
    maxBuyingPrice,
  };
}

export interface TradeInEvaluationInput {
  /** Unit A yang dijual */
  dealPriceA: DecimalInput;
  totalHppA: DecimalInput;
  isPkp: boolean;
  paymentMethodA: 'CASH' | 'CONVENTIONAL' | 'SYARIAH';
  dealerRefundGrossA?: DecimalInput;
  salesCommissionA?: DecimalInput;
  agingBonusA?: DecimalInput;
  /** Unit B yang diterima sebagai tukar tambah */
  actualBuyingPriceB: DecimalInput;
  unitBAppraisal: ReverseAppraisalInput;
}

export interface TradeInEvaluationResult {
  dealPriceA: Decimal;
  ppnAmountA: Decimal;
  profitA: Decimal;
  unitBMaxBuyingPrice: Decimal;
  actualBuyingPriceB: Decimal;
  /** O_B = max(0, P_beli_B - P_beli_B^max) */
  overAllowanceAmount: Decimal;
  requiresOwnerApproval: boolean;
  errorCode: 'TRADE_IN_OVERALLOWANCE' | null;
  /** Laba efektif = profitA - overAllowanceAmount */
  effectiveNetProfit: Decimal;
  unitBAppraisalDetail: ReverseAppraisalResult;
}

/**
 * Evaluasi Transaksi Trade-In & Deteksi Over-Allowance:
 * - PPN penjualan Unit A tetap dihitung dari FULL deal_price Unit A.
 * - Syariah memaksa dealer_refund = 0.
 * - Jika O_B > 0 -> wajib otorisasi OWNER (TRADE_IN_OVERALLOWANCE).
 */
export function evaluateTradeIn(
  input: TradeInEvaluationInput
): TradeInEvaluationResult {
  const dealPriceA = toDecimal(input.dealPriceA);
  const totalHppA = toDecimal(input.totalHppA);
  const ppnRate = resolvePpnRate(input.isPkp);
  const ppnAmountA = dealPriceA.mul(ppnRate);

  const dealerRefundGrossA =
    input.paymentMethodA === 'SYARIAH'
      ? new Decimal(0)
      : toDecimal(input.dealerRefundGrossA ?? 0);
  const salesCommissionA = toDecimal(input.salesCommissionA ?? 0);
  const agingBonusA = toDecimal(input.agingBonusA ?? 0);

  const profitA = dealPriceA
    .minus(ppnAmountA)
    .minus(totalHppA)
    .plus(dealerRefundGrossA)
    .minus(salesCommissionA)
    .minus(agingBonusA);

  const unitBAppraisalDetail = calculateReverseAppraisal({
    ...input.unitBAppraisal,
    isPkp: input.isPkp,
  });

  const actualBuyingPriceB = toDecimal(input.actualBuyingPriceB);
  const diff = actualBuyingPriceB.minus(unitBAppraisalDetail.maxBuyingPrice);
  const overAllowanceAmount = diff.gt(0) ? diff : new Decimal(0);
  const requiresOwnerApproval = overAllowanceAmount.gt(0);

  const effectiveNetProfit = profitA.minus(overAllowanceAmount);

  return {
    dealPriceA,
    ppnAmountA,
    profitA,
    unitBMaxBuyingPrice: unitBAppraisalDetail.maxBuyingPrice,
    actualBuyingPriceB,
    overAllowanceAmount,
    requiresOwnerApproval,
    errorCode: requiresOwnerApproval ? 'TRADE_IN_OVERALLOWANCE' : null,
    effectiveNetProfit,
    unitBAppraisalDetail,
  };
}
