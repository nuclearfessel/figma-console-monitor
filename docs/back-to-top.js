(function () {
  var LABEL = "Back to top";
  var SHOW_AFTER = 120;
  var button = document.getElementById("back-to-top");
  if (!button) return;

  button.textContent = LABEL;
  button.setAttribute("aria-label", LABEL);
  button.setAttribute("type", "button");
  button.title = LABEL;

  function scrollTop() {
    return window.pageYOffset || document.documentElement.scrollTop || document.body.scrollTop || 0;
  }

  function syncTop() {
    if (scrollTop() >= SHOW_AFTER) {
      button.hidden = false;
      button.classList.add("is-visible");
    } else {
      button.hidden = true;
      button.classList.remove("is-visible");
    }
  }

  function goTop(event) {
    if (event) event.preventDefault();
    var reduce =
      window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    // Scroll without writing #top (or any hash) into the URL.
    window.scrollTo({ top: 0, left: 0, behavior: reduce ? "auto" : "smooth" });
    if (window.history && typeof window.history.replaceState === "function") {
      var url = window.location.pathname + window.location.search;
      window.history.replaceState(null, "", url);
    }
  }

  button.addEventListener("click", goTop);
  window.addEventListener("scroll", syncTop, { passive: true });
  window.addEventListener("resize", syncTop, { passive: true });
  syncTop();
})();
