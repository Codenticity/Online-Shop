// src/routes/orders.js
const router = require('express').Router();
const db     = require('../db/client');
const { requireAuth, requireAdmin } = require('../middleware/auth');
const { createError } = require('../middleware/errorHandler');

// ── GET /api/orders  (admin: all orders | customer: their orders) ──────────
router.get('/', requireAuth, (req, res, next) => {
  try {
    const { status, page = 1, limit = 20 } = req.query;
    const offset = (Number(page) - 1) * Number(limit);
    const params = [];
    let where = [];

    if (req.user.role !== 'admin') {
      where.push('o.user_id = ?');
      params.push(req.user.id);
    }
    if (status) {
      where.push('o.status = ?');
      params.push(status);
    }

    const whereClause = where.length ? 'WHERE ' + where.join(' AND ') : '';

    const orders = db.prepare(`
      SELECT o.*, COUNT(oi.id) AS item_count
      FROM orders o
      LEFT JOIN order_items oi ON oi.order_id = o.id
      ${whereClause}
      GROUP BY o.id
      ORDER BY o.created_at DESC
      LIMIT ? OFFSET ?
    `).all(...params, Number(limit), offset);

    const { total } = db.prepare(`
      SELECT COUNT(*) AS total FROM orders o ${whereClause}
    `).get(...params);

    const parsed = orders.map(o => ({
      ...o,
      shipping_address: JSON.parse(o.shipping_address || '{}'),
    }));

    res.json({ orders: parsed, total, page: Number(page), pages: Math.ceil(total / limit) });
  } catch (err) { next(err); }
});

// ── GET /api/orders/:id ────────────────────────────────────────────────────
router.get('/:id', requireAuth, (req, res, next) => {
  try {
    const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id);
    if (!order) throw createError(404, 'Order not found.');

    // Customers can only see their own orders
    if (req.user.role !== 'admin' && order.user_id !== req.user.id) {
      throw createError(403, 'Access denied.');
    }

    const items = db.prepare('SELECT * FROM order_items WHERE order_id = ?').all(order.id);

    res.json({
      ...order,
      shipping_address: JSON.parse(order.shipping_address || '{}'),
      items,
    });
  } catch (err) { next(err); }
});

// ── PATCH /api/orders/:id/status  (admin only) ────────────────────────────
// Move an order through its lifecycle.
// Body: { status: 'fulfilled' }
router.patch('/:id/status', requireAdmin, (req, res, next) => {
  try {
    const { status } = req.body;
    const valid = ['pending', 'paid', 'fulfilled', 'refunded', 'cancelled'];
    if (!valid.includes(status)) {
      throw createError(400, `status must be one of: ${valid.join(', ')}`);
    }

    const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id);
    if (!order) throw createError(404, 'Order not found.');

    // When marking as refunded, restore stock
    if (status === 'refunded' && order.status === 'paid') {
      const items = db.prepare('SELECT * FROM order_items WHERE order_id = ?').all(order.id);
      const restock = db.transaction(() => {
        for (const item of items) {
          if (item.product_id) {
            db.prepare('UPDATE products SET stock = stock + ? WHERE id = ?')
              .run(item.quantity, item.product_id);
          }
        }
      });
      restock();
    }

    db.prepare('UPDATE orders SET status = ?, updated_at = ? WHERE id = ?')
      .run(status, Math.floor(Date.now() / 1000), order.id);

    res.json({ id: order.id, status });
  } catch (err) { next(err); }
});

module.exports = router;