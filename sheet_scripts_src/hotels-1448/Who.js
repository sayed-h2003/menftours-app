/**
 * 👤 هوية المعدِّل الحقيقية — مدمجة داخل سكربت الشيت (V4، كانت مشروعاً مستقلاً).
 * جوجل لا تكشف بريد المعدِّل إلا لمشغّل يملكه المعدِّل نفسه: كل مستخدم يفتح رابط التسجيل مرة (يعمل من الموبايل) فيُنشأ له مشغّل تعديل خاص به يضع هويته الموثّقة
 * بذاكرة السكربت المشتركة؛ ومشغّل مالك الملف يكتب _cs_who وسطر «سجل التعديلات» كاملاً (التعديل + الاسم والإيميل).
 * الأوراق المخفية: _cs_who (من عدّل ماذا) · _cs_reg (التسجيلات) · _cs_users (المستخدمون والصلاحيات + حالة تسجيل كل محرّر — يديرها المالك).
 */
function SS_() {
  var ss = null; try { ss = SpreadsheetApp.getActiveSpreadsheet(); } catch (e) {}
  var P = PropertiesService.getScriptProperties();
  if (ss) { try { if (P.getProperty('ssid') !== ss.getId()) P.setProperty('ssid', ss.getId()); } catch (e2) {} return ss; }
  return SpreadsheetApp.openById(P.getProperty('ssid'));
}
// يشغّله مالك الملف مرة من المحرر بعد أي تغيير بالأذونات: الموافقة هنا تعيد تشغيل كل المشغّلات (الموصل + الهوية)
function csAuthorize() {
  var ss = SS_(); ScriptApp.getProjectTriggers(); Session.getEffectiveUser().getEmail(); UrlFetchApp.getRequest('https://example.com');
  // (V5) المشغّل المُنشأ من صفحة التسجيل يبقى مربوطاً بنسخة النشر وقت إنشائه فلا تصله التحديثات ⇒ مشغّلات المالك تُعاد من المحرر هنا لتعمل دائماً بأحدث كود
  try {
    var em = String(Session.getEffectiveUser().getEmail() || '').toLowerCase(), ow = ''; try { ow = String(ss.getOwner().getEmail() || '').toLowerCase(); } catch (eO) {}
    if (em && em === ow) {
      ScriptApp.getProjectTriggers().forEach(function (t) { if (/^who(Edit|Guard)$/.test(t.getHandlerFunction())) ScriptApp.deleteTrigger(t); });
      ScriptApp.newTrigger('whoEdit').forSpreadsheet(ss).onEdit().create();
      var _off = PropertiesService.getScriptProperties().getProperty('v738_off_a32') === '1';   // (V4.738) A32: المفتاح ⇒ كل 5 دقائق كما كان
      ScriptApp.newTrigger('whoGuard').timeBased().everyMinutes(_off ? 5 : 15).create();   // (V4.738) A32: كل 15 دقيقة (كان 5)
      PropertiesService.getScriptProperties().setProperty('owner', em); if (_off) PropertiesService.getScriptProperties().deleteProperty('guard_trig'); else PropertiesService.getScriptProperties().setProperty('guard_trig', '15');
      try { whoGuard('now'); } catch (eG) {}
    }
  } catch (eT) { console.log('csAuthorize triggers: ' + eT.message); }
  try { ss.toast('✅ تمت الموافقة على الأذونات — الموصل وسجل الهوية يعملان', 'الإعداد', 8); } catch (e) {}
  console.log('csAuthorize: ok');
}
var WHO = '_cs_who', REG = '_cs_reg', USERS = '_cs_users', PDESC = 'cs-who', WHO_VER = 'V5.8', LAST_COL = 36;   // AJ: «آخر تعديل» بجوار كل حجز
// صيغة اسم المعدِّل بشيت «سجل التعديلات» وعمود «آخر تعديل»: الاسم فقط (الافتراضي) — لإظهار الإيميل معه أضف بورقة Settings سطراً: LOG_WHO_EMAIL | نعم
function whoShow_(who, forceShort) {
  who = String(who || '').trim(); if (!who) return 'غير مسجَّل';
  var full = false; if (!forceShort) { try { full = /^(نعم|yes|1|true)$/i.test(String(getConst('LOG_WHO_EMAIL')).trim()); } catch (e) {} }
  return full ? who : (who.replace(/\s*<[^>]*>\s*$/, '').trim() || who);
}
// 🎨 (V5.2) لون خلفية ثابت لكل مستخدم بعمود «المعدِّل» بشيت السجل (للتمييز البصري) — يُحجز اللون عند أول ظهور للاسم ويبقى له
var WHO_PAL = ['#fde68a', '#bfdbfe', '#bbf7d0', '#fecaca', '#ddd6fe', '#fed7aa', '#a5f3fc', '#fbcfe8', '#d9f99d', '#e9d5ff', '#99f6e4', '#fecdd3', '#c7d2fe', '#fef08a', '#bae6fd', '#e5e7eb'];
var _WCM = null;
function whoColor_(name) {
  name = String(name || '').replace(/\s*<[^>]*>\s*$/, '').replace(/\s*\(البرنامج\)\s*$/, '').trim(); if (!name || name === 'غير مسجَّل') return '#f3f4f6';
  var P = PropertiesService.getScriptProperties();
  if (!_WCM) { try { _WCM = JSON.parse(P.getProperty('ucolors') || '{}') || {}; } catch (e) { _WCM = {}; } }
  if (_WCM[name] === undefined) { _WCM[name] = Object.keys(_WCM).length % WHO_PAL.length; try { P.setProperty('ucolors', JSON.stringify(_WCM)); } catch (e2) {} }
  return WHO_PAL[_WCM[name]];
}
function paintWho_(lg, row, name) { try { lg.getRange(row, 4).setBackground(whoColor_(name)).setFontColor('#111827'); } catch (e) {} }
// عمود AJ: آخر تعديل للحجز (الوقت · الاسم · ملخص التعديل) + ملاحظة على الخلية بآخر 12 تعديلاً (تظهر بالوقوف على الخلية)
function lastEdit_(sh, row, who, msg) {
  try {
    if (sh.getMaxColumns() < LAST_COL) sh.insertColumnsAfter(sh.getMaxColumns(), LAST_COL - sh.getMaxColumns());
    var c = sh.getRange(row, LAST_COL), line = Utilities.formatDate(new Date(), 'GMT+3', 'dd/MM HH:mm') + ' · ' + whoShow_(who, true) + ' · ' + msg;
    var hist = String(c.getNote() || '').split('\n').filter(function (x) { return x && x.indexOf('🕓') !== 0; });
    hist.unshift(line); hist = hist.slice(0, 12);
    c.setValue(line); c.setNote('🕓 آخر التعديلات (الأحدث أولاً):\n' + hist.join('\n'));
  } catch (e) { console.log('lastEdit_: ' + e.message); }
}

