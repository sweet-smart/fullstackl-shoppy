const express = require("express");
const Product = require("../models/Product");
const { optionalAuth } = require("../middleware/auth");

const router = express.Router();

/**
 * Cart is primarily client-side (localStorage).
 * This endpoint validates items and returns fresh prices from DB.
 * POST /api/cart/validate  { items: [{ productId, qty }] }
 */
router.post("/validate", optionalAuth, async (req, res) => {
  try {
    const items = Array.isArray(req.body.items) ? req.body.items : [];
    const result = [];
    let totalKobo = 0;
    for (const line of items) {
      const p = await Product.findById(line.productId).lean();
      if (!p || p.status !== "active") continue;
      const qty = Math.max(1, Number(line.qty) || 1);
      const lineTotal = p.priceKobo * qty;
      totalKobo += lineTotal;
      result.push({
        productId: p._id,
        title: p.title,
        priceKobo: p.priceKobo,
        qty,
        imageUrl: p.imageUrls?.[0] || "",
        supplierName: p.supplier?.name,
        lineTotalKobo: lineTotal,
      });
    }
    res.json({ items: result, totalKobo });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Cart validation failed" });
  }
});

module.exports = router;
