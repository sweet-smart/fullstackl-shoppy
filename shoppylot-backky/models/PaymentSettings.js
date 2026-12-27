const mongoose = require("mongoose");

/**
 * Singleton payment configuration (key: "default").
 * Controls which providers/channels customers see at checkout.
 * Customer-facing flow uses OPay transfer; Paystack remains available
 * server-side for optional future re-enablement.
 */
const paymentSettingsSchema = new mongoose.Schema(
  {
    key: { type: String, default: "default", unique: true, index: true },
    preferredProvider: {
      type: String,
      enum: ["paystack", "opay_transfer", ""],
      default: "opay_transfer",
    },
    providers: {
      paystack: {
        enabled: { type: Boolean, default: false },
        label: { type: String, default: "Card / Bank (Paystack)" },
        channels: {
          card: { type: Boolean, default: true },
          bank: { type: Boolean, default: true },
          ussd: { type: Boolean, default: false },
        },
      },
      opay_transfer: {
        enabled: { type: Boolean, default: true },
        label: { type: String, default: "OPay / Bank Transfer" },
        accountNumber: { type: String, default: "" },
        accountName: { type: String, default: "" },
        bankName: { type: String, default: "OPay" },
        accountType: { type: String, default: "Business OPay Account" },
        country: { type: String, default: "NG" },
        currency: { type: String, default: "NGN" },
        instructions: {
          type: String,
          default:
            "Transfer the exact order amount to the account below. Use the payment reference as your transfer narration. Your order stays pending until we verify the payment.",
        },
      },
    },
    supportedCurrencies: {
      type: [String],
      default: () => ["NGN"],
    },
    notes: { type: String, default: "" },
  },
  { timestamps: true }
);

module.exports = mongoose.model("PaymentSettings", paymentSettingsSchema);
