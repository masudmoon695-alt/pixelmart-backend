import { z } from 'zod';

const emptyToUndefined = (v) => (v === '' ? undefined : v);

export const updateMeSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  image: z.string().trim().url('Image must be a valid URL').optional(),
  phone: z.preprocess(emptyToUndefined, z.string().trim().max(30).optional()),
  bio: z.preprocess(emptyToUndefined, z.string().trim().max(500).optional()),
}).refine((v) => Object.keys(v).length > 0, {
  message: 'At least one field must be provided',
});

export const updateUserRoleSchema = z.object({
  role: z.enum(['buyer', 'seller', 'admin']),
});

export const updateUserStatusSchema = z.object({
  status: z.enum(['active', 'blocked']),
});

export const listUsersQuerySchema = z.object({
  page: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().positive().max(48).optional(),
  role: z.enum(['buyer', 'seller', 'admin']).optional(),
  status: z.enum(['active', 'blocked']).optional(),
  search: z.string().trim().max(100).optional(),
});
