const crypto = require("node:crypto");
const Order = require("../models/Order");
const Message = require("../models/Message");
const User = require("../models/User");
const cj = require("./cj");
const { sendTrackingUpdateEmail } = require("./orderEmail");

const TRACKING_EMAIL_RETRY_MS = 10 * 60 * 1000;

const FULFILMENT_STAGES = Order.FULFILMENT_STAGES || [];
const STAGE_LABELS = Order.STAGE_LABELS || {};
const stageToLegacyStatus = Order.stageToLegacyStatus;

/** Ordered progression used for customer timeline (excludes terminal exception states) */
const TIMELINE_STAGES = [
  "order_received",
  "awaiting_activation",
  "activated",
  "processing_supplier",
  "warehouse",
  "consolidation",
  "handed_to_courier",
  "in_international_transit",
  "landed_destination",
  "customs",
  "local_dispatch",
  "out_for_delivery",
  "delivered",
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
      `Status: ${status || order.fulfilmentStage || order.status}.` +
        (order.tracking?.number
          ? ` Tracking: ${order.tracking.carrier || ""} ${order.tracking.number}`
          : ""),
    meta: {
      carrier: order.tracking?.carrier,
      trackingNumber: order.tracking?.number,
      supplierName: order.items?.[0]?.supplierName,
      status: status || order.fulfilmentStage || order.status,
    },
    createdBy: "system",
  });
}

function currentStageKey(order) {
  return order.fulfilmentStage || stageFromLegacy(order.status) || "order_received";
}

function stageFromLegacy(status) {
  const map = {
    pending: "order_received",
    paid: "awaiting_activation",
    processing: "activated",
    shipped: "in_international_transit",
    out_for_delivery: "out_for_delivery",
    delivered: "delivered",
    cancelled: "cancelled",
    refunded: "refunded",
  };
  return map[status] || "order_received";
}

function buildTimeline(order) {
  const stage = currentStageKey(order);
  const events = Array.isArray(order.trackingEvents) ? order.trackingEvents : [];
  const completedKeys = new Set(
    events
      .filter((e) => e.customerVisible !== false && e.stage)
      .map((e) => e.stage)
  );
  completedKeys.add(stage);

  // Special shipping method display
  let displayStages = TIMELINE_STAGES.slice();
  if (order.shippingMethod === "air") {
    displayStages = displayStages.map((s) =>
      s === "in_international_transit" ? "shipped_air" : s
    );
  } else if (order.shippingMethod === "sea") {
    displayStages = displayStages.map((s) =>
      s === "in_international_transit" ? "shipped_sea" : s
    );
  }

  const currentIdx = displayStages.findIndex(
    (s) => s === stage || (stage === "shipped_air" || stage === "shipped_sea") && s.includes("shipped")
  );
  const terminal = ["cancelled", "refunded", "exception", "on_hold"].includes(stage);

  return displayStages.map((key, index) => {
    const label = STAGE_LABELS[key] || key;
    let state = "pending";
    if (terminal && key !== stage) {
      state = completedKeys.has(key) ? "done" : "skipped";
    } else if (key === stage || (currentIdx === index && !terminal)) {
      state = "active";
    } else if (currentIdx >= 0 && index < currentIdx) {
      state = "done";
    } else if (completedKeys.has(key) && currentIdx >= 0 && index < currentIdx) {
      state = "done";
    }
    const matching = events
      .filter((e) => e.stage === key || e.stage === stage)
      .sort((a, b) => new Date(a.occurredAt) - new Date(b.occurredAt));
    const last = matching[matching.length - 1];
    return {
      key,
      label,
      state,
      occurredAt: last?.occurredAt || null,
      description: last?.description || "",
    };
  });
}

function timelineProgressPercent(order) {
  const stage = currentStageKey(order);
  if (stage === "delivered") return 100;
  if (["cancelled", "refunded"].includes(stage)) return 0;
  const idx = TIMELINE_STAGES.indexOf(
    stage === "shipped_air" || stage === "shipped_sea"
      ? "in_international_transit"
      : stage
  );
  if (idx < 0) return 5;
  return Math.round((idx / (TIMELINE_STAGES.length - 1)) * 100);
}

