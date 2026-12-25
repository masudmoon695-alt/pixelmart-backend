import 'dotenv/config';
import { MongoClient } from 'mongodb';
import { betterAuth } from 'better-auth';
import { mongodbAdapter } from '@better-auth/mongo-adapter';
import { ObjectId } from 'mongodb';
import { env } from '../src/config/env.js';
import { configureDns } from '../src/config/dns.js';

const CATEGORIES = [
  { name: 'UI Kits', slug: 'ui-kits' },
  { name: 'Templates', slug: 'templates' },
  { name: 'Source Code', slug: 'source-code' },
  { name: 'Graphics', slug: 'graphics' },
  { name: 'Illustrations', slug: 'illustrations' },
  { name: 'E-books', slug: 'e-books' },
  { name: 'Slide Templates', slug: 'slide-templates' },
];

function buildAuth(db, client) {
  return betterAuth({
    appName: 'PixelMart',
    baseURL: env.BETTER_AUTH_URL,
    basePath: '/api/auth',
    secret: env.BETTER_AUTH_SECRET,
    trustedOrigins: [env.CLIENT_URL],
    database: mongodbAdapter(db, { client }),
    advanced: {
      database: {
        generateId: () => new ObjectId().toString(),
      },
    },
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 6,
      autoSignIn: false,
    },
    user: {
      modelName: 'users',
      additionalFields: {
        role: { type: ['buyer', 'seller', 'admin'], required: false, defaultValue: 'buyer', input: false },
        status: { type: ['active', 'blocked'], required: false, defaultValue: 'active', input: false },
        phone: { type: 'string', required: false, input: false },
        bio: { type: 'string', required: false, input: false },
        wishlist: { type: 'string[]', required: false, defaultValue: [], input: false },
      },
    },
  });
}

async function seedCategories(db) {
  const col = db.collection('categories');
  for (const cat of CATEGORIES) {
    const existing = await col.findOne({ slug: cat.slug });
    if (existing) {
      await col.updateOne(
        { _id: existing._id },
        { $set: { name: cat.name, isActive: true, updatedAt: new Date() } },
      );
      console.log(`- category exists: ${cat.slug} (updated)`);
    } else {
      await col.insertOne({
        name: cat.name,
        slug: cat.slug,
        isActive: true,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      console.log(`- category created: ${cat.slug}`);
    }
  }
}

async function seedAdmin(db, client) {
  const adminEmail = (env.ADMIN_EMAIL || '').trim().toLowerCase();
  const adminPassword = env.ADMIN_PASSWORD || '';

  if (!adminEmail || !adminPassword) {
    console.log('- ADMIN_EMAIL/ADMIN_PASSWORD not set; skipping admin seed.');
    return;
  }

  const users = db.collection('users');
  const existing = await users.findOne({ email: adminEmail });

  if (existing) {
    await users.updateOne(
      { _id: existing._id },
      { $set: { role: 'admin', status: 'active', updatedAt: new Date() } },
    );
    console.log(`- admin user exists: ${adminEmail} (ensured role=admin, status=active)`);
    return;
  }

  // Create via Better Auth so password is hashed correctly.
  const auth = buildAuth(db, client);
  try {
    const res = await auth.api.signUpEmail({
      body: {
        name: 'PixelMart Admin',
        email: adminEmail,
        password: adminPassword,
        image: 'https://ui-avatars.com/api/?name=PixelMart+Admin&background=111827&color=fff',
      },
    });

    const createdId = res?.user?.id || res?.user?._id;
    if (createdId) {
      // Promote to admin and mark active (server-owned fields).
      // Handle both string and ObjectId id forms.
      const { ObjectId } = await import('mongodb');
      const ors = [{ id: String(createdId) }, { _id: String(createdId) }];
      if (ObjectId.isValid(String(createdId)) && String(new ObjectId(String(createdId))) === String(createdId)) {
        ors.push({ _id: new ObjectId(String(createdId)) });
      }
      await users.updateOne(
        { $or: ors },
        { $set: { role: 'admin', status: 'active', updatedAt: new Date() } },
      );
    } else {
      // Fallback: locate by email and promote.
      await users.updateOne(
        { email: adminEmail },
        { $set: { role: 'admin', status: 'active', updatedAt: new Date() } },
      );
    }

    console.log(`- admin user created: ${adminEmail}`);
  } catch (err) {
    // If it already exists (race or different id form), just promote.
    const msg = err?.message || String(err);
    if (msg.toLowerCase().includes('already') || msg.toLowerCase().includes('exists')) {
      await users.updateOne({ email: adminEmail }, { $set: { role: 'admin', status: 'active', updatedAt: new Date() } });
      console.log(`- admin user already existed: ${adminEmail} (ensured admin role)`);
      return;
    }
    throw err;
  }
}

async function run() {
  configureDns();
  const client = new MongoClient(env.MONGODB_URI);
  await client.connect();
  const db = client.db(env.DB_NAME);
  console.log(`Connected. Seeding DB: ${env.DB_NAME}`);

  await seedCategories(db);
  await seedAdmin(db, client);

  await client.close();
  console.log('Seed complete.');
}

run().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
