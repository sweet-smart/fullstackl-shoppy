const express = require("express");
const mongoose = require("mongoose");
const Product = require("../models/Product");
const { optionalAuth } = require("../middleware/auth");
const {
  selectProductOption,
  isCheckoutSupplier,
} = require("../services/productSelection");
const { feeKoboFromProduct } = require("../services/shippingQuote");

const router = express.Router();

/**
 * Cart is primarily client-side (localStorage).
 * This endpoint validates items and returns fresh prices from DB.
 * POST /api/cart/validate  { items: [{ productId, shopilotsVariantId, qty }] }
 */
router.post("/validate", optionalAuth, async (req, res) => {
  try {
    const items = Array.isArray(req.body.items) ? req.body.items : [];
    if (!items.length) return res.status(400).json({ error: "Cart is empty" });
    const result = [];
    let totalKobo = 0;
    for (const line of items) {
      const productId = String(
        line.productId && line.productId._id ? line.productId._id : line.productId || ""
      ).trim();
      if (!mongoose.isValidObjectId(productId)) {
        return res.status(400).json({ error: "Cart contains an invalid product" });
      }
      const qty = Number(line.qty);
      if (!Number.isSafeInteger(qty) || qty < 1 || qty > 100) {
        return res.status(400).json({ error: "Product quantity must be between 1 and 100" });
      }
      const p = await Product.findById(productId).lean();
      if (!p || p.status !== "active") {
        return res.status(409).json({
          error: "A product in your cart is no longer available",
          productId,
          reason: !p ? "not_found" : "inactive",
        });
      }
      if (!isCheckoutSupplier(p.supplier?.name)) {
        return res.status(409).json({
          error: "A product in your cart is no longer available",
          productId,
          reason: "unsupported_supplier",
          supplier: p.supplier?.name || null,
        });
      }
      let selected;
      try {
      selected = selectProductOption(
        p,
        line.shopilotsVariantId || line.variantId || line.supplierVariantId,
        qty, line.variantName
      );
      } catch (e) {
        return res.status(e.status || 409).json({ error: `${p.title}: ${e.message}`, productId });
      }
      if (qty > selected.stock) {
        return res.status(409).json({ error: `${p.title} does not have enough stock` });
      }
      const lineTotal = selected.priceKobo * qty;
      totalKobo += lineTotal;
      const shipMode = (p.shipping && p.shipping.mode) || "manual";
      const feeResolved = feeKoboFromProduct(p, lineTotal);
      const lineShippingKobo = feeResolved == null ? 0 : Math.max(0, Math.round(feeResolved));
      result.push({
        productId: p._id,
        title: p.title,
        priceKobo: selected.priceKobo,
        qty,
        imageUrl: p.imageUrls?.[0] || "",
        variantImageUrl: selected.variant?.imageUrl || "",
        shopilotsVariantId: selected.variant?.shopilotsVariantId || "",
        variantName: selected.variantName,
        variantAttributes: selected.variantAttributes,
        supplierSku: selected.supplierSku,
        supplierVariantId: selected.supplierVariantId,
        supplierName: p.supplier?.name,
        supplierSourceUrl: p.supplier?.sourceUrl || "",
        lineTotalKobo: lineTotal,
        shippingMode: shipMode,
        shippingFeeKobo: lineShippingKobo,
        shippingEstimatedDelivery: (p.shipping && p.shipping.estimatedDelivery) || "",
      });
    }
    const shippingKobo = result.reduce((sum, row) => sum + (Number(row.shippingFeeKobo) || 0), 0);
    res.json({ items: result, totalKobo, shippingKobo, grandTotalKobo: totalKobo + shippingKobo });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    console.error(err);
    res.status(500).json({ error: "Cart validation failed" });
  }
});

module.exports = router;
