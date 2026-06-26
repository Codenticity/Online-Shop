// src/routes/stripe.js
// ─────────────────────────────────────────────────────────────────────────────
// Two endpoints:
//   POST /api/stripe/create-session  — called by frontend to start checkout
//   POST /api/stripe/webhook         — called by Stripe after payment
//
// The webhook is where stock is decremented and the order is marked 'paid'.
// This is intentional — we never trust the frontend to confirm payment.
// ─────────────────────────────────────────────────────────────────────────────
const router = require('express').Router();
const db     = require('../db/client');
const { createError } = require('../middleware/errorHandler');

let stripe;
function getStripe() {
  if (!stripe) stripe = require('stripe')(process.env.STRIPE_SECRET_KEY);
  return stripe;
}

// ── POST /api/stripe/create-session ───────────────────────────────────────
// Body: { items: [{ product_id, quantity }], guest_email?, shipping_address? }
// Returns: { url } — redirect the browser here
router.post('/create-session', async (req, res, next) => {
  try {
    const { items, guest_email, guest_name, shipping_address = {} } = req.body;

    if (!items || !Array.isArray(items) || items.length === 0) {
      throw createError(400, 'Cart is empty.');
    }

    const settings = db.prepare('SELECT key, value FROM settings').all()
      .reduce((acc, r) => { acc[r.key] = r.value; return acc; }, {});

    // ── Validate each item and check stock ──────────────────────────────────
    const lineItems = [];
    const orderItems = [];

    for (const { product_id, quantity } of items) {
      const product = db.prepare(
        'SELECT * FROM products WHERE id = ? AND active = 1'
      ).get(product_id);

      if (!product) throw createError(400, `Product ${product_id} not found.`);
      if (product.stock < quantity) {
        throw createError(400, `Only ${product.stock} units of "${product.name}" left in stock.`);
      }

      lineItems.push({
        price_data: {
          currency: settings.store_currency?.toLowerCase() || 'zar',
          product_data: {
            name: product.name,
            images: product.image_url ? [product.image_url] : [],
          },
          unit_amount: product.price,    // already in cents
        },
        quantity,
      });

      orderItems.push({
        product_id: product.id,
        product_name: product.name,
        product_image: product.image_url,
        quantity,
        unit_price: product.price,
        total_price: product.price * quantity,
      });
    }

    // ── Compute totals ───────────────────────────────────────────────────────
    const subtotal      = orderItems.reduce((s, i) => s + i.total_price, 0);
    const shippingCost  = subtotal >= Number(settings.free_shipping_threshold || 50000)
                          ? 0
                          : Number(settings.shipping_cost || 8000);
    const taxRate       = Number(settings.tax_rate || 15) / 100;
    const taxAmount     = Math.round(subtotal * taxRate);
    const total         = subtotal + shippingCost + taxAmount;

    // ── Create a pending order in our DB first ───────────────────────────────
    const orderId = require('crypto').randomUUID().replace(/-/g,'');
    db.prepare(`
      INSERT INTO orders
        (id, user_id, guest_email, guest_name, status,
         subtotal, shipping_cost, tax_amount, total, currency, shipping_address)
      VALUES
        (?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?, ?)
    `).run(
      orderId, req.user?.id || null, guest_email || null, guest_name || null,
      subtotal, shippingCost, taxAmount, total,
      settings.store_currency || 'ZAR',
      JSON.stringify(shipping_address)
    );

    const insertItem = db.prepare(`
      INSERT INTO order_items (order_id, product_id, product_name, product_image, quantity, unit_price, total_price)
      VALUES (@order_id, @product_id, @product_name, @product_image, @quantity, @unit_price, @total_price)
    `);
    db.transaction(() => orderItems.forEach(i => insertItem.run({ order_id: orderId, ...i })))();

    // ── Create Stripe checkout session ───────────────────────────────────────
    const session = await getStripe().checkout.sessions.create({
      payment_method_types: ['card'],
      mode: 'payment',
      line_items: lineItems,
      customer_email: guest_email || undefined,
      metadata: { order_id: orderId },
      success_url: `${process.env.FRONTEND_URL}/order-success.html?order=${orderId}`,
      cancel_url:  `${process.env.FRONTEND_URL}/cart.html`,
    });

    // Store the Stripe session ID so the webhook can look up this order
    db.prepare('UPDATE orders SET stripe_session_id = ? WHERE id = ?').run(session.id, orderId);

    res.json({ url: session.url });
  } catch (err) { next(err); }
});

// ── POST /api/stripe/webhook ───────────────────────────────────────────────
// Stripe sends this after payment. Raw body is required for signature verification.
// Express.json() is bypassed for this route — see server.js.
router.post('/webhook', (req, res) => {
  const sig    = req.headers['stripe-signature'];
  let event;

  try {
    event = getStripe().webhooks.constructEvent(
      req.body,                              // raw Buffer
      sig,
      process.env.STRIPE_WEBHOOK_SECRET
    );
  } catch (err) {
    console.error('Webhook signature failed:', err.message);
    return res.status(400).send(`Webhook Error: ${err.message}`);
  }

  if (event.type === 'checkout.session.completed') {
    const session = event.data.object;
    const orderId = session.metadata.order_id;

    // ── Mark paid + decrement stock (one transaction — all or nothing) ───────
    const fulfil = db.transaction(() => {
      const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
      if (!order || order.status !== 'pending') return; // already processed

      db.prepare(`
        UPDATE orders
        SET status = 'paid', stripe_payment_intent = ?, updated_at = ?
        WHERE id = ?
      `).run(session.payment_intent, Math.floor(Date.now() / 1000), orderId);

      const items = db.prepare('SELECT * FROM order_items WHERE order_id = ?').all(orderId);
      for (const item of items) {
        if (item.product_id) {
          // Clamp to 0 — cannot go negative
          db.prepare(`
            UPDATE products
            SET stock = MAX(0, stock - ?), updated_at = ?
            WHERE id = ?
          `).run(item.quantity, Math.floor(Date.now() / 1000), item.product_id);
        }
      }

      console.log(`✅  Order ${orderId} paid. Stock decremented.`);
    });

    try {
      fulfil();
      // Email is sent by a separate service — see services/email.js (step 9)
    } catch (err) {
      console.error('Failed to fulfil order:', err.message);
      return res.status(500).send('Internal error.');
    }
  }

  res.json({ received: true });
});

module.exports = router;