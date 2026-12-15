import { z } from 'zod';

export const createCashflowSchema = z
  .object({
    type: z.enum(['income', 'expense']),
    category: z.string().min(2).max(40),
    amount: z.number().positive(),
    costType: z.enum(['operating', 'cogs']).optional(),
    expenseClass: z.enum(['operational', 'inventory']).optional(),
    description: z.string().max(300).optional().default(''),
    date: z.string().datetime().optional(), // ISO
  })
  .refine((data) => data.type === 'expense' || (data.expenseClass === undefined && data.costType === undefined), {
    message: 'Klasifikasi hanya berlaku untuk pengeluaran',
    path: ['expenseClass'],
  });

export const listQuerySchema = z.object({
  type: z.enum(['income', 'expense']).optional(),
  from: z.string().optional(),
  to: z.string().optional(),
});
