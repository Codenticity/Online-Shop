// src/middleware/errorHandler.js
// ─────────────────────────────────────────────────────────────────────────────
// Centralised error handler. Every route can call next(err) or throw and
// this middleware will catch it, log it, and return a clean JSON response.
//
// Usage in routes:
//   router.get('/thing', async (req, res, next) => {
//     try { ... }
//     catch (err) { next(err); }
//   });
// ─────────────────────────────────────────────────────────────────────────────

function errorHandler(err, req, res, next) {  // eslint-disable-line no-unused-vars
  // Log the full stack in development; just the message in production
  if (process.env.NODE_ENV !== 'production') {
    console.error('[ERROR]', err.stack || err.message);
  } else {
    console.error('[ERROR]', err.message);
  }

  // Allow routes to set a custom status code by attaching it to the error
  const status = err.status || err.statusCode || 500;

  res.status(status).json({
    error: err.expose || status < 500
      ? err.message
      : 'Something went wrong. Please try again.',
  });
}

// Use this to create user-facing errors with a custom status code:
//   throw createError(400, 'Price must be a positive number.')
function createError(status, message) {
  const err = new Error(message);
  err.status  = status;
  err.expose  = true;   // safe to show this message to the client
  return err;
}

module.exports = { errorHandler, createError };