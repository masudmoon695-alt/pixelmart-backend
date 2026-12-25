import { ObjectId } from 'mongodb';
import { getCollection } from '../../config/db.js';
import { toUserId } from '../../utils/objectId.js';

const usersCol = () => getCollection('users');
const productsCol = () => getCollection('products');
const ordersCol = () => getCollection('orders');
const reviewsCol = () => getCollection('reviews');
const categoriesCol = () => getCollection('categories');
const sellerAppsCol = () => getCollection('sellerApplications');

function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

export async function getBuyerOverview(buyerId) {
  const _buyerId = toUserId(buyerId, 'buyer ID');

  const [statsAgg] = await ordersCol().aggregate([
    { $match: { buyerId: _buyerId, 'payment.status': 'paid' } },
    {
      $group: {
        _id: null,
        purchases: { $sum: 1 },
        amountSpent: { $sum: '$total' },
        downloadables: { $sum: { $size: { $ifNull: ['$items', []] } } },
      },
    },
  ]).toArray();

  const reviewCount = await reviewsCol().countDocuments({ buyerId: _buyerId, isRemoved: { $ne: true } });

  const recentPurchases = await ordersCol()
    .find(
      { buyerId: _buyerId, 'payment.status': 'paid' },
      { projection: { total: 1, currency: 1, paidAt: 1, createdAt: 1, 'items.name': 1, 'items.thumbnail': 1, 'items.productId': 1, orderStatus: 1 } },
    )
    .sort({ paidAt: -1, createdAt: -1 })
    .limit(5)
    .toArray();

  // Recent downloads: flatten items with lastDownloadedAt from paid orders
  const recentDownloads = await ordersCol().aggregate([
    { $match: { buyerId: _buyerId, 'payment.status': 'paid' } },
    { $unwind: '$items' },
    { $match: { 'items.lastDownloadedAt': { $ne: null } } },
    { $sort: { 'items.lastDownloadedAt': -1 } },
    { $limit: 5 },
    {
      $project: {
        _id: 0,
        productId: '$items.productId',
        name: '$items.name',
        thumbnail: '$items.thumbnail',
        lastDownloadedAt: '$items.lastDownloadedAt',
        orderId: '$_id',
      },
    },
  ]).toArray();

  return {
    purchases: statsAgg?.purchases || 0,
    amountSpent: statsAgg?.amountSpent || 0,
    downloadables: statsAgg?.downloadables || 0,
    reviewCount,
    recentPurchases,
    recentDownloads,
  };
}

export async function getSellerOverview(sellerId) {
  const _sellerId = toUserId(sellerId, 'seller ID');

  const [productStats] = await productsCol().aggregate([
    { $match: { sellerId: _sellerId } },
    {
      $group: {
        _id: '$status',
        count: { $sum: 1 },
      },
    },
  ]).toArray().then((rows) => {
    const byStatus = { pending: 0, approved: 0, rejected: 0, archived: 0, total: 0 };
    for (const r of rows) {
      if (byStatus[r._id] !== undefined) byStatus[r._id] = r.count;
      byStatus.total += r.count;
    }
    return [byStatus];
  });

  // Sales/earnings from paid orders' items for this seller
  const [salesAgg] = await ordersCol().aggregate([
    { $match: { 'payment.status': 'paid', 'items.sellerId': _sellerId } },
    { $unwind: '$items' },
    { $match: { 'items.sellerId': _sellerId } },
    {
      $group: {
        _id: null,
        sales: { $sum: 1 },
        gross: { $sum: '$items.paidPrice' },
        commission: { $sum: '$items.commission' },
        net: { $sum: '$items.sellerNet' },
      },
    },
  ]).toArray();

  const [ratingAgg] = await reviewsCol().aggregate([
    { $match: { sellerId: _sellerId, isRemoved: { $ne: true } } },
    { $group: { _id: null, avgRating: { $avg: '$rating' }, count: { $sum: 1 } } },
  ]).toArray();

  // Monthly chart data (last 6 months) from paid orders
  const sixMonthsAgo = new Date();
  sixMonthsAgo.setMonth(sixMonthsAgo.getMonth() - 5);
  sixMonthsAgo.setDate(1);
  sixMonthsAgo.setHours(0, 0, 0, 0);

  const monthly = await ordersCol().aggregate([
    { $match: { 'payment.status': 'paid', paidAt: { $gte: sixMonthsAgo }, 'items.sellerId': _sellerId } },
    { $unwind: '$items' },
    { $match: { 'items.sellerId': _sellerId } },
    {
      $group: {
        _id: { year: { $year: '$paidAt' }, month: { $month: '$paidAt' } },
        sales: { $sum: 1 },
        gross: { $sum: '$items.paidPrice' },
        net: { $sum: '$items.sellerNet' },
      },
    },
    { $sort: { '_id.year': 1, '_id.month': 1 } },
  ]).toArray();

  const bestSellers = await productsCol()
    .find(
      { sellerId: _sellerId },
      { projection: { name: 1, slug: 1, thumbnail: 1, totalSales: 1, ratingAvg: 1, ratingCount: 1, price: 1, discountPrice: 1, status: 1 } },
    )
    .sort({ totalSales: -1, createdAt: -1 })
    .limit(5)
    .toArray();

  return {
    products: productStats || { pending: 0, approved: 0, rejected: 0, archived: 0, total: 0 },
    sales: salesAgg?.sales || 0,
    gross: salesAgg?.gross || 0,
    commission: salesAgg?.commission || 0,
    net: salesAgg?.net || 0,
    averageRating: round2(ratingAgg?.avgRating || 0),
    ratingCount: ratingAgg?.count || 0,
    monthly: monthly.map((m) => ({
      year: m._id.year,
      month: m._id.month,
      sales: m.sales,
      gross: m.gross,
      net: m.net,
    })),
    bestSellers,
  };
}

