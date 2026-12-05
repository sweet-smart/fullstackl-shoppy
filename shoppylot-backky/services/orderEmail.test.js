const assert = require("node:assert/strict");
const { test } = require("node:test");
const nodemailer = require("nodemailer");
const { sendTrackingUpdateEmail } = require("./orderEmail");

const EMAIL_ENV_KEYS = [
  "EMAIL_HOST",
  "EMAIL_PORT",
  "EMAIL_SECURE",
  "EMAIL_USER",
  "EMAIL_PASS",
  "EMAIL_FROM",
];

test("tracking update email includes an escaped event and secure tracking link", async () => {
  const originalValues = Object.fromEntries(
    EMAIL_ENV_KEYS.map((key) => [key, process.env[key]])
  );
  const originalCreateTransport = nodemailer.createTransport;
  let message;
  process.env.EMAIL_HOST = "smtp.example.test";
  process.env.EMAIL_PORT = "587";
  process.env.EMAIL_SECURE = "false";
  process.env.EMAIL_USER = "shop@example.test";
  process.env.EMAIL_PASS = "test-password";
  process.env.EMAIL_FROM = "ShopiLots <shop@example.test>";
  nodemailer.createTransport = () => ({
    sendMail: async (mail) => {
      message = mail;
      return { accepted: [mail.to] };
    },
  });

  try {
    await sendTrackingUpdateEmail("customer@example.test", {
      orderNumber: "SL12345",
      status: "out_for_delivery",
      tracking: {
        carrier: "CJ & Co",
        number: "TRACK123",
        url: "https://t.17track.net/en#nums=TRACK123",
        lastEvent: "<Arrived & sorted>",
      },
    });
  } finally {
    nodemailer.createTransport = originalCreateTransport;
    for (const key of EMAIL_ENV_KEYS) {
      if (originalValues[key] === undefined) delete process.env[key];
      else process.env[key] = originalValues[key];
    }
  }

  assert.equal(message.to, "customer@example.test");
  assert.equal(message.subject, "Tracking update for order SL12345");
  assert.match(message.text, /Status: out for delivery/);
  assert.match(message.text, /TRACK123/);
  assert.match(message.html, /CJ &amp; Co/);
  assert.match(message.html, /&lt;Arrived &amp; sorted&gt;/);
  assert.match(message.html, /href="https:\/\/t\.17track\.net\/en#nums=TRACK123"/);
});

test("tracking update email does not link to insecure tracking URLs", async () => {
  const originalValues = Object.fromEntries(
    EMAIL_ENV_KEYS.map((key) => [key, process.env[key]])
  );
  const originalCreateTransport = nodemailer.createTransport;
  let message;
  process.env.EMAIL_HOST = "smtp.example.test";
  process.env.EMAIL_PORT = "587";
  process.env.EMAIL_USER = "shop@example.test";
  process.env.EMAIL_PASS = "test-password";
  nodemailer.createTransport = () => ({
    sendMail: async (mail) => {
      message = mail;
      return { accepted: [mail.to] };
    },
  });

  try {
    await sendTrackingUpdateEmail("customer@example.test", {
      orderNumber: "SL12345",
      status: "shipped",
      tracking: { url: "javascript:alert(1)" },
    });
  } finally {
    nodemailer.createTransport = originalCreateTransport;
    for (const key of EMAIL_ENV_KEYS) {
      if (originalValues[key] === undefined) delete process.env[key];
      else process.env[key] = originalValues[key];
    }
  }

  assert.doesNotMatch(message.html, /href=/);
  assert.doesNotMatch(message.text, /javascript:/);
});
