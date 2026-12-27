// شاشة «الأوراق المسجّلة دون اتصال»: مراجعة + رفع + إلغاء — البوابة بتحقنها في النسخة المحلية بس. كل النداءات لـ127.0.0.1 (البوابة هي اللي بتكلّم السحابة).
(function () {
  if (window.OFFW_) return; var tok = '', items = [], open = false, F = window.fetch;
  window.fetch = function (u, o) {   // نفس رمز الجلسة اللي الصفحة بتبعته للقاعدة المحلية
    var p = F.apply(this, arguments);
    try { var h = o && o.headers, a = h && (h.Authorization || h.authorization || (h.get && h.get('Authorization'))), s = String((u && u.url) || u); if (a && s.indexOf('/rest/v1/') >= 0) { if (a !== tok) { tok = a; setTimeout(load, 300); } p.then(function (r) { if (r.headers && r.headers.get('X-Offw-Rid')) load(); }, function () {}); } } catch (e) {}
    return p; };
  function call(m, path, body) { return F(path, { method: m, headers: { Authorization: tok, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }).then(function (r) { return r.json(); }); }
  function el(t, css, txt) { var e = document.createElement(t); if (css) e.style.cssText = css; if (txt != null) e.textContent = txt; return e; }
  // ── شاشة المراجعة والرفع ──
  var S = { up: {}, users: [], admin: true }, view = {}, warn = null, note = '', busy = false, tick = 0;
  var css = el('style'); css.id = 'offwUi'; css.textContent =
    '#offwBadge{position:fixed;bottom:14px;left:14px;z-index:2147480000;border:0;border-radius:999px;padding:9px 18px;font:700 13px Tahoma,sans-serif;background:#92400e;color:#fff;box-shadow:0 4px 14px rgba(0,0,0,.25);cursor:pointer;display:none}#offwBadge.bad{background:#b42318}' +
    '#offwDim{position:fixed;inset:0;z-index:2147480001;background:rgba(15,23,42,.45);display:none;align-items:center;justify-content:center;padding:12px}#offwPanel{background:#fff;color:#1f2937;border-radius:12px;width:min(880px,100%);max-height:92vh;display:flex;flex-direction:column;font:14px/1.8 Tahoma,sans-serif;direction:rtl;text-align:right;overflow:hidden}' +
    '#offwPanel *{box-sizing:border-box}#offwPanel header{display:flex;align-items:center;gap:12px;padding:12px 18px;border-bottom:1px solid #e5e7eb}#offwPanel header b{font-size:16px;flex:1}#offwPanel .x{border:0;background:none;font-size:22px;line-height:1;cursor:pointer;color:#4b5563;padding:6px 8px}' +
    '#offwPanel .bar{padding:12px 18px;background:#f8fafc;border-bottom:1px solid #e5e7eb}#offwPanel .ofr{display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px}#offwPanel .grow{flex:1;min-width:180px}#offwPanel main{overflow:auto;padding:4px 18px 16px}' +
    '#offwPanel button.b{border:1px solid #cbd5e1;background:#fff;color:#1f2937;border-radius:7px;padding:5px 14px;font:700 13px Tahoma,sans-serif;cursor:pointer;min-height:34px}#offwPanel button.p{background:#1e3a5f;border-color:#1e3a5f;color:#fff}#offwPanel button.d{color:#b42318;border-color:#f0b4ae}#offwPanel button:disabled{opacity:.55;cursor:default}#offwPanel button:focus-visible,#offwPanel input:focus-visible{outline:2px solid #2563eb;outline-offset:2px}' +
    '#offwPanel input[type=text],#offwPanel input[type=password]{border:1px solid #cbd5e1;border-radius:7px;padding:5px 10px;font:13px Tahoma,sans-serif;min-height:34px;width:170px;background:#fff;color:#1f2937}#offwPanel .mut{color:#4b5563;font-size:12.5px}#offwPanel .msg{margin-top:8px;padding:7px 12px;border-radius:7px;background:#eef2f7}#offwPanel .msg.ok{background:#e7f6ec;color:#14532d}#offwPanel .msg.no{background:#fdecea;color:#8f1d14}#offwPanel .msg.wa{background:#fff4e0;color:#7a3d06}' +
    '#offwPanel .it{padding:12px 0;border-bottom:1px solid #e5e7eb}#offwPanel .st{display:inline-block;border-radius:999px;padding:0 10px;font-size:12px;font-weight:700;background:#eef2f7;color:#334155;white-space:nowrap}#offwPanel .st.ok{background:#e7f6ec;color:#14532d}#offwPanel .st.no{background:#fdecea;color:#8f1d14}#offwPanel .st.wa{background:#fff4e0;color:#7a3d06}' +
    '#offwPanel .tw{overflow-x:auto;margin-top:8px}#offwPanel table{border-collapse:collapse;width:100%;font-size:12.5px}#offwPanel th,#offwPanel td{border:1px solid #e5e7eb;padding:4px 8px;text-align:right;vertical-align:top;word-break:break-word;min-width:80px}#offwPanel th{background:#f8fafc}#offwPanel progress{width:100%;height:8px;margin-top:8px;accent-color:#1e3a5f}';
  var btn = el('button'); btn.id = 'offwBadge'; btn.type = 'button'; var dim = el('div'); dim.id = 'offwDim'; var box = el('div'); box.id = 'offwPanel'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', 'الأوراق المسجّلة دون اتصال'); dim.appendChild(box);
  btn.onclick = function () { open = true; paint(); load(); }; dim.onclick = function (e) { if (e.target === dim) close(); }; document.addEventListener('keydown', function (e) { if (open && e.key === 'Escape') close(); });
  function close() { open = false; warn = null; note = ''; paint(); }
  function B(t, cls, fn) { var b = el('button', '', t); b.type = 'button'; b.className = 'b ' + (cls || ''); b.onclick = fn; return b; }
  function D(cls, txt) { var d = el('div', '', txt); d.className = cls; return d; }
  function add(p) { for (var i = 1; i < arguments.length; i++) if (arguments[i]) p.appendChild(arguments[i]); return p; }
  var TN = { gl_entries: 'القيد', gl_lines: 'سطر القيد', store_rows: 'سجل', acc_payments: 'دفعة', clients: 'عميل', trips: 'رحلة', bookings: 'حجز', cal_items: 'موعد', gl_accounts: 'حساب', acc_items: 'بند حساب', pilgrims: 'معتمر', movements: 'حركة' };
  var FN = { entry_id: 'رقم القيد', entry_date: 'التاريخ', line_date: 'التاريخ', entry_type: 'النوع', description: 'البيان', status: 'الحالة', account_code: 'الحساب', debit: 'مدين', credit: 'دائن', currency: 'العملة', fx_rate: 'سعر الصرف', debit_base: 'مدين بالأساسية', credit_base: 'دائن بالأساسية', total_base: 'الإجمالي', reference: 'المرجع', trip_name: 'الرحلة', client_name: 'العميل', agent: 'الوكيل', executing_company: 'الشركة', created_by: 'سجّله', created_at: 'وقت التسجيل', updated_by: 'عدّله', updated_at: 'وقت التعديل', line_no: 'السطر', source_key: 'المصدر', raw: 'محتوى السجل', name: 'الاسم', amount: 'المبلغ', date: 'التاريخ', notes: 'ملاحظات', posted_at: 'وقت الترحيل', posted_by: 'رحّله', rid: 'المعرّف', tbl: 'الجدول', id: 'المعرّف' };
  function val(z) { z = z == null ? '' : String(z); if (/^\d{4}-\d\d-\d\dT/.test(z)) { var d = new Date(z); if (!isNaN(d)) return d.toLocaleString('en-GB').replace(',', ''); } return /^-?\d+\.\d*0$/.test(z) ? z.replace(/\.?0+$/, '') : z; }
  function state(x) {
    var u = (x.up && x.up.st) || ''; if (x.st === 'done') return ['رُفعت', 'ok']; if (x.sent) return ['رُفعت، في انتظار باقي الأوراق', 'ok']; if (x.st === 'stuck') return ['في انتظار المزامنة', 'wa'];
    return u === 'conflict' ? ['تعارض', 'no'] : u === 'failed' ? ['لم تُرفع', 'no'] : u === 'review' ? ['تحتاج إلى مراجعة', 'wa'] : u === 'wait' ? ['تنتظر ورقة سابقة' + (x.up.on ? ' #' + x.up.on : ''), 'wa'] : u === 'sending' ? [S.up.running ? 'جارٍ الرفع' : 'لم يتأكد الرفع', 'wa'] : ['في الانتظار', '']; }
  function left() { return items.filter(function (x) { return x.st !== 'done' && !x.sent; }); }
  function act(path, body) { busy = true; paint(); return call('POST', '/_mirror/offw/' + path, body || {}).then(function (r) { busy = false; note = r.ok ? '' : (r.msg || 'تعذّر تنفيذ العملية.'); return load().then(function () { return r; }); }, function () { busy = false; note = 'تعذّر الاتصال بالبرنامج المحلي.'; paint(); return {}; }); }
  function upload(force) {
    if (force) { warn = null; return act('upload'); } busy = true; paint();
    call('GET', '/_mirror/offw/check').then(function (r) { busy = false; warn = r.ok && r.warn.length ? r.warn : null; if (warn) paint(); else act('upload'); }, function () { busy = false; act('upload'); }); }
  function diff(x) { if (view[x.rid]) { delete view[x.rid]; return paint(); } call('GET', '/_mirror/offw/diff?rid=' + x.rid).then(function (r) { view[x.rid] = r; paint(); }, function () {}); }
  function diffBox(x) {
    var v = view[x.rid], w = D(''), cf = v.rows.some(function (r) { return r.conflict; }); (v.warn || []).forEach(function (t) { w.appendChild(D('msg wa', t)); }); if (!v.rows.length) w.appendChild(D('mut', 'لا توجد فروق محفوظة لهذه الورقة.'));
    v.rows.forEach(function (r) {
      if (!r.f.length && !r.conflict) return; var h = D('', (r.op === 'I' ? 'إضافة ' : r.op === 'D' ? 'حذف ' : 'تعديل ') + (TN[r.t] || r.t) + (r.t === 'store_rows' ? ' ' + (TN[r.k.split('|')[0]] || '') : '') + (r.gone ? ' — غير موجود على الخادم الآن' : r.conflict ? ' — تغيّر على الخادم' : '')); h.style.cssText = 'font-weight:700;margin-top:10px' + (r.conflict ? ';color:#8f1d14' : ''); w.appendChild(h);
      var c = cf && r.conflict && !r.gone, tw = D('tw'), t = el('table'), tr = el('tr'); ['الحقل'].concat(r.op === 'I' ? ['القيمة'] : r.op === 'D' ? ['المحذوف'] : ['قبل', 'بعد']).concat(c ? ['على الخادم الآن'] : []).forEach(function (n) { tr.appendChild(el('th', '', n)); }); t.appendChild(tr);
      r.f.forEach(function (f) { var q = el('tr'); [FN[f.n] || f.n].concat(r.op === 'I' ? [f.a] : r.op === 'D' ? [f.b] : [f.b, f.a]).concat(c ? [f.c || ''] : []).forEach(function (z) { q.appendChild(el('td', '', val(z))); }); t.appendChild(q); }); tw.appendChild(t); w.appendChild(tw); });
    if (v.more) w.appendChild(D('mut', 'وسجلات أخرى: ' + v.more)); return w; }
  function pickBox(x) {
    var w = D(''), nums = x.up.nums || [], sel = {}; w.appendChild(D('mut', 'هذا الرقم كان مؤقتاً لسجل كُتب على الجهاز، وقد يكون في هذه الورقة رقم السجل نفسه أو قيمة أخرى تشبهه (مبلغ أو عدد). حدّد المقصود في كل موضع.'));
    var tw = D('tw'), t = el('table'), h = el('tr'); ['الموضع', 'القيمة', 'الاختيار'].forEach(function (n) { h.appendChild(el('th', '', n)); }); t.appendChild(h);
    nums.forEach(function (n, i) { var q = el('tr'); q.appendChild(el('td', '', n.path.replace(/^\/p_args|^\//, '').replace(/\//g, ' › '))); q.appendChild(el('td', '', n.old)); var c = el('td');
      [[true, n['new'] ? 'رقم السجل، يصبح ' + n['new'] : ''], [false, 'قيمة أخرى، تبقى كما هي']].forEach(function (o) { if (!o[1]) return; var l = el('label', 'display:block;cursor:pointer'), r = el('input'); r.type = 'radio'; r.name = 'offwP' + x.ord + '_' + i; r.onchange = function () { sel[n.path] = o[0]; ok.disabled = Object.keys(sel).length < nums.length; }; l.appendChild(r); l.appendChild(document.createTextNode(' ' + o[1])); c.appendChild(l); }); q.appendChild(c); t.appendChild(q); });
    tw.appendChild(t); w.appendChild(tw); var ok = B('حفظ الاختيار ومتابعة الرفع', 'p', function () { act('pick', { rid: x.rid, pick: sel }).then(function (r) { if (r.ok) upload(true); }); }); ok.disabled = true; ok.style.marginTop = '8px'; w.appendChild(ok); return w; }
  function item(x) {
    var d = D('it'), st = state(x), h = D('ofr'), p = el('span', '', st[0]); p.className = 'st ' + st[1]; add(h, p, add(D('grow'), el('b', '', '#' + x.ord + ' ' + (x.title || x.fn)))); d.appendChild(h); d.appendChild(D('mut', x.at + ' · ' + x.usr + (x.days >= 3 && x.st !== 'done' && !x.sent ? ' · منذ ' + x.days + ' أيام' : '')));
    if (x.err && !x.sent) d.appendChild(D('msg ' + (st[1] === 'no' ? 'no' : 'wa'), x.err)); (x.finals || []).forEach(function (n) { d.appendChild(D('mut', n[0] === n[1] ? 'الرقم النهائي: ' + n[1] : 'الرقم المؤقت ' + n[0] + ' أصبح ' + n[1])); });
    if (x.extra) d.appendChild(D('msg wa', 'عدّل الخادم مع هذه الورقة سجلات غير الواردة فيها: ' + x.extra.map(function (e) { var k = (e.k || [])[0] || '', t = e.t === 'store_rows' ? ({ trips: 'رحلة', clients: 'عميل', pilgrims: 'معتمر', acc_payments: 'دفعة', acc_items: 'بند حساب', bookings: 'حجز', movements: 'حركة', gl_accounts: 'حساب' })[k.split('|')[0]] || 'سجل' : TN[e.t] || e.t; return t + (e.n > 1 ? ' (' + e.n + ')' : ''); }).join('، ') + '. راجعها في البرنامج.'));
    if (x.up && x.up.st === 'review' && S.admin) d.appendChild(pickBox(x));
    if (x.st !== 'done') { var a = D('ofr'); a.style.marginTop = '8px'; if (S.admin && x.st === 'pending') a.appendChild(B(view[x.rid] ? 'إخفاء الفروق' : 'عرض الفروق', '', function () { diff(x); }));
      if (S.admin && x.up && /conflict|failed|sending|wait/.test(x.up.st) && S.users.length) { var r = B('إعادة المحاولة', '', function () { upload(true); }); r.disabled = busy || S.up.running; a.appendChild(r); }
      if (!x.sent) { var c = B('إلغاء الورقة', 'd', function () { if (!c.sure) { c.sure = true; c.textContent = 'تأكيد الإلغاء؟'; setTimeout(function () { c.sure = false; c.textContent = 'إلغاء الورقة'; }, 5000); return; } act('cancel', { rid: x.rid }); }); c.disabled = busy || S.up.running; c.className += ' offwCancel'; a.appendChild(c); } d.appendChild(a); }
    if (view[x.rid]) d.appendChild(diffBox(x)); return d; }
  function bar() {
    var b = D('bar'), n = left().length, u = S.up || {}, r = D('ofr'), old = left().reduce(function (m, x) { return Math.max(m, x.days); }, 0);
    if (n >= 30 || old >= 3) b.appendChild(D('msg wa', 'تراكمت الأوراق (' + n + ' ورقة' + (old >= 3 ? '، أقدمها منذ ' + old + ' أيام' : '') + '). يتوقف التسجيل دون اتصال عند 100 ورقة أو 7 أيام.'));
    if (!S.admin) { b.appendChild(D('mut', 'يرفع المالك أو المدير هذه الأوراق بعد مراجعتها.')); return b; }
    if (!S.users.length || u.st === 'login') {
      var f = el('form'), us = el('input'), pw = el('input'), go = B('دخول', 'p'); f.className = 'ofr'; f.id = 'offwLogin'; us.type = 'text'; us.placeholder = 'اسم المستخدم'; us.setAttribute('aria-label', 'اسم المستخدم'); us.value = (left()[0] || {}).usr || S.me || ''; us.autocomplete = 'off'; pw.type = 'password'; pw.placeholder = 'كلمة المرور'; pw.setAttribute('aria-label', 'كلمة المرور'); pw.autocomplete = 'off'; go.type = 'submit'; go.onclick = null; go.disabled = busy;
      add(f, add(D('grow'), el('div', 'font-weight:700', 'الدخول إلى السحابة للرفع'), D('mut', 'بحساب صاحب الورقة. لا تُحفظ كلمة المرور على الجهاز.')), us, pw, go); f.onsubmit = function (e) { e.preventDefault(); act('login', { user: us.value, pass: pw.value }).then(function (q) { if (q.ok && u.st === 'login') upload(true); }); }; b.appendChild(f); }
    if (S.users.length) {
      var go2 = B(u.running ? 'جارٍ الرفع…' : n ? 'رفع الأوراق (' + n + ')' : 'إنهاء الرفع', 'p', function () { upload(false); }); go2.id = 'offwGo'; if (!items.some(function (x) { return x.st !== 'done'; })) go2.style.display = 'none'; go2.disabled = busy || u.running || !items.some(function (x) { return x.st !== 'done'; });
      var l = el('label', 'cursor:pointer'), c = el('input'); c.type = 'checkbox'; c.checked = !!S.auto; c.id = 'offwAuto'; c.onchange = function () { act('auto', { on: c.checked }); }; l.appendChild(c); l.appendChild(document.createTextNode(' رفع تلقائي عند عودة الإنترنت'));
      add(r, add(D('grow'), el('div', '', 'متصل بالسحابة باسم ' + S.users.join('، ')), l), B('خروج', '', function () { act('logout'); }), go2); b.appendChild(r); }
    if (u.running) { var pr = el('progress'); pr.max = u.total || 1; pr.value = u.done; b.appendChild(pr); b.appendChild(D('mut', 'رُفعت ' + u.done + ' من ' + u.total + '. لا تُغلق البرنامج قبل انتهاء الرفع.')); }
    else if (u.msg && u.st !== 'idle' && !(u.st === 'ok' && n)) b.appendChild(D('msg ' + (u.st === 'ok' ? 'ok' : /conflict|failed/.test(u.st) ? 'no' : 'wa'), u.msg)); if (note) b.appendChild(D('msg no', note));
    if (warn) { var w = D('msg wa'); w.id = 'offwWarn'; w.appendChild(el('b', '', 'راجع التنبيهات التالية قبل الرفع:')); warn.forEach(function (x) { x.msgs.forEach(function (m) { w.appendChild(el('div', '', '#' + x.ord + ' ' + x.title + ': ' + m)); }); }); w.appendChild(add(D('ofr'), B('متابعة الرفع', 'p', function () { upload(true); }), B('رجوع', '', function () { warn = null; paint(); }))); b.appendChild(w); }
    return b; }
  function paint(soft) {
    var n = left().length, open_ = items.filter(function (x) { return x.st !== 'done'; }).length, bad = items.some(function (x) { return x.st === 'stuck' || (x.up && /conflict|failed|review/.test(x.up.st)) || (x.st !== 'done' && x.days >= 3); });
    btn.style.display = open_ ? 'block' : 'none'; btn.className = bad || n >= 30 ? 'bad' : ''; btn.textContent = 'أوراق في انتظار الرفع: ' + (n || open_); if (!open) { dim.style.display = 'none'; return; }
    var a = document.activeElement, keep = a && box.contains(a) && /INPUT/.test(a.tagName) && a.type !== 'radio' && a.value && !busy; if (soft && (keep || box.querySelector('input[type=radio]:checked')) && dim.style.display === 'flex') { paint.skip = true; return; }
    var top = (box.querySelector('main') || {}).scrollTop || 0; dim.style.display = 'flex'; box.textContent = ''; var h = el('header'), x = B('×', '', close); x.className = 'x'; x.setAttribute('aria-label', 'إغلاق'); add(h, el('b', '', 'الأوراق المسجّلة دون اتصال'), x); box.appendChild(h); box.appendChild(bar());
    var m = el('main'); if (!items.length) m.appendChild(D('mut', 'لا توجد أوراق.')); else m.appendChild(D('mut', 'أرقام هذه الأوراق مؤقتة حتى الرفع، والأرصدة على هذا الجهاز تشملها. تُرفع بالترتيب من الأقدم إلى الأحدث.')); items.forEach(function (i) { m.appendChild(item(i)); }); box.appendChild(m); m.scrollTop = top; }
  // ── علامة «مؤقت» على أرقام القيود والسندات (JE/REC/PAY) اللي اتولدت على الجهاز ولسه ما اترفعتش — على الشاشة وفي أي نافذة/إطار طباعة. ──
  //   الكلمة بـ CSS (::after) مش نص ⇒ الأكواد اللي بتقرا نص الخانة ما بتتأثرش. المطبوع فوقه كمان سطر تنبيه وعلامة مائية.
  var nums = [], rx = null, wins = [], CSS_ = '.offwTmp{border-bottom:2px dotted #b45309}.offwTmp::after{content:"مؤقت";display:inline-block;margin:0 5px;padding:0 6px;border:1px solid #b45309;border-radius:4px;background:#fff7ed;color:#b45309;font:700 10px/1.6 Tahoma,sans-serif;white-space:nowrap;-webkit-print-color-adjust:exact;print-color-adjust:exact}' +
    '#offwNote{border:2px solid #b45309;color:#b45309;font:700 13px/1.8 Tahoma,sans-serif;text-align:center;padding:4px 10px;margin:0 0 8px;direction:rtl}#offwWm{position:fixed;inset:0;display:flex;align-items:center;justify-content:center;pointer-events:none;z-index:2147480000;font:700 110px Tahoma,sans-serif;color:rgba(180,83,9,.13);transform:rotate(-28deg)}';
  function mark(doc, print) {
    if (!doc || !doc.body) return; if (!doc.getElementById('offwCss')) { var st = doc.createElement('style'); st.id = 'offwCss'; st.textContent = CSS_; (doc.head || doc.body).appendChild(st); }
    [].forEach.call(doc.querySelectorAll('.offwTmp'), function (e) { if (nums.indexOf(e.textContent) < 0) { var q = e.parentNode; q.replaceChild(doc.createTextNode(e.textContent), e); q.normalize(); } });
    if (rx) {
      var w = doc.createTreeWalker(doc.body, 4), n, hit = []; while ((n = w.nextNode())) { rx.lastIndex = 0; if (rx.test(n.nodeValue) && !/^(SCRIPT|STYLE|TEXTAREA|OPTION|TITLE)$/.test(n.parentNode.nodeName) && !n.parentNode.isContentEditable && n.parentNode.className !== 'offwTmp') hit.push(n); }
      hit.forEach(function (t) { var f = doc.createDocumentFragment(), s = t.nodeValue, i = 0, m; rx.lastIndex = 0; while ((m = rx.exec(s))) { f.appendChild(doc.createTextNode(s.slice(i, m.index))); var e = doc.createElement('span'); e.className = 'offwTmp'; e.title = 'رقم مؤقت، يتغيّر إلى الرقم النهائي عند الرفع'; e.textContent = m[0]; f.appendChild(e); i = m.index + m[0].length; } f.appendChild(doc.createTextNode(s.slice(i))); t.parentNode.replaceChild(f, t); });
    }
    if (!print) return; var has = !!doc.querySelector('.offwTmp'), note = doc.getElementById('offwNote'), wm = doc.getElementById('offwWm');
    if (!has) { if (note) note.remove(); if (wm) wm.remove(); return; }
    if (!note) { note = doc.createElement('div'); note.id = 'offwNote'; note.textContent = 'مستند مؤقت: الأرقام المعلّم عليها «مؤقت» تتغيّر بعد الرفع إلى السحابة'; doc.body.insertBefore(note, doc.body.firstChild); wm = doc.createElement('div'); wm.id = 'offwWm'; wm.textContent = 'مؤقت'; doc.body.appendChild(wm); }
  }
  function watch(doc, print) {   // مرة لكل مستند، وبعدها أي تغيير فيه بيتعلّم لوحده
    if (!doc || !doc.body || doc.__offw === doc.body) return; doc.__offw = doc.body; var t = 0, V = doc.defaultView || window; mark(doc, print);
    new V.MutationObserver(function () { if ((rx || doc.querySelector('.offwTmp')) && !t) t = setTimeout(function () { t = 0; mark(doc, print); }, 60); }).observe(doc.body, { childList: true, subtree: true, characterData: true });
    V.addEventListener('beforeprint', function () { mark(doc, print); });
    if (print) { var P = V.print; V.print = function () { mark(V.document, true); return P.call(V); }; }
  }
  function kids() { wins = wins.filter(function (w) { try { if (w.closed) return false; watch(w.document, true); return true; } catch (e) { return false; } }); [].forEach.call(document.querySelectorAll('iframe'), function (f) { try { watch(f.contentDocument, true); } catch (e) {} }); }
  var WO = window.open; window.open = function () { var w = WO.apply(window, arguments); if (w) { wins.push(w); try { var c = w.document.close; w.document.close = function () { var r = c.call(w.document); try { watch(w.document, true); } catch (e) {} return r; }; } catch (e) {} } return w; };
  function setNums() {
    var s = {}; items.forEach(function (x) { (x.nums || []).forEach(function (n) { s[n] = 1; }); }); var k = Object.keys(s); if (k.join() === nums.join()) return; nums = k;
    rx = k.length ? new RegExp('(?:' + k.sort(function (a, b) { return b.length - a.length; }).join('|') + ')(?![0-9])', 'g') : null;
    mark(document, false); wins.forEach(function (w) { try { mark(w.document, true); } catch (e) {} });
  }
  function load() {
    if (!tok) return Promise.resolve(); return call('GET', '/_mirror/offw/list').then(function (r) { if (!r || !r.ok) return; var k = JSON.stringify(r), same = k === load.k; load.k = k; items = r.items.filter(function (x) { return x.st !== 'done'; }).concat(r.items.filter(function (x) { return x.st === 'done'; }).reverse()); S = { up: r.up || {}, users: r.users || [], auto: r.auto, me: r.me, admin: r.admin }; setNums(); if (!same || busy || note || paint.skip) { paint.skip = false; paint(true); }
      clearTimeout(tick); if (S.up.running) tick = setTimeout(load, 800); }, function () {}); }
  function boot() { (document.head || document.body).appendChild(css); document.body.appendChild(btn); document.body.appendChild(dim); setInterval(load, 60000); watch(document, false); setInterval(kids, 150); new MutationObserver(function (l) { if (l.some(function (m) { return [].some.call(m.addedNodes, function (n) { return n.nodeName === 'IFRAME'; }); })) kids(); }).observe(document.body, { childList: true, subtree: true }); }
  if (document.body) boot(); else document.addEventListener('DOMContentLoaded', boot);
  window.OFFW_ = { load: load };
})();
