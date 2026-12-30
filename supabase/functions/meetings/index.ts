// Meeting bookings for visitors: free times, booking, and changing a booking with its
// private link. Availability is always decided here and in the database, never in the browser.
import { EMAIL, limit, limitWholeSite, meetingToken, PHONE, phone, PublicError, rpc, sameText, serve, text, UUID } from "../_shared/http.ts";
import { calendarAt, calendarBusy, emailOn, followUp, type Meeting, overlaps, tell } from "../_shared/meetings.ts";

type Options = { accepting: boolean; time_zone: string; types: { id: string; name: string; minutes: number; needs_approval: boolean }[] };

serve(8_000, async (body, req) => {
  const action = text(body.action);
  if (action === "times") return await times(body, req);
  if (action === "book") return await book(body, req);
  if (action === "view") return { meeting: visible(await own(body, req)) };
  if (action === "cancel" || action === "reschedule") return await change(action, body, req);
  throw new PublicError(400, "bad_request");
});

// What the holder of the private link may see
const visible = (m: Meeting) => ({
  id: m.id, type_id: m.type_id, type_name: m.type_name, status: m.status, starts_at: m.starts_at, ends_at: m.ends_at,
  meeting_link: m.status === "confirmed" ? m.meeting_link : null, fee: m.status === "confirmed" ? m.fee : null,
});

// The meeting that a private link belongs to. "repeats" recognises the change that ended this
// very link, sent again because its answer got lost.
async function own(body: Record<string, unknown>, req: Request, repeats?: (m: Meeting) => boolean): Promise<Meeting & { repeated?: boolean }> {
  await limit(req, "meeting-link", [[60, 600]]);
  const id = text(body.id).toLowerCase(), token = text(body.token);
  const m = UUID.test(id) && token ? await rpc<Meeting | null>("get_meeting", { p_id: id }) : null;
  // The link stops working 30 days after the meeting
  if (!m || Date.parse(m.ends_at) < Date.now() - 30 * 86_400_000) throw new PublicError(404, "meeting_not_found");
  if (sameText(token, await meetingToken(m))) return m;
  for (let v = m.link_version - 1; v >= 1 && v >= m.link_version - 20; v--) {
    if (!sameText(token, await meetingToken({ id: m.id, link_version: v }))) continue;
    if (v === m.link_version - 1 && repeats?.(m)) return { ...m, repeated: true };
    throw new PublicError(410, "link_ended"); // it was a real link once, so say what happened
  }
  throw new PublicError(404, "meeting_not_found");
}

async function times(body: Record<string, unknown>, req: Request) {
  const moving = body.id === undefined ? undefined : await own(body, req);
  await limit(req, "times", [[60, 600]]);
  const options = await rpc<Options>("meeting_options", {});
  const type = options.types?.find((t) => t.id === (moving?.type_id ?? text(body.type)));
  if (!type) return { ...options, types: options.types ?? [], slots: [] };
  let slots = await rpc<string[]>("open_slots", { p_type: type.id, p_ignore: moving?.id ?? null });
  if (slots.length) {
    const length = type.minutes * 60_000;
    const busy = await calendarBusy(Date.parse(slots[0]), Date.parse(slots.at(-1)!) + length, moving);
    if (busy) slots = slots.filter((s) => !overlaps(busy, Date.parse(s), Date.parse(s) + length));
    else type.needs_approval = true; // a person has to check, so say so before booking
  }
  return { ...options, email_on: emailOn, slots: slots.map((s) => new Date(s).toISOString()) };
}

function moment(value: unknown): number {
  const at = /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d+)?)?Z$/.test(text(value)) ? Date.parse(text(value)) : NaN;
  if (Number.isNaN(at)) throw new PublicError(422, "invalid_fields", { starts_at: "invalid" });
  return at;
}

async function checkSlot(start: number, minutes: number, moving?: Meeting): Promise<boolean> {
  const state = await calendarAt(start, start + minutes * 60_000, moving);
  if (state === "busy") throw new PublicError(409, "slot_taken");
  return state === "free";
}

