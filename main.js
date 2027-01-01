// ---------- Back/Forward: put the customer back exactly where they were ----------
(function () {
  if (window.SLNav || !window.history || !window.sessionStorage) return;
  const PREFIX = "sl_nav:";
  const state = history.state || {};
  const key = state.slKey || Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  if (!state.slKey) history.replaceState({ ...state, slKey: key }, "");
  history.scrollRestoration = "manual";
  const entry = performance.getEntriesByType("navigation")[0];
  let saved = null;
  if (entry && entry.type === "back_forward") {
    try { saved = JSON.parse(sessionStorage.getItem(PREFIX + key)); } catch (_) {}
  }
  const nav = (window.SLNav = { saved: saved ? saved.data : {}, keep: {} });
  const CARDS = ".product-card[data-id]";
  const place = (card) => (card.closest("[id]")?.id || "") + "|" + card.dataset.id;

  window.addEventListener("pagehide", () => {
    const card = [...document.querySelectorAll(CARDS)].find((c) => { const r = c.getBoundingClientRect(); return r.height && r.top >= 0 && r.top < innerHeight; });
    const snapshot = {
      x: scrollX, y: scrollY, height: document.documentElement.scrollHeight,
      card: card && { place: place(card), top: card.getBoundingClientRect().top },
      rows: [...document.querySelectorAll("[id]")].filter((el) => el.scrollLeft > 0).map((el) => [el.id, el.scrollLeft]),
      data: {},
    };
    Object.entries(nav.keep).forEach(([name, get]) => (snapshot.data[name] = get()));
    const text = JSON.stringify(snapshot);
    try { sessionStorage.setItem(PREFIX + key, text); }
    catch (_) {
      // storage full: drop older pages and try once more
      Object.keys(sessionStorage).filter((k) => k.startsWith(PREFIX)).forEach((k) => sessionStorage.removeItem(k));
      try { sessionStorage.setItem(PREFIX + key, text); } catch (_) {}
    }
  });

  if (!saved) return;
  document.addEventListener("DOMContentLoaded", () => {
    document.body.style.minHeight = saved.height + "px"; // room to scroll while products load
    let stop = false, steady = 0;
    const started = Date.now();
    const cancel = () => (stop = true); // never fight the customer
    ["wheel", "touchstart", "keydown", "mousedown"].forEach((t) => addEventListener(t, cancel, { once: true, passive: true }));
    (function apply() {
      const card = saved.card && [...document.querySelectorAll(CARDS)].find((c) => place(c) === saved.card.place && c.getBoundingClientRect().height);
      const y = card ? card.getBoundingClientRect().top + scrollY - saved.card.top : saved.y;
      saved.rows.forEach(([id, left]) => { const el = document.getElementById(id); if (el && Math.abs(el.scrollLeft - left) > 1) el.scrollTo({ left, behavior: "instant" }); });
      if (!stop && Math.abs(scrollY - y) > 1) { window.scrollTo({ left: saved.x, top: y, behavior: "instant" }); steady = 0; }
      else steady++;
      const ready = card || !saved.card;
      if (!stop && Date.now() - started < 8000 && !(ready && steady > 15 && Date.now() - started > 1500)) return setTimeout(apply, 100);
      document.body.style.minHeight = "";
    })();
  });
})();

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
    let cart = getCart();
    if (product.shopilotsVariantId) {
      cart = cart.filter((i) => i.id !== product.id || i.shopilotsVariantId || i.variantName);
    }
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
  
  // One-time: improve mobile tap latency on common controls
  (function () {
    if (window.ShopiLotsTouchReady) return;
    window.ShopiLotsTouchReady = true;
    document.documentElement.style.touchAction = document.documentElement.style.touchAction || "manipulation";
  })();

  document.addEventListener("click", function (e) {
    // Add to cart buttons
    const addBtn = e.target.closest("[data-add-to-cart]");
    if (addBtn) {
      e.preventDefault();
      e.stopPropagation();
      // Multi-variant without a resolved variant: open product page so customer can pick options
      if (addBtn.dataset.needsOptions === "1" && !addBtn.dataset.shopilotsVariantId) {
        const id = addBtn.dataset.id;
        if (id) {
          // Immediate navigation; avoid looking like a dead press
          addBtn.classList.add("is-loading");
          addBtn.setAttribute("aria-busy", "true");
          location.href = getProductPath(id);
        }
        return;
      }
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
        qty: Math.max(1, parseInt(addBtn.dataset.qty || "1", 10) || 1),
      };
      addToCart(product);
      return;
    }

    // Wishlist hearts
    const swatchBtn = e.target.closest(".card-swatch");
    if (swatchBtn) {
      e.preventDefault();
      e.stopPropagation();
      const wrap = swatchBtn.closest(".card-img-wrap");
      const imgEl = wrap && wrap.querySelector(".product-img");
      const nextImg = swatchBtn.getAttribute("data-img");
      if (imgEl && nextImg) imgEl.src = nextImg;
      if (wrap) wrap.querySelectorAll(".card-swatch").forEach((b) => b.classList.remove("active"));
      swatchBtn.classList.add("active");
      return;
    }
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
      e.preventDefault();
      window.ShopiLotsToggleDrawer && window.ShopiLotsToggleDrawer();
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

  const CATALOG_SHUFFLE_KEY = "shopilots_catalog_shuffle_v1";
  const CATALOG_SHUFFLE_INTERVAL_MS = 8 * 60 * 60 * 1000;
  let catalogShuffleSeedForThisPage = null;

  function getCatalogShuffleSeed(grid, params) {
    // Explicit searches/sorts and curated sections retain their existing order.
    if (
      params.has("q") || params.has("sort") || params.has("order") ||
      /\/(?:new-arrivals|best-sellers|flash-sale|campaigns?|collection)(?:\.html|\/|$)/i.test(window.location.pathname) ||
      grid.hasAttribute("data-no-reshuffle") ||
      grid.hasAttribute("data-sale-only") ||
      grid.hasAttribute("data-wishlist-only") ||
      grid.hasAttribute("data-curated")
    ) return "";
    // Freeze the chosen seed for this page lifetime so a long browsing session
    // never changes order halfway through pagination.
    if (catalogShuffleSeedForThisPage !== null) return catalogShuffleSeedForThisPage;

    const now = Date.now();
    let state;
    try {
      state = JSON.parse(localStorage.getItem(CATALOG_SHUFFLE_KEY) || "null");
    } catch (_) { state = null; }

    // First visit keeps the current catalogue order. A new stable seed is
    // generated only after the 8-hour display window expires.
    if (!state || !Number.isFinite(Number(state.createdAt))) {
      state = { seed: "", createdAt: now };
      try { localStorage.setItem(CATALOG_SHUFFLE_KEY, JSON.stringify(state)); } catch (_) {}
    } else if (now - Number(state.createdAt) >= CATALOG_SHUFFLE_INTERVAL_MS) {
      state = {
        seed: now.toString(36) + "-" + Math.random().toString(36).slice(2, 10),
        createdAt: now,
      };
      try { localStorage.setItem(CATALOG_SHUFFLE_KEY, JSON.stringify(state)); } catch (_) {}
    }
    catalogShuffleSeedForThisPage = state.seed || "";
    return catalogShuffleSeedForThisPage;
  }

  function getCatalogParams(grid) {
    const params = new URLSearchParams(window.location.search);
    const category = grid.hasAttribute("data-category")
      ? grid.getAttribute("data-category")
      : params.get("cat") || "";
    const query = params.get("q") || "";
    const shuffleSeed = getCatalogShuffleSeed(grid, params);
    return {
      page: catalogPage + 1,
      limit: parseInt(grid.getAttribute("data-limit") || "12", 10),
      status: "active",
      ...(category && category.toLowerCase() !== "all" ? { cat: category } : {}),
      ...(query ? { q: query } : {}),
      ...(shuffleSeed ? { shuffleSeed } : {}),
      ...(params.get("sort") ? { sort: params.get("sort") } : {}),
      ...(params.get("order") ? { order: params.get("order") } : {}),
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
    // Customer-facing: do not show product-count labels (homepage, shop, recommendations)
    document.querySelectorAll("#resultCount").forEach((count) => {
      count.textContent = "";
      count.hidden = true;
    });
  }

  function isProductImage(url) {
    return typeof url === "string" &&
      (url.startsWith("https://") || url.startsWith("http://") || url.startsWith("/uploads/") || url.startsWith("/assets/"));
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

    const back = window.SLNav?.saved.catalog;
    if ((reset || !catalogPage) && back?.items?.length) {  // first load has no reset flag
      window.SLNav.saved.catalog = null;
      catalogLoading = true; // stops infinite scroll fetching while we rebuild
      await ShopiLotsAPI.currencyReady;
      catalogLoading = false;
      apiCatalog = back.items;
      catalogPage = back.page;
      catalogPages = back.pages;
      renderProductGrids();
      updateLoadMoreButtons();
      setCatalogStatus("", false);
      return;
    }

    catalogLoading = true;
    updateLoadMoreButtons();
    setCatalogStatus("Loading products…", false);
    // Full-page preloader only on initial/reset catalog loads (not infinite-scroll pages)
    if (reset) ShopiLotsAPI.showPreloader?.("Loading products…");
    try {
      await Promise.race([
        ShopiLotsAPI.currencyReady || Promise.resolve(),
        new Promise((resolve) => setTimeout(resolve, 2500)),
      ]);
      const result = await ShopiLotsAPI.getProducts(getCatalogParams(grid));
      if (!result || !Array.isArray(result.items)) {
        throw new Error("The product API returned an invalid catalogue.");
      }
      // Public API already returns only listable active products and redacts supplier
      // names. Do NOT filter by "CJ Dropshipping"/"AliExpress" here — that hid every product.
      const items = result.items
        .filter((product) => {
          if (!product) return false;
          if (product.status && product.status !== "active") return false;
          return true;
        })
        .map((product) => ({
          id: String(product._id || product.id),
          name: product.title || product.name || "Product",
          price: Math.round(Number(product.priceKobo != null ? product.priceKobo : (Number(product.price)||0)*100) / 100),
          image: (product.imageUrls || []).find(isProductImage) || product.image || "",
          supplier: "",
          supplierSku: product.supplier?.sku || "",
          variantId: product.supplier?.variantId || "",
          variants: (Array.isArray(product.variants) ? product.variants : [])
            .filter((variant) => variant.isAvailable !== false)
            .map((variant) => ({
              shopilotsVariantId: variant.shopilotsVariantId || "",
              supplierVariantId: variant.supplierVariantId || variant.vid || "",
              supplierSku: variant.variantSku || "",
              variantName: variant.variantName || variant.variantKey || "",
              price: Math.round(Number(variant.priceKobo ?? product.priceKobo) / 100),
              image: isProductImage(variant.imageUrl) ? variant.imageUrl : "",
              stock: Number(variant.stock) || 0,
            })),
          category: product.category || "",
          oldPrice: product.oldPriceKobo
            ? Math.round(Number(product.oldPriceKobo) / 100)
            : null,
          badge: product.badge || "",
          salePct: product.salePct || null,
          status: product.status || "active",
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
      // Customer-facing: no product-count labels (Section 5)
      if (!matchingCount) {
        setCatalogStatus(
          grid.hasAttribute("data-wishlist-only")
            ? "You have no saved products yet."
            : grid.hasAttribute("data-sale-only")
              ? "No products are currently marked on sale."
              : "No active products are available yet. Import and activate a product in Admin > Import to show its images.",
          false
        );
      } else {
        setCatalogStatus("", false);
      }
    } catch (error) {
      setCatalogStatus(error.message || "Could not load products.", true);
      console.error("Could not load the product catalogue:", error);
    } finally {
      catalogLoading = false;
      updateLoadMoreButtons();
      if (reset) ShopiLotsAPI.hidePreloader?.();
    }
  }

  if (window.SLNav) window.SLNav.keep.catalog = () => ({ items: apiCatalog, page: catalogPage, pages: catalogPages });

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

    const attrMap = (variant) => {
      const attrs = {};
      if (variant.attributes && typeof variant.attributes === "object") {
        if (variant.attributes instanceof Map) {
          variant.attributes.forEach((v, k) => { attrs[String(k)] = String(v); });
        } else {
          Object.entries(variant.attributes).forEach(([k, v]) => { attrs[String(k)] = String(v); });
        }
      }
      if (variant.color) attrs.Colour = String(variant.color);
      if (variant.size) attrs.Size = String(variant.size);
      // Parse variantKey like "Black-XL"
      if (!attrs.Colour && !attrs.Size && typeof variant.variantKey === "string") {
        const parts = variant.variantKey.split(/[-;/|]/).map((p) => p.trim()).filter(Boolean);
        if (parts.length >= 2) {
          attrs.Colour = parts[0];
          attrs.Size = parts.slice(1).join("-");
        }
      }
      return attrs;
    };

    const trackRecentlyViewed = (id) => {
      try {
        const key = "shopilots_recent";
        const list = JSON.parse(localStorage.getItem(key) || "[]").filter((x) => x && x !== id);
        list.unshift(id);
        localStorage.setItem(key, JSON.stringify(list.slice(0, 12)));
      } catch (_) { /* ignore */ }
    };

    ShopiLotsAPI.showPreloader?.("Loading product…");
    try {
      await ShopiLotsAPI.currencyReady;
      const product = await ShopiLotsAPI.getProduct(productId);
      if (!product || !product._id) throw new Error("This product is unavailable.");

      const images = (product.imageUrls || []).filter(isProductImage);
      if (!images.length) throw new Error("This product has no available images.");

      trackRecentlyViewed(String(product._id));
      document.title = product.title + " | ShopiLots";
      document.getElementById("productTitle").textContent = product.title;
      const priceEl = document.getElementById("productPrice");
      const nairaPrice = Number(product.priceKobo) / 100;
      if (priceEl) {
        priceEl.dataset.naira = String(nairaPrice);
        priceEl.textContent = ShopiLotsAPI.formatNaira(nairaPrice);
      }

      let activePdpPriceKobo = Number(product.priceKobo) || 0;
      let activePdpOldPriceKobo = Number(product.oldPriceKobo) || 0;
      let refreshSheetSummary = null;
      let refreshVariantOptions = null;

      /** Update PDP price bar: current, strikethrough original, % OFF badge */
      const updatePdpPricing = (priceKobo, oldPriceKobo) => {
        const priceNode = document.getElementById("productPrice");
        const oldNode = document.getElementById("productOldPrice");
        const badgeNode = document.getElementById("productSaleBadge");
        const bar = document.getElementById("productPriceBar");
        const current = Number(priceKobo) || 0;
        const original = Number(oldPriceKobo) || 0;
        activePdpPriceKobo = current;
        activePdpOldPriceKobo = original;
        if (priceNode) {
          priceNode.dataset.naira = String(current / 100);
          priceNode.textContent = ShopiLotsAPI.formatNaira(current / 100);
        }
        const onSale = original > current && original > 0 && current >= 0;
        if (onSale) {
          const pct = Math.round(((original - current) / original) * 100);
          if (oldNode) {
            oldNode.dataset.naira = String(original / 100);
            oldNode.textContent = ShopiLotsAPI.formatNaira(original / 100);
            oldNode.hidden = false;
          }
          if (badgeNode) {
            if (pct > 0) {
              badgeNode.textContent = "-" + pct + "% OFF";
              badgeNode.hidden = false;
            } else {
              badgeNode.textContent = "";
              badgeNode.hidden = true;
            }
          }
          if (bar) bar.setAttribute("data-on-sale", "1");
        } else {
          if (oldNode) {
            oldNode.dataset.naira = "";
            oldNode.textContent = "";
            oldNode.hidden = true;
          }
          if (badgeNode) {
            badgeNode.textContent = "";
            badgeNode.hidden = true;
          }
          if (bar) bar.setAttribute("data-on-sale", "0");
        }
      };
      window.__shopilotsUpdatePdpPricing = updatePdpPricing;
      updatePdpPricing(product.priceKobo, product.oldPriceKobo);

      // Shipping info badge (product-specific from admin) — stored in NGN and
      // reformatted whenever the global display currency changes.
      const shipEl = document.getElementById("productShipping") || document.getElementById("productShippingInfo");
      const renderProductShipping = () => {
        if (!shipEl) return;
        const ship = product.shipping || {};
        const mode = String(ship.mode || "").toLowerCase();
        const eta = ship.estimatedDelivery || ship.eta || ship.deliveryEstimate || "";
        const safeEta = eta ? "<span>Estimated delivery: " + String(eta).replace(/</g, "") + "</span>" : "";
        const feeKobo = Number(ship.feeKobo);
        const fee = Number.isFinite(feeKobo) && feeKobo >= 0 ? feeKobo : null;
        if (mode === "free" || (fee === 0 && mode !== "supplier")) {
          shipEl.className = "pdp-shipping-badge free";
          shipEl.innerHTML = "<strong><i class=\"bi bi-truck\"></i> FREE SHIPPING</strong>" + safeEta;
        } else if (fee != null && fee > 0) {
          shipEl.className = "pdp-shipping-badge paid";
          shipEl.innerHTML = "<strong><i class=\"bi bi-truck\"></i> Shipping: " + ShopiLotsAPI.formatNaira(fee / 100) + "</strong>" + safeEta;
        } else if (mode === "supplier") {
          shipEl.className = "pdp-shipping-badge paid";
          shipEl.innerHTML = "<strong><i class=\"bi bi-truck\"></i> SHIPPING</strong><span>Calculated at checkout (depends on delivery location).</span>" + safeEta;
        } else if (eta) {
          shipEl.className = "pdp-shipping-badge paid";
          shipEl.innerHTML = "<strong><i class=\"bi bi-truck\"></i> SHIPPING</strong>" + safeEta;
        } else {
          shipEl.className = "pdp-shipping-badge unknown";
          shipEl.textContent = "Shipping information currently unavailable.";
        }
      };
      renderProductShipping();
      // Sale badge wording handled by updatePdpPricing


      // Gallery — horizontal track slider (native-style swipe)
      let activeImageIndex = 0;
      let setMainImage = (url, index) => {
        activeImageIndex = Math.max(0, Math.min((images.length || 1) - 1, Number(index) || 0));
      };
      const mainImage = document.getElementById("productMainImage");
      if (mainImage) {
      mainImage.classList.add("pdp-gallery-viewport");
      mainImage.style.position = "relative";
      mainImage.style.overflow = "hidden";
      mainImage.style.touchAction = "pan-y";

      const track = document.createElement("div");
      track.className = "pdp-gallery-track";
      const slideImgs = [];
      images.forEach((url, index) => {
        const slide = document.createElement("div");
        slide.className = "pdp-gallery-slide";
        const img = document.createElement("img");
        img.className = "product-img";
        img.alt = (product.title || "Product") + " image " + (index + 1);
        img.src = url;
        img.draggable = false;
        img.loading = index === 0 ? "eager" : "lazy";
        slide.appendChild(img);
        track.appendChild(slide);
        slideImgs.push(img);
      });
      mainImage.replaceChildren(track);

      // Image counter (preserve existing behaviour: 1/7 style)
      let counter = document.getElementById("pdpImageCounter");
      if (!counter) {
        counter = document.createElement("span");
        counter.id = "pdpImageCounter";
        counter.className = "pdp-image-counter";
        mainImage.appendChild(counter);
      }

      const prefersReducedMotion = typeof window.matchMedia === "function"
        && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

      const applyTrackPosition = (index, withTransition) => {
        if (withTransition && !prefersReducedMotion) {
          track.style.transition = "transform 0.38s ease-out";
        } else if (withTransition && prefersReducedMotion) {
          track.style.transition = "none";
        } else {
          track.style.transition = "none";
        }
        track.style.transform = "translate3d(" + (-index * 100) + "%, 0, 0)";
      };

      setMainImage = (url, index) => {   if (!images.length) return;
        const safeIndex = Math.max(0, Math.min(images.length - 1, Number(index) || 0));
        activeImageIndex = safeIndex;
        // Keep slide src in sync when colour/variant changes image URL at an index
        if (url && slideImgs[safeIndex] && slideImgs[safeIndex].src !== url) {
          // If URL is in the list at another index, jump there; else update current slide
          const found = images.indexOf(url);
          if (found >= 0) {
            activeImageIndex = found;
          } else {
            slideImgs[safeIndex].src = url;
            images[safeIndex] = url;
          }
        }
        applyTrackPosition(activeImageIndex, true);

        const thumbs = document.getElementById("productThumbs");
        if (thumbs) {
          thumbs.querySelectorAll(".thumb").forEach((t, i) => {
            t.classList.toggle("active", i === activeImageIndex);
          });
        }
        const dots = document.getElementById("productDots");
        if (dots) {
          dots.querySelectorAll("button").forEach((d, i) => {
            d.classList.toggle("active", i === activeImageIndex);
          });
        }
        if (counter && images.length) {
          counter.textContent = (activeImageIndex + 1) + "/" + images.length;
          counter.hidden = images.length < 2;
        }
      };

      // Initial position + counter
      applyTrackPosition(0, false);
      if (counter) {
        counter.textContent = images.length ? ("1/" + images.length) : "";
        counter.hidden = images.length < 2;
      }

      const thumbs = document.getElementById("productThumbs");
      if (thumbs) {
        thumbs.replaceChildren();
        images.forEach((url, index) => {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "thumb" + (index === 0 ? " active" : "");
          btn.setAttribute("aria-label", "View product image " + (index + 1));
          btn.style.backgroundImage = "url(\"" + url.replace(/"/g, "%22") + "\")";
          btn.addEventListener("click", () => setMainImage(url, index));
          thumbs.appendChild(btn);
        });
      }

      const dots = document.getElementById("productDots");
      if (dots) {
        dots.replaceChildren();
        images.forEach((url, index) => {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = index === 0 ? "active" : "";
          btn.setAttribute("aria-label", "Image " + (index + 1));
          btn.addEventListener("click", () => setMainImage(url, index));
          dots.appendChild(btn);
        });
      }

      // Full-screen product image viewer. This is a separate layer and does not
      // change the underlying product gallery position or selected variant.
      let lightbox = document.getElementById("pdpLightbox");
      if (!lightbox) {
        lightbox = document.createElement("section");
        lightbox.id = "pdpLightbox";
        lightbox.className = "pdp-lightbox";
        lightbox.hidden = true;
        lightbox.setAttribute("role", "dialog");
        lightbox.setAttribute("aria-modal", "true");
        lightbox.setAttribute("aria-label", "Product image viewer");
        lightbox.innerHTML = `
          <button type="button" class="pdp-lightbox-close" id="pdpLightboxClose" aria-label="Close image viewer" title="Close">&times;</button>
          <button type="button" class="pdp-lightbox-download" id="pdpLightboxDownload" aria-label="Download current image" title="Download image"><i class="bi bi-download" aria-hidden="true"></i></button>
          <button type="button" class="pdp-lightbox-nav pdp-lightbox-prev" id="pdpLightboxPrev" aria-label="Previous image"><i class="bi bi-chevron-left" aria-hidden="true"></i></button>
          <div class="pdp-lightbox-stage"><img id="pdpLightboxImg" alt="Product image" draggable="false"></div>
          <button type="button" class="pdp-lightbox-nav pdp-lightbox-next" id="pdpLightboxNext" aria-label="Next image"><i class="bi bi-chevron-right" aria-hidden="true"></i></button>
          <span class="pdp-lightbox-counter" id="pdpLightboxCounter" aria-live="polite"></span>
          <span class="pdp-lightbox-status" id="pdpLightboxStatus" role="status" aria-live="polite"></span>`;
        document.body.appendChild(lightbox);
      }
      const lightboxImg = lightbox.querySelector("#pdpLightboxImg");
      const lightboxStage = lightbox.querySelector(".pdp-lightbox-stage");
      const lightboxCounter = lightbox.querySelector("#pdpLightboxCounter");
      const lightboxStatus = lightbox.querySelector("#pdpLightboxStatus");
      const closeButton = lightbox.querySelector("#pdpLightboxClose");
      const downloadButton = lightbox.querySelector("#pdpLightboxDownload");
      const prevButton = lightbox.querySelector("#pdpLightboxPrev");
      const nextButton = lightbox.querySelector("#pdpLightboxNext");
      let viewerIndex = 0;
      let viewerOpen = false;
      let previousBodyOverflow = "";
      let zoomScale = 1;
      let panX = 0;
      let panY = 0;
      let lastTapAt = 0;
      let lastTapX = 0;
      let lastTapY = 0;
      const activePointers = new Map();
      let gestureStart = null;

      const resetViewerTransform = () => {
        zoomScale = 1; panX = 0; panY = 0;
        if (lightboxImg) lightboxImg.style.transform = "translate3d(0,0,0) scale(1)";
      };
      const applyViewerTransform = () => {
        if (!lightboxImg) return;
        const maxX = Math.max(0, (lightboxImg.offsetWidth * (zoomScale - 1)) / 2);
        const maxY = Math.max(0, (lightboxImg.offsetHeight * (zoomScale - 1)) / 2);
        panX = Math.max(-maxX, Math.min(maxX, panX));
        panY = Math.max(-maxY, Math.min(maxY, panY));
        lightboxImg.style.transform = `translate3d(${panX}px, ${panY}px, 0) scale(${zoomScale})`;
      };
      const showViewerImage = (index) => {
        if (!images.length || !lightboxImg) return;
        viewerIndex = (index + images.length) % images.length;
        const url = images[viewerIndex] || slideImgs[viewerIndex]?.src || "";
        lightboxImg.src = url;
        lightboxImg.alt = `${product.title || "Product"} image ${viewerIndex + 1}`;
        lightboxCounter.textContent = `${viewerIndex + 1} / ${images.length}`;
        prevButton.hidden = images.length < 2;
        nextButton.hidden = images.length < 2;
        resetViewerTransform();
        if (lightboxStatus) lightboxStatus.textContent = "";
      };
      const openLightbox = () => {
        if (!lightbox || !lightboxImg || !images.length) return;
        showViewerImage(activeImageIndex);
        viewerOpen = true;
        previousBodyOverflow = document.body.style.overflow;
        document.body.style.overflow = "hidden";
        lightbox.hidden = false;
        closeButton.focus({ preventScroll: true });
      };
      const closeLightbox = () => {
        if (!viewerOpen) return;
        viewerOpen = false;
        lightbox.hidden = true;
        document.body.style.overflow = previousBodyOverflow;
        activePointers.clear();
        gestureStart = null;
        resetViewerTransform();
        if (mainImage && typeof mainImage.focus === "function") mainImage.focus({ preventScroll: true });
      };
      const moveViewer = (direction) => {
        if (!images.length) return;
        showViewerImage(viewerIndex + direction);
      };

      // Only open after a tap, never after the main gallery's horizontal swipe.
      let suppressClick = false;
      mainImage.addEventListener("click", (e) => {
        if (suppressClick) { suppressClick = false; return; }
        if (e.target.closest(".pdp-image-counter")) return;
        openLightbox();
      });
      mainImage.setAttribute("tabindex", "0");
      mainImage.setAttribute("role", "button");
      mainImage.setAttribute("aria-label", "Open product images in full screen");
      mainImage.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openLightbox(); }
      });
      closeButton.addEventListener("click", closeLightbox);
      lightbox.addEventListener("click", (e) => { if (e.target === lightbox) closeLightbox(); });
      prevButton.addEventListener("click", () => moveViewer(-1));
      nextButton.addEventListener("click", () => moveViewer(1));

      // Pinch zoom, double-tap zoom, pan while zoomed, and swipe between images.
      const distanceBetween = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
      lightboxImg.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        lightboxImg.setPointerCapture?.(e.pointerId);
        activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (activePointers.size === 2) {
          const pts = Array.from(activePointers.values());
          gestureStart = { type: "pinch", distance: distanceBetween(pts[0], pts[1]), scale: zoomScale, panX, panY };
        } else if (activePointers.size === 1) {
          gestureStart = { type: zoomScale > 1 ? "pan" : "swipe", x: e.clientX, y: e.clientY, panX, panY, moved: false };
        }
      });
      lightboxImg.addEventListener("pointermove", (e) => {
        if (!activePointers.has(e.pointerId)) return;
        activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (activePointers.size >= 2) {
          const pts = Array.from(activePointers.values()).slice(0, 2);
          if (!gestureStart || gestureStart.type !== "pinch") {
            gestureStart = { type: "pinch", distance: distanceBetween(pts[0], pts[1]), scale: zoomScale, panX, panY };
          }
          zoomScale = Math.max(1, Math.min(4, gestureStart.scale * (distanceBetween(pts[0], pts[1]) / Math.max(1, gestureStart.distance))));
          applyViewerTransform();
        } else if (activePointers.size === 1 && gestureStart) {
          const dx = e.clientX - gestureStart.x;
          const dy = e.clientY - gestureStart.y;
          if (Math.abs(dx) + Math.abs(dy) > 5) gestureStart.moved = true;
          if (gestureStart.type === "pan" || zoomScale > 1) {
            panX = gestureStart.panX + dx; panY = gestureStart.panY + dy; applyViewerTransform();
          }
        }
      });
      const finishViewerPointer = (e) => {
        const point = activePointers.get(e.pointerId);
        activePointers.delete(e.pointerId);
        if (activePointers.size === 1) {
          const remaining = Array.from(activePointers.values())[0];
          gestureStart = { type: zoomScale > 1 ? "pan" : "swipe", x: remaining.x, y: remaining.y, panX, panY, moved: true };
          return;
        }
        if (activePointers.size) return;
        if (gestureStart && gestureStart.type === "swipe" && !gestureStart.moved && point) {
          const now = Date.now();
          const isDoubleTap = now - lastTapAt < 320 && Math.hypot(point.x - lastTapX, point.y - lastTapY) < 28;
          if (isDoubleTap) {
            zoomScale = zoomScale > 1 ? 1 : 2.5;
            if (zoomScale === 1) { panX = 0; panY = 0; }
            applyViewerTransform(); lastTapAt = 0;
          } else { lastTapAt = now; lastTapX = point.x; lastTapY = point.y; }
        } else if (gestureStart && gestureStart.type === "swipe" && point && zoomScale === 1) {
          const dx = point.x - gestureStart.x;
          if (Math.abs(dx) > 55) moveViewer(dx < 0 ? 1 : -1);
        }
        gestureStart = null;
      };
      lightboxImg.addEventListener("pointerup", finishViewerPointer);
      lightboxImg.addEventListener("pointercancel", finishViewerPointer);
      lightboxImg.addEventListener("dblclick", (e) => {
        e.preventDefault(); zoomScale = zoomScale > 1 ? 1 : 2.5;
        if (zoomScale === 1) { panX = 0; panY = 0; }
        applyViewerTransform();
      });
      lightbox.addEventListener("wheel", (e) => {
        if (!e.ctrlKey && !e.metaKey) return;
        e.preventDefault(); zoomScale = Math.max(1, Math.min(4, zoomScale + (e.deltaY < 0 ? 0.2 : -0.2)));
        if (zoomScale === 1) { panX = 0; panY = 0; }
        applyViewerTransform();
      }, { passive: false });

      const safeFilePart = (value) => String(value || "product").normalize("NFKD").replace(/[^a-zA-Z0-9-_]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 70) || "product";
      downloadButton.addEventListener("click", async () => {
        const url = images[viewerIndex] || slideImgs[viewerIndex]?.src || "";
        if (!url) return;
        downloadButton.disabled = true;
        lightboxStatus.textContent = "Preparing download…";
        try {
          const response = await fetch(url, { mode: "cors", credentials: "omit" });
          if (!response.ok) throw new Error(`Image request failed (${response.status})`);
          const blob = await response.blob();
          if (!blob.type.startsWith("image/")) throw new Error("The URL did not return an image.");
          const urlObject = URL.createObjectURL(blob);
          const extMatch = (new URL(url, window.location.href).pathname.match(/\.([a-z0-9]{2,5})$/i) || [])[1];
          const extension = (extMatch || (blob.type.split("/")[1] || "jpg").replace("jpeg", "jpg")).toLowerCase();
          const filename = `${safeFilePart(product.title)}-${viewerIndex + 1}.${extension}`;
          const link = document.createElement("a");
          link.href = urlObject; link.download = filename; link.style.display = "none";
          document.body.appendChild(link); link.click(); link.remove();
          setTimeout(() => URL.revokeObjectURL(urlObject), 30000);
          lightboxStatus.textContent = "Download started.";
        } catch (error) {
          console.warn("Product image download unavailable:", error);
          lightboxStatus.textContent = "Download blocked by the image host. Open the image in a new tab to save it.";
          // Do not claim success. Opening the original URL lets the customer use
          // the browser's native Save Image action when CORS prevents a download.
          const fallback = document.createElement("a");
          fallback.href = url; fallback.target = "_blank"; fallback.rel = "noopener";
          fallback.click();
        } finally {
          downloadButton.disabled = false;
        }
      });

      document.addEventListener("keydown", (e) => {
        if (!viewerOpen) return;
        if (e.key === "Escape") { e.preventDefault(); closeLightbox(); }
        else if (e.key === "ArrowLeft" && zoomScale === 1) { e.preventDefault(); moveViewer(-1); }
        else if (e.key === "ArrowRight" && zoomScale === 1) { e.preventDefault(); moveViewer(1); }
      });

      // Finger-following horizontal swipe (does not block vertical page scroll)
      let pointerDown = false;
      let startX = 0;
      let startY = 0;
      let dx = 0;
      let axisLocked = null; // "x" | "y" | null

      const onPointerDown = (clientX, clientY) => {
        if (images.length < 2) return;
        pointerDown = true;
        startX = clientX;
        startY = clientY;
        dx = 0;
        axisLocked = null;
        track.style.transition = "none";
      };

      const onPointerMove = (clientX, clientY) => {
        if (!pointerDown || images.length < 2) return;
        const moveX = clientX - startX;
        const moveY = clientY - startY;
        if (axisLocked == null && (Math.abs(moveX) > 6 || Math.abs(moveY) > 6)) {
          axisLocked = Math.abs(moveX) > Math.abs(moveY) ? "x" : "y";
        }
        if (axisLocked !== "x") return;
        dx = moveX;
        // Resist overscroll at ends
        let resist = dx;
        if ((activeImageIndex === 0 && dx > 0) || (activeImageIndex === images.length - 1 && dx < 0)) {
          resist = dx * 0.35;
        }
        const width = mainImage.clientWidth || 1;
        const pct = (resist / width) * 100;
        track.style.transform = "translate3d(" + (-activeImageIndex * 100 + pct) + "%, 0, 0)";
      };

      const onPointerUp = () => {
        if (!pointerDown) return;
        pointerDown = false;
        if (axisLocked === "x" && Math.abs(dx) > 12) {
          suppressClick = true;
        }
        if (axisLocked === "x") {
          const width = mainImage.clientWidth || 1;
          const threshold = Math.min(48, width * 0.18);
          if (dx < -threshold && activeImageIndex < images.length - 1) {
            setMainImage(images[activeImageIndex + 1], activeImageIndex + 1);
          } else if (dx > threshold && activeImageIndex > 0) {
            setMainImage(images[activeImageIndex - 1], activeImageIndex - 1);
          } else {
            applyTrackPosition(activeImageIndex, true);
          }
        }
        dx = 0;
        axisLocked = null;
      };

      mainImage.addEventListener("touchstart", (e) => {
        if (!e.changedTouches || !e.changedTouches[0]) return;
        onPointerDown(e.changedTouches[0].clientX, e.changedTouches[0].clientY);
        mainImage.classList.remove("is-swiping-x");
      }, { passive: true });
      mainImage.addEventListener("touchmove", (e) => {
        if (!e.changedTouches || !e.changedTouches[0]) return;
        onPointerMove(e.changedTouches[0].clientX, e.changedTouches[0].clientY);
        // When locked to horizontal gallery swipe, stop page from scrolling/shifting
        if (axisLocked === "x") {
          mainImage.classList.add("is-swiping-x");
          if (e.cancelable) e.preventDefault();
        }
      }, { passive: false });
      mainImage.addEventListener("touchend", (e) => {
        onPointerUp();
        mainImage.classList.remove("is-swiping-x");
      }, { passive: true });
      mainImage.addEventListener("touchcancel", (e) => {
        onPointerUp();
        mainImage.classList.remove("is-swiping-x");
      }, { passive: true });

      // Mouse drag (desktop)
      mainImage.addEventListener("mousedown", (e) => {
        if (e.button !== 0) return;
        onPointerDown(e.clientX, e.clientY);
      });
      window.addEventListener("mousemove", (e) => {
        if (!pointerDown) return;
        onPointerMove(e.clientX, e.clientY);
      });
      window.addEventListener("mouseup", onPointerUp);

      // Expose for colour/variant handlers in this scope
      mainImage._setMainImage = setMainImage;
      mainImage._getActiveImageIndex = () => activeImageIndex;

      } // end mainImage gallery

      const addButton = document.getElementById("productAddButton");
      addButton.dataset.id = product._id;
      addButton.dataset.name = product.title;
      addButton.dataset.price = String(Math.round(Number(product.priceKobo) / 100));
      addButton.dataset.image = images[0];
      addButton.dataset.supplierSku = "";
      addButton.dataset.supplierVariantId = "";
      addButton.dataset.shopilotsVariantId = "";
      addButton.dataset.variantName = "";

      const wishlistButton = document.getElementById("productWishlistButton");

      // Customer assistance (product page) — compact, non-intrusive
      (function injectProductHelp() {
        const content = document.getElementById("productContent");
        if (!content || document.getElementById("productHelpAssist")) return;
        const box = document.createElement("div");
        box.id = "productHelpAssist";
        box.className = "mt-4";
        box.innerHTML =
          '<button type="button" class="btn btn-outline btn-sm" id="productHelpToggle">Need help with this product?</button>' +
          '<div id="productHelpPanel" class="card p-3 mt-2" hidden>' +
          '<p class="small mb-2">Questions about this item, shipping, returns or payment can be sent to Customer Support.</p>' +
          '<a class="btn btn-primary btn-sm" id="productHelpContact">Contact Customer Support</a>' +
          '</div>';
        content.appendChild(box);
        box.querySelector("#productHelpToggle").addEventListener("click", function () {
          const panel = document.getElementById("productHelpPanel");
          panel.hidden = !panel.hidden;
        });
        box.querySelector("#productHelpContact").addEventListener("click", function (e) {
          e.preventDefault();
          const title = document.getElementById("productTitle")?.textContent || "";
          const id = product && (product._id || product.id);
          const q = new URLSearchParams({ productId: id || "", productTitle: title });
          location.href = (location.pathname.includes("/pages/") ? "contact.html" : "pages/contact.html") + "?" + q.toString();
        });
      })();

      wishlistButton.dataset.id = product._id;
      if (getWishlist().includes(String(product._id))) wishlistButton.classList.add("active");

      const allVariants = (Array.isArray(product.variants) ? product.variants : [])
        .filter((v) => v.isAvailable !== false);
      const sellable = allVariants.filter((v) => Number(v.stock) > 0);

      // --- Bottom sheet (Part 2) ---
      let sheetQty = 1;
      const sheet = document.getElementById("variantSheet");
      const sheetBackdrop = document.getElementById("variantSheetBackdrop");
      const openVariantSheet = () => {
        if (!sheet) return;
        sheet.hidden = false;
        if (sheetBackdrop) sheetBackdrop.hidden = false;
        requestAnimationFrame(() => sheet.classList.add("is-open"));
        document.body.style.overflow = "hidden";
      };
      const closeVariantSheet = () => {
        if (!sheet) return;
        sheet.classList.remove("is-open");
        setTimeout(() => {
          sheet.hidden = true;
          if (sheetBackdrop) sheetBackdrop.hidden = true;
          document.body.style.overflow = "";
        }, 280);
      };
      document.getElementById("variantSheetClose")?.addEventListener("click", closeVariantSheet);
      sheetBackdrop?.addEventListener("click", closeVariantSheet);
      (function bindOpenSheet() {
        const openBtn = document.getElementById("productOpenSheet");
        if (!openBtn || openBtn.dataset.sheetBound === "1") return;
        openBtn.dataset.sheetBound = "1";
        openBtn.style.touchAction = "manipulation";
        // Single reliable path: click covers mouse + synthesized mobile taps
        openBtn.addEventListener("click", function (e) {
          e.preventDefault();
          e.stopPropagation();
          openVariantSheet();
        });
      })();
      document.getElementById("sheetQtyMinus")?.addEventListener("click", () => {
        sheetQty = Math.max(1, sheetQty - 1);
        const el = document.getElementById("sheetQtyValue");
        if (el) el.textContent = String(sheetQty);
        if (typeof updateSheetSummary === "function") updateSheetSummary();
      });
      document.getElementById("sheetQtyPlus")?.addEventListener("click", () => {
        sheetQty += 1;
        const el = document.getElementById("sheetQtyValue");
        if (el) el.textContent = String(sheetQty);
        if (typeof updateSheetSummary === "function") updateSheetSummary();
      });


      // Group by colour / size — prefer explicit variant.color, then attributes
      const colors = [];
      const colorSeen = new Set();
      const colorSource = sellable.length ? sellable : allVariants;
      colorSource.forEach((v) => {
        const a = attrMap(v);
        const c = String(
          v.color || a.Colour || a.Color || a.colour || a.color || ""
        ).trim();
        if (c && !colorSeen.has(c.toLowerCase())) {
          colorSeen.add(c.toLowerCase());
          const colourMap = product.colourImages || product.colorImages || {};
          const mapped = colourMap[c] || colourMap[c.toLowerCase()] || null;
          const mappedUrl = Array.isArray(mapped) ? mapped[0] : mapped;
          colors.push({
            name: c,
            image: (mappedUrl && isProductImage(mappedUrl))
              ? mappedUrl
              : (isProductImage(v.imageUrl) ? v.imageUrl : ""),
            images: Array.isArray(mapped) ? mapped.filter(isProductImage) : (mappedUrl && isProductImage(mappedUrl) ? [mappedUrl] : []),
          });
        }
      });

      let selectedColor = colors[0]?.name || "";
      let selectedSize = "";

      const sizesForColor = (color) => {
        const sizes = [];
        const seen = new Set();
        const pool = sellable.length ? sellable : allVariants;
        pool.forEach((v) => {
          const a = attrMap(v);
          const c = String(v.color || a.Colour || a.Color || a.colour || a.color || "").trim();
          const s = String(v.size || a.Size || a.size || "").trim();
          if (color && c && c.toLowerCase() !== color.toLowerCase()) return;
          if (s && !seen.has(s.toLowerCase())) {
            seen.add(s.toLowerCase());
            sizes.push(s);
          }
        });
        // Fallback: collect any size-like labels from variantName/variantKey
        if (!sizes.length) {
          pool.forEach((v) => {
            const a = attrMap(v);
            let s = String(v.size || a.Size || a.size || "").trim();
            if (!s && v.variantName) {
              const parts = String(v.variantName).split(/[\/|,]/);
              s = (parts[parts.length - 1] || "").trim();
            }
            if (s && !seen.has(s.toLowerCase()) && s.length < 24) {
              seen.add(s.toLowerCase());
              sizes.push(s);
            }
          });
        }
        return sizes;
      };

            const findVariant = (color, size) => {
        const pool = sellable.length ? sellable : allVariants;
        const match = pool.find((v) => {
          const a = attrMap(v);
          const c = String(v.color || a.Colour || a.Color || a.colour || a.color || "").trim();
          let s = String(v.size || a.Size || a.size || "").trim();
          if (!s && v.variantName) {
            const parts = String(v.variantName).split(/[\/|,]/);
            s = (parts[parts.length - 1] || "").trim();
          }
          const colorOk = !color || !c || c.toLowerCase() === color.toLowerCase();
          const sizeOk = !size || !s || s.toLowerCase() === size.toLowerCase();
          return colorOk && sizeOk;
        });
        return match || sellable[0] || allVariants[0];
      };

      const stockHint = document.getElementById("productStockHint");
      const stockIndicator = document.getElementById("productStockIndicator");
      let activePdpVariant = null;

      // Show only inventory values supplied by the product API. Variant stock
      // is shown for the selected variant; simple products use product.stock.
      const updatePdpStockIndicator = (stockValue, inventoryKnown = true) => {
        if (!stockIndicator) return;
        const hasValidStock = inventoryKnown === true &&
          stockValue !== null && stockValue !== undefined &&
          stockValue !== "" && Number.isFinite(Number(stockValue)) &&
          Number(stockValue) >= 0;
        if (!hasValidStock) {
          stockIndicator.hidden = true;
          stockIndicator.textContent = "";
          stockIndicator.classList.remove("is-out-of-stock");
          return;
        }
        const stock = Math.floor(Number(stockValue));
        stockIndicator.hidden = false;
        stockIndicator.classList.toggle("is-out-of-stock", stock <= 0);
        stockIndicator.textContent = stock > 0
          ? stock + "+ IN STOCK"
          : "OUT OF STOCK";
      };

      const applyVariant = (variant) => {
        if (!variant) return;
        activePdpVariant = variant;
        updatePdpStockIndicator(variant.stock, variant.inventoryKnown === true);
        const priceKobo = Number(variant.priceKobo ?? product.priceKobo);
        addButton.dataset.price = String(Math.round(priceKobo / 100));
        addButton.dataset.supplierSku = variant.variantSku || "";
        addButton.dataset.supplierVariantId = variant.supplierVariantId || variant.vid || "";
        addButton.dataset.shopilotsVariantId = variant.shopilotsVariantId || "";
        addButton.dataset.variantName = variant.variantName || variant.variantKey || "";
        addButton.dataset.image = isProductImage(variant.imageUrl) ? variant.imageUrl : images[0];
        // Prefer variant-specific compare-at when present; else product-level oldPriceKobo
        const variantOld =
          variant.oldPriceKobo != null
            ? Number(variant.oldPriceKobo)
            : product.oldPriceKobo != null
              ? Number(product.oldPriceKobo)
              : null;
        if (typeof window.__shopilotsUpdatePdpPricing === "function") {
          window.__shopilotsUpdatePdpPricing(priceKobo, variantOld);
        } else {
          const pe = document.getElementById("productPrice");
          if (pe) pe.textContent = ShopiLotsAPI.formatNaira(priceKobo / 100);
        }
        // A colour-level image assignment from the admin dashboard takes
        // precedence over a supplier variant image. This keeps the gallery
        // showing the exact image assigned to the currently selected colour,
        // including when the customer changes size within that colour.
        const colourImageMap = product.colourImages || product.colorImages || {};
        const selectedColourKey = String(selectedColor || "").trim().toLowerCase();
        let assignedColourImage = null;
        if (selectedColourKey && colourImageMap && typeof colourImageMap === "object") {
          const matchingKey = Object.keys(colourImageMap).find(
            (key) => String(key).trim().toLowerCase() === selectedColourKey
          );
          if (matchingKey) {
            const assigned = colourImageMap[matchingKey];
            const candidates = Array.isArray(assigned) ? assigned : [assigned];
            assignedColourImage = candidates.find(isProductImage) || null;
          }
        }

        if (assignedColourImage) {
          const assignedIndex = images.indexOf(assignedColourImage);
          // Admin assignments normally point to an existing gallery image.
          // setMainImage also safely handles a valid assigned URL not already
          // present in imageUrls by placing it in the current active slide.
          setMainImage(
            assignedColourImage,
            assignedIndex >= 0 ? assignedIndex : activeImageIndex
          );
        } else if (isProductImage(variant.imageUrl)) {
          // Preserve the existing variant-image fallback when no colour image
          // has been assigned, and leave the gallery untouched otherwise.
          const idx = images.indexOf(variant.imageUrl);
          setMainImage(variant.imageUrl, idx >= 0 ? idx : activeImageIndex);
        }
        const stock = Number(variant.stock) || 0;
        if (stockHint) {
          stockHint.textContent = stock > 0
            ? stock + " in stock"
            : "Out of stock";
        }
        addButton.disabled = stock <= 0;
      };

      if (!Array.isArray(product.variants) || product.variants.length === 0) {
        updatePdpStockIndicator(product.stock, product.inventoryKnown === true);
      }

      const colorControl = document.getElementById("productColorControl");
      const colorSwatches = document.getElementById("productColorSwatches");
      const colorLabel = document.getElementById("productColorLabel");
      const sizeControl = document.getElementById("productSizeControl");
      const sizeOptions = document.getElementById("productSizeOptions");
      const fallbackControl = document.getElementById("productVariantControl");
      const fallbackSelect = document.getElementById("productVariant");

      const renderSizes = () => {
        if (!sizeOptions) return;
        sizeOptions.replaceChildren();
        const sizes = sizesForColor(selectedColor);
        if (!sizes.length) {
          if (sizeControl) sizeControl.hidden = true;
          return;
        }
        if (sizeControl) sizeControl.hidden = false;
        if (!selectedSize || !sizes.some((s) => s.toLowerCase() === selectedSize.toLowerCase())) {
          selectedSize = sizes[0];
        }
        sizes.forEach((size) => {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "pdp-size-btn" + (size === selectedSize ? " active" : "");
          btn.textContent = size;
          btn.addEventListener("click", () => {
            selectedSize = size;
            renderSizes();
            applyVariant(findVariant(selectedColor, selectedSize));
          });
          sizeOptions.appendChild(btn);
        });
        // Keep Select Options sheet sizes in sync
        const sheetSizeRow = document.getElementById("sheetSizeRow");
        if (sheetSizeRow) {
          sheetSizeRow.replaceChildren();
          sizes.forEach((size) => {
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = "pdp-size-btn" + (size === selectedSize ? " active" : "");
            btn.textContent = size;
            btn.addEventListener("click", () => {
              selectedSize = size;
              renderSizes();
              applyVariant(findVariant(selectedColor, selectedSize));
              if (typeof updateSheetSummary === "function") updateSheetSummary();
            });
            sheetSizeRow.appendChild(btn);
          });
        }
      };

      if (colors.length >= 1 && colorSwatches) {
        colorControl.hidden = false;
        colorSwatches.replaceChildren();
        colors.forEach((c) => {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "pdp-swatch" + (c.name === selectedColor ? " active" : "");
          btn.title = c.name;
          if (c.image) {
            btn.style.backgroundImage = "url(\"" + c.image.replace(/"/g, "%22") + "\")";
          } else {
            btn.textContent = c.name.slice(0, 1).toUpperCase();
          }
          btn.addEventListener("click", () => {
            selectedColor = c.name;
            if (colorLabel) colorLabel.textContent = c.name;
            colorSwatches.querySelectorAll(".pdp-swatch").forEach((el) => el.classList.remove("active"));
            btn.classList.add("active");
            renderSizes();
            applyVariant(findVariant(selectedColor, selectedSize));
          });
          const wrap = document.createElement("div");
          wrap.className = "pdp-swatch-wrap text-center";
          const lab = document.createElement("span");
          lab.className = "pdp-swatch-label";
          lab.textContent = c.name;
          wrap.append(btn, lab);
          colorSwatches.appendChild(wrap);
        });
        if (colorLabel) colorLabel.textContent = selectedColor;
        renderSizes();
        applyVariant(findVariant(selectedColor, selectedSize));
        if (fallbackControl) fallbackControl.hidden = true;
        // Mirror colours into bottom sheet
        const sheetColorRow = document.getElementById("sheetColorRow");
        if (sheetColorRow) {
          sheetColorRow.replaceChildren();
          colors.forEach((c) => {
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = "pdp-swatch" + (c.name === selectedColor ? " active" : "");
            btn.title = c.name;
            if (c.image) btn.style.backgroundImage = "url(\"" + c.image.replace(/"/g, "%22") + "\")";
            else btn.textContent = c.name.slice(0, 1).toUpperCase();
            btn.addEventListener("click", () => {
              selectedColor = c.name;
              if (colorLabel) colorLabel.textContent = c.name;
              document.querySelectorAll("#productColorSwatches .pdp-swatch, #sheetColorRow .pdp-swatch").forEach((el) => el.classList.remove("active"));
              btn.classList.add("active");
              const pageBtn = [...document.querySelectorAll("#productColorSwatches .pdp-swatch")].find((b) => b.title === c.name);
              if (pageBtn) pageBtn.classList.add("active");
              renderSizes();
              applyVariant(findVariant(selectedColor, selectedSize));
              updateSheetSummary();
            });
            const wrap = document.createElement("div");
            wrap.className = "pdp-swatch-wrap text-center";
            const lab = document.createElement("span");
            lab.className = "pdp-swatch-label";
            lab.textContent = c.name;
            wrap.append(btn, lab);
            sheetColorRow.appendChild(wrap);
          });
        }
        function updateSheetSummary() {
          const summary = document.getElementById("sheetSummary");
          if (!summary) return;
          const v = findVariant(selectedColor, selectedSize);
          const unit = Number(v?.priceKobo ?? product.priceKobo) / 100;
          const ship = product.shipping || {};
          const mode = String(ship.mode || "").toLowerCase();
          const feeKobo = Number(ship.feeKobo);
          // Shipping once per order line (not multiplied by qty) unless fee is 0 / free
          let shipFeeNaira = 0;
          let shipLine = "Shipping calculated at checkout";
          if (mode === "free" || (Number.isFinite(feeKobo) && feeKobo === 0 && mode !== "supplier")) {
            shipFeeNaira = 0;
            shipLine = "FREE SHIPPING";
          } else if (Number.isFinite(feeKobo) && feeKobo > 0) {
            shipFeeNaira = feeKobo / 100;
            shipLine = "Shipping: " + ShopiLotsAPI.formatNaira(shipFeeNaira);
          } else if (mode === "supplier") {
            shipLine = "Shipping calculated at checkout";
            shipFeeNaira = 0;
          }
          const merchandise = unit * sheetQty;
          const total = merchandise + shipFeeNaira;
          summary.innerHTML =
            "<div><strong>" + (selectedColor || "Option") + (selectedSize ? " / " + selectedSize : "") + "</strong></div>" +
            "<div>Qty: " + sheetQty + "</div>" +
            "<div>Unit: " + ShopiLotsAPI.formatNaira(unit) + "</div>" +
            "<div>" + shipLine + "</div>" +
            "<div class=\"fw-bold\">Total: " + ShopiLotsAPI.formatNaira(total) + "</div>";
        }
        refreshSheetSummary = updateSheetSummary;
        updateSheetSummary();
        document.getElementById("sheetAddToCart")?.addEventListener("click", () => {
          const v = findVariant(selectedColor, selectedSize);
          if (!v) return;
          applyVariant(v);
          const qtyEl = document.querySelector("#productContent [data-qty-value]");
          if (qtyEl) qtyEl.textContent = String(sheetQty);
          document.getElementById("productAddButton")?.click();
          closeVariantSheet();
        });

      } else if (!colors.length) {
        // Size-only (or other single-attribute) products — still show clickable size boxes
        const sizes = [];
        const seen = new Set();
        (sellable.length ? sellable : allVariants).forEach((v) => {
          const a = attrMap(v);
          const s = String(v.size || a.Size || a.size || v.variantName || v.variantKey || "").trim();
          if (s && !seen.has(s.toLowerCase())) {
            seen.add(s.toLowerCase());
            sizes.push(s);
          }
        });
        if (sizes.length && sizeOptions) {
          if (sizeControl) sizeControl.hidden = false;
          selectedSize = sizes[0];
          const renderSizeOnly = () => {
            sizeOptions.replaceChildren();
            sizes.forEach((size) => {
              const btn = document.createElement("button");
              btn.type = "button";
              btn.className = "pdp-size-btn" + (size === selectedSize ? " active" : "");
              btn.textContent = size;
              btn.addEventListener("click", () => {
                selectedSize = size;
                renderSizeOnly();
                const v = (sellable.length ? sellable : allVariants).find((vv) => {
                  const a = attrMap(vv);
                  const s = String(vv.size || a.Size || a.size || vv.variantName || vv.variantKey || "").trim();
                  return s.toLowerCase() === size.toLowerCase();
                }) || sellable[0] || allVariants[0];
                applyVariant(v);
              });
              sizeOptions.appendChild(btn);
            });
          };
          renderSizeOnly();
          applyVariant(findVariant("", selectedSize) || sellable[0] || allVariants[0]);
          // Mirror into sheet
          const sheetSizeRow = document.getElementById("sheetSizeRow");
          if (sheetSizeRow) {
            sheetSizeRow.replaceChildren();
            sizes.forEach((size) => {
              const btn = document.createElement("button");
              btn.type = "button";
              btn.className = "pdp-size-btn" + (size === selectedSize ? " active" : "");
              btn.textContent = size;
              btn.addEventListener("click", () => {
                selectedSize = size;
                renderSizeOnly();
                sheetSizeRow.querySelectorAll(".pdp-size-btn").forEach((b) => b.classList.remove("active"));
                btn.classList.add("active");
                const v = (sellable.length ? sellable : allVariants).find((vv) => {
                  const a = attrMap(vv);
                  const s = String(vv.size || a.Size || a.size || vv.variantName || vv.variantKey || "").trim();
                  return s.toLowerCase() === size.toLowerCase();
                }) || sellable[0] || allVariants[0];
                applyVariant(v);
              });
              sheetSizeRow.appendChild(btn);
            });
          }
          if (fallbackControl) fallbackControl.hidden = true;
        } else if (sellable.length) {
          applyVariant(sellable[0]);
        }
      } else if (sellable.length > 1 && fallbackSelect) {
        // Fallback dropdown when attributes are not colour/size structured
        fallbackSelect.replaceChildren();
        sellable.forEach((variant, index) => {
          const option = document.createElement("option");
          option.value = String(index);
          const label = variant.variantName || variant.variantKey || variant.variantSku || "Option " + (index + 1);
          option.dataset.label = label;
          option.dataset.naira = String(Number(variant.priceKobo ?? product.priceKobo) / 100);
          option.textContent = label + " · " + ShopiLotsAPI.formatNaira(Number(option.dataset.naira));
          fallbackSelect.appendChild(option);
        });
        refreshVariantOptions = () => {
          Array.from(fallbackSelect.options).forEach((option) => {
            option.textContent = option.dataset.label + " · " + ShopiLotsAPI.formatNaira(Number(option.dataset.naira));
          });
        };
        fallbackSelect.onchange = () => applyVariant(sellable[Number(fallbackSelect.value)]);
        fallbackControl.hidden = false;
        applyVariant(sellable[0]);
      } else if (sellable.length) {
        applyVariant(sellable[0]);
      }

      // If no variant could be selected (for example, every option is sold
      // out), show the known product-level aggregate rather than inventing a
      // per-variant quantity. This aggregate is maintained by the inventory
      // system as the sum of its variant stock.
      if (Array.isArray(product.variants) && product.variants.length > 0 && !activePdpVariant) {
        const hasKnownVariantInventory = product.variants.some((variant) => variant.inventoryKnown === true);
        updatePdpStockIndicator(product.stock, product.inventoryKnown === true || hasKnownVariantInventory);
      }

      // Refresh inventory periodically so admin stock changes appear without
      // a page reload. Only stock fields are merged; pricing/cart/payment data
      // and the selected variant are left untouched.
      let stockRefreshInFlight = false;
      const refreshPdpStock = async () => {
        if (stockRefreshInFlight || document.visibilityState === "hidden") return;
        stockRefreshInFlight = true;
        try {
          const latest = await ShopiLotsAPI.getProduct(productId);
          if (!latest || String(latest._id) !== String(product._id)) return;

          if (latest.stock !== undefined && latest.stock !== null) {
            product.stock = latest.stock;
          }
          if (latest.inventoryKnown !== undefined) {
            product.inventoryKnown = latest.inventoryKnown === true;
          }

          if (Array.isArray(product.variants) && Array.isArray(latest.variants)) {
            product.variants.forEach((currentVariant, index) => {
              const currentId = String(currentVariant.shopilotsVariantId || "");
              const freshVariant = currentId
                ? latest.variants.find((candidate) =>
                    String(candidate.shopilotsVariantId || "") === currentId)
                : latest.variants[index];
              if (freshVariant && freshVariant.stock !== undefined) {
                currentVariant.stock = freshVariant.stock;
              }
              if (freshVariant && freshVariant.inventoryKnown !== undefined) {
                currentVariant.inventoryKnown = freshVariant.inventoryKnown === true;
              }
            });
          }

          if (activePdpVariant) {
            updatePdpStockIndicator(activePdpVariant.stock, activePdpVariant.inventoryKnown === true);
            if (stockHint) {
              const activeStock = Number(activePdpVariant.stock);
              stockHint.textContent = Number.isFinite(activeStock) && activeStock > 0
                ? activeStock + " in stock"
                : "Out of stock";
            }
          } else if (!Array.isArray(product.variants) || product.variants.length === 0) {
            updatePdpStockIndicator(product.stock, product.inventoryKnown === true);
          } else {
            const hasKnownVariantInventory = product.variants.some((variant) => variant.inventoryKnown === true);
            updatePdpStockIndicator(product.stock, product.inventoryKnown === true || hasKnownVariantInventory);
          }
        } catch (error) {
          // Keep the last confirmed inventory display if a background refresh fails.
        } finally {
          stockRefreshInFlight = false;
        }
      };
      const stockRefreshTimer = window.setInterval(refreshPdpStock, 60000);
      window.addEventListener("pagehide", () => window.clearInterval(stockRefreshTimer), { once: true });

      // One page-level refresh hook lets the global currency selector redraw
      // every product-detail monetary component without reloading the product.
      window.__shopilotsRefreshProductCurrency = () => {
        updatePdpPricing(activePdpPriceKobo, activePdpOldPriceKobo);
        renderProductShipping();
        if (typeof refreshSheetSummary === "function") refreshSheetSummary();
        if (typeof refreshVariantOptions === "function") refreshVariantOptions();
      };

      // Description
      const description = document.getElementById("productDescription");
      if (description) {
        description.textContent = product.description || "Product details will appear here.";
      }
      document.getElementById("productDescriptionWrap").hidden = false;

      // Size guide (from product.sizeGuide if present)
      const guide = product.sizeGuide;
      const renderGuideTable = (tableEl) => {
        if (!tableEl || !guide || !Array.isArray(guide.rows) || !guide.rows.length) return false;
        const headers = guide.headers || Object.keys(guide.rows[0] || {});
        tableEl.innerHTML =
          "<thead><tr>" + headers.map((h) => "<th>" + String(h) + "</th>").join("") + "</tr></thead>" +
          "<tbody>" +
          guide.rows.map((row) =>
            "<tr>" + headers.map((h) => "<td>" + String(row[h] ?? "") + "</td>").join("") + "</tr>"
          ).join("") +
          "</tbody>";
        return true;
      };
      const sizeSection = document.getElementById("sizeGuideSection");
      const sizeTable = document.getElementById("sizeGuideTable");
      if (renderGuideTable(sizeTable) && sizeSection) sizeSection.hidden = false;
      const modalTable = document.getElementById("sizeGuideModalTable");
      renderGuideTable(modalTable);
      const sizeGuideModal = document.getElementById("sizeGuideModal");
      document.getElementById("openSizeGuide")?.addEventListener("click", () => {
        if (sizeGuideModal) sizeGuideModal.hidden = false;
      });
      document.getElementById("sizeGuideClose")?.addEventListener("click", () => {
        if (sizeGuideModal) sizeGuideModal.hidden = true;
      });
      sizeGuideModal?.addEventListener("click", (e) => {
        if (e.target === sizeGuideModal) sizeGuideModal.hidden = true;
      });

      // Extra images
      const extraWrap = document.getElementById("productExtraImagesWrap");
      const extraGrid = document.getElementById("productExtraImages");
      if (extraGrid && images.length > 1) {
        extraGrid.replaceChildren();
        images.slice(1).forEach((url) => {
          const img = document.createElement("img");
          img.src = url;
          img.alt = product.title;
          img.loading = "lazy";
          img.addEventListener("click", () => {
            const idx = images.indexOf(url);
            setMainImage(url, idx >= 0 ? idx : 0);
            window.scrollTo({ top: 0, behavior: "smooth" });
          });
          extraGrid.appendChild(img);
        });
        if (extraWrap) extraWrap.hidden = false;
      }

      // Reviews
      loadProductReviews(product._id);

      // Related products (same category)
      loadRelatedProducts(product);
      loadRecentlyViewed(String(product._id));
      initDiscoverMoreOnProductPage(String(product._id));

      // Recently viewed
      loadRecentlyViewed(String(product._id));

      content.hidden = false;
      status.textContent = "";
      status.hidden = true;
      // Enable Add to Cart for products with stocked variants OR simple products with stock
      const productStock = Number(product.stock) || 0;
      if (sellable.length) {
        addButton.disabled = false;
      } else if (!allVariants.length && productStock > 0) {
        addButton.disabled = false;
      } else if (!allVariants.length) {
        // Allow add for simple catalogue items even when stock field is unset
        addButton.disabled = false;
      } else {
        addButton.disabled = true;
      }

      // Wire quantity into the main Add to Cart button
      addButton.addEventListener("click", function onPdpAdd(e) {
        // Let the global data-add-to-cart handler run; inject qty into dataset first
        const qtyEl = document.querySelector("#productContent [data-qty-value]");
        const qty = Math.max(1, parseInt(qtyEl && qtyEl.textContent, 10) || 1);
        addButton.dataset.qty = String(qty);
      }, true);
    } catch (error) {
      status.textContent = error.status === 404
        ? "This product is not available. It may be inactive, out of stock, or no longer imported."
        : error.message || "Could not load this product.";
      status.className = "small text-danger";
      console.error("Could not load product details:", error);
    } finally {
      ShopiLotsAPI.hidePreloader?.();
    }
  }

  // Reviews and star ratings are handled by /reviews.js
  function loadProductReviews() {}
  if (!document.querySelector('script[src="/reviews.js"]')) {
    const reviewScript = document.createElement("script");
    reviewScript.src = "/reviews.js";
    document.head.appendChild(reviewScript);
  }

  
  function initDiscoverMoreOnProductPage(excludeId) {
    const grid = document.querySelector("#discoverMoreWrap [data-catalog-grid]");
    if (!grid || !window.ShopiLotsAPI) return;
    let page = 1;
    let pages = 1;
    let loading = false;
    const seen = new Set([String(excludeId)]);
    const shown = [];
    if (window.SLNav) window.SLNav.keep.discover = () => ({ id: excludeId, page, pages, items: shown });

    async function loadMore() {
      if (loading || page > pages) return;
      loading = true;
      try {
        const result = await ShopiLotsAPI.getProducts({ page, limit: 12 });
        pages = Number(result.pages) || 1;
        const items = (result.items || [])
          .filter((p) => !seen.has(String(p._id)))
          .map((p) => {
            seen.add(String(p._id));
            return {
              id: String(p._id),
              name: p.title,
              price: Math.round(Number(p.priceKobo) / 100),
              image: (p.imageUrls || []).find(isProductImage) || "",
              oldPrice: p.oldPriceKobo ? Math.round(Number(p.oldPriceKobo) / 100) : null,
              badge: p.badge || "",
              salePct: p.salePct || null,
              variants: [],
            };
          });
        if (items.length) {
          shown.push(...items);
          grid.insertAdjacentHTML("beforeend", items.map(productCardHTML).join(""));
        }
        page += 1;
      } catch (e) {
        console.warn("Discover more failed", e);
      } finally {
        loading = false;
      }
    }

    const back = window.SLNav?.saved.discover;
    if (back && back.id === excludeId && back.items.length) {
      loading = true;
      Promise.resolve(ShopiLotsAPI.currencyReady).then(() => {
        page = back.page;
        pages = back.pages;
        shown.push(...back.items);
        back.items.forEach((item) => seen.add(item.id));
        grid.innerHTML = back.items.map(productCardHTML).join("");
        loading = false;
      });
    } else loadMore();
    const sentinel = document.querySelector("#discoverMoreWrap [data-catalog-sentinel]");
    if (sentinel && typeof IntersectionObserver !== "undefined") {
      const obs = new IntersectionObserver((entries) => {
        if (entries.some((e) => e.isIntersecting)) loadMore();
      }, { rootMargin: "200px" });
      obs.observe(sentinel);
    }
  }

  async function loadRelatedProducts(product) {
    const wrap = document.getElementById("relatedProductsWrap");
    const grid = document.getElementById("relatedProductsGrid");
    if (!wrap || !grid) return;
    try {
      const result = await ShopiLotsAPI.getProducts({
        cat: product.category || "",
        limit: 8,
      });
      const items = (result.items || [])
        .filter((p) => String(p._id) !== String(product._id))
        .slice(0, 8)
        .map((p) => ({
          id: String(p._id),
          name: p.title,
          price: Math.round(Number(p.priceKobo) / 100),
          image: (p.imageUrls || []).find(isProductImage) || "",
          oldPrice: p.oldPriceKobo ? Math.round(Number(p.oldPriceKobo) / 100) : null,
          badge: p.badge || "",
          salePct: p.salePct || null,
          variants: [],
        }));
      if (!items.length) return;
      grid.innerHTML = items.map(productCardHTML).join("");
      wrap.hidden = false;
    } catch (_) { /* optional section */ }
  }

  async function loadRecentlyViewed(currentId) {
    const wrap = document.getElementById("recentProductsWrap");
    const grid = document.getElementById("recentProductsGrid");
    if (!wrap || !grid) return;
    let ids = [];
    try {
      ids = JSON.parse(localStorage.getItem("shopilots_recent") || "[]")
        .filter((id) => id && id !== currentId)
        .slice(0, 6);
    } catch (_) { return; }
    if (!ids.length) return;
    const cards = [];
    for (const id of ids) {
      try {
        const p = await ShopiLotsAPI.getProduct(id);
        if (!p || !p._id) continue;
        cards.push({
          id: String(p._id),
          name: p.title,
          price: Math.round(Number(p.priceKobo) / 100),
          image: (p.imageUrls || []).find(isProductImage) || "",
          oldPrice: p.oldPriceKobo ? Math.round(Number(p.oldPriceKobo) / 100) : null,
          badge: p.badge || "",
          salePct: p.salePct || null,
          variants: [],
        });
      } catch (_) { /* skip missing */ }
    }
    if (!cards.length) return;
    grid.innerHTML = cards.map(productCardHTML).join("");
    wrap.hidden = false;
  }

  function productCardHTML(p) {
    const price = Number(p.price) || 0;
    const old = p.oldPrice ? Number(p.oldPrice) : null;
    const img = p.image || "";
    let badge = "";
    let pct = p.salePct;
    if (pct == null && p.oldPrice && p.price && Number(p.oldPrice) > Number(p.price)) {
      pct = Math.round(((Number(p.oldPrice) - Number(p.price)) / Number(p.oldPrice)) * 100);
    }
    if (pct == null && p.oldPriceKobo && p.priceKobo && Number(p.oldPriceKobo) > Number(p.priceKobo)) {
      pct = Math.round(((Number(p.oldPriceKobo) - Number(p.priceKobo)) / Number(p.oldPriceKobo)) * 100);
    }
    if (pct && Number(pct) > 0) {
      badge = '<span class="badge-sale badge-sale-tl">-' + Math.round(Number(pct)) + "% OFF</span>";
    } else if (p.badge === "new") {
      badge = '<span class="badge-new">NEW</span>';
    } else if (old && old > price) {
      const pct = Math.round(((old - price) / old) * 100);
      if (pct > 0) badge = '<span class="badge-sale">-' + pct + "%</span>";
    }
    const oldHtml = old
      ? '<span class="product-old-price">' + ShopiLotsAPI.formatNaira(old) + "</span>"
      : "";
    const escapeHTML = (value) => String(value ?? "").replace(/[&<>"']/g, (character) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    })[character]);
    const variants = Array.isArray(p.variants) ? p.variants : [];
    const quickVariant = variants.length === 1 ? variants[0] : null;
    // Always show Add to cart. Multi-variant products open the product page only via image/title.
    // If multiple variants, still offer Add to cart using first available variant when possible;
    // otherwise add with product id and let cart/sheet resolve selection on product page.
    const pick = quickVariant || (variants.length ? variants[0] : null);
    const action = '<button class="btn btn-primary btn-sm" data-add-to-cart data-id="' + escapeHTML(p.id) +
        '" data-name="' + escapeHTML(p.name || "") +
        '" data-price="' + (pick ? pick.price : price) +
        '" data-image="' + escapeHTML((pick && pick.image) || img) +
        '" data-supplier-sku="' + escapeHTML((pick && pick.supplierSku) || p.supplierSku || "") +
        '" data-supplier-variant-id="' + escapeHTML((pick && pick.supplierVariantId) || p.variantId || "") +
        '" data-shopilots-variant-id="' + escapeHTML((pick && pick.shopilotsVariantId) || "") +
        '" data-variant-name="' + escapeHTML((pick && pick.variantName) || "") +
        '" data-needs-options="' + (variants.length > 1 ? "1" : "0") +
        '">Add to cart</button>';
    return (
      '<article class="card product-card" data-id="' + escapeHTML(p.id) + '" data-price="' + price + '">' +
      '<div class="card-img-wrap">' +
      '<img class="product-img" src="' + escapeHTML(img) + '" alt="' + escapeHTML(p.name || "") + '" loading="lazy" onerror="this.removeAttribute(\'src\')" />' +
      '<button class="wishlist-btn" data-wishlist data-id="' + escapeHTML(p.id) + '" aria-label="Add to wishlist"><i class="bi bi-heart"></i></button>' +
      badge +
      (function(){
        const colourMap = p.colourImages || p.colorImages || {};
        const colourNames = [];
        const seenC = new Set();
        variants.forEach(function(v){
          const n = String(v.color || (v.attributes && (v.attributes.Colour || v.attributes.Color)) || "").trim();
          if (n && !seenC.has(n.toLowerCase())) { seenC.add(n.toLowerCase()); colourNames.push(n); }
        });
        Object.keys(colourMap || {}).forEach(function(n){
          if (n && !seenC.has(n.toLowerCase())) { seenC.add(n.toLowerCase()); colourNames.push(n); }
        });
        if (colourNames.length < 2) return "";
        const nameToCss = { black:"#111", white:"#f8fafc", pink:"#e6007e", red:"#dc2626", blue:"#2563eb", green:"#16a34a", yellow:"#eab308", beige:"#d6c6a8", brown:"#92400e", grey:"#94a3b8", gray:"#94a3b8", purple:"#7c3aed", orange:"#ea580c", navy:"#1e3a8a" };
        const show = colourNames.slice(0, 5);
        const extra = colourNames.length - show.length;
        return '<div class="card-colour-swatches">' + show.map(function(n){
          const mapped = colourMap[n] || colourMap[n.toLowerCase()];
          const url = Array.isArray(mapped) ? mapped[0] : mapped;
          const css = nameToCss[n.toLowerCase()] || "#cbd5e1";
          const style = url ? ("background-image:url('" + String(url).replace(/'/g,"%27") + "');background-size:cover") : ("background:" + css);
          return '<button type="button" class="card-swatch" title="' + escapeHTML(n) + '" data-colour="' + escapeHTML(n) + '" data-img="' + escapeHTML(url||"") + '" style="' + style + '"></button>';
        }).join("") + (extra > 0 ? '<span class="card-swatch-more">+' + extra + "</span>" : "") + "</div>";
      })() +
      "</div>" +
      '<div class="card-body">' +
      '<div class="product-meta-row">' +
      '<h3 class="product-title"><a class="text-decoration-none text-reset" href="' +
      escapeHTML(getProductPath(p.id)) + '">' + escapeHTML(p.name || "Product") + "</a></h3>" +
      '<div class="product-price-wrap">' +
      '<span class="product-price">' + ShopiLotsAPI.formatNaira(price) + "</span>" +
      oldHtml +
      "</div></div>" +
      action +
      "</div></article>"
    );
  }


  // ---------- Homepage product spotlight carousel ----------
  function shuffleArray(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  async function initProductSpotlight() {
    const root = document.getElementById("productSpotlight");
    const track = document.getElementById("spotlightTrack");
    const dotsWrap = document.getElementById("spotlightDots");
    const pillFill = document.getElementById("spotlightPillFill");
    const viewport = document.getElementById("spotlightViewport");
    if (!root || !track || !window.ShopiLotsAPI) return;

    const INTERVAL_MS = 4500;
    let slides = [];
    let index = 0;
    let timer = null;
    let raf = null;
    let startedAt = 0;
    let paused = false;
    let reduceMotion = false;
    try {
      reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    } catch (_) {}

    function productHref(id) {
      if (typeof getProductPath === "function") return getProductPath(id);
      return "pages/product.html?id=" + encodeURIComponent(id);
    }

    function go(i, animate) {
      if (!slides.length) return;
      index = ((i % slides.length) + slides.length) % slides.length;
      track.style.transition = animate === false ? "none" : "";
      track.style.transform = "translate3d(" + (-index * 100) + "%, 0, 0)";
      if (dotsWrap) {
        dotsWrap.querySelectorAll("button").forEach((b, di) => {
          b.classList.toggle("active", di === index);
          b.setAttribute("aria-selected", di === index ? "true" : "false");
        });
      }
      restartPill();
    }

    function restartPill() {
      if (raf) cancelAnimationFrame(raf);
      startedAt = performance.now();
      if (pillFill) {
        pillFill.style.width = "0%";
        if (reduceMotion) {
          pillFill.style.width = "100%";
          return;
        }
      }
      function tick(now) {
        if (paused) {
          raf = requestAnimationFrame(tick);
          return;
        }
        const elapsed = now - startedAt;
        const p = Math.min(1, elapsed / INTERVAL_MS);
        if (pillFill) pillFill.style.width = (p * 100) + "%";
        if (p < 1) {
          raf = requestAnimationFrame(tick);
        } else {
          go(index + 1, true);
        }
      }
      raf = requestAnimationFrame(tick);
    }

    function pause() {
      paused = true;
    }
    function resume() {
      if (!paused) return;
      // Reset timer so remaining wait is full interval after resume
      paused = false;
      startedAt = performance.now();
      if (pillFill) pillFill.style.width = "0%";
    }

    try {
      // Wait for active display currency so initial prices match product cards
      await Promise.resolve(ShopiLotsAPI.currencyReady).catch(() => {});

      const result = await ShopiLotsAPI.getProducts({ page: 1, limit: 24 });
      let products = result.products || result.items || result || [];
      if (!Array.isArray(products)) products = [];

      // Keep products with a usable image
      products = products.filter((p) => {
        const img =
          p.image ||
          p.imageUrl ||
          (p.imageUrls && p.imageUrls[0]) ||
          (p.images && p.images[0]) ||
          "";
        return p && (p._id || p.id) && img;
      });

      // Fresh shuffle every page visit / return
      products = window.SLNav?.saved.spotlight || shuffleArray(products).slice(0, 10);
      if (window.SLNav) window.SLNav.keep.spotlight = () => products;
      if (!products.length) {
        root.hidden = true;
        return;
      }

      track.innerHTML = products
        .map((p) => {
          const id = p._id || p.id;
          const name = p.title || p.name || "Product";
          const img =
            p.image ||
            p.imageUrl ||
            (p.imageUrls && p.imageUrls[0]) ||
            (p.images && p.images[0]) ||
            "";
          const priceKobo =
            p.priceKobo != null
              ? Number(p.priceKobo)
              : p.price != null
                ? Math.round(Number(p.price) * (Number(p.price) < 5000 ? 100 : 1))
                : 0;
          // Base amount in NGN (naira units) — same unit product cards pass to formatNaira
          const priceNaira = priceKobo / 100;
          const href = productHref(id);
          const priceLabel =
            window.ShopiLotsAPI && typeof ShopiLotsAPI.formatNaira === "function"
              ? ShopiLotsAPI.formatNaira(priceNaira)
              : "₦" + priceNaira.toLocaleString();
          return (
            '<a class="product-spotlight-slide" href="' +
            href.replace(/"/g, "&quot;") +
            '" data-product-id="' +
            String(id).replace(/"/g, "") +
            '">' +
            '<img src="' +
            String(img).replace(/"/g, "&quot;") +
            '" alt="' +
            String(name).replace(/[<>"]/g, "") +
            '" loading="lazy" />' +
            '<div class="product-spotlight-caption">' +
            '<p class="name">' +
            String(name).replace(/[<>]/g, "") +
            "</p>" +
            // data-currency-amount enables live updates via existing notifyCurrencyChanged
            '<span class="price" data-currency-amount="' +
            String(priceNaira) +
            '">' +
            priceLabel +
            "</span></div></a>"
          );
        })
        .join("");

      slides = Array.from(track.children);
      if (dotsWrap) {
        dotsWrap.innerHTML = slides
          .map(
            (_, i) =>
              '<button type="button" role="tab" aria-label="Slide ' +
              (i + 1) +
              '"' +
              (i === 0 ? ' class="active" aria-selected="true"' : ' aria-selected="false"') +
              "></button>"
          )
          .join("");
        dotsWrap.querySelectorAll("button").forEach((btn, i) => {
          btn.addEventListener("click", () => go(i, true));
        });
      }

      // Touch swipe
      let tx = 0, ty = 0, axis = null;
      viewport.addEventListener(
        "touchstart",
        (e) => {
          if (!e.changedTouches[0]) return;
          tx = e.changedTouches[0].clientX;
          ty = e.changedTouches[0].clientY;
          axis = null;
          pause();
        },
        { passive: true }
      );
      viewport.addEventListener(
        "touchmove",
        (e) => {
          if (!e.changedTouches[0]) return;
          const dx = e.changedTouches[0].clientX - tx;
          const dy = e.changedTouches[0].clientY - ty;
          if (axis == null && (Math.abs(dx) > 8 || Math.abs(dy) > 8)) {
            axis = Math.abs(dx) > Math.abs(dy) ? "x" : "y";
          }
        },
        { passive: true }
      );
      viewport.addEventListener(
        "touchend",
        (e) => {
          const dx = e.changedTouches[0] ? e.changedTouches[0].clientX - tx : 0;
          if (axis === "x" && Math.abs(dx) > 40) {
            go(index + (dx < 0 ? 1 : -1), true);
          } else {
            resume();
            restartPill();
          }
          if (axis === "x") {
            // already advanced — restartPill called in go()
          }
          axis = null;
        },
        { passive: true }
      );

      viewport.addEventListener("mouseenter", pause);
      viewport.addEventListener("mouseleave", () => {
        resume();
        restartPill();
      });

      // Pause when tab hidden; reshuffle when user returns
      if (!window.__shopilotsSpotlightVisBound) {
        window.__shopilotsSpotlightVisBound = true;
        document.addEventListener("visibilitychange", () => {
          if (document.hidden) {
            window.__shopilotsSpotlightPaused = true;
          } else {
            window.__shopilotsSpotlightPaused = false;
          }
        });
      }
      // Expose cleanup for re-init
      window.__shopilotsSpotlightCleanup = function () {
        if (raf) cancelAnimationFrame(raf);
        raf = null;
        paused = true;
      };
      // Honour global pause from a previous instance
      if (window.__shopilotsSpotlightPaused) pause();

      go(0, false);
    } catch (err) {
      console.warn("product spotlight:", err);
      root.hidden = true;
    }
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
          <div class="search-item-meta">${ShopiLotsAPI.formatNaira(p.price)}</div>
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
      if (input.dataset.searchBound === "1") return;
      input.dataset.searchBound = "1";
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

      // Magnifying-glass icon submits search (works on every page)
      const bar = input.closest(".search-bar");
      if (bar) {
        const icon = bar.querySelector(".search-icon, [data-search-submit], button.search-submit");
        if (icon && icon.dataset.searchClickBound !== "1") {
          icon.dataset.searchClickBound = "1";
          icon.style.cursor = "pointer";
          icon.setAttribute("role", "button");
          icon.setAttribute("aria-label", "Search");
          icon.addEventListener("click", function (e) {
            e.preventDefault();
            e.stopPropagation();
            const q = input.value.trim();
            if (q) {
              window.location.href = getShopPath() + "?q=" + encodeURIComponent(q);
            } else {
              input.focus();
            }
          });
        }
      }
    });

    if (!document.documentElement.dataset.searchOutsideBound) {
      document.documentElement.dataset.searchOutsideBound = "1";
      document.addEventListener("click", function (e) {
        if (!e.target.closest(".search-bar") && !e.target.closest(".search-dropdown")) {
          closeSearchDropdowns();
        }
      });
    }
  }

  // Re-bind search after dynamic header injection / SPA-like navigations
  function ensureGlobalSearch() {
    initSearch();
  }
  window.ShopiLots = window.ShopiLots || {};
  window.ShopiLots.ensureGlobalSearch = ensureGlobalSearch;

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
      '<button type="button" class="theme-switcher-btn" title="Settings" aria-label="Settings">' +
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
      "</div>" +
      '<div class="theme-menu-title mt-2">Currency</div>' +
      '<div class="px-1 pb-1">' +
      (window.ShopiLotsAPI && ShopiLotsAPI.DISPLAY_CURRENCIES
        ? '<select data-currency-select class="form-select form-select-sm currency-select" aria-label="Currency">' +
          ShopiLotsAPI.DISPLAY_CURRENCIES.map(function (c) {
            return '<option value="' + c + '">' + c + "</option>";
          }).join("") +
          "</select>"
        : "") +
      '<p class="small text-muted mb-0 mt-1">Display only. Checkout still charges in NGN via Paystack.</p>' +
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

    if (window.ShopiLotsAPI && typeof ShopiLotsAPI.injectCurrencyControls === "function") {
      ShopiLotsAPI.injectCurrencyControls();
    }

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

  function initInfiniteScroll() {
    const grid = getCatalogGrid();
    if (!grid || typeof IntersectionObserver === "undefined") return;
    let sentinel = document.getElementById("catalogScrollSentinel");
    if (!sentinel) {
      sentinel = document.createElement("div");
      sentinel.id = "catalogScrollSentinel";
      sentinel.setAttribute("aria-hidden", "true");
      sentinel.style.height = "1px";
      grid.parentElement?.appendChild(sentinel);
    }
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      if (catalogLoading || catalogPage >= catalogPages) return;
      loadServerCatalog(false);
    }, { rootMargin: "240px 0px" });
    observer.observe(sentinel);
  }

  // ---------- Camera / visual product search ----------
  function initCameraSearch() {
    document.querySelectorAll(".search-bar").forEach((bar) => {
      if (bar.querySelector(".search-camera-btn")) return;
      // Never on destination/location search fields
      if (bar.closest("#destPanel") || bar.id === "destSearch") return;
      const input = bar.querySelector("input[type='search'], input[type='text']");
      if (!input) return;
      bar.classList.add("has-camera");
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "search-camera-btn";
      btn.title = "Search by image";
      btn.setAttribute("aria-label", "Search by image");
      btn.innerHTML = '<i class="bi bi-camera" aria-hidden="true"></i>';
      bar.appendChild(btn);
      btn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        openVisualSearch();
      });
    });
  }

  let visualStream = null;

  function stopVisualCamera() {
    if (visualStream) {
      visualStream.getTracks().forEach((tr) => tr.stop());
      visualStream = null;
    }
    const video = document.getElementById("visualSearchVideo");
    if (video) video.srcObject = null;
  }

  function openVisualSearch() {
    let modal = document.getElementById("visualSearchModal");
    if (!modal) {
      modal = document.createElement("div");
      modal.id = "visualSearchModal";
      modal.className = "visual-search-modal";
      modal.setAttribute("role", "dialog");
      modal.setAttribute("aria-modal", "true");
      modal.setAttribute("aria-label", "Visual product search");
      modal.innerHTML =
        '<div class="visual-search-shell">' +
        '  <div class="visual-search-top">' +
        '    <button type="button" class="visual-search-close" id="visualSearchClose" aria-label="Close">&times;</button>' +
        '    <span class="visual-search-title">Visual search</span>' +
        '    <span class="visual-search-spacer"></span>' +
        "  </div>" +
        '  <div class="visual-search-stage" id="visualSearchStage">' +
        '    <video id="visualSearchVideo" playsinline autoplay muted></video>' +
        '    <canvas id="visualSearchCanvas" hidden></canvas>' +
        '    <img id="visualSearchStill" class="visual-search-still" hidden alt="Captured" />' +
        '    <div class="visual-scan-frame" id="visualScanFrame">' +
        '      <div class="visual-scan-line" id="visualScanLine" hidden></div>' +
        "    </div>" +
        '    <p class="visual-search-hint" id="visualSearchHint">Position the item inside the frame to search</p>' +
        "  </div>" +
        '  <div class="visual-search-controls" id="visualSearchControls">' +
        '    <label class="visual-gallery-btn" title="Upload from gallery">' +
        '      <i class="bi bi-image"></i>' +
        '      <input type="file" id="visualSearchFile" accept="image/*" hidden />' +
        "    </label>" +
        '    <button type="button" class="visual-capture-btn" id="visualCaptureBtn" aria-label="Capture photo"></button>' +
        '    <button type="button" class="visual-retake-btn" id="visualRetakeBtn" hidden>Retake</button>' +
        "  </div>" +
        '  <div class="visual-search-status" id="visualSearchStatus" role="status"></div>' +
        '  <div class="visual-search-results product-grid" id="visualSearchResults"></div>' +
        "</div>";
      document.body.appendChild(modal);

      modal.querySelector("#visualSearchClose").addEventListener("click", closeVisualSearch);
      modal.addEventListener("click", (e) => {
        if (e.target === modal) closeVisualSearch();
      });

      modal.querySelector("#visualCaptureBtn").addEventListener("click", captureFromCamera);
      modal.querySelector("#visualRetakeBtn").addEventListener("click", () => {
        resetVisualStage();
        startCameraPreview();
      });
      modal.querySelector("#visualSearchFile").addEventListener("change", async (e) => {
        const file = e.target.files && e.target.files[0];
        if (!file) return;
        stopVisualCamera();
        const still = document.getElementById("visualSearchStill");
        const video = document.getElementById("visualSearchVideo");
        if (video) video.hidden = true;
        still.src = URL.createObjectURL(file);
        still.hidden = false;
        document.getElementById("visualCaptureBtn").hidden = true;
        document.getElementById("visualRetakeBtn").hidden = false;
        document.getElementById("visualSearchHint").textContent = "Image selected — searching…";
        await runVisualSearch(file);
      });
    }

    modal.hidden = false;
    document.body.classList.add("visual-search-open");
    document.getElementById("visualSearchResults").innerHTML = "";
    document.getElementById("visualSearchStatus").textContent = "";
    resetVisualStage();
    startCameraPreview();
  }

  function closeVisualSearch() {
    stopVisualCamera();
    const modal = document.getElementById("visualSearchModal");
    if (modal) modal.hidden = true;
    document.body.classList.remove("visual-search-open");
    setScanAnimating(false);
  }

  function resetVisualStage() {
    const still = document.getElementById("visualSearchStill");
    const video = document.getElementById("visualSearchVideo");
    if (still) {
      still.hidden = true;
      still.removeAttribute("src");
    }
    if (video) video.hidden = false;
    const cap = document.getElementById("visualCaptureBtn");
    const ret = document.getElementById("visualRetakeBtn");
    if (cap) cap.hidden = false;
    if (ret) ret.hidden = true;
    const hint = document.getElementById("visualSearchHint");
    if (hint) hint.textContent = "Position the item inside the frame to search";
    setScanAnimating(false);
  }

  async function startCameraPreview() {
    const status = document.getElementById("visualSearchStatus");
    const video = document.getElementById("visualSearchVideo");
    stopVisualCamera();
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      if (status) {
        status.textContent =
          "Live camera is not available in this browser. Use the gallery button to upload a photo.";
      }
      return;
    }
    try {
      visualStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      if (video) {
        video.srcObject = visualStream;
        video.hidden = false;
        await video.play().catch(() => {});
      }
      if (status) status.textContent = "";
    } catch (err) {
      if (status) {
        status.textContent =
          "Camera access denied or unavailable. Use the gallery button to upload a photo instead.";
      }
    }
  }

  function setScanAnimating(on) {
    const line = document.getElementById("visualScanLine");
    const frame = document.getElementById("visualScanFrame");
    if (line) line.hidden = !on;
    if (frame) frame.classList.toggle("is-scanning", !!on);
  }

  async function captureFromCamera() {
    const video = document.getElementById("visualSearchVideo");
    const canvas = document.getElementById("visualSearchCanvas");
    const still = document.getElementById("visualSearchStill");
    if (!video || !canvas || video.hidden || !visualStream) {
      document.getElementById("visualSearchStatus").textContent =
        "Camera not ready. Try uploading a photo instead.";
      return;
    }
    const w = video.videoWidth || 640;
    const h = video.videoHeight || 480;
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(video, 0, 0, w, h);

    // Prefer center crop (scan frame region) for object focus
    const cropSize = Math.min(w, h) * 0.72;
    const sx = (w - cropSize) / 2;
    const sy = (h - cropSize) / 2;
    const crop = document.createElement("canvas");
    crop.width = 512;
    crop.height = 512;
    crop.getContext("2d").drawImage(canvas, sx, sy, cropSize, cropSize, 0, 0, 512, 512);

    stopVisualCamera();
    video.hidden = true;
    still.src = crop.toDataURL("image/jpeg", 0.88);
    still.hidden = false;
    document.getElementById("visualCaptureBtn").hidden = true;
    document.getElementById("visualRetakeBtn").hidden = false;
    document.getElementById("visualSearchHint").textContent = "Scanning…";

    const blob = await new Promise((resolve) => crop.toBlob(resolve, "image/jpeg", 0.88));
    await runVisualSearch(blob || canvasToBlobFallback(crop));
  }

  function canvasToBlobFallback(canvas) {
    const data = canvas.toDataURL("image/jpeg", 0.88);
    const bin = atob(data.split(",")[1] || "");
    const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    return new Blob([arr], { type: "image/jpeg" });
  }

  function averageColorFromSource(source) {
    return new Promise((resolve) => {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => {
        try {
          const canvas = document.createElement("canvas");
          const size = 48;
          canvas.width = size;
          canvas.height = size;
          const ctx = canvas.getContext("2d", { willReadFrequently: true });
          ctx.drawImage(img, 0, 0, size, size);
          const data = ctx.getImageData(0, 0, size, size).data;
          let r = 0, g = 0, b = 0, n = 0;
          // Also compute simple edge/variance proxy for shape-ish discrimination
          let varAcc = 0;
          let prev = null;
          for (let i = 0; i < data.length; i += 4) {
            if (data[i + 3] < 20) continue;
            const pr = data[i], pg = data[i + 1], pb = data[i + 2];
            r += pr; g += pg; b += pb; n++;
            const lum = 0.299 * pr + 0.587 * pg + 0.114 * pb;
            if (prev != null) varAcc += Math.abs(lum - prev);
            prev = lum;
          }
          if (!n) return resolve(null);
          resolve({ r: r / n, g: g / n, b: b / n, texture: varAcc / n });
        } catch (_) {
          resolve(null);
        }
      };
      img.onerror = () => resolve(null);
      if (typeof source === "string") img.src = source;
      else img.src = URL.createObjectURL(source);
    });
  }

  function colorDistance(a, b) {
    if (!a || !b) return 1e9;
    const dr = a.r - b.r, dg = a.g - b.g, db = a.b - b.b;
    const dt = (a.texture || 0) - (b.texture || 0);
    return Math.sqrt(dr * dr + dg * dg + db * db) + Math.abs(dt) * 0.15;
  }

  async function runVisualSearch(fileOrBlob) {
    const status = document.getElementById("visualSearchStatus");
    const results = document.getElementById("visualSearchResults");
    results.innerHTML = "";
    status.textContent = "Analysing image…";
    setScanAnimating(true);
    const base = (window.ShopiLotsAPI && ShopiLotsAPI.API_BASE) || (window.ShopiLotsAPI && ShopiLotsAPI.base) || "";

    try {
      // Try external vision service first
      let external = null;
      try {
        const form = new FormData();
        form.append("image", fileOrBlob, "capture.jpg");
        const res = await fetch(base + "/api/products/visual-search", {
          method: "POST",
          body: form,
          credentials: "include",
        });
        if (res.ok) {
          const data = await res.json();
          external = data.products || data.items || [];
        }
      } catch (_) {}

      if (external && external.length) {
        setScanAnimating(false);
        renderVisualResults(external);
        status.textContent = "Found " + external.length + " similar products";
        return;
      }

      // Local visual ranking against catalogue
      status.textContent = "Matching against ShopiLots catalogue…";
      const queryFeat = await averageColorFromSource(fileOrBlob);
      const localRes = await fetch(base + "/api/products/visual-search/local", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ limit: 120 }),
      });
      if (!localRes.ok) {
        const err = await localRes.json().catch(() => ({}));
        throw new Error(err.error || "Visual search unavailable");
      }
      const localData = await localRes.json();
      const candidates = localData.products || [];
      if (!queryFeat) {
        setScanAnimating(false);
        renderVisualResults(candidates.slice(0, 12));
        status.textContent = "Showing recent products (could not read image features).";
        return;
      }
      const scored = [];
      for (const prod of candidates) {
        const url = (prod.imageUrls && prod.imageUrls[0]) || prod.image || "";
        if (!url) continue;
        const feat = await averageColorFromSource(url);
        scored.push({ prod, dist: colorDistance(queryFeat, feat) });
      }
      scored.sort((a, b) => a.dist - b.dist);
      const tight = scored.filter((s) => s.dist < 95).slice(0, 16).map((s) => s.prod);
      const near = scored.filter((s) => s.dist < 140).slice(0, 12).map((s) => s.prod);
      const top = tight.length ? tight : (near.length ? near : scored.slice(0, 8).map((s) => s.prod));
      setScanAnimating(false);
      renderVisualResults(top);
      status.textContent = top.length
        ? "Found " + top.length + " visually similar products"
        : "No similar products found. Try another photo.";
    } catch (err) {
      setScanAnimating(false);
      status.textContent = err.message || "Visual search failed.";
    }
  }

  function mapApiProductToCard(p) {
    const id = String(p._id || p.id || "");
    const priceKobo = p.priceKobo != null ? Number(p.priceKobo) : Math.round(Number(p.price || 0) * 100);
    const oldKobo = p.oldPriceKobo != null ? Number(p.oldPriceKobo) : null;
    const img = (Array.isArray(p.imageUrls) ? p.imageUrls.find(isProductImage) : null) || p.image || "";
    const variants = (Array.isArray(p.variants) ? p.variants : [])
      .filter((variant) => variant.isAvailable !== false)
      .map((variant) => ({
        shopilotsVariantId: variant.shopilotsVariantId || "",
        supplierVariantId: variant.supplierVariantId || variant.vid || "",
        supplierSku: variant.variantSku || "",
        variantName: variant.variantName || variant.variantKey || "",
        color: variant.color || (variant.attributes && (variant.attributes.Colour || variant.attributes.Color)) || "",
        attributes: variant.attributes || {},
        price: Math.round(Number(variant.priceKobo ?? priceKobo) / 100),
        image: isProductImage(variant.imageUrl) ? variant.imageUrl : "",
        stock: Number(variant.stock) || 0,
      }));
    let salePct = p.salePct || null;
    if (salePct == null && oldKobo && oldKobo > priceKobo) {
      salePct = Math.round(((oldKobo - priceKobo) / oldKobo) * 100);
    }
    return {
      id,
      name: p.title || p.name || "Product",
      price: Math.round(priceKobo / 100),
      oldPrice: oldKobo && oldKobo > priceKobo ? Math.round(oldKobo / 100) : null,
      image: img,
      variants,
      badge: p.badge || "",
      salePct: salePct,
      category: p.category || "",
      colourImages: p.colourImages || p.colorImages || {},
    };
  }

  function renderVisualResults(products) {
    const grid = document.getElementById("visualSearchResults");
    if (!grid) return;
    grid.innerHTML = "";
    if (!products.length) {
      grid.innerHTML = '<p class="small text-muted">No matches. Try a clearer photo of the product.</p>';
      return;
    }
    // Reuse the same full storefront product-card markup
    const cards = products.map(mapApiProductToCard);
    grid.innerHTML = cards.map(productCardHTML).join("");
    // Refresh wishlist hearts for newly rendered cards
    const wl = getWishlist();
    grid.querySelectorAll("[data-wishlist]").forEach((btn) => {
      if (wl.includes(btn.dataset.id)) btn.classList.add("active");
    });
  }



  // ---------- Homepage campaign banner (published campaigns → slideshow + hotspots) ----------
  async function initCampaignBanner() {
    const root = document.getElementById("campaignBannerRoot");
    const defaultHero = document.getElementById("defaultHeroContent");
    const heroSection = document.getElementById("homepageHero");
    if (!root || !window.ShopiLotsAPI) return;

    const base = ShopiLotsAPI.base || ShopiLotsAPI.API_BASE || "";
    let slides = [];
    try {
      // Prefer published campaign slides
      const res = await fetch(base + "/api/campaigns/public", { credentials: "include" });
      if (res.ok) {
        const data = await res.json();
        const campaigns = data.campaigns || [];
        campaigns.forEach((camp) => {
          const campSlides = Array.isArray(camp.slides) ? camp.slides.slice() : [];
          campSlides.sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0));
          campSlides.forEach((s) => {
            if (s && s.imageUrl) {
              slides.push({
                imageUrl: s.imageUrl,
                headline: s.headline || camp.name || "",
                subtitle: s.subtitle || camp.hashtag || "",
                ctaUrl: s.ctaUrl || (camp.slug ? ("/pages/shop.html?campaign=" + encodeURIComponent(camp.slug)) : "/pages/shop.html"),
                ctaText: s.ctaText || "Shop now",
                hotspots: Array.isArray(s.hotspots) ? s.hotspots : [],
                campaignId: camp._id,
                slug: camp.slug,
              });
            }
          });
        });
      }
    } catch (_) { /* ignore */ }

    // Fallback: SiteContent homepage hero image as single slide
    if (!slides.length) {
      try {
        const res2 = await fetch(base + "/api/campaigns/public-site/homepage", { credentials: "include" });
        if (res2.ok) {
          const data2 = await res2.json();
          const hero = (data2.content && data2.content.hero) || {};
          if (hero.imageUrl) {
            slides.push({
              imageUrl: hero.imageUrl,
              headline: hero.showHeadline === false ? "" : (hero.headline || ""),
              subtitle: hero.showSubtitle === false ? "" : (hero.subtitle || ""),
              ctaUrl: hero.ctaUrl || "/pages/shop.html",
              ctaText: hero.ctaText || "Shop Now",
              hotspots: [],
            });
          }
          // Apply text-only overrides to default hero when no image campaigns
          if (!hero.imageUrl && defaultHero) {
            const h1 = document.getElementById("heroHeadline");
            const sub = document.getElementById("heroSubtitle");
            const cta = document.getElementById("heroCta");
            if (h1 && hero.headline) h1.textContent = hero.headline;
            if (sub && hero.subtitle) sub.textContent = hero.subtitle;
            if (cta && hero.ctaText) cta.textContent = hero.ctaText;
            if (cta && hero.ctaUrl) cta.setAttribute("href", hero.ctaUrl);
            if (hero.showHeadline === false && h1) h1.hidden = true;
            if (hero.showSubtitle === false && sub) sub.hidden = true;
            if (hero.showCta === false && cta) cta.hidden = true;
          }
        }
      } catch (_) { /* ignore */ }
    }

    if (!slides.length) {
      // Keep static default hero
      root.hidden = true;
      if (defaultHero) defaultHero.hidden = false;
      return;
    }

    // Build slider
    root.hidden = false;
    if (defaultHero) defaultHero.hidden = true;
    if (heroSection) heroSection.classList.add("has-campaign-banner");
    document.body.classList.add("has-hero-campaign");

    const track = document.createElement("div");
    track.className = "campaign-banner-track";
    const productCache = {};

    slides.forEach((slide, idx) => {
      const slideEl = document.createElement("div");
      slideEl.className = "campaign-banner-slide";
      slideEl.dataset.index = String(idx);
      const img = document.createElement("img");
      img.className = "campaign-slide-img";
      img.src = slide.imageUrl;
      img.alt = slide.headline || "Campaign";
      img.loading = idx === 0 ? "eager" : "lazy";
      slideEl.appendChild(img);
      if (slide.headline || slide.subtitle) {
        const cap = document.createElement("div");
        cap.className = "campaign-slide-caption";
        if (slide.headline) {
          const h = document.createElement("h2");
          h.textContent = slide.headline;
          cap.appendChild(h);
        }
        if (slide.subtitle) {
          const p = document.createElement("p");
          p.textContent = slide.subtitle;
          cap.appendChild(p);
        }
        slideEl.appendChild(cap);
      }
      // Hotspots
      (slide.hotspots || []).forEach((hs) => {
        if (!hs || hs.productId == null) return;
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "campaign-hotspot";
        btn.style.left = (Number(hs.xPct) || 50) + "%";
        btn.style.top = (Number(hs.yPct) || 50) + "%";
        btn.setAttribute("aria-label", "View product");
        btn.dataset.productId = String(hs.productId);
        btn.addEventListener("click", async (e) => {
          e.preventDefault();
          e.stopPropagation();
          // close other pops
          root.querySelectorAll(".campaign-hotspot-pop.is-open").forEach((el) => el.classList.remove("is-open"));
          let pop = btn._pop;
          if (!pop) {
            pop = document.createElement("div");
            pop.className = "campaign-hotspot-pop";
            pop.innerHTML = "<div class='small text-muted'>Loading…</div>";
            slideEl.appendChild(pop);
            btn._pop = pop;
            const pid = String(hs.productId);
            try {
              let prod = productCache[pid];
              if (!prod) {
                prod = await ShopiLotsAPI.getProduct(pid);
                productCache[pid] = prod;
              }
              const pimg = (prod.imageUrls && prod.imageUrls[0]) || "";
              const price = ShopiLotsAPI.formatNaira(Number(prod.priceKobo || 0) / 100);
              const href = typeof getProductPath === "function" ? getProductPath(prod._id) : ("/pages/product.html?id=" + prod._id);
              pop.innerHTML =
                (pimg ? '<img src="' + String(pimg).replace(/"/g, "&quot;") + '" alt="" />' : "") +
                '<div class="pop-title"></div><div class="pop-price"></div><a href="#" class="pop-link">View product</a>';
              pop.querySelector(".pop-title").textContent = prod.title || "Product";
              pop.querySelector(".pop-price").textContent = price;
              const a = pop.querySelector(".pop-link");
              a.href = href;
            } catch (err) {
              pop.innerHTML = "<div class='small text-danger'>Product unavailable</div>";
            }
          }
          // position pop near hotspot
          const x = Number(hs.xPct) || 50;
          const y = Number(hs.yPct) || 50;
          pop.style.left = Math.min(70, Math.max(5, x - 15)) + "%";
          pop.style.top = Math.min(70, Math.max(5, y + 5)) + "%";
          pop.classList.add("is-open");
        });
        slideEl.appendChild(btn);
      });
      // Click on slide (not hotspot) → campaign CTA
      slideEl.addEventListener("click", (e) => {
        if (e.target.closest(".campaign-hotspot") || e.target.closest(".campaign-hotspot-pop")) return;
        if (slide.ctaUrl) location.href = slide.ctaUrl;
      });
      track.appendChild(slideEl);
    });

    root.replaceChildren();
    root.appendChild(track);

    let index = 0;
    const n = slides.length;
    const go = (i) => {
      index = ((i % n) + n) % n;
      track.style.transform = "translateX(" + (-index * 100) + "%)";
      root.querySelectorAll(".campaign-banner-dots button").forEach((d, di) => {
        d.classList.toggle("active", di === index);
      });
      root.querySelectorAll(".campaign-hotspot-pop.is-open").forEach((el) => el.classList.remove("is-open"));
    };

    if (n > 1) {
      const prev = document.createElement("button");
      prev.type = "button";
      prev.className = "campaign-banner-nav prev";
      prev.setAttribute("aria-label", "Previous slide");
      prev.innerHTML = "‹";
      prev.addEventListener("click", (e) => { e.stopPropagation(); go(index - 1); resetTimer(); });
      const next = document.createElement("button");
      next.type = "button";
      next.className = "campaign-banner-nav next";
      next.setAttribute("aria-label", "Next slide");
      next.innerHTML = "›";
      next.addEventListener("click", (e) => { e.stopPropagation(); go(index + 1); resetTimer(); });
      const dots = document.createElement("div");
      dots.className = "campaign-banner-dots";
      for (let i = 0; i < n; i++) {
        const d = document.createElement("button");
        d.type = "button";
        d.setAttribute("aria-label", "Go to slide " + (i + 1));
        if (i === 0) d.classList.add("active");
        d.addEventListener("click", (e) => { e.stopPropagation(); go(i); resetTimer(); });
        dots.appendChild(d);
      }
      root.append(prev, next, dots);

      let timer = null;
      const resetTimer = () => {
        if (timer) clearInterval(timer);
        timer = setInterval(() => go(index + 1), 5000);
      };
      resetTimer();
      root.addEventListener("mouseenter", () => { if (timer) clearInterval(timer); });
      root.addEventListener("mouseleave", resetTimer);

      // Touch swipe
      let tx = 0;
      root.addEventListener("touchstart", (e) => { tx = e.changedTouches[0].clientX; }, { passive: true });
      root.addEventListener("touchend", (e) => {
        const dx = e.changedTouches[0].clientX - tx;
        if (Math.abs(dx) < 40) return;
        if (dx < 0) go(index + 1); else go(index - 1);
        resetTimer();
      }, { passive: true });
    }

    // Close popovers on outside click
    document.addEventListener("click", (e) => {
      if (!root.contains(e.target)) {
        root.querySelectorAll(".campaign-hotspot-pop.is-open").forEach((el) => el.classList.remove("is-open"));
      }
    });
  }


  async function loadStorefrontCategories() {
    const row = document.getElementById("categoryRow");
    if (!row || !window.ShopiLotsAPI) return;
    try {
      const base = ShopiLotsAPI.base || ShopiLotsAPI.API_BASE || "";
      const res = await fetch(base + "/api/categories/public", { credentials: "include" });
      if (!res.ok) return;
      const data = await res.json();
      const cats = data.categories || [];
      if (!cats.length) return;
      row.replaceChildren();
      cats.forEach((c) => {
        const a = document.createElement("a");
        const filter = c.productCategory || c.name || "";
        a.href = (location.pathname.includes("/pages/") ? "shop.html" : "pages/shop.html") + "?cat=" + encodeURIComponent(filter);
        a.className = "category-tile has-photo";
        a.setAttribute("data-cat", filter);
        a.innerHTML =
          '<span class="category-photo-wrap"><img class="category-photo" src="' +
          String(c.imageUrl || "").replace(/"/g, "&quot;") +
          '" alt="" loading="lazy" width="72" height="72" onerror="this.style.opacity=0.35" /></span>' +
          '<span class="category-label"></span>';
        a.querySelector(".category-label").textContent = c.name || filter;
        row.appendChild(a);
      });
    } catch (_) { /* keep static HTML fallback */ }
  }


  // ---------- Hamburger drawer (closed by default; never auto-reopen) ----------
  function setDrawerOpen(open) {
    const drawer = document.getElementById("siteDrawer");
    const overlay = document.getElementById("siteDrawerOverlay");
    if (!drawer) return;
    drawer.classList.toggle("is-open", !!open);
    drawer.setAttribute("aria-hidden", open ? "false" : "true");
    if (overlay) {
      overlay.hidden = !open;
      overlay.classList.toggle("is-open", !!open);
    }
    document.body.classList.toggle("drawer-open", !!open);
  }
  function toggleDrawer() {
    const drawer = document.getElementById("siteDrawer");
    if (!drawer) return;
    setDrawerOpen(!drawer.classList.contains("is-open"));
  }
  window.ShopiLotsToggleDrawer = toggleDrawer;
  function initDrawer() {
    const drawer = document.getElementById("siteDrawer");
    const overlay = document.getElementById("siteDrawerOverlay");
    const closeBtn = document.getElementById("siteDrawerClose");
    if (!drawer) return;
    setDrawerOpen(false); // always start closed
    if (closeBtn) closeBtn.addEventListener("click", () => setDrawerOpen(false));
    if (overlay) overlay.addEventListener("click", () => setDrawerOpen(false));
    drawer.querySelectorAll("a").forEach((a) => {
      a.addEventListener("click", () => setDrawerOpen(false));
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") setDrawerOpen(false);
    });
  }


  function start() {
    init();
    initDrawer();
    initSearchAndFilter();
    if (window.ShopiLots && ShopiLots.ensureGlobalSearch) ShopiLots.ensureGlobalSearch();
    initInfiniteScroll();
    initCameraSearch();
    initCampaignBanner();
    loadStorefrontCategories();
    try { initProductSpotlight(); } catch (e) { console.warn(e); }
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start, { once: true });
  } else {
    start();
  }
})();
