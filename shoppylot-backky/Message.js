const mongoose = require("mongoose");

/**
 * In-site messages for order tracking updates and support.
 * Shown on track-order and account pages.
 */
const messageSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", index: true },
    orderId: { type: mongoose.Schema.Types.ObjectId, ref: "Order", index: true },
    orderNumber: String,
    type: {
      type: String,
      enum: ["tracking", "system", "support", "supplier"],
      default: "tracking",
    },
    title: String,
    body: { type: String, required: true },
    meta: {
      carrier: String,
      trackingNumber: String,
      supplierName: String,
      status: String,
    },
    read: { type: Boolean, default: false },
    createdBy: { type: String, default: "system" },
  },
  { timestamps: true }
);

module.exports = mongoose.model("Message", messageSchema);
