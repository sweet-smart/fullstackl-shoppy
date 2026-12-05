/**
 * Paystack only (no Flutterwave).
 * Docs: https://paystack.com/docs/api/
 */
const axios = require("axios");

const BASE = "https://api.paystack.co";

function getSecret() {
  return process.env.PAYSTACK_SECRET_KEY || "";
}

function requireSecret() {
  const secret = getSecret();
  if (!secret) {
    const error = new Error("Paystack is not configured. Set PAYSTACK_SECRET_KEY on the server.");
    error.code = "PAYSTACK_NOT_CONFIGURED";
    throw error;
  }
  return secret;
}

async function initializePayment({ email, amountKobo, reference, callbackUrl, metadata }) {
  const secret = requireSecret();
  const { data } = await axios.post(
    `${BASE}/transaction/initialize`,
    {
      email,
      amount: amountKobo,
      reference,
      callback_url: callbackUrl,
      metadata,
      currency: "NGN",
    },
    {
      headers: {
        Authorization: `Bearer ${secret}`,
        "Content-Type": "application/json",
      },
    }
  );
  if (!data.status) throw new Error(data.message || "Paystack init failed");
  return data.data;
}

async function verifyPayment(reference) {
  const secret = requireSecret();
  const { data } = await axios.get(`${BASE}/transaction/verify/${encodeURIComponent(reference)}`, {
    headers: { Authorization: `Bearer ${secret}` },
  });
  if (!data.status) throw new Error(data.message || "Verify failed");
  return data.data;
}

function verifyWebhookSignature(rawBody, signature) {
  const secret = getSecret();
  if (!secret || !signature) return false;
  const crypto = require("crypto");
  const hash = crypto.createHmac("sha512", secret).update(rawBody).digest("hex");
  return hash === signature;
}

module.exports = {
  isConfigured: () => Boolean(getSecret()),
  initializePayment,
  verifyPayment,
  verifyWebhookSignature,
};
