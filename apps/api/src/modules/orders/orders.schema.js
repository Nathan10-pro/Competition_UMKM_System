import { z } from 'zod';

export const createOrderSchema = z.object({
  items: z
    .array(
      z.object({
        productId: z.string().min(1),
        quantity: z.number().int().positive(),
      })
    )
    .min(1, 'Minimal 1 item'),
  note: z.string().max(300).optional().default(''),
  customerName: z.string().trim().min(2).max(80).optional(),
  customerPhone: z.string().trim().max(20).optional(),
  paymentMethod: z.enum(['cash', 'qris', 'transfer', 'debt']).optional().default('cash'),
  channel: z.enum(['marketplace', 'pos']).optional().default('marketplace'),
});

export const settleDebtSchema = z.object({
  settlementMethod: z.enum(['cash', 'qris', 'transfer']).optional().default('cash'),
  note: z.string().trim().max(200).optional().default(''),
});

export const updateStatusSchema = z.object({
  status: z.enum(['pending', 'confirmed', 'processing', 'shipped', 'completed', 'cancelled']),
  reason: z.string().trim().max(200).optional().default(''),
});
