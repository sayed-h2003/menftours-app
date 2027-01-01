/* ============================================================================
   📦 (V4.527) نقل الملفات القديمة من Google Drive إلى مخزن Supabase — أداة لمرة واحدة، تُشغَّل من محرر Apps Script.
   (القراءة من Drive لا تتم إلا من Apps Script — لذلك هذه آخر مهمة له مع الملفات.)
   • filesToSupabasePreview(): عدّ بلا نقل.   • filesToSupabaseRun(): ينقل ويستأنف (حد 4.5 دقيقة للتشغيل — أعد تشغيله حتى يكتب «اكتمل»).
   ما يُنقل: شعارات الشركات (Agents_Settings) وشعارات شركات الإصدار ⇒ مخزن logos العام · تذاكر الإشعارات والرحلات ومرفقات الإشعارات
   واتفاقيات الإعاشة ⇒ مخزن bk-att (معرّف sb:) · محادثات المحاسب الذكي ⇒ جدول ai_chats. ملفات Drive الأصلية لا تُحذف.
   يتطلب SQL: 111 و131 و134 و135.
   ============================================================================ */
function _fmBase_() { return String(_supaP_('SUPA_URL') || '').replace(/\/+$/, ''); }
function _fmExt_(blob, name) {
  var ct = String(blob.getContentType() || '').toLowerCase(), m = /\.([A-Za-z0-9]{1,5})$/.exec(String(name || blob.getName() || ''));
  if (m) return m[1].toLowerCase();
  return /pdf/.test(ct) ? 'pdf' : /png/.test(ct) ? 'png' : /webp/.test(ct) ? 'webp' : /svg/.test(ct) ? 'svg' : /gif/.test(ct) ? 'gif' : 'jpg';
}
function _fmPut_(bucket, path, blob) {
  var key = _supaP_('SUPA_SERVICE_KEY');
  var r = UrlFetchApp.fetch(_fmBase_() + '/storage/v1/object/' + bucket + '/' + path, { method: 'post', contentType: blob.getContentType() || 'application/octet-stream', payload: blob.getBytes(),
    muteHttpExceptions: true, headers: { Authorization: 'Bearer ' + key, apikey: key, 'x-upsert': 'true' } });
  if (r.getResponseCode() >= 300) throw new Error('storage ' + r.getResponseCode() + ' ' + String(r.getContentText()).slice(0, 120));
}
function _fmDriveId_(v) { v = String(v || '').trim(); if (!v || /^sb:/.test(v) || /\/storage\/v1\/object\//.test(v)) return ''; var m = v.match(/[-\w]{25,}/); return m ? m[0] : ''; }
// ملف Drive ⇒ bk-att؛ يعيد 'sb:<path>' (المعرّف نفسه يُعاد استعماله لو تكرر الملف بأكثر من خانة)
function _fmToBkAtt_(driveId, memo) {
  if (memo[driveId]) return memo[driveId];
  var f = DriveApp.getFileById(driveId), blob = f.getBlob(), path = 't/mig-' + driveId.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 60) + '.' + _fmExt_(blob, f.getName());
  _fmPut_('bk-att', path, blob);
  var rr = _supaReq_('post', 'rpc/bk_att_bot', { p_op: 'add', p_path: path, p_name: f.getName(), p_mime: blob.getContentType() || '' });
  if (rr.code >= 300) throw new Error('bk_att_bot ' + rr.code);
  return (memo[driveId] = 'sb:' + path);
}
function _fmToLogo_(driveId, memo) {
  if (memo['L' + driveId]) return memo['L' + driveId];
  var f = DriveApp.getFileById(driveId), blob = f.getBlob(), path = 'mig-' + driveId.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 60) + '.' + _fmExt_(blob, f.getName());
  _fmPut_('logos', path, blob);
  return (memo['L' + driveId] = _fmBase_() + '/storage/v1/object/public/logos/' + path);
}
function _fmCols_(sh, names) {
  var hdr = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(function (h) { return String(h || '').trim(); }), o = {};
  Object.keys(names).forEach(function (k) { var i = -1; [].concat(names[k]).some(function (n) { i = hdr.indexOf(n); return i >= 0; }); o[k] = i; });
  return o;
}
function filesToSupabasePreview() { return _filesToSupabase_(true); }
function filesToSupabaseRun() { return _filesToSupabase_(false); }
function _filesToSupabase_(dry) {
  requireScriptOwner_();
  if (!_supaOn_() || !_supaP_('SUPA_SERVICE_KEY')) throw new Error('Supabase غير مفعّل بخصائص السكربت');
  var t0 = Date.now(), over = function () { return Date.now() - t0 > 270000; }, memo = {}, R = { logos: 0, coLogos: 0, tickets: 0, tripTickets: 0, atts: 0, catering: 0, chats: 0, errs: [], left: 0 };
  var ss = getSpreadsheet_(), err = function (what, e) { if (R.errs.length < 15) R.errs.push(what + ': ' + String((e && e.message) || e).slice(0, 90)); };
  // خانة واحدة (رابط/معرّف Drive) ⇒ قيمة جديدة
  var moveCol = function (sheetName, colNames, kind, counter) {
    var sh = ss.getSheetByName(sheetName); if (!sh || sh.getLastRow() < 2) return;
    var C = _fmCols_(sh, colNames), n = sh.getLastRow() - 1;
    Object.keys(C).forEach(function (k) {
      if (C[k] < 0) return;
      var vals = sh.getRange(2, C[k] + 1, n, 1).getValues();
      for (var i = 0; i < n; i++) {
        var id = _fmDriveId_(vals[i][0]); if (!id) continue;
        if (dry || over()) { R[counter]++; if (!dry) R.left++; continue; }
        try { sh.getRange(i + 2, C[k] + 1).setValue(kind === 'logo' ? _fmToLogo_(id, memo) : _fmToBkAtt_(id, memo)); R[counter]++; } catch (e) { err(sheetName + ' صف ' + (i + 2), e); }
      }
    });
  };
  // 1) شعارات الشركات (العمود C بورقة Agents_Settings)
  try { var as = ss.getSheetByName('Agents_Settings');
    if (as && as.getLastRow() > 1) { var lv = as.getRange(2, 3, as.getLastRow() - 1, 1).getValues();
      for (var i = 0; i < lv.length; i++) { var lid = _fmDriveId_(lv[i][0]); if (!lid) continue; if (dry || over()) { R.logos++; if (!dry) R.left++; continue; }
        try { as.getRange(i + 2, 3).setValue(_fmToLogo_(lid, memo)); R.logos++; } catch (e) { err('شعار صف ' + (i + 2), e); } } }
  } catch (e1) { err('Agents_Settings', e1); }
  // 2) شعارات شركات الإصدار بالحسابات العامة (vch_companies[].logo_file)
  try { if (typeof _glSSId_ === 'function' && _glSSId_()) { var set = _glSettings_(), co = []; try { co = JSON.parse(set.vch_companies || '[]') || []; } catch (eJ) {}
      var ch = false; co.forEach(function (c) { var cid = c && _fmDriveId_(c.logo_file); if (!cid) return; if (dry || over()) { R.coLogos++; if (!dry) R.left++; return; }
        try { c.logo_file = _fmToLogo_(cid, memo); ch = true; R.coLogos++; } catch (e) { err('شعار إصدار', e); } });
      if (ch) _glSetSetting_('vch_companies', JSON.stringify(co)); }
  } catch (e2) { err('vch_companies', e2); }
  // 3) تذاكر الإشعارات والرحلات واتفاقيات الإعاشة
  moveCol('Bookings', { u: ['رابط تذكرة الطيران'], f: ['معرّف ملف التذكرة', 'معرف ملف التذكرة'] }, 'att', 'tickets');
  moveCol(TRIPS_SHEET_NAME_, { u: ['رابط تذكرة الرحلة'], f: ['معرف تذكرة الرحلة', 'معرّف تذكرة الرحلة'] }, 'att', 'tripTickets');
  try { var cs = ss.getSheetByName(CATERING_SHEET);
    if (cs && cs.getLastRow() > 1 && cs.getLastColumn() >= 20) { var cv = cs.getRange(2, 20, cs.getLastRow() - 1, 1).getValues();
      for (var j = 0; j < cv.length; j++) { var xid = _fmDriveId_(cv[j][0]); if (!xid) continue; if (dry || over()) { R.catering++; if (!dry) R.left++; continue; }
        try { cs.getRange(j + 2, 20).setValue(_fmToBkAtt_(xid, memo)); R.catering++; } catch (e) { err('إعاشة صف ' + (j + 2), e); } } }
  } catch (e3) { err('CateringContracts', e3); }
  // 4) مرفقات الإشعارات (JSON: [{url, fileId, name}])
  try { var bs = ss.getSheetByName('Bookings');
    if (bs && bs.getLastRow() > 1) { var hdr = bs.getRange(1, 1, 1, bs.getLastColumn()).getValues()[0], ac = -1;
      hdr.forEach(function (h, k) { if (ac < 0 && /مرفقات/.test(String(h)) && /JSON|json|الإشعار|إضافية/.test(String(h))) ac = k; });
      if (ac >= 0) { var av = bs.getRange(2, ac + 1, bs.getLastRow() - 1, 1).getValues();
        for (var a = 0; a < av.length; a++) { var raw = String(av[a][0] || ''); if (raw.indexOf('drive.google') < 0 && !/"fileId":"[-\w]{25,}"/.test(raw)) continue;
          var arr; try { arr = JSON.parse(raw); } catch (eP) { continue; } if (!Array.isArray(arr)) continue;
          var todo = arr.filter(function (x) { return x && (_fmDriveId_(x.fileId) || _fmDriveId_(x.url)); }); if (!todo.length) continue;
          if (dry || over()) { R.atts += todo.length; if (!dry) R.left += todo.length; continue; }
          try { todo.forEach(function (x) { var nid = _fmToBkAtt_(_fmDriveId_(x.fileId) || _fmDriveId_(x.url), memo); x.fileId = nid; x.url = nid; R.atts++; }); bs.getRange(a + 2, ac + 1).setValue(JSON.stringify(arr)); } catch (e) { err('مرفقات صف ' + (a + 2), e); } } } }
  } catch (e4) { err('attachments', e4); }
  // 5) محادثات المحاسب الذكي (ورقة AI_Chats + ملفات Drive) ⇒ ai_chats
  var chatsLeft = 0;
  try { var ai = ss.getSheetByName(AI_SHEET_);
    if (ai && ai.getLastRow() > 1) { var rows = ai.getRange(2, 1, ai.getLastRow() - 1, AI_SHEET_HDR_.length).getValues();
      for (var q = 0; q < rows.length; q++) { var fid = String(rows[q][9] || ''); if (!fid || /^pg:/.test(fid)) continue;
        if (dry || over()) { R.chats++; chatsLeft++; if (!dry) R.left++; continue; }
        try { var js = DriveApp.getFileById(fid).getBlob().getDataAsString(), pr = _supaReq_('post', 'rpc/ai_chat_put', { p_id: String(rows[q][0]), p_user: String(rows[q][1]), p_json: js, p_meta: { title: String(rows[q][2] || ''), turns: +rows[q][5] || 0 } });
          if (pr.code >= 300) throw new Error('ai_chat_put ' + pr.code);
          ai.getRange(q + 2, 10).setValue('pg:' + rows[q][0]); R.chats++; } catch (e) { err('محادثة ' + rows[q][0], e); chatsLeft++; } } }
    if (!dry && !chatsLeft) PropertiesService.getScriptProperties().setProperty('AI_CHATS_MIGRATED', '1');
  } catch (e5) { err('AI_Chats', e5); }
  try { SpreadsheetApp.flush(); } catch (eF) {}
  var out = (dry ? '🔎 معاينة (بلا نقل) — ما سيُنقل:' : (R.left ? '⏳ توقف عند حد الزمن — أعد التشغيل للإكمال. نُقل:' : '✅ اكتمل النقل:')) +
    '\nشعارات الشركات: ' + R.logos + ' · شعارات الإصدار: ' + R.coLogos + ' · تذاكر الإشعارات: ' + R.tickets + ' · تذاكر الرحلات: ' + R.tripTickets +
    ' · مرفقات الإشعارات: ' + R.atts + ' · مرفقات الإعاشة: ' + R.catering + ' · محادثات المحاسب: ' + R.chats + (R.left ? '\nالمتبقي: ' + R.left : '') +
    (R.errs.length ? '\n⚠️ أخطاء (' + R.errs.length + '):\n' + R.errs.join('\n') : '');
  Logger.log(out); return out;
}

