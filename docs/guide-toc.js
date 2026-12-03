/**
 * Guide side-nav accordions: closed by default, one open per peer group,
 * open only the ancestor chain for the current target, and close every
 * nested accordion that is not on that chain (go up one level → child closes).
 */
(function () {
  var toc = document.querySelector(".guide-page .guide-toc");
  if (!toc) return;

  var syncing = false;
  var instantToken = 0;

  function peerAccordions(details) {
    var li = details.parentElement;
    var list = li && li.parentElement;
    if (!list || list.tagName !== "UL") return [];
    return Array.prototype.filter.call(
      list.querySelectorAll(":scope > li > details.guide-toc-acc"),
      function (node) {
        return node !== details;
      }
    );
  }

  function nestingDepth(details) {
    var depth = 0;
    var node = details.parentElement;
    while (node && node !== toc) {
      if (node.tagName === "DETAILS" && node.classList.contains("guide-toc-acc")) {
        depth += 1;
      }
      node = node.parentElement;
    }
    return depth;
  }

  function ancestorsOf(link) {
    var chain = [];
    var node = link ? link.parentElement : null;
    while (node && node !== toc) {
      if (node.tagName === "DETAILS" && node.classList.contains("guide-toc-acc")) {
        chain.push(node);
      }
      node = node.parentElement;
    }
    return chain;
  }

  function collapseNested(details) {
    Array.prototype.slice
      .call(details.querySelectorAll("details.guide-toc-acc[open]"))
      .sort(function (a, b) {
        return nestingDepth(b) - nestingDepth(a);
      })
      .forEach(function (nested) {
        nested.open = false;
      });
  }

  function closePanel(details) {
    collapseNested(details);
    details.open = false;
  }

  function closePeers(details) {
    peerAccordions(details).forEach(closePanel);
  }

  function withInstantMotion(fn) {
    syncing = true;
    toc.classList.add("guide-toc--instant");
    var token = ++instantToken;
    try {
      fn();
    } finally {
      syncing = false;
      function clearInstant() {
        if (token === instantToken) {
          toc.classList.remove("guide-toc--instant");
        }
      }
      // rAF can stall in background/headless windows — also clear on a timer.
      requestAnimationFrame(function () {
        requestAnimationFrame(clearInstant);
      });
      setTimeout(clearInstant, 32);
    }
  }

  /**
   * Open exactly the accordion ancestors of `link` (outermost first).
   * Close every other open accordion — including children under a kept parent
   * when navigating up one level (Optional while design-system-ops was open).
   */
  function syncToLink(link) {
    if (!link || !toc.contains(link)) return;

    var toOpen = ancestorsOf(link);
    toOpen.reverse();

    withInstantMotion(function () {
      toOpen.forEach(function (details) {
        closePeers(details);
        details.open = true;
      });

      var keep = toOpen.slice();
      Array.prototype.slice
        .call(toc.querySelectorAll("details.guide-toc-acc[open]"))
        .filter(function (details) {
          return keep.indexOf(details) === -1;
        })
        .sort(function (a, b) {
          return nestingDepth(b) - nestingDepth(a);
        })
        .forEach(closePanel);

      keep.forEach(function (details) {
        Array.prototype.slice
          .call(details.querySelectorAll("details.guide-toc-acc[open]"))
          .filter(function (nested) {
            return keep.indexOf(nested) === -1;
          })
          .sort(function (a, b) {
            return nestingDepth(b) - nestingDepth(a);
          })
          .forEach(function (nested) {
            nested.open = false;
          });
      });
    });
  }

  function syncToHash() {
    var id = (location.hash || "").replace(/^#/, "");
    if (!id) {
      withInstantMotion(function () {
        Array.prototype.slice
          .call(toc.querySelectorAll("details.guide-toc-acc[open]"))
          .sort(function (a, b) {
            return nestingDepth(b) - nestingDepth(a);
          })
          .forEach(closePanel);
      });
      return;
    }
    var selector =
      'a[href="#' + (window.CSS && CSS.escape ? CSS.escape(id) : id) + '"]';
    syncToLink(toc.querySelector(selector));
  }

  function onPanelClosed(details) {
    collapseNested(details);
  }

  toc.addEventListener("toggle", function (event) {
    var details = event.target;
    if (
      !details ||
      details.tagName !== "DETAILS" ||
      !details.classList.contains("guide-toc-acc")
    ) {
      return;
    }
    if (!details.open) {
      onPanelClosed(details);
      return;
    }
    if (syncing) return;
    withInstantMotion(function () {
      closePeers(details);
      collapseNested(details);
    });
  });

  // Some engines skip `toggle` on programmatic .open=false; catch attribute too.
  if (typeof MutationObserver === "function") {
    new MutationObserver(function (records) {
      for (var i = 0; i < records.length; i++) {
        var rec = records[i];
        var details = rec.target;
        if (
          details &&
          details.tagName === "DETAILS" &&
          details.classList.contains("guide-toc-acc") &&
          !details.open
        ) {
          onPanelClosed(details);
        }
      }
    }).observe(toc, {
      attributes: true,
      subtree: true,
      attributeFilter: ["open"],
    });
  }

  // Capture: every in-TOC hash link (summary titles + leaf rows).
  toc.addEventListener(
    "click",
    function (event) {
      var link = event.target.closest("a[href^='#']");
      if (!link || !toc.contains(link)) return;

      event.preventDefault();
      event.stopPropagation();

      var href = link.getAttribute("href");
      var id = href.slice(1);
      if (location.hash !== href) {
        location.hash = href;
      }
      var el = document.getElementById(id);
      if (el) el.scrollIntoView();

      syncToLink(link);
    },
    true
  );

  syncToHash();
  window.addEventListener("hashchange", syncToHash);
})();
