import * as paymentsService from '../payments/payments.service.js';

export async function getBuyerOrders(req, res) {
  const { items, meta } = await paymentsService.getBuyerOrders(req.auth.userId, req.query);
  res.json({ success: true, data: items, meta });
}

export async function getBuyerOrderById(req, res) {
  const order = await paymentsService.getBuyerOrderById(req.auth.userId, req.params.id);
  res.json({ success: true, data: order });
}

export async function adminListOrders(req, res) {
  const { items, meta } = await paymentsService.adminListOrders(req.query);
  res.json({ success: true, data: items, meta });
}

export async function adminGetOrderById(req, res) {
  const order = await paymentsService.adminGetOrderById(req.params.id);
  res.json({ success: true, data: order });
}
