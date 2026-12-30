/* (0.1.5) بديل Tampermonkey لشاشة مسار جوه التطبيق: نفس دوال GM_* على جسر SMMasar. __ST = المخزن المحفوظ على الموبايل، __SB = عنوان السحابة.
   المفتاح الحقيقي ما بيوصلش للصفحة أبداً: السكربت بيبعت PHONEKEY والتطبيق بيبدّله وقت الطلب، وللدوال المسموحة بس. */
var __B = window.SMMasar, __n = 0, __w = {};
__B.addEventListener('message', function (e) { var m; try { m = JSON.parse(e.data); } catch (x) { return; } var o = m && __w[m.id]; if (!o) return; delete __w[m.id]; if (m.st > 0) { if (o.onload) o.onload({ status: m.st, responseText: m.t || '' }); } else if (m.to) { if (o.ontimeout) o.ontimeout({}); } else if (o.onerror) o.onerror({}); });
var unsafeWindow = window, define;
function GM_getValue(k, d) { return Object.prototype.hasOwnProperty.call(__ST, k) ? __ST[k] : d; }
function GM_setValue(k, v) { __ST[k] = v; __B.postMessage(JSON.stringify({ a: 'set', k: String(k), v: JSON.stringify(v === undefined ? null : v) })); }
function GM_xmlhttpRequest(o) { var id = 'g' + (++__n); __w[id] = o; __B.postMessage(JSON.stringify({ a: 'req', id: id, m: o.method || 'GET', u: String(o.url), h: o.headers || {}, d: o.data == null ? '' : String(o.data), to: o.timeout || 60000 })); }
function fetch(u, o) {   // نداءات السحابة الاحتياطية في السكربت (والتسليم قبل ما الصفحة تتقفل) على نفس الجسر
  if (String(u).indexOf(__SB + '/') !== 0) return window.fetch(u, o); o = o || {};
  return new Promise(function (ok, no) { GM_xmlhttpRequest({ method: o.method, url: u, headers: o.headers, data: o.body, onload: function (r) { ok({ ok: r.status >= 200 && r.status < 300, status: r.status, text: function () { return Promise.resolve(r.responseText); } }); }, onerror: function () { no(new Error('net')); }, ontimeout: function () { no(new Error('timeout')); } }); });
}
function GM_download(o) { __sv(o.url, o.name).then(function () { if (o.onload) o.onload(); }, function (e) { if (o.onerror) o.onerror(e); }); }
var __bl = {}, __cu = URL.createObjectURL.bind(URL);
URL.createObjectURL = function (b) { var u = __cu(b); if (b instanceof Blob) { __bl[u] = b; setTimeout(function () { delete __bl[u]; }, 120000); } return u; };
function __sv(u, name) {
  return Promise.resolve(__bl[u] || window.fetch(u).then(function (r) { return r.blob(); })).then(function (b) { return new Promise(function (ok, no) { var r = new FileReader(); r.onerror = no; r.onload = function () { __B.postMessage(JSON.stringify({ a: 'save', name: String(name || '').split('/').pop(), mime: b.type, data: String(r.result).split(',')[1] || '' })); ok(); }; r.readAsDataURL(b); }); });
}
(function () {   // ملفات الصفحة والسكربت (<a download>) ⇒ التنزيلات باسمها
  var c = HTMLElement.prototype.click, hit = function (a) { var h = String(a.href || ''); if (!a.hasAttribute('download') || !/^(blob|data):/.test(h)) return false; __sv(h, a.getAttribute('download')).catch(function () { __B.postMessage('{"a":"savefail"}'); }); return true; };
  HTMLAnchorElement.prototype.click = function () { if (hit(this)) return; return c.apply(this, arguments); };
  document.addEventListener('click', function (e) { var a = e.target && e.target.closest && e.target.closest('a[download]'); if (a && !e.defaultPrevented && hit(a)) e.preventDefault(); });
})();
