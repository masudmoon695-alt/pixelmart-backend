import * as service from './products.service.js';

export async function listPublicProducts(req, res) {
  const query = req.validated?.query || req.query;
  const { items, meta } = await service.listPublicProducts(query);
  res.json({ success: true, data: items, meta });
}

export async function getFeaturedProducts(_req, res) {
  const items = await service.getFeaturedProducts();
  res.json({ success: true, data: items });
}

export async function getTrendingProducts(_req, res) {
  const items = await service.getTrendingProducts();
  res.json({ success: true, data: items });
}

export async function getRecentProducts(_req, res) {
  const items = await service.getRecentProducts();
  res.json({ success: true, data: items });
}

export async function getPublicProductBySlug(req, res) {
  const product = await service.getPublicProductBySlug(req.params.slug);
  res.json({ success: true, data: product });
}

export async function createProduct(req, res) {
  const product = await service.createProduct(req.auth.userId, req.body);
  res.status(201).json({ success: true, data: product, message: 'Product created and pending approval' });
}

export async function getSellerProducts(req, res) {
  const { items, meta } = await service.getSellerProducts(req.auth.userId, req.query);
  res.json({ success: true, data: items, meta });
}

export async function getSellerProductById(req, res) {
  const product = await service.getSellerProductById(req.auth.userId, req.params.id);
  res.json({ success: true, data: product });
}

export async function updateProduct(req, res) {
  const product = await service.updateProduct(req.auth.userId, req.params.id, req.body);
  res.json({ success: true, data: product, message: 'Product updated' });
}

export async function archiveProduct(req, res) {
  const product = await service.archiveProduct(req.auth.userId, req.params.id);
  res.json({ success: true, data: product, message: 'Product archived' });
}

// Admin
export async function adminListProducts(req, res) {
  const { items, meta } = await service.adminListProducts(req.query);
  res.json({ success: true, data: items, meta });
}

export async function adminGetProductById(req, res) {
  const product = await service.adminGetProductById(req.params.id);
  res.json({ success: true, data: product });
}

export async function adminUpdateProductStatus(req, res) {
  const product = await service.adminUpdateProductStatus(req.params.id, req.body);
  res.json({ success: true, data: product, message: `Product ${product.status}` });
}

export async function adminDeleteProduct(req, res) {
  const { product, archived } = await service.adminDeleteProduct(req.params.id);
  res.json({
    success: true,
    data: product,
    message: archived ? 'Purchased product archived (buyers retain access)' : 'Product deleted',
  });
}

export async function listFeaturedSellers(_req, res) {
  const sellers = await service.listFeaturedSellers();
  res.json({ success: true, data: sellers });
}

export async function getPublicSellerProfile(req, res) {
  const data = await service.getPublicSellerProfile(req.params.id);
  res.json({ success: true, data });
}
