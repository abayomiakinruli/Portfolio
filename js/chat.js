// ---------------------------------------------------------
// LazyBox Assistant: the chat button and window on every public page.
// It talks only to our own server function, which talks to the AI service, so no
// AI key is ever in the browser. All messages are added as plain text, never HTML.
// The conversation is kept for this browser tab only (sessionStorage).
// ---------------------------------------------------------
(function () {
"use strict";
const LB = window.LAZYBOX;
if (!LB?.feature) return;
const ON = LB.online && LB.assistant === true; // "assistant" in config.js

const WELCOME = "Hello! Welcome to LazyBox. Are you planning a new website, looking to improve an existing one, or exploring your options? I can help you figure out the best next step.";
const FIRST_SUGGESTIONS = ["Plan a new website", "Improve my website", "What would it cost?"];
const MAX_LENGTH = 1000; // the server has the same limit
const STORE = "lazybox-chat";
const BRIEF_LABELS = {
  business: "Business", project_type: "Project", purpose: "Purpose", service: "Service", platform: "Platform",
  features: "Features", online_store: "Online store", existing_website: "Current website", budget: "Budget", timeline: "Timing", summary: "Summary",
};
const PROBLEMS = {
  network: "I couldn't reach the server. Check your connection and try again.",
  too_many_requests: "You've sent a lot of messages in a short time. Please wait a few minutes and try again.",
  cannot_answer: "I can't help with that message. Try asking it another way, or ask me about a website or project.",
  message_too_long: `That message is too long. Please keep it under ${MAX_LENGTH} characters.`,
  assistant_unavailable: "The assistant isn't available right now. Please try again later, or send your question with the enquiry form.",
  conversation_full: "This conversation has reached its limit. You can send the project to our team or start a new conversation.",
};
// Buttons the assistant can put under a message. It only picks a name from this list.
const LINKS = { book: ["book.html", "Book a Meeting"], pricing: ["pricing.html", "See prices"], contact: ["contact.html", "Send an enquiry"] };
const newState = () => ({ id: "", token: "", messages: [], suggestions: FIRST_SUGGESTIONS, brief: null, ready: false, sent: "" });

LB.feature("assistant", () => {
  const { el, icon } = LB;
  const root = new URL(document.querySelector(".logo").getAttribute("href"), location.href).href.replace(/index\.html$/, "");
  const page = (file) => new URL(file, root).href;
  let state = newState();
  let busy = false;
  try { state = { ...state, ...JSON.parse(sessionStorage.getItem(STORE) || "{}") }; } catch (e) { /* start fresh */ }
  const save = () => { try { sessionStorage.setItem(STORE, JSON.stringify(state)); } catch (e) { /* storage unavailable */ } };

  // ---------- Building the window ----------
  const mark = () => {
    const svg = icon("lb-mark");
    svg.setAttribute("class", "chat__mark");
    return svg;
  };
  const launcher = el("button", { type: "button", class: "chat-open", "aria-label": "Open LazyBox Assistant", "aria-expanded": "false", "aria-controls": "chatPanel" }, icon("i-chat"));
  const restart = el("button", { type: "button", class: "chat__new" }, "New chat");
  const close = el("button", { type: "button", class: "icon-btn", "aria-label": "Close assistant" }, icon("i-close"));
  const log = el("div", { class: "chat__log", role: "log", "aria-label": "Conversation", tabindex: "0" });
  const chips = el("div", { class: "chat__chips" });
  const input = el("textarea", { id: "chatInput", rows: "1", maxlength: MAX_LENGTH, placeholder: "Type your message", "aria-label": "Your message" });
  const sendButton = el("button", { type: "submit", class: "chat__send", "aria-label": "Send message" }, icon("i-send"));
  const composer = el("form", { class: "chat__form" }, input, sendButton);
  const notice = el("p", { class: "chat__notice" },
    "AI assistant: it can make mistakes. Chats are saved so our team can follow up. ", el("a", { href: page("privacy.html#assistant") }, "Privacy"));
  const panel = el("section", { class: "chat", id: "chatPanel", role: "dialog", "aria-labelledby": "chatTitle", hidden: true },
    el("header", { class: "chat__head" }, mark(), el("div", {}, el("h2", { id: "chatTitle" }, "LazyBox Assistant"), el("p", {}, "Answers from an AI assistant")), restart, close),
    log, chips, composer, notice);
  document.body.append(panel, launcher);

  const bubble = (role, text) => el("p", { class: `msg msg--${role}`, dir: "auto" }, text);
  const answerNodes = (text, link) => [bubble("bot", text),
    ...(Object.hasOwn(LINKS, link || "") ? [el("p", { class: "chat__go" }, el("a", { class: "btn btn--outline btn--sm", href: page(LINKS[link][0]) }, LINKS[link][1]))] : [])];
  const scrollDown = () => { log.scrollTop = log.scrollHeight; };
  const visitButtons = () => el("div", { class: "chat__links" },
    el("a", { class: "btn btn--primary btn--sm", href: page("contact.html") }, "Send an enquiry"),
    el("a", { class: "btn btn--outline btn--sm", href: page("book.html") }, "Book a Meeting"));

  function drawChips() {
    const show = ON && !busy && !state.sent ? state.suggestions : [];
    chips.replaceChildren(...show.map((text) => {
      const chip = el("button", { type: "button", dir: "auto" }, text);
      chip.addEventListener("click", () => { input.focus(); ask(text); });
      return chip;
    }));
    chips.hidden = !show.length;
  }

  function draw() {
    log.replaceChildren(bubble("bot", WELCOME), ...state.messages.flatMap((m) => (m.role === "bot" ? answerNodes(m.text, m.link) : [bubble(m.role, m.text)])));
    if (!ON) log.append(el("p", { class: "chat__problem" }, "The assistant isn't connected yet, so it can't answer questions here."), visitButtons());
    if (state.sent) log.append(sentCard());
    else if (state.ready) log.append(briefCard());
    composer.hidden = !ON || Boolean(state.sent);
    restart.hidden = !state.messages.length;
    drawChips();
    scrollDown();
  }

  // ---------- Asking ----------
  async function ask(text) {
    text = text.trim();
    if (!text || busy || !ON || state.sent) return;
    busy = true;
    sendButton.disabled = true;
    input.value = "";
    grow();
    log.querySelectorAll(".chat__problem, .chat__links, .chat__retry, .chat__brief").forEach((n) => n.remove());
    const question = bubble("me", text);
    const typing = el("p", { class: "msg msg--bot msg--typing", role: "status" }, el("span", { class: "sr-only" }, "The assistant is writing"), el("i"), el("i"), el("i"));
    log.append(question, typing);
    drawChips();
    scrollDown();
    const first = !state.id;
    try {
      const answer = await LB.send("chat", {
        message: text, page: location.pathname.slice(0, 120),
        ...(state.id ? { conversation_id: state.id, token: state.token } : {}),
      }, { timeout: 100000 });
      state.id = answer.conversation_id;
      state.token = answer.token;
      state.messages.push({ role: "me", text }, { role: "bot", text: answer.reply, link: answer.link });
      state.suggestions = answer.suggestions;
      state.brief = answer.brief;
      state.ready = answer.ready;
      save();
      typing.replaceWith(...answerNodes(answer.reply, answer.link));
      if (state.ready) log.append(briefCard());
      restart.hidden = false;
      if (first) LB.track("chat_started");
    } catch (error) {
      typing.remove();
      question.remove();
      problem(error.code, text);
    } finally {
      busy = false;
      sendButton.disabled = false;
      drawChips();
      scrollDown();
    }
  }

  // Says honestly that there is no answer, and gives the message back
  function problem(code, text) {
    if (code === "conversation_not_found") { // for example, an old conversation that has been deleted
      state = newState();
      save();
      draw();
      input.value = text;
      log.append(el("p", { class: "chat__problem", role: "alert" }, "That conversation has ended. Your message is ready to send again in a new one."));
      return;
    }
    input.value = text;
    grow();
    log.append(el("p", { class: "chat__problem", role: "alert" }, PROBLEMS[code] || PROBLEMS.assistant_unavailable));
    if (state.ready) log.append(briefCard());
    else log.append(visitButtons());
  }

  // ---------- Sending the project summary ----------
  function briefCard() {
    const b = state.brief || {};
    const rows = Object.entries(BRIEF_LABELS).filter(([key]) => b[key]).map(([key, name]) => el("div", {}, el("dt", {}, name), el("dd", { dir: "auto" }, b[key])));
    const name = el("input", { id: "chatName", type: "text", autocomplete: "name", maxlength: "100", required: true });
    const email = el("input", { id: "chatEmail", type: "email", autocomplete: "email", maxlength: "150", required: true });
    const whatsapp = el("input", { id: "chatWhatsapp", type: "tel", autocomplete: "tel", maxlength: "24", placeholder: "With country code" });
    name.value = b.contact_name || "";
    email.value = b.contact_email || "";
    const agree = el("input", { id: "chatAgree", type: "checkbox", required: true });
    const submit = el("button", { type: "submit", class: "btn btn--primary btn--block" }, "Send to the LazyBox team");
    const status = el("p", { class: "chat__status", role: "status" });
    const card = el("form", { class: "chat__brief", "aria-label": "Your project summary", novalidate: true },
      el("h3", {}, "Your project summary"),
      el("dl", {}, ...rows),
      el("p", { class: "chat__hint" }, "Something to change? Just tell me in the chat."),
      el("label", { for: "chatName" }, "Your name"), name,
      el("label", { for: "chatEmail" }, "Email address"), email,
      el("label", { for: "chatWhatsapp" }, "WhatsApp number (optional)"), whatsapp,
      el("label", { class: "chat__agree", for: "chatAgree" }, agree, el("span", {}, "LazyBox may use these details to answer my enquiry. ", el("a", { href: page("privacy.html") }, "Privacy policy"))),
      submit, status);
    card.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (busy) return;
      const wrong = name.value.trim().length < 2 ? [name, "Please enter your name."]
        : !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.value.trim()) ? [email, "Please enter a valid email address."]
        : whatsapp.value.trim() && !/^\+?\d{7,15}$/.test(whatsapp.value.replace(/[\s().-]/g, "")) ? [whatsapp, "Please enter the number with its country code, or leave it empty."]
        : !agree.checked ? [agree, "Please tick the box so that we can answer you."] : null;
      if (wrong) {
        status.textContent = wrong[1];
        wrong[0].focus();
        return;
      }
      busy = submit.disabled = sendButton.disabled = true;
      status.textContent = "Sending…";
      try {
        const saved = await LB.send("enquiry", { conversation_id: state.id, token: state.token, full_name: name.value.trim(), email: email.value.trim(), whatsapp: whatsapp.value.trim(), consent: true });
        if (!saved.id) throw new Error("not confirmed");
        state.sent = saved.id;
        save();
        LB.track("enquiry_submitted", "chat");
        LB.track("chat_completed");
        busy = false;
        draw();
        log.lastElementChild.focus();
      } catch (error) {
        status.textContent = error.code === "too_many_requests" ? "Several enquiries were already sent from your connection. Please try again later."
          : error.code === "network" ? "This was not confirmed. Check your connection and press send again."
          : "Your enquiry was not saved. Please try again, or use the enquiry form.";
      } finally {
        busy = submit.disabled = sendButton.disabled = false;
      }
    });
    return card;
  }
  const sentCard = () => el("div", { class: "chat__brief", tabindex: "-1", role: "status" },
    el("h3", {}, "Your enquiry has been received"),
    el("p", {}, "Thank you. Our team will read the summary and reply from a team member's own email address, with the reference below. You can also pick a time to talk it through."),
    el("p", {}, el("a", { class: "btn btn--outline btn--sm", href: page("book.html?type=consultation") }, "Book a Meeting")),
    el("p", { class: "chat__hint" }, `Reference: ${state.sent.slice(0, 8).toUpperCase()}`));

  // ---------- Opening, closing, typing ----------
  function setOpen(open) {
    panel.hidden = !open;
    launcher.setAttribute("aria-expanded", String(open));
    document.body.classList.toggle("chat-is-open", open);
    if (open) {
      draw();
      (composer.hidden ? close : input).focus();
    } else launcher.focus();
  }
  launcher.addEventListener("click", () => {
    setOpen(panel.hidden);
    if (!panel.hidden) LB.track("chat_opened");
  });
  close.addEventListener("click", () => setOpen(false));
  panel.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); setOpen(false); } });
  restart.addEventListener("click", () => {
    if (busy) return;
    state = newState();
    save();
    draw();
    (composer.hidden ? close : input).focus();
  });
  function grow() {
    input.style.height = "auto";
    input.style.height = `${Math.min(input.scrollHeight, 120)}px`;
  }
  input.addEventListener("input", grow);
  input.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" || e.shiftKey || e.isComposing) return;
    e.preventDefault();
    ask(input.value);
  });
  composer.addEventListener("submit", (e) => { e.preventDefault(); ask(input.value); });
  // Any link or button with data-open-chat opens the assistant
  document.querySelectorAll("[data-open-chat]").forEach((b) => b.addEventListener("click", () => { if (panel.hidden) launcher.click(); }));
});
})();
