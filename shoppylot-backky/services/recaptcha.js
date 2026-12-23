/**
 * Google reCAPTCHA v2 server-side verification (Nodemailer stack independent).
 * Env: RECAPTCHA_SECRET_KEY, RECAPTCHA_SITE_KEY (site key is public, exposed via /api/auth/public-config)
 */
async function verifyRecaptchaToken(token, remoteip) {
  const secret = String(process.env.RECAPTCHA_SECRET_KEY || "").trim();
  if (!secret) {
    return { ok: false, skipped: true, reason: "RECAPTCHA_SECRET_KEY not configured" };
  }
  if (!token) {
    return { ok: false, skipped: false, reason: "missing-token" };
  }
  try {
    const params = new URLSearchParams();
    params.append("secret", secret);
    params.append("response", String(token));
    if (remoteip) params.append("remoteip", String(remoteip));

    const res = await fetch("https://www.google.com/recaptcha/api/siteverify", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: params.toString(),
    });
    const data = await res.json();
    if (!data.success) {
      return {
        ok: false,
        skipped: false,
        reason: "verification-failed",
        errorCodes: data["error-codes"] || [],
      };
    }
    return { ok: true, skipped: false };
  } catch (err) {
    console.error("[recaptcha] verify failed:", err.message || err);
    return { ok: false, skipped: false, reason: "network-error" };
  }
}

function isRecaptchaConfigured() {
  // Full verification needs both keys; UI can show with site key alone
  return Boolean(String(process.env.RECAPTCHA_SITE_KEY || "").trim());
}

function isRecaptchaVerifyReady() {
  return Boolean(
    String(process.env.RECAPTCHA_SECRET_KEY || "").trim() &&
      String(process.env.RECAPTCHA_SITE_KEY || "").trim()
  );
}

function getSiteKey() {
  return String(process.env.RECAPTCHA_SITE_KEY || "").trim();
}

/**
 * Express middleware — requires valid reCAPTCHA when keys are configured.
 * Expects body.recaptchaToken or body["g-recaptcha-response"].
 */
async function requireRecaptcha(req, res, next) {
  if (!isRecaptchaVerifyReady()) {
    // Dev / not configured: do not block, but log once per process
    if (!requireRecaptcha._warned) {
      console.warn("[recaptcha] Keys not set — captcha checks skipped");
      requireRecaptcha._warned = true;
    }
    return next();
  }
  const token =
    req.body.recaptchaToken ||
    req.body["g-recaptcha-response"] ||
    req.headers["x-recaptcha-token"];
  const result = await verifyRecaptchaToken(token, req.ip);
  if (!result.ok) {
    return res.status(400).json({
      error: "Please complete the reCAPTCHA verification.",
      code: "RECAPTCHA_FAILED",
    });
  }
  return next();
}

module.exports = {
  verifyRecaptchaToken,
  isRecaptchaConfigured,
  isRecaptchaVerifyReady,
  getSiteKey,
  requireRecaptcha,
};
