// ---------------------------------------------------------
// Portfolio projects — add, edit or reorder entries here.
//
// category:  "professional" | "brand"
// status:    short label shown under the project number
// sector:    what kind of project it is
// contribution: what I did myself
// teamwork:  what was done together with others (leave out for solo projects)
// unavailable: true shows "Website temporarily unavailable" instead of the Visit
//            button; delete the line when the site is back
// liveUrl / sourceUrl: leave "" when there is no real link — the link is hidden.
// image:     cover picture (16:9 works best). Leave "" for a plain branded cover.
// ---------------------------------------------------------
const PROJECTS = [
  {
    title: "AcademiaHub Africa Platform",
    category: "professional",
    status: "Professional work",
    sector: "Education & research",
    description: "A student-focused education and research platform.",
    contribution:
      "Front-end development, reusable components, responsive UI improvements, navigation and metadata.",
    teamwork: "Collaborative GitHub pull requests.",
    liveUrl: "https://academiahubafrica.org",
    sourceUrl: "",
    image: "Assets/projects/academiahub.jpg",
  },
  {
    title: "ORBITAL — Digital Asset Trading",
    category: "brand",
    status: "My brand",
    sector: "Digital assets",
    description: "My cryptocurrency trading brand and digital asset trading project.",
    contribution:
      "Scope covers website development, trading workflows, Telegram bot planning and development, rate displays, transaction tracking and customer support flows.",
    liveUrl: "https://orbitaldex.com",
    sourceUrl: "",
    image: "Assets/projects/orbital.jpg",
  },
];

// ---------------------------------------------------------
// Settings
// ---------------------------------------------------------
const CONTACT_EMAIL = "abayomiakinruli@gmail.com";

const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

// ---------------------------------------------------------
// Sticky nav shadow
// ---------------------------------------------------------
const nav = document.getElementById("nav");
const onScroll = () => nav.classList.toggle("is-scrolled", window.scrollY > 8);
window.addEventListener("scroll", onScroll, { passive: true });
onScroll();

// ---------------------------------------------------------
// Mobile menu
// ---------------------------------------------------------
const navToggle = document.getElementById("navToggle");
const navLinks = document.getElementById("navLinks");

function setMenu(open) {
  navLinks.classList.toggle("is-open", open);
  navToggle.setAttribute("aria-expanded", String(open));
  navToggle.setAttribute("aria-label", open ? "Close menu" : "Open menu");
}

navToggle.addEventListener("click", () => setMenu(!navLinks.classList.contains("is-open")));
navLinks.querySelectorAll("a").forEach((a) => a.addEventListener("click", () => setMenu(false)));
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && navLinks.classList.contains("is-open")) {
    setMenu(false);
    navToggle.focus();
  }
});
document.addEventListener("click", (e) => {
  if (navLinks.classList.contains("is-open") && !nav.contains(e.target)) setMenu(false);
});

// ---------------------------------------------------------
// Light / dark theme: light by default, the visitor's choice is remembered
// ---------------------------------------------------------
const themeBtn = document.querySelector(".theme-toggle");

const currentTheme = () => document.documentElement.dataset.theme || "light";

function syncThemeButton() {
  const next = currentTheme() === "dark" ? "light" : "dark";
  themeBtn.setAttribute("aria-label", `Switch to ${next} theme`);
}

themeBtn.addEventListener("click", () => {
  const next = currentTheme() === "dark" ? "light" : "dark";
  document.documentElement.dataset.theme = next;
  try { localStorage.setItem("theme", next); } catch (e) { /* storage unavailable */ }
  syncThemeButton();
});
syncThemeButton();

// ---------------------------------------------------------
// Language menu and translation offer (languages live in lang.js)
// ---------------------------------------------------------
const langBox = document.querySelector(".lang");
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

// ---------------------------------------------------------
// Projects
// ---------------------------------------------------------
const escapeHtml = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const pad = (n) => String(n).padStart(2, "0");

