import * as service from './dashboard.service.js';

export async function getBuyerOverview(req, res) {
  const data = await service.getBuyerOverview(req.auth.userId);
  res.json({ success: true, data });
}

export async function getSellerOverview(req, res) {
  const data = await service.getSellerOverview(req.auth.userId);
  res.json({ success: true, data });
}

export async function getSellerSales(req, res) {
  const { items, meta } = await service.getSellerSales(req.auth.userId, req.query);
  res.json({ success: true, data: items, meta });
}

export async function getSellerEarnings(req, res) {
  const data = await service.getSellerEarnings(req.auth.userId);
  res.json({ success: true, data });
}

export async function getAdminOverview(_req, res) {
  const data = await service.getAdminOverview();
  res.json({ success: true, data });
}
