const mongoose = require("mongoose");

const hotspotSchema = new mongoose.Schema(
  {
    productId: { type: mongoose.Schema.Types.ObjectId, ref: "Product", required: true },
    // Percent-based position for responsive placement
    xPct: { type: Number, min: 0, max: 100, default: 50 },
    yPct: { type: Number, min: 0, max: 100, default: 50 },
    label: { type: String, default: "" },
  },
  { _id: true }
);

const slideSchema = new mongoose.Schema(
  {
    imageUrl: { type: String, required: true },
    headline: { type: String, default: "" },
    subtitle: { type: String, default: "" },
    ctaText: { type: String, default: "" },
    ctaUrl: { type: String, default: "" },
    hotspots: { type: [hotspotSchema], default: [] },
    sortOrder: { type: Number, default: 0 },
  },
  { _id: true }
);

const campaignSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    hashtag: {
      type: String,
      required: true,
      trim: true,
      // store without forcing #; normalize in API
    },
    description: { type: String, default: "" },
    slug: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      unique: true,
      index: true,
    },
    status: {
      type: String,
      enum: ["draft", "published", "archived"],
      default: "draft",
      index: true,
    },
    displayOrder: { type: Number, default: 0, index: true },
    slides: { type: [slideSchema], default: [] },
    productIds: [{ type: mongoose.Schema.Types.ObjectId, ref: "Product" }],
    startsAt: { type: Date, default: null },
    endsAt: { type: Date, default: null },
  },
  { timestamps: true }
);

campaignSchema.index({ hashtag: 1 }, { unique: true });

module.exports = mongoose.model("Campaign", campaignSchema);
