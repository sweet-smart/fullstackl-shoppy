const express = require("express");
const { body } = require("express-validator");
const User = require("../models/User");
const smsVerify = require("../services/smsVerify");
const { signToken, protect } = require("../middleware/auth");
const { validate } = require("../middleware/validate");
const {
  requireRecaptcha,
  isRecaptchaConfigured,
  getSiteKey,
} = require("../services/recaptcha");
const {
  isGoogleConfigured,
  configureGoogleStrategy,
  passport: googlePassport,
} = require("../services/googleAuth");
// Initialize Google strategy once when routes load
try {
  configureGoogleStrategy();
} catch (e) {
  console.warn("[auth] Google strategy init failed:", e.message);
}
const { loginLimiter } = require("../middleware/rateLimit");
const crypto = require("crypto");
const jwt = require("jsonwebtoken");
let authenticator = null;
let qrcode = null;
try {
  // otplib v13 removed the legacy authenticator export. Wrap its async TOTP API
  // so existing routes can generate QR codes and verify authenticator codes.
  const otplib = require("otplib");
  authenticator = {
    generateSecret: () => otplib.generateSecret(),
    keyuri: (label, issuer, secret) =>
      otplib.generateURI({ label, issuer, secret }),
    check: async (code, secret) => {
      if (!/^\d{6}$/.test(String(code))) return false;
      // Accept the previous/next 30s code to allow for phone clock drift.
      const result = await otplib.verify({ token: String(code), secret, epochTolerance: 30 });
      return !!(result && result.valid);
    },
  };
  qrcode = require("qrcode");
} catch (e) {
  console.warn("[auth] otplib/qrcode not installed — 2FA disabled until npm install:", e.message);
}

let sendVerificationCodeEmail = async () => {};
let sendWelcomeEmail = async () => {};
let sendPasswordResetEmail = async () => {};
let sendPasswordChangedEmail = async () => {};
let sendAdminNewRegistration = async () => {};
let isEmailConfigured = () => false;
try {
  const emailTemplates = require("../services/emailTemplates");
  sendVerificationCodeEmail = emailTemplates.sendVerificationCodeEmail;
  sendWelcomeEmail = emailTemplates.sendWelcomeEmail;
  sendPasswordResetEmail = emailTemplates.sendPasswordResetEmail;
  sendPasswordChangedEmail = emailTemplates.sendPasswordChangedEmail;
  sendAdminNewRegistration = emailTemplates.sendAdminNewRegistration;
  isEmailConfigured = emailTemplates.isConfigured;
} catch (e) {
  console.warn("[auth] emailTemplates not loaded:", e.message);
}

const router = express.Router();
const SESSION_COOKIE_OPTIONS = {
  httpOnly: true,
  sameSite: "lax",
  secure: process.env.NODE_ENV === "production",
  path: "/",
  maxAge: 7 * 24 * 60 * 60 * 1000,
};

function normalizeEmailInput(value) {
  return User.normalizeEmail
    ? User.normalizeEmail(value)
    : String(value || "")
        .trim()
        .toLowerCase();
}

function issueEmailVerification(user) {
  const code =
    typeof User.generateSixDigitCode === "function"
      ? User.generateSixDigitCode()
      : String(crypto.randomInt(100000, 1000000));
  const codeHash =
    typeof User.hashToken === "function"
      ? User.hashToken(code)
      : crypto.createHash("sha256").update(String(code)).digest("hex");
  user.emailVerifyCodeHash = codeHash;
  user.emailVerifyExpires = new Date(Date.now() + 10 * 60 * 1000);
  user.emailVerifyAttempts = 0;
  user.emailVerifyLastSentAt = new Date();
  return code;
}

