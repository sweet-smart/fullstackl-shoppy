const BASE_URL = (process.env.JTLGO_BASE_URL || "https://api.jtlgo.com/open/v1").replace(/\/$/, "");

function moneyAmount(value) {
  if (value == null) return null;
  const raw = typeof value === "object" ? value.amount : value;
  const number = Number(raw);
  return Number.isFinite(number) ? number : null;
}

function cleanImages(product) {
  const candidates = [
    ...(Array.isArray(product.images) ? product.images : []),
    ...(Array.isArray(product.image_urls) ? product.image_urls : []),
    product.image_url,
    product.main_image,
    product.cover_image,
  ];
  return [...new Set(candidates.map((item) => {
    if (typeof item === "string") return item;
    return item && (item.url || item.image_url || item.src);
  }).filter((url) => typeof url === "string" && url.startsWith("https://")))];
}

function normalizeProduct(raw, sourceUrl, destinationCountry) {
  const images = cleanImages(raw);
  const rawVariants = Array.isArray(raw.variants) ? raw.variants : [];
  const variants = rawVariants.map((variant, index) => {
    const sku = String(variant.sku || "").trim();
    const skuId = String(variant.sku_id ?? variant.skuId ?? sku.split("-").pop() ?? index).trim();
    const cost = variant.cost || {};
    const stockValue = variant.stock?.available ?? variant.stock?.quantity ?? variant.stock ?? variant.quantity;
    const inventoryKnown = stockValue !== undefined && stockValue !== null && Number.isFinite(Number(stockValue));
    const attributes = {};
    (Array.isArray(variant.attributes) ? variant.attributes : []).forEach((attribute) => {
      if (attribute && attribute.name) attributes[String(attribute.name)] = String(attribute.value ?? "");
    });
    const optionName = variant.name || variant.title || Object.values(attributes).filter(Boolean).join(" / ") || `Option ${index + 1}`;
    const variantImage = variant.image_url || variant.image || variant.imageUrl || images[0] || "";
    return {
      supplierVariantId: skuId || sku,
      vid: skuId || sku,
      variantSku: sku,
      variantName: String(optionName),
      variantKey: sku,
      attributes,
      imageUrl: typeof variantImage === "string" && variantImage.startsWith("https://") ? variantImage : "",
      stock: inventoryKnown ? Math.max(0, Math.floor(Number(stockValue))) : 0,
      supplierStock: inventoryKnown ? Math.max(0, Math.floor(Number(stockValue))) : null,
      inventoryKnown,
      isAvailable: !!cost.available && raw.sellable !== false,
      supplierCost: moneyAmount(cost.landed_cost) ?? moneyAmount(cost.goods),
      supplierCurrency: (cost.goods && cost.goods.currency) || (cost.landed_cost && cost.landed_cost.currency) || "USD",
      originCountryCode: "CN",
    };
  });
  const firstCost = variants.find((variant) => variant.supplierCost != null)?.supplierCost;
  const stockKnown = variants.length > 0 && variants.every((variant) => variant.inventoryKnown);
  const totalStock = variants.reduce((sum, variant) => sum + (variant.stock || 0), 0);
  return {
    title: String(raw.title || raw.name || "").trim(),
    description: String(raw.description || raw.product_description || ""),
    imageUrls: images,
    variants,
    stock: totalStock,
    inventoryKnown: stockKnown,
    supplier: {
      name: "JTLGO",
      productId: String(raw.id || raw.product_id || ""),
      productSku: String(raw.source_offer_id || raw.source_id || ""),
      sku: variants[0]?.variantSku || "",
      variantId: variants[0]?.supplierVariantId || "",
      sourceUrl,
      originCountryCode: "CN",
      currency: "USD",
      cost: firstCost,
      storeName: raw.supplier?.name || raw.seller?.name || "1688 / Taobao supplier",
      destinationCountry,
      jtlgoStatus: raw.status || "unknown",
      jtlgoPriceLockedUntil: raw.price_locked_until || null,
      sellable: raw.sellable !== false,
    },
    jtlgo: { id: raw.id, status: raw.status, sellable: raw.sellable, priceLockedUntil: raw.price_locked_until },
  };
}

async function request(method, path, body) {
  const key = process.env.JTLGO_API_KEY;
  if (!key) throw new Error("JTLGO_API_KEY is not configured on the server. Add it to your backend environment variables.");
  let response;
  let payload;
  try {
    response = await fetch(`${BASE_URL}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
        "User-Agent": process.env.JTLGO_USER_AGENT || "ShopiLots/1.0",
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(45000),
    });
    payload = await response.json().catch(() => ({}));
  } catch (error) {
    throw new Error(`JTLGO network request failed: ${error.message || "connection error"}`);
  }
  if (!response.ok) {
    const apiError = payload?.error;
    const code = apiError?.code;
    const message = apiError?.message || `HTTP ${response.status}`;
    const hints = {
      product_api_not_enabled: "JTLGO product API is not enabled yet. Ask JTLGO support to enable product imports for your account.",
      destination_not_enabled: "This destination country is not enabled for your JTLGO account. Enable it under Account > Developers.",
      insufficient_scope: "Your JTLGO key needs the catalog:write scope to import products.",
      import_credits_exhausted: "Your JTLGO account has no import credits remaining.",
      product_seats_full: "Your JTLGO product seats are full. Contact JTLGO support for more seats.",
      invalid_api_key: "The JTLGO API key is invalid, expired, or revoked.",
      ip_not_allowed: "The backend server IP is not on this JTLGO key's IP allowlist.",
    };
    const friendly = hints[code] || message || "JTLGO request failed.";
    const wrapped = new Error(`JTLGO: ${friendly}${apiError?.request_id ? ` (request ${apiError.request_id})` : ""}`);
    wrapped.status = response.status;
    wrapped.code = code;
    throw wrapped;
  }
  return payload?.data ?? payload;
}

async function importProduct(sourceUrl, destinationCountry = process.env.JTLGO_DESTINATION_COUNTRY || "NG") {
  const url = new URL(sourceUrl);
  const host = url.hostname.toLowerCase();
  const is1688 = host === "1688.com" || host.endsWith(".1688.com");
  const isTaobao = host === "taobao.com" || host.endsWith(".taobao.com") || host === "tmall.com" || host.endsWith(".tmall.com");
  if (!is1688 && !isTaobao) throw new Error("JTLGO supports 1688, Taobao and Tmall product links only.");
  const country = String(destinationCountry || "NG").toUpperCase();
  if (!/^[A-Z]{2}$/.test(country)) throw new Error("Destination country must be a two-letter ISO country code (for example NG).");
  const raw = await request("POST", "/products", {
    source: sourceUrl,
    destination_country: country,
  });
  return normalizeProduct(raw, sourceUrl, country);
}

module.exports = { importProduct, normalizeProduct };
