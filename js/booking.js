// ---------------------------------------------------------
// Meeting booking (book.html): choose a meeting, a day and a time, then the details.
// Also shows, moves and cancels a booked meeting through its private link
// (book.html#meeting=…). The server decides which times are free, and checks again when
// the booking is made. "Booked" is shown only after the server confirms.
// ---------------------------------------------------------
(function () {
"use strict";
const LB = window.LAZYBOX;
if (!LB?.feature) return;

LB.feature("meeting booking", () => {
  const form = document.getElementById("bookForm");
  if (!form) return;
  const { el, icon } = LB;
  const $ = (id) => document.getElementById(id);
  const note = $("bookNote"), ticket = $("ticket"), stepTime = $("stepTime"), stepDetails = $("stepDetails"), when = $("when");
  const submit = $("bookSubmit"), status = $("bookStatus"), zone = $("b-zone");
  const types = [...form.elements.type];
  const NAMES = Object.fromEntries(types.map((t) => [t.value, t.closest("label").querySelector("b").textContent]));

  let slots = [];          // free times from the server, as ISO text
  let day = "", month = ""; // "2027-01-15", "2027-01", in the chosen time zone
  let chosen = "";
  let requestId = "";      // stays the same when one booking is sent again, so it is never made twice
  let mine = null;         // { id, token, meeting } for a booked meeting
  let moving = false;
  let request = 0;         // ignores answers to an older question
  let busy = false;
  let emailOn = false;     // whether the server sends emails at the moment

  // ---------- Dates in the visitor's language and time zone ----------
  const language = typeof currentLang === "string" && currentLang !== "en" ? currentLang : "en-GB";
  const currentLanguage = typeof currentLang === "string" ? currentLang : "en"; // our emails use it once they are translated
  const format = (options, date, timeZone = zone.value) => new Intl.DateTimeFormat(language, { ...options, timeZone }).format(date);
  const dayKey = (iso) => new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone: zone.value }).format(new Date(iso));
  const longDay = (key) => format({ weekday: "long", day: "numeric", month: "long" }, new Date(`${key}T12:00:00Z`), "UTC");
  const time = (iso) => format({ hour: "2-digit", minute: "2-digit" }, new Date(iso));
  const full = (iso) => `${format({ weekday: "long", day: "numeric", month: "long", year: "numeric" }, new Date(iso))}, ${time(iso)}`;

  const home = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"; } catch (e) { return "UTC"; } })();
  const zones = typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : [];
  zone.append(...[...new Set([home, "Africa/Lagos", "UTC", ...zones])].map((z) => el("option", { value: z }, z.replaceAll("_", " "))));
  zone.value = home;

  function say(place, kind, ...content) {
    place.className = `form__status is-${kind}`;
    place.replaceChildren(...content);
  }
  const quiet = (place) => place.replaceChildren();
  const contactLink = (text) => el("a", { href: "contact.html" }, text);

  const PROBLEMS = {
    network: "We couldn't reach the server. Check your connection and try again.",
    too_many_requests: "There were too many requests from your connection. Please wait a while and try again.",
    too_many_meetings: "This email address has reached the limit for bookings. Cancel a meeting first, or contact us.",
    slot_taken: "That time has just been taken. Please choose another one.",
    invalid_fields: "Please fix the highlighted fields and try again.",
    not_possible: "This meeting can't be changed any more.",
    link_ended: "This private link has ended because the meeting was moved, cancelled or declined. If it was moved, use the newer link. If you don't have one, please contact us.",
    meeting_not_found: "We can't find this meeting. The link may be incomplete, or it may have expired: links stop working 30 days after the meeting.",
  };
  const explain = (error) => PROBLEMS[error.code] || "Something went wrong on our side. Please try again in a few minutes.";
  const unsure = (error) => !PROBLEMS[error.code] || error.code === "network"; // it may have been saved
  const ask = (action, data = {}) => LB.send("meetings", { action, ...data }, { timeout: 60000 });
  const key = () => ({ id: mine.id, token: mine.token });

  // ---------- Times ----------
  async function loadTimes(focus) {
    const turn = ++request;
    chosen = "";
    stepDetails.hidden = true;
    stepTime.hidden = false;
    when.hidden = true;
    say(note, "info", "Looking for free times…");
    try {
      const answer = await ask("times", moving ? key() : { type: form.elements.type.value });
      if (turn !== request) return;
      slots = answer.slots;
      emailOn = answer.email_on === true;
      if (!slots.length) return say(note, "info", "There are no open times for this meeting right now. ", contactLink("Send us a message"), " and we'll find one together.");
      const type = answer.types.find((t) => t.id === (moving ? mine.meeting.type_id : form.elements.type.value));
      const news = [
        type?.needs_approval ? (emailOn ? "Our team confirms this meeting by email after you request it." : "Our team checks this request first and then contacts you.") : "",
        emailOn ? "" : "Email confirmations and reminders are temporarily unavailable. You'll get a private link on this page to see, move or cancel your meeting.",
      ].filter(Boolean).join(" ");
      if (news) say(note, "info", news);
      else quiet(note);
      submit.textContent = type?.needs_approval ? "Request this meeting" : "Confirm booking";
      when.hidden = false;
      day = dayKey(slots[0]);
      month = day.slice(0, 7);
      draw();
      if (focus) $("slotsTitle").focus({ preventScroll: true });
    } catch (error) {
      if (turn !== request) return;
      const again = el("button", { type: "button", class: "linkish" }, "Try again");
      again.addEventListener("click", () => loadTimes(true));
      say(note, "error", `${explain(error)} `, again);
    }
  }

  function draw() {
    const free = new Set(slots.map(dayKey));
    const months = [...new Set([...free].map((d) => d.slice(0, 7)))].sort();
    const [y, m] = month.split("-").map(Number);
    $("calMonth").textContent = format({ month: "long", year: "numeric" }, new Date(Date.UTC(y, m - 1, 15)), "UTC");
    $("calPrev").disabled = month <= months[0];
    $("calNext").disabled = month >= months[months.length - 1];

    // Weeks start on Monday. 1 January 2024 was a Monday.
    const heads = Array.from({ length: 7 }, (_, i) => el("span", { class: "cal__name", "aria-hidden": "true" }, format({ weekday: "short" }, new Date(Date.UTC(2024, 0, 1 + i)), "UTC")));
    const first = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7;
    const days = Array.from({ length: new Date(Date.UTC(y, m, 0)).getUTCDate() }, (_, i) => {
      const id = `${month}-${String(i + 1).padStart(2, "0")}`;
      const open = free.has(id);
      const b = el("button", { type: "button", class: "cal__day", disabled: !open, "aria-pressed": open ? String(id === day) : null, "aria-label": longDay(id), "data-day": id }, String(i + 1));
      if (i === 0) b.style.gridColumnStart = first + 1;
      b.addEventListener("click", () => { day = id; chosen = ""; stepDetails.hidden = true; draw(); $("calDays").querySelector(`[data-day="${id}"]`).focus(); });
      return b;
    });
    $("calDays").replaceChildren(...heads, ...days);

    $("slotsTitle").textContent = longDay(day);
    $("slots").replaceChildren(...slots.filter((s) => dayKey(s) === day).map((s) => {
      const b = el("button", { type: "button", class: "slot", "aria-pressed": String(s === chosen) }, time(s));
      b.addEventListener("click", () => pick(s));
      return b;
    }));
  }
  function turnMonth(by) {
    const [y, m] = month.split("-").map(Number);
    month = new Date(Date.UTC(y, m - 1 + by, 15)).toISOString().slice(0, 7);
    const inMonth = slots.map(dayKey).find((d) => d.startsWith(month));
    if (inMonth) { day = inMonth; chosen = ""; stepDetails.hidden = true; }
    draw();
  }
  $("calPrev").addEventListener("click", () => turnMonth(-1));
  $("calNext").addEventListener("click", () => turnMonth(1));
  zone.addEventListener("change", () => {
    if (!slots.length) return;
    day = dayKey(chosen || slots[0]);
    month = day.slice(0, 7);
    draw();
    if (chosen) summary();
    if (mine && !moving) drawTicket();
  });

  const summary = () => { $("chosen").textContent = `${full(chosen)} (${zone.value.replaceAll("_", " ")})`; };
  function pick(slot) {
    if (busy) return;
    chosen = slot;
    requestId = crypto.randomUUID();
    $("slots").querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(b.textContent === time(slot))));
    if (moving) return confirmMove();
    summary();
    quiet(status);
    stepDetails.hidden = false;
    stepDetails.scrollIntoView({ behavior: LB.reducedMotion.matches ? "auto" : "smooth", block: "start" });
    form.elements.full_name.focus({ preventScroll: true });
  }

  types.forEach((t) => t.addEventListener("change", () => loadTimes(false)));

  // ---------- Details ----------
  const RULES = {
    full_name: (v) => (v.length >= 2 ? "" : "Please enter your full name."),
    email: (v) => (/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v) ? "" : "Please enter a valid email address."),
    whatsapp: (v) => (!v || /^\+?\d{7,15}$/.test(v.replace(/[\s().-]/g, "")) ? "" : "Please enter the number with its country code, or leave this empty."),
    topic: (v) => (v.length >= 10 ? "" : "Please tell us in a few words what you want to discuss."),
    consent: (v, field) => (field.checked ? "" : "Please agree so that we can arrange the meeting."),
  };
  function setError(field, message) {
    field.setAttribute("aria-invalid", String(Boolean(message)));
    $(`e-${field.name}`).textContent = message;
  }
  const check = (field) => {
    const message = RULES[field.name](field.value.trim(), field);
    setError(field, message);
    return !message;
  };
  const fields = Object.keys(RULES).map((name) => form.elements[name]);
  fields.forEach((f) => f.addEventListener("input", () => f.getAttribute("aria-invalid") === "true" && check(f) && fields.every((x) => x.getAttribute("aria-invalid") !== "true") && quiet(status)));

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (busy || moving || !chosen) return;
    const wrong = fields.filter((f) => !check(f));
    if (wrong.length) {
      say(status, "error", PROBLEMS.invalid_fields);
      return wrong[0].focus();
    }
    const label = submit.textContent;
    busy = submit.disabled = true;
    submit.textContent = "Booking…";
    say(status, "info", "Checking that the time is still free…");
    try {
      const value = (n) => form.elements[n].value.trim();
      const answer = await ask("book", {
        type: form.elements.type.value, starts_at: chosen, request_id: requestId, language: currentLanguage, time_zone: zone.value, consent: true, website2: value("website2"),
        full_name: value("full_name"), email: value("email"), whatsapp: value("whatsapp"), topic: value("topic"),
      });
      if (!answer.meeting?.id) throw new Error("not confirmed");
      LB.track("meeting_booked", NAMES[answer.meeting.type_id]);
      mine = { id: answer.meeting.id, token: answer.token, meeting: answer.meeting };
      history.replaceState(null, "", `${location.pathname}#meeting=${mine.id}.${mine.token}`); // reloading shows the booking
      emailOn = answer.email_on === true;
      showTicket(!emailOn ? NO_EMAIL : answer.emailed
        ? [el("span", {}, "We've sent an email to "), el("span", { class: "notranslate", translate: "no" }, `${value("email")}. `), el("span", {}, "If it doesn't arrive, check the address and your spam folder, and save the private link below.")]
        : "We couldn't email you the details, so please save the private link below.");
    } catch (error) {
      for (const name of Object.keys(error.fields || {})) if (RULES[name]) setError(form.elements[name], RULES[name](form.elements[name].value.trim(), form.elements[name]) || "Please check this answer.");
      if (error.code === "slot_taken") {
        await loadTimes(true); // the details stay filled in
        note.scrollIntoView({ block: "center" });
        if (slots.length) say(note, "error", PROBLEMS.slot_taken);
      } else say(status, "error", unsure(error) ? "We couldn't confirm whether your booking went through. Please press the button again: you won't be booked twice." : explain(error));
    } finally {
      busy = submit.disabled = false;
      submit.textContent = label;
    }
  });

  // ---------- A booked meeting ----------
  const NO_EMAIL = "Email confirmations and reminders are temporarily unavailable, so we haven't sent you an email. Save your private link now, and add the meeting to your own calendar.";
  const TITLES = {
    pending: ["Your request has been received", "Our team will check it and contact you. The time is held for you. Your private link always shows whether it is confirmed."],
    confirmed: ["Your meeting is booked", ""],
    completed: ["This meeting has taken place", "Thank you for talking with us."],
    cancelled: ["This meeting is cancelled", ""],
    rejected: ["We couldn't take this meeting", "Please choose another time or send us a message."],
  };
  function showTicket(message = "") {
    moving = false;
    form.hidden = true;
    document.querySelector(".page-intro .lead").hidden = true; // it explains how to book
    quiet(note);
    drawTicket(message);
    ticket.hidden = false;
    ticket.focus({ preventScroll: true });
    ticket.scrollIntoView({ block: "center" });
  }
  function button(text, style, act) {
    const b = el("button", { type: "button", class: `btn btn--${style}` }, text);
    b.addEventListener("click", act);
    return b;
  }
  function drawTicket(message = "") {
    const m = mine.meeting;
    const [title, text] = TITLES[m.status];
    const open = (m.status === "pending" || m.status === "confirmed") && Date.parse(m.starts_at) > Date.now();
    // On a translated copy of the page, the link still has to lead to the real site
    const link = `${/translate\.goog$/.test(location.hostname) ? `${LB.siteUrl}book.html` : location.origin + location.pathname}#meeting=${mine.id}.${mine.token}`;
    const row = (name, value) => el("div", {}, el("dt", {}, name), el("dd", {}, value));
    const address = el("input", { type: "text", id: "privateLink", class: "notranslate", translate: "no", readonly: true, value: link, dir: "ltr" });
    address.addEventListener("focus", () => address.select());
    const copy = button("Copy private link", open ? "primary" : "outline", async () => {
      try { await navigator.clipboard.writeText(link); copy.textContent = "Copied"; } catch (e) { address.focus(); copy.textContent = "Press copy on your keyboard"; }
    });
    ticket.replaceChildren(...[
      el("h2", {}, title),
      text ? el("p", {}, text) : null,
      message ? el("p", { role: "status" }, ...[message].flat()) : null,
      el("dl", {},
        row("Meeting", NAMES[m.type_id] || m.type_name),
        row("When", el("span", { class: "notranslate", translate: "no" }, `${full(m.starts_at)} – ${time(m.ends_at)}`)),
        row("Time zone", el("span", { class: "notranslate", translate: "no" }, zone.value.replaceAll("_", " "))),
        m.fee ? row("Agreed fee", m.fee) : null,
        m.status === "confirmed" && open ? row("Where", m.meeting_link ? el("a", { href: m.meeting_link, target: "_blank", rel: "noopener noreferrer" }, "Join the video meeting") : emailOn ? "Online. We'll send you the joining link before the meeting." : "Online. The joining link will appear here, and our team lets you in when the meeting starts.") : null),
      open ? el("div", { class: "ticket__link" }, el("label", { for: "privateLink" }, "Your private link"), el("div", {}, address, copy),
        el("p", { class: "ticket__hint" }, "It's the only way to see, move or cancel this meeting online. Anyone who has it can do the same, so keep it to yourself. It changes when the meeting is moved.")) : null,
      open ? el("div", { class: "ticket__actions" },
        m.status === "confirmed" ? button("Add to calendar", "outline", download) : null,
        button("Choose another time", "outline", startMove), button("Cancel meeting", "outline", askCancel))
        : el("div", { class: "ticket__actions" }, el("a", { class: "btn btn--primary", href: "book.html" }, "Book another meeting")),
    ].filter(Boolean));
  }

  function download() {
    const m = mine.meeting;
    const stamp = (iso) => new Date(iso).toISOString().replace(/[-:]|\.\d{3}/g, "");
    const text = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//LazyBox//Meetings//EN", "BEGIN:VEVENT", `UID:${m.id}@lazybox`, `DTSTAMP:${stamp(Date.now())}`,
      `DTSTART:${stamp(m.starts_at)}`, `DTEND:${stamp(m.ends_at)}`, `SUMMARY:LazyBox: ${m.type_name}`, ...(m.meeting_link ? [`LOCATION:${m.meeting_link}`] : []), "END:VEVENT", "END:VCALENDAR", ""].join("\r\n");
    const url = URL.createObjectURL(new Blob([text], { type: "text/calendar" }));
    const a = el("a", { href: url, download: "lazybox-meeting.ics" });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }

  // Asks once more inside the ticket before anything changes
  function confirmInTicket(question, yes, act, no, back) {
    const answer = el("p", { class: "form__status", role: "status" });
    const go = button(yes, "primary", async () => {
      if (busy) return;
      busy = go.disabled = true;
      say(answer, "info", "One moment…");
      try { await act(); } catch (error) {
        if (error.code === "slot_taken" && moving) { ticket.hidden = true; form.hidden = false; await loadTimes(true); if (slots.length) say(note, "error", PROBLEMS.slot_taken); }
        else if (unsure(error)) say(answer, "error", "We couldn't confirm whether the change was saved. Please press the button again: nothing happens twice.");
        else say(answer, "error", explain(error));
      } finally { busy = go.disabled = false; }
    });
    ticket.replaceChildren(el("h2", {}, question), el("div", { class: "ticket__actions" }, go, button(no, "outline", back)), answer);
    ticket.hidden = false;
    ticket.focus({ preventScroll: true });
    ticket.scrollIntoView({ block: "center" });
  }
  // No clear answer: ask once more before bothering the visitor
  async function again(send) {
    try { return await send(); } catch (error) {
      if (!unsure(error)) throw error;
      return await send();
    }
  }
  // Each change gets its own id. Sending it again after a lost answer gives the same result.
  function askCancel() {
    const change = crypto.randomUUID();
    confirmInTicket(`Cancel your meeting on ${full(mine.meeting.starts_at)}?`, "Yes, cancel it", async () => {
      const answer = await again(() => ask("cancel", { ...key(), request_id: change }));
      mine.meeting = answer.meeting;
      history.replaceState(null, "", location.pathname); // the private link has ended
      showTicket(answer.emailed ? "We've sent you an email to confirm. Your private link no longer works." : "This is your confirmation. Your private link no longer works.");
    }, "Keep the meeting", () => showTicket());
  }
  function startMove() {
    moving = true;
    form.hidden = false;
    form.querySelector(".book-step").hidden = true;
    $("timeTitle").textContent = "Pick a new time";
    ticket.replaceChildren(el("h2", {}, "Move your meeting"), el("p", {}, el("span", {}, "It is now on "), el("span", { class: "notranslate", translate: "no" }, `${full(mine.meeting.starts_at)}.`)),
      el("div", { class: "ticket__actions" }, button("Keep this time", "outline", () => showTicket())));
    loadTimes(true);
  }
  function confirmMove() {
    const change = crypto.randomUUID();
    form.hidden = true;
    confirmInTicket(`Move your meeting to ${full(chosen)}?`, "Yes, move it", async () => {
      const answer = await again(() => ask("reschedule", { ...key(), starts_at: chosen, request_id: change }));
      mine = { id: mine.id, token: answer.token, meeting: answer.meeting };
      history.replaceState(null, "", `${location.pathname}#meeting=${mine.id}.${mine.token}`);
      showTicket(answer.emailed ? "We've emailed you the new time and a new private link. The old link no longer works." : "The new time is saved. You have a new private link: save it, because the old one no longer works.");
    }, "Keep the old time", () => showTicket());
  }

  // ---------- Start ----------
  async function openLink() {
    const found = location.hash.match(/^#meeting=([0-9a-f-]{36})\.([0-9a-f]+)$/i);
    if (!found) return false;
    form.hidden = true;
    say(note, "info", "Opening your meeting…");
    try {
      const { meeting } = await ask("view", { id: found[1], token: found[2] });
      mine = { id: found[1], token: found[2], meeting };
      showTicket();
    } catch (error) {
      say(note, "error", `${explain(error)} `, el("a", { href: "book.html" }, "Book a new meeting"));
    }
    return true;
  }
  window.addEventListener("hashchange", () => { if (location.hash.startsWith("#meeting=")) openLink(); });

  if (!LB.online) {
    types.forEach((t) => (t.disabled = true));
    return say(note, "info", "Online booking isn't connected yet, so meetings can't be booked here at the moment. Please use the ", contactLink("contact page"), " instead.");
  }
  if (location.hash.startsWith("#meeting=")) return void openLink();
  const wanted = types.find((t) => t.value === new URLSearchParams(location.search).get("type"));
  if (wanted) {
    wanted.checked = true;
    loadTimes(false);
  }
});
})();
