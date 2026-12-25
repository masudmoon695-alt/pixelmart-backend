import { Router } from 'express';
import { verifyToken, requireRole } from '../../middlewares/verifyToken.js';
import { validate } from '../../middlewares/validate.js';
import * as controller from './products.controller.js';
import { createProductSchema, updateProductSchema, adminProductStatusSchema, listProductsQuerySchema, uploadSignatureSchema, imageUploadSignatureSchema } from './products.validation.js';
import { createImageUploadSignature, createUploadSignature } from './uploads.service.js';

const router = Router();

// Public
router.get('/products', validate({ query: listProductsQuerySchema }), controller.listPublicProducts);
router.get('/products/featured', controller.getFeaturedProducts);
router.get('/products/trending', controller.getTrendingProducts);
router.get('/products/recent', controller.getRecentProducts);
router.get('/products/:slug', controller.getPublicProductBySlug);
router.get('/sellers/featured', controller.listFeaturedSellers);
router.get('/sellers/:id', controller.getPublicSellerProfile);

router.post('/uploads/image-signature', verifyToken, validate({ body: imageUploadSignatureSchema }), (req, res) => {
  const data = createImageUploadSignature({
    userId: req.auth.userId,
    fileName: req.body.fileName,
    mimeType: req.body.mimeType,
    fileSize: req.body.fileSize,
  });
  res.json({ success: true, data });
});

// Seller
router.post('/seller/uploads/signature', verifyToken, requireRole('seller'), validate({ body: uploadSignatureSchema }), (req, res) => {
  const data = createUploadSignature({
    sellerId: req.auth.userId,
    fileName: req.body.fileName,
    fileType: req.body.fileType,
    fileSize: req.body.fileSize,
  });
  res.json({ success: true, data });
});
router.get('/seller/products', verifyToken, requireRole('seller'), controller.getSellerProducts);
router.post('/seller/products', verifyToken, requireRole('seller'), validate({ body: createProductSchema }), controller.createProduct);
router.get('/seller/products/:id', verifyToken, requireRole('seller'), controller.getSellerProductById);
router.patch('/seller/products/:id', verifyToken, requireRole('seller'), validate({ body: updateProductSchema }), controller.updateProduct);
router.delete('/seller/products/:id', verifyToken, requireRole('seller'), controller.archiveProduct);

// Admin
router.get('/admin/products', verifyToken, requireRole('admin'), controller.adminListProducts);
router.get('/admin/products/:id', verifyToken, requireRole('admin'), controller.adminGetProductById);
router.patch('/admin/products/:id/status', verifyToken, requireRole('admin'), validate({ body: adminProductStatusSchema }), controller.adminUpdateProductStatus);
router.delete('/admin/products/:id', verifyToken, requireRole('admin'), controller.adminDeleteProduct);

export default router;
