import { ObjectId } from 'mongodb';
import { getCollection } from '../../config/db.js';
import { ApiError } from '../../utils/ApiError.js';
import { toObjectId, toUserId, isValidObjectId } from '../../utils/objectId.js';
import { getPagination, buildMeta } from '../../utils/pagination.js';
import { slugify, escapeRegex } from '../../utils/slugify.js';
import { verifyUploadedAsset } from './uploads.service.js';

const productsCol = () => getCollection('products');
const categoriesCol = () => getCollection('categories');
const usersCol = () => getCollection('users');
const ordersCol = () => getCollection('orders');

const SORT_MAP = {
  price_asc: { price: 1, createdAt: -1 },
  price_desc: { price: -1, createdAt: -1 },
  newest: { createdAt: -1 },
  oldest: { createdAt: 1 },
  popular: { totalSales: -1, createdAt: -1 },
  best_selling: { totalSales: -1, ratingAvg: -1, createdAt: -1 },
  rating: { ratingAvg: -1, ratingCount: -1, totalSales: -1 },
};

function stripFile(product) {
  if (!product) return product;
  const { file, ...rest } = product;
  return rest;
}

async function hydrateCategoryNames(items) {
  if (!Array.isArray(items)) return items;
  const missing = [...new Set(
    items
      .filter((p) => !p.categoryName && p.categoryId && isValidObjectId(String(p.categoryId)))
      .map((p) => String(p.categoryId)),
  )];
  if (missing.length === 0) return items;

  const categories = await categoriesCol()
    .find({ _id: { $in: missing.map((id) => new ObjectId(id)) } }, { projection: { name: 1 } })
    .toArray();
  const names = new Map(categories.map((c) => [String(c._id), c.name]));

  return items.map((p) => (
    p.categoryName ? p : { ...p, categoryName: names.get(String(p.categoryId)) || 'Uncategorized' }
  ));
}

function publicProjection() {
  return {
    // exclude private file info
    file: 0,
  };
}

async function ensureUniqueSlug(base, excludeId = null) {
  let slug = base || 'product';
  let n = 1;
  while (true) {
    const query = { slug };
    if (excludeId) query._id = { $ne: excludeId };
    const exists = await productsCol().findOne(query, { projection: { _id: 1 } });
    if (!exists) return slug;
    n += 1;
    slug = `${base}-${n}`;
  }
}

async function getCategoryOrThrow(categoryId) {
  const _id = toObjectId(categoryId, 'category ID');
  const category = await categoriesCol().findOne({ _id });
  if (!category) throw new ApiError(404, 'Category not found');
  if (!category.isActive) throw new ApiError(400, 'Category is not active');
  return category;
}

async function getSellerOrThrow(sellerId) {
  const _id = toUserId(sellerId, 'seller ID');
  const seller = await usersCol().findOne({ _id }, { projection: { name: 1, role: 1, status: 1, image: 1 } });
  if (!seller) throw new ApiError(404, 'Seller not found');
  if (seller.role !== 'seller') throw new ApiError(403, 'Only sellers can perform this action');
  if (seller.status === 'blocked') throw new ApiError(403, 'Blocked sellers cannot perform this action');
  return seller;
}

function normalizeTags(tags = []) {
  return [...new Set(tags.map((t) => String(t).trim().toLowerCase()).filter(Boolean))].slice(0, 15);
}

