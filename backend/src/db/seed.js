// src/db/seed.js
// Run after init: npm run db:seed
// Wipes existing seed data and re-inserts — safe to run multiple times.
// ─────────────────────────────────────────────────────────────────────────────
require('dotenv').config();
const bcrypt = require('bcryptjs');
const db     = require('./client');

async function seed() {

  // ── 1. Admin user ─────────────────────────────────────────────────────────
  const email    = process.env.ADMIN_EMAIL    || 'admin@store.com';
  const password = process.env.ADMIN_PASSWORD || 'admin123';
  const hash     = await bcrypt.hash(password, 12);

  db.prepare(`
    INSERT INTO users (email, password, name, role)
    VALUES (?, ?, 'Store Admin', 'admin')
    ON CONFLICT(email) DO UPDATE SET password = excluded.password
  `).run(email, hash);

  console.log(`✅  Admin user: ${email} / ${password}  (change in .env before deploy)`);

  // ── 2. Categories ─────────────────────────────────────────────────────────
  const cats = [
    { name: 'T-Shirts',  slug: 't-shirts'  },
    { name: 'Hoodies',   slug: 'hoodies'   },
    { name: 'Accessories', slug: 'accessories' },
  ];

  db.prepare('DELETE FROM categories').run();
  const insertCat = db.prepare(`
    INSERT OR IGNORE INTO categories (name, slug) VALUES (@name, @slug)
  `);
  const insertAllCats = db.transaction(rows => rows.forEach(r => insertCat.run(r)));
  insertAllCats(cats);

  const catMap = {};
  db.prepare('SELECT id, slug FROM categories').all()
    .forEach(r => { catMap[r.slug] = r.id; });

  // ── 3. Products ───────────────────────────────────────────────────────────
  // Prices in cents: 29900 = R299.00
  const products = [
    {
      name: 'Classic White Tee',
      slug: 'classic-white-tee',
      description: 'A clean, premium-weight 100% cotton t-shirt. Relaxed fit, ribbed collar.',
      price: 29900,
      compare_price: null,
      stock: 42,
      category_id: catMap['t-shirts'],
      image_url: 'https://images.unsplash.com/photo-1521572163474-6864f9cf17ab?w=600',
      featured: 1,
    },
    {
      name: 'Graphic Black Tee',
      slug: 'graphic-black-tee',
      description: 'Bold front graphic print on a heavyweight black base. Pre-shrunk.',
      price: 34900,
      compare_price: 44900,
      stock: 17,
      category_id: catMap['t-shirts'],
      image_url: 'https://images.unsplash.com/photo-1503341504253-dff4815485f1?w=600',
      featured: 0,
    },
    {
      name: 'Essential Hoodie',
      slug: 'essential-hoodie',
      description: 'Heavyweight 380gsm fleece. Kangaroo pocket, adjustable drawcord.',
      price: 69900,
      compare_price: null,
      stock: 8,
      category_id: catMap['hoodies'],
      image_url: 'https://images.unsplash.com/photo-1556821840-3a63f15732ce?w=600',
      featured: 1,
    },
    {
      name: 'Zip-Up Hoodie',
      slug: 'zip-up-hoodie',
      description: 'Full-zip fleece with twin front pockets and a soft brushed interior.',
      price: 79900,
      compare_price: null,
      stock: 0,           // intentionally out of stock to test disabled buy button
      category_id: catMap['hoodies'],
      image_url: 'https://images.unsplash.com/photo-1509942774463-acf339cf87d5?w=600',
      featured: 0,
    },
    {
      name: 'Logo Cap',
      slug: 'logo-cap',
      description: 'Six-panel structured cap, adjustable strap, embroidered logo.',
      price: 24900,
      compare_price: null,
      stock: 30,
      category_id: catMap['accessories'],
      image_url: 'https://images.unsplash.com/photo-1588850561407-ed78c282e89b?w=600',
      featured: 1,
    },
  ];

  db.prepare('DELETE FROM order_items').run();
  db.prepare('DELETE FROM orders').run();
  db.prepare('DELETE FROM products').run();

  const insertProduct = db.prepare(`
    INSERT INTO products
      (name, slug, description, price, compare_price, stock, category_id, image_url, featured)
    VALUES
      (@name, @slug, @description, @price, @compare_price, @stock, @category_id, @image_url, @featured)
  `);

  const insertAll = db.transaction(rows => rows.forEach(r => insertProduct.run(r)));
  insertAll(products);

  console.log(`✅  Seeded ${products.length} products across ${cats.length} categories.`);

  // ── 4. Sample discount code ────────────────────────────────────────────────
  db.prepare(`
    INSERT OR IGNORE INTO discount_codes (code, type, value, min_order)
    VALUES ('WELCOME10', 'percent', 10, 0)
  `).run();

  console.log('✅  Discount code: WELCOME10 (10% off any order)');
  console.log('\n🚀  Seed complete. Run: npm run dev');
}

seed().catch(err => {
  console.error('Seed failed:', err);
  process.exit(1);
});