// POST /api/auth/register — creates account, sends 6-digit email verification code
router.post(
  "/register",
  [
    body("name").trim().notEmpty().withMessage("Name required"),
    body("email").isEmail().withMessage("Valid email required"),
    body("password").isLength({ min: 8 }).withMessage("Password min 8 characters"),
    body("marketingOptIn").optional({ nullable: true, checkFalsy: true }),
  ],
  validate,
  requireRecaptcha,
  async (req, res) => {
    try {
      const name = String(req.body.name || "").trim();
      const email = normalizeEmailInput(req.body.email);
      const password = String(req.body.password || "");
      const phoneRaw = String(req.body.phone || "").trim();
      const phone = phoneRaw
        ? User.normalizePhone
          ? User.normalizePhone(phoneRaw)
          : phoneRaw
        : undefined;
      const marketingOptIn =
        req.body.marketingOptIn === true || req.body.marketingOptIn === "true";

      if (!email) {
        return res.status(400).json({ error: "Valid email required" });
      }

      const existing = await User.findOne({ email });
      if (existing) {
        // Verified account → must log in
        if (existing.emailVerified) {
          return res.status(409).json({
            error: "Email already registered. Please log in instead.",
            code: "EMAIL_EXISTS",
          });
        }
        // Unverified: allow resume only when the password matches the pending account
        const passwordMatches = await existing.comparePassword(password);
        if (!passwordMatches) {
          return res.status(409).json({
            error:
              "An account with this email was started but not verified. Log in with the password you used, or use Forgot password.",
            code: "EMAIL_PENDING",
            requiresEmailVerification: true,
          });
        }
        // Same password — refresh OTP and sign in so they can verify
        existing.name = name || existing.name;
        if (phone) existing.phone = phone;
        const code = issueEmailVerification(existing);
        await existing.save();
        const token = signToken(existing);
        res.cookie("token", token, SESSION_COOKIE_OPTIONS);
        res.status(200).json({
          token,
          user: existing.toSafeJSON(),
          requiresEmailVerification: true,
          resumed: true,
          emailQueued: isEmailConfigured(),
          emailError: isEmailConfigured()
            ? ""
            : "Email service is not configured on the server",
        });
        if (isEmailConfigured()) {
          setImmediate(() => {
            sendVerificationCodeEmail(existing, code).catch((e) =>
              console.error("[auth/register] resume verify email failed:", e.message || e)
            );
          });
        }
        return;
      }

      const passwordHash = await User.hashPassword(password);
      const userPayload = {
        name,
        email,
        passwordHash,
        role: "customer",
        emailVerified: false,
        marketingOptIn,
      };
      if (phone) userPayload.phone = phone;
      if (marketingOptIn) userPayload.marketingOptInAt = new Date();

      // Attach OTP fields before create
      const code =
        typeof User.generateSixDigitCode === "function"
          ? User.generateSixDigitCode()
          : String(crypto.randomInt(100000, 1000000));
      const codeHash =
        typeof User.hashToken === "function"
          ? User.hashToken(code)
          : crypto.createHash("sha256").update(String(code)).digest("hex");
      userPayload.emailVerifyCodeHash = codeHash;
      userPayload.emailVerifyExpires = new Date(Date.now() + 10 * 60 * 1000);
      userPayload.emailVerifyAttempts = 0;
      userPayload.emailVerifyLastSentAt = new Date();

      let user;
      try {
        user = await User.create(userPayload);
      } catch (createErr) {
        if (createErr && createErr.code === 11000) {
          // Race: another request created the same email
          return res.status(409).json({
            error: "Email already registered. Please log in instead.",
            code: "EMAIL_EXISTS",
          });
        }
        console.error("[auth/register] User.create failed:", createErr);
        return res.status(500).json({
          error: "Registration failed while saving account",
          detail:
            process.env.NODE_ENV === "production"
              ? undefined
              : String(createErr.message || createErr),
        });
      }

      const token = signToken(user);
      res.cookie("token", token, SESSION_COOKIE_OPTIONS);
      res.status(201).json({
        token,
        user: user.toSafeJSON(),
        requiresEmailVerification: true,
        emailQueued: isEmailConfigured(),
        emailError: isEmailConfigured()
          ? ""
          : "Email service is not configured on the server",
      });

      if (isEmailConfigured()) {
        setImmediate(() => {
          sendVerificationCodeEmail(user, code)
            .then(() =>
              console.log("[auth/register] verification email sent to", user.email)
            )
            .catch((e) =>
              console.error(
                "[auth/register] verification email failed:",
                e.message || e
              )
            );
          sendAdminNewRegistration(user).catch((e) =>
            console.warn("[auth/register] admin notification failed:", e.message || e)
          );
        });
      } else {
        console.warn("[auth/register] Email service is not configured on the server");
      }
    } catch (err) {
      console.error("[auth/register]", err);
      res.status(500).json({
        error: "Registration failed",
        detail:
          process.env.NODE_ENV === "production"
            ? undefined
            : String(err.message || err),
      });
    }
  }
);

