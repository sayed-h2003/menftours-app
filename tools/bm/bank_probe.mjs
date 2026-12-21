#!/usr/bin/env node
// بنك مصر — المرحلة 1 (611): استكشاف «قراءة فقط» لحساب الشركة على BM Online Business. بيشتغل من workflow «bank-probe.yml» بس.
//  المدخلات (env): SB_URL + SB_KEY (مفتاح الخدمة — من أسرار المشروع، masked) · JOB_ID (رقم المهمة من bm_jobs) · PW_MODULE (مسار playwright).
//  الخطوات: bm_job_claim ⇒ bm_cred (مرة واحدة؛ القيم بتتعمل ::add-mask:: وبتتشال من أي مخرجات) ⇒ Chromium headless عادي (من غير stealth)
//   ⇒ الدخول من صفحة البنك نفسها (ملء النموذج + Enter) ⇒ [استكشاف: فتح الصفحات بالرابط بس + كشف Excel قصير 7 أيام] ⇒ الخروج دايماً (finally)
//   ⇒ التأكد إن الجلسة اترفضت ⇒ bm_job_finish (التقرير من غير قيم).
//  reCAPTCHA / OTP / صفحة مش متوقعة ⇒ وقوف فوري (من غير إعادة محاولة) + الحالة «stopped» ⇒ القاعدة بتبعت تنبيه تليجرام واحد.
//  الحارس: أي طلب غير GET بيتمنع إلا القائمة المسموحة (lib.mjs ALLOW)، وكل طلب اتمنع بيتسجل بالطريقة + المسار المخفي بس.
//  اختبار محلي: tools/bm/dryrun_test.mjs (بنك وهمي + قاعدة وهمية) — BM_DRY=1 بيسمح بـ http://127.0.0.1 بس.
//  (V4.921) وضع النماذج (اختياري: cfg.forms === true أو BM_FORMS=1 مع explore): بيقرا نماذج التحويل/المستفيدين/قوايم الاعتماد بس (DOM)،
//   من غير ضغط إرسال/التالي/حفظ/OTP ولا كتابة ولا اختيار — تفاصيل عند formsPass. الحارس زي ما هو.
import { createRequire } from 'node:module';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import * as L from './lib.mjs';

const env = process.env;
const require = createRequire(import.meta.url);
const SB_URL = (env.SB_URL || '').replace(/\/+$/, ''), SB_KEY = env.SB_KEY || '', JOB_ID = Number(env.JOB_ID || 0);
const DRY = env.BM_DRY === '1', GHA = env.GITHUB_ACTIONS === 'true';
const T0 = Date.now();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const calm = (a = 1800, b = 1200) => sleep(a + Math.floor(Math.random() * b));

// ── أي مخرجات بتعدي على فلتر الأسرار (احتياط فوق ::add-mask::) ──
const SECRETS = new Set();
const rawOut = process.stdout.write.bind(process.stdout), rawErr = process.stderr.write.bind(process.stderr);
const scrubOut = (s) => { let o = String(s); for (const x of SECRETS) if (x && o.includes(x)) o = o.split(x).join('***'); return o; };
process.stdout.write = (c, ...a) => rawOut(scrubOut(c), ...a);
process.stderr.write = (c, ...a) => rawErr(scrubOut(c), ...a);
function addSecret(v) {
  if (!v || String(v).length < 3) return;
  const s = String(v);
  for (const x of new Set([s, encodeURIComponent(s), JSON.stringify(s).slice(1, -1)])) {
    if (SECRETS.has(x)) continue;
    SECRETS.add(x);
    if (GHA) rawOut('::add-mask::' + x + '\n');   // السطر ده نفسه GitHub بيخفيه من السجل
  }
}
const log = (s) => console.log('[bm] ' + s);
const safeErr = (e) => scrubOut(String((e && (e.name + ': ' + e.message)) || e)).split('\n')[0].replace(/https?:\/\/\S+/g, '<url>').replace(/\d{4,}/g, '#').slice(0, 120);

