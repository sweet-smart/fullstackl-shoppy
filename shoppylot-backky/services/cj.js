const axios = require("axios");
const { cleanProductDescription } = require("./productDescription");

const CJ_BASE = (process.env.CJ_BASE_URL || "https://developers.cjdropshipping.com")
  .replace(/\/+$/, "") + "/api2.0/v1";
const TOKEN_EARLY_REFRESH_MS = 5 * 60 * 1000;
const tokenCache = {
  accessToken: "",
  accessTokenExpiresAt: 0,
  refreshToken: "",
  refreshTokenExpiresAt: 0,
};

function assertSuccessfulResponse(response) {
  const code = response && response.code;
  if (
    (code !== undefined && code !== 200 && code !== 0) ||
    response?.result === false ||
    response?.success === false
  ) {
    const error = new Error(response.message || "CJ API request failed");
    error.code = Number(code);
    throw error;
  }
  if (!response || !response.data) {
    throw new Error("CJ API returned an empty response");
  }
  return response.data;
}

async function requestToken(refresh = false) {
  const apiKey = process.env.CJ_API_KEY;
  if (!apiKey) throw new Error("CJ_API_KEY is required to import CJ products");

  const endpoint = refresh ? "refreshAccessToken" : "getAccessToken";
  const body = refresh
    ? { refreshToken: tokenCache.refreshToken }
    : { apiKey };
  const response = await axios.post(
    `${CJ_BASE}/authentication/${endpoint}`,
    body,
    { timeout: 15000 }
  );
  const data = assertSuccessfulResponse(response.data);
  if (!data.accessToken) throw new Error("CJ API did not return an access token");

  tokenCache.accessToken = data.accessToken;
  tokenCache.accessTokenExpiresAt =
    Date.parse(data.accessTokenExpiryDate) || Date.now() + 180 * 24 * 60 * 60 * 1000;
  if (data.refreshToken) tokenCache.refreshToken = data.refreshToken;
  tokenCache.refreshTokenExpiresAt =
    Date.parse(data.refreshTokenExpiryDate) || Date.now() + 180 * 24 * 60 * 60 * 1000;
  return tokenCache.accessToken;
}

async function getAccessToken() {
  if (
    tokenCache.accessToken &&
    tokenCache.accessTokenExpiresAt > Date.now() + TOKEN_EARLY_REFRESH_MS
  ) {
    return tokenCache.accessToken;
  }
  if (
    tokenCache.refreshToken &&
    tokenCache.refreshTokenExpiresAt > Date.now() + TOKEN_EARLY_REFRESH_MS
  ) {
    try {
      return await requestToken(true);
    } catch (error) {
      tokenCache.accessToken = "";
      tokenCache.refreshToken = "";
      if (error.code !== 1600003) throw error;
    }
  }
  return requestToken(false);
}

async function testConnection() {
  await requestToken(false);
  return true;
}

async function cjRequest(path, { method = "GET", params, data } = {}, retry = true) {
  const accessToken = await getAccessToken();
  const url = `${CJ_BASE}${path}`;
  const options = {
    params,
    headers: { "CJ-Access-Token": accessToken },
    timeout: 15000,
  };
  const response = method === "GET"
    ? await axios.get(url, options)
    : await axios.post(url, data, options);
  try {
    return assertSuccessfulResponse(response.data);
  } catch (error) {
    if (retry && error.code === 1600001) {
      tokenCache.accessToken = "";
      await getAccessToken();
      return cjRequest(path, { method, params, data }, false);
    }
    throw error;
  }
}

