const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch (_) { return ""; } };
function source(utm, referrer, ownHost) {
  const r = host(referrer);
  const s = String(utm.utm_source || (r && r !== ownHost ? r : "")).toLowerCase();
  if (!s) return "Direct";
  if (/instagram|^ig$/.test(s)) return "Instagram";
  if (/facebook|^fb$/.test(s)) return "Facebook";
  if (/tiktok/.test(s)) return "TikTok";
  if (/google/.test(s)) return "Google";
  return s.slice(0, 60);
}
// sessions/events: in range. returning: visitor ids seen before it. orders: paid, in range.
function summarize(sessions, events, returning, orders) {
  const ids = new Set(sessions.map((s) => s.visitorId));
  const who = (type) => new Set(events.filter((e) => e.type === type && ids.has(e.visitorId)).map((e) => e.visitorId));
  const rate = (n) => (ids.size ? Math.round((n / ids.size) * 1000) / 10 : 0);
  const buyers = new Set(orders.map((o) => o.visitorId).filter((v) => ids.has(v)));
  const tally = (key) => Object.entries(sessions.reduce((m, s) => {
    const k = key(s);
    if (k) (m[k] = m[k] || new Set()).add(s.visitorId);
    return m;
  }, {})).map(([name, set]) => ({ name, visitors: set.size, buyers: [...set].filter((v) => buyers.has(v)).length }));
  const products = {};
  const row = (id) => (products[id] = products[id] || { name: id, views: 0, sold: 0 });
  events.forEach((e) => {
    if (e.type !== "product_view" || !e.productId) return;
    const p = row(e.productId); p.views++; if (e.label) p.name = e.label;
  });
  orders.forEach((o) => (o.items || []).forEach((i) => { const p = row(String(i.productId)); p.sold += i.qty; p.name = i.title; }));
  const returningCount = [...ids].filter((v) => returning.has(v)).length;
  return {
    visitors: ids.size, sessions: sessions.length, newVisitors: ids.size - returningCount, returningVisitors: returningCount,
    returningPct: rate(returningCount), pageViews: events.filter((e) => e.type === "page_view").length,
    productViews: events.filter((e) => e.type === "product_view").length,
    addToCartRate: rate(who("add_to_cart").size), checkoutRate: rate(who("checkout_start").size),
    conversionRate: rate(buyers.size), abandonedCheckouts: [...who("checkout_start")].filter((v) => !buyers.has(v)).length,
    sources: tally((s) => s.source), campaigns: tally((s) => s.utm && s.utm.utm_campaign),
    products: Object.values(products).sort((a, b) => b.views - a.views).slice(0, 20),
  };
}
module.exports = { source, summarize };
