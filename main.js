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
      e.stopPropagation();
      // Product page: require size/color when the page marks them required
      if (addBtn.id === "productAddButton") {
        if (addBtn.dataset.requiresSize === "1" && !addBtn.dataset.size) {
          showToast("Please select a size");
          document.getElementById("productOpenSheet")?.click();
          return;
        }
        if (addBtn.dataset.requiresColor === "1" && !addBtn.dataset.color) {
          showToast("Please select a color");
          document.getElementById("productOpenSheet")?.click();
          return;
        }
        if (addBtn.disabled) {
          showToast("Select available options before adding to cart");
          return;
        }
      }
      // Multi-variant without a resolved variant: open product page so customer can pick options
      if (addBtn.dataset.needsOptions === "1" && !addBtn.dataset.shopilotsVariantId) {
        const id = addBtn.dataset.id;
        if (id) location.href = getProductPath(id);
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
      ...((grid.getAttribute("data-subcategory") || "").trim()
        ? { subcat: grid.getAttribute("data-subcategory").trim() }
        : {}),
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
    // Customer-facing: do not show product-count labels (homepage, shop, recommendations)
    document.querySelectorAll("#resultCount").forEach((count) => {
      count.textContent = "";
      count.hidden = true;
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
    // Full-page preloader only on initial/reset catalog loads (not infinite-scroll pages)
    if (reset) ShopiLotsAPI.showPreloader?.("Loading products…");
    try {
      await ShopiLotsAPI.currencyReady;
      const result = await ShopiLotsAPI.getProducts(getCatalogParams(grid));
      if (!result || !Array.isArray(result.items)) {
        throw new Error("The product API returned an invalid catalogue.");
      }
      // Public API already returns only listable active products and redacts supplier
      // names. Do NOT filter by "CJ Dropshipping"/"AliExpress" here — that hid every product.
      const items = result.items
        .filter((product) => {
          if (!product || product.status && product.status !== "active") return false;
          const images = Array.isArray(product.imageUrls) ? product.imageUrls : [];
          return images.some(isProductImage);
        })
        .map((product) => ({
          id: String(product._id),
          name: product.title,
          price: Math.round(Number(product.priceKobo) / 100),
          image: (product.imageUrls || []).find(isProductImage),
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

      const oldPrice = document.getElementById("productOldPrice");
      const discountPctEl = document.getElementById("productDiscountPct");
      if (product.oldPriceKobo && Number(product.oldPriceKobo) > Number(product.priceKobo)) {
        const pct = Math.round(
          ((Number(product.oldPriceKobo) - Number(product.priceKobo)) / Number(product.oldPriceKobo)) * 100
        );
        if (oldPrice) {
          oldPrice.textContent = ShopiLotsAPI.formatNaira(Number(product.oldPriceKobo) / 100);
          oldPrice.hidden = false;
        }
        if (discountPctEl && pct > 0) {
          discountPctEl.textContent = "-" + pct + "%";
          discountPctEl.hidden = false;
        }
      } else {
        if (oldPrice) { oldPrice.textContent = ""; oldPrice.hidden = true; }
        if (discountPctEl) discountPctEl.hidden = true;
      }

      // Units sold banner
      const unitsEl = document.getElementById("productUnitsSold");
      const units = Number(product.unitsSold) || 0;
      if (unitsEl) {
        if (units > 0) {
          const label = units >= 1000 ? (Math.floor(units / 100) * 100) + "+ SOLD"
            : units >= 100 ? (Math.floor(units / 10) * 10) + "+ SOLD"
            : units + "+ SOLD";
          unitsEl.textContent = label;
          unitsEl.hidden = false;
        } else {
          unitsEl.textContent = "";
          unitsEl.hidden = true;
        }
      }

      // Shipping info tag
      const shipEl = document.getElementById("productShipping");
      const shipEta = document.getElementById("productShippingEta");
      let lastShippingQuote = null;
      const renderShippingTag = (quote) => {
        const ship = product.shipping || {};
        const q = quote || lastShippingQuote;
        let main = "Shipping calculated at checkout";
        if (q && q.available && q.mode === "supplier" && q.feeKobo != null) {
          main = "SHIPPING: " + ShopiLotsAPI.formatNaira(Number(q.feeKobo) / 100);
          if (q.method) main += " · " + q.method;
        } else if (ship.mode === "free" || (q && q.mode === "free")) {
          main = "FREE SHIPPING";
        } else if (ship.mode === "conditional" && ship.freeShippingMinOrderKobo) {
          main = "FREE SHIPPING (Orders ≥ " + ShopiLotsAPI.formatNaira(Number(ship.freeShippingMinOrderKobo) / 100) + ")";
        } else if (ship.mode === "supplier") {
          main = q && q.note ? q.label || "Shipping calculated for your destination" : "Shipping calculated for your destination";
        } else if (Number(ship.feeKobo) > 0) {
          main = "SHIPPING: " + ShopiLotsAPI.formatNaira(Number(ship.feeKobo) / 100);
        }
        if (shipEl) shipEl.textContent = main;
        if (shipEta) {
          const eta = (q && q.estimatedDelivery) || ship.estimatedDelivery;
          if (eta) {
            shipEta.textContent = "EST. DELIVERY — " + eta;
          } else if (ship.transitDaysMin != null && ship.transitDaysMax != null) {
            shipEta.textContent = "EST. DELIVERY — " + ship.transitDaysMin + "–" + ship.transitDaysMax + " business days";
          } else {
            shipEta.textContent = "";
          }
        }
      };

      const fetchShippingQuote = async () => {
        const d = loadDest();
        if (!d || !d.countryCode) {
          renderShippingTag(null);
          return;
        }
        if (shipEl) shipEl.textContent = "Calculating shipping…";
        try {
          const qtyEl = document.querySelector("#productContent [data-qty-value]");
          const qty = qtyEl ? (parseInt(qtyEl.textContent, 10) || 1) : 1;
          const addButton = document.getElementById("productAddButton");
          const params = new URLSearchParams({
            country: d.countryCode || "",
            qty: String(qty),
            shopilotsVariantId: addButton?.dataset.shopilotsVariantId || "",
            variantId: addButton?.dataset.supplierVariantId || "",
          });
          const base = (window.ShopiLotsAPI && ShopiLotsAPI.API_BASE) || "/api";
          const res = await fetch(base + "/products/" + encodeURIComponent(product._id) + "/shipping-quote?" + params.toString(), {
            credentials: "include",
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(data.error || "Quote unavailable");
          lastShippingQuote = data.quote || null;
          renderShippingTag(lastShippingQuote);
        } catch (err) {
          lastShippingQuote = null;
          renderShippingTag(null);
          if (shipEl && (product.shipping || {}).mode === "supplier") {
            shipEl.textContent = "Shipping quote unavailable — see checkout";
          }
        }
      };

      // Shipping destination selector (session)
      const DEST_KEY = "shopilots_ship_dest";
      const loadDest = () => {
        try { return JSON.parse(localStorage.getItem(DEST_KEY) || "null"); } catch (_) { return null; }
      };
      const saveDest = (d) => { try { localStorage.setItem(DEST_KEY, JSON.stringify(d)); } catch (_) {} };
      const shipToLabel = document.getElementById("shipToLabel");
      const refreshShipTo = () => {
        const d = loadDest();
        if (shipToLabel) {
          shipToLabel.textContent = d
            ? [d.country, d.region, d.city].filter(Boolean).join(", ")
            : "Select destination";
        }
      };
      refreshShipTo();
      renderShippingTag(null);
      fetchShippingQuote();
      document.getElementById("productShipToBtn")?.addEventListener("click", () => {
        openDestinationPanel((d) => { saveDest(d); refreshShipTo(); fetchShippingQuote(); });
      });
      document.getElementById("productShippingTag")?.addEventListener("click", () => {
        openDeliveryInfoPanel(product, loadDest(), lastShippingQuote);
      });
      document.querySelectorAll("#productContent [data-qty]").forEach((btn) => {
        btn.addEventListener("click", () => setTimeout(fetchShippingQuote, 0));
      });

      // Large swipeable gallery
      let activeImageIndex = 0;
      const mainImage = document.getElementById("productMainImage");
      const galleryCounter = document.getElementById("galleryCounter");
      const slideImgs = [];
      if (mainImage) {
        mainImage.replaceChildren();
        images.forEach((url, index) => {
          const img = document.createElement("img");
          img.src = url;
          img.alt = product.title + " image " + (index + 1);
          img.loading = index === 0 ? "eager" : "lazy";
          img.className = "pdp-slide";
          img.draggable = false;
          mainImage.appendChild(img);
          slideImgs.push(img);
        });
      }

      const setMainImage = (url, index) => {
        activeImageIndex = index;
        if (mainImage) {
          const target = slideImgs[index] || mainImage.children[index];
          if (target) target.scrollIntoView({ behavior: "smooth", inline: "start", block: "nearest" });
        }
        const thumbs = document.getElementById("productThumbs");
        if (thumbs) {
          thumbs.querySelectorAll(".thumb").forEach((el, i) => el.classList.toggle("active", i === index));
        }
        const dots = document.getElementById("productDots");
        if (dots) {
          dots.querySelectorAll("button").forEach((el, i) => el.classList.toggle("active", i === index));
        }
        if (galleryCounter) {
          galleryCounter.hidden = images.length <= 1;
          galleryCounter.textContent = (index + 1) + " / " + images.length;
        }
      };

      // Keep a reference element for code that still reads .src
      const mainImageElement = slideImgs[0] || document.createElement("img");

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

      document.getElementById("galleryPrev")?.addEventListener("click", () => {
        const next = Math.max(0, activeImageIndex - 1);
        setMainImage(images[next], next);
      });
      document.getElementById("galleryNext")?.addEventListener("click", () => {
        const next = Math.min(images.length - 1, activeImageIndex + 1);
        setMainImage(images[next], next);
      });

      // Sync active index on scroll
      if (mainImage) {
        let scrollTimer = null;
        mainImage.addEventListener("scroll", () => {
          clearTimeout(scrollTimer);
          scrollTimer = setTimeout(() => {
            const w = mainImage.clientWidth || 1;
            const idx = Math.round(mainImage.scrollLeft / w);
            if (idx !== activeImageIndex && idx >= 0 && idx < images.length) {
              setMainImage(images[idx], idx);
            }
          }, 60);
        }, { passive: true });
      }

      // Gallery wishlist heart
      const galleryWish = document.getElementById("productGalleryWishlist");
      if (galleryWish) {
        galleryWish.dataset.id = product._id;
        galleryWish.setAttribute("data-wishlist", "");
        const inList = getWishlist().includes(String(product._id));
        galleryWish.classList.toggle("active", inList);
        galleryWish.setAttribute("aria-pressed", inList ? "true" : "false");
        galleryWish.querySelector("i")?.classList.toggle("bi-heart-fill", inList);
        galleryWish.querySelector("i")?.classList.toggle("bi-heart", !inList);
      }

      setMainImage(images[0], 0);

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
      document.getElementById("productOpenSheet")?.addEventListener("click", openVariantSheet);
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
          colors.push({
            name: c,
            image: isProductImage(v.imageUrl) ? v.imageUrl : "",
          });
        }
      });

      let selectedColor = colors[0]?.name || "";
      let selectedSize = "";

      const sizesForColor = (color) => {
        const sizes = [];
        const seen = new Set();
        sellable.forEach((v) => {
          const a = attrMap(v);
          const c = String(v.color || a.Colour || a.Color || a.colour || a.color || "").trim();
          const s = String(v.size || a.Size || a.size || "").trim();
          if (color && c && c.toLowerCase() !== color.toLowerCase()) return;
          if (s && !seen.has(s.toLowerCase())) {
            seen.add(s.toLowerCase());
            sizes.push(s);
          }
        });
        return sizes;
      };

            const findVariant = (color, size) => {
        return sellable.find((v) => {
          const a = attrMap(v);
          const c = String(v.color || a.Colour || a.Color || a.colour || a.color || "").trim();
          const s = String(v.size || a.Size || a.size || "").trim();
          const colorOk = !color || !c || c.toLowerCase() === color.toLowerCase();
          const sizeOk = !size || !s || s.toLowerCase() === size.toLowerCase();
          return colorOk && sizeOk;
        }) || sellable[0];
      };

      const stockHint = document.getElementById("productStockHint");
      const applyVariant = (variant) => {
        if (!variant) return;
        const priceKobo = Number(variant.priceKobo ?? product.priceKobo);
        const a = attrMap(variant);
        const colorVal = String(variant.color || a.Colour || a.Color || a.colour || a.color || selectedColor || "").trim();
        const sizeVal = String(variant.size || a.Size || a.size || selectedSize || "").trim();
        addButton.dataset.price = String(Math.round(priceKobo / 100));
        addButton.dataset.supplierSku = variant.variantSku || "";
        addButton.dataset.supplierVariantId = variant.supplierVariantId || variant.vid || "";
        addButton.dataset.shopilotsVariantId = variant.shopilotsVariantId || "";
        addButton.dataset.variantName = variant.variantName || variant.variantKey || "";
        addButton.dataset.image = isProductImage(variant.imageUrl) ? variant.imageUrl : images[0];
        addButton.dataset.color = colorVal;
        addButton.dataset.size = sizeVal;
        addButton.dataset.requiresColor = colors.length ? "1" : "0";
        addButton.dataset.requiresSize = (sizesForColor(selectedColor || colorVal).length || (sizeVal ? 1 : 0)) ? "1" : "0";
        // If sizes exist for this product family, require size
        const anySizes = sellable.some((v) => {
          const aa = attrMap(v);
          return String(v.size || aa.Size || aa.size || "").trim();
        });
        addButton.dataset.requiresSize = anySizes ? "1" : "0";
        document.getElementById("productPrice").textContent =
          ShopiLotsAPI.formatNaira(priceKobo / 100);
        if (isProductImage(variant.imageUrl)) {
          const idx = images.indexOf(variant.imageUrl);
          setMainImage(variant.imageUrl, idx >= 0 ? idx : activeImageIndex);
        }
        const stock = Number(variant.stock) || 0;
        if (stockHint) {
          stockHint.textContent = stock > 0
            ? stock + " in stock"
            : "Out of stock";
        }
        addButton.disabled = stock <= 0 || (anySizes && !sizeVal);
        // Sheet header
        const thumb = document.getElementById("sheetProductThumb");
        if (thumb) {
          thumb.src = addButton.dataset.image || images[0] || "";
          thumb.hidden = !thumb.src;
        }
        const titleEl = document.getElementById("sheetProductTitle");
        if (titleEl) titleEl.textContent = product.title || "";
        const labelEl = document.getElementById("sheetVariantLabel");
        if (labelEl) {
          labelEl.textContent = [colorVal, sizeVal].filter(Boolean).join(" / ");
        }
        if (typeof updateSheetSummary === "function") updateSheetSummary();
      };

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
          let shipLine = "Shipping calculated at checkout";
          if (ship.mode === "free") shipLine = "FREE SHIPPING";
          else if (ship.mode === "conditional" && ship.freeShippingMinOrderKobo) {
            shipLine = "FREE SHIPPING (Orders ≥ " + ShopiLotsAPI.formatNaira(Number(ship.freeShippingMinOrderKobo) / 100) + ")";
          } else if ((ship.mode === "manual" || ship.mode === "conditional") && Number(ship.feeKobo) > 0) {
            shipLine = "Shipping: " + ShopiLotsAPI.formatNaira(Number(ship.feeKobo) / 100);
          } else if (ship.mode === "supplier") {
            shipLine = "Shipping calculated for your destination";
          }
          const total = unit * sheetQty;
          summary.innerHTML =
            "<div><strong>" + (selectedColor || "Option") + (selectedSize ? " / " + selectedSize : "") + "</strong></div>" +
            "<div>Qty: " + sheetQty + "</div>" +
            "<div>Unit: " + ShopiLotsAPI.formatNaira(unit) + "</div>" +
            "<div>" + shipLine + "</div>" +
            "<div class=\"fw-bold\">Total: " + ShopiLotsAPI.formatNaira(total) + "</div>";
        }
        updateSheetSummary();
        const sheetValidate = () => {
          const msg = document.getElementById("sheetValidationMsg");
          const sizeChoices = sizesForColor(selectedColor);
          if (sizeChoices.length && !selectedSize) {
            if (msg) { msg.textContent = "Please select a size"; msg.hidden = false; }
            showToast("Please select a size");
            return false;
          }
          if (colors.length && !selectedColor) {
            if (msg) { msg.textContent = "Please select a color"; msg.hidden = false; }
            showToast("Please select a color");
            return false;
          }
          const v = findVariant(selectedColor, selectedSize);
          if (!v || Number(v.stock) <= 0) {
            if (msg) { msg.textContent = "Selected combination is unavailable"; msg.hidden = false; }
            showToast("Selected combination is unavailable");
            return false;
          }
          if (msg) msg.hidden = true;
          return v;
        };
        document.getElementById("sheetAddToCart")?.addEventListener("click", () => {
          const v = sheetValidate();
          if (!v) return;
          applyVariant(v);
          const qtyEl = document.querySelector("#productContent [data-qty-value]");
          if (qtyEl) qtyEl.textContent = String(sheetQty);
          document.getElementById("productAddButton")?.click();
          closeVariantSheet();
        });
        document.getElementById("sheetCheckout")?.addEventListener("click", () => {
          const v = sheetValidate();
          if (!v) return;
          applyVariant(v);
          const qtyEl = document.querySelector("#productContent [data-qty-value]");
          if (qtyEl) qtyEl.textContent = String(sheetQty);
          document.getElementById("productAddButton")?.click();
          closeVariantSheet();
          setTimeout(() => { location.href = "/pages/checkout.html"; }, 200);
        });
        const sheetWish = document.getElementById("sheetWishlist");
        if (sheetWish) {
          sheetWish.dataset.id = product._id;
          const inList = getWishlist().includes(String(product._id));
          sheetWish.classList.toggle("active", inList);
          sheetWish.setAttribute("aria-pressed", inList ? "true" : "false");
        }

      } else if (sellable.length > 1 && fallbackSelect) {
        // Fallback dropdown when attributes are not colour/size structured
        fallbackSelect.replaceChildren();
        sellable.forEach((variant, index) => {
          const option = document.createElement("option");
          option.value = String(index);
          const label = variant.variantName || variant.variantKey || variant.variantSku || "Option " + (index + 1);
          option.textContent = label + " · " + ShopiLotsAPI.formatNaira(Number(variant.priceKobo ?? product.priceKobo) / 100);
          fallbackSelect.appendChild(option);
        });
        fallbackSelect.onchange = () => applyVariant(sellable[Number(fallbackSelect.value)]);
        fallbackControl.hidden = false;
        applyVariant(sellable[0]);
      } else if (sellable.length) {
        applyVariant(sellable[0]);
      }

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
      if (sellable.length) addButton.disabled = false;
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

  async function loadProductReviews(productId) {
    const list = document.getElementById("productReviewsList");
    const summary = document.getElementById("productReviewSummary");
    const form = document.getElementById("productReviewForm");
    const loginHint = document.getElementById("reviewLoginHint");
    if (!list) return;
    try {
      const data = await ShopiLotsAPI.request("/api/products/" + encodeURIComponent(productId) + "/reviews");
      const reviews = Array.isArray(data.reviews) ? data.reviews : [];
      const avg = Number(data.average) || 0;
      if (summary) {
        summary.textContent = reviews.length
          ? avg.toFixed(1) + " / 5 · " + reviews.length + " review(s)"
          : "No reviews yet";
      }
      if (!reviews.length) {
        list.innerHTML = '<p class="small text-muted">No customer reviews yet. Be the first to share feedback after your order arrives.</p>';
      } else {
        list.innerHTML = reviews.map((r) =>
          '<article class="pdp-review">' +
          '<div class="d-flex justify-content-between gap-2">' +
          '<strong>' + "★".repeat(Math.max(1, Math.min(5, Number(r.rating) || 0))) + '</strong>' +
          '<span class="small text-muted">' + (r.createdAt ? new Date(r.createdAt).toLocaleDateString() : "") + '</span>' +
          '</div>' +
          '<p class="mb-0 mt-1">' + String(r.comment || "").replace(/[<>]/g, "") + '</p>' +
          (r.authorName ? '<div class="small text-muted mt-1">' + String(r.authorName).replace(/[<>]/g, "") + '</div>' : "") +
          '</article>'
        ).join("");
      }
      // Show form if logged in
      try {
        const me = await ShopiLotsAPI.me();
        if (me && me.user) {
          if (form) form.hidden = false;
          if (loginHint) loginHint.hidden = true;
          form.onsubmit = async (e) => {
            e.preventDefault();
            const statusEl = document.getElementById("reviewFormStatus");
            try {
              await ShopiLotsAPI.request("/api/products/" + encodeURIComponent(productId) + "/reviews", {
                method: "POST",
                body: {
                  rating: Number(document.getElementById("reviewRating").value),
                  comment: document.getElementById("reviewComment").value.trim(),
                },
              });
              if (statusEl) statusEl.textContent = "Review submitted. Thank you!";
              form.reset();
              loadProductReviews(productId);
            } catch (err) {
              if (statusEl) statusEl.textContent = err.message || "Could not submit review.";
            }
          };
        }
      } catch (_) {
        if (form) form.hidden = true;
        if (loginHint) loginHint.hidden = false;
      }
    } catch (_) {
      list.innerHTML = '<p class="small text-muted">Reviews are unavailable right now.</p>';
    }
  }

  
  function initDiscoverMoreOnProductPage(excludeId) {
    const grid = document.querySelector("#discoverMoreWrap [data-catalog-grid]");
    if (!grid || !window.ShopiLotsAPI) return;
    let page = 1;
    let pages = 1;
    let loading = false;
    const seen = new Set([String(excludeId)]);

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
          grid.insertAdjacentHTML("beforeend", items.map(productCardHTML).join(""));
        }
        page += 1;
      } catch (e) {
        console.warn("Discover more failed", e);
      } finally {
        loading = false;
      }
    }

    loadMore();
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
      "</div>" +
      '<div class="card-body">' +
      '<h3 class="product-title"><a class="text-decoration-none text-reset" href="' +
      escapeHTML(getProductPath(p.id)) + '">' + escapeHTML(p.name || "Product") + "</a></h3>" +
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
    const subcatFromUrl = params.get("subcat") || params.get("subcategory");
    if (grid && categoryFromUrl) grid.setAttribute("data-category", categoryFromUrl);
    if (grid && subcatFromUrl) grid.setAttribute("data-subcategory", subcatFromUrl);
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


  // ---------- Shipping destination panel ----------
  function openDestinationPanel(onSelect) {
    let panel = document.getElementById("destPanel");
    if (!panel) {
      panel = document.createElement("div");
      panel.id = "destPanel";
      panel.className = "dest-panel";
      panel.hidden = true;
      panel.innerHTML =
        '<div class="dest-panel-card">' +
        '<div class="d-flex justify-content-between align-items-center mb-2"><strong>Shipping destination</strong>' +
        '<button type="button" class="btn btn-sm btn-outline" id="destPanelClose">Close</button></div>' +
        '<input type="search" id="destSearch" class="form-control" placeholder="Search country..." autocomplete="off" />' +
        '<div class="small text-muted mb-2" id="destBreadcrumb"></div>' +
        '<div class="dest-list" id="destList"></div></div>';
      document.body.appendChild(panel);
      panel.addEventListener("click", (e) => { if (e.target === panel) panel.hidden = true; });
      panel.querySelector("#destPanelClose").addEventListener("click", () => { panel.hidden = true; });
    }
    const list = panel.querySelector("#destList");
    const search = panel.querySelector("#destSearch");
    const crumb = panel.querySelector("#destBreadcrumb");
    let step = "country";
    let selected = {};
    let countries = [];
    let loading = true;

    const setCrumb = () => {
      if (!crumb) return;
      const parts = [selected.country, selected.region, selected.city].filter(Boolean);
      crumb.textContent = parts.length ? parts.join(" › ") : "Select a country";
    };

    const render = (items, kind) => {
      list.replaceChildren();
      if (!items.length) {
        const empty = document.createElement("div");
        empty.className = "small text-muted p-2";
        empty.textContent = loading ? "Loading locations…" : "No matches";
        list.appendChild(empty);
        return;
      }
      items.forEach((item) => {
        const name = typeof item === "string" ? item : item.name;
        const btn = document.createElement("button");
        btn.type = "button";
        btn.textContent = name;
        btn.addEventListener("click", () => {
          if (kind === "country") {
            selected = { country: name, countryCode: item.code || "" };
            const regions = item.regions || [];
            if (regions.length) {
              step = "region";
              search.placeholder = "Search region…";
              search.value = "";
              setCrumb();
              render(regions, "region");
            } else {
              panel.hidden = true;
              onSelect && onSelect(selected);
            }
          } else if (kind === "region") {
            selected.region = name;
            const cities = (item.cities || []).filter(Boolean);
            if (cities.length > 1) {
              step = "city";
              search.placeholder = "Search city…";
              search.value = "";
              setCrumb();
              render(cities.map((c) => (typeof c === "string" ? { name: c } : c)), "city");
            } else {
              selected.city = cities[0] || name;
              panel.hidden = true;
              onSelect && onSelect(selected);
            }
          } else if (kind === "city") {
            selected.city = name;
            panel.hidden = true;
            onSelect && onSelect(selected);
          }
        });
        list.appendChild(btn);
      });
    };

    search.oninput = () => {
      const q = search.value.trim().toLowerCase();
      if (step === "country") {
        render(countries.filter((c) => c.name.toLowerCase().includes(q)), "country");
      } else if (step === "region") {
        const country = countries.find((c) => c.name === selected.country);
        const regions = country?.regions || [];
        render(regions.filter((r) => r.name.toLowerCase().includes(q)), "region");
      } else if (step === "city") {
        const country = countries.find((c) => c.name === selected.country);
        const region = (country?.regions || []).find((r) => r.name === selected.region);
        const cities = (region?.cities || []).map((c) => (typeof c === "string" ? { name: c } : c));
        render(cities.filter((c) => c.name.toLowerCase().includes(q)), "city");
      }
    };

    step = "country";
    selected = {};
    search.value = "";
    search.placeholder = "Search country…";
    setCrumb();
    panel.hidden = false;
    loading = true;
    render([], "country");

    const base = (window.ShopiLotsAPI && ShopiLotsAPI.API_BASE) || "/api";
    fetch(base + "/products/meta/locations", { credentials: "include" })
      .then((r) => r.json())
      .then((data) => {
        countries = Array.isArray(data.countries) ? data.countries : [];
        loading = false;
        render(countries, "country");
      })
      .catch(() => {
        loading = false;
        // Minimal fallback if API unavailable
        countries = [
          { code: "NG", name: "Nigeria", regions: [{ name: "Lagos", cities: ["Lagos"] }, { name: "Abuja Federal Capital Territory", cities: ["Abuja"] }] },
          { code: "GH", name: "Ghana", regions: [{ name: "Greater Accra", cities: ["Accra"] }] },
          { code: "US", name: "United States", regions: [{ name: "California", cities: ["Los Angeles"] }, { name: "New York", cities: ["New York City"] }] },
          { code: "GB", name: "United Kingdom", regions: [{ name: "England", cities: ["London"] }] },
        ];
        render(countries, "country");
      });
  }

  function openDeliveryInfoPanel(product, dest, quote) {
    let panel = document.getElementById("deliveryInfoPanel");
    if (!panel) {
      panel = document.createElement("div");
      panel.id = "deliveryInfoPanel";
      panel.className = "dest-panel";
      panel.hidden = true;
      panel.innerHTML =
        '<div class="dest-panel-card">' +
        '<div class="d-flex justify-content-between align-items-center mb-2"><strong>DELIVERY</strong>' +
        '<button type="button" class="btn btn-sm btn-outline" id="deliveryInfoClose">Close</button></div>' +
        '<div id="deliveryInfoBody"></div></div>';
      document.body.appendChild(panel);
      panel.addEventListener("click", (e) => { if (e.target === panel) panel.hidden = true; });
      panel.querySelector("#deliveryInfoClose").addEventListener("click", () => { panel.hidden = true; });
    }
    const ship = product.shipping || {};
    const destLabel = dest ? [dest.country, dest.region, dest.city].filter(Boolean).join(", ") : "Not selected";
    let costLine = "Calculated at checkout";
    if (quote && quote.available && quote.feeKobo != null)
      costLine = window.ShopiLotsAPI ? ShopiLotsAPI.formatNaira(Number(quote.feeKobo)/100) : String(quote.feeKobo);
    else if (ship.mode === "free") costLine = "FREE";
    else if (ship.mode === "conditional" && ship.freeShippingMinOrderKobo)
      costLine = "Free when order ≥ " + (window.ShopiLotsAPI ? ShopiLotsAPI.formatNaira(Number(ship.freeShippingMinOrderKobo)/100) : ship.freeShippingMinOrderKobo);
    else if (Number(ship.feeKobo) > 0)
      costLine = window.ShopiLotsAPI ? ShopiLotsAPI.formatNaira(Number(ship.feeKobo)/100) : String(ship.feeKobo);
    else if (quote && quote.note) costLine = quote.note;
    const method = (quote && quote.method) || ship.method || "Standard shipping";
    const eta = (quote && quote.estimatedDelivery) || ship.estimatedDelivery ||
      ((ship.transitDaysMin != null && ship.transitDaysMax != null)
        ? (ship.transitDaysMin + "–" + ship.transitDaysMax + " business days") : "See checkout");
    const body = panel.querySelector("#deliveryInfoBody");
    body.innerHTML =
      '<p class="small mb-2">Shipping to: <strong>' + destLabel + '</strong></p>' +
      '<div class="mb-3"><div class="small text-muted">Shipment and cost</div>' +
      '<div><strong>' + costLine + '</strong></div>' +
      '<div class="small">Method: ' + method + '</div></div>' +
      '<div class="mb-3"><div class="small text-muted">Estimated delivery</div>' +
      '<div>' + eta + '</div></div>' +
      '<div class="mb-3 small text-muted">' +
      'Delivery availability may vary by destination. Certain locations may be restricted by logistics providers. ' +
      'Processing and delivery estimates may be affected by weather, flight arrangements and other external circumstances. ' +
      'Tracking information should be consulted for the latest delivery updates.</div>' +
      '<a href="/pages/shipping-terms.html" class="btn btn-outline btn-sm">Terms and Conditions</a>';
    panel.hidden = false;
  }

  // ---------- Camera / visual product search ----------
  function initCameraSearch() {
    document.querySelectorAll(".search-bar").forEach((bar) => {
      if (bar.querySelector(".search-camera-btn")) return;
      if (bar.closest("#destPanel") || bar.id === "destSearch") return;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "search-camera-btn";
      btn.title = "Search by image";
      btn.setAttribute("aria-label", "Search by image");
      btn.innerHTML = '<i class="bi bi-camera"></i>';
      bar.appendChild(btn);
      btn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        openImageSearchModal();
      });
    });
  }

  function openImageSearchModal() {
    let modal = document.getElementById("imageSearchModal");
    if (!modal) {
      modal = document.createElement("div");
      modal.id = "imageSearchModal";
      modal.className = "image-search-modal";
      modal.hidden = true;
      modal.innerHTML =
        '<div class="image-search-card">' +
        '<div class="d-flex justify-content-between align-items-center"><strong>Search by image</strong>' +
        '<button type="button" class="btn btn-sm btn-outline" id="imageSearchClose">Close</button></div>' +
        '<p class="small text-muted mt-2 mb-2">Upload a photo or take a picture to find similar products.</p>' +
        '<input type="file" id="imageSearchFile" accept="image/*" capture="environment" class="form-control mb-2" />' +
        '<img id="imageSearchPreview" class="image-search-preview" hidden alt="Preview" />' +
        '<div class="image-search-actions">' +
        '<button type="button" class="btn btn-primary" id="imageSearchSubmit" disabled>Search</button>' +
        '<button type="button" class="btn btn-outline" id="imageSearchClear" hidden>Remove</button></div>' +
        '<div id="imageSearchStatus" class="small text-muted mt-2" role="status"></div>' +
        '<div id="imageSearchResults" class="product-grid mt-3"></div></div>';
      document.body.appendChild(modal);
      modal.addEventListener("click", (e) => { if (e.target === modal) modal.hidden = true; });
      modal.querySelector("#imageSearchClose").addEventListener("click", () => { modal.hidden = true; });
      const fileInput = modal.querySelector("#imageSearchFile");
      const preview = modal.querySelector("#imageSearchPreview");
      const submit = modal.querySelector("#imageSearchSubmit");
      const clearBtn = modal.querySelector("#imageSearchClear");
      const status = modal.querySelector("#imageSearchStatus");
      let selectedFile = null;
      fileInput.addEventListener("change", () => {
        const file = fileInput.files && fileInput.files[0];
        selectedFile = file || null;
        if (file) {
          preview.src = URL.createObjectURL(file);
          preview.hidden = false;
          submit.disabled = false;
          clearBtn.hidden = false;
          status.textContent = "";
        }
      });
      clearBtn.addEventListener("click", () => {
        selectedFile = null;
        fileInput.value = "";
        preview.hidden = true;
        preview.removeAttribute("src");
        submit.disabled = true;
        clearBtn.hidden = true;
        status.textContent = "";
        modal.querySelector("#imageSearchResults").replaceChildren();
      });
      const averageColor = (source) => new Promise((resolve) => {
        const img = new Image();
        img.crossOrigin = "anonymous";
        img.onload = () => {
          try {
            const canvas = document.createElement("canvas");
            const size = 32;
            canvas.width = size;
            canvas.height = size;
            const ctx = canvas.getContext("2d", { willReadFrequently: true });
            ctx.drawImage(img, 0, 0, size, size);
            const data = ctx.getImageData(0, 0, size, size).data;
            let r = 0, g = 0, b = 0, n = 0;
            for (let i = 0; i < data.length; i += 4) {
              const a = data[i + 3];
              if (a < 20) continue;
              r += data[i]; g += data[i + 1]; b += data[i + 2]; n++;
            }
            if (!n) return resolve(null);
            resolve({ r: r / n, g: g / n, b: b / n });
          } catch (_) {
            resolve(null);
          }
        };
        img.onerror = () => resolve(null);
        if (typeof source === "string") img.src = source;
        else img.src = URL.createObjectURL(source);
      });
      const colorDistance = (a, b) => {
        if (!a || !b) return 1e9;
        const dr = a.r - b.r, dg = a.g - b.g, db = a.b - b.b;
        return Math.sqrt(dr * dr + dg * dg + db * db);
      };

      submit.addEventListener("click", async () => {
        if (!selectedFile) return;
        status.textContent = "Analysing image…";
        submit.disabled = true;
        try {
          const form = new FormData();
          form.append("image", selectedFile);
          const base = (window.ShopiLotsAPI && ShopiLotsAPI.API_BASE) || "/api";

          // Prefer external visual service when configured
          let externalProducts = null;
          try {
            const res = await fetch(base + "/products/visual-search", {
              method: "POST",
              body: form,
              credentials: "include",
            });
            if (res.ok) {
              const data = await res.json();
              externalProducts = data.products || data.items || [];
            }
          } catch (_) { /* fall through to local ranking */ }

          if (externalProducts && externalProducts.length) {
            renderImageSearchResults(externalProducts, modal);
            status.textContent = "Found " + externalProducts.length + " similar products";
            return;
          }

          // Local visual ranking: dominant-color distance against catalogue images
          status.textContent = "Matching colours against catalogue…";
          const queryColor = await averageColor(selectedFile);
          const localRes = await fetch(base + "/products/visual-search/local", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            credentials: "include",
            body: JSON.stringify({ limit: 40 }),
          });
          if (!localRes.ok) {
            const err = await localRes.json().catch(() => ({}));
            throw new Error(err.error || "Visual search unavailable");
          }
          const localData = await localRes.json();
          const candidates = localData.products || [];
          if (!queryColor) {
            renderImageSearchResults(candidates.slice(0, 12), modal);
            status.textContent = "Showing recent products (could not read image colours).";
            return;
          }
          const scored = [];
          for (const p of candidates) {
            const url = (p.imageUrls && p.imageUrls[0]) || p.image || "";
            if (!url) continue;
            const c = await averageColor(url);
            const dist = colorDistance(queryColor, c);
            scored.push({ p, dist });
          }
          scored.sort((a, b) => a.dist - b.dist);
          const top = scored.filter((s) => s.dist < 120).slice(0, 12).map((s) => s.p);
          const results = top.length ? top : scored.slice(0, 8).map((s) => s.p);
          renderImageSearchResults(results, modal);
          status.textContent = results.length
            ? ("Found " + results.length + " visually similar products")
            : "No similar products found.";
        } catch (err) {
          status.textContent = err.message || "Image search failed.";
        } finally {
          submit.disabled = false;
        }
      });
    }
    modal.hidden = false;
  }

  function renderImageSearchResults(products, modal) {
    const grid = modal.querySelector("#imageSearchResults");
    if (!grid) return;
    grid.replaceChildren();
    const list = Array.isArray(products) ? products : [];
    list.slice(0, 12).forEach((p) => {
      const id = p._id || p.id;
      const title = p.title || p.name || "Product";
      const img = (p.imageUrls && p.imageUrls[0]) || p.image || "";
      const price = p.priceKobo != null ? Math.round(Number(p.priceKobo) / 100) : (p.price || 0);
      const card = document.createElement("article");
      card.className = "card product-card";
      card.innerHTML =
        '<div class="card-img-wrap"><img class="product-img" src="' + String(img).replace(/"/g, "&quot;") +
        '" alt="" loading="lazy" /></div><div class="card-body"><h3 class="product-title"><a href="' +
        (typeof getProductPath === "function" ? getProductPath(id) : ("/pages/product.html?id=" + id)) +
        '">' + String(title).replace(/</g, "&lt;") + '</a></h3>' +
        '<span class="product-price">' +
        (window.ShopiLotsAPI ? ShopiLotsAPI.formatNaira(price) : price) +
        "</span></div>";
      grid.appendChild(card);
    });
  }

  function start() {
    init();
    initSearchAndFilter();
    initInfiniteScroll();
    initCameraSearch();
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start, { once: true });
  } else {
    start();
  }
})();
