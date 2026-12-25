import { ObjectId } from 'mongodb';
import { getCollection } from '../../config/db.js';
import { env } from '../../config/env.js';
import { getStripe } from '../../config/stripe.js';
import { ApiError } from '../../utils/ApiError.js';
import { toObjectId, toUserId, isValidObjectId } from '../../utils/objectId.js';
import { calcCommission } from '../../utils/money.js';
import { getPagination, buildMeta } from '../../utils/pagination.js';
import { escapeRegex } from '../../utils/slugify.js';

const ordersCol = () => getCollection('orders');
const productsCol = () => getCollection('products');

function normalizeIds(ids) {
  const unique = [...new Set(ids.map((id) => String(id).trim()).filter(Boolean))];
  if (unique.length === 0) throw new ApiError(400, 'No valid product IDs provided');
  if (unique.length > 50) throw new ApiError(400, 'Too many products in one checkout');
  const invalid = unique.find((id) => !isValidObjectId(id));
  if (invalid) throw new ApiError(400, `Invalid product ID: ${invalid}`);
  return unique.map((id) => new ObjectId(id));
}

async function loadCheckoutProducts(productObjectIds, buyerId) {
  const products = await productsCol()
    .find({ _id: { $in: productObjectIds } })
    .toArray();

  const foundIds = new Set(products.map((p) => String(p._id)));
  const missing = productObjectIds.filter((id) => !foundIds.has(String(id)));
  if (missing.length > 0) {
    throw new ApiError(404, 'One or more products were not found');
  }

  const buyerObjectId = toUserId(buyerId, 'buyer ID');

  // Reject self-purchase
  const ownProduct = products.find((p) => String(p.sellerId) === String(buyerObjectId));
  if (ownProduct) {
    throw new ApiError(400, 'You cannot purchase your own product');
  }

  // Reject unapproved or blocked-seller products
  for (const p of products) {
    if (p.status !== 'approved' || p.sellerBlocked) {
      throw new ApiError(400, `Product "${p.name}" is not available for purchase`);
    }
  }

  // Reject already-purchased products (paid/completed orders)
  const existingPaid = await ordersCol().find({
    buyerId: buyerObjectId,
    'payment.status': 'paid',
    'items.productId': { $in: productObjectIds },
  }, { projection: { 'items.productId': 1 } }).toArray();

  const purchasedIds = new Set();
  for (const order of existingPaid) {
    for (const item of order.items || []) {
      if (productObjectIds.some((id) => String(id) === String(item.productId))) {
        purchasedIds.add(String(item.productId));
      }
    }
  }
  if (purchasedIds.size > 0) {
    const names = products.filter((p) => purchasedIds.has(String(p._id))).map((p) => p.name);
    throw new ApiError(409, `You have already purchased: ${names.join(', ')}`);
  }

  return { products, buyerObjectId };
}

function computeOrderItems(products) {
  const items = products.map((p) => {
    const unitPrice = Number(p.price);
    const discountPrice = p.discountPrice === null || p.discountPrice === undefined ? null : Number(p.discountPrice);
    const paidPrice = discountPrice !== null && discountPrice < unitPrice ? discountPrice : unitPrice;
    const { commission, sellerNet } = calcCommission(paidPrice, 0.1);
    return {
      productId: p._id,
      sellerId: p.sellerId,
      sellerName: p.sellerName || null,
      name: p.name,
      thumbnail: p.thumbnail || null,
      unitPrice,
      paidPrice,
      commission,
      sellerNet,
      quantity: 1,
      lastDownloadedAt: null,
    };
  });

  const subtotal = items.reduce((sum, i) => sum + i.unitPrice, 0);
  const total = items.reduce((sum, i) => sum + i.paidPrice, 0);
  const discount = subtotal - total;
  return { items, subtotal, discount, total };
}

