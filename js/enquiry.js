// ---------------------------------------------------------
// Project enquiry form (contact.html). Checks the answers here, then the server
// checks them again and saves them. "Sent" is shown only after the server confirms.
// ---------------------------------------------------------
(function () {
"use strict";
const LB = window.LAZYBOX;
if (!LB?.feature) return;

LB.feature("enquiry form", () => {
  const form = document.getElementById("enquiryForm");
  if (!form) return;
  const status = document.getElementById("formStatus");
  const button = form.querySelector('button[type="submit"]');
  const label = button.textContent;

  const looksLikeSite = (v) => /^(https?:\/\/)?[^\s/.]+(\.[^\s/.]+)+(\/\S*)?$/i.test(v);
  const RULES = {
    full_name: (v) => (v.length >= 2 ? "" : "Please enter your full name."),
    email: (v) => (/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v) ? "" : "Please enter a valid email address."),
    whatsapp: (v) => (!v || /^\+?\d{7,15}$/.test(v.replace(/[\s().-]/g, "")) ? "" : "Please enter the number with its country code, or leave this empty."),
    website_url: (v) => (!v || looksLikeSite(v) ? "" : "Please enter a web address such as example.com."),
    description: (v) => (v.length >= 20 ? "" : "Please describe your project in at least 20 characters."),
    consent: (v, field) => (field.checked ? "" : "Please agree so that we can read and answer your enquiry."),
  };
  const PROBLEMS = {
    not_connected: "The enquiry form isn't connected yet, so your message was not sent. Please use another contact option on this page.",
    network: "Your enquiry was not confirmed. Check your internet connection and try again. Your answers are still here.",
    too_many_requests: "Several enquiries were already sent from your connection. Please try again later.",
    invalid_fields: "Please fix the highlighted fields and try again.",
  };

  function setError(field, message) {
    field.setAttribute("aria-invalid", String(Boolean(message)));
    document.getElementById(`e-${field.name}`).textContent = message;
  }
  function check(field) {
    const message = RULES[field.name](field.value.trim(), field);
    setError(field, message);
    return !message;
  }
  function say(kind, message) {
    status.className = `form__status is-${kind}`;
    status.textContent = message;
  }
  const checked = [...form.elements].filter((f) => RULES[f.name]);
  checked.forEach((field) => {
    field.addEventListener("blur", () => field.value && field.type !== "checkbox" && check(field));
    field.addEventListener("input", () => field.getAttribute("aria-invalid") === "true" && check(field));
  });
  form.addEventListener("input", () => LB.track("enquiry_started"), { once: true });

  // Links such as contact.html?service=Shopify%20store choose the service
  const wanted = new URLSearchParams(location.search).get("service");
  const service = form.elements.service;
  if ([...service.options].some((o) => o.value === wanted)) service.value = wanted;
  // The pricing page passes on the chosen package or estimate
  const about = new URLSearchParams(location.search).get("about");
  const items = (new URLSearchParams(location.search).get("items") || "").split(",").filter(Boolean); // the server looks up the prices
  if (about) form.elements.description.value = `${about.slice(0, 600)}\n\n`;

  if (!LB.online) say("info", "Online enquiries aren't connected yet, so this form can't send messages at the moment.");

  let sending = false;
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (sending) return;
    const wrong = checked.filter((f) => !check(f));
    if (wrong.length) {
      say("error", PROBLEMS.invalid_fields);
      wrong[0].focus();
      return;
    }
    const data = Object.fromEntries([...new FormData(form)].map(([k, v]) => [k, v.trim()]));
    data.consent = form.elements.consent.checked;
    if (items.length) data.items = items;

    sending = true;
    button.disabled = true;
    button.textContent = "Sending…";
    say("info", "Sending your enquiry…");
    try {
      const saved = await LB.send("enquiry", data);
      if (!saved.id) throw new Error("not confirmed");
      LB.track("enquiry_submitted");
      const done = LB.el("div", { class: "brief brief--done", tabindex: "-1", role: "status" },
        LB.el("h2", {}, "Your enquiry has been received"),
        LB.el("p", {}, "Thank you. Our team will read it and reply by email with any questions, a suggested approach and the next step."),
        LB.el("p", {}, "You won't get an automatic email. Our reply comes from a team member's own address and includes this reference."),
        LB.el("p", { class: "brief__note" }, `Reference: ${saved.id.slice(0, 8).toUpperCase()}`));
      form.replaceWith(done);
      done.focus();
    } catch (error) {
      for (const [name, code] of Object.entries(error.fields || {})) {
        const field = form.elements[name];
        if (field && RULES[name]) setError(field, RULES[name](field.value.trim(), field) || (code === "too_long" ? "This is too long." : "Please check this answer."));
      }
      say("error", PROBLEMS[error.code] || "Something went wrong and your enquiry was not saved. Please try again in a few minutes.");
      form.querySelector('[aria-invalid="true"]')?.focus();
    } finally {
      sending = false;
      button.disabled = false;
      button.textContent = label;
    }
  });
});
})();
