(function () {
  if (location.pathname.indexOf("/admin") === 0 || navigator.doNotTrack === "1" || navigator.globalPrivacyControl) return;
  try {
    var ls = localStorage, q = new URLSearchParams(location.search);
    if (ls.getItem("shopilots_no_tracking")) return;
    var uuid = function () {
      return "10000000-1000-4000-8000-100000000000".replace(/[018]/g, function (c) {
        return (c ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (c / 4)))).toString(16);
      });
    };
    var vid = ls.getItem("shopilots_vid") || uuid(); ls.setItem("shopilots_vid", vid);
    var session = function () {
      var s = JSON.parse(ls.getItem("shopilots_sid") || "null");
      if (!s || Date.now() - s.t > 18e5) s = { id: uuid() };
      s.t = Date.now(); ls.setItem("shopilots_sid", JSON.stringify(s)); return s.id;
    };
    var utm = {}; q.forEach(function (v, k) { if (k.indexOf("utm_") === 0) utm[k] = v; });
    if (!utm.utm_source) { if (q.get("fbclid")) utm.utm_source = "facebook"; if (q.get("ttclid")) utm.utm_source = "tiktok"; if (q.get("gclid")) utm.utm_source = "google"; }
    var send = function (type, extra) {
      ShopiLotsAPI.track(Object.assign({ type: type, visitorId: vid, sessionId: session(), path: location.pathname + location.search, referrer: document.referrer, utm: utm }, extra)).catch(function () {});
    };
    send("page_view", { label: location.pathname });
    var pid = q.get("id") || q.get("slug");
    if (/product\.html/.test(location.pathname) && pid) setTimeout(function () {
      send("product_view", { productId: pid, label: document.title.split(" | ")[0] });
    }, 2500);
    if (q.get("cat")) send("category_view", { label: q.get("cat") });
    if (q.get("q")) send("search", { label: q.get("q") });
    var checkout = /checkout\.html/.test(location.pathname);
    if (checkout) send("checkout_start");
    var cart = function () {
      var m = {};
      JSON.parse(ls.getItem("shopilots_cart") || "[]").forEach(function (i) { var k = i.name || i.id; m[k] = (m[k] || 0) + (i.qty || 1); });
      return m;
    };
    if (!ls.getItem("shopilots_cart_seen")) ls.setItem("shopilots_cart_seen", JSON.stringify(cart()));
    var diff = function () {
      var now = cart(), old = JSON.parse(ls.getItem("shopilots_cart_seen"));
      ls.setItem("shopilots_cart_seen", JSON.stringify(now));
      if (checkout) return;
      Object.keys(Object.assign({}, old, now)).forEach(function (k) {
        var d = (now[k] || 0) - (old[k] || 0);
        if (d) send(d > 0 ? "add_to_cart" : "remove_from_cart", { label: k });
      });
    };
    setInterval(diff, 2000);
    setInterval(function () { if (!document.hidden) send("ping"); }, 30000);
  } catch (_) { /* tracking must never break the store */ }
})();
