const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");
const crypto = require("crypto");

const addressSchema = new mongoose.Schema(
  {
    label: String,
    fullName: String,
    phone: String,
    line1: String,
    line2: String,
    city: String,
    state: String,
    country: { type: String, default: "NG" },
    isDefault: { type: Boolean, default: false },
  },
  { _id: true }
);

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    // Email is optional for phone-only accounts; unique sparse so multiple nulls allowed
    email: {
      type: String,
      unique: true,
      sparse: true,
      lowercase: true,
      trim: true,
      default: undefined,
    },
    passwordHash: { type: String, required: false },
    googleId: { type: String, unique: true, sparse: true, trim: true },
    role: { type: String, enum: ["customer", "admin"], default: "customer" },
    // E.164 phone e.g. +2348012345678 — unique sparse
    phone: {
      type: String,
      unique: true,
      sparse: true,
      trim: true,
      default: undefined,
    },
    phoneVerified: { type: Boolean, default: false },
    phoneVerifiedAt: Date,
    phoneVerifyCodeHash: String,
    phoneVerifyExpires: Date,
    phoneVerifyAttempts: { type: Number, default: 0 },
    phoneVerifyLastSentAt: Date,
    avatarUrl: String,
    addresses: [addressSchema],
    wishlist: [{ type: mongoose.Schema.Types.ObjectId, ref: "Product" }],
    isActive: { type: Boolean, default: true },

    // Email verification
    emailVerified: { type: Boolean, default: false },
    emailVerifiedAt: Date,
    emailVerifyCodeHash: String,
    emailVerifyExpires: Date,
    emailVerifyAttempts: { type: Number, default: 0 },
    emailVerifyLastSentAt: Date,
    welcomeEmailSentAt: Date,

    // Password reset (email token or phone OTP)
    passwordResetTokenHash: String,
    passwordResetExpires: Date,
    passwordResetVia: { type: String, enum: ["email", "phone", null], default: null },

    // TOTP 2FA (authenticator apps — Google Authenticator, Authy, etc.)
    twoFA: {
      enabled: { type: Boolean, default: false },
      secret: { type: String, default: null }, // confirmed secret
      tempSecret: { type: String, default: null }, // pending setup
      enabledAt: Date,
    },

    // Marketing (opt-in only)
    marketingOptIn: { type: Boolean, default: false },
    marketingOptInAt: Date,
    marketingUnsubscribedAt: Date,
  },
  { timestamps: true }
);

userSchema.methods.comparePassword = async function (plain) {
  if (!this.passwordHash) return false;
  return bcrypt.compare(plain, this.passwordHash);
};

userSchema.statics.hashPassword = async function (plain) {
  return bcrypt.hash(plain, 12);
};

userSchema.statics.hashToken = function (plain) {
  return crypto.createHash("sha256").update(String(plain)).digest("hex");
};

userSchema.statics.generateSixDigitCode = function () {
  return String(crypto.randomInt(100000, 1000000));
};

userSchema.methods.toSafeJSON = function () {
  return {
    id: this._id,
    name: this.name,
    email: this.email || "",
    role: this.role,
    phone: this.phone || "",
    avatarUrl: this.avatarUrl,
    addresses: this.addresses,
    wishlist: this.wishlist,
    emailVerified: !!this.emailVerified,
    phoneVerified: !!this.phoneVerified,
    twoFAEnabled: !!(this.twoFA && this.twoFA.enabled),
    hasGoogle: !!this.googleId,
    marketingOptIn: !!this.marketingOptIn,
    createdAt: this.createdAt,
  };
};

/** Consistent email key: lowercase + trim only (no Gmail-dot collapsing). */
userSchema.statics.normalizeEmail = function (email) {
  return String(email || "")
    .trim()
    .toLowerCase();
};

/** Digits-only compare helper; storage should be E.164 with +. */
userSchema.statics.normalizePhone = function (phone) {
  const raw = String(phone || "").trim();
  if (!raw) return "";
  const digits = raw.replace(/[^\d+]/g, "");
  if (digits.startsWith("+")) return "+" + digits.slice(1).replace(/\D/g, "");
  return digits.replace(/\D/g, "");
};

module.exports = mongoose.model("User", userSchema);
