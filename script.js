// ---------------------------------------------------------
// LazyBox: behaviour shared by every page.
//
// Each feature runs on its own through feature(). It first checks that its
// elements are on the page, and a problem in one never stops the others.
// Bigger features live in js/: tips, chat, enquiry and analytics.
// Settings are in config.js; projects are in js/projects-data.js.
// ---------------------------------------------------------
(function () {
"use strict";

const LB = window.LAZYBOX;
const $ = (selector, from = document) => from.querySelector(selector);
const $$ = (selector, from = document) => [...from.querySelectorAll(selector)];
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
const scrollStyle = () => (reducedMotion.matches ? "auto" : "smooth");
const isRtl = () => document.documentElement.dir === "rtl";

function feature(name, start) {
  try { start(); } catch (error) { console.error(`LazyBox: "${name}" could not start.`, error); }
}

// Creates an element. Text is always added as text, never as HTML.
function el(tag, attributes = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attributes)) {
    if (value === false || value == null) continue;
    node.setAttribute(key, value === true ? "" : value);
  }
  node.append(...children.filter((c) => c != null));
  return node;
}
function icon(id) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("class", "icon");
  svg.setAttribute("aria-hidden", "true");
  const use = document.createElementNS("http://www.w3.org/2000/svg", "use");
  use.setAttribute("href", `#${id}`);
  svg.append(use);
  return svg;
}

// ---------------------------------------------------------
// Connection to the server functions (Supabase)
// ---------------------------------------------------------
const online = /^https?:\/\//.test(LB.supabaseUrl) && Boolean(LB.supabaseKey);

