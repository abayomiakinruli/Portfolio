// Fetches the current exchange rates and writes them into config.js.
//
//   node tools/update-rates.mjs
//
// Then publish the site. Prices are set in naira (tools/pricing.json); dollars and pounds
// are only a conversion.
import fs from "node:fs";
import path from "node:path";

const file = path.resolve(import.meta.dirname, "..", "config.js");
const response = await fetch("https://open.er-api.com/v6/latest/USD", { signal: AbortSignal.timeout(20000) });
const data = await response.json();
const { NGN, GBP } = data.rates ?? {};
// A wrong rate on the site is worse than an old one: refuse anything odd
if (data.result !== "success" || !(NGN > 100 && NGN < 100000) || !(GBP > 0.3 && GBP < 2)) throw new Error("The rate service gave an unexpected answer. Nothing was changed.");

const rates = { date: new Date(data.time_last_update_unix * 1000).toISOString().slice(0, 10), usd: Number(NGN.toFixed(2)), gbp: Number((NGN / GBP).toFixed(2)) };
const before = fs.readFileSync(file, "utf8");
const after = before.replace(/rates: \{[^}]*\}/, `rates: { date: "${rates.date}", usd: ${rates.usd}, gbp: ${rates.gbp} }`);
if (!/rates: \{/.test(before)) throw new Error("config.js has no rates line");
fs.writeFileSync(file, after);
console.log(`₦${rates.usd} = $1, ₦${rates.gbp} = £1 (${rates.date}). Now run: node tools/sync-pages.mjs`);
