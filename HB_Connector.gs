/* ============================================================================
   🔌 HB_Connector.gs — (V4.452) موصل لحظي لشيتات إدخال برنامج الحجوزات: حجوزات مكة · حجوزات المدينة · العملاء والموردين
   ----------------------------------------------------------------------------
   الشيتات تبقى للإدخال اليدوي بجوجل شيتس. سكربت صغير داخل ملفها (يولّده hbSrcConnectorSetup) يدفع صورتها لـ Supabase (cs_sheets —
   نفس بنية موصل العهدة) فور أي تعديل وكل دقيقة. البرنامج (Apps Script وgas معاً) يقرأ هذه الصورة عبر «شيت افتراضي» بنفس واجهة الشيت
   بلا فتح الملف الخارجي، وكتاباته (تعديل حجز/حجز جديد/تأكيد…) تُسجَّل طابوراً يكتبه الموصل بالشيت خلال ثوانٍ — مع تحديد الصف
   برقم الحجز الداخلي (العمود C) لو أُدرجت/حُذفت صفوف بين التسجيل والكتابة. الإيقاف: hbSrcConnectorOff ⇒ رجوع لفتح الملف مباشرة.
   ============================================================================ */
var HB_CONN_PROP_ = 'HB_SRC_CONN';
var _HB_CONN_MEMO_ = undefined, _HB_CONN_DATA_ = {};

function _hbConn_() {
  if (_HB_CONN_MEMO_ !== undefined) return _HB_CONN_MEMO_;
  var c = null; try { c = JSON.parse(PropertiesService.getScriptProperties().getProperty(HB_CONN_PROP_) || 'null'); } catch (e) { c = null; }
  return (_HB_CONN_MEMO_ = (c && c.sheetId && c.tabs) ? c : null);
}
// صورة ورقة موصولة من قاعدة البيانات (مرة لكل تنفيذ)
function _hbConnData_(code) {
  if (_HB_CONN_DATA_[code]) return _HB_CONN_DATA_[code];
  var r = _supaReq_('post', 'rpc/cs_get', { p_code: code });
  if (r.code >= 300) throw new Error('تعذّر قراءة شيت الحجوزات من قاعدة البيانات (' + r.code + '): ' + String(r.text).slice(0, 200));
  var d = JSON.parse(r.text || 'null');
  if (!d || !d.rows || !d.rows.length) throw new Error('لم تصل بيانات شيت «' + code + '» بعد عبر الموصل — افتح شيت الحجوزات وشغّل setup من «الإضافات ← Apps Script»');
  d.orig = JSON.parse(JSON.stringify(d.rows));   // للبصمة: قيمة عمود المفتاح قبل كتابات هذا التنفيذ
  return (_HB_CONN_DATA_[code] = d);
}
function _hbConnDec_(v) { return (v && typeof v === 'object' && v.$d !== undefined) ? new Date(v.$d) : (v === null || v === undefined ? '' : v); }
function _hbConnEnc_(v) { if (Object.prototype.toString.call(v) === '[object Date]') return isNaN(v.getTime()) ? '' : { $d: v.getTime() }; return v === null || v === undefined ? '' : v; }
function _hbConnKey_(row, sc) { var x = (row || [])[sc - 1]; if (x === null || x === undefined) return ''; if (typeof x === 'object' && x.$d !== undefined) return 'd' + x.$d; return String(x).trim(); }

