const router = require("express").Router();
const crypto = require("crypto");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const limit = require("express-rate-limit");
const M = require("../models/Affiliate");
const S = require("../services/affiliate");
const { sendEmail } = require("../services/mailer");
const { protect, requireAdmin } = require("../middleware/auth");

// separate secret: affiliate tokens never work as customer/admin tokens, or the reverse
const secret = () => (process.env.JWT_SECRET || "dev_secret_change_me") + ":affiliate";
const hash = (v) => crypto.createHash("sha256").update(v).digest("hex");
const str = (v, max = 500) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const wrap = (fn) => (req, res, next) => fn(req, res, next).catch((e) =>
  e.code === 11000 ? res.status(409).json({ error: "That already exists (email, username, code or open payout)." }) : next(e));
const fail = (res, error, code = 400) => res.status(code).json({ error });
const mail = (to, subject, text) => sendEmail({ to, subject, text }).then(() => true)
  .catch((e) => (console.warn("[affiliate] email:", e.message), false));
const site = () => (process.env.CLIENT_URL || "https://shopilot.sale").replace(/\/+$/, "");
const slow = limit({ windowMs: 9e5, max: 20 });
const me = (a) => { const o = a.toObject(); delete o.passwordHash; delete o.verifyHash; delete o.resetHash; o.history = (o.history || []).map(({ status, message, at }) => ({ status, message, at })); o.message = S.MESSAGES[o.status]; return o; };

async function sendVerify(a) {
  const t = crypto.randomBytes(24).toString("hex");
  a.verifyHash = hash(t); await a.save();
  return mail(a.email, "Verify your ShopiLots affiliate email", `${site()}/affiliate/login?verify=${t}`);
}

const session = (a) => jwt.sign({ sub: a.id }, secret(), { expiresIn: "7d" });
router.post("/register", slow, wrap(async (req, res) => {
  const b = req.body, email = str(b.email).toLowerCase(), password = str(b.password, 72);
  const base = str(b.username, 20).toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (!str(b.name) || !/^\S+@\S+\.\S+$/.test(email) || password.length < 8 || base.length < 3 || !str(b.phone))
    return fail(res, "Fill in name, email, phone, a username of 3+ characters and a password of 8+ characters.");
  const old = await M.Affiliate.findOne({ email });
  if (old) {
    // same password means it is the same person retrying: sign them in
    if (await bcrypt.compare(password, old.passwordHash)) return res.json({ token: session(old), message: "You already applied. Opening your account." });
    return fail(res, "This email already has an affiliate account. Log in, or use Forgot password on the login page.", 409);
  }
  let username = base;
  while (await M.Affiliate.exists({ $or: [{ username }, { code: `SHOPI-${username}` }] }))
    username = base.slice(0, 15) + crypto.randomInt(1000, 10000);
  const a = await M.Affiliate.create({
    email, username, code: `SHOPI-${username}`, passwordHash: await bcrypt.hash(password, 12), name: str(b.name, 80), phone: str(b.phone, 30),
    country: str(b.country, 60), currency: str(b.currency, 3), bio: str(b.bio), socials: str(b.socials, 1000),
  });
  sendVerify(a).catch((e) => console.warn("[affiliate] verify:", e.message));
  res.status(201).json({ token: session(a), message: "Account created. Your application is pending approval." });
}));
router.post("/resend", slow, wrap(async (req, res) => {
  const a = await M.Affiliate.findOne({ email: str(req.body.email).toLowerCase(), emailVerified: false });
  if (a) await sendVerify(a);
  res.json({ message: "If that account needs verification, an email is on its way." });
}));
router.post("/verify", slow, wrap(async (req, res) => {
  const a = await M.Affiliate.findOneAndUpdate({ verifyHash: hash(str(req.body.token)) }, { emailVerified: true, $unset: { verifyHash: 1 } });
  return a ? res.json({ message: "Email verified. You can log in." }) : fail(res, "That link is no longer valid.");
}));
router.post("/login", slow, wrap(async (req, res) => {
  const a = await M.Affiliate.findOne({ email: str(req.body.email).toLowerCase() });
  if (!a || !(await bcrypt.compare(str(req.body.password, 72), a.passwordHash))) return fail(res, "Wrong email or password.", 401);
  res.json({ token: session(a) });
}));
router.post("/forgot", slow, wrap(async (req, res) => {
  const a = await M.Affiliate.findOne({ email: str(req.body.email).toLowerCase() });
  if (a) {
    const t = crypto.randomBytes(24).toString("hex");
    a.resetHash = hash(t); a.resetExpires = Date.now() + 36e5; await a.save();
    await mail(a.email, "Reset your ShopiLots affiliate password", `${site()}/affiliate/login?reset=${t}`);
  }
  res.json({ message: "If that account exists, a reset link has been emailed." });
}));
router.post("/reset", slow, wrap(async (req, res) => {
  const p = str(req.body.password, 72);
  if (p.length < 8) return fail(res, "Use 8 or more characters.");
  const a = await M.Affiliate.findOneAndUpdate({ resetHash: hash(str(req.body.token)), resetExpires: { $gt: new Date() } },
    { passwordHash: await bcrypt.hash(p, 12), $unset: { resetHash: 1 } });
  return a ? res.json({ message: "Password changed. You can log in." }) : fail(res, "That link has expired.");
}));