export async function getSellerSales(sellerId, query) {
  const _sellerId = toUserId(sellerId, 'seller ID');
  const { getPagination, buildMeta } = await import('../../utils/pagination.js');
  const { page, limit, skip } = getPagination(query);

  const pipeline = [
    { $match: { 'payment.status': 'paid', 'items.sellerId': _sellerId } },
    { $unwind: '$items' },
    { $match: { 'items.sellerId': _sellerId } },
    { $sort: { paidAt: -1, createdAt: -1 } },
    {
      $facet: {
        items: [
          { $skip: skip },
          { $limit: limit },
          {
            $project: {
              orderId: '$_id',
              buyerEmail: 1,
              paidAt: 1,
              createdAt: 1,
              productId: '$items.productId',
              productName: '$items.name',
              thumbnail: '$items.thumbnail',
              unitPrice: '$items.unitPrice',
              paidPrice: '$items.paidPrice',
              commission: '$items.commission',
              sellerNet: '$items.sellerNet',
              quantity: 1,
              status: '$payment.status',
              orderStatus: '$orderStatus',
            },
          },
        ],
        total: [{ $count: 'count' }],
      },
    },
  ];

  const [result] = await ordersCol().aggregate(pipeline).toArray();
  return { items: result?.items || [], meta: buildMeta(result?.total?.[0]?.count || 0, page, limit) };
}

export async function getSellerEarnings(sellerId) {
  const _sellerId = toUserId(sellerId, 'seller ID');

  const [summary] = await ordersCol().aggregate([
    { $match: { 'payment.status': 'paid', 'items.sellerId': _sellerId } },
    { $unwind: '$items' },
    { $match: { 'items.sellerId': _sellerId } },
    {
      $group: {
        _id: null,
        totalSales: { $sum: 1 },
        gross: { $sum: '$items.paidPrice' },
        commission: { $sum: '$items.commission' },
        net: { $sum: '$items.sellerNet' },
      },
    },
  ]).toArray();

  const earnings = await ordersCol().aggregate([
    { $match: { 'payment.status': 'paid', 'items.sellerId': _sellerId } },
    { $unwind: '$items' },
    { $match: { 'items.sellerId': _sellerId } },
    { $sort: { paidAt: -1, createdAt: -1 } },
    {
      $project: {
        _id: 0,
        orderId: '$_id',
        productName: '$items.name',
        paidAt: 1,
        createdAt: 1,
        gross: '$items.paidPrice',
        commission: '$items.commission',
        net: '$items.sellerNet',
        quantity: 1,
        status: '$payment.status',
        orderStatus: '$orderStatus',
      },
    },
  ]).toArray();

  return {
    totalSales: summary?.totalSales || 0,
    gross: summary?.gross || 0,
    commission: summary?.commission || 0,
    net: summary?.net || 0,
    earnings,
  };
}

