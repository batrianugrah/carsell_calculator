import { z } from 'zod';

const numericStringSchema = z
  .union([z.string(), z.number()])
  .transform((val) => String(val).trim())
  .refine((val) => /^-?\d+(\.\d+)?$/.test(val), {
    message: 'Harus berupa angka yang valid.',
  });

const positiveAmountSchema = numericStringSchema.refine(
  (val) => !val.startsWith('-') && val !== '0' && val !== '0.00',
  { message: 'Nominal harus lebih besar dari 0.' }
);

const nonNegativeAmountSchema = numericStringSchema.refine(
  (val) => !val.startsWith('-'),
  { message: 'Nominal tidak boleh bernilai negatif.' }
);

export const createNegotiationSchema = z.object({
  vehicle_id: z.string().uuid('vehicle_id harus berupa UUID valid.'),
  customer_name: z.string().trim().min(2).max(120),
  customer_phone: z.string().trim().max(30).optional().nullable(),
  offered_price: positiveAmountSchema,
  payment_method: z.enum(['CASH', 'CONVENTIONAL', 'SYARIAH']).default('CASH'),
});

export const negotiationDecisionSchema = z.object({
  decision: z.enum(['APPROVED', 'REJECTED']),
  decision_note: z.string().trim().max(400).optional().nullable(),
});

export const tradeInTransactionSchema = z.object({
  unit_a_vehicle_id: z.string().uuid(),
  customer_name: z.string().trim().min(2).max(120),
  customer_phone: z.string().trim().max(30).optional().nullable(),
  payment_method: z.enum(['CASH', 'CONVENTIONAL', 'SYARIAH']),
  deal_price_a: positiveAmountSchema,
  financing_scheme_id: z.string().uuid().optional().nullable(),
  dealer_refund_gross: nonNegativeAmountSchema.default('0'),
  sales_commission: nonNegativeAmountSchema.default('0'),
  aging_bonus: nonNegativeAmountSchema.default('0'),
  sales_user_id: z.string().uuid().optional().nullable(),
  unit_b: z.object({
    stock_code: z.string().trim().min(2).max(40),
    brand: z.string().trim().min(2).max(60),
    model: z.string().trim().min(1).max(80),
    variant: z.string().trim().max(80).optional().nullable(),
    year: z.coerce.number().int().min(1980).max(2100),
    transmission: z.enum(['AT', 'MT', 'CVT', 'DCT', 'AMT']).default('AT'),
    fuel_type: z.enum(['BENSIN', 'DIESEL', 'HYBRID', 'EV']).default('BENSIN'),
    mileage_km: z.coerce.number().int().min(0).default(0),
    actual_buying_price: positiveAmountSchema,
    market_net_ref_price: positiveAmountSchema,
    target_margin_pct: nonNegativeAmountSchema.default('5'),
    estimated_recond_cost: nonNegativeAmountSchema.default('0'),
    estimated_tax_doc_cost: nonNegativeAmountSchema.default('0'),
    estimated_holding_cost: nonNegativeAmountSchema.default('0'),
    risk_reserve_cost: nonNegativeAmountSchema.default('0'),
  }),
  owner_approved_overallowance: z.boolean().default(false),
  /** Wajib bila Unit A berstatus BOOKED: booking aktif yang dikonversi menjadi trade-in. */
  booking_transaction_id: z.string().uuid().optional().nullable(),
});

export type CreateNegotiationInput = z.infer<typeof createNegotiationSchema>;
export type NegotiationDecisionInput = z.infer<typeof negotiationDecisionSchema>;
export type TradeInTransactionInput = z.infer<typeof tradeInTransactionSchema>;
