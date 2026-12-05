const jwt = require("jsonwebtoken");
const User = require("../models/User");

function verifyToken(token) {
  return jwt.verify(token, process.env.JWT_SECRET || "dev_secret_change_me");
}

function signToken(user) {
  return jwt.sign(
    { sub: user._id.toString(), role: user.role, email: user.email },
    process.env.JWT_SECRET || "dev_secret_change_me",
    { expiresIn: process.env.JWT_EXPIRES_IN || "7d" }
  );
}

async function protect(req, res, next) {
  try {
    let token = null;
    const header = req.headers.authorization;
    if (header && header.startsWith("Bearer ")) {
      token = header.slice(7);
    } else if (req.cookies && req.cookies.token) {
      token = req.cookies.token;
    }
    if (!token) {
      return res.status(401).json({ error: "Not authenticated" });
    }
    const payload = verifyToken(token);
    const user = await User.findById(payload.sub);
    if (!user || !user.isActive) {
      return res.status(401).json({ error: "User not found or inactive" });
    }
    req.user = user;
    next();
  } catch (err) {
    return res.status(401).json({ error: "Invalid or expired token" });
  }
}

function requireAdmin(req, res, next) {
  if (!req.user || req.user.role !== "admin") {
    return res.status(403).json({ error: "Admin only" });
  }
  next();
}

/** Optional auth – attaches user if token present */
async function optionalAuth(req, res, next) {
  try {
    const header = req.headers.authorization;
    if (header && header.startsWith("Bearer ")) {
      const payload = verifyToken(header.slice(7));
      const user = await User.findById(payload.sub);
      if (user && user.isActive) req.user = user;
    }
  } catch (_) {
    /* ignore */
  }
  next();
}

module.exports = { signToken, verifyToken, protect, requireAdmin, optionalAuth };
