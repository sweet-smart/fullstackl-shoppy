const cron = require("node-cron");
const Order = require("../models/Order");
const {
  syncOrderTracking,
  retryPendingTrackingEmails,
} = require("../services/trackingSync");

function startTrackingSyncJob() {
  // Every 2 hours
  cron.schedule("0 */2 * * *", async () => {
    console.log("[job] syncTracking running");
    try {
      const open = await Order.find({
        status: { $in: ["paid", "processing", "shipped", "out_for_delivery"] },
      }).limit(50);
      for (const o of open) {
        try {
          await syncOrderTracking(o._id);
        } catch (err) {
          console.error(`[job] syncTracking failed for ${o.orderNumber}:`, err.message);
        }
      }
      await retryPendingTrackingEmails();
      console.log(`[job] syncTracking: processed ${open.length} orders`);
    } catch (err) {
      console.error("[job] syncTracking error", err.message);
    }
  });
}

module.exports = { startTrackingSyncJob };
