import { ZodError } from 'zod';
import { ApiError } from '../utils/ApiError.js';

export function validate({ body, query, params } = {}) {
  return (req, _res, next) => {
    try {
      if (body) {
        const parsed = body.parse(req.body);
        req.validated = { ...(req.validated || {}), body: parsed };
        req.body = parsed;
      }
      if (query) {
        const parsed = query.parse(req.query);
        // req.query is read-only in Express 5; store validated copy.
        req.validated = { ...(req.validated || {}), query: parsed };
      }
      if (params) {
        const parsed = params.parse(req.params);
        req.validated = { ...(req.validated || {}), params: parsed };
        req.params = parsed;
      }
      next();
    } catch (err) {
      if (err instanceof ZodError) {
        const errors = err.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        }));
        return next(new ApiError(400, 'Validation failed', errors));
      }
      return next(err);
    }
  };
}
