import { z } from 'zod';

export const createCollaborationSchema = z.object({
  title: z.string().trim().min(3, 'Judul minimal 3 karakter').max(120),
  description: z.string().trim().min(5, 'Deskripsi minimal 5 karakter').max(600),
  type: z.enum(['bundle', 'supply', 'event', 'procurement']),
  partnerIds: z.array(z.string().trim().min(1)).max(10).optional().default([]),
  targetNote: z.string().trim().max(200).optional().default(''),
});

export const updateCollaborationStatusSchema = z.object({
  status: z.enum(['proposed', 'active', 'completed', 'cancelled']),
});

export const listCollaborationQuerySchema = z.object({
  scope: z.enum(['all', 'mine']).optional().default('all'),
  type: z.enum(['bundle', 'supply', 'event', 'procurement']).optional(),
  status: z.enum(['proposed', 'active', 'completed', 'cancelled']).optional(),
});