// POST /api/auth/verify-email  { code }
router.post(
  "/verify-email",
  protect,
  [body("code").trim().isLength({ min: 6, max: 6 }).withMessage("Enter the 6-digit code")],
  validate,
  async (req, res) => {
    try {
      const user = await User.findById(req.user._id);
      if (!user) return res.status(404).json({ error: "User not found" });
      if (user.emailVerified) {
        return res.json({ user: user.toSafeJSON(), alreadyVerified: true });
      }
      if ((user.emailVerifyAttempts || 0) >= 8) {
        return res.status(429).json({ error: "Too many attempts. Request a new code." });
      }
      if (!user.emailVerifyCodeHash || !user.emailVerifyExpires || user.emailVerifyExpires < new Date()) {
        return res.status(400).json({ error: "Code expired. Request a new code." });
      }
      user.emailVerifyAttempts = (user.emailVerifyAttempts || 0) + 1;
      const ok = user.emailVerifyCodeHash === User.hashToken(req.body.code);
      if (!ok) {
        await user.save();
        return res.status(400).json({ error: "Incorrect verification code" });
      }
      user.emailVerified = true;
      user.emailVerifiedAt = new Date();
      user.emailVerifyCodeHash = undefined;
      user.emailVerifyExpires = undefined;
      user.emailVerifyAttempts = 0;
      const shouldWelcome = !user.welcomeEmailSentAt;
      if (shouldWelcome) user.welcomeEmailSentAt = new Date();
      await user.save();

      res.json({ user: user.toSafeJSON(), verified: true });
      if (isEmailConfigured() && shouldWelcome) {
        setImmediate(() => {
          sendWelcomeEmail(user)
            .then(() =>
              console.log("[auth/verify-email] welcome sent to", user.email)
            )
            .catch((e) =>
              console.warn("[auth/verify-email] welcome failed:", e.message)
            );
        });
      }
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: "Verification failed" });
    }
  }
);

