import { z } from 'zod';

export const paymentProfileSchema = z.object({
  bankName: z.string().trim().min(2).max(80),
  accountName: z.string().trim().min(2).max(100),
  accountNumber: z.string().trim().min(4).max(40),
  whatsappNumber: z.string().trim().regex(/^(?:\+?[1-9]\d{7,14}|0[1-9]\d{7,12})$/, 'Gunakan nomor WhatsApp yang valid, misalnya 081234567890'),
}).strict();
