// (0.1.5) شاشة مسار جوه التطبيق على أندرويد حقيقي: مسار وهمي وسحابة وهمية على 8098، ونفس «سكربت الموظفين» الحقيقي.
import http from 'node:http'; import fs from 'node:fs'; import { execSync } from 'node:child_process';
const P = 'com.menftours.smartphone', KEY = 'ab12'.repeat(16), C1 = '7000000001', SB = 'http://127.0.0.1:8098', zz = (ms) => new Promise((r) => setTimeout(r, ms)), sh = (c) => { try { return execSync('adb shell ' + JSON.stringify(c), { encoding: 'utf8' }); } catch (e) { return String(e.stdout || ''); } };
let bad = 0; const ok = (n, p, i) => { console.log((p ? '  ✔ ' : '  ✖ ') + n + (p ? '' : ' ' + JSON.stringify(i === undefined ? '' : i).slice(0, 700))); if (!p) bad++; };
const until = async (f, s = 60) => { for (let i = 0; i < s * 2; i++) { const r = await f(); if (r) return r; await zz(500); } return null; };
const src = fs.readFileSync(new URL('./masar_core.txt', import.meta.url), 'utf8').replace('__SB_URL__', () => SB).replace('__ANON__', () => 'anon').replace('__KEY__', () => 'PHONEKEY');
const HD = `<header>شركة اختبار · رقم العقد : ${C1}</header>`, pg = (b) => `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>مسار</title><meta name="viewport" content="width=device-width"><script>sessionStorage.setItem('pms-tk_session','1')</script></head><body>${b}</body></html>`;
const GR = pg(HD + '<table class="p-datatable-table"><thead><tr><th>رقم المجموعة</th><th>اسم المجموعة</th><th>تاريخ الانشاء</th><th>عدد المعتمرين</th><th>الحالة</th></tr></thead><tbody><tr><td>12345678901</td><td>أ</td><td>01/12/2026</td><td>5</td><td>جديدة</td></tr><tr><td>12345678902</td><td>ب</td><td>02/12/2026</td><td>3</td><td>مكتملة</td></tr></tbody></table><div class="p-datatable-footer"><button title="التالي" disabled>›</button></div>');
const LG = pg('<form onsubmit="return false"><input type="text" id="username"><input type="password" id="pw"><input type="text" id="captcha"><button id="go" onclick="location.href=\'/umrah/home\'">دخول</button></form>');
const hits = []; const sv = http.createServer((q, s) => { let b = ''; q.on('data', (d) => (b += d)); q.on('end', () => {
  const u = decodeURIComponent(q.url.split('?')[0]); let o = null, h = null;
  if (u.startsWith('/masar.nusuk.sa')) h = /pub\/login/.test(u) ? LG : /group-list/.test(u) ? GR : pg(HD + '<p>الرئيسية</p>'); else if (u.startsWith('/visa.mofa.gov.sa')) h = pg('<form><input id="Captcha"></form>');
  if (h) { s.writeHead(200, { 'content-type': 'text/html' }); return s.end(h); }
  const fn = (u.match(/^\/rest\/v1\/rpc\/(\w+)/) || [])[1]; let j = null; try { j = JSON.parse(b); } catch { /* */ } hits.push({ fn, u, j });
  if (fn === 'masar_station') o = j.p.release ? { ok: true, released: true } : j.p.contracts.includes(C1) ? { ok: true, leader: true, agent: { code: 'fb', name: 'وكيل اختبار' }, plan: { on: true, work: 5, off: 60, mut: false, wal: false } } : { ok: true, agent: null }; else o = { ok: true, cfg: { mode: 'off' } };
  s.writeHead(fn || /^\/functions/.test(u) ? 200 : 404, { 'content-type': 'application/json' }); s.end(JSON.stringify(o)); }); }).listen(8098, '127.0.0.1');
let ws, id = 0; const wait = {}; async function page(re) {
  const pid = sh(`pidof ${P}`).trim().split(' ')[0]; execSync(`adb forward tcp:9333 localabstract:webview_devtools_remote_${pid}`); if (ws) try { ws.close(); } catch { /* */ }
  const t = await until(async () => { try { return (await (await fetch('http://127.0.0.1:9333/json')).json()).find((x) => re.test(x.url)); } catch { return null; } }, 60); if (!t) return false;
  ws = new WebSocket(t.webSocketDebuggerUrl.replace(/\/\/[^/]+/, '//127.0.0.1:9333')); await new Promise((r, x) => { ws.onopen = r; ws.onerror = x; }); ws.onmessage = (e) => { const m = JSON.parse(e.data); if (wait[m.id]) wait[m.id](m); }; return true; }
