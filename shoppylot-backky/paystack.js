const express = require("express");
const Payment = require("../models/Payment");
const Order = require("../models/Order");
const { verifyWebhookSignature } = require("../services/paymentGateway");
const { postTrackingMessage } = require("../services/trackingSync");

const router = express.Router();

/**
 * POST /webhooks/paystack
 * Must receive raw body for signature check – mounted with express.raw in app.js
 */
router.post("/", async (req, res) => {
  try {
    const signature = req.headers["x-paystack-signature"];
    const raw = req.body; // Buffer when using express.raw

    if (process.env.PAYSTACK_SECRET_KEY) {
      if (!verifyWebhookSignature(raw, signature)) {
        return res.sendStatus(401);
      }
    }

    const event = JSON.parse(Buffer.isBuffer(raw) ? raw.toString("utf8") : raw);
    if (event.event !== "charge.success") {
      return res.sendStatus(200);
    }

    const data = event.data;
    const reference = data.reference;
    const payment = await Payment.findOne({ reference });
    if (!payment) return res.sendStatus(200);
    if (payment.status === "success") return res.sendStatus(200); // already processed

    if (data.amount && payment.amountKobo && data.amount !== payment.amountKobo) {
      console.warn("Amount mismatch", reference);
      return res.sendStatus(400);
    }

    payment.status = "success";
    payment.verifiedAt = new Date();
    payment.raw = data;
    await payment.save();

    const order = await Order.findById(payment.orderId);
    if (order && order.status === "pending") {
      order.status = "paid";
      order.paymentRef = reference;
      await order.save();
      await postTrackingMessage(order, {
        title: "Payment received",
        body: `Payment confirmed for ${order.orderNumber}. We are notifying the supplier.`,
        status: "paid",
      });
      // TODO: queue supplier fulfilment job
    }

    res.sendStatus(200);
  } catch (err) {
    console.error("Paystack webhook error", err);
    res.sendStatus(500);
  }
});

module.exports = router;
