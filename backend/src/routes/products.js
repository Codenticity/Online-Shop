// src/routes/products.js
// src/routes/products.js
const router = require('express').Router();
const db     = require('../db/client');
const { requireAdmin }  = require('../middleware/auth');
const { createError }   = require('../middleware/errorHandler');

function slugify(text) {
  return text.toLowerCase().trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

// ── GET /api/products/categories/all ──────────────────────────────────────────
// IMPORTANT: must be registered BEFORE /:slug or Express matches 'categories' as a slug.
router.get('/categories/all', (req, res, next) => {
  try {
    const categories = db.prepare('SELECT * FROM categories ORDER BY name').all();
    res.json(categories);
  } catch (err) { next(err); }
});

// ── GET /api/products ──────────────────────────────────────────────────────────
router.get('/', (req, res, next) => {
  try {
    const { category, featured, search, page = 1, limit = 20 } = req.query;
    const offset = (Number(page) - 1) * Number(limit);

    let where = ['p.active = 1'];
    const params = [];

    if (category) { where.push('c.slug = ?'); params.push(category); }
    if (featured === '1') { where.push('p.featured = 1'); }
    if (search) {
      where.push('(p.name LIKE ? OR p.description LIKE ?)');
      params.push(`%${search}%`, `%${search}%`);
    }

    const whereClause = where.length ? 'WHERE ' + where.join(' AND ') : '';

    const products = db.prepare(`
      SELECT p.id, p.name, p.slug, p.description,
        p.price, p.compare_price, p.stock, p.image_url, p.images,
        p.featured, p.created_at,
        c.name AS category_name, c.slug AS category_slug
      FROM products p
      LEFT JOIN categories c ON c.id = p.category_id
      ${whereClause}
      ORDER BY p.featured DESC, p.created_at DESC
      LIMIT ? OFFSET ?
    `).all(...params, Number(limit), offset);

    const { total } = db.prepare(`
      SELECT COUNT(*) AS total FROM products p
      LEFT JOIN categories c ON c.id = p.category_id
      ${whereClause}
    `).get(...params);

    const parsed = products.map(p => ({
      ...p,
      images: JSON.parse(p.images || '[]'),
      in_stock: p.stock > 0,
    }));

    res.json({ products: parsed, total, page: Number(page), pages: Math.ceil(total / limit) });
  } catch (err) { next(err); }
});

// ── GET /api/products/:slug ────────────────────────────────────────────────────
router.get('/:slug', (req, res, next) => {
  try {
    const product = db.prepare(`
      SELECT p.*, c.name AS category_name, c.slug AS category_slug
      FROM products p
      LEFT JOIN categories c ON c.id = p.category_id
      WHERE p.slug = ? AND p.active = 1
    `).get(req.params.slug);

    if (!product) throw createError(404, 'Product not found.');

    res.json({ ...product, images: JSON.parse(product.images || '[]'), in_stock: product.stock > 0 });
  } catch (err) { next(err); }
});

// ── POST /api/products  (admin) ────────────────────────────────────────────────
router.post('/', requireAdmin, (req, res, next) => {
  try {
    const { name, description = '', price, compare_price, stock = 0,
            category_id, image_url = '', images = [], featured = 0 } = req.body;

    if (!name || price === undefined) throw createError(400, 'name and price are required.');
    if (price < 0) throw createError(400, 'Price cannot be negative.');

    let slug = slugify(name);
    let existing = db.prepare('SELECT id FROM products WHERE slug = ?').get(slug);
    let counter = 1;
    while (existing) {
      slug = `${slugify(name)}-${counter++}`;
      existing = db.prepare('SELECT id FROM products WHERE slug = ?').get(slug);
    }

    const result = db.prepare(`
      INSERT INTO products (name, slug, description, price, compare_price, stock, category_id, image_url, images, featured)
      VALUES (@name, @slug, @description, @price, @compare_price, @stock, @category_id, @image_url, @images, @featured)
    `).run({ name, slug, description, price, compare_price: compare_price || null,
              stock, category_id: category_id || null, image_url,
              images: JSON.stringify(images), featured: featured ? 1 : 0 });

    const product = db.prepare('SELECT * FROM products WHERE rowid = ?').get(result.lastInsertRowid);
    res.status(201).json({ ...product, images: JSON.parse(product.images) });
  } catch (err) { next(err); }
});

// ── PATCH /api/products/:id  (admin) ──────────────────────────────────────────
router.patch('/:id', requireAdmin, (req, res, next) => {
  try {
    const product = db.prepare('SELECT * FROM products WHERE id = ?').get(req.params.id);
    if (!product) throw createError(404, 'Product not found.');

    const allowed = ['name','description','price','compare_price','stock',
                     'category_id','image_url','images','featured','active'];
    const updates = {};

    for (const key of allowed) {
      if (req.body[key] !== undefined) {
        updates[key] = key === 'images' ? JSON.stringify(req.body[key]) : req.body[key];
      }
    }
    if (req.body.name) updates.slug = slugify(req.body.name);
    if (Object.keys(updates).length === 0) throw createError(400, 'No valid fields to update.');

    updates.updated_at = Math.floor(Date.now() / 1000);
    const sets = Object.keys(updates).map(k => `${k} = @${k}`).join(', ');
    db.prepare(`UPDATE products SET ${sets} WHERE id = @id`).run({ ...updates, id: req.params.id });

    const updated = db.prepare('SELECT * FROM products WHERE id = ?').get(req.params.id);
    res.json({ ...updated, images: JSON.parse(updated.images) });
  } catch (err) { next(err); }
});

// ── PATCH /api/products/:id/stock  (admin) ────────────────────────────────────
router.patch('/:id/stock', requireAdmin, (req, res, next) => {
  try {
    const { stock } = req.body;
    if (stock === undefined || stock < 0) throw createError(400, 'stock must be a non-negative integer.');

    db.prepare('UPDATE products SET stock = ?, updated_at = ? WHERE id = ?')
      .run(Math.floor(stock), Math.floor(Date.now() / 1000), req.params.id);

    const product = db.prepare('SELECT id, name, stock FROM products WHERE id = ?').get(req.params.id);
    if (!product) throw createError(404, 'Product not found.');
    res.json(product);
  } catch (err) { next(err); }
});

// ── DELETE /api/products/:id  (admin) ─────────────────────────────────────────
router.delete('/:id', requireAdmin, (req, res, next) => {
  try {
    const result = db.prepare('UPDATE products SET active = 0, updated_at = ? WHERE id = ?')
      .run(Math.floor(Date.now() / 1000), req.params.id);

    if (result.changes === 0) throw createError(404, 'Product not found.');
    res.json({ message: 'Product archived.' });
  } catch (err) { next(err); }
});

module.exports = router;