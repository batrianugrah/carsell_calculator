import Decimal from 'decimal.js';
import {
  type DecimalInput,
  DEFAULT_INSTALLMENT_STEP,
  DEFAULT_ROUNDING_STEP,
  ceilInstallment,
  ceilToStep,
  resolvePpnRate,
  toDecimal,
} from './engine';

/** Guardrail Kredit Konvensional: laba tanpa refund minimal 1% dari P_OTR. */
export const NO_REFUND_GUARDRAIL_RATE = new Decimal('0.01');

/** PPN, premi, dan takaful dibulatkan ke Rupiah penuh (ROUND_HALF_UP). */
function roundRupiah(value: Decimal): Decimal {
  return value.toDecimalPlaces(0, Decimal.ROUND_HALF_UP);
}

export interface ConventionalFinancingInput {
  /** Harga jual pokok/cash yang ingin dijaga (P_cash) */
  cashPrice: DecimalInput;
  /** Total HPP unit */
  totalHpp: DecimalInput;
  isPkp: boolean;
  /** Tenor dalam bulan (mis. 48) */
  tenorMonths: number;
  /** Persentase DP (mis. 20 untuk 20%) */
  dpPct: DecimalInput;
  /** Suku bunga flat per tahun dalam persen (mis. 8.5 untuk 8,5%) */
  annualFlatRatePct: DecimalInput;
  /** Biaya admin leasing (Rp) */
  adminFee?: DecimalInput;
  /** Tarif premi asuransi dalam persen dari P_OTR (mis. 2.5 untuk 2,5%) */
  insuranceRatePct?: DecimalInput;
  /** Refund tetap dari leasing (R_fix) */
  dealerRefundFixed?: DecimalInput;
  /** Refund persentase dari Pokok Hutang (R_pct, mis. 5 untuk 5%) */
  dealerRefundPct?: DecimalInput;
  /** Persentase refund yang dikonversi menjadi diskon OTR (alpha, mis. 50 untuk 50%) */
  maxOtrDiscountPct?: DecimalInput;
  /** Komisi sales (Rp) */
  salesCommission?: DecimalInput;
  /** Bonus aging (Rp) */
  agingBonus?: DecimalInput;
  /** Kelipatan pembulatan harga OTR (default Rp500.000) */
  roundingStepAmount?: DecimalInput;
  /** Kelipatan pembulatan angsuran (default Rp1.000) */
  installmentRoundingStep?: DecimalInput;
}

export interface ConventionalFinancingResult {
  schemeType: 'CONVENTIONAL';
  cashPrice: Decimal;
  otrPriceRaw: Decimal;
  otrPrice: Decimal;
  dpAmount: Decimal;
  principalLoan: Decimal;
  totalInterest: Decimal;
  monthlyInstallment: Decimal;
  insurancePremium: Decimal;
  tdpAddm: Decimal;
  ppnRate: Decimal;
  ppnAmount: Decimal;
  dealerRefundGross: Decimal;
  salesCommission: Decimal;
  agingBonus: Decimal;
  netProfit: Decimal;
  /** Guardrail: laba bersih tanpa memperhitungkan dealer refund */
  profitWithoutRefund: Decimal;
  /** Laba tanpa refund sebagai persentase dari P_OTR */
  profitWithoutRefundPct: Decimal;
  /** Batas minimum laba tanpa refund = 1% x P_OTR */
  minProfitWithoutRefund: Decimal;
  hardFloorPrice: Decimal;
  /** true jika laba tanpa refund >= 1% x P_OTR (docs §5) */
  passesNoRefundGuardrail: boolean;
  /** true jika P_OTR >= hard floor (batas mutlak, termasuk untuk OWNER) */
  isAboveHardFloor: boolean;
}

/**
 * Kredit Konvensional (Closed-Form Anti-Loop):
 *
 * P_OTR* = (P_cash - alpha * R_fix) / (1 + alpha * R_pct * (1 - d))
 * P_OTR  = ceil_s(P_OTR*)
 */
