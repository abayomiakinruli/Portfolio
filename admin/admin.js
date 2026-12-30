// ---------------------------------------------------------
// LazyBox team dashboard.
//
// Sign-in is handled by Supabase. This script only asks for data and shows it: whether
// someone may see it is decided by the database rules (see supabase/migrations), so
// changing anything here can't open the data to anyone.
// Everything visitors wrote is added as plain text, never as HTML.
// ---------------------------------------------------------
(function () {
"use strict";
const { supabaseUrl = "", supabaseKey = "" } = window.LAZYBOX || {};
const API = supabaseUrl.replace(/\/$/, "");
const STORE = "lazybox-admin"; // this browser tab only: closing it signs you out here
const IDLE_MINUTES = 30;
const PAGE = 20;
const $ = (id) => document.getElementById(id);
const view = $("view");

const STATUSES = { new: "New", reviewing: "Reviewing", contacted: "Contacted", quoted: "Quoted", won: "Won", closed: "Closed" };
const CHAT_STATUSES = { open: "In progress", ready: "Summary ready", enquiry: "Became an enquiry" };
const EVENTS = {
  page_view: "Page visited", service_viewed: "Service section viewed", project_opened: "Project opened", pricing_viewed: "Pricing viewed",
  contact_opened: "Contact page opened", platforms_viewed: "Platforms page visited", enquiry_started: "Enquiry form started",
  enquiry_submitted: "Enquiry submitted", chat_opened: "Assistant opened", chat_started: "Conversation started", chat_completed: "Conversation completed",
  booking_opened: "Booking page opened", meeting_booked: "Meeting booked",
};
const MEETING_STATUSES = { pending: "Needs approval", confirmed: "Confirmed", completed: "Completed", cancelled: "Cancelled", rejected: "Declined" };
const DEVICES = { phone: "Phone", tablet: "Tablet", desktop: "Desktop" };
const BRIEF = {
  business: "Business", project_type: "Project", purpose: "Purpose", service: "Service", platform: "Platform", features: "Features",
  online_store: "Online store", existing_website: "Current website", budget: "Budget", timeline: "Timing", contact_name: "Name given", contact_email: "Email given", summary: "Summary",
};

// ---------- Small helpers ----------
function el(tag, attributes = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attributes)) {
    if (value === false || value == null) continue;
    if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
    else node.setAttribute(key, value === true ? "" : value);
  }
  node.append(...children.flat().filter((c) => c != null && c !== false));
  return node;
}
function svg(tag, attributes = {}, ...children) {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  node.append(...children);
  return node;
}
const number = (n) => new Intl.NumberFormat("en-GB").format(n);
const when = (iso) => new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short" }).format(new Date(iso));
const dayName = (iso) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));
const blank = (title, text) => el("div", { class: "blank" }, el("strong", {}, title), text);
const facts = (rows) => el("dl", { class: "facts" }, rows.filter(([, v]) => v).map(([k, v]) => el("div", {}, el("dt", {}, k), el("dd", {}, v))));
const tag = (key, names) => el("span", { class: `tag tag--${key}` }, names[key] || key);

// ---------- Session ----------
let session = null;
let refreshing = null;
let servicesKnown = null; // see servicesOn
class SignedOut extends Error {}

function keep(tokens) {
  session = { access: tokens.access_token, refresh: tokens.refresh_token, expires: Date.now() + tokens.expires_in * 1000, email: tokens.user?.email ?? session?.email ?? "" };
  try { sessionStorage.setItem(STORE, JSON.stringify(session)); } catch (e) { /* kept in memory only */ }
}
function forget() {
  session = null;
  try { sessionStorage.removeItem(STORE); } catch (e) { /* nothing stored */ }
}

async function auth(path, body, token, method = "POST") {
  const response = await fetch(`${API}/auth/v1/${path}`, {
    method,
    headers: { "Content-Type": "application/json", apikey: supabaseKey, ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: method === "POST" || method === "PUT" ? JSON.stringify(body || {}) : undefined,
    signal: AbortSignal.timeout(20000),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error("auth"), { status: response.status, code: data.error_code || data.code });
  return data;
}

// Gets a new access token shortly before the old one runs out. Several requests share one refresh.
async function freshToken(force) {
  if (!session) throw new SignedOut();
  if (force || session.expires - Date.now() < 60000) {
    refreshing ??= auth("token?grant_type=refresh_token", { refresh_token: session.refresh }).then(keep).finally(() => (refreshing = null));
    try { await refreshing; } catch (error) {
      if (error.status) throw new SignedOut(); // refused, not just offline
      throw error;
    }
  }
  return session.access;
}

async function api(path, options = {}, retried = false) {
  const token = await freshToken(retried);
  const response = await fetch(`${API}/rest/v1/${path}`, {
    ...options,
    headers: { "Content-Type": "application/json", apikey: supabaseKey, Authorization: `Bearer ${token}`, ...options.headers },
    signal: AbortSignal.timeout(20000),
  });
  if (response.status === 401) {
    if (retried) throw new SignedOut();
    return api(path, options, true);
  }
  const text = await response.text();
  if (!response.ok) throw Object.assign(new Error("request failed"), { status: response.status });
  const data = text ? JSON.parse(text) : null;
  const total = Number(response.headers.get("content-range")?.split("/")[1]);
  return { data, total: Number.isFinite(total) ? total : 0 };
}

const CARDS = ["signInForm", "codeForm", "passwordForm"];
function showCard(id) {
  $("app").hidden = true;
  $("signIn").hidden = false;
  CARDS.forEach((c) => ($(c).hidden = c !== id));
  $(id).querySelector("input").focus();
}
function showSignIn(message = "") {
  forget();
  pending = null;
  servicesKnown = null;
  $("code").value = $("newPassword").value = "";
  showCard("signInForm");
  view.replaceChildren(); // leave no data behind on the screen
  $("signInMessage").textContent = message;
  if (!API || !supabaseKey) {
    $("signInNote").textContent = "The dashboard isn't connected yet. Add the Supabase address and publishable key to config.js; the README has the steps.";
    $("signInForm").querySelectorAll("input, button").forEach((n) => (n.disabled = true));
    return;
  }
  $("email").focus();
}

async function enter() {
  const { data: allowed } = await api("rpc/is_admin", { method: "POST", body: "{}" });
  if (allowed !== true) {
    const token = session.access;
    showSignIn("This account isn't on the administrator list, or its second sign-in step is missing.");
    auth("logout", {}, token).catch(() => {});
    return;
  }
  $("signIn").hidden = true;
  $("app").hidden = false;
  $("who").textContent = session.email;
  protectedAccount = await auth("user", null, session.access, "GET").then((user) => Boolean(appOf(user))).catch(() => null);
  route();
}

$("signInForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const button = e.target.querySelector("button");
  const email = $("email").value.trim(), password = $("password").value;
  if (!email || !password) return void ($("signInMessage").textContent = "Enter your email address and password.");
  button.disabled = true;
  $("signInMessage").textContent = "";
  try {
    const tokens = await auth("token?grant_type=password", { email, password });
    $("password").value = "";
    await secondStep(tokens, async (complete) => { keep(complete); await enter(); });
  } catch (error) {
    showSignIn(error.status === 429 ? "Too many attempts. Wait a few minutes and try again."
      : error.status >= 400 && error.status < 500 ? "The email address or password isn't right."
      : "The server couldn't be reached. Try again in a moment.");
  } finally { button.disabled = false; }
});

// ---------- Second sign-in step ----------
// An account with an authenticator app must enter its code. The database enforces this too
// (see is_admin), so skipping this screen would open nothing. Until the code is accepted, the
// first sign-in is kept in memory only.
let pending = null; // { tokens, factor, next }
const appOf = (user) => (user?.factors || []).find((f) => f.factor_type === "totp" && f.status === "verified");
async function secondStep(tokens, next) {
  const user = tokens.user?.factors ? tokens.user : await auth("user", null, tokens.access_token, "GET");
  const factor = appOf(user);
  if (!factor) return next({ ...tokens, user });
  pending = { tokens, factor: factor.id, next };
  $("codeMessage").textContent = "";
  $("code").value = "";
  showCard("codeForm");
}
async function checkCode(factor, code, token) {
  const { id } = await auth(`factors/${factor}/challenge`, {}, token);
  return auth(`factors/${factor}/verify`, { challenge_id: id, code }, token);
}
const CODE_PROBLEM = (error) => (error.status === 429 ? "Too many attempts. Wait a few minutes and try again."
  : error.status >= 400 && error.status < 500 ? "This code isn't right. Use the newest one, and check that the time on your phone is set automatically." : "The server couldn't be reached. Try again in a moment.");
$("codeForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const button = e.target.querySelector("button"), code = $("code").value.replace(/\s/g, "");
  if (!pending || button.disabled) return;
  if (!/^\d{6}$/.test(code)) return void ($("codeMessage").textContent = "Enter the 6 digits.");
  button.disabled = true;
  $("codeMessage").textContent = "";
  const { tokens, factor, next } = pending;
  try {
    const complete = await checkCode(factor, code, tokens.access_token);
    pending = null;
    $("code").value = "";
    await attempt(() => next(complete), (message) => showSignIn(message));
  } catch (error) {
    $("codeMessage").textContent = CODE_PROBLEM(error);
    $("code").select();
  } finally { button.disabled = false; }
});
$("codeBack").addEventListener("click", () => {
  const token = pending?.tokens.access_token;
  showSignIn();
  if (token) auth("logout?scope=local", {}, token).catch(() => { /* forgotten here in any case */ });
});

