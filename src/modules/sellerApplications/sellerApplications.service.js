import { getCollection, getDB, getClient } from '../../config/db.js';
import { ApiError } from '../../utils/ApiError.js';
import { toObjectId, toUserId } from '../../utils/objectId.js';
import { getPagination, buildMeta } from '../../utils/pagination.js';

const col = () => getCollection('sellerApplications');
const usersCol = () => getCollection('users');
const sessionsCol = () => getCollection('session');

function normalize(doc) {
  if (!doc) return null;
  return { ...doc, _id: doc._id };
}

export async function createApplication(userId, payload) {
  const _userId = toUserId(userId, 'user ID');
  const user = await usersCol().findOne({ _id: _userId }, { projection: { role: 1, status: 1 } });
  if (!user) throw new ApiError(404, 'User not found');
  if (user.status === 'blocked') throw new ApiError(403, 'Blocked users cannot apply');
  if (user.role === 'seller') throw new ApiError(409, 'You are already a seller');
  if (user.role === 'admin') throw new ApiError(400, 'Admins cannot apply as sellers');

  const existing = await col().findOne({ userId: _userId });
  if (existing) {
    if (existing.status === 'pending') {
      throw new ApiError(409, 'You already have a pending seller application');
    }
    if (existing.status === 'approved') {
      throw new ApiError(409, 'Your seller application has already been approved');
    }
    // rejected: allow resubmit by updating the existing application
    const update = {
      storeName: payload.storeName.trim(),
      storeDescription: payload.storeDescription.trim(),
      contact: payload.contact.trim(),
      portfolioUrl: payload.portfolioUrl.trim(),
      status: 'pending',
      rejectionReason: null,
      reviewedBy: null,
      reviewedAt: null,
      updatedAt: new Date(),
      resubmittedAt: new Date(),
    };
    await col().updateOne({ _id: existing._id }, { $set: update });
    const updated = await col().findOne({ _id: existing._id });
    return { application: normalize(updated), resubmitted: true };
  }

  const doc = {
    userId: _userId,
    storeName: payload.storeName.trim(),
    storeDescription: payload.storeDescription.trim(),
    contact: payload.contact.trim(),
    portfolioUrl: payload.portfolioUrl.trim(),
    status: 'pending',
    rejectionReason: null,
    reviewedBy: null,
    reviewedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };
  const result = await col().insertOne(doc);
  return { application: { ...doc, _id: result.insertedId }, resubmitted: false };
}

export async function getMyApplication(userId) {
  const _userId = toUserId(userId, 'user ID');
  const app = await col().findOne({ userId: _userId });
  return normalize(app);
}

export async function listApplications(query) {
  const { page, limit, skip } = getPagination(query);
  const filter = {};
  if (query.status && ['pending', 'approved', 'rejected'].includes(query.status)) {
    filter.status = query.status;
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
            $lookup: {
              from: 'users',
              localField: 'userId',
              foreignField: '_id',
              as: 'user',
            },
          },
          { $addFields: { user: { $first: '$user' } } },
          {
            $project: {
              storeName: 1,
              storeDescription: 1,
              contact: 1,
              portfolioUrl: 1,
              status: 1,
              rejectionReason: 1,
              reviewedBy: 1,
              reviewedAt: 1,
              createdAt: 1,
              updatedAt: 1,
              resubmittedAt: 1,
              userId: 1,
              'user._id': 1,
              'user.name': 1,
              'user.email': 1,
              'user.image': 1,
              'user.role': 1,
              'user.status': 1,
            },
          },
        ],
        total: [{ $count: 'count' }],
      },
    },
  ];

  const [result] = await col().aggregate(pipeline).toArray();
  const items = result?.items || [];
  const total = result?.total?.[0]?.count || 0;
  return { items, meta: buildMeta(total, page, limit) };
}

export async function reviewApplication(id, adminId, payload) {
  const _id = toObjectId(id, 'application ID');
  const _adminId = toUserId(adminId, 'admin ID');

  const appDoc = await col().findOne({ _id });
  if (!appDoc) throw new ApiError(404, 'Seller application not found');
  if (appDoc.status !== 'pending') {
    throw new ApiError(409, `This application has already been ${appDoc.status}`);
  }

  const applicant = await usersCol().findOne({ _id: appDoc.userId }, { projection: { role: 1, status: 1 } });
  if (!applicant) throw new ApiError(404, 'Applicant user not found');
  if (applicant.status === 'blocked') throw new ApiError(409, 'Cannot review an application for a blocked user');

  const now = new Date();

  if (payload.status === 'rejected') {
    await col().updateOne(
      { _id, status: 'pending' },
      {
        $set: {
          status: 'rejected',
          rejectionReason: payload.rejectionReason.trim(),
          reviewedBy: _adminId,
          reviewedAt: now,
          updatedAt: now,
        },
      },
    );
    const updated = await col().findOne({ _id });
    return normalize(updated);
  }

  // Approve: set role seller and update application in one transaction (with fallback).
  const client = getClient();
  let usedTransaction = false;
  if (client && typeof client.startSession === 'function') {
    const session = client.startSession();
    try {
      await session.withTransaction(async () => {
        const appRes = await col().updateOne(
          { _id, status: 'pending' },
          {
            $set: {
              status: 'approved',
              rejectionReason: null,
              reviewedBy: _adminId,
              reviewedAt: now,
              updatedAt: now,
            },
          },
          { session },
        );
        if (appRes.matchedCount === 0) {
          throw new ApiError(409, 'Application is no longer pending');
        }
        await usersCol().updateOne(
          { _id: appDoc.userId },
          { $set: { role: 'seller', updatedAt: now } },
          { session },
        );
      });
      usedTransaction = true;
    } catch (err) {
      const msg = String(err?.message || '');
      if (msg.includes('Transaction numbers are only allowed') || msg.includes('replica set') || err?.codeName === 'IllegalOperation') {
        usedTransaction = false;
      } else {
        throw err;
      }
    } finally {
      await session.endSession();
    }
  }

  if (!usedTransaction) {
    const appRes = await col().updateOne(
      { _id, status: 'pending' },
      {
        $set: {
          status: 'approved',
          rejectionReason: null,
          reviewedBy: _adminId,
          reviewedAt: now,
          updatedAt: now,
        },
      },
    );
    if (appRes.matchedCount === 0) throw new ApiError(409, 'Application is no longer pending');
    await usersCol().updateOne({ _id: appDoc.userId }, { $set: { role: 'seller', updatedAt: now } });
  }

  const updated = await col().findOne({ _id });
  return normalize(updated);
}
