import { z } from 'zod';

export const createProductSchema = z.object({
  name: z.string().min(2).max(120),
  description: z.string().max(1000).optional().default(''),
  price: z.number().int().positive('Harga harus bilangan Rupiah positif'),
  stock: z.number().int().min(0).default(0),
  minStockAlert: z.number().int().min(0).optional().default(5),
  category: z.string().min(2).max(40).optional().default('Umum'),
  imageUrl: z.string().url().optional().or(z.literal('')).default(''),
  unit: z.string().max(20).optional().default('pcs'),
  hpp: z.number().min(0).optional().default(0),
});

export const updateProductSchema = createProductSchema.partial();

export const listQuerySchema = z.object({
  merchantId: z.string().trim().optional(),
  category: z.string().trim().optional(),
  q: z.string().trim().optional(),
  limit: z.coerce.number().int().min(1).max(100).optional().default(50),
});
