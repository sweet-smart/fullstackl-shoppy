const { describe, it } = require("node:test");
const assert = require("node:assert/strict");

// Lightweight pure checks for quote shape helpers via mode logic duplication
function labelForMode(ship) {
  const mode = ship.mode || "manual";
  if (mode === "free") return "FREE SHIPPING";
  if (mode === "conditional" && ship.freeShippingMinOrderKobo) return "Conditional free shipping";
  if (mode === "manual" && Number(ship.feeKobo) > 0) return "Shipping";
  if (mode === "supplier") return "Shipping calculated for your destination";
  return "Shipping calculated at checkout";
}

describe("shipping quote labels", () => {
  it("labels free shipping", () => {
    assert.equal(labelForMode({ mode: "free" }), "FREE SHIPPING");
  });
  it("labels conditional free shipping", () => {
    assert.equal(
      labelForMode({ mode: "conditional", freeShippingMinOrderKobo: 6900000 }),
      "Conditional free shipping"
    );
  });
  it("labels manual fee", () => {
    assert.equal(labelForMode({ mode: "manual", feeKobo: 250000 }), "Shipping");
  });
});

describe("locations dataset", () => {
  it("includes major markets", () => {
    const data = require("../data/locations.json");
    const codes = new Set(data.countries.map((c) => c.code));
    for (const code of ["NG", "GH", "US", "GB", "CN", "AE"]) {
      assert.equal(codes.has(code), true);
    }
    assert.ok(data.countries.length >= 40);
  });
});

describe("categories hierarchy", () => {
  it("includes nested electronics and bottoms", () => {
    const data = require("../data/categories.json");
    const byId = Object.fromEntries(data.categories.map((c) => [c.id, c]));
    assert.ok(byId.Tech.subcategories.includes("Smart Glasses"));
    assert.ok(byId.Bottoms.subcategories.includes("Leggings"));
    assert.ok(byId["Plus Size"]);
  });
});
