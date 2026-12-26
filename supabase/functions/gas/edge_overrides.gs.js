/* ⚙️ (V4.445) تعريفات تُلحق بآخر كود Apps Script داخل Edge Function «gas» — آخر تعريف للدالة هو المعتمد.
   الهوية من JWT · كل نداءات Supabase عبر الشريط (__EDGE.req) · جداول طبقة التخزين والقيود من اللقطة · السجل عبر صادر audit. */
function requireAuth_(token) { var s = __EDGE.session(); if (!s || s.hb) throw new Error('جلسة غير صالحة أو منتهية - يرجى تسجيل الدخول مرة أخرى'); return s; }
function validateSession_(token) { var s = __EDGE.session(); return s && !s.hb ? s : null; }
function _supaReq_(method, path, body, prefer) { return __EDGE.req(method, path, body, prefer); }
function _stReadAll_(t) { return __EDGE.readTable(t); }
function _stVerFetch_(t) { var v = String(__EDGE.vers([t])[t] || '0'); try { _stTokPut_(t, v); } catch (e) {} return v; }
function _glStReadRows_(key) {
  var W = _glStW_(key), a = __EDGE.glRows(key), out = [];
  for (var i = 0; i < a.length; i++) { var raw = a[i]; if (!raw) throw new Error('GL_STORE: صف بلا raw'); out.push(_glStPad_(raw.map(_glStDec_), W)); }
  return out;
}
function _glStLoadRows_(key, v, putOk) { return _glStReadRows_(key); }
function logChange_(username, action, recordId, field, oldVal, newVal) {
  var s = function (v) { return v === undefined || v === null ? '-' : String(v); };
  _supaReq_('post', 'app_outbox', { kind: 'audit', payload: { user: username || 'غير معروف', action: action || '-', record: recordId || '-', field: field || '-', old: s(oldVal), 'new': s(newVal) } });
  try { _glMarkDirty_(action, recordId); } catch (e) {}
}
function __edgeEnd() {
  if (typeof _stEndRequest_ === 'function') _stEndRequest_();
  if (typeof _glStFlush_ === 'function') { if (_glStOn_()) _glStFlush_(); }
  // تغيّرت بيانات الحسابات ⇒ gl_aux (شاشات القراءة بـ Postgres) تُعاد بنفس الطلب بدل انتظار مشغّل الدقيقة
  if (__EDGE.propChanged('GL_DATA_VER') && typeof supaGlAuxSync_ === 'function') supaGlAuxSync_(true);
}
/* ⚙️ (V4.450) ملف برنامج الحجوزات يُقرأ من نسخة hb_snap (قراءة فقط) — أي كتابة به ⇒ غير مدعوم (يرجع لـApps Script) */
SpreadsheetApp = (function (base) {
  var ro = function (what) { return function () { __EDGE.unsup('كتابة بملف الحجوزات: ' + what); }; };
  var sheet = function (tbl, name) {
    var rows = null, load = function () { if (!rows) { rows = {}; __EDGE.hbRows(tbl).forEach(function (x) { rows[x[0]] = (x[1] || []).map(_stDec_); }); } return rows; };
    var last = function () { var m = 0; Object.keys(load()).forEach(function (k) { if (+k > m) m = +k; }); return m; };
    var lastC = function () { var m = 0; Object.keys(load()).forEach(function (k) { if (rows[k].length > m) m = rows[k].length; }); return m; };
    var range = function (r, c, nr, nc) {
      nr = nr || 1; nc = nc || 1;
      return { getValues: function () { var out = [], R = load(); for (var i = 0; i < nr; i++) { var src = R[r + i] || [], row = []; for (var j = 0; j < nc; j++) { var v = src[c - 1 + j]; row.push(v === undefined || v === null ? '' : v); } out.push(row); } return out; },
        getDisplayValues: function () { return this.getValues().map(function (rw) { return rw.map(String); }); }, getValue: function () { return this.getValues()[0][0]; },
        setValue: ro('setValue'), setValues: ro('setValues'), clearContent: ro('clearContent'), setNumberFormat: function () { return this; }, getNumRows: function () { return nr; } };
    };
    return { getName: function () { return name; }, getLastRow: last, getLastColumn: lastC, getMaxRows: last, getRange: range,
      getDataRange: function () { return range(1, 1, Math.max(1, last()), Math.max(1, lastC())); },
      appendRow: ro('appendRow'), insertRowAfter: ro('insertRow'), insertRowsAfter: ro('insertRows'), deleteRow: ro('deleteRow'), deleteRows: ro('deleteRows') };
  };
  var book = function (id) {
    var c = _glHbCfg_(), isSrc = id === (c.srcId || c.ssId), isMain = id === c.ssId;
    return { getId: function () { return id; }, getUrl: function () { return 'https://docs.google.com/spreadsheets/d/' + id; }, getName: function () { return 'hb'; },
      getSpreadsheetTimeZone: function () { return Session.getScriptTimeZone(); },
      getSheetByName: function (n) {
        if (isSrc && n === c.mk) return sheet('mk', n); if (isSrc && n === c.md) return sheet('md', n);
        if (isMain && n === c.pay) return sheet('pay', n); if (isMain && n === 'البيانات المحاسبية للدفعات') return sheet('meta', n); if (isMain && n === c.prof) return sheet('prof', n);
        __EDGE.unsup('ورقة «' + n + '» بملف الحجوزات');
      }, insertSheet: ro('insertSheet'), getSheets: function () { __EDGE.unsup('getSheets بملف الحجوزات'); } };
  };
  var inCfg = false;
  return Object.assign({}, base, { openById: function (id) {
    if (inCfg || !id) return base.openById(id);
    try { if (id === _glSSId_()) return base.openById(id); } catch (e0) {}   // ملف الحسابات نفسه ⇒ طبقة التخزين
    var c = null; inCfg = true;
    try { c = _glHbCfg_(); } catch (e) { c = null; } finally { inCfg = false; }
    if (c && (id === c.ssId || id === c.srcId)) return book(id);
    return base.openById(id);
  } });
})(SpreadsheetApp);
/* ⚙️ (V4.453) جلسة برنامج الحجوزات من رمز Supabase (مطالبة hb) بدل خصائص الجلسات — رمز برنامج العمرة بلا hb ⇒ غير مدعوم (يرتد لـApps Script).
   رموز برنامج الحجوزات لا تفتح دوال برنامج العمرة (requireAuth_ يرفضها). المستخدم من ورقة «المستخدمون» (طبقة التخزين hb_users) + سقف الدخول الموحّد. */
