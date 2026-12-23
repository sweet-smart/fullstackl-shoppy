const express = require("express");
const { body } = require("express-validator");
const User = require("../models/User");
const { signToken, protect } = require("../middleware/auth");
const { validate } = require("../middleware/validate");
const { loginLimiter } = require("../middleware/rateLimit");
const crypto = require("crypto");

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

      if (!user || !(await user.comparePassword(password))) {
        return res.status(401).json({ error: "Invalid email, phone or password" });
      }
      if (!user.isActive) return res.status(403).json({ error: "Account disabled" });

      const needsEmail =
        user.role === "customer" && user.email && !user.emailVerified;
      const needsPhone =
        user.role === "customer" && user.phone && !user.phoneVerified && !user.email;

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

module.exports = router;

