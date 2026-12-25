import { getCollection } from '../../config/db.js';
import { ApiError } from '../../utils/ApiError.js';
import { toObjectId, toUserId } from '../../utils/objectId.js';
import { getCloudinary } from '../../config/cloudinary.js';

const ordersCol = () => getCollection('orders');
const productsCol = () => getCollection('products');

export async function getDownloadUrl({ requester, productId }) {
  const _productId = toObjectId(productId, 'product ID');
  const product = await productsCol().findOne({ _id: _productId });
  if (!product) throw new ApiError(404, 'Product not found');

  const isAdmin = requester.role === 'admin';
  const isOwner = requester.role === 'seller' && String(product.sellerId) === String(requester.userId);

  let paidOrder = null;
  if (!isAdmin && !isOwner) {
    // Must be a buyer with a paid order containing this product
    const buyerId = toUserId(requester.userId, 'user ID');
    paidOrder = await ordersCol().findOne({
      buyerId,
      'payment.status': 'paid',
      'items.productId': _productId,
    });
    if (!paidOrder) {
      throw new ApiError(403, 'You can only download products you have purchased');
    }
  }

  if (!product.file?.publicId) {
    throw new ApiError(404, 'Product file is not available');
  }

  const cloudinary = getCloudinary();
  // Generate a short-lived signed URL (private/authenticated asset).
  const expiresAt = Math.floor(Date.now() / 1000) + 60 * 5; // 5 minutes
  const url = cloudinary.utils.private_download_url(product.file.publicId, null, {
    resource_type: 'raw',
    type: 'authenticated',
    expires_at: expiresAt,
    attachment: true,
  });

  // Record lastDownloadedAt on the buyer's paid order item (best-effort).
  if (paidOrder) {
    await ordersCol().updateOne(
      { _id: paidOrder._id, 'items.productId': _productId },
      { $set: { 'items.$[item].lastDownloadedAt': new Date(), updatedAt: new Date() } },
      { arrayFilters: [{ 'item.productId': _productId }] },
    );
  }

  return {
    url,
    expiresAt: new Date(expiresAt * 1000).toISOString(),
    productId: String(product._id),
    fileName: product.file.originalName || 'download',
  };
}
