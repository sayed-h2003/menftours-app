// (0.3.6) وضع الطوارئ جوه الصفحة — البوابة بتحقنه في النسخة المحلية بس: ① شريط فصحى فوق لما الوضع شغال فعلاً (cloud_down + مفتوح) ② زر «⚙ الطوارئ» للمدير: التفعيل، الأسرار (write-only: «محفوظ ✓» + آخر 4)، اختبار، السجل، وإرسال تنبيه تليجرام وقت الطوارئ.
//   كل النداءات لـ127.0.0.1 (البوابة هي اللي بتكلّم الخدمة الخارجية). ولا سر بيرجع للصفحة أبداً.
(function () {
  if (window.EMRG_) return; var tok = '', F = window.fetch, info = null, open = false, busy = false, note = '', noteCls = '', el = null, btn = null, dim = null, box = null;
  window.fetch = function (u, o) {   // نفس رمز الجلسة اللي الصفحة بتبعته للقاعدة المحلية
    var p = F.apply(this, arguments);
    try { var h = o && o.headers, a = h && (h.Authorization || h.authorization || (h.get && h.get('Authorization'))), s = String((u && u.url) || u); if (a && s.indexOf('/rest/v1/') >= 0 && a !== tok && a.indexOf('Bearer ') === 0 && a !== 'Bearer ' + ((window.__SUPA_PUB || {}).anon || '')) { tok = a; setTimeout(load, 300); } } catch (e) {}
    return p; };
  function call(m, path, body) { return F(path, { method: m, headers: { Authorization: tok, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }).then(function (r) { return r.json(); }); }
  function mk(t, css, txt) { var e = document.createElement(t); if (css) e.style.cssText = css; if (txt != null) e.textContent = txt; return e; }
  var css = mk('style'); css.id = 'emrgCss'; css.textContent =
    '#emrgBar{position:fixed;top:0;left:0;right:0;z-index:2147479500;padding:4px 14px;text-align:center;font:700 13px/1.6 Tahoma,sans-serif;background:#7c2d12;color:#fff;pointer-events:none;direction:rtl}' +
    '#emrgBtn{position:fixed;bottom:14px;left:14px;z-index:2147480000;border:0;border-radius:999px;padding:9px 16px;font:700 13px Tahoma,sans-serif;background:#1e3a5f;color:#fff;box-shadow:0 4px 14px rgba(0,0,0,.25);cursor:pointer;display:none}#emrgBtn.on{background:#7c2d12}' +
    '#emrgDim{position:fixed;inset:0;z-index:2147480002;background:rgba(15,23,42,.45);display:none;align-items:center;justify-content:center;padding:12px}#emrgBox{background:#fff;color:#1f2937;border-radius:12px;width:min(760px,100%);max-height:92vh;display:flex;flex-direction:column;font:14px/1.8 Tahoma,sans-serif;direction:rtl;text-align:right;overflow:hidden}' +
    '#emrgBox *{box-sizing:border-box}#emrgBox header{display:flex;align-items:center;gap:12px;padding:12px 18px;border-bottom:1px solid #e5e7eb}#emrgBox header b{font-size:16px;flex:1}#emrgBox .x{border:0;background:none;font-size:22px;line-height:1;cursor:pointer;color:#4b5563;padding:6px 8px}#emrgBox main{overflow:auto;padding:8px 18px 16px}' +
    '#emrgBox .row{display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px;margin:8px 0}#emrgBox label.l{min-width:150px;font-weight:700}#emrgBox input[type=text],#emrgBox input[type=password],#emrgBox textarea{flex:1;min-width:180px;border:1px solid #cbd5e1;border-radius:7px;padding:5px 10px;font:13px Tahoma,sans-serif;min-height:34px;background:#fff;color:#1f2937;direction:ltr}#emrgBox textarea{direction:rtl;min-height:60px}' +
    '#emrgBox button.b{border:1px solid #cbd5e1;background:#fff;color:#1f2937;border-radius:7px;padding:5px 14px;font:700 13px Tahoma,sans-serif;cursor:pointer;min-height:34px}#emrgBox button.p{background:#1e3a5f;border-color:#1e3a5f;color:#fff}#emrgBox button.d{color:#b42318;border-color:#f0b4ae}#emrgBox button:disabled{opacity:.55;cursor:default}' +
    '#emrgBox .mut{color:#4b5563;font-size:12.5px}#emrgBox .msg{margin:8px 0;padding:7px 12px;border-radius:7px;background:#eef2f7}#emrgBox .msg.ok{background:#e7f6ec;color:#14532d}#emrgBox .msg.no{background:#fdecea;color:#8f1d14}#emrgBox .msg.wa{background:#fff4e0;color:#7a3d06}' +
    '#emrgBox h4{font-size:14px;margin:14px 0 4px;border-bottom:1px solid #e5e7eb;padding-bottom:2px}#emrgBox table{border-collapse:collapse;width:100%;font-size:12.5px}#emrgBox th,#emrgBox td{border:1px solid #e5e7eb;padding:3px 8px;text-align:right}#emrgBox th{background:#f8fafc}#emrgBox .tw{overflow:auto;max-height:260px}#emrgBox .sw{display:flex;align-items:center;gap:8px;cursor:pointer;font-weight:700}';
  function B(t, cls, fn) { var b = mk('button', '', t); b.type = 'button'; b.className = 'b ' + (cls || ''); b.onclick = fn; return b; }
  function D(cls, txt) { var d = mk('div', '', txt); d.className = cls; return d; }
  var cssOn = false; function style() { if (!cssOn) { cssOn = true; document.head.appendChild(css); } }
  function bar(on) {
    if (!on) { if (el) { el.remove(); el = null; } return; }
    if (!el) { style(); el = mk('div'); el.id = 'emrgBar'; el.setAttribute('role', 'status'); document.documentElement.appendChild(el); }
    el.textContent = '🟠 ' + ((info && info.banner) || 'وضع الطوارئ: الخدمات تعمل من هذا الجهاز مباشرة') + ' — تليجرام وقراءة الجوازات والمحاسب الذكي (دون بيانات البرنامج). يُسجَّل كل نداء ويُرفع عند عودة السحابة.';
  }
  function load() { if (!tok) return Promise.resolve(); return call('GET', '/_mirror/emergency/info').then(function (j) { if (!j || !j.ok) return; info = j; window.__MIRR_EM = !!j.active; bar(j.active); if (j.admin) { ensure(); btn.style.display = 'inline-block'; btn.className = j.active ? 'on' : ''; btn.textContent = j.active ? '🟠 الطوارئ شغّال' : '⚙ الطوارئ' + (j.on ? ' (مفعّل)' : ''); if (open) paint(); } }, function () {}); }
  function ensure() {
    if (btn) return; style();
    btn = mk('button'); btn.id = 'emrgBtn'; btn.type = 'button'; btn.onclick = function () { open = true; note = ''; paint(); load(); };
    dim = mk('div'); dim.id = 'emrgDim'; box = mk('div'); box.id = 'emrgBox'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', 'وضع الطوارئ'); dim.appendChild(box); dim.onclick = function (e) { if (e.target === dim) close(); };
    document.addEventListener('keydown', function (e) { if (open && e.key === 'Escape') close(); });
    document.body.appendChild(btn); document.body.appendChild(dim);
  }
  function close() { open = false; paint(); }
  function act(path, body, after) { busy = true; paint(); return call('POST', path, body || {}).then(function (r) { busy = false; if (after) after(r); return load(); }, function () { busy = false; note = 'تعذّر الاتصال بالبرنامج المحلي.'; noteCls = 'no'; paint(); }); }
  function field(label, key, cur, pw, hint) {
    var r = D('row'), l = mk('label', '', label); l.className = 'l'; var i = mk('input'); i.type = pw ? 'password' : 'text'; i.setAttribute('data-k', key); i.autocomplete = 'off';
    i.placeholder = cur ? 'محفوظ ✓ ' + cur + ' — اكتب بس لو عايز تغيّره' : (hint || ''); r.appendChild(l); r.appendChild(i); return r;
  }
  function paint() {
    if (!btn) return; dim.style.display = open ? 'flex' : 'none'; if (!open) return;
    box.innerHTML = ''; var s = (info && info.sec) || {}, hd = mk('header'); var x = mk('button', '', '×'); x.className = 'x'; x.setAttribute('aria-label', 'إغلاق'); x.onclick = close; hd.appendChild(mk('b', '', '🟠 وضع الطوارئ — الخدمات من هذا الجهاز لما السحابة لا تستجيب')); hd.appendChild(x); box.appendChild(hd);
    var m = mk('main');
    m.appendChild(D('mut', 'يعمل فقط عندما يكون الإنترنت متاحاً والسحابة لا تستجيب (الحالة البرتقالية). في هذه الحالة ينادي هذا الجهاز الخدمات مباشرة: تليجرام (إرسال واختبار)، Gemini (قراءة الجوازات وسؤال المحاسب الذكي دون بيانات البرنامج)، وتجربة دخول بوابة العمرة. البنك والشيتات والفاتورة الإلكترونية ومسار خارج هذا الوضع. تُحفظ المفاتيح مشفّرة بحساب ويندوز على هذا الجهاز فقط، ولا تُرسل لأي مكان آخر.'));
    var sw = mk('label', '', ''); sw.className = 'sw'; var cb = mk('input'); cb.type = 'checkbox'; cb.checked = !!(info && info.on); cb.onchange = function () { act('/_mirror/emergency/save', { enabled: cb.checked }, function (r) { note = r.ok ? (cb.checked ? 'تم تفعيل وضع الطوارئ — سيعمل تلقائياً عندما تتوقف السحابة.' : 'تم إيقاف وضع الطوارئ.') : (r.msg || 'تعذّر الحفظ'); noteCls = r.ok ? 'ok' : 'no'; }); };
    sw.appendChild(cb); sw.appendChild(document.createTextNode(' تفعيل وضع الطوارئ على هذا الجهاز (الحالة الآن: ' + (info && info.active ? 'شغّال فعلاً — السحابة لا تستجيب' : info && info.net === 'ok' ? 'السحابة تعمل، الوضع في الانتظار' : info && info.net === 'no_internet' ? 'لا يوجد إنترنت — لا يمكن لأي خدمة أن تعمل' : 'في الانتظار') + ')')); m.appendChild(sw);
    if (note) m.appendChild(D('msg ' + noteCls, note));
    m.appendChild(mk('h4', '', 'المفاتيح (تُكتب مرة واحدة ولا تُعرض بعدها)'));
    m.appendChild(field('توكن بوت تليجرام', 'tgToken', s.tgToken, true, '123456789:AA…'));
    m.appendChild(field('معرّف المحادثة (chat id)', 'tgChat', s.tgChat, false, 'رقم الجروب أو المستخدم، مثل -1001234567890'));
    m.appendChild(field('مفتاح Gemini', 'geminiKey', s.geminiKey, true, 'AIza…'));
    m.appendChild(field('مفتاح Gemini احتياطي', 'geminiKey2', s.geminiKey2, true, 'اختياري'));
    m.appendChild(field('بوابة العمرة — البريد', 'euUser', s.euUser, false, 'اختياري — لتجربة الدخول فقط'));
    m.appendChild(field('بوابة العمرة — كلمة المرور', 'euPass', s.euPass, true, 'اختياري'));
    var r = D('row'); var save = B('حفظ المفاتيح', 'p', function () {
      var b = {}, any = false; m.querySelectorAll('input[data-k]').forEach(function (i) { var v = i.value.trim(); if (v) { b[i.getAttribute('data-k')] = v; any = true; } });
      if (!any) { note = 'لم تكتب أي قيمة جديدة.'; noteCls = 'wa'; paint(); return; }
      act('/_mirror/emergency/save', b, function (x) { note = x.ok ? 'تم الحفظ ✓ (مشفّر على هذا الجهاز)' : (x.msg || 'تعذّر الحفظ'); noteCls = x.ok ? 'ok' : 'no'; });
    }); save.disabled = busy; r.appendChild(save);
    [['tg', 'مسح تليجرام'], ['gemini', 'مسح Gemini'], ['eu', 'مسح حساب البوابة']].forEach(function (c) { var d = B(c[1], 'd', function () { if (!confirm('مسح ' + c[1].replace('مسح ', '') + ' من هذا الجهاز؟')) return; act('/_mirror/emergency/save', { clear: [c[0]] }, function (x) { note = x.ok ? 'تم المسح.' : 'تعذّر المسح'; noteCls = x.ok ? 'ok' : 'no'; }); }); d.disabled = busy; r.appendChild(d); });
    m.appendChild(r);
    m.appendChild(mk('h4', '', 'اختبار المفاتيح (نداء مباشر من هذا الجهاز، يُسجَّل في السجل)'));
    var t = D('row');
    [['tg', 'اختبار تليجرام', s.tgReady], ['gemini', 'اختبار Gemini', s.geminiReady], ['eu', 'تجربة دخول البوابة', s.euReady]].forEach(function (c) {
      var b = B(c[1], '', function () { act('/_mirror/emergency/test', { what: c[0] }, function (x) { note = x.checks ? x.checks.map(function (k) { return (k.ok ? '✓ ' : '✗ ') + k.label + ': ' + k.detail; }).join(' · ') : (x.msg || (x.ok ? 'نجح' : 'فشل')); noteCls = x.ok ? 'ok' : 'no'; }); }); b.disabled = busy || !c[2]; t.appendChild(b); });
    m.appendChild(t);
    if (info && info.active && s.tgReady) {
      m.appendChild(mk('h4', '', 'إرسال تنبيه تليجرام الآن (الوضع شغّال)')); var ta = mk('textarea'); ta.placeholder = 'نص التنبيه…'; var sr = D('row'); sr.appendChild(ta); var sb = B('إرسال', 'p', function () { var v = ta.value.trim(); if (!v) return; busy = true; paint(); F('/functions/v1/tg', { method: 'POST', headers: { Authorization: tok, 'Content-Type': 'application/json' }, body: JSON.stringify({ emergency: 'send', text: v }) }).then(function (q) { return q.json(); }).then(function (x) { busy = false; note = x.ok ? 'أُرسل التنبيه ✓' : (x.error || x.msg || 'تعذّر الإرسال'); noteCls = x.ok ? 'ok' : 'no'; load(); }, function () { busy = false; note = 'تعذّر الاتصال بالبرنامج المحلي.'; noteCls = 'no'; paint(); }); }); sb.disabled = busy; sr.appendChild(sb); m.appendChild(sr);
    }
    m.appendChild(mk('h4', '', 'سجل النداءات المباشرة' + (info && info.total != null ? ' (' + info.total + ' إجمالاً · ' + (info.pending || 0) + ' في انتظار الرفع للسحابة)' : '')));
    var lg = (info && info.log) || []; if (!lg.length) m.appendChild(D('mut', 'لا توجد نداءات بعد.'));
    else { var tw = D('tw'), tb = mk('table'), hr = mk('tr'); ['الوقت', 'المستخدم', 'الخدمة', 'الفعل', 'النتيجة', 'المدة', 'رُفع؟'].forEach(function (h) { hr.appendChild(mk('th', '', h)); }); tb.appendChild(hr);
      var SV = { tg: 'تليجرام', gemini: 'Gemini', eu: 'بوابة العمرة' }, AC = { send: 'إرسال', test: 'اختبار', passport: 'قراءة جواز', chat: 'المحاسب الذكي', login: 'دخول' };
      lg.forEach(function (e) { var q = mk('tr'); var d = new Date(e.At); [isNaN(d) ? e.At : d.toLocaleString('en-GB').replace(',', ''), e.Usr, SV[e.Service] || e.Service, AC[e.Action] || e.Action, e.Ok ? '✓' : '✗ ' + (e.Err || ''), (e.Ms || 0) + ' مللي', e.Up ? '✓' : '—'].forEach(function (v) { q.appendChild(mk('td', '', v)); }); tb.appendChild(q); });
      tw.appendChild(tb); m.appendChild(tw); }
    box.appendChild(m);
  }
  setInterval(load, 30000); window.EMRG_ = { load: load };
})();
