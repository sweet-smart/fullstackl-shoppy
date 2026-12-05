const cron = require("node-cron");
const Order = require("../models/Order");
const { syncOrderTracking } = require("../services/trackingSync");

function startTrackingSyncJob() {
  // Every 2 hours
  cron.schedule("0 */2 * * *", async () => {
    console.log("[job] syncTracking running");
    try {
      const open = await Order.find({
        status: { $in: ["paid", "processing", "shipped"] },
      }).limit(50);
      for (const o of open) {
        await syncOrderTracking(o._id);
      }
      console.log(`[job] syncTracking: processed ${open.length} orders`);
    } catch (err) {
      console.error("[job] syncTracking error", err.message);
    }
  });
}

module.exports = { startTrackingSyncJob };
