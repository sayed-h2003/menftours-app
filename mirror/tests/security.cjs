// Local Mirror — فحص ثغرة البوابة على النسخة الشغالة فعلاً (من بره، زي أي موقع أو برنامج تاني على الجهاز):
//   node security.cjs --gw http://127.0.0.1:18766 --pgrst 3001 --user mirror_test --pass mirror123 [--secret <سر التوقيع المحلي — لينكس بس>]
// محتاج السحابة التجريبية (cloud_mini.sql): demo_phone = دالة بيانات · demo_hidden = مسحوبة من كل المستخدمين على السحابة
const http = require('node:http'), crypto = require('node:crypto');
const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : d; };
const gw = new URL(arg('gw', 'http://127.0.0.1:18766')), pg = +arg('pgrst', 3001), secret = arg('secret'), self = gw.origin; let bad = 0;
const ok = (n, c, x = '') => { if (!c) bad++; console.log((c ? '✔ ' : '✖ ') + n + (x === '' ? '' : ' — ' + x)); };
const call = (port, method, path, tok, headers = {}, body) => new Promise((res, rej) => { const q = http.request({ host: '127.0.0.1', port, method, path, headers: { Host: '127.0.0.1:' + port, ...(body ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) } : {}), ...(tok ? { Authorization: 'Bearer ' + tok } : {}), ...headers } }, r => { let b = ''; r.on('data', d => b += d); r.on('end', () => res({ st: r.statusCode, h: r.headers, b })); }); q.on('error', rej); q.end(body); });
const GW = (m, p, t, h, b) => call(+gw.port, m, p, t, h, b), PHONE = '/rest/v1/rpc/demo_phone', ARG = '{"p_id":7}', leak = r => /01\d{8,}/.test(r.b);
const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url'), sign = (o, k) => { const h = b64({ alg: 'HS256', typ: 'JWT' }) + '.' + b64(o); return h + '.' + crypto.createHmac('sha256', k).update(h).digest('base64url'); };
(async () => {
  const page = (await GW('GET', '/')).b, anon = (/"anon":"([^"]+)"/.exec(page) || [])[1]; ok('الصفحة بتفتح وفيها المفتاح العام المحلي', !!anon);
  const lg = await GW('POST', '/rest/v1/rpc/app_login', anon, { Origin: self }, JSON.stringify({ p_user: arg('user', 'mirror_test'), p_hash: crypto.createHash('sha256').update(arg('pass', 'mirror123')).digest('hex') })), user = JSON.parse(lg.b).token || ''; ok('الدخول شغال بالمفتاح العام', !!user);
  const [h, p, s] = user.split('.'), now = Math.floor(Date.now() / 1000), claims = { role: 'authenticated', app_user: 'x', exp: now + 600 };
  const toks = { 'من غير رمز': undefined, 'المفتاح العام (anon)': anon, 'توقيع متغيّر': h + '.' + p + '.' + (s[0] === 'A' ? 'B' : 'A') + s.slice(1), 'محتوى متغيّر': h + '.' + b64({ ...claims, app_user: 'admin' }) + '.' + s, 'alg none': b64({ alg: 'none' }) + '.' + p + '.', 'توقيع بسر تاني': sign(claims, 'k'.repeat(64)), ...(secret ? { 'رمز منتهي': sign({ ...claims, exp: now - 60 }, secret), 'من غير مدة': sign({ role: 'authenticated' }, secret), 'دور service_role': sign({ ...claims, role: 'service_role' }, secret) } : {}) };
  for (const [n, t] of Object.entries(toks)) { const r = await GW('POST', PHONE, t, {}, ARG); ok('البوابة: ' + n + ' ⇒ مرفوض', r.st === 401 && !leak(r), r.st + (leak(r) ? ' وبيانات طلعت' : '')); }
  for (const [n, t] of Object.entries({ ...toks, 'رمز مستخدم سليم': user })) { const r = await call(pg, 'POST', '/rpc/demo_phone', t, {}, ARG); ok('منفذ PostgREST مباشرة: ' + n + ' ⇒ مرفوض', r.st === 401 && !leak(r), r.st + (leak(r) ? ' وبيانات طلعت' : '')); }
  { const r = await call(pg, 'POST', '/rpc/app_login', undefined, {}, '{"p_user":"a","p_hash":"b"}'); ok('منفذ PostgREST مباشرة: حتى الدخول مقفول', r.st === 401, r.st); }
  const evil = { Origin: 'https://evil.example' };
  for (const [n, hd] of [['Origin غريب', evil], ['Origin: null', { Origin: 'null' }], ['موقع على منفذ تاني على نفس الجهاز', { Origin: 'http://127.0.0.1:9' }], ['طلب من غير preflight (Sec-Fetch-Site: cross-site)', { 'Sec-Fetch-Site': 'cross-site', 'Sec-Fetch-Mode': 'no-cors' }], ['Host بمنفذ غلط', { Host: '127.0.0.1:1' }], ['Host غريب', { Host: 'evil.example:' + gw.port }]]) {
    for (const [m, path, b] of [['POST', PHONE, ARG], ['GET', PHONE + '?p_id=7'], ['GET', '/'], ['GET', '/_mirror/status']]) { const r = await GW(m, path, user, hd, b); ok(n + ': ' + m + ' ' + path.split('?')[0], r.st === 403 && !r.h['access-control-allow-origin'], r.st + (r.h['access-control-allow-origin'] ? ' ACAO=' + r.h['access-control-allow-origin'] : '')); }
  }
  { const r = await GW('OPTIONS', PHONE, undefined, { ...evil, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'authorization' }); ok('OPTIONS من موقع غريب', r.st === 403 && !r.h['access-control-allow-origin'], r.st); }
  { const r = await GW('POST', PHONE, user, { Origin: self, 'Sec-Fetch-Site': 'same-origin' }, ARG); ok('الطبيعي: مستخدم داخل من الصفحة نفسها', r.st === 200 && leak(r) && r.h['access-control-allow-origin'] === self, r.st); }
  { const r = await GW('POST', '/rest/v1/rpc/demo_hidden', user, {}, '{}'); ok('دالة مسحوبة على السحابة ⇒ مقفولة حتى للمستخدم الداخل', r.st === 403 && !r.b.includes('سري'), r.st); }
  console.log(bad ? 'SECURITY FAIL ' + bad : 'SECURITY OK'); process.exit(bad ? 1 : 0);
})().catch(e => { console.error('SECURITY ERROR ' + e.message); process.exit(1); });
