const express = require("express");
const jwt = require("jsonwebtoken");
const { protect, requireAdmin } = require("../middleware/auth");
const {
  exchangeAuthorizationCode,
  getConnectionStatus,
} = require("../services/aliexpressAuth");

const router = express.Router();

/**
 * Callback must be an HTTPS URL on THIS API host and must match the
 * Redirect URL registered in the AliExpress Open Platform console exactly.
 */
function getCallbackUrl() {
  const explicit = process.env.ALIEXPRESS_CALLBACK_URL;
  if (explicit) {
    const parsed = new URL(explicit);
    if (parsed.protocol !== "https:") {
      throw new Error("ALIEXPRESS_CALLBACK_URL must use HTTPS.");
    }
    return parsed.toString().replace(/\/$/, "");
  }

  const renderUrl = process.env.RENDER_EXTERNAL_URL;
  if (renderUrl) {
    return new URL("/api/aliexpress/callback", renderUrl).toString().replace(/\/$/, "");
  }

  throw new Error(
    "Set ALIEXPRESS_CALLBACK_URL in Render to your API callback, e.g. " +
    "https://fullstackl-shoppy.onrender.com/api/aliexpress/callback"
  );
}

function getAuthorizeBase() {
  return (
    process.env.ALIEXPRESS_AUTHORIZE_URL ||
    "https://api-sg.aliexpress.com/oauth/authorize"
  ).replace(/\/$/, "");
}

function configReport() {
  let callbackUrl = null;
  let callbackError = null;
  try {
    callbackUrl = getCallbackUrl();
  } catch (error) {
    callbackError = error.message;
  }
  return {
    hasAppKey: Boolean(process.env.ALIEXPRESS_APP_KEY),
    hasAppSecret: Boolean(process.env.ALIEXPRESS_APP_SECRET),
    hasJwtSecret: Boolean(process.env.JWT_SECRET),
    callbackUrl,
    callbackError,
    authorizeUrl: getAuthorizeBase(),
  };
}

// Admin-only: return an authorization URL; the browser then visits AliExpress.
router.get("/connect", protect, requireAdmin, (req, res) => {
  try {
    const report = configReport();
    if (!report.hasAppKey || !report.hasAppSecret || !report.hasJwtSecret) {
      return res.status(503).json({
        error:
          "AliExpress is not fully configured. In Render set ALIEXPRESS_APP_KEY, " +
          "ALIEXPRESS_APP_SECRET and JWT_SECRET.",
        config: report,
      });
    }
    if (!report.callbackUrl) {
      return res.status(503).json({
        error: report.callbackError || "Callback URL is not configured.",
        config: report,
      });
    }

    const state = jwt.sign(
      { purpose: "aliexpress-oauth", adminId: String(req.user._id) },
      process.env.JWT_SECRET,
      { expiresIn: "15m", issuer: "shopilots", audience: "aliexpress-oauth" }
    );

    const authorizationUrl = new URL(getAuthorizeBase());
    authorizationUrl.searchParams.set("response_type", "code");
    authorizationUrl.searchParams.set("force_auth", "true");
    authorizationUrl.searchParams.set("redirect_uri", report.callbackUrl);
    authorizationUrl.searchParams.set("client_id", process.env.ALIEXPRESS_APP_KEY);
    authorizationUrl.searchParams.set("state", state);

    console.log("[aliexpress] authorize redirect_uri=", report.callbackUrl);

    return res.json({
      url: authorizationUrl.toString(),
      callbackUrl: report.callbackUrl,
      hint:
        "This callback URL must be registered EXACTLY in AliExpress Open Platform → App → Callback/Redirect URL.",
    });
  } catch (error) {
    return res.status(500).json({
      error: error.message || "Could not start AliExpress authorization.",
    });
  }
});

// Public callback: protected by a short-lived signed state token.
router.get("/callback", async (req, res) => {
  const importPage = "/admin/import.html";
  try {
    if (req.query.error) {
      console.error(
        "[aliexpress] OAuth error from AliExpress:",
        req.query.error,
        req.query.error_description
      );
      return res.redirect(
        `${importPage}?aliexpress=error&detail=${encodeURIComponent(
          String(req.query.error_description || req.query.error)
        )}`
      );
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
    return res.redirect(
      `${importPage}?aliexpress=error&detail=${encodeURIComponent(
        error.message || "callback_failed"
      )}`
    );
  }
});

// Admin-only connection status. Never return access or refresh tokens.
router.get("/status", protect, requireAdmin, async (_req, res) => {
  try {
    const status = await getConnectionStatus();
    res.json({
      ...status,
      config: configReport(),
    });
  } catch (error) {
    res.status(500).json({
      error: error.message || "Could not read AliExpress connection status.",
      config: configReport(),
    });
  }
});

module.exports = router;
