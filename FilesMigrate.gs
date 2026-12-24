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
