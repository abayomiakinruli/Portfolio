// Keeps the shared parts of every page the same, and puts the prices from
// tools/pricing.json in the pages and in the assistant's knowledge.
//
//   node tools/sync-pages.mjs           update the pages, robots.txt and sitemap.xml
//   node tools/sync-pages.mjs --check   only report what is out of date
//
// Needed only after editing tools/partials/, tools/pricing.json, the page list below,
// or siteUrl and rates in config.js. The finished pages are committed, so GitHub Pages needs no build.
// Each page's own content, <title> and description are never touched: only the text
// between "<!-- shared:name -->" and "<!-- /shared:name -->".
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

const root = path.resolve(import.meta.dirname, "..");
const read = (f) => fs.readFileSync(path.join(root, f), "utf8");
const context = { window: {} };
vm.runInNewContext(read("config.js"), context);
const { siteUrl: site, rates } = context.window.LAZYBOX;
if (!/^https:\/\/.+\/$/.test(site)) throw new Error('siteUrl in config.js must start with https:// and end with "/"');

// page: [priority in the sitemap, extra scripts]
const PAGES = {
  "index.html": [1.0, ["js/projects-data.js", "js/tips-data.js", "js/tips.js"]],
  "services.html": [0.9, []],
  "projects.html": [0.9, ["js/projects-data.js"]],
  "platforms.html": [0.8, []],
  "pricing.html": [0.9, ["js/estimate.js"]],
  "about.html": [0.8, []],
  "contact.html": [0.8, ["js/enquiry.js"]],
  "book.html": [0.8, ["js/booking.js"]],
  "faq/index.html": [0.7, []],
  "privacy.html": [0.3, []],
  "terms.html": [0.3, []],
};
const partial = Object.fromEntries(["head", "header", "cta", "footer"].map((n) => [n, read(`tools/partials/${n}.html`)]));

const publicUrl = (page) => site + page.replace(/(^|\/)index\.html$/, "$1");
const structuredData = `
  <script type="application/ld+json">
  ${JSON.stringify({
    "@context": "https://schema.org",
    "@graph": [
      { "@type": "Organization", "@id": `${site}#organization`, name: "LazyBox", url: site, logo: `${site}brand/social-icon-1024.png`, description: "A digital community and web-solutions collective that designs, builds, improves and maintains websites, online stores and digital products." },
      { "@type": "WebSite", "@id": `${site}#website`, name: "LazyBox", url: site, inLanguage: "en", publisher: { "@id": `${site}#organization` } },
    ],
  }, null, 2).replace(/\n/g, "\n  ")}
  </script>`;

// ---------- Prices ----------
const pricing = JSON.parse(read("tools/pricing.json"));
const { packages, services } = pricing;
const byId = Object.fromEntries([...packages, ...services].map((p) => [p.id, p]));
// Offers lower everything except the optional add-ons
const discounted = (p) => packages.includes(p) || p.start === true;
const naira = (n) => `₦${n.toLocaleString("en-US")}`;
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
// script.js shows these amounts in the visitor's currency. Offers apply only where data-discount is set
const money = (id) => {
  if (!byId[id]) throw new Error(`pricing.json has no "${id}"`);
  return `<span class="money notranslate" translate="no" ${discounted(byId[id]) ? "data-discount " : ""}data-price="${id}" data-ngn="${byId[id].price}">${naira(byId[id].price)}</span>`;
};
const arrow = '<svg class="icon" aria-hidden="true"><use href="#i-arrow"/></svg>';
const tick = '<svg class="icon" role="img" aria-label="Included"><use href="#i-check"/></svg>';
const quoteLink = (p) => `contact.html?service=${encodeURIComponent(p.service)}&amp;about=${encodeURIComponent(`Package: ${p.name}`)}&amp;items=${p.id}`;
const list = (items) => items.map((t) => `<li>${esc(t)}</li>`).join("");
const tiers = packages.filter((p) => p.tier);
const row = (name, cells) => `            <tr><th scope="row">${name}</th>${cells.map((c, i) => `<td data-col="${i}">${c}</td>`).join("")}</tr>`;

const group = (name) => `            <tr class="compare__group"><th scope="rowgroup">${name}</th>${tiers.map((_, i) => `<td data-col="${i}"></td>`).join("")}</tr>`;

const priceBlocks = {
  compare: `
        <div class="tier-switch" role="group" aria-label="Package to show">
          ${tiers.map((p, i) => `<button type="button" data-tier="${i}" aria-pressed="${i === 1}">${p.tier}</button>`).join("\n          ")}
        </div>
        <table class="compare" id="compare" data-show="1">
          <caption class="sr-only">Basic, Standard and Premium website packages compared</caption>
          <thead>
            <tr><td></td>${tiers.map((p, i) => `<th scope="col" data-col="${i}"><span class="compare__tier">${p.tier}</span><span class="compare__name">${p.name}</span><span class="compare__price">${money(p.id)}</span><span class="compare__for">${esc(p.for)}</span></th>`).join("")}</tr>
          </thead>
          <tbody>
