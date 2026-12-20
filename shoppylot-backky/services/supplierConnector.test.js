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
  assert.equal(getSupplierForUrl("https://detail.1688.com/offer/123.html"), "JTLGO");
  assert.equal(getSupplierForUrl("https://item.taobao.com/item.htm?id=123"), "JTLGO");
  assert.equal(getSupplierForUrl("https://detail.tmall.com/item.htm?id=123"), "JTLGO");
});

test("supplier URL detection rejects unsupported and insecure URLs", () => {
  assert.throws(
    () => getSupplierForUrl("https://aliexpress.com.example.org/item/1"),
    /Only CJ Dropshipping, AliExpress, 1688, Taobao and Tmall/
  );
  assert.throws(
    () => getSupplierForUrl("http://www.aliexpress.com/item/1"),
    /must use HTTPS/
  );
});
