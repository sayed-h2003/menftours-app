// بنك مصر — قارئ الأرصدة (دفعة 1، جدول bm_accounts/bm_balances عبر 614). «قراءة فقط» بمستخدم «استعلام».
//  بيتشغّل من workflow مجدول (bank-balance.yml) — مفيش مدخلات: السكربت نفسه بينادي bm_balance_job_start (ببوابات القاعدة)
//  اللي بتعمل المهمة وترجّع بيانات الدخول (service_role، masked)، أو ترفض (برّه ساعات العمل/مفتاح مقفول/مهمة شغّالة…) ⇒ خروج نظيف.
//  الخطوات: job_start ⇒ Chromium headless عادي ⇒ دخول (reCAPTCHA غير مرئية بيولّدها موقع البنك نفسه؛ أي تحدٍّ ظاهر/OTP ⇒ وقوف بلا إعادة)
//   ⇒ GET account/debit-account-summary/:cif + POST account/account-details لكل حساب (للعلق/تحت التسوية) ⇒ bm_balance_store
//   ⇒ خروج صريح + تأكيد ⇒ bm_job_finish (تقرير من غير أي قيمة).
//  الأمان: الحارس (lib.guard) GET + قائمة POST مسموحة بس؛ الأرصدة بتروح لـbm_balance_store (جدول محمي) — مش للـstdout ولا التقرير.
//   أي قيمة شافها السكربت (أرقام حسابات/أسماء/IBAN/cif/توكن) بتتعمل addSecret ⇒ تتشال من أي مخرجات.
//  اختبار محلي: tools/bm/bm_balance_dryrun.mjs (بنك + قاعدة وهميين) — BM_DRY=1 بيسمح بـ http://127.0.0.1 بس.
import { createRequire } from 'node:module';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import * as L from './lib.mjs';

const env = process.env;
const require = createRequire(import.meta.url);
const SB_URL = (env.SB_URL || '').replace(/\/+$/, ''), SB_KEY = env.SB_KEY || '';
const DRY = env.BM_DRY === '1';
const T0 = Date.now();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const calm = (a = 1800, b = 1200) => sleep(a + Math.floor(Math.random() * b));

// ===== حجب القيم من كل المخرجات =====
const SECRETS = new Set();
const rawOut = process.stdout.write.bind(process.stdout), rawErr = process.stderr.write.bind(process.stderr);
const scrubOut = (s) => { let o = String(s); for (const x of SECRETS) if (x && o.includes(x)) o = o.split(x).join('***'); return o; };
process.stdout.write = (s, ...a) => rawOut(scrubOut(s), ...a);
process.stderr.write = (s, ...a) => rawErr(scrubOut(s), ...a);
function addSecret(v) { const s = String(v == null ? '' : v).trim(); if (s.length >= 3 && !/^(true|false|null|EGP|USD|SAR|EUR|GBP|OPR|DEP|LON|inquiry)$/i.test(s)) SECRETS.add(s); }
const log = (s) => console.log('[bmbal] ' + s);
const safeErr = (e) => scrubOut(String((e && (e.name + ': ' + e.message)) || e)).split('\n')[0].replace(/https?:\/\/\S+/g, '<url>').replace(/\d{4,}/g, '#').slice(0, 120);

