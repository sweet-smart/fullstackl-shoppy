const PaymentSettings = require("../models/PaymentSettings");
const { isConfigured: isPaystackConfigured } = require("./paymentGateway");

async function getSettings() {
  let doc = await PaymentSettings.findOne({ key: "default" });
  if (!doc) {
    doc = await PaymentSettings.create({
      key: "default",
      preferredProvider: "opay_transfer",
      providers: {
        paystack: {
          enabled: false,
          label: "Card / Bank (Paystack)",
          channels: { card: true, bank: true, ussd: false },
        },
        opay_transfer: {
          enabled: true,
          label: "OPay / Bank Transfer",
          accountNumber: "",
          accountName: "",
          bankName: "OPay",
          accountType: "Business OPay Account",
          country: "NG",
          currency: "NGN",
          instructions:
            "Transfer the exact order amount to the account below. Use the payment reference as your transfer narration. Your order stays pending until we verify the payment.",
        },
      },
    });
  }
  return doc;
}

/**
 * Public-safe payload for checkout UI (no secrets).
 * Paystack is intentionally excluded from the customer-facing method list
 * so checkout only offers the dynamic OPay transfer flow.
 * Paystack code remains on the server for optional future use.
 */
function toPublic(doc) {
  const p = doc.providers || {};
  const methods = [];

  if (p.opay_transfer && p.opay_transfer.enabled !== false) {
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
    preferredProvider: "opay_transfer",
    supportedCurrencies: doc.supportedCurrencies || ["NGN"],
    methods,
  };
}

/**
 * Persist payment settings with explicit $set paths so nested provider
 * fields always write to MongoDB (avoids Mongoose subdoc merge bugs).
 */
async function saveSettings(input) {
  const body = input && input.settings ? input.settings : input || {};
  const $set = {};

  if (body.preferredProvider !== undefined) {
    $set.preferredProvider = String(body.preferredProvider || "opay_transfer");
  }
  if (Array.isArray(body.supportedCurrencies)) {
    $set.supportedCurrencies = body.supportedCurrencies.map(String);
  }
  if (body.notes !== undefined) {
    $set.notes = String(body.notes || "");
  }

  const providers = body.providers || {};

  if (providers.paystack) {
    const ps = providers.paystack;
    if (ps.enabled !== undefined) $set["providers.paystack.enabled"] = !!ps.enabled;
    if (ps.label !== undefined) $set["providers.paystack.label"] = String(ps.label || "");
    if (ps.channels) {
      if (ps.channels.card !== undefined) $set["providers.paystack.channels.card"] = !!ps.channels.card;
      if (ps.channels.bank !== undefined) $set["providers.paystack.channels.bank"] = !!ps.channels.bank;
      if (ps.channels.ussd !== undefined) $set["providers.paystack.channels.ussd"] = !!ps.channels.ussd;
    }
  }

  if (providers.opay_transfer) {
    const op = providers.opay_transfer;
    if (op.enabled !== undefined) $set["providers.opay_transfer.enabled"] = !!op.enabled;
    if (op.label !== undefined) $set["providers.opay_transfer.label"] = String(op.label || "");
    if (op.accountNumber !== undefined) {
      $set["providers.opay_transfer.accountNumber"] = String(op.accountNumber || "").replace(/\D/g, "");
    }
    if (op.accountName !== undefined) {
      $set["providers.opay_transfer.accountName"] = String(op.accountName || "").trim();
    }
    if (op.bankName !== undefined) {
      $set["providers.opay_transfer.bankName"] = String(op.bankName || "OPay").trim() || "OPay";
    }
    if (op.accountType !== undefined) {
      $set["providers.opay_transfer.accountType"] = String(op.accountType || "").trim();
    }
    if (op.country !== undefined) {
      $set["providers.opay_transfer.country"] = String(op.country || "NG").trim() || "NG";
    }
    if (op.currency !== undefined) {
      $set["providers.opay_transfer.currency"] = String(op.currency || "NGN").trim() || "NGN";
    }
    if (op.instructions !== undefined) {
      $set["providers.opay_transfer.instructions"] = String(op.instructions || "").trim();
    }
  }

  if (!Object.keys($set).length) {
    return getSettings();
  }

  const doc = await PaymentSettings.findOneAndUpdate(
    { key: "default" },
    { $set },
    { new: true, upsert: true, setDefaultsOnInsert: true, runValidators: true }
  );
  return doc;
}

module.exports = { getSettings, toPublic, saveSettings, isPaystackConfigured };
