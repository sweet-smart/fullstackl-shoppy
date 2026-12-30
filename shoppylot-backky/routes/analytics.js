const express = require("express");
const rateLimit = require("express-rate-limit");
const { Session, Event } = require("../models/Analytics");
const Order = require("../models/Order");
const { protect, requireAdmin, optionalAuth } = require("../middleware/auth");
const { source, summarize } = require("../services/analytics");
const router = express.Router();
const TYPES = ["ping", "page_view", "product_view", "category_view", "search", "add_to_cart", "remove_from_cart", "checkout_start"];
const ID = /^[a-f0-9-]{36}$/i;
const txt = (v, n = 200) => String(v || "").slice(0, n);
const wrap = (fn) => (req, res) => fn(req, res).catch((e) => { console.error("analytics", e.message); res.status(500).json({ error: "Analytics request failed" }); });

router.post("/event", rateLimit({ windowMs: 60000, max: 240 }), optionalAuth, wrap(async (req, res) => {
  const b = req.body || {};
  if (!ID.test(b.visitorId) || !ID.test(b.sessionId) || !TYPES.includes(b.type)) return res.status(400).json({ error: "Invalid event" });
  if (req.user?.role === "admin") return res.json({ ok: true });
  const utm = {};
  ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"].forEach((k) => { if (b.utm?.[k]) utm[k] = txt(b.utm[k], 100); });
  const set = { lastAt: new Date(), path: txt(b.path) };
  if (req.user?._id) set.userId = String(req.user._id);
  await Session.updateOne({ _id: b.sessionId }, { $set: set,
    $setOnInsert: { visitorId: b.visitorId, startedAt: new Date(), utm, source: source(utm, b.referrer, req.hostname.replace(/^www\./, "")) } }, { upsert: true });
  if (b.type !== "ping") await Event.create({ visitorId: b.visitorId, sessionId: b.sessionId, type: b.type, path: set.path, productId: txt(b.productId, 60), label: txt(b.label, 120) });
  res.json({ ok: true });
}));

router.use(protect, requireAdmin);
router.get("/report", wrap(async (req, res) => {
  const to = new Date(req.query.to || Date.now());
  const from = new Date(req.query.from || to - 864e5);
  const range = { $gte: from, $lte: to };
  const sessions = await Session.find({ lastAt: { $gte: from }, startedAt: { $lte: to } }).sort({ lastAt: -1 }).limit(20000).lean();
  const events = await Event.find({ at: range }).sort({ at: 1 }).limit(100000).lean();
  const ids = [...new Set(sessions.map((s) => s.visitorId))];
  const returning = new Set(await Session.distinct("visitorId", { visitorId: { $in: ids }, startedAt: { $lt: from } }));
  const orders = await Order.find({ paymentStatus: "paid", createdAt: range }).select("visitorId items").lean();
  const history = await Session.aggregate([{ $match: { visitorId: { $in: ids } } },
    { $group: { _id: "$visitorId", first: { $min: "$startedAt" }, visits: { $sum: 1 } } }]);
  const hist = Object.fromEntries(history.map((h) => [h._id, h]));
  const activeSince = Date.now() - 1000 * (Number(process.env.ANALYTICS_ACTIVE_SECONDS) || 90);
  const rows = {};
  sessions.forEach((s) => {
    rows[s.visitorId] = rows[s.visitorId] || { id: s.visitorId, active: s.lastAt >= activeSince, first: hist[s.visitorId]?.first,
      last: s.lastAt, visits: hist[s.visitorId]?.visits, source: s.source, page: s.path, registered: !!s.userId, products: [], cart: false, checkout: false };
  });
  events.forEach((e) => {
    const r = rows[e.visitorId];
    if (!r) return;
    if (e.type === "product_view" && !r.products.includes(e.label || e.productId)) r.products.push(e.label || e.productId);
    if (e.type === "add_to_cart") r.cart = true;
    if (e.type === "checkout_start") r.checkout = true;
  });
  const list = Object.values(rows);
  const live = list.filter((r) => r.active);
  res.json({ ...summarize(sessions, events, returning, orders),
    live: { active: live.length, onProducts: live.filter((r) => /product\.html/.test(r.page)).length,
      onCategories: live.filter((r) => /[?&]cat=|categories/.test(r.page)).length,
      withCart: live.filter((r) => r.cart).length, inCheckout: live.filter((r) => r.checkout).length },
    rows: list.slice(0, 200) });
}));
router.get("/visitor/:id", wrap(async (req, res) => {
  const visitorId = txt(req.params.id, 36);
  const events = await Event.find({ visitorId }).sort({ at: 1 }).limit(1000).lean();
  const sessions = await Session.find({ visitorId }).sort({ startedAt: 1 }).lean();
  const orders = await Order.find({ visitorId }).select("orderNumber paymentStatus totalKobo createdAt").lean();
  res.json({ timeline: [
    ...sessions.map((s) => ({ at: s.startedAt, text: `Visit started (${s.source}), active ${Math.round((s.lastAt - s.startedAt) / 60000)} min` })),
    ...events.map((e) => ({ at: e.at, text: `${e.type.replace(/_/g, " ")}: ${e.label || e.path}` })),
    ...orders.map((o) => ({ at: o.createdAt, text: `Order ${o.orderNumber}: payment ${o.paymentStatus}, NGN ${o.totalKobo / 100}` })),
  ].sort((a, b) => a.at - b.at) });
}));
module.exports = router;
