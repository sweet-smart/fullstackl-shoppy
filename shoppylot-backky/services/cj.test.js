const assert = require("node:assert/strict");
const { test } = require("node:test");
const axios = require("axios");
const {
  normalizeProduct,
  parseCjProductUrl,
  fetchProductBySku,
  createPaidOrder,
} = require("./cj");

test("CJ product URLs resolve by SKU or product ID", () => {
  assert.deepEqual(
    parseCjProductUrl("https://cjdropshipping.com/product/CJNSSYWY01847.html"),
    { type: "sku", value: "CJNSSYWY01847" }
  );
  assert.deepEqual(
    parseCjProductUrl(
      "https://cjdropshipping.com/product/sample-p-000B9312-456A-4D31-94BD-B083E2A198E8.html"
    ),
    { type: "pid", value: "000B9312-456A-4D31-94BD-B083E2A198E8" }
  );
});

test("CJ product URLs reject non-CJ hosts and insecure transport", () => {
  assert.throws(
    () => parseCjProductUrl("https://cjdropshipping.com.attacker.test/item/CJ123456"),
    /cjdropshipping\.com/
  );
  assert.throws(
    () => parseCjProductUrl("http://cjdropshipping.com/product/CJ123456"),
    /secure product URL/
  );
});

test("CJ product normalization keeps all secure images and supplier product IDs", () => {
  const imageSet = Array.from(
    { length: 14 },
    (_, index) => `https://images.example/product-${index}.jpg`
  );
  imageSet.push(imageSet[0]);
  const product = normalizeProduct({
    productId: "cj-product-123",
    productNameEn: "Sample product",
    productSku: "CJ123456",
    productImageSet: [...imageSet, "http://insecure.example/image.jpg"],
    variants: [{
      vid: "cj-variant-456",
      variantSku: "CJ123456-BLACK",
      variantStock: 3,
      variantImage: "https://images.example/variant.jpg",
    }],
    sellPrice: "12.34",
  });

  assert.equal(product.title, "Sample product");
  assert.equal(product.supplier.productId, "cj-product-123");
  assert.equal(product.imageUrls.length, 15);
  assert.equal(product.imageUrls.at(-1), "https://images.example/variant.jpg");
  assert.equal(product.priceUsd, 12.34);
  assert.equal(product.supplier.sku, "CJ123456-BLACK");
  assert.equal(product.supplier.variantId, "cj-variant-456");
});

test("CJ product normalization rejects using a SKU as a product ID", () => {
  assert.throws(
    () => normalizeProduct({
      productNameEn: "Sample product",
      productSku: "CJ123456",
      productImageSet: ["https://images.example/main.jpg"],
    }),
    /supplier product ID/
  );
});

test("CJ product normalization keeps purchasable variants and their inventory origin", () => {
  const product = normalizeProduct({
    productId: "cj-variant-product",
    productNameEn: "Variant product",
    productSku: "CJ123456",
    productImageSet: ["https://images.example/main.jpg"],
    variants: [
      {
        vid: "variant-id",
        variantSku: "CJ123456-BLACK",
        variantNameEn: "Black",
        inventories: [{ countryCode: "US", totalInventory: 12 }],
      },
      {
        vid: "out-of-stock-id",
        variantSku: "CJ123456-WHITE",
        inventories: [{ countryCode: "CN", totalInventory: 0 }],
      },
    ],
  });

  assert.equal(product.supplier.sku, "CJ123456-BLACK");
  assert.equal(product.supplier.variantId, "variant-id");
  assert.equal(product.supplier.originCountryCode, "US");
  assert.equal(product.variants.length, 2);
  assert.equal(product.variants[0].stock, 12);
  assert.equal(product.variants[1].stock, 0);

  const inventoryOverridesReportedZero = normalizeProduct({
    productId: "cj-inventory-product",
    productNameEn: "Inventory-backed product",
    productSku: "CJ654321",
    productImageSet: ["https://images.example/inventory-backed.jpg"],
    variants: [{
      vid: "inventory-variant-id",
      variantSku: "CJ654321-BLACK",
      variantStock: 0,
      stock: 0,
      inventories: [{ countryCode: "CN", totalInventory: 8 }],
    }],
  });
  assert.equal(inventoryOverridesReportedZero.variants[0].stock, 8);
  assert.equal(inventoryOverridesReportedZero.supplier.variantId, "inventory-variant-id");

  const unavailableVariant = normalizeProduct({
    productId: "cj-unavailable-product",
    productNameEn: "Unavailable product",
    productSku: "CJ987654",
    productImageSet: ["https://images.example/unavailable.jpg"],
    stock: 100,
    variants: [{
      vid: "unavailable-variant-id",
      variantSku: "CJ987654-BLACK",
      variantStock: 0,
      inventories: [{ countryCode: "CN", totalInventory: 0 }],
    }],
  });
  assert.equal(unavailableVariant.variants[0].stock, 0);
  assert.equal(unavailableVariant.supplier.variantId, "");
  assert.throws(() => normalizeProduct({ productSku: "CJ123456" }), /secure product images/);
});