function checkSession(token) {
  var s = __EDGE.session(), h = s && s.hb;
  if (!h && s && s.username) {   // (V4.454) برنامج الحجوزات المضمَّن يستعمل رمز برنامج العمرة نفسه ⇒ نفس قواعد الدخول الموحّد (048 + hbSsoLogin)
    var P = String(s.permissions || '').split(',').map(function (x) { return x.trim(); }), adm = P.indexOf('admin') >= 0, cap = adm ? 'admin' : '';
    if (!adm) ['delete', 'edit', 'add', 'view'].some(function (c) { if (P.indexOf('hotels.' + c) >= 0) { cap = c; return true; } return false; });
    if (!cap) return { ok: false };
    h = { u: s.username, cap: cap, adm: adm };
  }
  if (!h || !h.u) __EDGE.unsup('جلسة برنامج الحجوزات');
  var sh = ensureUsersSheet_(), i = findUserRow_(sh, h.u), row = null;
  if (i !== -1) row = sh.getRange(i, 1, 1, 8).getValues()[0];
  else if (h.adm && sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, 8).getValues().some(function (r) { if (r[6] !== false && userRecordFromRow_(r).role === 'admin') { row = r; return true; } return false; });
  if (!row) return { ok: false };
  if (row[6] === false) return { ok: false };
  return safeReturn_({ ok: true, user: capUserBySso_(userRecordFromRow_(row), h.cap || null), sessionMinutes: getSessionDurationMinutes() });
}
/* اختبار محلي فقط (tools/hb_conn_test.mjs) — لا يُستدعى من الواجهة (الاسم ينتهي بـ _) */
function _hbConnTestWrite_() { var sh = openSourceSpreadsheet_().getSheetByName('حجوزات مكة'); sh.getRange(5, 16).setValue('ملغى'); return sh.getRange(5, 16).getValue(); }
/* ⚙️ (V4.455) lfFetch يبحث عن دالة القراءة بالاسم في globalThis — هنا الدوال داخل نطاق الحزمة ⇒ خريطة بأسماء LF_READ_ فقط */
function _lfG_() { var o = {}; Object.keys(LF_READ_).forEach(function (k) { try { var f = eval(k); if (typeof f === 'function') o[k] = f; } catch (e) {} }); return o; }
/* ⚙️ (V4.460) ورقة AuditLog للقراءة فقط من جدول audit_log (تُقرأ لوسم إشعارات البوت) — الكتابة عبر صادر audit كما سبق */
getSpreadsheet_ = (function (orig) {
  var vs = null;
  var audit = function () {
    if (vs) return vs;
    var r = _supaReq_('get', 'audit_log?src=eq.main&username=eq.TelegramBot&select=ts_str,username,action,record_id&order=rn.asc&limit=20000'), a = [];
    try { a = JSON.parse(r.text || '[]'); } catch (e) { a = []; }
    var rows = [['الوقت', 'المستخدم', 'الإجراء', 'السجل']].concat(a.map(function (x) { return [x.ts_str, x.username, x.action, x.record_id]; }));
    var rng = function (r0, c0, nr, nc) { nr = nr || 1; nc = nc || 1; return { getValues: function () { var o = []; for (var i = 0; i < nr; i++) { var src = rows[r0 - 1 + i] || [], w = []; for (var j = 0; j < nc; j++) w.push(src[c0 - 1 + j] === undefined ? '' : src[c0 - 1 + j]); o.push(w); } return o; },
      getDisplayValues: function () { return this.getValues().map(function (w) { return w.map(String); }); }, getValue: function () { return this.getValues()[0][0]; },
      setValue: function () { __EDGE.unsup('كتابة AuditLog'); }, setValues: function () { __EDGE.unsup('كتابة AuditLog'); } }; };
    vs = { getName: function () { return 'AuditLog'; }, getLastRow: function () { return rows.length; }, getLastColumn: function () { return 4; }, getRange: rng,
      getDataRange: function () { return rng(1, 1, rows.length, 4); }, appendRow: function () { __EDGE.unsup('كتابة AuditLog'); } };
    return vs;
  };
  return function () {
    var ss = orig.apply(this, arguments);
    return new Proxy(ss, { get: function (t, k) {
      if (k === 'getSheetByName') return function (n) { return n === 'AuditLog' ? audit() : t.getSheetByName(n); };
      var v = t[k]; return typeof v === 'function' ? v.bind(t) : v;
    } });
  };
})(getSpreadsheet_);

