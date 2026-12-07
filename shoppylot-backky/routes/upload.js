const express = require("express");
const path = require("path");
const fs = require("fs");
const multer = require("multer");
const { protect, requireAdmin } = require("../middleware/auth");

const router = express.Router();
const imageExtensions = {
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
  "image/gif": ".gif",
};

const uploadDir = path.join(__dirname, "..", "uploads", "products");
const marketingDir = path.join(__dirname, "..", "uploads", "marketing");
fs.mkdirSync(uploadDir, { recursive: true });
fs.mkdirSync(marketingDir, { recursive: true });

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, uploadDir),
  filename: (_req, file, cb) => {
    const extension = imageExtensions[file.mimetype];
    if (!extension) return cb(new Error("Unsupported image format"));
    cb(null, Date.now() + "-" + Math.round(Math.random() * 1e9) + extension);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 3 * 1024 * 1024 }, // 3MB
  fileFilter(_req, file, cb) {
    const allowed = Object.hasOwn(imageExtensions, file.mimetype);
    cb(allowed ? null : new Error("Only JPEG, PNG, WebP, and GIF images are allowed"), allowed);
  },
});

// POST /api/upload/product-image  (admin)
// multipart field name: image
router.post(
  "/product-image",
  protect,
  requireAdmin,
  (req, res) => {
    upload.single("image")(req, res, (err) => {
      if (err) {
        return res.status(400).json({ error: err.message || "Upload failed" });
      }
      if (!req.file) {
        return res.status(400).json({ error: "No image file" });
      }
      const base = process.env.API_PUBLIC_URL || `${req.protocol}://${req.get("host")}`;
      const url = `${base}/uploads/products/${req.file.filename}`;
      res.status(201).json({
        url,
        filename: req.file.filename,
        size: req.file.size,
      });
    });
  }
);


const marketingStorage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, marketingDir),
  filename: (_req, file, cb) => {
    const extension = imageExtensions[file.mimetype];
    if (!extension) return cb(new Error("Unsupported image format"));
    cb(null, Date.now() + "-" + Math.round(Math.random() * 1e9) + extension);
  },
});
const marketingUpload = multer({
  storage: marketingStorage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter(_req, file, cb) {
    const allowed = Object.hasOwn(imageExtensions, file.mimetype);
    cb(allowed ? null : new Error("Only JPEG, PNG, WebP, and GIF images are allowed"), allowed);
  },
});

// POST /api/upload/marketing-image  (admin) — campaign/homepage banners
router.post(
  "/marketing-image",
  protect,
  requireAdmin,
  (req, res) => {
    marketingUpload.single("image")(req, res, (err) => {
      if (err) return res.status(400).json({ error: err.message || "Upload failed" });
      if (!req.file) return res.status(400).json({ error: "No image file" });
      const base = process.env.API_PUBLIC_URL || `${req.protocol}://${req.get("host")}`;
      const url = `${base}/uploads/marketing/${req.file.filename}`;
      res.status(201).json({ url, filename: req.file.filename, size: req.file.size });
    });
  }
);


module.exports = router;
