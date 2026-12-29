const { chromium } = require('/opt/node-tools/node_modules/playwright/index.js');
const path = require('path');
const ROOT = process.argv[2] || path.join(__dirname, '../..');
const b64u = o => Buffer.from(JSON.stringify(o)).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const nowS = () => Math.floor(Date.now() / 1000);
const jwt = (expSec) => b64u({ alg: 'HS256' }) + '.' + b64u({ app_user: 'u1', exp: expSec }) + '.sig';
const J = (route, o, st) => route.fulfill({ status: st || 200, contentType: 'application/json', body: typeof o === 'string' ? o : JSON.stringify(o) });
const BM_KEYS = ['bm.view', 'bm.acct_full', 'bm.recon', 'bm.tx', 'bm.rcpt', 'bm.sync', 'bm.link', 'bm.sched', 'bm.logins', 'bm.notif'];
const USERS = [{ row: 2, username: 'u1', fullName: 'Manager', permissions: 'admin', active: true }, { row: 3, username: 'u2', fullName: 'Acc', permissions: 'accounts.view,bm.view,bm.notif', active: true }];
const SVC = { src: 'as', email: { triggerActive: false, scheduledHour: 7, emails: [] }, telegram: { configured: false, triggerActive: false, scheduledHour: 8, tokenMasked: '', webhook: { active: false } }, gemini: { configured: false, masked: '' } };
const READ_DATA = { getServicesStatus: SVC, getAllUsersForAdmin: USERS, getTripsList: [], getTripNamesList: [], loadDropdownsData: { agents: [], companies: [] }, getTransportAccountsData: [], getClientsDirectory: [], getCompaniesSettings: [] };
const WRITES = /^(updateUserPermissions)$/;


// ردود دوال البنك (بعد 639) — STATE.stopped بعد bm_sync_stop ⇒ stopping: true
const STATE = { stopped: false, stopCalls: 0, step: 'login', idle: false };
function bmResp(fn, perms) {
  const has = p => perms.includes('admin') || perms.includes(p);
  const deny = { code: '42501', message: 'لا تملك صلاحية' };
  const NEED = { bm_bal_get: 'bm.view', bm_sync_status: 'bm.view', bm_hold_list: 'bm.view', bm_sched_get: 'bm.view', bm_sync_stop: 'bm.sync' };
  if (NEED[fn] && !has(NEED[fn])) return [403, deny];
  const t = new Date(Date.now() - 60000).toISOString();
  switch (fn) {
    case 'bm_bal_get': return [200, { ok: true, on: true, can: { full: true, recon: true }, checked_at: new Date().toISOString(), logins: [{ id: 0, label: 'الأساسي', active: true }, { id: 2, label: 'شركة 2', active: true }, { id: 3, label: 'شركة 3', active: true }, { id: 4, label: 'شركة 4', active: true }],
      accounts: [{ id: 1, no: '1000200030004567', tail: '4567', name: 'جاري', cur: 'EGP', type: 'جاري', login_id: 0, company: 'الأساسي', gl: '', track: true, bank_total: 1000, bank_avail: 900, bank_unc: 100, as_of: t, prog: null, last_seen: t }] }];
    case 'bm_sync_status': return [200, Object.assign({ ok: true, now: new Date(Date.now() + 5 * 60000).toISOString(), par: false, can_stop: true, run: null, runs: [], queue: [], last: [], avg_run: 80, gap_own: true, gap_wait: 0, gap_man: 2, pc: { on: true, seen: 4 } }, STATE.res ? STATE.res(Date.now() + 5 * 60000) : {})];
    case 'bm_sync_stop': STATE.stopCalls++; STATE.stopped = true; return [200, { ok: true, n: 3, req: 1, runs: 1 }];
    case 'ops_phone_dev': return STATE.ph;
    case 'bm_hold_list': return [200, { ok: true, held: [] }];
    case 'bm_sched_get': return [200, { ok: true, notif: true, def: { every: 50, h1: 10, h2: 23 }, rows: {}, last: {} }];
    case 'bm_login_list': return [200, { ok: true, logins: [] }];
  }
  return null;
}

