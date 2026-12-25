import 'dotenv/config';
import { MongoClient } from 'mongodb';
import { env } from '../src/config/env.js';
import { configureDns } from '../src/config/dns.js';

async function run() {
  configureDns();
  const client = new MongoClient(env.MONGODB_URI);
  await client.connect();
  const db = client.db(env.DB_NAME);

  console.log(`Connected. Creating indexes in DB: ${env.DB_NAME}`);

  const results = [];

  // users (Better Auth creates the unique users_email_uidx index itself)
  results.push(await db.collection('users').createIndex({ role: 1, status: 1 }, { name: 'users_role_status' }));

  // products
  results.push(await db.collection('products').createIndex({ slug: 1 }, { unique: true, name: 'products_slug_unique' }));
  results.push(await db.collection('products').createIndex({ status: 1, createdAt: -1 }, { name: 'products_status_createdAt' }));
  results.push(await db.collection('products').createIndex({ status: 1, categoryId: 1, price: 1 }, { name: 'products_status_category_price' }));
  results.push(await db.collection('products').createIndex({ status: 1, totalSales: -1 }, { name: 'products_status_totalSales' }));
  results.push(await db.collection('products').createIndex({ sellerId: 1, status: 1 }, { name: 'products_sellerId_status' }));

  // orders
  results.push(await db.collection('orders').createIndex({ buyerId: 1, createdAt: -1 }, { name: 'orders_buyerId_createdAt' }));
  results.push(await db.collection('orders').createIndex({ 'items.sellerId': 1, paidAt: -1 }, { name: 'orders_itemsSellerId_paidAt' }));
  results.push(await db.collection('orders').createIndex({ 'payment.sessionId': 1 }, { unique: true, sparse: true, name: 'orders_payment_sessionId_unique' }));
  results.push(await db.collection('orders').createIndex({ 'payment.transactionId': 1 }, { name: 'orders_payment_transactionId' }));
  results.push(await db.collection('orders').createIndex({ buyerEmail: 1 }, { name: 'orders_buyerEmail' }));

  // reviews
  results.push(await db.collection('reviews').createIndex({ productId: 1, buyerId: 1 }, { unique: true, name: 'reviews_productId_buyerId_unique' }));
  results.push(await db.collection('reviews').createIndex({ sellerId: 1 }, { name: 'reviews_sellerId' }));

  // sellerApplications
  results.push(await db.collection('sellerApplications').createIndex({ userId: 1 }, { unique: true, name: 'sellerApplications_userId_unique' }));
  results.push(await db.collection('sellerApplications').createIndex({ status: 1 }, { name: 'sellerApplications_status' }));

  // categories
  results.push(await db.collection('categories').createIndex({ slug: 1 }, { unique: true, name: 'categories_slug_unique' }));

  for (const name of results) {
    console.log(`- ensured index: ${name}`);
  }

  await client.close();
  console.log('Done.');
}

run().catch((err) => {
  console.error('Index creation failed:', err);
  process.exit(1);
});
