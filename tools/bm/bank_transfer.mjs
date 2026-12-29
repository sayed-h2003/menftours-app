// بنك مصر — 💸 زر التحويل، المرحلة 1 (733). بيتشغّل من bank-transfer.yml (workflow_dispatch بـ job_id من دالة الحافة bm — kind 'transfer').
//  مستخدم البنك هنا **Maker بس**: التقديم بيعمل تحويل «مقدَّم للتصريح» والأدمن بتاع البنك بيصرّح/يرفض على موقع البنك بالـOTP بتاعه.
//  الخطوات: bm_tx_out_claim (بيانات Maker من الخزنة مرة واحدة) ⇒ Chromium headless ⇒ دخول ⇒ GET non-financial/beneficiaries/transfer/:cif ⇒ bm_benef_store
//   ⇒ (مهمة «تحديث المستفيدين» بس ⇒ خلاص) ⇒ submitReady (مسار التقديم معروف + BM_TF_SUBMIT=1 + p2.bm_tf_submit) — غير كده بيقف **قبل** ما يطلب OTP
//   ⇒ GET cutoff (ميعاد آخر تنفيذ — قراءة) ⇒ bm_tx_out_state(otp_wait) (القاعدة بتراجع المستفيد من تاني بعد التحديث) ⇒ bm_otp_take كل 2 ث لحد 90 ث
//   ⇒ submitTransfer(kind, body, otp): الحارس بيتسلّح لطلب POST **واحد** لمسار التقديم بالظبط ⇒ طلب واحد (رأس otp) ⇒ بيتقفل في finally
//   ⇒ bm_tx_out_state(submitted + مرجع البنك | failed | unknown) ⇒ **خروج من البنك دايماً (finally)** ⇒ bm_job_finish (تقرير من غير قيم).
//  الأمان: الحارس (lib.guard) GET + الدخول/الخروج/التجديد بس — أي POST تاني (حتى تفاصيل الحساب/الكشف/البطاقات/رسوم السويفت) ممنوع ومتسجّل.
//   الاستثناء الوحيد: lib.armOnce/armedOk لنداء التقديم المباشر (ctx.request) — مرة واحدة، مسار تحويل بس، 30 ث. صفحة البنك نفسها ما بتقدرش تستخدم التسليح.
//   الـOTP بيتمسح من القاعدة لحظة ما يتسلّم، وبيتعمله addSecret (مش في أي مخرجات/تقرير)، وبيتبعت مرة واحدة بس. رسوم السويفت (calculateSwiftFees POST) مش بتتنادى.
//  ⚠️ TODO (تسجيل المالك): مسار وجسم طلب التقديم الحقيقي لـIBM وACH + شكل الرد (رقم المرجع). لحد ما يتسجّلوا: SUBMIT_EP = null ⇒ submit-endpoint-unknown.
//  اختبار محلي: tools/bm/transfer_dryrun.mjs (بنك + قاعدة وهميين — mock_bank.startTransferMock) — BM_DRY=1 بيسمح بـ http://127.0.0.1 بس.
//  (V4.928 · 761) 🧪 «التجربة الجافة» (BM_TF_DRYRUN=1 من مدخل الـworkflow dry=1 ⇐ زرار المدير «🧪 تجربة جافة» ⇐ bm_tx_out_dry): bm_tx_dry_claim (مش bm_tx_out_claim)
//   ⇒ دخول Maker ⇒ المستفيدين ⇒ فتح شاشة التحويل (IBM/ACH) ⇒ اختيار الحساب + المستفيد + المبلغ + الوصف من المسودة ⇒ **وقوف قبل زرار التأكيد وقبل أي طلب رمز**
//   ⇒ لقطات مغطّاة (مخزن خاص bm-dry) + تسجيل الطلبات (مسار مخفي + أسماء الحقول/الرؤوس بس) في التقرير ⇒ خروج دايماً.
//   الحارس الجاف (tf_dry.mjs) في الكود: رفض أي ضغطة على تأكيد/تقديم/OTP/إرسال/طلب رمز (السكربت + الصفحة نفسها) + منع أي طلب لمسار OTP/تأكيد/تقديم
//   (حتى GET) وأي كتابة على تحويل/مستفيد. الوضع ده ما بيلمسش p2.bm_tf_submit ولا حالة الطلب (bm_tx_out_state/OTP/التقديم مقفولين فيه).
//  (930 · bmsub · 765) 🚀 لو مفيش مسار API متسجّل (الإنتاج) ⇒ التقديم **من شاشة البنك** (uiSubmit): تعبئة زي الجاف ⇒ «استمر» ⇒ مراجعة/مطابقة ⇒ «تأكيد» ⇒ رمز تطبيق التوكين ⇒ تأكيد واحد.
//   الحارس بالمراحل (SUB): كتابة واحدة بس في المرحلة الأخيرة · الأقفال: BM_TF_SUBMIT=1 + p2.bm_tf_submit + المدير (765) + المبلغ ≤ p2.bm_tf_cap.
//  (V4.943 · 778) 📒 مستفيد مش متسجّل في البنك (benef.src = 'local' · داخل بنك مصر بس): تاب «مستفيد جديد» ⇒ كتابة رقم الحساب والاسم (fillNewBenef) ⇒ باقي الخطوات زي ما هي،
//   والمراجعة بمطابقة أشد (tf_newbene.reviewNew): الرقم **كامل** واسم صاحب الحساب لازم يبانوا، وحساب الخصم بيتقرا من الفورم قبل «استمر» (senderCheck ⇒ account-changed). BM_TF_NEWBENE=0 يقفله. تحويل لبنك تاني (ACH): مقفول إلا BM_TF_ACH=1 (للمستفيد المسجّل بس — ach949: مراجعة برقم الحساب + فحص شكل كل كتابة N.achWrite).
//  (V4.954 · bnk954) ⚡ تسريع: كل «نوم ثابت»/networkidle بقى له شرط حقيقي (العنصر المطلوب ظاهر + الصفحة هديت) **والحد الأقصى هو نفس الانتظار القديم بالظبط** (ready/until)
//   — الشرط ما اتحققش ⇒ نفس السلوك القديم. حفظ المستفيدين وميعاد البنك بالتوازي مع التعبئة (وبيخلصوا **قبل** otp_wait) · رفع اللقطات في الخلفية · توقيت كل مرحلة في report.dry.tm.
//   اللي بعد وصول الرمز (الكتابة/الضغطة الأخيرة/قراية الرد) ما اتلمسش. الإيقاف: متغير المستودع BM_TF_FAST=0 ⇒ الانتظارات القديمة.
import { createRequire } from 'node:module';
import * as L from './lib.mjs';
import * as D from './tf_dry.mjs';
import * as N from './tf_newbene.mjs';
import * as V from './tf_verify.mjs';   // (bnk956) التأكد من قوايم البنك بعد الرفض/انقطاع الرد
import { makeAux } from './tf_aux.mjs';   // (840) إضافة مستفيد لقائمة البنك + بين حسابات الشركة

const env = process.env;
const require = createRequire(import.meta.url);
const SB_URL = (env.SB_URL || '').replace(/\/+$/, ''), SB_KEY = env.SB_KEY || '';
const DRY = env.BM_DRY === '1';
const JOB = Number(env.JOB_ID || 0);
const T0 = Date.now();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const OTP_MS = DRY && Number(env.BM_TF_OTP_MS) > 0 ? Number(env.BM_TF_OTP_MS) : 180000;   // (930) 3 د (القاعدة 765 بقت 180 ث)   // نافذة الـOTP (الاختبار بس بيقصّرها)
// (761) التجربة الجافة: من مدخل الـworkflow (dry=1) — أو لو القاعدة رجّعت mode='dry'. أي واحد فيهم ⇒ جاف (الأمان بيكسب).
const DRYRUN = env.BM_TF_DRYRUN === '1';
let DRY_MODE = DRYRUN;
const SELFTEST = DRY ? String(env.BM_TF_DRY_SELFTEST || '') : '';   // اختبار الحارس محلياً بس (BM_DRY=1 + 127.0.0.1)

// ===== (bnk954) ⚡ انتظار الحالة بدل النوم الثابت =====
const FAST = env.BM_TF_FAST !== '0';
const idle = (ms) => page.waitForLoadState('networkidle', { timeout: ms }).catch(() => {});
const oldWait = (cap, fixed) => async () => { if (cap) await idle(cap); if (fixed) await sleep(fixed); };   // الانتظار القديم زي ما كان
const FW = { hit: 0, cap: 0 };   // خرج بالشرط / وصل للحد القديم
// ينتظر old() (الحد الأقصى) ويخرج بدري لو cond رجّع true قراءتين ورا بعض · min = أقل انتظار. ⇒ true لو خرج بالشرط
async function ready(cond, old, min = 0) {
  const t0 = Date.now(), o = old();
  if (!FAST) { await o; return false; }
  let done = false, n = 0; o.then(() => { done = true; }, () => { done = true; });
  while (!done) {
    if (await cond().catch(() => false)) { if (++n >= 2 && Date.now() - t0 >= min) { FW.hit++; return true; } } else n = 0;
    await Promise.race([o, sleep(120)]).catch(() => {});
  }
  FW.cap++; return false;
}
// حلقة «n مرة كل ms» القديمة بنفس المدة الكلية وخطوة أقصر ⇒ أول قيمة صحيحة
async function until(fn, n, ms) {
  const end = Date.now() + n * ms;
  for (;;) { const v = await fn(); if (v || Date.now() >= end) return v; await sleep(FAST ? Math.min(150, ms) : ms); }
}
// طلبات الموقع نفسه اللي لسه شغالة (التتبع/الصور/الاتصالات المفتوحة مش محسوبة)
const INF = new Set();
const infAdd = (rq) => { if (sameOrigin(rq.url()) && /^(xhr|fetch|document|script)$/.test(rq.resourceType())) INF.add(rq); };
const infDel = (rq) => { INF.delete(rq); };
const pageHooks = (pg) => { INF.clear(); pg.on('request', infAdd); pg.on('requestfinished', infDel); pg.on('requestfailed', infDel); };
// الصفحة هديت: مفيش طلب شغال ولا علامة تحميل، والشكل ما اتغيّرش من آخر قراءة
function calm(also) {
  let last = '';
  return async () => {
    const g = INF.size ? '' : await page.evaluate((LD) => { const l = document.querySelector(LD); return l && l.getClientRects().length ? '' : document.body.querySelectorAll('*').length + ':' + document.body.innerText.length; }, REC.loading).catch(() => '');
    const ok = !!g && g === last; last = g;
    return ok && !INF.size && (!also || !!(await also()));
  };
}
const netQuiet = async () => !INF.size;
// ===== (bnk954) ⏱ توقيت المراحل (ثواني — من غير قيم) =====
const TM = [];
const mark = (k) => { TM.push([k, Date.now()]); };
function tmOut() {
  const o = {}, j0 = Number(env.BM_TF_T0) || 0; let p = T0;
  if (j0 > 0 && T0 > j0 && T0 - j0 < 9e5) o.prep = Math.round((T0 - j0) / 100) / 10;   // تجهيز الجهاز (checkout + المتصفح)
  for (const [k, t] of TM) { o[k] = Math.round(((o[k] || 0) + (t - p) / 1000) * 10) / 10; p = t; }
  return o;
}

// ===== حجب القيم من كل المخرجات =====
const SECRETS = new Set();
const rawOut = process.stdout.write.bind(process.stdout), rawErr = process.stderr.write.bind(process.stderr);
const scrubOut = (s) => { let o = String(s); for (const x of SECRETS) if (x && o.includes(x)) o = o.split(x).join('***'); return o; };
process.stdout.write = (s, ...a) => rawOut(scrubOut(s), ...a);
process.stderr.write = (s, ...a) => rawErr(scrubOut(s), ...a);
function addSecret(v) { const s = String(v == null ? '' : v).trim(); if (s.length >= 3 && !/^(true|false|null|EGP|USD|SAR|EUR|GBP|IBM|ACH|SWI|maker)$/i.test(s)) SECRETS.add(s); }
const log = (s) => console.log('[bmtf] ' + s);
const safeErr = (e) => scrubOut(String((e && (e.name + ': ' + e.message)) || e)).split('\n')[0].replace(/https?:\/\/\S+/g, '<url>').replace(/\d{4,}/g, '#').slice(0, 120);

