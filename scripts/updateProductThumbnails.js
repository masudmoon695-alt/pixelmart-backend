import { connectDB, getDB } from '../src/config/db.js';

const APPLY = process.argv.includes('--apply');

const THUMBNAILS = {
  'lumen-saas-ui-kit': 'https://images.unsplash.com/photo-1551288049-bebda4e38f71?auto=format&fit=crop&w=800&h=600&q=80',
  'tidal-banking-app-kit': 'https://images.unsplash.com/photo-1563986768609-322da13575f3?auto=format&fit=crop&w=800&h=600&q=80',
  'fern-food-delivery-kit': 'https://images.unsplash.com/photo-1504674900247-0877df9cc836?auto=format&fit=crop&w=800&h=600&q=80',
  'atlas-travel-app-kit': 'https://images.unsplash.com/photo-1488646953014-85cb44e25828?auto=format&fit=crop&w=800&h=600&q=80',
  'quartz-fitness-ui-kit': 'https://images.unsplash.com/photo-1534438327276-14e5300c3a48?auto=format&fit=crop&w=800&h=600&q=80',
  'cedar-restaurant-website': 'https://images.unsplash.com/photo-1517248135467-4c7edcad34c4?auto=format&fit=crop&w=800&h=600&q=80',
  'beacon-startup-landing': 'https://images.unsplash.com/photo-1522071820081-009f0129c71c?auto=format&fit=crop&w=800&h=600&q=80',
  'maple-blog-theme': 'https://images.unsplash.com/photo-1499750310107-5fef28a66643?auto=format&fit=crop&w=800&h=600&q=80',
  'summit-course-website': 'https://images.unsplash.com/photo-1523240795612-9a054b0db644?auto=format&fit=crop&w=800&h=600&q=80',
  'coral-fashion-storefront': 'https://images.unsplash.com/photo-1445205170230-053b83016050?auto=format&fit=crop&w=800&h=600&q=80',
  'next-blog-starter': 'https://images.unsplash.com/photo-1461749280684-dccba630e2f6?auto=format&fit=crop&w=800&h=600&q=80',
  'react-kanban-board': 'https://images.unsplash.com/photo-1507925921958-8a62f3d1a50d?auto=format&fit=crop&w=800&h=600&q=80',
  'node-invoice-api': 'https://images.unsplash.com/photo-1554224155-6726b3ff858f?auto=format&fit=crop&w=800&h=600&q=80',
  'tailwind-admin-boilerplate': 'https://images.unsplash.com/photo-1555066931-4365d14bab8c?auto=format&fit=crop&w=800&h=600&q=80',
  'express-chat-server': 'https://images.unsplash.com/photo-1611606063065-ee7946f0787a?auto=format&fit=crop&w=800&h=600&q=80',
  'bloom-flower-vectors': 'https://images.unsplash.com/photo-1490750967868-88aa4486c946?auto=format&fit=crop&w=800&h=600&q=80',
  'retro-badge-pack': 'https://images.unsplash.com/photo-1626785774573-4b799315345d?auto=format&fit=crop&w=800&h=600&q=80',
  'gradient-poster-set': 'https://images.unsplash.com/photo-1579546929518-9e396f3cc809?auto=format&fit=crop&w=800&h=600&q=80',
  'hand-drawn-doodles': 'https://images.unsplash.com/photo-1513364776144-60967b0f800f?auto=format&fit=crop&w=800&h=600&q=80',
  'isometric-office-pack': 'https://images.unsplash.com/photo-1497215728101-856f4ea42174?auto=format&fit=crop&w=800&h=600&q=80',
  'pulse-mobile-ui-kit': 'https://images.unsplash.com/photo-1512941937669-90a1b58e7e9c?auto=format&fit=crop&w=800&h=600&q=80',
};

async function run() {
  await connectDB();
  const db = getDB();
  const products = db.collection('products');

  const slugs = Object.keys(THUMBNAILS);
  const docs = await products
    .find({ slug: { $in: slugs } }, { projection: { _id: 1, name: 1, slug: 1, thumbnail: 1 } })
    .sort({ slug: 1 })
    .toArray();

  console.log(`Mapped products: ${slugs.length}`);
  console.log(`Found in DB: ${docs.length}`);
  for (const doc of docs) {
    console.log(`- ${doc.slug}`);
    console.log(`  from: ${doc.thumbnail}`);
    console.log(`  to:   ${THUMBNAILS[doc.slug]}`);
  }

  const missing = slugs.filter((s) => !docs.some((d) => d.slug === s));
  if (missing.length) console.log(`Missing slugs: ${missing.join(', ')}`);

  if (!APPLY) {
    console.log('Dry run only. Re-run with --apply to update these products.');
    process.exit(0);
  }

  let updated = 0;
  const now = new Date();
  for (const doc of docs) {
    const next = THUMBNAILS[doc.slug];
    if (!next) continue;
    const res = await products.updateOne(
      { _id: doc._id },
      {
        $set: {
          thumbnail: next,
          previewImages: [next],
          updatedAt: now,
        },
      },
    );
    if (res.modifiedCount === 1) updated += 1;
  }

  console.log(`Updated products: ${updated}`);
  process.exit(0);
}

run().catch((err) => {
  console.error('Thumbnail update failed:', err?.message || err);
  process.exit(1);
});
