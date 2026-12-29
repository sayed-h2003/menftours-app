/* ============================================================
   🛡️ (V4.345) سجل التتبع المحصّن — Audit Trail غير قابل للتلاعب
   ------------------------------------------------------------
   • ملف مستقل (ينشئه السكربت تلقائياً) يُحفظ معرّفه بخاصية AUDIT_SS_ID — لا يُشارك بالتعديل مع أي إنسان (ولا الأدمن):
     الكتابة عبر السكربت فقط (حساب مالك المشروع).
   • كل سطر يحمل بصمة SHA-256 لـ (بصمة السطر السابق + محتواه) ⇒ حذف/تعديل أي سطر يكسر السلسلة من بعده.
   • مرساة يومية: بصمة آخر سطر تُرسل لتليجرام الإدارة وتُسجَّل بورقة Anchors (دليل خارجي لا يمكن إعادة كتابته).
   • الرفض عند الفشل (fail-closed): لو تعذّرت كتابة السجل يُحفظ السطر بطابور احتياطي (لا يضيع) وتُرفع علامة AUD_FAIL،
     وبعدها تُرفض كل عمليات الحفظ (_audGate_ في قفل الحسابات وأقفال الحفظ) حتى يعود السجل وتُفرَّغ الطوابير.
   • التخزين نصي بالكامل (تنسيق @) والبصمة على القيم كما تُكتب بالضبط ⇒ إعادة الحساب من الشيت تطابق.
   ============================================================ */
var AUD_PROP_ID_ = 'AUDIT_SS_ID', AUD_PROP_HEAD_ = 'AUDIT_HEAD', AUD_PROP_FAIL_ = 'AUD_FAIL', AUD_PROP_VER_ = 'AUD_VERIFIED', AUD_Q_PFX_ = 'AUDQ_';
var AUD_HDR_ = ['التسلسل', 'الوقت', 'المستخدم', 'الجلسة', 'الطلب', 'النوع', 'العملية', 'السجل', 'الحقل', 'القيمة القديمة', 'القيمة الجديدة', 'البصمة'];
var AUD_MAXV_ = 2000;   // أقصى طول للقيمة القديمة/الجديدة بالسطر
var _AUD_SS_ = null, _AUD_REQ_ = null;

function _audHash_(s) {
  return Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(s), Utilities.Charset.UTF_8)).replace(/=+$/, '');
}
// معرّف الطلب: ثابت طوال التنفيذ الواحد ⇒ يجمع كل التغييرات الناتجة عن ضغطة حفظ واحدة
function _audReq_() { return _AUD_REQ_ || (_AUD_REQ_ = String(Utilities.getUuid()).replace(/-/g, '').slice(0, 10)); }
// الجلسة: بصمة مختصرة لرمز الدخول (لا يُخزَّن الرمز نفسه)
function _audSess_() {
  try { var t = (typeof _AUTH_MEMO_ !== 'undefined' && _AUTH_MEMO_ && _AUTH_MEMO_.t) || ''; return t ? _audHash_('s:' + t).slice(0, 10) : ''; } catch (e) { return ''; }
}
function _audTs_() {
  var tz = 'Asia/Riyadh'; try { tz = (typeof _tz_ === 'function' && _tz_()) || tz; } catch (e) {}
  return Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd HH:mm:ss.SSS');
}
// قيمة نصية آمنة: بلا صيغ (=…) وبطول محدود — تُخزَّن وتُبصَم كما هي
function _audVal_(v) {
  if (v === undefined || v === null) return '';
  var s = (typeof v === 'object') ? JSON.stringify(v) : String(v);
  if (s.length > AUD_MAXV_) s = s.slice(0, AUD_MAXV_) + '…';
  if (/^[=+@]/.test(s)) s = '​' + s;
  return s;
}
function _audType_(action) {
  var a = String(action || '');
  if (/حذف|إزالة|مسح/.test(a)) return 'حذف';
  if (/إضافة|إنشاء|تسجيل (?!دخول|خروج)|جديد|استيراد/.test(a)) return 'إضافة';
  if (/دخول|خروج/.test(a)) return 'دخول/خروج';
  if (/إلغاء/.test(a)) return 'إلغاء';
  if (/ترحيل|اعتماد/.test(a)) return 'اعتماد/ترحيل';
  if (/استعادة|تراجع|رجوع/.test(a)) return 'استعادة';
  return 'تعديل';
}
function _audSS_() {
  if (_AUD_SS_) return _AUD_SS_;
  var p = PropertiesService.getScriptProperties(), id = p.getProperty(AUD_PROP_ID_), ss;
  if (id) ss = SpreadsheetApp.openById(id);   // يرمي لو حُذف/فُقد الوصول ⇒ السجل غير متاح (fail-closed)
  else {
    ss = SpreadsheetApp.create('🛡️ سجل التتبع المحصّن — برنامج العمرة (لا يُشارك ولا يُعدَّل يدوياً)');
    // ⚡ (V4.367) داخل المجلد الرئيسي (مجلد السجل المحصّن) — كان يبقى بجذر My Drive. أفضل محاولة: تعذّر النقل لا يوقف
    // إنشاء السجل (البوابة مغلقة عند الفشل)، ويظهر الملف بأداة «فحص ملفات البرنامج خارج المجلد الرئيسي» لنقله لاحقاً
    try { _appAdopt_(ss, 'AUDIT'); } catch (eMv) { Logger.log('audit: تعذّر نقل ملف السجل للمجلد الرئيسي: ' + eMv.message); }
    var sh = ss.getSheets()[0]; sh.setName('Trail');
    sh.getRange(1, 1, 1000, AUD_HDR_.length).setNumberFormat('@');
    sh.getRange(1, 1, 1, AUD_HDR_.length).setValues([AUD_HDR_]).setFontWeight('bold');
    sh.setFrozenRows(1);
    var an = ss.insertSheet('Anchors');
    an.getRange(1, 1, 500, 5).setNumberFormat('@');
    an.getRange(1, 1, 1, 5).setValues([['اليوم', 'آخر تسلسل', 'البصمة', 'أُرسلت إلى', 'وقت الإرسال']]).setFontWeight('bold');
    p.setProperty(AUD_PROP_ID_, ss.getId());
    p.deleteProperty(AUD_PROP_HEAD_); p.deleteProperty(AUD_PROP_VER_);
  }
  return (_AUD_SS_ = ss);
}
function _audSheet_(name) { return _audSS_().getSheetByName(name || 'Trail'); }
// رأس السلسلة: من الخاصية (سريع) مع التحقق أنها تطابق آخر صف فعلي بالورقة، وإلا يُقرأ آخر صف
function _audHead_(sh) {
  var last = sh.getLastRow(), p = PropertiesService.getScriptProperties(), h = null;
  try { h = JSON.parse(p.getProperty(AUD_PROP_HEAD_) || 'null'); } catch (e) { h = null; }
  if (h && h.row === last) return h;
  if (last < 2) return { seq: 0, hash: 'GENESIS', row: 1 };
  var r = sh.getRange(last, 1, 1, AUD_HDR_.length).getValues()[0];
  return { seq: +r[0] || 0, hash: String(r[AUD_HDR_.length - 1] || ''), row: last };
}
// محتوى السطر الذي يُبصَم (كل الأعمدة عدا البصمة) — نفس الدالة للكتابة والتحقق
function _audBody_(r) { return JSON.stringify(r.slice(0, AUD_HDR_.length - 1).map(function (x) { return String(x === null || x === undefined ? '' : x); })); }

// الكتابة الفعلية (ترمي عند الفشل). recs: [{user, action, record, field, old, new, type?, ts?, req?, sess?}]
// ⚡ (V4.465) «مشغول» ليس فشلاً: يعني أن مُفرِّغاً آخر يكتب الآن والطابور سليم — يُرمى بخاصية busy فيتجاهله المُفرِّغ والبوابة.
// كان يُعامَل كفشل ⇒ علامة AUD_FAIL ⇒ كل حفظ ينتظر 15-20 ث على نفس القفل ثم يُرفض ⇒ تتكدّس تنفيذات Apps Script فيتعطّل حتى الدخول.
function _audBusyErr_() { var e = new Error('سجل التتبع مشغول'); e.busy = true; return e; }

/* 🐘 (V4.574) السجل المحصّن في Postgres (177_audit_trail.sql) — نفس السلسلة ونفس البصمات، والجدول للإضافة فقط (مشغّل يرفض التعديل/الحذف).
   AUD_DB: '' (الشيت) · 'pending' (لحظة التحويل: الكتابة تنتظر بالطابور) · '1' (القاعدة). الشيت يبقى أرشيفاً للقراءة فقط بعد الترحيل. */