/* ============================================================================
   📦 (900) نقل باقي ملفات Drive للمخزن الخاص — المصدر قاعدة البيانات (store_rows/cd_att) مش الشيت: ملف 900 ⇒ دالة drv_mv (service_role بس).
   كله من محرر Apps Script بحساب صاحب السكربت، وما فيش مشغّل ولا نداء تلقائي. ولا سطر هنا بيحذف من Drive أو من المخزن:
   1) filesDrive900Preview(): عدّ وأحجام من غير نقل (يكمّل لو الوقت خلص)      2) filesDrive900Copy(): نسخ + تأكيد حجم وmd5 (دفعات 4.5 د، يستأنف) — الروابط زي ما هي
   3) filesDrive900Link(): تغيير الروابط للمؤكَّد نسخه بس (40 سطر من جدول واحد في المعاملة؛ مشغول ⇒ يعيد بعد شوية، وبيرفض لو الكود المنشور قديم)   4) filesDrive900Status() · filesDrive900Skipped(): اللي ما اتقراش ومكانه
   filesDrive900Stop()/Go(): إيقاف/سماح (بيتفحص قبل كل ملف) · filesDrive900Undo(): إرجاع كل الروابط القديمة · filesDrive900RetrySkipped()
   ممنوع 1–5 العصر و2:20–3:20 الفجر (القاعدة بترفض).
   ============================================================================ */
