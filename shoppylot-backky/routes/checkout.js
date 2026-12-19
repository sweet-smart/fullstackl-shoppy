const express = require("express");
const mongoose = require("mongoose");
const { body } = require("express-validator");
const Product = require("../models/Product");
const Order = require("../models/Order");
const Payment = require("../models/Payment");
const Message = require("../models/Message");
const { protect } = require("../middleware/auth");
const { validate } = require("../middleware/validate");
const { checkoutLimiter } = require("../middleware/rateLimit");
const { initializePayment, isConfigured: isPaystackConfigured } = require("../services/paymentGateway");
const { postTrackingMessage } = require("../services/trackingSync");
const { selectProductOption } = require("../services/productSelection");
const { feeKoboFromProduct } = require("../services/shippingQuote");

const router = express.Router();

// POST /api/checkout
router.post(
  "/",
  protect,
  checkoutLimiter,
  [
    body("items").isArray({ min: 1 }),
    body("address.fullName").notEmpty(),
    body("address.phone").notEmpty(),
    body("address.line1").notEmpty(),
    body("address.city").notEmpty(),
    body("address.state").notEmpty(),
    body("address.country").matches(/^[A-Za-z]{2}$/),
  ],
  validate,
  async (req, res) => {
    if (!isPaystackConfigured()) {
      return res.status(503).json({
        error: "Paystack checkout is unavailable. Configure PAYSTACK_SECRET_KEY on the server.",
      });
    }

    try {
      const { items, address } = req.body;
      let totalKobo = 0;
      const orderItems = [];
      const suppliers = new Set();

      for (const line of items) {
        if (!mongoose.isValidObjectId(line.productId)) {
          return res.status(400).json({ error: "Cart contains an invalid product" });
        }
        const qty = Number(line.qty);
        if (!Number.isSafeInteger(qty) || qty < 1 || qty > 100) {
          return res.status(400).json({ error: "Product quantity must be between 1 and 100" });
        }
        const p = await Product.findById(line.productId);
        if (!p || p.status !== "active") {
          return res.status(400).json({ error: `Product unavailable: ${line.productId}` });
        }
        if (!["CJ Dropshipping", "AliExpress"].includes(p.supplier?.name)) {
          return res.status(400).json({ error: "This product supplier is not supported for checkout." });
        }
        suppliers.add(p.supplier.name);
        const selected = selectProductOption(
          p,
          line.shopilotsVariantId || line.variantId,
          qty
        );
        if (qty > selected.stock) {
          return res.status(409).json({ error: `${p.title} does not have enough stock` });
        }
        totalKobo += selected.priceKobo * qty;
        orderItems.push({
          productId: p._id,
          title: p.title,
          priceKobo: selected.priceKobo,
          qty,
          imageUrl: selected.variant?.imageUrl || p.imageUrls?.[0] || "",
          supplierName: p.supplier?.name,
          shopilotsVariantId: selected.variant?.shopilotsVariantId || "",
          variantName: selected.variantName,
          variantAttributes: selected.variantAttributes,
          supplierSku: selected.supplierSku,
          supplierVariantId: selected.supplierVariantId,
          supplierOriginCountryCode: selected.variant?.originCountryCode || p.supplier?.originCountryCode,
          supplierSourceUrl: p.supplier?.sourceUrl || "",
        });
      }

      if (suppliers.size > 1) {
        return res.status(400).json({
          error: "Please place separate orders for CJ Dropshipping and AliExpress products.",
        });
      }

      // Shipping from admin product config (not a global hardcoded fee)
      let shippingKobo = 0;
      for (const line of items) {
        const p = await Product.findById(line.productId);
        if (!p) continue;
        const qty = Number(line.qty) || 1;
        const selected = selectProductOption(p, line.shopilotsVariantId || line.variantId, qty);
        const lineSub = selected.priceKobo * qty;
        const fee = feeKoboFromProduct(p, lineSub);
        // free/manual/conditional: use fee (0 allowed). supplier null → 0 (live rate not available here)
        if (fee != null && Number.isFinite(fee) && fee > 0) {
          shippingKobo += Math.round(fee);
        }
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

      const order = await Order.create({
        userId: req.user._id,
        orderNumber,
        shopilotsTrackingRef,
        items: orderItems,
        totalKobo,
        shippingKobo: shippingKobo,
        address,
        status: "pending",
      });

      const reference = `SL_${order._id}_${Date.now()}`;
      await Payment.create({
        orderId: order._id,
        provider: "paystack",
        reference,
        amountKobo: totalKobo,
        status: "pending",
      });

      const pay = await initializePayment({
        email: req.user.email,
        amountKobo: totalKobo,
        reference,
        callbackUrl: `${process.env.CLIENT_URL || ""}/pages/order-confirmed.html?order=${order.orderNumber}`,
        metadata: { orderId: order._id.toString(), orderNumber },
      });

      await Message.create({
        userId: req.user._id,
        orderId: order._id,
        orderNumber: order.orderNumber,
        shopilotsTrackingRef,
        type: "system",
        title: "Order created",
        body: `Order ${order.orderNumber} created. Complete payment to confirm.`,
        meta: { status: "pending" },
      });

      res.status(201).json({
        order: {
          id: order._id,
          orderNumber: order.orderNumber,
        shopilotsTrackingRef,
          totalKobo: order.totalKobo,
          status: order.status,
        },
        payment: {
          reference,
          authorization_url: pay.authorization_url,
          stub: !!pay.stub,
        },
      });
    } catch (err) {
      if (err.status) return res.status(err.status).json({ error: err.message });
      console.error(err);
      res.status(500).json({ error: err.message || "Checkout failed" });
    }
  }
);

module.exports = router;