const ev = (x) => new Promise((r) => { const i = ++id; wait[i] = (m) => r(m.result?.result?.value); ws.send(JSON.stringify({ id: i, method: 'Runtime.evaluate', params: { expression: x, awaitPromise: true, returnByValue: true } })); setTimeout(() => r('TIMEOUT'), 20000); });
const br = (o, w) => ev(`new Promise((r) => { const f = (e) => { const m = JSON.parse(e.data); if (m.ev === '${w}') { SMPhone.removeEventListener('message', f); r(m); } }; SMPhone.addEventListener('message', f); SMPhone.postMessage(${JSON.stringify(JSON.stringify(o))}); setTimeout(() => r(null), 9000); })`);
console.log('▶ شاشة مسار جوه التطبيق'); execSync('adb reverse tcp:8098 tcp:8098'); sh(`am start -W -n ${P}/.MainActivity`);
try {
  await page(/umrah-menftours/); await until(() => ev('typeof SMPhone === "object"'), 30); await zz(4000);
  const APP = /umrah-menftours/, MZ = /masar\.nusuk\.sa/, VS = /visa\.mofa/; let x = await br({ a: 'hello' }, 'hello'); ok('قبل التجهيز: التطبيق بيقول إن مفيش إذن', x && x.masar === false, x);
  x = await br({ a: 'masar', core: src, sb: 'https://evil.example', key: KEY }, 'masar'); ok('سحابة غريبة ⇒ مرفوضة', x && x.ok === false && x.has === false, x);
  x = await br({ a: 'masar', core: 'x', sb: SB, key: KEY }, 'masar'); ok('سكربت غير سليم ⇒ مرفوض', x && x.ok === false, x);
  x = await br({ a: 'masar', core: src, sb: SB, key: KEY, go: 'https://masar.nusuk.sa/umrah/home' }, 'masar'); ok('التجهيز تم وما رجّعش المفتاح', x && x.ok && x.has && !JSON.stringify(x).includes(KEY), x);
  ok('شاشة مسار اتفتحت', await until(() => /\.Masar/.test(sh('dumpsys activity activities | grep -m1 topResumedActivity')), 15)); await page(MZ);
  const st = await until(() => hits.find((h) => h.fn === 'masar_station'), 60); ok('السكربت اشتغل: اتصال المحطة بالمفتاح الحقيقي وبعقد الصفحة', st && st.j.p_key === 'st:' + KEY && st.j.p.contracts[0] === C1, st || hits.slice(0, 3));
  const pu = await until(() => hits.find((h) => h.fn === 'masar_push'), 90); ok('المزامنة: المجموعتين وصلوا من الإطار المخفي', pu && pu.j.p.rows.length === 2 && pu.j.p.contract === C1 && pu.j.p_key === 'st:' + KEY, pu || hits.map((h) => h.fn));
  ok('المفتاح الحقيقي مش موجود في صفحة مسار', (await ev(`document.documentElement.outerHTML.includes('${KEY}') || JSON.stringify(Object.assign({}, localStorage)).includes('${KEY}')`)) === false);
  const n0 = hits.length; await ev(`SMMasar.postMessage(JSON.stringify({a:'req',id:'zz',m:'POST',u:'${SB}/rest/v1/rpc/gl_post',h:{},d:'{}'})); SMMasar.postMessage(JSON.stringify({a:'req',id:'zy',m:'GET',u:'https://evil.example/x',h:{}}))`); await zz(1500); ok('دالة غير مسار/التأشيرات أو عنوان غريب ⇒ ممنوع', !hits.slice(n0).some((h) => h.fn === 'gl_post'));
  ok('جسر البرنامج مش متاح لصفحة مسار', (await ev('typeof SMPhone')) === 'undefined'); ok('عرض سطح المكتب (1200)', (await ev('innerWidth')) >= 1100, await ev('innerWidth'));
  await ev(`(() => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['MZFILE1'])); a.download = 'مسار1.txt'; a.click(); })()`); ok('تنزيل ملف من الصفحة باسمه', await until(() => /MZFILE1/.test(sh('cat /sdcard/Download/*1.txt')), 15), sh('ls /sdcard/Download'));
  // (0.1.6) الخلفية: الشاشة مقفولة والمزامنة مكمّلة، ثم بيانات الدخول
  const act = () => sh('dumpsys activity activities | grep -m1 topResumedActivity'), ui = () => { sh('uiautomator dump /sdcard/u.xml'); return sh('cat /sdcard/u.xml'); }, tapT = async (t) => until(() => { const m = ui().match(new RegExp('text="' + t + '"[^>]*bounds="\\[(\\d+),(\\d+)\\]\\[(\\d+),(\\d+)\\]"', 'i')); if (!m) return null; sh(`input tap ${(+m[1] + +m[3]) >> 1} ${(+m[2] + +m[4]) >> 1}`); return true; }, 12);
  if (!/\.Masar/.test(act())) { sh('input keyevent 4'); await zz(1500); } sh(`dumpsys deviceidle whitelist +${P}`);   // نافذة السماح للبطارية
  const svc = () => /MzKeep/.test(sh(`dumpsys activity services ${P}`)); ok('خدمة الخلفية بدأت بعد الدخول', await until(svc, 15)); sh('input keyevent 3'); await zz(1000); sh('input keyevent 223'); await zz(4000);
  ok('الصفحة فاكرة نفسها ظاهرة والشاشة مقفولة', (await ev('document.visibilityState')) === 'visible' && /mWakefulness=(Asleep|Dozing)/.test(sh('dumpsys power')), await ev('document.visibilityState'));
  const nb = hits.length, sb = () => hits.slice(nb).filter((h) => h.fn === 'masar_station' && !h.j.p.release).length; await until(() => sb() >= 2, 150); ok('الشاشة مقفولة ⇒ الاتصال مستمر كل دقيقة', sb() >= 2, hits.slice(nb).map((h) => h.fn));
  sh('input keyevent 224'); sh('wm dismiss-keyguard'); await zz(1000); sh(`am start -W -n ${P}/.MainActivity`); await zz(1000); await page(APP); await br({ a: 'masar', core: src, sb: SB, go: 'https://masar.nusuk.sa/pub/login' }, 'masar'); await zz(4000); await page(MZ);
  ok('أول مرة: الخانات فاضية', (await ev(`[username.value, pw.value].join('|')`)) === '|', await ev('location.href'));
  const real = async (id, tx) => { const q = JSON.parse(await ev(`(() => { const r = document.getElementById('${id}').getBoundingClientRect(); return JSON.stringify([r.left + r.width / 2, r.top + r.height / 2]); })()`)); const dp = (m, params) => new Promise((r) => { const i = ++id0; wait[i] = r; ws.send(JSON.stringify({ id: i, method: m, params })); setTimeout(r, 5000); }); for (const ty of ['mousePressed', 'mouseReleased']) await dp('Input.dispatchMouseEvent', { type: ty, x: q[0], y: q[1], button: 'left', clickCount: 1 }); if (tx) await dp('Input.insertText', { text: tx }); await zz(400); }; let id0 = 900000;
  const n2 = hits.length; await real('username', 'comp-1'); await real('pw', 'S3cret!'); await real('go'); await until(() => hits.slice(n2).some((h) => h.fn === 'masar_station'), 75); ok('بعد الدخول بيعرض الحفظ', await tapT('حفظ')); await zz(1000);
  ok('كلمة السر متخزنة مشفّرة', !/S3cret|comp-1/.test(sh(`run-as ${P} cat shared_prefs/masar.xml`)) && /name="lg"/.test(sh(`run-as ${P} cat shared_prefs/masar.xml`))); ok('كلمة السر ما اتبعتتش للسحابة', !/S3cret|comp-1/.test(JSON.stringify(hits)));
  await ev(`location.href = '/pub/login'`); await zz(5000); await page(MZ); const lg = await ev(`[username.value, pw.value, captcha.value, document.activeElement.id, location.pathname].join('|')`); ok('المرة الجاية: البيانات مكتوبة والمؤشر على الكابتشا ومن غير ضغطة دخول', lg === 'comp-1|S3cret!||captcha|/pub/login', lg);
  await ev(`location.href = '/umrah/home'`); await zz(3000); await page(MZ);
  // الشاشة بتفضل زي ما هي لما نرجع للبرنامج
  await ev('window.__keep = 7'); sh(`am start -W -n ${P}/.MainActivity`); await zz(1500); await page(APP); await br({ a: 'masar', core: src, sb: SB, go: 'https://masar.nusuk.sa/' }, 'masar'); await zz(2500); await page(MZ); ok('الرجوع للبرنامج وفتح مسار تاني ⇒ نفس الجلسة', (await ev('window.__keep')) === 7, await ev('location.href'));
  // طباعة التأشيرات: رابط المهمة من البرنامج ⇒ جوه التطبيق
  sh(`am start -W -n ${P}/.MainActivity`); await zz(1200); await page(APP); const job = Buffer.from(JSON.stringify({ g: '1', list: [{ n: 'TEST', p: 'T1', v: '1' }], nat: 'EGY' })).toString('base64url'); await br({ a: 'masar', core: src, sb: SB, go: 'https://visa.mofa.gov.sa/visaservices/searchvisa#smp=' + job }, 'masar');
  ok('منصة التأشيرات اتفتحت', await page(VS)); await zz(6000); const v = await ev(`document.body.innerText + '|' + location.hash + '|' + (typeof __smMz)`); ok('مهمة الطباعة وصلت لسكربت التأشيرات', /TEST|smp_go/.test(v), v);
  // الحفظ بين الصفحات ثم الإلغاء
  sh(`am start -W -n ${P}/.MainActivity`); await zz(1200); await page(APP); x = await br({ a: 'masar', off: true }, 'masar'); ok('تسجيل الخروج ⇒ الإذن وبيانات الدخول اتمسحوا والخدمة وقفت', x && x.has === false && !/name="lg"/.test(sh(`run-as ${P} cat shared_prefs/masar.xml`)) && !svc(), x);
  ok('مفيش أعطال', !/FATAL EXCEPTION/.test(sh('logcat -d -s AndroidRuntime:E')));
} catch (e) { ok('استثناء', false, String(e.stack || e)); }
if (bad) console.log(sh('logcat -d -t 1500').split('\n').filter((l) => /SMPhone|chromium|AndroidRuntime/.test(l)).slice(-30).map((l) => l.slice(0, 260)).join('\n'), hits.map((h) => h.fn || h.u).slice(0, 30));
sv.close(); process.exit(bad ? 1 : 0);
