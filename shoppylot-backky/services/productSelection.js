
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
function selectProductOption(product, requestedVariantId, quantity) {
  const variants = Array.isArray(product.variants) ? product.variants : [];
  if (!variants.length) {
    // Legacy single-variant products that store supplier info only on the product
    const supplierVariantId = String(product.supplier?.variantId || "").trim();
    if (!supplierVariantId) {
      throw selectionError(
        "This product has no identifiable supplier variant. It cannot be purchased until it is re-imported or corrected."
      );
    }
    const legacyBase = Number(product.priceKobo);
    return {
      variant: null,
      priceKobo: applyBulkUnitPrice(product, legacyBase, quantity),
      stock: Number(product.stock || 0),
      supplierSku: product.supplier?.sku || "",
      supplierVariantId,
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
  } else {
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

  // Require a real supplier variant ID for fulfilment
  const supplierVariantId = String(
    variant.supplierVariantId || variant.vid || ""
  ).trim();
  if (!supplierVariantId) {
    throw selectionError(
      "This product option is missing a supplier variant ID and cannot be fulfilled. Please contact support or choose another option."
    );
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

module.exports = { selectProductOption, applyBulkUnitPrice };
