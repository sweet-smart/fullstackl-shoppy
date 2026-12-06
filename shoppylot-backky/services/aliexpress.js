const { createHmac } = require("node:crypto");
const { cleanProductDescription } = require("./productDescription");
const axios = require("axios");
const { getValidAccessToken } = require("./aliexpressAuth");

const API_URL = "https://api-sg.aliexpress.com/sync";

function extractProductId(sourceUrl) {
  let url;
  try {
    url = new URL(sourceUrl);
  } catch {
    throw new Error("Enter a valid AliExpress product URL.");
  }
  const productId =
    url.searchParams.get("productId") ||
    url.searchParams.get("product_id") ||
    url.pathname.match(/\/item\/(\d+)(?:\.html)?/i)?.[1];
  if (!productId || !/^\d+$/.test(productId)) {
    throw new Error("Could not find a numeric AliExpress product ID in this URL.");
  }
  return productId;
}

function signParameters(parameters, appSecret) {
  const signingString = Object.keys(parameters)
    .filter((key) => key !== "sign")
    .sort()
    .map((key) => key + String(parameters[key]))
    .join("");
  return createHmac("sha256", appSecret)
    .update(signingString, "utf8")
    .digest("hex")
    .toUpperCase();
}

function asNumber(value) {
  if (value && typeof value === "object") {
    value = value.amount ?? value.value ?? value.min ?? null;
  }
  if (value == null || value === "") return null;
  const number = Number(String(value).replace(/,/g, ""));
  return Number.isFinite(number) && number >= 0 ? number : null;
}

function firstValue(...values) {
  return values.find((value) => value !== undefined && value !== null && value !== "");
}

function normalizeArray(value, nestedKeys) {
  if (Array.isArray(value)) return value;
  if (!value || typeof value !== "object") return [];
  for (const key of nestedKeys) {
    if (Array.isArray(value[key])) return value[key];
    if (value[key] && typeof value[key] === "object") {
      const nested = normalizeArray(value[key], nestedKeys);
      if (nested.length) return nested;
    }
  }
  return [];
}

function normalizeImages(value) {
  if (typeof value === "string") {
    const text = value.trim();
    if (text.startsWith("[")) {
      try {
        value = JSON.parse(text);
      } catch {
        value = text.split(/[;,]/);
      }
    } else {
      value = text.split(/[;,]/);
    }
  }
  const values = Array.isArray(value) ? value : value ? [value] : [];
  return [...new Set(values.map((image) => {
    if (typeof image === "string") return image.startsWith("//") ? `https:${image}` : image;
    return image?.url || image?.image_url || image?.imageUrl || "";
  }).filter((url) => typeof url === "string" && url.startsWith("https://")))];
}

function buildPropertyMap(properties) {
  const propertyMap = new Map();
  for (const property of properties) {
    const id = String(firstValue(property.attr_name_id, property.property_id, ""));
    const name = String(firstValue(property.attr_name, property.property_name, ""));
    if (!id || !name) continue;
    const valueMap = new Map();
    const values = normalizeArray(
      property,
      ["ae_item_property_value", "property_values", "values"]
    );
    for (const item of values) {
      const valueId = String(firstValue(item?.attr_value_id, item?.value_id, ""));
      const valueName = String(firstValue(item?.attr_value, item?.value, ""));
      if (valueId && valueName) valueMap.set(valueId, valueName);
    }
    propertyMap.set(id, { name, values: valueMap });
  }
  return propertyMap;
}

function normalizeAttributes(variant, propertyMap) {
  const attributes = {};
  const supplied = variant.attributes || variant.sku_attributes;
  if (supplied && typeof supplied === "object" && !Array.isArray(supplied)) {
    for (const [name, value] of Object.entries(supplied)) {
      if (value != null && String(value).trim()) attributes[name] = String(value).trim();
    }
  }

  const encoded = String(variant.sku_attr || "");
  for (const pair of encoded.split("#")) {
    const [propertyId, valueId] = pair.split(":");
    const property = propertyMap.get(propertyId);
    if (!property || !valueId) continue;
    attributes[property.name] = property.values.get(valueId) || valueId;
  }

  for (const [key, name] of [
    ["color", "Colour"],
    ["colour", "Colour"],
    ["size", "Size"],
    ["material", "Material"],
    ["style", "Style"],
    ["pattern", "Pattern"],
  ]) {
    if (!attributes[name] && variant[key] != null && String(variant[key]).trim()) {
      attributes[name] = String(variant[key]).trim();
    }
  }
  return attributes;
}