function normalizeProduct(product, fallbackSku) {
  let imageSet = product.productImageSet;
  if (typeof imageSet === "string") {
    try {
      imageSet = JSON.parse(imageSet);
    } catch {
      imageSet = imageSet.split(/[|,]/);
    }
  }
  if (!Array.isArray(imageSet)) imageSet = imageSet ? [imageSet] : [];

  const imageUrls = [
    ...imageSet.map((image) =>
      typeof image === "string" ? image : image?.imageUrl || image?.url || ""
    ),
    product.bigImage,
    product.productImage,
  ].filter(
    (url, index, urls) =>
      typeof url === "string" &&
      url.startsWith("https://") &&
      urls.indexOf(url) === index
  );

  if (!imageUrls.length) {
    throw new Error("CJ product response did not include any secure product images");
  }

  const productTitle = String(product.productNameEn || product.productName || "").trim();
  if (!productTitle) {
    throw new Error("CJ product response did not include a product title");
  }
  const productId = String(product.productId ?? product.pid ?? product.id ?? "").trim();
  if (!productId) {
    throw new Error("CJ product response did not include a supplier product ID");
  }

  const rawVariants = Array.isArray(product.variants) ? product.variants : [];
  if (!rawVariants.length) {
    // Some CJ product-detail responses put the single default variant at top level
    if (product.vid || product.variantId || product.variantSku) {
      rawVariants.push(product);
    }
  }

  const variants = rawVariants.map((variant) => {
    const inventories = Array.isArray(variant.inventories) ? variant.inventories : [];
    // Prefer any positive inventory; do not hard-require CN warehouse only
    const inventory =
      inventories.find((item) => Number(item.totalInventory ?? item.inventory ?? 0) > 0) ||
      inventories[0];
    const inventoryStock = Number(
      inventory?.totalInventory ?? inventory?.inventory ?? inventory?.stock
    );
    const reportedStock = Number(
      variant.variantStock ?? variant.stock ?? variant.inventory ?? product.variantStock ?? 0
    );
    // Use inventory endpoint stock when available, otherwise fall back to reported stock.
    // Do not reject a variant solely because one inventory field is zero.
    let stock = 0;
    if (Number.isFinite(inventoryStock) && inventoryStock > 0) {
      stock = inventoryStock;
    } else if (Number.isFinite(reportedStock) && reportedStock > 0) {
      stock = reportedStock;
    } else if (Number.isFinite(inventoryStock)) {
      stock = Math.max(0, inventoryStock);
    } else if (Number.isFinite(reportedStock)) {
      stock = Math.max(0, reportedStock);
    }

    const attributes = {};
    const suppliedAttributes = variant.attributes || variant.variantAttributes;
    if (suppliedAttributes && typeof suppliedAttributes === "object") {
      for (const [name, value] of Object.entries(suppliedAttributes)) {
        if (value != null && String(value).trim()) attributes[name] = String(value).trim();
      }
    }
    if (variant.color) attributes.Colour = String(variant.color);
    if (variant.size) attributes.Size = String(variant.size);
    if (typeof variant.variantKey === "string") {
      for (const item of variant.variantKey.split(/[;,|]/)) {
        const match = item.trim().match(/^([^:=]+)\s*[:=]\s*(.+)$/);
        if (match && !attributes[match[1].trim()]) {
          attributes[match[1].trim()] = match[2].trim();
        }
      }
    }

    // Real supplier variant ID must come from the supplier response — never invent one
    const supplierVariantId = String(
      variant.vid ||
      variant.variantId ||
      variant.VID ||
      variant.pid ||
      ""
    ).trim();
    const variantSku = String(
      variant.variantSku ||
      variant.sku ||
      variant.productSku ||
      variant.productCode ||
      ""
    ).trim();
    const imageUrl = String(
      variant.variantImage || variant.imageUrl || variant.bigImage || ""
    ).trim();
    const reportedPrice = Number(
      variant.variantSellPrice ?? variant.sellPrice ?? variant.price ?? product.sellPrice
    );

    const hasRealVid = !!supplierVariantId;
    const hasSku = !!variantSku;
    // A variant is sellable when it has a real supplier VID and positive stock.
    // SKU is required for CJ fulfilment, so also require it for isAvailable.
    const isAvailable =
      hasRealVid &&
      hasSku &&
      Number.isFinite(stock) &&
      stock > 0;

    return {
      supplierVariantId,
      vid: supplierVariantId,
      variantSku,
      variantName: String(
        variant.variantNameEn || variant.variantName || variant.variantKey || ""
      ),
      variantKey: String(variant.variantKey || ""),
      attributes,
      color: attributes.Colour || "",
      size: attributes.Size || "",
      supplierCost:
        Number.isFinite(reportedPrice) && reportedPrice >= 0 ? reportedPrice : null,
      supplierCurrency: String(variant.currencyCode || product.currencyCode || "USD"),
      stock: Number.isFinite(stock) ? Math.max(0, stock) : 0,
      inventoryKnown:
        inventories.length > 0 ||
        variant.variantStock != null ||
        variant.stock != null ||
        inventoryStock != null,
      isAvailable,
      imageUrl: imageUrl.startsWith("https://") ? imageUrl : "",
      originCountryCode: String(inventory?.countryCode || "CN"),
    };
  });

  // Keep all variants (including unavailable ones) so the admin can see them
  // and understand why a product cannot be published.
  const allImageUrls = [
    ...new Set(
      [
        ...imageUrls,
        ...variants.map((variant) => variant.imageUrl),
      ].filter((url) => typeof url === "string" && url.startsWith("https://"))
    ),
  ];
  const firstVariant = variants.find((variant) => variant.isAvailable);
  const sku = firstVariant?.variantSku || product.productSku || fallbackSku;

  if (variants.length && !firstVariant) {
    // Surface a clear, actionable message instead of a silent empty list
    const missing = [];
    if (variants.every((v) => !v.supplierVariantId)) {
      missing.push("supplier variant ID (vid)");
    }
    if (variants.every((v) => !v.variantSku)) {
      missing.push("variant SKU");
    }
    if (variants.every((v) => !(Number(v.stock) > 0))) {
      missing.push("available stock");
    }
    const detail = missing.length
      ? ` Missing: ${missing.join(", ")}.`
      : "";
    // Do not throw here — return the product so draft import is still possible.
    // Publishing will be blocked later by hasAvailableSupplierVariant.
    console.warn(
      `CJ product ${productId} has ${variants.length} variant(s) but none are currently orderable.${detail}`
    );
  }

  return {
    title: productTitle,
    description: cleanProductDescription(
      product.description ||
      product.productDesc ||
      product.descriptionEn ||
      product.productDescription ||
      product.remark ||
      product.detail ||
      ""
    ),
    imageUrls: allImageUrls,
    supplier: {
      name: "CJ Dropshipping",
      sku,
      productId,
      productSku: product.productSku || fallbackSku,
      variantId: firstVariant?.vid || "",
      originCountryCode: firstVariant?.originCountryCode || "CN",
      sourceUrl: "",
      storeName: String(product.storeName || product.shopName || ""),
    },
    variants,
    // Sum all positive variant stocks so the product is listable on the home page
    // even when some variants are not yet marked isAvailable (e.g. missing VID edge cases).
    stock: variants.reduce((sum, variant) => sum + (Number(variant.stock) > 0 ? Number(variant.stock) : 0), 0),
    inventoryKnown: variants.some((variant) => variant.inventoryKnown),
    priceUsd: Number.isFinite(Number(product.sellPrice))
      ? Number(product.sellPrice)
      : null,
  };
}

