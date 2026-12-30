const Coupon = require("../models/Coupon");
const Order = require("../models/Order");
const fail = (m) => Object.assign(new Error(m), { couponError: true });

function computeDiscount(c, lines, shippingKobo, now = new Date()) {
  if (!c || !c.active) throw fail("Coupon code is not valid.");
  if (c.startsAt && now < c.startsAt) throw fail("This coupon is not active yet.");
  if (c.expiresAt && now > c.expiresAt) throw fail("Coupon has expired.");
  const all = !c.categories.length && !c.productIds.length;
  const eligible = lines.filter((l) => all || c.productIds.includes(l.productId) || c.categories.includes(l.category));
  const base = eligible.reduce((s, l) => s + l.totalKobo, 0);
  if (!base) throw fail("Coupon is not valid for these products.");
  if (lines.reduce((s, l) => s + l.totalKobo, 0) < c.minKobo) throw fail("Minimum purchase requirement not met.");
  // Free shipping applies to the whole order once any item qualifies
  let d = c.type === "shipping" ? shippingKobo : c.type === "fixed" ? c.value : Math.round(base * c.value / 100);
  if (c.type !== "shipping") d = Math.min(d, base);
  if (c.maxDiscountKobo) d = Math.min(d, c.maxDiscountKobo);
  return d;
}

// Only paid orders count as redemptions
async function applyCoupon(code, lines, shippingKobo, email) {
  const c = await Coupon.findOne({ code: String(code).trim().toUpperCase() });
  const discountKobo = computeDiscount(c, lines, shippingKobo);
  const paid = { couponCode: c.code, paymentStatus: "paid" };
  if (c.usageLimit && (await Order.countDocuments(paid)) >= c.usageLimit) throw fail("Coupon usage limit reached.");
  if (c.perCustomer && email && (await Order.countDocuments({ ...paid, "address.email": email })) >= c.perCustomer)
    throw fail("You have already used this coupon.");
  return { code: c.code, discountKobo };
}
module.exports = { computeDiscount, applyCoupon };
