const {
  sendEmail,
  sendAdminNotification,
  escapeHtml,
  wrapHtml,
  isConfigured,
  getConfigStatus,
} = require("./mailer");

function formatNaira(kobo) {
  return new Intl.NumberFormat("en-NG", {
    style: "currency",
    currency: "NGN",
    maximumFractionDigits: 2,
  }).format(Number(kobo || 0) / 100);
}

async function sendVerificationCodeEmail(user, code) {
  const subject = "Your ShopiLots verification code";
  const text = `Hi ${user.name || "there"},\n\nYour verification code is: ${code}\n\nIt expires in 10 minutes.\n\n— ShopiLots`;
  const html = wrapHtml(
    "Verify your email",
    `<p>Hi ${escapeHtml(user.name || "there")},</p>` +
      `<p>Your verification code is:</p>` +
      `<p style="font-size:28px;letter-spacing:6px;font-weight:700;color:#e6007e;">${escapeHtml(code)}</p>` +
      `<p>This code expires in 10 minutes. If you did not create a ShopiLots account, ignore this email.</p>`
  );
  return sendEmail({ to: user.email, subject, text, html, category: "transactional" });
}

async function sendWelcomeEmail(user) {
  const subject = "Welcome to ShopiLots";
  const text = `Hi ${user.name || "there"},\n\nWelcome to ShopiLots. Your email is verified and your account is ready.\n\n— ShopiLots`;
  const html = wrapHtml(
    "Welcome to ShopiLots",
    `<p>Hi ${escapeHtml(user.name || "there")},</p>` +
      `<p>Your email is verified. Browse products, save favourites, and track orders from your profile.</p>`
  );
  return sendEmail({ to: user.email, subject, text, html, category: "transactional" });
}

async function sendPasswordResetEmail(user, resetUrl) {
  const subject = "Reset your ShopiLots password";
  const text = `Hi ${user.name || "there"},\n\nReset your password (valid 1 hour):\n${resetUrl}\n\nIf you did not request this, ignore this email.\n\n— ShopiLots`;
  const html = wrapHtml(
    "Password reset",
    `<p>Hi ${escapeHtml(user.name || "there")},</p>` +
      `<p>We received a password reset request. This link expires in 1 hour.</p>` +
      `<p><a href="${escapeHtml(resetUrl)}" style="display:inline-block;background:#e6007e;color:#fff;padding:10px 16px;border-radius:8px;text-decoration:none;">Reset password</a></p>`
  );
  return sendEmail({ to: user.email, subject, text, html, category: "transactional" });
}

async function sendPasswordChangedEmail(user) {
  const subject = "Your ShopiLots password was changed";
  const text = `Hi ${user.name || "there"},\n\nYour password was changed successfully. If this was not you, contact support immediately.\n\n— ShopiLots`;
  const html = wrapHtml(
    "Password changed",
    `<p>Hi ${escapeHtml(user.name || "there")},</p><p>Your password was changed successfully. If this was not you, contact support immediately.</p>`
  );
  return sendEmail({ to: user.email, subject, text, html, category: "transactional" });
}

async function sendSupportAcknowledgement({ to, name, reference }) {
  const subject = `We've received your inquiry — ${reference}`;
  const text = `Hello ${name},\n\nThank you for contacting ShopiLots.\nReference: ${reference}\nWe will reply to this email.\n\nShopiLots Support`;
  const html = wrapHtml(
    "We've received your inquiry",
    `<p>Hello ${escapeHtml(name)},</p><p>Reference: <strong>${escapeHtml(reference)}</strong></p><p>We will reply to this email address.</p>`
  );
  return sendEmail({ to, subject, text, html, category: "support" });
}

async function sendSupportAdminNotification({ name, email, message, reference }) {
  const text = `New support request ${reference}\nFrom: ${name} <${email}>\n\n${message}`;
  return sendAdminNotification({
    subject: `Support request ${reference}`,
    text,
  });
}

async function sendAdminNewRegistration(user) {
  const text = [
    "New customer registration",
    `Name: ${user.name || ""}`,
    `Email: ${user.email || ""}`,
    `Phone: ${user.phone || ""}`,
    `Date: ${user.createdAt || new Date().toISOString()}`,
  ].join("\n");
  return sendAdminNotification({ subject: `New customer ${user.email}`, text });
}

async function sendAdminNewOrder(order) {
  const a = order.address || {};
  const text = [
    `New paid order ${order.orderNumber}`,
    `Customer: ${a.fullName || ""}`,
    `Email: ${a.email || ""}`,
    `Phone: ${a.phone || ""}`,
    `Total: ${formatNaira(order.totalKobo)}`,
    `Shipping: ${formatNaira(order.shippingKobo)}`,
    `Items: ${(order.items || []).length}`,
    `Payment: ${order.status}`,
  ].join("\n");
  return sendAdminNotification({ subject: `New order ${order.orderNumber}`, text });
}

module.exports = {
  isConfigured,
  getConfigStatus,
  formatNaira,
  sendVerificationCodeEmail,
  sendWelcomeEmail,
  sendPasswordResetEmail,
  sendPasswordChangedEmail,
  sendSupportAcknowledgement,
  sendSupportAdminNotification,
  sendAdminNewRegistration,
  sendAdminNewOrder,
};