// POST /api/auth/resend-verification
router.post("/resend-verification", protect, async (req, res) => {
  try {
    const user = await User.findById(req.user._id);
    if (!user) return res.status(404).json({ error: "User not found" });
    if (user.emailVerified) return res.json({ alreadyVerified: true });
    const last = user.emailVerifyLastSentAt ? new Date(user.emailVerifyLastSentAt).getTime() : 0;
    if (Date.now() - last < 60 * 1000) {
      return res.status(429).json({ error: "Please wait 60 seconds before requesting another code." });
    }
    if (!isEmailConfigured()) {
      return res.status(503).json({ error: "Email service is not configured on the server." });
    }
    const code = User.generateSixDigitCode();
    user.emailVerifyCodeHash = User.hashToken(code);
    user.emailVerifyExpires = new Date(Date.now() + 10 * 60 * 1000);
    user.emailVerifyAttempts = 0;
    user.emailVerifyLastSentAt = new Date();
    await user.save();
    res.json({ emailQueued: true, message: "Verification code is being sent." });
    setImmediate(() => {
      sendVerificationCodeEmail(user, code)
        .then(() => console.log("[auth/resend] verification email sent to", user.email))
        .catch((e) => console.error("[auth/resend] failed:", e.message || e));
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Could not resend verification code" });
  }
});

// POST /api/auth/forgot-password  { email }
router.post(
  "/forgot-password",
  loginLimiter,
  [body("email").isEmail().withMessage("Valid email required")],
  validate,
  async (req, res) => {
    // Always return generic success to avoid account enumeration
    const generic = {
      message: "If that email is registered, a reset link has been sent.",
    };
    try {
      const email = normalizeEmailInput(req.body.email);
      const user = await User.findOne({ email });
      if (!user || !isEmailConfigured()) return res.json(generic);
      const raw = crypto.randomBytes(32).toString("hex");
      user.passwordResetTokenHash = User.hashToken(raw);
      user.passwordResetExpires = new Date(Date.now() + 60 * 60 * 1000);
      user.passwordResetVia = "email";
      await user.save();
      const base =
        String(process.env.CLIENT_URL || "")
          .split(",")[0]
          .trim()
          .replace(/\/$/, "") || "";
      const resetUrl = `${base}/pages/reset-password.html?token=${encodeURIComponent(raw)}&email=${encodeURIComponent(user.email)}`;
      try {
        await sendPasswordResetEmail(user, resetUrl);
      } catch (e) {
        console.error("[auth/forgot-password] email failed:", e.message);
      }
      res.json(generic);
    } catch (err) {
      console.error(err);
      res.json(generic);
    }
  }
);

// POST /api/auth/reset-password  { email, token, newPassword }
router.post(
  "/reset-password",
  [
    body("email").isEmail().withMessage("Valid email required"),
    body("token").trim().notEmpty(),
    body("newPassword").isLength({ min: 8 }),
  ],
  validate,
  async (req, res) => {
    try {
      const email = normalizeEmailInput(req.body.email);
      const user = await User.findOne({ email });
      if (
        !user ||
        !user.passwordResetTokenHash ||
        !user.passwordResetExpires ||
        user.passwordResetExpires < new Date() ||
        user.passwordResetTokenHash !== User.hashToken(req.body.token)
      ) {
        return res.status(400).json({ error: "Invalid or expired reset link" });
      }
      user.passwordHash = await User.hashPassword(req.body.newPassword);
      user.passwordResetTokenHash = undefined;
      user.passwordResetExpires = undefined;
      user.passwordResetVia = undefined;
      await user.save();
      if (isEmailConfigured()) {
        try {
          await sendPasswordChangedEmail(user);
        } catch (_) {}
      }
      res.json({
        message: "Password updated. You can log in with your new password.",
      });
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: "Password reset failed" });
    }
  }
);

// POST /api/auth/marketing-opt-in
router.post("/marketing-opt-in", protect, async (req, res) => {
  try {
    const user = await User.findById(req.user._id);
    user.marketingOptIn = req.body.optIn === true;
    if (user.marketingOptIn) {
      user.marketingOptInAt = new Date();
      user.marketingUnsubscribedAt = undefined;
    } else {
      user.marketingUnsubscribedAt = new Date();
    }
    await user.save();
    res.json({ user: user.toSafeJSON() });
  } catch (err) {
    res.status(500).json({ error: "Could not update marketing preference" });
  }
});


