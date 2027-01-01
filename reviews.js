(function () {
  const api = window.ShopiLotsAPI;
  if (!api || window.slReviewsLoaded) return;
  window.slReviewsLoaded = true;
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  const src = (u) => esc(String(u).startsWith("/") ? api.base + u : u);
  const stars = (n) => `<span class="slr-stars" style="--v:${(n / 5) * 100}%" aria-label="${n.toFixed(1)} out of 5">★★★★★</span>`;
  const q = new URLSearchParams(location.search);
  const EMPTY = "No reviews yet";


  document.addEventListener("click", (e) => {
    const img = e.target.closest("img[data-zoom]");
    if (img) {
      document.body.insertAdjacentHTML("beforeend", `<div class="slr-zoom" role="dialog"><img src="${img.src}" alt="Customer photo"><p>${esc(img.dataset.zoom)}</p><small>Tap to close</small></div>`);
    } else e.target.closest(".slr-zoom")?.remove();
  });

  // ---------- star ratings on product cards ----------
  const seen = new WeakSet();
  let timer;
  async function rateCards() {
    const cards = [...document.querySelectorAll(".product-card[data-id]")].filter((c) => !seen.has(c) && /^[a-f0-9]{24}$/.test(c.dataset.id));
    cards.forEach((c) => seen.add(c));
    for (let i = 0; i < cards.length; i += 100) {
      const part = cards.slice(i, i + 100);
      const data = await api.request("/api/reviews/summaries?ids=" + part.map((c) => c.dataset.id).join(",")).catch(() => ({}));
      part.forEach((c) => {
        const s = data[c.dataset.id];
        if (s) $(".product-title", c)?.insertAdjacentHTML("afterend", `<div class="small">${stars(s.average)} ${s.average.toFixed(1)} (${s.count})</div>`);
      });
    }
  }
  const schedule = () => { clearTimeout(timer); timer = setTimeout(rateCards, 250); };
  new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true });
  schedule();

  // ---------- product page section (the image gallery is not touched) ----------
  const anchor = $("#relatedProductsWrap");
  const productId = q.get("id");
  if (anchor && productId) {
    // Insert section without loading text; content is filled after the request completes.
    anchor.insertAdjacentHTML("beforebegin", `<section class="slr" id="slr"><h2 class="h4">Customer Reviews</h2></section>`);
    const box = $("#slr");
    const state = { show: "", sort: "recent", page: 1 };
    const emptyHtml = `<h2 class="h4">Customer Reviews</h2><p>${EMPTY}</p>`;
    const load = async () => {
      try {
        const d = await api.request(`/api/reviews/product/${encodeURIComponent(productId)}?sort=${state.sort}&page=${state.page}&${state.show}`);
        if (!d || !d.count) { box.innerHTML = emptyHtml; return; }
        const opts = (list, on) => list.map(([v, t]) => `<option value="${v}"${v === on ? " selected" : ""}>${t}</option>`).join("");
        box.innerHTML = `<h2 class="h4">Customer Reviews</h2><div class="slr-top"><div><div class="slr-score">${d.average.toFixed(1)}</div>${stars(d.average)}<div class="small">${d.count} review(s), out of 5</div></div>
          <div class="slr-bars">${d.distribution.map((x) => `<div class="slr-bar"><span>${x.star} ★</span><i style="--v:${x.percent}%"></i><span>${x.percent}% (${x.count})</span></div>`).join("")}</div></div>
          <div class="slr-strip">${d.gallery.map((g) => `<img loading="lazy" src="${src(g.url)}" data-zoom="${esc(`${g.author}, ${g.rating}★: ${g.comment}`)}" alt="Customer photo">`).join("")}</div>
          <div class="d-flex flex-wrap gap-2"><select class="form-select" data-k="show" aria-label="Filter">${opts([["", "All reviews"], ...[5, 4, 3, 2, 1].map((n) => [`rating=${n}`, `${n} stars`]), ["photos=1", "With photos"]], state.show)}</select>
          <select class="form-select" data-k="sort" aria-label="Sort">${opts([["recent", "Most recent"], ["high", "Highest rated"], ["low", "Lowest rated"], ["helpful", "Most helpful"]], state.sort)}</select></div>
          ${d.reviews.map((r) => `<article>${stars(r.rating)} <strong>${esc(r.title)}</strong><div class="small text-muted">${esc(r.authorName)}, ${new Date(r.createdAt).toLocaleDateString()} ${r.verified ? '<span class="badge text-bg-dark">✓ Verified Purchase</span>' : ""}</div><p class="my-2">${esc(r.comment)}</p>
            <div class="slr-strip">${r.imageUrls.map((u) => `<img loading="lazy" src="${src(u)}" data-zoom="${esc(r.comment)}" alt="Customer photo">`).join("")}</div>
            <button class="btn btn-sm btn-outline" data-act="helpful" data-id="${r.id}">Helpful (${r.helpful})</button> <button class="btn btn-sm btn-link" data-act="report" data-id="${r.id}">Report</button></article>`).join("") || "<p>No reviews match this filter.</p>"}
          <button class="btn btn-sm btn-outline" data-page="-1"${state.page < 2 ? " disabled" : ""}>Previous</button> Page ${d.page} of ${d.pages} <button class="btn btn-sm btn-outline" data-page="1"${d.page >= d.pages ? " disabled" : ""}>Next</button>`;
      } catch (err) {
        // Network/API failures: show empty state only — never expose technical errors to customers.
        box.innerHTML = emptyHtml;
      }
    };
    box.addEventListener("change", (e) => { if (e.target.dataset.k) { state[e.target.dataset.k] = e.target.value; state.page = 1; load(); } });
    box.addEventListener("click", async (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      if (b.dataset.page) { state.page += Number(b.dataset.page); return load(); }
      if (!api.isLoggedIn()) { b.textContent = "Sign in first"; return; }
      try {
        const out = await api.request(`/api/reviews/${b.dataset.id}/${b.dataset.act}`, { method: "POST" });
        b.textContent = b.dataset.act === "helpful" ? `Helpful (${out.count})` : "Reported";
      } catch (err) { b.textContent = err.message; }
    });
    load();
  }

  // ---------- account page link ----------
  if (location.pathname.includes("account")) {
    $("#ordersHeading")?.insertAdjacentHTML("afterend", `<p><a class="btn btn-primary btn-sm" href="/pages/reviews.html" id="slrLink">Review delivered products</a></p>`);
    if (api.isLoggedIn()) api.request("/api/reviews/mine").then((d) => { if (d.eligible.length) $("#slrLink").textContent = `Delivered! Review ${d.eligible.length} product(s)`; }).catch(() => {});
  }

  // ---------- review page ----------
  const page = $("#reviewPage");
  if (!page) return;
  const token = q.get("token");

  // Shrinks photos (and strips location data) before upload
  async function shrink(file) {
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new Error("Photos must be JPG, PNG or WEBP.");
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const canvas = Object.assign(document.createElement("canvas"), { width: bmp.width * k, height: bmp.height * k });
    canvas.getContext("2d").drawImage(bmp, 0, 0, canvas.width, canvas.height);
    return new Promise((done) => canvas.toBlob(done, "image/jpeg", 0.85));
  }

  function showForm(target, review) {
    const files = [];
    page.innerHTML = `<h2 class="h5">${esc(target.title || "Edit your review")}</h2><form>
      <label class="form-label">Star rating<select class="form-select" name="rating" required><option value="">Choose</option>${[5, 4, 3, 2, 1].map((n) => `<option value="${n}"${review?.rating === n ? " selected" : ""}>${"★".repeat(n)}</option>`).join("")}</select></label>
      <input class="form-control mb-2" name="title" maxlength="120" placeholder="Title (optional)" value="${esc(review?.title)}">
      <textarea class="form-control mb-2" name="comment" maxlength="2000" rows="4" placeholder="Your experience" required>${esc(review?.comment)}</textarea>
      <label class="form-label">Photos (optional, up to 5)<input class="form-control" type="file" accept="image/jpeg,image/png,image/webp" multiple></label>
      <div class="slr slr-strip mt-0"></div><p role="status"></p><button class="btn btn-primary">Submit review</button></form>`;
    const form = $("form", page), strip = $(".slr-strip", form), status = $("[role=status]", form);
    const preview = () => { strip.innerHTML = files.map((f, i) => `<button type="button" class="btn p-0" data-i="${i}" title="Remove"><img src="${URL.createObjectURL(f)}" alt="Remove photo">✕</button>`).join(""); };
    $("input[type=file]", form).onchange = async (e) => {
      try { for (const f of [...e.target.files].slice(0, 5 - files.length)) files.push(await shrink(f)); }
      catch (err) { status.textContent = err.message; }
      e.target.value = ""; preview();
    };
    strip.onclick = (e) => { const b = e.target.closest("[data-i]"); if (b) { files.splice(Number(b.dataset.i), 1); preview(); } };
    form.onsubmit = async (e) => {
      e.preventDefault();
      const data = new FormData(form);
      if (token) data.append("token", token);
      else if (!review) { data.append("orderId", target.orderId); data.append("item", target.item); }
      files.forEach((f, i) => data.append("photos", f, `photo${i}.jpg`));
      const button = $("button.btn-primary", form);
      button.disabled = true; status.textContent = "Sending…";
      const headers = api.getToken() ? { Authorization: "Bearer " + api.getToken() } : {};
      const res = await fetch(api.base + "/api/reviews" + (review ? "/" + review.id : ""), { method: review ? "PUT" : "POST", headers, body: data }).catch(() => null);
      const out = res ? await res.json().catch(() => ({})) : {};
      if (res?.ok) page.innerHTML = `<p class="alert alert-success">${esc(out.message)}</p><a href="/pages/account.html">Back to my account</a>`;
      else { status.textContent = out.error || "Could not send your review. Try again."; button.disabled = false; }
    };
  }

  (async () => {
    try {
      if (token) return showForm(await api.request("/api/reviews/invite?token=" + encodeURIComponent(token)));
      if (!api.isLoggedIn()) { page.innerHTML = `<p>Please <a href="/pages/login.html">sign in</a> to see the products you can review.</p>`; return; }
      const d = await api.request("/api/reviews/mine");
      const wanted = d.eligible.find((x) => x.orderId === q.get("order") && String(x.item) === q.get("item"));
      if (wanted) return showForm(wanted);
      page.innerHTML = `${d.eligible.length ? '<p class="alert alert-success">Your order has been delivered! We would love to hear about your experience. Share your product rating, feedback and photographs with other ShopiLots customers.</p>' : "<p>No products are waiting for a review.</p>"}
        ${d.eligible.map((x, i) => `<div class="d-flex justify-content-between gap-2 border-bottom py-2"><span>${esc(x.title)}</span><button class="btn btn-primary btn-sm" data-new="${i}">Review product</button></div>`).join("")}
        <h2 class="h5 mt-4">My reviews</h2>${d.reviews.map((r, i) => `<div class="border-bottom py-2">${stars(r.rating)} <span class="badge text-bg-dark">${esc(r.status)}</span><p class="mb-1">${esc(r.comment)}</p><div class="slr slr-strip m-0">${r.imageUrls.map((u) => `<img src="${src(u)}" data-zoom="" alt="Your photo">`).join("")}</div>${r.status === "hidden" ? "" : `<button class="btn btn-sm btn-outline" data-edit="${i}">Edit</button>`}</div>`).join("") || "<p>You have not written any reviews yet.</p>"}`;
      page.onclick = (e) => {
        const n = e.target.dataset.new, ed = e.target.dataset.edit;
        if (n === undefined && ed === undefined) return;
        page.onclick = null;
        if (n !== undefined) showForm(d.eligible[n]); else showForm({}, d.reviews[ed]);
      };
    } catch (err) { page.innerHTML = `<p class="alert alert-danger">${esc(err.message)}</p>`; }
  })();
})();