// Sends data to a server function. Throws an error with a short code when it fails.
async function send(name, data, { timeout = 20000, keepalive = false } = {}) {
  const fail = (code, fields) => Object.assign(new Error(code), { code, fields });
  if (!online) throw fail("not_connected");
  let response, body;
  try {
    response = await fetch(`${LB.supabaseUrl.replace(/\/$/, "")}/functions/v1/${name}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: LB.supabaseKey },
      body: JSON.stringify(data),
      keepalive,
      signal: AbortSignal.timeout(timeout),
    });
    body = await response.json();
  } catch (error) {
    throw fail("network");
  }
  if (!response.ok) throw fail(body.error || "server_error", body.fields);
  return body;
}

// The other scripts use these. analytics.js replaces track().
Object.assign(LB, { feature, el, icon, send, online, reducedMotion, isRtl, track() {} });

// ---------------------------------------------------------
// Header shadow
// ---------------------------------------------------------
const nav = $("#nav");
feature("header", () => {
  if (!nav) return;
  const update = () => nav.classList.toggle("is-scrolled", window.scrollY > 8);
  window.addEventListener("scroll", update, { passive: true });
  update();
});

// ---------------------------------------------------------
// Mobile menu
// ---------------------------------------------------------
const navToggle = $("#navToggle");
const navLinks = $("#navLinks");

function setMenu(open) {
  if (!navToggle || !navLinks) return;
  navLinks.classList.toggle("is-open", open);
  navToggle.setAttribute("aria-expanded", String(open));
  navToggle.setAttribute("aria-label", open ? "Close menu" : "Open menu");
}
feature("mobile menu", () => {
  if (!navToggle || !navLinks) return;
  const isOpen = () => navLinks.classList.contains("is-open");
  navToggle.addEventListener("click", () => setMenu(!isOpen()));
  $$("a", navLinks).forEach((a) => a.addEventListener("click", () => setMenu(false)));
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || !isOpen()) return;
    setMenu(false);
    navToggle.focus();
  });
  document.addEventListener("click", (e) => { if (isOpen() && !nav.contains(e.target)) setMenu(false); });
});

// ---------------------------------------------------------
// Light / dark theme: light by default, the visitor's choice is remembered
// ---------------------------------------------------------
feature("theme", () => {
  const button = $(".theme-toggle");
  if (!button) return;
  const other = () => (document.documentElement.dataset.theme === "dark" ? "light" : "dark");
  const label = () => button.setAttribute("aria-label", `Switch to ${other()} theme`);
  button.addEventListener("click", () => {
    const next = other();
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem("theme", next); } catch (e) { /* storage unavailable */ }
    label();
  });
  label();
});

// ---------------------------------------------------------
// Language menu and translation offer (languages live in lang.js)
// ---------------------------------------------------------
feature("language", () => {
const langBox = $(".lang");
if (!langBox || typeof LANGUAGES === "undefined") return;
const langBtn = langBox.querySelector(".lang__btn");
const langMenu = langBox.querySelector(".lang__menu");

langMenu.innerHTML = `<ul>${LANGUAGES.map(({ code, name }) =>
  `<li><a href="${languageUrl(code)}" lang="${code}"${code === currentLang ? ' aria-current="true"' : ""}>${name}</a></li>`).join("")}</ul>
  <p lang="en" dir="ltr">Opens in Google Translate. Your choice is remembered.</p>`;

// Every translation starts here, from a click
function chooseLanguage(code) {
  if (!onTranslate) saveLanguage(code);
  document.querySelector(".lang-ask")?.remove();
  if (code !== currentLang) window.location.assign(languageUrl(code));
}

function setLangMenu(open) {
  langMenu.hidden = !open;
  langBtn.setAttribute("aria-expanded", String(open));
  if (open) setMenu(false);
}

langBtn.addEventListener("click", () => setLangMenu(langMenu.hidden));
langMenu.addEventListener("click", (e) => {
  const link = e.target.closest("a");
  if (!link) return;
  e.preventDefault(); // Google rewrites links inside translated pages, so navigate directly
  setLangMenu(false);
  chooseLanguage(link.lang);
});
document.addEventListener("click", (e) => { if (!langBox.contains(e.target)) setLangMenu(false); });
langBox.addEventListener("focusout", (e) => { if (e.relatedTarget && !langBox.contains(e.relatedTarget)) setLangMenu(false); });
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !langMenu.hidden) {
    setLangMenu(false);
    langBtn.focus();
  }
});

// Offer a translation when the browser prefers another supported language
// and the visitor has not chosen one yet
const offer = !onTranslate && !savedLanguage() && findLanguage(browserLanguage());
if (offer && offer.ask) {
  const ask = document.createElement("section");
  ask.className = "lang-ask";
  ask.setAttribute("aria-label", "Language suggestion");
  ask.innerHTML = `
    <p lang="${offer.code}"${offer.rtl ? ' dir="rtl"' : ""}>${offer.ask}</p>
    <div>
      <button type="button" class="btn btn--primary btn--sm" lang="${offer.code}">${offer.yes}</button>
      <button type="button" class="btn btn--outline btn--sm">Keep English</button>
    </div>
    <small>Opens in Google Translate. Your choice is remembered.</small>`;
  const [yes, no] = ask.querySelectorAll("button");
  yes.addEventListener("click", () => chooseLanguage(offer.code));
  no.addEventListener("click", () => chooseLanguage("en"));
  nav.after(ask);
}
});

// ---------------------------------------------------------
// Projects: one large card each, in the project's own colour
// ---------------------------------------------------------
feature("projects", () => {
  const box = $("#projectList");
  if (!box || !Array.isArray(LB.projects)) return;
  if (!LB.projects.length) return box.replaceChildren(el("p", { class: "empty" }, "Projects will be added here soon."));

  box.replaceChildren(...LB.projects.map((p) => {
    const host = /^https?:\/\//.test(p.liveUrl) ? new URL(p.liveUrl).hostname.replace(/^www\./, "") : "";
    const link = host // no real link, no button
      ? el("a", { class: "btn btn--white", href: p.liveUrl, target: "_blank", rel: "noopener noreferrer" }, `Visit ${host}`)
      : null;
    link?.addEventListener("click", () => LB.track("project_opened", p.title));
    const card = el("article", { class: "work reveal" },
      el("div", { class: "work__copy" },
        el("p", { class: "work__sector" }, p.sector),
        el(box.dataset.heading || "h2", {}, p.title),
        el("p", {}, p.description),
        link),
      p.image ? el("div", { class: "work__shot" }, el("img", { src: p.image, alt: `${p.title} website`, width: 1280, height: 720, loading: "lazy", decoding: "async" })) : null);
    if (p.colour) card.style.setProperty("--work", p.colour);
    return card;
  }));
});

// ---------------------------------------------------------
// Homepage service panels: on wide screens one is open, and pointing at, clicking or
// tabbing to another opens it. On small screens, or without JavaScript, all are open.
// ---------------------------------------------------------
feature("service panels", () => {
  const box = $("#servicePanels");
  if (!box) return;
  const panels = $$(".svc-panel", box);
  const wide = window.matchMedia("(min-width: 1001px)");
  const open = (panel) => panels.forEach((p) => {
    p.classList.toggle("is-open", p === panel);
    $("h3 button", p)?.setAttribute("aria-expanded", String(p === panel));
  });
  function layout() {
    box.classList.toggle("is-live", wide.matches);
    panels.forEach((p) => {
      const h3 = $("h3", p), button = $("button", h3);
      if (wide.matches && !button) h3.append(el("button", { type: "button" }, ...h3.childNodes));
      if (!wide.matches && button) button.replaceWith(...button.childNodes);
    });
    open($(".is-open", box) || panels[0]);
  }
  panels.forEach((p) => {
    p.addEventListener("click", () => open(p));
    p.addEventListener("pointerenter", (e) => { if (e.pointerType === "mouse") open(p); });
    p.addEventListener("focusin", () => open(p));
  });
  wide.addEventListener("change", layout);
  layout();
});

// ---------------------------------------------------------
// Prices. Set in naira (data-ngn) and converted with the published rates in config.js.
// The choice of currency is remembered and applies to every page.
// ---------------------------------------------------------
const RATES = LB.rates || {};
const CURRENCIES = { ngn: ["₦", 1], usd: ["$", RATES.usd], gbp: ["£", RATES.gbp] };
let currency = "ngn";
try { currency = localStorage.getItem("currency") || "ngn"; } catch (e) { /* storage unavailable */ }
if (!CURRENCIES[currency]?.[1]) currency = "ngn"; // unknown, or its rate is missing

// "₦50,000" exactly, or a rounded conversion such as "≈ $36"
LB.money = (naira) => {
  const [symbol, rate] = CURRENCIES[currency];
  return `${currency === "ngn" ? "" : "≈ "}${symbol}${Math.round(naira / rate).toLocaleString("en-US")}`;
};
LB.currency = () => currency;

const SETTINGS_OFFER = LB.offer; // from config.js
// The running offer, or null. The discount comes off the naira price, once, and only then is the
// amount converted. The pages themselves always hold the normal prices.
let offer = null;
LB.offer = () => offer;
// Offers apply to everything except the optional add-ons (data-discount in the pages).
LB.offerPrice = (naira, discount) => (offer && discount ? Math.round((naira * (100 - offer.percent)) / 100) : naira);
// "₦108,000", or during an offer the old price struck through, the new one and "10% OFF"
LB.priceNodes = (naira, discount) => (!offer || !discount ? [LB.money(naira)] : [
  el("span", { class: "sr-only" }, "Normal price "), el("del", {}, LB.money(naira)),
  el("span", { class: "sr-only" }, " Now"), " ", el("b", {}, LB.money(LB.offerPrice(naira, true))), " ", el("span", { class: "off" }, `${offer.percent}% OFF`)]);

function showPrices() {
  $$(".money").forEach((m) => m.replaceChildren(...LB.priceNodes(Number(m.dataset.ngn), "discount" in m.dataset)));
  document.dispatchEvent(new Event("pricechange"));
}

// ---------------------------------------------------------
// The offer. Managed in the dashboard and kept in the database, which decides when it starts and
// ends. While Supabase isn't connected, the one in config.js is used instead. When the server
// can't be reached, the normal prices are shown rather than a discount that may have ended.
// ---------------------------------------------------------
feature("offer", () => {
  const KEEP = 10 * 60000; // the last answer avoids a jump on the next page; it is checked again at once
  let timer = 0, checked = 0;

  function show(next) {
    const valid = next && Number.isInteger(next.percent) && next.percent >= 1 && next.percent <= 90;
    offer = valid ? next : null;
    const fill = (name, text) => $$(`[data-offer-${name}]`).forEach((n) => (n.textContent = text));
    if (offer) {
      fill("title", offer.title);
      fill("message", offer.message);
      fill("percent", `${offer.percent}%`);
      const language = typeof currentLang === "string" && currentLang !== "en" ? currentLang : "en-GB";
      // An offer that ends at midnight is shown with its last day
      fill("ends", offer.ends_at ? `Until ${new Intl.DateTimeFormat(language, { dateStyle: "long" }).format(new Date(Date.parse(offer.ends_at) - 1))}.` : "");
    }
    $$("[data-offer]").forEach((n) => (n.hidden = !offer));
    showPrices();
  }
  // While Supabase isn't connected
  function fromSettings() {
    const o = SETTINGS_OFFER, now = Date.now(), starts = Date.parse(o?.starts), ends = o?.ends ? Date.parse(o.ends) : Infinity;
    const next = [starts, ends].filter((t) => t > now && t < Infinity);
    return { promotion: starts <= now && ends > now ? { ...o, ends_at: o.ends || null } : null, next_change_ms: next.length ? Math.min(...next) - now : null };
  }
  async function check() {
    clearTimeout(timer);
    checked = Date.now();
    let answer = null;
    try {
      answer = online ? await send("promotion", {}) : fromSettings();
      try { if (online) localStorage.setItem("offer", JSON.stringify({ at: Date.now(), ...answer })); } catch (e) { /* storage unavailable */ }
    } catch (error) {
      try { localStorage.removeItem("offer"); } catch (e) { /* storage unavailable */ }
    }
    show(answer?.promotion);
    // Look again when it starts or ends, and every five minutes in case it was changed
    timer = setTimeout(check, Math.min(answer?.next_change_ms ?? Infinity, 5 * 60000) + 500);
  }
  if (online) {
    try {
      const last = JSON.parse(localStorage.getItem("offer"));
      const age = Date.now() - last.at;
      if (age >= 0 && age < Math.min(KEEP, last.next_change_ms ?? Infinity)) show(last.promotion);
    } catch (e) { /* nothing remembered */ }
  }
  check();
  document.addEventListener("visibilitychange", () => { if (!document.hidden && Date.now() - checked > 30000) check(); });
});

feature("currency", () => {
  const buttons = $$("button[data-currency]");
  function show() {
    showPrices();
    buttons.forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.currency === currency)));
  }
  buttons.forEach((b) => {
    b.disabled = !CURRENCIES[b.dataset.currency][1];
    b.addEventListener("click", () => {
      currency = b.dataset.currency;
      try { localStorage.setItem("currency", currency); } catch (e) { /* storage unavailable */ }
      show();
    });
  });
  show();
});

// Phones show one package of the comparison at a time
feature("package switch", () => {
  const table = $("#compare");
  if (!table) return;
  const buttons = $$(".tier-switch button");
  buttons.forEach((b) => b.addEventListener("click", () => {
    table.dataset.show = b.dataset.tier;
    buttons.forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
  }));
});

// ---------------------------------------------------------
// Scroll reveal
// ---------------------------------------------------------
feature("scroll reveal", () => {
  const items = $$(".reveal");
  if (!("IntersectionObserver" in window) || reducedMotion.matches) return items.forEach((i) => i.classList.add("is-visible"));
  const io = new IntersectionObserver((entries) => {
    entries.filter((e) => e.isIntersecting).forEach((e) => {
      e.target.classList.add("is-visible");
      io.unobserve(e.target);
    });
  }, { threshold: 0.12, rootMargin: "0px 0px -40px 0px" });
  items.forEach((i) => io.observe(i));
});

// ---------------------------------------------------------
// Phone swipe rows: keyboard users can focus and scroll them, but only
// while they actually scroll
// ---------------------------------------------------------
feature("swipe rows", () => {
  const rows = $$(".grid2");
  const sync = () => rows.forEach((row) => {
    if (row.scrollWidth > row.clientWidth + 1) row.tabIndex = 0;
    else row.removeAttribute("tabindex");
  });
  window.addEventListener("resize", sync);
  sync();
});

// ---------------------------------------------------------
// Official contact details from config.js
// ---------------------------------------------------------
feature("contact details", () => {
  const links = {
    email: (v) => el("a", { href: `mailto:${v}` }, v),
    whatsapp: (v) => el("a", { href: `https://wa.me/${v.replace(/\D/g, "")}`, target: "_blank", rel: "noopener noreferrer" }, `+${v.replace(/\D/g, "")}`),
  };
  $$("[data-contact]").forEach((place) => {
    const kind = place.dataset.contact, value = LB.contact?.[kind];
    if (value) place.replaceChildren(links[kind](value));
  });
});

