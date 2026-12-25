import * as service from './downloads.service.js';

export async function getDownloadUrl(req, res) {
  const data = await service.getDownloadUrl({
    requester: req.auth,
    productId: req.params.productId,
  });
  res.json({ success: true, data });
}