function me_() { try { return String(Session.getActiveUser().getEmail() || Session.getEffectiveUser().getEmail() || '').toLowerCase(); } catch (e) { return ''; } }
function esc_(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
function sheet_(ss, name, head) {
  var sh = ss.getSheetByName(name);
  if (!sh) { sh = ss.insertSheet(name); sh.appendRow(head); try { sh.hideSheet(); } catch (e) {} }
  return sh;
}
function usersSheet_(ss) {
  var sh = ss.getSheetByName(USERS);
  if (!sh) {
    sh = ss.insertSheet(USERS);
    sh.getRange(1, 1, 1, 6).setValues([['الإيميل', 'الاسم', 'تاريخ التسجيل', 'مفعّل', 'الأوراق المسموحة (فارغ = الكل، أو أسماء بينها فاصلة)', 'آخر تعديل']]);
    sh.getRange('H1').setValue('الإلزام (نعم/لا)'); sh.getRange('H2').setValue('لا');
    sh.getRange('I1').setValue('الأوراق المحمية (* = كل الأوراق الظاهرة)'); sh.getRange('I2').setValue('*');
    sh.getRange('J1').setValue('حالة آخر تطبيق');
    try { sh.hideSheet(); } catch (e) {}
  }
  return sh;
}
function nameOf_(ss, email) {
  var sh = ss.getSheetByName(USERS);
  if (sh && sh.getLastRow() > 1) { var v = sh.getRange(2, 1, sh.getLastRow() - 1, 2).getValues(); for (var i = 0; i < v.length; i++) if (String(v[i][0]).toLowerCase().trim() === email) return String(v[i][1] || '').trim(); }
  sh = ss.getSheetByName(REG);
  if (sh && sh.getLastRow() > 1) { var r = sh.getRange(2, 1, sh.getLastRow() - 1, 3).getValues(); for (var j = r.length - 1; j >= 0; j--) if (String(r[j][1]).toLowerCase().trim() === email) return String(r[j][2] || '').trim(); }
  return '';
}

/* ================= صفحة التسجيل (تعمل من الموبايل) ================= */
function doGet(e) {
  if (e && e.parameter && (e.parameter.page || e.parameter.tghook || e.parameter.token)) return legacyGet_(e);   // روابط برنامج الحجوزات القديمة
  // جوجل تسمح للمستخدم بإلغاء تحديد بعض الأذونات عند الموافقة؛ هذا السطر يعيد طلب الأذونات الناقصة تلقائياً
  if (typeof ScriptApp.requireAllScopes === 'function') ScriptApp.requireAllScopes(ScriptApp.AuthMode.FULL);
  var email = me_(), ok = true, cur = '', has = false, err = '';
  try { var ss = SS_(); cur = nameOf_(ss, email); } catch (e) { ok = false; err = e.message; }
  var lastMine = '', runInfo = 'لم يعمل بعد';
  try { var PR = PropertiesService.getScriptProperties(), rj = JSON.parse(PR.getProperty('run_' + email) || 'null'), ej = JSON.parse(PR.getProperty('err_' + email) || 'null');
    if (rj) runInfo = Utilities.formatDate(new Date(rj.t), 'Africa/Cairo', 'dd/MM HH:mm:ss') + ' — ' + rj.s + ' صف ' + rj.r + ' (' + ({ me: 'تعديلك', other: 'تعديل غيرك', blank: 'المعدِّل غير مكشوف' }[rj.ed] || rj.ed) + ')';
    if (ej && (!rj || ej.t >= rj.t - 60000)) runInfo += ' · خطأ: ' + ej.m; } catch (eRi) {}
  try { var wS = SS_().getSheetByName(WHO); if (wS && wS.getLastRow() > 1 && email) { var nW = Math.min(60, wS.getLastRow() - 1), vW = wS.getRange(wS.getLastRow() - nW + 1, 1, nW, 5).getValues();
    for (var iW = vW.length - 1; iW >= 0; iW--) if (String(vW[iW][4]).toLowerCase().indexOf('<' + email + '>') >= 0 && +vW[iW][2] > 0) { lastMine = Utilities.formatDate(new Date(vW[iW][0]), 'Africa/Cairo', 'dd/MM HH:mm') + ' — ' + vW[iW][1] + ' صف ' + vW[iW][2]; break; } } } catch (eL) {}
  try { has = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'whoEdit' && t.getTriggerSourceId() === SS_().getId(); }); } catch (e2) {}
  var h = '<!doctype html><html dir="rtl" lang="ar"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><base target="_top">' +
    '<style>body{font-family:system-ui,Tahoma,sans-serif;background:#f4f6f8;margin:0;padding:18px;color:#1f2933}.c{max-width:440px;margin:24px auto;background:#fff;border-radius:14px;padding:22px;box-shadow:0 4px 18px rgba(0,0,0,.08)}' +
    'h2{margin:0 0 10px;font-size:20px}input{width:100%;box-sizing:border-box;padding:12px;font-size:17px;border:1px solid #cbd2d9;border-radius:9px;margin:10px 0}' +
    'button{width:100%;padding:13px;font-size:17px;border:0;border-radius:9px;background:#0b7a53;color:#fff;font-weight:700}button:disabled{opacity:.5}.m{color:#52606d;font-size:14px;line-height:1.7}.e{direction:ltr;font-weight:700}#o{margin-top:14px;font-weight:700}</style></head><body><div class="c">' +
    '<h2>👤 تسجيل مستخدم شيت الحجوزات</h2>';
  if (!email) h += '<p class="m">تعذّر قراءة حسابك. افتح الرابط من متصفح مسجَّل فيه حساب جوجل الذي تعدّل به الشيت.</p>';
  else if (!ok && /auth\/spreadsheets|إذن|permission/i.test(err)) h += '<p class="m">الحساب <span class="e">' + esc_(email) + '</span> لم يوافق على إذن «جداول بيانات Google» عند فتح الرابط أول مرة.</p><p class="m"><b>الحل:</b> افتح <a href="https://myaccount.google.com/permissions" target="_blank">myaccount.google.com/permissions</a> ← اختر «هوية المعدّل» ← «إزالة إمكانية الوصول»، ثم افتح رابط التسجيل من جديد و<b>ضع علامة على كل الأذونات</b> (تحديد الكل) قبل الضغط على «متابعة».</p>';
  else if (!ok) h += '<p class="m">الحساب <span class="e">' + esc_(email) + '</span> ليس له صلاحية على ملف الحجوزات. اطلب من المدير مشاركة الملف مع هذا الإيميل ثم أعد فتح الرابط.</p><p class="m">' + esc_(err) + '</p>';
  else h += '<p class="m">حسابك: <span class="e">' + esc_(email) + '</span><br>' + (has ? '✅ أنت مسجَّل. يمكنك تعديل اسمك فقط.' : 'اكتب اسمك مرة واحدة. بعدها أي تعديل منك في الشيت — وفي شيتات العهد والخزينة والبنوك — (من الموبايل أو الكمبيوتر) يُسجَّل باسمك وإيميلك.') + '</p>' +
    (has ? '<p class="m">📒 شيتات العهد/الخزينة/البنوك: <b>' + esc_(cuInfo_(email)) + '</b></p>' : '') +
    (has ? '<p class="m">آخر تشغيل لمشغّلك: <b>' + esc_(runInfo) + '</b></p>' : '') + (has ? '<p class="m">آخر تعديل مسجَّل باسمك: <b>' + esc_(lastMine || 'لا يوجد بعد — عدّل خانة في حجز ثم حدّث هذه الصفحة') + '</b></p>' : '') + '<input id="n" maxlength="60" placeholder="الاسم" value="' + esc_(cur) + '"><button id="b" onclick="go()">' + (has ? 'تحديث' : 'سجّلني') + '</button><div id="o"></div>' +
    '<script>function go(){var n=document.getElementById("n").value.trim(),b=document.getElementById("b"),o=document.getElementById("o");if(!n){o.textContent="اكتب الاسم";return}b.disabled=true;o.textContent="جارٍ التسجيل…";' +
    'google.script.run.withSuccessHandler(function(r){o.textContent=r;b.disabled=false}).withFailureHandler(function(e){o.textContent="خطأ: "+e.message;b.disabled=false}).whoRegister(n)}</script>';
  try { var ss2 = SS_(), own = String(ss2.getOwner().getEmail() || '').toLowerCase();
    if (ok && email && own === email) { var st = whoStatusRows_(ss2, ss2.getSheetByName(REG));
      h += '<hr style="margin:18px 0;border:0;border-top:1px solid #e4e7eb"><p class="m"><b>حالة تسجيل المستخدمين</b> (تظهر لمالك الملف فقط)</p><table style="width:100%;border-collapse:collapse;font-size:13px">' +
        st.map(function (r) { return '<tr style="border-bottom:1px solid #eef1f4"><td style="padding:5px 2px;direction:ltr;text-align:left">' + esc_(r[0]) + '</td><td>' + esc_(r[1]) + '</td><td style="white-space:nowrap">' + esc_(r[2]) + '</td></tr>'; }).join('') + '</table>'; } } catch (eO) {}
  return HtmlService.createHtmlOutput(h + '</div></body></html>').setTitle('تسجيل مستخدم الشيت');
}

