const test = require("node:test");
const assert = require("node:assert/strict");
const { normalizeProduct } = require("./jtlgo");

test("normalizes a JTLGO product and preserves orderable variant identifiers", () => {
  const product = normalizeProduct({
    id: "product-123",
    title: "Test item",
    status: "ready",
    sellable: true,
    images: ["https://cdn.example.com/item.jpg"],
    variants: [{
      sku: "JTL-123-456",
      sku_id: "456",
      name: "Black / Large",
      stock: 12,
      cost: { available: true, goods: { amount: "4.20", currency: "USD" }, landed_cost: { amount: "9.50", currency: "USD" } },
      attributes: [{ name: "Colour", value: "Black" }, { name: "Size", value: "L" }],
    }],
  }, "https://detail.1688.com/offer/123.html", "NG");
  assert.equal(product.supplier.name, "JTLGO");
  assert.equal(product.supplier.productId, "product-123");
  assert.equal(product.variants[0].supplierVariantId, "456");
  assert.equal(product.variants[0].variantSku, "JTL-123-456");
  assert.equal(product.variants[0].supplierCost, 9.5);
  assert.equal(product.variants[0].stock, 12);
  assert.equal(product.imageUrls.length, 1);
});