${pricing.compare.map((line) => typeof line === "string" ? group(line) : line).map((line) => typeof line === "string" ? line : (([name, ...cells]) => row(name, cells.map((c) => (c === true ? tick : c === false ? '<span class="compare__no">Not included</span>' : esc(c)))))(line)).join("\n")}
${row("Revisions", tiers.map((p) => p.revisions.replace(" revisions", "")))}
${row("Delivery", tiers.map((p) => p.delivery))}
          </tbody>
          <tfoot>
            <tr><td></td>${tiers.map((p, i) => `<td data-col="${i}"><a href="${quoteLink(p)}" class="btn ${i === 1 ? "btn--primary" : "btn--outline"} btn--block" aria-label="Request the ${p.name} package">Request this package</a></td>`).join("")}</tr>
          </tfoot>
        </table>`,
  larger: packages.filter((p) => !p.tier).map((p) => `
          <article class="offer" id="package-${p.id}">
            <h3>${p.name}</h3>
            <p>${esc(p.for)}</p>
            <p class="offer__price"><small>From</small> ${money(p.id)}</p>
            <ul class="ticks">${list(p.includes)}</ul>
            <dl class="offer__terms"><div><dt>Delivery</dt><dd>${p.delivery}</dd></div><div><dt>Revisions</dt><dd>${p.revisions.replace(" revisions", "")}</dd></div></dl>
            ${p.quoted ? "<p class=\"offer__note\">The final price depends on how complex the project is.</p>\n            " : ""}<a href="${quoteLink(p)}" class="btn btn--primary">Request a quote</a>
          </article>`).join(""),
  estimate: `
          <div class="estimate__choices">
            <div class="field">
              <label for="est-base">What do you need?</label>
              <select id="est-base">
                <optgroup label="Website packages">
${packages.map((p) => `                  <option value="${p.id}" data-discount data-ngn="${p.price}" data-service="${esc(p.service)}"${p.id === "business" ? " selected" : ""}>${esc(p.name)}</option>`).join("\n")}
                </optgroup>
                <optgroup label="Setup and redesign">
${services.filter((s) => s.start).map((s) => `                  <option value="${s.id}" data-discount data-ngn="${s.price}" data-service="${esc(s.service)}"${s.note ? ` data-note="${esc(s.note)}"` : ""}>${esc(s.name)}</option>`).join("\n")}
                </optgroup>
                <option value="" data-ngn="0">Only the services below</option>
              </select>
            </div>
            <fieldset class="extras">
              <legend>Optional add-ons</legend>
${services.filter((s) => !s.start).map((s) => `              <label class="extra"><input type="checkbox" value="${s.id}" data-ngn="${s.price}"${s.monthly ? " data-monthly" : ""}${s.includedIn ? ` data-included="${s.includedIn.join(" ")}"` : ""} /><span class="extra__name">${esc(s.name)}<small${s.note ? "" : " hidden"}>${esc(s.note || "")}</small></span><span class="extra__price">From ${money(s.id)}${s.monthly ? "/month" : ""}</span></label>`).join("\n")}
            </fieldset>
          </div>`,
  setup: `
          <ul class="rates">