function getCountryName(countryCode) {
  try {
    return new Intl.DisplayNames(["en"], { type: "region" }).of(countryCode);
  } catch {
    return "";
  }
}

async function calculateFreight({ countryCode, zip, products }) {
  const data = await cjRequest("/logistic/freightCalculate", {
    method: "POST",
    data: {
      startCountryCode: products[0].originCountryCode,
      endCountryCode: countryCode,
      ...(zip ? { zip } : {}),
      products: products.map((product) => ({
        vid: product.variantId,
        quantity: product.quantity,
      })),
    },
  });

  const options = Array.isArray(data) ? data : [];
  const available = options.filter(
    (option) => option && option.logisticName && Number.isFinite(Number(
      option.totalPostageFee ?? option.logisticPrice ?? option.wrapPostage ?? option.postage
    ))
  );
  if (!available.length) {
    throw new Error("CJ has no available shipping method for this address and product.");
  }
  available.sort((a, b) =>
    Number(a.totalPostageFee ?? a.logisticPrice ?? a.wrapPostage ?? a.postage) -
    Number(b.totalPostageFee ?? b.logisticPrice ?? b.wrapPostage ?? b.postage)
  );
  return available[0];
}

async function createPaidOrder(order, email) {
  const countryCode = String(order.address?.country || "NG").toUpperCase();
  const countryName = getCountryName(countryCode);
  if (!/^[A-Z]{2}$/.test(countryCode) || !countryName) {
    throw new Error("A valid two-letter shipping country is required for CJ fulfilment.");
  }
  if (!order.address?.state || !order.address?.city) {
    throw new Error("Shipping state and city are required for CJ fulfilment.");
  }

  const products = (order.items || []).map((item) => {
    if (item.supplierName !== "CJ Dropshipping") {
      throw new Error("Every item in an automatically fulfilled order must be from CJ Dropshipping.");
    }
    if (!item.supplierVariantId || !item.supplierSku) {
      throw new Error(`CJ variant details are missing for ${item.title}.`);
    }
    return {
      variantId: item.supplierVariantId,
      sku: item.supplierSku,
      quantity: item.qty,
      originCountryCode: item.supplierOriginCountryCode || "CN",
    };
  });
  if (!products.length) throw new Error("The paid order contains no fulfilment items.");
  if (products.some((product) => product.originCountryCode !== products[0].originCountryCode)) {
    throw new Error("CJ products from different shipping origins must be ordered separately.");
  }

  const shipping = await calculateFreight({
    countryCode,
    zip: order.address.zip || "",
    products,
  });

  const result = await cjRequest("/shopping/order/createOrderV2", {
    method: "POST",
    data: {
      orderNumber: order.orderNumber,
      shippingZip: order.address.zip || "",
      shippingCountry: countryName,
      shippingCountryCode: countryCode,
      shippingProvince: order.address.state,
      shippingCity: order.address.city,
      shippingPhone: order.address.phone || "",
      shippingCustomerName: order.address.fullName,
      shippingAddress: order.address.line1,
      shippingAddress2: order.address.line2 || "",
      email: email || "",
      payType: 2,
      shopLogisticsType: 2,
      logisticName: shipping.logisticName,
      fromCountryCode: products[0].originCountryCode,
      platform: "Api",
      products: products.map((product) => ({
        vid: product.variantId,
        sku: product.sku,
        quantity: product.quantity,
      })),
    },
  });
  if (!result.orderId && !result.orderNumber) {
    throw new Error("CJ did not return an order reference.");
  }

  return {
    supplierOrderId: String(result.orderId || result.orderNumber || ""),
    supplierOrderNumber: String(result.orderNumber || order.orderNumber),
    logisticName: shipping.logisticName,
  };
}

