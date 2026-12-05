const express = require("express");
const { body } = require("express-validator");
const Product = require("../models/Product");
const Order = require("../models/Order");
const Payment = require("../models/Payment");
const Message = require("../models/Message");
const { protect } = require("../middleware/auth");
const { validate } = require("../middleware/validate");
const { checkoutLimiter } = require("../middleware/rateLimit");
const { initializePayment } = require("../services/paymentGateway");
const { postTrackingMessage } = require("../services/trackingSync");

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
  ],
  validate,
  async (req, res) => {
    try {
      const { items, address, shippingKobo = 250000 } = req.body; // default 2500 NGN in kobo
      let totalKobo = 0;
      const orderItems = [];

      for (const line of items) {
        const p = await Product.findById(line.productId);
        if (!p || p.status !== "active") {
          return res.status(400).json({ error: `Product unavailable: ${line.productId}` });
        }
        const qty = Math.max(1, Number(line.qty) || 1);
        totalKobo += p.priceKobo * qty;
        orderItems.push({
          productId: p._id,
          title: p.title,
          priceKobo: p.priceKobo,
          qty,
          imageUrl: p.imageUrls?.[0] || "",
          supplierName: p.supplier?.name,
          supplierSku: p.supplier?.sku,
        });
      }

      const ship = Number(shippingKobo) || 0;
      totalKobo += ship;

      let orderNumber = Order.generateOrderNumber();
      while (await Order.findOne({ orderNumber })) {
        orderNumber = Order.generateOrderNumber();
      }

      const order = await Order.create({
        userId: req.user._id,
        orderNumber,
        items: orderItems,
        totalKobo,
        shippingKobo: ship,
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
        type: "system",
        title: "Order created",
        body: `Order ${order.orderNumber} created. Complete payment to confirm.`,
        meta: { status: "pending" },
      });

      res.status(201).json({
        order: {
          id: order._id,
          orderNumber: order.orderNumber,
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
      console.error(err);
      res.status(500).json({ error: err.message || "Checkout failed" });
    }
  }
);

module.exports = router;
