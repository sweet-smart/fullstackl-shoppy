const crypto = require("node:crypto");
const axios = require("axios");
const AliExpressToken = require("../models/AliExpressToken");

const REST_BASE = "https://api-sg.aliexpress.com/rest";
const TOKEN_KEY = "primary";
const EARLY_REFRESH_MS = 10 * 60 * 1000;

function appCredentials() {
  const appKey = process.env.ALIEXPRESS_APP_KEY;
  const appSecret = process.env.ALIEXPRESS_APP_SECRET;
  if (!appKey || !appSecret) {
    throw new Error("Set ALIEXPRESS_APP_KEY and ALIEXPRESS_APP_SECRET in Render.");
  }
  return { appKey, appSecret };
}

function encryptionKey() {
  const source = process.env.ALIEXPRESS_TOKEN_ENCRYPTION_KEY || process.env.JWT_SECRET;
  if (!source) {
    throw new Error("Set ALIEXPRESS_TOKEN_ENCRYPTION_KEY (or JWT_SECRET) in Render to encrypt AliExpress tokens.");
  }
  return crypto.createHash("sha256").update(source, "utf8").digest();
}

function encrypt(value) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(String(value), "utf8"), cipher.final()]);
  return [
    iv.toString("hex"),
    cipher.getAuthTag().toString("hex"),
    encrypted.toString("hex"),
  ].join(":");
}

function decrypt(value) {
  if (!value) return "";
  const [ivHex, tagHex, encryptedHex] = String(value).split(":");
  if (!ivHex || !tagHex || !encryptedHex) {
    throw new Error("Saved AliExpress token is not in the expected encrypted format. Reconnect AliExpress.");
  }
  const decipher = crypto.createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(ivHex, "hex"));
  decipher.setAuthTag(Buffer.from(tagHex, "hex"));
  return Buffer.concat([
    decipher.update(Buffer.from(encryptedHex, "hex")),
    decipher.final(),
  ]).toString("utf8");
}

function signIopRequest(apiPath, parameters, appSecret) {
  const signingText = apiPath + Object.keys(parameters)
    .filter((key) => key !== "sign")
    .sort()
    .map((key) => key + String(parameters[key]))
    .join("");
  return crypto.createHmac("sha256", appSecret)
    .update(signingText, "utf8")
    .digest("hex")
    .toUpperCase();
}

async function tokenApi(apiPath, extraParams) {
  const { appKey, appSecret } = appCredentials();
  const params = {
    app_key: appKey,
    timestamp: String(Date.now()),
    sign_method: "sha256",
    ...extraParams,
  };
  params.sign = signIopRequest(apiPath, params, appSecret);

  let response;
  try {
    response = await axios.get(REST_BASE + apiPath, {
      params,
      timeout: 20000,
      headers: { Accept: "application/json" },
    });
  } catch (error) {
    const detail = error.response?.data?.message ||
      error.response?.data?.error_description ||
      error.response?.data?.msg;
    throw new Error(detail || "AliExpress token request failed. Check your app permissions and callback configuration.");
  }

  const body = response.data?.data || response.data;
  if (!body || body.error || body.error_response || (body.code && String(body.code) !== "0")) {
    throw new Error(
      body?.message || body?.error_description || body?.msg ||
      body?.error_response?.msg || "AliExpress did not issue an access token."
    );
  }
  return body;
}

function expiryDate(seconds) {
  const value = Number(seconds);
  return Number.isFinite(value) && value > 0
    ? new Date(Date.now() + value * 1000)
    : null;
}

async function saveTokenResponse(payload, existing = null) {
  const accessToken = payload.access_token || payload.accessToken;
  const refreshToken = payload.refresh_token || payload.refreshToken || "";
  if (!accessToken) {
    throw new Error("AliExpress response did not contain access_token. Check the app type and API permissions.");
  }

  const update = {
    accessToken: encrypt(accessToken),
    refreshToken: refreshToken ? encrypt(refreshToken) : (existing?.refreshToken || ""),
    accessExpiresAt: expiryDate(payload.expires_in) || existing?.accessExpiresAt || null,
    refreshExpiresAt: expiryDate(payload.refresh_expires_in) || existing?.refreshExpiresAt || null,
    account: String(payload.account || existing?.account || ""),
    sellerId: String(payload.seller_id || payload.user_id || existing?.sellerId || ""),
    connectedAt: existing?.connectedAt || new Date(),
    refreshedAt: existing ? new Date() : null,
  };
  return AliExpressToken.findOneAndUpdate(
    { key: TOKEN_KEY },
    { $set: update },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );
}

async function exchangeAuthorizationCode(code) {
  if (!code || typeof code !== "string" || code.length > 2048) {
    throw new Error("AliExpress did not return a valid authorization code.");
  }
  const response = await tokenApi("/auth/token/create", { code });
  await saveTokenResponse(response);
  return {
    account: String(response.account || ""),
    sellerId: String(response.seller_id || response.user_id || ""),
    expiresIn: Number(response.expires_in) || 0,
  };
}

async function refreshAccessToken(record) {
  if (!record.refreshToken || !record.refreshExpiresAt ||
      record.refreshExpiresAt.getTime() <= Date.now()) {
    throw new Error("Your AliExpress authorization has expired. Reconnect AliExpress from the admin importer.");
  }
  const refreshToken = decrypt(record.refreshToken);
  const response = await tokenApi("/auth/token/refresh", { refresh_token: refreshToken });
  const saved = await saveTokenResponse(response, record);
  return decrypt(saved.accessToken);
}

async function getValidAccessToken() {
  let record;
  try {
    record = await AliExpressToken.findOne({ key: TOKEN_KEY });
  } catch (error) {
    // Temporary migration fallback if MongoDB is unavailable.
    if (process.env.ALIEXPRESS_ACCESS_TOKEN) return process.env.ALIEXPRESS_ACCESS_TOKEN;
    throw error;
  }
  if (!record) {
    // Temporary migration fallback; new OAuth tokens are saved encrypted in MongoDB.
    if (process.env.ALIEXPRESS_ACCESS_TOKEN) return process.env.ALIEXPRESS_ACCESS_TOKEN;
    throw new Error("AliExpress is not connected. Open Admin → Import and click Connect AliExpress first.");
  }

  if (record.accessExpiresAt &&
      record.accessExpiresAt.getTime() <= Date.now() + EARLY_REFRESH_MS) {
    return refreshAccessToken(record);
  }
  return decrypt(record.accessToken);
}

async function getConnectionStatus() {
  const record = await AliExpressToken.findOne({ key: TOKEN_KEY }).lean();
  if (!record) {
    return { connected: !!process.env.ALIEXPRESS_ACCESS_TOKEN, account: "", expiresAt: null };
  }
  return {
    connected: !!record.accessToken,
    account: record.account || "",
    expiresAt: record.accessExpiresAt || null,
  };
}

module.exports = {
  exchangeAuthorizationCode,
  getValidAccessToken,
  getConnectionStatus,
};
