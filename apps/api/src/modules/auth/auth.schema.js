import { z } from 'zod';

export const registerSchema = z.object({
  name: z.string().trim().min(2, 'Nama minimal 2 karakter').max(80),
  role: z.enum(['buyer', 'merchant']),
  businessName: z.string().trim().min(2).max(100).optional(),
  city: z.string().trim().min(2).max(60).optional(),
  category: z.string().trim().min(2).max(40).optional(),
}).strict().superRefine((data, ctx) => {
  if (data.role === 'merchant') {
    if (!data.businessName) {
      ctx.addIssue({ code: 'custom', path: ['businessName'], message: 'Nama usaha wajib diisi' });
    }
    if (!data.city) {
      ctx.addIssue({ code: 'custom', path: ['city'], message: 'Kota wajib diisi' });
    }
  }
});
