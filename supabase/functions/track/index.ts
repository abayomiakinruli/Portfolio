// Records anonymous visitor activity for the dashboard.
// Never stores the IP address, the full browser description or a full referring address.
import { limit, PublicError, rpc, serve, text, visitorHash } from "../_shared/http.ts";

const EVENTS = new Set([
  "page_view", "service_viewed", "project_opened", "pricing_viewed", "contact_opened", "platforms_viewed",
  "enquiry_started", "enquiry_submitted", "chat_opened", "chat_started", "chat_completed", "booking_opened", "meeting_booked",
]);
const BOT = /bot|crawl|spider|slurp|preview|headless|lighthouse|monitor|curl|wget|python|scrapy/i;

serve(2_000, async (body, req) => {
  const agent = req.headers.get("user-agent") ?? "";
  if (!agent || BOT.test(agent)) return { ok: true }; // not a person: don't count it

  const event = text(body.event);
  const path = text(body.path);
  if (!EVENTS.has(event) || !/^\/[\w\-./]{0,119}$/.test(path)) throw new PublicError(400, "bad_request");
  await limit(req, "track", [[120, 600]]);

  let referrer = "";
  try {
    referrer = new URL(text(body.referrer)).hostname.replace(/^www\./, "").slice(0, 120);
  } catch { /* no referrer */ }
  if (referrer && referrer === new URL(req.headers.get("origin")!).hostname) referrer = "";

  const device = /ipad|tablet|kindle|silk|android(?!.*mobile)/i.test(agent) ? "tablet" : /mobi|iphone|ipod/i.test(agent) ? "phone" : "desktop";
  await rpc("record_event", {
    p_event: event, p_path: path, p_label: text(body.label).slice(0, 80), p_referrer: referrer,
    p_device: device, p_visitor: await visitorHash(req),
  });
  return { ok: true };
});
