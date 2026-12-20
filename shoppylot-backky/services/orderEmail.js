const { sendEmail, escapeHtml, isConfigured } = require("./mailer");

function formatNaira(kobo) {
  return new Intl.NumberFormat("en-NG", {
    style: "currency",
    currency: "NGN",
    maximumFractionDigits: 2,
  }).format(Number(kobo || 0) / 100);
}

function statusHeadline(status) {
  const s = String(status || "").toLowerCase();
  if (s === "paid") return "Payment received — we’re preparing your order";
  if (s === "processing") return "Your order is being processed";
  if (s === "shipped") return "Your order has shipped";
  if (s === "out_for_delivery") return "Your order is out for delivery";
  if (s === "delivered") return "Your order has been delivered";
  if (s === "cancelled") return "Your order was cancelled";
  if (s === "refunded") return "A refund was processed for your order";
  return "Update on your ShopiLots order";
}

function statusBody(status) {
  const s = String(status || "").toLowerCase();
  if (s === "paid") {
    return "We’ve confirmed your payment and your order is now in our fulfilment queue.";
  }
  if (s === "processing") {
    return "Your items are being prepared at the warehouse. We’ll notify you when they ship.";
  }
  if (s === "shipped") {
    return "Great news — your package is on the way. Tracking details are below when available.";
  }
  if (s === "out_for_delivery") {
    return "Your package is out for delivery and should reach you soon.";
  }
  if (s === "delivered") {
    return "Your package was marked as delivered. We hope you love your purchase!";
  }
  if (s === "cancelled") {
    return "This order was cancelled. Contact support if you did not expect this.";
  }
  if (s === "refunded") {
    return "A refund for this order has been processed. It may take a few business days to appear.";
  }
  return "Here is the latest progress on your order.";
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
    "",
    "We’ll email you as your order moves through processing, shipping, and delivery.",
  ]
    .filter((line) => line !== undefined)
    .join("\n");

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
    )}</strong> is paid and we’re preparing it.</p>` +
    `<table style="width:100%;border-collapse:collapse;">${itemRows}</table>` +
    `<p><strong>Shipping:</strong> ${escapeHtml(formatNaira(order.shippingKobo))}<br>` +
    `<strong>Total:</strong> ${escapeHtml(formatNaira(order.totalKobo))}</p>` +
    `<h2 style="font-size:16px;margin-top:24px;">Delivery address</h2><p>${address}</p>` +
    `<p>We’ll email you again when your order is processed, shipped, and out for delivery.</p></div>`;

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

  const status = String(order.status || "processing");
  const headline = statusHeadline(status);
  const body = statusBody(status);
  const tracking = order.tracking || {};
  const trackingUrl = getSecureTrackingUrl(tracking.url);
  const statusLabel = status.replace(/_/g, " ");
  const orderNumber = String(order.orderNumber || "").replace(/[\r\n]/g, "");

  const details = [
    `Order ${orderNumber}`,
    headline,
    body,
    `Status: ${statusLabel}`,
    tracking.carrier ? `Carrier: ${tracking.carrier}` : "",
    tracking.number ? `Tracking number: ${tracking.number}` : "",
    tracking.lastEvent ? `Latest update: ${tracking.lastEvent}` : "",
    trackingUrl ? `Track your order: ${trackingUrl}` : "",
    "",
    "Thank you for shopping with ShopiLots.",
  ].filter(Boolean);

  const htmlDetails = [
    `<p>${escapeHtml(body)}</p>`,
    `<p><strong>Status:</strong> ${escapeHtml(statusLabel)}</p>`,
    tracking.carrier ? `<p><strong>Carrier:</strong> ${escapeHtml(tracking.carrier)}</p>` : "",
    tracking.number ? `<p><strong>Tracking number:</strong> ${escapeHtml(tracking.number)}</p>` : "",
    tracking.lastEvent ? `<p><strong>Latest update:</strong> ${escapeHtml(tracking.lastEvent)}</p>` : "",
    trackingUrl
      ? `<p><a href="${escapeHtml(trackingUrl)}" style="display:inline-block;background:#e6007e;color:#fff;padding:10px 16px;border-radius:8px;text-decoration:none;">Track package</a></p>`
      : "",
  ]
    .filter(Boolean)
    .join("");

  return sendEmail({
    to: email,
    subject: `${headline} (${orderNumber})`,
    text: details.join("\n"),
    html:
      `<div style="font-family:Arial,sans-serif;color:#222;max-width:640px;margin:auto;">` +
      `<div style="border-bottom:3px solid #e6007e;padding-bottom:12px;"><strong style="color:#e6007e;">ShopiLots</strong></div>` +
      `<h1 style="font-size:22px;">${escapeHtml(headline)}</h1>` +
      `<p>Order <strong>${escapeHtml(orderNumber)}</strong></p>` +
      htmlDetails +
      `<p style="margin-top:24px;font-size:13px;color:#666;">You’re receiving this because you placed an order on ShopiLots.</p></div>`,
    category: "transactional",
  });
}

module.exports = { sendOrderConfirmation, sendTrackingUpdateEmail, isConfigured, statusHeadline };