async function rpc(fn, body) {
  const r = await fetch(`${SB_URL}/rest/v1/rpc/${fn}`, { method: 'POST', headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  let data = null; try { data = await r.json(); } catch { /* */ }
  return { ok: r.ok, status: r.status, data };
}

// ===== الحالة =====
let ORIGIN = '', API_PREFIX = '', CIF = '', curPage = 'start';
let ctx = null, page = null, browser = null, timedOut = false, LOGGED_IN = false, AUTH_SENT = false;
let USER_STOP = false, LAST_URL = '';   // (V4.878 · 639) «⏹ إيقاف المزامنة» من الشاشة ⇒ نوقف الخطوة الحالية بسرعة، والخروج من البنك بيحصل دايماً
const AUTH_HDR = {};          // authorization + رؤوس الجلسة (ذاكرة بس)
const PROTO = {};             // قالب رؤوس من نداء محمي حقيقي (x-form-id/x-locale/…) — محتفظ بيه للتشخيص (مش بنبني نداء أرصدة بإيدينا)
const OBS = { summary: null, summaryEp: '', keys: [], details: new Map(), dseq: 0, dlast: null, dnet: null };   // ردود الأرصدة اللي تطبيق البنك نفسه بيعملها — بنلاقطها (قراءة فقط) بدل ما نبني الطلب
// بنعرف قائمة الأرصدة بالشكل (مش بمسار متخمَّن): مصفوفة عناصر فيها حقل حساب + حقل رصيد/عملة
function looksAccountList(body) {
  let arr = Array.isArray(body) ? body : (body && (body.accounts || body.data || body.result || body.items || body.list || body.body || body.content));
  if (!Array.isArray(arr) || !arr.length) return null;
  const sample = arr.find((x) => x && typeof x === 'object'); if (!sample) return null;
  const keys = Object.keys(sample).join(' ').toLowerCase();
  const hasAcct = /account|iban|number/.test(keys), hasMoney = /balance|amount|currency|ledger/.test(keys);
  return (hasAcct && hasMoney) ? arr : null;
}
const GUARD = new Map(), SEEN = new Set(), KEYS = new Set();
const R = { v: 1, kind: 'balance', host: '', login: { st: 'not-run' }, logout: { called: false }, guard: { blocked: [], allowed: [] }, read: { st: 'not-run' }, stop: null };
class Stop extends Error { constructor(reason, detail = '') { super(reason); this.reason = reason; this.detail = detail; } }
const sameOrigin = (u) => { try { return new URL(u).origin === ORIGIN; } catch { return false; } };

// ===== الحارس (قراءة فقط) =====
function guardBump(kind, method, url, rule) {
  const k = kind + ' ' + method + ' ' + L.maskUrlForLog(url) + ' ' + rule;
  const g = GUARD.get(k) || { kind, m: method, p: L.maskUrlForLog(url), rule, n: 0 };
  g.n++; GUARD.set(k, g); return g.n === 1;
}
async function guardRoute(route) {
  const rq = route.request(), m = rq.method(), u = rq.url();
  const g = L.guard(m, u, ORIGIN);
  if (g.ok) { if (g.rule !== 'read') guardBump('allowed', m, u, g.rule); return route.continue(); }
  if (guardBump('blocked', m, u, g.rule)) log('BLOCK ' + m + ' ' + L.maskUrlForLog(u) + ' (' + g.rule + ')');
  return route.abort('blockedbyclient');
}
// حارس نداءاتنا المباشرة (ctx.request مش بيمرّ على route) — بنتأكد قبل أي نداء
function assertAllowed(method, url) { const g = L.guard(method, url, ORIGIN); if (!g.ok) throw new Stop('guard', method + ' ' + L.maskUrlForLog(url) + ' ' + g.rule); return g; }

// ===== التقاط الجلسة + الـcif =====
const PROTO_KEEP = /^(authorization|x-form-id|x-form-r|x-locale|transactiontype|bm_queuable_header_key|queuable|channelid|x-channel|x-channel-id|x-app-version|accept|content-type)$/i;
function onRequest(rq) {
  const u = rq.url(); if (!sameOrigin(u)) return;
  let p = ''; try { p = new URL(u).pathname; } catch { /* */ }
  const h = rq.headers();
  if (L.isLoginPath(p) && rq.method() === 'POST') { AUTH_SENT = true; API_PREFIX = L.loginPrefix(p); }
  for (const k of Object.keys(h)) if (/^(authorization|x-[\w-]*(auth|token|session|csrf|xsrf)[\w-]*)$/i.test(k) && h[k]) { AUTH_HDR[k] = h[k]; addSecret(String(h[k]).replace(/^Bearer\s+/i, '')); }
  // قالب الرؤوس من أول نداء محمي حقيقي (مش الدخول) — عشان x-form-id/x-locale/queuable
  if (!L.isLoginPath(p) && /\/api\/corporate\//.test(p) && h.authorization && !PROTO.authorization) {
    for (const k of Object.keys(h)) if (PROTO_KEEP.test(k) && h[k]) PROTO[k.toLowerCase()] = h[k];
  }
}
function findCif(v, d = 0) {
  if (!v || typeof v !== 'object' || d > 5) return '';
  for (const k of Object.keys(v)) {
    const x = v[k];
    if (/^cif$|^cifnumber$|^customerid$|^corporatecif$/i.test(k) && (typeof x === 'string' || typeof x === 'number')) { const s = String(x).trim(); if (/^[0-9]{3,20}$/.test(s)) return s; }
  }
  for (const k of Object.keys(v)) { const r = findCif(v[k], d + 1); if (r) return r; }
  return '';
}
function onResponse(resp) {
  (async () => {
    const u = resp.url(); if (!sameOrigin(u)) return;
    let p = ''; try { p = new URL(u).pathname; } catch { return; }
    const okStatus = resp.status() < 400;
    if (OBS.dnet && OBS.dnet.length < 30 && /\/api\/corporate\//i.test(p)) OBS.dnet.push(resp.request().method() + ' ' + L.maskPath(p) + ':' + resp.status());
    // التقاط قائمة الأرصدة اللي تطبيق البنك نفسه بيعملها — بالشكل، من غير ما نبني أو نتخمّن مسار (قراءة فقط)
    if (okStatus && /\/api\/corporate\//i.test(p) && !L.isLoginPath(p)) {
      let b = null; try { b = await resp.json(); } catch { b = null; }
      if (b) {
        const arr = looksAccountList(b);
        if (TXNAV.on && /transfer/i.test(p) && resp.request().method() === 'GET') txNavSeen(p, u, b);
        if (arr) { OBS.summary = arr; OBS.summaryEp = L.maskPath(p); OBS.keys = Object.keys(arr.find((x) => x && typeof x === 'object') || {}); }
        else if (/account-?details/i.test(p)) { const d = b.account || b.data || b; const an = String(d.accountNumber || d.accountNo || '').trim(); if (an) OBS.details.set(an, d); OBS.dseq++; OBS.dlast = { an, d }; }
      }
      return;
    }
    if (!L.isLoginPath(p)) return;
    let body = null; try { body = await resp.json(); } catch { return; }
    if (!body || typeof body !== 'object') return;
    R.login._authBody = otpFlag(body) ? 'otp' : 'plain';
    for (const t of findTokens(body)) addSecret(t);
    if (!CIF) { const c = findCif(body); if (c) { CIF = c; addSecret(c); } }
  })().catch(() => {});
}
function findTokens(v, d = 0) { const o = []; if (!v || typeof v !== 'object' || d > 4) return o; for (const k of Object.keys(v)) { const x = v[k]; if (typeof x === 'string' && x.length >= 16 && /token|jwt|session|access|refresh|bearer/i.test(k)) o.push(x); else if (x && typeof x === 'object') o.push(...findTokens(x, d + 1)); } return o; }
const YES = (x) => x === true || /^(true|y|yes|1|required)$/i.test(String(x));
function otpFlag(v, d = 0) { if (!v || typeof v !== 'object' || d > 4) return false; for (const k of Object.keys(v)) { const x = v[k]; if (/^(otp|mfa|2fa|two[-_]?factor|sms)[-_]?(is)?[-_]?(required|needed|pending)$|^(is|requires?)[-_]?(otp|mfa|2fa|two[-_]?factor)([-_]?required)?$|challenge[-_]?(required|type|id|name)?$/i.test(k) && (YES(x) || (/challenge/i.test(k) && typeof x === 'string' && x.length > 0 && !/^(none|false|n|no)$/i.test(x)))) return true; if (x && typeof x === 'object' && otpFlag(x, d + 1)) return true; } return false; }

// ===== أدوات الصفحة =====
async function vis(sel) { try { const l = page.locator(sel); const n = Math.min(await l.count(), 5); for (let i = 0; i < n; i++) if (await l.nth(i).isVisible()) return l.nth(i); } catch { /* */ } return null; }
async function firstVisible(sels) { for (const s of sels) { const e = await vis(s); if (e) return e; } return null; }
async function checkGate(where) {
  if (await vis('iframe[src*="recaptcha/api2/bframe"], iframe[src*="recaptcha/enterprise/bframe"], iframe[src*="hcaptcha"], iframe[src*="challenges.cloudflare"]')) throw new Stop('captcha', where);
  const anchor = await vis('iframe[src*="recaptcha/api2/anchor"], iframe[src*="recaptcha/enterprise/anchor"]');
  if (anchor) { const src = (await anchor.getAttribute('src')) || ''; if (!/size=invisible/.test(src)) throw new Stop('captcha', where); }
  if (await vis('input[autocomplete="one-time-code"], input[name*="otp" i], input[id*="otp" i], input[formcontrolname*="otp" i]')) throw new Stop('otp', where);
  if (where !== 'login-page') {
    const txt = await page.evaluate(() => (document.body ? document.body.innerText : '').slice(0, 4000)).catch(() => '');
    if (/\bOTP\b|one[- ]time (password|code)|verification code|رمز التحقق|كود التحقق|رمز التفعيل|كلمة المرور لمرة واحدة/i.test(txt)) throw new Stop('otp', where);
    // (V4.893 · 657) «البنك طالب تغيير كلمة المرور» بس لما يظهر فورم التغيير نفسه (3 خانات: القديمة + الجديدة + التأكيد، أو خانتين واحدة منهم new/confirm).
    // كلمة «تغيير كلمة المرور» لوحدها في الصفحة (لينك في القايمة مثلاً) مش دليل ⇒ بتتسجل للتشخيص بس ومن غير وقوف.
    const pw = await page.evaluate(() => [...document.querySelectorAll('input[type="password"]')].filter((e) => e.offsetWidth || e.offsetHeight)
      .map((e) => [e.name, e.id, e.getAttribute('formcontrolname'), e.getAttribute('autocomplete'), e.placeholder].join(' '))).catch(() => []);
    const pwTxt = /change (your )?password|password (has )?expired|تغيير كلمة (السر|المرور)|انتهت صلاحية كلمة/i.test(txt);
    if (pw.length >= 3 || (pw.length >= 2 && (pwTxt || pw.some((t) => /new|confirm|جديد|تأكيد/i.test(t))))) throw new Stop('unexpected', where + ':pw-change-form');
    if (pwTxt) R.login.pw_text = 1;
  }
}
const USER_SELS = ['input[autocomplete="username"]', 'input[formcontrolname*="user" i]', 'input[name*="user" i]', 'input[id*="user" i]', 'input[type="email"]', 'input[name*="login" i]', 'input[type="text"]'];
const PW_SEL = 'input[type="password"], input#password, input[id*="passw" i], input[name*="passw" i], input[formcontrolname*="passw" i], input[autocomplete="current-password"]';
async function waitPw(ms) { await page.waitForSelector(PW_SEL, { state: 'visible', timeout: ms }).catch(() => {}); return vis(PW_SEL); }
async function nextBtn() { return firstVisible(['button:has-text("Next")', 'button:has-text("التالي")', 'button:has-text("متابعة")', 'button:has-text("استمرار")', 'form button[type="submit"]', 'button[type="submit"]']); }
async function typeIn(el, v) { await el.click({ timeout: 5000 }).catch(() => {}); await el.fill(''); await el.pressSequentially(String(v), { delay: 70 }); }
async function pageMsg() { return page.evaluate(() => { const e = [...document.querySelectorAll('[role="alert"], .alert, .error, .invalid-feedback, mat-error, .toast-message, .text-danger')].find((x) => x.offsetWidth || x.offsetHeight); return e ? e.innerText.replace(/\s+/g, ' ').trim().slice(0, 100) : ''; }).catch(() => ''); }
const isLoginPage = async () => !!(await vis(PW_SEL));
async function pickUserType(ut) {
  const r = page.locator('input[type="radio"][value*="inquir" i], label:has-text("Inquiry") input[type="radio"], label:has-text("استعلام") input[type="radio"]');
  if (await r.count().catch(() => 0)) { await r.first().check({ timeout: 3000 }).catch(() => {}); return 'inquiry'; }
  const sel = await vis('select[formcontrolname*="type" i], select[name*="type" i], select[id*="usertype" i]');
  if (sel) { const opts = await sel.locator('option').evaluateAll((os) => os.map((o) => ({ t: o.textContent || '', v: o.value || '' }))).catch(() => []);
    const i = opts.findIndex((o) => /inquir|استعلام/i.test(o.t + ' ' + o.v));
    if (i >= 0) { if (ut !== 'inquiry') throw new Stop('unexpected', 'user-type'); await sel.selectOption(opts[i].v); return 'inquiry'; }
    if (opts.some((o) => /maker|checker|authori[sz]er|user ?type|نوع المستخدم|منشئ|معتمد/i.test(o.t + ' ' + o.v))) throw new Stop('unexpected', 'no-inquiry-option'); }
  return ut || '';
}
async function doLogin(base, user, pw, utype) {
  curPage = 'login'; const t0 = Date.now();
  const r = await page.goto(base.href, { waitUntil: 'domcontentloaded', timeout: 45000 });
  R.login.http = r ? r.status() : 0;
  await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
  await checkGate('login-page');
  let pwEl = await vis(PW_SEL);
  // (V4.891) الصفحة أحياناً بتفتح ناقصة (مهمة #141: no-password-field والباقي في نفس التشغيلة نجح) ⇒ ننتظر شوية، ولو لسه مفيش لا خانة مستخدم ولا كلمة مرور
  // نعيد تحميل الصفحة مرة واحدة. آمن: لسه ما كتبناش ولا بعتنا أي بيانات دخول.
  if (!pwEl && !(await firstVisible(USER_SELS))) pwEl = await waitPw(8000);
  if (!pwEl && !(await firstVisible(USER_SELS))) {
    R.login.reload = 1;
    await page.reload({ waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {});
    await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
    await checkGate('login-page');
    pwEl = await waitPw(12000);
  }
  if (!pwEl) {
    const u1 = await firstVisible(USER_SELS), nx = await nextBtn();
    if (u1 && nx) {
      R.login.two_step = true; R.login.utype = await pickUserType(utype);
      await typeIn(u1, user); await sleep(600); await nx.click({ timeout: 5000 }).catch(() => {});
      await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
      pwEl = await waitPw(12000);
      if (pwEl && R.login.utype !== 'inquiry') R.login.utype = await pickUserType(utype);
    }
  }
  if (!pwEl) throw new Stop('unexpected', R.login.two_step ? 'no-password-after-next' : 'no-password-field');
  if (!R.login.two_step) {
    R.login.utype = await pickUserType(utype);
    const uEl = await firstVisible(USER_SELS);
    if (!uEl) throw new Stop('unexpected', 'no-username-field');
    await typeIn(uEl, user); await sleep(500);
  }
  await typeIn(pwEl, pw); await sleep(500);
  const authWait = page.waitForResponse((rs) => { try { return L.isLoginPath(new URL(rs.url()).pathname) && rs.request().method() === 'POST'; } catch { return false; } }, { timeout: 35000 }).catch(() => null);
  await pwEl.press('Enter');
  await sleep(4000);
  if (!AUTH_SENT) { const btn = await firstVisible(['form button[type="submit"]', 'button[type="submit"]', 'input[type="submit"]']); if (btn) await btn.click({ timeout: 5000 }).catch(() => {}); }
  const ar = await authWait;
  if (!ar) { await checkGate('after-submit'); throw new Stop('unexpected', 'no-auth-response'); }
  R.login.auth_http = ar.status();
  // (V4.893) 5xx/429 من البنك = عطل عارض مش «كلمة مرور غلط» ⇒ وقوف عادي من غير إيقاف الحساب
  if (ar.status() >= 500 || ar.status() === 429) { R.login.page_msg = await pageMsg(); throw new Stop('unexpected', 'bank-http-' + ar.status()); }
  if (ar.status() >= 400) { await checkGate('after-submit'); R.login.page_msg = await pageMsg(); throw new Stop('login_failed', 'http-' + ar.status()); }
  if (R.login._authBody === 'otp') throw new Stop('otp', 'auth-response');
  LOGGED_IN = true; curPage = 'home';
  await page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {});
  await calm(1500, 1000);
  await checkGate('after-login');
  if (await isLoginPage()) throw new Stop('login_failed', 'still-on-login');
  R.login.st = 'ok'; R.login.ms = Date.now() - t0;
  log('login ok');
}

// ===== نداءاتنا المباشرة (تشارك كوكيز الجلسة) =====
function apiUrl(ep) { return ORIGIN + API_PREFIX + '/api/corporate/' + ep.replace(/^\/+/, ''); }
function reqHeaders(extra) { const h = { Accept: 'application/json', ...PROTO, ...AUTH_HDR, ...(extra || {}) }; delete h['x-request-id']; return h; }
async function apiGet(ep) {
  const url = apiUrl(ep); assertAllowed('GET', url);
  const rs = await ctx.request.get(url, { headers: reqHeaders(), timeout: 20000, failOnStatusCode: false, maxRedirects: 0 });
  const st = rs.status(); let j = null; try { j = await rs.json(); } catch { /* */ } await rs.dispose();
  return { st, j };
}
async function apiPost(ep, data) {
  const url = apiUrl(ep); assertAllowed('POST', url);
  const rs = await ctx.request.post(url, { headers: reqHeaders({ 'Content-Type': 'application/json' }), data: JSON.stringify(data || {}), timeout: 20000, failOnStatusCode: false, maxRedirects: 0 });
  const st = rs.status(); let j = null; try { j = await rs.json(); } catch { /* */ } await rs.dispose();
  return { st, j };
}

const numKeys = { total: ['totalBalance', 'balance', 'availableBalance', 'currentBalance', 'ledgerBalance', 'accountBalance', 'total'], avail: ['availableBalance', 'available', 'availableAmount', 'balance'], unc: ['uncollectedBalance', 'uncollected', 'unclearedBalance', 'holdAmount', 'blockedAmount'] };
const pick = (o, keys) => { for (const k of keys) if (o && o[k] != null && o[k] !== '') return o[k]; return null; };
function noteValues(o) { if (!o || typeof o !== 'object') return; for (const k of Object.keys(o)) { const v = o[k]; if (v && typeof v === 'object') noteValues(v); else if (typeof v === 'string' && v.length >= 3 && /account|iban|name|cif|customer|holder|branch/i.test(k)) addSecret(v); } }

async function waitSummary(ms) { const t0 = Date.now(); while (Date.now() - t0 < ms && !timedOut) { if (Array.isArray(OBS.summary) && OBS.summary.length) return OBS.summary; await sleep(400); } return Array.isArray(OBS.summary) && OBS.summary.length ? OBS.summary : null; }
// نروح شاشة «ملخص الحساب» ← تبويب «حسابات» عشان تطبيق البنك هو اللي يجيب قائمة الأرصدة (بالـx-form-id الصح)، وإحنا نلاقط الرد
async function clickFirst(sels, timeout) { for (const s of sels) { const e = await vis(s); if (e) { try { await e.click({ timeout: timeout || 5000 }); return true; } catch { /* */ } } } return false; }
async function gotoAccounts() {
  const nav = await clickFirst(['a:has-text("ملخص الحساب")', '[href*="account-summary" i]', '[href*="accountsummary" i]', '[routerlink*="account-summary" i]', 'a:has-text("Account Summary")', 'span:has-text("ملخص الحساب")'], 6000);
  if (nav) { await page.waitForLoadState('networkidle', { timeout: 12000 }).catch(() => {}); await calm(1500, 1000); }
  // تبويب «حسابات» (لو مش مفتوح افتراضياً)
  if (!(Array.isArray(OBS.summary) && OBS.summary.length)) { await clickFirst(['[role="tab"]:has-text("حسابات")', 'a:has-text("حسابات")', 'button:has-text("حسابات")', 'li:has-text("حسابات")', 'a:has-text("Accounts")'], 4000); await calm(1500, 1000); }
  return nav;
}
// (V4.874) «تحت التحصيل» مش في ملخص الحسابات — بيظهر في «تفاصيل الحساب» بس. بندوس على رقم كل حساب في شاشة الملخص
// عشان تطبيق البنك نفسه ينده account-details (POST مسموح في الحارس) ونلاقط الرد، وبعدين نرجع. ممنوع أي ضغطة بره صفحة الحسابات. الإيقاف: BM_DETAILS=0
async function openDetails(list) {
  const t0 = Date.now(), res = []; const home = page.url();
  OBS.dnet = [];
  for (const a of list.slice(0, 12)) {
    if (timedOut || Date.now() - t0 > 75000) { res.push('time'); break; }
    const an = String(a.accountNumber || a.accountNo || '').trim(); if (!an) continue;
    if (OBS.details.has(an)) { res.push('had'); continue; }
    const u = page.url(); if (/transfer|payment|bill/i.test(u)) { res.push('nt'); break; }
    // (V4.877) بعد الرجوع الملخص بيترسم تاني ⇒ نستنى رقم الحساب نفسه يظهر (لحد 6 ث) بدل 1.5 ث — كان سبب محتمل لـ«nr» في الحساب التاني (الريال)
    let e = null;
    for (const q of [an, an.slice(-10), an.slice(-6)]) { if (!q || q.length < 6) continue; try { const l = page.getByText(q, { exact: false }).first(); if (await l.isVisible({ timeout: e === null && q === an ? 6000 : 1500 })) { e = l; break; } } catch { /* */ } }
    if (!e) { res.push('nf'); continue; }
    const s0 = OBS.dseq; OBS.dnet.push('#' + res.length);
    try { await e.click({ timeout: 4000 }); } catch { res.push('nc'); continue; }
    for (let k = 0; k < 40 && !OBS.details.has(an) && OBS.dseq === s0; k++) await sleep(250);
    // رد التفاصيل وصل بس رقم الحساب فيه بشكل مختلف (أصفار/IBAN/حقل تاني) ⇒ نربطه بالحساب اللي دوسنا عليه ونسجّل أسماء الحقول بس
    if (!OBS.details.has(an) && OBS.dseq > s0 && OBS.dlast && OBS.dlast.d && typeof OBS.dlast.d === 'object') {
      OBS.details.set(an, OBS.dlast.d); res.push('ok~'); (R.read.dmis = R.read.dmis || []).push({ got: OBS.dlast.an ? 'an:' + (OBS.dlast.an.length) : 'none', keys: Object.keys(OBS.dlast.d).slice(0, 40) });
    } else res.push(OBS.details.has(an) ? 'ok' : 'nr');
    if (page.url() !== home) { try { await page.goBack({ waitUntil: 'domcontentloaded', timeout: 12000 }); } catch { try { await page.goto(home, { waitUntil: 'domcontentloaded', timeout: 15000 }); } catch { /* */ } } await sleep(800); }
    else { try { await page.keyboard.press('Escape'); } catch { /* */ } await sleep(400); }
  }
  R.read.dnet = OBS.dnet; OBS.dnet = null;
  R.read.dclick = res; R.read.dms = Date.now() - t0;
  const d0 = [...OBS.details.values()][0]; if (d0 && typeof d0 === 'object') { R.read.dk = Object.keys(d0).slice(0, 60); R.read.drel = [...OBS.details.values()].slice(0, 12).map((d) => { const b = Number(d.availableBalance != null ? d.availableBalance : d.balance), o = {}; for (const k of Object.keys(d)) { const v = Number(d[k]); if (d[k] === null || d[k] === '' || typeof d[k] === 'boolean' || typeof d[k] === 'object' || !isFinite(v) || /number|cif|id$|code|iban/i.test(k)) continue; o[k] = v === 0 ? '0' : !isFinite(b) ? 'n' : v === b ? '=' : v > b ? '>' : '<'; } return o; }); }
}
async function readBalances() {
  curPage = 'balances'; R.read.st = 'run';
  if (!CIF) throw new Stop('unexpected', 'no-cif');
  // تطبيق البنك هو اللي يجيب قائمة الأرصدة (بالـx-form-id الصح) وإحنا نلاقط الرد — بدل ما نبني الطلب بإيدينا (كان بيرجّع 500).
  let list = await waitSummary(2500);                       // لو التطبيق جابها تلقائياً بعد الدخول
  if (!list) { R.read.navigated = await gotoAccounts(); list = await waitSummary(15000); }   // وإلا: ملخص الحساب ← حسابات
  R.read.observed = !!list;
  R.read.summary_ep = OBS.summaryEp || '';
  R.read.keys = OBS.keys || [];                             // أسماء الحقول (من غير قيم) — للتأكّد/الضبط
  if (!list) throw new Stop('read_failed', 'summary-not-observed');
  noteValues(list);
  R.read.accounts = list.length;
  // (V4.874) أسماء الحقول الرقمية وعلاقتها بـ balance (من غير قيم) — عشان نعرف أنهي حقل فيه «تحت التحصيل»
  try { R.read.rel = list.slice(0, 12).map((a) => { const b = Number(a.balance), o = {}; for (const k of Object.keys(a)) { const v = Number(a[k]); if (a[k] === null || a[k] === '' || typeof a[k] === 'boolean' || !isFinite(v) || /number|cif|id$|code/i.test(k)) continue; o[k] = v === 0 ? '0' : !isFinite(b) ? 'n' : v === b ? '=' : v > b ? '>' : '<'; } return o; }); } catch { /* */ }
  if (env.BM_DETAILS !== '0') await openDetails(list);
  const rows = []; let details = 0, det_err = 0;
  for (const a of list.slice(0, 30)) {
    const acctNo = String(a.accountNumber || a.accountNo || a.number || a.iban || '').trim();
    if (!acctNo) continue;
    addSecret(acctNo);
    const row = {
      account_no: acctNo,
      currency: String(a.currency || a.currencyCode || a.accountCurrency || '').trim(),
      account_name: String(a.accountName || a.name || a.customerName || '').trim(),
      account_type: String(a.accountType || a.accountTypeCategory || a.type || '').trim(),
      branch: String(a.branchCode || a.branchId || a.branch || '').trim(),
      cif: CIF,
      total: pick(a, numKeys.total),
      available: pick(a, numKeys.avail),
      uncollected: pick(a, numKeys.unc),
    };
    // تفاصيل الحساب: لو التطبيق نفسه نداها ولقطناها نستخدمها (العلق/تحت التسوية)؛ مش بنبني نداء بإيدينا.
    const d = OBS.details.get(acctNo);
    if (d && typeof d === 'object') {
      noteValues(d); details++;
      const t = pick(d, numKeys.total), av = pick(d, numKeys.avail), uc = pick(d, numKeys.unc);
      if (t != null) row.total = t; if (av != null) row.available = av; if (uc != null) row.uncollected = uc;
      if (!row.currency) row.currency = String(d.currency || '').trim();
      if (!row.account_name) row.account_name = String(d.customerName || d.accountName || '').trim();
      if (!row.branch) row.branch = String(d.branchCode || '').trim();
    }
    rows.push(row);
  }
  R.read.details = details; R.read.det_err = det_err; R.read.rows = rows.length;
  R.read.st = 'ok';
  log('read ' + rows.length + ' acct · details ' + details + '/' + list.length + (det_err ? ' (det_err ' + det_err + ')' : ''));
  return rows;
}

// ===== (V4.863) فحص التحويلات — قراءة بس (GET) من مسارات ENDPOINTS.md: بيسجّل في التقرير حالة كل نداء + عدد الصفوف + أسماء الحقول بس (من غير أي قيمة) =====
// الغرض: نعرف شكل سجل التحويلات بحالاته (منفّذ/بانتظار الاعتماد/مُرسل للتفويض) قبل ما نبني التخزين والعرض. ما بيوقفش قراءة الأرصدة أبداً. الإيقاف: BM_TXSCAN=0
const TX_EPS = [['inside', 'inside-transfer/transfers/history/inside/{cif}/status/'], ['outside', 'outside-transfer/transfers/history/outside/{cif}/status/'], ['swift', 'outside-transfer/transfers/dashboard/swift/{cif}/status/']];
const TX_ST = ['HISTORY', 'PENDING_APPROVAL', 'SUBMITTED_FOR_APPROVAL'];
function findArr(j, d = 0) {
  if (Array.isArray(j)) return { a: j, at: '' };
  if (!j || typeof j !== 'object' || d > 3) return null;
  for (const k of Object.keys(j)) { const v = j[k]; if (Array.isArray(v)) return { a: v, at: k }; }
  for (const k of Object.keys(j)) { const r = findArr(j[k], d + 1); if (r) return { a: r.a, at: k + (r.at ? '.' + r.at : '') }; }
  return null;
}
function keysOf(o, d = 0) {   // أسماء الحقول بس (والمتداخلة بنقطة) — من غير قيم
  if (!o || typeof o !== 'object' || Array.isArray(o) || d > 1) return [];
  const out = []; for (const k of Object.keys(o).slice(0, 60)) { out.push(k); const v = o[k]; if (v && typeof v === 'object' && !Array.isArray(v)) for (const kk of keysOf(v, d + 1)) out.push(k + '.' + kk); }
  return out.slice(0, 90);
}
// ===== (V4.867) التنقّل في شاشات التحويلات زي تسجيل المالك (Chrome Recorder 14/12) — قراءة بس =====
// بندوس على روابط القايمة (المكتملة/المقدّمة/المؤجلة/المرفوضة) والتبويبات (داخل بنك مصر/محلية/عالمية) وبنلاقط ردود تطبيق البنك نفسه (GET).
// ممنوع نهائياً: «تحويل جديد» وأي زرار تنفيذ/اعتماد — مش في القايمة أصلاً، والحارس بيمنع أي طلب غير GET. الإيقاف: BM_TXNAV=0
const TXNAV = { on: false, sec: '', seen: [] };
const TXNAV_SECS = [['done', '#dashboard-sidenav-transfers-history-lable'], ['submitted', '#dashboard-sidenav-submitted-for-approval-lable'],
  ['scheduled', '#dashboard-sidenav-scheduled-transfers-lable'], ['rejected', '#dashboard-sidenav-rejected-transfers-lable']];
const TXNAV_TABS = ['#bm-tab-header-1 > div', '#bm-tab-header-2 > div', '#bm-tab-header-3 > div', '#bm-tab-header-4 > div'];
// (V4.870) لو الـid مش موجود ⇒ ندوّر بالاسم الظاهر زي تسجيل المالك (text/…)
const TXNAV_TXT = { '#dashboard-sidenav-transfers-history-lable': 'التحويلات المكتملة', '#dashboard-sidenav-submitted-for-approval-lable': 'التحويلات المقدمه',
  '#dashboard-sidenav-scheduled-transfers-lable': 'التحويلات المؤجلة', '#dashboard-sidenav-rejected-transfers-lable': 'التحويلات المرفوضه',
  '#bm-tab-header-2 > div': 'داخل بنك مصر', '#bm-tab-header-3 > div': 'تحويلات محلية', '#bm-tab-header-4 > div': 'تحويلات عالمية' };
function txKindOf(p) { return /swift|international|global/i.test(p) ? 'swift' : /outside|local|ach|instapay/i.test(p) ? 'outside' : /inside|within|own|internal/i.test(p) ? 'inside' : ''; }
function txNavSeen(p, u, b) {
  const fa = findArr(b), mp = L.maskPath(p), kind = txKindOf(p);
  const row = { sec: TXNAV.sec, ep: mp, q: L.paramNames(u), n: fa ? fa.a.length : null, at: fa ? fa.at : '', keys: fa ? keysOf(fa.a.find((x) => x && typeof x === 'object') || {}) : keysOf(b).slice(0, 30), kind };
  if (TXNAV.seen.length < 60) TXNAV.seen.push(row);
  if (fa && fa.a.length) {
    for (const x of fa.a) noteValues(x);
    // (V4.871) نفس التحويل بيرجع أكتر من مرة (كل فتح للصفحة/التبويب) ⇒ مرة واحدة بس لكل نوع+رقم (آخر نسخة)
    if (kind && env.BM_TXSTORE !== '0') for (const x of fa.a) if (x && typeof x === 'object' && (x.transferId != null || x.id != null) && TXROWS.length < 3000) {
      const m = mapTx(kind, x), k = m.kind + '|' + m.id, i = TXROWS.findIndex((r) => r.kind + '|' + r.id === k);
      if (i >= 0) TXROWS[i] = m; else TXROWS.push(m);
    }
  }
}
// (V4.873 · تسريع) بدل «استنى الشبكة تهدى + ثواني ثابتة» ⇒ نستنى رد قائمة التحويلات نفسه (GET) وبعده لحظة للعرض
const TX_API_RE = /\/api\/corporate\/(inside|outside)-transfer\//i;
async function settleTx(trigger, ms = 9000) {
  const p = page.waitForResponse((r) => TX_API_RE.test(r.url()) && r.request().method() === 'GET', { timeout: ms }).then(() => true, () => false);
  await trigger();
  const got = await p;
  await sleep(got ? 500 : 300);
  return got;
}
async function txNav() {
  if (env.BM_TXNAV === '0' || timedOut) return;
  const prev = curPage; curPage = 'txnav'; const t0 = Date.now(); TXNAV.on = true; const back0 = page.url();
  R.txnav = { clicks: [], seen: TXNAV.seen };
  const click = async (sel, tag) => {
    if (timedOut || Date.now() - t0 > 220000) return false;
    // (V4.871) ممنوع أي ضغطة جوه صفحات «تحويل جديد» (أيقونة التحويلات نفسها بتفتح new-transfers) — غير أيقونة التحويلات نفسها
    // (V4.872) مسموح بس جوه صفحات السجل الأربعة (المكتملة/المقدّمة/المؤجلة/المرفوضة) — أي صفحة تانية (زي «تحويل جديد») ممنوع
    { const u = page.url(); if (sel !== '#transfers-icon' && (/new-transfer/i.test(u) || !/\/transfers\/dashboard\/(transfers-history|submitted-for-approval|scheduled-transfers|rejected-transfers)(\/|$)/.test(u))) { R.txnav.clicks.push(tag + ':nt'); return false; } }
    // (V4.869) روابط القايمة الجانبية بتبقى مخفية (أيقونات بس) في الشاشة الواسعة ⇒ نستنى العنصر يتحمّل، ولو مخفي ندوس على الرابط اللي هو جواه (تنقّل GET عادي)
    let e = await vis(sel);
    // (V4.877 · تسريع) التبويبات بتترسم مع الصفحة — لو مش موجودة بعد 1.5 ث يبقى القسم ماعندوش التبويب ده (زي المؤجلة: محلية/عالمية)
    if (!e) { try { await page.locator(sel).first().waitFor({ state: 'attached', timeout: /tab-header/.test(sel) ? 1500 : 6000 }); } catch { /* */ } e = await vis(sel); }
    if (!e && TXNAV_TXT[sel] && !(await page.locator(sel).count().catch(() => 0))) {   // بالاسم (أول عنصر ظاهر نصّه بالظبط)
      try { const t = page.getByText(TXNAV_TXT[sel], { exact: true }); const n = Math.min(await t.count(), 5); for (let i = 0; i < n; i++) if (await t.nth(i).isVisible()) { e = t.nth(i); tag += '~t'; break; } } catch { /* */ }
    }
    if (!e) {
      let hid = false;
      if (await page.locator(sel).count().catch(() => 0)) try { hid = await page.locator(sel).first().evaluate((el) => { const t = el.closest('a,button,li,[role="button"],[routerlink]') || el; t.click(); return true; }, null, { timeout: 3000 }); } catch { /* */ }
      if (!hid) { R.txnav.clicks.push(tag + ':x'); return false; }
      await page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {}); await sleep(1500);
      R.txnav.clicks.push(tag + ':hid'); return true;
    }
    let clkErr = false;
    const got = await settleTx(async () => { try { await e.click({ timeout: 6000 }); } catch { clkErr = true; } }, sel === '#transfers-icon' ? 2500 : 7000);   // الأيقونة بتفتح «تحويل جديد» (مفيهاش قائمة) ⇒ مانستناش 7 ث
    if (clkErr) { R.txnav.clicks.push(tag + ':err'); return false; }
    R.txnav.clicks.push(tag + (got ? ':ok' : ':ok0')); return true;
  };
  const TXNAV_ROUTE = { done: 'transfers-history', submitted: 'submitted-for-approval', scheduled: 'scheduled-transfers', rejected: 'rejected-transfers' };
  // (V4.871) صفحات السجل بعنوانها المباشر زي المتصفح (المالك 14/12: .../transfers/dashboard/transfers-history/inside-bm) — GET بس
  const curPath = () => { try { return new URL(page.url()).pathname; } catch { return ''; } };
  const navSec = async (sec) => {
    if (timedOut || Date.now() - t0 > 200000) return false;
    const rt = TXNAV_ROUTE[sec]; if (!rt) return false;
    let navErr = false;
    await settleTx(async () => { try { await page.goto(ORIGIN + '/bmonlinebusiness/transfers/dashboard/' + rt + '/inside-bm', { waitUntil: 'domcontentloaded', timeout: 25000 }); } catch { navErr = true; } }, 12000);
    if (navErr) { R.txnav.clicks.push('nav-' + sec + ':err'); return false; }
    try { await page.locator('#bm-tab-header-1').first().waitFor({ state: 'visible', timeout: 5000 }); } catch { /* */ }
    const at = curPath(), okp = at.includes(rt);
    if (/login|auth/i.test(at) && !okp) { R.txnav.lost = true; }
    R.txnav.clicks.push('nav-' + sec + ':' + (okp ? 'ok' : at.replace(/\d{3,}/g, ':n').slice(-50)));
    return okp;
  };
  const vp0 = page.viewportSize();
  try { if (env.BM_TXNAV_VP === '1') await page.setViewportSize({ width: 961, height: 703 }); } catch { /* */ }   // نفس مقاس تسجيل المالك (V4.870: الشاشة الأضيق بتخفي أيقونة التحويلات ⇒ مقفول افتراضياً)
  try {
    let ok = await click('#transfers-icon', 'icon');
    {   // تشخيص: معرّفات القايمة/التبويبات الموجودة (أسماء بس، من غير بيانات) + المسار
      try { R.txnav.diag = await page.evaluate(() => ({ path: location.pathname.replace(/\d{3,}/g, ':n'), ids: Array.from(document.querySelectorAll('[id]')).map((x) => x.id).filter((i) => /sidenav|transfer|tab-header|trx|icon|menu|nav/i.test(i)).slice(0, 80),
        txt: ['التحويلات المكتملة', 'التحويلات المقدمه', 'التحويلات المؤجلة', 'التحويلات المرفوضه', 'داخل بنك مصر'].filter((t) => document.body.innerText.includes(t)) })); } catch { /* */ }
    }
    if (!ok) {   // من صفحة الرئيسية زي التسجيل — ولو برضه مفيش ⇒ نرجع للصفحة اللي كنا فيها (عشان الخروج يفضل مضمون)
      const back = page.url();
      try { await page.goto(ORIGIN + '/bmonlinebusiness/payments/dashboard', { waitUntil: 'domcontentloaded', timeout: 20000 }); await sleep(2500); } catch { /* */ }
      ok = await click('#transfers-icon', 'icon2');
      if (!ok) { try { await page.goto(back, { waitUntil: 'domcontentloaded', timeout: 20000 }); await sleep(2000); } catch { /* */ } }
    }
    // (V4.871) صفحات السجل بمسارها جوه التطبيق (من غير إعادة تحميل): رابط موجود في الصفحة لو فيه، وإلا تنقّل الراوتر (pushState) — GET بس
    if (ok) {
      try { R.txnav.links = await page.evaluate(() => Array.from(new Set(Array.from(document.querySelectorAll('a[href],[routerlink],[ng-reflect-router-link]')).map((a) => a.getAttribute('href') || a.getAttribute('routerlink') || a.getAttribute('ng-reflect-router-link') || '')
        .filter((h) => /transfer/i.test(h)).map((h) => h.replace(/\d{3,}/g, ':n')))).slice(0, 40)); } catch { /* */ }
    }
    ok = true;   // (V4.871) الصفحات بعنوانها — مش محتاجين الأيقونة
    for (const [sec, sel] of TXNAV_SECS) {
      TXNAV.sec = sec;
      if (R.txnav.lost) break;
      if (!(await navSec(sec))) continue;
      // الصفحة اتفتحت على «داخل بنك مصر» (التبويب 2) وقائمته اتجابت ⇒ نبدأ بالباقي ونسيبه (تسريع V4.873)
      for (const i of [0, 2, 3]) { if (await click(TXNAV_TABS[i], sec + '-t' + (i + 1))) R.txnav.clicks.push('p:' + curPath().split('/').slice(-2).join('/')); }
    }
    // (V4.868) فحص إيصال واحد (زي تسجيل المالك): أول تحويل مكتمل ⇐ «تحميل الإيصال» ⇐ بنسجّل شكل الطلب ونوع/حجم الملف بس، والملف بيتمسح فوراً. إيقاف: BM_RCPT_PROBE=0
    if (ok && env.BM_RCPT_PROBE === '1' && !timedOut) {   // (632) التجربة بقت اختيارية — الشغل الفعلي في rcptRun
      const rc = R.txnav.rcpt = { net: [] };
      const onRq = (rq) => { try { const u = rq.url(); if (rc.net.length < 40) { if (sameOrigin(u)) rc.net.push({ m: rq.method(), p: L.maskPath(new URL(u).pathname), q: L.paramNames(u), t: rq.resourceType() }); else if (!/google|adrum|appdynamics|analytics|doubleclick/i.test(u)) rc.net.push({ m: rq.method(), x: new URL(u).hostname.split('.').slice(-2).join('.'), p: L.maskPath(new URL(u).pathname), t: rq.resourceType() }); } } catch { /* */ } };
      const onRs = (rs) => { try { const u = rs.url(); if (!sameOrigin(u)) return; const x = rc.net.find((n) => n.p === L.maskPath(new URL(u).pathname) && n.st == null); if (x) { x.st = rs.status(); x.ct = String(rs.headers()['content-type'] || '').slice(0, 40); x.cd = /attachment|filename/i.test(String(rs.headers()['content-disposition'] || '')); } } catch { /* */ } };
      try {
        TXNAV.sec = 'rcpt';
        if (R.txnav.lost || !(await navSec('done'))) throw new Error('no-history-page'); await click('#bm-tab-header-3 > div', 'r-t3');
        page.on('request', onRq); page.on('response', onRs);
        if (await click('#bm-table-row-1 > div:nth-of-type(2) div.bm-text-xs', 'r-row')) {
          // (V4.872) الزرار بالاسم الأول (زي التسجيل aria/تحميل الإيصال) — #button-1 احتياطي · وبنراقب التنزيل أو صفحة جديدة (blob/pdf) 40 ثانية
          let b = null; try { await page.getByRole('button', { name: 'تحميل الإيصال' }).first().waitFor({ state: 'visible', timeout: 8000 }); b = page.getByRole('button', { name: 'تحميل الإيصال' }).first(); } catch { /* */ }
          if (!b) b = await vis('#button-1');
          if (b) {
            try { rc.btn_txt = String(await b.innerText({ timeout: 2000 })).replace(/\s+/g, ' ').trim().slice(0, 30); } catch { /* */ }
            const ctx = page.context(); let pop = null; const onPop = (pg) => { pop = pg; };
            ctx.on('page', onPop);
            const dlP = Promise.race([page.waitForEvent('download', { timeout: 60000 }), ctx.waitForEvent('page', { timeout: 60000 }).then((pg) => pg.waitForEvent('download', { timeout: 30000 }))]).catch(() => null);
            // (V4.872) المالك: الزرار بيفتح «حفظ باسم» للـPDF على طول ⇒ غالباً File System Access (showSaveFilePicker) ومفيش download event.
            // بنلفّ الدالة دي جوه صفحتنا بس: بنمسك الملف اللي التطبيق كتبه (حجم + أول 4 بايت + الامتداد) من غير ما نحفظ حاجة على القرص
            try { rc.fsapi = await page.evaluate(() => {
              if (typeof window.showSaveFilePicker !== 'function') return 'none';
              window.__bmRc = null;
              window.showSaveFilePicker = async (opt) => {
                const parts = []; const nm = String((opt && opt.suggestedName) || '');
                return { kind: 'file', name: nm, createWritable: async () => ({
                  write: async (d) => { parts.push(d && d.data !== undefined ? d.data : d); },
                  close: async () => { try { const bl = new Blob(parts); const u8 = new Uint8Array(await bl.slice(0, 4).arrayBuffer()); window.__bmRc = { size: bl.size, magic: String.fromCharCode.apply(null, Array.from(u8)).replace(/[^\x20-\x7e]/g, '.'), ext: (nm.match(/\.[A-Za-z0-9]{2,5}$/) || [''])[0].toLowerCase() }; } catch (e) { window.__bmRc = { err: 1 }; } },
                  abort: async () => {} }) };
              };
              return 'wrapped';
            }); } catch { /* */ }
            // (V4.873) لو الزرار بيفتح نافذة الطباعة («حفظ كـPDF») أو بيعمل ملف blob ⇒ نعرف ده (من غير ما نفتح أي نافذة)
            try { await page.evaluate(() => {
              window.__bmHk = { print: 0, blob: [], a: 0, rej: [] };
              window.addEventListener('unhandledrejection', (e) => { try { if (window.__bmHk.rej.length < 5) window.__bmHk.rej.push(String(e.reason && (e.reason.message || e.reason)).replace(/\d{3,}/g, ':n').slice(0, 160)); } catch (x) {} });
              window.print = () => { window.__bmHk.print++; };
              // مكتبات الطباعة بتعمل iframe مخفي وتطبع منه ⇒ نلفّ print بتاعه كمان
              const hookF = (f) => { try { const w = f.contentWindow; if (w && !w.__bmP) { w.__bmP = 1; w.print = () => { window.__bmHk.print++; window.__bmHk.ifr = 1; }; } } catch (e) {} };
              new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) if (n && n.tagName === 'IFRAME') { hookF(n); n.addEventListener('load', () => hookF(n)); } }).observe(document.documentElement, { childList: true, subtree: true });
              const oc = URL.createObjectURL; URL.createObjectURL = (o) => { try { window.__bmHk.blob.push({ t: String((o && o.type) || ''), n: (o && o.size) || 0 }); } catch (e) {} return oc.call(URL, o); };
              const de = HTMLAnchorElement.prototype.dispatchEvent; HTMLAnchorElement.prototype.dispatchEvent = function (ev) { try { if (this.hasAttribute('download')) window.__bmHk.a++; } catch (e) {} return de.call(this, ev); };
              const ac = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () { try { if (this.hasAttribute('download')) window.__bmHk.a++; } catch (e) {} return ac.call(this); };
            }); } catch { /* */ }
            // أخطاء الصفحة وقت الضغط (نص الرسالة بس، الأرقام مخفية) — عشان نعرف لو تجهيز الـPDF فشل في المتصفح بتاعنا
            rc.errs = []; const onCE = (m) => { try { if (m.type() === 'error' && rc.errs.length < 6) rc.errs.push(String(m.text()).replace(/\d{3,}/g, ':n').slice(0, 140)); } catch { /* */ } };
            const onPE = (e) => { try { if (rc.errs.length < 6) rc.errs.push('PE ' + String(e && e.message || e).replace(/\d{3,}/g, ':n').slice(0, 140)); } catch { /* */ } };
            page.on('console', onCE); page.on('pageerror', onPE);
            try { await b.click({ timeout: 6000 }); rc.clicked = true; } catch { rc.clicked = false; }
            setTimeout(() => { try { page.off('console', onCE); page.off('pageerror', onPE); } catch { /* */ } }, 45000);
            if (rc.fsapi === 'wrapped') { for (let k = 0; k < 20; k++) { const v = await page.evaluate(() => window.__bmRc).catch(() => null); if (v) { rc.fs = v; break; } await sleep(1000); } }
            const dl = rc.fs ? null : await dlP;
            try { rc.hk = await page.evaluate(() => window.__bmHk); } catch { /* */ }
            // (V4.875) الحل الجذري: كود البنك بيعمل الإيصال من «قالب الإيصال» نفسه (مكوّن *Receipt: Own/Inside/Outside — downloadPdf(location.nativeElement.children[0])).
            // ⇒ بندوّر على القالب ده في الصفحة ونصوّره صورة عالية الجودة (نفس المحتوى الرسمي اللي الـPDF بيتعمل منه) — هنا تجربة: الحجم والمقاس بس، ومن غير حفظ
            try {
              rc.tpl = await page.evaluate(() => {
                const tags = Array.from(document.querySelectorAll('*')).filter((e) => /receipt/i.test(e.tagName)).slice(0, 8);
                return tags.map((e) => { const c = e.children[0] || e, r = c.getBoundingClientRect(), cs = getComputedStyle(c);
                  return { tag: e.tagName.toLowerCase(), ch: e.children.length, w: Math.round(r.width), h: Math.round(r.height), x: Math.round(r.left), y: Math.round(r.top), disp: cs.display, vis: cs.visibility, pos: getComputedStyle(e).position, txt: (c.innerText || '').length }; });
              });
              // القالب بيترسم برّه الشاشة (top:-1000) وبمقاس صفر ⇒ ناخد نسخة منه (بنفس الـclasses والـstyles بتاعة البنك) في إطار أبيض ظاهر بعرض ثابت
              // ونكبّرها بـzoom (النص والشعار بيترسموا من جديد بدقة عالية — مش تكبير صورة) ⇒ صورة حادة. ده تجربة: المقاس والحجم بس
              const tg = (rc.tpl || []).find((t) => t.txt > 50);
              if (tg) {
                rc.clone = await page.evaluate((tag) => {
                  const src = document.querySelector(tag); if (!src) return 'none';
                  const old = document.getElementById('__bmR'); if (old) old.remove();
                  const box = document.createElement('div'); box.id = '__bmR';
                  box.style.cssText = 'position:fixed;left:0;top:0;width:794px;background:#fff;z-index:2147483647;zoom:2.5;direction:rtl';
                  const cl = src.cloneNode(true); cl.style.cssText = 'display:block;position:static;top:auto;left:auto;width:100%';
                  box.appendChild(cl); document.body.appendChild(box);
                  const r0 = box.getBoundingClientRect();
                  // تشخيص: شجرة الأصل (أول 40 عنصر) — tag/class/display/position/height/overflow
                  const dg = []; const walk = (el, d) => { if (dg.length >= 40 || d > 6) return; const cs = getComputedStyle(el); const rr = el.getBoundingClientRect();
                    dg.push([d, el.tagName.toLowerCase(), String(el.className && el.className.baseVal !== undefined ? el.className.baseVal : el.className || '').slice(0, 40), cs.display, cs.position, Math.round(rr.width) + 'x' + Math.round(rr.height), cs.height, cs.maxHeight, cs.overflow, cs.visibility, cs.transform === 'none' ? '' : cs.transform.slice(0, 30), (el.childElementCount ? '' : (el.textContent || '').trim().length)].join('|'));
                    for (const c of el.children) walk(c, d + 1); };
                  walk(src, 0);
                  // تصليح في النسخة بس: مسح أي ارتفاع/قصّ/إخفاء/إزاحة
                  for (const e of [cl, ...cl.querySelectorAll('*')]) { const cs = getComputedStyle(e);
                    if (cs.display === 'none' && (e.textContent || '').trim()) e.style.setProperty('display', 'block', 'important');
                    e.style.setProperty('max-height', 'none', 'important'); e.style.setProperty('overflow', 'visible', 'important');
                    if (cs.height === '0px') e.style.setProperty('height', 'auto', 'important');
                    if (cs.visibility === 'hidden') e.style.setProperty('visibility', 'visible', 'important');
                    if (cs.position === 'absolute' || cs.position === 'fixed') { e.style.setProperty('position', 'static', 'important'); }
                    if (cs.transform !== 'none') e.style.setProperty('transform', 'none', 'important'); }
                  const r = box.getBoundingClientRect(); return { pre: Math.round(r0.width) + 'x' + Math.round(r0.height), post: Math.round(r.width) + 'x' + Math.round(r.height), dg };
                }, tg.tag);
                try {
                  await sleep(800);
                  if (!rc.clone || !rc.clone.post || /x0$/.test(rc.clone.post)) throw new Error('clone-0h');
                  const png = await page.locator('#__bmR').screenshot({ timeout: 20000, animations: 'disabled' });
                  rc.shot = { size: png.length, magic: png.subarray(1, 4).toString('latin1') };
                  try { const { width, height } = await page.locator('#__bmR').boundingBox() || {}; rc.shot.px = Math.round(width || 0) + 'x' + Math.round(height || 0); } catch { /* */ }
                } catch (eS2) { rc.shot = { err: safeErr(eS2) }; }
                try { await page.evaluate(() => { const b = document.getElementById('__bmR'); if (b) b.remove(); }); } catch { /* */ }
              }
            } catch (eT) { rc.tpl_err = safeErr(eT); }
            // (V4.874) لو مفيش ملف طلع: نعرف التطبيق بيعمل الإيصال إزاي من كوده نفسه (ملفات JS اللي الصفحة حمّلتها — كود عام مش بيانات): مكتبات + مقتطفات حوالين receipt
            if (!dl && !rc.fs && !(rc.hk && (rc.hk.print || rc.hk.a || (rc.hk.blob || []).length))) {
              try { rc.code = await page.evaluate(async () => {
                const urls = Array.from(new Set(performance.getEntriesByType('resource').map((e) => e.name).filter((u) => /\/bmonlinebusiness\/[^?]*\.js(\?|$)/.test(u) && u.startsWith(location.origin)))).slice(0, 40);
                const libs = {}, snip = []; const L = { jspdf: /jspdf/i, html2canvas: /html2canvas/i, pdfmake: /pdfmake/i, filesaver: /saveAs\(|FileSaver/, fsapi: /showSaveFilePicker/, printjs: /printJS|print-js/i, html2pdf: /html2pdf/i, domtoimage: /dom-to-image|toPng\(/i };
                for (const u of urls) {
                  let t = ''; try { t = await (await fetch(u, { credentials: 'same-origin' })).text(); } catch (e) { continue; }
                  for (const k in L) if (L[k].test(t)) libs[k] = (libs[k] || 0) + 1;
                  const re = /[Rr]eceipt/g; let m, c = 0;
                  while ((m = re.exec(t)) && c < 4 && snip.length < 10) { c++; snip.push(t.slice(Math.max(0, m.index - 90), m.index + 110).replace(/\s+/g, ' ').replace(/\d{4,}/g, ':n')); }
                }
                return { n: urls.length, libs, snip };
              }); } catch (eC) { rc.code = { err: safeErr(eC) }; }
              // (V4.874) نسخة من ملفات كود التطبيق اللي فيها «receipt» أو مكتبة PDF ⇒ artifact (كود عام للتطبيق بس — من غير أي بيانات). إيقاف: BM_RCPT_CODE=0
              if (env.BM_RCPT_CODE === '1' && env.RUNNER_TEMP) {
                try {
                  const files = await page.evaluate(async () => {
                    const urls = Array.from(new Set(performance.getEntriesByType('resource').map((e) => e.name).filter((u) => /\/bmonlinebusiness\/[^?]*\.js(\?|$)/.test(u) && u.startsWith(location.origin)))).slice(0, 60);
                    const out = [];
                    for (const u of urls) { let t = ''; try { t = await (await fetch(u, { credentials: 'same-origin' })).text(); } catch (e) { continue; }
                      if (/[Rr]eceipt|jspdf|html2canvas|pdfmake|FileSaver|saveAs\(|showSaveFilePicker|html2pdf/.test(t)) out.push({ n: u.split('/').pop().split('?')[0], t }); }
                    return out;
                  });
                  const fs = await import('node:fs'), pth = await import('node:path'); const dir = pth.join(env.RUNNER_TEMP, 'bm_code'); fs.mkdirSync(dir, { recursive: true });
                  for (const f of files) if (/^[\w.-]+\.js$/.test(f.n)) fs.writeFileSync(pth.join(dir, f.n), f.t);
                  rc.code_saved = files.length;
                } catch (eS) { rc.code_saved = safeErr(eS); }
              }
            }
            // نافذة الطباعة = «حفظ كـPDF» من المتصفح ⇒ نفس الصفحة بإعدادات الطباعة: نجرّب page.pdf() ونسجّل الحجم بس (الملف ما بيتحفظش)
            if (rc.hk && rc.hk.print > 0) { try { const pdf = await page.pdf({ printBackground: true, preferCSSPageSize: true }); rc.pdf = { size: pdf.length, magic: pdf.subarray(0, 4).toString('latin1') }; } catch (eP) { rc.pdf = { err: safeErr(eP) }; } }
            ctx.off('page', onPop);
            if (pop) { try { rc.popup = String(pop.url()).split(':')[0]; await pop.close(); } catch { /* */ } }
            if (dl) {
              const fn = dl.suggestedFilename() || ''; rc.ext = (fn.match(/\.[A-Za-z0-9]{2,5}$/) || [''])[0].toLowerCase();
              try { const fp = await dl.path(); const fs = await import('node:fs'); const buf = fs.readFileSync(fp); rc.size = buf.length; rc.magic = buf.subarray(0, 4).toString('latin1').replace(/[^\x20-\x7e]/g, '.'); } catch (eF) { rc.ferr = safeErr(eF); }
              try { await dl.delete(); } catch { /* */ }
            } else rc.download = 'none';
            await sleep(1500);
          } else rc.btn = 'none';
        }
      } catch (eR) { rc.err = safeErr(eR); }
      finally { page.off('request', onRq); page.off('response', onRs); }
    }
  } finally {
    if (!timedOut) await sleep(1000);   // آخر رد تحويلات يلحق يتقري
    TXNAV.on = false; curPage = prev; try { if (vp0) await page.setViewportSize(vp0); } catch { /* */ }
    // (V4.871) نرجع للصفحة اللي بدأنا منها عشان الخروج يفضل مضمون
    try { if (!timedOut && back0 && page.url() !== back0) { await page.goto(back0, { waitUntil: 'domcontentloaded', timeout: 20000 }); await sleep(800); } } catch { /* */ }
    R.txnav.ms = Date.now() - t0;
  }
  log('txnav ' + R.txnav.clicks.join(' ') + ' · seen ' + TXNAV.seen.length);
}

// (626) صفوف التحويلات للتخزين في bm_transfers (جدول محمي) — مش للتقرير ولا الـstdout
let TXROWS = [];
const txs = (v, n) => (v == null ? '' : String(v)).trim().slice(0, n || 120);
function mapTx(k, x) {
  return { kind: k, id: txs(x.transferId != null ? x.transferId : x.id, 60), status: txs(x.status, 40), from: txs(x.fromAccount, 40), from_name: txs(x.fromAccountName),
    to: txs(x.toAccount, 60), to_name: txs(x.toAccountName), nick: txs(x.beneficiaryNickName), bank_en: txs(x.bankNameEn), bank_ar: txs(x.bankNameAr),
    acct_type: txs(x.accountType, 40), tr_type: txs(x.transferType, 40), amount: txs(x.amount, 30), cur: txs(x.currency, 5), fees: txs(x.fees, 30), fees_cur: txs(x.feesCurrency, 5),
    fees_us: x.feesPaidByUs === true ? 'true' : x.feesPaidByUs === false ? 'false' : '', date: txs(x.transferDate, 40), user: txs(x.userId, 60),
    appr_n: txs(x.totalApprovals, 4), appr_ok: txs(x.totalApproved, 4) };
}
async function txScan() {
  if (env.BM_TXSCAN === '0' || !CIF || timedOut) return;
  const prev = curPage; curPage = 'txscan'; const t0 = Date.now();
  R.tx = { r: [], hdr: Object.keys(PROTO).filter((k) => k !== 'authorization').sort() };
  const one = async (k, s, ep) => {
    if (timedOut || Date.now() - t0 > 90000) return;
    const row = { k, s };
    try {
      const { st, j } = await apiGet(ep);
      row.code = st; const fa = findArr(j);
      if (fa) { row.n = fa.a.length; row.at = fa.at; row.keys = keysOf(fa.a.find((x) => x && typeof x === 'object') || {}); }
      else row.top = keysOf(j);
      if (j && typeof j === 'object' && !Array.isArray(j)) row.topk = Object.keys(j).slice(0, 15);
      if (fa && fa.a.length) for (const x of fa.a) noteValues(x);
      if (fa && fa.a.length && k !== 'statements' && st === 200 && env.BM_TXSTORE !== '0') for (const x of fa.a) if (x && typeof x === 'object' && TXROWS.length < 3000) TXROWS.push(mapTx(k, x));   // أي قيمة اسم/حساب تتسجّل كسر ⇒ تتشال من التقرير
    } catch (e) { row.err = safeErr(e); }
    R.tx.r.push(row); await sleep(250);
  };
  // (V4.873 · تسريع) «داخل بنك مصر» بالنداء المباشر بيرجع 400 دايماً ⇒ بنجيبه من صفحات البنك (txNav) بس
  for (const [k, base] of TX_EPS) if (k !== 'inside' || env.BM_TXSCAN_IN === '1') for (const s of TX_ST) await one(k, s, base.replace('{cif}', CIF) + s);
  await one('statements', 'list', 'non-financial/statement/' + CIF);
  R.tx.ms = Date.now() - t0; curPage = prev;
  log('txscan ' + R.tx.r.map((x) => x.k[0] + x.s[0] + ':' + (x.code || 'e') + (x.n != null ? '/' + x.n : '')).join(' '));
}

// ===== خروج صريح + تأكيد =====
async function doLogout() {
  if (!ORIGIN) return;
  R.logout.called = true; const t0 = Date.now(); const prev = curPage; curPage = 'logout';
  const hdr = { ...AUTH_HDR, 'Content-Type': 'application/json', Accept: 'application/json' };
  const cands = [ORIGIN + API_PREFIX + L.LOGOUT_PATH, ...['corp-logout', 'logout', 'log-out', 'signout', 'sign-out'].map((x) => ORIGIN + API_PREFIX + '/api/corporate/authentication/' + x), ORIGIN + API_PREFIX + '/api/corporate/logout'];
  R.logout.tried = [];
  for (const u of cands) {
    let st = 0;
    try { if (ctx) { const r = await ctx.request.post(u, { headers: hdr, data: '{}', timeout: 15000, failOnStatusCode: false, maxRedirects: 0 }); st = r.status(); await r.dispose(); } }
    catch (e) { st = 0; R.logout.err = safeErr(e); }
    R.logout.http = st; R.logout.tried.push(L.maskPath(new URL(u).pathname) + ':' + st);
    if (st > 0 && st < 400) { R.logout.path = L.maskPath(new URL(u).pathname); break; }
  }
  // تأكيد: إعادة تحميل ⇒ صفحة دخول أو 401/403 ⇒ الجلسة اترفضت
  if (page && !page.isClosed() && (!timedOut || USER_STOP)) {
    let rej = false; const h = (rs) => { if (sameOrigin(rs.url()) && (rs.status() === 401 || rs.status() === 403)) rej = true; };
    try { page.on('response', h); await page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 }); await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {}); await sleep(1200);
      R.logout.verified = rej || (await isLoginPage()) ? 'yes' : 'unknown'; }
    catch (e) { R.logout.verified = 'unknown'; R.logout.verify_err = safeErr(e); }
    finally { page.off('response', h); }
  } else R.logout.verified = LOGGED_IN ? 'unknown' : 'n/a';
  R.logout.ms = Date.now() - t0; curPage = prev;
  log('logout http=' + (R.logout.http || 0) + ' verified=' + R.logout.verified);
}

