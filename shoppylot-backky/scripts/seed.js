require("../config/loadEnv")();
const connectDB = require("../config/db");
const User = require("../models/User");

async function seed() {
  const email = String(process.env.ADMIN_EMAIL || "").trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD || "";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 12) {
    throw new Error("Set a valid ADMIN_EMAIL and an ADMIN_PASSWORD of at least 12 characters in .env before seeding.");
  }

  await connectDB();
  const existingUser = await User.findOne({ email });
  if (existingUser) {
    if (existingUser.role !== "admin") {
      throw new Error("ADMIN_EMAIL is already used by a non-admin account.");
    }
    console.log("Admin account already exists; its password was not changed.");
    process.exit(0);
  }

  await User.create({
    name: "Admin",
    email,
    passwordHash: await User.hashPassword(password),
    role: "admin",
  });
  console.log("Admin account created. Sign in at /admin/login.html.");
  process.exit(0);
}

seed().catch((e) => {
  console.error(e);
  process.exit(1);
});