// POST /api/auth/login — email OR phone + password
router.post(
  "/login",
  loginLimiter,
  [
    body("password").notEmpty().withMessage("Password is required"),
    // email optional if phone provided — validated in handler
    body("email").optional({ checkFalsy: true }).isString(),
    body("phone").optional({ checkFalsy: true }).isString(),
  ],
  validate,
  requireRecaptcha,
  async (req, res) => {
    try {
      const password = String(req.body.password || "");
      const emailRaw = String(req.body.email || "").trim();
      const phoneRaw = String(req.body.phone || "").trim();
      // Support single "identifier" field from UI (email or phone)
      const identifier = String(req.body.identifier || emailRaw || phoneRaw || "").trim();

      let user = null;
      if (identifier.includes("@") || emailRaw.includes("@")) {
        const email = normalizeEmailInput(identifier.includes("@") ? identifier : emailRaw);
        user = await User.findOne({ email });
      } else {
        const phone = User.normalizePhone
          ? User.normalizePhone(identifier || phoneRaw)
          : identifier || phoneRaw;
        if (phone) {
          user = await User.findOne({
            $or: [{ phone }, { phone: phone.replace(/^\+/, "") }],
          });
        }
      }

      if (!user) {
        return res.status(401).json({ error: "Invalid email, phone or password" });
      }
      if (!user.passwordHash && user.googleId) {
        return res.status(401).json({
          error: "This account uses Google sign-in. Please continue with Google.",
          code: "GOOGLE_ONLY",
        });
      }
      if (!(await user.comparePassword(password))) {
        return res.status(401).json({ error: "Invalid email, phone or password" });
      }
      if (!user.isActive) return res.status(403).json({ error: "Account disabled" });

      const needsEmail =
        user.role === "customer" && user.email && !user.emailVerified;
      const needsPhone =
        user.role === "customer" && user.phone && !user.phoneVerified && !user.email;

      // TOTP 2FA challenge before issuing a full session
      if (user.twoFA && user.twoFA.enabled && user.twoFA.secret) {
        const pendingToken = jwt.sign(
          { sub: user._id.toString(), purpose: "2fa_pending" },
          process.env.JWT_SECRET || "dev_secret_change_me",
          { expiresIn: "5m" }
        );
        return res.json({
          requires2FA: true,
          pendingToken,
          requiresEmailVerification: !!needsEmail,
          requiresPhoneVerification: !!needsPhone,
        });
      }

      const token = signToken(user);
      res.cookie("token", token, SESSION_COOKIE_OPTIONS);
      res.json({
        token,
        user: user.toSafeJSON(),
        requiresEmailVerification: !!needsEmail,
        requiresPhoneVerification: !!needsPhone,
      });
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: "Login failed" });
    }
  }
);

router.post("/logout", (req, res) => {
  res.clearCookie("token", {
    httpOnly: SESSION_COOKIE_OPTIONS.httpOnly,
    sameSite: SESSION_COOKIE_OPTIONS.sameSite,
    secure: SESSION_COOKIE_OPTIONS.secure,
    path: SESSION_COOKIE_OPTIONS.path,
  });
  res.json({ ok: true });
});

// GET /api/auth/me
router.get("/me", protect, (req, res) => {
  res.json({ user: req.user.toSafeJSON() });
});

// PATCH /api/auth/profile  – create/update profile
router.patch(
  "/profile",
  protect,
  [
    body("name").optional().trim().notEmpty(),
    body("phone").optional().trim(),
    body("avatarUrl").optional().isURL(),
  ],
  validate,
  async (req, res) => {
    try {
      const { name, phone, avatarUrl } = req.body;
      if (name !== undefined) req.user.name = name;
      if (phone !== undefined) req.user.phone = phone;
      if (avatarUrl !== undefined) req.user.avatarUrl = avatarUrl;
      await req.user.save();
      res.json({ user: req.user.toSafeJSON() });
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: "Profile update failed" });
    }
  }
);

// POST /api/auth/addresses
router.post("/addresses", protect, async (req, res) => {
  try {
    const addr = req.body;
    if (addr.isDefault) {
      req.user.addresses.forEach((a) => {
        a.isDefault = false;
      });
    }
    req.user.addresses.push(addr);
    await req.user.save();
    res.status(201).json({ addresses: req.user.addresses });
  } catch (err) {
    res.status(500).json({ error: "Could not save address" });
  }
});

// PATCH /api/auth/password
router.patch(
  "/password",
  protect,
  [
    body("currentPassword").notEmpty(),
    body("newPassword").isLength({ min: 8 }),
  ],
  validate,
  async (req, res) => {
    try {
      const ok = await req.user.comparePassword(req.body.currentPassword);
      if (!ok) return res.status(400).json({ error: "Current password is wrong" });
      req.user.passwordHash = await User.hashPassword(req.body.newPassword);
      await req.user.save();
      if (isEmailConfigured()) {
        try { await sendPasswordChangedEmail(req.user); } catch (_) {}
      }
      res.json({ message: "Password updated" });
    } catch (err) {
      res.status(500).json({ error: "Password change failed" });
    }
  }
);