export function calculateConventionalFinancing(
  input: ConventionalFinancingInput
): ConventionalFinancingResult {
  if (input.tenorMonths <= 0) {
    throw new Error('Tenor kredit harus lebih besar dari 0 bulan.');
  }

  const cashPrice = toDecimal(input.cashPrice);
  const totalHpp = toDecimal(input.totalHpp);
  const ppnRate = resolvePpnRate(input.isPkp);
  const d = toDecimal(input.dpPct).div(100);
  const rFlat = toDecimal(input.annualFlatRatePct).div(100);
  const adminFee = toDecimal(input.adminFee ?? 0);
  const insuranceRate = toDecimal(input.insuranceRatePct ?? 0).div(100);
  const rFix = toDecimal(input.dealerRefundFixed ?? 0);
  const rPct = toDecimal(input.dealerRefundPct ?? 0).div(100);
  const alpha = toDecimal(input.maxOtrDiscountPct ?? 0).div(100);
  const salesCommission = toDecimal(input.salesCommission ?? 0);
  const agingBonus = toDecimal(input.agingBonus ?? 0);
  const roundingStep = toDecimal(
    input.roundingStepAmount ?? DEFAULT_ROUNDING_STEP
  );
  const installmentStep = toDecimal(
    input.installmentRoundingStep ?? DEFAULT_INSTALLMENT_STEP
  );

  if (d.lt(0) || d.gte(1)) {
    throw new Error('Persentase DP harus berada di antara 0% dan <100%.');
  }
  if (alpha.lt(0) || alpha.gt(1)) {
    throw new Error('Konversi diskon OTR (alpha) harus di antara 0% dan 100%.');
  }

  const numerator = cashPrice.minus(alpha.mul(rFix));
  const denominator = new Decimal(1).plus(
    alpha.mul(rPct).mul(new Decimal(1).minus(d))
  );
  const otrPriceRaw = numerator.div(denominator);
  const otrPrice = ceilToStep(otrPriceRaw, roundingStep);

  const dpAmount = otrPrice.mul(d);
  const principalLoan = otrPrice.minus(dpAmount);
  const dealerRefundGross = rFix.plus(rPct.mul(principalLoan));

  const tenorYears = new Decimal(input.tenorMonths).div(12);
  const totalInterest = principalLoan.mul(rFlat).mul(tenorYears);
  const monthlyInstallment = ceilInstallment(
    principalLoan.plus(totalInterest).div(input.tenorMonths),
    installmentStep
  );

  const insurancePremium = roundRupiah(otrPrice.mul(insuranceRate));
  const tdpAddm = dpAmount.plus(monthlyInstallment).plus(adminFee).plus(insurancePremium);
  const ppnAmount = roundRupiah(otrPrice.mul(ppnRate));

  const netProfit = otrPrice
    .minus(ppnAmount)
    .minus(totalHpp)
    .plus(dealerRefundGross)
    .minus(salesCommission)
    .minus(agingBonus);

  const profitWithoutRefund = netProfit.minus(dealerRefundGross);
  const profitWithoutRefundPct = otrPrice.gt(0)
    ? profitWithoutRefund.div(otrPrice).mul(100)
    : new Decimal(0);

  const hardFloorPrice = ceilToStep(
    totalHpp.div(new Decimal(1).minus(ppnRate)),
    roundingStep
  );
  // Guardrail (docs §5): laba tanpa refund >= 1% x P_OTR. Hard floor adalah batas
  // terpisah yang tidak boleh dilanggar siapa pun, bukan jalan pintas untuk lolos.
  const minProfitWithoutRefund = otrPrice.mul(NO_REFUND_GUARDRAIL_RATE);
  const passesNoRefundGuardrail = profitWithoutRefund.gte(minProfitWithoutRefund);
  const isAboveHardFloor = otrPrice.gte(hardFloorPrice);

  return {
    schemeType: 'CONVENTIONAL',
    cashPrice,
    otrPriceRaw,
    otrPrice,
    dpAmount,
    principalLoan,
    totalInterest,
    monthlyInstallment,
    insurancePremium,
    tdpAddm,
    ppnRate,
    ppnAmount,
    dealerRefundGross,
    salesCommission,
    agingBonus,
    netProfit,
    profitWithoutRefund,
    profitWithoutRefundPct,
    minProfitWithoutRefund,
    hardFloorPrice,
    passesNoRefundGuardrail,
    isAboveHardFloor,
  };
}

