import { z } from 'zod';

export const registerSchema = z.object({
  name: z.string().min(2, 'Nama minimal 2 karakter').max(80),
  email: z.string().email('Email tidak valid'),
  password: z.string().min(6, 'Password minimal 6 karakter'),
  role: z.enum(['buyer', 'merchant'], {
    errorMap: () => ({ message: 'Role harus buyer atau merchant' }),
  }),
  // Merchant only
  businessName: z.string().min(2).max(100).optional(),
  city: z.string().min(2).max(60).optional(),
  category: z.string().min(2).max(40).optional(),
}).superRefine((data, ctx) => {
  if (data.role === 'merchant') {
    if (!data.businessName) {
      ctx.addIssue({ code: 'custom', path: ['businessName'], message: 'Nama usaha wajib diisi' });
    }
    if (!data.city) {
      ctx.addIssue({ code: 'custom', path: ['city'], message: 'Kota wajib diisi' });
    }
  }
});

export const loginSchema = z.object({
  email: z.string().email('Email tidak valid'),
  password: z.string().min(1, 'Password wajib diisi'),
});