export async function createProduct(sellerId, payload) {
  const seller = await getSellerOrThrow(sellerId);
  const category = await getCategoryOrThrow(payload.categoryId);

  // Verify the uploaded asset exists in Cloudinary and belongs to this seller/folder.
  const verified = await verifyUploadedAsset({
    publicId: payload.file.publicId,
    expectedSellerId: String(seller._id),
    fileType: payload.fileType,
  });

  const name = payload.name.trim();
  const baseSlug = slugify(name);
  if (!baseSlug) throw new ApiError(400, 'Product name produces an invalid slug');
  const slug = await ensureUniqueSlug(baseSlug);

  const price = payload.price;
  const discountPrice = payload.discountPrice;
  if (discountPrice !== undefined && discountPrice >= price) {
    throw new ApiError(400, 'Discount price must be lower than price');
  }

  const now = new Date();
  const doc = {
    sellerId: String(seller._id),
    sellerName: seller.name,
    sellerBlocked: seller.status === 'blocked',
    name,
    slug,
    categoryId: category._id,
    categoryName: category.name,
    categorySlug: category.slug,
    shortDescription: payload.shortDescription.trim(),
    description: payload.description.trim(),
    thumbnail: payload.thumbnail.trim(),
    previewImages: Array.isArray(payload.previewImages) ? payload.previewImages : [],
    file: {
      publicId: verified.publicId,
      originalName: payload.file.originalName.trim(),
    },
    fileType: payload.fileType,
    fileSize: verified.bytes || payload.fileSize,
    price,
    discountPrice: discountPrice ?? null,
    tags: normalizeTags(payload.tags),
    status: 'pending',
    rejectionReason: null,
    totalSales: 0,
    ratingAvg: 0,
    ratingCount: 0,
    createdAt: now,
    updatedAt: now,
  };

  const result = await productsCol().insertOne(doc);
  return { ...doc, _id: result.insertedId };
}

export async function getSellerProducts(sellerId, query) {
  const _sellerId = toUserId(sellerId, 'seller ID');
  const { page, limit, skip } = getPagination(query);
  const filter = { sellerId: _sellerId };
  if (query.status && ['pending', 'approved', 'rejected', 'archived'].includes(query.status)) {
    filter.status = query.status;
  }
  if (query.search) {
    const rx = new RegExp(escapeRegex(query.search.trim()), 'i');
    filter.$or = [{ name: rx }, { shortDescription: rx }, { tags: rx }];
  }

  const [items, total] = await Promise.all([
    productsCol().find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).toArray(),
    productsCol().countDocuments(filter),
  ]);

  return { items, meta: buildMeta(total, page, limit) };
}

export async function getSellerProductById(sellerId, productId) {
  const _sellerId = toUserId(sellerId, 'seller ID');
  const _id = toObjectId(productId, 'product ID');
  const product = await productsCol().findOne({ _id, sellerId: _sellerId });
  if (!product) throw new ApiError(404, 'Product not found');
  return product;
}

const SENSITIVE_FIELDS = new Set(['name', 'description', 'shortDescription', 'categoryId', 'price', 'discountPrice', 'file', 'fileType', 'fileSize', 'tags', 'thumbnail', 'previewImages']);

