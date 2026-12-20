const crypto = require("node:crypto");
const Order = require("../models/Order");
const Message = require("../models/Message");
const User = require("../models/User");
const cj = require("./cj");
const { sendTrackingUpdateEmail } = require("./orderEmail");

const TRACKING_EMAIL_RETRY_MS = 10 * 60 * 1000;

const ORDER_STAGES = [
  { key: "pending", label: "Order placed" },
  { key: "paid", label: "Payment confirmed" },
  { key: "processing", label: "Processing" },
  { key: "shipped", label: "Shipped" },
  { key: "out_for_delivery", label: "Out for delivery" },
  { key: "delivered", label: "Delivered" },
];

async function postTrackingMessage(order, { title, body, status }) {
  if (!order.userId) return null;
  return Message.create({
    userId: order.userId,
    orderId: order._id,
    orderNumber: order.orderNumber,
    type: "tracking",
    title: title || `Order ${order.orderNumber} update`,
    body:
      body ||
      `Status: ${status || order.status}.` +
        (order.tracking?.number
          ? ` Tracking: ${order.tracking.carrier || ""} ${order.tracking.number}`
          : ""),
    meta: {
      carrier: order.tracking?.carrier,
      trackingNumber: order.tracking?.number,
      supplierName: order.items?.[0]?.supplierName,
      status: status || order.status,
    },
    createdBy: "system",
  });
}

function buildTimeline(order) {
  const current = ORDER_STAGES.findIndex((stage) => stage.key === order.status);
  return ORDER_STAGES.map((stage, index) => ({
    ...stage,
    state: current < 0
      ? "skipped"
      : index < current
        ? "done"
        : index === current
          ? "active"
          : "pending",
  }));
}

function timelineProgressPercent(order) {
  const stage = ORDER_STAGES.findIndex((item) => item.key === order.status);
  if (order.status === "delivered") return 100;
  if (stage < 0) return 0;
  return Math.round((stage / (ORDER_STAGES.length - 1)) * 100);
}

function getTrackingEmailFingerprint(order) {
  const tracking = order.tracking || {};
  const lastEventAt = tracking.lastEventAt
    ? new Date(tracking.lastEventAt).toISOString()
    : "";
  const snapshot = [
    order.status || "",
    tracking.carrier || "",
    tracking.number || "",
    tracking.url || "",
    tracking.lastEvent || "",
    lastEventAt,
  ];
  return crypto.createHash("sha256").update(JSON.stringify(snapshot)).digest("hex");
}

function queueTrackingEmail(order) {
  order.trackingEmailFingerprint = getTrackingEmailFingerprint(order);
  order.trackingEmailPending = true;
  order.trackingEmailAttemptedAt = undefined;
  order.trackingEmailLastError = "";
}

async function sendPendingTrackingEmail(orderId) {
  const order = await Order.findById(orderId);
  if (!order?.trackingEmailPending || !order.trackingEmailFingerprint) return false;

  const retryAfter = new Date(Date.now() - TRACKING_EMAIL_RETRY_MS);
  const fingerprint = order.trackingEmailFingerprint;
  const claimed = await Order.findOneAndUpdate(
    {
      _id: order._id,
      trackingEmailPending: true,
      trackingEmailFingerprint: fingerprint,
      $or: [
        { trackingEmailAttemptedAt: { $exists: false } },
        { trackingEmailAttemptedAt: null },
        { trackingEmailAttemptedAt: { $lt: retryAfter } },
      ],
    },
    {
      $set: {
        trackingEmailAttemptedAt: new Date(),
        trackingEmailLastError: "",
      },
    },
    { new: true }
  );
  if (!claimed) return false;

  try {
    const customer = await User.findById(claimed.userId).select("email");
    const to =
      (customer && customer.email) ||
      (claimed.address && claimed.address.email) ||
      "";
    if (!to) throw new Error("Customer email address not found");
    await sendTrackingUpdateEmail(to, claimed);
    await Order.updateOne(
      { _id: claimed._id, trackingEmailFingerprint: fingerprint },
      {
        $set: {
          trackingEmailPending: false,
          trackingEmailSentAt: new Date(),
        },
        $unset: { trackingEmailLastError: "" },
      }
    );
    return true;
  } catch (error) {
    await Order.updateOne(
      { _id: claimed._id, trackingEmailFingerprint: fingerprint },
      {
        $set: {
          trackingEmailLastError: String(error.message || "Tracking email failed").slice(0, 500),
        },
      }
    );
    throw error;
  }
}

async function retryPendingTrackingEmails() {
  const retryAfter = new Date(Date.now() - TRACKING_EMAIL_RETRY_MS);
  const pending = await Order.find({
    trackingEmailPending: true,
    $or: [
      { trackingEmailAttemptedAt: { $exists: false } },
      { trackingEmailAttemptedAt: null },
      { trackingEmailAttemptedAt: { $lt: retryAfter } },
    ],
  })
    .select("_id orderNumber")
    .limit(50);

  for (const order of pending) {
    try {
      await sendPendingTrackingEmail(order._id);
    } catch (error) {
      console.error(`Tracking update email failed for ${order.orderNumber}:`, error.message);
    }
  }
}

async function attemptTrackingEmail(order) {
  try {
    await sendPendingTrackingEmail(order._id);
  } catch (error) {
    console.error(`Tracking update email failed for ${order.orderNumber}:`, error.message);
  }
}