// ===== التقرير (من غير قيم) =====
function buildReport() {
  for (const g of GUARD.values()) R.guard[g.kind === 'blocked' ? 'blocked' : 'allowed'].push({ m: g.m, p: g.p, rule: g.rule, n: g.n });
  delete R.login._authBody;
  R.ms = Date.now() - T0;
  const bad = new Set([...SEEN, ...SECRETS]);
  for (const v of Object.values(AUTH_HDR)) { bad.add(v); bad.add(String(v).replace(/^Bearer\s+/i, '')); }
  // حقول ثابتة من السكربت نفسه بترجع بعد الفحص
  const keep = { kind: R.kind, host: R.host, lst: R.login.st, lut: R.login.utype, rst: R.read.st, lo: { ...R.logout } };
  const tmp = { ...R, kind: '', host: '', login: { ...R.login, st: '', utype: '' }, read: { ...R.read, st: '' }, logout: { err: R.logout.err, verify_err: R.logout.verify_err } };
  const { out, n } = L.scrubDeep(tmp, bad);
  out.kind = keep.kind; out.host = keep.host; out.login.st = keep.lst; out.login.utype = keep.lut; out.read.st = keep.rst;
  out.logout = { ...keep.lo, err: out.logout.err, verify_err: out.logout.verify_err };
  out.leak_fixed = n; out.at = new Date(T0).toISOString();
  return out;
}
function summary(st, stop) {
  const lg = R.login.st === 'ok' ? 'دخل ✓' : 'الدخول: ' + (stop || R.login.st);
  const rd = R.read.st === 'ok' ? (R.read.rows || 0) + ' حساب' : 'القراءة: ' + R.read.st;
  const lo = R.logout.verified === 'yes' ? 'خرج ✓' : R.logout.verified === 'no' ? 'الخروج ما اتأكدش ✗' : 'خرج (' + (R.logout.http || 0) + ')';
  return [lg, rd, R.store ? ('تغيّر ' + (R.store.changed || 0)) : '', lo, st !== 'ok' && stop ? 'وقف: ' + stop : ''].filter(Boolean).join(' · ');
}

