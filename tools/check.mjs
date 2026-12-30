// Finds mistakes that are easy to make when editing the site. Changes nothing.
//
//   node tools/check.mjs
//
// Checks: links and files, secrets, the tips, and that facts written in two places
// (form choices, prices, allowed website address) still agree.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

const root = path.resolve(import.meta.dirname, "..");
const read = (f) => fs.readFileSync(path.join(root, f), "utf8");
const problems = [];
const expect = (ok, message) => { if (!ok) problems.push(message); };

const files = fs.readdirSync(root, { recursive: true }).map((f) => f.split(path.sep).join("/"))
  .filter((f) => !/(^|\/)(\.|node_modules)/.test(f) && fs.statSync(path.join(root, f)).isFile());
const context = { window: {}, document: { documentElement: {} } };
vm.runInNewContext(read("config.js") + read("js/tips-data.js") + read("js/projects-data.js"), context);
const { siteUrl, tips, tipCategories, projects, offer } = context.window.LAZYBOX;

// ---------- Links, files and #sections (capital letters matter on GitHub Pages) ----------
const pages = files.filter((f) => f.endsWith(".html") && !f.startsWith("tools/"));
const ids = Object.fromEntries(pages.map((p) => [p, new Set([...read(p).matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]))]));
function link(from, target) {
  if (!target || /^(https?:|mailto:|data:|tel:)/.test(target)) return;
  const [file, hash] = target.split("#");
  let to = file ? path.posix.join(path.posix.dirname(from), file.split("?")[0]) : from;
  if (from === "admin/index.html" && !file) return; // dashboard views, not sections
  if (to.endsWith("/") || to === ".") to = path.posix.join(to, "index.html");
  if (!files.includes(to)) problems.push(`${from}: "${target}" doesn't exist`);
  else if (hash && ids[to] && !ids[to].has(hash)) problems.push(`${from}: "${target}" has no section with that id`);
}
for (const page of pages) {
  for (const [, target] of read(page).replace(/<!--[\s\S]*?-->/g, "").matchAll(/\s(?:href|src)="([^"]*)"/g)) link(page, target.replaceAll("&amp;", "&"));
}
for (const css of files.filter((f) => f.endsWith(".css"))) {
  for (const [, target] of read(css).matchAll(/url\(["']?([^"')]+)/g)) if (!target.startsWith("#")) link(css, target);
}
for (const t of tips) if (t.link) link("index.html", t.link.href);
for (const p of projects) if (p.image) link("index.html", p.image);

// ---------- Secrets ----------
const SECRET = /sb_secret_[\w-]{8,}|sk-ant-[\w-]{8,}|sk-[A-Za-z0-9]{24,}|service_role["'\s:=]+eyJ|eyJ[\w-]{20,}\.eyJ[\w-]{20,}\.|-----BEGIN [A-Z ]*PRIVATE KEY/;
for (const f of files.filter((f) => /\.(html|css|js|mjs|ts|json|sql|toml|md|svg|txt|xml|example)$/.test(f))) {
  expect(!SECRET.test(read(f)), `${f}: contains something that looks like a secret key`);
}
try {
  const tracked = execFileSync("git", ["ls-files"], { cwd: root, encoding: "utf8" }).split("\n");
  expect(!tracked.some((f) => /(^|\/)\.env($|\.(?!example))/.test(f)), "A .env file is tracked by Git");
} catch { /* not a Git copy */ }

// ---------- Tips ----------
for (const key of ["id", "title", "text"]) expect(new Set(tips.map((t) => t[key])).size === tips.length, `Two tips have the same ${key}`);
expect(tips.every((t) => tipCategories[t.category]), "A tip has an unknown category");
for (const key of Object.keys(tipCategories)) expect(read("Assets/tips.svg").includes(`id="${key}"`), `Assets/tips.svg has no drawing for "${key}"`);

// ---------- Facts written in two places ----------
const options = read("supabase/functions/_shared/enquiry-options.ts");
const form = read("contact.html").replaceAll("&amp;", "&");
for (const [list, field] of [["SERVICES", "service"], ["PLATFORMS", "platform"], ["BUDGETS", "budget"], ["TIMELINES", "timeline"]]) {
  const server = [...options.match(new RegExp(`${list} = \\[([\\s\\S]*?)\\];`))[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  const select = form.match(new RegExp(`<select[^>]*name="${field}"[\\s\\S]*?</select>`))[0];
  const page = [...select.matchAll(/<option[^>]*>([^<]+)</g)].map((m) => m[1]);
  expect(server.join("|") === page.join("|"), `The "${field}" choices in contact.html and enquiry-options.ts differ`);
}
// Every price in a public page must come from tools/pricing.json, without any discount
const priceList = JSON.parse(read("tools/pricing.json"));
const amounts = new Set([...priceList.packages, ...priceList.services].map((p) => p.price));
for (const page of pages.filter((p) => !p.startsWith("admin/"))) {
  const text = read(page).replace(/<select[^>]*name="budget"[\s\S]*?<\/select>/g, "");
  for (const [, price] of text.matchAll(/₦([\d,]*\d)/g)) expect(amounts.has(Number(price.replaceAll(",", ""))), `${page}: ₦${price} isn't in tools/pricing.json`);
  for (const [, id, ngn, shown] of text.matchAll(/data-price="([^"]+)" data-ngn="(\d+)">₦([\d,]+)</g)) {
    const real = [...priceList.packages, ...priceList.services].find((p) => p.id === id)?.price;
    expect(real === Number(ngn) && real === Number(shown.replaceAll(",", "")), `${page}: the price of "${id}" is out of date`);
  }
  for (const [price] of text.matchAll(/[$£]\d[\d,]*/g)) expect(false, `${page}: ${price} is written by hand; prices are set in naira in tools/pricing.json`);
}
expect(!/[₦$£]\d/.test(read("supabase/functions/_shared/knowledge.ts")), "knowledge.ts contains a price; prices belong in tools/pricing.json");
const origin = new URL(siteUrl).origin;
const site = read("supabase/functions/_shared/site.ts");
expect(site.includes(`"${origin},`) && site.includes(`"${siteUrl}"`), "site.ts doesn't match siteUrl in config.js: run node tools/sync-pages.mjs");
// The Professional Website has everything in the Business Website, so it must not list it twice
const [business, professional] = ["business", "professional"].map((id) => priceList.packages.find((p) => p.id === id));
expect(professional.plus === "business" && !professional.includes.some((t) => business.includes.includes(t)), "The Professional Website repeats features of the Business Website");
if (offer) expect(Number.isInteger(offer.percent) && offer.percent >= 1 && offer.percent <= 90 && offer.title && offer.message && !Number.isNaN(Date.parse(offer.starts)) && (!offer.ends || Date.parse(offer.ends) > Date.parse(offer.starts)), "offer in config.js isn't complete");

console.log(problems.length ? `${problems.join("\n")}\n\n${problems.length} problem(s) found.` : `No problems found (${pages.length} pages, ${tips.length} tips).`);
if (problems.length) process.exitCode = 1;
