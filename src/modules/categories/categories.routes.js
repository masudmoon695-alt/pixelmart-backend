import { Router } from 'express';
import { validate } from '../../middlewares/validate.js';
import { verifyToken, requireRole } from '../../middlewares/verifyToken.js';
import * as controller from './categories.controller.js';
import { createCategorySchema, updateCategorySchema } from './categories.validation.js';

const router = Router();

// Public
router.get('/categories', controller.listPublicCategories);

// Admin
router.get('/admin/categories', verifyToken, requireRole('admin'), controller.listAdminCategories);
router.post('/admin/categories', verifyToken, requireRole('admin'), validate({ body: createCategorySchema }), controller.createCategory);
router.patch('/admin/categories/:id', verifyToken, requireRole('admin'), validate({ body: updateCategorySchema }), controller.updateCategory);

export default router;
