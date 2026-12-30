const express = require("express");
const mongoose = require("mongoose");
const { body } = require("express-validator");
const Product = require("../models/Product");
const Order = require("../models/Order");
const Payment = require("../models/Payment");
const Message = require("../models/Message");
const { optionalAuth } = require("../middleware/auth");
const { validate } = require("../middleware/validate");
const { checkoutLimiter } = require("../middleware/rateLimit");
const { initializePayment, isConfigured: isPaystackConfigured } = require("../services/paymentGateway");
const { getSettings, toPublic } = require("../services/paymentSettings");
const { postTrackingMessage } = require("../services/trackingSync");
const {
  selectProductOption,
  isCheckoutSupplier,
  isManualSupplier,
} = require("../services/productSelection");
const { feeKoboFromProduct } = require("../services/shippingQuote");

const { applyCoupon } = require("../services/coupons");
const router = express.Router();

// POST /api/checkout
// Supports both registered customers (JWT present) and guests (no account).
// Price preview for a code, computed from database prices
router.post("/quote-coupon", optionalAuth, checkoutLimiter, async (req, res) => {
  try {
    const lines = [];
    let shippingKobo = 0;
    for (const line of req.body.items || []) {
      const p = await Product.findById(line.productId?._id || line.productId);
      if (!p) continue;
      const qty = Math.max(1, Number(line.qty) || 1);
      const s = selectProductOption(p, line.shopilotsVariantId || line.variantId || line.supplierVariantId, qty, line.variantName);
      lines.push({ productId: String(p._id), category: p.category, totalKobo: s.priceKobo * qty });
      const fee = feeKoboFromProduct(p, s.priceKobo * qty);
      if (fee > 0) shippingKobo += Math.round(fee);
    }
    const email = String(req.body.email || req.user?.email || "").trim().toLowerCase();
    const r = await applyCoupon(req.body.code, lines, shippingKobo, email);
    const subtotal = lines.reduce((a, l) => a + l.totalKobo, 0);
    res.json({ ...r, totalKobo: subtotal + shippingKobo - r.discountKobo });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

router.post(
  "/",
  optionalAuth,
  checkoutLimiter,
  [
    body("items").isArray({ min: 1 }),
    body("address.fullName").trim().notEmpty().withMessage("Full name is required"),
    body("address.email").trim().isEmail().withMessage("A valid email is required for payment"),
    body("address.phone").optional({ checkFalsy: true }).isString(),
    body("address.line1").trim().notEmpty().withMessage("Address is required"),
    body("address.city").trim().notEmpty().withMessage("City is required"),
    body("address.state").trim().notEmpty().withMessage("State is required"),
    body("address.country").trim().matches(/^[A-Za-z]{2}$/).withMessage("Country must be a 2-letter code"),
  ],
  validate,
  async (req, res) => {
    try {
      const settingsDoc = await getSettings();
      const publicPay = toPublic(settingsDoc);
      if (!publicPay.methods.length) {
        return res.status(503).json({
          error: "No payment methods are enabled. Enable OPay transfer in the Admin Payment & Transaction Manager.",
        });
      }

      const { items, address } = req.body;
      const requestedMethod = String(req.body.paymentMethod || req.body.provider || "").trim().toLowerCase();
      const ids = publicPay.methods.map((m) => m.id);
      if (requestedMethod && !ids.includes(requestedMethod)) {
        return res.status(400).json({ error: "That payment method is not available. Please refresh and choose another." });
      }
      const intended = requestedMethod
        || (ids.includes(publicPay.preferredProvider) ? publicPay.preferredProvider : ids[0]);
      if (intended === "paystack" && !isPaystackConfigured()) {
        return res.status(503).json({ error: "Card payment is temporarily unavailable. Please choose another method." });
      }
      let totalKobo = 0;
      const orderItems = [];
      const suppliers = new Set();

      for (const line of items) {
        const productId = String(line.productId && line.productId._id ? line.productId._id : line.productId || "");
        if (!mongoose.isValidObjectId(productId)) {
          return res.status(400).json({ error: "Cart contains an invalid product" });
        }
        line.productId = productId;
        const qty = Number(line.qty);
        if (!Number.isSafeInteger(qty) || qty < 1 || qty > 100) {
          return res.status(400).json({ error: "Product quantity must be between 1 and 100" });
        }
        const p = await Product.findById(line.productId);
        if (!p || p.status !== "active") {
          return res.status(400).json({
            error: "A product in your cart is no longer available",
            productId: line.productId,
            reason: !p ? "not_found" : "inactive",
          });
        }
        if (!isCheckoutSupplier(p.supplier?.name)) {
          return res.status(400).json({
            error: "This product supplier is not supported for checkout.",
            productId: line.productId,
            supplier: p.supplier?.name || null,
          });
        }
        // Group only real dropship suppliers for the "one supplier per order" rule.
        // Manual catalogue items can mix with any single dropship supplier.
        if (!isManualSupplier(p.supplier?.name)) {
          suppliers.add(p.supplier.name);
        }
        const selected = selectProductOption(
          p,
          line.shopilotsVariantId || line.variantId || line.supplierVariantId,
          qty, line.variantName
        );
        if (qty > selected.stock) {
          return res.status(409).json({ error: `${p.title} does not have enough stock` });
        }
        totalKobo += selected.priceKobo * qty;
        const attrs =
          selected.variantAttributes && typeof selected.variantAttributes === "object"
            ? selected.variantAttributes
            : {};
        orderItems.push({
          productId: p._id,
          title: p.title,
          priceKobo: selected.priceKobo,
          qty,
          imageUrl: selected.variant?.imageUrl || p.imageUrls?.[0] || "",
          supplierName: p.supplier?.name,
          shopilotsVariantId: selected.variant?.shopilotsVariantId || "",
          variantName: selected.variantName,
          variantAttributes: attrs,
          size: attrs.size || attrs.Size || selected.variant?.size || "",
          color: attrs.color || attrs.Color || attrs.colour || selected.variant?.color || "",
          supplierSku: selected.supplierSku,
          supplierProductId: p.supplier?.productId || "",
          supplierVariantId: selected.supplierVariantId,
          supplierOriginCountryCode:
            selected.variant?.originCountryCode || p.supplier?.originCountryCode,
          supplierSourceUrl: p.supplier?.sourceUrl || "",
          supplierCost:
            selected.variant?.supplierCost != null
              ? selected.variant.supplierCost
              : p.supplier?.cost != null
                ? p.supplier.cost
                : null,
          supplierCurrency:
            selected.variant?.supplierCurrency || p.supplier?.currency || "",
        });
      }

      if (suppliers.size > 1) {
        return res.status(400).json({
          error:
            "Please place separate orders when your cart mixes different dropshipping suppliers (CJ Dropshipping, AliExpress, or JTLGO).",
        });
      }

      let shippingKobo = 0;
      for (const line of items) {
        const p = await Product.findById(line.productId);
        if (!p) continue;
        const qty = Number(line.qty) || 1;
        const selected = selectProductOption(p, line.shopilotsVariantId || line.variantId, qty, line.variantName);
        const fee = feeKoboFromProduct(p, selected.priceKobo * qty);
        if (fee != null && Number.isFinite(fee) && fee > 0) shippingKobo += Math.round(fee);
      }
      totalKobo += shippingKobo;

      let orderNumber = Order.generateOrderNumber();
      while (await Order.findOne({ orderNumber })) {
        orderNumber = Order.generateOrderNumber();
      }
      let shopilotsTrackingRef = await Order.generateTrackingRef();
      while (await Order.findOne({ shopilotsTrackingRef })) {
        shopilotsTrackingRef = await Order.generateTrackingRef();
      }

      const isGuest = !req.user || !req.user._id;
      const userId = isGuest ? null : req.user._id;

      const normalizedAddress = {
        fullName: String(address.fullName || "").trim(),
        email: String(
          address.email || (req.user && req.user.email) || ""
        )
          .trim()
          .toLowerCase(),
        phone: String(address.phone || "").trim(),
        line1: String(address.line1 || "").trim(),
        line2: String(address.line2 || "").trim(),
        city: String(address.city || "").trim(),
        state: String(address.state || "").trim(),
        country: String(address.country || "NG").trim().toUpperCase(),
        zip: String(address.zip || "").trim(),
        note: String(address.note || "").trim(),
      };

      if (!normalizedAddress.email || !normalizedAddress.email.includes("@")) {
        return res.status(400).json({ error: "A valid email is required to start payment." });
      }

      const subtotalKobo = totalKobo - shippingKobo;
      let coupon = { code: "", discountKobo: 0 };
      if (req.body.couponCode) {
        const lines = [];
        for (const it of orderItems) {
          const p = await Product.findById(it.productId).select("category");
          lines.push({ productId: String(it.productId), category: p?.category, totalKobo: it.priceKobo * it.qty });
        }
        try {
          coupon = await applyCoupon(req.body.couponCode, lines, shippingKobo, normalizedAddress.email);
        } catch (e) {
          if (e.couponError) return res.status(400).json({ error: e.message });
          throw e;
        }
        totalKobo -= coupon.discountKobo;
        if (totalKobo <= 0) return res.status(400).json({ error: "This coupon covers the whole order, which cannot be paid online." });
      }
      const order = await Order.create({
        userId,
        orderNumber,
        shopilotsTrackingRef,
        items: orderItems,
        totalKobo,
        subtotalKobo,
        shippingKobo: shippingKobo,
        discountKobo: coupon.discountKobo,
        couponCode: coupon.code,
        visitorId: String(req.body.visitorId || "").slice(0, 36),
        address: normalizedAddress,
        status: "pending",
        paymentStatus: "pending",
        fulfilmentStage: "order_received",
        trackingEvents: [
          {
            stage: "order_received",
            label: "Order Received",
            description: "Your order has been received and is awaiting payment.",
            customerVisible: true,
            occurredAt: new Date(),
            createdBy: "system",
          },
        ],
      });

      await require("../services/affiliate").attribute(req, order);

      const customerEmail = normalizedAddress.email;
      const reference = `SL_${order._id}_${Date.now()}`;

      // Resolve payment method — customer flow uses OPay transfer only
      const enabledIds = publicPay.methods.map((m) => m.id);
      let methodId = requestedMethod;
      if (!methodId || !enabledIds.includes(methodId)) {
        if (enabledIds.includes("opay_transfer")) {
          methodId = "opay_transfer";
        } else if (enabledIds.includes(publicPay.preferredProvider) && publicPay.preferredProvider) {
          methodId = publicPay.preferredProvider;
        } else {
          methodId = enabledIds[0];
        }
      }
      const methodMeta = publicPay.methods.find((m) => m.id === methodId) || publicPay.methods[0];

      // System messages only for registered users
      if (userId) {
        await Message.create({
          userId,
          orderId: order._id,
          orderNumber: order.orderNumber,
          shopilotsTrackingRef,
          type: "system",
          title: "Order created",
          body: `Order ${order.orderNumber} created. Complete payment to confirm.`,
          meta: { status: "pending" },
        });
      }

      // ---- OPay / manual bank transfer ----
      if (methodId === "opay_transfer") {
        await Payment.create({
          orderId: order._id,
          provider: "opay_transfer",
          method: "opay_transfer",
          reference,
          amountKobo: totalKobo,
          currency: "NGN",
          status: "pending",
          customerName: normalizedAddress.fullName || "",
          customerEmail,
          orderNumber: order.orderNumber,
        });

        return res.status(201).json({
          order: {
            id: order._id,
            orderNumber: order.orderNumber,
            shopilotsTrackingRef,
            totalKobo: order.totalKobo,
            status: order.status,
            customerType: isGuest ? "guest" : "registered",
          },
          payment: {
            provider: "opay_transfer",
            method: "opay_transfer",
            reference,
            status: "pending",
            amountKobo: totalKobo,
            currency: "NGN",
            transfer: methodMeta.account || {},
            instructions: methodMeta.instructions || "",
            // Frontend should show transfer details; order stays unpaid until admin verifies
          },
          paymentMethods: publicPay.methods,
        });
      }

      // ---- Paystack (preserved) ----
      if (methodId === "paystack") {
        if (!isPaystackConfigured()) {
          return res.status(503).json({
            error: "Paystack is enabled in settings but PAYSTACK_SECRET_KEY is not configured on the server.",
          });
        }
        await Payment.create({
          orderId: order._id,
          provider: "paystack",
          method: "card",
          reference,
          amountKobo: totalKobo,
          currency: "NGN",
          status: "pending",
          customerName: normalizedAddress.fullName || "",
          customerEmail,
          orderNumber: order.orderNumber,
        });

        const clientBase = String(process.env.CLIENT_URL || "")
          .split(",")[0]
          .trim()
          .replace(/\/$/, "");
        const fallbackBase = `${req.protocol}://${req.get("host") || "localhost"}`;
        const baseUrl = clientBase || fallbackBase;
        const callbackUrl = `${baseUrl}/pages/order-confirmed.html?order=${encodeURIComponent(order.orderNumber)}`;

        const pay = await initializePayment({
          email: customerEmail,
          amountKobo: totalKobo,
          reference,
          callbackUrl,
          metadata: {
            orderId: order._id.toString(),
            orderNumber,
            customerEmail,
            customerType: isGuest ? "guest" : "registered",
          },
        });

        return res.status(201).json({
          order: {
            id: order._id,
            orderNumber: order.orderNumber,
            shopilotsTrackingRef,
            totalKobo: order.totalKobo,
            status: order.status,
            customerType: isGuest ? "guest" : "registered",
          },
          payment: {
            provider: "paystack",
            method: "card",
            reference,
            authorization_url: pay.authorization_url,
            stub: !!pay.stub,
          },
          paymentMethods: publicPay.methods,
        });
      }

      return res.status(400).json({ error: "Selected payment method is not available." });
        } catch (err) {
      if (err.status) return res.status(err.status).json({ error: err.message });
      console.error(err);
      res.status(500).json({ error: err.message || "Checkout failed" });
    }
  }
);

// GET /api/checkout/methods — public list of enabled payment methods
router.get("/methods", async (_req, res) => {
  try {
    const doc = await getSettings();
    res.json(toPublic(doc));
  } catch (err) {
    res.status(500).json({ error: err.message || "Could not load payment methods" });
  }
});

module.exports = router;

