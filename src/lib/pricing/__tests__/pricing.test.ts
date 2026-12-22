import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import Decimal from 'decimal.js';
import {
  PPN_RATE_NON_PKP,
  PPN_RATE_PKP,
  calculateDailyHoldingRate,
  calculateFourLayerPricing,
  calculateTotalHpp,
  ceilInstallment,
  ceilToStep,
  checkCostOverrun,
  classifyAgingPhase,
  floorToStep,
  resolvePpnRate,
} from '../engine';
import {
  calculateConventionalFinancing,
  calculateSyariahFinancing,
} from '../financing';
import {
  evaluateMarketFeasibility,
  predictForwardDeal,
} from '../predictor';
import {
  calculateReverseAppraisal,
  evaluateTradeIn,
} from '../trade-in';

describe('engine.ts — HPP, Holding Cost, PPN 1,1%, 4 Lapis Harga', () => {
  it('menghitung daily holding rate dan total HPP contoh beli Rp130.000.000 = Rp139.000.000', () => {
    const dailyRate = calculateDailyHoldingRate('30000000', 20);
    assert.equal(dailyRate.toFixed(0), '50000');

    const hpp = calculateTotalHpp({
      acquisitionCost: '130000000',
      reconditioningCost: '5000000',
      taxDocCost: '1500000',
      brokerCommissionCost: '1000000',
      stockAgeDays: 30,
      dailyHoldingRate: dailyRate,
    });

    assert.equal(hpp.holdingCost.toFixed(0), '1500000');
    assert.equal(hpp.totalHpp.toFixed(0), '139000000');
  });

  it('menerapkan tarif PPN PMK No. 11 Tahun 2025 dengan benar', () => {
    assert.equal(resolvePpnRate(false).equals(PPN_RATE_NON_PKP), true);
    assert.equal(resolvePpnRate(false).toFixed(3), '0.000');
    assert.equal(resolvePpnRate(true).equals(PPN_RATE_PKP), true);
    assert.equal(resolvePpnRate(true).toFixed(3), '0.011');
  });

  it('membulatkan harga ke kelipatan Rp500.000 dan angsuran ke Rp1.000 secara presisi', () => {
    assert.equal(ceilToStep('144041450.78').toFixed(0), '144500000');
    assert.equal(floorToStep('124999999.99').toFixed(0), '124500000');
    assert.equal(ceilInstallment('3045123.01').toFixed(0), '3046000');
  });

  it('menghitung 4 lapis harga Non-PKP untuk HPP Rp139.000.000 (ceil_s)', () => {
    const result = calculateFourLayerPricing({
      totalHpp: '139000000',
      isPkp: false,
      targetMarginPct: '5',
      negotiationBufferPct: '3.5',
      clearanceMarginPct: '1',
    });

    assert.equal(result.hardFloorPrice.toFixed(0), '139000000');
    assert.equal(result.targetNetPrice.toFixed(0), '146500000');
    assert.equal(result.listingPrice.toFixed(0), '152000000');
    assert.equal(result.clearancePrice.toFixed(0), '140500000');
    assert.equal(result.minAutonomousNegoPrice.toFixed(0), '146500000');
    assert.equal(result.ppnAtTargetNet.toFixed(0), '0');
    assert.equal(result.projectedNetProfitAtTarget.toFixed(0), '7500000');
  });

  it('menghitung 4 lapis harga PKP 1,1% untuk HPP Rp139.000.000 (ceil_s)', () => {
    const result = calculateFourLayerPricing({
      totalHpp: '139000000',
      isPkp: true,
      targetMarginPct: '5',
      negotiationBufferPct: '3.5',
      clearanceMarginPct: '1',
    });

    // 139.000.000 / (1 - 0.011) = 140.546.006,07 -> 141.000.000
    assert.equal(result.hardFloorPrice.toFixed(0), '141000000');
    // 139.000.000 / (1 - 0.05 - 0.011) = 148.029.818,96 -> 148.500.000
    assert.equal(result.targetNetPrice.toFixed(0), '148500000');
    // 148.500.000 * 1.035 = 153.697.500 -> 154.000.000
    assert.equal(result.listingPrice.toFixed(0), '154000000');
    // 139.000.000 / (1 - 0.01 - 0.011) = 141.981.613,89 -> 142.000.000
    assert.equal(result.clearancePrice.toFixed(0), '142000000');
    // PPN = 148.500.000 * 0.011 = 1.633.500; Laba = 148.500.000 - 1.633.500 - 139.000.000 = 7.866.500
    assert.equal(result.ppnAtTargetNet.toFixed(0), '1633500');
    assert.equal(result.projectedNetProfitAtTarget.toFixed(0), '7866500');
  });

  it('mendeteksi cost overrun >= 115% dan fase aging stok', () => {
    assert.equal(checkCostOverrun('10000000', '11499999').isOverrun, false);
    assert.equal(checkCostOverrun('10000000', '11500000').isOverrun, true);

    assert.equal(classifyAgingPhase(0), 'GREEN');
    assert.equal(classifyAgingPhase(30), 'GREEN');
    assert.equal(classifyAgingPhase(31), 'YELLOW');
    assert.equal(classifyAgingPhase(45), 'YELLOW');
    assert.equal(classifyAgingPhase(46), 'ORANGE');
    assert.equal(classifyAgingPhase(60), 'ORANGE');
    assert.equal(classifyAgingPhase(61), 'RED');
  });
});