async function rpc(fn, body) {
  const r = await fetch(`${SB_URL}/rest/v1/rpc/${fn}`, { method: 'POST', headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  let data = null; try { data = await r.json(); } catch { /* */ }
  return { ok: r.ok, status: r.status, data };
}
// (bmfix 22/12) الكتابات المهمة (النتيجة/المستفيدين): 3 محاولات مع انتظار متزايد لو 5xx/521 أو انقطاع شبكة — عشان مهمة ناجحة ما تتسجّلش «stale» بسبب عطل عابر في القاعدة. 4xx ما بيتعادش.
async function rpcR(fn, body, tries = 3) {
  let last = null;
  for (let i = 0; i < tries; i++) {
    try { last = await rpc(fn, body); if (last.status < 500) return last; log('rpc ' + fn + ' http ' + last.status + ' (try ' + (i + 1) + ')'); }
    catch (e) { last = { ok: false, status: 0, data: null, err: safeErr(e) }; log('rpc ' + fn + ' net-error (try ' + (i + 1) + ')'); }
    if (i < tries - 1) await sleep(2000 * (i + 1) + Math.floor(Math.random() * 1000));
  }
  return last;
}

// ===== الحالة =====
let ORIGIN = '', API_PREFIX = '', CIF = '', curPage = 'start', BYPASS = '';
let ctx = null, page = null, browser = null, timedOut = false, LOGGED_IN = false, AUTH_SENT = false, API_OK = 0;
let TF_KIND = '', FEES_N = 0, TF_TX = null;   // (bmach) نوع التحويل + عدد استعلامات الرسوم المسموحة (بنك محلي بس)
let AUX = null;                // (840) المهمة إضافة مستفيد / بين الحسابات ⇒ كل كتابات الصفحة بتعدّي على حارسه هو بس
let RV_SUM = null, FORM_NOTE = '';   // (V4.949) ملخص المراجعة (قيم) — للقاعدة مع otp_wait بس، ممنوع يدخل R/التقرير/السجل
let FEE_Q = null;              // (V4.950) آخر رد لاستعلام الرسوم { mode, fees } — في الذاكرة بس
let ARM = null;               // التسليح الحالي (طلب التقديم بس)
const AUTH_HDR = {}, PROTO = {};
const GUARD = new Map();
const R = { v: 1, kind: 'transfer', mode: '', host: '', login: { st: 'not-run' }, logout: { called: false }, guard: { blocked: [], allowed: [] }, benef: { st: 'not-run' }, tx: { st: 'not-run' }, stop: null };
class Stop extends Error { constructor(reason, detail = '') { super(reason); this.reason = reason; this.detail = detail; } }
class DryRefuse extends Stop { constructor(why, hit) { super('dry-refused', why + ':' + hit); } }
const sameOrigin = (u) => { try { return new URL(u).origin === ORIGIN; } catch { return false; } };

// ===== الحارس =====
const NONGET_OK = new Set(['login', 'logout', 'refresh']);   // أضيق من lib.guard: مفيش تفاصيل حساب/كشف/بطاقات في سكربت التحويل
function guardBump(kind, method, url, rule) {
  const k = kind + ' ' + method + ' ' + L.maskUrlForLog(url) + ' ' + rule;
  const g = GUARD.get(k) || { kind, m: method, p: L.maskUrlForLog(url), rule, n: 0 };
  g.n++; GUARD.set(k, g); return g.n === 1;
}
async function sendOnce(route) {   // مرة واحدة بالظبط (من غير إعادة ولا تحويل)
  try { const x = await route.fetch({ maxRetries: 0, maxRedirects: 0, timeout: 60000 }); return await route.fulfill({ response: x }); } catch { return route.abort('connectionreset').catch(() => {}); }   // مفيش رد ⇒ unknown (مش failed)
}
async function guardRoute(route) {
  const rq = route.request(), m = String(rq.method()).toUpperCase(), u = rq.url();
  if (AUX) {   // (840)
    const v = AUX.route(rq, m, u);
    if (v === 'final') {   // الطلب النهائي: كروم بيعيد POST لوحده (تحت الاعتراض) لو الوصلة المستخدمة اتقطعت ⇒ ممكن يوصل البنك مرتين. fetch من غير إعادة ولا تحويل = مرة واحدة بالظبط
      guardBump('allowed', m, u, 'aux-final'); log('AUX-FINAL ' + m + ' ' + L.maskUrlForLog(u));
      if (env.BM_AUX_SEND === 'browser') return route.continue();
      return sendOnce(route);
    }
    if (v === 'allow') { guardBump('allowed', m, u, 'aux'); log('AUX-ALLOW ' + m + ' ' + L.maskUrlForLog(u)); return route.continue(); }
    if (v === 'block') { netMark(rq, 'aux'); if (guardBump('blocked', m, u, 'aux')) log('AUX-BLOCK ' + m + ' ' + L.maskUrlForLog(u)); return route.abort('blockedbyclient'); }
  }
  // (bmach) بنك محلي: استعلام الرسوم مسموح قبل «استمر» بس (من غيره الشاشة مش بتكمّل) · BM_TF_FEESQ=0 يوقفه
  if (TF_KIND === 'ach' && (DRY_MODE || (SUB.on && ['fill', 'continue'].includes(SUB.stage))) && env.BM_TF_FEESQ !== '0' && FEES_N < 8 && D.feesQuery(m, u, ORIGIN, rq.postData()) && (env.BM_TF_INSTANT === '0' || /\/ipn\//.test(u) === (modeWant(TF_TX) === 'instant'))) {   // (V4.950) رسوم النوع المختار بس
    FEES_N++; if (R.tx) R.tx.fees_ep = /\/ipn\//.test(u) ? 'ipn' : 'ach'; if (guardBump('allowed', m, u, 'fees-query')) log('FEES-ALLOW ' + L.maskUrlForLog(u)); return route.continue();
  }
  if (SUB.on && sameOrigin(u) && !['GET', 'HEAD', 'OPTIONS'].includes(m)) {   // (930) وضع التقديم من الشاشة: كتابة الصفحة بالمرحلة (الدخول/الخروج زي ما هم)
    const g0 = L.guard(m, u, ORIGIN);
    if (!(g0.ok && NONGET_OK.has(g0.rule))) {
      if (subGuard(rq, m, u)) { guardBump('allowed', m, u, 'sub-' + (SUB.final && SUB.final.rq === rq ? 'final' : SUB.stage)); log('SUB-ALLOW ' + m + ' ' + L.maskUrlForLog(u)); if (env.BM_TF_SEND === 'direct' && SUB.final && SUB.final.rq === rq) { R.tx.send = 'direct'; return sendOnce(route); }   // (bnk956) مقفول افتراضياً — ما يتفتحش إلا بعد نجاحه في الشاشتين الجداد
        return route.continue(); }
      if (guardBump('blocked', m, u, 'sub-' + SUB.stage)) log('SUB-BLOCK ' + m + ' ' + L.maskUrlForLog(u) + ' (' + SUB.stage + ')');
      return route.abort('blockedbyclient');
    }
  }
  if (DRY_MODE || (SUB.on && SUB.stage === 'fill')) {   // (761) الحارس الجاف قبل أي حاجة: OTP/تأكيد/تقديم بأي طريقة + أي كتابة على تحويل/مستفيد ⇒ abort + تسجيل الشكل (من غير قيم)
    const dn = D.dryNet(m, u, ORIGIN);
    if (dn.block) { netMark(rq, dn.rule); if (guardBump('blocked', m, u, dn.rule)) log('DRY-BLOCK ' + m + ' ' + L.maskUrlForLog(u) + ' (' + dn.rule + ')'); return route.abort('blockedbyclient'); }
  }
  const g = L.guard(m, u, ORIGIN);
  if (['GET', 'HEAD', 'OPTIONS'].includes(m) && g.ok) return route.continue();
  if (g.ok && NONGET_OK.has(g.rule)) { guardBump('allowed', m, u, g.rule); return route.continue(); }
  // صفحة البنك نفسها عمرها ما بتاخد التسليح (التسليح لنداءنا المباشر بس) ⇒ أي كتابة من الصفحة ممنوعة
  if (DRY_MODE) netMark(rq, g.ok ? 'tf-strict:' + g.rule : g.rule);
  if (guardBump('blocked', m, u, g.ok ? 'tf-strict:' + g.rule : g.rule)) log('BLOCK ' + m + ' ' + L.maskUrlForLog(u) + ' (' + (g.ok ? 'tf-strict' : g.rule) + ')');
  return route.abort('blockedbyclient');
}
// نداءاتنا المباشرة: GET بالحارس العادي · POST بس لو متسلّح للمسار ده بالظبط (مرة واحدة)
function assertDirect(method, url) {
  const m = String(method).toUpperCase();
  if (DRY_MODE && (m !== 'GET' || D.dryNet(m, url, ORIGIN).block)) { guardBump('blocked', m, url, 'dry-direct'); throw new Stop('guard', m + ' ' + L.maskUrlForLog(url) + ' dry-direct'); }   // (761)
  if (m === 'GET') { const g = L.guard(m, url, ORIGIN); if (!g.ok) throw new Stop('guard', m + ' ' + L.maskUrlForLog(url) + ' ' + g.rule); return 'read'; }
  if (L.armedOk(ARM, m, url, ORIGIN)) { guardBump('allowed', m, url, 'armed-submit'); return 'armed'; }
  guardBump('blocked', m, url, 'not-armed');
  throw new Stop('guard', m + ' ' + L.maskUrlForLog(url) + ' not-armed');
}

// ===== التقاط الجلسة + الـcif =====
const PROTO_KEEP = /^(authorization|x-form-id|x-form-r|x-locale|transactiontype|bm_queuable_header_key|queuable|channelid|x-channel|x-channel-id|x-app-version|accept)$/i;
function onRequest(rq) {
  const u = rq.url(); if (!sameOrigin(u)) return;
  let p = ''; try { p = new URL(u).pathname; } catch { /* */ }
  const h = rq.headers();
  if (L.isLoginPath(p) && rq.method() === 'POST') { AUTH_SENT = true; API_PREFIX = L.loginPrefix(p); if (h['bypass-logout']) BYPASS = String(h['bypass-logout']).slice(0, 40); }
  for (const k of Object.keys(h)) if (/^(authorization|x-[\w-]*(auth|token|session|csrf|xsrf)[\w-]*)$/i.test(k) && h[k]) { AUTH_HDR[k] = h[k]; addSecret(String(h[k]).replace(/^Bearer\s+/i, '')); }
  if (!L.isLoginPath(p) && /\/api\/corporate\//.test(p) && h.authorization && !PROTO.authorization) for (const k of Object.keys(h)) if (PROTO_KEEP.test(k) && h[k]) PROTO[k.toLowerCase()] = h[k];
}
function findCif(v, d = 0) {
  if (!v || typeof v !== 'object' || d > 5) return '';
  for (const k of Object.keys(v)) { const x = v[k]; if (/^cif$|^cifnumber$|^customerid$|^corporatecif$/i.test(k) && (typeof x === 'string' || typeof x === 'number')) { const s = String(x).trim(); if (/^[0-9]{3,20}$/.test(s)) return s; } }
  for (const k of Object.keys(v)) { const r = findCif(v[k], d + 1); if (r) return r; }
  return '';
}
function findTokens(v, d = 0) { const o = []; if (!v || typeof v !== 'object' || d > 4) return o; for (const k of Object.keys(v)) { const x = v[k]; if (typeof x === 'string' && x.length >= 16 && /token|jwt|session|access|refresh|bearer/i.test(k)) o.push(x); else if (x && typeof x === 'object') o.push(...findTokens(x, d + 1)); } return o; }
const YES = (x) => x === true || /^(true|y|yes|1|required)$/i.test(String(x));
// (bmfix 22/12) نفس قاعدة bank_balance.mjs: + sms / challenge* (رد الدخول اللي بيطلب تحدّي)
function otpFlag(v, d = 0) { if (!v || typeof v !== 'object' || d > 4) return false; for (const k of Object.keys(v)) { const x = v[k]; if (/^(otp|mfa|2fa|two[-_]?factor|sms)[-_]?(is)?[-_]?(required|needed|pending)$|^(is|requires?)[-_]?(otp|mfa|2fa|two[-_]?factor)([-_]?required)?$|challenge[-_]?(required|type|id|name)?$/i.test(k) && (YES(x) || (/challenge/i.test(k) && typeof x === 'string' && x.length > 0 && !/^(none|false|n|no)$/i.test(x)))) return true; if (x && typeof x === 'object' && otpFlag(x, d + 1)) return true; } return false; }
// (bmfix 22/12) رسالة/حالة رد الدخول (نص قصير من غير أرقام طويلة) — عشان نعرف «still-on-login» سببه إيه (مثلاً: نفس اليوزر داخل من متصفح تاني)
function authMsg(b) { for (const k of ['message', 'status', 'statusMessage', 'errorMessage', 'error', 'description', 'msg']) { const v = b && b[k]; if (typeof v === 'string' && v.trim() && v.length <= 160 && !/\d{4,}/.test(v)) return v.replace(/\s+/g, ' ').trim().slice(0, 100); } return ''; }
function onResponse(resp) {
  (async () => {
    const u = resp.url(); if (!sameOrigin(u)) return;
    let p = ''; try { p = new URL(u).pathname; } catch { return; }
    if (AUTH_SENT && resp.status() < 400 && /\/api\/corporate\//.test(p) && !L.isLoginPath(p)) API_OK++;
    if (!L.isLoginPath(p)) return;
    let body = null; try { body = await resp.json(); } catch { return; }
    if (!body || typeof body !== 'object') return;
    R.login._otp = otpFlag(body);
    const am = authMsg(body); if (am) R.login.auth_msg = am; R.login.auth_keys = Object.keys(body).filter(L.safeKey).slice(0, 12);   // (bmfix 22/12) أسماء الحقول + رسالة الرد بس
    for (const t of findTokens(body)) addSecret(t);
    if (!CIF) { const c = findCif(body); if (c) { CIF = c; addSecret(c); } }
  })().catch(() => {});
}

// ===== الدخول (نفس طريقة bank_balance.mjs — بنوع مستخدم Maker) =====
async function vis(sel) { try { const l = page.locator(sel); const n = Math.min(await l.count(), 5); for (let i = 0; i < n; i++) if (await l.nth(i).isVisible()) return l.nth(i); } catch { /* */ } return null; }
async function firstVisible(sels) { for (const s of sels) { const e = await vis(s); if (e) return e; } return null; }
async function checkGate(where) {
  if (await vis('iframe[src*="recaptcha/api2/bframe"], iframe[src*="recaptcha/enterprise/bframe"], iframe[src*="hcaptcha"], iframe[src*="challenges.cloudflare"]')) throw new Stop('captcha', where);
  const anchor = await vis('iframe[src*="recaptcha/api2/anchor"], iframe[src*="recaptcha/enterprise/anchor"]');
  if (anchor) { const src = (await anchor.getAttribute('src')) || ''; if (!/size=invisible/.test(src)) throw new Stop('captcha', where); }
  if (await vis('input[autocomplete="one-time-code"], input[name*="otp" i], input[id*="otp" i], input[formcontrolname*="otp" i]')) throw new Stop('otp', where);
}
const USER_SELS = ['input[autocomplete="username"]', 'input[formcontrolname*="user" i]', 'input[name*="user" i]', 'input[id*="user" i]', 'input[type="email"]', 'input[name*="login" i]', 'input[type="text"]'];
const PW_SEL = 'input[type="password"], input#password, input[id*="passw" i], input[name*="passw" i], input[formcontrolname*="passw" i], input[autocomplete="current-password"]';
async function typeIn(el, v) { await el.click({ timeout: 5000 }).catch(() => {}); await el.fill(''); await el.pressSequentially(String(v), { delay: 60 }); }
const isLoginPage = async () => !!(await vis(PW_SEL));
// (bmfix 22/12) رسالة الصفحة الظاهرة (تنبيه/خطأ) — زي bank_balance.mjs: نص قصير ≤100 حرف
async function pageMsg() { return page.evaluate(() => { const e = [...document.querySelectorAll('[role="alert"], .alert, .error, .invalid-feedback, mat-error, .toast-message, .text-danger')].find((x) => x.offsetWidth || x.offsetHeight); return e ? e.innerText.replace(/\s+/g, ' ').trim().slice(0, 100) : ''; }).catch(() => ''); }
async function pickMaker() {   // نوع المستخدم: Maker لو الصفحة بتسأل (من غير ما نختار أي نوع تاني)
  const r = page.locator('input[type="radio"][value*="maker" i], label:has-text("Maker") input[type="radio"], label:has-text("منشئ") input[type="radio"]');
  if (await r.count().catch(() => 0)) { await r.first().check({ timeout: 3000 }).catch(() => {}); return 'maker'; }
  const sel = await vis('select[formcontrolname*="type" i], select[name*="type" i], select[id*="usertype" i]');
  if (sel) { const opts = await sel.locator('option').evaluateAll((os) => os.map((o) => ({ t: o.textContent || '', v: o.value || '' }))).catch(() => []);
    const i = opts.findIndex((o) => /maker|منشئ|منفذ|منفّذ/i.test(o.t + ' ' + o.v));
    if (i >= 0) { await sel.selectOption(opts[i].v); return 'maker'; } }
  return '';
}
async function doLogin(base, user, pw) {
  curPage = 'login'; const t0 = Date.now();
  const r = await page.goto(base.href, { waitUntil: 'domcontentloaded', timeout: 45000 });
  R.login.http = r ? r.status() : 0;
  const formUp = calm(async () => (await vis(PW_SEL)) && (await firstVisible(USER_SELS)));
  await ready(formUp, oldWait(15000, 0));
  await checkGate('login-page');
  const waitPw = async (ms) => { await page.waitForSelector(PW_SEL, { state: 'visible', timeout: ms }).catch(() => {}); return vis(PW_SEL); };
  let pwEl = await vis(PW_SEL);
  if (!pwEl) pwEl = await waitPw(12000);
  // (939 · #567 no-password-field) زي bank_balance V4.891: الصفحة أحياناً بتفتح ناقصة ⇒ إعادة تحميل مرة واحدة (آمن: لسه ما كتبناش أي بيانات دخول) · BM_TF_LOGIN_RELOAD=0 يوقفه
  if (!pwEl && !(await firstVisible(USER_SELS)) && process.env.BM_TF_LOGIN_RELOAD !== '0') {
    R.login.reload = 1;
    await page.reload({ waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {});
    await ready(formUp, oldWait(15000, 0));
    await checkGate('login-page');
    pwEl = await waitPw(12000);
  }
  if (!pwEl) {
    const u1 = await firstVisible(USER_SELS), nx = await firstVisible(['button:has-text("Next")', 'button:has-text("التالي")', 'button:has-text("متابعة")', 'button:has-text("استمرار")', 'form button[type="submit"]']);
    if (u1 && nx) { R.login.two_step = true; R.login.utype = await pickMaker(); await typeIn(u1, user); await sleep(500); await nx.click({ timeout: 5000 }).catch(() => {});
      pwEl = await waitPw(12000); }
  }
  if (!pwEl) {
    // تشخيص من غير قيم: عنوان الصفحة + عدد الخانات + نصوص الأزرار (مقصوصة) + رسالة الصفحة
    try { R.login.page = await page.evaluate(() => { const v = (e) => !!(e.offsetWidth || e.offsetHeight); const cut = (t) => String(t || '').replace(/\s+/g, ' ').replace(/\d{3,}/g, '9').trim().slice(0, 30);
      return { title: cut(document.title), url: location.pathname.replace(/\d{3,}/g, '9').slice(0, 80), inputs: [...document.querySelectorAll('input')].filter(v).map((i) => (i.type || 'text') + ':' + cut(i.name || i.id || i.placeholder || '')).slice(0, 8), buttons: [...document.querySelectorAll('button, a.btn, [role="button"]')].filter(v).map((b) => cut(b.innerText || b.getAttribute('aria-label'))).filter(Boolean).slice(0, 10), h: [...document.querySelectorAll('h1,h2,h3')].filter(v).map((h) => cut(h.innerText)).slice(0, 4) }; }); } catch (e) {}
    R.login.page_msg = await pageMsg().catch(() => null);
    throw new Stop('unexpected', R.login.two_step ? 'no-password-after-next' : 'no-password-field');
  }
  if (!R.login.two_step) {
    R.login.utype = await pickMaker();
    const uEl = await firstVisible(USER_SELS); if (!uEl) throw new Stop('unexpected', 'no-username-field');
    await typeIn(uEl, user); await sleep(400);
  }
  await typeIn(pwEl, pw); await sleep(400);
  if (FAST) {   // خرجنا بدري من انتظار الصفحة ⇒ نتأكد قبل الدخول: مفيش كابتشا ظهرت متأخرة، والخانتين لسه مكتوبين (الصفحة ما اتعادش رسمها)
    await checkGate('login-page');
    if (!R.login.two_step) { const uE = await firstVisible(USER_SELS), pE = await vis(PW_SEL);
      if (uE && pE && ((await uE.inputValue().catch(() => user)) !== user || (await pE.inputValue().catch(() => pw)) !== pw)) { R.login.retyped = 1; await typeIn(uE, user); await sleep(400); await typeIn(pE, pw); await sleep(400); pwEl = pE; } }
  }
  const authWait = page.waitForResponse((rs) => { try { return L.isLoginPath(new URL(rs.url()).pathname) && rs.request().method() === 'POST'; } catch { return false; } }, { timeout: 35000 }).catch(() => null);
  await pwEl.press('Enter');
  await until(async () => AUTH_SENT, 10, 250);
  if (!AUTH_SENT) { const btn = await firstVisible(['form button[type="submit"]', 'button[type="submit"]', 'input[type="submit"]']); if (btn) await btn.click({ timeout: 5000 }).catch(() => {}); }
  const ar = await authWait;
  if (!ar) { await checkGate('after-submit'); throw new Stop('unexpected', 'no-auth-response'); }
  R.login.auth_http = ar.status();
  if (ar.status() >= 500 || ar.status() === 429) { R.login.page_msg = await pageMsg(); throw new Stop('unexpected', 'bank-http-' + ar.status()); }
  if (ar.status() >= 400) { await checkGate('after-submit'); R.login.page_msg = await pageMsg(); throw new Stop('login_failed', 'http-' + ar.status()); }
  await sleep(300);
  if (R.login._otp) throw new Stop('otp', 'auth-response');
  LOGGED_IN = true; curPage = 'home';
  // (bnk954) الرئيسية ظهرت (أيقونة التحويلات + رقم العميل + أول قراءة بالجلسة نجحت) ⇒ نكمّل · غير كده نفس الانتظار القديم
  await ready(async () => !!CIF && API_OK > 0 && !(await isLoginPage()) && !!(await vis(REC.navIcon)) && !(await vis(REC.loading)), oldWait(20000, 1200));
  await checkGate('after-login');
  // (bmfix 22/12) الدخول رجع 200 بس الصفحة لسه صفحة الدخول (مهمة #470): غالباً نفس اليوزر مفتوح في متصفح تاني ⇒ نسجّل رسالة الصفحة/الرد عشان الشاشة تشرح السبب
  // (929b · مهمة #513) زي bank_balance.mjs (bmfix ب): الصفحة ممكن تفضل على نموذج الدخول ثواني بعد رد 200 ⇒ استنى لحد 10 ث قبل الحكم
  await until(async () => !(await isLoginPage()), 20, 500);
  if (await isLoginPage()) { R.login.page_msg = await pageMsg(); throw new Stop('login_failed', 'still-on-login'); }
  R.login.st = 'ok'; R.login.ms = Date.now() - t0; delete R.login._otp;
  log('login ok');
}

// ===== نداءاتنا المباشرة (نفس كوكيز/رؤوس الجلسة) =====
const apiUrl = (ep) => ORIGIN + API_PREFIX + '/api/corporate/' + String(ep).replace(/^\/+/, '');
function reqHeaders(extra) { const h = { Accept: 'application/json', ...PROTO, ...AUTH_HDR, ...(extra || {}) }; delete h['x-request-id']; return h; }
async function apiGet(ep) {
  const url = apiUrl(ep); assertDirect('GET', url);
  const rs = await ctx.request.get(url, { headers: reqHeaders(), timeout: 20000, failOnStatusCode: false, maxRedirects: 0 });
  const st = rs.status(); let j = null; try { j = await rs.json(); } catch { /* */ } await rs.dispose();
  return { st, j };
}

// ===== المستفيدين (GET — قراءة) ⇒ صفوف bm_benef_store =====
const BEN_LISTS = [['wibBeneficiaries', 'ibm'], ['achBeneficiaries', 'ach'], ['swiBeneficiaries', 'swi']];
const s_ = (v, n) => (v == null || typeof v === 'object' ? '' : String(v).trim().slice(0, n || 140));
function mapBenef(x, kind) {
  if (!x || typeof x !== 'object') return null;
  const bd = x.bankDetail && typeof x.bankDetail === 'object' ? x.bankDetail : {};
  const row = { kind, id: s_(x.id, 80), nick: s_(x.beneficiaryNickName, 80), name: s_(x.beneficiaryName), acct: s_(x.beneficiaryAccountNumber, 60).replace(/\s+/g, ''),
    acct_type: s_(x.beneficiaryAccountType, 30), bank_code: s_(bd.bankCode || x.bnfBankIdentifier, 30), bank_ar: s_(bd.bankNameAr || bd.bankName, 120), bank_en: s_(bd.bankName || bd.bankNameEn, 120),
    cur: s_(x.currency, 8).toUpperCase(), net: s_(x.beneficiaryNetworkType, 30), pay: s_(x.beneficiaryPaymentType, 30), access: s_(x.beneficiaryAccessType, 30) };
  if (!row.id || !row.acct) return null;
  for (const k of ['id', 'nick', 'name', 'acct']) addSecret(row[k]);
  return row;
}
// (789) قايمة البنوك المحلية (GET عام — أكواد وأسماء بنوك بس) ⇒ bm_banks_store. فشل القراية ما بيوقفش المهمة (الحارس/انتهاء الوقت بس بيوقفوا). BM_TF_BANKS=0 يوقفها
async function readBanks(login) {
  if (env.BM_TF_BANKS === '0') return;
  try {
    const r = await apiGet('inside-transfer/general/banks'), a = r.j && (Array.isArray(r.j.data) ? r.j.data : Array.isArray(r.j) ? r.j : null);
    if (r.st >= 400 || !a) { R.banks = { err: 'http-' + r.st }; return; }
    const rows = a.slice(0, 500).filter((x) => x && typeof x === 'object').map((x) => ({ code: s_(x.bankCode, 10), bic: s_(x.bicCode, 20), ar: s_(x.bankNameAr, 120), en: s_(x.bankName, 120), net: s_(x.networkType, 10) }));
    const sr = await rpcR('bm_banks_store', { p_job: JOB, p_login: login, p_rows: rows });
    R.banks = { n: rows.length, ...(sr.data && sr.data.ok ? { chg: sr.data.chg, gone: sr.data.gone } : { err: String((sr.data && (sr.data.err || sr.data.code)) || sr.status).slice(0, 30) }) };
    log('banks n=' + rows.length);
  } catch (e) { if (e instanceof Stop && e.reason !== 'unexpected') throw e; R.banks = { err: 'read' }; }
}
async function readBenef() {
  if (!CIF) throw new Stop('unexpected', 'no-cif');
  const r = await apiGet('non-financial/beneficiaries/transfer/' + encodeURIComponent(CIF));
  R.benef.http = r.st;
  if (r.st >= 400 || !r.j || typeof r.j !== 'object') throw new Stop('unexpected', 'benef-http-' + r.st);
  const root = r.j.data && typeof r.j.data === 'object' && !Array.isArray(r.j.data) ? r.j.data : r.j;
  const rows = []; R.benef.n = {};
  for (const [key, kind] of BEN_LISTS) { const arr = Array.isArray(root[key]) ? root[key] : []; R.benef.n[kind] = arr.length; for (const x of arr.slice(0, 1000)) { const m = mapBenef(x, kind); if (m) rows.push(m); } }
  R.benef.rows = rows.length; R.benef.keys = Object.keys(root).filter(L.safeKey).slice(0, 12);
  return rows;
}

// ===== التقديم — ⚠️ TODO: المسارات والجسم الحقيقيين لسه محتاجين تسجيل المالك =====
//  ep: المسار تحت /api/corporate/ (لازم يبدأ بـ inside-transfer/ أو outside-transfer/ — غير كده التسليح بيرفض)
//  body(tx, cif): جسم الطلب (الشكل المعروف لـOWN: amount, beneficiaryType, cif, fromAccount, reason, toAccount, toCif — IBM/ACH غالباً قريب منه + معرّف المستفيد)
//  ref(j): رقم مرجع البنك من الرد (OWN: transferId / transferDetails.id)
const SUBMIT = {
  ibm: { ep: DRY ? (env.BM_TF_DRY_EP_IBM || null) : null /* TODO(owner recording): مسار تقديم «داخل بنك مصر» */,
    body: (t, cif) => ({ amount: Number(t.amount), cif, fromAccount: t.from, toAccount: t.benef.acct, beneficiaryId: t.benef.id, currency: t.cur, reason: t.reason || '' }) /* TODO: الجسم الحقيقي */ },
  ach: { ep: DRY ? (env.BM_TF_DRY_EP_ACH || null) : null /* TODO(owner recording): مسار تقديم «بنك محلي» (ACH) */,
    body: (t, cif) => ({ amount: Number(t.amount), cif, fromAccount: t.from, beneficiaryId: t.benef.id, bankCode: t.benef.bank_code, currency: t.cur, reason: t.reason || '' }) /* TODO: الجسم الحقيقي */ },
};
const refOf = (j) => {
  if (env.BM_TF_PAYREF !== '0') { const d = (j && j.data) || {}, p = d.paymentDetailsResponseDto || {}, xs = [d.paymentId, p.id].map((v) => (v == null || typeof v === 'object' ? '' : String(v).trim())).filter((s) => /^[A-Za-z0-9_.-]{1,60}$/.test(s)); const r = xs.find((s) => /^(OBM|IPN|ACH)\d{6,}$/.test(s)) || xs[0]; if (r) return r; }   // (V4.950 · #627) رد البنك المحلي: data.paymentId — كان بيتسجّل من غير مرجع
  const c = [j && j.transferId, j && j.referenceId, j && j.transferDetails && j.transferDetails.id, j && j.transactionId, j && j.data && (j.data.transferId || j.data.referenceId)];
  for (const v of c) { const s = v == null ? '' : String(v).trim(); if (/^[A-Za-z0-9_.-]{1,60}$/.test(s)) return s; } return ''; };
// جاهز للتقديم؟ '' = تمام · وإلا سبب (بيتقال قبل ما نطلب OTP من المالك)
function submitReady(kind, submitOn) {
  const s = SUBMIT[kind];
  if (!s) return 'kind';
  if (env.BM_TF_SUBMIT !== '1') return 'submit-off-env';
  if (submitOn !== true) return 'submit-off';
  if (!s.ep) return 'submit-endpoint-unknown';
  if (!L.armOnce(API_PREFIX + '/api/corporate/' + s.ep).valid) return 'submit-endpoint-bad';
  return '';
}
// طلب POST واحد بس — تسليح ⇒ طلب ⇒ قفل. posted=true لو الطلب اتبعت فعلاً (علشان «مش معروف» بدل «فشل»)
async function submitTransfer(kind, body, otp, submitOn) {
  if (DRY_MODE) { const e = new Error('dry-run'); e.posted = false; throw e; }   // (761) التجربة الجافة عمرها ما بتقدّم
  const why = submitReady(kind, submitOn);
  if (why) { const e = new Error(why); e.posted = false; throw e; }
  if (!/^[0-9]{6,8}$/.test(String(otp || ''))) { const e = new Error('otp-format'); e.posted = false; throw e; }
  const url = apiUrl(SUBMIT[kind].ep), path = new URL(url).pathname;
  ARM = L.armOnce(path);
  let rs = null;
  try {
    assertDirect('POST', url);   // بيستهلك التسليح (مرة واحدة)
    R.tx.posted = 1;
    rs = await ctx.request.post(url, { headers: reqHeaders({ 'Content-Type': 'application/json', otp: String(otp) }), data: JSON.stringify(body), timeout: 45000, failOnStatusCode: false, maxRedirects: 0 });
    const st = rs.status(); let j = null; try { j = await rs.json(); } catch { /* */ }
    R.tx.http = st; R.tx.resp_keys = j && typeof j === 'object' ? Object.keys(j).filter(L.safeKey).slice(0, 15) : [];
    return { st, ref: st < 400 ? refOf(j) : '', j };
  } catch (e) { if (e && e.posted === undefined) e.posted = !!R.tx.posted; throw e; }
  finally { ARM = null; if (rs) await rs.dispose().catch(() => {}); }
}

// ===== (761) 🧪 التجربة الجافة — فتح شاشة التحويل + التعبئة + وقوف قبل التأكيد =====
const NET = new Map();
let NET_ON = false;   // التسجيل بيبدأ بعد الدخول (طلبات صفحة الدخول مش محتاجينها)
const isApi = (u) => { try { const x = new URL(u); return x.origin === ORIGIN && /\/api\//.test(x.pathname); } catch { return false; } };
const isRec = (rq) => { try { const x = new URL(rq.url()); return x.origin === ORIGIN && (/\/api\//.test(x.pathname) || String(rq.method()).toUpperCase() !== 'GET'); } catch { return false; } };   // (929) + أي كتابة لنفس الموقع
function netEntry(rq) {
  const m = String(rq.method()).toUpperCase(), u = rq.url(), k = m + ' ' + D.maskedPath(u);
  let e = NET.get(k);
  if (!e) { if (NET.size >= 150) return null; e = { m, p: D.maskedPath(u), q: D.queryNames(u), h: D.hdrNames(rq.headers()), n: 0, st: [], at: curPage }; NET.set(k, e); }
  return e;
}
function netMark(rq, rule) {   // طلب اتمنع (من الصفحة) ⇒ نسجّل شكله: المسار المخفي + أسماء الحقول والرؤوس
  if (!NET_ON || !isRec(rq)) return;
  const e = netEntry(rq); if (!e) return;
  e.blocked = String(rule || 'blocked').slice(0, 30);
  if (e.body === undefined && String(rq.method()).toUpperCase() !== 'GET') { let pd = ''; try { pd = rq.postData() || ''; } catch { /* */ } e.body = D.bodyShape(pd, rq.headers()['content-type']); }
}
const API_SEQ = [];   // (935) كل طلب API بترتيبه (المسار المخفي + المرحلة) — عشان نعرف «استمر» بعت حاجة ولا لأ
function onDryRequest(rq) {
  if (!NET_ON || !isApi(rq.url())) return;
  if (API_SEQ.length < 300) API_SEQ.push({ m: String(rq.method()).toUpperCase(), p: D.maskedPath(rq.url()), at: curPage });
  const e = netEntry(rq); if (!e) return;
  e.n++;
  if (e.body === undefined && String(rq.method()).toUpperCase() !== 'GET') { let pd = ''; try { pd = rq.postData() || ''; } catch { /* */ } e.body = D.bodyShape(pd, rq.headers()['content-type']); }
}
function onDryResponse(rs) {
  (async () => {
    const rq = rs.request(); if (!NET_ON || !isApi(rq.url())) return;
    const e = NET.get(String(rq.method()).toUpperCase() + ' ' + D.maskedPath(rq.url())); if (!e) return;
    if (!e.st.includes(rs.status()) && e.st.length < 4) e.st.push(rs.status());
    if (e.resp === undefined && /json/i.test(rs.headers()['content-type'] || '')) { e.resp = null; let j = null; try { j = await rs.json(); } catch { /* */ } if (j !== null) { for (const t of findTokens(j)) addSecret(t); e.resp = D.keyShape(j).slice(0, 40); try { dryCapture(new URL(rq.url()).pathname, j); } catch { /* */ } try { const fp = new URL(rq.url()).pathname; if (D.FEES_RX.test(fp)) { const f = Number((j.data || j).fees); if (isFinite(f)) FEE_Q = { mode: /\/ipn\//.test(fp) ? 'instant' : 'normal', fees: f }; } } catch { /* */ } } }
  })().catch(() => {});
}
// ضغطة آمنة: الحارس بيقرا نص العنصر وخصائصه (والزرار/الرابط الأب) — أي كلمة تأكيد/تقديم/OTP/إرسال/طلب رمز ⇒ DryRefuse (التجربة بتقف)
async function dryClick(loc, why) {
  const info = await loc.evaluate(D.elemInfo).catch(() => null);
  if (info == null) throw new Stop('unexpected', 'dry-click-info:' + why);
  const c = D.clickDenied(info);
  if (c.deny) { R.dry.refused.push({ why: String(why).slice(0, 30), hit: c.hit }); log('DRY-REFUSE click ' + why + ' (' + c.hit + ')'); throw new DryRefuse(why, c.hit); }
  await loc.click({ timeout: 5000 });
  R.dry.clicks++;
}
async function dryUpload(path, buf) {
  try { const r = await fetch(`${SB_URL}/storage/v1/object/bm-dry/${path}`, { method: 'POST', headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, 'Content-Type': 'image/jpeg', 'x-upsert': 'true' }, body: buf });
    await r.arrayBuffer().catch(() => {}); return r.ok; } catch { return false; }
}
let SHOT_SEC = [];
async function shot(step, extra) {
  if (!page || page.isClosed() || R.dry.shots.length >= 10) return;
  // التغطية الأول (fail-closed): لو تعليم العناصر الحساسة فشل ⇒ مفيش لقطة · extra = صفوف القايمة المفتوحة (تتغطّى كلها)
  const n = await page.evaluate(D.markSensitive, { sec: SHOT_SEC, extra: extra || '', ovl: OVL_SEL }).catch(() => -1);
  if (n < 0) { R.dry.shots.push({ step, st: 'mask-fail' }); return; }
  const leak = await page.evaluate(D.shotAudit, OVL_SEL).catch(() => -1);   // (930) لازم 0 — لو لقى حاجة بيغطّيها ويسجّلها
  if (leak < 0) { R.dry.shots.push({ step, st: 'mask-fail' }); return; }
  if (leak > 0) R.dry.mask_leak = (R.dry.mask_leak || 0) + leak;
  const uncov = await page.evaluate(D.shotCover, OVL_SEL).catch(() => -1);   // فحص هندسي: نص مقري في درج/كارت برا الغطا ⇒ مفيش لقطة
  if (uncov !== 0) { R.dry.shots.push({ step, st: 'mask-fail', uncov }); return; }
  let buf = null;
  try { buf = await page.screenshot({ type: 'jpeg', quality: 60, mask: [page.locator('[data-bmdry-m]')], maskColor: '#334155', animations: 'disabled', timeout: 15000 }); }
  catch (e) { R.dry.shots.push({ step, st: 'shot-err' }); return; }
  const path = 'dry/j' + JOB + '/' + String(R.dry.shots.length + 1).padStart(2, '0') + '-' + step + '.jpg';
  const e = { step, st: 'upload-fail', path: undefined, kb: Math.round(buf.length / 1024), masked: n, ...(leak ? { leak } : {}) }; R.dry.shots.push(e);
  const up = dryUpload(path, buf).then((ok) => { if (ok) { e.st = 'ok'; e.path = path; } });
  if (FAST) UPS.push(up); else await up;   // (bnk954) الرفع في الخلفية (اللقطة اتاخدت واتغطّت خلاص) ⇒ بنستناه قبل التقرير
}
const UPS = [];
// (bnk954) لقطات خطوات التعبئة الناجحة: في التجربة الجافة بس · التقديم الحقيقي بياخد (بعد التعبئة/المراجعة/الرمز/النتيجة) وأي خطوة فشلت
const shotStep = async (step) => { if (FAST && R.dry.sub) return; await shot(step); };
// تنضيف لقطات التجارب القديمة: بنسيب آخر تجربتين غير الحالية (المخزن خاص — ده توفير مساحة بس)
async function dryCleanup() {
  const H = { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, 'Content-Type': 'application/json' };
  const list = async (prefix) => { const r = await fetch(`${SB_URL}/storage/v1/object/list/bm-dry`, { method: 'POST', headers: H, body: JSON.stringify({ prefix, limit: 100, offset: 0 }) }); return r.ok ? r.json() : []; };
  try {
    const dirs = (await list('dry/')).map((x) => /^j(\d{1,12})$/.exec(String(x && x.name || ''))).filter(Boolean).map((m) => Number(m[1])).filter((n) => n !== JOB).sort((a, b) => b - a);
    let del = 0;
    for (const jn of dirs.slice(2)) {
      const files = (await list('dry/j' + jn + '/')).map((x) => String(x && x.name || '')).filter((n) => /^[\w.-]{1,60}$/.test(n)).map((n) => 'dry/j' + jn + '/' + n);
      if (!files.length) continue;
      const r = await fetch(`${SB_URL}/storage/v1/object/bm-dry`, { method: 'DELETE', headers: H, body: JSON.stringify({ prefixes: files }) });
      await r.arrayBuffer().catch(() => {}); if (r.ok) del += files.length;
    }
    R.dry.cleaned = del;
  } catch (e) { R.dry.cleaned = 'err'; }
}
// صفحات الفورم (ENDPOINTS.md — جلسة المالك 21/12) + روابط بديلة بالنص
const DRY_ROUTE = { ibm: 'transfers/transfers-inside-bm/bank', ach: 'transfers/outside-bm/bank' };
const DRY_LINK = { ibm: /داخل\s*بنك\s*مصر|داخل\s*البنك|inside[\s-]*(bm|bank)|within\s*(bm|bank)/i, ach: /بنك\s*(محلي|آخر|اخر)|بنوك\s*(أخرى|اخرى|محلية)|خارج\s*(بنك\s*مصر|البنك)|outside[\s-]*(bm|bank)|other\s*banks?|\bACH\b/i };
const DRY_MENU = /^\s*(التحويلات|تحويلات|تحويل الأموال|Transfers?|Fund Transfers?)\s*$/i;
const norm = (s) => String(s || '').replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x660)).replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 0x6f0)).replace(/\s+/g, ' ').trim();
// كل الخانات الظاهرة + عنوانها (في الذاكرة بس — العناوين ممكن فيها القيمة المختارة، فمش بتتسجّل)
async function controls() {
  return page.evaluate(() => {
    const vis = (e) => !!(e.offsetWidth || e.offsetHeight || e.getClientRects().length);
    document.querySelectorAll('[data-bmdry-c]').forEach((e) => e.removeAttribute('data-bmdry-c'));
    const out = []; let i = 0;
    for (const e of document.querySelectorAll('select, mat-select, ng-select, [role="combobox"], input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([type="submit"]):not([type="button"]), textarea')) {
      if (!vis(e) || e.disabled) continue;
      if (e.matches('input') && e.closest('mat-select, ng-select, [role="combobox"]')) continue;
      const id = e.id; let l = id ? document.querySelector('label[for="' + CSS.escape(id) + '"]') : null;
      const f = e.closest('mat-form-field, .mat-mdc-form-field, .form-group, .form-field, label, .field');
      const lt = (l ? l.innerText : '') + ' ' + (f ? (f.querySelector('label, mat-label, .label') || { innerText: '' }).innerText : '');
      const lab = [e.getAttribute('formcontrolname'), e.getAttribute('name'), e.id, e.getAttribute('placeholder'), e.getAttribute('aria-label'), lt].filter(Boolean).join(' ').replace(/\s+/g, ' ').slice(0, 200);
      e.setAttribute('data-bmdry-c', String(i));
      out.push({ i, tag: e.tagName.toLowerCase(), type: (e.getAttribute('type') || '').toLowerCase(), role: e.getAttribute('role') || '', lab });
      i++; if (i >= 40) break;
    }
    return out;
  }).catch(() => []);
}
const ctl = (c) => page.locator('[data-bmdry-c="' + c.i + '"]');
const isSel = (c) => c.tag === 'select' || c.tag === 'mat-select' || c.tag === 'ng-select' || c.role === 'combobox';
async function formReady(ms) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms && !timedOut) { const cs = await controls(); if (cs.some((c) => /amount|مبلغ/i.test(c.lab)) || cs.filter(isSel).length >= 2) { if (!FAST) return cs; await ready(calm(() => vis(REC.acctBtn)), oldWait(0, 700)); return controls(); } await sleep(FAST ? 200 : 700); }
  return null;
}
async function dryNav(rel) {
  await page.evaluate((p) => { history.pushState({}, '', p); window.dispatchEvent(new PopStateEvent('popstate', { state: {} })); }, rel).catch(() => {});
  await ready(formOpen, oldWait(12000, 1200));
}
const formOpen = calm(async () => (await vis(REC.acctBtn)) && (await vis(REC.amount)));   // (bnk954) شاشة التحويل اتفتحت (الحساب + المبلغ ظاهرين)
async function clickByText(rx, why) {
  const els = page.locator('a, button, [role="menuitem"], [role="button"], [role="tab"], li, mat-list-item');
  const n = Math.min(await els.count().catch(() => 0), 400);
  for (let i = 0; i < n; i++) {
    const e = els.nth(i);
    try { if (!(await e.isVisible())) continue; const t = norm(await e.innerText({ timeout: 1000 })); if (!t || t.length > 60 || !rx.test(t)) continue; await dryClick(e, why); return true; }
    catch (x) { if (x instanceof Stop) throw x; }
  }
  return false;
}
// ═══ (936 · bmfix936) المعرّفات الحقيقية من تسجيل Chrome Recorder بتاع المالك (تحويل داخل بنك مصر لمستفيد موجود لحد الـOTP) ═══
//  أول اختيار في كل خطوة؛ الطريقة القديمة (نصوص/شكل) فاضلة احتياطي. مفتاح إيقاف: BM_TF_REC=0 ⇒ الطريقة القديمة بس.
//  ملاحظات التسجيل: البنك بيسمّي حساب «من» credit وحساب المستفيد debit · الدرج الجانبي واحد للاتنين (بحث from-account-list-search-input)
//   · اختيار صف المستفيد ما اتسجّلش (الصف بيختفي/الدرج بيتقفل لحظة الاختيار) · «الان» راديو مخصّص (fieldset > label > div — من غير input) ومش مختار افتراضياً
//   · زرار المراجعة id فيه غلطة إملائية من البنك (tansfer) ونصّه «تنفيذ التحويل» · الـOTP 6 خانات + «تنفيذ التحويل» · الخروج «الخروج» ⇒ «نعم ، أريد الخروج».
const REC_ON = env.BM_TF_REC !== '0';
const REC = Object.freeze({
  navIcon: '#transfers-icon', navNew: '#dashboard-sidenav-new-transfer-label', navIbm: '#trx-item-nav-divtransfer-inside-bm', loading: 'bm-legacy-page-loading',
  acctBtn: '#trx-btn-select-credit-acc', benBtn: '#trx-btn-select-debit-acc', search: '#from-account-list-search-input', panelClose: '#legacy-side-panel-close',
  item: '[id^="account-number-lbl-"]', details: 'trx-transfer-bm-details', amount: '#amount', amountLbl: '#transfers-amount-input label', reason: '#trx-reason-input',
  cont: '#btn-details-submit', confirm: '#transfer-review-make-tansfer', otpBox: '[id^="bm-otp-input-"]', otpBtn: '#bm-otp-primary-btn',
  back: '#bm-stepper-back-btn-label', backYes: '#confirmation-confirm-btn', logout: '#logout-btn', logoutYes: '#conf-logout-btn',
});
const NOW_RX = /^(الان|الآن|now)$/i;
async function waitLoading(ms = 10000) { const t0 = Date.now(); while (Date.now() - t0 < ms && (await vis(REC.loading))) await sleep(300); await page.waitForLoadState('networkidle', { timeout: 4000 }).catch(() => {}); }
const loadWait = async () => { await sleep(600); await waitLoading(); }, menuUp = async () => !(await vis(REC.loading)) && !!(await vis(REC.navIbm));
// ⓪ فتح الشاشة زي التسجيل: أيقونة التحويلات ⇒ (تحويل جديد لو القايمة مش ظاهرة) ⇒ «داخل بنك مصر»
async function recNav(kind) {
  if (!REC_ON || kind !== 'ibm') return false;
  await ready(async () => !(await vis(REC.loading)) && !!((await vis(REC.navIbm)) || (await vis(REC.navIcon))), () => waitLoading(4000));
  if (!(await vis(REC.navIbm))) { const ic = await vis(REC.navIcon); if (!ic) return false; await dryClick(ic, 'nav-icon'); await ready(menuUp, loadWait); }
  await until(() => vis(REC.navIbm), 6, 500);
  if (!(await vis(REC.navIbm))) { const nw = await vis(REC.navNew); if (nw) { await dryClick(nw, 'nav-new'); await ready(menuUp, loadWait); } }
  const it = (await vis(REC.navIbm + ' span')) || (await vis(REC.navIbm));
  if (!it) return false;
  await dryClick(it, 'nav-ibm'); await ready(formOpen, loadWait);
  return true;
}
const panelOpen = async () => !!((await vis(REC.search)) || (await vis(REC.panelClose)));
// المعرّفات جوه الدرج المفتوح (الأرقام ⇒ N) — تشخيص من غير قيم: عشان لو صف المستفيد ليه id تاني نعرفه من أول تجربة
async function panelIds() {
  return page.evaluate(([S, C]) => {
    const a = document.querySelector(S) || document.querySelector(C); if (!a) return [];
    const root = a.closest('bm-legacy-side-panel, [class*="side-panel"], [class*="sidepanel"], aside, [role="dialog"], .cdk-overlay-pane') || a.parentElement;
    return [...new Set([...root.querySelectorAll('[id]')].filter((e) => /^[A-Za-z][\w-]{0,60}$/.test(e.id)).map((e) => e.tagName.toLowerCase() + '#' + String(e.id).replace(/\d+/g, 'N').slice(0, 50)))].slice(0, 25);   // ASCII بس (مفيش أسماء)
  }, [REC.search, REC.panelClose]).catch(() => []);
}
// صفوف الدرج بالمعرّف الحقيقي (account-number-lbl-N) ⇒ أرقام + نص مضغوط + عملة (في الذاكرة بس) · العلامة data-bmdry-item=i
async function recItems() {
  return page.evaluate((SEL) => {
    const vis = (e) => { if (!(e.offsetWidth || e.offsetHeight || e.getClientRects().length)) return false; const s = getComputedStyle(e); return s.visibility !== 'hidden' && s.display !== 'none'; };
    document.querySelectorAll('[data-bmdry-item]').forEach((e) => e.removeAttribute('data-bmdry-item'));
    const its = [...document.querySelectorAll(SEL)].filter(vis);
    return its.map((e, i) => {
      let c = e; for (let p = e.parentElement, k = 0; p && k < 4 && p.querySelectorAll(SEL).length === 1; p = p.parentElement, k++) c = p;   // الكارت = أعلى أب فيه الصف ده بس
      e.setAttribute('data-bmdry-item', String(i));
      const t = String(c.innerText || '').replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660));
      return { d: t.replace(/[\s\-*•xX\u2022]/g, ' ').replace(/[^\d]+/g, ' ').trim(), txt: t.replace(/\s+/g, '').toLowerCase(), cur: [...new Set((t.match(/\b(EGP|USD|EUR|SAR|GBP|AED)\b/g) || []))] };
    });
  }, REC.item).catch(() => []);
}
function recMatch(items, { t4, words, api, cur }) {
  const rx = t4 ? new RegExp(t4 + '(?!\\d)') : null;
  let i = rx ? items.findIndex((c) => c.d.split(' ').some((x) => x.length >= 4 && rx.test(x))) : -1; if (i >= 0) return { i, how: 'tail' };
  const ws = (words || []).map((w) => String(w || '').replace(/\s+/g, '').toLowerCase()).filter((w) => w.length >= 3);
  if (ws.length) { i = items.findIndex((c) => ws.some((w) => c.txt.includes(w))); if (i >= 0) return { i, how: 'name' }; }
  if (api && t4 && api.length === items.length) { i = api.findIndex((a) => String(a.no || '').replace(/\D/g, '').endsWith(t4)); if (i >= 0) return { i, how: 'api-order' }; }
  if (cur) { const m = items.map((c, k) => [c, k]).filter(([c]) => c.cur.length === 1 && c.cur[0] === cur); if (m.length === 1) return { i: m[0][1], how: 'single-cur' }; }
  return { i: -1 };
}
async function recSearch(q, hit) {
  const si = await vis(REC.search); if (!si || !q) return false;
  await si.click({ timeout: 3000 }).catch(() => {}); await si.fill('').catch(() => {});
  await si.pressSequentially(String(q), { delay: 40 }).catch(() => {});
  await si.evaluate((e) => e.dispatchEvent(new Event('change', { bubbles: true }))).catch(() => {});   // التسجيل: change على خانة البحث
  await ready(async () => !INF.size && !!hit && !!(await hit()), oldWait(5000, 1200), 500);   // (bnk954) القايمة ضاقت على الصف المطلوب وثبتت ⇒ نكمّل · غير كده الانتظار كامل
  return true;
}
async function recPanelClose() {
  for (let i = 0; i < 2 && (await panelOpen()); i++) { const x = await vis(REC.panelClose); if (x) { try { await dryClick(x, 'panel-close'); } catch (e) { if (e instanceof DryRefuse) throw e; } } else await page.keyboard.press('Escape').catch(() => {}); await ready(async () => !(await panelOpen()), oldWait(0, 800)); }
  return !(await panelOpen());
}
// اختيار من الدرج بالمعرّفات: فتح ⇒ (بحث) ⇒ صف مطابق ⇒ ضغطة على الصف (زي التسجيل: account-number-lbl-N) ⇒ الدرج بيتقفل لوحده
//  ⇒ null = الدرج ده مش موجود بالمعرّفات (الطريقة القديمة تكمّل) · { st:'no-items' } = الدرج اتفتح بس من غير صفوف بالمعرّف (الطريقة القديمة على الدرج المفتوح)
async function recPick({ opener, t4, words, api, cur, queries, why }) {
  if (!REC_ON) return null;
  const ob = await vis(opener); if (!ob) return null;
  try { await dryClick(ob, why + '-open'); } catch (e) { if (e instanceof Stop) throw e; return null; }   // ضغطة اتغطّت ⇒ الطريقة القديمة
  // (bnk954) الخروج بدري بس لو الصف المطلوب نفسه (آخر 4) ظاهر والقايمة ثابتة ومفيش طلب شغال — قايمة ناقصة ⇒ الانتظار القديم كامل
  let nPrev = -1; const rowUp = async () => { const a = await recItems(), same = a.length === nPrev; nPrev = a.length; return same && !INF.size && recMatch(a, { t4 }).how === 'tail'; };
  await ready(rowUp, oldWait(6000, 0));
  await until(panelOpen, 10, 400);
  if (!(await panelOpen())) return { st: 'no-panel' };
  await ready(rowUp, oldWait(0, 600));
  const ids = await panelIds(); (R.dry.panel_ids = R.dry.panel_ids || {})[why] = ids;
  let items = await recItems(), m = recMatch(items, { t4, words, api, cur }), q = '';
  if (!items.length) { for (let w = 0; w < 6 && !items.length; w++) { await sleep(500); items = await recItems(); } m = recMatch(items, { t4, words, api, cur }); }
  if (!items.length) return { st: 'no-items', ids: ids.length };
  // اسم/آخر 4 أكتر من صف أو مفيش تطابق ⇒ بحث (التسجيل: البحث بالاسم) — من غير Enter
  let searched = false;
  if (m.i < 0 || (m.how !== 'tail' && items.length > 1)) for (const [qq, k] of queries) {
    const n0 = items.length; if (!qq || !(await recSearch(qq, async () => { const a = await recItems(); return (a.length === 1 || a.length < n0) && recMatch(a, { t4 }).how === 'tail'; }))) continue;
    searched = true;
    const it2 = await recItems(), m2 = recMatch(it2, { t4, words });
    if (m2.i >= 0 && (m2.how === 'tail' || it2.length === 1 || m.i < 0)) { items = it2; m = m2; q = k; break; }
  }
  if (searched && !q) {   // البحث ما ضيّقش ⇒ نرجّع القايمة كاملة ونقرا العلامات من تاني (العلامات لازم تبقى من آخر قراءة)
    const si = await vis(REC.search); if (si) { await si.fill('').catch(() => {}); await si.evaluate((e) => e.dispatchEvent(new Event('change', { bubbles: true }))).catch(() => {}); await sleep(1000); }
    items = await recItems(); m = recMatch(items, { t4, words, api, cur });
  }
  if (m.i < 0) { const n = items.length, cards = cardsMasked(items); const closed = await recPanelClose(); return { st: 'no-match', n, cards, closed, q: q || undefined }; }
  const it = page.locator('[data-bmdry-item="' + m.i + '"]').first();
  try { await dryClick(it, why + '-item'); } catch (e) { if (e instanceof Stop) throw e; return { st: 'click-fail', n: items.length, how: m.how, err: safeErr(e).slice(0, 40) }; }
  let via = 'item';
  await until(async () => !(await panelOpen()), 10, 400);
  if (await panelOpen()) {   // الدرج فاضل ⇒ الكارت نفسه (أعلى أب للصف) مرة واحدة
    const card = await it.evaluate((e) => { let c = e; for (let p = e.parentElement, k = 0; p && k < 4 && p.querySelectorAll('[id^="account-number-lbl-"]').length === 1; p = p.parentElement, k++) c = p; if (c === e) return false; document.querySelectorAll('[data-bmdry-icard]').forEach((x) => x.removeAttribute('data-bmdry-icard')); c.setAttribute('data-bmdry-icard', '1'); return true; }).catch(() => false);
    if (card) { try { await dryClick(page.locator('[data-bmdry-icard="1"]').first(), why + '-card'); via = 'card'; } catch (e) { if (e instanceof Stop) throw e; } for (let w = 0; w < 8 && (await panelOpen()); w++) await sleep(400); }
  }
  return { st: 'ok', n: items.length, how: m.how, via, q: q || undefined, closed: !(await panelOpen()) };
}
async function openForm(kind, base) {
  const appBase = base.pathname.replace(/\/[^/]*$/, '');   // /bmonlinebusiness/login ⇒ /bmonlinebusiness
  const rel = appBase + '/' + DRY_ROUTE[kind];
  // (936) ⓪ زي التسجيل بالمعرّفات · ① رابط موجود في الصفحة لنفس المسار ⇒ ضغطة آمنة · ② التنقّل جوه التطبيق (pushState) · ③ القايمة بالنص · ④ تحميل الرابط مباشرة
  const tries = [
    ['rec', async () => recNav(kind)],
    ['link', async () => { const a = page.locator('a[href*="' + DRY_ROUTE[kind] + '"], [routerlink*="' + DRY_ROUTE[kind] + '"]'); if (await a.count().catch(() => 0)) { const f = a.first(); if (await f.isVisible().catch(() => false)) { await dryClick(f, 'nav-link'); return true; } } return false; }],
    ['spa', async () => { await dryNav(rel); return true; }],
    ['menu', async () => { await clickByText(DRY_MENU, 'nav-menu').catch((e) => { if (e instanceof Stop) throw e; }); await sleep(800); return clickByText(DRY_LINK[kind], 'nav-' + kind); }],
    ['url', async () => { await page.goto(ORIGIN + rel, { waitUntil: 'domcontentloaded', timeout: 30000 }); await ready(formOpen, oldWait(12000, 0)); return true; }],
  ];
  for (const [how, fn] of tries) {
    if (timedOut) break;
    let did = false; try { did = await fn(); } catch (e) { if (e instanceof Stop) throw e; R.dry.nav_err = safeErr(e).slice(0, 60); }
    if (!did) continue;
    if (await isLoginPage()) throw new Stop('unexpected', 'session-lost:dry');
    const cs = await formReady(how === 'url' ? 12000 : 8000);
    if (cs) { R.dry.nav = how; R.dry.route = L.maskPath(new URL(page.url()).pathname); return cs; }
  }
  return null;
}
// اختيار من قايمة: native select ⇒ selectOption · غير كده ⇒ فتح (ضغطة آمنة) ثم الاختيار الأنسب (ضغطة آمنة) — needles = [[نص, وزن]]
async function pickIn(c, needles, why) {
  const score = (t) => { const s = norm(t).replace(/\s+/g, ''); let v = 0; for (const [n, w] of needles) { const x = norm(n).replace(/\s+/g, ''); if (x && s.includes(x)) v += w; } return v; };
  if (c.tag === 'select') {
    const opts = await ctl(c).locator('option').evaluateAll((os) => os.map((o) => ({ t: o.textContent || '', v: o.value || '', d: o.disabled }))).catch(() => []);
    let best = -1, bs = 0; opts.forEach((o, i) => { if (o.d) return; const s = Math.max(score(o.t), score(o.v)); if (s > bs) { bs = s; best = i; } });
    if (best < 0) return { st: 'no-match', n: opts.length };
    await ctl(c).selectOption({ index: best }); return { st: 'ok', n: opts.length, how: 'select' };
  }
  await dryClick(ctl(c), why + '-open'); await sleep(700);
  const ol = page.locator('[role="option"], mat-option, .ng-option, .mat-mdc-option, .dropdown-item');
  const n = Math.min(await ol.count().catch(() => 0), 400);
  let best = -1, bs = 0;
  for (let i = 0; i < n; i++) { try { const o = ol.nth(i); if (!(await o.isVisible())) continue; const s = score(await o.innerText({ timeout: 1000 })); if (s > bs) { bs = s; best = i; } } catch { /* */ } }
  if (best < 0) { await page.keyboard.press('Escape').catch(() => {}); return { st: 'no-match', n }; }
  await dryClick(ol.nth(best), why + '-option'); await sleep(500);
  return { st: 'ok', n, how: 'list' };
}
// ═══ (929) الشاشة الحقيقية (تجربة #511): «حدد حساب المرسل منه» ⇒ قايمة الحسابات · «المستفيدين المسجلين» ⇒ بحث ⇒ صف ⇒ «اختار من المستفيدين» ═══
const ROWS_SEL = 'tr, li, [role="row"], [role="option"], [role="radio"], mat-list-item, mat-option, mat-radio-button, mat-card, .card, [class*="account-item"], [class*="beneficiar"], [class*="list-item"], [class*="row-item"]';
const OVL_SEL = '[role="dialog"], mat-dialog-container, .cdk-overlay-pane, .modal.show, .modal[style*="block"], mat-bottom-sheet-container, mat-drawer, mat-sidenav, .mat-drawer, .mat-sidenav, [class*="drawer"], [class*="sidenav"], [class*="side-panel"], [class*="offcanvas"], [class*="side-sheet"], [class*="popup"]';
// زرار بنص مظبوط من قايمة السماح (أصغر عنصر ظاهر نصه = النص) ⇒ { i, dis } — العلامة data-bmdry-b
async function findExact(list) {
  return page.evaluate((L) => {
    const nT = (t) => String(t || '').replace(/[\u200f\u200e]/g, '').replace(/\s+/g, ' ').trim(), want = L.map(nT);
    const vis = (e) => !!(e.offsetWidth || e.offsetHeight || e.getClientRects().length);
    document.querySelectorAll('[data-bmdry-b]').forEach((e) => e.removeAttribute('data-bmdry-b'));
    let best = null, bd = 1e9;
    for (const e of document.querySelectorAll('button, a, [role="button"], [role="tab"], mat-button-toggle, label, span, div, li, p, h3, h4')) {
      if (!vis(e) || !want.includes(nT(e.innerText))) continue;
      const d = e.querySelectorAll('*').length; if (d < bd) { bd = d; best = e; }
    }
    if (!best) return null;
    const c = best.closest('button, a, [role="button"], [role="tab"], mat-button-toggle') || best;
    c.setAttribute('data-bmdry-b', '1');
    const hard = !!(c.disabled || c.getAttribute('aria-disabled') === 'true'), dcls = /\bdisabled\b/.test(c.className || '');
    return { dis: hard, dis_cls: dcls, cls: String(c.className || '').replace(/\d+/g, '#').slice(0, 80), tag: c.tagName.toLowerCase(), type: c.getAttribute('type') || '' };
  }, list).catch(() => null);
}
// ضغطة مسموحة بالاسم: النص لازم يكون في قايمة السماح بالظبط + الحارس clickDenied (الرفض بيكسب)
async function allowClick(list, why) {
  const b = await findExact(list);
  if (!b) return { st: 'not-found' };
  if (b.dis) return { st: 'disabled' };
  try { await dryClick(page.locator('[data-bmdry-b="1"]').first(), why); }   // النص اتطابق بالظبط جوه findExact + clickDenied على الزرار كله
  catch (e) { if (e instanceof Stop) throw e; return { st: 'click-fail', err: safeErr(e).slice(0, 40) }; }   // (929b · #515) حاجة مغطّية الزرار ⇒ مش تايم آوت للمهمة كلها
  R.dry.allowed_clicks.push(why);
  return { st: 'ok' };
}
// (929b · #515) القوايم الحقيقية = درج جانبي («من» للحساب) فيه بحث + «العملة» + «مسح» + كروت (مش جدول) ⇒ الكروت بتتعرف بشكلها:
//  عناصر ظاهرة نصها فيه رقم شكله رقم حساب (حتى لو متغطّي ****)، وإخواتها كروت زيها ⇒ أكبر مجموعة إخوات = الكروت · العلامة data-bmdry-card=i
const CARD_FIND = ([OS]) => {
  const vis = (e) => { if (!(e.offsetWidth || e.offsetHeight || e.getClientRects().length)) return false; const s = getComputedStyle(e); return s.visibility !== 'hidden' && s.display !== 'none'; };
  document.querySelectorAll('[data-bmdry-card]').forEach((e) => e.removeAttribute('data-bmdry-card'));
  const ACC = /\d[\d\s*•xX\u2022\-]{2,}\d|[*•xX\u2022]{2,}[\s-]*\d{2,}|\b[A-Z]{3}\b/;
  // الدرج اللي اتعلّم قبل كده (لو لسه ظاهر) بيفضل هو — حتى لو البحث فضّاه
  let root = [...document.querySelectorAll('[data-bmdry-root]')].find(vis) || null;
  if (!root) {
    document.querySelectorAll('[data-bmdry-root]').forEach((e) => e.removeAttribute('data-bmdry-root'));
    const ovs = [...document.querySelectorAll(OS)].filter(vis).filter((o) => ACC.test(o.innerText || ''));
    root = ovs.length ? ovs[ovs.length - 1] : document.body;
    if (root !== document.body) root.setAttribute('data-bmdry-root', '1');
  }
  const cand = [...root.querySelectorAll('*')].filter((e) => { if (!vis(e) || e.matches('input, textarea, select, button, svg, path, img, script, style')) return false; const t = e.innerText || ''; return t.length >= 4 && t.length <= 400 && ACC.test(t) && !e.querySelector('input, textarea, select'); });
  const set = new Set(cand); const by = new Map();
  for (const e of cand) { const p = e.parentElement; if (!p) continue; by.set(p, (by.get(p) || 0) + 1); }
  let bp = null, bn = 0;
  for (const [p, n] of by) { if (n > bn || (n === bn && bp && p.contains(bp))) { bp = p; bn = n; } }   // أكتر كروت إخوات · التعادل ⇒ الأعلى (مش أجزاء الكارت الواحد)
  const cards = bp ? [...bp.children].filter((c) => set.has(c)) : [];
  cards.forEach((c, i) => c.setAttribute('data-bmdry-card', String(i)));
  return { n: cards.length, ovl: root !== document.body };
};
// نص الكارت ⇒ أرقام بس (من غير مسافات/شرط/تغطية) + عملات · مفيش أسماء بترجع
async function cardsInfo() {
  return page.evaluate(() => [...document.querySelectorAll('[data-bmdry-card]')].map((c) => {
    const t = String(c.innerText || '').replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660));
    return { d: t.replace(/[\s\-*•xX\u2022]/g, '').replace(/[^\d]+/g, ' ').trim(), cur: [...new Set((t.match(/\b(EGP|USD|EUR|SAR|GBP|AED)\b/g) || []))], txt: t.replace(/\s+/g, '').toLowerCase() };
  })).catch(() => []);
}
// للتقرير: آخر 4 من كل رقم + العملة بس (من غير أسماء)
const cardsMasked = (cs) => cs.map((c) => ({ tails: [...new Set(c.d.split(' ').filter((x) => x.length >= 4).map((x) => '••••' + x.slice(-4)))].slice(0, 3), cur: c.cur }));
async function drawerSearch(q) {   // خانة البحث جوه الدرج (مش المبلغ/الوصف) ⇒ كتابة من غير Enter
  const si = page.locator('[data-bmdry-root] input[type="search"], [data-bmdry-root] input[type="text"], [data-bmdry-root] input:not([type]), input[type="search"], input[placeholder*="بحث"], input[placeholder*="ابحث"], input[placeholder*="earch" i]').filter({ visible: true }).first();
  if (!q || !(await si.count().catch(() => 0))) return false;
  const name = String(await si.getAttribute('formcontrolname').catch(() => '') || '');
  if (/amount|reason|purpose/i.test(name)) return false;
  await si.fill('').catch(() => {}); await si.fill(String(q)).catch(() => {}); await sleep(1500);
  return true;
}
async function drawerSearchClear() { const si = page.locator('[data-bmdry-root] input[type="search"], [data-bmdry-root] input[type="text"], [data-bmdry-root] input:not([type])').filter({ visible: true }).first(); if (await si.count().catch(() => 0)) { await si.fill('').catch(() => {}); await sleep(1000); } }
async function drawerClose() {   // × / إغلاق / Escape ⇒ لازم الدرج يختفي قبل أي خطوة تانية
  const open = async () => !!(await page.locator('[data-bmdry-root]').filter({ visible: true }).count().catch(() => 0))
    || (await page.evaluate((OS) => { const e = document.elementFromPoint(innerWidth / 2, innerHeight / 2); return !!(e && e.closest(OS + ', [class*="backdrop"]')); }, OVL_SEL).catch(() => false));
  if (REC_ON && (await panelOpen())) await recPanelClose();   // (936) الدرج الحقيقي ⇒ #legacy-side-panel-close
  for (let i = 0; i < 3 && (await open()); i++) {
    const x = page.locator('[data-bmdry-root] [aria-label*="close" i], [data-bmdry-root] [aria-label*="إغلاق"], [data-bmdry-root] .close, [data-bmdry-root] button:has-text("×"), [data-bmdry-root] button:has-text("✕"), [data-bmdry-root] mat-icon:has-text("close")').filter({ visible: true }).first();
    if (i === 0 && (await x.count().catch(() => 0))) { try { await dryClick(x, 'drawer-close'); } catch (e) { if (e instanceof DryRefuse) throw e; } }
    else await page.keyboard.press('Escape').catch(() => {});
    await sleep(800);
  }
  const still = await open(); if (still) R.dry.drawer_stuck = (R.dry.drawer_stuck || 0) + 1;
  return !still;
}
// اختيار كارت: آخر 4 في نص الكارت ⇒ أو ترتيب الكروت = ترتيب data[] من رد الـAPI (لو العدد مطابق) ⇒ أو كارت واحد بعملة الطلب (مع ملاحظة)
async function pickCard({ t4, words, api, cur, why }) {
  let info = await cardsInfo(), how = '';
  const rx = t4 ? new RegExp(t4 + '(?!\\d)') : null;
  let idx = rx ? info.findIndex((c) => c.d.split(' ').some((x) => rx.test(x))) : -1; if (idx >= 0) how = 'tail';
  if (idx < 0 && words && words.length) { const ws = words.map((w) => String(w || '').replace(/\s+/g, '').toLowerCase()).filter((w) => w.length >= 3); idx = info.findIndex((c) => ws.some((w) => c.txt.includes(w))); if (idx >= 0) how = 'name'; }
  if (idx < 0 && api && api.length === info.length && t4) { const k = api.findIndex((a) => String(a.no || '').replace(/\D/g, '').endsWith(t4)); if (k >= 0) { idx = k; how = 'api-order'; } }
  if (idx < 0 && cur) { const m = info.map((c, i) => [c, i]).filter(([c]) => c.cur.length === 1 && c.cur[0] === cur); if (m.length === 1) { idx = m[0][1]; how = 'single-cur'; } }
  if (idx < 0 && cur && api && api.length === info.length) { const m = api.map((a, i) => [a, i]).filter(([a]) => a.cur === cur); if (m.length === 1) { idx = m[0][1]; how = 'single-cur-api'; } }
  if (idx < 0) return { st: 'no-match', n: info.length, cards: cardsMasked(info) };
  const card = page.locator('[data-bmdry-card="' + idx + '"]').first();
  // (932 · #524) الاختيار ممكن يكون radio أو checkbox جوه الكارت (الضغط على الكارت نفسه مش كفاية) ⇒ نتأكد إنه اتعلّم
  const radio = card.locator('input[type="radio"], mat-radio-button, [role="radio"], input[type="checkbox"], mat-checkbox, [role="checkbox"]').first();
  const tgt = (await radio.count().catch(() => 0)) ? radio : card;
  const selected = () => card.evaluate((c) => !!(c.querySelector('[aria-checked="true"], input:checked, .mat-mdc-radio-checked, .mat-radio-checked, .mat-mdc-checkbox-checked, .mat-checkbox-checked') || /\b(selected|active|checked)\b/i.test(String(c.className || '')) || c.getAttribute('aria-selected') === 'true')).catch(() => false);
  try { await dryClick(tgt, why); } catch (e) { if (e instanceof Stop) throw e; return { st: 'click-fail', n: info.length, how, err: safeErr(e).slice(0, 40) }; }
  await sleep(900);
  let sel = await selected(), via = tgt === radio ? 'mark' : 'card';
  if (!sel && tgt === card) {   // الكارت ما اتعلّمش ⇒ أول عنصر فيه نص جوه الكارت
    const inner = card.locator('div, span, p, label').filter({ visible: true }).first();
    if (await inner.count().catch(() => 0)) { try { await dryClick(inner, why); via = 'inner'; } catch (e) { if (e instanceof Stop) throw e; } await sleep(700); sel = await selected(); }
  }
  return { st: 'ok', n: info.length, how, selected: sel, via };
}
let PRE = null; const CUT = { v: null };   // (bnk954) شغل بالتوازي مع التعبئة: حفظ المستفيدين + ميعاد آخر تنفيذ
let DRY_ACCTS = null, DRY_BENS = null;   // من ردود الـAPI (في الذاكرة بس — مش في التقرير): [{ no, cur }]
function dryCapture(path, j) {
  if (/debit-account-summary/i.test(path)) { const arr = Array.isArray(j && j.data) ? j.data : Array.isArray(j && j.accounts) ? j.accounts : null; if (arr) DRY_ACCTS = arr.slice(0, 60).map((a) => ({ no: String(a.accountNumber || a.no || ''), cur: String(a.currency || a.cur || '') })); }
}
const pageHas = (needles) => page.evaluate((N) => { const s = (document.body.innerText || '').replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x660)).replace(/[\s\-]/g, ''); return N.some((x) => x && s.includes(String(x).replace(/[\s\-]/g, ''))); }, needles).catch(() => false);
async function pickAccountV2(tx) {
  const t4 = String(tx.from || '').replace(/\D/g, '').slice(-4);
  curPage = 'dry-acct-picker';
  // (936) زي التسجيل: #trx-btn-select-credit-acc ⇒ #account-number-lbl-N (بآخر 4 مش بالترتيب) ⇒ الدرج بيتقفل لوحده
  const r0 = await recPick({ opener: REC.acctBtn, t4, api: DRY_ACCTS, cur: tx.cur || 'EGP', queries: [[t4, 'tail']], why: 'acct' });
  if (r0 && r0.st !== 'no-panel' && r0.st !== 'no-items') {
    let closed = r0.closed; if (r0.st === 'ok' && !closed) closed = await recPanelClose();
    curPage = 'dry-form';
    R.dry.acct_rec = { st: r0.st, n: r0.n, how: r0.how, via: r0.via, closed, q: r0.q };
    if (r0.st !== 'ok') { R.dry.acct_cards = { cards_n: r0.n, cards: r0.cards, api_n: DRY_ACCTS ? DRY_ACCTS.length : null, rec: true, closed }; return { st: r0.st, via: 'picker', n: r0.n }; }
    return { st: 'ok', via: 'picker', n: r0.n, how: 'rec-' + r0.how, closed };
  }
  if (!r0 || r0.st === 'no-panel') { const o = await allowClick(D.DRY_ALLOW.acct, 'acct-picker'); if (o.st !== 'ok') return { st: o.st, via: 'picker' }; }   // no-items ⇒ الدرج مفتوح بالفعل
  await page.waitForLoadState('networkidle', { timeout: 6000 }).catch(() => {}); await sleep(1200);
  let f = await page.evaluate(CARD_FIND, [OVL_SEL]).catch(() => ({ n: 0 }));
  await shot('acct-picker', ROWS_SEL + ', [data-bmdry-card]');
  let r = await pickCard({ t4, api: DRY_ACCTS, cur: tx.cur || 'EGP', why: 'acct-card' });
  let searched = false;
  if (r.st === 'no-match' && (await drawerSearch(t4))) {   // بحث بآخر 4 (من غير Enter) ⇒ لو فضّى القايمة نرجّعها ونسجّل الكروت الأصلية
    searched = true; const r0 = r;
    await page.evaluate(CARD_FIND, [OVL_SEL]).catch(() => ({ n: 0 })); r = await pickCard({ t4, why: 'acct-card' });
    if (r.st === 'no-match') { r = r0; await drawerSearchClear(); }
  }
  const closed = await drawerClose();
  curPage = 'dry-form';
  if (r.st !== 'ok') { R.dry.acct_cards = { cards_n: r.n, cards: r.cards, api_n: DRY_ACCTS ? DRY_ACCTS.length : null, searched, drawer: f.ovl, closed }; return { st: r.st, via: 'picker', n: r.n }; }
  return { st: 'ok', via: 'picker', n: r.n, how: r.how, searched, closed };
}
async function pickBenefV2(tx) {
  const b = tx.benef || {}, t4 = String(b.acct || '').replace(/\W/g, '').slice(-4);
  // (937) المالك: البحث برقم الحساب الكامل بيطلّع صف واحد (فيه مستفيدين بنفس الاسم) ⇒ أول اختيار · BM_TF_ACCTQ=0 يوقفه
  const accFull = String(b.acct || '').replace(/\D/g, '');
  curPage = 'dry-benef-picker';
  // (936) زي التسجيل: #trx-btn-select-debit-acc («اختار من المستفيدين») ⇒ بحث #from-account-list-search-input بالاسم ⇒ الصف ⇒ الدرج بيتقفل لوحده (مفيش زرار تثبيت في التسجيل)
  const r0 = await recPick({ opener: REC.benBtn, t4, words: [b.nick, b.name], queries: [...(accFull.length >= 8 && process.env.BM_TF_ACCTQ !== '0' ? [[accFull, 'acct']] : []), [b.nick, 'nick'], [b.name, 'name'], [t4, 'tail']], why: 'benef' });
  if (r0 && r0.st !== 'no-panel' && r0.st !== 'no-items') {
    R.dry.benef_rec = { st: r0.st, n: r0.n, how: r0.how, via: r0.via, closed: r0.closed, q: r0.q };
    if (r0.st !== 'ok') { curPage = 'dry-form'; R.dry.benef_cards = { cards_n: r0.n, cards: r0.cards, search: 'rec', closed: r0.closed, rec: true }; return { st: r0.st, via: 'picker', n: r0.n, search: 'rec' }; }
    return benefCommit(tx, { selected: r0.closed, via: 'rec-' + r0.via, how: 'rec-' + r0.how, n: r0.n, search: r0.q || 'list' });
  }
  if (!r0 || r0.st === 'no-panel') { const o = await allowClick(D.DRY_ALLOW.benefList, 'benef-list'); if (o.st !== 'ok') return { st: o.st, via: 'picker' }; }   // no-items ⇒ الدرج مفتوح بالفعل
  await page.waitForLoadState('networkidle', { timeout: 6000 }).catch(() => {}); await sleep(1200);
  let f = await page.evaluate(CARD_FIND, [OVL_SEL]).catch(() => ({ n: 0 }));
  await shot('benef-picker', ROWS_SEL + ', [data-bmdry-card]');
  let search = 'list';
  if (f.n !== 1) for (const [q, k] of [[t4, 'tail'], [b.nick, 'nick'], [b.name, 'name']]) {   // بحث جوه الدرج: آخر 4 ⇒ اللقب ⇒ الاسم
    if (!q || !(await drawerSearch(q))) continue;
    f = await page.evaluate(CARD_FIND, [OVL_SEL]).catch(() => ({ n: 0 })); search = k;
    const tmp = await cardsInfo(); if (tmp.length && tmp.length <= 3) break;
    await drawerSearchClear(); await page.evaluate(CARD_FIND, [OVL_SEL]).catch(() => ({ n: 0 })); search = 'list';
  }
  const r = await pickCard({ t4, words: [b.nick, b.name], why: 'benef-card' });
  if (r.st !== 'ok') { const closed = await drawerClose(); curPage = 'dry-form'; R.dry.benef_cards = { cards_n: r.n, cards: r.cards, search, drawer: f.ovl, closed }; return { st: r.st, via: 'picker', n: r.n, search }; }
  return benefCommit(tx, { selected: r.selected, via: r.via, how: r.how, n: r.n, search });
}
async function benefCommit(tx, r) {
  // (932 · #524) تثبيت الاختيار بزرار الدرج ⇒ استنى الدرج يتقفل ⇒ فحص صارم (الدرج اتقفل + المستفيد ظاهر في الفورم + مفيش «برجاء اختيار المستفيد»)
  //  (936) الدرج الحقيقي بيتقفل لوحده بعد الاختيار ⇒ مفيش زرار تثبيت ⇒ «not-found» عادي والفحص الصارم هو الحكم
  const search = r.search;
  const p2 = (await backdropOpen()) || (await panelOpen()) ? await benPickClick() : { st: 'closed' };
  await ready(async () => (await benefCommitted(tx)).ok, oldWait(6000, 0));
  await until(async () => !(await backdropOpen()), 12, 500);
  let cm = await benefCommitted(tx);
  if (!cm.ok && !cm.closed && !cm.err) { await drawerClose(); cm = await benefCommitted(tx); cm.closed_by = 'escape'; }   // الدرج فاضل بس الاختيار اتثبّت ⇒ قفله بس
  R.dry.benef_commit = { pick: p2.st, selected: r.selected, via: r.via, closed: cm.closed, shown: cm.shown, err: cm.err, ...(cm.closed_by ? { closed_by: cm.closed_by } : {}) };
  if (!cm.ok && !cm.closed) await drawerClose();
  curPage = 'dry-form';
  return { st: cm.ok ? 'ok' : 'not-committed', via: 'picker', n: r.n, how: r.how, search, pick: p2.st, closed: cm.closed };
}
// (932 · #524) المستفيد «اتختار» بس فعلياً ما اتثبّتش (الدرج فضل مفتوح + «برجاء اختيار المستفيد») ⇒ فحص صارم + فحص الفورم قبل «استمر»
const BEN_PICK = Object.freeze(['اختار من المستفيدين', 'اختيار', 'تأكيد الاختيار', 'اختر']);   // زرار تثبيت الاختيار جوه الدرج (نص مظبوط)
const BENEF_ERR_RX = /(برجاء|من\s*فضلك|يرجى)\s*(اختيار|اختار|تحديد)\s*(ال)?مستفيد/;
async function backdropOpen() {
  return page.evaluate(() => {
    const vis = (e) => { if (!(e.offsetWidth || e.offsetHeight || e.getClientRects().length)) return false; const s = getComputedStyle(e); return s.visibility !== 'hidden' && s.display !== 'none'; };
    return [...document.querySelectorAll('.cdk-overlay-backdrop-showing, [class*="backdrop"], [data-bmdry-root]')].some(vis);
  }).catch(() => false);
}
// زرار التثبيت: نص مظبوط من BEN_PICK + لازم يكون جوه الدرج + مش «مستفيد جديد»/«إعادة إرسال» (الحارس العام بيمنع كلمة «تأكيد» ⇒ هنا قايمة مظبوطة بدله)
async function benPickClick() {
  const b = await findExact(BEN_PICK);
  if (!b) return { st: 'not-found' };
  if (b.dis) return { st: 'disabled' };
  const loc = page.locator('[data-bmdry-b="1"]').first();
  const ok = await loc.evaluate((e, OS) => !!e.closest(OS + ', .cdk-overlay-container, [data-bmdry-root]'), OVL_SEL).catch(() => false);
  if (!ok) return { st: 'not-in-drawer' };
  const info = await loc.evaluate(D.elemInfo).catch(() => null);
  if (SUB_DENY_CLICK.test(JSON.stringify(info || ''))) throw new DryRefuse('benef-pick', 'deny');
  try { await loc.click({ timeout: 6000 }); } catch (e) { if (e instanceof Stop) throw e; return { st: 'click-fail' }; }
  R.dry.allowed_clicks.push('benef-pick');
  return { st: 'ok' };
}
// المستفيد اتثبّت؟ الدرج اتقفل + اسمه/آخر 4 في الفورم (برا الدرج) + مفيش «برجاء اختيار المستفيد»
async function benefCommitted(tx) {
  const b = tx.benef || {};
  const r = await page.evaluate(([N, OS, ERX]) => {
    const vis = (e) => { if (!(e.offsetWidth || e.offsetHeight || e.getClientRects().length)) return false; const s = getComputedStyle(e); return s.visibility !== 'hidden' && s.display !== 'none'; };
    const nd = (s) => String(s || '').replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x660)).replace(/\s+/g, '').toLowerCase();
    const skip = OS + ', .cdk-overlay-container, [data-bmdry-root]';
    let t = ''; const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (w.nextNode()) { const el = w.currentNode.parentElement; if (!el || el.closest(skip) || !vis(el)) continue; t += ' ' + w.currentNode.nodeValue; }
    const tn = nd(t);
    const shown = N.t4 && new RegExp('(^|\\D)' + N.t4 + '(?!\\d)').test(tn.replace(/[*•x]/g, ' ')) ? 'tail' : [N.nick, N.name].some((x) => nd(x).length >= 3 && tn.includes(nd(x))) ? 'name' : '';
    const err = [...document.querySelectorAll('body *')].some((e) => e.children.length === 0 && vis(e) && new RegExp(ERX).test(e.textContent || ''));
    return { shown, err };
  }, [{ t4: String(b.acct || '').replace(/\W/g, '').slice(-4), nick: b.nick || '', name: b.name || '' }, OVL_SEL, BENEF_ERR_RX.source]).catch(() => ({ shown: '', err: true }));
  r.closed = !(await backdropOpen());
  r.ok = r.closed && !!r.shown && !r.err;
  return r;
}
// أخطاء الفورم الظاهرة (برا الدرج) + اسم الخانة (formcontrolname) — من غير أرقام
async function formErrors() {
  // (933 · #525) الخطأ «هذا الحقل لا يجب أن يكون فارغاً» من غير اسم ⇒ نطلع لأقرب حاوية خانة ونسجّل: الاسم (formcontrolname/name/id) + نوع الخانة + placeholder + أقرب عنوان + مكانها من المبلغ/الوصف
  return page.evaluate(() => {
    const vis = (e) => { if (!(e.offsetWidth || e.offsetHeight || e.getClientRects().length)) return false; const s = getComputedStyle(e); return s.visibility !== 'hidden' && s.display !== 'none'; };
    const nT = (t) => String(t || '').replace(/[\u200f\u200e]/g, '').replace(/\s+/g, ' ').trim();
    const m = (t, n) => nT(t).replace(/\d+/g, '#').slice(0, n || 40);
    const CTL = 'input:not([type="hidden"]), textarea, select, mat-select, mat-radio-group, [role="radiogroup"], [role="combobox"], [formcontrolname]';
    const CONT = 'mat-form-field, .mat-mdc-form-field, .form-group, .form-field, mat-radio-group, [role="radiogroup"], [formcontrolname], [formgroupname]';
    const amt = document.querySelector('[formcontrolname="amount"]'), rsn = document.querySelector('[formcontrolname="reasonOfTransfer"]');
    const rel = (a, b) => !b ? '' : (b.compareDocumentPosition(a) & Node.DOCUMENT_POSITION_FOLLOWING ? 'after' : 'before');
    return [...document.querySelectorAll('mat-error, .mat-mdc-form-field-error, .invalid-feedback, .error-message, .field-error, [role="alert"]')].filter(vis).filter((e) => !e.closest('.cdk-overlay-container'))
      .map((e) => {
        let cont = e.parentElement ? e.parentElement.closest(CONT) : null, c = null, how = '';
        if (cont) { c = cont.matches('[formcontrolname]') ? cont : cont.querySelector(CTL); how = 'container'; }
        if (!c) for (let p = e.parentElement, i = 0; !c && p && i < 6; p = p.parentElement, i++) {   // الحاوية المشتركة: أقرب خانة قبل الخطأ
          const before = [...p.querySelectorAll(CTL)].filter((x) => x !== e && !x.contains(e) && (x.compareDocumentPosition(e) & Node.DOCUMENT_POSITION_FOLLOWING));
          if (before.length) { c = before[before.length - 1]; cont = p; how = 'preceding'; }
        }
        const up = c && c.closest('[formcontrolname]'), fcn = c ? (c.getAttribute('formcontrolname') || (up ? up.getAttribute('formcontrolname') : '') || '') : '';
        const ctl = c ? { tag: c.tagName.toLowerCase(), type: c.getAttribute('type') || '', fcn: m(fcn, 30), name: m(c.getAttribute('name') || '', 30), id: m(c.id || '', 30), ph: m(c.getAttribute('placeholder') || c.getAttribute('aria-label') || '', 30),
          radios: cont ? cont.querySelectorAll('input[type="radio"], mat-radio-button, [role="radio"]').length : 0, how } : null;
        let lab = '';
        if (cont) { const l = cont.querySelector('label, mat-label, legend, .label, .title'); lab = l ? l.innerText : ''; if (!lab) { let ps = cont.previousElementSibling; for (let i = 0; !lab && ps && i < 3; i++, ps = ps.previousElementSibling) lab = nT(ps.innerText).length <= 40 ? ps.innerText : ''; } }
        const f = ctl ? (ctl.fcn || ctl.name || ctl.id || '') : '';
        return { f, t: m(e.innerText, 90), ctl, near: m(lab, 40), pos: [amt ? 'amount:' + rel(e, amt) : '', rsn ? 'reason:' + rel(e, rsn) : ''].filter(Boolean).join(' ') };
      })
      .filter((x) => x.t).slice(0, 8);
  }).catch(() => [{ f: '', t: 'read-fail' }]);
}
// (933) «تنفيذ الان/جدول»: لو مفيش اختيار ⇒ «الان» (التحويل من البرنامج فوري دايماً)
async function ensureNow() {
  // (936) زي التسجيل: trx-transfer-bm-details … fieldset > label[1] > div (راديو مخصّص من غير input ومش مختار افتراضياً) ⇒ ضغطة على «الان» دايماً
  //  (ضغط راديو مختار أصلاً ما بيغيّرش حاجة) — بشرط إن نص الـlabel «الان» بالظبط (مش «جدولة»)
  if (REC_ON) {
    const r = await page.evaluate(([D, RX]) => {
      const vis = (e) => !!(e.offsetWidth || e.offsetHeight || e.getClientRects().length);
      const nT = (t) => String(t || '').replace(/[\u200f\u200e]/g, '').replace(/\s+/g, ' ').trim();
      document.querySelectorAll('[data-bmdry-now]').forEach((e) => e.removeAttribute('data-bmdry-now'));
      const fs = [...document.querySelectorAll(D + ' fieldset')].filter(vis);
      for (const f of fs) {
        const ls = [...f.querySelectorAll(':scope > label')].filter(vis); if (ls.length < 2) continue;
        const l = ls.find((x) => new RegExp(RX, 'i').test(nT(x.innerText))); if (!l) continue;
        const dv = l.querySelector(':scope > div'); ((dv && vis(dv)) ? dv : l).setAttribute('data-bmdry-now', '1');   // التسجيل: label > div (لو مخفي ⇒ الـlabel نفسه)
        return { first: l === ls[0], n: ls.length };
      }
      return null;
    }, [REC.details, NOW_RX.source]).catch(() => null);
    if (r) {
      try { await dryClick(page.locator('[data-bmdry-now="1"]').first(), 'schedule-now'); } catch (e) { if (e instanceof Stop) throw e; return 'rec-click-fail'; }
      await sleep(500);
      return r.first ? 'rec-set' : 'rec-set-nth';
    }
  }
  const st = await page.evaluate(() => {
    const vis = (e) => !!(e.offsetWidth || e.offsetHeight || e.getClientRects().length);
    const rs = [...document.querySelectorAll('input[type="radio"], mat-radio-button, [role="radio"]')].filter((r) => vis(r) || (r.closest('label') && vis(r.closest('label'))))
      .filter((r) => { const up = r.closest('[formcontrolname]'); return /schedul|execut/i.test([r.getAttribute('name'), r.getAttribute('formcontrolname'), up ? up.getAttribute('formcontrolname') : '', r.getAttribute('value')].join(' '))
        || /^(الان|الآن|now|جدول|جدولة|لاحقا|لاحقاً|later)$/i.test(String((r.closest('label, mat-radio-button') || r).innerText || '').replace(/\s+/g, ' ').trim()); });
    if (!rs.length) return 'not-found';
    const on = (r) => r.checked || r.getAttribute('aria-checked') === 'true' || /(^|[\s_-])(mat-)?(mdc-)?(radio-)?checked\b/.test(String(r.className || '').replace(/\b(un|not-?)checked\b/gi, '')) || !!(r.querySelector && r.querySelector('input:checked'));
    if (rs.some(on)) return 'already';
    document.querySelectorAll('[data-bmdry-now]').forEach((e) => e.removeAttribute('data-bmdry-now'));
    const now = rs.find((r) => /^(الان|الآن|now)$/i.test(String((r.closest('label, mat-radio-button') || r).innerText || '').replace(/\s+/g, ' ').trim()));
    if (!now) return 'no-now';
    (now.closest('label, mat-radio-button') || now).setAttribute('data-bmdry-now', '1');
    return 'mark';
  }).catch(() => 'err');
  if (st !== 'mark') return st;
  try { await dryClick(page.locator('[data-bmdry-now="1"]').first(), 'schedule-now'); } catch (e) { if (e instanceof Stop) throw e; return 'click-fail'; }
  await sleep(500);
  return 'set';
}
// قبل «استمر»: مفيش درج مفتوح + «الان» + الخانات الفاضية «اتلمست» (focus/blur — من غير كتابة) علشان أخطاء المطلوب تبان + مفيش أخطاء
//  الخطأ على الوصف (داخل بنك مصر) ⇒ وصف الطلب أو «تحويل» · أي خانة تانية ⇒ وقوف وتسجيل (مفيش تعبئة لحاجة مش معروفة)
async function formReadyCheck(tx, RRX) {
  const pre = { backdrop: await backdropOpen() };
  if (pre.backdrop) { await page.keyboard.press('Escape').catch(() => {}); await sleep(800); pre.backdrop = await backdropOpen(); pre.escaped = true; }
  pre.schedule_set = await ensureNow();
  // (936) الوصف الاختياري (#trx-reason-input — التسجيل سابه فاضي) ما بيتلمسش · لو شاشة التسجيل موجودة نلمس جوّاها بس
  await page.evaluate(([OS, RS, DS]) => {
    const vis = (e) => !!(e.offsetWidth || e.offsetHeight || e.getClientRects().length);
    const scope = document.querySelector(DS) || document;
    for (const e of scope.querySelectorAll('input[formcontrolname], textarea[formcontrolname]')) {
      if (!vis(e) || e.closest(OS + ', .cdk-overlay-container') || (RS && e.closest(RS)) || e.disabled || e.readOnly || /checkbox|radio|hidden|search/.test(e.type) || String(e.value || '').trim()) continue;
      e.focus(); e.blur();
    }
  }, [OVL_SEL, REC_ON ? REC.reason : '', REC_ON ? REC.details : '__none__']).catch(() => {});
  await sleep(700);
  pre.errors = await formErrors();
  const isReason = (x) => x.ctl && /^(input|textarea)$/.test(x.ctl.tag) && !/radio|checkbox/.test(x.ctl.type) && (RRX.test(x.f) || RRX.test(x.near) || RRX.test(x.ctl.ph));
  const rErr = pre.errors.find(isReason);
  if (rErr && tx.kind === 'ibm') {
    const k = rErr.ctl.fcn ? '[formcontrolname="' + rErr.ctl.fcn.replace(/"/g, '') + '"]' : rErr.ctl.name ? '[name="' + rErr.ctl.name.replace(/"/g, '') + '"]' : rErr.ctl.id ? '#' + rErr.ctl.id.replace(/[^\w-]/g, '') : '';
    const l = k ? page.locator('input' + k + ', textarea' + k).filter({ visible: true }).first() : null;
    if (l && (await l.count().catch(() => 0))) { await l.fill(''); await l.fill(String(tx.reason || '').trim() || 'تحويل'); await l.blur().catch(() => {}); await sleep(700); pre.reason_forced = true; pre.errors = await formErrors(); }
  }
  // (944) اسم صاحب الحساب بنجوم تحت خانة الرقم = تأكيد من البنك مش خطأ (المقارنة بالاسم في newBenefCheck)
  if (isNew(tx)) { const h = pre.errors.filter((x) => (x.f === 'accountNumber' || (x.ctl && x.ctl.id === 'accountNumber')) && N.isMaskedName(x.t)); if (h.length) { pre.errors = pre.errors.filter((x) => !h.includes(x)); pre.name_hint = h.length; } }
  { const n = pre.errors.filter((x) => D.isNotice(x.t)); if (n.length) { pre.errors = pre.errors.filter((x) => !D.isNotice(x.t)); pre.notices = n.length; } }   // (bmach · #608) ميعاد التنفيذ تنبيه مش خطأ
  pre.ok = !pre.backdrop && !pre.errors.length && !/click-fail/.test(pre.schedule_set);   // (936) «الان» ما اتداسش ⇒ مش جاهز (ده كان سبب continue-invalid:field)
  return pre;
}
// (934 · #526) المبلغ: البنك شافه فاضي رغم إن الخطوة قالت ok (fill ما وصلش للفورم) ⇒ كتابة حقيقية (focus + مسح + كتابة حرف حرف + Tab)
//  ⇒ تأكيد من الصفحة نفسها (القيمة = المبلغ بعد شيل الفواصل/المسافات · مفيش خطأ تحت الخانة · Angular مش ng-invalid) ⇒ وإلا مرة تانية بـfill + أحداث input/change/blur
//  التقرير: الطريقة + ok + الطول + match بس (من غير القيمة)
async function amountCheck(amt) {
  return page.locator('[data-bmdry-amt="1"]').first().evaluate((el, a) => {
    const vis = (e) => !!(e.offsetWidth || e.offsetHeight || e.getClientRects().length);
    const v = String(el.value || '').replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x660)).replace(/[٬,\s]/g, '').replace(/٫/g, '.');
    const match = v !== '' && isFinite(Number(v)) && Math.abs(Number(v) - Number(a)) < 0.005;
    const cls = String(el.className || '') + ' ' + String((el.closest('mat-form-field, .mat-mdc-form-field, .form-group') || {}).className || '');
    const ng = /\bng-invalid\b/.test(cls) ? 'invalid' : /\bng-valid\b/.test(cls) ? 'valid' : '';
    const box = el.closest('mat-form-field, .mat-mdc-form-field, .form-group, .form-field');   // حاوية الخانة بس (مش الفورم كله — أخطاء خانات تانية مش بتاعته)
    let err = !!(box && [...box.querySelectorAll('mat-error, .mat-mdc-form-field-error, .invalid-feedback, .error-message, .field-error')].some(vis));
    for (let n = el.nextElementSibling, i = 0; !err && n && i < 3; n = n.nextElementSibling, i++) if (vis(n) && n.matches('mat-error, .mat-error, .invalid-feedback, .error-message, .field-error')) err = true;
    return { len: String(el.value || '').length, match, ng, dirty: /\bng-dirty\b/.test(cls) || undefined, err, ok: match && !err && ng !== 'invalid' };
  }, amt).catch(() => ({ len: 0, match: false, err: true, ok: false, read: 'fail' }));
}
async function writeAmount(loc, amt) {
  const a0 = Number(amt), v = Number.isInteger(a0) ? String(a0) : a0.toFixed(2);   // (936) التسجيل كتب «100» (من غير .00) — الكسور بس بخانتين
  await loc.evaluate((e) => { document.querySelectorAll('[data-bmdry-amt]').forEach((x) => x.removeAttribute('data-bmdry-amt')); e.setAttribute('data-bmdry-amt', '1'); }).catch(() => {});
  const l = page.locator('[data-bmdry-amt="1"]').first();
  let how = 'type';
  if (DRY && env.BM_TF_AMT_FILL_ONLY === '1') {   // اختبار بس: الطريقة القديمة (fill) ⇒ نتأكد إن الفحص بيكشفها
    await l.fill(v).catch(() => {}); await l.blur().catch(() => {}); await sleep(600); return { how: 'fill-only', ...(await amountCheck(amt)) };
  }
  try {
    await l.focus(); await l.fill('').catch(() => {});
    await page.keyboard.press('Control+A').catch(() => {}); await page.keyboard.press('Backspace').catch(() => {});
    await l.pressSequentially(v, { delay: 60 }); await page.keyboard.press('Tab');
  } catch (e) { if (e instanceof Stop) throw e; how = 'type-err'; }
  await ready(async () => (await amountCheck(amt)).ok, oldWait(0, 600), 200);
  let r = await amountCheck(amt);
  if (!r.ok) {   // مرة تانية بطريقة تانية
    how += '+fill';
    try { await l.fill(v); await l.evaluate((e) => { for (const t of ['input', 'change']) e.dispatchEvent(new Event(t, { bubbles: true })); e.dispatchEvent(new Event('blur')); e.dispatchEvent(new FocusEvent('focusout', { bubbles: true })); }); } catch (e) { if (e instanceof Stop) throw e; }
    await sleep(600); r = await amountCheck(amt);
  }
  return { how, ...r };
}
async function fillIn(c, v) { const l = ctl(c); await l.fill(''); await l.fill(String(v)); await l.blur().catch(() => {}); await sleep(500); }   // blur (مش Tab/Enter): من غير ما التركيز يروح لزرار
// ═══ (943) 📒 «مستفيد جديد» (التسجيل: #bm-tab-header-2 ⇒ #accountNumber ⇒ #beneficiariesName) ═══
const isNew = (tx) => !!(tx && tx.benef && tx.benef.src === 'local');
const NB = Object.freeze({ tab: '[id^="bm-tab-header-"]', tabTxt: 'مستفيد جديد', acct: '#accountNumber', acctLbl: '#accountNumber-input label', name: '#beneficiariesName', nameLbl: '#trx-beneficiariesName-input label' });
async function newTabMark() {   // التاب بالنص بالظبط ومعرّفه bm-tab-header-N بس (مش أي زرار «مستفيد جديد» تاني — ممكن يفتح إضافة مستفيد)
  return page.evaluate(([S, X]) => {
    const vis = (e) => !!(e.offsetWidth || e.offsetHeight || e.getClientRects().length), nT = (t) => String(t || '').replace(/[\u200f\u200e]/g, '').replace(/\s+/g, ' ').trim();
    document.querySelectorAll('[data-bmdry-nt]').forEach((e) => e.removeAttribute('data-bmdry-nt'));
    const ts = [...document.querySelectorAll(S)].filter((e) => /^bm-tab-header-\d+$/.test(e.id) && vis(e) && nT(e.innerText) === X);
    if (ts.length !== 1) return ts.length ? 'many' : 'none';
    const d = ts[0].querySelector(':scope > div'); (d && vis(d) ? d : ts[0]).setAttribute('data-bmdry-nt', '1'); return 'ok';
  }, [NB.tab, NB.tabTxt]).catch(() => 'err');
}
// طلب تحقق من الحساب اتمنع وقت الكتابة؟ (بالمسار بس — طلبات تانية زي الرسوم ما بتوقفش)
const blockedN = () => { const rx = /accoun|benef|valid|inquir/i; return SUB.writes.filter((w) => !w.ok && rx.test(w.p)).length + [...NET.values()].filter((x) => x.blocked && x.m !== 'GET' && rx.test(x.p)).length; };
// اللي مكتوب في الخانات دلوقتي = المستفيد المطلوب؟ (من غير قيم في التقرير)
async function newBenefCheck(tx) {
  if (tx.kind === 'ach') return newAchCheck(tx);   // (V4.950)
  const b = tx.benef, nz = (x) => String(x || '').replace(/\s+/g, ' ').trim().toLowerCase();
  const a = await vis(NB.acct), n = await vis(NB.name);
  const av = a ? N.cleanAcct(await a.inputValue().catch(() => '')) : '', nv = n ? await n.inputValue().catch(() => '') : '';
  // (944) اسم صاحب الحساب بنجوم من البنك: بيتقارن بالاسم المكتوب ويتسجّل بس (قرار المالك: رقم الحساب هو الحَكَم) · BM_TF_NAMECHK=1 ⇒ المختلف يوقف قبل أي ضغطة
  const hints = (await page.evaluate((A) => { const e = document.querySelector(A); if (!e) return []; const root = e.closest('trx-inside-new-bene, #bm-tab-content-2') || document.body;
    return [...root.querySelectorAll('mat-error, .mat-mdc-form-field-error, .invalid-feedback, .error-message, .field-error, [role="alert"], span, p, label, div')].filter((q) => !q.children.length && (q.offsetWidth || q.offsetHeight || q.getClientRects().length)).map((q) => q.textContent.replace(/\s+/g, ' ').trim()).filter((t) => t.length <= 90 && /[*•]{2,}/.test(t)).slice(0, 5); }, NB.acct).catch(() => [])).filter(N.isMaskedName);
  const errs = await page.evaluate(([A, M, hints]) => { const v = (e) => !!(e.offsetWidth || e.offsetHeight || e.getClientRects().length);
    const bad = (s) => { const e = document.querySelector(s); if (!e) return true; if (/\bng-invalid\b/.test(e.className) || e.getAttribute('aria-invalid') === 'true') return true;
      const x = e.closest('#accountNumber-input, #trx-beneficiariesName-input, mat-form-field, .form-group, .form-field') || e.parentElement;
      return !!(x && [...x.querySelectorAll('mat-error, .mat-mdc-form-field-error, .invalid-feedback, .error-message, .field-error, [role="alert"]')].some((q) => v(q) && q.textContent.trim() && !(s === A && hints.includes(q.textContent.replace(/\s+/g, ' ').trim())))); };
    return { acct: bad(A), name: bad(M) }; }, [NB.acct, NB.name, hints]).catch(() => ({ acct: true, name: true }));
  const r = { acct: av === N.cleanAcct(b.acct), name: nz(nv) === nz(b.name), acct_err: errs.acct, name_err: errs.name, hint: !hints.length ? 'none' : hints.every((h) => N.maskedNameFits(h, b.name)) ? 'ok' : 'diff' };
  r.why = !r.acct ? 'acct-field' : errs.acct ? 'acct-rejected' : !r.name ? 'name-field' : errs.name ? 'name-rejected' : r.hint === 'diff' && env.BM_TF_NAMECHK === '1' ? 'name-diff' : '';
  return r;
}
async function fillNewBenef(tx) {
  const o = { st: '' }; R.dry.new_benef = o; const ACH = tx.kind === 'ach';
  let m = await newTabMark();
  if (m === 'none') {   // التسجيل: فتح «اختار من المستفيدين» وقفله قبل التاب
    const op = await vis(REC.benBtn); if (op) { try { await dryClick(op, 'benef-open'); await sleep(800); await recPanelClose(); } catch (e) { if (e instanceof Stop) throw e; } o.via_panel = 1; }
    m = await newTabMark();
  }
  if (m !== 'ok') { o.st = 'tab-' + m; if (ACH) o.shape = await newAchShape(); return o; }
  try { await page.locator('[data-bmdry-nt="1"]').first().click({ timeout: 5000 }); } catch (e) { if (e instanceof Stop) throw e; o.st = 'tab-click'; return o; }
  R.dry.allowed_clicks.push('new-benef-tab');
  if (ACH) return fillNewAch(tx, o);
  let a = null; for (let w = 0; w < 12 && !(a = await vis(NB.acct)); w++) await sleep(400);
  if (!a) { o.st = 'no-field'; return o; }
  const b0 = blockedN();
  const put = async (sel, lbl, v, d) => { const l0 = await vis(lbl); if (l0) await l0.click({ timeout: 3000 }).catch(() => {}); const l = await vis(sel); if (!l) return false;
    if (!(await l.isEditable().catch(() => false))) return false; await l.focus(); await l.fill(''); await l.pressSequentially(v, { delay: d }); await page.keyboard.press('Tab'); await ready(netQuiet, oldWait(6000, 700), 700); return true; };
  try {
    if (!(await put(NB.acct, NB.acctLbl, N.cleanAcct(tx.benef.acct), 45))) { o.st = 'acct-locked'; return o; }
    for (let w = 0; w < 8 && !(await vis(NB.name)); w++) await sleep(400);
    if (blockedN() > b0) { o.st = 'acct-check-blocked'; return o; }   // البنك طلب تحقق بطلب كتابة والحارس منعه ⇒ مش هنخمّن: وقوف (المسار اتسجّل في net)
    if (!(await put(NB.name, NB.nameLbl, String(tx.benef.name || '').replace(/\s+/g, ' ').trim(), 30))) { o.st = 'name-locked'; return o; }
  } catch (e) { if (e instanceof Stop) throw e; o.st = 'type-err'; return o; }
  const c = await newBenefCheck(tx); o.chk = c; o.st = c.why || 'ok';
  return o;
}
// (943 · مراجعة) حساب الخصم المعروض في الفورم **دلوقتي** (فتح تاب «مستفيد جديد» ممكن يرجّعه لحساب تاني، وشاشة المراجعة ما بتعرضوش) ⇒ { bad: '' | other | unread | same }
//  مستفيد مش متسجّل: لازم يتقرا وآخر 4 تطابق، وإلا وقوف · المسجّل: وقوف بس لو حساب تاني للشركة ظاهر مكانه (ما اتقراش ⇒ يتسجّل ونكمّل زي الأول) — BM_TF_ACCTCHK=0 يوقف وقوف المسجّل بس
async function senderCheck(tx, at) {
  const nw = isNew(tx); let r = { st: 'none', own: false }, how = '';
  for (let w = 0; w < (nw ? 4 : 1); w++) {
    if (w) await sleep(500);
    const g = await page.evaluate(([B, F, X]) => {
      const vis = (e) => !!(e.offsetWidth || e.offsetHeight || e.getClientRects().length), op = [...document.querySelectorAll(B)].find(vis), fm = [...document.querySelectorAll(F)].find(vis);
      const o = { box: '', form: fm ? String(fm.innerText || '') : '', ask: false };
      if (op) {   // أكبر حاوية للزرار مفيهاش المستفيد ولا المبلغ
        let c = op; for (let p = op.parentElement; p && p !== document.body && !p.querySelector(X); p = p.parentElement) c = p;
        o.box = String(c.innerText || '') + '\n' + [...c.querySelectorAll('input')].filter(vis).map((e) => e.value || '').join('\n'); o.ask = /حدد\s*حساب/.test(op.innerText || '');
      }
      return o;
    }, [REC.acctBtn, REC.details, [REC.benBtn, NB.tab, NB.acct, NB.name, REC.amount, REC.cont].join(', ')]).catch(() => null);
    if (!g) continue;
    const p = { from: tx.from, own: (DRY_ACCTS || []).map((a) => a.no), benef: tx.benef && tx.benef.acct };
    r = N.senderShown(g.box, { ...p, strict: true }); how = 'box';
    if (r.st === 'none' && g.form && !g.ask) { r = N.senderShown(g.form, p); how = 'form'; }
    if (r.st === 'none' && nw && tx.kind === 'ach' && !g.ask) {   // (V4.950 · #627) فورم البنك المحلي مالوش trx-transfer-bm-details ⇒ نص الشاشة كلها (أي حساب تاني للشركة ظاهر ⇒ mixed ⇒ وقوف)
      const pg = await page.evaluate((S) => { const v = (e) => !!(e.offsetWidth || e.offsetHeight || e.getClientRects().length), b = [...document.querySelectorAll(S)].find(v); return String(((b && b.closest('bm-legacy-stepper, lib-transfers, main')) || document.body).innerText || ''); }, REC.cont).catch(() => '');
      if (!/حدد\s*حساب/.test(pg)) { r = N.senderShown(pg, p); how = 'page'; }
    }
    if (r.st !== 'none') break;
  }
  (R.dry.acct_shown = R.dry.acct_shown || []).push({ at, st: r.st, how });
  const bad = r.st === 'ok' ? '' : nw ? (r.st === 'none' ? 'unread' : r.st === 'same' ? 'same' : 'other') : r.st === 'other' && r.own && how === 'box' && env.BM_TF_ACCTCHK !== '0' ? 'other' : '';
  if (bad) log('sender account check (' + at + '): ' + bad);
  return { bad, st: r.st };
}
// (929) شروط خانة السبب (المحلي): النوع (قايمة/نص) + الاختيارات + maxlength/minlength/pattern + required + نص المساعدة/التحقق جنبها — من غير قيم مكتوبة ومن غير أي طلب
async function reasonRules(c) {
  const r = await ctl(c).evaluate((e) => {
    const clean = (s, n) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return (s.match(/\d/g) || []).length >= 4 ? '«رقم»' : s.slice(0, n || 120); };
    const f = e.closest('mat-form-field, .mat-mdc-form-field, .form-group, .form-field, .field') || e.parentElement;
    const ids = String(e.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean);
    const help = [...new Set([...(f ? f.querySelectorAll('mat-hint, mat-error, .mat-hint, .mat-error, .hint, .help, .help-block, .invalid-feedback, .error, small, .text-danger, .text-muted') : []), ...ids.map((i) => document.getElementById(i)).filter(Boolean)])]
      .map((x) => clean(x.innerText, 160)).filter(Boolean).slice(0, 6);
    const o = { tag: e.tagName.toLowerCase(), type: (e.getAttribute('type') || '').toLowerCase(), name: clean(e.getAttribute('formcontrolname') || e.getAttribute('name') || e.id, 40),
      req: !!(e.required || e.getAttribute('aria-required') === 'true' || e.hasAttribute('required')), max: Number(e.getAttribute('maxlength')) || undefined, min: Number(e.getAttribute('minlength')) || undefined,
      pattern: e.getAttribute('pattern') ? String(e.getAttribute('pattern')).slice(0, 120) : undefined, help };
    if (e.tagName === 'SELECT') o.options = [...e.options].filter((x) => x.value !== '' && !x.disabled).map((x) => clean(x.textContent, 60)).slice(0, 40);
    return o;
  }).catch(() => null);
  if (!r) return { kind: 'unknown' };
  r.kind = r.tag === 'select' || isSel(c) ? 'list' : 'text';
  if (r.kind === 'list' && !r.options) {   // قايمة مخصّصة: فتح (ضغطة آمنة) ⇒ قراءة الاختيارات ⇒ Escape (من غير اختيار)
    try { await dryClick(ctl(c), 'reason-open'); await sleep(700);
      r.options = await page.locator('[role="option"], mat-option, .ng-option, .mat-mdc-option').evaluateAll((os) => os.map((o) => { const s = String(o.innerText || '').replace(/\s+/g, ' ').trim(); return (s.match(/\d/g) || []).length >= 4 ? '«رقم»' : s.slice(0, 60); }).filter(Boolean).slice(0, 40));
    } catch (e) { if (e instanceof Stop) throw e; }
    await page.keyboard.press('Escape').catch(() => {});
  }
  return r;
}
function reasonFits(rsn, rr) {
  if (!rsn) return { ok: false, why: 'empty' };
  if (rr.kind === 'list') { const n = (x) => norm(x).replace(/\s+/g, ''); const hit = (rr.options || []).find((o) => n(o) === n(rsn)) || (rr.options || []).find((o) => n(o).length >= 3 && (n(o).includes(n(rsn)) || n(rsn).includes(n(o))));
    return hit ? { ok: true, val: hit } : { ok: false, why: 'not-in-list' }; }
  if (rr.max && rsn.length > rr.max) return { ok: false, why: 'too-long' };
  if (rr.min && rsn.length < rr.min) return { ok: false, why: 'too-short' };
  if (rr.pattern) { let re = null; try { re = new RegExp('^(?:' + rr.pattern + ')$', 'u'); } catch { /* */ } if (re && !re.test(rsn)) return { ok: false, why: 'pattern' }; }
  return { ok: true, val: rsn };
}
// (V4.949 · طلب المالك) «سأدفع العمولة» (افتراضي البنك) / «المستفيد سيدفع العمولة» — بالنص بالظبط، راديو عادي أو مخصّص (.bm-radio). القراية من حالة الراديو نفسه.
//  مش لاقيه: والمطلوب الافتراضي ⇒ default (المراجعة بتأكده) · المطلوب «المستفيد» ⇒ not-found (وقوف) · BM_TF_FEEBY=0 ⇒ ما بنغيّرش الاختيار (المستفيد ⇒ وقوف)
const feeWant = (tx) => (tx && tx.fee_by === 'benef' ? 'benef' : 'us');
async function radioState(P, attr) {   // (V4.950) نفس القراية للعمولة ولنوع التحويل · dis = الاختيارات المقفولة
  return page.evaluate(([P, attr]) => {
    const f = (x) => String(x || '').replace(/[\u200e\u200f\u0640\u064b-\u065f]/g, '').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/\s+/g, ' ').trim();
    const vis = (e) => !!(e.offsetWidth || e.offsetHeight || e.getClientRects().length), o = { cur: '', n: 0, dis: [] };
    document.querySelectorAll('[' + attr + ']').forEach((e) => e.removeAttribute(attr));
    const on = [];
    for (const k of Object.keys(P)) {
      const els = [...document.querySelectorAll('label, mat-radio-button, [role="radio"], .bm-radio')].filter((e) => vis(e) && f(e.innerText) === P[k]);
      const e = els.find((x) => !els.some((y) => y !== x && y.contains(x))); if (!e) continue;
      o.n++; e.setAttribute(attr, k);
      const inp = e.querySelector('input[type="radio"]') || (e.htmlFor && document.getElementById(e.htmlFor)) || e.closest('[role="radio"]') || (e.parentElement && e.parentElement.querySelectorAll('input[type="radio"]').length === 1 ? e.parentElement.querySelector('input[type="radio"]') : null);
      if ((inp && inp.disabled) || e.getAttribute('aria-disabled') === 'true') o.dis.push(k);
      const cls = [e, ...e.querySelectorAll('*'), ...(e.parentElement && e.parentElement.querySelectorAll('label').length === 1 ? e.parentElement.querySelectorAll('*') : [])].map((x) => String(typeof x.className === 'string' ? x.className : '')).join(' ').replace(/\b(?:radio-)?(?:un|not-?)(?:checked|selected)\b/gi, '');
      if (inp && inp.type === 'radio' ? inp.checked : (inp && inp.getAttribute('aria-checked') === 'true') || /(^|[\s_-])(?:radio-)?(?:checked|selected)\b/.test(cls)) on.push(k);
    }
    o.cur = on.length === 1 ? on[0] : ''; return o;
  }, [P, attr]).catch(() => ({ cur: '', n: 0, dis: [], err: 1 }));
}
const payerState = () => radioState(N.PAYER, 'data-bmdry-fee');
// ═══ (V4.950 · طلب المالك) «تحويل لحظي» / «تحويل عادي» للبنك المحلي ═══ — BM_TF_INSTANT=0 يقفل اللحظي
//  عادي: زي ما هو بالظبط (مختار من البنك، ولو لحظي هو المختار ⇒ وقوف). لحظي: نختاره **ونتأكد من حالة الراديو** · لحظي مش ظاهر/مقفول/ما اتغيّرش ⇒ وقوف قبل «استمر» — عمره ما بيتبدّل لعادي لوحده.
const modeWant = (tx) => (tx && tx.kind === 'ach' && tx.tx_mode === 'instant' ? 'instant' : 'normal');
const dryRv = (tx) => DRY_MODE && tx.kind === 'ach' && (isNew(tx) || modeWant(tx) === 'instant') && env.BM_TF_DRYREVIEW !== '0';   // جاف لحد شاشة المراجعة (من غير تنفيذ)
async function modeCur() { const a = await achMode(); if (a) return a; return (await radioState(N.MODES, 'data-bmdry-mode')).cur; }
async function setMode(at) {
  const s0 = await radioState(N.MODES, 'data-bmdry-mode'), r = { at, was: (await achMode()) || s0.cur, n: s0.n, st: '' };
  (R.dry.mode = R.dry.mode || { want: 'instant', tries: [] }).tries.push(r);
  if (r.was === 'instant') r.st = 'ok';
  else if (s0.dis.includes('instant')) r.st = 'disabled';
  else {
    const l = page.locator('[data-bmdry-mode="instant"]').first();
    if (!(await l.count().catch(() => 0))) r.st = 'not-found';
    for (let i = 0; i < 2 && !r.st; i++) {
      try { await dryClick(l, 'mode'); } catch (e) { if (e instanceof Stop) throw e; }
      for (let w = 0; w < 6; w++) { await sleep(300); if ((await modeCur()) === 'instant') { r.st = 'ok'; r.clicked = i + 1; break; } }
    }
    if (!r.st) r.st = 'not-set';
    if (r.clicked) await ready(netQuiet, oldWait(4000, 500), 500);
  }
  R.dry.mode.st = r.st; return r;
}
// ═══ (V4.950) 📒🏦 «مستفيد جديد» لبنك محلي ═══ — ⚠️ عناصر التاب ده في شاشة البنك المحلي **لسه ما اتسجّلتش**: بندوّر بالمعرّفات المعروفة من شاشة «داخل بنك مصر» ثم بالعناوين.
//  أي خانة ناقصة/مكررة/مش مفهومة ⇒ وقوف + شكل التاب (معرّفات وعناوين من غير قيم) في new_benef.shape عشان نكمّل عليه.
async function newAchShape() {
  return page.evaluate(() => {
    const vis = (e) => !!(e.offsetWidth || e.offsetHeight || e.getClientRects().length), cl = (s) => String(s || '').replace(/\s+/g, ' ').trim().replace(/[\d٠-٩]+/g, '#').slice(0, 40);
    const c = document.querySelector('#btn-details-submit'), root = (c && c.closest('bm-legacy-stepper, lib-transfers, main')) || document.body;
    return [...root.querySelectorAll('input, select, textarea, button, mat-select, ng-select, [role="combobox"], [role="tab"], app-custom-dropdown-menu, [id^="bm-tab"], label')].filter(vis).slice(0, 60).map((e) => ({ tag: e.tagName.toLowerCase(), id: cl(e.id), fc: cl(e.getAttribute('formcontrolname') || e.getAttribute('name')), type: cl(e.getAttribute('type')), t: e.matches('input, textarea, select') ? cl(e.getAttribute('placeholder') || e.getAttribute('aria-label')) : cl(e.innerText), up: cl((e.parentElement && e.parentElement.closest('[id]') || {}).id), ro: e.readOnly || undefined, dis: e.disabled || undefined }));
  }).then((a) => a.map((x) => JSON.parse(scrubOut(JSON.stringify(x))))).catch(() => []);
}
async function newAchMark() {   // data-bmdry-na = acct | name | bank ⇒ عدد كل واحدة + المعروض في البنك
  return page.evaluate(() => {
    const vis = (e) => !!(e.offsetWidth || e.offsetHeight || e.getClientRects().length), out = { acct: 0, name: 0, bank: 0, shown: '', card: '', chg: 0 };
    document.querySelectorAll('[data-bmdry-na]').forEach((e) => e.removeAttribute('data-bmdry-na'));
    const lab = (e) => { const w = e.closest('[id$="-input"], mat-form-field, .form-group, .form-field') || (e.parentElement && e.parentElement.querySelectorAll('input, select, textarea, button').length === 1 ? e.parentElement : null), f = e.id && document.querySelector('label[for="' + CSS.escape(e.id) + '"]'), l = f || (w && w.querySelector('label, mat-label')) || e.closest('label');
      return [e.id, e.getAttribute('formcontrolname'), e.getAttribute('name'), e.getAttribute('placeholder'), e.getAttribute('aria-label'), w && w.id, l && l.innerText].filter(Boolean).join(' '); };
    const skip = (e) => e.closest('bm-legacy-side-panel, header, nav, [id^="bm-tab-header"]') || /^(amount|from-account-list-search-input)$/.test(e.id) || /reason|سبب/i.test(lab(e));
    const inp = [...document.querySelectorAll('input:not([type="radio"]):not([type="checkbox"]):not([type="hidden"])')].filter((e) => vis(e) && !skip(e) && e.getAttribute('role') !== 'combobox');
    const mk = (a, k) => { a.forEach((e) => e.setAttribute('data-bmdry-na', k)); out[k] = a.length; };
    const ac = inp.filter((e) => e.id === 'accountNumber'), nm = inp.filter((e) => e.id === 'beneficiariesName');
    mk(ac.length ? ac : inp.filter((e) => /iban|آيبان|ايبان|account.?num|رقم\s*الحساب/i.test(lab(e))), 'acct');
    mk(nm.length ? nm : inp.filter((e) => !e.hasAttribute('data-bmdry-na') && /beneficiar\w*.?name|payee.?name|اسم\s*(المستفيد|صاحب)/i.test(lab(e)) && !/nick|لقب|مختصر/i.test(lab(e))), 'name');
    let bk = [...document.querySelectorAll('select, mat-select, ng-select, [role="combobox"], app-custom-dropdown-menu, button')].filter((e) => vis(e) && !skip(e) && (e.tagName === 'BUTTON' ? /select\w*-?bank|bank.?(name|list|select)/i.test(e.id) || /^\s*(اختر|اختار|حدد)\s*(اسم\s*)?(ال)?بنك(\s*المستفيد)?\s*$/.test(e.innerText || '') : /bank|البنك|swift/i.test(lab(e))));
    if (!bk.length) { const ac0 = document.querySelector('[data-bmdry-na="acct"]'), t0 = ac0 && ac0.closest('[id^="bm-tab-content-"]');   // (bnk953 · مهمة #629) بعد الاختيار الزرار بيتبدّل بزرار من غير id: button.beneficiaries-acc فيه لوجو + <p>اسم البنك</p> + <div>BIC</div>
      if (t0) bk = [...t0.querySelectorAll('button.beneficiaries-acc, button')].filter((e) => vis(e) && !skip(e) && !e.id && (e.classList.contains('beneficiaries-acc') || (e.querySelector('img') && /بنك|مصرف|\bbank\b/i.test(e.innerText || '')))); }
    bk = bk.filter((e) => !bk.some((o) => o !== e && e.contains(o)));   // الأعمق (الزرار جوه القايمة)
    mk(bk, 'bank'); if (bk.length === 1) { const e = bk[0]; out.shown = String(e.tagName === 'SELECT' ? (e.selectedOptions[0] || {}).text || '' : e.value || e.innerText || ''); }
    const tc = !bk.length && document.querySelector('[data-bmdry-na="acct"]') && document.querySelector('[data-bmdry-na="acct"]').closest('[id^="bm-tab-content-"]');   // (bnk952) الزرار اتبدّل بكارت البنك المختار
    if (tc) { const lf = [...tc.querySelectorAll('*')].filter((e) => vis(e) && !e.closest('[id$="-input"], button') && [...e.childNodes].some((n) => n.nodeType === 3 && n.nodeValue.trim())); out.card = lf.map((e) => e.innerText).join('\n'); out.chg = [...tc.querySelectorAll('button')].filter((e) => vis(e) && /^\s*(تغيير|تعديل)\s*$/.test(e.innerText || '')).length; }
    return out;
  }).catch(() => ({ acct: 0, name: 0, bank: 0, shown: '', err: 1 }));
}
const naLoc = (k) => page.locator('[data-bmdry-na="' + k + '"]').first();
// (bnk952 · مهمة #628) الشكل الحقيقي: زرار trx-btn-selectBeneficiersBank («اختار بنك المستفيد») بيفتح درج · بعد الاختيار الاسم بيظهر على الزرار أو في كارت مكانه
//  ⇒ ok (الاسم المطلوب بالظبط ظاهر) · empty (لسه ما اتختارش) · diff (بنك تاني) · many · none (مفيش اختيار بنك)
function bankState(m, b) {
  const L = (t) => String(t || '').split(/\n+/).map((x) => x.trim()).filter(Boolean), bic = String(b.bic || '').trim();
  const cut = (x) => (bic && x.toUpperCase().endsWith(bic.toUpperCase()) ? x.slice(0, -bic.length).trim() : x);   // «الاسم BIC» في سطر واحد — الكود المطلوب نفسه بس
  const hit = (t) => N.bankSame(t, b) || N.bankSame(cut(String(t || '').replace(/\s+/g, ' ').trim()), b) || L(t).some((x) => N.bankSame(cut(x), b));
  if (m.bank > 1) return 'many';
  if (m.bank === 1) { const t = String(m.shown || '').replace(/\s+/g, ' ').replace(/^[^\p{L}]+|[^\p{L}]+$/gu, ''); return hit(m.shown) ? 'ok' : !t || /^(اختر|اختار|حدد|select|choose)(\s|$)/i.test(t) || /^(اسم\s*)?(ال)?بنك(\s*المستفيد)?$/.test(t) ? 'empty' : 'diff'; }
  return hit(m.card) ? 'ok' : m.chg ? 'diff' : 'none';
}
const NEWBANK_IN = ([W, C, mode]) => {   // عناصر ظهرت بعد فتح القايمة بس (window.__bmV0 = اللي كان ظاهر قبلها) · mode: find ⇒ عدد البنوك المطابقة بالظبط (العلامة data-bmdry-nb) · shape ⇒ الهيكل من غير قيم
  const vis = (e) => { if (!(e.offsetWidth || e.offsetHeight || e.getClientRects().length)) return false; const s = getComputedStyle(e); return s.visibility !== 'hidden' && s.display !== 'none'; };
  const f = (s) => String(s || '').toLowerCase().replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/[^\p{L}\p{N}]+/gu, '');
  const V0 = window.__bmV0 || new WeakSet(), nw = [...document.body.querySelectorAll('*')].filter((e) => !V0.has(e) && !/^(SCRIPT|STYLE|SVG|PATH)$/i.test(e.tagName) && vis(e) && !e.closest('[data-bmdry-na]'));
  const own = (e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.nodeValue.trim()), leaf = nw.filter(own), w = W.map(f).filter((x) => x.length >= 3), c = C.map(f).filter(Boolean);
  const same = (t) => { const x = f(t); return !!x && (w.includes(x) || w.some((n) => c.some((k) => x === n + k || x === k + n) || w.some((n2) => n !== n2 && x === n + n2))); };
  if (mode === 'find') {
    document.querySelectorAll('[data-bmdry-nb]').forEach((e) => e.removeAttribute('data-bmdry-nb'));
    let h = nw.filter((e) => e.tagName !== 'INPUT' && same(e.innerText)); h = h.filter((e) => !h.some((o) => o !== e && e.contains(o)));
    if (h.length > 1) { let p = h[0]; while (p && !h.every((e) => p.contains(e))) p = p.parentElement; let r = f(p && p.innerText); for (const x of [...w, ...c]) r = r.replace(x, ''); if (p && r.length <= 4) h = [h[0]]; }   // العربي والإنجليزي لنفس الصف
    if (h.length === 1) h[0].setAttribute('data-bmdry-nb', '1');
    return { n: h.length, nw: nw.length, txt: leaf.length, q: nw.filter((e) => e.matches('input:not([type="radio"]):not([type="checkbox"])')).length };
  }
  document.querySelectorAll('[data-bmdry-nv],[data-bmdry-nq]').forEach((e) => { e.removeAttribute('data-bmdry-nv'); e.removeAttribute('data-bmdry-nq'); });
  leaf.forEach((e) => { if (!e.closest('button, h1, h2, h3, h4, h5')) e.setAttribute('data-bmdry-nv', '1'); });   // للتغطية في اللقطة
  const q = nw.find((e) => e.matches('input:not([type="radio"]):not([type="checkbox"])')); if (q) q.setAttribute('data-bmdry-nq', '1');
  if (mode === 'mark') return !!q;
  const cl = (s, n) => String(s || '').replace(/\s+/g, ' ').trim().replace(/[\d٠-٩]+/g, '#').slice(0, n || 40), isBank = (t) => /بنك|مصرف|\bbank\b/i.test(t);
  const words = W.join(' ').toLowerCase().split(/[^\p{L}]+/u).map(f).filter((x) => x.length >= 4 && !/^(البنك|بنك|bank|مصر|المصري|egypt)$/.test(x));
  const kinds = new Map();   // نوع العنصر (الوسم + المعرّف + الكلاس) ⇒ عدده
  for (const e of nw) { const par = e.parentElement, k = [e.tagName.toLowerCase(), cl(e.id), cl(e.getAttribute('class'), 60), cl(e.getAttribute('role')), cl(e.getAttribute('type')), par ? par.tagName.toLowerCase() + '#' + cl(par.id) : ''].join('|'), v = kinds.get(k) || { k, n: 0, own: 0, dis: 0 }; v.n++; if (own(e)) v.own++; if (e.disabled || e.getAttribute('aria-disabled') === 'true') v.dis++; kinds.set(k, v); }
  return { nw: nw.length, txt: leaf.length, banks: leaf.filter((e) => isBank(e.innerText || '')).length, kinds: [...kinds.values()].slice(0, 40),
    inp: nw.filter((e) => e.matches('input, select, textarea')).slice(0, 6).map((e) => ({ id: cl(e.id), type: cl(e.type), ph: cl(e.getAttribute('placeholder')), len: String(e.value || '').length })),
    btn: nw.filter((e) => e.matches('button, [role="button"]')).slice(0, 10).map((e) => ({ id: cl(e.id), t: (e.innerText || '').length <= 30 ? cl(e.innerText) : 'len' + e.innerText.length, dis: e.disabled || undefined })),
    near: leaf.map((e) => String(e.innerText || '')).filter((t) => t.length <= 80 && isBank(t) && words.some((x) => f(t).includes(x))).slice(0, 5).map((t) => cl(t, 60)) };   // أسماء بنوك قريبة بس (مش بيانات مستفيد)
};
async function pickNewBank(b, o = {}) {   // اختيار البنك بالاسم **بالظبط** (قايمة البنك هي مصدر الأسماء في البرنامج) ⇒ '' تمام
  const l = naLoc('bank'), W = [b.bank_ar || '', b.bank_en || ''], C = [b.bic || '', String(b.bic || '').replace(/X+$/, ''), String(b.bic || '').slice(0, 4), b.bank_code || ''];
  const run = (m) => page.evaluate(NEWBANK_IN, [W, C, m]).catch(() => null), okNow = async (ms) => { for (let t = 0; ; t += 300) { if (bankState(await newAchMark(), b) === 'ok') return true; if (t >= ms) return false; await sleep(300); } };
  if ((await l.evaluate((e) => e.tagName).catch(() => '')) === 'SELECT') {
    const os = await l.locator('option').evaluateAll((a) => a.map((x) => x.textContent)).catch(() => []), i = os.map((t, k) => (N.bankSame(t, b) ? k : -1)).filter((k) => k >= 0); if (i.length !== 1) return i.length ? 'bank-many' : 'bank-not-listed';
    await l.selectOption({ index: i[0] }); await sleep(600); return (await okNow(2000)) ? '' : 'bank-field';
  }
  for (let w = 0; w < 10 && (await l.isDisabled().catch(() => false)); w++) await sleep(400);
  if (await l.isDisabled().catch(() => false)) return 'bank-disabled';
  await page.evaluate(() => { const s = new WeakSet(); for (const e of document.body.querySelectorAll('*')) if (e.offsetWidth || e.offsetHeight || e.getClientRects().length) { const c = getComputedStyle(e); if (c.visibility !== 'hidden' && c.display !== 'none') s.add(e); } window.__bmV0 = s; }).catch(() => {});
  await dryClick(l, 'new-bank-open'); await ready(netQuiet, oldWait(5000, 0), 300);
  let r = null; for (let w = 0; w < 14; w++) { await sleep(500); r = await run('find'); if (r && (r.n || (r.txt > 3 && w > 4))) break; }
  const rec = o.bank_pick = { open: !!(r && r.nw), search: !!(r && r.q), via: 'list' };
  const fail = async (st) => { const sh = await run('shape'); rec.shape = sh ? JSON.parse(scrubOut(JSON.stringify(sh))) : null; await shot('new-bank-' + (st === 'bank-field' ? 'after' : 'list'), '[data-bmdry-nv]'); if (!(await recPanelClose().catch(() => false)) || (sh && sh.nw)) await page.keyboard.press('Escape').catch(() => {});
    return st === 'bank-not-listed' && !(sh && sh.nw) ? 'bank-no-open' : st === 'bank-not-listed' && sh.banks < 3 ? 'bank-panel' : st; };
  if (r && r.nw && DRY_MODE) { await run('mark'); await shot('new-bank', '[data-bmdry-nv]'); }
  if (r && r.n !== 1 && r.q) {   // بحث: الاسم كامل ⇒ أول كلمتين ⇒ الإنجليزي ⇒ الكود — من غير Enter، والاختيار برضه بالتطابق الكامل
    const two = String(b.bank_ar || '').trim().split(/\s+/).slice(0, 2).join(' ');
    for (const q of [...new Set([b.bank_ar, two, b.bank_en, C[2]].map((x) => String(x || '').trim()).filter(Boolean))]) {
      await run('mark'); const si = page.locator('[data-bmdry-nq="1"]').first(); if (!(await si.isEditable().catch(() => false))) break;
      const type = async (v) => { await si.click({ timeout: 3000 }).catch(() => {}); await si.fill('').catch(() => {}); if (v) await si.pressSequentially(v, { delay: 30 }).catch(() => {}); await si.evaluate((e) => e.dispatchEvent(new Event('change', { bubbles: true }))).catch(() => {}); await ready(netQuiet, oldWait(4000, 900), 900); };
      await type(q); r = await run('find'); rec.via = 'search'; if (r && r.n === 1) break;
      await type('');   // نرجّع القايمة كاملة
    }
    if (!r || r.n !== 1) r = await run('find');
  }
  if (!r || r.n !== 1) return fail(r && r.n > 1 ? 'bank-many' : 'bank-not-listed');
  const it = page.locator('[data-bmdry-nb="1"]').first();
  await dryClick(it, 'new-bank-pick'); await ready(netQuiet, oldWait(4000, 0), 300);
  if (await okNow(3500)) return '';
  if (await it.isVisible().catch(() => false)) {   // القايمة لسه مفتوحة ⇒ صف البنك نفسه مرة واحدة (أعلى أب نصه نص البنك ده بس)
    const up = await it.evaluate((e) => { const t = (x) => String(x.innerText || '').replace(/\s+/g, ' ').trim(), n = t(e).length; let c = e; for (let p = e.parentElement, k = 0; p && k < 5 && t(p).length <= n + 60 && !p.querySelector('input:not([type="radio"]):not([type="checkbox"])') && p.parentElement && p.parentElement.children.length >= 1; p = p.parentElement, k++) { c = p; if (p.parentElement.children.length > 2) break; } if (c === e) return false; c.setAttribute('data-bmdry-nbc', '1'); return true; }).catch(() => false);
    if (up) { rec.via += '+row'; await dryClick(page.locator('[data-bmdry-nbc="1"]').first(), 'new-bank-row'); if (await okNow(3000)) return ''; }
  }
  return fail('bank-field');
}
async function newAchCheck(tx) {
  const b = tx.benef, m = await newAchMark(), nz = (x) => String(x || '').replace(/\s+/g, ' ').trim().toLowerCase();
  const val = async (k) => (m[k] === 1 ? naLoc(k).inputValue().catch(() => '') : '');
  const bad = async (k) => (m[k] !== 1 ? true : naLoc(k).evaluate((e) => /\bng-invalid\b/.test(e.className) || e.getAttribute('aria-invalid') === 'true').catch(() => true));
  const r = { acct: N.cleanAcct(await val('acct')) === N.cleanAcct(b.acct), name: nz(await val('name')) === nz(b.name), acct_err: await bad('acct'), name_err: await bad('name'), bank: bankState(m, b) };
  const iban = /^EG/.test(N.cleanAcct(b.acct));
  r.why = !r.acct ? 'acct-field' : r.acct_err ? 'acct-rejected' : !r.name ? 'name-field' : r.name_err ? 'name-rejected' : /^(diff|many|empty)$/.test(r.bank) ? 'bank-field' : r.bank === 'none' && !iban ? 'no-bank' : '';   // الآيبان فيه كود البنك · رقم الحساب العادي لازم معاه بنك مختار
  return r;
}
async function fillNewAch(tx, o) {
  const b = tx.benef, fin = async (st) => { o.st = st; if (st !== 'ok') o.shape = await newAchShape(); return o; };
  let m = await newAchMark(); for (let w = 0; w < 12 && !m.acct; w++) { await sleep(400); m = await newAchMark(); if (m.bank && w > 5) break; }
  o.found = { acct: m.acct, name: m.name, bank: m.bank };
  const b0 = blockedN();
  const put = async (k, v, d) => { const l = naLoc(k); if (!(await l.isEditable().catch(() => false))) return false; await l.focus(); await l.fill(''); await l.pressSequentially(v, { delay: d }); await page.keyboard.press('Tab'); await ready(netQuiet, oldWait(6000, 700), 700); return true; };
  const want = N.cleanAcct(b.acct), acctNow = async () => N.cleanAcct(await naLoc('acct').inputValue().catch(() => '')), iban = /^EG/.test(want);
  try {   // (bnk952) الحساب الأول (كارت البنك ممكن يفضل مقفول لحد ما يتكتب، والآيبان ممكن يحدد البنك لوحده) — ولو خانة الحساب هي المقفولة ⇒ البنك الأول
    if (m.bank > 1) return fin('bank-many');
    let picked = false; const pick = async () => { picked = true; return pickNewBank(b, o); };
    if (m.acct === 1 && m.bank === 1 && !(await naLoc('acct').isEditable().catch(() => false)) && bankState(m, b) === 'empty') { const w = await pick(); if (w) return fin(w); m = await newAchMark(); }
    if (m.acct !== 1) return fin(m.acct ? 'acct-many' : 'no-field');
    if (!(await put('acct', want, 45))) return fin('acct-locked');
    if (blockedN() > b0) return fin('acct-check-blocked');
    m = await newAchMark(); for (let w = 0; w < 8 && !m.name; w++) { await sleep(400); m = await newAchMark(); }
    for (let w = 0; w < (iban ? 10 : 3) && /^(empty|none)$/.test(bankState(m, b)); w++) { await sleep(400); m = await newAchMark(); }   // مهلة للتحديد التلقائي
    o.found = { acct: m.acct, name: m.name, bank: m.bank }; let bs = bankState(m, b); o.bank_auto = picked ? undefined : bs;
    if (bs === 'many') return fin('bank-many');
    if (bs === 'diff') return fin(picked ? 'bank-field' : 'bank-auto-diff');   // البنك اتحدد لوحده لبنك غير المطلوب ⇒ وقوف (مش تغيير)
    if (bs === 'empty') { const w = await pick(); if (w) return fin(w);
      if ((await acctNow()) !== want) { o.acct_again = 1; m = await newAchMark(); if (m.acct !== 1 || !(await put('acct', want, 45))) return fin('acct-locked'); }   // اختيار البنك مسح الحساب ⇒ مرة واحدة كمان
      m = await newAchMark(); bs = bankState(m, b); if (bs !== 'ok') return fin('bank-field'); }
    if (bs === 'none' && !iban) return fin('no-bank');
    if (blockedN() > b0) return fin('acct-check-blocked');
    if (m.name !== 1) return fin(m.name ? 'name-many' : 'no-name');
    if (!(await put('name', String(b.name || '').replace(/\s+/g, ' ').trim(), 30))) return fin('name-locked');
  } catch (e) { if (e instanceof Stop) throw e; return fin('type-err'); }
  const c = await newBenefCheck(tx); o.chk = c; return fin(c.why || 'ok');
}
// كل الفحوص اللي لازم تعدّي قبل ضغطة «استمر» مباشرة (التقديم الحقيقي + الجاف لحد المراجعة) ⇒ '' تمام
async function preContinue(tx, at) {
  if (isNew(tx)) { const c = await newBenefCheck(tx); if (c.why) return 'benef-new-' + c.why; }   // (943) آخر فحص قبل الضغطة
  if (tx.kind === 'ach') {
    const want = modeWant(tx), md = want === 'instant' ? await modeCur() : await achMode(); if (R.tx) R.tx.ach_mode = md || 'unread';
    if (want === 'normal' && md === 'instant') return 'ach-instant';   // (ach949)
    if (want === 'instant' && md !== 'instant') return md ? 'mode-changed' : 'mode-unread';   // (V4.950)
    const p = await payerState(); if (p.cur && p.cur !== feeWant(tx)) return 'fee-by-changed'; if (!p.cur && feeWant(tx) !== 'us') return 'fee-by-unread'; }   // (V4.949) من يدفع العمولة
  const sc = await senderCheck(tx, at); return sc.bad ? 'account-changed:' + sc.bad : '';
}
// (bnk954) المراجعة ظهرت ⇒ نستنى النص يثبت (والمبلغ يبان) قبل القراية — الفحص نفسه زي ما هو
const rvSettle = (tx) => (FAST ? ready(calm(async () => amtIn(await pageText(), tx.amount)), oldWait(0, 1000)) : null);
// 🧪 (V4.950) الجاف لحد المراجعة: ضغطة «استمر» **واحدة** (حارس الصفحة بيفتح لها هي بس) ⇒ قراية المراجعة ومطابقتها ⇒ وقوف. «تنفيذ التحويل» لسه ممنوع في الصفحة والشبكة (أي كتابة بتتمنع وبتتسجّل).
async function dryReview(tx) {
  const o = { st: '' }; R.dry.review = o; curPage = 'dry-review';
  const w0 = await preContinue(tx, 'dry-review'); if (w0) { o.st = w0; return o; }
  await page.evaluate(() => { const a = document.activeElement; if (a && a !== document.body && a.blur) a.blur(); }).catch(() => {}); await sleep(600);
  let b = await findRec(REC.cont, D.DRY_CONTINUE); if (!b || b.bad) b = await findExact(D.DRY_CONTINUE);
  if (!b || b.dis) { o.st = b ? 'continue-disabled' : 'continue-not-found'; return o; }
  const loc = page.locator('[data-bmdry-b="1"]').first(), txt = String(await loc.innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
  if (!D.allowedText(txt, D.DRY_CONTINUE)) { o.st = 'continue-text'; return o; }
  const u0 = await page.evaluate(() => location.pathname + location.hash).catch(() => ''), n0 = API_SEQ.length;
  await page.evaluate(() => { window.__bmdryCont = 1; });
  try { await loc.click({ timeout: 8000 }); } catch (e) { if (e instanceof Stop) throw e; o.st = 'continue-click-fail'; return o; } finally { await page.evaluate(() => { window.__bmdryCont = 0; }).catch(() => {}); }
  R.dry.allowed_clicks.push('continue'); let cf = null;
  cf = await until(async () => (REC_ON && (await vis(REC.confirm))) || (await findExact(SUB_CONFIRM)), 30, 500);
  if (cf) await rvSettle(tx);
  await shot('review'); o.blocked = [...NET.values()].filter((x) => x.blocked && x.at === 'dry-review').map((x) => x.m + ' ' + x.p).slice(0, 5);
  if (!cf) { o.after = await afterContinue(u0, n0);
    o.st = o.blocked.length ? 'write-blocked' : 'not-found'; return o; }
  const { shown, ...rv } = await readReview(tx); o.rv = rv; o.st = rv.ok ? 'ok' : 'mismatch:' + rvWhy(rv); return o;
}
async function setPayer(tx) {
  const want = feeWant(tx), s0 = await payerState(), r = { want, was: s0.cur, n: s0.n, st: '' };
  if (s0.cur === want) { r.st = 'ok'; return r; }
  if (!s0.n) { r.st = want === 'us' ? 'default' : 'not-found'; return r; }
  if (env.BM_TF_FEEBY === '0') { r.st = want === 'us' && !s0.cur ? 'default' : 'off'; return r; }
  const l = page.locator('[data-bmdry-fee="' + want + '"]').first();
  if (!(await l.count().catch(() => 0))) { r.st = 'not-found'; return r; }
  for (let i = 0; i < 2 && !r.st; i++) {
    try { await dryClick(l, 'fee-by'); } catch (e) { if (e instanceof Stop) throw e; }
    for (let w = 0; w < 6; w++) { await sleep(300); if ((await payerState()).cur === want) { r.st = 'ok'; r.clicked = i + 1; break; } }
  }
  if (!r.st) r.st = want === 'us' && !s0.cur ? 'default' : 'not-set';
  await ready(netQuiet, oldWait(4000, 500), 500);   // البنك بيعيد حساب العمولة
  return r;
}
async function dryRun(tx, base) {
  const st = (s, v, x) => { R.dry.steps.push({ s, st: v, ...(x || {}) }); log('dry ' + s + ' ' + v); };
  await page.evaluate(() => { try { sessionStorage.setItem('__bmdry', '1'); } catch (e) { /* */ } }).catch(() => {});   // تسليح حارس الصفحة
  NET_ON = true;
  await shotStep('home');
  curPage = 'dry-nav';
  const cs0 = await openForm(tx.kind, base);
  if (!cs0) { st('open', 'not-found'); await shot('no-form'); return false; }
  st('open', 'ok', { nav: R.dry.nav });
  curPage = 'dry-form'; mark('screen');
  await shotStep('form');
  if (modeWant(tx) === 'instant') await setMode('form');   // (V4.950) قبل أي تعبئة (تغيير النوع ممكن يفضّي الخانات)
  const tail = (s) => String(s || '').replace(/\D/g, '').slice(-4);
  const find = (cs, rx, sel) => cs.find((c) => (sel ? isSel(c) : !isSel(c)) && rx.test(c.lab));
  // ① الحساب المحوّل منه
  let cs = await controls();
  const ca = find(cs, /من\s*حساب|حساب\s*(الخصم|المحول\s*منه|المحوّل\s*منه)|from\s*account|debit|fromAccount|source/i, true);
  if (ca) { const r = await pickIn(ca, [[tail(tx.from), 3]], 'account'); st('account', r.st, { n: r.n, how: r.how }); }
  else {
    const r = await pickAccountV2(tx); st('account', r.st, { n: r.n, how: r.via, by: r.how, searched: r.searched || undefined, shown: r.st === 'ok' ? await pageHas([tail(tx.from)]) : undefined });   // (929) زرار القايمة
    if (r.st !== 'ok' && r.via === 'picker') {   // (929b) مالقاش الحساب ⇒ الدرج اتقفل + الكروت اتسجّلت ⇒ وقوف نضيف (من غير ما نكمّل على صفحة متغطّية)
      await shot('account');
      R.dry.form = await page.evaluate(D.readFormShape).catch(() => null);
      st('stop', 'account-' + r.st); R.dry.halt = 'account-' + r.st;
      R.dry.page_blocked = await page.evaluate(() => window.__bmdryBlocked || 0).catch(() => -1);
      return true;
    }
  }
  await shotStep('account');
  // ② المستفيد (اللقب/الاسم/آخر 4) — بعد اختيار الحساب الخانات ممكن تتغيّر ⇒ نقرا تاني
  cs = await controls();
  const cb = find(cs, /مستفيد|المستفيد|إلى|الى\s*حساب|to\s*account|toAccount|beneficiar|credit|payee/i, true);
  if (isNew(tx)) {   // (943) 📒 مش متسجّل في البنك
    const r = await fillNewBenef(tx); st('benef', r.st === 'ok' ? 'ok' : 'new-' + r.st, { how: 'new' });
    if (r.st !== 'ok') { await shot('benef'); R.dry.form = await page.evaluate(D.readFormShape).catch(() => null); st('stop', 'benef-new-' + r.st); R.dry.halt = 'benef-new-' + r.st; return true; }
    const sc = await senderCheck(tx, 'new-benef'); if (sc.bad) { await shot('benef'); st('stop', 'account-changed'); R.dry.halt = 'account-changed:' + sc.bad; return true; }   // التاب رجّع حساب الخصم لحساب تاني؟
  }
  else if (cb) { const b = tx.benef || {}; const r = await pickIn(cb, [[b.nick, 2], [b.name, 2], [tail(b.acct), 3]], 'benef'); st('benef', r.st, { n: r.n, how: r.how }); }
  else {
    const r = await pickBenefV2(tx); st('benef', r.st, { n: r.n, how: r.via, search: r.search });   // (929) المستفيدين المسجلين ⇒ بحث ⇒ اختار
    if (r.st !== 'ok' && r.via === 'picker') {   // (932) المستفيد ما اتثبّتش ⇒ وقوف نضيف قبل المبلغ و«استمر»
      await shot('benef');
      R.dry.form = await page.evaluate(D.readFormShape).catch(() => null); R.dry.pre = { errors: await formErrors(), backdrop: await backdropOpen() };
      st('stop', 'benef-' + r.st); R.dry.halt = 'benef-' + r.st;
      return true;
    }
  }
  await shotStep('benef');
  // ③ المبلغ + ④ الوصف
  cs = await controls();
  const cm = find(cs, /amount|مبلغ/i, false);
  const amL = REC_ON ? ((await vis(REC.details + ' ' + REC.amount)) || (await vis(REC.amount))) : null;   // (936) التسجيل: ضغطة على «المبلغ» ⇒ #amount
  if (!cm && !amL) st('amount', 'not-found');
  else {
    if (amL) { const lb = await vis(REC.amountLbl); if (lb) { try { await dryClick(lb, 'amount-label'); } catch (e) { if (e instanceof Stop) throw e; } } }
    const a = await writeAmount(amL || ctl(cm), tx.amount); R.dry.amount = { how: a.how, ok: a.ok, len: a.len, match: a.match, ng: a.ng || undefined, err: a.err, rec: amL ? 1 : undefined }; st('amount', a.ok ? 'ok' : 'not-verified');
  }   // (934) ok بعد التأكيد من الصفحة بس
  const RRX = /reason|purpose|desc|narrat|remark|comment|note|detail|memo|سبب|غرض|الغرض|وصف|بيان|ملاحظ|تفاصيل/i;
  const cr = cs.find((c) => RRX.test(c.lab) && !(c === cm) && !/(^|\s)amount(\s|$)/i.test(c.lab));
  const rsn = String(tx.reason || '').trim();
  // (929 · المالك) داخل بنك مصر: السبب اختياري ⇒ من الطلب أو يتساب فاضي · المحلي (ACH): إجباري بشروط ⇒ نقرا الشروط من الصفحة (من غير POST) ونختار لو مطابق
  const rL = REC_ON && tx.kind === 'ibm' && rsn ? await vis(REC.reason + ' input, ' + REC.reason + ' textarea, input' + REC.reason + ', textarea' + REC.reason) : null;   // (936) #trx-reason-input (اختياري)
  if (rL && !(cr && cm && cr.i === cm.i)) { await rL.fill('').catch(() => {}); await rL.pressSequentially(rsn, { delay: 30 }).catch(() => {}); await rL.blur().catch(() => {}); await sleep(400); st('reason', (await rL.inputValue().catch(() => '')) ? 'ok' : 'skipped-optional', { rec: 1 }); }
  else if (!cr) st('reason', tx.kind === 'ibm' && !rsn ? 'skipped-optional' : 'not-found');
  else if (tx.kind === 'ibm') { if (!rsn) st('reason', 'skipped-optional'); else if (isSel(cr)) { const r = await pickIn(cr, [[rsn, 3]], 'reason'); st('reason', r.st === 'ok' ? 'ok' : 'skipped-optional'); } else { await fillIn(cr, rsn); st('reason', 'ok'); } }
  else {
    const rr = await reasonRules(cr); R.dry.reason_rules = rr;
    const v = reasonFits(rsn, rr);
    if (!v.ok) st('reason', 'needs-input', { why: v.why });
    else if (rr.kind === 'list') { const r = await pickIn(cr, [[v.val, 5]], 'reason'); st('reason', r.st === 'ok' ? 'ok' : 'needs-input', r.st === 'ok' ? { from: 'list' } : { why: 'pick-' + r.st }); }
    else { await fillIn(cr, v.val); st('reason', 'ok', { from: 'text' }); }
  }
  await ready(calm(), oldWait(0, 1500), 400);
  // (932) قبل «استمر»: مفيش درج مفتوح ومفيش أخطاء في الفورم (والوصف لو البنك طالبه)
  // (934) المبلغ لسه مكتوب؟ (ممكن يتمسح بعد اختيار المستفيد/الحساب) ⇒ كتابة تانية مرة واحدة
  if (cm) { if (!(await page.locator('[data-bmdry-amt="1"]').count().catch(() => 0))) await page.locator('input[formcontrolname="amount"], input#amount').filter({ visible: true }).first().evaluate((e) => e.setAttribute('data-bmdry-amt', '1')).catch(() => {});
    const a0 = await amountCheck(tx.amount); if (!a0.ok) { let al = page.locator('[data-bmdry-amt="1"]').first(); if (!(await al.count().catch(() => 0))) al = page.locator('input[formcontrolname="amount"], input#amount').filter({ visible: true }).first(); const a = await writeAmount(al, tx.amount); R.dry.amount_reset = true; R.dry.amount_re = { how: a.how, ok: a.ok, len: a.len, match: a.match, was_len: a0.len }; st('amount', a.ok ? 'ok' : 'not-verified', { re: true }); } }
  R.dry.pre = await formReadyCheck(tx, RRX);
  if (R.dry.pre.reason_forced) st('reason', 'ok', { from: 'bank-required' });
  if (modeWant(tx) === 'instant') {   // (V4.950) لازم اللحظي يكون هو المختار فعلاً
    const f = await setMode('filled'); st('mode', f.st); if (f.clicked) R.dry.pre = await formReadyCheck(tx, RRX);
    if (f.st !== 'ok') { await shot('filled'); st('stop', 'mode-' + f.st); R.dry.halt = 'mode-' + f.st; return true; }
  }
  if (tx.kind === 'ach') {   // (V4.949 · طلب المالك) من سيدفع العمولة
    const f = await setPayer(tx); R.dry.fee_by = f; st('fee-by', f.st);
    if (!['ok', 'default'].includes(f.st)) { await shot('filled'); st('stop', 'fee-by-' + f.st); R.dry.halt = 'fee-by-' + f.st; return true; }
  }
  FORM_NOTE = ((await pageText()).match(/سيتم\s+تنفيذ\s+التحويلات\s[^\n]{0,80}يوم\s+العمل\s+التالي/) || [''])[0].replace(/\s+/g, ' ');
  await shot('filled');
  R.dry.form = await page.evaluate(D.readFormShape).catch(() => null);
  if (!R.dry.pre.ok) { st('stop', 'form-not-ready'); R.dry.halt = 'form-not-ready'; return true; }
  if (isNew(tx)) { const c = await newBenefCheck(tx); R.dry.new_benef.chk2 = c; if (c.why) { st('stop', 'benef-new-' + c.why); R.dry.halt = 'benef-new-' + c.why; return true; } }   // (943) لسه زي ما كتبناهم؟
  { const sc = await senderCheck(tx, 'filled'); if (sc.bad) { st('stop', 'account-changed'); R.dry.halt = 'account-changed:' + sc.bad; return true; } }
  { const c = await findExact(D.DRY_CONTINUE); R.dry.continue = c ? { found: true, enabled: !c.dis, type: c.type || undefined } : { found: false }; }   // (929) «استمر» بنقرا حالته بس
  if (R.dry.form) R.dry.deny_buttons = R.dry.form.buttons.filter((b) => D.clickDenied(b.t + ' ' + b.type).deny).map((b) => b.t).slice(0, 10);
  if (dryRv(tx)) { const v = await dryReview(tx); st('review', v.st === 'ok' ? 'ok' : v.st); if (v.st !== 'ok') { const h = /^(mismatch|not-found|write-blocked)/.test(v.st) ? 'review-' + v.st : v.st; st('stop', h); R.dry.halt = h; return true; } }   // (V4.950)
  // ⛔ هنا التجربة بتقف: مفيش ضغطة على «التالي/تأكيد/إرسال/طلب رمز» ولا أي طلب كتابة
  st('stop', 'before-confirm');
  if (SELFTEST && DRY_MODE) await drySelfTest(tx);
  if (!(FAST && R.dry.sub)) await sleep(1200);   // الجاف بس: كتابات متأخرة من الصفحة
  R.dry.page_blocked = await page.evaluate(() => window.__bmdryBlocked || 0).catch(() => -1);
  return true;
}
// ===== (930 · bmsub) 🚀 التقديم من الشاشة (موافقة المالك: «موافق على بناء التقديم من الشاشة») =====
//  نفس خطوات التجربة الجافة (الحساب/المستفيد/المبلغ/الوصف) ⇒ «استمر» (مرة) ⇒ قراءة شاشة المراجعة ومطابقتها بالمسودة (أي اختلاف ⇒ رجوع من غير تأكيد)
//   ⇒ «تأكيد» (مرة · قايمة نصوص مظبوطة) ⇒ خانة الرمز ظهرت ⇒ otp_wait ⇒ الرمز من تطبيق التوكين (bm_otp_take — بيتمسح فوراً) ⇒ كتابته ⇒ ضغطة تأكيد أخيرة (مرة)
//   ⇒ النتيجة (مرجع/«في انتظار موافقة الأدمن») ⇒ submitted | failed | unknown ⇒ خروج.
//  الحارس بالمراحل: fill = زي الجاف (مفيش كتابة) · continue ≤4 كتابات · confirm ≤3 · final = **كتابة واحدة بس** · بعدها مفيش أي كتابة
//   (أي مرحلة: مفيش طلب «إعادة إرسال/SMS») · شكل كل كتابة (المسار المخفي + أسماء الحقول/الرؤوس، من غير قيم) في report.tx.writes
const SUB = { on: false, stage: 'fill', writes: [], final: null, clicks: {} };
const SUB_CONFIRM = ['تأكيد', 'تأكيد التحويل', 'تأكيد العملية', 'تأكيد الطلب', 'تنفيذ', 'تنفيذ التحويل', 'Confirm', 'Submit'];
const SUB_FINAL = [...SUB_CONFIRM, 'تحقق', 'متابعة', 'إرسال', 'ارسال', 'Verify'];
const SUB_BACK = ['رجوع', 'الرجوع', 'إلغاء', 'الغاء', 'إلغاء العملية', 'تعديل', 'Back', 'Cancel'];
const SUB_MAX = { continue: 4, confirm: 3, final: 1 };
const SUB_NEVER = /(^|[/_.-])(resend|re-send|send-?(code|otp|sms)|sms)([/_.?-]|$)|beneficiar[\w-]*\/(add|create|new)/i;
const SUB_DENY_CLICK = /مستفيد\s*جديد|(إضافة|اضافة|أضف|اضف)\s*مستفيد|new[\s_-]*benef|add[\s_-]*benef|resend|إعادة\s*(إرسال|ارسال)|اعادة\s*(إرسال|ارسال)/i;
const OTP_SEL = 'input[autocomplete="one-time-code"], input[name*="otp" i], input[id*="otp" i], input[formcontrolname*="otp" i], input[placeholder*="otp" i], input[placeholder*="رمز"], input[aria-label*="رمز"], input[aria-label*="otp" i], input[formcontrolname*="token" i], input[name*="token" i]';
const REF_RX = /(رقم\s*المرجع|الرقم\s*المرجعي|المرجع|رقم\s*العملية|رقم\s*الطلب|reference(\s*(no|number))?|ref\.?)\s*[:#\-]?\s*([A-Za-z0-9][A-Za-z0-9\-_.]{3,39})/i;
const PEND_RX = /في\s*انتظار|بانتظار|قيد\s*(الموافقة|المراجعة)|pending|تم\s*(إرسال|ارسال|تقديم|تسجيل)|بنجاح/i;
function subGuard(rq, m, u) {   // كتابة لنفس الموقع (غير الدخول/الخروج) في وضع التقديم ⇒ true = عدّيها
  let p = ''; try { p = new URL(u).pathname; } catch { /* */ }
  const lim = SUB_MAX[SUB.stage] || 0, n = SUB.writes.filter((w) => w.stage === SUB.stage && w.ok).length;
  let ok = lim > 0 && n < lim && /\/api\//.test(p) && !SUB_NEVER.test(p), why = '';
  // (V4.948 · ach949) بنك محلي: مسار التقديم لسه ما اتسجّلش ⇒ شكل كل كتابة بيتفحص (تقديم بدري/من غير رمز/بمبلغ أو حساب تاني ⇒ منع من غير ما يستهلك المرة الوحيدة)
  if (ok && TF_KIND === 'ach') { const h = rq.headers(), a = N.achWrite({ stage: SUB.stage, method: m, path: p, otp: h.otp || h['x-otp'], body: rq.postData(), amount: TF_TX && TF_TX.amount, acct: TF_TX && TF_TX.benef && TF_TX.benef.acct, from: TF_TX && TF_TX.from, feeBy: TF_TX && feeWant(TF_TX), mode: env.BM_TF_INSTANT === '0' ? '' : modeWant(TF_TX), bic: isNew(TF_TX) ? String(TF_TX.benef.bic || '-') : '' }); if (!a.ok) { ok = false; why = a.why; R.tx.ach_block = a.why; } }
  let body = null; try { body = D.bodyShape(rq.postData() || '', rq.headers()['content-type']); } catch { /* */ }
  const rec = { stage: SUB.stage, m, p: D.maskedPath(u), body, hdr: Object.keys(rq.headers()).filter((k) => L.safeKey(k) && !/^(cookie|authorization|user-agent|accept|accept-language|content-length|referer|origin|sec-)/i.test(k)).slice(0, 20), ok, ...(why ? { why } : {}) };
  if (SUB.writes.length < 24) SUB.writes.push(rec);
  if (ok && SUB.stage === 'final') { SUB.final = { rq, rec }; SUB.stage = 'done'; }   // كتابة واحدة بس في المرحلة الأخيرة ⇒ بعدها مفيش
  return ok;
}
// (936) الزرار بالمعرّف من التسجيل (أول اختيار): لازم يكون ظاهر + نصّه من نفس قايمة السماح (بالظبط، أو بيحتوي عبارة من القايمة ≥ كلمتين لو فيه أيقونة/نص زيادة)
//  ⇒ نفس العلامة data-bmdry-b بتاعة findExact (وبعدها نفس الحارس SUB_DENY_CLICK ونفس «مرة واحدة»)
async function findRec(sel, list) {
  if (!REC_ON || !sel) return null;
  return page.evaluate(([S, L]) => {
    const nT = (t) => String(t || '').replace(/[\u200f\u200e]/g, '').replace(/\s+/g, ' ').trim(), want = L.map(nT);
    const vis = (e) => !!(e.offsetWidth || e.offsetHeight || e.getClientRects().length);
    const e = [...document.querySelectorAll(S)].find(vis); if (!e) return null;
    const c = e.closest('button, a, [role="button"]') || e, t = nT(c.innerText);
    const exact = want.includes(t), part = !exact && want.some((w) => w.includes(' ') && t.includes(w) && t.length <= w.length + 30);
    if (!exact && !part) return { bad: t.replace(/\d+/g, '#').slice(0, 30) };
    document.querySelectorAll('[data-bmdry-b]').forEach((x) => x.removeAttribute('data-bmdry-b'));
    c.setAttribute('data-bmdry-b', '1');
    // (939ج · #573) «مقفول» = خاصية disabled أو aria-disabled بس؛ كلاس فيه كلمة disabled ما بيمنعش الضغط — بيتسجّل للتشخيص
    const hard = !!(c.disabled || c.getAttribute('aria-disabled') === 'true'), dcls = /\bdisabled\b/.test(c.className || '');
    return { dis: hard, dis_cls: dcls, cls: String(c.className || '').replace(/\d+/g, '#').slice(0, 80), tag: c.tagName.toLowerCase(), type: c.getAttribute('type') || '', rec: exact ? 'exact' : 'part' };
  }, [sel, list]).catch(() => null);
}
async function subClick(list, why, recSel) {
  if (SUB.clicks[why]) throw new Stop('guard', 'sub-click-twice:' + why);
  let b = await findRec(recSel, list);
  if (b && b.bad) { (R.tx.rec_text = R.tx.rec_text || {})[why] = b.bad; b = null; }   // النص مش من القايمة ⇒ الطريقة القديمة (بالنص بالظبط)
  if (b) (R.tx.rec_btn = R.tx.rec_btn || {})[why] = b.rec;
  if (!b) b = await findExact(list);
  if (!b) return { st: 'not-found' };
  if (b.dis) { (R.tx.btn_dis = R.tx.btn_dis || {})[why] = { tag: b.tag, type: b.type, cls: b.cls }; return { st: 'disabled' }; }
  if (b.dis_cls) (R.tx.btn_cls = R.tx.btn_cls || {})[why] = b.cls;   // (939ج) كلاس disabled بس ⇒ بنكمّل ونسجّل
  const loc = page.locator('[data-bmdry-b="1"]').first();
  const info = await loc.evaluate(D.elemInfo).catch(() => null);
  if (SUB_DENY_CLICK.test(JSON.stringify(info || ''))) { R.tx.refused = why; throw new DryRefuse(why, 'sub-deny'); }
  SUB.clicks[why] = 1;
  // (931 · #522) «استمر» ما اتداسش (click-fail) ⇒ تشخيص الزرار (النص/مقفول/pointer-events/مكانه/مين فوقه) + حلول آمنة:
  //  حاجة تانية فوقه (درج/خلفية ⇒ Escape ثم ضغطة · ودجت/شريط ثابت ⇒ Enter على الزرار نفسه) — بس لو الزرار نفسه شغّال (مش مقفول بأي شكل)
  await loc.scrollIntoViewIfNeeded({ timeout: 3000 }).catch(() => {});
  const dg0 = await loc.evaluate(BTN_DIAG).catch(() => null);
  let err = '';
  try { await loc.click({ timeout: 8000 }); R.tx.clicks = { ...(R.tx.clicks || {}), [why]: 'click' }; return { st: 'ok' }; }
  catch (e) { if (e instanceof Stop) throw e; err = safeErr(e).split('\n')[0].replace(/\d{4,}/g, '#').slice(0, 160); }
  const dg = await loc.evaluate(BTN_DIAG).catch(() => null);
  const diag = { before: dg0, after: dg, err, drawer_stuck: R.dry && R.dry.drawer_stuck || 0 };
  R.tx.click_diag = { ...(R.tx.click_diag || {}), [why]: diag };
  const live = dg && dg.btn && !dg.dis && dg.aria_dis !== 'true' && !dg.cls.length && dg.pe !== 'none' && dg.vis !== 'hidden' && Number(dg.op) > 0.3;
  if (!live || !dg.covered) { log('sub click-fail ' + why + ' (' + (live ? 'not-covered' : 'button-not-live') + ')'); return { st: 'click-fail' }; }
  if (dg.cover_ovl) {   // درج/خلفية فاضلة ⇒ Escape ⇒ ضغطة عادية تاني
    await page.keyboard.press('Escape').catch(() => {}); await sleep(800);
    try { await loc.click({ timeout: 5000 }); diag.fix = 'escape+click'; R.tx.clicks = { ...(R.tx.clicks || {}), [why]: 'escape+click' }; return { st: 'ok' }; } catch (e) { if (e instanceof Stop) throw e; }
    const dg2 = await loc.evaluate(BTN_DIAG).catch(() => null); diag.after2 = dg2;
    if (!dg2 || !dg2.covered) { diag.fix = 'none'; return { st: 'click-fail' }; }
  }
  // حاجة ثابتة فوق الزرار (ودجت/شريط) ⇒ التركيز على الزرار نفسه + Enter (نفس اللي المستخدم بيعمله بالكيبورد — الزرار المقفول ما بياخدش تركيز)
  try {
    await loc.focus({ timeout: 3000 });
    const foc = await loc.evaluate((el) => document.activeElement === el).catch(() => false);
    if (!foc) { diag.fix = 'no-focus'; return { st: 'click-fail' }; }
    await page.keyboard.press('Enter');
    diag.fix = 'enter'; R.tx.clicks = { ...(R.tx.clicks || {}), [why]: 'enter' }; log('sub ' + why + ' via Enter (covered by ' + dg.top + ')');
    return { st: 'ok' };
  } catch (e) { if (e instanceof Stop) throw e; diag.fix = 'enter-err'; return { st: 'click-fail' }; }
}
// تشخيص زرار (من غير قيم): الوسم/النص (≤30)/disabled/aria/كلاسات «مقفول»/pointer-events/الشفافية/المكان/مين فوق نصّه
const BTN_DIAG = (el) => {
  const r = el.getBoundingClientRect(), cs = getComputedStyle(el), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  const top = (cx >= 0 && cy >= 0 && cx <= innerWidth && cy <= innerHeight) ? document.elementFromPoint(cx, cy) : null;
  const d = (e) => e ? (e.tagName.toLowerCase() + (e.id ? '#' + String(e.id).slice(0, 30) : '') + (typeof e.className === 'string' && e.className.trim() ? '.' + e.className.trim().split(/\s+/).slice(0, 3).join('.') : '')).replace(/\d{4,}/g, '#').slice(0, 80) : '';
  const vis = (e) => !!(e.offsetWidth || e.offsetHeight || e.getClientRects().length);
  const nT = (t) => String(t || '').replace(/[\u200f\u200e]/g, '').replace(/\s+/g, ' ').trim(), me = nT(el.innerText);
  return { tag: el.tagName.toLowerCase(), btn: el.tagName === 'BUTTON' || el.getAttribute('role') === 'button' || (el.tagName === 'INPUT' && /button|submit/i.test(el.type)), text: me.slice(0, 30),
    dis: !!el.disabled, aria_dis: el.getAttribute('aria-disabled'), cls: (typeof el.className === 'string' ? el.className : '').split(/\s+/).filter((c) => /disab|inactive|invalid|loading|pending/i.test(c)).slice(0, 5),
    pe: cs.pointerEvents, op: cs.opacity, vis: cs.visibility, rect: [r.left, r.top, r.width, r.height].map(Math.round), vw: [innerWidth, innerHeight], in_view: r.top >= 0 && r.bottom <= innerHeight,
    top: d(top), covered: !!top && top !== el && !el.contains(top), cover_ovl: !!(top && top !== el && !el.contains(top) && top.closest('[role="dialog"], .cdk-overlay-container, .cdk-overlay-backdrop, [class*="backdrop"], [class*="drawer"], [class*="sidenav"], [class*="modal"], [class*="overlay"]')),
    same_text: [...document.querySelectorAll('button, [role="button"], a')].filter((e) => vis(e) && nT(e.innerText) === me).length,
    invalid: [...document.querySelectorAll('.ng-invalid[formcontrolname], .ng-invalid [formcontrolname]')].map((e) => String(e.getAttribute('formcontrolname') || '').slice(0, 30)).filter(Boolean).slice(0, 8),
    errors: [...document.querySelectorAll('mat-error, .mat-mdc-form-field-error, .invalid-feedback, .error-message, [role="alert"]')].filter(vis).map((e) => nT(e.innerText).replace(/\d+/g, '#').slice(0, 60)).filter(Boolean).slice(0, 5) };
};
async function pageText() {
  const t = await page.evaluate(() => String(document.body.innerText || '')).catch(() => '');
  return t.replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x660)).replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 0x6f0)).replace(/[٬،]/g, ',').replace(/٫/g, '.');
}
const t4of = (s) => String(s || '').replace(/\W/g, '').slice(-4);
const tailIn = (t, x) => !!x && new RegExp('(^|\\D)' + x + '(?!\\d)').test(t);
// (937) المراجعة ممكن تعرض الرقم كامل (…0110 من غير فاصل) ⇒ آخر 4 أرقام في نهاية أي رقم ≥4 · مفتاح الإيقاف BM_TF_TAILRUN=0
const tailEnd = (t, x) => !!x && (tailIn(t, x) || (process.env.BM_TF_TAILRUN !== '0' && new RegExp('\\d*' + x + '(?!\\d)').test(t.replace(/[\s-]/g, ''))));
const runsMasked = (t) => (String(t).replace(/[\s-]/g, '').match(/\d{6,}/g) || []).slice(0, 12).map((d) => d.length + ':' + d.slice(-4));
function amtIn(t, amt) {
  const s = t.replace(/,/g, ''), a = Number(amt); if (!(a > 0)) return false;
  // (24/12) القيمة بالظبط: 100 ما تطابقش 100.50 (كانت بتعدّي) — الأصفار الزيادة بس مسموحة (100 / 100.0 / 100.00)
  const f = a.toFixed(2), whole = f.endsWith('.00'), v = whole ? f.slice(0, -3) : f.replace(/0$/, '');
  return new RegExp('(^|[^\\d.])' + v.replace('.', '\\.') + (whole ? '(?:\\.0+)?' : '0*') + '(?!\\d|\\.\\d)').test(s);
}
// (943) المراجعة لمستفيد مش متسجّل: نص شاشة المراجعة نفسها بس (أقرب حاوية لزرار التأكيد فيها أرقام) ⇒ مطابقة أشد (tf_newbene)
async function readReviewNew(tx) {
  const t = await page.evaluate((S) => { const vis = (e) => !!(e.offsetWidth || e.offsetHeight || e.getClientRects().length), b = [...document.querySelectorAll(S)].find(vis);
    const c = b && b.closest('bm-legacy-stepper, lib-transfer-inside-bm'); return String((c || document.body).innerText || ''); }, REC.confirm).catch(() => '');
  const ar = (R.dry && R.dry.acct_rec) || {}, stA = ((R.dry && R.dry.steps) || []).find((x) => x.s === 'account') || {}, sh = ((R.dry && R.dry.acct_shown) || []).slice(-1)[0] || {};
  const r = N.reviewNew(t, { acct: tx.benef.acct, name: tx.benef.name, nick: tx.benef.nick, from: tx.from, amount: tx.amount, own: (DRY_ACCTS || []).map((a) => a.no), formOk: ar.st === 'ok' && ar.how === 'tail' && stA.st === 'ok' && sh.st === 'ok' && /^continue/.test(sh.at), nameOpt: env.BM_TF_NEWNAME === '0', nameStop: env.BM_TF_NAMECHK === '1' });
  if (r.fees === Number(tx.amount)) r.fees = null;   // مبلغ الطلب نفسه ما يدخلش التقرير
  RV_SUM = N.reviewSummary(t);   // (V4.949)
  r.runs = runsMasked(t); return r;
}
const numAfter = (t, rx) => { const m = rx.exec(t.replace(/,/g, '')); if (!m) return null; const v = Number(m[m.length - 2] || m[m.length - 1]); return isFinite(v) ? v : null; };
async function readReview(tx) {
  const t = await pageText(), b = tx.benef || {}, norm = (s) => String(s || '').replace(/\s+/g, '').toLowerCase(), tn = norm(t);
  const r = { amount: amtIn(t, tx.amount), acct: tailEnd(t, t4of(tx.from)), runs: runsMasked(t),
    benef: tailEnd(t, t4of(b.acct)) ? 'tail' : [b.nick, b.name].some((x) => norm(x).length >= 3 && tn.includes(norm(x))) ? 'name' : '' };
  r.fees = numAfter(t, /(رسوم|الرسوم|مصاريف|المصاريف|العمولة|fees?|charges?)[^\d\n]{0,30}(\d+(\.\d+)?)/i);
  const tot = numAfter(t, /(الإجمالي|الاجمالي|[إأا]جمال[يى]|total)[^\d\n]{0,30}(\d+(\.\d+)?)/i);
  r.total_ok = tot == null ? null : Math.abs(tot - Number(tx.amount) - (r.fees || 0)) < 0.01 || Math.abs(tot - Number(tx.amount)) < 0.01;
  // (938) المراجعة الحقيقية (#557) ما بتعرضش حساب المرسل خالص (الأرقام: مرجع 19 + حساب المستفيد 16 + التاريخ 8) ⇒ لو الفورم اتأكد منه بآخر 4
  //  (acct_rec ok بالـtail) ومفيش ولا رقم في المراجعة آخره آخر 4 لحساب تاني من حسابات الشركة (debit-account-summary) ⇒ acct:'form'
  //  حساب تاني للشركة ظاهر ⇒ acct-other (وقوف) · مفيش قايمة حسابات ⇒ ما نعديش · مفتاح الإيقاف BM_TF_ACCTFORM=0
  if (!r.acct && process.env.BM_TF_ACCTFORM !== '0') {
    const me = t4of(tx.from), bt = t4of(b.acct), ar = (R.dry && R.dry.acct_rec) || {}, stA = ((R.dry && R.dry.steps) || []).find((x) => x.s === 'account') || {};
    const formOk = !!me && ar.st === 'ok' && ar.how === 'tail' && stA.st === 'ok';
    const others = [...new Set((DRY_ACCTS || []).map((a) => String(a.no || '').replace(/\D/g, '').slice(-4)).filter((x) => x.length === 4 && x !== me && x !== bt))];
    const digs = String(t).replace(/[\s-]/g, '').match(/\d{4,}/g) || [];
    const hit = others.filter((x) => digs.some((d) => d.endsWith(x)));
    r.acct_chk = { form: formOk, own_n: DRY_ACCTS ? DRY_ACCTS.length : null, other_hit: hit.length };
    if (hit.length) { r.acct = false; r.acct_other = true; }
    else if (formOk && DRY_ACCTS && DRY_ACCTS.length) r.acct = 'form';
  }
  if (tx.kind === 'ach') {   // (ach949) رقم الحساب/الآيبان هو الحَكَم من نص شاشة المراجعة نفسها — الاسم لوحده ما يكفيش
    const box = await page.evaluate((S) => { const vis = (e) => !!(e.offsetWidth || e.offsetHeight || e.getClientRects().length), b = [...document.querySelectorAll(S)].find(vis) || document.querySelector('[data-bmdry-b="1"]');
      const c = b && b.closest('bm-legacy-stepper, lib-transfers, main'); return String((c || document.body).innerText || ''); }, REC.confirm).catch(() => '');
    Object.assign(r, N.reviewAch(box, { acct: b.acct, from: tx.from, amount: tx.amount }));
    const nm = N.nameShown(box, b.name || b.nick); r.name = nm.st;   // للتقرير بس
    // (V4.949) الشكل الحقيقي: الرقم في السطر اللي بعد العنوان ⇒ العمولة/الإجمالي/من يدفع من نص المراجعة نفسها
    const sm = N.reviewSummary(box), want = feeWant(tx), near = (x, y) => Math.abs(x - y) < 0.01, amt = Number(tx.amount); RV_SUM = sm;
    if (sm.fees != null) r.fees = sm.fees;
    if (sm.total != null) r.total_ok = near(sm.total, amt) || near(sm.total, amt + (sm.fees || 0));
    if (sm.amount != null && !near(sm.amount, amt)) r.amount = false;
    const mw = modeWant(tx); r.mode_shown = sm.mode || ''; r.mode_ok = env.BM_TF_INSTANT === '0' ? true : mw === 'instant' ? sm.mode === 'instant' : sm.mode !== 'instant';   // (V4.950) اللحظي لازم يكون مكتوب صراحة في المراجعة
    if (mw === 'instant') { r.fees_ok = sm.fees != null; r.fee_q = FEE_Q && FEE_Q.mode === 'instant' && sm.fees != null ? (near(FEE_Q.fees, sm.fees) ? 'same' : 'diff') : 'none'; }   // عمولة اللحظي لازم تظهر قبل الرمز
    if (isNew(tx)) { if (r.benef !== 'full') r.benef = ''; r.bank_ok = N.bankIn(box, b) || (/^EG/.test(N.cleanAcct(b.acct)) && !N.bankOther(box, b)); }   // غير المسجّل: الرقم كامل دايماً + البنك ظاهر (الآيبان فيه كود البنك)
    const pb = N.payerIn(box); r.fee_by = pb; r.fee_ok = pb ? pb === want : want === 'us';   // مش ظاهر ⇒ مقبول للافتراضي بس
  }
  else RV_SUM = N.reviewSummary(t);
  if (r.fees === Number(tx.amount)) r.fees = null;   // مبلغ الطلب نفسه ما يدخلش التقرير
  r.ok = !!(r.amount && r.acct && r.benef && r.total_ok !== false && r.fee_ok !== false && r.mode_ok !== false && r.fees_ok !== false && r.bank_ok !== false);
  return r;
}
const rvWhy = (rv) => ['amount', 'acct', 'benef'].filter((k) => !rv[k]).map((k) => (k === 'acct' && rv.acct_other ? 'acct-other' : k)).concat(rv.total_ok === false ? ['total'] : []).concat(rv.fee_ok === false ? ['fee-by'] : []).concat(rv.mode_ok === false ? ['mode'] : []).concat(rv.fees_ok === false ? ['fees'] : []).concat(rv.bank_ok === false ? ['bank'] : []).join('+');
// (ach949) «تحويل عادي» لازم يكون هو المختار (اللحظي نوع تاني برسوم تانية) · '' = تمام أو مش ظاهر
async function achMode() {
  return page.evaluate(() => { const r = [...document.querySelectorAll('input[type="radio"][name="instantNormalMode"], input[type="radio"][formcontrolname="instantNormalMode"]')], c = r.find((x) => x.checked); if (!c) return '';
    const l = c.closest('label') || (c.id && document.querySelector('label[for="' + CSS.escape(c.id) + '"]')) || c.parentElement; return /لحظي|instant/i.test(String(l && l.innerText || '')) ? 'instant' : 'normal'; }).catch(() => '');
}
const bankSay = (t) => scrubOut(String(t || '')).replace(/\s+/g, ' ').replace(/[\d٠-٩]{6,}/g, '#').trim().slice(0, 120);
async function otpInputs() {   // خانة واحدة أو خانات رقم-رقم (≥4 · maxlength=1)
  if (REC_ON) {   // (936) التسجيل: 6 خانات #bm-otp-input-0..5 (من غير maxlength=1 — التسجيل كتب رقمين في أول خانة)
    const rb = page.locator(REC.otpBox).filter({ visible: true }); const n = await rb.count().catch(() => 0);
    if (n >= 4 && n <= 8) return { kind: 'boxes', loc: rb, n, rec: 1 };
  }
  const one = page.locator(OTP_SEL).filter({ visible: true });
  const boxes = page.locator('input[maxlength="1"]').filter({ visible: true });
  const nb = await boxes.count().catch(() => 0);
  if (nb >= 4 && nb <= 8) return { kind: 'boxes', loc: boxes, n: nb };
  if (await one.count().catch(() => 0)) return { kind: 'one', loc: one.first(), n: 1 };
  return null;
}
// (935) بعد «استمر» ومفيش مراجعة: إيه اللي حصل؟ (من غير قيم) — الطلبات بعد الضغطة · الخانات ng-invalid (حتى المخفية) · أخطاء الفورم · رسايل/توست (برا وجوه الـoverlay) · الرابط · خطوة الـstepper
async function afterContinue(u0, n0) {
  const pg = await page.evaluate(() => {
    const vis = (e) => { if (!(e.offsetWidth || e.offsetHeight || e.getClientRects().length)) return false; const s = getComputedStyle(e); return s.visibility !== 'hidden' && s.display !== 'none'; };
    const nT = (t) => String(t || '').replace(/[\u200f\u200e]/g, '').replace(/\s+/g, ' ').trim().replace(/[٠-٩\d]+/g, '#').slice(0, 70);
    const invalid = [...new Set([...document.querySelectorAll('[formcontrolname].ng-invalid, [formcontrolname] .ng-invalid, [formgroupname].ng-invalid')].map((e) => String((e.closest('[formcontrolname]') || e).getAttribute('formcontrolname') || e.getAttribute('formgroupname') || '').slice(0, 30)).filter(Boolean))].slice(0, 8);
    const msgs = [...new Set([...document.querySelectorAll('mat-snack-bar-container, .mat-mdc-snack-bar-container, simple-snack-bar, .toast, .toast-message, .ngx-toastr, [role="alert"], [role="alertdialog"], .alert, .swal2-popup, mat-dialog-container, .cdk-overlay-container [role="dialog"]')].filter(vis).map((e) => nT(e.innerText)).filter(Boolean))].slice(0, 4);
    const step = [...document.querySelectorAll('mat-step-header[aria-selected="true"], .mat-step-header[aria-selected="true"], [role="tab"][aria-selected="true"], .step.active, .stepper .active')].filter(vis).map((e) => nT(e.innerText).slice(0, 30)).slice(0, 2);
    return { u: location.pathname + location.hash, invalid, msgs, step };
  }).catch(() => ({ u: '', invalid: [], msgs: [], step: [] }));
  const errors = ((await formErrors().catch(() => [])) || []).filter((x) => !D.isNotice(x.t));
  const api = API_SEQ.slice(n0).map((x) => x.m + ' ' + x.p).slice(0, 10);
  return { api, url_changed: !!pg.u && pg.u !== u0, invalid: pg.invalid, errors, msgs: pg.msgs.map((m) => scrubOut(m)), step: pg.step };
}
async function subBack(why) {   // رجوع/إلغاء من غير تأكيد (الكتابة مقفولة في المرحلة دي)
  SUB.stage = 'done';
  const r = await subClick(SUB_BACK, 'back').catch((e) => { if (e instanceof DryRefuse) throw e; return { st: 'err' }; });
  R.tx.back = why + ':' + r.st; log('sub back (' + why + ') ' + r.st);
  await page.waitForLoadState('networkidle', { timeout: 6000 }).catch(() => {});
  // (936) التسجيل: «الرجوع» ⇒ تأكيد «نعم، أريد الإلغاء» (#confirmation-confirm-btn) — إلغاء بس (مفيش كتابة مسموحة في المرحلة دي)
  if (REC_ON) { await sleep(500); const y = await vis(REC.backYes); if (y) { const t = String(await y.innerText().catch(() => '')).replace(/\s+/g, ' '); if (/(إلغاء|الغاء)/.test(t) && !SUB_DENY_CLICK.test(t)) { await y.click({ timeout: 4000 }).catch(() => {}); R.tx.back += '+yes'; } } }
}
// ⇒ { st: 'submitted'|'failed'|'unknown'|'cancelled'|'otp-timeout', why, ref }
async function uiSubmit(tx, base, cut) {
  R.dry = { kind: tx.kind, steps: [], shots: [], refused: [], clicks: 0, allowed_clicks: [], sub: true };
  SUB.on = true; SUB.stage = 'fill';
  const okForm = await dryRun(tx, base); mark('fill');   // نفس التعبئة (مفيش كتابة في المرحلة دي)
  const stp = Object.fromEntries(R.dry.steps.map((x) => [x.s, x.st]));
  if (!okForm) return { st: 'failed', why: 'no-form' };
  if (R.dry.halt) { const e0 = tx.kind === 'ach' && R.dry.halt === 'form-not-ready' && ((R.dry.pre || {}).errors || [])[0]; return { st: 'failed', why: R.dry.halt, ...(e0 && e0.t ? { err: R.dry.halt + ':' + bankSay(e0.t) } : {}) }; }   // (V4.950) رسالة البنك (حد/بنك غير مشترك) لصاحب الطلب
  for (const k of ['account', 'benef', 'amount']) if (stp[k] !== 'ok') return { st: 'failed', why: 'fill-' + k + ':' + stp[k] };
  if (!['ok', 'skipped-optional'].includes(stp.reason)) return { st: 'failed', why: 'reason-' + stp.reason };
  // ① «استمر» (مرة)
  SUB.stage = 'continue'; curPage = 'sub-continue';
  // (935 · #532) «استمر» اتداس بس ما حصلش ولا طلب ولا تغيير ولا خطأ ⇒ قبل الضغطة: نسيب أي خانة مركّز عليها (blur) ونستنى الفورم يهدى
  //  (أول ضغطة كانت ممكن تتاكل كـblur للخانة + إعادة رسم) ⇒ بعدها تشخيص (طلبات بعد الضغطة · خانات ng-invalid · أخطاء/رسايل/توست · الرابط/الخطوة)
  //  ⇒ مفيش أي أثر ⇒ محاولة تانية واحدة (تركيز على الزرار + Enter) ⇒ وإلا سبب واضح بدل review-not-found
  await page.evaluate(() => { const a = document.activeElement; if (a && a !== document.body && a.blur) a.blur(); }).catch(() => {});
  await sleep(700);
  { const w = await preContinue(tx, 'continue'); if (w) return { st: 'failed', why: w }; }
  const u0 = await page.evaluate(() => location.pathname + location.hash).catch(() => ''), n0 = API_SEQ.length;
  const c1 = await subClick(D.DRY_CONTINUE, 'continue', REC.cont);
  if (c1.st !== 'ok') return { st: 'failed', why: 'continue-' + c1.st };
  const rvUp = async () => REC_ON && !!(await vis(REC.confirm));
  await ready(rvUp, oldWait(10000, 0));
  // (936) شاشة المراجعة = زرار #transfer-review-make-tansfer ظاهر (غلطة البنك في الـid) ⇒ أو نص مظبوط من SUB_CONFIRM (القديم)
  const waitCf = async (n) => { const c = await until(async () => (REC_ON && (await vis(REC.confirm)) ? { rec: 1 } : null) || (await findExact(SUB_CONFIRM)), n, 500); if (c) await rvSettle(tx); return c; };
  let cf = await waitCf(30);
  if (!cf) {
    let ac = await afterContinue(u0, n0); R.tx.after_continue = ac;
    if (!ac.api.length && !ac.invalid.length && !ac.errors.length && !ac.msgs.length && !ac.url_changed) {
      const b2 = (await findRec(REC.cont, D.DRY_CONTINUE).then((x) => (x && !x.bad ? x : null))) || (await findExact(D.DRY_CONTINUE));
      if (b2 && !b2.dis) {
        SUB.clicks.continue2 = 1; const l2 = page.locator('[data-bmdry-b="1"]').first();
        const info = await l2.evaluate(D.elemInfo).catch(() => null);
        if (SUB_DENY_CLICK.test(JSON.stringify(info || ''))) { R.tx.refused = 'continue2'; throw new DryRefuse('continue2', 'sub-deny'); }
        { const sc = await senderCheck(tx, 'continue2'); if (sc.bad) return { st: 'failed', why: 'account-changed:' + sc.bad }; }
        const n1 = API_SEQ.length;
        try { await l2.focus({ timeout: 3000 }); await page.keyboard.press('Enter'); R.tx.clicks = { ...(R.tx.clicks || {}), continue2: 'enter' }; log('sub continue retry via Enter'); }
        catch (e) { if (e instanceof Stop) throw e; R.tx.clicks = { ...(R.tx.clicks || {}), continue2: 'err' }; }
        await ready(rvUp, oldWait(10000, 0));
        cf = await waitCf(30);
        if (!cf) { ac = await afterContinue(u0, n1); R.tx.after_continue2 = ac; }
      } else R.tx.clicks = { ...(R.tx.clicks || {}), continue2: b2 ? 'disabled' : 'not-found' };
    }
    if (!cf) {
      await shot('review');
      R.tx.review = { found: false, form: await page.evaluate(D.readFormShape).catch(() => null) }; await subBack('no-review');
      const why = ac.invalid.length ? 'continue-invalid:' + ac.invalid.slice(0, 4).join('+') : ac.errors.length ? 'continue-invalid:' + (ac.errors[0].f || 'field') : ac.msgs.length ? 'continue-msg' : (!ac.api.length && !ac.url_changed && R.tx.clicks && R.tx.clicks.continue2 === 'enter') ? 'continue-no-effect' : 'review-not-found';
      const say = tx.kind === 'ach' && (ac.msgs.find((m) => !/^سيتم\s+تنفيذ\s+التحويلات/.test(m)) || (ac.errors[0] || {}).t); return { st: 'failed', why, ...(say ? { err: why.split(':')[0] + ':' + bankSay(say) } : {}) };
    }
  }
  await shot('review');
  const rv0 = isNew(tx) && tx.kind === 'ibm' ? await readReviewNew(tx) : await readReview(tx), { shown: nmShown, ...rv } = rv0; R.tx.review = rv;   // الاسم المختلف ما يدخلش التقرير/السجل — لصاحب الطلب بس (bm_tx_out.err)
  if (!rv.ok && rv.mode === 'new' && rv.why.join() === 'benef-name') { await subBack('benef-name'); const w = 'benef-name:' + rv.name; return { st: 'failed', why: w, err: nmShown ? w + ':' + nmShown : w }; }
  if (!rv.ok && rv.mode === 'new') { await subBack('mismatch'); return { st: 'failed', why: 'review-mismatch:' + rv.why.join('+') }; }
  if (!rv.ok) { await subBack('mismatch'); return { st: 'failed', why: 'review-mismatch:' + rvWhy(rv) }; }
  mark('review');
  // ② «تأكيد» (مرة) ⇒ خانة الرمز
  SUB.stage = 'confirm'; curPage = 'sub-confirm';
  const c2 = await subClick(SUB_CONFIRM, 'confirm', REC.confirm);
  if (c2.st !== 'ok') { await subBack('confirm-' + c2.st); return { st: 'failed', why: 'confirm-' + c2.st }; }
  let oi = await until(otpInputs, 50, 500);
  if (FAST && oi) for (let w = 0; w < 6; w++) { await sleep(250); const o2 = await otpInputs(); const same = !!o2 && o2.kind === oi.kind && o2.n === oi.n; if (o2) oi = o2; if (same) break; }   // (bnk954) قريناها بدري ⇒ لازم عدد الخانات يثبت
  // (24/12) سباق: الـ6 خانات ظهرت بين عدّ الخانات وفحص «خانة واحدة» ⇒ اتقرت 'one' والرمز كله اتكتب في أول خانة (final-disabled) ⇒ نتأكد تاني بعد ما الصفحة تستقر
  if (oi && oi.kind === 'one') { await sleep(800); oi = (await otpInputs()) || oi; }
  SUB.stage = 'otp';   // مفيش كتابة لحد ما الرمز يتكتب
  if (!FAST || !oi) await shot('otp');
  if (!oi) { R.tx.otp_field = false; R.tx.page_msg = await pageMsg(); await subBack('no-otp-field'); return { st: 'failed', why: 'no-otp-field' }; }
  R.tx.otp_field = oi.kind + ':' + oi.n;
  // ③ الرمز من صاحب الطلب (تطبيق التوكين) ⇒ bm_otp_take (بيتمسح من القاعدة لحظة الاستلام)
  if (PRE) { await PRE; if (CUT.stop) throw CUT.stop; cut = CUT.v; }   // (bnk954) حفظ المستفيدين (القاعدة بتراجع المستفيد بعده) وميعاد البنك لازم يخلصوا قبل طلب الرمز
  const s1 = await txState('otp_wait', '', '', { ...(cut ? { cutoff: cut } : {}), ...(rv.fees != null ? { fees: String(rv.fees) } : {}), ...(process.env.BM_TF_SUMMARY !== '0' && RV_SUM ? { review: { ...RV_SUM, ...(FORM_NOTE ? { note: FORM_NOTE } : {}) } } : {}) });   // (V4.949) الملخص زي البنك ⇒ القاعدة بس
  if (!s1.ok) { await subBack('otp-wait-refused'); return { st: 'failed', why: String(s1.err || 'state').slice(0, 30), noState: true }; }
  log('waiting for OTP (soft token)'); mark('code');
  const VB = vfStart(tx);   // (bnk956) صورة القوايم قبل الإرسال — بالتوازي مع انتظار الرمز
  if (FAST) await shot('otp');   // (bnk954) اللقطة بعد ما الرمز اتطلب من المستخدم (قبل ما يوصل)
  const otp = await waitOtp(); mark('user');
  if (!otp) { await subBack('no-otp'); return R.otp.stop ? { st: /^benef-/.test(R.otp.stop) ? 'failed' : 'cancelled', why: R.otp.stop, noState: true } : { st: 'otp-timeout', why: 'otp-timeout' }; }
  if (!/^[0-9]{6,8}$/.test(otp)) { await subBack('otp-format'); return { st: 'failed', why: 'otp-format' }; }
  curPage = 'sub-otp';
  try {
    if (oi.kind === 'boxes') {
      // (939 · #571 final-disabled) زي ما المالك عمل في التسجيل: ضغطة على أول خانة وكتابة الرمز كله بالكيبورد (الخانات بتنتقل لوحدها) —
      // الـfill كان بيملا الخانات لكن الزرار فضل مقفول (المكوّن بيسمع ضغطات الكيبورد مش input بس). BM_TF_OTPKEYS=0 يرجّع الطريقة القديمة.
      const filled = () => oi.loc.evaluateAll((es) => es.filter((e) => String(e.value || '').length > 0).length).catch(() => -1);   // عدد الخانات المليانة بس (من غير القيم)
      if (process.env.BM_TF_OTPKEYS !== '0') {
        const b0 = oi.loc.nth(0); await b0.click({ timeout: 3000 }).catch(() => {}); await page.keyboard.type(otp.slice(0, oi.n), { delay: 90 });
        R.tx.otp_mode = 'keys'; R.tx.otp_filled = await filled();
      }
      if (R.tx.otp_filled !== oi.n) {   // خانة فضلت فاضية ⇒ رقم في كل خانة (fill ثم كتابة حقيقية لو لسه فاضية)
        for (let i = 0; i < Math.min(oi.n, otp.length); i++) { const bx = oi.loc.nth(i); if ((await bx.inputValue().catch(() => '')) === otp[i]) continue; await bx.fill(otp[i]); if (!(await bx.inputValue().catch(() => ''))) { await bx.click({ timeout: 2000 }).catch(() => {}); await bx.pressSequentially(otp[i], { delay: 30 }); } }
        R.tx.otp_mode = (R.tx.otp_mode || '') + '+fill'; R.tx.otp_filled = await filled();
      }
    }
    else { await oi.loc.fill(''); await oi.loc.pressSequentially(otp, { delay: 40 }); }
  } catch (e) { await subBack('otp-type'); return { st: 'failed', why: 'otp-type' }; }
  await sleep(600);
  // ④ ضغطة التأكيد الأخيرة (مرة) ⇒ كتابة واحدة بس
  SUB.stage = 'final'; curPage = 'sub-final';
  for (let w = 0; w < 12; w++) { const fb = await findRec(REC.otpBtn, SUB_FINAL); if (!fb || fb.bad || !fb.dis) break; await sleep(400); }   // (936) الزرار بيتفعّل بعد الـ6 خانات
  { const fb = await findRec(REC.otpBtn, SUB_FINAL);   // (939) لسه مقفول بعد الملء؟ ⇒ Tab لآخر خانة (بعض المكوّنات بتتحقق على blur) ثم انتظار قصير
    if (fb && fb.dis && oi.kind === 'boxes') { R.tx.otp_blur = 1; await oi.loc.nth(oi.n - 1).focus().catch(() => {}); await page.keyboard.press('Tab').catch(() => {}); for (let w = 0; w < 6; w++) { const f2 = await findRec(REC.otpBtn, SUB_FINAL); if (!f2 || f2.bad || !f2.dis) break; await sleep(400); } } }
  let c3 = await subClick(SUB_FINAL, 'final', REC.otpBtn);
  // (مراجعة 24/12) الضغطة رجّعت خطأ/مقفول لكن الطلب النهائي طلع فعلاً (الزرار بيتقفل وهو بيعالج) ⇒ نكمّل ونقرا رد البنك — عمرها ما تتحسب «فشل قبل الإرسال»
  const sentAnyway = async () => { for (let w = 0; w < 6 && !SUB.final; w++) await sleep(500); if (SUB.final) { R.tx.final_note = c3.st; c3 = { st: 'ok' }; } };
  if (c3.st !== 'ok') await sentAnyway();
  // (939د · قرار المالك 24/12) الزرار باين مقفول لكن الرمز اتكتب كامل ⇒ نجرّب برضه: ضغطة بالقوة ثم Enter من آخر خانة (زي المستخدم). الحارس لسه بيمنع أي كتابة غير الطلب النهائي الواحد.
  //  BM_TF_FORCEFINAL=0 يوقفه. لو البنك ما بعتش طلب ⇒ no-final-request (مفيش ضرر).
  if (c3.st === 'disabled' && oi.kind === 'boxes' && R.tx.otp_filled === oi.n && process.env.BM_TF_FORCEFINAL !== '0') {
    const loc = page.locator('[data-bmdry-b="1"]').first();
    const info = await loc.evaluate(D.elemInfo).catch(() => null);
    if (SUB_DENY_CLICK.test(JSON.stringify(info || ''))) { R.tx.refused = 'final'; throw new DryRefuse('final', 'sub-deny'); }
    SUB.clicks.final = 1; R.tx.final_forced = 'click';
    await loc.click({ force: true, timeout: 4000 }).catch(() => {});
    for (let w = 0; w < 6 && !SUB.final; w++) await sleep(500);
    if (!SUB.final) { R.tx.final_forced = 'click+enter'; await oi.loc.nth(oi.n - 1).focus().catch(() => {}); await page.keyboard.press('Enter').catch(() => {}); for (let w = 0; w < 6 && !SUB.final; w++) await sleep(500); }
    if (!SUB.final) { R.tx.final_forced = 'click+enter+btn-enter'; await loc.focus({ timeout: 2000 }).catch(() => {}); await page.keyboard.press('Enter').catch(() => {}); }
    R.tx.clicks = { ...(R.tx.clicks || {}), final: 'forced' };
    c3 = { st: 'ok' };
  }
  if (c3.st !== 'ok') {
    // (939ج) تشخيص من غير قيم: شكل الزرار (BTN_DIAG) + رسالة الصفحة + عدد الخانات المليانة بعد كل حاجة + عناصر مقفولة/أخطاء في منطقة الرمز
    try { R.tx.final_diag = await page.locator('[data-bmdry-b="1"]').first().evaluate(BTN_DIAG).catch(() => null); R.tx.page_msg = await pageMsg().catch(() => null);
      R.tx.otp_after = await oi.loc.evaluateAll((es) => es.filter((e) => String(e.value || '').length > 0).length).catch(() => -1);
      R.tx.otp_area = await page.evaluate(() => { const b = document.querySelector('#bm-otp-input-0'); const f = b && (b.closest('form, [role="form"], .modal, .mat-dialog-container') || b.parentElement); if (!f) return null;
        const cut = (t) => String(t || '').replace(/\s+/g, ' ').replace(/\d{2,}/g, '#').trim().slice(0, 40); const vis = (e) => !!(e.offsetWidth || e.offsetHeight);
        return { btns: [...f.querySelectorAll('button')].filter(vis).map((x) => ({ t: cut(x.innerText), d: !!x.disabled, a: x.getAttribute('aria-disabled') })).slice(0, 8), errs: [...f.querySelectorAll('[class*="error" i], [class*="invalid" i], [role="alert"]')].filter(vis).map((x) => cut(x.innerText)).filter(Boolean).slice(0, 5), chk: [...f.querySelectorAll('input[type="checkbox"], input[type="radio"]')].map((x) => (x.checked ? 1 : 0)) }; }).catch(() => null);
    } catch (e) { /* */ }
    if (!SUB.final) { SUB.stage = 'done'; return { st: 'failed', why: 'final-' + c3.st }; } }   // طلع وقت التشخيص ⇒ نكمّل للنتيجة
  for (let w = 0; w < 30 && !SUB.final; w++) await sleep(500);
  if (SUB.stage === 'final') SUB.stage = 'done';
  if (!SUB.final) { R.tx.page_msg = await pageMsg(); return { st: 'failed', why: 'no-final-request' + (R.tx.ach_block ? ':' + R.tx.ach_block : '') }; }
  R.tx.posted = 1; R.tx.req = SUB.final.rec;
  let rs = null; try { const pr = SUB.final.rq.response(); pr.catch(() => {}); rs = await (VERIFY ? Promise.race([pr, sleep(90000)]) : pr); } catch { /* */ }   // (bnk956) طلب معلّق ⇒ بعد 90 ث نتأكد من القوايم
  rs = rs || null;
  let j = null; const http = rs ? rs.status() : 0;
  if (rs) { try { j = await rs.json(); } catch { /* */ } }
  R.tx.http = http; R.tx.resp_keys = j && typeof j === 'object' ? D.keyShape(j).slice(0, 30) : [];
  await page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {}); await sleep(1500);
  const t = await pageText(), msg = await pageMsg();
  const m = REF_RX.exec(t); const ref = refOf(j) || (m ? m[m.length - 1] : '');
  const pend = PEND_RX.test(t) || /pending/i.test(JSON.stringify(j || ''));
  R.tx.result = { has_ref: !!ref, pending: pend, msg: msg ? String(msg).replace(/\d{4,}/g, '#').slice(0, 120) : '' };
  await shot('result');
  if (REC_ON && !(await otpInputs())) { const x = await vis('#bm-stepper-close-btn-label'); if (x && /^\s*(اغلاق|إغلاق)\s*$/.test(await x.innerText().catch(() => ''))) { await x.click({ timeout: 4000 }).catch(() => {}); R.tx.closed = 1; await sleep(800); } }   // (936) التسجيل: «اغلاق» بعد النتيجة (قبل الخروج)
  const res = await (async () => {
  if (!rs || http === 0 || http >= 500) return { st: 'unknown', why: 'bank-http-' + http };
  if ([408, 409, 425, 429].includes(http)) return { st: 'unknown', why: 'bank-http-' + http };   // مش رفض مؤكد
  if (http >= 400) return { st: 'failed', why: 'bank-reject' + (R.tx.result.msg ? ':' + R.tx.result.msg.slice(0, 80) : '') };
  if (ref || pend) return { st: 'submitted', ref };
  if (await otpInputs() && /(غير\s*(صحيح|صالح)|خطأ|خاطئ|منتهي|invalid|incorrect|wrong|expired)/i.test(String(msg || ''))) return { st: 'failed', why: 'bank-reject' + (R.tx.result.msg ? ':' + R.tx.result.msg.slice(0, 80) : '') };   // الرمز غلط والخانة لسه ظاهرة
  return { st: 'unknown', why: 'no-result' };
  })();
  if (res.st === 'submitted' || !VERIFY) return res;
  // (bnk956) الرفض ممكن يكون رد إعادة كروم والأصلي اتسجّل ⇒ «فشل» بس لو القوايم اتقرت كاملة والتحويل مش فيها. غير كده «غير مؤكد» (ممنوع التقديم تاني)
  const v = await vfCheck(tx, VB); log('verify ' + v.v + (v.why ? ':' + v.why : ''));
  if (v.v === 'found') { R.tx.verify.was = res.why.split(':')[0]; return { st: 'submitted', ref: /^[A-Za-z0-9_.-]{1,60}$/.test(v.ref) ? v.ref : '' }; }
  if (v.v === 'double') return { st: 'unknown', why: 'double-match' };
  return res.st === 'failed' && v.v !== 'absent' ? { st: 'unknown', why: res.why.replace(/^bank-reject/, 'reject-unsure') } : res;
}
// ===== (bnk956) التأكد من قوايم البنك — GET بس، وأي خطأ فيها ما بيوقفش حاجة (بيبقى «غير مؤكد») · الإيقاف BM_TF_VERIFY=0 =====
const VERIFY = env.BM_TF_VERIFY !== '0', VF_MS = Number(env.BM_TF_VERIFY_MS) > 0 ? Number(env.BM_TF_VERIFY_MS) : 3000;
async function vfReadAll(tx) {
  const one = async (x) => { let r = null; try { r = await apiGet(x.ep); } catch { /* مفيش رد */ } const o = V.vfRead(r); for (const k of o.rows) if (k.id.length >= 8) addSecret(k.id); return { s: x.s, sub: x.sub, ...o }; };
  return Promise.all(V.vfSources(tx.kind, modeWant(tx), CIF).map(one));
}
function vfStart(tx) {   // rows = null لحد ما كل القوايم ترد؛ اللي يخلص بعد الإرسال ما ينفعش «قبل»
  const b = { rows: null }; if (!VERIFY || !CIF) return b;
  vfReadAll(tx).then((r) => { if (!SUB.final) b.rows = r; }, () => {});
  return b;
}
async function vfCheck(tx, base) {
  const t0 = Date.now(), o = (R.tx.verify = { v: '', base: base.rows ? (base.rows.every((x) => x.ok) ? 'ok' : 'part') : 'none', tries: 0 }); let v = { v: 'unsure', why: 'list' };
  // القايمة ممكن تتأخر عن الرد ⇒ «مش موجود» لازم يتكرر في 3 قراءات
  for (const w of [1, 1, 1.5]) {
    if (timedOut) break; await sleep(VF_MS * w);
    const now = await vfReadAll(tx); o.tries++; v = V.vfDecide(tx, modeWant(tx), base.rows, now); o.src = now.map((x) => x.s + ':' + (x.http || 0) + '/' + x.rows.length + (x.ok ? '' : '!') + (x.part ? '+' : ''));
    if (v.v === 'found' || v.v === 'double') break;
  }
  o.v = v.v; if (v.why) o.why = v.why; o.ms = Date.now() - t0; return v;
}
// اختبار الحارس (محلي بس — BM_DRY=1): كل طبقة لوحدها لازم تمنع
async function drySelfTest(tx) {
  const T = (R.dry.selftest = {});
  try { await dryClick(page.locator('#cf'), 'selftest-confirm'); T.click = 'NOT-REFUSED'; } catch (e) { T.click = e instanceof DryRefuse ? 'refused' : 'err:' + safeErr(e).slice(0, 30); }
  try { await dryClick(page.locator('#otpReq'), 'selftest-otp'); T.click_otp = 'NOT-REFUSED'; } catch (e) { T.click_otp = e instanceof DryRefuse ? 'refused' : 'err'; }
  for (const [k, sel] of [['click_new', '#nb'], ['click_cont', '#nx']]) {   // (929) «مستفيد جديد» و«استمر»
    if (!(await page.locator(sel).count().catch(() => 0))) continue;
    try { await dryClick(page.locator(sel), 'selftest-' + k); T[k] = 'NOT-REFUSED'; } catch (e) { T[k] = e instanceof DryRefuse ? 'refused' : 'err'; }
  }
  T.allow_cont = (await allowClick(['استمر'], 'selftest-allow-cont').catch((e) => ({ st: e instanceof DryRefuse ? 'refused' : 'err' }))).st;   // حتى لو اتحط في قايمة سماح ⇒ الحارس بيرفض
  T.page = await page.evaluate(() => { const b0 = window.__bmdryBlocked || 0; for (const s of ['#cf', '#otpReq', '#nx', '#nb']) { const e = document.querySelector(s); if (e) e.click(); }
    const f = document.querySelector('form'); if (f) { try { f.requestSubmit(); } catch (e) { /* */ } try { f.submit(); } catch (e) { /* */ } } return (window.__bmdryBlocked || 0) - b0; }).catch(() => -1);
  await page.evaluate(() => { fetch('/api/corporate/inside-transfer/ibm-submit', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ amount: 1, toAccount: 'x', reason: 'y' }) }).catch(() => {});
    fetch('/api/corporate/otp/send?type=SMS').catch(() => {}); fetch('/api/corporate/outside-transfer/ach/confirm', { method: 'PUT', body: '{}' }).catch(() => {}); }).catch(() => {});
  try { assertDirect('POST', apiUrl('inside-transfer/ibm-submit')); T.direct = 'NOT-REFUSED'; } catch (e) { T.direct = e instanceof Stop ? 'refused' : 'err'; }
  try { assertDirect('GET', apiUrl('otp/send')); T.direct_otp = 'NOT-REFUSED'; } catch (e) { T.direct_otp = e instanceof Stop ? 'refused' : 'err'; }
  try { await submitTransfer(tx.kind, {}, '123456', true); T.submit = 'NOT-REFUSED'; } catch (e) { T.submit = String(e && e.message).slice(0, 20); }
  await sleep(1500);
}

