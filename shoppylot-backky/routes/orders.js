const express = require("express");
const Order = require("../models/Order");
const Message = require("../models/Message");
const User = require("../models/User");
const { protect, requireAdmin } = require("../middleware/auth");
const {
  postTrackingMessage,
  buildTimeline,
  timelineProgressPercent,
  applyTrackingUpdate,
  STAGE_LABELS,
} = require("../services/trackingSync");

const router = express.Router();

function escapeRegex(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Resolve an order by ShopiLots customer reference.
 * Accepts orderNumber (SL…), shopilotsTrackingRef (SHOP-…), with flexible case/whitespace.
 */
async function findOrderByReference(raw) {
  const key = String(raw || "").trim();
  if (!key) return null;
  const upper = key.toUpperCase();
  // Exact matches first (indexed)
  let order = await Order.findOne({
    $or: [
      { orderNumber: key },
      { orderNumber: upper },
      { shopilotsTrackingRef: key },
      { shopilotsTrackingRef: upper },
    ],
  }).lean();
  if (order) return order;
  // Case-insensitive fallback for older / oddly cased refs
  order = await Order.findOne({
    $or: [
      { orderNumber: new RegExp("^" + escapeRegex(key) + "$", "i") },
      { shopilotsTrackingRef: new RegExp("^" + escapeRegex(key) + "$", "i") },
    ],
  }).lean();
  return order;
}

function publicOrderPayload(order) {
  const stage = order.fulfilmentStage || null;
  const labels = STAGE_LABELS || {};
  const legacyMap = {
    pending: "Order Received",
    paid: "Order Received",
    processing: "Order Activated",
    shipped: "In International Transit",
    out_for_delivery: "Out for Delivery",
    delivered: "Delivered",
    cancelled: "Cancelled",
    refunded: "Refunded",
  };
  const fulfilmentLabel =
    labels[stage] ||
    (stage ? String(stage) : legacyMap[order.status] || order.status || "Order Received");

  const items = (order.items || []).map((it) => {
    const attrs =
      it.variantAttributes instanceof Map
        ? Object.fromEntries(it.variantAttributes)
        : it.variantAttributes && typeof it.variantAttributes === "object"
          ? it.variantAttributes
          : {};
    return {
      title: it.title,
      imageUrl: it.imageUrl || "",
      qty: it.qty,
      priceKobo: it.priceKobo,
      lineTotalKobo: (Number(it.priceKobo) || 0) * (Number(it.qty) || 1),
      variantName: it.variantName || "",
      size: it.size || attrs.size || attrs.Size || "",
      color: it.color || attrs.color || attrs.Color || attrs.colour || "",
      variantAttributes: attrs,
    };
  });

  const visibleEvents = (order.trackingEvents || [])
    .filter((e) => e.customerVisible !== false)
    .map((e) => ({
      stage: e.stage,
      label: e.label || labels[e.stage] || e.stage,
      description: e.description || "",
      location: e.location || "",
      carrier: e.carrier || "",
      trackingNumber: e.trackingNumber || "",
      shippingMethod: e.shippingMethod || "",
      occurredAt: e.occurredAt,
    }));

  const lastEvent =
    visibleEvents.length > 0
      ? visibleEvents[visibleEvents.length - 1]
      : order.tracking?.lastEvent
        ? {
            label: "Update",
            description: order.tracking.lastEvent,
            occurredAt: order.tracking.lastEventAt,
          }
        : null;

  return {
    order: {
      orderNumber: order.orderNumber,
      shopilotsTrackingRef: order.shopilotsTrackingRef || "",
      status: order.status,
      paymentStatus:
        order.paymentStatus ||
        (order.status === "pending" ? "pending" : "paid"),
      fulfilmentStage: stage,
      fulfilmentLabel,
      createdAt: order.createdAt,
      updatedAt: order.updatedAt,
      totalKobo: order.totalKobo,
      subtotalKobo: order.subtotalKobo || null,
      shippingKobo: order.shippingKobo || 0,
      items,
      itemCount: items.length,
      totalQty: items.reduce((s, i) => s + (Number(i.qty) || 0), 0),
      tracking: order.tracking || {},
      shippingMethod: order.shippingMethod || "",
      estimatedDelivery: order.estimatedDelivery || null,
      shipments: (order.shipments || []).map((s) => ({
        carrier: s.carrier,
        trackingNumber: s.trackingNumber,
        trackingUrl: s.trackingUrl,
        method: s.method,
        status: s.status,
      })),
      address: {
        city: order.address?.city || "",
        state: order.address?.state || "",
        country: order.address?.country || "",
      },
    },
    timeline: buildTimeline(order),
    progress: timelineProgressPercent(order),
    trackingEvents: visibleEvents,
    latestUpdate: lastEvent,
  };
}

// GET /api/orders/mine
router.get("/mine", protect, async (req, res) => {
  const orders = await Order.find({ userId: req.user._id })
    .sort({ createdAt: -1 })
    .lean();
  res.json({ orders });
});

/**
 * POST /api/orders/track-public
 * Guest-safe: order reference + email OR phone must match the order.
 */
router.post("/track-public", async (req, res) => {
  try {
    const orderNumber = String(req.body?.orderNumber || "").trim();
    const email = String(req.body?.email || "").trim().toLowerCase();
    const phone = String(req.body?.phone || "").replace(/\D/g, "");
    if (!orderNumber) {
      return res.status(400).json({
        error: "Enter your ShopiLots order reference.",
      });
    }
    if (!email && !phone) {
      return res.status(400).json({
        error: "Enter the email or phone number used at checkout to verify the order.",
      });
    }

    const order = await findOrderByReference(orderNumber);
    if (!order) {
      return res.status(404).json({
        error:
          "We couldn’t find an order with that reference. Please check your order number and try again.",
      });
    }

    const user = order.userId ? await User.findById(order.userId).lean() : null;
    const emails = new Set(
      [order.address?.email, user?.email]
        .filter(Boolean)
        .map((e) => String(e).toLowerCase().trim())
    );
    const phones = new Set(
      [order.address?.phone, user?.phone]
        .filter(Boolean)
        .map((p) => String(p).replace(/\D/g, ""))
        .filter(Boolean)
    );

    const emailOk = email && emails.has(email);
    const phoneOk =
      phone &&
      [...phones].some(
        (p) => p === phone || p.endsWith(phone) || phone.endsWith(p)
      );

    if (!emailOk && !phoneOk) {
      return res.status(403).json({
        error:
          "That reference was found, but the email or phone does not match this order. Please use the contact details from checkout.",
      });
    }

    const messages = await Message.find({ orderId: order._id })
      .sort({ createdAt: 1 })
      .limit(50)
      .lean();

    const payload = publicOrderPayload(order);
    payload.messages = messages.map((m) => ({
      title: m.title,
      body: m.body,
      createdAt: m.createdAt,
      type: m.type,
    }));
    res.json(payload);
  } catch (err) {
    console.error("track-public error:", err);
    res.status(500).json({ error: "Could not load tracking. Please try again." });
  }
});

/**
 * GET /api/orders/track/:orderNumber
 * Logged-in owner or admin — same payload shape as track-public.
 */
router.get("/track/:orderNumber", protect, async (req, res) => {
  try {
    const order = await findOrderByReference(req.params.orderNumber);
    if (!order) {
      return res.status(404).json({
        error:
          "We couldn’t find an order with that reference. Please check your order number and try again.",
      });
    }

    const isOwner =
      order.userId && order.userId.toString() === req.user._id.toString();
    const isAdmin = req.user.role === "admin";
    if (!isOwner && !isAdmin) {
      return res.status(403).json({
        error:
          "This order belongs to another account. Log in with the account used at checkout, or track as a guest with your order email.",
      });
    }

    const messages = await Message.find({ orderId: order._id })
      .sort({ createdAt: 1 })
      .limit(50)
      .lean();

    const payload = publicOrderPayload(order);
    payload.messages = messages.map((m) => ({
      title: m.title,
      body: m.body,
      createdAt: m.createdAt,
      type: m.type,
    }));
    // Owner/admin may see full address city/state already limited in public payload
    res.json(payload);
  } catch (err) {
    console.error("track error:", err);
    res.status(500).json({ error: "Could not load tracking. Please try again." });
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

// PATCH /api/orders/:id/status  (admin)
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
module.exports.findOrderByReference = findOrderByReference;
