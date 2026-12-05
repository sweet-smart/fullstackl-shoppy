const express = require("express");
const Order = require("../models/Order");
const { protect, requireAdmin } = require("../middleware/auth");

const router = express.Router();

// GET /api/orders/mine
router.get("/mine", protect, async (req, res) => {
  const orders = await Order.find({ userId: req.user._id }).sort({ createdAt: -1 }).lean();
  res.json({ orders });
});

// GET /api/orders/track/:orderNumber  (logged-in owner or public with order number)
router.get("/track/:orderNumber", protect, async (req, res) => {
  const order = await Order.findOne({ orderNumber: req.params.orderNumber }).lean();
  if (!order) return res.status(404).json({ error: "Order not found" });
  if (
    order.userId &&
    order.userId.toString() !== req.user._id.toString() &&
    req.user.role !== "admin"
  ) {
    return res.status(403).json({ error: "Not your order" });
  }
  res.json({ order });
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
  res.json({ order });
});

// PATCH /api/orders/:id/status  (admin)
router.patch("/:id/status", protect, requireAdmin, async (req, res) => {
  const { status, tracking } = req.body;
  const order = await Order.findById(req.params.id);
  if (!order) return res.status(404).json({ error: "Order not found" });
  if (status) order.status = status;
  if (tracking) {
    order.tracking = { ...order.tracking?.toObject?.() || order.tracking || {}, ...tracking };
    order.tracking.lastEventAt = new Date();
  }
  await order.save();

  const { postTrackingMessage } = require("../services/trackingSync");
  await postTrackingMessage(order, {
    title: `Status: ${order.status}`,
    body: tracking?.lastEvent || `Your order is now ${order.status}.`,
    status: order.status,
  });

  res.json({ order });
});

module.exports = router;
