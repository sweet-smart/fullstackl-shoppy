const express = require("express");
const Payment = require("../models/Payment");
const Order = require("../models/Order");
const { getSettings } = require("../services/paymentSettings");
const { markPaid } = require("../webhooks/paystack");

// This router is mounted AFTER protect+requireAdmin on /api/admin
const router = express.Router();

function escapeRegex(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** GET /api/admin/payments/settings */
router.get("/payments/settings", async (_req, res) => {
  try {
    const doc = await getSettings();
    res.json({ settings: doc });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/** PUT /api/admin/payments/settings */
router.put("/payments/settings", async (req, res) => {
  try {
    const doc = await getSettings();
    const body = req.body.settings || req.body || {};

    if (body.preferredProvider !== undefined) {
      doc.preferredProvider = String(body.preferredProvider || "");
    }
    if (Array.isArray(body.supportedCurrencies)) {
      doc.supportedCurrencies = body.supportedCurrencies.map(String);
    }
    if (body.notes !== undefined) doc.notes = String(body.notes || "");

    if (body.providers) {
      if (body.providers.paystack) {
        doc.providers.paystack = {
          ...doc.providers.paystack.toObject?.() || doc.providers.paystack,
          ...body.providers.paystack,
        };
      }
      if (body.providers.opay_transfer) {
        const op = body.providers.opay_transfer;
        doc.providers.opay_transfer = {
          ...(doc.providers.opay_transfer.toObject?.() || doc.providers.opay_transfer),
          ...op,
          // Keep account number digits-only
          accountNumber: op.accountNumber != null
            ? String(op.accountNumber).replace(/\D/g, "")
            : doc.providers.opay_transfer.accountNumber,
        };
      }
    }

    doc.markModified("providers");
    await doc.save();
    res.json({ ok: true, settings: doc });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message || "Save failed" });
  }
});

/** GET /api/admin/payments — transaction list */
router.get("/payments", async (req, res) => {
  try {
    const filter = {};
    if (req.query.status) filter.status = String(req.query.status);
    if (req.query.provider) filter.provider = String(req.query.provider);
    if (req.query.q) {
      const rx = new RegExp(escapeRegex(String(req.query.q).trim()), "i");
      filter.$or = [
        { reference: rx },
        { customerTransferRef: rx },
        { orderNumber: rx },
        { customerEmail: rx },
        { customerName: rx },
      ];
    }
    if (req.query.from || req.query.to) {
      filter.createdAt = {};
      if (req.query.from) filter.createdAt.$gte = new Date(req.query.from);
      if (req.query.to) filter.createdAt.$lte = new Date(req.query.to);
    }
    const limit = Math.min(300, Math.max(1, Number(req.query.limit) || 100));
    const payments = await Payment.find(filter)
      .populate("orderId", "orderNumber totalKobo paymentStatus status address")
      .sort({ createdAt: -1 })
      .limit(limit)
      .lean();
    res.json({ payments });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/** GET /api/admin/payments/:id */
router.get("/payments/:id", async (req, res) => {
  try {
    const payment = await Payment.findById(req.params.id)
      .populate("orderId")
      .populate("verifiedBy", "name email")
      .lean();
    if (!payment) return res.status(404).json({ error: "Not found" });
    res.json({ payment });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * POST /api/admin/payments/:id/verify
 * Admin confirms a manual transfer against real funds.
 * Body: { note?, approve: true|false }
 */
router.post("/payments/:id/verify", async (req, res) => {
  try {
    const payment = await Payment.findById(req.params.id);
    if (!payment) return res.status(404).json({ error: "Payment not found" });

    const approve = req.body.approve !== false && req.body.approve !== "false";
    const note = String(req.body.note || req.body.verificationNote || "").trim().slice(0, 1000);

    // Only manual transfers are approved by hand; Paystack is verified by Paystack
    if (payment.provider !== "opay_transfer" && payment.provider !== "manual") {
      return res.status(400).json({ error: "Only manual transfers can be verified here." });
    }
    if (!approve && payment.status === "success") {
      return res.status(409).json({ error: "This payment is already verified and cannot be rejected." });
    }

    if (!approve) {
      payment.status = "failed";
      payment.verificationNote = note || "Rejected by admin";
      payment.verifiedAt = new Date();
      payment.verifiedBy = req.user._id;
      payment.verifiedByName = req.user.name || req.user.email || "admin";
      await payment.save();
      return res.json({ payment, message: "Payment marked failed." });
    }

    if (payment.status === "success") {
      return res.json({ payment, message: "Already verified." });
    }

    // Duplicate protection on customer transfer ref
    if (payment.customerTransferRef) {
      const dup = await Payment.findOne({
        customerTransferRef: payment.customerTransferRef,
        _id: { $ne: payment._id },
        status: "success",
      });
      if (dup) {
        return res.status(409).json({
          error: "This transfer reference is already linked to another successful payment.",
        });
      }
    }

    payment.verifiedBy = req.user._id;
    payment.verifiedByName = req.user.name || req.user.email || "admin";
    payment.verificationNote = note;
    // Marks the order paid, updates stock, sends emails and continues fulfilment
    await markPaid(payment);

    res.json({
      payment,
      orderId: payment.orderId,
      message: "Payment verified and order marked paid.",
    });
  } catch (err) {
    if (err.code === 11000) {
      return res.status(409).json({ error: "This transfer reference is already used on another payment." });
    }
    console.error(err);
    res.status(500).json({ error: err.message || "Verify failed" });
  }
});

module.exports = router;
