// Local Mirror — اختبار كامل للبرنامج المبني (SmartManagerMirror.exe) على سحابة وهمية (fake_cloud.cjs — بيانات مخترعة، عمره ما بيلمس القاعدة الحقيقية)
//   (0.3.7) + PDF/صورة من محرك الجهاز (smoke.cjs SMOKE_LRENDER=1) — الملفات حقيقية ومفيش نداء للسحابة
//   node e2e_app.cjs --app <فولدر البرنامج> --cloud http://127.0.0.1:19900 --fake "<أمر تشغيل السحابة الوهمية>" --rest "<أمر PostgREST السحابة الوهمية>" --rest-config <mirror.json> --delta "<أمر فرق اليوم>" --shots <فولدر> --backup <فولدر النسخ> [--driver x.cjs] [--no-webview]
// الخطوات: أول تشغيل (كلمة سر غلط ثم صح) ⇒ initdb + أول مزامنة (+ اختصارات سطح المكتب) ⇒ الواجهة بالمتصفح ⇒ رفض الكتابة ⇒ فرق يوم ⇒ نسخة ⇒ استرجاع + تبديل ⇒ WebView2 أونلاين/أوفلاين ⇒ خروج نضيف ⇒ فتح تاني من غير نت ⇒ خروج ⇒ (0.3.4) تشغيل --app: نافذة البرنامج مباشرة ⇒ خروج · (0.3.5) السحابة الوهمية dbdown ⇒ الشريط «السحابة مش بترد» والنافذة اتحوّلت لوحدها للمحلي ⇒ ok ⇒ رجعت لوحدها للسحابة ⇒ السحابة واقفة كلها ⇒ «مفيش إنترنت»
const { spawn, spawnSync } = require('node:child_process'), fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : d; }, has = n => process.argv.includes('--' + n);
const app = arg('app'), cloud = arg('cloud'), shots = arg('shots'), backup = arg('backup'), log = path.join(app, 'mirror.log'), GW = 'http://127.0.0.1:18766', USER = 'mirror_test', PW = 'mirror123';
const sleep = ms => new Promise(r => setTimeout(r, ms)), results = []; fs.mkdirSync(shots, { recursive: true });
const ok = (n, c, x = '') => { results.push([n, !!c, x]); console.log((c ? '✔ ' : '✖ ') + n + (x ? ' — ' + x : '')); if (!c) throw new Error('فشل: ' + n + ' ' + x); };
const readLog = (from = 0) => { try { return fs.readFileSync(log, 'utf8').slice(from); } catch { return ''; } };
async function waitLog(rx, sec, from = 0) { const t = Date.now(); for (;;) { const s = readLog(from), m = rx.exec(s); if (m) return m[0]; const bad = /تشغيل الخدمات: .*|البرنامج وقف.*/.exec(s); if (bad) throw new Error(bad[0]); if (Date.now() - t > sec * 1000) throw new Error('السجل ما قالش ' + rx + ' في ' + sec + ' ث:\n' + s.split('\n').slice(-12).join('\n')); await sleep(500); } }
function psDriver() {
  const p = spawn('pwsh', ['-NoProfile', '-File', path.join(__dirname, 'e2e_ui.ps1')], { stdio: ['pipe', 'pipe', 'inherit'] }); let buf = '', q = [];
  p.stdout.on('data', d => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (l && q.length) q.shift()(l); } });
  const run = o => new Promise((res, rej) => { q.push(l => l.startsWith('OK') ? res(l.slice(3)) : rej(new Error(JSON.stringify(o.op) + ' ' + l))); p.stdin.write(JSON.stringify(o) + '\n'); });
  return { launch: (args = []) => spawn(path.join(app, 'SmartManagerMirror.exe'), args, { cwd: app, detached: true, stdio: 'ignore', env: { ...process.env, SMM_CONFIG: '', WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: '--remote-debugging-port=9222' } }).unref(),
    // السحابة الوهمية بتشغّل postgres من dist\mirror ⇒ مستبعدة
    procs: () => spawnSync('pwsh', ['-NoProfile', '-Command', "Get-CimInstance Win32_Process | Where-Object { $_.Name -match '^(SmartManagerMirror|postgrest|postgres|pg_ctl|msedgewebview2)\\.exe$' -and $_.ExecutablePath -notmatch 'dist.mirror' } | ForEach-Object { $_.Name }"], { encoding: 'utf8' }).stdout.trim().split(/\s+/).filter(Boolean),
    fill: (id, v) => run({ op: 'fill', id, v }), click: name => run({ op: 'click', name }), msg: btn => run({ op: 'msg', btn }), file: v => run({ op: 'file', v }), clickat: name => run({ op: 'clickat', name }), has: async (name, sec) => (await run({ op: 'has', name, sec })) === 'True',
    texts: () => run({ op: 'texts' }), shot: n => run({ op: 'shot', v: path.resolve(shots, n + '.png') }), end: () => p.stdin.end() };
}
const ui = arg('driver') ? require(path.resolve(arg('driver')))({ app, shots }) : psDriver();
let rest; const startRest = () => { if (arg('rest')) rest = spawn(arg('rest'), { shell: true, stdio: 'ignore', detached: process.platform !== 'win32', env: { ...process.env, SMM_CONFIG: arg('rest-config') } }); };
// السحابة الوهمية لازم ترد فعلاً (دخول غلط ⇒ success:false) قبل ما نفتح البرنامج — من غير كده الفشل كان بيبان كأنه من البرنامج
async function cloudUp() { let last = ''; for (let i = 0; i < 40; i++) { try { const r = await fetch(cloud + '/rest/v1/rpc/mirror_login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"p_user":"x","p_hash":"x"}' }), b = await r.text(); if (r.status === 200 && /"success": ?false/.test(b)) return [true, r.status]; last = r.status + ' ' + b.slice(0, 200); } catch (e) { last = String(e.cause || e).slice(0, 200); } await sleep(1000); } return [false, last]; }
let fake; const startFake = () => { fake = spawn(arg('fake'), { shell: true, stdio: 'ignore', detached: process.platform !== 'win32' }); };
// (0.3.5) تبديل وضع السحابة الوهمية وهي شغالة (ok · dbdown · …) — fake_cloud.cjs /_mode
const mode = async m => { const r = await fetch(cloud + '/_mode?m=' + m); return (await r.json()).mode === m; };
// نص الشريط (أو أي نص على الشاشة) خلال sec ثانية ⇒ النص الكامل المطابق أو null
const barSays = async (rx, sec) => { for (let i = 0; i < sec; i++) { const t = await ui.texts().catch(() => ''); const m = rx.exec(t); if (m) return m[0]; await sleep(1000); } return null; };
const stopFake = () => { if (!fake) return; if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(fake.pid), '/T', '/F']); else try { process.kill(-fake.pid); } catch { } fake = null; };
const smoke = (tag, env) => { const r = spawnSync(process.execPath, [path.join(__dirname, 'smoke.cjs'), GW, USER, PW], { encoding: 'utf8', env: { ...process.env, SMOKE_OUT: path.join(shots, tag), ...(env || {}) }, timeout: 240000 }); return [r.status === 0, r.status === 0 ? 'الدخول وفتح الصفحة بس — دوال الشاشات نفسها مش موجودة في السحابة الصغيرة' : (r.stderr || '').slice(-400)]; };
const security = () => { const pr = JSON.parse(fs.readFileSync(path.join(app, 'mirror.json'), 'utf8').replace(/^\uFEFF/, '')), port = pr.postgrestPort || pr.PostgrestPort || 3001; const r = spawnSync(process.execPath, [path.join(__dirname, 'security.cjs'), '--gw', GW, '--pgrst', String(port), '--user', USER, '--pass', PW], { encoding: 'utf8', timeout: 60000 }); console.log(r.stdout.replace(/^/gm, '    ')); return [r.status === 0, (r.stdout.match(/^✖.*/gm) || [(r.stderr || '').slice(-300)]).join(' | ').slice(0, 400)]; };
async function rpc(fn, body, tok) { const r = await fetch(GW + '/rest/v1/' + fn, { method: 'POST', headers: { 'content-type': 'application/json', ...(tok ? { Authorization: 'Bearer ' + tok } : {}) }, body: JSON.stringify(body) }); return [r.status, await r.text()]; }
// CDP خام على WebView2 (من غير connectOverCDP: بيطلب أوامر سياقات مش موجودة في WebView2)
const CDP = 'http://127.0.0.1:9222'; let last = '';
const pg = async () => { try { const l = await (await fetch(CDP + '/json/list', { signal: AbortSignal.timeout(4000) })).json(); return l.find(p => p.type === 'page' && p.url.startsWith('http') && !p.url.includes('/_mirror/render/doc/') && p.title !== 'SmartManagerMirror.Render') || null; } catch (e) { last = String(e.cause || e); return null; } };   // (0.3.7) مش صفحة محرك التحويل المخفي
const js = (p, x) => new Promise((res, rej) => { const w = new WebSocket(p.webSocketDebuggerUrl), t = setTimeout(() => { w.close(); rej(new Error('cdp timeout')); }, 8000); w.onopen = () => w.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: x, returnByValue: true } })); w.onmessage = m => { const d = JSON.parse(m.data); if (d.id === 1) { clearTimeout(t); w.close(); res(d.result && d.result.result && d.result.result.value); } }; w.onerror = () => { clearTimeout(t); rej(new Error('cdp ws')); }; });
const until = async (f, sec) => { for (let i = 0; i < sec; i++) { const p = await pg(); if (p && f(p)) return p; await sleep(1000); } return null; };
const loginVisible = async (p, sec) => { let vis = false; for (let i = 0; p && i < sec && !vis; i++) { vis = await js(await pg() || p, "(()=>{const e=document.querySelector('#loginUsername');return !!e&&e.offsetParent!==null})()").catch(() => false); if (!vis) await sleep(1000); } return vis; };
const smmProcs = () => ui.procs().filter(x => /^SmartManagerMirror/i.test(x));
// (0.4.5) جهاز متجهّز: اللوحة من جوه نافذة البرنامج للمدير بس (بنقلّد دخول المدير في الصفحة) — من غيرها الفتح من غير وسائط بيوصل لشاشة الدخول
async function openPanel(tag) { if (process.platform !== 'win32') return; const p = await until(() => true, 60); ok('شاشة الدخول جوه النافذة (' + tag + ')', await loginVisible(p, 60), p && p.url);
  ok('الجلسة القديمة اتشالت (' + tag + ')', await js(await pg() || p, "localStorage.getItem('authToken')") == null); ok('اللوحة مش ظاهرة من غير دخول (' + tag + ')', !(await ui.has('سجل التشغيل', 3)));
  await js(await pg() || p, "window.authToken='x';window.hasPermission=function(){return true};localStorage.setItem('authToken','zz');1"); ok('المدير ⇒ زر اللوحة (' + tag + ')', await ui.has('لوحة نسخة الويندوز', 20)); await ui.click('⚙ لوحة نسخة الويندوز'); ok('اللوحة اتفتحت (' + tag + ')', await ui.has('سجل التشغيل', 30)); await sleep(1000); }