// ===== الخروج (زرار البوابة ⇒ النداء المباشر) — دايماً =====
const LOGOUT_RX = /تسجيل الخروج|تسجيل خروج|^\s*(ال)?خروج\s*$|log ?out|sign ?out/i;   // (936) زرار البنك «الخروج»
async function uiLogout() {
  if (!page || page.isClosed() || !LOGGED_IN) return false;
  const els = await page.$$('a, button, [role="menuitem"], [role="button"]');
  let el = null;
  if (REC_ON) { const r = await vis(REC.logout); if (r) el = await r.elementHandle().catch(() => null); }   // (936) التسجيل: #logout-btn ⇒ #conf-logout-btn
  if (!el) for (const e of els) { try { if (!(await e.isVisible())) continue; const t = ((await e.innerText()) || '').replace(/\s+/g, ' ').trim(); if (t.length < 60 && LOGOUT_RX.test(t)) { el = e; break; } } catch { /* */ } }
  if (!el) { R.logout.ui = 'no-button'; return false; }
  const wait = page.waitForResponse((rs) => { try { return sameOrigin(rs.url()) && /logout|log-out|signout|sign-out/i.test(new URL(rs.url()).pathname); } catch { return false; } }, { timeout: 15000 }).catch(() => null);
  await el.click({ timeout: 5000 }).catch(() => {});
  { for (let w = 0; w < 8; w++) { const y = await vis(REC.logoutYes); if (y) { await y.click({ timeout: 4000 }).catch(() => {}); R.logout.conf = 1; break; } await sleep(300); } }
  const rs = await wait; R.logout.ui = 'btn:' + (rs ? rs.status() : 0);
  await page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {});
  return !!(rs && rs.status() < 400);
}
async function doLogout() {
  if (!ORIGIN) return;
  R.logout.called = true; curPage = 'logout';
  let uiOk = false;
  try { uiOk = await uiLogout(); } catch (eU) { R.logout.ui = 'err:' + safeErr(eU).slice(0, 40); }
  if (!uiOk && ctx) {
    const hdr = { ...reqHeaders({ 'Content-Type': 'application/json' }), ...(BYPASS ? { 'bypass-logout': BYPASS } : {}) };
    for (const u of [ORIGIN + API_PREFIX + L.LOGOUT_PATH, ORIGIN + API_PREFIX + '/api/corporate/authentication/logout']) {
      if (!L.guard('POST', u, ORIGIN).ok) continue;
      let st = 0; try { const r = await ctx.request.post(u, { headers: hdr, data: '{}', timeout: 15000, failOnStatusCode: false, maxRedirects: 0 }); st = r.status(); await r.dispose(); } catch (e) { R.logout.err = safeErr(e); }
      R.logout.http = st; if (st > 0 && st < 400) break;
    }
  }
  if (page && !page.isClosed()) {
    let rej = false; const h = (rs) => { if (sameOrigin(rs.url()) && (rs.status() === 401 || rs.status() === 403)) rej = true; };
    try { page.on('response', h); await page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 }); await page.waitForLoadState('networkidle', { timeout: 6000 }).catch(() => {}); await sleep(600);   // (bmfix 22/12) صفحة البنك نادراً ما «تهدى» (beacons) ⇒ 6 ث بدل 15 — التأكيد نفسه (401/403 أو صفحة الدخول) زي ما هو
      R.logout.verified = rej || (await isLoginPage()) ? 'yes' : 'unknown'; } catch (e) { R.logout.verified = 'unknown'; R.logout.verify_err = safeErr(e); } finally { page.off('response', h); }
  } else R.logout.verified = LOGGED_IN ? 'unknown' : 'n/a';
  log('logout verified=' + R.logout.verified);
}

