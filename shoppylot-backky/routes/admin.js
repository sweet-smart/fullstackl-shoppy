const express = require("express");
const Product = require("../models/Product");
const Order = require("../models/Order");
const User = require("../models/User");
const Supplier = require("../models/Supplier");
const { protect, requireAdmin } = require("../middleware/auth");
const { importFromUrl } = require("../services/supplierConnector");
const { testConnection: testCjConnection } = require("../services/cj");
const { submitPaidOrder } = require("../services/cjFulfillment");
const { cleanProductDescription } = require("../services/productDescription");
const { mergeProductImages } = require("../services/productImages");

const router = express.Router();
router.use(protect, requireAdmin);

function validateSupplier(supplier) {
  if (!supplier || !supplier.name) return false;
  // Manual / admin-uploaded products: no supplier identifiers required
  if (supplier.name === "Manual" || supplier.name === "Other" || supplier.name === "ShopiLots") {
    return true;
  }
  if (
    supplier.name === "CJ Dropshipping" &&
    ((supplier.sku && supplier.variantId) ||
      (supplier.productId && supplier.sourceUrl))
  ) return true;
  if (
    supplier.name === "JTLGO" && supplier.productId && supplier.sourceUrl && supplier.sku
  ) return true;
  if (
    supplier.name === "AliExpress" &&
    (supplier.sku || supplier.productId) &&
    supplier.sourceUrl
  ) return true;
  return false;
}

function getDuplicateFilter(product, sourceUrl) {
  const clauses = [{ "supplier.sourceUrl": sourceUrl }];
  if (product.supplier?.productId) {
    clauses.push({
      "supplier.name": product.supplier.name,
      "supplier.productId": product.supplier.productId,
    });
  }
  if (product.supplier?.productSku) {
    clauses.push({
      "supplier.name": product.supplier.name,
      "supplier.productSku": product.supplier.productSku,
    });
  }
  return { $or: clauses };
}

function getPreviewChecks(product) {
  const variants = Array.isArray(product.variants) ? product.variants : [];
  const supplierName = product.supplier?.name;
  const identifierChecks = variants.flatMap((variant, index) => {
    const hasVariantId = !!String(variant.supplierVariantId || variant.vid || "").trim();
    const hasRequiredSku = supplierName === "AliExpress" ||
      !!String(variant.variantSku || "").trim();
    if (hasVariantId && hasRequiredSku) return [];
    const label = String(variant.variantName || variant.variantKey || `#${index + 1}`).trim();
    const missing = [
      !hasVariantId && "supplier variant ID",
      !hasRequiredSku && "variant SKU",
    ].filter(Boolean).join(" and ");
    return [{ name: `Variant ${label} is missing ${missing}`, valid: false }];
  });
  return [
    { name: "Supplier product ID", valid: !!product.supplier?.productId },
    { name: "Product title", valid: !!product.title?.trim() },
    {
      name: "Product images",
      valid: Array.isArray(product.imageUrls) && product.imageUrls.length > 0,
    },
    {
      name: "Variant identifiers",
      valid: variants.length === 0 || variants.every((variant) =>
        String(variant.supplierVariantId || variant.vid || "").trim() &&
        (!["CJ Dropshipping", "JTLGO"].includes(supplierName) || String(variant.variantSku || "").trim())
      ),
    },
    ...identifierChecks,
    {
      name: "Inventory data",
      valid: product.inventoryKnown || variants.some((variant) => variant.inventoryKnown),
    },
  ];
}

function hasAvailableSupplierVariant(product) {
  const supplierName = product.supplier?.name;
  const variants = Array.isArray(product.variants) ? product.variants : [];
  if (variants.length) {
    return variants.some((variant) => {
      const variantId = String(variant.supplierVariantId || variant.vid || "").trim();
      const hasRequiredSku = supplierName === "AliExpress" ||
        !!String(variant.variantSku || "").trim();
      return variant.isAvailable !== false &&
        Number(variant.stock) > 0 &&
        !!variantId &&
        hasRequiredSku;
    });
  }

  return ["CJ Dropshipping", "JTLGO"].includes(supplierName) &&
    Number(product.stock) > 0 &&
    !!String(product.supplier?.variantId || "").trim() &&
    !!String(product.supplier?.sku || "").trim();
}

