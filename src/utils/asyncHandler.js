// Express 5 forwards rejected async handlers to the error handler automatically.
// This helper is optional; exported for cases where explicit wrapping is desired.
export const asyncHandler = (fn) => (req, res, next) =>
  Promise.resolve(fn(req, res, next)).catch(next);
