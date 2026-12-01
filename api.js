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

    const res = await fetch(API_BASE + path, {
      ...options,
      credentials: "include",
      headers,
      body:
        options.body && !(options.body instanceof FormData) && typeof options.body === "object"
          ? JSON.stringify(options.body)
          : options.body,
    });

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
    adminImport: (body) => request("/api/admin/import", { method: "POST", body }),
    adminOrders: (status) =>
      request("/api/admin/orders" + (status ? "?status=" + encodeURIComponent(status) : "")),
    adminRetryCjOrder: (id) =>
      request("/api/admin/orders/" + encodeURIComponent(id) + "/cj-retry", { method: "POST" }),
    adminCustomers: () => request("/api/admin/customers"),
    adminTestCjConnection: () =>
      request("/api/admin/suppliers/cj/test", { method: "POST" }),
    adminPreviewImport: (body) =>
      request("/api/admin/import/preview", { method: "POST", body }),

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
})(typeof window !== "undefined" ? window : global);