async function book(body: Record<string, unknown>, req: Request) {
  if (text(body.website2)) throw new PublicError(400, "bad_request"); // hidden field that only bots fill in
  const errors: Record<string, string> = {};
  const full_name = text(body.full_name).replace(/\s+/g, " "), email = text(body.email), topic = text(body.topic);
  const whatsapp = phone(body.whatsapp);
  let time_zone = text(body.time_zone);
  if (full_name.length < 2) errors.full_name = "required";
  if (full_name.length > 100) errors.full_name = "too_long";
  if (!EMAIL.test(email) || email.length > 150) errors.email = "invalid";
  if (whatsapp && !PHONE.test(whatsapp)) errors.whatsapp = "invalid";
  if (topic.length < 10) errors.topic = "too_short";
  if (topic.length > 1500) errors.topic = "too_long";
  if (body.consent !== true) errors.consent = "required";
  try { time_zone = new Intl.DateTimeFormat("en", { timeZone: time_zone || "invalid" }).resolvedOptions().timeZone; } catch { errors.time_zone = "invalid"; }
  const request_id = text(body.request_id).toLowerCase(); // random, made by the browser for this attempt
  if (!UUID.test(request_id)) errors.request_id = "invalid";
  const language = /^[a-z]{2,3}(-[A-Za-z]{2,4})?$/.test(text(body.language)) ? text(body.language) : "en";
  if (Object.keys(errors).length) throw new PublicError(422, "invalid_fields", errors);
  const start = moment(body.starts_at);

  await limit(req, "book", [[5, 3600], [10, 86400]]);
  const options = await rpc<Options>("meeting_options", {});
  const type = options.types?.find((t) => t.id === text(body.type));
  if (!options.accepting || !type) throw new PublicError(409, "slot_taken");

  // The same request again after a lost answer: show the booking it made, don't book twice
  const again = await rpc<Meeting & { error?: string } | null>("repeated_booking", { p_request: request_id, p_email: email });
  if (again?.error) throw new PublicError(409, again.error);
  if (again) return { meeting: visible({ ...again, type_name: type.name }), token: await meetingToken(again), emailed: await tell(again.id), email_on: emailOn };

  const checked = await checkSlot(start, type.minutes);
  await limitWholeSite("book", 60, "too_many_requests"); // only counts requests for a free time
  const saved = await rpc<Meeting & { error?: string }>("book_meeting", {
    p: { type_id: type.id, starts_at: new Date(start).toISOString(), full_name, email, whatsapp, topic, time_zone, language, request_id }, p_checked: checked,
  });
  if (saved.error) throw new PublicError(409, saved.error);
  const { meeting, emailed } = await followUp({ ...saved, type_name: type.name });
  return { meeting: visible(meeting), token: await meetingToken(meeting), emailed, email_on: emailOn };
}

async function change(action: "cancel" | "reschedule", body: Record<string, unknown>, req: Request) {
  const change_id = text(body.request_id).toLowerCase(); // random, made by the browser for this change
  if (!UUID.test(change_id)) throw new PublicError(422, "invalid_fields", { request_id: "invalid" });
  const m = await own(body, req, (saved) => saved.change_id === change_id);
  // Moving ends the old link and gives a new one. After cancelling, no link works.
  const answer = async (meeting: Meeting, emailed: boolean) => ({
    meeting: visible(meeting), emailed, email_on: emailOn, ...(action === "reschedule" ? { token: await meetingToken(meeting) } : {}),
  });
  if (m.repeated) return await answer(m, await tell(m.id));
  await limit(req, "change-meeting", [[10, 3600]]);
  let start: number | null = null, checked = true;
  if (action === "reschedule") {
    start = moment(body.starts_at);
    const options = await rpc<Options>("meeting_options", {});
    const type = options.types?.find((t) => t.id === m.type_id);
    if (!type) throw new PublicError(409, "not_possible");
    checked = await checkSlot(start, type.minutes, m);
  }
  const saved = await rpc<Meeting & { error?: string }>("change_meeting", {
    p_id: m.id, p_action: action, p_by: "visitor", p_start: start === null ? null : new Date(start).toISOString(), p_checked: checked, p_change: change_id,
  });
  if (saved.error) throw new PublicError(409, saved.error);
  const { meeting, emailed } = await followUp(saved);
  return await answer(meeting, emailed);
}