function whoRegister(name) {
  var email = me_(); if (!email) throw new Error('تعذّر قراءة الحساب');
  name = String(name || '').trim().slice(0, 60); if (!name) throw new Error('اكتب الاسم');
  var ss = SS_();
  var trg = ScriptApp.getProjectTriggers(), hasE = false, hasG = false;
  trg.forEach(function (t) {
    if (t.getHandlerFunction() === 'whoEdit') ScriptApp.deleteTrigger(t);   // يُعاد إنشاء المشغّل مع كل تسجيل/تحديث (يجدّد مشغّلاً معطَّلاً أو مربوطاً بملف آخر)
    if (t.getHandlerFunction() === 'whoGuard') hasG = true;
  });
  if (!hasE) ScriptApp.newTrigger('whoEdit').forSpreadsheet(SS_()).onEdit().create();
  var owner = ''; try { owner = String(ss.getOwner().getEmail() || '').toLowerCase(); } catch (e) {}
  var isOwner = owner && owner === email;
  if (isOwner) PropertiesService.getScriptProperties().setProperty('owner', email);
  if (isOwner && !hasG) { var _offG = PropertiesService.getScriptProperties().getProperty('v738_off_a32') === '1'; ScriptApp.newTrigger('whoGuard').timeBased().everyMinutes(_offG ? 5 : 15).create(); if (_offG) PropertiesService.getScriptProperties().deleteProperty('guard_trig'); else PropertiesService.getScriptProperties().setProperty('guard_trig', '15'); }   // (V4.738) A32: كل 15 دقيقة (المفتاح ⇒ 5 كما كان)
  var lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    sheet_(ss, REG, ['الوقت', 'الإيميل', 'الاسم', 'النظام']).appendRow([new Date(), email, name, 'v4']);
    sheet_(ss, WHO, ['الوقت', 'الورقة', 'الصف', 'العمود', 'المستخدم']).appendRow([new Date(), 'تسجيل مستخدم', 0, 0, name + ' <' + email + '>']);
  } finally { lock.releaseLock(); }
  if (isOwner) { try { whoGuard('now'); } catch (e2) {} }
  var cu = ''; try { cu = cuInstall_(email, name); } catch (eCu) { cu = '⚠️ شيتات العهد/الخزينة/البنوك: ' + String(eCu.message).slice(0, 120); }
  return '✅ تم تسجيلك: ' + name + ' <' + email + '>' + (isOwner ? ' — (مالك الملف: تم تشغيل مراقب الصلاحيات)' : '') + (cu ? '\n' + cu : '');
}

/* ================= مشغّل التعديل — يعمل بحساب كل مستخدم مسجَّل =================
   (V3) مشغّل المعدِّل نفسه لا يكتب في الشيت (قد لا يملك صلاحية على أوراق السجل): يضع هويته الموثّقة في ذاكرة المشروع المشتركة فقط.
   مشغّل مالك الملف (يعمل مع كل تعديل بصلاحية المالك) يقرأ الهوية ويكتب _cs_who وسطر «سجل التعديلات» كاملاً (التعديل + الاسم والإيميل). */
var WATCHED = { 4: 'اسم العميل', 5: 'اسم الفندق', 8: 'دخول', 9: 'خروج', 15: 'المورد', 16: 'الحالة', 20: 'طالب الحجز', 21: 'ملاحظات', 11: 'غرف دابل', 12: 'غرف ثلاثي', 13: 'غرف رباعي', 14: 'غرف خماسي',
  22: 'نت دابل', 23: 'نت ثلاثي', 24: 'نت رباعي', 25: 'نت خماسي', 26: 'بيع دابل', 27: 'بيع ثلاثي', 28: 'بيع رباعي', 29: 'بيع خماسي' };
