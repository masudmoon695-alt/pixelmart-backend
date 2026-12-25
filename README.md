# ⚙️ PixelMart Server

**REST API for PixelMart**, a multi-vendor marketplace where creators sell digital products and customers buy and securely download them.

🔗 **[Live Site](https://pixelmart-frontend-drab.vercel.app)** · [API](https://pixelmart-backend-tau.vercel.app) · [Server Repo](https://github.com/masudmoon695-alt/pixelmart-backend) · [Client Repo](https://github.com/masudmoon695-alt/pixelmart-frontend)

<<<<<<< HEAD
## Live URL
- API (production): `https://pixelmart-backend.vercel.app`
- Health check: `GET /` → returns a JSON status message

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
=======
---

## ✨ Key features
- Three roles (Buyer, Seller, Admin) with server-side ownership checks
- Seller application and product approval workflows
- Search, filtering, sorting and pagination in MongoDB
- Private product files with protected downloads
- Stripe Checkout with signed webhooks
- 10% platform commission and seller earnings reports
- Dashboard statistics with aggregation pipelines and indexes
- Gemini-powered product recommendations

## 🔐 Authentication
1. The client gets a JWT from Better Auth at `/api/auth/token`.
2. It sends `Authorization: Bearer <token>`.
3. Express verifies signature, issuer, audience and expiry against Better Auth's JWKS.
4. Role and account status come from the database, never from the request.
>>>>>>> 86050e7736710af9be9767bc239571959c2c1753

| Middleware | Allows |
|---|---|
| `verifyToken` | Any active, signed-in user |
| `verifyBuyer` / `verifySeller` / `verifyAdmin` | That role only |

Missing or invalid tokens return `401`; wrong roles and blocked users return `403`.

## 🧰 NPM packages

| Package | Used for |
|---|---|
| `express`, `cors`, `helmet`, `express-rate-limit` | Server and security |
| `mongodb` | Database |
| `better-auth`, `@better-auth/mongo-adapter`, `jose` | Authentication |
| `stripe` | Payments |
| `cloudinary` | Private file storage |
| `@google/genai` | AI recommendations |
| `zod`, `dotenv` | Validation and configuration |

## 🚀 Run locally

```bash
git clone https://github.com/masudmoon695-alt/pixelmart-backend.git
cd pixelmart-backend
npm install
cp .env.example .env
npm run db:indexes
npm run seed
npm run dev
```

## 🔑 Environment variables

| Group | Variables |
|---|---|
| App | `PORT`, `CLIENT_URL`, `SERVER_URL` |
| Database | `MONGODB_URI`, `DB_NAME` |
| Auth | `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` |
| Stripe | `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` |
| Cloudinary | `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` |
| AI | `GEMINI_API_KEY`, `GEMINI_MODEL` |
| Seeding | `ADMIN_EMAIL`, `ADMIN_PASSWORD` |

Stripe webhook endpoint: `POST /api/payments/webhook`

## 🏗️ Project structure

```
index.js          # Vercel entry point
src/
  app.js          # Express app and middleware order
  local.js        # Local server
  config/         # Environment and service setup
  lib/            # Better Auth
  middlewares/    # Authentication, roles, validation, errors
  modules/        # One folder per feature
  utils/          # Shared helpers
scripts/          # Indexes and seed data
```

## 🗄️ Data model

| Collection | Stores |
|---|---|
| `users` | Profile, role and account status |
| `sellerApplications` | Store details and review status |
| `categories` | Product categories |
| `products` | Listing, price, file key, status, rating and sales |
| `orders` | Items, totals and payment information |
| `reviews` | Verified-buyer ratings and comments |

Better Auth manages its own `session`, `account`, `verification` and `jwks` collections.

## 🔄 Payment flow
1. The server reads prices from the database, never from the client.
2. It creates a pending order and a Stripe Checkout session.
3. Stripe sends a signed event to the webhook.
4. The server verifies it and marks the order paid once.
5. The buyer gains download access.

The success page can also ask the server to verify the session if the webhook is delayed.

## 🛡️ Security
- Role and ownership checks on protected endpoints
- Request validation with Zod
- Secure headers, restricted CORS and rate limiting
- Product files are private and never listed publicly
- Blocked users cannot perform authenticated actions

## ☁️ Deployment
1. Import the repository into Vercel as an Express project.
2. Add the environment variables, without `PORT` or `NODE_ENV`.
3. Allow Vercel to reach MongoDB Atlas under **Network Access**.
4. Add the Stripe webhook endpoint and copy its signing secret.
5. Redeploy, then check that `/api/auth/ok` returns `{"ok":true}`.

## 🛠️ Troubleshooting

| Problem | Check |
|---|---|
| Vercel `404 NOT_FOUND` | `index.js` default-exports the app |
| Database timeout | Atlas network access and `MONGODB_URI` |
| Webhook returns 400 | `STRIPE_WEBHOOK_SECRET` matches that endpoint |
| CORS error | `CLIENT_URL` matches the site, with no trailing slash |
