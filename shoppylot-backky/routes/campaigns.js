const express = require("express");
const mongoose = require("mongoose");
const Campaign = require("../models/Campaign");
const Product = require("../models/Product");
const SiteContent = require("../models/SiteContent");
const { protect, requireAdmin } = require("../middleware/auth");

const router = express.Router();

function slugify(input) {
  return String(input || "")
    .toLowerCase()
    .trim()
    .replace(/^#+/, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

function normalizeHashtag(input) {
  const raw = String(input || "").trim();
  if (!raw) return "";
  const body = raw.replace(/^#+/, "").replace(/\s+/g, "");
  return body ? "#" + body : "";
}

function publicCampaign(doc) {
  if (!doc) return null;
  const o = doc.toObject ? doc.toObject() : doc;
  return {
    _id: o._id,
    name: o.name,
    hashtag: o.hashtag,
    description: o.description,
    slug: o.slug,
    status: o.status,
    displayOrder: o.displayOrder,
    slides: o.slides || [],
    productIds: o.productIds || [],
    productCount: Array.isArray(o.productIds) ? o.productIds.length : 0,
    slideCount: Array.isArray(o.slides) ? o.slides.length : 0,
    startsAt: o.startsAt,
    endsAt: o.endsAt,
    createdAt: o.createdAt,
    updatedAt: o.updatedAt,
  };
}

// ---------- Public storefront ----------
router.get("/public", async (_req, res) => {
  try {
    const now = new Date();
    const items = await Campaign.find({
      status: "published",
      $and: [
        { $or: [{ startsAt: null }, { startsAt: { $lte: now } }] },
        { $or: [{ endsAt: null }, { endsAt: { $gte: now } }] },
      ],
    })
      .sort({ displayOrder: 1, createdAt: -1 })
      .lean();
    res.json({ campaigns: items.map(publicCampaign) });
  } catch (err) {
    res.status(500).json({ error: err.message || "Failed to load campaigns" });
  }
});

router.get("/public/:slug", async (req, res) => {
  try {
    const campaign = await Campaign.findOne({
      slug: String(req.params.slug || "").toLowerCase(),
      status: "published",
    }).lean();
    if (!campaign) return res.status(404).json({ error: "Campaign not found" });
    const products = await Product.find({
      _id: { $in: campaign.productIds || [] },
      status: "active",
    }).lean();
    res.json({
      campaign: publicCampaign(campaign),
      products,
    });
  } catch (err) {
    res.status(500).json({ error: err.message || "Failed to load campaign" });
  }
});

router.get("/public-site/homepage", async (_req, res) => {
  try {
    let doc = await SiteContent.findOne({ key: "homepage" }).lean();
    if (!doc) {
      doc = (await SiteContent.create({ key: "homepage" })).toObject();
    }
    res.json({ content: doc });
  } catch (err) {
    res.status(500).json({ error: err.message || "Failed to load homepage content" });
  }
});

// ---------- Admin ----------
router.use(protect, requireAdmin);

router.get("/", async (req, res) => {
  try {
    const status = req.query.status;
    const filter = {};
    if (status && status !== "all") filter.status = status;
    const items = await Campaign.find(filter).sort({ displayOrder: 1, createdAt: -1 }).lean();
    let productsInCampaigns = 0;
    try {
      const agg = await Campaign.aggregate([
        { $project: { n: { $size: { $ifNull: ["$productIds", []] } } } },
        { $group: { _id: null, total: { $sum: "$n" } } },
      ]);
      productsInCampaigns = (agg[0] && agg[0].total) || 0;
    } catch (_) {
      productsInCampaigns = items.reduce((n, c) => n + (Array.isArray(c.productIds) ? c.productIds.length : 0), 0);
    }
    res.json({
      items: items.map(publicCampaign),
      campaigns: items.map(publicCampaign), // alias for older frontends
      stats: {
        total: await Campaign.countDocuments(),
        published: await Campaign.countDocuments({ status: "published" }),
        draft: await Campaign.countDocuments({ status: "draft" }),
        productsInCampaigns,
      },
    });
  } catch (err) {
    console.error("[campaigns] list error:", err);
    res.status(500).json({ error: err.message || "Failed to list campaigns", items: [], campaigns: [], stats: { total: 0, published: 0, draft: 0, productsInCampaigns: 0 } });
  }
});

router.get("/:id", async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ error: "Invalid campaign id" });
    }
    const campaign = await Campaign.findById(req.params.id);
    if (!campaign) return res.status(404).json({ error: "Not found" });
    const products = await Product.find({ _id: { $in: campaign.productIds || [] } })
      .select("title imageUrls priceKobo category status classification")
      .lean();
    res.json({ campaign: publicCampaign(campaign), products });
  } catch (err) {
    res.status(500).json({ error: err.message || "Failed to load campaign" });
  }
});

