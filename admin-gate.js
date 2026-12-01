/**
 * Admin gate - every page in /admin requires an authenticated admin.
 * Load after api.js.
 */
(function () {
  function deny() {
    var next = location.pathname.replace(/^\//, "") + location.search;
    location.replace("/admin/login.html?next=" + encodeURIComponent(next));
  }
  if (!window.ShopiLotsAPI || !ShopiLotsAPI.isLoggedIn()) return deny();
  if (!ShopiLotsAPI.isAdmin()) return deny();
})();
