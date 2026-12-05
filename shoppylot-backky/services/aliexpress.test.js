const assert = require("node:assert/strict");
const { createHmac } = require("node:crypto");
const { test } = require("node:test");
const axios = require("axios");
const {
  API_URL,
  extractProductId,
  fetchProductFromUrl,
  normalizeProductResponse,
  signParameters,
} = require("./aliexpress");

const sourceUrl = "https://www.aliexpress.com/item/1005001234567890.html";

test("AliExpress URLs yield the supplier product ID without fabricating one", () => {
  assert.equal(extractProductId(sourceUrl), "1005001234567890");
  assert.equal(
    extractProductId("https://www.aliexpress.com/item.html?product_id=123456"),
    "123456"
  );
  assert.throws(
    () => extractProductId("https://www.aliexpress.com/item/no-id.html"),
    /numeric AliExpress product ID/
  );
});

test("AliExpress Open Platform requests use a sorted HMAC-SHA256 signature", () => {
  const parameters = { method: "product.get", app_key: "test-key", product_id: "123" };
  const expected = createHmac("sha256", "test-secret")
    .update("app_keytest-keymethodproduct.getproduct_id123")
    .digest("hex")
    .toUpperCase();
  assert.equal(signParameters(parameters, "test-secret"), expected);
});

test("AliExpress product responses preserve supplier variants and attributes", () => {
  const sourceImages = Array.from(
    { length: 22 },
    (_, index) => `https://img.example/jeans-${index}.jpg`
  );
  const product = normalizeProductResponse({
    aliexpress_ds_product_get_response: {
      result: {
        ae_item_base_info_dto: {
          subject: "Denim jeans",
          currency_code: "USD",
          detail: "<p>Supplier-provided description</p>",
        },
        ae_multimedia_info_dto: {
          image_urls: sourceImages,
        },
        ae_item_properties: [{
          attr_name_id: "14",
          attr_name: "Colour",
          ae_item_property_value: [{
            attr_value_id: "100",
            attr_value: "Blue",
          }],
        }],
        ae_item_sku_info_dtos: {
          ae_item_sku_info_d_t_o: [{
            sku_id: "supplier-variant-1",
            sku_code: "JEANS-BLUE",
            sku_attr: "14:100",
            sku_price: "12.40",
            sku_available_stock: "7",
            sku_image: "https://img.example/jeans-blue-variant.jpg",
          }],
        },
      },
    },
  }, "1005001234567890", sourceUrl);

  assert.equal(product.title, "Denim jeans");
  assert.equal(product.description, "Supplier-provided description");
  assert.equal(product.supplier.productId, "1005001234567890");
  assert.equal(product.variants.length, 1);
  assert.equal(product.variants[0].supplierVariantId, "supplier-variant-1");
  assert.equal(product.variants[0].variantSku, "JEANS-BLUE");
  assert.equal(product.variants[0].attributes.Colour, "Blue");
  assert.equal(product.variants[0].supplierCost, 12.4);
  assert.equal(product.variants[0].stock, 7);
  assert.equal(product.variants[0].inventoryKnown, true);
  assert.equal(product.imageUrls.length, 23);
  assert.equal(product.imageUrls.at(-1), "https://img.example/jeans-blue-variant.jpg");
});

test("AliExpress variants without an actual sku_id are not marked purchasable", () => {
  const product = normalizeProductResponse({
    result: {
      ae_item_base_info_dto: { subject: "Unidentified variant" },
      ae_multimedia_info_dto: { image_urls: ["https://img.example/item.jpg"] },
      ae_item_sku_info_dtos: [{
        sku_code: "SKU-WITHOUT-ID",
        sku_available_stock: "12",
      }],
    },
  }, "1005001234567890", sourceUrl);

  assert.equal(product.variants[0].supplierVariantId, "");
  assert.equal(product.variants[0].isAvailable, false);
});

test("AliExpress import calls the authorized Open Platform API with server credentials", async () => {
  const originalPost = axios.post;
  const envKeys = [
    "ALIEXPRESS_APP_KEY",
    "ALIEXPRESS_APP_SECRET",
    "ALIEXPRESS_ACCESS_TOKEN",
  ];
  const originalEnv = Object.fromEntries(envKeys.map((key) => [key, process.env[key]]));
  const originalNow = Date.now;
  process.env.ALIEXPRESS_APP_KEY = "server-key";
  process.env.ALIEXPRESS_APP_SECRET = "server-secret";
  process.env.ALIEXPRESS_ACCESS_TOKEN = "server-token";
  Date.now = () => 1700000000000;

  let requestUrl;
  let requestParameters;
  axios.post = async (url, body, options) => {
    requestUrl = url;
    requestParameters = Object.fromEntries(new URLSearchParams(body));
    assert.equal(options.headers["Content-Type"], "application/x-www-form-urlencoded");
    return {
      data: {
        aliexpress_ds_product_get_response: {
          result: {
            ae_item_base_info_dto: { subject: "Authorized API product" },
            ae_multimedia_info_dto: { image_urls: ["https://img.example/item.jpg"] },
            ae_item_sku_info_dtos: [],
          },
        },
      },
    };
  };

  try {
    const product = await fetchProductFromUrl(sourceUrl);
    assert.equal(requestUrl, API_URL);
    assert.equal(requestParameters.method, "aliexpress.ds.product.get");
    assert.equal(requestParameters.product_id, "1005001234567890");
    assert.equal(requestParameters.access_token, "server-token");
    assert.equal(
      requestParameters.sign,
      signParameters(
        Object.fromEntries(Object.entries(requestParameters).filter(([key]) => key !== "sign")),
        "server-secret"
      )
    );
    assert.equal(product.title, "Authorized API product");
  } finally {
    axios.post = originalPost;
    Date.now = originalNow;
    for (const key of envKeys) {
      if (originalEnv[key] === undefined) delete process.env[key];
      else process.env[key] = originalEnv[key];
    }
  }
});

test("AliExpress import fails explicitly until Open Platform credentials are configured", async () => {
  const envKeys = [
    "ALIEXPRESS_APP_KEY",
    "ALIEXPRESS_APP_SECRET",
    "ALIEXPRESS_ACCESS_TOKEN",
  ];
  const originalEnv = Object.fromEntries(envKeys.map((key) => [key, process.env[key]]));
  for (const key of envKeys) delete process.env[key];

  try {
    await assert.rejects(
      fetchProductFromUrl(sourceUrl),
      /ALIEXPRESS_APP_KEY, ALIEXPRESS_APP_SECRET and ALIEXPRESS_ACCESS_TOKEN/
    );
  } finally {
    for (const key of envKeys) {
      if (originalEnv[key] === undefined) delete process.env[key];
      else process.env[key] = originalEnv[key];
    }
  }
});