describe('predictor.ts — Forward Deal Predictor (4 Skenario)', () => {
  it('menghasilkan 4 skenario lengkap untuk kandidat beli Rp130.000.000', () => {
    const prediction = predictForwardDeal({
      candidateBuyingPrice: '130000000',
      estimatedRecondCost: '5000000',
      estimatedTaxDocCost: '1500000',
      estimatedBrokerFee: '1000000',
      targetHoldingDays: 30,
      dailyHoldingRate: '50000',
      marketListingRef: '155000000',
      isPkp: false,
      conventionalCredit: {
        tenorMonths: 48,
        dpPct: '20',
        annualFlatRatePct: '8.5',
        adminFee: '2500000',
        insuranceRatePct: '2.5',
        dealerRefundFixed: '2000000',
        dealerRefundPct: '5',
        maxOtrDiscountPct: '50',
      },
    });

    assert.equal(prediction.totalHpp.toFixed(0), '139000000');
    assert.equal(prediction.scenarios.length, 4);
    assert.equal(prediction.feasibilityStatus, 'GREEN');

    const fast = prediction.scenarios[0]!;
    const optimal = prediction.scenarios[1]!;
    const high = prediction.scenarios[2]!;
    const credit = prediction.scenarios[3]!;

    assert.equal(fast.code, 'FAST_SELL');
    assert.equal(fast.netPrice.toFixed(0), '144500000');

    assert.equal(optimal.code, 'OPTIMAL');
    assert.equal(optimal.netPrice.toFixed(0), '146500000');
    assert.equal(optimal.projectedNetProfit.toFixed(0), '7500000');

    assert.equal(high.code, 'HIGH_MARGIN');
    assert.equal(high.netPrice.toFixed(0), '150500000');
    assert.equal(high.projectedNetProfit.toFixed(0), '11500000');

    assert.equal(credit.code, 'CONVENTIONAL_CREDIT');
    assert.equal(credit.dealerRefundGross.gt(0), true);
  });

  it('menghasilkan status kelayakan pasar GREEN / YELLOW / RED dengan tepat', () => {
    assert.equal(
      evaluateMarketFeasibility('146500000', '152000000', '152000000'),
      'GREEN'
    );
    assert.equal(
      evaluateMarketFeasibility('146500000', '152000000', '150000000'),
      'YELLOW'
    );
    assert.equal(
      evaluateMarketFeasibility('146500000', '152000000', '146000000'),
      'RED'
    );
  });
});

