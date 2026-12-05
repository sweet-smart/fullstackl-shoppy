const axios = require("axios");
const cheerio = require("cheerio");

function absolutize(url) {
  if (!url) return null;
  if (url.startsWith("//")) return "https:" + url;
  return url;
}

async function scrapeProductPage(url) {
  const { data: html } = await axios.get(url, {
    timeout: 15000,
    maxRedirects: 5,
    headers: {
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36",
      "Accept-Language": "en-US,en;q=0.9",
    },
  });
  const $ = cheerio.load(html);
  const meta = (name) =>
    $(`meta[property="${name}"]`).attr("content") ||
    $(`meta[name="${name}"]`).attr("content") ||
    "";
  const title =
    meta("og:title") || $("title").first().text().trim() || "Alibaba product";
  const description = meta("og:description") || "";
  const images = [];
  const push = (imageUrl) => {
    imageUrl = absolutize(imageUrl);
    if (imageUrl && imageUrl.startsWith("https://") && !images.includes(imageUrl)) {
      images.push(imageUrl);
    }
  };
  push(meta("og:image"));
  $("img[src*='alicdn.com']").slice(0, 8).each((_, element) => push($(element).attr("src")));
  return { title: title.slice(0, 200), description: description.slice(0, 2000), images };
}

async function fetchProductFromUrl(sourceUrl) {
  const data = await scrapeProductPage(sourceUrl);
  if (!data.images.length) {
    throw new Error("Alibaba did not return any product images");
  }
  return {
    title: data.title,
    description: data.description,
    imageUrls: data.images.slice(0, 8),
    supplier: { name: "Alibaba", sku: "AB-" + Date.now(), sourceUrl },
  };
}

module.exports = { fetchProductFromUrl };
