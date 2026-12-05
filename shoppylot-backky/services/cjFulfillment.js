const Order = require("../models/Order");
const User = require("../models/User");
const cj = require("./cj");
const { postTrackingMessage } = require("./trackingSync");

async function submitPaidOrder(orderId, { retryFailed = false } = {}) {
  const allowedStatuses = retryFailed
    ? ["not_submitted", "failed"]
    : ["not_submitted"];
  const order = await Order.findOneAndUpdate(
    {
      _id: orderId,
      status: { $in: ["paid", "processing"] },
      "cjFulfillment.status": { $in: allowedStatuses },
    },
    {
      $set: {
        "cjFulfillment.status": "submitting",
        "cjFulfillment.attemptedAt": new Date(),
        "cjFulfillment.lastError": "",
      },
    },
    { new: true }
  );
  if (!order) return Order.findById(orderId);

  if (!order.items?.some((item) => item.supplierName === "CJ Dropshipping")) {
    order.cjFulfillment.status = "skipped";
    await order.save();
    return order;
  }

  let result;
  try {
    const customer = await User.findById(order.userId).select("email");
    result = await cj.createPaidOrder(order, customer?.email);
  } catch (error) {
    order.cjFulfillment.status = "failed";
    order.cjFulfillment.lastError = String(error.message || "CJ order submission failed").slice(0, 500);
    await order.save();
    console.error(`CJ order submission failed for ${order.orderNumber}:`, error.message);
    await postTrackingMessage(order, {
      title: "Supplier submission needs attention",
      body: `Payment is confirmed for order ${order.orderNumber}. We are resolving a supplier submission issue.`,
      status: order.status,
    });
    return order;
  }

  order.supplierOrderRef = result.supplierOrderId;
  order.cjFulfillment.status = "submitted";
  order.cjFulfillment.supplierOrderNumber = result.supplierOrderNumber;
  order.cjFulfillment.logisticName = result.logisticName;
  order.cjFulfillment.submittedAt = new Date();
  order.cjFulfillment.lastError = "";
  order.status = "processing";
  await order.save();
  try {
    await postTrackingMessage(order, {
      title: "Order submitted to CJ Dropshipping",
      body: `Order ${order.orderNumber} has been submitted to CJ Dropshipping for fulfilment.`,
      status: order.status,
    });
  } catch (error) {
    console.error(`CJ submission tracking message failed for ${order.orderNumber}:`, error.message);
  }
  return order;
}

module.exports = { submitPaidOrder };
