#!/usr/bin/env node
/**
 * Send a test transactional email via Google SMTP.
 * Usage: node scripts/send-test-email.js you@example.com
 * Requires EMAIL_HOST, EMAIL_USER, EMAIL_PASS in environment or .env
 */
require("dotenv").config();
const { sendEmail, getConfigStatus, isConfigured } = require("../services/mailer");

async function main() {
  const to = process.argv[2];
  const status = getConfigStatus();
  console.log("Email config:", status);
  if (!to) {
    console.error("Usage: node scripts/send-test-email.js recipient@example.com");
    process.exit(1);
  }
  if (!isConfigured()) {
    console.error("Missing configuration:", status.missing.join(", "));
    console.error("Set Google SMTP env vars, then retry. Delivery was NOT simulated.");
    process.exit(2);
  }
  const result = await sendEmail({
    to,
    subject: "ShopiLots test email",
    text: "This is a ShopiLots test email sent via Google SMTP.",
    html: "<p>This is a <strong>ShopiLots</strong> test email sent via Google SMTP.</p>",
    category: "transactional",
  });
  console.log("Provider accepted message:", result);
}

main().catch((err) => {
  console.error("Send failed:", err.message);
  process.exit(1);
});
