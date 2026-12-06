const express = require("express");
const jwt = require("jsonwebtoken");
const { protect, requireAdmin } = require("../middleware/auth");
const {
  exchangeAuthorizationCode,
  getConnectionStatus,
} = require("../services/aliexpressAuth");

const router = express.Router();

function getCallbackUrl() {
  const callbackUrl = process.env.ALIEXPRESS_CALLBACK_URL;
  if (!callbackUrl) {
    throw new Error("Set ALIEXPRESS_CALLBACK_URL in Render before connecting AliExpress.");
  }
  const parsed = new URL(callbackUrl);
  if (parsed.protocol !== "https:") {
    throw new Error("ALIEXPRESS_CALLBACK_URL must use HTTPS.");
  }
  return parsed.toString();
}

// Admin-only: return an authorization URL; the browser then visits AliExpress.
router.get("/connect", protect, requireAdmin, (req, res) => {
  try {
    const appKey = process.env.ALIEXPRESS_APP_KEY;
    const jwtSecret = process.env.JWT_SECRET;
    if (!appKey || !process.env.ALIEXPRESS_APP_SECRET || !jwtSecret) {
      return res.status(503).json({
        error: "AliExpress is not configured. Add the App Key, App Secret and JWT_SECRET to Render.",
      });
    }

    const callbackUrl = getCallbackUrl();
    const state = jwt.sign(
      { purpose: "aliexpress-oauth", adminId: String(req.user._id) },
      jwtSecret,
      { expiresIn: "10m", issuer: "shopilots", audience: "aliexpress-oauth" }
    );

    const authorizationUrl = new URL("https://api-sg.aliexpress.com/oauth/authorize");
    authorizationUrl.searchParams.set("response_type", "code");
    authorizationUrl.searchParams.set("force_auth", "true");
    authorizationUrl.searchParams.set("redirect_uri", callbackUrl);
    authorizationUrl.searchParams.set("client_id", appKey);
    authorizationUrl.searchParams.set("state", state);

    return res.json({ url: authorizationUrl.toString() });
  } catch (error) {
    return res.status(500).json({ error: error.message || "Could not start AliExpress authorization." });
  }
});

// Public callback: protected by a short-lived signed state token.
router.get("/callback", async (req, res) => {
  const importPage = "/admin/import.html";
  try {
    if (req.query.error) {
      return res.redirect(`${importPage}?aliexpress=error`);
    }

    const state = String(req.query.state || "");
    const code = String(req.query.code || "");
    if (!state || !code) {
      return res.redirect(`${importPage}?aliexpress=missing_code`);
    }

    const payload = jwt.verify(state, process.env.JWT_SECRET, {
      issuer: "shopilots",
      audience: "aliexpress-oauth",
    });
    if (payload.purpose !== "aliexpress-oauth" || !payload.adminId) {
      return res.redirect(`${importPage}?aliexpress=invalid_state`);
    }

    await exchangeAuthorizationCode(code);
    return res.redirect(`${importPage}?aliexpress=connected`);
  } catch (error) {
    console.error("AliExpress OAuth callback failed:", error.message);
    return res.redirect(`${importPage}?aliexpress=error`);
  }
});

// Admin-only connection status. Never return access or refresh tokens.
router.get("/status", protect, requireAdmin, async (_req, res) => {
  try {
    res.json(await getConnectionStatus());
  } catch (error) {
    res.status(500).json({ error: error.message || "Could not read AliExpress connection status." });
  }
});

module.exports = router;
