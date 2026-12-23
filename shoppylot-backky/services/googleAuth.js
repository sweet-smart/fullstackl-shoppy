/**
 * Google OAuth 2.0 (passport-google-oauth20) for ShopiLots.
 * Env: GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_CALLBACK_URL (optional), CLIENT_URL
 */
const passport = require("passport");
const { Strategy: GoogleStrategy } = require("passport-google-oauth20");
const crypto = require("crypto");
const User = require("../models/User");

function isGoogleConfigured() {
  return Boolean(
    String(process.env.GOOGLE_CLIENT_ID || "").trim() &&
      String(process.env.GOOGLE_CLIENT_SECRET || "").trim()
  );
}

function callbackURL() {
  const explicit = String(process.env.GOOGLE_CALLBACK_URL || "").trim();
  if (explicit) return explicit;
  const base = String(process.env.API_PUBLIC_URL || process.env.CLIENT_URL || process.env.RENDER_EXTERNAL_URL || "")
    .split(",")[0]
    .trim()
    .replace(/\/$/, "");
  if (base) return `${base}/api/auth/google/callback`;
  return "http://localhost:4100/api/auth/google/callback";
}

function configureGoogleStrategy() {
  if (!isGoogleConfigured()) {
    console.warn("[google-auth] GOOGLE_CLIENT_ID/SECRET not set — Google sign-in disabled");
    return false;
  }
  passport.use(
    new GoogleStrategy(
      {
        clientID: process.env.GOOGLE_CLIENT_ID,
        clientSecret: process.env.GOOGLE_CLIENT_SECRET,
        callbackURL: callbackURL(),
      },
      async (accessToken, refreshToken, profile, done) => {
        try {
          const email = User.normalizeEmail(
            (profile.emails && profile.emails[0] && profile.emails[0].value) || ""
          );
          const googleId = String(profile.id || "");
          const name =
            profile.displayName ||
            [profile.name && profile.name.givenName, profile.name && profile.name.familyName]
              .filter(Boolean)
              .join(" ") ||
            "ShopiLots customer";
          const avatarUrl =
            (profile.photos && profile.photos[0] && profile.photos[0].value) || "";

          if (!googleId) return done(new Error("Google profile missing id"));

          let user = await User.findOne({ googleId });
          if (!user && email) {
            user = await User.findOne({ email });
            if (user) {
              user.googleId = googleId;
              user.emailVerified = true;
              user.emailVerifiedAt = user.emailVerifiedAt || new Date();
              if (avatarUrl && !user.avatarUrl) user.avatarUrl = avatarUrl;
              await user.save();
            }
          }
          if (!user) {
            if (!email) {
              return done(new Error("Google account did not provide an email address"));
            }
            // Random password — account is Google-only until they set one
            const randomPass = crypto.randomBytes(32).toString("hex");
            const passwordHash = await User.hashPassword(randomPass);
            user = await User.create({
              name,
              email,
              passwordHash,
              googleId,
              avatarUrl: avatarUrl || undefined,
              role: "customer",
              emailVerified: true,
              emailVerifiedAt: new Date(),
            });
          }
          if (!user.isActive) {
            return done(null, false, { message: "Account disabled" });
          }
          return done(null, user);
        } catch (err) {
          return done(err);
        }
      }
    )
  );
  // Session not used for JWT apps, but passport expects these if session is enabled
  passport.serializeUser((user, done) => done(null, user._id || user.id));
  passport.deserializeUser(async (id, done) => {
    try {
      const user = await User.findById(id);
      done(null, user || false);
    } catch (e) {
      done(e);
    }
  });
  console.log("[google-auth] Strategy configured, callback:", callbackURL());
  return true;
}

module.exports = {
  isGoogleConfigured,
  configureGoogleStrategy,
  callbackURL,
  passport,
};
