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
  // (0.3.7) SMOKE_LRENDER=1: PDF والصورة من محرك الجهاز — نفس دوال الواجهة (pdfText_ ⇒ /functions/v1/gas محلياً · hbnImg4k_ ⇒ /_mirror/render) على كشف حساب تجريبي
  //   لازم: الملف يبدأ بـ%PDF- / توقيع PNG وحجمه > 10 KB · pdf_local_on مش متحدد (المحرك موجود) · ولا طلب وصل للسحابة الوهمية على /functions/v1/gas (SMOKE_CLOUD/_seen)
  let lr = null;
  if (process.env.SMOKE_LRENDER === '1') {
    const rows = Array.from({ length: 40 }, (_, i) => '<tr><td>' + (i + 1) + '</td><td>2026-12-' + String(1 + (i % 28)).padStart(2, '0') + '</td><td>حجز فندق تجريبي رقم ' + (1000 + i) + ' — مكة المكرمة</td><td>' + (i * 137 % 9000) + '</td><td>' + (i * 53 % 4000) + '</td></tr>').join('');
    const DOC = '<!DOCTYPE html><html dir="rtl" lang="ar"><head><meta charset="utf-8"><title>كشف حساب</title><style>@page{size:A4;margin:9mm}body{font-family:Cairo,Tajawal,Tahoma;font-size:12px;color:#0f172a}h2{color:#0f2557}table{width:100%;border-collapse:collapse}td,th{border:1px solid #cbd5e1;padding:4px 6px;text-align:center}th{background:#0f2557;color:#fff}</style></head><body><h2>كشف حساب عميل — بيانات تجريبية مخترعة</h2><p>الفترة من 2026-12-01 إلى 2026-12-28</p><table><thead><tr><th>#</th><th>التاريخ</th><th>البيان</th><th>مدين</th><th>دائن</th></tr></thead><tbody>' + rows + '</tbody></table></body></html>';
    const pdfLocalOn = await page.evaluate(() => localStorage.getItem('pdf_local_on'));
    const pdf = await page.evaluate((d) => window.pdfText_(d, 'كشف e2e').then(r => { const bin = atob(r.pdfBase64 || ''); return { ok: !!r.pdfBase64, head: bin.slice(0, 5), size: bin.length, text: !!r.text }; }, e => ({ err: String((e && e.message) || e) })), DOC);
    await page.evaluate((d) => { window.__hbnImg4kLast = null; const b = document.createElement('button'); document.body.appendChild(b); hbnImg4k_(d, 'كشف e2e', b, {}); }, DOC);
    await page.waitForFunction(() => !!window.__hbnImg4kLast, null, { timeout: 90000 }).catch(() => {});
    const img = await page.evaluate(() => new Promise(res => { const l = window.__hbnImg4kLast; if (!l || !l.blobs || !l.blobs[0]) return res({ err: 'no image' }); const fr = new FileReader(); fr.onload = () => { const u = new Uint8Array(fr.result); res({ local: !!l.local, png: u[0] === 0x89 && u[1] === 0x50 && u[2] === 0x4e && u[3] === 0x47, size: u.length, dims: l.dims }); }; fr.readAsArrayBuffer(l.blobs[0]); }));
    // كشف الحسابات العامة بمساره الحقيقي: pdfLocalTry_ (pdf_local_on مش متحدد) ⇒ جسر google.script.run بتاع الصفحة ⇒ edgeFileCall ⇒ البوابة
    const gl = await page.evaluate((d) => new Promise(res => { try { google.script.run.withSuccessHandler(r => { const bin = atob((r && r.pdfBase64) || ''); res({ ok: !!(r && r.pdfBase64), head: bin.slice(0, 5), size: bin.length, local: !!(r && r.local) }); }).withFailureHandler(e => res({ err: String((e && e.message) || e) })).glStmtPdf(window.authToken, d, 'كشف gl'); } catch (e) { res({ err: String(e) }); } setTimeout(() => res({ err: 'timeout' }), 90000); }), DOC);
    const st = await (await fetch(base + '/_mirror/status')).json();
    let cloudGas = null; if (process.env.SMOKE_CLOUD) { try { const seen = await (await fetch(process.env.SMOKE_CLOUD + '/_seen')).json(); cloudGas = seen['/functions/v1/gas'] || 0; } catch (e) { cloudGas = 'err ' + e.message; } }
    lr = { pdfLocalOn, pdf, gl, img, render: st.render, cloudGas };
  }
  const okRest = rest.filter(r => r.startsWith('200') || r.startsWith('204')), badRest = rest.filter(r => !/^2/.test(r));
  const report = { ms: Date.now() - t0, pub, libs, token_prefix: token, mirs, lr, external_requests: external, failed_requests: failed.filter(f => !/blockedbyclient|ERR_ABORTED/.test(f)), rest_ok: okRest.length, rest_non2xx: badRest.slice(0, 15), rest_sample: okRest.slice(0, 12), console_errors: consoleErr.slice(0, 10) };
  fs.writeFileSync(out + '/report.json', JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  await browser.close();
  const problems = [];
  if (external.length) problems.push(external.length + ' external request(s)');
  if (!libs.bootstrap || !libs.swal || !libs.flatpickr || !libs.xlsx || !libs.bsApplied) problems.push('vendor libs not loaded: ' + JSON.stringify(libs));
  if (token !== 'eyJ') problems.push('login did not produce a token');
  if (okRest.length === 0) problems.push('no successful /rest/v1 call');
  if (mirs && !(mirs.nav && mirs.shown && mirs.syncStatus === 200)) problems.push('mirror settings tab: ' + JSON.stringify(mirs));
  if (lr && !(lr.pdfLocalOn === null && lr.pdf && lr.pdf.ok && lr.pdf.head === '%PDF-' && lr.pdf.size > 10240 && lr.gl && lr.gl.ok && lr.gl.head === '%PDF-' && lr.gl.size > 10240 && lr.img && lr.img.local && lr.img.png && lr.img.size > 10240 && lr.render && lr.render.available && lr.render.done >= 3 && !lr.cloudGas)) problems.push('local render: ' + JSON.stringify(lr));
  if (problems.length) { console.error('SMOKE FAIL: ' + problems.join(' · ')); process.exit(1); }
  console.log('SMOKE OK');
})().catch(e => { console.error('SMOKE ERROR', e); process.exit(1); });
