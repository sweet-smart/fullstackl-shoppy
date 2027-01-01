/**
 * ShopiLots promotional coupon pop-up
 * Reads eligible coupons from the existing Admin Coupon Manager (/api/coupons/promo).
 * Does not create or validate coupons itself — checkout still uses existing applyCoupon rules.
 */
(function () {
  if (window.__shopilotsCouponPopup) return;
  window.__shopilotsCouponPopup = true;

  var STORAGE_PREFIX = "shopilots_coupon_popup_";
  var PENDING_KEY = "shopilots_pending_coupon";
  var VISITOR_KEY = "shopilots_vid";
  var FIRST_VISIT_KEY = "shopilots_first_seen";

  function esc(v) {
    return String(v ?? "").replace(/[&<>"']/g, function (c) {
      return "&#" + c.charCodeAt(0) + ";";
    });
  }

  function getVisitorId() {
    try {
      var id = localStorage.getItem(VISITOR_KEY);
      if (!id) {
        id = "v_" + Math.random().toString(36).slice(2) + Date.now().toString(36);
        localStorage.setItem(VISITOR_KEY, id);
      }
      return id;
    } catch (_) {
      return "anon";
    }
  }

  function isFirstVisit() {
    try {
      if (!localStorage.getItem(FIRST_VISIT_KEY)) {
        localStorage.setItem(FIRST_VISIT_KEY, String(Date.now()));
        return true;
      }
      return false;
    } catch (_) {
      return true;
    }
  }

  function pageLocation() {
    var path = (location.pathname || "").toLowerCase();
    if (path === "/" || path.endsWith("/index.html") || path === "") return "homepage";
    if (path.indexOf("product") !== -1) return "product";
    if (path.indexOf("cart") !== -1) return "cart";
    if (path.indexOf("checkout") !== -1) return "checkout";
    return "other";
  }

  function storageGet(key, session) {
    try {
      return (session ? sessionStorage : localStorage).getItem(key);
    } catch (_) {
      return null;
    }
  }

  function storageSet(key, val, session) {
    try {
      (session ? sessionStorage : localStorage).setItem(key, val);
    } catch (_) {}
  }

  function wasDismissed(code, frequency) {
    if (frequency === "session") return !!storageGet(STORAGE_PREFIX + "dismiss_" + code, true);
    return !!storageGet(STORAGE_PREFIX + "dismiss_" + code, false);
  }

  function markDismissed(code, frequency) {
    if (frequency === "session") storageSet(STORAGE_PREFIX + "dismiss_" + code, "1", true);
    else storageSet(STORAGE_PREFIX + "dismiss_" + code, "1", false);
  }

  function formatOffer(c) {
    if (c.type === "percent") return c.value + "% OFF";
    if (c.type === "shipping") return "FREE SHIPPING";
    if (c.type === "fixed") {
      var naira = (Number(c.value) || 0) / 100;
      if (window.ShopiLotsAPI && typeof ShopiLotsAPI.formatNaira === "function") {
        return ShopiLotsAPI.formatNaira(naira) + " OFF";
      }
      return "₦" + naira.toLocaleString() + " OFF";
    }
    return "SPECIAL OFFER";
  }

  function track(id, event) {
    try {
      var api = window.ShopiLotsAPI;
      if (!api || !api.request) return;
      api.request("/api/coupons/promo/" + encodeURIComponent(id) + "/event", {
        method: "POST",
        body: { event: event },
      }).catch(function () {});
    } catch (_) {}
  }

  function closeModal(root, code, frequency) {
    if (!root) return;
    root.classList.remove("is-open");
    setTimeout(function () {
      root.remove();
    }, 280);
    if (code) markDismissed(code, frequency || "once");
  }

  function showPopup(coupon) {
    if (document.getElementById("slCouponPopup")) return;

    var headline = coupon.popupHeadline || "A welcome gift for you";
    var message =
      coupon.popupMessage ||
      "Enjoy an exclusive discount on your next ShopiLots order. Claim it now and apply the code at checkout.";
    var cta = coupon.popupCta || "Claim my offer";
    var offer = formatOffer(coupon);
    var delay = Math.max(0, Number(coupon.popupDelayMs) || 2500);

    var root = document.createElement("div");
    root.id = "slCouponPopup";
    root.className = "sl-coupon-popup";
    root.setAttribute("role", "dialog");
    root.setAttribute("aria-modal", "true");
    root.setAttribute("aria-label", "Promotional offer");
    root.innerHTML =
      '<div class="sl-coupon-popup-backdrop" data-close="1"></div>' +
      '<div class="sl-coupon-popup-card">' +
      '<button type="button" class="sl-coupon-popup-close" data-close="1" aria-label="Close">&times;</button>' +
      '<div class="sl-coupon-popup-badge">' +
      esc(offer) +
      "</div>" +
      "<h2>" +
      esc(headline) +
      "</h2>" +
      "<p>" +
      esc(message) +
      "</p>" +
      '<div class="sl-coupon-popup-code-row">' +
      '<code id="slCouponCode">' +
      esc(coupon.code) +
      "</code>" +
      '<button type="button" class="btn btn-sm btn-outline" id="slCouponCopy">Copy</button>' +
      "</div>" +
      '<button type="button" class="btn btn-primary sl-coupon-popup-cta" id="slCouponClaim">' +
      esc(cta) +
      "</button>" +
      '<p class="sl-coupon-popup-note">Valid while supplies last. Existing checkout rules apply.</p>' +
      "</div>";

    document.body.appendChild(root);
    requestAnimationFrame(function () {
      root.classList.add("is-open");
    });
    track(coupon.id, "impression");

    root.addEventListener("click", function (e) {
      if (e.target.closest("[data-close]")) {
        closeModal(root, coupon.code, coupon.popupFrequency);
      }
    });

    var copyBtn = root.querySelector("#slCouponCopy");
    if (copyBtn) {
      copyBtn.addEventListener("click", function () {
        var text = coupon.code;
        var done = function () {
          copyBtn.textContent = "Copied";
          setTimeout(function () {
            copyBtn.textContent = "Copy";
          }, 1500);
        };
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(text).then(done).catch(function () {
            done();
          });
        } else {
          done();
        }
      });
    }

    var claimBtn = root.querySelector("#slCouponClaim");
    if (claimBtn) {
      claimBtn.addEventListener("click", function () {
        storageSet(PENDING_KEY, coupon.code, true);
        storageSet(PENDING_KEY, coupon.code, false);
        track(coupon.id, "claim");
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(coupon.code).catch(function () {});
        }
        claimBtn.textContent = "Code saved — use at checkout";
        claimBtn.disabled = true;
        setTimeout(function () {
          closeModal(root, coupon.code, coupon.popupFrequency);
        }, 900);
      });
    }

    document.addEventListener(
      "keydown",
      function onKey(e) {
        if (e.key === "Escape") {
          closeModal(root, coupon.code, coupon.popupFrequency);
          document.removeEventListener("keydown", onKey);
        }
      },
      { once: true }
    );

    // Stagger open after configured delay is already handled by caller; this is visual only
    void delay;
  }

  function matchesAudience(coupon, firstVisit, loggedIn) {
    var a = coupon.popupAudience || "first_time";
    if (a === "all") return true;
    if (a === "first_time") return firstVisit || !loggedIn;
    if (a === "guests") return !loggedIn;
    if (a === "logged_in" || a === "registered") return loggedIn;
    return true;
  }

  function matchesLocation(coupon, loc) {
    var locs = coupon.popupLocations || [];
    if (!locs.length || locs.indexOf("all") !== -1) return true;
    if (locs.indexOf(loc) !== -1) return true;
    if (loc === "homepage" && locs.indexOf("homepage_first") !== -1) return true;
    return false;
  }

  async function init() {
    var api = window.ShopiLotsAPI;
    if (!api || typeof api.request !== "function") return;
    // Skip admin surfaces
    if ((location.pathname || "").toLowerCase().indexOf("/admin") !== -1) return;

    getVisitorId();
    var firstVisit = isFirstVisit();
    var loggedIn = typeof api.isLoggedIn === "function" ? api.isLoggedIn() : false;
    var loc = pageLocation();

    // Homepage-first targeting: if coupon is only homepage_first, require first visit
    try {
      var data = await api.request(
        "/api/coupons/promo?location=" + encodeURIComponent(loc) + (loggedIn ? "" : "")
      );
      var list = (data && data.coupons) || [];
      if (!list.length) return;

      var chosen = null;
      for (var i = 0; i < list.length; i++) {
        var c = list[i];
        if (c.redeemed) continue;
        if (!matchesAudience(c, firstVisit, loggedIn)) continue;
        if (!matchesLocation(c, loc)) continue;
        var locs = c.popupLocations || [];
        if (locs.indexOf("homepage_first") !== -1 && locs.indexOf("homepage") === -1 && locs.indexOf("all") === -1) {
          if (!(loc === "homepage" && firstVisit)) continue;
        }
        if (wasDismissed(c.code, c.popupFrequency)) continue;
        if (c.popupFrequency === "until_used" && storageGet(STORAGE_PREFIX + "redeemed_" + c.code, false)) continue;
        chosen = c;
        break;
      }
      if (!chosen) return;

      var wait = Math.max(0, Number(chosen.popupDelayMs) || 2500);
      setTimeout(function () {
        if (document.getElementById("slCouponPopup")) return;
        showPopup(chosen);
      }, wait);
    } catch (_) {
      /* silent — never break the storefront */
    }
  }

  // Prefill checkout coupon field from a claimed code
  function prefillCheckout() {
    var input = document.getElementById("couponCode");
    if (!input || input.value) return;
    var code = storageGet(PENDING_KEY, true) || storageGet(PENDING_KEY, false);
    if (code) input.value = code;
  }

  function start() {
    prefillCheckout();
    if (document.readyState === "complete") init();
    else window.addEventListener("load", init, { once: true });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start, { once: true });
  } else {
    start();
  }
})();