export async function updateProduct(sellerId, productId, payload) {
  const _sellerId = toUserId(sellerId, 'seller ID');
  const _id = toObjectId(productId, 'product ID');

  const existing = await productsCol().findOne({ _id });
  if (!existing) throw new ApiError(404, 'Product not found');
  if (String(existing.sellerId) !== String(_sellerId)) {
    throw new ApiError(403, 'You do not own this product');
  }
  if (existing.status === 'archived') {
    throw new ApiError(400, 'Archived products cannot be edited');
  }

  // Ensure seller is still active seller
  const seller = await getSellerOrThrow(sellerId);

  const update = { updatedAt: new Date() };
  let sensitiveChanged = false;

  if (payload.name !== undefined) {
    const name = payload.name.trim();
    if (name !== existing.name) {
      update.name = name;
      update.slug = await ensureUniqueSlug(slugify(name) || 'product', _id);
      sensitiveChanged = true;
    }
  }
  if (payload.categoryId !== undefined) {
    const category = await getCategoryOrThrow(payload.categoryId);
    if (String(category._id) !== String(existing.categoryId)) {
      update.categoryId = category._id;
      update.categoryName = category.name;
      update.categorySlug = category.slug;
      sensitiveChanged = true;
    }
  }
  if (payload.shortDescription !== undefined) {
    update.shortDescription = payload.shortDescription.trim();
    if (update.shortDescription !== existing.shortDescription) sensitiveChanged = true;
  }
  if (payload.description !== undefined) {
    update.description = payload.description.trim();
    if (update.description !== existing.description) sensitiveChanged = true;
  }
  if (payload.thumbnail !== undefined) {
    update.thumbnail = payload.thumbnail.trim();
    if (update.thumbnail !== existing.thumbnail) sensitiveChanged = true;
  }
  if (payload.previewImages !== undefined) {
    update.previewImages = payload.previewImages;
    // treat as non-sensitive visual change? not listed, but safe to not force review; spec lists specific fields.
  }
  if (payload.file !== undefined) {
    const nextFileType = payload.fileType ?? existing.fileType;
    const verified = await verifyUploadedAsset({
      publicId: payload.file.publicId,
      expectedSellerId: String(_sellerId),
      fileType: nextFileType,
    });
    update.file = {
      publicId: verified.publicId,
      originalName: payload.file.originalName.trim(),
    };
    update.fileSize = verified.bytes || payload.fileSize || existing.fileSize;
    sensitiveChanged = true;
  }
  if (payload.fileType !== undefined) {
    update.fileType = payload.fileType;
    // If fileType changed without a new file, that's suspicious; but we require file object? 
    // Keep as sensitive change. Actual format was verified on upload/create.
    if (payload.fileType !== existing.fileType) sensitiveChanged = true;
  }
  if (payload.fileSize !== undefined && payload.file === undefined) {
    // Ignore client-reported size when file isn't changing; keep stored/verified size.
  }
  if (payload.price !== undefined) {
    update.price = payload.price;
    if (update.price !== existing.price) sensitiveChanged = true;
  }
  if (payload.discountPrice !== undefined) {
    // null means remove discount
    update.discountPrice = payload.discountPrice === null ? null : payload.discountPrice;
    if (update.discountPrice !== (existing.discountPrice ?? null)) sensitiveChanged = true;
  }
  if (payload.tags !== undefined) {
    update.tags = normalizeTags(payload.tags);
    // tags not listed as sensitive in spec; do not flip status.
  }

  const finalPrice = update.price ?? existing.price;
  const finalDiscount = update.discountPrice === undefined ? existing.discountPrice : update.discountPrice;
  if (finalDiscount !== null && finalDiscount !== undefined && finalDiscount >= finalPrice) {
    throw new ApiError(400, 'Discount price must be lower than price');
  }

  // Keep seller name in sync
  update.sellerName = seller.name;
  update.sellerBlocked = seller.status === 'blocked';

  if (sensitiveChanged && existing.status === 'approved') {
    update.status = 'pending';
    update.rejectionReason = null;
  }

  await productsCol().updateOne({ _id }, { $set: update });
  return productsCol().findOne({ _id });
}

export async function archiveProduct(sellerId, productId) {
  const _sellerId = toUserId(sellerId, 'seller ID');
  const _id = toObjectId(productId, 'product ID');
  const existing = await productsCol().findOne({ _id });
  if (!existing) throw new ApiError(404, 'Product not found');
  if (String(existing.sellerId) !== String(_sellerId)) {
    throw new ApiError(403, 'You do not own this product');
  }
  if (existing.status === 'archived') return existing;

  await productsCol().updateOne(
    { _id },
    { $set: { status: 'archived', updatedAt: new Date() } },
  );
  return productsCol().findOne({ _id });
}

// ---------- Public ----------

function buildPublicFilter(query) {
  const filter = { status: 'approved', sellerBlocked: { $ne: true } };

  if (query.category) {
    const cat = query.category.trim();
    if (isValidObjectId(cat)) {
      filter.categoryId = new ObjectId(cat);
    } else {
      filter.categorySlug = cat.toLowerCase();
    }
  }

  if (query.fileType) {
    filter.fileType = query.fileType;
  }

  const minPrice = query.minPrice !== undefined ? Number(query.minPrice) : undefined;
  const maxPrice = query.maxPrice !== undefined ? Number(query.maxPrice) : undefined;
  if (minPrice !== undefined || maxPrice !== undefined) {
    const priceFilter = {};
    if (minPrice !== undefined && !Number.isNaN(minPrice)) priceFilter.$gte = minPrice;
    if (maxPrice !== undefined && !Number.isNaN(maxPrice)) priceFilter.$lte = maxPrice;
    // Compare against effective price: use discountPrice when present else price.
    // Simple approach: filter on price field and also allow discountPrice; easier to use $expr.
    // For correctness with discountPrice, use $expr.
    filter.$expr = {
      $and: [
        minPrice !== undefined && !Number.isNaN(minPrice)
          ? { $gte: [{ $ifNull: ['$discountPrice', '$price'] }, minPrice] }
          : { $eq: [1, 1] },
        maxPrice !== undefined && !Number.isNaN(maxPrice)
          ? { $lte: [{ $ifNull: ['$discountPrice', '$price'] }, maxPrice] }
          : { $eq: [1, 1] },
      ],
    };
  }

  if (query.rating !== undefined) {
    const r = Number(query.rating);
    if (!Number.isNaN(r) && r > 0) {
      filter.ratingAvg = { $gte: r };
    }
  }

  return filter;
}