function activeVariantError(product) {
  const supplierName = product.supplier?.name;
  const variants = Array.isArray(product.variants) ? product.variants : [];
  const missingVariant = variants.find((variant) =>
    Number(variant.stock) > 0 &&
    (
      !String(variant.supplierVariantId || variant.vid || "").trim() ||
      (["CJ Dropshipping", "JTLGO"].includes(supplierName) && !String(variant.variantSku || "").trim())
    )
  );
  if (missingVariant) {
    const label = String(missingVariant.variantName || missingVariant.variantKey || "unnamed variant").trim();
    const missing = !String(missingVariant.supplierVariantId || missingVariant.vid || "").trim()
      ? "supplier variant ID"
      : "variant SKU";
    return `Variant "${label}" cannot be published without a ${missing}.`;
  }
  return "An active product needs at least one available, identifiable supplier variant.";
}

// GET /api/admin/dashboard
router.get("/dashboard", async (req, res) => {
  const [orders, revenue, customers, products] = await Promise.all([
    Order.countDocuments(),
    Order.aggregate([
      { $match: { status: { $in: ["paid", "processing", "shipped", "delivered"] } } },
      { $group: { _id: null, total: { $sum: "$totalKobo" } } },
    ]),
    User.countDocuments({ role: "customer" }),
    Product.countDocuments({ status: "active" }),
  ]);
  const recent = await Order.find().sort({ createdAt: -1 }).limit(5).lean();
  res.json({
    stats: {
      orders,
      revenueKobo: revenue[0]?.total || 0,
      customers,
      products,
    },
    recentOrders: recent,
  });
});

// Products CRUD
router.get("/products", async (req, res) => {
  const items = await Product.find({})
    .sort({ createdAt: -1 })
    .limit(500)
    .lean();
  res.json({
    items: items.map((item) => ({
      ...item,
      description: cleanProductDescription(item.description),
    })),
  });
});

router.get("/products/:id", async (req, res) => {
  const product = await Product.findById(req.params.id).lean();
  if (!product) return res.status(404).json({ error: "Product not found" });
  res.json({
    product: {
      ...product,
      description: cleanProductDescription(product.description),
    },
  });
});

