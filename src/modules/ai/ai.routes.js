import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { validate } from '../../middlewares/validate.js';
import * as controller from './ai.controller.js';
import { recommendationSchema } from './ai.validation.js';

const router = Router();

const aiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many AI requests. Please try again in a minute.' },
});

router.post('/ai/recommendations', aiLimiter, validate({ body: recommendationSchema }), controller.recommend);

export default router;
