// بنك وهمي + قاعدة وهمية (Node http) لاختبار bank_probe.mjs محلياً من غير أي اتصال بالبنك. للاختبار بس (dryrun_test.mjs).
//  • /rest/v1/rpc/bm_job_claim | bm_cred | bm_job_finish — زي دوال 611 (التقرير بيتحفظ في state.finish).
//  • /corporate/* — تطبيق صفحة واحدة (راوتر history) بيكلّم /api/corporate/* بتوكن في sessionStorage + كوكي.
//  • القيم «السرية» الوهمية في SECRET — الاختبار بيتأكد إنها مش في المخرجات ولا التقرير.
//  الأوضاع: ok · otp (الدخول بيطلب OTP) · captcha (reCAPTCHA ظاهر في صفحة الدخول) · badpw (401)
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

const APP = (mode) => `<!doctype html><html dir="rtl"><head><meta charset="utf-8"><title>BM Online Business (mock)</title></head><body><div id="app"></div><script src="/assets/main.a1b2.js"></script><script>
const MODE = ${JSON.stringify(mode)};
${DASH_JS}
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

export function startMock({ mode = 'ok', kind = 'explore', pages = [] } = {}) {
  const st = { mode, kind, posts: [], logout: 0, finish: null, claimed: 0, cred: 0, tokens: new Set(), revoked: new Set(), violations: [] };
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
      if (fn === 'bm_job_claim') { st.claimed++; return send(200, st.claimed > 1 ? { ok: false, err: 'state:running' } : { ok: true, id: jb.p_id, kind: st.kind, base: `http://127.0.0.1:${srv.address().port}/corporate/login`, utype: 'inquiry', pages: st.pages || pages, label: 'mock' }); }
      if (fn === 'bm_cred') { st.cred++; return send(200, st.cred > 1 ? { ok: false, err: 'used' } : { ok: true, user: S.user, pw: S.pw }); }
      if (fn === 'bm_job_finish') { st.finish = jb; return send(200, { ok: true, st: jb.p_st }); }
      return send(404, { code: 'PGRST202' });
    }
    // ── البنك الوهمي ──
    if (u.pathname.startsWith('/app/api/')) { st.prefixed = (st.prefixed || 0) + 1; u.pathname = u.pathname.slice(4); }   // بادئة التطبيق (زي /bmonlinebusiness)
    if (u.pathname === '/assets/main.a1b2.js') { res.writeHead(200, { 'Content-Type': 'application/javascript' }); return res.end('var R=[{path:"accounts",c:1},{path:"cards"},{path:"transfers/internal"},{path:"statements"},{path:"**"}];\nfunction svc(){return {acc:fetch("/api/corporate/accounts?page=1"),det:function(){return fetch("/api/corporate/accounts/details")},card:"/api/corporate/cards",ctx:"/api/corporate/cards/transactions-history",stmt:"/api/corporate/statement/request",pay:"/api/corporate/transfers/internal/create"}}\nvar LAZY={5:"feature.c3d4"};function u(i){return "/assets/"+i+"."+LAZY[i]+".js"}'); }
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
    if (u.pathname === '/api/corporate/statements/history') return send(200, { items: [{ id: S.req, status: 'READY', created: '2026-12-11' }] });
    if (u.pathname === '/api/corporate/statement/request') return send(200, { requestId: S.req });
    if (u.pathname === '/api/corporate/statement/file') { const b = stmtXlsx(); res.writeHead(200, { 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': 'attachment; filename="statement.xlsx"', 'Content-Length': b.length }); return res.end(b); }
    return send(404, { message: 'nf' });
  });
  return new Promise((ok) => srv.listen(0, '127.0.0.1', () => ok({ port: srv.address().port, st, close: () => new Promise((c) => srv.close(c)) })));
}