export async function createCheckoutSummary(buyerId, payload) {
  const productObjectIds = normalizeIds(payload.productIds);
  const products = await productsCol()
    .find({ _id: { $in: productObjectIds } })
    .toArray();

  const foundIds = new Set(products.map((p) => String(p._id)));
  const buyerObjectId = toUserId(buyerId, 'buyer ID');

  const removed = [];
  const usable = [];

  // Missing products
  for (const id of productObjectIds) {
    if (!foundIds.has(String(id))) {
      removed.push({ productId: String(id), name: 'Unknown product', reason: 'not_found' });
    }
  }

  // Already-purchased check
  const existingPaid = await ordersCol().find({
    buyerId: buyerObjectId,
    'payment.status': 'paid',
    'items.productId': { $in: productObjectIds },
  }, { projection: { 'items.productId': 1 } }).toArray();
  const purchasedIds = new Set();
  for (const order of existingPaid) {
    for (const item of order.items || []) {
      if (productObjectIds.some((id) => String(id) === String(item.productId))) {
        purchasedIds.add(String(item.productId));
      }
    }
  }

  for (const p of products) {
    if (purchasedIds.has(String(p._id))) {
      removed.push({ productId: String(p._id), name: p.name, reason: 'already_purchased' });
      continue;
    }
    if (String(p.sellerId) === String(buyerObjectId)) {
      removed.push({ productId: String(p._id), name: p.name, reason: 'own_product' });
      continue;
    }
    if (p.status !== 'approved' || p.sellerBlocked) {
      removed.push({ productId: String(p._id), name: p.name, reason: 'unavailable' });
      continue;
    }
    usable.push(p);
  }

  const { items, subtotal, discount, total } = usable.length
    ? computeOrderItems(usable)
    : { items: [], subtotal: 0, discount: 0, total: 0 };

  return {
    items: items.map((i) => ({
      productId: i.productId,
      name: i.name,
      thumbnail: i.thumbnail,
      unitPrice: i.unitPrice,
      paidPrice: i.paidPrice,
      sellerId: i.sellerId,
    })),
    subtotal,
    discount,
    total,
    currency: 'usd',
    removed,
  };
}

export async function createCheckoutSession(buyerId, buyerEmail, payload) {
  if (!env.STRIPE_SECRET_KEY) {
    throw new ApiError(500, 'Stripe is not configured on the server');
  }

  const productObjectIds = normalizeIds(payload.productIds);
  const { products, buyerObjectId } = await loadCheckoutProducts(productObjectIds, buyerId);
  const { items, subtotal, discount, total } = computeOrderItems(products);

  if (total <= 0) throw new ApiError(400, 'Order total must be greater than zero');

  const now = new Date();
  const orderDoc = {
    buyerId: buyerObjectId,
    buyerEmail: buyerEmail || null,
    items,
    subtotal,
    discount,
    total,
    currency: 'usd',
    orderStatus: 'pending',
    payment: {
      gateway: 'stripe',
      // sessionId omitted until Stripe session is created (sparse unique index)
      transactionId: null,
      status: 'pending',
      validatedAt: null,
      details: null,
    },
    createdAt: now,
    updatedAt: now,
    paidAt: null,
  };

  const insertResult = await ordersCol().insertOne(orderDoc);
  const orderId = insertResult.insertedId;

  const stripe = getStripe();

  const lineItems = items.map((item) => ({
    price_data: {
      currency: 'usd',
      product_data: {
        name: item.name,
        metadata: {
          productId: String(item.productId),
        },
      },
      unit_amount: item.paidPrice,
    },
    quantity: 1,
  }));

  let session;
  try {
    session = await stripe.checkout.sessions.create({
      mode: 'payment',
      customer_email: buyerEmail || undefined,
      line_items: lineItems,
      success_url: `${env.CLIENT_URL}/payment/success?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${env.CLIENT_URL}/payment/cancelled?orderId=${orderId}`,
      metadata: {
        orderId: String(orderId),
        buyerId: String(buyerObjectId),
      },
      payment_intent_data: {
        metadata: {
          orderId: String(orderId),
          buyerId: String(buyerObjectId),
        },
      },
    });
  } catch (err) {
    // Mark order as failed to create session
    await ordersCol().updateOne(
      { _id: orderId },
      { $set: { 'payment.status': 'failed', orderStatus: 'cancelled', updatedAt: new Date() } },
    );
    throw new ApiError(502, `Failed to create Stripe checkout session: ${err?.message || 'unknown error'}`);
  }

  await ordersCol().updateOne(
    { _id: orderId },
    {
      $set: {
        'payment.sessionId': session.id,
        'payment.status': 'pending',
        updatedAt: new Date(),
      },
    },
  );

  return {
    orderId: String(orderId),
    sessionId: session.id,
    url: session.url,
  };
}

