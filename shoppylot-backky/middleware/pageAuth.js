const User = require("../models/User");
const { verifyToken } = require("./auth");

const COOKIE_OPTIONS = {
  httpOnly: true,
  sameSite: "lax",
  secure: process.env.NODE_ENV === "production",
  path: "/",
};

function requirePageAuth({ adminOnly = false } = {}) {
  return async function pageAuth(req, res, next) {
    const token = req.cookies && req.cookies.token;
    const returnTo = req.originalUrl.replace(/^\//, "");
    const loginPath = adminOnly ? "/admin/login.html" : "/pages/login.html";
    const loginUrl = `${loginPath}?next=${encodeURIComponent(returnTo)}`;
    if (!token) return res.redirect(loginUrl);

    let payload;
    try {
      payload = verifyToken(token);
    } catch {
      res.clearCookie("token", COOKIE_OPTIONS);
      return res.redirect(loginUrl);
    }

    try {
      const user = await User.findById(payload.sub);
      if (!user || !user.isActive) {
        res.clearCookie("token", COOKIE_OPTIONS);
        return res.redirect(loginUrl);
      }
      if (adminOnly && user.role !== "admin") {
        return res.redirect("/pages/account.html");
      }
      req.user = user;
      next();
    } catch (error) {
      next(error);
    }
  };
}

module.exports = { requirePageAuth };
