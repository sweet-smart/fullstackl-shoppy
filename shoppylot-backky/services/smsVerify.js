/**
 * Self-managed phone OTP — no Twilio Verify Service SID required.
 *
 * Delivery channels (first available wins):
 * 1. Optional Twilio Programmable SMS (Account SID + Auth Token + From number)
 * 2. Email OTP via existing ShopiLots mailer (when an email is provided)
 * 3. Dev-only: log code to server console when NODE_ENV !== production
 *
 * Env (all optional — system still works without paid SMS):
 *   TWILIO_ACCOUNT_SID
 *   TWILIO_AUTH_TOKEN
 *   TWILIO_FROM_NUMBER   e.g. +15005550006 (Twilio number or Messaging Service sender)
 *
 * Never requires TWILIO_VERIFY_SERVICE_SID.
 */

const crypto = require("crypto");
const https = require("https");

const OTP_TTL_MS = 10 * 60 * 1000; // 10 minutes
const RESEND_COOLDOWN_MS = 60 * 1000;
const MAX_ATTEMPTS = 5;

/** In-memory store when no User document is available yet (pre-registration). */
const pending = new Map(); // phone -> { hash, expires, attempts, lastSent }

function hashCode(code) {
  return crypto.createHash("sha256").update(String(code)).digest("hex");
}

function generateCode() {
  return String(crypto.randomInt(100000, 1000000));
}

function smsConfigured() {
  return !!(
    process.env.TWILIO_ACCOUNT_SID &&
    process.env.TWILIO_AUTH_TOKEN &&
    process.env.TWILIO_FROM_NUMBER
  );
}

function sendTwilioSms(to, body) {
  const sid = process.env.TWILIO_ACCOUNT_SID;
  const token = process.env.TWILIO_AUTH_TOKEN;
  const from = process.env.TWILIO_FROM_NUMBER;
  const auth = Buffer.from(`${sid}:${token}`).toString("base64");
  const payload = new URLSearchParams({ To: to, From: from, Body: body }).toString();

  return new Promise((resolve, reject) => {
    const req = https.request(
      {
        hostname: "api.twilio.com",
        path: `/2010-04-01/Accounts/${sid}/Messages.json`,
        method: "POST",
        headers: {
          Authorization: `Basic ${auth}`,
          "Content-Type": "application/x-www-form-urlencoded",
          "Content-Length": Buffer.byteLength(payload),
        },
      },
      (res) => {
        let data = "";
        res.on("data", (c) => (data += c));
        res.on("end", () => {
          let json = {};
          try {
            json = JSON.parse(data || "{}");
          } catch (_) {}
          if (res.statusCode >= 400) {
            const err = new Error(json.message || `Twilio SMS error ${res.statusCode}`);
            err.status = res.statusCode;
            err.code = json.code;
            return reject(err);
          }
          resolve(json);
        });
      }
    );
    req.on("error", reject);
    req.write(payload);
    req.end();
  });
}

/**
 * Create and deliver an OTP for a phone number.
 * @param {string} e164Phone
 * @param {{ email?: string, user?: object }} opts
 * @returns {{ channel: string, expiresInSec: number, to: string }}
 */
