const mongoose = require("mongoose");

const orderItemSchema = new mongoose.Schema(
  {
    productId: { type: mongoose.Schema.Types.ObjectId, ref: "Product" },
    title: String,
    priceKobo: Number,
    qty: { type: Number, min: 1 },
    imageUrl: String,
    supplierName: String,
    supplierSku: String,
  },
  { _id: false }
);

const orderSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", index: true },
    orderNumber: { type: String, unique: true, index: true },
    items: [orderItemSchema],
    totalKobo: { type: Number, required: true },
    shippingKobo: { type: Number, default: 0 },
    address: {
      fullName: String,
      phone: String,
      line1: String,
      city: String,
      state: String,
      country: { type: String, default: "NG" },
      note: String,
    },
    status: {
      type: String,
      enum: [
        "pending",
        "paid",
        "processing",
        "shipped",
        "out_for_delivery",
        "delivered",
        "cancelled",
        "refunded",
      ],
      default: "pending",
      index: true,
    },
    tracking: {
      carrier: String,
      number: String,
      url: String,
      lastEvent: String,
      lastEventAt: Date,
    },
    supplierOrderRef: String,
    paymentRef: String,
  },
  { timestamps: true }
);

orderSchema.statics.generateOrderNumber = function () {
  const n = Math.floor(10000 + Math.random() * 90000);
  return "SL" + n;
};

module.exports = mongoose.model("Order", orderSchema);
