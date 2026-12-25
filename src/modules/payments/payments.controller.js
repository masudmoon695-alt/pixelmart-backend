import * as service from './payments.service.js';
import { ApiError } from '../../utils/ApiError.js';
import { env } from '../../config/env.js';

export async function createCheckoutSummary(req, res) {
  const data = await service.createCheckoutSummary(req.auth.userId, req.body);
  res.json({ success: true, data });
}

export async function createCheckoutSession(req, res) {
  const data = await service.createCheckoutSession(req.auth.userId, req.auth.email, req.body);
  res.status(201).json({ success: true, data, message: 'Checkout session created' });
}

export async function verifyCheckoutSession(req, res) {
  const sessionId = String(req.query.session_id || '').trim();
  if (!sessionId) throw new ApiError(400, 'session_id is required');
  const order = await service.verifyCheckoutSession(sessionId, req.auth.userId);
  res.json({ success: true, data: order });
}

export async function cancelCheckout(req, res) {
  const order = await service.cancelCheckoutOrder(req.body.orderId, req.auth.userId);
  res.json({ success: true, data: order, message: 'Order cancelled' });
}

export async function stripeWebhook(req, res) {
  const signature = req.headers['stripe-signature'];
  if (!signature) {
    throw new ApiError(400, 'Missing Stripe signature header');
  }

  // req.body is a Buffer because we mounted express.raw() for this route.
  const event = service.constructStripeEvent(req.body, signature);

  try {
    await service.handleStripeWebhookEvent(event);
  } catch (err) {
    // Log and return 500 so Stripe retries for transient errors.
    console.error('Stripe webhook handling error:', err?.message || err);
    return res.status(500).json({ received: false });
  }

  res.json({ received: true });
}

export async function adminListPayments(req, res) {
  const { items, meta } = await service.adminListPayments(req.query);
  res.json({ success: true, data: items, meta });
}
