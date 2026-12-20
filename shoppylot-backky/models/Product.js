const mongoose = require("mongoose");
const { randomBytes } = require("node:crypto");

const variantSchema = new mongoose.Schema(
  {
    shopilotsVariantId: {
      type: String,
      default: () => `SHV-${randomBytes(6).toString("hex").toUpperCase()}`,
    },
    shopilotsSku: {
      type: String,
      default: () => `SKU-${randomBytes(6).toString("hex").toUpperCase()}`,
    },
    supplierVariantId: { type: String, default: "" },
    vid: String,
    variantSku: String,
    variantName: String,
    variantKey: String,
    attributes: { type: Map, of: String, default: () => new Map() },
    color: String,
    size: String,
    originCountryCode: String,
    supplierCost: { type: Number, min: 0, default: null },
    supplierCurrency: { type: String, default: "" },
    priceKobo: { type: Number, min: 0, default: null },
    imageUrl: String,
    // ShopiLots-managed sellable stock (admin-controlled)
    stock: { type: Number, default: 0 },
    // Supplier-reported stock (reference only; never overwritten by admin stock)
    supplierStock: { type: Number, default: null },
    inventoryKnown: { type: Boolean, default: false },
    isAvailable: { type: Boolean, default: true },
  },
  { _id: false }
);

const productSchema = new mongoose.Schema(
  {
    shopilotsId: {
      type: String,
      default: () => `SHP-${randomBytes(6).toString("hex").toUpperCase()}`,
    },
    title: { type: String, required: true, trim: true },
    description: { type: String, default: "" },
    brand: { type: String, default: "" },
    priceKobo: { type: Number, required: true, min: 0 },
    oldPriceKobo: { type: Number, default: null },
    /** Admin-managed display of units sold (not invented at runtime). */
    unitsSold: { type: Number, min: 0, default: 0 },
    bulkPricing: {
      enabled: { type: Boolean, default: false },
      tiers: [
        {
          minQty: { type: Number, min: 2, required: true },
          priceKobo: { type: Number, min: 1, required: true },
        },
      ],
    },

    category: { type: String, index: true },
    subcategory: { type: String, default: "" },
    productType: { type: String, default: "" },
    tags: { type: [String], default: [] },
    imageUrls: {
      type: [String],
      default: [],
      validate: {
        validator(arr) {
          return arr.every(
            (u) =>
              typeof u === "string" &&
              (/^https:\/\//.test(u) || u.startsWith("/uploads/"))
          );
        },
        message: "All imageUrls must be https links",
      },
    },
    /** Map colour name -> image URL or array of URLs for storefront thumbnails */
    colourImages: {
      type: Map,
      of: mongoose.Schema.Types.Mixed,
      default: () => new Map(),
    },
    supplier: {
      name: { type: String, default: "Other" },
      sku: { type: String, index: true },
      productId: { type: String, trim: true },
      productSku: String,
      variantId: String,
      originCountryCode: { type: String, default: "CN" },
      sourceUrl: String,
      storeName: { type: String, default: "" },
      currency: { type: String, default: "" },
      destinationCountry: { type: String, default: "" },
      jtlgoStatus: { type: String, default: "" },
      jtlgoPriceLockedUntil: { type: Date, default: null },
      jtlgoStatus: { type: String, default: "" },
      jtlgoPriceLockedUntil: { type: Date, default: null },
      cost: { type: Number, min: 0, default: null },
      importedAt: { type: Date, default: null },
    },
    variants: [variantSchema],
    stock: { type: Number, default: 0 },
    inventoryKnown: { type: Boolean, default: false },
    weight: {
      value: { type: Number, min: 0, default: null },
      unit: { type: String, default: "" },
    },
    dimensions: {
      length: { type: Number, min: 0, default: null },
      width: { type: Number, min: 0, default: null },
      height: { type: Number, min: 0, default: null },
      unit: { type: String, default: "" },
    },
    shipping: {
      // free | manual | supplier
      mode: {
        type: String,
        enum: ["free", "manual", "supplier"],
        default: "manual",
      },
      warehouse: { type: String, default: "" },
      method: { type: String, default: "" },
      destination: { type: String, default: "" },
      estimatedDelivery: { type: String, default: "" },
      // Stored in kobo (same unit as priceKobo). 0 when mode is free.
      feeKobo: { type: Number, min: 0, default: 0 },
    },
    importStatus: { type: String, default: "imported" },
    importedAt: { type: Date, default: Date.now },
    badge: { type: String, enum: ["", "sale", "new"], default: "" },
    salePct: { type: Number, default: null },
    // Optional size chart: { headers: string[], rows: object[] }
    sizeGuide: {
      headers: { type: [String], default: [] },
      rows: { type: [mongoose.Schema.Types.Mixed], default: [] },
    },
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
productSchema.index(
  { shopilotsId: 1 },
  { unique: true, partialFilterExpression: { shopilotsId: { $type: "string" } } }
);
productSchema.index(
  { "supplier.name": 1, "supplier.productId": 1 },
  {
    unique: true,
    partialFilterExpression: { "supplier.productId": { $type: "string" } },
  }
);

productSchema.pre("validate", function () {
  if (!this.shopilotsId) {
    this.shopilotsId = `SHP-${randomBytes(6).toString("hex").toUpperCase()}`;
  }
  for (const variant of this.variants || []) {
    if (!variant.shopilotsVariantId) {
      variant.shopilotsVariantId = `SHV-${randomBytes(6).toString("hex").toUpperCase()}`;
    }
    if (!variant.shopilotsSku) {
      variant.shopilotsSku = `SKU-${randomBytes(6).toString("hex").toUpperCase()}`;
    }
  }
});

module.exports = mongoose.model("Product", productSchema);
