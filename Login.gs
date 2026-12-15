/* 🔐 (V4.467) دخول خفيف مستقل — ملف صغير منفصل.
   loginUser كان يعلق أكثر من 45 ث رغم أن قاعدة البيانات سليمة والخادم يرد على getAppVersion فوراً.
   السبب أن loginUser يكتب في الشيت (سجل التعديلات/الجلسات) ويرفع لـ Postgres قبل أن يرد.
   loginLite يقرأ ورقة Users (مرآة app_users) ويتحقق من كلمة المرور ويُصدر رمزاً موقَّعاً (JWT) هو الجلسة.
   لا يكتب في أي شيت ولا ينادي Postgres. أي عدم تطابق ⇒ fallback: القرار النهائي لـ loginUser.
   loginTrace() يعرض آخر خطوة وصلها loginUser وزمنها (بلا أسرار) لتشخيص أي تعليق. */
function loginLite(username, password) {
  var t0 = Date.now(), tr = [];
  var mark = function (s) { tr.push(s + ' ' + (Date.now() - t0) + 'ms'); };
  try { _secLoginCheck_('u', username); } catch (eLk) { return { success: false, error: eLk.message }; }
  var data = null;
  try { data = getSpreadsheet_().getSheetByName('Users').getDataRange().getValues(); } catch (e) { mark('sheet-err'); }
  mark('users');
  if (!data || data.length < 2) return { success: false, fallback: true, trace: tr };
  for (var i = 1; i < data.length; i++) {
    if (String(data[i][0]) !== String(username) || !checkPasswordMatch_(password, data[i][1])) continue;
    if (data[i][3] === false || String(data[i][3]).toLowerCase() === 'false') return { success: false, error: 'هذا الحساب معطّل، يرجى مراجعة مسؤول النظام' };
    if (data[i][5] === true || String(data[i][5]).toLowerCase() === 'true') return { success: false, fallback: true, trace: tr };   // تغيير كلمة مرور إلزامي ⇒ loginUser
    var supa = (typeof _supaBootCfg_ === 'function') ? _supaBootCfg_(username, data[i][2], data[i][4]) : null;
    mark('token');
    var token = supa && supa.token;
    if (!token) {   // لا سر JWT ⇒ جلسة بالذاكرة المؤقتة فقط (بلا كتابة بالشيت)
      token = Utilities.getUuid() + '-' + Utilities.getUuid();
      CacheService.getScriptCache().put('session_' + token, JSON.stringify({ username: username, fullName: data[i][2], permissions: data[i][4], createdAt: Date.now(), _pt: Date.now() }), 21600);
    }
    _secLoginOk_('u', username);
    return { success: true, lite: true, fullName: String(data[i][2] || ''), permissions: data[i][4], token: token, deviceKey: '',
      username: String(username), mustChangePwd: false, supa: supa || undefined, trace: tr };
  }
  return { success: false, fallback: true, trace: tr };   // لا نسجّل فشلاً: المرآة قد تكون متأخرة ⇒ loginUser يقرر
}
function _loginTr_(step) { try { CacheService.getScriptCache().put('LOGIN_TRACE', new Date().toISOString().slice(11, 19) + ' ' + step, 600); } catch (e) {} }
function loginTrace() { try { return CacheService.getScriptCache().get('LOGIN_TRACE') || ''; } catch (e) { return ''; } }
