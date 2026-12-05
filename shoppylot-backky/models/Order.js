const mongoose = require("mongoose");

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
    supplierName: String,
    supplierSku: String,
    supplierVariantId: String,
    supplierOriginCountryCode: String,
    supplierSourceUrl: String,
  },
  { _id: false }
);

const orderSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", index: true },
    orderNumber: { type: String, unique: true, index: true },
    items: [orderItemSchema],
    totalKobo: { type: Number, required: true },
    shippingKobo: { type: Number, default: 0 },
    address: {
      fullName: String,
      phone: String,
      line1: String,
      line2: String,
      city: String,
      state: String,
      country: { type: String, default: "NG" },
      zip: String,
      note: String,
    },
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
    tracking: {
      carrier: String,
      number: String,
      url: String,
      lastEvent: String,
      lastEventAt: Date,
    },
    supplierOrderRef: String,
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

orderSchema.statics.generateOrderNumber = function () {
  const n = Math.floor(10000 + Math.random() * 90000);
  return "SL" + n;
};

module.exports = mongoose.model("Order", orderSchema);