// GET /api/auth/unsubscribe?email=
router.get("/unsubscribe", async (req, res) => {
  try {
    const email = String(req.query.email || "").trim().toLowerCase();
    if (!email) return res.status(400).send("Missing email");
    const user = await User.findOne({ email });
    if (user) {
      user.marketingOptIn = false;
      user.marketingUnsubscribedAt = new Date();
      await user.save();
    }
    res.type("html").send(
      "<!doctype html><html><body style=\"font-family:sans-serif;padding:2rem;\">" +
        "<h1>Unsubscribed</h1><p>You will no longer receive ShopiLots marketing emails.</p>" +
        "<p><a href=\"/\">Return to ShopiLots</a></p></body></html>"
    );
  } catch (err) {
    res.status(500).send("Could not process unsubscribe");
  }
});


// ---------- TOTP 2FA (Authenticator apps) ----------

function signPending2FA(userId) {
  return jwt.sign(
    { sub: String(userId), purpose: "2fa_pending" },
    process.env.JWT_SECRET || "dev_secret_change_me",
    { expiresIn: "5m" }
  );
}

function verifyPending2FA(token) {
  const payload = jwt.verify(token, process.env.JWT_SECRET || "dev_secret_change_me");
  if (!payload || payload.purpose !== "2fa_pending" || !payload.sub) {
    throw new Error("Invalid pending token");
  }
  return payload;
}

// POST /api/auth/2fa/verify-login  { pendingToken, code }
router.post("/2fa/verify-login", loginLimiter, async (req, res) => {
  try {
    if (!authenticator) {
      return res.status(503).json({ error: "2FA is not available on this server (otplib missing)." });
    }
    const pendingToken = String(req.body.pendingToken || "").trim();
    const code = String(req.body.code || "").trim().replace(/\s/g, "");
    if (!pendingToken || !code) {
      return res.status(400).json({ error: "pendingToken and code are required" });
    }
    let payload;
    try {
      payload = verifyPending2FA(pendingToken);
    } catch (_) {
      return res.status(401).json({ error: "2FA session expired. Please log in again." });
    }
    const user = await User.findById(payload.sub);
    if (!user || !user.isActive) {
      return res.status(401).json({ error: "User not found or inactive" });
    }
    if (!user.twoFA || !user.twoFA.enabled || !user.twoFA.secret) {
      return res.status(400).json({ error: "2FA is not enabled for this account" });
    }
    const ok = await authenticator.check(code, user.twoFA.secret);
    if (!ok) {
      return res.status(401).json({ error: "Invalid authentication code" });
    }
    const needsEmail =
      user.role === "customer" && user.email && !user.emailVerified;
    const token = signToken(user);
    res.cookie("token", token, SESSION_COOKIE_OPTIONS);
    res.json({
      token,
      user: user.toSafeJSON(),
      requiresEmailVerification: !!needsEmail,
    });
  } catch (err) {
    console.error("[auth/2fa/verify-login]", err);
    res.status(500).json({ error: "2FA verification failed" });
  }
});

// GET /api/auth/2fa/status
router.get("/2fa/status", protect, async (req, res) => {
  const enabled = !!(req.user.twoFA && req.user.twoFA.enabled);
  res.json({ enabled, available: !!authenticator });
});

// POST /api/auth/2fa/setup — generate QR + temp secret (must be logged in)
router.post("/2fa/setup", protect, async (req, res) => {
  try {
    if (!authenticator || !qrcode) {
      return res.status(503).json({
        error: "2FA packages not installed. Run: npm install otplib qrcode",
      });
    }
    const user = await User.findById(req.user._id);
    if (!user) return res.status(404).json({ error: "User not found" });
    const secret = authenticator.generateSecret();
    const label = user.email || user.phone || user.name || String(user._id);
    const uri = authenticator.keyuri(label, "ShopiLots", secret);
    const image = await qrcode.toDataURL(uri);
    user.twoFA = user.twoFA || {};
    user.twoFA.tempSecret = secret;
    // keep existing enabled/secret until confirmed
    await user.save();
    res.json({
      success: true,
      image,
      // Manual entry fallback (not the final secret until confirmed)
      manualEntryKey: secret,
      issuer: "ShopiLots",
      account: label,
    });
  } catch (err) {
    console.error("[auth/2fa/setup]", err);
    res.status(500).json({ error: "Could not start 2FA setup" });
  }
});

