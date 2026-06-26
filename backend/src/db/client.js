// src/db/client.js
// ─────────────────────────────────────────────────────────────────────────────
// Single SQLite connection used by every route and service.
// To switch to PostgreSQL in production:
//   1. npm install pg
//   2. Replace this file with a pg.Pool using process.env.DATABASE_URL
//   3. Change ? placeholders to $1, $2, ... in every query
//   4. Replace .prepare().run() / .get() / .all() with pool.query()
// Everything else in the app stays the same.
// ─────────────────────────────────────────────────────────────────────────────
const path    = require('path');
const Database = require('better-sqlite3');
require('dotenv').config();

const dbPath = process.env.DATABASE_PATH
  ? path.resolve(process.env.DATABASE_PATH)
  : path.join(__dirname, 'shop.db');

const db = new Database(dbPath);

// WAL mode: much faster writes, safe for concurrent reads
db.pragma('journal_mode = WAL');
// Enforce foreign key constraints (SQLite ignores them by default)
db.pragma('foreign_keys = ON');

module.exports = db;