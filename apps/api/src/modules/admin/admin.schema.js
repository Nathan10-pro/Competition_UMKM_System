import { z } from 'zod';

export const moderationReasonSchema = z.object({
  reason: z.string().trim().min(5).max(500),
}).strict();
