// The words in emails to visitors. To add a language, copy "en", translate it, and give it
// its language code (such as fr or ar). Each booking remembers the visitor's language, and
// a language that isn't here gets English.
type Texts = {
  locale: string; // for dates
  rtl?: boolean;
  hello: (name: string) => string; // name is "" when it doesn't look like a name
  when: (day: string, from: string, to: string, zone: string) => string;
  join: (link: string) => string;
  joinLater: string;
  fee: (fee: string) => string;
  note: (message: string) => string;
  manage: string;
  again: string;
  footer: string;
  types: Record<string, string>; // empty: the name from the database
  emails: Record<"received" | "confirmed" | "rescheduled" | "reminder" | "rejected" | "cancelled", { subject: string; intro: string }>;
};

export const TEXTS: Record<string, Texts> = {
  en: {
    locale: "en-GB",
    hello: (name) => (name ? `Hello ${name},` : "Hello,"),
    when: (day, from, to, zone) => `${day}, ${from} to ${to} (${zone} time)`,
    join: (link) => `Join here: ${link}`,
    joinLater: "We'll send you the joining link before the meeting.",
    fee: (fee) => `Agreed fee: ${fee}`,
    note: (message) => `A note from our team:\n${message}`,
    manage: "Move or cancel this meeting",
    again: "Book another time",
    footer: "LazyBox. You receive this because a meeting was booked with this email address. If that wasn't you, you can cancel it with the link above or ignore this email.",
    types: {},
    emails: {
      received: { subject: "We received your meeting request", intro: "Thank you. Your request is not confirmed yet: our team will check it and email you." },
      confirmed: { subject: "Your meeting is confirmed", intro: "Your meeting with LazyBox is confirmed." },
      rescheduled: { subject: "Your meeting has moved", intro: "Your meeting with LazyBox has a new time." },
      reminder: { subject: "Reminder: your meeting with LazyBox", intro: "This is a reminder of your meeting." },
      rejected: { subject: "We can't take this meeting", intro: "Thank you for your request. We're sorry, but we can't take this meeting." },
      cancelled: { subject: "Your meeting is cancelled", intro: "This meeting is cancelled." },
    },
  },
};
export const textsFor = (language: string): Texts => (Object.hasOwn(TEXTS, language) ? TEXTS[language] : TEXTS.en);
