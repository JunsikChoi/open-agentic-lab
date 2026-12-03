/* Open Agentic Lab public portal: optional progressive enhancement (no dependencies, no network).
 * Every page stays fully readable without JavaScript; the theme toggle and copy buttons are
 * rendered `hidden` and only revealed here. Localised strings come from data-* attributes. */
(function () {
  "use strict";
  var KEY = "oal_portal_theme";
  var root = document.documentElement;

  function stored() {
    try { return window.localStorage.getItem(KEY); } catch (error) { return null; }
  }
  function remember(value) {
    try { window.localStorage.setItem(KEY, value); } catch (error) { /* private browsing: keep in-page */ }
  }
  function systemDark() {
    return !!(window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches);
  }
  function isDark() {
    var chosen = root.getAttribute("data-theme");
    return chosen ? chosen === "dark" : systemDark();
  }

  var saved = stored();
  if (saved === "light" || saved === "dark") root.setAttribute("data-theme", saved);

  function syncToggle(button) {
    var dark = isDark();
    button.setAttribute("aria-pressed", dark ? "true" : "false");
    var label = dark ? button.getAttribute("data-label-light") : button.getAttribute("data-label-dark");
    // aria-label names the toggle ("Dark theme"); aria-pressed carries its state; title hints the action.
    if (label) button.setAttribute("title", label);
  }

  function setupTheme(button) {
    button.hidden = false;
    syncToggle(button);
    button.addEventListener("click", function () {
      var next = isDark() ? "light" : "dark";
      root.setAttribute("data-theme", next);
      remember(next);
      syncToggle(button);
    });
    if (window.matchMedia) {
      var query = window.matchMedia("(prefers-color-scheme: dark)");
      var follow = function () { syncToggle(button); };
      if (query.addEventListener) query.addEventListener("change", follow);
    }
  }

  function setupCopy(button) {
    var target = document.getElementById(button.getAttribute("data-copy-target"));
    var status = document.getElementById(button.getAttribute("data-copy-status"));
    if (!target) return;
    var idle = button.textContent;
    var timer = 0;
    var seq = 0;
    function report(ok, id) {
      if (id !== seq) return;
      window.clearTimeout(timer);
      button.textContent = button.getAttribute(ok ? "data-copied" : "data-copy-failed-short") || idle;
      if (status) status.textContent = button.getAttribute(ok ? "data-copied" : "data-copy-failed") || "";
      timer = window.setTimeout(function () {
        if (id !== seq) return;
        button.textContent = idle;
        if (status) status.textContent = "";
      }, 4000);
    }
    button.hidden = false;
    button.addEventListener("click", function () {
      var id = ++seq;
      var text = target.textContent;
      var clipboard = window.navigator.clipboard;
      if (!clipboard || typeof clipboard.writeText !== "function") { report(false, id); return; }
      clipboard.writeText(text).then(function () { report(true, id); }, function () { report(false, id); });
    });
  }

  function init() {
    Array.prototype.forEach.call(document.querySelectorAll("[data-theme-toggle]"), setupTheme);
    Array.prototype.forEach.call(document.querySelectorAll("[data-copy-target]"), setupCopy);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
