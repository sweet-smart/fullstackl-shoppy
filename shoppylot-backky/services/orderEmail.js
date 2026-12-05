const nodemailer = require("nodemailer");

function getTransportConfig() {
  const host = process.env.EMAIL_HOST;
  const user = process.env.EMAIL_USER;
  const pass = process.env.EMAIL_PASS;
  if (!host || !user || !pass) {
    throw new Error("Order email is not configured; set EMAIL_HOST, EMAIL_USER, and EMAIL_PASS");
  }

  const port = Number(process.env.EMAIL_PORT || 587);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("EMAIL_PORT must be a valid TCP port");
  }

  return {
    host,
    port,
    secure: process.env.EMAIL_SECURE
      ? process.env.EMAIL_SECURE.toLowerCase() === "true"
      : port === 465,
    auth: { user, pass },
  };
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character]);
}

function formatNaira(kobo) {
  return new Intl.NumberFormat("en-NG", {
    style: "currency",
    currency: "NGN",
    maximumFractionDigits: 2,
  }).format(Number(kobo || 0) / 100);
}

async function sendOrderConfirmation(email, order) {
  if (!email) throw new Error("Cannot send order confirmation without a customer email");

  const items = (order.items || []).map((item) => {
    const line = `${item.title || "Item"} × ${item.qty || 1} — ${formatNaira(
      Number(item.priceKobo || 0) * Number(item.qty || 1)
    )}`;
    return line;
  });
  const text = [
    `Thanks for your order, ${order.address?.fullName || "there"}!`,
    `Order ${order.orderNumber} has been paid.`,
    "",
    "Items:",
    ...items,
    "",
    `Total: ${formatNaira(order.totalKobo)}`,
    "",
    "Delivery address:",
    order.address?.fullName || "",
    order.address?.line1 || "",
    order.address?.line2 || "",
    [order.address?.city, order.address?.state, order.address?.country]
      .filter(Boolean)
      .join(", "),
    order.address?.phone || "",
  ].filter(Boolean).join("\n");

  const itemRows = (order.items || []).map((item) => (
    `<tr><td style="padding:8px 12px;border-bottom:1px solid #eee;">${escapeHtml(item.title || "Item")} × ${Number(item.qty || 1)}</td>` +
    `<td style="padding:8px 12px;border-bottom:1px solid #eee;text-align:right;">${escapeHtml(formatNaira(Number(item.priceKobo || 0) * Number(item.qty || 1)))}</td></tr>`
  )).join("");
  const address = [
    order.address?.fullName,
    order.address?.line1,
    order.address?.line2,
    [order.address?.city, order.address?.state, order.address?.country]
      .filter(Boolean)
      .join(", "),
    order.address?.phone,
  ].filter(Boolean).map(escapeHtml).join("<br>");
  const html = `<div style="font-family:Arial,sans-serif;color:#222;max-width:640px;margin:auto;">` +
    `<h1 style="font-size:22px;">Thanks for your order!</h1>` +
    `<p>Payment for order <strong>${escapeHtml(order.orderNumber)}</strong> is confirmed.</p>` +
    `<table style="width:100%;border-collapse:collapse;">${itemRows}` +
    `<tr><th style="padding:12px;text-align:left;">Total</th><th style="padding:12px;text-align:right;">${escapeHtml(formatNaira(order.totalKobo))}</th></tr></table>` +
    `<h2 style="font-size:16px;margin-top:24px;">Delivery address</h2><p>${address}</p>` +
    `<p>We’ll email you again when your order is updated.</p></div>`;

  const transporter = nodemailer.createTransport(getTransportConfig());
  return transporter.sendMail({
    from: process.env.EMAIL_FROM || process.env.EMAIL_USER,
    to: email,
    subject: `Order ${order.orderNumber} confirmed`,
    text,
    html,
  });
}

function getSecureTrackingUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" ? url.href : "";
  } catch {
    return "";
  }
}

async function sendTrackingUpdateEmail(email, order) {
  if (!email) throw new Error("Cannot send tracking update without a customer email");

  const status = String(order.status || "processing").replace(/_/g, " ");
  const tracking = order.tracking || {};
  const trackingUrl = getSecureTrackingUrl(tracking.url);
  const details = [
    `Order ${order.orderNumber} has a tracking update.`,
    `Status: ${status}`,
    tracking.carrier ? `Carrier: ${tracking.carrier}` : "",
    tracking.number ? `Tracking number: ${tracking.number}` : "",
    tracking.lastEvent ? `Latest update: ${tracking.lastEvent}` : "",
    trackingUrl ? `Track your order: ${trackingUrl}` : "",
  ].filter(Boolean);

  const htmlDetails = [
    `<p>Status: ${escapeHtml(status)}</p>`,
    tracking.carrier ? `<p>Carrier: ${escapeHtml(tracking.carrier)}</p>` : "",
    tracking.number ? `<p>Tracking number: ${escapeHtml(tracking.number)}</p>` : "",
    tracking.lastEvent ? `<p>Latest update: ${escapeHtml(tracking.lastEvent)}</p>` : "",
    trackingUrl
      ? `<p><a href="${escapeHtml(trackingUrl)}">Track your order</a></p>`
      : "",
  ].filter(Boolean).join("");
  const orderNumber = String(order.orderNumber || "").replace(/[\r\n]/g, "");
  const transporter = nodemailer.createTransport(getTransportConfig());

  return transporter.sendMail({
    from: process.env.EMAIL_FROM || process.env.EMAIL_USER,
    to: email,
    subject: `Tracking update for order ${orderNumber}`,
    text: details.join("\n"),
    html:
      `<div style="font-family:Arial,sans-serif;color:#222;max-width:640px;margin:auto;">` +
      `<h1 style="font-size:22px;">Your order is on its way</h1>` +
      `<p>Order <strong>${escapeHtml(orderNumber)}</strong> has a tracking update.</p>` +
      htmlDetails +
      `</div>`,
  });
}

module.exports = { sendOrderConfirmation, sendTrackingUpdateEmail };
