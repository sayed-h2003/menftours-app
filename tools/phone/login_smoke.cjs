// masarlogin.js بأشكال مختلفة لصفحة الدخول.  node tools/phone/login_smoke.cjs
const { chromium } = require('playwright'), fs = require('fs'), path = require('path'); const js = fs.readFileSync(path.join(__dirname, '../../android/app/src/main/assets/masarlogin.js'), 'utf8'); let bad = 0; const ok = (n, p, i) => { console.log((p ? '  ✔ ' : '  ✖ ') + n + (p ? '' : ' ' + JSON.stringify(i))); if (!p) bad++; };
(async () => { const b = await chromium.launch();
  const run = async (html, cred) => { const p = await b.newPage(); await p.setContent(html); await p.evaluate(([js, c]) => { const L = []; window.__m = []; window.SMMasar = { addEventListener: (t, f) => L.push(f), postMessage: (s) => { const m = JSON.parse(s); __m.push(m); if (m.a === 'cred') setTimeout(() => L.forEach((f) => f({ data: JSON.stringify(Object.assign({ ev: 'cred', u: '', p: '' }, c)) })), 10); } }; (0, eval)(js); }, [js, cred]); await p.waitForTimeout(400); return p; };
  const V = (p) => p.evaluate(() => [...document.querySelectorAll('input')].map((x) => x.value).join('|') + '#' + document.activeElement.id), C = { u: 'co', p: 'pp' }, N = '<input id=u placeholder="اسم المستخدم"><input id=p type=password><input id=c placeholder="الكابتشا"><button id=g onclick="window.__clk=1">دخول</button>';
  let p = await run(N, C), v = await V(p); ok('الشكل العادي', v === 'co|pp|#c', v); ok('ما ضغطش الدخول', !(await p.evaluate(() => window.__clk)));
  p = await run('<input id=s hidden><input id=u type=text><input id=p type=password>', C); v = await V(p); ok('من غير كابتشا', v === '|co|pp#', v);
  p = await run('<input id=c placeholder="captcha"><input id=u><input id=p type=password>', C); v = await V(p); ok('كابتشا قبلهم ما بتتلمسش', /^\|co\|pp#/.test(v), v);
  p = await run('<input id=a type=password><input id=b type=password>', C); v = await V(p); ok('تغيير كلمة السر ⇒ ولا حاجة', v === '|#', v);
  p = await run('<input id=o placeholder="رمز التحقق OTP">', C); v = await V(p); ok('رمز التحقق ⇒ ولا حاجة', v === '#', v);
  p = await run('<input id=u value="mine"><input id=p type=password>', C); v = await V(p); ok('المستخدم كاتب بنفسه ⇒ ما بيتغيرش', v === 'mine|#', v);
  p = await run(N, {}); await p.fill('#u', 'x1'); await p.fill('#p', 'y1'); await p.click('#g'); v = await p.evaluate(() => __m.filter((m) => m.a === 'credset')); ok('دخول يدوي ⇒ عرض الحفظ', v.length === 1 && v[0].u === 'x1' && v[0].p === 'y1', v);
  await b.close(); process.exit(bad ? 1 : 0); })();