var AUD_PROP_DB_ = 'AUD_DB';
function _audDbState_() { try { return PropertiesService.getScriptProperties().getProperty(AUD_PROP_DB_) || ''; } catch (e) { return ''; } }
function _audDb_() { return _audDbState_() === '1'; }
function _audRpc_(fn, p) {
  var r = _supaReq_('post', 'rpc/' + fn, { p: p || {} });
  if (r.code < 200 || r.code >= 300) { var m = r.text; try { m = JSON.parse(r.text).message || m; } catch (e) {} throw new Error('سجل التتبع (' + fn + '): ' + String(m).slice(0, 160)); }
  try { return JSON.parse(r.text); } catch (e) { return null; }
}
function _audJs_(v) { return (v !== null && typeof v === 'object') ? JSON.stringify(v) : v; }
function _audWriteDb_(recs) {
  var out = recs.map(function (x) { return { user: x.user, action: x.action, record: x.record, field: x.field, old: _audJs_(x.old), 'new': _audJs_(x['new']), type: x.type || '', ts: x.ts || _audTs_(), req: x.req || _audReq_(), sess: x.sess != null ? x.sess : _audSess_() }; });
  try { for (var i = 0; i < out.length; i += 1500) _audRpc_('aud_append', { recs: out.slice(i, i + 1500), src: 'gas' }); }
  catch (e) {   // (V4.578) القاعدة ما زالت بوضع الشيت ⇒ عودة ذاتية لوضع الشيت والأسطر تبقى بالطابور (لا علامة فشل ولا إيقاف للحفظ)
    if (/لم يكتمل الترحيل|ما زال بالشيت/.test(String(e && e.message))) { try { PropertiesService.getScriptProperties().deleteProperty(AUD_PROP_DB_); } catch (e2) {} throw _audBusyErr_(); }
    throw e;
  }
  return out.length;
}
// خطوة ترحيل (من الإيقاظ): ترسل صفوف الشيت بالترتيب كما هي، والقاعدة تعيد حساب كل بصمة. آخر دفعة تحوّل الوضع ذرّياً
function _audMigStep_(maxMs) {
  var st = _audDbState_(); if (st === '1') return 'db';
  try { if (Date.now() < +(PropertiesService.getScriptProperties().getProperty('AUD_MIG_HOLD') || 0)) return 'hold'; } catch (eH) {}
  var P = PropertiesService.getScriptProperties(), t0 = Date.now(), lock = _glNamedLock_('aud'), tz = 'Asia/Riyadh';
  try { tz = (typeof _tz_ === 'function' && _tz_()) || tz; } catch (eT) {}
  if (!lock.tryLock(3000)) return 'busy';
  try {
    var head = _audRpc_('aud_head', null) || {};
    if (head.mode === 'db') { P.setProperty(AUD_PROP_DB_, '1'); return 'db'; }
    var sid = P.getProperty(AUD_PROP_ID_);
    if (!sid) { P.setProperty(AUD_PROP_DB_, 'pending'); _audRpc_('aud_import', { rows: [], tz: tz, final: true }); P.setProperty(AUD_PROP_DB_, '1'); return 'db (بلا شيت سابق)'; }
    var sh = _audSheet_('Trail'), last = sh.getLastRow(), seq = +head.seq || 0, sent = 0;
    while (Date.now() - t0 < (maxMs || 25000)) {
      var from = seq + 2, n = Math.min(2500, last - from + 1), fin = n <= 0 || from + n - 1 >= last;
      var rows = n > 0 ? sh.getRange(from, 1, n, AUD_HDR_.length).getValues().map(function (r) { return r.map(function (x) { return String(x); }); }) : [];
      var anchors = [];
      if (fin) {
        try { var an = _audSheet_('Anchors'), al = an.getLastRow(); if (al >= 2) anchors = an.getRange(2, 1, al - 1, 5).getValues().map(function (a) { return a.map(function (x) { return String(x); }); }); } catch (eA) {}
        P.setProperty(AUD_PROP_DB_, 'pending');
      }
      var r;
      try { r = _audRpc_('aud_import', { rows: rows, tz: tz, final: fin, anchors: anchors }); }
      catch (eI) { if (fin) P.deleteProperty(AUD_PROP_DB_); throw eI; }
      if (r && r.ok === false) {   // بصمة سطر بالشيت لا تطابق محتواه ⇒ توقف (يُسجَّل بالقاعدة للتشخيص) وإعادة المحاولة بعد 30 دقيقة
        if (fin) P.deleteProperty(AUD_PROP_DB_);
        P.setProperty('AUD_MIG_HOLD', String(Date.now() + 30 * 60000));
        throw new Error('بصمة السطر ' + r.bad_seq + ' بالشيت لا تطابق محتواه — الترحيل متوقف (نُقل حتى ' + r.seq + ')');
      }
      seq = +r.seq || seq; sent += rows.length;
      if (fin && r.mode !== 'db') { P.deleteProperty(AUD_PROP_DB_); throw new Error('لم يتحوّل وضع القاعدة بعد آخر دفعة (' + (r.mode || '?') + ')'); }   // (V4.578) لا تحويل إلا بتأكيد القاعدة
      if (fin) { P.setProperty(AUD_PROP_DB_, '1'); try { CacheService.getScriptCache().put('aud_st', 'ok', 600); } catch (eC) {} return 'db ✓ (' + seq + ')'; }
    }
    return 'نُقل ' + sent + ' — حتى ' + seq + ' من ' + Math.max(0, last - 1);
  } catch (e) {
    try { _supaReq_('post', 'rpc/tg_edge_note', { p_bot: 'aud', p_kind: 'mig', p_ms: Date.now() - t0, p_runs: 0, p_res: 'error', p_note: String(e.message).slice(0, 290) }); } catch (eN) {}
    return 'err: ' + e.message;
  } finally { try { lock.releaseLock(); } catch (eR) {} }
}
function _audWrite_(recs, waitMs) {
  if (!recs || !recs.length) return 0;
  var st0 = _audDbState_();
  if (st0 === '1') return _audWriteDb_(recs);
  if (st0 === 'pending') throw _audBusyErr_();   // لحظة التحويل: يبقى بالطابور ويُكتب بالقاعدة بعدها
  var lock = _glNamedLock_('aud');
  if (!lock.tryLock(waitMs == null ? 20000 : waitMs)) throw _audBusyErr_();
  try {
    var st1 = _audDbState_();
    if (st1 === '1') return _audWriteDb_(recs);
    if (st1 === 'pending') throw _audBusyErr_();
    var sh = _audSheet_('Trail'), head = _audHead_(sh), rows = [], prev = head.hash, seq = head.seq;
    recs.forEach(function (x) {
      seq++;
      var r = [String(seq), x.ts || _audTs_(), _audVal_(x.user || 'غير معروف'), x.sess != null ? x.sess : _audSess_(), x.req || _audReq_(),
        _audVal_(x.type || _audType_(x.action)), _audVal_(x.action || '-'), _audVal_(x.record || '-'), _audVal_(x.field || ''), _audVal_(x.old), _audVal_(x['new'])];
      prev = _audHash_(prev + '|' + _audBody_(r));
      r.push(prev); rows.push(r);
    });
    var at = head.row + 1;
    if (sh.getMaxRows() < at + rows.length) sh.insertRowsAfter(sh.getMaxRows(), Math.max(1000, rows.length));
    var rg = sh.getRange(at, 1, rows.length, AUD_HDR_.length); rg.setNumberFormat('@'); rg.setValues(rows);
    PropertiesService.getScriptProperties().setProperty(AUD_PROP_HEAD_, JSON.stringify({ seq: seq, hash: prev, row: at + rows.length - 1 }));
    return rows.length;
  } finally { try { lock.releaseLock(); } catch (e) {} }
}