function fmtV_(val, col) {
  if (val === undefined || val === null || val === '') return 'فارغ';
  if (col === 8 || col === 9) { var d = null, n = typeof val === 'number' ? val : parseFloat(val);
    if (val instanceof Date) d = val; else if (!isNaN(n) && n > 0 && n < 100000) d = new Date(Math.round((n - 25569) * 86400 * 1000)); else { var p = new Date(val); if (!isNaN(p.getTime())) d = p; }
    return d ? Utilities.formatDate(d, 'GMT+3', 'dd/MM/yyyy') : 'تنسيق غير مدعوم'; }
  var num = parseFloat(val); if (!isNaN(num) && String(val).trim() !== '' && isFinite(val)) return num % 1 === 0 ? num.toFixed(0) : num.toString();
  return String(val);
}
var _BKN = null;
function bkNames_(ss) {
  if (_BKN) return _BKN;
  _BKN = { 'حجوزات مكة': 1, 'حجوزات المدينة': 1 }; var st = ss.getSheetByName('Settings');
  if (st) st.getDataRange().getValues().forEach(function (r) { if (/^SHEET_NAME_(CITY|MAKKAH|CHART_1)$/.test(String(r[0]).trim()) && String(r[1]).trim()) _BKN[String(r[1]).trim()] = 1; });
  return _BKN;
}
// حجوزات جديدة تنتظر رقمها: {«الورقة|الصف»: {w: من أنشأها, t: الوقت}} بخصائص السكربت
function newPend_(sn, row, who) {
  var lk = LockService.getScriptLock(); if (!lk.tryLock(5000)) return;
  try { var P = PropertiesService.getScriptProperties(), m = {}; try { m = JSON.parse(P.getProperty('newpend') || '{}') || {}; } catch (e) {}
    var k = sn + '|' + row, cur = m[k];
    if (!cur) m[k] = { w: who || '', t: Date.now() }; else if (!cur.w && who) cur.w = who; else return;
    P.setProperty('newpend', JSON.stringify(m));
    // اسم المنشئ يُرسل لقاعدة البرنامج (بمفتاح الموصل نفسه) ليظهر بتنبيه «تسجيل حجز جديد»

  } finally { lk.releaseLock(); }
}
function whoNewFlush_(ss) {
  var P = PropertiesService.getScriptProperties(), raw = P.getProperty('newpend'); if (!raw || raw === '{}') return;
  var lk = LockService.getScriptLock(); if (!lk.tryLock(3000)) return;
  try {
    var m = {}; try { m = JSON.parse(P.getProperty('newpend') || '{}') || {}; } catch (e) {}
    var lg = ss.getSheetByName('سجل التعديلات'), ch = false, fd = function (d) { return d instanceof Date ? Utilities.formatDate(d, 'GMT+3', 'dd/MM/yyyy') : String(d || ''); };
    Object.keys(m).forEach(function (k) {
      var sn = k.slice(0, k.lastIndexOf('|')), row = +k.slice(k.lastIndexOf('|') + 1), sh = ss.getSheetByName(sn);
      if (!sh || Date.now() - m[k].t > 3 * 86400000 || row > sh.getLastRow()) { delete m[k]; ch = true; return; }
      var r = sh.getRange(row, 1, 1, 15).getValues()[0], id = String(r[2] || '').trim(); if (!id) return;   // لم يأخذ رقمه بعد
      if (lg) {
        if (lg.getMaxColumns() < 4) lg.insertColumnAfter(3);
        var rooms = [r[10], r[11], r[12], r[13]].reduce(function (a, v) { return a + (Number(v) || 0); }, 0);
        lg.appendRow([id, Utilities.formatDate(new Date(), 'GMT+3', 'dd/MM/yyyy HH:mm:ss'), 'تم انشاء حجز جديد : ' + r[3] + ' | ' + fd(r[7]) + '-' + fd(r[8]) + ' | الفندق: ' + r[4] + ' | عدد الغرف: ' + rooms + ' | المورد: ' + r[14], whoShow_(m[k].w)]);
        lastEdit_(sh, row, m[k].w, 'تم انشاء الحجز');
        try { lg.getRange(lg.getLastRow(), 1, 1, 3).setBackground('#7f6000').setFontColor('white').setFontWeight('bold'); } catch (eF) {}
        paintWho_(lg, lg.getLastRow(), m[k].w);
      }
      delete m[k]; ch = true;
    });
    if (ch) P.setProperty('newpend', JSON.stringify(m));
  } finally { lk.releaseLock(); }
}
function whoEdit(e) {
  var P = PropertiesService.getScriptProperties(), mine = '';
  try {
    if (!e || !e.range) return;
    mine = String(Session.getEffectiveUser().getEmail() || '').toLowerCase();
    var ed = ''; try { ed = String((e.user && e.user.getEmail()) || '').toLowerCase(); } catch (x) {}
    var sh = e.range.getSheet(), sn = sh.getName(), row = e.range.getRow(), col = e.range.getColumn();
    try { P.setProperty('run_' + mine, JSON.stringify({ t: Date.now(), ed: ed ? (ed === mine ? 'me' : 'other') : 'blank', s: sn, r: row })); } catch (eP) {}
    if (sn.charAt(0) === '_' || sn === 'Settings' || sn === 'سجل التعديلات') return;
    var owner = String(P.getProperty('owner') || '').toLowerCase();
    if (row === 1 || (row === 3 && col === 1)) {            // خانات الفلاتر: ينفّذها مشغّل المالك بصلاحيته (الأوراق محمية ⇒ المشغّل البسيط بحساب المستخدم قد لا يملك تعديل الفلتر وخانة التنبيه)
      if (owner && mine === owner && sn !== 'العملاء والموردين') handleFilteringSystem(e, row, col);
      return;
    }
    var C = CacheService.getScriptCache(), key = 'w|' + sn + '|' + row + '|' + col;
    var ss = e.source || SS_();
    if (mine && ed === mine) { try { C.put(key, (nameOf_(ss, mine) || mine.split('@')[0]) + ' <' + mine + '>', 180); } catch (eC) {} }
    if (mine && mine !== owner) cuAuto_(ss, mine);   // (V5.8) أي تعديل من أي حد في شيت الحجوزات بيشغّل مشغّل كل مسجَّل بحسابه ⇒ الكل بيتوصّل بشيتات العهد من أول تعديل (كان: لازم المستخدم نفسه يعدّل هنا الأول)
    if (!owner || mine !== owner) return;                  // غير المالك: انتهى دوره (وضع هويته بالذاكرة)
    // ===== المالك: يكتب السجلات =====
    var who = ed === mine ? C.get(key) : '';
    for (var t = 0; !who && t < 4; t++) { Utilities.sleep(1500); who = C.get(key) || ''; }   // (V4.738) انتظار هوية المعدِّل ≤ 6 ث كما كان (التقصير لـ 3 ث كان يفوّت هوية المحرّرين البطيئين)
    try { C.remove(key); } catch (eR) {}
    var w = ss.getSheetByName(WHO) || sheet_(ss, WHO, ['الوقت', 'الورقة', 'الصف', 'العمود', 'المستخدم']);
    w.appendRow([new Date(), sn, row, col, who || 'غير مسجَّل']);
    // هوية المعدِّل تُرسل لقاعدة البرنامج (بمفتاح الموصل نفسه) لكل تعديل بأوراق الحجوزات ⇒ تنبيه تليجرام وسجل التعديلات يذكران الاسم والإيميل
    if (row >= 5 && bkNames_(ss)[sn.trim()]) try { var S0 = (typeof CS !== 'undefined' && CS.sheets || []).filter(function (x) { return String(x.tab || '').trim() === sn.trim(); })[0]; if (S0) csCall_('cs_who_put', { p_code: S0.code, p_key: S0.key, p: { row: row, who: who || 'غير مسجَّل' } }); } catch (eDb0) { console.log('cs_who_put: ' + eDb0.message); try { P.setProperty('err_db', JSON.stringify({ t: Date.now(), m: String(eDb0.message).slice(0, 200) })); } catch (eP2) {} }
    // 🆕 صف حجز لم يأخذ رقمه بعد: لا يُسجَّل خانة بخانة — يُحفظ من أنشأه، وعند ظهور رقم الحجز يُكتب سطر واحد كامل «تم انشاء حجز جديد» باسمه (whoNewFlush_)
    if (row >= 5 && bkNames_(ss)[sn.trim()] && !String(sh.getRange(row, 3).getValue() || '').trim()) { newPend_(sn, row, who); try { whoNewFlush_(ss); } catch (eN1) {} return; }
    try { whoNewFlush_(ss); } catch (eN2) {}
    if (e.range.getNumRows() !== 1 || e.range.getNumColumns() !== 1) {
      // (V5.3) لصق/تعديل جماعي: جوجل لا تعطي القيم القديمة لنطاق ⇒ سطر واحد لكل حجز بالأعمدة التي شملها اللصق وقيمها الجديدة (كان لا يُسجَّل إطلاقاً)
      try {
        var lgM = ss.getSheetByName('سجل التعديلات');
        if (lgM && bkNames_(ss)[sn.trim()]) {
          var r0 = Math.max(5, row), nR = Math.min(e.range.getLastRow(), r0 + 79) - r0 + 1, c0 = col, nC = e.range.getNumColumns();
          if (nR > 0) {
            var vals = sh.getRange(r0, c0, nR, nC).getValues(), ids = sh.getRange(r0, 3, nR, 1).getValues(), tsM = Utilities.formatDate(new Date(), 'GMT+3', 'dd/MM/yyyy HH:mm:ss');
            if (lgM.getMaxColumns() < 4) lgM.insertColumnAfter(3);
            for (var iM = 0; iM < nR; iM++) {
              var idM = String(ids[iM][0] || '').trim(); if (!idM) continue;
              var parts = []; for (var jM = 0; jM < nC; jM++) { var lbM = WATCHED[c0 + jM]; if (lbM) parts.push(lbM + ' = ( ' + fmtV_(vals[iM][jM], c0 + jM) + ' )'); }
              if (!parts.length) continue;
              var msgM = 'لصق/تعديل جماعي: ' + parts.join(' · ');
              lgM.appendRow([idM, tsM, msgM, whoShow_(who)]); paintWho_(lgM, lgM.getLastRow(), who); lastEdit_(sh, r0 + iM, who, msgM);
            }
          }
        }
      } catch (eM) { console.log('whoEdit multi: ' + eM.message); }
      return;
    }
    var lg = ss.getSheetByName('سجل التعديلات'); if (!lg) return;
    var id = '', label = '', fcol = col;
    if (sn.trim() === 'العملاء والموردين') {               // (V4.1) تعديلات ورقة العملاء والموردين: اسم العمود من صف العناوين
      if (row < 2) return;
      label = String(sh.getRange(1, col).getValue() || '').trim() || ('عمود ' + e.range.getA1Notation().replace(/\d+/g, ''));
      id = 'العملاء والموردين — صف ' + row; fcol = 0;
    } else {
      if (row < 5 || !WATCHED[col]) return;
      if (!bkNames_(ss)[sn.trim()]) return;
      label = WATCHED[col];
      // حجز جديد لم يأخذ رقمه بعد (البرنامج يكتب الرقم بعد اكتمال الصف) ⇒ يُسجَّل برقم الصف حتى لا تضيع بيانات من أنشأه
      id = String(sh.getRange(row, 3).getValue() || '').trim(); if (!id) return;
    }
    var oldV = fmtV_(e.oldValue, fcol), newV = fmtV_(e.value !== undefined ? e.value : e.range.getValue(), fcol); if (oldV === newV) return;
    try { if (lg.getMaxColumns() < 4) lg.insertColumnAfter(3); var hd = lg.getRange(1, 4); if (!String(hd.getValue() || '').trim() && String(lg.getRange(1, 1).getValue() || '').trim()) hd.setValue('المعدِّل').setFontWeight('bold'); } catch (eH) {}
    var msg = oldV === 'فارغ' ? 'تم إضافة ' + label + ' بـ ( ' + newV + ' )' : 'تم تعديل ' + label + ' من ( ' + oldV + ' ) إلى ( ' + newV + ' )';
    // سكربت الشيت قد يكون كتب السطر نفسه للتو (قبل أن يرى نبض المالك) ⇒ يُكمَّل اسمه بدل تكراره
    var last = lg.getLastRow(), n = Math.min(8, last - 1), done = false;
    if (n > 0) { var v = lg.getRange(last - n + 1, 1, n, 4).getValues(); for (var i = v.length - 1; i >= 0; i--) if (String(v[i][0]).trim() === id && String(v[i][2]) === msg && !String(v[i][3] || '').trim()) { lg.getRange(last - n + 1 + i, 4).setValue(whoShow_(who)); paintWho_(lg, last - n + 1 + i, who); done = true; break; } }
    if (!done) { lg.appendRow([id, Utilities.formatDate(new Date(), 'GMT+3', 'dd/MM/yyyy HH:mm:ss'), msg, whoShow_(who)]); paintWho_(lg, lg.getLastRow(), who); }
    if (fcol) lastEdit_(sh, row, who, msg);
  } catch (err) { console.log('whoEdit: ' + (err && err.message)); try { P.setProperty('err_' + mine, JSON.stringify({ t: Date.now(), m: String(err && err.message).slice(0, 200) })); } catch (e2) {} }
}

