/* ============================================================================
   🔗 (7.15.0) ربط برنامج الحجوزات بالحسابات العامة (برنامج العمرة) — المرحلة H2
   ----------------------------------------------------------------------------
   • لا يغيّر شيئاً في كشف الحساب ولا في سجل الدفعات: البيانات المحاسبية لكل دفعة (الحساب النقدي
     الذي دخلت/خرجت منه، والعملة التي دُفعت بها فعلاً ومبلغها بتلك العملة) تُحفظ في شيت مخفي
     مستقل «البيانات المحاسبية للدفعات» مفتاحه معرّف الدفعة، ويقرؤه برنامج الحسابات عند المزامنة.
   • قائمة الخزائن والبنوك والعهد والوكلاء تُقرأ من ملف الحسابات العامة (GL_Accounts) للقراءة فقط.
   • رقم القيد الآلي (JE-xxxxxx) لكل دفعة وحجز يُقرأ من ملف الحسابات ويُعرض بجانب رقم القيد اليدوي
     الذي يبقى كما هو.
   ============================================================================ */
var GLL_META_SHEET_ = 'البيانات المحاسبية للدفعات';
var GLL_META_HEADERS_ = ['معرّف الدفعة', 'الحساب النقدي', 'العملة', 'المبلغ بالعملة', 'بواسطة', 'في'];
var GLL_CUR_ = { SAR: 1, EGP: 1, USD: 1 };

function glLinkId_() { var p = PropertiesService.getScriptProperties(); return (p.getProperty('GL_LINK_SS_ID') || p.getProperty('GL_SPREADSHEET_ID') || '').trim(); }   // (H4) نفس ملف الحسابات العامة للمشروع
function glLinkSS_() {
  var id = glLinkId_(); if (!id) return null;
  // (V4.445) داخل مشروع العمرة ونفس ملف الحسابات ⇒ عبر طبقة التخزين (_glSS_) فتُقرأ GL_Accounts/GL_Settings من Postgres حين تكون مفعَّلة (مجموعة glcore)
  try { if (typeof _glSS_ === 'function' && typeof _glSSId_ === 'function' && _glSSId_() === id) return _glSS_(); } catch (e) {}
  return SpreadsheetApp.openById(id);
}

function glLinkMetaSheet_() {
  var ss = getSS_(), sh = ss.getSheetByName(GLL_META_SHEET_);
  if (!sh) {
    sh = ss.insertSheet(GLL_META_SHEET_);
    sh.getRange(1, 1, 1, GLL_META_HEADERS_.length).setValues([GLL_META_HEADERS_]).setFontWeight('bold');
    sh.getRange('A:C').setNumberFormat('@');
    sh.setFrozenRows(1);
    try { sh.hideSheet(); } catch (e) {}
  }
  return sh;
}
// حفظ/حذف البيانات المحاسبية لدفعة. p = {glCash, glCur, glAmount} — glCash فارغ يحذفها
function glLinkSavePayMeta_(id, p, user) {
  id = String(id || '').trim(); if (!id) return;
  var cash = String(p.glCash || '').trim().replace(/[^0-9]/g, '');
  var cur = String(p.glCur || 'SAR').trim().toUpperCase(); if (!GLL_CUR_[cur]) cur = 'SAR';
  var amt = parseFloat(String(p.glAmount == null ? '' : p.glAmount).replace(/[,٬\s]/g, '')) || 0;
  if (cash && cur !== 'SAR' && !(amt > 0)) throw new Error('أدخل المبلغ بالعملة المدفوع بها (' + cur + ')');
  var sh = glLinkMetaSheet_(), last = sh.getLastRow(), row = -1;
  if (last > 1) {
    var ids = sh.getRange(2, 1, last - 1, 1).getValues();
    for (var i = 0; i < ids.length; i++) if (String(ids[i][0]) === id) { row = i + 2; break; }
  }
  var who = (user && (user.username || user.name)) || String(user || '');
  if (!cash) { if (row > 0) sh.deleteRow(row); return; }
  var vals = [[id, cash, cur, cur === 'SAR' ? '' : amt, who, new Date()]];
  if (row > 0) sh.getRange(row, 1, 1, vals[0].length).setValues(vals);
  else sh.getRange(sh.getLastRow() + 1, 1, 1, vals[0].length).setValues(vals);
}

// ---------- قراءة ملف الحسابات (مع كاش 10 دقائق) ----------
function glLinkAccounts_() {
  try { if (typeof _glPgChk951_ === 'function') _glPgChk951_(); } catch (eV) {}   // (V4.951)
  var cache = CacheService.getScriptCache(), hit = cache.get('gll_accs2');
  if (hit) { try { return JSON.parse(hit); } catch (e) {} }
  var ss = glLinkSS_(); if (!ss) return null;
  var out = [], roles = {};
  var set = ss.getSheetByName('GL_Settings');
  if (set && set.getLastRow() > 1) set.getRange(2, 1, set.getLastRow() - 1, 2).getValues().forEach(function (r) {
    var k = String(r[0] || ''); if (/^auto_acc_hb_(cash|via|manual)$/.test(k)) roles[String(r[1] || '')] = k.replace('auto_acc_', '');
  });
  var sh = ss.getSheetByName('GL_Accounts');
  if (sh && sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, 9).getValues().forEach(function (r) {
    var code = String(r[0] || '').trim(), kind = String(r[6] || '').trim();
    if (!code || String(r[4]) === 'نعم' || String(r[8]) === 'لا') return;
    // (V4.258) كل الحسابات الفرعية بالدليل (لا الخزائن/البنوك فقط) — الباقي تحت «حسابات أخرى»
    if (!/^(safe|bank|custody|agent)$/.test(kind) && !roles[code]) kind = 'other';
    out.push({ code: code, name: String(r[1] || ''), kind: roles[code] ? 'role' : kind, currency: String(r[5] || ''), role: roles[code] || '' });
  });
  var ord = { safe: 1, bank: 2, custody: 3, agent: 4, role: 5, other: 6 };
  out.sort(function (a, b) { return (ord[a.kind] || 9) - (ord[b.kind] || 9) || (a.code < b.code ? -1 : 1); });
  try { cache.put('gll_accs2', JSON.stringify(out), 600); } catch (e) {}
  return out;
}

// ---------- واجهات للواجهة ----------
function glLinkConfig(token) {
  var user = requireSession_(token);
  var id = glLinkId_(), res = { linked: !!id, isAdmin: user.role === 'admin', accounts: [] };
  if (user.role === 'admin') res.glId = id;
  if (!id) return res;
  try { res.accounts = glLinkAccounts_() || []; } catch (e) { res.error = 'تعذّر فتح ملف الحسابات: ' + e.message; }
  return res;
}
function glLinkSaveConfig(token, glId) {
  requireAdmin_(token);
  var id = String(glId || '').trim().replace(/^.*\/d\/([a-zA-Z0-9_-]+).*$/, '$1');
  var p = PropertiesService.getScriptProperties();
  if (!id) { p.deleteProperty('GL_LINK_SS_ID'); return { ok: true, linked: false }; }
  var ss = SpreadsheetApp.openById(id);
  if (!ss.getSheetByName('GL_Accounts')) throw new Error('هذا ليس ملف الحسابات العامة (لا يوجد به GL_Accounts)');
  p.setProperty('GL_LINK_SS_ID', id);
  CacheService.getScriptCache().removeAll(['gll_accs', 'gll_accs2', 'gll_ents']);
  return { ok: true, linked: true, name: ss.getName() };
}
