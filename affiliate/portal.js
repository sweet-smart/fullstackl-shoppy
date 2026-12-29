const $ = (s) => document.querySelector(s);
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const naira = (k) => "₦" + ((k || 0) / 100).toLocaleString();
const say = (t) => { $("#msg").textContent = t; setTimeout(() => ($("#msg").textContent = ""), 5000); };
const token = () => localStorage.getItem("sl_aff_token");
const page = (function () {
  const parts = location.pathname.replace(/\/+$/, "").split("/").filter(Boolean);
  // /affiliate -> home, /affiliate/login -> login
  if (parts[0] === "affiliate") return parts[1] || "home";
  return parts[1] || parts[0] || "home";
})();
const q = new URLSearchParams(location.search);
async function api(path, body, method) {
  const r = await fetch("/api/affiliate" + path, { method: method || (body ? "POST" : "GET"), body: body && JSON.stringify(body),
    headers: { "Content-Type": "application/json", ...(token() && { Authorization: "Bearer " + token() }) } });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(d.error || "Something went wrong."), { status: r.status });
  return d;
}
const box = (html) => `<section class="box">${html}</section>`;
const stats = (o) => `<div class="stats">${Object.entries(o).map(([k, v]) => `<div>${k}<strong>${v}</strong></div>`).join("")}</div>`;
const table = (heads, rows, empty) => rows.length ? `<table><tr>${heads.map((h) => `<th>${h}</th>`).join("")}</tr>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join("")}</tr>`).join("")}</table>` : `<p>${empty}</p>`;
const field = (name, label, type = "text", value = "") => `<label>${label}<input name="${name}" type="${type}" value="${esc(value)}"></label>`;
const form = (id, inner, button) => `<form id="${id}">${inner}<button>${button}</button></form>`;
function onSubmit(id, fn) {
  const f = $("#" + id); if (!f) return;
  f.onsubmit = async (e) => { e.preventDefault(); try { await fn(Object.fromEntries(new FormData(f))); } catch (x) { say(x.message); } };
}
/* card carousel: moves one card every 3 seconds, waits while you touch or hover it */
const carousel = (cards) => `<div class="car" tabindex="0">${cards.map(([h, p, img]) => `<article class="slide" ${/^https:\/\//.test(img || "") ? `style="background-image:linear-gradient(#0003,#000b),url('${esc(encodeURI(img))}')"` : ""}><h3>${esc(h)}</h3><p>${esc(p)}</p></article>`).join("")}</div>`;
function play() {
  const c = $(".car"); if (!c || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  let held = false;
  for (const e of ["pointerenter", "touchstart", "focusin"]) c.addEventListener(e, () => (held = true));
  for (const e of ["pointerleave", "touchend", "focusout"]) c.addEventListener(e, () => (held = false));
  setInterval(() => {
    if (held || document.hidden) return;
    const step = c.children[0].offsetWidth + 16, end = c.scrollLeft + c.clientWidth >= c.scrollWidth - 5;
    c.scrollTo({ left: end ? 0 : c.scrollLeft + step, behavior: "smooth" });
  }, 3000);
}
const steps = [["Apply free", "No minimum follower count. New accounts are welcome."], ["Share your link", "Get your own SHOPI code once approved."],
  ["Earn on sales", "Commission on delivered, eligible orders."], ["Request PR packages", "Ask for products and show your audience."], ["Get paid", "Request a payout when you reach the minimum."]];

async function guest() {
  const app = $("#app");
  $("#nav").innerHTML = `<a href="/affiliate">Home</a><a href="/affiliate/register">Apply</a><a href="/affiliate/login">Log in</a>`;
  if (q.get("verify")) api("/verify", { token: q.get("verify") }).then((d) => say(d.message), (e) => say(e.message));
  if (page === "register") {
    app.innerHTML = box(`<h2>Apply to be an affiliate</h2>` + form("f", field("name", "Full name") + field("email", "Email", "email") + field("phone", "Phone with country code, e.g. +234…", "tel") +
      field("password", "Password (8+ characters)", "password") + field("country", "Country") + field("currency", "Preferred payment currency, e.g. NGN") + field("username", "Affiliate username") +
      field("socials", "TikTok, Instagram, Facebook, YouTube links") + field("bio", "What would you like to promote?"), "Send application"));
    onSubmit("f", async (v) => {
      const d = await api("/register", v);
      localStorage.setItem("sl_aff_token", d.token);
      say(d.message);
      setTimeout(() => (location.href = "/affiliate/dashboard"), 1200);
    });
  } else if (q.get("reset")) {
    app.innerHTML = box(form("f", field("password", "New password", "password"), "Change password"));
    onSubmit("f", async (v) => say((await api("/reset", { ...v, token: q.get("reset") })).message));
  } else if (page === "login") {
    app.innerHTML = box(`<h2>Log in</h2>` + form("f", field("email", "Email", "email") + field("password", "Password", "password"), "Log in") + `<button id="forgot">Forgot password</button><button id="resend">Resend verification</button>`);
    onSubmit("f", async (v) => { localStorage.setItem("sl_aff_token", (await api("/login", v)).token); location.href = "/affiliate/dashboard"; });
    for (const id of ["forgot", "resend"]) $("#" + id).onclick = () => api("/" + id, { email: $("[name=email]").value }).then((d) => say(d.message), (e) => say(e.message));
  } else {
    app.innerHTML = box(`<h1>Share ShopiLots. Earn on every sale.</h1>${carousel(steps)}<a href="/affiliate/register"><button>Apply now</button></a>`);
    play();
  }
}

async function portal() {
  const d = await api("/me?days=" + (q.get("days") || 0)), a = d.profile, m = d.money, s = d.stats;
  const tabs = { dashboard: "Dashboard", referrals: "Links", orders: "Orders", earnings: "Earnings", analytics: "Analytics", "pr-packages": "PR packages", campaigns: "Campaigns", profile: "Profile" };
  $("#nav").innerHTML = Object.entries(tabs).map(([k, v]) => `<a class="${k === page ? "on" : ""}" href="/affiliate/${k}">${v}</a>`).join("") + `<a href="#" id="out">Log out</a>`;
  $("#out").onclick = () => { localStorage.removeItem("sl_aff_token"); location.href = "/affiliate"; };
  const link = a.code && a.status === "approved" && a.codeActive ? `${d.site}/?ref=${a.code}` : "";
  const campaigns = d.campaigns.map((c) => [c.name, `${c.rate}% commission. ${c.description}`, c.image]);
  const money = stats({ "Total earned": naira(m.total), Pending: naira(m.pending), Approved: naira(m.approved), Available: naira(m.available), Paid: naira(m.paid) });
  const range = `<select id="days" aria-label="Date range">${[[0, "All time"], [1, "Last 24 hours"], [7, "Last 7 days"], [30, "Last 30 days"], [90, "Last 90 days"]].map(([v, t]) => `<option value="${v}" ${v == (q.get("days") || 0) ? "selected" : ""}>${t}</option>`).join("")}</select>`;
  const orders = table(["Order", "Products", "Value", "Order status", "Commission"], d.orders.map((o) => [`${esc(o.number)}<br>${new Date(o.date).toLocaleDateString()}<br>${esc(o.code)}`, (o.items || []).map(esc).join("<br>"), naira(o.valueKobo), esc(o.orderStatus), `${naira(o.commissionKobo)}<br>${esc(o.commissionStatus)}`]), "No referred orders yet. Share your link to get your first one.");
  const views = {
    dashboard: () => box(`<h2>Hello ${esc(a.name)}</h2><p>Application: <b>${esc(a.status)}</b></p><p role="status">${esc(a.message)}</p>${money}`) + (a.history.length ? box(`<h2>Updates</h2>` + table(["Date", "Message"], [...a.history].reverse().map((h) => [new Date(h.at).toLocaleDateString(), esc(h.message)]), "")) : "") + box(carousel(campaigns.length ? campaigns : steps)),
    referrals: () => box(link ? `<h2>${esc(a.code)}</h2><p>${esc(link)}</p><button data-copy="${esc(a.code)}">Copy code</button><button data-copy="${esc(link)}">Copy link</button>${form("code", field("code", "Request a custom code"), "Change code")}` : "<p>Your code appears here once you are approved.</p>"),
    orders: () => box(range + orders),
    earnings: () => box(money + `<p>Minimum payout: ${naira(m.minimum)}</p><button id="pay">Request payout</button>` + table(["Date", "Amount", "Status", "Reference"], m.payouts.map((p) => [new Date(p.createdAt).toLocaleDateString(), naira(p.amountKobo), esc(p.status), esc(p.reference)]), "No payouts yet.")),
    analytics: () => box(range + stats({ Clicks: s.clicks, "Unique visitors": s.visitors, "Paid orders": s.orders, Sales: naira(s.salesKobo), Conversion: s.conversion + "%" }) + `<h3>Best-selling products</h3>` + table(["Product", "Units"], s.top.map(([t, n]) => [esc(t), n]), "No sales in this period.")),
    "pr-packages": () => box(`<h2>Request a PR package</h2>` + form("pr", field("product", "Product name or link") + field("options", "Size or colour") + field("plan", "Your content plan"), "Send request")) +
      box(table(["Product", "Status", "Tracking", "Your post"], d.pr.map((r) => [esc(r.product), esc(r.status), esc(r.tracking), r.proof ? esc(r.proof) : ["delivered", "content pending"].includes(r.status) ? `<button data-proof="${esc(r._id)}">Add link</button>` : ""]), "No requests yet.")),
    campaigns: () => box(campaigns.length ? carousel(campaigns) + table(["Campaign", "Your link"], d.campaigns.map((c) => [esc(c.name), link && new Date(c.starts) <= new Date() ? `<button data-copy="${esc(link + "&c=" + c._id)}">Copy campaign link</button>` : "Not available yet"]), "") : "<p>No campaigns are running right now.</p>"),
    profile: () => box(form("prof", ["name", "phone", "country", "socials", "bio"].map((k) => field(k, k[0].toUpperCase() + k.slice(1), "text", a[k])).join("") + field("payment", "Payout details (bank, account name and number)", "text", a.payment), "Save profile")),
  };
  $("#app").innerHTML = (views[page] || views.dashboard)();
  play();
  const reload = (r) => { say(r.message); setTimeout(() => location.reload(), 1200); };
  onSubmit("code", async (v) => reload(await api("/code", v)));
  onSubmit("pr", async (v) => reload(await api("/pr", v)));
  onSubmit("prof", async (v) => reload(await api("/profile", v, "PUT")));
  if ($("#days")) $("#days").onchange = (e) => (location.search = "?days=" + e.target.value);
  if ($("#pay")) $("#pay").onclick = () => api("/payouts", {}).then(reload, (e) => say(e.message));
  $("#app").onclick = (e) => {
    const { copy, proof } = e.target.dataset;
    if (copy) navigator.clipboard.writeText(copy).then(() => say("Copied."));
    if (proof) {
      e.target.outerHTML = form("proof", field("proof", "Link to your post", "url"), "Submit");
      onSubmit("proof", async (v) => reload(await api(`/pr/${proof}/proof`, v)));
    }
  };
}
if (token() && ["register", "login"].includes(page) && !q.get("reset")) location.replace("/affiliate/dashboard");
else if (token()) portal().catch((e) => { if (e.status === 401) { localStorage.removeItem("sl_aff_token"); location.href = "/affiliate/login"; } else say(e.message); });
else guest();
