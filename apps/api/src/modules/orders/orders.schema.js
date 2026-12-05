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
  customerName: z.string().min(2).max(80).optional(),
  customerPhone: z.string().max(20).optional(),
});

export const updateStatusSchema = z.object({
  status: z.enum(['pending', 'confirmed', 'processing', 'shipped', 'completed', 'cancelled']),
});
