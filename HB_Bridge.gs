/* ============================================================================
   🏨 (V4.211) المرحلة H4 — برنامج الحجوزات داخل مشروع برنامج العمرة (برنامج واحد)
   ----------------------------------------------------------------------------
   ملفات HB_* هي برنامج الحجوزات نفسه كما هو (تُولَّد من hotels/ بالأداة tools/hb_merge.py) — نفس
   الشاشات والكشف والتأكيدات والبوت والبوابة. هذا الملف هو «الجسر» بين البرنامجين:
     • ملف بيانات الحجوزات: يُفتح بمعرّفه (المشروع مرتبط بشيت العمرة)، من نفس إعداد الربط بالحسابات.
     • الدخول الموحّد: زر «🏨 حجوزات الفنادق» ببرنامج العمرة يُصدر رمزاً لمرة واحدة (دقيقتان) يفتح
       برنامج الحجوزات بمستخدمه المطابق (نفس اسم الدخول) بلا تسجيل دخول ثانٍ.
     • الروابط: ?page=hotels (البرنامج) و ?page=portal (بوابة العملاء) على نفس رابط النشر، وويب هوك
       بوت الحجوزات يُميَّز بمعامل tghook — راجع doGet/doPost في Code.gs.
     • النقل: استيراد إعدادات المشروع القديم (التوكنات، سر البوابة، العهد، مصدر الحجوزات…) مرة واحدة.
   ============================================================================ */
var HB_PROGRAM_PROP_ = 'HB_PROGRAM_SS_ID';
var HB_MIGRATION_SHEET_ = '_hb_migration';

function hbProgramId_() {
  var id = PropertiesService.getScriptProperties().getProperty(HB_PROGRAM_PROP_) || '';
  if (!id) { try { id = _glSettings_().hb_ss_id || ''; } catch (e) {} }
  return String(id).trim();
}
var _HB_PROGRAM_SS_ = null;
// (V4.451) أي فتح لملف برنامج الحجوزات بمعرّفه يمر بنفس الغلاف (وإلا تُقرأ الأوراق المنقولة من الشيت الراكد)
function hbBookById_(id) {
  try { if (id && id === hbProgramId_()) return hbProgramSS_(); } catch (e) {}
  if (typeof _hbConnWrapId_ === 'function') return _hbConnWrapId_(id, function () { return SpreadsheetApp.openById(id); });   // (V4.452) ملف المصدر الموصول ⇒ بلا فتح
  return SpreadsheetApp.openById(id);
}
function hbProgramSS_() {
  if (_HB_PROGRAM_SS_) return _HB_PROGRAM_SS_;
  var id = hbProgramId_();
  if (!id) throw new Error('لم يُحدَّد ملف برنامج الحجوزات — من «الحسابات العامة ← 🏨 الحجوزات ← الربط والمزامنة» الصق رابط الملف');
  _HB_PROGRAM_SS_ = SpreadsheetApp.openById(id);
  if (typeof _stWrapSS_ === 'function') _HB_PROGRAM_SS_ = _stWrapSS_(_HB_PROGRAM_SS_, 'hb');   // (V4.451) الأوراق الداخلية من طبقة التخزين (مجموعة hb)
  try { var _hc = (typeof _hbConn_ === 'function') ? _hbConn_() : null; if (_hc && _hc.sheetId === id) _HB_PROGRAM_SS_ = _hbConnProxy_(_HB_PROGRAM_SS_); } catch (eHc) {}   // (V4.452) شيتات الإدخال داخل ملف البرنامج ⇒ الموصل
  return _HB_PROGRAM_SS_;
}

