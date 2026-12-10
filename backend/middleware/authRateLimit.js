import { createRateLimit } from './rateLimit.js';

const authenticationMutationPaths = new Set([
  '/login',
  '/register',
  '/register/officer',
  '/setup-admin'
]);

export function createAuthRateLimit(options) {
  const rateLimit = createRateLimit(options);
  return (req, res, next) => {
    if (req.method !== 'POST' || !authenticationMutationPaths.has(req.path)) {
      return next();
    }
    return rateLimit(req, res, next);
  };
}
