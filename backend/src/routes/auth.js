// src/routes/auth.js
// ─────────────────────────────────────────────────────────────────────────────
// Authentication routes: register, login, refresh, logout, me, change-password
// JWT strategy:  short-lived access token (15 min) + httpOnly refresh token (7d)
// ─────────────────────────────────────────────────────────────────────────────
// src/routes/auth.js
// ─────────────────────────────────────────────────────────────────────────────
// Authentication routes: register, login, refresh, logout, me, change-password
// JWT strategy:  short-lived access token (15 min) + httpOnly refresh token (7d)
// ─────────────────────────────────────────────────────────────────────────────

// src/routes/auth.js
const express = require('express');
const bcrypt  = require('bcryptjs');
const router  = express.Router();

const db                          = require('../db/client');
const { requireAuth }             = require('../middleware/auth');
const { createError }             = require('../middleware/errorHandler');
const {
  signAccessToken,
  createRefreshToken,
  rotateRefreshToken,
  revokeRefreshTokens,
  setRefreshCookie,
  clearRefreshCookie,
  getRefreshFromCookie,
} = require('../utils/tokens');

/** Strip password hash before sending user to client. */
function safeUser(user) {
  const { password, ...rest } = user;
  return rest;
}

// ── POST /auth/register ───────────────────────────────────────────────────────

router.post('/register', async (req, res, next) => {
  try {
    const { name, email, password } = req.body;

    if (!email || !password) throw createError(400, 'Email and password are required.');
    if (password.length < 8)  throw createError(400, 'Password must be at least 8 characters.');

    const existing = db
      .prepare('SELECT id FROM users WHERE email = ?')
      .get(email.toLowerCase().trim());
    if (existing) throw createError(409, 'An account with this email already exists.');

    const hash   = await bcrypt.hash(password, 12);
    const result = db
      .prepare(`INSERT INTO users (email, password, name, role) VALUES (?, ?, ?, 'customer')`)
      .run(email.toLowerCase().trim(), hash, name || '');

    const user         = db.prepare('SELECT * FROM users WHERE rowid = ?').get(result.lastInsertRowid);
    const accessToken  = signAccessToken(user);
    const refreshToken = await createRefreshToken(user.id, req);

    setRefreshCookie(res, refreshToken);
    res.status(201).json({ message: 'Account created successfully.', token: accessToken, user: safeUser(user) });
  } catch (err) { next(err); }
});

// ── POST /auth/login ──────────────────────────────────────────────────────────

router.post('/login', async (req, res, next) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) throw createError(400, 'Email and password are required.');

    const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email.toLowerCase().trim());

    // Constant-time compare even when user doesn't exist — prevents timing attacks
    const hash       = user?.password ?? '$2a$12$invalidsaltinvalidsaltinvalid..';
    const passwordOk = await bcrypt.compare(password, hash);

    if (!user || !passwordOk) throw createError(401, 'Invalid email or password.');

    const accessToken  = signAccessToken(user);
    const refreshToken = await createRefreshToken(user.id, req);

    setRefreshCookie(res, refreshToken);
    res.json({ message: 'Login successful.', token: accessToken, user: safeUser(user) });
  } catch (err) { next(err); }
});

// ── POST /auth/refresh ────────────────────────────────────────────────────────
// Frontend sends this silently when it gets code: 'TOKEN_EXPIRED'.
// Rotates the refresh token (old one deleted, new one issued).

router.post('/refresh', async (req, res, next) => {
  try {
    const plain = getRefreshFromCookie(req);
    if (!plain) throw createError(401, 'No refresh token.');

    const result = await rotateRefreshToken(plain, req);
    if (!result)  throw createError(401, 'Refresh token invalid or expired. Please log in again.');

    const { user, newRefreshToken } = result;
    const accessToken = signAccessToken(user);

    setRefreshCookie(res, newRefreshToken);
    res.json({ token: accessToken });
  } catch (err) { next(err); }
});

// ── POST /auth/logout ─────────────────────────────────────────────────────────

router.post('/logout', async (req, res, next) => {
  try {
    const plain = getRefreshFromCookie(req);
    if (plain && req.user?.id) {
      revokeRefreshTokens(req.user.id);
    }
    clearRefreshCookie(res);
    res.json({ message: 'Logged out successfully.' });
  } catch (err) { next(err); }
});

// ── GET /auth/me ──────────────────────────────────────────────────────────────

router.get('/me', requireAuth, (req, res, next) => {
  try {
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
    if (!user) throw createError(404, 'User not found.');
    res.json({ user: safeUser(user) });
  } catch (err) { next(err); }
});

// ── PATCH /auth/me ────────────────────────────────────────────────────────────

router.patch('/me', requireAuth, async (req, res, next) => {
  try {
    const { name } = req.body;
    if (!name || !name.trim()) throw createError(400, 'Name is required.');

    db.prepare('UPDATE users SET name = ?, updated_at = unixepoch() WHERE id = ?')
      .run(name.trim(), req.user.id);

    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
    res.json({ user: safeUser(user) });
  } catch (err) { next(err); }
});

// ── PATCH /auth/password ──────────────────────────────────────────────────────

router.patch('/password', requireAuth, async (req, res, next) => {
  try {
    const { current_password: currentPassword, new_password: newPassword } = req.body;

    if (!currentPassword || !newPassword) {
      throw createError(400, 'current_password and new_password are required.');
    }
    if (newPassword.length < 8) throw createError(400, 'New password must be at least 8 characters.');

    const user = db.prepare('SELECT password FROM users WHERE id = ?').get(req.user.id);
    const ok   = await bcrypt.compare(currentPassword, user.password);
    if (!ok) throw createError(401, 'Current password is incorrect.');

    const newHash = await bcrypt.hash(newPassword, 12);
    db.prepare('UPDATE users SET password = ?, updated_at = unixepoch() WHERE id = ?')
      .run(newHash, req.user.id);

    // Revoke all refresh tokens so other devices are logged out
    revokeRefreshTokens(req.user.id);
    clearRefreshCookie(res);

    res.json({ message: 'Password updated. Please log in again.' });
  } catch (err) { next(err); }
});

// ── POST /auth/forgot-password ────────────────────────────────────────────────

router.post('/forgot-password', async (req, res, next) => {
  try {
    const { email } = req.body;
    if (!email) throw createError(400, 'Email is required.');
    // Always same response — never reveal whether email exists
    // TODO: generate signed token, send via Resend/Nodemailer
    res.json({ message: 'If that email exists, a reset link has been sent.' });
  } catch (err) { next(err); }
});

// ── POST /auth/reset-password ─────────────────────────────────────────────────

router.post('/reset-password', async (req, res, next) => {
  try {
    const { email, token, new_password } = req.body;
    if (!email || !token || !new_password) {
      throw createError(400, 'email, token, and new_password are required.');
    }
    if (new_password.length < 8) throw createError(400, 'Password must be at least 8 characters.');
    // TODO: verify signed token, check expiry, update password
    throw createError(501, 'Password reset is not yet configured.');
  } catch (err) { next(err); }
});

module.exports = router;