test("CJ SKU lookup authenticates and requests product details", async () => {
  const originalPost = axios.post;
  const originalGet = axios.get;
  const originalApiKey = process.env.CJ_API_KEY;
  let tokenRequestCount = 0;
  let productRequestCount = 0;
  process.env.CJ_API_KEY = "test-api-key";
  axios.post = async (url, body) => {
    tokenRequestCount++;
    assert.match(url, /\/authentication\/getAccessToken$/);
    assert.deepEqual(body, { apiKey: "test-api-key" });
    return {
      data: {
        code: 200,
        data: {
          accessToken: "test-access-token",
          accessTokenExpiryDate: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
          refreshToken: "test-refresh-token",
          refreshTokenExpiryDate: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
        },
      },
    };
  };
  axios.get = async (url, options) => {
    productRequestCount++;
    assert.match(url, /\/product\/query$/);
    assert.deepEqual(options.params, { productSku: "CJ123456" });
    assert.equal(options.headers["CJ-Access-Token"], "test-access-token");
    return {
      data: {
        code: 200,
        result: true,
        data: {
          productId: "cj-product-api-123",
          productNameEn: "Imported CJ item",
          productSku: "CJ123456",
          productImageSet: ["https://images.example/cj-item.jpg"],
        },
      },
    };
  };

  try {
    const product = await fetchProductBySku("CJ123456");
    assert.equal(product.title, "Imported CJ item");
    assert.deepEqual(product.imageUrls, ["https://images.example/cj-item.jpg"]);
    assert.equal(tokenRequestCount, 1);
    assert.equal(productRequestCount, 1);
  } finally {
    axios.post = originalPost;
    axios.get = originalGet;
    if (originalApiKey === undefined) delete process.env.CJ_API_KEY;
    else process.env.CJ_API_KEY = originalApiKey;
  }
});

test("paid CJ order quotes freight and submits a balance-paid order", async () => {
  const originalPost = axios.post;
  const originalApiKey = process.env.CJ_API_KEY;
  const requests = [];
  process.env.CJ_API_KEY = "test-api-key";
  axios.post = async (url, body, options) => {
    requests.push({ url, body, options });
    if (url.endsWith("/authentication/getAccessToken")) {
      return {
        data: {
          code: 200,
          data: {
            accessToken: "test-access-token",
            accessTokenExpiryDate: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
          },
        },
      };
    }
    if (url.endsWith("/logistic/freightCalculate")) {
      return {
        data: { code: 200, result: true, data: [{ logisticName: "CJPacket", logisticPrice: 3.2 }] },
      };
    }
    if (url.endsWith("/shopping/order/createOrderV2")) {
      return {
        data: { code: 200, result: true, data: { orderId: "cj-order-id", orderNumber: "SL12345" } },
      };
    }
    throw new Error("Unexpected CJ API request");
  };

  try {
    const result = await createPaidOrder({
      orderNumber: "SL12345",
      address: {
        country: "NG",
        state: "Lagos",
        city: "Lagos",
        fullName: "Shopper",
        phone: "08000000000",
        line1: "Example address",
      },
      items: [{
        supplierName: "CJ Dropshipping",
        supplierSku: "CJ123456-BLACK",
        supplierVariantId: "variant-id",
        supplierOriginCountryCode: "CN",
        qty: 1,
      }],
    }, "customer@example.com");

    assert.equal(result.supplierOrderId, "cj-order-id");
    const freightRequest = requests.find((request) => request.url.endsWith("/logistic/freightCalculate"));
    assert.deepEqual(freightRequest.body.products, [{ vid: "variant-id", quantity: 1 }]);
    const createRequest = requests.find((request) => request.url.endsWith("/shopping/order/createOrderV2"));
    assert.equal(createRequest.body.payType, 2);
    assert.equal(createRequest.body.logisticName, "CJPacket");
    assert.equal(createRequest.body.shippingCountry, "Nigeria");
    assert.deepEqual(createRequest.body.products, [{
      vid: "variant-id",
      sku: "CJ123456-BLACK",
      quantity: 1,
    }]);
  } finally {
    axios.post = originalPost;
    if (originalApiKey === undefined) delete process.env.CJ_API_KEY;
    else process.env.CJ_API_KEY = originalApiKey;
  }
});

test("CJ product normalization accepts JSON-encoded image sets", () => {
  const product = normalizeProduct({
    productNameEn: "Encoded image product",
    productSku: "CJENCODED1",
    productImageSet: JSON.stringify([
      "https://images.example/one.jpg",
      "https://images.example/two.jpg",
    ]),
  });
  assert.deepEqual(product.imageUrls, [
    "https://images.example/one.jpg",
    "https://images.example/two.jpg",
  ]);
});
