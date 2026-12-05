const cron = require("node-cron");
const Product = require("../models/Product");

/**
 * Daily placeholder: mark products whose image may need re-check.
 * Extend with real supplier stock API when keys are available.
 */
function startStockSyncJob() {
  cron.schedule("0 3 * * *", async () => {
    console.log("[job] syncStock running");
    try {
      const count = await Product.countDocuments({ status: "active" });
      console.log(`[job] syncStock: ${count} active products (stub – no remote stock call)`);
    } catch (err) {
      console.error("[job] syncStock error", err.message);
    }
  });
}

module.exports = { startStockSyncJob };