/* ===== 🤖 (V4.523) البوتات داخل Supabase (مسار ?botrun بدالة gas) — بدائل ما كان يعتمد على Google Drive =====
   • الملفات (تذكرة الإشعار · مستند المستضيف) ⇒ مخزن Supabase «bk-att» بمعرّف sb:<المسار> (الواجهة تفتحه وتدمجه بالـPDF منذ V4.499).
   • المستندات المُصدَرة (كشف/تأكيد/وصول/مطابقة) ⇒ ملف HTML بشريط «حفظ PDF» (runtime: pdfHtmlBlob) — لا محوّل Google.
   • قراءة الملفات بالذكاء الاصطناعي ⇒ Gemini مباشرة (الصور وPDF) بلا OCR درايف. */
function _edgeBot_() { return PropertiesService.getScriptProperties().getProperty('__EDGE_BOT') === '1'; }
// (V4.525) نداءات الواجهة لدوال الملفات/الذكاء الاصطناعي (قائمة محددة بدالة gas) ⇒ الملفات للمخزن أيضاً
function _edgeFiles_() { var P = PropertiesService.getScriptProperties(); return P.getProperty('__EDGE_BOT') === '1' || P.getProperty('__EDGE_FILES') === '1'; }
function _edgeSbFile_(path, name, blob) {
  var f = { getId: function () { return 'sb:' + path; }, getUrl: function () { return 'sb:' + path; }, getName: function () { return name; },
    setName: function (n) { name = String(n || name); return f; },   // الاسم المعروض يُسجَّل عند الإنشاء/الاعتماد (لا نداء إضافي لكل تسمية)
    setSharing: function () { return f; }, setTrashed: function () { try { _supaReq_('post', 'rpc/bk_att_bot', { p_op: 'del', p_path: path, p_name: '', p_mime: '' }); } catch (e) {} return f; },
    getBlob: function () { return blob; }, getMimeType: function () { return blob ? blob.getContentType() : ''; }, getParents: function () { return { hasNext: function () { return false; } }; }, moveTo: function () { return f; } };
  return f;
}
function _edgeSbFolder_(key) {
  return { getId: function () { return 'sb-folder:' + key; }, getName: function () { return key; }, getUrl: function () { return ''; },
    createFile: function (blob) {
      var P = PropertiesService.getScriptProperties(), base = String(P.getProperty('SUPA_URL') || '').replace(/\/+$/, ''), key2 = P.getProperty('SUPA_SERVICE_KEY');
      var ct = blob.getContentType() || 'application/octet-stream', nm = blob.getName() || 'ملف';
      var ext = (/\.([A-Za-z0-9]{1,5})$/.exec(nm) || [])[1] || (/pdf/.test(ct) ? 'pdf' : /png/.test(ct) ? 'png' : /webp/.test(ct) ? 'webp' : /html/.test(ct) ? 'html' : 'jpg');
      var path = 't/bot-' + Utilities.getUuid().replace(/-/g, '').slice(0, 24) + '.' + ext.toLowerCase();
      var r = UrlFetchApp.fetch(base + '/storage/v1/object/bk-att/' + path, { method: 'post', contentType: ct, payload: blob, muteHttpExceptions: true,
        headers: { Authorization: 'Bearer ' + key2, apikey: key2, 'x-upsert': 'true' } });
      if (r.getResponseCode() >= 300) throw new Error('تعذّر حفظ الملف بالمخزن (' + r.getResponseCode() + ') ' + String(r.getContentText()).slice(0, 120));
      var rr = _supaReq_('post', 'rpc/bk_att_bot', { p_op: 'add', p_path: path, p_name: nm, p_mime: ct });
      if (rr.code >= 300) throw new Error('تعذّر تسجيل الملف: ' + String(rr.text).slice(0, 120));
      return _edgeSbFile_(path, nm, blob);
    } };
}
var __appFolder0_ = _appFolder_, __finTicket0_ = finalizeTicketFile_, __appTrash0_ = _appTrash_, __tempShare0_ = (typeof ensureTempShareFolder_ === 'function') ? ensureTempShareFolder_ : null;
// 🖼️ (V4.526) الشعارات في مخزن عام «logos»: رابطها يعمل مباشرة في <img> بالواجهة، والخادم يحوّله data URI للطباعة
function _edgeLogoFolder_() {
  return { getId: function () { return 'sb-logos'; }, getName: function () { return 'logos'; }, getUrl: function () { return ''; },
    createFile: function (blob) {
      var P = PropertiesService.getScriptProperties(), base = String(P.getProperty('SUPA_URL') || '').replace(/\/+$/, ''), key2 = P.getProperty('SUPA_SERVICE_KEY');
      var ct = blob.getContentType() || 'image/png';
      if (!/^image\//.test(ct)) throw new Error('الشعار يجب أن يكون صورة');
      var ext = /png/.test(ct) ? 'png' : /webp/.test(ct) ? 'webp' : /svg/.test(ct) ? 'svg' : /gif/.test(ct) ? 'gif' : 'jpg';
      var path = 'l-' + Utilities.getUuid().replace(/-/g, '').slice(0, 24) + '.' + ext;
      var r = UrlFetchApp.fetch(base + '/storage/v1/object/logos/' + path, { method: 'post', contentType: ct, payload: blob, muteHttpExceptions: true, headers: { Authorization: 'Bearer ' + key2, apikey: key2, 'x-upsert': 'true' } });
      if (r.getResponseCode() >= 300) throw new Error('تعذّر حفظ الشعار بالمخزن (' + r.getResponseCode() + ') ' + String(r.getContentText()).slice(0, 120) + ' — هل شُغّل 134؟');
      var url = base + '/storage/v1/object/public/logos/' + path, f = { getId: function () { return url; }, getUrl: function () { return url; }, getName: function () { return path; }, setName: function () { return f; }, setSharing: function () { return f; }, setTrashed: function () { return f; }, getBlob: function () { return blob; } };
      return f;
    } };
}
_appFolder_ = function (key) { if (_edgeFiles_()) return (key && typeof key === 'object') ? key : ((key === 'LOGOS' || key === 'GLATT') ? _edgeLogoFolder_() : _edgeSbFolder_(String(key || 'TEMP'))); return __appFolder0_(key); };
finalizeTicketFile_ = function (tempFileId, notificationNumber, oldFileId) {
  if (/^sb:/.test(String(tempFileId || ''))) {   // ملف المخزن لا يُنقل: يُسمّى برقم الإشعار ويبقى بمساره
    var path = String(tempFileId).slice(3), nm = 'تذكرة ' + String(notificationNumber || '');
    try { _supaReq_('post', 'rpc/bk_att_bot', { p_op: 'name', p_path: path, p_name: nm, p_mime: '' }); } catch (e) {}
    if (oldFileId && /^sb:/.test(String(oldFileId)) && String(oldFileId) !== String(tempFileId)) { try { _supaReq_('post', 'rpc/bk_att_bot', { p_op: 'del', p_path: String(oldFileId).slice(3), p_name: '', p_mime: '' }); } catch (e2) {} }
    return { success: true, fileId: String(tempFileId), fileUrl: String(tempFileId), fileName: nm };
  }
  return __finTicket0_(tempFileId, notificationNumber, oldFileId);
};
_appTrash_ = function (x, opts) { if (x && typeof x === 'object' && /^sb:/.test(String(x.getId && x.getId()))) { x.setTrashed(true); return { ok: true }; } if (/^sb:/.test(String(x || ''))) { try { _supaReq_('post', 'rpc/bk_att_bot', { p_op: 'del', p_path: String(x).slice(3), p_name: '', p_mime: '' }); } catch (e) {} return { ok: true }; } return __appTrash0_(x, opts); };
// 🖨️ (V4.567) ملفات البوت جاهزة كما كانت (PDF نصّي / صورة PNG عالية الدقة): المستند يُبنى هنا ثم يحوّله محوّل Google (__EDGE.convert) —
//   بدل ملف HTML بشريط «حفظ PDF». تعذّر المحوّل ⇒ الصورة تسقط إلى PDF (كما بالكود الأصلي)، والـPDF إلى ملف HTML.
var __tgImg0_ = tgHtmlToImageBlob_, __glPng0_ = _glPdfToPng_;
tgHtmlToImageBlob_ = function (html, name) {
  if (!_edgeBot_()) return __tgImg0_(html, name);
  var b = __EDGE.convert({ as: 'png', html: String(html), name: String(name || 'صورة') });
  if (!b) throw new Error('تعذّر توليد الصورة الآن');
  var safe = (name || 'صورة').toString().replace(/[\\\/:*?"<>|]/g, '-').trim() || 'صورة'; b.setName(safe + '.png'); return b;
};
// (V4.962) تلميح المستند للمولّد بالكود: الدوال المنتِجة في .gs تنادي tgDocHint_({type, data}) قبل التحويل و tgDocHint_(null) بعده
tgDocHint_ = function (doc) { if (_edgeBot_() && typeof __EDGE !== 'undefined' && __EDGE.setDoc) __EDGE.setDoc(doc || null); };
_glPdfToPng_ = function (pdf) {
  if (!_edgeBot_()) return __glPng0_(pdf);
  if (!pdf || pdf.__pdfHtml) return null;
  if (pdf.__srcDoc) { var bd = __EDGE.convert({ as: 'png', html: pdf.__srcHtml, name: String(pdf.getName() || 'صورة'), doc: Object.assign({}, pdf.__srcDoc, { png: 'first' }) }); if (bd) return bd.setName(String(pdf.getName() || 'صورة').replace(/\.pdf$/i, '') + '.png'); }   // (V4.962) صفحة أولى بالمولّد بالكود (sendPhoto)
  var b = pdf.__srcHtml ? __EDGE.convert({ as: 'png', html: pdf.__srcHtml, name: String(pdf.getName() || 'صورة') }) : __EDGE.convert({ as: 'png', pdfB64: Utilities.base64Encode(pdf.getBytes()), name: String(pdf.getName() || 'صورة') });
  return b ? b.setName(String(pdf.getName() || 'صورة').replace(/\.pdf$/i, '') + '.png') : null;
};
// ورقة «Settings» بملف المصدر غير منقولة ⇒ (للبوتات هنا فقط) بادئة أرقام الحجز من إعدادات البرنامج (SRC_*_PREFIX)،
// وإن غابت تُستنتج من أحدث أرقام الحجوزات بالعمود C (الأغلب بين آخر 40 رقماً — أي بادئة الموسم الجاري)
var __srcConst0_ = getSourceConst_, __bkPrefix0_ = bookingPrefixFor_;
getSourceConst_ = function (ss, key) { if (_edgeBot_()) return ''; return __srcConst0_(ss, key); };
bookingPrefixFor_ = function (ss, city) {
  var p = __bkPrefix0_(ss, city); if (p || !_edgeBot_()) return p;
  try {
    var c = _hbConn_(), t = c && c.tabs ? c.tabs[city === 'المدينة' ? 'md' : 'mk'] : null, sh = t ? ss.getSheetByName(t.tab) : null, last = sh ? sh.getLastRow() : 0, cnt = {}, best = '', bn = 0, seen = 0;
    if (last >= 4) { var ids = sh.getRange(4, 3, last - 3, 1).getValues(); for (var i = ids.length - 1; i >= 0 && seen < 40; i--) { var m = /^(\D+?)\s*\d+$/.exec(String(ids[i][0] || '').trim()); if (!m) continue; seen++; cnt[m[1]] = (cnt[m[1]] || 0) + 1; if (cnt[m[1]] > bn) { bn = cnt[m[1]]; best = m[1]; } } }
    return bn >= 3 ? best : '';
  } catch (e) { return ''; }
};
// القراءة الضوئية الاحتياطية كانت عبر تحويل Drive ⇒ هنا نسخ نص الملف بـGemini (صور وPDF) ثم نفس قواعد الاستخلاص اليدوي
var __tgOcr0_ = tgOcrPdfToText_;
tgOcrPdfToText_ = function (blob) {
  if (!_edgeBot_()) return __tgOcr0_(blob);
  var keys = tgGeminiKeys_();
  if (!keys.length) throw new Error('القراءة الضوئية تحتاج مفتاح Gemini (الإعدادات ← الذكاء الاصطناعي)');
  var payload = JSON.stringify({ contents: [{ parts: [
    { inlineData: { mimeType: blob.getContentType() || 'application/pdf', data: Utilities.base64Encode(blob.getBytes()) } },
    { text: 'Transcribe ALL the text of this document exactly as it appears, line by line, top to bottom. Keep every number, date and reference unchanged. Output plain text only, no commentary.' }
  ] }], generationConfig: { temperature: 0 } });
  var last = '';
  for (var i = 0; i < keys.length; i++) {
    try {
      var call = tgGeminiCall_(keys[i], payload);
      if (!call.ok) { last = call.msg; continue; }
      var cand = call.body && call.body.candidates && call.body.candidates[0], parts = cand && cand.content && cand.content.parts || [];
      var txt = parts.map(function (p) { return p.text || ''; }).join('\n');
      if (txt) return txt;
    } catch (e) { last = e.message; }
  }
  throw new Error('تعذّرت قراءة الملف' + (last ? ' (' + String(last).slice(0, 120) + ')' : ''));
};

// حذف ملف مؤقت قديم: ملف المخزن يُعلَّم محذوفاً؛ ملف Drive قديم يُترك لتنظيف المجلد المؤقت الدوري (لا وصول لـDrive من هنا)
var __driveTrash0_ = _driveSafeTrash_;
_driveSafeTrash_ = function (fileId, folderId) {
  if (/^sb:/.test(String(fileId || ''))) { try { _supaReq_('post', 'rpc/bk_att_bot', { p_op: 'del', p_path: String(fileId).slice(3), p_name: '', p_mime: '' }); } catch (e) {} return true; }
  if (_edgeFiles_()) return false;
  return __driveTrash0_(fileId, folderId);
};

// 🤖 (V4.527) المحاسب الذكي هنا: جولة واحدة لكل خطوة (الواجهة تكرّر aiChatStep ما دام «continue») ⇒ لا إعادة تشغيل متراكمة داخل الطلب الواحد
AI_STEP_BUDGET_MS_ = -1;
// 👥 (V4.564) هنا لا توجد ورقة Users أصلاً ⇒ المستخدمون من القاعدة دائماً (كانت أزرار بوت الحسابات داخل بوت الحجوزات تتعطل بـ«sheet Users»)
_usersGrid_ = function () { return _usersData_(); };
// 📝 (V4.564) سجل التعديلات من البوت: إلحاق ذرّي بالقاعدة (hb_changelog_add، 170) بدل تحميل السجل كله (≈0.5 م.ب) لإضافة سطر — وبلا قفل الكتابة
var __hbLog0_ = hbLogChange_;
hbLogChange_ = function (user, type, ref, desc, oldVal, newVal, extra) {
  if (!_edgeBot_()) return __hbLog0_(user, type, ref, desc, oldVal, newVal, extra);
  extra = extra || {};
  var uname = (user && user.displayName) || (user && user.username) || (typeof user === 'string' ? user : 'غير معروف'), str = function (v) { return (v === null || v === undefined) ? '' : String(v); };
  _supaReq_('post', 'rpc/hb_changelog_add', { p: { r: ['', ref || '', str(extra.hotelRef), str(extra.clientName), desc || '', uname, type || '', str(oldVal), str(newVal), str(extra.recordKey || ref || '')] } });
  try { if (typeof hbGlLiveMark_ === 'function') hbGlLiveMark_(type); } catch (eG) {}
};
// آخر مجموعة شوهدت: كانت تُكتب خاصيةً مع كل رسالة بالمجموعة (كتابة ⇒ قفل) — هنا تُحدَّث عند تغيّر المجموعة أو كل 6 ساعات فقط
var __tgRem0_ = tgRememberChat_;
tgRememberChat_ = function (msg) {
  if (_edgeBot_()) { try { var c = (msg && msg.chat) || {}; if (!c.id || c.type === 'private') return; var CC = CacheService.getScriptCache(), ck = 'tgseenc_' + c.id;   // (V4.569) لكل مجموعة على حدة (كانت مجموعتان تتناوبان ⇒ كتابة بقفل مع كل رسالة)
    if (CC.get(ck)) return; CC.put(ck, '1', 21600); var cur = JSON.parse(PropertiesService.getScriptProperties().getProperty(TG_PROP_SEENCHAT_) || '{}'); if (String(cur.id || '') === String(c.id) && (Date.now() - (+cur.ts || 0)) < 21600000) return; } catch (e) {} }
  return __tgRem0_(msg);
};
// ⚖️ (V4.564) حدّ موارد الدالة: هذه الأوامر كانت تحمّل قيود الحسابات العامة كلها (≈4 م.ب) فتُقطع الدالة (546) — هنا تُجاب باستعلام خفيف من القاعدة:
//   • مراجع القيد لكل دفعة بكشف الفندق: للشاشة فقط (لا تدخل الطباعة/PDF) ⇒ لا تُحسب للبوت.
//   • حدث «الإلغاء» للحجوزات اللاغية: استعلام مباشر بدل تحميل سجل التعديلات كله.
//   • أرصدة الخزائن/البنوك/العهد: نفس استعلام محرك البوت السريع (gl:cash).
var __glPayRefs0_ = (typeof _glHbPayRefs_ === 'function') ? _glHbPayRefs_ : null;
if (__glPayRefs0_) _glHbPayRefs_ = function (list) { if (_edgeBot_()) throw new Error('مراجع القيود لا تُحسب للبوت'); return __glPayRefs0_(list); };
var __hbCancelEv0_ = hbCancelEvents_;
hbCancelEvents_ = function (recordKeys) {
  if (!_edgeBot_()) return __hbCancelEv0_(recordKeys);
  var ks = (recordKeys || []).filter(Boolean); if (!ks.length) return {};
  var r = _supaReq_('post', 'rpc/gas_hb_cancel_ev', { p: { keys: ks } });
  if (r.code >= 300) return {};
  try { return JSON.parse(r.text || '{}') || {}; } catch (e) { return {}; }
};
var __glBotCash0_ = _glBotCashTxt_;
_glBotCashTxt_ = function (kinds) {
  if (!_edgeBot_()) return __glBotCash0_(kinds);
  var r = _supaReq_('post', 'rpc/hbx_tg_call', { p_op: 'gl:cash', p: { kinds: kinds } });
  if (r.code >= 300) throw new Error('تعذّر حساب الأرصدة (' + r.code + ')');
  var rows = JSON.parse(r.text || '[]') || [], lbl = { safe: '💵 الخزائن', bank: '🏦 البنوك', custody: '👜 العهد' }, out = [];
  kinds.forEach(function (k) { var x = rows.filter(function (a) { return a.kind === k; }).map(function (a) { return '• ' + _glBotEsc_(a.name) + ': ' + _glBotBalTxt_(a.bal); }); if (x.length) out.push('<b>' + lbl[k] + '</b>\n' + x.join('\n')); });
  return out.join('\n\n') || 'لا توجد أرصدة.';
};
// 🕒 (V4.565) «آخر استخدام» لمستخدم البوت: تحديث ذرّي مباشر بالقاعدة (hb_tg_seen) بدل كتابة جدول المستخدمين كله بقفل الكتابة —
//   كان أول أمر كل 10 دقائق يحتاج القفل لهذا السبب وحده
var __tgReq0_ = tgRequire_, __tgWr0_ = tgWriteUserRow_, __tgInReq_ = false;
tgRequire_ = function (tgId, permKey) { __tgInReq_ = true; try { return __tgReq0_(tgId, permKey); } finally { __tgInReq_ = false; } };
tgWriteUserRow_ = function (rowIdx, bu) {
  if (_edgeBot_() && __tgInReq_) { _supaReq_('post', 'rpc/hb_tg_seen', { p: { tg: String((bu && bu.tgId) || '') } }); return; }
  return __tgWr0_(rowIdx, bu);
};
// 📎 (V4.567) إرسال ملف البوت: نموذج بملف (يبنيه المنفّذ من المخزن مباشرة) بدل تجميع الملف مصفوفةَ أرقام بالميغابايت داخل الكود —
//   كان يتجاوز حدّ موارد الدالة مع الصور الكبيرة (546).
var __tgDocTok0_ = tgSendDocTok_;
tgSendDocTok_ = function (token, chatId, blob, caption, kb) {
  if (!_edgeBot_()) return __tgDocTok0_(token, chatId, blob, caption, kb);
  if (!token) throw new Error('توكن البوت غير مضبوط');
  var p = { chat_id: String(chatId), parse_mode: 'HTML', caption: (caption || '').slice(0, 1000), document: blob };
  if (kb) p.reply_markup = JSON.stringify(kb);
  var res = UrlFetchApp.fetch('https://api.telegram.org/bot' + token + '/sendDocument', { method: 'post', payload: p, muteHttpExceptions: true }), body = {};
  try { body = JSON.parse(res.getContentText()); } catch (e) {}
  if (res.getResponseCode() !== 200 || !body.ok) throw new Error('تليجرام(sendDocument): ' + (body.description || ('HTTP ' + res.getResponseCode())));
  return body.result;
};
// 👜 (V4.569) «صفوف عهد ناقصة»: تحسب اقتراحات كل الصفوف من قيود الحسابات العامة كاملة ⇒ تتجاوز موارد الدالة (546) ⇒ تبقى على Apps Script (تُحوَّل إليه قبل أي حساب)
var __glCsx0_ = _glBotCsxSend_;
_glBotCsxSend_ = function (chatId, onlyCode, rowsIn) { if (_edgeBot_()) __EDGE.unsup('صفوف العهد الناقصة'); return __glCsx0_(chatId, onlyCode, rowsIn); };
// 📒 (V4.569) «رصيد حساب / كشف حساب» في بوت الحسابات (بعد كتابة الاسم): من استعلامات القاعدة نفسها التي يستعملها المحرك السريع
//   (gl:find · gl:bal · gl:stmt) بدل تحميل قيود الحسابات العامة كلها داخل الدالة (يتجاوز مواردها مع البيانات الفعلية).
var __glBotRun0_ = _glBotRun_;
_glBotRun_ = function (k, arg, inGroup) {
  if (!_edgeBot_() || (k !== 'bal' && k !== 'stmt') || !arg) return __glBotRun0_(k, arg, inGroup);
  var call = function (op, p) { var r = _supaReq_('post', 'rpc/hbx_tg_call', { p_op: op, p: p || {} }); if (r.code >= 300) throw new Error('تعذّر الاستعلام (' + r.code + ')'); return JSON.parse(r.text || 'null'); };
  var E = _glBotEsc_, hits = call('gl:find', { q: arg }) || [];
  if (!hits.length) return '🔎 لا يوجد حساب يطابق «' + E(arg) + '».';
  if (hits.length > 1) return '🔎 أكثر من حساب — أعد الأمر بالكود:\n' + hits.map(function (a) { return '<code>' + E(a.code) + '</code> ' + E(a.name); }).join('\n');
  var a = hits[0]; _glBotLastAcc_ = a.code;
  if (k === 'bal') return '📊 <b>' + E(a.name) + '</b> (' + E(a.code) + ')\nالرصيد: ' + _glBotBalTxt_(call('gl:bal', { code: a.code }));
  var st = call('gl:stmt', { code: a.code }) || {}, rows = st.rows || [], lbl = { EGP: 'ج', SAR: 'ر', USD: '$' };
  return '📒 <b>كشف ' + E(a.name) + '</b> — آخر ' + rows.length + ' حركة\n' + rows.map(function (x) {
    return E(x.date) + ' · ' + (+x.debit ? '+' + _glFmtN_(x.debit) : '−' + _glFmtN_(x.credit)) + ' ' + (lbl[x.cur] || x.cur) + ' · ' + E(String(x.desc || '').slice(0, 45));
  }).join('\n') + '\n<b>الرصيد:</b> ' + _glBotBalTxt_(st.closing);
};
// 🛡️ (V4.574) سجل التتبع المحصّن من داخل Supabase: أسطره تذهب لصندوق الصادر (kind='audit') ⇒ القاعدة تضيفها للسلسلة مباشرة (177)
//   (كانت تُحفظ بطابور خصائص السكربت ثم تنتقل لـ Apps Script ليكتبها)
_audLog_ = function (recs) {
  if (!recs || !recs.length) return;
  var J = function (v) { return (v !== null && typeof v === 'object') ? JSON.stringify(v) : (v === undefined || v === null ? '' : String(v)); };
  var rows = recs.map(function (x) { return { kind: 'audit', payload: { user: x.user || '', action: x.action || '', record: x.record || '', field: x.field || '', old: J(x.old), 'new': J(x['new']), type: x.type || '' } }; });
  for (var i = 0; i < rows.length; i += 200) _supaReq_('post', 'app_outbox', rows.slice(i, i + 200));
};
_audFlushSoft_ = function () { return 0; };
/* 🐘 (V4.574) مهام الحسابات العامة داخل Supabase بدل Apps Script — تستدعيها wake_dispatch عبر ?botrun=…&job= بعد تفعيل GL_EDGE (178)
   glEdgeAutoJob: محرك القيود التلقائية (= _glLiveSync_) · glEdgeCsJob: مزامنة شيتات العهد/الخزينة/البنك الموصولة (بياناتها بالقاعدة أصلاً) */
function glEdgeAutoJob() {
  var user = 'مزامنة لحظية (الخادم)', lock = _glLock_(), r;
  if (!lock.tryLock(30000)) return { busy: true };
  try {
    _GL_ACC_MEMO_ = null; _GL_SET_MEMO_ = null;
    try { _glCatFlushQ_(user); } catch (eQ) {}
    r = _glAutoRun_(user, false, { limit: _glAutoLimit_() });   // بدفعات (GL_EDGE_BATCH) — الباقي بالدورة التالية
    if (r.created || r.updated || r.voided) _glAutoSaveLast_(r, 'مزامنة لحظية');
  } finally { _glUnlock_(lock); }
  if (r.created || r.updated || r.voided) logChange_('مزامنة لحظية', 'مزامنة القيود التلقائية', 'GL:auto', 'لحظية', '-', 'جديد ' + r.created + '، بانتظار الاعتماد ' + r.pending);
  if (r.pending) try { _glBotPendCheck_(); } catch (eP) {}
  _supaReq_('post', 'rpc/gl_edge_done', { p: { job: 'auto', more: +r.more || 0, res: 'جديد ' + (r.created || 0) + ' · معدّل ' + (r.updated || 0) + ' · ملغى ' + (r.voided || 0) + ' · بانتظار ' + (r.pending || 0) } });
  return { created: r.created || 0, updated: r.updated || 0, voided: r.voided || 0, pending: r.pending || 0, more: !!r.more };
}
/* 📤 (V4.636) صندوق صادر الحسابات داخل Supabase: نسخ القيد لشاشات التشغيل (mirror:voucher_pays) · بنود حسابات العملاء من قيود الحجوزات (hb:mirror) ·
   قواعد التعديل/الإلغاء (ovr:*) · بصمات التحديث الحي (dv_bump) — كانت توقظ Apps Script ≈60 مرة يومياً. ما يتعثر هنا مرتين يعود لـApps Script تلقائياً (wake_dispatch). */
var GL_EDGE_OUT_KINDS_ = ['mirror:voucher_pays', 'hb:mirror', 'ovr:auto', 'ovr:cust', 'ovr:void', 'ovr:drop', 'dv_bump'];
function glEdgeOutJob() {
  var n = _glOutboxDrain_(25000, GL_EDGE_OUT_KINDS_);
  return { n: n };
}
/* 💱 (288) السعر اليومي لبنك مصر داخل Supabase (كان مشغّلَي وقت بـApps Script 11ص و4م): نفس _glFxFetchToday_ — يسجّل/يستبدل سعر اليوم بسجل الأسعار اليومية.
   يعمل فقط لو الجلب التلقائي مفعَّل بالإعدادات (fx_daily_cron = نعم). */
function glEdgeFxJob() {
  if (_glStr_(_glSettings_().fx_daily_cron) !== 'نعم') return { off: true };
  var h = +Utilities.formatDate(new Date(), 'Africa/Cairo', 'H');
  try {
    var r = _glFxFetchToday_(h < 14 ? 'تسجيل صباحي تلقائي' : 'تسجيل إغلاق تلقائي', h < 14 ? 'بنك مصر (صباحاً)' : 'بنك مصر (إغلاق)');
    if (_glSettings_().fx_daily_err) _glSetSetting_('fx_daily_err', '');   // (V4.852) مفيش كتابة لو مفيش خطأ قديم
    return { SAR: r && r.SAR, USD: r && r.USD, same: !!(r && r.same) };
  } catch (e) { try { _glSetSetting_('fx_daily_err', _glNow_() + ' — ' + e.message); } catch (e2) {} return { err: String(e && e.message || e).slice(0, 200) }; }
}
/* 💱 (771 · mig936 · الدفعة 2) «مفيش سعر للنهارده» من شاشة ملفات الوزارة ⇒ fx_fetch_now ⇒ هنا (بدل fetchSarSellRate على Apps Script):
   نفس جلب وتسجيل fetchSarSellRate بالظبط (_glFxFetchToday_ بنفس المسمّيات). مفيش fx_daily_err هنا (ده بتاع الجلب المجدول بس). */
function fxOnDemandJob() {
  try { var r = _glFxFetchToday_('سعر الريال (ملفات الوزارة)', 'بنك مصر (عند الطلب)'); return { SAR: r && r.SAR, same: !!(r && r.same) }; }
  catch (e) { return { err: String(e && e.message || e).slice(0, 200) }; }
}
/* 🛂 (V4.645) اختبار قراءة الجواز الجديدة (بلا Drive) على صور تجريبية ببيانات وهمية محفوظة بجدول pp_probe — يكتب النتيجة بنفس الصف. لا يمس أي بيانات. */
function ppOcrProbeJob() {
  var r = _supaReq_('get', 'pp_probe?res=is.null&order=id.asc&limit=2&select=id,mime,b64,engine'), rows = [], n = 0;
  try { rows = JSON.parse(r.text || '[]'); } catch (e) {}
  rows.forEach(function (x) {
    var out; try { out = _ppOcrV2_(x.b64, x.mime, x.engine || 'gemini'); } catch (e) { out = { success: false, error: String(e && e.message || e), quotaWait: e && e.quotaWait || 0 }; }
    var pick = function (p) { return { name: p.name, latinName: p.latinName, passport: p.passport, type: p.type, birthDate: p.birthDate, expiryDate: p.expiryDate, issueDate: p.issueDate }; };
    var res = { success: !!out.success, error: out.error || '', engine: out.engine || '', ms: out.ms || 0, ocrChars: out.ocrChars || 0, persons: (out.persons && out.persons.length ? out.persons : (out.success ? [out] : [])).map(pick) };
    _supaReq_('patch', 'pp_probe?id=eq.' + x.id, { res: res, at: new Date().toISOString() }); n++;
  });
  return { n: n };
}
function glEdgeCsJob() {
  _GL_CS_STAMPS_ = null;
  var res = _glCsAutoAll_(true, 1);   // الموصولة فقط (غير الموصولة تحتاج فتح الشيت ⇒ تبقى على Apps Script) — شيت واحد لكل تشغيل
  _supaReq_('post', 'rpc/gl_edge_done', { p: { job: 'cs', more: _GL_CS_MORE_ ? 1 : 0, res: (res || []).join(' · ').slice(0, 250) } });
  return res;
}