// One carousel card per project: cover image, label, title, summary, button
function projectCard(p, i) {
  const cover = p.image
    ? `<img src="${escapeHtml(p.image)}" alt="" ${i ? 'loading="lazy"' : 'fetchpriority="high"'}>`
    : `<span class="pcard__blank"><span>${escapeHtml(p.title.split(" — ")[0])}</span></span>`;
  const external = /^https?:/.test(p.liveUrl);
  const host = external ? new URL(p.liveUrl).hostname.replace(/^www\./, "") : "";
  // Address shown in the browser frame
  const address = external ? host : p.liveUrl ? `abayomiakinruli.github.io/Portfolio/${p.liveUrl}` : "";
  const link = p.unavailable
    ? `<span class="pcard__soon">Website temporarily unavailable</span>`
    : p.liveUrl
    ? external
      ? `<a class="btn btn--outline btn--sm" href="${escapeHtml(p.liveUrl)}" target="_blank" rel="noopener">Visit ${escapeHtml(host)}</a>`
      : `<a class="btn btn--outline btn--sm" href="${escapeHtml(p.liveUrl)}">Open project</a>`
    : p.sourceUrl
      ? `<a class="btn btn--outline btn--sm" href="${escapeHtml(p.sourceUrl)}" target="_blank" rel="noopener">Source code</a>`
      : `<span class="pcard__soon">Public link coming soon</span>`;

  return `
    <li class="pcard" aria-roledescription="slide" aria-label="${i + 1} of ${projects.length}: ${escapeHtml(p.title)}">
      <div class="pcard__frame">
        <div class="pcard__browser">
          <div class="pcard__bar" aria-hidden="true"><i></i><i></i><i></i>${address ? `<span>${escapeHtml(address)}</span>` : ""}</div>
          <div class="pcard__cover">${cover}</div>
        </div>
      </div>
      <div class="pcard__body">
        <span class="pcard__label">${escapeHtml(p.status)}</span>
        <h2>${escapeHtml(p.title)}</h2>
        <p>${escapeHtml(p.description)}</p>
        <dl class="pcard__work">
          <div><dt>${p.teamwork ? "My contribution" : "My work"}</dt><dd>${escapeHtml(p.contribution)}</dd></div>
          ${p.teamwork ? `<div><dt>Team collaboration</dt><dd>${escapeHtml(p.teamwork)}</dd></div>` : ""}
        </dl>
        ${link}
      </div>
    </li>`;
}

// Only the home page has the projects carousel
const projects = PROJECTS;
const carousel = document.getElementById("projectCarousel");
if (carousel) {
  carousel.innerHTML = projects.length
    ? `<div class="carousel__viewport">
         <button type="button" class="carousel__arrow carousel__arrow--prev" aria-label="Previous project"><svg class="icon"><use href="#i-arrow"/></svg></button>
         <ul class="carousel__track" tabindex="0" aria-label="Projects">${projects.map(projectCard).join("")}</ul>
         <button type="button" class="carousel__arrow carousel__arrow--next" aria-label="Next project"><svg class="icon"><use href="#i-arrow"/></svg></button>
       </div>
       <div class="carousel__dots"></div>`
    : `<p class="empty">Projects will be added here soon.</p>`;
}

// ---------------------------------------------------------
// Pricing currency switch (USD / GBP), remembered per visitor
// ---------------------------------------------------------
const currencyBtns = document.querySelectorAll("[data-currency]");

function setCurrency(code) {
  document.documentElement.dataset.currency = code;
  currencyBtns.forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.currency === code)));
  try { localStorage.setItem("currency", code); } catch (e) { /* storage unavailable */ }
}

if (currencyBtns.length) {
  let saved = "usd";
  try { saved = localStorage.getItem("currency") === "gbp" ? "gbp" : "usd"; } catch (e) { /* storage unavailable */ }
  setCurrency(saved);
  currencyBtns.forEach((b) => b.addEventListener("click", () => setCurrency(b.dataset.currency)));
}

// ---------------------------------------------------------
// Floating tabs (services, pricing)
// Click, or use arrow keys / Home / End, to switch panels.
// ---------------------------------------------------------
const isRtl = () => document.documentElement.dir === "rtl";

document.querySelectorAll("[data-tabs]").forEach((group) => {
  const tabs = [...group.querySelectorAll('[role="tab"]')];

  const list = group.querySelector('[role="tablist"]');

  function select(tab, focus) {
    tabs.forEach((t) => {
      const on = t === tab;
      t.setAttribute("aria-selected", String(on));
      t.tabIndex = on ? 0 : -1;
      document.getElementById(t.getAttribute("aria-controls")).hidden = !on;
    });
    if (focus) tab.focus();
    // On phones the tab bar scrolls sideways: keep the selected tab in view
    if (list.scrollWidth > list.clientWidth) {
      const t = tab.getBoundingClientRect(), l = list.getBoundingClientRect();
      const left = isRtl() ? t.right - l.right + 8 : t.left - l.left - 8;
      list.scrollBy({ left, behavior: prefersReducedMotion ? "auto" : "smooth" });
    }
  }
  group.selectTab = select;

  tabs.forEach((tab, i) => {
    tab.addEventListener("click", () => select(tab));
    tab.addEventListener("keydown", (e) => {
      const ahead = isRtl() ? -1 : 1;
      const keys = { ArrowRight: i + ahead, ArrowDown: i + 1, ArrowLeft: i - ahead, ArrowUp: i - 1, Home: 0, End: tabs.length - 1 };
      if (!(e.key in keys)) return;
      e.preventDefault();
      select(tabs[(keys[e.key] + tabs.length) % tabs.length], true);
    });
  });
});

