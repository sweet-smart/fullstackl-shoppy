const test = require("node:test");
const assert = require("node:assert/strict");
const { selectProductOption } = require("./productSelection");

const product = {
  priceKobo: 250000,
  stock: 20,
  supplier: { sku: "BASE", variantId: "base-variant" },
  variants: [
    {
      shopilotsVariantId: "shop-option-1",
      supplierVariantId: "supplier-option-1",
      variantSku: "SKU-1",
      variantName: "Black / Small",
      priceKobo: 300000,
      stock: 2,
      isAvailable: true,
      attributes: { Colour: "Black", Size: "Small" },
    },
    {
      shopilotsVariantId: "shop-option-2",
      supplierVariantId: "supplier-option-2",
      variantSku: "SKU-2",
      priceKobo: 350000,
      stock: 0,
      isAvailable: false,
    },
  ],
};

test("variant checkout uses the selected internal option's price and supplier identifiers", () => {
  const selected = selectProductOption(product, "shop-option-1", 2);
  assert.equal(selected.priceKobo, 300000);
  assert.equal(selected.stock, 2);
  assert.equal(selected.supplierSku, "SKU-1");
  assert.equal(selected.supplierVariantId, "supplier-option-1");
  assert.deepEqual(selected.variantAttributes, { Colour: "Black", Size: "Small" });
});

test("variant checkout requires a valid and available selection with sufficient stock", () => {
  assert.throws(
    () => selectProductOption(product, "", 1),
    { status: 409, message: "Choose a valid product option before continuing." }
  );
  assert.throws(
    () => selectProductOption(product, "shop-option-2", 1),
    { status: 409, message: "This product option is no longer available." }
  );
  assert.throws(
    () => selectProductOption(product, "shop-option-1", 3),
    { status: 409, message: "There is not enough stock for this product option." }
  );
});

test("legacy supplier variant IDs resolve without using the product-level price", () => {
  const selected = selectProductOption(product, "supplier-option-1", 1);
  assert.equal(selected.variant.shopilotsVariantId, "shop-option-1");
  assert.equal(selected.priceKobo, 300000);
});

test("products without options retain product-level pricing and inventory", () => {
  const selected = selectProductOption({
    priceKobo: 125000,
    stock: 4,
    supplier: { sku: "ONE-SKU", variantId: "ONE-ID" },
  }, "", 3);
  assert.equal(selected.priceKobo, 125000);
  assert.equal(selected.stock, 4);
  assert.equal(selected.supplierSku, "ONE-SKU");
});