// POST /api/auth/2fa/enable  { code } — confirm temp secret
router.post("/2fa/enable", protect, async (req, res) => {
  try {
    if (!authenticator) {
      return res.status(503).json({ error: "2FA is not available on this server" });
    }
    const code = String(req.body.code || "").trim().replace(/\s/g, "");
    if (!code) return res.status(400).json({ error: "Authentication code required" });
    const user = await User.findById(req.user._id);
    if (!user || !user.twoFA || !user.twoFA.tempSecret) {
      return res.status(400).json({ error: "Start 2FA setup first" });
    }
    const ok = await authenticator.check(code, user.twoFA.tempSecret);
    if (!ok) return res.status(401).json({ error: "Invalid authentication code" });
    user.twoFA.enabled = true;
    user.twoFA.secret = user.twoFA.tempSecret;
    user.twoFA.tempSecret = null;
    user.twoFA.enabledAt = new Date();
    await user.save();
    res.json({ success: true, user: user.toSafeJSON() });
  } catch (err) {
    console.error("[auth/2fa/enable]", err);
    res.status(500).json({ error: "Could not enable 2FA" });
  }
});

// POST /api/auth/2fa/disable  { password, code? }
router.post("/2fa/disable", protect, async (req, res) => {
  try {
    const password = String(req.body.password || "");
    const code = String(req.body.code || "").trim().replace(/\s/g, "");
    const user = await User.findById(req.user._id);
    if (!user) return res.status(404).json({ error: "User not found" });
    // Google users may never have set a password; they still need a valid code.
    const googleWithoutPassword = !password && user.googleId && user.twoFA && user.twoFA.enabled;
    if (!googleWithoutPassword && !(await user.comparePassword(password))) {
      return res.status(401).json({ error: "Incorrect password" });
    }
    if (user.twoFA && user.twoFA.enabled && user.twoFA.secret) {
      if (!authenticator) return res.status(503).json({ error: "2FA is not available on this server" });
      if (!code || !(await authenticator.check(code, user.twoFA.secret))) {
        return res.status(401).json({ error: "Invalid authentication code" });
      }
    }
    user.twoFA = { enabled: false, secret: null, tempSecret: null };
    await user.save();
    res.json({ success: true, user: user.toSafeJSON() });
  } catch (err) {
    console.error("[auth/2fa/disable]", err);
    res.status(500).json({ error: "Could not disable 2FA" });
  }
});



// GET /api/auth/public-config — site keys safe for the browser
router.get("/public-config", (req, res) => {
  res.json({
    recaptchaEnabled: isRecaptchaConfigured(),
    recaptchaSiteKey: getSiteKey() || "",
    googleEnabled: isGoogleConfigured(),
  });
});

// Google OAuth start
router.get("/google", (req, res, next) => {
  if (!isGoogleConfigured()) {
    const frontendBase = String(process.env.CLIENT_URL || "").trim().replace(/\/$/, "");
    return res.redirect((frontendBase || "") + "/pages/login.html?error=google_disabled");
  }
  return googlePassport.authenticate("google", {
    scope: ["profile", "email"],
    session: false,
    prompt: "select_account",
  })(req, res, next);
});

