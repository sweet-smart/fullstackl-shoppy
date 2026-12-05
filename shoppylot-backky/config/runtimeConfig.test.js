const assert = require("node:assert/strict");
const { test } = require("node:test");
const {
  resolveClientUrl,
  resolveFrontendPath,
  resolvePort,
} = require("./runtimeConfig");

test("hosted frontend defaults to the backend checkout root", () => {
  assert.equal(
    resolveFrontendPath({ RENDER: "true" }, "/opt/render/project"),
    "/opt/render/project"
  );
});

test("local frontend defaults to the parent workspace and supports overrides", () => {
  assert.equal(resolveFrontendPath({}, "/workspace/backend"), "/workspace");
  assert.equal(
    resolveFrontendPath(
      { FRONTEND_PATH: "/srv/storefront" },
      "/workspace/backend"
    ),
    "/srv/storefront"
  );
});

test("Render honors the platform port and public URL", () => {
  const env = {
    PORT: "4000",
    SHOPILOTS_PORT: "4100",
    RENDER_EXTERNAL_URL: "https://shopilots.onrender.com",
    CLIENT_URL: "http://127.0.0.1:5500,http://localhost:5500",
  };
  const port = resolvePort(env);

  assert.equal(port, "4000");
  assert.equal(resolveClientUrl(env, port), "https://shopilots.onrender.com");
});

test("local port conflict uses 4100 and a local URL list is normalized", () => {
  const env = {
    PORT: "4000",
    CLIENT_URL: "http://localhost:4000,http://127.0.0.1:4000",
  };
  const port = resolvePort(env);

  assert.equal(port, 4100);
  assert.equal(resolveClientUrl(env, port), "http://localhost:4100");
});

test("hosted deployments reject ambiguous URLs without a platform URL fallback", () => {
  const env = {
    NODE_ENV: "production",
    PORT: "4000",
    CLIENT_URL: "https://shop.example,http://localhost:5500",
  };

  assert.throws(
    () => resolveClientUrl(env, resolvePort(env)),
    /single public URL/
  );
});