function normalizeProductResponse(response, productId, sourceUrl) {
  if (response?.error_response) {
    const error = response.error_response;
    throw new Error(error.msg || error.message || "AliExpress product lookup failed.");
  }

  const wrapper = response?.aliexpress_ds_product_get_response || response;
  const result = wrapper?.result || wrapper?.data || wrapper;
  const base = result?.ae_item_base_info_dto || result?.item_base_info || {};
  const multimedia = result?.ae_multimedia_info_dto || result?.multimedia_info || {};
  const properties = normalizeArray(
    result?.ae_item_properties || result?.item_properties,
    ["ae_item_property", "property", "items"]
  );
  const propertyMap = buildPropertyMap(properties);
  const skuRows = normalizeArray(
    result?.ae_item_sku_info_dtos || result?.sku_info,
    ["ae_item_sku_info_d_t_o", "ae_item_sku_info_dto", "sku", "items"]
  );
  const title = String(firstValue(base.subject, base.product_title, base.title, "")).trim();
  if (!title) throw new Error("AliExpress response did not include a product title.");

  const imageUrls = normalizeImages(
    multimedia.image_urls || multimedia.image_url || base.image_urls || base.image_url
  );

  const currency = String(firstValue(base.currency_code, base.currency, "USD"));
  const variants = skuRows.map((row) => {
    const stockValue = firstValue(
      row.sku_available_stock,
      row.available_stock,
      row.stock
    );
    const priceValue = firstValue(row.sku_price, row.price, row.sale_price);
    const variantImage = normalizeImages(
      firstValue(row.sku_image, row.image_url, row.image)
    )[0] || "";
    const attributes = normalizeAttributes(row, propertyMap);
    const supplierVariantId = String(firstValue(row.sku_id, row.skuId, "")).trim();
    const variantSku = String(firstValue(row.sku_code, row.sku, "")).trim();
    const stock = asNumber(stockValue) || 0;
    return {
      supplierVariantId,
      vid: supplierVariantId,
      variantSku,
      variantName: String(firstValue(row.sku_name, row.name, Object.values(attributes).join(" / "), "")),
      variantKey: String(row.sku_attr || ""),
      attributes,
      color: attributes.Colour || "",
      size: attributes.Size || "",
      supplierCost: asNumber(priceValue),
      supplierCurrency: String(firstValue(row.currency_code, currency)),
      stock,
      inventoryKnown: stockValue !== undefined && stockValue !== null,
      isAvailable: stock > 0 && !!supplierVariantId,
      imageUrl: variantImage,
    };
  });
  const allImageUrls = [...new Set([
    ...imageUrls,
    ...variants.map((variant) => variant.imageUrl),
  ])];
  if (!allImageUrls.length) {
    throw new Error("AliExpress response did not include secure product images.");
  }

  const productStockValue = firstValue(
    base.total_available_stock,
    base.available_stock,
    base.inventory
  );
  const cost = asNumber(firstValue(base.sale_price, base.product_price, base.price));
  const storeName = String(firstValue(
    result?.ae_store_info_dto?.store_name,
    result?.seller_info?.store_name,
    base.store_name,
    ""
  ));

  return {
    title,
    description: cleanProductDescription(
      firstValue(
        base.detail,
        base.description,
        base.product_description,
        base.detail_desc,
        base.mobile_detail,
        base.desc,
        ""
      )
    ),
    imageUrls: allImageUrls,
    brand: String(firstValue(base.brand_name, base.brand, "")),
    category: String(firstValue(base.category_name, "")),
    supplier: {
      name: "AliExpress",
      productId: String(productId),
      productSku: String(firstValue(base.product_sku, "")),
      sku: variants.find((variant) => variant.variantSku)?.variantSku || "",
      variantId: variants.find((variant) => variant.supplierVariantId)?.supplierVariantId || "",
      sourceUrl,
      storeName,
      currency,
      cost,
    },
    variants,
    stock: asNumber(productStockValue) || variants.reduce((sum, variant) => sum + variant.stock, 0),
    inventoryKnown: productStockValue !== undefined && productStockValue !== null ||
      variants.some((variant) => variant.inventoryKnown),
    supplierCost: cost,
    supplierCurrency: currency,
  };
}

async function fetchProductFromUrl(sourceUrl) {
  const appKey = process.env.ALIEXPRESS_APP_KEY;
  const appSecret = process.env.ALIEXPRESS_APP_SECRET;
  if (!appKey || !appSecret) {
    throw new Error(
      "AliExpress Open Platform is not configured. Set ALIEXPRESS_APP_KEY and ALIEXPRESS_APP_SECRET on the server."
    );
  }

  const accessToken = await getValidAccessToken();
  const productId = extractProductId(sourceUrl);
  const parameters = {
    app_key: appKey,
    session: accessToken,
    method: "aliexpress.ds.product.get",
    timestamp: String(Date.now()),
    sign_method: "sha256",
    format: "json",
    v: "2.0",
    product_id: productId,
    ship_to_country: process.env.ALIEXPRESS_SHIP_TO_COUNTRY || "NG",
    target_currency: process.env.ALIEXPRESS_TARGET_CURRENCY || "USD",
    target_language: process.env.ALIEXPRESS_TARGET_LANGUAGE || "EN",
  };
  parameters.sign = signParameters(parameters, appSecret);

  let response;
  try {
    response = await axios.post(API_URL, new URLSearchParams(parameters), {
      timeout: 20000,
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
    });
  } catch (error) {
    const status = error.response?.status;
    throw new Error(
      status
        ? `AliExpress Open Platform request failed with HTTP ${status}.`
        : "Could not reach AliExpress Open Platform. Check server networking and API access."
    );
  }

  return normalizeProductResponse(response.data, productId, sourceUrl);
}

module.exports = {
  API_URL,
  extractProductId,
  fetchProductFromUrl,
  normalizeProductResponse,
  signParameters,
};
