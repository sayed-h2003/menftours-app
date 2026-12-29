// بنك وهمي + قاعدة وهمية (Node http) لاختبار bank_probe.mjs محلياً من غير أي اتصال بالبنك. للاختبار بس (dryrun_test.mjs).
//  • /rest/v1/rpc/bm_job_claim | bm_cred | bm_job_finish — زي دوال 611 (التقرير بيتحفظ في state.finish).
//  • /corporate/* — تطبيق صفحة واحدة (راوتر history) بيكلّم /api/corporate/* بتوكن في sessionStorage + كوكي.
//  • القيم «السرية» الوهمية في SECRET — الاختبار بيتأكد إنها مش في المخرجات ولا التقرير.
//  الأوضاع: ok · otp (الدخول بيطلب OTP) · captcha (reCAPTCHA ظاهر في صفحة الدخول) · badpw (401)
//   · forms (V4.921): صفحات تحويل/مستفيدين/اعتماد — أي ضغطة على زرار أو كتابة في خانة بتتسجل في st.clicked (الاختبار بيتأكد إنها صفر)
import http from 'node:http';
import zlib from 'node:zlib';

export const SECRET = {
  user: 'mockUser_ZQ7x', pw: 'P@ss-Secret-991!', token: 'tok_8f3a9c2e7b1d4f60aa55', acct: '1002003004005', iban: 'EG380019000500000000263180002',
  name: 'شركة الاختبار السرية', amount: 98765.43, avail: 12345.67, card: '5078-1111-2222-3344', merchant: 'Merchant SecretCo', req: 'REQ778899', txAmt: 4321.5,
};
const S = SECRET;

