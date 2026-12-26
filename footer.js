/**
 * ShopiLots dynamic footer — loads /api/footer and fills .site-footer
 * Safe no-op if footer element is missing.
 */
(function () {
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function socialIcon(platform) {
    var p = String(platform || "").toLowerCase();
    var map = {
      instagram: "bi-instagram",
      tiktok: "bi-tiktok",
      facebook: "bi-facebook",
      x: "bi-twitter-x",
      twitter: "bi-twitter-x",
      pinterest: "bi-pinterest",
      youtube: "bi-youtube",
      linkedin: "bi-linkedin",
    };
    return map[p] || "bi-link-45deg";
  }
  function isLoggedIn() {
    try {
      if (window.ShopiLotsAPI && typeof ShopiLotsAPI.isLoggedIn === "function") {
        return !!ShopiLotsAPI.isLoggedIn();
      }
      return !!(localStorage.getItem("shopilots_token") || localStorage.getItem("token"));
    } catch (_) {
      return false;
    }
  }
  function filterAuthLinks(links, loggedIn) {
    return (links || []).filter(function (l) {
      if (l.auth === "guest" && loggedIn) return false;
      if (l.auth === "user" && !loggedIn) return false;
      return true;
    });
  }
  async function loadFooter() {
    var root = document.querySelector("footer.site-footer, #siteFooter");
    if (!root) return;
    try {
      var res = await fetch("/api/footer", { credentials: "same-origin" });
      if (!res.ok) return;
      var data = await res.json();
      var f = data.footer || {};
      if (f.enabled === false) {
        root.hidden = true;
        return;
      }
      var loggedIn = isLoggedIn();
      var sections = f.sections || [];
      var socials = f.socials || [];
      var contact = f.contact || {};
      var html = '<div class="container-fluid-custom"><div class="footer-grid">';

      sections.forEach(function (sec) {
        var links = filterAuthLinks(sec.links, loggedIn);
        if (!links.length && sec.id !== "contact") return;
        html += '<div class="footer-col" data-section="' + esc(sec.id || "") + '">';
        html += "<h5>" + esc(sec.title || "") + "</h5><ul>";
        links.forEach(function (l) {
          var target = l.external ? ' target="_blank" rel="noopener noreferrer"' : "";
          html += '<li><a href="' + esc(l.href) + '"' + target + ">" + esc(l.label) + "</a></li>";
        });
        html += "</ul></div>";
      });

      // Contact column
      var hasContact =
        contact.supportEmail || contact.businessEmail || contact.prEmail || contact.phone || contact.address || contact.hours;
      if (hasContact) {
        html += '<div class="footer-col footer-contact"><h5>Contact</h5>';
        if (contact.supportEmail)
          html += '<p><a href="mailto:' + esc(contact.supportEmail) + '">' + esc(contact.supportEmail) + "</a> <span class=\"text-muted small\">Support</span></p>";
        if (contact.businessEmail)
          html += '<p><a href="mailto:' + esc(contact.businessEmail) + '">' + esc(contact.businessEmail) + "</a> <span class=\"text-muted small\">Business</span></p>";
        if (contact.prEmail)
          html += '<p><a href="mailto:' + esc(contact.prEmail) + '">' + esc(contact.prEmail) + "</a> <span class=\"text-muted small\">PR</span></p>";
        if (contact.phone)
          html += '<p><a href="tel:' + esc(contact.phone.replace(/\\s/g, "")) + '">' + esc(contact.phone) + "</a></p>";
        if (contact.address) html += "<p>" + esc(contact.address) + "</p>";
        if (contact.hours) html += '<p class="text-muted">' + esc(contact.hours) + "</p>";
        html += "</div>";
      }

      if (socials.length) {
        html += '<div class="footer-col footer-social-col"><h5>Follow Us</h5><div class="footer-socials">';
        socials.forEach(function (s) {
          html +=
            '<a href="' +
            esc(s.url) +
            '" target="_blank" rel="noopener noreferrer" aria-label="' +
            esc(s.label || s.platform) +
            '"><i class="bi ' +
            socialIcon(s.platform) +
            '"></i></a>';
        });
        html += "</div></div>";
      }

      html += "</div>"; // grid

      html += '<div class="footer-bottom"><div>&copy; ' + esc(f.year || new Date().getFullYear()) + " " + esc(f.copyrightText || "ShopiLots. All Rights Reserved.") + "</div>";
      if (f.showPaymentIcons !== false && (f.paymentMethods || []).length) {
        html += '<div class="footer-payments">';
        (f.paymentMethods || []).forEach(function (m) {
          html += "<span>" + esc(m) + "</span>";
        });
        html += "</div>";
      }
      html += "</div></div>";

      root.innerHTML = html;

      // Mobile accordion
      root.querySelectorAll(".footer-col h5").forEach(function (h) {
        h.addEventListener("click", function () {
          if (window.matchMedia("(max-width: 767px)").matches) {
            h.parentElement.classList.toggle("open");
          }
        });
      });
    } catch (err) {
      console.warn("footer load failed", err);
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", loadFooter);
  } else {
    loadFooter();
  }
  window.ShopiLotsFooter = { reload: loadFooter };
})();
