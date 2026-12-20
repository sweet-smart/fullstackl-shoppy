const { sendEmail, escapeHtml, isConfigured } = require("./mailer");

function formatNaira(kobo) {
  return new Intl.NumberFormat("en-NG", {
    style: "currency",
    currency: "NGN",
    maximumFractionDigits: 2,
  }).format(Number(kobo || 0) / 100);
}

async function sendOrderConfirmation(email, order) {
  if (!email) throw new Error("Cannot send order confirmation without a customer email");
  if (!isConfigured()) {
    console.warn("[orderEmail] SMTP not configured; skip order confirmation");
    return { skipped: true };
  }

  const items = (order.items || []).map((item) => {
    return `${item.title || "Item"} × ${item.qty || 1} — ${formatNaira(
      Number(item.priceKobo || 0) * Number(item.qty || 1)
    )}`;
  });
  const text = [
    `Thanks for your order, ${order.address?.fullName || "there"}!`,
    `Order ${order.orderNumber} has been paid.`,
    "",
    "Items:",
    ...items,
    "",
    `Shipping: ${formatNaira(order.shippingKobo)}`,
    `Total: ${formatNaira(order.totalKobo)}`,
    "",
    "Delivery address:",
    order.address?.fullName || "",
    order.address?.line1 || "",
    order.address?.line2 || "",
    [order.address?.city, order.address?.state, order.address?.country].filter(Boolean).join(", "),
    order.address?.phone || "",
    order.address?.email || "",
  ].filter((line) => line !== undefined).join("\n");

  const itemRows = (order.items || [])
    .map(
      (item) =>
        `<tr><td style="padding:8px 12px;border-bottom:1px solid #eee;">${escapeHtml(item.title || "Item")} × ${Number(item.qty || 1)}</td>` +
        `<td style="padding:8px 12px;border-bottom:1px solid #eee;text-align:right;">${escapeHtml(
          formatNaira(Number(item.priceKobo || 0) * Number(item.qty || 1))
        )}</td></tr>`
    )
    .join("");
  const address = [
    order.address?.fullName,
    order.address?.line1,
    order.address?.line2,
    [order.address?.city, order.address?.state, order.address?.country].filter(Boolean).join(", "),
    order.address?.phone,
    order.address?.email,
  ]
    .filter(Boolean)
    .map((line) => escapeHtml(line))
    .join("<br>");

  const html =
    `<div style="font-family:Arial,sans-serif;color:#222;max-width:640px;margin:auto;">` +
    `<div style="border-bottom:3px solid #e6007e;padding-bottom:12px;"><strong style="color:#e6007e;font-size:20px;">ShopiLots</strong></div>` +
    `<h1 style="font-size:22px;">Order confirmed</h1>` +
    `<p>Thanks ${escapeHtml(order.address?.fullName || "there")}. Order <strong>${escapeHtml(
      order.orderNumber
    )}</strong> is paid.</p>` +
    `<table style="width:100%;border-collapse:collapse;">${itemRows}</table>` +
    `<p><strong>Shipping:</strong> ${escapeHtml(formatNaira(order.shippingKobo))}<br>` +
    `<strong>Total:</strong> ${escapeHtml(formatNaira(order.totalKobo))}</p>` +
    `<h2 style="font-size:16px;margin-top:24px;">Delivery address</h2><p>${address}</p>` +
    `<p>We will email you when your order is updated.</p></div>`;

  return sendEmail({
    to: email,
    subject: `Order ${order.orderNumber} confirmed`,
    text,
    html,
    category: "transactional",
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
  if (!isConfigured()) {
    console.warn("[orderEmail] SMTP not configured; skip tracking email");
    return { skipped: true };
  }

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
    trackingUrl ? `<p><a href="${escapeHtml(trackingUrl)}">Track your order</a></p>` : "",
  ]
    .filter(Boolean)
    .join("");
  const orderNumber = String(order.orderNumber || "").replace(/[\r\n]/g, "");

  return sendEmail({
    to: email,
    subject: `Tracking update for order ${orderNumber}`,
    text: details.join("\n"),
    html:
      `<div style="font-family:Arial,sans-serif;color:#222;max-width:640px;margin:auto;">` +
      `<div style="border-bottom:3px solid #e6007e;padding-bottom:12px;"><strong style="color:#e6007e;">ShopiLots</strong></div>` +
      `<h1 style="font-size:22px;">Your order is on its way</h1>` +
      `<p>Order <strong>${escapeHtml(orderNumber)}</strong> has a tracking update.</p>` +
      htmlDetails +
      `</div>`,
    category: "transactional",
  });
}

module.exports = { sendOrderConfirmation, sendTrackingUpdateEmail, isConfigured };
