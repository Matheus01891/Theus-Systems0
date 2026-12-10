/* Theus Systems — logo volta pra home (na home rola pro topo) e
   botão flutuante de voltar ao topo, longe do botão Dúvidas. */
(function () {
  "use strict";
  function init() {
    var isHome = /(^|\/)(index\.html)?$/.test(window.location.pathname);
    document.querySelectorAll("a.brand").forEach(function (link) {
      link.addEventListener("click", function (ev) {
        if (isHome) {
          ev.preventDefault();
          window.scrollTo({ top: 0, behavior: "smooth" });
          history.replaceState(null, "", window.location.pathname);
        }
      });
    });
    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = "back-to-top";
    btn.setAttribute("aria-label", "Voltar ao topo da página");
    btn.textContent = "↑";
    btn.hidden = true;
    btn.addEventListener("click", function () {
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
    document.body.appendChild(btn);
    var ticking = false;
    function onScroll() {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(function () {
        btn.hidden = window.scrollY < 600;
        ticking = false;
      });
    }
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
