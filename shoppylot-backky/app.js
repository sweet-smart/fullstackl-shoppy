
const path = require("path");
const fs = require("fs");
require("./config/loadEnv")();

const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const morgan = require("morgan");
const cookieParser = require("cookie-parser");

const connectDB = require("./config/db");
const { apiLimiter } = require("./middleware/rateLimit");
const { requirePageAuth } = require("./middleware/pageAuth");
const { getCountryFromRequest, getCurrencyForCountry, getRateFromNgn } = require("./services/currency");

const authRoutes = require("./routes/auth");
const productRoutes = require("./routes/products");
const supportRoutes = require("./routes/support");
const campaignRoutes = require("./routes/campaigns");
const categoryRoutes = require("./routes/categories");
const cartRoutes = require("./routes/cart");
const checkoutRoutes = require("./routes/checkout");
const orderRoutes = require("./routes/orders");
const messageRoutes = require("./routes/messages");
const adminRoutes = require("./routes/admin");
const uploadRoutes = require("./routes/upload");
const paymentRoutes = require("./routes/payments");
const aliexpressRoutes = require("./routes/aliexpress");
const affiliateRoutes = require("./routes/affiliate");
const footerRoutes = require("./routes/footer");

const { router: paystackWebhook } = require("./webhooks/paystack");

const { startStockSyncJob } = require("./jobs/syncStock");
const { startTrackingSyncJob } = require("./jobs/syncTracking");

const {
  resolveClientUrl,
  resolveFrontendPath,
  resolvePort,
} = require("./config/runtimeConfig");

const app = express();
const PORT = resolvePort(process.env);
const CLIENT_URL = resolveClientUrl(process.env, PORT);

if (CLIENT_URL) {
  process.env.CLIENT_URL = CLIENT_URL;
}

// ==========================================
// FRONTEND CONFIGURATION
// ==========================================

const frontendPath = resolveFrontendPath(process.env, __dirname);

const adminPath = path.join(frontendPath, "admin");

const pagesPath = path.join(adminPath, "pages");

const loginFile = path.join(frontendPath, "pages", "login.html");
const legacyLoginFile = path.join(pagesPath, "login.html");

const adminLoginFile = path.join(adminPath, "login.html");
const adminDashboardFile = path.join(adminPath, "dashboard.html");

console.log("Frontend directory:", frontendPath);
console.log("Admin directory:", adminPath);
console.log("Login file:", loginFile);

// ==========================================
// SECURITY MIDDLEWARE
// ==========================================

app.use(
  helmet({
    crossOriginResourcePolicy: {
      policy: "cross-origin",
    },
    contentSecurityPolicy: false,
  })
);

// ==========================================
// CORS CONFIGURATION
// ==========================================

app.use(
  cors({
    origin: true,
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: [
      "Content-Type",
      "Authorization",
      "Accept",
    ],
  })
);

app.options("*", cors());

// ==========================================
// GENERAL MIDDLEWARE
// ==========================================

app.use(
  morgan(
    process.env.NODE_ENV === "production"
      ? "combined"
      : "dev"
  )
);

app.use(cookieParser());

// Affiliate ?ref= tracking
app.use(require("./services/affiliate").track);

// Passport (Google OAuth) — no server session required when using JWT cookies
try {
  const { passport } = require("./services/googleAuth");
  app.use(passport.initialize());
} catch (e) {
  console.warn("[app] passport not available:", e.message);
}

// ==========================================
// PAYSTACK WEBHOOK
// ==========================================

app.use(
  "/webhooks/paystack",
  express.raw({ type: "*/*" }),
  paystackWebhook
);

// ==========================================
// BODY PARSERS
// ==========================================

app.use(express.json({ limit: "1mb" }));

app.use(
  express.urlencoded({
    extended: true,
  })
);

// ==========================================
// API RATE LIMITER
// ==========================================

app.use("/api", apiLimiter);

// ==========================================
// UPLOADS
// ==========================================

app.use(
  "/uploads",
  express.static(
    path.join(__dirname, "uploads")
  )
);

app.use(
  "/assets",
  express.static(
    path.join(frontendPath, "assets")
  )
);

// ==========================================
// HEALTH CHECK
// ==========================================

app.get("/health", (req, res) => {
  res.status(200).json({
    ok: true,
    service: "shopilots-api",
  });
});

