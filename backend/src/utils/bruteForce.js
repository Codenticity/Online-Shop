const db = require('../db/client');
const MAX_ATTEMPTS = 5, WINDOW_MINUTES = 15;

function isLocked(email) {
  const windowStart = Math.floor(Date.now() / 1000) - WINDOW_MINUTES * 60;
  const { count } = db.prepare(`SELECT COUNT(*) AS count FROM login_attempts WHERE email = ? AND succeeded = 0 AND created_at > ?`).get(email.toLowerCase(), windowStart);
  return count >= MAX_ATTEMPTS;
}

function recordAttempt(email, ip, succeeded) {
  db.prepare(`INSERT INTO login_attempts (email, ip_address, succeeded) VALUES (?, ?, ?)`).run(email.toLowerCase(), ip || null, succeeded ? 1 : 0);
  db.prepare('DELETE FROM login_attempts WHERE created_at < ?').run(Math.floor(Date.now() / 1000) - 86400);
}

function clearAttempts(email) {
  db.prepare(`DELETE FROM login_attempts WHERE email = ? AND succeeded = 0`).run(email.toLowerCase());
}

function lockoutMessage() { return `Too many failed attempts. Please try again in ${WINDOW_MINUTES} minutes.`; }

module.exports = { isLocked, recordAttempt, clearAttempts, lockoutMessage };