const express = require("express");
const multer = require("multer");
const axios = require("axios");
const Product = require("../models/Product");
const Review = require("../models/Review");
const Order = require("../models/Order");
const { protect } = require("../middleware/auth");
const { cleanProductDescription } = require("../services/productDescription");

const router = express.Router();

/**
 * A product is listable on the storefront when it is active, has at least one
 * image, and either:
 *  - has positive top-level stock, or
 *  - has at least one variant with stock > 0
 * Supplier VID is still required at cart/checkout (productSelection), but we
 * do not hide the product from the home page solely for a missing VID so the
 * admin can see and correct it.
 */
function isListable(product) {
  // Active + at least one usable image. Stock is enforced at cart/checkout, not hidden from home.
  if (!product || product.status !== "active") return false;
  const images = Array.isArray(product.imageUrls) ? product.imageUrls : [];
  return images.some(
    (u) => typeof u === "string" && (u.startsWith("https://") || u.startsWith("/uploads/"))
  );
}

/** Public storefront DTO — hide supplier identity; keep variant IDs needed for cart. */
function toPublicProduct(product) {
  const variants = Array.isArray(product.variants)
    ? product.variants.map((v) => ({
        shopilotsVariantId: v.shopilotsVariantId,
        shopilotsSku: v.shopilotsSku,
        supplierVariantId: v.supplierVariantId || v.vid || "",
        vid: v.supplierVariantId || v.vid || "",
        variantSku: v.variantSku,
        variantName: v.variantName,
        variantKey: v.variantKey,
        attributes: v.attributes,
        color: v.color,
        size: v.size,
        priceKobo: v.priceKobo,
        imageUrl: v.imageUrl,
        stock: v.stock,
        isAvailable: v.isAvailable,
      }))
    : [];
  return {
    _id: product._id,
    shopilotsId: product.shopilotsId,
    title: product.title,
    description: cleanProductDescription(product.description),
    brand: product.brand,
    priceKobo: product.priceKobo,
    oldPriceKobo: product.oldPriceKobo,
    category: product.category,
    subcategory: product.subcategory,
    productType: product.productType,
    tags: product.tags,
    imageUrls: product.imageUrls,
    variants,
    stock: product.stock,
    badge: product.badge,
    salePct: product.salePct,
    status: product.status,
    shipping: product.shipping || { mode: "manual", feeKobo: 0 },
    sizeGuide: product.sizeGuide || { headers: [], rows: [] },
    colourImages: (() => {
      const src = product.colourImages;
      if (!src) return {};
      if (src instanceof Map) {
        const o = {};
        src.forEach((v, k) => { o[String(k)] = v; });
        return o;
      }
      return typeof src === "object" ? src : {};
    })(),
    supplier: { name: "ShopiLots" },
  };
}

