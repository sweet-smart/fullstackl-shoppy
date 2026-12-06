const mongoose = require("mongoose");

const aliExpressTokenSchema = new mongoose.Schema(
  {
    key: { type: String, default: "primary", unique: true, index: true },
    accessToken: { type: String, required: true },
    refreshToken: { type: String, default: "" },
    accessExpiresAt: { type: Date, default: null },
    refreshExpiresAt: { type: Date, default: null },
    account: { type: String, default: "" },
    sellerId: { type: String, default: "" },
    connectedAt: { type: Date, default: Date.now },
    refreshedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

module.exports = mongoose.model("AliExpressToken", aliExpressTokenSchema);
