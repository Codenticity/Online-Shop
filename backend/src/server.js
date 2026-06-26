// src/server.js
// ─────────────────────────────────────────────────────────────────────────────
// Entry point. Reads .env, configures middleware, mounts routes, starts server.
// ─────────────────────────────────────────────────────────────────────────────
require('dotenv').config();
const express      = require('express');
const helmet       = require('helmet');
const cors         = require('cors');
const rateLimit    = require('express-rate-limit');
const cookieParser = require('cookie-parser');

const { errorHandler } = require('./middleware/errorHandler');

// ── Route modules ─────────────────────────────────────────────────────────
const authRoutes     = require('./routes/auth');
const productRoutes  = require('./routes/products');
const orderRoutes    = require('./routes/orders');
const stripeRoutes   = require('./routes/stripe');
const uploadRoutes   = require('./routes/upload');
const settingsRoutes = require('./routes/settings');

const app  = express();
const PORT = process.env.PORT || 5000;

// ── Security headers (helmet) ─────────────────────────────────────────────
app.use(helmet());

// ── CORS — only allow our frontend origin ─────────────────────────────────
app.use(cors({
  origin:      process.env.FRONTEND_URL || 'http://localhost:5500',
  methods:     ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
  credentials: true,   // required for the httpOnly refresh cookie
}));

// ── Rate limiting — global ────────────────────────────────────────────────
// 100 requests per minute per IP. Stripe webhook is exempted below.
app.use(rateLimit({
  windowMs: 60 * 1000,
  max: 100,
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) => req.path === '/api/stripe/webhook',
}));

// ── Tighter limit on auth routes (prevent brute force) ───────────────────
app.use('/api/auth', rateLimit({ windowMs: 15 * 60 * 1000, max: 20 }));

// ── Cookie parsing (needed for httpOnly refresh token cookie) ────────────
app.use(cookieParser());

// ── IMPORTANT: Stripe webhook needs raw body for signature verification ───
// This route MUST be mounted BEFORE express.json() so the body stays raw.
app.use('/api/stripe/webhook',
  express.raw({ type: 'application/json' }),
  stripeRoutes
);

// ── Body parsing (all other routes) ──────────────────────────────────────
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// ── Health check ──────────────────────────────────────────────────────────
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', env: process.env.NODE_ENV, ts: Date.now() });
});

// ── Route mounting ────────────────────────────────────────────────────────
app.use('/api/auth',     authRoutes);
app.use('/api/products', productRoutes);
app.use('/api/orders',   orderRoutes);
app.use('/api/stripe',   stripeRoutes);
app.use('/api/upload',   uploadRoutes);
app.use('/api/settings', settingsRoutes);

// ── 404 for unknown API routes ────────────────────────────────────────────
app.use('/api/*', (req, res) => {
  res.status(404).json({ error: `Route ${req.method} ${req.path} not found.` });
});

// ── Centralised error handler ─────────────────────────────────────────────
app.use(errorHandler);

// ── Start ─────────────────────────────────────────────────────────────────
app.listen(PORT, () => {
  console.log(`
  🛒  Shop API running
  ───────────────────────────────────
  Local:   http://localhost:${PORT}
  Health:  http://localhost:${PORT}/api/health
  Env:     ${process.env.NODE_ENV || 'development'}
  ───────────────────────────────────
  Run  npm run db:init  if this is your first start.
  `);
});

module.exports = app;