const SHIM = require('fs').readFileSync(path.join(ROOT, 'android/app/src/main/assets/webshim.js'), 'utf8');
async function boot(browser, opt) {
  const page = await browser.newPage(opt.ctx || {});
  const errs = [], cons = [], calls = [];
  const perms = (opt.perms || 'admin').split(',');
  page.on('pageerror', e => errs.push(e.message));
  page.on('console', m => { if (m.type() === 'error') cons.push(m.text()); });
  page.on('dialog', d => { calls.push({ ch: 'dialog', fn: d.type() }); d.accept(); });
  await page.exposeFunction('__rec', (o) => { calls.push(o); });
  await page.addInitScript((o) => {
    try { localStorage.clear(); if (o.ss) sessionStorage.setItem('bmx5_at', String(Date.now() - 30000)); localStorage.setItem('mfDevKey', 'ab'.repeat(32)); Object.keys(o.ls || {}).forEach(k => localStorage.setItem(k, o.ls[k])); } catch (e) {}
    if (o.phone) { window.__ph = []; window.SMPhone = { postMessage(t) { const m = JSON.parse(t); window.__ph.push(m); if (m.a === 'hello') setTimeout(() => this.onmessage({ data: JSON.stringify({ ev: 'hello', w: 'ph:00000000000000aa', ver: '0.1.0', model: 'SM-T' }) }), 30); } }; }
    window.__SUPA_PUB = { url: 'https://stub.local', anon: 'anon' };
    const READ = o.reads;
    const mk = st => new Proxy({}, { get(t, p) {
      if (p === 'withSuccessHandler') return f => mk(Object.assign({}, st, { ok: f }));
      if (p === 'withFailureHandler') return f => mk(Object.assign({}, st, { fail: f }));
      if (p === 'withUserObject') return u => mk(Object.assign({}, st, { uo: u }));
      if (typeof p !== 'string' || p === 'then') return undefined;
      return function () {
        const a = Array.prototype.slice.call(arguments);
        if (new RegExp(o.wre).test(p)) { try { window.__rec({ ch: 'as', fn: p, args: JSON.parse(JSON.stringify(a.slice(1))) }); } catch (e) {} }
        const r = READ[p] !== undefined ? JSON.parse(JSON.stringify(READ[p])) : { success: true, viaAS: true };
        setTimeout(() => { if (st.ok) st.ok(r, st.uo); }, 20);
      };
    } });
    window.google = { script: { run: mk({}), url: { getLocation: cb => cb({ parameter: {} }) } } };
  }, { phone: opt.phone, ls: opt.ls || {}, ss: opt.ss, reads: READ_DATA, wre: WRITES.source });
  // قيود الـWebView: اللي مش موجود جوه التطبيق بيتشال، والجسر بيتركّب قبل البرنامج
  if (opt.app) await page.addInitScript((shim) => { if (window.opener) return; ['Notification', 'showSaveFilePicker', 'showDirectoryPicker', 'showOpenFilePicker', 'PushManager', 'webkitSpeechRecognition', 'SharedWorker'].forEach((k) => { try { delete window[k]; Object.defineProperty(window, k, { value: undefined, configurable: true, writable: true }); } catch (e) {} }); const L = []; window.__app = []; window.SMPhone = { addEventListener: (t, f) => L.push(f), postMessage(t) { const m = JSON.parse(t); window.__app.push(m); if (m.id) setTimeout(() => L.forEach((f) => f({ data: JSON.stringify({ ev: 'shim', id: m.id, ok: true }) })), 20); if (m.a === 'hello' && this.onmessage) setTimeout(() => this.onmessage({ data: JSON.stringify({ ev: 'hello', w: 'ph:00000000000000aa', ver: '0.1.3', model: 'T' }) }), 20); } }; (0, eval)(shim); }, SHIM);
  await page.route('**/*', async route => {
    const rq = route.request(), u = rq.url();
    if (u.startsWith('file://')) return route.continue();
    if (u.startsWith('https://stub.local/')) {
      let body = {}; try { body = JSON.parse(rq.postData() || '{}'); } catch (e) {}
      const fn = u.split('/').pop().split('?')[0];
      if (u.indexOf('/functions/v1/gas') >= 0) {
        if (WRITES.test(body.fn || '')) { calls.push({ ch: 'gas', fn: body.fn, args: body.args }); return J(route, { ok: true, d: { success: true }, runs: 1 }); }
        return J(route, { ok: false, unsupported: true, error: 'stub' });
      }
      if (u.indexOf('/functions/v1/bm') >= 0 && fn === 'bm') { calls.push({ ch: 'bm', body }); if (STATE.bm) return J(route, STATE.bm); return J(route, perms.includes('admin') || perms.includes('bm.sync') ? { ok: true, n: 4, all: true } : { ok: false, err: 'admin' }); }
      if (fn === 'app_dev_resume') return J(route, { success: true, resumed: true, p1: true, username: 'u1', fullName: 'U', permissionsRaw: opt.perms || 'admin', token: jwt(nowS() + 7 * 3600), expiresAt: (nowS() + 7 * 3600) * 1000 });
      if (fn === 'app_store_info') return J(route, { glStore: false, store: { groups: ['core', 'bookings', 'visa', 'ministry', 'acc', 'misc', 'kv', 'cfg', 'wbk'], dv: false } });
      if (fn === 'ops_phone_dev') { calls.push({ ch: 'dev', body }); if (body.p_act === 'on') STATE.ph = [200, { ok: true, mine: true, reg: true }]; }
      const br = bmResp(fn, perms);
      if (br) { calls.push({ ch: 'rpc', fn, st: br[0] }); return J(route, br[1], br[0]); }
      if (/^(rw_call|rx_call2?|rxc|rxc_d|rx_boot)$/.test(fn) && body.p_fn) {
        const pf = body.p_fn, a = (body.p_args || []).slice(1);
        if (WRITES.test(pf)) { calls.push({ ch: 'pg', rpc: fn, fn: pf, args: a }); return J(route, { success: true, d: { success: true } }); }
        if (READ_DATA[pf] !== undefined) return J(route, { success: true, d: JSON.parse(JSON.stringify(READ_DATA[pf])), dv: null, h: 'h1' });
      }
      return J(route, '[]');
    }
    return route.abort();
  });
  await page.goto('file://' + path.join(ROOT, 'index_web.html'));
  await page.waitForTimeout(3000);
  await page.evaluate(() => { try { LF_.spWarm(); } catch (e) {} });
  await page.waitForTimeout(1200);
  return { page, errs, cons, calls };
}
const consApp = c => c.filter(t => !/net::ERR_|Failed to load resource|flatpickr|ERR_FAILED|status of 4\d\d|favicon/i.test(t));
const pageErrs = e => e.filter(x => !/flatpickr/.test(x));