${services.filter((s) => s.start).map((s) => `            <li><span>${esc(s.name)}${s.note ? `<small>${esc(s.note)}</small>` : ""}</span><span>From ${money(s.id)}</span></li>`).join("\n")}
          </ul>`,
  // Shopify setup next to the complete store, so that nobody mistakes one for the other
  shopify: `
          <article class="offer" id="shopify-setup">
            <h3>${byId.shopify.name}</h3>
            <p>For a store you will fill and run yourself, on an existing theme.</p>
            <p class="offer__price"><small>From</small> ${money("shopify")}</p>
            <ul class="ticks">${list(byId.shopify.covers)}</ul>
            <div class="offer__extra"><h4>Quoted separately</h4><ul>${list(byId.shopify.extra)}</ul></div>
            <a href="${quoteLink(byId.shopify)}" class="btn btn--outline">Ask for Shopify setup</a>
          </article>
          <article class="offer">
            <h3>${byId.ecommerce.name}</h3>
            <p>${esc(byId.ecommerce.for)}</p>
            <p class="offer__price"><small>From</small> ${money("ecommerce")}</p>
            <ul class="ticks">${list(byId.ecommerce.includes)}</ul>
            <a href="${quoteLink(byId.ecommerce)}" class="btn btn--primary">Ask for a complete store</a>
          </article>`,
  // The running offer. script.js fills it in and shows it only while an offer runs.
  promo: `
        <aside class="promo" data-offer hidden aria-label="Current offer">
          <p class="promo__badge"><b data-offer-percent class="notranslate" translate="no"></b> OFF</p>
          <div class="promo__text">
            <h2 data-offer-title></h2>
            <p data-offer-message></p>
            <p class="promo__terms"><span data-offer-ends></span> Their prices on this site already include the discount. Optional add-ons stay at their normal prices. For custom work it applies to the starting price, and your written quote sets the final amount.</p>
          </div>
          <a href="pricing.html#compare" class="btn btn--white">Explore discounted packages</a>
        </aside>`,
  excluded: `
          <ul class="excluded">
${pricing.excluded.map(([t, d]) => `            <li><b>${esc(t)}</b><span>${esc(d)}</span></li>`).join("\n")}
          </ul>`,
  home: `
        <ul class="rates rates--home">
