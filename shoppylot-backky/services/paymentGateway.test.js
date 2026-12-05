const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { test } = require("node:test");
const axios = require("axios");
const {
  initializePayment,
  verifyWebhookSignature,
  isConfigured,
} = require("./paymentGateway");

test("Paystack checkout fails closed when no server key is configured", async () => {
  const originalSecret = process.env.PAYSTACK_SECRET_KEY;
  delete process.env.PAYSTACK_SECRET_KEY;
  try {
    assert.equal(isConfigured(), false);
    await assert.rejects(
      initializePayment({
        email: "customer@example.com",
        amountKobo: 250000,
        reference: "SL_test",
        callbackUrl: "https://shop.example/pages/order-confirmed.html",
      }),
      /PAYSTACK_SECRET_KEY/
    );
    assert.equal(verifyWebhookSignature(Buffer.from("{}"), "invalid"), false);
  } finally {
    if (originalSecret === undefined) delete process.env.PAYSTACK_SECRET_KEY;
    else process.env.PAYSTACK_SECRET_KEY = originalSecret;
  }
});

test("Paystack checkout initializes a real NGN transaction", async () => {
  const originalSecret = process.env.PAYSTACK_SECRET_KEY;
  const originalPost = axios.post;
  process.env.PAYSTACK_SECRET_KEY = "test-paystack-secret";
  axios.post = async (url, body, options) => {
    assert.equal(url, "https://api.paystack.co/transaction/initialize");
    assert.equal(body.currency, "NGN");
    assert.equal(body.amount, 250000);
    assert.equal(options.headers.Authorization, "Bearer test-paystack-secret");
    return {
      data: {
        status: true,
        data: { authorization_url: "https://checkout.paystack.com/test" },
      },
    };
  };

  try {
    const result = await initializePayment({
      email: "customer@example.com",
      amountKobo: 250000,
      reference: "SL_test",
      callbackUrl: "https://shop.example/pages/order-confirmed.html",
    });
    assert.equal(result.authorization_url, "https://checkout.paystack.com/test");
    assert.equal(isConfigured(), true);
  } finally {
    axios.post = originalPost;
    if (originalSecret === undefined) delete process.env.PAYSTACK_SECRET_KEY;
    else process.env.PAYSTACK_SECRET_KEY = originalSecret;
  }
});

test("Paystack webhook signatures are checked with the server secret", () => {
  const originalSecret = process.env.PAYSTACK_SECRET_KEY;
  const payload = Buffer.from('{"event":"charge.success"}');
  process.env.PAYSTACK_SECRET_KEY = "test-paystack-secret";
  const signature = crypto
    .createHmac("sha512", process.env.PAYSTACK_SECRET_KEY)
    .update(payload)
    .digest("hex");
  try {
    assert.equal(verifyWebhookSignature(payload, signature), true);
    assert.equal(verifyWebhookSignature(payload, "wrong-signature"), false);
  } finally {
    if (originalSecret === undefined) delete process.env.PAYSTACK_SECRET_KEY;
    else process.env.PAYSTACK_SECRET_KEY = originalSecret;
  }
});
