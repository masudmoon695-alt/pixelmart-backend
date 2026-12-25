import { Router } from 'express';
import { verifyToken, requireRole } from '../../middlewares/verifyToken.js';
import { validate } from '../../middlewares/validate.js';
import * as controller from './reviews.controller.js';
import { createReviewSchema, updateReviewSchema, adminDeleteReviewSchema } from './reviews.validation.js';

const router = Router();

// Public
router.get('/products/:id/reviews', controller.getProductReviews);
router.get('/reviews/latest', controller.getLatestReviews);

// Buyer review eligibility
router.get('/products/:id/review-eligibility', verifyToken, requireRole('buyer'), controller.getReviewEligibility);

// Buyer
router.post('/reviews', verifyToken, requireRole('buyer'), validate({ body: createReviewSchema }), controller.createReview);
router.patch('/reviews/:id', verifyToken, requireRole('buyer'), validate({ body: updateReviewSchema }), controller.updateReview);
router.delete('/reviews/:id', verifyToken, requireRole('buyer'), controller.deleteReview);
router.get('/buyer/reviews', verifyToken, requireRole('buyer'), controller.getBuyerReviews);

// Seller
router.get('/seller/reviews', verifyToken, requireRole('seller'), controller.getSellerReviews);

// Admin
router.get('/admin/reviews', verifyToken, requireRole('admin'), controller.adminListReviews);
router.delete('/admin/reviews/:id', verifyToken, requireRole('admin'), validate({ body: adminDeleteReviewSchema }), controller.adminRemoveReview);

export default router;
