import { z } from 'zod';

export const createProductSchema = z.object({
  name: z.string().min(2).max(120),
  description: z.string().max(1000).optional().default(''),
  price: z.number().positive('Harga harus positif'),
  stock: z.number().int().min(0).default(0),
  category: z.string().min(2).max(40).optional().default('Umum'),
  imageUrl: z.string().url().optional().or(z.literal('')).default(''),
  unit: z.string().max(20).optional().default('pcs'),
  hpp: z.number().min(0).optional().default(0), // Harga Pokok Produksi
});

export const updateProductSchema = createProductSchema.partial();

export const listQuerySchema = z.object({
  merchantId: z.string().optional(),
  category: z.string().optional(),
  q: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(100).optional().default(50),
});
