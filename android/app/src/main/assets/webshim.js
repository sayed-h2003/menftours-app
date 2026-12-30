/* (0.1.3) اللي أندرويد WebView مش بيدعمه من المتصفح: window.print() و navigator.share وأسماء الملفات اللي بتتنزّل من الصفحة — بيتحوّلوا للتطبيق على جسر SMPhone. بيتحقن قبل أي سكربت في الصفحة. */
(function () {
  'use strict'; var P = null; try { P = window.SMPhone || window.parent.SMPhone; } catch (e) {} if (!P || window.__smpShim) return;
  var n = 0, wait = {};
  P.addEventListener('message', function (e) { var m; try { m = JSON.parse(e.data); } catch (x) { return; } if (m && m.ev === 'shim' && wait[m.id]) { var f = wait[m.id]; delete wait[m.id]; f(m); } });
  function call(o, cb) { o.id = 's' + (++n) + '_' + Date.now(); wait[o.id] = cb; P.postMessage(JSON.stringify(o)); }
  function nat(o) { return new Promise(function (ok, no) { call(o, function (m) { if (m.ok) ok(); else no(new DOMException('clipboard', 'NotAllowedError')); }); }); }
  function b64(blob) { return new Promise(function (ok, no) { var r = new FileReader(); r.onload = function () { ok(String(r.result).split(',')[1] || ''); }; r.onerror = no; r.readAsDataURL(blob); }); }
  function land(d) { var t = ''; try { d.querySelectorAll('style').forEach(function (s) { t += s.textContent; }); } catch (e) {} var pg = t.match(/@page[^{]*\{[^}]*\}/g) || []; return pg.length > 0 && /landscape/i.test(pg[pg.length - 1]); }
  // نسخة ثابتة من مستند الإطار: الصور المؤقتة والرسومات والقيم المكتوبة جواها، ومن غير سكربتات (علشان ما تطبعش تاني)
  function snap(w) {
    var d = w.document, c = d.documentElement.cloneNode(true), a = d.querySelectorAll('canvas'), b = c.querySelectorAll('canvas'), i, jobs = [];
    for (i = 0; i < a.length; i++) try { var im = d.createElement('img'); im.src = a[i].toDataURL('image/png'); im.className = a[i].className; im.setAttribute('style', a[i].getAttribute('style') || ''); if (!im.style.width) im.style.width = a[i].getBoundingClientRect().width + 'px'; b[i].replaceWith(im); } catch (e) {}
    var fa = d.querySelectorAll('input,textarea,select'), fb = c.querySelectorAll('input,textarea,select');
    for (i = 0; i < fa.length; i++) { if (fa[i].tagName === 'TEXTAREA') fb[i].textContent = fa[i].value; else if (fa[i].tagName === 'SELECT') [].forEach.call(fb[i].options, function (o, k) { o.toggleAttribute('selected', k === fa[i].selectedIndex); }); else { fb[i].setAttribute('value', fa[i].value); fb[i].toggleAttribute('checked', !!fa[i].checked); } }
    c.querySelectorAll('script').forEach(function (s) { s.remove(); });
    c.querySelectorAll('img[src^="blob:"]').forEach(function (g) { jobs.push(w.fetch(g.getAttribute('src')).then(function (r) { return r.blob(); }).then(b64ty).then(function (u) { g.setAttribute('src', u); }).catch(function () {})); });
    return Promise.all(jobs).then(function () { return '<!DOCTYPE html>' + c.outerHTML; });
  }
  function b64ty(b) { return b64(b).then(function (x) { return 'data:' + (b.type || 'image/png') + ';base64,' + x; }); }
  function after(w) { return function () { try { w.dispatchEvent(new w.Event('afterprint')); } catch (e) {} }; }
  function install(w, kind, fr) {
    try { if (w.__smpShim) return; Object.defineProperty(w, '__smpShim', { value: 1 }); } catch (e) { return; }   // موقع تاني ⇒ مالناش دعوة
    w.print = function () {
      var d = w.document, o = { a: 'print', kind: kind, title: String((d && d.title) || document.title || '').slice(0, 120), land: land(d) };
      try { w.dispatchEvent(new w.Event('beforeprint')); } catch (e) {}
      if (kind !== 'html') { call(o, after(w)); return; }
      snap(w).then(function (h) { o.html = h; o.base = String(document.baseURI || location.href); call(o, after(w)); }, function () { call({ a: 'print', kind: 'fail' }, function () {}); });
    };
    try { links(w); } catch (e) {}
    ['showSaveFilePicker', 'showDirectoryPicker', 'showOpenFilePicker'].forEach(function (k) { try { if (w[k]) w[k] = undefined; } catch (e) {} });   // «حفظ باسم» في WebView بتتلغي لوحدها ⇒ الصفحة تنزّل عادي
    try {   // WebView بيرفض النسخ للحافظة حتى بعد لمسة المستخدم ⇒ التطبيق بينسخ
      var cb = w.navigator.clipboard, wt = cb && cb.writeText; if (wt) cb.writeText = function (t) { t = String(t); return wt.call(cb, t).catch(function () { return nat({ a: 'copy', t: t }); }); };
      // نسخ صورة (إيصال/بيان/كارت…) أو نص منسّق: WebView ما بينفّذوش أصلاً ⇒ على التطبيق على طول. الصورة ممكن تكون وعد لسه بيتجهّز
      if (!w.ClipboardItem) w.ClipboardItem = function (o) { this.types = Object.keys(o); this.getType = function (t) { return Promise.resolve(o[t]).then(function (v) { return typeof v === 'string' ? new w.Blob([v], { type: t }) : v; }); }; };
      if (cb) cb.write = function (l) {
        var it = l && l[0], ty = [].slice.call((it && it.types) || []), im = ty.filter(function (t) { return /^image\//.test(t); })[0]; if (!ty.length) return Promise.reject(new TypeError('clipboard'));
        if (im) return Promise.resolve(it.getType(im)).then(function (b) { return b64(b).then(function (d) { return nat({ a: 'copyimg', mime: b.type || im, data: d }); }); });
        var g = function (t) { return ty.indexOf(t) < 0 ? Promise.resolve('') : Promise.resolve(it.getType(t)).then(function (b) { return b.text(); }); };
        return Promise.all([g('text/plain'), g('text/html')]).then(function (x) { return nat({ a: 'copy', t: x[0] || x[1].replace(/<[^>]+>/g, ' '), h: x[1] }); });
      };
    } catch (e) {}
    try {   // الطريقة القديمة (تحديد ثم نسخ): لو المتصفح رفض ⇒ التطبيق بينسخ النص المحدد
      var ex = w.Document.prototype.execCommand; w.Document.prototype.execCommand = function (c) {
        var r = false; try { r = ex.apply(this, arguments); } catch (e) {} if (r || !/^copy$/i.test(String(c))) return r;
        var a = this.activeElement, t = ''; try { if (a && /^(TEXTAREA|INPUT)$/.test(a.tagName)) t = a.value.slice(a.selectionStart, a.selectionEnd); } catch (e) {} t = t || String(w.getSelection() || ''); if (!t) return false; nat({ a: 'copy', t: t }).catch(function () {}); return true;
      };
    } catch (e) {}
    var op = w.open; w.open = function () { var x = op.apply(w, arguments); if (x && x !== w) install(x, 'pop'); return x; };
    try {
      var de = Object.getOwnPropertyDescriptor(w.HTMLIFrameElement.prototype, 'contentWindow');
      Object.defineProperty(w.HTMLIFrameElement.prototype, 'contentWindow', { configurable: true, enumerable: true, get: function () { var x = de.get.call(this); if (x) { if (/^(blob:|data:application\/pdf)/.test(this.src || '')) pdf(this, x); else install(x, 'html'); } return x; } });
    } catch (e) {}
    try {
      w.Navigator.prototype.canShare = function (o) { return !!o && (o.files ? o.files.length > 0 && o.files.length <= 30 : !!(o.text || o.url || o.title)); };
      w.Navigator.prototype.share = function (o) {
        o = o || {}; if (!w.navigator.canShare(o)) return Promise.reject(new TypeError('share')); var f = [].slice.call(o.files || []);
        return Promise.all(f.map(function (x) { return b64(x).then(function (d) { return { name: x.name || 'file', mime: x.type || 'application/octet-stream', data: d }; }); })).then(function (l) {
          return new Promise(function (ok, no) { call({ a: 'share', files: l, title: String(o.title || ''), text: [o.text, o.url].filter(Boolean).join('\n') }, function (m) { if (m.ok) ok(); else no(m.why === 'abort' ? new DOMException('abort', 'AbortError') : new TypeError('share')); }); }); });
      };
    } catch (e) {}
  }
  // تنزيل ملف من الصفحة (<a download>): بيتقري فوراً باسمه قبل ما الصفحة تمسح الرابط المؤقت
  function dl(a) {
    var h = a && a.getAttribute && a.hasAttribute('download') ? String(a.href || '') : ''; if (!/^(blob|data):/.test(h)) return false; var nm = a.getAttribute('download') || '';
    a.ownerDocument.defaultView.fetch(h).then(function (r) { return r.blob(); }).then(function (b) { return b64(b).then(function (d) { P.postMessage(JSON.stringify({ a: 'save', name: nm, mime: b.type, data: d })); }); }).catch(function () { P.postMessage('{"a":"savefail"}'); }); return true;
  }
  function links(w) {
    var A = w.HTMLAnchorElement.prototype, c = w.HTMLElement.prototype.click, de = w.EventTarget.prototype.dispatchEvent;
    A.click = function () { if (!this.isConnected && dl(this)) return; return c.apply(this, arguments); };
    A.dispatchEvent = function (e) { if (!this.isConnected && e && e.type === 'click' && dl(this)) return true; return de.apply(this, arguments); };
    w.addEventListener('click', function (e) { var a = e.target && e.target.closest && e.target.closest('a[download]'); if (a && !e.defaultPrevented && dl(a)) e.preventDefault(); });
  }
  // إطار فيه ملف PDF (WebView ما بيعرضهوش) ⇒ الملف نفسه للطابعة
  function pdf(f, x) {
    try { if (x.__smpPdf === f.src) return; x.__smpPdf = f.src; } catch (e) { return; }
    x.print = function () { try { window.top.__smpPr = f.src; } catch (e) {} fetch(f.src).then(function (r) { return r.blob(); }).then(function (b) { return /pdf/.test(b.type) ? b64(b).then(function (d) { call({ a: 'print', kind: 'pdf', title: document.title, data: d }, after(x)); }) : snap(x).then(function (h) { call({ a: 'print', kind: 'html', title: document.title, html: h, base: location.href, land: land(x.document) }, after(x)); }); }).catch(function () { call({ a: 'print', kind: 'fail' }, function () {}); }); };
  }
  // معاينة PDF جوه الشاشة: WebView ما بيعرضش PDF ⇒ الظاهر بيتفتح في قارئ الموبايل، والمخفي (بتاع الطباعة) بيتساب
  if (window === window.top) window.__smpPdfAt = function (u) { if (window.__smpPr === u) return 'h'; var q = [window], w, i, l, r; while ((w = q.shift())) try { l = w.document.querySelectorAll('iframe,embed,object'); for (i = 0; i < l.length; i++) { if ((l[i].src || l[i].data) === u) { r = l[i].getBoundingClientRect(); return r.width > 60 && r.height > 60 && r.right > 0 && r.left < w.innerWidth && w.getComputedStyle(l[i]).visibility !== 'hidden' && w.getComputedStyle(l[i]).opacity !== '0' ? 'v' : 'h'; } try { if (l[i].contentDocument) q.push(de0(l[i])); } catch (e) {} } } catch (e) {} return 'n'; };
  function de0(f) { return f.contentDocument.defaultView; }
  install(window, window === window.top ? 'top' : 'html');
  // البرنامج نفسه إطار جوه الغلاف ⇒ لو السكربت ده ما اتحقنش فيه بنركّبه من هنا
  if (window === window.top) document.addEventListener('load', function (e) { var f = e.target; if (f && f.tagName === 'IFRAME') try { f.contentWindow.document && f.contentWindow; } catch (x) {} }, true);
})();
