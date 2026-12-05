const cron = require("node-cron");
const Product = require("../models/Product");
const cj = require("../services/cj");

async function syncCjProductStock(product) {
  const productSku = product.supplier?.productSku;
  if (!productSku) {
    console.warn(`Stock sync skipped for ${product._id}: CJ product SKU is missing`);
    return false;
  }

  const currentProduct = await cj.fetchProductBySku(productSku);
  const variant = currentProduct.variants.find(
    (item) =>
      item.vid === product.supplier.variantId ||
      item.variantSku === product.supplier.sku
  );
  product.stock = variant ? variant.stock : 0;
  if (variant) product.supplier.originCountryCode = variant.originCountryCode;
  product.variants = currentProduct.variants;
  product.syncedAt = new Date();
  await product.save();
  return true;
}

function startStockSyncJob() {
  cron.schedule("0 */6 * * *", async () => {
    console.log("[job] syncStock running");
    if (!process.env.CJ_API_KEY) {
      console.error("[job] syncStock skipped: CJ_API_KEY is not configured");
      return;
    }

    let updated = 0;
    let failed = 0;
    try {
      const cursor = Product.find({ "supplier.name": "CJ Dropshipping" }).cursor();
      for await (const product of cursor) {
        try {
          if (await syncCjProductStock(product)) updated++;
        } catch (error) {
          failed++;
          console.error(`[job] syncStock failed for ${product._id}:`, error.message);
        }
      }
      console.log(`[job] syncStock: updated ${updated} CJ products; ${failed} failed`);
    } catch (error) {
      console.error("[job] syncStock error:", error.message);
    }
  });
}

module.exports = { startStockSyncJob, syncCjProductStock };
