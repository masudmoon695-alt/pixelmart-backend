import { ObjectId } from 'mongodb';
import { getCollection } from '../../config/db.js';
import { ApiError } from '../../utils/ApiError.js';
import { toObjectId, toUserId, isValidObjectId } from '../../utils/objectId.js';
import { getPagination, buildMeta } from '../../utils/pagination.js';

const reviewsCol = () => getCollection('reviews');
const productsCol = () => getCollection('products');
const ordersCol = () => getCollection('orders');
const usersCol = () => getCollection('users');

async function recalcProductRating(productId) {
  const _productId = typeof productId === 'string' ? toObjectId(productId, 'product ID') : productId;
  const [stats] = await reviewsCol().aggregate([
    { $match: { productId: _productId, isRemoved: { $ne: true } } },
    {
      $group: {
        _id: '$productId',
        ratingAvg: { $avg: '$rating' },
        ratingCount: { $sum: 1 },
      },
    },
  ]).toArray();

  const ratingAvg = stats ? Math.round(stats.ratingAvg * 10) / 10 : 0;
  const ratingCount = stats ? stats.ratingCount : 0;

  await productsCol().updateOne(
    { _id: _productId },
    { $set: { ratingAvg, ratingCount, updatedAt: new Date() } },
  );

  return { ratingAvg, ratingCount };
}

export async function getReviewEligibility(productId, buyerId) {
  const _productId = toObjectId(productId, 'product ID');
  const product = await productsCol().findOne(
    { _id: _productId, status: 'approved', sellerBlocked: { $ne: true } },
    { projection: { sellerId: 1 } },
  );
  if (!product) throw new ApiError(404, 'Product not found');

  if (String(product.sellerId) === String(buyerId)) {
    return { canReview: false, reason: 'You cannot review your own product.', isOwner: true };
  }

  const paidOrder = await ordersCol().findOne(
    { buyerId, 'payment.status': 'paid', 'items.productId': _productId },
    { projection: { _id: 1 } },
  );
  if (!paidOrder) {
    return { canReview: false, reason: 'Purchase this product to leave a review.' };
  }

  const existing = await reviewsCol().findOne(
    { productId: _productId, buyerId, isRemoved: { $ne: true } },
    { projection: { _id: 1 } },
  );
  if (existing) {
    return { canReview: false, reason: 'You have already reviewed this product.', hasReview: true };
  }

  return { canReview: true, reason: null };
}

export async function createReview(buyerId, payload) {
  const _buyerId = toUserId(buyerId, 'buyer ID');
  const _productId = toObjectId(payload.productId, 'product ID');

  const product = await productsCol().findOne({ _id: _productId });
  if (!product) throw new ApiError(404, 'Product not found');

  if (String(product.sellerId) === String(_buyerId)) {
    throw new ApiError(403, 'Sellers cannot review their own products');
  }

  // Must have a paid order for the product
  const paidOrder = await ordersCol().findOne({
    buyerId: _buyerId,
    'payment.status': 'paid',
    'items.productId': _productId,
  }, { projection: { _id: 1 } });
  if (!paidOrder) {
    throw new ApiError(403, 'You can only review products you have purchased');
  }

  // One review per buyer per product
  const existing = await reviewsCol().findOne({ productId: _productId, buyerId: _buyerId });
  if (existing) {
    throw new ApiError(409, 'You have already reviewed this product');
  }

  const now = new Date();
  const doc = {
    productId: _productId,
    buyerId: _buyerId,
    sellerId: product.sellerId,
    rating: payload.rating,
    comment: payload.comment.trim(),
    isRemoved: false,
    moderationReason: null,
    createdAt: now,
    updatedAt: now,
  };

  try {
    const result = await reviewsCol().insertOne(doc);
    doc._id = result.insertedId;
  } catch (err) {
    if (err?.code === 11000) {
      throw new ApiError(409, 'You have already reviewed this product');
    }
    throw err;
  }

  await recalcProductRating(_productId);
  return doc;
}

