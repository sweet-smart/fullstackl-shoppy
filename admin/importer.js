(function () {
  "use strict";

  if (!window.ShopiLotsAPI || !ShopiLotsAPI.isLoggedIn() || !ShopiLotsAPI.isAdmin()) {
    const status = document.getElementById("authStatus");
    status.textContent = "Admin login required. Redirecting…";
    status.className = "small text-danger";
    setTimeout(() => { location.href = "/admin/login.html?next=admin/import.html"; }, 800);
    return;
  }

  const byId = (id) => document.getElementById(id);
  const SIZE_OPTIONS = ["XS","S","M","L","XL","XXL","XXXL","One Size"];
  const COLOR_OPTIONS = [
    "Blue","Light Blue","Baby Blue","Sky Blue","Navy Blue","Royal Blue","Turquoise","Teal",
    "Pink","Light Pink","Baby Pink","Hot Pink","Rose Pink","Dusty Pink","Deep Pink",
    "Red","Dark Red","Burgundy","Wine","Wine Red","Maroon",
    "Green","Light Green","Dark Green","Olive Green","Mint Green","Emerald Green",
    "Purple","Light Purple","Lavender","Lilac","Dark Purple",
    "Yellow","Light Yellow","Mustard","Orange","Peach",
    "Black","White","Cream","Beige","Brown","Chocolate Brown","Grey","Silver","Gold","Khaki","Multicolor"
  ];
  const state = { product: null, url: "", duplicate: null };

  byId("authStatus").textContent = "Signed in as admin · API " + ShopiLotsAPI.base;

  const connectButton = byId("btnConnectAliExpress");
  const aliExpressStatus = byId("aliexpressStatus");
  const oauthResult = new URLSearchParams(location.search).get("aliexpress");

  const oauthDetail = new URLSearchParams(location.search).get("detail");
  if (oauthResult === "connected") {
    aliExpressStatus.textContent = "AliExpress connected successfully.";
    aliExpressStatus.className = "small text-success";
  } else if (oauthResult) {
    aliExpressStatus.textContent =
      oauthResult === "missing_code" ? "AliExpress did not return an authorization code." :
      oauthResult === "invalid_state" ? "Authorization expired or could not be verified. Try connecting again." :
      ("AliExpress connection failed" +
        (oauthDetail ? ": " + oauthDetail : ". Check App Key, Secret, and that the callback URL matches AliExpress console."));
    aliExpressStatus.className = "small text-danger";
  }

  async function loadAliExpressStatus() {
    try {
      const status = await ShopiLotsAPI.request("/api/aliexpress/status");
      if (status.connected) {
        aliExpressStatus.textContent = "Connected" +
          (status.account ? " · " + status.account : "") +
          (status.expiresAt ? " · expires " + new Date(status.expiresAt).toLocaleDateString() : "");
        aliExpressStatus.className = "small text-success";
        connectButton.innerHTML = '<i class="bi bi-arrow-repeat me-1"></i> Reconnect AliExpress';
      } else {
        const cb = status.config && status.config.callbackUrl;
        aliExpressStatus.textContent = cb
          ? "AliExpress is not connected yet. Callback must be: " + cb
          : "AliExpress is not connected yet. Set ALIEXPRESS_* env vars on Render.";
        aliExpressStatus.className = "small text-muted";
      }
    } catch (error) {
      aliExpressStatus.textContent = error.message || "Could not check AliExpress connection.";
      aliExpressStatus.className = "small text-danger";
    }
  }

  connectButton.addEventListener("click", async () => {
    connectButton.disabled = true;
    connectButton.textContent = "Opening AliExpress…";
    try {
      const result = await ShopiLotsAPI.request("/api/aliexpress/connect");
      if (!result.url) throw new Error("Backend did not return an AliExpress authorization URL.");
      if (result.callbackUrl) {
        console.info("[ShopiLots] AliExpress callback URL (must match console):", result.callbackUrl);
      }
      location.assign(result.url);
    } catch (error) {
      const extra = error.data && error.data.config && error.data.config.callbackUrl
        ? " Callback: " + error.data.config.callbackUrl
        : "";
      aliExpressStatus.textContent = (error.message || "Could not start AliExpress authorization.") + extra;
      aliExpressStatus.className = "small text-danger";
      connectButton.disabled = false;
      connectButton.textContent = "Connect AliExpress";
    }
  });

  loadAliExpressStatus();

  function showMessage(text, success) {
    const message = byId("formMsg");
    message.textContent = text;
    message.className = "small mt-3 mb-0 " + (success ? "text-success" : "text-danger");
    message.hidden = false;
  }

  function setActionButtons(disabled) {
    byId("btnDraft").disabled = disabled || !!state.duplicate;
    byId("btnPublish").disabled = disabled || !!state.duplicate;
  }

  function addImage(url, title, index) {
    if (!(url.startsWith("https://") || url.startsWith("/uploads/"))) return;
    const label = document.createElement("label");
    label.className = "import-image";
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.checked = true;
    checkbox.value = url;
    checkbox.setAttribute("aria-label", "Import image " + (index + 1));
    const image = document.createElement("img");
    image.src = url;
    image.alt = title + " image " + (index + 1);
    image.loading = "lazy";
    image.onerror = () => { label.hidden = true; };
    const number = document.createElement("span");
    number.textContent = String(index + 1);
    label.append(checkbox, image, number);
    byId("previewImages").appendChild(label);
  }

  function addVariant(variant, index, supplier) {
    const row = document.createElement("div");
    row.className = "variant-row";
    row.dataset.sourceIndex = String(index);
    row.dataset.supplierVariantId = String(variant.supplierVariantId || variant.vid || "");

    const enableWrap = document.createElement("label");
    enableWrap.className = "variant-enable";
    const enabled = document.createElement("input");
    enabled.type = "checkbox";
    enabled.className = "variant-enabled";
    enabled.checked = supplier === "AliExpress"
      ? variant.isAvailable === true || !variant.inventoryKnown || Number(variant.stock) > 0
      : variant.isAvailable === true && (Number(variant.stock) > 0 || !variant.inventoryKnown);
    enabled.setAttribute("aria-label", "Include variant " + (variant.variantName || index + 1));
    enableWrap.appendChild(enabled);

    const details = document.createElement("div");
    details.className = "variant-details";
    const name = document.createElement("strong");
    name.textContent = variant.variantName || variant.variantKey || "Variant " + (index + 1);
    const identifier = document.createElement("small");
    identifier.textContent = [
      variant.supplierVariantId ? "Supplier ID: " + variant.supplierVariantId : "No supplier variant ID",
      variant.variantSku ? "SKU: " + variant.variantSku : "",
      ...Object.entries(variant.attributes || {}).map(([key, value]) => key + ": " + value),
    ].filter(Boolean).join(" · ");
    details.append(name, identifier);

    const priceWrap = document.createElement("label");
    priceWrap.className = "variant-input";
    priceWrap.appendChild(document.createTextNode("Selling price (NGN)"));
    const price = document.createElement("input");
    price.type = "number";
    price.min = "100";
    price.step = "1";
    price.placeholder = "Set price";
    price.className = "form-control variant-price";
    price.value = "";
    price.dataset.manual = "false";
    price.addEventListener("input", () => { price.dataset.manual = "true"; });
    priceWrap.appendChild(price);

    // Supplier stock (read-only reference)
    const supplierStockWrap = document.createElement("label");
    supplierStockWrap.className = "variant-input";
    supplierStockWrap.appendChild(document.createTextNode("Supplier stock"));
    const supplierStock = document.createElement("input");
    supplierStock.type = "text";
    supplierStock.className = "form-control variant-supplier-stock";
    supplierStock.readOnly = true;
    const reported =
      variant.supplierStock != null
        ? Number(variant.supplierStock)
        : variant.inventoryKnown
          ? Number(variant.stock) || 0
          : null;
    supplierStock.value =
      reported == null || Number.isNaN(reported) ? "Unavailable" : String(reported);
    supplierStockWrap.appendChild(supplierStock);

    // ShopiLots sellable stock (editable for all suppliers)
    const stockWrap = document.createElement("label");
    stockWrap.className = "variant-input";
    stockWrap.appendChild(document.createTextNode("ShopiLots stock"));
    const stock = document.createElement("input");
    stock.type = "number";
    stock.min = "0";
    stock.max = "100000";
    stock.step = "1";
    stock.className = "form-control variant-stock";
    const seed =
      variant.shopilotsStock != null
        ? Number(variant.shopilotsStock)
        : variant.inventoryKnown
          ? Number(variant.stock) || 0
          : 0;
    stock.value = String(Number.isFinite(seed) ? seed : 0);
    stock.placeholder = "Sellable quantity";
    stock.readOnly = false;
    stockWrap.appendChild(stock);
    // Color name (admin-selectable)
    const colorWrap = document.createElement("label");
    colorWrap.className = "variant-input";
    colorWrap.appendChild(document.createTextNode("Color"));
    const colorSelect = document.createElement("select");
    colorSelect.className = "form-select variant-color";
    const emptyOpt = document.createElement("option");
    emptyOpt.value = "";
    emptyOpt.textContent = "Select color";
    colorSelect.appendChild(emptyOpt);
    const inferred = String(
      variant.color ||
      (variant.attributes && (variant.attributes.color || variant.attributes.Color || variant.attributes.Colour)) ||
      ""
    ).trim();
    COLOR_OPTIONS.forEach((name) => {
      const opt = document.createElement("option");
      opt.value = name;
      opt.textContent = name;
      if (inferred && inferred.toLowerCase() === name.toLowerCase()) opt.selected = true;
      colorSelect.appendChild(opt);
    });
    if (inferred && !COLOR_OPTIONS.some((n) => n.toLowerCase() === inferred.toLowerCase())) {
      const opt = document.createElement("option");
      opt.value = inferred;
      opt.textContent = inferred;
      opt.selected = true;
      colorSelect.appendChild(opt);
    }
    colorWrap.appendChild(colorSelect);

    // Color thumbnail: pick from product images or keep supplier variant image
    const imgWrap = document.createElement("label");
    imgWrap.className = "variant-input";
    imgWrap.appendChild(document.createTextNode("Color image"));
    const imgSelect = document.createElement("select");
    imgSelect.className = "form-select variant-color-image";
    const keep = document.createElement("option");
    keep.value = String(variant.imageUrl || "");
    keep.textContent = variant.imageUrl ? "Supplier / current image" : "No image yet";
    imgSelect.appendChild(keep);
    imgWrap.appendChild(imgSelect);
    const preview = document.createElement("img");
    preview.className = "variant-color-preview";
    preview.alt = "";
    preview.style.cssText = "width:48px;height:48px;object-fit:cover;border-radius:8px;margin-top:6px;display:none;";
    if (variant.imageUrl) {
      preview.src = variant.imageUrl;
      preview.style.display = "block";
    }
    imgSelect.addEventListener("change", () => {
      if (imgSelect.value) {
        preview.src = imgSelect.value;
        preview.style.display = "block";
      } else {
        preview.removeAttribute("src");
        preview.style.display = "none";
      }
    });
    imgWrap.append(imgSelect, preview);

    // Product size (customer-facing)
    const sizeWrap = document.createElement("label");
    sizeWrap.className = "variant-input";
    sizeWrap.appendChild(document.createTextNode("Product size"));
    const sizeSelect = document.createElement("select");
    sizeSelect.className = "form-select variant-size";
    const sizeEmpty = document.createElement("option");
    sizeEmpty.value = "";
    sizeEmpty.textContent = "Select size";
    sizeSelect.appendChild(sizeEmpty);
    const inferredSize = String(
      variant.size ||
      (variant.attributes && (variant.attributes.size || variant.attributes.Size)) ||
      ""
    ).trim();
    (typeof SIZE_OPTIONS !== "undefined" ? SIZE_OPTIONS : ["XS","S","M","L","XL","XXL","XXXL","One Size"]).forEach((name) => {
      const opt = document.createElement("option");
      opt.value = name;
      opt.textContent = name;
      if (inferredSize && inferredSize.toLowerCase() === name.toLowerCase()) opt.selected = true;
      sizeSelect.appendChild(opt);
    });
    if (inferredSize && !(typeof SIZE_OPTIONS !== "undefined" ? SIZE_OPTIONS : []).some((n) => n.toLowerCase() === inferredSize.toLowerCase())) {
      const opt = document.createElement("option");
      opt.value = inferredSize;
      opt.textContent = inferredSize;
      opt.selected = true;
      sizeSelect.appendChild(opt);
    }
    // free text override
    const sizeCustom = document.createElement("input");
    sizeCustom.type = "text";
    sizeCustom.className = "form-control form-control-sm mt-1 variant-size-custom";
    sizeCustom.placeholder = "Or type size";
    if (inferredSize && sizeSelect.value !== inferredSize) sizeCustom.value = inferredSize;
    sizeWrap.append(sizeSelect, sizeCustom);

    row.append(enableWrap, details, priceWrap, supplierStockWrap, stockWrap, colorWrap, sizeWrap, imgWrap);
    byId("variantRows").appendChild(row);
  }

  function refreshVariantColorImageOptions() {
    const urls = Array.from(document.querySelectorAll("#previewImages input"))
      .map((input) => input.value)
      .filter(Boolean);
    document.querySelectorAll(".variant-color-image").forEach((select) => {
      const current = select.value;
      const first = select.options[0];
      select.replaceChildren(first);
      urls.forEach((url, index) => {
        const opt = document.createElement("option");
        opt.value = url;
        opt.textContent = "Product image " + (index + 1);
        if (url === current) opt.selected = true;
        select.appendChild(opt);
      });
      if (current && ![...select.options].some((o) => o.value === current)) {
        const opt = document.createElement("option");
        opt.value = current;
        opt.textContent = "Custom image";
        opt.selected = true;
        select.appendChild(opt);
      }
    });
  }

  function setCategory(value) {
    const select = byId("category");
    const match = Array.from(select.options).find(
      (option) => option.value.toLowerCase() === String(value || "").toLowerCase()
    );
    select.value = match ? match.value : "Other";
  }

  function renderPreview(response) {
    state.product = response.product;
    state.url = byId("sourceUrl").value.trim();
    state.duplicate = response.duplicate || null;
    const product = state.product;
    const supplier = product.supplier.name;
    const variants = Array.isArray(product.variants) ? product.variants : [];

    byId("supplierSelect").value = supplier;
    byId("previewCard").style.display = "block";
    refreshVariantColorImageOptions();
    byId("productTitle").value = product.title || "";
    byId("brand").value = product.brand || "";
    byId("description").value = product.description || "";
    byId("subcategory").value = product.subcategory || "";
    byId("productType").value = product.productType || "";
    byId("tags").value = Array.isArray(product.tags) ? product.tags.join(", ") : "";
    byId("priceNaira").value = "";
    byId("availableStock").value = variants.length ? "" : (Number(product.stock) || "");
    byId("sourceProductId").textContent = product.supplier.productId || "Not returned";
    byId("sourceStoreName").textContent = product.supplier.storeName || "Not provided";
    const supplierCost = product.supplier.cost ?? product.supplierCost ?? product.priceUsd;
    byId("sourceCost").textContent = Number.isFinite(Number(supplierCost)) && supplierCost !== null
      ? Number(supplierCost).toLocaleString() + " " +
        (product.supplier.currency || product.supplierCurrency || "USD")
      : "Not provided";
    const shippingFacts = [];
    if (product.weight?.value != null) {
      shippingFacts.push("Weight: " + product.weight.value + " " + (product.weight.unit || ""));
    }
    if (product.dimensions?.length != null || product.dimensions?.width != null ||
        product.dimensions?.height != null) {
      shippingFacts.push("Dimensions: " +
        [product.dimensions.length, product.dimensions.width, product.dimensions.height]
          .filter((value) => value != null).join(" × ") +
        (product.dimensions.unit ? " " + product.dimensions.unit : ""));
    }
    if (product.shipping?.method) shippingFacts.push("Method: " + product.shipping.method);
    if (product.shipping?.estimatedDelivery) {
      shippingFacts.push("Delivery: " + product.shipping.estimatedDelivery);
    }
    byId("sourceShipping").textContent = shippingFacts.join(" · ") || "Not provided by supplier API";
    setCategory(product.category);
    byId("duplicateWarning").hidden = !state.duplicate;
    if (state.duplicate) {
      byId("duplicateWarning").textContent =
        "This supplier product is already imported" +
        (state.duplicate.shopilotsId ? " as " + state.duplicate.shopilotsId : "") + ".";
    }

    byId("previewImages").replaceChildren();
    (product.imageUrls || []).forEach((url, index) => addImage(url, product.title || "Product", index));
    byId("variantRows").replaceChildren();
    variants.forEach((variant, index) => addVariant(variant, index, supplier));
    byId("variantCount").textContent = variants.length
      ? variants.length + " supplier variant(s)"
      : "No supplier variants";
    byId("noVariantsNote").hidden = variants.length > 0;
    byId("noVariantsNote").textContent = supplier === "AliExpress"
      ? "No variants were returned. Enter the stock quantity you can fulfil; these orders require manual supplier fulfilment."
      : "No variants were returned. A CJ product needs a real supplier variant ID and SKU before it can be published.";
    byId("availableStock").parentElement.hidden = variants.length > 0 || supplier !== "AliExpress" && supplier !== "JTLGO";
    byId("availableStock").max = product.inventoryKnown
      ? String(Number(product.stock) || 0)
      : "100000";
    byId("variantHelp").textContent = supplier === "AliExpress"
      ? "AliExpress inventory is managed manually. Do not set more stock than the API reports."
      : supplier === "JTLGO"
        ? "JTLGO provides landed costs and variant SKUs. Confirm inventory and availability before publishing."
        : "CJ stock and supplier identifiers come from the API; set retail pricing for each option.";
    byId("fulfilmentNote").textContent = supplier === "JTLGO"
      ? "Imported through JTLGO. Confirm your destination country is enabled and review landed costs before publishing. JTLGO product-order fulfillment is a separate integration step."
      : supplier === "AliExpress"
        ? "AliExpress uses the authorized Open Platform API. Keep inventory current and fulfill these orders manually."
        : "CJ orders use the saved supplier variant ID and SKU for fulfillment.";

    const checks = byId("validationList");
    checks.replaceChildren();
    (response.validation || []).forEach((check) => {
      const item = document.createElement("li");
      item.className = "small d-flex align-items-center gap-2 mb-1";
      const icon = document.createElement("i");
      icon.className = check.valid ? "bi bi-check-circle-fill text-success" : "bi bi-exclamation-circle-fill text-warning";
      const text = document.createElement("span");
      text.textContent = check.name + (check.valid ? " verified" : " needs review");
      item.append(icon, text);
      checks.appendChild(item);
    });
    setActionButtons(false);
    showMessage(
      state.duplicate
        ? "This product already exists; duplicate import is blocked."
        : "Supplier data loaded. Review the fields and configure pricing and inventory.",
      !state.duplicate
    );
  }

  byId("sourceUrl").addEventListener("input", () => {
    const enteredUrl = byId("sourceUrl").value.trim();
    if (state.product && enteredUrl !== state.url) {
      state.product = null;
      state.duplicate = null;
      byId("previewCard").style.display = "none";
    }

    // Automatically select JTLGO when a 1688, Taobao or Tmall link is pasted.
    try {
      const host = new URL(enteredUrl).hostname.toLowerCase();
      if (host === "1688.com" || host.endsWith(".1688.com") ||
          host === "taobao.com" || host.endsWith(".taobao.com") ||
          host === "tmall.com" || host.endsWith(".tmall.com")) {
        byId("supplierSelect").value = "JTLGO";
      } else if (host === "cjdropshipping.com" || host.endsWith(".cjdropshipping.com")) {
        byId("supplierSelect").value = "CJ Dropshipping";
      } else if (host === "aliexpress.com" || host.endsWith(".aliexpress.com") ||
                 host === "aliexpress.us" || host.endsWith(".aliexpress.us")) {
        byId("supplierSelect").value = "AliExpress";
      }
    } catch (_) { /* Ignore incomplete URLs while the user is typing. */ }
  });

  byId("priceNaira").addEventListener("input", () => {
    const value = byId("priceNaira").value;
    document.querySelectorAll(".variant-price").forEach((input) => {
      if (input.dataset.manual !== "true") input.value = value;
    });
  });

  byId("btnSuggest").addEventListener("click", async () => {
    const url = byId("sourceUrl").value.trim();
    if (!url) return showMessage("Paste a supplier product URL first.", false);
    const button = byId("btnSuggest");
    button.disabled = true;
    button.innerHTML = '<span class="spinner-border spinner-border-sm me-2" role="status"></span>Fetching';
    try {
      const response = await ShopiLotsAPI.adminPreviewImport({ url, destinationCountry: byId("destinationCountry").value.trim().toUpperCase() });
      renderPreview(response);
    } catch (error) {
      showMessage(error.message || "Could not load this supplier product.", false);
    } finally {
      button.disabled = false;
      button.innerHTML = '<i class="bi bi-arrow-down-circle me-1"></i> Fetch product';
    }
  });

  async function saveProduct(status) {
    if (!state.product || byId("sourceUrl").value.trim() !== state.url) {
      return showMessage("Fetch the current product URL before importing.", false);
    }
    if (state.duplicate) return showMessage("This supplier product is already imported.", false);
    const basePrice = Number(byId("priceNaira").value);
    const title = byId("productTitle").value.trim();
    const selectedImages = Array.from(document.querySelectorAll("#previewImages input:checked"))
      .map((input) => input.value);
    if (!title) return showMessage("Enter a product title.", false);
    if (!Number.isSafeInteger(Math.round(basePrice * 100)) || basePrice < 100) {
      return showMessage("Set a default selling price of at least NGN 100.", false);
    }
    if (!selectedImages.length) return showMessage("Select at least one product image.", false);

    const variantSettings = Array.from(document.querySelectorAll(".variant-row")).map((row) => {
      const price = Number(row.querySelector(".variant-price").value);
      const stockInput = row.querySelector(".variant-stock");
      const colorEl = row.querySelector(".variant-color");
      const sizeEl = row.querySelector(".variant-size");
      const sizeCustom = row.querySelector(".variant-size-custom");
      const imgEl = row.querySelector(".variant-color-image");
      const sizeVal = (sizeCustom && sizeCustom.value.trim()) || (sizeEl && sizeEl.value) || "";
      return {
        sourceIndex: Number(row.dataset.sourceIndex),
        supplierVariantId: row.dataset.supplierVariantId,
        priceKobo: Math.round(price * 100),
        stock: stockInput.value === "" ? undefined : Number(stockInput.value),
        enabled: row.querySelector(".variant-enabled").checked,
        color: colorEl ? colorEl.value : "",
        size: sizeVal,
        imageUrl: imgEl ? imgEl.value : "",
      };
    });
    if (variantSettings.some((variant) => !Number.isSafeInteger(variant.priceKobo) || variant.priceKobo < 10000)) {
      return showMessage("Set a selling price of at least NGN 100 for every variant.", false);
    }
    if (status === "active" && state.product.supplier.name === "AliExpress" &&
        variantSettings.some((variant) => variant.enabled && variant.stock === undefined)) {
      return showMessage("Enter manual stock for each enabled AliExpress variant before publishing.", false);
    }
    if (status === "active") {
      const supplier = state.product.supplier.name;
      const sourceVariants = Array.isArray(state.product.variants) ? state.product.variants : [];
      const missingIdentifier = sourceVariants.find((source, index) => {
        const selected = variantSettings[index];
        if (!selected?.enabled || !(Number(selected.stock) > 0)) return false;
        const supplierVariantId = String(source.supplierVariantId || source.vid || "").trim();
        const supplierSku = String(source.variantSku || "").trim();
        return !supplierVariantId || (["CJ Dropshipping", "JTLGO"].includes(supplier) && !supplierSku);
      });
      if (missingIdentifier) {
        const label = String(
          missingIdentifier.variantName || missingIdentifier.variantKey || "unnamed variant"
        ).trim();
        const missing = !String(
          missingIdentifier.supplierVariantId || missingIdentifier.vid || ""
        ).trim()
          ? "supplier variant ID"
          : "variant SKU";
        return showMessage(`Variant "${label}" is missing its ${missing}.`, false);
      }

      let hasSellableOption = false;
      if (sourceVariants.length) {
        hasSellableOption = sourceVariants.some((source, index) => {
          const selected = variantSettings[index];
          const supplierVariantId = String(source.supplierVariantId || source.vid || "").trim();
          const supplierSku = String(source.variantSku || "").trim();
          const identifiable = !!supplierVariantId &&
            (supplier !== "CJ Dropshipping" || !!supplierSku);
          return selected.enabled && Number(selected.stock) > 0 && identifiable;
        });
      } else {
        hasSellableOption = Number(state.product.stock) > 0 &&
          !!state.product.supplier.variantId &&
          !!state.product.supplier.sku;
      }
      if (!hasSellableOption) {
        return showMessage(
          supplier === "CJ Dropshipping" || supplier === "JTLGO"
            ? "No purchasable supplier option is available. Enable a variant with stock, supplier variant ID, and SKU, or save this product as a draft."
            : "No AliExpress option has positive stock and a usable variant. Set manual stock for the option, or save this product as a draft.",
          false
        );
      }
    }

    const action = status === "active" ? byId("btnPublish") : byId("btnDraft");
    setActionButtons(true);
    action.disabled = true;
    try {
      const shipMode = byId("shippingMode") ? byId("shippingMode").value : "manual";
      const sizeGuide = (() => {
        const headersRaw = byId("sizeGuideHeaders") ? byId("sizeGuideHeaders").value.trim() : "";
        const rowsRaw = byId("sizeGuideRows") ? byId("sizeGuideRows").value.trim() : "";
        if (!headersRaw || !rowsRaw) return undefined;
        const headers = headersRaw.split(",").map((h) => h.trim()).filter(Boolean);
        if (!headers.length) return undefined;
        const rows = rowsRaw.split("\n").map((line) => line.trim()).filter(Boolean).map((line) => {
          const cells = line.split(",").map((c) => c.trim());
          const row = {};
          headers.forEach((h, i) => { row[h] = cells[i] || ""; });
          return row;
        });
        return rows.length ? { headers, rows } : undefined;
      })();
      const shipFee = byId("shippingFeeNaira") ? Number(byId("shippingFeeNaira").value || 0) : 0;
      const response = await ShopiLotsAPI.adminImport({
        url: state.url,
        supplierName: state.product.supplier.name,
        destinationCountry: byId("destinationCountry").value.trim().toUpperCase(),
        priceKobo: Math.round(basePrice * 100),
        title,
        description: byId("description").value,
        brand: byId("brand").value.trim(),
        category: byId("category").value,
        subcategory: byId("subcategory").value.trim(),
        productType: byId("productType").value.trim(),
        tags: byId("tags").value.split(",").map((tag) => tag.trim()).filter(Boolean),
        imageUrls: selectedImages,
        variants: variantSettings,
        availableStock: byId("availableStock").value === "" ? undefined : Number(byId("availableStock").value),
        shipping: {
          mode: shipMode,
          feeKobo: shipMode === "free" ? 0 : shipMode === "manual" ? Math.round(Math.max(0, shipFee) * 100) : 0,
        },
        sizeGuide,
        status,
      });
      showMessage("Product saved as " + status + " with " + (response.product.variants || []).length + " variant(s).", true);
      setTimeout(() => { location.href = "products.html"; }, 900);
    } catch (error) {
      showMessage(
        error.message === "An active product needs at least one available, identifiable supplier variant."
          ? "No purchasable option found. Enter ShopiLots stock > 0 on an enabled variant with a supplier ID (and SKU for CJ), or Save draft."
          : error.message || "Could not save this product.",
        false
      );
    } finally {
      setActionButtons(false);
      action.disabled = false;
    }
  }

    const shippingModeEl = byId("shippingMode");
  const shippingFeeWrap = byId("shippingFeeWrap");
  function syncShippingFeeVisibility() {
    if (!shippingModeEl || !shippingFeeWrap) return;
    shippingFeeWrap.hidden = shippingModeEl.value !== "manual";
  }
  if (shippingModeEl) {
    shippingModeEl.addEventListener("change", syncShippingFeeVisibility);
    syncShippingFeeVisibility();
  }

  byId("btnDraft").addEventListener("click", () => saveProduct("draft"));
  byId("btnPublish").addEventListener("click", () => saveProduct("active"));
})();