// ---------------------------------------------------------
// Phone-only "Start a project" button, and "Back to top" on every page
// ---------------------------------------------------------
feature("quick links", () => {
  const contact = $('.nav__links a[href$="contact.html"]');
  const footer = $(".footer");
  const bar = el("nav", { "aria-label": "Quick links" });
  const quick = contact && !document.body.matches(".page-contact, .page-book")
    ? el("a", { class: "mcta", href: contact.getAttribute("href") }, el("span", {}, "Start a project"), icon("i-arrow")) : null;
  const top = el("button", { type: "button", class: "to-top", "aria-label": "Back to top" }, icon("i-send"));
  bar.append(...[quick, top].filter(Boolean));
  document.body.append(bar);

  let atFooter = false;
  function update() {
    const showQuick = Boolean(quick) && window.scrollY > window.innerHeight * 0.6 && !atFooter;
    if (quick) {
      quick.classList.toggle("is-shown", showQuick);
      quick.tabIndex = showQuick ? 0 : -1;
    }
    top.classList.toggle("is-shown", window.scrollY > 400);
  }
  if (footer && "IntersectionObserver" in window) {
    new IntersectionObserver(([entry]) => { atFooter = entry.isIntersecting; update(); }).observe(footer);
  }
  top.addEventListener("click", () => {
    window.scrollTo({ top: 0, behavior: scrollStyle() });
    $(".logo")?.focus({ preventScroll: true }); // keyboard users continue from the top
  });
  window.addEventListener("scroll", update, { passive: true });
  update();
});

// ---------------------------------------------------------
// Footer year
// ---------------------------------------------------------
feature("year", () => {
  const year = $("#year");
  if (year) year.textContent = new Date().getFullYear();
});
})();
