const assert = require("node:assert/strict");
const { test } = require("node:test");
const { getSupplierForUrl } = require("./supplierConnector");

test("supplier URL detection recognizes the supported providers", () => {
  assert.equal(
    getSupplierForUrl("https://www.aliexpress.com/item/1000001.html"),
    "AliExpress"
  );
  assert.equal(
    getSupplierForUrl("https://www.cjdropshipping.com/product/example.html"),
    "CJ Dropshipping"
  );
});

test("supplier URL detection rejects unsupported and insecure URLs", () => {
  assert.throws(
    () => getSupplierForUrl("https://aliexpress.com.example.org/item/1"),
    /Only CJ Dropshipping and AliExpress/
  );
  assert.throws(
    () => getSupplierForUrl("http://www.aliexpress.com/item/1"),
    /must use HTTPS/
  );
});
