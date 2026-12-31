// =========================================================
// LazyBox settings. The one place for the site address, the
// official contact details and the Supabase connection.
//
// EVERYTHING HERE IS PUBLIC. Never put a secret key, password
// or AI key in this file.
// =========================================================
window.LAZYBOX = {
  // Where the site is published, ending in "/". After changing it, run
  //   node tools/sync-pages.mjs
  // which updates the address in every page, robots.txt, sitemap.xml and the server functions.
  siteUrl: "https://abayomiakinruli.github.io/Portfolio/",

  // Supabase > Project Settings > API. While these are empty the website works,
  // but the enquiry form, the assistant, visitor statistics and the dashboard are off.
  supabaseUrl: "https://parvparmnnzkmugrjswq.supabase.co",
  supabaseKey: "sb_publishable_VuVXPcU2OU8vM5Hx_ahYzQ_5hqBbkRO", // the PUBLISHABLE key, made to be public. Never the secret key.

  // Set to true once ANTHROPIC_API_KEY is saved in Supabase. Until then the chat window says
  // that the assistant isn't connected, and points to the form and the booking page.
  assistant: false,

  // Naira per dollar and per pound, for the currency switch. Prices themselves are in
  // tools/pricing.json. Don't type rates by hand: run  node tools/update-rates.mjs
  rates: { date: "2026-12-30", usd: 1393.19, gbp: 1777.72 },

  // The launch offer, used ONLY while supabaseUrl above is empty. As soon as Supabase is
  // connected, offers come from its database and are managed in the dashboard (Promotions).
  offer: {
    title: "LAZYBOX LAUNCH OFFER",
    message: "Enjoy 10% OFF websites, online stores, custom builds, setup and redesign.",
    percent: 10,
    starts: "2026-12-30T00:00:00+01:00",
    ends: "", // empty: no end date
  },

  // PLACEHOLDERS: fill in the official LazyBox details when they exist.
  // An empty one shows as "to be announced" on the contact page.
  contact: {
    email: "", // e.g. "hello@your-domain"
    whatsapp: "", // digits only, with country code
  },
};
