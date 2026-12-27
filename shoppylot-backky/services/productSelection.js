
/**
 * Resolve unit price in kobo for a quantity, applying bulk tiers when configured.
 * Tiers: sorted by minQty ascending; highest qualifying tier wins.
 */
function applyBulkUnitPrice(product, basePriceKobo, quantity) {
  const qty = Math.max(1, Number(quantity) || 1);
  let unit = Number(basePriceKobo);
  const bulk = product.bulkPricing;
  if (!bulk || !bulk.enabled || !Array.isArray(bulk.tiers) || !bulk.tiers.length) {
    return unit;
  }
  const tiers = bulk.tiers
    .map((t) => ({
      minQty: Number(t.minQty),
      priceKobo: Number(t.priceKobo),
    }))
    .filter((t) => Number.isFinite(t.minQty) && t.minQty >= 2 && Number.isFinite(t.priceKobo) && t.priceKobo > 0)
    .sort((a, b) => a.minQty - b.minQty);

  let applied = null;
  for (const tier of tiers) {
    if (qty >= tier.minQty) applied = tier;
  }
  if (applied) unit = applied.priceKobo;
  return unit;
}

function selectionError(message) {
  const error = new Error(message);
  error.status = 409;
  return error;
}

/**
 * Resolve a cart/checkout line to a concrete product variant.
 *
 * Matching priority:
 * 1. Internal ShopiLots variant ID (shopilotsVariantId) — preferred cart identifier
 * 2. Supplier variant ID / VID — accepted for backwards compatibility
 * 3. If only one available variant exists and no ID was sent, use that variant
 *
 * Never treats a locally generated MongoDB _id or a product-level ID as a variant ID.
 */
/** Suppliers that can be fulfilled through checkout. */
const CHECKOUT_SUPPLIERS = ["CJ Dropshipping", "AliExpress", "JTLGO"];
const MANUAL_SUPPLIERS = ["Manual", "Other", "ShopiLots", ""];

function isManualSupplier(name) {
  const n = String(name || "").trim();
  return !n || MANUAL_SUPPLIERS.includes(n);
}

function isCheckoutSupplier(name) {
  const n = String(name || "").trim();
  return CHECKOUT_SUPPLIERS.includes(n) || isManualSupplier(n);
}

function selectProductOption(product, requestedVariantId, quantity, requestedName) {
  const variants = Array.isArray(product.variants) ? product.variants : [];
  if (!variants.length) {
    // Legacy / simple products: no variant rows.
    // Dropship suppliers need a supplier variant ID for fulfilment.
    // Manual/Other products only need positive ShopiLots stock.
    const supplierName = product.supplier?.name;
    const supplierVariantId = String(product.supplier?.variantId || "").trim();
    const stock = Number(product.stock || 0);
    if (!isManualSupplier(supplierName) && !supplierVariantId) {
      throw selectionError(
        "This product has no identifiable supplier variant. It cannot be purchased until it is re-imported or corrected."
      );
    }
    if (stock < 1) {
      throw selectionError("This product is out of stock.");
    }
    const legacyBase = Number(product.priceKobo);
    if (!Number.isSafeInteger(legacyBase) || legacyBase < 1) {
      throw selectionError("This product does not have a valid selling price.");
    }
    return {
      variant: null,
      priceKobo: applyBulkUnitPrice(product, legacyBase, quantity),
      stock,
      supplierSku: product.supplier?.sku || "",
      supplierVariantId: supplierVariantId || product.supplier?.sku || product.shopilotsId || String(product._id || ""),
      variantName: "",
      variantAttributes: {},
    };
  }

  const variantId = String(requestedVariantId || "").trim();
  let variant = null;

  if (variantId) {
    // Prefer the internal ShopiLots variant ID that the storefront should send
    variant = variants.find(
      (item) => String(item.shopilotsVariantId || "") === variantId
    );
    // Fall back to supplier VID for older cart entries
    if (!variant) {
      variant = variants.find(
        (item) =>
          String(item.supplierVariantId || "") === variantId ||
          String(item.vid || "") === variantId
      );
    }
  }

  // Missing or outdated ID: match the option name the customer picked, only if unambiguous.
  const wanted = String(requestedName || "").trim().toLowerCase();
  if (!variant && wanted) {
    const named = variants.filter(
      (item) => String(item.variantName || item.variantKey || "").trim().toLowerCase() === wanted
    );
    if (named.length === 1) variant = named[0];
  }

  if (!variant && !variantId) {
    // No variant ID provided — only auto-select when there is exactly one available option
    const available = variants.filter(
      (item) => item.isAvailable !== false && Number(item.stock || 0) > 0
    );
    if (available.length === 1) {
      variant = available[0];
    }
  }

  if (!variant) {
    if (!variantId) {
      throw selectionError(
        "Choose a product option (colour/size) before continuing."
      );
    }
    throw selectionError(
      "Choose a valid product option before continuing. The selected variant is not part of this product."
    );
  }

  if (variant.isAvailable === false || Number(variant.stock || 0) < 1) {
    throw selectionError("This product option is no longer available.");
  }
  if (Number(variant.stock) < quantity) {
    throw selectionError("There is not enough stock for this product option.");
  }

  const basePriceKobo = Number(variant.priceKobo ?? product.priceKobo);
  if (!Number.isSafeInteger(basePriceKobo) || basePriceKobo < 1) {
    throw selectionError(
      "This product option does not have a valid selling price."
    );
  }
  const priceKobo = applyBulkUnitPrice(product, basePriceKobo, quantity);
  if (!Number.isSafeInteger(priceKobo) || priceKobo < 1) {
    throw selectionError(
      "This product option does not have a valid selling price."
    );
  }

  // Dropship fulfilment needs a supplier variant ID; manual catalogue items do not.
  const supplierName = product.supplier?.name;
  let supplierVariantId = String(
    variant.supplierVariantId || variant.vid || ""
  ).trim();
  if (!supplierVariantId && !isManualSupplier(supplierName)) {
    throw selectionError(
      "This product option is missing a supplier variant ID and cannot be fulfilled. Please contact support or choose another option."
    );
  }
  if (!supplierVariantId) {
    supplierVariantId =
      String(variant.shopilotsVariantId || variant.shopilotsSku || "").trim() ||
      String(product.shopilotsId || product._id || "manual");
  }

  const attributes =
    variant.attributes instanceof Map
      ? Object.fromEntries(variant.attributes)
      : variant.attributes && typeof variant.attributes === "object"
        ? variant.attributes
        : {};

  return {
    variant,
    priceKobo,
    stock: Number(variant.stock),
    supplierSku: variant.variantSku || "",
    supplierVariantId,
    variantName: variant.variantName || variant.variantKey || "",
    variantAttributes: attributes,
  };
}

module.exports = {
  selectProductOption,
  applyBulkUnitPrice,
  isCheckoutSupplier,
  isManualSupplier,
  CHECKOUT_SUPPLIERS,
};
