const cj = require("./cj");
const aliexpress = require("./aliexpress");

function getSupplierForUrl(sourceUrl) {
  let url;
  try {
    url = new URL(sourceUrl);
  } catch {
    throw new Error("Enter a valid supplier product URL.");
  }
  if (url.protocol !== "https:") {
    throw new Error("Supplier product URLs must use HTTPS.");
  }

  const hostname = url.hostname.toLowerCase();
  if (hostname === "aliexpress.com" || hostname.endsWith(".aliexpress.com") ||
      hostname === "aliexpress.us" || hostname.endsWith(".aliexpress.us")) {
    return "AliExpress";
  }
  if (hostname === "cjdropshipping.com" || hostname.endsWith(".cjdropshipping.com")) {
    return "CJ Dropshipping";
  }
  throw new Error("Only CJ Dropshipping and AliExpress product URLs are supported.");
}

async function importFromUrl(sourceUrl) {
  const supplier = getSupplierForUrl(sourceUrl);
  if (supplier === "AliExpress") {
    return aliexpress.fetchProductFromUrl(sourceUrl);
  }
  return cj.fetchProductFromUrl(sourceUrl);
}

module.exports = { getSupplierForUrl, importFromUrl };