// ===== (632) الإيصال الرسمي + تفاصيل التحويل — بعد تخزين التحويلات وقبل الخروج. قراءة بس =====
// القاعدة بتقول عايزين إيصال أنهي تحويلات (آخر 5 مكتملين للشركة + أي جديد) ⇒ نفتح صفحة «التحويلات المكتملة» بالتبويب الصح ⇒ ندوس على الصف
// (تطبيق البنك بيجيب التفاصيل بنفسه GET) ⇒ نعرف رقم التحويل من الرد ⇒ لو مطلوب: قالب الإيصال بتاع البنك نفسه (*receipt*) ⇒ PDF (نص حقيقي) ⇒ مخزن bm-rcpt.
// 6 إيصالات بالكتير في المزامنة و120 ثانية — الباقي في اللي بعدها. أي فشل ما يوقّعش المهمة. الإيقاف: BM_RCPT=0 (أو p2 bm_rcpt)
const RCPT_TAB = { 1: 'my-corporate-accounts', 2: 'inside-bm', 3: 'outside-bm', 4: 'swift' };
const DETS = new Map();   // رقم من المسار ⇒ { d: التفاصيل, w: سجل الموافقات }
async function onDetResp(rs) {
  try {
    const u = rs.url(); if (!sameOrigin(u) || rs.request().method() !== 'GET') return;
    const m = new URL(u).pathname.match(/\/transfers\/([A-Za-z0-9_-]{1,60})\/(details|workflow-logs)$/); if (!m || rs.status() !== 200) return;
    let j = null; try { j = await rs.json(); } catch { return; }
    const b = (j && typeof j === 'object' && j.data && typeof j.data === 'object') ? j.data : j;
    noteValues(b);
    const o = DETS.get(m[1]) || { at: Date.now() }; if (m[2] === 'details') o.d = b; else o.w = b; o.at = Date.now(); DETS.set(m[1], o);
  } catch { /* */ }
}
// نسخة مختصرة من الرد (قيم بسيطة بس، عمق 3، 10 عناصر لكل قايمة) ⇒ عشان شاشة التفاصيل تعرض اللي البنك بيعرضه (المنفّذ/المصرّحين) من غير تخمين أسماء الحقول
function compactJ(o, d = 0) {
  if (o == null) return undefined;
  if (typeof o !== 'object') return typeof o === 'string' ? (o.trim() ? o.trim().slice(0, 120) : undefined) : (typeof o === 'number' || typeof o === 'boolean' ? o : undefined);
  if (d > 3) return undefined;
  if (Array.isArray(o)) { const a = o.slice(0, 10).map((x) => compactJ(x, d + 1)).filter((x) => x !== undefined); return a.length ? a : undefined; }
  const r = {}; for (const k of Object.keys(o).slice(0, 40)) { const v = compactJ(o[k], d + 1); if (v !== undefined) r[k] = v; }
  return Object.keys(r).length ? r : undefined;
}
function detPick(d, w) {
  const v = (x, n) => (x == null || typeof x === 'object') ? undefined : (txs(x, n || 160) || undefined);
  const o = d || {};
  const out = { ref: v(o.transactionId, 60), ipn: v(o.ipnNumber, 60), reason: v(o.reason), comments: v(o.comments, 300), by: v(o.createdBy, 80), sub_at: v(o.submissionDate, 40),
    tx_at: v(o.transactionDate, 40), total: v(o.totalAmount, 30), fees: v(o.fees, 30), cur: v(o.currency, 5), ptype: v(o.paymentType, 40), pdet: v(o.paymentDetails, 200),
    bank: v(o.bankCode, 40), acct_name: v(o.accountName), atype: v(o.accountType, 40), status: v(o.status, 40), appr_n: v(o.totalApprovals, 4), appr_ok: v(o.totalApproved, 4) };
  if (w && typeof w === 'object') {
    out.wf = v(w.workflowComment, 300);
    const fa = Array.isArray(w.checkerDtoList) ? { a: w.checkerDtoList } : findArr(w);
    if (fa && fa.a.length) out.appr = fa.a.slice(0, 10).filter((c) => c && typeof c === 'object').map((c) => {
      const r = {}; for (const k of Object.keys(c)) if (/name|user|action|status|date|time|comment|role|level/i.test(k) && Object.keys(r).length < 8) { const x = v(c[k], 120); if (x) r[k] = x; } return r; });
  }
  { const wl = compactJ(w); if (wl && JSON.stringify(wl).length <= 4500) out.wl = wl; }
  { const dx = compactJ(d); if (dx && JSON.stringify(dx).length <= 4500) out.dx = dx; }
  for (const k of Object.keys(out)) if (out[k] === undefined) delete out[k];
  return out;
}
// نسخة من قالب الإيصال الرسمي في إطار ظاهر ⇒ PDF بمقاسه بالظبط (من غير باقي الصفحة)
async function rcptPdf() {
  const info = await page.evaluate(() => {
    const hosts = Array.from(document.querySelectorAll('*')).filter((e) => /receipt/i.test(e.tagName) && (e.textContent || '').trim().length > 50);
    const src = hosts[hosts.length - 1]; if (!src) return null;
    const old = document.getElementById('__bmR'); if (old) old.remove();
    const cs0 = getComputedStyle(src);
    const box = document.createElement('div'); box.id = '__bmR';
    // (632) عرض صريح: الإيصال في صفحة البنك عرضه 595 (A4) — من غيره الإطار كان بياخد عرض صفر (tpl-0x802)
    let w0 = 0; try { const rc0 = src.querySelector('.receipt-container'); if (rc0) w0 = Math.round(rc0.getBoundingClientRect().width || parseFloat(getComputedStyle(rc0).width) || 0); } catch (e) { /* */ }
    if (!(w0 >= 300 && w0 <= 1400)) w0 = 595;
    box.style.cssText = 'position:absolute;left:0;top:0;display:block;width:' + w0 + 'px;background:#fff;z-index:2147483647;direction:' + cs0.direction + ';font-family:' + cs0.fontFamily;
    const cl = src.cloneNode(true); cl.style.cssText = 'display:block;position:static;width:100%';
    box.appendChild(cl); document.body.appendChild(box);
    // الغلاف المخفي بتاع البنك (receipt-container-hidden: ارتفاع صفر + قصّ + iframe الطباعة) ⇒ يتفتح في النسخة بس
    for (const e of [cl, ...cl.querySelectorAll('*')]) if (/receipt-container-hidden/.test(String(e.className || ''))) {
      if (e.tagName === 'IFRAME') e.style.setProperty('display', 'none', 'important');
      else { e.style.setProperty('position', 'static', 'important'); e.style.setProperty('height', 'auto', 'important'); e.style.setProperty('overflow', 'visible', 'important'); e.style.setProperty('max-height', 'none', 'important'); }
    }
    let r = box.getBoundingClientRect(), fix = 0;
    if (r.height < 50) {   // احتياطي: نفك أي ارتفاع صفر/قصّ/إزاحة
      fix = 1;
      for (const e of [cl, ...cl.querySelectorAll('*')]) { const cs = getComputedStyle(e);
        if (e.tagName === 'IFRAME') { e.style.setProperty('display', 'none', 'important'); continue; }
        e.style.setProperty('max-height', 'none', 'important'); e.style.setProperty('overflow', 'visible', 'important');
        if (cs.height === '0px') e.style.setProperty('height', 'auto', 'important');
        if (cs.position === 'absolute' || cs.position === 'fixed') e.style.setProperty('position', 'static', 'important'); }
      r = box.getBoundingClientRect();
    }
    // لو جوه الإيصال عناصر عرضها صفر (معتمدة على عرض أب مخفي) ⇒ نديها عرض الإطار
    if (r.width < 200 || cl.getBoundingClientRect().width < 200) { for (const e of [cl, ...cl.querySelectorAll('div')]) if (e.getBoundingClientRect().width < 1 && (e.textContent || '').trim()) e.style.setProperty('width', '100%', 'important'); r = box.getBoundingClientRect(); fix = fix || 2; }
    return { w: Math.ceil(r.width), h: Math.ceil(r.height), fix, tag: src.tagName.toLowerCase() };
  });
  if (!info || info.w < 200 || info.h < 200) { try { await page.evaluate(() => { const b = document.getElementById('__bmR'); if (b) b.remove(); }); } catch { /* */ } return { err: 'tpl-' + (info ? info.w + 'x' + info.h : 'none') }; }
  // خطوط البنك نفسها (Cairo/Barlow…) لازم تتحمّل قبل الـPDF — وإلا بيطلع بخط بديل
  await page.evaluate(async () => { try { const fams = new Set(); for (const e of document.querySelectorAll('#__bmR, #__bmR *')) { const f = getComputedStyle(e).fontFamily.split(',')[0].replace(/["']/g, '').trim(); if (f) fams.add(f); }
    await Promise.all([...fams].slice(0, 8).flatMap((f) => ['16px', 'bold 16px', '600 16px'].map((w) => document.fonts.load(w + ' "' + f + '"', 'ابج abc 123').catch(() => 0)))); } catch (e) { /* */ } }).catch(() => {});
  await page.evaluate(() => Promise.all([document.fonts ? document.fonts.ready : 0, ...Array.from(document.querySelectorAll('#__bmR img')).map((i) => i.complete ? 0 : new Promise((ok) => { i.onload = i.onerror = ok; setTimeout(ok, 5000); }))])).catch(() => {});
  let buf = null, err = '';
  try {
    await page.evaluate(() => { const s = document.createElement('style'); s.id = '__bmPS';
      s.textContent = 'html,body{height:auto!important;min-height:0!important;max-height:none!important;overflow:visible!important;background:#fff!important;margin:0!important;padding:0!important}body>*:not(#__bmR){display:none!important}#__bmR{position:absolute!important;left:0!important;top:0!important}';
      document.head.appendChild(s); });
    await page.emulateMedia({ media: 'screen' });
    buf = await page.pdf({ width: info.w + 'px', height: (info.h + 2) + 'px', printBackground: true, margin: { top: '0', right: '0', bottom: '0', left: '0' }, pageRanges: '1' });
  } catch (e) { err = 'pdf-' + safeErr(e).slice(0, 60); }
  try { await page.evaluate(() => { for (const id of ['__bmPS', '__bmR']) { const x = document.getElementById(id); if (x) x.remove(); } }); } catch { /* */ }
  if (!buf) return { err: err || 'pdf' };
  if (buf.length > 2000000) return { err: 'big-' + buf.length };
  return { buf, w: info.w, h: info.h, fix: info.fix, tag: info.tag };
}
async function sbUpload(pth, buf) {
  try {
    const r = await fetch(`${SB_URL}/storage/v1/object/bm-rcpt/${pth}`, { method: 'POST', headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, 'Content-Type': 'application/pdf', 'x-upsert': 'true' }, body: buf });
    return r.ok ? '' : 'up-' + r.status;
  } catch (e) { return 'up-' + safeErr(e).slice(0, 40); }
}
async function rcptRun(JOB) {
  if (env.BM_RCPT === '0' || timedOut || !LOGGED_IN || Date.now() - T0 > 8 * 60e3 - 170e3) return;
  const W = await rpc('bm_rcpt_want', { p_job: JOB });
  const rr = R.rcpt = { want: 0, ok: 0, det: 0, err: [], t: 0 };
  if (!W.ok || !W.data || W.data.ok !== true) { rr.skip = String((W.data && (W.data.err || W.data.code)) || W.status).slice(0, 30); return; }
  const want = (W.data.rows || []).filter((x) => x && x.id && x.kind), LID = Number(W.data.login);
  rr.want = want.length; if (!want.length || !(LID >= 0)) return;
  const prev = curPage; curPage = 'rcpt'; const t0 = Date.now();
  const left = new Map(want.map((x) => [String(x.id), x]));
  page.on('response', onDetResp);
  try {
    // تبويبات الصفوف المطلوبة (بين حساباتي ممكن تظهر في «داخل بنك مصر» ⇒ نجرّب التاني كمان)
    const tabs = []; for (const x of want) { const t = +x.tab || 3; if (!tabs.includes(t)) tabs.push(t); if (t === 1 && !tabs.includes(2)) tabs.push(2); if (t === 2 && !tabs.includes(1)) tabs.push(1); }
    for (const tab of tabs) {
      if (!left.size || timedOut || Date.now() - t0 > 120000) break;
      let order = null;   // (632) الصف اللي نصّه فيه رقم التحويل المطلوب (من غير ضغط على صفوف مش مطلوبة) — وإلا أول 10 صفوف بالترتيب
      for (let n = 1, step = 0; step < 12 && left.size && !timedOut && Date.now() - t0 < 120000; step++) {
        if (order) { if (!order.length) break; n = order.shift(); } else if (step >= 10) break; else n = step + 1;
        const url = ORIGIN + '/bmonlinebusiness/transfers/dashboard/transfers-history/' + RCPT_TAB[tab];
        let ge = false; await settleTx(async () => { try { await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 25000 }); } catch { ge = true; } }, 12000);
        if (ge) { rr.err.push('nav' + tab); break; }
        try { await page.locator('[id^="bm-table-row-"]').first().waitFor({ state: 'visible', timeout: 5000 }); } catch { /* */ }
        const at = (() => { try { return new URL(page.url()).pathname; } catch { return ''; } })();
        if (!/\/transfers\/dashboard\/transfers-history\//.test(at) || /new-transfer/i.test(at)) { rr.err.push('page' + tab); if (/login|auth/i.test(at)) { rr.lost = 1; return; } break; }
        if (order === null) {
          try {
            const txt = await page.evaluate(() => Array.from(document.querySelectorAll('[id^="bm-table-row-"]')).map((r) => [r.id.replace('bm-table-row-', ''), (r.innerText || '').replace(/\s+/g, ' ')]));
            const hit = []; for (const [i, t] of txt) for (const k of left.keys()) if (k.length >= 6 && t.includes(k)) { hit.push(+i); break; }
            rr.rows = (rr.rows || 0) + txt.length;
            if (hit.length) { order = hit; rr.tm = (rr.tm || 0) + hit.length; n = order.shift(); } else if (txt.length && txt.some(([, t]) => /\b(IBM|IPN|OWN|ACH)\d{6,}/.test(t))) { order = []; break; }   // الأرقام ظاهرة ومفيش مطلوب هنا ⇒ التبويب اللي بعده
          } catch { /* */ }
        }
        const row = page.locator('#bm-table-row-' + n + ' > div:nth-of-type(2) div.bm-text-xs').first();
        if (!(await row.count().catch(() => 0))) { if (order) continue; break; }   // خلصت صفوف التبويب
        const tc = Date.now();
        try { await row.click({ timeout: 6000 }); } catch { rr.err.push('row' + tab + '.' + n); continue; }
        let hit = null;
        for (let k = 0; k < 32 && !hit; k++) { await sleep(250); for (const [pid, o] of DETS) if (o.at >= tc && o.d) { hit = [pid, o]; break; } }
        if (!hit) { rr.err.push('nodet' + tab + '.' + n); continue; }
        for (let k = 0; k < 12 && !(DETS.get(hit[0]) || {}).w; k++) await sleep(250);   // سجل الموافقات بيوصل بعد التفاصيل
        const [pid, o] = hit, d = o.d || {};
        if (!rr.dk) { rr.dk = keysOf(d).slice(0, 40); const w0 = (DETS.get(pid) || {}).w; rr.wk = w0 ? keysOf(w0).slice(0, 30) : null; const fa0 = w0 ? findArr(w0) : null; rr.wak = fa0 && fa0.a[0] && typeof fa0.a[0] === 'object' ? keysOf(fa0.a[0]).slice(0, 30) : null; }   // أسماء الحقول بس
        const key = [pid, d.id, d.transferId, d.transactionId].map((x) => (x == null ? '' : String(x))).find((x) => x && left.has(x));
        if (!key) continue;   // صف مش مطلوب
        const x = left.get(key); left.delete(key);
        const det = detPick(d, (DETS.get(pid) || {}).w);
        // القالب بيكون موجود مع التفاصيل غالباً؛ لو لأ ⇒ «تحميل الإيصال» (حفظ الملف/الطباعة متلفّفين: مفيش نافذة ولا ملف بيتكتب)
        let has = await page.evaluate(() => Array.from(document.querySelectorAll('*')).some((e) => /receipt/i.test(e.tagName) && (e.textContent || '').trim().length > 50)).catch(() => false);
        if (!has) {
          try { await page.evaluate(() => { window.showSaveFilePicker = async () => ({ kind: 'file', name: '', createWritable: async () => ({ write: async () => {}, close: async () => {}, abort: async () => {} }) }); window.print = () => {}; }); } catch { /* */ }
          try { const b = page.getByRole('button', { name: 'تحميل الإيصال' }).first(); await b.waitFor({ state: 'visible', timeout: 6000 }); await b.click({ timeout: 6000 }); } catch { /* */ }
          for (let k = 0; k < 10 && !has; k++) { await sleep(800); has = await page.evaluate(() => Array.from(document.querySelectorAll('*')).some((e) => /receipt/i.test(e.tagName) && (e.textContent || '').trim().length > 50)).catch(() => false); }
        }
        let pth = null, err = '';
        if (has) {
          const p = await rcptPdf();
          if (p.buf) {
            const safe = String(x.id).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 60);
            pth = 'l' + LID + '/' + x.kind + '/' + safe + '.pdf';
            err = await sbUpload(pth, p.buf); if (err) pth = null;
            if (!err) { rr.ok++; rr.px = rr.px || (p.w + 'x' + p.h + (p.fix ? '*' : '')); rr.kb = rr.kb || Math.round(p.buf.length / 1024); }
          } else err = p.err;
        } else err = 'no-tpl';
        if (Object.keys(det).length) rr.det++;
        if (err) rr.err.push(err.slice(0, 40));
        const pr = await rpc('bm_rcpt_put', { p_job: JOB, p_kind: x.kind, p_id: String(x.id), p_path: pth, p_det: Object.keys(det).length ? det : null, p_err: err || null });
        if (!pr.ok || !pr.data || !pr.data.ok) rr.err.push('put-' + String((pr.data && (pr.data.err || pr.data.code)) || pr.status).slice(0, 20));
      }
    }
    // المطلوب اللي ما ظهرش في أول 10 صفوف ⇒ محاولة +1 (بعد 3 بيتشال من القائمة)
    if (!rr.lost && Date.now() - t0 < 120000) for (const x of left.values()) await rpc('bm_rcpt_put', { p_job: JOB, p_kind: x.kind, p_id: String(x.id), p_path: null, p_det: null, p_err: 'not-in-first-rows' });
    rr.miss = left.size;
  } finally {
    page.off('response', onDetResp); DETS.clear(); rr.t = Math.round((Date.now() - t0) / 1000); rr.err = rr.err.slice(0, 12); curPage = prev;
    log('rcpt want=' + rr.want + ' ok=' + rr.ok + ' det=' + rr.det + ' miss=' + (rr.miss || 0) + ' t=' + rr.t + 's');
  }
}

