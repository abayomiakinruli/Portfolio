// ---------------------------------------------------------
// Homepage tips: visitors pick a topic and see everything on it at once.
// Each visit opens on a different topic. The content is in tips-data.js and the
// drawings, one per topic, are in Assets/tips.svg.
// ---------------------------------------------------------
(function () {
"use strict";
const LB = window.LAZYBOX;
if (!LB?.feature) return;
const TONES = ["blue", "teal", "rose", "amber"];
const SVG = "http://www.w3.org/2000/svg";

LB.feature("tips", () => {
  const box = document.getElementById("tips");
  if (!box || !LB.tips?.length) return;
  const { el } = LB;
  const topics = Object.entries(LB.tipCategories)
    .map(([key, name]) => ({ key, name, tips: LB.tips.filter((t) => t.category === key) }))
    .filter((t) => t.tips.length);

  function drawing(key) {
    const svg = document.createElementNS(SVG, "svg");
    svg.setAttribute("class", "tip__art");
    svg.setAttribute("aria-hidden", "true");
    const use = document.createElementNS(SVG, "use");
    use.setAttribute("href", `Assets/tips.svg#${key}`);
    svg.append(use);
    return svg;
  }
  const card = (tip, name, art) => el("article", { class: name }, art,
    el("div", {}, el("h3", {}, tip.title), el("p", {}, tip.text),
      tip.link && el("a", { class: "tip__link", href: tip.link.href }, tip.link.label)));

  const tabs = topics.map((t, i) => el("button", { type: "button", role: "tab", id: `tip-${t.key}`, class: "tips__topic", "aria-controls": "tipsPanel", "data-tone": TONES[i % TONES.length] }, t.name));
  const row = el("div", { class: "tips__topics", role: "tablist", "aria-labelledby": "tipsTitle" }, ...tabs);
  const panel = el("div", { class: "tips__panel", id: "tipsPanel", role: "tabpanel", tabindex: "0" });

  function show(index) {
    const { key, tips: [first, ...others] } = topics[index];
    tabs.forEach((tab, i) => {
      tab.setAttribute("aria-selected", String(i === index));
      tab.tabIndex = i === index ? 0 : -1;
    });
    panel.setAttribute("aria-labelledby", tabs[index].id);
    panel.dataset.tone = tabs[index].dataset.tone;
    panel.replaceChildren(card(first, "tip tip--lead", drawing(key)), el("div", { class: "tips__more" }, ...others.map((t) => card(t, "tip"))));
    // On phones the topics scroll sideways: keep the chosen one in view, without moving the page
    const a = row.getBoundingClientRect(), b = tabs[index].getBoundingClientRect();
    row.scrollBy({ left: b.left + b.width / 2 - a.left - a.width / 2, behavior: LB.reducedMotion.matches ? "auto" : "smooth" });
  }

  row.addEventListener("click", (e) => {
    const index = tabs.indexOf(e.target.closest("[role=tab]"));
    if (index >= 0) show(index);
  });
  row.addEventListener("keydown", (e) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key] * (document.documentElement.dir === "rtl" ? -1 : 1);
    const at = tabs.indexOf(document.activeElement);
    const to = e.key === "Home" ? 0 : e.key === "End" ? tabs.length - 1 : (at + step + tabs.length) % tabs.length;
    if (at < 0 || Number.isNaN(to)) return;
    e.preventDefault();
    show(to);
    tabs[to].focus({ preventScroll: true });
  });

  box.replaceChildren(row, panel);
  show(Math.floor(Math.random() * topics.length));
});
})();
