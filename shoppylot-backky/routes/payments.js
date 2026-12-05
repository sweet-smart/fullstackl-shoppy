const express = require("express");
const Payment = require("../models/Payment");
const Order = require("../models/Order");
const { protect } = require("../middleware/auth");
const { verifyPayment } = require("../services/paymentGateway");
const { markPaid } = require("../webhooks/paystack");

const router = express.Router();

router.get("/verify/:reference", protect, async (req, res) => {
  try {
    const payment = await Payment.findOne({
      reference: req.params.reference,
      provider: "paystack",
    });
    if (!payment) return res.status(404).json({ error: "Paystack payment not found" });

    const order = await Order.findById(payment.orderId);
    if (!order) return res.status(404).json({ error: "Order not found" });
    if (
      order.userId.toString() !== req.user._id.toString() &&
      req.user.role !== "admin"
    ) {
      return res.status(403).json({ error: "Forbidden" });
    }

    if (payment.status === "success" && ["paid", "processing", "shipped", "delivered"].includes(order.status)) {
      return res.json({
        payment: { status: "success" },
        order: { orderNumber: order.orderNumber, status: order.status },
      });
    }

    const verification = await verifyPayment(payment.reference);
    if (verification.status !== "success") {
      return res.status(202).json({
        payment: { status: verification.status || "pending" },
        order: { orderNumber: order.orderNumber, status: order.status },
      });
    }
    if (Number(verification.amount) !== Number(payment.amountKobo)) {
      return res.status(400).json({ error: "Paystack payment amount does not match the order" });
    }

    const paidOrder = await markPaid(payment, verification);
    if (!paidOrder) return res.status(404).json({ error: "Order not found" });
    res.json({
      payment: { status: "success" },
      order: { orderNumber: paidOrder.orderNumber, status: paidOrder.status },
    });
  } catch (error) {
    console.error("Paystack verification failed:", error.message);
    res.status(error.code === "PAYSTACK_NOT_CONFIGURED" ? 503 : 502).json({
      error: error.code === "PAYSTACK_NOT_CONFIGURED"
        ? error.message
        : "Could not verify this Paystack payment.",
    });
  }
});

module.exports = router;
