(function () {
  const api = window.ShopiLotsAPI;
  if (!api.isLoggedIn() || !api.isAdmin()) return location.replace("/admin/login.html");
  const $ = (id) => document.getElementById(id);
  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  let tab = "", page = 1, rows = [];

  async function load() {
    try {
      const d = await api.request(`/api/reviews/admin?status=${tab}&page=${page}`);
      rows = d.rows;
      const s = d.stats;
      $("stats").innerHTML = [["Submitted", s.total], ["Pending", s.pending], ["Published", s.published], ["Rejected", s.rejected], ["Reported", s.reported], ["With photos", s.withPhotos], ["Average rating", s.average]]
        .map(([k, v]) => `<div class="col-6 col-md"><div class="border rounded p-2"><small>${k}</small><div class="h4 mb-0">${v}</div></div></div>`).join("");
      $("tabs").innerHTML = [["", "Overview"], ["pending", "Pending"], ["approved", "Published"], ["rejected", "Rejected"], ["hidden", "Hidden"], ["reported", "Reported"]]
        .map(([v, t]) => `<button class="btn btn-sm ${v === tab ? "btn-primary" : "btn-outline"}" data-tab="${v}">${t}</button>`).join("");
      $("rows").innerHTML = rows.map((r, i) => `<tr><td>${esc(r.userId?.name || r.authorName)}</td><td>${esc(r.productId?.title || r.productId?.name)}</td><td>${esc(r.orderId?.orderNumber || "No order")}</td><td>${r.rating}★</td><td>${esc(r.comment.slice(0, 60))}</td><td>${r.imageUrls.length}</td><td>${new Date(r.createdAt).toLocaleDateString()}</td><td>${r.status}</td><td><button class="btn btn-sm btn-outline" data-view="${i}">View</button></td></tr>`).join("") || '<tr><td colspan="9">No reviews here yet.</td></tr>';
      $("prev").disabled = page < 2;
      $("next").disabled = rows.length < 25;
    } catch (err) { $("msg").textContent = err.message; }
  }

  function view(r) {
    $("view").innerHTML = `<p><strong>${esc(r.authorName)}</strong> ${r.rating}★, ${r.status}</p><input class="form-control mb-2" id="eTitle" value="${esc(r.title)}"><textarea class="form-control mb-2" id="eComment" rows="4">${esc(r.comment)}</textarea>
      <p>${r.imageUrls.map((u) => `<a href="${esc(api.base + u)}" target="_blank" rel="noopener"><img src="${esc(api.base + u)}" alt="Customer photo" width="120"></a>`).join(" ")}</p>
      <p class="small">${r.userId ? `Customer: ${esc(r.userId.email)}<br>` : "Guest customer<br>"}${r.orderId ? `<a href="order-detail.html?id=${r.orderId._id}">View order ${esc(r.orderId.orderNumber)}</a>` : "No linked order"}</p>
      <details class="small"><summary>History</summary>${(r.history || []).map((h) => `<div>${new Date(h.at).toLocaleString()}: ${esc(h.action)} by ${esc(h.by)}</div>`).join("")}</details>
      ${[["approve", "Approve and publish"], ["reject", "Reject"], ["edit", "Save edit"], ["hide", "Unpublish"], ["delete", "Delete"]].map(([a, t]) => `<button class="btn btn-sm btn-outline m-1" data-act="${a}">${t}</button>`).join("")}<button class="btn btn-sm btn-primary m-1" data-close>Close</button>`;
    $("view").showModal();
    $("view").onclick = async (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      const action = b.dataset.act;
      if (!action) return $("view").close();
      if (["reject", "hide", "delete"].includes(action) && !confirm(`Are you sure you want to ${action} this review?`)) return;
      try {
        await api.request("/api/reviews/admin/" + r._id, { method: "PATCH", body: { action, rating: r.rating, title: $("eTitle").value, comment: $("eComment").value } });
        $("view").close();
        load();
      } catch (err) { alert(err.message); }
    };
  }

  document.addEventListener("click", (e) => {
    const d = e.target.dataset;
    if (d.tab !== undefined) { tab = d.tab; page = 1; load(); }
    if (d.view !== undefined) view(rows[d.view]);
  });
  $("prev").onclick = () => { page--; load(); };
  $("next").onclick = () => { page++; load(); };
  $("deliver").onsubmit = async (e) => {
    e.preventDefault();
    try { $("msg").textContent = (await api.request("/api/reviews/admin/deliver", { method: "POST", body: Object.fromEntries(new FormData(e.target)) })).message; }
    catch (err) { $("msg").textContent = err.message; }
  };
  load();
})();
