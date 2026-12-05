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
router.get("/track/:orderNumber", protect, async (req, res) => {
  try {
    const order = await Order.findOne({ orderNumber: req.params.orderNumber }).lean();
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
