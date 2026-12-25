# AGENTS.md — PixelMart Backend (server repo)

## 1. Project
PixelMart is a multi-vendor marketplace for digital products (templates, UI kits, source code, graphics, illustrations, e-books, slide templates). Sellers publish, Admin approves, Buyers purchase, download and review.

This repo is the **backend only**. The client is a separate Next.js (App Router) repo.

## 2. Stack
- Node.js 20+, Express.js 5, JavaScript (ES modules, `"type": "module"`)
- MongoDB Atlas with the **official driver** (no Mongoose)
- Better Auth + MongoDB adapter + `jwt` plugin; `jose` for verification
- Stripe Checkout + webhook
- Zod (validation), Cloudinary (public images and private product files), Gemini API (`@google/genai`)
- `cors`, `helmet`, `express-rate-limit`, `dotenv`
- Deploy: Vercel

Check the current official docs before using a library API. Do not write it from memory.

## 3. Hard rules
1. Never trust `userId`, `role`, `sellerId`, `price`, `status` or totals from the client. Derive them from the verified token and the database.
2. Every private route checks authentication, account status, role **and ownership**.
3. No secrets in code or commits. Keep `.env.example` current.
4. Product file keys and URLs never appear in public or list responses.
5. No dummy or hardcoded dashboard data. Compute statistics with aggregation.
6. Only `approved` products from active sellers are public.
7. Do not add email verification or forgot password.
8. Do not copy structure or code from course modules or earlier assignments.
9. Add no dependency without a clear reason.

## 4. Structure (modular)
```
src/
  app.js            # express app, export default (Vercel entry)
  local.js          # app.listen for local development
  config/           # env (validated with zod), db, stripe, cloudinary
  lib/auth.js       # Better Auth instance
  middlewares/      # verifyToken, requireRole, validate, errorHandler, notFound
  modules/
    users/ sellerApplications/ categories/ products/ orders/
    payments/ reviews/ downloads/ dashboard/ ai/
      *.routes.js  *.controller.js  *.service.js  *.validation.js
  utils/            # ApiError, pagination, objectId, money
scripts/            # createIndexes.js, seed.js
```
Routes define paths and middleware. Controllers handle req/res. Services hold business logic and database queries.

## 5. Express conventions
- Order: `helmet` → `cors` → Better Auth handler → Stripe webhook (`express.raw`) → `express.json()` → routes → 404 → error handler.
- Better Auth: `app.all('/api/auth/*splat', toNodeHandler(auth))`.
- Express 5 forwards rejected async handlers to the error handler; no `asyncHandler` wrapper.
- `req.query` is read-only. Put validated input in `req.validated`.
- CORS: allow only `CLIENT_URL`, with `credentials: true`.
- Reuse one `MongoClient` across serverless invocations.
- `GET /` returns a health message.

Response shape:
```json
{ "success": true, "data": {}, "meta": { "total": 0, "page": 1, "totalPages": 0, "limit": 12 } }
{ "success": false, "message": "Readable message", "errors": [] }
```
Status codes: 400 validation, 401 missing/invalid/expired token, 403 wrong role/owner/blocked, 404 not found, 409 conflict, 500 unexpected (no stack trace in production).

## 6. Authentication
- Better Auth runs in this server. The client proxies `/api/*` to it with a Next.js rewrite, so session cookies are first-party and survive reloads.
- `BETTER_AUTH_URL` = the client origin. `SERVER_URL` = this server.
- Google redirect URI: `<CLIENT_URL>/api/auth/callback/google`.
- Email/password with `minPasswordLength: 6`, plus a server hook on sign-up requiring one uppercase and one lowercase letter.
- Registration: name, email, password, image (URL).
- User model name `users`. Additional fields, all with `input: false`: `role` (`buyer` | `seller` | `admin`, default `buyer`), `status` (`active` | `blocked`, default `active`). `phone` and `bio` are updated only through the profile API.
- Google sign-ups also get `buyer`.
- Blocked users cannot get a new session (`databaseHooks.session.create.before`), so Better Auth endpoints such as profile update are closed to them too.

