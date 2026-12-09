const mongoose = require("mongoose");

const messageSchema = new mongoose.Schema(
  {
    by: { type: String, enum: ["customer", "agent", "system"], default: "customer" },
    body: { type: String, required: true },
    isInternal: { type: Boolean, default: false },
    emailStatus: { type: String, enum: ["", "queued", "sent", "failed"], default: "" },
    authorName: { type: String, default: "" },
  },
  { timestamps: true }
);

const supportInquirySchema = new mongoose.Schema(
  {
    reference: { type: String, unique: true, index: true },
    category: {
      type: String,
      enum: ["customer_support", "business", "supplier", "general"],
      required: true,
      index: true,
    },
    fullName: { type: String, required: true, trim: true },
    email: { type: String, required: true, trim: true, lowercase: true },
    subject: { type: String, required: true, trim: true },
    message: { type: String, required: true },
    orderNumber: { type: String, default: "" },
    productId: { type: String, default: "" },
    productTitle: { type: String, default: "" },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    status: {
      type: String,
      enum: ["new", "pending", "resolved", "escalated"],
      default: "new",
      index: true,
    },
    assignedTo: { type: String, default: "" },
    escalatedAt: { type: Date, default: null },
    escalatedBy: { type: String, default: "" },
    thread: { type: [messageSchema], default: [] },
    ackEmailStatus: { type: String, enum: ["", "sent", "failed", "skipped"], default: "" },
  },
  { timestamps: true }
);

module.exports = mongoose.model("SupportInquiry", supportInquirySchema);
