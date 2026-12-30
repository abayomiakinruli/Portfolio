// ---------------------------------------------------------
// Visitor activity for the dashboard. No cookies, nothing stored in the browser,
// no names or addresses. Off until Supabase is set up in config.js, on local copies,
// and for visitors whose browser sends "Do Not Track" or Global Privacy Control.
//
// Mark a section with data-track="service_viewed" (and data-track-label="…")
// to record it once, when it is really on the screen.
// ---------------------------------------------------------
(function () {
"use strict";
const LB = window.LAZYBOX;
if (!LB?.feature) return;

LB.feature("analytics", () => {
  const optedOut = navigator.globalPrivacyControl === true || navigator.doNotTrack === "1";
  const local = /^(localhost|127\.|\[::1\])/.test(location.hostname) && !LB.trackLocal;
  if (!LB.online || optedOut || local || location.protocol === "file:") return;

  // "/pricing.html", without the folder the site is published in
  const base = new URL(LB.siteUrl).pathname;
  const path = "/" + location.pathname.replace(base, "").replace(/^\/+/, "").replace(/index\.html$/, "");
  const page = path.slice(0, 120);

  LB.track = (event, label = "") => {
    LB.send("track", { event, path: page, label, referrer: event === "page_view" ? document.referrer : "" }, { keepalive: true })
      .catch(() => { /* statistics must never disturb the visitor */ });
  };
  LB.track("page_view");
  if (page === "/contact.html") LB.track("contact_opened");
  if (page === "/book.html") LB.track("booking_opened");
  if (page === "/platforms.html") LB.track("platforms_viewed");

  if (!("IntersectionObserver" in window)) return;
  const io = new IntersectionObserver((entries) => {
    entries.filter((e) => e.isIntersecting).forEach((e) => {
      io.unobserve(e.target);
      LB.track(e.target.dataset.track, e.target.dataset.trackLabel || "");
    });
  }, { rootMargin: "-25% 0px -25% 0px" });
  document.querySelectorAll("[data-track]").forEach((section) => io.observe(section));
});
})();
