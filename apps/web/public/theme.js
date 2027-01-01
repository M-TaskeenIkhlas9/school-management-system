// Apply the saved theme before the first paint, so night mode doesn't flash white. A file of its own
// (not inline) so the site can forbid inline scripts.
try {
  var saved = localStorage.getItem("theme");
  document.documentElement.dataset.theme = saved === "dark" ? "dark" : "light"; // light unless chosen
} catch {
  // Storage is blocked: the default light theme applies.
}
