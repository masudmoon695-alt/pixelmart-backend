# PixelMart — Backend (Server)

PixelMart is a multi-vendor marketplace for digital products (templates, UI kits, source code, graphics, illustrations, e-books, slide templates). This repository contains the **backend API** (Express.js + MongoDB) that powers the PixelMart Next.js client.

## Project Purpose
Provide a secure, role-based REST API for:
- Authentication (Better Auth with JWT plugin)
- Seller applications and admin approvals
- Product publishing, moderation, and public discovery
- Stripe Checkout payments and webhook fulfillment
- Secure private file downloads (Cloudinary authenticated assets)
- Buyer/seller/admin dashboards with MongoDB aggregations
- AI-powered product recommendations (Gemini) with safe fallback

## Live URL
- API (production): `https://YOUR-VERCEL-DEPLOYMENT.vercel.app`
- Health check: `GET /` → returns a JSON status message

> Replace the URL above with your deployed Vercel URL.

## Key Features
- **Auth & Roles**: Better Auth (email/password + Google) with JWT verification via JWKS (`jose`).
- **Secure Access Control**: Role checks (`buyer`, `seller`, `admin`) + ownership checks on protected resources.
- **Blocked-user enforcement**: Blocked users cannot create sessions and receive `403` on protected API actions.
- **Seller Workflow**: Apply to become a seller, admin reviews/approves/rejects (with reason). Resubmission allowed after rejection.
- **Product Lifecycle**: Seller creates product (`pending`) → admin approves/rejects → sensitive edits re-trigger approval.
- **Public Marketplace**: Only `approved` products from active sellers are listed. Search/filter/sort/pagination supported.
- **Uploads**: Cloudinary signed direct uploads for public images and private product files (raw/authenticated). Product files are verified for size and seller ownership before saving.
- **Secure Downloads**: Buyers can download only paid products; sellers/admins can access owned/admin-authorized files via short-lived signed URLs.
- **Stripe Payments**: Checkout session creation, webhook handling, idempotent fulfillment (no double-counting sales).
- **Reviews**: Only verified purchasers can review once per product. Ratings auto-recalculated.
- **Dashboards**: Buyer/Seller/Admin overviews computed with MongoDB aggregations (no dummy data).
- **AI Recommendations**: Gemini suggests relevant products from DB candidates only; falls back to popular matches on error/timeout.

## Tech Stack
- Node.js 20+
- Express.js 5 (ES modules)
- MongoDB Atlas (official `mongodb` driver)
- Better Auth (`better-auth`) + MongoDB adapter + JWT plugin
- `jose` for JWT verification (JWKS)
- Stripe (Checkout + webhooks)
- Cloudinary (signed image and private file uploads/downloads)
- Zod (validation)
- Gemini API (`@google/genai`)

## API Base
All API routes are prefixed with `/api`.

### Main Route Groups
- Public: `/api/products`, `/api/categories`, `/api/sellers/*`, `/api/reviews/latest`, `/api/ai/recommendations`
- Auth (Better Auth): `/api/auth/*`
- Authenticated user: `/api/me`
- Authenticated image upload signature: `/api/uploads/image-signature`
- Buyer: `/api/seller-applications*`, `/api/checkout/*`, `/api/buyer/*`, `/api/reviews`, `/api/downloads/:productId`
- Seller: `/api/seller/*`
- Admin: `/api/admin/*`

## Authentication & Token Verification (Important)
This backend uses **Better Auth** on the server and issues JWTs for API authorization.

### Flow
1. Client authenticates via Better Auth (`/api/auth/*`, proxied by the Next.js client in production).
2. Client requests a JWT from `GET /api/auth/token` (Better Auth JWT plugin; `authClient.token()` on the client).
3. Client sends the token in `Authorization: Bearer <jwt>` to protected backend routes.
4. Backend `verifyToken` middleware:
   - extracts the Bearer token
   - verifies signature/claims using `jose` + `createRemoteJWKSet(`${SERVER_URL}/api/auth/jwks`)`
   - validates `issuer` and `audience` against `BETTER_AUTH_URL` and checks expiry
   - loads the user from MongoDB by token `sub`
   - reads `role` and `status` from the **database** (not from token claims)
   - rejects blocked users with `403`
