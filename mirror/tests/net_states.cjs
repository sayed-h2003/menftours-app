// كشف الاتصال بتلات حالات (0.3.4 · Online.cs) من بره، على السحابة الوهمية: ok ⇒ dbdown/down/503/slow ⇒ cloud_down ⇒ nonet ⇒ no_internet ⇒ ok (رجوع تلقائي)
//   node mirror/tests/net_states.cjs --host <mirror-host> [--port 19877] [--gw 18977]   (PostgREST وهمي صغير جوه السكربت بيرد على HEAD app_config)
//   بيفحص: أمر `mirror-host net` لكل وضع · البوابة الحية: /_mirror/status (net/netText) · 503 على /functions/v1 برسالة الحالة · الشريط جوه الصفحة (#mirrNet) · الرجوع لـ ok لوحده
const { spawn, execFileSync } = require('node:child_process'), fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : d; };
const host = arg('host'), port = +arg('port', 19877), gwPort = +arg('gw', 18977), restPort = port + 1, root = path.resolve(__dirname, '../..'), sleep = ms => new Promise(r => setTimeout(r, ms));
if (!host || !fs.existsSync(host)) { console.error('--host <mirror-host> لازم'); process.exit(2); }
let fails = 0; const ok = (n, c, x = '') => { console.log((c ? '✔ ' : '✘ ') + n + (x ? ' — ' + x : '')); if (!c) fails++; };
// PostgREST وهمي (وصل = القاعدة شغالة) في عملية لوحده: execFileSync بيوقف حلقة الأحداث هنا فما ينفعش يرد من نفس العملية
const rest = spawn(process.execPath, ['-e', `require('node:http').createServer((q, s) => { s.writeHead(q.headers.authorization ? 200 : 401, { 'Content-Type': 'application/json', 'Content-Length': '0' }); s.end(); }).listen(${restPort}, '127.0.0.1')`], { stdio: 'ignore' });
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'netst')); const cfg = path.join(dir, 'mirror.json');
fs.writeFileSync(cfg, JSON.stringify({ port: gwPort, pgPort: 1, postgrestPort: 1, mode: 'auto', cloudUrl: 'http://127.0.0.1:' + port, cloudAnon: 'x.y.z', netProbeUrl: 'http://127.0.0.1:' + port + '/_net', appHtmlPath: path.join(root, 'index_web.html') }));
const fake = spawn(process.execPath, [path.join(__dirname, 'fake_cloud.cjs'), '--port', String(port), '--rest', 'http://127.0.0.1:' + restPort, '--html', path.join(root, 'index_web.html')], { stdio: 'ignore' });
const mode = async m => { for (let i = 0; ; i++) try { await fetch(`http://127.0.0.1:${port}/_mode?m=${m}`, { headers: { connection: 'close' } }); return; } catch (e) { if (i > 2) throw e; await sleep(300); } };
const net = () => execFileSync(host, ['net'], { env: { ...process.env, SMM_CONFIG: cfg }, encoding: 'utf8' }).trim();
(async () => {
  await sleep(800);
  for (const [m, want] of [['ok', 'ok'], ['dbdown', 'cloud_down rest 503'], ['503', 'cloud_down app 503 · rest 503'], ['down', 'cloud_down app HttpRequestException'], ['nonet', 'no_internet app HttpRequestException'], ['ok', 'ok']]) { await mode(m); const r = net(); ok(`mirror-host net @${m} ⇒ ${r}`, r.startsWith(want)); }
  await mode('slow'); const t0 = Date.now(); const r = net(); ok(`slow ⇒ ${r} (${Math.round((Date.now() - t0) / 1000)}s)`, r.startsWith('cloud_down app مهلة') && Date.now() - t0 < 20000);
  // البوابة الحية
  await mode('dbdown'); const gw = spawn(host, ['gateway'], { env: { ...process.env, SMM_CONFIG: cfg }, stdio: ['ignore', 'pipe', 'pipe'] }); let out = ''; gw.stdout.on('data', d => out += d); gw.stderr.on('data', d => out += d);
  for (let i = 0; i < 60 && !/READY/.test(out); i++) await sleep(250);
  const st = async () => (await (await fetch(`http://127.0.0.1:${gwPort}/_mirror/status`)).json());
  for (let i = 0; i < 40 && (await st()).net !== 'cloud_down'; i++) await sleep(250);
  let j = await st(); ok('status.net = cloud_down وبسببه', j.net === 'cloud_down' && /مش بترد/.test(j.netText) && j.netWhy.length > 0, j.net + ' ' + j.netWhy);   // السبب بالظبط اتفحص فوق بأمر net (أول فحص ممكن يلحق زحمة الجهاز)
  let r5 = await fetch(`http://127.0.0.1:${gwPort}/functions/v1/tg`, { method: 'POST', headers: { Authorization: 'Bearer x' } }); let b = await r5.json(); ok('/functions/v1 ⇒ 503 برسالة السحابة', r5.status === 503 && b.net === 'cloud_down' && /السحابة لا تستجيب/.test(b.msg), r5.status + ' ' + b.msg);
  let banner = '(no browser)'; try { const { chromium } = require('playwright'); const br = await chromium.launch(), p = await br.newPage(); await p.route('**/*', q => new URL(q.request().url()).hostname === '127.0.0.1' ? q.continue() : q.abort()); await p.goto(`http://127.0.0.1:${gwPort}/`, { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(3000); banner = await p.evaluate(() => (document.getElementById('mirrNet') || {}).textContent || '(none)'); await br.close(); ok('الشريط جوه الصفحة بيقول السحابة مش بترد', /مش بترد/.test(banner), banner.slice(0, 60)); } catch (e) { console.log('ℹ الشريط: من غير Playwright — ' + e.message.slice(0, 60)); }
  await mode('ok'); const t1 = Date.now(); for (let i = 0; i < 200 && (await st()).net !== 'ok'; i++) await sleep(250); j = await st(); ok(`الرجوع لـ ok لوحده (${Math.round((Date.now() - t1) / 1000)}s)`, j.net === 'ok' && j.online === true);
  gw.kill(); fake.kill(); rest.kill(); fs.rmSync(dir, { recursive: true, force: true });
  console.log(fails ? `✘ ${fails} فشل` : '✔ net_states OK'); process.exit(fails ? 1 : 0);
})().catch(e => { console.error('✘', e); fake.kill(); process.exit(2); });