describe('predictor.ts — tabel acuan docs §4 (ceil_s per lapis)', () => {
  const table = [
    { isPkp: false, net: ['144500000', '146500000', '150500000'], listing: ['150000000', '152000000', '156000000'], profit: ['5500000', '7500000', '11500000'] },
    { isPkp: true, net: ['146000000', '148500000', '152500000'], listing: ['151500000', '154000000', '158000000'], profit: ['5394000', '7866500', '11822500'] },
  ];

  for (const row of table) {
    it(`cocok dengan tabel §4 untuk ${row.isPkp ? 'PKP 1,1%' : 'Non-PKP'}`, () => {
      const prediction = predictForwardDeal({
        candidateBuyingPrice: '130000000',
        estimatedRecondCost: '5000000',
        estimatedTaxDocCost: '1500000',
        estimatedBrokerFee: '1000000',
        targetHoldingDays: 30,
        dailyHoldingRate: '50000',
        marketListingRef: '155000000',
        isPkp: row.isPkp,
      });
      for (let i = 0; i < 3; i += 1) {
        const scenario = prediction.scenarios[i]!;
        assert.equal(scenario.netPrice.toFixed(0), row.net[i]);
        assert.equal(scenario.listingPrice.toFixed(0), row.listing[i]);
        assert.equal(scenario.projectedNetProfit.toFixed(0), row.profit[i]);
      }
      // Skenario kredit memakai harga cash = Harga Iklan Optimal.
      assert.equal(
        prediction.scenarios[3]!.financingDetail!.cashPrice.toFixed(0),
        row.listing[1]
      );
    });
  }

  it('hard floor & clearance PKP 1,1% sesuai §4', () => {
    const pkp = calculateFourLayerPricing({ totalHpp: '139000000', isPkp: true });
    assert.equal(pkp.hardFloorPrice.toFixed(0), '141000000');
    assert.equal(pkp.clearancePrice.toFixed(0), '142000000');
  });
});

describe('financing.ts — Kredit Konvensional & Syariah (input baku docs §5–§6)', () => {
  const conventionalBase = {
    cashPrice: '152000000',
    totalHpp: '139000000',
    tenorMonths: 36,
    dpPct: '25',
    annualFlatRatePct: '6.5',
    adminFee: '2500000',
    insuranceRatePct: '2.5',
    dealerRefundFixed: '1000000',
    dealerRefundPct: '5',
    maxOtrDiscountPct: '50',
    salesCommission: '1000000',
    agingBonus: '0',
  };

  it('Kredit Konvensional Non-PKP sesuai tabel §5', () => {
    const r = calculateConventionalFinancing({ ...conventionalBase, isPkp: false });
    assert.equal(r.otrPriceRaw.toFixed(2), '148711656.44');
    assert.equal(r.otrPrice.toFixed(0), '149000000');
    assert.equal(r.dpAmount.toFixed(0), '37250000');
    assert.equal(r.principalLoan.toFixed(0), '111750000');
    assert.equal(r.dealerRefundGross.toFixed(0), '6587500');
    assert.equal(r.totalInterest.toFixed(0), '21791250');
    assert.equal(r.monthlyInstallment.toFixed(0), '3710000');
    assert.equal(r.insurancePremium.toFixed(0), '3725000');
    assert.equal(r.tdpAddm.toFixed(0), '47185000');
    assert.equal(r.netProfit.toFixed(0), '15587500');
    assert.equal(r.profitWithoutRefund.toFixed(0), '9000000');
    assert.equal(r.minProfitWithoutRefund.toFixed(0), '1490000');
    assert.equal(r.passesNoRefundGuardrail, true);
    assert.equal(r.isAboveHardFloor, true);
  });

  it('Kredit Konvensional PKP 1,1% sesuai tabel §5', () => {
    const r = calculateConventionalFinancing({ ...conventionalBase, isPkp: true });
    assert.equal(r.ppnAmount.toFixed(0), '1639000');
    assert.equal(r.netProfit.toFixed(0), '13948500');
    assert.equal(r.profitWithoutRefund.toFixed(0), '7361000');
    assert.equal(r.passesNoRefundGuardrail, true);
  });

  it('guardrail GAGAL bila laba tanpa refund < 1% OTR walau OTR di atas hard floor', () => {
    // OTR 140jt >= hard floor 139jt, tapi laba tanpa refund = 140 - 139 - 1 (komisi) = 0.
    const r = calculateConventionalFinancing({
      ...conventionalBase,
      cashPrice: '140000000',
      maxOtrDiscountPct: '0',
      isPkp: false,
    });
    assert.equal(r.otrPrice.toFixed(0), '140000000');
    assert.equal(r.isAboveHardFloor, true);
    assert.equal(r.profitWithoutRefund.toFixed(0), '0');
    assert.equal(r.passesNoRefundGuardrail, false);
  });

  it('Kredit Syariah sesuai tabel §6 dan anti-double pricing', () => {
    const base = {
      cashPrice: '152000000',
      totalHpp: '139000000',
      tenorMonths: 36,
      dpPct: '30',
      annualEquivalentMarginPct: '7',
      adminFee: '2500000',
      takafulRatePct: '2.5',
      salesCommission: '1000000',
    };
    const r = calculateSyariahFinancing({ ...base, isPkp: false });
    assert.equal(r.dealPrice.equals(r.cashPrice), true);
    assert.equal(r.dealerRefundGross.toFixed(0), '0');
    assert.equal(r.otrDiscountRatio.toFixed(0), '0');
    assert.equal(r.dpAmount.toFixed(0), '45600000');
    assert.equal(r.financingPrincipal.toFixed(0), '106400000');
    assert.equal(r.lockedMarginAmount.toFixed(0), '22344000');
    assert.equal(r.akadPrice.toFixed(0), '174344000');
    assert.equal(r.monthlyInstallment.toFixed(0), '3577000');
    assert.equal(r.takafulPremium.toFixed(0), '3800000');
    assert.equal(r.tdpSyariah.toFixed(0), '51900000');
    assert.equal(r.netProfit.toFixed(0), '12000000');

    const pkp = calculateSyariahFinancing({ ...base, isPkp: true });
    assert.equal(pkp.netProfit.toFixed(0), '10328000');
  });
});

