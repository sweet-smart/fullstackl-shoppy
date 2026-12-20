/**
 * ShopiLots transactional email via Google SMTP (Gmail / Google Workspace).
 * Env (server-only): EMAIL_HOST, EMAIL_PORT, EMAIL_SECURE, EMAIL_USER, EMAIL_PASS, EMAIL_FROM,
 * ADMIN_NOTIFICATION_EMAIL
 */
const nodemailer = require("nodemailer");

let cachedTransport = null;
let cachedKey = "";

function isConfigured() {
  return Boolean(process.env.EMAIL_HOST && process.env.EMAIL_USER && process.env.EMAIL_PASS);
}

function getConfigStatus() {
  const missing = [];
  if (!process.env.EMAIL_HOST) missing.push("EMAIL_HOST (smtp.gmail.com)");
  if (!process.env.EMAIL_USER) missing.push("EMAIL_USER (Google account)");
  if (!process.env.EMAIL_PASS) missing.push("EMAIL_PASS (Google App Password)");
  return {
    configured: missing.length === 0,
    provider: "google-smtp",
    host: process.env.EMAIL_HOST || "",
    from: getFromAddress(),
    adminNotificationEmail: getAdminEmail(),
    missing,
  };
}

function getFromAddress() {
  const from = String(process.env.EMAIL_FROM || "").trim();
  if (from) return from;
  const user = String(process.env.EMAIL_USER || "").trim();
  return user ? `ShopiLots <${user}>` : "ShopiLots <noreply@localhost>";
}

function getAdminEmail() {
  return (
    String(process.env.ADMIN_NOTIFICATION_EMAIL || "").trim() ||
    String(process.env.ADMIN_EMAIL || "").trim() ||
    ""
  );
}

function getTransport() {
  if (!isConfigured()) {
    const err = new Error(
      "Email is not configured. Set EMAIL_HOST, EMAIL_USER, and EMAIL_PASS (Google App Password)."
    );
    err.code = "EMAIL_NOT_CONFIGURED";
    throw err;
  }
  const host = process.env.EMAIL_HOST;
  const user = process.env.EMAIL_USER;
  const pass = process.env.EMAIL_PASS;
  const port = Number(process.env.EMAIL_PORT || 587);
  const secure = process.env.EMAIL_SECURE
    ? process.env.EMAIL_SECURE.toLowerCase() === "true"
    : port === 465;
  const key = `${host}|${port}|${secure}|${user}|${pass}`;
  if (cachedTransport && cachedKey === key) return cachedTransport;
  cachedTransport = nodemailer.createTransport({
    host,
    port,
    secure,
    auth: { user, pass },
    connectionTimeout: 15000,
    greetingTimeout: 15000,
    socketTimeout: 20000,
  });
  cachedKey = key;
  return cachedTransport;
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]
  );
}

function wrapHtml(title, bodyHtml) {
  return (
    `<div style="font-family:Arial,Helvetica,sans-serif;color:#111;max-width:640px;margin:0 auto;line-height:1.5;">` +
    `<div style="padding:16px 0;border-bottom:3px solid #e6007e;"><strong style="font-size:20px;color:#e6007e;">ShopiLots</strong></div>` +
    `<h1 style="font-size:20px;margin:20px 0 12px;">${escapeHtml(title)}</h1>` +
    bodyHtml +
    `<p style="margin-top:28px;font-size:12px;color:#666;">Transactional message from ShopiLots (not marketing).</p></div>`
  );
}

async function sendEmail({ to, subject, text, html, category = "transactional", headers = {}, replyTo }) {
  if (!to) throw new Error("Email recipient (to) is required");
  const transport = getTransport();
  const info = await transport.sendMail({
    from: getFromAddress(),
    to,
    subject,
    text,
    html,
    replyTo: replyTo || undefined,
    headers: { "X-ShopiLots-Category": category, ...headers },
  });
  console.log(`[mailer] sent category=${category} to=${to} subject="${subject}" id=${info.messageId || ""}`);
  return { messageId: info.messageId, accepted: info.accepted, rejected: info.rejected };
}

async function sendAdminNotification({ subject, text, html }) {
  const admin = getAdminEmail();
  if (!admin) {
    console.warn("[mailer] ADMIN_NOTIFICATION_EMAIL not set; skip admin notification");
    return { skipped: true, reason: "ADMIN_NOTIFICATION_EMAIL not set" };
  }
  return sendEmail({
    to: admin,
    subject: subject.startsWith("[ShopiLots]") ? subject : `[ShopiLots] ${subject}`,
    text,
    html:
      html ||
      wrapHtml(subject, `<pre style="white-space:pre-wrap;font-family:inherit;">${escapeHtml(text)}</pre>`),
    category: "admin",
  });
}

module.exports = {
  isConfigured,
  getConfigStatus,
  getFromAddress,
  getAdminEmail,
  getTransport,
  sendEmail,
  sendAdminNotification,
  escapeHtml,
  wrapHtml,
};