// ---------- New password, from the link that Supabase emails ----------
const PASSWORD_PROBLEMS = {
  weak_password: "Supabase didn't accept this password as strong enough. Try a longer one.", same_password: "This is your current password. Choose another one.",
  reauthentication_needed: "Sign out, sign in again and change the password straight after.", insufficient_aal: "Sign in with your second step first.",
};
const passwordProblem = (error) => PASSWORD_PROBLEMS[error.code] || (error.status >= 400 && error.status < 500 ? "The password wasn't changed. The link may be too old: ask for a new one." : "The server couldn't be reached. The password wasn't changed.");
let recovery = null;
async function openRecovery(params) {
  history.replaceState(null, "", location.pathname); // the link's secret must not stay in the address bar
  forget();
  try {
    await secondStep({ access_token: params.get("access_token") }, async (tokens) => {
      recovery = tokens.access_token;
      $("recoveryEmail").value = tokens.user?.email || ""; // for password managers
      showCard("passwordForm");
    });
  } catch (error) { showSignIn("This link has expired or was already used. Ask for a new one."); }
}
$("passwordForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const button = e.target.querySelector("button"), password = $("newPassword").value;
  if (!recovery || button.disabled) return;
  if (password.length < 12) return void ($("passwordMessage").textContent = "Use at least 12 characters.");
  button.disabled = true;
  $("passwordMessage").textContent = "";
  try {
    await auth("user", { password }, recovery, "PUT");
    const token = recovery;
    recovery = null;
    auth("logout?scope=global", {}, token).catch(() => { /* the old sessions run out by themselves */ });
    showSignIn("Your new password is saved. Sign in with it.");
  } catch (error) { $("passwordMessage").textContent = passwordProblem(error); } finally { button.disabled = false; }
});

async function signOut(message) {
  const token = session?.access;
  showSignIn(message);
  if (token) await auth("logout", {}, token).catch(() => { /* signed out here in any case */ });
}
$("signOut").addEventListener("click", () => signOut("You are signed out."));

let lastActive = Date.now();
["pointerdown", "keydown", "scroll"].forEach((type) => document.addEventListener(type, () => (lastActive = Date.now()), { passive: true }));
setInterval(() => {
  if (session && Date.now() - lastActive > IDLE_MINUTES * 60000) signOut(`You were signed out after ${IDLE_MINUTES} minutes without activity.`);
}, 30000);

const dark = () => document.documentElement.dataset.theme === "dark";
const themeLabel = () => ($("theme").textContent = dark() ? "Light theme" : "Dark theme");
$("theme").addEventListener("click", () => {
  document.documentElement.dataset.theme = dark() ? "light" : "dark";
  try { localStorage.setItem("theme", document.documentElement.dataset.theme); } catch (e) { /* storage unavailable */ }
  themeLabel();
});
themeLabel();

// ---------- Pages ----------
let turn = 0; // ignores answers that arrive after moving to another page
async function route() {
  if (!session) return;
  const [name, id] = location.hash.slice(1).split("/");
  const page = { overview, enquiries: id ? enquiry : enquiries, conversations: id ? conversation : conversations, meetings: id ? meeting : meetings, availability, promotions, account }[name] || overview;
  const mine = ++turn;
  document.querySelectorAll(".admin__bar nav a").forEach((a) => {
    if (a.hash === `#${{ "": "overview", availability: "meetings" }[name] ?? name}`) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  });
  view.replaceChildren(el("p", { class: "blank", role: "status" }, "Loading…"));
  await attempt(async () => {
    const content = await page(id);
    if (mine !== turn) return;
    view.replaceChildren(...content);
    window.scrollTo(0, 0);
    view.focus({ preventScroll: true });
  }, (message) => mine === turn && view.replaceChildren(el("div", { class: "box blank", role: "alert" }, el("strong", {}, message), el("button", { type: "button", class: "btn btn--outline btn--sm", onclick: route }, "Try again"))));
}
window.addEventListener("hashchange", route);

// Runs something that needs the server, and explains what went wrong
async function attempt(work, tell) {
  try { return await work(); } catch (error) {
    if (error instanceof SignedOut) return showSignIn("Your session has ended. Please sign in again.");
    tell(error.status === 403 ? "You don't have permission to see this."
      : error.status === 404 || error.status === 406 ? "This record doesn't exist or was deleted."
      : error.status ? "The server couldn't answer this request." : "The server couldn't be reached. Check your connection.", error);
  }
}
// Internal notes under an enquiry or a meeting
function notesBox(table, owner, id, notes) {
  const list = el("ul", { class: "notes" });
  const add = (n) => list.append(el("li", {}, n.body, el("small", {}, when(n.created_at))));
  notes.forEach(add);
  const body = el("textarea", { id: "note", rows: "3", maxlength: "4000" });
  const message = el("p", { class: "admin__message", role: "status" });
  return el("section", { class: "box" }, el("h2", {}, "Internal notes"), list, el("form", { class: "field", onsubmit: (e) => {
    e.preventDefault();
    const text = body.value.trim();
    const button = e.target.querySelector("button");
    if (!text || button.disabled) return;
    button.disabled = true;
    message.textContent = "";
    attempt(async () => {
      const { data } = await api(`${table}?select=id,body,created_at`, { method: "POST", headers: { Prefer: "return=representation" }, body: JSON.stringify({ [owner]: id, body: text }) });
      add(data[0]);
      body.value = "";
    }, (problem) => (message.textContent = `${problem} The note was not saved.`)).finally(() => (button.disabled = false));
  } }, el("label", { for: "note" }, "Add a note"), body, message, el("p", {}), el("button", { class: "btn btn--primary btn--sm" }, "Save note")));
}
// Opens the administrator's own email app with the address, subject and a first draft filled in.
// Nothing is sent from here, and this page can't know whether the message was sent.
const mail = (to, subject, lines) => `mailto:${encodeURIComponent(to).replace("%40", "@")}?subject=${encodeURIComponent(subject)}${lines ? `&body=${encodeURIComponent(lines.join("\n\n").replace(/\n/g, "\r\n"))}` : ""}`;
const hello = (name) => `Hello ${name.replace(/\s+/g, " ").slice(0, 60)},`;
const replyBox = (title, to, subject, lines, hint) => el("section", { class: "box" }, el("h2", {}, title),
  el("p", { class: "reply__actions" }, el("a", { class: "btn btn--primary btn--sm", href: mail(to, subject, lines) }, title), el("a", { class: "btn btn--outline btn--sm", href: mail(to, subject) }, "Start with an empty email")),
  el("p", { class: "hint" }, `Opens your own email app with ${to} filled in. LazyBox doesn't send this email: you do, from your own address. ${hint}`));
const money = (naira) => `₦${number(naira)}`;
const isId = (id) => /^[0-9a-f-]{36}$/i.test(id);
const missing = () => { throw Object.assign(new Error("missing"), { status: 404 }); };

// ---------- Overview ----------
let days = 30;
async function overview() {
  const { data } = await api("rpc/admin_overview", { method: "POST", body: JSON.stringify({ p_days: days }) });
  const range = el("select", { "aria-label": "Period", onchange: (e) => { days = Number(e.target.value); route(); } },
    [[7, "Last 7 days"], [30, "Last 30 days"], [90, "Last 90 days"], [365, "Last 12 months"]].map(([d, t]) => el("option", { value: d, selected: d === days }, t)));
  const stat = (name, value) => el("div", { class: "box stat" }, el("dt", {}, name), el("dd", {}, number(value)));
  const panel = (title, content) => el("section", { class: "box" }, el("h2", {}, title), content);
  const rank = (items, names = {}, empty = "Nothing recorded in this period.") => {
    if (!items.length) return blank("No data yet", empty);
    const top = Math.max(...items.map((i) => i.count));
    return el("ol", { class: "rank" }, items.map((i) => el("li", {}, el("progress", { max: top, value: i.count, "aria-hidden": "true" }), el("span", {}, names[i.name] || i.name), el("b", {}, number(i.count)))));
  };
  const newest = await latest(), upcoming = await nextMeetings();
  return [
    el("div", { class: "admin__top" }, el("h1", {}, "Overview"), range),
    ...notices(),
    el("dl", { class: "stats" },
      stat("Total visitors", data.visitors), stat("Unique visitors", data.unique_visitors), stat("Page views", data.page_views),
      stat("Enquiries", data.enquiries), stat("Conversations", data.conversations), stat("Enquiries from chat", data.chat_enquiries)),
    el("section", { class: "box" }, el("h2", {}, "Page views per day"),
      data.page_views ? chart(data.by_day) : blank("No visits recorded in this period", "Visits appear here as soon as someone opens the published website."),
      el("p", { class: "hint" }, "Total visitors counts a person once per day. Unique visitors counts a person once per month. Visitors who ask not to be tracked are not counted. Days are in UTC.")),
    el("div", { class: "panels" },
      panel("Most visited pages", rank(data.pages, { "/": "Homepage" })),
      panel("Visitor actions", rank(data.events, EVENTS)),
      panel("Where visitors came from", rank(data.referrers)),
      panel("Devices, by page views", rank(data.devices, DEVICES))),
    el("div", { class: "panels" }, el("section", { class: "box" },
      el("h2", {}, "Recent activity"),
      data.recent.length ? el("div", { class: "scroll scroll--tall", tabindex: "0", role: "region", "aria-label": "Recent activity" }, el("table", { class: "table" },
        el("thead", {}, el("tr", {}, ["Time", "Action", "Page"].map((h) => el("th", { scope: "col" }, h)))),
        el("tbody", {}, data.recent.map((r) => el("tr", {}, el("td", {}, when(r.created_at)), el("td", {}, EVENTS[r.event] || r.event, r.label ? el("small", {}, r.label) : null), el("td", {}, r.path, el("small", {}, DEVICES[r.device])))))))
        : blank("No activity yet", "")),
      panel("Latest enquiries", newest)),
    el("div", { class: "panels" }, panel("Next meetings", upcoming)),
  ];
}
// What the team has to know while automatic emails are off, or an account has only a password
let protectedAccount = null; // whether this account has a second sign-in step; null: not known yet
function notices() {
  return [
    servicesKnown?.email ? null : el("p", { class: "box notice" }, el("strong", {}, "Email integration is pending. "),
      "The website sends no emails, neither to customers nor to you, because LazyBox has no official sending address yet. New enquiries and meetings appear only here, so check this dashboard regularly and answer from your own email account."),
    protectedAccount === false ? el("p", { class: "box notice" }, el("strong", {}, "Your account is protected by a password only. "), el("a", { href: "#account" }, "Set up a second sign-in step"), ".") : null,
  ].filter(Boolean);
}
async function latest() {
  const { data } = await api("enquiries?select=id,full_name,service,status,created_at&order=created_at.desc&limit=6");
  if (!data.length) return blank("No enquiries yet", "New enquiries from the form and the assistant appear here.");
  return el("table", { class: "table" }, el("thead", {}, el("tr", {}, ["From", "Status"].map((h) => el("th", { scope: "col" }, h)))),
    el("tbody", {}, data.map((q) => el("tr", {}, el("td", {}, el("a", { href: `#enquiries/${q.id}` }, q.full_name), el("small", {}, `${q.service}, ${when(q.created_at)}`)), el("td", {}, tag(q.status, STATUSES))))));
}

