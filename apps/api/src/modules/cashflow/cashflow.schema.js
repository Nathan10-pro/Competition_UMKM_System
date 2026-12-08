import { z } from 'zod';

export const createCashflowSchema = z.object({
  type: z.enum(['income', 'expense']),
  category: z.string().min(2).max(40),
  amount: z.number().positive(),
  costType: z.enum(['operating', 'cogs']).optional(),
  description: z.string().max(300).optional().default(''),
  date: z.string().datetime().optional(), // ISO
});

export const listQuerySchema = z.object({
  type: z.enum(['income', 'expense']).optional(),
  from: z.string().optional(),
  to: z.string().optional(),
});
