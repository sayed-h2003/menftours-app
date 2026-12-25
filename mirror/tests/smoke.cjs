// Local Mirror — smoke test (Playwright): the gateway serves index_web.html with local CDN assets, the login screen renders,
// NO request leaves to the internet (every request must hit 127.0.0.1), a local app_login via PostgREST succeeds, and a screen renders from the local DB.
//   prerequisites (Linux box): Postgres with smp_local (mirror/db/init_db.sh) · fixture.sql · `mirror-host postgrest` · `mirror-host gateway --no-online`
//   node mirror/tests/smoke.cjs [http://127.0.0.1:18766] [user] [pass]
const { chromium } = require('playwright');
const fs = require('node:fs');
const base = process.argv[2] || 'http://127.0.0.1:18766', user = process.argv[3] || 'mirror_test', pass = process.argv[4] || 'mirror123';
const out = process.env.SMOKE_OUT || require('node:path').join(require('node:os').tmpdir(), 'smoke');
fs.mkdirSync(out, { recursive: true });
(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined, args: ['--lang=ar'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 860 }, locale: 'ar-EG' });
  const external = [], failed = [], rest = [], consoleErr = [];
  await page.route('**/*', route => {
    const u = new URL(route.request().url());
    if (u.hostname !== '127.0.0.1' && u.hostname !== 'localhost') { external.push(route.request().url()); return route.abort('blockedbyclient'); }
    route.continue();
  });
  page.on('requestfailed', r => failed.push(r.url() + ' ⇒ ' + (r.failure() || {}).errorText));
  page.on('response', r => { if (r.url().includes('/rest/v1/')) rest.push(r.status() + ' ' + r.request().method() + ' ' + r.url().replace(base, '')); });
  page.on('console', m => { if (m.type() === 'error') consoleErr.push(m.text().slice(0, 200)); });
  const t0 = Date.now();
  const resp = await page.goto(base + '/', { waitUntil: 'domcontentloaded', timeout: 60000 });
  if (!resp || resp.status() !== 200) throw new Error('gateway / status ' + (resp && resp.status()));
  const pub = await page.evaluate(() => window.__SUPA_PUB && window.__SUPA_PUB.url);
  if (pub !== base) throw new Error('__SUPA_PUB.url = ' + pub);
  await page.waitForSelector('#loginUsername', { state: 'visible', timeout: 60000 });
  // local vendor assets really loaded (bootstrap css applied + libs defined)
  const libs = await page.evaluate(() => ({ bootstrap: !!(window.bootstrap && window.bootstrap.Modal), swal: typeof window.Swal === 'function', flatpickr: typeof window.flatpickr === 'function', xlsx: !!window.XLSX, h2c: typeof window.html2canvas === 'function', pdfjs: !!window.pdfjsLib,
    font: getComputedStyle(document.body).fontFamily, bsApplied: getComputedStyle(document.querySelector('.form-control')).borderRadius !== '0px' }));
  await page.screenshot({ path: out + '/01-login.png' });
  // login through the local PostgREST (app_login) — password is sha256-hashed in the page, same as online
  await page.fill('#loginUsername', user); await page.fill('#loginPassword', pass);
  await Promise.all([page.waitForResponse(r => r.url().includes('/rest/v1/rpc/app_login'), { timeout: 30000 }), page.click('#loginForm button[type=submit], #loginForm .btn-primary')]);
  await page.waitForFunction(() => { const f = document.getElementById('loginForm'); return !f || f.offsetParent === null || !!localStorage.getItem('authToken'); }, null, { timeout: 60000 });
  await page.waitForTimeout(4000);   // let the boot RPCs (app_boot/app_poll…) run against the local DB
  await page.screenshot({ path: out + '/02-after-login.png', fullPage: false });
  const token = await page.evaluate(() => (localStorage.getItem('authToken') || '').slice(0, 3));
  // (0.3.6) SMOKE_MIRS=1: تبويب «🖥️ نسخة الجهاز (Windows)» في الإعدادات (المستخدم التجريبي مدير) ⇒ «مزامنة الآن» من التبويب لازم توصل /_mirror/admin/sync بـ200
  let mirs = null;
  if (process.env.SMOKE_MIRS === '1') {
    await page.evaluate(() => { try { switchPage('settings'); } catch (e) {} }); await page.waitForTimeout(1500);
    const tab = await page.evaluate(() => { const c = document.getElementById('svcCard-mirror'), n = document.querySelector('#stNav [data-g="mirror"]'); if (n) settingsGo_('mirror'); return { nav: !!n, shown: !!c && !c.classList.contains('d-none'), mirror: !!window.__MIRROR_LOCAL__, admin: hasPermission('admin') }; });
    await page.waitForFunction(() => !!document.getElementById('mirsSync'), null, { timeout: 20000 }).catch(() => {});
    const state = await page.evaluate(() => { const b = document.getElementById('mirsBody'); return b ? b.innerText.slice(0, 400) : ''; });
    const [resp] = await Promise.all([page.waitForResponse(r => r.url().includes('/_mirror/admin/sync'), { timeout: 20000 }).catch(() => null), page.evaluate(() => { const b = document.getElementById('mirsSync'); if (b) b.click(); return !!b; })]);
    await page.waitForTimeout(800);
    mirs = { ...tab, syncStatus: resp ? resp.status() : 0, msg: await page.evaluate(() => (document.getElementById('mirsMsg') || {}).textContent || ''), state };
    await page.screenshot({ path: out + '/03-mirror-tab.png', fullPage: false });
  }
  const okRest = rest.filter(r => r.startsWith('200') || r.startsWith('204')), badRest = rest.filter(r => !/^2/.test(r));
  const report = { ms: Date.now() - t0, pub, libs, token_prefix: token, mirs, external_requests: external, failed_requests: failed.filter(f => !/blockedbyclient|ERR_ABORTED/.test(f)), rest_ok: okRest.length, rest_non2xx: badRest.slice(0, 15), rest_sample: okRest.slice(0, 12), console_errors: consoleErr.slice(0, 10) };
  fs.writeFileSync(out + '/report.json', JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  await browser.close();
  const problems = [];
  if (external.length) problems.push(external.length + ' external request(s)');
  if (!libs.bootstrap || !libs.swal || !libs.flatpickr || !libs.xlsx || !libs.bsApplied) problems.push('vendor libs not loaded: ' + JSON.stringify(libs));
  if (token !== 'eyJ') problems.push('login did not produce a token');
  if (okRest.length === 0) problems.push('no successful /rest/v1 call');
  if (mirs && !(mirs.nav && mirs.shown && mirs.syncStatus === 200)) problems.push('mirror settings tab: ' + JSON.stringify(mirs));
  if (problems.length) { console.error('SMOKE FAIL: ' + problems.join(' · ')); process.exit(1); }
  console.log('SMOKE OK');
})().catch(e => { console.error('SMOKE ERROR', e); process.exit(1); });