/* ---------- admin (existing ShopiLots admin login) ---------- */
const admin = require("express").Router();
router.use("/admin", protect, requireAdmin, admin);
const models = { affiliates: M.Affiliate, payouts: M.Payout, pr: M.PrRequest, campaigns: M.Campaign };
admin.get("/overview", wrap(async (req, res) => {
  await S.sync();
  const [affiliates, payouts, pr, campaigns, referrals, clicks, settings] = await Promise.all([
    M.Affiliate.find().sort("-createdAt").select("-passwordHash -verifyHash -resetHash"),
    M.Payout.find().populate("affiliate", "name payment").sort("-createdAt"),
    M.PrRequest.find().populate("affiliate", "name socials").sort("-createdAt"),
    M.Campaign.find().sort("-createdAt"),
    M.Referral.find().populate("affiliate", "name").populate("order", "orderNumber status paymentStatus").sort("-createdAt"),
    M.Click.aggregate([{ $group: { _id: "$affiliate", n: { $sum: 1 } } }]), S.settings(),
  ]);
  // performance, from real clicks, referred orders and payouts
  const perf = {};
  const row = (id) => (perf[id] ||= { clicks: 0, orders: 0, salesKobo: 0, commissionKobo: 0, paidKobo: 0 });
  clicks.forEach((c) => (row(String(c._id)).clicks = c.n));
  referrals.forEach((r) => {
    if (!r.affiliate || r.status === "reversed" || r.order?.paymentStatus !== "paid") return;
    const p = row(String(r.affiliate._id));
    p.orders++; p.salesKobo += r.baseKobo; p.commissionKobo += r.commissionKobo;
  });
  payouts.forEach((p) => { if (p.affiliate && p.status === "paid") row(String(p.affiliate._id)).paidKobo += p.amountKobo; });
  const count = (s) => affiliates.filter((a) => a.status === s).length;
  const stats = { total: affiliates.length, pending: count("pending"), approved: count("approved"), rejected: count("rejected"), suspended: count("suspended"),
    active: affiliates.filter((a) => a.status === "approved" && a.codeActive).length };
  res.json({ stats, perf, payouts, pr, campaigns, referrals: referrals.slice(0, 200), settings,
    affiliates: affiliates.map((a) => ({ ...a.toObject(), createdAt: a.createdAt || a._id.getTimestamp() })) });
}));
admin.put("/settings", wrap(async (req, res) => {
  const s = await S.settings();
  for (const k of ["rate", "windowDays", "holdDays", "minPayoutKobo"]) {
    const n = Number(req.body[k]);
    if (req.body[k] !== undefined && n >= 0 && (k !== "rate" || n <= 100)) s[k] = n;
  }
  if (req.body.firstClick !== undefined) s.firstClick = String(req.body.firstClick) === "true";
  await s.save(); res.json(s);
}));
admin.post("/campaigns", wrap(async (req, res) => {
  const b = req.body, rate = Number(b.rate);
  if (!str(b.name) || !(rate >= 0 && rate <= 100) || !Date.parse(b.starts) || !Date.parse(b.ends)) return fail(res, "Name, rate and both dates are required.");
  res.json(await M.Campaign.create({ name: str(b.name), description: str(b.description, 1000), rate, starts: b.starts, ends: b.ends, image: str(b.image) }));
}));
admin.patch("/:kind/:id", wrap(async (req, res) => {
  const Model = models[req.params.kind], doc = Model && (await Model.findById(req.params.id));
  if (!doc) return fail(res, "Not found", 404);
  const b = req.body, status = str(b.status);
  if (req.params.kind === "affiliates") {
    if (status) {
      const allowed = { approved: ["pending", "rejected", "suspended"], rejected: ["pending"], suspended: ["approved"] };
      if (!allowed[status]?.includes(doc.status)) return fail(res, `A ${doc.status} affiliate cannot be changed to ${status || "that"}.`, 409);
      if (status === "approved") {
        doc.code ||= `SHOPI-${doc.username || doc.id.slice(-8).toUpperCase()}`;
        doc.codeActive = true;
      }
      doc.history.push({ status, message: S.MESSAGES[status], by: req.user.email });
    }
    if (b.rate !== undefined) doc.rate = b.rate === "" ? undefined : Math.min(100, Math.max(0, Number(b.rate)));
    if (b.codeActive !== undefined) doc.codeActive = !!b.codeActive;
    if (b.code) doc.code = str(b.code, 30).toUpperCase().replace(/[^A-Z0-9-]/g, "");
  }
  if (req.params.kind === "payouts" && doc.status !== "requested") return fail(res, "This payout is already closed.");
  if (status === "paid" && !str(b.reference)) return fail(res, "Enter the payment reference.");
  const extra = { pr: ["under review", "approved", "rejected", "preparing", "dispatched", "delivered", "content pending", "content submitted", "completed"] }[req.params.kind];
  if (status) {
    if (extra && !extra.includes(status)) return fail(res, "Unknown status.");
    doc.status = status;
  }
  for (const k of ["reference", "tracking"]) if (b[k] !== undefined) doc[k] = str(b[k]);
  await doc.save();
  const to = req.params.kind === "affiliates" ? doc : await M.Affiliate.findById(doc.affiliate);
  let emailed;
  if (status && to) {
    const text = req.params.kind === "affiliates" ? S.MESSAGES[status] : `Your ${req.params.kind} request is now: ${status}.`;
    emailed = await mail(to.email, "ShopiLots affiliate update", `${text}\n\n${site()}/affiliate/dashboard`);
  }
  res.json({ ok: true, emailed });
}));