// One bar per day, with the exact numbers on hover, with the arrow keys, and in a table
function chart(rows) {
  const holder = el("div");
  let drawn = 0;
  new ResizeObserver(() => {
    const width = Math.round(holder.clientWidth);
    if (width && width !== drawn) requestAnimationFrame(() => holder.replaceChildren(plot(rows, (drawn = width))));
  }).observe(holder);
  return el("div", {}, holder, el("details", {}, el("summary", {}, "Show as a table"),
    el("div", { class: "scroll", tabindex: "0", role: "region", "aria-label": "Page views table" }, el("table", { class: "table" },
      el("thead", {}, el("tr", {}, ["Day", "Page views", "Visitors"].map((h) => el("th", { scope: "col" }, h)))),
      el("tbody", {}, [...rows].reverse().map((r) => el("tr", {}, el("td", {}, dayName(r.day)), el("td", {}, number(r.views)), el("td", {}, number(r.visitors)))))))));
}
function plot(rows, W) {
  const H = 230, left = 44, bottom = 28, top = 12;
  const peak = Math.max(...rows.map((r) => r.views), 1);
  const unit = 10 ** Math.floor(Math.log10(peak));
  const max = [1, 2, 4, 5, 10].map((m) => m * unit).find((m) => m >= peak);
  const y = (v) => top + (H - top - bottom) * (1 - v / max);
  const slot = (W - left) / rows.length;
  const width = Math.min(24, Math.max(1.5, slot - 2));
  const tip = el("div", { class: "chart__tip", hidden: true });
  const picture = svg("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": `Page views per day. Highest: ${number(peak)}. The table below has every number.` });
  const ticks = max >= 2 && Number.isInteger(max / 2) ? [0, max / 2, max] : [0, max];
  ticks.forEach((v) => picture.append(svg("line", { class: "grid", x1: left, x2: W, y1: y(v), y2: y(v) }), svg("text", { x: left - 8, y: y(v) + 4, "text-anchor": "end" }, number(v))));
  const every = Math.ceil(rows.length / Math.max(2, Math.min(8, Math.floor((W - left) / 70))));
  const hits = rows.map((r, i) => {
    const x = left + slot * i + slot / 2, h = y(0) - y(r.views), round = Math.min(4, width / 2, h);
    if (r.views) picture.append(svg("path", { class: "bar", d: `M${x - width / 2} ${y(0)}V${y(r.views) + round}Q${x - width / 2} ${y(r.views)} ${x - width / 2 + round} ${y(r.views)}H${x + width / 2 - round}Q${x + width / 2} ${y(r.views)} ${x + width / 2} ${y(r.views) + round}V${y(0)}Z` }));
    if (i % every === 0) picture.append(svg("text", { x, y: H - 8, "text-anchor": i === 0 && rows.length > 20 ? "start" : "middle" }, dayName(r.day)));
    const hit = svg("rect", { class: "day", x: left + slot * i, y: top, width: slot, height: H - top - bottom });
    picture.append(hit);
    return hit;
  });
  let on = -1;
  function show(i) {
    hits[on]?.classList.remove("is-on");
    on = i;
    tip.hidden = i < 0;
    if (i < 0) return;
    hits[i].classList.add("is-on");
    tip.replaceChildren(el("b", {}, dayName(rows[i].day)), `${number(rows[i].views)} page views, ${number(rows[i].visitors)} visitors`);
    const at = ((left + slot * (i + 0.5)) / W) * box.clientWidth, half = tip.offsetWidth / 2;
    tip.style.left = `${Math.min(box.clientWidth - half, Math.max(half, at))}px`;
  }
  const box = el("div", { class: "chart", tabindex: "0", role: "group", "aria-label": "Page views per day. Use the left and right arrow keys to read each day." }, picture, tip);
  hits.forEach((h, i) => h.addEventListener("pointerenter", () => show(i)));
  box.addEventListener("pointerleave", () => show(-1));
  box.addEventListener("blur", () => show(-1));
  box.addEventListener("keydown", (e) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    show(on < 0 ? (step > 0 ? 0 : rows.length - 1) : Math.max(0, Math.min(rows.length - 1, on + step)));
  });
  return box;
}

// ---------- Lists ----------
const lists = { enquiries: { page: 0, status: "", source: "", search: "" }, conversations: { page: 0, status: "" } };

const choose = (state, key, label, options) => el("select", { "aria-label": label, onchange: (e) => { state[key] = e.target.value; state.page = 0; route(); } },
  el("option", { value: "" }, label), Object.entries(options).map(([v, t]) => el("option", { value: v, selected: state[key] === v }, t)));

function pager(state, total, [back, forward] = ["Newer", "Older"]) {
  const pages = Math.max(1, Math.ceil(total / PAGE));
  const go = (by) => () => { state.page += by; route(); };
  return el("div", { class: "pager" }, el("span", {}, `${number(total)} in total, page ${state.page + 1} of ${pages}`),
    el("div", {}, el("button", { type: "button", class: "btn btn--outline btn--sm", disabled: state.page === 0, onclick: go(-1) }, back),
      el("button", { type: "button", class: "btn btn--outline btn--sm", disabled: state.page + 1 >= pages, onclick: go(1) }, forward)));
}
const counted = (path, state) => api(`${path}&order=${path.startsWith("enq") ? "created_at" : "last_message_at"}.desc&limit=${PAGE}&offset=${state.page * PAGE}`, { headers: { Prefer: "count=exact" } });

async function enquiries() {
  const s = lists.enquiries;
  let query = "enquiries?select=id,full_name,email,company,service,budget,timeline,source,status,created_at";
  if (s.status) query += `&status=eq.${s.status}`;
  if (s.source) query += `&source=eq.${s.source}`;
  if (s.search) {
    const words = `"*${s.search.replace(/[\\"]/g, "\\$&").replace(/[%*]/g, "")}*"`;
    query += `&or=${encodeURIComponent(`(${["full_name", "email", "company", "service", "description"].map((c) => `${c}.ilike.${words}`).join(",")})`)}`;
  }
  const { data, total } = await counted(query, s);
  const search = el("input", { type: "search", placeholder: "Search enquiries", "aria-label": "Search enquiries", value: s.search, maxlength: "80" });
  const filtered = s.status || s.source || s.search;
  return [
    el("div", { class: "admin__top" }, el("h1", {}, "Enquiries"),
      el("form", { class: "admin__filters", role: "search", onsubmit: (e) => { e.preventDefault(); s.search = search.value.trim(); s.page = 0; route(); } },
        choose(s, "status", "Any status", STATUSES), choose(s, "source", "Form and chat", { form: "Form", chat: "Chat" }), search, el("button", { class: "btn btn--primary btn--sm" }, "Search"))),
    el("section", { class: "box" }, data.length ? el("table", { class: "table table--rows" },
      el("thead", {}, el("tr", {}, ["From", "Project", "Budget and timing", "Received", "Status"].map((h) => el("th", { scope: "col" }, h)))),
      el("tbody", {}, data.map((q) => el("tr", {},
        el("td", {}, el("a", { href: `#enquiries/${q.id}` }, q.full_name), el("small", {}, q.company || q.email)),
        el("td", {}, q.service, el("small", {}, q.source === "chat" ? "From the assistant" : "From the form")),
        el("td", {}, q.budget || "Not stated", el("small", {}, q.timeline || "")),
        el("td", {}, when(q.created_at)), el("td", {}, tag(q.status, STATUSES))))))
      : filtered ? blank("Nothing matches", "Try other filters or search words.") : blank("No enquiries yet", "New enquiries from the form and the assistant appear here."),
      data.length || s.page ? pager(s, total) : null),
  ];
}