5. Role middleware (`verifyAdmin`, `verifySeller`, `verifyBuyer`) enforces access.

### Why DB role/status is trusted
The token proves identity, but authorization decisions (role/status) are based on current DB state so admin role changes and user blocking take effect immediately.

## Environment Variables
Create a `.env` file based on `.env.example`.

```env
NODE_ENV=
PORT=5000
CLIENT_URL=
SERVER_URL=
MONGODB_URI=
DB_NAME=pixelmart
BETTER_AUTH_SECRET=
BETTER_AUTH_URL=
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
STRIPE_SECRET_KEY=
STRIPE_WEBHOOK_SECRET=
CLOUDINARY_CLOUD_NAME=
CLOUDINARY_API_KEY=
CLOUDINARY_API_SECRET=
GEMINI_API_KEY=
GEMINI_MODEL=
ADMIN_EMAIL=
ADMIN_PASSWORD=
```

### Notes
- Local defaults in `.env.example` use `http://localhost:5000` for `CLIENT_URL`, `SERVER_URL`, and `BETTER_AUTH_URL`.
- `BETTER_AUTH_URL` should be the **client origin** (frontend URL).
- `SERVER_URL` should be this backend's public URL.
- `CLIENT_URL` is used for CORS and Stripe success/cancel redirects.
- Google OAuth redirect URI (configured in Google console): `<CLIENT_URL>/api/auth/callback/google`

## NPM Packages (Key)
- `express` - web framework
- `mongodb` - MongoDB driver
- `better-auth` + `@better-auth/mongo-adapter` - auth/session/JWT plugin
- `jose` - JWT verification against JWKS
- `stripe` - checkout + webhooks
- `cloudinary` - signed uploads and private download URLs
- `zod` - request/env validation
- `cors`, `helmet`, `express-rate-limit`, `dotenv`
- `@google/genai` - Gemini recommendations

## Scripts
- `npm run dev` — start local dev server (`node --watch src/local.js`)
- `npm start` — start server (`node src/local.js`)
- `npm run db:indexes` — create MongoDB indexes
- `npm run seed` — seed admin (if env provided) and default categories (safe to re-run)

## Local Setup
1. Install dependencies:
   ```bash
   npm install
   ```
2. Create `.env` from `.env.example` and fill values.
3. Create indexes:
   ```bash
   npm run db:indexes
   ```
4. Seed default data (optional but recommended):
   ```bash
   npm run seed
   ```
5. Start dev server:
   ```bash
   npm run dev
   ```

## Stripe Webhook (Local / Production)
- Webhook endpoint: `POST /api/payments/webhook`
- This route uses `express.raw()` and must receive the raw request body for signature verification.
- Configure `STRIPE_WEBHOOK_SECRET` from Stripe CLI/dashboard.

## Deployment (Vercel)
- This repo includes a Vercel server entry (`api/index.js`) and `vercel.json`.
- Set all required environment variables in Vercel project settings.
- Ensure `CLIENT_URL`, `SERVER_URL`, and `BETTER_AUTH_URL` point to the correct deployed origins.

## Security / Business Rules Implemented (Highlights)
- No trust in client-sent role/user/price/status totals.
- Ownership checks for buyer orders/reviews and seller product management.
- Public product/file responses never expose private file keys/URLs.
- Stripe fulfillment is idempotent (`totalSales` increments once per paid order).
- Product search regex escapes user input; sort values are whitelisted.
- AI endpoint validates query length, rate-limits requests, and filters AI output to DB candidate IDs only.

## Project Structure
```text
src/
  app.js
  local.js
  config/
  lib/
  middlewares/
  modules/
    users/ sellerApplications/ categories/ products/
    orders/ payments/ reviews/ downloads/ dashboard/ ai/
  utils/
scripts/
api/
```

## License
ISC (project assignment use)
