// Applies the saved theme before the page is drawn, and keeps the dashboard out of frames.
// A separate file because the page's security policy blocks scripts written inside the HTML.
try { const t = localStorage.getItem("theme"); if (t === "light" || t === "dark") document.documentElement.dataset.theme = t; } catch (e) { /* storage unavailable */ }
if (window.top !== window.self) document.documentElement.hidden = true;
