// src/db/init.js
// Run once: npm run db:init
// Safe to re-run — uses CREATE TABLE IF NOT EXISTS throughout.
// ─────────────────────────────────────────────────────────────────────────────
const db = require('../db/client');

function initDatabase() {
  db.exec(`

    -- ── Users ──────────────────────────────────────────────────────────────
    -- role: 'admin' can access the admin panel; 'customer' is a buyer account.
    -- Buyer accounts are optional — guest checkout is supported.
    CREATE TABLE IF NOT EXISTS users (
      id         TEXT    PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
      email      TEXT    NOT NULL UNIQUE,
      password   TEXT    NOT NULL,          -- bcrypt hash, never plaintext
      name       TEXT    NOT NULL DEFAULT '',
      role       TEXT    NOT NULL DEFAULT 'customer' CHECK(role IN ('admin','customer')),
      created_at INTEGER NOT NULL DEFAULT (unixepoch()),
      updated_at INTEGER NOT NULL DEFAULT (unixepoch())
    );

    -- ── Categories ─────────────────────────────────────────────────────────
    CREATE TABLE IF NOT EXISTS categories (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      name       TEXT    NOT NULL UNIQUE,
      slug       TEXT    NOT NULL UNIQUE,   -- url-safe: 't-shirts', 'hoodies'
      created_at INTEGER NOT NULL DEFAULT (unixepoch())
    );

    -- ── Products ───────────────────────────────────────────────────────────
    -- stock = 0  → buy button disabled on storefront
    -- active = 0 → product hidden from storefront (soft-delete for admin)
    CREATE TABLE IF NOT EXISTS products (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      name         TEXT    NOT NULL,
      slug         TEXT    NOT NULL UNIQUE,  -- url-safe product identifier
      description  TEXT    NOT NULL DEFAULT '',
      price        INTEGER NOT NULL,         -- stored in CENTS (e.g. 2999 = R29.99)
      compare_price INTEGER,                 -- original price for 'sale' badge (cents)
      stock        INTEGER NOT NULL DEFAULT 0 CHECK(stock >= 0),
      category_id  INTEGER REFERENCES categories(id) ON DELETE SET NULL,
      image_url    TEXT    NOT NULL DEFAULT '',
      images       TEXT    NOT NULL DEFAULT '[]',  -- JSON array of extra image URLs
      active       INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
      featured     INTEGER NOT NULL DEFAULT 0 CHECK(featured IN (0,1)),
      created_at   INTEGER NOT NULL DEFAULT (unixepoch()),
      updated_at   INTEGER NOT NULL DEFAULT (unixepoch())
    );

    -- ── Orders ─────────────────────────────────────────────────────────────
    -- status flow: pending → paid → fulfilled → refunded
    --              pending → cancelled   (payment abandoned)
    -- stock is decremented ONLY when status moves to 'paid' (via Stripe webhook)
    CREATE TABLE IF NOT EXISTS orders (
      id                  TEXT    PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
      user_id             TEXT    REFERENCES users(id) ON DELETE SET NULL,
      guest_email         TEXT,              -- for guest checkouts
      guest_name          TEXT,
      status              TEXT    NOT NULL DEFAULT 'pending'
                            CHECK(status IN ('pending','paid','fulfilled','refunded','cancelled')),
      subtotal            INTEGER NOT NULL,  -- cents
      shipping_cost       INTEGER NOT NULL DEFAULT 0,
      discount_amount     INTEGER NOT NULL DEFAULT 0,
      tax_amount          INTEGER NOT NULL DEFAULT 0,
      total               INTEGER NOT NULL,  -- cents
      currency            TEXT    NOT NULL DEFAULT 'ZAR',
      shipping_address    TEXT    NOT NULL DEFAULT '{}',  -- JSON
      stripe_session_id   TEXT    UNIQUE,
      stripe_payment_intent TEXT,
      discount_code       TEXT,
      notes               TEXT,
      created_at          INTEGER NOT NULL DEFAULT (unixepoch()),
      updated_at          INTEGER NOT NULL DEFAULT (unixepoch())
    );

    -- ── Order items ────────────────────────────────────────────────────────
    -- Snapshot price at time of purchase — product price may change later
    CREATE TABLE IF NOT EXISTS order_items (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id    TEXT    NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      product_id  INTEGER REFERENCES products(id) ON DELETE SET NULL,
      product_name TEXT   NOT NULL,   -- snapshot
      product_image TEXT  NOT NULL DEFAULT '',
      quantity    INTEGER NOT NULL CHECK(quantity > 0),
      unit_price  INTEGER NOT NULL,   -- cents, snapshot at time of order
      total_price INTEGER NOT NULL    -- cents, quantity * unit_price
    );

    -- ── Discount codes ─────────────────────────────────────────────────────
    -- type: 'percent' = 10 means 10% off | 'fixed' = 500 means R5.00 off
    CREATE TABLE IF NOT EXISTS discount_codes (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      code         TEXT    NOT NULL UNIQUE COLLATE NOCASE,
      type         TEXT    NOT NULL CHECK(type IN ('percent','fixed')),
      value        INTEGER NOT NULL,
      min_order    INTEGER NOT NULL DEFAULT 0,    -- minimum order total in cents
      max_uses     INTEGER,                        -- NULL = unlimited
      uses         INTEGER NOT NULL DEFAULT 0,
      active       INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
      expires_at   INTEGER,                        -- unix timestamp, NULL = no expiry
      created_at   INTEGER NOT NULL DEFAULT (unixepoch())
    );
    
    -- ── Refresh tokens ──────────────────────────────────────────────────────
    -- Stores hashed refresh tokens. One user can have multiple (multi-device).
    -- Tokens are rotated on every refresh and revoked on logout/password change.
    CREATE TABLE IF NOT EXISTS refresh_tokens (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id     TEXT    NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token_hash  TEXT    NOT NULL,
      expires_at  INTEGER NOT NULL,
      ip_address  TEXT,
      user_agent  TEXT,
      created_at  INTEGER NOT NULL DEFAULT (unixepoch())
    );

    


    -- ── Store settings ─────────────────────────────────────────────────────
    -- One row per setting key. Client edits these from the admin Settings page.
    CREATE TABLE IF NOT EXISTS settings (
      key        TEXT PRIMARY KEY,
      value      TEXT NOT NULL,
      updated_at INTEGER NOT NULL DEFAULT (unixepoch())
    );

    -- ── Indexes ────────────────────────────────────────────────────────────
    CREATE INDEX IF NOT EXISTS idx_products_slug      ON products(slug);
    CREATE INDEX IF NOT EXISTS idx_products_active    ON products(active);
    CREATE INDEX IF NOT EXISTS idx_products_category  ON products(category_id);
    CREATE INDEX IF NOT EXISTS idx_orders_status      ON orders(status);
    CREATE INDEX IF NOT EXISTS idx_orders_stripe      ON orders(stripe_session_id);
    CREATE INDEX IF NOT EXISTS idx_order_items_order  ON order_items(order_id);
    CREATE INDEX IF NOT EXISTS idx_refresh_tokens_user    ON refresh_tokens(user_id);
    CREATE INDEX IF NOT EXISTS idx_refresh_tokens_expires ON refresh_tokens(expires_at);
  `);

  // Default store settings — client overwrites these from the admin panel
  const defaults = [
    ['store_name',      'My Store'],
    ['store_currency',  'ZAR'],
    ['store_logo',      ''],
    ['tax_rate',        '15'],      // percentage
    ['free_shipping_threshold', '50000'],  // cents (R500)
    ['shipping_cost',   '8000'],   // cents (R80)
  ];

  const upsert = db.prepare(`
    INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)
  `);

  const insertAll = db.transaction((rows) => {
    for (const [key, value] of rows) upsert.run(key, value);
  });

  insertAll(defaults);

  console.log('✅  Database initialised — tables and default settings created.');
}

initDatabase();