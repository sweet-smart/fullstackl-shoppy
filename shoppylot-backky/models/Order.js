const mongoose = require("mongoose");

/**
 * Fulfilment / shipping stages (customer-visible when published).
 * Payment status stays independent of these.
 */
const FULFILMENT_STAGES = [
  "order_received",
  "awaiting_activation",
  "activated",
  "processing_supplier",
  "warehouse",
  "consolidation",
  "handed_to_courier",
  "shipped_air",
  "shipped_sea",
  "in_international_transit",
  "landed_destination",
  "customs",
  "local_dispatch",
  "out_for_delivery",
  "delivered",
  "on_hold",
  "delivery_attempted",
  "exception",
  "cancelled",
  "refunded",
];

const STAGE_LABELS = {
  order_received: "Order Received",
  awaiting_activation: "Awaiting Activation",
  activated: "Order Activated",
  processing_supplier: "Processing at Supplier",
  warehouse: "Arrived at Warehouse",
  consolidation: "Currently in Consolidation",
  handed_to_courier: "Handed to Courier",
  shipped_air: "Shipped by Air",
  shipped_sea: "Shipped by Sea",
  in_international_transit: "In International Transit",
  landed_destination: "Landed at Destination Airport/Port",
  customs: "Customs Clearance",
  local_dispatch: "Currently Moving for Dispatch",
  out_for_delivery: "Out for Delivery",
  delivered: "Delivered",
  on_hold: "Fulfilment On Hold",
  delivery_attempted: "Delivery Attempted",
  exception: "Delivery Exception",
  cancelled: "Cancelled",
  refunded: "Refunded",
};

/** Map detailed fulfilment stage → legacy order.status for existing clients */
function stageToLegacyStatus(stage, paymentStatus) {
  if (stage === "cancelled") return "cancelled";
  if (stage === "refunded") return "refunded";
  if (stage === "delivered") return "delivered";
  if (stage === "out_for_delivery" || stage === "delivery_attempted") return "out_for_delivery";
  if (
    [
      "shipped_air",
      "shipped_sea",
      "in_international_transit",
      "landed_destination",
      "customs",
      "local_dispatch",
      "handed_to_courier",
      "warehouse",
      "consolidation",
    ].includes(stage)
  ) {
    return "shipped";
  }
  if (stage === "activated" || stage === "processing_supplier" || stage === "on_hold") {
    return "processing";
  }
  if (paymentStatus === "paid" || stage === "awaiting_activation") return "paid";
  return "pending";
}

const orderItemSchema = new mongoose.Schema(
  {
    productId: { type: mongoose.Schema.Types.ObjectId, ref: "Product" },
    title: String,
    priceKobo: Number,
    qty: { type: Number, min: 1 },
    imageUrl: String,
    shopilotsVariantId: String,
    variantName: String,
    variantAttributes: { type: Map, of: String, default: () => new Map() },
    size: String,
    color: String,
    supplierName: String,
    supplierSku: String,
    supplierProductId: String,
    supplierVariantId: String,
    supplierOriginCountryCode: String,
    supplierSourceUrl: String,
    supplierCost: { type: Number, default: null },
    supplierCurrency: { type: String, default: "" },
    deliveredAt: Date,
  },
  { _id: false }
);

const trackingEventSchema = new mongoose.Schema(
  {
    stage: { type: String, enum: FULFILMENT_STAGES },
    label: String,
    description: { type: String, default: "" },
    location: { type: String, default: "" },
    carrier: { type: String, default: "" },
    trackingNumber: { type: String, default: "" },
    supplierOrderRef: { type: String, default: "" },
    shippingMethod: { type: String, enum: ["", "air", "sea"], default: "" },
    estimatedDelivery: Date,
    customerVisible: { type: Boolean, default: true },
    occurredAt: { type: Date, default: Date.now },
    createdBy: { type: String, default: "system" },
    adminId: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  },
  { _id: true }
);

const adminNoteSchema = new mongoose.Schema(
  {
    body: { type: String, required: true },
    createdAt: { type: Date, default: Date.now },
    adminId: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    adminName: { type: String, default: "" },
  },
  { _id: true }
);

const orderSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", index: true },
    orderNumber: { type: String, unique: true, index: true },
    items: [orderItemSchema],
    totalKobo: { type: Number, required: true },
    subtotalKobo: { type: Number, default: 0 },
    shippingKobo: { type: Number, default: 0 },
    visitorId: { type: String, default: "", index: true },
    couponCode: { type: String, default: "", index: true },
    discountKobo: { type: Number, default: 0 },
    address: {
      fullName: String,
      email: String,
      phone: String,
      line1: String,
      line2: String,
      city: String,
      state: String,
      country: { type: String, default: "NG" },
      zip: String,
      note: String,
    },
    /** Legacy coarse status (kept in sync with fulfilmentStage) */
    status: {
      type: String,
      enum: [
        "pending",
        "paid",
        "processing",
        "shipped",
        "out_for_delivery",
        "delivered",
        "cancelled",
        "refunded",
      ],
      default: "pending",
      index: true,
    },
    /** Independent of fulfilment */
    paymentStatus: {
      type: String,
      enum: ["pending", "paid", "failed", "refunded"],
      default: "pending",
      index: true,
    },
    /** Detailed fulfilment / shipping stage */
    fulfilmentStage: {
      type: String,
      enum: FULFILMENT_STAGES,
      default: "order_received",
      index: true,
    },
    shippingMethod: {
      type: String,
      enum: ["", "air", "sea"],
      default: "",
    },
    estimatedDelivery: { type: Date, default: null },
    destinationPortType: {
      type: String,
      enum: ["", "airport", "seaport"],
      default: "",
    },
    activatedAt: { type: Date, default: null },
    activatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    activatedByName: { type: String, default: "" },
    trackingEvents: { type: [trackingEventSchema], default: [] },
    adminNotes: { type: [adminNoteSchema], default: [] },
    tracking: {
      carrier: String,
      number: String,
      url: String,
      lastEvent: String,
      lastEventAt: Date,
    },
    shopilotsTrackingRef: { type: String, unique: true, sparse: true, index: true },
    shipments: [
      {
        supplierName: String,
        supplierOrderId: String,
        carrier: String,
        trackingNumber: String,
        trackingUrl: String,
        method: String,
        status: {
          type: String,
          enum: [
            "pending",
            "processing",
            "warehouse",
            "dispatched",
            "in_transit",
            "destination_country",
            "customs",
            "local_delivery",
            "out_for_delivery",
            "delivered",
            "exception",
            "returned",
            "cancelled",
          ],
          default: "pending",
        },
        estimatedDeliveryStart: Date,
        estimatedDeliveryEnd: Date,
        actualDispatchAt: Date,
        actualDeliveryAt: Date,
        lastSyncAt: Date,
        events: [
          {
            status: String,
            description: String,
            location: String,
            occurredAt: Date,
            source: { type: String, default: "supplier" },
            raw: String,
          },
        ],
      },
    ],
    supplierOrderRef: String,
    logisticsRef: { type: String, default: "" },
    cjFulfillment: {
      status: {
        type: String,
        enum: ["not_submitted", "submitting", "submitted", "failed", "skipped"],
        default: "not_submitted",
      },
      supplierOrderNumber: String,
      logisticName: String,
      attemptedAt: Date,
      submittedAt: Date,
      lastError: String,
    },
    paymentRef: String,
    confirmationEmailAttemptedAt: Date,
    confirmationEmailSentAt: Date,
    trackingEmailPending: { type: Boolean, default: false },
    trackingEmailFingerprint: String,
    trackingEmailAttemptedAt: Date,
    trackingEmailSentAt: Date,
    trackingEmailLastError: String,
  },
  { timestamps: true }
);

// Any saved delivery update (admin or courier sync) sends the review invitation once.
orderSchema.post("save", (doc) => {
  require("../services/reviews").notifyDelivered(doc._id).catch((e) => console.error("Review invite:", e.message));
});

orderSchema.statics.FULFILMENT_STAGES = FULFILMENT_STAGES;
orderSchema.statics.STAGE_LABELS = STAGE_LABELS;
orderSchema.statics.stageToLegacyStatus = stageToLegacyStatus;

orderSchema.statics.generateOrderNumber = function () {
  const n = Math.floor(10000 + Math.random() * 90000);
  return "SL" + n;
};

/** Customer-facing reference: SHOP-YYYYMMDD-XXXX (one per checkout) */
orderSchema.statics.generateTrackingRef = async function () {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  const dayPrefix = `SHOP-${y}${m}${d}-`;
  // Also accept legacy SHOP-YYYY-###### when counting is not required
  const latest = await this.findOne({
    shopilotsTrackingRef: new RegExp("^" + dayPrefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")),
  })
    .sort({ shopilotsTrackingRef: -1 })
    .select("shopilotsTrackingRef")
    .lean();
  let n = 1;
  if (latest && latest.shopilotsTrackingRef) {
    const part = latest.shopilotsTrackingRef.split("-").pop();
    const parsed = parseInt(part, 10);
    if (Number.isFinite(parsed)) n = parsed + 1;
  }
  return dayPrefix + String(n).padStart(4, "0");
};

module.exports = mongoose.model("Order", orderSchema);
module.exports.FULFILMENT_STAGES = FULFILMENT_STAGES;
module.exports.STAGE_LABELS = STAGE_LABELS;
module.exports.stageToLegacyStatus = stageToLegacyStatus;
