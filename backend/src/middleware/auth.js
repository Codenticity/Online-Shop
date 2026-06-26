// src/middleware/auth.js
// ─────────────────────────────────────────────────────────────────────────────
// requireAuth  — verifies the short-lived access token (JWT in Authorization header)
// requireAdmin — same as requireAuth but also checks role === 'admin'
//
// The frontend handles token refresh automatically — see frontend/js/api.js.
// When the access token expires the client calls POST /api/auth/refresh
// using the httpOnly refresh cookie, gets a new access token, and retries.
// ─────────────────────────────────────────────────────────────────────────────
const { verifyAccessToken } = require('../utils/tokens');

function requireAuth(req, res, next) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'No token provided.', code: 'NO_TOKEN' });
  }
  try {
    req.user = verifyAccessToken(header.slice(7)); // { id, email, role, iat, exp }
    next();
  } catch (err) {
    if (err.name === 'TokenExpiredError') {
      // Frontend catches code: 'TOKEN_EXPIRED' and triggers a silent refresh
      return res.status(401).json({ error: 'Access token expired.', code: 'TOKEN_EXPIRED' });
    }
    return res.status(401).json({ error: 'Invalid token.', code: 'INVALID_TOKEN' });
  }
}

function requireAdmin(req, res, next) {
  requireAuth(req, res, () => {
    if (req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Admin access required.' });
    }
    next();
  });
}

module.exports = { requireAuth, requireAdmin };