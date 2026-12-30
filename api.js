/**
 * ShopiLots API client – talks to Node/Express backend
 */
(function (global) {
  "use strict";

  
function getApiBase() {
  const location = global.location;
  const hostname = location && location.hostname;

  // Allow an explicit API URL override.
  if (global.SHOPILOTS_API_BASE) {
    return String(global.SHOPILOTS_API_BASE).replace(/\/+$/, "");
  }

  // Local development.
  if (hostname && ["localhost", "127.0.0.1", "[::1]"].includes(hostname)) {
    const protocol = location.protocol === "https:" ? "https:" : "http:";
    return protocol + "//" + hostname + ":4100";
  }

  // Production backend on Render.
  return "https://fullstackl-shoppy.onrender.com";
}


  const API_BASE = getApiBase();
  const pageLocation = global.location;
  if (
    pageLocation &&
    ["localhost", "127.0.0.1", "[::1]"].includes(pageLocation.hostname) &&
    pageLocation.port !== "4100" &&
    typeof pageLocation.replace === "function"
  ) {
    pageLocation.replace(
      API_BASE + pageLocation.pathname + pageLocation.search + pageLocation.hash
    );
    return;
  }

  const TOKEN_KEY = "shopilots_token";
  const USER_KEY = "shopilots_user";

  function getToken() {
    try {
      return localStorage.getItem(TOKEN_KEY) || "";
    } catch {
      return "";
    }
  }

  function setAuth(token, user) {
    localStorage.setItem(TOKEN_KEY, token || "");
    if (user) localStorage.setItem(USER_KEY, JSON.stringify(user));
  }

  function clearAuth() {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
  }

  async function logout() {
    await request("/api/auth/logout", { method: "POST" });
    clearAuth();
  }

  function getUser() {
    try {
      return JSON.parse(localStorage.getItem(USER_KEY) || "null");
    } catch {
      return null;
    }
  }

  async function request(path, options = {}) {
    const headers = Object.assign(
      { Accept: "application/json" },
      options.headers || {}
    );
    if (!(options.body instanceof FormData)) {
      headers["Content-Type"] = headers["Content-Type"] || "application/json";
    }
    const token = getToken();
    if (token) headers.Authorization = "Bearer " + token;
    const timeoutMs = Number(options.timeoutMs) > 0 ? Number(options.timeoutMs) : 30000;
    const requestOptions = { ...options };
    delete requestOptions.timeoutMs;
    const controller = typeof global.AbortController === "function"
      ? new global.AbortController()
      : null;
    const externalSignal = options.signal;
    const abortFromExternalSignal = () => controller?.abort();
    if (controller && externalSignal) {
      if (externalSignal.aborted) controller.abort();
      else externalSignal.addEventListener("abort", abortFromExternalSignal, { once: true });
    }
    const timeoutId = controller
      ? global.setTimeout(() => controller.abort(), timeoutMs)
      : null;

    let res;
    try {
      res = await fetch(API_BASE + path, {
        ...requestOptions,
        credentials: "include",
        headers,
        signal: controller ? controller.signal : options.signal,
        body:
          options.body && !(options.body instanceof FormData) && typeof options.body === "object"
            ? JSON.stringify(options.body)
            : options.body,
      });
    } catch (error) {
      if (controller && controller.signal.aborted && !options.signal?.aborted) {
        throw new Error("The API request timed out. Please try again.");
      }
      throw error;
    } finally {
      if (timeoutId !== null) global.clearTimeout(timeoutId);
      if (controller && externalSignal) {
        externalSignal.removeEventListener("abort", abortFromExternalSignal);
      }
    }

    let data = null;
    const text = await res.text();
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = { error: text || res.statusText };
    }

    if (!res.ok) {
      const err = new Error((data && data.error) || res.statusText || "Request failed");
      err.status = res.status;
      err.data = data;
      throw err;
    }
    return data;
  }

  const currencyState = {
    country: "NG",
    currency: "NGN",
    rate: 1,
    error: "",
  };
  const localeLoaded = request("/api/locale")
    .then(function (result) {
      if (!result || !/^[A-Z]{3}$/.test(result.currency) ||
          !Number.isFinite(Number(result.rate)) || Number(result.rate) <= 0) {
        throw new Error("The currency service returned invalid data.");
      }
      currencyState.country = result.country || "NG";
      currencyState.currency = result.currency;
      currencyState.rate = Number(result.rate);
    })
    .catch(function (error) {
      currencyState.error = error.message || "Could not determine your currency.";
      console.error("Currency localization failed:", currencyState.error);
    });

  const currencyReady = localeLoaded.then(async function () {
    let preferred = null;
    try { preferred = localStorage.getItem("shopilots_currency"); } catch (_) {}
    if (preferred && DISPLAY_CURRENCIES.includes(preferred)) await setDisplayCurrency(preferred);
  });

  function formatNaira(amount) {
    return new Intl.NumberFormat(undefined, {
      style: "currency",
      currency: currencyState.currency,
      maximumFractionDigits: currencyState.currency === "NGN" ? 0 : 2,
    }).format((Number(amount) || 0) * currencyState.rate);
  }

  const DISPLAY_CURRENCIES = [
    "NGN", "USD", "EUR", "GBP", "GHS", "ZAR", "CNY", "CAD", "AUD", "AED", "INR", "JPY",
  ];

  function notifyCurrencyChanged() {
    try {
      document.dispatchEvent(new CustomEvent("shopilots:currency", {
        detail: { currency: currencyState.currency, rate: currencyState.rate },
      }));
    } catch (_) {}
    // Sync all currency selects
    document.querySelectorAll("[data-currency-select]").forEach((el) => {
      if (el.value !== currencyState.currency) el.value = currencyState.currency;
    });
    if (window.ShopiLots && typeof window.ShopiLots.renderProductGrids === "function") {
      window.ShopiLots.renderProductGrids();
    }
    const priceEl = document.getElementById("productPrice");
    if (priceEl && priceEl.dataset.naira != null) {
      priceEl.textContent = formatNaira(Number(priceEl.dataset.naira));
    }
    const oldEl = document.getElementById("productOldPrice");
    if (oldEl && oldEl.dataset.naira != null) {
      oldEl.textContent = formatNaira(Number(oldEl.dataset.naira));
    }
    // Product detail pages keep variant, shipping and option-sheet values in
    // their original NGN base amounts and redraw them through the same formatter.
    if (typeof window.__shopilotsRefreshProductCurrency === "function") {
      window.__shopilotsRefreshProductCurrency();
    }
    if (typeof window.recalcCartTotals === "function") {
      window.recalcCartTotals();
    }
    // Generic opt-in for customer-facing amounts rendered from NGN base values.
    document.querySelectorAll("[data-currency-amount]").forEach((el) => {
      const amount = Number(el.dataset.currencyAmount);
      if (Number.isFinite(amount)) el.textContent = formatNaira(amount);
    });
  }

  // Display currency preference (does not change stored NGN prices or Paystack settlement)
  async function setDisplayCurrency(code) {
    const currency = String(code || "NGN").toUpperCase();
    if (!DISPLAY_CURRENCIES.includes(currency)) {
      throw new Error("Unsupported currency");
    }
    try {
      localStorage.setItem("shopilots_currency", currency);
    } catch (_) {}

    if (currency === "NGN") {
      currencyState.currency = "NGN";
      currencyState.rate = 1;
      currencyState.error = "";
      notifyCurrencyChanged();
      return currencyState;
    }

    try {
      const result = await request("/api/locale/currency/" + encodeURIComponent(currency));
      if (!result || !Number.isFinite(Number(result.rate)) || Number(result.rate) <= 0) {
        throw new Error("Invalid rate");
      }
      currencyState.currency = result.currency || currency;
      currencyState.rate = Number(result.rate);
      currencyState.error = "";
    } catch (error) {
      console.warn("Currency conversion failed, keeping NGN.", error);
      currencyState.currency = "NGN";
      currencyState.rate = 1;
      currencyState.error = error.message || "Could not load exchange rate.";
    }
    notifyCurrencyChanged();
    return currencyState;
  }

  function currencySelectHtml(id) {
    return (
      '<select id="' + (id || "currencySelect") + '" data-currency-select class="form-select form-select-sm currency-select" aria-label="Currency">' +
      DISPLAY_CURRENCIES.map(function (c) {
        return '<option value="' + c + '">' + c + "</option>";
      }).join("") +
      "</select>"
    );
  }

  function bindCurrencySelect(el) {
    if (!el || el.dataset.currencyBound) return;
    el.dataset.currencyBound = "1";
    el.value = currencyState.currency;
    el.addEventListener("change", function () {
      setDisplayCurrency(el.value).catch(function () {});
    });
  }

  function injectCurrencyControls() {
    const actions = document.querySelector(".header-actions");
    if (actions) {
      // Remove accidental duplicates in the header (keep a single select)
      const existing = actions.querySelectorAll("[data-currency-select]");
      if (existing.length > 1) {
        existing.forEach((el, i) => {
          if (i > 0) el.closest(".currency-select-wrap")?.remove() || el.remove();
        });
      }
      if (!actions.querySelector("[data-currency-select]")) {
        const wrap = document.createElement("div");
        wrap.className = "currency-select-wrap";
        wrap.innerHTML = currencySelectHtml("currencySelectHeader");
        actions.insertBefore(wrap, actions.firstChild);
      }
    }
    document.querySelectorAll("[data-currency-select]").forEach(bindCurrencySelect);
  }

  // Restore preferred currency after locale loads (manual choice overrides geo)
  currencyReady.then(function () {
    injectCurrencyControls();
  });

  // Also inject on DOM ready if currency already resolved
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", function () {
      currencyReady.then(injectCurrencyControls);
    });
  } else {
    currencyReady.then(injectCurrencyControls);
  }

  const api = {
    base: API_BASE,
    request,
    getToken,
    getUser,
    setAuth,
    clearAuth,
    logout,
    isLoggedIn: () => !!getToken(),
    isAdmin: () => {
      const u = getUser();
      return u && u.role === "admin";
    },
    currency: currencyState,
    currencyReady,
    // formatNaira is retained as a backwards-compatible alias. Both names
    // always read the one shared display-currency state above.
    formatNaira,
    formatMoney: formatNaira,
    setDisplayCurrency,
    DISPLAY_CURRENCIES,
    injectCurrencyControls,

    // Auth
    register: (body) => request("/api/auth/register", { method: "POST", body }),
    verifyEmail: (code) =>
      request("/api/auth/verify-email", { method: "POST", body: { code } }),
    resendVerification: () =>
      request("/api/auth/resend-verification", { method: "POST", body: {} }),
    forgotPassword: (email) =>
      request("/api/auth/forgot-password", { method: "POST", body: { email } }),
    resetPassword: (body) =>
      request("/api/auth/reset-password", { method: "POST", body }),

    login: (body) => request("/api/auth/login", { method: "POST", body }),
    verify2FALogin: (body) =>
      request("/api/auth/2fa/verify-login", { method: "POST", body }),
    get2FAStatus: () => request("/api/auth/2fa/status"),
    setup2FA: () => request("/api/auth/2fa/setup", { method: "POST", body: {} }),
    enable2FA: (code) =>
      request("/api/auth/2fa/enable", { method: "POST", body: { code } }),
    disable2FA: (body) =>
      request("/api/auth/2fa/disable", { method: "POST", body }),
    me: () => request("/api/auth/me"),
    updateProfile: (body) => request("/api/auth/profile", { method: "PATCH", body }),
    addAddress: (body) => request("/api/auth/addresses", { method: "POST", body }),
    changePassword: (body) => request("/api/auth/password", { method: "PATCH", body }),

    // Products
    getProducts: (params = {}) => {
      const q = new URLSearchParams(params).toString();
      return request("/api/products" + (q ? "?" + q : ""));
    },
    getProduct: (id) => request("/api/products/" + encodeURIComponent(id), { cache: "no-store" }),

    // Cart / checkout
    validateCart: (items) =>
      request("/api/cart/validate", { method: "POST", body: { items } }),
    coupons: (path, options) => request("/api/coupons" + (path || ""), options),
    quoteCoupon: (body) => request("/api/checkout/quote-coupon", { method: "POST", body }),
    track: (body) => request("/api/analytics/event", { method: "POST", body }),
    analytics: (path) => request("/api/analytics" + path),
    checkout: (body) => request("/api/checkout", { method: "POST", body: { ...body, visitorId: localStorage.getItem("shopilots_vid") || "" } }),
    // Payments
    verifyPayment: (reference) =>
      request("/api/payments/verify/" + encodeURIComponent(reference)),

    // Orders
    myOrders: () => request("/api/orders/mine"),
    trackOrder: (orderNumber) =>
      request("/api/orders/track/" + encodeURIComponent(orderNumber)),
    getOrder: (id) => request("/api/orders/" + encodeURIComponent(id)),

    // Messages
    getMessages: () => request("/api/messages"),
    getOrderMessages: (orderId) =>
      request("/api/messages/order/" + encodeURIComponent(orderId)),
    markMessageRead: (id) =>
      request("/api/messages/" + encodeURIComponent(id) + "/read", { method: "PATCH" }),
    sendMessage: (body) => request("/api/messages", { method: "POST", body }),

    // Admin
    adminDashboard: () => request("/api/admin/dashboard"),
    adminProducts: () => request("/api/admin/products"),
    adminGetProduct: (id) =>
      request("/api/admin/products/" + encodeURIComponent(id)),
    adminCreateProduct: (body) =>
      request("/api/admin/products", { method: "POST", body }),
    adminUpdateProduct: (id, body) =>
      request("/api/admin/products/" + encodeURIComponent(id), {
        method: "PATCH",
        body,
      }),
    adminDeleteProduct: (id) =>
      request("/api/admin/products/" + encodeURIComponent(id), { method: "DELETE" }),
    adminImport: (body) =>
      request("/api/admin/import", { method: "POST", body, timeoutMs: 45000 }),
    adminOrders: (status) =>
      request("/api/admin/orders" + (status ? "?status=" + encodeURIComponent(status) : "")),
    adminRetryCjOrder: (id) =>
      request("/api/admin/orders/" + encodeURIComponent(id) + "/cj-retry", { method: "POST" }),
    adminCustomers: () => request("/api/admin/customers"),
    adminTestCjConnection: () =>
      request("/api/admin/suppliers/cj/test", { method: "POST" }),
    adminPreviewImport: (body) =>
      request("/api/admin/import/preview", { method: "POST", body, timeoutMs: 45000 }),

    // Image upload (admin) – FormData with field "image"
    uploadProductImage: async (file) => {
      const fd = new FormData();
      fd.append("image", file);
      const token = getToken();
      const res = await fetch(API_BASE + "/api/upload/product-image", {
        method: "POST",
        credentials: "include",
        headers: token ? { Authorization: "Bearer " + token } : {},
        body: fd,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Upload failed");
      return data; // { url, filename, size }
    },
  };

  global.ShopiLotsAPI = api;

  // Complete Google OAuth on the storefront home page.
  (function consumeGoogleLoginToken() {
    try {
      var params = new URLSearchParams(global.location.search);
      var googleToken = params.get("google_token");
      if (!googleToken) return;
      setAuth(googleToken, null);
      request("/api/auth/me").then(function (result) {
        var user = result && (result.user || result);
        if (user) setAuth(googleToken, user);
      }).catch(function (error) {
        console.error("[ShopiLots] Google sign-in session could not be loaded:", error);
        clearAuth();
      }).finally(function () {
        params.delete("google_token");
        var clean = global.location.pathname +
          (params.toString() ? "?" + params.toString() : "") +
          global.location.hash;
        global.history.replaceState({}, "", clean);
      });
    } catch (error) {
      console.error("[ShopiLots] Google sign-in handoff failed:", error);
    }
  })();

  function initializePageExperience() {
    const doc = global.document;
    if (!doc || !doc.body) return;

    try {
      const savedTheme = global.localStorage.getItem("shopilots_theme");
      if (["pink", "purple", "blue", "teal", "orange", "rose", "white"].includes(savedTheme)) {
        doc.documentElement.setAttribute("data-theme", savedTheme);
      }
    } catch (error) {
      console.warn("Could not read the saved ShopiLots theme.", error);
    }

    const atmosphere = doc.createElement("div");
    atmosphere.className = "ambient-weather";
    atmosphere.setAttribute("aria-hidden", "true");
    atmosphere.inert = true;

    for (let index = 0; index < 9; index += 1) {
      const bag = doc.createElement("span");
      bag.className = "ambient-bag";
      bag.style.left = `${(index * 29 + 7) % 96}%`;
      bag.style.animationDelay = `${-((index * 4.7) % 28).toFixed(1)}s`;
      bag.style.animationDuration = `${23 + (index % 5) * 3}s`;
      bag.style.setProperty("--drift", `${index % 2 ? 40 : -36}px`);
      bag.style.setProperty("--spin-duration", `${3 + (index % 4) * 1.1}s`);
      const shape = doc.createElement("span");
      shape.className = "ambient-bag-shape";
      bag.appendChild(shape);
      atmosphere.appendChild(bag);
    }

    for (let index = 0; index < 13; index += 1) {
      const drop = doc.createElement("span");
      drop.className = "ambient-drop";
      drop.style.left = `${(index * 31 + 13) % 99}%`;
      drop.style.animationDelay = `${-((index * 2.3) % 12).toFixed(1)}s`;
      drop.style.animationDuration = `${8 + (index % 6) * 1.4}s`;
      drop.style.setProperty("--drift", `${index % 2 ? 18 : -16}px`);
      drop.style.setProperty("--spin-duration", `${1.6 + (index % 5) * 0.6}s`);
      const shape = doc.createElement("span");
      shape.className = "ambient-drop-shape";
      drop.appendChild(shape);
      atmosphere.appendChild(drop);
    }

    for (let index = 0; index < 5; index += 1) {
      const note = doc.createElement("span");
      note.className = "ambient-note";
      note.style.left = `${(index * 37 + 22) % 98}%`;
      note.style.animationDelay = `${-((index * 5.1) % 19).toFixed(1)}s`;
      note.style.animationDuration = `${14 + index * 2}s`;
      note.style.setProperty("--drift", `${index % 2 ? 28 : -24}px`);
      note.style.setProperty("--spin-duration", `${4 + (index % 3) * 1.4}s`);
      const shape = doc.createElement("span");
      shape.className = "ambient-note-shape";
      shape.textContent = "♪";
      note.appendChild(shape);
      atmosphere.appendChild(note);
    }

    doc.body.prepend(atmosphere);

    // Branded shopping-bag preloader (reuses ambient bag outline style).
    // Separate from the falling-bag background — never modifies ambient-weather.
    let preloader = doc.getElementById("shopilots-preloader");
    if (!preloader) {
      preloader = doc.createElement("div");
      preloader.id = "shopilots-preloader";
      preloader.setAttribute("role", "status");
      preloader.setAttribute("aria-label", "Loading ShopiLots");
      preloader.innerHTML =
        '<span class="preloader-bag" aria-hidden="true">' +
          '<span class="preloader-bag-shape"></span>' +
        "</span>";
      doc.body.prepend(preloader);
    }

    const reduceMotion = global.matchMedia?.(
      "(prefers-reduced-motion: reduce)"
    )?.matches;
    let preloaderDepth = 0;
    let hideTimer = null;

    function showPreloader(label) {
      // Still show the overlay when reduced-motion is on; CSS disables the spin.
      preloaderDepth += 1;
      if (hideTimer) {
        global.clearTimeout(hideTimer);
        hideTimer = null;
      }
      preloader.classList.toggle("is-static", !!reduceMotion);
      preloader.classList.remove("is-hidden");
      preloader.setAttribute("aria-busy", "true");
    }

    function hidePreloader() {
      preloaderDepth = Math.max(0, preloaderDepth - 1);
      if (preloaderDepth > 0) return;
      if (hideTimer) {
        global.clearTimeout(hideTimer);
        hideTimer = null;
      }
      // Hide immediately — never delay page usability
      preloader.classList.add("is-hidden");
      preloader.setAttribute("aria-busy", "false");
    }

    function forceHidePreloader() {
      preloaderDepth = 0;
      if (hideTimer) {
        global.clearTimeout(hideTimer);
        hideTimer = null;
      }
      preloader.classList.add("is-hidden");
      preloader.setAttribute("aria-busy", "false");
    }

    // Initial page load / forward navigation: short intentional preloader (~1s)
    showPreloader("Loading ShopiLots");
    function hideInitial() {
      forceHidePreloader();
    }
    global.setTimeout(hideInitial, 1000);

    // Browser back / forward (including bfcache restore): hide immediately so
    // backward navigation feels as fast as forward (~1s max, no 4–5s hang).
    global.addEventListener("pageshow", (event) => {
      if (event.persisted) {
        forceHidePreloader();
      } else {
        // Soft reload path — still keep the short hide window
        global.setTimeout(forceHidePreloader, 1000);
      }
    });

    // Show on internal navigation (same-origin page links) — forward clicks
    doc.addEventListener(
      "click",
      (event) => {
        const anchor = event.target.closest?.("a[href]");
        if (!anchor || event.defaultPrevented || event.button !== 0) return;
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        const href = anchor.getAttribute("href") || "";
        if (!href || href.startsWith("#") || href.startsWith("mailto:") || href.startsWith("tel:")) {
          return;
        }
        if (anchor.target === "_blank" || anchor.hasAttribute("download")) return;
        let url;
        try {
          url = new URL(href, global.location.href);
        } catch {
          return;
        }
        if (url.origin !== global.location.origin) return;
        if (url.pathname === global.location.pathname && url.hash) return;
        showPreloader("Loading ShopiLots");
        // Safety: never leave the overlay stuck if navigation is cancelled
        global.setTimeout(forceHidePreloader, 2000);
      },
      true
    );

    // Expose for catalog / product loading without covering every tiny request
    api.showPreloader = showPreloader;
    api.hidePreloader = hidePreloader;
    api.forceHidePreloader = forceHidePreloader;

    doc.querySelectorAll('input[type="password"]').forEach((input) => {
      // Outer field + inner wrap so the eye icon centers on the input only
      let wrapper = input.closest(".password-field");
      if (!wrapper) {
        wrapper = doc.createElement("div");
        wrapper.className = "password-field";
        input.parentNode.insertBefore(wrapper, input);
      }
      let inputWrap = wrapper.querySelector(".password-input-wrap");
      if (!inputWrap) {
        inputWrap = doc.createElement("div");
        inputWrap.className = "password-input-wrap";
        wrapper.insertBefore(inputWrap, wrapper.firstChild);
      }
      if (input.parentElement !== inputWrap) {
        inputWrap.appendChild(input);
      }

      if (!inputWrap.querySelector(".password-toggle")) {
        const toggle = doc.createElement("button");
        toggle.type = "button";
        toggle.className = "password-toggle";
        toggle.setAttribute("aria-label", "Show password");
        toggle.setAttribute("title", "Show password");
        toggle.innerHTML =
          '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">' +
          '<path d="M2.5 12s3.3-6 9.5-6 9.5 6 9.5 6-3.3 6-9.5 6-9.5-6-9.5-6Z"/>' +
          '<circle cx="12" cy="12" r="2.5"/></svg>';
        toggle.addEventListener("click", () => {
          const showing = input.type === "text";
          input.type = showing ? "password" : "text";
          toggle.setAttribute("aria-label", showing ? "Show password" : "Hide password");
          toggle.setAttribute("title", showing ? "Show password" : "Hide password");
          toggle.innerHTML = showing
            ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M2.5 12s3.3-6 9.5-6 9.5 6 9.5 6-3.3 6-9.5 6-9.5-6-9.5-6Z"/><circle cx="12" cy="12" r="2.5"/></svg>'
            : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="m3 3 18 18M10.6 6.2A10.7 10.7 0 0 1 12 6c6.2 0 9.5 6 9.5 6a16.5 16.5 0 0 1-3.1 3.7M6.2 6.2C3.8 7.8 2.5 12 2.5 12s3.3 6 9.5 6c1.1 0 2.1-.2 3-.6"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg>';
          input.focus();
        });
        inputWrap.appendChild(toggle);
      }

      const autocomplete = input.getAttribute("autocomplete");
      const form = input.closest("form");
      const isRegistrationPassword =
        autocomplete === "new-password" ||
        /register/i.test(form?.id || "") ||
        /register/i.test(global.location?.pathname || "");
      if (!isRegistrationPassword || wrapper.querySelector(".password-strength")) return;

      const strength = doc.createElement("div");
      strength.className = "password-strength";
      strength.hidden = true;
      strength.innerHTML =
        '<div class="strength-label" aria-live="polite">Password strength</div>' +
        '<div class="strength-bar" data-level="0" role="meter" aria-label="Password strength" aria-valuemin="0" aria-valuemax="4" aria-valuenow="0">' +
        "<span></span><span></span><span></span><span></span></div>";
      wrapper.appendChild(strength);

      const label = strength.querySelector(".strength-label");
      const bar = strength.querySelector(".strength-bar");
      input.addEventListener("input", () => {
        const value = input.value;
        const score = [
          value.length >= 8,
          /[a-z]/.test(value),
          /[A-Z]/.test(value),
          /[0-9]/.test(value),
          /[^A-Za-z0-9]/.test(value),
        ].filter(Boolean).length;
        const level = value.length ? Math.min(4, score) : 0;
        const labels = ["Password strength", "Weak", "Fair", "Good", "Strong"];
        strength.hidden = !value.length;
        label.textContent = labels[level];
        label.dataset.level = String(level);
        bar.dataset.level = String(level);
        bar.setAttribute("aria-valuenow", String(level));
      });
    });
  }

  if (global.document) {
    if (global.document.readyState === "loading") {
      global.document.addEventListener("DOMContentLoaded", initializePageExperience, { once: true });
    } else {
      initializePageExperience();
    }
  }
})(typeof window !== "undefined" ? window : global);

// Visitor tracking (storefront only)
(function () { var s = document.createElement("script"); s.src = "/tracker.js"; s.defer = true; document.head.appendChild(s); })();
