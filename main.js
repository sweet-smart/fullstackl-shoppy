/* ShopiLots – Shared Frontend Logic
   Cart, toasts, countdown, animations, wishlist, etc.
*/

(function () {
  "use strict";

  // ---------- Cart helpers (localStorage) ----------
  const CART_KEY = "shopilots_cart";
  const WISHLIST_KEY = "shopilots_wishlist";

  function getCart() {
    try {
      return JSON.parse(localStorage.getItem(CART_KEY)) || [];
    } catch {
      return [];
    }
  }

  function saveCart(cart) {
    localStorage.setItem(CART_KEY, JSON.stringify(cart));
    updateCartBadge();
  }

  function getWishlist() {
    try {
      return JSON.parse(localStorage.getItem(WISHLIST_KEY)) || [];
    } catch {
      return [];
    }
  }

  function saveWishlist(list) {
    localStorage.setItem(WISHLIST_KEY, JSON.stringify(list));
  }

  // ---------- Toast ----------
  function showToast(message, duration = 2800) {
    let container = document.querySelector(".toast-container");
    if (!container) {
      container = document.createElement("div");
      container.className = "toast-container";
      document.body.appendChild(container);
    }

    const toast = document.createElement("div");
    toast.className = "toast-msg";
    toast.innerHTML = `<i class="bi bi-check-circle-fill"></i> <span>${message}</span>`;
    container.appendChild(toast);

    setTimeout(() => {
      toast.classList.add("hide");
      setTimeout(() => toast.remove(), 300);
    }, duration);
  }

  // ---------- Cart badge ----------
  function updateCartBadge() {
    const cart = getCart();
    const count = cart.reduce((sum, item) => sum + (item.qty || 1), 0);
    document.querySelectorAll(".cart-badge").forEach((el) => {
      el.textContent = count > 99 ? "99+" : count;
      el.style.display = count > 0 ? "flex" : "none";
    });
  }

  function bumpCartBadge() {
    document.querySelectorAll(".cart-badge").forEach((el) => {
      el.classList.remove("bump");
      void el.offsetWidth; // reflow
      el.classList.add("bump");
    });
  }

  // ---------- Add to cart ----------
  function addToCart(product) {
    const cart = getCart();
    const existing = cart.find(
      (i) =>
        i.id === product.id &&
        (i.shopilotsVariantId || "") === (product.shopilotsVariantId || "")
    );

    if (existing) {
      existing.qty = (existing.qty || 1) + (product.qty || 1);
    } else {
      cart.push({
        id: product.id,
        name: product.name,
        price: product.price,
        image: product.image || "",
        size: product.size || "",
        color: product.color || "",
        supplierSku: product.supplierSku || "",
        supplierVariantId: product.supplierVariantId || product.variantId || "",
        variantId: product.supplierVariantId || product.variantId || "",
        shopilotsVariantId: product.shopilotsVariantId || "",
        variantName: product.variantName || "",
        qty: product.qty || 1,
      });
    }

    saveCart(cart);
    bumpCartBadge();
    showToast("Added to cart");
  }

  // ---------- Wishlist toggle ----------
  function toggleWishlist(productId, btn) {
    let list = getWishlist();
    const idx = list.indexOf(productId);

    if (idx > -1) {
      list.splice(idx, 1);
      if (btn) btn.classList.remove("active");
      showToast("Removed from wishlist");
    } else {
      list.push(productId);
      if (btn) btn.classList.add("active");
      showToast("Added to wishlist");
    }
    saveWishlist(list);
    renderProductGrids();
  }

  // ---------- Event delegation for product cards ----------
  document.addEventListener("click", function (e) {
    // Add to cart buttons
    const addBtn = e.target.closest("[data-add-to-cart]");
    if (addBtn) {
      e.preventDefault();
      const card = addBtn.closest(".product-card, .ranked-item, [data-product]");
      const product = {
        id: addBtn.dataset.id || (card && card.dataset.id) || Date.now().toString(),
        name: addBtn.dataset.name || (card && card.querySelector(".product-title, h4")?.textContent) || "Product",
        price: parseInt(addBtn.dataset.price || (card && card.dataset.price) || "0", 10),
        image: addBtn.dataset.image || card?.querySelector(".product-img")?.src || "",
        size: addBtn.dataset.size || "",
        color: addBtn.dataset.color || "",
        supplierSku: addBtn.dataset.supplierSku || "",
        supplierVariantId: addBtn.dataset.supplierVariantId || addBtn.dataset.variantId || "",
        variantId: addBtn.dataset.supplierVariantId || addBtn.dataset.variantId || "",
        shopilotsVariantId: addBtn.dataset.shopilotsVariantId || "",
        variantName: addBtn.dataset.variantName || "",
        qty: 1,
      };
      addToCart(product);
      return;
    }

    // Wishlist hearts
    const wishBtn = e.target.closest("[data-wishlist]");
    if (wishBtn) {
      e.preventDefault();
      e.stopPropagation();
      const id = wishBtn.dataset.id || wishBtn.closest("[data-id]")?.dataset.id;
      if (id) toggleWishlist(id, wishBtn);
      return;
    }

    // Quantity steppers
    const qtyBtn = e.target.closest("[data-qty]");
    if (qtyBtn) {
      const action = qtyBtn.dataset.qty;
      const wrap = qtyBtn.closest(".qty-control");
      const display = wrap?.querySelector("[data-qty-value]");
      if (!display) return;

      let val = parseInt(display.textContent, 10) || 1;
      if (action === "plus") val++;
      if (action === "minus" && val > 1) val--;
      display.textContent = val;

      // If inside cart, update storage
      const cartItem = qtyBtn.closest("[data-cart-id]");
      if (cartItem) {
        const cart = getCart();
        const item = cart.find((i) =>
          i.id === cartItem.dataset.cartId &&
          (i.shopilotsVariantId || "") === (cartItem.dataset.cartVariantId || "")
        );
        if (item) {
          item.qty = val;
          saveCart(cart);
          // Trigger total recalculation if function exists
          if (typeof window.recalcCartTotals === "function") {
            window.recalcCartTotals();
          }
        }
      }
    }
  });

  // ---------- Countdown (Flash Sale) ----------
  function initCountdowns() {
    document.querySelectorAll("[data-countdown]").forEach((el) => {
      const endStr = el.dataset.countdown;
      if (!endStr) return;

      const end = new Date(endStr).getTime();

      function tick() {
        const now = Date.now();
        let s = Math.max(0, Math.floor((end - now) / 1000));

        const h = Math.floor(s / 3600);
        s %= 3600;
        const m = Math.floor(s / 60);
        const sec = s % 60;

        const pad = (n) => String(n).padStart(2, "0");

        const hoursEl = el.querySelector("[data-h]");
        const minsEl = el.querySelector("[data-m]");
        const secsEl = el.querySelector("[data-s]");

        if (hoursEl) hoursEl.textContent = pad(h);
        if (minsEl) minsEl.textContent = pad(m);
        if (secsEl) secsEl.textContent = pad(sec);

        if (end - now <= 0) {
          el.classList.add("ended");
          const label = el.closest(".flash-banner")?.querySelector("h2");
          if (label) label.textContent = "Sale ended";
        }
      }

      tick();
      setInterval(tick, 1000);
    });
  }

  // ---------- Accordion ----------
  document.addEventListener("click", function (e) {
    const header = e.target.closest(".accordion-header");
    if (!header) return;
    const item = header.closest(".accordion-item");
    if (!item) return;

    // Close siblings optionally
    const parent = item.parentElement;
    parent.querySelectorAll(".accordion-item.open").forEach((openItem) => {
      if (openItem !== item) openItem.classList.remove("open");
    });

    item.classList.toggle("open");
  });

  // ---------- Mobile nav toggle ----------
  document.addEventListener("click", function (e) {
    if (e.target.closest("[data-nav-toggle]")) {
      const nav = document.querySelector(".nav-bar .navbar-collapse");
      if (nav) nav.classList.toggle("show");
    }
  });

  // ---------- Init on DOM ready ----------
  function init() {
    applyTheme(getSavedTheme());
    updateCartBadge();
    initCountdowns();
    renderProductGrids();
    loadServerCatalog();
    loadProductDetail();

    // Mark wishlist hearts that are already saved
    const list = getWishlist();
    document.querySelectorAll("[data-wishlist]").forEach((btn) => {
      const id = btn.dataset.id;
      if (id && list.includes(id)) btn.classList.add("active");
    });
  }

  // Expose for pages that need them
  window.ShopiLots = {
    getCart,
    saveCart,
    addToCart,
    getWishlist,
    showToast,
    updateCartBadge,
  };

  // ---------- Supplier product catalog ----------
  let apiCatalog = [];
  let catalogPage = 0;
  let catalogPages = 1;
  let catalogLoading = false;

  function getCatalogGrid() {
    return document.querySelector("[data-products-grid]");
  }

  function getCatalogParams(grid) {
    const params = new URLSearchParams(window.location.search);
    const category = grid.hasAttribute("data-category")
      ? grid.getAttribute("data-category")
      : params.get("cat") || "";
    const query = params.get("q") || "";
    return {
      page: catalogPage + 1,
      limit: parseInt(grid.getAttribute("data-limit") || "12", 10),
      status: "active",
      ...(category && category.toLowerCase() !== "all" ? { cat: category } : {}),
      ...(query ? { q: query } : {}),
    };
  }

  function setCatalogStatus(message, isError) {
    const statusMessage = window.ShopiLotsAPI?.currency?.error && !isError
      ? message + " Prices are shown in NGN because local exchange rates are unavailable."
      : message;
    document.querySelectorAll("[data-catalog-status]").forEach((status) => {
      status.textContent = statusMessage;
      status.className = isError ? "small text-danger" : "small text-muted";
    });
    document.querySelectorAll("#resultCount").forEach((count) => {
      count.textContent = apiCatalog.length
        ? "Showing " + apiCatalog.length + " products"
        : "No products";
    });
  }

  function isProductImage(url) {
    return typeof url === "string" &&
      (url.startsWith("https://") || url.startsWith("/uploads/"));
  }

  function updateLoadMoreButtons() {
    document.querySelectorAll("[data-load-more]").forEach((button) => {
      button.hidden = catalogPage >= catalogPages;
      button.disabled = catalogLoading;
      button.textContent = catalogLoading ? "Loading…" : "Load more";
    });
  }

  async function loadServerCatalog(reset) {
    const grid = getCatalogGrid();
    if (!grid || catalogLoading || !window.ShopiLotsAPI) return;
    if (reset) {
      apiCatalog = [];
      catalogPage = 0;
      catalogPages = 1;
      renderProductGrids();
    }

    catalogLoading = true;
    updateLoadMoreButtons();
    setCatalogStatus("Loading products…", false);
    try {
      await ShopiLotsAPI.currencyReady;
      const result = await ShopiLotsAPI.getProducts(getCatalogParams(grid));
      if (!result || !Array.isArray(result.items)) {
        throw new Error("The product API returned an invalid catalogue.");
      }
      const items = result.items
        .filter((product) =>
          product.status === "active" &&
          product.supplier &&
          ["CJ Dropshipping", "AliExpress"].includes(product.supplier.name) &&
          Array.isArray(product.imageUrls) &&
          product.imageUrls.some(isProductImage)
        )
        .map((product) => ({
          id: String(product._id),
          name: product.title,
          price: Math.round(Number(product.priceKobo) / 100),
          image: product.imageUrls.find(isProductImage),
          supplier: product.supplier.name,
          supplierSku: product.supplier?.sku || "",
          variantId: product.supplier?.variantId || "",
          variants: (Array.isArray(product.variants) ? product.variants : [])
            .filter((variant) => variant.isAvailable !== false && Number(variant.stock) > 0)
            .map((variant) => ({
              shopilotsVariantId: variant.shopilotsVariantId || "",
              supplierVariantId: variant.supplierVariantId || variant.vid || "",
              supplierSku: variant.variantSku || "",
              variantName: variant.variantName || variant.variantKey || "",
              price: Math.round(Number(variant.priceKobo ?? product.priceKobo) / 100),
              image: isProductImage(variant.imageUrl) ? variant.imageUrl : "",
            })),
          category: product.category || "",
          oldPrice: product.oldPriceKobo
            ? Math.round(Number(product.oldPriceKobo) / 100)
            : null,
          badge: product.badge || "",
          salePct: product.salePct || null,
          status: product.status,
          description: product.description || "",
          stock: product.stock,
        }));
      const seen = new Set(apiCatalog.map((product) => product.id));
      apiCatalog = apiCatalog.concat(items.filter((product) => !seen.has(product.id)));
      catalogPage = Number(result.page) || catalogPage + 1;
      catalogPages = Number(result.pages) || catalogPages;
      renderProductGrids();
      const savedCount = apiCatalog.filter((product) => getWishlist().includes(product.id)).length;
      const matchingCount = grid.hasAttribute("data-wishlist-only")
        ? savedCount
        : grid.hasAttribute("data-sale-only")
          ? apiCatalog.filter((product) => product.badge === "sale" || product.oldPrice).length
          : apiCatalog.length;
      setCatalogStatus(
        matchingCount
          ? (grid.hasAttribute("data-wishlist-only")
              ? "Showing " + matchingCount + " saved product(s)."
              : "Showing " + matchingCount + " product(s).")
          : grid.hasAttribute("data-wishlist-only")
            ? "You have no saved products yet."
            : grid.hasAttribute("data-sale-only")
              ? "No products are currently marked on sale."
              : "No active products are available yet. Import and activate a product in Admin > Import to show its images.",
        false
      );
    } catch (error) {
      setCatalogStatus(error.message || "Could not load products.", true);
      console.error("Could not load the product catalogue:", error);
    } finally {
      catalogLoading = false;
      updateLoadMoreButtons();
    }
  }

  function getAllProducts() {
    return apiCatalog;
  }

  async function loadProductDetail() {
    const content = document.getElementById("productContent");
    if (!content || !window.ShopiLotsAPI) return;
    const status = document.getElementById("productStatus");
    const productId = new URLSearchParams(window.location.search).get("id");
    if (!productId) {
      status.textContent = "Choose a product from the catalogue to view its details.";
      status.className = "small text-danger";
      return;
    }

    try {
      await ShopiLotsAPI.currencyReady;
      const product = await ShopiLotsAPI.getProduct(productId);
      if (!product || !["CJ Dropshipping", "AliExpress"].includes(product.supplier?.name)) {
        throw new Error("This product is unavailable.");
      }

      const images = (product.imageUrls || []).filter(
        isProductImage
      );
      if (!images.length) throw new Error("This product has no available images.");

      document.title = product.title + " | ShopiLots";
      document.getElementById("productTitle").textContent = product.title;
      document.getElementById("productPrice").textContent =
        ShopiLotsAPI.formatNaira(Number(product.priceKobo) / 100);
      const oldPrice = document.getElementById("productOldPrice");
      if (product.oldPriceKobo) {
        oldPrice.textContent = ShopiLotsAPI.formatNaira(Number(product.oldPriceKobo) / 100);
      } else {
        oldPrice.remove();
      }

      const mainImage = document.getElementById("productMainImage");
      const mainImageElement = document.createElement("img");
      mainImageElement.className = "product-img";
      mainImageElement.alt = product.title;
      mainImageElement.src = images[0];
      mainImageElement.addEventListener("error", function () {
        this.removeAttribute("src");
        status.textContent = "The supplier image could not be loaded.";
        status.className = "small text-danger";
      }, { once: true });
      mainImage.replaceChildren(mainImageElement);

      const thumbs = document.getElementById("productThumbs");
      images.forEach((url, index) => {
        const imageButton = document.createElement("button");
        imageButton.type = "button";
        imageButton.className = "thumb" + (index === 0 ? " active" : "");
        imageButton.setAttribute("aria-label", "View product image " + (index + 1));
        imageButton.style.backgroundImage = "url(" + JSON.stringify(url) + ")";
        imageButton.addEventListener("click", () => {
          mainImageElement.src = url;
          thumbs.querySelectorAll(".thumb").forEach((thumb) => thumb.classList.remove("active"));
          imageButton.classList.add("active");
        });
        thumbs.appendChild(imageButton);
      });

      const addButton = document.getElementById("productAddButton");
      addButton.dataset.id = product._id;
      addButton.dataset.name = product.title;
      addButton.dataset.price = String(Math.round(Number(product.priceKobo) / 100));
      addButton.dataset.supplierSku = product.supplier?.sku || "";
      addButton.dataset.supplierVariantId = product.supplier?.variantId || "";
      addButton.dataset.shopilotsVariantId = "";
      addButton.dataset.variantName = "";

      const wishlistButton = document.getElementById("productWishlistButton");
      wishlistButton.dataset.id = product._id;
      if (getWishlist().includes(String(product._id))) wishlistButton.classList.add("active");

      const variants = (Array.isArray(product.variants) ? product.variants : [])
        .filter((variant) => variant.isAvailable !== false && Number(variant.stock) > 0);
      const control = document.getElementById("productVariantControl");
      const selector = document.getElementById("productVariant");
      selector.replaceChildren();
      const applyVariant = (variant) => {
        if (!variant) return;
        const priceKobo = Number(variant.priceKobo ?? product.priceKobo);
        addButton.dataset.price = String(Math.round(priceKobo / 100));
        addButton.dataset.supplierSku = variant.variantSku || "";
        addButton.dataset.supplierVariantId = variant.supplierVariantId || variant.vid || "";
        addButton.dataset.shopilotsVariantId = variant.shopilotsVariantId || "";
        addButton.dataset.variantName = variant.variantName || variant.variantKey || "";
        document.getElementById("productPrice").textContent =
          ShopiLotsAPI.formatNaira(priceKobo / 100);
      };
      if (variants.length > 1) {
        variants.forEach((variant, index) => {
          const option = document.createElement("option");
          option.value = String(index);
          const attributes = Object.entries(variant.attributes || {})
            .map(([name, value]) => name + ": " + value)
            .join(" · ");
          const label = variant.variantName || variant.variantKey || variant.variantSku || "Option " + (index + 1);
          option.textContent = [
            label,
            attributes && attributes !== label ? attributes : "",
            ShopiLotsAPI.formatNaira(Number(variant.priceKobo ?? product.priceKobo) / 100),
          ].filter(Boolean).join(" · ");
          selector.appendChild(option);
        });
        selector.addEventListener("change", () => {
          applyVariant(variants[Number(selector.value)]);
        });
        control.hidden = false;
      }
      if (variants.length) applyVariant(variants[0]);

      document.getElementById("productSupplier").textContent =
        (product.supplier?.name || "Supplier") + " · " + (product.supplier?.sku || "Supplier item");
      const description = document.getElementById("productDescription");
      description.textContent = product.description ||
        "Product details provided by " + (product.supplier?.name || "the supplier") + ".";
      document.getElementById("productDescriptionWrap").hidden = false;
      content.hidden = false;
      addButton.disabled = false;
      status.textContent = "";
      status.hidden = true;
    } catch (error) {
      status.textContent = error.status === 404
        ? "This product is not available. It may be inactive, out of stock, or no longer imported."
        : error.message || "Could not load this product.";
      status.className = "small text-danger";
      console.error("Could not load product details:", error);
    }
  }

  function productCardHTML(p) {
    const price = Number(p.price) || 0;
    const old = p.oldPrice ? Number(p.oldPrice) : null;
    const img = p.image || "";
    let badge = "";
    if (p.badge === "sale" && p.salePct) {
      badge = '<span class="badge-sale">-' + p.salePct + "%</span>";
    } else if (p.badge === "new") {
      badge = '<span class="badge-new">NEW</span>';
    } else if (old && old > price) {
      const pct = Math.round(((old - price) / old) * 100);
      if (pct > 0) badge = '<span class="badge-sale">-' + pct + "%</span>";
    }
    const oldHtml = old
      ? '<span class="product-old-price">' + ShopiLotsAPI.formatNaira(old) + "</span>"
      : "";
    const supplier = p.supplier || "";
    const escapeHTML = (value) => String(value ?? "").replace(/[&<>"']/g, (character) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    })[character]);
    const variants = Array.isArray(p.variants) ? p.variants : [];
    const quickVariant = variants.length === 1 ? variants[0] : null;
    const action = variants.length > 1
      ? '<a class="btn btn-primary btn-sm" href="' + escapeHTML(getProductPath(p.id)) + '">Choose options</a>'
      : '<button class="btn btn-primary btn-sm" data-add-to-cart data-id="' + escapeHTML(p.id) +
        '" data-name="' + escapeHTML(p.name || "") +
        '" data-price="' + (quickVariant ? quickVariant.price : price) +
        '" data-image="' + escapeHTML((quickVariant && quickVariant.image) || img) +
        '" data-supplier-sku="' + escapeHTML((quickVariant && quickVariant.supplierSku) || p.supplierSku || "") +
        '" data-supplier-variant-id="' + escapeHTML((quickVariant && quickVariant.supplierVariantId) || p.variantId || "") +
        '" data-shopilots-variant-id="' + escapeHTML((quickVariant && quickVariant.shopilotsVariantId) || "") +
        '" data-variant-name="' + escapeHTML((quickVariant && quickVariant.variantName) || "") +
        '">Add to cart</button>';
    return (
      '<article class="card product-card" data-id="' + escapeHTML(p.id) + '" data-price="' + price + '">' +
      '<div class="card-img-wrap">' +
      '<img class="product-img" src="' + escapeHTML(img) + '" alt="' + escapeHTML(p.name || "") + '" loading="lazy" onerror="this.removeAttribute(\'src\')" />' +
      '<button class="wishlist-btn" data-wishlist data-id="' + escapeHTML(p.id) + '" aria-label="Add to wishlist"><i class="bi bi-heart"></i></button>' +
      badge +
      "</div>" +
      '<div class="card-body">' +
      '<h3 class="product-title"><a class="text-decoration-none text-reset" href="' +
      escapeHTML(getProductPath(p.id)) + '">' + escapeHTML(p.name || "Product") + "</a></h3>" +
      (supplier ? '<small class="text-muted d-block mb-1">' + escapeHTML(supplier) + "</small>" : "") +
      '<div class="d-flex align-items-center gap-1 mb-2">' +
      '<span class="product-price">' + ShopiLotsAPI.formatNaira(price) + "</span>" +
      oldHtml +
      "</div>" +
      action +
      "</div></article>"
    );
  }

  function renderProductGrids() {
    document.querySelectorAll("[data-products-grid]").forEach((grid) => {
      const cat = (grid.getAttribute("data-category") || "").toLowerCase();
      let list = getAllProducts();
      if (cat && cat !== "all") {
        list = list.filter((p) => (p.category || "").toLowerCase() === cat);
      }
      if (grid.hasAttribute("data-sale-only")) {
        list = list.filter((p) => p.badge === "sale" || p.oldPrice);
      }
      if (grid.hasAttribute("data-wishlist-only")) {
        const wishlist = new Set(getWishlist());
        list = list.filter((p) => wishlist.has(p.id));
      }
      grid.replaceChildren();
      if (!list.length) {
        return;
      }
      grid.innerHTML = list.map(productCardHTML).join("");
      // refresh wishlist hearts
      const wl = getWishlist();
      grid.querySelectorAll("[data-wishlist]").forEach((btn) => {
        if (wl.includes(btn.dataset.id)) btn.classList.add("active");
      });
    });
  }

  function searchProducts(query) {
    const q = (query || "").trim().toLowerCase();
    if (!q) return [];
    return getAllProducts().filter((p) => {
      return (
        (p.name || "").toLowerCase().includes(q) ||
        (p.supplier || "").toLowerCase().includes(q) ||
        (p.category || "").toLowerCase().includes(q) ||
        String(p.price).includes(q)
      );
    }).slice(0, 8);
  }


  function getShopPath() {
    // Works from index.html and from pages/*.html
    const path = window.location.pathname;
    if (path.includes("/pages/")) return "shop.html";
    return "pages/shop.html";
  }

  function getProductPath(id) {
    const path = window.location.pathname;
    if (path.includes("/pages/")) return "product.html?id=" + encodeURIComponent(id);
    return "pages/product.html?id=" + encodeURIComponent(id);
  }

  function ensureSearchDropdown(input) {
    let drop = input.parentElement.querySelector(".search-dropdown");
    if (!drop) {
      drop = document.createElement("div");
      drop.className = "search-dropdown";
      input.parentElement.style.position = "relative";
      input.parentElement.appendChild(drop);
    }
    return drop;
  }

  function renderSearchResults(input, results) {
    const drop = ensureSearchDropdown(input);
    const escapeHTML = (value) => String(value ?? "").replace(/[&<>"']/g, (character) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    })[character]);
    if (!results.length) {
      drop.innerHTML = '<div class="search-empty">No products found. Try another keyword.</div>';
      drop.classList.add("open");
      return;
    }
    drop.innerHTML = results
      .map(
        (p) => `
      <a href="${getProductPath(p.id)}" class="search-item">
        <img src="${escapeHTML(p.image)}" alt="" width="40" height="40" loading="lazy" />
        <div>
          <div class="search-item-title">${escapeHTML(p.name)}</div>
          <div class="search-item-meta">${escapeHTML(p.supplier)} · ${ShopiLotsAPI.formatNaira(p.price)}</div>
        </div>
      </a>`
      )
      .join("") +
      `<a href="${getShopPath()}?q=${encodeURIComponent(input.value.trim())}" class="search-view-all">View all results →</a>`;
    drop.classList.add("open");
  }

  function closeSearchDropdowns() {
    document.querySelectorAll(".search-dropdown.open").forEach((d) => d.classList.remove("open"));
  }

  function initSearch() {
    const inputs = document.querySelectorAll(".search-bar input[type='search'], .search-bar input[type='text']");
    inputs.forEach((input) => {
      input.setAttribute("autocomplete", "off");

      input.addEventListener("input", function () {
        const q = this.value.trim();
        if (q.length < 1) {
          closeSearchDropdowns();
          return;
        }
        const results = searchProducts(q);
        renderSearchResults(this, results);
      });

      input.addEventListener("keydown", function (e) {
        if (e.key === "Enter") {
          e.preventDefault();
          const q = this.value.trim();
          if (q) {
            window.location.href = getShopPath() + "?q=" + encodeURIComponent(q);
          }
        }
        if (e.key === "Escape") {
          closeSearchDropdowns();
          this.blur();
        }
      });

      input.addEventListener("focus", function () {
        const q = this.value.trim();
        if (q.length >= 1) {
          renderSearchResults(this, searchProducts(q));
        }
      });
    });

    document.addEventListener("click", function (e) {
      if (!e.target.closest(".search-bar")) {
        closeSearchDropdowns();
      }
    });
  }

  // Filter product cards on shop page by ?q=
  function initShopFilter() {
    const params = new URLSearchParams(window.location.search);
    const grid = getCatalogGrid();
    const categoryFromUrl = params.get("cat");
    if (grid && categoryFromUrl) grid.setAttribute("data-category", categoryFromUrl);
    const activeCategory = categoryFromUrl || "all";
    document.querySelectorAll("[data-filter]").forEach((button) => {
      button.classList.toggle(
        "active",
        String(button.getAttribute("data-filter")).toLowerCase() === activeCategory.toLowerCase()
      );
    });
    document.querySelectorAll(".search-bar input").forEach((input) => {
      if (params.get("q")) input.value = params.get("q");
    });
    document.querySelectorAll("[data-filter]").forEach((button) => {
      button.addEventListener("click", () => {
        document.querySelectorAll("[data-filter]").forEach((item) => item.classList.remove("active"));
        button.classList.add("active");
        const category = button.getAttribute("data-filter");
        if (grid) {
          if (!category || category.toLowerCase() === "all") grid.setAttribute("data-category", "all");
          else grid.setAttribute("data-category", category);
          loadServerCatalog(true);
        }
      });
    });
    document.querySelectorAll("[data-load-more]").forEach((button) => {
      button.hidden = true;
      button.addEventListener("click", () => loadServerCatalog(false));
    });
  }

  // ---------- Color theme switcher ----------
  const THEME_KEY = "shopilots_theme";
  const THEMES = ["pink", "purple", "blue", "teal", "orange", "rose", "white"];

  function applyTheme(name) {
    const theme = THEMES.includes(name) ? name : "pink";
    document.documentElement.setAttribute("data-theme", theme);
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch (e) {}
    document.querySelectorAll(".theme-swatch").forEach((el) => {
      el.classList.toggle("active", el.getAttribute("data-theme") === theme);
    });
  }

  function getSavedTheme() {
    try {
      return localStorage.getItem(THEME_KEY) || "pink";
    } catch (e) {
      return "pink";
    }
  }

  function injectThemeSwitcher() {
    const actions = document.querySelector(".header-actions");
    if (!actions || actions.querySelector(".theme-switcher")) return;

    const wrap = document.createElement("div");
    wrap.className = "theme-switcher";
    wrap.innerHTML =
      '<button type="button" class="theme-switcher-btn" title="Change colour theme" aria-label="Change colour theme">' +
      '<i class="bi bi-palette2"></i></button>' +
      '<div class="theme-menu" role="menu">' +
      '<div class="theme-menu-title">Colour theme</div>' +
      '<div class="theme-swatches">' +
      THEMES.map(
        (t) =>
          '<button type="button" class="theme-swatch" data-theme="' +
          t +
          '" title="' +
          t.charAt(0).toUpperCase() +
          t.slice(1) +
          '" aria-label="' +
          t +
          ' theme"></button>'
      ).join("") +
      "</div></div>";

    // Insert before cart / at start of actions
    actions.insertBefore(wrap, actions.firstChild);

    const btn = wrap.querySelector(".theme-switcher-btn");
    const menu = wrap.querySelector(".theme-menu");

    btn.addEventListener("click", function (e) {
      e.stopPropagation();
      menu.classList.toggle("open");
    });

    wrap.querySelectorAll(".theme-swatch").forEach((sw) => {
      sw.addEventListener("click", function (e) {
        e.stopPropagation();
        applyTheme(this.getAttribute("data-theme"));
        menu.classList.remove("open");
        if (typeof showToast === "function") {
          showToast("Theme: " + this.getAttribute("data-theme"));
        }
      });
    });

    document.addEventListener("click", function () {
      menu.classList.remove("open");
    });

    applyTheme(getSavedTheme());
  }

  // Apply saved theme ASAP (before paint if possible)
  applyTheme(getSavedTheme());

  function initSearchAndFilter() {
    initSearch();
    initShopFilter();
  }
  window.ShopiLots = window.ShopiLots || {};
  window.ShopiLots.searchProducts = searchProducts;
  window.ShopiLots.getAllProducts = getAllProducts;
  window.ShopiLots.productCardHTML = productCardHTML;
  window.ShopiLots.renderProductGrids = renderProductGrids;
  window.ShopiLots.loadServerCatalog = loadServerCatalog;

  function start() {
    init();
    initSearchAndFilter();
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start, { once: true });
  } else {
    start();
  }
})();
