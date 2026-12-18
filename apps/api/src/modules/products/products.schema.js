import { z } from 'zod';

const SAMPLE_IMAGE_PATH_RE = /^\/?assets\/samples\/[a-z0-9_-]+\.(svg|png|jpe?g|webp)$/i;

export function isValidProductImageUrl(value) {
  if (value === '') return true;
  if (SAMPLE_IMAGE_PATH_RE.test(value)) return true;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

const imageUrlSchema = z
  .string()
  .trim()
  .max(500, 'URL gambar terlalu panjang')
  .refine(isValidProductImageUrl, {
    message: 'URL gambar harus http/https atau path gambar contoh yang valid',
  });

export const createProductSchema = z.object({
  name: z.string().min(2).max(120),
  description: z.string().max(1000).optional().default(''),
  price: z.number().int().positive('Harga harus bilangan Rupiah positif'),
  stock: z.number().int().min(0).default(0),
  minStockAlert: z.number().int().min(0).optional().default(5),
  category: z.string().min(2).max(40).optional().default('Umum'),
  imageUrl: imageUrlSchema.optional().default(''),
  unit: z.string().max(20).optional().default('pcs'),
  hpp: z.number().min(0).optional().default(0),
});

export const updateProductSchema = createProductSchema.partial();

export const listQuerySchema = z.object({
  merchantId: z.string().trim().optional(),
  category: z.string().trim().optional(),
  q: z.string().trim().optional(),
  limit: z.coerce.number().int().min(1).max(100).optional().default(50),
  offset: z.coerce.number().int().min(0).max(100000).optional().default(0),
});