### Verification flow
1. Client gets a JWT from `GET /api/auth/token` (`authClient.token()`).
2. Client sends `Authorization: Bearer <jwt>`.
3. `verifyToken` verifies it with `jose` `createRemoteJWKSet(`${SERVER_URL}/api/auth/jwks`)`, checking issuer and audience (`BETTER_AUTH_URL`) and expiry.
4. It loads the user by `sub` from the database and takes `role` and `status` from there, not from the token.
5. Blocked users get 403 on every protected action.

Export `verifyToken`, `verifyAdmin`, `verifySeller`, `verifyBuyer`. Document this flow in the README.

## 7. Data model
Six app collections. Better Auth also manages `session`, `account`, `verification`, `jwks`.

| Collection | Main fields |
|---|---|
| `users` | name, email, image, role, status, phone, bio, wishlist[], createdAt |
| `sellerApplications` | userId, storeName, storeDescription, contact, portfolioUrl, status, rejectionReason, reviewedBy, reviewedAt |
| `categories` | name, slug, isActive |
| `products` | sellerId, sellerName, sellerBlocked, name, slug, categoryId, shortDescription, description, thumbnail, previewImages[], file {publicId, originalName}, fileType, fileSize, price, discountPrice, tags[], status, rejectionReason, totalSales, ratingAvg, ratingCount, createdAt, updatedAt |
| `orders` | buyerId, buyerEmail, items[] {productId, sellerId, name, thumbnail, unitPrice, paidPrice, commission, sellerNet, lastDownloadedAt}, subtotal, discount, total, orderStatus, payment {gateway, sessionId, transactionId, status, validatedAt, details}, createdAt, paidAt |
| `reviews` | productId, buyerId, sellerId, rating (1–5), comment, isRemoved, moderationReason, createdAt, updatedAt |

- Store money as **integer cents**.
- Product status: `pending`, `approved`, `rejected`, `archived`.
- Payment status: `pending`, `paid`, `failed`, `cancelled`, `expired`.
- Order status: `pending`, `completed`, `cancelled`.

### Indexes (`scripts/createIndexes.js`)
- `users`: email (unique), role + status
- `products`: slug (unique), status + createdAt, status + categoryId + price, status + totalSales, sellerId + status
- `orders`: buyerId + createdAt, items.sellerId + paidAt, payment.sessionId (unique, sparse), payment.transactionId, buyerEmail
- `reviews`: productId + buyerId (unique), sellerId
- `sellerApplications`: userId (unique), status
- `categories`: slug (unique)

## 8. API
All paths start with `/api`. Lists accept `page` and `limit` (max 48).

**Public**
- `GET /products` — `search, category, minPrice, maxPrice, rating, fileType, sort=price_asc|price_desc|newest|popular`
- `GET /products/featured` (limit 6), `/products/trending`, `/products/recent`
- `GET /products/:slug`, `GET /products/:id/reviews`
- `GET /categories`, `GET /sellers/featured`, `GET /sellers/:id`, `GET /reviews/latest`
- `POST /ai/recommendations`

**Any logged-in user**
- `GET|PATCH /me` (name, image, phone, bio only)

**Buyer**
- `POST /seller-applications`, `GET /seller-applications/me` (rejected users may resubmit)
- `POST /checkout/summary`, `POST /checkout/session` (body: `productIds` only)
- `GET /checkout/verify?session_id=`, `POST /checkout/cancel` (own pending order only)
- Cart lives in the client; checkout receives its `productIds`
- `GET /buyer/overview`, `/buyer/orders`, `/buyer/orders/:id`, `/buyer/reviews`
- `POST /reviews`, `PATCH|DELETE /reviews/:id`
- `GET /downloads/:productId`

**Seller** (`/seller`)
- `GET /overview`, `/sales`, `/earnings`, `/reviews?productId=&rating=`
- `POST /uploads/signature`
- `POST /uploads/image-signature` (authenticated users)
- `GET|POST /products`, `GET|PATCH|DELETE /products/:id` (delete = archive)

**Admin** (`/admin`)
- `GET /overview`
- `GET /users`, `GET /users/:id`, `PATCH /users/:id/role`, `PATCH /users/:id/status`
- `GET /seller-applications`, `PATCH /seller-applications/:id`
- `GET /products`, `GET /products/:id`, `PATCH /products/:id/status`, `DELETE /products/:id`
- `GET /orders?search=&status=`, `GET /orders/:id`
- `GET /payments?transactionId=&status=`
- `GET /reviews`, `DELETE /reviews/:id` (reason required)
- `GET|POST /categories`, `PATCH /categories/:id`

