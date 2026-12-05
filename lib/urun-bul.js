/* Halıcızade Defter — stok koduyla ürün bulma (satış ve servis ortak).
   1) Sitede yayında olan ürünler: Shopify'ın herkese açık arama ve ürün JSON'u, JSONP ile (halicizade.com CORS vermiyor).
   2) Bulunamazsa: Apps Script 'urunBul' — Drive'daki günlük katalog (gizli, taslak, arşiv ürünler).
   Kullanım: hzUrunBul(kod, sor) → Promise<null | { sku, cins, en, boy, olcu, fiyat, stokta, barkod }>
   sor: sayfanın kendi sunucu çağrısı (kodu ve hatayı o yönetir). */
(function () {
  var SITE = 'https://www.halicizade.com';
  var bellek = {};

  function jsonp(url) {
    return new Promise(function (coz, red) {
      var ad = '__hzu' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
      var s = document.createElement('script');
      var z;
      function bitir() { clearTimeout(z); try { delete window[ad]; } catch (e) { window[ad] = undefined; } s.remove(); }
      z = setTimeout(function () { bitir(); red(new Error('Siteye ulaşılamadı')); }, 10000);
      window[ad] = function (d) { bitir(); coz(d); };
      s.onerror = function () { bitir(); red(new Error('Siteye ulaşılamadı')); };
      s.src = url + (url.indexOf('?') >= 0 ? '&' : '?') + 'callback=' + ad;
      document.head.appendChild(s);
    });
  }

  function olcuYaz(en, boy) { return en > 0 && boy > 0 ? en + 'x' + boy : ''; }

  function sitedenBul(kod) {
    var uyar = function (sku) { var x = String(sku || '').toUpperCase(); return x === kod || x.split('.')[0] === kod; };
    var ara = SITE + '/search/suggest.json?q=' + encodeURIComponent(kod) +
      '&resources[type]=product&resources[limit]=5&resources[options][fields]=variants.sku';
    return jsonp(ara).catch(function () { return {}; }).then(function (d) {
      var urunler = (((d || {}).resources || {}).results || {}).products || [];
      var zincir = Promise.resolve(null);
      urunler.slice(0, 5).forEach(function (u) {
        zincir = zincir.then(function (bulunan) {
          if (bulunan) return bulunan;
          return jsonp(SITE + '/products/' + encodeURIComponent(u.handle) + '.json').then(function (pj) {
            var v = ((pj.product || {}).variants || []).filter(function (x) { return uyar(x.sku); })[0];
            if (!v) return null;
            var metin = [v.option1, v.option2, v.option3, v.title, pj.product.title].join(' ');
            var m = metin.match(/(\d{2,4})\s*[xX×]\s*(\d{2,4})/);
            var en = m ? Number(m[1]) : 0, boy = m ? Number(m[2]) : 0;
            return { sku: v.sku, cins: pj.product.title, en: en, boy: boy, olcu: olcuYaz(en, boy),
              fiyat: Number(v.price) || Number(u.price) || 0, stokta: u.available !== false, barkod: v.barcode || '' };
          }).catch(function () { return null; });
        });
      });
      return zincir;
    });
  }

  window.hzUrunBul = function (kod, sor) {
    kod = String(kod || '').trim().toUpperCase().replace(/\s+/g, '');
    if (kod.length < 5) return Promise.resolve(null);
    if (bellek[kod]) return bellek[kod];
    var p = sitedenBul(kod).then(function (u) {
      if (u) return u;
      return sor({ islem: 'urunBul', q: kod }).then(function (r) {
        var x = r && r.urun;
        return x ? { sku: x.sku, cins: x.cins, en: x.en, boy: x.boy, olcu: olcuYaz(x.en, x.boy), fiyat: x.fiyat, stokta: !!x.stokta, barkod: '' } : null;
      });
    });
    bellek[kod] = p;
    p.catch(function () { delete bellek[kod]; });
    return p;
  };
})();