var FM900_MAX_ = 15 * 1024 * 1024, FM900_MS_ = 240000;   // + ملف واحد في النص < 330 ث (عمر _glNamedLock_)
var _FM900_WEB_ = false;   // (V5.025) true جوه driveMoveStep بس، بعد التحقق من صلاحية المدير
function _fm900Own_() { if (typeof __EDGE !== 'undefined') throw new Error('من محرر Apps Script بس'); if (!_FM900_WEB_) requireScriptOwner_(); if (!_supaOn_()) throw new Error('Supabase غير مفعّل بخصائص السكربت'); }
function _fm900_(p) {
  var r = _supaReq_('post', 'rpc/drv_mv', { p: p }); if (r.code >= 300) throw new Error('drv_mv ' + r.code + ' ' + String(r.text).slice(0, 160));
  return JSON.parse(r.text);
}
function _fm900Gate_(g) { return { off: '⛔ النقل موقوف (p2.drv_mv)', stop: '⏹️ النقل موقوف (filesDrive900Go للسماح)', peak: '🕐 وقت الذروة 1–5 العصر — شغّله بعدها', bak: '🌙 وقت النسخة الليلية — شغّله بعد 3:20' }[g] || ''; }
function _fm900Lock_(fn) {
  // قفل باسم لوحده: قفل السكربت بيتمسك لحظة بس، فالحفظ ودفعات تليجرام ما بيقفوش. من غير كاش كان هيرجع لقفل السكربت طول التشغيل ⇒ نرفض
  _fm900Own_(); try { CacheService.getScriptCache().put('fm900_chk', '1', 21); if (CacheService.getScriptCache().get('fm900_chk') !== '1') throw 0; } catch (eC) { throw new Error('الكاش مش متاح دلوقتي — جرّب بعد شوية'); }
  var L = _glNamedLock_('drv900'); if (!L.tryLock(1000)) throw new Error('فيه تشغيل تاني شغال');
  try { var out = fn(); Logger.log(out); return out; } finally { L.releaseLock(); }
}
function _fm900Hex_(bytes) { return Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, bytes).map(function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join(''); }
// النوع من أول بايتات الملف نفسه (مش الاسم ولا اللي Drive بيقوله)
function _fm900Mime_(b) {
  var h = []; for (var i = 0; i < 12; i++) h.push(b[i] & 255); var s = String.fromCharCode.apply(null, h);
  return h[0] === 255 && h[1] === 216 && h[2] === 255 ? 'image/jpeg' : s.slice(1, 4) === 'PNG' && h[0] === 137 ? 'image/png' : s.slice(0, 4) === 'GIF8' ? 'image/gif' : s.slice(0, 4) === 'RIFF' && s.slice(8, 12) === 'WEBP' ? 'image/webp' : s.slice(0, 5) === '%PDF-' ? 'application/pdf' : '';
}
function _fm900Ext_(m) { return { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'image/webp': 'webp', 'application/pdf': 'pdf' }[m]; }
function _fm900Obj_(bucket, path) { return _fmBase_() + '/storage/v1/object/' + bucket + '/' + String(path).split('/').map(encodeURIComponent).join('/'); }
function _fm900Hdr_(x) { var k = _supaP_('SUPA_SERVICE_KEY'), h = { Authorization: 'Bearer ' + k, apikey: k }; if (x) h['x-upsert'] = 'true'; return h; }
// خطأ Drive نهائي (مش موجود/مفيش صلاحية) ولا مؤقت (ضغط/شبكة)؟
function _fm900Gone_(e) { return /not found|no item|لم يتم العثور|not exist|permission|access denied|إذن|صلاحية|trashed/i.test(String((e && e.message) || e)); }
function filesDrive900Preview() {
  return _fm900Lock_(function () {
    var PR = PropertiesService.getScriptProperties(), t0 = Date.now(), st; try { st = JSON.parse(PR.getProperty('FM900_DRY') || '{}'); } catch (e) { st = {}; }
    if (!st.by) st = { after: '', by: {}, n: 0 };
    var g = _fm900_({ op: 'gate' }).gate; if (g === 'peak' || g === 'bak') return _fm900Gate_(g);
    for (;;) {
      var fs = _fm900_({ op: 'list', n: 40, after: st.after, retry: true }).files; if (!fs.length) break;
      for (var i = 0; i < fs.length; i++) {
        if (Date.now() - t0 > FM900_MS_) { PR.setProperty('FM900_DRY', JSON.stringify(st)); return '⏳ المعاينة وصلت ' + st.n + ' ملف — شغّلها تاني للإكمال'; }
        var f = fs[i], b = st.by[f.kind] = st.by[f.kind] || { ok: 0, bytes: 0, max: 0, bad: 0, big: 0, type: 0 };
        try { var d = DriveApp.getFileById(f.id), z = d.getSize(), m = String(d.getMimeType() || '');
          if (z > FM900_MAX_) b.big++; else if (!/^(image\/(jpeg|png|gif|webp)|application\/pdf)$/i.test(m)) b.type++; else { b.ok++; b.bytes += z; b.max = Math.max(b.max, z); }
        } catch (e2) { if (!_fm900Gone_(e2)) { PR.setProperty('FM900_DRY', JSON.stringify(st)); return '⚠️ خطأ مؤقت من Drive — شغّلها تاني للإكمال'; } b.bad++; }
        st.n++; st.after = f.k;
      }
    }
    PR.deleteProperty('FM900_DRY'); var N = { gl: 'القيود', bk: 'الإشعارات والرحلات', cd: 'العهدة' }, tot = 0;
    var L = Object.keys(st.by).map(function (k) { var b = st.by[k]; tot += b.bytes; return N[k] + ': ' + b.ok + ' ملف · ' + (b.bytes / 1048576).toFixed(1) + ' م.ب (الأكبر ' + (b.max / 1048576).toFixed(1) + ') · مش مقروء ' + b.bad + ' · أكبر من 15 م.ب ' + b.big + ' · نوع مش مدعوم ' + b.type; });
    return '🔎 معاينة من غير نقل — ' + st.n + ' ملف · ' + (tot / 1048576).toFixed(1) + ' م.ب هتتضاف للمخزن\n' + L.join('\n');
  });
}
// ملف واحد ⇒ '' تمام · 'skip:…' نهائي · 'soft:…' مؤقت · 'gate:…'
function _fm900One_(f) {
  var d, blob, bytes, name;
  try { d = DriveApp.getFileById(f.id); if (d.getSize() > FM900_MAX_) return 'skip:أكبر من 15 ميجا'; if (/^application\/vnd\.google-apps/.test(String(d.getMimeType() || ''))) return 'skip:ملف جوجل (مش صورة/PDF)'; blob = d.getBlob(); bytes = blob.getBytes(); name = d.getName(); }
  catch (e) { return (_fm900Gone_(e) ? 'skip:مش موجود أو مفيش صلاحية على Drive' : 'soft:Drive ' + String((e && e.message) || e).slice(0, 80)); }
  if (!bytes.length) return 'skip:ملف فاضي'; if (bytes.length !== d.getSize()) return 'soft:حجم القراءة مختلف عن Drive';
  var mime = _fm900Mime_(bytes); if (!mime) return 'skip:مش صورة ولا PDF';
  var path = f.base + '.' + _fm900Ext_(mime), md5 = _fm900Hex_(bytes), url = _fm900Obj_(f.bucket, path);
  try {
    var r = UrlFetchApp.fetch(url, { method: 'post', contentType: mime, payload: bytes, muteHttpExceptions: true, headers: _fm900Hdr_(true) });
    if (r.getResponseCode() >= 300) return 'soft:رفع ' + r.getResponseCode();
    var q = { op: 'copied', kind: f.kind, id: f.id, path: path, size: bytes.length, md5: md5, mime: mime, name: name }, a = _fm900_(q);
    if (a.why === 'dl') {   // بصمة المخزن مش md5 ⇒ نزّل النسخة وقارنها بايت ببايت
      var g = UrlFetchApp.fetch(url, { method: 'get', muteHttpExceptions: true, headers: _fm900Hdr_() });
      if (g.getResponseCode() !== 200 || _fm900Hex_(g.getBlob().getBytes()) !== md5) return 'soft:النسخة مش مطابقة للأصل';
      q.dl = true; a = _fm900_(q);
    }
    return a.ok ? '' : a.gate ? 'gate:' + a.gate : 'soft:التأكيد ' + (a.why || '');
  } catch (e2) { return 'soft:' + String((e2 && e2.message) || e2).slice(0, 120); }
}
function filesDrive900Copy(retry) {
  return _fm900Lock_(function () {
    var t0 = Date.now(), ok = 0, skip = 0, soft = 0, streak = 0, after = '', end = '';
    for (;;) {
      var L = _fm900_({ op: 'list', n: 25, after: after, retry: retry === true }); if (!L.files.length) break;
      for (var i = 0; i < L.files.length && !end; i++) {
        var f = L.files[i], g = _fm900_({ op: 'gate' }).gate; if (g) { end = _fm900Gate_(g); break; }
        if (Date.now() - t0 > FM900_MS_) { end = '⏳ الوقت خلص — شغّلها تاني للإكمال'; break; }
        var x = _fm900One_(f); after = f.k;
        if (!x) { ok++; streak = 0; } else if (/^gate:/.test(x)) end = _fm900Gate_(x.slice(5));
        else { var s = /^soft:/.test(x); _fm900_({ op: 'skip', kind: f.kind, id: f.id, err: x.slice(5), soft: s }); if (s) { soft++; if (++streak >= 5) end = '⚠️ 5 أخطاء مؤقتة ورا بعض — جرّب بعد شوية'; } else { skip++; streak = 0; } }
      }
      if (end) break;
    }
    return (end || '✅ النسخ خلص') + '\nاتنسخ واتأكد: ' + ok + ' · ما اتقراش (اتسجّل): ' + skip + ' · خطأ مؤقت (هيتعاد): ' + soft + '\nالروابط ما اتغيّرتش — filesDrive900Link للتحويل';
  });
}
function filesDrive900RetrySkipped() { return filesDrive900Copy(true); }
// يمشي على الجداول واحد واحد لحد ما next يخلص. busy = حد بيحفظ دلوقتي (القاعدة ما استنتش ورجّعت كل حاجة) ⇒ نفس النداء بعد شوية، مش إيقاف
function _fm900Walk_(q) {
  var t0 = Date.now(), out = { rows: 0, links: 0, end: '' }, at = { tbl: 'bookings', after: '' }, busy = 0;
  try {
    while (at) {
      if (Date.now() - t0 > FM900_MS_) { out.end = '⏳ الوقت خلص — شغّلها تاني للإكمال'; break; }
      var p = { n: 40, tbl: at.tbl, after: at.after }; Object.keys(q).forEach(function (k) { p[k] = q[k]; });
      var r = _fm900_(p);
      if (r.ok) { out.rows += r.rows; out.links += r.links; at = r.next; busy = 0; continue; }
      if (r.why === 'busy') { if (++busy > 12) { out.end = '🔁 القاعدة مشغولة بحفظ مستخدمين — ما فيش حاجة اتعملت غلط، شغّلها تاني بعد دقايق'; break; } Utilities.sleep(Math.min(5000, 500 * busy)); continue; }
      if (r.why === 'code') { out.end = _FM900_CODE_; break; }
      out.gate = r.gate; break;
    }
  } finally { if (out.rows) try { _fm900_({ op: 'note', what: q.op, rows: out.rows, links: out.links }); } catch (eN) { Logger.log('سجل التعديلات: ' + eN.message); } }
  return out;
}
var _FM900_CODE_ = '⛔ الكود المنشور لسه قديم: حذف تذكرة بيمسح الملف المشترك مع الرحلة نهائياً. انشر دالة gas وتطبيق Apps Script الأول، وبعدها شغّل filesDrive900Link';
// اللي شغال فعلاً عند المستخدمين (مش اللي في المحرر): دالة gas وتطبيق الويب المنشور لازم الاتنين يردّوا mv ≥ 900
function _fm900Live_() {
  var ask = function (u, h) { try { var r = UrlFetchApp.fetch(u, { method: 'get', muteHttpExceptions: true, headers: h || {} }); return r.getResponseCode() === 200 ? +(JSON.parse(r.getContentText()).mv || 0) : 0; } catch (e) { return 0; } };
  var P = PropertiesService.getScriptProperties(), ex = String(P.getProperty('APP_EXEC_URL') || P.getProperty('TG_RELAY_EXEC') || '').split('?')[0];
  if (!/^https:\/\/script\.google\.com\/.+\/exec$/.test(ex)) return 0;
  return Math.min(ask(_fmBase_() + '/functions/v1/gas?web=mv'), ask(ex + '?mv=1'));
}
function filesDrive900Link() {
  return _fm900Lock_(function () {
    var code = _fm900Live_(); if (code < 900) return _FM900_CODE_;
    var x = _fm900Walk_({ op: 'link', code: code }), t = x.links + ' رابط في ' + x.rows + ' سطر';
    return x.gate ? _fm900Gate_(x.gate) + '\nاتحوّل قبلها: ' + t : (x.end || '✅ الروابط اتحوّلت') + '\n' + t;
  });
}
function filesDrive900Undo(force) {
  return _fm900Lock_(function () {
    var x = _fm900Walk_({ op: 'undo', force: force === true }), t = x.links + ' رابط في ' + x.rows + ' سطر';
    return x.gate ? _fm900Gate_(x.gate) + ' — للضرورة filesDrive900UndoNow\nرجع قبلها: ' + t : x.end ? x.end + '\nرجع لحد دلوقتي: ' + t : '↩️ رجعت الروابط القديمة: ' + t + ' (النسخ فاضلة في المخزن)';
  });
}
function filesDrive900UndoNow() { return filesDrive900Undo(true); }
function filesDrive900Stop() { _fm900Own_(); _fm900_({ op: 'stop' }); Logger.log('⏹️ اتوقف'); return 'stop'; }   // من غير القفل: لازم يشتغل والنسخ شغال
function filesDrive900Go() { _fm900Own_(); _fm900_({ op: 'go' }); Logger.log('▶️ مسموح'); return 'go'; }
function filesDrive900Status() { _fm900Own_(); var s = JSON.stringify(_fm900_({ op: 'stat' }), null, 1); Logger.log(s); return s; }
function filesDrive900Skipped() { _fm900Own_(); var s = _fm900_({ op: 'skipped' }).map(function (x) { return x.tbl + ' · ' + x.ref + ' · ' + x.err; }).join('\n') || 'مفيش'; Logger.log(s); return s; }
/* 📦 (V5.025) زرار «نقل مرفقات جوجل درايف» في إعدادات النظام: خطوة ≈45 ثانية في كل نداء، والواجهة بتكرر لحد ما next تبقى فاضية.
   بيشتغل على Apps Script بس (Drive ما بيتقريش من edge) وبصلاحية المدير. op: stat · copy · link · undo · stop · go · skipped. ولا سطر بيحذف من Drive. */
