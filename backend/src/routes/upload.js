// src/routes/upload.js
// Admin-only image upload. Files go to Cloudinary; we store the URL, not the file.
// multer stores the upload in memory temporarily — never hits the filesystem.
const router    = require('express').Router();
const multer    = require('multer');
const cloudinary = require('cloudinary').v2;
const { requireAdmin } = require('../middleware/auth');
const { createError }  = require('../middleware/errorHandler');

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key:    process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },  // 5 MB
  fileFilter: (req, file, cb) => {
    if (file.mimetype.startsWith('image/')) cb(null, true);
    else cb(createError(400, 'Only image files are allowed.'));
  },
});

// ── POST /api/upload  (admin only) ────────────────────────────────────────
// Accepts: multipart/form-data with field name "image"
// Returns: { url, public_id }
router.post('/', requireAdmin, upload.single('image'), async (req, res, next) => {
  try {
    if (!req.file) throw createError(400, 'No file uploaded.');

    // Upload to Cloudinary from buffer
    const result = await new Promise((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(
        { folder: 'shop/products', transformation: [{ width: 1200, crop: 'limit' }] },
        (err, result) => err ? reject(err) : resolve(result)
      );
      stream.end(req.file.buffer);
    });

    res.json({ url: result.secure_url, public_id: result.public_id });
  } catch (err) { next(err); }
});

module.exports = router;