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

export const bookVehicleSchema = z.object({
  vehicle_id: z.string().uuid('vehicle_id tidak valid.'),
  customer_name: z.string().trim().min(2, 'Nama pelanggan minimal 2 karakter.').max(120),
  customer_phone: z.string().trim().max(30).optional().nullable(),
  payment_method: z.enum(['CASH', 'CONVENTIONAL', 'SYARIAH']),
  deal_price: positiveAmountSchema,
  booking_fee: amountSchema.default('0'),
  negotiation_id: z.string().uuid('negotiation_id tidak valid.').optional().nullable(),
  sales_user_id: z.string().uuid('sales_user_id tidak valid.').optional().nullable(),
});

export const settleTransactionSchema = z.object({
  dealer_refund_gross: amountSchema.default('0'),
  sales_commission: amountSchema.default('0'),
  aging_bonus: amountSchema.default('0'),
  financing_scheme_id: z.string().uuid().optional().nullable(),
});

export const cancelTransactionSchema = z.object({
  cancel_reason: z.string().trim().min(3, 'Alasan pembatalan minimal 3 karakter.').max(400),
  forfeit_booking_fee: z.boolean().default(true),
});

export const listTransactionsQuerySchema = z.object({
  status: z.enum(['BOOKED', 'SOLD', 'CANCELLED']).optional(),
});

export const transactionIdSchema = z.string().uuid('ID transaksi tidak valid.');
