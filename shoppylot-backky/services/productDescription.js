const cheerio = require("cheerio");

const KNOWN_TAGS = new Set([
  "a", "article", "b", "blockquote", "body", "br", "caption", "div", "em",
  "figcaption", "figure", "footer", "h1", "h2", "h3", "h4", "h5", "h6",
  "head", "header", "hr", "html", "i", "img", "li", "main", "ol", "p",
  "pre", "section", "small", "span", "strong", "sub", "sup", "table", "tbody",
  "td", "tfoot", "th", "thead", "tr", "u", "ul",
  "embed", "iframe", "math", "noscript", "object", "script", "style", "svg",
  "template",
]);
const BLOCK_TAGS =
  "article,blockquote,div,figcaption,figure,footer,h1,h2,h3,h4,h5,h6,header,hr,li,ol,p,section,table,tbody,tr,ul";
const MARKUP_TAGS =
  "a|article|b|blockquote|br|caption|div|em|figcaption|figure|footer|h[1-6]|head|header|hr|html|i|img|li|main|ol|p|pre|section|small|span|strong|sub|sup|table|tbody|td|tfoot|th|thead|tr|u|ul";

function normalizeUnknownMarkup(value) {
  const unwrapped = value.replace(
    /<([a-z][\w:-]*)(\s[^<>]*)?>([\s\S]*?)<\/\1\s*>/gi,
    (match, tagName, attributes = "", content) => {
      if (KNOWN_TAGS.has(tagName.toLowerCase())) return match;
      if (attributes && !attributes.includes("=")) {
        return ` ${tagName}${attributes} ${content} `;
      }
      return content;
    }
  );

  return unwrapped.replace(/<([^<>]+)>/g, (match, rawTag) => {
    const token = rawTag.trim();
    const parsedTag = token.match(/^\/?([a-z][\w:-]*)\b/i);
    if (!parsedTag) return match;
    const tagName = parsedTag[1].toLowerCase();
    if (KNOWN_TAGS.has(tagName)) return match;
    if (token.startsWith("/")) return " ";

    const remainder = token.slice(parsedTag[0].length);
    if (/\s+[a-z_:][\w:.-]*\s*=/.test(remainder)) return " ";
    return ` ${parsedTag[1]}${remainder} `;
  });
}

function cleanProductDescription(value) {
  let source = String(value ?? "").slice(0, 50000);
  let text = source;

  for (let pass = 0; pass < 3; pass += 1) {
    const markup = normalizeUnknownMarkup(source);
    const $ = cheerio.load(markup, { decodeEntities: true }, false);
    $("script,style,noscript,template,iframe,object,embed,svg,math").remove();
    $("br,hr").replaceWith("\n");
    $("td,th").each((_, cell) => $(cell).append(" | "));
    $("li").each((_, item) => {
      const content = $(item).text().trim();
      $(item).replaceWith($("<span>").text(content ? `• ${content}\n` : ""));
    });
    $(BLOCK_TAGS).each((_, element) => $(element).append("\n"));
    text = $.root().text();
    if (!new RegExp(`<\\/?(?:${MARKUP_TAGS})\\b`, "i").test(text)) break;
    source = text;
  }

  // Decode common HTML entities that may remain after cheerio
  text = text
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, code) => {
      const n = Number(code);
      return Number.isFinite(n) && n > 31 ? String.fromCharCode(n) : " ";
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const n = parseInt(hex, 16);
      return Number.isFinite(n) && n > 31 ? String.fromCharCode(n) : " ";
    });

  return text
    .replace(/\u00a0/g, " ")
    .replace(/\r\n?/g, "\n")
    .replace(/[\u200B\uFEFF\uFFFD]/g, "")
    // Remove leftover angle-bracket / arrow / square-bracket markup artifacts
    // that appear between ordinary words (e.g. "word >< word", "word -> word",
    // "word [] word", "word <> word"). Preserve legitimate punctuation.
    .replace(/([A-Za-z0-9])\s*[<>]+\s*([A-Za-z0-9])/g, "$1 $2")
    .replace(/([A-Za-z0-9])\s*[-–—]{0,2}>\s*([A-Za-z0-9])/g, "$1 $2")
    .replace(/([A-Za-z0-9])\s*<[-–—]{0,2}\s*([A-Za-z0-9])/g, "$1 $2")
    .replace(/([A-Za-z0-9])\s*\[+\s*\]+\s*([A-Za-z0-9])/g, "$1 $2")
    .replace(/([A-Za-z0-9])\s*\{+\s*\}+\s*([A-Za-z0-9])/g, "$1 $2")
    // Collapse sequences of pure symbol noise that sit alone between spaces
    .replace(/\s+[<>\[\]{}|\\\/]{1,4}\s+/g, " ")
    // Drop isolated pure-numeric tokens that are common leftovers from HTML
    // attributes / image dimensions (e.g. " 120 80 1 0 ") while keeping
    // measurements that include units or sit next to letters (e.g. "1.5 m").
    .replace(/(^|\n)\s*(?:\d+(?:\.\d+)?\s+){3,}\d+(?:\.\d+)?\s*(?=\n|$)/g, "$1")
    .replace(/[\t\f\v ]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .trim()
    .slice(0, 10000);
}

module.exports = { cleanProductDescription };