async function rpc(fn, body) {
  const r = await fetch(`${SB_URL}/rest/v1/rpc/${fn}`, { method: 'POST', headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const t = await r.text(); let d = null; try { d = JSON.parse(t); } catch { /* */ }
  return { ok: r.ok, status: r.status, data: d };
}

// ── الصفحات (مفتاح · اسم · كلمات البحث في روابط الصفحة الرئيسية لو المسار مش متسجل في الإعدادات) ──
const PAGE_DEFS = [
  ['acct_details', 'تفاصيل الحساب', /account[s]?[-_/]?(details?|summary|overview|list)|\/accounts?\/?$/i],
  ['cards', 'البطاقات', /\/cards?(\/list)?\/?$|card[-_]?list/i],
  ['card_tx', 'حركات البطاقات', /cards?.*(transactions?|history)/i],
  ['tr_internal', 'تحويلات داخلية — المنفذة', /internal.*(history|executed|list)/i],
  ['tr_internal_pend', 'تحويلات داخلية — بانتظار الاعتماد', /internal.*(pending|approval|authori)/i],
  ['tr_external', 'تحويلات خارجية — المنفذة', /(external|other[-_]?bank|local[-_]?bank).*(history|executed|list)/i],
  ['tr_external_pend', 'تحويلات خارجية — بانتظار الاعتماد', /(external|other[-_]?bank|local[-_]?bank).*(pending|approval|authori)/i],
  ['tr_swift', 'تحويلات سويفت — المنفذة', /swift.*(history|executed|list)/i],
  ['tr_swift_pend', 'تحويلات سويفت — بانتظار الاعتماد', /swift.*(pending|approval|authori)/i],
  ['tr_instapay', 'إنستاباي — المنفذة', /insta[-_]?pay.*(history|executed|list)/i],
  ['tr_instapay_pend', 'إنستاباي — بانتظار الاعتماد', /insta[-_]?pay.*(pending|approval|authori)/i],
  ['gov_pay', 'المدفوعات الحكومية', /(gov|government|e[-_]?finance|tax|customs).*(pay|history|list)/i],
  ['bulk_pay', 'المدفوعات المجمعة', /(bulk|payroll|mass).*(pay|upload|history|list)?/i],
  ['stmt_history', 'سجل كشوف الحساب', /statements?.*(history|list|requests)/i],
  ['statement', 'طلب كشف حساب', /statements?\/?$|account[-_]?statement\/?$/i],
];
const PAGE_LABELS = new Set(PAGE_DEFS.map((d) => d[1]));
// نفس الصفحات بس بنص عنصر القايمة (لما الموقع SPA من غير روابط): [مفتاح, regex على النص]
const MENU_DEFS = [
  ['acct_details', /^(my )?accounts?( (summary|overview|details?|list))?$|^(الحسابات|حساباتي|تفاصيل الحساب|ملخص الحسابا?ت?)$/i],
  ['cards', /^(my )?cards?( list)?$|^(البطاقات|بطاقاتي)$/i],
  ['card_tx', /cards?.*(transactions?|history)|حركات البطاق/i],
  ['tr_internal', /^(internal|own( account)?|within( bank)?).*(history|transfers?)$|تحويلات? داخلي/i],
  ['tr_internal_pend', /internal.*(pending|approval)|داخلي.*(معلق|انتظار|اعتماد)/i],
  ['tr_external', /(external|other banks?|local banks?|domestic|ach).*(history|transfers?)|تحويلات? (خارجي|لبنوك|محلي)/i],
  ['tr_swift', /swift|سويفت|دولي/i],
  ['tr_instapay', /insta ?pay|إنستاباي|انستاباي/i],
  ['gov_pay', /^(gov(ernment)?( payments?)?|payments?|e-?finance|taxes?)$|^(المدفوعات( الحكومية)?|الضرائب)$/i],
  ['bulk_pay', /bulk|payroll|salar|مجمع|رواتب|مرتبات/i],
  ['stmt_history', /statements?.*(history|requests?|list)|سجل (كشوف|الكشوف)|طلبات كشف/i],
  ['statement', /^(account )?statements?( request)?$|^(كشف حساب|كشوف الحساب|طلب كشف)$/i],
  ['transactions', /^(transactions?|transaction history|activity)$|^(الحركات|المعاملات|سجل المعاملات)$/i],
  ['dashboard', /^(dashboard|home)$|^(الرئيسية|لوحة التحكم)$/i],
];
// نص عنصر قايمة عمره ما يتداس عليه (إنشاء/تنفيذ/اعتماد/خروج)
const MENU_TXT_DENY = /\b(new|create|add|initiate|make|execute|submit|approve|authori[sz]e|confirm|reject|cancel|delete|remove|edit|upload|request to pay|log ?out|sign ?out|change password|register)\b|جديد|إنشاء|انشاء|إضافة|اضافة|تنفيذ|اعتماد|رفض|إلغاء|الغاء|حذف|تعديل|رفع|تسجيل الخروج|خروج|تغيير كلمة|طلب جديد/i;
// روابط عمرها ما تتفتح (إنشاء/تنفيذ عمليات)
const NAV_DENY = /(new|create|add|initiate|make|execute|submit|approve|authori[sz]e|confirm|transfer\/?$|pay\/?$|edit|delete|remove|logout|sign[-_]?out)(\b|[-_/?#]|$)/i;

// ── الحالة ──
const R = { v: 1, kind: '', host: '', login: { st: 'not-run' }, logout: { called: false }, guard: { blocked: [], allowed: [] }, pages: [], apis: [], source: null, router: null, statement: null, stop: null };
let ORIGIN = '', curPage = 'start', ctx = null, page = null, browser = null, timedOut = false, LOGGED_IN = false, AUTH_SENT = false;
const AUTH_HDR = {};                    // هيدرات الجلسة (ذاكرة بس) علشان الخروج والتأكد منه
let API_PREFIX = '';                   // بادئة الـ API اللي الدخول اتبعت عليها فعلاً (لو فيه)
let VERIFY = null;                      // آخر GET ناجح ببيانات (ذاكرة بس) ⇒ نتأكد بيه إن الجلسة اترفضت بعد الخروج
const API = new Map(), LEAVES = [], SEEN = new Set(), KEYS = new Set(), PENDING = new Set(), GUARD = new Map();
const apiCalls = () => [...API.values()].reduce((s, a) => s + a.calls, 0);
// أسماء مسارات من التطبيق نفسه (مفاتيح قوائم i18n) — نستعملها كأهداف تنقّل للراوتر بدل التخمين
const NAV_HINTS = new Set();
const NAV_HINT_DENY = /^(ar|en|menu|apply|arabic|english|logout|signout|search|close|cancel|next|okay|ok|back|continue|loginhere|loginagain|today|yesterday|year|range|reset|clear|view|select|sortby|filterby|of|to|and|max|min|from|active|error|gotit|quarters|welcomebanner)$/i;
function addNavHints(body) {
  const grab = (o) => { if (o && typeof o === 'object' && !Array.isArray(o)) for (const k of Object.keys(o).slice(0, 80)) { const s = String(k); if (/^[A-Za-z][A-Za-z0-9-]{2,29}$/.test(s) && !NAV_HINT_DENY.test(s) && !MENU_TXT_DENY.test(s)) NAV_HINTS.add(s.toLowerCase()); } };
  try { const c = body && body.common; if (c) { grab(c.navmenu); grab(c.leftNav); } grab(body && body.requestTypes); grab(body && body.dashboardLanding); } catch { /* */ }
}
class Stop extends Error { constructor(reason, detail = '') { super(reason); this.reason = reason; this.detail = detail; } }
const sameOrigin = (u) => { try { return new URL(u).origin === ORIGIN; } catch { return false; } };

function guardBump(kind, method, url, rule) {
  const k = kind + ' ' + method + ' ' + L.maskUrlForLog(url) + ' ' + rule + ' ' + curPage;
  const g = GUARD.get(k) || { kind, m: method, p: L.maskUrlForLog(url), rule, page: curPage, n: 0 };
  g.n++; GUARD.set(k, g);
  return g.n === 1;
}
async function guardRoute(route) {
  const rq = route.request(), m = rq.method(), u = rq.url();
  const g = L.guard(m, u, ORIGIN);
  if (g.ok) {
    if (g.rule !== 'read') guardBump('allowed', m, u, g.rule);
    return route.continue();
  }
  if (guardBump('blocked', m, u, g.rule)) log('BLOCK ' + m + ' ' + L.maskUrlForLog(u) + ' (' + g.rule + ')');
  return route.abort('blockedbyclient');
}

// شكل طلب الدخول للدراسة (علشان الدخول المباشر من غير متصفح): أسماء الهيدرات والحقول + نوع كل قيمة وطولها — من غير أي قيمة
function authReqShape(rq) {
  const h = rq.headers(), ct = String(h['content-type'] || '').split(';')[0].slice(0, 60), raw = rq.postData() || '';
  const kind = (v) => v === null ? 'null' : Array.isArray(v) ? 'arr' : typeof v === 'string' ? (/^[A-Za-z0-9+/=]{40,}$/.test(v) ? 'b64:' + v.length : 'str:' + v.length) : typeof v;
  let fields = {};
  try { const j = JSON.parse(raw); if (j && typeof j === 'object') for (const k of Object.keys(j).slice(0, 30)) fields[k.slice(0, 40)] = kind(j[k]); else fields = { _: kind(j) }; }
  catch { if (/x-www-form-urlencoded/i.test(ct)) { for (const [k, v] of new URLSearchParams(raw)) fields[k.slice(0, 40)] = kind(v); } else fields = { _raw: 'len:' + raw.length }; }
  return { ct, hdrs: Object.keys(h).filter((k) => !/^(sec-|accept-language|user-agent|cookie$)/i.test(k)).slice(0, 25), cookie: !!h.cookie, fields };
}
function onRequest(rq) {
  const u = rq.url(); if (!sameOrigin(u)) return;
  let p = ''; try { p = new URL(u).pathname; } catch { /* */ }
  if (L.isLoginPath(p) && rq.method() === 'POST') { AUTH_SENT = true; API_PREFIX = L.loginPrefix(p); R.login.req = authReqShape(rq); }
  const h = rq.headers();
  for (const k of Object.keys(h)) if (/^(authorization|x-[\w-]*(auth|token|session|csrf|xsrf)[\w-]*)$/i.test(k) && h[k]) { AUTH_HDR[k] = h[k]; addSecret(h[k].replace(/^Bearer\s+/i, '')); }
}
function onResponse(resp) {
  const job = (async () => {
    const rq = resp.request(), u = rq.url(); if (!sameOrigin(u)) return;
    const ct = (resp.headers()['content-type'] || '').toLowerCase(); if (!ct.includes('json')) return;
    let body; try { body = await resp.json(); } catch { return; }
    const U = new URL(u), m = rq.method(), p = L.maskPath(U.pathname), ep = m + ' ' + p;
    // (V4.921) وضع النماذج: نصوص قواميس الواجهة (i18n) مش بيانات ⇒ بتتحفظ لوحدها علشان عناوين الخانات ما تتمسحش من التقرير
    L.collectValues(body, FORMS.on && /\/i18n\//.test(U.pathname) && m === 'GET' ? I18N_VALS : SEEN);
    if (/\/i18n\//.test(U.pathname)) addNavHints(body);
    let a = API.get(ep);
    if (!a) { a = { ep, m, path: p, pages: new Set(), calls: 0, http: new Set(), params: new Set(), body: new Set(), sigs: new Map(), tree: L.newNode() }; API.set(ep, a); }
    a.calls++; a.http.add(resp.status()); a.pages.add(curPage);
    for (const n of L.paramNames(u)) a.params.add(n);
    let pd = null; if (m !== 'GET') { try { pd = rq.postDataJSON(); } catch { pd = null; } }
    if (pd && typeof pd === 'object' && !Array.isArray(pd)) { for (const k of Object.keys(pd)) if (L.safeKey(k)) a.body.add(k); L.collectValues(pd, SEEN); }
    a.sigs.set(L.hashStr(U.search + '|' + (m === 'GET' ? '' : rq.postData() || '')), L.respSig(body));
    const before = LEAVES.length;
    L.mergeShape(a.tree, body, L.isLoginPath(U.pathname) ? null : LEAVES);   // رد الدخول: الشكل بس، من غير مقارنة بالصفحة
    collectKeys(body);
    if (L.isLoginPath(U.pathname)) { R.login._authBody = otpFlag(body) ? 'otp' : 'plain';
      // رد الدخول الفاشل: كود الخطأ ورسالته بس (نص عام من البنك — حارس التسريب في القاعدة بيفحصه برضه)
      if (resp.status() >= 400 && body && typeof body === 'object') R.login.err = { code: String(body.errorCode || body.code || '').replace(/[^\w.:-]/g, '').slice(0, 40), msg: String(body.message || body.error_description || '').replace(/\s+/g, ' ').slice(0, 100) }; for (const t of findTokens(body)) addSecret(t); }
    else if (LOGGED_IN && m === 'GET' && resp.status() === 200 && /\/api\//.test(U.pathname) && !/\/i18n\//.test(U.pathname) && LEAVES.length > before) VERIFY = { url: u, sig: L.respSig(body) };   // مرجع التأكيد لازم يكون GET محمي (مش ملف أصول/i18n بيرجع 200 دايماً)
  })().catch(() => {});
  PENDING.add(job); job.finally(() => PENDING.delete(job));
}
function collectKeys(v, d = 0) { if (d > 8 || !v || typeof v !== 'object') return; if (Array.isArray(v)) { for (const x of v.slice(0, 5)) collectKeys(x, d + 1); return; } for (const k of Object.keys(v).slice(0, 200)) { KEYS.add(k); collectKeys(v[k], d + 1); } }
function findTokens(v, d = 0) { const o = []; if (!v || typeof v !== 'object' || d > 4) return o; for (const k of Object.keys(v)) { const x = v[k]; if (typeof x === 'string' && x.length >= 16 && /token|jwt|session|access|refresh|bearer/i.test(k)) o.push(x); else if (x && typeof x === 'object') o.push(...findTokens(x, d + 1)); } return o; }
// OTP للدخول = علامة «مطلوب» صريحة بقيمة نعم (otpEnabled:"DISABLED" إعداد مش طلب رمز — ده اللي وقّف #19 غلط)
const YES = (x) => x === true || /^(true|y|yes|1|required)$/i.test(String(x));
function otpFlag(v, d = 0) { if (!v || typeof v !== 'object' || d > 4) return false; for (const k of Object.keys(v)) { const x = v[k]; if (/^(otp|mfa|2fa|two[-_]?factor|sms)[-_]?(is)?[-_]?(required|needed|pending)$|^(is|requires?)[-_]?(otp|mfa|2fa|two[-_]?factor)([-_]?required)?$|challenge[-_]?(required|type|id|name)?$/i.test(k) && (YES(x) || (/challenge/i.test(k) && typeof x === 'string' && x.length > 0 && !/^(none|false|n|no)$/i.test(x)))) return true; if (x && typeof x === 'object' && otpFlag(x, d + 1)) return true; } return false; }
async function settle() { for (let i = 0; i < 5 && PENDING.size; i++) await Promise.allSettled([...PENDING]); }

// ── بوابات الوقوف: reCAPTCHA / OTP / صفحة مش متوقعة ──
async function vis(sel) { try { const l = page.locator(sel); const n = Math.min(await l.count(), 5); for (let i = 0; i < n; i++) if (await l.nth(i).isVisible()) return l.nth(i); } catch { /* */ } return null; }
async function firstVisible(sels) { for (const s of sels) { const e = await vis(s); if (e) return e; } return null; }
async function checkGate(where) {
  if (await vis('iframe[src*="recaptcha/api2/bframe"], iframe[src*="recaptcha/enterprise/bframe"], iframe[src*="hcaptcha"], iframe[src*="challenges.cloudflare"]')) throw new Stop('captcha', where);
  const anchor = await vis('iframe[src*="recaptcha/api2/anchor"], iframe[src*="recaptcha/enterprise/anchor"]');
  if (anchor) { const src = (await anchor.getAttribute('src')) || ''; if (!/size=invisible/.test(src)) throw new Stop('captcha', where); }
  if (await vis('input[autocomplete="one-time-code"], input[name*="otp" i], input[id*="otp" i], input[formcontrolname*="otp" i]')) throw new Stop('otp', where);
  if (where !== 'login-page') {
    const txt = L.normText(await page.evaluate(() => (document.body ? document.body.innerText : '')).catch(() => ''));
    if (/\bOTP\b|one[- ]time (password|code)|verification code|رمز التحقق|كود التحقق|رمز التفعيل|كلمة المرور لمرة واحدة/i.test(txt)) throw new Stop('otp', where);
    if (/change (your )?password|password (has )?expired|تغيير كلمة (السر|المرور)|انتهت صلاحية كلمة/i.test(txt)) throw new Stop('unexpected', where + ':password-change');
  }
}
const USER_SELS = ['input[autocomplete="username"]', 'input[formcontrolname*="user" i]', 'input[name*="user" i]', 'input[id*="user" i]', 'input[type="email"]', 'input[name*="login" i]', 'input[type="text"]'];
const PW_SEL = 'input[type="password"], input#password, input[id*="passw" i], input[name*="passw" i], input[formcontrolname*="passw" i], input[autocomplete="current-password"]';
async function waitPw(ms) { await page.waitForSelector(PW_SEL, { state: 'visible', timeout: ms }).catch(() => {}); return vis(PW_SEL); }
async function nextBtn() {
  const b = page.locator('button, input[type="submit"], a[role="button"]').filter({ hasText: /^\s*(next|continue|proceed|التالي|متابعة|استمرار)\s*$/i });
  if (await b.count().catch(() => 0)) { const e = b.first(); if (await e.isVisible().catch(() => false)) return e; }
  return null;
}
// شكل نموذج الدخول للتشخيص: أنواع وأسماء الحقول ونصوص الأزرار والعناوين بس — من غير أي قيمة
async function formShape() {
  const f = await page.evaluate(() => {
    const cut = (x) => String(x || '').replace(/\s+/g, ' ').trim().slice(0, 40), seen = (e) => !!(e.offsetWidth || e.offsetHeight || e.getClientRects().length);
    const inp = [...document.querySelectorAll('input, select, textarea')].slice(0, 25).map((e) => ({ t: e.tagName.toLowerCase() + (e.type ? ':' + e.type : ''), n: cut(e.name), id: cut(e.id), fc: cut(e.getAttribute('formcontrolname')), ph: cut(e.getAttribute('placeholder')), al: cut(e.getAttribute('aria-label')), v: seen(e) }));
    const btn = [...document.querySelectorAll('button, a[role="button"], input[type="submit"]')].filter(seen).slice(0, 15).map((e) => cut(e.tagName === 'INPUT' ? e.getAttribute('value') : e.innerText || e.getAttribute('aria-label')));
    let sh = 0; for (const e of document.querySelectorAll('*')) if (e.shadowRoot) sh++;
    return { inp, btn, sh, path: location.pathname.slice(0, 80), title: cut(document.title), txt: document.body ? document.body.innerText.length : 0, h: [...document.querySelectorAll('h1, h2, h3, label')].filter(seen).slice(0, 12).map((e) => cut(e.innerText)) };
  }).catch(() => null);
  if (!f) return null;
  const fr = page.frames().filter((x) => x !== page.mainFrame());
  f.frames = fr.slice(0, 6).map((x) => { try { return new URL(x.url()).host.slice(0, 60); } catch { return ''; } });
  for (const x of fr) if (await x.locator(PW_SEL).count().catch(() => 0)) { f.pw_frame = true; break; }
  return f;
}
// كتابة حرف حرف (زي المستخدم) — بعض صفحات البنوك بتخفي كلمة المرور بأحداث الكيبورد فـ fill ما بيوصلش القيمة صح
async function typeIn(el, v) { await el.click({ timeout: 5000 }).catch(() => {}); await el.fill(''); await el.pressSequentially(String(v), { delay: 70 }); }
// رسالة الخطأ الظاهرة في صفحة الدخول (نص عام)
async function pageMsg() { return page.evaluate(() => { const e = [...document.querySelectorAll('[role="alert"], .alert, .error, .invalid-feedback, mat-error, .toast-message, .text-danger')].find((x) => x.offsetWidth || x.offsetHeight); return e ? e.innerText.replace(/\s+/g, ' ').trim().slice(0, 100) : ''; }).catch(() => ''); }
const isLoginPage = async () => !!(await vis(PW_SEL));

async function pickUserType(ut) {
  for (const s of await page.locator('select').all()) {
    if (!(await s.isVisible().catch(() => false))) continue;
    const opts = await s.locator('option').evaluateAll((os) => os.map((o) => ({ v: o.value, t: o.textContent || '' })));
    const i = opts.findIndex((o) => /inquir|enquir|استعلام/i.test(o.t + ' ' + o.v));
    if (i >= 0) { if (ut !== 'inquiry') throw new Stop('unexpected', 'user-type'); await s.selectOption(opts[i].v); return 'inquiry'; }
    if (opts.some((o) => /maker|checker|authori[sz]er|user ?type|نوع المستخدم|منشئ|معتمد/i.test(o.t + ' ' + o.v))) throw new Stop('unexpected', 'no-inquiry-option');
  }
  const r = page.getByLabel(/inquir|enquir|استعلام/i);
  if (await r.count().catch(() => 0)) { await r.first().check({ timeout: 3000 }).catch(() => {}); return 'inquiry'; }
  return 'none';
}

async function doLogin(base, user, pw, utype) {
  curPage = 'login'; const t0 = Date.now();
  const r = await page.goto(base.href, { waitUntil: 'domcontentloaded', timeout: 45000 });
  R.login.http = r ? r.status() : 0;
  await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
  await calm(1200, 800);
  await checkGate('login-page');
  let pwEl = await waitPw(25000);
  if (!pwEl) {
    // خطوتين؟ اسم المستخدم الأول ثم «التالي» ثم كلمة المرور (مرة واحدة)
    const u1 = await firstVisible(USER_SELS.map((x) => x + ':not(#password):not([id*="passw" i]):not([name*="passw" i])')), nx = u1 && await nextBtn();
    if (u1 && nx) {
      R.login.two_step = true; R.login.utype = await pickUserType(utype);
      await typeIn(u1, user); await sleep(600); await nx.click({ timeout: 5000 }).catch(() => {});
      await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
      await checkGate('after-user');
      pwEl = await waitPw(20000);
      if (pwEl && R.login.utype !== 'inquiry') R.login.utype = await pickUserType(utype);   // الاختيار ممكن يظهر في الخطوة التانية
    }
  }
  if (!pwEl) {
    R.login.form = await formShape();
    if (R.login.form && R.login.form.pw_frame) throw new Stop('unexpected', 'password-in-frame');
    throw new Stop('unexpected', R.login.two_step ? 'no-password-after-next' : 'no-password-field');
  }
  if (!R.login.two_step) {
    const uEl = await firstVisible(USER_SELS.map((x) => x + ':not(#password):not([id*="passw" i]):not([name*="passw" i])'));
    if (!uEl) { R.login.form = await formShape(); throw new Stop('unexpected', 'no-username-field'); }
    R.login.utype = await pickUserType(utype);
    await typeIn(uEl, user); await sleep(500);
  }
  await typeIn(pwEl, pw); await sleep(500);
  const authWait = page.waitForResponse((rs) => { try { return L.isLoginPath(new URL(rs.url()).pathname) && rs.request().method() === 'POST'; } catch { return false; } }, { timeout: 35000 }).catch(() => null);
  await pwEl.press('Enter');
  await sleep(4000);
  if (!AUTH_SENT) {   // Enter ما بعتش ⇒ زرار الدخول بتاع النموذج نفسه (مرة واحدة)
    const btn = await firstVisible(['form button[type="submit"]', 'button[type="submit"]', 'input[type="submit"]']);
    if (btn) await btn.click({ timeout: 5000 }).catch(() => {});
  }
  const ar = await authWait;
  await settle();
  if (!ar) { await checkGate('after-submit'); throw new Stop('unexpected', 'no-auth-response'); }
  R.login.auth_http = ar.status();
  if (ar.status() >= 400) { await checkGate('after-submit'); R.login.page_msg = await pageMsg(); throw new Stop('login_failed', 'http-' + ar.status()); }
  if (R.login._authBody === 'otp') throw new Stop('otp', 'auth-response');
  LOGGED_IN = true; curPage = 'home';   // من هنا الجلسة ممكن تكون اتفتحت ⇒ الخروج إلزامي
  await page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {});
  await calm(2000, 1000);
  await checkGate('after-login');
  if (await isLoginPage()) throw new Stop('login_failed', 'still-on-login');
  R.login.st = 'ok'; R.login.ms = Date.now() - t0;
  log('login ok');
}

async function collectLinks() {
  const hrefs = await page.evaluate(() => {
    const out = new Set();
    for (const e of document.querySelectorAll('a[href], [routerlink], [ng-reflect-router-link], [data-href]')) {
      const h = e.getAttribute('href') || e.getAttribute('routerlink') || e.getAttribute('ng-reflect-router-link') || e.getAttribute('data-href') || '';
      if (h && !/^(javascript:|mailto:|tel:)/i.test(h)) out.add(h);
      if (out.size > 400) break;
    }
    return [...out];
  }).catch(() => []);
  const res = [];
  for (const h of hrefs) {
    let rel;
    if (h.startsWith('#')) rel = h;
    else { try { const u = new URL(h, page.url()); if (u.origin !== ORIGIN) continue; rel = u.pathname + u.search + u.hash; } catch { continue; } }
    if (NAV_DENY.test(rel.replace(/(history|pending|list)/gi, ''))) continue;
    if (!res.includes(rel)) res.push(rel);
  }
  return res;
}
// فتح صفحة بالرابط بس (من غير ضغط): نفس التطبيق (history/hash) ولو ما اتحملش حاجة ⇒ page.goto
async function navigate(rel, spaOnly) {
  const n0 = apiCalls();
  if (rel.startsWith('#')) await page.evaluate((h) => { location.hash = h; }, rel.slice(1));
  else await page.evaluate((p) => { history.pushState({}, '', p); window.dispatchEvent(new PopStateEvent('popstate', { state: {} })); }, rel);
  await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
  await sleep(2500); await settle();
  const n1 = apiCalls();
  if (n1 > n0 || rel.startsWith('#')) return 'app';
  if (spaOnly) return 'app-nomove';   // تنقّل جوه الـSPA بس — من غير goto علشان ما نضيّعش التطبيق لو المسار مش مظبوط
  await page.goto(new URL(rel, ORIGIN).href, { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
  await sleep(2000); await settle();
  return 'url';
}
async function visit(pg) {
  if (timedOut) throw new Error('timeout');
  curPage = pg.key; const t0 = Date.now();
  const nav = await navigate(pg.path);
  await checkGate('page:' + pg.key);
  if (await isLoginPage()) throw new Stop('unexpected', 'session-lost:' + pg.key);
  const text = await page.evaluate(() => (document.body ? document.body.innerText : '')).catch(() => '');
  L.markVisibility(LEAVES, text);
  const apis = [...API.values()].filter((a) => a.pages.has(pg.key)).map((a) => a.ep);
  R.pages.push({ key: pg.key, label: pg.label, src: pg.src, path: L.maskUrlForLog(new URL(pg.path, ORIGIN).href), nav, st: 'ok', ms: Date.now() - t0, final: L.maskUrlForLog(page.url()), apis });
  log('page ' + pg.key + ' ok (' + apis.length + ' api)');
}

// ── كشف Excel قصير (آخر 7 أيام): طلب ⇒ انتظار الملف ⇒ صف العناوين بس ⇒ مسح الملف ──
const BTN_OK = /excel|xlsx?|request|generate|طلب|إصدار|اصدار|تحميل|download|export|تصدير/i;
const BTN_BAD = /transfer|pay|approv|تحويل|دفع|سداد|اعتماد|حذف|delete|cancel|إلغاء|الغاء|submit order/i;
async function statementTest(pg, tmp) {
  const res = { st: '', ms: 0 }; const t0 = Date.now();
  curPage = 'statement';
  await navigate(pg.path);
  await checkGate('statement');
  if (await isLoginPage()) throw new Stop('unexpected', 'session-lost:statement');
  const blocked0 = [...GUARD.values()].filter((g) => g.kind === 'blocked').reduce((s, g) => s + g.n, 0);
  // الحساب: أول اختيار لو مفيش اختيار · الصيغة: Excel
  let fmt = false;
  for (const s of await page.locator('select').all()) {
    if (!(await s.isVisible().catch(() => false))) continue;
    const opts = await s.locator('option').evaluateAll((os) => os.map((o) => ({ v: o.value, t: o.textContent || '' })));
    const x = opts.find((o) => /excel|xlsx?/i.test(o.t + ' ' + o.v));
    if (x) { await s.selectOption(x.v); fmt = true; continue; }
    const cur = await s.inputValue().catch(() => '');
    if (!cur) { const f = opts.find((o) => o.v); if (f) await s.selectOption(f.v); }
  }
  if (!fmt) { const r = page.getByLabel(/excel|xlsx?/i); if (await r.count().catch(() => 0)) { await r.first().check({ timeout: 3000 }).catch(() => {}); fmt = true; } }
  res.format = fmt ? 'excel' : 'not-found';
  // التاريخ: من 7 أيام لحد النهارده
  const d1 = new Date(Date.now() - 7 * 864e5), d2 = new Date();
  const iso = (d) => d.toISOString().slice(0, 10), dmy = (d) => iso(d).split('-').reverse().join('/');
  const from = await firstVisible(['input[type="date"][name*="from" i]', 'input[type="date"][id*="from" i]', 'input[formcontrolname*="from" i]', 'input[name*="from" i]', 'input[name*="start" i]', 'input[type="date"]']);
  const to = await firstVisible(['input[type="date"][name*="to" i]', 'input[type="date"][id*="to" i]', 'input[formcontrolname*="to" i]', 'input[name*="to" i]', 'input[name*="end" i]']);
  for (const [el, d] of [[from, d1], [to, d2]]) if (el) { const t = (await el.getAttribute('type')) || ''; await el.fill(t === 'date' ? iso(d) : dmy(d)).catch(() => {}); }
  res.dates = !!(from && to);
  // الزرار: نص فيه Excel/طلب/تحميل ومفيهوش أي كلمة عملية
  let btn = null;
  for (const b of await page.locator('button, input[type="submit"], input[type="button"]').all()) {
    if (!(await b.isVisible().catch(() => false))) continue;
    const t = ((await b.innerText().catch(() => '')) || (await b.getAttribute('value')) || '').trim();
    if (BTN_OK.test(t) && !BTN_BAD.test(t)) { btn = b; break; }
  }
  if (!btn || !fmt) { res.st = 'no-form'; res.ms = Date.now() - t0; return res; }
  const dlWait = page.waitForEvent('download', { timeout: 90000 }).catch(() => null);
  await btn.click({ timeout: 5000 });
  const dl = await dlWait;
  await settle();
  const blocked1 = [...GUARD.values()].filter((g) => g.kind === 'blocked').reduce((s, g) => s + g.n, 0);
  if (!dl) { res.st = blocked1 > blocked0 ? 'blocked' : 'requested-no-file'; res.ms = Date.now() - t0; return res; }
  const ext = (path.extname(dl.suggestedFilename() || '') || '.bin').toLowerCase().replace(/[^.a-z0-9]/g, '').slice(0, 6);
  const fp = path.join(tmp, 'stmt' + ext);
  await dl.saveAs(fp);
  res.ext = ext; res.size_kb = Math.round(fs.statSync(fp).size / 1024);
  try {
    const buf = fs.readFileSync(fp);
    if (ext === '.xlsx' || buf.slice(0, 2).toString() === 'PK') { const h = L.headerOnly(L.xlsxRows(buf)); res.header = h.header; res.title_rows = h.skipped; res.st = h.header.length ? 'ok' : 'no-header'; }
    else if (ext === '.csv') { const line = buf.toString('utf8').split(/\r?\n/).find((l) => l.split(',').length >= 3) || ''; res.header = L.headerOnly([line.split(',')]).header; res.st = 'ok'; }
    else res.st = 'unsupported-format';
  } catch (e) { res.st = 'parse-error'; res.err = safeErr(e); }
  finally { try { fs.unlinkSync(fp); } catch { /* */ } try { await dl.delete(); } catch { /* */ } res.deleted = !fs.existsSync(fp); }
  res.ms = Date.now() - t0;
  log('statement ' + res.st);
  return res;
}

// ── استكشاف القايمة (SPA من غير روابط): الدوس على عناصر القايمة «الآمنة» واحد واحد وتسجيل المسار الناتج + الـAPI ──
// بيتسجل: نص العنصر (≤40 حرف، نص واجهة مش بيانات) · المسار الناتج (مخفي) · عدد الـAPI · العناصر الفرعية اللي ظهرت
const MENU_SCOPE = 'nav, aside, header, [role="navigation"], [role="menubar"], [role="tablist"], [class*="nav" i], [class*="menu" i], [class*="sidebar" i], [class*="side-bar" i], [class*="tabs" i]';
const MENU_ITEM = 'a, button, [role="menuitem"], [role="tab"], [role="button"], [routerlink], li, mat-list-item, .nav-link, .menu-item';
async function menuItems(seenKeys) {
  return page.evaluate(([scope, item, seen]) => {
    const vis = (e) => !!(e.offsetWidth || e.offsetHeight || e.getClientRects().length);
    const cut = (x) => String(x || '').replace(/\s+/g, ' ').trim();
    const out = [], keys = new Set(seen);
    const roots = [...document.querySelectorAll(scope)]; if (!roots.length) roots.push(document.body);
    for (const r of roots) for (const e of r.querySelectorAll(item)) {
      if (!vis(e)) continue;
      // عنصر li اللي جواه رابط/زرار ⇒ نسيبه للرابط نفسه
      if (e.tagName === 'LI' && e.querySelector('a, button, [role="menuitem"], [routerlink]')) continue;
      const t = cut(e.innerText || e.getAttribute('aria-label') || e.getAttribute('title')); if (!t || t.length > 40 || t.split(' ').length > 6) continue;
      const h = e.getAttribute('href') || e.getAttribute('routerlink') || e.getAttribute('ng-reflect-router-link') || '';
      const k = t + '|' + h; if (keys.has(k)) continue; keys.add(k);
      const b = e.getBoundingClientRect();
      out.push({ t, h: h.slice(0, 120), x: Math.round(b.x + b.width / 2), y: Math.round(b.y + b.height / 2), top: !r.closest(item) });
      if (out.length >= 60) return out;
    }
    return out;
  }, [MENU_SCOPE, MENU_ITEM, [...seenKeys]]).catch(() => []);
}
async function clickItem(it) {
  // بالنص (أدق) وإلا بالإحداثيات اللي اتشافت
  const byTxt = page.locator(MENU_ITEM).filter({ hasText: new RegExp('^\\s*' + it.t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*$') }).first();
  if (await byTxt.isVisible().catch(() => false)) { await byTxt.click({ timeout: 5000, noWaitAfter: true }).catch(() => {}); return; }
  await page.mouse.click(it.x, it.y).catch(() => {});
}
async function discoverMenu(budgetMs) {
  const t0 = Date.now(), home = page.url(), seen = new Set(), routes = new Map();   // route ⇒ {t, apis}
  R.menu = []; let clicks = 0;
  const items = (await menuItems(seen)).map((it) => ({ ...it, d: 0 }));
  const q = items.slice(0, 40);
  while (q.length && clicks < 45 && Date.now() - t0 < budgetMs && !timedOut) {
    const it = q.shift(); seen.add(it.t + '|' + it.h);
    if (MENU_TXT_DENY.test(it.t) || (it.h && NAV_DENY.test(it.h.replace(/(history|pending|list)/gi, '')))) { R.menu.push({ t: it.t, d: it.d, st: 'skipped' }); continue; }
    // عنصر رئيسي (عمق 0): لو اتنقلنا بعيد عن الرئيسية في خطوة فاتت نرجّعها علشان القايمة تبان تاني (لو القايمة الجانبية مش ثابتة)
    if (it.d === 0 && page.url() !== home) { await page.goto(home, { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {}); await page.waitForLoadState('networkidle', { timeout: 12000 }).catch(() => {}); await sleep(1000); await settle(); }
    curPage = 'menu:' + it.t.slice(0, 20); const before = [...API.values()].reduce((s, a) => s + a.calls, 0), url0 = page.url();
    clicks++; await clickItem(it);
    await page.waitForLoadState('networkidle', { timeout: 12000 }).catch(() => {});
    await sleep(1500); await settle();
    await checkGate('menu');
    if (await isLoginPage()) throw new Stop('unexpected', 'session-lost:menu');
    const u = page.url(); let route = ''; try { const x = new URL(u); route = L.maskPath(x.pathname) + (x.hash ? '#' + L.maskPath(x.hash.slice(1)) : ''); } catch { /* */ }
    const apis = [...API.values()].filter((a) => a.pages.has(curPage)).map((a) => a.ep);
    const moved = u !== url0, got = [...API.values()].reduce((s, a) => s + a.calls, 0) - before;
    const entry = { t: it.t, d: it.d, route: moved ? route : '', api: got, kids: 0 };
    // عناصر فرعية ظهرت بعد الدوس (قايمة اتفتحت) ⇒ تتضاف بعمق +1 (لحد عمق 2)
    if (it.d < 2) { const more = (await menuItems(seen)).filter((m) => !q.some((x) => x.t === m.t && x.h === m.h)); entry.kids = more.length; for (const m of more.slice(0, 15)) q.unshift({ ...m, d: it.d + 1 }); }
    R.menu.push(entry);
    if (moved && route && !routes.has(route)) routes.set(route, { t: it.t, apis, path: (() => { try { const x = new URL(u); return x.pathname + x.search + x.hash; } catch { return ''; } })() });
    log('menu «' + it.t + '» ⇒ ' + (moved ? route : '(same)') + ' · ' + got + ' api');
  }
  // نرجع للرئيسية
  if (page.url() !== home) { await page.goto(home, { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {}); await page.waitForLoadState('networkidle', { timeout: 12000 }).catch(() => {}); await sleep(1000); }
  R.menu_ms = Date.now() - t0;
  return routes;
}

// ── التنقّل المباشر بالراوتر: نوصل لصفحات الميزات بأسماء مساراتها (من i18n التطبيق) بدل الدوس ──
// بنفتح كل مسار جوه نفس التطبيق (history/URL) ونسيبه يطلب الـAPI بتاعته، ونسجّلها — قراءة بس، نفس الحارس.
function featureBase(u) {
  let pn = '/'; try { pn = new URL(u).pathname; } catch { /* */ }
  pn = pn.replace(/\/+$/, '') || '/';
  const parts = pn.split('/').filter(Boolean), bases = [];
  const push = (p) => { if (p && !bases.includes(p)) bases.push(p); };
  if (parts.length) push('/' + parts.slice(0, -1).concat('').join('/'));                 // نفس المجلد الحاوي
  const ci = parts.map((x) => x.toLowerCase()).indexOf('corporate');
  if (ci >= 0) push('/' + parts.slice(0, ci + 1).concat('').join('/'));                  // لحد /corporate/
  if (parts.length) push('/' + parts[0] + '/');                                          // جذر التطبيق
  push('/');
  return bases;
}
async function routerCrawl(budgetMs) {
  const t0 = Date.now(), home = page.url();
  await settle();
  const bases = featureBase(home), routes = new Map(), covered = new Set();
  R.router = { bases: bases.map((b) => L.maskPath(b)), hints: NAV_HINTS.size, found: 0, visited: [] };
  const segs = [...NAV_HINTS];
  // مسارات مستخرجة من الكود تتضاف بس لما يكون فيه أسماء من i18n (وجود i18n = تطبيق فيه قوايم حقيقية) ⇒ إثراء بدون تخمين
  if (NAV_HINTS.size && R.source && Array.isArray(R.source.routes)) for (const r of R.source.routes) if (/^[a-z][a-z0-9/_-]{1,40}$/i.test(r)) segs.push(r.toLowerCase());
  const targets = [], seenT = new Set();
  for (const s of segs) { if (!s || NAV_DENY.test(s) || MENU_TXT_DENY.test(s)) continue;
    for (const b of bases) { const p = (b + s).replace(/\/{2,}/g, '/'); if (!seenT.has(p)) { seenT.add(p); targets.push({ seg: s, path: p }); } } }
  let visits = 0;
  for (const tg of targets) {
    if (visits >= 24 || Date.now() - t0 > budgetMs || timedOut) break;
    const mk = MENU_DEFS.find((m) => m[1].test(tg.seg));
    const key = mk && mk[0] !== 'statement' ? mk[0] : 'r:' + tg.seg.slice(0, 24);
    if (covered.has(key) || R.pages.some((p) => p.key === key)) continue;
    curPage = key; const before = apiCalls(); visits++;
    let nav = 'app'; try { nav = await navigate(tg.path, true); } catch { continue; }
    try { await checkGate('router:' + tg.seg); } catch (e) { if (e instanceof Stop && (e.reason === 'captcha' || e.reason === 'otp')) throw e; }
    if (await isLoginPage()) {                                                           // المسار ودّانا لصفحة الدخول
      await page.goto(home, { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
      await page.waitForLoadState('networkidle', { timeout: 12000 }).catch(() => {});
      if (await isLoginPage()) throw new Stop('unexpected', 'session-lost:router');      // الجلسة راحت فعلاً
      R.router.visited.push({ seg: tg.seg.slice(0, 24), st: 'no-access' }); continue;
    }
    const got = apiCalls() - before, apis = [...API.values()].filter((a) => a.pages.has(key)).map((a) => a.ep);
    let route = ''; try { const x = new URL(page.url()); route = L.maskPath(x.pathname) + (x.hash ? '#' + L.maskPath(x.hash.slice(1)) : ''); } catch { /* */ }
    R.router.visited.push({ seg: tg.seg.slice(0, 24), nav, api: got });
    if (got > 0 || apis.length) {
      const text = await page.evaluate(() => (document.body ? document.body.innerText : '')).catch(() => '');
      L.markVisibility(LEAVES, text);
      R.pages.push({ key, label: tg.seg.slice(0, 40), src: 'router', path: L.maskUrlForLog(new URL(tg.path, ORIGIN).href), nav, st: 'ok', ms: Date.now() - t0, final: L.maskUrlForLog(page.url()), apis });
      covered.add(key); R.router.found++;
      if (route && !routes.has(route)) routes.set(route, { t: tg.seg, apis, path: tg.path });
      log('router «' + tg.seg.slice(0, 24) + '» ⇒ ' + route + ' · ' + got + ' api');
    }
    await calm(900, 600);
  }
  if (page.url() !== home) { await page.goto(home, { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {}); await page.waitForLoadState('networkidle', { timeout: 12000 }).catch(() => {}); await sleep(800); await settle(); }
  R.router.ms = Date.now() - t0;
  return { routes, covered };
}

// ── مصدر إضافي: نقرا خريطة التطبيق من كوده نفسه ──
// تطبيق Angular بيحمّل ملفات JS فيها كل عناوين الـAPI (/api/corporate/...) وكل مسارات الراوتر كنصوص ثابتة.
// بنجيبها بـfetch من نفس الموقع (قراءة بس)، بنستخرج العناوين والمسارات، وما بنرجّعش نص الملفات نفسها —
// بس قوايم مفلترة (الحارس + scrubDeep بيشيلوا أي قيمة لو ظهرت). كله GET لنفس الـorigin ⇒ مسموح.
async function harvestSource(budgetMs, label) {
  const t0 = Date.now();
  const r = await page.evaluate(async (budget) => {
    const start = Date.now(), origin = location.origin;
    const res = performance.getEntriesByType('resource').map((x) => x.name);
    const inDom = [...document.querySelectorAll('script[src]')].map((s) => s.src);
    const seen = new Set(), EP = new Set(), RT = new Set();
    let fetched = 0, failed = 0, bytes = 0, chunksTried = 0;
    const EPRE = /\/api\/[A-Za-z0-9/_.:${}\-]{2,80}/g;            // كل عنوان API (مش بس corporate علشان نكتشف لو فيه غيره)
    const RTRE = /path\s*:\s*["'`]([A-Za-z0-9/_:*\-]{0,60})["'`]/g; // مسارات الراوتر
    const CHUNKLIT = /["'`]([\w-]+\.js)["'`]/g;                   // اسم ملف جاهز (لو موجود)
    const MAPRE = /\{((?:\s*\d{1,4}\s*:\s*["'][\w.\-]{1,40}["']\s*,?){1,})\}/g; // خرائط webpack: {5:"hash",...}
    const bases = new Set();
    const q = [...new Set([...res, ...inDom])].filter((u) => { try { const x = new URL(u, origin); return x.origin === origin && /\.js($|\?)/.test(x.pathname + x.search); } catch { return false; } });
    const scan = (t) => { for (const m of t.matchAll(EPRE)) EP.add(m[0]); for (const m of t.matchAll(RTRE)) if (m[1]) RT.add(m[1]); };
    const grab = async (u) => {
      if (seen.has(u) || seen.size > 90 || Date.now() - start > budget) return '';
      seen.add(u);
      let t = '';
      try { const rp = await fetch(u, { credentials: 'omit' }); if (!rp.ok) { failed++; return ''; } t = await rp.text(); } catch { failed++; return ''; }
      fetched++; bytes += t.length; bases.add(u.slice(0, u.lastIndexOf('/') + 1)); scan(t);
      return t;
    };
    // (1) الملفات المحمّلة فعلاً — المصدر المؤكد
    const texts = [];
    for (const u of q) { if (Date.now() - start > budget) break; const t = await grab(u); if (t) texts.push(t); }
    // (2) اكتشاف chunks المؤجَّلة: من خرائط الأرقام في runtime/main نبني أسماء مرشّحة ونجرّبها (اللي يرجّع 200 بس)
    const idMaps = [];   // كل خريطة: id ⇒ قيمة
    for (const t of texts) { for (const m of t.matchAll(MAPRE)) { const map = {}; for (const kv of m[1].matchAll(/(\d{1,4})\s*:\s*["']([\w.\-]{1,40})["']/g)) map[kv[1]] = kv[2]; if (Object.keys(map).length) idMaps.push(map); } }
    const ids = new Set(); for (const mp of idMaps) for (const k of Object.keys(mp)) ids.add(k);
    const litFiles = new Set(); for (const t of texts) for (const m of t.matchAll(CHUNKLIT)) litFiles.add(m[1]);
    const cand = new Set([...litFiles]);
    for (const id of ids) { const vals = idMaps.map((mp) => mp[id]).filter(Boolean);
      for (const v of vals) { cand.add(v.endsWith('.js') ? v : v + '.js'); cand.add(id + '.' + v + '.js'); cand.add(v + '.' + id + '.js'); }
      if (vals.length >= 2) { cand.add(vals[0] + '.' + vals[1] + '.js'); cand.add(id + '.' + vals[1] + '.js'); cand.add(vals[1] + '.' + vals[0] + '.js'); }
    }
    for (const base of bases) { for (const f of [...cand].slice(0, 60)) { if (chunksTried >= 60 || Date.now() - start > budget) break; chunksTried++; await grab(base + f); } }
    const norm = (p) => p.replace(/\$\{[^}]*\}/g, ':n').replace(/\/\d{3,}/g, '/:n').replace(/:[A-Za-z_][\w]*/g, ':n').replace(/\/[0-9a-f]{12,}/gi, '/:n');
    const endpoints = [...new Set([...EP].map(norm))].filter((p) => !/\.(js|css|json|png|svg|woff)/i.test(p)).sort();
    const routes = [...RT].filter((p) => p && p !== '**' && p.length <= 60).sort();
    return { scripts: fetched, failed, kb: Math.round(bytes / 1024), chunks: seen.size, endpoints: endpoints.slice(0, 300), routes: routes.slice(0, 200), ep_total: endpoints.length, rt_total: routes.length };
  }, budgetMs).catch((e) => ({ error: String((e && e.message) || e).slice(0, 120) }));
  r.ms = Date.now() - t0; if (label) r.run = label;
  if (!R.source || R.source.error) R.source = r;
  else if (!r.error) {   // دمج القراءة التانية (بعد تحميل chunks الميزات) مع الأولى
    const uni = (a, b) => [...new Set([...(a || []), ...(b || [])])].sort();
    R.source.endpoints = uni(R.source.endpoints, r.endpoints).slice(0, 300);
    R.source.routes = uni(R.source.routes, r.routes).slice(0, 200);
    R.source.scripts += r.scripts; R.source.kb += r.kb; R.source.chunks += r.chunks; R.source.failed += r.failed;
    R.source.ep_total = R.source.endpoints.length; R.source.rt_total = R.source.routes.length; R.source.runs = (R.source.runs || 1) + 1;
  }
  log('source' + (label ? '(' + label + ')' : '') + ': ' + (r.error ? 'err ' + r.error : (r.scripts + ' js ⇒ ' + (R.source.ep_total || 0) + ' ep, ' + (R.source.rt_total || 0) + ' rt')));
  return r;
}

// ═══ (V4.921) وضع «استكشاف التحويلات والمستفيدين» (اختياري: cfg.forms === true أو BM_FORMS=1) ═══
// الهدف: نفهم شكل كل نوع تحويل + نموذج إضافة مستفيد + قوايم «بانتظار الاعتماد» — من غير ما نبعت أي حاجة خالص.
//  • التنقّل: بالرابط/الراوتر بس لصفحات التحويل/المستفيدين (الحارس في lib.mjs زي ما هو: أي طلب غير GET على تحويل/مستفيد/OTP بيتمنع ويتسجل).
//  • الضغط المسموح بس: أيقونة التحويلات (تنقّل) · تبويبات أنواع التحويل · فتح قايمة منسدلة «آمنة» (بنك/عملة/غرض/سبب/نوع/دولة/رسوم) ثم Escape.
//    عمرنا ما بنضغط إرسال/التالي/متابعة/تأكيد/حفظ/إضافة/اعتماد/OTP، ولا بنكتب في خانة، ولا بنختار اختيار.
//  • القراءة: DOM بس (نوع الخانة · اسمها مخفي لو فيه أرقام · العنوان · مطلوبة؟ · الطول · …) — أرقام الحسابات/الآيبان/الأسماء/الإيميلات/التليفونات بتتخفى.
const FORMS = { on: false, safe: new Set(), clicks: { icon: 0, tab: 0, dd: 0 }, navs: 0 };
const I18N_VALS = new Set();   // نصوص قواميس الواجهة (i18n) — مش بيانات؛ في وضع النماذج بس بتتشال من قايمة الحذف علشان العناوين ما تتمسحش
// صفحات التحويل/المستفيدين/الاعتماد (مسار أو عنوان)
const FORM_NAV = /transfer|beneficiar|payee|insta-?pay|\bipn\b|instant|swift|\bach\b|payroll|bulk|salar|gov|e-?finance|tax|customs|payments?|pending|approval|submitted|inside-bm|outside-bm|my-corporate-accounts|own-?account|تحويل|مستفيد|مدفوعات|رواتب|مرتبات/i;
// حتى في وضع النماذج: روابط عمرها ما تتفتح
const FORM_NAV_DENY = /(logout|log-out|sign[-_]?out|delete|remove|cancel|reject|approve|authori[sz]e|confirm|execute|submit|edit|change-?password)(\b|[-_/?#]|$)/i;
// نص أي عنصر عمره ما يتداس عليه (إرسال/التالي/حفظ/إضافة/اعتماد/OTP…)
const CLICK_NEVER = /submit|\bnext\b|continue|proceed|confirm|\bsave\b|\badd\b|approv|authori|reject|\botp\b|\bsend\b|resend|verify|execute|\bpay\b|transfer now|delete|remove|cancel|logout|sign ?out|التالي|متابعة|استمرار|تأكيد|حفظ|إضافة|اضافة|اعتماد|موافق|رفض|إرسال|ارسال|تنفيذ|حذف|إلغاء|الغاء|رمز|خروج/i;
// قوايم بنقرا نصوص اختياراتها (قواعد البنك مش بيانات) — وقوايم ممنوع نقرا اختياراتها (حسابات/مستفيدين ⇒ العدد بس)
const DD_SAFE = /bank|بنك|currenc|عمل[ةه]|purpose|غرض|reason|سبب|type|نوع|country|دول[ةه]|بلد|charge|مصاريف|رسوم|fee/i;
const DD_DENY = /account|حساب|iban|آيبان|ايبان|card|بطاق|name|اسم|payee|beneficiar(?!y ?(bank|type|country))|المستفيد$|^مستفيد|nick|phone|mobile|موبايل|تليفون|email|بريد/i;
const ddSafe = (lbl) => { const s = String(lbl || ''); return DD_SAFE.test(s) && !DD_DENY.test(s.replace(/بنك المستفيد|نوع المستفيد|دولة المستفيد|عملة المستفيد/g, '')); };
// أنواع التحويل (للعنوان + تبويبات)
const FORM_DEFS = [
  ['tf_own', 'تحويل بين حساباتي', /own[-_ ]?account|between[-_ ]?(my[-_ ]?)?accounts|my-corporate-accounts|بين حسابات|حساباتي/i],
  ['tf_inside', 'تحويل داخل البنك', /internal|inside|within[-_ ]?bank|same[-_ ]?bank|داخل (بنك|البنك)|داخلي/i],
  ['tf_instant', 'تحويل لحظي / إنستاباي', /insta[-_ ]?pay|\bipn\b|instant|انستا|إنستا|لحظي/i],
  ['tf_outside', 'تحويل لبنك آخر (محلي/ACH)', /outside|other[-_ ]?bank|local[-_ ]?bank|external|domestic|\bach\b|خارج (بنك|البنك)|بنوك أخرى|بنك آخر|محلي/i],
  ['tf_swift', 'تحويل سويفت (دولي)', /swift|international|cross[-_ ]?border|سويفت|دولي/i],
  ['tf_bulk', 'مدفوعات مجمعة / رواتب', /bulk|payroll|salar|mass|batch|مجمع|رواتب|مرتبات/i],
  ['tf_gov', 'مدفوعات حكومية', /gov|e[-_ ]?finance|tax|customs|insurance|حكوم|ضرائب|جمارك|تأمينات/i],
  ['ben_add', 'إضافة مستفيد', /(add|new|create)[-_ ]?(beneficiar|payee)|(beneficiar|payee)[\w-]*\/(add|new|create)|إضافة مستفيد|اضافة مستفيد|مستفيد جديد/i],
  ['ben_list', 'المستفيدين', /beneficiar|payee|مستفيد/i],
  ['pend', 'بانتظار الاعتماد', /pending|approval|submitted|authori[sz]ation|awaiting|بانتظار|معلق|مطلوب تصريحها|المقدم/i],
  ['tf_new', 'تحويل جديد', /new[-_ ]?transfer|transfers?\/(new|create|initiate)|تحويل جديد/i],
  ['payments', 'المدفوعات', /payments?|مدفوعات/i],
];
const formKind = (s) => { const d = FORM_DEFS.find((x) => x[2].test(String(s || ''))); return d ? d : ['f_other', 'صفحة تحويلات', null]; };
// تنظيف أي نص قبل التقرير: إيميلات/تليفونات/آيبان/أي 8 أرقام متتالية أو أكتر
function maskTxt(s, n = 160) {
  return String(s || '').replace(/\s+/g, ' ').trim()
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '<email>')
    .replace(/\b[A-Z]{2}\d{2}[A-Z0-9]{10,30}\b/g, '<iban>')
    .replace(/(\+?\d[\d\s-]{6,}\d)/g, (m) => (m.replace(/\D/g, '').length >= 8 ? '#' : m))
    .replace(/\d{8,}/g, '#').slice(0, n);
}
const looksSafe = (s) => typeof s === 'string' && s.length >= 2 && s.length <= 60 && !/\d{5,}|@|<iban>|#/.test(s);
const keepSafe = (s) => { if (looksSafe(s)) FORMS.safe.add(s); return s; };

// قراءة النموذج من الصفحة (DOM بس — من غير أي ضغط/كتابة). بترجع كمان فهرس القوايم المخصّصة علشان نفتح «الآمن» منها بس.
const DD_SEL = 'mat-select, ng-select, [role="combobox"], [aria-haspopup="listbox"], [id^="bm-dropdown"]';
const TAB_SEL = '[role="tab"], .mat-tab-label, .mat-mdc-tab, [id^="bm-tab-header"]';
async function readForm() {
  return page.evaluate(([ddSel, tabSel]) => {
    const vis = (e) => !!(e && (e.offsetWidth || e.offsetHeight || e.getClientRects().length));
    const cut = (x, n = 60) => String(x || '').replace(/\s+/g, ' ').trim().slice(0, n);
    const nm = (x) => { const s = cut(x, 40); return /\d{3,}/.test(s) ? s.replace(/\d+/g, '#') : s; };
    const labelOf = (e) => {
      let t = '';
      if (e.id) { try { const l = document.querySelector('label[for="' + CSS.escape(e.id) + '"]'); if (l) t = l.innerText; } catch { /* */ } }
      if (!t) { const ff = e.closest('mat-form-field, .mat-form-field, .mat-mdc-form-field, .form-group, .form-field, [class*="form-field"], [class*="input-group"]'); if (ff) { const l = ff.querySelector('mat-label, label, .label, [class*="label"]'); if (l && l !== e) t = l.innerText; } }
      if (!t && e.getAttribute('aria-labelledby')) { const l = document.getElementById(e.getAttribute('aria-labelledby').split(' ')[0]); if (l) t = l.innerText; }
      if (!t) t = e.getAttribute('aria-label') || '';
      if (!t) { const l = e.closest('label'); if (l) t = l.innerText; }
      if (!t) { let p = e.previousElementSibling; for (let i = 0; i < 2 && p && !t; i++, p = p.previousElementSibling) if (/^(LABEL|SPAN|P|DIV|H\d)$/.test(p.tagName) && p.innerText && p.innerText.length < 80) t = p.innerText; }
      return cut(t);
    };
    const fields = [], seenEl = new Set();
    for (const e of document.querySelectorAll('input, select, textarea')) {
      if (fields.length >= 45) break;
      const tp = (e.getAttribute('type') || '').toLowerCase();
      if (tp === 'hidden' || (!vis(e) && tp !== 'radio' && tp !== 'checkbox')) continue;
      if (e.closest(ddSel) && e.tagName === 'INPUT') { seenEl.add(e.closest(ddSel)); }
      const f = { tag: e.tagName.toLowerCase(), type: tp || (e.tagName === 'SELECT' ? 'select' : e.tagName === 'TEXTAREA' ? 'textarea' : 'text'), name: nm(e.getAttribute('formcontrolname') || e.name || e.id), label: labelOf(e),
        ph: cut(e.getAttribute('placeholder'), 50), req: e.required || e.getAttribute('aria-required') === 'true' || undefined, max: e.maxLength > 0 && e.maxLength < 100000 ? e.maxLength : undefined,
        pat: cut(e.getAttribute('pattern'), 60) || undefined, min: e.getAttribute('min') || undefined, ro: e.readOnly || undefined, dis: e.disabled || undefined, ac: cut(e.getAttribute('autocomplete'), 30) || undefined };
      if (e.tagName === 'SELECT') { const os = [...e.options].filter((o) => o.value !== '' || o.index > 0); f.n = os.length; f._opts = os.slice(0, 60).map((o) => cut(o.textContent, 60)); }
      if (tp === 'radio' || tp === 'checkbox') { const g = e.closest('mat-radio-group, [role="radiogroup"], fieldset'); f.label = f.label || (g ? cut((g.querySelector('legend, label') || {}).innerText) : ''); }
      fields.push(f);
    }
    // القوايم المخصّصة (Angular Material / ng-select / مكوّنات البنك) — العنوان + الفهرس بس هنا
    const all = [...document.querySelectorAll(ddSel)], dds = [];
    all.forEach((e, i) => {
      if (!vis(e) || dds.length >= 20) return;
      if (all.some((p) => p !== e && p.contains(e))) return;   // جوه قايمة تانية
      const tx = cut(e.innerText, 40);
      dds.push({ i, tag: e.tagName.toLowerCase(), name: nm(e.getAttribute('formcontrolname') || e.id), label: labelOf(e) || cut(e.getAttribute('placeholder') || ''), req: e.getAttribute('aria-required') === 'true' || e.hasAttribute('required') || undefined,
        dis: e.getAttribute('aria-disabled') === 'true' || e.hasAttribute('disabled') || undefined, sub: e.tagName === 'BUTTON' && (e.type || '').toLowerCase() === 'submit', txt: tx });
    });
    const H = (sel, n, m = 60) => [...new Set([...document.querySelectorAll(sel)].filter(vis).map((e) => cut(e.innerText, m)).filter(Boolean))].slice(0, n);
    const titles = H('h1, h2, h3, h4, .page-title, [class*="page-title"], [class*="header-title"]', 8);
    const steps = H('mat-step-header, .mat-step-label, .mat-step-text-label, [role="tab"][aria-posinset], .stepper li, .steps li, [class*="stepper"] [class*="step"]:not([class*="stepper"]) , [class*="wizard"] li, .step-title, [class*="step-title"]', 12);
    const tabs = [...document.querySelectorAll(tabSel)].map((e, i) => ({ e, i })).filter((x) => vis(x.e)).slice(0, 14).map(({ e, i }) => ({ i, t: cut(e.innerText, 50), sel: e.getAttribute('aria-selected') === 'true' || /(^|\s)(active|selected|mat-tab-label-active|mdc-tab--active)(\s|$)/.test(typeof e.className === 'string' ? e.className : '') || undefined }));
    const buttons = [...new Set([...document.querySelectorAll('button, [role="button"], input[type="submit"], input[type="button"], a.btn')].filter(vis).map((e) => cut(e.tagName === 'INPUT' ? e.value : (e.innerText || e.getAttribute('aria-label') || e.getAttribute('title')), 40)).filter(Boolean))].slice(0, 30);
    // الجداول: العناوين + عدد الصفوف + قيم عمود الحالة بس (من غير أي خانة تانية — الأسماء والحسابات ما بتتقريش)
    const tables = [];
    for (const t of [...document.querySelectorAll('table, mat-table, [role="table"], [role="grid"]')].filter(vis).slice(0, 4)) {
      const hd = [...t.querySelectorAll('th, mat-header-cell, [role="columnheader"]')].map((e) => cut(e.innerText, 40));
      const rows = [...t.querySelectorAll('tbody tr, mat-row, [role="row"]')].filter((r) => !r.querySelector('th, mat-header-cell, [role="columnheader"]'));
      const si = hd.findIndex((h) => /status|state|الحال[ةه]/i.test(h)), st = new Set();
      if (si >= 0) for (const r of rows.slice(0, 50)) { const c = r.querySelectorAll('td, mat-cell, [role="cell"], [role="gridcell"]')[si]; if (c) st.add(cut(c.innerText, 30)); }
      tables.push({ cols: hd.filter(Boolean).slice(0, 20), rows: rows.length, status: [...st].filter(Boolean).slice(0, 10) });
    }
    // قوايم كروت (مش جدول) — العدد بس
    const cards = [...document.querySelectorAll('[class*="beneficiar" i][class*="card" i], [class*="beneficiar" i][class*="item" i], mat-list-item, [class*="list-item"]')].filter(vis).length;
    const notes = [];
    for (const line of (document.body ? document.body.innerText : '').split('\n')) {
      const l = line.replace(/\s+/g, ' ').trim();
      if (l.length < 6 || l.length > 400) continue;
      if (/\bfees?\b|charge|commission|\blimits?\b|cut-?off|maximum|minimum|\bmax\b|\bmin\b|حد|رسوم|عمول|مواعيد|موعد|أقصى|اقصى|أدنى|ادنى|مصاريف/i.test(l)) notes.push(l.slice(0, 200));
      if (notes.length >= 20) break;
    }
    return { path: location.pathname + (location.hash || ''), titles, steps, tabs, fields, dds, buttons, tables, cards, notes };
  }, [DD_SEL, TAB_SEL]).catch(() => null);
}
// فتح قايمة مخصّصة «آمنة» (بنك/عملة/…) علشان نقرا اختياراتها، ثم Escape — من غير اختيار أي حاجة
async function openSafeDd(d) {
  if (d.sub || d.dis || CLICK_NEVER.test(d.txt || '') || !ddSafe(d.label || d.name)) return null;
  const el = page.locator(DD_SEL).nth(d.i);
  if (!(await el.isVisible().catch(() => false))) return null;
  const tag = await el.evaluate((e) => ({ t: e.tagName, ty: (e.getAttribute('type') || '').toLowerCase(), f: !!e.closest('form') })).catch(() => null);
  if (!tag || (tag.t === 'BUTTON' && tag.ty === 'submit') || (tag.t === 'INPUT' && tag.ty === 'submit')) return null;
  const url0 = page.url();
  FORMS.clicks.dd++;
  await el.click({ timeout: 4000, noWaitAfter: true }).catch(() => {});
  await sleep(900); await settle();
  const opts = await page.evaluate(() => {
    const vis = (e) => !!(e.offsetWidth || e.offsetHeight || e.getClientRects().length);
    return [...document.querySelectorAll('[role="option"], mat-option, .mat-option, .mat-mdc-option, .ng-option, [class*="dropdown-item"], [class*="option-item"]')].filter(vis).map((e) => String(e.innerText || '').replace(/\s+/g, ' ').trim());
  }).catch(() => []);
  await page.keyboard.press('Escape').catch(() => {}); await sleep(300);
  if (await page.locator('[role="listbox"]:visible, .cdk-overlay-pane:visible').count().catch(() => 0)) { await page.keyboard.press('Escape').catch(() => {}); await sleep(250); }
  if (page.url() !== url0) return { n: opts.length, moved: true };
  return { n: opts.length, t: opts.filter(Boolean).slice(0, 60).map((x) => maskTxt(x, 60)) };
}
// تحويل قراءة الصفحة لعنصر في التقرير (كل النصوص بتعدي على maskTxt)
function formOut(raw, tg, extra = {}) {
  const fields = raw.fields.map((f) => {
    const o = { tag: f.tag, type: f.type, name: maskTxt(f.name, 40), label: keepSafe(maskTxt(f.label, 60)) };
    for (const k of ['ph', 'req', 'max', 'pat', 'min', 'ro', 'dis', 'ac']) if (f[k] !== undefined && f[k] !== '' && f[k] !== false) o[k] = typeof f[k] === 'string' ? maskTxt(f[k], 60) : f[k];
    if (f.n !== undefined) { o.n = f.n; if (ddSafe(f.label || f.name)) o.opts = f._opts.map((x) => keepSafe(maskTxt(x, 60))); }
    return o;
  });
  return { key: tg.key, label: tg.label, src: tg.src, path: L.maskUrlForLog(new URL(raw.path || '/', ORIGIN).href), titles: raw.titles.map((x) => keepSafe(maskTxt(x, 60))),
    steps: raw.steps.map((x) => keepSafe(maskTxt(x, 60))), tabs: raw.tabs.map((x) => keepSafe(maskTxt(x.t, 50))), fields, dds: [], buttons: raw.buttons.map((x) => keepSafe(maskTxt(x, 40))),
    tables: raw.tables.map((t) => ({ cols: t.cols.map((c) => keepSafe(maskTxt(c, 40))), rows: t.rows, status: t.status.map((s) => keepSafe(maskTxt(s, 30))) })), cards: raw.cards || undefined,
    notes: [...new Set(raw.notes.map((x) => maskTxt(x, 160)))].slice(0, 20), ...extra };
}
// بوابة الصفحة في وضع النماذج: reCAPTCHA / تغيير كلمة المرور ⇒ وقوف · خانة OTP ظاهرة ⇒ ملاحظة بس (إحنا ما بنكتبش ولا بنبعت)
async function formsGate(where) {
  const notes = [];
  if (await vis('iframe[src*="recaptcha/api2/bframe"], iframe[src*="recaptcha/enterprise/bframe"], iframe[src*="hcaptcha"], iframe[src*="challenges.cloudflare"]')) throw new Stop('captcha', where);
  const anchor = await vis('iframe[src*="recaptcha/api2/anchor"], iframe[src*="recaptcha/enterprise/anchor"]');
  if (anchor) { const src = (await anchor.getAttribute('src')) || ''; if (!/size=invisible/.test(src)) throw new Stop('captcha', where); }
  const txt = L.normText(await page.evaluate(() => (document.body ? document.body.innerText : '')).catch(() => ''));
  if (/change (your )?password|password (has )?expired|تغيير كلمة (السر|المرور)|انتهت صلاحية كلمة/i.test(txt)) throw new Stop('unexpected', where + ':password-change');
  if (await vis('input[autocomplete="one-time-code"], input[name*="otp" i], input[id*="otp" i], input[formcontrolname*="otp" i]') || /\bOTP\b|one[- ]time (password|code)|verification code|رمز التحقق|كود التحقق|رمز التفعيل/i.test(txt)) notes.push('otp-visible');
  if (await isLoginPage()) {
    let pn = ''; try { pn = new URL(page.url()).pathname; } catch { /* */ }
    if (/login|auth|sign-?in/i.test(pn)) return { lost: true, notes };
    notes.push('password-field');
  }
  return { lost: false, notes };
}
// روابط الصفحة اللي شكلها تحويل/مستفيد (من غير فلتر NAV_DENY بتاع الاستكشاف العادي — بس FORM_NAV_DENY)
async function formLinks() {
  const hrefs = await page.evaluate(() => [...document.querySelectorAll('a[href], [routerlink], [ng-reflect-router-link]')].slice(0, 400).map((e) => ({ h: e.getAttribute('href') || e.getAttribute('routerlink') || e.getAttribute('ng-reflect-router-link') || '', t: String(e.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 40) }))).catch(() => []);
  const out = [];
  for (const { h, t } of hrefs) {
    if (!h || /^(javascript:|mailto:|tel:)/i.test(h)) continue;
    let rel; if (h.startsWith('#')) rel = h; else { try { const u = new URL(h, page.url()); if (u.origin !== ORIGIN) continue; rel = u.pathname + u.search + u.hash; } catch { continue; } }
    if (!(FORM_NAV.test(rel) || FORM_NAV.test(t)) || FORM_NAV_DENY.test(rel) || /log ?out|sign ?out|خروج/i.test(t)) continue;
    if (!out.some((x) => x.path === rel)) out.push({ path: rel, t });
  }
  return out;
}
async function goHome(home) {
  if (page.url() === home) return;
  await page.goto(home, { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
  await page.waitForLoadState('networkidle', { timeout: 12000 }).catch(() => {}); await sleep(800); await settle();
}
// قراءة الصفحة الحالية + القوايم الآمنة + (اختياري) تبويبات أنواع التحويل
async function captureHere(tg, t0, budgetMs, opts = {}) {
  const g = await formsGate('form:' + tg.key);
  if (g.lost) return { lost: true };
  const raw = await readForm(); if (!raw) return { err: 'read' };
  const out = formOut(raw, tg, { st: 'ok', nav: opts.nav, gate: g.notes.length ? g.notes : undefined });
  for (const d of raw.dds) {
    const o = { tag: d.tag, name: maskTxt(d.name, 40), label: keepSafe(maskTxt(d.label, 60)) }; if (d.req) o.req = true; if (d.dis) o.dis = true;
    if (FORMS.clicks.dd < 24 && out.dds.filter((x) => x.opts).length < 5 && Date.now() - t0 < budgetMs) {
      const r = await openSafeDd(d);
      if (r) { o.n = r.n; if (r.t) o.opts = r.t.map(keepSafe); if (r.moved) { o.moved = true; out.dds.push(o); break; } }
    }
    out.dds.push(o);
  }
  const apis = [...API.values()].filter((a) => a.pages.has(curPage)).map((a) => a.ep);
  out.apis = apis.slice(0, 25);
  return { out, raw };
}
async function formsPass(cfg, budgetMs) {
  const t0 = Date.now(), home = page.url(); FORMS.on = true;
  let root = '/'; try { const ps = new URL(home).pathname.split('/').filter(Boolean); if (ps.length > 1) root = '/' + ps[0] + '/'; } catch { /* */ }
  const forms = []; R.forms = forms; R.forms_meta = { root: L.maskPath(root), tried: 0, ms: 0, clicks: FORMS.clicks, skipped: [] };
  const blocked0 = [...GUARD.values()].filter((g) => g.kind === 'blocked').reduce((s, g) => s + g.n, 0);
  const seenPath = new Set(), targets = [];
  const add = (path, src, t = '') => {
    if (!path || targets.length >= 40) return;
    const p = path.startsWith('#') || path.startsWith('/') ? path : root + path.replace(/^\/+/, '');
    const norm = p.replace(/\/{2,}/g, '/').replace(/\/$/, '');
    if (!norm || seenPath.has(norm) || /[*:]/.test(norm.replace(/^#/, '')) || FORM_NAV_DENY.test(norm)) { if (norm && FORM_NAV_DENY.test(norm)) R.forms_meta.skipped.push(L.maskPath(norm).slice(0, 60)); return; }
    if (!FORM_NAV.test(norm + ' ' + t) && src !== 'cfg') return;
    seenPath.add(norm); const [key, label] = formKind(norm + ' ' + t); targets.push({ key, label, path: norm, src, t: t.slice(0, 40) });
  };
  // (1) مسارات المالك من الإعدادات (bm_cfg.pages) اللي مفتاحها تحويل/مستفيد — أدق مصدر
  for (const p of Array.isArray(cfg.pages) ? cfg.pages : []) if (p && typeof p.key === 'string' && typeof p.path === 'string' && /^[/#]/.test(p.path) && /^(tf_|ben_|pend|pay)/.test(p.key)) add(p.path, 'cfg', p.key);
  // (2) روابط ظاهرة في الرئيسية
  for (const l of await formLinks()) add(l.path, 'link', l.t);
  // (3) مسارات بنك مصر المعروفة (من bank_balance: سجل التحويلات بحالاته) — قوايم الاعتماد والمقدّمة للتصريح
  if (/^\/bmonlinebusiness\/$/i.test(root)) for (const s of ['pending-approval/outside-bm', 'submitted-for-approval/inside-bm', 'pending-approval/swift']) add(root + 'transfers/dashboard/' + s, 'known');
  // (V4.921) صفحات الفورم الحقيقية من جلسة المالك (ENDPOINTS.md «خريطة التحويلات») — أول حاجة بعد مسارات الإعدادات
  if (/^\/bmonlinebusiness\/$/i.test(root)) for (const s of ['beneficiary-management/new-beneficiary', 'beneficiary-management/dashboard', 'transfers/outside-bm/bank', 'transfers/outside-bm/card',
    'transfers/transfers-inside-bm/bank', 'transfers/transfers-self/bank', 'transfers/dashboard/new-transfers', 'transfers/dashboard/submitted-for-approval/outside-bm',
    'payments/dashboard/que/submitted-for-approval/ipn/ipn-bank-accounts', 'payments/dashboard/que/pending-approval/ipn/ipn-bank-accounts']) add(root + s, 'known');
  // (4) مسارات من كود التطبيق نفسه (الراوتر) + أسماء القوايم (i18n)
  // الأولوية: المستفيدين ⇒ إنشاء/إضافة ⇒ الأنواع ⇒ مسارات متعددة الأجزاء؛ السجلات (history) في الآخر (اتشافت في الاستكشاف العادي)
  const score = (r) => (/beneficiar|payee/i.test(r) ? 4 : 0) + (/new|add|create|initiate/i.test(r) ? 3 : 0) + (/insta|ipn|swift|bulk|payroll|gov|own|outside|inside/i.test(r) ? 1 : 0) + (r.includes('/') ? 1 : 0) - (/history|log/i.test(r) ? 3 : 0);
  const srcRoutes = [...new Set((R.source && Array.isArray(R.source.routes) ? R.source.routes : []).concat([...NAV_HINTS]))].filter((r) => /^[a-z][a-z0-9/_-]{1,60}$/i.test(r) && FORM_NAV.test(r)).sort((a, b) => score(b) - score(a));
  for (const r of srcRoutes) add(r, 'source');
  R.forms_meta.targets = targets.length;
  const doOne = async (tg, navFn) => {
    curPage = 'f:' + tg.key; R.forms_meta.tried++; FORMS.navs++;
    let nav = ''; try { nav = await navFn(); } catch (e) { forms.push({ key: tg.key, label: tg.label, src: tg.src, path: L.maskPath(tg.path), st: 'nav-err' }); return null; }
    // التطبيق حوّلنا لصفحة تانية (مسار مش موجود/مش مسموح) ⇒ ما نقراش الصفحة اللي وصلنا لها (ولا نفتح قوايمها)
    if (tg.path && tg.path.startsWith('/')) {
      let at = ''; try { at = new URL(page.url()).pathname.replace(/\/$/, ''); } catch { /* */ }
      if (at && at !== tg.path.split(/[?#]/)[0].replace(/\/$/, '') && !(await isLoginPage())) {
        if (tg.src === 'source') R.forms_meta.skipped.push(L.maskPath(tg.path).slice(0, 60) + ':redirect');
        else forms.push({ key: tg.key, label: tg.label, src: tg.src, path: L.maskPath(tg.path), st: 'redirect', final: L.maskPath(at).slice(0, 80) });
        return null;
      }
    }
    const c = await captureHere(tg, t0, budgetMs, { nav });
    if (c.lost) { await goHome(home); if (await isLoginPage()) throw new Stop('unexpected', 'session-lost:forms'); forms.push({ key: tg.key, label: tg.label, src: tg.src, path: L.maskPath(tg.path), st: 'no-access' }); return null; }
    if (c.err) { forms.push({ key: tg.key, label: tg.label, src: tg.src, path: L.maskPath(tg.path), st: c.err }); return null; }
    const o = c.out, empty = !o.fields.length && !o.dds.length && !o.tables.length && !o.apis.length;
    if (tg.src === 'source' && empty) { R.forms_meta.skipped.push(L.maskPath(tg.path).slice(0, 60) + ':empty'); return null; }
    if (forms.some((f) => f.st === 'ok' && f.path === o.path && JSON.stringify(f.fields) === JSON.stringify(o.fields) && JSON.stringify(f.tables) === JSON.stringify(o.tables))) { R.forms_meta.skipped.push(o.path.slice(0, 60) + ':dup'); return null; }
    forms.push(o); log('form ' + tg.key + ' ' + o.st + ' (' + o.fields.length + ' fld · ' + o.dds.length + ' dd · ' + o.apis.length + ' api)');
    return c;
  };
  // تبويبات أنواع التحويل في الصفحة الحالية: نضغط التبويب (مش زرار) ونقرا النموذج — لحد 6
  const doTabs = async (base, raw) => {
    const tabs = (raw && raw.tabs) || [];
    for (const tb of tabs.slice(0, 8)) {
      if (Date.now() - t0 > budgetMs || timedOut || FORMS.clicks.tab >= 14) break;
      if (tb.sel || !tb.t || CLICK_NEVER.test(tb.t)) continue;
      const loc = page.locator(TAB_SEL).nth(tb.i);
      const ok = await loc.evaluate((e) => !(e.tagName === 'BUTTON' && (e.type || '').toLowerCase() === 'submit') && !e.closest('form button[type="submit"]')).catch(() => false);
      if (!ok) continue;
      const [key, label] = formKind(tb.t + ' ' + base.path);
      const tg = { key: base.key + '>' + key, label: label + ' — ' + maskTxt(tb.t, 40), path: base.path, src: 'tab', t: tb.t };
      curPage = 'f:' + tg.key; FORMS.clicks.tab++;
      await loc.click({ timeout: 4000, noWaitAfter: true }).catch(() => {});
      await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {}); await sleep(1500); await settle();
      const c = await captureHere(tg, t0, budgetMs, { nav: 'tab' });
      if (c.lost) { await goHome(home); if (await isLoginPage()) throw new Stop('unexpected', 'session-lost:forms'); break; }
      if (c.out) { c.out.tab = keepSafe(maskTxt(tb.t, 40)); forms.push(c.out); log('form-tab ' + tg.key + ' (' + c.out.fields.length + ' fld)'); }
      await calm(900, 600);
    }
  };
  // (0) أيقونة «التحويلات» (تنقّل بس — بتفتح صفحة تحويل جديد في بنك مصر) لو موجودة
  const icon = await vis('#transfers-icon');
  if (icon && !CLICK_NEVER.test((await icon.innerText().catch(() => '')) || '')) {
    const tg = { key: 'tf_new', label: 'تحويل جديد (أيقونة التحويلات)', path: '', src: 'icon' };
    FORMS.clicks.icon++;
    const c = await doOne(tg, async () => { await icon.click({ timeout: 5000, noWaitAfter: true }); await page.waitForLoadState('networkidle', { timeout: 12000 }).catch(() => {}); await sleep(2000); await settle(); return 'icon'; });
    if (c && c.out) { try { const u = new URL(page.url()); seenPath.add((u.pathname + u.hash).replace(/\/$/, '')); c.out.path = L.maskUrlForLog(u.href); } catch { /* */ } await doTabs(c.out, c.raw); }
    await calm(900, 600);
  }
  for (let i = 0; i < targets.length; i++) {
    const tg = targets[i];
    if (Date.now() - t0 > budgetMs || timedOut || R.forms_meta.tried >= 22) { R.forms_meta.cut = targets.length - i; break; }
    const c = await doOne(tg, () => navigate(tg.path, tg.src === 'source'));
    if (c && c.out) {
      // صفحة لقيناها ⇒ روابطها (إضافة مستفيد/أنواع تحويل) تتضاف · ومسارات الكود الفرعية تتجرّب تحتها
      for (const l of await formLinks()) add(l.path, 'link', l.t);
      if (/^ben_list$/.test(tg.key)) for (const r of srcRoutes) if (/(add|new|create)/i.test(r) && !r.includes('/')) add(tg.path + '/' + r, 'source');
      if (c.raw.tabs.length > 1 && /^(tf_|ben_add)/.test(tg.key)) await doTabs(c.out, c.raw);
    }
    await calm(900, 700);
  }
  await goHome(home);
  const blocked1 = [...GUARD.values()].filter((g) => g.kind === 'blocked').reduce((s, g) => s + g.n, 0);
  Object.assign(R.forms_meta, { ms: Date.now() - t0, blocked: blocked1 - blocked0, ok: forms.filter((f) => f.st === 'ok').length });
  if (R.forms_meta.skipped.length > 30) R.forms_meta.skipped = R.forms_meta.skipped.slice(0, 30);
}
// حجم التقرير في وضع النماذج (≤ ~60KB): أول حاجة نصوص الاختيارات الطويلة ثم الملاحظات ثم الحقول الزيادة
function trimForms(out, lim) {
  const size = () => JSON.stringify(out).length;
  if (!Array.isArray(out.forms) || size() <= lim) return;
  const steps = [
    (f) => { for (const x of [...(f.fields || []), ...(f.dds || [])]) if (x.opts && x.opts.length > 20) x.opts = x.opts.slice(0, 20).concat(['…']); },
    (f) => { if (f.notes && f.notes.length > 6) f.notes = f.notes.slice(0, 6); if (f.buttons && f.buttons.length > 12) f.buttons = f.buttons.slice(0, 12); },
    (f) => { if (f.fields && f.fields.length > 20) f.fields = f.fields.slice(0, 20); delete f.titles; },
  ];
  for (const s of steps) { if (size() <= lim) return; out.forms.forEach(s); out.trimmed = (out.trimmed || 0) + 1; }
  if (size() > lim) { const byLen = out.apis.map((a, i) => [i, JSON.stringify(a.tree || '').length]).sort((x, y) => y[1] - x[1]); for (const [i] of byLen) { if (size() <= lim) break; out.apis[i].tree = { t: '…', cut: true }; out.trimmed = (out.trimmed || 0) + 1; } }
  if (size() > lim) { out.forms = out.forms.slice(0, 20); out.trimmed = (out.trimmed || 0) + 1; }
}

async function explore(cfg, tmp) {
  curPage = 'home';
  // (V4.921) وضع النماذج: خريطة الكود (للمسارات) ثم صفحات التحويل/المستفيدين بس — من غير الاستكشاف العادي ولا الكشف (علشان الوقت)
  if (FORMS.on) {
    if (env.BM_NO_SOURCE !== '1') { try { await harvestSource(60000, 'start'); } catch (e) { if (!R.source) R.source = { error: safeErr(e) }; } }
    if (env.BM_TEST_THROW === 'explore') throw new Error('test-throw');
    await formsPass(cfg, Number(env.BM_FORMS_MS) > 0 ? Math.min(Number(env.BM_FORMS_MS), 360000) : 360000);
    return;
  }
  // الأول: اقرا خريطة التطبيق من كوده — بتدينا أسماء مسارات وعناوين API مبدئية
  if (env.BM_NO_SOURCE !== '1') { try { await harvestSource(60000, 'start'); } catch (e) { if (!R.source) R.source = { error: safeErr(e) }; } }
  let links = await collectLinks();
  let routes = new Map(); const covered = new Set();
  // SPA (مفيش روابط كفاية): الأساسي = التنقّل المباشر بالراوتر لأسماء المسارات من التطبيق؛ الدوس على القايمة احتياطي
  if (links.length < 5) {
    if (env.BM_NO_ROUTER !== '1') { try { const rc = await routerCrawl(300000); routes = rc.routes; for (const k of rc.covered) covered.add(k); } catch (e) { if (e instanceof Stop) throw e; R.router = R.router || {}; R.router.err = safeErr(e); } }
    // (V4.862) الراوتر لقى مسارات بس ناقصه الأساسيات (#29: لقى المدفوعات بس) ⇒ ندوس على القايمة الحقيقية برضه (زي قارئ الأرصدة: «ملخص الحساب»)
    const needKeys = ['acct_details', 'tr_internal', 'tr_external', 'statement'];
    if ((!R.router || !R.router.found || needKeys.some((k) => !covered.has(k))) && env.BM_NO_MENU !== '1') {
      const mr = await discoverMenu(180000); for (const [k, v] of mr) if (!routes.has(k)) routes.set(k, v);
      R.menu_reason = (!R.router || !R.router.found) ? 'no-router' : 'missing:' + needKeys.filter((k) => !covered.has(k)).join(',');
    }
    links = links.concat([...routes.values()].map((r) => r.path).filter(Boolean));
    // قراءة تانية للكود بعد ما التطبيق حمّل chunks الميزات ⇒ عناوين ومسارات أكتر
    if (covered.size && env.BM_NO_SOURCE !== '1') { try { await harvestSource(30000, 'post'); } catch { /* */ } }
  }
  const byMenu = (key) => { const d = MENU_DEFS.find((m) => m[0] === key); if (!d) return null; for (const [, r] of routes) if (d[1].test(r.t) && r.path) return r.path; return null; };
  const cfgPages = Array.isArray(cfg.pages) ? cfg.pages.filter((p) => p && typeof p.key === 'string' && typeof p.path === 'string' && /^[/#]/.test(p.path)) : [];
  const list = [];
  for (const [key, label, re] of PAGE_DEFS) {
    const c = cfgPages.find((p) => p.key === key);
    if (c) { list.push({ key, label, path: c.path, src: 'cfg' }); continue; }
    if (covered.has(key)) continue;   // اتفتحت بالراوتر خلاص ⇒ مش هنعيدها
    const l = links.find((h) => re.test(h)) || byMenu(key); list.push(l ? { key, label, path: l, src: links.includes(l) && !routes.size ? 'link' : 'menu' } : { key, label, path: null, src: 'none' });
  }
  // مسارات اتلقت (قايمة/كود) ومش في القايمة الثابتة ⇒ نضيفها برضه (قراءة بس، نفس الحارس)
  for (const [route, r] of routes) if (!R.pages.some((p) => p.label === r.t) && !list.some((p) => p.path === r.path) && list.length < 25) list.push({ key: 'm:' + route.slice(0, 40), label: r.t, path: r.path, src: 'menu' });
  for (const c of cfgPages) if (!PAGE_DEFS.some((d) => d[0] === c.key)) list.push({ key: c.key, label: c.key, path: c.path, src: 'cfg' });
  if (env.BM_TEST_THROW === 'explore') throw new Error('test-throw');   // للاختبار المحلي بس: خطأ بعد الدخول ⇒ لازم الخروج يتنادى
  for (const pg of list.slice(0, 25)) {
    if (pg.key === 'statement') continue;
    if (!pg.path || NAV_DENY.test(pg.path.replace(/(history|pending|list)/gi, ''))) { R.pages.push({ key: pg.key, label: pg.label, src: pg.src, st: pg.path ? 'denied' : 'no-path' }); continue; }
    await visit(pg);
    await calm();
  }
  let sp = list.find((p) => p.key === 'statement' && p.path);
  if (!sp) for (const [, r] of routes) if (r.path && /^(account )?statements?( request)?$|كشف حساب|طلب كشف|كشوف/i.test(r.t)) { sp = { key: 'statement', label: 'statement', path: r.path }; break; }
  R.statement = sp ? await statementTest(sp, tmp) : { st: 'no-page' };
}

async function doLogout() {
  if (!ORIGIN) return;
  R.logout.called = true; const t0 = Date.now(); const prev = curPage; curPage = 'logout';
  const url = ORIGIN + API_PREFIX + L.LOGOUT_PATH, hdr = { ...AUTH_HDR, 'Content-Type': 'application/json', Accept: 'application/json' };
  if (AUTH_SENT && page && !page.isClosed()) {
    try {
      const lw = page.waitForResponse((rs) => { try { return rs.request().method() !== 'GET' && /logout|log-out|signout|sign-out/i.test(new URL(rs.url()).pathname); } catch { return false; } }, { timeout: 12000 }).catch(() => null);
      const LO = /^\s*(log ?out|sign ?out|تسجيل الخروج|خروج)\s*$/i;
      const BYATTR = '[class*="logout" i], [id*="logout" i], a[href*="logout" i], [routerlink*="logout" i], [aria-label*="logout" i], [title*="logout" i], [aria-label*="خروج"], [title*="خروج"], img[alt*="logout" i], [class*="signout" i], [class*="sign-out" i]';
      let b = page.locator('button, a, [role="menuitem"], [role="button"], li, span').filter({ hasText: LO }).or(page.locator(BYATTR));
      if (!(await b.first().isVisible().catch(() => false))) {   // غالباً جوه قايمة المستخدم
        const m = await firstVisible(['[aria-label*="user" i]', '[aria-label*="profile" i]', '[class*="user-menu" i]', '[class*="profile" i]', '[class*="avatar" i]', '[class*="user-info" i]']);
        if (m) { await m.click({ timeout: 4000 }).catch(() => {}); await sleep(800); }
        b = page.locator('button, a, [role="menuitem"], [role="button"], li, span').filter({ hasText: LO }).or(page.locator(BYATTR));
      }
      if (await b.first().isVisible().catch(() => false)) {
        R.logout.ui = true; await b.first().click({ timeout: 5000 }).catch(() => {});
        await sleep(1200); const c = await firstVisible(['button:has-text("Yes")', 'button:has-text("نعم")', 'button:has-text("OK")', 'button:has-text("موافق")', 'button:has-text("تأكيد")', 'button:has-text("Confirm")']);
        if (c) await c.click({ timeout: 4000 }).catch(() => {});
        const r = await lw; if (r) { R.logout.ui_http = r.status(); R.logout.ui_path = L.maskPath(new URL(r.url()).pathname); }
      } else R.logout.ui = false;
    } catch (e) { R.logout.ui_err = safeErr(e); }
  }
  if (!(R.logout.ui_http >= 200 && R.logout.ui_http < 300)) {
    // مسارات الخروج المحتملة (كلها جوه قاعدة logout في الحارس) — نقف عند أول رد مقبول (< 400)
    const cands = [url, ...['logout', 'log-out', 'signout', 'sign-out'].map((x) => ORIGIN + API_PREFIX + '/api/corporate/authentication/' + x), ORIGIN + API_PREFIX + '/api/corporate/logout'];
    R.logout.tried = [];
    for (const u of cands) {
      let st = 0;
      try {
        if (ctx) { const r = await ctx.request.post(u, { headers: hdr, data: '{}', timeout: 15000, failOnStatusCode: false, maxRedirects: 0 }); st = r.status(); await r.dispose(); }
        else { const r = await fetch(u, { method: 'POST', headers: hdr, body: '{}', redirect: 'manual' }); st = r.status; }
      } catch (e) { st = 0; R.logout.err = safeErr(e); }
      R.logout.http = st; R.logout.tried.push(L.maskPath(new URL(u).pathname) + ':' + st);
      if (st > 0 && st < 400) { R.logout.path = L.maskPath(new URL(u).pathname); break; }
    }
  }
  if (VERIFY && ctx && LOGGED_IN) {
    try {
      const v = await ctx.request.get(VERIFY.url, { headers: { ...AUTH_HDR, Accept: 'application/json' }, timeout: 15000, failOnStatusCode: false, maxRedirects: 0 });
      const s = v.status(); R.logout.verify_http = s;
      if (s === 401 || s === 403 || (s >= 300 && s < 400)) R.logout.verified = 'yes';
      else { let j = null; try { j = await v.json(); } catch { /* */ } R.logout.verified = j !== null && L.respSig(j) === VERIFY.sig ? 'no' : 'unknown'; }
      await v.dispose();
    } catch (e) { R.logout.verified = 'unknown'; R.logout.verify_err = safeErr(e); }
  } else if (LOGGED_IN && page && !page.isClosed()) {
    // مفيش GET ببيانات نتأكد بيه ⇒ نعيد تحميل الصفحة: لو رجعت لصفحة الدخول أو أي رد اترفض (401/403) ⇒ الجلسة اترفضت
    let rej = false; const h = (rs) => { if (sameOrigin(rs.url()) && (rs.status() === 401 || rs.status() === 403)) rej = true; };
    try {
      page.on('response', h);
      await page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 });
      await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
      await sleep(1500);
      R.logout.verified = rej || (await isLoginPage()) ? 'yes' : 'unknown'; R.logout.verify_by = 'reload';
    } catch (e) { R.logout.verified = 'unknown'; R.logout.verify_err = safeErr(e); }
    finally { page.off('response', h); }
  } else R.logout.verified = LOGGED_IN ? 'unknown' : 'n/a';
  R.logout.ms = Date.now() - t0; curPage = prev;
  log('logout http=' + R.logout.http + ' verified=' + R.logout.verified);
}

function buildReport() {
  for (const g of GUARD.values()) R.guard[g.kind === 'blocked' ? 'blocked' : 'allowed'].push({ m: g.m, p: g.p, rule: g.rule, page: g.page, n: g.n });
  R.apis = [...API.values()].map((a) => {
    const sigs = new Set(a.sigs.values());
    return { ep: a.ep, m: a.m, path: a.path, pages: [...a.pages], calls: a.calls, http: [...a.http].sort(), params: [...a.params].sort(), body_fields: [...a.body].sort(),
      filter: a.sigs.size < 2 ? 'ما اتجربش' : sigs.size > 1 ? 'يتغير' : 'ثابت', tree: L.nodeOut(a.tree) };
  });
  delete R.login._authBody;
  R.ms = Date.now() - T0;
  // حارس التسريب: أي قيمة شافها السكربت (ردود البنك + بيانات الدخول + هيدرات الجلسة) بتتشال من أي نص في التقرير
  const bad = new Set([...SEEN, ...SECRETS]);
  for (const k of KEYS) bad.delete(k);
  for (const l of PAGE_LABELS) bad.delete(l);
  // (V4.921) نصوص الواجهة اللي اتقرت من النماذج (عناوين/أزرار/خطوات/أسماء بنوك/عملات/حالات) — بعد فحص إنها مش شكل بيانات شخصية
  if (FORMS.on) for (const x of FORMS.safe) bad.delete(x);
  for (const v of Object.values(AUTH_HDR)) { bad.add(v); bad.add(String(v).replace(/^Bearer\s+/i, '')); }
  // حقول ثابتة من السكربت نفسه (مش من البنك) بتتشال قبل الفحص وترجع زي ما هي — مثلاً «inquiry» اتشافت في جسم طلب الدخول
  const keep = { kind: R.kind, host: R.host, lst: R.login.st, lut: R.login.utype, lo: { ...R.logout }, sst: R.statement && { st: R.statement.st, format: R.statement.format, ext: R.statement.ext } };
  const tmp = { ...R, kind: '', host: '', login: { ...R.login, st: '', utype: '' }, logout: { err: R.logout.err, verify_err: R.logout.verify_err },
    statement: R.statement && { ...R.statement, st: '', format: '', ext: '' } };
  const { out, n } = L.scrubDeep(tmp, bad);
  out.kind = keep.kind; out.host = keep.host; if (R.mode) out.mode = R.mode; out.login.st = keep.lst; out.login.utype = keep.lut;
  out.logout = { ...keep.lo, err: out.logout.err, verify_err: out.logout.verify_err };
  if (keep.sst) Object.assign(out.statement, keep.sst);
  out.leak_fixed = n; out.at = new Date(T0).toISOString();
  if (FORMS.on) trimForms(out, 60000);
  // حد القاعدة ~200KB: لو أكبر ⇒ أكبر شجر الحقول بتتشال الأول (اسم الـAPI والصفحات بيفضلوا)
  const size = () => JSON.stringify(out).length;
  if (size() > 190000) {
    const byLen = out.apis.map((a, i) => [i, JSON.stringify(a.tree || '').length]).sort((x, y) => y[1] - x[1]);
    for (const [i] of byLen) { if (size() <= 190000) break; out.apis[i].tree = { t: '…', cut: true }; out.trimmed = (out.trimmed || 0) + 1; }
    if (size() > 190000) { out.apis = out.apis.slice(0, 40); out.trimmed = (out.trimmed || 0) + 1; }
  }
  return out;
}
function summary(st, stop) {
  const ok = R.pages.filter((p) => p.st === 'ok').length, bl = R.guard.blocked.reduce((s, g) => s + g.n, 0);
  const lg = R.login.st === 'ok' ? 'دخل ✓' : 'الدخول: ' + (stop || R.login.st);
  const lo = R.logout.verified === 'yes' ? 'خرج ✓' : R.logout.verified === 'no' ? 'الخروج ما اتأكدش ✗' : 'خرج (' + (R.logout.http || 0) + ')';
  const fm = R.forms ? R.forms.filter((f) => f.st === 'ok') : null;
  const fl = fm ? 'نماذج التحويل/المستفيدين: ' + fm.length + ' صفحة · ' + fm.reduce((s, f) => s + (f.fields || []).length + (f.dds || []).length, 0) + ' خانة · ' + fm.filter((f) => (f.tables || []).length).length + ' قايمة' : '';
  return [lg, R.kind === 'explore' && !fm ? ok + ' صفحة · ' + R.apis.length + ' API' : '', fl, fm ? R.apis.length + ' API' : '', R.statement ? 'الكشف: ' + R.statement.st : '', bl ? bl + ' طلب اتمنع' : '', lo, st !== 'ok' && stop ? 'وقف: ' + stop : ''].filter(Boolean).join(' · ');
}

async function main() {
  if (!SB_URL || !SB_KEY || !(JOB_ID > 0)) { log('missing env'); return 2; }
  const cl = await rpc('bm_job_claim', { p_id: JOB_ID, p_run: String(env.GITHUB_RUN_ID || 'local') });
  if (!cl.ok || !cl.data || cl.data.ok !== true) { log('claim refused: ' + String((cl.data && (cl.data.err || cl.data.code)) || cl.status).slice(0, 40)); return 0; }
  const cfg = cl.data; R.kind = cfg.kind;
  FORMS.on = cfg.kind === 'explore' && (cfg.forms === true || env.BM_FORMS === '1');   // (V4.921) وضع النماذج — اختياري
  if (FORMS.on) R.mode = 'forms';
  let base = null; try { base = new URL(cfg.base); } catch { /* */ }
  const local = base && DRY && ['127.0.0.1', 'localhost'].includes(base.hostname) && base.protocol === 'http:';
  if (!base || !(base.protocol === 'https:' || local)) { await rpc('bm_job_finish', { p_id: JOB_ID, p_st: 'failed', p_stop: 'bad-base', p_sum: 'رابط صفحة الدخول غير صالح', p_report: null }); return 1; }
  ORIGIN = base.origin; R.host = base.host;
  const cr = await rpc('bm_cred', { p_id: JOB_ID });
  if (!cr.ok || !cr.data || cr.data.ok !== true) { ORIGIN = ''; await rpc('bm_job_finish', { p_id: JOB_ID, p_st: 'failed', p_stop: 'no-cred', p_sum: 'بيانات الدخول مش متاحة (' + String((cr.data && cr.data.err) || cr.status).slice(0, 20) + ')', p_report: null }); return 1; }
  const user = String(cr.data.user || ''), pw = String(cr.data.pw || ''); cr.data = null;
  addSecret(user); addSecret(pw);
  const LIMIT = (cfg.kind === 'login' ? 4 : 12) * 60e3;
  const wd = setTimeout(() => { timedOut = true; log('timeout'); try { page && page.close(); } catch { /* */ } }, LIMIT);
  const hard = setTimeout(() => { log('hard timeout'); process.exit(3); }, LIMIT + 120e3);
  const onSig = () => { timedOut = true; try { page && page.close(); } catch { /* */ } };
  process.on('SIGTERM', onSig); process.on('SIGINT', onSig);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bm-'));
  let st = 'ok', stop = '';
  try {
    const { chromium } = require(env.PW_MODULE || 'playwright');
    browser = await chromium.launch({ headless: true });
    ctx = await browser.newContext({ acceptDownloads: true, locale: 'ar-EG', viewport: { width: 1366, height: 900 }, serviceWorkers: 'block' });
    ctx.setDefaultTimeout(30000);
    await ctx.route('**/*', guardRoute);
    page = await ctx.newPage();
    page.on('request', onRequest); page.on('response', onResponse);
    await doLogin(base, user, pw, cfg.utype);
    if (cfg.kind === 'explore') await explore(cfg, tmp);
  } catch (e) {
    await settle().catch(() => {});
    if (e instanceof Stop) { st = 'stopped'; stop = e.reason; R.stop = { reason: e.reason, detail: String(e.detail || '').slice(0, 60), page: curPage }; if (R.login.st === 'not-run') R.login.st = e.reason; }
    else { st = 'failed'; stop = timedOut ? 'timeout' : 'error'; R.stop = { reason: stop, detail: safeErr(e), page: curPage }; if (R.login.st === 'not-run') R.login.st = 'error'; }
    log('stop: ' + stop);
  } finally {
    await doLogout();   // دايماً — حتى بعد خطأ أو وقوف
    try { if (browser) await browser.close(); } catch { /* */ }
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* */ }
    clearTimeout(wd);
  }
  if (st === 'ok' && R.logout.verified === 'no') { st = 'failed'; stop = 'logout_unverified'; }
  const rep = buildReport();
  const f = await rpc('bm_job_finish', { p_id: JOB_ID, p_st: st, p_stop: stop, p_sum: summary(st, stop), p_report: rep });
  clearTimeout(hard);
  log('finish ' + st + (stop ? ' (' + stop + ')' : '') + ' saved=' + !!(f.data && f.data.ok) + ' leak_fixed=' + rep.leak_fixed);
  return st === 'ok' ? 0 : 1;
}

main().then((c) => process.exit(c), (e) => { log('fatal ' + safeErr(e)); process.exit(1); });
