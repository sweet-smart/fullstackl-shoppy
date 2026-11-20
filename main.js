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
      (i) => i.id === product.id && i.size === product.size && i.color === product.color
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
        image: addBtn.dataset.image || "",
        size: addBtn.dataset.size || "",
        color: addBtn.dataset.color || "",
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
        const item = cart.find((i) => i.id === cartItem.dataset.cartId);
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
    updateCartBadge();
    initCountdowns();

    // Mark wishlist hearts that are already saved
    const list = getWishlist();
    document.querySelectorAll("[data-wishlist]").forEach((btn) => {
      const id = btn.dataset.id;
      if (id && list.includes(id)) btn.classList.add("active");
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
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
})();
  // ---------- Product catalog (for search) ----------
  // Simulates products imported from AliExpress, Alibaba, CJ
  const PRODUCT_CATALOG = [
    { id: "p1", name: "Women's Elegant Dress", price: 9800, supplier: "AliExpress", category: "Women", img: "https://images.unsplash.com/photo-1595777457583-95e059d581b8?w=100&h=100&fit=crop" },
    { id: "p2", name: "Men's Casual Sneakers", price: 12100, supplier: "CJ Dropshipping", category: "Shoes", img: "https://images.unsplash.com/photo-1542291026-7eec264c27ff?w=100&h=100&fit=crop" },
    { id: "p3", name: "Smart Watch Series X", price: 14400, supplier: "Alibaba", category: "Tech", img: "https://images.unsplash.com/photo-1523275335684-37898b6baf30?w=100&h=100&fit=crop" },
    { id: "p4", name: "Luxury Handbag", price: 16700, supplier: "AliExpress", category: "Bags", img: "https://images.unsplash.com/photo-1584917865442-de89df76afd3?w=100&h=100&fit=crop" },
    { id: "p5", name: "Wireless Earbuds Pro", price: 19000, supplier: "CJ Dropshipping", category: "Tech", img: "https://images.unsplash.com/photo-1590658268037-6bf12165a8df?w=100&h=100&fit=crop" },
    { id: "p6", name: "Sunglasses Classic", price: 8500, supplier: "Alibaba", category: "Accessories", img: "https://images.unsplash.com/photo-1572635196237-14b3f281503f?w=100&h=100&fit=crop" },
    { id: "p7", name: "Men's Basic Tee", price: 7200, supplier: "AliExpress", category: "Men", img: "https://images.unsplash.com/photo-1521572163474-6864f9cf17ab?w=100&h=100&fit=crop" },
    { id: "p8", name: "Kids Sneakers", price: 11500, supplier: "CJ Dropshipping", category: "Kids", img: "https://images.unsplash.com/photo-1560343090-f0409e92791a?w=100&h=100&fit=crop" },
    { id: "f1", name: "Wireless Earbuds", price: 7500, supplier: "AliExpress", category: "Tech", img: "https://picsum.photos/seed/f1/100/100" },
    { id: "f2", name: "Smart Watch Band", price: 9600, supplier: "Alibaba", category: "Tech", img: "https://picsum.photos/seed/f2/100/100" },
    { id: "f3", name: "LED Strip Lights", price: 11700, supplier: "AliExpress", category: "Home", img: "https://picsum.photos/seed/f3/100/100" },
    { id: "f4", name: "Portable Blender", price: 13800, supplier: "CJ Dropshipping", category: "Home", img: "https://picsum.photos/seed/f4/100/100" },
    { id: "na1", name: "Summer Crop Top", price: 5900, supplier: "AliExpress", category: "Women", img: "https://picsum.photos/seed/na1/100/100" },
    { id: "na2", name: "Kids Denim Set", price: 7300, supplier: "CJ Dropshipping", category: "Kids", img: "https://picsum.photos/seed/na2/100/100" },
    { id: "na3", name: "Bluetooth Speaker Mini", price: 8700, supplier: "Alibaba", category: "Tech", img: "https://picsum.photos/seed/na3/100/100" },
    { id: "na4", name: "Canvas Tote Bag", price: 10100, supplier: "AliExpress", category: "Bags", img: "https://picsum.photos/seed/na4/100/100" },
    { id: "na5", name: "Sports Running Shoes", price: 11500, supplier: "CJ Dropshipping", category: "Shoes", img: "https://picsum.photos/seed/na5/100/100" },
    { id: "na6", name: "Phone Holder Car Mount", price: 12900, supplier: "AliExpress", category: "Tech", img: "https://picsum.photos/seed/na6/100/100" },
    { id: "bs1", name: "Women's Elegant Dress", price: 12500, supplier: "AliExpress", category: "Women", img: "https://picsum.photos/seed/bs1/100/100" },
    { id: "bs2", name: "Men's Sneakers", price: 18900, supplier: "CJ Dropshipping", category: "Shoes", img: "https://picsum.photos/seed/bs2/100/100" },
    { id: "bs3", name: "Smart Watch", price: 22500, supplier: "Alibaba", category: "Tech", img: "https://picsum.photos/seed/bs3/100/100" },

    { id: "s1", name: "Floral Summer Dress", price: 6500, supplier: "AliExpress", category: "Women", img: "https://picsum.photos/seed/s1/100/100" },
    { id: "s2", name: "Men's Polo Shirt", price: 8200, supplier: "CJ Dropshipping", category: "Men", img: "https://picsum.photos/seed/s2/100/100" },
    { id: "s3", name: "Kids Hoodie Set", price: 9900, supplier: "AliExpress", category: "Kids", img: "https://picsum.photos/seed/s3/100/100" },
    { id: "s4", name: "USB-C Fast Charger", price: 11600, supplier: "Alibaba", category: "Tech", img: "https://picsum.photos/seed/s4/100/100" },
    { id: "s5", name: "Desk Organizer", price: 13300, supplier: "CJ Dropshipping", category: "Home", img: "https://picsum.photos/seed/s5/100/100" },
    { id: "s6", name: "Midi Skirt", price: 15000, supplier: "AliExpress", category: "Women", img: "https://picsum.photos/seed/s6/100/100" },
    { id: "s7", name: "Cargo Pants", price: 16700, supplier: "Alibaba", category: "Men", img: "https://picsum.photos/seed/s7/100/100" },
    { id: "s8", name: "Bluetooth Neckband", price: 18400, supplier: "CJ Dropshipping", category: "Tech", img: "https://picsum.photos/seed/s8/100/100" },
    { id: "s9", name: "LED Desk Lamp", price: 20100, supplier: "AliExpress", category: "Home", img: "https://picsum.photos/seed/s9/100/100" },
    { id: "s10", name: "Crossbody Bag", price: 21800, supplier: "Alibaba", category: "Bags", img: "https://picsum.photos/seed/s10/100/100" },

  ];

  function searchProducts(query) {
    const q = (query || "").trim().toLowerCase();
    if (!q) return [];
    return PRODUCT_CATALOG.filter((p) => {
      return (
        p.name.toLowerCase().includes(q) ||
        p.supplier.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        String(p.price).includes(q)
      );
    }).slice(0, 8);
  }

  function formatPrice(n) {
    return "NGN " + Number(n).toLocaleString("en-NG");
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
    if (!results.length) {
      drop.innerHTML = '<div class="search-empty">No products found. Try another keyword.</div>';
      drop.classList.add("open");
      return;
    }
    drop.innerHTML = results
      .map(
        (p) => `
      <a href="${getProductPath(p.id)}" class="search-item">
        <img src="${p.img}" alt="" width="40" height="40" loading="lazy" />
        <div>
          <div class="search-item-title">${p.name}</div>
          <div class="search-item-meta">${p.supplier} · ${formatPrice(p.price)}</div>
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
    const q = (params.get("q") || params.get("cat") || "").trim().toLowerCase();
    if (!q) return;

    // Fill search inputs with query
    document.querySelectorAll(".search-bar input").forEach((inp) => {
      if (params.get("q")) inp.value = params.get("q");
    });

    // Filter visible product cards
    const cards = document.querySelectorAll(".product-card, .ranked-item");
    if (!cards.length) return;

    let visible = 0;
    cards.forEach((card) => {
      const title = (card.querySelector(".product-title, h4, h3") || {}).textContent || "";
      const supplier = (card.querySelector("small") || {}).textContent || "";
      const text = (title + " " + supplier).toLowerCase();
      const match = text.includes(q) || q.split(" ").every((w) => text.includes(w));
      card.style.display = match ? "" : "none";
      if (match) visible++;
    });

    // Show result count if possible
    let banner = document.querySelector("[data-search-result]");
    if (!banner) {
      const grid = document.querySelector(".product-grid");
      if (grid) {
        banner = document.createElement("p");
        banner.setAttribute("data-search-result", "1");
        banner.className = "text-muted mb-3";
        grid.parentElement.insertBefore(banner, grid);
      }
    }
    if (banner) {
      banner.textContent = visible
        ? `Showing ${visible} result(s) for “${params.get("q") || params.get("cat")}”`
        : `No products matched “${params.get("q") || params.get("cat")}”. Try another search.`;
    }
  }

  // Hook into existing init
  const _prevInit = typeof init === "function" ? init : null;
  // Re-run search init after DOM ready
  function initSearchAndFilter() {
    initSearch();
    initShopFilter();
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initSearchAndFilter);
  } else {
    initSearchAndFilter();
  }

  window.ShopiLots = window.ShopiLots || {};
  window.ShopiLots.searchProducts = searchProducts;
  window.ShopiLots.PRODUCT_CATALOG = PRODUCT_CATALOG;