async function getOrderDetail(orderNumber) {
  if (!orderNumber) throw new Error("A CJ order number is required");
  return cjRequest("/shopping/order/getOrderDetail", {
    params: { orderNum: orderNumber },
  });
}

async function getTrackingInfo(trackingNumber) {
  if (!trackingNumber) throw new Error("A tracking number is required");
  return cjRequest("/logistic/trackInfo", {
    params: { trackNumber: trackingNumber },
  });
}

function parseCjProductUrl(sourceUrl) {
  let url;
  try {
    url = new URL(sourceUrl);
  } catch {
    throw new Error("Enter a valid CJ product URL");
  }
  const hostname = url.hostname.toLowerCase();
  if (
    url.protocol !== "https:" ||
    (hostname !== "cjdropshipping.com" && !hostname.endsWith(".cjdropshipping.com"))
  ) {
    throw new Error("Use a secure product URL from cjdropshipping.com");
  }

  const sku =
    url.searchParams.get("productSku") ||
    url.searchParams.get("sku") ||
    url.pathname.match(/\b(CJ[A-Z0-9-]{6,})\b/i)?.[1];
  if (sku) return { type: "sku", value: sku };

  // Accept all common CJ product ID formats from real product URLs:
  // - UUID: 000B9312-456A-4D31-94BD-B083E2A198E8
  // - site numeric IDs: ...-p-162061080  (very common on cjdropshipping.com)
  // - long hex IDs
  // - ?pid= query param
  const pid =
    url.searchParams.get("pid") ||
    url.pathname.match(/-p-([A-Za-z0-9-]{6,})(?:\.html)?$/i)?.[1] ||
    url.pathname.match(/-p-([A-Za-z0-9-]{6,})\b/i)?.[1] ||
    url.pathname.match(/\b([A-F0-9]{8}(?:-[A-F0-9]{4}){3}-[A-F0-9]{12})\b/i)?.[1];
  if (pid) return { type: "pid", value: pid };

  const slug = url.pathname.split("/").filter(Boolean).pop()?.replace(/\.html?$/i, "");
  const keyword = (slug || "").replace(/-p-[^-]+$/i, "").replace(/[-_]+/g, " ").trim();
  if (!keyword) throw new Error("Could not identify a product from this CJ URL");
  return { type: "keyword", value: keyword };
}

