import { z } from 'zod';

const numericStringSchema = z
  .union([z.string(), z.number()])
  .transform((val) => String(val).trim())
  .refine((val) => /^-?\d+(\.\d+)?$/.test(val), {
    message: 'Harus berupa angka yang valid.',
  });

const nonNegativeAmountSchema = numericStringSchema.refine(
  (val) => !val.startsWith('-'),
  { message: 'Nominal tidak boleh bernilai negatif.' }
);

export const calculatePricingSchema = z.object({
  target_margin_pct: nonNegativeAmountSchema.optional(),
  negotiation_buffer_pct: nonNegativeAmountSchema.optional(),
  clearance_margin_pct: nonNegativeAmountSchema.optional(),
  is_pkp: z.boolean().optional(),
  force_override: z.boolean().default(false),
  override_reason: z.string().trim().max(300).optional().nullable(),
});

export const simulatePaymentSchema = z.object({
  deal_price: nonNegativeAmountSchema.optional(),
  tenor_months: z.coerce.number().int().min(6).max(84).default(48),
  conventional_dp_pct: nonNegativeAmountSchema.default('20'),
  conventional_flat_rate_pct: nonNegativeAmountSchema.default('8.5'),
  conventional_admin_fee: nonNegativeAmountSchema.default('2500000'),
  conventional_insurance_fee: nonNegativeAmountSchema.default('4000000'),
  conventional_dealer_refund_fixed: nonNegativeAmountSchema.default('2000000'),
  conventional_dealer_refund_pct: nonNegativeAmountSchema.default('5'),
  conventional_max_otr_discount_pct: nonNegativeAmountSchema.default('50'),
  syariah_dp_pct: nonNegativeAmountSchema.default('25'),
  syariah_equiv_margin_pct: nonNegativeAmountSchema.default('7.5'),
  syariah_admin_fee: nonNegativeAmountSchema.default('1500000'),
  syariah_takaful_fee: nonNegativeAmountSchema.default('3000000'),
  sales_commission: nonNegativeAmountSchema.default('1000000'),
  aging_bonus: nonNegativeAmountSchema.default('0'),
});

export type CalculatePricingInput = z.infer<typeof calculatePricingSchema>;
export type SimulatePaymentInput = z.infer<typeof simulatePaymentSchema>;
