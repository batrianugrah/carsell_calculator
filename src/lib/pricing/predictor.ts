import Decimal from 'decimal.js';
import type { MarketFeasibilityStatus } from '@/types/database';
import {
  type DecimalInput,
  DEFAULT_FAST_SELL_MARGIN_PCT,
  DEFAULT_HIGH_MARGIN_PCT,
  DEFAULT_NEGOTIATION_BUFFER_PCT,
  DEFAULT_ROUNDING_STEP,
  DEFAULT_TARGET_MARGIN_PCT,
  calculateFourLayerPricing,
  calculateTotalHpp,
  toDecimal,
} from './engine';
import {
  type ConventionalFinancingInput,
  type ConventionalFinancingResult,
  calculateConventionalFinancing,
} from './financing';

export type PredictorScenarioCode =
  | 'FAST_SELL'
  | 'OPTIMAL'
  | 'HIGH_MARGIN'
  | 'CONVENTIONAL_CREDIT';

export interface PredictorScenarioResult {
  code: PredictorScenarioCode;
  label: string;
  targetMarginPct: Decimal;
  netPrice: Decimal;
  listingPrice: Decimal;
  ppnAmount: Decimal;
  projectedNetProfit: Decimal;
  effectiveMarginPct: Decimal;
  dealerRefundGross: Decimal;
  financingDetail?: ConventionalFinancingResult;
}

export interface ForwardDealPredictorInput {
  candidateBuyingPrice: DecimalInput;
  estimatedRecondCost: DecimalInput;
  estimatedTaxDocCost: DecimalInput;
  estimatedBrokerFee: DecimalInput;
  targetHoldingDays: number;
  dailyHoldingRate: DecimalInput;
  marketListingRef: DecimalInput;
  isPkp: boolean;
  fastSellMarginPct?: DecimalInput;
  optimalMarginPct?: DecimalInput;
  highMarginPct?: DecimalInput;
  negotiationBufferPct?: DecimalInput;
  roundingStepAmount?: DecimalInput;
  /** Parameter opsional untuk skenario ke-4 (Kredit Konvensional + Refund) */
  conventionalCredit?: Omit<
    ConventionalFinancingInput,
    'cashPrice' | 'totalHpp' | 'isPkp' | 'roundingStepAmount'
  >;
}

export interface ForwardDealPrediction {
  totalHpp: Decimal;
  holdingCost: Decimal;
  isPkp: boolean;
  ppnRate: Decimal;
  marketListingRef: Decimal;
  feasibilityStatus: MarketFeasibilityStatus;
  scenarios: PredictorScenarioResult[];
  optimalScenario: PredictorScenarioResult;
}

/**
 * Evaluasi kelayakan pasar terhadap harga pasar lokal:
 * - GREEN : hargaIklanOptimal <= marketListingRef
 * - YELLOW: hargaNetOptimal <= marketListingRef < hargaIklanOptimal
 * - RED   : hargaNetOptimal > marketListingRef
 */
export function evaluateMarketFeasibility(
  optimalNetPrice: DecimalInput,
  optimalListingPrice: DecimalInput,
  marketListingRef: DecimalInput
): MarketFeasibilityStatus {
  const net = toDecimal(optimalNetPrice);
  const listing = toDecimal(optimalListingPrice);
  const market = toDecimal(marketListingRef);

  if (listing.lte(market)) {
    return 'GREEN';
  }
  if (net.lte(market)) {
    return 'YELLOW';
  }
  return 'RED';
}

/**
 * Forward Deal & Profit Predictor (4 Skenario):
 * 1. Cepat Laku (default 3,5%)
 * 2. Optimal (default 5,0%)
 * 3. Margin Tinggi (default 7,5%)
 * 4. Kredit Konvensional + Refund Leasing
 */
