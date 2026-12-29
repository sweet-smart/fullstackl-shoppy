const mongoose = require("mongoose");
const schema = new mongoose.Schema({
  orderId: { type: mongoose.Schema.Types.ObjectId, ref: "Order", required: true },
  orderItem: { type: Number, required: true },
  userId: { type: mongoose.Schema.Types.ObjectId, default: null },
  tokenHash: { type: String, index: true },
  expiresAt: Date,
  usedAt: Date,
}, { timestamps: true });
schema.index({ orderId: 1, orderItem: 1 }, { unique: true });
module.exports = mongoose.model("ReviewInvite", schema);
