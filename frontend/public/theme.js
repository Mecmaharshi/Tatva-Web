// Sets the colour theme before the first paint, so a dark page never flashes light (ADR 0011).
// A file, not inline code, because the CSP blocks inline scripts. src/theme.ts changes it later.
(function () {
  var choice = null;
  try {
    choice = localStorage.getItem("theme");
  } catch (error) {
    // Storage unavailable: follow the system.
  }
  var dark = choice === "dark" || (choice !== "light" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
})();
