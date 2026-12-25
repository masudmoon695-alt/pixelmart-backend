import { Router } from 'express';
import { verifyToken, requireRole } from '../../middlewares/verifyToken.js';
import * as controller from './orders.controller.js';

const router = Router();

// Buyer
router.get('/buyer/orders', verifyToken, requireRole('buyer'), controller.getBuyerOrders);
router.get('/buyer/orders/:id', verifyToken, requireRole('buyer'), controller.getBuyerOrderById);

// Admin
router.get('/admin/orders', verifyToken, requireRole('admin'), controller.adminListOrders);
router.get('/admin/orders/:id', verifyToken, requireRole('admin'), controller.adminGetOrderById);

export default router;