function getTrackingEmailFingerprint(order) {
  const tracking = order.tracking || {};
  const lastEventAt = tracking.lastEventAt
    ? new Date(tracking.lastEventAt).toISOString()
    : "";
  const snapshot = [
    order.status || "",
    order.fulfilmentStage || "",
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

/**
 * Append a customer-visible tracking event and sync coarse status fields.
 */
function pushTrackingEvent(order, event, adminUser) {
  const stage = event.stage || order.fulfilmentStage;
  const label = STAGE_LABELS[stage] || event.label || stage;
  order.trackingEvents = order.trackingEvents || [];
  order.trackingEvents.push({
    stage,
    label,
    description: String(event.description || "").slice(0, 2000),
    location: String(event.location || "").slice(0, 500),
    carrier: String(event.carrier || order.tracking?.carrier || "").slice(0, 200),
    trackingNumber: String(event.trackingNumber || order.tracking?.number || "").slice(0, 200),
    supplierOrderRef: String(event.supplierOrderRef || order.supplierOrderRef || "").slice(0, 200),
    shippingMethod: event.shippingMethod || order.shippingMethod || "",
    estimatedDelivery: event.estimatedDelivery || order.estimatedDelivery || null,
    customerVisible: event.customerVisible !== false,
    occurredAt: event.occurredAt ? new Date(event.occurredAt) : new Date(),
    createdBy: adminUser ? "admin" : "system",
    adminId: adminUser?._id || null,
  });
  order.tracking = order.tracking || {};
  if (event.carrier) order.tracking.carrier = String(event.carrier).slice(0, 200);
  if (event.trackingNumber) {
    order.tracking.number = String(event.trackingNumber).slice(0, 200);
    order.tracking.url =
      "https://t.17track.net/en#nums=" + encodeURIComponent(order.tracking.number);
  }
  if (event.description) order.tracking.lastEvent = String(event.description).slice(0, 500);
  order.tracking.lastEventAt = new Date();
}

/**
 * Manual order activation (paid → activated).
 */
async function activateOrder(orderId, adminUser) {
  const order = await Order.findById(orderId);
  if (!order) return null;
  if (order.paymentStatus !== "paid" && order.status !== "paid") {
    const err = new Error("Only paid orders can be activated.");
    err.status = 400;
    throw err;
  }
  if (order.fulfilmentStage === "activated" || order.activatedAt) {
    return order;
  }
  order.fulfilmentStage = "activated";
  order.activatedAt = new Date();
  order.activatedBy = adminUser?._id || null;
  order.activatedByName = adminUser?.name || adminUser?.email || "admin";
  order.status = stageToLegacyStatus("activated", order.paymentStatus);
  pushTrackingEvent(
    order,
    {
      stage: "activated",
      description: "Your order has been activated and is entering fulfilment.",
      customerVisible: true,
    },
    adminUser
  );
  queueTrackingEmail(order);
  await order.save();
  await postTrackingMessage(order, {
    title: "Order activated",
    body: "Your order has been activated and is now being prepared for fulfilment.",
    status: "activated",
  });
  await attemptTrackingEmail(order);
  return order;
}

/**
 * Admin fulfilment / shipping status update.
 */
async function applyFulfilmentUpdate(orderId, payload, adminUser) {
  const order = await Order.findById(orderId);
  if (!order) return null;

  const previousFingerprint = getTrackingEmailFingerprint(order);
  const stage = payload.stage || payload.fulfilmentStage || payload.status;
  if (stage) {
    if (!FULFILMENT_STAGES.includes(stage)) {
      // Allow legacy coarse status values
      const legacyMap = {
        pending: "order_received",
        paid: "awaiting_activation",
        processing: "processing_supplier",
        shipped: "in_international_transit",
        out_for_delivery: "out_for_delivery",
        delivered: "delivered",
        cancelled: "cancelled",
        refunded: "refunded",
      };
      const mapped = legacyMap[stage];
      if (!mapped) throw Object.assign(new Error("Invalid fulfilment stage"), { status: 400 });
      order.fulfilmentStage = mapped;
    } else {
      order.fulfilmentStage = stage;
    }
  }

  if (payload.shippingMethod === "air" || payload.shippingMethod === "sea") {
    order.shippingMethod = payload.shippingMethod;
    if (order.fulfilmentStage === "in_international_transit" || payload.stage === "in_international_transit") {
      order.fulfilmentStage =
        payload.shippingMethod === "air" ? "shipped_air" : "shipped_sea";
    }
  }
  if (payload.destinationPortType === "airport" || payload.destinationPortType === "seaport") {
    order.destinationPortType = payload.destinationPortType;
  }
  if (payload.supplierOrderRef != null) {
    order.supplierOrderRef = String(payload.supplierOrderRef).slice(0, 200);
  }
  if (payload.logisticsRef != null) {
    order.logisticsRef = String(payload.logisticsRef).slice(0, 200);
  }
  if (payload.estimatedDelivery) {
    const d = new Date(payload.estimatedDelivery);
    if (!Number.isNaN(d.getTime())) order.estimatedDelivery = d;
  }

  order.tracking = order.tracking || {};
  if (payload.carrier != null) order.tracking.carrier = String(payload.carrier).slice(0, 200);
  if (payload.trackingNumber != null) {
    order.tracking.number = String(payload.trackingNumber).slice(0, 200);
    if (order.tracking.number) {
      order.tracking.url =
        "https://t.17track.net/en#nums=" + encodeURIComponent(order.tracking.number);
    }
  }
  if (payload.trackingUrl) order.tracking.url = String(payload.trackingUrl).slice(0, 500);

  order.status = stageToLegacyStatus(order.fulfilmentStage, order.paymentStatus);

  const description =
    payload.description ||
    payload.lastEvent ||
    STAGE_LABELS[order.fulfilmentStage] ||
    "Order status updated";

  const customerVisible = payload.customerVisible !== false;
  pushTrackingEvent(
    order,
    {
      stage: order.fulfilmentStage,
      description,
      location: payload.location || "",
      carrier: order.tracking.carrier,
      trackingNumber: order.tracking.number,
      supplierOrderRef: order.supplierOrderRef,
      shippingMethod: order.shippingMethod,
      estimatedDelivery: order.estimatedDelivery,
      customerVisible,
      occurredAt: payload.occurredAt || new Date(),
    },
    adminUser
  );

  if (payload.adminNote) {
    order.adminNotes = order.adminNotes || [];
    order.adminNotes.push({
      body: String(payload.adminNote).slice(0, 4000),
      createdAt: new Date(),
      adminId: adminUser?._id || null,
      adminName: adminUser?.name || adminUser?.email || "admin",
    });
  }

  const changed = previousFingerprint !== getTrackingEmailFingerprint(order);
  if (changed && customerVisible) queueTrackingEmail(order);
  await order.save();
  if (changed && customerVisible) {
    await postTrackingMessage(order, {
      title: STAGE_LABELS[order.fulfilmentStage] || "Order status updated",
      body: description,
      status: order.fulfilmentStage,
    });
    await attemptTrackingEmail(order);
  }
  return order;
}

/** Backward-compatible wrapper used by existing routes */
async function applyTrackingUpdate(orderId, { status, tracking }) {
  return applyFulfilmentUpdate(orderId, {
    stage: status,
    carrier: tracking?.carrier,
    trackingNumber: tracking?.number,
    trackingUrl: tracking?.url,
    description: tracking?.lastEvent,
    occurredAt: tracking?.lastEventAt,
    customerVisible: true,
  });
}

function mapCjStatus(status) {
  const value = String(status || "").toUpperCase();
  if (["DELIVERED", "SIGNED", "FINISHED"].includes(value)) return "delivered";
  if (["SHIPPED", "TRANSPORTING", "IN_TRANSIT", "OUT_FOR_DELIVERY"].includes(value)) {
    return value === "OUT_FOR_DELIVERY" ? "out_for_delivery" : "in_international_transit";
  }
  if (["PROCESSING", "IN_PROCESS", "UNSHIPPED", "PENDING"].includes(value)) {
    return "processing_supplier";
  }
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
  const nextStage = mapCjStatus(detail.orderStatus || detail.status);
  if (nextStage) order.fulfilmentStage = nextStage;

  const trackingNumber = getTrackingNumber(detail);
  const carrier = String(
    detail.logisticName || detail.logisticsName || order.cjFulfillment.logisticName || ""
  ).trim();
  let latestEvent = "";
  let latestEventAt = null;
  if (trackingNumber) {
    const trackingResponse = await cj.getTrackingInfo(trackingNumber);
    const trackingData = Array.isArray(trackingResponse) ? trackingResponse : [trackingResponse];
    const records = trackingData.flatMap((entry) =>
      Array.isArray(entry?.trackingInfo)
        ? entry.trackingInfo
        : Array.isArray(entry?.trackInfo)
          ? entry.trackInfo
          : Array.isArray(entry?.trackingList)
            ? entry.trackingList
            : []
    );
    records.sort(
      (a, b) => new Date(a.eventTime || a.time || 0) - new Date(b.eventTime || b.time || 0)
    );
    const latest = records[records.length - 1];
    if (latest) {
      latestEvent = String(
        latest.eventDescription || latest.description || latest.status || ""
      ).trim();
      const time = new Date(latest.eventTime || latest.time || "");
      if (!Number.isNaN(time.getTime())) latestEventAt = time;
    }
  }

  order.tracking = order.tracking || {};
  if (trackingNumber) {
    order.tracking.number = trackingNumber;
    order.tracking.url =
      "https://t.17track.net/en#nums=" + encodeURIComponent(trackingNumber);
  }
  if (carrier) order.tracking.carrier = carrier;
  if (latestEvent) order.tracking.lastEvent = latestEvent;
  if (latestEventAt) order.tracking.lastEventAt = latestEventAt;
  order.status = stageToLegacyStatus(order.fulfilmentStage, order.paymentStatus);

  const changed = previousFingerprint !== getTrackingEmailFingerprint(order);
  if (!changed) {
    await attemptTrackingEmail(order);
    return order;
  }
  pushTrackingEvent(order, {
    stage: order.fulfilmentStage,
    description: latestEvent || STAGE_LABELS[order.fulfilmentStage] || "Supplier update",
    carrier,
    trackingNumber,
    customerVisible: true,
  });
  queueTrackingEmail(order);
  await order.save();
  await postTrackingMessage(order, {
    title: "CJ Dropshipping order update",
    status: order.fulfilmentStage,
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
  applyFulfilmentUpdate,
  activateOrder,
  syncOrderTracking,
  FULFILMENT_STAGES,
  STAGE_LABELS,
  TIMELINE_STAGES,
};