// (V5.1) تعديلات البرنامج على الحجوزات: تُسحب من قاعدة البرنامج (بمفتاح الموصل) كل 5 دقائق وتُكتب بشيت «سجل التعديلات» وعمود «آخر تعديل» مثل التعديل اليدوي
function whoProg_(ss) {
  if (typeof CS === 'undefined' || typeof csCall_ !== 'function') return;
  var names = bkNames_(ss), S0 = (CS.sheets || []).filter(function (x) { return /^HBSRC:(mk|md)$/.test(String(x.code)); })[0]; if (!S0) return;
  var P = PropertiesService.getScriptProperties(), cur = Number(P.getProperty('prog_cur') || 0);
  // (V4.738) A32: الموصل cs-7 يحفظ آخر رقم بسجل التعديلات (ph من رد cs_push_many) ⇒ لا نداء لو لا جديد (مع نداء احتياطي كل ساعة)
  var ph = P.getProperty('cs_ph');
  if (P.getProperty('v738_off_a32') !== '1' && cur > 0 && ph !== null && ph !== '' && Number(ph) === cur && Date.now() - (+P.getProperty('prog_at') || 0) < 3600000) return;
  P.setProperty('prog_at', String(Date.now()));
  var res = csCall_('cs_prog_edits', { p_code: S0.code, p_key: S0.key, p_since: cur }); if (!res || !res.head) return;
  var rows = (res.rows || []).filter(function (r) { return /تعديل|جديد|لغاء/.test(String(r.type || '') + ' ' + String(r.desc || '')) && !/طباعة|إصدار مستند/.test(String(r.desc || '')); });
  if (cur > 0 && rows.length) {
    var lg = ss.getSheetByName('سجل التعديلات'), tabs = {}, idx = {};
    (CS.sheets || []).forEach(function (x) { if (x.code === 'HBSRC:mk') tabs['مكة'] = x.tab; if (x.code === 'HBSRC:md') tabs['المدينة'] = x.tab; });
    var find = function (city, inr) {
      var list = tabs[city] ? [tabs[city]] : [tabs['مكة'], tabs['المدينة']];
      for (var i = 0; i < list.length; i++) { var tn = list[i]; if (!tn) continue; var sh = ss.getSheetByName(tn); if (!sh) continue;
        if (!idx[tn]) { idx[tn] = {}; var n = sh.getLastRow(); if (n >= 5) sh.getRange(5, 3, n - 4, 1).getValues().forEach(function (v, k) { var id = String(v[0] || '').trim(); if (id) idx[tn][id] = k + 5; }); }
        if (idx[tn][inr]) return [sh, idx[tn][inr]]; }
      return null; };
    rows.forEach(function (r) {
      var inr = String(r.inr || '').trim(); if (!inr) return;
      var msg = String(r.desc || '') + ((r.old || r.new) ? ' من ( ' + (r.old || 'فارغ') + ' ) إلى ( ' + (r.new || 'فارغ') + ' )' : '') + ' — من البرنامج', by = String(r.by || 'البرنامج');
      if (lg) { if (lg.getMaxColumns() < 4) lg.insertColumnAfter(3); lg.appendRow([inr, Utilities.formatDate(r.ts ? new Date(Number(r.ts)) : new Date(), 'GMT+3', 'dd/MM/yyyy HH:mm:ss'), msg, by]); paintWho_(lg, lg.getLastRow(), by); }
      var f = find(String(r.city || ''), inr); if (f) lastEdit_(f[0], f[1], by, msg);
    });
  }
  if (Number(res.head) !== cur) P.setProperty('prog_cur', String(res.head));
}