router.post("/products", async (req, res) => {
  try {
    const supplierName = req.body.supplier?.name || "Manual";
    if (!req.body.supplier) req.body.supplier = { name: "Manual" };
    if (!validateSupplier(req.body.supplier)) {
      return res.status(400).json({
        error: "CJ and JTLGO products need a supplier variant SKU and ID; AliExpress products need a SKU and source URL.",
      });
    }
    // Manual products may be activated without supplier variant IDs
    const isManual = ["Manual", "Other", "ShopiLots"].includes(supplierName);
    if (!isManual && req.body.status === "active" && !hasAvailableSupplierVariant(req.body)) {
      return res.status(400).json({ error: activeVariantError(req.body) });
    }
    // Ensure generated colour/size variants are marked inventoryKnown
    if (Array.isArray(req.body.variants)) {
      req.body.variants = req.body.variants.map((v) => ({
        ...v,
        inventoryKnown: v.inventoryKnown != null ? v.inventoryKnown : true,
        isAvailable: v.isAvailable !== false,
        stock: Number(v.stock) || Number(req.body.stock) || 0,
        priceKobo: Number(v.priceKobo) || Number(req.body.priceKobo) || 0,
      }));
    }
    const p = await Product.create({
      ...req.body,
      description: cleanProductDescription(req.body.description),
    });
    res.status(201).json({ product: p });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.patch("/products/:id", async (req, res) => {
  const existing = await Product.findById(req.params.id);
  if (!existing) return res.status(404).json({ error: "Not found" });

  const update = { ...req.body };
  if (update.supplier) {
    const existingSupplier = existing.supplier?.toObject?.() || existing.supplier || {};
    update.supplier = { ...existingSupplier, ...update.supplier };
  }
  if (update.supplier && !validateSupplier(update.supplier)) {
    return res.status(400).json({
      error: "CJ and JTLGO products need a supplier variant SKU and ID; AliExpress products need a SKU and source URL.",
    });
  }
  const updateSupplierName = update.supplier?.name || existing.supplier?.name || "";
  const isManualUpdate = ["Manual", "Other", "ShopiLots"].includes(updateSupplierName);
  if (Array.isArray(update.variants)) {
    update.variants = update.variants.map((v) => ({
      ...v,
      inventoryKnown: v.inventoryKnown != null ? v.inventoryKnown : true,
      isAvailable: v.isAvailable !== false,
      stock: Number(v.stock) || Number(update.stock ?? existing.stock) || 0,
      priceKobo: Number(v.priceKobo) || Number(update.priceKobo ?? existing.priceKobo) || 0,
    }));
  }
  if (Array.isArray(update.imageUrls)) {
    update.imageUrls = mergeProductImages(existing.imageUrls, update.imageUrls);
  }
  if (Object.prototype.hasOwnProperty.call(update, "description")) {
    update.description = cleanProductDescription(update.description);
  }

  // Admin edit form only sends top-level supplier.sku / supplier.variantId / stock.
  // If the product has no usable variants yet, build one from those fields so
  // Active status and storefront listing can succeed.
  const existingVariants = Array.isArray(existing.variants) ? existing.variants : [];
  const hasUsableVariant = existingVariants.some(
    (v) =>
      String(v.supplierVariantId || v.vid || "").trim() &&
      Number(v.stock || 0) > 0
  );
  const supplierSku = String(update.supplier?.sku || existing.supplier?.sku || "").trim();
  const supplierVariantId = String(
    update.supplier?.variantId || existing.supplier?.variantId || ""
  ).trim();
  const nextStock = Object.prototype.hasOwnProperty.call(update, "stock")
    ? Number(update.stock) || 0
    : Number(existing.stock) || 0;

  if (!hasUsableVariant && supplierVariantId && supplierSku && nextStock > 0) {
    update.variants = [
      {
        shopilotsVariantId: `v_${Date.now().toString(36)}`,
        supplierVariantId,
        vid: supplierVariantId,
        variantSku: supplierSku,
        variantName: existing.title || "Default",
        variantKey: "",
        attributes: {},
        imageUrl: (Array.isArray(update.imageUrls) ? update.imageUrls[0] : null)
          || (Array.isArray(existing.imageUrls) ? existing.imageUrls[0] : "")
          || "",
        priceKobo: Number(update.priceKobo ?? existing.priceKobo) || 0,
        supplierPrice: null,
        stock: nextStock,
        isAvailable: true,
        inventoryKnown: true,
        originCountryCode: existing.supplier?.originCountryCode || "CN",
      },
    ];
    update.stock = nextStock;
  }

  const nextProduct = { ...existing.toObject(), ...update };
  if (!isManualUpdate && update.status === "active" && !hasAvailableSupplierVariant(nextProduct)) {
    return res.status(400).json({
      error:
        activeVariantError(nextProduct) +
        " Set Stock above 0 and a real CJ variant ID (UUID), not a SKU. Prefer re-importing or using resync-variants.",
    });
  }

  const p = await Product.findByIdAndUpdate(req.params.id, update, {
    new: true,
    runValidators: true,
  });
  if (!p) return res.status(404).json({ error: "Not found" });
  res.json({ product: p });
});

router.delete("/products/:id", async (req, res) => {
  await Product.findByIdAndDelete(req.params.id);
  res.json({ ok: true });
});

// Preview supplier details without creating a catalogue entry.
router.post("/import/preview", async (req, res) => {
  try {
    const url = String(req.body.url || "").trim();
    if (!url) return res.status(400).json({ error: "url required" });
    const product = await importFromUrl(url, { destinationCountry: req.body.destinationCountry });
    const duplicate = await Product.findOne(getDuplicateFilter(product, url))
      .select("_id shopilotsId title")
      .lean();
    res.json({
      product,
      duplicate: duplicate
        ? { id: duplicate._id, shopilotsId: duplicate.shopilotsId, title: duplicate.title }
        : null,
      validation: getPreviewChecks(product),
    });
  } catch (err) {
    console.error("Supplier preview failed:", err.message);
    res.status(400).json({ error: err.message || "Import preview failed" });
  }
});

// Import from supplier URL (AliExpress / Alibaba / CJ)
router.post("/import", async (req, res) => {
  try {
    const {
      url,
      destinationCountry,
      supplierName: expectedSupplierName,
      priceKobo,
      title,
      description,
      category,
      subcategory,
      brand,
      productType,
      tags,
      imageUrls,
      status,
      variants: variantSettings,
      availableStock,
      shipping: shippingInput,
      sizeGuide: sizeGuideInput,
    } = req.body;
    const sourceUrl = String(url || "").trim();
    if (!sourceUrl) return res.status(400).json({ error: "url required" });
    const basePrice = Number(priceKobo);
    if (!Number.isSafeInteger(basePrice) || basePrice <= 0) {
      return res.status(400).json({ error: "A valid selling price is required" });
    }
    const data = await importFromUrl(sourceUrl, { destinationCountry });
    const supplierName = data.supplier?.name;
    if (!["CJ Dropshipping", "AliExpress", "JTLGO"].includes(supplierName)) {
      return res.status(400).json({ error: "This supplier is not supported for import." });
    }
    if (expectedSupplierName && expectedSupplierName !== supplierName) {
      return res.status(400).json({ error: "The selected supplier does not match the product URL." });
    }
    if (!data.supplier.productId) {
      return res.status(400).json({ error: "The supplier response did not include a product ID." });
    }

    const duplicate = await Product.findOne(getDuplicateFilter(data, sourceUrl))
      .select("_id shopilotsId")
      .lean();
    if (duplicate) {
      return res.status(409).json({
        error: `This supplier product is already imported${duplicate.shopilotsId ? ` as ${duplicate.shopilotsId}` : ""}.`,
        productId: duplicate._id,
      });
    }

    const selectedImages = Array.isArray(imageUrls) ? imageUrls : data.imageUrls;
    const safeImages = [...new Set(selectedImages.filter((image) =>
      typeof image === "string" &&
      (image.startsWith("https://") || image.startsWith("/uploads/"))
    ))];
    if (!safeImages.length) {
      return res.status(400).json({ error: "Select at least one valid product image." });
    }
    const productTitle = String(title || data.title || "").trim();
    if (!productTitle) return res.status(400).json({ error: "A product title is required." });

    const productStatus = ["active", "draft"].includes(status) ? status : "draft";
    const requestedVariants = Array.isArray(variantSettings)
      ? variantSettings.filter((item) => item && typeof item === "object")
      : [];
    const variantData = Array.isArray(data.variants) ? data.variants : [];
    const importedVariants = variantData.map((variant, index) => {
      const requested = requestedVariants.find((item) =>
        (variant.supplierVariantId &&
          String(item.supplierVariantId || "") === String(variant.supplierVariantId)) ||
        (!variant.supplierVariantId && Number(item.sourceIndex) === index)
      ) || {};
      const price = Number(requested.priceKobo ?? basePrice);
      if (!Number.isSafeInteger(price) || price <= 0) {
        throw new Error(`Enter a valid selling price for variant ${variant.variantName || index + 1}.`);
      }

      // Supplier-reported stock is stored separately and never overwritten by admin stock.
      const supplierStock = Number(variant.stock) || 0;
      const inventoryKnown = !!variant.inventoryKnown;
      let stock = supplierStock;
      const manualStock = requested.stock;
      if (manualStock !== undefined && manualStock !== null && manualStock !== "") {
        stock = Number(manualStock);
      } else if (!inventoryKnown && productStatus === "draft") {
        stock = 0;
      }
      if (!Number.isSafeInteger(stock) || stock < 0 || stock > 100000) {
        throw new Error(`Enter valid ShopiLots stock for variant ${variant.variantName || index + 1}.`);
      }

      const supplierVariantId = String(variant.supplierVariantId || variant.vid || "").trim();
      const variantSku = String(variant.variantSku || "").trim();
      const canSell = supplierName === "AliExpress"
        ? !!supplierVariantId
        : !!supplierVariantId && !!variantSku;
      const enabled = requested.enabled !== false;
      return {
        supplierVariantId,
        vid: supplierVariantId,
        variantSku,
        variantName: String(variant.variantName || ""),
        variantKey: String(variant.variantKey || ""),
        attributes: (() => {
          const attrs = { ...(variant.attributes || {}) };
          const color = String(requested.color || variant.color || "").trim();
          const size = String(requested.size || variant.size || "").trim();
          if (color) { attrs.Colour = color; attrs.Color = color; attrs.colour = color; }
          if (size) { attrs.Size = size; attrs.size = size; }
          return attrs;
        })(),
        color: String(requested.color || variant.color || "").trim(),
        size: String(requested.size || variant.size || "").trim(),
        supplierCost: variant.supplierCost ?? null,
        supplierCurrency: String(variant.supplierCurrency || data.supplier.currency || ""),
        priceKobo: price,
        imageUrl: String(requested.imageUrl || variant.imageUrl || "").trim(),
        stock,
        supplierStock: inventoryKnown ? supplierStock : null,
        inventoryKnown,
        isAvailable: enabled && canSell && stock > 0,
        originCountryCode: String(variant.originCountryCode || "CN"),
      };
    });

    // Product-level stock = sum of all variants with stock, so the home page can list
    // the product. Cart/checkout still require isAvailable + real supplier VID.
    let stock = importedVariants.length
      ? importedVariants.reduce((sum, variant) => sum + (Number(variant.stock) > 0 ? Number(variant.stock) : 0), 0)
      : Number(data.stock) || 0;
    if (!importedVariants.length && supplierName === "AliExpress") {
      if (availableStock === undefined) {
        stock = productStatus === "draft" && !data.inventoryKnown
          ? 0
          : Number(data.stock) || 0;
      } else {
        stock = Number(availableStock);
        if (data.inventoryKnown && stock > Number(data.stock || 0)) {
          return res.status(400).json({
            error: "Manual stock cannot exceed the stock reported by AliExpress.",
          });
        }
      }
    }
    if (
      !Number.isSafeInteger(stock) ||
      stock < 0 ||
      (!importedVariants.length &&
        supplierName === "AliExpress" &&
        availableStock !== undefined &&
        stock > 100000)
    ) {
      return res.status(400).json({ error: "Set a valid available stock quantity." });
    }
    const publishCandidate = {
      supplier: data.supplier,
      variants: importedVariants,
      stock,
    };
    if (productStatus === "active" && !hasAvailableSupplierVariant(publishCandidate)) {
      return res.status(400).json({ error: activeVariantError(publishCandidate) });
    }

    const firstAvailableVariant = importedVariants.find((variant) => variant.isAvailable);
    const supplier = {
      ...data.supplier,
      destinationCountry: data.supplier.destinationCountry || String(destinationCountry || "NG").toUpperCase(),
      sku: firstAvailableVariant?.variantSku || data.supplier.sku || "",
      variantId: firstAvailableVariant?.supplierVariantId || data.supplier.variantId || "",
      sourceUrl,
      importedAt: new Date(),
    };
    const pricedVariants = importedVariants.filter((variant) => variant.isAvailable);
    const productPrice = pricedVariants.length
      ? pricedVariants.reduce(
        (lowest, variant) => Math.min(lowest, variant.priceKobo),
        Number.MAX_SAFE_INTEGER
      )
      : basePrice;
    const product = await Product.create({
      title: productTitle,
      description: cleanProductDescription(description ?? data.description ?? ""),
      brand: String(brand ?? data.brand ?? "").slice(0, 120),
      priceKobo: productPrice,
      category: String(category || data.category || "Other").slice(0, 100),
      subcategory: String(subcategory || data.subcategory || "").slice(0, 100),
      productType: String(productType || data.productType || "").slice(0, 100),
      tags: Array.isArray(tags)
        ? tags.map((tag) => String(tag).trim()).filter(Boolean).slice(0, 30)
        : [],
      imageUrls: safeImages,
      supplier,
      variants: importedVariants,
      stock,
      inventoryKnown: !!data.inventoryKnown ||
        importedVariants.some((variant) => variant.inventoryKnown),
      weight: data.weight || {},
      dimensions: data.dimensions || {},
      sizeGuide: (() => {
        if (!sizeGuideInput || typeof sizeGuideInput !== "object") return { headers: [], rows: [] };
        const headers = Array.isArray(sizeGuideInput.headers)
          ? sizeGuideInput.headers.map((h) => String(h).slice(0, 40)).filter(Boolean).slice(0, 12)
          : [];
        const rows = Array.isArray(sizeGuideInput.rows)
          ? sizeGuideInput.rows.slice(0, 40).map((row) => {
              const out = {};
              headers.forEach((h) => { out[h] = String(row?.[h] ?? "").slice(0, 40); });
              return out;
            })
          : [];
        return { headers, rows };
      })(),
      shipping: (() => {
        const mode = ["free", "manual", "supplier"].includes(shippingInput?.mode)
          ? shippingInput.mode
          : "manual";
        let feeKobo = 0;
        if (mode === "manual") {
          feeKobo = Number(shippingInput?.feeKobo);
          if (!Number.isSafeInteger(feeKobo) || feeKobo < 0) feeKobo = 0;
        } else if (mode === "supplier") {
          feeKobo = Number(shippingInput?.feeKobo ?? data.shipping?.feeKobo) || 0;
        }
        return {
          mode,
          feeKobo: mode === "free" ? 0 : feeKobo,
          method: String(shippingInput?.method || data.shipping?.method || "").slice(0, 120),
          warehouse: String(shippingInput?.warehouse || data.shipping?.warehouse || "").slice(0, 120),
          destination: String(shippingInput?.destination || data.shipping?.destination || "").slice(0, 120),
          estimatedDelivery: String(
            shippingInput?.estimatedDelivery || data.shipping?.estimatedDelivery || ""
          ).slice(0, 120),
        };
      })(),
      status: productStatus,
      importStatus: "imported",
      importedAt: new Date(),
      syncedAt: new Date(),
    });
    res.status(201).json({ product });
  } catch (err) {
    console.error("Supplier import failed:", err.message);
    const statusCode = err.code === 11000 ? 409 : 400;
    res.status(statusCode).json({
      error: err.code === 11000
        ? "This supplier product is already imported."
        : err.message || "Import failed",
    });
  }
});

/**
 * POST /api/admin/products/:id/resync-variants
 * Re-fetch real supplier variants for an existing product using its stored
 * supplier product ID / source URL. Updates supplierVariantId, SKU, stock and
 * attributes only when a verified match is found. Never invents IDs.
 * Preserves title, images, description, pricing and status (except when the
 * product is active and no longer has any orderable variant — then demote to draft).
 */
router.post("/products/:id/resync-variants", async (req, res) => {
  try {
    const existing = await Product.findById(req.params.id);
    if (!existing) return res.status(404).json({ error: "Product not found" });

    const sourceUrl = existing.supplier?.sourceUrl;
    const supplierName = existing.supplier?.name;
    if (!sourceUrl || !["CJ Dropshipping", "AliExpress"].includes(supplierName)) {
      return res.status(400).json({
        error: "This product has no recoverable supplier source URL.",
      });
    }

    const fresh = await importFromUrl(sourceUrl);
    if (!fresh?.supplier?.productId) {
      return res.status(400).json({
        error: "Supplier did not return a product ID during resync.",
      });
    }

    const freshVariants = Array.isArray(fresh.variants) ? fresh.variants : [];
    if (!freshVariants.length) {
      return res.status(400).json({
        error: "Supplier returned no variants. Product left unchanged.",
      });
    }

    // Preserve existing selling prices and shopilotsVariantIds where we can match
    const previous = Array.isArray(existing.variants) ? existing.variants : [];
    const merged = freshVariants.map((freshVariant, index) => {
      const vid = String(freshVariant.supplierVariantId || freshVariant.vid || "").trim();
      const sku = String(freshVariant.variantSku || "").trim();
      const match =
        previous.find(
          (p) =>
            (vid && String(p.supplierVariantId || p.vid || "") === vid) ||
            (sku && String(p.variantSku || "") === sku)
        ) || previous[index];

      return {
        shopilotsVariantId: match?.shopilotsVariantId || undefined,
        shopilotsSku: match?.shopilotsSku || undefined,
        supplierVariantId: vid,
        vid,
        variantSku: sku,
        variantName: String(freshVariant.variantName || match?.variantName || ""),
        variantKey: String(freshVariant.variantKey || match?.variantKey || ""),
        attributes: freshVariant.attributes || match?.attributes || {},
        color: String(freshVariant.color || ""),
        size: String(freshVariant.size || ""),
        supplierCost: freshVariant.supplierCost ?? match?.supplierCost ?? null,
        supplierCurrency: String(
          freshVariant.supplierCurrency || match?.supplierCurrency || ""
        ),
        priceKobo: Number.isSafeInteger(Number(match?.priceKobo))
          ? Number(match.priceKobo)
          : Number(existing.priceKobo) || 0,
        imageUrl: String(freshVariant.imageUrl || match?.imageUrl || ""),
        stock: Number(freshVariant.stock) || 0,
        inventoryKnown: !!freshVariant.inventoryKnown,
        isAvailable:
          !!vid &&
          (supplierName !== "CJ Dropshipping" || !!sku) &&
          Number(freshVariant.stock) > 0 &&
          freshVariant.isAvailable !== false,
        originCountryCode: String(
          freshVariant.originCountryCode || match?.originCountryCode || "CN"
        ),
      };
    });

    const stock = merged.reduce(
      (sum, v) => sum + (v.isAvailable ? Number(v.stock) || 0 : 0),
      0
    );
    const hasOrderable = merged.some((v) => v.isAvailable);
    let nextStatus = existing.status;
    if (existing.status === "active" && !hasOrderable) {
      nextStatus = "draft";
    }

    existing.variants = merged;
    existing.stock = stock;
    existing.inventoryKnown =
      !!fresh.inventoryKnown || merged.some((v) => v.inventoryKnown);
    existing.supplier = {
      ...(existing.supplier?.toObject?.() || existing.supplier || {}),
      productId: fresh.supplier.productId || existing.supplier.productId,
      productSku: fresh.supplier.productSku || existing.supplier.productSku,
      sku: merged.find((v) => v.isAvailable)?.variantSku || existing.supplier.sku,
      variantId:
        merged.find((v) => v.isAvailable)?.supplierVariantId ||
        existing.supplier.variantId,
      sourceUrl,
    };
    existing.status = nextStatus;
    existing.syncedAt = new Date();
    // Refresh description only if the existing one is empty or looks broken
    if (
      !existing.description ||
      /[<>]{2,}|\[\s*\]|\{\s*\}/.test(existing.description)
    ) {
      existing.description = cleanProductDescription(
        fresh.description || existing.description || ""
      );
    }
    await existing.save();

    res.json({
      product: existing,
      message: hasOrderable
        ? `Resynced ${merged.length} variant(s); ${merged.filter((v) => v.isAvailable).length} orderable.`
        : `Resynced ${merged.length} variant(s) but none are currently orderable. Product set to draft.`,
      demotedToDraft: existing.status === "draft" && nextStatus === "draft",
    });
  } catch (err) {
    console.error("Variant resync failed:", err.message);
    res.status(400).json({ error: err.message || "Variant resync failed" });
  }
});

// ─── Orders management ───────────────────────────────────────────────
const {
  activateOrder,
  applyFulfilmentUpdate,
  buildTimeline,
  timelineProgressPercent,
  STAGE_LABELS,
  FULFILMENT_STAGES,
} = require("../services/trackingSync");

router.post("/orders/:id/cj-retry", async (req, res) => {
  const order = await submitPaidOrder(req.params.id, { retryFailed: true });
  if (!order) return res.status(404).json({ error: "Order not found" });
  res.json({ order });
});

/** Summary cards for orders management */
router.get("/orders/stats", async (_req, res) => {
  const [
    total,
    pendingPayment,
    paid,
    awaitingActivation,
    activated,
    processing,
    inTransit,
    delivered,
    cancelled,
  ] = await Promise.all([
    Order.countDocuments(),
    Order.countDocuments({
      $or: [{ paymentStatus: "pending" }, { status: "pending", paymentStatus: { $ne: "paid" } }],
    }),
    Order.countDocuments({
      $or: [{ paymentStatus: "paid" }, { status: { $in: ["paid", "processing", "shipped", "out_for_delivery", "delivered"] } }],
    }),
    Order.countDocuments({ fulfilmentStage: "awaiting_activation" }),
    Order.countDocuments({ fulfilmentStage: "activated" }),
    Order.countDocuments({
      fulfilmentStage: { $in: ["processing_supplier", "warehouse", "consolidation"] },
    }),
    Order.countDocuments({
      fulfilmentStage: {
        $in: [
          "handed_to_courier",
          "shipped_air",
          "shipped_sea",
          "in_international_transit",
          "landed_destination",
          "customs",
          "local_dispatch",
          "out_for_delivery",
        ],
      },
    }),
    Order.countDocuments({
      $or: [{ fulfilmentStage: "delivered" }, { status: "delivered" }],
    }),
    Order.countDocuments({
      $or: [
        { fulfilmentStage: { $in: ["cancelled", "refunded"] } },
        { status: { $in: ["cancelled", "refunded"] } },
      ],
    }),
  ]);
  res.json({
    stats: {
      total,
      newOrders: pendingPayment,
      paid,
      awaitingActivation,
      activated,
      processing,
      inTransit,
      delivered,
      cancelled,
    },
  });
});

router.get("/orders", async (req, res) => {
  const filter = {};
  if (req.query.status) filter.status = req.query.status;
  if (req.query.paymentStatus) filter.paymentStatus = req.query.paymentStatus;
  if (req.query.fulfilmentStage) filter.fulfilmentStage = req.query.fulfilmentStage;
  if (req.query.q) {
    const q = String(req.query.q).trim();
    const rx = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    filter.$or = [
      { orderNumber: rx },
      { shopilotsTrackingRef: rx },
      { "address.fullName": rx },
      { "address.email": rx },
      { "address.phone": rx },
      { paymentRef: rx },
      { supplierOrderRef: rx },
    ];
  }
  if (req.query.from || req.query.to) {
    filter.createdAt = {};
    if (req.query.from) filter.createdAt.$gte = new Date(req.query.from);
    if (req.query.to) filter.createdAt.$lte = new Date(req.query.to);
  }
  const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 100));
  const orders = await Order.find(filter)
    .populate("userId", "name email phone")
    .sort({ createdAt: -1 })
    .limit(limit)
    .lean();
  res.json({ orders, stages: STAGE_LABELS });
});

router.get("/orders/:id", async (req, res) => {
  const order = await Order.findById(req.params.id)
    .populate("userId", "name email phone")
    .populate("activatedBy", "name email")
    .lean();
  if (!order) return res.status(404).json({ error: "Order not found" });
  res.json({
    order,
    timeline: buildTimeline(order),
    progress: timelineProgressPercent(order),
    stages: STAGE_LABELS,
    fulfilmentStages: FULFILMENT_STAGES,
  });
});

router.post("/orders/:id/activate", async (req, res) => {
  try {
    const order = await activateOrder(req.params.id, req.user);
    if (!order) return res.status(404).json({ error: "Order not found" });
    res.json({
      order,
      timeline: buildTimeline(order),
      progress: timelineProgressPercent(order),
    });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message || "Activation failed" });
  }
});

