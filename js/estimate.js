// ---------------------------------------------------------
// Pricing page: adds up a starting estimate. The choices and amounts are in the page
// itself, written there from tools/pricing.json.
// ---------------------------------------------------------
(function () {
"use strict";
const LB = window.LAZYBOX;
if (!LB?.feature) return;

LB.feature("estimate", () => {
  const box = document.getElementById("estimate");
  if (!box) return;
  const get = (id) => document.getElementById(id);
  const base = get("est-base"), items = get("estItems"), total = get("estTotal"), month = get("estMonth"), note = get("estNote"), link = get("estLink");
  const extras = [...box.querySelectorAll(".extra input")];
  const naira = (n) => `₦${n.toLocaleString("en-US")}`;
  const saved = get("estSaved");

  function update() {
    const chosen = base.selectedOptions[0];
    const lines = base.value ? [{ id: base.value, name: chosen.textContent, price: Number(chosen.dataset.ngn), discount: "discount" in chosen.dataset }] : [];
    for (const extra of extras) {
      const row = extra.closest(".extra"), hint = row.querySelector("small");
      const included = base.value !== "" && (extra.dataset.included || "").split(" ").includes(base.value);
      extra.disabled = included; // never charge twice for something the package has
      if (included) extra.checked = false;
      if (extra.dataset.included) {
        hint.textContent = included ? "Already part of this package" : "";
        hint.hidden = !included;
      }
      if (extra.checked) lines.push({ id: extra.value, name: row.querySelector(".extra__name").firstChild.textContent, price: Number(extra.dataset.ngn), monthly: "monthly" in extra.dataset });
    }
    // The offer comes off the main choice only, not the add-ons, once, in naira. The server works it out again for the enquiry.
    const sum = (list) => list.reduce((s, l) => s + LB.offerPrice(l.price, l.discount), 0);
    const offer = LB.offer(), less = lines.reduce((s, l) => s + l.price - LB.offerPrice(l.price, l.discount), 0);
    const once = sum(lines.filter((l) => !l.monthly)), monthly = sum(lines.filter((l) => l.monthly));

    items.replaceChildren(...(lines.length ? lines : [{ name: "Nothing chosen yet" }]).map((l) => LB.el("li", {},
      LB.el("span", {}, l.name), l.price ? LB.el("span", { class: "money-line notranslate", translate: "no" }, ...LB.priceNodes(l.price, l.discount)) : null)));
    total.textContent = LB.money(once);
    saved.hidden = !less;
    saved.textContent = less ? `Includes ${offer.percent}% off the ${chosen.textContent}` : "";
    month.hidden = !monthly;
    month.replaceChildren("plus ", LB.el("span", { class: "notranslate", translate: "no" }, LB.money(monthly)), " a month");
    note.textContent = chosen.dataset.note ? `${chosen.dataset.note} A starting estimate, not a quote.` : base.value === "custom" ? "Custom work always needs its own quote. This is only where prices start, with or without an offer." : "A starting estimate, not a quote. Domains, hosting and other third-party costs are extra.";

    if (LB.currency() !== "ngn") note.append(" Dollar and pound amounts are converted estimates. We confirm the final price in your quote.");

    const about = lines.length ? `${lines.map((l) => l.name).join(", ")}. Starting estimate: ${naira(once)}${monthly ? ` plus ${naira(monthly)} a month` : ""}${less ? `, including ${offer.percent}% off the ${chosen.textContent}` : ""}.` : "";
    const query = new URLSearchParams({ ...(chosen.dataset.service ? { service: chosen.dataset.service } : {}), ...(about ? { about } : {}), ...(lines.length ? { items: lines.map((l) => l.id).join(",") } : {}) });
    link.href = `contact.html?${query}`;
  }
  box.addEventListener("change", update);
  document.addEventListener("pricechange", update); // another currency, or an offer that starts or ends
  update();
});
})();