router.post("/", async (req, res) => {
  try {
    const body = req.body || {};
    const name = String(body.name || "").trim();
    const hashtag = normalizeHashtag(body.hashtag || body.name);
    const slug = slugify(body.slug || hashtag || name);
    if (!name) return res.status(400).json({ error: "Campaign name is required" });
    if (!hashtag) return res.status(400).json({ error: "Hashtag is required" });
    if (!slug) return res.status(400).json({ error: "Valid slug is required" });

    const campaign = await Campaign.create({
      name,
      hashtag,
      description: String(body.description || "").slice(0, 2000),
      slug,
      status: ["draft", "published", "archived"].includes(body.status) ? body.status : "draft",
      displayOrder: Number(body.displayOrder) || 0,
      slides: Array.isArray(body.slides) ? body.slides : [],
      productIds: Array.isArray(body.productIds) ? body.productIds : [],
      startsAt: body.startsAt || null,
      endsAt: body.endsAt || null,
    });
    res.status(201).json({ campaign: publicCampaign(campaign) });
  } catch (err) {
    if (err.code === 11000) {
      return res.status(409).json({ error: "A campaign with this hashtag or URL already exists." });
    }
    res.status(400).json({ error: err.message || "Could not create campaign" });
  }
});

router.patch("/:id", async (req, res) => {
  try {
    const campaign = await Campaign.findById(req.params.id);
    if (!campaign) return res.status(404).json({ error: "Not found" });
    const body = req.body || {};
    if (body.name != null) campaign.name = String(body.name).trim();
    if (body.hashtag != null) campaign.hashtag = normalizeHashtag(body.hashtag);
    if (body.description != null) campaign.description = String(body.description).slice(0, 2000);
    if (body.slug != null) campaign.slug = slugify(body.slug);
    if (body.status != null && ["draft", "published", "archived"].includes(body.status)) {
      campaign.status = body.status;
    }
    if (body.displayOrder != null) campaign.displayOrder = Number(body.displayOrder) || 0;
    if (Array.isArray(body.slides)) campaign.slides = body.slides;
    if (Array.isArray(body.productIds)) campaign.productIds = body.productIds;
    if (body.startsAt !== undefined) campaign.startsAt = body.startsAt || null;
    if (body.endsAt !== undefined) campaign.endsAt = body.endsAt || null;
    await campaign.save();
    res.json({ campaign: publicCampaign(campaign) });
  } catch (err) {
    if (err.code === 11000) {
      return res.status(409).json({ error: "A campaign with this hashtag or URL already exists." });
    }
    res.status(400).json({ error: err.message || "Could not update campaign" });
  }
});

router.post("/:id/duplicate", async (req, res) => {
  try {
    const source = await Campaign.findById(req.params.id).lean();
    if (!source) return res.status(404).json({ error: "Not found" });
    const baseSlug = slugify(source.slug + "-copy");
    let slug = baseSlug;
    let n = 1;
    while (await Campaign.findOne({ slug })) {
      slug = baseSlug + "-" + n++;
    }
    const hashtag = normalizeHashtag(source.hashtag + "Copy" + n);
    const copy = await Campaign.create({
      name: source.name + " (Copy)",
      hashtag,
      description: source.description,
      slug,
      status: "draft",
      displayOrder: source.displayOrder,
      slides: source.slides || [],
      productIds: source.productIds || [],
    });
    res.status(201).json({ campaign: publicCampaign(copy) });
  } catch (err) {
    res.status(400).json({ error: err.message || "Duplicate failed" });
  }
});

