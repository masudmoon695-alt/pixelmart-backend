import { ObjectId } from 'mongodb';
import { getCollection, getClient } from '../../config/db.js';
import { ApiError } from '../../utils/ApiError.js';
import { toUserId } from '../../utils/objectId.js';
import { getPagination, buildMeta } from '../../utils/pagination.js';
import { escapeRegex } from '../../utils/slugify.js';

const usersCol = () => getCollection('users');
const sessionsCol = () => getCollection('session');
const productsCol = () => getCollection('products');

function publicUser(user) {
  if (!user) return null;
  return {
    _id: user._id,
    name: user.name,
    email: user.email,
    image: user.image || null,
    role: user.role || 'buyer',
    status: user.status || 'active',
    phone: user.phone || '',
    bio: user.bio || '',
    wishlist: Array.isArray(user.wishlist) ? user.wishlist : [],
    createdAt: user.createdAt || null,
    updatedAt: user.updatedAt || null,
  };
}

export function sanitizeUser(user) {
  return publicUser(user);
}

export async function getMe(userId) {
  const _id = toUserId(userId, 'user ID');
  const user = await usersCol().findOne({ _id });
  if (!user) throw new ApiError(404, 'User not found');
  return publicUser(user);
}

export async function updateMe(userId, payload) {
  const _id = toUserId(userId, 'user ID');
  const allowed = ['name', 'image', 'phone', 'bio'];
  const update = {};
  for (const key of allowed) {
    if (payload[key] !== undefined) update[key] = payload[key];
  }
  if (Object.keys(update).length === 0) {
    throw new ApiError(400, 'No valid fields to update');
  }
  update.updatedAt = new Date();

  const result = await usersCol().findOneAndUpdate(
    { _id },
    { $set: update },
    { returnDocument: 'after' },
  );
  const user = result?.value ?? result;
  if (!user) throw new ApiError(404, 'User not found');
  return publicUser(user);
}

export async function listUsers(query) {
  const { page, limit, skip } = getPagination(query);
  const filter = {};
  if (query.role) filter.role = query.role;
  if (query.status) filter.status = query.status;
  if (query.search) {
    const rx = new RegExp(escapeRegex(query.search.trim()), 'i');
    filter.$or = [{ name: rx }, { email: rx }];
  }

  const [items, total] = await Promise.all([
    usersCol()
      .find(filter, { projection: { name: 1, email: 1, image: 1, role: 1, status: 1, phone: 1, bio: 1, createdAt: 1, updatedAt: 1 } })
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .toArray(),
    usersCol().countDocuments(filter),
  ]);

  return { items: items.map(publicUser), meta: buildMeta(total, page, limit) };
}

export async function getUserById(id) {
  const _id = toUserId(id, 'user ID');
  const user = await usersCol().findOne({ _id }, {
    projection: { name: 1, email: 1, image: 1, role: 1, status: 1, phone: 1, bio: 1, createdAt: 1, updatedAt: 1 },
  });
  if (!user) throw new ApiError(404, 'User not found');
  return publicUser(user);
}

async function ensureNotOnlyActiveAdmin(userId, nextRoleOrStatus) {
  // nextRoleOrStatus: { role } or { status }
  const _id = toUserId(userId, 'user ID');
  const target = await usersCol().findOne({ _id }, { projection: { role: 1, status: 1 } });
  if (!target) throw new ApiError(404, 'User not found');

  const isCurrentlyActiveAdmin = target.role === 'admin' && target.status === 'active';
  if (!isCurrentlyActiveAdmin) return target;

  const willRemainActiveAdmin =
    (nextRoleOrStatus.role ?? target.role) === 'admin' &&
    (nextRoleOrStatus.status ?? target.status) === 'active';

  if (willRemainActiveAdmin) return target;

  const otherActiveAdmins = await usersCol().countDocuments({
    _id: { $ne: _id },
    role: 'admin',
    status: 'active',
  });
  if (otherActiveAdmins === 0) {
    throw new ApiError(409, 'Cannot block or demote the only active admin.');
  }
  return target;
}

function buildSessionUserIdFilter(userId) {
  // Better Auth session documents store userId as string (the user id). Also be safe.
  const id = String(userId);
  const ors = [{ userId: id }];
  if (ObjectId.isValid(id) && String(new ObjectId(id)) === id) {
    ors.push({ userId: new ObjectId(id) });
  }
  return { $or: ors };
}

async function deleteUserSessions(userId) {
  await sessionsCol().deleteMany(buildSessionUserIdFilter(userId));
}

export async function updateUserRole(id, role, actorId) {
  const _id = toUserId(id, 'user ID');
  if (String(_id) === String(actorId) && role !== 'admin') {
    // prevent admin from demoting themselves accidentally when they are the only admin;
    // ensureNotOnlyActiveAdmin will also catch, but give clear message.
  }

  const existing = await ensureNotOnlyActiveAdmin(id, { role });

  if (String(existing._id) === String(actorId) && role !== 'admin') {
    // Allow only if another active admin exists (checked above).
  }

  const result = await usersCol().findOneAndUpdate(
    { _id },
    { $set: { role, updatedAt: new Date() } },
    { returnDocument: 'after' },
  );
  const user = result?.value ?? result;
  if (!user) throw new ApiError(404, 'User not found');

  // If demoted from seller, keep products but mark sellerBlocked? No spec says that.
  // But if demoted/blocked affects seller visibility, blocking case handles sellerBlocked.
  return publicUser(user);
}

export async function updateUserStatus(id, status, actorId) {
  const _id = toUserId(id, 'user ID');
  const existing = await ensureNotOnlyActiveAdmin(id, { status });

  if (String(existing._id) === String(actorId) && status === 'blocked') {
    throw new ApiError(400, 'You cannot block your own account.');
  }

  // Use transaction when supported; fallback to sequential for standalone mongo.
  const client = getClient();
  let usedTransaction = false;
  if (client && typeof client.startSession === 'function') {
    const mongoSession = client.startSession();
    try {
      await mongoSession.withTransaction(async () => {
        await usersCol().updateOne(
          { _id },
          { $set: { status, updatedAt: new Date() } },
          { session: mongoSession },
        );
        // Reflect seller blocked state on their products so public listing hides them.
        await productsCol().updateMany(
          { sellerId: _id },
          { $set: { sellerBlocked: status === 'blocked', updatedAt: new Date() } },
          { session: mongoSession },
        );
      });
      usedTransaction = true;
    } catch (err) {
      // If transactions not supported (standalone), fall back.
      const msg = String(err?.message || '');
      if (msg.includes('Transaction numbers are only allowed') || msg.includes('replica set') || err?.codeName === 'IllegalOperation') {
        usedTransaction = false;
      } else {
        throw err;
      }
    } finally {
      await mongoSession.endSession();
    }
  }

  if (!usedTransaction) {
    await usersCol().updateOne({ _id }, { $set: { status, updatedAt: new Date() } });
    await productsCol().updateMany(
      { sellerId: _id },
      { $set: { sellerBlocked: status === 'blocked', updatedAt: new Date() } },
    );
  }

  if (status === 'blocked') {
    await deleteUserSessions(String(_id));
    // Also try deleting by the raw id form stored in Better Auth (string id field)
    const userDoc = await usersCol().findOne({ _id }, { projection: { id: 1 } });
    if (userDoc?.id && String(userDoc.id) !== String(_id)) {
      await deleteUserSessions(String(userDoc.id));
    }
  }

  const updated = await usersCol().findOne({ _id });
  if (!updated) throw new ApiError(404, 'User not found');
  return publicUser(updated);
}