// Links such as pricing.html#panel-pr-care open that tab
function openLinkedTab() {
  const panel = location.hash.length > 1 && document.getElementById(location.hash.slice(1));
  if (!panel || panel.getAttribute("role") !== "tabpanel") return;
  const group = panel.closest("[data-tabs]");
  group.selectTab(document.getElementById(panel.getAttribute("aria-labelledby")));
  group.scrollIntoView();
}
window.addEventListener("hashchange", openLinkedTab);
openLinkedTab();

// ---------------------------------------------------------
// Projects carousel: arrows, dots, swipe (native scroll-snap)
// and autoplay every 5s. Autoplay pauses on hover, keyboard
// focus, when off-screen, or via the button, and is skipped
// for visitors who prefer reduced motion.
// ---------------------------------------------------------
const track = carousel?.querySelector(".carousel__track");

if (track) {
  const cards = [...track.children];
  const dotsBox = carousel.querySelector(".carousel__dots");
  const prevBtn = carousel.querySelector(".carousel__arrow--prev");
  const nextBtn = carousel.querySelector(".carousel__arrow--next");
  const step = () => cards[1] ? cards[1].offsetLeft - cards[0].offsetLeft : track.clientWidth;
  // Positions = cards that can sit at the left edge (2 visible on desktop → 5 positions for 6 cards)
  const positions = () => Math.max(1, cards.length - Math.round(track.clientWidth / step()) + 1);
  const current = () => Math.min(positions() - 1, Math.round(track.scrollLeft / step()));
  const goTo = (i) => track.scrollTo({ left: i * step(), behavior: prefersReducedMotion ? "auto" : "smooth" });

  function buildDots() {
    dotsBox.innerHTML = Array.from({ length: positions() }, (_, i) =>
      `<button type="button" class="carousel__dot" aria-label="Show project ${i + 1}"></button>`).join("");
    dotsBox.querySelectorAll("button").forEach((d, i) => d.addEventListener("click", () => goTo(i)));
    syncCarousel();
  }

  function syncCarousel() {
    const i = current(), last = positions() - 1;
    dotsBox.querySelectorAll("button").forEach((d, k) => d.setAttribute("aria-current", String(k === i)));
    prevBtn.disabled = i === 0;
    nextBtn.disabled = i === last;
    dotsBox.hidden = prevBtn.hidden = nextBtn.hidden = last === 0;
  }

  prevBtn.addEventListener("click", () => goTo(current() - 1));
  nextBtn.addEventListener("click", () => goTo(current() + 1));
  track.addEventListener("scroll", () => requestAnimationFrame(syncCarousel), { passive: true });
  window.addEventListener("resize", buildDots);
  buildDots();

  if (!prefersReducedMotion && cards.length > 1) {
    let hovered = false, offscreen = false;
    carousel.addEventListener("mouseenter", () => (hovered = true));
    carousel.addEventListener("mouseleave", () => (hovered = false));
    new IntersectionObserver(([entry]) => (offscreen = !entry.isIntersecting)).observe(carousel);

    setInterval(() => {
      if (hovered || offscreen || carousel.contains(document.activeElement)) return;
      const i = current();
      goTo(i >= positions() - 1 ? 0 : i + 1);
    }, 5000);
  }
}


// ---------------------------------------------------------
// Scroll reveal
// ---------------------------------------------------------
const revealEls = document.querySelectorAll(".reveal:not(.is-visible)");
if ("IntersectionObserver" in window && !prefersReducedMotion) {
  const io = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        entry.target.classList.add("is-visible");
        io.unobserve(entry.target);
      });
    },
    { threshold: 0.12, rootMargin: "0px 0px -40px 0px" }
  );
  revealEls.forEach((el) => io.observe(el));
} else {
  revealEls.forEach((el) => el.classList.add("is-visible"));
}

// ---------------------------------------------------------
// Inquiry form — validates, then opens the visitor's email app
// with the message pre-filled (no backend on GitHub Pages).
// ---------------------------------------------------------
// Only the contact page has the form
const form = document.getElementById("inquiryForm");
const statusEl = document.getElementById("formStatus");
if (form) {

const RULES = {
  name: (v) => (v.trim().length >= 2 ? "" : "Please enter your full name."),
  email: (v) => (/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.trim()) ? "" : "Please enter a valid email address."),
  description: (v) => (v.trim().length >= 20 ? "" : "Please describe your project in at least 20 characters."),
};

function validateField(field) {
  const rule = RULES[field.name];
  if (!rule) return true;
  const message = rule(field.value);
  const errorEl = document.getElementById(field.getAttribute("aria-describedby"));
  field.setAttribute("aria-invalid", message ? "true" : "false");
  if (errorEl) errorEl.textContent = message;
  return !message;
}