router.patch("/orders/:id/fulfilment", async (req, res) => {
  try {
    const order = await applyFulfilmentUpdate(req.params.id, req.body || {}, req.user);
    if (!order) return res.status(404).json({ error: "Order not found" });
    res.json({
      order,
      timeline: buildTimeline(order),
      progress: timelineProgressPercent(order),
    });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message || "Update failed" });
  }
});

router.post("/orders/:id/notes", async (req, res) => {
  const body = String(req.body?.body || req.body?.note || "").trim();
  if (!body) return res.status(400).json({ error: "Note text is required" });
  const order = await Order.findById(req.params.id);
  if (!order) return res.status(404).json({ error: "Order not found" });
  order.adminNotes = order.adminNotes || [];
  order.adminNotes.push({
    body: body.slice(0, 4000),
    createdAt: new Date(),
    adminId: req.user._id,
    adminName: req.user.name || req.user.email || "admin",
  });
  await order.save();
  res.json({ order });
});

// Customers
router.get("/customers", async (req, res) => {
  const customers = await User.find({ role: "customer" })
    .select("-passwordHash")
    .sort({ createdAt: -1 })
    .limit(200)
    .lean();
  res.json({ customers });
});

// Suppliers
router.post("/suppliers/cj/test", async (_req, res) => {
  try {
    await testCjConnection();
    res.json({ connected: true });
  } catch (error) {
    console.error("CJ connection test failed:", error.message);
    res.status(502).json({
      error: "CJ API connection failed. Check the server's CJ_API_KEY configuration.",
    });
  }
});

router.get("/suppliers", async (req, res) => {
  const list = await Supplier.find({ type: "cj" }).lean();
  if (!list.length) list.push({ name: "CJ Dropshipping", type: "cj", isActive: true });
  res.json({ suppliers: list });
});

module.exports = router;