router.delete("/:id", async (req, res) => {
  try {
    const deleted = await Campaign.findByIdAndDelete(req.params.id);
    if (!deleted) return res.status(404).json({ error: "Not found" });
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ error: err.message || "Delete failed" });
  }
});

// Homepage banner settings
router.get("/site/homepage", async (_req, res) => {
  let doc = await SiteContent.findOne({ key: "homepage" });
  if (!doc) doc = await SiteContent.create({ key: "homepage" });
  res.json({ content: doc });
});

router.put("/site/homepage", async (req, res) => {
  try {
    const body = req.body || {};
    let doc = await SiteContent.findOne({ key: "homepage" });
    if (!doc) doc = new SiteContent({ key: "homepage" });
    if (body.hero && typeof body.hero === "object") {
      doc.hero = { ...doc.hero?.toObject?.() || doc.hero || {}, ...body.hero };
    }
    if (Array.isArray(body.trustMessages)) {
      doc.trustMessages = body.trustMessages;
    }
    await doc.save();
    res.json({ content: doc });
  } catch (err) {
    res.status(400).json({ error: err.message || "Could not save homepage content" });
  }
});

// Bulk classification
router.post("/classify/bulk", async (req, res) => {
  try {
    const { productIds, classification, mode } = req.body || {};
    if (!Array.isArray(productIds) || !productIds.length) {
      return res.status(400).json({ error: "Select at least one product" });
    }
    if (!classification || typeof classification !== "object") {
      return res.status(400).json({ error: "Classification payload required" });
    }
    const keys = ["colours", "sizes", "patterns", "materials", "aesthetics", "seasons", "custom"];
    const ops = {};
    for (const key of keys) {
      const vals = Array.isArray(classification[key])
        ? classification[key].map((v) => String(v).trim()).filter(Boolean)
        : [];
      if (!vals.length) continue;
      if (mode === "replace") {
        ops[`classification.${key}`] = vals;
      } else {
        // merge unique
        ops.$addToSet = ops.$addToSet || {};
        ops.$addToSet[`classification.${key}`] = { $each: vals };
      }
    }
    if (mode === "replace") {
      const result = await Product.updateMany(
        { _id: { $in: productIds } },
        { $set: ops }
      );
      return res.json({ matched: result.matchedCount, modified: result.modifiedCount });
    }
    if (!ops.$addToSet) {
      return res.status(400).json({ error: "No classification values provided" });
    }
    const result = await Product.updateMany({ _id: { $in: productIds } }, ops);
    res.json({ matched: result.matchedCount, modified: result.modifiedCount });
  } catch (err) {
    res.status(400).json({ error: err.message || "Classification failed" });
  }
});

// Product search for campaign picker (uses classification filters)
router.get("/products/search", async (req, res) => {
  try {
    const q = String(req.query.q || "").trim();
    const filter = {
      // Include manual uploads + supplier imports (any supplier or none)
      status: { $in: ["active", "draft", "paused"] },
    };
    if (q) {
      const re = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
      filter.$or = [{ title: re }, { description: re }, { tags: re }];
    }
    if (req.query.category) filter.category = String(req.query.category);
    const classMap = {
      colour: "classification.colours",
      color: "classification.colours",
      size: "classification.sizes",
      pattern: "classification.patterns",
      material: "classification.materials",
      aesthetic: "classification.aesthetics",
      season: "classification.seasons",
    };
    for (const [param, path] of Object.entries(classMap)) {
      if (req.query[param]) filter[path] = String(req.query[param]);
    }
    const items = await Product.find(filter)
      .select("title imageUrls priceKobo category status classification supplier.name")
      .sort({ updatedAt: -1 })
      .limit(Math.min(200, Number(req.query.limit) || 100))
      .lean();
    res.json({ items });
  } catch (err) {
    res.status(500).json({ error: err.message || "Search failed" });
  }
});

module.exports = router;
