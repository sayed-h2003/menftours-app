// بنك مصر — قارئ الأرصدة (دفعة 1، جدول bm_accounts/bm_balances عبر 614). «قراءة فقط» بمستخدم «استعلام».
//  بيتشغّل من workflow مجدول (bank-balance.yml) — مفيش مدخلات: السكربت نفسه بينادي bm_balance_job_start (ببوابات القاعدة)
//  اللي بتعمل المهمة وترجّع بيانات الدخول (service_role، masked)، أو ترفض (برّه ساعات العمل/مفتاح مقفول/مهمة شغّالة…) ⇒ خروج نظيف.
//  الخطوات: job_start ⇒ Chromium headless عادي ⇒ دخول (reCAPTCHA غير مرئية بيولّدها موقع البنك نفسه؛ أي تحدٍّ ظاهر/OTP ⇒ وقوف بلا إعادة)
//   ⇒ GET account/debit-account-summary/:cif + POST account/account-details لكل حساب (للعلق/تحت التسوية) ⇒ bm_balance_store
//   ⇒ خروج صريح + تأكيد ⇒ bm_job_finish (تقرير من غير أي قيمة).
//  الأمان: الحارس (lib.guard) GET + قائمة POST مسموحة بس؛ الأرصدة بتروح لـbm_balance_store (جدول محمي) — مش للـstdout ولا التقرير.
//   أي قيمة شافها السكربت (أرقام حسابات/أسماء/IBAN/cif/توكن) بتتعمل addSecret ⇒ تتشال من أي مخرجات.
//  (V4.896 · 676) الاستثناء الوحيد للكتابة: طلب كشف الحساب (stmtAuto) — POST واحد لمسار واحد وقت ما الخطوة تسلّح الحارس بس، بقرار المالك الصريح 16/12.
//  اختبار محلي: tools/bm/bm_balance_dryrun.mjs (بنك + قاعدة وهميين) — BM_DRY=1 بيسمح بـ http://127.0.0.1 بس.
import { createRequire } from 'node:module';
import net from 'node:net'; import dns from 'node:dns/promises'; import tls from 'node:tls'; import https from 'node:https';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import * as L from './lib.mjs';
import * as BF from './bal_fast.mjs';   // (V4.962) ⚡ تسريع: انتظار بشرط + مراحل حية + توقيت

const env = process.env;
const require = createRequire(import.meta.url);
const SB_URL = (env.SB_URL || '').replace(/\/+$/, ''), SB_KEY = env.SB_KEY || '';
const DRY = env.BM_DRY === '1';
const T0 = Date.now();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const calm = (a = 1800, b = 1200) => sleep(a + Math.floor(Math.random() * b));
// (V4.962 · bnkspeed962) ⚡ FAST: كل انتظار ثابت/networkidle بقى له شرط حقيقي (العنصر/الرد المطلوب ظهر) وبنفس الحد الأقصى القديم — الشرط ما اتحققش ⇒ نفس السلوك القديم.
//  مراحل حية: setStep ⇒ bm_job_alive(p_id, p_step) (القاعدة 855؛ القديمة ⇒ رجوع تلقائي من غير step) ⇒ الشاشة تعرض «دخول البنك ✓ · قراءة الأرصدة…».
//  توقيت المراحل في report.tm + «⏱ N ث» في الملخص. الإيقاف: BM_BAL_FAST=0 (الكل) · BM_BAL_STEP=0 (المراحل الحية بس) · BM_BAL_QUICK=0 (النطاق السريع ⇒ مزامنة عادية).
const FAST = BF.fastOn(env);
const TM = []; let CUR_STEP = '', STEP_RPC = env.BM_BAL_STEP !== '0', JOB_ID = 0, QUICK = false;
const until = (fn, cap, every) => BF.until(fn, cap, every, FAST, sleep);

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
// (bmfix 22/12) النتيجة النهائية (bm_job_finish): 3 محاولات مع انتظار متزايد لو 5xx/521 أو انقطاع شبكة — مهمة ناجحة ما تتسجّلش «stale» بسبب عطل عابر. 4xx ما بيتعادش.
async function rpcR(fn, body, tries = 3) {
  let last = null;
  for (let i = 0; i < tries; i++) {
    try { last = await rpc(fn, body); if (last.status < 500) return last; log('rpc ' + fn + ' http ' + last.status + ' (try ' + (i + 1) + ')'); }
    catch (e) { last = { ok: false, status: 0, data: null, err: safeErr(e) }; log('rpc ' + fn + ' net-error (try ' + (i + 1) + ')'); }
    if (i < tries - 1) await sleep(2000 * (i + 1) + Math.floor(Math.random() * 1000));
  }
  return last;
}

// (V4.962) نبضة المهمة (كل ~10 ث) + المرحلة الحالية لو اتغيّرت — القاعدة القديمة (بم_job_alive(bigint) بس) بترجّع 404/PGRST202 ⇒ نرجع للنداء القديم مرة واحدة
async function pingAlive() {
  const body = { p_id: JOB_ID }; if (FAST && STEP_RPC && CUR_STEP) body.p_step = CUR_STEP;
  let a = await rpc('bm_job_alive', body);
  if (body.p_step && !a.ok && (a.status === 404 || a.status === 400 || (a.data && /PGRST2|42883/.test(String(a.data.code || ''))))) { STEP_RPC = false; log('step rpc unsupported — old alive'); a = await rpc('bm_job_alive', { p_id: JOB_ID }); }
  return a;
}
function setStep(k) { const st = BF.safeStep(k); if (!st) return; TM.push([st, Date.now()]); if (!FAST) return; CUR_STEP = st; if (JOB_ID > 0 && STEP_RPC) pingAlive().catch(() => {}); }

// ===== الحالة =====
let ORIGIN = '', API_PREFIX = '', CIF = '', curPage = 'start';
let ctx = null, page = null, browser = null, timedOut = false, LOGGED_IN = false, AUTH_SENT = false;
let NOT_REACHED = false;   // (V4.994) صفحة دخول البنك ما فتحتش
let BYPASS = '', LITE = false, SCOPE = '';   // (V4.914) قيمة رأس bypass-logout زي ما البوابة بتبعته في الدخول (بيتبعت في الخروج) · الوضع الخفيف للمزامنة المجدولة
let USER_STOP = false, LAST_URL = '';   // (V4.878 · 639) «⏹ إيقاف المزامنة» من الشاشة ⇒ نوقف الخطوة الحالية بسرعة، والخروج من البنك بيحصل دايماً
const AUTH_HDR = {};          // authorization + رؤوس الجلسة (ذاكرة بس)
const PROTO = {};             // قالب رؤوس من نداء محمي حقيقي (x-form-id/x-locale/…) — محتفظ بيه للتشخيص (مش بنبني نداء أرصدة بإيدينا)
const OBS = { summary: null, summaryEp: '', keys: [], details: new Map(), dseq: 0, dfail: 0, dlast: null, dnet: null };   // ردود الأرصدة اللي تطبيق البنك نفسه بيعملها — بنلاقطها (قراءة فقط) بدل ما نبني الطلب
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
  // (676) طلب كشف الحساب: مسموح بس لما stmtAuto يسلّح الحارس (مسار واحد، مرة واحدة) — غير كده ممنوع ومسجّل زي أي كتابة
  if ((g.ok && g.rule === 'statement-request') || (!g.ok && ['not-allowed', 'deny-word'].includes(g.rule) && STMT.learned && STMT.armed)) {
    if (stmtGuard(m, u)) { guardBump('allowed', m, u, 'stmt-post'); return route.continue(); }
    if (guardBump('blocked', m, u, 'stmt-not-armed')) log('BLOCK ' + m + ' ' + L.maskUrlForLog(u) + ' (stmt-not-armed)');
    return route.abort('blockedbyclient');
  }
  // (V4.898) قائمة الجرس مفتوحة ⇒ أي طلب غير GET بيتمنع حتى لو في القائمة المسموحة (ما عدا تجديد الجلسة) — فتح القائمة ما يغيّرش أي حاجة في البنك
  //  (زي «اتشافت»/«مقروءة» — seenFlag/readFlag في رد الإشعارات). الإيقاف: BM_BELL_STRICT=0
  if (BELL.open && !['GET', 'HEAD', 'OPTIONS'].includes(String(m).toUpperCase()) && env.BM_BELL_STRICT !== '0' && !(g.ok && g.rule === 'refresh')) {
    bellNg(m, u, 'blocked', g.ok ? 'bell-open:' + g.rule : g.rule);
    if (guardBump('blocked', m, u, 'bell-open')) log('BLOCK ' + m + ' ' + L.maskUrlForLog(u) + ' (bell-open)');
    return route.abort('blockedbyclient');
  }
  if (BELL.open && !['GET', 'HEAD', 'OPTIONS'].includes(String(m).toUpperCase())) bellNg(m, u, g.ok ? 'allowed' : 'blocked', g.rule);
  // (V4.898) حركات البطاقات (POST استعلام) مسموحة بس جوه خطوة البطاقات — الإيقاف: BM_CARDS_POST=0 (يمنعها خالص)
  if (g.ok && g.rule === 'card-transactions' && (!CARDS.run || env.BM_CARDS_POST === '0')) {
    if (R && R.cards && !CARDS.run) R.cards.page_late = (R.cards.page_late || 0) + 1;   // (V4.918) طلب الصفحة وصل بعد خطوة البطاقات — للتقرير بس
    if (guardBump('blocked', m, u, 'cards-not-running')) log('BLOCK ' + m + ' ' + L.maskUrlForLog(u) + ' (cards-not-running)');
    return route.abort('blockedbyclient');
  }
  if (g.ok) { if (g.rule !== 'read') guardBump('allowed', m, u, g.rule); return route.continue(); }
  if (guardBump('blocked', m, u, g.rule)) log('BLOCK ' + m + ' ' + L.maskUrlForLog(u) + ' (' + g.rule + ')');
  return route.abort('blockedbyclient');
}
// حارس نداءاتنا المباشرة (ctx.request مش بيمرّ على route) — بنتأكد قبل أي نداء
function assertAllowed(method, url) { const g = L.guard(method, url, ORIGIN); if (g.ok && g.rule === 'statement-request') throw new Stop('guard', method + ' ' + L.maskUrlForLog(url) + ' stmt-direct'); /* (676) طلب الكشف بالضغط المسلّح بس — ممنوع من النداءات المباشرة */ if (!g.ok) throw new Stop('guard', method + ' ' + L.maskUrlForLog(url) + ' ' + g.rule); return g; }