// شيت افتراضي لورقة موصولة: getLastRow/getLastColumn/getRange(r,c,nr,nc).getValues|getDisplayValues|getValue|setValue|setValues
function _hbConnSheet_(t) {
  var d = _hbConnData_(t.code), fr = d.firstRow || 1;
  var rng = function (r, c, nr, nc) {
    nr = nr || 1; nc = nc || 1;
    var o = {
      getValues: function () {
        var out = [];
        for (var i = 0; i < nr; i++) { var row = d.rows[r + i - fr] || [], a = []; for (var j = 0; j < nc; j++) a.push(_hbConnDec_(row[c - 1 + j])); out.push(a); }
        return out;
      },
      getDisplayValues: function () { return o.getValues().map(function (rw) { return rw.map(function (v) { return Object.prototype.toString.call(v) === '[object Date]' ? Utilities.formatDate(v, Session.getScriptTimeZone(), 'dd/MM/yyyy') : String(v); }); }); },
      getValue: function () { return o.getValues()[0][0]; },
      getDisplayValue: function () { return o.getDisplayValues()[0][0]; },
      getRow: function () { return r; }, getColumn: function () { return c; }, getNumRows: function () { return nr; }, getNumColumns: function () { return nc; },
      setNumberFormat: function () { return o; }, setNumberFormats: function () { return o; }, setBackground: function () { return o; }, setFontColor: function () { return o; }, setNote: function () { return o; },
      setValue: function (v) { return o.setValues([[v]]); },
      clearContent: function () { var a = []; for (var i = 0; i < nr; i++) { var b = []; for (var j = 0; j < nc; j++) b.push(''); a.push(b); } return o.setValues(a); },
      setValues: function (arr) {
        var cells = {};
        (arr || []).forEach(function (a, i) {
          (a || []).forEach(function (v, j) {
            var rr = r + i, cc = c + j, idx = rr - fr; if (idx < 0) return;
            while (d.rows.length <= idx) d.rows.push([]);
            var row = d.rows[idx];
            cells[rr + '|' + cc] = t.sc ? { v: _hbConnEnc_(v), sig: _hbConnKey_(d.orig[idx], t.sc), sc: t.sc } : { v: _hbConnEnc_(v) };
            while (row.length < cc) row.push('');
            row[cc - 1] = _hbConnEnc_(v);
          });
        });
        if (Object.keys(cells).length) {
          var q = _supaReq_('post', 'rpc/cs_queue', { p_code: t.code, p_cells: cells });
          if (q.code >= 300) throw new Error('تعذّر تسجيل التعديل بشيت الحجوزات: ' + String(q.text).slice(0, 200));
        }
        return o;
      }
    };
    return o;
  };
  var last = function () { return d.rows.length ? fr + d.rows.length - 1 : 0; };   // = getLastRow للشيت (الموصل يدفع حتى آخر صف به محتوى/معادلة)
  return {
    getName: function () { return t.tab; }, getSheetName: function () { return t.tab; },
    getLastRow: last, getMaxRows: function () { return fr + d.rows.length - 1; },
    getLastColumn: function () { return d.lastCol || d.rows.reduce(function (m, rw) { return Math.max(m, (rw || []).length); }, 0); },
    getMaxColumns: function () { return d.lastCol || 26; },
    getRange: function (r, c, nr, nc) {
      if (typeof r === 'string') throw new Error('موصل الحجوزات: نطاق نصي غير مدعوم (' + r + ')');
      return rng(r, c, nr, nc);
    },
    getDataRange: function () { return rng(1, 1, Math.max(1, last()), Math.max(1, this.getLastColumn())); },
    insertRowAfter: function () { throw new Error('موصل الحجوزات: إدراج صفوف من البرنامج غير مدعوم — أضفها من الشيت'); },
    deleteRow: function () { throw new Error('موصل الحجوزات: حذف صفوف من البرنامج غير مدعوم — احذفها من الشيت'); },
    appendRow: function () { throw new Error('موصل الحجوزات: إضافة صف بآخر الشيت غير مدعومة — يُكتب الحجز بأول صف فارغ'); },
    _conn: true
  };
}
// غلاف ملف المصدر: الأوراق الموصولة افتراضية، والباقي من الملف الحقيقي (يُفتح عند الحاجة فقط)
function _hbConnBook_(rawFn) {
  var c = _hbConn_(), raw = null, R = function () { return raw || (raw = rawFn()); }, byTab = {};
  Object.keys(c.tabs).forEach(function (k) { var t = c.tabs[k]; byTab[t.tab] = t; });
  return {
    getId: function () { return c.sheetId; }, getUrl: function () { return 'https://docs.google.com/spreadsheets/d/' + c.sheetId; },
    getName: function () { var t = c.tabs.mk || c.tabs.md; try { return t ? (_hbConnData_(t.code).title || '') : ''; } catch (e) { return ''; } },
    getSpreadsheetTimeZone: function () { return Session.getScriptTimeZone(); },
    getSheetByName: function (n) { return byTab[n] ? _hbConnSheet_(byTab[n]) : R().getSheetByName(n); },
    getSheets: function () { return R().getSheets(); },
    insertSheet: function () { var x = R(); return x.insertSheet.apply(x, arguments); },
    toast: function () {}
  };
}
// ملف البرنامج نفسه مصدرٌ للحجوزات ⇒ غلاف Proxy يحوّل أوراق الإدخال فقط ويترك كل شيء آخر كما هو
function _hbConnProxy_(ss) {
  var c = _hbConn_(); if (!c || !ss) return ss;
  var byTab = {}; Object.keys(c.tabs).forEach(function (k) { byTab[c.tabs[k].tab] = c.tabs[k]; });
  return new Proxy(ss, { get: function (t, k) {
    if (k === 'getSheetByName') return function (n) { return byTab[n] ? _hbConnSheet_(byTab[n]) : t.getSheetByName(n); };
    var v = t[k]; return typeof v === 'function' ? v.bind(t) : v;
  } });
}
// يُستدعى من openSourceSpreadsheet_ وhbBookById_ وhbProgramSS_: لو الموصل مفعّل لهذا الملف ⇒ الغلاف
function _hbConnWrapId_(id, rawFn) {
  var c = _hbConn_();
  if (!c || String(id) !== String(c.sheetId)) return rawFn();
  return _hbConnBook_(rawFn);
}

