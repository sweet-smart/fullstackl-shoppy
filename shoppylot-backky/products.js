const express = require("express");
const Product = require("../models/Product");

const router = express.Router();

// GET /api/products?cat=&q=&page=&limit=
router.get("/", async (req, res) => {
  try {
    const { cat, q, page = 1, limit = 20, status = "active" } = req.query;
    const filter = {};
    if (status) filter.status = status;
    if (cat) filter.category = cat;
    if (q) {
      filter.$or = [
        { title: new RegExp(q, "i") },
        { description: new RegExp(q, "i") },
        { "supplier.name": new RegExp(q, "i") },
      ];
    }
    const skip = (Math.max(1, Number(page)) - 1) * Number(limit);
    const [items, total] = await Promise.all([
      Product.find(filter).sort({ createdAt: -1 }).skip(skip).limit(Number(limit)).lean(),
      Product.countDocuments(filter),
    ]);
    res.json({
      items,
      total,
      page: Number(page),
      pages: Math.ceil(total / Number(limit)) || 1,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Failed to list products" });
  }
});

// GET /api/products/:id
router.get("/:id", async (req, res) => {
  try {
    const product = await Product.findById(req.params.id).lean();
    if (!product) return res.status(404).json({ error: "Product not found" });
    res.json(product);
  } catch (err) {
    res.status(400).json({ error: "Invalid product id" });
  }
});

module.exports = router;
