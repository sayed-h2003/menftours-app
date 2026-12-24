// Local Mirror — اختبار كامل للبرنامج المبني (SmartManagerMirror.exe) على سحابة وهمية (fake_cloud.cjs — بيانات مخترعة، عمره ما بيلمس القاعدة الحقيقية)
//   node e2e_app.cjs --app <فولدر البرنامج> --cloud http://127.0.0.1:19900 --fake "<أمر تشغيل السحابة الوهمية>" --rest "<أمر PostgREST السحابة الوهمية>" --rest-config <mirror.json> --delta "<أمر فرق اليوم>" --shots <فولدر> --backup <فولدر النسخ> [--driver x.cjs] [--no-webview]
// الخطوات: أول تشغيل (كلمة سر غلط ثم صح) ⇒ initdb + أول مزامنة ⇒ الواجهة بالمتصفح ⇒ رفض الكتابة ⇒ فرق يوم ⇒ نسخة ⇒ استرجاع + تبديل ⇒ WebView2 أونلاين/أوفلاين ⇒ خروج نضيف ⇒ فتح تاني من غير نت ⇒ خروج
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
  return { launch: () => spawn(path.join(app, 'SmartManagerMirror.exe'), [], { cwd: app, detached: true, stdio: 'ignore', env: { ...process.env, SMM_CONFIG: '', WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: '--remote-debugging-port=9222' } }).unref(),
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
const stopFake = () => { if (!fake) return; if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(fake.pid), '/T', '/F']); else try { process.kill(-fake.pid); } catch { } fake = null; };
const smoke = tag => { const r = spawnSync(process.execPath, [path.join(__dirname, 'smoke.cjs'), GW, USER, PW], { encoding: 'utf8', env: { ...process.env, SMOKE_OUT: path.join(shots, tag) }, timeout: 240000 }); return [r.status === 0, r.status === 0 ? 'الدخول وفتح الصفحة بس — دوال الشاشات نفسها مش موجودة في السحابة الصغيرة' : (r.stderr || '').slice(-400)]; };
const security = () => { const pr = JSON.parse(fs.readFileSync(path.join(app, 'mirror.json'), 'utf8').replace(/^\uFEFF/, '')), port = pr.postgrestPort || pr.PostgrestPort || 3001; const r = spawnSync(process.execPath, [path.join(__dirname, 'security.cjs'), '--gw', GW, '--pgrst', String(port), '--user', USER, '--pass', PW], { encoding: 'utf8', timeout: 60000 }); console.log(r.stdout.replace(/^/gm, '    ')); return [r.status === 0, (r.stdout.match(/^✖.*/gm) || [(r.stderr || '').slice(-300)]).join(' | ').slice(0, 400)]; };
async function rpc(fn, body, tok) { const r = await fetch(GW + '/rest/v1/' + fn, { method: 'POST', headers: { 'content-type': 'application/json', ...(tok ? { Authorization: 'Bearer ' + tok } : {}) }, body: JSON.stringify(body) }); return [r.status, await r.text()]; }
async function exitApp(tag) { await ui.click('خروج'); await sleep(1500); await ui.shot(tag); await ui.msg('yes'); const t = Date.now(); let left = ['?']; while (Date.now() - t < 60000) { left = ui.procs(); if (!left.length) break; await sleep(1000); } ok('خروج نضيف من غير عمليات فاضلة (' + tag + ')', !left.length, left.join(',') || Math.round((Date.now() - t) / 1000) + ' ث'); }

