// (928) إشعارات الخلفية + الموبايل الاحتياطي على أندرويد حقيقي: سحابة وهمية على 8098 + الجسر الحقيقي (SMPhone) من صفحة البرنامج
import http from 'node:http'; import { execSync } from 'node:child_process';
const P = 'com.menftours.smartphone', K = 'e'.repeat(64), sh = (c) => { try { return execSync('adb shell ' + JSON.stringify(c), { encoding: 'utf8' }); } catch (e) { return String(e.stdout || ''); } }, zz = (ms) => new Promise((r) => setTimeout(r, ms));
let bad = 0; const ok = (n, p, i) => { console.log((p ? '  ✔ ' : '  ✖ ') + n + (p ? '' : ' ' + JSON.stringify(i === undefined ? '' : i).slice(0, 600))); if (!p) bad++; };
const hits = []; let reply = () => ({ ok: true, next: 900 });
const sv = http.createServer((q, s) => { let b = ''; q.on('data', (d) => (b += d)); q.on('end', () => { const p = q.url.split('/ops/')[1] || q.url; let j = null; try { j = JSON.parse(b); } catch { /* */ } hits.push({ p, j, k: (q.headers.authorization || '').replace('Bearer ', ''), at: Date.now() }); let o = { ok: true }, st = 200; if (p === 'agent') { o = reply(j); if (o.why) st = 401; } else if (/^rest|^storage/.test(p)) { st = 401; o = { message: 'x' }; } s.writeHead(st, { 'content-type': 'application/json' }); s.end(JSON.stringify(o)); }); }).listen(8098);
const ag = () => hits.filter((h) => h.p === 'agent'), until = async (f, s = 60) => { for (let i = 0; i < s * 2; i++) { const r = await f(); if (r) return r; await zz(500); } return null; };
const notes = () => sh('dumpsys notification --noredact');
console.log('▶ إشعارات الخلفية والموبايل الاحتياطي'); execSync('adb reverse tcp:8098 tcp:8098'); sh(`am start -W -n ${P}/.MainActivity`);
let ws, id = 0; const wait = {}; async function page() {
  const pid = sh(`pidof ${P}`).trim().split(' ')[0]; execSync(`adb forward tcp:9333 localabstract:webview_devtools_remote_${pid}`);
  const t = await until(async () => { try { return (await (await fetch('http://127.0.0.1:9333/json')).json()).find((x) => /umrah-menftours/.test(x.url)); } catch { return null; } }, 90); if (!t) throw new Error('page'); ws = new WebSocket(t.webSocketDebuggerUrl.replace(/\/\/[^/]+/, '//127.0.0.1:9333')); await new Promise((r, x) => { ws.onopen = r; ws.onerror = x; }); ws.onmessage = (e) => { const m = JSON.parse(e.data); if (wait[m.id]) wait[m.id](m); }; }
