const crypto = require("crypto");
const mongoose = require("mongoose");

const hash = (t) => crypto.createHash("sha256").update(String(t)).digest("hex");

/** The single rule for who may review: paid, not cancelled/refunded, and this item delivered. */
function isDelivered(order, index) {
  const item = order && order.items && order.items[index];
  if (!item || !item.productId || order.paymentStatus !== "paid") return false;
  if ([order.status, order.fulfilmentStage].some((s) => s === "cancelled" || s === "refunded")) return false;
  if (item.deliveredAt || order.status === "delivered" || order.fulfilmentStage === "delivered") return true;
  const parcels = (order.shipments || []).filter((s) => item.supplierName && s.supplierName === item.supplierName);
  return parcels.length > 0 && parcels.every((s) => s.status === "delivered");
}

/** Creates one invitation per newly delivered item and emails it. Safe to call repeatedly. */
async function notifyDelivered(orderId) {
  if (mongoose.connection.readyState !== 1) return;
  const Order = require("../models/Order");
  const Invite = require("../models/ReviewInvite");
  const order = await Order.findById(orderId).lean();
  if (!order) return;
  for (let i = 0; i < order.items.length; i++) {
    if (!isDelivered(order, i)) continue;
    const token = crypto.randomBytes(32).toString("hex");
    try {
      await Invite.create({ orderId, orderItem: i, userId: order.userId || null, tokenHash: hash(token), expiresAt: new Date(Date.now() + 30 * 864e5) });
    } catch (err) {
      if (err.code === 11000) continue;
      throw err;
    }
    const to = order.address && order.address.email;
    if (!to) continue;
    const site = String(process.env.CLIENT_URL || "https://shopilot.sale").split(",")[0].replace(/\/$/, "");
    const link = `${site}/pages/reviews.html` + (order.userId ? `?order=${orderId}&item=${i}` : `?token=${token}`);
    const text = "Your order has been delivered! We would love to hear about your experience. Share your product rating, feedback and photographs with other ShopiLots customers.";
    const { sendEmail } = require("./mailer");
    await sendEmail({ to, subject: "Review your ShopiLots purchase", text: `${text}\n\n${link}`, html: `<p>${text}</p><p><a href="${link}">Review product</a></p>` })
      .catch((e) => console.error("Review invitation email failed:", e.message));
  }
}

module.exports = { hash, isDelivered, notifyDelivered };