// Google OAuth callback → JWT cookie + redirect to storefront
router.get(
  "/google/callback",
  (req, res, next) => {
    if (!isGoogleConfigured()) {
      const frontendBase = String(process.env.CLIENT_URL || "").trim().replace(/\/$/, "");
      return res.redirect((frontendBase || "") + "/pages/login.html?error=google_disabled");
    }
    googlePassport.authenticate("google", {
      session: false,
      failureRedirect: (String(process.env.CLIENT_URL || "").trim().replace(/\/$/, "") || "") + "/pages/login.html?error=google_failed",
    })(req, res, next);
  },
  (req, res) => {
    try {
      const user = req.user;
      if (!user) {
        const frontendBase = String(process.env.CLIENT_URL || "").trim().replace(/\/$/, "");
        return res.redirect((frontendBase || "") + "/pages/login.html?error=google_failed");
      }
      // Google sign-in must not skip the authenticator step.
      if (user.twoFA && user.twoFA.enabled && user.twoFA.secret) {
        const base = String(process.env.CLIENT_URL || "").trim().replace(/\/$/, "");
        return res.redirect(base + "/pages/login.html#2fa=" + encodeURIComponent(signPending2FA(user._id)));
      }
      const token = signToken(user);
      res.cookie("token", token, SESSION_COOKIE_OPTIONS);
      // Hand token to frontend via short-lived query (also set cookie for same-origin API)
      const frontendBase = String(process.env.CLIENT_URL || "").trim().replace(/\/$/, "");
      const destination = frontendBase || (req.get("origin") || "");
      if (!destination) return res.redirect("/pages/login.html?error=google_failed");
      const dest = destination + "/index.html?google_token=" + encodeURIComponent(token);
      return res.redirect(dest);
    } catch (err) {
      console.error("[auth/google/callback]", err);
      const frontendBase = String(process.env.CLIENT_URL || "").trim().replace(/\/$/, "");
      return res.redirect((frontendBase || "") + "/pages/login.html?error=google_failed");
    }
  }
);




// ---------- Phone OTP (self-managed — no Twilio Verify SID) ----------
// POST /api/auth/phone/send-otp  { phone: "+234...", email?: "..." }
router.post("/phone/send-otp", async (req, res) => {
  try {
    const phone = User.normalizePhone
      ? User.normalizePhone(req.body.phone || "")
      : String(req.body.phone || "").trim();
    if (!phone || !phone.startsWith("+") || phone.length < 8) {
      return res.status(400).json({
        error: "Enter a valid international phone number in E.164 format (e.g. +2348012345678).",
      });
    }
    const email = String(req.body.email || "").trim().toLowerCase() || undefined;
    const result = await smsVerify.sendVerification(phone, {
      email,
      user: req.user || null,
    });
    const channelMsg =
      result.channel === "sms"
        ? "Verification code sent by SMS."
        : result.channel === "email"
          ? "Verification code sent to your email (SMS provider not configured)."
          : result.channel === "dev_console"
            ? "Development mode: code written to the server console."
            : "Verification code sent.";
    res.json({
      ok: true,
      status: "pending",
      channel: result.channel,
      to: result.to,
      expiresInSec: result.expiresInSec,
      message: channelMsg,
      ...(result.devHint ? { devHint: result.devHint } : {}),
    });
  } catch (err) {
    console.error("send-otp:", err.message);
    res.status(err.status || 502).json({
      error: err.message || "Could not send verification code",
      code: err.code || null,
    });
  }
});

// POST /api/auth/phone/verify-otp  { phone, code }
router.post("/phone/verify-otp", async (req, res) => {
  try {
    const phone = User.normalizePhone
      ? User.normalizePhone(req.body.phone || "")
      : String(req.body.phone || "").trim();
    const code = String(req.body.code || "").trim();
    if (!phone || !code) {
      return res.status(400).json({ error: "Phone and verification code are required." });
    }
    const result = await smsVerify.checkVerification(phone, code, {
      user: req.user || null,
    });
    if (!result.approved) {
      return res.status(400).json({ error: "Invalid or expired verification code." });
    }
    res.json({ ok: true, verified: true, phone });
  } catch (err) {
    console.error("verify-otp:", err.message);
    res.status(err.status || 502).json({ error: err.message || "Verification failed" });
  }
});

router.get("/phone/status", (_req, res) => {
  res.json({
    configured: true,
    provider: "self_managed",
    verifyServiceSidRequired: false,
    delivery: smsVerify.deliveryOptions(),
  });
});

module.exports = router;



