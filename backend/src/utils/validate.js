const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function requireFields(body, fields) {
  for (const f of fields) {
    if (body[f] === undefined || body[f] === null || body[f] === '') return `${f} is required.`;
  }
  return null;
}
function isValidEmail(e)    { return EMAIL_RE.test(String(e).toLowerCase().trim()); }
function isValidPassword(p) { return typeof p === 'string' && p.length >= 8; }
function clean(v)           { return typeof v === 'string' ? v.trim() : v; }

module.exports = { requireFields, isValidEmail, isValidPassword, clean };