app.get("/api/locale", async (req, res, next) => {
  try {
    const country = getCountryFromRequest(req);
    res.json(await getCurrencyForCountry(country));
  } catch (error) {
    next(error);
  }
});

// Display-only conversion rate from NGN (does not change stored prices or Paystack)
app.get("/api/locale/currency/:code", async (req, res, next) => {
  try {
    res.json(await getRateFromNgn(req.params.code));
  } catch (error) {
    res.status(400).json({ error: error.message || "Unsupported currency" });
  }
});

// ==========================================
// API ROUTES
// ==========================================

app.use("/api/auth", authRoutes);
app.use("/api/products", productRoutes);
app.use("/api/support", supportRoutes);
app.use("/api/campaigns", campaignRoutes);
app.use("/api/categories", categoryRoutes);
app.use("/api/cart", cartRoutes);
app.use("/api/checkout", checkoutRoutes);
app.use("/api/orders", orderRoutes);
app.use("/api/messages", messageRoutes);
app.use("/api/coupons", require("./routes/coupons"));
app.use("/api/analytics", require("./routes/analytics"));
app.use("/api/admin", adminRoutes);
app.use("/api/upload", uploadRoutes);
app.use("/api/payments", paymentRoutes);
app.use("/api/aliexpress", aliexpressRoutes);
app.use("/api/affiliate", affiliateRoutes);
app.use("/api/footer", footerRoutes);

// ==========================================
// ADMIN LOGIN PAGE
// ==========================================

app.get(
  ["/admin/login", "/admin/login.html"],
  (_req, res) => {
    if (fs.existsSync(adminLoginFile)) {
      return res.sendFile(adminLoginFile);
    }

    return res.status(404).send("Admin login page not found.");
  }
);

// ==========================================
// ADMIN DASHBOARD PAGE
// ==========================================

app.get(["/admin", "/admin/"], (req, res) => {
  if (fs.existsSync(adminDashboardFile)) {
    return res.sendFile(adminDashboardFile);
  }

  return res.status(404).send("Admin dashboard not found.");
});

// ==========================================
// LEGACY ADMIN CART REDIRECT
// ==========================================

app.get("/admin/cart.html", (_req, res) => {
  res.redirect(302, "/pages/cart.html");
});

// ==========================================
// PUBLIC PAGE PATHS
// ==========================================

const publicPagePaths = new Set([
  "/",
  "/index.html",

  // Login and registration
  "/login",
  "/login.html",
  "/register",
  "/register.html",
  "/pages/login",
  "/pages/login.html",
  "/pages/register",
  "/pages/register.html",

  // Affiliate portal (handles its own JWT auth — must NOT use customer pageAuth)
  "/affiliate",
  "/affiliate/",
  "/affiliate/index.html",
  "/affiliate/login",
  "/affiliate/register",
  "/affiliate/dashboard",
  "/affiliate/forgot",
  "/affiliate/reset",
  "/affiliate/verify",
  "/affiliate/portal.css",
  "/affiliate/portal.js",

  // Public storefront pages
  "/pages/categories.html",
  "/pages/contact.html",
  "/pages/flash-sale.html",
  "/pages/help.html",
  "/pages/new-arrivals.html",
  "/pages/product.html",
  "/pages/shop.html",
  "/pages/best-sellers.html",

  // Customer pages
  // Private data is loaded through authenticated API requests.
  "/pages/account.html",
  "/pages/cart.html",
  "/pages/wishlist.html",
  "/pages/checkout.html",
  "/pages/payment.html",
  "/pages/order-confirmed.html",
  "/pages/track-order.html",
]);

// ==========================================
// PAGE AUTHENTICATION
// ==========================================

app.use((req, res, next) => {
  if (req.method !== "GET" && req.method !== "HEAD") {
    return next();
  }

  const requestPath =
    req.path.toLowerCase().replace(/\/+$/, "") || "/";

  if (
    // Public pages
    publicPagePaths.has(requestPath) ||

    // API routes handle their own authentication
    requestPath === "/api" ||
    requestPath.startsWith("/api/") ||

    // Admin HTML pages use admin-gate.js
    requestPath === "/admin" ||
    requestPath.startsWith("/admin/") ||

    // Affiliate portal (own auth)
    requestPath === "/affiliate" ||
    requestPath.startsWith("/affiliate/") ||

    // Uploaded files
    requestPath === "/uploads" ||
    requestPath.startsWith("/uploads/") ||

    // Static assets such as CSS, JS, images and fonts
    (
      path.extname(requestPath) &&
      path.extname(requestPath) !== ".html"
    )
  ) {
    return next();
  }

  return requirePageAuth()(req, res, next);
});


