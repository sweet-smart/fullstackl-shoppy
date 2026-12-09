const express = require("express");
const Category = require("../models/Category");
const { protect, requireAdmin } = require("../middleware/auth");
const router = express.Router();

const DEFAULTS = [
  { name: "Women's Fashion", slug: "women", productCategory: "Women", displayOrder: 1 },
  { name: "Men's Fashion", slug: "men", productCategory: "Men", displayOrder: 2 },
  { name: "Children", slug: "kids", productCategory: "Kids", displayOrder: 3 },
  { name: "Shoes", slug: "shoes", productCategory: "Shoes", displayOrder: 4 },
  { name: "Bags & Luggage", slug: "bags", productCategory: "Bags", displayOrder: 5 },
  { name: "Beauty", slug: "beauty", productCategory: "Beauty", displayOrder: 6 },
  { name: "Electronics", slug: "electronics", productCategory: "Tech", displayOrder: 7 },
  { name: "Home & Living", slug: "home", productCategory: "Home", displayOrder: 8 },
  { name: "Sports", slug: "sports", productCategory: "Sports", displayOrder: 9 },
  { name: "Dresses", slug: "dresses", productCategory: "Dresses", displayOrder: 10 },
  { name: "Sneakers", slug: "sneakers", productCategory: "Sneakers", displayOrder: 11 },
  { name: "Yoga Sets", slug: "yoga-sets", productCategory: "Yoga Sets", displayOrder: 12 },
  { name: "Makeup", slug: "makeup", productCategory: "Makeup", displayOrder: 13 },
  { name: "Luggage", slug: "luggage", productCategory: "Luggage", displayOrder: 14 },
];

async function ensureDefaults() {
  const count = await Category.countDocuments();
  if (count > 0) return;
  for (const d of DEFAULTS) {
    await Category.updateOne(
      { slug: d.slug },
      {
        $setOnInsert: {
          ...d,
          imageUrl: `/assets/categories/${d.slug === "electronics" ? "tech" : d.slug === "yoga-sets" ? "sports" : d.slug === "dresses" ? "women" : d.slug === "sneakers" ? "shoes" : d.slug === "makeup" ? "beauty" : d.slug === "luggage" ? "bags" : d.slug}.jpg`,
          active: true,
        },
      },
      { upsert: true }
    );
  }
}

router.get("/public", async (_req, res) => {
  try {
    await ensureDefaults();
    const items = await Category.find({ active: true }).sort({ displayOrder: 1, name: 1 }).lean();
    res.json({ categories: items });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

router.use(protect, requireAdmin);

router.get("/", async (_req, res) => {
  await ensureDefaults();
  const items = await Category.find().sort({ displayOrder: 1, name: 1 }).lean();
  res.json({ categories: items });
});

router.post("/", async (req, res) => {
  const body = req.body || {};
  const name = String(body.name || "").trim();
  const slug = String(body.slug || name).trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  if (!name || !slug) return res.status(400).json({ error: "Name required" });
  const cat = await Category.create({
    name,
    slug,
    description: String(body.description || "").slice(0, 500),
    imageUrl: String(body.imageUrl || ""),
    productCategory: String(body.productCategory || name).slice(0, 100),
    displayOrder: Number(body.displayOrder) || 0,
    active: body.active !== false,
  });
  res.status(201).json({ category: cat });
});

router.patch("/:id", async (req, res) => {
  const cat = await Category.findById(req.params.id);
  if (!cat) return res.status(404).json({ error: "Not found" });
  const body = req.body || {};
  ["name", "description", "imageUrl", "productCategory"].forEach((k) => {
    if (body[k] != null) cat[k] = String(body[k]);
  });
  if (body.displayOrder != null) cat.displayOrder = Number(body.displayOrder) || 0;
  if (body.active != null) cat.active = !!body.active;
  if (body.slug) cat.slug = String(body.slug).toLowerCase().replace(/[^a-z0-9]+/g, "-");
  await cat.save();
  res.json({ category: cat });
});

router.delete("/:id", async (req, res) => {
  await Category.findByIdAndDelete(req.params.id);
  res.json({ ok: true });
});

module.exports = router;