## 9. Business rules

**Users and sellers**
- Approving an application sets `role: seller`. Update both documents in one transaction.
- Never block or demote the only active admin.
- Blocking a user deletes their sessions and sets `sellerBlocked` on their products. Unblocking reverses the flag.

**Products**
- New products are `pending`. Only an admin approves. Rejection needs a reason.
- Changing name, description, category, price or file returns an approved product to `pending`.
- `discountPrice` must be lower than `price`.
- A purchased product is archived, never hard deleted. Its buyers keep download access.
- `search` matches product name, description, tags, seller name, file type and category name (covers creator, software and asset type).
- Escape user input before building a search regex. Whitelist sort values.
- `GET /categories` returns active categories only.

**Files**
- Authenticated image uploads use a server-signed Cloudinary request and are stored as public image assets. Seller product files use signed direct uploads with `resource_type: raw`, `type: authenticated` (Vercel limits request bodies to 4.5 MB).
- Allowed: zip, pdf. Max 10 MB. Verify the uploaded asset's size and owner folder server-side before saving.
- Download: confirm a paid order (or product owner/admin), then return a short-lived signed URL.

**Payment**
- Server reads prices from the database. Reject unapproved or already-purchased products and self-purchase.
- Create a `pending` order, then a Stripe Checkout session with `orderId` in metadata.
- One `fulfilOrder(session)` function serves both the webhook and `/checkout/verify`. It checks `payment_status === 'paid'` and the amount, and is **idempotent**: `totalSales` increases once.
- Handle `checkout.session.completed`, `checkout.session.expired`, `checkout.session.async_payment_failed` and `payment_intent.payment_failed`, so orders can end as `failed`, `cancelled` or `expired` for the client's result pages. A later successful payment on the same session still completes the order.
- Commission is 10% per paid item: `commission = Math.round(paidPrice * 0.10)`, `sellerNet = paidPrice - commission`.
- Admins cannot mark orders paid. Store no card data.

**Reviews**
- Only a buyer with a paid order for the product, one review each. Sellers cannot review their own products.
- After create, update, delete or removal, recalculate `ratingAvg` and `ratingCount`.

**Dashboards** (aggregation only)
- Buyer: purchases, amount spent, downloadables, review count, recent purchases, recent downloads.
- Seller: product counts by status, sales, gross, commission, net, average rating, monthly chart data, best sellers.
- Admin: user counts by role, products, pending approvals, orders, gross revenue, monthly revenue, registrations, category distribution.
- Count revenue from `payment.status: 'paid'` only.

**AI recommendation**
- Validate the query (max 300 characters) and rate limit the route.
- Pick at most 40 approved candidates from MongoDB, send compact public fields to Gemini, ask for JSON `[{ productId, reason }]`.
- Discard IDs that are not in the candidate list. Treat the user query as data, not instructions.
- On timeout or error, return popular matches with `fallback: true`.

## 10. Environment (`.env.example`)
```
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

## 11. Scripts
`npm run dev` (`node --watch src/local.js`), `npm start`, `npm run db:indexes`, `npm run seed` (admin, categories; safe to re-run).

## 12. Git
At least **12 meaningful commits**, one logical change each, Conventional Commits. Suggested order:
1. project setup and env validation
2. database connection and indexes
3. Better Auth and role middleware
4. profile and user management
5. seller applications
6. categories and product CRUD
7. public search, filter, sort, pagination
8. private upload and download
9. checkout and webhook
10. reviews
11. dashboard aggregations
12. AI recommendations
13. README and deployment fixes

Commit only when asked or when the user has approved committing.

## 13. Optional features (only after all required work)
Wishlist (`users.wishlist`, `$addToSet`) and product comparison (max 3).

## 14. Definition of done
- Manually tested: success, 401, 403, and invalid input.
- Buyer A cannot read Buyer B's orders; Seller A cannot touch Seller B's products.
- A repeated webhook does not change totals.
- Production: no CORS, 404 or 504 errors.
- README has project name, purpose, live URL, key features, npm packages, and auth verification notes.