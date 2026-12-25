// Usage: node --env-file=.env scripts/seedProducts.js seller@example.com
import { MongoClient } from 'mongodb';

// Replace with your own image links (for example from ImgBB)
const IMAGE = 'https://i.ibb.co/your-image-id/preview.png';

// [name, category, price in USD, discount price or null, file type, tags]
const items = [
  ['Orbit Admin Dashboard', 'Website Templates', 29, 19, 'zip', ['nextjs', 'dashboard']],
  ['Harbor Agency Landing Page', 'Website Templates', 18, null, 'zip', ['html', 'landing']],
  ['Pulse Mobile UI Kit', 'UI Kits', 24, 16, 'zip', ['figma', 'mobile']],
  ['Express Auth Starter', 'Source Code', 15, null, 'zip', ['express', 'jwt']],
  ['Monsoon Illustration Pack', 'Illustrations', 12, 9, 'zip', ['svg', 'illustration']],
  ['Line Icon Set', 'Graphics', 8, null, 'zip', ['icons', 'svg']],
  ['Freelancer Handbook', 'E-books', 10, 7, 'pdf', ['freelancing', 'ebook']],
  ['Startup Pitch Deck', 'Presentation Templates', 14, null, 'zip', ['pptx', 'pitch']],
];

const slugify = (text) =>
  text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const email = process.argv[2]?.toLowerCase();
if (!email) throw new Error('Give the seller email as an argument');

const client = new MongoClient(process.env.MONGODB_URI);

try {
  const db = client.db(process.env.DB_NAME);
  // The account must already be registered; it becomes a seller if it is a buyer
  const users = db.collection('users');
  const seller = await users.findOne({ email });
  if (!seller) throw new Error(`Register ${email} first (database: ${db.databaseName})`);
  if (seller.role === 'admin') throw new Error('Use a non-admin account');
  if (seller.role !== 'seller') await users.updateOne({ _id: seller._id }, { $set: { role: 'seller' } });

  for (const [name, categoryName, price, discount, fileType, tags] of items) {
    const categorySlug = slugify(categoryName);
    const category = await db.collection('categories').findOneAndUpdate(
      { slug: categorySlug },
      { $setOnInsert: { name: categoryName, slug: categorySlug, isActive: true } },
      { upsert: true, returnDocument: 'after' },
    );

    // Placeholder file: downloading these demo products will not work
    const file = { publicId: `demo/sample.${fileType}`, originalName: `sample.${fileType}` };
    const now = new Date();

    // $setOnInsert: running the script again changes nothing
    await db.collection('products').updateOne(
      { slug: slugify(name) },
      {
        $setOnInsert: {
          sellerId: seller._id,
          sellerName: seller.name,
          sellerBlocked: false,
          name,
          slug: slugify(name),
          categoryId: category._id,
          shortDescription: `${name} for your next project.`,
          description: `${name} is a demo listing in the ${categoryName} category.`,
          thumbnail: IMAGE,
          previewImages: [IMAGE],
          file,
          fileType,
          fileSize: 1024,
          price: price * 100,
          discountPrice: discount ? discount * 100 : null,
          tags,
          status: 'approved',
          rejectionReason: null,
          totalSales: 0,
          ratingAvg: 0,
          ratingCount: 0,
          createdAt: now,
          updatedAt: now,
        },
      },
      { upsert: true },
    );
    console.log('OK', name);
  }
} finally {
  await client.close();
}
