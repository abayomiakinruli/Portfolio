// Saves a project enquiry, from the contact form or from the chat.
// The visitor sees "sent" only after the database has confirmed the row.
import { EMAIL, limit, PHONE, phone, PublicError, rpc, serve, sha256, text, UUID, webAddress } from "../_shared/http.ts";
import { currentPromotion, estimate } from "../_shared/offer.ts";
import { BUDGETS, PLATFORMS, SERVICES, TIMELINES } from "../_shared/enquiry-options.ts";

serve(16_000, async (body, req) => {
  // Hidden field that people never see. Bots that fill it in get no useful answer.
  if (text(body.website2)) throw new PublicError(400, "bad_request");

  const errors: Record<string, string> = {};
  const field = (name: string, max: number) => {
    const value = text(body[name]);
    if (value.length > max) errors[name] = "too_long";
    return value;
  };
  const oneLine = (name: string, max: number) => field(name, max).replace(/\s+/g, " ");

  const full_name = oneLine("full_name", 100);
  const email = oneLine("email", 150);
  if (full_name.length < 2) errors.full_name = "required";
  if (!EMAIL.test(email)) errors.email = "invalid";
  const whatsapp = phone(body.whatsapp);
  if (whatsapp && !PHONE.test(whatsapp)) errors.whatsapp = "invalid";
  if (body.consent !== true) errors.consent = "required";

  // ---------- From the chat ----------
  if (body.conversation_id !== undefined) {
    const id = text(body.conversation_id), token = text(body.token);
    if (!UUID.test(id) || !token) throw new PublicError(403, "conversation_not_found");
    if (Object.keys(errors).length) throw new PublicError(422, "invalid_fields", errors);
    await limit(req, "enquiry", [[5, 3600], [15, 86400]]);

    const tokenHash = await sha256(token);
    const chat = await rpc<{ brief: Record<string, string> } | null>("chat_context", { p_id: id, p_token_hash: tokenHash });
    if (!chat) throw new PublicError(403, "conversation_not_found");
    const b = chat.brief;
    const summary = (b.summary ?? "").slice(0, 4000);
    if (summary.length < 20) throw new PublicError(422, "brief_not_ready");
    const site = webAddress(b.existing_website ?? "");
    return {
      id: await rpc<string>("create_enquiry", {
        p: {
          full_name, email, whatsapp, website_url: site,
          company: (b.business ?? "").slice(0, 120),
          service: (b.service || "Not sure yet").slice(0, 80),
          platform: (b.platform ?? "").slice(0, 60),
          budget: (b.budget ?? "").slice(0, 80),
          timeline: (b.timeline ?? "").slice(0, 120),
          description: summary,
          estimate: estimate([], (await currentPromotion()).promotion),
        },
        p_conversation: id,
        p_token_hash: tokenHash,
      }),
    };
  }

  // ---------- From the contact form ----------
  const choice = (name: string, options: string[]) => {
    const value = text(body[name]);
    if (!options.includes(value)) errors[name] = "invalid";
    return value;
  };
  const description = field("description", 4000);
  if (description.length < 20) errors.description = "too_short";
  const rawSite = oneLine("website_url", 300);
  const website_url = webAddress(rawSite);
  if (rawSite && !website_url) errors.website_url = "invalid";
  const enquiry = {
    full_name, email, whatsapp, website_url, description,
    company: oneLine("company", 120),
    service: choice("service", SERVICES),
    platform: choice("platform", PLATFORMS),
    budget: choice("budget", BUDGETS),
    timeline: choice("timeline", TIMELINES),
  };
  if (Object.keys(errors).length) throw new PublicError(422, "invalid_fields", errors);

  await limit(req, "enquiry", [[5, 3600], [15, 86400]]);
  // The prices that apply now, for the quote. Only ids come from the browser, never amounts.
  const prices = estimate(body.items, (await currentPromotion()).promotion);
  return { id: await rpc<string>("create_enquiry", { p: { ...enquiry, estimate: prices } }) };
});
