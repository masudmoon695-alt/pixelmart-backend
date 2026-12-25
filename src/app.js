import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { toNodeHandler } from 'better-auth/node';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { env } from './config/env.js';
import { connectDB, getDB } from './config/db.js';
import { getAuth } from './lib/auth.js';
import { notFound } from './middlewares/notFound.js';
import { errorHandler } from './middlewares/errorHandler.js';

import usersRouter from './modules/users/users.routes.js';
import sellerApplicationsRouter from './modules/sellerApplications/sellerApplications.routes.js';
import categoriesRouter from './modules/categories/categories.routes.js';
import productsRouter from './modules/products/products.routes.js';
import ordersRouter from './modules/orders/orders.routes.js';
import paymentsRouter from './modules/payments/payments.routes.js';
import reviewsRouter from './modules/reviews/reviews.routes.js';
import downloadsRouter from './modules/downloads/downloads.routes.js';
import dashboardRouter from './modules/dashboard/dashboard.routes.js';
import aiRouter from './modules/ai/ai.routes.js';

const app = express();

app.set('trust proxy', 1);
app.disable('x-powered-by');

// Ensure DB is connected before handling requests (reused across serverless invocations).
app.use(async (_req, _res, next) => {
  try {
    await connectDB();
    next();
  } catch (err) {
    next(err);
  }
});

app.use(helmet());

// CORS: allow only CLIENT_URL, with credentials.
app.use(
  cors({
    origin: env.CLIENT_URL,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  }),
);

// Better Auth handler (before body parsing). Express 5 splat syntax.
// Revoke the JWT-bound session on sign-out so it takes effect even when the
// client authenticates with a Bearer token instead of the session cookie.
app.use('/api/auth/sign-out', async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const token = authHeader.slice(7).trim();
      const jwks = createRemoteJWKSet(new URL(`${env.SERVER_URL}/api/auth/jwks`));
      const { payload } = await jwtVerify(token, jwks, {
        issuer: env.BETTER_AUTH_URL,
        audience: env.BETTER_AUTH_URL,
      });
      const sessionToken = payload?.sessionToken;
      if (typeof sessionToken === 'string' && sessionToken) {
        await connectDB();
        await getDB().collection('session').deleteOne({ token: sessionToken });
      }
    }
  } catch (e) {
    // Ignore verification/deletion errors; better-auth handler still runs.
  }
  next();
});

let authHandler;
app.all('/api/auth/*splat', (req, res) => {
  if (!authHandler) authHandler = toNodeHandler(getAuth());
  return authHandler(req, res);
});

// Stripe webhook needs raw body - mount BEFORE express.json().
app.use('/api/payments/webhook', express.raw({ type: 'application/json' }));

// JSON body parser for the rest (skip webhook - already has raw body).
const jsonParser = express.json({ limit: '1mb' });
const urlEncodedParser = express.urlencoded({ extended: true, limit: '1mb' });
app.use((req, res, next) => {
  if (req.originalUrl.startsWith('/api/payments/webhook') || req.originalUrl.startsWith('/api/auth/')) return next();
  return jsonParser(req, res, next);
});
app.use((req, res, next) => {
  if (req.originalUrl.startsWith('/api/payments/webhook') || req.originalUrl.startsWith('/api/auth/')) return next();
  return urlEncodedParser(req, res, next);
});

// Health check
app.get('/', (_req, res) => {
  res.status(200).json({
    success: true,
    message: 'PixelMart API is running',
    data: { name: 'PixelMart API', status: 'ok' },
  });
});

// API routes
app.use('/api', usersRouter);
app.use('/api', sellerApplicationsRouter);
app.use('/api', categoriesRouter);
app.use('/api', productsRouter);
app.use('/api', ordersRouter);
app.use('/api', paymentsRouter);
app.use('/api', reviewsRouter);
app.use('/api', downloadsRouter);
app.use('/api', dashboardRouter);
app.use('/api', aiRouter);

app.use(notFound);
app.use(errorHandler);

export default app;
