const mongoose = require("mongoose");

/** Singleton-style homepage / marketing content editable from admin. */
const siteContentSchema = new mongoose.Schema(
  {
    key: { type: String, default: "homepage", unique: true, index: true },
    hero: {
      imageUrl: { type: String, default: "" },
      headline: { type: String, default: "Your One-Stop Shop for Everything You Need!" },
      subtitle: { type: String, default: "Fast shipping | Secure payment | 24/7 support" },
      ctaText: { type: String, default: "Shop Now" },
      ctaUrl: { type: String, default: "/pages/shop.html" },
      showHeadline: { type: Boolean, default: true },
      showSubtitle: { type: Boolean, default: true },
      showCta: { type: Boolean, default: true },
      textAlign: { type: String, enum: ["left", "center", "right"], default: "left" },
    },
    trustMessages: {
      type: [
        {
          icon: { type: String, default: "bi-truck" },
          text: { type: String, default: "" },
          visible: { type: Boolean, default: true },
        },
      ],
      default: () => [
        { icon: "bi-truck", text: "Fast shipping", visible: true },
        { icon: "bi-shield-check", text: "Secure payment", visible: true },
        { icon: "bi-headset", text: "24/7 support", visible: true },
        { icon: "bi-arrow-repeat", text: "Easy returns", visible: true },
      ],
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model("SiteContent", siteContentSchema);
