const express = require("express");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const multer = require("multer");
const mongoose = require("mongoose");
const Review = require("../models/Review");
const Invite = require("../models/ReviewInvite");
const Order = require("../models/Order");
const User = require("../models/User");
const { protect, requireAdmin, optionalAuth } = require("../middleware/auth");
const { hash, isDelivered, notifyDelivered } = require("../services/reviews");

const router = express.Router();
const dir = path.join(__dirname, "..", "uploads", "reviews");
fs.mkdirSync(dir, { recursive: true });

// Old data: drop the one-review-per-product index and send unmoderated reviews to Pending.
mongoose.connection.once("open", async () => {
  await Review.collection.dropIndex("productId_1_userId_1").catch(() => {});
  await Review.updateMany({ status: { $exists: false } }, { status: "pending" }).catch(console.error);
});

const fail = (status, message) => Object.assign(new Error(message), { status });
const run = (fn) => (req, res) => fn(req, res).catch((err) => {
  if (err.code === 11000) return res.status(409).json({ error: "You have already reviewed this item." });
  if (!err.status) console.error(err);
  res.status(err.status || 500).json({ error: err.status ? err.message : "Something went wrong. Please try again." });
});
const validId = (id) => { if (!mongoose.isValidObjectId(id)) throw fail(400, "Invalid request"); return new mongoose.Types.ObjectId(String(id)); };

