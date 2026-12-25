import { z } from 'zod';

export const recommendationSchema = z.object({
  query: z.string().trim().min(2, 'Query must be at least 2 characters').max(300, 'Query must be 300 characters or less'),
  limit: z.coerce.number().int().min(1).max(10).optional().default(5),
});
