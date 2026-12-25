import { getCollection } from '../../config/db.js';
import { ApiError } from '../../utils/ApiError.js';
import { toObjectId } from '../../utils/objectId.js';
import { slugify } from '../../utils/slugify.js';

const col = () => getCollection('categories');

async function ensureUniqueSlug(base, excludeId = null) {
  let slug = base;
  let n = 1;
  while (true) {
    const query = { slug };
    if (excludeId) query._id = { $ne: excludeId };
    const exists = await col().findOne(query, { projection: { _id: 1 } });
    if (!exists) return slug;
    n += 1;
    slug = `${base}-${n}`;
  }
}

export async function createCategory(payload) {
  const name = payload.name.trim();
  const baseSlug = slugify(name);
  if (!baseSlug) throw new ApiError(400, 'Category name produces an invalid slug');
  const slug = await ensureUniqueSlug(baseSlug);
  const doc = {
    name,
    slug,
    isActive: payload.isActive !== false,
    createdAt: new Date(),
    updatedAt: new Date(),
  };
  const result = await col().insertOne(doc);
  return { ...doc, _id: result.insertedId };
}

export async function listCategories() {
  return col().find({ isActive: true }).sort({ name: 1 }).toArray();
}

export async function listAllCategories() {
  return col().find({}).sort({ createdAt: -1 }).toArray();
}

export async function updateCategory(id, payload) {
  const _id = toObjectId(id, 'category ID');
  const existing = await col().findOne({ _id });
  if (!existing) throw new ApiError(404, 'Category not found');

  const update = { updatedAt: new Date() };
  if (payload.name !== undefined) {
    const name = payload.name.trim();
    const baseSlug = slugify(name);
    if (!baseSlug) throw new ApiError(400, 'Category name produces an invalid slug');
    update.name = name;
    update.slug = await ensureUniqueSlug(baseSlug, _id);
  }
  if (payload.isActive !== undefined) update.isActive = payload.isActive;

  await col().updateOne({ _id }, { $set: update });
  return col().findOne({ _id });
}

export async function getCategoryById(id) {
  const _id = toObjectId(id, 'category ID');
  const cat = await col().findOne({ _id });
  if (!cat) throw new ApiError(404, 'Category not found');
  return cat;
}
