/* Halıcızade Defter — yeni sürüm uyarısı.
   Uygulama açıkken ya da arka plandan öne gelince yeni sürüm var mı diye bakar. Yeni sürüm yüklenince
   üstte "Yeni sürüm hazır · Yenile" şeridi çıkar; dokununca sayfa yenilenir (formlar taslak olarak saklandığı için kaybolmaz).
   Telefonu kapatıp açmaya gerek kalmaz. */
(function () {
  if (!('serviceWorker' in navigator)) return;
  var oncekiVardi = !!navigator.serviceWorker.controller;
  var gosterildi = false;

  function seritGoster() {
    if (gosterildi || !oncekiVardi) return;
    gosterildi = true;
    var b = document.createElement('button');
    b.type = 'button';
    b.textContent = 'Yeni sürüm hazır · Yenilemek için dokunun';
    b.setAttribute('role', 'status');
    b.style.cssText = 'position:fixed;left:50%;transform:translateX(-50%);top:calc(env(safe-area-inset-top, 0px) + 10px);' +
      'z-index:9999;border:0;border-radius:999px;padding:12px 18px;font:600 15px/1.2 inherit;font-family:inherit;' +
      'background:#7a2e2a;color:#fff;box-shadow:0 6px 20px rgba(0,0,0,.25);cursor:pointer;max-width:calc(100% - 24px)';
    b.addEventListener('click', function () { location.reload(); });
    document.body.appendChild(b);
  }

  navigator.serviceWorker.addEventListener('controllerchange', seritGoster);

  function bak() {
    navigator.serviceWorker.getRegistration().then(function (r) { if (r) r.update().catch(function () {}); }).catch(function () {});
  }
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') bak(); });
  setInterval(bak, 30 * 60 * 1000);
})();