async function enquiry(id) {
  if (!isId(id)) missing();
  const [{ data: found }, { data: notes }] = await Promise.all([
    api(`enquiries?id=eq.${id}&select=*`), api(`enquiry_notes?enquiry_id=eq.${id}&select=id,body,created_at&order=id.asc`)]);
  const q = found[0] || missing();
  const link = (href, text) => el("a", { href, target: "_blank", rel: "noopener noreferrer" }, text);

  const message = el("p", { class: "admin__message", role: "status" });
  const report = (text, failed) => { message.textContent = text; message.classList.toggle("is-ok", !failed); };
  let saved = q.status;
  const status = el("select", { id: "status", onchange: () => attempt(async () => {
    message.textContent = "";
    const { data } = await api(`enquiries?id=eq.${id}&select=status`, { method: "PATCH", headers: { Prefer: "return=representation" }, body: JSON.stringify({ status: status.value }) });
    if (!data.length) missing();
    saved = data[0].status;
    report("Status saved.");
  }, (problem) => { status.value = saved; report(`${problem} The status was not changed.`, true); }) },
    Object.entries(STATUSES).map(([v, t]) => el("option", { value: v, selected: v === q.status }, t)));

  const reference = q.id.slice(0, 8).toUpperCase(), prices = q.estimate;
  const total = (monthly) => (prices?.items || []).filter((i) => i.monthly === monthly).reduce((s, i) => s + i.price, 0);
  return [
    el("p", {}, el("a", { href: "#enquiries" }, "All enquiries")),
    el("div", { class: "admin__top" }, el("h1", {}, q.full_name), el("span", {}, when(q.created_at))),
    el("div", { class: "detail" },
      el("div", {},
        el("section", { class: "box" }, el("h2", {}, "Project description"), el("p", { class: "words" }, q.description)),
        el("section", { class: "box" }, el("h2", {}, "Details"), facts([
          ["Email", link(`mailto:${encodeURIComponent(q.email).replace("%40", "@")}`, q.email)], ["WhatsApp", q.whatsapp && link(`https://wa.me/${q.whatsapp.replace(/\D/g, "")}`, q.whatsapp)], ["Company", q.company], ["Service", q.service], ["Platform", q.platform],
          ["Budget", q.budget], ["Timing", q.timeline], ["Website", q.website_url && /^https?:\/\//i.test(q.website_url) ? link(q.website_url, q.website_url) : null]])),
        prices ? el("section", { class: "box" }, el("h2", {}, "Prices when this arrived"), prices.items.length ? el("table", { class: "table" },
          el("thead", {}, el("tr", {}, ["Chosen on the pricing page", "Normal", prices.items.some((i) => i.price < i.normal) ? "With the offer" : "Price"].map((h) => el("th", { scope: "col" }, h)))),
          el("tbody", {}, prices.items.map((i) => el("tr", {}, el("td", {}, i.name, i.monthly ? el("small", {}, "a month") : null), el("td", {}, `${i.from ? "from " : ""}${money(i.normal)}`), el("td", {}, `${i.from ? "from " : ""}${money(i.price)}`))),
            el("tr", {}, el("td", {}, el("b", {}, "Starting estimate")), el("td"), el("td", {}, el("b", {}, money(total(false))), total(true) ? el("small", {}, `plus ${money(total(true))} a month`) : null)))) : null,
          el("p", { class: "hint" }, prices.offer ? `“${prices.offer.title}” (${prices.offer.percent}% off) was running when this enquiry arrived. It doesn't lower the optional add-ons. ` : "No offer was running when this enquiry arrived. ", "Worked out by the server from the price list, not from what the visitor's browser sent. It is a starting point for your quote, not a promise.")) : null,
        q.chat_brief ? el("section", { class: "box" }, el("h2", {}, "Collected by the assistant"), facts(Object.entries(BRIEF).map(([k, t]) => [t, q.chat_brief[k]]))) : null),
      el("div", {},
        replyBox("Reply to Customer", q.email, `Your LazyBox enquiry (reference ${reference})`,
          [hello(q.full_name), `Thank you for your enquiry about ${q.service === "Not sure yet" || q.service === "Something else" ? "your project" : q.service.toLowerCase()} (reference ${reference}). I'm writing from the LazyBox team.`, "[Write your answer here]", "Kind regards,\nThe LazyBox team"], "Afterwards, set the status below to “Contacted”."),
        el("section", { class: "box" }, el("div", { class: "field" }, el("label", { for: "status" }, "Status"), status), message,
          el("p", { class: "hint" }, q.source === "chat" ? "Sent from the assistant. " : "Sent with the enquiry form.", q.conversation_id ? el("a", { href: `#conversations/${q.conversation_id}` }, "Read the conversation") : null)),
        notesBox("enquiry_notes", "enquiry_id", id, notes))),
  ];
}

async function conversations() {
  const s = lists.conversations;
  const { data, total } = await counted(`conversations?select=id,status,brief,message_count,started_at,last_message_at,enquiries(id)${s.status ? `&status=eq.${s.status}` : ""}`, s);
  return [
    el("div", { class: "admin__top" }, el("h1", {}, "Conversations"), choose(s, "status", "Any status", CHAT_STATUSES)),
    el("section", { class: "box" }, data.length ? el("table", { class: "table table--rows" },
      el("thead", {}, el("tr", {}, ["Conversation", "Messages", "Started", "Last message", "Status"].map((h) => el("th", { scope: "col" }, h)))),
      el("tbody", {}, data.map((c) => el("tr", {},
        el("td", {}, el("a", { href: `#conversations/${c.id}` }, c.brief.business || c.brief.service || "General question"), c.brief.service ? el("small", {}, c.brief.service) : null),
        el("td", {}, `${number(c.message_count)} from the visitor`), el("td", {}, when(c.started_at)), el("td", {}, when(c.last_message_at)), el("td", {}, tag(c.status, CHAT_STATUSES))))))
      : blank(s.status ? "Nothing matches" : "No conversations yet", s.status ? "Try another status." : "Conversations with the assistant appear here."),
      data.length || s.page ? pager(s, total) : null),
  ];
}

async function conversation(id) {
  if (!isId(id)) missing();
  const [{ data: found }, { data: messages }] = await Promise.all([
    api(`conversations?id=eq.${id}&select=id,status,brief,page,message_count,started_at,last_message_at,enquiries(id)`),
    api(`conversation_messages?conversation_id=eq.${id}&select=role,content,created_at&order=id.asc`)]);
  const c = found[0] || missing();
  const sent = [c.enquiries].flat().filter(Boolean)[0]; // one or none
  const brief = Object.entries(BRIEF).map(([k, t]) => [t, c.brief[k]]).filter(([, v]) => v);
  return [
    el("p", {}, el("a", { href: "#conversations" }, "All conversations")),
    el("div", { class: "admin__top" }, el("h1", {}, c.brief.business || "Conversation"), tag(c.status, CHAT_STATUSES)),
    el("div", { class: "detail" },
      el("section", { class: "box" }, el("h2", {}, "Messages"), el("div", { class: "talk" },
        messages.map((m) => el("p", { class: `msg msg--${m.role === "visitor" ? "me" : "bot"}`, dir: "auto", title: when(m.created_at) }, el("span", { class: "sr-only" }, m.role === "visitor" ? "Visitor: " : "Assistant: "), m.content)))),
      el("div", {},
        el("section", { class: "box" }, el("h2", {}, "About this conversation"), facts([["Started", when(c.started_at)], ["Last message", when(c.last_message_at)], ["Started on", c.page],
          ["Enquiry", sent ? el("a", { href: `#enquiries/${sent.id}` }, "Open the enquiry") : "Not sent"]])),
        el("section", { class: "box" }, el("h2", {}, "Project answers"), brief.length ? facts(brief) : blank("Nothing collected", "The visitor didn't describe a project.")))),
  ];
}

// ---------- Meetings ----------
// Times are shown in the team's time zone, which is set under Availability.
let teamZone = "UTC";
const inZone = (iso, zone, options = { weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) =>
  new Intl.DateTimeFormat("en-GB", { ...options, timeZone: zone }).format(new Date(iso));
const meetingTime = (iso) => inZone(iso, teamZone);
const place = (zone) => zone.replaceAll("_", " ");
// "2027-01-15T09:00" as a clock in the time zone shows it, and back to an exact moment
const wall = (at) => new Intl.DateTimeFormat("sv-SE", { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: teamZone }).format(new Date(at)).replace(" ", "T");
function moment(text) {
  const target = Date.parse(`${text}Z`);
  let at = target;
  for (let i = 0; i < 2; i++) at += target - Date.parse(`${wall(at)}Z`);
  return new Date(at).toISOString();
}
async function loadSettings() {
  const { data } = await api("meeting_settings?select=*");
  teamZone = data[0].time_zone;
  return data[0];
}

const CALL_PROBLEMS = {
  time_blocked: "This time is blocked under Availability. Tick the box to use it anyway.",
  calendar_busy: "Your Google Calendar already has something at this time. Choose another time, or tick the box to use it anyway.",
  calendar_unknown: "Google Calendar couldn't be checked, so this time may already be taken there. Look at your calendar, then tick the box to go on.",
  not_possible: "This isn't possible any more. Reload the page to see the current state.", slot_taken: "Another meeting is already booked at that time.",
  invalid_link: "Enter a full link that starts with https://", invalid_time: "Enter a date and a time.", calendar_failed: "Google Calendar still didn't accept the change. It stays marked, and the scheduled job tries again.",
  calendar_off: "Google Calendar isn't set up.",
  too_many_requests: "Too many requests. Wait a while and try again.", too_long: "The text is too long.",
};
// Changes that also touch the calendar or send an email go through the server function
async function call(action, body = {}, retried = false) {
  const token = await freshToken(retried);
  const response = await fetch(`${API}/functions/v1/meetings-admin`, {
    method: "POST", headers: { "Content-Type": "application/json", apikey: supabaseKey, Authorization: `Bearer ${token}` },
    body: JSON.stringify({ action, ...body }), signal: AbortSignal.timeout(60000),
  });
  const data = await response.json().catch(() => ({}));
  if (response.status === 401) {
    if (retried) throw new SignedOut();
    return call(action, body, true);
  }
  if (!response.ok) throw Object.assign(new Error("call failed"), { status: response.status, code: data.error });
  return data;
}

// Which optional services are set up, or null when the server functions don't answer
async function servicesOn(again) {
  if (again || !servicesKnown) servicesKnown = await call("status").catch((error) => { if (error instanceof SignedOut) throw error; return null; });
  return servicesKnown;
}
// Things a person should look at: the calendar differs from the booking, or an email never went out
function troubles(m) {
  const late = Date.now() - Date.parse(m.updated_at) > 10 * 60000;
  return [
    m.calendar_status === "failed" || (m.calendar_status === "waiting" && servicesKnown?.google && late) ? "Google Calendar not up to date" : "",
    m.meeting_emails.some((e) => e.status === "failed") ? "An email could not be sent" : "",
    m.meeting_emails.some((e) => e.status === "waiting" && e.error) ? "An email is waiting for another try" : "",
  ].filter(Boolean).join(". ");
}
const MEETING_COLUMNS = "id,full_name,starts_at,status,updated_at,calendar_status,meeting_types(name),meeting_emails(status,error),failed:meeting_emails(status)";

async function nextMeetings() {
  await Promise.all([loadSettings(), servicesOn()]);
  const { data } = await api(`meetings?select=${MEETING_COLUMNS}&status=in.(pending,confirmed)&ends_at=gte.${new Date().toISOString()}&order=starts_at&limit=6`);
  return data.length ? meetingTable(data) : blank("No upcoming meetings", "Meetings booked on the website appear here.");
}
const meetingTable = (rows) => el("table", { class: "table table--rows" },
  el("thead", {}, el("tr", {}, ["With", `When (${place(teamZone)} time)`, "Status"].map((h) => el("th", { scope: "col" }, h)))),
  el("tbody", {}, rows.map((m) => el("tr", {}, el("td", {}, el("a", { href: `#meetings/${m.id}` }, m.full_name), el("small", {}, m.meeting_types.name)),
    el("td", {}, meetingTime(m.starts_at)), el("td", {}, tag(m.status, MEETING_STATUSES), troubles(m) ? el("small", { class: "trouble" }, troubles(m)) : null)))));

const MEETING_VIEWS = {
  upcoming: ["Upcoming", (now) => `status=in.(pending,confirmed)&ends_at=gte.${now}&order=starts_at.asc`],
  approval: ["Needs approval", (now) => `status=eq.pending&ends_at=gte.${now}&order=starts_at.asc`],
  past: ["Past", (now) => `ends_at=lt.${now}&order=starts_at.desc`],
  trouble: ["Needs attention", () => "or=(calendar_status.eq.failed,failed.not.is.null)&failed.status=eq.failed&order=starts_at.desc"],
  off: ["Cancelled or declined", () => "status=in.(cancelled,rejected)&order=starts_at.desc"],
  all: ["All meetings", () => "order=starts_at.desc"],
};
const meetingList = { page: 0, view: "upcoming" };
async function meetings() {
  const s = meetingList;
  await Promise.all([loadSettings(), servicesOn()]);
  const [{ data, total }, { total: hours }] = await Promise.all([
    api(`meetings?select=${MEETING_COLUMNS}&${MEETING_VIEWS[s.view][1](new Date().toISOString())}&limit=${PAGE}&offset=${s.page * PAGE}`, { headers: { Prefer: "count=exact" } }),
    api("meeting_hours?select=id&limit=1", { headers: { Prefer: "count=exact" } })]);
  return [
    el("div", { class: "admin__top" }, el("h1", {}, "Meetings"), el("div", { class: "admin__filters" },
      el("select", { "aria-label": "Show", onchange: (e) => { s.view = e.target.value; s.page = 0; route(); } }, Object.entries(MEETING_VIEWS).map(([v, [name]]) => el("option", { value: v, selected: v === s.view }, name))),
      el("a", { class: "btn btn--primary btn--sm", href: "#availability" }, "Availability and setup"))),
    hours ? null : el("p", { class: "box notice" }, el("strong", {}, "Nobody can book yet. "), "Add your weekly hours under Availability and setup."),
    el("section", { class: "box" }, data.length ? meetingTable(data) : blank("No meetings here", s.view === "upcoming" ? "New bookings from the website appear here." : "Choose another list above."),
      data.length || s.page ? pager(s, total, ["Previous", "Next"]) : null),
  ].filter(Boolean);
}

const EMAIL_KINDS = { received: "Request received", confirmed: "Confirmation", rejected: "Declined", rescheduled: "New time", cancelled: "Cancellation", reminder: "Reminder", team: "Message to the team" };
const EMAIL_STATES = { waiting: "Waiting", sending: "Sending", sent: "Accepted by the email service", failed: "Failed", dropped: "Not needed or too late" };
let flash = ""; // what the last change did, shown after the page reloads

async function meeting(id) {
  if (!isId(id)) missing();
  await loadSettings();
  const [{ data: found }, { data: notes }, { data: emails }, services] = await Promise.all([
    api(`meetings?id=eq.${id}&select=*,meeting_types(name)`), api(`meeting_notes?meeting_id=eq.${id}&select=id,body,created_at&order=id.asc`),
    api(`meeting_emails?meeting_id=eq.${id}&select=kind,status,send_after,sent_at,error&order=id.asc`), servicesOn()]);
  const m = found[0] || missing();
  const open = m.status === "pending" || m.status === "confirmed", started = Date.parse(m.starts_at) <= Date.now(), minutes = (Date.parse(m.ends_at) - Date.parse(m.starts_at)) / 60000;
  const link = (href, text) => el("a", { href, target: "_blank", rel: "noopener noreferrer" }, text);
  const done = el("p", { class: "admin__message is-ok", role: "status" }, flash);
  flash = "";
  // The customer's current private link, to send by hand
  const customer = open && services ? (await call("customer_link", { id }).catch((error) => { if (error instanceof SignedOut) throw error; return {}; })).url : null;
  const news = { pending: "we received your request for this meeting and will confirm it soon", confirmed: "your meeting with LazyBox is confirmed", completed: "thank you for meeting with us", cancelled: "your meeting with LazyBox is cancelled", rejected: "we're sorry, but we can't take the meeting you asked for" }[m.status];
  const letter = [hello(m.full_name), `${news[0].toUpperCase()}${news.slice(1)}.`, `${m.meeting_types.name}\n${inZone(m.starts_at, m.time_zone)} (${place(m.time_zone)} time)`,
    ...(m.status === "confirmed" && m.meeting_link ? [`Join here: ${m.meeting_link}`] : []), ...(m.status === "confirmed" && m.fee ? [`Agreed fee: ${m.fee}`] : []),
    ...(customer ? [`See, move or cancel the meeting with this private link. Links you got before may no longer work:\n${customer}`] : []), "Kind regards,\nThe LazyBox team"];

  // Each action opens to a short form, so nothing happens by a single wrong click
  let n = 0;
  const field = (label, input) => { input.id = `act-${++n}`; return el("div", { class: "field" }, el("label", { for: input.id }, label), input); };
  const note = (label = "Message to the visitor (optional)") => field(label, el("textarea", { name: "message", rows: "3", maxlength: "1000" }));
  function act(title, button, action, fields, isOpen = false) {
    const message = el("p", { class: "admin__message", role: "status" });
    return el("details", { class: "act", open: isOpen }, el("summary", {}, title), el("form", { onsubmit: async (e) => {
      e.preventDefault();
      const go = e.target.querySelector("button"), data = Object.fromEntries(new FormData(e.target));
      if (go.disabled) return;
      go.disabled = true;
      message.textContent = "";
      await attempt(async () => {
        if (data.starts_at) data.starts_at = moment(data.starts_at);
        if (data.force) data.force = true; // a ticked "use it anyway"
        const answer = await call(action, { id, ...data });
        flash = action === "complete" ? "Saved." : action === "sync" && answer.emailed === null ? "The calendar is up to date." : answer.emailed ? "Saved. The email service accepted an email to the visitor." : `Saved. No email was sent, so please tell the visitor yourself with “Email the customer” below.${["reschedule", "cancel", "reject"].includes(action) ? " Their old private link no longer works." : ""}`;
        await route();
      }, (problem, error) => {
        // Offer "anyway" only after the clash was explained
        if (["time_blocked", "calendar_busy", "calendar_unknown"].includes(error?.code) && !e.target.elements.force) go.before(el("label", { class: "check" }, el("input", { type: "checkbox", name: "force", value: "yes" }), el("span", {}, "Use this time anyway")));
        message.textContent = CALL_PROBLEMS[error?.code] || `${problem} ${error?.status < 500 ? "Nothing was changed." : "Reload the page to see whether it was saved."}`;
      });
      go.disabled = false;
    } }, fields, el("button", { class: "btn btn--primary btn--sm" }, button), message));
  }
  const actions = [
    m.status === "pending" && !started && act("Approve", "Approve meeting", "confirm", [field("Agreed fee (leave empty if free)", el("input", { name: "fee", type: "text", maxlength: "200" })), note()], true),
    m.status === "confirmed" && started && act("Mark as completed", "Mark as completed", "complete", [], true),
    open && act("Move to another time", "Save new time", "reschedule", [
      field(`New time (${place(teamZone)})`, el("input", { name: "starts_at", type: "datetime-local", required: true, value: wall(m.starts_at) })),
      field("Length in minutes", el("input", { name: "minutes", type: "number", min: "10", max: "180", step: "5", required: true, value: minutes })), note(),
      el("p", { class: "hint" }, services?.google ? "You can also choose a time outside the weekly hours. If your Google Calendar or a blocked time is in the way, you are asked first." : "You can also choose a time outside the weekly hours. Google Calendar isn't connected, so check your own calendar.")]),
    m.status === "confirmed" && !started && act(m.meeting_link ? "Change the joining link" : "Add a joining link", services?.email ? "Save and email it" : "Save", "link", [field("Link", el("input", { name: "link", type: "url", required: true, maxlength: "500", placeholder: "https://", value: m.meeting_link }))], !m.meeting_link),
    m.status === "confirmed" && !started && services?.email && act("Send the details again", "Send email", "send", []),
    ["waiting", "failed"].includes(m.calendar_status) && services?.google && act("Update Google Calendar", "Try again", "sync", [], true),
    m.status === "pending" && act("Decline", "Decline request", "reject", [note()]),
    open && act("Cancel", "Cancel meeting", "cancel", [note()]),
  ].filter(Boolean);

  return [
    el("p", {}, el("a", { href: "#meetings" }, "All meetings")),
    el("div", { class: "admin__top" }, el("h1", {}, m.full_name), tag(m.status, MEETING_STATUSES)),
    m.calendar_checked || !open ? null : el("p", { class: "box notice" }, el("strong", {}, "Please check your calendar. "), "Google Calendar couldn't be reached when this was booked."),
    el("div", { class: "detail" },
      el("div", {},
        el("section", { class: "box" }, el("h2", {}, "What they want to discuss"), el("p", { class: "words" }, m.topic)),
        el("section", { class: "box" }, el("h2", {}, "Details"), facts([
          ["Meeting", `${m.meeting_types.name}, ${minutes} minutes`], ["Our time", `${meetingTime(m.starts_at)} (${place(teamZone)})`],
          ["Visitor's time", `${inZone(m.starts_at, m.time_zone)} (${place(m.time_zone)})`],
          ["Email", link(`mailto:${encodeURIComponent(m.email).replace("%40", "@")}`, m.email)],
          ["WhatsApp", m.whatsapp && link(`https://wa.me/${m.whatsapp.replace(/\D/g, "")}`, m.whatsapp)], ["Fee", m.fee],
          ["Joining link", m.meeting_link && /^https:\/\//i.test(m.meeting_link) ? link(m.meeting_link, m.meeting_link) : null],
          ["Google Calendar", { none: "Not in the calendar", synced: "Up to date", waiting: services?.google ? "Not up to date yet" : "Not in the calendar", failed: "Not up to date: the last try failed. The scheduled job tries again." }[m.calendar_status]], ["Booked", when(m.created_at)]])),
        el("section", { class: "box" }, el("h2", {}, "Emails"), emails.length ? el("table", { class: "table table--rows" },
          el("thead", {}, el("tr", {}, ["Email", "Status", "Time"].map((h) => el("th", { scope: "col" }, h)))),
          el("tbody", {}, emails.map((e) => el("tr", {}, el("td", {}, EMAIL_KINDS[e.kind]), el("td", {}, e.status === "waiting" && !services?.email ? "Not sent: email is off" : EMAIL_STATES[e.status], e.error && e.error !== "no_team_address" ? el("small", {}, e.error) : null),
            el("td", {}, e.sent_at ? when(e.sent_at) : e.status === "waiting" && services?.email ? `From ${when(e.send_after)}` : ""))))) : blank("No emails", ""),
          el("p", { class: "hint" }, services?.email ? "“Accepted” doesn't mean delivered. Wrong addresses, bounces and spam filters show up only in your Resend account." : "Automatic emails are off until LazyBox has its own email address. Tell the customer yourself."))),
      el("div", {}, el("section", { class: "box" }, el("h2", {}, "Actions"), done, actions.length ? actions : el("p", { class: "hint" }, "This meeting is closed.")),
        replyBox("Email the customer", m.email, `Your meeting with LazyBox${m.status === "cancelled" ? " is cancelled" : ""}`, letter, customer ? "The draft includes their private link, so send it only to them." : ""),
        notesBox("meeting_notes", "meeting_id", id, notes))),
  ].filter(Boolean);
}

// ---------- Availability and setup ----------
const WEEK = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
async function availability() {
  const settings = await loadSettings();
  const now = new Date().toISOString();
  const [{ data: hours }, { data: blocks }, { data: types }, services] = await Promise.all([
    api("meeting_hours?select=*&order=weekday,opens"), api(`meeting_blocks?select=*&ends_at=gte.${now}&order=starts_at`), api("meeting_types?select=*&order=position"), servicesOn(true)]);
  const message = el("p", { class: "admin__message", role: "status" }, flash);
  message.classList.add("is-ok");
  flash = "";
  // Saves straight to the database, whose rules check the values again
  const save = (work, failed = "Check the values and try again.") => async (e) => {
    e.preventDefault();
    const button = e.target.querySelector?.("button") || e.target;
    button.disabled = true;
    await attempt(async () => { await work(e.target); flash = "Saved."; await route(); }, (problem, error) => {
      message.classList.remove("is-ok");
      message.textContent = [400, 409].includes(error?.status) ? failed : `${problem} Nothing was changed.`;
      message.scrollIntoView({ block: "center" });
    });
    button.disabled = false;
  };
  const patch = (path, body) => api(path, { method: "PATCH", body: JSON.stringify(body) });
  const post = (path, body) => api(path, { method: "POST", body: JSON.stringify(body) });
  const remove = (path, name) => el("button", { type: "button", class: "btn btn--outline btn--sm", "aria-label": `Remove ${name}`, onclick: save(() => api(path, { method: "DELETE" })) }, "Remove");
  let n = 0;
  const field = (label, input) => { input.id = `set-${++n}`; return el("div", { class: "field" }, el("label", { for: input.id }, label), input); };
  const check = (label, name, on) => el("label", { class: "check" }, el("input", { type: "checkbox", name, checked: on }), el("span", {}, label));
  const amount = (name, value, min, max) => el("input", { name, type: "number", min, max, required: true, value });

  // What works and what still needs setting up
  const recent = settings.last_job_run && Date.now() - Date.parse(settings.last_job_run) < 30 * 60000;
  const line = (good, name, text) => el("li", { class: good ? "is-on" : "" }, el("b", {}, name), el("span", { class: "setup__state" }, good ? "On" : "Not set up"), el("span", {}, text));
  const answer = el("p", { class: "admin__message is-ok", role: "status" });
  const test = el("button", { type: "button", class: "btn btn--outline btn--sm", onclick: async () => {
    test.disabled = true;
    answer.textContent = "Testing…";
    const word = (r) => ({ ok: "works", off: "not set up" }[r] || `problem: ${r}`);
    await attempt(async () => { const r = await call("test"); answer.textContent = `Google Calendar: ${word(r.google)}. Email: ${word(r.email)}${r.email === "ok" ? `, a test was sent to ${session.email}` : ""}.`; }, (p, error) => (answer.textContent = CALL_PROBLEMS[error?.code] || p));
    test.disabled = false;
  } }, "Test Google and email");
  const zones = typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : [];

  return [
    el("p", {}, el("a", { href: "#meetings" }, "All meetings")),
    el("div", { class: "admin__top" }, el("h1", {}, "Availability and setup")),
    message,
    el("section", { class: "box" }, el("h2", {}, "Setup"),
      services ? null : el("p", { class: "notice" }, el("strong", {}, "The booking functions don't answer. "), "Deploy meetings, meetings-admin and meeting-jobs. The README has the steps."),
      el("ul", { class: "setup" },
        line(hours.length && settings.accepting, "Bookings", !hours.length ? "Add weekly hours below. Until then nobody can book." : settings.accepting ? "Visitors can book the free times." : "Paused in the settings below."),
        services && line(services.google, "Google Calendar and Meet", services.google ? "Busy times are hidden and meetings get a Meet link." : "Without it, bookings work, but your calendar isn't checked and you add joining links yourself."),
        services && line(services.email, "Emails to visitors", services.email ? "Visitors get confirmations and changes by email." : "Pending: LazyBox needs its own address first. Visitors see the confirmation and their private link on the website."),
        services && line(services.team_email, "Emails to the team", services.team_email ? "The team hears about new and changed bookings." : "Without it, check this dashboard for new bookings."),
        services && line(services.reminders && recent, "Reminders and retries", recent ? `Last run: ${when(settings.last_job_run)}.` : settings.last_job_run ? `The scheduled job last ran ${when(settings.last_job_run)}. It should run every five minutes.` : "The scheduled job has never run, so no reminders are sent.")),
      services && el("div", {}, test, answer), el("p", { class: "hint" }, "“On” means the settings are there. Use the test to see whether they work. The README explains how to set up each service.")),
    el("div", { class: "panels" },
      el("section", { class: "box" }, el("h2", {}, "Weekly hours"), el("p", { class: "hint hint--top" }, `Clock times in ${place(teamZone)}. You can add several periods for one day.`),
        hours.length ? el("ul", { class: "rows" }, hours.map((h) => el("li", {}, el("span", {}, el("b", {}, WEEK[h.weekday]), ` ${h.opens.slice(0, 5)} to ${h.closes.slice(0, 5)}`), remove(`meeting_hours?id=eq.${h.id}`, `${WEEK[h.weekday]} ${h.opens.slice(0, 5)}`)))) : blank("No hours yet", "Add the times when the team can meet."),
        el("form", { class: "inline", onsubmit: save((f) => post("meeting_hours", { weekday: Number(f.weekday.value), opens: f.opens.value, closes: f.closes.value }), "The end must be after the start, and each start can be used once per day.") },
          field("Day", el("select", { name: "weekday" }, [1, 2, 3, 4, 5, 6, 0].map((d) => el("option", { value: d }, WEEK[d])))),
          field("From", el("input", { type: "time", name: "opens", required: true })), field("To", el("input", { type: "time", name: "closes", required: true })),
          el("button", { class: "btn btn--primary btn--sm" }, "Add hours"))),
      el("section", { class: "box" }, el("h2", {}, "Blocked times"), el("p", { class: "hint hint--top" }, "Holidays, travel or anything else. Meetings that are already booked stay booked."),
        blocks.length ? el("ul", { class: "rows" }, blocks.map((b) => el("li", {}, el("span", {}, `${meetingTime(b.starts_at)} to ${meetingTime(b.ends_at)}`, b.reason ? el("small", {}, b.reason) : null), remove(`meeting_blocks?id=eq.${b.id}`, `block from ${meetingTime(b.starts_at)}`)))) : blank("Nothing blocked", ""),
        el("form", { class: "inline", onsubmit: save((f) => post("meeting_blocks", { starts_at: moment(f.starts_at.value), ends_at: moment(f.ends_at.value), reason: f.reason.value.trim() || null }), "The end must be after the start.") },
          field("From", el("input", { type: "datetime-local", name: "starts_at", required: true })), field("To", el("input", { type: "datetime-local", name: "ends_at", required: true })),
          field("Reason (only for the team)", el("input", { type: "text", name: "reason", maxlength: "200" })), el("button", { class: "btn btn--primary btn--sm" }, "Block this time"))),
      el("section", { class: "box" }, el("h2", {}, "Meeting types"), types.map((t) => el("form", { class: "type", onsubmit: save((f) => patch(`meeting_types?id=eq.${t.id}`, { minutes: Number(f.minutes.value), needs_approval: f.needs_approval.checked, active: f.active.checked })) },
        el("h3", {}, t.name), field("Minutes kept free", amount("minutes", t.minutes, 10, 180)), check("We approve each request", "needs_approval", t.needs_approval), check("Can be booked", "active", t.active),
        el("button", { class: "btn btn--outline btn--sm", "aria-label": `Save ${t.name}` }, "Save")))),
      el("section", { class: "box" }, el("h2", {}, "Settings"), el("form", { onsubmit: save((f) => patch("meeting_settings?id=eq.true", { accepting: f.accepting.checked, time_zone: f.time_zone.value,
        min_notice_hours: Number(f.min_notice_hours.value), horizon_days: Number(f.horizon_days.value), buffer_minutes: Number(f.buffer_minutes.value), step_minutes: Number(f.step_minutes.value) })) },
        check("Accept bookings", "accepting", settings.accepting),
        field("Team time zone", el("select", { name: "time_zone" }, [...new Set([teamZone, ...zones])].map((z) => el("option", { value: z, selected: z === teamZone }, place(z))))),
        field("Earliest booking, in hours from now", amount("min_notice_hours", settings.min_notice_hours, 0, 336)), field("Latest booking, in days from now", amount("horizon_days", settings.horizon_days, 1, 60)),
        field("Free minutes between meetings", amount("buffer_minutes", settings.buffer_minutes, 0, 120)),
        field("Offer a start time every", el("select", { name: "step_minutes" }, [10, 15, 20, 30, 60].map((v) => el("option", { value: v, selected: v === settings.step_minutes }, `${v} minutes`)))),
        el("button", { class: "btn btn--primary btn--sm" }, "Save settings")))),
  ].filter(Boolean);
}

// ---------- Promotions ----------
// Read straight from the database; changed only through its functions, which check the values
// again and write the history. The website asks the database which offer runs, so a change here
// reaches it by itself.
const PROMO_STATES = { active: "Active", scheduled: "Scheduled", ended: "Ended", closed: "Closed" };
const PROMO_PROBLEMS = {
  invalid_title: "The title needs 3 to 60 characters.", invalid_message: "The message needs 10 to 240 characters.", invalid_percent: "The discount must be a whole number from 1 to 90.",
  invalid_dates: "The last day must be today or later, and not before the first day.", not_later: "Choose a last day that is later than the current one.",
  promotion_overlap: "Another promotion runs in that period. Close it first, or choose other dates.", promotion_ended: "This promotion has already ended. Reload the page.", promotion_not_found: "This promotion doesn't exist.",
};
const promoState = (p, now = Date.now()) => (p.closed_at ? "closed" : p.ends_at && Date.parse(p.ends_at) <= now ? "ended" : Date.parse(p.starts_at) > now ? "scheduled" : "active");
// Days are days in the team's time zone. An offer runs until the end of its last day.
const dayAfter = (day) => new Date(Date.parse(`${day}T00:00:00Z`) + 86400000).toISOString().slice(0, 10);
const endOf = (day) => (day ? moment(`${dayAfter(day)}T00:00`) : null);
const lastDay = (iso) => (iso ? wall(Date.parse(iso) - 1).slice(0, 10) : "");
const longDate = (iso) => inZone(iso, teamZone, { day: "numeric", month: "long", year: "numeric" });
const today = () => wall(Date.now()).slice(0, 10);

async function promotions() {
  await loadSettings();
  const [{ data: all }, { data: history }] = await Promise.all([api("promotions?select=*&order=starts_at.desc&limit=100"),
    api("promotion_history?select=*,promotions(title)&order=id.desc&limit=100")]);
  const message = el("p", { class: "admin__message is-ok", role: "status" }, flash);
  flash = "";
  let n = 0;
  const field = (label, input, hint) => { input.id = `promo-${++n}`; return el("div", { class: "field" }, el("label", { for: input.id }, label), input, hint ? el("small", { class: "hint" }, hint) : null); };
  const form = (button, name, values, done, fields) => {
    const problem = el("p", { class: "admin__message", role: "alert" });
    return el("form", { onsubmit: async (e) => {
      e.preventDefault();
      const go = e.target.querySelector("button");
      if (go.disabled) return;
      go.disabled = true;
      problem.textContent = "";
      await attempt(async () => {
        const { data } = await api(`rpc/${name}`, { method: "POST", body: JSON.stringify(values(e.target.elements)) });
        if (data.error) return void (problem.textContent = PROMO_PROBLEMS[data.error] || "The promotion was not saved.");
        flash = done;
        await route();
      }, (text) => (problem.textContent = `${text} Reload the page to see whether it was saved.`));
      go.disabled = false;
    } }, ...fields, el("button", { class: "btn btn--primary btn--sm" }, button), problem);
  };
  const LIVE = "The website shows the change within a few seconds. Pages that are already open follow within five minutes.";
  const values = (f) => ({ title: f.title.value, message: f.message.value, percent: f.percent.value,
    starts_at: !f.starts || f.starts.value <= today() ? null : moment(`${f.starts.value}T00:00`), ends_at: endOf(f.ends.value) });
  const fields = (p, started) => [
    field("Title", el("input", { name: "title", type: "text", required: true, minlength: "3", maxlength: "60", value: p?.title })),
    field("Message", el("textarea", { name: "message", rows: "3", required: true, minlength: "10", maxlength: "240" }, p?.message || ""), "If you mention the percentage here, change it together with the discount."),
    field("Discount in percent", el("input", { name: "percent", type: "number", min: "1", max: "90", step: "1", required: true, value: p?.percent })),
    started ? null : field("First day", el("input", { name: "starts", type: "date", min: today(), required: true, value: p && Date.parse(p.starts_at) > Date.now() ? wall(p.starts_at).slice(0, 10) : today() }), "Today means straight away."),
    field("Last day (empty: no end date)", el("input", { name: "ends", type: "date", min: today(), value: p && promoState(p) !== "ended" ? lastDay(p.ends_at) : "" })),
  ].filter(Boolean);
  const fold = (title, ...content) => el("details", { class: "act" }, el("summary", {}, title), ...content);
  const open = all.filter((p) => ["active", "scheduled"].includes(promoState(p))).sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at));
  const period = (p) => `${longDate(p.starts_at)} to ${p.closed_at ? `${longDate(p.closed_at)} (closed)` : p.ends_at ? longDate(Date.parse(p.ends_at) - 1) : "no end date"}`;

  const card = (p) => {
    const state = promoState(p), started = state === "active";
    const left = p.ends_at ? Math.ceil((Date.parse(p.ends_at) - Math.max(Date.now(), Date.parse(p.starts_at))) / 86400000) : null;
    return el("section", { class: "box promo-card" }, el("div", { class: "admin__top" }, el("h2", {}, p.title), tag(state, PROMO_STATES)),
      el("div", { class: "detail" },
        facts([["Message", p.message], ["Discount", `${p.percent}% off everything except add-ons`], ["Start date", longDate(p.starts_at)], ["End date", p.ends_at ? `${longDate(Date.parse(p.ends_at) - 1)} (last day)` : "Not set: runs until you close it"],
          [started ? "Days remaining" : "Length", left === null ? "No limit" : `${left} ${left === 1 ? "day" : "days"}`], ["Example", `A price of ${money(100000)} becomes ${money(1000 * (100 - p.percent))}`]]),
        el("div", {},
          fold("Extend Offer", form("Save new end date", "extend_promotion", (f) => ({ p_id: p.id, p_ends_at: endOf(f.ends.value) }), `The offer is extended. ${LIVE}`, [
            field("New last day", el("input", { name: "ends", type: "date", required: true, min: p.ends_at ? dayAfter(lastDay(p.ends_at)) : today() }), p.ends_at ? `It now ends after ${longDate(Date.parse(p.ends_at) - 1)}.` : "This offer has no end date yet. Saving gives it one.")])),
          fold("Edit details", form("Save changes", "save_promotion", (f) => ({ p_id: p.id, p: values(f) }), `Saved. ${LIVE}`, fields(p, started))),
          fold("Close Offer", form("Yes, close this offer", "close_promotion", () => ({ p_id: p.id }), started ? `The offer is closed and all prices are back to normal. ${LIVE}` : "The scheduled offer is called off.", [
            el("p", {}, started ? "All original prices return, and the announcement and discount labels disappear. The assistant and the estimate use the original prices too." : "This offer will not start."), el("p", {}, el("b", {}, "A closed offer can't be reopened."), " Its history stays here.")])))));
  };
  const CHANGED = { title: "Title", message: "Message", percent: "Discount", starts_at: "Start", ends_at: "End", closed_at: "Closed" };
  const ACTIONS = { created: "Created", edited: "Edited", extended: "Extended", closed: "Closed" };
  const shown = (key, value) => (value === null ? (key === "ends_at" ? "no end date" : "nothing") : key === "percent" ? `${value}%` : key === "ends_at" ? longDate(Date.parse(value) - 1) : key.endsWith("_at") ? meetingTime(value) : value);
  const last = all.find((p) => promoState(p) === "active") || all[0];
  return [
    el("div", { class: "admin__top" }, el("h1", {}, "Promotions")), message,
    ...(open.length ? open.map(card) : [el("section", { class: "box" }, blank("No promotion is running", "The website shows the original prices."))]),
    el("div", { class: "panels" },
      el("section", { class: "box" }, el("h2", {}, "Plan a new promotion"), el("p", { class: "hint hint--top" }, "Only one promotion can run at a time. The discount applies to website packages, online stores, custom builds, setup and redesign, not to the optional add-ons."),
        form("Save promotion", "save_promotion", (f) => ({ p_id: null, p: values(f) }), `The promotion is saved. ${LIVE}`, fields(last && { ...last, starts_at: 0, ends_at: null }, false))),
      el("section", { class: "box" }, el("h2", {}, "All promotions"), all.length ? el("table", { class: "table table--rows" }, el("thead", {}, el("tr", {}, ["Promotion", "Discount", "Status"].map((h) => el("th", { scope: "col" }, h)))),
        el("tbody", {}, all.map((p) => el("tr", {}, el("td", {}, el("b", {}, p.title), el("small", {}, period(p))), el("td", {}, `${p.percent}%`), el("td", {}, tag(promoState(p), PROMO_STATES)))))) : blank("None yet", ""))),
    el("section", { class: "box promo-history" }, el("h2", {}, "Activity history"), history.length ? el("table", { class: "table table--rows" }, el("thead", {}, el("tr", {}, ["Time", "Action", "What changed", "By"].map((h) => el("th", { scope: "col" }, h)))),
      el("tbody", {}, history.map((h) => el("tr", {}, el("td", {}, meetingTime(h.created_at)), el("td", {}, ACTIONS[h.action], el("small", {}, h.promotions.title)),
        el("td", {}, Object.keys(CHANGED).filter((k) => k in h.changes).map((k) => el("small", {}, h.action === "created" || k === "closed_at" ? `${CHANGED[k]}: ${shown(k, h.changes[k][1])}` : `${CHANGED[k]}: ${shown(k, h.changes[k][0])} → ${shown(k, h.changes[k][1])}`))),
        el("td", {}, h.admin_email || "Database setup"))))) : blank("Nothing yet", ""),
      el("p", { class: "hint" }, `Times are in ${place(teamZone)}. The history can't be edited or deleted in this dashboard.`)),
  ];
}

// ---------- Account ----------
async function account() {
  const token = await freshToken(), user = await auth("user", null, token, "GET"), app = appOf(user);
  protectedAccount = Boolean(app);
  const note = el("p", { class: "admin__message is-ok", role: "status" }, flash);
  flash = "";
  const wrong = (place, text) => { place.classList.remove("is-ok"); place.textContent = text; };
  const codeForm = (button, done) => {
    const code = el("input", { id: "appCode", type: "text", inputmode: "numeric", autocomplete: "one-time-code", maxlength: "7", required: true }), problem = el("p", { class: "admin__message", role: "alert" });
    return el("form", { onsubmit: async (e) => {
      e.preventDefault();
      const go = e.target.querySelector("button"), value = code.value.replace(/\s/g, "");
      if (go.disabled) return;
      if (!/^\d{6}$/.test(value)) return void (problem.textContent = "Enter the 6 digits.");
      go.disabled = true;
      problem.textContent = "";
      try { await done(value); } catch (error) { problem.textContent = CODE_PROBLEM(error); }
      go.disabled = false;
    } }, el("div", { class: "field" }, el("label", { for: "appCode" }, "6-digit code from the app"), code), el("button", { class: "btn btn--primary btn--sm" }, button), problem);
  };

  const step = el("div");
  const setUp = el("button", { type: "button", class: "btn btn--primary btn--sm", onclick: async () => {
    setUp.disabled = true;
    note.textContent = "";
    try {
      const current = await freshToken();
      for (const old of (user.factors || []).filter((f) => f.status !== "verified")) await auth(`factors/${old.id}`, null, current, "DELETE").catch(() => { /* an unfinished try */ });
      const made = await auth("factors", { factor_type: "totp", friendly_name: `LazyBox ${new Date().toISOString().slice(0, 19)}`, issuer: "LazyBox" }, current);
      const picture = made.totp.qr_code.startsWith("data:") ? made.totp.qr_code : `data:image/svg+xml;utf8,${encodeURIComponent(made.totp.qr_code)}`;
      step.replaceChildren(el("ol", { class: "steps-list" }, el("li", {}, "Install an authenticator app on your phone, such as Google Authenticator, Microsoft Authenticator or 1Password."),
        el("li", {}, "Scan this code with the app.", el("img", { class: "qr", src: picture, alt: "QR code for the authenticator app", width: "200", height: "200" }), el("small", {}, "Can't scan it? Type this key into the app: ", el("code", {}, made.totp.secret))),
        el("li", {}, "Enter the code that the app shows.")),
        codeForm("Turn on the second step", async (value) => {
          keep(await checkCode(made.id, value, await freshToken()));
          flash = "The second sign-in step is on. From now on the password alone doesn't open this dashboard.";
          await route();
        }));
    } catch (error) { wrong(note, "The second step couldn't be started. Check in Supabase that multi-factor sign-in with an app is enabled, then try again."); setUp.disabled = false; }
  } }, "Set up the second step");
  if (!app) step.append(el("p", {}, "Off. Anyone who learns your password can open this dashboard."), setUp);
  else step.append(el("p", {}, "On. The database refuses this account until the code is entered."), el("details", { class: "act" }, el("summary", {}, "Turn off, or change phones"),
    el("p", {}, "To move to another phone, turn it off and set it up again."), codeForm("Turn off", async (value) => {
      const fresh = await checkCode(app.id, value, await freshToken());
      keep(fresh);
      await auth(`factors/${app.id}`, null, fresh.access_token, "DELETE");
      flash = "The second sign-in step is off.";
      await route();
    })));

  const fresh = el("input", { id: "changePassword", type: "password", autocomplete: "new-password", minlength: "12", required: true }), problem = el("p", { class: "admin__message", role: "alert" });
  return [
    el("div", { class: "admin__top" }, el("h1", {}, "Your account")), note,
    el("div", { class: "panels" },
      el("section", { class: "box" }, el("h2", {}, "Second sign-in step"), step, el("p", { class: "hint" }, "If you lose the phone, the owner of the Supabase project can remove the step. The README explains how.")),
      el("section", { class: "box" }, el("h2", {}, "Password"), el("p", { class: "hint hint--top" }, `Signed in as ${user.email}.`), el("form", { onsubmit: async (e) => {
        e.preventDefault();
        const go = e.target.querySelector("button");
        if (go.disabled) return;
        problem.textContent = "";
        if (fresh.value.length < 12) return void (problem.textContent = "Use at least 12 characters.");
        go.disabled = true;
        try {
          await auth("user", { password: fresh.value }, await freshToken(), "PUT");
          fresh.value = "";
          problem.classList.add("is-ok");
          problem.textContent = "Your new password is saved.";
        } catch (error) { wrong(problem, error instanceof SignedOut ? "Sign in again first." : passwordProblem(error)); }
        go.disabled = false;
      } }, el("input", { type: "email", autocomplete: "username", value: user.email, readonly: true, hidden: true }), el("div", { class: "field" }, el("label", { for: "changePassword" }, "New password, at least 12 characters"), fresh), el("button", { class: "btn btn--primary btn--sm" }, "Change password"), problem))),
  ];
}

// ---------- Start ----------
(async () => {
  const link = new URLSearchParams(location.hash.slice(1));
  if (API && link.get("type") === "recovery" && link.get("access_token")) return openRecovery(link);
  if (link.get("error_code")) { history.replaceState(null, "", location.pathname); return showSignIn("This link has expired or was already used. Ask for a new one."); }
  try { session = JSON.parse(sessionStorage.getItem(STORE)); } catch (e) { /* not signed in */ }
  if (!session || !API) return showSignIn();
  await attempt(enter, (message) => showSignIn(message));
})();
})();
