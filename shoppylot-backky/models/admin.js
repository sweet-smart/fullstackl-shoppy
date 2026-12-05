const express = require("express");
const Product = require("../models/Product");
const Order = require("../models/Order");
const User = require("../models/User");
const Supplier = require("../models/Supplier");
const { protect, requireAdmin } = require("../middleware/auth");
const { importFromUrl } = require("../services/supplierConnector");

const router = express.Router();
router.use(protect, requireAdmin);

// GET /api/admin/dashboard
router.get("/dashboard", async (req, res) => {
  const [orders, revenue, customers, products] = await Promise.all([
    Order.countDocuments(),
    Order.aggregate([
      { $match: { status: { $in: ["paid", "processing", "shipped", "delivered"] } } },
      { $group: { _id: null, total: { $sum: "$totalKobo" } } },
    ]),
    User.countDocuments({ role: "customer" }),
    Product.countDocuments({ status: "active" }),
  ]);
  const recent = await Order.find().sort({ createdAt: -1 }).limit(5).lean();
  res.json({
    stats: {
      orders,
      revenueKobo: revenue[0]?.total || 0,
      customers,
      products,
    },
    recentOrders: recent,
  });
});

// Products CRUD
router.get("/products", async (req, res) => {
  const items = await Product.find().sort({ createdAt: -1 }).limit(200).lean();
  res.json({ items });
});

router.post("/products", async (req, res) => {
  try {
    const p = await Product.create(req.body);
    res.status(201).json({ product: p });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.patch("/products/:id", async (req, res) => {
  const p = await Product.findByIdAndUpdate(req.params.id, req.body, {
    new: true,
    runValidators: true,
  });
  if (!p) return res.status(404).json({ error: "Not found" });
  res.json({ product: p });
});

router.delete("/products/:id", async (req, res) => {
  await Product.findByIdAndDelete(req.params.id);
  res.json({ ok: true });
});

// Import from supplier URL (AliExpress / Alibaba / CJ)
router.post("/import", async (req, res) => {
  try {
    const { url, priceKobo, category, status } = req.body;
    if (!url) return res.status(400).json({ error: "url required" });
    const data = await importFromUrl(url);
    const product = await Product.create({
      title: data.title,
      description: data.description || "",
      priceKobo: priceKobo || data.priceKobo || 100000,
      category: category || "Other",
      imageUrls: data.imageUrls,
      supplier: data.supplier,
      stock: 50,
      status: status || "draft",
      syncedAt: new Date(),
    });
    res.status(201).json({ product, importMeta: { stub: !!data.stub } });
  } catch (err) {
    console.error(err);
    res.status(400).json({ error: err.message || "Import failed" });
  }
});

// Orders
router.get("/orders", async (req, res) => {
  const filter = {};
  if (req.query.status) filter.status = req.query.status;
  const orders = await Order.find(filter).sort({ createdAt: -1 }).limit(100).lean();
  res.json({ orders });
});

// Customers
router.get("/customers", async (req, res) => {
  const customers = await User.find({ role: "customer" })
    .select("-passwordHash")
    .sort({ createdAt: -1 })
    .limit(200)
    .lean();
  res.json({ customers });
});

// Suppliers
router.get("/suppliers", async (req, res) => {
  let list = await Supplier.find().lean();
  if (!list.length) {
    list = [
      { name: "AliExpress", type: "aliexpress", isActive: true },
      { name: "Alibaba", type: "alibaba", isActive: true },
      { name: "CJ Dropshipping", type: "cj", isActive: true },
    ];
  }
  res.json({ suppliers: list });
});

module.exports = router;
