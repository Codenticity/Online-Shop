const jwt    = require('jsonwebtoken');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const db     = require('../db/client');

const COOKIE_NAME  = 'refresh_token';
const REFRESH_DAYS = 30;

function signAccessToken(user) {
  return jwt.sign(
    { id: user.id, email: user.email, role: user.role },
    process.env.JWT_SECRET,
    { expiresIn: process.env.JWT_ACCESS_EXPIRES || '15m' }
  );
}

function verifyAccessToken(token) {
  return jwt.verify(token, process.env.JWT_SECRET);
}

async function createRefreshToken(userId, req) {
  db.prepare(`DELETE FROM refresh_tokens WHERE user_id = ? AND expires_at < ?`)
    .run(userId, Math.floor(Date.now() / 1000));

  const plain     = crypto.randomBytes(64).toString('hex');
  const tokenHash = await bcrypt.hash(plain, 10);
  const expiresAt = Math.floor(Date.now() / 1000) + REFRESH_DAYS * 86400;

  db.prepare(`INSERT INTO refresh_tokens (user_id, token_hash, expires_at, ip_address, user_agent) VALUES (?, ?, ?, ?, ?)`)
    .run(userId, tokenHash, expiresAt, req?.ip || null, req?.headers?.['user-agent']?.slice(0, 255) || null);

  return plain;
}

async function rotateRefreshToken(plainToken, req) {
  const rows = db.prepare(`SELECT * FROM refresh_tokens WHERE expires_at > ? ORDER BY created_at DESC LIMIT 50`)
    .all(Math.floor(Date.now() / 1000));

  let matched = null;
  for (const row of rows) {
    if (await bcrypt.compare(plainToken, row.token_hash)) { matched = row; break; }
  }
  if (!matched) return null;

  db.prepare('DELETE FROM refresh_tokens WHERE id = ?').run(matched.id);
  const newPlain = await createRefreshToken(matched.user_id, req);
  const user = db.prepare('SELECT id, email, role FROM users WHERE id = ?').get(matched.user_id);
  return { user, newRefreshToken: newPlain };
}

function revokeRefreshTokens(userId) {
  db.prepare('DELETE FROM refresh_tokens WHERE user_id = ?').run(userId);
}

function setRefreshCookie(res, token) {
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    secure:   process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    maxAge:   REFRESH_DAYS * 24 * 60 * 60 * 1000,
    path:     '/api/auth',
  });
}

function clearRefreshCookie(res) {
  res.clearCookie(COOKIE_NAME, { path: '/api/auth' });
}

function getRefreshFromCookie(req) {
  return req.cookies?.[COOKIE_NAME] || null;
}

module.exports = { signAccessToken, verifyAccessToken, createRefreshToken, rotateRefreshToken, revokeRefreshTokens, setRefreshCookie, clearRefreshCookie, getRefreshFromCookie };