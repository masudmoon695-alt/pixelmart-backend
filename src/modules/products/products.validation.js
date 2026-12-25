import { z } from 'zod';

const emptyToUndefined = (v) => (v === '' ? undefined : v);

const fileTypeEnum = z.preprocess(
  (v) => (typeof v === 'string' ? v.toLowerCase() : v),
  z.enum(['zip', 'pdf']),
);
const statusEnum = z.enum(['pending', 'approved', 'rejected', 'archived']);
const sortEnum = z.enum(['price_asc', 'price_desc', 'newest', 'popular', 'oldest', 'rating', 'best_selling']);

export const listProductsQuerySchema = z.object({
  page: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().positive().max(48).optional(),
  search: z.string().trim().max(100).optional(),
  category: z.string().trim().max(100).optional(), // slug or id
  minPrice: z.coerce.number().int().min(0).optional(),
  maxPrice: z.coerce.number().int().min(0).optional(),
  rating: z.coerce.number().min(0).max(5).optional(),
  fileType: fileTypeEnum.optional(),
  sort: sortEnum.optional(),
});

const productBaseSchema = {
  name: z.string().trim().min(3).max(120),
  categoryId: z.string().trim().min(1),
  shortDescription: z.string().trim().min(10).max(200),
  description: z.string().trim().min(20).max(5000),
  thumbnail: z.string().trim().url('Thumbnail must be a valid URL'),
  previewImages: z.array(z.string().trim().url('Preview image must be a valid URL')).max(8).optional().default([]),
  file: z.object({
    publicId: z.string().trim().min(1),
    originalName: z.string().trim().min(1).max(255),
  }),
  fileType: fileTypeEnum,
  fileSize: z.number().int().positive().max(10 * 1024 * 1024, 'File size must be 10 MB or less'),
  price: z.number().int().positive(),
  discountPrice: z.preprocess(
    (v) => (v === null || v === '' || v === undefined ? undefined : v),
    z.number().int().positive().optional(),
  ),
  tags: z.array(z.string().trim().min(1).max(30)).max(15).optional().default([]),
};

export const createProductSchema = z.object(productBaseSchema).superRefine((val, ctx) => {
  if (val.discountPrice !== undefined && val.discountPrice >= val.price) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['discountPrice'],
      message: 'Discount price must be lower than price',
    });
  }
});

export const updateProductSchema = z.object({
  name: z.string().trim().min(3).max(120).optional(),
  categoryId: z.string().trim().min(1).optional(),
  shortDescription: z.string().trim().min(10).max(200).optional(),
  description: z.string().trim().min(20).max(5000).optional(),
  thumbnail: z.string().trim().url('Thumbnail must be a valid URL').optional(),
  previewImages: z.array(z.string().trim().url('Preview image must be a valid URL')).max(8).optional(),
  file: z.object({
    publicId: z.string().trim().min(1),
    originalName: z.string().trim().min(1).max(255),
  }).optional(),
  fileType: fileTypeEnum.optional(),
  fileSize: z.number().int().positive().max(10 * 1024 * 1024, 'File size must be 10 MB or less').optional(),
  price: z.number().int().positive().optional(),
  discountPrice: z.preprocess(
    (v) => (v === null || v === '' ? null : v === undefined ? undefined : v),
    z.number().int().positive().nullable().optional(),
  ),
  tags: z.array(z.string().trim().min(1).max(30)).max(15).optional(),
}).refine((v) => Object.keys(v).length > 0, {
  message: 'At least one field must be provided for update',
});

export const adminProductStatusSchema = z.object({
  status: z.enum(['approved', 'rejected', 'archived']),
  rejectionReason: z.string().trim().max(500).optional(),
}).superRefine((val, ctx) => {
  if (val.status === 'rejected' && !val.rejectionReason) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['rejectionReason'],
      message: 'Rejection reason is required when rejecting a product',
    });
  }
});

export const uploadSignatureSchema = z.object({
  fileName: z.string().trim().min(1).max(255),
  fileType: fileTypeEnum,
  fileSize: z.number().int().positive().max(10 * 1024 * 1024, 'File size must be 10 MB or less'),
});

export const imageUploadSignatureSchema = z.object({
  fileName: z.string().trim().min(1).max(255),
  mimeType: z.enum(['image/jpeg', 'image/png', 'image/webp']),
  fileSize: z.number().int().positive().max(10 * 1024 * 1024, 'Image size must be 10 MB or less'),
});
