// Google Calendar, Google Meet and email for meetings. Both services are optional: when
// their settings are missing, bookings still work and the dashboard says what is off.
// Emails also need EMAIL_SENDING=on, so that nothing is sent before LazyBox has its own
// verified address, even if some of the other settings are already there.
import { meetingToken, rpc, SITE_URL } from "./http.ts";
import { textsFor } from "./meeting-texts.ts";

export type Meeting = {
  id: string; type_id: string; type_name: string; status: "pending" | "confirmed" | "completed" | "cancelled" | "rejected";
  starts_at: string; ends_at: string; full_name: string; email: string; whatsapp: string | null; topic: string;
  time_zone: string; language: string; fee: string | null; meeting_link: string | null; calendar_checked: boolean;
  calendar_status: "none" | "waiting" | "synced" | "failed"; calendar_version: number; link_version: number; change_id: string | null;
};
export type Busy = { start: number; end: number };

const env = (name: string) => Deno.env.get(name)?.trim() || "";
const google = { id: env("GOOGLE_CLIENT_ID"), secret: env("GOOGLE_CLIENT_SECRET"), refresh: env("GOOGLE_REFRESH_TOKEN"), calendar: env("GOOGLE_CALENDAR_ID") || "primary" };
const mail = { key: env("RESEND_API_KEY"), from: env("EMAIL_FROM"), replyTo: env("EMAIL_REPLY_TO"), team: env("TEAM_EMAIL") };
export const googleOn = Boolean(google.id && google.secret && google.refresh);
export const emailOn = env("EMAIL_SENDING").toLowerCase() === "on" && Boolean(mail.key && mail.from);
export const teamEmailOn = emailOn && Boolean(mail.team);

const why = (e: unknown) => (e instanceof Error ? e.message : "unknown error").slice(0, 160);