async function main() {
  if (!SB_URL || !SB_KEY) { log('missing env'); return 2; }
  const start = await rpc('bm_balance_job_start', { p_run: (env.BM_RUN_PREFIX === 'manual:' ? 'manual:' : '') + String(env.GITHUB_RUN_ID || 'local') });
  // (621) كود 10 = مفيش دخول مستحق/مطلوب دلوقتي ⇒ حلقة الـworkflow تقف. أي رد تاني من غير ok (خطأ اتصال) ⇒ 11 (وقف برضه).
  if (!start.ok || !start.data || start.data.ok !== true) { log('skip: ' + String((start.data && (start.data.skip || start.data.err)) || start.status).slice(0, 40)); const sk = start.ok && start.data ? String(start.data.skip || '') : ''; return sk === 'no-cred' ? 1 : sk ? 10 : 11; }   // no-cred: المهمة اتسجلت failed ⇒ اللفة تكمّل للي بعده
  const cfg = start.data, JOB = Number(cfg.id || 0);
  if (!(JOB > 0)) { log('bad job'); return 1; }
  let base = null; try { base = new URL(cfg.base); } catch { /* */ }
  const local = base && DRY && ['127.0.0.1', 'localhost'].includes(base.hostname) && base.protocol === 'http:';
  if (!base || !(base.protocol === 'https:' || local)) { await rpc('bm_job_finish', { p_id: JOB, p_st: 'failed', p_stop: 'bad-base', p_sum: 'رابط صفحة الدخول غير صالح', p_report: null }); return 1; }
  ORIGIN = base.origin; R.host = base.host;
  const user = String(cfg.user || ''), pw = String(cfg.pw || ''); cfg.user = null; cfg.pw = null;
  addSecret(user); addSecret(pw);
  const LIMIT = 8 * 60e3;
  const wd = setTimeout(() => { timedOut = true; log('timeout'); try { page && page.close(); } catch { /* */ } }, LIMIT);
  const hard = setTimeout(() => { log('hard timeout'); process.exit(3); }, LIMIT + 120e3);
  const onSig = () => { timedOut = true; try { page && page.close(); } catch { /* */ } };
  process.on('SIGTERM', onSig); process.on('SIGINT', onSig);
  // (V4.878 · 639) مراقب الإيقاف: كل ~10 ث سؤال رخيص bm_job_alive (مفتاح الخدمة بس) ⇒ stop ⇒ زي الـtimeout (الصفحة بتتقفل والحلقات بتقف)
  //  لكن الخروج من البنك (doLogout) وbm_job_finish بيحصلوا دايماً بعدها. إيقاف المراقب: BM_ALIVE=0 · p2.bm_stop (القاعدة بترجّع stop:false)
  let aliveBusy = false;
  const alive = env.BM_ALIVE === '0' ? null : setInterval(async () => {
    if (aliveBusy || USER_STOP) return; aliveBusy = true;
    try {
      const a = await rpc('bm_job_alive', { p_id: JOB });
      if (a.ok && a.data && a.data.stop === true && !USER_STOP) {
        USER_STOP = true; timedOut = true; log('stop requested by user');
        try { LAST_URL = page && !page.isClosed() ? page.url() : ''; if (page) page.close().catch(() => {}); } catch { /* */ }
      }
    } catch { /* */ } finally { aliveBusy = false; }
  }, Math.max(1000, Number(env.BM_ALIVE_MS) || 10000));
  let st = 'ok', stop = '', rows = null;
  try {
    const { chromium } = require(env.PW_MODULE || 'playwright');
    browser = await chromium.launch({ headless: true });
    ctx = await browser.newContext({ locale: 'ar-EG', viewport: { width: 1366, height: 900 }, serviceWorkers: 'block' });
    ctx.setDefaultTimeout(30000);
    await ctx.route('**/*', guardRoute);
    page = await ctx.newPage();
    page.on('request', onRequest); page.on('response', onResponse);
    await doLogin(base, user, pw, 'inquiry');
    rows = await readBalances();
    try { await txScan(); } catch (eTx) { if (eTx instanceof Stop) throw eTx; R.tx = { err: safeErr(eTx) }; }   // (V4.863) قراءة بس
    // (V4.878 · 639) المزامنة اليدوية من غير شاشات التحويلات (≈75 ث لكل شركة) — القاعدة بترجّع nav:false (p2.bm_fast_manual)؛ المجدولة زي ما هي
    if (cfg.nav !== false) { try { await txNav(); } catch (eNv) { if (eNv instanceof Stop) throw eNv; R.txnav = { err: safeErr(eNv) }; } }   // (V4.867) شاشات التحويلات زي تسجيل المالك — قراءة بس
    else { R.txnav = { skip: 'manual' }; log('txnav skipped (manual)'); }
  } catch (e) {
    if (e instanceof Stop) { st = 'stopped'; stop = e.reason; R.stop = { reason: e.reason, detail: String(e.detail || '').slice(0, 60), page: curPage }; if (R.login.st === 'not-run') R.login.st = e.reason; }
    else { st = 'failed'; stop = timedOut ? 'timeout' : 'error'; R.stop = { reason: stop, detail: safeErr(e), page: curPage }; if (R.login.st === 'not-run') R.login.st = 'error'; }
    log('stop: ' + stop);
  }
  if (USER_STOP) { st = 'stopped'; stop = 'user'; R.stop = { reason: 'user', detail: '', page: curPage }; }
  // تخزين الأرصدة (لو اتقروا) — القيم بتروح للجدول المحمي بس
  if (rows && rows.length) {
    const sres = await rpc('bm_balance_store', { p_job: JOB, p_rows: rows });
    if (sres.ok && sres.data && sres.data.ok) { R.store = { seen: sres.data.seen, changed: sres.data.changed }; log('store seen=' + sres.data.seen + ' changed=' + sres.data.changed); }
    else { R.store = { err: String((sres.data && sres.data.err) || sres.status).slice(0, 30) }; if (st === 'ok') { st = 'failed'; stop = 'store_failed'; } }
  } else if (st === 'ok') { st = 'failed'; stop = 'no-rows'; }
  rows = null;
  // (626) التحويلات ⇒ bm_tx_store (الجديد/المتغيّر بس). فشلها ما يوقّعش المهمة.
  if (TXROWS.length) {
    try {
      const tres = await rpc('bm_tx_store', { p_job: JOB, p_rows: TXROWS });
      if (tres.ok && tres.data && tres.data.ok) { R.txstore = { seen: tres.data.seen, new: tres.data.new, chg: tres.data.chg }; log('txstore seen=' + tres.data.seen + ' new=' + tres.data.new + ' chg=' + tres.data.chg); }
      else R.txstore = { err: String((tres.data && (tres.data.err || tres.data.code)) || tres.status).slice(0, 30) };
    } catch (eTs) { R.txstore = { err: safeErr(eTs) }; }
  }
  TXROWS = null;
  // (632) الإيصالات الرسمية + التفاصيل (بعد التخزين عشان الجديد يدخل في نفس المزامنة) — قبل الخروج
  if (st === 'ok' && !USER_STOP) { try { await rcptRun(JOB); } catch (eRc) { if (eRc instanceof Stop) { R.rcpt = { stop: eRc.reason }; } else R.rcpt = { ...(R.rcpt || {}), fatal: safeErr(eRc) }; } }
  if (alive) clearInterval(alive);
  if (USER_STOP) {
    st = 'stopped'; stop = 'user'; if (!R.stop) R.stop = { reason: 'user', detail: '', page: curPage };
    // الصفحة اتقفلت ⇒ صفحة جديدة على نفس الجلسة عشان الخروج يتأكد (الحارس على الـcontext كله ⇒ قراءة بس)
    if (ctx && LOGGED_IN) { try { page = await ctx.newPage(); if (/^https?:/.test(LAST_URL) && sameOrigin(LAST_URL)) await page.goto(LAST_URL, { waitUntil: 'domcontentloaded', timeout: 20000 }); } catch { /* */ } }
  }
  await doLogout().catch(() => {});   // دايماً — حتى بعد الإيقاف
  try { if (browser) await browser.close(); } catch { /* */ }
  clearTimeout(wd);
  if (st === 'ok' && R.logout.verified === 'no') { st = 'failed'; stop = 'logout_unverified'; }
  const rep = buildReport();
  const f = await rpc('bm_job_finish', { p_id: JOB, p_st: st, p_stop: stop, p_sum: (USER_STOP ? 'أوقفها المستخدم · ' : '') + summary(st, stop), p_report: rep });
  clearTimeout(hard);
  log('finish ' + st + (stop ? ' (' + stop + ')' : '') + ' saved=' + !!(f.data && f.data.ok) + ' leak_fixed=' + rep.leak_fixed);
  if (USER_STOP) return 10;   // الإيقاف ⇒ حلقة الـworkflow تقف (والمطالبة الجاية بنفس التشغيلة بترجع stopped ⇒ 10 برضه)
  return st === 'ok' ? 0 : 1;
}

main().then((c) => process.exit(c), (e) => { log('fatal ' + safeErr(e)); process.exit(1); });
