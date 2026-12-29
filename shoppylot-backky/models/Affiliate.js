const { Schema, model } = require("mongoose");
const id = (ref) => ({ type: Schema.Types.ObjectId, ref, index: true });
const make = (name, def) => model(name, new Schema(def, { timestamps: true }));

const Affiliate = make("Affiliate", {
  name: String, email: { type: String, unique: true, lowercase: true }, phone: String,
  passwordHash: String, country: String, currency: String,
  username: { type: String, unique: true }, bio: String, socials: String, payment: String,
  status: { type: String, enum: ["pending", "approved", "rejected", "suspended"], default: "pending" },
  emailVerified: { type: Boolean, default: false },
  verifyHash: String, resetHash: String, resetExpires: Date,
  code: { type: String, unique: true, sparse: true }, codeActive: { type: Boolean, default: true },
  rate: Number,
  history: [{ status: String, message: String, by: String, at: { type: Date, default: Date.now } }],
});
const Click = make("AffiliateClick", { affiliate: id("Affiliate"), campaign: id("AffiliateCampaign"), visitor: String, path: String });
const Referral = make("AffiliateReferral", {
  affiliate: id("Affiliate"), campaign: id("AffiliateCampaign"),
  order: { type: Schema.Types.ObjectId, ref: "Order", unique: true },
  code: String, rate: Number, baseKobo: Number, commissionKobo: Number, flagged: String,
  status: { type: String, default: "pending" }, deliveredAt: Date,
});
const payoutSchema = new Schema({
  affiliate: { type: Schema.Types.ObjectId, ref: "Affiliate" }, amountKobo: Number, reference: String,
  status: { type: String, enum: ["requested", "paid", "rejected"], default: "requested" },
}, { timestamps: true });
// only one open request per affiliate, so a double click cannot withdraw twice
payoutSchema.index({ affiliate: 1 }, { unique: true, partialFilterExpression: { status: "requested" } });
const Payout = model("AffiliatePayout", payoutSchema);
const Campaign = make("AffiliateCampaign", { name: String, description: String, rate: Number, starts: Date, ends: Date, image: String });
const PrRequest = make("AffiliatePr", {
  affiliate: id("Affiliate"), product: String, options: String, plan: String, proof: String, tracking: String,
  status: { type: String, default: "requested" },
});
const Settings = make("AffiliateSettings", {
  rate: { type: Number, default: 10 }, windowDays: { type: Number, default: 30 },
  holdDays: { type: Number, default: 14 }, minPayoutKobo: { type: Number, default: 500000 },
  firstClick: { type: Boolean, default: false },
});
module.exports = { Affiliate, Click, Referral, Payout, Campaign, PrRequest, Settings };
