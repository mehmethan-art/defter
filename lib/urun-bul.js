/* Halıcızade Defter — stok koduyla ürün bulma (satış ve servis ortak).
   1) Sitede yayında olan ürünler: Shopify'ın herkese açık arama ve ürün JSON'u, JSONP ile (halicizade.com CORS vermiyor).
   2) Bulunamazsa: Apps Script 'urunBul' — Drive'daki günlük katalog (gizli, taslak, arşiv ürünler).
   Kullanım: hzUrunBul(kod, sor) → Promise<null | { sku, cins, en, boy, olcu, fiyat, stokta, barkod, gorsel }>
   hzGorselEkle(hedef, kod, sor): hedef öğenin soluna ürünün tıklanınca büyüyen küçük resmini koyar (hedef sayfada olmalı).
   sor: sayfanın kendi sunucu çağrısı (kodu ve hatayı o yönetir). */
(function () {
  var SITE = 'https://www.halicizade.com';
  var bellek = {};
  var sonuclar = {};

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

  /* Personelin kısa yazımı da tanınır: "ZADSEC 14/1", "zadsec14-1", "ZADSEC 14" → ZADSEC000014.01 / ZADSEC000014 */
  function kodDuzelt(kod) {
    kod = String(kod || '').trim().toUpperCase();
    var m = kod.replace(/\s+/g, ' ').match(/^([A-Z]{3,8})\s?0*(\d{1,6})(?:\s?[\/.\-]\s?0*(\d{1,3}))?$/);
    if (!m) return kod.replace(/\s+/g, '');
    var n = m[2]; while (n.length < 6) n = '0' + n;
    var v = m[3] ? (m[3].length < 2 ? '0' + m[3] : m[3]) : '';
    return m[1] + n + (v ? '.' + v : '');
  }
  window.hzKodDuzelt = kodDuzelt;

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
            var resimler = pj.product.images || [];
            var vr = v.image_id ? resimler.filter(function (r) { return r.id === v.image_id; })[0] : null;
            var gorsel = (vr || resimler[0] || pj.product.image || {}).src || u.image || '';
            var metin = [v.option1, v.option2, v.option3, v.title, pj.product.title].join(' ');
            var m = metin.match(/(\d{2,4})\s*[xX×]\s*(\d{2,4})/);
            var en = m ? Number(m[1]) : 0, boy = m ? Number(m[2]) : 0;
            return { sku: v.sku, cins: pj.product.title, en: en, boy: boy, olcu: olcuYaz(en, boy),
              fiyat: Number(v.price) || Number(u.price) || 0, stokta: u.available !== false, barkod: v.barcode || '', gorsel: gorsel };
          }).catch(function () { return null; });
        });
      });
      return zincir;
    });
  }

  window.hzUrunBul = function (kod, sor) {
    kod = kodDuzelt(kod);
    if (kod.length < 5) return Promise.resolve(null);
    if (bellek[kod]) return bellek[kod];
    var p = sitedenBul(kod).then(function (u) {
      if (u) return u;
      return sor({ islem: 'urunBul', q: kod }).then(function (r) {
        var x = r && r.urun;
        return x ? { sku: x.sku, cins: x.cins, en: x.en, boy: x.boy, olcu: olcuYaz(x.en, x.boy), fiyat: x.fiyat, stokta: !!x.stokta, barkod: '', gorsel: x.gorsel || '' } : null;
      });
    });
    bellek[kod] = p;
    p.then(function (u) { sonuclar[kod] = u; if (u && u.sku) sonuclar[String(u.sku).toUpperCase()] = u; }, function () { delete bellek[kod]; });
    return p;
  };

  /* ---- Küçük ürün resmi ve büyütme ---- */
  function boyut(url, w) { return url + (url.indexOf('?') >= 0 ? '&' : '?') + 'width=' + w; }
  function stilKoy() {
    if (document.getElementById('hzGorselStil')) return;
    var st = document.createElement('style'); st.id = 'hzGorselStil';
    st.textContent =
      '.hz-gorselli{display:flex;align-items:center;gap:10px;flex:1;min-width:0}' +
      '.hz-gorselli>:not(.hz-gorsel){flex:1;min-width:0}' +
      '.hz-gorsel{flex:none;width:56px;height:56px;padding:0;border:1px solid #ddd6cc;border-radius:8px;overflow:hidden;background:#f1ede7;cursor:zoom-in}' +
      '.hz-gorsel img{width:100%;height:100%;object-fit:cover;display:block}' +
      '.hz-buyuk{position:fixed;inset:0;z-index:10000;background:rgba(20,16,12,.88);display:flex;flex-direction:column;align-items:center;justify-content:center;padding:16px;cursor:zoom-out}' +
      '.hz-buyuk img{max-width:100%;max-height:calc(100% - 60px);object-fit:contain;border-radius:6px;background:#fff}' +
      '.hz-buyuk div{color:#fff;font-size:15px;margin-top:12px;text-align:center}' +
      '.hz-buyuk button{position:absolute;top:10px;right:10px;width:48px;height:48px;border:0;border-radius:50%;background:rgba(255,255,255,.15);color:#fff;font-size:26px;cursor:pointer}';
    document.head.appendChild(st);
  }
  function buyut(url, baslik) {
    stilKoy();
    var k = document.createElement('div'); k.className = 'hz-buyuk'; k.setAttribute('role', 'dialog'); k.setAttribute('aria-label', 'Ürün fotoğrafı');
    var img = document.createElement('img'); img.src = boyut(url, 1400); img.alt = baslik || 'Ürün fotoğrafı';
    var y = document.createElement('div'); y.textContent = baslik || '';
    var x = document.createElement('button'); x.type = 'button'; x.textContent = '×'; x.setAttribute('aria-label', 'Kapat');
    k.appendChild(x); k.appendChild(img); k.appendChild(y);
    function kapat() { k.remove(); document.removeEventListener('keydown', tus); }
    function tus(e) { if (e.key === 'Escape') kapat(); }
    k.addEventListener('click', kapat);
    document.addEventListener('keydown', tus);
    document.body.appendChild(k);
    x.focus();
  }
  window.hzGorselEkle = function (hedef, kod, sor) {
    kod = kodDuzelt(kod);
    if (!hedef || !hedef.parentNode || kod.length < 5) return;
    stilKoy();
    var b = document.createElement('button'); b.type = 'button'; b.className = 'hz-gorsel'; b.setAttribute('aria-label', 'Ürün fotoğrafını büyüt');
    var img = document.createElement('img'); img.alt = ''; b.appendChild(img);
    var sarma = document.createElement('div'); sarma.className = 'hz-gorselli';
    function koy(u) {
      if (!u || !u.gorsel || !hedef.parentNode) return;
      img.src = boyut(u.gorsel, 160);
      b.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); buyut(u.gorsel, [u.cins, u.olcu].filter(Boolean).join(' · ')); });
      if (hedef.parentNode !== sarma) { hedef.parentNode.insertBefore(sarma, hedef); sarma.appendChild(b); sarma.appendChild(hedef); }
    }
    if (Object.prototype.hasOwnProperty.call(sonuclar, kod)) koy(sonuclar[kod]);
    else if (sor) window.hzUrunBul(kod, sor).then(koy, function () {});
  };
})();