// GET /api/products?cat=&q=&page=&limit=
router.get("/", async (req, res) => {
  try {
    const { cat, q } = req.query;
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, Number.parseInt(req.query.limit, 10) || 20));
    const filter = {
      status: "active",
      // Include supplier-imported AND manually uploaded products in the public catalogue.
      // Cart/checkout still blocks purchases when stock is unavailable.
      $or: [
        { imageUrls: { $elemMatch: { $regex: /^https:\/\// } } },
        { imageUrls: { $elemMatch: { $regex: /^\// } } },
      ],
    };
    if (cat && typeof cat === "string") filter.category = cat.slice(0, 100);
    if (q && typeof q === "string") {
      const escapedQuery = q.slice(0, 100).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      filter.$and = (filter.$and || []).concat({
        $or: [
          { title: new RegExp(escapedQuery, "i") },
          { description: new RegExp(escapedQuery, "i") },
        ],
      });
    }
    const skip = (page - 1) * limit;
    // Fetch a bit more than needed then filter in JS so nested variant stock works
    // consistently across MongoDB versions.
    const [rawItems, total] = await Promise.all([
      Product.find(filter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(Math.min(limit * 2, 100))
        .lean(),
      Product.countDocuments(filter),
    ]);
    const items = rawItems
      .filter(isListable)
      .slice(0, limit)
      .map(toPublicProduct);
    res.json({
      items,
      total,
      page,
      pages: Math.ceil(total / limit) || 1,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Failed to list products" });
  }
});

// GET /api/products/:id
router.get("/:id", async (req, res) => {
  try {
    const product = await Product.findOne({
      _id: req.params.id,

      status: "active",
    }).lean();
    if (!product || !isListable(product)) {
      return res.status(404).json({ error: "Product not found" });
    }
    res.json(toPublicProduct(product));
  } catch (err) {
    res.status(400).json({ error: "Invalid product id" });
  }
});

// GET /api/products/:id/reviews
router.get("/:id/reviews", async (req, res) => {
  try {
    const productId = req.params.id;
    const reviews = await Review.find({ productId })
      .sort({ createdAt: -1 })
      .limit(50)
      .lean();
    const average = reviews.length
      ? reviews.reduce((sum, r) => sum + Number(r.rating || 0), 0) / reviews.length
      : 0;
    res.json({
      reviews: reviews.map((r) => ({
        rating: r.rating,
        comment: r.comment,
        authorName: r.authorName || "Customer",
        createdAt: r.createdAt,
        imageUrls: r.imageUrls || [],
      })),
      average,
      count: reviews.length,
    });
  } catch (err) {
    res.status(400).json({ error: "Could not load reviews" });
  }
});

// POST /api/products/:id/reviews  (authenticated; prefer buyers)
router.post("/:id/reviews", protect, async (req, res) => {
  try {
    const productId = req.params.id;
    const product = await Product.findById(productId).select("_id").lean();
    if (!product) return res.status(404).json({ error: "Product not found" });

    const rating = Number(req.body.rating);
    const comment = String(req.body.comment || "").trim().slice(0, 2000);
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
      return res.status(400).json({ error: "Rating must be an integer from 1 to 5." });
    }
    if (!comment) {
      return res.status(400).json({ error: "Please write a short comment." });
    }

    // Prefer customers who ordered this product; still allow authenticated users.
    const hasOrder = await Order.exists({
      userId: req.user._id,
      "items.productId": productId,
      status: { $in: ["paid", "processing", "shipped", "delivered"] },
    });

    const authorName =
      String(req.user.name || req.user.email || "Customer").split("@")[0];

    const review = await Review.findOneAndUpdate(
      { productId, userId: req.user._id },
      {
        productId,
        userId: req.user._id,
        authorName,
        rating,
        comment,
        imageUrls: Array.isArray(req.body.imageUrls) ? req.body.imageUrls.slice(0, 3) : [],
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    res.status(201).json({
      review: {
        rating: review.rating,
        comment: review.comment,
        authorName: review.authorName,
        createdAt: review.createdAt,
      },
      verifiedPurchase: !!hasOrder,
    });
  } catch (err) {
    if (err.code === 11000) {
      return res.status(409).json({ error: "You already reviewed this product." });
    }
    console.error(err);
    res.status(400).json({ error: err.message || "Could not save review" });
  }
});


// ---------- Visual product search ----------
const visualUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter(_req, file, cb) {
    const ok = /^image\/(jpeg|png|webp|gif)$/i.test(file.mimetype);
    cb(ok ? null : new Error("Only JPEG, PNG, WebP, and GIF images are allowed"), ok);
  },
});

// POST /api/products/visual-search/local — catalogue images for client ranking
router.post("/visual-search/local", async (req, res) => {
  try {
    const limit = Math.min(200, Math.max(8, Number(req.body?.limit) || 120));
    // Lean payload for faster cam-scanner matching (client ranks by image fingerprint)
    const items = await Product.find({
      status: "active",
      imageUrls: { $elemMatch: { $regex: /^(https:\/\/|\/uploads\/)/ } },
    })
      .select("title imageUrls priceKobo oldPriceKobo category status variants colourImages badge salePct stock")
      .sort({ updatedAt: -1 })
      .limit(limit)
      .lean();
    const products = items.filter(isListable).map((p) => toPublicProduct(p));
    res.json({ products, count: products.length });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Could not load products for visual search" });
  }
});

// POST /api/products/visual-search — optional external service
router.post("/visual-search", (req, res) => {
  visualUpload.single("image")(req, res, async (err) => {
    if (err) return res.status(400).json({ error: err.message || "Invalid image" });
    if (!req.file) return res.status(400).json({ error: "Image file required" });

    const serviceUrl = process.env.VISUAL_SEARCH_URL;
    if (!serviceUrl) {
      return res.status(501).json({
        error: "External visual search is not configured",
        code: "VISUAL_SEARCH_NOT_CONFIGURED",
        hint: "Set VISUAL_SEARCH_URL (and optional VISUAL_SEARCH_API_KEY), or use client-side local ranking.",
      });
    }

    try {
      const FormData = require("form-data");
      const form = new FormData();
      form.append("image", req.file.buffer, {
        filename: req.file.originalname || "capture.jpg",
        contentType: req.file.mimetype,
      });
      const headers = { ...form.getHeaders() };
      if (process.env.VISUAL_SEARCH_API_KEY) {
        headers.Authorization = "Bearer " + process.env.VISUAL_SEARCH_API_KEY;
      }
      const response = await axios.post(serviceUrl, form, {
        headers,
        timeout: 30000,
        maxContentLength: 10 * 1024 * 1024,
      });
      const payload = response.data || {};
      // Expect { productIds: [] } or { products: [] } or { ids: [] }
      let products = payload.products || [];
      const ids = payload.productIds || payload.ids || [];
      if (!products.length && ids.length) {
        const found = await Product.find({ _id: { $in: ids }, status: "active" });
        products = found.filter(isListable).map(toPublicProduct);
      } else if (products.length) {
        products = products.filter(isListable).map((p) => (p._id ? toPublicProduct(p) : p));
      }
      res.json({ products, source: "external" });
    } catch (e) {
      console.error("visual-search external error:", e.message);
      res.status(502).json({ error: "Visual search service failed: " + (e.message || "unknown") });
    }
  });
});


module.exports = router;