export async function getAdminOverview() {
  const [userCounts] = await usersCol().aggregate([
    {
      $group: {
        _id: '$role',
        count: { $sum: 1 },
      },
    },
  ]).toArray().then((rows) => {
    const byRole = { buyer: 0, seller: 0, admin: 0, total: 0 };
    for (const r of rows) {
      if (byRole[r._id] !== undefined) byRole[r._id] = r.count;
      byRole.total += r.count;
    }
    return [byRole];
  });

  const [productCounts] = await productsCol().aggregate([
    { $group: { _id: '$status', count: { $sum: 1 } } },
  ]).toArray().then((rows) => {
    const byStatus = { pending: 0, approved: 0, rejected: 0, archived: 0, total: 0 };
    for (const r of rows) {
      if (byStatus[r._id] !== undefined) byStatus[r._id] = r.count;
      byStatus.total += r.count;
    }
    return [byStatus];
  });

  const pendingApplications = await sellerAppsCol().countDocuments({ status: 'pending' });

  const [orderAgg] = await ordersCol().aggregate([
    {
      $group: {
        _id: null,
        totalOrders: { $sum: 1 },
        paidOrders: { $sum: { $cond: [{ $eq: ['$payment.status', 'paid'] }, 1, 0] } },
        grossRevenue: { $sum: { $cond: [{ $eq: ['$payment.status', 'paid'] }, '$total', 0] } },
      },
    },
  ]).toArray();

  // Monthly revenue (last 6 months) - count revenue from payment.status paid only
  const sixMonthsAgo = new Date();
  sixMonthsAgo.setMonth(sixMonthsAgo.getMonth() - 5);
  sixMonthsAgo.setDate(1);
  sixMonthsAgo.setHours(0, 0, 0, 0);

  const monthlyRevenue = await ordersCol().aggregate([
    { $match: { 'payment.status': 'paid', paidAt: { $gte: sixMonthsAgo } } },
    {
      $group: {
        _id: { year: { $year: '$paidAt' }, month: { $month: '$paidAt' } },
        revenue: { $sum: '$total' },
        orders: { $sum: 1 },
      },
    },
    { $sort: { '_id.year': 1, '_id.month': 1 } },
  ]).toArray();

  // Monthly registrations (last 6 months)
  const monthlyRegistrations = await usersCol().aggregate([
    { $match: { createdAt: { $gte: sixMonthsAgo } } },
    {
      $group: {
        _id: { year: { $year: '$createdAt' }, month: { $month: '$createdAt' } },
        users: { $sum: 1 },
      },
    },
    { $sort: { '_id.year': 1, '_id.month': 1 } },
  ]).toArray();

  // Category distribution (approved products per category)
  const categoryDistribution = await productsCol().aggregate([
    { $match: { status: 'approved' } },
    {
      $group: {
        _id: '$categoryId',
        categoryName: { $first: '$categoryName' },
        count: { $sum: 1 },
        sales: { $sum: '$totalSales' },
      },
    },
    { $sort: { count: -1 } },
    { $limit: 10 },
  ]).toArray();

  const recentOrders = await ordersCol()
    .find({})
    .sort({ createdAt: -1 })
    .limit(5)
    .project({
      _id: 1,
      total: 1,
      currency: 1,
      orderStatus: 1,
      payment: 1,
      createdAt: 1,
      buyerEmail: 1,
      buyerName: 1,
    })
    .toArray();

  return {
    users: userCounts || { buyer: 0, seller: 0, admin: 0, total: 0 },
    products: productCounts || { pending: 0, approved: 0, rejected: 0, archived: 0, total: 0 },
    pendingApplications,
    orders: {
      total: orderAgg?.totalOrders || 0,
      paid: orderAgg?.paidOrders || 0,
    },
    recentOrders: recentOrders.map((o) => ({
      _id: o._id,
      total: o.total,
      currency: o.currency,
      orderStatus: o.orderStatus,
      payment: o.payment,
      createdAt: o.createdAt,
      buyerEmail: o.buyerEmail,
      buyerName: o.buyerName,
    })),
    grossRevenue: orderAgg?.grossRevenue || 0,
    monthlyRevenue: monthlyRevenue.map((m) => ({ year: m._id.year, month: m._id.month, revenue: m.revenue, orders: m.orders })),
    monthlyRegistrations: monthlyRegistrations.map((m) => ({ year: m._id.year, month: m._id.month, users: m.users })),
    categoryDistribution: categoryDistribution.map((c) => ({
      categoryId: c._id,
      categoryName: c.categoryName || 'Unknown',
      count: c.count,
      sales: c.sales,
    })),
  };
}