/* ---------- أدوات المالك (من المحرر) ---------- */
// إعداد/تجديد الموصل: مفاتيح جديدة لأوراق الإدخال الثلاث ⇒ يطبع نص السكربت الذي يُلصق بملف الحجوزات (الإضافات ← Apps Script) ثم setup
function hbSrcConnectorSetup() {
  requireScriptOwner_();
  var r = _hbSrcSetupCore_();
  Logger.log('انسخ كل ما بعد هذا السطر والصقه بملف الحجوزات: الإضافات ← Apps Script ← استبدل كل المحتوى ← احفظ ← اختر setup ← ▶ تشغيل\n\n' + r.script);
  return 'تم إنشاء المفاتيح. الصق السكربت بالملف وشغّل setup، ثم شغّل hbSrcConnectorOn() بعد أن يظهر ✅ داخل الشيت.';
}
// (V4.781) نفس الإعداد بلا شرط «صاحب السكربت» — يُستدعى من المحرر أو من زر صفحة الإعدادات (للمدير)
function _hbSrcSetupCore_() {
  if (!_supaP_('SUPA_URL') || !_supaP_('SUPA_ANON_KEY')) throw new Error('إعداد Supabase ناقص (SUPA_URL / SUPA_ANON_KEY)');
  var s = getSourceSettings_(), id = (!s.spreadsheetId || s.spreadsheetId === 'ACTIVE') ? hbProgramId_() : s.spreadsheetId;
  if (!id) throw new Error('لم يُحدَّد ملف مصدر الحجوزات');
  var tabs = { mk: { tab: s.meccaSheet, cols: SOURCE_LAST_COL, txt: false, sc: 3 }, md: { tab: s.medinaSheet, cols: SOURCE_LAST_COL, txt: false, sc: 3 },
               party: { tab: SRC_PARTY_SHEET_NAME_, cols: 26, txt: false } };
  var list = [];
  Object.keys(tabs).forEach(function (k) {
    var t = tabs[k], key = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
    t.code = 'HBSRC:' + k;
    var r = _supaReq_('post', 'rpc/cs_setup', { p_code: t.code, p_key: key, p_sheet_id: id });
    if (r.code >= 300) throw new Error('تعذّر إعداد الموصل (طبّق 061): ' + String(r.text).slice(0, 200));
    _supaReq_('post', 'rpc/cs_set_every', { p_code: t.code, p_min: 5 });   // (V4.459) كل 5 د (التعديل بالشيت يُرسل فوراً عبر onEdit) — حصة UrlFetch
    list.push({ code: t.code, key: key, tab: t.tab, cols: t.cols, txt: t.txt, sc: t.sc });
  });
  var cfg = { sheetId: id, tabs: tabs, at: new Date().toISOString(), on: false };
  PropertiesService.getScriptProperties().setProperty(HB_CONN_PROP_ + '_PENDING', JSON.stringify(cfg));
  return { script: _glCsConnScript_(list, {}, 'موصل الحجوزات', 1), codes: list.map(function (x) { return x.code; }) };
}
// التفعيل بعد وصول أول صورة للأوراق الثلاث (يرفض لو لم تصل)
function hbSrcConnectorOn() {
  requireScriptOwner_();
  return _hbSrcOnCore_();
}
function _hbSrcOnCore_() {
  var P = PropertiesService.getScriptProperties(), cfg = JSON.parse(P.getProperty(HB_CONN_PROP_ + '_PENDING') || P.getProperty(HB_CONN_PROP_) || 'null');
  if (!cfg) throw new Error('شغّل hbSrcConnectorSetup أولاً');
  var miss = [];
  Object.keys(cfg.tabs).forEach(function (k) {
    var r = _supaReq_('post', 'rpc/cs_get', { p_code: cfg.tabs[k].code }), d = r.code < 300 ? JSON.parse(r.text || 'null') : null;
    if (!d || !d.rows || !d.rows.length) miss.push(cfg.tabs[k].tab);
    else if (cfg.at && !cfg.on && !(d.pushedAt >= Date.parse(cfg.at))) miss.push(cfg.tabs[k].tab + ' (من السكربت الجديد)');   // (V4.781) تجديد: الصفوف القديمة موجودة ⇒ لازم دفعة بعد التجديد
  });
  if (miss.length) throw new Error('لم تصل بعد صورة: ' + miss.join('، ') + ' — تأكد من لصق السكربت وتشغيل setup بملف الحجوزات');
  cfg.on = true; P.setProperty(HB_CONN_PROP_, JSON.stringify(cfg)); P.deleteProperty(HB_CONN_PROP_ + '_PENDING');
  _HB_CONN_MEMO_ = undefined;
  try { invalidateSourceCache_(); } catch (e) {}
  try { if (typeof supaPropsSync_ === 'function') supaPropsSync_(true); } catch (e2) {}
  return '✅ البرنامج يقرأ ويكتب شيتات الحجوزات عبر الموصل الآن';
}
function hbSrcConnectorOff() {
  requireScriptOwner_();
  var P = PropertiesService.getScriptProperties(), cfg = _hbConn_();
  if (cfg) Object.keys(cfg.tabs).forEach(function (k) { try { _supaReq_('post', 'rpc/cs_off', { p_code: cfg.tabs[k].code }); } catch (e) {} });
  P.deleteProperty(HB_CONN_PROP_); _HB_CONN_MEMO_ = undefined;
  try { if (typeof supaPropsSync_ === 'function') supaPropsSync_(true); } catch (e2) {}
  return 'أُوقف موصل الحجوزات — البرنامج يفتح الشيتات مباشرة كما كان (احذف السكربت من ملف الحجوزات أو اتركه بلا ضرر)';
}
function hbSrcConnectorStatus() {
  requireScriptOwner_();
  var cfg = _hbConn_() || JSON.parse(PropertiesService.getScriptProperties().getProperty(HB_CONN_PROP_ + '_PENDING') || 'null');
  if (!cfg) return 'غير مُعدّ';
  var out = ['الحالة: ' + (_hbConn_() ? 'مفعّل' : 'بانتظار التفعيل')];
  Object.keys(cfg.tabs).forEach(function (k) {
    var t = cfg.tabs[k], r = _supaReq_('post', 'rpc/cs_get', { p_code: t.code }), d = r.code < 300 ? JSON.parse(r.text || 'null') : null;
    out.push(t.tab + ': ' + (d ? (d.rows || []).length + ' صف · آخر دفع ' + (d.pushedAt ? new Date(d.pushedAt).toLocaleString() : '—') + ' · طابور ' + Object.keys(d.pending || {}).length : 'لا بيانات'));
  });
  var msg = out.join('\n'); Logger.log(msg); return msg;
}

