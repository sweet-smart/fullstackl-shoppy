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
      priceEl.dataset.naira = String(nairaPrice);
      priceEl.textContent = ShopiLotsAPI.formatNaira(nairaPrice);

      const oldPrice = document.getElementById("productOldPrice");
      const saleBadge = document.getElementById("productSaleBadge");
      if (product.oldPriceKobo && Number(product.oldPriceKobo) > Number(product.priceKobo)) {
        oldPrice.textContent = ShopiLotsAPI.formatNaira(Number(product.oldPriceKobo) / 100);
        oldPrice.hidden = false;
        const pct = Math.round(
          ((Number(product.oldPriceKobo) - Number(product.priceKobo)) / Number(product.oldPriceKobo)) * 100
        );
        if (saleBadge && pct > 0) {
          saleBadge.textContent = "-" + pct + "%";
          saleBadge.hidden = false;
        }
      } else if (oldPrice) {
        oldPrice.textContent = "";
        oldPrice.hidden = true;
      }

      // Shipping info badge (product-specific from admin)
      const shipEl = document.getElementById("productShippingInfo");
      if (shipEl) {
        const ship = product.shipping || {};
        const mode = String(ship.mode || "").toLowerCase();
        const eta = ship.estimatedDelivery || ship.eta || ship.deliveryEstimate || ship.method || "";
        const fee = Number(ship.feeKobo || 0);
        if (mode === "free" || (fee === 0 && mode && mode !== "supplier" && mode !== "manual")) {
          shipEl.className = "pdp-shipping-badge free";
          shipEl.innerHTML = "<strong><i class=\"bi bi-truck\"></i> FREE SHIPPING</strong>" +
            (eta ? "<span>Estimated delivery: " + String(eta).replace(/</g,"") + "</span>" : "");
        } else if (mode === "manual" || mode === "paid" || fee > 0) {
          shipEl.className = "pdp-shipping-badge paid";
          const feeLine = fee > 0 ? ("Shipping fee: " + ShopiLotsAPI.formatNaira(fee / 100)) : "Paid shipping";
          shipEl.innerHTML = "<strong><i class=\"bi bi-truck\"></i> PAID SHIPPING</strong><span>" + feeLine + "</span>" +
            (eta ? "<span>Estimated delivery: " + String(eta).replace(/</g,"") + "</span>" : "");
        } else if (mode === "supplier") {
          shipEl.className = "pdp-shipping-badge paid";
          shipEl.innerHTML = "<strong><i class=\"bi bi-truck\"></i> SHIPPING</strong><span>Calculated at checkout (depends on delivery location).</span>" +
            (eta ? "<span>Estimated delivery: " + String(eta).replace(/</g,"") + "</span>" : "");
        } else if (eta) {
          shipEl.className = "pdp-shipping-badge paid";
          shipEl.innerHTML = "<strong><i class=\"bi bi-truck\"></i> SHIPPING</strong><span>Estimated delivery: " + String(eta).replace(/</g,"") + "</span>";
        } else {
          shipEl.className = "pdp-shipping-badge unknown";
          shipEl.textContent = "Shipping information currently unavailable.";
        }
      }
      // Ensure sale badge uses % OFF wording
      const saleBadgeEl = document.getElementById("productSaleBadge");
      if (saleBadgeEl && !saleBadgeEl.hidden && saleBadgeEl.textContent && !/OFF/i.test(saleBadgeEl.textContent)) {
        saleBadgeEl.textContent = saleBadgeEl.textContent.replace(/%.*/, "% OFF").replace(/^([0-9]+)$/, "$1% OFF");
        if (!/%/.test(saleBadgeEl.textContent)) {
          /* keep */
        }
      }

      // Gallery
      let activeImageIndex = 0;
      const mainImage = document.getElementById("productMainImage");
      const mainImageElement = document.createElement("img");
      mainImageElement.className = "product-img";
      mainImageElement.alt = product.title;
      mainImageElement.src = images[0];
      mainImage.replaceChildren(mainImageElement);

      const setMainImage = (url, index) => {
        activeImageIndex = index;
        mainImageElement.src = url;
        const thumbs = document.getElementById("productThumbs");
        if (thumbs) {
          thumbs.querySelectorAll(".thumb").forEach((t, i) => {
            t.classList.toggle("active", i === index);
          });
        }
        const dots = document.getElementById("productDots");
        if (dots) {
          dots.querySelectorAll("button").forEach((d, i) => {
            d.classList.toggle("active", i === index);
          });
        }
        let counter = document.getElementById("pdpImageCounter");
        if (!counter && mainImage) {
          counter = document.createElement("span");
          counter.id = "pdpImageCounter";
          counter.className = "pdp-image-counter";
          mainImage.style.position = mainImage.style.position || "relative";
          mainImage.appendChild(counter);
        }
        if (counter && images.length) {
          counter.textContent = (index + 1) + "/" + images.length;
          counter.hidden = images.length < 2;
        }
      };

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

      // Lightbox
      const lightbox = document.getElementById("pdpLightbox");
      const lightboxImg = document.getElementById("pdpLightboxImg");
      const openLightbox = () => {
        if (!lightbox || !lightboxImg) return;
        lightboxImg.src = mainImageElement.src;
        lightbox.hidden = false;
      };
      mainImage.addEventListener("click", openLightbox);
      mainImage.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openLightbox(); }
      });
      document.getElementById("pdpLightboxClose")?.addEventListener("click", () => {
        if (lightbox) lightbox.hidden = true;
      });
      lightbox?.addEventListener("click", (e) => {
        if (e.target === lightbox) lightbox.hidden = true;
      });

      // Swipe on main image (mobile)
      let touchStartX = 0;
      mainImage.addEventListener("touchstart", (e) => {
        touchStartX = e.changedTouches[0].clientX;
      }, { passive: true });
      mainImage.addEventListener("touchend", (e) => {
        const dx = e.changedTouches[0].clientX - touchStartX;
        if (Math.abs(dx) < 40) return;
        const next = dx < 0
          ? Math.min(images.length - 1, activeImageIndex + 1)
          : Math.max(0, activeImageIndex - 1);
        setMainImage(images[next], next);
      }, { passive: true });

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
      const applyVariant = (variant) => {
        if (!variant) return;
        const priceKobo = Number(variant.priceKobo ?? product.priceKobo);
        addButton.dataset.price = String(Math.round(priceKobo / 100));
        addButton.dataset.supplierSku = variant.variantSku || "";
        addButton.dataset.supplierVariantId = variant.supplierVariantId || variant.vid || "";
        addButton.dataset.shopilotsVariantId = variant.shopilotsVariantId || "";
        addButton.dataset.variantName = variant.variantName || variant.variantKey || "";
        addButton.dataset.image = isProductImage(variant.imageUrl) ? variant.imageUrl : images[0];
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
        addButton.disabled = stock <= 0;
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
          let shipLine = "Shipping calculated at checkout";
          if (ship.mode === "free") shipLine = "FREE SHIPPING";
          else if (ship.mode === "manual" && Number(ship.feeKobo) > 0) {
            shipLine = "Shipping: " + ShopiLotsAPI.formatNaira(Number(ship.feeKobo) / 100);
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
      btn.title = "Cam scanner — search products with your camera";
      btn.setAttribute("aria-label", "Open cam scanner");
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
      modal.setAttribute("aria-label", "Product cam scanner");
      modal.innerHTML =
        '<div class="visual-search-shell">' +
        '  <div class="visual-search-top">' +
        '    <button type="button" class="visual-search-close" id="visualSearchClose" aria-label="Close">&times;</button>' +
        '    <span class="visual-search-title">Cam scanner</span>' +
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
    if (hint) hint.textContent = "Point your camera at a product, then tap Capture";
    setScanAnimating(false);
  }

  async function startCameraPreview() {
    const status = document.getElementById("visualSearchStatus");
    const video = document.getElementById("visualSearchVideo");
    const captureBtn = document.getElementById("visualCaptureBtn");
    stopVisualCamera();
    if (captureBtn) {
      captureBtn.disabled = true;
      captureBtn.setAttribute("aria-disabled", "true");
    }
    if (!window.isSecureContext && location.hostname !== "localhost" && location.hostname !== "127.0.0.1") {
      if (status) {
        status.textContent =
          "Camera needs HTTPS (or localhost). Use the gallery button to upload a photo, or open the site over HTTPS.";
      }
      return;
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      if (status) {
        status.textContent =
          "Live camera is not available in this browser. Use the gallery button to upload a photo.";
      }
      return;
    }
    if (status) status.textContent = "Starting camera…";
    const attempts = [
      { video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false },
      { video: { facingMode: "environment" }, audio: false },
      { video: { facingMode: "user" }, audio: false },
      { video: true, audio: false },
    ];
    let lastErr = null;
    for (const constraints of attempts) {
      try {
        visualStream = await navigator.mediaDevices.getUserMedia(constraints);
        lastErr = null;
        break;
      } catch (err) {
        lastErr = err;
        visualStream = null;
      }
    }
    if (!visualStream) {
      if (status) {
        const name = (lastErr && lastErr.name) || "";
        if (name === "NotAllowedError" || name === "PermissionDeniedError") {
          status.textContent = "Camera permission denied. Allow camera access in browser settings, or upload a photo.";
        } else if (name === "NotFoundError" || name === "DevicesNotFoundError") {
          status.textContent = "No camera found on this device. Use the gallery button to upload a photo.";
        } else {
          status.textContent = "Camera unavailable. Use the gallery button to upload a photo instead.";
        }
      }
      return;
    }
    if (video) {
      video.srcObject = visualStream;
      video.hidden = false;
      video.muted = true;
      video.setAttribute("playsinline", "true");
      video.setAttribute("autoplay", "true");
      // Wait until frames are available so Capture works
      await new Promise((resolve) => {
        if (video.readyState >= 2 && video.videoWidth > 0) return resolve();
        const onReady = () => {
          video.removeEventListener("loadeddata", onReady);
          video.removeEventListener("loadedmetadata", onReady);
          resolve();
        };
        video.addEventListener("loadeddata", onReady);
        video.addEventListener("loadedmetadata", onReady);
        setTimeout(resolve, 2500);
      });
      try {
        await video.play();
      } catch (_) { /* autoplay policies — stream still attached */ }
    }
    if (captureBtn) {
      captureBtn.disabled = false;
      captureBtn.removeAttribute("aria-disabled");
    }
    if (status) status.textContent = "Camera ready — point at a product and tap Capture";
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
    const status = document.getElementById("visualSearchStatus");
    if (!video || !canvas || !visualStream) {
      if (status) status.textContent = "Camera not ready. Try uploading a photo instead.";
      return;
    }
    // Wait briefly for dimensions if stream just started
    let w = video.videoWidth;
    let h = video.videoHeight;
    if (!w || !h) {
      await new Promise((r) => setTimeout(r, 300));
      w = video.videoWidth || 640;
      h = video.videoHeight || 480;
    }
    if (!w || !h) {
      if (status) status.textContent = "Camera frame not ready yet. Hold steady and try Capture again.";
      return;
    }
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(video, 0, 0, w, h);

    // Center crop (scan frame) for product focus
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
    const cap = document.getElementById("visualCaptureBtn");
    const ret = document.getElementById("visualRetakeBtn");
    if (cap) cap.hidden = true;
    if (ret) ret.hidden = false;
    const hint = document.getElementById("visualSearchHint");
    if (hint) hint.textContent = "Analysing product…";
    if (status) status.textContent = "Image captured — searching catalogue…";

    const blob = await new Promise((resolve) => crop.toBlob(resolve, "image/jpeg", 0.85));
    await runVisualSearch(blob || canvasToBlobFallback(crop));
  }

  function canvasToBlobFallback(canvas) {
    const data = canvas.toDataURL("image/jpeg", 0.88);
    const bin = atob(data.split(",")[1] || "");
    const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    return new Blob([arr], { type: "image/jpeg" });
  }

  // ---- Visual fingerprint (colour histogram + texture) — local similarity ranking ----
  const visualFeatCache = new Map(); // url -> fingerprint

  function extractVisualFingerprint(source) {
    const cacheKey = typeof source === "string" ? source : null;
    if (cacheKey && visualFeatCache.has(cacheKey)) {
      return Promise.resolve(visualFeatCache.get(cacheKey));
    }
    return new Promise((resolve) => {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => {
        try {
          const canvas = document.createElement("canvas");
          const size = 64;
          canvas.width = size;
          canvas.height = size;
          const ctx = canvas.getContext("2d", { willReadFrequently: true });
          ctx.drawImage(img, 0, 0, size, size);
          const data = ctx.getImageData(0, 0, size, size).data;
          // 4x4x4 RGB histogram (64 bins) + mean + texture
          const bins = new Array(64).fill(0);
          let r = 0, g = 0, b = 0, n = 0;
          let varAcc = 0;
          let prev = null;
          for (let i = 0; i < data.length; i += 4) {
            if (data[i + 3] < 28) continue;
            const pr = data[i], pg = data[i + 1], pb = data[i + 2];
            r += pr; g += pg; b += pb; n++;
            const ri = pr >> 6, gi = pg >> 6, bi = pb >> 6;
            bins[(ri << 4) | (gi << 2) | bi] += 1;
            const lum = 0.299 * pr + 0.587 * pg + 0.114 * pb;
            if (prev != null) varAcc += Math.abs(lum - prev);
            prev = lum;
          }
          if (!n) return resolve(null);
          const inv = 1 / n;
          for (let i = 0; i < bins.length; i++) bins[i] *= inv;
          const feat = {
            r: r * inv,
            g: g * inv,
            b: b * inv,
            texture: varAcc * inv,
            bins: bins,
          };
          if (cacheKey) visualFeatCache.set(cacheKey, feat);
          resolve(feat);
        } catch (_) {
          resolve(null);
        }
      };
      img.onerror = () => resolve(null);
      if (typeof source === "string") {
        img.src = source;
      } else {
        const objUrl = URL.createObjectURL(source);
        const prevOnLoad = img.onload;
        img.onload = function () {
          try { URL.revokeObjectURL(objUrl); } catch (_) {}
          if (typeof prevOnLoad === "function") prevOnLoad.call(img);
        };
        img.src = objUrl;
      }
    });
  }

  // Backward-compatible alias
  function averageColorFromSource(source) {
    return extractVisualFingerprint(source);
  }

  function fingerprintDistance(a, b) {
    if (!a || !b) return 1e9;
    let hist = 0;
    if (a.bins && b.bins && a.bins.length === b.bins.length) {
      for (let i = 0; i < a.bins.length; i++) {
        const d = a.bins[i] - b.bins[i];
        hist += d * d;
      }
      hist = Math.sqrt(hist) * 180; // scale histogram term
    }
    const dr = a.r - b.r, dg = a.g - b.g, db = a.b - b.b;
    const mean = Math.sqrt(dr * dr + dg * dg + db * db);
    const dt = Math.abs((a.texture || 0) - (b.texture || 0)) * 0.25;
    return hist * 0.65 + mean * 0.3 + dt;
  }

  function colorDistance(a, b) {
    return fingerprintDistance(a, b);
  }

  async function runVisualSearch(fileOrBlob) {
    const status = document.getElementById("visualSearchStatus");
    const results = document.getElementById("visualSearchResults");
    if (results) results.innerHTML = "";
    if (status) status.textContent = "Image uploaded — analysing…";
    setScanAnimating(true);
    const base = (window.ShopiLotsAPI && ShopiLotsAPI.API_BASE) || (window.ShopiLotsAPI && ShopiLotsAPI.base) || "";

    try {
      // 1) Optional external vision service (if configured on server)
      let external = null;
      try {
        if (status) status.textContent = "Analysing image…";
        const form = new FormData();
        form.append("image", fileOrBlob, "capture.jpg");
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 12000);
        const res = await fetch(base + "/api/products/visual-search", {
          method: "POST",
          body: form,
          credentials: "include",
          signal: controller.signal,
        });
        clearTimeout(timer);
        if (res.ok) {
          const data = await res.json();
          external = data.products || data.items || [];
        }
      } catch (_) { /* fall through to local ranking */ }

      if (external && external.length) {
        setScanAnimating(false);
        renderVisualResults(external);
        if (status) status.textContent = "Found " + external.length + " similar products";
        return;
      }

      // 2) Local visual ranking against catalogue (histogram fingerprint)
      if (status) status.textContent = "Finding similar products…";
      const queryFeat = await extractVisualFingerprint(fileOrBlob);

      const localRes = await fetch(base + "/api/products/visual-search/local", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ limit: 150 }),
      });
      if (!localRes.ok) {
        const err = await localRes.json().catch(() => ({}));
        throw new Error(err.error || "Visual search unavailable");
      }
      const localData = await localRes.json();
      const candidates = localData.products || [];

      if (!queryFeat) {
        setScanAnimating(false);
        renderVisualResults([]);
        if (status) status.textContent = "Could not analyse that image. Try a clearer photo with good lighting.";
        return;
      }

      if (!candidates.length) {
        setScanAnimating(false);
        renderVisualResults([]);
        if (status) status.textContent = "No catalogue products available to match against.";
        return;
      }

      // Score in parallel batches; reuse cached fingerprints for product images
      const scored = [];
      const batchSize = 16;
      const list = candidates.slice(0, 120);
      for (let i = 0; i < list.length; i += batchSize) {
        const batch = list.slice(i, i + batchSize);
        if (status && i > 0) {
          status.textContent = "Finding similar products… (" + Math.min(i, list.length) + "/" + list.length + ")";
        }
        const parts = await Promise.all(batch.map(async (prod) => {
          const url = (prod.imageUrls && prod.imageUrls.find(function (u) {
            return typeof u === "string" && (u.indexOf("https://") === 0 || u.indexOf("/uploads/") === 0);
          })) || (prod.imageUrls && prod.imageUrls[0]) || prod.image || "";
          if (!url) return null;
          const feat = await extractVisualFingerprint(url);
          if (!feat) return null;
          return { prod: prod, dist: fingerprintDistance(queryFeat, feat) };
        }));
        parts.forEach(function (row) { if (row) scored.push(row); });
      }
      scored.sort(function (a, b) { return a.dist - b.dist; });

      // Relevance threshold: only keep genuinely close matches
      const TIGHT = 55;
      const NEAR = 85;
      let matches = scored.filter(function (s) { return s.dist < TIGHT; }).map(function (s) { return s.prod; });
      if (!matches.length) {
        matches = scored.filter(function (s) { return s.dist < NEAR; }).map(function (s) { return s.prod; });
      }
      // Cap results — never pad with unrelated products
      matches = matches.slice(0, 16);

      setScanAnimating(false);
      renderVisualResults(matches);
      if (status) {
        status.textContent = matches.length
          ? ("Found " + matches.length + " visually similar product" + (matches.length === 1 ? "" : "s"))
          : "We couldn't find close visual matches. Try another image.";
      }
    } catch (err) {
      setScanAnimating(false);
      if (status) status.textContent = (err && err.message) || "Visual search failed. Please try again.";
      if (results) {
        results.innerHTML = '<p class="small text-muted px-2">Search failed. Check your connection and try again.</p>';
      }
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
      id: id,
      name: p.title || p.name || "Product",
      price: Math.round(priceKobo / 100),
      oldPrice: oldKobo && oldKobo > priceKobo ? Math.round(oldKobo / 100) : null,
      image: img,
      variants: variants,
      badge: p.badge || "",
      salePct: salePct,
      category: p.category || "",
      colourImages: p.colourImages || p.colorImages || {},
    };
  }

  function renderVisualResults(products) {
    const grid = document.getElementById("visualSearchResults");
    if (!grid) return;
    grid.classList.add("product-grid", "visual-search-results");
    grid.replaceChildren();
    if (!products || !products.length) {
      grid.innerHTML = '<p class="small text-muted px-2 py-3 text-center">We couldn\'t find close visual matches. Try another image.</p>';
      return;
    }
    // Full storefront product cards (image, title, price, discount, wishlist)
    const cards = products.map(mapApiProductToCard);
    grid.innerHTML = cards.map(productCardHTML).join("");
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


  function initProductGallerySwipe(images) {
    const main = document.getElementById("productMainImage");
    if (!main || !images || images.length < 2) return;
    let viewport = document.getElementById("productGalleryViewport");
    if (!viewport) {
      viewport = document.createElement("div");
      viewport.id = "productGalleryViewport";
      viewport.className = "pdp-gallery-viewport";
      const parent = main.parentElement;
      if (!parent) return;
      parent.insertBefore(viewport, main);
      main.remove();
    }
    const track = document.createElement("div");
    track.className = "pdp-gallery-track";
    images.forEach((src) => {
      const slide = document.createElement("div");
      slide.className = "pdp-gallery-slide";
      const img = document.createElement("img");
      img.src = src;
      img.alt = "";
      slide.appendChild(img);
      track.appendChild(slide);
    });
    viewport.replaceChildren(track);
    let index = 0;
    const counter = document.getElementById("productImageCounter") || document.querySelector(".image-counter, .pdp-image-counter");
    const update = () => {
      track.style.transform = "translateX(" + (-index * 100) + "%)";
      if (counter) counter.textContent = (index + 1) + "/" + images.length;
    };
    update();
    let startX = 0, dx = 0, dragging = false;
    const onStart = (x) => { startX = x; dx = 0; dragging = true; track.classList.add("is-dragging"); };
    const onMove = (x) => {
      if (!dragging) return;
      dx = x - startX;
      const pct = (dx / viewport.clientWidth) * 100;
      track.style.transform = "translateX(" + (-index * 100 + pct) + "%)";
    };
    const onEnd = () => {
      if (!dragging) return;
      dragging = false;
      track.classList.remove("is-dragging");
      if (dx < -40 && index < images.length - 1) index += 1;
      else if (dx > 40 && index > 0) index -= 1;
      update();
    };
    viewport.addEventListener("touchstart", (e) => onStart(e.changedTouches[0].clientX), { passive: true });
    viewport.addEventListener("touchmove", (e) => onMove(e.changedTouches[0].clientX), { passive: true });
    viewport.addEventListener("touchend", onEnd, { passive: true });
    let mouseDown = false;
    viewport.addEventListener("mousedown", (e) => { mouseDown = true; onStart(e.clientX); });
    window.addEventListener("mouseup", () => { if (mouseDown) { mouseDown = false; onEnd(); } });
    window.addEventListener("mousemove", (e) => { if (mouseDown) onMove(e.clientX); });
  }

  function start() {
    init();
    initDrawer();
    initSearchAndFilter();
    initInfiniteScroll();
    initCameraSearch();
    initCampaignBanner();
    loadStorefrontCategories();
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start, { once: true });
  } else {
    start();
  }
})();
