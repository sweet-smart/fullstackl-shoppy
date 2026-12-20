const cj = require("./cj");
const aliexpress = require("./aliexpress");
const jtlgo = require("./jtlgo");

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
  if (
    hostname === "1688.com" || hostname.endsWith(".1688.com") ||
    hostname === "taobao.com" || hostname.endsWith(".taobao.com") ||
    hostname === "tmall.com" || hostname.endsWith(".tmall.com")
  ) {
    return "JTLGO";
  }
  throw new Error("Only CJ Dropshipping, AliExpress, 1688, Taobao and Tmall product URLs are supported.");
}

async function importFromUrl(sourceUrl, options = {}) {
  let parsed;
  try { parsed = new URL(sourceUrl); } catch { throw new Error("Enter a valid supplier product URL."); }
  const host = parsed.hostname.toLowerCase();
  if (host === "1688.com" || host.endsWith(".1688.com") || host === "taobao.com" || host.endsWith(".taobao.com") || host === "tmall.com" || host.endsWith(".tmall.com")) {
    if (parsed.protocol !== "https:") throw new Error("Supplier product URLs must use HTTPS.");
    return jtlgo.importProduct(sourceUrl, options.destinationCountry);
  }
  const supplier = getSupplierForUrl(sourceUrl);
  if (supplier === "AliExpress") {
    return aliexpress.fetchProductFromUrl(sourceUrl);
  }
  if (supplier === "JTLGO") {
    return jtlgo.importProduct(sourceUrl, options.destinationCountry);
  }
  return cj.fetchProductFromUrl(sourceUrl);
}

module.exports = { getSupplierForUrl, importFromUrl };