/* ---------- الدخول الموحّد ---------- */
// من واجهة الحجوزات: يستبدل الرمز بجلسة حجوزات عادية لنفس اسم المستخدم (صلاحياته هناك كما هي)
function hbSsoLogin(code) {
  try {
    code = String(code || '').replace(/[^\w-]/g, '');
    var cache = CacheService.getScriptCache(), raw = code ? cache.get('hbsso_' + code) : null;
    if (!raw && code && typeof _supaOn_ === 'function' && _supaOn_()) {   // (V4.422) الرمز صدر من Postgres (048): حذف ذرّي = استعمال واحد
      try {
        var dr = _supaReq_('delete', 'hb_sso?code=eq.' + encodeURIComponent(code) + '&expires_at=gt.' + encodeURIComponent(new Date().toISOString()), null, 'return=representation'), rr = [];
        try { rr = JSON.parse(dr.text || '[]'); } catch (eJ0) {}
        if (dr.code < 300 && rr.length) raw = JSON.stringify({ u: rr[0].username, admin: !!rr[0].is_admin, cap: rr[0].cap || 'view' });
      } catch (ePg) { Logger.log('hbsso pg: ' + ePg); }
    }
    if (!raw) throw new Error('انتهت صلاحية رابط الدخول — افتح برنامج الحجوزات من جديد من برنامج العمرة، أو سجّل الدخول يدويًا');
    cache.remove('hbsso_' + code);
    var info = JSON.parse(raw), sh = ensureUsersSheet_(), rowIdx = findUserRow_(sh, info.u), row = null;
    if (rowIdx !== -1) row = sh.getRange(rowIdx, 1, 1, 8).getValues()[0];
    else if (info.admin && sh.getLastRow() > 1) {
      // مدير برنامج العمرة بلا مستخدم بنفس الاسم هنا ← أول مدير مفعَّل في برنامج الحجوزات
      sh.getRange(2, 1, sh.getLastRow() - 1, 8).getValues().some(function (r) {
        if (r[6] !== false && userRecordFromRow_(r).role === 'admin') { row = r; return true; }
        return false;
      });
    }
    if (!row) throw new Error('المستخدم «' + info.u + '» غير معرَّف في برنامج الحجوزات — يضيفه المدير من شاشة «👤 المستخدمون» بنفس اسم الدخول');
    if (row[6] === false) throw new Error('هذا الحساب معطَّل في برنامج الحجوزات — تواصل مع المدير');
    var user = userRecordFromRow_(row), minutes = getSessionDurationMinutes(), token = Utilities.getUuid();
    var sessions = readSessions_();
    sessions[token] = { username: user.username, expiresAt: Date.now() + minutes * 60000, cap: info.cap || 'view' };
    user = capUserBySso_(user, info.cap || 'view');
    writeSessions_(sessions);
    hbLogChange_(user, 'الدخول', user.username, 'دخول موحّد من برنامج العمرة (' + info.u + ')', '', '');
    return safeReturn_({ ok: true, token: token, user: user, sessionMinutes: minutes, supa: _hbSupa_(user.username, info.cap || 'view') });
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

/* ⚙️ (V4.453) رمز Supabase لبرنامج الحجوزات: دوال البرنامج تعمل بدالة gas (Edge) بدل Apps Script.
   الرمز بلا صلاحيات برنامج العمرة (perms فارغة، app_user = hb:<اسم المستخدم>) ويحمل hb:{u, cap} ⇒ تبني منه gas بطاقة المستخدم
   من ورقة «المستخدمون» (طبقة التخزين) مع نفس سقف الدخول الموحّد. gas: هل فعّل المالك supaGasOn. */
function _hbSupa_(username, cap) {
  try {
    if (typeof _supaTokenFor_ !== 'function') return null;
    var r = _supaTokenFor_({ username: 'hb:' + username, fullName: username, permissions: [] }, { hb: { u: String(username), cap: cap || '' } });
    if (!r || !r.enabled) return null;
    var P = PropertiesService.getScriptProperties();
    return { url: r.url, anon: r.anon, token: r.token, expiresAt: r.expiresAt, gas: P.getProperty('SUPA_GAS_OK') === '1' && P.getProperty('HB_GAS_OFF') !== '1' };
  } catch (e) { return null; }
}
function hbSupaToken(token) {
  var cs = checkSession(token); if (cs && cs.ok && cs.erp) return { ok: true, supa: null };   // (V4.457) جلسة برنامج العمرة تستعمل رمزها هي (بسقف hotels.*) — لا رمز حجوزات مستقل لها
  var user = requireSession_(token), sess = readSessions_()[token] || {};
  return { ok: true, supa: _hbSupa_(user.username, sess.cap || '') };
}

/* 🏨 (V4.457) برنامج الحجوزات مدمج بصفحة برنامج العمرة نفسها (لا صفحة Apps Script ثانية ولا دخول موحّد):
   وجلسة برنامج العمرة نفسها = جلسة الحجوزات
   (checkSession يقبل رمزها بنفس قواعد الدخول الموحّد: نفس الاسم أو أول مدير للمدير + سقف hotels.*). */
function _hbErpUser_(token) {
  var s = null; try { s = validateSession_(token); } catch (e) { s = null; }
  if (!s) return null;
  var isAdm = _sessionHasPerm_(s, 'admin');
  var cap = isAdm ? 'admin' : (['delete', 'edit', 'add', 'view'].filter(function (c) { return _sessionHasPerm_(s, 'hotels.' + c); })[0] || '');
  if (!cap) return null;
  var sh = ensureUsersSheet_(), i = findUserRow_(sh, s.username), row = null;
  if (i !== -1) row = sh.getRange(i, 1, 1, 8).getValues()[0];
  else if (isAdm && sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, 8).getValues().some(function (r) { if (r[6] !== false && userRecordFromRow_(r).role === 'admin') { row = r; return true; } return false; });
  if (!row || row[6] === false) return null;
  return capUserBySso_(userRecordFromRow_(row), cap);
}

/* ---------- نقل الإعدادات من المشروع القديم ---------- */
// المشروع القديم (بعد استبدال كوده بملف hotels/OLD_PROJECT_Stub.gs) يكتب خصائصه في ورقة مخفية
// «_hb_migration» داخل ملف الحجوزات عبر hbExportPropsForMerge. هنا تُقرأ وتُحفظ ثم تُحذف الورقة.
var HB_MIGRATION_SKIP_ = { ACTIVE_SESSIONS: 1, GL_LINK_SS_ID: 1, TELEGRAM_HOOK_BASEURL: 1, TELEGRAM_POLL_OFFSET: 1 };
var HB_MIGRATION_RENAME_ = { GEMINI_API_KEY_1: 'HB_GEMINI_API_KEY_1', GEMINI_API_KEY_2: 'HB_GEMINI_API_KEY_2' };
function _hbImportProps_() {
  var ss = hbProgramSS_(), sh = ss.getSheetByName(HB_MIGRATION_SHEET_);
  if (!sh || sh.getLastRow() < 2) throw new Error('لا توجد ورقة «' + HB_MIGRATION_SHEET_ + '» بملف الحجوزات — شغّل hbExportPropsForMerge في المشروع القديم أولاً');
  var p = PropertiesService.getScriptProperties(), n = 0, skipped = [];
  sh.getRange(2, 1, sh.getLastRow() - 1, 2).getValues().forEach(function (r) {
    var k = String(r[0] || '').trim(), v = String(r[1] == null ? '' : r[1]);
    if (!k) return;
    if (HB_MIGRATION_SKIP_[k]) { skipped.push(k); return; }
    k = HB_MIGRATION_RENAME_[k] || k;
    if (k === 'GEMINI_API_KEY' || k === 'TELEGRAM_BOT_TOKEN' || k === 'TELEGRAM_CHAT_ID' || k === 'SESSION_DURATION_MINUTES') { skipped.push(k + ' (مفتاح يخص برنامج العمرة)'); return; }
    p.setProperty(k, v); n++;
  });
  ss.deleteSheet(sh);
  return { imported: n, skipped: skipped };
}
// للمدير من المحرر: نقل الإعدادات + تجهيز مشغّلات تليجرام/العهد + ضبط ويب هوك البوت على الرابط الجديد
function hbFinishMigration() {
  // (V4.243) صاحب السكربت قد لا يُعرَف ببريده داخل مشروع العمرة ⇒ يُسمح فقط ما دامت ورقة النقل «_hb_migration» موجودة
  // (تنشئها دالة التصدير بالمشروع القديم وتُحذف هنا بعد الاستيراد مباشرة — نافذة دقائق لمرة واحدة)
  var hasMig = false; try { hasMig = !!hbProgramSS_().getSheetByName(HB_MIGRATION_SHEET_); } catch (e0) {}
  if (!hasMig) throw new Error('لا توجد ورقة «' + HB_MIGRATION_SHEET_ + '» بملف الحجوزات — شغّل أولاً hbExportPropsForMerge من محرر مشروع الحجوزات القديم (بعد لصق ملف OLD_PROJECT_Stub فيه)، ثم أعد تشغيل hbFinishMigration هنا');
  requireScriptOwner_({ allowNoEmail: true });
  var r = _hbImportProps_();
  try { ensureTgQueueSheet_(); ensureTelegramTrigger_(); r.triggers = 'OK'; } catch (e) { r.triggers = e.message; }
  try { tgWebhookSelfHeal_(); r.webhook = 'OK'; } catch (e) { r.webhook = e.message; }
  Logger.log(JSON.stringify(r));
  return r;
}

/* ---------- 🏨 (V4.226) بيانات الحجز من كشف الحساب بالحسابات العامة: عرض وتعديل ----------
   السطر المرتبط بحجز (قيد AUTO:HB) يفتح بيانات الحجز من شيت المصدر نفسه، والتعديل يُكتب بنفس دالة
   برنامج الحجوزات (editBookingFieldsAsUser_ — نفس السجل والتنبيهات وقاعدة «مؤكد») بهوية المستخدم المطابق
   وسقف صلاحيته، ثم يُعاد بناء قيد الحجز بالحسابات العامة (التعديل بعد القيد ينتظر الاعتماد كالمعتاد). */
function _hbBridgeUser_(session) {
  var sh = ensureUsersSheet_(), idx = findUserRow_(sh, session.username), row = null, isAdm = _sessionHasPerm_(session, 'admin');
  if (idx !== -1) row = sh.getRange(idx, 1, 1, 8).getValues()[0];
  else if (isAdm && sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, 8).getValues().some(function (r) { if (r[6] !== false && userRecordFromRow_(r).role === 'admin') { row = r; return true; } return false; });
  if (!row) throw new Error('المستخدم «' + session.username + '» غير معرَّف في برنامج الحجوزات — يضيفه المدير بنفس اسم الدخول');
  if (row[6] === false) throw new Error('حسابك معطَّل في برنامج الحجوزات');
  var cap = isAdm ? 'admin' : (['delete', 'edit', 'add', 'view'].filter(function (c) { return _sessionHasPerm_(session, 'hotels.' + c); })[0] || 'view');
  return capUserBySso_(userRecordFromRow_(row), cap);
}
function _hbBridgeFind_(glKey) {
  _GL_HB_MEMO_ = null;
  var b = _glHbRead_().bookings.filter(function (x) { return x.key === glKey; })[0];
  if (!b) throw new Error('لم يُعثر على الحجز بملف الحجوزات (ربما حُذف أو تغيّر رقمه الداخلي)');
  var s = getSourceSettings_(), ss = openSourceSpreadsheet_(s), sh = ss.getSheetByName(b.city === 'مكة' ? s.meccaSheet : s.medinaSheet);
  if (!sh) throw new Error('شيت ' + b.city + ' غير موجود بمصدر الحجوزات');
  var row = b.row, raw = sh.getRange(row, 1, 1, SOURCE_LAST_COL).getValues()[0];
  if (b.inner && String(raw[2] || '').trim() !== b.inner) {   // الصف تحرّك — بحث بالرقم الداخلي
    var start = b.city === 'مكة' ? s.meccaStartRow : s.medinaStartRow, last = sh.getLastRow(), vals = last >= start ? sh.getRange(start, 1, last - start + 1, SOURCE_LAST_COL).getValues() : [];
    row = 0; vals.some(function (r, i) { if (String(r[2] || '').trim() === b.inner) { raw = r; row = start + i; return true; } return false; });
    if (!row) throw new Error('لم يُعثر على الحجز ' + b.inner + ' بشيت ' + b.city);
  }
  return { key: bookingKey_(raw, b.city), raw: raw, city: b.city, row: row };
}

/* ---------- 🏨 (V4.242 — دمج المرحلة 2) شاشات الحجوزات داخل برنامج العمرة ----------
   الشاشات الجديدة (🏨 الفنادق: الحجوزات · الوصول والأرصدة · بيان الأرصدة) تستدعي دوال برنامج الحجوزات نفسها
   (searchBookings / appendBookingFromForm / editBookingFields / getArrivalsByDateRange / getPartyBalancesAsOf …)
   بجلسة حجوزات تُصدَر هنا لنفس المستخدم المطابق وبسقف صلاحيته ببرنامج العمرة — فتبقى قواعد الصلاحيات (المدينة،
   الجانب المالي، مستوى الشاشة) والسجل والتنبيهات وحساب الأسعار مطابقة حرفياً لبرنامج الحجوزات. */
/* 🔄 (V4.332) زر المزامنة الاحتياطية بكشف الفندق (شاشة كشف الحساب ببرنامج الحجوزات): يُظهر فوراً أي دفعة مسجَّلة بالحسابات العامة على
   هذا الطرف (أي تاريخ) ولم تظهر بكشفه. الدفعات الجديدة تصل لحظياً بالحفظ — هذا احتياطي يدوي. party فارغ ⇒ كل الأطراف.
   الجلسة جلسة برنامج الحجوزات (صلاحية تسجيل الدفعات). */
/* 🛠️ (V4.341) دفعة بكشف الفندق بلا قيد مطابق: مرشَّحات للربط · ربط يدوي · إنشاء قيدها التلقائي · تعليمها «لا تحتاج قيداً» */
/* 🔍 (V4.338) تقرير الدفعات المشتبه بتكرارها (نفس الطرف والتاريخ والمبلغ) + تنفيذ قرار المستخدم (حذف/دمج/إبقاء/تجاهل) */
/* ⚡ (V4.330) الربط اللحظي لتعديلات شيتات الحجوزات المباشرة (والحذف اليدوي للدفعات): كل تعديل يدوي بالشيت يضع علامة «مستحق»
   ثم تُحدَّث قيود الحجوزات (AUTO:HB) بالحسابات العامة فوراً لو لم تجرِ مزامنة خلال آخر 45 ثانية، وإلا تلتقطها مهمة الدقيقة
   (drainTelegramQueue) خلال أقل من دقيقة — فلا حاجة لضغط مزامنة يدوية. التجميع يمنع بناء القيود مع كل خلية في لصق جماعي. */
var HB_LIVE_GAP_MS_ = 45000;
function hbGlLiveTouch_() {
  try {
    if (typeof _glHbOn_ !== 'function' || !_glHbOn_()) return;
    CacheService.getScriptCache().put('hb_live_due', String(Date.now()), 900);
    hbGlLiveRun_();
  } catch (e) { Logger.log('hbGlLiveTouch_: ' + e.message); }
}
/* ⚡ (V4.354) إضافة/تعديل حجز من النموذج أو شاشة الحجوزات أو بوت تليجرام (كتابة بالسكربت لا تُطلق مشغّل تعديل الشيت)
   كانت تنتظر المزامنة الساعية. الآن: علامة «مستحق» فقط (بلا أي تأخير للحفظ) ⇒ مهمة الدقيقة تسجّل القيد خلال أقل من دقيقة،
   وعلامة gl_dirty احتياطاً ⇒ المزامنة اللحظية من أي متصفح مفتوح تلتقطه لو مشغّل الدقيقة غير مثبَّت (البوت معطَّل) */
var HB_GL_LIVE_TYPES_ = /^(حجز جديد|تعديل حجز|دفعة|حذف دفعة|إعادة تسمية طرف|استيراد دفعات قديمة)$/;
function hbGlLiveMark_(type) {
  try {
    if (type && !HB_GL_LIVE_TYPES_.test(String(type))) return;
    if (typeof _glHbOn_ !== 'function' || !_glHbOn_()) return;
    var c = CacheService.getScriptCache(), now = String(Date.now());
    c.put('hb_live_due', now, 900); c.put('gl_dirty', now, 21600);
  } catch (e) { Logger.log('hbGlLiveMark_: ' + e.message); }
}
function hbGlLiveRun_() {
  var c = CacheService.getScriptCache();
  if (!c.get('hb_live_due') || c.get('hb_live_busy')) return null;
  if (Date.now() - (+c.get('hb_live_at') || 0) < HB_LIVE_GAP_MS_) return null;
  if (typeof _glHbOn_ !== 'function' || !_glHbOn_()) { c.remove('hb_live_due'); return null; }
  c.put('hb_live_busy', '1', 300);
  try {
    var lock = _glLock_();
    if (!lock.tryLock(20000)) { _GL_LOCKN_ = Math.max(0, _GL_LOCKN_ - 1); return null; }   // القفل مشغول ⇒ تبقى «مستحقة» لدورة الدقيقة التالية
    try {
      c.remove('hb_live_due'); c.put('hb_live_at', String(Date.now()), 21600);
      _GL_HB_MEMO_ = null; _GL_ACC_MEMO_ = null; _GL_SET_MEMO_ = null;
      var a = _glAutoRun_('تعديل مباشر بشيت الحجوزات', false, { onlyRx: /^AUTO:HB[PL]?:|^AUTO:HBOPEN$/ });
      if (a.created || a.updated || a.voided) {
        try { logChange_('الحجوزات', 'مزامنة لحظية لقيود الحجوزات', 'GL:hblive', '-', '-', 'جديد ' + a.created + '، معدّل ' + a.updated + '، ملغى ' + a.voided + (a.pending ? '، بانتظار الاعتماد ' + a.pending : '')); } catch (eL) {}
      }
      return a;
    } finally { _glUnlock_(lock); }
  } catch (e) { Logger.log('hbGlLiveRun_: ' + e.message); try { c.put('hb_live_due', String(Date.now()), 900); } catch (e2) {} return null; }
  finally { c.remove('hb_live_busy'); }
}

/* ---------- 📲 (V4.244) رابط ويب هوك بوت الحجوزات ----------
   داخل المحرر/المشغّلات قد يعيد ScriptApp.getService().getUrl() رابط الاختبار (/dev بمعرّف السكربت) لا رابط النشر
   (/exec بمعرّف النشر) — فسُجّل البوت على رابط لا يعمل بعد hbFinishMigration، والإصلاح الذاتي كل دقيقة يكرره.
   الحل: أول فتح لبرنامج العمرة من المتصفح (سياق النشر الحقيقي) يحفظ رابط /exec الصحيح، ويُعاد تسجيل البوت عليه فوراً. */
function hbRememberExecUrl_() {
  try {
    var u = String(ScriptApp.getService().getUrl() || '').split('?')[0];
    if (!/\/macros\/s\/[^\/]+\/exec$/.test(u)) return;          // رابط /dev أو غير معروف ⇒ لا شيء
    var c = CacheService.getScriptCache(); if (c.get('hb_exec_ok') === u) return;
    var p = PropertiesService.getScriptProperties(), old = p.getProperty(TG_PROP_HOOKURL_) || '';
    if (old !== u) {
      p.setProperty(TG_PROP_HOOKURL_, u);
      try { tgWebhookSelfHeal_(); } catch (e1) { Logger.log('hbRememberExecUrl_/heal: ' + e1.message); }
    }
    c.put('hb_exec_ok', u, 21600);
  } catch (e) { Logger.log('hbRememberExecUrl_: ' + e.message); }
}

/* ---------- 👤 (V4.253) صلاحيات الفنادق من شاشة «المستخدمون» ببرنامج العمرة ----------
   مستخدم الحجوزات = نفس اسم الدخول ببرنامج العمرة (الدخول موحّد). المدير يضبط من هنا مستوى كل شاشة حجوزات،
   والمدينة، والجانب المالي — ويُنشأ مستخدم الحجوزات تلقائياً إن لم يكن موجوداً (بكلمة مرور عشوائية: الدخول موحّد). */
function hbUsersMap(authToken) {
  var session = requireAuth_(authToken);
  if (!_sessionHasPerm_(session, 'admin')) throw new Error('للمدير فقط');
  var sh = ensureUsersSheet_(), data = sh.getDataRange().getValues(), out = {};
  for (var i = 1; i < data.length; i++) {
    if (!String(data[i][0] || '').trim()) continue;
    var u = userRecordFromRow_(data[i]);
    out[String(u.username).trim().toLowerCase()] = { username: u.username, displayName: u.displayName, role: u.role, permissions: u.permissions,
      bookingCityScope: u.bookingCityScope, financeLevel: u.financeLevel, accountScope: u.accountScope, active: u.active };
  }
  return { success: true, users: out, screens: ALL_SCREENS_.map(function (k) { return [k, SCREEN_LABELS_SRV_[k] || k]; }),
    levels: PERM_LEVELS_.map(function (k) { return [k, PERM_LEVEL_LABELS_[k]]; }), finance: FINANCE_LEVELS_.map(function (k) { return [k, FINANCE_LEVEL_LABELS_[k]]; }) };
}

/* ---------- 🏛️ (V4.357) دفعات برنامج الحجوزات عبر طابور الاعتماد (نفس آلية حسابات عملاء العمرة) ----------
   عند تفعيل «توحيد قنوات التسجيل» (ledger_central): الدفعة من كشف الفندق لا تُكتب بسجل الدفعات مباشرة — يُنشأ سند
   قبض/صرف مسودة بالحسابات العامة (الحساب المقابل إلزامي + فحص تكرار نفس اليوم) ويدخل طابور الاعتماد (Maker-Checker).
   عند الاعتماد يُرحَّل وتظهر الدفعة بكشف الفندق فوراً (مرآة V4.344). التسجيل من هذه الشاشة يتحكم فيه المدير من
   إعداد «التسجيل من الشاشات» (تفعيل/إيقاف + مستخدمون محددون). البنود اليدوية بالكشف تبقى مغلقة (قيد يومية من الحسابات). */
function hbPayRoute_(actingUser) {
  if (!hbLedgerClosed_()) { var f = hbGlOnlyFrom_(); if (f) throw new Error(HB_GL_ONLY_MSG_ + ' (منذ ' + f + ')'); return ''; }
  var a = _ledgerScrAllowed_('hb', actingUser.username, actingUser.role === 'admin');
  if (!a.ok) throw new Error(a.why || HB_LEDGER_MSG_);
  return 'ledger';
}
function hbLedgerSess_(u) { return { username: u.username, fullName: u.displayName || u.username, _hb: true, hbAdmin: u.role === 'admin' }; }
function hbPayDmy_(v) {
  if (!v) return '';
  var m = !(v instanceof Date) && String(v).match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);   // yyyy-mm-dd من نموذج الدفعة
  if (m) return ('0' + m[3]).slice(-2) + '/' + ('0' + m[2]).slice(-2) + '/' + m[1];
  if (/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(String(v))) return String(v);
  var d = v instanceof Date ? v : new Date(v);
  return isNaN(d.getTime()) ? String(v) : Utilities.formatDate(d, 'GMT+3', 'dd/MM/yyyy');
}
function hbLedgerOut_(r) {
  if (r && r.success) return { ok: true, pending: true, id: r.id, voucherNo: r.voucherNo, dupFlag: !!r.dupFlag,
    message: '⏳ سُجّلت كسند ' + (r.voucherNo || '') + ' بانتظار الاعتماد — تظهر بالكشف بعد اعتمادها' };
  return { ok: false, dup: !!(r && r.dup), dups: (r && r.dups) || [], code: (r && r.code) || '', error: (r && r.error) || 'تعذّر التسجيل' };
}
function hbLedgerPayArgs_(payment) {
  var cur = String(payment.glCur || 'SAR').toUpperCase();
  return { party: String(payment.partyName || '').trim(), date: hbPayDmy_(payment.date), amount: parseAmountLoose_(payment.amount), currency: 'SAR',
    desc: String(payment.note || '').trim() ? String(payment.note).trim() + ' — ' + String(payment.partyName || '').trim() : '',
    cp: String(payment.glCash || '').trim(), dir: payment.direction === 'in' ? 'in' : 'out', force: !!payment.force,
    cashCur: cur !== 'SAR' ? cur : '', cashAmt: cur !== 'SAR' ? payment.glAmount : '',
    cps: hbLedgerCps_(payment) };
}
// (V4.411) أطراف مقابلة متعددة: glExtra = [{cash, cur, amount, share}] — حصة الطرف الأول = الإجمالي − مجموع الحصص الأخرى
function hbLedgerCps_(payment) {
  var ex = (payment.glExtra || []).filter(function (x) { return x && String(x.cash || '').trim(); });
  if (!ex.length) return null;
  var total = parseAmountLoose_(payment.amount) || 0, sum = 0, out = [];
  ex.forEach(function (x) { var sh = parseAmountLoose_(x.share) || 0; sum += sh; out.push({ code: String(x.cash).trim(), cur: String(x.cur || 'SAR').toUpperCase(), amt: parseAmountLoose_(x.amount) || 0, share: sh }); });
  var cur0 = String(payment.glCur || 'SAR').toUpperCase();
  out.unshift({ code: String(payment.glCash || '').trim(), cur: cur0, amt: parseAmountLoose_(payment.glAmount) || 0, share: Math.round((total - sum) * 100) / 100 });
  return out;
}
function hbLedgerSubmitPay_(actingUser, payment) {
  try { return hbLedgerOut_(_ledgerSubmit_(hbLedgerSess_(actingUser), 'hb', hbLedgerPayArgs_(payment))); }
  catch (e) { return { ok: false, error: e.message }; }
}

/* ---------- 🔗 (V4.357) ربط الحساب الفندقي بحساب عام مباشرة من «بيانات الحساب» ----------
   حقل «الحساب العام» ببيانات الحساب: اختيار حساب فرعي من دليل الحسابات بالبحث ⇒ يُكتب الربط بخريطة أسماء برنامج
   الحجوزات (نفس GL_HB_Map — النوع يُستنتج من مجموعة الحساب) ⇒ مزامنة فورية: قيود حجوزات/دفعات الطرف بالحسابات العامة،
   وقيود الحسابات العامة على الحساب تُنسخ لكشف الفندق. والحساب المربوط يظهر بكوده واسمه. */
function hbGlTypeForAcc_(code, cur) {
  if (cur && GL_HB_TYPES_[cur] && GL_HB_TYPES_[cur].parent && code.indexOf(GL_HB_TYPES_[cur].parent) === 0) return cur;
  var best = '', len = 0;
  Object.keys(GL_HB_TYPES_).forEach(function (t) { var p = GL_HB_TYPES_[t].parent; if (p && code.indexOf(p) === 0 && p.length > len) { best = t; len = p.length; } });
  if (best) return best;
  var a = _glAccounts_().map[code] || {};
  return a.kind === 'client' ? 'عميل' : a.kind === 'custody' ? 'عهدة' : 'مورد';
}
function hbGlAccLink(token, name) {
  requirePermission_(token, 'statement', 'view');
  name = String(name || '').trim();
  if (typeof _glHbOn_ !== 'function' || !_glSSId_()) return { ok: true, linked: false, off: true };
  var m = _glHbMap_()[_glHbKey_(name)], a = m && m.code ? _glAccounts_().map[m.code] : null;
  return { ok: true, linked: !!a, code: a ? a.code : '', accName: a ? a.name : '', type: m ? m.type : '', ignored: !!(m && m.type === 'تجاهل') };
}
// قائمة الحسابات الفرعية النشطة للاختيار (كل الدليل — مرتبة: موردو/عملاء الحجوزات أولاً)
function hbGlAccList(token) {
  requirePermission_(token, 'statement', 'view');
  var pref = {}; Object.keys(GL_HB_TYPES_).forEach(function (t) { var p = GL_HB_TYPES_[t].parent; if (p) pref[p] = 1; });
  var out = _glAccounts_().list.filter(function (a) { return !a.isGroup && a.active !== false && !a._virtual && a.kind !== 'fx'; })
    .map(function (a) { var hb = Object.keys(pref).some(function (p) { return a.code.indexOf(p) === 0; }); return { code: a.code, name: a.name, kind: a.kind || '', cur: a.currency || '', hb: hb }; });
  out.sort(function (x, y) { return (y.hb - x.hb) || (x.code < y.code ? -1 : 1); });
  return { ok: true, accounts: out };
}
function hbGlAccLinkSave(token, name, code) {
  var user = requirePermission_(token, 'statement', 'edit');
  name = String(name || '').trim(); code = String(code || '').trim();
  if (!name) throw new Error('اسم الحساب مطلوب');
  if (!_glSSId_()) throw new Error('الحسابات العامة غير مُجهَّزة');
  var who = user.username || 'الحجوزات', res = { ok: true, code: code };
  var lock = _glLock_(); lock.waitLock(60000);
  try {
    _GL_ACC_MEMO_ = null; _GL_SET_MEMO_ = null; _GL_HB_MEMO_ = null;
    var accs = _glAccounts_(), map = _glHbMap_(), k = _glHbKey_(name), old = map[k], now = _glNow_();
    if (code) {
      var a = accs.map[code];
      if (!a) throw new Error('الحساب ' + code + ' غير موجود بدليل الحسابات');
      if (a.isGroup) throw new Error('«' + a.name + '» حساب تجميعي — اختر حساباً فرعياً');
      if (a.active === false) throw new Error('«' + a.name + '» حساب موقوف');
      map[k] = { name: name, type: hbGlTypeForAcc_(code, old && old.type), code: code, link: (old && old.link) || '', notes: (old && old.notes) || 'ربط من بيانات الحساب ببرنامج الحجوزات', by: who, at: now };
      res.accName = a.name; res.type = map[k].type;
    } else if (old) delete map[k];
    _glHbWriteAll_('hbmap', Object.keys(map).map(function (x) { var m = map[x]; return [m.name, m.type, m.code, m.link || '', m.notes || '', m.by || who, m.at || now]; }));
    logChange_(who, 'ربط حساب فندقي بحساب عام', 'GL:hb', name, old && old.code ? old.code : '-', code ? code + ' — ' + res.accName : '(فك الربط)');
  } finally { _glUnlock_(lock); }
  // مزامنة فورية: قيود حجوزات ودفعات هذا الطرف ⇒ ثم نسخ قيود الحساب العام لكشف الفندق
  if (code) {
    try {
      var lk = _glLock_();
      if (lk.tryLock(90000)) {
        try {
          _GL_HB_MEMO_ = null; _GL_ACC_MEMO_ = null; _GL_SET_MEMO_ = null;
          var r = _glAutoRun_(who, false, { onlyRx: /^AUTO:HB[PL]?:|^AUTO:HBOPEN$/ });
          res.sync = { created: r.created, updated: r.updated, voided: r.voided, pending: r.pending };
          try { var mr = _glHbMirrorAll_(name); res.mirrored = (mr && mr.mirrored) || 0; } catch (eM) { res.mirrorError = eM.message; }
          try { if (typeof invalidatePaymentsMemo_ === 'function') invalidatePaymentsMemo_(); } catch (eI) {}
        } finally { _glUnlock_(lk); }
      } else { _GL_LOCKN_ = Math.max(0, _GL_LOCKN_ - 1); hbGlLiveMark_('إعادة تسمية طرف'); res.deferred = true; }
    } catch (eS) { res.syncError = eS.message; }
  }
  return res;
}

// 🧪 (V4.360) زر «اختبار الرابط» في إعدادات بوت الحجوزات (HB_App: tgHookTestBtn) — كان يستدعي دالة غير موجودة.
//   يختبر رابط الويب هوك (المكتوب في الحقل أو المحفوظ) دون تسجيله. ok=0 (لا false) = اكتمل الاختبار والنتيجة فشل،
//   فتعرضها الواجهة كسطر أحمر برمز HTTP بدل «تعذّر الاختبار».
function testTelegramWebhookUrl(token, baseUrl) {
  try {
    requireAdmin_(token);
    var url = tgWebhookUrl_(baseUrl && String(baseUrl).trim() ? tgExecBase_(baseUrl) : '');
    if (!/^https:\/\//.test(url)) throw new Error('تعذّر تحديد رابط النشر — الصق رابط /exec في الحقل.');
    var r = tgSelfTestWebhook_(url);
    return safeReturn_({ ok: r.ok ? true : 0, code: r.code, location: r.location || '', verdict: r.verdict || '' });
  } catch (e) { return { ok: false, error: e.message }; }
}

// 🔗 (V4.366) لمرة واحدة بعد النشر (من مهمة الدقيقة): كل قيد مربوط يدوياً بدفعة حجوزات يُعاد نسخه لكشف الفندق بلا الطرف المربوط
function _glHbLinkedMirFix_() {
  var P = PropertiesService.getScriptProperties(); if (P.getProperty('HB_LNKMIR_V4366')) return;
  if (typeof _glHbOn_ !== 'function' || !_glHbOn_()) { P.setProperty('HB_LNKMIR_V4366', 'off'); return; }
  var pl = {}; try { pl = JSON.parse(_glSettings_().hb_paylink || '{}') || {}; } catch (e) {}
  var seen = {}; Object.keys(pl).forEach(function (k) { var e = String(pl[k] || ''); if (e && !seen[e]) { seen[e] = 1; _glMirQ_(e); } });
  P.setProperty('HB_LNKMIR_V4366', String(Object.keys(seen).length));
  if (Object.keys(seen).length) _glMirFlush_(40000);
}

/* 🔔 (V4.549) تنبيهَا «عُدّلت بعد القيد» و«ملغي/معدّل بعد الدخول» لقسم الفنادق الجديد — نفس مصدر الشاشة السابقة (غير المُراجَع فقط) */

/* 🔗 (V4.552) بعد حفظ الحجز من قاعدة البيانات مباشرة (hbk: bksave/bknew): ما بقي على Apps Script مؤقتاً —
   إبطال كاش مصدر الحجوزات (الشاشة السابقة والبوت) · تنبيه تليجرام · تحديث قيد الحجز بالحسابات العامة.
   الحفظ نفسه والسجل والتنبيهات تمّت بالقاعدة؛ فشل هذا النداء لا يُفقد شيئاً (القيد يُلحق بالمهمة الدورية). */
function hbBridgeAfterDb(authToken, glKey, kind, diffs, bookingKey) {
  var session = requireAuth_(authToken);
  if (!_sessionHasPerm_(session, 'admin') && !_sessionHasPerm_(session, 'hotels.edit') && !_sessionHasPerm_(session, 'hotels.add')) throw new Error('لا تملك صلاحية تعديل الحجوزات');
  var out = { success: true }, user = null;
  try { invalidateSourceCache_(); } catch (e0) {}
  try { user = _hbBridgeUser_(session); } catch (e1) {}
  var actor = user ? staffDisplayName_(user) : String(session.username || '');
  try {
    if (kind === 'new') {
      var f = _hbBridgeFind_(String(glKey || '')), raw = f.raw, dd = function (v) { return v instanceof Date ? Utilities.formatDate(v, 'GMT+3', 'dd/MM/yyyy') : String(v || ''); };
      var rc = { doubles: raw[10], triples: raw[11], quads: raw[12], quints: raw[13] }, sup = String(raw[14] || '').trim(), cl = String(raw[3] || '').trim();
      tgEnqueue_('booking_new', { client: cl, hotel: String(raw[4] || ''), city: f.city, checkIn: dd(raw[7]), checkOut: dd(raw[8]), rooms: tgRoomsCountStr_(rc), ref: String(raw[2] || ''),
        hotelRef: String(raw[17] || '').trim(), supplier: sup, by: actor, prices: tgBkPrices_(raw), balParties: [{ name: cl, roleHint: 'client' }].concat(sup ? [{ name: sup, roleHint: 'supplier' }] : []), ts: Date.now() });
    } else if (diffs && diffs.length && bookingKey) {
      tgNotifyBookingEdit_(String(bookingKey), diffs.slice(0, 40).map(function (d) { return { label: String(d.label || ''), oldVal: d.oldVal, newVal: d.newVal }; }), actor, 'من داخل البرنامج');
    }
  } catch (eT) { out.tg = eT.message; }
  var gl = { updated: 0, pending: 0 };
  try {
    if (typeof _glHbOn_ === 'function' && _glHbOn_()) {
      _GL_HB_MEMO_ = null; _GL_ACC_MEMO_ = null;
      var lock = _glLock_(); lock.waitLock(90000);
      try { var a = _glAutoRun_(session.username, false, { onlyKeys: ['AUTO:HB:' + glKey] }); gl = { updated: a.updated, pending: a.pending, created: a.created }; } finally { _glUnlock_(lock); }
    }
  } catch (eG) { gl.error = eG.message; }
  out.gl = gl;
  return out;
}