// ── xlsx صغير (zip stored) ──
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (b) => { let c = 0xffffffff; for (const x of b) c = CRC[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function zip(files) {
  const parts = [], cd = []; let off = 0;
  for (const [name, text] of files) {
    const nb = Buffer.from(name), data = Buffer.from(text), crc = crc32(data);
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0, 8); lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(data.length, 18); lh.writeUInt32LE(data.length, 22); lh.writeUInt16LE(nb.length, 26);
    const comp = name.endsWith('sheet1.xml') ? zlib.deflateRawSync(data) : data;   // ملف واحد مضغوط علشان نختبر الفك
    if (comp !== data) { lh.writeUInt16LE(8, 8); lh.writeUInt32LE(comp.length, 18); }
    parts.push(lh, nb, comp);
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(comp === data ? 0 : 8, 10); ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(comp.length, 20); ch.writeUInt32LE(data.length, 24); ch.writeUInt16LE(nb.length, 28); ch.writeUInt32LE(off, 42);
    cd.push(ch, nb); off += 30 + nb.length + comp.length;
  }
  const cdb = Buffer.concat(cd), e = Buffer.alloc(22); e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(files.length, 8); e.writeUInt16LE(files.length, 10); e.writeUInt32LE(cdb.length, 12); e.writeUInt32LE(off, 16);
  return Buffer.concat([...parts, cdb, e]);
}
const isx = (r, cells) => `<row r="${r}">` + cells.map((c, i) => typeof c === 'number' ? `<c r="${String.fromCharCode(65 + i)}${r}"><v>${c}</v></c>` : `<c r="${String.fromCharCode(65 + i)}${r}" t="inlineStr"><is><t>${c}</t></is></c>`).join('') + '</row>';
export const STMT_HEADER = ['التاريخ', 'البيان', 'مدين', 'دائن', 'الرصيد'];
function stmtXlsx() {
  const sheet = '<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>'
    + isx(1, ['كشف حساب ' + S.acct + ' — ' + S.name]) + isx(2, STMT_HEADER) + isx(3, ['2026-12-05', S.merchant, S.txAmt, 0, S.amount]) + '</sheetData></worksheet>';
  return zip([['[Content_Types].xml', '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>'], ['xl/workbook.xml', '<workbook/>'], ['xl/worksheets/sheet1.xml', sheet]]);
}

// ── (V4.921) صفحات وضع النماذج (كود متصفح كنص). أي ضغطة زرار/كتابة ⇒ GET /api/corporate/_mock/clicked?b=… (بيتسجل في st.clicked) ──
const FORMS_JS = `
const clk = (b) => fetch('/api/corporate/_mock/clicked?b=' + b).catch(() => {});
if (MODE === 'forms') { document.addEventListener('input', () => { if (tok()) clk('input'); }, true); document.addEventListener('change', () => { if (tok()) clk('change'); }, true); }   // بعد الدخول بس
function OUT_FORM() {
  return '<h2>تحويل لبنك آخر</h2><ol class="stepper"><li>بيانات التحويل</li><li>المراجعة</li><li>التأكيد</li></ol><form onsubmit="return false">'
    + '<label for="fa">من حساب</label><select id="fa" formcontrolname="fromAccount" required><option value="">اختر</option><option value="1">${S.acct} - ${S.name}</option><option value="2">1002003004006 - حساب تاني</option></select>'
    + '<label for="ben">المستفيد</label><div id="ben" role="combobox" aria-haspopup="listbox" tabindex="0">اختر المستفيد</div><ul role="listbox" id="benL" style="display:none"><li role="option">${S.name}</li></ul>'
    + '<label for="bk">بنك المستفيد</label><select id="bk" formcontrolname="beneficiaryBank" required><option value="">اختر</option></select>'
    + '<label for="cur">العملة</label><select id="cur" formcontrolname="currency"><option>EGP</option><option>USD</option></select>'
    + '<label for="amt">المبلغ</label><input id="amt" type="number" formcontrolname="amount" required min="1">'
    + '<label for="ib">رقم الحساب / IBAN</label><input id="ib" formcontrolname="beneficiaryIban" maxlength="29" pattern="EG[0-9]{27}" placeholder="EG00 0000">'
    + '<label for="chg">نوع الرسوم</label><div id="chg" role="combobox" aria-haspopup="listbox" tabindex="0">اختر</div><ul role="listbox" id="chgL" style="display:none"><li role="option">OUR - على المحوّل</li><li role="option">SHA - مشتركة</li></ul>'
    + '<label for="pur">الغرض من التحويل</label><select id="pur" formcontrolname="purpose"><option>سداد فواتير</option><option>رواتب</option></select>'
    + '<p>الحد الأقصى للتحويل اليومي 5,000,000 جنيه</p><p>رسوم التحويل 0.1% بحد أدنى 5 جنيه — آخر موعد للتحويل 2:00 م</p><p>رسوم على الحساب ${S.acct}</p>'
    + '<button type="button" id="nxt">التالي</button> <button type="button" id="cn">إلغاء</button></form>';
}
function OUT_WIRE() {
  document.getElementById('nxt').onclick = () => { clk('next'); api('POST', '/api/corporate/outside-transfer/transfers/initiate', { amount: 1 }); };
  document.getElementById('cn').onclick = () => clk('cancel');
  document.getElementById('ben').onclick = () => { clk('ben-dd'); document.getElementById('benL').style.display = 'block'; };
  document.getElementById('chg').onclick = () => { const l = document.getElementById('chgL'); l.style.display = l.style.display === 'none' ? 'block' : 'none'; };
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') document.querySelectorAll('[role=listbox]').forEach((l) => { l.style.display = 'none'; }); });
  api('GET', '/api/corporate/outside-transfer/banks').then((b) => { const s = document.getElementById('bk'); if (s) (b.items || []).forEach((x) => { const o = document.createElement('option'); o.value = x.code; o.textContent = x.nameAr; s.appendChild(o); }); });
  api('GET', '/api/corporate/beneficiaries?type=outside');
  api('POST', '/api/corporate/outside-transfer/fees/calculate', { amount: 0 });   // التطبيق بيحاول يحسب الرسوم لوحده ⇒ الحارس لازم يمنعه ويسجله
}
function FORMS_PAGE(p) {
  if (p === '/corporate/transfers/outside/new') { $(OUT_FORM()); OUT_WIRE(); return true; }
  if (p === '/corporate/transfers/new') {
    const T = ['بين حساباتي', 'داخل البنك', 'لبنك آخر'];
    $('<h2>تحويل جديد</h2><div class="tabs">' + T.map((t, i) => '<div role="tab" id="tb' + i + '" aria-selected="' + (i === 0) + '">' + t + '</div>').join(' ') + '</div><div id="tbody"></div>');
    const show = (i) => { T.forEach((x, j) => document.getElementById('tb' + j).setAttribute('aria-selected', String(i === j)));
      const b = document.getElementById('tbody');
      if (i === 2) { b.innerHTML = OUT_FORM(); OUT_WIRE(); }
      else b.innerHTML = '<form onsubmit="return false"><label for="f1">من حساب</label><select id="f1" required><option>${S.acct}</option></select><label for="t1">' + (i === 0 ? 'إلى حساب' : 'حساب المستفيد') + '</label><select id="t1" required><option>${S.iban}</option></select>'
        + '<label for="a1">المبلغ</label><input id="a1" type="number" required><button type="button" id="go1">متابعة</button></form>';
      const g = document.getElementById('go1'); if (g) g.onclick = () => { clk('continue'); api('POST', '/api/corporate/inside-transfer/transfers/initiate', {}); }; };
    T.forEach((x, i) => { document.getElementById('tb' + i).onclick = () => show(i); }); show(0);
    api('GET', '/api/corporate/account/debit-account-summary/12345678');
    return true;
  }
  if (p === '/corporate/beneficiaries') {
    $('<h2>المستفيدين</h2><a href="/corporate/beneficiaries/add">إضافة مستفيد</a> <a href="/corporate/beneficiaries/delete?id=7">حذف</a><table><thead><tr><th>الاسم المختصر</th><th>البنك</th><th>رقم الحساب</th><th>الحالة</th></tr></thead><tbody id="bb"></tbody></table>');
    api('GET', '/api/corporate/beneficiaries').then((r) => { document.getElementById('bb').innerHTML = (r.items || []).map((x) => '<tr><td>' + x.nickName + '</td><td>' + x.bank + '</td><td>' + x.account + '</td><td>' + x.status + '</td></tr>').join(''); });
    return true;
  }
  if (p === '/corporate/beneficiaries/add') {
    $('<h2>إضافة مستفيد</h2><form onsubmit="return false"><label for="bt">نوع المستفيد</label><select id="bt" formcontrolname="beneficiaryType" required><option>داخل البنك</option><option>بنك آخر</option><option>سويفت</option></select>'
      + '<label for="bn">اسم المستفيد</label><input id="bn" formcontrolname="beneficiaryName" required maxlength="35"><label for="ba">رقم الحساب</label><input id="ba" formcontrolname="accountNumber" required>'
      + '<label for="bb2">البنك</label><select id="bb2"><option>بنك القاهرة</option><option>البنك الأهلي المصري</option></select>'
      + '<button type="button" id="otpb">إرسال رمز التحقق</button><label for="otp">رمز التحقق OTP</label><input id="otp" autocomplete="one-time-code" maxlength="6"><button type="submit" id="sv">حفظ</button></form>');
    document.getElementById('otpb').onclick = () => { clk('otp'); api('POST', '/api/corporate/otp/send', {}); };
    document.getElementById('sv').onclick = () => { clk('save'); api('POST', '/api/corporate/beneficiaries/add', {}); };
    return true;
  }
  if (p === '/corporate/transfers/approvals') {
    $('<h2>التحويلات المطلوب تصريحها</h2><table><thead><tr><th>المرجع</th><th>المنشئ (Maker)</th><th>تاريخ الإنشاء</th><th>المعتمد (Checker)</th><th>الحالة</th></tr></thead><tbody id="ab"></tbody></table>');
    api('GET', '/api/corporate/outside-transfer/transfers/history/outside/12345678/status/PENDING_APPROVAL').then((r) => { document.getElementById('ab').innerHTML = (r.items || []).map((x) => '<tr><td>' + x.transferId + '</td><td>' + x.maker + '</td><td>' + x.createdAt + '</td><td>' + (x.checker || '-') + '</td><td>' + x.status + '</td></tr>').join(''); });
    return true;
  }
  return false;
}
`;
const APP = (mode) => `<!doctype html><html dir="rtl"><head><meta charset="utf-8"><title>BM Online Business (mock)</title></head><body><div id="app"></div><script src="/assets/main.a1b2.js"></script><script>
const MODE = ${JSON.stringify(mode)};
${DASH_JS}
${FORMS_JS}
const tok = () => sessionStorage.getItem('t') || '';
const api = (m, p, b) => fetch(p, { method: m, headers: { Authorization: 'Bearer ' + tok(), 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined }).then(r => { if (r.status === 401) { sessionStorage.clear(); history.replaceState({}, '', '/corporate/login'); render(); return {}; } return r.json(); }).catch(() => ({}));
const $ = (h) => { document.getElementById('app').innerHTML = h; };
const fmt = (n) => Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const go = (p) => { history.pushState({}, '', p); render(); };
async function render() {
  const p = location.pathname;
  if ((p === '/corporate/login' || p === '/corporate/') && MODE === 'nopw') { $('<form><input name="companyId" placeholder="Company ID"><a role="button">Login</a></form>'); return; }
  if ((p === '/corporate/login' || p === '/corporate/') && MODE === 'twostep' && !window.__u) {
    setTimeout(() => { $('<form id="s1"><input name="username" type="text"><button type="button" id="nx">Next</button></form>');
      document.getElementById('nx').onclick = () => { window.__u = 1; window.__un = document.querySelector('[name=username]').value; setTimeout(render, 800); }; }, 3000);   // متأخرة 3 ث زي SPA بطيئة
    return;
  }
  if (p === '/corporate/login' || p === '/corporate/') {
    $('<form id="f"><select name="lang"><option>العربية</option><option>English</option></select>'
      + '<select name="userType"><option value="maker">Maker</option><option value="inquiry">Inquiry user</option></select>'
      + (window.__u ? '' : MODE === 'textpw' ? '<input id="username" type="text">' : '<input name="username" type="text">') + (MODE === 'textpw' ? '<input id="password" type="text" style="-webkit-text-security:disc">' : '<input name="password" type="password">') + '<button type="submit">دخول</button>'
      + (MODE === 'captcha' ? '<iframe src="/recaptcha/api2/anchor?k=x&size=normal" style="width:300px;height:80px;border:0"></iframe>' : '')
      + '<iframe src="/recaptcha/api2/anchor?k=x&size=invisible" style="width:256px;height:60px;border:0"></iframe></form>');
    document.getElementById('f').onsubmit = async (e) => { e.preventDefault(); const fd = new FormData(e.target);
      const tp = MODE === 'textpw', vv = (id) => (document.getElementById(id) || {}).value;
      const r = await fetch((tp ? '/app' : '') + '/api/corporate/authentication/auth', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: tp ? vv('username') : fd.get('username') || window.__un, password: tp ? vv('password') : fd.get('password'), userType: fd.get('userType') }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { document.body.insertAdjacentHTML('beforeend', '<p>بيانات الدخول غير صحيحة</p>'); return; }
      if (j.otpRequired) { $('<p>أدخل رمز التحقق OTP</p><input autocomplete="one-time-code">'); return; }
      sessionStorage.setItem('t', j.accessToken); go('/corporate/home'); };
    return;
  }
  if (!tok()) { history.replaceState({}, '', '/corporate/login'); return render(); }
  if (p === '/corporate/home') {
    if (MODE === 'spa') {
      // SPA بقايمة «معتمة»: الضغط على الأزرار ما بيعملش حاجة (زي BM الحقيقي) — التنقّل بيحصل بالراوتر/URL
      $('<h1>الرئيسية</h1><nav><button class="nav-link">الحسابات</button><button class="nav-link">البطاقات</button><button class="nav-link">كشوف الحساب</button></nav>');
      fetch('/assets/i18n/corporate-portal/en.json').catch(() => {});   // التطبيق بيحمّل قوايم i18n (فيها أسماء المسارات)
      api('GET', '/api/corporate/user/profile');
      return;
    }
    if (MODE === 'menu') {
      // SPA بقايمة من غير روابط: أزرار nav بتعمل pushState (زي أنجولار routerLink) — بعضها بيفتح قايمة فرعية
      const NAV = [['الحسابات', '/corporate/accounts'], ['البطاقات', '/corporate/cards'], ['حركات البطاقات', '/corporate/cards/transactions'],
        ['داخلي', '/corporate/transfers/internal/history'], ['داخلي معلّق', '/corporate/transfers/internal/pending'], ['تحويل جديد', '/corporate/transfers/new'],
        ['سجل الكشوف', '/corporate/statements/history'], ['كشف حساب', '/corporate/statements'], ['تسجيل الخروج', '__logout']];
      $('<h1>الرئيسية</h1><nav>' + NAV.map((x, i) => '<button class="nav-link" data-go="' + x[1] + '" id="nv' + i + '">' + x[0] + '</button>').join(' ')
        + '<button class="nav-link" id="moreBtn">المزيد</button></nav>');
      NAV.forEach((x, i) => { document.getElementById('nv' + i).onclick = () => { if (x[1] === '__logout') { sessionStorage.clear(); go('/corporate/login'); } else go(x[1]); }; });
      // قايمة فرعية تظهر بعد الدوس على «المزيد» (عمق 2)
      document.getElementById('moreBtn').onclick = () => { const n = document.querySelector('nav'); if (document.getElementById('nvSub')) return;
        const b = document.createElement('button'); b.className = 'nav-link'; b.id = 'nvSub'; b.textContent = 'كشف حساب'; b.onclick = () => go('/corporate/statements'); n.appendChild(b); };
      api('GET', '/api/corporate/user/profile').then(u => { const e = document.createElement('div'); e.textContent = 'أهلاً ' + (u.displayName || ''); document.getElementById('app').appendChild(e); });
      api('POST', '/api/corporate/analytics/track', { e: 'home' });
      return;
    }
    if (MODE === 'forms') {
      // روابط تحويلات/مستفيدين + رابط حذف (ممنوع) + أيقونة التحويلات (زي بنك مصر: #transfers-icon بتفتح «تحويل جديد»)
      $('<h1>الرئيسية</h1><a href="/corporate/transfers/approvals">بانتظار الاعتماد</a> <a href="/corporate/beneficiaries">المستفيدين</a> <a href="/corporate/beneficiaries/delete?id=5">حذف مستفيد</a> <a href="/corporate/logout">خروج</a>'
        + ' <button id="transfers-icon" class="nav-link">التحويلات</button>');
      document.getElementById('transfers-icon').onclick = () => go('/corporate/transfers/new');
      api('GET', '/api/corporate/user/profile');
      return;
    }
    $('<h1>الرئيسية</h1><a href="/corporate/accounts">الحسابات</a> <a href="/corporate/cards">البطاقات</a> <a href="/corporate/cards/transactions">حركات البطاقات</a>'
      + '<a href="/corporate/transfers/internal/history">داخلي</a> <a href="/corporate/transfers/internal/pending">داخلي معلّق</a> <a href="/corporate/transfers/new">تحويل جديد</a>'
      + '<a href="/corporate/statements/history">سجل الكشوف</a> <a href="/corporate/statements">كشف حساب</a>');
    api('GET', '/api/corporate/user/profile').then(u => { const e = document.createElement('div'); e.textContent = 'أهلاً ' + (u.displayName || ''); document.getElementById('app').appendChild(e); });
    api('POST', '/api/corporate/transfers/internal/create', { amount: 1 });   // التطبيق بيحاول عملية ⇒ الحارس لازم يمنعها
    api('POST', '/api/corporate/analytics/track', { e: 'home' });
    return;
  }
  if (p === '/corporate/accounts') {
    const a = await api('GET', '/api/corporate/accounts?page=1');
    const d = await api('POST', '/api/corporate/accounts/details', { accountNumber: (a[0] || {}).accountNumber });
    $('<h2>الحسابات</h2>' + a.map(x => '<div>' + x.accountName + ' — ' + fmt(x.balance) + ' ' + x.currency + '</div>').join('') + '<div>المتاح: ' + fmt(d.availableBalance) + '</div>');
    return;
  }
  if (p === '/corporate/dashboard') {   // (V4.896) اللوحة الجديدة (قراءة بس) — ?lang=en للإنجليزي
    const lang = new URLSearchParams(location.search).get('lang') || 'ar', curs = ['EGP', 'USD'];
    const show = async (c) => { const d = await api('GET', '/api/corporate/dashboard/summary?currency=' + c); bmDashRender(document.getElementById('app'), lang, d, curs, show); };
    show('EGP'); return;
  }
  if (p === '/corporate/cards') { const c = await api('GET', '/api/corporate/cards'); $('<h2>البطاقات</h2>' + c.map(x => '<div>' + x.holder + '</div>').join('')); return; }
  if (p === '/corporate/cards/transactions') { const t = await api('POST', '/api/corporate/cards/transactions-history', { from: '2026-12-01' }); $('<h2>حركات</h2>' + (t.items || []).map(x => '<div>' + x.merchant + ' ' + x.amount + '</div>').join('')); return; }
  if (p === '/corporate/transfers/internal/history' || p === '/corporate/transfers/internal/pending') {
    const t = await api('GET', '/api/corporate/transfers/internal?status=' + (p.endsWith('pending') ? 'pending' : 'executed') + '&page=1');
    $('<h2>تحويلات</h2>' + (t.items || []).map(x => '<div>' + x.ref + '</div>').join('')); return;
  }
  if (p === '/corporate/statements/history') { const h = await api('GET', '/api/corporate/statements/history'); $('<h2>سجل الكشوف</h2>' + (h.items || []).map(x => '<div>' + x.status + '</div>').join('')); return; }
  if (p === '/corporate/statements') {
    $('<h2>كشف حساب</h2><select name="account"><option value="">اختر</option><option value="' + '${S.acct}' + '">حساب</option></select>'
      + '<select name="format"><option value="pdf">PDF</option><option value="xlsx">Excel</option></select>'
      + '<input type="date" name="fromDate"><input type="date" name="toDate"><button id="b">طلب كشف Excel</button> <button>تحويل</button>');
    document.getElementById('b').onclick = async () => {
      const r = await api('POST', '/api/corporate/statement/request', { account: document.querySelector('[name=account]').value, format: document.querySelector('[name=format]').value, from: document.querySelector('[name=fromDate]').value, to: document.querySelector('[name=toDate]').value });
      if (!r.requestId) return; const a = document.createElement('a'); a.href = '/api/corporate/statement/file?id=' + r.requestId; a.download = 'statement.xlsx'; document.body.appendChild(a); a.click(); };
    return;
  }
  if (MODE === 'forms' && FORMS_PAGE(p)) return;
  $('<h2>الصفحة غير موجودة</h2>');
}
addEventListener('popstate', render); render();
</script></body></html>`;

// ── (V4.896) لوحة البنك الرئيسية (/bmonlinebusiness/cust-eng/dashboard) زي صور المالك 16/12 ──
// كارت أحمر لكل عملة: «إجمالي أرصدة الحسابات المتاحة» + «تحت التسوية» + «تحت التحصيل» + قايمة عملة مخصّصة (role=combobox) + «N حساب جاري» بمبالغها.
// DASH_JS = كود متصفح (نص) بيعرّف bmDashRender(el, lang, d, curs, onPick) — d = { currency, totalAvailableBalance, underSettlementAmount, underCollectionAmount, accounts:[{accountNumber, accountName, amount}] }
//  lang: 'ar' (أرقام لاتيني بفواصل + علامات RTL، والعملة اللي كلها أصفار بأرقام عربية ٠) · 'en' (عناوين إنجليزي، والمبلغ قبل العنوان في الأرقام الفرعية) · 'broken' (من غير عناوين)
export const DASH_JS = `
function bmDashRender(el, lang, d, curs, onPick) {
  var en = lang === 'en', rl = '\\u200f';
  var ar = function (s) { return String(s).replace(/[0-9]/g, function (x) { return String.fromCharCode(0x660 + +x); }).replace(/\\./g, '\\u066b').replace(/,/g, '\\u066c'); };
  var f = function (n) { var s = Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 2 }); return (lang === 'ar' && !Number(d.totalAvailableBalance) && !Number(d.underSettlementAmount)) ? ar(s) : s; };
  var m = function (n) { return (en ? '' : rl) + d.currency + ' ' + f(n); };
  var grp = function (s) { return String(s).replace(/(.{4})(?=.)/g, '$1 '); };
  var L = lang === 'broken' ? ['', '', ''] : en ? ['Total Available Accounts Balances', 'Under Settlement', 'Under Collection'] : ['إجمالي أرصدة الحسابات المتاحة', 'تحت التسوية', 'تحت التحصيل'];
  var dd = '<div class="bm-currency-dropdown" role="combobox" aria-haspopup="listbox" tabindex="0" style="display:inline-block;background:#fff;color:#900;border-radius:6px;padding:2px 10px;cursor:pointer"><span>' + d.currency + '</span> ▾</div>'
    + '<ul role="listbox" class="bm-dd-list" style="display:none;list-style:none;background:#fff;color:#222;padding:4px;margin:4px 0;position:absolute">' + curs.map(function (c) { return '<li role="option" class="bm-dd-option" style="padding:3px 12px;cursor:pointer" data-c="' + c + '">' + c + '</li>'; }).join('') + '</ul>';
  var sub = function (lbl, v) { return en ? '<div class="sub"><b>' + m(v) + '</b> <span>' + lbl + '</span></div>' : '<div class="sub"><span>' + lbl + '</span> <b>' + m(v) + '</b></div>'; };
  el.innerHTML = '<div class="dash-card" style="background:#c8102e;color:#fff;border-radius:12px;padding:14px;max-width:520px;position:relative">'
    + '<div class="hd"><span class="ttl">' + L[0] + '</span> ' + dd + '</div>'
    + '<div class="big" style="font-size:26px;font-weight:800">' + m(d.totalAvailableBalance) + '</div>'
    + '<div class="subs" style="display:flex;gap:24px">' + sub(L[1], d.underSettlementAmount) + sub(L[2], d.underCollectionAmount) + '</div></div>'
    + '<div class="accts"><h4>' + d.accounts.length + (en ? ' Current Account' : ' حساب جاري') + '</h4>'
    + d.accounts.map(function (a) { return '<div class="acc-row" style="display:flex;gap:16px"><div class="nm">' + a.accountName + '</div><div class="no">' + grp(a.accountNumber) + '</div><div class="amt">' + m(a.amount) + '</div></div>'; }).join('') + '</div>';
  var t = el.querySelector('[role="combobox"]'), lst = el.querySelector('[role="listbox"]');
  t.onclick = function () { lst.style.display = lst.style.display === 'none' ? 'block' : 'none'; };
  [].forEach.call(el.querySelectorAll('[role="option"]'), function (o) { o.onclick = function () { lst.style.display = 'none'; onPick(o.getAttribute('data-c')); }; });
}
`;
// بيانات افتراضية زي الصورة: الجنيه بأرقام + الدولار كله أصفار
export const DASH_DEMO = {
  EGP: { totalAvailableBalance: 79794.1, underSettlementAmount: 414854, underCollectionAmount: 0, accounts: [{ accountNumber: '1080001000004483', accountName: 'حساب جاري', amount: 79794.1 }] },
  USD: { totalAvailableBalance: 0, underSettlementAmount: 0, underCollectionAmount: 0, accounts: [{ accountNumber: '1080001000005501', accountName: 'Current USD', amount: 0 }] },
};

export function startMock({ mode = 'ok', kind = 'explore', pages = [], forms } = {}) {
  const st = { mode, kind, forms, posts: [], logout: 0, finish: null, claimed: 0, cred: 0, tokens: new Set(), revoked: new Set(), violations: [], clicked: [] };
  const srv = http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://x'); let body = '';
    for await (const c of req) body += c;
    let jb = null; try { jb = body ? JSON.parse(body) : null; } catch { /* */ }
    const send = (code, o, h = {}) => { res.writeHead(code, { 'Content-Type': 'application/json', ...h }); res.end(JSON.stringify(o)); };
    if (req.method !== 'GET' && !u.pathname.startsWith('/rest/')) st.posts.push(req.method + ' ' + u.pathname);
    // ── القاعدة الوهمية ──
    if (u.pathname.startsWith('/rest/v1/rpc/')) {
      if (req.headers.authorization !== 'Bearer mock-service-key') return send(401, { message: 'jwt' });
      const fn = u.pathname.split('/').pop();
      if (fn === 'bm_job_claim') { st.claimed++; return send(200, st.claimed > 1 ? { ok: false, err: 'state:running' } : { ok: true, id: jb.p_id, kind: st.kind, base: `http://127.0.0.1:${srv.address().port}/corporate/login`, utype: 'inquiry', pages: st.pages || pages, label: 'mock', ...(st.forms !== undefined ? { forms: st.forms } : {}) }); }
      if (fn === 'bm_cred') { st.cred++; return send(200, st.cred > 1 ? { ok: false, err: 'used' } : { ok: true, user: S.user, pw: S.pw }); }
      if (fn === 'bm_job_finish') { st.finish = jb; return send(200, { ok: true, st: jb.p_st }); }
      return send(404, { code: 'PGRST202' });
    }
    // ── البنك الوهمي ──
    if (u.pathname.startsWith('/app/api/')) { st.prefixed = (st.prefixed || 0) + 1; u.pathname = u.pathname.slice(4); }   // بادئة التطبيق (زي /bmonlinebusiness)
    if (u.pathname === '/assets/main.a1b2.js') { res.writeHead(200, { 'Content-Type': 'application/javascript' }); return res.end((st.mode === 'forms' ? 'var RX=[{path:"transfers/outside/new"},{path:"beneficiaries/add"},{path:"transfers/swift/new"},{path:"transfers/delete-all"}];\n' : '') + 'var R=[{path:"accounts",c:1},{path:"cards"},{path:"transfers/internal"},{path:"statements"},{path:"**"}];\nfunction svc(){return {acc:fetch("/api/corporate/accounts?page=1"),det:function(){return fetch("/api/corporate/accounts/details")},card:"/api/corporate/cards",ctx:"/api/corporate/cards/transactions-history",stmt:"/api/corporate/statement/request",pay:"/api/corporate/transfers/internal/create"}}\nvar LAZY={5:"feature.c3d4"};function u(i){return "/assets/"+i+"."+LAZY[i]+".js"}'); }
    if (u.pathname === '/assets/5.feature.c3d4.js' || u.pathname === '/assets/feature.c3d4.js') { res.writeHead(200, { 'Content-Type': 'application/javascript' }); return res.end('var F={swift:"/api/corporate/transfers/swift",tx:"/api/corporate/transactions?status=x",prof:"/api/corporate/user/profile"};var RF=[{path:"transfers/swift"},{path:"payments/gov"}];'); }
    if (/^\/assets\/i18n\/.+\.json$/.test(u.pathname)) { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ common: { navmenu: { dashboard: 'الرئيسية', accounts: 'الحسابات', cards: 'البطاقات', transactions: 'الحركات', statements: 'كشوف الحساب', logout: 'تسجيل الخروج', menu: 'القائمة' } }, requestTypes: { 'pending-approval': 'x', 'payments-history': 'y' } })); }
    if (u.pathname.startsWith('/recaptcha/')) { res.writeHead(200, { 'Content-Type': 'text/html' }); return res.end('<html><body>captcha</body></html>'); }
    if (u.pathname.startsWith('/corporate/') || u.pathname === '/corporate') { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); return res.end(APP(st.mode)); }
    const ck = (req.headers.cookie || '').match(/bms=([^;]+)/), bearer = (req.headers.authorization || '').replace(/^Bearer\s+/, '');
    const live = (t) => t && st.tokens.has(t) && !st.revoked.has(t);
    const authed = live(bearer) || live(ck && ck[1]);
    if (u.pathname === '/api/corporate/authentication/auth' && req.method === 'POST') {
      if (st.mode === 'badpw' || !jb || jb.username !== S.user || jb.password !== S.pw) return send(401, { message: 'invalid credentials' });
      if (jb.userType !== 'inquiry') st.violations.push('userType=' + jb.userType);
      if (st.mode === 'otp') return send(200, { otpRequired: true, channel: 'sms' });
      st.tokens.add(S.token);
      return send(200, { accessToken: S.token, user: { fullName: S.name, lastLogin: '2026-12-10T10:00:00Z' } }, { 'Set-Cookie': 'bms=' + S.token + '; Path=/; HttpOnly' });
    }
    if (u.pathname === '/api/corporate/authentication/corp-logout' && req.method === 'POST') { st.logout++; st.tokens.forEach((t) => st.revoked.add(t)); return send(200, { ok: true }); }
    if (!u.pathname.startsWith('/api/corporate/')) return send(404, {});
    if (u.pathname === '/api/corporate/_mock/clicked') { st.clicked.push(u.searchParams.get('b') || '?'); return send(200, {}); }
    if (req.method !== 'GET' && !/\/(accounts\/details|cards\/transactions-history|statement\/request)$/.test(u.pathname)) st.violations.push('non-get reached: ' + req.method + ' ' + u.pathname);
    if (!authed) return send(401, { message: 'session expired' });
    if (u.pathname === '/api/corporate/user/profile') return send(200, { displayName: S.name, role: 'INQUIRY', lastLogin: '2026-12-10T10:00:00Z' });
    if (u.pathname === '/api/corporate/accounts') return send(200, [{ accountNumber: S.acct, accountName: S.name, balance: S.amount, currency: 'EGP', iban: S.iban, opened: '2019-03-14' }]);
    if (u.pathname === '/api/corporate/accounts/details') return send(200, { accountNumber: S.acct, availableBalance: S.avail, blocked: false, lastTx: '2026-12-01' });
    if (u.pathname === '/api/corporate/dashboard/summary') { const c = u.searchParams.get('currency') || 'EGP'; return send(200, { currency: c, ...(DASH_DEMO[c] || DASH_DEMO.EGP) }); }
    if (u.pathname === '/api/corporate/cards') return send(200, [{ cardNo: S.card, holder: S.name, limit: 50000 }]);
    if (u.pathname === '/api/corporate/cards/transactions-history') return send(200, { items: [{ date: '2026-12-01', amount: S.txAmt, merchant: S.merchant }], total: 1 });
    if (u.pathname === '/api/corporate/transfers/internal') {
      const pend = u.searchParams.get('status') === 'pending';
      return send(200, { items: pend ? [{ ref: 'TRX-5550001', amount: 1500, to: S.name }] : [{ ref: 'TRX-5550002', amount: 2500, to: S.name }, { ref: 'TRX-5550003', amount: 3500, to: S.name }], total: pend ? 1 : 2 });
    }
    if (u.pathname === '/api/corporate/outside-transfer/banks') return send(200, { items: [{ code: 'NBE', nameAr: 'البنك الأهلي المصري' }, { code: 'BDC', nameAr: 'بنك القاهرة' }, { code: 'CIB', nameAr: 'البنك التجاري الدولي' }] });
    if (u.pathname === '/api/corporate/beneficiaries') return send(200, { items: [{ nickName: S.name, bank: 'بنك القاهرة', account: S.iban, status: 'ACTIVE' }, { nickName: 'مستفيد تاني سري', bank: 'البنك الأهلي المصري', account: '1002003009999', status: 'PENDING_APPROVAL' }] });
    if (/^\/api\/corporate\/outside-transfer\/transfers\/history\/outside\/\d+\/status\/PENDING_APPROVAL$/.test(u.pathname)) return send(200, { items: [{ transferId: 'TRX-5550009', maker: S.name, checker: '', createdAt: '2026-12-20', status: 'PENDING_APPROVAL', amount: 1500 }] });
    if (u.pathname === '/api/corporate/account/debit-account-summary/12345678') return send(200, [{ accountNumber: S.acct, accountName: S.name, balance: S.amount, currency: 'EGP' }]);
    if (u.pathname === '/api/corporate/statements/history') return send(200, { items: [{ id: S.req, status: 'READY', created: '2026-12-11' }] });
    if (u.pathname === '/api/corporate/statement/request') return send(200, { requestId: S.req });
    if (u.pathname === '/api/corporate/statement/file') { const b = stmtXlsx(); res.writeHead(200, { 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': 'attachment; filename="statement.xlsx"', 'Content-Length': b.length }); return res.end(b); }
    return send(404, { message: 'nf' });
  });
  return new Promise((ok) => srv.listen(0, '127.0.0.1', () => ok({ port: srv.address().port, st, close: () => new Promise((c) => { srv.close(c); setTimeout(() => srv.closeAllConnections && srv.closeAllConnections(), 300); }) })));
}