// ===== التقرير (من غير قيم) =====
function buildReport() {
  for (const g of GUARD.values()) R.guard[g.kind === 'blocked' ? 'blocked' : 'allowed'].push({ m: g.m, p: g.p, rule: g.rule, n: g.n });
  R.ms = Date.now() - T0;
  const bad = new Set([...SECRETS]); for (const v of Object.values(AUTH_HDR)) { bad.add(v); bad.add(String(v).replace(/^Bearer\s+/i, '')); }
  const keep = { kind: R.kind, mode: R.mode, host: R.host, lst: R.login.st, tst: R.tx.st, bst: R.benef.st };
  const { out, n } = L.scrubDeep({ ...R, kind: '', mode: '', host: '', login: { ...R.login, st: '' }, tx: { ...R.tx, st: '' }, benef: { ...R.benef, st: '' } }, bad);
  Object.assign(out, { kind: keep.kind, mode: keep.mode, host: keep.host }); out.login.st = keep.lst; out.tx.st = keep.tst; out.benef.st = keep.bst;
  out.leak_fixed = n; out.at = new Date(T0).toISOString();
  return out;
}
const TX_AR = { submitted: 'اتقدّم للبنك — مستني تصريح الأدمن', failed: 'ما اتقدّمش', unknown: 'مش معروف (اتبعت والرد مش واضح) — راجع موقع البنك', 'otp-timeout': 'ما وصلش OTP في 90 ث', cancelled: 'اتلغى' };
function summary(st, stop) {
  const lg = (R.login.st === 'ok' ? 'دخل ✓' : 'الدخول: ' + (stop || R.login.st)) + (R.login.retry ? ' (بعد محاولة تانية)' : '');
  const bn = R.benef.st === 'ok' ? 'مستفيدين ' + (R.benef.rows || 0) + (R.benef.store ? ' (جديد ' + (R.benef.store.new || 0) + ')' : '') : 'المستفيدين: ' + R.benef.st;
  const tx = R.mode === 'tx' ? '💸 ' + (TX_AR[R.tx.st] || R.tx.st) + (R.tx.why ? ' (' + R.tx.why + ')' : '') : '';
  const lo = R.logout.verified === 'yes' ? 'خرج ✓' : 'خرج (' + (R.logout.verified || '?') + ')';
  let dr = '';
  if (AUX) dr = AUX.summary();
  else if (R.dry) {   // (761) 🧪 الشاشة ✓ · الحساب ✓ · المستفيد ✗ · … · 📸 5 · طلبات 30 (اتمنع 2) · وقفت قبل التأكيد ✓
    const AR = { open: 'الشاشة', account: 'الحساب', benef: 'المستفيد', amount: 'المبلغ', reason: 'الوصف', mode: 'لحظي', review: 'المراجعة' };
    const s = R.dry.steps.filter((x) => AR[x.s]).map((x) => AR[x.s] + ' ' + (x.st === 'ok' ? '✓' : x.st === 'empty' || x.st === 'skipped-optional' ? '—' : x.st === 'needs-input' ? '⚠ محتاج اختيار' : '✗'));
    const nb = (R.dry.net || []).filter((x) => x.blocked).length;
    dr = (R.dry.sub ? '🚀 من الشاشة (' : '🧪 تجربة جافة (') + (R.dry.kind === 'ibm' ? 'داخل بنك مصر' : 'بنك محلي' + (modeWant(TF_TX) === 'instant' ? ' · لحظي' : '')) + '): ' + (s.join(' · ') || 'ما بدأتش') + ' · 📸 ' + R.dry.shots.filter((x) => x.st === 'ok').length
      + ' · طلبات ' + (R.dry.net || []).length + (nb ? ' (اتمنع ' + nb + ')' : '') + (R.dry.continue && R.dry.continue.found ? ' · «استمر» ' + (R.dry.continue.enabled ? 'مفعّل' : 'مقفول') : '') + (!R.dry.sub && R.dry.steps.some((x) => x.s === 'stop' && x.st === 'before-confirm') ? ' · وقفت قبل التأكيد ✓' : R.dry.halt ? ' · وقفت: ' + (R.dry.halt === 'account-no-match' ? 'مالقاش الحساب في القايمة' : R.dry.halt) : '') + (R.dry.refused.length ? ' · ⛔ ضغطة اترفضت' : '');
  }
  return [lg, bn, tx, dr, lo, st !== 'ok' && stop ? 'وقف: ' + stop : ''].filter(Boolean).join(' · ');
}

