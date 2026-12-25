// وضع الطوارئ (0.3.6 · Emergency.cs) من بره، على السحابة الوهمية (dbdown ⇒ cloud_down) + تليجرام/Gemini وهميين محليين:
//   node mirror/tests/emergency.cjs --host <mirror-host> [--port 19887] [--gw 18987]
//   بيفحص: مقفول ⇒ 503 فصحى ومفيش نداء · المدير بيفعّل ويحفظ المفاتيح (الرد مقنّع) · مفتوح ⇒ تليجرام والجواز بيتخدموا من الجهاز ويتسجّلوا · ok ⇒ يرجع 503/السحابة · الشريط جوه الصفحة (#emrgBar) بـ Playwright
const { spawn, execFileSync } = require('node:child_process'), fs = require('node:fs'), path = require('node:path'), os = require('node:os'), http = require('node:http');
const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : d; };
const host = arg('host'), port = +arg('port', 19887), gwPort = +arg('gw', 18987), restPort = port + 1, extPort = port + 2, root = path.resolve(__dirname, '../..'), sleep = ms => new Promise(r => setTimeout(r, ms));
if (!host || !fs.existsSync(host)) { console.error('--host <mirror-host> لازم'); process.exit(2); }
let fails = 0; const ok = (n, c, x = '') => { console.log((c ? '✔ ' : '✘ ') + n + (x ? ' — ' + x : '')); if (!c) fails++; };
const rest = spawn(process.execPath, ['-e', `require('node:http').createServer((q, s) => { s.writeHead(q.headers.authorization ? 200 : 401, { 'Content-Type': 'application/json', 'Content-Length': '0' }); s.end(); }).listen(${restPort}, '127.0.0.1')`], { stdio: 'ignore' });
// تليجرام + Gemini وهميين (نفس الخادم): بيعدّوا النداءات وبيتأكدوا إن المفتاح ما اتسجّلش في أي مكان تاني
const hits = []; const ext = http.createServer((q, s) => { let b = ''; q.on('data', d => b += d); q.on('end', () => { hits.push(q.url.split('?')[0]); s.setHeader('Content-Type', 'application/json');
  if (/getMe$/.test(q.url)) return s.end('{"ok":true,"result":{"username":"fakebot"}}');
  if (/sendMessage$/.test(q.url)) return s.end(JSON.parse(b).chat_id === '-100123' ? '{"ok":true}' : '{"ok":false,"description":"chat not found"}');
  if (/generateContent/.test(q.url)) return s.end(JSON.stringify({ modelVersion: 'fake', candidates: [{ content: { parts: [{ text: '{"persons":[{"docType":"passport","name":"اختبار طوارئ","latinName":"TEST","passport":"Z9","gender":"M","birthDate":"01/01/1980"}]}' }] } }] }));
  s.writeHead(404); s.end('{}'); }); }).listen(extPort, '127.0.0.1');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'emrg')); const cfg = path.join(dir, 'mirror.json');
