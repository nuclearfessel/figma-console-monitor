(function () {
  var STORAGE_KEY = "fcm-docs-theme";
  var root = document.documentElement;
  var media = window.matchMedia("(prefers-color-scheme: dark)");

  function stored() {
    try {
      var value = localStorage.getItem(STORAGE_KEY);
      if (value === "light" || value === "dark") return value;
    } catch (error) {
      /* ignore */
    }
    return media.matches ? "dark" : "light";
  }

  function apply(theme) {
    if (theme !== "light" && theme !== "dark") {
      theme = media.matches ? "dark" : "light";
    }
    root.setAttribute("data-theme", theme);
    document.querySelectorAll("[data-theme-toggle]").forEach(function (button) {
      var next = theme === "light" ? "dark" : "light";
      // pressed = dark mode on (two-state toggle)
      button.setAttribute("aria-pressed", theme === "dark" ? "true" : "false");
      button.setAttribute(
        "aria-label",
        theme === "light" ? "Theme: light. Switch to dark." : "Theme: dark. Switch to light."
      );
      button.dataset.nextTheme = next;
      button.dataset.theme = theme;
    });
  }

  function save(theme) {
    try {
      localStorage.setItem(STORAGE_KEY, theme);
    } catch (error) {
      /* ignore */
    }
    apply(theme);
  }

  apply(stored());
  document.addEventListener("DOMContentLoaded", function () {
    apply(stored());
  });

  document.addEventListener("click", function (event) {
    var button = event.target.closest("[data-theme-toggle]");
    if (!button) return;
    save(button.dataset.nextTheme || "dark");
  });
})();
