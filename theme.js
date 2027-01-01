// Tema: seçilmişse o, değilse telefonun ayarı. Sayfa çizilmeden önce çalışır (yanıp sönmesin).
// Ayrı dosyada, çünkü sitenin güvenlik politikası (CSP: script-src 'self') sayfa içi betiği engeller.
(function () {
  var t;
  try { t = localStorage.getItem("fitness-theme"); } catch (e) {}
  if (t !== "light" && t !== "dark") t = matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  document.documentElement.dataset.theme = t;
  var m = document.querySelector('meta[name="theme-color"]');
  if (m) m.content = t === "dark" ? "#0f1012" : "#f6f6f4";
})();