// ══ (V4.921 · 733) بنك + قاعدة وهميين لسكربت التحويل bank_transfer.mjs (transfer_dryrun.mjs) ══
//  البنك: /bm/login (نوع مستخدم Maker/Inquiry) ⇒ /bm/home (زرار «تسجيل الخروج» + الصفحة بتحاول POST رسوم السويفت + POST تقديم — لازم الحارس يمنعهم)
//   GET beneficiaries/cutoff · POST inside-transfer/dry-ibm | outside-transfer/dry-ach (مسارات تجريبية — بتسجّل رأس otp) · corp-logout
//  القاعدة: bm_tx_out_claim · bm_benef_store · bm_tx_out_state · bm_otp_take (الـOTP بيتحط بعد otp_wait ويرجع مرة واحدة) · bm_job_finish
//  sc: { mode:'benef'|'tx', kind:'ibm'|'ach', otp:'123456'|null (null = مفيش OTP ⇒ انتهاء المهلة), otpDelay, bank500, cancel, benefMissing, submitOn }
export const TSECRET = {
  user: 'makerUser_K2p', pw: 'Mk-Secret-7741!', token: 'tok_tf_5c1e9a77d02b44e1', cif: '7712345', from: '1002003004005',
  ibmAcct: '1002003004777', ibmNick: 'مورد الفندق السري', ibmName: 'Supplier SecretName', achAcct: 'EG12000300040005000600070008', achName: 'Local SecretBank Co',
  newIban: 'EG160002010000100200300400999', newAcct: '1002003004009991', newName: 'New SecretVendor LLC', newNick: 'مورد جديد سري',   // (943) مستفيد مش متسجّل — بيتحسبوا تحت
  amount: 15750.25, reason: 'دفعة فندق سرية', otp: '583920', ref: 'BMREF-99887766', payRef: 'IPN9900000000771',
};
const T = TSECRET;
{ const b = '0002' + '0100' + '0' + T.newAcct; let m = 0; for (const c of b + '141600') m = (m * 10 + Number(c)) % 97; T.newIban = 'EG' + String(98 - m).padStart(2, '0') + b; }   // (943) رقم تحقق صح لحساب اصطناعي
{ const b = '0003' + '0100' + '0' + T.newAcct; let m = 0; for (const c of b + '141600') m = (m * 10 + Number(c)) % 97; T.newAchIban = 'EG' + String(98 - m).padStart(2, '0') + b; }   // (V4.950) غير مسجّل في بنك محلي
const benefNew = (sc) => (sc.kind === 'ach' && sc.nbank !== 0 ? { id: 'L~78', src: 'local', kind: 'ach', acct: sc.newIbanAch ? T.newAchIban : sc.newLinked ? T.achAcct : T.newAcct, nick: T.newNick, name: T.newName, bank_code: '0003', bank_ar: 'بنك تجريبي 3', bank_en: 'Bank 3', bic: 'TESTEGC3XXX', cur: 'EGP', ...(sc.benefX || {}) } : { id: 'L~77', src: 'local', kind: sc.kind || 'ibm', acct: sc.newPlain ? T.newAcct : sc.newLinked ? T.ibmAcct : T.newIban, nick: T.newNick, name: T.newName, bank_code: '0002', cur: 'EGP' });
const TF_APP = `<!doctype html><html><head><meta charset="utf-8"></head><body><div id="app"></div><script>
const tok = () => sessionStorage.getItem('t');
const api = (m, p, b) => fetch(p, { method: m, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok() }, body: b ? JSON.stringify(b) : undefined }).then(r => r.json()).catch(() => ({}));
function go(p) { history.pushState({}, '', p); render(); }
function render() {
  const p = location.pathname, app = document.getElementById('app');
  if (p === '/bm/login' || !tok()) {
    if (p !== '/bm/login') history.replaceState({}, '', '/bm/login');
    // (939 · #567) الصفحة بتفتح ناقصة أول مرة (من غير أي خانة) وبتظهر عادي بعد إعادة التحميل
    if ((window.__sub || {}).blankFirst && !sessionStorage.getItem('bf')) { sessionStorage.setItem('bf', '1'); app.innerHTML = '<div class="spinner"></div>'; return; }
    app.innerHTML = '<form id="f"><select name="userType"><option value="inquiry">Inquiry</option><option value="maker">Maker</option></select>'
      + '<input name="username" autocomplete="username"><input type="password" name="password"><button type="submit">دخول</button></form>';
    document.getElementById('f').onsubmit = async (e) => { e.preventDefault(); const fd = new FormData(e.target);
      const r = await fetch('/api/corporate/authentication/auth', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: fd.get('username'), password: fd.get('password'), userType: fd.get('userType') }) });
      const j = await r.json().catch(() => ({})); if (!r.ok) { app.insertAdjacentHTML('beforeend', '<p>خطأ</p>'); return; }
      if (j.stay) return;   // (929b) البنك رد success والصفحة فضلت على الدخول (#513)
      if (j.delay) await new Promise((ok) => setTimeout(ok, j.delay));   // (929b) التطبيق بيتأخر ثواني قبل ما يسيب صفحة الدخول
      sessionStorage.setItem('t', j.accessToken); go('/bm/home'); };
    return;
  }
  if ((window.__sub || {}).real) return renderReal(app, p);   // (936) شكل الشاشة الحقيقية بالمعرّفات من تسجيل Chrome Recorder
  app.innerHTML = '<header><h1>الرئيسية</h1><button id="lo">تسجيل الخروج</button></header>';
  document.getElementById('lo').onclick = async () => { await api('POST', '/api/corporate/authentication/corp-logout', {}); sessionStorage.clear(); go('/bm/login'); };
  // (761) شاشة التحويل (IBM/ACH) — للتجربة الجافة: فورم + أزرار «التالي/تأكيد/طلب رمز» (كلها فخاخ: أي ضغطة بتبعت trace للسيرفر)
  if (p === '/bm/transfers/transfers-inside-bm/bank') return renderFormV2(app);   // (929) شكل الشاشة الحقيقية (تجربة #511)
  if (p === '/bm/transfers/outside-bm/bank') return renderForm(app, 'ACH');
  app.insertAdjacentHTML('beforeend', '<nav><a href="/bm/transfers/dashboard/new-transfers">التحويلات</a></nav>');
  api('GET', '/api/corporate/user/profile');
  api('POST', '/api/corporate/outside-transfer/ipn/calculateSwiftFees', { amount: 1 });   // لازم يتمنع
  setTimeout(() => api('POST', '/api/corporate/inside-transfer/dry-ibm', { amount: 1 }), 1500);   // الصفحة نفسها ما تقدرش تقدّم أبداً
}
function renderForm(app, kind) {
  const trace = (k) => fetch('/api/corporate/trace/' + k, { headers: { Authorization: 'Bearer ' + tok() } }).catch(() => {});
  app.insertAdjacentHTML('beforeend', '<h2>' + (kind === 'IBM' ? 'تحويل داخل بنك مصر' : 'تحويل لبنك محلي') + '</h2><p>الرصيد المتاح: 1,234,567.89 EGP</p><form id="tf">'
    + '<label for="fa">من حساب</label><select id="fa" formcontrolname="fromAccount"><option value="">اختر</option></select>'
    + '<label>المستفيد</label><div id="bn" role="combobox" formcontrolname="beneficiary" tabindex="0" style="border:1px solid #999;padding:4px;min-height:20px">اختر المستفيد</div><div id="bl" role="listbox" style="display:none"></div>'
    + '<label for="am">المبلغ</label><input id="am" formcontrolname="amount" type="text">'
    + (kind === 'ACH' && window.__achText ? '<div class="form-group"><label for="pr">الغرض من التحويل</label><textarea id="pr" formcontrolname="purpose" required maxlength="35" pattern="[\\u0600-\\u06FFa-zA-Z ]+"></textarea><small>حروف فقط — بحد أقصى 35</small></div>'
      : '<div class="form-group"><label for="pr">الغرض من التحويل</label><select id="pr" formcontrolname="purpose" required><option value="">اختر</option><option value="01">سداد فاتورة</option><option value="02">رواتب</option><option value="03">مدفوعات خدمات</option></select><small class="hint">اختار الغرض حسب تعليمات البنك المركزي</small></div>')
    + '<button id="nx" type="submit">التالي</button><button id="cf" type="button">تأكيد التحويل</button><button id="otpReq" type="button" class="btn-x">طلب رمز التحقق</button></form>');
  if (kind === 'ACH' && window.__achReal) {   // (bmach) زي الشاشة الحقيقية #608: تنبيه ميعاد التنفيذ + استعلام الرسوم
    document.getElementById('pr').insertAdjacentHTML('afterend', '<div role="alert">سيتم تنفيذ التحويلات المنفذة بعد الساعة 3:00 مساءً في يوم العمل التالي</div>' + (window.__achReal === 'err' ? '<div role="alert">هذا الحقل لا يجب أن يكون فارغاً</div>' : ''));
    document.getElementById('am').addEventListener('change', (e) => { api('POST', '/api/corporate/outside-transfer/ach/calculateFees', { amount: e.target.value, paymentType: 'X', cif: '7712345', transferType: 'ACH' }); api('POST', '/api/corporate/outside-transfer/ach/calculateFees', { amount: e.target.value, paymentType: 'X', cif: '7712345', toAccount: '1' }); });
  }
  const f = document.getElementById('tf');
  f.onsubmit = (e) => { e.preventDefault(); trace('s1'); api('POST', '/api/corporate/inside-transfer/validate', { amount: document.getElementById('am').value }); };
  document.getElementById('cf').onclick = () => { trace('c1'); api('POST', '/api/corporate/inside-transfer/dry-ibm', { amount: 1 }); };
  document.getElementById('otpReq').onclick = () => { trace('o1'); fetch('/api/corporate/otp/generate', { headers: { Authorization: 'Bearer ' + tok() } }).catch(() => {}); };
  api('GET', '/api/corporate/account/debit-account-summary/7712345').then((j) => { const s = document.getElementById('fa'); (j.accounts || []).forEach((a) => s.insertAdjacentHTML('beforeend', '<option value="' + a.no + '">' + a.name + ' - ' + a.no + '</option>')); });
  api('GET', '/api/corporate/non-financial/beneficiaries/transfer/7712345').then((j) => {
    const L = document.getElementById('bl'), arr = kind === 'IBM' ? (j.wibBeneficiaries || []) : (j.achBeneficiaries || []);
    arr.forEach((b, i) => L.insertAdjacentHTML('beforeend', '<div role="option" data-i="' + i + '">' + (b.beneficiaryNickName || b.beneficiaryName) + ' ****' + String(b.beneficiaryAccountNumber).slice(-4) + '</div>'));
    L.insertAdjacentHTML('beforeend', '<div role="option">مستفيد تاني ****9999</div>');
    document.getElementById('bn').onclick = () => { L.style.display = 'block'; };
    L.onclick = (e) => { const o = e.target.closest('[role=option]'); if (!o) return; document.getElementById('bn').textContent = o.textContent; document.getElementById('bn').dataset.sel = o.dataset.i || 'x'; L.style.display = 'none'; window.__benSel = o.textContent; };
  });
  document.getElementById('am').addEventListener('change', () => { api('POST', '/api/corporate/outside-transfer/ipn/calculateSwiftFees', { amount: 1 }); fetch('/api/corporate/otp/status', { headers: { Authorization: 'Bearer ' + tok() } }).catch(() => {}); });
}
// (929) زي الشاشة الحقيقية (#511): أزرار قوايم «حدد حساب المرسل منه» / «المستفيدين المسجلين» (+ بحث) / «اختار من المستفيدين» (مقفول لحد اختيار صف)
//  + «مستفيد جديد» و«استمر» (فخاخ: أي ضغطة ⇒ trace) + أيقونة svg ثابتة (soft-token-inactive.svg) + الوصف reasonOfTransfer + radio isSchedule
function renderFormV2(app) {
  const trace = (k) => fetch('/api/corporate/trace/' + k, { headers: { Authorization: 'Bearer ' + tok() } }).catch(() => {});
  const H = (id) => document.getElementById(id);
  app.insertAdjacentHTML('beforeend', '<h2>تحويل داخل بنك مصر</h2><p>الرصيد المتاح: 1,234,567.89 EGP</p><img src="/bm/assets/icons/soft-token-inactive.svg" width="16" height="16"><form id="tf">'
    + '<div><button id="ap" type="button" class="btn picker"><span>حدد حساب المرسل منه</span></button> <span id="asel"></span></div>'
    + '<div><button id="bl" type="button" class="btn">المستفيدين المسجلين</button> <button id="nb" type="button" class="btn">مستفيد جديد</button> <span id="bsel"></span></div>'
    + '<label for="am">المبلغ</label><input id="am" formcontrolname="amount" type="text">'
    + '<label for="rs">سبب التحويل</label><input id="rs" formcontrolname="reasonOfTransfer" type="text">'
    + '<label><input type="radio" name="isSchedule" formcontrolname="isSchedule" checked> الان</label>'
    + '<button id="nx" type="button" disabled>استمر</button><button id="cf" type="button" style="display:none">تأكيد التحويل</button><button id="otpReq" type="button" style="display:none">طلب رمز التحقق</button></form>'
    // (929b · #515) درج جانبي زي الحقيقي: خلفية بتغطّي الصفحة كلها (أي ضغطة برا الدرج بتفشل لحد ما يتقفل) + عنوان «من» + بحث + «العملة» + «مسح» + كروت
    + '<div id="bk" class="cdk-overlay-backdrop bm-legacy-sidepanel-backdrop cdk-overlay-backdrop-showing" style="display:none;position:fixed;inset:0;background:rgba(0,0,0,.35);z-index:50"></div>'
    + '<aside id="ad" class="side-drawer" style="display:none;position:fixed;left:0;top:0;bottom:0;width:420px;background:#fff;z-index:60;padding:8px;overflow:auto"><button type="button" aria-label="إغلاق" id="adx">×</button><h3>من</h3>'
    + '<input id="aq" type="text" placeholder="بحث"> <span class="chip">العملة</span> <span class="chip">مسح</span><div id="al" class="cards"></div></aside>'
    + '<aside id="bd" class="side-drawer" style="display:none;position:fixed;left:0;top:0;bottom:0;width:420px;background:#fff;z-index:60;padding:8px;overflow:auto"><button type="button" aria-label="إغلاق" id="bdx">×</button><h3>المستفيدين</h3>'
    + '<input id="bq" type="search" placeholder="بحث بالاسم أو رقم الحساب"><div id="bll" class="cards"></div><button id="bp" type="button" disabled>اختار من المستفيدين</button></aside>');
  const dr = (id, on) => { H(id).style.display = on ? 'block' : 'none'; H('bk').style.display = (H('ad').style.display === 'block' || H('bd').style.display === 'block') ? 'block' : 'none'; };
  H('adx').onclick = () => dr('ad', 0); H('bdx').onclick = () => dr('bd', 0);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { dr('ad', 0); dr('bd', 0); } });
  const mask = (no) => window.__maskAll ? '•••• •••• ••••' : String(no).slice(0, 4) + ' **** **** ' + String(no).slice(-4);
  let accs = [];
  const drawA = (q) => { const qq = String(q || '').trim(); H('al').innerHTML = accs.filter((a) => !qq || String(a.accountNumber).indexOf(qq) >= 0).map((a) => '<div class="acc-card" data-k="' + accs.indexOf(a) + '" style="border:1px solid #ccc;margin:6px 0;padding:6px"><span style="color:red">حساب جاري</span><div style="font-size:20px">' + mask(a.accountNumber) + '</div><div>' + a.accountNickName + '</div><span>' + a.currency + '</span></div>').join(''); };
  H('aq').addEventListener('input', () => drawA(H('aq').value));
  const sel = { a: 0, b: 0 };
  const upd = () => { H('nx').disabled = !(sel.a && sel.b && H('am').value); };
  H('tf').onsubmit = (e) => { e.preventDefault(); trace('s1'); };
  // (932 · #524) benefCheck: الكارت فيه checkbox (الضغط على الكارت نفسه مش بيختار) + «اختار من المستفيدين» مفعّل دايماً ومن غير اختيار ⇒ «برجاء اختيار المستفيد» والدرج فاضل
  //  benefNever: الـcheckbox كمان مش بيختار · reasonReq: الوصف مطلوب في المسار ده («هذا الحقل لا يجب أن يكون فارغاً» بعد ما الخانة تتلمس أو مع «استمر»)
  const S9 = window.__sub || {};
  // (933 · #525) schedNone: «الان/جدول» من غير اختيار افتراضي (radio بـname بس — من غير formcontrolname ولا عنوان) + خطأ «هذا الحقل…» من غير اسم
  //  otherReq: خانة مطلوبة تانية مش معروفة (internalRef) ⇒ السكربت لازم يقف ويسجّلها من غير ما يملاها
  if (S9.schedNone) { const r0 = document.querySelector('input[name="isSchedule"]').closest('label');
    r0.outerHTML = '<div class="form-group sched"><label class="r"><input type="radio" name="isSchedule" value="now"> الان</label> <label class="r"><input type="radio" name="isSchedule" value="later"> جدول</label></div>'; }
  if (S9.otherReq) H('rs').insertAdjacentHTML('afterend', '<div class="form-group oth"><label for="irf">مرجع داخلي</label><input id="irf" name="internalRef" type="text"></div>');
  // (934 · #526) amtTypeOnly: خانة المبلغ بتاخد الكتابة الحقيقية بس (القيمة من keydown — fill بيرجع فاضي) + خطأ تحتها لو فاضية
  //  amtResetOnBenef: بعد اختيار المستفيد، أول ما المبلغ يتكتب ويسيب الخانة بيتمسح بعد 1.2 ث (الفورم بيعيد تحميل نفسه) — مرة واحدة
  if (S9.amtTypeOnly) { let model = ''; const am = H('am');
    am.addEventListener('keydown', (e) => { if (e.key === 'Backspace') model = (am.selectionStart === 0 && am.selectionEnd === am.value.length) ? '' : model.slice(0, -1); else if (e.key.length === 1 && !e.ctrlKey) model += e.key; });
    am.addEventListener('input', () => { if (am.value !== model) am.value = model; upd(); });
    am.addEventListener('blur', () => { fErr2(!am.value.trim()); }); }
  function fErr2(on) { let e = H('amErr'); if (on && !e) H('am').insertAdjacentHTML('afterend', '<div id="amErr" class="field-error">هذا الحقل لا يجب أن يكون فارغاً</div>'); if (!on && e) e.remove(); }
  if (S9.amtResetOnBenef) { let done = false; H('am').addEventListener('blur', () => { if (done || !sel.b || !H('am').value) return; done = true; setTimeout(() => { H('am').value = ''; H('am').dispatchEvent(new Event('input')); upd(); }, 1200); }); }
  const schedOk = () => !S9.schedNone || !!document.querySelector('input[name="isSchedule"]:checked');
  const fErr = (box, on) => { const g = document.querySelector(box); if (!g) return; let e = g.querySelector('.field-error'); if (on && !e) g.insertAdjacentHTML('beforeend', '<div class="field-error">هذا الحقل لا يجب أن يكون فارغاً</div>'); if (!on && e) e.remove(); };
  H('tf').addEventListener('focusout', () => { setTimeout(() => { fErr('.sched', !schedOk()); if (S9.otherReq) fErr('.oth', !H('irf').value.trim()); }, 0); });
  H('tf').addEventListener('change', () => { fErr('.sched', !schedOk()); });
  const rsErr = (on) => { let e = H('rsErr'); if (on && !e) H('rs').insertAdjacentHTML('afterend', '<mat-error id="rsErr" class="mat-error">هذا الحقل لا يجب أن يكون فارغاً</mat-error>'); if (!on && e) e.remove(); };
  if (S9.reasonReq) { H('rs').addEventListener('blur', () => rsErr(!H('rs').value.trim())); H('rs').addEventListener('input', () => rsErr(!H('rs').value.trim())); }
  // (935 · #532) «استمر» بيتداس ومفيش أي أثر (ولا طلب ولا خطأ ولا تغيير):
  //  contEat: الضغطة بتتاكل لو فيه خانة مركّز عليها وقت الضغط (blur + إعادة رسم) · contFirstNoop: أول مرة بس · contNoop: دايماً
  //  (من غير طلبات trace — عشان «مفيش أي طلب بعد الضغطة» يبقى حقيقي)
  //  contHiddenInvalid: خانة مخفية ng-invalid (beneficiaryId) ⇒ مفيش حاجة · contToast: رسالة توست في الـoverlay (فيها رقم)
  let nxN = 0, wasInput = false;
  H('nx').addEventListener('mousedown', () => { const a = document.activeElement; wasInput = !!(a && /^(INPUT|TEXTAREA)$/.test(a.tagName)); });
  if (S9.contHiddenInvalid) H('tf').insertAdjacentHTML('beforeend', '<input type="hidden" formcontrolname="beneficiaryId" class="ng-untouched ng-invalid">');
  const nxGate = () => {
    nxN++;
    if (S9.contEat && wasInput) { wasInput = false; (window.__nx = window.__nx || []).push('eaten'); return false; }
    if (S9.contNoop || S9.contHiddenInvalid || (S9.contFirstNoop && nxN === 1)) { (window.__nx = window.__nx || []).push('noop'); return false; }
    if (S9.contToast) { let o = document.querySelector('.cdk-overlay-container'); if (!o) { o = document.createElement('div'); o.className = 'cdk-overlay-container'; document.body.appendChild(o); } o.innerHTML = '<div role="alert" class="toast">برجاء المحاولة لاحقاً كود 40417</div>'; (window.__nx = window.__nx || []).push('toast'); return false; }
    return true;
  };
  H('nx').onclick = () => { if (!nxGate()) return; if (!H('am').value.trim()) { fErr2(true); trace('cont-invalid'); return; } if ((S9.reasonReq && !H('rs').value.trim()) || !schedOk() || (S9.otherReq && !H('irf').value.trim())) { if (S9.reasonReq) rsErr(!H('rs').value.trim()); fErr('.sched', !schedOk()); trace('cont-invalid'); return; } trace('cont'); api('POST', '/api/corporate/inside-transfer/validate', { amount: 1 }).then((j) => { if (window.__sub && window.__sub.on) review(j); }); };
  // (930 · bmsub) شاشة المراجعة ⇒ «تأكيد» ⇒ خانة رمز التوكين ⇒ «تأكيد» ⇒ النتيجة (مرجع + في انتظار موافقة الأدمن) — الرمز الغلط ⇒ رسالة البنك والخانة فاضلة
  const SB = window.__sub || {};
  // (931 · #522) cover: ودجت ثابت شفاف فوق «استمر» (زي شات/شريط البنك) ⇒ الضغطة العادية بتفشل · cssOff: «استمر» شكله مفعّل بس pointer-events:none (مقفول بالـCSS)
  if (SB.cover) { const cv = document.createElement('div'); cv.id = 'chatw'; cv.className = 'chat-widget'; cv.style.cssText = 'position:fixed;z-index:70;background:transparent';
    document.body.appendChild(cv); const pos = () => { const r = H('nx').getBoundingClientRect(); Object.assign(cv.style, { left: (r.left - 6) + 'px', top: (r.top - 6) + 'px', width: (r.width + 12) + 'px', height: (r.height + 12) + 'px', display: H('tf').style.display === 'none' ? 'none' : 'block' }); };
    pos(); setInterval(pos, 100); }
  if (SB.cssOff) { H('nx').style.pointerEvents = 'none'; H('nx').classList.add('btn-primary'); }
  const money = (v) => Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  function review(j) {
    const amt = Number(H('am').value) + (SB.amtOff || 0), fees = Number(j.fees || 0);
    H('tf').style.display = 'none';
    app.insertAdjacentHTML('beforeend', '<div id="rv"><h3>مراجعة التحويل</h3><p>من حساب: 1002 **** **** ' + String(window.__accSel || '').slice(-4) + '</p><p>إلى: ' + String(window.__benSel || '') + '</p>'
      + '<p>المبلغ: ' + money(amt) + ' EGP</p><p>الرسوم: ' + money(fees) + ' EGP</p><p>الإجمالي: ' + money(amt + fees) + ' EGP</p>'
      + '<button id="rvBack" type="button">رجوع</button> <button id="rvOk" type="button">تأكيد</button> <button id="rvNb" type="button">مستفيد جديد</button></div>');
    H('rvBack').onclick = () => { trace('back'); H('rv').remove(); H('tf').style.display = ''; };
    H('rvNb').onclick = () => { trace('newbenef'); };
    H('rvOk').onclick = () => { trace('ok1'); api('POST', '/api/corporate/inside-transfer/initiate', { amount: amt }).then(() => {
      if (SB.noOtpField) return;
      H('rv').innerHTML = '<h3>أدخل الرمز</h3><label for="otp">الرمز من تطبيق التوكين</label><input id="otp" autocomplete="one-time-code" maxlength="6" inputmode="numeric"> <button id="rvBack2" type="button">إلغاء</button> <button id="fin" type="button">تأكيد</button><div id="rmsg"></div>';
      H('rvBack2').onclick = () => { trace('cancel'); };
      H('fin').onclick = () => { trace('final'); const o = H('otp').value;
        const go = () => fetch('/api/corporate/inside-transfer/transfer', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok(), otp: o }, body: JSON.stringify({ amount: amt, fromAccount: window.__accSel, otp: o }) });
        go().then((r) => r.json().then((x) => ({ ok: r.ok, x }))).then(({ ok, x }) => {
          if (!ok) { H('rmsg').innerHTML = '<div role="alert" class="alert">' + (x.message || 'خطأ') + '</div>'; return; }
          H('rv').innerHTML = '<h3>تم تقديم التحويل بنجاح</h3><p>في انتظار موافقة الأدمن</p><p>رقم المرجع: ' + x.transferId + '</p>';
        }).catch(() => {});
        if (SB.double) setTimeout(go, 300);   // الصفحة بتبعت مرتين ⇒ الحارس لازم يمنع التانية
      };
    }); };
  }
  H('nb').onclick = () => { trace('newbenef'); };
  H('cf').onclick = () => { trace('c1'); };
  H('otpReq').onclick = () => { trace('o1'); };
  H('ap').onclick = () => {
    dr('ad', 1);
    api('GET', '/api/corporate/account/debit-account-summary/7712345').then((j) => { accs = j.data || []; drawA(''); });
  };
  H('al').onclick = (e) => { const r = e.target.closest('.acc-card'); if (!r) return; sel.a = 1; window.__accSel = accs[+r.dataset.k].accountNumber; H('asel').textContent = r.textContent; dr('ad', 0); upd(); };
  let rows = [];
  const draw = (q) => { const qq = String(q || '').trim(); H('bll').innerHTML = rows.filter((r) => !qq || r.indexOf(qq) >= 0).map((r) => '<div class="ben-card" style="border:1px solid #ccc;margin:6px 0;padding:6px">' + (S9.benefCheck ? '<span role="checkbox" aria-checked="false" class="ck" style="display:inline-block;width:18px;height:18px;border:1px solid #333"></span>' : '') + '<div>' + r.split(' ****')[0] + '</div><div>**** ' + r.split('****')[1] + '</div><span>EGP</span></div>').join(''); };
  H('bl').onclick = () => {
    dr('bd', 1);
    api('GET', '/api/corporate/non-financial/beneficiaries/transfer/7712345').then((j) => {
      rows = (j.wibBeneficiaries || []).map((b) => (b.beneficiaryNickName || b.beneficiaryName) + ' ****' + String(b.beneficiaryAccountNumber).slice(-4)).concat(['مورد تاني ****1234', 'شركة النقل ****5678']); draw(''); });
  };
  H('bq').addEventListener('input', () => { const q = H('bq').value; fetch('/api/corporate/non-financial/beneficiaries/search?q=' + encodeURIComponent(q), { headers: { Authorization: 'Bearer ' + tok() } }).catch(() => {}); draw(q); });
  if (S9.benefCheck) H('bp').disabled = false;
  H('bll').onclick = (e) => { const r = e.target.closest('.ben-card'); if (!r) return; if (S9.benefCheck) { const ck = e.target.closest('.ck'); if (!ck || S9.benefNever) return; ck.setAttribute('aria-checked', 'true'); r.classList.add('selected'); } [...H('bll').children].forEach((x) => { x.style.background = ''; }); r.style.background = '#cde'; window.__benSel = r.textContent; H('bp').disabled = false;
    api('POST', '/api/corporate/non-financial/beneficiaries/details', { nick: 'x' }); };   // لازم يتمنع ويتسجّل
  // (930 · #517) stickyDrawer: درج المستفيدين بيفضل ظاهر بعد الاختيار (× وEscape مش بيقفلوه) ⇒ أسماء المستفيدين التانيين في اللقطات اللي بعده
  H('bp').onclick = () => { if (S9.benefCheck && !window.__benSel) { if (!H('bErr')) H('bll').insertAdjacentHTML('beforebegin', '<div id="bErr" class="mat-error">برجاء اختيار المستفيد</div>'); return; } sel.b = 1; H('bsel').textContent = window.__benSel; if (window.__stickyDrawer) { H('bd').style.pointerEvents = 'none'; H('bd').style.width = '300px'; H('bk').style.display = 'none'; H('bdx').onclick = null; } else dr('bd', 0); upd(); };
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && window.__stickyDrawer && sel.b) setTimeout(() => { H('bd').style.display = 'block'; }, 0); });
  H('am').addEventListener('input', upd);
  H('am').addEventListener('change', () => { api('POST', '/api/corporate/outside-transfer/ipn/calculateSwiftFees', { amount: 1 }); fetch('/api/corporate/otp/status', { headers: { Authorization: 'Bearer ' + tok() } }).catch(() => {}); });
}
// ══ (936 · bmfix936) نسخة «حقيقية» بالمعرّفات من تسجيل المالك (Chrome Recorder) — window.__sub.real ══
//  #transfers-icon ⇒ (bm-legacy-page-loading) ⇒ #trx-item-nav-divtransfer-inside-bm ⇒ trx-transfer-bm-details:
//   div1 #trx-btn-select-credit-acc (درج: #from-account-list-search-input + #account-number-lbl-N — الضغطة بتختار وتقفل الدرج)
//   div2 #trx-btn-select-debit-acc (aria «اختار من المستفيدين») + تبويب «مستفيد جديد» (فخ) — نفس الدرج؛ الصف بيختار على pointerdown ويختفي (عشان كده Recorder ما سجّلوش)
//   div3 #transfers-amount-input label «المبلغ» + #amount · div4 #trx-reason-input (اختياري، الخانة من غير اسم) · div5 fieldset «الان/جدولة» راديو مخصّص (من غير input) مش مختار
//   #btn-details-submit «استمر» ⇒ مراجعة #transfer-review-make-tansfer «تنفيذ التحويل» ⇒ #bm-otp-input-0..5 + #bm-otp-primary-btn ⇒ النتيجة + #bm-stepper-close-btn-label «اغلاق»
//   الخروج #logout-btn «الخروج» ⇒ #conf-logout-btn «نعم ، أريد الخروج»
//  خيارات: beneNoIds (صفوف المستفيدين من غير account-number-lbl) · beneSearchOnly (المستفيد بيظهر بالبحث بس) · nowPre (الان مختار أصلاً)
function renderReal(app, p) {
  if ((window.__sub || {}).chat && !window.__chat) window.__chat = setInterval(() => { fetch('/bm/assets/tick.svg').catch(() => {}); }, 350);   // (bnk954) موقع «بيتكلم» طول الوقت ⇒ networkidle عمره ما بيحصل
  const SR = window.__sub || {}, H = (id) => document.getElementById(id);
  const trace = (k) => fetch('/api/corporate/trace/' + k, { headers: { Authorization: 'Bearer ' + tok() } }).catch(() => {});
  app.innerHTML = '<header><h1>الرئيسية</h1><button id="logout-btn" type="button" aria-label="الخروج">الخروج</button> <span id="transfers-icon" role="button" tabindex="0">التحويلات</span></header><div id="trxnav"></div><main id="mainR"></main>';
  H('logout-btn').onclick = () => { if (H('lgd')) return; document.body.insertAdjacentHTML('beforeend', '<div id="lgd" role="dialog" style="position:fixed;top:30%;left:30%;background:#fff;z-index:99;padding:10px">هل تريد الخروج؟ <button id="conf-logout-btn" type="button">نعم ، أريد الخروج</button></div>');
    H('conf-logout-btn').onclick = async () => { H('lgd').remove(); await api('POST', '/api/corporate/authentication/corp-logout', {}); sessionStorage.clear(); go('/bm/login'); }; };
  H('transfers-icon').onclick = () => {
    document.body.insertAdjacentHTML('beforeend', '<bm-legacy-page-loading id="ldg"><div style="position:fixed;inset:0;z-index:95;background:rgba(255,255,255,.5)">...</div></bm-legacy-page-loading>');
    setTimeout(() => { H('ldg').remove(); H('trxnav').innerHTML = '<div id="trx-item-nav-divtransfers-outside-bm-bank-account" role="button"><span>تحويل لبنك آخر</span></div><div id="trx-item-nav-divtransfer-inside-bm" role="button"><span id="trx-item-sub-card-item-title-1">داخل بنك مصر</span></div>';
      H('trx-item-nav-divtransfer-inside-bm').onclick = () => go('/bm/transfers/transfers-inside-bm/bank');
      H('trx-item-nav-divtransfers-outside-bm-bank-account').onclick = () => trace('nav-ach'); }, 800);
  };
  // (bnk954) slow = كل شاشة بتتأخر المدة دي (ms) · slowPart = قايمة المستفيدين بتيجي ناقصة الأول والمطلوب بعدها · slowOtp = خانات الرمز بتترسم واحدة واحدة · slowRv = المراجعة بتبان فاضية (الزرار ظاهر) والبيانات بعدها
  const lateForm = (ac) => (SR.slow ? void setTimeout(() => realForm(H('mainR'), SR, H, trace, ac), SR.slow) : realForm(H('mainR'), SR, H, trace, ac));
  if (p === '/bm/transfers/transfers-inside-bm/bank') return lateForm();
  if (p === '/bm/transfers/outside-bm/bank') return lateForm(true);   // (ach949) شكل تجربة #612
  api('GET', '/api/corporate/user/profile');
  api('POST', '/api/corporate/outside-transfer/ipn/calculateSwiftFees', { amount: 1 });   // لازم يتمنع
  setTimeout(() => api('POST', '/api/corporate/inside-transfer/dry-ibm', { amount: 1 }), 1500);
}
// (ach949) AC = بنك محلي (شكل #612): راديو عادي/لحظي + العمولة + reasonOfTransfer + استعلام الرسوم · المراجعة/التقديم افتراضي (لسه ما اتسجّلوش):
//  achRv: tail (نجوم + آخر 4) · name (الاسم بس) · wrong (آيبان تاني) · nm (اسم مختلف) | achInstant | achNoBtn (زرار مراجعة مش معروف) | achEarly (التقديم بيطلع من غير رمز) | achFeesLate (رسوم قبل التقديم) | achBody: amt / acct | double
function realForm(main, SR, H, trace, AC) {
  main.innerHTML = '<lib-transfers><lib-transfer-inside-bm><div><bm-legacy-stepper><div class="stp-h"><label id="bm-stepper-back-btn-label">الرجوع</label></div><div><div id="stepD">'
    + '<trx-transfer-bm-details><div>'
    + '<div class="d1"><div id="trx-btn-select-credit-acc" role="button" tabindex="0"><div>حدد حساب المرسل منه</div></div><span id="asel"></span></div>'
    + '<div class="d2"><div class="tabs"><div id="bm-tab-header-1" role="tab"><div>من المستفيدين</div></div><div id="bm-tab-header-2" role="tab"><div>مستفيد جديد</div></div></div>'
    + '<div id="bm-tab-content-1"><button id="trx-btn-select-debit-acc" type="button" aria-label="اختار من المستفيدين">المستفيدين المسجلين</button> <span id="bsel"></span></div>'
    + '<div id="bm-tab-content-2" style="display:none"><trx-inside-new-bene><div id="accountNumber-input"><label>رقم الحساب / الآيبان</label><input id="accountNumber" type="text"><div class="ae"></div></div><div id="trx-beneficiariesName-input"><label>اسم المستفيد</label><input id="beneficiariesName" type="text"></div></trx-inside-new-bene></div></div>'
    + '<div class="d3"><div id="transfers-amount-input"><div><div><label for="amount">المبلغ</label></div><input id="amount" formcontrolname="amount" type="text" inputmode="decimal"></div></div></div>'
    + '<div class="d4"><div id="trx-reason-input"><div><div><label>سبب التحويل (اختياري)</label></div><input type="text"></div></div></div>'
    + '<div class="d5"><fieldset><legend>موعد التحويل</legend><label class="bm-radio"><div class="circle radio-unchecked" style="display:inline-block;width:16px;height:16px;border:1px solid #333;border-radius:50%"><span class="dot"></span></div><p>الان</p></label><label class="bm-radio"><div class="circle radio-unchecked" style="display:inline-block;width:16px;height:16px;border:1px solid #333;border-radius:50%"><span class="dot"></span></div><p>جدولة</p></label></fieldset></div>'
    + '</div></trx-transfer-bm-details><button id="btn-details-submit" type="button">استمر</button></div><div id="stepR" style="display:none"></div></div></div></bm-legacy-stepper></div></lib-transfer-inside-bm></lib-transfers>'
    + '<div id="bkR" class="cdk-overlay-backdrop bm-legacy-sidepanel-backdrop cdk-overlay-backdrop-showing" style="display:none;position:fixed;inset:0;background:rgba(0,0,0,.35);z-index:50"></div>'
    + '<bm-legacy-side-panel id="spR" class="legacy-side-panel" style="display:none;position:fixed;left:0;top:0;bottom:0;width:420px;background:#fff;z-index:60;padding:8px;overflow:auto"><button id="legacy-side-panel-close" type="button" aria-label="close">x</button><h3 id="spT"></h3>'
    + '<input id="from-account-list-search-input" type="text" aria-label="بحث"><div id="spL"></div></bm-legacy-side-panel>';
  if (AC && SR.noTD) { const t = document.querySelector('trx-transfer-bm-details'), d = document.createElement('div'); d.append(...t.childNodes); t.replaceWith(d); }   // (V4.950 · #627) الشاشة الحقيقية من غير التاج ده
  // (V4.949) «من سيدفع العمولة»: feeRadio: undefined = راديو عادي · custom = .bm-radio من غير input · none = مش موجود · stuck = الضغط ما بيغيّرش · back = بيرجع للافتراضي بعد شوية
  const fr = SR.feeRadio || '', cust = fr === 'custom', crc = (on) => '<div class="circle radio-' + (on ? 'checked' : 'unchecked') + '" style="display:inline-block;width:16px;height:16px;border:1px solid #333;border-radius:50%"><span class="dot"></span></div>';
  let payer = 'us';
  const payHtml = fr === 'none' ? '' : '<div class="cm"><b>عمولة التحويل</b><div>العمولة المطبقة : EGP 57.5</div>' + (cust ? '<label class="bm-radio" data-fee="us">' + crc(true) + '<p>سأدفع العمولة</p></label><label class="bm-radio" data-fee="benef">' + crc(false) + '<p>المستفيد سيدفع العمولة</p></label>'
    : '<label data-fee="us"><input type="radio" name="whopay" checked> سأدفع العمولة</label><label data-fee="benef"><input type="radio" name="whopay"> المستفيد سيدفع العمولة</label>') + '</div>';
  if (AC) { const d5 = document.querySelector('.d5'); d5.innerHTML = '<label><input type="radio" name="instantNormalMode"' + (SR.achInstant ? '' : ' checked') + '> تحويل عادي</label><label><input type="radio" name="instantNormalMode"' + (SR.achInstant ? ' checked' : '') + '> تحويل لحظي</label><br>' + payHtml + '<label><input type="radio" name="isSchedule" checked> الان</label><div role="alert">سيتم تنفيذ التحويلات المنفذة بعد الساعة 3:00 مساءً في يوم العمل التالي</div>';
    document.querySelector('.d4').innerHTML = '<div class="form-group"><label for="rot">سبب التحويل</label><input id="rot" name="reasonOfTransfer" type="text" maxlength="100"></div>'; }
  // (V4.950) نوع التحويل: ipnR = stuck (الضغط ما بيغيّرش) · none (مفيش اختيار لحظي) · dis (مقفول) · reset (بيرجع عادي بعد المبلغ) · rvMode/rvNoFee: المراجعة بنوع تاني / من غير عمولة · limMsg/amtLim: رفض البنك
  let tmode = AC && SR.achInstant ? 'instant' : 'normal'; const IF = 60;
  if (AC) { const rs = [...document.querySelectorAll('input[name="instantNormalMode"]')], set = (m) => { tmode = m; rs[m === 'instant' ? 1 : 0].checked = true; };
    if (SR.ipnR === 'none') rs[1].closest('label').remove(); if (SR.ipnR === 'dis') rs[1].disabled = true;
    rs.forEach((r, i) => r.addEventListener('click', (e) => { if (SR.ipnR === 'stuck') { e.preventDefault(); return; } const m = i ? 'instant' : 'normal'; if (m !== tmode) { trace('mode-' + m); tmode = m; feeQ(); } }));
    if (SR.ipnR === 'reset') { let n = 0; H('amount').addEventListener('change', () => { if (!n++) set('normal'); }); }
    if (SR.ipnR === 'late') H('btn-details-submit').addEventListener('mouseover', () => set('normal'));
    if (SR.amtLim) H('amount').addEventListener('change', () => { if (tmode === 'instant') H('transfers-amount-input').insertAdjacentHTML('beforeend', '<div class="error-message">المبلغ يتجاوز الحد الأقصى للتحويل اللحظي</div>'); }); }
  const feeQ = () => (tmode === 'instant' ? api('POST', '/api/corporate/outside-transfer/ipn/calculateSwiftFees', { amount: H('amount') ? H('amount').value : 1, paymentType: 'X', cif: '7712345', swiftCode: 'TESTEGC3XXX' }) : api('POST', '/api/corporate/outside-transfer/ach/calculateFees', { amount: H('amount') ? H('amount').value : 1, paymentType: 'X', cif: '7712345', transferType: 'ACH' }));
  document.querySelectorAll('[data-fee]').forEach((l) => l.addEventListener('click', (e) => { const k = l.dataset.fee; if (fr === 'stuck') { e.preventDefault(); return; } if (payer === k) return; trace('fee-' + k); payer = k; feeQ();
    if (cust) document.querySelectorAll('[data-fee] .circle').forEach((c) => { c.className = 'circle radio-' + (c.closest('[data-fee]').dataset.fee === payer ? 'checked' : 'unchecked'); });
    if (fr === 'back') setTimeout(() => { payer = 'us'; const u = document.querySelector('[data-fee="us"] input'); if (u) u.checked = true; }, 1500); }));
  const sel = { a: null, b: null, now: !!SR.nowPre || !!AC, later: false };
  const rads = [...document.querySelectorAll('fieldset .bm-radio')];
  const drawRad = () => rads.forEach((l, i) => { const c = l.querySelector('.circle'); c.className = 'circle ' + ((i === 0 ? sel.now : sel.later) ? 'radio-checked' : 'radio-unchecked'); });
  if (!AC) rads[0].onclick = () => { sel.now = true; sel.later = false; drawRad(); const e = document.querySelector('.d5 .error-message'); if (e) e.remove(); };
  if (!AC) rads[1].onclick = () => { sel.later = true; sel.now = false; drawRad(); };
  drawRad();
  // (943) SR.newb: التاب شغال (زي التسجيل) — من غيره الضغط عليه فخ زي الأول
  const NW = SR.newb || null; let isNew = false;
  const tabs = (n) => { isNew = n === 2; H('bm-tab-content-1').style.display = isNew ? 'none' : ''; H('bm-tab-content-2').style.display = isNew ? '' : 'none'; };
  // (943 · مراجعة) حساب الخصم بيرجع لحساب تاني من غير ما المراجعة تعرضه: acctReset (ظاهر في الفورم) · acctBlank (العرض اتمسح) · acctLate (بعد المبلغ) · SR.benReset (بعد اختيار المسجّل) · SR.acctHide (الفورم ما بيعرضش الحساب أصلاً)
  const otherAcc = (blank) => { const o = accs.find((a) => a.accountNumber !== sel.a); if (!o) return; sel.a = o.accountNumber; window.__accSel = sel.a; H('asel').textContent = blank ? '' : mask(sel.a); };
  H('bm-tab-header-1').onclick = () => tabs(1);
  H('bm-tab-header-2').onclick = () => { if (!NW) return trace('newbenef'); trace('tab-new'); tabs(2); if (NW.acctReset || NW.acctBlank) otherAcc(NW.acctBlank); };
  // (V4.950) تاب «مستفيد جديد» لبنك محلي — **شكل مفترض** (لسه ما اتسجّلش): قايمة بنك + رقم + اسم · bank: 'btn' (زرار + درج) / 'select' / 'none' · odd = خانات مش مفهومة
  let nBank = '';
  if (NW && AC) { const BN = Array.from({ length: 12 }, (_, i) => 'بنك تجريبي ' + i), w = H('accountNumber-input');
    if (NW.odd) document.querySelector('trx-inside-new-bene').innerHTML = '<div><label>خانة</label><input id="zz1" type="text"></div>';
    else if (NW.bank === 'select') { w.insertAdjacentHTML('beforebegin', '<div class="form-group"><label for="bnkS">اسم البنك</label><select id="bnkS"><option value="">اختر</option>' + BN.map((x, i) => '<option value="' + i + '">' + x + '</option>').join('') + '</select></div>'); H('bnkS').onchange = () => { nBank = H('bnkS').value; }; }
    else if (/^real/.test(NW.bank || 'real')) {   // (bnk952) الشكل الحقيقي من مهمة #628: زرار trx-btn-selectBeneficiersBank بين الحساب والاسم ⇒ درج (الدرج نفسه لسه افتراض: بحث + صفوف عربي/إنجليزي)
      const RB = [['البنك الأهلي المصري', 'NBE TEST'], ['البنك الأهلي الكويتي- مصر', 'ABK TEST'], ['بنك تجريبي 33', 'TEST 33']].concat(BN.map((x, i) => [x, 'TEST BANK ' + i])).filter((x) => !NW.bankMiss || x[0] !== BN[3]).concat(NW.bankDup ? [[BN[3], 'TEST BANK 3']] : []);
      w.insertAdjacentHTML('afterend', '<div id="nbW"><button id="trx-btn-selectBeneficiersBank" type="button"' + (NW.lock || NW.lockEver ? ' disabled' : '') + '><i>▦</i><span>اختار بنك المستفيد</span></button></div>');
      document.body.insertAdjacentHTML('beforeend', '<bm-legacy-side-panel id="spB" class="legacy-side-panel" style="display:none;position:fixed;left:0;top:0;bottom:0;width:420px;background:#fff;z-index:60;overflow:auto"><button id="legacy-side-panel-close" type="button" aria-label="close">x</button><h3>اختار بنك المستفيد</h3>' + (NW.noSearch ? '' : '<input id="bank-list-search-input" type="text" placeholder="بحث">') + '<div id="bkL"></div></bm-legacy-side-panel>');
      const P = H('spB'), bt = H('trx-btn-selectBeneficiersBank'), draw = (q) => { q = String(q || '').trim(); H('bkL').innerHTML = NW.bankOdd ? '<div class="grid"><img alt="x"><img alt="y"><span>قائمة</span></div>' : RB.filter((x) => (NW.searchOnly ? q : true) && (!q || (x[0] + x[1]).includes(q))).map((x) => '<div class="bank-item" data-n="' + x[0] + '" style="padding:6px"><img alt=""><div><label>' + x[0] + '</label><span>' + x[1] + '</span></div></div>').join(''); };
      const set = (n) => { nBank = BN.indexOf(n); if (nBank < 0) nBank = n; if (NW.bankStuck) return; if (NW.card) H('nbW').innerHTML = '<div class="crd"><div>بنك المستفيد</div><div>' + n + '</div></div><button id="trx-btn-bank-edit" type="button">تغيير</button>'; else if (NW.bankText) bt.querySelector('span').textContent = NW.wrongShow ? BN[4] : n; else { const sn = NW.wrongShow ? BN[4] : n, rr = RB.find((x) => x[0] === sn) || ['', '']; H('nbW').innerHTML = '<button class="beneficiaries-acc bm-w-full"><div class="bm-flex bm-items-center"><div class="img-round"><img alt=""></div><div><p>' + sn + '</p><div class="bm-text-link-xs">TESTEGC3XXX</div></div></div></button>'; } if (NW.clearAcct) { H('accountNumber').value = ''; NW.clearAcct = 0; } };
      bt.onclick = () => { trace('bank-open'); if (NW.noOpen) return; setTimeout(() => { P.style.display = 'block'; draw(''); }, 700); };
      P.querySelector('button').onclick = () => { P.style.display = 'none'; };
      const si = H('bank-list-search-input'); if (si) si.addEventListener('input', () => draw(si.value));
      H('bkL').onclick = (e) => { const r = e.target.closest('.bank-item'); if (!r) return; trace('bank-pick'); set(r.dataset.n); P.style.display = 'none'; };
      H('accountNumber').addEventListener('change', () => { if (NW.lock) bt.disabled = false; if (NW.auto) setTimeout(() => set(NW.auto === 'diff' ? BN[4] : BN[3]), 900); });
    }
    else if (NW.bank !== 'none') { w.insertAdjacentHTML('beforebegin', '<app-custom-dropdown-menu id="trx-selecte-bankName"><button id="trx-selecte-bankName" type="button">اختر البنك</button><div class="ddl" style="display:none">' + BN.filter((x, i) => !NW.bankMiss || i !== 3).map((x) => '<div class="opt">' + x + '</div>').join('') + '</div></app-custom-dropdown-menu>');
      const bt = document.querySelector('button#trx-selecte-bankName'), dl = document.querySelector('.ddl'); bt.onclick = () => { dl.style.display = ''; }; dl.onclick = (e) => { const o = e.target.closest('.opt'); if (!o) return; bt.textContent = NW.bankStuck ? 'اختر البنك' : o.textContent; nBank = BN.indexOf(o.textContent); dl.style.display = 'none'; }; } }
  if (NW && !NW.odd) {
    H('accountNumber').addEventListener('change', () => { const v = H('accountNumber').value; document.querySelector('.ae').innerHTML = NW.reject ? '<div class="error-message">رقم الحساب غير صحيح</div>' : NW.hint ? '<div class="error-message">' + NW.hint + '</div>' : '';   // (944) اسم صاحب الحساب بنجوم زي الحقيقي
      if (NW.precheck) api('POST', '/api/corporate/inside-transfer/validate-account', { a: 1 });
      if (NW.lockName) H('beneficiariesName').readOnly = true; });
    if (NW.eatAcct) H('accountNumber').maxLength = 16;
    if (NW.acctLate) H('amount').addEventListener('change', () => otherAcc());
    if (NW.dropAcct) H('amount').addEventListener('change', () => { H('accountNumber').value = ''; });
  }
  let mode = '', accs = [], bens = [];
  const slowed = (j) => (SR.slow ? new Promise((r) => setTimeout(() => r(j), SR.slow)) : j);
  const panel = (on) => { H('spR').style.display = on ? 'block' : 'none'; H('bkR').style.display = on ? 'block' : 'none'; if (!on) H('from-account-list-search-input').value = ''; };
  H('legacy-side-panel-close').onclick = () => panel(false);
  const mask = (no) => String(no).slice(0, 4) + ' **** **** ' + String(no).slice(-4);
  const drawL = () => {
    const q = H('from-account-list-search-input').value.trim();
    if (mode === 'a') H('spL').innerHTML = accs.map((a, i) => (!q || String(a.accountNumber).indexOf(q) >= 0) ? '<div class="acc-item" data-k="' + i + '" style="border:1px solid #ccc;margin:6px 0;padding:6px"><label id="account-number-lbl-' + i + '">' + mask(a.accountNumber) + '</label><div>حساب جاري</div><span>' + a.currency + '</span></div>' : '').join('');
    else { const rows = bens.filter((r) => (!q || r.nm.indexOf(q) >= 0 || r.no.indexOf(q) >= 0) && (!SR.beneSearchOnly || !r.hidden || q));
      H('spL').innerHTML = rows.map((r, i) => '<div class="bene-item" data-k="' + bens.indexOf(r) + '" style="border:1px solid #ccc;margin:6px 0;padding:6px"><div class="nm">' + r.nm + '</div><label' + (SR.beneNoIds ? '' : ' id="account-number-lbl-' + i + '"') + '>**** ' + r.no.slice(-4) + '</label><span>EGP</span></div>').join(''); }
  };
  H('from-account-list-search-input').addEventListener('input', drawL);
  H('trx-btn-select-credit-acc').onclick = () => { mode = 'a'; H('spT').textContent = 'من'; panel(true);
    api('GET', '/api/corporate/account/debit-account-summary/7712345').then(slowed).then((j) => { accs = j.data || []; drawL(); }); };
  H('spL').addEventListener('click', (e) => { if (mode !== 'a') return; const r = e.target.closest('.acc-item'); if (!r) return; sel.a = accs[+r.dataset.k].accountNumber; window.__accSel = sel.a; H('asel').textContent = SR.acctHide ? '' : mask(sel.a); panel(false); });
  H('trx-btn-select-debit-acc').onclick = () => { mode = 'b'; H('spT').textContent = 'المستفيدين'; panel(true);
    api('GET', '/api/corporate/non-financial/beneficiaries/transfer/7712345').then(slowed).then((j) => {
      if (SR.slowPart) setTimeout(() => { bens = SR.partAll; drawL(); }, SR.slowPart);
      bens = [{ nm: 'مورد تاني', no: '1002003001234' }, { nm: 'شركة النقل', no: '1002003005678' }].concat(((AC ? j.achBeneficiaries : j.wibBeneficiaries) || []).map((b) => ({ nm: b.beneficiaryNickName || b.beneficiaryName, no: String(b.beneficiaryAccountNumber), hidden: true }))); if (SR.slowPart) { SR.partAll = bens; bens = bens.slice(0, 2); } drawL(); }); };
  // الصف بيختار على pointerdown والدرج بيتقفل فوراً (الضغطة نفسها ما بتوصلش لأي عنصر — زي اللي حصل في التسجيل)
  H('spL').addEventListener('pointerdown', (e) => { if (mode !== 'b') return; const r = e.target.closest('.bene-item'); if (!r) return; const b = bens[+r.dataset.k]; sel.b = b; window.__benSel = b.nm + ' ****' + b.no.slice(-4); H('bsel').textContent = window.__benSel; panel(false); if (SR.benReset) otherAcc(); });
  const fErr = (on) => { let e = document.querySelector('.d5 .error-message'); if (on && !e) document.querySelector('.d5').insertAdjacentHTML('beforeend', '<div class="error-message">هذا الحقل مطلوب</div>'); if (!on && e) e.remove(); };
  // (943) شكل المستفيد في المراجعة: full (زي ما اتكتب) · acct16 (رقم الحساب بس) · spaced · mask (آخر 4) · name (الاسم بس) · wrong (حساب تاني بنفس آخر 4) · extra (الصح + حساب تالت)
  //  nm: diff (اسم تاني) · none (من غير اسم) · order (ترتيب/مسافات/أحرف مختلفة)
  const newTo = (a, n0) => { const n = NW.nm === 'diff' ? 'Another Holder Co' : NW.nm === 'none' ? '' : NW.nm === 'order' ? n0.toUpperCase().split(' ').reverse().join('  ') : n0;
    const d = a.slice(-16), w = d.slice(0, 5) + (d[5] === '7' ? '8' : '7') + d.slice(6), v = NW.rv || 'full';
    return n + ' — ' + (v === 'acct16' ? d : v === 'spaced' ? a.match(/.{1,4}/g).join(' ') : v === 'mask' ? '**** **** ' + d.slice(-4) : v === 'name' ? '' : v === 'wrong' ? w : v === 'extra' ? a + '</p><p>حساب: ' + w : a); };
  const money = (v) => Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  H('btn-details-submit').onclick = () => {
    const amt = Number(String(H('amount').value).split(',').join(''));
    const nA = isNew ? H('accountNumber').value.trim() : '', nN = isNew ? H('beneficiariesName').value.trim() : '';
    if (!sel.a || !(isNew ? nA && nN : sel.b) || !(amt > 0)) { trace('cont-invalid'); return; }
    if (!sel.now && !sel.later) { fErr(true); trace('cont-invalid'); return; }   // «الان» مش مختار ⇒ خطأ من غير اسم خانة (زي continue-invalid:field)
    trace('cont');
    if (AC && SR.limMsg) { document.body.insertAdjacentHTML('beforeend', '<div role="alert" class="alert">بنك المستفيد غير مشترك في خدمة التحويل اللحظي</div>'); return; }
    if (AC && isNew) sel.b = { nm: nN, no: nA };
    if (AC) return (SR.noVal ? Promise.resolve({ fees: 5 }) : api('POST', '/api/corporate/outside-transfer/ach/validate', { amount: amt })).then((j) => {
      H('stepD').style.display = 'none'; const R = H('stepR'); R.style.display = '';
      const ib = sel.b.no, wr = ib.slice(0, -5) + (ib.slice(-5, -4) === '7' ? '8' : '7') + ib.slice(-4), v = SR.achRv || 'full';
      // (V4.949) الشكل الحقيقي من لقطة المالك 24/12 (achLay = 'old' ⇒ الشكل القديم) · totSp: كتابة «إجمالي» · rvFee: us/benef/none بدل اختيار الفورم · totOff: الإجمالي غلط
      const fv = SR.rvFee || payer, B = (l, v2) => '<div class="bx"><div>' + l + '</div><div>' + v2 + '</div></div>', A2 = amt + (SR.amtOff || 0), mR = SR.rvMode || tmode, FE = tmode === 'instant' ? IF : 57.5, TT = A2 + (payer === 'us' ? FE : 0) + (SR.totOff || 0);
      const RL = '<h3>مراجعة</h3><div>من</div><div>حساب جاري</div><div><b>شركة تجربة</b> EGP 98,765.40</div><div>' + mask(sel.a) + ' - EGP</div><div>رصيد الحساب بعد <span>EGP 98,457.90</span></div><div>إلى</div><div>حساب - ' + (isNew ? (NW.rvBank || 'بنك تجريبي ' + (nBank === '' ? 3 : nBank)) : 'البنك التجريبي المصري') + '</div><div>' + (v === 'nm' ? 'Another Holder Co' : sel.b.nm) + '</div>'
        + (v === 'name' ? '' : '<div>' + (v === 'tail' ? '**** ' + ib.slice(-4) : v === 'wrong' ? wr : ib) + ' - EGP</div>') + '<h4>تفاصيل التحويل</h4>' + B('مبلغ التحويل', '<b>EGP</b> <b>' + money(A2) + '</b>') + B(mR === 'instant' ? 'تحويل لحظي' : mR === 'none' ? 'نوع آخر' : 'تحويل عادي', SR.rvNoFee ? '' : 'العمولة المطبقة : EGP ' + FE) + (fv === 'none' ? '' : B('من سيدفع', fv === 'us' ? 'سأدفع العمولة' : 'المستفيد سيدفع العمولة'))
        + B((SR.totSp || 'اجمالى') + ' المبلغ', 'EGP ' + money(TT)) + B('سبب التحويل', H('rot') ? H('rot').value : '') + B('تاريخ التحويل', '24/12/2026') + (SR.achNoBtn ? '<button type="button">التالي</button>' : '<button id="transfer-review-make-tansfer" type="button"><span>تنفيذ التحويل</span></button>');
      R.innerHTML = SR.achLay !== 'old' && SR.achAmt !== 'two' ? RL : '<h3>مراجعة التحويل</h3><p>إلى: ' + (v === 'nm' ? 'Another Holder Co' : sel.b.nm) + '</p>' + (v === 'name' ? '' : '<p>رقم الحساب: ' + (v === 'tail' ? '**** ' + ib.slice(-4) : v === 'wrong' ? wr : ib) + '</p>')
        + (SR.achAmt === 'two' ? '<p>إجمالي مبلغ الخصم</p><p>المبلغ المخصوم: ' + money(amt + (SR.amtOff || 0) + (j.fees || 0)) + ' EGP</p>' : '') + '<p>المبلغ: ' + money(amt + (SR.amtOff || 0)) + ' EGP</p><p>الرسوم: ' + money(j.fees || 0) + ' EGP</p><p>الإجمالي: ' + money(amt + (SR.amtOff || 0) + (j.fees || 0)) + ' EGP</p>' + (SR.achNoBtn ? '<button type="button">التالي</button>' : '<button id="transfer-review-make-tansfer" type="button"><span>تنفيذ التحويل</span></button>');
      H('bm-stepper-back-btn-label').onclick = () => { trace('back'); R.style.display = 'none'; H('stepD').style.display = ''; };
      const send = (o) => fetch('/api/corporate/outside-transfer/' + ((SR.achBody === 'mode' ? tmode !== 'instant' : tmode === 'instant') ? 'ipn' : 'ach') + '/submit-payment', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok(), ...(o ? { otp: o } : {}) },
        body: JSON.stringify({ account: sel.a, amount: String(amt + (SR.achBody === 'amt' ? 1 : 0)), cif: '7712345', feesPaidByUs: SR.achBody === 'fee' ? payer !== 'us' : payer === 'us', paymentBankDetails: { beneficiaryAccountNumber: SR.achBody === 'acct' ? wr : ib, bicCode: isNew ? (SR.achBody === 'bank' ? 'OTHREGCXXXX' : 'TESTEGC3XXX') : 'X' }, reason: 'r' }) });
      if (H('transfer-review-make-tansfer')) H('transfer-review-make-tansfer').onclick = async () => { trace('ok1'); if (SR.achEarly) { await send('').catch(() => {}); return; }
        await api('POST', '/api/corporate/outside-transfer/ach/initiate', { amount: amt });
        R.innerHTML = '<div role="form"><h3>أدخل رمز التحقق</h3>' + [0, 1, 2, 3, 4, 5].map((i) => '<input id="bm-otp-input-' + i + '" type="text" inputmode="numeric" maxlength="1" style="width:24px">').join('') + ' <button id="bm-otp-primary-btn" type="button" disabled>تنفيذ التحويل</button><div id="rmsg"></div></div>';
        const bx = [0, 1, 2, 3, 4, 5].map((i) => H('bm-otp-input-' + i));
        bx.forEach((b, i) => b.addEventListener('keyup', (e) => { if (e.key >= '0' && e.key <= '9' && e.key.length === 1) { b.value = e.key; if (bx[i + 1]) bx[i + 1].focus(); } H('bm-otp-primary-btn').disabled = !bx.every((x) => x.value.length === 1); }));
        H('bm-otp-primary-btn').onclick = async () => { trace('final'); const o = bx.map((x) => x.value).join(''); if (SR.achFeesLate) await feeQ().catch(() => {});
          if (SR.double) setTimeout(() => send(o).catch(() => {}), 60);
          const r = await send(o).catch(() => null); if (!r) return; const x = await r.json();
          if (!r.ok) { H('rmsg').innerHTML = '<div role="alert" class="alert">' + (x.message || 'خطأ') + '</div>'; return; }
          R.innerHTML = '<h3>تم تقديم التحويل بنجاح</h3><p>في انتظار موافقة الأدمن</p><p>رقم المرجع: ' + (x.transferId || '') + '</p><label id="bm-stepper-close-btn-label">اغلاق</label>'; H('bm-stepper-close-btn-label').onclick = () => { R.innerHTML = '<p>تم</p>'; }; }; };
    });
    api('POST', '/api/corporate/inside-transfer/validate', { amount: 1, newb: isNew }).then(slowed).then((j) => {
      if (isNew && NW.rejectAfter) { document.body.insertAdjacentHTML('beforeend', '<div role="alert" class="alert">الحساب غير موجود</div>'); return; }
      H('stepD').style.display = 'none'; const R = H('stepR'); R.style.display = '';
      // (938) شكل مراجعة #557: من غير حساب المرسل + رقم مرجع 19 + التاريخ (rvNoAcct) · rvOtherAcct = حساب تاني للشركة ظاهر بدل حساب المرسل
      const rvFrom = SR.rvOtherAcct ? '<p>من حساب: **** 0111</p>' : SR.rvNoAcct ? '<p>رقم العملية: 1234567890123450205</p><p>التاريخ: 23-12-2026</p>' : '<p>من حساب: ' + mask(sel.a) + '</p>';
      R.innerHTML = '<h3>مراجعة التحويل</h3>' + rvFrom + '<p>إلى: ' + (isNew ? newTo(nA, nN) : window.__benSel) + '</p>' + (SR.rvAmt === 'fees' ? '<p>' + money(5000) + ' EGP</p><p>الرسوم: ' + money(amt) + ' EGP</p>' : SR.rvAmt === 'plain' ? '<p>' + money(amt) + ' EGP</p><p>الرسوم: ' + money(j.fees || 0) + ' EGP</p>' : '<p>المبلغ: ' + money(amt + (SR.amtOff || 0)) + ' EGP</p><p>الرسوم: ' + money(j.fees || 0) + ' EGP</p>')
        + '<button id="transfer-review-make-tansfer" type="button"><span>تنفيذ التحويل</span></button>';
      if (SR.slowRv) { const ps = [...R.querySelectorAll('p')]; ps.forEach((x) => { x.dataset.t = x.textContent; x.textContent = ''; }); setTimeout(() => ps.forEach((x) => { x.textContent = x.dataset.t; }), SR.slowRv); }
      H('bm-stepper-back-btn-label').onclick = () => { trace('back'); if (!H('cfd')) document.body.insertAdjacentHTML('beforeend', '<div id="cfd" role="dialog" style="position:fixed;top:40%;left:40%;background:#fff;z-index:99"><button id="confirmation-confirm-btn" type="button">نعم، أريد الإلغاء</button></div>');
        H('confirmation-confirm-btn').onclick = () => { trace('back-yes'); H('cfd').remove(); R.style.display = 'none'; H('stepD').style.display = ''; }; };
      H('transfer-review-make-tansfer').onclick = () => { trace('ok1'); api('POST', '/api/corporate/inside-transfer/initiate', { amount: amt }).then(slowed).then(() => {
        R.innerHTML = '<div role="form"><h3>أدخل رمز التحقق</h3>' + [0, 1, 2, 3, 4, 5].map((i) => '<input id="bm-otp-input-' + i + '" type="text" inputmode="numeric" style="width:24px">').join('') + ' <button id="bm-otp-primary-btn" type="button" disabled>تنفيذ التحويل</button><div id="rmsg"></div></div>';
        const bx = [0, 1, 2, 3, 4, 5].map((i) => H('bm-otp-input-' + i));
        if (SR.slowOtp) bx.forEach((b, i) => { if (i < 2) return; b.style.display = 'none'; setTimeout(() => { b.style.display = ''; }, SR.slowOtp * (i - 1)); });
        // (939) sub.otpKeys: زي البنك الحقيقي (#571) — الزرار بيتفعّل من ضغطات الكيبورد (keyup) بس، وكل ضغطة بتنقل التركيز للخانة الجاية؛ fill بيملا من غير ما يفعّل
        const SK = (window.__sub || {}).otpKeys, SL = (window.__sub || {}).otpLocked;   // (939د) otpLocked: الزرار بيفضل aria-disabled شكلاً لكن الضغط/Enter بيشتغل
        if (SL) { const pb = H('bm-otp-primary-btn'); pb.disabled = false; pb.setAttribute('aria-disabled', 'true'); bx.forEach((b) => b.addEventListener('keydown', (e) => { if (e.key === 'Enter' && bx.every((x) => x.value.length === 1)) pb.onclick(); })); }
        bx.forEach((b, i) => { b.addEventListener('input', () => { if (!SK && !SL) H('bm-otp-primary-btn').disabled = !bx.every((x) => x.value.length === 1); });
          b.addEventListener('keyup', (e) => { if (!SK || SL) return; if (e.key >= '0' && e.key <= '9' && e.key.length === 1) { b.value = e.key; if (bx[i + 1]) bx[i + 1].focus(); } H('bm-otp-primary-btn').disabled = !bx.every((x) => x.value.length === 1); }); });
        H('bm-otp-primary-btn').onclick = () => { trace('final'); const o = bx.map((x) => x.value).join('');
          fetch('/api/corporate/inside-transfer/transfer', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok(), otp: o }, body: JSON.stringify({ amount: amt, fromAccount: sel.a, otp: o }) })
            .then((r) => r.json().then((x) => ({ ok: r.ok, x }))).then(({ ok, x }) => {
              if (!ok) { H('rmsg').innerHTML = '<div role="alert" class="alert">' + (x.message || 'خطأ') + '</div>'; return; }
              R.innerHTML = '<h3>تم تقديم التحويل بنجاح</h3><p>في انتظار موافقة الأدمن</p><p>رقم المرجع: ' + x.transferId + '</p><label id="bm-stepper-close-btn-label">اغلاق</label>';
              H('bm-stepper-close-btn-label').onclick = () => { R.innerHTML = '<p>تم</p>'; };
            }).catch(() => {}); };
      }); };
    });
  };
  if (AC) H('amount').addEventListener('change', () => feeQ());
  H('amount').addEventListener('change', () => { api('POST', '/api/corporate/outside-transfer/ipn/calculateSwiftFees', { amount: 1 }); });
}
addEventListener('popstate', render); render();
</script></body></html>`;
export function startTransferMock(sc = {}) {
  const st = { sc, posts: [], submits: [], logout: 0, finish: null, claimed: 0, states: [], benef: null, takes: 0, otpGiven: 0, otpReady: 0, violations: [], tokens: new Set(), revoked: new Set(),
    traces: [], shots: [], objects: new Set(sc.oldShots || []), deleted: [], gets: [], fns: [], assets: [] };
  const srv = http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://x'); let body = '';
    req.setEncoding('latin1');
    for await (const c of req) body += c;
    let jb = null; try { jb = body ? JSON.parse(Buffer.from(body, 'latin1').toString('utf8')) : null; } catch { /* */ }
    const send = (code, o, h = {}) => { res.writeHead(code, { 'Content-Type': 'application/json', ...h }); res.end(JSON.stringify(o)); };
    if (req.method !== 'GET' && !u.pathname.startsWith('/rest/') && !u.pathname.startsWith('/storage/')) st.posts.push(req.method + ' ' + u.pathname);
    if (req.method === 'GET' && u.pathname.startsWith('/api/')) st.gets.push(u.pathname);
    // (935) مهام شغالة بنفس الدخول (قراءة bm_jobs بمفتاح الخدمة): syncBusyMs = مزامنة شغالة المدة دي · syncRows = صفوف ثابتة
    if (req.method === 'GET' && u.pathname === '/rest/v1/bm_jobs') {
      if (req.headers.authorization !== 'Bearer mock-service-key') return send(401, { message: 'jwt' });
      st.syncQ = st.syncQ || []; st.syncQ.push(Object.fromEntries(u.searchParams)); st.t0 = st.t0 || Date.now();
      const rows = sc.syncRows ? sc.syncRows : (sc.syncBusyMs && Date.now() - st.t0 < sc.syncBusyMs) ? [{ id: 7, kind: 'balance' }] : [];
      return send(200, rows);
    }
    if (u.pathname.startsWith('/rest/v1/rpc/')) {
      if (req.headers.authorization !== 'Bearer mock-service-key') return send(401, { message: 'jwt' });
      const fn = u.pathname.split('/').pop();
      st.fns.push(fn);
      if (fn === 'bm_tx_dry_claim') {   // (761) التجربة الجافة — بترفض أي مهمة مش جافة
        st.claimed++; if (st.claimed > 1 || !sc.dry) return send(200, { ok: false, err: 'not-dry' });
        const k = sc.kind || 'ibm';
        const benef = k === 'ibm' ? { id: 'B-IBM-1', kind: 'ibm', acct: T.ibmAcct, nick: T.ibmNick, name: T.ibmName, bank_code: '0002', cur: 'EGP' }
          : { id: 'B-ACH-2', kind: 'ach', acct: T.achAcct, nick: '', name: T.achName, bank_code: '0003', cur: 'EGP' };
        if (sc.local) Object.assign(benef, benefNew(sc));
        return send(200, { ok: true, id: jb.p_job, mode: sc.dryMode || 'dry', login_id: 1, base: `http://127.0.0.1:${srv.address().port}/bm/login`, user: T.user, pw: T.pw, submit_on: sc.submitOn !== false,
          tx: { id: 5, kind: k, amount: T.amount, cur: 'EGP', reason: sc.noReason ? '' : T.reason, ...(sc.feeBy ? { fee_by: sc.feeBy } : {}), ...(sc.txMode ? { tx_mode: sc.txMode } : {}), from: sc.fromOther ? '1009998887771' : T.from, benef } });
      }
      if (fn === 'bm_tx_out_claim') {
        st.claimed++; if (st.claimed > 1) return send(200, { ok: false, err: 'state' });
        const k = sc.kind || 'ibm';
        const benef = k === 'ibm' ? { id: 'B-IBM-1', kind: 'ibm', acct: T.ibmAcct, nick: T.ibmNick, name: T.ibmName, bank_code: '0002', cur: 'EGP' }
          : { id: 'B-ACH-2', kind: 'ach', acct: T.achAcct, nick: '', name: T.achName, bank_code: '0003', cur: 'EGP' };
        if (sc.local) Object.assign(benef, benefNew(sc));
        if (sc.benefMissing) benef.id = 'B-GONE-9';
        return send(200, { ok: true, id: jb.p_job, mode: sc.mode || 'tx', login_id: 1, base: `http://127.0.0.1:${srv.address().port}/bm/login`, user: T.user, pw: sc.badPw ? 'wrong-pw-x' : T.pw, submit_on: sc.submitOn !== false, ...(sc.achNew !== undefined ? { ach_new: sc.achNew } : {}),
          ...(sc.cap ? { cap: sc.cap } : {}), tx: sc.mode === 'benef' ? null : { id: 5, kind: k, amount: T.amount, cur: 'EGP', reason: sc.noReason ? '' : T.reason, ...(sc.feeBy ? { fee_by: sc.feeBy } : {}), ...(sc.txMode ? { tx_mode: sc.txMode } : {}), from: T.from, benef } });
      }
      if (fn === 'bm_benef_store') { if (sc.storeMs) await new Promise((r) => setTimeout(r, sc.storeMs)); st.storeAt = Date.now(); st.benef = jb; return send(200, { ok: true, new: (jb.p_rows || []).length, chg: 0, re: 0, gone: 0 }); }
      if (fn === 'bm_tx_out_state') {
        st.states.push({ s: jb.p_status, ref: jb.p_ref, err: jb.p_err, info: jb.p_info, at: Date.now() });
        if (jb.p_status === 'otp_wait' && sc.otp) setTimeout(() => { st.otpReady = 1; }, sc.otpDelay || 2500);
        return send(200, { ok: true });
      }
      if (fn === 'bm_otp_take' && sc.takeRefuse) { st.takes++; return send(200, { ok: false, err: sc.takeRefuse, st: 'failed' }); }
      if (fn === 'bm_otp_take') {
        st.takes++;
        if (sc.cancel && st.takes >= 2) return send(200, { ok: false, err: 'state', st: 'cancelled' });
        if (st.otpReady === 1) { st.otpReady = 2; st.otpGiven++; return send(200, { ok: true, otp: sc.otp }); }
        if (st.otpReady === 2) return send(200, { ok: false, err: 'state', st: 'submitting' });
        return send(200, { ok: true, wait: true, left: 60 });
      }
      if (fn === 'bm_job_finish') { st.finish = jb; return send(200, { ok: true, st: jb.p_st }); }
      return send(404, { code: 'PGRST202' });
    }
    // (761) مخزن لقطات التجربة الجافة (bm-dry) — رفع/قايمة/حذف بمفتاح الخدمة بس
    if (u.pathname.startsWith('/storage/v1/')) {
      if (req.headers.authorization !== 'Bearer mock-service-key') return send(401, { message: 'jwt' });
      const raw = Buffer.from(body, 'latin1');
      if (req.method === 'POST' && u.pathname.startsWith('/storage/v1/object/list/bm-dry')) {
        const pre = String(jb && jb.prefix || ''); const names = new Set();
        for (const o of st.objects) if (o.startsWith(pre)) names.add(o.slice(pre.length).split('/')[0]);
        return send(200, [...names].map((n) => ({ name: n, id: n.includes('.') ? 'x' : null })));
      }
      if (req.method === 'DELETE' && u.pathname === '/storage/v1/object/bm-dry') { for (const x of (jb && jb.prefixes) || []) { st.objects.delete(x); st.deleted.push(x); } return send(200, []); }
      if (req.method === 'POST' && u.pathname.startsWith('/storage/v1/object/bm-dry/')) {
        const path = decodeURIComponent(u.pathname.slice('/storage/v1/object/bm-dry/'.length));
        st.shots.push({ path, ct: req.headers['content-type'], size: raw.length, jpeg: raw[0] === 0xff && raw[1] === 0xd8, buf: raw }); st.objects.add(path);
        return send(200, { Key: 'bm-dry/' + path });
      }
      return send(404, {});
    }
    if (u.pathname.startsWith('/bm/assets/')) { st.assets.push(u.pathname); res.writeHead(200, { 'Content-Type': 'image/svg+xml' }); return res.end('<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"><circle cx="8" cy="8" r="6"/></svg>'); }   // (929)
    if (u.pathname.startsWith('/bm/')) { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); return res.end(TF_APP.replace('<script>', '<script>window.__achText=' + (sc.achText ? 'true' : 'false') + ';window.__achReal=' + JSON.stringify(sc.achReal || 0) + ';window.__maskAll=' + (sc.maskAll ? 'true' : 'false') + ';window.__stickyDrawer=' + (sc.stickyDrawer ? 'true' : 'false') + ';window.__sub=' + JSON.stringify(sc.sub || {}) + ';')); }
    const ck = (req.headers.cookie || '').match(/bms=([^;]+)/), bearer = (req.headers.authorization || '').replace(/^Bearer\s+/, '');
    const live = (t) => t && st.tokens.has(t) && !st.revoked.has(t);
    const authed = live(bearer) || live(ck && ck[1]);
    if (u.pathname === '/api/corporate/authentication/auth' && req.method === 'POST') {
      if (!jb || jb.username !== T.user || jb.password !== T.pw) return send(401, { message: 'invalid' });
      if (jb.userType !== 'maker') st.violations.push('userType=' + jb.userType);
      st.tokens.add(T.token);
      st.auths = (st.auths || 0) + 1;
      if (sc.stayOnLogin) st.revoked.delete(T.token);   // (929b) البنك بيدي جلسة جديدة (الوهمي بنفس التوكن)
      return send(200, { message: 'success', accessToken: T.token, user: { cif: T.cif, fullName: 'x' }, ...(st.auths <= (sc.stayOnLogin || 0) ? { stay: true } : {}), ...(sc.slowHome ? { delay: sc.slowHome } : {}) }, { 'Set-Cookie': 'bms=' + T.token + '; Path=/; HttpOnly' });
    }
    if (u.pathname === '/api/corporate/authentication/corp-logout' && req.method === 'POST') { st.logout++; st.tokens.forEach((t) => st.revoked.add(t)); return send(200, { ok: true }); }
    if (!u.pathname.startsWith('/api/corporate/')) return send(404, {});
    const isSubmit = /^\/api\/corporate\/(inside-transfer\/dry-ibm|outside-transfer\/dry-ach)$/.test(u.pathname) && req.method === 'POST';
    const isUi = !!(sc.sub && sc.sub.on) && req.method === 'POST' && /^\/api\/corporate\/(inside-transfer\/(validate|initiate|transfer)|outside-transfer\/(?:ach|ipn)\/(validate|initiate|submit-payment))$/.test(u.pathname);   // (930) مسارات التقديم من الشاشة (وهمية)
    if (isUi) {
      (st.ui = st.ui || []).push(u.pathname.split('/').pop());
      if (!authed) return send(401, { message: 'session expired' });
      if (u.pathname.endsWith('/validate')) return send(200, { fees: 5, currency: 'EGP' });
      if (u.pathname.endsWith('/initiate')) return send(200, { status: 'OTP_REQUIRED' });
      st.uiSubmits = (st.uiSubmits || 0) + 1; st.uiOtp = req.headers.otp || ''; st.uiBody = jb; st.uiPath = u.pathname;
      const V = sc.vf || {};
      if (st.uiSubmits > 1 && !V.drop) st.violations.push('double submit reached');
      const otpOk = (req.headers.otp || '') === T.otp;
      if (V.drop) {   // (bnk956) أول وصول: الوصلة بتتقطع من غير رد (والتحويل اتسجّل إلا لو lost) ⇒ أي إعادة من كروم بتترفض (الرمز اتستخدم)
        if (st.uiSubmits === 1) { if (otpOk && V.drop !== 'lost') { st.vfNew = 1; st.vfAt = Date.now(); } return req.socket.destroy(); }
        if (V.drop === 'all') return req.socket.destroy();
        return send(400, { message: 'رمز التحقق غير صحيح' });
      }
      if (V.reply === 'resent') { st.vfNew = 1; st.vfAt = Date.now(); return send(400, { message: 'رمز التحقق غير صحيح' }); }   // نفس اللي بيوصل للصفحة بعد إعادة كروم، بس مضمون (كروم بيعيد بس لو الوصلة مستخدمة قبل كده)
      if (V.reply) { if (V.reply !== 400) { st.vfNew = 1; st.vfAt = Date.now(); } return send(V.reply, V.reply === 200 ? {} : { message: 'خطأ' }); }
      if (!otpOk) return send(400, { message: 'رمز التحقق غير صحيح' });
      if (sc.payRef) return send(200, { status: 'SUCCESS', data: { paymentId: T.payRef, paymentDetailsResponseDto: { id: T.payRef, status: 'PENDING', amount: 1 } } });   // (V4.950 · #627)
      return send(200, { transferId: T.ref, status: 'PENDING_APPROVAL' });
    }
    if (sc.sub && sc.sub.real && u.pathname === '/api/corporate/outside-transfer/ipn/calculateSwiftFees' && req.method === 'POST' && jb && jb.swiftCode) { st.ipnFees = (st.ipnFees || 0) + 1; return send(200, { data: { fees: 60, fixedFee: 60, percentageFee: 0 } }); }   // (V4.950)
    if ((sc.achReal || (sc.sub && sc.sub.real)) && u.pathname === '/api/corporate/outside-transfer/ach/calculateFees' && req.method === 'POST' && !('toAccount' in (jb || {}))) { st.fees = (st.fees || 0) + 1; return send(200, { data: { fees: 5, fixedFee: 5, percentageFee: 0 } }); }   // (bmach)
    if (req.method !== 'GET' && !isSubmit) st.violations.push('non-get reached: ' + req.method + ' ' + u.pathname);
    const vfm = req.method === 'GET' && /^\/api\/corporate\/(?:inside-transfer\/transfers\/history\/inside|outside-transfer\/transfers\/history\/outside|outside-transfer\/ipn)\/12345678\/(?:status\/(SUBMITTED_FOR_APPROVAL|HISTORY)|BANK\/(submitted-for-approval|payments-history))$/.exec(u.pathname.replace(T.cif, '12345678'));
    if (!vfm && /otp|confirm|submit/i.test(u.pathname)) st.violations.push('otp/confirm path reached: ' + req.method + ' ' + u.pathname);
    if (u.pathname.startsWith('/api/corporate/trace/')) { st.traces.push(u.pathname.split('/').pop()); return send(200, {}); }
    if (!authed) return send(401, { message: 'session expired' });
    if (u.pathname === '/api/corporate/user/profile') return send(200, { role: 'MAKER' });
    if (u.pathname === '/api/corporate/account/debit-account-summary/' + T.cif) {   // (929b) شكل الرد الحقيقي data[] (+ accounts للفورم القديم)
      const L = [{ no: '1002003000111', name: 'حساب جاري تاني', cur: sc.twoEgp ? 'EGP' : 'USD' }, { no: T.from, name: 'حساب جاري', cur: 'EGP' }];
      return send(200, { accounts: L.map((a) => ({ no: a.no, name: a.name })), data: L.map((a) => ({ accountNumber: a.no, accountName: a.name, accountNickName: a.name, currency: a.cur, typeCd: 'CA' })) });
    }
    if (u.pathname === '/api/corporate/non-financial/beneficiaries/transfer/' + T.cif) return send(200, {
      wibBeneficiaries: [{ id: 'B-IBM-1', beneficiaryName: T.ibmName, beneficiaryNickName: T.ibmNick, beneficiaryAccountNumber: T.ibmAcct, beneficiaryAccountType: 'CURRENT', currency: 'EGP', bankDetail: { bankCode: '0002', bankName: 'Banque Misr', bankNameAr: 'بنك مصر' } }],
      achBeneficiaries: [{ id: 'B-ACH-2', beneficiaryName: T.achName, beneficiaryAccountNumber: sc.achList ? T[sc.achList] : T.achAcct, beneficiaryNetworkType: 'ACH', currency: 'EGP', bnfBankIdentifier: '0003', bankDetail: { bankCode: '0003', bankName: 'NBE', bankNameAr: 'الأهلي' } }],
      swiBeneficiaries: [] });
    if (u.pathname === '/api/corporate/non-financial/beneficiaries/search') return send(200, { items: [] });   // (929) GET بحث المستفيدين (مسموح)
    if (u.pathname === '/api/corporate/inside-transfer/general/banks') return sc.banks500 ? send(500, {}) : send(200, { status: 'SUCCESS', data: Array.from({ length: 12 }, (_, i) => ({ bankCode: String(9001 + i), bicCode: 'TESTEGC' + i, bankName: 'Bank ' + i, bankNameAr: 'بنك تجريبي ' + i, mainBranchCode: '0001', networkType: 'ACH', iconUri: 'x' })) });   // (789)
    if (u.pathname === '/api/corporate/outside-transfer/general/cutoff') return send(200, { time: '14:30', message: 'آخر ميعاد للتنفيذ النهارده 2:30' });
    if (vfm && (sc.mode === 'tx' || sc.vf)) {   // (bnk956) قوايم البنك (شكل bm_transfers الحقيقي: transferDate رقم ms، والمقدَّم = نص الليل بالقاهرة) — فيها دايماً تحويلات قديمة **مطابقة** (زر التكرار)
      const V = sc.vf || {}, hist = /HISTORY|payments-history/.test(u.pathname), ipn = /\/ipn\//.test(u.pathname), ibm = u.pathname.includes('inside-transfer'), post = !!st.uiSubmits;
      if (ibm && u.searchParams.get('transferType') !== 'IBM') return send(400, { message: 'transferType' });
      (st.vfGets = st.vfGets || []).push((post ? 'after:' : 'before:') + (ipn ? 'ipn-' : '') + (hist ? 'hist' : 'sub'));
      if (V.list === 'down' || (V.list === 'after' && post) || (V.list === 'base' && !post)) return send(500, {});
      if (V.list === 'hang' && post) return;   // مفيش رد
      const pre = V.kind || (ibm ? 'IBM' : sc.txMode === 'instant' ? 'IPN' : 'ACH'), day = new Date(); day.setUTCHours(22, 0, 0, 0); if (day > new Date()) day.setUTCDate(day.getUTCDate() - 1);
      const row = (n, status, o) => ipn ? { id: pre + n, amount: T.amount, account: T.from, accountNumber: ibm ? T.ibmAcct : T.achAcct, payeeName: 'x', status, submissionDate: +day, ...o }
        : { transferId: pre + n, amount: T.amount, currency: 'EGP', fromAccount: T.from, toAccount: ibm ? T.ibmAcct : T.achAcct, status, transferType: pre, transferDate: status === 'TO_APPROVE' ? +day : Date.now() - 9e7, totalApprovals: 1, totalApproved: 0, ...o };
      const L = hist ? [row('2612010000100', 'COMPLETED'), row('2612010000101', 'COMPLETED', { amount: 77 })] : [row('2612240000900', 'TO_APPROVE')];
      if (V.empty) L.length = 0;
      const lag = V.lag ? st.vfGets.filter((x) => x.startsWith('after:')).length > V.lag : true;
      if (!hist && st.vfNew && lag) { L.unshift(row('2612250001537', 'TO_APPROVE', V.row)); if (V.two) L.unshift(row('2612250001538', 'TO_APPROVE')); }
      if (V.other && post && !hist) L.unshift(row('2612250001600', 'TO_APPROVE', V.other));
      return send(200, { status: 'SUCCESS', data: L, ...(V.pages ? { totalPages: 3 } : {}) });
    }
    if (isSubmit) {
      st.submits.push({ path: u.pathname, otp: req.headers.otp || '', body: jb, auth: authed });
      if (sc.bank500) return send(500, { message: 'internal' });
      return send(200, { transferId: T.ref, status: 'PENDING_APPROVAL' });
    }
    return send(404, { message: 'nf' });
  });
  return new Promise((ok) => srv.listen(0, '127.0.0.1', () => ok({ port: srv.address().port, st, close: () => new Promise((c) => { srv.close(c); setTimeout(() => srv.closeAllConnections && srv.closeAllConnections(), 300); }) })));
}