// الواجهة الموحّدة لكل الوحدات — ⚡ لا تفتح ملف السجل داخل عملية المستخدم: تُحفظ السطور فوراً بطابور دائم (خصائص السكربت،
// أجزاء من الثانية) بوقتها الأصلي، ثم تُسلسَل وتُبصَم وتُكتب بالملف المستقل بالترتيب عبر المُفرِّغ (النبضة + مشغّل كل دقيقة).
// تعذّر الطابور ⇒ كتابة مباشرة · تعذّرت أيضاً ⇒ علامة فشل ترفض كل حفظ لاحق (fail-closed)
var _AUD_N_ = 0;
function _audLog_(recs) {
  if (!recs || !recs.length) return;
  var base = { ts: _audTs_(), req: _audReq_(), sess: _audSess_() };
  recs = recs.map(function (x) { return Object.assign({}, base, x); });
  var rest = _audEnq_(recs);
  if (!rest.length) return;
  try { _audWrite_(rest); } catch (e) { if (!(e && e.busy)) _audFail_(e); else { try { _audEnq_(rest); } catch (e2) {} } }
}
// يقسّم السطور لأجزاء ≤ 8KB (حد قيمة الخاصية 9KB) ويعيد ما تعذّر وضعه بالطابور
function _audEnq_(recs) {
  var p = PropertiesService.getScriptProperties(), chunk = [], size = 2, i = 0;
  var put = function () {
    var k = AUD_Q_PFX_ + ('000000000000' + (Date.now() * 1000 + (_AUD_N_++ % 1000)).toString(36)).slice(-12);
    p.setProperty(k, JSON.stringify(chunk)); chunk = []; size = 2;
  };
  try {
    for (; i < recs.length; i++) {
      var js = JSON.stringify(recs[i]);
      if (js.length > 8000) { recs[i] = Object.assign({}, recs[i], { old: String(recs[i].old || '').slice(0, 3000), 'new': String(recs[i]['new'] || '').slice(0, 3000) }); js = JSON.stringify(recs[i]); }
      if (size + js.length + 1 > 8000 && chunk.length) put();
      chunk.push(recs[i]); size += js.length + 1;
    }
    if (chunk.length) put();
    return [];
  } catch (e) { return chunk.concat(recs.slice(i)); }
}
function _audFail_(err) {
  var p = PropertiesService.getScriptProperties(), msg = String((err && err.message) || err || '').slice(0, 200);
  try { p.setProperty(AUD_PROP_FAIL_, JSON.stringify({ at: _audTs_(), msg: msg })); } catch (e) {}
  try { CacheService.getScriptCache().put('aud_st', 'fail', 600); } catch (e) {}
  try {   // تنبيه الإدارة مرة كل ساعة على الأكثر
    var c = CacheService.getScriptCache();
    if (!c.get('aud_alerted')) {
      c.put('aud_alerted', '1', 3600);
      var al = '🛡️ تنبيه: تعذّرت كتابة سجل التتبع المحصّن (' + msg + ') — عمليات الحفظ موقوفة حتى يعود السجل.';
      try { _audAnchorSend_(al.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')); } catch (eA) {}   // (V4.361) لجروب الحسابات فقط
    }
  } catch (e) {}
}
function _audQKeys_() {
  return PropertiesService.getScriptProperties().getKeys().filter(function (k) { return k.indexOf(AUD_Q_PFX_) === 0; }).sort();
}
// تفريغ الطابور بالترتيب: يجمع حتى 1500 سطر بكتابة واحدة. يرمي عند الفشل (يبقى الطابور كما هو)
function _audFlushQ_(maxMs, waitMs) {
  var p = PropertiesService.getScriptProperties(), keys = _audQKeys_(), t0 = Date.now(), n = 0;
  while (keys.length && Date.now() - t0 < (maxMs || 20000)) {
    var take = [], recs = [];
    while (keys.length && recs.length < 500) {   // ⚡ (V4.465) دفعات أصغر ⇒ القفل يُمسك ثوانٍ قليلة
      var k = keys.shift(), raw = p.getProperty(k); take.push(k);
      if (raw) { try { recs = recs.concat(JSON.parse(raw) || []); } catch (e) {} }
    }
    if (!recs.length) { take.forEach(function (k) { p.deleteProperty(k); }); continue; }
    try { _audWrite_(recs, waitMs == null ? 3000 : waitMs); }
    catch (eW) { if (eW && eW.busy) return n; throw eW; }   // مُفرِّغ آخر يعمل ⇒ نتركه يكمل (لا فشل)
    take.forEach(function (k) { p.deleteProperty(k); });
    n += recs.length;
  }
  _audSetOk_();
  return n;
}
// تفريغ خفيف بلا انتظار (من النبضة): لا يعطّل المستخدم لو كان مُفرِّغ آخر يعمل
function _audFlushSoft_() {
  try { if (!_audQKeys_().length) return 0; return _audFlushQ_(8000); } catch (e) { _audFail_(e); return 0; }
}
// 🧹 (V4.738) A29: الإيقاظ من Postgres (wake 'out' يفرّغ صندوقي الإخراج عند وجود بنود، و'tg' يفرّغ طابور السجل) يعمل ⇒ المشغّل الزمني
//   لا يكرر نداءات الشبكة (كان 2,880 UrlFetch يومياً بلا عمل غالباً): يفرّغ طابور السجل المحلي فقط إن وُجد. الإيقاظ متوقف > 3 ساعات ⇒ السلوك القديم.
//   إيقاف: خاصية السكربت V738_OFF_A29 = 1.
function _audCronIdle_() {
  try {
    var P = PropertiesService.getScriptProperties();
    if (P.getProperty('V738_OFF_A29') === '1' || !_audDb_() || !P.getProperty('CRON_SECRET') || !P.getProperty('TG_RELAY_EXEC')) return false;
    // (V4.738) wake_last_at (رقم مستقل يكتبه _wakeHook_) — wake_last مقصوص لـ 900 حرف فقد يفشل JSON.parse؛ المفتاح القديم احتياطاً
    var C = CacheService.getScriptCache(), at = +C.get('wake_last_at') || 0;
    if (!at) { try { var wl = JSON.parse(C.get('wake_last') || 'null'); at = wl && +wl.at || 0; } catch (eW) { at = 0; } }
    return !!(at && Date.now() - at < 3 * 3600000);
  } catch (e) { return false; }
}
/* (V4.951) إيقاظ gl كان المُفرّغ الدوري الوحيد لطابورين جوه Apps Script: GLJQ_IDX (عمليات حسابات لقت القفل مشغول وصاحبها قفل الصفحة) وGLBOT_Q (تنبيهات بوت
   الحسابات اللي اتكتبت من هنا). دلوقتي بيتفرّغوا من audFlushCron وآخر كل إيقاظ (مش من نداء المستخدم). الطابور فاضي ⇒ قراءة خاصيتين بس من غير أي UrlFetch.
   الإيقاف: خاصية السكربت V951_OFF_QTICK = 1 (لازم قبلها p2.q3_gl_nowake=false) */
function _asQTick951_() {
  try {
    if (typeof __EDGE !== 'undefined') return;
    var P = PropertiesService.getScriptProperties(); if (P.getProperty('V951_OFF_QTICK') === '1') return;
    if (typeof glJobTick_ === 'function') glJobTick_();
    var q = P.getProperty('GLBOT_Q'); if (q && q !== '[]' && typeof glBotTick_ === 'function') { var L = _glNamedLock_('glbq'); if (L.tryLock(1)) try { glBotTick_(); } finally { L.releaseLock(); } }   // تنفيذين مع بعض ⇒ التاني يتخطّى
  } catch (e) { Logger.log('qtick951: ' + e); }
}
/* (V4.951) علامة النسخة الشغالة ⇒ diag_kv 'as_ver' {v} مرة واحدة لكل إصدار (الخاصية AS_VER_MARK تمنع التكرار، والفشل يتعاد كل 10 د) — ملف 811 بيتفحصها قبل «صفر إيقاظ» */
function _asVerMark951_() {
  try {
    if (typeof __EDGE !== 'undefined' || typeof _supaOn_ !== 'function') return;
    var P = PropertiesService.getScriptProperties(); if (P.getProperty('AS_VER_MARK') === APP_VERSION || !_supaOn_()) return;
    var C = CacheService.getScriptCache(); if (C.get('asvm951')) return; C.put('asvm951', '1', 600);
    var r = _supaReq_('post', 'rpc/diag_kv_put', { p_k: 'as_ver', p_v: { v: APP_VERSION } });
    if (r.code >= 200 && r.code < 300) P.setProperty('AS_VER_MARK', APP_VERSION);
  } catch (e) {}
}
/* (V4.957 · mig957) مفاتيح p2 من القاعدة لمشغّلات Apps Script — قراءة واحدة كل 6 ساعات (كاش) بدل خاصية لكل مفتاح:
   true/false = قيمة المفتاح (غيابه = true زي _p2_on؛ explicit=true ⇒ غيابه = false — للمفاتيح اللي لازم تتفتح بقرار زي q2_mail_edge) · null = تعذّرت القراءة (الـcaller يقرر: المشغّلات تفضل شغالة). */
var _P2_957_ = null;
function _asP2_957_(key, explicit) {
  try {
    if (!_P2_957_) {
      var C = CacheService.getScriptCache(), raw = C.get('p2_957');
      if (raw) { try { _P2_957_ = JSON.parse(raw) || {}; } catch (e0) { _P2_957_ = null; } }
      if (!_P2_957_) {
        if (typeof _supaOn_ !== 'function' || !_supaOn_()) return null;
        var r = _supaReq_('get', 'app_config?key=eq.p2&select=value'); if (r.code < 200 || r.code >= 300) return null;
        var j = JSON.parse(r.text || '[]'); _P2_957_ = (j && j[0] && j[0].value && typeof j[0].value === 'object') ? j[0].value : {};
        try { C.put('p2_957', JSON.stringify(_P2_957_).slice(0, 90000), 21600); } catch (eC) {}
      }
    }
    var v = _P2_957_[key]; if (v === undefined || v === null) return !explicit;
    return typeof v === 'boolean' ? v : !/^(false|0|off|no)$/i.test(String(v));
  } catch (e) { return null; }
}
/* (V4.957) مشغّلات Apps Script اللي ليها بديل في القاعدة (النسخة اليومية · اللقطات · تنظيف المؤقت/المشاركة) بتسكت لما p2.q2_as_trig_off شغال —
   من غير حذف المشغّل نفسه. خاصية السكربت V957_TRIG_ON = 1 ⇒ يفضلوا شغالين مهما كان المفتاح. تعذّر قراءة المفتاح ⇒ شغالين (الأمان). */
function _asTrigOff957_(what) {
  try {
    if (typeof __EDGE !== 'undefined') return false;
    if (PropertiesService.getScriptProperties().getProperty('V957_TRIG_ON') === '1') return false;
    if (_asP2_957_('q2_as_trig_off') !== true) return false;
    Logger.log('trigger ' + what + ': skipped (p2.q2_as_trig_off)'); return true;
  } catch (e) { return false; }
}
/* (V4.957) تقرير المشغّلات المثبّتة ⇒ diag_kv 'as_triggers' مرة في اليوم (يوم لوس أنجلوس زي عدّاد UrlFetch) من أي نداء/إيقاظ/مشغّل —
   المالك مش محتاج يشغّل triggersReport() من المحرر. الإيقاف: خاصية السكربت V957_OFF_TRIGREP = 1. */
function _asTrigReport957_() {
  try {
    if (typeof __EDGE !== 'undefined' || typeof _supaOn_ !== 'function' || !_supaOn_()) return;
    var P = PropertiesService.getScriptProperties(); if (P.getProperty('V957_OFF_TRIGREP') === '1') return;
    var day = _ufDay_(); if (P.getProperty('AS_TRIG_REPORT_DAY') === day) return;
    var C = CacheService.getScriptCache(); if (C.get('trigrep957')) return; C.put('trigrep957', '1', 600);
    var list = ScriptApp.getProjectTriggers().map(function (t) { var ty = ''; try { ty = String(t.getEventType()); } catch (e) {} return { f: t.getHandlerFunction(), t: ty }; });
    list.sort(function (a, b) { return a.f < b.f ? -1 : a.f > b.f ? 1 : 0; });
    var r = _supaReq_('post', 'rpc/diag_kv_put', { p_k: 'as_triggers', p_v: { v: APP_VERSION, day: day, n: list.length, trig: list } });
    if (r.code >= 200 && r.code < 300) P.setProperty('AS_TRIG_REPORT_DAY', day);
  } catch (e) {}
}
/* (V4.957) إرسال بريد: Resend (RESEND_API_KEY + RESEND_FROM في خصائص السكربت/gas_props) يشتغل هنا وعلى edge — وإلا Gmail على Apps Script بس.
   على edge من غير مفتاح ⇒ خطأ NOMAILKEY (الـcaller بيسجّله). بيرجّع 'resend' أو 'gmail'. */
function _mailHasKey957_() { try { var P = PropertiesService.getScriptProperties(); return !!(String(P.getProperty('RESEND_API_KEY') || '').trim() && String(P.getProperty('RESEND_FROM') || '').trim()); } catch (e) { return false; } }   // (V4.961)
/* (V4.961 · مراجعة) حارس الجسر ?api=1 — **best-effort**: الهوية من args[0] بس (رمز الجلسة في أول وسيط زي أغلب الدوال)؛ لو الدالة بتاخد الرمز في مكان تاني أو بلا رمز ⇒ البوابة لكل المستخدمين بس هي اللي بتسري.
   الحسم الحقيقي في الواجهة (AS957_) والقاعدة؛ الحارس شبكة أمان ضد نسخة واجهة قديمة. قراءة p2 بكاش خاص 'p2_961g' عمره 5 دقايق (مش p2_957 بتاع 6 ساعات) + بيتمسح بـkvset cache_rm من 854 ⇒ التبديل بيبان خلال ≤ 5 د.
   المدير (permissions فيها admin) مستثنى من البوابة العامة علشان يقدر يشغّل/يرجّع من الكارت. الإيقاف: خاصية V961_OFF_APIGATE=1. */
function _asGateP2_961_() {
  try {
    var C = CacheService.getScriptCache(), raw = C.get('p2_961g'), o = null;
    if (raw) { try { o = JSON.parse(raw); } catch (e0) { o = null; } }
    if (!o || typeof o !== 'object') {
      if (typeof _supaOn_ !== 'function' || !_supaOn_()) return null;
      var r = _supaReq_('get', 'app_config?key=eq.p2&select=value'); if (r.code < 200 || r.code >= 300) return null;
      var j = JSON.parse(r.text || '[]'); o = (j && j[0] && j[0].value && typeof j[0].value === 'object') ? j[0].value : {};
      try { C.put('p2_961g', JSON.stringify({ as_fallback: o.as_fallback, as_fallback_users: o.as_fallback_users }).slice(0, 20000), 300); } catch (eC) {}
    }
    return o;
  } catch (e) { return null; }
}
function _asGate961_(fn, args) {
  try {
    if (PropertiesService.getScriptProperties().getProperty('V961_OFF_APIGATE') === '1') return '';
    if (/^(loginUser|loginLite|resumeSession|logoutUserSession|perfPing|getAppVersion|supaIssueToken)$/.test(fn)) return '';
    var p2 = _asGateP2_961_(); if (!p2) return '';
    var v = p2.as_fallback, gOff = v === false || (v !== undefined && v !== null && /^(false|0|off|no)$/i.test(String(v)));
    var list = Array.isArray(p2.as_fallback_users) ? p2.as_fallback_users.map(function (x) { return String(x).trim(); }) : [];
    if (!gOff && !list.length) return '';
    var tok = args && args[0], s = null, u = '', isAdm = false;
    if (typeof tok === 'string' && tok) { try { s = validateSession_(tok); } catch (e) { s = null; } }
    if (s) { u = String(s.username || '').trim(); isAdm = /(^|,)\s*admin\s*(,|$)/.test(String(s.permissions || '')); }
    if (gOff) return isAdm ? '' : 'تعذّر تنفيذ «' + fn + '»: أُوقف الرجوع إلى خادم Google Apps Script لجميع المستخدمين، فلم تُنفَّذ العملية. يرجى تحديث الصفحة؛ وإن استمرت الحاجة إلى هذه العملية فأبلغ المدير (تسري التغييرات على الخادم خلال خمس دقائق).';
    if (u && list.indexOf(u) >= 0) return 'تعذّر تنفيذ «' + fn + '»: أُوقف الرجوع إلى خادم Google Apps Script لهذا المستخدم، فلم تُنفَّذ العملية. يرجى تحديث الصفحة؛ وإن استمرت الحاجة إلى هذه العملية فأبلغ المدير (تسري التغييرات على الخادم خلال خمس دقائق).';
    return '';
  } catch (e) { return ''; }
}
function _mailSend957_(to, subject, html) {
  var P = PropertiesService.getScriptProperties(), key = String(P.getProperty('RESEND_API_KEY') || '').trim(), from = String(P.getProperty('RESEND_FROM') || '').trim();
  if (key && from) {
    var tos = String(to || '').split(/[,;\s]+/).filter(function (x) { return /@/.test(x); });
    if (!tos.length) throw new Error('لا يوجد بريد مستلم');
    var r = UrlFetchApp.fetch('https://api.resend.com/emails', { method: 'post', contentType: 'application/json', muteHttpExceptions: true, headers: { Authorization: 'Bearer ' + key },
      payload: JSON.stringify({ from: from, to: tos, subject: String(subject || ''), html: String(html || '') }) });
    if (r.getResponseCode() >= 300) throw new Error('Resend ' + r.getResponseCode() + ': ' + String(r.getContentText() || '').replace(/[A-Za-z0-9_-]{30,}/g, '…').slice(0, 160));
    return 'resend';
  }
  if (typeof __EDGE !== 'undefined') throw new Error('NOMAILKEY');
  GmailApp.sendEmail(to, subject, '', { htmlBody: html, name: 'نظام التشغيل' });
  return 'gmail';
}
/* (V4.957 · 844) المفاتيح المملوكة لـ edge/القاعدة (app_config q5_props_owned + البادئتين CRON_DAY_/AI_ACC_USE_) — Apps Script ما يرفعهاش في supaPropsSync_.
   نفس استثناءات _q5_owned (_VER$ · _AT$ · ^API_CNT_ · ^GL_ENGINE_). تعذّرت القراءة ⇒ من غير فلترة (القاعدة بتحمي المملوك من 768). كاش 6 ساعات. الإيقاف: V957_OFF_OWNED = 1 */
function _q5Owned957_() {
  var out = { set: {}, rx: /^(CRON_DAY_|AI_ACC_USE_)/ };
  try {
    if (PropertiesService.getScriptProperties().getProperty('V957_OFF_OWNED') === '1') return { set: {}, rx: /^$/ };
    var C = CacheService.getScriptCache(), raw = C.get('q5own957');
    if (!raw) {
      var r = _supaReq_('get', 'app_config?key=eq.q5_props_owned&select=value'); if (r.code < 200 || r.code >= 300) return { set: {}, rx: /^$/ };
      var j = JSON.parse(r.text || '[]'), v = j && j[0] && j[0].value; raw = JSON.stringify(Array.isArray(v) ? v : []);
      try { C.put('q5own957', raw, 21600); } catch (eC) {}
    }
    JSON.parse(raw).forEach(function (k) { if (typeof k === 'string' && k) out.set[k] = 1; });
  } catch (e) { return { set: {}, rx: /^$/ }; }
  return out;
}
function _q5IsOwned957_(k, own) { k = String(k || ''); return !/(_VER$|_AT$|^API_CNT_|^GL_ENGINE_)/.test(k) && (own.rx.test(k) || !!own.set[k]); }
/* (V4.957) مخزن Supabase من .gs (بالمفتاح الخدمي): رفع/حذف كائن — بيشتغل على Apps Script وعلى edge (UrlFetchApp ⇒ ext) */
function _sbPath957_(path) { path = String(path || ''); if (!/^[A-Za-z0-9_./-]{3,300}$/.test(path) || path.indexOf('..') >= 0 || path.charAt(0) === '/') throw new Error('مسار المخزن غير صالح'); return path.split('/').map(encodeURIComponent).join('/'); }
function _sbPut957_(bucket, path, bytes, mime) {
  var key = _supaP_('SUPA_SERVICE_KEY'), base = _supaP_('SUPA_URL').replace(/\/+$/, ''); if (!key || !base) throw new Error('إعداد المخزن غير مكتمل');
  var r = UrlFetchApp.fetch(base + '/storage/v1/object/' + bucket + '/' + _sbPath957_(path), { method: 'post', contentType: mime, payload: Utilities.newBlob(bytes, mime, 'f').setContentType(mime),
    headers: { apikey: key, Authorization: 'Bearer ' + key, 'x-upsert': 'false' }, muteHttpExceptions: true });
  if (r.getResponseCode() >= 300) throw new Error('رفع الملف للمخزن فشل (' + r.getResponseCode() + ')');
  return 'sb:' + path;
}
function _sbDel957_(bucket, path) {
  var key = _supaP_('SUPA_SERVICE_KEY'), base = _supaP_('SUPA_URL').replace(/\/+$/, ''); if (!key || !base) throw new Error('إعداد المخزن غير مكتمل');
  var r = UrlFetchApp.fetch(base + '/storage/v1/object/' + bucket + '/' + _sbPath957_(path), { method: 'delete', headers: { apikey: key, Authorization: 'Bearer ' + key }, muteHttpExceptions: true });
  var c = r.getResponseCode(); if (c >= 300 && c !== 404) throw new Error('حذف الملف من المخزن فشل (' + c + ')');
  return c !== 404;
}
/* (V4.957) OCR نصي من غير Drive (على edge وعلى Apps Script لو Drive وقع): Gemini بنفس محرك قراءة الجواز (_ppOcrGemini_) — بيرجع النص أو يرمي خطأ. الإيقاف: V957_OFF_OCRGEM = 1 */
function _ocrGem957_(base64, mimeType) {
  if (PropertiesService.getScriptProperties().getProperty('V957_OFF_OCRGEM') === '1') throw new Error('OCRGEM_OFF');
  var g = _ppOcrGemini_(String(base64 || '').replace(/^data:[^,]*,/, ''), mimeType || 'image/jpeg');
  if (!g || !g.text || String(g.text).trim().length < 5) throw new Error('لم يُستخرج أي نص من الملف');
  return g.text;
}
/* (V4.951) «صفر إيقاظ» من القاعدة ⇒ wake_last_at بيقدم طبيعي ⇒ كان المشغّل يرجع يسأل صندوقي الإخراج كل دقيقة (≈2,880 UrlFetch/يوم).
   دلوقتي: لما الإيقاظ يكون قديم السؤال مرة كل 30 د بس (شبكة أمان لو pg_cron وقف). الإيقاف: خاصية السكربت V951_OFF_AUDCRON = 1 ⇒ كل دقيقة زي الأول */
function _audCronSlow951_() {
  try {
    var P = PropertiesService.getScriptProperties();
    if (P.getProperty('V951_OFF_AUDCRON') === '1' || P.getProperty('V738_OFF_A29') === '1' || !_audDb_() || !P.getProperty('CRON_SECRET') || !P.getProperty('TG_RELAY_EXEC')) return false;
    var C = CacheService.getScriptCache(); if (C.get('aud_slow951')) return true;
    C.put('aud_slow951', '1', 1800); return false;
  } catch (e) { return false; }
}
function audFlushCron() { try { if (typeof visaDriveTick_ === 'function') visaDriveTick_(); } catch (eV) { Logger.log('visaDrive: ' + eV.message); }   // (V4.799) ترحيل التأشيرات لـ Drive
  _asQTick951_();   // (V4.951) قبل الخروج المبكر
  if (typeof _asTrigReport957_ === 'function') _asTrigReport957_();   // (V4.957) تقرير المشغّلات المثبّتة ⇒ diag_kv مرة في اليوم · العلامة من النداء/الإيقاظ بس (المشغّل بيشتغل على الكود المرفوع حتى لو النسخة ما اتنشرتش)
  if (typeof __EDGE === 'undefined' && (_audCronIdle_() || _audCronSlow951_())) { try { if (_audQKeys_().length) _audFlushQ_(50000, 1000); } catch (eQ) { _audFail_(eQ); } return; }   // (V4.738) A29
  try { if (typeof _outboxDrain_ === 'function') _outboxDrain_(20000); } catch (eO) { Logger.log('outbox: ' + eO.message); } try { if (typeof _glOutboxDrain_ === 'function') _glOutboxDrain_(20000); } catch (eG) { Logger.log('gl_outbox: ' + eG.message); } try { _audFlushQ_(50000, 1000); } catch (e) { _audFail_(e); } }   // ⚡ (V4.465) ≤ 50 ث (لا تتداخل دورات المشغّل) ولا ينتظر قفلاً يمسكه مُفرِّغ آخر   // (V4.379) صندوق إخراج Postgres أولاً ثم طابور السجل
function _audSetOk_() {
  var p = PropertiesService.getScriptProperties();
  if (p.getProperty(AUD_PROP_FAIL_)) p.deleteProperty(AUD_PROP_FAIL_);
  try { CacheService.getScriptCache().put('aud_st', 'ok', 600); } catch (e) {}
}
// 🚧 بوابة الرفض: تُستدعى قبل أي حفظ. سليم ⇒ قراءة كاش واحدة فقط. معطّل ⇒ محاولة تفريغ ثم رفض صريح
function _audGate_() {
  var st = null; try { st = CacheService.getScriptCache().get('aud_st'); } catch (e) {}
  if (st === 'ok') return;
  var p = PropertiesService.getScriptProperties(), f = p.getProperty(AUD_PROP_FAIL_);
  if (!f) { try { CacheService.getScriptCache().put('aud_st', 'ok', 600); } catch (e) {} return; }
  var info0 = {}; try { info0 = JSON.parse(f) || {}; } catch (e) {}
  if (/مشغول/.test(String(info0.msg || ''))) { _audSetOk_(); return; }   // ⚡ (V4.465) علامة «مشغول» قديمة ليست عطلاً حقيقياً
  try { _audFlushQ_(6000, 2000); return; } catch (e) { _audFail_(e); }
  var info = {}; try { info = JSON.parse(f) || {}; } catch (e) {}
  throw new Error('🛡️ سجل التتبع المحصّن غير متاح حالياً (' + (info.msg || 'خطأ') + ') — عمليات الحفظ موقوفة حفاظاً على الرقابة حتى يعود. أبلغ المدير.');
}

/* ---------- 📒 فروقات القيد (قبل/بعد) سطراً بسطر ---------- */
function _audSnapRows_(r, lines) {
  try {
    return { h: { 'التاريخ': _glDate_(r[2]), 'النوع': _glStr_(r[3]), 'البيان': _glStr_(r[4]), 'الحالة': _glStr_(r[5]), 'المرجع': _glStr_(r[9]), 'الرحلة': _glStr_(r[10]), 'الشركة': _glStr_(r[11]) },
      l: (lines || []).slice().sort(function (a, b) { return (+a[1] || 0) - (+b[1] || 0); }).map(function (x) { return _audLineTxt_(x); }) };
  } catch (e) { return null; }
}
function _audLineTxt_(x) {   // صف GL_Lines: [قيد, رقم, تاريخ, حالة, حساب, مدين, دائن, عملة, سعر, ..., رحلة(11), ..., بيان(15)]
  var d = _glNum_(x[5]), c = _glNum_(x[6]);
  return [_glStr_(x[4]), d ? 'مدين ' + d : '', c ? 'دائن ' + c : '', _glStr_(x[7]), 'سعر ' + _glNum_(x[8]), _glStr_(x[11]), _glStr_(x[15])]
    .filter(function (s) { return s !== ''; }).join(' | ');
}
/* (V4.534) _audEntryRecs_: نفس سجلات _audEntryDiff_ لكن تُعاد بلا كتابة — لتجميع قيود كثيرة في نداء كتابة واحد (القيود التلقائية) */
function _audEntryRecs_(user, id, before, after, action) {
  var keep = _audLog_, out = [];
  try { _audLog_ = function (r) { out = out.concat(r || []); }; _audEntryDiff_(user, id, before, after, action); } finally { _audLog_ = keep; }
  return out;
}
function _audEntryDiff_(user, id, before, after, action) {
  if (!before && !after) return;
  var recs = [], rec = 'GL:' + id;
  if (!before && after) {
    recs.push({ user: user, action: action || 'إضافة قيد', type: 'إضافة', record: rec, field: 'القيد', old: '', 'new': JSON.stringify(after.h) });
    after.l.forEach(function (t, i) { recs.push({ user: user, action: action || 'إضافة قيد', type: 'إضافة', record: rec, field: 'سطر ' + (i + 1), old: '', 'new': t }); });
  } else if (before && !after) {
    recs.push({ user: user, action: action || 'حذف قيد', type: 'حذف', record: rec, field: 'القيد', old: JSON.stringify(before.h), 'new': '' });
    before.l.forEach(function (t, i) { recs.push({ user: user, action: action || 'حذف قيد', type: 'حذف', record: rec, field: 'سطر ' + (i + 1), old: t, 'new': '' }); });
  } else if (before && after) {
    Object.keys(after.h).forEach(function (k) { if (String(before.h[k]) !== String(after.h[k])) recs.push({ user: user, action: action || 'تعديل قيد', type: 'تعديل', record: rec, field: k, old: before.h[k], 'new': after.h[k] }); });
    var n = Math.max(before.l.length, after.l.length);
    for (var i = 0; i < n; i++) if ((before.l[i] || '') !== (after.l[i] || '')) recs.push({ user: user, action: action || 'تعديل قيد', type: 'تعديل', record: rec, field: 'سطر ' + (i + 1), old: before.l[i] || '', 'new': after.l[i] || '' });
  }
  if (recs.length) _audLog_(recs);
}

/* ---------- ⚓ المرساة اليومية ---------- */
// ⚓ (V4.359) المرساة تُرسل لجروب الحسابات فقط (إعدادات بوت الحسابات) — لا للجروب العام. بلا جروب حسابات مفعّل لا تُرسل،
//   ويُسجَّل السبب في ورقة المراسي (المرساة نفسها تُحفظ دائماً).
function _audAnchorSend_(html) {
  if (typeof _glBotCfg_ !== 'function' || typeof _glBotSend_ !== 'function') return 'لم تُرسل: بوت الحسابات غير متاح';
  var c = _glBotCfg_();
  if (!c.enabled || !c.chatId) return 'لم تُرسل: جروب الحسابات غير مفعّل بالإعدادات';
  _glBotSend_(c.chatId, html);
  return 'تليجرام — جروب الحسابات';
}
function audAnchorCron() {
  try {
    try { _audFlushQ_(120000); } catch (eF) { _audFail_(eF); }
    // (V4.738) A29: بوضع القاعدة المرساة يرسلها pg_cron «aud-anchor» (329) عبر دالة gas ⇒ مشغّل Apps Script الزمني لا يكررها
    if (typeof __EDGE === 'undefined' && _audDb_() && PropertiesService.getScriptProperties().getProperty('V738_OFF_A29') !== '1') return;
    if (_audDb_()) {   // (V4.574) المرساة من رأس السلسلة بالقاعدة وتُحفظ بجدول المراسي (للإضافة فقط)
      var hd = _audRpc_('aud_head', null) || {}, day0 = Utilities.formatDate(new Date(), (typeof _tz_ === 'function' && _tz_()) || 'Asia/Riyadh', 'yyyy-MM-dd'), sent0;
      if (!+hd.seq) return;
      var cl0 = null; try { cl0 = _audRpc_('aud_anchor_claim', { day: day0 }); } catch (eC) { cl0 = null; }   // (V4.708) مرساة واحدة يومياً حتى لو اشتغلت المهمة مرتين
      if (cl0 && cl0.ok === false) return;
      try { sent0 = _audAnchorSend_('⚓ <b>مرساة سجل التتبع</b> ' + day0 + '\nآخر تسلسل: ' + hd.seq + '\nالبصمة: <code>' + hd.hash + '</code>'); } catch (e) { sent0 = 'تعذّر الإرسال: ' + e.message; }
      _audRpc_('aud_anchor_add', { day: day0, seq: hd.seq, sent: sent0, at: _audTs_() });
      return;
    }
    var sh = _audSheet_('Trail'), head = _audHead_(sh), an = _audSheet_('Anchors');
    var day = Utilities.formatDate(new Date(), (typeof _tz_ === 'function' && _tz_()) || 'Asia/Riyadh', 'yyyy-MM-dd');
    var sent;
    try { sent = _audAnchorSend_('⚓ <b>مرساة سجل التتبع</b> ' + day + '\nآخر تسلسل: ' + head.seq + '\nالبصمة: <code>' + head.hash + '</code>'); } catch (e) { sent = 'تعذّر الإرسال: ' + e.message; }
    var at = an.getLastRow() + 1, rg = an.getRange(at, 1, 1, 5); rg.setNumberFormat('@');
    rg.setValues([[day, String(head.seq), head.hash, sent, _audTs_()]]);
  } catch (e) { Logger.log('audAnchorCron: ' + e.message); }
}

/* ---------- 🔎 التحقق من سلامة السلسلة ---------- */
// full=true ⇒ من البداية، وإلا من آخر نقطة تحقق محفوظة. يتوقف قبل حد الوقت ويكمل من حيث انتهى بالنداء التالي
function audVerify(authToken, full) {
  var session = requireAuditLogPermission_(authToken), t0 = Date.now();
  _audFlushSoft_();
  if (_audDb_()) {   // (V4.574) التحقق كله داخل القاعدة (إعادة حساب كل بصمة + مقارنة المراسي)
    var P2 = PropertiesService.getScriptProperties(), c2 = null; if (!full) { try { c2 = JSON.parse(P2.getProperty('AUD_VER_DB') || 'null'); } catch (e) { c2 = null; } }
    var v = _audRpc_('aud_verify', { seq: c2 ? c2.seq : 0, hash: c2 ? c2.hash : 'GENESIS', max: 300000 }) || {};
    if (v.ok) P2.setProperty('AUD_VER_DB', JSON.stringify({ seq: v.upToSeq, hash: v.hash }));
    logChange_(session.username, 'فحص سلامة سجل التتبع', 'AUD', 'النتيجة', '-', v.broken ? 'مكسور عند ' + v.broken.seq : 'سليم حتى ' + v.upToSeq);
    return { success: true, ok: !!v.ok, broken: v.broken || null, upToSeq: v.upToSeq, total: v.total, done: !!v.done, anchorsOk: v.anchorsOk || 0, db: true, legacy: v.legacy || [] };   // legacy: كسور تاريخية موثَّقة من عهد الشيت (سباق كاتبَين)
  }
  var p = PropertiesService.getScriptProperties(), sh = _audSheet_('Trail'), last = sh.getLastRow();
  var cp = null; if (!full) { try { cp = JSON.parse(p.getProperty(AUD_PROP_VER_) || 'null'); } catch (e) { cp = null; } }
  if (!cp || cp.row > last) cp = { row: 1, seq: 0, hash: 'GENESIS' };
  var anchors = {}; try { var an = _audSheet_('Anchors'), al = an.getLastRow(); if (al >= 2) an.getRange(2, 1, al - 1, 3).getValues().forEach(function (a) { anchors[String(a[1])] = String(a[2]); }); } catch (e) {}
  var row = cp.row, prev = cp.hash, seq = cp.seq, CH = 4000, broken = null, anchorsOk = 0;
  while (row < last && Date.now() - t0 < 240000) {
    var n = Math.min(CH, last - row), vals = sh.getRange(row + 1, 1, n, AUD_HDR_.length).getValues();
    for (var i = 0; i < vals.length; i++) {
      var r = vals[i].map(function (x) { return String(x); }), exp = _audHash_(prev + '|' + _audBody_(r));
      if (+r[0] !== seq + 1) { broken = { seq: seq + 1, row: row + i + 1, why: 'تسلسل مفقود أو مكرر (وُجد ' + r[0] + ')' }; break; }
      if (r[AUD_HDR_.length - 1] !== exp) { broken = { seq: +r[0], row: row + i + 1, why: 'البصمة لا تطابق المحتوى — السطر عُدِّل أو سطر قبله حُذف' }; break; }
      if (anchors[r[0]] != null) { if (anchors[r[0]] !== exp) { broken = { seq: +r[0], row: row + i + 1, why: 'لا يطابق المرساة المرسلة لتليجرام' }; break; } anchorsOk++; }
      prev = exp; seq = +r[0];
    }
    if (broken) break;
    row += vals.length;
  }
  if (!broken) p.setProperty(AUD_PROP_VER_, JSON.stringify({ row: row, seq: seq, hash: prev }));
  logChange_(session.username, 'فحص سلامة سجل التتبع', 'AUD', 'النتيجة', '-', broken ? 'مكسور عند ' + broken.seq : 'سليم حتى ' + seq);
  return { success: true, ok: !broken, broken: broken, upToSeq: seq, total: Math.max(0, last - 1), done: row >= last, anchorsOk: anchorsOk };
}

/* ---------- 📋 عرض السجل للإدارة ---------- */
function audStatus(authToken) {
  requireAuditLogPermission_(authToken);
  var p = PropertiesService.getScriptProperties(), out = { success: true, configured: !!p.getProperty(AUD_PROP_ID_) || _audDb_() };
  var f = p.getProperty(AUD_PROP_FAIL_); out.fail = f ? (JSON.parse(f) || {}) : null; out.queued = _audQKeys_().length;
  out.db = _audDb_();
  if (out.db) {
    try { var hd = _audRpc_('aud_head', null) || {}; out.head = { seq: hd.seq, hash: hd.hash }; if (hd.anchor) out.lastAnchor = hd.anchor; out.migratedAt = hd.migrated_at || ''; } catch (eH) {}
    try { out.verified = JSON.parse(p.getProperty('AUD_VER_DB') || 'null'); } catch (e) {}
  } else {
  try { var h = JSON.parse(p.getProperty(AUD_PROP_HEAD_) || 'null'); out.head = h ? { seq: h.seq, hash: h.hash } : null; } catch (e) {}
  try { out.verified = JSON.parse(p.getProperty(AUD_PROP_VER_) || 'null'); } catch (e) {}
  }
  out.cron = false; try { var hs = ScriptApp.getProjectTriggers().map(function (t) { return t.getHandlerFunction(); }); out.cron = (hs.indexOf('audAnchorCron') >= 0 || out.db) && hs.indexOf('audFlushCron') >= 0; } catch (e) {}   // (V4.738) A29: بوضع القاعدة المرساة من pg_cron
  if (out.configured && !out.db) try { var an = _audSheet_('Anchors'), al = an.getLastRow(); if (al >= 2) { var a = an.getRange(al, 1, 1, 5).getValues()[0]; out.lastAnchor = { day: String(a[0]), seq: String(a[1]), sent: String(a[3]) }; } } catch (e) {}
  out.isAdmin = false; try { out.isAdmin = _glIsAdmin_(requireAuth_(authToken)); } catch (e) {}
  if (out.isAdmin && p.getProperty(AUD_PROP_ID_)) out.url = 'https://docs.google.com/spreadsheets/d/' + p.getProperty(AUD_PROP_ID_);
  return out;
}
// تفعيل (للأدمن): إنشاء الملف + سطر البداية + المرساة اليومية
function audSetup(authToken) {
  var session = requireAuth_(authToken);
  if (!_glIsAdmin_(session)) throw new Error('تفعيل سجل التتبع للمدير فقط');
  if (!_audDb_()) _audSS_();
  if (!_audDb_() && _audSheet_('Trail').getLastRow() < 2) _audLog_([{ user: session.username, action: 'بداية سجل التتبع المحصّن', type: 'أخرى', record: 'AUD', field: 'الإصدار', 'new': 'V' + (typeof APP_VERSION !== 'undefined' ? APP_VERSION : '') }]);
  var has = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'audAnchorCron'; });
  if (!has && !(_audDb_() && PropertiesService.getScriptProperties().getProperty('V738_OFF_A29') !== '1')) ScriptApp.newTrigger('audAnchorCron').timeBased().everyDays(1).atHour(23).create();   // (V4.738) A29: بوضع القاعدة pg_cron يتولاها
  if (!ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'audFlushCron'; })) ScriptApp.newTrigger('audFlushCron').timeBased().everyMinutes(1).create();
  _audFlushQ_(60000);
  return audStatus(authToken);
}
/* 🧹 (V4.738) A29 — أداة مالك لمرة واحدة (من المحرر: اختر cleanupLegacyTriggers ثم ▶ تشغيل). تحذف فقط المشغّلات الزمنية القديمة التي صار عملها بـ Postgres:
   audAnchorCron (بوضع القاعدة: pg_cron aud-anchor) · glAutoSyncCron (GL_EDGE=1: المحرك داخل Supabase) · audFlushCron كل دقيقة ⇒ كل 5 دقائق
   (يبقى لطابور السجل المحلي فقط؛ الإيقاظ يفرّغ الصندوقين) · glCustSheetCron يُعاد حسابه (_glCsEnsureTrigger_: لا شيء/كل ساعة لو الموصولة كلها بـ Supabase).
   لا تُمس أي مشغّلات أخرى. dry=true ⇒ تقرير فقط بلا حذف. */