/* 🔌 (V4.781) زر موصل شيت الحجوزات في صفحة الإعدادات (المدير فقط): الحالة · إنشاء/تجديد (يرجّع السكربت للصق) · تفعيل · إيقاف.
   نفس دوال المحرر بالظبط (hbSrcConnectorSetup/On/Off) من غير ما تفتح محرر Apps Script. */
function hbSrcConnUi(authToken, act) {
  var session = _glAdminPerm_(authToken), P = PropertiesService.getScriptProperties();
  act = String(act || 'status');
  var st = function () {
    var on = _hbConn_(), pend = null; try { pend = JSON.parse(P.getProperty(HB_CONN_PROP_ + '_PENDING') || 'null'); } catch (e) {}
    var cfg = on || pend, tabs = [];
    if (cfg) Object.keys(cfg.tabs).forEach(function (k) {
      var t = cfg.tabs[k], d = null;
      try { var r = _supaReq_('post', 'rpc/cs_get', { p_code: t.code }); d = r.code < 300 ? JSON.parse(r.text || 'null') : null; } catch (e) {}
      tabs.push({ tab: t.tab, rows: d ? (d.rows || []).length : 0, pushedAt: d && d.pushedAt ? new Date(d.pushedAt).getTime() : 0, pending: d ? Object.keys(d.pending || {}).length : 0 });
    });
    return { state: on ? (pend ? 'renewing' : 'on') : (pend ? 'pending' : 'off'), tabs: tabs, at: pend ? pend.at : (on ? on.at : '') };
  };
  if (act === 'status') return { success: true, status: st() };
  if (act === 'setup') {
    var r = _hbSrcSetupCore_();
    logChange_(session.username, 'إنشاء موصل شيت الحجوزات', 'HBSRC', 'موصل الحجوزات', '-', r.codes.join('، '));
    return { success: true, script: r.script, status: st() };
  }
  if (act === 'on') {
    var msg = _hbSrcOnCore_();
    logChange_(session.username, 'تفعيل موصل شيت الحجوزات', 'HBSRC', 'موصل الحجوزات', '-', 'مفعّل');
    return { success: true, message: msg, status: st() };
  }
  throw new Error('إجراء غير معروف');
}

