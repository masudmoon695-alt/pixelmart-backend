import * as service from './categories.service.js';

export async function listPublicCategories(_req, res) {
  const categories = await service.listCategories();
  res.json({ success: true, data: categories });
}

export async function listAdminCategories(_req, res) {
  const categories = await service.listAllCategories();
  res.json({ success: true, data: categories });
}

export async function createCategory(req, res) {
  const category = await service.createCategory(req.body);
  res.status(201).json({ success: true, data: category, message: 'Category created' });
}

export async function updateCategory(req, res) {
  const category = await service.updateCategory(req.params.id, req.body);
  res.json({ success: true, data: category, message: 'Category updated' });
}