// ===== التقاط الجلسة + الـcif =====
const PROTO_KEEP = /^(authorization|x-form-id|x-form-r|x-locale|transactiontype|bm_queuable_header_key|queuable|channelid|x-channel|x-channel-id|x-app-version|accept|content-type)$/i;
function onRequest(rq) {
  const u = rq.url(); if (!sameOrigin(u)) return;
  let p = ''; try { p = new URL(u).pathname; } catch { /* */ }
  const h = rq.headers();
  if (L.isLoginPath(p) && rq.method() === 'POST') { AUTH_SENT = true; API_PREFIX = L.loginPrefix(p); if (h['bypass-logout'] != null && h['bypass-logout'] !== '') BYPASS = String(h['bypass-logout']).slice(0, 40); }
  if (BELL.open && rq.method() !== 'GET') BELL.nonget++;   // (668) القائمة مفتوحة ⇒ أي محاولة كتابة بتتعدّ (والحارس بيمنعها)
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
    if (PH.net && /\/api\//i.test(p)) { const k = resp.request().method() + ' ' + L.maskPath(p) + ':' + resp.status(); if (!PH.net.includes(k) && PH.net.length < 40) PH.net.push(k); }   // (V4.898) تشخيص البطاقات/الكشف: المسارات المقنّعة + الكود بس
    if (resp.status() === 429 && /account-?details/i.test(p)) OBS.dfail++;   // (922) رفض صريح ⇒ ما نستناش 10 ث على الفاضي (المحاولة التانية بمهلتها زي ما هي)
    if (OBS.dnet && OBS.dnet.length < 30 && /\/api\/corporate\//i.test(p)) OBS.dnet.push(resp.request().method() + ' ' + L.maskPath(p) + ':' + resp.status());
    // التقاط قائمة الأرصدة اللي تطبيق البنك نفسه بيعملها — بالشكل، من غير ما نبني أو نتخمّن مسار (قراءة فقط)
    if (okStatus && /\/api\/corporate\//i.test(p) && !L.isLoginPath(p)) {
      let b = null; try { b = await resp.json(); } catch { b = null; }
      if (b) {
        const arr = looksAccountList(b);
        if (TXNAV.on && /transfer/i.test(p) && resp.request().method() === 'GET') txNavSeen(p, u, b);
        if (DASH.on) dashSeen(p, b);
        if (CARDS.run && /card/i.test(p) && (resp.request().method() === 'GET' || (resp.request().method() === 'POST' && L.guard('POST', u, ORIGIN).rule === 'card-transactions'))) cardsSeen(p, u, b, resp.request().method() === 'POST');
        if (CARDS.run && resp.request().method() === 'POST' && !CARDS.pageBody && L.guard('POST', u, ORIGIN).rule === 'card-transactions') { try { const pd = resp.request().postDataJSON(); if (pd && typeof pd === 'object' && !Array.isArray(pd)) CARDS.pageBody = pd; } catch { /* */ } }   // (V4.916) طلب البوابة نفسها ⇒ نعيده بفترة أطول (في الذاكرة بس)   // (V4.898) + رد POST استعلام الحركات
        if (STMT.run && /statement|report/i.test(p) && resp.request().method() === 'GET') { stmtLearnJson(p, b); stmtSeen(p, u, b); }   // (676) قائمة طلبات الكشف — رد التطبيق نفسه   // (V4.896 · 672) حركات البطاقات — رد التطبيق نفسه
        if (BELL.on && resp.request().method() === 'GET' && /notif/i.test(p) && !/count/i.test(p)) bellSeen(p, b, u);   // (668) إشعارات الجرس — رد التطبيق نفسه   // (V4.896) أسماء حقول ردود اللوحة بس
        if (arr) { if (!DASH.iter) { OBS.summary = arr; OBS.summaryEp = L.maskPath(p); OBS.keys = Object.keys(arr.find((x) => x && typeof x === 'object') || {}); } }   // (V4.896) وقت تقليب عملة اللوحة: القائمة المفلترة بالعملة ما تغطّيش على الملخّص
        else if (/account-?details/i.test(p)) { const d = b.account || b.data || b; const an = String(d.accountNumber || d.accountNo || '').trim(); if (an) OBS.details.set(an, d); OBS.dseq++; OBS.dlast = { an, d }; }
      }
      return;
    }
    if (STMT.on && SRULE.on && okStatus && !/\/api\//i.test(p) && /(i18n|locale|lang)[^?]*\.json$/i.test(p) && resp.request().method() === 'GET') { try { stmtLearnJson(p, await resp.json()); } catch { /* */ } return; }   // (V4.987) ملف ترجمة الموقع اللي الصفحة حمّلته ⇒ جمل قواعد الكشف
    if (!L.isLoginPath(p)) return;
    let body = null; try { body = await resp.json(); } catch { return; }
    if (!body || typeof body !== 'object') return;
    R.login._authBody = otpFlag(body) ? 'otp' : 'plain';
    { const am = authMsg(body); if (am) R.login.auth_msg = am; R.login.auth_keys = Object.keys(body).filter((k) => /^[A-Za-z_][A-Za-z0-9_]{0,30}$/.test(k) && !/token|secret|pass|cif|session/i.test(k)).slice(0, 12); }   // (bmfix 22/12 ب) رسالة الرد + أسماء الحقول بس
    for (const t of findTokens(body)) addSecret(t);
    if (!CIF) { const c = findCif(body); if (c) { CIF = c; addSecret(c); } }
  })().catch(() => {});
}
function findTokens(v, d = 0) { const o = []; if (!v || typeof v !== 'object' || d > 4) return o; for (const k of Object.keys(v)) { const x = v[k]; if (typeof x === 'string' && x.length >= 16 && /token|jwt|session|access|refresh|bearer/i.test(k)) o.push(x); else if (x && typeof x === 'object') o.push(...findTokens(x, d + 1)); } return o; }
const YES = (x) => x === true || /^(true|y|yes|1|required)$/i.test(String(x));
// (bmfix 22/12 ب) رسالة/حالة رد الدخول (نص قصير من غير أرقام طويلة) — زي bank_transfer.mjs
function authMsg(b) { for (const k of ['message', 'status', 'statusMessage', 'errorMessage', 'error', 'description', 'msg']) { const v = b && b[k]; if (typeof v === 'string' && v.trim() && v.length <= 160 && !/\d{4,}/.test(v)) return v.replace(/\s+/g, ' ').trim().slice(0, 100); } return ''; }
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
// (V4.994) موقع البنك ما فتحش ⇒ فحص ≤ 6 ث يحدد المشكلة فين: اسم الموقع / الاتصال بسيرفر البنك / نت الجهاز نفسه. من غير أي بيانات دخول. النتيجة كود بس في report.net.v
function tcpTry(host, port) { return new Promise((res) => { const s = net.connect({ host, port }); const end = (v) => { clearTimeout(t); s.destroy(); res(v); }; const t = setTimeout(() => end('timeout'), 5000); s.once('connect', () => end('ok')); s.once('error', (e) => end(e && e.code === 'ECONNREFUSED' ? 'refused' : 'err')); }); }
// (V4.995) الاتصال اتفتح والصفحة ما ردّتش (29/12: tcp-ok + ERR_TIMED_OUT) ⇒ فين بالظبط: التشفير (TLS) ولا رد الصفحة (HTTP) — نفس عنوان صفحة الدخول، GET واحدة من غير أي بيانات
function tlsTry(host, port, o) { return new Promise((res) => { let s; const end = (v) => { clearTimeout(t); try { s.destroy(); } catch { /* */ } res(v); }, t = setTimeout(() => end('timeout'), 6000); try { s = tls.connect({ host, port, servername: host, ...(o || {}) }); } catch { return end('err'); } s.once('secureConnect', () => end('ok')); s.once('error', (e) => end(e && e.code === 'ECONNRESET' ? 'reset' : /CERT|SELF_SIGNED|ALTNAME/.test(String(e && e.code)) ? 'cert' : 'err')); }); }
function httpTry(base) { return new Promise((res) => { let q; const end = (v) => { clearTimeout(t); try { q.destroy(); } catch { /* */ } res(v); }, t = setTimeout(() => end('timeout'), 8000);
  try { q = https.request({ host: base.hostname, port: +base.port || 443, path: base.pathname || '/', method: 'GET', headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36', Accept: 'text/html' } }, (r) => end(String(r.statusCode || 0))); } catch { return end('err'); }
  q.once('error', (e) => end(e && e.code === 'ECONNRESET' ? 'reset' : 'err')); q.end(); }); }
async function netDeep(base, T = tlsTry, H = httpTry) {   // ⇒ tls-timeout · tls-reset · tls-cert · tls-err · http-timeout · http-reset · http-err · http-<كود>
  if (base.protocol !== 'https:') return 'tcp-ok'; const port = +base.port || 443, a = await T(base.hostname, port); if (a !== 'ok') return 'tls-' + a; const h = await H(base); return 'http-' + h; }
async function netDiag(base) {
  const port = +base.port || (base.protocol === 'http:' ? 80 : 443);
  const [d, b, c] = await Promise.all([dns.lookup(base.hostname).then(() => 'ok', () => 'err'), tcpTry(base.hostname, port), tcpTry(new URL(SB_URL).hostname, +new URL(SB_URL).port || (SB_URL.startsWith('http:') ? 80 : 443))]);
  const v = c !== 'ok' ? 'no-net' : d !== 'ok' ? 'dns' : b === 'timeout' ? 'tcp-timeout' : b === 'refused' ? 'tcp-refused' : b === 'err' ? 'tcp-err' : 'tcp-ok';
  if (v !== 'tcp-ok' || env.BM_NETDEEP === '0') return { v }; let d2 = 'tcp-ok'; try { d2 = await netDeep(base); } catch { /* */ }
  // (V4.997) التشفير ما كملش ⇒ محاولة برسالة تشفير قديمة وصغيرة (TLS 1.2): ok ⇒ المشكلة توافق تشفير وتتصلّح عندنا · timeout ⇒ الطرف التاني بيتجاهل الجهاز نفسه أياً كان الاتصال
  if (/^tls-(timeout|reset|err)$/.test(d2)) { let s2 = ''; try { s2 = await tlsTry(base.hostname, port, { maxVersion: 'TLSv1.2', ecdhCurve: 'prime256v1' }); } catch { s2 = 'err'; } return { v: d2, s: s2 }; }
  return { v: d2 };
}
async function doLogin(base, user, pw, utype) {
  curPage = 'login'; const t0 = Date.now();
  let r; try { r = await page.goto(base.href, { waitUntil: 'domcontentloaded', timeout: 45000 }); }
  catch (e) { NOT_REACHED = true; R.nr = 1; if (env.BM_NETDIAG !== '0') { try { R.net = await netDiag(base); } catch { /* */ } } throw e; }
  R.login.http = r ? r.status() : 0;
  if (FAST) await until(async () => !!(await vis(PW_SEL)) || !!(await firstVisible(USER_SELS)), 15000, 200); else await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});   // (V4.962) خانة الدخول ظهرت = الصفحة جاهزة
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
  await until(() => AUTH_SENT, 2500, 100);   // (bmfix 22/12) كان 4000 — رد الدخول بنستناه بـauthWait على أي حال · (V4.962) أول ما طلب الدخول يتبعت نكمّل
  if (!AUTH_SENT) { const btn = await firstVisible(['form button[type="submit"]', 'button[type="submit"]', 'input[type="submit"]']); if (btn) await btn.click({ timeout: 5000 }).catch(() => {}); }
  const ar = await authWait;
  if (!ar) { await checkGate('after-submit'); throw new Stop('unexpected', 'no-auth-response'); }
  R.login.auth_http = ar.status();
  // (V4.893) 5xx/429 من البنك = عطل عارض مش «كلمة مرور غلط» ⇒ وقوف عادي من غير إيقاف الحساب
  if (ar.status() >= 500 || ar.status() === 429) { R.login.page_msg = await pageMsg(); throw new Stop('unexpected', 'bank-http-' + ar.status()); }
  if (ar.status() >= 400) { await checkGate('after-submit'); R.login.page_msg = await pageMsg(); throw new Stop('login_failed', 'http-' + ar.status()); }
  if (R.login._authBody === 'otp') throw new Stop('otp', 'auth-response');
  LOGGED_IN = true; curPage = 'home';
  if (FAST) { await until(async () => (Array.isArray(OBS.summary) && OBS.summary.length > 0) || !(await isLoginPage()), 20000, 250); await sleep(300); }   // (V4.962) سبنا صفحة الدخول (أو الملخص وصل) = خلاص
  else { await page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {}); await calm(1000, 600); }   // (bmfix 22/12) كان calm(1500, 1000)
  await checkGate('after-login');
  // (bmfix 22/12 ب) الصفحة ممكن تفضل على نموذج الدخول لحظات بعد رد 200 ⇒ استنى لحد 8 ث قبل ما نحكم «still-on-login»، وسجّل رسالة البنك (من غير أرقام)
  for (let w = 0; w < 16 && (await isLoginPage()); w++) await sleep(500);
  if (await isLoginPage()) { R.login.page_msg = await pageMsg(); throw new Stop('login_failed', 'still-on-login'); }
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
const pick0 = (o, keys) => { for (const k of keys) if (o && o[k] != null && o[k] !== '') return o[k]; return null; };
// (938) أرصدة الريال/الدولار فاضية (null) من 13/12: الملخص بيرجّع قيمة Number() بيقراها 0 بس القاعدة (_bm_num) بترفضها (التقرير: rel '0' والمخزّن null)،
//  والتفاصيل (اللي فيها رقم سليم) بترجع 429 لتاني حساب كل مرة ⇒ نحوّل القيمة لرقم هنا (أسية/+/.5/مسافات) قبل الإرسال · الإيقاف BM_NUMFIX=0
const numN = (v) => { if (typeof v === 'number') return isFinite(v) ? v : null; if (typeof v !== 'string') return null; const s = v.replace(/[,\s\u00a0]/g, ''); if (!/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(s)) return null; const n = Number(s); return isFinite(n) ? (n === 0 ? 0 : n) : null; };
const pick = (o, keys) => { if (env.BM_NUMFIX === '0') return pick0(o, keys); for (const k of keys) { const n = o ? numN(o[k]) : null; if (n != null) return n; } return null; };
// شكل القيمة من غير أرقام (نوعها + الأرقام ⇒ #) — للتشخيص في التقرير بس
const vShape = (v) => v === null || v === undefined ? 'null' : typeof v === 'number' ? 'num' : typeof v === 'string' ? 's:' + v.replace(/\d+/g, '#').slice(0, 12) : Array.isArray(v) ? 'arr' : typeof v;
function noteValues(o) { if (!o || typeof o !== 'object') return; for (const k of Object.keys(o)) { const v = o[k]; if (v && typeof v === 'object') noteValues(v); else if (typeof v === 'string' && v.length >= 3 && /account|iban|name|cif|customer|holder|branch/i.test(k)) addSecret(v); } }

async function waitSummary(ms) { const t0 = Date.now(); while (Date.now() - t0 < ms && !timedOut) { if (Array.isArray(OBS.summary) && OBS.summary.length) return OBS.summary; await sleep(400); } return Array.isArray(OBS.summary) && OBS.summary.length ? OBS.summary : null; }
// نروح شاشة «ملخص الحساب» ← تبويب «حسابات» عشان تطبيق البنك هو اللي يجيب قائمة الأرصدة (بالـx-form-id الصح)، وإحنا نلاقط الرد
async function clickFirst(sels, timeout) { for (const s of sels) { const e = await vis(s); if (e) { try { await e.click({ timeout: timeout || 5000 }); return true; } catch { /* */ } } } return false; }
const ACCT_LINK_SELS = ['a:has-text("ملخص الحساب")', '[href*="account-summary" i]', '[href*="accountsummary" i]', '[routerlink*="account-summary" i]', 'a:has-text("Account Summary")', 'span:has-text("ملخص الحساب")'];
async function gotoAccounts() {
  // (V4.962) FAST: انتظار الدخول بيرجع أول ما نموذج الدخول يختفي — القائمة ممكن تكون لسه بتترسم ⇒ نستنى (≤ 8 ث · كل 250 مللي) لحد ما رابط الحسابات يظهر قبل الضغط
  if (FAST) await until(async () => !!(await firstVisible(ACCT_LINK_SELS)), 8000, 250);
  const nav = await clickFirst(ACCT_LINK_SELS, 6000);
  const gotList = () => Array.isArray(OBS.summary) && OBS.summary.length > 0;
  if (nav) { if (FAST) await until(gotList, 14000, 200); else { await page.waitForLoadState('networkidle', { timeout: 12000 }).catch(() => {}); await calm(1500, 1000); } }   // (V4.962) رد قائمة الأرصدة وصل = خلاص
  // تبويب «حسابات» (لو مش مفتوح افتراضياً)
  if (!gotList()) { await clickFirst(['[role="tab"]:has-text("حسابات")', 'a:has-text("حسابات")', 'button:has-text("حسابات")', 'li:has-text("حسابات")', 'a:has-text("Accounts")'], 4000); if (FAST) await until(gotList, 2500, 200); else await calm(1500, 1000); }
  return nav;
}
// (V4.874) «تحت التحصيل» مش في ملخص الحسابات — بيظهر في «تفاصيل الحساب» بس. بندوس على رقم كل حساب في شاشة الملخص
// عشان تطبيق البنك نفسه ينده account-details (POST مسموح في الحارس) ونلاقط الرد، وبعدين نرجع. ممنوع أي ضغطة بره صفحة الحسابات. الإيقاف: BM_DETAILS=0
async function openDetails(list) {
  const t0 = Date.now(), res = []; const home = page.url();
  OBS.dnet = [];
  const nr = [];   // (938) الحسابات اللي ردها ما وصلش (غالباً 429 — البنك بيحدّ النداءات ورا بعض) ⇒ محاولة تانية بعد مهلة
  const one = async (a, an) => {
    // (V4.877) بعد الرجوع الملخص بيترسم تاني ⇒ نستنى رقم الحساب نفسه يظهر (لحد 6 ث) بدل 1.5 ث — كان سبب محتمل لـ«nr» في الحساب التاني (الريال)
    let e = null;
    for (const q of [an, an.slice(-10), an.slice(-6)]) { if (!q || q.length < 6) continue; try { const l = page.getByText(q, { exact: false }).first(); if (await l.isVisible({ timeout: e === null && q === an ? 6000 : 1500 })) { e = l; break; } } catch { /* */ } }
    if (!e) return 'nf';
    const s0 = OBS.dseq, f0 = OBS.dfail; OBS.dnet.push('#' + res.length);
    try { await e.click({ timeout: 4000 }); } catch { return 'nc'; }
    for (let k = 0; k < 40 && !OBS.details.has(an) && OBS.dseq === s0 && OBS.dfail === f0; k++) await sleep(250);
    let r;
    // رد التفاصيل وصل بس رقم الحساب فيه بشكل مختلف (أصفار/IBAN/حقل تاني) ⇒ نربطه بالحساب اللي دوسنا عليه ونسجّل أسماء الحقول بس
    if (!OBS.details.has(an) && OBS.dseq > s0 && OBS.dlast && OBS.dlast.d && typeof OBS.dlast.d === 'object') {
      OBS.details.set(an, OBS.dlast.d); r = 'ok~'; (R.read.dmis = R.read.dmis || []).push({ got: OBS.dlast.an ? 'an:' + (OBS.dlast.an.length) : 'none', keys: Object.keys(OBS.dlast.d).slice(0, 40) });
    } else r = OBS.details.has(an) ? 'ok' : 'nr';
    if (page.url() !== home) { try { await page.goBack({ waitUntil: 'domcontentloaded', timeout: 12000 }); } catch { try { await page.goto(home, { waitUntil: 'domcontentloaded', timeout: 15000 }); } catch { /* */ } } await sleep(800); }
    else { try { await page.keyboard.press('Escape'); } catch { /* */ } await sleep(400); }
    return r;
  };
  for (const a of list.slice(0, 12)) {
    if (timedOut || Date.now() - t0 > 75000) { res.push('time'); break; }
    const an = String(a.accountNumber || a.accountNo || '').trim(); if (!an) continue;
    if (OBS.details.has(an)) { res.push('had'); continue; }
    const u = page.url(); if (/transfer|payment|bill/i.test(u)) { res.push('nt'); break; }
    const r = await one(a, an); res.push(r); if (r === 'nr') nr.push([a, an, res.length - 1]);
  }
  if (nr.length && env.BM_DET_RETRY !== '0') {   // (938) مهلة 3 ث بين كل محاولة (لحد 3 حسابات · ≤ 25 ث زيادة)
    const t1 = Date.now(); R.read.dretry = [];
    for (const [a, an, idx] of nr.slice(0, 3)) {
      if (timedOut || Date.now() - t1 > 25000 || /transfer|payment|bill/i.test(page.url())) break;
      await sleep(Math.max(500, Number(env.BM_DET_RETRY_MS) || 3000));
      const r = await one(a, an); R.read.dretry.push(r); if (r === 'ok' || r === 'ok~') res[idx] = r + '2';
    }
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
  try { R.read.vshape = list.slice(0, 12).map((a) => vShape(a.totalBalance !== undefined ? a.totalBalance : a.balance)); } catch { /* */ }   // (938)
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

// ===== (V4.896 · 665) لوحة البنك الرئيسية (أول شاشة بعد الدخول — cust-eng/dashboard) =====
// المالك 16/12: البوابة بقت بتعرض لكل عملة كارت «إجمالي أرصدة الحسابات المتاحة» + «تحت التسوية» + «تحت التحصيل» + قائمة الحسابات بمبالغها.
// قراءة بس: بنقرا النص الظاهر (عربي أو إنجليزي، أرقام عربية/لاتيني، فواصل) وبنقلّب قايمة العملة (ضغط على القايمة واختياراتها بس — مفيش أي زرار تاني).
// أي فشل ⇒ تحذير في التقرير (R.dash) والقراءة القديمة (صفحة الحسابات) بتكمّل زي ما هي. القيم في الذاكرة بس ⇒ bm_balance_store
// (صف kind:'dash' لكل عملة + settle/dash_amt في صف الحساب لو هو الحساب الوحيد بالعملة دي). الإيقاف: BM_DASH=0 · p2.bm_settle (القاعدة بتتجاهل)
const DASH = { on: false, iter: false, cur: new Map(), accts: [], eps: [] };
// بتشتغل جوه الصفحة (page.evaluate) — بترجّع القيم لـnode بس (ما بتتطبعش)
function dashScanFn() {
  const N = (s) => String(s == null ? '' : s).replace(/[‎‏‪-‮⁦-⁩؜]/g, '').replace(/ /g, ' ')
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660)).replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x6f0))
    .replace(/٫/g, '.').replace(/٬/g, ',').replace(/ـ/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي');
  const LB = {
    av: /اجمالي\s*ارصده\s*(ال)?حسابات\s*(ال)?متاحه|total\s+(of\s+)?(the\s+)?available\s+(accounts?\s+)?balances?|total\s+(accounts?\s+)?available\s+balances?|total\s+balances?\s+of\s+(the\s+)?available\s+accounts?/i,
    st: /تحت\s*التسويه|under\s*settlement/i,
    uc: /تحت\s*التحصيل|under\s*collection/i,
  };
  const STOP = /\d+\s*(حساب(ات)?\s*(جاري|جاريه|توفير)|current\s+accounts?|savings?\s+accounts?)/i;
  const CUR_AR = [[/ج\.?\s?م|جنيه/, 'EGP'], [/ريال/, 'SAR'], [/دولار/, 'USD']];
  const ccOf = (w) => { const m = /(^|[^A-Za-z])([A-Z]{3})(?![A-Za-z])/.exec(w); if (m) return m[2]; for (const [re, c] of CUR_AR) if (re.test(w)) return c; return ''; };
  const nums = (t) => {
    const out = []; const re = /(-?)(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)(-?)/g; let m;
    while ((m = re.exec(t))) {
      const raw = m[2], i = m.index, j = i + m[0].length;
      if (/^\d{9,}$/.test(raw)) continue;                                   // رقم حساب/مرجع مش مبلغ
      if (/[\d/:.]$/.test(t.slice(Math.max(0, i - 1), i)) || /^[/:]/.test(t.slice(j, j + 1))) continue;   // تاريخ/وقت
      const v = Number(raw.replace(/,/g, '')) * (m[1] || m[3] ? -1 : 1); if (!isFinite(v)) continue;
      out.push({ v, i, cc: ccOf(t.slice(Math.max(0, i - 8), i)) || ccOf(t.slice(j, j + 8)), sep: /[,.]/.test(raw) });
    }
    return out;
  };
  const visible = (e) => !!(e && (e.offsetWidth || e.offsetHeight || e.getClientRects().length));
  const txt = (e) => N(e.innerText || e.textContent || '');
  const found = { av: [], st: [], uc: [] };
  const tw = document.createTreeWalker(document.body || document.documentElement, NodeFilter.SHOW_TEXT);
  let tn, k = 0;
  while ((tn = tw.nextNode()) && k++ < 20000) {
    const s = N(tn.nodeValue); if (s.trim().length < 5) continue;
    for (const key of Object.keys(LB)) if (LB[key].test(s) && visible(tn.parentElement) && found[key].length < 6) found[key].push(tn.parentElement);
  }
  const res = { av: null, st: null, uc: null, cur: '', has: { av: found.av.length > 0, st: found.st.length > 0, uc: found.uc.length > 0 }, en: false, accts: [] };
  if (!found.av.length) return res;
  const avEl = found.av[0];
  res.en = /[a-z]/i.test(N(avEl.textContent).replace(/[^A-Za-z؀-ۿ]/g, '').slice(0, 3));
  // الكارت: أصغر أب فيه العناوين التلاتة (أو فيه رقم بعد عنوان المتاح)
  let card = null;
  for (let e = avEl, d = 0; e && d < 10 && e !== document.body; e = e.parentElement, d++) { const t = txt(e); if (t.length > 4000) break; if (LB.st.test(t) && LB.uc.test(t)) { card = e; break; } }
  if (!card) for (let e = avEl, d = 0; e && d < 6 && e !== document.body; e = e.parentElement, d++) { const t = txt(e); const m = LB.av.exec(t); if (m && nums(t.slice(m.index + m[0].length)).length) { card = e; break; } }
  if (!card) return res;
  const valFor = (el, key) => {
    for (let e = el, d = 0; e && d < 10; e = e.parentElement, d++) {
      const t = txt(e), m = LB[key].exec(t);
      if (m) {
        let rest = t.slice(m.index + m[0].length), cut = rest.length;
        for (const o of Object.keys(LB)) if (o !== key) { const x = LB[o].exec(rest); if (x && x.index < cut) cut = x.index; }
        { const x = STOP.exec(rest); if (x && x.index < cut) cut = x.index; }
        const ns = nums(rest.slice(0, cut));
        if (ns.length) { const p = ns.find((x) => x.cc) || ns[0]; return p; }
        if (e !== card) {   // المبلغ فوق العنوان (ترتيب تاني) — من غير ما نعدّي عنوان تاني
          let pre = t.slice(0, m.index), st0 = 0;
          for (const o of Object.keys(LB)) if (o !== key) { const re = new RegExp(LB[o].source, 'gi'); let x; while ((x = re.exec(pre))) st0 = Math.max(st0, x.index + x[0].length); }
          const np = nums(pre.slice(st0)); if (np.length) { const p = np.filter((x) => x.cc).pop() || np[np.length - 1]; return p; }
        }
      }
      if (e === card) break;
    }
    return null;
  };
  const pick = (key) => { for (const el of found[key]) if (el === avEl || card.contains(el)) { const p = valFor(el, key); if (p) return p; } return null; };
  const a = pick('av'), s = pick('st'), u = pick('uc');
  res.av = a ? a.v : null; res.st = s ? s.v : null; res.uc = u ? u.v : null;
  res.has = { av: !!a, st: !!s, uc: !!u };
  res.cur = (a && a.cc) || (s && s.cc) || (u && u.cc) || '';
  // قائمة الحسابات تحت الكارت: رقم حساب (10–20 رقم) + أقرب مبلغ في نفس الصف
  const seen = new Set(); const tw2 = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); k = 0;
  while ((tn = tw2.nextNode()) && k++ < 20000 && res.accts.length < 30) {
    const s0 = N(tn.nodeValue).replace(/(\d)[ -](?=\d)/g, '$1'); const mm = /(^|\D)(\d{10,20})(?!\d)/.exec(s0);
    if (!mm || !visible(tn.parentElement)) continue;
    const no = mm[2]; if (seen.has(no)) continue;
    for (let e = tn.parentElement, d = 0; e && d < 6 && e !== document.body; e = e.parentElement, d++) {
      const t = txt(e), many = (t.replace(/(\d)[ -](?=\d)/g, '$1').match(/(^|\D)\d{10,20}(?!\d)/g) || []).length;
      if (many > 1) break;   // وصلنا للقائمة كلها ⇒ مفيش مبلغ في صف الحساب نفسه
      // رقم الحساب ممكن يكون مقسوم مجموعات (1080 0010 …) ⇒ نستبعد أي رقم جوه مكانه عشان ما يتحسبش مبلغ
      const sp = new RegExp(no.split('').join('[ -]?')).exec(t), a0 = sp ? sp.index : -1, a1 = sp ? sp.index + sp[0].length : -1;
      const ns = nums(t).filter((x) => (x.sep || x.cc) && !(x.i >= a0 && x.i < a1));
      if (ns.length) { const p = ns.find((x) => x.cc) || ns[0]; res.accts.push({ no, amt: p.v, cc: p.cc }); seen.add(no); break; }
    }
  }
  return res;
}
// قايمة العملة: <select> فيها أكواد، أو عنصر نصّه كود عملة جنب الكارت (قايمة مخصّصة) ⇒ علامة data-bmdx
function dashDdFn() {
  const N = (s) => String(s == null ? '' : s).replace(/[‎‏‪-‮⁦-⁩؜ ]/g, ' ').replace(/\s+/g, ' ').trim();
  const visible = (e) => !!(e && (e.offsetWidth || e.offsetHeight || e.getClientRects().length));
  const CODE = /^[A-Z]{3}$/;
  for (const x of document.querySelectorAll('[data-bmdx]')) x.removeAttribute('data-bmdx');
  for (const sel of document.querySelectorAll('select')) {
    if (!visible(sel)) continue;
    const opts = [...sel.options].map((o) => ({ v: o.value, c: (N(o.textContent).match(/\b[A-Z]{3}\b/) || [''])[0] })).filter((o) => o.c);
    if (opts.length >= 1 && opts.length >= sel.options.length - 1) { sel.setAttribute('data-bmdx', 't'); return { kind: 'select', opts: opts.map((o) => o.c), vals: opts.map((o) => o.v), cur: (N(sel.options[sel.selectedIndex] ? sel.options[sel.selectedIndex].textContent : '').match(/\b[A-Z]{3}\b/) || [''])[0] }; }
  }
  const cands = [];
  for (const e of document.querySelectorAll('[role="combobox"], [aria-haspopup], mat-select, ng-select, button, .dropdown-toggle, [class*="dropdown" i], [class*="select" i], [class*="currency" i]')) {
    if (!visible(e)) continue; const t = N(e.innerText || e.textContent);
    const m = /^(?:[^A-Za-z0-9]{0,3})([A-Z]{3})(?:\s*[▾▼⌄∨˅⌵›‹<>v^]?\s*)$/.exec(t); if (!m) continue;
    cands.push({ e, c: m[1], d: e.querySelectorAll('*').length });
  }
  if (!cands.length) return { kind: 'none', opts: [], cur: '' };
  cands.sort((x, y) => (x.e.matches('[role="combobox"], [aria-haspopup], mat-select, ng-select, .dropdown-toggle') ? 0 : 1) - (y.e.matches('[role="combobox"], [aria-haspopup], mat-select, ng-select, .dropdown-toggle') ? 0 : 1) || x.d - y.d);
  cands[0].e.setAttribute('data-bmdx', 't');
  return { kind: 'custom', opts: [], cur: cands[0].c };
}
// اختيارات القايمة المخصّصة الظاهرة (بعد فتحها) ⇒ علامة data-bmdo=الكود
function dashOptsFn() {
  const N = (s) => String(s == null ? '' : s).replace(/[‎‏‪-‮⁦-⁩؜ ]/g, ' ').replace(/\s+/g, ' ').trim();
  const visible = (e) => !!(e && (e.offsetWidth || e.offsetHeight || e.getClientRects().length));
  const tr = document.querySelector('[data-bmdx="t"]'); const out = [];
  for (const x of document.querySelectorAll('[data-bmdo]')) x.removeAttribute('data-bmdo');
  for (const e of document.querySelectorAll('[role="option"], mat-option, .ng-option, .dropdown-item, li, [class*="option" i], [class*="item" i]')) {
    if (!visible(e) || (tr && (tr === e || tr.contains(e)))) continue;
    const t = N(e.innerText || e.textContent); const m = /^([A-Z]{3})(?![A-Za-z])/.exec(t); if (!m || t.length > 40) continue;
    if (out.includes(m[1])) continue;
    if ([...e.querySelectorAll('[data-bmdo]')].length) continue;
    e.setAttribute('data-bmdo', m[1]); out.push(m[1]);
  }
  return out;
}
const dashPath = () => { try { return new URL(page.url()).pathname; } catch { return ''; } };
async function dashScan() { try { return await page.evaluate(dashScanFn); } catch { return null; } }
async function dashWait(ms, want) {   // لحد ما الكارت يظهر (وبالعملة المطلوبة لو محددة)
  const t0 = Date.now(); let s = null;
  while (Date.now() - t0 < ms && !timedOut) { s = await dashScan(); if (s && s.has.av && (!want || s.cur === want)) return s; await sleep(400); }
  return s;
}
function dashKeep(s, tag) {
  if (!s || !s.has.av) return false;
  const c = String(s.cur || tag || '').toUpperCase(); if (!/^[A-Z]{3}$/.test(c)) { R.dash.warn.push('no-cur'); return false; }
  DASH.cur.set(c, { av: s.av, st: s.st, uc: s.uc, has: s.has });
  for (const a of s.accts || []) { addSecret(a.no); if (!DASH.accts.some((x) => x.no === a.no)) DASH.accts.push({ no: a.no, amt: a.amt, cc: a.cc || c }); }
  return true;
}
async function readDash() {
  if (env.BM_DASH === '0' || timedOut || !LOGGED_IN) { R.dash = { st: 'off' }; return; }
  const prev = curPage; curPage = 'dash'; const t0 = Date.now(); DASH.on = true;
  const D = R.dash = { st: 'run', warn: [], n: 0 };
  try {
    let s = await dashWait(8000);
    if (!(s && s.has.av) && !/\/dashboard(\/|$)/.test(dashPath())) {   // الصفحة الأولى مش اللوحة ⇒ نفتحها بعنوانها مرة واحدة (GET)
      D.nav = 1;
      try { await page.goto(ORIGIN + '/bmonlinebusiness/cust-eng/dashboard', { waitUntil: 'domcontentloaded', timeout: 20000 }); } catch { D.warn.push('nav-err'); }
      await page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {});
      await checkGate('dashboard');
      s = await dashWait(8000);
    }
    if (!(s && s.has.av)) { D.st = 'none'; D.warn.push('no-card'); return; }
    D.en = s.en ? 1 : 0; D.has = (s.has.av ? 'a' : '') + (s.has.st ? 's' : '') + (s.has.uc ? 'u' : '');
    const home = dashPath();
    const dd = await page.evaluate(dashDdFn).catch(() => ({ kind: 'err', opts: [], cur: '' }));
    D.dd = dd.kind;
    dashKeep(s, dd.cur);
    const done = new Set(DASH.cur.keys()), cur0 = [...DASH.cur.keys()][0] || '';
    DASH.iter = true;
    if (dd.kind === 'select') {
      D.opts = dd.opts.length;
      for (let i = 0; i < dd.opts.length && Date.now() - t0 < 45000 && !timedOut; i++) {
        const c = dd.opts[i]; if (done.has(c)) continue;
        try { await page.selectOption('[data-bmdx="t"]', dd.vals[i], { timeout: 4000 }); } catch { D.warn.push('sel-' + c); continue; }
        const s2 = await dashWait(7000, c);
        if (dashPath() !== home) { D.warn.push('left'); break; }
        if (s2 && s2.cur === c && dashKeep(s2, c)) done.add(c); else D.warn.push('nochg-' + c);
      }
      if (cur0 && done.size > 1 && !timedOut) { const i0 = dd.opts.indexOf(cur0); if (i0 >= 0) { try { await page.selectOption('[data-bmdx="t"]', dd.vals[i0], { timeout: 4000 }); await dashWait(5000, cur0); } catch { D.warn.push('back'); } } }
    } else if (dd.kind === 'custom') {
      const openDd = async () => { const t = await vis('[data-bmdx="t"]'); if (!t) return []; try { await t.click({ timeout: 4000 }); } catch { return []; } await sleep(700); return page.evaluate(dashOptsFn).catch(() => []); };
      let opts = await openDd(); D.opts = opts.length;
      const all = opts.slice();
      for (const c of all) {
        if (Date.now() - t0 > 45000 || timedOut) { D.warn.push('time'); break; }
        if (done.has(c)) continue;
        if (!(await vis('[data-bmdo="' + c + '"]'))) { opts = await openDd(); if (!opts.includes(c)) { D.warn.push('opt-' + c); continue; } }
        const o = await vis('[data-bmdo="' + c + '"]'); if (!o) { D.warn.push('opt-' + c); continue; }
        try { await o.click({ timeout: 4000 }); } catch { D.warn.push('clk-' + c); continue; }
        const s2 = await dashWait(7000, c);
        if (dashPath() !== home) { D.warn.push('left'); try { await page.goBack({ waitUntil: 'domcontentloaded', timeout: 12000 }); } catch { /* */ } break; }
        if (s2 && s2.cur === c && dashKeep(s2, c)) done.add(c); else D.warn.push('nochg-' + c);
        // الترتيب: لو القايمة بتعيد بناء نفسها بعد الاختيار ⇒ العلامات اتمسحت ⇒ بتتعلّم تاني في openDd
        if (!(await page.evaluate(() => !!document.querySelector('[data-bmdx="t"]')).catch(() => false))) await page.evaluate(dashDdFn).catch(() => {});
      }
      // نرجّع العملة الأولى (الشاشة زي ما كانت — لو أي خطوة بعد كده بتعتمد على قائمة الحسابات الظاهرة)
      if (cur0 && done.size > 1 && !timedOut) { const o0 = (await openDd()).includes(cur0) ? await vis('[data-bmdo="' + cur0 + '"]') : null; if (o0) { try { await o0.click({ timeout: 4000 }); await dashWait(5000, cur0); } catch { D.warn.push('back'); } } else D.warn.push('back'); }
      try { await page.keyboard.press('Escape'); } catch { /* */ }
    }
    D.n = DASH.cur.size; D.curs = [...DASH.cur.keys()]; D.accts = DASH.accts.length;
    D.st = D.n ? (D.warn.length ? 'warn' : 'ok') : 'none';
  } catch (e) { D.st = 'err'; D.err = safeErr(e); }
  finally { await sleep(600); DASH.on = false; DASH.iter = false; D.eps = DASH.eps; D.ms = Date.now() - t0; D.warn = D.warn.slice(0, 12); curPage = prev; log('dash ' + D.st + ' n=' + (D.n || 0) + (D.warn && D.warn.length ? ' warn=' + D.warn.join(',') : '')); }
}
// ردود تطبيق البنك وقت اللوحة: المسار (مخفي) + أسماء الحقول بس — عشان لو النص اتغيّر نعرف الحقول ونقراها من الرد بعدين
function dashSeen(p, b) {
  if (DASH.eps.length >= 10) return;
  const ks = keysOf(Array.isArray(b) ? (b.find((x) => x && typeof x === 'object') || {}) : b).filter((k) => /settl|collect|avail|ledger|hold|balance|amount|currenc|total/i.test(k)).slice(0, 25);
  if (ks.length) { DASH.eps.push({ ep: L.maskPath(p), keys: ks }); noteValues(b); }
}
// ربط أرقام اللوحة بصفوف الحسابات: عملة فيها حساب واحد للدخول ⇒ settle (+ تحت التحصيل لو صفحة الحساب ما جابتهوش) · أكتر من حساب ⇒ مستوى الدخول+العملة بس
function dashApply(rows) {
  const out = []; if (!DASH.cur.size || !Array.isArray(rows)) return out;
  const M = R.dash.map = { one: 0, multi: 0, zero: 0, amt: 0 };
  const dig = (s) => String(s || '').replace(/\D/g, '');
  for (const [c, v] of DASH.cur) {
    const mine = rows.filter((r) => String(r.currency || '').trim().toUpperCase() === c);
    if (mine.length === 1) {
      M.one++; const r = mine[0];
      if (v.has.st) r.settle = v.st;
      if (v.has.uc && (r.uncollected == null || r.uncollected === '')) r.uncollected = v.uc;
    } else if (mine.length > 1) { M.multi++; for (const r of mine) r.settle = null; }
    else M.zero++;
    if (v.has.av || v.has.st || v.has.uc) out.push({ kind: 'dash', currency: c, available: v.has.av ? v.av : null, settle: v.has.st ? v.st : null, uncollected: v.has.uc ? v.uc : null, n_acct: mine.length });
  }
  for (const a of DASH.accts) {
    const d = dig(a.no); const hit = rows.filter((r) => dig(r.account_no) === d || (d.length >= 10 && dig(r.account_no).endsWith(d.slice(-10))));
    if (hit.length === 1 && a.amt != null) { hit[0].dash_amt = a.amt; M.amt++; }
  }
  return out;
}

