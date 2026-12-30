// Runs every five minutes (the README shows how to schedule it): sends reminders, and tries
// again when an email or a calendar entry failed, and removes old calendar entries. Only the database knows the secret.
import { rpc, sameText } from "../_shared/http.ts";
import { forgetCalendar, googleOn, type Meeting, problemText, sendEmails, syncCalendar } from "../_shared/meetings.ts";

const secret = Deno.env.get("CRON_SECRET") ?? "";
const reply = (status: number, data: unknown) => new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (secret.length < 20) return reply(503, { error: "not_configured" });
  if (req.method !== "POST" || !sameText(req.headers.get("x-cron-secret") ?? "", secret)) return reply(403, { error: "not_allowed" });
  try {
    const work = await rpc<{ sync: string[]; forget: string[] }>("meeting_jobs", {});
    if (googleOn) {
      for (const id of work.sync) {
        const m = await rpc<Meeting>("get_meeting", { p_id: id });
        const after = await syncCalendar(m);
        if (after.meeting_link && !m.meeting_link) await rpc("resend_meeting_details", { p_id: id }); // now there is a link to send
      }
      for (const id of work.forget) await forgetCalendar(await rpc<Meeting>("get_meeting", { p_id: id }));
    }
    await sendEmails();
    await rpc("meeting_jobs_done", {});
    return reply(200, { ok: true });
  } catch (e) {
    console.error(problemText(e));
    return reply(500, { error: "server_error" });
  }
});
