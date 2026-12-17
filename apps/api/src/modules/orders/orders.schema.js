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
  paymentMethod: z.enum(['cash', 'qris', 'transfer', 'debt']).optional(),
  channel: z.enum(['marketplace', 'pos']).optional().default('marketplace'),
});

export const createPosOrderSchema = z.object({
  items: z
    .array(
      z.object({
        productId: z.string().min(1).max(128),
        quantity: z.number().int().positive().max(100_000),
      }).strict()
    )
    .min(1, 'Minimal 1 item')
    .max(50, 'Maksimal 50 jenis produk per transaksi'),
  paymentMethod: z.enum(['tunai', 'qris']),
  customerName: z.string().trim().min(1).max(80).optional().default('Walk-in'),
  customerPhone: z.string().trim().max(20).optional().default(''),
  note: z.string().trim().max(300).optional().default(''),
}).strict();

export const settleDebtSchema = z.object({
  settlementMethod: z.enum(['cash', 'qris', 'transfer']).optional().default('cash'),
  note: z.string().trim().max(200).optional().default(''),
});

export const updateStatusSchema = z.object({
  status: z.enum(['pending', 'confirmed', 'processing', 'shipped', 'completed', 'cancelled']),
  reason: z.string().trim().max(200).optional().default(''),
});
