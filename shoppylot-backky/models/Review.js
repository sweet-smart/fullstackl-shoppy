const mongoose = require("mongoose");
const { ObjectId } = mongoose.Schema.Types;

const reviewSchema = new mongoose.Schema({
  productId: { type: ObjectId, ref: "Product", required: true, index: true },
  userId: { type: ObjectId, ref: "User", default: null, index: true },
  orderId: { type: ObjectId, ref: "Order" },
  orderItem: Number, // position of the item inside order.items
  authorName: { type: String, default: "" },
  rating: { type: Number, required: true, min: 1, max: 5 },
  title: { type: String, default: "", maxlength: 120 },
  comment: { type: String, default: "", maxlength: 2000 },
  imageUrls: { type: [String], default: [] },
  status: { type: String, enum: ["pending", "approved", "rejected", "hidden", "deleted"], default: "pending", index: true },
  publishedAt: Date,
  helpfulBy: [ObjectId],
  reportedBy: [ObjectId],
  history: [{ action: String, by: String, at: { type: Date, default: Date.now }, previous: String }],
}, { timestamps: true });

reviewSchema.index({ orderId: 1, orderItem: 1 }, { unique: true, partialFilterExpression: { orderId: { $exists: true } } });

module.exports = mongoose.model("Review", reviewSchema);
