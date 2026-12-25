import { Router } from 'express';
import { verifyToken, requireRole } from '../../middlewares/verifyToken.js';
import * as controller from './dashboard.controller.js';

const router = Router();

router.get('/buyer/overview', verifyToken, requireRole('buyer'), controller.getBuyerOverview);

router.get('/seller/overview', verifyToken, requireRole('seller'), controller.getSellerOverview);
router.get('/seller/sales', verifyToken, requireRole('seller'), controller.getSellerSales);
router.get('/seller/earnings', verifyToken, requireRole('seller'), controller.getSellerEarnings);

router.get('/admin/overview', verifyToken, requireRole('admin'), controller.getAdminOverview);

export default router;