function cleanupLegacyTriggers(dry) {
  requireScriptOwner_();
  var P = PropertiesService.getScriptProperties(), out = [], trg = ScriptApp.getProjectTriggers();
  var names = function () { return ScriptApp.getProjectTriggers().map(function (t) { return t.getHandlerFunction(); }).sort().join(', '); };
  out.push('قبل: ' + names());
  var kill = function (fn, why) { trg.forEach(function (t) { if (t.getHandlerFunction() === fn) { out.push('حذف ' + fn + ' — ' + why); if (!dry) ScriptApp.deleteTrigger(t); } }); };
  var off = P.getProperty('V738_OFF_A29') === '1';   // (V4.738) مفتاح الإيقاف: لا حذف إطلاقاً (audAnchorCron/glAutoSyncCron؛ audFlushCron محكوم بـ _audCronIdle_)
  if (off) out.push('V738_OFF_A29=1 — لا حذف لـ audAnchorCron ولا glAutoSyncCron');
  if (_audDb_() && !off) kill('audAnchorCron', 'المرساة من pg_cron aud-anchor'); else out.push('أُبقي audAnchorCron' + (off ? '' : ' — سجل التتبع ما زال بوضع الشيت'));
  if (P.getProperty('GL_EDGE') === '1' && !off) kill('glAutoSyncCron', 'GL_EDGE=1 (المحرك داخل Supabase)');
  else {   // (V4.738) إعادة تثبيت glAutoSyncCron لو مفعّل بالإعدادات (auto_cron=نعم) وغير مثبّت — نفس شرط glAutoSettings
    out.push('أُبقي glAutoSyncCron — ' + (off ? 'V738_OFF_A29=1' : 'GL_EDGE ليس 1'));
    try { if (!trg.some(function (t) { return t.getHandlerFunction() === 'glAutoSyncCron'; }) && _glSSId_() && _glSettings_().auto_cron === 'نعم') { out.push('إعادة تثبيت glAutoSyncCron كل ساعة (auto_cron=نعم)'); if (!dry) ScriptApp.newTrigger('glAutoSyncCron').timeBased().everyHours(1).create(); } } catch (eG) { out.push('glAutoSyncCron: ' + eG.message); }
  }
  var fl = trg.filter(function (t) { return t.getHandlerFunction() === 'audFlushCron'; });
  if (_audCronIdle_() && fl.length) { kill('audFlushCron', 'يُعاد كل 5 دقائق (طابور السجل المحلي فقط)'); if (!dry) ScriptApp.newTrigger('audFlushCron').timeBased().everyMinutes(5).create(); }
  else out.push('أُبقي audFlushCron كما هو' + (fl.length ? ' — الإيقاظ من Postgres غير مؤكد (wake_last) أو وضع الشيت' : ' (غير مثبّت)'));
  if (!dry) { try { var e = _glCsEnsureTrigger_(); out.push('glCustSheetCron: ' + JSON.stringify(e)); } catch (eC) { out.push('glCustSheetCron: ' + eC.message); } }
  out.push('بعد: ' + (dry ? '(تجربة — لا تغيير)' : names()));
  var msg = out.join('\n'); Logger.log(msg); return msg;
}
/* 🔎 (V4.761) P1: تقرير مشغّلات المشروع (قراءة فقط — لا يحذف ولا ينشئ ولا يعدّل أي شيء). من المحرر: اختر triggersReport ثم ▶ تشغيل ثم السجل (Logger).
   بيعرض كل مشغّل مثبّت (الدالة · النوع · الفاصل) + مفاتيح GL_EDGE / GL_EDGE_CS / V738_OFF_A29 + أي مشغّل ليه شغل بديل بـ pg_cron (احتمال تكرار ⇒ المالك يقرر).
   الأسماء بس؛ ما بيطبعش أي قيمة سرية. */