function driveMoveStep(authToken, op, after) {
  requireAdminPermission_(authToken);
  if (typeof __EDGE !== 'undefined') throw new Error('GAS_EDGE_UNSUPPORTED DriveApp');
  op = String(op || 'stat'); if (!/^(stat|copy|link|undo|stop|go|skipped|lock|unlock)$/.test(op)) throw new Error('أمر غير معروف');
  _FM900_WEB_ = true; FM900_MS_ = 45000;
  try {
    if (op === 'lock' || op === 'unlock') return _fm900Share_(op === 'unlock', String(after || ''));
    if (op === 'skipped') return { ok: true, list: _fm900_({ op: 'skipped' }) };
    if (op === 'stop' || op === 'go') { _fm900_({ op: op }); return { ok: true, st: _fm900_({ op: 'stat' }) }; }
    var msg = op === 'copy' ? filesDrive900Copy() : op === 'link' ? filesDrive900Link() : op === 'undo' ? filesDrive900Undo() : '';
    var soft = +((/خطأ مؤقت \(هيتعاد\): (\d+)/.exec(msg) || [])[1] || 0);
    return { ok: true, msg: msg, soft: soft, state: !msg ? '' : /^⏳/.test(msg) ? 'more' : /^(✅|↩️)/.test(msg) ? 'done' : /^🔁/.test(msg) ? 'busy' : 'halt', st: _fm900_({ op: 'stat' }) };
  } finally { _FM900_WEB_ = false; }
}
/* 🔒 (V5.026 · V5.029) قفل أصول Drive اللي اتنقلت (أو فتحها تاني قبل الرجوع). بيشتغل على المسجّل «اتنسخ واتأكد» بس،
   وبيرفض القفل لو لسه فيه أي رابط في البرنامج على Drive لملف منقول. مفيش حذف.
   (V5.029) الحكم بالتجربة الفعلية من بره (من غير دخول) مش بإعداد الملف: الـ136 ملف كانوا «خاص» بإعدادهم ومفتوحين بالوراثة من مجلدهم ⇒ V5.026 قال «مغلق من قبل» وهم مفتوحين.
   الملف اللي لسه مفتوح بعد ما يبقى خاص بيتنقل لمجلد خاص «Smart Manager — مرفقات مقفولة/<معرّف مجلده الأصلي>»، والفتح بيرجّعه لمجلده. */
