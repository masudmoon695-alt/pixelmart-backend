import { betterAuth } from 'better-auth';
import { mongodbAdapter } from '@better-auth/mongo-adapter';
import { jwt } from 'better-auth/plugins';
import { createAuthMiddleware, APIError } from 'better-auth/api';
import { ObjectId } from 'mongodb';
import { env } from '../config/env.js';
import { getClient, getDB } from '../config/db.js';

const PASSWORD_RULE = /^(?=.*[a-z])(?=.*[A-Z]).{6,}$/;

function userIdFilter(id) {
  // Better Auth stores user IDs as strings in session.userId; our DB may store as string or ObjectId.
  const ors = [{ id: String(id) }];
  if (ObjectId.isValid(String(id)) && String(new ObjectId(String(id))) === String(id)) {
    ors.push({ _id: new ObjectId(String(id)) });
    ors.push({ _id: String(id) });
  } else {
    ors.push({ _id: String(id) });
  }
  return { $or: ors };
}

export function createAuth() {
  const client = getClient();
  const db = getDB();

  return betterAuth({
    appName: 'PixelMart',
    // Client origin: Next.js proxies /api/auth/* to this server, so auth callbacks
    // and cookie/redirect URLs must point at the client-facing origin.
    baseURL: env.BETTER_AUTH_URL,
    basePath: '/api/auth',
    secret: env.BETTER_AUTH_SECRET,
    trustedOrigins: [env.CLIENT_URL],
    database: mongodbAdapter(db, { client }),
    // Store all IDs as 24-char hex strings so our app collections and $lookup
    // aggregations use the same type as Better Auth's string JWT `sub`.
    advanced: {
      database: {
        generateId: () => new ObjectId().toString(),
      },
    },
    // Keep session validation DB-backed so blocking a user takes effect immediately.
    session: {
      cookieCache: {
        enabled: false,
      },
    },
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 6,
      maxPasswordLength: 128,
      autoSignIn: true,
    },
    socialProviders: env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET
      ? {
          google: {
            clientId: env.GOOGLE_CLIENT_ID,
            clientSecret: env.GOOGLE_CLIENT_SECRET,
          },
        }
      : {},
    user: {
      modelName: 'users',
      additionalFields: {
        role: {
          type: ['buyer', 'seller', 'admin'],
          required: false,
          defaultValue: 'buyer',
          input: false,
          returned: true,
        },
        status: {
          type: ['active', 'blocked'],
          required: false,
          defaultValue: 'active',
          input: false,
          returned: true,
        },
        phone: {
          type: 'string',
          required: false,
          input: false,
          returned: true,
        },
        bio: {
          type: 'string',
          required: false,
          input: false,
          returned: true,
        },
        wishlist: {
          type: 'string[]',
          required: false,
          defaultValue: [],
          input: false,
          returned: true,
        },
      },
    },
    databaseHooks: {
      user: {
        create: {
          before: async (user) => {
            // Ensure server-owned defaults are applied explicitly on sign-up (email & OAuth).
            return {
              data: {
                ...user,
                role: 'buyer',
                status: 'active',
                wishlist: Array.isArray(user.wishlist) ? user.wishlist : [],
              },
            };
          },
        },
      },
      session: {
        create: {
          before: async (session) => {
            const dbUser = await db.collection('users').findOne(
              userIdFilter(session.userId),
              { projection: { status: 1 } },
            );
            if (dbUser?.status === 'blocked') {
              throw new APIError('FORBIDDEN', { message: 'Your account has been blocked.' });
            }
            return { data: session };
          },
        },
      },
    },
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        if (ctx.path !== '/sign-up/email') return;
        const password = ctx.body?.password;
        if (typeof password !== 'string' || !PASSWORD_RULE.test(password)) {
          throw new APIError('BAD_REQUEST', {
            message: 'Password must be at least 6 characters and include one uppercase and one lowercase letter.',
          });
        }
        const name = typeof ctx.body?.name === 'string' ? ctx.body.name.trim() : '';
        const image = typeof ctx.body?.image === 'string' ? ctx.body.image.trim() : '';
        const email = typeof ctx.body?.email === 'string' ? ctx.body.email.trim().toLowerCase() : '';
        if (!name) {
          throw new APIError('BAD_REQUEST', { message: 'Name is required.' });
        }
        if (!image) {
          throw new APIError('BAD_REQUEST', { message: 'Profile image is required.' });
        }
        if (!email) {
          throw new APIError('BAD_REQUEST', { message: 'Email is required.' });
        }
        return {
          context: {
            ...ctx,
            body: {
              ...ctx.body,
              name,
              image,
              email,
            },
          },
        };
      }),
    },
    plugins: [
      jwt({
        jwt: {
          issuer: env.BETTER_AUTH_URL,
          audience: env.BETTER_AUTH_URL,
          expirationTime: '15m',
          definePayload: (session) => ({
            sessionToken: session.session.token,
          }),
        },
      }),
    ],
  });
}

let _auth;

export function getAuth() {
  if (_auth) return _auth;
  _auth = createAuth();
  return _auth;
}