async function sendVerification(e164Phone, opts = {}) {
  const phone = String(e164Phone || "").trim();
  if (!phone.startsWith("+") || phone.length < 8) {
    const e = new Error("Invalid phone number");
    e.status = 400;
    throw e;
  }

  const existing = pending.get(phone);
  if (existing && existing.lastSent && Date.now() - existing.lastSent < RESEND_COOLDOWN_MS) {
    const wait = Math.ceil((RESEND_COOLDOWN_MS - (Date.now() - existing.lastSent)) / 1000);
    const e = new Error(`Please wait ${wait}s before requesting another code.`);
    e.status = 429;
    throw e;
  }

  const code = generateCode();
  const hash = hashCode(code);
  const expires = Date.now() + OTP_TTL_MS;

  pending.set(phone, {
    hash,
    expires,
    attempts: 0,
    lastSent: Date.now(),
  });

  // Persist on user document when available (registration / logged-in)
  if (opts.user && typeof opts.user.save === "function") {
    opts.user.phoneVerifyCodeHash = hash;
    opts.user.phoneVerifyExpires = new Date(expires);
    opts.user.phoneVerifyAttempts = 0;
    opts.user.phoneVerifyLastSentAt = new Date();
    await opts.user.save();
  }

  const message = `Your ShopiLots verification code is ${code}. It expires in 10 minutes.`;
  let channel = null;
  let deliveryError = null;

  // 1) Twilio Programmable SMS (optional — no Verify SID)
  if (smsConfigured()) {
    try {
      await sendTwilioSms(phone, message);
      channel = "sms";
    } catch (err) {
      deliveryError = err.message;
      console.warn("[phoneOtp] Twilio SMS failed:", err.message);
    }
  }

  // 2) Email fallback (uses existing mailer — free if SMTP already configured)
  if (!channel && opts.email) {
    try {
      const { sendEmail, isConfigured } = require("./mailer");
      if (typeof isConfigured === "function" && !isConfigured()) {
        throw new Error("Mailer not configured");
      }
      await sendEmail({
        to: opts.email,
        subject: "Your ShopiLots verification code",
        text: message + `\n\nPhone: ${phone}`,
        html: `<p>Your ShopiLots verification code is <strong>${code}</strong>.</p><p>It expires in 10 minutes.</p><p>Phone: ${phone}</p>`,
        category: "transactional",
      });
      channel = "email";
    } catch (err) {
      deliveryError = deliveryError || err.message;
      console.warn("[phoneOtp] Email OTP failed:", err.message);
    }
  }

  // 3) Development: log code so local testing works with zero paid services
  if (!channel && process.env.NODE_ENV !== "production") {
    console.log(`[phoneOtp] DEV code for ${phone}: ${code}`);
    channel = "dev_console";
  }

  if (!channel) {
    const e = new Error(
      deliveryError ||
        "Could not deliver a verification code. Configure SMTP (email OTP) or set TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN and TWILIO_FROM_NUMBER for SMS. TWILIO_VERIFY_SERVICE_SID is not required."
    );
    e.status = 503;
    throw e;
  }

  return {
    channel,
    expiresInSec: Math.floor(OTP_TTL_MS / 1000),
    to: phone,
    // Never return the code in production responses
    ...(process.env.NODE_ENV !== "production" && channel === "dev_console"
      ? { devHint: "Code logged on the server console" }
      : {}),
  };
}

/**
 * Verify an OTP for a phone number.
 * @returns {{ approved: boolean }}
 */
async function checkVerification(e164Phone, code, opts = {}) {
  const phone = String(e164Phone || "").trim();
  const plain = String(code || "").trim();
  if (!phone || !/^\d{4,8}$/.test(plain)) {
    const e = new Error("Invalid phone or code");
    e.status = 400;
    throw e;
  }

  let record = pending.get(phone);

  // Prefer user document if present
  if (opts.user && opts.user.phoneVerifyCodeHash) {
    record = {
      hash: opts.user.phoneVerifyCodeHash,
      expires: opts.user.phoneVerifyExpires
        ? new Date(opts.user.phoneVerifyExpires).getTime()
        : 0,
      attempts: opts.user.phoneVerifyAttempts || 0,
    };
  }

  if (!record || !record.hash) {
    const e = new Error("No verification code was requested for this number. Send a code first.");
    e.status = 400;
    throw e;
  }

  if (record.expires && Date.now() > record.expires) {
    pending.delete(phone);
    const e = new Error("This code has expired. Request a new one.");
    e.status = 400;
    throw e;
  }

  if ((record.attempts || 0) >= MAX_ATTEMPTS) {
    pending.delete(phone);
    const e = new Error("Too many incorrect attempts. Request a new code.");
    e.status = 429;
    throw e;
  }

  const ok = hashCode(plain) === record.hash;
  if (!ok) {
    record.attempts = (record.attempts || 0) + 1;
    if (opts.user) {
      opts.user.phoneVerifyAttempts = record.attempts;
      await opts.user.save().catch(() => {});
    }
    pending.set(phone, { ...record, lastSent: pending.get(phone)?.lastSent });
    const e = new Error("Incorrect verification code.");
    e.status = 400;
    throw e;
  }

  // Success — clear store
  pending.delete(phone);
  if (opts.user) {
    opts.user.phoneVerifyCodeHash = undefined;
    opts.user.phoneVerifyExpires = undefined;
    opts.user.phoneVerifyAttempts = 0;
    opts.user.phoneVerified = true;
    opts.user.phoneVerifiedAt = new Date();
    opts.user.phone = phone;
    await opts.user.save();
  }

  return { approved: true, status: "approved" };
}

function configured() {
  // Always "available": we can use email or dev console without Twilio Verify
  return true;
}

function deliveryOptions() {
  return {
    sms: smsConfigured(),
    email: true, // depends on mailer at send time
    verifyServiceSidRequired: false,
  };
}

module.exports = {
  configured,
  smsConfigured,
  deliveryOptions,
  sendVerification,
  checkVerification,
};