export function constructStripeEvent(rawBody, signatureHeader) {
  const stripe = getStripe();
  const endpointSecret = env.STRIPE_WEBHOOK_SECRET;
  if (!endpointSecret) {
    throw new ApiError(500, 'STRIPE_WEBHOOK_SECRET is not configured');
  }
  try {
    return stripe.webhooks.constructEvent(rawBody, signatureHeader, endpointSecret);
  } catch (err) {
    throw new ApiError(400, `Webhook signature verification failed: ${err?.message || 'invalid signature'}`);
  }
}

async function findOrderBySessionId(sessionId) {
  return ordersCol().findOne({ 'payment.sessionId': sessionId });
}

function paymentDetailsFromSession(session) {
  return {
    amount_total: session.amount_total ?? null,
    currency: session.currency ?? null,
    payment_status: session.payment_status ?? null,
    customer_email: session.customer_details?.email || session.customer_email || null,
  };
}

async function markOrderPaymentState(sessionId, { paymentStatus, orderStatus, transactionId = null, details = null, validatedAt = null, paidAt = null }) {
  const update = {
    'payment.status': paymentStatus,
    orderStatus,
    updatedAt: new Date(),
  };
  if (transactionId !== undefined) update['payment.transactionId'] = transactionId;
  if (details !== null) update['payment.details'] = details;
  if (validatedAt) update['payment.validatedAt'] = validatedAt;
  if (paidAt) update.paidAt = paidAt;

  await ordersCol().updateOne(
    { 'payment.sessionId': sessionId },
    { $set: update },
  );
}

/**
 * Idempotent fulfillment. Used by both webhook and /checkout/verify.
 * - checks payment_status === 'paid'
 * - checks amount matches order total
 * - increments totalSales once (only when transitioning to paid)
 */
export async function fulfilOrder(sessionOrId, { source = 'verify' } = {}) {
  let session = sessionOrId;
  const stripe = getStripe();

  if (typeof sessionOrId === 'string') {
    session = await stripe.checkout.sessions.retrieve(sessionOrId);
  } else if (sessionOrId?.id && !sessionOrId?.amount_total && source === 'webhook') {
    // webhook may send a thin object in some cases; retrieve full session
    session = await stripe.checkout.sessions.retrieve(sessionOrId.id);
  }

  const sessionId = session?.id;
  if (!sessionId) throw new ApiError(400, 'Missing Stripe session ID');

  const order = await findOrderBySessionId(sessionId);
  if (!order) {
    // If order not found, we can't fulfill. Return null to let caller decide.
    return { order: null, fulfilled: false, reason: 'order_not_found' };
  }

  // If already paid, return idempotently.
  if (order.payment?.status === 'paid') {
    return { order: await findOrderBySessionId(sessionId), fulfilled: false, alreadyPaid: true };
  }

  // Only fulfill when Stripe says paid.
  if (session.payment_status !== 'paid') {
    return { order, fulfilled: false, reason: `payment_status_${session.payment_status || 'unknown'}` };
  }

  // Amount check (Stripe amount_total is in smallest currency unit; we store cents).
  const expected = Number(order.total);
  const actual = Number(session.amount_total);
  if (!Number.isFinite(actual) || actual !== expected) {
    await markOrderPaymentState(sessionId, {
      paymentStatus: 'failed',
      orderStatus: 'cancelled',
      transactionId: typeof session.payment_intent === 'string' ? session.payment_intent : session.payment_intent?.id || null,
      details: { ...paymentDetailsFromSession(session), reason: 'amount_mismatch', expected, actual },
      validatedAt: new Date(),
    });
    throw new ApiError(400, 'Payment amount does not match the order total');
  }

  const transactionId = typeof session.payment_intent === 'string'
    ? session.payment_intent
    : session.payment_intent?.id || null;
  const now = new Date();

  // Idempotent transition: only move pending/failed? -> paid if not already paid.
  const updateResult = await ordersCol().updateOne(
    { _id: order._id, 'payment.status': { $ne: 'paid' } },
    {
      $set: {
        orderStatus: 'completed',
        'payment.status': 'paid',
        'payment.transactionId': transactionId,
        'payment.validatedAt': now,
        'payment.details': paymentDetailsFromSession(session),
        paidAt: now,
        updatedAt: now,
      },
    },
  );

  if (updateResult.modifiedCount === 0) {
    // Someone else fulfilled it concurrently.
    const fresh = await findOrderBySessionId(sessionId);
    return { order: fresh, fulfilled: false, alreadyPaid: fresh?.payment?.status === 'paid' };
  }

  // Increment totalSales once per paid order fulfillment.
  const productIds = (order.items || []).map((i) => i.productId).filter(Boolean);
  if (productIds.length > 0) {
    await productsCol().updateMany(
      { _id: { $in: productIds } },
      { $inc: { totalSales: 1 } },
    );
  }

  const updated = await findOrderBySessionId(sessionId);
  return { order: updated, fulfilled: true };
}

