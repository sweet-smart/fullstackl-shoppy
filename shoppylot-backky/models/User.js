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
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true },
    role: { type: String, enum: ["customer", "admin"], default: "customer" },
    phone: String,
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

    // Password reset
    passwordResetTokenHash: String,
    passwordResetExpires: Date,

    // Marketing (opt-in only)
    marketingOptIn: { type: Boolean, default: false },
    marketingOptInAt: Date,
    marketingUnsubscribedAt: Date,
  },
  { timestamps: true }
);

userSchema.methods.comparePassword = async function (plain) {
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
    email: this.email,
    role: this.role,
    phone: this.phone,
    avatarUrl: this.avatarUrl,
    addresses: this.addresses,
    wishlist: this.wishlist,
    emailVerified: !!this.emailVerified,
    marketingOptIn: !!this.marketingOptIn,
    createdAt: this.createdAt,
  };
};

module.exports = mongoose.model("User", userSchema);
