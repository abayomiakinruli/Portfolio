// The running promotion and what things cost with it. The percentage always comes from the
// database, never from the browser, and is taken off the naira price once.
import { rpc } from "./http.ts";
import { PRICE_TEXT, PRICES } from "./pricing.ts";

export type Promotion = { title: string; message: string; percent: number; starts_at: string; ends_at: string | null };
export const currentPromotion = () => rpc<{ promotion: Promotion | null; next_change_ms: number | null }>("current_promotion", {});

// The website uses the same rounding (LB.offerPrice in script.js)
export const discounted = (naira: number, percent: number) => Math.round((naira * (100 - percent)) / 100);
const show = (naira: number) => `₦${naira.toLocaleString("en-US")}`;

// The price list for the assistant, with the offer already taken off where it applies
export const priceText = (percent: number) => PRICE_TEXT.replace(/\{(\w+)\}/g, (_, id) => {
  const { price, discount } = PRICES.find((p) => p.id === id)!;
  return percent && discount ? `${show(discounted(price, percent))} (normally ${show(price)})` : show(price);
});

// Prices for what someone chose on the pricing page. The browser sends only the ids.
export function estimate(chosen: unknown, promotion: Promotion | null) {
  const ids = new Set(Array.isArray(chosen) ? chosen.slice(0, 20) : []);
  const base = PRICES.find((p) => p.base && ids.has(p.id));
  const items = PRICES.filter((p) => p === base || (!p.base && ids.has(p.id) && !(base && p.includedIn?.includes(base.id))))
    .map((p) => ({ name: p.name, normal: p.price, price: discounted(p.price, p.discount ? promotion?.percent ?? 0 : 0), monthly: p.monthly === true, from: p.from === true }));
  if (!items.length && !promotion) return null;
  return { offer: promotion && { title: promotion.title, percent: promotion.percent }, items };
}
