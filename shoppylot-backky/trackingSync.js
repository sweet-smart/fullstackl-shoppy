const Order = require("../models/Order");
const Message = require("../models/Message");

/**
 * Create an in-site tracking message for a user when order status / tracking changes.
 */
async function postTrackingMessage(order, { title, body, status }) {
  if (!order.userId) return null;
  return Message.create({
    userId: order.userId,
    orderId: order._id,
    orderNumber: order.orderNumber,
    type: "tracking",
    title: title || `Order ${order.orderNumber} update`,
    body:
      body ||
      `Status: ${status || order.status}.` +
        (order.tracking?.number
          ? ` Tracking: ${order.tracking.carrier || ""} ${order.tracking.number}`
          : ""),
    meta: {
      carrier: order.tracking?.carrier,
      trackingNumber: order.tracking?.number,
      supplierName: order.items?.[0]?.supplierName,
      status: status || order.status,
    },
    createdBy: "system",
  });
}

/**
 * Stub: in production, call supplier API for tracking then update order + message.
 */
async function syncOrderTracking(orderId) {
  const order = await Order.findById(orderId);
  if (!order) return null;
  // Placeholder – no live supplier tracking without API keys
  if (order.status === "paid" || order.status === "processing") {
    order.tracking = order.tracking || {};
    order.tracking.lastEvent = "Awaiting supplier dispatch";
    order.tracking.lastEventAt = new Date();
    await order.save();
    await postTrackingMessage(order, {
      title: "Processing",
      body: "Your order is being prepared with the supplier.",
      status: order.status,
    });
  }
  return order;
}

module.exports = { postTrackingMessage, syncOrderTracking };
