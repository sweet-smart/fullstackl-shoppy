const express = require("express");
const Order = require("../models/Order");
const Message = require("../models/Message");
const { protect, requireAdmin, optionalAuth } = require("../middleware/auth");
const {
  postTrackingMessage,
  buildTimeline,
  timelineProgressPercent,
  applyTrackingUpdate,
} = require("../services/trackingSync");

const router = express.Router();

// GET /api/orders/mine
router.get("/mine", protect, async (req, res) => {
  const orders = await Order.find({ userId: req.user._id }).sort({ createdAt: -1 }).lean();
  res.json({ orders });
});

/**
 * GET /api/orders/track/:orderNumber
 * Returns order + timeline + messages.
 * Logged-in owner or admin; also allows lookup by order number + optional email query for guests later.
 */

/**
 * POST /api/orders/track-public
 * Guest-safe lookup: orderNumber + email must match order address or account email.
 */
router.post("/track-public", async (req, res) => {
  try {
    const orderNumber = String(req.body?.orderNumber || "").trim().toUpperCase();
    const email = String(req.body?.email || "").trim().toLowerCase();
    if (!orderNumber || !email) {
      return res.status(400).json({ error: "Order number and email are required." });
    }
    const order = await Order.findOne({
      $or: [{ orderNumber }, { shopilotsTrackingRef: orderNumber }],
    }).lean();
    if (!order) return res.status(404).json({ error: "Order not found" });
    const user = order.userId ? await (require("../models/User")).findById(order.userId).lean() : null;
    const emails = new Set(
      [order.address?.email, user?.email]
        .filter(Boolean)
        .map((e) => String(e).toLowerCase())
    );
    // Also allow match on phone? No — email only per privacy rules.
    // Address schema may not have email — use user email primarily.
    if (!emails.has(email) && String(order.address?.fullName || "").toLowerCase() !== email) {
      // If order has no stored email on address, check user only
      if (!user || String(user.email || "").toLowerCase() !== email) {
        return res.status(403).json({ error: "Email does not match this order." });
      }
    }
    const messages = await Message.find({ orderId: order._id }).sort({ createdAt: 1 }).limit(50).lean();
    res.json({
      order: {
        orderNumber: order.orderNumber,
        shopilotsTrackingRef: order.shopilotsTrackingRef,
        status: order.status,
        createdAt: order.createdAt,
        items: order.items,
        tracking: order.tracking,
        shipments: order.shipments || [],
        address: {
          city: order.address?.city,
          country: order.address?.country,
        },
      },
      timeline: buildTimeline(order),
      progress: timelineProgressPercent(order),
      messages,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Could not load tracking" });
  }
});


router.get("/track/:orderNumber", protect, async (req, res) => {
  try {
    const key = String(req.params.orderNumber || "").trim();
    const order = await Order.findOne({ $or: [{ orderNumber: key }, { shopilotsTrackingRef: key }] }).lean();
    if (!order) return res.status(404).json({ error: "Order not found" });

    const isOwner =
      order.userId && order.userId.toString() === req.user._id.toString();
    const isAdmin = req.user.role === "admin";
    if (!isOwner && !isAdmin) {
      return res.status(403).json({ error: "Not your order. Log in with the account that placed it." });
    }

    const messages = await Message.find({ orderId: order._id })
      .sort({ createdAt: 1 })
      .limit(50)
      .lean();

    res.json({
      order,
      timeline: buildTimeline(order),
      progress: timelineProgressPercent(order),
      messages,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Could not load tracking" });
  }
});

// GET /api/orders/:id
router.get("/:id", protect, async (req, res) => {
  const order = await Order.findById(req.params.id).lean();
  if (!order) return res.status(404).json({ error: "Order not found" });
  if (
    order.userId.toString() !== req.user._id.toString() &&
    req.user.role !== "admin"
  ) {
    return res.status(403).json({ error: "Forbidden" });
  }
  res.json({
    order,
    timeline: buildTimeline(order),
    progress: timelineProgressPercent(order),
  });
});

// PATCH /api/orders/:id/status  (admin) — updates status/tracking + customer message
router.patch("/:id/status", protect, requireAdmin, async (req, res) => {
  try {
    const { status, tracking } = req.body;
    const order = await applyTrackingUpdate(req.params.id, { status, tracking });
    if (!order) return res.status(404).json({ error: "Order not found" });
    res.json({
      order,
      timeline: buildTimeline(order),
      progress: timelineProgressPercent(order),
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message || "Update failed" });
  }
});

module.exports = router;
