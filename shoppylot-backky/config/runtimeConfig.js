const fs = require("node:fs");
const path = require("node:path");

function isHosted(env) {
  return env.NODE_ENV === "production" ||
    env.RENDER === "true" ||
    Boolean(env.RENDER_EXTERNAL_URL || env.RENDER_SERVICE_ID);
}

function looksLikeFrontendRoot(dir) {
  try {
    if (!dir || !fs.existsSync(dir)) return false;
    const hasIndex = fs.existsSync(path.join(dir, "index.html"));
    const hasAdminPages =
      fs.existsSync(path.join(dir, "admin", "pages")) ||
      fs.existsSync(path.join(dir, "pages"));
    return hasIndex || hasAdminPages;
  } catch {
    return false;
  }
}

/**
 * Resolve where the static frontend lives relative to the backend.
 * Tries FRONTEND_PATH first, then common deploy layouts so /pages/* does not 404.
 */
function resolveFrontendPath(env, backendDirectory) {
  const candidates = [];
  if (env.FRONTEND_PATH) {
    candidates.push(path.resolve(backendDirectory, env.FRONTEND_PATH));
  }
  // Common layouts:
  // 1) frontend files next to app.js (Render mono-folder)
  candidates.push(path.resolve(backendDirectory, "."));
  // 2) repo root is parent of shoppylot-backky
  candidates.push(path.resolve(backendDirectory, ".."));
  // 3) nested shoppylot/ parent
  candidates.push(path.resolve(backendDirectory, "../.."));
  // 4) frontend copied into backend/public
  candidates.push(path.resolve(backendDirectory, "public"));

  const found = candidates.filter(looksLikeFrontendRoot);
  // An explicit FRONTEND_PATH wins. Otherwise prefer the folder with style.css,
  // so old page copies inside the backend folder are not served by mistake.
  if (env.FRONTEND_PATH && found[0] === candidates[0]) return found[0];
  const styled = found.find((dir) => fs.existsSync(path.join(dir, "style.css")));
  if (styled || found[0]) return styled || found[0];

  // Fallback: previous behaviour
  const configuredPath = env.FRONTEND_PATH || (isHosted(env) ? "." : "..");
  return path.resolve(backendDirectory, configuredPath);
}

function resolvePort(env) {
  if (isHosted(env)) return env.PORT || 4100;
  return env.SHOPILOTS_PORT ||
    (Number(env.PORT) === 4000 ? 4100 : env.PORT || 4100);
}

function isLocalHost(url) {
  return ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
}

function resolveClientUrl(env, port) {
  const configured = String(env.CLIENT_URL || "")
    .split(",")
    .map((url) => url.trim())
    .filter(Boolean);
  const hosted = isHosted(env);
  const renderUrl = env.RENDER_EXTERNAL_URL
    ? new URL(env.RENDER_EXTERNAL_URL).origin
    : "";

  if (!configured.length) return renderUrl;
  if (hosted && renderUrl && configured.length > 1) return renderUrl;

  const urls = configured.map((url) => new URL(url));
  if (hosted && renderUrl && urls.every(isLocalHost)) return renderUrl;
  if (hosted && urls.length > 1) {
    throw new Error("CLIENT_URL must be a single public URL in hosted environments.");
  }

  const clientUrl = urls[0];
  if (
    !hosted &&
    Number(port) === 4100 &&
    isLocalHost(clientUrl) &&
    Number(clientUrl.port) === 4000
  ) {
    clientUrl.port = String(port);
  }
  return clientUrl.origin;
}

module.exports = { resolveClientUrl, resolveFrontendPath, resolvePort };
