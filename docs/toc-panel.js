/**
 * Guide/Changelog side nav: always open on desktop, collapsible drawer on
 * tablet/phone. Close the drawer after a section/version jump on small screens.
 */
(function () {
  var mq = window.matchMedia("(min-width: 881px)");
  var panels = Array.prototype.slice.call(
    document.querySelectorAll(".toc-panel")
  );
  if (!panels.length) return;

  function syncOpen() {
    var desktop = mq.matches;
    panels.forEach(function (panel) {
      panel.open = desktop;
    });
  }

  syncOpen();
  if (typeof mq.addEventListener === "function") {
    mq.addEventListener("change", syncOpen);
  } else if (typeof mq.addListener === "function") {
    mq.addListener(syncOpen);
  }

  panels.forEach(function (panel) {
    panel.addEventListener("click", function (event) {
      if (mq.matches) return;
      var link = event.target.closest("a[href^='#']");
      if (!link || !panel.contains(link)) return;
      window.setTimeout(function () {
        panel.open = false;
      }, 0);
    });
  });
})();
