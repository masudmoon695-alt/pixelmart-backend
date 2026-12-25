import { Router } from 'express';
import { verifyToken, requireRole } from '../../middlewares/verifyToken.js';
import { validate } from '../../middlewares/validate.js';
import * as controller from './sellerApplications.controller.js';
import { createSellerApplicationSchema, reviewSellerApplicationSchema } from './sellerApplications.validation.js';

const router = Router();

// Buyer (any logged-in user can apply; service enforces role/status rules)
router.post('/seller-applications', verifyToken, requireRole('buyer'), validate({ body: createSellerApplicationSchema }), controller.createApplication);
router.get('/seller-applications/me', verifyToken, controller.getMyApplication);

// Admin
router.get('/admin/seller-applications', verifyToken, requireRole('admin'), controller.listApplications);
router.patch('/admin/seller-applications/:id', verifyToken, requireRole('admin'), validate({ body: reviewSellerApplicationSchema }), controller.reviewApplication);

export default router;
