const mongoose = require("mongoose");

const variantSchema = new mongoose.Schema(
  {
    color: String,
    size: String,
    stock: { type: Number, default: 0 },
  },
  { _id: false }
);

const productSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true },
    description: { type: String, default: "" },
    priceKobo: { type: Number, required: true, min: 0 },
    oldPriceKobo: { type: Number, default: null },
    category: { type: String, index: true },
    imageUrls: {
      type: [String],
      default: [],
      validate: {
        validator(arr) {
          return arr.every((u) => typeof u === "string" && u.startsWith("https://"));
        },
        message: "All imageUrls must be https links",
      },
    },
    supplier: {
      name: { type: String, default: "Other" },
      sku: { type: String, index: true },
      sourceUrl: String,
    },
    variants: [variantSchema],
    stock: { type: Number, default: 0 },
    badge: { type: String, enum: ["", "sale", "new"], default: "" },
    salePct: { type: Number, default: null },
    status: {
      type: String,
      enum: ["active", "draft", "paused"],
      default: "active",
      index: true,
    },
    imageBroken: { type: Boolean, default: false },
    syncedAt: Date,
  },
  { timestamps: true }
);

productSchema.index({ title: "text", description: "text" });
productSchema.index({ "supplier.sku": 1 });

module.exports = mongoose.model("Product", productSchema);
