const express = require("express");
const Message = require("../models/Message");
const { protect, requireAdmin } = require("../middleware/auth");

const router = express.Router();

// GET /api/messages – current user's inbox
router.get("/", protect, async (req, res) => {
  const messages = await Message.find({ userId: req.user._id })
    .sort({ createdAt: -1 })
    .limit(100)
    .lean();
  res.json({ messages });
});

// GET /api/messages/order/:orderId
router.get("/order/:orderId", protect, async (req, res) => {
  const filter = { orderId: req.params.orderId };
  if (req.user.role !== "admin") filter.userId = req.user._id;
  const messages = await Message.find(filter).sort({ createdAt: 1 }).lean();
  res.json({ messages });
});

// PATCH /api/messages/:id/read
router.patch("/:id/read", protect, async (req, res) => {
  const msg = await Message.findOne({ _id: req.params.id, userId: req.user._id });
  if (!msg) return res.status(404).json({ error: "Not found" });
  msg.read = true;
  await msg.save();
  res.json({ message: msg });
});

// POST /api/messages – admin or user support note
router.post("/", protect, async (req, res) => {
  const { orderId, orderNumber, body, type, title } = req.body;
  if (!body) return res.status(400).json({ error: "body required" });
  const msg = await Message.create({
    userId: req.user.role === "admin" && req.body.userId ? req.body.userId : req.user._id,
    orderId,
    orderNumber,
    type: type || (req.user.role === "admin" ? "support" : "support"),
    title: title || "Message",
    body,
    createdBy: req.user.role === "admin" ? "admin" : "customer",
  });
  res.status(201).json({ message: msg });
});

// Admin: list all recent
router.get("/admin/all", protect, requireAdmin, async (req, res) => {
  const messages = await Message.find().sort({ createdAt: -1 }).limit(200).lean();
  res.json({ messages });
});

module.exports = router;
