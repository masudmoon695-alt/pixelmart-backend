import { Router } from 'express';
import { verifyToken } from '../../middlewares/verifyToken.js';
import * as controller from './downloads.controller.js';

const router = Router();

// Authenticated (buyer with paid order OR product owner OR admin)
router.get('/downloads/:productId', verifyToken, controller.getDownloadUrl);

export default router;
