const mongoose = require("mongoose");
const n = { type: Number, default: 0, min: 0 };
module.exports = mongoose.model("Coupon", new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  code: { type: String, required: true, unique: true, uppercase: true, trim: true },
  type: { type: String, enum: ["percent", "fixed", "shipping"], required: true },
  value: n, // percent, or kobo for fixed
  minKobo: n, maxDiscountKobo: n, usageLimit: n, perCustomer: n, // 0 = no limit
  categories: [String], productIds: [String], // both empty = all products
  startsAt: Date, expiresAt: Date,
  active: { type: Boolean, default: true },
}, { timestamps: true }));