// ---------- Google Calendar ----------
let access = { token: "", until: 0 };
async function googleToken(): Promise<string> {
  if (access.until > Date.now() + 60_000) return access.token;
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: google.id, client_secret: google.secret, refresh_token: google.refresh, grant_type: "refresh_token" }),
    signal: AbortSignal.timeout(10_000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) throw new Error(`Google sign-in refused (${data.error ?? res.status})`);
  access = { token: data.access_token, until: Date.now() + Number(data.expires_in ?? 3600) * 1000 };
  return access.token;
}
async function calendar(method: string, path: string, body?: unknown): Promise<{ status: number; data: Record<string, unknown> }> {
  const res = await fetch(`https://www.googleapis.com/calendar/v3/${path}`, {
    method,
    headers: { Authorization: `Bearer ${await googleToken()}`, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(10_000),
  });
  const text = await res.text();
  if (res.status === 401) access.until = 0; // get a new one next time
  let data = {};
  try { data = JSON.parse(text); } catch { /* empty answer */ }
  return { status: res.status, data };
}

// Times when the calendar is busy. Throws when Google can't answer: "no answer" is not "free".
export async function googleBusy(from: Date, to: Date): Promise<Busy[]> {
  const { status, data } = await calendar("POST", "freeBusy", { timeMin: from.toISOString(), timeMax: to.toISOString(), items: [{ id: google.calendar }] });
  const found = Object.values((data.calendars ?? {}) as Record<string, { busy?: { start: string; end: string }[]; errors?: { reason: string }[] }>)[0];
  if (status !== 200 || !found?.busy || found.errors?.length) throw new Error(`Google Calendar can't be read (${found?.errors?.[0]?.reason ?? status})`);
  return found.busy.map((b) => ({ start: Date.parse(b.start), end: Date.parse(b.end) }));
}
export const overlaps = (busy: Busy[], start: number, end: number) => busy.some((b) => b.start < end && b.end > start);

// Is this time free in Google Calendar? "unknown" means that Google could not be asked. A meeting
// that is already in the calendar doesn't stand in its own way when it is moved.
export async function calendarBusy(from: number, to: number, moving?: Meeting): Promise<Busy[] | null> {
  if (!googleOn) return [];
  try {
    const busy = await googleBusy(new Date(from), new Date(to));
    return moving && moving.calendar_status !== "none"
      ? busy.filter((b) => b.start !== Date.parse(moving.starts_at) || b.end !== Date.parse(moving.ends_at)) : busy;
  } catch (e) {
    console.error(`Google Calendar: ${why(e)}`);
    return null;
  }
}
export async function calendarAt(start: number, end: number, moving?: Meeting): Promise<"free" | "busy" | "unknown"> {
  const busy = await calendarBusy(start, end, moving);
  return !busy ? "unknown" : overlaps(busy, start, end) ? "busy" : "free";
}

// The visitor is not added as a guest: anyone can type any address into the form, and Google
// would show the event, with the visitor's text, in that person's calendar.
function eventFor(m: Meeting) {
  return {
    summary: `${m.type_name}: ${m.full_name}`,
    description: `${m.topic}\n\nEmail: ${m.email}${m.whatsapp ? `\nWhatsApp: ${m.whatsapp}` : ""}\nBooked on the LazyBox website.`,
    start: { dateTime: m.starts_at },
    end: { dateTime: m.ends_at },
    status: m.status === "pending" ? "tentative" : "confirmed",
  };
}
const eventsPath = `calendars/${encodeURIComponent(google.calendar)}/events`;
const eventIdOf = (m: Meeting) => m.id.replaceAll("-", "");

async function deleteEvent(m: Meeting): Promise<void> {
  const { status } = await calendar("DELETE", `${eventsPath}/${eventIdOf(m)}?sendUpdates=none`);
  if (![200, 204, 404, 410].includes(status)) throw new Error(`event not deleted (${status})`);
}
async function saveEvent(m: Meeting): Promise<string | null> {
  const query = "conferenceDataVersion=1&sendUpdates=none"; // our own emails tell the visitor
  const id = eventIdOf(m);
  const event = { ...eventFor(m), conferenceData: { createRequest: { requestId: id, conferenceSolutionKey: { type: "hangoutsMeet" } } } };
  let answer = await calendar("POST", `${eventsPath}?${query}`, { id, ...event });
  if (answer.status === 409) answer = await calendar("PATCH", `${eventsPath}/${id}?${query}`, event); // it exists: update it
  if (answer.status !== 200) throw new Error(`event not saved (${answer.status})`);
  if (answer.data.hangoutLink) return String(answer.data.hangoutLink);
  await new Promise((r) => setTimeout(r, 1500)); // Google sometimes needs a moment to create the room
  return ((await calendar("GET", `${eventsPath}/${id}`)).data.hangoutLink as string) ?? null;
}

// Makes the calendar match the meeting, and saves the Google Meet link. Safe to repeat, and
// never throws: until it works, the meeting stays marked and the job tries again.
export async function syncCalendar(m: Meeting): Promise<Meeting> {
  if (!googleOn) return m;
  try {
    for (let round = 0; round < 3 && (m.calendar_status === "waiting" || m.calendar_status === "failed"); round++) {
      const over = m.status === "cancelled" || m.status === "rejected";
      let status: Meeting["calendar_status"] = over ? "none" : "synced", link: string | null = null;
      try {
        if (over) await deleteEvent(m);
        else link = await saveEvent(m);
        if (!over && !link && !m.meeting_link) status = "failed"; // no room yet: ask again later
      } catch (e) {
        console.error(`Google Calendar: ${why(e)}`);
        status = "failed";
      }
      const current = await rpc<boolean>("save_meeting_calendar", { p_id: m.id, p_version: m.calendar_version, p_status: status, p_link: link });
      m = await rpc<Meeting>("get_meeting", { p_id: m.id }) ?? m;
      if (current) break; // otherwise the meeting changed while we were writing: write again
    }
  } catch (e) {
    console.error(`Calendar state not saved: ${why(e)}`); // still marked as waiting in the database
  }
  return m;
}

// Removes the calendar entry of a meeting that is about to be deleted for good
export async function forgetCalendar(m: Meeting): Promise<void> {
  let status = "none";
  try { await deleteEvent(m); } catch (e) {
    console.error(`Google Calendar: ${why(e)}`);
    status = "failed";
  }
  await rpc("save_meeting_calendar", { p_id: m.id, p_version: m.calendar_version, p_status: status, p_link: null });
}

// ---------- Emails ----------
type Email = { id: number; kind: string; message: string | null; created_at: string; meeting: Meeting };

const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
function when(m: Meeting, language: string): string {
  const t = textsFor(language), at = { start: new Date(m.starts_at), end: new Date(m.ends_at) };
  const show = (date: Date, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(t.locale, { ...options, timeZone: m.time_zone }).format(date);
  const clock = { hour: "2-digit", minute: "2-digit" } as const;
  return t.when(show(at.start, { weekday: "long", day: "numeric", month: "long", year: "numeric" }), show(at.start, clock), show(at.end, clock), m.time_zone.replaceAll("_", " "));
}
// Anyone can type anything as a name, and this email goes to an address we haven't
// verified. Only greet with something that looks like a name.
const nameOnly = (name: string) => (/^[\p{L}\p{M}'’ -]{2,60}$/u.test(name) ? name : "");

// Depends only on the meeting and the email, so that a second try sends exactly the same
function invite(m: Meeting, title: string, created: string): string {
  const stamp = (iso: string) => new Date(iso).toISOString().replace(/[-:]|\.\d{3}/g, "");
  const safe = (s: string) => s.replace(/[\\;,]/g, "\\$&").replace(/\n/g, "\\n");
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//LazyBox//Meetings//EN", "METHOD:PUBLISH", "BEGIN:VEVENT",
    `UID:${m.id}@lazybox`, `SEQUENCE:${Math.floor(Date.parse(created) / 1000)}`, `DTSTAMP:${stamp(created)}`, `DTSTART:${stamp(m.starts_at)}`, `DTEND:${stamp(m.ends_at)}`,
    `SUMMARY:${safe(`LazyBox: ${title}`)}`, ...(m.meeting_link ? [`LOCATION:${safe(m.meeting_link)}`] : []),
    "END:VEVENT", "END:VCALENDAR", ""].join("\r\n");
}

export const privateLink = async (m: Meeting) => `${SITE_URL}book.html#meeting=${m.id}.${await meetingToken(m)}`;

type Composed = { to: string; subject: string; lines: string[]; button: { text: string; url: string }; calendar?: string; footer?: string; rtl?: boolean };
async function compose({ kind, message, created_at, meeting: m }: Email): Promise<Composed> {
  if (kind === "team") {
    const what = { received: "New meeting request to approve", confirmed: "New meeting", rescheduled: "Meeting moved by the visitor", cancelled: "Meeting cancelled by the visitor" }[message ?? ""] ?? "Meeting update";
    // Who it is and what it's about stay in the dashboard, where they are deleted on time
    return {
      to: mail.team, subject: `${what}: ${m.type_name}`, lines: [`${what}.`, `${m.type_name}\n${when(m, "en")}`,
        ...(m.calendar_checked ? [] : ["Google Calendar couldn't be checked, so please make sure this time is free."])],
      button: { text: "See the details in the dashboard", url: `${SITE_URL}admin/index.html#meetings/${m.id}` },
    };
  }
  const t = textsFor(m.language), email = t.emails[kind as keyof typeof t.emails], title = t.types[m.type_id] ?? m.type_name;
  const over = kind === "rejected" || kind === "cancelled", dated = kind === "confirmed" || kind === "rescheduled";
  return {
    to: m.email, subject: email.subject, footer: t.footer, rtl: t.rtl,
    lines: [t.hello(nameOnly(m.full_name)), email.intro, `${title}\n${when(m, m.language)}`,
      ...(dated && m.fee ? [t.fee(m.fee)] : []), ...(dated || kind === "reminder" ? [m.meeting_link ? t.join(m.meeting_link) : t.joinLater] : []),
      ...(message ? [t.note(message)] : [])],
    button: over ? { text: t.again, url: `${SITE_URL}book.html` } : { text: t.manage, url: await privateLink(m) },
    calendar: dated ? invite(m, title, created_at) : "",
  };
}

async function deliver(payload: Record<string, unknown>, key: string): Promise<void> {
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${mail.key}`, "Content-Type": "application/json", "Idempotency-Key": key },
    body: JSON.stringify({ from: mail.from, ...(mail.replyTo ? { reply_to: mail.replyTo } : {}), ...payload }),
    signal: AbortSignal.timeout(10_000),
  });
  const answer = await res.text();
  // This key was already accepted with slightly different details: that email is on its way
  if (res.status === 409 && answer.includes("invalid_idempotent_request")) return;
  if (!res.ok) throw new Error(`Email service refused (${res.status})`);
}

async function send(item: Email): Promise<void> {
  const e = await compose(item);
  const paragraph = (t: string) => `<p style="margin:0 0 16px">${escape(t).replace(/\n/g, "<br>").replace(/https:\/\/[^\s<]+/g, (u) => `<a href="${u}" style="color:#083f9e">${u}</a>`)}</p>`;
  await deliver({
    to: [e.to],
    subject: e.subject,
    text: [...e.lines, `${e.button.text}: ${e.button.url}`, ...(e.footer ? [e.footer] : [])].join("\n\n"),
    html: `<div${e.rtl ? ' dir="rtl"' : ""} style="font:16px/1.6 -apple-system,'Segoe UI',Arial,sans-serif;color:#10182a;max-width:560px">${e.lines.map(paragraph).join("")}<p style="margin:24px 0"><a href="${escape(e.button.url)}" style="display:inline-block;padding:12px 22px;border-radius:999px;background:#083f9e;color:#ffffff;text-decoration:none;font-weight:600">${e.button.text}</a></p>${e.footer ? `<p style="font-size:13px;color:#566173">${escape(e.footer)}</p>` : ""}</div>`,
    ...(e.calendar ? { attachments: [{ filename: "meeting.ics", content: btoa(String.fromCharCode(...new TextEncoder().encode(e.calendar))) }] } : {}),
  }, `lazybox-meeting-email-${item.id}`);
}

// Sends the emails that are due. A failed one goes back in line.
export async function sendEmails(meetingId?: string): Promise<void> {
  if (!emailOn) return; // they stay in line for a day, in case email is being set up
  for (const item of await rpc<Email[]>("claim_meeting_emails", { p_meeting: meetingId ?? null })) {
    let problem: string | null = item.kind === "team" && !mail.team ? "no_team_address" : null;
    if (!problem) {
      try { await send(item); } catch (e) {
        problem = why(e);
        console.error(`Email: ${problem}`);
      }
    }
    await rpc("finish_meeting_email", { p_id: item.id, p_error: problem });
  }
}
export const sendTestEmail = (to: string) => deliver({ to: [to], subject: "LazyBox: email is working", text: "This test was sent from the LazyBox dashboard. Meeting emails will arrive like this one." }, crypto.randomUUID());

// Tells the visitor. True only when the email service accepted the latest email.
export async function tell(id: string): Promise<boolean> {
  try {
    await sendEmails(id);
    return await rpc<boolean>("meeting_emailed", { p_id: id });
  } catch (e) {
    console.error(`Email: ${why(e)}`);
    return false;
  }
}
// After any change: calendar first, so that the email can include the joining link.
// The change is already saved, so nothing here may make it look as if it failed.
export async function followUp(m: Meeting): Promise<{ meeting: Meeting; emailed: boolean }> {
  const meeting = await syncCalendar(m);
  return { meeting, emailed: await tell(m.id) };
}
export const problemText = why;
