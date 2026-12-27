const mongoose = require("mongoose");

const paymentSchema = new mongoose.Schema(
  {
    orderId: { type: mongoose.Schema.Types.ObjectId, ref: "Order", required: true, index: true },
    provider: {
      type: String,
      enum: ["paystack", "opay_transfer", "manual", "other"],
      default: "opay_transfer",
      index: true,
    },
    method: {
      type: String,
      enum: ["card", "bank_transfer", "ussd", "opay_transfer", "other", ""],
      default: "",
    },
    reference: { type: String, required: true, unique: true, index: true },
    /** Customer-supplied transfer reference / narration (manual OPay path) */
    customerTransferRef: { type: String, default: "" },
    amountKobo: { type: Number, required: true },
    currency: { type: String, default: "NGN" },
    status: {
      type: String,
      enum: ["pending", "awaiting_verification", "success", "failed", "refunded", "disputed"],
      default: "pending",
      index: true,
    },
    verifiedAt: Date,
    verifiedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    verifiedByName: { type: String, default: "" },
    verificationNote: { type: String, default: "" },
    proofUrl: { type: String, default: "" },
    customerName: { type: String, default: "" },
    customerEmail: { type: String, default: "" },
    orderNumber: { type: String, default: "", index: true },
    raw: mongoose.Schema.Types.Mixed,
  },
  { timestamps: true }
);

// Prevent same customer transfer ref being used on multiple successful payments
paymentSchema.index(
  { customerTransferRef: 1 },
  {
    name: "uniq_customerTransferRef",
    unique: true,
    partialFilterExpression: {
      customerTransferRef: { $type: "string", $gt: "" },
      status: { $in: ["success", "awaiting_verification"] },
    },
  }
);

module.exports = mongoose.model("Payment", paymentSchema);
