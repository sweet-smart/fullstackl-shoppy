const express = require("express");
const SupportInquiry = require("../models/SupportInquiry");
const SiteContent = require("../models/SiteContent");
const { protect, requireAdmin, optionalAuth } = require("../middleware/auth");

const router = express.Router();

async function nextReference() {
  const year = new Date().getFullYear();
  const prefix = `SHOP-${year}-`;
  const latest = await SupportInquiry.findOne({ reference: new RegExp("^" + prefix) })
    .sort({ reference: -1 })
    .select("reference")
    .lean();
  let n = 1;
  if (latest && latest.reference) {
    const part = latest.reference.split("-").pop();
    const parsed = parseInt(part, 10);
    if (Number.isFinite(parsed)) n = parsed + 1;
  }
  return prefix + String(n).padStart(6, "0");
}

async function getSupportSettings() {
  let doc = await SiteContent.findOne({ key: "support" }).lean();
  if (!doc) {
    doc = {
      key: "support",
      supportEmail: process.env.SUPPORT_EMAIL || process.env.EMAIL_USER || "",
      whatsappNumber: process.env.SUPPORT_WHATSAPP || "",
      businessHours: "Mon–Fri, 9:00–18:00 WAT",
      customerSupportEmail: "",
      businessEmail: "",
      supplierEmail: "",
      generalEmail: "",
    };
  }
  return doc;
}

async function trySendAck({ to, name, reference }) {
  try {
    const nodemailer = require("nodemailer");
    const host = process.env.EMAIL_HOST;
    const user = process.env.EMAIL_USER;
    const pass = process.env.EMAIL_PASS;
    if (!host || !user || !pass) return { status: "skipped" };
    const port = Number(process.env.EMAIL_PORT || 587);
    const transporter = nodemailer.createTransport({
      host,
      port,
      secure: process.env.EMAIL_SECURE === "true" || port === 465,
      auth: { user, pass },
    });
    const settings = await getSupportSettings();
    const from = settings.supportEmail || user;
    await transporter.sendMail({
      from: `ShopiLots Support <${from}>`,
      to,
      subject: `We've Received Your Inquiry — ${reference}`,
      text:
        `Hello ${name},\n\n` +
        `Thank you for contacting ShopiLots.\n\n` +
        `Your inquiry has been received.\n` +
        `Your reference number is: ${reference}\n\n` +
        `Please keep this reference for future communication.\n` +
        `Our team will respond to the email address you provided.\n\n` +
        `ShopiLots Customer Support Team`,
    });
    return { status: "sent" };
  } catch (err) {
    console.error("support ack email failed:", err.message);
    return { status: "failed", error: err.message };
  }
}