// ---------- photos: checked by file content, never by name ----------
const parse = multer({ storage: multer.memoryStorage(), limits: { fileSize: 4 * 1024 * 1024, files: 5 } }).array("photos", 5);
const photos = (req, res, next) => parse(req, res, (e) => e ? res.status(400).json({ error: "Upload up to 5 photos, 4MB each." }) : next());
function extensionOf(b) {
  if (b.length > 12 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return ".jpg";
  if (b.subarray(0, 8).toString("hex") === "89504e470d0a1a0a") return ".png";
  if (b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WEBP") return ".webp";
  throw fail(400, "Photos must be JPG, PNG or WEBP images.");
}
function savePhotos(files = []) {
  const exts = files.map((f) => extensionOf(f.buffer)); // validate all before writing any
  return files.map((f, i) => {
    const name = crypto.randomBytes(16).toString("hex") + exts[i];
    fs.writeFileSync(path.join(dir, name), f.buffer);
    return "/uploads/reviews/" + name;
  });
}
function content(body) {
  const rating = Number(body.rating);
  const comment = String(body.comment || "").trim().slice(0, 2000);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) throw fail(400, "Choose a rating from 1 to 5 stars.");
  if (!comment) throw fail(400, "Write a few words about the product.");
  return { rating, comment, title: String(body.title || "").trim().slice(0, 120) };
}
const mine = (r) => ({ id: r._id, productId: r.productId, rating: r.rating, title: r.title, comment: r.comment, imageUrls: r.imageUrls, status: r.status, createdAt: r.createdAt });

async function inviteFor(token) {
  const invite = token && await Invite.findOne({ tokenHash: hash(token), usedAt: null, expiresAt: { $gt: new Date() } });
  if (!invite) throw fail(403, "This review link is invalid or has expired.");
  return invite;
}

// ---------- public ----------
router.get("/summaries", run(async (req, res) => {
  const ids = String(req.query.ids || "").split(",").filter(mongoose.isValidObjectId).slice(0, 100).map(validId);
  const rows = await Review.aggregate([{ $match: { productId: { $in: ids }, status: "approved" } }, { $group: { _id: "$productId", average: { $avg: "$rating" }, count: { $sum: 1 } } }]);
  res.json(Object.fromEntries(rows.map((r) => [r._id, { average: r.average, count: r.count }])));
}));

router.get("/product/:id", run(async (req, res) => {
  const base = { productId: validId(req.params.id), status: "approved" };
  const filter = { ...base };
  if (/^[1-5]$/.test(req.query.rating)) filter.rating = Number(req.query.rating);
  if (req.query.photos === "1") filter["imageUrls.0"] = { $exists: true };
  const sort = { high: { rating: -1 }, low: { rating: 1 }, helpful: { helpful: -1 } }[req.query.sort] || {};
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const [groups, rows, total, gallery] = await Promise.all([
    Review.aggregate([{ $match: base }, { $group: { _id: "$rating", n: { $sum: 1 } } }]),
    Review.aggregate([{ $match: filter }, { $addFields: { helpful: { $size: { $ifNull: ["$helpfulBy", []] } } } }, { $sort: { ...sort, createdAt: -1, _id: 1 } }, { $skip: (page - 1) * 10 }, { $limit: 10 }]),
    Review.countDocuments(filter),
    Review.find({ ...base, "imageUrls.0": { $exists: true } }).sort({ createdAt: -1 }).limit(24).select("imageUrls authorName rating comment").lean(),
  ]);
  const orders = await Order.find({ _id: { $in: rows.map((r) => r.orderId).filter(Boolean) } }).lean();
  const byId = new Map(orders.map((o) => [String(o._id), o]));
  const distribution = [5, 4, 3, 2, 1].map((star) => ({ star, count: (groups.find((g) => g._id === star) || {}).n || 0 }));
  const count = distribution.reduce((s, d) => s + d.count, 0);
  res.json({
    count, total, page, pages: Math.ceil(total / 10) || 1,
    average: count ? distribution.reduce((s, d) => s + d.star * d.count, 0) / count : 0,
    distribution: distribution.map((d) => ({ ...d, percent: count ? Math.round((d.count * 100) / count) : 0 })),
    gallery: gallery.flatMap((r) => r.imageUrls.map((url) => ({ url, author: r.authorName, rating: r.rating, comment: r.comment }))),
    reviews: rows.map((r) => ({
      id: r._id, authorName: r.authorName || "Customer", rating: r.rating, title: r.title, comment: r.comment, imageUrls: r.imageUrls, createdAt: r.createdAt, helpful: r.helpful,
      verified: isDelivered(byId.get(String(r.orderId)), r.orderItem) && String(byId.get(String(r.orderId)).items[r.orderItem].productId) === String(r.productId),
    })),
  });
}));

router.get("/invite", run(async (req, res) => {
  const invite = await inviteFor(req.query.token);
  const order = await Order.findById(invite.orderId).lean();
  if (!isDelivered(order, invite.orderItem)) throw fail(403, "This item cannot be reviewed.");
  res.json({ orderId: order._id, item: invite.orderItem, title: order.items[invite.orderItem].title });
}));

// ---------- customer ----------
router.get("/mine", protect, run(async (req, res) => {
  const orders = await Order.find({ userId: req.user._id }).sort({ createdAt: -1 }).lean();
  const reviews = await Review.find({ $or: [{ userId: req.user._id }, { orderId: { $in: orders.map((o) => o._id) } }] }).sort({ createdAt: -1 }).lean();
  const done = new Set(reviews.map((r) => r.orderId + ":" + r.orderItem));
  const eligible = orders.flatMap((o) => o.items.map((it, i) => ({ orderId: o._id, item: i, title: it.title, imageUrl: it.imageUrl }))
    .filter((e) => isDelivered(o, e.item) && !done.has(o._id + ":" + e.item)));
  res.json({ eligible, reviews: reviews.filter((r) => r.status !== "deleted").map(mine) });
}));

router.post("/", optionalAuth, photos, run(async (req, res) => {
  const invite = req.body.token ? await inviteFor(req.body.token) : null;
  if (!invite && !req.user) throw fail(401, "Please sign in to review.");
  const index = invite ? invite.orderItem : Number(req.body.item);
  const order = await Order.findById(invite ? invite.orderId : validId(req.body.orderId)).lean();
  if (!order || (!invite && String(order.userId) !== String(req.user._id)) || !Number.isInteger(index) || !isDelivered(order, index)) {
    throw fail(403, "Only delivered purchases on your own orders can be reviewed.");
  }
  const fields = content(req.body);
  if (await Review.exists({ orderId: order._id, orderItem: index })) throw fail(409, "You have already reviewed this item.");
  const name = (req.user && req.user.name) || (order.address && order.address.fullName) || "Customer";
  const review = await Review.create({
    ...fields, productId: order.items[index].productId, userId: order.userId || null, orderId: order._id, orderItem: index,
    authorName: String(name).split("@")[0].split(" ")[0], imageUrls: savePhotos(req.files), history: [{ action: "submitted", by: "customer" }],
  });
  await Invite.updateOne({ orderId: order._id, orderItem: index }, { usedAt: new Date() });
  res.status(201).json({ review: mine(review), message: "Thank you for reviewing ShopiLots! Your review has been submitted and is awaiting approval." });
}));

router.put("/:id", protect, photos, run(async (req, res) => {
  const review = await Review.findOne({ _id: validId(req.params.id), userId: req.user._id, status: { $in: ["pending", "approved", "rejected"] } });
  if (!review) throw fail(404, "Review not found");
  const order = await Order.findById(review.orderId).lean();
  if (!isDelivered(order, review.orderItem)) throw fail(403, "This review can no longer be edited.");
  const previous = JSON.stringify(mine(review));
  review.set(content(req.body));
  if (req.files && req.files.length) review.imageUrls = savePhotos(req.files);
  review.status = "pending";
  review.history.push({ action: "edited", by: "customer", previous });
  await review.save();
  res.json({ review: mine(review), message: "Your changes are awaiting approval." });
}));

for (const [action, field] of [["helpful", "helpfulBy"], ["report", "reportedBy"]]) {
  router.post(`/:id/${action}`, protect, run(async (req, res) => {
    const r = await Review.findOneAndUpdate({ _id: validId(req.params.id), status: "approved", userId: { $ne: req.user._id } }, { $addToSet: { [field]: req.user._id } }, { new: true });
    if (!r) throw fail(400, "You cannot do that on this review.");
    res.json({ count: r[field].length });
  }));
}

// ---------- admin ----------
const admin = [protect, requireAdmin];

router.get("/admin", admin, run(async (req, res) => {
  const tab = req.query.status;
  const filter = tab === "reported" ? { "reportedBy.0": { $exists: true }, status: { $ne: "deleted" } }
    : ["pending", "approved", "rejected", "hidden", "deleted"].includes(tab) ? { status: tab } : {};
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const [rows, byStatus, withPhotos, avg, reported] = await Promise.all([
    Review.find(filter).sort({ createdAt: -1 }).skip((page - 1) * 25).limit(25).populate("productId", "title name").populate("userId", "name email").populate("orderId", "orderNumber").lean(),
    Review.aggregate([{ $group: { _id: "$status", n: { $sum: 1 } } }]),
    Review.countDocuments({ "imageUrls.0": { $exists: true }, status: { $ne: "deleted" } }),
    Review.aggregate([{ $match: { status: "approved" } }, { $group: { _id: null, a: { $avg: "$rating" } } }]),
    Review.countDocuments({ "reportedBy.0": { $exists: true }, status: { $ne: "deleted" } }),
  ]);
  const counts = Object.fromEntries(byStatus.map((s) => [s._id, s.n]));
  res.json({ rows, stats: { total: byStatus.reduce((s, x) => s + x.n, 0), pending: counts.pending || 0, published: counts.approved || 0, rejected: counts.rejected || 0, reported, withPhotos, average: avg[0] ? Number(avg[0].a.toFixed(2)) : 0 } });
}));

router.patch("/admin/:id", admin, run(async (req, res) => {
  const review = await Review.findById(validId(req.params.id));
  if (!review) throw fail(404, "Review not found");
  const { action } = req.body;
  const previous = JSON.stringify(mine(review));
  const next = { approve: "approved", reject: "rejected", hide: "hidden", delete: "deleted" }[action];
  if (next) review.status = next;
  else if (action === "edit") { review.set(content(req.body)); review.status = "pending"; }
  else throw fail(400, "Unknown action");
  if (next === "approved") review.publishedAt = new Date();
  review.history.push({ action, by: req.user.email, previous });
  await review.save();
  res.json({ review: mine(review) });
}));

router.get("/admin/customer/:id", admin, run(async (req, res) => {
  const user = await User.findById(validId(req.params.id)).select("name email phone createdAt").lean();
  res.json(user || {});
}));

// Mark one item of a multi-item order as delivered.
router.post("/admin/deliver", admin, run(async (req, res) => {
  const order = await Order.findOne({ orderNumber: String(req.body.orderNumber || "").trim() });
  const index = Number(req.body.item) - 1;
  if (!order || !order.items[index]) throw fail(404, "Order item not found");
  order.items[index].deliveredAt = new Date();
  await order.save();
  await notifyDelivered(order._id);
  res.json({ message: `Marked delivered: ${order.items[index].title}` });
}));

module.exports = router;