${packages.map((p) => `          <li><a href="pricing.html${p.tier ? "#compare" : `#package-${p.id}`}"><span>${p.name}</span><span>${p.from ? "From " : ""}${money(p.id)}</span></a></li>`).join("\n")}
        </ul>`,
  offers: `
  <script type="application/ld+json">
  ${JSON.stringify({
    "@context": "https://schema.org", "@type": "Service", name: "Website design and development", serviceType: "Web development",
    provider: { "@type": "Organization", "@id": `${site}#organization`, name: "LazyBox", url: site },
    hasOfferCatalog: {
      "@type": "OfferCatalog", name: "LazyBox starting prices",
      itemListElement: [...packages, ...services].map((p) => ({
        "@type": "Offer", itemOffered: { "@type": "Service", name: p.name, ...(p.for || p.note ? { description: p.for || p.note } : {}) }, url: `${site}pricing.html`,
        priceSpecification: { "@type": p.monthly ? "UnitPriceSpecification" : "PriceSpecification", minPrice: p.price, priceCurrency: "NGN", ...(p.monthly ? { unitCode: "MON" } : {}) },
      })),
    },
  }, null, 2).replace(/\n/g, "\n  ")}
  </script>`,
};

// What the assistant knows about prices
const line = (p) => `- ${p.name}${p.tier ? ` (${p.tier})` : ""}: ${p.from ? "from " : ""}{${p.id}}. ${p.pages ? `${p.pages}. ` : ""}Includes: ${p.includes.join("; ")}. Revisions: ${p.revisions.replace(" revisions", "")}. Delivery: ${p.delivery}.${p.quoted ? " The final price always depends on complexity and needs a quotation." : ""}`;
const pricingForChat = `// Made by tools/sync-pages.mjs from tools/pricing.json. Don't edit this file.
// These are the normal prices. While an offer runs, offer.ts takes it off those marked "discount".
export const PRICES: { id: string; name: string; price: number; base?: true; from?: true; monthly?: true; discount?: true; includedIn?: string[] }[] = [
${[...packages.map((p) => ({ ...p, base: true, discount: true })), ...services.map((s) => ({ ...s, base: s.start, from: true, discount: s.start }))]
    .map(({ id, name, price, base, from, monthly, discount, includedIn }) => `  ${JSON.stringify({ id, name, price, base, from, monthly, discount, includedIn })},`).join("\n")}
];
// {landing} and so on stand for the price of that service
export const PRICE_TEXT = ${JSON.stringify([
    "Website packages:", ...packages.map(line), "",
    "Other services (all are starting prices):",
    ...services.map((s) => `- ${s.name}: from {${s.id}}${s.monthly ? " a month" : ""}.${s.note ? ` ${s.note}` : ""}${s.covers ? ` Covers: ${s.covers.join("; ")}. Not included and quoted separately: ${s.extra.join("; ")}.` : ""}${s.includedIn ? " Already part of the Landing Page, Business and Professional packages; for other sites it is extra." : ""}`), "",
    "Not included in any price:", ...pricing.excluded.map(([t, d]) => `- ${t}. ${d}`), "",
    `Conversion, only as a guide: ${naira(rates.usd)} is about $1 and ${naira(rates.gbp)} is about £1 (rates of ${rates.date}). Such amounts are estimates. The naira price is the one that counts, and the written quote confirms the final amount.`,
  ], null, 2)}.join("\\n");
`;

const changed = [];
function save(file, text) {
  if (fs.existsSync(path.join(root, file)) && read(file) === text) return;
  changed.push(file);
  if (!process.argv.includes("--check")) fs.writeFileSync(path.join(root, file), text);
}

for (const [page, [, extra]] of Object.entries(PAGES)) {
  let html = read(page);
  const up = "../".repeat(page.split("/").length - 1);
  const values = {
    root: up, site, url: publicUrl(page),
    title: html.match(/<title>(.*?)<\/title>/)[1],
    description: html.match(/<meta name="description" content="(.*?)"/)[1],
    scripts: ["script.js", "js/analytics.js", ...extra.filter((s) => !s.includes("-data")), "js/chat.js"]
      .flatMap((s) => (s === "script.js" ? [...extra.filter((x) => x.includes("-data")), s] : [s]))
      .map((s) => `  <script src="${up}${s}" defer></script>`).join("\n"),
  };
  for (const [name, source] of Object.entries(partial)) {
    let block = source.replace(/\{\{(\w+)\}\}/g, (_, key) => values[key]).trimEnd();
    if (name === "header") block = block.replace(`<a href="${up}${page}">`, `<a href="${up}${page}" aria-current="page">`);
    if (name === "head" && page === "index.html") block += structuredData;
    const place = new RegExp(`(<!-- shared:${name} -->\\n)[\\s\\S]*?(\\n?  <!-- /shared:${name} -->)`);
    if (!place.test(html)) {
      if (name === "cta") continue; // some pages leave the closing card out
      throw new Error(`${page}: the "shared:${name}" markers are missing`);
    }
    html = html.replace(place, (_, open) => `${open}${block}\n  <!-- /shared:${name} -->`);
  }
  html = html.replace(/(<!-- prices:(\w+) -->)[\s\S]*?(\n?[ \t]*<!-- \/prices:\2 -->)/g, (_, open, name, close) => {
    if (!priceBlocks[name]) throw new Error(`${page}: unknown price block "${name}"`);
    return `${open}${priceBlocks[name]}\n${close.replace(/^\n/, "")}`;
  });
  html = html.replace(/<span class="money[^>]*data-price="([\w-]+)"[^>]*>[^<]*<\/span>/g, (_, id) => money(id));
  save(page, html);
}
save("supabase/functions/_shared/pricing.ts", pricingForChat);
const { origin, hostname } = new URL(site);
save("supabase/functions/_shared/site.ts", `// Made by tools/sync-pages.mjs from siteUrl in config.js. Don't edit this file.
export const DEFAULT_SITE_URL = "${site}";
// The site itself, and its Google Translate copy
export const DEFAULT_ORIGINS = "${origin},https://${hostname.replaceAll("-", "--").replaceAll(".", "-")}.translate.goog";
`);

const today = new Date().toISOString().slice(0, 10);
const oldDates = Object.fromEntries([...read("sitemap.xml").matchAll(/<loc>.*?([^/]*\/?)<\/loc><lastmod>(.*?)</g)].map((m) => [m[1], m[2]]));
save("sitemap.xml", `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${Object.entries(PAGES).map(([page, [priority]]) => {
    const url = publicUrl(page), key = url.match(/[^/]*\/?$/)[0];
    const date = changed.includes(page) || !oldDates[key] ? today : oldDates[key];
    return `  <url><loc>${url}</loc><lastmod>${date}</lastmod><priority>${priority.toFixed(1)}</priority></url>`;
  }).join("\n")}
</urlset>
`);
save("robots.txt", `User-agent: *\nAllow: /\n\nSitemap: ${site}sitemap.xml\n`);

const check = process.argv.includes("--check");
console.log(changed.length ? `${check ? "Out of date" : "Updated"}: ${changed.join(", ")}` : "Everything is up to date.");
if (check && changed.length) process.exitCode = 1;