async function openBank(s) {
  await s.page.evaluate(() => { try { bmxOpen_(); switchPage('bmx'); } catch (e) { window.__bmxErr = e.message; } });
  await s.page.waitForTimeout(1800);
  return s.page.evaluate(() => { const b = document.getElementById('bmxSyncSt'); return { txt: b ? b.textContent : '', shown: !!b && b.style.display !== 'none', stop: !!document.getElementById('bmxStopBtn'), err: window.__bmxErr || '' }; });
}



// (0.1.3) المرور على كل شاشات البرنامج بقيود تطبيق الأندرويد ومقارنتها بالمتصفح العادي: أي خطأ بيظهر جوه التطبيق بس = فشل
(async () => {
  const browser = await chromium.launch(), out = {}, ctx = { viewport: { width: 390, height: 800 }, isMobile: true, hasTouch: true }; let bad = 0; const ok = (n, p, i) => { console.log((p ? '✔ ' : '✖ ') + n + (p ? '' : ' ' + JSON.stringify(i).slice(0, 900))); if (!p) bad++; };
  await Promise.all([false, true].map(async (app) => {
    const s = await boot(browser, { ctx, app }), pages = await s.page.evaluate(() => [...new Set((document.documentElement.innerHTML.match(/switchPage\('([A-Za-z0-9_-]+)'/g) || []).map((x) => x.split("'")[1]))]), R = {};
    for (const p of pages) { s.errs.length = 0; const r = await s.page.evaluate((p) => { try { switchPage(p); return ''; } catch (e) { return e.message; } }, p); await s.page.waitForTimeout(450); R[p] = { e: [r, ...pageErrs(s.errs)].filter(Boolean), n: await s.page.evaluate(() => { const v = document.body.innerText.length; return v; }), over: await s.page.evaluate(() => document.documentElement.scrollWidth - innerWidth) }; }
    out[app] = { R, pages }; if (app) out.app = await s.page.evaluate(() => window.__app.filter((m) => m.a !== 'hello').length); await s.page.close();
  }));
  const A = out[true], W = out[false]; ok('شاشات اتزارت: ' + A.pages.length, A.pages.length > 15 && A.pages.length === W.pages.length, A.pages);
  const only = A.pages.filter((p) => A.R[p].e.length && !W.R[p].e.length); ok('مفيش خطأ بيظهر جوه التطبيق بس', !only.length, only.map((p) => [p, A.R[p].e]));
  const thin = A.pages.filter((p) => A.R[p].n < W.R[p].n * 0.8); ok('نفس محتوى الشاشات زي الويب', !thin.length, thin.map((p) => [p, A.R[p].n, W.R[p].n]));
  const both = A.pages.filter((p) => W.R[p].e.length); if (both.length) console.log('ℹ أخطاء موجودة في الويب كمان (بيانات وهمية فاضية): ' + both.map((p) => p + ': ' + W.R[p].e[0].slice(0, 90)).join(' | ')); console.log(A.pages.join(' '));
  await browser.close(); process.exit(bad ? 1 : 0);
})();
