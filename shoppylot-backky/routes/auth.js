const express = require("express");
const { body } = require("express-validator");
const User = require("../models/User");
const { signToken, protect } = require("../middleware/auth");
const { validate } = require("../middleware/validate");
const { loginLimiter } = require("../middleware/rateLimit");

const router = express.Router();
const SESSION_COOKIE_OPTIONS = {
  httpOnly: true,
  sameSite: "lax",
  secure: process.env.NODE_ENV === "production",
  path: "/",
  maxAge: 7 * 24 * 60 * 60 * 1000,
};

// POST /api/auth/register
router.post(
  "/register",
  [
    body("name").trim().notEmpty().withMessage("Name required"),
    body("email").isEmail().normalizeEmail(),
    body("password").isLength({ min: 8 }).withMessage("Password min 8 characters"),
  ],
  validate,
  async (req, res) => {
    try {
      const { name, email, password, phone } = req.body;
      const exists = await User.findOne({ email });
      if (exists) return res.status(409).json({ error: "Email already registered" });
      const passwordHash = await User.hashPassword(password);
      const user = await User.create({
        name,
        email,
        passwordHash,
        phone,
        role: "customer",
      });
      const token = signToken(user);
      res.cookie("token", token, SESSION_COOKIE_OPTIONS);
      res.status(201).json({ token, user: user.toSafeJSON() });
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: "Registration failed" });
    }
  }
);

// POST /api/auth/login
router.post(
  "/login",
  loginLimiter,
  [
    body("email").isEmail().normalizeEmail(),
    body("password").notEmpty(),
  ],
  validate,
  async (req, res) => {
    try {
      const { email, password } = req.body;
      const user = await User.findOne({ email });
      if (!user || !(await user.comparePassword(password))) {
        return res.status(401).json({ error: "Invalid email or password" });
      }
      if (!user.isActive) return res.status(403).json({ error: "Account disabled" });
      const token = signToken(user);
      res.cookie("token", token, SESSION_COOKIE_OPTIONS);
      res.json({ token, user: user.toSafeJSON() });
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
      res.json({ message: "Password updated" });
    } catch (err) {
      res.status(500).json({ error: "Password change failed" });
    }
  }
);

module.exports = router;