async function applyTrackingUpdate(orderId, { status, tracking }) {
  const order = await Order.findById(orderId);
  if (!order) return null;
  const previousFingerprint = getTrackingEmailFingerprint(order);
  order.tracking = order.tracking || {};

  const allowedStatuses = [
    "pending",
    "paid",
    "processing",
    "shipped",
    "out_for_delivery",
    "delivered",
    "cancelled",
    "refunded",
  ];
  if (status !== undefined) {
    if (!allowedStatuses.includes(status)) throw new Error("Invalid order status");
    order.status = status;
  }
  if (tracking && typeof tracking === "object") {
    for (const field of ["carrier", "number", "url", "lastEvent"]) {
      if (typeof tracking[field] === "string") {
        order.tracking[field] = tracking[field].trim().slice(0, 500);
      }
    }
    if (tracking.lastEventAt) {
      const eventDate = new Date(tracking.lastEventAt);
      if (Number.isNaN(eventDate.getTime())) throw new Error("Invalid tracking event date");
      order.tracking.lastEventAt = eventDate;
    }
  }
  const changed = previousFingerprint !== getTrackingEmailFingerprint(order);
  if (changed) queueTrackingEmail(order);
  await order.save();
  if (changed) {
    await postTrackingMessage(order, {
      title: "Order status updated",
      status: order.status,
    });
    await attemptTrackingEmail(order);
  }
  return order;
}

function mapCjStatus(status) {
  const value = String(status || "").toUpperCase();
  if (["DELIVERED", "SIGNED", "FINISHED"].includes(value)) return "delivered";
  if (["SHIPPED", "TRANSPORTING", "IN_TRANSIT", "OUT_FOR_DELIVERY"].includes(value)) {
    return value === "OUT_FOR_DELIVERY" ? "out_for_delivery" : "shipped";
  }
  if (["PROCESSING", "IN_PROCESS", "UNSHIPPED", "PENDING"].includes(value)) return "processing";
  if (["CANCELLED", "CANCELED"].includes(value)) return "cancelled";
  return null;
}

function getTrackingNumber(detail) {
  return String(
    detail.trackNumber ||
    detail.trackingNumber ||
    detail.logisticTrackingNumber ||
    detail.trackingNo ||
    ""
  ).trim();
}

async function syncOrderTracking(orderId) {
  const order = await Order.findById(orderId);
  if (!order || order.cjFulfillment?.status !== "submitted") return order;

  const supplierOrderNumber =
    order.cjFulfillment.supplierOrderNumber || order.supplierOrderRef;
  const detailResponse = await cj.getOrderDetail(supplierOrderNumber);
  const detail = Array.isArray(detailResponse) ? detailResponse[0] : detailResponse;
  if (!detail || typeof detail !== "object") {
    throw new Error(`CJ returned no order detail for ${supplierOrderNumber}`);
  }

  const previousFingerprint = getTrackingEmailFingerprint(order);
  const nextStatus = mapCjStatus(detail.orderStatus || detail.status);
  if (nextStatus) order.status = nextStatus;

  const trackingNumber = getTrackingNumber(detail);
  const carrier = String(detail.logisticName || detail.logisticsName || order.cjFulfillment.logisticName || "").trim();
  let latestEvent = "";
  let latestEventAt = null;
  if (trackingNumber) {
    const trackingResponse = await cj.getTrackingInfo(trackingNumber);
    const trackingData = Array.isArray(trackingResponse) ? trackingResponse : [trackingResponse];
    const records = trackingData.flatMap((entry) =>
      Array.isArray(entry?.trackingInfo) ? entry.trackingInfo :
      Array.isArray(entry?.trackInfo) ? entry.trackInfo :
      Array.isArray(entry?.trackingList) ? entry.trackingList : []
    );
    records.sort((a, b) => new Date(a.eventTime || a.time || 0) - new Date(b.eventTime || b.time || 0));
    const latest = records[records.length - 1];
    if (latest) {
      latestEvent = String(latest.eventDescription || latest.description || latest.status || "").trim();
      const time = new Date(latest.eventTime || latest.time || "");
      if (!Number.isNaN(time.getTime())) latestEventAt = time;
    }
  }

  if (trackingNumber) {
    order.tracking.number = trackingNumber;
    order.tracking.url = "https://t.17track.net/en#nums=" + encodeURIComponent(trackingNumber);
  }
  if (carrier) order.tracking.carrier = carrier;
  if (latestEvent) order.tracking.lastEvent = latestEvent;
  if (latestEventAt) order.tracking.lastEventAt = latestEventAt;
  const changed = previousFingerprint !== getTrackingEmailFingerprint(order);
  if (!changed) {
    await attemptTrackingEmail(order);
    return order;
  }
  queueTrackingEmail(order);
  await order.save();
  await postTrackingMessage(order, {
    title: "CJ Dropshipping order update",
    status: order.status,
  });
  await attemptTrackingEmail(order);
  return order;
}

module.exports = {
  postTrackingMessage,
  buildTimeline,
  timelineProgressPercent,
  getTrackingEmailFingerprint,
  sendPendingTrackingEmail,
  retryPendingTrackingEmails,
  applyTrackingUpdate,
  syncOrderTracking,
};
