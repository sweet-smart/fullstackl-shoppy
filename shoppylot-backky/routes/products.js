const express = require("express");
const multer = require("multer");
const path = require("path");
const fs = require("fs");
const axios = require("axios");
const Product = require("../models/Product");
const Review = require("../models/Review");
const Order = require("../models/Order");
const { protect } = require("../middleware/auth");
const { cleanProductDescription } = require("../services/productDescription");
const { quoteProductShipping } = require("../services/shippingQuote");

const router = express.Router();

const locationsData = require("../data/locations.json");
const categoriesData = require("../data/categories.json");

// GET /api/products/meta/locations
router.get("/meta/locations", (_req, res) => {
  res.json(locationsData);
});

// GET /api/products/meta/categories
router.get("/meta/categories", (_req, res) => {
  res.json(categoriesData);
});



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
    unitsSold: Number(product.unitsSold) || 0,
    supplier: { name: "ShopiLots" },
  };
}

// GET /api/products?cat=&q=&page=&limit=
router.get("/", async (req, res) => {
  try {
    const { cat, q, subcat, subcategory } = req.query;
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, Number.parseInt(req.query.limit, 10) || 20));
    const filter = {
      "supplier.name": { $in: ["CJ Dropshipping", "AliExpress"] },
      status: "active",
      // Show active products even when stock is 0 so the home page reflects the catalogue.
      // Cart/checkout still blocks purchases when stock is unavailable.
      $or: [
        { imageUrls: { $elemMatch: { $regex: /^https:\/\// } } },
        { imageUrls: { $elemMatch: { $regex: /^\// } } },
      ],
    };
    if (cat && typeof cat === "string") {
      const catVal = cat.slice(0, 100).trim();
      filter.category = new RegExp("^" + catVal.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "$", "i");
    }
    const sub = subcategory || subcat;
    if (sub && typeof sub === "string") {
      const subVal = sub.slice(0, 100).trim();
      filter.subcategory = new RegExp("^" + subVal.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "$", "i");
    }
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
      "supplier.name": { $in: ["CJ Dropshipping", "AliExpress"] },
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




// GET /api/products/:id/shipping-quote?country=GH&qty=1&variantId=&zip=
router.get("/:id/shipping-quote", async (req, res) => {
  try {
    const quote = await quoteProductShipping({
      productId: req.params.id,
      countryCode: req.query.country || req.query.countryCode || "",
      zip: req.query.zip || "",
      quantity: req.query.qty || req.query.quantity || 1,
      variantId: req.query.variantId || "",
      shopilotsVariantId: req.query.shopilotsVariantId || "",
    });
    res.json({ quote });
  } catch (err) {
    const status = err.status || 400;
    res.status(status).json({ error: err.message || "Could not calculate shipping" });
  }
});

// POST /api/products/visual-search  (multipart field: image)
// Optional external service: set VISUAL_SEARCH_URL (+ optional VISUAL_SEARCH_API_KEY).
// Without external service, returns a clear error (no fake matches).
const visualUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter(_req, file, cb) {
    const ok = /^image\/(jpeg|png|webp|gif)$/i.test(file.mimetype);
    cb(ok ? null : new Error("Only JPEG, PNG, WebP, and GIF images are allowed"), ok);
  },
});


// POST /api/products/visual-search/local
// Returns active products (with images) for client-side visual ranking.
// Optional body: { limit }
router.post("/visual-search/local", async (req, res) => {
  try {
    const limit = Math.min(60, Math.max(8, Number(req.body?.limit) || 40));
    const items = await Product.find({
      status: "active",
      "supplier.name": { $in: ["CJ Dropshipping", "AliExpress"] },
      imageUrls: { $elemMatch: { $regex: /^https:\/\// } },
    })
      .sort({ updatedAt: -1 })
      .limit(limit);
    res.json({ products: items.filter(isListable).map(toPublicProduct) });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Could not load products for visual search" });
  }
});

router.post("/visual-search", (req, res) => {
  visualUpload.single("image")(req, res, async (err) => {
    if (err) return res.status(400).json({ error: err.message || "Upload failed" });
    if (!req.file) return res.status(400).json({ error: "No image file provided" });

    const externalUrl = process.env.VISUAL_SEARCH_URL || process.env.VISUAL_SEARCH_ENDPOINT || "";
    const apiKey = process.env.VISUAL_SEARCH_API_KEY || "";

    try {
      if (externalUrl) {
        const boundary = "----ShopiLots" + Date.now().toString(16);
        const filename = req.file.originalname || "query.jpg";
        const preamble = Buffer.from(
          "--" + boundary + "\r\n" +
          'Content-Disposition: form-data; name="image"; filename="' + filename.replace(/"/g, "") + '"\r\n' +
          "Content-Type: " + (req.file.mimetype || "application/octet-stream") + "\r\n\r\n"
        );
        const closing = Buffer.from("\r\n--" + boundary + "--\r\n");
        const body = Buffer.concat([preamble, req.file.buffer, closing]);
        const headers = {
          "Content-Type": "multipart/form-data; boundary=" + boundary,
          "Content-Length": body.length,
        };
        if (apiKey) headers.Authorization = "Bearer " + apiKey;
        const { data } = await axios.post(externalUrl, body, {
          headers,
          timeout: 30000,
          maxContentLength: 10 * 1024 * 1024,
        });
        let products = data.products || data.items || [];
        if ((!products || !products.length) && Array.isArray(data.ids) && data.ids.length) {
          const found = await Product.find({ _id: { $in: data.ids }, status: "active" }).limit(24);
          products = found.map(toPublicProduct);
        } else if (products.length && products[0] && products[0].priceKobo == null && products[0]._id) {
          const ids = products.map((x) => x._id).filter(Boolean);
          const found = await Product.find({ _id: { $in: ids }, status: "active" }).limit(24);
          products = found.map(toPublicProduct);
        }
        return res.json({ products, source: "external" });
      }

      // Local best-effort: no vision model available in this stack.
      // Return 501 so the storefront shows a clear configuration message.
      return res.status(501).json({
        error:
          "Visual product search is not configured. Set VISUAL_SEARCH_URL (and optional VISUAL_SEARCH_API_KEY) on the server to enable image matching.",
        products: [],
      });
    } catch (e) {
      console.error("visual-search failed:", e.message);
      return res.status(502).json({
        error: e.response?.data?.error || e.message || "Visual search service failed",
        products: [],
      });
    }
  });
});

module.exports = router;
