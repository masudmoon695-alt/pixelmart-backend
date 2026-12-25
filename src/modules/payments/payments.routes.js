import { Router } from 'express';
import { verifyToken, requireRole } from '../../middlewares/verifyToken.js';
import { validate } from '../../middlewares/validate.js';
import * as controller from './payments.controller.js';
import { checkoutSummarySchema, checkoutSessionSchema, checkoutCancelSchema } from '../orders/orders.validation.js';

const router = Router();

// Buyer checkout
router.post('/checkout/summary', verifyToken, requireRole('buyer'), validate({ body: checkoutSummarySchema }), controller.createCheckoutSummary);
router.post('/checkout/session', verifyToken, requireRole('buyer'), validate({ body: checkoutSessionSchema }), controller.createCheckoutSession);
router.get('/checkout/verify', verifyToken, requireRole('buyer'), controller.verifyCheckoutSession);
router.post('/checkout/cancel', verifyToken, requireRole('buyer'), validate({ body: checkoutCancelSchema }), controller.cancelCheckout);

// Stripe webhook (raw body mounted in app.js). No auth.
router.post('/payments/webhook', controller.stripeWebhook);

// Admin
router.get('/admin/payments', verifyToken, requireRole('admin'), controller.adminListPayments);

export default router;