/* ================= مراقب الصلاحيات — يعمل بحساب مالك الملف كل 5 دقائق ================= */
function whoGuard(now) {
  // (V4.738) A32: كل 15 دقيقة بساعات العمل (10–24 القاهرة؛ خاصية السكربت who_hours مثل 10-24) ومرة بالساعة خارجها. المشغّل القديم كل 5 دقائق
  //   يُستبدل تلقائياً مرة واحدة بمشغّل كل 15 دقيقة. إيقاف: خاصية السكربت v738_off_a32 = 1.
  var PG = PropertiesService.getScriptProperties();
  if (now !== 'now' && PG.getProperty('v738_off_a32') === '1' && PG.getProperty('guard_trig') === '15') {   // (V4.738) A32: المفتاح شُغّل بعد الاستبدال ⇒ يُعاد مشغّل كل 5 دقائق مرة واحدة
    try {
      var ot = ScriptApp.newTrigger('whoGuard').timeBased().everyMinutes(5).create(), oid = ot.getUniqueId();
      ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'whoGuard' && t.getUniqueId() !== oid) ScriptApp.deleteTrigger(t); });
      PG.deleteProperty('guard_trig');
    } catch (eTo) { console.log('whoGuard trigger: ' + eTo.message); }
  }
  if (now !== 'now' && PG.getProperty('v738_off_a32') !== '1') {
    try {
      if (PG.getProperty('guard_trig') !== '15') {
        var nt = ScriptApp.newTrigger('whoGuard').timeBased().everyMinutes(15).create(), nid = nt.getUniqueId();
        ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'whoGuard' && t.getUniqueId() !== nid) ScriptApp.deleteTrigger(t); });
        PG.setProperty('guard_trig', '15');
      }
    } catch (eTg) { console.log('whoGuard trigger: ' + eTg.message); }
    var wh = String(PG.getProperty('who_hours') || '10-24').split('-'), ha = +wh[0], hb = +wh[1], dt = new Date(), hh = +Utilities.formatDate(dt, 'Africa/Cairo', 'H'), mm = +Utilities.formatDate(dt, 'Africa/Cairo', 'm');
    if (!(isFinite(ha) && isFinite(hb))) { ha = 10; hb = 24; }
    var inWork = ha < hb ? (hh >= ha && hh < hb) : (hh >= ha || hh < hb);
    if (!inWork && mm >= 15) return;
    if (Date.now() - (+PG.getProperty('guard_at') || 0) < 780000) return;
    PG.setProperty('guard_at', String(Date.now()));
  }
  var ss = SS_(), us = usersSheet_(ss), reg = ss.getSheetByName(REG);
  try { var o0 = String(ss.getOwner().getEmail() || '').toLowerCase(), hasOE = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'whoEdit' && t.getTriggerSourceId() === SS_().getId(); });
    if (o0 && String(Session.getEffectiveUser().getEmail() || '').toLowerCase() === o0) { PropertiesService.getScriptProperties().setProperty('owner', o0); us.getRange('K1').setValue('نبض مشغّل المالك'); us.getRange('K2').setValue(hasOE ? new Date() : ''); us.getRange('K3').setValue('نسخة الكود العاملة'); us.getRange('K4').setValue(WHO_VER); } } catch (eHb) {}
  try { whoNewFlush_(ss); } catch (eNf) {}
  try { whoProg_(ss); } catch (ePg) { console.log('whoProg_: ' + ePg.message); }
  var lastU = us.getLastRow(), rows = lastU > 1 ? us.getRange(2, 1, lastU - 1, 6).getValues() : [], known = {};
  rows.forEach(function (r) { known[String(r[0]).toLowerCase().trim()] = 1; });
  if (reg && reg.getLastRow() > 1) {                      // ضمّ المسجَّلين الجدد (لا يُعدَّل اسم مستخدم موجود)
    var rv = reg.getRange(2, 1, reg.getLastRow() - 1, 3).getValues(), add = [];
    rv.forEach(function (r) { var em = String(r[1]).toLowerCase().trim(); if (em && !known[em]) { known[em] = 1; add.push([em, String(r[2] || ''), r[0], true, '', new Date()]); } });
    if (add.length) { us.getRange(us.getLastRow() + 1, 1, add.length, 6).setValues(add); rows = rows.concat(add); }
  }
  var w = ss.getSheetByName(WHO); if (w && w.getLastRow() > 6000) w.deleteRows(2, 3000);
  try { whoStatus_(ss, us, reg); } catch (eSt) {}
  try { whoRegSync_(rows, reg); } catch (eRs) { console.log('whoRegSync_: ' + eRs.message); }   // (V4.964 · 864) أسماء المسجَّلين لشيتات العهد
  if (now !== 'now') try { var meG = String(Session.getEffectiveUser().getEmail() || '').toLowerCase(); if (meG && meG === String(PG.getProperty('owner') || '').toLowerCase()) cuAuto_(ss, meG); } catch (eCa) {}   // (V5.7) المالك
  var enforce = /^(نعم|yes|1|true)$/i.test(String(us.getRange('H2').getValue()).trim());
  var listed = String(us.getRange('I2').getValue() || '*').trim();
  var sig = JSON.stringify([SS_().getId(), enforce, listed, rows.map(function (r) { return [r[0], r[3], r[4]]; })]);
  var P = PropertiesService.getScriptProperties();
  if (P.getProperty('guard_sig') === sig) return;
  var owner = String(ss.getOwner().getEmail() || '').toLowerCase(), note = [];
  var want = listed === '*' ? null : listed.split(/[,،]/).map(function (s) { return s.trim(); }).filter(String);
  ss.getSheets().forEach(function (sh) {
    var sn = sh.getName(), ps = sh.getProtections(SpreadsheetApp.ProtectionType.SHEET);
    var ours = ps.filter(function (p) { return p.getDescription() === PDESC; })[0];
    var target = enforce && sn.charAt(0) !== '_' && sn !== 'Settings' && (want ? want.indexOf(sn) >= 0 : !sh.isSheetHidden());
    if (!target) { if (ours) ours.remove(); return; }
    if (!ours && ps.length) { note.push('«' + sn + '» محمية يدوياً — تُركت'); return; }
    var p = ours || sh.protect().setDescription(PDESC);
    try { if (p.canDomainEdit()) p.setDomainEdit(false); } catch (eD) {}
    var allow = {}; allow[owner] = 1;
    rows.forEach(function (r) {
      var em = String(r[0]).toLowerCase().trim(), on = r[3] === true || /^(true|نعم|1)$/i.test(String(r[3]).trim());
      var lim = String(r[4] || '').trim(), okS = !lim || lim.split(/[,،]/).map(function (s) { return s.trim(); }).indexOf(sn) >= 0;
      if (em && on && okS) allow[em] = 1;
    });
    var cur = {}; p.getEditors().forEach(function (u) { cur[String(u.getEmail()).toLowerCase()] = 1; });
    Object.keys(allow).forEach(function (em) { if (!cur[em]) try { p.addEditor(em); } catch (eA) { note.push(em + ': ' + eA.message); } });
    Object.keys(cur).forEach(function (em) { if (!allow[em] && em !== owner) try { p.removeEditor(em); } catch (eR) {} });
  });
  // أوراق الإدارة للمالك فقط
  [USERS].forEach(function (n) { var s = ss.getSheetByName(n); if (!s) return; var q = s.getProtections(SpreadsheetApp.ProtectionType.SHEET)[0] || s.protect().setDescription(PDESC + '-admin');
    q.getEditors().forEach(function (u) { if (String(u.getEmail()).toLowerCase() !== owner) try { q.removeEditor(u); } catch (eX) {} }); try { if (q.canDomainEdit()) q.setDomainEdit(false); } catch (eY) {} });
  us.getRange('J2').setValue(Utilities.formatDate(new Date(), 'Africa/Cairo', 'dd/MM HH:mm') + ' · الإلزام ' + (enforce ? 'مفعّل' : 'متوقف') + (note.length ? ' · ' + note.join(' | ') : ''));
  P.setProperty('guard_sig', sig);
}