form.querySelectorAll("input, select, textarea").forEach((field) => {
  field.addEventListener("blur", () => field.value && validateField(field));
  field.addEventListener("input", () => field.getAttribute("aria-invalid") === "true" && validateField(field));
});

form.addEventListener("submit", (e) => {
  e.preventDefault();
  const fields = [...form.querySelectorAll("[name]")].filter((f) => RULES[f.name]);
  const invalid = fields.filter((f) => !validateField(f));

  if (invalid.length) {
    statusEl.className = "form__status is-error";
    statusEl.textContent = `Please fix ${invalid.length === 1 ? "the highlighted field" : "the highlighted fields"} and try again.`;
    invalid[0].focus();
    return;
  }

  const d = Object.fromEntries(new FormData(form));
  const subject = `Project brief: ${d.type} — ${d.name.trim()}`;
  const body = [
    `Name: ${d.name.trim()}`,
    `Email: ${d.email.trim()}`,
    `Company: ${d.company.trim() || "Not specified"}`,
    `What I need: ${d.type}`,
    `Budget: ${d.budget}`,
    "",
    d.description.trim(),
  ].join("\n");

  window.location.href = `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;

  statusEl.className = "form__status is-info";
  statusEl.innerHTML = `Your email app should now open with your project brief ready. Press <strong>send</strong> there to deliver it. If nothing opened, email <a href="mailto:${CONTACT_EMAIL}">${CONTACT_EMAIL}</a> or call <a href="tel:+2348153978826">+234 815 397 8826</a>.`;
});
}

// ---------------------------------------------------------
// Phone swipe rows: let keyboard users focus and scroll them,
// but only while they actually scroll.
// ---------------------------------------------------------
const swipeRows = document.querySelectorAll(".grid2, .caps");
function syncSwipeRows() {
  swipeRows.forEach((row) => {
    if (row.scrollWidth > row.clientWidth + 1) row.tabIndex = 0;
    else row.removeAttribute("tabindex");
  });
}
window.addEventListener("resize", syncSwipeRows);
syncSwipeRows();

// ---------------------------------------------------------
// Phone-only sticky "Start a project" button.
// Appears after the first screen; hides near the contact form and footer.
// ---------------------------------------------------------
{
  const onPricing = !!document.getElementById("contact");
  const mcta = document.createElement("a");
  mcta.className = "mcta";
  mcta.href = onPricing ? "#contact" : document.querySelector(".nav__cta").getAttribute("href");
  mcta.innerHTML = `<span>Start a project</span><svg class="icon" aria-hidden="true"><use href="#i-arrow"/></svg>`;
  // In a labelled landmark so screen-reader users can find it
  const bar = document.createElement("nav");
  bar.setAttribute("aria-label", "Quick links");
  bar.appendChild(mcta);
  document.body.appendChild(bar);

  const blockers = new Set();
  const update = () => {
    const show = window.scrollY > window.innerHeight * 0.6 && blockers.size === 0;
    mcta.classList.toggle("is-shown", show);
    mcta.tabIndex = show ? 0 : -1;
  };
  if ("IntersectionObserver" in window) {
    const io = new IntersectionObserver((entries) => {
      entries.forEach((e) => (e.isIntersecting ? blockers.add(e.target) : blockers.delete(e.target)));
      update();
    });
    document.querySelectorAll("#contact, .footer").forEach((el) => io.observe(el));
  }
  window.addEventListener("scroll", update, { passive: true });
  update();
}

// ---------------------------------------------------------
// "Back to top" button, on every page. Appears after scrolling down;
// hides at the page end, where the AA badge does the same job.
// ---------------------------------------------------------
{
  const toTop = document.createElement("button");
  toTop.type = "button";
  toTop.className = "to-top";
  toTop.setAttribute("aria-label", "Back to top");
  toTop.innerHTML = `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19V5"/><path d="m5 12 7-7 7 7"/></svg>`;
  document.querySelector('nav[aria-label="Quick links"]').appendChild(toTop);

  let atEnd = false;
  const update = () => toTop.classList.toggle("is-shown", window.scrollY > 400 && !atEnd);
  if ("IntersectionObserver" in window) {
    new IntersectionObserver(([entry]) => { atEnd = entry.isIntersecting; update(); })
      .observe(document.querySelector(".footer__base"));
  }
  toTop.addEventListener("click", () => {
    window.scrollTo({ top: 0, behavior: prefersReducedMotion ? "auto" : "smooth" });
    document.querySelector(".logo").focus({ preventScroll: true }); // keyboard users continue from the top
  });
  window.addEventListener("scroll", update, { passive: true });
  update();
}

// ---------------------------------------------------------
// Footer year
// ---------------------------------------------------------
document.getElementById("year").textContent = new Date().getFullYear();
