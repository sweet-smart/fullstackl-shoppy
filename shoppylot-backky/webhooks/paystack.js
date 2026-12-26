const express = require("express");
const Payment = require("../models/Payment");
const Order = require("../models/Order");
const Product = require("../models/Product");
const User = require("../models/User");
const { verifyWebhookSignature } = require("../services/paymentGateway");
const { postTrackingMessage } = require("../services/trackingSync");
const { sendOrderConfirmation } = require("../services/orderEmail");
const { sendAdminNewOrder } = require("../services/emailTemplates");
const { submitPaidOrder } = require("../services/cjFulfillment");

const router = express.Router();

async function markPaid(payment, rawData) {
  payment.status = "success";
  payment.verifiedAt = new Date();
  if (rawData) payment.raw = rawData;
  await payment.save();

  const newlyPaidOrder = await Order.findOneAndUpdate(
    {
      _id: payment.orderId,
      $or: [{ status: "pending" }, { paymentStatus: "pending" }],
    },
    {
      $set: {
        status: "paid",
        paymentStatus: "paid",
        paymentRef: payment.reference,
        fulfilmentStage: "awaiting_activation",
      },
    },
    { new: true }
  );
  const order = newlyPaidOrder || (await Order.findById(payment.orderId));
  if (!order) return null;

  if (newlyPaidOrder) {
    // Customer-visible: paid, waiting for manual activation
    order.trackingEvents = order.trackingEvents || [];
    order.trackingEvents.push({
      stage: "awaiting_activation",
      label: "Awaiting Activation",
      description:
        "Payment confirmed. Your order is awaiting activation before fulfilment begins.",
      customerVisible: true,
      occurredAt: new Date(),
      createdBy: "system",
    });
    order.tracking = order.tracking || {};
    order.tracking.lastEvent =
      "Payment confirmed. Order is awaiting activation.";
    order.tracking.lastEventAt = new Date();
    await order.save();

    // Decrement product and matching variant stock (never below zero)
    for (const it of order.items) {
      if (!it.productId) continue;
      const qty = Math.max(0, Number(it.qty) || 0);
      if (!qty) continue;
      await Product.updateOne(
        { _id: it.productId },
        [{ $set: { stock: { $max: [0, { $subtract: [{ $ifNull: ["$stock", 0] }, qty] }] } } }]
      );
      const variantId = String(it.shopilotsVariantId || "").trim();
      if (variantId) {
        await Product.updateOne(
          { _id: it.productId, "variants.shopilotsVariantId": variantId },
          [
            {
              $set: {
                variants: {
                  $map: {
                    input: "$variants",
                    as: "v",
                    in: {
                      $cond: [
                        { $eq: ["$$v.shopilotsVariantId", variantId] },
                        {
                          $mergeObjects: [
                            "$$v",
                            {
                              stock: {
                                $max: [0, { $subtract: [{ $ifNull: ["$$v.stock", 0] }, qty] }],
                              },
                            },
                          ],
                        },
                        "$$v",
                      ],
                    },
                  },
                },
              },
            },
          ]
        );
      }
    }

    await postTrackingMessage(order, {
      title: "Payment received",
      body: `Payment confirmed for ${order.orderNumber}. Your order is being prepared.`,
      status: "paid",
    });
  }

  if (order.status === "paid" && !order.confirmationEmailSentAt) {
    const retryAfter = new Date(Date.now() - 10 * 60 * 1000);
    const claimedOrder = await Order.findOneAndUpdate(
      {
        _id: order._id,
        status: "paid",
        confirmationEmailSentAt: { $exists: false },
        $or: [
          { confirmationEmailAttemptedAt: { $exists: false } },
          { confirmationEmailAttemptedAt: { $lt: retryAfter } },
        ],
      },
      { $set: { confirmationEmailAttemptedAt: new Date() } },
      { new: true }
    );

    if (claimedOrder) {
      try {
        // Prefer checkout address email (works for guests); fall back to registered user email
        let recipientEmail = String(order.address?.email || "").trim().toLowerCase();
        if (!recipientEmail && order.userId) {
          const customer = await User.findById(order.userId).select("email");
          recipientEmail = String(customer?.email || "").trim().toLowerCase();
        }
        if (!recipientEmail || !recipientEmail.includes("@")) {
          throw new Error("Customer email address not found on order or account");
        }
        await sendOrderConfirmation(recipientEmail, order);
        try { await sendAdminNewOrder(order); } catch (e) { console.warn("admin order email:", e.message); }
        await Order.updateOne(
          { _id: order._id, confirmationEmailSentAt: { $exists: false } },
          { $set: { confirmationEmailSentAt: new Date() } }
        );
      } catch (error) {
        console.error(
          `Order confirmation email failed for ${order.orderNumber}:`,
          error.message
        );
      }
    }
  }

  if (
    (order.status === "paid" || order.status === "processing") &&
    order.items.length > 0 &&
    order.items.every((item) => item.supplierName === "CJ Dropshipping")
  ) {
    await submitPaidOrder(order._id);
  }
  return order;
}

/**
 * POST /webhooks/paystack  (mounted with express.raw in app.js)
 */
router.post("/", async (req, res) => {
  try {
    if (!process.env.PAYSTACK_SECRET_KEY) {
      return res.status(503).json({ error: "Paystack webhook is not configured" });
    }

    const signature = req.headers["x-paystack-signature"];
    const raw = req.body;

    if (!verifyWebhookSignature(raw, signature)) return res.sendStatus(401);

    const event = JSON.parse(Buffer.isBuffer(raw) ? raw.toString("utf8") : raw);
    if (event.event !== "charge.success") return res.sendStatus(200);

    const data = event.data;
    const payment = await Payment.findOne({ reference: data.reference });
    if (!payment) return res.sendStatus(200);

    if (data.amount && payment.amountKobo && data.amount !== payment.amountKobo) {
      console.warn("Amount mismatch", data.reference);
      return res.sendStatus(400);
    }

    await markPaid(payment, data);
    res.sendStatus(200);
  } catch (err) {
    console.error("Paystack webhook error", err);
    res.sendStatus(500);
  }
});

module.exports = { router, markPaid };