async function resolveCategoryNameMatch(search) {
  const rx = new RegExp(escapeRegex(search), 'i');
  const cats = await categoriesCol().find({ name: rx }, { projection: { _id: 1 } }).toArray();
  return cats.map((c) => c._id);
}

export async function listPublicProducts(query) {
  const { page, limit, skip } = getPagination(query);
  const filter = buildPublicFilter(query);

  if (query.search && query.search.trim()) {
    const search = query.search.trim().slice(0, 100);
    const rx = new RegExp(escapeRegex(search), 'i');
    const categoryIds = await resolveCategoryNameMatch(search);
    const or = [
      { name: rx },
      { description: rx },
      { shortDescription: rx },
      { tags: rx },
      { sellerName: rx },
      { fileType: rx },
      { categoryName: rx },
    ];
    if (categoryIds.length > 0) {
      or.push({ categoryId: { $in: categoryIds } });
    }
    filter.$or = or;
  }

  // Whitelist sort
  const sortKey = SORT_MAP[query.sort] ? query.sort : 'newest';
  const sort = SORT_MAP[sortKey];

  const [items, total] = await Promise.all([
    productsCol().find(filter, { projection: publicProjection() }).sort(sort).skip(skip).limit(limit).toArray(),
    productsCol().countDocuments(filter),
  ]);

  return { items: await hydrateCategoryNames(items), meta: buildMeta(total, page, limit) };
}

export async function getFeaturedProducts() {
  const items = await productsCol()
    .find({ status: 'approved', sellerBlocked: { $ne: true } }, { projection: publicProjection() })
    .sort({ totalSales: -1, ratingAvg: -1, createdAt: -1 })
    .limit(6)
    .toArray();
  return hydrateCategoryNames(items);
}

export async function getTrendingProducts() {
  const items = await productsCol()
    .find({ status: 'approved', sellerBlocked: { $ne: true } }, { projection: publicProjection() })
    .sort({ totalSales: -1, createdAt: -1 })
    .limit(8)
    .toArray();
  return hydrateCategoryNames(items);
}

export async function getRecentProducts() {
  const items = await productsCol()
    .find({ status: 'approved', sellerBlocked: { $ne: true } }, { projection: publicProjection() })
    .sort({ createdAt: -1 })
    .limit(8)
    .toArray();
  return hydrateCategoryNames(items);
}

export async function getPublicProductBySlug(slug) {
  const safeSlug = String(slug || '').trim().toLowerCase();
  if (!safeSlug) throw new ApiError(400, 'Slug is required');
  const product = await productsCol().findOne(
    { slug: safeSlug, status: 'approved', sellerBlocked: { $ne: true } },
    { projection: publicProjection() },
  );
  if (!product) throw new ApiError(404, 'Product not found');

  const [hydrated] = await hydrateCategoryNames([product]);
  const full = hydrated || product;
  if ((!full.previewImages || full.previewImages.length === 0) && full.thumbnail) {
    full.previewImages = [full.thumbnail];
  }
  return full;
}

export async function getProductByIdInternal(id) {
  const _id = toObjectId(id, 'product ID');
  return productsCol().findOne({ _id });
}

// ---------- Admin ----------

export async function adminListProducts(query) {
  const { page, limit, skip } = getPagination(query);
  const filter = {};
  if (query.status && ['pending', 'approved', 'rejected', 'archived'].includes(query.status)) {
    filter.status = query.status;
  }
  if (query.sellerId && isValidObjectId(query.sellerId)) {
    filter.sellerId = String(query.sellerId);
  }
  if (query.search && query.search.trim()) {
    const rx = new RegExp(escapeRegex(query.search.trim().slice(0, 100)), 'i');
    filter.$or = [{ name: rx }, { sellerName: rx }, { categoryName: rx }];
  }

  const [items, total] = await Promise.all([
    productsCol().find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).toArray(),
    productsCol().countDocuments(filter),
  ]);
  return { items, meta: buildMeta(total, page, limit) };
}