/**
 * Fetch the full variant list from CJ's dedicated variant endpoint.
 * product/query often omits or partially returns variants; variant/query is authoritative.
 */
async function fetchVariantsByPidOrSku({ pid, productSku }) {
  const params = {};
  if (pid) params.pid = pid;
  if (productSku) params.productSku = productSku;
  if (!params.pid && !params.productSku) return [];

  try {
    const data = await cjRequest("/product/variant/query", { params });
    // Response shapes observed: data is array, or { list: [] }, or { variants: [] }
    if (Array.isArray(data)) return data;
    if (Array.isArray(data?.list)) return data.list;
    if (Array.isArray(data?.variants)) return data.variants;
    if (Array.isArray(data?.content)) return data.content;
    return [];
  } catch (error) {
    console.warn(
      "CJ variant/query failed:",
      error.message,
      "pid=",
      pid,
      "sku=",
      productSku
    );
    return [];
  }
}

/**
 * Enrich a raw product payload with the authoritative variant list (including real VIDs).
 */
async function enrichProductWithVariants(product) {
  if (!product || typeof product !== "object") return product;

  const pid = String(product.productId ?? product.pid ?? product.id ?? "").trim();
  const productSku = String(product.productSku ?? product.sku ?? "").trim();

  const existing = Array.isArray(product.variants) ? product.variants : [];
  const hasRealVids = existing.some(
    (v) => String(v?.vid || v?.variantId || "").trim()
  );

  // Always prefer the dedicated variant endpoint when we have a pid/sku
  if (pid || productSku) {
    const remoteVariants = await fetchVariantsByPidOrSku({ pid, productSku });
    if (remoteVariants.length) {
      product.variants = remoteVariants;
      return product;
    }
  }

  // Fall back to whatever product/query already returned
  if (!hasRealVids && existing.length) {
    console.warn(
      "CJ product has variants but none include a vid field. pid=",
      pid
    );
  }
  return product;
}

async function fetchProductBySku(sku) {
  if (!sku || typeof sku !== "string") throw new Error("A CJ product SKU is required");
  let product = await cjRequest("/product/query", { params: { productSku: sku } });
  product = await enrichProductWithVariants(product);
  return normalizeProduct(product, sku);
}

async function fetchProductByPid(pid) {
  let product;
  try {
    product = await cjRequest("/product/query", { params: { pid } });
  } catch (error) {
    // Numeric site IDs (e.g. 162061080) sometimes fail on product/query.
    // Fall back to list search using the id as keyword, then re-query by real pid.
    const data = await cjRequest("/product/listV2", {
      params: { keyWord: String(pid), page: 1, size: 10 },
    });
    const products = Array.isArray(data.list)
      ? data.list
      : Array.isArray(data.content)
        ? data.content.flatMap((group) => group.productList || [])
        : [];
    const match =
      products.find((item) => String(item.pid || item.id || "") === String(pid)) ||
      products[0];
    const realPid = match?.pid || match?.id;
    if (!realPid) {
      throw error;
    }
    product = await cjRequest("/product/query", { params: { pid: realPid } });
  }
  product = await enrichProductWithVariants(product);
  return normalizeProduct(product, pid);
}

async function fetchProductFromUrl(sourceUrl) {
  const identity = parseCjProductUrl(sourceUrl);
  let product;
  if (identity.type === "sku") {
    product = await fetchProductBySku(identity.value);
  } else if (identity.type === "pid") {
    product = await fetchProductByPid(identity.value);
  } else {
    const data = await cjRequest("/product/listV2", {
      params: { keyWord: identity.value, page: 1, size: 10 },
    });
    const products = Array.isArray(data.list)
      ? data.list
      : Array.isArray(data.content)
        ? data.content.flatMap((group) => group.productList || [])
        : [];
    const realPid = products[0]?.pid || products[0]?.id;
    if (!products.length || !realPid) {
      throw new Error("CJ could not find a product matching this URL");
    }
    product = await fetchProductByPid(realPid);
  }
  product.supplier.sourceUrl = sourceUrl;
  return product;
}

module.exports = {
  fetchProductBySku,
  fetchProductFromUrl,
  normalizeProduct,
  parseCjProductUrl,
  testConnection,
  calculateFreight,
  createPaidOrder,
  getOrderDetail,
  getTrackingInfo,
  fetchVariantsByPidOrSku,
};
