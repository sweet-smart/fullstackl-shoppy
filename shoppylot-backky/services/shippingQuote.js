/**
 * Product shipping quote resolver.
 * - free / manual / conditional: from product.shipping admin config
 * - supplier + CJ: live CJ freightCalculate
 * - supplier + other: honest pending message (no fabricated rates)
 */
const Product = require("../models/Product");
const cj = require("./cj");
const { getUsdRates } = require("./currency");

function usdToKobo(usd, rates) {
  const n = Number(usd);
  if (!Number.isFinite(n) || n < 0) return null;
  const usdToNgn = Number(rates?.NGN);
  if (!Number.isFinite(usdToNgn) || usdToNgn <= 0) {
    // Fallback approximate if rates unavailable — better than inventing a different number
    // Caller should treat null as unavailable.
    return null;
  }
  return Math.round(n * usdToNgn * 100);
}

function normalizeOption(option, rates) {
  const usd = Number(
    option.totalPostageFee ?? option.logisticPrice ?? option.wrapPostage ?? option.postage
  );
  const feeKobo = usdToKobo(usd, rates);
  return {
    logisticName: String(option.logisticName || option.logisticAgeName || "Shipping").slice(0, 120),
    feeUsd: Number.isFinite(usd) ? usd : null,
    feeKobo,
    estimatedDelivery: String(
      option.logisticAging ||
        option.aging ||
        option.deliveryTime ||
        option.estimatedDelivery ||
        ""
    ).slice(0, 120),
    raw: {
      postage: usd,
    },
  };
}

async function quoteProductShipping({
  productId,
  countryCode,
  zip,
  quantity = 1,
  variantId = "",
  shopilotsVariantId = "",
}) {
  const product = await Product.findById(productId);
  if (!product || product.status !== "active") {
    const err = new Error("Product not found");
    err.status = 404;
    throw err;
  }

  const ship = product.shipping || {};
  const mode = ship.mode || "manual";
  const qty = Math.max(1, Math.min(99, Number(quantity) || 1));
  const cc = String(countryCode || "").trim().toUpperCase();

  const base = {
    productId: String(product._id),
    mode,
    countryCode: cc || null,
    quantity: qty,
    method: ship.method || "",
    estimatedDelivery: ship.estimatedDelivery || "",
    transitDaysMin: ship.transitDaysMin ?? null,
    transitDaysMax: ship.transitDaysMax ?? null,
    freeShippingMinOrderKobo: ship.freeShippingMinOrderKobo ?? null,
    options: [],
    source: "admin",
  };

  if (mode === "free") {
    return {
      ...base,
      feeKobo: 0,
      label: "FREE SHIPPING",
      available: true,
    };
  }

  if (mode === "conditional") {
    const feeKobo = Number(ship.feeKobo) || 0;
    return {
      ...base,
      feeKobo,
      label: ship.freeShippingMinOrderKobo
        ? "Conditional free shipping"
        : "Shipping",
      available: true,
      note: ship.freeShippingMinOrderKobo
        ? "Free when the order reaches the minimum value shown on the product page."
        : "",
    };
  }

  if (mode === "manual") {
    const feeKobo = Number(ship.feeKobo) || 0;
    return {
      ...base,
      feeKobo,
      label: feeKobo > 0 ? "Shipping" : "Shipping calculated at checkout",
      available: true,
    };
  }

  // supplier mode
  const supplierName = product.supplier?.name || "";
  if (supplierName === "CJ Dropshipping") {
    if (!cc || cc.length !== 2) {
      const err = new Error("A valid two-letter country code is required for live shipping quotes.");
      err.status = 400;
      throw err;
    }
    const variants = Array.isArray(product.variants) ? product.variants : [];
    let variant =
      variants.find(
        (v) =>
          (shopilotsVariantId && v.shopilotsVariantId === shopilotsVariantId) ||
          (variantId &&
            (v.supplierVariantId === variantId ||
              v.vid === variantId ||
              v.variantSku === variantId))
      ) || variants.find((v) => Number(v.stock) > 0) || variants[0];

    const vid = String(
      variant?.supplierVariantId || variant?.vid || product.supplier?.variantId || ""
    ).trim();
    if (!vid) {
      const err = new Error(
        "This product is missing a supplier variant ID required for CJ shipping quotes."
      );
      err.status = 400;
      throw err;
    }

    const origin =
      String(variant?.originCountryCode || product.supplier?.originCountryCode || "CN")
        .trim()
        .toUpperCase() || "CN";

    let rates = null;
    try {
      rates = await getUsdRates();
    } catch {
      rates = null;
    }

    const raw = await cj.calculateFreight({
      countryCode: cc,
      zip: zip || undefined,
      products: [
        {
          originCountryCode: origin,
          variantId: vid,
          quantity: qty,
        },
      ],
    });

    // calculateFreight returns cheapest single option; also try to expose it as options[]
    const option = normalizeOption(raw, rates);
    if (option.feeKobo == null) {
      return {
        ...base,
        mode: "supplier",
        source: "cj",
        available: false,
        feeKobo: null,
        label: "Shipping quote pending",
        note: "CJ returned a rate but currency conversion is temporarily unavailable.",
        method: option.logisticName,
        estimatedDelivery: option.estimatedDelivery || base.estimatedDelivery,
        options: [option],
      };
    }

    return {
      ...base,
      mode: "supplier",
      source: "cj",
      available: true,
      feeKobo: option.feeKobo,
      label: "Shipping",
      method: option.logisticName || ship.method || "CJ Logistics",
      estimatedDelivery: option.estimatedDelivery || base.estimatedDelivery,
      options: [option],
    };
  }

  // AliExpress / other suppliers: no freight API wired in this codebase
  return {
    ...base,
    mode: "supplier",
    source: supplierName || "supplier",
    available: false,
    feeKobo: null,
    label: "Shipping calculated at checkout",
    note:
      "Live shipping rates for this supplier are confirmed at checkout for your full delivery address.",
  };
}

/**
 * Resolve shipping fee (kobo) from admin product.shipping config.
 * Does NOT invent a default flat rate. Returns 0 for free, configured fee for manual,
 * and null when fee must be calculated elsewhere (supplier) or is unknown.
 */
function feeKoboFromProduct(product, lineSubtotalKobo = 0) {
  const ship = (product && product.shipping) || {};
  const mode = ship.mode || "manual";
  if (mode === "free") return 0;
  if (mode === "manual") {
    const fee = Number(ship.feeKobo);
    return Number.isFinite(fee) && fee >= 0 ? Math.round(fee) : 0;
  }
  if (mode === "conditional") {
    const min = Number(ship.freeShippingMinOrderKobo) || 0;
    const fee = Number(ship.feeKobo);
    const feeSafe = Number.isFinite(fee) && fee >= 0 ? Math.round(fee) : 0;
    if (min > 0 && Number(lineSubtotalKobo) >= min) return 0;
    return feeSafe;
  }
  // supplier / unknown — no hardcoded fallback
  return null;
}

module.exports = {
  quoteProductShipping,
  feeKoboFromProduct,
};

