const express = require("express");
const Coupon = require("../models/Coupon");
const Order = require("../models/Order");
const { protect, requireAdmin } = require("../middleware/auth");
const router = express.Router();
router.use(protect, requireAdmin);
const wrap = (fn) => (req, res) => fn(req, res).catch((e) =>
  res.status(400).json({ error: e.code === 11000 ? "That coupon code already exists." : e.message }));
const pick = (b) => Object.fromEntries(["name", "code", "type", "value", "minKobo", "maxDiscountKobo", "usageLimit",
  "perCustomer", "categories", "productIds", "startsAt", "expiresAt", "active"].filter((k) => k in b).map((k) => [k, b[k]]));
function check(c) {
  if (c.type === "percent" && !(c.value > 0 && c.value <= 100)) throw new Error("Percentage must be 1 to 100.");
  if (c.type === "fixed" && !(c.value > 0)) throw new Error("Enter a discount amount.");
  if (c.startsAt && c.expiresAt && c.expiresAt <= c.startsAt) throw new Error("Expiry must be after the start.");
}
router.get("/", wrap(async (_req, res) => {
  const used = await Order.aggregate([{ $match: { paymentStatus: "paid", couponCode: { $gt: "" } } },
    { $group: { _id: "$couponCode", uses: { $sum: 1 }, discountKobo: { $sum: "$discountKobo" } } }]);
  const map = Object.fromEntries(used.map((u) => [u._id, u]));
  const items = await Coupon.find().sort({ createdAt: -1 }).lean();
  res.json({ coupons: items.map((c) => ({ ...c, uses: map[c.code]?.uses || 0, discountKobo: map[c.code]?.discountKobo || 0 })) });
}));
router.post("/", wrap(async (req, res) => {
  const c = new Coupon(pick(req.body)); check(c); await c.save();
  res.status(201).json({ coupon: c });
}));
router.patch("/:id", wrap(async (req, res) => {
  const c = await Coupon.findById(req.params.id);
  if (!c) return res.status(404).json({ error: "Coupon not found" });
  c.set(pick(req.body)); check(c); await c.save();
  res.json({ coupon: c });
}));
router.delete("/:id", wrap(async (req, res) => {
  const c = await Coupon.findById(req.params.id);
  if (!c) return res.status(404).json({ error: "Coupon not found" });
  if (await Order.exists({ couponCode: c.code })) throw new Error("Used on orders: disable it instead.");
  await c.deleteOne(); res.json({ ok: true });
}));
module.exports = router;
