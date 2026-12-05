(function () {
  function updateAccountLinks(user) {
    var loggedIn = !!user;
    document.querySelectorAll(
      "#headerAccountLink, .header-actions a[title='Account'], .header-actions a[aria-label='Account']"
    ).forEach(function (link) {
      link.href = loggedIn ? "/pages/account.html" : "/pages/login.html";
      link.title = loggedIn ? "My profile" : "Log in";
      link.setAttribute("aria-label", loggedIn ? "My profile" : "Log in");
    });

    var logoutButton = document.getElementById("headerLogoutBtn");
    if (logoutButton) logoutButton.classList.toggle("d-none", !loggedIn);
    var logoutWrap = document.getElementById("footerLogoutWrap");
    if (logoutWrap) logoutWrap.classList.toggle("d-none", !loggedIn);
    var loginLink = document.getElementById("footerLoginLink");
    var registerLink = document.getElementById("footerRegisterLink");
    if (loginLink) loginLink.classList.toggle("d-none", loggedIn);
    if (registerLink) registerLink.classList.toggle("d-none", loggedIn);
  }

  if (!window.ShopiLotsAPI) return;
  updateAccountLinks(ShopiLotsAPI.getUser());
  ShopiLotsAPI.me()
    .then(function (result) {
      ShopiLotsAPI.setAuth(ShopiLotsAPI.getToken(), result.user);
      updateAccountLinks(result.user);
    })
    .catch(function (error) {
      if (error.status === 401 || error.status === 403) {
        ShopiLotsAPI.clearAuth();
        updateAccountLinks(null);
      } else {
        console.error("Could not verify the current user:", error.message);
      }
    });
})();