// ===== (V4.896 · 668) إشعارات جرس البوابة («إشعارات»: تمت الموافقة على التحويل… / تم تقديمه للمصرح…) — قراءة بس =====
// الأول: رد تطبيق البنك نفسه (GET فيه notif في المسار، مش counts) لو اتلقط وقت الدخول/اللوحة. لو مفيش: ضغطة واحدة على أيقونة الجرس في الشريط
// العلوي (فتح القائمة = واجهة بس) ونستنى رد الـGET؛ ولو مفيش رد ⇒ نقرا نص القائمة. ممنوع أي ضغطة جوه القائمة («وضع علامة مقروءة» وغيرها) —
// وأي طلب غير GET وقت ما القائمة مفتوحة بيتعدّ (nonget) والحارس بيمنعه أصلاً. الإيقاف: BM_BELL=0 · من غير ضغط: BM_BELL_CLICK=0 · p2.bm_notif2 (القاعدة بترجّع off)
const BELL = { on: env.BM_BELL !== '0', api: null, ep: '', q: [], keys: [], open: false, nonget: 0, ng: [] };
// (V4.898) كل طلب غير GET وقت ما القائمة مفتوحة: الطريقة + المسار المقنّع + اتمنع/اتسمح + القاعدة (من غير قيم) ⇒ التقرير bell.ng
function bellNg(m, u, act, rule) { const p = L.maskUrlForLog(u); const k = m + ' ' + p + ' ' + act; const e = BELL.ng.find((x) => x.k === k); if (e) e.n++; else if (BELL.ng.length < 10) BELL.ng.push({ k, m, p, act, rule, n: 1 }); }
let BELLROWS = [];
function bellSeen(p, b, u) {
  const fa = findArr(b); if (!fa) return;
  const objs = fa.a.filter((x) => x && typeof x === 'object' && !Array.isArray(x));
  if (fa.a.length && !objs.length) return;
  BELL.api = objs.slice(0, 50); BELL.ep = L.maskPath(p); BELL.keys = keysOf(objs[0] || {}).slice(0, 25);
  if (u) BELL.q = L.paramNames(u);
}
const BELL_TIME = /(\d{1,2}:\d{2}(?::\d{2})?\s+\d{1,2}\/\d{1,2}\/\d{4}|\d{1,2}\/\d{1,2}\/\d{4}\s+\d{1,2}:\d{2}(?::\d{2})?)/;
function bellKind(t) { return /رفض|مرفوض|reject|declin/i.test(t) ? 'rejected' : /تمت الموافقة|موافقة|approved/i.test(t) ? 'approved' : /تقديم|مقدم|submitted/i.test(t) ? 'submitted' : 'other'; }
function bellRow(id, text, at, kind, ref, meta) {
  // (668 · I1) نفس التطبيع للمصدرين (رد الـAPI ونص القائمة) وزي القاعدة: من غير علامات الاتجاه/المسافات الصفرية + مسافة واحدة
  const tx = String(text || '').replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, '').replace(/\s+/g, ' ').trim().slice(0, 400); if (!tx) return null;
  const a = at == null ? '' : (typeof at === 'number' ? new Date(at).toISOString() : String(at).trim()).slice(0, 40);
  const sid = id == null ? '' : String(id).replace(/[^A-Za-z0-9_.=-]/g, '').slice(0, 70);
  const nid = sid ? 'b:' + sid : 'h:' + require('node:crypto').createHash('sha1').update(tx + '|' + a).digest('hex').slice(0, 24);
  const m = /\b([A-Z]{2,5}\d{6,30})\b/.exec(tx);
  const o = { nid, text: tx, at: a, kind: kind || bellKind(tx), ref: ref || (m ? m[1] : '') };
  if (meta) o.meta = meta;   // (V4.898 · 681) code/mod/st/ref/p — القاعدة القديمة بتتجاهله
  return o;
}
function bellFromApi(x) {   // (V4.898 · 681) lib.bellParse: نص عربي من msgCode/msgParams/moduleType/referenceId/status لو البنك ما بعتش نص — عمره ما يبقى uuid لوحده
  const r = L.bellParse(x); if (!r) return null;
  return bellRow(r.id, r.text, r.at, r.kind, r.ref, r.meta);
}
function bellDomFn() {   // (في الصفحة) نص عناصر القائمة المفتوحة: كل وقت «HH:MM DD/MM/YYYY» ⇒ أقرب أب فيه نص الإشعار
  const T = /(\d{1,2}:\d{2}(?::\d{2})?\s+\d{1,2}\/\d{1,2}\/\d{4}|\d{1,2}\/\d{1,2}\/\d{4}\s+\d{1,2}:\d{2}(?::\d{2})?)/;
  const N = (s) => String(s || '').replace(/\s+/g, ' ').trim();
  const vis = (e) => !!(e && (e.offsetWidth || e.offsetHeight || e.getClientRects().length));
  const out = [], seen = new Set();
  for (const e of document.querySelectorAll('body *')) {
    if (out.length >= 50) break;
    if (!vis(e) || e.children.length > 2) continue;
    const t = N(e.innerText || e.textContent); const m = T.exec(t); if (!m || t.length > 30) continue;
    let p = e.parentElement, txt = '';
    for (let i = 0; i < 3 && p; i++, p = p.parentElement) { txt = N(p.innerText || p.textContent).replace(m[1], '').replace(/وضع علامة مقروءة|mark as read/gi, '').trim(); if (txt.length >= 8) break; }
    if (!txt || txt.length > 400 || seen.has(txt + m[1])) continue;
    seen.add(txt + m[1]); out.push({ text: txt, at: m[1] });
  }
  return out;
}
async function bellIcon() {   // أيقونة الجرس في الشريط العلوي بس (أعلى 160px) ومش لينك «مقروءة»
  const sels = ['[aria-label*="إشعار"]', '[aria-label*="notif" i]', '[title*="إشعار"]', '[title*="notif" i]', 'mat-icon:has-text("notifications")', 'i[class*="fa-bell"]', '[class*="bell" i]', '[id*="bell" i]', '[id*="notif" i]'];
  for (const s of sels) {
    const l = page.locator(s); const n = Math.min(await l.count().catch(() => 0), 5);
    for (let i = 0; i < n; i++) {
      const e = l.nth(i); if (!(await e.isVisible().catch(() => false))) continue;
      const bb = await e.boundingBox().catch(() => null); if (!bb || bb.y > 160) continue;
      const t = await e.innerText().catch(() => ''); if (/مقروء|read|علامة/i.test(t)) continue;
      return e;
    }
  }
  return null;
}
async function bellRead() {
  if (!BELL.on || timedOut || !LOGGED_IN) { R.bell = { st: BELL.on ? 'skip' : 'off' }; log('bell ' + R.bell.st); return; }
  const t0 = Date.now(), B = R.bell = { st: 'run', src: '', n: 0, clicked: 0 }; let dom = [];
  try {
    // (V4.898) الأول GET مباشر لنفس مسار القائمة اللي التطبيق نفسه بيطلبه (من غير ضغط ⇒ التطبيق ما يحاولش يعلّم «اتشافت»). فشل ⇒ الضغطة القديمة. الإيقاف: BM_BELL_DIRECT=0
    if (BELL.api === null && CIF && env.BM_BELL_DIRECT !== '0') {
      try { const ep = 'authentication/workflow/user-notifications/cif/' + CIF; const r = await apiGet(ep); B.direct = r.st;
        if (r.st < 400 && r.j && typeof r.j === 'object') bellSeen(new URL(apiUrl(ep)).pathname, r.j, null);
        if (BELL.api !== null) B.src0 = 'direct'; }
      catch (e) { if (e instanceof Stop) throw e; B.direct = 'err'; }
    }
    if (BELL.api === null && env.BM_BELL_CLICK !== '0') {
      const ic = await bellIcon();
      if (!ic) B.warn = 'no-icon';
      else {
        BELL.open = true; B.clicked = 1;
        try { await ic.click({ timeout: 4000 }); } catch { B.warn = 'click'; }
        const t1 = Date.now(); while (BELL.api === null && Date.now() - t1 < 6000 && !timedOut) await sleep(300);
        if (BELL.api === null) { await sleep(800); dom = await page.evaluate(bellDomFn).catch(() => []); }
        try { await page.keyboard.press('Escape'); } catch { /* */ }
        await sleep(400); BELL.open = false;
      }
    }
    const rows = [];
    if (BELL.api !== null) { B.src = 'api'; for (const x of BELL.api) { const r = bellFromApi(x); if (r) rows.push(r); } }
    else if (dom.length) { B.src = 'dom'; for (const x of dom) { const r = bellRow(null, x.text, x.at); if (r) rows.push(r); } }
    else B.src = 'none';
    const u = new Map(); for (const r of rows) if (!u.has(r.nid)) u.set(r.nid, r);
    BELLROWS = [...u.values()].slice(0, 50);
    for (const r of BELLROWS) { if (r.ref) addSecret(r.ref); if (r.nid.startsWith('b:')) addSecret(r.nid.slice(2)); }
    B.n = BELLROWS.length; B.ep = BELL.ep; B.keys = BELL.keys; if (BELL.q.length) B.q = BELL.q; B.meta = BELLROWS.filter((r) => r.meta).length; B.kinds = BELLROWS.reduce((o, r) => { o[r.kind] = (o[r.kind] || 0) + 1; return o; }, {});
    B.st = B.n ? 'ok' : 'none';
  } catch (e) { B.st = 'err'; B.err = safeErr(e); }
  finally { BELL.open = false; B.nonget = BELL.nonget; if (BELL.ng.length) B.ng = BELL.ng.map(({ m, p, act, rule, n }) => ({ m, p, act, rule, n })); B.ms = Date.now() - t0; log('bell ' + B.st + ' src=' + (B.src || '-') + ' n=' + (B.n || 0) + ' nonget=' + BELL.nonget); }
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
// (V4.896 · 668) الأقسام اللي صفحتها اتقرت كاملة في المزامنة دي (القائمة رجعت + مفيش تبويب فشل/من غير رد) ⇒ بتتبعت لـbm_tx_store كصف meta.
//  القاعدة بتقبل رجوع التحويل لقسم «أقل» (ومنبّه) بس لو القسم القديم بتاعه في القائمة دي — غير كده القسم القديم بيفضل. الإيقاف: BM_TXOK=0
const TXOK = new Set();
const TXNAV_SECS = [['done', '#dashboard-sidenav-transfers-history-lable'], ['submitted', '#dashboard-sidenav-submitted-for-approval-lable'],
  ['scheduled', '#dashboard-sidenav-scheduled-transfers-lable'], ['rejected', '#dashboard-sidenav-rejected-transfers-lable']];
// (V4.896 · 666) «التحويلات المطلوب تصريحها» (pending-approval) — طلب المالك 16/12: دي اللي مستنية تصريح المدير نفسه (يوزر البرنامج منفّذ بس ⇒ عادةً فاضية).
//  شبكة أمان رخيصة: آخر قسم، وفتح سريع (مهلات قصيرة) — لو قايمة الصفحة فاضية التبويبات بتتعدّى بمهلة قصيرة. الإيقاف: BM_TXPEND=0
const TXPEND = env.BM_TXPEND !== '0';
if (TXPEND) TXNAV_SECS.push(['pending', '#dashboard-sidenav-pending-approval-lable']);
// أولوية القسم لو نفس التحويل ظهر في أكتر من قايمة: النهائي (مكتمل/مرفوض) ثم المؤجل ثم «المقدمة للتصريح» (الأساسية عند المالك) ثم «المطلوب تصريحها» — والتساوي ⇒ آخر ظهور
const TXSEC_RANK = { done: 5, rejected: 5, scheduled: 4, submitted: 3, pending: 2 };
function txPut(m) {
  const k = m.kind + '|' + m.id, i = TXROWS.findIndex((r) => r.kind + '|' + r.id === k);
  if (i < 0) { TXROWS.push(m); return; }
  const rn = TXSEC_RANK[m.sec] || 0, ro = TXSEC_RANK[TXROWS[i].sec] || 0;
  if (rn > ro || (rn === ro && (m.status || !TXROWS[i].status))) TXROWS[i] = m;   // التساوي: الجديد بس لو حالته مش فاضية (أو القديم فاضي)
}
const TXNAV_TABS = ['#bm-tab-header-1 > div', '#bm-tab-header-2 > div', '#bm-tab-header-3 > div', '#bm-tab-header-4 > div'];
// (V4.870) لو الـid مش موجود ⇒ ندوّر بالاسم الظاهر زي تسجيل المالك (text/…)
const TXNAV_TXT = { '#dashboard-sidenav-transfers-history-lable': 'التحويلات المكتملة', '#dashboard-sidenav-submitted-for-approval-lable': 'التحويلات المقدمه',
  '#dashboard-sidenav-scheduled-transfers-lable': 'التحويلات المؤجلة', '#dashboard-sidenav-rejected-transfers-lable': 'التحويلات المرفوضه',
  '#dashboard-sidenav-pending-approval-lable': 'التحويلات المطلوب تصريحها',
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
      txPut(mapTx(kind, x, TXNAV.sec));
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
// (V4.917) only = أقسام بعينها (التحويلات اللي مستنية تصريح) — للمزامنة اليدوية/المجدولة اللي ما بتفتحش شاشات التحويلات كاملة
async function txNav(only) {
  if (env.BM_TXNAV === '0' || timedOut) return;
  if (TXDIRECT) { const left = (only || TXNAV_SECS.map((x) => x[0])).filter((x) => !TXOK.has(x)); if (!left.length) { R.txnav = { skip: 'api', only }; log('txnav skipped (api)'); return; } if (left.length < TXNAV_SECS.length) only = left; }
  const prev = curPage; curPage = 'txnav'; const t0 = Date.now(); TXNAV.on = true; const back0 = page.url();
  R.txnav = { clicks: [], seen: TXNAV.seen }; if (only) R.txnav.only = only;
  const click = async (sel, tag) => {
    if (timedOut || Date.now() - t0 > 220000) return false;
    // (V4.871) ممنوع أي ضغطة جوه صفحات «تحويل جديد» (أيقونة التحويلات نفسها بتفتح new-transfers) — غير أيقونة التحويلات نفسها
    // (V4.872) مسموح بس جوه صفحات السجل (المكتملة/المقدّمة/المطلوب تصريحها/المؤجلة/المرفوضة) — أي صفحة تانية (زي «تحويل جديد») ممنوع
    { const u = page.url(); if (sel !== '#transfers-icon' && (/new-transfer/i.test(u) || !/\/transfers\/dashboard\/(transfers-history|submitted-for-approval|pending-approval|scheduled-transfers|rejected-transfers)(\/|$)/.test(u))) { R.txnav.clicks.push(tag + ':nt'); return false; } }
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
    const got = await settleTx(async () => { try { await e.click({ timeout: 6000 }); } catch { clkErr = true; } }, sel === '#transfers-icon' ? 2500 : TXNAV.fast ? 3000 : 7000);   // (666) fast: المطلوب تصريحها الفاضية   // الأيقونة بتفتح «تحويل جديد» (مفيهاش قائمة) ⇒ مانستناش 7 ث
    if (clkErr) { R.txnav.clicks.push(tag + ':err'); return false; }
    R.txnav.clicks.push(tag + (got ? ':ok' : ':ok0')); return true;
  };
  const TXNAV_ROUTE = { done: 'transfers-history', submitted: 'submitted-for-approval', pending: 'pending-approval', scheduled: 'scheduled-transfers', rejected: 'rejected-transfers' };
  // (V4.871) صفحات السجل بعنوانها المباشر زي المتصفح (المالك 14/12: .../transfers/dashboard/transfers-history/inside-bm) — GET بس
  const curPath = () => { try { return new URL(page.url()).pathname; } catch { return ''; } };
  const navSec = async (sec, fast) => {
    if (timedOut || Date.now() - t0 > 200000) return false;
    const rt = TXNAV_ROUTE[sec]; if (!rt) return false;
    let navErr = false;
    TXNAV.got = await settleTx(async () => { try { await page.goto(ORIGIN + '/bmonlinebusiness/transfers/dashboard/' + rt + '/inside-bm', { waitUntil: 'domcontentloaded', timeout: 25000 }); } catch { navErr = true; } }, fast ? 6000 : 12000);
    if (navErr) { R.txnav.clicks.push('nav-' + sec + ':err'); return false; }
    try { await page.locator('#bm-tab-header-1').first().waitFor({ state: 'visible', timeout: fast ? 2000 : 5000 }); } catch { /* */ }
    const at = curPath(), okp = at.includes(rt);
    if (/login|auth/i.test(at) && !okp) { R.txnav.lost = true; }
    R.txnav.clicks.push('nav-' + sec + ':' + (okp ? 'ok' : at.replace(/\d{3,}/g, ':n').slice(-50)));
    return okp;
  };
  const vp0 = page.viewportSize();
  try { if (env.BM_TXNAV_VP === '1') await page.setViewportSize({ width: 961, height: 703 }); } catch { /* */ }   // نفس مقاس تسجيل المالك (V4.870: الشاشة الأضيق بتخفي أيقونة التحويلات ⇒ مقفول افتراضياً)
  try {
    let ok = TXDIRECT && only ? true : await click('#transfers-icon', 'icon');   // (922) الصفحات بعنوانها — الأيقونة كانت للتشخيص
    {   // تشخيص: معرّفات القايمة/التبويبات الموجودة (أسماء بس، من غير بيانات) + المسار
      try { R.txnav.diag = await page.evaluate(() => ({ path: location.pathname.replace(/\d{3,}/g, ':n'), ids: Array.from(document.querySelectorAll('[id]')).map((x) => x.id).filter((i) => /sidenav|transfer|tab-header|trx|icon|menu|nav/i.test(i)).slice(0, 80),
        txt: ['التحويلات المكتملة', 'التحويلات المقدمه', 'التحويلات المطلوب تصريحها', 'التحويلات المؤجلة', 'التحويلات المرفوضه', 'داخل بنك مصر'].filter((t) => document.body.innerText.includes(t)) })); } catch { /* */ }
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
      if (only && !only.includes(sec)) continue;
      TXNAV.sec = sec;
      if (R.txnav.lost) break;
      const pend = sec === 'pending', s0 = TXNAV.seen.length;
      if (!(await navSec(sec, pend))) continue;
      // (666) المطلوب تصريحها: لو قايمة الصفحة رجعت فاضية (الطبيعي) ⇒ التبويبات بمهلة قصيرة (والفاضي مش تحذير)
      TXNAV.fast = pend && !TXNAV.seen.slice(s0).some((x) => x.n > 0);
      // الصفحة اتفتحت على «داخل بنك مصر» (التبويب 2) وقائمته اتجابت ⇒ نبدأ بالباقي ونسيبه (تسريع V4.873)
      for (const i of [0, 2, 3]) { if (await click(TXNAV_TABS[i], sec + '-t' + (i + 1))) R.txnav.clicks.push('p:' + curPath().split('/').slice(-2).join('/')); }
      // (668) القسم اتقرا كامل: قائمة الصفحة رجعت (GET) وكل تبويب يا اتقرا (:ok) يا مش موجود في القسم ده (:x) — أي فشل/من غير رد/مخفي ⇒ مش مضمون
      if (TXNAV.got && !R.txnav.lost && !R.txnav.clicks.some((c) => c.startsWith(sec + '-t') && !/:(ok|x)$/.test(c))) TXOK.add(sec);
      if (pend) R.txnav.pend = { empty: TXNAV.fast, ms: Date.now() - t0 };   // للتقرير بس (من غير بيانات)
      TXNAV.fast = false;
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
function mapTx(k, x, sec) {
  const o = { kind: k, id: txs(x.transferId != null ? x.transferId : x.id, 60), status: txs(x.status, 40), from: txs(x.fromAccount, 40), from_name: txs(x.fromAccountName),
    to: txs(x.toAccount, 60), to_name: txs(x.toAccountName), nick: txs(x.beneficiaryNickName), bank_en: txs(x.bankNameEn), bank_ar: txs(x.bankNameAr),
    acct_type: txs(x.accountType, 40), tr_type: txs(x.transferType, 40), amount: txs(x.amount, 30), cur: txs(x.currency, 5), fees: txs(x.fees, 30), fees_cur: txs(x.feesCurrency, 5),
    fees_us: x.feesPaidByUs === true ? 'true' : x.feesPaidByUs === false ? 'false' : '', date: txs(x.transferDate, 40), user: txs(x.userId, 60),
    appr_n: txs(x.totalApprovals, 4), appr_ok: txs(x.totalApproved, 4) };
  if (TXPEND && TXSEC_RANK[sec]) o.sec = sec;   // (666) القسم اللي التحويل ظهر فيه في البنك (المطلوب تصريحها ≠ المقدّمة للتصريح حتى لو الحالة واحدة)
  if (env.BM_TXPPL !== '0') { const p = txPeople(x); if (p.maker) o.maker = p.maker; if (p.apprs) o.apprs = p.apprs; }   // (667) أسماء المنفّذ/المصرّحين — بتتبعت بس لو موجودة (البصمة في 667 من غيرها)
  return o;
}
// (667 · طلب المالك) اسم المنفّذ (Maker) وأسماء المصرّحين (Checkers) من صف التحويل نفسه — نصوص بس (أسماء الحقول الحقيقية مش مؤكدة ⇒ بندوّر على المعروف).
//   القيم دي بتتسجّل كسر (noteValues — مفاتيح فيها name) ⇒ ما بتظهرش في التقرير ولا الـstdout. الإيقاف: BM_TXPPL=0
const txNm = (v) => {
  if (v == null) return '';
  if (typeof v === 'string') return txs(v, 80);
  if (typeof v === 'object' && !Array.isArray(v)) for (const k of ['fullName', 'userFullName', 'displayName', 'name', 'nameAr', 'nameEn', 'userName', 'username', 'loginName']) if (typeof v[k] === 'string' && v[k].trim()) return txs(v[k], 80);
  return '';
};
function txPeople(x) {
  if (!x || typeof x !== 'object') return {};
  let maker = '';
  for (const k of ['maker', 'makerName', 'makerFullName', 'makerUserName', 'createdByName', 'createdBy', 'initiator', 'initiatorName', 'initiatedBy', 'submittedBy', 'submittedByName']) { maker = txNm(x[k]); if (maker) break; }
  const names = [];
  for (const k of ['checkers', 'approvers', 'approvals', 'checkerDtoList', 'checkerList', 'approvedBy', 'checker', 'approver', 'authorizedBy']) {
    const v = x[k]; const arr = Array.isArray(v) ? v : (v != null ? [v] : []);
    for (const c of arr.slice(0, 10)) {
      if (c && typeof c === 'object') { const act = String(c.action || c.status || c.decision || c.state || ''); if (/pend|wait|reject|declin/i.test(act)) continue; }
      const n = txNm(c); if (n && !names.includes(n)) names.push(n);
    }
    if (names.length) break;
  }
  return { maker, apprs: names.slice(0, 5).sort((a, b) => a.localeCompare(b)).join('، ').slice(0, 200) };   // (مراجعة N2) مترتبين ⇒ نفس الأسماء بترتيب مختلف ما تكتبش تاني
}
// (مراجعة 666) txScan: 'done' بس لو الحالة نفسها مكتملة (نفس مجموعة الواجهة) — المقدمة/المطلوب تصريحها من صفحات البنك (txNav) بس
const TX_DONE_ST = /^(COMPLETED|SUCCESS|SUCCESSFUL|EXECUTED|DONE)$/i;
let TXFULL = false;   // المزامنة الكاملة بس: السجل المكتمل كله + المؤجلة + المرفوضة
const TXDIRECT = env.BM_TX_DIRECT !== '0';   // (922) شاشات التحويلات بتجيب نفس ردود النداء المباشر بالظبط ⇒ القسم اللي نداءاته كلها 200 ما بتتفتحش شاشته
const TXSEC_API = { HISTORY: 'done', SUBMITTED_FOR_APPROVAL: 'submitted', PENDING_APPROVAL: 'pending', SCHEDULED: 'scheduled', REJECTED: 'rejected' };
const txScanSec = (s, x) => TXDIRECT && (s !== 'HISTORY' || TXFULL) ? TXSEC_API[s] || '' : (s === 'HISTORY' && TX_DONE_ST.test(String((x && x.status) || '').trim()) ? 'done' : '');
async function txScan(full) {
  TXFULL = !!full && TXDIRECT;
  if (env.BM_TXSCAN === '0' || !CIF || timedOut) return;
  const prev = curPage; curPage = 'txscan'; const t0 = Date.now();
  R.tx = { r: [], hdr: Object.keys(PROTO).filter((k) => k !== 'authorization').sort() };
  const one = async (k, s, ep, tt) => {
    if (timedOut || Date.now() - t0 > 90000) return;
    const row = { k, s }; if (tt) row.tt = tt;   // (bmfix 22/12) tt = transferType للنداء الداخلي (OWN/IBM) — شكل التقرير زي ما هو
    try {
      const { st, j } = await apiGet(ep);
      row.code = st; const fa = findArr(j);
      if (fa) { row.n = fa.a.length; row.at = fa.at; row.keys = keysOf(fa.a.find((x) => x && typeof x === 'object') || {}); }
      else row.top = keysOf(j);
      if (j && typeof j === 'object' && !Array.isArray(j)) row.topk = Object.keys(j).slice(0, 15);
      if (fa && fa.a.length) for (const x of fa.a) noteValues(x);
      if (fa && fa.a.length && k !== 'statements' && st === 200 && env.BM_TXSTORE !== '0') for (const x of fa.a) if (x && typeof x === 'object' && TXROWS.length < 3000) txPut(mapTx(k, x, txScanSec(s, x)));   // أي قيمة اسم/حساب تتسجّل كسر ⇒ تتشال من التقرير
    } catch (e) { row.err = safeErr(e); }
    R.tx.r.push(row); await sleep(250);
  };
  // (V4.873 · تسريع) «داخل بنك مصر» بالنداء المباشر بيرجع 400 دايماً ⇒ بنجيبه من صفحات البنك (txNav) بس
  // (bmfix 22/12) «داخل بنك مصر» بالنداء المباشر محتاج param transferType (OWN = بين حساباتي · IBM = لمستفيد داخل البنك) — ENDPOINTS.md §3 — GET بس، نداء واحد كل ثانية.
  //  افتراضياً مقفول (BM_TXSCAN_IN مش '1' ⇒ 0) لحد ما المالك يوافق — التشغيل سطر واحد في bank-balance.yml (BM_TXSCAN_IN) أو متغير المستودع BM_TXSCAN_IN=1.
  const TXIN = env.BM_TXSCAN_IN !== '0', TX_IN_TYPES = ['OWN', 'IBM'];   // (bmfix 22/12 ب · طلب المالك) شغال افتراضياً — من غيره التحويلات داخل بنك مصر بتفضل «مقدَّم للتصريح» للأبد؛ الإيقاف BM_TXSCAN_IN=0
  const ST = TXFULL && TXIN ? TX_ST.concat(['SCHEDULED', 'REJECTED']) : TX_ST;   // المؤجلة داخل البنك بس (الشاشة نفسها مفيهاش محلية/عالمية)
  for (const [k, base] of TX_EPS) {
    if (k === 'inside') { if (!TXIN) continue; for (const s of ST) for (const tt of TX_IN_TYPES) { await one(k, s, base.replace('{cif}', CIF) + s + '?transferType=' + tt, tt); await sleep(TXDIRECT ? 300 : 750); } }
    else for (const s of ST) if (s !== 'SCHEDULED') await one(k, s, base.replace('{cif}', CIF) + s);
  }
  await one('statements', 'list', 'non-financial/statement/' + CIF);
  if (TXDIRECT && TXIN) for (const s of ST) { const c = R.tx.r.filter((x) => x.s === s && x.k !== 'statements'); if ((s !== 'HISTORY' || TXFULL) && c.length === (s === 'SCHEDULED' ? 2 : 4) && c.every((x) => x.code === 200 && x.n != null)) TXOK.add(TXSEC_API[s]); }
  R.tx.ms = Date.now() - t0; curPage = prev;
  log('txscan ' + R.tx.r.map((x) => x.k[0] + x.s[0] + ':' + (x.code || 'e') + (x.n != null ? '/' + x.n : '')).join(' '));
}

// ===== خروج صريح + تأكيد =====
// ===== (V4.898) تشخيص صفحات البطاقات/الكشف — من غير قيم: المسار بعد التنقّل (مقنّع) · العناوين/التبويبات/الزراير/عناوين الخانات (نص قصير، أي رقم ⇒ #)
//  · نصوص «مفيش بيانات» · عدد الخانات/القوايم · iframes (مسار بس) — وطلبات الـAPI في المرحلة (الطريقة + المسار المقنّع + الكود). التقرير بيعدّي كمان على حارس التسريب.
const PH = { net: null };
async function pageDiag() {
  const d = await page.evaluate(() => {
    const N = (s) => String(s || '').replace(/\s+/g, ' ').trim();
    const safe = (s) => { s = N(s).replace(/[0-9\u0660-\u0669][0-9\u0660-\u0669,.\/:-]{2,}/g, '#').replace(/\S+@\S+/g, '@'); return s.length > 50 ? s.slice(0, 50) + '…' : s; };
    const vis = (e) => !!(e && (e.offsetWidth || e.offsetHeight || e.getClientRects().length));
    const uniq = (a, n) => [...new Set(a.filter(Boolean))].slice(0, n);
    const txt = (sel, n) => uniq([...document.querySelectorAll(sel)].filter(vis).map((e) => safe(e.innerText || e.textContent)).filter((t) => t && t.length >= 2), n);
    const EMPTY = /(لا توجد|لا يوجد|ليس لديك|لا تملك|لا تتوفر|غير متاح|مفيش|no (cards?|data|records?|results?|items?|statements?)( found| available)?|nothing to show|not available)/i;
    const empty = uniq([...document.querySelectorAll('body *')].filter((e) => vis(e) && e.children.length <= 2).map((e) => N(e.innerText || e.textContent)).filter((t) => t.length >= 4 && t.length <= 120 && EMPTY.test(t)).map(safe), 6);
    return { route: location.pathname + (location.hash || ''), title: safe(document.title),
      h: txt('h1,h2,h3,h4,h5,[role="heading"],.page-title,.title,.header-title,.card-title', 10),
      tabs: txt('[role="tab"],.mat-tab-label,.mdc-tab,.nav-tabs a,.tab', 12),
      btn: txt('button,[role="button"]', 15),
      menu: txt('nav a, aside a, [role="menuitem"], .menu-item, .nav-item, mat-list-item, [id*="sidenav" i] a, [id*="sidenav" i] span', 20),   // (V4.905) عناصر القائمة الجانبية (أسماء الشاشات بس)
      lbl: uniq([...document.querySelectorAll('label,mat-label,.mat-form-field-label,.form-label')].filter(vis).map((e) => safe(e.innerText)).concat([...document.querySelectorAll('input[placeholder],textarea[placeholder]')].filter(vis).map((e) => safe(e.placeholder))).filter(Boolean), 15),
      ctl: { sel: document.querySelectorAll('select').length, inp: [...document.querySelectorAll('input')].filter(vis).length, combo: document.querySelectorAll('[role="combobox"],mat-select,ng-select,.ng-select,p-dropdown').length, form: document.querySelectorAll('form').length, date: document.querySelectorAll('input[type="date"],mat-datepicker-toggle,[class*="datepicker" i]').length },
      ifr: [...document.querySelectorAll('iframe')].map((f) => { try { return new URL(f.getAttribute('src') || 'about:blank', location.href).pathname; } catch { return '?'; } }).slice(0, 5),
      empty, len: N(document.body ? document.body.innerText : '').length, spin: document.querySelectorAll('[class*="spinner" i],[class*="loader" i],[class*="loading" i]').length };
  }).catch(() => null);
  if (!d) return { err: 'eval' };
  const [a, h] = String(d.route || '').split('#'); d.route = L.maskPath(a) + (h ? '#' + L.maskPath(h) : '');
  d.ifr = (d.ifr || []).map((x) => L.maskPath(x));
  if (await isLoginPage().catch(() => false)) d.login = 1;
  return d;
}
// ضغطة تنقّل على عنصر قائمة بالنص (رابط/عنصر قائمة — مش زرار جوه نموذج). الحارس بيمنع أي كتابة أصلاً.
async function navText(texts, ms) {
  for (const t of texts) {
    const l = page.locator('a, [role="menuitem"], [role="link"], li, mat-list-item, .menu-item, .nav-item, span, div').filter({ hasText: t });
    const n = Math.min(await l.count().catch(() => 0), 30);
    for (let i = n - 1; i >= 0; i--) {   // الأعمق الأول (أقرب عنصر للنص)
      const e = l.nth(i); if (!(await e.isVisible().catch(() => false))) continue;
      const tag = await e.evaluate((el) => ({ t: el.tagName, n: (el.innerText || '').trim().length, inForm: !!el.closest('form'), btn: !!el.closest('button') })).catch(() => null);
      if (!tag || tag.inForm || tag.btn || tag.n > 40) continue;
      try { await e.click({ timeout: ms || 4000 }); return t; } catch { /* */ }
    }
  }
  return '';
}

// ===== (V4.896 · 672) حركات البطاقات — قراءة بس: روابط GET لصفحات «البطاقات» + التقاط ردود تطبيق البنك نفسه (زي txNav). الإيقاف: BM_CARDS=0 · p2.bm_cards (القاعدة بترجّع off) =====
//  البوابة: القائمة «البطاقات» ⇒ بطاقات الخصم ⇒ صفحة البطاقة /cards/debit-cards/<id>/transactions (تبويب «حركات البطاقة» — «آخر 100 حركة» افتراضي).
//  ممنوع أي ضغطة بتكتب (تجميد/حدود/PIN/…) — الضغطة الوحيدة المسموحة تبويب «حركات البطاقة» لو الصفحة ما جابتش الحركات لوحدها، والحارس بيمنع أي طلب غير GET أصلاً.
//  «أظهر الحركات المرفوضة»: من غير تقليب الزرار في الشاشة — لو رابط الحركات فيه بارامتر GET للمرفوضة بنطلب نفس الرابط بالقيمة التانية (GET مباشر بنفس الرؤوس).
//  الميزانية ≈40 ث (BM_CARDS_MS): لو عدّت بنكمّل اللي اتجمع ونسيب الباقي للمزامنة الجاية. التقرير: أعداد + أسماء حقول + مسارات مقنّعة بس (الأرقام المقنّعة/الأوصاف/أرقام الموافقة بتتسجّل كسر).
const CARDS = { on: env.BM_CARDS !== '0', run: false, list: null, listEp: '', cur: null, txUrl: '', eps: [], v905: env.BM_CARDS_V905 !== '0' };   // v905: قائمة/حركات بالـAPI الموثّق + من غير «/cards» (Access Denied) — الإيقاف BM_CARDS_V905=0
let CARDROWS = [];
const CARD_MASK_RE = /^[0-9]{0,6}[*Xx•]{4,12}[0-9]{4}$/;   // (V4.898) كمان «************1854» و«XXXX-XXXX-XXXX-1854» (بعد شيل المسافات والشَرط)
function cardMaskOf(x) {   // رقم البطاقة المقنّع زي ما البوابة بتعرضه (498814******1854) — من حقل اسمه فيه card/pan/number/mask، وإلا أي قيمة بالشكل ده
  if (!x || typeof x !== 'object') return '';
  const ks = Object.keys(x).sort((a, b) => (/card|pan|mask|number/i.test(b) ? 1 : 0) - (/card|pan|mask|number/i.test(a) ? 1 : 0));
  for (const k of ks) { const v = x[k]; if (typeof v === 'string' || typeof v === 'number') { const s = String(v).replace(/[\s-]/g, ''); if (CARD_MASK_RE.test(s)) return s; } }
  return '';
}
const cardPick = (x, re) => { for (const k of Object.keys(x)) { const v = x[k]; if (re.test(k) && v != null && v !== '' && typeof v !== 'object') return v; } return null; };
// (V4.906) أسماء حقول أوسع لمبلغ الحركة ورقم البطاقة (الردّ الحقيقي لـcards/debit لسه ما اتشافش — الموثّق: maskedCardNumber/linkedBankAccount/status/cardHolderName من غير id صريح)
//  الإيقاف: BM_CARDS_KEYS=0 ⇒ الأسماء القديمة بالظبط
const CARD_KEYS = env.BM_CARDS_KEYS !== '0';
const CARD_AMT_RE = CARD_KEYS ? /^(amount|amt|transactionamount|txnamount|value|transactionamt|txnamt|trxamount|trxamt|trnamount|tranamount|billingamount|billamount|billingamt|originalamount|origamount|localamount|amountlocal|amountinlocalcurrency|localcurrencyamount|settlementamount|settledamount|postedamount|debitamount|cardamount|amountvalue)$/i : /^(amount|amt|transactionamount|txnamount|value)$/i;
const CARD_ID_RE = CARD_KEYS ? /^(card_?id|id|cardreference|cardref|token|cardtoken|referencenumber|cardkey|cardidentifier|cardnumberid|cardtokenid|cardseq(uence)?(no|number)?|cardserial(no|number)?|serialnumber|encryptedcardnumber|cardnumberencrypted|encryptedpan|pantoken|cardnumber|cardno|pan)$/i : /^(cardid|id|cardreference|cardref|token|cardtoken|referencenumber)$/i;
function cardIdOf(x, mask) {   // أول قيمة مطابقة مش هي الرقم المقنّع نفسه (رقم مقنّع ما ينفعش يبقى :cardId)
  for (const k of Object.keys(x)) { const v = x[k]; if (!CARD_ID_RE.test(k) || v == null || v === '' || typeof v === 'object') continue; const t = String(v).trim(); if (!t || t.length > (CARD_FLAT ? 400 : 80)) continue; if (CARD_KEYS && (/[*•]|X{3,}|x{3,}/.test(t) || t.replace(/[\s-]/g, '') === mask)) continue; return t; }
  return '';
}
const cardHasAmt = (x) => x && typeof x === 'object' && cardPick(x, CARD_AMT_RE) != null;
function mapCardTx(x, mask, rejHint) {
  const s = (v, n) => (v == null ? '' : String(v).replace(/\s+/g, ' ').trim().slice(0, n));
  const id = s(cardPick(x, /^(transactionid|txnid|txid|id|transactionreference|referencenumber|rrn)$/i), 60);
  const at = s(cardPick(x, /date|time|^at$/i), 60);
  const desc = s(cardPick(x, /desc|narrat|detail|^text$|title|remark/i), 300);
  const merchant = s(cardPick(x, /merchant|payee|store/i), 120);
  const approval = s(cardPick(x, /approv|auth(orization)?code|authcode/i), 20);
  const cur = s(cardPick(x, /curr|ccy/i), 6);
  let amount = cardPick(x, CARD_AMT_RE);
  if (typeof amount === 'string') { const m = amount.replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x660)).match(/-?\d[\d,]*(\.\d+)?/); amount = m ? Number(m[0].replace(/,/g, '')) * (/-/.test(amount) ? (m[0].startsWith('-') ? 1 : -1) : 1) : null; }
  if (typeof amount !== 'number' || !Number.isFinite(amount)) amount = null;
  const ind = s(cardPick(x, /^(drcr|dr_cr|indicator|debitcredit|crdr|transactiontype|txntype|type)$/i), 20);
  if (amount != null && amount > 0 && /^(d|dr|debit|purchase|withdrawal)$/i.test(ind)) amount = -amount;   // الخصم بالسالب
  const stRaw = s(cardPick(x, /status|state|result|response/i), 30);
  // (V4.898) معلّقة = حجز على البطاقة لسه ما اتسوّاش (ده اللي بيظهر «تحت التسوية» في رصيد الحساب) — الحالة أو علم settled/posted=false
  const stl = cardPick(x, /^(settled|issettled|posted|isposted|cleared|iscleared|settlementflag)$/i);
  const pend = env.BM_CARDS_PEND !== '0' && (/pend|hold|unsettl|not.?settl|in.?process|reserv|block(ed)?.?amount|authori[sz]ed.?only|memo/i.test(stRaw) || stl === false || /^(false|n|no|0)$/i.test(String(stl == null ? '' : stl)));
  const status = /reject|declin|fail|denied/i.test(stRaw) ? 'rejected' : pend ? 'pending' : stRaw ? 'accepted' : (rejHint ? 'rejected' : 'accepted');
  const o = { card: mask, network: CARDS.cur ? CARDS.cur.net : '', at, desc, amount, cur: cur.replace(/[^A-Za-z]/g, '').slice(0, 3) || (typeof cardPick(x, /^(amount|amt)$/i) === 'string' ? (String(cardPick(x, /^(amount|amt)$/i)).match(/[A-Z]{3}/) || [''])[0] : ''), status };
  if (id) o.id = id; if (merchant) o.merchant = merchant; if (approval) o.approval = approval;
  if (CARDS.cur && CARDS.cur.label) o.label = CARDS.cur.label;
  for (const v of [id, desc, merchant, approval]) addSecret(v);
  return o;
}
function cardKey(m) { return m.card + '|' + (m.id ? 'i:' + m.id : 'h:' + [m.at, m.amount, m.approval || '', m.desc].join('|')); }
function cardPut(m, rejHint) {
  if (!m.card || (!m.id && !m.desc && m.amount == null) || CARDROWS.length >= 3000) return;
  const k = cardKey(m), i = CARDROWS.findIndex((r) => cardKey(r) === k);
  if (i < 0) { CARDROWS.push(m); return; }
  if (!rejHint && m.status !== CARDROWS[i].status && /reject/.test(m.status)) CARDROWS[i].status = m.status;   // نفس الحركة ظهرت مرفوضة بحالة صريحة
}
// (V4.911) رد البوابة الحقيقي (job 370–372): data.debitCardList[] = { pan, cardHolderName, corporateName, cardDetails: { maskedCardNumber, cardType, cardDescription, … }, linkedBankAccount, status, accountType, … }
//  ⇒ الرقم المقنّع جوه cardDetails (مش في أول مستوى) فالقائمة ما كانتش بتتعرف (verdict api-shape) · pan = الرقم الداخلي لـ:cardId
//  cardFlat: الحقول البسيطة في أول مستوى + حقول الكائنات المتداخلة (مستوى واحد) لو الاسم مش موجود فوق. الإيقاف BM_CARDS_FLAT=0
const CARD_FLAT = env.BM_CARDS_FLAT !== '0';
function cardFlat(x) {
  if (!CARD_FLAT || !x || typeof x !== 'object' || Array.isArray(x)) return x;
  const o = {}; for (const k of Object.keys(x)) { const v = x[k]; if (v == null || typeof v !== 'object') o[k] = v; }
  for (const k of Object.keys(x)) { const v = x[k]; if (v && typeof v === 'object' && !Array.isArray(v)) for (const kk of Object.keys(v)) { const vv = v[kk]; if (!(kk in o) && (vv == null || typeof vv !== 'object')) o[kk] = vv; } }
  return o;
}
const cardIdShape = (t) => { const s = String(t || ''); return s ? 'len' + s.length + ':' + (/^\d+$/.test(s) ? 'dig' : /^[0-9a-f-]+$/i.test(s) ? 'hex' : /^[A-Za-z0-9+/=_-]+$/.test(s) ? 'b64' : 'oth') : ''; };   // شكل الرقم الداخلي من غير قيمته (تشخيص)
function cardsSeen(p, u, b, post) {
  const fa = findArr(b), mp = L.maskPath(p);
  if (CARDS.eps.length < 20) CARDS.eps.push({ ep: mp, q: L.paramNames(u), n: fa ? fa.a.length : null, at: fa ? fa.at : '', keys: fa ? keysOf(fa.a.find((x) => x && typeof x === 'object') || {}) : keysOf(b).slice(0, 30) });
  if (!fa || !fa.a.length) return;
  const objs = fa.a.filter((x) => x && typeof x === 'object').map(cardFlat);
  if (!objs.length) return;
  for (const x of objs) noteValues(x);
  const masks = objs.map(cardMaskOf), hasAmt = objs.some(cardHasAmt);
  if (!hasAmt && masks.some(Boolean)) {   // قائمة البطاقات
    if (!CARDS.list) {
      CARDS.list = objs.map((x, i) => ({ mask: masks[i], net: String((CARD_FLAT && cardPick(x, /^(network|cardnetwork|scheme|cardscheme|brand|cardbrand|cardtype)$/i)) || cardPick(x, /network|scheme|brand|cardtype|type/i) || '').replace(/\s+/g, ' ').trim().slice(0, 20), label: String(cardPick(x, /name|label|nick|holder|alias|product/i) || '').trim().slice(0, 80), id: cardIdOf(x, masks[i]) }))
        .filter((c) => c.mask).slice(0, 10);
      if (CARD_KEYS && CARDS.list.some((c) => !c.id)) CARDS.noid = keysOf(objs[0]).slice(0, 20);   // (V4.906) بطاقة من غير رقم داخلي ⇒ أسماء الحقول بس (تشخيص) — من غيره مفيش استعلام حركات
      CARDS.listEp = mp; if (CARD_FLAT) CARDS.idShape = CARDS.list.map((c) => cardIdShape(c.id));
      for (const c of CARDS.list) { addSecret(c.mask); addSecret(c.label); addSecret(c.id); }
    }
    return;
  }
  if (hasAmt && CARDS.cur) {   // حركات البطاقة الحالية (رد التطبيق نفسه) — الرابط كامل عشان المرفوضة
    if (!post) CARDS.txUrl = u; else CARDS.post = (CARDS.post || 0) + 1;   // (V4.898) المرفوضة بالـGET بس — رد POST ما نكرروش
    for (const x of objs) cardPut(mapCardTx(x, cardMaskOf(x) || CARDS.cur.mask, false), false);
  }
}
async function cardsRejected(c, C) {
  const u = new URL(CARDS.txUrl); let k = null;
  for (const [key, val] of u.searchParams) if (/reject|declin/i.test(key) && /^(false|0|no|n)$/i.test(val)) k = [key, val === '0' ? '1' : 'true'];
  if (!k) { C.rej_param = 'none'; return; }
  u.searchParams.set(k[0], k[1]); const url = u.toString(); assertAllowed('GET', url);
  const rs = await ctx.request.get(url, { headers: reqHeaders(), timeout: 15000, failOnStatusCode: false, maxRedirects: 0 });
  const st = rs.status(); let j = null; try { j = await rs.json(); } catch { /* */ } await rs.dispose();
  C.rej_param = k[0]; C.rej_http = st;
  if (st < 400 && j) { const fa = findArr(j); if (fa) for (const x0 of fa.a) if (x0 && typeof x0 === 'object') { const x = cardFlat(x0); noteValues(x); cardPut(mapCardTx(x, cardMaskOf(x) || c.mask, true), true); } }
}
async function cardsRead() {
  if (!CARDS.on || timedOut || !LOGGED_IN) { R.cards = { st: CARDS.on ? 'skip' : 'off' }; log('cards ' + R.cards.st); return; }
  const prev = curPage; curPage = 'cards'; const t0 = Date.now(), C = R.cards = { st: 'run', n_cards: 0, n_tx: 0, rej: 0, nav: [] }; CARDS.run = true;
  const DIAG = env.BM_DIAG !== '0'; if (DIAG) PH.net = []; const diags = [];   // (V4.898) تشخيص «مفيش بطاقات» ولا «المسار غلط». الإيقاف: BM_DIAG=0
  const bMs = Number(env.BM_CARDS_MS) || (SCOPE === 'cards' ? 100000 : 40000), budget = () => Date.now() - t0 < bMs && !timedOut;   // (V4.914) زرار البطاقات ⇒ ميزانية أكبر
  const waitCards = (ms) => page.waitForResponse((r) => /\/api\/corporate\//i.test(r.url()) && /card/i.test(r.url()) && (r.request().method() === 'GET' || (r.request().method() === 'POST' && L.guard('POST', r.url(), ORIGIN).rule === 'card-transactions')) && r.status() < 400, { timeout: ms }).then(() => true, () => false);
  try {
    // ① قائمة بطاقات الخصم — بالرابط المباشر (GET) زي صفحات التحويلات
    // (V4.905) job 259/260: «/cards» لوحدها بترجّع صفحة «Access Denied» من سيرفر البنك (مش التطبيق) ⇒ القائمة الجانبية بتختفي وما نلاقيش «البطاقات» ⇒ ما بنفتحهاش تاني
    for (const rt of CARDS.v905 ? ['/bmonlinebusiness/cards/debit-cards'] : ['/bmonlinebusiness/cards/debit-cards', '/bmonlinebusiness/cards']) {
      if (!budget() || CARDS.list) break;
      const p = waitCards(8000); let navErr = false;
      try { await page.goto(ORIGIN + rt, { waitUntil: 'domcontentloaded', timeout: 20000 }); } catch { navErr = true; }
      const got = navErr ? false : await p; await sleep(got ? 600 : 300);
      C.nav.push(rt.split('/').pop() + (navErr ? ':err' : got ? ':ok' : ':ok0'));
      if (DIAG && !CARDS.list && !navErr) { await sleep(1200); diags.push({ at: rt.split('/').pop(), ...(await pageDiag()) }); }
    }
    // (V4.905) قائمة البطاقات من الـAPI الموثّق (ENDPOINTS.md §4: GET cards/debit/cif/:cif) — GET بس، بنفس رؤوس الجلسة؛ بيفرق بين «مفيش بطاقات» و«مفيش صلاحية» و«المسار غلط»
    if (CARDS.v905 && !CARDS.list && budget() && CIF) {
      const ep = 'cards/debit/cif/' + CIF + '?pageNumber=0&pageSize=10', url = apiUrl(ep);
      try { const { st, j } = await apiGet(ep); C.api_list = st; if (st < 400 && j && typeof j === 'object') cardsSeen(new URL(url).pathname, url, j, false); else if (j && typeof j === 'object') C.api_err = cardsErrMsg(j); }
      catch (e) { if (e instanceof Stop) throw e; C.api_list = 'err'; }
    }
    if (CARDS.v905 && !CARDS.list && budget() && C.api_list !== 200) {   // (V4.905) الصفحة اللي فاتت فاضية ⇒ نرجع للرئيسية (القائمة الجانبية موجودة) قبل ما ندوّر على «البطاقات»
      try { await page.goto(ORIGIN + '/bmonlinebusiness/cust-eng/dashboard', { waitUntil: 'domcontentloaded', timeout: 20000 }); await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {}); C.nav.push('home'); } catch { C.nav.push('home:err'); }
    }
    if (!CARDS.list && budget() && !(CARDS.v905 && C.api_list === 200)) {   // رابط «البطاقات» في القائمة الجانبية (تنقّل GET عادي) — من غير أي زرار تاني
      const e = await firstVisible(['a:has-text("البطاقات")', 'a[href*="card" i]', '[id*="sidenav"][id*="card" i]']);
      if (e) { const p = waitCards(8000); try { await e.click({ timeout: 4000 }); } catch { /* */ } const got = await p; await sleep(600); C.nav.push('link:' + (got ? 'ok' : 'ok0')); if (DIAG && !CARDS.list) diags.push({ at: 'link', ...(await pageDiag()) }); }
      else if (DIAG && budget()) {   // (V4.898) القائمة: «البطاقات» ⇐ «بطاقات الخصم» كنص في أي عنصر قائمة (تنقّل بس)
        const t1 = await navText(['البطاقات', 'Cards']); if (t1) { await sleep(800); const p = waitCards(8000); const t2 = await navText(['بطاقات الخصم', 'Debit Cards']); const got = await p; await sleep(600); C.nav.push('menu:' + (t2 ? 'sub' : 'top') + (got ? ':ok' : ':ok0')); if (!CARDS.list) diags.push({ at: 'menu', ...(await pageDiag()) }); }
        else C.nav.push('menu:none');
      }
    }
    if (!CARDS.list) {
      C.st = 'none'; C.eps = CARDS.eps; C.ms = Date.now() - t0;
      if (DIAG) { C.net = PH.net; C.diag = diags.slice(0, 4); const v = cardsVerdict(C, diags); C.verdict = v[0]; if (v[1]) C.why = v[1]; }
      PH.net = null; log('cards none' + (C.verdict ? ' verdict=' + C.verdict + (C.why ? ':' + C.why : '') : '')); return;
    }
    C.n_cards = CARDS.list.length; C.list_ep = CARDS.listEp;
    // ② لكل بطاقة: صفحة الحركات بالرابط (آخر 100 حركة = افتراضي البوابة) ⇒ لو الحركات ما جتش لوحدها: تبويب «حركات البطاقة»
    for (const c of CARDS.list) {
      if (!budget()) { C.cut = true; break; }
      CARDS.cur = c; CARDS.txUrl = ''; const n0 = CARDROWS.length;
      if (c.id) { const p = waitCards(10000); let ok = false; try { await page.goto(ORIGIN + '/bmonlinebusiness/cards/debit-cards/' + encodeURIComponent(c.id) + '/transactions', { waitUntil: 'domcontentloaded', timeout: 20000 }); ok = await p; } catch { /* */ } await sleep(ok ? 700 : 300); C.nav.push('card:' + (ok ? 'ok' : 'ok0')); }
      // (V4.918) job 425: صفحة البطاقة بعتت طلب الحركات بعد ما خطوة البطاقات خلصت (اتمنع cards-not-running) ⇒ نستنى طلب الصفحة نفسه (ردّه بيتقري + جسمه بيتعاد بفترة أطول). الإيقاف: BM_CARDS_PAGEWAIT=0
      if (CARDROWS.length === n0 && !CARDS.pageBody && c.id && env.BM_CARDS_PAGEWAIT !== '0' && budget()) {
        // (V4.918 · مراجعة الاختبار الشامل) الانتظار ما ياكلش وقت الاستعلام المباشر بعده: نسيب ≥ 15 ث من ميزانية البطاقات (المزامنة العادية 40 ث)
        const w = Math.min(Math.max(3000, Math.min(40000, Number(env.BM_CARDS_PAGEWAIT) || 20000)), bMs - (Date.now() - t0) - 15000);
        const got = w < 3000 ? false : await page.waitForResponse((r) => r.request().method() === 'POST' && L.guard('POST', r.url(), ORIGIN).rule === 'card-transactions', { timeout: w }).then(() => true, () => false);
        if (got) await sleep(600); C.nav.push('pagewait:' + (got ? 'ok' : w < 3000 ? 'skip' : 'none'));
      }
      if (CARDROWS.length === n0 && budget() && !(CARDS.pageBody && env.BM_CARDS_NOTAB !== '0')) {   // (922) الصفحة بعتت طلب الحركات خلاص ⇒ التبويب كان انتظار 8 ث على الفاضي
        const tab = await firstVisible(['[role="tab"]:has-text("حركات البطاقة")', 'a:has-text("حركات البطاقة")', 'button:has-text("حركات البطاقة")', 'li:has-text("حركات البطاقة")', 'div[id*="tab-header"]:has-text("حركات البطاقة")']);
        if (tab) { const p = waitCards(8000); try { await tab.click({ timeout: 4000 }); } catch { /* */ } const ok = await p; await sleep(600); C.nav.push('tab:' + (ok ? 'ok' : 'ok0')); }
      }
      if (CARDS.v905 && CARDROWS.length === n0 && !CARDS.txUrl && c.id && budget()) { try { await cardsTxApi(c, C); } catch (e) { if (e instanceof Stop) throw e; C.tx_api = (C.tx_api || []).concat(['err']); } }   // (V4.905) التطبيق ما جابش الحركات ⇒ نفس استعلام البوابة مباشرة
      c.n = CARDROWS.length - n0;
      // ③ المرفوضة: بارامتر GET في رابط الحركات لو موجود (من غير تقليب الزرار)
      if (CARDS.txUrl && budget()) { try { await cardsRejected(c, C); } catch (e) { if (e instanceof Stop) throw e; C.rej_err = safeErr(e); } }
    }
    CARDS.cur = null;
    C.n_tx = CARDROWS.length; C.rej = CARDROWS.filter((r) => r.status === 'rejected').length; C.pend = CARDROWS.filter((r) => r.status === 'pending').length; if (CARDS.post) C.post = CARDS.post; C.cards = CARDS.list.map((c) => ({ net: c.net, n: c.n || 0, id: !!c.id })); if (CARDS.idShape) C.id_shape = CARDS.idShape; if (CARDS.noid) { C.noid_keys = CARDS.noid; C.noid = CARDS.list.filter((c) => !c.id).length; }   /* (من bank-fix 19/12) عدد البطاقات من غير معرّف */ C.eps = CARDS.eps; C.st = 'ok'; C.verdict = 'ok'; C.ms = Date.now() - t0;
    log('cards ok n_cards=' + C.n_cards + ' n_tx=' + C.n_tx + ' rej=' + C.rej + ' pend=' + C.pend + ' ms=' + C.ms);
  } finally { CARDS.run = false; curPage = prev; PH.net = null; }
}
// (V4.905) رسالة خطأ البنك (نص ثابت زي «Invalid date format») — من غير أرقام
function cardsErrMsg(j) { const m = j && typeof j === 'object' ? (cardPick(j, /^(message|errormessage|errordescription|description|error|msg|statusdescription|code|errorcode|statuscode)$/i) || (j.error && typeof j.error === 'object' ? cardPick(j.error, /message|description|code/i) : '') || (j.status && typeof j.status === 'object' ? cardPick(j.status, /message|description|code/i) : '')) : ''; return scrubOut(String(m || '')).replace(/\d{3,}/g, '#').slice(0, 80); }
// (V4.905) حركات البطاقة بالاستعلام الموثّق (ENDPOINTS.md §4: POST cards/debit/transaction/log/:cif/:cardId) — مسموح بس جوه خطوة البطاقات (CARDS.run) والإيقاف BM_CARDS_POST=0.
//  ≤ 3 نداءات للبطاقة: الفترة بصيغة ISO ⇒ لو اترفضت (4xx) نفس الطلب بـDD/MM/YYYY ⇒ لو نجح: نفس الفترة بالمرفوضة (rejected:true). body استعلام بس (فترة/نوع/عدد/مرفوضة) — مفيش أي تغيير.
// (V4.916) شكل طلب البوابة (أسماء الحقول + شكل القيمة من غير أرقام) — للتقرير
function cardsBodyShape(b) { const o = {}; for (const k of Object.keys(b || {}).slice(0, 15)) { const v = b[k]; o[k] = typeof v === 'number' ? (v > 1e11 ? 'epoch' : 'n') : typeof v === 'boolean' ? v : v == null ? 'null' : typeof v === 'string' ? (/^[A-Z_]{1,15}$/.test(v) ? v : v.replace(/\d/g, '9').slice(0, 24)) : typeof v; } return o; }
// تاريخ بنفس شكل عيّنة البوابة: ISO (+وقت) · DD/MM/YYYY · DD-MM-YYYY · epoch ms
function cardsDateLike(sample, iso, end) {
  if (typeof sample === 'number') return new Date(iso + (end ? 'T23:59:59' : 'T00:00:00') + '+02:00').getTime();
  const s = String(sample || ''), d = iso.slice(8, 10), m = iso.slice(5, 7), y = iso.slice(0, 4);
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return iso + (s.length > 10 ? (end ? s.slice(10).replace(/\d{2}:\d{2}:\d{2}/, '23:59:59') : s.slice(10).replace(/\d{2}:\d{2}:\d{2}/, '00:00:00')) : '');
  if (/^\d{2}\/\d{2}\/\d{4}/.test(s)) return d + '/' + m + '/' + y + s.slice(10);
  if (/^\d{2}-\d{2}-\d{4}/.test(s)) return d + '-' + m + '-' + y + s.slice(10);
  return iso;
}
async function cardsTxPage(c, C, ep, url, p, days) {   // طلب البوابة نفسه (نفس الحقول والقيم) + فترة days يوم + عدد 100 — POST واحد (والمرفوضة لو فيه حقل ليها)
  const B = CARDS.pageBody, to = cairoToday(), from = addDays(to, -days), b = { ...B }; let dk = 0;
  for (const k of Object.keys(b)) {
    if (/^(from|start)/i.test(k) && /date|time|^from$|^start$/i.test(k)) { b[k] = cardsDateLike(B[k], from, false); dk++; }
    else if (/^(to|end)/i.test(k) && /date|time|^to$|^end$/i.test(k)) { b[k] = cardsDateLike(B[k], to, true); dk++; }
    else if (/number|size|count|limit/i.test(k) && typeof B[k] === 'number') b[k] = Math.max(B[k], 100);
  }
  C.page_body = cardsBodyShape(B); C.page_dk = dk;
  const r = await apiPost(ep, b); guardBump('allowed', 'POST', url, 'card-transactions'); C.tx_api = (C.tx_api || []).concat(['pg' + r.st]);
  if (r.st >= 400) { if (r.j) C.tx_err = cardsErrMsg(r.j); return false; }
  if (!r.j || typeof r.j !== 'object') return false;
  const n0 = CARDROWS.length; cardsSeen(p, url, r.j, true); C.tx_fmt = 'page';
  if (CARDROWS.length === n0) { C.tx_jk = keysOf(r.j).slice(0, 20); return true; }
  const rk = Object.keys(B).find((k) => /reject|declin/i.test(k) && typeof B[k] === 'boolean');
  if (rk && budgetOk()) { const rr = await apiPost(ep, { ...b, [rk]: !B[rk] }); guardBump('allowed', 'POST', url, 'card-transactions'); C.tx_api = C.tx_api.concat(['pgr' + rr.st]);
    if (rr.st < 400 && rr.j) { const fa = findArr(rr.j); if (fa) for (const x0 of fa.a) { const x = cardFlat(x0); if (x && typeof x === 'object' && cardHasAmt(x)) { noteValues(x); cardPut(mapCardTx(x, cardMaskOf(x) || c.mask, true), true); } } } }
  return true;
}
const budgetOk = () => !timedOut;
async function cardsTxApi(c, C) {
  if (!CARDS.run || env.BM_CARDS_POST === '0' || !CIF) { C.tx_api = (C.tx_api || []).concat(['off']); return; }
  const ep = 'cards/debit/transaction/log/' + CIF + '/' + encodeURIComponent(c.id), url = apiUrl(ep), p = new URL(url).pathname;
  const g = L.guard('POST', url, ORIGIN); if (!g.ok || g.rule !== 'card-transactions') { C.tx_api = (C.tx_api || []).concat(['guard:' + g.rule]); return; }
  const days = Math.max(1, Math.min(90, Number(env.BM_CARDS_DAYS) || (SCOPE === 'cards' ? 90 : 30))), to = cairoToday(), from = addDays(to, -days);
  if (CARDS.pageBody && env.BM_CARDS_PAGEBODY !== '0') { if (await cardsTxPage(c, C, ep, url, p, days)) return; }   // (V4.916) طلبنا القديم كان بيترفض 400 (job 412–414) ⇒ نعيد طلب البوابة نفسه بفترة أطول
  const dmy = (iso) => iso.slice(8, 10) + '/' + iso.slice(5, 7) + '/' + iso.slice(0, 4);
  const body = (f, t, rej) => ({ fromDate: f, toDate: t, transactionType: env.BM_CARDS_TXTYPE || 'ALL', numberOfTransactions: 100, rejected: rej });
  const fire = async (b) => { const r = await apiPost(ep, b); guardBump('allowed', 'POST', url, 'card-transactions'); C.tx_api = (C.tx_api || []).concat([r.st]); if (r.st >= 400 && r.j) C.tx_err = cardsErrMsg(r.j); return r; };
  let fmt = 'iso', r = await fire(body(from, to, false));
  if (r.st >= 400 && r.st < 500 && r.st !== 401 && r.st !== 403) { fmt = 'dmy'; r = await fire(body(dmy(from), dmy(to), false)); }
  if (r.st >= 400 || !r.j || typeof r.j !== 'object') return;
  C.tx_fmt = fmt; const n0 = CARDROWS.length;
  cardsSeen(p, url, r.j, true);
  if (CARDROWS.length === n0) { C.tx_jk = keysOf(r.j).slice(0, 20); return; }   // رد من غير حركات ⇒ أسماء الحقول بس (تشخيص)
  const rr = await fire(fmt === 'iso' ? body(from, to, true) : body(dmy(from), dmy(to), true));
  if (rr.st < 400 && rr.j) { const fa = findArr(rr.j); if (fa) for (const x0 of fa.a) { const x = cardFlat(x0); if (x && typeof x === 'object' && cardHasAmt(x)) { noteValues(x); cardPut(mapCardTx(x, cardMaskOf(x) || c.mask, true), true); } } }
}
// (V4.898) الحكم: 'empty' = البوابة ردّت قائمة بطاقات فاضية أو الصفحة كاتبة «لا توجد بطاقات» · 'unknown' = ما اتقرتش (السبب في why: login/redirect/http-<code>/no-api)
function cardsVerdict(C, diags) {
  const cardNet = (PH.net || []).filter((k) => /card/i.test(k));
  if (CARDS.eps.some((e) => e.n === 0 && /card/i.test(e.ep))) return ['empty', 'api-0'];
  if (diags.some((d) => (d.empty || []).length && /card|بطاق/i.test(String(d.route) + ' ' + (d.h || []).join(' ') + ' ' + (d.empty || []).join(' ')))) return ['empty', 'page-text'];
  if (typeof C.api_list === 'number' && C.api_list >= 400) return ['unknown', 'api-' + C.api_list];
  if (C.api_list === 200) return ['unknown', 'api-shape'];   // (V4.905) الـAPI ردّ بس مش بشكل قائمة بطاقات معروف (أسماء الحقول في eps)   // (V4.905) الـAPI الموثّق رفض (403 = المستخدم ده ما لوش صلاحية البطاقات)
  if (diags.some((d) => d.login)) return ['unknown', 'login'];
  const bad = cardNet.map((k) => +(k.split(':').pop())).find((c) => c >= 400); if (bad) return ['unknown', 'http-' + bad];
  if (diags.length && diags.every((d) => !/card/i.test(String(d.route)))) return ['unknown', 'redirect'];
  if (!cardNet.length) return ['unknown', 'no-api'];
  return ['unknown', 'no-list'];
}

// ===== (V4.896 · 676) كشف الحساب تلقائياً — المرحلة 2 بقرار المالك الصريح 16/12 («موافق على أتمتة طلب الكشف») =====
//  البوابة: «التقارير والمتابعة ⇐ كشف حساب» (/bmonlinebusiness/statements/account-statement): نموذج (الحساب · نوع «كشف حساب بنكي» · فترة ≤ 90 يوم · Excel · عربي) ⇒ زرار «طلب» = POST واحد
//  ⇒ قائمة الطلبات (معلق ⇒ مكتملة + أيقونة تنزيل GET) — الطلبات بتتمسح بعد 10 أيام.
//  الخطوة (بعد البطاقات): bm_stmt_auto_state(login) ⇒ لكل حساب متتبَّع الفترة جاهزة من القاعدة (قاعدة المالك 17/12: من نهاية آخر كشف مستورد لنفس الحساب −1 يوم احتياطي، أو آخر 90 يوم أول مرة ⇒ النهارده؛
//  متى يتطلب (قاعدة المالك 17/12 «تلقائي عند حدوث تغير في الرصيد + زر يدوي»): تلقائي لو رصيد الحساب الحالي (bm_balances) مختلف عن الرصيد وقت آخر طلب (bal_at_req) أو أول مرة.
//  الخطة بتفصل «ما تعملش طلب جديد» (create:false + wait:'pending'|'nochg'|'nobal'|'off') عن «ما تلمسش الحساب» (skip — بس لما مفيش طلب مفتوح): مع create:false السكربت لسه بيقرا القائمة وينزّل المكتمل، وبيمنع stmtCreate بس.
//  إعداد المدير متوقف (cfg:false) ⇒ مفيش طلب جديد إلا اليدوي (تنزيل بس). معلق أقدم من 3 أيام = منتهي في القاعدة.
//  المتنزّل قبل كده (dl من القاعدة) ما يتنزّلش تاني (وbm_stmt_store بترجّع {same} لو حصل). اليدوي بفترته بالظبط (من غير قصّ)؛ لو البنك رفض الطلب (4xx) ⇒ الصف failed + 'post-4xx | رسالة البنك' ('range-rejected' بس لو الرسالة نفسها عن الفترة).
//  شبكة أمان مستقلة عن الخطة (fail-closed): قبل أي POST حجز في القاعدة (bm_stmt_post_reserve ⇒ عند ≥6 محاولات للحساب أو ≥30 للدخول في 24 ساعة err:'cap' ⇒ ولا ضغطة؛ أي خطأ/انقطاع = ولا ضغطة) وبعده التسجيل (bm_stmt_post_log)؛
//  الخطة كمان بترجّع wait:'cap' (app_config bm_stmt_auto.max_acct_day/max_login_day). والسكربت نفسه ما بيعملش POST مرتين لنفس الحساب في اللفة، و≤6 حسابات محجوزة في اللفة. فشل POST تلقائي بيتسجّل صف failed (ما يتعادش كل مزامنة)؛ فشل التنزيل 3 مرات ⇒ الطلب failed (dl-fail).
//  اليدوي: زرار «📥 اطلب كشف الآن» ⇒ صف queued (bm_stmt_req_manual) ⇒ الخطة بترجّعه manual{id,from,to} والسكربت بيطلبه في المزامنة الجاية حتى لو إعداد المدير التلقائي مقفول (p2 لسه بيوقف الكل)، وبيبعت qid في bm_stmt_req_put عشان الصف يتحوّل لطلب حقيقي.
//  الخطة من القاعدة هي المرجع الوحيد؛ ولو القاعدة قديمة (من غير from/to): آخر حركة − overlap أو آخر back يوم.
//  قراءة القائمة (GET + التقاط رد التطبيق نفسه زي txNav): مكتمل بيغطي الفترة ⇒ تنزيل (GET) ⇒ قراءة (bm_stmt_parse.mjs — نفس بصمة الواجهة والقاعدة) ⇒ bm_stmt_store · معلق ⇒ نستنى اللفة الجاية
//  · ولا واحد ⇒ طلب واحد بس من النموذج الحقيقي (الحارس بيتسلّح لمسار واحد ومرة واحدة — BM_STMT_POST_PATH أو المسار اللي اتعلّم من البوابة؛ أي non-GET تاني بيفضل ممنوع ومسجّل).
//  الحدود: ≤ 1 طلب لكل حساب في اللفة، ≤ 6 طلبات في اللفة، ميزانية BM_STMT_MS (≈90 ث). التنزيل في نفس اللفة لو اكتمل خلال 20 ث، وإلا في اللفة الجاية.
//  الإيقاف: BM_STMT=0 · p2.bm_stmt_auto · إعداد المدير «🤖 طلب كشف الحساب تلقائياً» (القاعدة بترجّع on:false). التقرير R.stmt: أعداد/حالات/آخر 4 أرقام من الحساب بس — من غير أي قيمة.
const STMT = { direct: env.BM_STMT_DIRECT !== '0', api: false, types: new Set(), stx: new Set(), tpl0: null, on: env.BM_STMT !== '0', run: false, armed: null, learned: String(env.BM_STMT_POST_PATH || '').trim(), post: null, eps: [], list: null, listEp: '', listAt: 0, dl2: env.BM_STMT_DL2 !== '0', apipost: env.BM_STMT_APIPOST !== '0', tpl: null, fmt: env.BM_STMT_FMT !== '0', combo: env.BM_STMT_COMBO !== '0' };   // combo (V4.905): قوائم النموذج المخصّصة + خانات التاريخ المخفية — الإيقاف BM_STMT_COMBO=0   // fmt (V4.905): صيغة الطلب من القائمة + قراءة ردود التنزيل الأوسع (data-URI/PDF/HTML/CSV) — الإيقاف BM_STMT_FMT=0   // dl2 (V4.903): تنزيل كل المكتمل + اليدوي ما يعلقش — الإيقاف BM_STMT_DL2=0
// (V4.987 · 892) قواعد طلب الكشف: حد الفترة (من القاعدة/المتعلَّم، وإلا 90) بيتطبّق هنا كمان قبل أي POST · رسالة البنك بتتسجّل من أي شكل رد · قراءة قواعد النموذج (DOM + ردود GET اللي الصفحة حمّلتها) من غير أي طلب جديد. الإيقاف: BM_STMT_RULES=0
const STMT_TYPE = /^[A-Za-z_ -]{2,40}$/.test(String(env.BM_STMT_TYPE || '')) ? String(env.BM_STMT_TYPE) : '';   // (922) نوع الكشف المعروف من شركة تانية (اسم ثابت مش سر)
const SRULE = { on: env.BM_STMT_RULES !== '0', texts: [], attrs: [], api: [], got: { msgs: [], src: [] }, man: 90, auto: 89 };
const STMT_PATH = '/bmonlinebusiness/statements/account-statement';
const STMT_HARD_DENY = /(transfer|payment|\bpay\b|\/pay\/|approv|authori[sz]|beneficiar|otp|\bpin\b|\/pin|execute|initiate|cancel|delete|remove|block|limit|activat)/i;
const STMT_ALLOW_RES = L.ALLOW.filter((a) => a[0] === 'statement-request').map((a) => a[1]);   // (V4.905) كل قواعد طلب الكشف (منها non-financial/statement الحقيقي)
const STMT_ALLOW_RE = { test: (p) => STMT_ALLOW_RES.some((re) => re.test(p)) };
// الحارس: POST طلب الكشف مسموح بس لما stmtAuto يسلّحه (حساب واحد)، لمسار واحد (المحدد/المتعلَّم)، ومرة واحدة لكل تسليح
function stmtGuard(m, u) {
  if (env.BM_STMT_DEBUG) log('stmtGuard ' + m + ' armed=' + JSON.stringify(STMT.armed) + ' learned=' + JSON.stringify(STMT.learned) + ' ' + L.maskUrlForLog(u));
  if (!STMT.armed || STMT.armed.n >= 1 || m !== 'POST' || !sameOrigin(u)) return false;
  let p = ''; try { p = new URL(u).pathname; } catch { return false; }
  if (STMT_HARD_DENY.test(p)) return false;
  if (STMT.learned ? p !== STMT.learned : !(STMT_ALLOW_RE.test(p) && !L.DENY.test(p))) return false;
  STMT.armed.n++; STMT.learned = STMT.learned || p; STMT.post = { p: L.maskPath(p), at: Date.now() };
  return true;
}
function stmtDay(v) {   // أي شكل تاريخ ⇒ YYYY-MM-DD (أو '')
  if (v == null || v === '') return '';
  const s = L.normText(String(v)).trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/); if (m) return m[1] + '-' + m[2] + '-' + m[3];
  m = s.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})/); if (m) return m[3] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2);
  if (typeof v === 'number' && v > 1e11) { const d = new Date(v); return isNaN(d) ? '' : d.toISOString().slice(0, 10); }
  return '';
}
function stmtLearnJson(p, b) {   // رد GET اتحمّل لوحده (الصفحة طلبته): ملف الترجمة ⇒ جمل كشف الحساب بس · رد صفحة الكشف ⇒ حقول الحدود
  if (!SRULE.on || !b || typeof b !== 'object') return;
  if (/\/api\//i.test(p)) { if (SRULE.api.length < 6 && !Array.isArray(b)) SRULE.api.push(b); return; }
  const walk = (o, k, d) => { if (!o || d > 7 || SRULE.texts.length >= 60) return; for (const x of Object.keys(o)) { const v = o[x], kk = k + '.' + x; if (v && typeof v === 'object') walk(v, kk, d + 1); else if (typeof v === 'string' && v.length <= 400 && /statement/i.test(kk) && /\d|تجاوز|تزيد|exceed|max|أقصى/i.test(v)) SRULE.texts.push({ t: v, st: 1 }); } };
  walk(b, '', 0);
}
const stmtPeriodGateSame = (w, A) => { if (!SRULE.on || stmtDays(w) <= SRULE.man) return true; A.st = 'limit'; A.err = 'limit:' + SRULE.man; return false; };   // النموذج اتملى خلاص ⇒ من غير تقصير
async function stmtLearnDom() {   // قراءة بس: رسائل/تلميحات النموذج وحدود خانات التاريخ — ولا ضغطة ولا كتابة
  if (!SRULE.on) return;
  const d = await page.evaluate(() => {
    const bad = (e) => !!e.closest('header, nav, table, [role="table"], [role="navigation"], [id*="table-row"], [class*="sidebar" i], [class*="sidenav" i]');
    const texts = [], attrs = [];
    for (const e of [...document.querySelectorAll('mat-error, mat-hint, small, label, p, span, div, li, [role="alert"], [class*="error" i], [class*="hint" i], [class*="note" i]')].slice(0, 4000)) {
      if (texts.length >= 80) break; if (e.children.length > 3 || bad(e)) continue; const t = String(e.textContent || '').replace(/\s+/g, ' ').trim(); if (t.length >= 8 && t.length <= 300 && !texts.includes(t)) texts.push(t); }
    for (const e of [...document.querySelectorAll('input, [class*="datepicker" i], mat-calendar, bm-datepicker, [min], [ng-reflect-min]')].slice(0, 60)) {
      const nm = String(e.getAttribute('formcontrolname') || e.getAttribute('name') || e.id || '').slice(0, 60);
      if (!/date|from|to|تاريخ/i.test(nm + ' ' + e.className + ' ' + (e.getAttribute('type') || ''))) continue;
      for (const a of [...e.attributes]) if (/min|max/i.test(a.name) && attrs.length < 40) attrs.push({ k: nm + ':' + a.name, v: String(a.value).slice(0, 60) }); }
    return { texts, attrs };
  }).catch(() => null);
  if (!d) return;
  SRULE.texts.push(...d.texts.filter((t) => !SRULE.texts.includes(t))); SRULE.texts = SRULE.texts.slice(-160); SRULE.attrs.push(...d.attrs); SRULE.attrs = SRULE.attrs.slice(-80);
  SRULE.got = L.stmtRules({ texts: SRULE.texts, attrs: SRULE.attrs, api: SRULE.api }, cairoToday()); SRULE.got.msgs = SRULE.got.msgs.map(scrubOut);
  if (SRULE.got.max) { SRULE.man = SRULE.got.max; SRULE.auto = Math.min(89, SRULE.got.max - 1); }
}
async function stmtRulesSave(JOB, S) {   // اللي اتقرا بس · من غير 892 ⇒ بيتجاهل
  const g = SRULE.got; if (!SRULE.on || !(g.max || g.min || g.msgs.length)) return;
  S.rules = { ...(g.max ? { max: g.max } : {}), ...(g.min ? { min: g.min } : {}), msgs: g.msgs.length, src: g.src };
  try { const r = await rpc('bm_stmt_rules_put', { p_job: JOB, p_rules: { ...(g.max ? { max: g.max } : {}), ...(g.min ? { min: g.min } : {}), ...(g.msgs.length ? { msgs: g.msgs } : {}), src: g.src.join('+') } });
    S.rules.save = r.ok && r.data && r.data.ok ? (r.data.same ? 'same' : 'ok') : r.status === 404 ? 'no-892' : 'err'; } catch { S.rules.save = 'err'; }
}
const stmtDays = (w) => Math.round((new Date(w.to) - new Date(w.from)) / 864e5);
// آخر بوابة قبل الإرسال: فترة أطول من الحد أو بتنتهي بعد النهارده ⇒ ولا طلب. التلقائي بيتقصّر، واليدوي بيترفض (من غير تقسيم).
function stmtPeriodGate(w, A) {
  if (!SRULE.on) return true;
  const t = cairoToday();
  if (!w.manual) { const lo = [addDays(w.to, -SRULE.auto), SRULE.got.min || ''].sort().pop(); if (w.from < lo && lo <= w.to) { w.from = lo; A.from = lo; A.days = stmtDays(w); A.cut = true; } }
  if (w.to > t) { A.st = 'limit'; A.err = 'limit:future'; return false; }
  if (stmtDays(w) > SRULE.man) { A.st = 'limit'; A.err = 'limit:' + SRULE.man; return false; }
  if (w.manual && SRULE.got.min && w.from < SRULE.got.min) { A.st = 'limit'; A.err = 'limit:min:' + SRULE.got.min; return false; }
  return true;
}
const cairoToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const addDays = (iso, n) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
function stmtReqOf(x) {   // صف من قائمة الطلبات (رد التطبيق) ⇒ {id, st, acct, from, to, file}
  const id = String(cardPick(x, /^(requestid|request_id|reqid|id|referenceid|referencenumber|reference|refno|requestno|requestnumber|statementid|statementrequestid|code)$/i) || '').trim().slice(0, 80);
  const stRaw = String(cardPick(x, /status|state/i) || '').trim();
  let st = /مكتمل|complet|ready|done|success|finish|avail|generated/i.test(stRaw) ? 'completed' : /معلق|pend|progress|process|wait|new|submit|queue|initiat/i.test(stRaw) ? 'pending' : /fail|error|reject|فشل|مرفوض/i.test(stRaw) ? 'failed' : /expir|منتهي/i.test(stRaw) ? 'expired' : 'other';
  let acct = String(cardPick(x, /^(accountnumber|accountno|account|acct|accountnum|iban|debitaccount|fromaccount)$/i) || '').replace(/\D/g, '');
  if (acct.length < 4) { for (const k of Object.keys(x)) { const v = x[k]; if (typeof v === 'string' && /^[\d\s*Xx•]{8,34}$/.test(v) && /\d{4}$/.test(v)) { acct = v.replace(/\D/g, ''); break; } } }
  const from = stmtDay(cardPick(x, /^(from|fromdate|from_date|startdate|start|datefrom|begin|begindate|periodfrom)$/i)), to = stmtDay(cardPick(x, /^(to|todate|to_date|enddate|end|dateto|until|periodto)$/i));
  const file = String(cardPick(x, /^(url|fileurl|downloadurl|link|downloadlink|filepath|path|file)$/i) || '').trim();
  // (V4.905) صيغة/لغة الطلب من رد القائمة (format/language — قيم ثابتة زي PDF/EXCEL/AR مش سر): PDF/MT940 مش ملف نقدر نقراه ⇒ ما يتنزّلش ويتقفل failed 'fmt-…' (مش «جاهز» على طول)
  const fmtRaw = String(cardPick(x, /^(format|fileformat|filetype|statementformat|extension)$/i) || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 10);
  const lang = String(cardPick(x, /^(language|lang|locale|statementlanguage)$/i) || '').replace(/[^A-Za-z]/g, '').toUpperCase().slice(0, 6);
  const fmt = /PDF/.test(fmtRaw) ? 'pdf' : /MT|940|SWIFT/.test(fmtRaw) ? 'mt940' : /XLS|EXCEL|SHEET/.test(fmtRaw) ? 'xls' : /CSV|TXT/.test(fmtRaw) ? 'csv' : '';
  // (V5.001) كلمة حالة مش معروفة (29/12: طلب اتحوّل من «معلق» لحالة تانية فوقفت متابعته): له ملف ووقت اكتمال ⇒ جاهز · خلص من غير ملف ⇒ فشل بسبب البنك · غير كده لسه بيتجهّز ⇒ معلق (فيتفحص تاني)
  const cl = (v) => String(v ?? '').replace(/\d{4,}/g, '#').replace(/\s+/g, ' ').trim().slice(0, 60), scode = cl(cardPick(x, /^statuscode$/i)), sdesc = cl(cardPick(x, /^statusdescription$/i));
  let why = '';
  if (st === 'other' && env.BM_STMT_STX !== '0') { const fin = !!cardPick(x, /^completedat$/i), fl = !!cardPick(x, /^filelocation$/i); st = fin && fl ? 'completed' : fin ? 'failed' : 'pending'; if (st === 'failed') why = 'bank:' + [cl(stRaw), scode, sdesc].filter(Boolean).join('/'); }
  // (29/12) البنك بيقفل الطلب «مكتمل» من غير ملف لما الفترة مفيهاش حركات (رمز 408) ⇒ فشل بسبب واضح، مش 3 محاولات تنزيل
  if (st === 'completed' && env.BM_STMT_STX !== '0' && (/_408$/.test(scode) || /لم يتم العثور على بيانات|no data/i.test(sdesc))) { st = 'failed'; why = 'bank:no-data'; }
  if (STMT.stx.size < 12) STMT.stx.add([cl(stRaw), scode, sdesc].join('|') + '>' + st);
  const nofmt = STMT.fmt && (fmt === 'pdf' || fmt === 'mt940') ? fmt : '';
  return { id, st, acct, from, to, file: /^(\/|https?:)/.test(file) ? file : '', fmtRaw, lang, ...(nofmt ? { nofmt } : {}), ...(why ? { why } : {}) };
}
function stmtSeen(p, u, b) {   // ردود صفحة الكشف (GET) — قائمة الطلبات بالشكل: مصفوفة عناصر فيها حقل حالة
  const fa = findArr(b), mp = L.maskPath(p);
  if (STMT.eps.length < 20 && !STMT.eps.some((e) => e.ep === mp)) STMT.eps.push({ ep: mp, m: 'GET', q: L.paramNames(u), n: fa ? fa.a.length : null, at: fa ? fa.at : '', keys: fa ? keysOf(fa.a.find((x) => x && typeof x === 'object') || {}).slice(0, 30) : keysOf(b).slice(0, 30) });
  if (!fa) return;
  const objs = fa.a.filter((x) => x && typeof x === 'object');
  if (!objs.length) { if (fa.a.length === 0 && !STMT.list) { STMT.list = []; STMT.listEp = mp; STMT.listAt = Date.now(); } return; }
  if (!objs.some((x) => Object.keys(x).some((k) => /status|state/i.test(k)))) return;
  if (/statement-account-summary/i.test(p)) return;   // (922) قائمة الحسابات (فيها accStatus) مش قائمة طلبات الكشف
  for (const x of objs) noteValues(x);
  for (const x of objs) { const ty = String(cardPick(x, /^statementtype$/i) || ''); if (/^[A-Za-z_ -]{2,40}$/.test(ty) && STMT.types.size < 5) STMT.types.add(ty); }
  const reqs = objs.map(stmtReqOf).filter((r) => r.id);
  for (const r of reqs) { addSecret(r.id); if (r.acct) addSecret(r.acct); }
  // (V4.911) قالب طلب: أول طلب Excel في القائمة (format/language/statementType وشكل التاريخ زي ما البوابة نفسها بتبعتهم) — في الذاكرة بس، مش في التقرير
  { const xl = objs.filter((x) => /XLS|EXCEL/i.test(String(cardPick(x, /^(format|fileformat)$/i) || ''))), t = xl.find((x) => /^AR/i.test(String(cardPick(x, /^(language|lang)$/i) || ''))) || xl[0] || null; if (t) STMT.tpl = { format: cardPick(t, /^(format|fileformat)$/i), language: cardPick(t, /^(language|lang)$/i), statementType: cardPick(t, /^statementtype$/i), date: cardPick(t, /^(startdate|fromdate)$/i) }; }
  if (!STMT.tpl0) { const t0 = objs.find((x) => cardPick(x, /^(startdate|fromdate)$/i)) || null; const xlTok = (objs.map((x) => String(cardPick(x, /^(format|fileformat)$/i) || '')).find((f) => /XLS|EXCEL/i.test(f))) || 'EXCEL';
    STMT.tpl0 = { format: xlTok, language: (objs.map((x) => String(cardPick(x, /^(language|lang)$/i) || '')).find((l) => /^AR/i.test(l))) || 'AR', statementType: t0 ? cardPick(t0, /^statementtype$/i) : null, date: t0 ? cardPick(t0, /^(startdate|fromdate)$/i) : null }; }   // (V4.916) قالب احتياطي
  STMT.list = reqs; STMT.listEp = mp; STMT.listAt = Date.now();
}
const stmtAcctMatch = (ra, acct) => !!ra && (ra === acct || (ra.length >= 4 && ra.length < acct.length && acct.endsWith(ra)));
const stmtCovers = (r, w) => !!(r.from && r.to && r.from <= w.from && r.to >= w.to);
const stmtWaitList = (ms) => page.waitForResponse((r) => /\/api\/corporate\//i.test(r.url()) && /statement|report/i.test(r.url()) && r.request().method() === 'GET' && r.status() < 400, { timeout: ms }).then(() => true, () => false);
async function stmtOpen(S) {   // صفحة الكشف (GET) ⇒ قائمة الطلبات من رد التطبيق
  let pr = stmtWaitList(8000), navErr = false;
  try { await page.goto(ORIGIN + STMT_PATH, { waitUntil: 'domcontentloaded', timeout: 20000 }); } catch { navErr = true; }
  let got = navErr ? false : await pr; await sleep(got ? 700 : 400);
  S.nav.push('page' + (navErr ? ':err' : got ? ':ok' : ':ok0'));
  if (!STMT.list) {   // رابط «كشف حساب» في القائمة (تنقّل GET عادي)
    const e = await firstVisible(['a:has-text("كشف حساب")', 'a[href*="statement" i]', '[id*="sidenav"][id*="statement" i]']);
    if (e) { pr = stmtWaitList(8000); try { await e.click({ timeout: 4000 }); } catch { /* */ } got = await pr; await sleep(700); S.nav.push('link' + (got ? ':ok' : ':ok0')); }
  }
  if (env.BM_DIAG === '0') return;
  // (V4.898) النموذج ممكن يتحمّل متأخر (lazy) ⇒ نستنى شوية · مفيش نموذج ⇒ تشخيص + طرق تنقّل تانية (قائمة «التقارير والمتابعة ⇐ كشف حساب» · تبويب جوه الصفحة) — تنقّل/GET بس
  const D = S.diag = { steps: [] };
  if (await stmtFormReady(8000)) { D.form = 'page'; return; }
  D.steps.push({ at: 'page', ...(await pageDiag()) });
  const t1 = await navText(['التقارير والمتابعة', 'التقارير', 'Reports']);
  if (t1) { await sleep(900); pr = stmtWaitList(8000); const t2 = await navText(['كشف حساب', 'كشف الحساب', 'Account Statement']); got = await pr; S.nav.push('menu:' + (t2 ? 'sub' : 'top') + (got ? ':ok' : ':ok0')); if (await stmtFormReady(6000)) { D.form = 'menu'; return; } D.steps.push({ at: 'menu', ...(await pageDiag()) }); }
  else S.nav.push('menu:none');
  const tab = await firstVisible(['[role="tab"]:has-text("طلب")', '[role="tab"]:has-text("كشف")', '.mat-tab-label:has-text("طلب")', '.mat-tab-label:has-text("كشف")', '[role="tab"]:has-text("Request")', '[role="tab"]:has-text("Statement")']);
  if (tab) { try { await tab.click({ timeout: 4000 }); } catch { /* */ } await sleep(900); S.nav.push('tab'); if (await stmtFormReady(6000)) { D.form = 'tab'; return; } D.steps.push({ at: 'tab', ...(await pageDiag()) }); }
  D.form = 'none'; S.need = 'form';
}
// فيه نموذج طلب الكشف ظاهر؟ (قايمة/كومبو/خانة تاريخ) — قراءة بس
async function stmtFormReady(ms) {
  // نموذج الكشف = خانة تاريخ أو خانة جوه <form> — مش أي قايمة (زي قايمة العملة في كارت الرئيسية)
  const sel = 'input[type="date"], mat-datepicker-toggle, mat-date-range-input, p-calendar, [formcontrolname*="date" i], [formcontrolname*="from" i], input[placeholder*="تاريخ"], input[placeholder*="date" i], form select, form mat-select, form ng-select, form [role="combobox"], form p-dropdown, form input:not([type="hidden"])';
  // (898) خانة في محتوى الصفحة نفسها — مش قايمة الحساب/العملة اللي في الهيدر أو القايمة الجانبية (موجودة في كل الصفحات)
  const fn = (q) => [...document.querySelectorAll(q)].some((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && !e.closest('header, nav, mat-toolbar, .navbar, [role="banner"], [role="navigation"], [class*="header" i], [class*="topbar" i], [class*="sidebar" i], [class*="sidenav" i]'); });
  try { await page.waitForFunction(fn, sel, { timeout: ms, polling: 400 }); return true; } catch { return false; }
}
async function stmtReload() { if (STMT.api) { await stmtApiList(R.stmt || {}); return; } const pr = stmtWaitList(8000); try { await page.reload({ waitUntil: 'domcontentloaded', timeout: 20000 }); } catch { /* */ } await pr; await sleep(600); }
// وصف النموذج من غير قيم (أسماء/أنواع بس) — للتقرير وقت ما حاجة تنقص
async function stmtFormShape() {
  return page.evaluate(() => {
    const safe = (s) => String(s || '').replace(/\d{4,}/g, '#').slice(0, 40);
    return { sel: [...document.querySelectorAll('select')].slice(0, 10).map((s) => ({ nm: safe(s.getAttribute('formcontrolname') || s.name || s.id), n: s.options.length })),
      inp: [...document.querySelectorAll('input')].slice(0, 12).map((i) => ({ nm: safe(i.getAttribute('formcontrolname') || i.name || i.id || i.placeholder), t: i.type })),
      combo: document.querySelectorAll('[role="combobox"], mat-select, ng-select, .ng-select').length,
      btn: [...document.querySelectorAll('button')].slice(0, 15).map((b) => safe(b.textContent.trim())).filter(Boolean) };
  }).catch(() => null);
}
async function stmtSelect(kind, re, miss) {   // قائمة select اللي فيها خيار مطابق ⇒ اختياره (النموذج الحقيقي)
  const sels = page.locator('select'); const n = Math.min(await sels.count().catch(() => 0), 10);
  for (let i = 0; i < n; i++) {
    const s = sels.nth(i); if (!(await s.isVisible().catch(() => false))) continue;
    const opts = await s.evaluate((el) => [...el.options].map((o) => ({ v: o.value, t: String(o.textContent || '').replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x660)).replace(/\s+/g, ' ').trim() }))).catch(() => []);
    const o = opts.find((x) => re.test(x.t) || re.test(x.v));
    if (!o) continue;
    try { await s.selectOption(o.v !== '' ? { value: o.v } : { label: o.t }, { timeout: 4000 }); return true; } catch { /* */ }
  }
  miss.push(kind); return false;
}
// (V4.905) قوائم البوابة الحقيقية مش <select> (job 259: خانات «bm-dropdown-search-statements-statementT / -file-forma / -statement-language» + زرار «إختر رقم الحساب»):
//  ضغطة تفتح القائمة ⇒ ضغطة على الخيار المطابق (جوه النموذج بس — ولا طلب كتابة؛ الحارس بيمنع أي غير GET مش مسلّح). F[kind] = اللي حصل (تشخيص من غير قيم)
const STMT_COMBO = { account: /account|acct|حساب/i, type: /statementt|statement-?type|stmt-?type|نوع/i, format: /forma|format|تنسيق|صيغ/i, lang: /lang|لغ/i };
const stmtNormTxt = (t) => String(t || '').replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x660)).replace(/\s+/g, ' ').trim();
async function stmtCombo(kind, re, F, typeHint) {
  let opener = null;
  const inputs = page.locator('input'); const n = Math.min(await inputs.count().catch(() => 0), 25);
  for (let i = 0; i < n && !opener; i++) {
    const e = inputs.nth(i);
    const a = await e.evaluate((el) => { const k = [el.getAttribute('formcontrolname'), el.name, el.id, el.getAttribute('aria-label')].filter(Boolean).join(' '); return { k, dd: /dropdown|select|combo/i.test(k) || !!el.closest('[class*="dropdown" i],[class*="select" i],[role="combobox"]'), dt: el.type === 'date' || /date/i.test(k) }; }).catch(() => null);
    if (a && a.dd && !a.dt && STMT_COMBO[kind].test(a.k)) opener = e;
  }
  if (!opener && kind === 'account') opener = await firstVisible(['button:has-text("رقم الحساب")', '[role="button"]:has-text("رقم الحساب")', '[class*="dropdown" i]:has-text("رقم الحساب")', 'button:has-text("Select Account")', 'button:has-text("Account Number")']);
  if (!opener) { F[kind] = 'no-ctl'; return false; }
  const OPT = '[role="option"], mat-option, .ng-option, li, .dropdown-item, [class*="option" i], [class*="dropdown-item" i], [class*="list-item" i]' + (kind === 'account' ? ', [role="dialog"] tr, .modal tr, .cdk-overlay-container tr, [role="dialog"] [role="row"]' : '');
  const choose = async () => {
    const opts = page.locator(OPT); const m = Math.min(await opts.count().catch(() => 0), 80); let seen = 0;
    for (let i = m - 1; i >= 0; i--) {   // الأعمق/الأخير الأول (القائمة المفتوحة بتتضاف آخر الصفحة)
      const o = opts.nth(i); if (!(await o.isVisible().catch(() => false))) continue;
      const t = stmtNormTxt(await o.innerText().catch(() => '')); if (!t || t.length > (kind === 'account' && STMT.apipost ? 400 : 140)) continue; seen++;   // (V4.911) كارت الحساب فيه اسم/رقم/رصيد ⇒ نص أطول
      if (!re.test(t)) continue;
      const inner = await o.evaluate((el) => !!el.querySelector('[role="option"], li, .dropdown-item, [class*="option" i]')).catch(() => false); if (inner) continue;
      try { await o.click({ timeout: 4000 }); await sleep(450); return -1; } catch { /* */ }
    }
    return seen;
  };
  try { await opener.scrollIntoViewIfNeeded({ timeout: 2000 }).catch(() => {}); await opener.click({ timeout: 4000, force: true }); } catch { F[kind] = 'click-err'; return false; }
  await sleep(700);
  let r = await choose();
  if (r !== -1 && typeHint && (await opener.evaluate((el) => el.tagName === 'INPUT').catch(() => false))) {   // قائمة «بحث» من غير خيارات ظاهرة ⇒ نكتب جزء من الخيار
    try { await opener.fill(''); await opener.pressSequentially(typeHint, { delay: 50 }); } catch { /* */ }
    await sleep(800); r = await choose();
  }
  if (r === -1) { F[kind] = 'ok'; return true; }
  F[kind] = 'opt-miss:' + r; await page.keyboard.press('Escape').catch(() => {}); return false;
}
async function stmtDateFill(which, iso, miss, F) {   // input[type=date] ⇒ ISO · نص ⇒ DD/MM/YYYY
  const re = which === 'from' ? /from|start|begin|بداية|من/i : /\bto\b|-to$|end|until|نهاية|إلى|الى/i;
  const inputs = page.locator('input'); const n = Math.min(await inputs.count().catch(() => 0), 20); const cand = [];
  for (let i = 0; i < n; i++) { const e = inputs.nth(i); const v = await e.isVisible().catch(() => false); if (!v && !(STMT.combo && F)) continue; const a = await e.evaluate((el) => ({ t: el.type, k: [el.getAttribute('formcontrolname'), el.name, el.id, el.placeholder, el.getAttribute('aria-label')].filter(Boolean).join(' ') })).catch(() => null); if (a && (a.t === 'date' || /date|تاريخ|dd\/mm|yyyy/i.test(a.k))) cand.push({ e, v, ...a }); }
  const vis = cand.filter((c) => c.v), pool = vis.length ? vis : cand;   // (V4.905) الخانة مخفية (مكوّن datepicker) ⇒ نكتب فيها برضه
  let pick = pool.find((c) => re.test(c.k)); if (!pick && pool.length >= 2) pick = pool[which === 'from' ? 0 : 1];
  if (!pick) { if (F) F['date-' + which] = 'none:' + cand.length; miss.push('date-' + which); return false; }
  const dmy = iso.slice(8, 10) + '/' + iso.slice(5, 7) + '/' + iso.slice(0, 4);
  try {
    if (pick.t === 'date') await pick.e.fill(iso, { timeout: 4000 });
    else if (pick.v) { await pick.e.click({ timeout: 4000 }); await pick.e.fill(''); await pick.e.pressSequentially(dmy, { delay: 40 }); await page.keyboard.press('Tab').catch(() => {}); }
    else await pick.e.evaluate((el, v) => { const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(el, v); for (const t of ['input', 'change', 'blur']) el.dispatchEvent(new Event(t, { bubbles: true })); }, dmy);
    if (F) F['date-' + which] = pick.v ? 'ok' : 'hidden';
    if (STMT.combo) await page.keyboard.press('Escape').catch(() => {});   // تقويم مفتوح ⇒ يتقفل
    return true;
  } catch { if (F) F['date-' + which] = 'err'; miss.push('date-' + which); return false; }
}
// رسالة رفض البنك من جسم الرد بأي شكل. قبل V4.987 كانت بتتقرا من JSON أول مستوى بس، وأول حقل مطابق كان ممكن يبقى كود رقمي ⇒ الرسالة بتضيع.
//  مفيش رسالة ⇒ نسجّل شكل الرد (نوعه وأسماء حقوله من غير قيم) علشان المرة الجاية نعرف ليه
function stmtErrNote(A, j, raw) {
  if (!SRULE.on) { if (j && typeof j === 'object') A.api_err = cardsErrMsg(j); return; }
  A.api_err = L.cleanBankText(scrubOut(L.bankErrText(j && typeof j === 'object' ? j : raw)));
  if (!A.api_err) A.err_shape = !raw ? 'empty' : j && typeof j === 'object' ? 'json:' + keysOf(j).slice(0, 12).join(',') : 'text';
}
async function stmtCreate(w, S, A) {   // النموذج الحقيقي ⇒ زرار «طلب» (POST واحد مسموح وقت التسليح بس)
  if (!stmtPeriodGate(w, A)) return false;
  if (STMT.api) {   // (922) من غير نموذج: نفس الطلب بالـAPI. نوع الكشف إجباري عند البنك — من غيره بيرفض «هناك خطأ ما» ⇒ التلقائي ما بيتبعتش لحد ما النوع يتعرف
    STMT.tpl = STMT.tpl || STMT.tpl0 || { format: 'EXCEL', language: 'AR', statementType: null, date: null };
    if (!STMT.tpl.statementType && STMT_TYPE) { STMT.tpl.statementType = STMT_TYPE; S.tpl = 'type'; }
    if (!STMT.tpl.statementType && !w.manual) { A.st = 'no-type'; return false; }
    return stmtApiCreate(w, S, A, []);
  }
  const miss = [], F = STMT.combo ? {} : null;
  const pick = async (kind, re, hint) => { if (await stmtSelect(kind, re, F ? [] : miss)) return true; if (F && await stmtCombo(kind, re, F, hint)) return true; if (F) miss.push(kind); return false; };   // (V4.905) <select> الأول ⇒ القائمة المخصّصة
  await pick('account', new RegExp(w.acct.slice(-4) + '(\\D|$)'), w.acct.slice(-4));
  await pick('type', /كشف\s*حساب\s*بنكي|^bank\s*statement$/i, 'بنكي');
  await stmtDateFill('from', w.from, miss, F); await stmtDateFill('to', w.to, miss, F);
  await pick('format', /excel|xls/i, 'Excel');
  await pick('lang', /عرب|arabic|^ar$/i, '');
  if (F && Object.keys(F).length) A.combo = F;
  await stmtLearnDom(); if (!stmtPeriodGateSame(w, A)) return false;   // رسائل التحقق اللي ظهرت بعد ملء النموذج (قراءة بس)
  if (miss.length && STMT.apipost && !STMT.tpl && env.BM_STMT_TPL0 !== '0' && (STMT.tpl0 || !(S.diag && S.diag.form === 'none'))) { STMT.tpl = STMT.tpl0 || { format: 'EXCEL', language: 'AR', statementType: null, date: null }; S.tpl = STMT.tpl0 ? 'fallback' : 'default'; }   // (V4.916) مفيش طلب Excel قديم ⇒ قالب من أي طلب في القائمة (التاريخ/النوع) + EXCEL/AR
  if (miss.length && STMT.apipost && STMT.tpl) return stmtApiCreate(w, S, A, miss);   // (V4.911) النموذج ما اتملاش ⇒ نفس الطلب بالـAPI الموثّق (POST واحد مسلّح بعد الحجز)
  if (miss.length) { A.st = 'form-miss'; A.miss = miss; S.form = S.form || await stmtFormShape(); S.need = 'form'; if (S.diag && !S.diag.steps.some((x) => x.at === 'create')) S.diag.steps.push({ at: 'create', ...(await pageDiag()) }); return false; }
  const btn = await firstVisible(['button:text-is("طلب")', 'button:has-text("طلب الكشف")', 'button:has-text("طلب كشف")', 'button[type="submit"]']);
  if (!btn) { A.st = 'form-miss'; A.miss = ['button']; S.form = S.form || await stmtFormShape(); S.need = 'form'; return false; }
  if (S.posted.has(w.acct)) { A.st = 'posted-already'; return false; }   // (شبكة أمان) ولا POST تاني لنفس الحساب في نفس اللفة مهما حصل
  S.posted.add(w.acct);
  if (!await stmtReserve(JOB_OF(S), w, A)) return false;   // (fail-closed) الحجز في القاعدة قبل الضغط: cap/خطأ/ما ردّتش ⇒ ولا ضغطة (ومفيش صف failed — ما اتعملش محاولة)
  const before = new Set((STMT.list || []).filter((r) => stmtAcctMatch(r.acct, w.acct) && r.id).map((r) => String(r.id)));   // (I-A) الطلبات اللي كانت موجودة قبل POST — الجديد مش منهم
  STMT.post = null; const armed = STMT.armed = { acct: w.acct, n: 0, at: Date.now() };
  const pr = page.waitForResponse((r) => r.request().method() === 'POST' && sameOrigin(r.url()) && !!STMT.post && L.maskUrlForLog(r.url()) === STMT.post.p, { timeout: 15000 }).then((r) => r, () => null);
  try { await btn.click({ timeout: 5000 }); } catch (e) { A.click = safeErr(e); }
  const resp = await pr; STMT.armed = null; A.attempted = armed.n > 0;   // اتعملت محاولة فعلاً = الحارس سمح بـPOST واحد
  if (!resp) { A.st = armed.n > 0 ? 'post-noresp' : 'post-none'; if (armed.n > 0) await stmtPostLog(JOB_OF(S), w, 0, null, A); return false; }   // POST اتعمل والرد ما وصلش ⇒ الصف المحجوز بيتسجّل http=0 (ولو ما اتعملش ضغط الحجز بيفضل -1 وبيتحسب برضه)
  A.http = resp.status(); let j = null, raw = ''; try { raw = await resp.text(); j = JSON.parse(raw); } catch { /* */ }
  S.posts++; S.post_ep = STMT.post.p;
  if (resp.status() >= 400) { A.st = 'post-' + resp.status(); stmtErrNote(A, j, raw); await stmtPostLog(JOB_OF(S), w, resp.status(), null, A); return false; }
  let id = ''; if (j && typeof j === 'object') { noteValues(j); const r = stmtReqOf(j.data && typeof j.data === 'object' && !Array.isArray(j.data) ? j.data : j); id = r.id; if (!id) { const fa = findArr(j); if (fa && fa.a[0] && typeof fa.a[0] === 'object') id = stmtReqOf(fa.a[0]).id; } }
  if (id) addSecret(id);
  await sleep(1200); await stmtReload();
  if (!id) {   // الرد من غير رقم ⇒ من القائمة: المعلق لنفس الحساب، وإلا أحدث مكتمل مش متنزّل قبل كده (اتنفّذ فوراً)
    const same = (STMT.list || []).filter((r) => stmtAcctMatch(r.acct, w.acct) && r.id && !w.dl.has(String(r.id)) && !before.has(String(r.id)));   // (I-A) مش طلب كان موجود قبل الضغط
    const pm = same.find((r) => r.st === 'pending') || same.find((r) => r.st === 'completed' && stmtCovers(r, w)); if (pm) id = pm.id;
  }
  w.created = { id: id || ('pending:' + w.from + ':' + w.to + ':' + Date.now()), from: w.from, to: w.to };   // صف بديل فريد لحد ما الرقم يبان (القاعدة بتحوّله)
  A.st = 'created'; A.id = !!id; S.created++;
  await stmtPostLog(JOB_OF(S), w, A.http, id || null, A);
  return true;
}
// (V4.911) طلب الكشف بالـAPI الموثّق (ENDPOINTS.md §2: POST non-financial/statement) لما نموذج البوابة ما يتملاش (job 372: قائمة الحساب/النوع ما فتحتش ⇒ form-miss).
//  نفس شبكة الأمان بالظبط: حساب واحد مرة واحدة في اللفة (S.posted) ⇒ الحجز في القاعدة (cap/خطأ ⇒ ولا طلب) ⇒ تسليح الحارس لمسار non-financial/statement بس ⇒ POST واحد ⇒ bm_stmt_post_log.
//  القيم (format/language/statementType وشكل التاريخ) منسوخة من طلب Excel موجود في قائمة البوابة (STMT.tpl) — من غيره ما بنبعتش. الإيقاف: BM_STMT_APIPOST=0 ⇒ form-miss زي الأول.
function stmtTplDate(sample, iso) {   // نفس شكل تاريخ البوابة: «2026-12-01…» ⇒ نبدّل الجزء بتاعنا · «01/12/2026…» ⇒ DD/MM/YYYY · غير كده ISO
  const s = String(sample || '');
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return iso + s.slice(10).replace(/[1-9]/g, '0');
  if (/^\d{2}\/\d{2}\/\d{4}/.test(s)) return iso.slice(8, 10) + '/' + iso.slice(5, 7) + '/' + iso.slice(0, 4) + s.slice(10).replace(/[1-9]/g, '0');
  return iso;
}
async function stmtApiCreate(w, S, A, miss) {
  A.via = 'api'; A.form_miss = miss.slice(0, 8);
  if (!CIF) { A.st = 'form-miss'; A.miss = miss; A.api = 'no-cif'; return false; }
  if (S.posted.has(w.acct)) { A.st = 'posted-already'; return false; }
  S.posted.add(w.acct);
  if (!await stmtReserve(JOB_OF(S), w, A)) return false;
  const T = STMT.tpl, body = { accountNumber: w.acct, cif: CIF, startDate: stmtTplDate(T.date, w.from), endDate: stmtTplDate(T.date, w.to), format: T.format || 'EXCEL', language: T.language || 'AR', ...(T.statementType ? { statementType: T.statementType } : {}) };
  A.api_body = Object.keys(body); A.api_fmt = [String(T.format || ''), String(T.language || ''), String(T.statementType || '')].map((x) => x.replace(/[^A-Za-z_]/g, '').slice(0, 16));
  const before = new Set((STMT.list || []).filter((r) => stmtAcctMatch(r.acct, w.acct) && r.id).map((r) => String(r.id)));
  const url = apiUrl('non-financial/statement');
  STMT.post = null; const armed = STMT.armed = { acct: w.acct, n: 0, at: Date.now() };
  const okGuard = stmtGuard('POST', url); STMT.armed = null; A.attempted = armed.n > 0;
  if (!okGuard) { A.st = 'api-guard'; return false; }   // المسار مش هو المتعلَّم/المسموح ⇒ ولا طلب (الحجز بيتحسب)
  let rs = null; try { rs = await ctx.request.post(url, { headers: reqHeaders({ 'Content-Type': 'application/json' }), data: JSON.stringify(body), timeout: 20000, failOnStatusCode: false, maxRedirects: 0 }); } catch (e) { A.err = safeErr(e); }
  if (!rs) { A.st = 'post-noresp'; await stmtPostLog(JOB_OF(S), w, 0, null, A); return false; }
  A.http = rs.status(); let j = null, raw = ''; try { raw = await rs.text(); j = JSON.parse(raw); } catch { /* */ } await rs.dispose();
  S.posts++; S.post_ep = STMT.post ? STMT.post.p : L.maskPath(new URL(url).pathname); guardBump('allowed', 'POST', url, 'stmt-post');
  if (A.http >= 400) { A.st = 'post-' + A.http; stmtErrNote(A, j, raw); await stmtPostLog(JOB_OF(S), w, A.http, null, A); return false; }
  let id = ''; if (j && typeof j === 'object') { noteValues(j); const r = stmtReqOf(j.data && typeof j.data === 'object' && !Array.isArray(j.data) ? j.data : j); id = r.id; }
  if (id) addSecret(id);
  await sleep(1200); await stmtReload(); if (STMT.dl2 && !(STMT.list || []).length) await stmtApiList(S);
  if (!id) { const same = (STMT.list || []).filter((r) => stmtAcctMatch(r.acct, w.acct) && r.id && !w.dl.has(String(r.id)) && !before.has(String(r.id))); const pm = same.find((r) => r.st === 'pending') || same.find((r) => r.st === 'completed' && stmtCovers(r, w)); if (pm) id = pm.id; }
  w.created = { id: id || ('pending:' + w.from + ':' + w.to + ':' + Date.now()), from: w.from, to: w.to };
  A.st = 'created'; A.id = !!id; S.created++;
  await stmtPostLog(JOB_OF(S), w, A.http, id || null, A);
  return true;
}
// شبكة الأمان (fail-closed): قبل أي POST حجز صف في القاعدة (bm_stmt_post_reserve — قفل على الدخول + عدّ 24 ساعة ⇒ عند الحد err:'cap' ومفيش صف) ⇒ أي رد غير ok:true (cap/خطأ/استثناء) = ولا ضغطة.
// بعد المحاولة bm_stmt_post_log بيحدّث الصف المحجوز بالكود ورقم الطلب. الحد (≤6 للحساب · ≤30 للدخول في 24 ساعة) القاعدة بتطبّقه في الخطة وفي الحجز مستقل عن أي منطق تاني.
const JOB_OF = (S) => S.job;
async function stmtReserve(JOB, w, A) {
  let r = null; try { r = await rpc('bm_stmt_post_reserve', { p_job: JOB, p_acct: w.acct, p_src: w.manual ? 'manual' : 'auto' }); } catch { r = null; }
  const d = r && r.ok && r.data && typeof r.data === 'object' ? r.data : null;
  if (d && d.ok === true && d.id != null) { w.rsv = d.id; A.cap = [d.acct_24h, d.login_24h]; return true; }
  A.st = d && d.err === 'cap' ? 'cap' : 'reserve-err'; A.err = String((d && d.err) || (r && r.status) || 'rpc').slice(0, 20);
  if (d && d.err === 'cap') A.cap = [d.acct_24h, d.login_24h];
  return false;
}
const errIsPeriod = L.errIsPeriod;   // «الفترة مرفوضة» بس لما رسالة البنك نفسها تقول كده
async function stmtPostLog(JOB, w, http, id, A) {
  try { const r = await rpc('bm_stmt_post_log', { p_job: JOB, p_id: w.rsv, p_http: http == null ? 0 : http, p_req: id || null });
    if (r.ok && r.data && r.data.ok) { A.cap = [r.data.acct_24h, r.data.login_24h]; } else A.cap = 'log-err'; } catch { A.cap = 'log-err'; }
}
// (V4.903) رابط التنزيل الموثّق في ENDPOINTS.md: GET non-financial/statement/cif/:cif/:id/download (GET بس — الحارس بيسمح بالقراءة لوحدها) — رقم طلب حقيقي بس
const stmtRealId = (id) => !!id && !/^(pending:|failed:|manual-)/.test(String(id));
// (V4.905) نوع الملف من أول البايتات: xls (OLE) · xlsx (zip) · pdf · json · xml (Excel 2003 XML) · html (فيه <table> — «xls» اللي هو HTML) · page (صفحة من غير جدول) · csv · other
function stmtKind(b) {
  if (!b || b.length < 4) return 'empty';
  const g = b.slice(0, 4).toString('hex');
  if (g === 'd0cf11e0') return 'xls'; if (g.startsWith('504b')) return 'xlsx'; if (g === '25504446') return 'pdf';
  const t = b.slice(0, 4096).toString('utf8').replace(/^\uFEFF/, '').trimStart();
  if (/^[{["]/.test(t)) return 'json';
  if (/^<\?xml/i.test(t) && /urn:schemas-microsoft-com:office:spreadsheet|<(ss:)?Workbook/i.test(t)) return 'xml';
  if (/^</.test(t)) return /<table/i.test(b.toString('utf8', 0, Math.min(b.length, 400000))) ? 'html' : 'page';
  if (!/[\x00-\x08]/.test(t) && /[,;\t]/.test(t) && /\n/.test(t)) return 'csv';
  return 'other';
}
const stmtOkKind = (k) => k === 'xls' || k === 'xlsx' || (STMT.fmt && (k === 'html' || k === 'xml' || k === 'csv'));
// رد التنزيل ⇒ Buffer: ملف Excel مباشرة، أو JSON فيه الملف base64 (بعض البوابات بترجّعه كده) — غير كده null
//  (V4.905) كمان: base64 بـ«data:…;base64,» أو url-safe · JSON نص واحد · مصفوفة بايتات · ملف HTML/XML/CSV جدول. X.kind = نوع اللي وصل فعلاً (pdf ⇒ الطلب PDF) · X.jk = أسماء حقول الـJSON بس
function stmtBufOf(bb, ct, X) {
  X = X || {}; const k0 = stmtKind(bb); X.kind = k0;
  if (k0 === 'xls' || k0 === 'xlsx' || (STMT.fmt && stmtOkKind(k0))) return bb;
  if (k0 !== 'json' && !/json/i.test(String(ct || '')) && bb[0] !== 0x7b) return null;
  let j = null; try { j = JSON.parse(bb.toString('utf8').replace(/^\uFEFF/, '')); } catch { return null; }
  if (j && typeof j === 'object') X.jk = keysOf(j).slice(0, 12);
  const seen = new Set(); let pdf = false;
  const dec = (v) => {
    if (!STMT.fmt) { if (v.length > 200 && /^[A-Za-z0-9+/=\s]+$/.test(v.slice(0, 400))) { const x = Buffer.from(v.replace(/\s+/g, ''), 'base64'); const kx = stmtKind(x); if (kx === 'xls' || kx === 'xlsx') return x; } return null; }
    const s0 = v.replace(/^data:[^,]{0,120};base64,/i, '');
    if (s0.length <= 200 || !/^[A-Za-z0-9+/=_\s-]+$/.test(s0.slice(0, 400))) return null;
    const x = Buffer.from(s0.replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/'), 'base64'), kx = stmtKind(x);
    if (kx === 'pdf') pdf = true;
    return stmtOkKind(kx) ? x : null;
  };
  const walk = (o, d) => {
    if (typeof o === 'string') return dec(o);
    if (!o || typeof o !== 'object' || d > 5 || seen.has(o)) return null; seen.add(o);
    if (STMT.fmt && Array.isArray(o) && o.length > 100 && o.slice(0, 200).every((n) => Number.isInteger(n) && n >= -128 && n <= 255)) { const x = Buffer.from(o.map((n) => n & 255)); if (stmtKind(x) === 'pdf') pdf = true; return stmtOkKind(stmtKind(x)) ? x : null; }
    for (const v of Object.values(o)) { const x = walk(v, d + 1); if (x) return x; }
    return null;
  };
  const out = walk(j, 0);
  if (out) X.kind = stmtKind(out); else if (pdf) X.kind = 'pdf';
  return out;
}
// (V4.903) قائمة الطلبات من الـAPI الموثّق (GET) لو صفحة الكشف ما طلبتهاش (النموذج/الصفحة مش موجودين) — نفس قراءة stmtSeen
async function stmtApiList(S) {
  if (!CIF) { S.api_list = 'no-cif'; return; }
  const ep = 'non-financial/statement/' + CIF, url = apiUrl(ep);
  try { const { st, j } = await apiGet(ep); S.api_list = st; if (st < 400 && j && typeof j === 'object') stmtSeen(new URL(url).pathname, url, j); }
  catch (e) { if (e instanceof Stop) throw e; S.api_list = 'err'; }
}
// صف الطلب في جدول البوابة: برقم الطلب، وإلا (V4.903) بالفترة لو صف واحد بس مطابق — قراءة بس
async function stmtRow(r) {
  const base = page.locator('tr, [role="row"], [id*="table-row"], .bm-table-row, li');
  const byId = base.filter({ hasText: r.id }).first();
  if (await byId.count().catch(() => 0)) return byId;
  if (!STMT.dl2 || !r.from || !r.to) return null;
  const fm = (iso) => { const [y, m, d] = iso.split('-'); return [d + '/' + m + '/' + y, d + '-' + m + '-' + y, iso, y + '/' + m + '/' + d]; };
  for (const a of fm(r.from)) for (const b of fm(r.to)) {
    const c = base.filter({ hasText: a }).filter({ hasText: b });
    if ((await c.count().catch(() => 0)) === 1) return c.first();
  }
  return null;
}
async function stmtDownload(w, r, S, A) {   // تنزيل ملف الطلب المكتمل (GET بس) ⇒ Buffer
  let buf = null;
  if (STMT.dl2 && CIF && stmtRealId(r.id)) {   // (V4.903) الأول: رابط التنزيل الموثّق — بيشتغل حتى لو الطلب مش ظاهر في صفحة البوابة
    const url = apiUrl('non-financial/statement/cif/' + CIF + '/' + encodeURIComponent(String(r.id)) + '/download');
    assertAllowed('GET', url);
    try {
      const rs = await ctx.request.get(url, { headers: reqHeaders({ Accept: '*/*' }), timeout: 30000, failOnStatusCode: false, maxRedirects: 2 });
      A.dl_api = rs.status();
      if (rs.status() < 400) { const bb = Buffer.from(await rs.body()), ct = String(rs.headers()['content-type'] || ''), D = {}; buf = stmtBufOf(bb, ct, D);
        if (STMT.fmt) { A.dl_ct = ct.split(';')[0].trim().replace(/[^\w.+\/-]/g, '').slice(0, 40); A.dl_kb = Math.round(bb.length / 1024); A.dl_kind = D.kind; if (D.jk) A.dl_jk = D.jk; }   // (V4.905) تشخيص: نوع/حجم/حقول الرد (من غير قيم)
        if (buf) A.dl = 'api'; else A.dl_api = 'not-excel'; }
      await rs.dispose();
      if (!buf && STMT.fmt && A.dl_kind === 'pdf') { A.dl = 'pdf'; A.kind = 'pdf'; return null; }   // (V4.905) الملف نفسه PDF ⇒ ما فيش فايدة من الضغط على الأيقونة
    } catch (e) { if (e instanceof Stop) throw e; A.dl_api = 'err'; }
  }
  if (!buf && r.file) {   // رابط مباشر من رد التطبيق
    const url = /^https?:/.test(r.file) ? r.file : ORIGIN + r.file; if (!sameOrigin(url)) { A.dl = 'other-host'; return null; }
    assertAllowed('GET', url);
    const rs = await ctx.request.get(url, { headers: reqHeaders(), timeout: 30000, failOnStatusCode: false, maxRedirects: 2 });
    if (rs.status() < 400) buf = Buffer.from(await rs.body()); A.dl_http = rs.status(); await rs.dispose(); A.dl = 'url';
  }
  if (!buf && r.db && STMT.dl2) { A.dl = 'row-miss'; return null; }   // طلب معروف من القاعدة ومش ظاهر في القائمة ⇒ مفيش صف نضغط عليه (الرابط الموثّق بس)
  if (!buf) {   // أيقونة التنزيل في صف الطلب (تطبيق البنك بيعمل GET بنفسه)
    const row = await stmtRow(r);
    if (!row) { A.dl = 'row-miss'; return null; }
    const icon = row.locator('a[download], a[href*="download" i], a[href*="file" i], [title*="تنزيل"], [title*="تحميل"], [aria-label*="تنزيل"], [title*="download" i], [aria-label*="download" i], [class*="download" i], button:has-text("تنزيل"), button:has-text("تحميل"), a:has-text("تنزيل")').first();
    if (!(await icon.count().catch(() => 0))) { A.dl = 'icon-miss'; return null; }
    // رابط مباشر في الأيقونة ⇒ GET بنفس رؤوس الجلسة (تنزيل المتصفح ما بيبعتش رأس التفويض)
    const href = await icon.evaluate((el) => (el.tagName === 'A' && el.getAttribute('href') && !/^(javascript:|#)/.test(el.getAttribute('href'))) ? el.href : '').catch(() => '');
    if (href && sameOrigin(href)) {
      assertAllowed('GET', href);
      const rs = await ctx.request.get(href, { headers: reqHeaders(), timeout: 30000, failOnStatusCode: false, maxRedirects: 2 });
      A.dl_http = rs.status(); if (rs.status() < 400) { const bb = Buffer.from(await rs.body()); const sg = bb.slice(0, 4).toString('hex'); if (sg === 'd0cf11e0' || sg.startsWith('504b')) { buf = bb; A.dl = 'href'; } } await rs.dispose();
    }
  }
  if (!buf) {
    const row = (await stmtRow(r)) || page.locator('tr, [role="row"], [id*="table-row"], .bm-table-row, li').filter({ hasText: r.id }).first();
    const icon = row.locator('a[download], a[href*="download" i], a[href*="file" i], [title*="تنزيل"], [title*="تحميل"], [aria-label*="تنزيل"], [title*="download" i], [aria-label*="download" i], [class*="download" i], button:has-text("تنزيل"), button:has-text("تحميل"), a:has-text("تنزيل")').first();
    const pd = page.waitForEvent('download', { timeout: 20000 }).then((d) => d, () => null);
    const prs = page.waitForResponse((rs) => rs.request().method() === 'GET' && sameOrigin(rs.url()) && /sheet|excel|octet|vnd\.ms|attachment/i.test(String(rs.headers()['content-type'] || '') + ' ' + String(rs.headers()['content-disposition'] || '')), { timeout: 20000 }).then((rs) => rs, () => null);
    try { await icon.click({ timeout: 5000 }); } catch { A.dl = 'click-err'; }
    const got = await Promise.race([pd, prs, sleep(20000).then(() => null)]);
    if (got && typeof got.path === 'function') { try { const p = await got.path(); if (p) buf = fs.readFileSync(p); else A.dl_err = String(await got.failure().catch(() => '') || 'no-path').slice(0, 60); } catch (e) { A.dl_err = safeErr(e); } A.dl = 'event'; }
    else if (got && typeof got.body === 'function') { try { buf = Buffer.from(await got.body()); } catch { /* */ } A.dl = 'resp'; }
    else A.dl = A.dl || 'timeout';
  }
  if (!buf || buf.length < 100) { A.dl = (A.dl || '') + ':empty'; return null; }
  if (!STMT.fmt) { const sig = buf.slice(0, 4).toString('hex'); A.sig = sig === 'd0cf11e0' ? 'xls' : sig.startsWith('504b') ? 'xlsx' : 'other'; if (A.sig === 'other') { A.dl = 'not-excel'; return null; } return buf; }
  // (V4.905) أي رد (ملف/JSON) ⇒ نفس القراءة الأوسع؛ PDF ⇒ kind=pdf (الطلب نفسه PDF — ما يتعادش)
  if (!stmtOkKind(stmtKind(buf))) { const D = {}; const x = stmtBufOf(buf, '', D); if (x) buf = x; else { A.kind = D.kind; A.sig = 'other'; A.dl = (A.dl ? A.dl + ':' : '') + 'not-excel'; return null; } }
  A.sig = stmtKind(buf);
  return buf;
}
// (V4.906) قارئ الكشف موجود فعلاً؟ (job 259: الريبو العام ما كانش فيه bm_stmt_parse.mjs ولا مكتبة xlsx ⇒ «parse-err» واتحسب على الكشف dl_try لحد ما اتقفل dl-fail)
//  'ok' | 'no-parser' (الملف مش موجود جنب السكربت) | 'no-xlsx-lib' (SheetJS مش متسطّبة) — مرة واحدة في التشغيلة. الإيقاف: BM_STMT_LIBCHK=0 (السلوك القديم)
let STMT_LIB = null;
async function stmtLib() {
  if (STMT_LIB) return STMT_LIB;
  if (env.BM_STMT_LIBCHK === '0') return (STMT_LIB = 'ok');
  try { const M = await import('./bm_stmt_parse.mjs'); M.loadXlsx(); STMT_LIB = 'ok'; }
  catch (e) { const m = String(e && (e.code || '') + ' ' + (e.message || '')); STMT_LIB = /xlsx-missing/.test(m) ? 'no-xlsx-lib' : 'no-parser'; }
  return STMT_LIB;
}
const STMT_LIB_ERR = (st) => st === 'no-parser' || st === 'no-xlsx-lib';
async function stmtStore(JOB, w, r, buf, S, A) {
  let P = null, M = null;
  try { M = await import('./bm_stmt_parse.mjs'); P = M.parseStmtBuffer(buf); } catch (e) { A.st = /xlsx-missing/.test(String(e && e.message)) ? 'no-xlsx-lib' : env.BM_STMT_LIBCHK !== '0' && !M ? 'no-parser' : 'parse-err'; A.err = safeErr(e); if (STMT.fmt && A.st === 'parse-err' && M && M.stmtHeadHint) A.hint = scrubOut(String(M.stmtHeadHint(buf))); return false; }   // (V4.905) hint = عناوين الأعمدة اللي لقيناها (من غير قيم)
  if (P.acct) addSecret(P.acct); if (P.name) addSecret(P.name); if (P.iban) addSecret(P.iban); if (P.cif) addSecret(P.cif);
  if (P.acct && P.acct !== w.acct && !w.acct.endsWith(P.acct)) { A.st = 'acct-mismatch'; return false; }
  A.n = P.rows.length; A.sumOk = P.sumOk; A.warn = P.warn.length;
  const res = await rpc('bm_stmt_store', { p_job: JOB, p_rows: M.stmtRowsForDb(P), p_meta: { acct: w.acct, cur: P.cur, open: P.open, close: P.close, avail: P.avail, from: P.from || r.from || w.from, to: P.to || r.to || w.to, file: 'auto-' + (r.from || w.from) + '_' + (r.to || w.to) + '.' + (A.sig || 'xls'), req_id: r.id } });
  if (res.ok && res.data && res.data.ok) { A.st = 'stored'; A.new = res.data.inserted; A.dup = res.data.dup; S.downloaded++; S.rows_new += Number(res.data.inserted || 0); return true; }
  A.st = 'store-err'; A.err = String((res.data && (res.data.err || res.data.code)) || res.status).slice(0, 30); return false;
}
// (V4.903) لكل حساب: ① نزّل كل المكتمل اللي لسه ما اتنزّلش (من القائمة أو المعروف في القاعدة — حتى لو فيه طلب يدوي منتظر، وحتى لو التلقائي متوقف) — ≤ BM_STMT_DL_MAX (3) في اللفة
//  ② اليدوي: مكتمل اتنزّل دلوقتي بيغطي فترته ⇒ الطلب اليدوي اتنفّذ (qid ⇒ downloaded) من غير أي POST · فيه معلق ⇒ نستنى · غير كده طلب جديد (نفس tryCreate بالحجز والحارس)
//     والطلب ما اتعملش لأن نموذج البوابة مش موجود (form-miss) ⇒ الطلب اليدوي failed 'form-miss' (ما يفضلش «في الانتظار» على طول — الواجهة بتقول السبب)
//  ③ التلقائي: نفس القديم — مفيش متنزّل ومفيش معلق ⇒ طلب جديد لو الخطة بتسمح (create)
async function stmtDl2(JOB, w, A, S, mine, byDb, pend, putRows, budget, tryCreate) {
  const want = (r) => r && r.st === 'completed' && !r.nofmt && stmtRealId(r.id) && !w.dl.has(String(r.id));   // (V4.905) PDF/MT940 ما بيتنزّلش
  const seen = new Set(), ready = [];
  for (const r of byDb.concat(mine)) if (want(r) && !seen.has(String(r.id))) { seen.add(String(r.id)); ready.push(r); }
  ready.sort((a, b) => (stmtCovers(b, w) ? 1 : 0) - (stmtCovers(a, w) ? 1 : 0));   // اللي بيغطي الفترة الأول
  if (ready.length) A.ready = ready.length;
  // (V4.906) القارئ مش موجود ⇒ ما ننزّلش خالص (ولا dl_try — الكشف نفسه سليم؛ هيتنزّل أول ما القارئ يبقى موجود) · الطلب اليدوي الجديد لسه بيتعمل عادي
  const lib = ready.length ? await stmtLib() : 'ok'; if (STMT_LIB_ERR(lib)) { A.lib = lib; S.lib = lib; ready.length = 0; }
  let stored = 0, cover = null, first = true;
  const one = async (r) => {
    const X = {}; let buf = null;
    try { buf = await stmtDownload(w, r, S, X); } catch (e) { if (e instanceof Stop) throw e; X.dl = 'err'; X.err = safeErr(e); }
    if (buf) await stmtStore(JOB, w, r, buf, S, X); else X.st = STMT.fmt && X.kind === 'pdf' ? 'fmt-pdf' : 'dl-fail';
    if (X.st === 'stored') { stored++; if (stmtCovers(r, w) && !cover) cover = r; }   // (bm_stmt_store نفسها بتعلّم الطلب downloaded)
    else if (X.st === 'fmt-pdf') putRows.push({ acct: w.acct, req_id: r.id, from: r.from || null, to: r.to || null, status: 'failed', err: 'fmt-pdf' });   // (V4.905) الملف PDF ⇒ مش هيتقري أبداً ⇒ failed فوراً (الواجهة: «اطلب Excel»)
    else if (STMT_LIB_ERR(X.st) && env.BM_STMT_LIBCHK !== '0') S.lib = X.st;   // (V4.906) عيب في التشغيل مش في الكشف ⇒ من غير dl_try
    else putRows.push({ acct: w.acct, req_id: r.id, from: r.from || null, to: r.to || null, status: 'completed', dl_fail: true, dl_err: ('dl:' + (X.st !== 'dl-fail' && X.st ? X.st : [X.dl, X.dl_api, X.dl_kind].filter(Boolean).join('/') || 'fail')).slice(0, 60) });   // dl_try++ في القاعدة؛ بعد 3 ⇒ failed · (V4.949) dl_err = سبب الفشل (كود بس)
    if (first || (A.st !== 'stored' && X.st === 'stored')) Object.assign(A, X);   // التقرير: أول تنزيل (أو أول نجاح) — نفس الحقول القديمة
    else (A.more = A.more || []).push(STMT.fmt ? [X.st, X.dl || '', X.kind || X.dl_kind || '', X.err ? String(X.err).slice(0, 60) : '', X.hint || ''].join('|') : X.st);   // (V4.905) التفاصيل كمان (من غير قيم)
    first = false;
  };
  const max = Math.max(1, Math.min(10, Number(env.BM_STMT_DL_MAX) || 3));
  for (const r of ready.slice(0, max)) { if (!budget()) { A.budget = true; break; } await one(r); }
  const canPost = () => w.create && !S.posted.has(w.acct) && S.posted.size < 6 && budget();
  if (w.manual) {
    if (cover) { putRows.push({ acct: w.acct, req_id: cover.id, from: cover.from || null, to: cover.to || null, status: 'downloaded', qid: w.manual.id }); A.manual_by = 'ready'; return; }   // الطلب اليدوي اتغطّى بكشف جاهز
    if (pend) { if (!stored) A.st = 'pending'; S.pending++; return; }
    if (canPost()) {
      const got = await tryCreate();
      if (got) { await one(got); return; }
      if (A.attempted !== true && A.st === 'form-miss') { putRows.push({ acct: w.acct, req_id: 'manual-' + w.manual.id, from: w.from, to: w.to, status: 'failed', qid: w.manual.id, err: 'form-miss' }); A.manual_fail = 'form-miss'; }
      return;
    }
    if (!stored) { A.st = !w.create ? (A.wait || 'nocreate') : 'cap'; S.skipped++; }
    return;
  }
  if (stored) return;
  if (SRULE.on && ready.some((r) => stmtCovers(r, w))) return;   // (V4.987) فيه جاهز على البوابة بيغطي الفترة والتنزيل فشل ⇒ يتنزّل المرة الجاية، من غير طلب جديد (بعد 3 مرات القاعدة بتقفله)
  if (pend) { if (!ready.length) { A.st = 'pending'; S.pending++; } return; }
  if (canPost()) { if (ready.length) A.dl_then = 'create'; const got = await tryCreate(); if (got) await one(got); return; }
  if (!ready.length) { A.st = !w.create ? (A.wait || 'nocreate') : 'cap'; S.skipped++; }
}
async function stmtAuto(JOB, cfg) {
  if (!STMT.on) { R.stmt = { st: 'off' }; log('stmt off'); return; }
  if (timedOut || !LOGGED_IN) { R.stmt = { st: 'skip' }; log('stmt skip'); return; }
  const t0 = Date.now(), S = R.stmt = { st: 'run', n: 0, created: 0, downloaded: 0, pending: 0, skipped: 0, posts: 0, rows_new: 0, nav: [], accts: [] };
  Object.defineProperty(S, 'posted', { value: new Set(), enumerable: false }); Object.defineProperty(S, 'job', { value: JOB, enumerable: false });   // (مش في التقرير) الحسابات اللي اتعمل لها POST في اللفة دي
  const budget = () => Date.now() - t0 < (Number(env.BM_STMT_MS) || (SCOPE === 'cards' || SCOPE === 'stmt' ? 160000 : 90000)) && !timedOut;   // (V4.914) زرار البطاقات والكشوف ⇒ ميزانية أكبر · (V4.949) نطاق الكشف زيه
  let stRes = null;
  if (SCOPE === 'cards' && env.BM_STMT_FORCE !== '0') { stRes = await rpc('bm_stmt_force_state', { p_job: JOB }); S.forced = !!(stRes.ok && stRes.data && stRes.data.forced === true); if (!stRes.ok) stRes = null; }   // (V4.916 · 724) زرار البطاقات والكشوف ⇒ الكشف حتى لو التلقائي مقفول
  if (!stRes) stRes = await rpc('bm_stmt_auto_state', { p_login: Number(cfg.login_id || 0) });
  if (!stRes.ok || !stRes.data || stRes.data.ok !== true) { S.st = 'db-err'; S.err = String((stRes.data && (stRes.data.err || stRes.data.code || stRes.data.message)) || stRes.status).slice(0, 40); log('stmt db-err'); return; }
  if (stRes.data.on === false) { S.st = 'off-db'; log('stmt off-db'); return; }
  const D = stRes.data, today = cairoToday(), back = Number(D.back_days) || 90, overlap = Number(D.overlap_days) || 3, maxDays = SRULE.on ? Math.min(89, Number(D.max_days) || 89) : Number(D.max_days) || 90;
  if (SRULE.on) { SRULE.man = Math.min(366, Number(D.man_days) || 90); SRULE.auto = Math.min(maxDays, SRULE.man - 1); }   // (back/overlap احتياطي لقاعدة قديمة بس — مفيش تخطّي بـ min_gap_h: الخطة من القاعدة)
  // (V4.949 · 803) الدخول ده لمتابعة طلبات مفتوحة بس (stmt_open من غير نطاق البطاقات ولا طلب يدوي قديم المسار) ⇒ ولا طلب تلقائي جديد على حسابات تانية: فحص/تنزيل المفتوح + اليدوي المنتظر
  const openOnly = SCOPE === 'stmt' || ((LITE || SCOPE === 'manual') && cfg.stmt_pending !== true && cfg.stmt_open === true); if (openOnly) S.open_only = true;
  const work = [];
  for (const a of (D.accts || []).slice(0, 20)) {
    const acct = String(a.acct || '').replace(/\D/g, ''); if (acct.length < 6) continue; addSecret(acct);
    const A = { tail: acct.slice(-4), st: '' }; S.accts.push(A); S.n++;
    if (a.skip && !(S.forced && /^(nochg|off|nobal)$/.test(String(a.skip)))) { A.st = String(a.skip).slice(0, 12); S.skipped++; continue; }   // (V4.916) الزرار ⇒ «الرصيد ما اتغيّرش/مقفول» مش سبب نستنى   // skip = مفيش حاجة مفتوحة ومفيش طلب جديد ('nochg' الرصيد ما اتغيّرش · 'nobal' مفيش رصيد · 'off' الإعداد متوقف) ⇒ الحساب يتعدّى خالص
    const manual = a.manual && typeof a.manual === 'object' && a.manual.id != null ? a.manual : null;   // طلب يدوي من الشاشة (bm_stmt_req_manual) ⇒ بيتنفّذ حتى لو التلقائي مقفول من الإعدادات
    if (manual) { A.manual = true; S.manual = (S.manual || 0) + 1; }
    if (openOnly && !manual && !(a.reqs || []).length) { A.st = 'no-open'; S.skipped++; continue; }
    // (B1/B2) create:false + wait ('pending'|'nochg'|'off'|'nobal') = ما نعملش طلب جديد، لكن لسه بنقرا قائمة البوابة وننزّل المكتمل للحساب. إعداد المدير متوقف (D.cfg=false) ⇒ مفيش طلب جديد إلا اليدوي.
    const create = openOnly ? !!manual && a.create !== false : (S.forced && !(a.reqs || []).some((q) => q && q.st === 'pending')) || (a.create !== false && (D.cfg !== false || !!manual));   // (V4.916) الزرار ⇒ طلب جديد لو مفيش طلب معلّق
    if (!create) A.wait = String(a.wait || (D.cfg === false ? 'off' : 'nocreate')).slice(0, 12);
    let from = stmtDay(a.from), to = today;
    if (manual) { from = stmtDay(manual.from) || from; to = stmtDay(manual.to) || today; }   // اليدوي: الفترة اللي المستخدم حدّدها بالظبط (≤ سنة من القاعدة) — من غير قصّ على 90 يوم ولا نهاية = النهارده
    else {
      if (!from) { const lastTx = stmtDay(a.last_tx); from = lastTx ? addDays(lastTx, -overlap) : addDays(today, -back); }   // قاعدة قديمة من غير خطة
      if (from < addDays(today, -maxDays)) from = addDays(today, -maxDays);
    }
    A.from = from; if (to !== today) A.to = to;   // (تواريخ بس — مش سر)
    if (from > to || to > today) { A.st = 'bad-range'; S.skipped++; continue; }
    A.days = Math.round((new Date(to) - new Date(from)) / 864e5);
    work.push({ acct, from, to, A, manual, create, dl: new Set(Array.isArray(a.dl) ? a.dl.map(String) : []), reqs: Array.isArray(a.reqs) ? a.reqs : [] });
  }
  if (!work.length) { S.st = 'none'; S.ms = Date.now() - t0; log('stmt none n=' + S.n); return; }
  const prev = curPage; curPage = 'stmt'; STMT.run = true; if (env.BM_DIAG !== '0') PH.net = [];
  try {
    // (922) القائمة من الـAPI الموثّق الأول (GET ≈ ثانية). الصفحة والنموذج كانوا بياخدوا ≈ دقيقة لكل حساب والنموذج ما بيتملاش أصلاً — بيتفتحوا بس لو الـAPI ما ردّش. الإيقاف: BM_STMT_DIRECT=0
    if (STMT.direct && CIF && STMT.dl2 && STMT.apipost) { STMT.list = null; await stmtApiList(S); if (S.api_list === 200) { STMT.api = true; if (!STMT.list) STMT.list = []; } S.nav.push('api:' + S.api_list); }
    if (!STMT.api) { await stmtOpen(S); await stmtLearnDom(); }
    if (STMT.dl2 && !STMT.list) await stmtApiList(S);   // (V4.903) الصفحة ما جابتش القائمة ⇒ الـAPI الموثّق (GET)
    S.list_ep = STMT.listEp; S.list_n = STMT.list ? STMT.list.length : null;
    const putRows = [];
    for (const w of work) {
      if (!budget()) { w.A.st = 'budget'; S.skipped++; continue; }
      const A = w.A, list = STMT.list || [];
      const mine = list.filter((r) => stmtAcctMatch(r.acct, w.acct));
      // طلباتنا المتسجّلة في القاعدة (المفتوحة): لو ظاهرة في القائمة بناخد حالتها منها، ولو مش ظاهرة بنعتبرها لسه معلقة (ما نعملش طلب تاني)
      const byDb = w.reqs.map((q) => list.find((r) => r.id === String(q.req_id)) || { id: String(q.req_id), st: q.st === 'completed' ? 'completed' : 'pending', acct: w.acct, from: stmtDay(q.from), to: stmtDay(q.to), db: true });
      for (const r of mine) if (r.id) putRows.push({ acct: w.acct, req_id: r.id, from: r.from || null, to: r.to || null, status: r.nofmt && r.st === 'completed' ? 'failed' : r.st, ...(r.nofmt && r.st === 'completed' ? { err: 'fmt-' + r.nofmt } : r.why ? { err: r.why } : {}) });   // (V4.905) مكتمل PDF ⇒ failed 'fmt-pdf'
      if (mine.length) { const f = {}; for (const r of mine) { const k = (r.fmtRaw || '?') + (r.lang ? '/' + r.lang : ''); f[k] = (f[k] || 0) + 1; } A.fmts = f; }   // (V4.905) صيغ/لغات طلبات الحساب على البوابة (أعداد بس)   // (أول مزامنة بتسجّل الطلبات القديمة اللي على البوابة أصلاً — من غير ما تنزّلها لو مش بتغطي الفترة)
      // اليدوي: المستخدم طلب كشف جديد ⇒ ما نكتفيش بطلب مكتمل قديم بيغطي الفترة؛ لكن لو فيه معلق على البوابة بنستنّاه
      // (B-new) المكتمل اللي اتنزّل قبل كده (dl من القاعدة) ما يتنزّلش تاني؛ الأولوية للطلب المكتمل المفتوح المسجّل في القاعدة، وبعده أي مكتمل بيغطي الفترة
      let done = w.manual ? null : (byDb.find((r) => r.st === 'completed' && !r.db && !w.dl.has(String(r.id))) || mine.find((r) => r.st === 'completed' && !w.dl.has(String(r.id)) && stmtCovers(r, w)));
      const pend = mine.find((r) => r.st === 'pending') || byDb.find((r) => r.st === 'pending');
      const tryCreate = async () => {   // طلب جديد (POST واحد) ⇒ pending (+qid لليدوي) · فشل بعد محاولة حقيقية ⇒ صف failed (+السبب) علشان ما يتعادش كل مزامنة (القاعدة: wait:'failed' لنفس الرصيد 24 ساعة)
        const ok = await stmtCreate(w, S, A);
        if (ok && w.created) {
          putRows.push({ acct: w.acct, req_id: w.created.id, from: w.from, to: w.to, status: 'pending', ...(w.manual ? { qid: w.manual.id } : {}) });   // qid ⇒ الصف اليدوي queued بيتحوّل لطلب حقيقي
          const tw = Date.now(); let got = null;   // اكتمل خلال 20 ث؟ ⇒ تنزيل في نفس اللفة (من غير المتنزّل قبل كده)
          while (Date.now() - tw < 20000 && budget()) { got = (STMT.list || []).find((r) => stmtAcctMatch(r.acct, w.acct) && r.st === 'completed' && !w.dl.has(String(r.id)) && (r.id === w.created.id || stmtCovers(r, w))); if (got) break; await sleep(4000); await stmtReload(); }
          if (got) return got; A.st = 'created-pending'; return null;
        }
        S.skipped++;
        if (A.st === 'limit' && w.manual) putRows.push({ acct: w.acct, req_id: 'manual-' + w.manual.id, from: w.from, to: w.to, status: 'failed', qid: w.manual.id, err: A.err });   // ما اتبعتش للبنك خالص
        const attempted = A.attempted === true;   // (I-B) الحارس سمح بـPOST فعلاً — cap/reserve-err/form-miss مش محاولة ⇒ مفيش صف failed
        if (attempted) {
          let err = A.st; const why = String(A.api_err || '').replace(/[|·]/g, ' ').replace(/\d{6,}/g, '#').trim().slice(0, SRULE.on ? 140 : 80);   // (V4.949) رسالة البنك نفسها (من غير أرقام طويلة) ⇒ الشاشة تقول السبب
          if ((SRULE.on ? errIsPeriod(why) : !!w.manual) && /^post-4\d\d$/.test(A.st) && A.http !== 401 && A.http !== 403) { A.err = A.st; A.st = 'range-rejected'; S.rejected = (S.rejected || 0) + 1; err = 'range-rejected:' + A.http; } if (why && env.BM_STMT_WHY !== '0') err += ' | ' + why; else if (A.err_shape) err += ' no-text';   // البنك رفض الطلب اليدوي ⇒ الواجهة بتعرض رسالة البنك — من غير تقسيم ولا محاولة تانية
          putRows.push({ acct: w.acct, req_id: w.manual ? 'manual-' + w.manual.id : 'failed:' + w.from + ':' + w.to + ':' + Date.now(), from: w.from, to: w.to, status: 'failed', ...(w.manual ? { qid: w.manual.id } : {}), err });
        }
        return null;
      };
      if (STMT.dl2) { await stmtDl2(JOB, w, A, S, mine, byDb, pend, putRows, budget, tryCreate); continue; }   // (V4.903)
      if (!done && !pend && w.create && S.posted.size < 6 && budget()) done = await tryCreate();   // حد اللفة بالحسابات اللي اتحجز لها POST (مش الناجح بس)
      else if (!done && pend) { A.st = 'pending'; S.pending++; }
      else if (!done && !w.create) { A.st = A.wait || 'nocreate'; S.skipped++; }   // مفيش طلب جديد (الرصيد ثابت/الإعداد متوقف/الحد اليومي) ومفيش مكتمل ينزّل
      else if (!done) { A.st = 'cap'; S.skipped++; }
      if (done && budget()) {
        let buf = null; try { buf = await stmtDownload(w, done, S, A); } catch (e) { if (e instanceof Stop) throw e; A.dl = 'err'; A.err = safeErr(e); }
        if (buf) await stmtStore(JOB, w, done, buf, S, A); else A.st = 'dl-fail';
        if (A.st !== 'stored') {
          putRows.push({ acct: w.acct, req_id: done.id, from: done.from || null, to: done.to || null, status: 'completed', dl_fail: true });   // dl_try++ في القاعدة؛ بعد 3 ⇒ failed (ما يقفلش الحساب 12 يوم)
          if (!pend && w.create && !S.posted.has(w.acct) && S.posted.size < 6 && budget()) { A.dl_then = 'create'; await tryCreate(); }   // فشل التنزيل في اللفة دي ما يمنعش طلب جديد
        }
      }
    }
    if (putRows.length || (cfg.stmt_open === true && work.some((w) => w.reqs.length && w.A.st !== 'budget'))) {   // (V4.949 · 803) حتى لو مفيش جديد: القاعدة تسجّل «آخر فحص» للطلب المعلق
      // (I-A) نفس (الحساب، الطلب) أكتر من مرة ⇒ صف واحد مدموج والأحدث بيغلب (status/qid/dl_fail/err) — مثلاً صف القائمة completed + فشل تنزيله dl_fail
      const mp = new Map(); for (const r of putRows) { const k = r.acct + '|' + r.req_id; mp.set(k, Object.assign(mp.get(k) || {}, Object.fromEntries(Object.entries(r).filter(([, v]) => v != null)))); }
      const rows = [...mp.values()].slice(0, 200);
      const pr = await rpc('bm_stmt_req_put', { p_job: JOB, p_rows: rows });
      S.reqput = pr.ok && pr.data && pr.data.ok ? { seen: pr.data.seen, new: pr.data.new, chg: pr.data.chg } : { err: String((pr.data && (pr.data.err || pr.data.code)) || pr.status).slice(0, 30) };
    }
    await stmtRulesSave(JOB, S);
    if (STMT.types.size) S.types = [...STMT.types]; if (STMT.stx.size) S.stx = [...STMT.stx]; S.eps = STMT.eps; S.st = 'ok'; S.ms = Date.now() - t0;
    log('stmt ok n=' + S.n + ' created=' + S.created + ' downloaded=' + S.downloaded + ' pending=' + S.pending + ' skipped=' + S.skipped + ' manual=' + (S.manual || 0) + ' posts=' + S.posts + ' ms=' + S.ms);
  } finally { STMT.run = false; STMT.armed = null; curPage = prev; if (PH.net) { if (S.diag) S.diag.net = PH.net; PH.net = null; } }
}

// (V4.914) الخروج من زرار «تسجيل الخروج» بتاع البوابة نفسها (نفس اللي المستخدم بيضغطه) — قبل النداءات المباشرة اللي كانت بترجع 500/444 في 277 من 295 مزامنة.
//  الضغطات: زرار الخروج، أو فتح قائمة المستخدم في الهيدر الأول، أو تأكيد حوار «هل تريد الخروج؟». الحارس على الـcontext كله ⇒ أي كتابة غير الخروج ممنوعة. الإيقاف BM_UI_LOGOUT=0.
const LOGOUT_RX = /تسجيل الخروج|تسجيل خروج|^\s*خروج\s*$|log ?out|sign ?out/i;
async function uiLogout() {
  if (env.BM_UI_LOGOUT === '0' || !page || page.isClosed() || !LOGGED_IN) return false;
  const find = async () => {
    const els = await page.$$('a, button, [role="menuitem"], [role="button"], li, span.nav-link, mat-list-item');
    for (const e of els) { try { if (!(await e.isVisible())) continue; const t = (((await e.innerText()) || '') + ' ' + ((await e.getAttribute('aria-label')) || '') + ' ' + ((await e.getAttribute('title')) || '')).replace(/\s+/g, ' ').trim(); if (t.length < 60 && LOGOUT_RX.test(t)) return e; } catch { /* */ } }
    return null;
  };
  let el = await find(); R.logout.ui = el ? 'direct' : 'menu';
  if (!el) {
    const menus = await page.$$('header button, header a, nav button, [class*="profile" i], [class*="avatar" i], [class*="user-menu" i], [class*="username" i], [aria-haspopup="true"], [aria-haspopup="menu"]');
    let tried = 0;
    for (const m of menus) { if (tried >= 6) break; try { if (!(await m.isVisible())) continue; tried++; await m.click({ timeout: 3000 }); await sleep(700); el = await find(); if (el) break; await page.keyboard.press('Escape').catch(() => {}); await sleep(200); } catch { /* */ } }
  }
  if (!el) { R.logout.ui = 'no-button'; return false; }
  const wait = page.waitForResponse((rs) => { try { return sameOrigin(rs.url()) && /logout|log-out|signout|sign-out/i.test(new URL(rs.url()).pathname); } catch { return false; } }, { timeout: 15000 }).catch(() => null);
  await el.click({ timeout: 5000 }).catch(() => {});
  await sleep(600);   // (bmfix 22/12) كان 900
  const yes = await firstVisible(['.modal.show button.btn-primary', '.modal.show button:has-text("نعم")', '.modal.show button:has-text("تأكيد")', '.swal2-confirm', '.cdk-overlay-container button:has-text("نعم")', '.cdk-overlay-container button:has-text("تأكيد")', '.cdk-overlay-container button:has-text("تسجيل الخروج")', '[role="dialog"] button:has-text("نعم")', '[role="dialog"] button:has-text("تسجيل الخروج")']);
  if (yes) { R.logout.ui += '+confirm'; await yes.click({ timeout: 3000 }).catch(() => {}); }
  const rs = await wait;
  if (rs) { R.logout.http = rs.status(); R.logout.path = L.maskPath(new URL(rs.url()).pathname); R.logout.ui += ':' + rs.status(); }
  if (FAST) await until(() => isLoginPage(), 10500, 250); else { await page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {}); await sleep(500); }   // (bmfix 22/12) كان 800 · (V4.962) رجعنا لصفحة الدخول = خلاص
  return !!(rs && rs.status() < 400) || (await isLoginPage().catch(() => false));
}
async function doLogout() {
  if (!ORIGIN) return;
  if (NOT_REACHED && !AUTH_SENT && !LOGGED_IN) { R.logout.verified = 'n/a'; return; }   // (V4.994) الموقع ما فتحش أصلاً ⇒ مفيش جلسة نخرج منها (كان بيضيّع 4 دقايق)
  R.logout.called = true; const t0 = Date.now(); const prev = curPage; curPage = 'logout';
  let uiOk = false;
  try { uiOk = await uiLogout(); } catch (eU) { R.logout.ui = 'err:' + safeErr(eU).slice(0, 40); }
  // (V4.914) النداء المباشر بنفس رؤوس البوابة (x-form-id/x-locale/queuable + bypass-logout زي الدخول) — بس لو الزرار ما نفعش
  const hdr = { ...reqHeaders({ 'Content-Type': 'application/json' }), ...(BYPASS ? { 'bypass-logout': BYPASS } : {}) };
  const cands = [ORIGIN + API_PREFIX + L.LOGOUT_PATH, ...['corp-logout', 'logout', 'log-out', 'signout', 'sign-out'].map((x) => ORIGIN + API_PREFIX + '/api/corporate/authentication/' + x), ORIGIN + API_PREFIX + '/api/corporate/logout'];
  R.logout.tried = [];
  for (const u of (uiOk ? [] : cands)) {
    let st = 0;
    try { if (ctx) { const r = await ctx.request.post(u, { headers: hdr, data: '{}', timeout: 15000, failOnStatusCode: false, maxRedirects: 0 }); st = r.status(); await r.dispose(); } }
    catch (e) { st = 0; R.logout.err = safeErr(e); }
    R.logout.http = st; R.logout.tried.push(L.maskPath(new URL(u).pathname) + ':' + st);
    if (st > 0 && st < 400) { R.logout.path = L.maskPath(new URL(u).pathname); break; }
  }
  // تأكيد: إعادة تحميل ⇒ صفحة دخول أو 401/403 ⇒ الجلسة اترفضت
  if (page && !page.isClosed() && (!timedOut || USER_STOP)) {
    let rej = false; const h = (rs) => { if (sameOrigin(rs.url()) && (rs.status() === 401 || rs.status() === 403)) rej = true; };
    try { page.on('response', h); await page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 }); if (FAST) await until(async () => rej || (await isLoginPage()), 7200, 250); else { await page.waitForLoadState('networkidle', { timeout: 6000 }).catch(() => {}); /* (bmfix 22/12) كان 15 ث — صفحة البنك نادراً ما تهدى (beacons) */ await sleep(1200); }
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
  // (V4.914) زرار البطاقات والكشوف ⇒ النتيجة في الملخص نفسه (بتظهر في قائمة المهام)
  const cx = SCOPE === 'cards' ? ['💳 ' + ((R.cards && R.cards.n_cards != null) ? ((R.cards.n_cards || 0) + ' بطاقة/' + (R.cards.n_tx || 0) + ' حركة' + (R.cardstore && R.cardstore.new != null ? ' (جديد ' + R.cardstore.new + ')' : '')) : ('بطاقات: ' + ((R.cards && (R.cards.why || R.cards.st)) || '—'))),
    '📑 ' + (R.stmt && R.stmt.n != null ? ('كشوف: طلب ' + (R.stmt.created || 0) + ' · نزّل ' + (R.stmt.downloaded || 0) + ' · صفوف ' + (R.stmt.rows_new || 0) + (R.stmt.accts && R.stmt.accts.length ? ' · ' + R.stmt.accts.map((x) => (x.tail || '') + ':' + (x.st || '')).slice(0, 4).join(' ') : '')) : ('كشوف: ' + ((R.stmt && R.stmt.st) || '—')))] : [];
  return [lg, rd, R.store ? ('تغيّر ' + (R.store.changed || 0)) : ''].concat(cx).concat([lo, st !== 'ok' && stop ? 'وقف: ' + stop : '']).filter(Boolean).join(' · ');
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
  if (!start.ok || !start.data || start.data.ok !== true) {
    log('skip: ' + String((start.data && (start.data.skip || start.data.err)) || start.status).slice(0, 40)); const sk = start.ok && start.data ? String(start.data.skip || '') : '';
    // (938) المزامنة اليدوية: «gap» (الفاصل بين الشركات) أو «busy» (مهمة تحويل شغالة) ⇒ كود 12 + ثواني الانتظار في BM_WAIT_FILE ⇒ حلقة الـworkflow تستنى وتكمّل
    //  بدل ما تقف (الحد: BM_WAIT_MAX ثانية للمرة الواحدة — الـworkflow بيبعته لليدوي بس؛ من غيره = زي الأول 10)
    const wmax = Number(env.BM_WAIT_MAX) || 0;
    if (wmax > 0 && env.BM_RUN_PREFIX === 'manual:' && (sk === 'gap' || sk === 'busy')) {
      const w = sk === 'gap' ? Math.ceil(Number(start.data.wait) || 0) : Math.max(5, Number(env.BM_BUSY_WAIT) || 45);
      if (w > 0 && w <= wmax) { if (env.BM_WAIT_FILE) { try { require('fs').writeFileSync(env.BM_WAIT_FILE, String(w)); } catch { /* */ } } log('wait ' + sk + ' ' + w + 's'); return 12; }
    }
    return sk === 'no-cred' ? 1 : sk ? 10 : 11;   // no-cred: المهمة اتسجلت failed ⇒ اللفة تكمّل للي بعده
  }
  const cfg = start.data, JOB = Number(cfg.id || 0); JOB_ID = JOB; setStep('start');
  LITE = cfg.lite === true && env.BM_LITE !== '0'; if (LITE) log('lite mode');
  { const es = BF.effScope(cfg, env); QUICK = es.quick; if (cfg.scope === 'quick' && !QUICK) log('quick off ⇒ manual'); cfg.scope = es.scope; cfg.nav = es.nav; if (QUICK) log('scope quick'); }   // (V4.962) «⚡ تحديث سريع»: أرصدة بس · BM_BAL_QUICK=0 ⇒ ينزل لـ«مزامنة الآن» (full · nav=false) مش مجدولة كاملة
  SCOPE = cfg.scope === 'cards' ? 'cards' : cfg.scope === 'stmt' ? 'stmt' : (cfg.scope === 'full' && cfg.nav === false ? 'manual' : ''); if (SCOPE) log('scope ' + SCOPE);   // (V4.914 · 721) cards = زرار «البطاقات والكشوف» (ميزانية أكبر) · manual = «مزامنة الآن» (من غير بطاقات/كشوف إلا طلب كشف يدوي مفتوح)   // (V4.914 · 721) المجدولة خفيفة: أرصدة + تحويلات بالـAPI بس (الجلسة أقصر)؛ البطاقات/الكشوف/شاشات التحويلات للطلب اليدوي
  if (!(JOB > 0)) { log('bad job'); return 1; }
  let base = null; try { base = new URL(cfg.base); } catch { /* */ }
  const local = base && DRY && ['127.0.0.1', 'localhost'].includes(base.hostname) && base.protocol === 'http:';
  if (!base || !(base.protocol === 'https:' || local)) { await rpcR('bm_job_finish', { p_id: JOB, p_st: 'failed', p_stop: 'bad-base', p_sum: 'رابط صفحة الدخول غير صالح', p_report: null }); return 1; }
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
      const a = await pingAlive();   // (V4.962) + المرحلة الحالية
      if (a.ok && a.data && a.data.stop === true && !USER_STOP) {
        USER_STOP = true; timedOut = true; log('stop requested by user');
        try { LAST_URL = page && !page.isClosed() ? page.url() : ''; if (page) page.close().catch(() => {}); } catch { /* */ }
      }
    } catch { /* */ } finally { aliveBusy = false; }
  }, Math.max(1000, Number(env.BM_ALIVE_MS) || 10000));
  let st = 'ok', stop = '', rows = null;
  try {
    setStep('browser');
    const { chromium } = require(env.PW_MODULE || 'playwright');
    browser = await chromium.launch({ headless: true });
    ctx = await browser.newContext({ locale: 'ar-EG', viewport: { width: 1366, height: 900 }, serviceWorkers: 'block', acceptDownloads: true });   // (676) تنزيل ملف الكشف
    ctx.setDefaultTimeout(30000);
    await ctx.route('**/*', guardRoute);
    page = await ctx.newPage();
    page.on('request', onRequest); page.on('response', onResponse);
    setStep('login'); await doLogin(base, user, pw, 'inquiry');
    if (QUICK) {   // (V4.962) النطاق السريع: ملخص الحسابات + التفاصيل بس ⇒ خروج (من غير لوحة/جرس/تحويلات/بطاقات/كشوف/إيصالات)
      setStep('read'); rows = await readBalances();
      R.quick = true; R.dash = { st: 'quick-skip' }; R.bell = { st: 'quick-skip' }; R.tx = { skip: 'quick' }; R.txnav = { skip: 'quick' }; R.cards = { st: 'quick-skip' }; R.stmt = { st: 'quick-skip' };
    } else {
    // (V4.896 · 665) لوحة البنك (المتاح/تحت التسوية/تحت التحصيل لكل عملة) — أي فشل ⇒ تحذير بس والقراءة القديمة بتكمّل
    setStep('dash'); try { await readDash(); } catch (eD) { R.dash = { ...(R.dash || {}), st: 'err', err: safeErr(eD) }; }
    setStep('bell'); try { await bellRead(); } catch (eB) { R.bell = { ...(R.bell || {}), st: 'err', err: safeErr(eB) }; }   // (668) جرس البوابة — على اللوحة، قبل الحسابات
    setStep('read'); rows = await readBalances();
    // (V4.994) الأرصدة تتحفظ أول ما تتقري — تظهر في البرنامج من غير انتظار الحركات والخروج. الحفظ النهائي تحت زي ما هو (المتغيّر بس). الإيقاف: BM_BAL_EARLY=0
    if (env.BM_BAL_EARLY !== '0' && rows && rows.length) { try { const er = await rpc('bm_balance_store', { p_job: JOB, p_rows: rows }); R.early = !!(er.ok && er.data && er.data.ok); } catch { R.early = false; } }
    setStep('tx'); try { await txScan(cfg.nav !== false && !LITE); } catch (eTx) { if (eTx instanceof Stop) throw eTx; R.tx = { err: safeErr(eTx) }; }   // (V4.863) قراءة بس
    // (V4.878 · 639) المزامنة اليدوية من غير شاشات التحويلات (≈75 ث لكل شركة) — القاعدة بترجّع nav:false (p2.bm_fast_manual)؛ المجدولة زي ما هي
    setStep('txnav'); if (cfg.nav !== false && !LITE) { try { await txNav(); } catch (eNv) { if (eNv instanceof Stop) throw eNv; R.txnav = { err: safeErr(eNv) }; } }   // (V4.867) شاشات التحويلات زي تسجيل المالك — قراءة بس
    // (V4.917) طلب المالك 20/12: «تحويلات في انتظار التصريح ومش ظاهرة» — «داخل بنك مصر» والأقسام دي من الشاشات بس ⇒ نقرا قسمي التصريح (≈20–30 ث). الإيقاف: BM_TXNAV_WAIT=0
    else if (env.BM_TXNAV_WAIT !== '0' && SCOPE !== 'cards' && SCOPE !== 'stmt') { try { await txNav(TXPEND ? ['submitted', 'pending'] : ['submitted']); } catch (eNv) { if (eNv instanceof Stop) throw eNv; R.txnav = { err: safeErr(eNv) }; } R.txnav = { ...(R.txnav || {}), mode: LITE ? 'lite-wait' : 'manual-wait' }; log('txnav wait-only (' + (LITE ? 'lite' : 'manual') + ')'); }
    else { R.txnav = { skip: LITE ? 'lite' : SCOPE === 'cards' || SCOPE === 'stmt' ? SCOPE : 'manual' }; log('txnav skipped (' + (LITE ? 'lite' : 'manual') + ')'); }
    // (V4.896 · 672) حركات البطاقات — قراءة بس بميزانية ≈40 ث؛ أي فشل ⇒ في التقرير بس (ما يوقّعش المهمة)
    setStep('cards'); if (LITE || SCOPE === 'manual' || SCOPE === 'stmt') R.cards = { st: LITE ? 'lite' : SCOPE === 'stmt' ? 'stmt-skip' : 'manual-skip' }; else try { await cardsRead(); } catch (eC) { if (eC instanceof Stop) throw eC; R.cards = { ...(R.cards || {}), st: 'err', err: safeErr(eC) }; }
    // (V4.896 · 676) كشف الحساب تلقائياً (المرحلة 2 بقرار المالك) — طلب/تنزيل/تخزين؛ أي فشل ⇒ في التقرير بس
    // (V4.949 · 803) stmt_open = أي طلب كشف مفتوح (تلقائي أو يدوي، معلق أو جاهز) ⇒ يتفحص ويتنزّل في أي مزامنة — كان بيتعدّى (job 619: manual-skip والكشف جاهز على البنك). الإيقاف: BM_STMT_OPEN=0 أو p2.bm_stmt_flow
    if (env.BM_STMT_OPEN === '0') cfg.stmt_open = false;
    setStep('stmt'); if ((LITE || SCOPE === 'manual') && cfg.stmt_pending !== true && cfg.stmt_open !== true) R.stmt = { st: LITE ? 'lite' : 'manual-skip' }; else try { await stmtAuto(JOB, cfg); } catch (eS) { if (eS instanceof Stop) throw eS; R.stmt = { ...(R.stmt || {}), st: 'err', err: safeErr(eS) }; }
    }   // (V4.962) نهاية المسار الكامل (غير quick)
  } catch (e) {
    if (e instanceof Stop) { st = 'stopped'; stop = e.reason; R.stop = { reason: e.reason, detail: String(e.detail || '').slice(0, 60), page: curPage }; if (R.login.st === 'not-run') R.login.st = e.reason; }
    else { st = 'failed'; stop = timedOut ? 'timeout' : 'error'; R.stop = { reason: stop, detail: safeErr(e), page: curPage }; if (R.login.st === 'not-run') R.login.st = 'error'; }
    log('stop: ' + stop);
  }
  if (USER_STOP) { st = 'stopped'; stop = 'user'; R.stop = { reason: 'user', detail: '', page: curPage }; }
  // تخزين الأرصدة (لو اتقروا) — القيم بتروح للجدول المحمي بس
  setStep('store');
  if (rows && rows.length) {
    let dRows = []; try { dRows = dashApply(rows); } catch (eA) { R.dash = { ...(R.dash || {}), map_err: safeErr(eA) }; }   // (V4.896) صفوف kind:'dash' — القاعدة القديمة بتتخطّاها
    const sres = await rpc('bm_balance_store', { p_job: JOB, p_rows: rows.concat(dRows) });
    if (sres.ok && sres.data && sres.data.ok) { R.store = { seen: sres.data.seen, changed: sres.data.changed }; log('store seen=' + sres.data.seen + ' changed=' + sres.data.changed); }
    else { R.store = { err: String((sres.data && sres.data.err) || sres.status).slice(0, 30) }; if (st === 'ok') { st = 'failed'; stop = 'store_failed'; } }
  } else if (st === 'ok') { st = 'failed'; stop = 'no-rows'; }
  rows = null;
  // (626) التحويلات ⇒ bm_tx_store (الجديد/المتغيّر بس). فشلها ما يوقّعش المهمة.
  if (TXROWS.length) {
    try {
      if (TXPEND && env.BM_TXOK !== '0' && TXROWS.length < 3000) { TXROWS.push({ kind: 'meta', secs_ok: [...TXOK] }); R.txok = [...TXOK]; }   // (668) القاعدة القديمة بتتخطّاه (نوع مش معروف)
      const tres = await rpc('bm_tx_store', { p_job: JOB, p_rows: TXROWS });
      if (tres.ok && tres.data && tres.data.ok) { R.txstore = { seen: tres.data.seen, new: tres.data.new, chg: tres.data.chg }; log('txstore seen=' + tres.data.seen + ' new=' + tres.data.new + ' chg=' + tres.data.chg); }
      else R.txstore = { err: String((tres.data && (tres.data.err || tres.data.code)) || tres.status).slice(0, 30) };
    } catch (eTs) { R.txstore = { err: safeErr(eTs) }; }
  }
  TXROWS = null;
  // (668) إشعارات الجرس ⇒ bm_bell_store (الجديد بس). القاعدة القديمة (مفيش الدالة) ⇒ خطأ في التقرير بس
  if (BELLROWS.length) {
    try {
      const bres = await rpc('bm_bell_store', { p_job: JOB, p_rows: BELLROWS });
      if (bres.ok && bres.data && bres.data.ok) { R.bellstore = { seen: bres.data.seen, new: bres.data.new }; log('bellstore seen=' + bres.data.seen + ' new=' + bres.data.new); }
      else R.bellstore = { err: String((bres.data && (bres.data.err || bres.data.code)) || bres.status).slice(0, 30) };
    } catch (eBs) { R.bellstore = { err: safeErr(eBs) }; }
  }
  BELLROWS = null;
  // (672) حركات البطاقات ⇒ bm_card_store (الجديد بس + تغيّر الحالة). القاعدة القديمة (مفيش الدالة) ⇒ خطأ في التقرير بس
  if (CARDROWS && CARDROWS.length) {
    try {
      const cres = await rpc('bm_card_store', { p_job: JOB, p_rows: CARDROWS });
      if (cres.ok && cres.data && cres.data.ok) { R.cardstore = { seen: cres.data.seen, new: cres.data.new, chg: cres.data.chg, cards: cres.data.cards }; log('cardstore seen=' + cres.data.seen + ' new=' + cres.data.new + ' chg=' + cres.data.chg); }
      else R.cardstore = { err: String((cres.data && (cres.data.err || cres.data.code)) || cres.status).slice(0, 30) };
    } catch (eCs) { R.cardstore = { err: safeErr(eCs) }; }
  }
  CARDROWS = null;
  // (632) الإيصالات الرسمية + التفاصيل (بعد التخزين عشان الجديد يدخل في نفس المزامنة) — قبل الخروج
  if (st === 'ok' && !USER_STOP && !QUICK) { setStep('rcpt'); try { await rcptRun(JOB); } catch (eRc) { if (eRc instanceof Stop) { R.rcpt = { stop: eRc.reason }; } else R.rcpt = { ...(R.rcpt || {}), fatal: safeErr(eRc) }; } }
  if (alive) clearInterval(alive);
  if (USER_STOP) {
    st = 'stopped'; stop = 'user'; if (!R.stop) R.stop = { reason: 'user', detail: '', page: curPage };
    // الصفحة اتقفلت ⇒ صفحة جديدة على نفس الجلسة عشان الخروج يتأكد (الحارس على الـcontext كله ⇒ قراءة بس)
    if (ctx && LOGGED_IN) { try { page = await ctx.newPage(); if (/^https?:/.test(LAST_URL) && sameOrigin(LAST_URL)) await page.goto(LAST_URL, { waitUntil: 'domcontentloaded', timeout: 20000 }); } catch { /* */ } }
  }
  setStep('logout'); await doLogout().catch(() => {});   // دايماً — حتى بعد الإيقاف
  try { if (browser) await browser.close(); } catch { /* */ }
  clearTimeout(wd);
  if (st === 'ok' && R.logout.verified === 'no') { st = 'failed'; stop = 'logout_unverified'; }
  if (FAST) R.tm = BF.tmFrom(T0, TM, env.BM_BAL_T0, Date.now());   // (V4.962) توقيت المراحل (ثواني — من غير قيم) · tm.prep من BM_BAL_T0 (الـworkflow)
  const rep = buildReport();
  const tmS = FAST ? BF.tmSummary(R.tm) : '';
  const f = await rpcR('bm_job_finish', { p_id: JOB, p_st: st, p_stop: stop, p_sum: (USER_STOP ? 'أوقفها المستخدم · ' : '') + summary(st, stop) + (QUICK ? ' · ⚡ سريع' : '') + (tmS ? ' · ' + tmS : ''), p_report: rep });
  clearTimeout(hard);
  log('finish ' + st + (stop ? ' (' + stop + ')' : '') + ' saved=' + !!(f.data && f.data.ok) + ' leak_fixed=' + rep.leak_fixed);
  if (USER_STOP) return 10;   // الإيقاف ⇒ حلقة الـworkflow تقف (والمطالبة الجاية بنفس التشغيلة بترجع stopped ⇒ 10 برضه)
  return st === 'ok' ? 0 : 1;
}

main().then((c) => process.exit(c), (e) => { log('fatal ' + safeErr(e)); process.exit(1); });
