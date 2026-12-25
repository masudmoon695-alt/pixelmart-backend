import { z } from 'zod';

export const createSellerApplicationSchema = z.object({
  storeName: z.string().trim().min(2).max(80),
  storeDescription: z.string().trim().min(10).max(1000),
  contact: z.string().trim().min(5).max(100),
  portfolioUrl: z.string().trim().url('Portfolio URL must be a valid URL').max(500),
});

export const reviewSellerApplicationSchema = z.object({
  status: z.enum(['approved', 'rejected']),
  rejectionReason: z.string().trim().max(500).optional(),
}).superRefine((val, ctx) => {
  if (val.status === 'rejected' && !val.rejectionReason) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['rejectionReason'],
      message: 'Rejection reason is required when rejecting an application',
    });
  }
});
