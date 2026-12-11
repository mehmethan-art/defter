/* Halıcızade Defter — sessiz sürüm denetimi.
   Uygulama açıkken ya da arka plandan öne gelince yeni sürüm var mı diye bakar ve arka planda indirir; ekranda uyarı çıkmaz. */
/* Kayıt kimliği: aynı içerik aynı kimliği alır. Bağlantı yarıda kalıp "Kaydet"e tekrar basılırsa sunucu
   ilk kaydı tanır, aynı kayıt ikinci kez açılmaz. İçerik değişirse kimlik de değişir. */
window.hzIstekId = function (veri) {
  var m = JSON.stringify(veri || {}), h1 = 0x811c9dc5, h2 = 0x01000193;
  for (var i = 0; i < m.length; i++) { var c = m.charCodeAt(i); h1 = Math.imul(h1 ^ c, 16777619) >>> 0; h2 = Math.imul(h2 ^ c, 2246822519) >>> 0; }
  return 'i' + h1.toString(36) + h2.toString(36) + m.length.toString(36);
};
(function () {
  if (!('serviceWorker' in navigator)) return;
  // Yeni sürüm uyarısı kaldırıldı (Mehmethan, 11.12.2026): yeni sürüm arka planda iner, bir sonraki açılışta kendiliğinden gelir.

  function bak() {
    navigator.serviceWorker.getRegistration().then(function (r) { if (r) r.update().catch(function () {}); }).catch(function () {});
  }
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') bak(); });
  setInterval(bak, 30 * 60 * 1000);
})();
