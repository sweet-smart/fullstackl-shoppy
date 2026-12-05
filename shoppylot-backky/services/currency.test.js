const assert = require("node:assert/strict");
const { test } = require("node:test");
const axios = require("axios");
const { getCountryFromRequest, getCurrencyForCountry } = require("./currency");

test("locale uses supported country headers and safely falls back to Nigeria", () => {
  assert.equal(
    getCountryFromRequest({ get: (name) => name === "cf-ipcountry" ? "US" : "" }),
    "US"
  );
  assert.equal(
    getCountryFromRequest({ get: () => "XX" }),
    "NG"
  );
});

test("locale converts NGN prices using the visitor currency rate", async () => {
  const originalGet = axios.get;
  axios.get = async (url) => {
    assert.equal(url, "https://open.er-api.com/v6/latest/USD");
    return { data: { result: "success", rates: { USD: 1, NGN: 1500, EUR: 0.92 } } };
  };
  try {
    const locale = await getCurrencyForCountry("DE");
    assert.equal(locale.currency, "EUR");
    assert.equal(locale.baseCurrency, "NGN");
    assert.equal(locale.rate, 0.92 / 1500);
  } finally {
    axios.get = originalGet;
  }
});
