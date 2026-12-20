/* Halıcızade Defter — stok koduyla ürün bulma (satış, teklif, servis, emanet ortak).
   0) Telefondaki katalog: Shopify'daki tüm ürünler (Drive'daki günlük katalogdan, Apps Script 'katalog'), IndexedDB'de durur,
      6 saatte bir arkadan tazelenir. Bulunan ürün anında gelir, ağ beklenmez.
   1) Katalogda yoksa (henüz inmediyse ya da bugün eklenen ürünse): sitenin herkese açık araması, JSONP ile.
   2) Orada da yoksa: Apps Script 'urunBul' — Drive'daki günlük katalog.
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
    kod = String(kod || '').trim().toLocaleUpperCase('tr-TR').replace(/İ/g, 'I');
    // Personelin yazımları: "SAR OVR 99/1", "HAL/ZAD28/2", "EKO/ZAR 10/01", "BAYBIL000 132.02"
    kod = kod.replace(/^([A-Z]{2,5})[\s\/]+([A-Z]{2,5})(?=[\s\/]*\d)/, '$1$2').replace(/(\d)\s+(\d)/g, '$1$2');
    var m = kod.replace(/\s+/g, ' ').match(/^([A-Z]{3,8})\s?0*(\d{1,6})(?:\s?[\/.\-]\s?0*(\d{1,3}))?$/);
    if (!m) return kod.replace(/\s+/g, '');
    var n = m[2]; while (n.length < 6) n = '0' + n;
    var v = m[3] ? (m[3].length < 2 ? '0' + m[3] : m[3]) : '';
    return m[1] + n + (v ? '.' + v : '');
  }
  window.hzKodDuzelt = kodDuzelt;

  function olcuYaz(en, boy) { return en > 0 && boy > 0 ? en + 'x' + boy : ''; }

  /* ---- Telefondaki katalog ---- */
  var KATALOG_TAZE = 6 * 3600 * 1000;
  var katalog = null;        // { guncelleme, alinma, dizin: { SKU: satır, KÖK: satır } }
  var katalogSoz = null;
  function idbAc() {
    return new Promise(function (coz, red) {
      if (!window.indexedDB) return red(new Error('idb yok'));
      var r = indexedDB.open('hz-defter', 1);
      r.onupgradeneeded = function () { r.result.createObjectStore('kv'); };
      r.onsuccess = function () { coz(r.result); };
      r.onerror = function () { red(r.error); };
    });
  }
  function idbOku(anahtar) {
    return idbAc().then(function (db) { return new Promise(function (coz) {
      var q = db.transaction('kv').objectStore('kv').get(anahtar);
      q.onsuccess = function () { coz(q.result || null); }; q.onerror = function () { coz(null); };
    }); }).catch(function () { return null; });
  }
  function idbYaz(anahtar, deger) {
    return idbAc().then(function (db) { return new Promise(function (coz) {
      var t = db.transaction('kv', 'readwrite'); t.objectStore('kv').put(deger, anahtar);
      t.oncomplete = function () { coz(true); }; t.onerror = function () { coz(false); };
    }); }).catch(function () { return false; });
  }
  function katalogKur(k) {
    if (!k || !Array.isArray(k.urunler)) return;
    var dizin = {};
    k.urunler.forEach(function (x) {
      var s = String(x[0] || '').toUpperCase(); if (!s) return;
      dizin[s] = x;
      var kok = s.split('.')[0];
      if (kok !== s && (!dizin[kok] || (!(dizin[kok][5] > 0) && x[5] > 0))) dizin[kok] = x;   // kökte stokta olan varyant öne çıkar
    });
    // Barkod yazılırsa da ürün bulunur (sonuçta SKU yazılır)
    k.urunler.forEach(function (x) {
      var b = String(x[7] || '').replace(/\s+/g, '');
      if (/^\d{8,14}$/.test(b) && !dizin[b]) dizin[b] = x;
    });
    katalog = { guncelleme: k.guncelleme, alinma: k.alinma || 0, dizin: dizin };
  }
  function katalogHazirla(sor) {
    if (katalogSoz) return katalogSoz;
    katalogSoz = idbOku('katalog').then(function (k) {
      if (k) katalogKur(k);
      if (sor && (!k || Date.now() - (k.alinma || 0) > KATALOG_TAZE)) {
        sor({ islem: 'katalog', guncelleme: k ? k.guncelleme : '' }).then(function (r) {
          if (r && Array.isArray(r.urunler) && r.urunler.length) {
            var y = { guncelleme: r.guncelleme, alinma: Date.now(), urunler: r.urunler };
            katalogKur(y); idbYaz('katalog', y);
          } else if (r && r.ayni && k) { k.alinma = Date.now(); idbYaz('katalog', k); }
        }).catch(function () {});
      }
      return katalog;
    });
    return katalogSoz;
  }
  function katalogBul(kod) {
    var x = katalog && katalog.dizin[kod];
    if (!x) return null;
    return { sku: x[0], cins: x[1], en: x[2] || 0, boy: x[3] || 0, olcu: olcuYaz(x[2], x[3]), fiyat: x[4] || 0,
      stokta: x[5] > 0, stokAdet: Number(x[5]) || 0, gorsel: x[6] || '', barkod: x[7] || '', kaynak: 'katalog' };
  }
  window.hzKatalogHazirla = katalogHazirla;
  /** Kayda yazılacak kod: kısa yazım tam SKU'ya çevrilir (MERLAP 2/4 → MERLAP000002.04),
      barkod yazıldıysa katalogdaki SKU'su alınır. Tanınmayan yazım olduğu gibi kalır. */
  window.hzKayitKodu = function (kod) {
    var ham = String(kod || '').trim();
    if (!ham) return '';
    var duz = ham.replace(/\s+/g, '');
    if (/^\d{8,14}$/.test(duz)) { var b = katalog && katalog.dizin[duz]; return b ? String(b[0]) : ham; }
    var n = kodDuzelt(ham);
    if (!/^[A-Z]{3,8}\d{6}(\.\d{2,3})?$/.test(n)) return ham;
    var k = katalog && katalog.dizin[n];
    return k ? String(k[0]) : n;
  };

  /* Belgede (teklif PDF'i) görünecek kod: yalnız SKU. Barkod katalogda varsa SKU'ya çevrilir, yoksa boş kalır;
     "etiketsiz", "yok", "-" gibi yazımlar boş sayılır. */
  window.hzSkuGoster = function (kod) {
    var k = String(kod || '').trim();
    if (!k) return '';
    var duz = k.toLocaleUpperCase('tr').replace(/İ/g, 'I').replace(/[^A-Z0-9]/g, '');
    if (!duz || /^(ETIKETSIZ|ETIKETYOK|YOK|KODYOK|SKUYOK|BARKODYOK)$/.test(duz) || /^[-–—.\s]+$/.test(k)) return '';
    if (/^\d{6,14}$/.test(duz)) { var x = katalog && katalog.dizin[duz]; return x ? String(x[0]) : ''; }
    return kodDuzelt(k);
  };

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
    var p = katalogHazirla(sor).then(function () {
      var k = katalogBul(kod);
      if (k) return k;
      return sitedenBul(kod).then(function (u) {
        if (u) return u;
        return sor({ islem: 'urunBul', q: kod }).then(function (r) {
          var x = r && r.urun;
          return x ? { sku: x.sku, cins: x.cins, en: x.en, boy: x.boy, olcu: olcuYaz(x.en, x.boy), fiyat: x.fiyat, stokta: !!x.stokta, barkod: x.barkod || '', gorsel: x.gorsel || '' } : null;
        });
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
    var hazir = katalogBul(kod);
    if (hazir) koy(hazir);
    else if (Object.prototype.hasOwnProperty.call(sonuclar, kod)) koy(sonuclar[kod]);
    else if (sor) window.hzUrunBul(kod, sor).then(koy, function () {});
  };
})();