export async function handleStripeWebhookEvent(event) {
  const type = event?.type;
  const obj = event?.data?.object;

  switch (type) {
    case 'checkout.session.completed': {
      // Fulfill if paid.
      await fulfilOrder(obj, { source: 'webhook' });
      return { handled: true };
    }
    case 'checkout.session.expired': {
      const sessionId = obj?.id;
      if (sessionId) {
        const order = await findOrderBySessionId(sessionId);
        if (order && order.payment?.status !== 'paid') {
          await markOrderPaymentState(sessionId, {
            paymentStatus: 'expired',
            orderStatus: 'cancelled',
            transactionId: typeof obj?.payment_intent === 'string' ? obj.payment_intent : obj?.payment_intent?.id || order.payment?.transactionId || null,
            details: paymentDetailsFromSession(obj),
            validatedAt: new Date(),
          });
        }
      }
      return { handled: true };
    }
    case 'checkout.session.async_payment_failed': {
      const sessionId = obj?.id;
      if (sessionId) {
        const order = await findOrderBySessionId(sessionId);
        if (order && order.payment?.status !== 'paid') {
          await markOrderPaymentState(sessionId, {
            paymentStatus: 'failed',
            orderStatus: 'cancelled',
            transactionId: typeof obj?.payment_intent === 'string' ? obj.payment_intent : obj?.payment_intent?.id || order.payment?.transactionId || null,
            details: paymentDetailsFromSession(obj),
            validatedAt: new Date(),
          });
        }
      }
      return { handled: true };
    }
    case 'payment_intent.payment_failed': {
      // Try to locate order by transactionId
      const piId = obj?.id;
      if (piId) {
        const order = await ordersCol().findOne({ 'payment.transactionId': piId });
        if (order && order.payment?.status !== 'paid') {
          await ordersCol().updateOne(
            { _id: order._id, 'payment.status': { $ne: 'paid' } },
            {
              $set: {
                'payment.status': 'failed',
                orderStatus: 'cancelled',
                'payment.details': { ...(order.payment?.details || {}), payment_intent_status: obj?.status || 'failed' },
                'payment.validatedAt': new Date(),
                updatedAt: new Date(),
              },
            },
          );
        }
      }
      return { handled: true };
    }
    default:
      return { handled: false };
  }
}

export async function verifyCheckoutSession(sessionId, requesterId) {
  if (!sessionId || typeof sessionId !== 'string') {
    throw new ApiError(400, 'session_id is required');
  }
  const order = await findOrderBySessionId(sessionId);
  if (!order) throw new ApiError(404, 'Order not found for this checkout session');
  if (String(order.buyerId) !== String(requesterId)) {
    throw new ApiError(403, 'You do not have access to this order');
  }

  // Try to fulfill (idempotent). If not paid yet, just return current state.
  let result;
  try {
    result = await fulfilOrder(sessionId, { source: 'verify' });
  } catch (err) {
    // Amount mismatch or other hard error: rethrow
    throw err;
  }

  const fresh = await findOrderBySessionId(sessionId);
  return fresh;
}

export async function cancelCheckoutOrder(orderId, buyerId) {
  const _orderId = toObjectId(orderId, 'order ID');
  const _buyerId = toUserId(buyerId, 'buyer ID');
  const order = await ordersCol().findOne({ _id: _orderId });
  if (!order) throw new ApiError(404, 'Order not found');
  if (String(order.buyerId) !== String(_buyerId)) {
    throw new ApiError(403, 'You do not have access to this order');
  }
  if (order.payment?.status === 'paid') {
    throw new ApiError(409, 'Paid orders cannot be cancelled');
  }
  if (order.orderStatus === 'cancelled' && ['cancelled', 'expired', 'failed'].includes(order.payment?.status)) {
    return order;
  }

  await ordersCol().updateOne(
    { _id: _orderId, 'payment.status': { $ne: 'paid' } },
    {
      $set: {
        orderStatus: 'cancelled',
        'payment.status': order.payment?.status === 'pending' ? 'cancelled' : order.payment?.status,
        updatedAt: new Date(),
        'payment.validatedAt': new Date(),
      },
    },
  );

  return ordersCol().findOne({ _id: _orderId });
}