export async function updateReview(reviewId, buyerId, payload) {
  const _id = toObjectId(reviewId, 'review ID');
  const _buyerId = toUserId(buyerId, 'buyer ID');

  const review = await reviewsCol().findOne({ _id });
  if (!review) throw new ApiError(404, 'Review not found');
  if (String(review.buyerId) !== String(_buyerId)) {
    throw new ApiError(403, 'You do not own this review');
  }
  if (review.isRemoved) {
    throw new ApiError(400, 'This review has been removed by an admin');
  }

  const update = { updatedAt: new Date() };
  if (payload.rating !== undefined) update.rating = payload.rating;
  if (payload.comment !== undefined) update.comment = payload.comment.trim();

  await reviewsCol().updateOne({ _id }, { $set: update });
  await recalcProductRating(review.productId);
  return reviewsCol().findOne({ _id });
}

export async function deleteReview(reviewId, buyerId) {
  const _id = toObjectId(reviewId, 'review ID');
  const _buyerId = toUserId(buyerId, 'buyer ID');

  const review = await reviewsCol().findOne({ _id });
  if (!review) throw new ApiError(404, 'Review not found');
  if (String(review.buyerId) !== String(_buyerId)) {
    throw new ApiError(403, 'You do not own this review');
  }

  await reviewsCol().deleteOne({ _id });
  await recalcProductRating(review.productId);
  return { _id };
}

export async function getProductReviews(productId, query) {
  const _productId = toObjectId(productId, 'product ID');
  const { page, limit, skip } = getPagination(query);
  const filter = { productId: _productId, isRemoved: { $ne: true } };

  const pipeline = [
    { $match: filter },
    { $sort: { createdAt: -1 } },
    {
      $facet: {
        items: [
          { $skip: skip },
          { $limit: limit },
          {
            $lookup: {
              from: 'users',
              localField: 'buyerId',
              foreignField: '_id',
              as: 'buyer',
            },
          },
          { $addFields: { buyer: { $first: '$buyer' } } },
          {
            $project: {
              productId: 1,
              buyerId: 1,
              rating: 1,
              comment: 1,
              createdAt: 1,
              updatedAt: 1,
              'buyer.name': 1,
              'buyer.image': 1,
            },
          },
        ],
        total: [{ $count: 'count' }],
      },
    },
  ];

  const [result] = await reviewsCol().aggregate(pipeline).toArray();
  const items = result?.items || [];
  const total = result?.total?.[0]?.count || 0;
  return { items, meta: buildMeta(total, page, limit) };
}

export async function getLatestReviews() {
  const pipeline = [
    { $match: { isRemoved: { $ne: true } } },
    { $sort: { createdAt: -1 } },
    { $limit: 6 },
    { $lookup: { from: 'users', localField: 'buyerId', foreignField: '_id', as: 'buyer' } },
    { $lookup: { from: 'products', localField: 'productId', foreignField: '_id', as: 'product' } },
    { $addFields: { buyer: { $first: '$buyer' }, product: { $first: '$product' } } },
    {
      $project: {
        rating: 1,
        comment: 1,
        createdAt: 1,
        productId: 1,
        'buyer.name': 1,
        'buyer.image': 1,
        'product.name': 1,
        'product.slug': 1,
        'product.thumbnail': 1,
      },
    },
  ];
  return reviewsCol().aggregate(pipeline).toArray();
}

export async function getBuyerReviews(buyerId, query) {
  const _buyerId = toUserId(buyerId, 'buyer ID');
  const { page, limit, skip } = getPagination(query);

  const pipeline = [
    { $match: { buyerId: _buyerId } },
    { $sort: { createdAt: -1 } },
    {
      $facet: {
        items: [
          { $skip: skip },
          { $limit: limit },
          { $lookup: { from: 'products', localField: 'productId', foreignField: '_id', as: 'product' } },
          { $addFields: { product: { $first: '$product' } } },
          {
            $project: {
              productId: 1,
              rating: 1,
              comment: 1,
              isRemoved: 1,
              moderationReason: 1,
              createdAt: 1,
              updatedAt: 1,
              'product.name': 1,
              'product.slug': 1,
              'product.thumbnail': 1,
            },
          },
        ],
        total: [{ $count: 'count' }],
      },
    },
  ];

  const [result] = await reviewsCol().aggregate(pipeline).toArray();
  return { items: result?.items || [], meta: buildMeta(result?.total?.[0]?.count || 0, page, limit) };
}

