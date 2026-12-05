/**
 * ShopiLots API client – talks to Node/Express backend
 */
(function (global) {
  "use strict";

  function getApiBase() {
    const location = global.location;
    const hostname = location && location.hostname;
    const isLocalhost =
      hostname && ["localhost", "127.0.0.1", "[::1]"].includes(hostname);

    if (global.SHOPILOTS_API_BASE) {
      return String(global.SHOPILOTS_API_BASE).replace(/\/+$/, "");
    }
    if (isLocalhost) {
      const protocol = location.protocol === "https:" ? "https:" : "http:";
      return protocol + "//" + hostname + ":4100";
    }

    try {
      const configured = typeof localStorage !== "undefined" &&
        localStorage.getItem("shopilots_api_base");
      if (configured) return String(configured).replace(/\/+$/, "");
    } catch (error) {
      console.warn("Could not read the configured ShopiLots API URL.", error);
    }
    return "https://shipolotback.onrender.com";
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
  const currencyReady = request("/api/locale")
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

  function formatNaira(amount) {
    return new Intl.NumberFormat(undefined, {
      style: "currency",
      currency: currencyState.currency,
      maximumFractionDigits: 2,
    }).format((Number(amount) || 0) * currencyState.rate);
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
    formatNaira,

    // Auth
    register: (body) => request("/api/auth/register", { method: "POST", body }),
    login: (body) => request("/api/auth/login", { method: "POST", body }),
    me: () => request("/api/auth/me"),
    updateProfile: (body) => request("/api/auth/profile", { method: "PATCH", body }),
    addAddress: (body) => request("/api/auth/addresses", { method: "POST", body }),
    changePassword: (body) => request("/api/auth/password", { method: "PATCH", body }),

    // Products
    getProducts: (params = {}) => {
      const q = new URLSearchParams(params).toString();
      return request("/api/products" + (q ? "?" + q : ""));
    },
    getProduct: (id) => request("/api/products/" + encodeURIComponent(id)),

    // Cart / checkout
    validateCart: (items) =>
      request("/api/cart/validate", { method: "POST", body: { items } }),
    checkout: (body) => request("/api/checkout", { method: "POST", body }),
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
        "</span>" +
        '<span class="preloader-label">Loading ShopiLots</span>';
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
      const labelEl = preloader.querySelector(".preloader-label");
      if (labelEl && label) labelEl.textContent = label;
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

    // Initial page load: show while parsing, hide as soon as DOM is ready
    showPreloader("Loading ShopiLots");
    function hideInitial() {
      forceHidePreloader();
    }
    if (doc.readyState === "complete" || doc.readyState === "interactive") {
      global.requestAnimationFrame(hideInitial);
    } else {
      doc.addEventListener("DOMContentLoaded", hideInitial, { once: true });
    }
    global.addEventListener("load", hideInitial, { once: true });
    // Safety only — not a designed wait
    global.setTimeout(hideInitial, 2500);

    // Show on internal navigation (same-origin page links)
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
        global.setTimeout(forceHidePreloader, 8000);
      },
      true
    );

    // Expose for catalog / product loading without covering every tiny request
    api.showPreloader = showPreloader;
    api.hidePreloader = hidePreloader;
    api.forceHidePreloader = forceHidePreloader;

    doc.querySelectorAll('input[type="password"]').forEach((input) => {
      let wrapper = input.parentElement;
      if (!wrapper || !wrapper.classList.contains("password-field")) {
        wrapper = doc.createElement("div");
        wrapper.className = "password-field";
        input.parentNode.insertBefore(wrapper, input);
        wrapper.appendChild(input);
      }

      if (!wrapper.querySelector(".password-toggle")) {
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
        wrapper.appendChild(toggle);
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