export async function getBuyerOrders(buyerId, query) {
  const { page, limit, skip } = getPagination(query);
  const _buyerId = toUserId(buyerId, 'buyer ID');
  const filter = { buyerId: _buyerId };
  if (query.status && ['pending', 'completed', 'cancelled'].includes(query.status)) {
    filter.orderStatus = query.status;
  }

  const [items, total] = await Promise.all([
    ordersCol().find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).toArray(),
    ordersCol().countDocuments(filter),
  ]);

  return { items, meta: buildMeta(total, page, limit) };
}

export async function getBuyerOrderById(buyerId, orderId) {
  const _buyerId = toUserId(buyerId, 'buyer ID');
  const _orderId = toObjectId(orderId, 'order ID');
  const order = await ordersCol().findOne({ _id: _orderId, buyerId: _buyerId });
  if (!order) throw new ApiError(404, 'Order not found');
  return order;
}

export async function adminListOrders(query) {
  const { page, limit, skip } = getPagination(query);
  const filter = {};

  if (query.status && ['pending', 'completed', 'cancelled'].includes(query.status)) {
    filter.orderStatus = query.status;
  }
  if (query.search && String(query.search).trim()) {
    const s = String(query.search).trim();
    const rx = new RegExp(escapeRegex(s.slice(0, 100)), 'i');
    const ors = [{ buyerEmail: rx }, { 'payment.sessionId': rx }, { 'payment.transactionId': rx }];
    if (isValidObjectId(s)) {
      ors.push({ _id: new ObjectId(s) });
    }
    filter.$or = ors;
  }

  const [items, total] = await Promise.all([
    ordersCol().find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).toArray(),
    ordersCol().countDocuments(filter),
  ]);

  return { items, meta: buildMeta(total, page, limit) };
}

export async function adminGetOrderById(orderId) {
  const _id = toObjectId(orderId, 'order ID');
  const order = await ordersCol().findOne({ _id });
  if (!order) throw new ApiError(404, 'Order not found');
  return order;
}

export async function adminListPayments(query) {
  const { page, limit, skip } = getPagination(query);
  const filter = {};
  if (query.status && ['pending', 'paid', 'failed', 'cancelled', 'expired'].includes(query.status)) {
    filter['payment.status'] = query.status;
  }
  if (query.transactionId && String(query.transactionId).trim()) {
    filter['payment.transactionId'] = String(query.transactionId).trim();
  }
  if (query.sessionId && String(query.sessionId).trim()) {
    filter['payment.sessionId'] = String(query.sessionId).trim();
  }
  if (query.search && String(query.search).trim()) {
    const s = String(query.search).trim().slice(0, 100);
    const rx = new RegExp(escapeRegex(s), 'i');
    const ors = [{ 'payment.transactionId': rx }, { 'payment.sessionId': rx }, { buyerEmail: rx }];
    if (isValidObjectId(s)) ors.push({ _id: new ObjectId(s) });
    filter.$or = ors;
  }

  const pipeline = [
    { $match: filter },
    { $sort: { createdAt: -1 } },
    {
      $facet: {
        items: [
          { $skip: skip },
          { $limit: limit },
          {
            $project: {
              _id: 1,
              orderId: 1,
              buyerId: 1,
              buyerEmail: 1,
              total: 1,
              currency: 1,
              orderStatus: 1,
              payment: 1,
              createdAt: 1,
              paidAt: 1,
              itemsCount: { $size: { $ifNull: ['$items', []] } },
            },
          },
        ],
        total: [{ $count: 'count' }],
      },
    },
  ];

  const [result] = await ordersCol().aggregate(pipeline).toArray();
  const items = result?.items || [];
  const total = result?.total?.[0]?.count || 0;
  return { items, meta: buildMeta(total, page, limit) };
}