/* ✍️ (V4.817 · 559) كتابة طابور الحجوزات في الشيت لحظياً: القاعدة بتوقظ البرنامج (مهمة hbw) أول ما خلايا جديدة تدخل الطابور
   (حجز جديد/تعديل/سعر) ⇒ ناخد الطابور (hb_out_take) ونكتب بنفس قاعدة الموصل: الخلية بتتكتب بس لو عمود الرقم الداخلي (sc) في الصف لسه
   زي ما القاعدة شايفاه (sig) — ولو اتغير والرقم موجود في صف واحد تاني ⇒ نكتب هناك؛ غير كده نسيبها للموصل (كل 5 دقايق) زي قبل كده.
   بعد الكتابة: تأكيد (hb_out_ack) فتتشال من الطابور. الإيقاف: خاصية V817_OFF_HBW = 1 (أو p2.hb_wnow = false في القاعدة). */
function _hbOutFlush_() {
  var P = PropertiesService.getScriptProperties();
  if (P.getProperty('V817_OFF_HBW') === '1') return 'off';
  var cfg = null; try { cfg = JSON.parse(P.getProperty(HB_CONN_PROP_) || 'null'); } catch (e) {}
  if (!cfg || !cfg.on || !cfg.sheetId || !cfg.tabs) return 'no-cfg';
  var lk = LockService.getScriptLock(); if (!lk.tryLock(15000)) return 'busy';
  var out = { w: 0, left: 0, pass: 0 }, ss = null, noDv = P.getProperty('V982_OFF_HBDV') === '1';
  var key = function (x) { if (x === null || x === undefined) return ''; if (x instanceof Date) return 'd' + x.getTime(); if (typeof x === 'object' && x.$d !== undefined) return 'd' + x.$d; return String(x).trim(); };
  try {
    for (var pass = 0; pass < 3; pass++) {
      if (pass) Utilities.sleep(2500);
      var r = _supaReq_('post', 'rpc/hb_out_take', {}); if (r.code >= 300) { out.err = 'take ' + r.code; break; }
      var T = JSON.parse(r.text || '{}') || {}, codes = Object.keys(T); out.pass = pass + 1;
      if (!codes.length) break;
      if (!ss) ss = SpreadsheetApp.openById(cfg.sheetId);
      var wrote = 0;
      codes.forEach(function (code) {
        var tab = null; Object.keys(cfg.tabs).forEach(function (k) { if (cfg.tabs[k] && cfg.tabs[k].code === code) tab = cfg.tabs[k]; });
        var sh = tab && ss.getSheetByName(tab.tab); if (!sh) return;
        var pend = T[code].pending || {}, last = Math.max(1, sh.getLastRow()), colCache = {}, done = {};
        var col = function (c) { if (!colCache[c]) colCache[c] = sh.getRange(1, c, last, 1).getValues().map(function (x) { return x[0]; }); return colCache[c]; };
        Object.keys(pend).forEach(function (k) {
          var it = pend[k], r0 = +k.split('|')[0], c = +k.split('|')[1];
          if (!it || typeof it !== 'object' || it.v === undefined || !it.sc || !(r0 >= 1) || !(c >= 1)) return;   // غير كده ⇒ للموصل
          var kc = col(it.sc), t = r0;
          if (key(kc[r0 - 1]) !== String(it.sig)) {
            var hits = []; if (it.sig !== '') kc.forEach(function (x, i) { if (key(x) === String(it.sig)) hits.push(i + 1); });
            t = hits.length === 1 ? hits[0] : 0;
          }
          if (!t) return;
          var v = it.v, cell = sh.getRange(t, c);
          // (V4.831) خلية مرفوضة (قائمة تحقق في الشيت) ما توقفش باقي الخلايا — بتفضل في الطابور للموصل، والقاعدة (579) بتعلّم الحجز «ناقص» وتنبّه
          // (V4.982) قائمة تحقق بترفض الاسم (عميل جديد مش في قائمة الصف) ⇒ نخلي القاعدة على الخلية دي «تنبيه» بدل «رفض» قبل الكتابة — الرفض كان بيظهر متأخر (flush) ويضيّع الحجز كله.
          //   الإيقاف: خاصية V982_OFF_HBDV = 1
          try { if (!noDv) { var dv = cell.getDataValidation(); if (dv && !dv.getAllowInvalid()) { cell.setDataValidation(dv.copy().setAllowInvalid(true).build()); out.dv = (out.dv || 0) + 1; } } } catch (eV) { console.log('hbOutFlush dv ' + code + ' ' + k + ': ' + (eV && eV.message)); }
          try { if (tab.txt !== false) cell.setNumberFormat('@'); cell.setValue(v && typeof v === 'object' && v.$d !== undefined ? new Date(v.$d) : v); }
          catch (eW) { out.rej = (out.rej || 0) + 1; console.log('hbOutFlush ' + code + ' ' + k + ': ' + (eW && eW.message)); return; }
          // (زي الموصل) المقارنة على صورة العمود قبل الكتابة — خلايا الحجز الجديد كلها sig = '' فتتكتب مع بعض
          done[k] = it; wrote++;
        });
        if (Object.keys(done).length) {
          SpreadsheetApp.flush();
          var a = _supaReq_('post', 'rpc/hb_out_ack', { p_code: code, p_done: done });
          try { out.left += (JSON.parse(a.text || '{}').left || 0); } catch (eA) {}
        }
      });
      out.w += wrote;
      if (!wrote) break;   // مفيش حاجة اتكتبت (الباقي للموصل) ⇒ ما نلفش
    }
  } catch (e) { out.err = String(e && e.message || e).slice(0, 200); }
  finally { lk.releaseLock(); }
  return out;
}