/* ================= (V4.964 · 864) سجل الهوية المشترك: إيميل ⇒ اسم لقاعدة البرنامج (cs_ureg) =================
   شيتات العهد والخزينة (موصل cs-16) بتربط المستخدم المسجَّل هنا باسمه تلقائياً من غير تسجيل تاني. بيتبعت بس لما القائمة تتغير (بصمة ureg_sig)
   بمفتاح موصل الحجوزات نفسه · ملف القاعدة مش متطبّق (404) ⇒ محاولة تانية بعد يوم · الإيقاف: خاصية السكربت ureg_off = 1 */
function whoRegSync_(rows, reg) {
  if (typeof CS === 'undefined' || typeof csCall_ !== 'function') return;
  var P = PropertiesService.getScriptProperties(); if (P.getProperty('ureg_off') === '1' || Date.now() < (+P.getProperty('ureg_wait') || 0)) return;
  var S0 = (CS.sheets || []).filter(function (x) { return /^HBSRC:(mk|md)$/.test(String(x.code)); })[0]; if (!S0) return;
  var m = {};
  if (reg && reg.getLastRow() > 1) reg.getRange(2, 1, reg.getLastRow() - 1, 3).getValues().forEach(function (r) { var em = String(r[1]).toLowerCase().trim(), n = String(r[2] || '').trim(); if (em && n) m[em] = n; });
  (rows || []).forEach(function (r) { var em = String(r[0]).toLowerCase().trim(), n = String(r[1] || '').trim(); if (em && n) m[em] = n; });   // _cs_users (اسم المدير) بيغلب
  var l = Object.keys(m).sort().map(function (em) { return { e: em, n: m[em].slice(0, 60) }; }), sig = JSON.stringify(l);
  if (!l.length || P.getProperty('ureg_sig') === sig) return;
  try { csCall_('cs_ureg_sync', { p_code: S0.code, p_key: S0.key, p: { l: l, full: 1 } }); P.setProperty('ureg_sig', sig); }
  catch (e) { if (/ 404/.test(String(e.message))) P.setProperty('ureg_wait', String(Date.now() + 86400000)); throw e; }
}

/* ================= من سجّل ومن لم يسجّل — جدول بورقة _cs_users (الأعمدة M:P) يحدَّث كل 5 دقائق ================= */
function whoStatusRows_(ss, reg) {
  var done = {}, P = PropertiesService.getScriptProperties();
  if (reg && reg.getLastRow() > 1) reg.getRange(2, 1, reg.getLastRow() - 1, 4).getValues().forEach(function (r) { if (String(r[3]) === 'v4') done[String(r[1]).toLowerCase().trim()] = { name: String(r[2] || ''), at: r[0] }; });
  var people = {}, owner = ''; try { owner = String(ss.getOwner().getEmail() || '').toLowerCase(); } catch (e) {}
  if (owner) people[owner] = 1; try { ss.getEditors().forEach(function (u) { var em = String(u.getEmail() || '').toLowerCase(); if (em) people[em] = 1; }); } catch (e2) {}
  Object.keys(done).forEach(function (em) { people[em] = 1; });
  return Object.keys(people).map(function (em) {
    var d = done[em], run = null; try { run = JSON.parse(P.getProperty('run_' + em) || 'null'); } catch (e3) {}
    return [em, d ? d.name : '', d ? '✅ مسجَّل' : '❌ لم يسجّل', run ? Utilities.formatDate(new Date(run.t), 'Africa/Cairo', 'dd/MM HH:mm') : ''];
  }).sort(function (a, b) { return a[2] === b[2] ? (a[0] < b[0] ? -1 : 1) : (a[2] > b[2] ? -1 : 1); });
}
function whoStatus_(ss, us, reg) {
  var rows = whoStatusRows_(ss, reg);
  us.getRange('M1:P1').setValues([['كل من له صلاحية تعديل', 'الاسم', 'حالة تسجيل الهوية', 'آخر تشغيل لمشغّله']]).setFontWeight('bold');
  var lr = Math.max(us.getLastRow(), 2); us.getRange(2, 13, lr - 1, 4).clearContent();
  if (rows.length) us.getRange(2, 13, rows.length, 4).setValues(rows);
}

/* ================= (V4.964 · 864) شيتات العهد/الخزينة/البنوك — نفس تسجيل الحجوزات، من غير تسجيل تاني =================
   «عايزه يسجل اسم اللي عدل الصف وعدل ايه … زي شيتات الحجوزات»: صفحة التسجيل (whoRegister — بتشتغل بحساب المستخدم) بتعمل له كمان مشغّل
   cuEdit على كل ملف عهدة/خزينة/بنك يقدر يفتحه (القائمة من القاعدة cs_who_sheets بمفتاح موصل الحجوزات) ⇒ المشغّل بيشتغل بحسابه ⇒ e.user = إيميله
   (زي whoEdit بالظبط: لو التعديل مش بتاعه يرجع فوراً من غير أي نداء) ⇒ cs_who_edit {الملف، الورقة، الصفوف، الأعمدة} ⇒ اسمه على سطور سجل التعديلات
   وتنبيه التليجرام الموجود + عمود «👤 المسجِّل» لو متحدد. تعديلات البرنامج/الموصل (أرقام القيود JE-) بتتكتب بسكربت ⇒ ما بتشغّلش onEdit أصلاً.
   الحد: 20 مشغّل لكل مستخدم في المشروع ⇒ بنسيب مكان لـ whoEdit (وwhoGuard للمالك): onEdit لكل الملفات الأول، وonChange (الحذف) باللي يفضل.
   المستخدمين المسجّلين: (V5.7) بيتوصّلوا لوحدهم مع أول تعديل ليهم في شيت الحجوزات (cuAuto_) — «تحديث» من رابط التسجيل بقى احتياطي بس.
   الإيقاف: خاصية السكربت cu_off = 1 (والقاعدة: p2 cs_row_user = false ⇒ cs_who_sheets بترجع فاضي). */
