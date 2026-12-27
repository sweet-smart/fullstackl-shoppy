const express = require("express");
const Payment = require("../models/Payment");
const Order = require("../models/Order");
const { protect, requireAdmin, optionalAuth } = require("../middleware/auth");
const { verifyPayment } = require("../services/paymentGateway");
const { markPaid } = require("../webhooks/paystack");

const router = express.Router();

// GET /api/payments/verify/:reference — Paystack server-side verify (existing)
router.get("/verify/:reference", protect, async (req, res) => {
  try {
    const payment = await Payment.findOne({
      reference: req.params.reference,
      provider: "paystack",
    });
    if (!payment) return res.status(404).json({ error: "Payment not found" });

    const order = await Order.findById(payment.orderId);
    if (
      order &&
      req.user.role !== "admin" &&
      order.userId &&
      order.userId.toString() !== req.user._id.toString()
    ) {
      return res.status(403).json({ error: "Not allowed" });
    }

    if (payment.status === "success") {
      return res.json({ payment, alreadyVerified: true });
    }

    const verification = await verifyPayment(payment.reference);
    if (verification && verification.status === "success") {
      await markPaid(payment, verification);
      const updated = await Payment.findById(payment._id);
      return res.json({ payment: updated, verified: true });
    }
    return res.status(400).json({
      error: "Could not verify this Paystack payment.",
      status: verification && verification.status,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message || "Verification failed" });
  }
});


/**
 * GET /api/payments/transfer/:reference
 * Public (optional auth) — returns OPay transfer details for the payment page.
 * Never marks the order paid.
 */
router.get("/transfer/:reference", optionalAuth, async (req, res) => {
  try {
    const shopRef = String(req.params.reference || "").trim();
    if (!shopRef) return res.status(400).json({ error: "Payment reference is required." });

    const payment = await Payment.findOne({ reference: shopRef }).lean();
    if (!payment) return res.status(404).json({ error: "Payment not found for this reference." });
    if (payment.provider !== "opay_transfer" && payment.provider !== "manual") {
      return res.status(400).json({ error: "This payment is not a bank transfer." });
    }

    const { getSettings, toPublic } = require("../services/paymentSettings");
    const settings = await getSettings();
    const publicPay = toPublic(settings);
    const method = (publicPay.methods || []).find((m) => m.id === "opay_transfer") || null;
    const account = (method && method.account) || (settings.providers && settings.providers.opay_transfer) || {};

    const order = await Order.findById(payment.orderId).select("orderNumber totalKobo status paymentStatus shopilotsTrackingRef").lean();

    const statusLabels = {
      pending: "Awaiting Payment",
      awaiting_verification: "Awaiting Admin Verification",
      success: "Paid",
      failed: "Failed",
      refunded: "Cancelled",
      disputed: "Disputed",
    };

    res.json({
      payment: {
        reference: payment.reference,
        provider: payment.provider,
        method: payment.method || "opay_transfer",
        status: payment.status,
        statusLabel: statusLabels[payment.status] || payment.status,
        amountKobo: payment.amountKobo,
        currency: payment.currency || "NGN",
        customerTransferRef: payment.customerTransferRef || "",
        orderNumber: payment.orderNumber || (order && order.orderNumber) || "",
        customerName: payment.customerName || "",
        customerEmail: payment.customerEmail || "",
        createdAt: payment.createdAt,
      },
      order: order
        ? {
            orderNumber: order.orderNumber,
            totalKobo: order.totalKobo,
            status: order.status,
            paymentStatus: order.paymentStatus,
            shopilotsTrackingRef: order.shopilotsTrackingRef,
          }
        : null,
      transfer: {
        accountNumber: account.accountNumber || "",
        accountName: account.accountName || "",
        bankName: account.bankName || "OPay",
        accountType: account.accountType || "",
        country: account.country || "NG",
        currency: account.currency || "NGN",
      },
      instructions:
        (method && method.instructions) ||
        (settings.providers &&
          settings.providers.opay_transfer &&
          settings.providers.opay_transfer.instructions) ||
        "",
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message || "Could not load transfer details" });
  }
});

/**
 * POST /api/payments/transfer-proof
 * Customer submits transfer reference / proof for OPay manual payment.
 * Does NOT mark the order paid — admin must verify.
 * Body: { reference, customerTransferRef, proofUrl? }
 */
router.post("/transfer-proof", optionalAuth, async (req, res) => {
  try {
    const shopRef = String(req.body.reference || "").trim();
    const customerTransferRef = String(req.body.customerTransferRef || req.body.transferRef || "")
      .trim()
      .slice(0, 120)
      .toUpperCase();
    const proofUrl = String(req.body.proofUrl || "").trim().slice(0, 500);

    if (!shopRef) return res.status(400).json({ error: "Payment reference is required." });
    if (!customerTransferRef && !proofUrl) {
      return res.status(400).json({ error: "Provide your bank/OPay transfer reference or proof of payment." });
    }

    const payment = await Payment.findOne({ reference: shopRef });
    if (!payment) return res.status(404).json({ error: "Payment not found for this reference." });
    if (payment.provider !== "opay_transfer" && payment.provider !== "manual") {
      return res.status(400).json({ error: "This payment is not a manual transfer." });
    }
    if (payment.status === "success") {
      return res.json({ payment, message: "Payment already verified." });
    }

    if (payment.status === "refunded" || payment.status === "disputed") {
      return res.status(409).json({ error: "This payment is closed. Please contact support." });
    }

    // Duplicate transfer ref protection
    if (customerTransferRef) {
      const dup = await Payment.findOne({
        customerTransferRef,
        _id: { $ne: payment._id },
        status: { $in: ["success", "awaiting_verification"] },
      });
      if (dup) {
        return res.status(409).json({
          error: "This transfer reference was already submitted for another payment.",
        });
      }
    }

    payment.customerTransferRef = customerTransferRef || payment.customerTransferRef;
    if (proofUrl) payment.proofUrl = proofUrl;
    payment.status = "awaiting_verification";
    await payment.save();

    res.json({
      ok: true,
      payment: {
        reference: payment.reference,
        status: payment.status,
        customerTransferRef: payment.customerTransferRef,
      },
      message: "Transfer details received. Your order will be marked paid after verification.",
    });
  } catch (err) {
    if (err.code === 11000) {
      return res.status(409).json({ error: "This transfer reference was already used." });
    }
    console.error(err);
    res.status(500).json({ error: err.message || "Could not save transfer proof" });
  }
});

module.exports = router;
