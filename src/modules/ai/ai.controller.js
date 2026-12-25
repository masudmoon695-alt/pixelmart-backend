import * as service from './ai.service.js';

export async function recommend(req, res) {
  const { query, limit } = req.body;
  const data = await service.getRecommendations({ query, limit });
  res.json({ success: true, data });
}