// ==========================================
// AFFILIATE PORTAL SPA
// ==========================================
// Serve portal assets and rewrite /affiliate/* HTML routes to index.html
const affiliateDir = path.join(frontendPath, "affiliate");
app.use(
  "/affiliate",
  express.static(affiliateDir, {
    index: false,
    extensions: ["html", "css", "js"],
  })
);
app.get(["/affiliate", "/affiliate/", "/affiliate/*"], (req, res, next) => {
  // Let real static files (css/js) pass through; only HTML/path routes get SPA
  const ext = path.extname(req.path).toLowerCase();
  if (ext && ext !== ".html") return next();
  const indexFile = path.join(affiliateDir, "index.html");
  if (fs.existsSync(indexFile)) return res.sendFile(indexFile);
  return next();
});

// ==========================================
// SERVE FRONTEND STATIC FILES
// ==========================================

app.use(
  express.static(frontendPath, {
    index: ["index.html"],
    extensions: ["html"],
  })
);

// ==========================================
// SERVE OLDER STOREFRONT PAGES
// ==========================================

app.use(
  "/pages",
  express.static(path.join(adminPath, "pages"), {
    extensions: ["html"],
  })
);

// ==========================================
// SERVE ADMIN STATIC FILES
// ==========================================

app.use(
  "/admin",
  express.static(adminPath, {
    index: ["index.html"],
    extensions: ["html"],
  })
);

// ==========================================
// LOGIN PAGE
// ==========================================

app.get(
  ["/login", "/login.html"],
  (req, res) => {
    if (fs.existsSync(loginFile)) {
      return res.sendFile(loginFile);
    }

    if (fs.existsSync(legacyLoginFile)) {
      return res.sendFile(legacyLoginFile);
    }

    console.error("LOGIN PAGE NOT FOUND:", loginFile);

    return res.status(404).send(`
      <h1>Login page not found</h1>
      <p>Expected location: ${loginFile} or ${legacyLoginFile}</p>
    `);
  }
);

// ==========================================
// HOME PAGE
// ==========================================

app.get("/", (req, res) => {
  const indexFile = path.join(
    frontendPath,
    "index.html"
  );

  if (fs.existsSync(indexFile)) {
    return res.sendFile(indexFile);
  }

  if (fs.existsSync(loginFile)) {
    return res.sendFile(loginFile);
  }

  return res.status(404).send(
    "Frontend index.html or admin/pages/login.html not found."
  );
});

// ==========================================
// 404 HANDLER
// ==========================================

app.use((req, res) => {
  if (req.path.startsWith("/api")) {
    return res.status(404).json({
      error: "API endpoint not found",
      path: req.originalUrl,
    });
  }

  return res.status(404).send(`
    <h1>404 - Page Not Found</h1>
    <p>Requested URL: ${req.originalUrl}</p>
  `);
});

// ==========================================
// GLOBAL ERROR HANDLER
// ==========================================

app.use((err, req, res, next) => {
  console.error("SERVER ERROR:", err);

  if (res.headersSent) {
    return next(err);
  }

  res.status(err.status || 500).json({
    error: err.message || "Internal server error",
  });
});

// ==========================================
// START SERVER
// ==========================================

async function start() {
  try {
    await connectDB();

    startStockSyncJob();
    startTrackingSyncJob();

    app.listen(PORT, () => {
      console.log("----------------------------------");
      console.log("ShopiLots server started");
      console.log(`API: http://localhost:${PORT}`);
      console.log(`Login: http://localhost:${PORT}/login.html`);
      console.log(`Admin: http://localhost:${PORT}/admin`);
      console.log(`Frontend: ${frontendPath}`);
      console.log("----------------------------------");
    });

  } catch (err) {
    console.error("Failed to start server:", err);
    process.exit(1);
  }
}

start();

module.exports = app;
