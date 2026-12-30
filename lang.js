// ---------------------------------------------------------
// Languages. Loaded in <head>, before the page shows.
//
// The site is written in English and always opens in English. If the
// browser's preferred language is one of those below, script.js offers a
// translation; nothing is translated until the visitor asks for it.
// A language picked by the visitor is saved and always wins over the
// browser's preference.
//
// Translations open in Google Translate, which reads the LIVE site, so
// edited pages must be published before the changes can be translated.
// ---------------------------------------------------------
// The site address comes from config.js
const { hostname: SITE_HOST, pathname: SITE_PATH } = new URL(window.LAZYBOX.siteUrl);
const TRANSLATE_HOST = `${SITE_HOST.replace(/-/g, "--").replace(/\./g, "-")}.translate.goog`;

// code: Google Translate code · name: shown in the menu
// ask / yes: the offer shown to visitors whose browser uses that language
const LANGUAGES = [
  { code: "en", name: "English" },
  { code: "fr", name: "Français", ask: "Lire ce site en français ?", yes: "Oui, traduire" },
  { code: "es", name: "Español", ask: "¿Leer este sitio en español?", yes: "Sí, traducir" },
  { code: "pt", name: "Português", ask: "Ler este site em português?", yes: "Sim, traduzir" },
  { code: "de", name: "Deutsch", ask: "Diese Website auf Deutsch lesen?", yes: "Ja, übersetzen" },
  { code: "it", name: "Italiano", ask: "Leggere questo sito in italiano?", yes: "Sì, traduci" },
  { code: "nl", name: "Nederlands", ask: "Deze website in het Nederlands lezen?", yes: "Ja, vertalen" },
  { code: "tr", name: "Türkçe", ask: "Bu siteyi Türkçe okumak ister misiniz?", yes: "Evet, çevir" },
  { code: "ru", name: "Русский", ask: "Читать этот сайт на русском?", yes: "Да, перевести" },
  { code: "ar", name: "العربية", ask: "هل تريد قراءة هذا الموقع بالعربية؟", yes: "نعم، ترجم", rtl: true },
  { code: "ja", name: "日本語", ask: "このサイトを日本語で読みますか？", yes: "はい、翻訳する" },
  { code: "ko", name: "한국어", ask: "이 사이트를 한국어로 읽으시겠어요?", yes: "네, 번역하기" },
  { code: "zh-CN", name: "简体中文", ask: "用简体中文阅读本网站？", yes: "是，翻译" },
  { code: "yo", name: "Yorùbá", ask: "Ṣé o fẹ́ ka ojúlé yìí ní Yorùbá?", yes: "Bẹ́ẹ̀ni, túmọ̀ rẹ̀" },
  { code: "ha", name: "Hausa", ask: "Kana son karanta wannan shafin da Hausa?", yes: "Eh, fassara" },
  { code: "ig", name: "Igbo", ask: "Ị chọrọ ịgụ saịtị a n'Igbo?", yes: "Ee, tụgharịa" },
];
const findLanguage = (code) => LANGUAGES.find((l) => l.code === code);

const onTranslate = location.hostname === TRANSLATE_HOST;
const currentLang = (onTranslate && new URLSearchParams(location.search).get("_x_tr_tl")) || "en";

// First language in the browser's preference list that we support, else English
function browserLanguage() {
  const preferred = navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language];
  for (const tag of preferred) {
    const lower = String(tag || "").toLowerCase();
    const base = lower.split("-")[0];
    // The menu offers Simplified Chinese only, so skip Traditional
    const match = base === "zh" ? (/hant|-tw|-hk|-mo/.test(lower) ? null : findLanguage("zh-CN")) : findLanguage(base);
    if (match) return match.code;
  }
  return "en";
}

// The visitor's own choice, or null if they have not made one
function savedLanguage() {
  try {
    const code = localStorage.getItem("lang");
    return findLanguage(code) ? code : null;
  } catch (e) { return null; }
}
function saveLanguage(code) {
  try { localStorage.setItem("lang", code); } catch (e) { /* storage unavailable */ }
}

// A private meeting link is never handed to the translation service
const pageHash = () => (location.hash.startsWith("#meeting=") ? "" : location.hash);
const sitePage = () => SITE_PATH + location.pathname.match(/(faq\/)?[^/]*$/)[0]; // keeps the faq folder
const translatedUrl = (code) =>
  `https://${TRANSLATE_HOST}${sitePage()}?_x_tr_sl=en&_x_tr_tl=${code}&_x_tr_hl=${code}${pageHash()}`;
// A translated page is on another domain and cannot save the choice itself,
// so from there the choice goes through the site
const languageUrl = (code) =>
  onTranslate ? `https://${SITE_HOST}${sitePage()}?lang=${code}${location.hash}`
    : code === "en" ? `https://${SITE_HOST}${sitePage()}` : translatedUrl(code);

// Google translates the words but keeps the left-to-right layout
if (onTranslate && findLanguage(currentLang)?.rtl) document.documentElement.dir = "rtl";

// Follow the visitor's own choice. Never acts on the browser's language.
(function followChoice() {
  if (location.hostname !== SITE_HOST) return; // local copy or translated page
  if (location.hash.startsWith("#meeting=")) return; // a private meeting link stays on this site

  const fromTranslate = document.referrer.startsWith(`https://${TRANSLATE_HOST}/`);
  const params = new URLSearchParams(location.search);
  let target = null;

  if (params.has("lang")) {
    // Only our own menu on a translated page may set this, not a shared link
    const picked = params.get("lang");
    if (fromTranslate && findLanguage(picked)) {
      saveLanguage(picked);
      target = picked;
    }
    history.replaceState(null, "", location.pathname + location.hash);
  }

  try {
    // Once per tab, so "back" or Google's "show original" shows the original
    if (!target && !fromTranslate && !sessionStorage.getItem("langOpened")) target = savedLanguage();
    sessionStorage.setItem("langOpened", "1");
  } catch (e) { /* storage unavailable: stay in English */ }

  if (target && target !== "en") location.replace(translatedUrl(target));
})();
