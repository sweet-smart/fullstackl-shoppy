const mongoose = require("mongoose");

const supplierSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, unique: true },
    type: {
      type: String,
      enum: ["aliexpress", "alibaba", "cj", "jtlgo", "temu", "local", "other"],
      default: "other",
    },
    apiKey: { type: String, select: false },
    baseUrl: String,
    isActive: { type: Boolean, default: true },
    productCount: { type: Number, default: 0 },
    avgShippingDays: String,
    notes: String,
  },
  { timestamps: true }
);

module.exports = mongoose.model("Supplier", supplierSchema);