export async function adminGetProductById(id) {
  const _id = toObjectId(id, 'product ID');
  const product = await productsCol().findOne({ _id });
  if (!product) throw new ApiError(404, 'Product not found');
  return product;
}

export async function adminUpdateProductStatus(id, payload) {
  const _id = toObjectId(id, 'product ID');
  const product = await productsCol().findOne({ _id });
  if (!product) throw new ApiError(404, 'Product not found');

  const update = {
    status: payload.status,
    updatedAt: new Date(),
  };
  if (payload.status === 'rejected') {
    update.rejectionReason = payload.rejectionReason.trim();
  } else {
    update.rejectionReason = null;
  }

  // Approve only makes sense from pending/rejected; but allow admin flexibility except nonsensical cases.
  if (payload.status === 'approved') {
    // ensure category still exists (not required but nice)
  }

  await productsCol().updateOne({ _id }, { $set: update });
  return productsCol().findOne({ _id });
}

export async function adminDeleteProduct(id) {
  const _id = toObjectId(id, 'product ID');
  const product = await productsCol().findOne({ _id });
  if (!product) throw new ApiError(404, 'Product not found');

  // If purchased, archive instead of hard delete.
  const hasPaidOrder = await ordersCol().findOne(
    { 'items.productId': _id, 'payment.status': 'paid' },
    { projection: { _id: 1 } },
  );

  if (hasPaidOrder) {
    await productsCol().updateOne({ _id }, { $set: { status: 'archived', updatedAt: new Date() } });
    const updated = await productsCol().findOne({ _id });
    return { product: updated, archived: true };
  }

  await productsCol().deleteOne({ _id });
  return { product: { _id }, archived: false };
}

export async function listFeaturedSellers() {
  // Sellers with approved products, ordered by total sales.
  const pipeline = [
    { $match: { status: 'approved', sellerBlocked: { $ne: true } } },
    {
      $group: {
        _id: '$sellerId',
        sellerName: { $first: '$sellerName' },
        totalSales: { $sum: '$totalSales' },
        productCount: { $sum: 1 },
        avgRating: { $avg: '$ratingAvg' },
      },
    },
    { $sort: { totalSales: -1, productCount: -1 } },
    { $limit: 8 },
    {
      $lookup: {
        from: 'users',
        localField: '_id',
        foreignField: '_id',
        as: 'user',
      },
    },
    { $addFields: { user: { $first: '$user' } } },
    { $match: { 'user.status': 'active', 'user.role': 'seller' } },
    {
      $project: {
        _id: 1,
        name: '$user.name',
        image: '$user.image',
        bio: '$user.bio',
        totalSales: 1,
        productCount: 1,
        avgRating: { $round: [{ $ifNull: ['$avgRating', 0] }, 2] },
      },
    },
  ];
  return productsCol().aggregate(pipeline).toArray();
}

export async function getPublicSellerProfile(id) {
  const _id = toObjectId(id, 'seller ID');
  const user = await usersCol().findOne(
    { _id, role: 'seller', status: 'active' },
    { projection: { name: 1, image: 1, bio: 1, createdAt: 1 } },
  );
  if (!user) throw new ApiError(404, 'Seller not found');

  const [stats] = await productsCol().aggregate([
    { $match: { sellerId: _id, status: 'approved', sellerBlocked: { $ne: true } } },
    {
      $group: {
        _id: '$sellerId',
        productCount: { $sum: 1 },
        totalSales: { $sum: '$totalSales' },
        avgRating: { $avg: '$ratingAvg' },
      },
    },
  ]).toArray();

  const products = await productsCol()
    .find({ sellerId: _id, status: 'approved', sellerBlocked: { $ne: true } }, { projection: publicProjection() })
    .sort({ createdAt: -1 })
    .limit(12)
    .toArray();

  return {
    seller: {
      _id: user._id,
      name: user.name,
      image: user.image || null,
      bio: user.bio || '',
      createdAt: user.createdAt || null,
      productCount: stats?.productCount || 0,
      totalSales: stats?.totalSales || 0,
      avgRating: Math.round((stats?.avgRating || 0) * 100) / 100,
    },
    products: await hydrateCategoryNames(products),
  };
}