export interface SyariahFinancingInput {
  /** Harga pokok wajib sama dengan harga cash (anti-double pricing) */
  cashPrice: DecimalInput;
  totalHpp: DecimalInput;
  isPkp: boolean;
  /** Tenor dalam bulan */
  tenorMonths: number;
  /** Persentase DP Syariah (mis. 25 untuk 25%) */
  dpPct: DecimalInput;
  /** Margin ekuivalen per tahun dalam persen (dikonversi ke Rupiah pasti di awal akad) */
  annualEquivalentMarginPct: DecimalInput;
  /** Biaya administrasi */
  adminFee?: DecimalInput;
  /** Tarif takaful dalam persen dari P_pokok (mis. 2.5 untuk 2,5%) */
  takafulRatePct?: DecimalInput;
  /** Komisi sales (Rp) */
  salesCommission?: DecimalInput;
  /** Bonus aging (Rp) */
  agingBonus?: DecimalInput;
  /** Kelipatan pembulatan angsuran (default Rp1.000) */
  installmentRoundingStep?: DecimalInput;
}

export interface SyariahFinancingResult {
  schemeType: 'SYARIAH';
  /** Wajib sama persis dengan cashPrice (anti-double pricing) */
  dealPrice: Decimal;
  cashPrice: Decimal;
  /** Wajib 0 untuk Syariah Murabahah */
  dealerRefundGross: Decimal;
  /** Wajib 0 untuk Syariah Murabahah */
  otrDiscountRatio: Decimal;
  dpAmount: Decimal;
  financingPrincipal: Decimal;
  /** Margin Murabahah dalam nominal Rupiah pasti yang dikunci di awal akad */
  lockedMarginAmount: Decimal;
  /** P_akad = P_pokok + M_total */
  akadPrice: Decimal;
  monthlyInstallment: Decimal;
  takafulPremium: Decimal;
  tdpSyariah: Decimal;
  ppnRate: Decimal;
  ppnAmount: Decimal;
  salesCommission: Decimal;
  agingBonus: Decimal;
  netProfit: Decimal;
}

/**
 * Kredit Syariah (Murabahah) Anti-Double Pricing:
 * - deal_price = cashPrice
 * - dealer_refund = 0
 * - alpha = 0
 * - Margin dikunci dalam nominal Rupiah pasti di awal akad
 */
export function calculateSyariahFinancing(
  input: SyariahFinancingInput
): SyariahFinancingResult {
  if (input.tenorMonths <= 0) {
    throw new Error('Tenor pembiayaan syariah harus lebih besar dari 0 bulan.');
  }

  const cashPrice = toDecimal(input.cashPrice);
  const totalHpp = toDecimal(input.totalHpp);
  const ppnRate = resolvePpnRate(input.isPkp);
  const dSyariah = toDecimal(input.dpPct).div(100);
  const mEq = toDecimal(input.annualEquivalentMarginPct).div(100);
  const adminFee = toDecimal(input.adminFee ?? 0);
  const takafulRate = toDecimal(input.takafulRatePct ?? 0).div(100);
  const salesCommission = toDecimal(input.salesCommission ?? 0);
  const agingBonus = toDecimal(input.agingBonus ?? 0);
  const installmentStep = toDecimal(
    input.installmentRoundingStep ?? DEFAULT_INSTALLMENT_STEP
  );

  if (dSyariah.lt(0) || dSyariah.gte(1)) {
    throw new Error('Persentase DP syariah harus berada di antara 0% dan <100%.');
  }

  const dpAmount = cashPrice.mul(dSyariah);
  const financingPrincipal = cashPrice.minus(dpAmount);
  const tenorYears = new Decimal(input.tenorMonths).div(12);
  const lockedMarginAmount = financingPrincipal.mul(mEq).mul(tenorYears);
  const akadPrice = cashPrice.plus(lockedMarginAmount);

  const monthlyInstallment = ceilInstallment(
    financingPrincipal.plus(lockedMarginAmount).div(input.tenorMonths),
    installmentStep
  );
  const takafulPremium = roundRupiah(cashPrice.mul(takafulRate));
  const tdpSyariah = dpAmount.plus(adminFee).plus(takafulPremium);
  const ppnAmount = roundRupiah(cashPrice.mul(ppnRate));

  const netProfit = cashPrice
    .minus(ppnAmount)
    .minus(totalHpp)
    .minus(salesCommission)
    .minus(agingBonus);

  return {
    schemeType: 'SYARIAH',
    dealPrice: cashPrice,
    cashPrice,
    dealerRefundGross: new Decimal(0),
    otrDiscountRatio: new Decimal(0),
    dpAmount,
    financingPrincipal,
    lockedMarginAmount,
    akadPrice,
    monthlyInstallment,
    takafulPremium,
    tdpSyariah,
    ppnRate,
    ppnAmount,
    salesCommission,
    agingBonus,
    netProfit,
  };
}
