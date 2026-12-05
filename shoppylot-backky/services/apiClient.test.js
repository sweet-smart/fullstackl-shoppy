const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { test } = require("node:test");

const apiSource = fs.readFileSync(path.resolve(__dirname, "../../api.js"), "utf8");

test("local storefront preview sends catalog requests to the Express API port", async () => {
  const requests = [];
  const window = {
    location: { hostname: "localhost", port: "5500", protocol: "http:" },
  };
  const context = {
    window,
    localStorage: {
      getItem: () => null,
      setItem() {},
      removeItem() {},
    },
    FormData: class FormData {},
    URLSearchParams,
    fetch: async (url, options) => {
      requests.push({ url: String(url), method: options.method || "GET" });
      return {
        ok: true,
        status: 200,
        statusText: "OK",
        text: async () => JSON.stringify({ currency: "NGN", rate: 1, items: [], page: 1, pages: 1 }),
      };
    },
    console: { error() {}, warn() {} },
  };

  vm.runInNewContext(apiSource, context, { filename: "api.js" });
  assert.equal(window.ShopiLotsAPI.base, "http://localhost:4100");

  await window.ShopiLotsAPI.currencyReady;
  await window.ShopiLotsAPI.getProducts({ page: 1 });
  await window.ShopiLotsAPI.adminTestCjConnection();
  assert.ok(requests.some((request) =>
    request.url === "http://localhost:4100/api/products?page=1"
  ));
  assert.ok(requests.some((request) =>
    request.url === "http://localhost:4100/api/admin/suppliers/cj/test" &&
    request.method === "POST"
  ));
});

test("production storefront uses the Render API by default", () => {
  const window = {
    location: { hostname: "shopilots.example", port: "", protocol: "https:" },
  };
  const context = {
    window,
    localStorage: {
      getItem: () => null,
      setItem() {},
      removeItem() {},
    },
    FormData: class FormData {},
    URLSearchParams,
    fetch: async () => ({
      ok: true,
      status: 200,
      statusText: "OK",
      text: async () => JSON.stringify({ currency: "NGN", rate: 1 }),
    }),
    console: { error() {}, warn() {} },
  };

  vm.runInNewContext(apiSource, context, { filename: "api.js" });
  assert.equal(window.ShopiLotsAPI.base, "https://shipolotback.onrender.com");
});

test("API requests report a clear error when the request timeout expires", async () => {
  const window = {
    AbortController,
    setTimeout,
    clearTimeout,
    addEventListener() {},
    location: { hostname: "shopilots.example", port: "", protocol: "https:" },
  };
  const context = {
    window,
    localStorage: {
      getItem: () => null,
      setItem() {},
      removeItem() {},
    },
    FormData: class FormData {},
    URLSearchParams,
    fetch: (url, options) => {
      if (String(url).endsWith("/api/locale")) {
        return Promise.resolve({
          ok: true,
          status: 200,
          statusText: "OK",
          text: async () => JSON.stringify({ currency: "NGN", rate: 1 }),
        });
      }
      return new Promise((_resolve, reject) => {
        options.signal.addEventListener("abort", () => {
          reject(new DOMException("Aborted", "AbortError"));
        });
      });
    },
    console: { error() {}, warn() {} },
  };

  vm.runInNewContext(apiSource, context, { filename: "api.js" });
  await assert.rejects(
    window.ShopiLotsAPI.request("/api/test", { timeoutMs: 10 }),
    /API request timed out/
  );
});

test("VS Code Live Server pages redirect to the Express-served frontend", () => {
  const window = {
    location: {
      hostname: "127.0.0.1",
      port: "5500",
      protocol: "http:",
      pathname: "/pages/cart.html",
      search: "?next=checkout",
      hash: "",
      replace(url) {
        this.redirectedTo = url;
      },
    },
  };
  const context = {
    window,
    localStorage: { getItem: () => null },
    console: { error() {}, warn() {} },
  };

  vm.runInNewContext(apiSource, context, { filename: "api.js" });
  assert.equal(
    window.location.redirectedTo,
    "http://127.0.0.1:4100/pages/cart.html?next=checkout"
  );
});
