const cj = require("./cj");

/**
 * Detect supplier from URL and fetch product + image URLs only.
 */
async function importFromUrl(sourceUrl) {
  const url = (sourceUrl || "").trim();
  if (!url.startsWith("http")) {
    throw new Error("URL must start with http/https");
  }
  if (/aliexpress\.com/i.test(url)) {
    return aliexpress.fetchProductFromUrl(url);
  }
  if (/alibaba\.com/i.test(url)) {
    return alibaba.fetchProductFromUrl(url);
  }
  if (/cjdropshipping|cj/i.test(url)) {
    return cj.fetchProductFromUrl(url);
  }
  // Generic: try AliExpress-style OG parse via alibaba cheerio path fallback
  throw new Error("Unsupported supplier URL. Use AliExpress, Alibaba, or CJ links.");
}

module.exports = { importFromUrl };