/* ---------- signed-in affiliate: every query is scoped to req.aff ---------- */
router.use(wrap(async (req, res, next) => {
  let sub;
  try { sub = jwt.verify((req.get("authorization") || "").slice(7), secret()).sub; } catch { return fail(res, "Please log in.", 401); }
  req.aff = await M.Affiliate.findById(sub);
  return req.aff ? next() : fail(res, "Please log in.", 401);
}));
const approved = (req, res, next) => (req.aff.status === "approved" ? next() : fail(res, `Your application is ${req.aff.status}.`, 403));

router.get("/me", wrap(async (req, res) => {
  const affiliate = req.aff._id, days = Number(req.query.days) || 0;
  const since = days ? { createdAt: { $gte: new Date(Date.now() - days * 864e5) } } : {};
  const money = await S.earnings(affiliate);
  const [rows, clicks, visitors, campaigns, pr] = await Promise.all([
    M.Referral.find({ affiliate, ...since }).populate("order", "orderNumber status paymentStatus items.title items.qty createdAt").sort("-createdAt"),
    M.Click.countDocuments({ affiliate, ...since }), M.Click.distinct("visitor", { affiliate, ...since }),
    M.Campaign.find({ ends: { $gte: new Date() } }), M.PrRequest.find({ affiliate }).sort("-createdAt"),
  ]);
  const sales = rows.filter((r) => r.order?.paymentStatus === "paid" && r.status !== "reversed");
  const products = {};
  sales.forEach((r) => r.order.items.forEach((i) => (products[i.title] = (products[i.title] || 0) + i.qty)));
  res.json({
    profile: me(req.aff), money, campaigns, pr, site: site(),
    stats: { clicks, visitors: visitors.length, orders: sales.length, salesKobo: sales.reduce((t, r) => t + r.baseKobo, 0),
      conversion: visitors.length ? +((sales.length / visitors.length) * 100).toFixed(1) : 0,
      top: Object.entries(products).sort((a, b) => b[1] - a[1]).slice(0, 5) },
    // no customer names, addresses or payment data leave the server
    orders: rows.map((r) => ({ number: r.order?.orderNumber, date: r.createdAt, items: r.order?.items.map((i) => `${i.qty} × ${i.title}`),
      valueKobo: r.baseKobo, code: r.code, orderStatus: r.order?.status, commissionStatus: r.status, commissionKobo: r.commissionKobo })),
  });
}));
router.put("/profile", wrap(async (req, res) => {
  for (const [k, max] of [["name", 80], ["phone", 30], ["country", 60], ["bio", 500], ["socials", 1000], ["payment", 300]])
    if (req.body[k] !== undefined) req.aff[k] = str(req.body[k], max);
  await req.aff.save(); res.json({ message: "Profile saved." });
}));
router.post("/code", approved, wrap(async (req, res) => {
  const c = str(req.body.code, 20).toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (c.length < 3) return fail(res, "Use 3 to 20 letters or numbers.");
  req.aff.code = `SHOPI-${c}`; await req.aff.save(); res.json({ message: "Code updated. Old links stop counting." });
}));
router.post("/payouts", approved, slow, wrap(async (req, res) => {
  const m = await S.earnings(req.aff._id);
  if (!req.aff.payment) return fail(res, "Add your payment details in Profile first.");
  if (m.available < m.minimum || m.available <= 0) return fail(res, "Your available balance is below the minimum.");
  await M.Payout.create({ affiliate: req.aff._id, amountKobo: m.available });
  res.json({ message: "Payout requested." });
}));
router.post("/pr", approved, slow, wrap(async (req, res) => {
  const b = req.body;
  if (!str(b.product) || !str(b.plan)) return fail(res, "Tell us the product and your content plan.");
  await M.PrRequest.create({ affiliate: req.aff._id, product: str(b.product), options: str(b.options), plan: str(b.plan, 1000) });
  res.json({ message: "PR package requested." });
}));
router.post("/pr/:id/proof", approved, wrap(async (req, res) => {
  const url = str(req.body.proof);
  if (!/^https?:\/\//.test(url)) return fail(res, "Paste a full link to your post.");
  const r = await M.PrRequest.findOneAndUpdate({ _id: req.params.id, affiliate: req.aff._id, status: { $in: ["delivered", "content pending"] } }, { proof: url, status: "content submitted" });
  return r ? res.json({ message: "Content submitted." }) : fail(res, "This package is not waiting for content.");
}));
module.exports = router;
