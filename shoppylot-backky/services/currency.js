const axios = require("axios");
const countryToCurrencyPackage = require("country-to-currency");
const countryToCurrency = countryToCurrencyPackage.default || countryToCurrencyPackage;

const RATE_CACHE_MS = 12 * 60 * 60 * 1000;
const SUPPORTED = [
  "NGN", "USD", "EUR", "GBP", "GHS", "ZAR", "CNY", "CAD", "AUD", "AED", "INR", "JPY",
];

let cachedRates = null;
let cachedAt = 0;

function getCountryFromRequest(req) {
  const headers = [
    "cf-ipcountry",
    "x-vercel-ip-country",
    "cloudfront-viewer-country",
    "x-appengine-country",
  ];
  for (const header of headers) {
    const country = String(req.get(header) || "").trim().toUpperCase();
    if (/^[A-Z]{2}$/.test(country) && countryToCurrency[country]) return country;
  }
  return "NG";
}

async function getUsdRates() {
  if (cachedRates && Date.now() - cachedAt < RATE_CACHE_MS) return cachedRates;
  const response = await axios.get("https://open.er-api.com/v6/latest/USD", {
    timeout: 10000,
  });
  if (response.data?.result !== "success" || !response.data.rates) {
    throw new Error("Currency exchange rates are unavailable");
  }
  cachedRates = response.data.rates;
  cachedAt = Date.now();
  return cachedRates;
}

async function getRateFromNgn(currencyCode) {
  const currency = String(currencyCode || "NGN").toUpperCase();
  if (!SUPPORTED.includes(currency)) {
    throw new Error("Unsupported currency: " + currency);
  }
  if (currency === "NGN") {
    return { currency: "NGN", rate: 1, baseCurrency: "NGN", supported: SUPPORTED };
  }
  const rates = await getUsdRates();
  const usdToNgn = Number(rates.NGN);
  const usdToTarget = Number(rates[currency]);
  if (!Number.isFinite(usdToNgn) || usdToNgn <= 0 ||
      !Number.isFinite(usdToTarget) || usdToTarget <= 0) {
    throw new Error("Exchange rate unavailable for " + currency);
  }
  return {
    currency,
    rate: usdToTarget / usdToNgn,
    baseCurrency: "NGN",
    supported: SUPPORTED,
  };
}

async function getCurrencyForCountry(country) {
  const currency = countryToCurrency[country] || "NGN";
  try {
    const result = await getRateFromNgn(
      SUPPORTED.includes(currency) ? currency : "NGN"
    );
    return {
      country,
      currency: result.currency,
      rate: result.rate,
      baseCurrency: "NGN",
      supported: SUPPORTED,
    };
  } catch {
    return {
      country,
      currency: "NGN",
      rate: 1,
      baseCurrency: "NGN",
      supported: SUPPORTED,
    };
  }
}

module.exports = {
  getCountryFromRequest,
  getCurrencyForCountry,
  getRateFromNgn,
  getUsdRates,
  SUPPORTED,
};
