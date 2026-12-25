import * as service from './reviews.service.js';

export async function getReviewEligibility(req, res) {
  const data = await service.getReviewEligibility(req.params.id, req.auth.userId);
  res.json({ success: true, data });
}

export async function createReview(req, res) {
  const review = await service.createReview(req.auth.userId, req.body);
  res.status(201).json({ success: true, data: review, message: 'Review created' });
}

export async function updateReview(req, res) {
  const review = await service.updateReview(req.params.id, req.auth.userId, req.body);
  res.json({ success: true, data: review, message: 'Review updated' });
}

export async function deleteReview(req, res) {
  await service.deleteReview(req.params.id, req.auth.userId);
  res.json({ success: true, data: null, message: 'Review deleted' });
}

export async function getProductReviews(req, res) {
  const { items, meta } = await service.getProductReviews(req.params.id, req.query);
  res.json({ success: true, data: items, meta });
}

export async function getLatestReviews(_req, res) {
  const items = await service.getLatestReviews();
  res.json({ success: true, data: items });
}

export async function getBuyerReviews(req, res) {
  const { items, meta } = await service.getBuyerReviews(req.auth.userId, req.query);
  res.json({ success: true, data: items, meta });
}

export async function getSellerReviews(req, res) {
  const { items, meta } = await service.getSellerReviews(req.auth.userId, req.query);
  res.json({ success: true, data: items, meta });
}

export async function adminListReviews(req, res) {
  const { items, meta } = await service.adminListReviews(req.query);
  res.json({ success: true, data: items, meta });
}

export async function adminRemoveReview(req, res) {
  const review = await service.adminRemoveReview(req.params.id, req.body.reason);
  res.json({ success: true, data: review, message: 'Review removed' });
}
