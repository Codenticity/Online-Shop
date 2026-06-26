// src/routes/settings.js
// ─────────────────────────────────────────────────────────────────────────────
// Store settings routes — reads and writes the key/value `settings` table.
//
// Public   GET  /settings          → returns safe public-facing settings only
// Admin    GET  /settings/all      → returns every setting (admin panel)
// Admin    PUT  /settings          → bulk-update one or more settings
// Admin    PUT  /settings/:key     → update a single setting by key
// ─────────────────────────────────────────────────────────────────────────────

// src/routes/settings.js
// ─────────────────────────────────────────────────────────────────────────────
// Store settings routes — reads and writes the key/value `settings` table.
//
// Public   GET  /settings          → returns safe public-facing settings only
// Admin    GET  /settings/all      → returns every setting (admin panel)
// Admin    PUT  /settings          → bulk-update one or more settings
// Admin    PUT  /settings/:key     → update a single setting by key
// ─────────────────────────────────────────────────────────────────────────────

const express = require('express');
const router  = express.Router();

const db                            = require('../db/client');
const { requireAdmin }              = require('../middleware/auth');
const { createError }               = require('../middleware/errorHandler');

// Keys visible to unauthenticated storefront requests.
// Never expose tax rates, internal flags, or API config here.
const PUBLIC_KEYS = new Set([
  'store_name',
  'store_currency',
  'store_logo',
  'free_shipping_threshold',
  'shipping_cost',
]);

// All valid setting keys — used to reject unknown keys on write.
const ALL_KEYS = new Set([
  ...PUBLIC_KEYS,
  'tax_rate',
]);

// ── Helpers ──────────────────────────────────────────────────────────────────

/** Return all rows as a plain { key: value } object. */
function fetchAll() {
  const rows = db.prepare('SELECT key, value FROM settings').all();
  return Object.fromEntries(rows.map(r => [r.key, r.value]));
}

/** Return only the keys in the provided Set as a plain object. */
function fetchKeys(keySet) {
  const all = fetchAll();
  return Object.fromEntries(
    Object.entries(all).filter(([k]) => keySet.has(k))
  );
}

/**
 * Upsert a single setting (insert or replace value if key already exists).
 * Returns the updated row.
 */
const upsertStmt = db.prepare(`
  INSERT INTO settings (key, value, updated_at)
  VALUES (?, ?, unixepoch())
  ON CONFLICT(key) DO UPDATE SET
    value      = excluded.value,
    updated_at = unixepoch()
`);

/** Validate and coerce individual setting values. Throws createError on failure. */
function validateSetting(key, raw) {
  const value = String(raw).trim();

  switch (key) {
    case 'tax_rate': {
      const n = Number(value);
      if (isNaN(n) || n < 0 || n > 100) {
        throw createError(400, 'tax_rate must be a number between 0 and 100.');
      }
      return String(n);
    }
    case 'free_shipping_threshold':
    case 'shipping_cost': {
      const n = Number(value);
      if (!Number.isInteger(n) || n < 0) {
        throw createError(400, `${key} must be a non-negative integer (cents).`);
      }
      return String(n);
    }
    case 'store_currency': {
      if (!/^[A-Z]{3}$/.test(value)) {
        throw createError(400, 'store_currency must be a 3-letter ISO currency code (e.g. ZAR).');
      }
      return value;
    }
    default:
      // store_name, store_logo — accept any non-empty-ish string
      return value;
  }
}

// ── GET /settings ─────────────────────────────────────────────────────────────
// Public — returns only storefront-safe keys.

router.get('/', (req, res, next) => {
  try {
    const settings = fetchKeys(PUBLIC_KEYS);
    res.json({ settings });
  } catch (err) {
    next(err);
  }
});

// ── GET /settings/all ─────────────────────────────────────────────────────────
// Admin only — returns every setting for the admin panel.

router.get('/all', requireAdmin, (req, res, next) => {
  try {
    const settings = fetchAll();
    res.json({ settings });
  } catch (err) {
    next(err);
  }
});

// ── PUT /settings  &  PATCH /settings ────────────────────────────────────────
// Admin only — bulk update. Body: { store_name: "Acme", tax_rate: "15", ... }
// Both methods accepted: PUT is RESTful standard, PATCH is what api.js sends.

const bulkSettingsHandler = (req, res, next) => {
  try {
    const updates = req.body;

    if (!updates || typeof updates !== 'object' || Array.isArray(updates)) {
      throw createError(400, 'Request body must be a JSON object of key/value pairs.');
    }

    const entries = Object.entries(updates);
    if (entries.length === 0) {
      throw createError(400, 'No settings provided.');
    }

    // Validate all keys and values before writing anything
    const validated = entries.map(([key, raw]) => {
      if (!ALL_KEYS.has(key)) {
        throw createError(400, `Unknown setting key: "${key}".`);
      }
      return [key, validateSetting(key, raw)];
    });

    const bulkUpsert = db.transaction((rows) => {
      for (const [key, value] of rows) {
        upsertStmt.run(key, value);
      }
    });

    bulkUpsert(validated);

    const settings = fetchAll();
    res.json({ message: 'Settings updated successfully.', settings });
  } catch (err) {
    next(err);
  }
};

router.put('/',   requireAdmin, bulkSettingsHandler);
router.patch('/', requireAdmin, bulkSettingsHandler);

// ── PUT /settings/:key ────────────────────────────────────────────────────────
// Admin only — update a single setting. Body: { value: "..." }

router.put('/:key', requireAdmin, (req, res, next) => {
  try {
    const { key } = req.params;

    if (!ALL_KEYS.has(key)) {
      throw createError(404, `Unknown setting key: "${key}".`);
    }

    const { value: raw } = req.body;
    if (raw === undefined || raw === null) {
      throw createError(400, 'A "value" field is required in the request body.');
    }

    const value = validateSetting(key, raw);
    upsertStmt.run(key, value);

    const updated = db
      .prepare('SELECT key, value, updated_at FROM settings WHERE key = ?')
      .get(key);

    res.json({ message: `Setting "${key}" updated.`, setting: updated });
  } catch (err) {
    next(err);
  }
});

module.exports = router;