/**
 * Paystack only (no Flutterwave).
 * Docs: https://paystack.com/docs/api/
 */
const axios = require("axios");

const BASE = "https://api.paystack.co";

function getSecret() {
  return process.env.PAYSTACK_SECRET_KEY || "";
}

async function initializePayment({ email, amountKobo, reference, callbackUrl, metadata }) {
  if (!getSecret()) {
    // Dev stub when no key is set
    return {
      authorization_url: `${process.env.CLIENT_URL || "http://localhost:5500"}/pages/payment.html?ref=${reference}&stub=1`,
      access_code: "stub",
      reference,
      stub: true,
    };
  }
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
        Authorization: `Bearer ${getSecret()}`,
        "Content-Type": "application/json",
      },
    }
  );
  if (!data.status) throw new Error(data.message || "Paystack init failed");
  return data.data;
}

async function verifyPayment(reference) {
  if (!getSecret()) {
    return { status: "success", amount: null, reference, stub: true };
  }
  const { data } = await axios.get(`${BASE}/transaction/verify/${encodeURIComponent(reference)}`, {
    headers: { Authorization: `Bearer ${getSecret()}` },
  });
  if (!data.status) throw new Error(data.message || "Verify failed");
  return data.data;
}

function verifyWebhookSignature(rawBody, signature) {
  const crypto = require("crypto");
  const hash = crypto.createHmac("sha512", getSecret()).update(rawBody).digest("hex");
  return hash === signature;
}

module.exports = {
  initializePayment,
  verifyPayment,
  verifyWebhookSignature,
};