async function exitApp(tag) { await ui.click('خروج'); await sleep(1500); await ui.shot(tag); await ui.msg('yes'); const t = Date.now(); let left = ['?']; while (Date.now() - t < 60000) { left = ui.procs(); if (!left.length) break; await sleep(1000); } ok('خروج نضيف من غير عمليات فاضلة (' + tag + ')', !left.length, left.join(',') || Math.round((Date.now() - t) / 1000) + ' ث'); }

(async () => {
  // (0.3.5) فحص «النت شغال؟» على السحابة الوهمية نفسها (/_net) ⇒ لما نوقفها كلها الحالة تبقى «مفيش إنترنت» مش «السحابة مش بترد» (الـrunner عنده نت حقيقي)
  const cfgPath = path.join(app, 'mirror.json'); if (!fs.existsSync(cfgPath)) fs.writeFileSync(cfgPath, JSON.stringify({ netProbeUrl: cloud + '/_net', autoUpdate: false }));
  startRest(); startFake(); ok('السحابة الوهمية بترد', ...await cloudUp()); ui.launch(); await sleep(6000);
  await ui.shot('01-first-run'); await ui.fill('link', cloud + '/umrah/'); await ui.fill('user', USER); await ui.fill('pw', 'wrong-pw'); if (backup) await ui.fill('dir', backup);
  await ui.click('ابدأ'); const said = await ui.has('كلمة السر غلط', 40); await sleep(1000); await ui.shot('02-first-run-wrong-password'); ok('كلمة سر غلط ⇒ رسالة واضحة والشاشة فاضلة ومفيش حاجة اتحفظت', said && !/التجهيز خلص/.test(readLog()));
  await ui.fill('pw', PW); await ui.shot('03-first-run-filled'); await ui.click('ابدأ');
  await waitLog(/التجهيز خلص/, 60); await waitLog(/Postgres شغال على/, 180); await sleep(1500); await ui.shot('04-first-sync');
  await waitLog(/أول مزامنة خلصت/, 600); ok('أول تشغيل: initdb + البنية + أول مزامنة', true, (/بذرة المخطط.*/.exec(readLog()) || [''])[0]);
  if (process.platform === 'win32') {   // (0.4.0) بعد أول مزامنة: أيقونة واحدة «Smart Manager» (--app)
    await waitLog(/أيقونة سطح المكتب اتعملت/, 60); const desk = path.join(process.env.USERPROFILE || '', 'Desktop'), lnks = ['Smart Manager.lnk', 'إعدادات Smart Manager.lnk'].map(f => fs.existsSync(path.join(desk, f)));
    ok('أيقونة واحدة على سطح المكتب (مفيش أيقونة إعدادات)', lnks[0] && !lnks[1], lnks.join(','));
    // WScript.Shell بيقرأ الاختصار بـ ANSI (العربي بيبقى ?) ⇒ Shell.Application (Unicode) لكل .lnk على سطح المكتب، والنتيجة JSON بـ base64
    const ps1 = path.join(shots, 'lnk.ps1'); fs.writeFileSync(ps1, "$sh = New-Object -ComObject Shell.Application; $ns = $sh.NameSpace('" + desk.replace(/'/g, "''") + "'); $o = @(); foreach ($it in @($ns.Items())) { if ($it.IsLink) { $l = $it.GetLink; $ip = ''; $null = $l.GetIconLocation([ref]$ip); $o += @{ f = [string]$it.Name; t = [string]$l.Path; a = [string]$l.Arguments; i = $ip } } }; [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes((ConvertTo-Json -Compress -InputObject @($o))))", 'utf8');
    const r = spawnSync('pwsh', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', ps1], { encoding: 'utf8' }); let arr = []; try { arr = JSON.parse(Buffer.from((r.stdout || '').trim(), 'base64').toString('utf8')); } catch { }
    const byName = (n) => arr.find(x => x.f === n || x.f === n.replace(/\.lnk$/, '')) || {}, L1 = byName('Smart Manager.lnk'); const ls = [L1].map(x => (x.t || '') + ' ' + (x.a || '') + ' | ' + (x.i || ''));
    ok('أيقونة Smart Manager ⇒ exe --app', /SmartManagerMirror\.exe --app \| .*SmartManagerMirror\.exe/.test(ls[0] || ''), ls.join(' // '));
  }
  await waitLog(/النسخة اليومية ✓ .*/, 180); await sleep(3000); await ui.shot('05-main-window');
  ok('الواجهة بالمتصفح من البوابة + دخول محلي', ...smoke('browser'));
  const [, lg] = await rpc('rpc/app_login', { p_user: USER, p_hash: crypto.createHash('sha256').update(PW).digest('hex') }), tok = (JSON.parse(lg).token || '');
  ok('قفل البوابة: رمز/موقع غريب/منفذ مباشر', ...security());
  for (const [f, b] of [['rpc/rw_call', { p_fn: 'x', p_args: [] }], ['demo_people', { id: 1, name: 'zz' }], ['rpc/demo_visit', {}]]) { const [st, tx] = await rpc(f, b, tok); ok('الكتابة مرفوضة: ' + f, st === 400 && JSON.parse(tx).message.includes('للعرض بس'), String(st)); }
  const cnt = async want => { const r = await rpc('rpc/demo_count', {}, tok); return r[0] === 200 && +r[1] === want; }; ok('عدد الصفوف بعد البذرة = 1200', await cnt(1200));
  { const m = readLog().length; await ui.click('إيقاف الخدمات'); await waitLog(/Postgres اتقفل/, 60, m); await sleep(1500); const m2 = readLog().length; await ui.click('تشغيل الخدمات'); ok('إيقاف ثم تشغيل: الخدمات كلها رجعت', await waitLog(/البوابة شغالة/, 90, m2)); await sleep(1500); }   // (0.3.2)
  let n = readLog().length; const d = spawnSync(arg('delta'), { shell: true, encoding: 'utf8' }); ok('السحابة الوهمية: تغييرات اليوم', d.status === 0, (d.stderr || '').slice(-200));
  await ui.click('مزامنة الآن'); ok('فرق اليوم وصل', await waitLog(/المزامنة ✓ .* 1 يوم فرق.*/, 90, n));
  // (0.3.6) الإعدادات من جوه البرنامج: المستخدم التجريبي مدير ⇒ تبويب «نسخة الجهاز (Windows)» موجود، و«مزامنة الآن» منه بتبدأ مزامنة فعلية (سطر في السجل)
  n = readLog().length; ok('تبويب «نسخة الجهاز (Windows)» في الإعدادات + مزامنة الآن منه', ...smoke('browser-admin', { SMOKE_MIRS: '1' })); ok('المزامنة من التبويب اتسجّلت في السجل', await waitLog(/الإعدادات من داخل البرنامج: مزامنة الآن[\s\S]*المزامنة (✓|شغّالة)/, 90, n));
  n = readLog().length; await ui.click('فحص التطابق'); ok('فحص التطابق: كل الجداول زي السحابة', await waitLog(/فحص التطابق ✓ .*/, 60, n)); await sleep(1500); await ui.shot('05b-verify'); await ui.msg('ok');
  const dir = backup || path.join(app, 'backups'), file = fs.readdirSync(dir).filter(f => f.endsWith('.dump')).sort().pop(); ok('ملف النسخة موجود', !!file, file + ' ' + (fs.statSync(path.join(dir, file)).size / 1048576).toFixed(1) + ' MB');
  n = readLog().length; await ui.click('استرجاع نسخة…'); await sleep(2500); await ui.file(path.join(dir, file)); ok('الاسترجاع', await waitLog(/الاسترجاع ✓.*/, 240, n)); await sleep(1500); await ui.shot('06-restore'); const phone = async id => { const r = await rpc('rpc/demo_phone', { p_id: id }, tok); if (r[0] !== 200) throw new Error('demo_phone ' + r); return JSON.parse(r[1]); };
  ok('قبل التبديل: صف متعدّل ومحذوف زي السحابة', await phone(7) === '0111111111' && await phone(9) === '' && await phone(5001) === '0122222222');
  await ui.msg('yes'); await waitLog(/القاعدة المسترجعة بقت هي الحالية/, 90, n); await sleep(3000); ok('بعد التبديل: بيانات النسخة القديمة رجعت', await phone(7) === '01000000007' && await phone(9) === '01000000009' && await phone(5001) === ''); ok('القفل ثابت بعد الاسترجاع', ...security()); await ui.msg('ok');
  n = readLog().length; await sleep(1000); await ui.click('مزامنة الآن'); ok('بعد الاسترجاع: فرق اليوم اتعوّض', await waitLog(/المزامنة ✓ .* 1 يوم فرق.*/, 90, n)); ok('الصفوف اتعوّضت صح', await phone(7) === '0111111111' && await phone(9) === '' && await phone(5001) === '0122222222'); ok('الواجهة شغالة على القاعدة المسترجعة', ...smoke('browser-restored'));
  let wvErr = null;
  if (!has('no-webview')) try {
    await ui.click('فتح البرنامج (النسخة المحلية)');
    const p1 = await until(() => true, 40);
    if (!p1) console.log('تشخيص WebView2: ' + last + ' · ' + spawnSync('pwsh', ['-NoProfile', '-Command', "Get-CimInstance Win32_Process -Filter \"Name='msedgewebview2.exe'\" | Where-Object { $_.CommandLine -notmatch '--type=' } | ForEach-Object { $_.CommandLine }; netstat -ano | Select-String 9222"], { encoding: 'utf8' }).stdout.slice(0, 1500));
    ok('WebView2 اشتغل', !!p1); ok('متصل ⇒ صفحة البرنامج الأونلاين', !!await until(p => p.url.startsWith(cloud + '/umrah'), 20)); await ui.shot('07-window-online');
    if (process.platform === 'win32') {   // (0.4.2) الأونلاين: البرنامج جوه إطار الغلاف (iframe#app srcdoc) ⇒ الزر لازم يظهر للمدير بس، ورقم النسخة في الشريط
      const vt = await barSays(/نسخة الويندوز \d+\.\d+\.\d+/, 15); ok('رقم نسخة الويندوز في الشريط', !!vt, vt || '');
      const fr = perm => js(p1, "(()=>{const o=document.getElementById('app');if(o)o.remove();const f=document.createElement('iframe');f.id='app';f.srcdoc='<script>window.authToken=\"x\";function hasPermission(p){return " + perm + "}<\/script>';document.body.appendChild(f);return 1})()");
      await fr("p!==\\'admin\\'"); await sleep(4000); ok('أونلاين: مستخدم عادي ⇒ زر اللوحة مخفي', !(await ui.has('لوحة نسخة الويندوز', 4)));
      await fr('true'); ok('أونلاين: المدير جوه الإطار ⇒ زر اللوحة ظهر', await ui.has('لوحة نسخة الويندوز', 15)); await ui.shot('07b-online-admin-button'); await js(p1, "document.getElementById('app').remove();1");
    }
    // (0.3.7) بعد ما نافذة البرنامج فتحت (متصفحها هو اللي ماسك منفذ التشخيص 9222) — محرك التحويل المخفي بيتعمل هنا لأول مرة فمش بياخد المنفذ
  n = readLog().length; ok('PDF وصورة من محرك الجهاز (WebView2 مخفي) من غير السحابة', ...smoke('browser-render', { SMOKE_LRENDER: '1', SMOKE_CLOUD: cloud })); ok('التحويل المحلي اتسجّل في السجل (pdf ✓ و png ✓)', /التحويل المحلي: pdf ✓/.test(readLog(n)) && /التحويل المحلي: png ✓/.test(readLog(n)), (readLog(n).match(/التحويل المحلي:[^\n]*/g) || []).join(' | ').slice(0, 300));
    // (0.3.5) القاعدة واقعة ودالة app شغالة (dbdown) ⇒ «السحابة مش بترد» (مش «مفيش إنترنت») والنافذة اتحوّلت لوحدها للمحلي من غير ضغط
    ok('السحابة الوهمية ⇒ dbdown', await mode('dbdown'));
    const t1 = await barSays(/🟠[^|]*السحابة \(قاعدة البيانات\) مش بترد[^|]*/, 90); ok('الشريط بيقول السحابة مش بترد (برتقاني)', !!t1, (t1 || '').slice(0, 80)); ok('الشريط ما بيقولش مفيش إنترنت', !/مفيش إنترنت/.test(t1 || ''));
    const p2 = await until(p => p.url.startsWith(GW), 60); const vis = await loginVisible(p2, 60);
    ok('السحابة مش بترد ⇒ النافذة اتحوّلت لوحدها للشاشة المحلية', vis, p2 && p2.url); await sleep(1500); await ui.shot('08-window-cloud-down');
    ok('السحابة الوهمية ⇒ ok', await mode('ok')); const back = await until(p => p.url.startsWith(cloud + '/umrah'), 90);
    ok('السحابة ردّت ⇒ رجعت لوحدها للبرنامج الأونلاين', !!back && !!await barSays(/🟢 متصل — بتشتغل على السحابة/, 30), back && back.url); await ui.shot('08b-window-back-online');
    stopFake(); const t2 = await barSays(/🔴 مفيش إنترنت[^|]*/, 90); ok('السحابة والنت واقفين ⇒ الشريط بيقول مفيش إنترنت (أحمر)', !!t2, (t2 || '').slice(0, 60));
    const p3 = await until(p => p.url.startsWith(GW), 60); ok('مفيش إنترنت ⇒ الشاشة المحلية جوه نافذة البرنامج', await loginVisible(p3, 60), p3 && p3.url); await sleep(1500); await ui.shot('09-window-offline');
  } catch (e) { wvErr = e; console.error('✖ (نكمّل الباقي) ' + e.message); await ui.shot('99-webview').catch(() => { }); }
  stopFake();
  await exitApp('10-exit');
  n = readLog().length; ui.launch(); await waitLog(/البوابة شغالة/, 120, n); await sleep(4000); await ui.shot('11-reopened-offline'); ok('فتح تاني من غير نت: الواجهة والدخول شغالين', ...smoke('browser-offline')); ok('القفل ثابت أوفلاين', ...security()); ok('من غير إعادة تجهيز', !/initdb|التجهيز خلص|ملفات الترحيل/.test(readLog(n)));
  if (!has('no-webview')) await openPanel('فتح تاني');
  await exitApp('12-exit2');
  if (!has('no-webview')) try {
    // (0.3.4) أيقونة «Smart Manager» (--app): مفيش لوحة حالة — «جارٍ التشغيل…» ثم نافذة البرنامج بشاشة الدخول (أوفلاين ⇒ المحلي)
    n = readLog().length; ui.launch(['--app']); await sleep(2500); await ui.shot('13-app-splash');
    await waitLog(/البوابة شغالة/, 120, n); ok('--app: نافذة البرنامج اتفتحت لوحدها', await ui.has('Smart Manager Pro', 90));
    const p3 = await until(p => p.url.startsWith(GW), 60); ok('--app: شاشة الدخول جوه النافذة', await loginVisible(p3, 60), p3 && p3.url); await sleep(1000); await ui.shot('14-app-mode');
    console.log('    لوحة الحالة ظاهرة؟ ' + (await ui.has('سجل التشغيل', 2)) + ' (المفروض False)');
    ui.launch(['--app']); await sleep(5000); const smm = smmProcs(); ok('--app مرتين ⇒ نفس النسخة (عملية واحدة)', smm.length === 1, smm.length + ' عملية');
    ui.launch([]); await sleep(4000); ok('الملف من غير وسائط والبرنامج شغال ⇒ مش لوحة الحالة (محتاجة دخول المدير)', !(await ui.has('سجل التشغيل', 4)));
    // (0.4.0) زر اللوحة فوق نافذة البرنامج: مخفي لغير المدير، وبيظهر للمدير وبيفتح اللوحة (بنقلّد الدخول في الصفحة نفسها)
    if (process.platform === 'win32') {
      ok('زر اللوحة مخفي قبل دخول المدير', !(await ui.has('لوحة نسخة الويندوز', 5))); const p4 = await pg();
      await js(p4, "window.__hp=window.hasPermission;window.authToken='x';window.hasPermission=function(p){return p!=='admin'};1"); await sleep(4000); ok('مستخدم عادي ⇒ الزر مخفي', !(await ui.has('لوحة نسخة الويندوز', 5)));
      await js(p4, "window.hasPermission=function(){return true};1"); ok('المدير ⇒ الزر ظهر', await ui.has('لوحة نسخة الويندوز', 15)); await ui.shot('14b-admin-button');
      await ui.click('⚙ لوحة نسخة الويندوز'); ok('الزر بيفتح اللوحة من جوه البرنامج', await ui.has('سجل التشغيل', 30)); await sleep(1000); await ui.shot('14c-panel-from-app');
      await js(p4, "window.hasPermission=window.__hp;window.authToken='';1").catch(() => { });
    }
    await exitApp('16-exit-app');
    if (arg('update-src')) {   // (0.4.0) تحديث النسخة فعلاً على ويندوز: نفس البناء متقدّم كإصدار 9.9.9 من سيرفر على الجهاز ⇒ زر اللوحة ⇒ تنزيل/بصمة/تبديل ⇒ إعادة فتح لوحدها وبيانات الجهاز زي ما هي
      const zip = path.resolve(shots, '..', 'SmartManagerMirror-9.9.9.zip'); const z = spawnSync('tar', ['-a', '-cf', zip, '-C', path.resolve(arg('update-src')), '.'], { encoding: 'utf8' }); ok('ملف التحديث التجريبي', z.status === 0, (z.stderr || '').slice(0, 200));
      const hash = await new Promise((res, rej) => { const h = crypto.createHash('sha256'); fs.createReadStream(zip).on('data', d => h.update(d)).on('end', () => res(h.digest('hex'))).on('error', rej); }), size = fs.statSync(zip).size;
      const srv = require('node:http').createServer((q, r) => { if (q.url === '/manifest.json') return r.end(JSON.stringify({ ver: '9.9.9', file: path.basename(zip), size, sha256: hash, pg: 17 })); if (q.url === '/' + path.basename(zip)) { r.writeHead(200, { 'content-length': size }); return fs.createReadStream(zip).pipe(r); } r.writeHead(404).end(); }); await new Promise(r => srv.listen(19955, '127.0.0.1', r)); process.env.SMM_UPDATE_URL = 'http://127.0.0.1:19955/';
      const keep = ['mirror.json', 'secrets.dat', 'data/pg/PG_VERSION'].map(f => path.join(app, f)), sig = () => keep.map(f => crypto.createHash('md5').update(fs.readFileSync(f)).digest('hex')).join(), s0 = sig(); fs.writeFileSync(path.join(app, 'guide', 'old-marker.txt'), 'x');
      n = readLog().length; ui.launch(['--tray']); await waitLog(/البوابة شغالة/, 120, n); await sleep(6000); ok('التشغيل مع ويندوز (--tray): ولا شاشة ظهرت', !(await ui.has('Smart Manager Pro', 4)) && !(await ui.has('سجل التشغيل', 3))); await ui.shot('16b-tray-only');
      ui.launch(); await openPanel('بعد الخلفية'); const n2 = readLog().length;
      await ui.click('تحديث النسخة'); ok('اللوحة لقت الإصدار الجديد', await ui.has('متاح إصدار 9.9.9', 40)); await ui.shot('17-update-ask'); await ui.msg('yes');
      await waitLog(/اتبدّلت ✓/, 300, n2).catch(async e => { try { console.log('الشاشة: ' + await ui.texts()); } catch { } throw e; }); const n3 = readLog().length; await waitLog(/البوابة شغالة/, 180, n3); ok('البرنامج رجع يشتغل لوحده بعد التبديل', smmProcs().length === 1, smmProcs().join(','));
      ok('الملفات اتبدّلت والسابقة محفوظة', !fs.existsSync(path.join(app, 'guide', 'old-marker.txt')) && fs.existsSync(path.join(app, 'update', 'old', 'guide', 'old-marker.txt')) && fs.existsSync(path.join(app, 'update', 'old', 'SmartManagerMirror.exe')));
      ok('إعدادات وأسرار وبيانات الجهاز زي ما هي', sig() === s0); ok('الدخول شغال بعد التحديث', ...smoke('after-update')); await ui.shot('18-after-update'); srv.close(); delete process.env.SMM_UPDATE_URL; await openPanel('بعد التحديث'); await exitApp('19-exit-updated');
    }
  } catch (e) { wvErr = wvErr || e; console.error('✖ (وضع --app) ' + e.message); await ui.shot('99-app-mode').catch(() => { }); try { if (smmProcs().length) await exitApp('99-exit-app'); } catch { } }
  const secret = /eyJ[A-Za-z0-9_-]{10,}\.|mirror123/.exec(readLog()); ok('السجل من غير أسرار', !secret);
  if (wvErr) throw wvErr;
})().then(() => 0, async e => { console.error('✖ ' + (e.stack || e)); try { console.error('آخر سطور سجل البرنامج:\n' + readLog().split('\n').slice(-40).join('\n')); } catch { } try { if (ui.texts) console.error('المكتوب على الشاشة: ' + (await ui.texts()).slice(0, 1500)); } catch { } try { await ui.shot('99-failure'); } catch { } return 1; }).then(async c => { stopFake(); if (rest) { fake = rest; stopFake(); } ui.end && ui.end(); fs.writeFileSync(path.join(shots, 'results.json'), JSON.stringify(results, null, 1)); try { fs.copyFileSync(log, path.join(shots, 'mirror.log')); } catch { } console.log((c ? 'E2E FAIL' : 'E2E OK') + ' — ' + results.filter(r => r[1]).length + ' فحص نجح'); process.exit(c); });
