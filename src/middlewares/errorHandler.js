import { ApiError } from '../utils/ApiError.js';
import { isProd } from '../config/env.js';

export function errorHandler(err, _req, res, _next) {
  let statusCode = 500;
  let message = 'Internal server error';
  let errors = [];

  if (err instanceof ApiError) {
    statusCode = err.statusCode;
    message = err.message;
    errors = err.errors || [];
  } else if (err?.name === 'SyntaxError' && 'body' in err) {
    statusCode = 400;
    message = 'Invalid JSON payload';
  } else if (err?.code === 11000) {
    statusCode = 409;
    const field = Object.keys(err.keyPattern || {})[0] || 'field';
    message = `Duplicate value for ${field}`;
  } else if (err?.statusCode && typeof err.statusCode === 'number') {
    statusCode = err.statusCode;
    message = err.message || message;
  } else if (!isProd && err?.message) {
    // In non-prod, surface unexpected errors for debugging.
    message = err.message;
  }

  if (statusCode >= 500 && !isProd) {
    console.error('[Error]', err);
  } else if (statusCode >= 500) {
    console.error('[Error]', err?.message || err);
  }

  const payload = { success: false, message };
  if (errors.length > 0) payload.errors = errors;
  if (!isProd && statusCode >= 500 && err?.stack) {
    payload.stack = err.stack;
  }

  res.status(statusCode).json(payload);
}
