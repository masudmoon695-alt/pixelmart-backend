import { Router } from 'express';
import { verifyToken, requireRole } from '../../middlewares/verifyToken.js';
import { validate } from '../../middlewares/validate.js';
import * as controller from './users.controller.js';
import { updateMeSchema, updateUserRoleSchema, updateUserStatusSchema, listUsersQuerySchema } from './users.validation.js';

const router = Router();

// Any logged-in user
router.get('/me', verifyToken, controller.getMe);
router.patch('/me', verifyToken, validate({ body: updateMeSchema }), controller.updateMe);

// Admin
router.get('/admin/users', verifyToken, requireRole('admin'), validate({ query: listUsersQuerySchema }), controller.listUsers);
router.get('/admin/users/:id', verifyToken, requireRole('admin'), controller.getUserById);
router.patch('/admin/users/:id/role', verifyToken, requireRole('admin'), validate({ body: updateUserRoleSchema }), controller.updateUserRole);
router.patch('/admin/users/:id/status', verifyToken, requireRole('admin'), validate({ body: updateUserStatusSchema }), controller.updateUserStatus);

export default router;
