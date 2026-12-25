import { createRemoteJWKSet, jwtVerify } from 'jose';
import { ObjectId } from 'mongodb';
import { env } from '../config/env.js';
import { getDB } from '../config/db.js';
import { ApiError } from '../utils/ApiError.js';

let jwks;

function getJWKS() {
  if (!jwks) {
    jwks = createRemoteJWKSet(new URL(`${env.SERVER_URL}/api/auth/jwks`));
  }
  return jwks;
}

function buildUserIdFilter(sub) {
  const id = String(sub);
  const ors = [{ id }, { _id: id }];
  if (ObjectId.isValid(id) && String(new ObjectId(id)) === id) {
    ors.push({ _id: new ObjectId(id) });
  }
  return { $or: ors };
}

async function loadUserBySub(sub) {
  const db = getDB();
  return db.collection('users').findOne(buildUserIdFilter(sub), {
    projection: {
      name: 1,
      email: 1,
      image: 1,
      role: 1,
      status: 1,
      phone: 1,
      bio: 1,
      wishlist: 1,
      createdAt: 1,
    },
  });
}

export async function verifyToken(req, _res, next) {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new ApiError(401, 'Authentication required. Please provide a valid token.');
    }

    const token = authHeader.slice(7).trim();
    if (!token) {
      throw new ApiError(401, 'Authentication required. Please provide a valid token.');
    }

    let payload;
    try {
      const verified = await jwtVerify(token, getJWKS(), {
        issuer: env.BETTER_AUTH_URL,
        audience: env.BETTER_AUTH_URL,
      });
      payload = verified.payload;
    } catch (err) {
      if (err?.code === 'ERR_JWT_EXPIRED') {
        throw new ApiError(401, 'Your session token has expired. Please sign in again.');
      }
      throw new ApiError(401, 'Invalid or malformed token.');
    }

    const sub = payload?.sub;
    if (!sub) {
      throw new ApiError(401, 'Invalid token payload.');
    }

    const user = await loadUserBySub(sub);
    if (!user) {
      throw new ApiError(401, 'User not found for this token.');
    }

    // Revoke check: if the JWT carries a sessionToken, ensure that session
    // still exists (sign-out deletes it). This makes sign-out take effect
    // immediately instead of waiting for the JWT to expire.
    const sessionToken = payload?.sessionToken;
    if (typeof sessionToken === 'string' && sessionToken) {
      const session = await getDB().collection('session').findOne({ token: sessionToken });
      if (!session) {
        throw new ApiError(401, 'Your session has ended. Please sign in again.');
      }
    }

    // Blocked users get 403 on every protected action (per spec).
    if (user.status === 'blocked') {
      throw new ApiError(403, 'Your account has been blocked. Please contact support.');
    }

    req.auth = {
      id: String(user._id),
      userId: String(user._id),
      role: user.role || 'buyer',
      status: user.status || 'active',
      email: user.email,
      name: user.name,
      image: user.image || null,
    };
    req.dbUser = user;

    next();
  } catch (err) {
    next(err);
  }
}

export function requireRole(...roles) {
  return (req, _res, next) => {
    if (!req.auth) {
      return next(new ApiError(401, 'Authentication required.'));
    }
    if (!roles.includes(req.auth.role)) {
      return next(new ApiError(403, 'You do not have permission to perform this action.'));
    }
    return next();
  };
}

export const verifyAdmin = [verifyToken, requireRole('admin')];
export const verifySeller = [verifyToken, requireRole('seller')];
export const verifyBuyer = [verifyToken, requireRole('buyer')];
