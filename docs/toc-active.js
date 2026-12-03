/**
 * Mark the side-nav link that matches the current hash (Guide + Changelog).
 * Visual active styling is dark-theme only (see site.css).
 */
(function () {
  var toc = document.querySelector(
    ".guide-page .guide-toc, .changelog-page .changelog-toc"
  );
  if (!toc) return;

  function syncActive() {
    var id = (location.hash || "").replace(/^#/, "");
    toc.querySelectorAll('a[aria-current="location"]').forEach(function (link) {
      link.removeAttribute("aria-current");
    });
    if (!id) return;
    var selector =
      'a[href="#' +
      (window.CSS && CSS.escape ? CSS.escape(id) : id.replace(/"/g, '\\"')) +
      '"]';
    var link = toc.querySelector(selector);
    if (link) link.setAttribute("aria-current", "location");
  }

  syncActive();
  window.addEventListener("hashchange", syncActive);
})();