describe('trade-in.ts — Reverse Appraisal & Over-Allowance', () => {
  it('menghitung max buying price Unit B dengan floor_s dan mendeteksi over-allowance', () => {
    const appraisal = calculateReverseAppraisal({
      marketNetRefPrice: '100000000',
      targetMarginPct: '5',
      isPkp: true,
      estimatedRecondCost: '4000000',
      estimatedTaxDocCost: '1500000',
      estimatedHoldingCost: '1500000',
      riskReserveCost: '1000000',
    });

    // 100jt - 5jt - 1,1jt - 4jt - 1,5jt - 1,5jt - 1jt = 85.900.000 -> floor_500k = 85.500.000
    assert.equal(appraisal.maxBuyingPrice.toFixed(0), '85500000');

    const tradeIn = evaluateTradeIn({
      dealPriceA: '150000000',
      totalHppA: '139000000',
      isPkp: true,
      paymentMethodA: 'SYARIAH',
      dealerRefundGrossA: '9999999', // wajib dipaksa 0 karena SYARIAH
      salesCommissionA: '1000000',
      agingBonusA: '0',
      actualBuyingPriceB: '88000000',
      unitBAppraisal: {
        marketNetRefPrice: '100000000',
        targetMarginPct: '5',
        isPkp: true,
        estimatedRecondCost: '4000000',
        estimatedTaxDocCost: '1500000',
        estimatedHoldingCost: '1500000',
        riskReserveCost: '1000000',
      },
    });

    // PPN Unit A tetap dari full deal_price Unit A: 150jt * 1,1% = 1.650.000
    assert.equal(tradeIn.ppnAmountA.toFixed(0), '1650000');
    // Profit A (refund dipaksa 0): 150jt - 1.650.000 - 139jt - 1jt = 8.350.000
    assert.equal(tradeIn.profitA.toFixed(0), '8350000');
    // Over-allowance B = 88jt - 85.5jt = 2.500.000
    assert.equal(tradeIn.overAllowanceAmount.toFixed(0), '2500000');
    assert.equal(tradeIn.requiresOwnerApproval, true);
    assert.equal(tradeIn.errorCode, 'TRADE_IN_OVERALLOWANCE');
    // Effective profit = 8.350.000 - 2.500.000 = 5.850.000
    assert.equal(tradeIn.effectiveNetProfit.toFixed(0), '5850000');
  });
});