(async () => {
  startRest(); startFake(); ok('السحابة الوهمية بترد', ...await cloudUp()); ui.launch(); await sleep(6000);
  await ui.shot('01-first-run'); await ui.fill('link', cloud + '/umrah/'); await ui.fill('user', USER); await ui.fill('pw', 'wrong-pw'); if (backup) await ui.fill('dir', backup);
  await ui.click('ابدأ'); const said = await ui.has('كلمة السر غلط', 40); await sleep(1000); await ui.shot('02-first-run-wrong-password'); ok('كلمة سر غلط ⇒ رسالة واضحة والشاشة فاضلة ومفيش حاجة اتحفظت', said && !/التجهيز خلص/.test(readLog()));
  await ui.fill('pw', PW); await ui.shot('03-first-run-filled'); await ui.click('ابدأ');
  await waitLog(/التجهيز خلص/, 60); await waitLog(/Postgres شغال على/, 180); await sleep(1500); await ui.shot('04-first-sync');
  await waitLog(/أول مزامنة خلصت/, 600); ok('أول تشغيل: initdb + البنية + أول مزامنة', true, (/بذرة المخطط.*/.exec(readLog()) || [''])[0]);
  await waitLog(/النسخة اليومية ✓ .*/, 180); await sleep(3000); await ui.shot('05-main-window');
  ok('الواجهة بالمتصفح من البوابة + دخول محلي', ...smoke('browser'));
  const [, lg] = await rpc('rpc/app_login', { p_user: USER, p_hash: crypto.createHash('sha256').update(PW).digest('hex') }), tok = (JSON.parse(lg).token || '');
  ok('قفل البوابة: رمز/موقع غريب/منفذ مباشر', ...security());
  for (const [f, b] of [['rpc/rw_call', { p_fn: 'x', p_args: [] }], ['demo_people', { id: 1, name: 'zz' }], ['rpc/demo_visit', {}]]) { const [st, tx] = await rpc(f, b, tok); ok('الكتابة مرفوضة: ' + f, st === 400 && JSON.parse(tx).message.includes('للعرض بس'), String(st)); }
  const cnt = async want => { const r = await rpc('rpc/demo_count', {}, tok); return r[0] === 200 && +r[1] === want; }; ok('عدد الصفوف بعد البذرة = 1200', await cnt(1200));
  let n = readLog().length; const d = spawnSync(arg('delta'), { shell: true, encoding: 'utf8' }); ok('السحابة الوهمية: تغييرات اليوم', d.status === 0, (d.stderr || '').slice(-200));
  await ui.click('مزامنة الآن'); ok('فرق اليوم وصل', await waitLog(/المزامنة ✓ .* 1 يوم فرق.*/, 90, n));
  const dir = backup || path.join(app, 'backups'), file = fs.readdirSync(dir).filter(f => f.endsWith('.dump')).sort().pop(); ok('ملف النسخة موجود', !!file, file + ' ' + (fs.statSync(path.join(dir, file)).size / 1048576).toFixed(1) + ' MB');
  n = readLog().length; await ui.click('استرجاع نسخة…'); await sleep(2500); await ui.file(path.join(dir, file)); ok('الاسترجاع', await waitLog(/الاسترجاع ✓.*/, 240, n)); await sleep(1500); await ui.shot('06-restore'); const phone = async id => { const r = await rpc('rpc/demo_phone', { p_id: id }, tok); if (r[0] !== 200) throw new Error('demo_phone ' + r); return JSON.parse(r[1]); };
  ok('قبل التبديل: صف متعدّل ومحذوف زي السحابة', await phone(7) === '0111111111' && await phone(9) === '' && await phone(5001) === '0122222222');
  await ui.msg('yes'); await waitLog(/القاعدة المسترجعة بقت هي الحالية/, 90, n); await sleep(3000); ok('بعد التبديل: بيانات النسخة القديمة رجعت', await phone(7) === '01000000007' && await phone(9) === '01000000009' && await phone(5001) === ''); ok('القفل ثابت بعد الاسترجاع', ...security()); await ui.msg('ok');
  n = readLog().length; await sleep(1000); await ui.click('مزامنة الآن'); ok('بعد الاسترجاع: فرق اليوم اتعوّض', await waitLog(/المزامنة ✓ .* 1 يوم فرق.*/, 90, n)); ok('الصفوف اتعوّضت صح', await phone(7) === '0111111111' && await phone(9) === '' && await phone(5001) === '0122222222'); ok('الواجهة شغالة على القاعدة المسترجعة', ...smoke('browser-restored'));
  if (!has('no-webview')) {
    const { chromium } = require('playwright'); await ui.click('فتح البرنامج (النسخة المحلية)'); let b; for (let i = 0; i < 40 && !b; i++) { try { b = await chromium.connectOverCDP('http://127.0.0.1:9222'); } catch { await sleep(1000); } } ok('WebView2 اشتغل', !!b);
    const pg = () => b.contexts().flatMap(c => c.pages()).find(p => p.url().startsWith('http')); for (let i = 0; i < 30 && !pg(); i++) await sleep(1000);
    ok('متصل ⇒ صفحة البرنامج الأونلاين', pg() && pg().url().startsWith(cloud + '/umrah'), pg() && pg().url()); await ui.shot('07-window-online');
    stopFake(); ok('الشريط بيقول النت مقطوع', await ui.has('النت مقطوع', 90)); await ui.shot('08-window-net-lost'); await ui.clickat('النت مقطوع');
    for (let i = 0; i < 60 && !(pg() && pg().url().startsWith(GW)); i++) await sleep(1000); await pg().waitForSelector('#loginUsername', { state: 'visible', timeout: 60000 }); await sleep(1500); ok('أوفلاين ⇒ الشاشة المحلية جوه نافذة البرنامج', true, pg().url()); await ui.shot('09-window-offline'); await b.close().catch(() => { });
  }
  stopFake();
  await exitApp('10-exit');
  n = readLog().length; ui.launch(); await waitLog(/البوابة شغالة/, 120, n); await sleep(4000); await ui.shot('11-reopened-offline'); ok('فتح تاني من غير نت: الواجهة والدخول شغالين', ...smoke('browser-offline')); ok('القفل ثابت أوفلاين', ...security()); ok('من غير إعادة تجهيز', !/initdb|التجهيز خلص|ملفات الترحيل/.test(readLog(n)));
  await exitApp('12-exit2');
  const secret = /eyJ[A-Za-z0-9_-]{10,}\.|mirror123/.exec(readLog()); ok('السجل من غير أسرار', !secret);
})().then(() => 0, async e => { console.error('✖ ' + (e.stack || e)); try { if (ui.texts) console.error('المكتوب على الشاشة: ' + (await ui.texts()).slice(0, 1500)); } catch { } try { await ui.shot('99-failure'); } catch { } return 1; }).then(async c => { stopFake(); if (rest) { fake = rest; stopFake(); } ui.end && ui.end(); fs.writeFileSync(path.join(shots, 'results.json'), JSON.stringify(results, null, 1)); try { fs.copyFileSync(log, path.join(shots, 'mirror.log')); } catch { } console.log((c ? 'E2E FAIL' : 'E2E OK') + ' — ' + results.filter(r => r[1]).length + ' فحص نجح'); process.exit(c); });