const ev = (x) => new Promise((r) => { const i = ++id; wait[i] = (m) => r(m.result?.result?.value); ws.send(JSON.stringify({ id: i, method: 'Runtime.evaluate', params: { expression: x, awaitPromise: true, returnByValue: true } })); });
const br = (o) => ev(`new Promise((r) => { const f = (e) => { const m = JSON.parse(e.data); if (m.ev === 'agent') { SMPhone.removeEventListener('message', f); r(m.st); } }; SMPhone.addEventListener('message', f); SMPhone.postMessage(${JSON.stringify(JSON.stringify(o))}); setTimeout(() => r(null), 8000); })`);
try {
  await page(); await until(() => ev('typeof SMPhone'), 30); await zz(5000);
  const U = 'http://127.0.0.1:8098/functions/v1/bm/ops';
  let st = await br({ a: 'agent' }); ok('قبل الإعداد: مفيش إذن', st && st.key === false && st.spare === false, st);
  st = await br({ a: 'agent', on: true, url: 'https://evil.example/functions/v1/bm/ops', key: K }); ok('عنوان غريب ⇒ مرفوض', st && st.key === false, st);
  st = await br({ a: 'agent', on: true, url: U, key: K, spare: false, hide: true }); ok('الإعداد اتحفظ والمفتاح ما رجعش للصفحة', st && st.key === true && !JSON.stringify(st).includes(K), st); ok('مفيش خدمة دائمة للإشعارات بس', !/ServiceRecord.*Spare/.test(sh(`dumpsys activity services ${P}`)));
  // الفحص الدوري والتطبيق في الخلفية
  reply = () => ({ ok: true, next: 900, ack: { o: 77, m: 5 }, news: [{ id: 'N1', k: 'bm_bal', t: 'TESTNOTE-ONE' }, { id: 'N2', k: 'hb_new', t: 'TESTNOTE-TWO' }] }); sh('input keyevent 3'); await zz(1500); sh(`cmd jobscheduler run -f ${P} 41`); await until(() => ag().length, 30); await zz(2500);
  let n = notes(); ok('الفحص الدوري بمفتاح الجهاز ومش جاهز لمهام البنك', ag().length === 1 && ag()[0].k === K && ag()[0].j.ready === false, ag()); ok('الإشعارين ظهروا', /TESTNOTE-ONE/.test(n) && /TESTNOTE-TWO/.test(n)); ok('المحتوى مخفي وقت القفل', /vis=PRIVATE/.test(n) && /لديك تنبيه جديد/.test(n), (n.match(/NotificationRecord\([^\n]*smartphone[^\n]*/g) || []).slice(0, 3));
  sh(`cmd jobscheduler run -f ${P} 41`); await until(() => ag().length > 1, 30); ok('تأكيد الاستلام بيوصل مع السؤال الجاي', ag().length > 1 && ag()[1].j.ack && ag()[1].j.ack.o === 77 && !ag()[0].j.ack.o, ag().map((h) => h.j)); sh(`am start -W -n ${P}/.MainActivity`); await zz(1500); await page(); const cnt = () => (notes().match(/NotificationRecord\([^\n]*smartphone[^\n]*tag=n/g) || []).length; const c0 = cnt(); await ev(`SMPhone.postMessage(JSON.stringify({a:'notify',id:'N1',k:'bm_bal',t:'TESTNOTE-DUP'}))`); await zz(1500); ok('نفس التنبيه من البرنامج ⇒ ما بيتكررش', !/TESTNOTE-DUP/.test(notes()) && cnt() === c0, [c0, cnt()]);
  // ضغطة على الإشعار
  await ev(`window.__op=null; SMPhone.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.ev === 'open') window.__op = m.id; })`); sh(`am start -W -n ${P}/.MainActivity --es nid N2`); ok('ضغطة الإشعار بتوصل رقمه للبرنامج', await until(() => ev('window.__op'), 10) === 'N2');
  // الاحتياطي: من غير السماح في الخلفية ⇒ مش جاهز
  hits.length = 0; reply = () => ({ ok: true, next: 30 }); st = await br({ a: 'agent', on: true, url: U, spare: true, hide: true }); ok('الاحتياطي من غير مفتاح جديد', st && st.spare === true && st.key === true && st.batt === false, st); await until(() => ag().length, 20); ok('خدمة دائمة شغالة وبتقول «مش جاهز» من غير سماح البطارية', ag().length > 0 && ag()[0].j.ready === false && /Spare/.test(sh(`dumpsys activity services ${P}`)), ag());
  sh(`dumpsys deviceidle whitelist +${P}`); sh('input keyevent 3'); await zz(500); sh('input keyevent 223'); sh('dumpsys battery unplug'); sh('dumpsys deviceidle force-idle deep'); hits.length = 0;
  ok('الموبايل نايم (Doze) والشاشة مقفولة ⇒ لسه بيسأل وجاهز', !!(await until(() => ag().filter((h) => h.j.ready).length >= 2, 120)), [ag().map((h) => [h.at, h.j]), sh('dumpsys deviceidle get deep')]);
  // مهمة بنك ⇒ بتبدأ من الخلفية (السحابة الوهمية بترفض المفتاح ⇒ لازم تتقفل فشل وبسرعة)
  let given = false; const JK = 'd'.repeat(64); reply = (j) => (j.ready && !given ? ((given = true), { ok: true, next: 30, job: { id: 5, kind: 'balance', ref: null, args: {}, key: JK, vars: {}, worker: 'ph:00000000000000aa' } }) : { ok: true, next: 30 });
  const dn = await until(() => hits.find((h) => h.p === 'done'), 240); ok('المهمة بدأت من الخلفية واتقفلت بمفتاحها المؤقت', !!dn && dn.k === JK && hits.some((h) => /^rest/.test(h.p) && h.k === JK), hits.filter((h) => h.p !== 'agent').slice(0, 6)); ok('مفتاح الجهاز الدائم ما اتبعتش لأي مسار بنك', !hits.some((h) => h.p !== 'agent' && h.k === K));
  hits.length = 0; ok('بعد المهمة بيرجع يستنى', !!(await until(() => ag().some((h) => h.j.ready), 90)));
  // الإلغاء من البرنامج
  sh('dumpsys deviceidle unforce'); sh('dumpsys battery reset'); reply = () => ({ ok: false, why: 'key' }); hits.length = 0; await until(() => ag().length, 60); await zz(4000); const h0 = ag().length; await zz(35000); ok('الإلغاء ⇒ الجهاز بيمسح المفتاح ويبطّل يسأل والخدمة بتقفل', h0 > 0 && ag().length === h0 && !/ServiceRecord.*Spare/.test(sh(`dumpsys activity services ${P}`)) && !sh(`run-as ${P} cat shared_prefs/agent.xml`).includes(K), [h0, ag().length]);
} catch (e) { ok('استثناء ' + e.message, false); }
sh('dumpsys deviceidle unforce'); sh('input keyevent 224'); if (bad) console.log(execSync('adb logcat -d -t 3000 | grep -iE "SMPhone|SMPHOST|AndroidRuntime|ForegroundService" | tail -60 | cut -c1-300 || true', { encoding: 'utf8' }));
process.exit(bad ? 1 : 0);