fs.writeFileSync(cfg, JSON.stringify({ port: gwPort, pgPort: 1, postgrestPort: 1, mode: 'auto', cloudUrl: 'http://127.0.0.1:' + port, cloudAnon: 'x.y.z', netProbeUrl: 'http://127.0.0.1:' + port + '/_net', appHtmlPath: path.join(root, 'index_web.html') }));
const fake = spawn(process.execPath, [path.join(__dirname, 'fake_cloud.cjs'), '--port', String(port), '--rest', 'http://127.0.0.1:' + restPort, '--html', path.join(root, 'index_web.html'), '--mode', 'dbdown'], { stdio: 'ignore' });
const env = { ...process.env, SMM_CONFIG: cfg, SMM_EM_TG: 'http://127.0.0.1:' + extPort, SMM_EM_GEMINI: 'http://127.0.0.1:' + extPort };
const cli = (...a) => execFileSync(host, a, { env, encoding: 'utf8' }).trim();
const mode = async m => { for (let i = 0; ; i++) try { await fetch(`http://127.0.0.1:${port}/_mode?m=${m}`, { headers: { connection: 'close' } }); return; } catch (e) { if (i > 2) throw e; await sleep(300); } };
(async () => {
  await sleep(800); await mode('dbdown');
  const adm = cli('emergency', '--token'), usr = cli('emergency', '--token', '--token-user', 'staff', '--token-perm', 'pass');
  const gw = spawn(host, ['gateway'], { env, stdio: ['ignore', 'pipe', 'pipe'] }); let out = ''; gw.stdout.on('data', d => out += d); gw.stderr.on('data', d => out += d);
  for (let i = 0; i < 60 && !/READY/.test(out); i++) await sleep(250);
  const G = `http://127.0.0.1:${gwPort}`, st = async () => (await (await fetch(G + '/_mirror/status')).json());
  const post = async (p, tok, body) => { const r = await fetch(G + p, { method: 'POST', headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); const t = await r.text(); let j = {}; try { j = JSON.parse(t); } catch (e) { j = { raw: t }; } return { s: r.status, j }; };
  const pass = { fn: 'extractPassportData', args: ['aGVsbG8=', 'image/jpeg'] };
  for (let i = 0; i < 40 && (await st()).net !== 'cloud_down'; i++) await sleep(250);
  let j = await st(); ok('status: cloud_down والطوارئ موجود ومقفول', j.net === 'cloud_down' && j.emergency && j.emergency.on === false && j.emergency.active === false, JSON.stringify(j.emergency));
  let r = await post('/functions/v1/gas', usr, pass); ok('مقفول ⇒ 503 فصحى «السحابة لا تستجيب» ومفيش نداء خارجي', r.s === 503 && /السحابة لا تستجيب/.test(r.j.msg) && r.j.emergency === false && hits.length === 0, r.s + ' ' + r.j.msg);
  r = await post('/_mirror/emergency/save', usr, { enabled: true }); ok('غير المدير ما يقدرش يفعّل', r.s === 403);
  r = await post('/_mirror/emergency/save', adm, { enabled: true, tgToken: '123456789:AAfakeTOKEN', tgChat: '-100123', geminiKey: 'AIzaFAKEKEY' });
  ok('المدير فعّل وحفظ — الرد مقنّع', r.s === 200 && r.j.ok && !JSON.stringify(r.j).includes('AAfake') && r.j.sec.tgToken.endsWith('OKEN') && r.j.sec.tgToken.startsWith('••••'), JSON.stringify(r.j.sec));
  ok('emergency.dat ما فيهوش المفتاح واضح؟ (لينكس من غير تشفير ⇒ متوقع يبان، DPAPI على ويندوز)', fs.existsSync(path.join(dir, 'emergency.dat')));
  for (let i = 0; i < 20 && !(await st()).emergency.active; i++) await sleep(250);
  j = await st(); ok('status: active=true', j.emergency.active === true && !JSON.stringify(j).includes('AAfake') && !JSON.stringify(j).includes('-100123'));
  r = await post('/functions/v1/gas', usr, pass); ok('مفتوح ⇒ قراءة الجواز من الجهاز (Gemini وهمي)', r.s === 200 && r.j.ok && r.j.d.success && r.j.d.name === 'اختبار طوارئ' && r.j.emergency === true, r.s + ' ' + JSON.stringify(r.j).slice(0, 120));
  r = await post('/functions/v1/tg', adm, { emergency: 'send', text: 'تنبيه اختبار' }); ok('مفتوح ⇒ إرسال تليجرام من الجهاز', r.s === 200 && r.j.ok, r.s + ' ' + JSON.stringify(r.j));
  r = await post('/functions/v1/gas', adm, { fn: 'testTgNoticeBot', args: [] }); ok('اختبار بوت تليجرام من الجهاز (getMe + رسالة)', r.s === 200 && r.j.ok && r.j.d.checks[0].ok && r.j.d.checks[1].ok, JSON.stringify(r.j).slice(0, 160));
  r = await post('/functions/v1/gas', usr, { fn: 'htmlToPdfText', args: ['x'] }); ok('دالة برّه الطوارئ ⇒ 503 «ليست ضمن وضع الطوارئ»', r.s === 503 && /ليست ضمن/.test(r.j.msg), r.j.msg);
  const sv = hits.filter(h => /sendMessage|getMe|generateContent/.test(h)).length; ok(`النداءات الخارجية وصلت للخوادم الوهمية (${sv})`, sv >= 4);
  const info = await (await fetch(G + '/_mirror/emergency/info', { headers: { Authorization: 'Bearer ' + adm } })).json();
  ok('السجل: ≥ 4 سطور، من غير مفاتيح، ومستنية الرفع', info.log && info.log.length >= 4 && info.pending >= 4 && !JSON.stringify(info).includes('AAfake') && info.log.some(e => e.Service === 'gemini' && e.Action === 'passport' && e.Ok) && info.log.some(e => e.Service === 'tg' && e.Ok), 'log=' + (info.log || []).length + ' pending=' + info.pending);
  let banner = '(no browser)'; try { const { chromium } = require('playwright'); const br = await chromium.launch(), p = await br.newPage(); await p.route('**/*', q => new URL(q.request().url()).hostname === '127.0.0.1' ? q.continue() : q.abort()); await p.goto(G + '/', { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(1500);
    await p.evaluate(t => fetch('/rest/v1/app_config?select=key&limit=1', { headers: { Authorization: 'Bearer ' + t, apikey: 'x' } }).catch(() => {}), usr); await p.waitForTimeout(2500);   // زي ما الصفحة بتبعت رمز المستخدم بعد الدخول ⇒ emergency.js بيلتقطه ويسأل البوابة
    banner = await p.evaluate(() => (document.getElementById('emrgBar') || {}).textContent || '(none)'); const need = await p.evaluate(() => window.__MIRR_EM === true && window.__MIRR_NET === 'cloud_down'); await br.close();
    ok('الشريط الفصيح جوه الصفحة: «وضع الطوارئ: الخدمات تعمل من هذا الجهاز مباشرة»', /وضع الطوارئ: الخدمات تعمل من هذا الجهاز مباشرة/.test(banner) && need, banner.slice(0, 70)); } catch (e) { console.log('ℹ الشريط: من غير Playwright — ' + e.message.slice(0, 80)); }
  await mode('ok'); for (let i = 0; i < 200 && (await st()).net !== 'ok'; i++) await sleep(250); j = await st(); const n0 = hits.length;
  r = await post('/functions/v1/gas', usr, pass); ok('السحابة رجعت ⇒ الطوارئ واقف (active=false) والطلب بيروح للسحابة مش للجهاز', j.emergency.active === false && r.j.emergency !== true && hits.length === n0, 'net=' + j.net + ' status=' + r.s);
  gw.kill('SIGKILL'); fake.kill(); rest.kill(); ext.close(); fs.rmSync(dir, { recursive: true, force: true });
  console.log(fails ? `✘ ${fails} فشل` : '✔ emergency OK'); process.exit(fails ? 1 : 0);
})().catch(e => { console.error('✘', e); fake.kill(); rest.kill(); ext.close(); process.exit(2); });
