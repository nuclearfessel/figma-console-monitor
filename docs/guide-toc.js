/**
 * Guide side-nav accordions: closed by default, one open per peer group,
 * and open the chain that owns the current hash.
 */
(function () {
  var toc = document.querySelector(".guide-page .guide-toc");
  if (!toc) return;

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

  function closePeers(details) {
    peerAccordions(details).forEach(function (peer) {
      peer.open = false;
    });
  }

  function openAncestorsForHash() {
    var id = (location.hash || "").replace(/^#/, "");
    if (!id) return;
    var selector = 'a[href="#' + (window.CSS && CSS.escape ? CSS.escape(id) : id) + '"]';
    var target = toc.querySelector(selector);
    if (!target) return;

    var node = target.parentElement;
    var toOpen = [];
    while (node && node !== toc) {
      if (node.tagName === "DETAILS" && node.classList.contains("guide-toc-acc")) {
        toOpen.push(node);
      }
      node = node.parentElement;
    }
    // Outermost first so peer-closing does not shut a parent we still need
    toOpen.reverse().forEach(function (details) {
      closePeers(details);
      details.open = true;
    });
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
      // Nested open children can keep painting after a parent closes.
      details
        .querySelectorAll("details.guide-toc-acc[open]")
        .forEach(function (nested) {
          nested.open = false;
        });
      return;
    }
    closePeers(details);
  });

  // Section link navigates; chevron/summary chrome toggles.
  toc.addEventListener("click", function (event) {
    var link = event.target.closest("summary > a");
    if (!link) return;
    event.preventDefault();
    var details = link.closest("details");
    if (details) {
      closePeers(details);
      details.open = true;
    }
    var href = link.getAttribute("href");
    if (href && href.charAt(0) === "#") {
      var id = href.slice(1);
      location.hash = href;
      var el = document.getElementById(id);
      if (el) el.scrollIntoView();
    }
  });

  openAncestorsForHash();
  window.addEventListener("hashchange", openAncestorsForHash);
})();
