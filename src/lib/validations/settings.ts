import { z } from 'zod';

const amountSchema = z
  .union([z.string(), z.number()])
  .transform((val) => String(val).trim())
  .refine((val) => /^\d+(\.\d{1,2})?$/.test(val), {
    message: 'Nominal harus angka positif (maksimal 2 desimal).',
  });

const positiveAmountSchema = amountSchema.refine((val) => /[1-9]/.test(val), {
  message: 'Nominal harus lebih besar dari 0.',
});

/** Persen 0 ≤ x < 100, sesuai CHECK di showroom_configs. */
const pctSchema = amountSchema.refine((val) => Number.parseFloat(val) < 100, {
  message: 'Persentase harus di bawah 100.',
});

const daysSchema = z.number().int().positive().max(3650);

export const showroomConfigSchema = z
  .object({
    showroom_name: z.string().trim().min(2).max(120),
    is_pkp: z.boolean(),
    monthly_fixed_overhead: amountSchema,
    average_stock_capacity: z.number().int().positive().max(10000),
    target_margin_pct: pctSchema,
    fast_sell_margin_pct: pctSchema,
    high_margin_pct: pctSchema,
    clearance_margin_pct: pctSchema,
    negotiation_buffer_pct: pctSchema,
    cost_overrun_threshold_pct: amountSchema.refine((v) => Number.parseFloat(v) > 100, {
      message: 'Ambang cost overrun harus di atas 100%.',
    }),
    aging_warning_days: daysSchema,
    aging_critical_days: daysSchema,
    aging_liquidation_days: daysSchema,
    rounding_step_amount: positiveAmountSchema,
    installment_rounding_step: positiveAmountSchema,
  })
  .refine(
    (c) => c.aging_warning_days < c.aging_critical_days && c.aging_critical_days < c.aging_liquidation_days,
    { message: 'Urutan hari aging wajib: peringatan < kritis < likuidasi.', path: ['aging_critical_days'] }
  )
  .refine(
    (c) =>
      Number.parseFloat(c.fast_sell_margin_pct) <= Number.parseFloat(c.target_margin_pct) &&
      Number.parseFloat(c.target_margin_pct) <= Number.parseFloat(c.high_margin_pct),
    { message: 'Margin wajib berurutan: cepat laku ≤ target ≤ tinggi.', path: ['target_margin_pct'] }
  );

export const simulateMaxBuySchema = z.object({
  market_net_ref_price: positiveAmountSchema,
  target_margin_pct: pctSchema.optional(),
  estimated_recond_cost: amountSchema.default('0'),
  estimated_tax_doc_cost: amountSchema.default('0'),
  estimated_holding_cost: amountSchema.default('0'),
  risk_reserve_cost: amountSchema.default('0'),
});

export const listNegotiationsQuerySchema = z.object({
  status: z.enum(['AUTO_APPROVED', 'PENDING', 'APPROVED', 'REJECTED', 'EXPIRED']).optional(),
});
