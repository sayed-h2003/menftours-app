// بيتحقن في أول الصفحة على الجهاز (Gateway.PrepareHtml) قبل أي كود للبرنامج:
//  · navigator.onLine: الصفحة مصدرها الجهاز نفسه، ومن غير شبكة ويندوز بيقول false ⇒ طابور المتصفح كان بيعترض النداء قبل ما يوصل القاعدة المحلية
//  · وضع الضغط (V4.893) معناه «السحابة مزحومة»: هنا أي خطأ 5xx بيتحسب ضغط بالغلط ⇒ شارة كدابة وتبطيء
//  · __MIRR_ERR(دالة): النداء ما لقاش مسار محلي (Apps Script مش موجود هنا) ⇒ السبب يتسجّل في mirror.log، والمستخدم يشوف الرسالة الصح:
//    جلسة منتهية ⇒ شاشة الدخول (أونلاين Apps Script هو اللي بيقولها، ومن غيره البرنامج كان بيفضل مفتوح وكل القراءات واقعة)
(function () {
  try { Object.defineProperty(navigator, 'onLine', { configurable: true, get: function () { return true; } }); } catch (e) {}
  // (0.3.7) PDF/الصورة: محرك الجهاز (WebView2 مخفي في البرنامج — Render.cs) لو موجود ومفتاحه مش مقفول ⇒ نفس نداء السحابة (/functions/v1/gas) بيتجاوب عليه محلياً؛
  //   غير كده (لينكس/مفتاح v960_off_lrender) ⇒ زي الأول: PDF صور صفحات في المتصفح (pdf_local_on)
  var LR = false; try { LR = window.__MIRROR_RENDER__ === true && localStorage.getItem('v960_off_lrender') !== '1'; localStorage.setItem('v893_off_shed', '1'); if (LR) localStorage.removeItem('pdf_local_on'); else localStorage.setItem('pdf_local_on', '1'); } catch (e) {}
  var F = window.fetch, last = null, by = {}, seen = {}, dead = {}, resuming = false, SESS = 'جلسة غير صالحة أو منتهية', CFG = /^(55000|0A000|42501|42P01|42883|PGRST\d+)$/;
  // أكواد وأسماء دوال بس؛ نص الخطأ لأكواد الإعداد وحدها، ومن غير أرقام ولا اللي بين الأقواس
  function clean(m) { return String(m || '').replace(/[«"'][^»"']*[»"']/g, '«…»').replace(/\S+@\S+/g, '…').replace(/[0-9٠-٩]{2,}/g, '#').slice(0, 110); }
  function log(fn, why) {
    var k = fn + '|' + why, t = Date.now(); if (seen[k] && t - seen[k] < 600000) return; seen[k] = t;
    try { F.call(window, '/_mirror/log', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ fn: String(fn).slice(0, 80), why: String(why).slice(0, 200) }), keepalive: true }).catch(function () {}); } catch (e) {}
  }
  // دوال القاعدة اللي Apps Script بيناديها بمفتاح الخادم ومقفولة على المستخدم ⇒ mirror_loc (98_read_only.sql) بتفحص صلاحيته وبتقرا على الجهاز
  var LOC = /\/rest\/v1\/rpc\/(aud_head|aud_page|aud_verify|ai_chat_list|ai_chat_get)$/, TOK = '';
  window.fetch = function (u, o) {
    if (typeof u === 'string' && u.indexOf('/rest/v1/audit_log?src=eq.main&username=eq.TelegramBot&') > 0) { u = u.slice(0, u.indexOf('audit_log?')) + 'rpc/mirror_loc'; o = Object.assign({}, o, { method: 'POST', body: '{"p_fn":"bot_rows"}' }); }   // الإحصائيات: إشعارات البوت
    var lm = typeof u === 'string' && LOC.exec(u);
    if (lm) { var lb = {}; try { lb = JSON.parse((o && o.body) || '{}'); } catch (e) {} u = u.slice(0, -lm[1].length) + 'mirror_loc'; o = Object.assign({}, o, { body: JSON.stringify({ p_fn: lm[1], p: lb }) }); }
    var p = F.apply(this, arguments), m = /\/rest\/v1\/rpc\/(\w+)/.exec(String((u && u.url) || u));
    // (0.4.3) مرفق ما اتفتحش: الشاشات بتعرض «HTTP 503» — هنا رسالة البوابة نفسها (مش متنزّل على الجهاز / مالكش صلاحية) توصل للمستخدم زي ما هي
    if (!m && /\/storage\/v1\/object\/authenticated\//.test(String((u && u.url) || u)) && !(o && o.method && o.method !== 'GET')) return p.then(function (r) {
      if (r.ok || !/json/.test(r.headers.get('content-type') || '')) return r;
      return r.clone().json().then(function (j) { return j && (j.mirror || j.offline) && (j.msg || j.error) || ''; }, function () { return ''; }).then(function (t) { if (t) throw new Error(t); return r; });
    });
    if (m) try {
      var fn = m[1], tok = ''; try { var b = JSON.parse((o && o.body) || '{}'); if (b.p_fn) fn = String(b.p_fn); else if (b.p_op) fn += ':' + b.p_op; } catch (e) {} try { tok = String(o.headers.Authorization || '').replace(/^Bearer /, ''); if (tok && tok !== (window.__SUPA_PUB || {}).anon) TOK = tok; } catch (e) {}
      p.then(function (r) {
        if (r.status === 401 && tok) dead[tok.slice(-24)] = 1;
        if (r.status >= 400) r.clone().json().then(function (j) {
          var c = String((j && j.code) || ''), msg = String((j && j.message) || ''); by[fn] = { at: Date.now(), w: r.status + ' ' + c + (CFG.test(c) ? ' ' + clean(msg) : '') };
          if (/^(P0001|42501)$/.test(c)) last = { m: msg, at: Date.now() }; else if (!/^(42501|P0001)$/.test(c)) log(fn, by[fn].w);
        }, function () { by[fn] = { at: Date.now(), w: 'http ' + r.status }; log(fn, by[fn].w); });
      }, function () {});
    } catch (e) {}
    return p;
  };
  // (0.4.3) شعار الشركة: رابطه العام بيشاور على السحابة ⇒ لو ما اتحمّلش يتجاب من الجهاز (مرة واحدة لكل صورة)
  document.addEventListener('error', function (e) {
    var t = e.target, x = t && t.tagName === 'IMG' && /^https:\/\/[^\/]+(\/storage\/v1\/object\/public\/logos\/[^?#]+)/.exec(t.src || ''); if (!x || t.__mirrLogo) return; t.__mirrLogo = 1; t.src = x[1];
  }, true);
  function expired() {
    var t = String(window.authToken || ''); if (!t) return false; if (dead[t.slice(-24)]) return true;
    try { var b = t.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'); while (b.length % 4) b += '='; return JSON.parse(atob(b)).exp * 1000 < Date.now(); } catch (e) { return false; }
  }
  function relogin() {   // مفتاح «تذكّر الجهاز» الأول؛ مش نافع ⇒ شاشة الدخول
    if (resuming || window._sessExpiredShown || !window.authToken) return; resuming = true;
    var end = function (ok) { resuming = false; if (!ok && window.authToken && typeof window._handleSessErr_ === 'function') { log('session', 'انتهت ومفتاح الجهاز مش نافع ⇒ شاشة الدخول'); window._handleSessErr_({ message: SESS }); } };
    try { if (typeof window._sessResume_ === 'function') window._sessResume_(end); else end(false); } catch (e) { end(false); }
  }
  window.__MIRR_ERR = function (fn, why) {
    var x = last, t = Date.now(), S = window.__SRC || [], s = null, i; last = null;
    for (i = S.length - 1; i >= 0 && t - S[i][4] < 60000; i--) if (S[i][1] === 'as' && (S[i][0] === fn || (!s && t - S[i][4] < 300))) { s = S[i]; if (s[0] === fn) break; }
    var w = s && !why ? String(s[3] || '') : '', d = by[fn] && t - by[fn].at < 60000 ? by[fn].w : '';
    if (expired()) { log(fn, 'الجلسة منتهية'); relogin(); return SESS; }
    log(fn || '?', 'مالهاش مسار محلي: ' + (d || (/^(soft|محلي)/.test(w) ? clean(w.replace(/^soft: (P0001).*/, '$1')) : w.slice(0, 40)) || (why ? clean(why) : 'Apps Script بس')));
    if (x && t - x.at < 1500) return x.m;
    return /^محلي: (?!GAS_|كتابة|فشل)/.test(w) && t - s[4] < 1500 ? w.slice(6) : '';
  };
  // ── Apps Script مش موجود على الجهاز: القراية بمحرك البرنامج نفسه (نفس كود .gs فوق القاعدة المحلية، وضع قراءة بس)، والإكسل بيتبني هنا ──
  //   بالاسم علشان دالة كتابة ما ترجّعش «تم» كداب: أي اسم مش قراية ⇒ رسالة الإنترنت
  var READ = /^(get|list|find|is|check)[A-Z]|^(audList2|audStatus|audVerify|snapPoints|snapRowList|glReconLast|ai(ChatList|ChatOpen|GetSettings))$/;   // glReconLast: «آخر مطابقة» من إعدادات الحسابات (0.3.4)
  function xl(title, sub, cols, rows, tot, sheet, name) {
    if (!window.ExcelJS) return Promise.reject(new Error('تعذّر تحميل أداة الإكسل'));
    var wb = new window.ExcelJS.Workbook(), ws = wb.addWorksheet(sheet, { views: [{ rightToLeft: true, state: 'frozen', ySplit: sub ? 3 : 2 }] }), n = Math.max(1, cols.length), line = { style: 'thin', color: { argb: 'FFCBD5D1' } }, box = { top: line, left: line, bottom: line, right: line };
    var head = function (t, sz) { var r = ws.addRow([t]); ws.mergeCells(r.number, 1, r.number, n); r.getCell(1).font = { bold: true, size: sz }; r.getCell(1).alignment = { horizontal: 'center', vertical: 'middle' }; };
    head(title, 16); if (sub) head(sub, 11);
    var put = function (v, st) { var r = ws.addRow(v.map(function (x) { return x == null ? '' : x; })); for (var i = 1; i <= n; i++) { var c = r.getCell(i); c.border = box; c.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }; if (st) { c.font = { bold: true, color: { argb: st[0] } }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: st[1] } }; } } };
    put(cols, ['FFFFFFFF', 'FF0D6B5C']); rows.forEach(function (r) { put(cols.map(function (c, i) { return Array.isArray(r) ? r[i] : (r || {})[c]; })); }); if (tot) put(tot, ['FF000000', 'FFE6F2EF']);
    cols.forEach(function (c, i) { var w = String(c).length; rows.slice(0, 300).forEach(function (r) { w = Math.max(w, String((Array.isArray(r) ? r[i] : (r || {})[c]) || '').length); }); ws.getColumn(i + 1).width = Math.min(45, w + 4); });
    return wb.xlsx.writeBuffer().then(function (b) {
      var u8 = new Uint8Array(b), s = ''; for (var i = 0; i < u8.length; i += 32768) s += String.fromCharCode.apply(null, u8.subarray(i, i + 32768));
      return { success: true, url: URL.createObjectURL(new Blob([u8], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })), b64: btoa(s), fileId: '', fileName: String(name || title).replace(/[\\\/:*?"<>|]/g, '-') + '_' + new Date().toISOString().slice(0, 10) };
    });
  }
  var LOCAL = {
    exportTransportAccountsExcel: function (d) { return xl(d.title || 'حسابات النقل', d.subtitle || '', d.columns || [], d.rows || [], d.totalsRow, 'النقل').then(function (r) { return r.url; }); },
    exportMovementExcel: function (rows, cols, title) {
      var K = { 'رقم الإشعار': 'bookingId', 'التاريخ': 'movementDate', 'الوقت': 'movementTime', 'نوع التحرك': 'movementType', 'العميل': 'client', 'الشركة المصرية': 'company', 'الوكيل السعودي': 'agent', 'المشرف': 'supervisor', 'عدد الباصات': 'buses', 'العدد': 'count' };
      return xl(title || 'تقرير التحركات', '', cols || [], (rows || []).map(function (r) { return (cols || []).map(function (c) { return (r || {})[K[c]] || ''; }); }), null, 'تقرير التحركات');
    },
    exportToProfessionalExcelV4: function (d) { var f = d.filters || {}, t = f.fromDate && f.toDate ? 'الفترة من ' + f.fromDate + ' إلى ' + f.toDate : f.fromDate ? 'من ' + f.fromDate : f.toDate ? 'حتى ' + f.toDate : 'تقرير إشعارات العمرة'; return xl(t, '', d.columns || [], d.rows || [], null, 'الإشعارات', 'تقرير_الإشعارات'); },
    deleteTempFile: function () { return Promise.resolve({ success: true }); }   // ملف مؤقت على Drive ما اتعملش أصلاً
  };
  window.__MIRR_CALL = function (fn, args, onS, onF, uo) {
    // (0.3.6) الرسالة حسب الحالة (فصحى): مفيش إنترنت ≠ النت شغال والسحابة لا تستجيب (الحالة من /_mirror/status تحت)
    var NEED = window.__MIRR_NET === 'cloud_down' ? 'الخدمة متوقفة لأن السحابة لا تستجيب — ستعود تلقائياً عند عودتها' : 'يلزم الاتصال بالإنترنت لتنفيذ هذه العملية — نفّذها عند عودة الاتصال';
    var a = Array.prototype.slice.call(args, 1), pub = window.__SUPA_PUB || {}, bad = function (e) { var m = String((e && e.message) || e || ''); setTimeout(function () { if (onF) onF(new Error(/^(صلاحية|هذه الشاشة|ليس لديك|غير مصرح)/.test(m) ? m : window.__MIRR_ERR(fn, m) || NEED), uo); }, 0); };
    var ok = function (d) { try { if (onS) onS(d === undefined ? null : d, uo); } catch (e) { console.error(fn, e); } };
    if (Object.prototype.hasOwnProperty.call(LOCAL, fn)) { LOCAL[fn].apply(null, a).then(ok, bad); return; }
    // (0.3.6) وضع الطوارئ شغال ⇒ الدوال دي بتروح للبوابة المحلية (/functions/v1/gas) اللي بتنادي الخدمة من الجهاز: تليجرام (اختبار) والمحاسب الذكي. أي حاجة تانية زي الأول
    if (window.__MIRR_EM && TOK && /^(testTgNoticeBot|testTgAlertGroups|aiChat(Send|Step|Open|List|Delete)|aiGetSettings)$/.test(fn)) {
      F.call(window, '/functions/v1/gas', { method: 'POST', headers: { Authorization: 'Bearer ' + TOK, 'Content-Type': 'application/json' }, body: JSON.stringify({ fn: fn, args: a }) }).then(function (r) { return r.json(); }).then(function (j) { if (j && j.ok) ok(j.d); else bad(new Error((j && (j.error || j.msg)) || NEED)); }, bad); return;
    }
    if (!READ.test(fn) || !window.__gasLocal || !TOK || expired()) { bad(); return; }
    window.__gasLocal.run({ fn: fn, args: a, raw: false, url: pub.url, anon: pub.anon, token: TOK, timeout: 60000, roRpc: /^rpc\/(aud_head|aud_page|aud_verify|ai_chat_list|ai_chat_get)$/ }).then(ok, bad);
  };
  // ── (0.3.7) الصورة من محرك الجهاز: hbnImg4k_/_exportFullHtmlAsImage_ في الواجهة بينادوا دول لو موجودين (داخل نسخة الجهاز بس) — تعذّر ⇒ html2canvas زي الأول
  function pngLocal(html, name, w, sc) {
    if (!LR || !TOK || expired()) return Promise.reject(new Error('local render off'));
    return F.call(window, '/_mirror/render', { method: 'POST', headers: { Authorization: 'Bearer ' + TOK, 'Content-Type': 'application/json' }, body: JSON.stringify({ as: 'png', html: String(html), name: String(name || 'صورة'), width: w, scale: sc }) })
      .then(function (r) { return r.json().then(function (j) { return { st: r.status, j: j || {} }; }); })
      .then(function (x) { if (x.st !== 200 || !x.j.ok || !x.j.b64) throw new Error((x.j && (x.j.why || x.j.error)) || ('http ' + x.st)); var bin = atob(x.j.b64), u8 = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i); return new Blob([u8], { type: 'image/png' }); });
  }
  if (LR) {
    // كشوف الفنادق (hbnImg4k_): صورة واحدة بعرض W×مقياس 3840/W (زي 4K بتاعت الواجهة) ⇒ نفس المخرجات: نافذة الخيارات (ask) أو تنزيل + نسخ للحافظة
    window.__MIRR_PNG__ = function (docHtml, name, btn, opts) {
      opts = opts || {}; var W = opts.w || 1100, sc = Math.min(4, Math.max(1, Math.round(3840 / W * 100) / 100)), back = function (e) { log('render:png', String((e && e.message) || e)); try { if (typeof window.hbnImg4k_ === 'function') window.hbnImg4k_(docHtml, name, btn, Object.assign({}, opts, { noLocal: true })); } catch (e2) {} };
      try { btn.disabled = true; } catch (e) {} if (typeof showToast === 'function') showToast('⏳ جارٍ تجهيز الصورة من الجهاز…');
      var clipRes = null, clipP = new Promise(function (res) { clipRes = res; }), clipOk = false, clipDone = Promise.resolve();
      try { if (!opts.ask && navigator.clipboard && window.ClipboardItem) clipDone = navigator.clipboard.write([new ClipboardItem({ 'image/png': clipP })]).then(function () { clipOk = true; }, function () {}); } catch (eC) {}
      return pngLocal(docHtml, name, W, sc).then(function (bl) {
        try { btn.disabled = false; } catch (e) {} try { clipRes(bl); } catch (e) {}
        var base = String(name || 'تقرير').replace(/[\\/:*?"<>|]+/g, ' '), f = (typeof File === 'function') ? new File([bl], base + '.png', { type: 'image/png' }) : null, dims = Math.round(W * sc) + 'px';
        try { window.__hbnImg4kLast = { n: 1, dims: [dims], notes: ['من الجهاز'], blobs: [bl], local: true }; } catch (eL) {}
        if (opts.ask && f && typeof _imageActionSheet_ === 'function') { _imageActionSheet_([f], { dims: dims, seq: true }); return; }
        return Promise.race([clipDone, new Promise(function (r) { setTimeout(r, 3000); })]).then(function () {
          var u = URL.createObjectURL(bl), a = document.createElement('a'); a.href = u; a.download = base + '.png'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(u); }, 10000);
          if (typeof showToast === 'function') showToast(clipOk ? '✅ تم تنزيل الصورة ونسخها إلى الحافظة' : '✅ تم تنزيل الصورة');
        });
      }, function (e) { try { clipRes(new Blob([], { type: 'image/png' })); } catch (e3) {} try { btn.disabled = false; } catch (e4) {} back(e); });
    };
    // كشف حساب العميل وتقارير الحسابات (_exportFullHtmlAsImage_): ملفات ⇒ نفس cb(files)
    window.__MIRR_PNG_FILES__ = function (fullHtml, fileNameBase, opts) {
      var W = (opts && opts.cssWidth) || 960, sc = Math.min(4, Math.max(1, (opts && opts.fixedScale) || 3));
      return pngLocal(fullHtml, fileNameBase, W, sc).then(function (bl) { var nm = String(fileNameBase || 'تقرير').replace(/[\\/:*?"<>|]+/g, ' ') + '.png'; return [typeof File === 'function' ? new File([bl], nm, { type: 'image/png' }) : bl]; });
    };
  }
  // ── (0.3.4) شريط حالة الاتصال جوه الصفحة: بيفرّق «مفيش إنترنت» عن «النت شغال والسحابة/القاعدة مش بترد» (Online.cs عبر /_mirror/status)
  //    بيظهر بس في الحالتين دول (مش في الوضع المحلي الاختياري ولا لما السحابة شغالة)، وبيختفي لوحده أول ما الحالة ترجع ok. ما بيلمسش أي قراية.
  (function () {
    var el = null, cur = '';
    function draw(net, text) {
      if (net === cur) return; cur = net;
      if (net !== 'cloud_down' && net !== 'no_internet') { if (el) { el.remove(); el = null; } return; }
      if (!el) { el = document.createElement('div'); el.id = 'mirrNet'; el.dir = 'rtl'; el.setAttribute('role', 'status'); el.style.cssText = 'position:fixed;bottom:0;left:0;right:0;z-index:2147479000;padding:3px 12px;text-align:center;font:13px/1.6 system-ui,sans-serif;pointer-events:none;'; document.documentElement.appendChild(el); }
      el.style.background = net === 'cloud_down' ? '#ffedd5' : '#fee2e2'; el.style.color = net === 'cloud_down' ? '#9a3412' : '#991b1b'; el.textContent = text || '';
    }
    function tick() { F.call(window, '/_mirror/status').then(function (r) { return r.json(); }).then(function (j) { if (j && j.net) { window.__MIRR_NET = j.net; window.__MIRR_EM = !!(j.emergency && j.emergency.active); draw(j.net, j.netText); } try { if (j && j.update && window.__MIRR_UPD) window.__MIRR_UPD(j.update); } catch (e) {} }).catch(function () {}); }
    setTimeout(tick, 1500); setInterval(tick, 30000);
  })();
  // ── (0.4.1) نسخة ويندوز أحدث: شريط فوق الصفحة للمدير بس (status.update من نفس نداء شريط الحالة — مفيش نداء إضافي، والتقييم كل 10 دقايق بالكتير إلا لو الصفحة لسه ما عرضتش الرقم ده)
  //    «تحديث الآن» = /_mirror/admin/appupdate/run (نفس زر اللوحة؛ البوابة بتتأكد إنه مدير) · «لاحقاً» = مخفي لحد الفتح الجاي (sessionStorage) · وبعد التحديث «اتحدّث البرنامج إلى …» مرة واحدة. الإيقاف: localStorage.v041_off_mirupd='1'
  (function () {
    var el = null, shown = '', at = 0, S = window.sessionStorage;
    function off() { try { return localStorage.getItem('v041_off_mirupd') === '1'; } catch (e) { return false; } }
    function adm() { return !!(window.authToken || TOK) && !expired() && typeof window.hasPermission === 'function' && !!window.hasPermission('admin'); }
    function ss(k, v) { try { if (v === undefined) return S.getItem(k); S.setItem(k, v); } catch (e) { return null; } }
    function bar(id, text, btns, bg) {
      var d = document.createElement('div'); d.id = id; d.dir = 'rtl'; d.setAttribute('role', 'status');
      d.style.cssText = 'position:fixed;top:0;left:0;right:0;z-index:2147479500;display:flex;gap:10px;align-items:center;justify-content:center;flex-wrap:wrap;padding:6px 14px;background:' + (bg || '#0f3b5c') + ';color:#fff;font:14px/1.6 system-ui,sans-serif;box-shadow:0 2px 8px rgba(0,0,0,.25)';
      var t = document.createElement('span'); t.textContent = text; d.appendChild(t);
      btns.forEach(function (b) { var x = document.createElement('button'); x.type = 'button'; x.textContent = b[0]; x.style.cssText = 'border:1px solid rgba(255,255,255,.7);border-radius:6px;padding:2px 12px;font:inherit;cursor:pointer;background:' + (b[2] ? '#d4a017' : 'transparent') + ';color:' + (b[2] ? '#1e293b' : '#fff'); x.onclick = b[1]; d.appendChild(x); });
      (document.body || document.documentElement).appendChild(d); return d;
    }
    function run(v) {
      var b = el.querySelectorAll('button'), t = el.firstChild; b.forEach(function (x) { x.disabled = true; }); t.textContent = 'جارٍ تنزيل النسخة ' + v + ' ومطابقتها… قد يستغرق دقائق، ثم يُغلق البرنامج ويُفتح لوحده والبيانات كما هي.';
      F.call(window, '/_mirror/admin/appupdate/run', { method: 'POST', headers: { Authorization: 'Bearer ' + (window.authToken || TOK), 'X-Requested-With': 'SmartManagerMirror', 'Content-Type': 'application/json' }, body: '{}', cache: 'no-store' })
        .then(function (r) { return r.json(); }).then(function (j) { j = j || {}; t.textContent = j.msg || (j.ok ? 'تم.' : 'تعذّر التحديث.'); if (!j.ok) b.forEach(function (x) { x.disabled = false; }); else b[1].disabled = false; }, function () { t.textContent = 'تعذّر الوصول إلى بوابة الجهاز — جرّب تاني بعد شوية.'; b.forEach(function (x) { x.disabled = false; }); });
    }
    window.__MIRR_UPD = function (u) {
      if (off() || !u) return; var v = String(u.newer || '');
      if (u.updated && adm() && ss('mirr_upd_done') !== String(u.updated)) { ss('mirr_upd_done', String(u.updated)); var d = bar('mirrUpdDone', 'اتحدّث البرنامج إلى ' + u.updated + ' ✓', [['تمام', function () { d.remove(); }]], '#0d6b5c'); setTimeout(function () { try { d.remove(); } catch (e) {} }, 90000); }
      if (el && shown === v && Date.now() - at < 600000) return; at = Date.now();   // نفس الرقم معروض ⇒ ما نعيدش التقييم قبل 10 دقايق
      if (!v || !adm() || ss('mirr_upd_later') === v) { if (el) { el.remove(); el = null; shown = ''; } return; }
      if (el && shown === v) return; if (el) el.remove(); shown = v;
      el = bar('mirrUpd', 'نسخة ويندوز جديدة ' + v + ' متاحة', [['تحديث الآن', function () { run(v); }, true], ['لاحقاً', function () { ss('mirr_upd_later', v); el.remove(); el = null; shown = ''; }]]);
    };
  })();
  // النسخ الاحتياطية القديمة فيها هاشات كلمات سر: بعد ما نسخة نضيفة تتعمل ويتأكد منها، نعرض على المدير مسحها. «بعدين» = نسأل تاني بعد أسبوع
  (function () {
    var K = 'mirr_oldbk_at', tm = setInterval(function () {
      if (!TOK || expired()) return; clearInterval(tm); if (Date.now() - (+localStorage.getItem(K) || 0) < 7 * 864e5) return;
      var H = { Authorization: 'Bearer ' + TOK, 'Content-Type': 'application/json' };
      fetch('/_mirror/oldbackups', { headers: H }).then(function (r) { return r.json(); }).then(function (j) {
        var f = (j && j.files) || []; if (!f.length) return; var d = function (n) { return n.slice(4, 14).split('-').reverse().join('/'); };
        var o = document.createElement('div'); o.id = 'mirrOldBk'; o.dir = 'rtl'; o.setAttribute('role', 'dialog'); o.style.cssText = 'position:fixed;left:16px;bottom:16px;z-index:2147480000;width:min(400px,calc(100vw - 32px));background:#fff;color:#1e293b;border:1px solid #cbd5e1;border-radius:10px;padding:16px;box-shadow:0 8px 24px rgba(15,23,42,.18);font-size:14px;line-height:1.7;';
        o.innerHTML = '<b>النسخ الاحتياطية القديمة على الجهاز</b><p style="margin:6px 0 12px"></p><div style="display:flex;gap:8px"><button type="button" class="btn btn-danger btn-sm"></button><button type="button" class="btn btn-outline-secondary btn-sm">بعدين</button></div>';
        var p = o.querySelector('p'), b = o.querySelectorAll('button');
        p.textContent = (f.length === 1 ? 'نسخة واحدة (' + d(f[0]) : (f.length === 2 ? 'نسختين' : f.length + (f.length > 10 ? ' نسخة' : ' نسخ')) + ' (من ' + d(f[0]) + ' لحد ' + d(f[f.length - 1])) + '، حوالي ' + j.mb + ' ميجا) فيها كلمات سر مشفّرة. اتعملت نسخة جديدة من غيرها واتأكدنا إنها بتترجع: ' + j.clean + '. لو مسحت القديمة مش هتقدر ترجع لبيانات الأيام دي من الجهاز.';
        b[0].textContent = 'امسح النسخ القديمة'; b[1].onclick = function () { localStorage.setItem(K, Date.now()); o.remove(); };
        b[0].onclick = function () { b[0].disabled = b[1].disabled = true; fetch('/_mirror/oldbackups', { method: 'POST', headers: H, body: JSON.stringify(f) }).then(function (r) { return r.json(); }).then(function (x) { p.textContent = x.ok ? 'اتمسح ' + x.n + '. النسخة الجديدة موجودة في فولدر النسخ.' : 'اتمسح ' + (x.n || 0) + '، و' + (x.failed || 'الباقي') + ' ما اتمسحش. اتأكد إن فولدر النسخ متوصل وجرّب تاني.'; b[0].remove(); b[b.length - 1].textContent = 'تمام'; b[1].disabled = false; b[1].onclick = function () { o.remove(); }; }, function () { p.textContent = 'ما قدرناش نمسح النسخ. جرّب تاني بعد شوية.'; b[0].disabled = b[1].disabled = false; }); };
        document.body.appendChild(o);
      }).catch(function () {});
    }, 20000);
  })();
})();