var CU_MAX_TRG = 19;
function cuS0_() {
  if (typeof CS === 'undefined' || typeof csCall_ !== 'function') return null;
  return (CS.sheets || []).filter(function (x) { return /^HBSRC:(mk|md)$/.test(String(x.code)); })[0] || null;
}
function cuInfo_(email) {
  try { var j = JSON.parse(PropertiesService.getScriptProperties().getProperty('cu_' + email) || 'null'); if (!j) return 'مش متفعّل — اضغط «تحديث» مرة';
    return 'متفعّل على ' + j.on + ' ملف' + (j.skip ? ' · ' + j.skip + ' ملف مالكش صلاحية تعدّل فيه' : '') + (j.full ? ' · ⚠️ ' + j.full + ' ملف فوق حد جوجل (20 مشغّل)' : '') +
      ' (' + Utilities.formatDate(new Date(j.t), 'Africa/Cairo', 'dd/MM HH:mm') + ')'; } catch (e) { return '—'; }
}
// بيشتغل بحساب المستخدم (من whoRegister)
function cuInstall_(email, name) {
  var P = PropertiesService.getScriptProperties();
  if (P.getProperty('cu_off') === '1') return '';
  var S0 = cuS0_(); if (!S0) return '';
  var res = csCall_('cs_who_sheets', { p_code: S0.code, p_key: S0.key, p: {} }) || {}, ids = res.l || [];
  ScriptApp.getProjectTriggers().forEach(function (t) { if (/^cu(Edit|Change)$/.test(t.getHandlerFunction())) ScriptApp.deleteTrigger(t); });
  if (res.off || !ids.length) { P.deleteProperty('cu_' + email); return res.off ? '' : '📒 مفيش شيتات عهدة/خزينة/بنوك مربوطة لسه'; }
  var room = CU_MAX_TRG - ScriptApp.getProjectTriggers().length, ok = [], skip = 0, full = 0;
  ids.forEach(function (id) {
    if (room <= 0) { full++; return; }
    try { var f = SpreadsheetApp.openById(id); ScriptApp.newTrigger('cuEdit').forSpreadsheet(f).onEdit().create(); ok.push(f); room--; }
    catch (e) { skip++; }   // مالوش صلاحية على الملف ⇒ مش هيعدّل فيه أصلاً
  });
  var ch = 0;
  ok.forEach(function (f) { if (room <= 0) return; try { ScriptApp.newTrigger('cuChange').forSpreadsheet(f).onChange().create(); room--; ch++; } catch (e) {} });   // حذف الصفوف — باللي يفضل من الحد
  P.setProperty('cu_' + email, JSON.stringify({ t: Date.now(), on: ok.length, ch: ch, skip: skip, full: full }));
  return '📒 شيتات العهد/الخزينة/البنوك: تعديلاتك هتتسجل باسمك في ' + ok.length + ' ملف' + (full ? ' (⚠️ ' + full + ' ملف فوق حد جوجل)' : '');
}
// (V5.7 · طلب المالك 27/12 «مش عايز المستخدم يضغط حاجة جديدة») أول تعديل للمستخدم المسجَّل في شيت الحجوزات ⇒ مشغّله (بيشتغل بحسابه وبأذوناته الموافق عليها) بيعمل مشغّلات
//   شيتات العهد/الخزينة/البنوك بنفسه. تجديد كل 7 أيام (ملف جديد اتضاف) · فشل ⇒ محاولة بعد يوم · المالك من whoGuard. الإيقاف: خاصية cu_auto_off = 1 (أو cu_off = 1)
function cuAuto_(ss, email) {
  var P = PropertiesService.getScriptProperties(), k = 'cu_' + email, now = Date.now();
  try {
    if (!email || P.getProperty('cu_off') === '1' || P.getProperty('cu_auto_off') === '1') return false;
    if (now < (+P.getProperty('cw_' + email) || 0)) return false;
    var nm = nameOf_(ss, email); if (!nm) return false;                    // مش مسجَّل ⇒ زي الأول
    var j = null; try { j = JSON.parse(P.getProperty(k) || 'null'); } catch (e0) {}
    if (j && j.on > 0 && now - j.t < 7 * 86400000) { P.setProperty('cw_' + email, String(j.t + 7 * 86400000)); return false; }
    P.setProperty('cw_' + email, String(now + 86400000));                  // قبل الشغل: تعديلين ورا بعض ما يعملوش مشغّلات مرتين
    cuInstall_(email, nm);
    try { j = JSON.parse(P.getProperty(k) || 'null'); } catch (e1) { j = null; }
    if (j && j.on > 0) P.setProperty('cw_' + email, String(now + 7 * 86400000));
    return true;
  } catch (err) { try { P.setProperty('cu_err', JSON.stringify({ t: now, m: 'auto: ' + String(err.message).slice(0, 190) })); } catch (eP) {} return false; }
}
function cuSend_(e, p) {
  var S0 = cuS0_(); if (!S0) return null;
  var me = me_(); p.e = me; p.sid = e.source.getId();
  return csCall_('cs_who_edit', { p_code: S0.code, p_key: S0.key, p: p });
}
function cuMine_(e) {
  var me = me_(), ed = ''; try { ed = String((e.user && e.user.getEmail()) || '').toLowerCase(); } catch (x) {}
  return !!me && ed === me;   // زي whoEdit: التعديل بتاع حد تاني (أو مش مكشوف) ⇒ مشغّله هو اللي يبلّغ
}
// مشغّل onEdit بحساب المستخدم على ملف عهدة/خزينة/بنك
function cuEdit(e) {
  try {
    if (!e || !e.range || !e.source || PropertiesService.getScriptProperties().getProperty('cu_off') === '1' || !cuMine_(e)) return;
    var rg = e.range, sh = rg.getSheet(), r0 = rg.getRow(), r1 = rg.getLastRow(), c0 = rg.getColumn(), c1 = rg.getLastColumn();
    var res = cuSend_(e, { tab: sh.getName(), first: sh.getIndex() === 1 ? 1 : 0, r0: r0, r1: r1, c0: c0, c1: c1 });
    if (res && res.n && res.w && res.w.length) cuWrite_(sh, r0, r1, res.w[0].uc, res.w[0].us, String(res.n));
  } catch (err) { try { PropertiesService.getScriptProperties().setProperty('cu_err', JSON.stringify({ t: Date.now(), m: String(err.message).slice(0, 200) })); } catch (eP) {} }
}
// عمود «👤 المسجِّل» (لو متحدد): الاسم الدقيق للصفوف اللي فيها بيانات — كتابة سكربت ⇒ ما بتشغّلش onEdit تاني
function cuWrite_(sh, r0, r1, uc, us, nm) {
  if (!(uc > 0)) return; r0 = Math.max(r0, us || 2); if (r1 < r0) return; r1 = Math.min(r1, r0 + 499);
  var w = Math.max(sh.getLastColumn(), uc), vals = sh.getRange(r0, 1, r1 - r0 + 1, w).getValues(), out = [], ch = 0;
  vals.forEach(function (row) {
    var cur = String(row[uc - 1] === null ? '' : row[uc - 1]), empty = row.every(function (v, j) { return j === uc - 1 || v === '' || v === null; }), want = empty ? '' : nm;
    out.push([want]); if (cur !== want) ch++;
  });
  if (ch) sh.getRange(r0, uc, out.length, 1).setValues(out);
}
// مشغّل onChange: حذف صفوف
function cuChange(e) {
  try {
    if (!e || e.changeType !== 'REMOVE_ROW' || !e.source || PropertiesService.getScriptProperties().getProperty('cu_off') === '1' || !cuMine_(e)) return;
    cuSend_(e, { del: 1 });
  } catch (err) { try { PropertiesService.getScriptProperties().setProperty('cu_err', JSON.stringify({ t: Date.now(), m: String(err.message).slice(0, 200) })); } catch (eP) {} }
}