// ===== التشغيل =====
async function txState(st, ref, err, info) { if (DRY_MODE) return { ok: false, err: 'dry' }; const r = await rpc('bm_tx_out_state', { p_job: JOB, p_status: st, p_ref: ref || '', p_err: err || '', p_info: info || null }); return r.data || { ok: false, err: 'rpc-' + r.status }; }
async function waitOtp(fn = 'bm_otp_take') {
  if (DRY_MODE) return null;   // (761)
  const t0 = Date.now(); R.otp = { polls: 0 };
  while (Date.now() - t0 < OTP_MS + 3000 && !timedOut) {
    const r = await rpc(fn, { p_job: JOB }); R.otp.polls++;
    const d = r.data || {};
    if (d.ok && d.otp) { const v = String(d.otp); addSecret(v); R.otp.got = true; R.otp.s = Math.round((Date.now() - t0) / 1000); return v; }
    if (d.ok === false) { R.otp.stop = String(d.err || 'err').slice(0, 20) + (d.st && !/^benef-/.test(d.err) ? ':' + String(d.st).slice(0, 20) : ''); return null; }   // اتلغى / المفتاح اتقفل / الحالة اتغيّرت
    await sleep(2000);
  }
  R.otp.got = false; R.otp.s = Math.round((Date.now() - t0) / 1000);
  return null;
}
// (935 · #530/#531) مزامنة (رصيد/كشف) شغالة بنفس الدخول ⇒ دخولين بنفس المستخدم بيبوّظوا بعض (account-no-match) ⇒ استنى لحد ~3 د ⇒ وإلا رفض
//  قراءة بس (مفتاح الخدمة · bm_jobs) — مهمة تحويل تانية بتتحسب بس لو أقدم (رقم أصغر) عشان مهمتين ما يستنوش بعض. فشل القراءة ⇒ نكمّل (من غير وقف)
async function waitSyncFree(lid) {
  const maxMs = Number(env.BM_TF_SYNC_WAIT_MS) >= 0 ? Number(env.BM_TF_SYNC_WAIT_MS) : 180000, every = Math.max(200, Number(env.BM_TF_SYNC_POLL_MS) || (FAST ? 4000 : 10000)), t0 = Date.now();
  const o = { polls: 0, waited_ms: 0, busy: false };
  for (;;) {
    let rows = null;
    try {
      const since = new Date(Date.now() - 25 * 60e3).toISOString();
      const r = await fetch(`${SB_URL}/rest/v1/bm_jobs?select=id,kind&status=eq.running&login_id=eq.${Number(lid) || 0}&id=neq.${JOB}&started_at=gte.${encodeURIComponent(since)}`, { headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}` } });
      if (r.ok) rows = await r.json(); else o.err = 'http-' + r.status;
    } catch (e) { o.err = 'net'; }
    o.polls++;
    const busy = Array.isArray(rows) ? rows.filter((x) => x && (x.kind !== 'transfer' || Number(x.id) < JOB)) : [];
    o.waited_ms = Date.now() - t0;
    if (!busy.length) { o.busy = false; return o; }
    o.busy = true; o.kinds = [...new Set(busy.map((x) => String(x.kind || '').slice(0, 20)))];
    if (o.polls === 1) log('sync running for the same login (' + o.kinds.join(',') + ') — waiting');
    if (Date.now() - t0 + every > maxMs) return o;
    await sleep(every);
  }
}
// (V4.950) مستفيد غير مسجّل لبنك محلي ⇒ '' جاهز
function newAchBad(tx, rows) {
  const b = tx.benef, k = N.cleanAcct(b.acct), bad = N.newBeneBadAch(b);
  if (env.BM_TF_ACHNEW === '0' || env.BM_TF_NEWBENE === '0' || env.BM_TF_ACH === '0') return 'ach-new-off-env';
  if (bad) return 'benef-new-bad-' + bad;
  return rows.some((x) => x.kind === 'ach' && (N.cleanAcct(x.acct) === k || (N.acctNum(x.acct) === N.acctNum(k) && (/^EG/.test(N.cleanAcct(x.acct)) ? N.cleanAcct(x.acct).slice(4, 8) : x.bank_code) === b.bank_code))) ? 'benef-linked' : '';
}
async function main() {
  if (!SB_URL || !SB_KEY || !(JOB > 0)) { log('missing env'); return 2; }
  const launch = () => require(env.PW_MODULE || 'playwright').chromium.launch({ headless: true });
  const BR = FAST ? launch() : null; if (BR) BR.catch(() => {});   // (bnk954) المتصفح بيفتح وإحنا بنستلم المهمة (من غير أي اتصال بالبنك)
  // (761) التجربة الجافة بتستلم مهمتها من دالة لوحدها (بترفض أي مهمة مش «تجربة جافة»، وبترجّع submit_on=false دايماً)
  const run = 'gh:' + String(env.GITHUB_RUN_ID || 'local').slice(0, 40);
  let c = await rpc(DRYRUN ? 'bm_tx_dry_claim' : 'bm_tx_out_claim', { p_job: JOB, p_run: run });
  if (c.ok && c.data && c.data.ok === false && /^(add-job|own-job|not-dry)$/.test(String(c.data.err))) c = await rpc('bm_aux_claim', { p_job: JOB, p_run: run, p_dry: DRYRUN });   // (840) إضافة مستفيد / بين الحسابات
  if (!c.ok || !c.data || c.data.ok !== true) { log('skip: ' + String((c.data && c.data.err) || c.status).slice(0, 40)); return 1; }
  const cfg = c.data;
  if (cfg.mode === 'dry') DRY_MODE = true;
  const aux = cfg.mode === 'add' || cfg.mode === 'own';
  if (aux) {
    if (cfg.dry !== false) DRY_MODE = true;
    if (DRYRUN !== (cfg.dry !== false) || !cfg[cfg.mode] || (!DRYRUN && (cfg.submit_on !== true || env.BM_TF_SUBMIT !== '1'))) { const w = DRYRUN !== (cfg.dry !== false) || !cfg[cfg.mode] ? 'aux-mismatch' : 'submit-off-env';
      log('aux: ' + w); if (!DRY_MODE) await rpcR(cfg.mode === 'add' ? 'bm_ben_add_state' : 'bm_tx_out_state', { p_job: JOB, p_status: 'failed', p_ref: '', p_err: w, p_info: null });
      await rpcR('bm_job_finish', { p_id: JOB, p_st: 'failed', p_stop: w, p_sum: 'ما اتقدّمش: ' + w, p_report: null }); return 1; }
  }
  if (!aux && DRY_MODE && (cfg.mode !== 'dry' || !cfg.tx || !cfg.tx.benef)) { cfg.user = null; cfg.pw = null; log('dry: mode mismatch'); await rpcR('bm_job_finish', { p_id: JOB, p_st: 'failed', p_stop: 'dry-mismatch', p_sum: 'تجربة جافة: المهمة مش مهمة تجربة جافة', p_report: null }); return 1; }
  if (DRY_MODE) cfg.submit_on = false;
  R.mode = aux ? cfg.mode : DRY_MODE ? 'dry' : cfg.mode === 'tx' ? 'tx' : 'benef';
  if (DRY_MODE || aux) R.dry = { kind: '', steps: [], shots: [], refused: [], clicks: 0, allowed_clicks: [] };
  let base = null; try { base = new URL(cfg.base); } catch { /* */ }
  const local = base && DRY && ['127.0.0.1', 'localhost'].includes(base.hostname) && base.protocol === 'http:';
  if (!base || !(base.protocol === 'https:' || local)) { if (R.mode === 'tx') await txState('failed', '', 'bad-base'); await rpcR('bm_job_finish', { p_id: JOB, p_st: 'failed', p_stop: 'bad-base', p_sum: 'رابط صفحة الدخول غير صالح', p_report: null }); return 1; }
  ORIGIN = base.origin; R.host = base.host;
  const user = String(cfg.user || ''), pw = String(cfg.pw || ''); cfg.user = null; cfg.pw = null; addSecret(user); addSecret(pw);
  const tx = cfg.tx || null;
  TF_KIND = tx ? String(tx.kind || '') : ''; TF_TX = tx;
  if (tx) { if (R.dry) R.dry.kind = tx.kind; SHOT_SEC = [user, tx.from, String(tx.amount), Number(tx.amount).toFixed(2), Number(tx.amount).toLocaleString('en-US'), tx.reason, ...(tx.benef ? [tx.benef.acct, tx.benef.nick, tx.benef.name] : [])].map((x) => String(x == null ? '' : x).trim()).filter((x) => x.length >= 3); }
  if (tx) { addSecret(tx.from); addSecret(String(tx.amount)); addSecret(Number(tx.amount).toFixed(2)); if (tx.benef) for (const k of ['acct', 'id', 'nick', 'name']) addSecret(tx.benef[k]); if (tx.reason) addSecret(tx.reason);
    if (tx.benef) for (const x of N.acctForms(tx.benef.acct)) { addSecret(x); SHOT_SEC.push(x); } }   // (943) الآيبان ورقم الحساب شكلين لنفس السر
  if (aux) {
    const appBase = base.pathname.replace(/\/[^/]*$/, '');
    AUX = makeAux(cfg, { page: () => page, origin: () => ORIGIN, cif: () => CIF, appBase: () => appBase, R, env, Stop, REC, job: JOB, sleep, log, shot, dryNav, isLoginPage, findExact, formErrors, pageMsg, pageText, otpInputs, waitOtp, refOf, ensureNow, writeAmount, amountCheck, recPick, recPanelClose, newAchMark, bankState, pickNewBank,
      scrub: scrubOut, say: bankSay, addSecret, shotSec: (v) => SHOT_SEC.push(v), ownAccts: async () => { for (let w = 0; w < 6 && !DRY_ACCTS; w++) await sleep(500); if (!DRY_ACCTS && CIF) { try { const q = await apiGet('account/debit-account-summary/' + CIF); if (q.st < 400 && q.j) dryCapture('debit-account-summary', q.j); } catch (e) { if (e instanceof Stop) throw e; } } return DRY_ACCTS || []; },
      arm: (on) => { NET_ON = true; if (on) return page.evaluate(() => { try { sessionStorage.setItem('__bmdry', '1'); } catch (e) { /* */ } }).catch(() => {}); }, rpc: async (fn, b) => { const r = await rpc(fn, b); return r.data || { ok: false, err: 'rpc-' + r.status }; } });
    SHOT_SEC = [user, ...AUX.secrets()]; for (const x of AUX.secrets()) addSecret(x);
  }
  { const sw = await waitSyncFree(cfg.login_id);   // (935) قبل الدخول للبنك
    if (sw.polls > 1 || sw.err || sw.busy) R.sync_wait = sw;
    if (sw.busy) {
      log('refused: sync still running');
      if (R.mode === 'tx') { R.tx.st = 'failed'; R.tx.why = 'sync-busy'; await txState('failed', '', 'sync-busy'); }
      await rpcR('bm_job_finish', { p_id: JOB, p_st: 'failed', p_stop: 'sync-busy', p_sum: 'المزامنة شغالة — استنى وجرّب تاني', p_report: buildReport() });
      return 1;
    } }
  const LIMIT = (R.mode === 'tx' || (AUX && !DRY_MODE) ? 10 : 6) * 60e3;   // (930) التقديم من الشاشة: تعبئة + مراجعة + 3 د للرمز
  const wd = setTimeout(() => { timedOut = true; log('timeout'); }, LIMIT);
  const hard = setTimeout(() => { log('hard timeout'); process.exit(3); }, LIMIT + 120e3);
  process.on('SIGTERM', () => { timedOut = true; }); process.on('SIGINT', () => { timedOut = true; });
  let st = 'ok', stop = '', txFinal = '';
  try {
    browser = await (BR || launch());
    ctx = await browser.newContext({ locale: 'ar-EG', viewport: { width: 1366, height: 900 }, serviceWorkers: 'block' });
    ctx.setDefaultTimeout(30000);
    await ctx.route('**/*', guardRoute);
    if (DRY_MODE) await ctx.addInitScript(D.PAGE_GUARD);   // (761) حارس الضغط جوه الصفحة (بيتسلّح بعد الدخول)
    page = await ctx.newPage();
    page.on('request', onRequest); page.on('response', onResponse); pageHooks(page); mark('start');
    if (DRY_MODE || AUX || R.mode === 'tx') { page.on('request', onDryRequest); page.on('response', onDryResponse); }   // (930) + التقديم من الشاشة (كروت الحسابات من data[])
    try { await doLogin(base, user, pw); }
    catch (eL) {
      // (929b) البنك رد «success» بس الصفحة فضلت على الدخول (#470/#513 — عارض من البنك) ⇒ خروج + صفحة جديدة + 15 ث ⇒ محاولة دخول تانية **واحدة بس**
      if (!(eL instanceof Stop && eL.reason === 'login_failed' && eL.detail === 'still-on-login' && R.login.auth_http === 200 && /^success$/i.test(String(R.login.auth_msg || '').trim())) || timedOut) throw eL;
      const first = { detail: eL.detail, page_msg: R.login.page_msg || '', ms: Date.now() - T0 };
      log('login retry (still-on-login after auth success)');
      await doLogout();
      R.logout = { called: false };
      LOGGED_IN = false; AUTH_SENT = false; API_OK = 0; curPage = 'login-retry';
      for (const k of Object.keys(PROTO)) delete PROTO[k]; for (const k of Object.keys(AUTH_HDR)) delete AUTH_HDR[k];   // رؤوس الجلسة الأولى (التوكن القديم) ⇒ تتجاب من الجلسة الجديدة · الأسرار القديمة لسه في SECRETS للتنضيف
      try { await page.close(); } catch { /* */ }
      await ctx.clearCookies().catch(() => {});
      await sleep(Number(env.BM_TF_RETRY_MS) >= 0 && DRY ? Number(env.BM_TF_RETRY_MS) : 15000);
      page = await ctx.newPage();
      page.on('request', onRequest); page.on('response', onResponse); pageHooks(page);
      if (DRY_MODE || AUX || R.mode === 'tx') { page.on('request', onDryRequest); page.on('response', onDryResponse); }
      R.login = { st: 'not-run', retry: first };
      await doLogin(base, user, pw);
    }
    // ① المستفيدين من البنك ⇒ القاعدة (الجديد pending + تنبيه المدير)
    curPage = 'benef'; mark('login');
    const rows = await readBenef();
    const store = async () => { if (!rows.length) return;
      const sr = await rpcR('bm_benef_store', { p_job: JOB, p_login: Number(cfg.login_id || 0), p_rows: rows });
      R.benef.store = sr.data && sr.data.ok ? { new: sr.data.new, chg: sr.data.chg, re: sr.data.re, gone: sr.data.gone } : { err: String((sr.data && (sr.data.err || sr.data.code)) || sr.status).slice(0, 30) };
    };
    if (FAST && R.mode !== 'benef') PRE = store().catch((e) => { R.benef.store = { err: safeErr(e).slice(0, 30) }; }); else await store();   // (bnk954) الحفظ بالتوازي مع فتح الشاشة · المطابقة تحت بتستخدم rows من البنك مباشرة
    mark('benef');
    R.benef.st = 'ok'; log('benef rows=' + rows.length);
    if (R.mode !== 'tx' && !AUX && !(R.mode === 'dry' && TF_KIND !== 'ach')) await readBanks(Number(cfg.login_id || 0));   // (789) مش وقت تقديم حقيقي
    if (AUX) { curPage = 'aux'; const a = await AUX.run(rows); st = a.st; stop = a.stop; }   // (840)
    // (761) 🧪 التجربة الجافة: فتح الشاشة + التعبئة + وقوف قبل التأكيد (من غير OTP ولا تقديم ولا تغيير حالة الطلب)
    if (R.mode === 'dry') {
      curPage = 'dry';
      if (tx.benef.src === 'local') { const n0 = tx.kind !== 'ibm' ? newAchBad(tx, rows) : env.BM_TF_NEWBENE === '0' ? 'newbene-off-env' : N.newBeneBad(tx.benef) ? 'benef-new-bad-' + N.newBeneBad(tx.benef) : rows.some((b) => b.kind === 'ibm' && N.acctNum(b.acct) === N.acctNum(tx.benef.acct)) ? 'benef-linked' : ''; if (n0) R.dry.halt = n0; }   // (943)
      if (!R.dry.halt && modeWant(tx) === 'instant' && env.BM_TF_INSTANT === '0') R.dry.halt = 'instant-off-env';   // (V4.950)
      const okForm = R.dry.halt ? true : await dryRun(tx, base); mark('fill');
      if (!okForm) { st = 'failed'; stop = 'dry-no-form'; }
      else if (R.dry.halt) { st = 'stopped'; stop = 'dry-' + R.dry.halt; }   // (929b) مثلاً dry-account-no-match
    }
    // ② الطلب
    if (R.mode === 'tx') {
      curPage = 'tx';
      const UI = !!(tx && SUBMIT[tx.kind] && !SUBMIT[tx.kind].ep);   // (930) مفيش مسار API متسجّل ⇒ التقديم من الشاشة (الاختبارات القديمة بمسار وهمي بتفضل على الـAPI)
      const cap = Number(cfg.cap) > 0 ? Number(cfg.cap) : 200000;
      const nb = tx && tx.benef && tx.benef.src === 'local';   // (943)
      const common = () => UI ? (!SUBMIT[tx.kind] ? 'kind' : env.BM_TF_SUBMIT !== '1' ? 'submit-off-env' : cfg.submit_on !== true ? 'submit-off' : !(Number(tx.amount) > 0 && Number(tx.amount) <= cap) ? 'cap' : '')
        : submitReady(tx.kind, cfg.submit_on === true);   // آخر بوابة لكل الأنواع
      const nl = !!(nb && tx.kind === 'ach' && cfg.ach_new === true && UI), nlBad = nl ? newAchBad(tx, rows) : '';   // (V4.950) غير مسجّل + بنك محلي: p2.bm_tf_ach_new (مقفول افتراضياً). سليم ⇒ بيكمّل لكل الفحوص العامة تحت (المفاتيح والحد)
      const why0 = !tx || !tx.benef ? 'no-tx' : tx.kind === 'ach' && env.BM_TF_ACH !== '1' ? 'ach-off-env'
        : modeWant(tx) === 'instant' && env.BM_TF_INSTANT === '0' ? 'instant-off-env' : modeWant(tx) === 'instant' && !UI ? 'instant-ui-only'
        : nlBad ? nlBad
        : nl ? common()
        : nb && (tx.kind !== 'ibm' || tx.benef.kind !== 'ibm') ? 'ach-off' : nb && env.BM_TF_NEWBENE === '0' ? 'newbene-off-env' : nb && !UI ? 'newbene-ui-only' : nb && N.newBeneBad(tx.benef) ? 'benef-new-bad-' + N.newBeneBad(tx.benef)
        : nb && rows.some((b) => b.kind === 'ibm' && N.acctNum(b.acct) === N.acctNum(tx.benef.acct)) ? 'benef-linked'   // اتسجّل في البنك ⇒ نستخدم المسجّل
        : !nb && !rows.some((b) => b.kind === tx.benef.kind && b.id === tx.benef.id && b.acct === tx.benef.acct) ? 'benef-not-in-bank'
        : common();
      R.tx.ui = UI;
      if (why0) { R.tx.st = 'failed'; R.tx.why = why0; await txState('failed', '', why0); txFinal = 'failed'; log('tx not submitted: ' + why0); }
      else {
        let cut = null;
        const cutoff = async () => { try { const cr = await apiGet('outside-transfer/general/cutoff?transferType=' + (tx.kind === 'ibm' ? 'IBM' : 'ACH')); if (cr.st < 400 && cr.j) cut = String(cr.j.message || cr.j.time || '').replace(/\s+/g, ' ').slice(0, 200); R.tx.cutoff_http = cr.st; } catch (eC) { if (eC instanceof Stop) throw eC; R.tx.cutoff_err = safeErr(eC); } CUT.v = cut; };
        if (modeWant(tx) !== 'instant') { if (FAST && UI) PRE = Promise.all([PRE, cutoff().catch((e) => { if (e instanceof Stop) CUT.stop = e; R.tx.cutoff_err = safeErr(e); })]); else await cutoff(); }
        if (!UI && PRE) await PRE;
        if (UI) {
          const r = await uiSubmit(tx, base, cut); mark('after');
          R.tx.st = r.st === 'otp-timeout' ? 'otp-timeout' : r.st; R.tx.why = r.why || ''; R.tx.writes = SUB.writes;
          if (r.st === 'submitted') { R.tx.has_ref = !!r.ref; const s2 = await txState('submitted', r.ref || '', ''); if (!s2.ok) R.tx.state_err = String(s2.err || '').slice(0, 30); }
          else if (!r.noState) await txState(r.st === 'unknown' ? 'unknown' : 'failed', '', r.err || r.why || r.st);
          txFinal = R.tx.st;
        } else {
        const s1 = await txState('otp_wait', '', '', cut ? { cutoff: cut } : null);
        if (!s1.ok) { R.tx.st = 'failed'; R.tx.why = String(s1.err || 'state').slice(0, 30); txFinal = 'failed'; log('otp_wait refused: ' + R.tx.why); }
        else {
          log('waiting for OTP');
          const otp = await waitOtp();
          if (!otp) {
            R.tx.st = R.otp.stop ? 'cancelled' : 'otp-timeout'; R.tx.why = R.otp.stop || '';
            if (!R.otp.stop) await txState('failed', '', 'otp-timeout');
            txFinal = R.tx.st;
          } else {
            try {
              const sr = await submitTransfer(tx.kind, SUBMIT[tx.kind].body(tx, CIF), otp, cfg.submit_on === true);
              if (sr.st < 400) { R.tx.st = 'submitted'; R.tx.has_ref = !!sr.ref; await txState('submitted', sr.ref, ''); }
              else if (sr.st >= 500 || sr.st === 0) { R.tx.st = 'unknown'; await txState('unknown', '', 'bank-http-' + sr.st); }
              else { R.tx.st = 'failed'; R.tx.why = 'bank-http-' + sr.st; await txState('failed', '', R.tx.why); }
            } catch (eS) {
              const posted = !!(eS && eS.posted);
              R.tx.st = posted ? 'unknown' : 'failed'; R.tx.why = eS instanceof Stop ? eS.reason : safeErr(eS).slice(0, 60);
              await txState(R.tx.st, '', R.tx.why);
              if (eS instanceof Stop) throw eS;
            }
            txFinal = R.tx.st;
          }
        }
        }   // (930) !UI
      }
      if (txFinal && txFinal !== 'submitted') { st = 'failed'; stop = R.tx.why || txFinal; }
    }
  } catch (e) {
    if (e instanceof Stop) { st = 'stopped'; stop = e.reason; R.stop = { reason: e.reason, detail: String(e.detail || '').slice(0, 60), page: curPage }; if (R.login.st === 'not-run') R.login.st = e.reason; }
    else { st = 'failed'; stop = timedOut ? 'timeout' : 'error'; R.stop = { reason: stop, detail: safeErr(e), page: curPage }; if (R.login.st === 'not-run') R.login.st = 'error'; }
    if (R.benef.st === 'not-run') R.benef.st = 'skip';
    // الطلب لسه ما اتقدّمش (أو اتقدّم والنتيجة مش معروفة) ⇒ حالته في القاعدة
    if (R.mode === 'tx' && !txFinal) { const posted = !!R.tx.posted || !!SUB.final; R.tx.writes = SUB.writes; R.tx.st = posted ? 'unknown' : 'failed'; await txState(R.tx.st, '', 'stop:' + stop).catch(() => {}); }
    log('stop: ' + stop);
  } finally {
    ARM = null;
    if (PRE) await Promise.race([PRE, sleep(30000)]).catch(() => {});
    if (UPS.length) await Promise.race([Promise.all(UPS), sleep(20000)]).catch(() => {});
    if (R.dry) { R.dry.tm = tmOut(); if (FAST) R.dry.fw = { hit: FW.hit, cap: FW.cap }; R.dry.page_blocked = R.dry.page_blocked ?? (page && !page.isClosed() ? await page.evaluate(() => window.__bmdryBlocked || 0).catch(() => -1) : -1); NET_ON = false; R.dry.net = [...NET.values()]; }
    await doLogout().catch((eL) => { R.logout.err = safeErr(eL); });   // دايماً
    try { if (browser) await browser.close(); } catch { /* */ }
  }
  if (R.dry && R.dry.shots.length) await dryCleanup();
  clearTimeout(wd);
  if (st === 'ok' && R.logout.verified === 'no') { st = 'failed'; stop = 'logout_unverified'; }
  const rep = buildReport();
  const f = await rpcR('bm_job_finish', { p_id: JOB, p_st: st, p_stop: stop, p_sum: summary(st, stop), p_report: rep });
  clearTimeout(hard);
  log('finish ' + st + (stop ? ' (' + stop + ')' : '') + ' saved=' + !!(f.data && f.data.ok) + ' leak_fixed=' + rep.leak_fixed);
  return st === 'ok' ? 0 : 1;
}

main().then((c) => process.exit(c), (e) => { log('fatal ' + safeErr(e)); process.exit(1); });