export async function getSellerReviews(sellerId, query) {
  const _sellerId = toUserId(sellerId, 'seller ID');
  const { page, limit, skip } = getPagination(query);

  const filter = { sellerId: _sellerId, isRemoved: { $ne: true } };
  if (query.productId && isValidObjectId(query.productId)) {
    filter.productId = new ObjectId(query.productId);
  }
  if (query.rating !== undefined) {
    const r = Number(query.rating);
    if (Number.isInteger(r) && r >= 1 && r <= 5) filter.rating = r;
  }

  const pipeline = [
    { $match: filter },
    { $sort: { createdAt: -1 } },
    {
      $facet: {
        items: [
          { $skip: skip },
          { $limit: limit },
          { $lookup: { from: 'users', localField: 'buyerId', foreignField: '_id', as: 'buyer' } },
          { $lookup: { from: 'products', localField: 'productId', foreignField: '_id', as: 'product' } },
          { $addFields: { buyer: { $first: '$buyer' }, product: { $first: '$product' } } },
          {
            $project: {
              productId: 1,
              rating: 1,
              comment: 1,
              createdAt: 1,
              'buyer.name': 1,
              'buyer.image': 1,
              'product.name': 1,
              'product.slug': 1,
            },
          },
        ],
        total: [{ $count: 'count' }],
      },
    },
  ];

  const [result] = await reviewsCol().aggregate(pipeline).toArray();
  return { items: result?.items || [], meta: buildMeta(result?.total?.[0]?.count || 0, page, limit) };
}

export async function adminListReviews(query) {
  const { page, limit, skip } = getPagination(query);
  const filter = {};
  if (query.productId && isValidObjectId(query.productId)) filter.productId = new ObjectId(query.productId);
  if (query.sellerId && isValidObjectId(query.sellerId)) filter.sellerId = String(query.sellerId);
  if (query.isRemoved === 'true') filter.isRemoved = true;
  if (query.isRemoved === 'false') filter.isRemoved = { $ne: true };

  const pipeline = [
    { $match: filter },
    { $sort: { createdAt: -1 } },
    {
      $facet: {
        items: [
          { $skip: skip },
          { $limit: limit },
          { $lookup: { from: 'users', localField: 'buyerId', foreignField: '_id', as: 'buyer' } },
          { $lookup: { from: 'products', localField: 'productId', foreignField: '_id', as: 'product' } },
          { $addFields: { buyer: { $first: '$buyer' }, product: { $first: '$product' } } },
          {
            $project: {
              productId: 1,
              buyerId: 1,
              sellerId: 1,
              rating: 1,
              comment: 1,
              isRemoved: 1,
              moderationReason: 1,
              createdAt: 1,
              updatedAt: 1,
              'buyer.name': 1,
              'buyer.email': 1,
              'product.name': 1,
              'product.slug': 1,
            },
          },
        ],
        total: [{ $count: 'count' }],
      },
    },
  ];

  const [result] = await reviewsCol().aggregate(pipeline).toArray();
  return { items: result?.items || [], meta: buildMeta(result?.total?.[0]?.count || 0, page, limit) };
}

export async function adminRemoveReview(reviewId, reason) {
  const _id = toObjectId(reviewId, 'review ID');
  const review = await reviewsCol().findOne({ _id });
  if (!review) throw new ApiError(404, 'Review not found');
  if (review.isRemoved) return review;

  await reviewsCol().updateOne(
    { _id },
    { $set: { isRemoved: true, moderationReason: reason.trim(), updatedAt: new Date() } },
  );
  await recalcProductRating(review.productId);
  return reviewsCol().findOne({ _id });
}
