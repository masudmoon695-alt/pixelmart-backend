import { z } from 'zod';

export const checkoutSummarySchema = z.object({
  productIds: z.array(z.string().trim().min(1)).min(1, 'At least one product is required').max(50),
});

export const checkoutSessionSchema = z.object({
  productIds: z.array(z.string().trim().min(1)).min(1, 'At least one product is required').max(50),
});

export const checkoutCancelSchema = z.object({
  orderId: z.string().trim().min(1),
});