function _fm900Open_(id) {   // صفحة العرض من غير دخول: 200 = مفتوح لأي حد · تحويل لصفحة الدخول/401/403/404 = مقفول (uc?export=download بيحوّل دايماً فما ينفعش حَكَم)
  var c = UrlFetchApp.fetch('https://drive.google.com/file/d/' + encodeURIComponent(id) + '/view', { followRedirects: false, muteHttpExceptions: true }).getResponseCode();
  if (c === 200) return true; if ((c >= 300 && c < 400) || c === 401 || c === 403 || c === 404) return false;
  throw new Error('تعذّر التأكد من الرابط (Drive ' + c + ')');
}
var FM900_LD_ = {};
function _fm900LockDir_(pid) {
  if (FM900_LD_[pid]) return FM900_LD_[pid];
  var P = PropertiesService.getScriptProperties(), root = null, rid = P.getProperty('V5029_LOCK_DIR');
  if (rid) { try { root = DriveApp.getFolderById(rid); if (root.isTrashed()) root = null; } catch (e) { root = null; } }
  if (!root) { root = DriveApp.createFolder('Smart Manager — مرفقات مقفولة'); P.setProperty('V5029_LOCK_DIR', root.getId()); }
  var it = root.getFoldersByName(pid); return (FM900_LD_[pid] = it.hasNext() ? it.next() : root.createFolder(pid));
}
/* (V5.030) حذف إذن «أي حد معاه الرابط» من Drive API مباشرة، وبيرجّع سبب الرفض بكود جوجل (من غير أسماء ولا إيميلات) */
function _fm900Api_(id) {
  var H = { headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }, muteHttpExceptions: true }, U = 'https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(id), why = [];
  var rsn = function (r) { try { return String(JSON.parse(r.getContentText()).error.errors[0].reason || ''); } catch (e) { return ''; } };
  var r = UrlFetchApp.fetch(U + '?supportsAllDrives=true&fields=ownedByMe,permissions(id,type)', H);
  if (r.getResponseCode() !== 200) return 'api ' + r.getResponseCode() + ' ' + rsn(r);
  var j = JSON.parse(r.getContentText()), L = (j.permissions || []).filter(function (p) { return p.type === 'anyone'; });
  if (j.ownedByMe === false) why.push('الملف ملك حساب جوجل تاني');
  if (!L.length) why.push('مفيش إذن عام على الملف نفسه');
  L.forEach(function (p) {
    var d = UrlFetchApp.fetch(U + '/permissions/' + encodeURIComponent(p.id) + '?supportsAllDrives=true', { method: 'delete', headers: H.headers, muteHttpExceptions: true });
    if (d.getResponseCode() >= 300) why.push('api ' + d.getResponseCode() + ' ' + rsn(d));
  });
  return why.join(' · ');
}
/* (V5.030) قفل ملف واحد: كل خطوة لوحدها — رفض خطوة ما بيوقفش اللي بعدها. بيرجّع '' لو اتقفل فعلاً، وإلا أسباب الرفض */
function _fm900Lock1_(f, id, par, chk) {
  var why = [], go = function (nm, fn) { try { var x = fn(); if (x) why.push(nm + ': ' + x); } catch (e) { why.push(nm + ': ' + String((e && e.message) || e).slice(0, 90)); } };
  var priv = function () { if (String(f.getSharingAccess()) !== 'PRIVATE') f.setSharing(DriveApp.Access.PRIVATE, DriveApp.Permission.EDIT); };
  go('المشاركة', priv); if (!why.length && chk(id, false)) return '';
  go('إذن الرابط', function () { return _fm900Api_(id); }); if (!_fm900Open_(id)) return '';
  var w0 = why.length; go('النقل لمجلد خاص', function () { var p = par(f), g = p ? par(p) : null, rid = PropertiesService.getScriptProperties().getProperty('V5029_LOCK_DIR'); if (rid && g && g.getId() === rid) return '';   // في مجلد القفل بالفعل
    f.moveTo(_fm900LockDir_(p ? p.getId() : 'root')); });
  if (why.length === w0) { go('المشاركة بعد النقل', priv); if (why.length > w0) go('إذن الرابط بعد النقل', function () { return _fm900Api_(id); }); }
  return chk(id, false) ? '' : (why.join(' | ') || 'فضل مفتوح من غير سبب معروف');
}
function _fm900Share_(pub, after) {
  var t0 = Date.now(), n = { done: 0, same: 0, gone: 0, open: 0 }, st = _fm900_({ op: 'stat' }), rid = PropertiesService.getScriptProperties().getProperty('V5029_LOCK_DIR');
  if (!pub && Object.keys(st.files || {}).some(function (k) { return +st.files[k].copied > 0; })) throw new Error('لسه فيه روابط ما اتحوّلتش — اضغط «بدء النقل» الأول');
  var par = function (x) { var it = x.getParents(); return it.hasNext() ? it.next() : null; };
  var chk = function (id, want) { for (var k = 0; k < 3; k++) { if (_fm900Open_(id) === want) return true; Utilities.sleep(1500); } return false; };   // المشاركة بتاخد ثواني لحد ما تتطبّق
  for (;;) {
    var r = _supaReq_('get', 'drv_mv_file?select=drive_id&state=eq.copied&drive_id=gt.' + encodeURIComponent(after) + '&order=drive_id.asc&limit=40');
    if (r.code >= 300) throw new Error('drv_mv_file ' + r.code);
    var L = JSON.parse(r.text); if (!L.length) return { ok: true, state: 'done', share: n, st: st };
    for (var i = 0; i < L.length; i++) {
      if (Date.now() - t0 > FM900_MS_) return { ok: true, state: 'more', after: after, share: n, st: st };
      var id = L[i].drive_id;
      var f; try { f = DriveApp.getFileById(id); } catch (e) { if (!_fm900Gone_(e)) throw e; n.gone++; after = id; continue; }   // (V5.030) رفض المشاركة ما يتحسبش «غير موجود»
      {
        if (!pub) {
          if (!_fm900Open_(id)) n.same++;
          else {
            var why = _fm900Lock1_(f, id, par, chk);
            if (!why) n.done++; else { n.open++; n.why = n.why || why.slice(0, 400); if (n.open >= 3 && !n.done && !n.same) return { ok: true, state: 'done', share: n, st: st }; }   // أول 3 اترفضوا ⇒ نقف ونقول السبب
          }
        } else {
          var q = par(f), g = q ? par(q) : null;
          if (rid && g && g.getId() === rid) f.moveTo(q.getName() === 'root' ? DriveApp.getRootFolder() : DriveApp.getFolderById(q.getName()));
          if (_fm900Open_(id)) n.same++;
          else { f.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); if (chk(id, true)) n.done++; else n.open++; }
        }
      }
      after = id;
    }
  }
}
/* ⏰ (V5.026) مؤقّتات جوجل المتبقية: عرض وإيقاف وتشغيل من إعدادات النظام بصلاحية المدير. التلاتة دول بس. */
var GT26_ = { dailyBackupTick: 1, glCustSheetCron: 1, sendArrivalAlerts: 1 };
function googleTimers(authToken, op, name) {
  requireAdminPermission_(authToken);
  if (typeof __EDGE !== 'undefined') throw new Error('GAS_EDGE_UNSUPPORTED ScriptApp');
  op = String(op || 'list'); name = String(name || ''); var P = PropertiesService.getScriptProperties();
  if (!/^(list|off|on)$/.test(op) || (op !== 'list' && GT26_[name] !== 1)) throw new Error('أمر غير معروف');
  if (op === 'off') {
    if (name === 'glCustSheetCron') {   // شيت تلقائي من غير موصل محتاج المؤقّت ده ⇒ نرفض بالاسم
      var g = _supaReq_('post', 'rpc/_cs_gap899', {}); if (g.code >= 300) throw new Error('تعذّر التأكد من الشيتات — جرّب بعد شوية');
      var gap = JSON.parse(g.text) || []; if (gap.length) throw new Error('الشيتات دي لسه معتمدة عليه: ' + gap.join('، '));
      P.setProperty('V5026_OFF_CSTRIG', '1');
    }
    ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === name) ScriptApp.deleteTrigger(t); });
    if (name === 'dailyBackupTick') { P.deleteProperty('DAILY_BACKUP_HOUR'); _svcLiveNote_({ bakTrig: false }); }
    if (name === 'sendArrivalAlerts') _svcLiveNote_({ emailTrig: false });
  } else if (op === 'on') {
    if (name === 'dailyBackupTick') enableDailyBackup(authToken, 3);
    else if (name === 'sendArrivalAlerts') setupDailyAlertTrigger_();
    else { P.deleteProperty('V5026_OFF_CSTRIG'); _glCsEnsureTrigger_(); }
  }
  if (op !== 'list') try { P.deleteProperty('AS_TRIG_REPORT_DAY'); CacheService.getScriptCache().remove('trigrep957'); } catch (e) {}   // تقرير المشغّلات يتبعت من جديد
  return { ok: true, list: ScriptApp.getProjectTriggers().map(function (t) { return t.getHandlerFunction(); }) };
}
