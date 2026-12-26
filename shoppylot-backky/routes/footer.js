const express = require("express");
const SiteContent = require("../models/SiteContent");
const { protect, requireAdmin } = require("../middleware/auth");

const router = express.Router();

const DEFAULT_KEY = "homepage";

function sanitizeUrl(u) {
  const s = String(u || "").trim();
  if (!s) return "";
  if (s.startsWith("/") || s.startsWith("#") || s.startsWith("mailto:") || s.startsWith("tel:")) return s;
  try {
    const url = new URL(s);
    if (url.protocol === "http:" || url.protocol === "https:") return url.toString();
  } catch (_) {}
  return "";
}

function sanitizeEmail(e) {
  const s = String(e || "").trim().toLowerCase();
  if (!s) return "";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) return "";
  return s;
}

/** Public: latest footer settings for storefront */
router.get("/", async (_req, res) => {
  try {
    let doc = await SiteContent.findOne({ key: DEFAULT_KEY }).lean();
    if (!doc) {
      doc = (await SiteContent.create({ key: DEFAULT_KEY })).toObject();
    }
    const footer = doc.footer || {};
    // Filter invisible sections/links and empty social URLs for storefront
    const sections = (footer.sections || [])
      .filter((s) => s.visible !== false)
      .sort((a, b) => (a.order || 0) - (b.order || 0))
      .map((s) => ({
        id: s.id,
        title: s.title,
        links: (s.links || [])
          .filter((l) => l.visible !== false && String(l.label || "").trim() && String(l.href || "").trim())
          .sort((a, b) => (a.order || 0) - (b.order || 0))
          .map((l) => ({
            label: l.label,
            href: l.href,
            external: !!l.external,
            auth: l.auth || null,
          })),
      }));
    const socials = (footer.socials || [])
      .filter((s) => s.visible !== false && sanitizeUrl(s.url))
      .sort((a, b) => (a.order || 0) - (b.order || 0))
      .map((s) => ({
        platform: s.platform,
        label: s.label || s.platform,
        url: sanitizeUrl(s.url),
      }));
    res.json({
      footer: {
        enabled: footer.enabled !== false,
        sections,
        socials,
        contact: {
          supportEmail: footer.contact?.supportEmail || "",
          businessEmail: footer.contact?.businessEmail || "",
          prEmail: footer.contact?.prEmail || "",
          phone: footer.contact?.phone || "",
          address: footer.contact?.address || "",
          hours: footer.contact?.hours || "",
        },
        copyrightText: footer.copyrightText || "ShopiLots. All Rights Reserved.",
        showPaymentIcons: footer.showPaymentIcons !== false,
        paymentMethods: footer.paymentMethods || ["paystack"],
        year: new Date().getFullYear(),
      },
    });
  } catch (err) {
    console.error("footer GET:", err);
    res.status(500).json({ error: "Could not load footer settings" });
  }
});

/** Admin: full footer document for editing */
router.get("/admin", protect, requireAdmin, async (_req, res) => {
  try {
    let doc = await SiteContent.findOne({ key: DEFAULT_KEY });
    if (!doc) doc = await SiteContent.create({ key: DEFAULT_KEY });
    res.json({ footer: doc.footer || {} });
  } catch (err) {
    res.status(500).json({ error: err.message || "Failed" });
  }
});

/** Admin: save footer settings */
router.put("/admin", protect, requireAdmin, async (req, res) => {
  try {
    const body = req.body || {};
    const footer = body.footer || body;

    // Light validation
    if (footer.contact) {
      if (footer.contact.supportEmail) footer.contact.supportEmail = sanitizeEmail(footer.contact.supportEmail);
      if (footer.contact.businessEmail) footer.contact.businessEmail = sanitizeEmail(footer.contact.businessEmail);
      if (footer.contact.prEmail) footer.contact.prEmail = sanitizeEmail(footer.contact.prEmail);
    }
    if (Array.isArray(footer.socials)) {
      footer.socials = footer.socials.map((s) => ({
        ...s,
        url: s.url ? sanitizeUrl(s.url) : "",
      }));
    }

    let doc = await SiteContent.findOne({ key: DEFAULT_KEY });
    if (!doc) doc = new SiteContent({ key: DEFAULT_KEY });
    doc.footer = footer;
    doc.markModified("footer");
    await doc.save();
    res.json({ ok: true, footer: doc.footer });
  } catch (err) {
    console.error("footer PUT:", err);
    res.status(500).json({ error: err.message || "Save failed" });
  }
});

module.exports = router;
