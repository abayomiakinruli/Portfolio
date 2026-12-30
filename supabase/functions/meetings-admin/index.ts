// Meeting changes made in the dashboard. Reading, hours and notes go straight to the
// database under its own rules; this function is for changes that also touch the calendar
// or send an email. The caller must be signed in and on the administrator list.
import { limit, PublicError, rpc, serve, text, UUID } from "../_shared/http.ts";
import { calendarAt, emailOn, followUp, googleBusy, googleOn, type Meeting, privateLink, problemText, sendTestEmail, syncCalendar, teamEmailOn, tell } from "../_shared/meetings.ts";

// Asks the database, as the caller, whether the caller is an administrator. An expired or
// forged sign-in is refused by the database itself.
async function requireAdmin(req: Request): Promise<string> {
  const authorization = req.headers.get("authorization") ?? "", apikey = req.headers.get("apikey") ?? "";
  if (!/^Bearer [\w-]+\.[\w-]+\.[\w-]+$/.test(authorization) || !apikey) throw new PublicError(401, "sign_in_needed");
  const res = await fetch(`${Deno.env.get("SUPABASE_URL")}/rest/v1/rpc/is_admin`, {
    method: "POST", headers: { apikey, authorization, "Content-Type": "application/json" }, body: "{}", signal: AbortSignal.timeout(10_000),
  });
  if (res.status === 401) throw new PublicError(401, "sign_in_needed");
  if (!res.ok || (await res.json()) !== true) throw new PublicError(403, "not_allowed");
  const claims = authorization.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"); // already verified above
  return String(JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(claims), (c) => c.charCodeAt(0)))).email ?? "");
}

// Whether the calendar is busy because of another LazyBox meeting. That can't be overridden, so
// the dashboard shouldn't offer to. Read with the administrator's own rights.
async function booked(req: Request, id: string, start: number, end: number): Promise<boolean> {
  const iso = (at: number) => new Date(at).toISOString();
  const res = await fetch(`${Deno.env.get("SUPABASE_URL")}/rest/v1/meetings?select=id&limit=1&status=in.(pending,confirmed)&id=neq.${id}&starts_at=lt.${iso(end)}&ends_at=gt.${iso(start)}`, {
    headers: { apikey: req.headers.get("apikey")!, authorization: req.headers.get("authorization")! }, signal: AbortSignal.timeout(10_000),
  });
  return res.ok && (await res.json()).length > 0;
}

serve(8_000, async (body, req) => {
  const adminEmail = await requireAdmin(req);
  const action = text(body.action);

  if (action === "status") return { google: googleOn, email: emailOn, team_email: teamEmailOn, reminders: Boolean(Deno.env.get("CRON_SECRET")) };
  if (action === "test") {
    await limit(req, "test", [[10, 3600]]);
    const result = async (on: boolean, work: () => Promise<unknown>) => {
      if (!on) return "off";
      try { await work(); return "ok"; } catch (e) { return problemText(e); }
    };
    return {
      google: await result(googleOn, () => googleBusy(new Date(), new Date(Date.now() + 86_400_000))),
      email: await result(emailOn && Boolean(adminEmail), () => sendTestEmail(adminEmail)),
    };
  }

  const id = text(body.id);
  if (!UUID.test(id)) throw new PublicError(404, "meeting_not_found");

  if (["confirm", "reject", "cancel", "complete", "reschedule"].includes(action)) {
    const message = text(body.message), fee = text(body.fee);
    if (message.length > 1000 || fee.length > 200) throw new PublicError(422, "too_long");
    const start = action === "reschedule" ? Date.parse(text(body.starts_at)) : NaN;
    if (action === "reschedule" && Number.isNaN(start)) throw new PublicError(422, "invalid_time");
    // Never put a meeting on top of something in the calendar without asking first
    const force = body.force === true, minutes = Number(body.minutes) || null;
    if (googleOn && !force && (action === "reschedule" || action === "confirm")) {
      const now = await rpc<Meeting | null>("get_meeting", { p_id: id });
      if (!now) throw new PublicError(404, "meeting_not_found");
      const from = action === "reschedule" ? start : Date.parse(now.starts_at);
      const length = action === "reschedule" && minutes ? minutes * 60_000 : Date.parse(now.ends_at) - Date.parse(now.starts_at);
      const state = await calendarAt(from, from + length, now);
      if (state === "busy" && await booked(req, id, from, from + length)) throw new PublicError(409, "slot_taken");
      if (state !== "free") throw new PublicError(409, state === "busy" ? "calendar_busy" : "calendar_unknown");
    }
    const saved = await rpc<Meeting & { error?: string }>("change_meeting", {
      p_id: id, p_action: action, p_by: "admin", p_message: message, p_fee: fee,
      p_start: Number.isNaN(start) ? null : new Date(start).toISOString(), p_minutes: minutes, p_force: force,
    });
    if (saved.error) throw new PublicError(409, saved.error);
    const { emailed } = await followUp(saved);
    return { ok: true, emailed };
  }

  const m = await rpc<Meeting | null>("get_meeting", { p_id: id });
  if (!m) throw new PublicError(404, "meeting_not_found");
  // For writing to the customer by hand while automatic emails are off
  if (action === "customer_link") return { url: m.status === "pending" || m.status === "confirmed" ? await privateLink(m) : null };
  if (action === "link") { // a joining link added by hand
    const link = text(body.link);
    if (!/^https:\/\/[^\s"<>]{4,490}$/i.test(link)) throw new PublicError(422, "invalid_link");
    await rpc("set_meeting_link", { p_id: id, p_link: link });
  } else if (action === "sync") {
    if (!googleOn) throw new PublicError(409, "calendar_off");
    const after = await syncCalendar(m);
    if (after.calendar_status === "failed" || after.calendar_status === "waiting") throw new PublicError(502, "calendar_failed");
    if (after.meeting_link === m.meeting_link) return { ok: true, emailed: null }; // nothing new for the visitor
  } else if (action !== "send") throw new PublicError(400, "bad_request");
  // Tell the visitor the current details
  const queued = await rpc<boolean>("resend_meeting_details", { p_id: id });
  return { ok: true, emailed: queued && await tell(id) };
});