function triggersReport() {
  requireScriptOwner_();
  var P = PropertiesService.getScriptProperties(), out = [];
  var flag = function (k) { var v = P.getProperty(k); return k + '=' + (v === null || v === '' ? '(غير مضبوط)' : (/SECRET|KEY|TOKEN/i.test(k) ? '***' : v)); };
  out.push(['GL_EDGE', 'GL_EDGE_CS', 'V738_OFF_A29', 'V738_OFF_A30'].map(flag).join(' · '));
  var DUP = {
    audAnchorCron: 'pg_cron aud-anchor (لو سجل التتبع بوضع القاعدة)',
    glAutoSyncCron: 'محرك القيود التلقائية داخل Supabase gle-lane/gas-gl-tick (لو GL_EDGE=1)',
    glCustSheetCron: 'csn-shadow / gas-gl-tick (شيتات العهد المتصلة، GL_EDGE_CS=1 أو csn live)',
    audFlushCron: 'wake-dispatch / app-tick يفرّغوا الطابور (يكفي كل 5 دقائق)',
    drainTelegramQueue: 'pg_cron tg-jobs / hbq-send / gas-tg-tick (تليجرام من القاعدة)',
    dailyBackupTick: 'pg_cron bak-nightly (نسخة القاعدة الليلية) — النسختين مختلفتين: راجع قبل الإيقاف',
    supaSyncTick_: 'app-tick (رفع read_cache/المزامنة) — راجع قبل الإيقاف',
    snapDailyCron: 'لا يوجد بديل pg_cron مؤكد — راجع', snapLightCron: 'لا يوجد بديل pg_cron مؤكد — راجع'
  };
  var tr = ScriptApp.getProjectTriggers(), by = {};
  tr.forEach(function (t) {
    var f = t.getHandlerFunction(), ty = ''; try { ty = String(t.getEventType()); } catch (e) {}
    (by[f] = by[f] || []).push(ty);
  });
  out.push('عدد المشغّلات المثبّتة: ' + tr.length);
  Object.keys(by).sort().forEach(function (f) { out.push('• ' + f + ' ×' + by[f].length + ' [' + by[f].join(',') + ']' + (DUP[f] ? '   ⚠ احتمال تكرار مع: ' + DUP[f] : '')); });
  out.push('— للحذف الآمن للمشغّلات التي أصبح عملها بـ Postgres: cleanupLegacyTriggers (يحذف فعلاً عند تشغيله من المحرر بلا معاملات) — اقرأ تقريره أولاً ولا تشغّله إلا بقرارك.');
  var msg = out.join('\n'); Logger.log(msg); return msg;
}
// (V4.574) مرور على السجل من الأحدث للأقدم (القاعدة أو الشيت) — cb(r) يُعيد true للتوقف. يعيد إجمالي الأسطر
function _audScan_(from, cb) {
  if (_audDb_()) {
    var before = '', stop = false, total = 0;
    try { total = +((_audRpc_('aud_head', null) || {}).seq) || 0; } catch (eH) {}
    while (!stop) {
      var pg = _audRpc_('aud_page', { before: before, n: 2000, from: from || '' }) || [];
      if (!pg.length) break;
      for (var k = 0; k < pg.length && !stop; k++) if (cb(pg[k])) stop = true;
      before = pg[pg.length - 1][0];
      if (pg.length < 2000) break;
    }
    return total;
  }
  var sh = _audSheet_('Trail'), last = sh.getLastRow(), row = last, CH = 3000;
  while (row >= 2) {
    var start = Math.max(2, row - CH + 1), vals = sh.getRange(start, 1, row - start + 1, AUD_HDR_.length).getValues(), brk = false;
    for (var i = vals.length - 1; i >= 0; i--) if (cb(vals[i])) { brk = true; break; }
    if (brk) break;
    row = start - 1;
  }
  return Math.max(0, last - 1);
}
// f: {user, type, q, from:'yyyy-mm-dd', to, limit}
function audList(authToken, f) {
  requireAuditLogPermission_(authToken);
  f = f || {};
  if (!_audDb_() && !PropertiesService.getScriptProperties().getProperty(AUD_PROP_ID_)) return { success: true, rows: [], total: 0 };
  _audFlushSoft_();
  var lim = Math.min(+f.limit || 500, 2000), out = [];
  var u = String(f.user || '').trim(), ty = String(f.type || ''), q = String(f.q || '').trim().toLowerCase(), from = String(f.from || ''), to = String(f.to || '');
  var total = _audScan_(from, function (r) {
    var d = String(r[1]).slice(0, 10);
    if (to && d > to) return false;
    if (from && d < from) return true;
    if (u && String(r[2]).indexOf(u) < 0) return false;
    if (ty && String(r[5]) !== ty) return false;
    if (q && [r[6], r[7], r[8], r[9], r[10]].join(' ').toLowerCase().indexOf(q) < 0) return false;
    out.push(r.map(function (x) { return String(x); }));
    return out.length >= lim;
  });
  return { success: true, rows: out, total: total };
}

