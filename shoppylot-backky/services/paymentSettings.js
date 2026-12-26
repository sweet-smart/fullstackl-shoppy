const PaymentSettings = require("../models/PaymentSettings");
const { isConfigured: isPaystackConfigured } = require("./paymentGateway");

async function getSettings() {
  let doc = await PaymentSettings.findOne({ key: "default" });
  if (!doc) {
    doc = await PaymentSettings.create({ key: "default" });
  }
  return doc;
}

/**
 * Public-safe payload for checkout UI (no secrets).
 */
function toPublic(doc) {
  const p = doc.providers || {};
  const methods = [];

  if (p.paystack && p.paystack.enabled && isPaystackConfigured()) {
    methods.push({
      id: "paystack",
      provider: "paystack",
      label: p.paystack.label || "Card / Bank (Paystack)",
      type: "redirect",
      currencies: ["NGN"],
      channels: p.paystack.channels || {},
    });
  }

  if (p.opay_transfer && p.opay_transfer.enabled) {
    const op = p.opay_transfer;
    methods.push({
      id: "opay_transfer",
      provider: "opay_transfer",
      label: op.label || "OPay / Bank Transfer",
      type: "manual_transfer",
      currencies: [op.currency || "NGN"],
      account: {
        accountNumber: op.accountNumber || "",
        accountName: op.accountName || "",
        bankName: op.bankName || "OPay",
        accountType: op.accountType || "",
        country: op.country || "NG",
        currency: op.currency || "NGN",
      },
      instructions: op.instructions || "",
    });
  }

  return {
    preferredProvider: doc.preferredProvider || "",
    supportedCurrencies: doc.supportedCurrencies || ["NGN"],
    methods,
  };
}

module.exports = { getSettings, toPublic };
