import 'dotenv/config';
import fs from 'node:fs/promises';
import mongodb from 'mongodb';
import { configureDns } from '../src/config/dns.js';
import { env } from '../src/config/env.js';

const { BSON, MongoClient } = mongodb;
const { EJSON } = BSON;
const categoryNames = ['UI Kits', 'Templates', 'Source Code', 'Graphics'];
const categoryPlaceholders = {
  CAT_UI: 'UI Kits',
  CAT_TEMPLATE: 'Templates',
  CAT_CODE: 'Source Code',
  CAT_GRAPHIC: 'Graphics',
};

async function main() {
  const email = process.argv[2]?.trim().toLowerCase();
  if (!email) throw new Error('Usage: node scripts/importProducts.js <seller-email>');

  const source = await fs.readFile(new URL('./products.json', import.meta.url), 'utf8');
  const productRows = JSON.parse(source);
  if (!Array.isArray(productRows) || productRows.length === 0) {
    throw new Error('scripts/products.json must contain a non-empty product array');
  }

  configureDns();
  const client = new MongoClient(env.MONGODB_URI);

  try {
    await client.connect();
    const db = client.db(env.DB_NAME);
    const users = db.collection('users');
    const categories = db.collection('categories');
    const products = db.collection('products');

    const seller = await users.findOne(
      { email },
      { projection: { _id: 1, name: 1, role: 1, status: 1 } },
    );
    if (!seller) throw new Error(`No user found for ${email}`);
    if (seller.role === 'admin') throw new Error('The selected user is an admin');
    if (seller.status !== 'active') throw new Error('The selected seller account is not active');
    if (!seller.name) throw new Error('The selected user has no name');

    const categoryDocs = await categories.find({ name: { $in: categoryNames } }).toArray();
    const categoryByName = new Map(categoryDocs.map((category) => [category.name, category]));
    for (const name of categoryNames) {
      const category = categoryByName.get(name);
      if (!category) throw new Error(`Required category not found: ${name}`);
      if (!category.isActive) throw new Error(`Required category is inactive: ${name}`);
    }

    const categoryByPlaceholder = Object.fromEntries(
      Object.entries(categoryPlaceholders).map(([placeholder, name]) => [
        placeholder,
        categoryByName.get(name),
      ]),
    );
    let ejsonSource = source.replaceAll('SELLER_ID', seller._id.toString());
    for (const [placeholder, category] of Object.entries(categoryByPlaceholder)) {
      ejsonSource = ejsonSource.replaceAll(placeholder, category._id.toString());
    }

    const importedProducts = EJSON.parse(ejsonSource);
    const operations = importedProducts.map((product) => {
      const category = categoryDocs.find(
        (candidate) => candidate._id.equals(product.categoryId),
      );
      if (!category) {
        throw new Error(`Product ${product.slug} references an unknown category`);
      }

      return {
        updateOne: {
          filter: { slug: product.slug },
          update: {
            $set: {
              ...product,
              sellerId: seller._id.toString(),
              sellerName: seller.name,
              categoryName: category.name,
              categorySlug: category.slug,
            },
          },
          upsert: true,
        },
      };
    });

    if (seller.role !== 'seller') {
      await users.updateOne({ _id: seller._id }, { $set: { role: 'seller' } });
    }

    const result = await products.bulkWrite(operations, { ordered: true });
    console.log(
      `Product import complete: ${result.upsertedCount} inserted, ${result.modifiedCount} updated, ${importedProducts.length} processed.`,
    );
  } finally {
    await client.close();
  }
}

main().catch((error) => {
  console.error('Product import failed:', error.message);
  process.exitCode = 1;
});