/* ---------- 🛡️ (V4.362) عرض السجل المحصّن بتصميم «سجل التعديلات» + زر استعادة لكل عملية ---------- */
// وقت السطر/اللقطة كمفتاح زمني ساذج قابل للمقارنة (نفس المنطقة الزمنية للنصوص المكتوبة) — يقبل Date أو نصاً بصيغتي البرنامج
function _audNaive_(v) {
  if (v instanceof Date) { var tz = 'Asia/Riyadh'; try { tz = (typeof _tz_ === 'function' && _tz_()) || tz; } catch (e) {} v = Utilities.formatDate(v, tz, 'yyyy-MM-dd HH:mm:ss'); }
  var s = String(v || ''), m = s.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/);
  if (m) return Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0));
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?/);   // dd/MM/yyyy HH:mm[:ss] (لقطات الرحلات)
  if (m) return Date.UTC(+m[3], +m[2] - 1, +m[1], +m[4], +m[5], +(m[6] || 0));
  return NaN;
}
function _audMdy_(ms) {   // mm/dd/yyyy hh:mm
  if (isNaN(ms)) return '';
  var d = new Date(ms), p = function (n) { return ('0' + n).slice(-2); };
  return p(d.getUTCMonth() + 1) + '/' + p(d.getUTCDate()) + '/' + d.getUTCFullYear() + ' ' + p(d.getUTCHours()) + ':' + p(d.getUTCMinutes());
}
// فهارس اللقطات (أعمدة الرأس فقط — بلا المحتوى المضغوط) لربط كل عملية بلقطتها
function _audUndoIdx_(minMs) {
  var X = { ent: {}, rowk: {}, rowc: [], trip: {} };
  try {
    var g = _snapGlSheet_(), gl = g.getLastRow();
    if (gl >= 2) g.getRange(2, 1, gl - 1, 5).getValues().forEach(function (v) { var id = String(v[4]); (X.ent[id] = X.ent[id] || []).push({ sid: String(v[0]), ms: _audNaive_(v[1]), by: String(v[2]), act: String(v[3]) }); });
  } catch (e1) {}
  try {
    var r = _snapRowSheet_(), rl = r.getLastRow();
    if (rl >= 2) r.getRange(2, 1, rl - 1, 6).getValues().forEach(function (v, i) {
      var o = { sid: String(v[0]), ms: _audNaive_(v[1]), by: String(v[2]), act: String(v[3]), sheet: String(v[4]), key: String(v[5]), row: i + 2 };
      (X.rowk[o.sheet + '|' + o.key] = X.rowk[o.sheet + '|' + o.key] || []).push(o);
      if (typeof ACC_PAY_SHEET !== 'undefined' && o.sheet === ACC_PAY_SHEET) X.rowc.push(o);
    });
  } catch (e2) {}
  try {   // (899) النسخ الجديدة من جدول القاعدة لنفس فترة السطور المعروضة (المعرّف DB… — الاستعادة من المتصفح على القاعدة مباشرة)
    var q9 = _supaReq_('get', 'row_snapshots?select=id,at,by_user,action,sheet,row_key,payload&at=gte.' + new Date((minMs || Date.now()) - 86400000).toISOString() + '&order=id.desc&limit=1000'), a9 = q9.code === 200 ? JSON.parse(q9.text || '[]') : [];
    a9.reverse().forEach(function (v) {
      var o = { sid: 'DB' + v.id, ms: _audNaive_(Utilities.formatDate(new Date(v.at), 'Africa/Cairo', 'yyyy-MM-dd HH:mm:ss')), by: String(v.by_user || ''), act: String(v.action || ''), sheet: String(v.sheet || ''), key: String(v.row_key || ''), raw: v.payload || [] };
      (X.rowk[o.sheet + '|' + o.key] = X.rowk[o.sheet + '|' + o.key] || []).push(o);
      if (typeof ACC_PAY_SHEET !== 'undefined' && o.sheet === ACC_PAY_SHEET) X.rowc.push(o);
    });
  } catch (e9) { Logger.log('audUndoIdx db: ' + e9.message); }
  try {
    var t = _accSheet_(TRIP_SNAP_SHEET_, TRIP_SNAP_HEADERS_), tl = t.getLastRow();
    if (tl >= 2) t.getRange(2, 1, tl - 1, 5).getValues().forEach(function (v) { var n = String(v[1] || '').trim(); (X.trip[n] = X.trip[n] || []).push({ sid: String(v[0]), ms: _audNaive_(v[2]), by: String(v[3]), act: String(v[4]) }); });
  } catch (e3) {}
  return X;
}
// أقرب لقطة لعملية (ms، المستخدم): «قبل» = لقطة مأخوذة قبل التغيير (القيود/الدفعات) · «بعد» = بعده (الرحلات)
function _audPick_(list, ms, user, after) {
  var best = null, bd = 1e12;
  (list || []).forEach(function (s, i) {
    if (isNaN(s.ms) || isNaN(ms)) return;
    var d = after ? s.ms - ms : ms - s.ms;
    if (d < -5000 || d > 120000) return;
    if (user && s.by && s.by !== user) return;
    var ad = Math.abs(d); if (ad < bd) { bd = ad; best = { s: s, i: i }; }
  });
  return best;
}
function _audUndoFor_(x, X, ms) {
  var act = String(x[6]), rec = String(x[7]), user = String(x[2]), nv = String(x[10]);
  if (/^حذف حساب من الدليل مع قيوده$/.test(act) && /^DEL-/.test(nv)) return { k: 'acc', id: nv, label: 'استعادة الحساب وقيوده' };
  if (/^(تسجيل )?(دخول|خروج)|^تسجيل دخول|^تسجيل خروج|استعادة|تراجع/.test(act)) return null;
  var m = rec.match(/^GL:(.+)$/);
  if (m && X.ent[m[1]]) { var p = _audPick_(X.ent[m[1]], ms, user, false); if (p) return { k: 'entry', sid: p.s.sid, label: 'استعادة القيد لما قبل هذه العملية' }; }
  m = rec.match(/^AP:(.+)$/);
  if (m && typeof VZ_PAY_SHEET !== 'undefined' && X.rowk[VZ_PAY_SHEET + '|' + m[1]]) { var q = _audPick_(X.rowk[VZ_PAY_SHEET + '|' + m[1]], ms, user, false); if (q) return { k: 'rows', sids: [q.s.sid], label: 'استعادة الدفعة لما قبل هذه العملية' }; }
  if (/^(تعديل دفعة حساب|تعديل دفعات حساب|حذف دفعة|حذف تحويل عملة)/.test(act) && X.rowc.length) {
    var rsh = null; if (X.rowc.some(function (s) { return !s.raw; })) try { rsh = _snapRowSheet_(); } catch (eR) {}
    var hits = X.rowc.filter(function (s) {
      var d = ms - s.ms; if (isNaN(d) || d < -5000 || d > 120000 || (s.by && s.by !== user)) return false;
      if (s.raw) return String(s.raw[1]) === rec;   // (899)
      try { var v = rsh.getRange(s.row, 1, 1, rsh.getLastColumn()).getValues()[0], row = _snapUnpack_(v.slice(6)); return row && String(row[1]) === rec; } catch (eU) { return false; }   // نفس العميل
    });
    if (hits.length) return { k: 'rows', sids: hits.slice(0, 50).map(function (s) { return s.sid; }), client: rec, label: 'استعادة ' + (hits.length > 1 ? hits.length + ' دفعات' : 'الدفعة') + ' لما قبل هذه العملية' };
  }
  if (X.trip[rec]) { var t = _audPick_(X.trip[rec], ms, user, true); if (t && t.i > 0) return { k: 'trip', trip: rec, sid: t.s.sid, label: 'التراجع عن هذه العملية بالرحلة' }; }
  return null;
}
// نفس صيغة getAuditLog (timestamp/username/action/recordId/field/oldValue/newValue/screen) + seq/req/type/hash + undo
function audList2(authToken, f) {
  var session = requireAuditLogPermission_(authToken);
  f = f || {};
  var canUndo = false; try { canUndo = (typeof _snapCanRestore_ === 'function' && _snapCanRestore_(authToken)) || _sessionHasPerm_(session, 'admin'); } catch (e) {}
  if (!_audDb_() && !PropertiesService.getScriptProperties().getProperty(AUD_PROP_ID_)) return { success: true, rows: [], total: 0, canUndo: canUndo };
  _audFlushSoft_();
  var lim = Math.min(+f.limit || 500, 2000), out = [];
  var u = String(f.username || '').trim(), ty = String(f.type || ''), q = String(f.entity || '').trim(), rid = String(f.recordId || '').trim(), ac = String(f.action || '').trim();
  var from = String(f.fromDate || ''), to = String(f.toDate || ''), scr = String(f.screen || ''), withLogin = !!f.showLoginLogout;
  var total = _audScan_(from, function (r) {
      var ms = _audNaive_(r[1]), d = isNaN(ms) ? '' : new Date(ms).toISOString().slice(0, 10);
      if (to && d && d > to) return false;
      if (from && d && d < from) return true;
      if (!withLogin && String(r[5]) === 'دخول/خروج') return false;
      if (u && String(r[2]).indexOf(u) < 0) return false;
      if (ty && String(r[5]) !== ty) return false;
      if (ac && String(r[6]).indexOf(ac) < 0) return false;
      if (rid && String(r[7]).indexOf(rid) < 0) return false;
      if (q && [r[7], r[8], r[9], r[10]].join(' ').indexOf(q) < 0) return false;
      var screen = 'other'; try { screen = _auditScreen_(String(r[6]), String(r[8]), String(r[7])); } catch (eS) {}
      if (scr && !(typeof _auditScreenMatch_ === 'function' ? _auditScreenMatch_(screen, scr) : screen === scr)) return false;
      out.push({ seq: String(r[0]), ms: ms, timestamp: _audMdy_(ms) || String(r[1]), username: String(r[2]), action: String(r[6]), recordId: String(r[7]), field: String(r[8]),
        oldValue: String(r[9]), newValue: String(r[10]), type: String(r[5]), req: String(r[4]), sess: String(r[3]), hash: String(r[11]),
        screen: screen, screenLabel: (typeof AUDIT_SCREEN_LABELS_ !== 'undefined' && AUDIT_SCREEN_LABELS_[screen]) || 'أخرى', _r: r });
      return out.length >= lim;
  });
  if (canUndo && out.length) {
    var X = _audUndoIdx_(out.reduce(function (m, e) { return isNaN(e.ms) ? m : Math.min(m, e.ms); }, Date.now())), seenReq = {};
    out.forEach(function (e) {
      if (!/تعديل|حذف|إلغاء|إضافة/.test(e.type)) { delete e._r; return; }
      var key = e.req + '|' + e.recordId;
      if (seenReq[key]) { delete e._r; return; }   // زر واحد لكل حفظة على نفس السجل
      seenReq[key] = 1;
      try { var un = _audUndoFor_(e._r, X, e.ms); if (un) e.undo = un; } catch (eU) {}
      delete e._r;
    });
  } else out.forEach(function (e) { delete e._r; });
  return { success: true, rows: out, total: total, canUndo: canUndo };
}
// تنفيذ الاستعادة لعملية — كل مسار يعيد التحقق من الصلاحية بنفسه (المدير/«استعادة النسخ السابقة»/«التراجع بسجل الرحلات»)
function audUndo(authToken, un, dry) {
  un = un || {};
  if (un.k === 'acc') return glAccountRestore(authToken, String(un.id || ''), !!dry);
  if (dry) return { success: true, dry: true, ok: true };
  if (un.k === 'entry') return glEntrySnapRestore(authToken, String(un.sid || ''));
  if (un.k === 'rows') { var n = 0; (un.sids || []).slice(0, 50).forEach(function (sid) { snapRowRestore(authToken, String(sid)); n++; }); return { success: true, done: n }; }
  if (un.k === 'trip') return tripUndoChange(authToken, String(un.trip || ''), String(un.sid || ''));
  throw new Error('لا توجد استعادة تلقائية لهذا النوع من العمليات — استخدم «⏪ التراجع الزمني»');
}
