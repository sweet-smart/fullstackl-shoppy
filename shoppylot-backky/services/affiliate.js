const crypto = require("crypto");
const Order = require("../models/Order");
const M = require("../models/Affiliate");

const settings = async () => (await M.Settings.findOne()) || M.Settings.create({});
const running = () => ({ starts: { $lte: new Date() }, ends: { $gte: new Date() } });

/** Records a ?ref= visit and remembers it in an httpOnly cookie. Never blocks the storefront. */
async function track(req, res, next) {
  try {
    const code = typeof req.query.ref === "string" ? req.query.ref.toUpperCase() : "";
    if (req.method !== "GET" || !code || /bot|crawl|spider|preview/i.test(req.get("user-agent") || "")) return next();
    const aff = await M.Affiliate.findOne({ code, status: "approved", codeActive: true });
    if (!aff) return next();
    const s = await settings();
    const visitor = req.cookies.sl_vid || crypto.randomUUID();
    const c = String(req.query.c || "");
    const camp = /^[a-f0-9]{24}$/.test(c) ? await M.Campaign.findOne({ _id: c, ...running() }) : null;
    const opts = { httpOnly: true, sameSite: "lax", secure: req.secure || process.env.NODE_ENV === "production" };
    res.cookie("sl_vid", visitor, { ...opts, maxAge: 365 * 864e5 });
    if (!(s.firstClick && req.cookies.sl_ref)) {
      res.cookie("sl_ref", `${code}.${camp ? camp.id : ""}`, { ...opts, maxAge: s.windowDays * 864e5 });
    }
    // count one click per visitor per affiliate each 30 minutes
    const recent = await M.Click.exists({ affiliate: aff._id, visitor, createdAt: { $gt: new Date(Date.now() - 18e5) } });
    if (!recent) await M.Click.create({ affiliate: aff._id, campaign: camp?._id, visitor, path: req.path });
  } catch (e) { console.warn("[affiliate] track:", e.message); }
  next();
}

/** Call after an order is created. Commission is on goods only (no shipping, less discounts). */
async function attribute(req, order) {
  try {
    const [code, campId] = String(req.cookies?.sl_ref || "").split(".");
    if (!code) return;
    const aff = await M.Affiliate.findOne({ code, status: "approved", codeActive: true });
    if (!aff) return;
    const digits = (v) => String(v || "").replace(/\D/g, "").slice(-10);
    const emails = [req.user?.email, order.address?.email].map((e) => String(e || "").toLowerCase());
    const phones = [req.user?.phone, order.address?.phone].map(digits).filter(Boolean);
    const self = emails.includes(aff.email) || (digits(aff.phone) && phones.includes(digits(aff.phone)));
    const camp = campId ? await M.Campaign.findOne({ _id: campId, ...running() }) : null;
    const rate = camp?.rate ?? aff.rate ?? (await settings()).rate;
    const baseKobo = Math.max(0, order.subtotalKobo - (order.discountKobo || 0));
    await M.Referral.create({
      affiliate: aff._id, campaign: camp?._id, order: order._id, code, rate, baseKobo,
      commissionKobo: self ? 0 : Math.round((baseKobo * rate) / 100),
      flagged: self ? "self-referral" : "", status: self ? "reversed" : "pending",
    });
  } catch (e) { console.warn("[affiliate] attribute:", e.message); }
}

/** Brings commission statuses in line with real order records. */
async function sync(filter = {}) {
  const s = await settings();
  const rows = await M.Referral.find({ ...filter, flagged: "" }).populate("order", "status paymentStatus");
  for (const r of rows) {
    const o = r.order;
    let status = "pending";
    if (!o || [o.status, o.paymentStatus].some((v) => v === "cancelled" || v === "refunded")) status = "reversed";
    else if (o.paymentStatus === "paid" && o.status === "delivered") {
      r.deliveredAt ||= new Date();
      status = Date.now() - r.deliveredAt >= s.holdDays * 864e5 ? "available" : "approved";
    }
    if (status !== r.status || r.isModified("deliveredAt")) { r.status = status; await r.save(); }
  }
}

async function earnings(affiliate) {
  await sync({ affiliate });
  const [rows, payouts] = await Promise.all([M.Referral.find({ affiliate }), M.Payout.find({ affiliate }).sort("-createdAt")]);
  const sum = (list, key, ...st) => list.filter((x) => st.includes(x.status)).reduce((t, x) => t + x[key], 0);
  const c = (...st) => sum(rows, "commissionKobo", ...st);
  return {
    total: c("pending", "approved", "available"), pending: c("pending"), approved: c("approved"),
    available: c("available") - sum(payouts, "amountKobo", "requested", "paid"),
    paid: sum(payouts, "amountKobo", "paid"), minimum: (await settings()).minPayoutKobo, payouts,
  };
}
const MESSAGES = {
  pending: "Your affiliate application has been received and is awaiting review.",
  approved: "Congratulations! Your ShopiLots Affiliate application has been approved. Your affiliate account is now active. You can access your affiliate dashboard and begin sharing your referral link.",
  rejected: "Thank you for your interest in the ShopiLots Affiliate Programme. Unfortunately, your application was not approved at this time.",
  suspended: "Your ShopiLots Affiliate account has been temporarily suspended. Please contact our support team for further information.",
};

module.exports = { MESSAGES, track, attribute, sync, earnings, settings };