export function predictForwardDeal(
  input: ForwardDealPredictorInput
): ForwardDealPrediction {
  const hppBreakdown = calculateTotalHpp({
    acquisitionCost: input.candidateBuyingPrice,
    reconditioningCost: input.estimatedRecondCost,
    taxDocCost: input.estimatedTaxDocCost,
    brokerCommissionCost: input.estimatedBrokerFee,
    stockAgeDays: input.targetHoldingDays,
    dailyHoldingRate: input.dailyHoldingRate,
  });

  const fastMarginPct = toDecimal(
    input.fastSellMarginPct ?? DEFAULT_FAST_SELL_MARGIN_PCT
  );
  const optimalMarginPct = toDecimal(
    input.optimalMarginPct ?? DEFAULT_TARGET_MARGIN_PCT
  );
  const highMarginPct = toDecimal(
    input.highMarginPct ?? DEFAULT_HIGH_MARGIN_PCT
  );
  const negotiationBufferPct = toDecimal(
    input.negotiationBufferPct ?? DEFAULT_NEGOTIATION_BUFFER_PCT
  );
  const roundingStepAmount = toDecimal(
    input.roundingStepAmount ?? DEFAULT_ROUNDING_STEP
  );
  const marketListingRef = toDecimal(input.marketListingRef);

  const buildCashScenario = (
    code: PredictorScenarioCode,
    label: string,
    marginPct: Decimal
  ): PredictorScenarioResult => {
    const pricing = calculateFourLayerPricing({
      totalHpp: hppBreakdown.totalHpp,
      isPkp: input.isPkp,
      targetMarginPct: marginPct,
      negotiationBufferPct,
      roundingStepAmount,
    });

    const effectiveMarginPct = pricing.targetNetPrice.gt(0)
      ? pricing.projectedNetProfitAtTarget.div(pricing.targetNetPrice).mul(100)
      : new Decimal(0);

    return {
      code,
      label,
      targetMarginPct: marginPct,
      netPrice: pricing.targetNetPrice,
      listingPrice: pricing.listingPrice,
      ppnAmount: pricing.ppnAtTargetNet,
      projectedNetProfit: pricing.projectedNetProfitAtTarget,
      effectiveMarginPct,
      dealerRefundGross: new Decimal(0),
    };
  };

  const fastScenario = buildCashScenario(
    'FAST_SELL',
    'Cepat Laku',
    fastMarginPct
  );
  const optimalScenario = buildCashScenario(
    'OPTIMAL',
    'Optimal',
    optimalMarginPct
  );
  const highScenario = buildCashScenario(
    'HIGH_MARGIN',
    'Margin Tinggi',
    highMarginPct
  );

  const creditParams = input.conventionalCredit ?? {
    tenorMonths: 48,
    dpPct: 20,
    annualFlatRatePct: 8.5,
    adminFee: 2500000,
    insuranceRatePct: 0,
    dealerRefundFixed: 0,
    dealerRefundPct: 0,
    maxOtrDiscountPct: 0,
    salesCommission: 0,
    agingBonus: 0,
  };

  // docs §4: skenario kredit memakai harga cash = Harga Iklan Optimal.
  const financingDetail = calculateConventionalFinancing({
    ...creditParams,
    cashPrice: optimalScenario.listingPrice,
    totalHpp: hppBreakdown.totalHpp,
    isPkp: input.isPkp,
    roundingStepAmount,
  });

  const creditScenario: PredictorScenarioResult = {
    code: 'CONVENTIONAL_CREDIT',
    label: 'Kredit Konvensional + Refund',
    targetMarginPct: optimalMarginPct,
    netPrice: financingDetail.otrPrice,
    listingPrice: optimalScenario.listingPrice,
    ppnAmount: financingDetail.ppnAmount,
    projectedNetProfit: financingDetail.netProfit,
    effectiveMarginPct: financingDetail.otrPrice.gt(0)
      ? financingDetail.netProfit.div(financingDetail.otrPrice).mul(100)
      : new Decimal(0),
    dealerRefundGross: financingDetail.dealerRefundGross,
    financingDetail,
  };

  const feasibilityStatus = evaluateMarketFeasibility(
    optimalScenario.netPrice,
    optimalScenario.listingPrice,
    marketListingRef
  );

  return {
    totalHpp: hppBreakdown.totalHpp,
    holdingCost: hppBreakdown.holdingCost,
    isPkp: input.isPkp,
    ppnRate: financingDetail.ppnRate,
    marketListingRef,
    feasibilityStatus,
    scenarios: [fastScenario, optimalScenario, highScenario, creditScenario],
    optimalScenario,
  };
}
