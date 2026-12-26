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
    footer: {
      enabled: { type: Boolean, default: true },
      sections: {
        type: [
          {
            id: { type: String },
            title: { type: String, default: "" },
            visible: { type: Boolean, default: true },
            order: { type: Number, default: 0 },
            links: [
              {
                label: { type: String, default: "" },
                href: { type: String, default: "" },
                visible: { type: Boolean, default: true },
                order: { type: Number, default: 0 },
                external: { type: Boolean, default: false },
              },
            ],
          },
        ],
        default: () => [
          {
            id: "customer_service",
            title: "Customer Service",
            visible: true,
            order: 0,
            links: [
              { label: "Contact Us", href: "/pages/contact.html", visible: true, order: 0 },
              { label: "Help Centre", href: "/pages/help.html", visible: true, order: 1 },
              { label: "FAQs", href: "/pages/help.html#faq", visible: true, order: 2 },
              { label: "Track My Order", href: "/pages/track-order.html", visible: true, order: 3 },
              { label: "Shipping Information", href: "/pages/help.html#shipping", visible: true, order: 4 },
              { label: "Returns and Refund Policy", href: "/pages/help.html#returns", visible: true, order: 5 },
              { label: "Privacy Policy", href: "/pages/help.html#privacy", visible: true, order: 6 },
              { label: "Terms and Conditions", href: "/pages/help.html#terms", visible: true, order: 7 },
            ],
          },
          {
            id: "about",
            title: "About ShopiLots",
            visible: true,
            order: 1,
            links: [
              { label: "About Us", href: "/pages/help.html#about", visible: true, order: 0 },
              { label: "Our Story", href: "/pages/help.html#story", visible: true, order: 1 },
              { label: "Affiliate Programme", href: "/affiliate", visible: true, order: 2 },
              { label: "Brand Ambassador Programme", href: "/affiliate/register", visible: true, order: 3 },
            ],
          },
          {
            id: "account",
            title: "Account",
            visible: true,
            order: 2,
            links: [
              { label: "Sign In", href: "/pages/login.html", visible: true, order: 0, auth: "guest" },
              { label: "Create Account", href: "/pages/register.html", visible: true, order: 1, auth: "guest" },
              { label: "My Account", href: "/pages/account.html", visible: true, order: 2, auth: "user" },
              { label: "My Orders", href: "/pages/account.html#orders", visible: true, order: 3, auth: "user" },
              { label: "Wishlist", href: "/pages/wishlist.html", visible: true, order: 4 },
            ],
          },
        ],
      },
      socials: {
        type: [
          {
            platform: String,
            label: String,
            url: String,
            visible: { type: Boolean, default: true },
            order: { type: Number, default: 0 },
          },
        ],
        default: () => [
          { platform: "instagram", label: "Instagram", url: "", visible: true, order: 0 },
          { platform: "tiktok", label: "TikTok", url: "", visible: true, order: 1 },
          { platform: "facebook", label: "Facebook", url: "", visible: true, order: 2 },
          { platform: "x", label: "X", url: "", visible: true, order: 3 },
          { platform: "pinterest", label: "Pinterest", url: "", visible: true, order: 4 },
        ],
      },
      contact: {
        supportEmail: { type: String, default: "support@shopilot.sale" },
        businessEmail: { type: String, default: "business@shopilot.sale" },
        prEmail: { type: String, default: "pr@shopilot.sale" },
        phone: { type: String, default: "" },
        address: { type: String, default: "" },
        hours: { type: String, default: "Mon–Sat 9:00–18:00 WAT" },
      },
      copyrightText: { type: String, default: "ShopiLots. All Rights Reserved." },
      showPaymentIcons: { type: Boolean, default: true },
      paymentMethods: {
        type: [String],
        default: () => ["paystack", "card", "bank"],
      },
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model("SiteContent", siteContentSchema);
