(function () {
  "use strict";

  var Abisal = (window.Abisal = window.Abisal || {});

  function init() {
    var dialog = document.getElementById("privacy");
    if (!dialog || typeof dialog.showModal !== "function") return;
    var html = document.documentElement;

    document.querySelectorAll('a[href="#privacy"]').forEach(function (link) {
      link.addEventListener("click", function (e) {
        e.preventDefault();
        var bar = window.innerWidth - html.clientWidth;
        html.style.overflow = "hidden";
        if (bar > 0) html.style.paddingRight = bar + "px";
        dialog.showModal();
        dialog.scrollTop = 0;
        document.getElementById("privacy-title").focus({ preventScroll: true });
      });
    });

    dialog.addEventListener("click", function (e) {
      if (e.target === dialog || e.target.closest("[data-policy-close]")) dialog.close();
    });

    dialog.addEventListener("close", function () {
      html.style.overflow = "";
      html.style.paddingRight = "";
    });
  }

  Abisal.privacy = { init: init };
})();