// Public settings (email/whatsapp for display)
router.get("/settings/public", async (_req, res) => {
  try {
    const s = await getSupportSettings();
    res.json({
      supportEmail: s.supportEmail || s.customerSupportEmail || "",
      whatsappNumber: s.whatsappNumber || "",
      businessHours: s.businessHours || "",
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Public submit
router.post("/inquiries", optionalAuth, async (req, res) => {
  try {
    const body = req.body || {};
    const fullName = String(body.fullName || "").trim();
    const email = String(body.email || "").trim().toLowerCase();
    const subject = String(body.subject || "").trim();
    const message = String(body.message || "").trim();
    const category = String(body.category || "general");
    const allowed = ["customer_support", "business", "supplier", "general"];
    if (!fullName || !email || !subject || !message) {
      return res.status(400).json({ error: "Name, email, subject and message are required." });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: "Enter a valid email address." });
    }
    if (!allowed.includes(category)) {
      return res.status(400).json({ error: "Invalid inquiry category." });
    }
    const reference = await nextReference();
    const inquiry = await SupportInquiry.create({
      reference,
      category,
      fullName,
      email,
      subject: subject.slice(0, 200),
      message: message.slice(0, 5000),
      orderNumber: String(body.orderNumber || "").slice(0, 80),
      productId: String(body.productId || "").slice(0, 64),
      productTitle: String(body.productTitle || "").slice(0, 200),
      userId: (req.user && req.user._id) || null,
      status: "new",
      thread: [{ by: "customer", body: message.slice(0, 5000), isInternal: false, authorName: fullName }],
    });
    const ack = await trySendAck({ to: email, name: fullName, reference });
    inquiry.ackEmailStatus = ack.status;
    await inquiry.save();
    res.status(201).json({
      reference: inquiry.reference,
      id: inquiry._id,
      ackEmailStatus: inquiry.ackEmailStatus,
      message: "Inquiry submitted successfully",
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message || "Could not submit inquiry" });
  }
});

// Admin
router.use(protect, requireAdmin);

router.get("/settings", async (_req, res) => {
  res.json({ settings: await getSupportSettings() });
});

router.put("/settings", async (req, res) => {
  const body = req.body || {};
  let doc = await SiteContent.findOne({ key: "support" });
  if (!doc) doc = new SiteContent({ key: "support" });
  const fields = [
    "supportEmail",
    "whatsappNumber",
    "businessHours",
    "customerSupportEmail",
    "businessEmail",
    "supplierEmail",
    "generalEmail",
  ];
  fields.forEach((f) => {
    if (body[f] != null) doc.set(f, String(body[f]));
  });
  await doc.save();
  res.json({ settings: doc.toObject() });
});

router.get("/inquiries", async (req, res) => {
  const filter = {};
  if (req.query.status && req.query.status !== "all") filter.status = req.query.status;
  if (req.query.category && req.query.category !== "all") filter.category = req.query.category;
  if (req.query.q) {
    const q = String(req.query.q).trim();
    filter.$or = [
      { reference: new RegExp(q, "i") },
      { fullName: new RegExp(q, "i") },
      { email: new RegExp(q, "i") },
      { orderNumber: new RegExp(q, "i") },
      { subject: new RegExp(q, "i") },
    ];
  }
  const items = await SupportInquiry.find(filter).sort({ createdAt: -1 }).limit(200).lean();
  const stats = {
    total: await SupportInquiry.countDocuments(),
    new: await SupportInquiry.countDocuments({ status: "new" }),
    pending: await SupportInquiry.countDocuments({ status: "pending" }),
    resolved: await SupportInquiry.countDocuments({ status: "resolved" }),
    escalated: await SupportInquiry.countDocuments({ status: "escalated" }),
  };
  res.json({ items, stats });
});

router.get("/inquiries/:id", async (req, res) => {
  const item = await SupportInquiry.findById(req.params.id).lean();
  if (!item) return res.status(404).json({ error: "Not found" });
  res.json({ inquiry: item });
});

router.patch("/inquiries/:id", async (req, res) => {
  const item = await SupportInquiry.findById(req.params.id);
  if (!item) return res.status(404).json({ error: "Not found" });
  const body = req.body || {};
  if (body.status && ["new", "pending", "resolved", "escalated"].includes(body.status)) {
    item.status = body.status;
    if (body.status === "escalated") {
      item.escalatedAt = new Date();
      item.escalatedBy = req.user?.email || req.user?.name || "admin";
    }
  }
  if (body.assignedTo != null) item.assignedTo = String(body.assignedTo).slice(0, 120);
  if (body.internalNote) {
    item.thread.push({
      by: "agent",
      body: String(body.internalNote).slice(0, 5000),
      isInternal: true,
      authorName: req.user?.email || "admin",
    });
  }
  if (body.response) {
    item.thread.push({
      by: "agent",
      body: String(body.response).slice(0, 5000),
      isInternal: false,
      authorName: req.user?.email || "admin",
      emailStatus: "queued",
    });
    // try email
    try {
      const nodemailer = require("nodemailer");
      const host = process.env.EMAIL_HOST;
      const user = process.env.EMAIL_USER;
      const pass = process.env.EMAIL_PASS;
      if (host && user && pass) {
        const port = Number(process.env.EMAIL_PORT || 587);
        const transporter = nodemailer.createTransport({
          host,
          port,
          secure: process.env.EMAIL_SECURE === "true" || port === 465,
          auth: { user, pass },
        });
        await transporter.sendMail({
          from: `ShopiLots Support <${user}>`,
          to: item.email,
          subject: `Re: ${item.subject} [${item.reference}]`,
          text: String(body.response),
        });
        item.thread[item.thread.length - 1].emailStatus = "sent";
      } else {
        item.thread[item.thread.length - 1].emailStatus = "skipped";
      }
    } catch (e) {
      item.thread[item.thread.length - 1].emailStatus = "failed";
    }
    if (item.status === "new") item.status = "pending";
  }
  await item.save();
  res.json({ inquiry: item });
});

module.exports = router;
