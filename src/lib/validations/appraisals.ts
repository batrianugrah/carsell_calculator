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

const percentSchema = nonNegativeAmountSchema.refine(
  (val) => Number.parseFloat(val) <= 100,
  { message: 'Persentase maksimal 100.' }
);

export const conventionalCreditInputSchema = z.object({
  tenor_months: z.coerce.number().int().min(6).max(84).default(48),
  dp_pct: percentSchema.default('20'),
  annual_flat_rate_pct: percentSchema.default('8.5'),
  admin_fee: nonNegativeAmountSchema.default('2500000'),
  insurance_rate_pct: percentSchema.default('2.5'),
  dealer_refund_fixed: nonNegativeAmountSchema.default('2000000'),
  dealer_refund_pct: percentSchema.default('5'),
  max_otr_discount_pct: percentSchema.default('50'),
  sales_commission: nonNegativeAmountSchema.default('1000000'),
  aging_bonus: nonNegativeAmountSchema.default('0'),
});

export const predictProfitSchema = z.object({
  title: z.string().trim().min(2).max(160).default('Simulasi Kandidat Unit'),
  brand: z.string().trim().max(80).optional().nullable(),
  model: z.string().trim().max(80).optional().nullable(),
  year: z.coerce.number().int().min(1980).max(2100).optional().nullable(),
  candidate_buying_price: nonNegativeAmountSchema,
  estimated_recond_cost: nonNegativeAmountSchema.default('0'),
  estimated_tax_doc_cost: nonNegativeAmountSchema.default('0'),
  estimated_broker_fee: nonNegativeAmountSchema.default('0'),
  target_holding_days: z.coerce.number().int().min(0).max(365).default(30),
  daily_holding_rate: nonNegativeAmountSchema.optional(),
  market_listing_ref: nonNegativeAmountSchema,
  is_pkp: z.boolean().optional(),
  fast_sell_margin_pct: percentSchema.default('3.5'),
  optimal_margin_pct: percentSchema.default('5'),
  high_margin_pct: percentSchema.default('7.5'),
  negotiation_buffer_pct: percentSchema.default('3.5'),
  rounding_step_amount: nonNegativeAmountSchema
    .refine((val) => Number.parseFloat(val) > 0, { message: 'Kelipatan pembulatan harus > 0.' })
    .default('500000'),
  conventional_credit: conventionalCreditInputSchema.optional(),
  save_simulation: z.boolean().default(false),
});

export const convertSimulationToStockSchema = z.object({
  stock_code: z.string().trim().min(2).max(40),
  variant: z.string().trim().max(80).optional().nullable(),
  transmission: z.enum(['AT', 'MT', 'CVT', 'DCT', 'AMT']).default('AT'),
  fuel_type: z.enum(['BENSIN', 'DIESEL', 'HYBRID', 'EV']).default('BENSIN'),
  color: z.string().trim().max(40).optional().nullable(),
  mileage_km: z.coerce.number().int().min(0).default(0),
  plate_number: z.string().trim().max(20).optional().nullable(),
  notes: z.string().trim().max(500).optional().nullable(),
});

export type PredictProfitInput = z.infer<typeof predictProfitSchema>;
export type ConvertSimulationToStockInput = z.infer<
  typeof convertSimulationToStockSchema
>;
