// (V4.926 · vat926 · 747) ⬆ «جهّز الإقرار على الموقع» — نموذج 10 ض.ق.م على «موقع الإقرارات الضريبية» (SAP UI5 · ZETA_MCFAPP). قرار المالك 22/12 (الخطوة 4).
//  بيتشغّل من vat-return.yml (workflow_dispatch بـ job_id من دالة الحافة bm — kind 'vat'). على نمط tools/bm/bank_transfer.mjs.
//  الخطوات: vat_job_claim (الفترة + الملفين) ⇒ vat_cred(p_job) (مرة واحدة) ⇒ Chromium headless + **الحارس على كل طلب** (guard.mjs — fail-closed)
//   ⇒ الدخول (التحويل لـKeycloak auth.eta.gov.eg — الخانات من الصفحة) ⇒ كارت «التزامات التقديم» ⇒ #/filing_obligations ⇒ صف «نموذج 10» للفترة (مقدّم قبل كده ⇒ وقوف من غير أي حاجة)
//   ⇒ (V4.942 · تسجيل المالك 23/12 — tools/vat/PORTAL_MAP.md) الصف بالـindex من الداتا (__item…-idFilingObligationsTable-N) · الفترة مش في «لم يتم التقديم» ⇒ الفلتر «الكل» عشان نفرّق متقدّم/مش موجود
//   ⇒ نافذة «أختر النموذج» (Select فيه نموذج 10 ⇒ «موافق») ⇒ #/Form/VTF1 ⇒ نافذة «يرجى الإنتباه» ⇒ **«لا»** دايماً («نعم» = طريقة المرفقات وبتخفي تبويبات الجداول)
//   ⇒ (مسودة موجودة ⇒ التعديل على نفس FormBundleID بس) ⇒ تبويب «المشتريات» ثم «المبيعات»: «تحميل» ⇒ نافذة «تحديد ملف» (FileUploader csv) ⇒ «تحميل» جواها ⇒ «التحقق» (RuleID 01؛ أخطاء الشيت ⇒ نافذة بتتقري متخفية وتتقفل)
//   ⇒ «حفظ المسودة» = **مسودة بس** (الحارس بيمنع أي StatusID غير DRAFT) ⇒ الخانات (FormData من رد التحقق، والموديلات احتياطي) + رسائل التحقق ⇒ الخروج (دايماً) ⇒ vat_job_done.
//  ممنوع: «تقديم» · تبويب المرفقات (إضافة مرفق بتحفظ مسودة لوحدها) · أي DELETE/كيان تاني. التقديم خطوة المالك بنفسه على الموقع.
//  تقوية المتصفح (المراجعة الأمنية): G.launchCtx (preload مقفول + DNS للموقع/الدخول بس) · G.hardenCtx (beacon/keepalive/fetchLater + WebSocket) · الكتابة بـroute.fetch
//   من غير تحويلات (3xx ⇒ منع إلا تحويل الدخول لـGET مسموح) · طلب محوَّل مش GET / كتابة من غير route ⇒ وقف · رسالة تأكيد فيها «تقديم» ⇒ وقف confirm_danger.
//  الأمان: مفيش أي سر/رقم تسجيل كامل/رقم حساب في السجل أو التقرير (آخر 4 بس) · أسماء/أرقام العملاء من الملفين بتتشال من نصوص الرسائل · التقرير بأسماء selectors/requests من غير قيم.
//  اختبار محلي: tools/vat/dryrun_test.mjs (موقع + قاعدة وهميين — mock_site.mjs) — VAT_DRY=1 بيسمح بـ http://127.0.0.1 / localhost بس.
import { createRequire } from 'node:module';
import fs from 'node:fs';
import * as G from './guard.mjs';
import * as PM from './pay_map.mjs';

const env = process.env;
const require = createRequire(import.meta.url);
const SB_URL = (env.SB_URL || '').replace(/\/+$/, ''), SB_KEY = env.SB_KEY || '';
const DRY = env.VAT_DRY === '1';
const JOB = Number(env.JOB_ID || 0);
const T0 = Date.now();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const APP_PATH = '/sap/bc/ui5_ui5/sap/ZETA_MCFAPP/index.html';
const SITE_URL = DRY && env.VAT_DRY_SITE ? env.VAT_DRY_SITE : 'https://fpascs.eta.gov.eg:44300' + APP_PATH;
const GCFG = { ...(DRY ? { dry: true, site: ['127.0.0.1'], auth: ['localhost'] } : { site: G.SITE_HOSTS, auth: G.AUTH_HOSTS }), requireAcct: true, acct: '', period: '' };   // acct/period بيتثبتوا على المهمة
const MS = DRY ? (Number(env.VAT_MS) || 0.4) : 1;   // الاختبار بيقصّر الانتظار (VAT_MS=1 لقياس الأزمنة الحقيقية ضد الموقع الوهمي — V4.962)
const POLL = 150;
// (V4.964 · pay964) «📤 رفع إقرار المرتبات الشهري (مسودة)» — مهمة kind=paydraft: الدخول لموقع الإقرارات ⇒ منظومة المرتبات (uptp · SSO) ⇒ نموذج U001 للفترة ⇒ جدول العاملين ⇒ «التحقق» ⇒ «حفظ المسودة» بس
let PAYD = false, SUBJ = null, TICKET = null, SUB_SHUT = false;   // (904) SUBJ = طلب التقديم المؤكَّد من المدير (المسودة + الأرقام + أنواع التحذيرات المؤكَّدة) · TICKET = تذكرة الضغطة الواحدة (guard.mjs submitTicket)
const subKind = () => (PAYD ? 'pay' : 'vat'), subC = () => (PAYD ? G.PAY_SUBMIT : G.VAT_SUBMIT), subForm = () => (PAYD ? PM.PAY_FORM.form : G.PIN_CONST.FormBundleTypeID);
const PAY_URL = DRY ? (env.VAT_DRY_PAYROLL || '') : 'https://' + G.PAY_HOSTS[0] + G.PAY_APP_PATH + '?sap-client=300&sap-language=AR';
const PAY_HOSTS_RT = DRY ? (env.VAT_DRY_PAYROLL ? [new URL(env.VAT_DRY_PAYROLL).hostname] : []) : G.PAY_HOSTS;
const isPay = (u) => { try { return PAY_HOSTS_RT.includes(new URL(u).hostname); } catch { return false; } };   // (V4.962 · vat962) فترة الاستطلاع في waitFor/stableN (كانت 300) — الانتظار بالحدث مش بالنوم

// ===== حجب القيم من كل المخرجات =====
const SECRETS = new Set();
const rawOut = process.stdout.write.bind(process.stdout), rawErr = process.stderr.write.bind(process.stderr);
const NID_RE = /[0-9](?:[ -]?[0-9]){13}/g;   // (مراجعة 863) أي 14 رقم ورا بعض (حتى بمسافات/شُرَط) ⇒ بيتشال من السجل
const scrubOut = (s) => { let o = String(s); for (const x of SECRETS) if (x && o.includes(x)) o = o.split(x).join('***'); return o.replace(NID_RE, '#'); };
// (مراجعة 863) مهمة المرتبات: السجل العام سطر الحالة الأخير بس (finish/fatal/hard timeout) — أي سطر تاني من السكربت أو المتصفح بيتشال
const payQuiet = (s) => PAYD && !/^\[vat\] (finish|fatal|hard timeout|skip)/.test(String(s));
process.stdout.write = (s, ...a) => (payQuiet(s) ? true : rawOut(scrubOut(s), ...a));
process.stderr.write = (s, ...a) => (payQuiet(s) ? true : rawErr(scrubOut(s), ...a));
function addSecret(v, min = 4) { const s = String(v == null ? '' : v).trim(); if (s.length >= min && !/^(true|false|null|DRAFT|EG|EA|EGP)$/i.test(s)) SECRETS.add(s); }
const log = (s) => console.log('[vat] ' + s);
const safeErr = (e) => scrubOut(String((e && (e.name + ': ' + e.message)) || e)).split('\n')[0].replace(/https?:\/\/\S+/g, '<url>').replace(/\d{4,}/g, '#').slice(0, 140);
const tail4 = (s) => { const d = String(s || ''); return d ? '…' + d.slice(-4) : ''; };

async function rpc(fn, body) {
  const r = await fetch(`${SB_URL}/rest/v1/rpc/${fn}`, { method: 'POST', headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  let data = null; try { data = await r.json(); } catch { /* */ }
  return { ok: r.ok, status: r.status, data };
}
async function rpcR(fn, body, tries = 3) {   // النتيجة: 3 محاولات لو 5xx/انقطاع (زي bmfix)
  let last = null;
  for (let i = 0; i < tries; i++) {
    try { last = await rpc(fn, body); if (last.status < 500) return last; log('rpc ' + fn + ' http ' + last.status + ' (try ' + (i + 1) + ')'); }
    catch (e) { last = { ok: false, status: 0, data: null }; log('rpc ' + fn + ' net-error (try ' + (i + 1) + ')'); }
    if (i < tries - 1) await sleep(2000 * (i + 1));
  }
  return last;
}

// ===== الحالة + التقرير =====
let ctx = null, page = null, timedOut = false, LOGGED_IN = false, curPage = 'start';
let JOBD = null, PID = '', ACCT = '';
const R = { v: 1, kind: 'vat', pay: null, job: JOB, period_id: '', ym: '', rin: '', acct: '', host: '', steps: [], login: { st: 'not-run' }, obl: {}, bundle: {}, upload: {}, validate: {}, save: {},
  site: null, msgs: [], guard: { blocked: [], allowed: {}, blocked_names: {}, redirects: [], unrouted: [], ws: 0, fi: {}, apis: {} }, reqs: {}, ui: {}, logout: { called: false }, result: '', stop: null, trail: [], diag: null };
class Stop extends Error { constructor(reason, detail = '') { super(reason); this.reason = reason; this.detail = detail; } }
// (V4.988 · 893) الخطوات أول بأول لشريط التقديم في البرنامج: اسم الخطوة وعدد الصفوف بس ⇒ قاعدتنا (vat_job_step) — من غير أي طلب للموقع ولا بيانات. ما بيوقّفش المهمة ولا بيستناها: أي خطأ أو 404 (الملف مش مطبَّق) ⇒ يتقفل لوحده
let PROG_ON = true, progQ = Promise.resolve();
const PROG_S = /^(login|obl_tile|form|bundle|clear_p|clear_s|upload_p|upload_s|signer|validate|save|read|pay_enter|upload_emp|calc|pay_verify|sub_open|sub_check|sub_press|sub_read)$/;
function prog(s, ok, extra) {
  if (!PROG_ON || !PROG_S.test(s) || !JOB || !SB_URL || !SB_KEY) return; const n = extra && Number.isInteger(extra.n) ? extra.n : extra && Number.isInteger(extra.rows) ? extra.rows : null;
  progQ = progQ.then(async () => {
    if (!PROG_ON) return;
    const r = await fetch(`${SB_URL}/rest/v1/rpc/vat_job_step`, { method: 'POST', signal: AbortSignal.timeout(4000), headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ p_id: Number(JOB), p_s: s, p_ok: !!ok, p_n: n }) });
    if (!r.ok) PROG_ON = false; else { const d = await r.json().catch(() => null); if (d && d.err === 'off') PROG_ON = false; }
  }).catch(() => { PROG_ON = false; });
}
const step = (s, ok, extra) => { R.steps.push({ s, ok: !!ok, t: Math.round((Date.now() - T0) / 1000), ms: Date.now() - T0, ...(extra || {}) }); prog(s, ok, extra); };   // (962) ms لقياس كل خطوة بدقة
const bump = (o, k) => { o[k] = (o[k] || 0) + 1; };

// ===== الحارس =====
let WRITE_BLOCKED = 0, TRIP = '';
const SSO = { kcPost: 0, acs: 0, acsBlocked: '', appBlocked: '' };   // (931) أدلة الدخول (عدد بس — من غير قيم)
const SAVE_WAIT = { on: false };
const ROUTED = new WeakSet();
function noteBlock(b) {
  const k = JSON.stringify(b), have = R.guard.blocked.find((x) => x.k === k);
  if (have) have.n++; else if (R.guard.blocked.length < 40) R.guard.blocked.push({ ...b, n: 1, k });
}
function trip(why) { if (!TRIP) { TRIP = String(why).slice(0, 60); log('TRIP ' + TRIP); } WRITE_BLOCKED++; }   // وقف فوري (بيتشيك في كل خطوة)
function pinDraft(id) {   // المسودة بتتثبت مرة واحدة — أي معرّف تاني بعد كده ⇒ وقف
  const v = String(id || ''); if (!v) return;
  if (!GCFG.draftId) { GCFG.draftId = v; R.bundle.draft_id = v; } else if (GCFG.draftId !== v) trip('draft-changed');
}
// (903) أي خطأ جوه الحارس ⇒ الطلب يتمنع (عمره ما يعدّي) والسكربت يكمّل لـvat_job_done. رد اتشال/متصفح بيتقفل = عادي · أي خطأ تاني ⇒ وقف زي أي منع
const safeRoute = (route) => guardRoute(route).catch(async (e) => {
  await route.abort('failed').catch(() => {});
  if (!/disposed|has been closed/i.test(String(e && e.message))) { trip('route-error'); log('guard error: ' + safeErr(e)); }
});
async function guardRoute(route) {
  const rq = route.request(); ROUTED.add(rq);
  let body = null; try { body = rq.postDataBuffer(); } catch { body = null; }
  let sub = false;   // (904) الطلب الوحيد المسموح بحالة SUBMITTED: بعد ضغطة المدير المؤكَّدة · مرة واحدة · نفس المسودة/الشركة/الشهر — وأي طلب تاني بيكمّل على الحارس العادي زي ما هو
  if (SUBJ && TICKET && TICKET.pressed && !/^(GET|HEAD)$/i.test(rq.method())) {   // (مراجعة 2) بعد الضغطة: ولا كتابة وقت قراءة النتيجة أو بعد مهلة المهمة · وFormBundleRules بنفس FormProcess بتاع الحساب بس
    const q = { method: rq.method(), url: rq.url(), headers: rq.headers(), body }, rw = G.submitRulesVerdict(q, TICKET), sh = (SUB_SHUT && curPage !== 'logout') || timedOut ? !G.check(q, GCFG).readOnly : false;
    if (rw || sh) { noteBlock({ m: rq.method(), p: G.maskUrl(rq.url()), rule: rw ? 'sub:rules-' + rw : 'sub:shut', ops: [], q: 0, pg: curPage }); if (rw) { R.submit.why = R.submit.why || 'rules:' + rw; trip('submit:rules-' + rw); } log('BLOCK ' + rq.method() + ' (sub)'); return route.abort('blockedbyclient'); }
  }
  if (SUBJ && TICKET && TICKET.pressed && !TRIP && !timedOut && rq.method() !== 'GET') { const v = G.submitVerdict({ method: rq.method(), url: rq.url(), headers: rq.headers(), body }, GCFG, TICKET); sub = v.ok; if (sub) { R.submit.sent = true; R.submit.out = 'unknown'; R.submit.req = { m: rq.method(), p: G.maskUrl(rq.url()) }; } else if (v.why !== 'not-submit') R.submit.why = String(v.why).slice(0, 40); }
  if (SUBJ && !PAYD && !sub && !/^(GET|HEAD)$/i.test(rq.method())) {   // (904) مهمة تقديم ق.م: ولا كتابة على النماذج غير طلب التقديم نفسه (ولا حتى مسودة) · وبعد أي وقف ولا كتابة تانية
    const why = TRIP ? 'sub:after-trip' : G.check({ method: rq.method(), url: rq.url(), headers: rq.headers(), body }, GCFG).ops.some((o) => o.ent === 'FormBundles' && o.m !== 'GET' && o.m !== 'HEAD') ? 'sub:bundle-write' : '';
    if (why) { noteBlock({ m: rq.method(), p: G.maskUrl(rq.url()), rule: why, ops: [], q: 0, pg: curPage }); if (!TRIP) trip('submit:' + why); log('BLOCK ' + rq.method() + ' (' + why + ')'); return route.abort('blockedbyclient'); }
  }
  if (PAYD && !sub) {   // (964) فوق الحارس العادي: أي شكل تقديم/توقيع/دفع ⇒ منع + وقف المهمة (submit_blocked) · القراءة باسم خطر ⇒ منع هادي
    const hc = G.payHardCheck({ method: rq.method(), url: rq.url(), headers: rq.headers(), body });
    if (hc.why) { const b = { m: rq.method(), p: G.maskUrl(rq.url()), rule: 'pay:' + hc.why, ops: [], q: hc.quiet ? 1 : 0, pg: curPage }; noteBlock(b);
      if (hc.quiet) bump(R.guard, 'quiet_blocked'); else { R.pay.submit_blocked = (R.pay.submit_blocked || 0) + 1; R.pay.submit_why = hc.why.slice(0, 40); trip('submit:' + hc.why); }
      log('BLOCK ' + rq.method() + ' ' + b.p + ' (' + b.rule + ')'); return route.abort('blockedbyclient'); }
    if (TRIP && !/^(GET|HEAD)$/i.test(rq.method())) { noteBlock({ m: rq.method(), p: G.maskUrl(rq.url()), rule: 'pay:after-trip', ops: [], q: 0, pg: curPage }); log('BLOCK after trip ' + rq.method()); return route.abort('blockedbyclient'); }   // بعد أي وقف: ولا كتابة تانية (حتى المسودة)
  }
  const res = sub ? { ok: true, rule: 'pay-submit', kind: 'site', m: rq.method(), p: G.maskUrl(rq.url()), ops: [], names: [] } : G.check({ method: rq.method(), url: rq.url(), headers: rq.headers(), body }, GCFG);
  for (const o of res.ops) bump(R.reqs, G.opBrief(o));
  if (PAYD && res.ok) {   // (964) الكتابة على النماذج: على منظومة المرتبات بس · وFormBundles بعد ضغط «حفظ المسودة» بس (مفيش حفظ تلقائي في نص الطريق)
    const w = res.ops.filter((o) => o.ok && o.m !== 'GET' && o.m !== 'HEAD' && /^(FormBundles|FormBundleRules)$/.test(o.ent));
    const why = w.length && !isPay(rq.url()) ? 'pay-site-write' : w.some((o) => o.ent === 'FormBundles') && !SAVE_WAIT.on ? 'pay-bundle-outside-save' : '';
    if (why) { noteBlock({ m: res.m, p: res.p, rule: why, ops: w.map(G.opBrief).slice(0, 4), q: 0, pg: curPage }); trip(why); log('BLOCK ' + res.m + ' ' + res.p + ' (' + why + ')'); return route.abort('blockedbyclient'); }
  }
  if (curPage === 'login') {   // (931) دليل الدخول: Keycloak قبل البيانات ⇒ بيبعت SAMLResponse لمسار /sap/saml2/ على الموقع
    let pth = ''; try { pth = new URL(rq.url()).pathname; } catch { /* */ }
    if (res.kind === 'auth' && res.rule === 'kc-login') SSO.kcPost++;
    if (res.kind === 'site' && rq.method() === 'POST' && /^\/sap\/saml2\//.test(pth)) { if (res.ok) SSO.acs++; else SSO.acsBlocked = res.rule + ':' + pth.split('/').slice(0, 5).join('/').replace(/\d{4,}/g, '#'); }
    if (res.kind === 'site' && rq.method() === 'POST' && pth === G.APP_PATH && !res.ok) {   // (932) رجوع SAP لمدخل التطبيق اتمنع ⇒ أسماء الحقول بس (من غير قيم) للتشخيص
      SSO.appBlocked = res.rule; let b = ''; try { b = rq.postData() || ''; } catch { /* */ }
      R.login.app_post = { rule: res.rule, keys: G.formKeys(b), ct: String(rq.headers()['content-type'] || '').split(';')[0].slice(0, 40), len: b.length };
    }
  }
  if (res.ok && res.rule === 'app-entry') {   // (932) التنقّل الرئيسي بس (مش fetch/iframe)
    let top = false; try { top = rq.isNavigationRequest() && rq.frame() === page.mainFrame(); } catch { /* */ }
    if (!top) { noteBlock({ m: res.m, p: res.p, rule: 'app-entry-not-top', ops: [] }); WRITE_BLOCKED++; log('BLOCK POST app entry (not top-level navigation)'); return route.abort('blockedbyclient'); }
    GCFG.appPost = (GCFG.appPost || 0) + 1; R.login.app_entry = GCFG.appPost;
  }
  // (934) سجل كل طلبات الموقع (غير الملفات الثابتة) بالترتيب: الوقت/الصفحة/المسار المخفي/القاعدة/أسماء العمليات — من غير قيم
  if (res.kind === 'site' && res.rule !== 'static' && R.trail.length < 90) R.trail.push({ t: Math.round((Date.now() - T0) / 1000), pg: curPage === 'login' && (GCFG.appPost || GCFG.acsOk) && res.rule !== 'saml-acs' && res.rule !== 'app-entry' ? 'app' : curPage,   // (935) بعد رجوع SAP للتطبيق = «app»
    m: res.m, p: res.p.replace(/^[^/]*/, ''), r: res.rule, ok: res.ok, ...(res.ops.length ? { ops: res.ops.slice(0, 5).map(G.opBrief) } : {}) });
  if (!res.ok) {
    // (933) قراءة ممنوعة (GET/HEAD أو batch كله GET) أو دومين تالت ⇒ إلغاء الطلب وتسجيله من غير وقف — الكتابة بس هي اللي بتوقف المهمة
    const quiet = !(res.kind === 'site' && res.m !== 'GET' && res.m !== 'HEAD' && !res.readOnly);
    noteBlock({ m: res.m, p: res.p, rule: res.rule, ops: res.ops.filter((o) => !o.ok).map(G.opBrief).slice(0, 5), q: quiet ? 1 : 0, pg: curPage });
    for (const nm of res.names || []) bump(R.guard.blocked_names, nm);
    if (!quiet) WRITE_BLOCKED++;
    else bump(R.guard, 'quiet_blocked');
    log('BLOCK ' + res.m + ' ' + res.p + ' (' + res.rule + ')');
    return route.abort('blockedbyclient');
  }
  bump(R.guard.allowed, res.kind + ':' + res.rule); if (SUBJ && TICKET && TICKET.pressed && res.kind !== 'local' && !/^(GET|HEAD)$/i.test(rq.method()) && !res.readOnly) { R.submit.left = (R.submit.left || 0) + 1; if (!res.ops.length || res.ops.some((o) => o.ent !== 'FormBundleRules')) R.submit.left_other = (R.submit.left_other || 0) + 1; }   // (904) طلب كتابة خرج بعد الضغطة ⇒ «ما اتقدّمش» ما بقتش ممكنة
  if (res.ops.some((o) => o.ok && o.rule === 'draft-create')) GCFG.created = true;   // إنشاء مسودة مرة واحدة بس في التشغيل
  if (res.kind === 'local') return route.continue();
  // كل طلب (GET كمان) بيتبعت من هنا من غير متابعة تحويلات (Playwright ما بيعملش route للطلب المحوَّل):
  //  3xx ⇒ لو navigation والوجهة مسموحة عند الحارس (GET بأي تحويل · كتابة: POST الدخول بس و301/302/303) ⇒ صفحة 200 فيها location.replace(<الوجهة>)
  //  فالخطوة الجاية طلب جديد بيعدّي على الحارس (والكوكيز بتتحفظ من route.fetch + هيدر Set-Cookie). أي تحويل تاني ⇒ منع.
  const m = rq.method(), isRead = m === 'GET' || m === 'HEAD';
  let resp;
  try { resp = await route.fetch({ maxRedirects: 0 }); } catch (e) { return route.abort('failed').catch(() => {}); }
  const st = resp.status();
  if ((res.rule === 'direct:metadata' || res.rule === 'ro-meta') && st === 200) {   // (933/934) أسماء EntitySets/FunctionImports (+HttpMethod) من $metadata قبل ما الصفحة تشوفه
    try { const pth = new URL(rq.url()).pathname, srv = (/\/sap\/opu\/odata\/(?:sap|IWBEP)\/([A-Za-z0-9_]+)\/\$metadata$/.exec(pth) || [])[1];
      if (srv) { const t = (await resp.body()).toString('utf8'); GCFG.sets = GCFG.sets || {}; GCFG.fi = GCFG.fi || {}; GCFG.fim = GCFG.fim || {};
        GCFG.sets[srv] = new Set(G.entitySets(t)); GCFG.fi[srv] = new Set(G.functionImports(t)); GCFG.fim[srv] = G.functionImportMethods(t);
        R.guard.sets = R.guard.sets || {}; R.guard.sets[srv] = GCFG.sets[srv].size;
        const ok = G.FI_GET_OK[srv]; if (ok) { R.guard.fim = R.guard.fim || {}; R.guard.fim[srv] = Object.fromEntries([...ok].map((n) => [n, GCFG.fim[srv][n] === undefined ? '-' : GCFG.fim[srv][n] || '?'])); } } } catch { /* */ }
  }
  if (res.rule === 'saml-acs' && st < 400) GCFG.acsOk = (GCFG.acsOk || 0) + 1;   // (932) استقبال SAML نجح ⇒ رجوع واحد لمدخل التطبيق مسموح
  if ([301, 302, 303, 307, 308].includes(st)) {
    let to = ''; try { to = new URL(resp.headers().location || '', rq.url()).href; } catch { /* */ }
    const tc = to ? G.check({ method: 'GET', url: to, headers: {}, body: null }, GCFG) : { ok: false, rule: 'no-location', p: '' };
    let nav = false; try { nav = rq.isNavigationRequest(); } catch { /* */ }
    const login = ['saml-acs', 'kc-login', 'logoff', 'app-entry'].includes(res.rule);
    const ok = nav && tc.ok && (isRead || (login && [301, 302, 303].includes(st)));
    if (R.guard.redirects.length < 30) R.guard.redirects.push({ m, p: res.p, st, to: tc.p || '', nav, ok });
    if (ok) {
      const sc = resp.headersArray().filter((x) => x.name.toLowerCase() === 'set-cookie').map((x) => x.value);
      const headers = { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }; if (sc.length) headers['set-cookie'] = sc.join('\n');
      return route.fulfill({ status: 200, headers, body: '<!doctype html><meta charset="utf-8"><script>location.replace(' + JSON.stringify(to).replace(/</g, '\\u003c') + ')</script>' });
    }
    noteBlock({ m, p: res.p, rule: 'redirect-' + st + (nav ? '' : '-sub') + (tc.ok ? '' : ':' + tc.rule), ops: [] });
    for (const nm of tc.names || []) bump(R.guard.blocked_names, nm);
    if (res.kind === 'site' && !isRead) WRITE_BLOCKED++;
    log('BLOCK redirect ' + st + ' after ' + m + ' ' + res.p);
    return route.abort('blockedbyclient');
  }
  return route.fulfill({ response: resp });
}
// طلبات ما عدّتش على route: التحويلات (Playwright ما بيعملش route للطلب المحوَّل) وأي preload — بتتسجّل، والكتابة/OData الممنوع ⇒ وقف
function onRequest(rq) {
  try {
    if (!rq.redirectedFrom()) return;
    const m = rq.method(), c = G.check({ method: m, url: rq.url(), headers: {}, body: null }, GCFG);
    if (R.guard.redirects.length < 30) R.guard.redirects.push({ m, p: c.p, st: 'follow', ok: false });
    // المفروض ما يحصلش خالص (كل التحويلات بتتعمل location.replace) ⇒ أي تحويل native = حاجة عدّت من غير الحارس
    if (m !== 'GET') return trip('redirect-' + m);
    if (!c.ok) trip('redirect-get:' + c.rule);
  } catch { /* */ }
}
// (903) طلبات الحساب (FormBundleRules) اللي لسه ما ردّتش · pageTurn = الصفحة نفسها خلّصت اللي في طابورها (الرد بيوصلنا قبل ما كود الصفحة يستخدمه)
const RULES_OUT = new Set(), rulesReq = (rq) => { try { return rq.method() === 'POST' && G.hostKind(rq.url(), GCFG) === 'site' && /FormBundleRules/.test(rq.url() + (rq.postData() || '')); } catch { return false; } };
const pageTurn = () => page.evaluate(() => new Promise((r) => setTimeout(() => setTimeout(r, 0), 0))).catch(() => {});
function onSettled(rq) {
  RULES_OUT.delete(rq);
  try {
    if (ROUTED.has(rq) || rq.redirectedFrom()) return;
    const kind = G.hostKind(rq.url(), GCFG); if (kind === 'local') return;
    if (R.guard.unrouted.length < 20) R.guard.unrouted.push({ m: rq.method(), p: G.maskUrl(rq.url()), kind });
    if (rq.method() !== 'GET' || (kind === 'site' && !G.check({ method: 'GET', url: rq.url(), headers: {}, body: null }, GCFG).ok)) trip('unrouted-' + rq.method());
  } catch { /* */ }
}

// ===== التقاط ردود OData (من غير قيم في السجل) =====
const NET = { sub: null, obl: null, bundles: null, rule01: null, save: null, saveErr: null, acctSeen: false };
function odataD(txt) { try { const j = JSON.parse(txt); return j && j.d !== undefined ? j.d : j; } catch { return null; } }
function onAcct(path, okResp) {   // رقم الحساب بيتثبت بس من قراءة ناجحة لـERP_FMCA_MC_SRV/Accounts('…')/FilingObligations|FormBundles ⇒ الحارس (AccountID + Accounts('…') في الكتابة)
  const a = G.acctPinFrom(path);   //  قبل التثبيت أي كتابة ممنوعة (no-acct) · بعده أي Accounts('…') تاني في OData ⇒ وقف
  if (a && !ACCT && okResp) { ACCT = a; GCFG.acct = ACCT; addSecret(ACCT); R.acct = tail4(ACCT); return; }
  const o = /\/sap\/opu\/odata\/.*Accounts\('([^']{1,40})'\)/.exec(path); if (ACCT && o && o[1] !== ACCT) trip('acct-changed');
}
function takeOp(op, resp, base = '') {   // base = مسار الخدمة لعمليات الـ$batch (مساراتها نسبية)
  const path = (() => { try { return new URL(op.url, 'http://x' + (base || '/')).pathname; } catch { return String(op.url); } })();
  const m0 = String(op.method || '').toUpperCase(); onAcct(path, m0 === 'GET' && resp && resp.status >= 200 && resp.status < 300);
  const ent = G.entityOf(path), ov = Object.entries(op.headers || {}).find(([k]) => k.toLowerCase() === 'x-http-method');
  const m = String((ov && ov[1]) || op.method).toUpperCase();
  let rb = {}; try { rb = JSON.parse(op.body || '{}'); } catch { /* */ } const rd = (rb && rb.d) || rb || {};
  const d = resp ? odataD(resp.body) : null;
  if (ent === 'FilingObligations' && m === 'GET' && d) NET.obl = Array.isArray(d.results) ? d.results : Array.isArray(d) ? d : [];
  else if (ent === 'FormBundles' && m === 'GET' && d) NET.bundles = Array.isArray(d.results) ? d.results : d.FormBundleID !== undefined ? [d] : [];
  else if (ent === 'FormBundleRules' && rd.RuleID === '01') NET.rule01 = NET.rule = { id: '01', st: resp ? resp.status : 0, d, proc: rd.FormProcess, req: typeof rd.FormData === 'string' ? rd.FormData : null };
  else if (ent === 'FormBundleRules') NET.rule = { id: rd.RuleID, st: resp ? resp.status : 0, d };
  else if (ent === 'FormBundles' && m !== 'GET' && SAVE_WAIT.on) NET.save = { st: resp ? resp.status : 0, m, key: (/\('([^']*)'\)$/.exec(path) || [])[1] || '', d, sent: rd.StatusID };
  if (ent === 'FormBundles' && m !== 'GET' && TICKET && TICKET.used && rd.StatusID === subC().status) NET.sub = { st: resp ? resp.status : 0, d };   // (904)
  if (ent === 'FormBundles' && m === 'POST' && resp && resp.status >= 200 && resp.status < 300 && d && d.FormBundleID) pinDraft(d.FormBundleID);   // أول إنشاء ناجح ⇒ المعرّف بيتثبت
}
function onResponse(resp) {
  (async () => {
    const rq = resp.request(); if (G.hostKind(rq.url(), GCFG) !== 'site') return;
    if (PAYD && !isPay(rq.url())) return;   // (964) الحساب/الالتزامات/النماذج من منظومة المرتبات بس (حساب موقع الإقرارات ممكن يختلف)
    let p = ''; try { p = new URL(rq.url()).pathname; } catch { return; }
    if (!/\/sap\/opu\/odata\//i.test(p)) return;
    const m = rq.method().toUpperCase();
    if (m === 'GET' && /\/\$metadata$/.test(p)) { let t = ''; try { t = await resp.text(); } catch { return; } const srv = (/\/sap\/([A-Za-z0-9_]+)\/\$metadata$/.exec(p) || [])[1] || '?'; R.guard.fi[srv] = G.functionImports(t); return; }   // أسماء FunctionImport (للمراجعة — كلها ممنوعة غير UnlockObjects)
    if (m === 'GET' && !/\$batch$/.test(p)) { let t = ''; try { t = await resp.text(); } catch { return; } return takeOp({ method: 'GET', url: p, headers: {}, body: '' }, { status: resp.status(), body: t }); }
    if (m !== 'POST') return;
    let t = ''; try { t = await resp.text(); } catch { return; }
    if (G.entityOf(p) !== '$batch') return takeOp({ method: m, url: p, headers: rq.headers(), body: rq.postData() || '' }, { status: resp.status(), body: t });
    const ops = G.parseBatch(rq.postData() || '', rq.headers()['content-type']) || [];
    const rs = G.parseBatchResponse(t, resp.headers()['content-type']) || [];
    const base = p.replace(/\$batch$/, '');
    ops.forEach((o, i) => takeOp(o, rs[i] || null, base));
  })().catch(() => {});
}
function onFailed(rq) {   // طلب حفظ اتمنع/وقع ⇒ نعرف فوراً
  try { if (SAVE_WAIT.on && rq.method() === 'POST' && G.hostKind(rq.url(), GCFG) === 'site' && /\/sap\/opu\/odata\//i.test(rq.url())) NET.saveErr = (rq.failure() && rq.failure().errorText) || 'failed'; } catch { /* */ }
}

// ===== أدوات الصفحة =====
async function vis(sel, root) { try { const l = (root || page).locator(sel); const n = Math.min(await l.count(), 8); for (let i = 0; i < n; i++) if (await l.nth(i).isVisible()) return l.nth(i); } catch { /* */ } return null; }
async function firstVisible(sels, root) { for (const s of sels) { const e = await vis(s, root); if (e) return { el: e, sel: s }; } return null; }
// زرار/تبويب بالنص — DANGER بيتشال دايماً (تقديم/إرسال/حذف/مرفقات…) إلا لو اتطلب صراحة
const DANGER = /تقديم|ارسال|إرسال|submit|send|اعتماد|approve|حذف|delete|remove|مرفق|attach|إلغاء الإقرار/i;
const CLICKABLE = 'button, [role="button"], [role="tab"], [role="menuitem"], a, .sapMBtn, .sapMITBFilter, .sapMLnk';
async function findText(rx, { scope = null, danger = DANGER, sel = CLICKABLE } = {}) {
  const root = scope || page;
  // (V4.994) كان بيبص على أول 300 عنصر بس: 66 صف مبيعات (كل صف فيه قوايم) ⇒ «التحقق» و«حفظ المسودة» في آخر الصفحة ما كانوش بيتشافوا (مهمة 193). النصوص بتتقري مرة واحدة لكل العناصر.
  const els = root.locator(sel);
  const L = await els.evaluateAll((es) => es.map((e, i) => { if (!e.getClientRects().length) return null; const t = String(e.innerText || '').replace(/\s+/g, ' ').trim(); return t && t.length <= 60 ? [i, t, e.id || ''] : null; }).filter(Boolean)).catch(() => []);
  const hit = (t) => { const tn = G.normText(t); return !!t && t.length <= 60 && (rx.test(t) || rx.test(tn)) && !(danger && (danger.test(t) || danger.test(tn))); };   // تطويل/تشكيل/حروف خفية/ی ک ما بيعدّوش الفلتر
  for (const [i, t0, id] of L) {
    if (!hit(t0)) continue;
    const e = id && !/["\\]/.test(id) ? root.locator('[id="' + id + '"]').first() : els.nth(i);   // بالمعرّف لو موجود ⇒ ما يتبدّلش لو الصفحة اترسمت تاني
    try { if (!(await e.isVisible())) continue; const t = ((await e.innerText({ timeout: 1000 })) || '').replace(/\s+/g, ' ').trim(); if (!hit(t)) continue; return { el: e, text: t.slice(0, 40) }; } catch { /* */ }
  }
  return null;
}
async function clickText(key, rx, opts = {}) {
  const t0 = Date.now(), wait = (opts.wait || 15000) * MS;
  while (Date.now() - t0 < wait && !timedOut) {
    const f = await findText(rx, opts); if (f) {
      if (PAYD) { const v = G.payBtnVerdict(f.text); if (!v.ok) { (R.ui.refused = R.ui.refused || []).push(key + ':' + v.why); throw new Stop('submit_blocked', 'btn:' + key); } }   // (967) «تقديم» عمره ما يتداس
      // (947) Timeout = الموقع بطيء والضغطة غالباً وصلت ⇒ ما بنعيدهاش أبداً (ممكن تكون تحقق/حفظ) ونسيب الخطوة اللي بعدها تتأكد من النتيجة
      try { await f.el.click({ timeout: 15000 * MS }); } catch (e) { if (!/Timeout/i.test(String((e && (e.name + ' ' + e.message)) || e))) throw e; (R.ui.slow = R.ui.slow || []).push(key); }
      R.ui[key] = f.text; return true; }
    await sleep(250);
  }
  R.ui[key] = null; return false;
}
async function lastDialog() { const l = page.locator('[role="dialog"], [role="alertdialog"], .sapMDialog'); const n = await l.count().catch(() => 0); for (let i = n - 1; i >= 0; i--) if (await l.nth(i).isVisible().catch(() => false)) return l.nth(i); return null; }
async function waitFor(fn, ms) { const t0 = Date.now(); while (Date.now() - t0 < ms * MS && !timedOut) { const v = await fn(); if (v) return v; await sleep(POLL); } return null; }
const settle = (ms) => waitFor(async () => !(await busyUi()), ms);   // (962) بدل النوم الثابت: نستنى مؤشر الانشغال يختفي (لحد ms) — بيرجع فوراً لو مفيش
// (947 · #24) الموقع بيبطّأ: الضغطة بتوصل والصفحة بتشتغل عليها، بس Playwright بيرجّع Timeout بعد 5 ث والمهمة كانت بتقف والإقرار مفتوح فعلاً.
//  ⇒ Timeout على زرار تنقّل/رد على نافذة = نشوف النتيجة (done) الأول، ومفيش ضغطة تانية إلا لو النتيجة ما حصلتش ولسه الزرار نفسه ظاهر. مش بيتستعمل مع التحقق/الحفظ.
async function clickSettle(el, done, key) {
  try { await el.click({ timeout: 10000 * MS }); return true; } catch (e) { if (!/Timeout/i.test(String((e && (e.name + ' ' + e.message)) || e))) throw e; }
  (R.ui.slow = R.ui.slow || []).push(key);
  if (await waitFor(done, 30000)) return true;
  if (await el.isVisible().catch(() => false)) { R.ui.slow.push(key + '-retry'); await el.click({ timeout: 10000 * MS }).catch(() => {}); }
  return !!(await waitFor(done, 20000));
}
const normDigits = (s) => String(s || '').replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x660)).replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 0x6f0));

// ===== الدخول (Keycloak) =====
const USER_SELS = ['input#username', 'input[name="username"]', 'input[autocomplete="username"]', 'input[name*="user" i]', 'input[id*="user" i]', 'input[type="email"]', 'input[type="text"]'];
const PW_SELS = ['input#password', 'input[name="password"]', 'input[type="password"]'];
const SUBMIT_SELS = ['input#kc-login', '#kc-login', 'button#kc-login', 'form#kc-form-login [type="submit"]', 'form [type="submit"]', 'button[type="submit"]', 'input[type="submit"]'];
async function kcMsg() { return page.evaluate(() => { const e = [...document.querySelectorAll('#input-error, .kc-feedback-text, .alert-error, .alert-warning, #input-error-username, #input-error-password, .pf-c-alert__title, [role="alert"]')].find((x) => x.offsetWidth || x.offsetHeight); return e ? e.innerText.replace(/\s+/g, ' ').trim().slice(0, 120) : ''; }).catch(() => ''); }
async function doLogin(getCred) {   // (962) getCred: دالة بترجّع {user, pw} (وعد بيتطلب بالتوازي مع فتح المتصفح)
  curPage = 'login'; const t0 = Date.now();
  const r = await page.goto(SITE_URL, { waitUntil: 'domcontentloaded', timeout: 60000 });
  R.login.http = r ? r.status() : 0;
  // (962) بدل networkidle (15 ث بالكتير): أول ما تظهر خانة كلمة المرور (Keycloak) أو يبان التطبيق نفسه (جلسة قايمة) نكمّل
  const first = await waitFor(async () => (await firstVisible(PW_SELS)) ? 'pw' : (G.hostKind(page.url(), GCFG) === 'site' && !/^\/sap\/saml2\//.test(new URL(page.url()).pathname) && (await page.evaluate(() => !!(window.sap && sap.ui)).catch(() => false))) ? 'app' : null, 25000);
  R.login.at_host = G.hostKind(page.url(), GCFG);   // 'auth' = اتحوّل لـKeycloak زي المتوقع
  if (first === 'app' || (R.login.at_host === 'site' && !(await firstVisible(PW_SELS)))) { R.login.st = 'already'; LOGGED_IN = true; R.login.ms = Date.now() - t0; return; }
  const pwF = await firstVisible(PW_SELS);
  if (!pwF) throw new Stop('unexpected', 'no-password-field');
  const cred = await getCred();   // (962) بيانات الدخول اتطلبت بالتوازي مع فتح المتصفح والصفحة
  const user = String(cred.user || ''), pw = String(cred.pw || '');
  const uF = await firstVisible(USER_SELS);
  if (!uF) throw new Stop('unexpected', 'no-username-field');
  // أسماء الخانات من الصفحة نفسها (من غير قيم) — للتأكيد في أول تشغيل
  R.login.form = await page.evaluate(() => { const f = document.querySelector('form#kc-form-login') || (document.querySelector('input[type=password]') || {}).form; if (!f) return null;
    let act = ''; try { const u = new URL(f.action, location.href); act = u.pathname.replace(/[0-9a-f-]{16,}/gi, ':id'); } catch (e) { /* */ }
    return { id: f.id || '', action: act, method: (f.method || '').toUpperCase(), names: [...f.querySelectorAll('input, select, button')].map((x) => (x.name || x.id || x.type || '').slice(0, 30)).filter(Boolean).slice(0, 15) }; }).catch(() => null);
  R.login.sel = { user: uF.sel, pw: pwF.sel };
  // (962) fill بدل الكتابة حرف حرف (كانت ~40 مللي/حرف) — ولو القيمة ما ثبتتش (JS على الخانة) نرجع للكتابة حرف حرف
  await uF.el.fill(String(user)); if ((await uF.el.inputValue().catch(() => '')) !== String(user)) { await uF.el.fill(''); await uF.el.pressSequentially(String(user), { delay: 25 * MS }); R.login.typed = 1; }
  await pwF.el.fill(String(pw)); if ((await pwF.el.inputValue().catch(() => '')) !== String(pw)) { await pwF.el.fill(''); await pwF.el.pressSequentially(String(pw), { delay: 25 * MS }); R.login.typed = 1; }
  const sb = await firstVisible(SUBMIT_SELS);
  R.login.sel.submit = sb ? sb.sel : 'Enter';
  const nav = page.waitForURL((u) => G.hostKind(u.toString(), GCFG) === 'site', { timeout: 45000 * MS }).catch(() => null);
  if (sb) await sb.el.click({ timeout: 8000 }); else await pwF.el.press('Enter');
  await nav;
  await waitFor(onSiteApp, 15000);   // (962) بدل networkidle (20 ث): أول ما نبقى على التطبيق (مش صفحة SAML ولا خانة كلمة مرور) — appReady بيستنى UI5 بعدها
  // (V4.931 · vat931) الحكم بالدليل — المهمتين #12/#13: Keycloak قبل البيانات وبعت SAMLResponse لـ/sap/saml2/sp/register/300 والحارس منعه
  //  ⇒ الصفحة فضلت على الدخول من غير رسالة والسكربت حكم «الدخول فشل». دلوقتي:
  //  • رد SAML اتمنع ⇒ sso_blocked (البيانات صح · مش محاولة فاشلة) · • دليل قبول (رد SAML اتبعت/فورم SAMLResponse) ⇒ استنى لحد 10 ث ثم محاولة واحدة
  //    بجلسة Keycloak (فتح التطبيق تاني من غير ما نكتب كلمة المرور — ما بتستهلكش محاولة) · • «بيانات غلط» بس لو الموقع كتب رسالة صريحة
  //  • غير كده ⇒ login_unknown + تشخيص (النصوص الظاهرة من غير قيم + أسماء الخانات + لقطة مغطّاة) — ومن غير أي إعادة لكلمة المرور.
  R.login.kc_post = SSO.kcPost;
  if (!(await onSiteApp())) {
    if (!SSO.acsBlocked && !SSO.appBlocked && (await ssoEvidence())) await waitFor(onSiteApp, 10000);
    if (!SSO.acsBlocked && !SSO.appBlocked && !(await onSiteApp()) && (await ssoEvidence())) {
      R.login.retry = 'sso'; log('login: auth accepted but still off the app ⇒ one SSO retry (no password)');
      await page.goto(SITE_URL, { waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => {});
      await page.waitForLoadState('networkidle', { timeout: 15000 * MS }).catch(() => {});
      await waitFor(onSiteApp, 10000);
    }
  }
  R.login.acs = SSO.acs;
  if (SSO.acsBlocked) { R.login.acs_blocked = SSO.acsBlocked; throw new Stop('sso_blocked', SSO.acsBlocked); }
  if (SSO.acs >= 1 && SSO.appBlocked && !(await onSiteApp())) throw new Stop('sso_blocked', 'app-entry:' + SSO.appBlocked);   // (932) الاستقبال نجح ⇒ البيانات صح
  if (!(await onSiteApp())) await loginVerdict();
  LOGGED_IN = true; R.login.st = 'ok'; R.login.ms = Date.now() - t0; curPage = 'app';   // (935) الطلبات بعد كده مش «login» في السجل
  log('login ok');
}
async function onSiteApp() { if (page.isClosed() || G.hostKind(page.url(), GCFG) !== 'site') return false; let p = ''; try { p = new URL(page.url()).pathname; } catch { /* */ } return !/^\/sap\/saml2\//.test(p) && !(await firstVisible(PW_SELS)); }   // صفحة استقبال SAML لسه مش التطبيق
async function ssoEvidence() {
  if (SSO.acs > 0) return true;
  try { for (const f of page.frames()) if (await f.locator('input[name="SAMLResponse"]').count()) return true; } catch { /* */ }
  return false;
}
// رسالة صريحة من الموقع بس هي اللي بتحكم «بيانات غلط» · الحساب مقفول/موقوف ⇒ login_action (البوابة بتقفل لحد تحديث البيانات)
const BADCRED_RX = /invalid\s+(username|password|credentials|user)|incorrect|wrong\s+(user|pass)|bad\s+credentials|(اسم المستخدم|كلمة (المرور|السر)).{0,25}(غير صحيح|غير صالح|خطأ|خاطئ|غلط)|غير صحيح|بيانات (الدخول|الاعتماد) (غير صحيحة|خاطئة)/i;
const LOCKED_RX = /disabled|locked|temporarily|suspend|expired|معطل|مقفول|مغلق|موقوف|تم إيقاف|تم قفل|انتهت صلاحية/i;
const ACTION_SELS = 'input[name="password-new"], input#password-new, #kc-passwd-update-form, input[name="totp"], input#totp, input#otp, input[name="otp"], #kc-otp-login-form, #kc-terms-text, input[name="accept"], #kc-accept, #kc-update-profile-form';
async function loginVerdict() {
  const msg = scrubText(await kcMsg()).replace(/\d{4,}/g, '#');
  R.login.msg = msg;
  R.login.diag = await loginDiag();
  const act = await vis(ACTION_SELS);
  if (act) throw new Stop('login_action', 'required-action:' + ((await act.getAttribute('id').catch(() => '')) || (await act.getAttribute('name').catch(() => '')) || '?').slice(0, 24));
  if (R.login.diag && R.login.diag.captcha) { await loginShot(); throw new Stop('login_unknown', 'captcha'); }
  if (msg && LOCKED_RX.test(G.normText(msg))) throw new Stop('login_action', 'account: ' + msg);
  if (msg && (BADCRED_RX.test(msg) || BADCRED_RX.test(G.normText(msg)))) throw new Stop('login_failed', msg);
  await loginShot();
  throw new Stop('login_unknown', msg || (R.login.diag && R.login.diag.pw ? 'still-on-login' : 'off-app:' + (R.login.diag ? R.login.diag.host : '?')));
}
// التشخيص: النصوص الظاهرة (من غير قيم الخانات) + أسماء الخانات/الفورم + علامات كابتشا/OTP/إطارات — كله بيتنضّف من الأسرار والأرقام
async function loginDiag() {
  const d = await page.evaluate(() => {
    const vis = (e) => !!(e && (e.offsetWidth || e.offsetHeight || e.getClientRects().length));
    const lines = [...new Set(String((document.body && document.body.innerText) || '').split(/\n+/).map((x) => x.replace(/\s+/g, ' ').trim()).filter((x) => x && x.length <= 160))].slice(0, 30);
    const fields = [...document.querySelectorAll('input, select, textarea, button')].filter(vis).slice(0, 20).map((x) => [x.tagName.toLowerCase(), (x.type || '').slice(0, 12), (x.name || '').slice(0, 30), (x.id || '').slice(0, 30)].join(':'));
    const forms = [...document.forms].slice(0, 5).map((f) => { let a = ''; try { a = new URL(f.action, location.href).pathname.replace(/[0-9a-f-]{16,}/gi, ':id'); } catch (e) { /* */ } return (f.id || '-') + ' ' + (f.method || '').toUpperCase() + ' ' + a; });
    const captcha = !!document.querySelector('.g-recaptcha, .h-captcha, iframe[src*="recaptcha"], iframe[src*="hcaptcha"], iframe[src*="turnstile"], [id*="captcha" i], [class*="captcha" i], img[src*="captcha" i], input[name*="captcha" i]');
    return { title: (document.title || '').slice(0, 80), path: location.pathname.replace(/[0-9a-f-]{16,}/gi, ':id').slice(0, 80), lines, fields, forms, captcha,
      pw: [...document.querySelectorAll('input[type=password]')].some(vis), frames: document.querySelectorAll('iframe').length, saml_form: !!document.querySelector('input[name="SAMLResponse"]') };
  }).catch(() => null);
  if (!d) return null;
  const c = (x) => scrubText(x).replace(/\d{4,}/g, '#');
  return { host: G.hostKind(page.url(), GCFG), title: c(d.title), path: c(d.path), texts: d.lines.map((x) => c(x).slice(0, 100)), fields: d.fields, forms: d.forms.map(c), captcha: d.captcha, pw: d.pw, frames: d.frames, saml_form: d.saml_form };
}
// (934) تشخيص شاشة التطبيق عند الوقوف: العنوان + النصوص الظاهرة (من غير قيم الخانات) + الـhash + حالة UI5 + الانتظار/الرسائل + المنع الهادي بالأسماء
async function pageDiag() {
  if (!page || page.isClosed()) return null;
  const base = await loginDiag();
  const u = await page.evaluate(() => {
    const vis = (e) => !!(e && (e.offsetWidth || e.offsetHeight || e.getClientRects().length));
    const S = window.sap, core = !!(S && S.ui && S.ui.getCore);
    let ver = ''; try { ver = String((S && S.ui && S.ui.version) || ''); } catch (e) { /* */ }
    let hashV = ''; try { hashV = location.hash.split('?')[0].replace(/'[^']*'/g, "':k'").slice(0, 60); } catch (e) { /* */ }
    const dlg = [...document.querySelectorAll('[role="dialog"], [role="alertdialog"], .sapMDialog, .sapMMessageBox')].filter(vis).slice(0, 3).map((d) => String(d.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 160));
    return { hash: hashV, sap: !!S, core, ver: ver.slice(0, 12), busy: [...document.querySelectorAll('.sapUiLocalBusyIndicator, .sapMBusyIndicator, .sapMBusyDialog, .sapUiBusy, [aria-busy="true"]')].filter(vis).length, dialogs: dlg,
      ui_area: !!document.querySelector('[data-sap-ui-area]'), body_len: String((document.body && document.body.innerText) || '').trim().length };
  }).catch(() => null);
  const c = (x) => scrubText(x).replace(/\d{4,}/g, '#');
  const quiet = R.guard.blocked.filter((b) => b.q).map((b) => (b.m + ' ' + b.p.replace(/^[^/]*/, '') + ' ' + b.rule + (b.ops && b.ops.length ? ' [' + b.ops.join('; ') + ']' : '')).slice(0, 160));
  return { ...(base || {}), ...(u ? { hash: c(u.hash), ui5: { sap: u.sap, core: u.core, ver: u.ver, ui_area: u.ui_area }, busy: u.busy, dialogs: u.dialogs.map(c), body_len: u.body_len } : {}), quiet, page: curPage };
}
// لقطة مغطّاة (fail-closed): كل الخانات + أي عنصر نصه فيه اسم المستخدم ⇒ متغطّي · لو التغطية فشلت ⇒ مفيش لقطة · المخزن الخاص bm-dry (vat/j<id>/)
let LOGIN_USER = '';
async function loginShot() {
  if (!page || page.isClosed() || DRY_NOSHOT) return;
  const n = await page.evaluate((u) => {
    const lu = String(u || '').toLowerCase(); let k = 0;
    for (const e of document.querySelectorAll('input, textarea, select, #kc-attempted-username, .kc-attempted-username, #kc-username')) { e.setAttribute('data-vatm', '1'); k++; }
    if (lu.length >= 3) for (const e of document.querySelectorAll('body *')) { const t = String(e.innerText || e.textContent || '').toLowerCase(); if (t.includes(lu) && ![...e.children].some((c) => String(c.innerText || c.textContent || '').toLowerCase().includes(lu))) { e.setAttribute('data-vatm', '1'); k++; } }
    const rest = String(document.body.innerText || '').toLowerCase();   // بعد التغطية: النص اللي مش متغطّي لازم مايبقاش فيه اسم المستخدم
    const leak = lu.length >= 3 && [...document.querySelectorAll('body *')].some((e) => !e.closest('[data-vatm]') && ![...e.children].length && String(e.textContent || '').toLowerCase().includes(lu));
    return leak ? -1 : k;
  }, LOGIN_USER).catch(() => -1);
  if (n < 0) { R.login.shot = { st: 'mask-fail' }; return; }
  let buf = null;
  try { buf = await page.screenshot({ type: 'jpeg', quality: 55, mask: [page.locator('[data-vatm]')], maskColor: '#334155', animations: 'disabled', timeout: 15000 }); } catch { R.login.shot = { st: 'shot-err' }; return; }
  const path = 'vat/j' + JOB + '/login.jpg';
  let ok = false;
  try { const r = await fetch(`${SB_URL}/storage/v1/object/bm-dry/${path}`, { method: 'POST', headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, 'Content-Type': 'image/jpeg', 'x-upsert': 'true' }, body: buf }); await r.arrayBuffer().catch(() => {}); ok = r.ok; } catch { /* */ }
  R.login.shot = { st: ok ? 'ok' : 'upload-fail', path: ok ? path : undefined, kb: Math.round(buf.length / 1024), masked: n };
}
const DRY_NOSHOT = DRY && env.VAT_DRY_SHOT !== '1';

// ===== التطبيق جاهز (UI5) =====
async function appReady(site) {
  const up = () => waitFor(() => page.evaluate(() => !!(window.sap && sap.ui && sap.ui.getCore) && document.body && document.body.innerText.trim().length > 0).catch(() => false), 40000);
  let ok = await up();
  // (المهمة 306) الموقع ساعات بيفتح صفحة فاضية بعد الدخول ⇒ نفتحه تاني مرة واحدة بنفس الجلسة (من غير كلمة مرور ومن غير أي ضغطة قبلها) · لسه فاضي ⇒ وقف بسبب مفهوم
  if (!ok && site && !timedOut && await blankSite()) {
    R.ui.reopen = 1; log('blank page after login => one reopen (no password)');
    await page.goto(SITE_URL, { waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => {});
    ok = await up(); if (!ok && await blankSite()) { curPage = 'home'; throw new Stop('unexpected', 'site-blank'); }
  }
  R.ui.ui5 = !!ok;
  R.ui.ui5_core = await page.evaluate(() => !!(window.sap && sap.ui && sap.ui.getCore)).catch(() => null);   // (934) المكتبة موجودة حتى لو الصفحة لسه فاضية
  // (962) بدل networkidle: UI5 core اتهيّأ ومفيش مؤشر انشغال — الكروت/القايمة بتتستنى بعدها بالحدث
  await waitFor(() => page.evaluate(() => { try { return sap.ui.getCore().isInitialized() !== false; } catch (e) { return true; } }).catch(() => true), 10000);
  await settle(3000);
}
const blankSite = async () => (await onSiteApp()) && !(await page.evaluate(() => (document.body ? document.body.innerText : '').trim().length).catch(() => 1));   // أي خطأ في القراءة ⇒ مش بنحكم إنها فاضية
const setHash = (h) => page.evaluate((x) => { location.hash = x; }, h);

// ===== الفترة =====
const AR_M = ['', 'يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const EN_M = ['', 'jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
function periodRx(ym, pid) {
  const y = ym.slice(0, 4), mm = ym.slice(5, 7), m = String(+mm);
  const alts = [mm + '/' + y, m + '/' + y, y + '/' + mm, mm + '-' + y, y + '-' + mm, mm + '.' + y, AR_M[+mm] + '\\s*' + y, EN_M[+mm] + '[a-z]*\\.?\\s*' + y, '\\b' + pid + '\\b'];
  return new RegExp('(?:^|[^0-9])(?:' + alts.join('|') + ')(?:[^0-9]|$)', 'i');
}
// (935) كارت «التزامات التقديم» في الصفحة الرئيسية — بقائمة نصوص صريحة (والكروت التانية مستبعدة بالاسم). الكارت فيه «لم يتم التقديم» فـDANGER العادي مش بيتطبّق هنا.
const OBL_TILE_RX = /التزامات\s*التقديم|الالتزامات\s*الضريبية|التزامات\s*الإقرار|^\s*الالتزامات\s*$|filing\s*obligations/i;
const NOT_TILE_RX = /مستند|المستندات|document|اتصل|ملف التعريف|البيانات الشخصية|التنبيهات|النماذج|مسودة|alerts|profile|contact/i;
const TILE_SEL = '.sapMGT, .sapMTile, .sapMStdTile, .sapMCustomTile, .sapUshellTile, [role="link"], [role="button"], [role="option"], [role="listitem"], button, a, .sapMLnk, .sapMLIB';
async function clickOblTile() {
  const els = page.locator(TILE_SEL); const n = Math.min(await els.count().catch(() => 0), 300);
  let best = null, bestLen = 1e9, cands = 0;
  for (let i = 0; i < n; i++) {
    const e = els.nth(i);
    try { if (!(await e.isVisible())) continue;
      const t = G.normText(((await e.innerText({ timeout: 1000 })) || '').replace(/\s+/g, ' ').trim());
      if (!t || t.length > 150 || !OBL_TILE_RX.test(t) || NOT_TILE_RX.test(t) || (PAYD && /جنيه|موظف|عن السنة الحالية/.test(t))) continue;   // (964) كروت مؤشرات المرتبات
      cands++; if (t.length < bestLen) { best = e; bestLen = t.length; } } catch { /* */ }
  }
  R.ui.obl_tiles = cands;
  if (!best) return null;
  // الكارت نفسه (لو العنصر نص جوه الكارت ⇒ أقرب أب قابل للضغط)
  const tile = (await best.evaluate((x) => !!x.closest('.sapMGT, .sapMTile, .sapUshellTile')).catch(() => false)) ? best.locator('xpath=ancestor-or-self::*[contains(concat(" ", normalize-space(@class), " "), " sapMGT ") or contains(@class, "sapMTile") or contains(@class, "sapUshellTile")][1]') : best;
  const txt = ((await best.innerText().catch(() => '')) || '').replace(/\s+/g, ' ').replace(/\d+/g, '#').trim().slice(0, 50);   // (942) النص قبل الضغط (بعده الـlocator بيتحل على عنصر تاني في الصفحة الجديدة)
  await tile.click({ timeout: 8000 }).catch(async () => { await best.click({ timeout: 8000 }).catch(() => {}); });
  R.ui.obl_tile = txt; step('obl_tile', true); log('clicked obligations tile');
  return txt || 'tile';
}
// (935) رقم الحساب من صف الفترة لما القايمة على المستوى الأعلى — قيمة واحدة بس من حقل اسمه حساب، وإلا مفيش تثبيت (الكتابة تفضل ممنوعة)
const ACCT_KEY_RX = /^(AccountID|AccountId|ContractAccount(ID|Id)?|ContractAccountNumber|Vkont|CAID)$/;
function pinAcctFromObl(rows) {
  const vals = new Set(); let key = '';
  for (const o of rows || []) for (const k of Object.keys(o || {})) if (ACCT_KEY_RX.test(k)) { const v = String(o[k] == null ? '' : o[k]).trim(); if (/^[^'\/\\()%#?\s]{3,40}$/.test(v)) { vals.add(v); key = k; } }
  if (vals.size === 1) { ACCT = [...vals][0]; GCFG.acct = ACCT; addSecret(ACCT); R.acct = tail4(ACCT); R.obl.acct_from = key; }
  else R.obl.acct_from = vals.size ? 'ambiguous' : 'none';
}
const FORM10_RX = /نموذج\s*(?:رقم\s*)?10\b|نموذج\s*١٠|VTF1|Form\s*10\b|القيمة المضافة|VAT/i;
const FILED_RX = /تم التقديم|مقدم|مقدّم|معتمد|مقبول|submitted|filed|approved|amended|معدل/i;
const FILED_ST = /SUBMIT|APPROV|FILED|AMEND|COMPLET|CLOSED|REJECT/i;
// (935) النفي الأول: «لم يتم التقديم» (اللي ظاهر على كارت الالتزامات في #17) / Not submitted / NOT_FILED ⇒ مش متقدّم
const NOT_FILED_SRC = String.raw`لم\s*يتم\s*(ال)?تقديم(ه|ها)?|لم\s*يقدم|غير\s*مقد[ّ]?م|بانتظار\s*التقديم|not\s*(yet\s*)?(submitted|filed)|unsubmitted|un-?filed|\bNOT[_\s-]?(SUBMIT|FILED)\w*|\bOPEN\b|\bDUE\b|PENDING|مستحق`;
const NOT_FILED_RX = new RegExp(NOT_FILED_SRC, 'i'), NOT_FILED_G = new RegExp(NOT_FILED_SRC, 'gi');
const filedText = (t) => FILED_RX.test(String(t || '').replace(NOT_FILED_G, ' '));
const filedSt = (v) => !NOT_FILED_RX.test(String(v || '')) && FILED_ST.test(String(v || ''));
function statusOf(o) {   // أي حقل اسمه فيه status وقيمته نص قصير
  for (const k of Object.keys(o || {})) { const v = o[k]; if (/status/i.test(k) && typeof v === 'string' && v.length <= 30) return { k, v }; }
  return null;
}
// (942) الشكل الحقيقي (تسجيل 23/12): مفيش حقل status — FormBundleSubmitted '' = لم يتم التقديم · أي قيمة = متقدّم (والفلتر الافتراضي بيخفيه) · الحقل القديم ObligationStatus لسه بيتفحص
const oblKey = (o) => String((o && (o.PeriodID || o.PeriodId)) || (o && typeof o.Period === 'string' ? o.Period : '') || '');
function oblFiled(o) {
  if (o && Object.prototype.hasOwnProperty.call(o, 'FormBundleSubmitted')) { const v = String(o.FormBundleSubmitted == null ? '' : o.FormBundleSubmitted).trim(); return v ? { k: 'FormBundleSubmitted', v: v.slice(0, 8) } : null; }
  const s = statusOf(o); return s && filedSt(s.v) ? { k: s.k, v: s.v.slice(0, 20) } : null;
}
// (944) نوع الالتزام في القايمة VATS (الإقرار الشهري لضريبة القيمة المضافة) — VTF1 اسم النموذج اللي بيفتح بعد «أختر النموذج» (المهمة #20 وقفت period_not_found والصف ظاهر)
const isMineObl = (o) => oblKey(o) === PID && (!o.FormBundleTypeID || /^(VATS|VTF1)$/i.test(String(o.FormBundleTypeID).trim())) && (!o.RevenueType || String(o.RevenueType) === 'VT01');
// (942) Select الفلتر فوق القايمة (#__xmlview1--filingObligationFilter): «لم يتم التقديم» (الافتراضي) ⇒ «الكل» — عشان الفترة المتقدّمة تبان ونفرّق already_filed عن period_not_found
async function switchOblFilterAll() {
  const sel = await vis('[id$="filingObligationFilter"], [id$="filingObligationFilter-label"], [id$="filingObligationFilter-arrow"]');
  if (!sel) return '';
  await sel.click({ timeout: 5000 }).catch(() => {}); await sleep(400 * MS);
  const it = await findText(/^(الكل|All)$/i, { sel: '[role="option"], .sapMSelectListItem, .sapMSelectListItemBase, li', danger: null });
  if (!it) { await page.keyboard.press('Escape').catch(() => {}); return ''; }
  NET.obl = null;
  await it.el.click({ timeout: 5000 }).catch(() => {});
  await waitFor(() => NET.obl, 15000);
  return it.text;
}
// (942) نافذة «أختر النموذج» (AddFormObligationDialog) بعد الضغط على الصف: Select (ICR_FormsSet) لازم يبان فيه نموذج 10 ⇒ «موافق» · أي حاجة تانية ⇒ وقف من غير ضغط
async function chooseFormDialog(toForm, FRX = FORM10_RX) {   // (964) FRX: نموذج المرتبات U001
  const d = await waitFor(lastDialog, 6000); if (!d) return false;
  const txt = G.normText(normDigits((await d.innerText({ timeout: 2000 }).catch(() => '')) || ''));
  const html = (await d.evaluate((e) => e.innerHTML).catch(() => '')) || '';
  if (!/اختر النموذج|choose.*form|select.*form/i.test(txt) && !/SelectForm/.test(html)) return false;
  const C = R.ui.choose = {};
  const sel = await vis('[id$="SelectForm"], [id$="SelectForm-label"], .sapMSlt', d);
  let selTxt = sel ? normDigits(((await sel.innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim()) : '';
  if (sel && !FRX.test(selTxt)) {   // النموذج الظاهر مش 10 ⇒ افتح القايمة واختار نموذج 10
    await sel.click({ timeout: 5000 }).catch(() => {}); await sleep(400 * MS);
    const it = await findText(FRX, { sel: '[role="option"], .sapMSelectListItem, .sapMSelectListItemBase, li', danger: null });
    if (!it) { C.pick = 'none'; const cb = await findText(/^(إلغاء|Cancel)$/i, { scope: d, danger: null }); if (cb) await cb.el.click({ timeout: 4000 }).catch(() => {}); throw new Stop('unexpected', 'form-choice-no-form10'); }
    await it.el.click({ timeout: 5000 }).catch(() => {}); C.pick = it.text; selTxt = it.text;
  }
  C.sel = selTxt.replace(/\d{4,}/g, '#').slice(0, 40);
  if (!FRX.test(selTxt)) throw new Stop('unexpected', 'form-choice:' + C.sel.slice(0, 20));
  const okB = await findText(/^(موافق|OK)$/i, { scope: d, danger: null });
  if (!okB) throw new Stop('unexpected', 'form-choice-no-ok');
  await clickSettle(okB.el, async () => (await toForm()) || !(await d.isVisible().catch(() => false)), 'form-ok'); R.ui.form_choice = okB.text;
  return true;
}
// (942) بعد «موافق» ممكن تظهر رسالة (مثلاً «برجاء تجديد الخدمة») أو قايمة أكتر من نموذج للفترة (MsgDialog/FormBundleList): المسودة الوحيدة بتتختار، وغير كده وقف واضح من غير ضغط
async function afterChoiceDialog(toForm) {
  const d = await lastDialog(); if (!d) return;
  const items = d.locator('.sapMLIB, [role="option"], [role="listitem"], li');
  const n = Math.min(await items.count().catch(() => 0), 20); const drafts = [];
  for (let i = 0; i < n; i++) { const e = items.nth(i); const t = ((await e.innerText().catch(() => '')) || '').replace(/\s+/g, ' '); if (/مسودة|مسوده|DRAFT/i.test(t) && !filedText(t)) drafts.push(e); }
  R.ui.after_choice = { items: n, drafts: drafts.length, txt: scrubText(await d.innerText().catch(() => '')).slice(0, 100) };
  if (n && drafts.length === 1) { await drafts[0].click({ timeout: 5000 }).catch(() => {}); R.ui.after_choice.picked = 'draft'; if (await waitFor(toForm, 15000)) return; }
  throw new Stop('site_message', (n ? 'bundle-list:' + n : 'dialog') + ':' + R.ui.after_choice.txt.slice(0, 40));
}
// (942) نافذة «يرجى الإنتباه» وقت فتح النموذج من غير مسودة: «نعم» = طريقة المرفقات بس (A_205_SUB_ISIC=X وبتخفي تبويبات المشتريات/المبيعات) ⇒ السكربت بيدوس «لا» دايماً
async function attentionDialog() {
  // (947) ممكن تتأخر لحد ما النموذج يخلص تحميل: 8 ث على الأقل، ولحد 30 ث طول ما التبويبات لسه ما ظهرتش أو فيه مؤشر تحميل
  const t0 = Date.now(), ready = () => page.evaluate(() => { const v = (e) => !!(e.offsetWidth || e.offsetHeight);
    return [...document.querySelectorAll('[role="tab"], .sapMITBFilter')].some((e) => v(e) && /المبيعات|المشتريات/.test(e.innerText || '')) && ![...document.querySelectorAll('.sapUiLocalBusyIndicator, .sapMBusyIndicator, .sapMBusyDialog')].some(v); }).catch(() => false);
  // (5017) نافذة «جارٍ التحميل»/فاضية ممكن تظهر الأول، وبعدها رسالة المرفقات ⇒ نافذة من غير نص مش رد: نستنى نصها أو اختفاءها
  const txt = async (x) => G.normText((await x.innerText({ timeout: 2000 }).catch(() => '')) || '').trim();
  const withText = async () => { const x = await lastDialog(); return x && (await txt(x)) ? x : null; };
  let d = await waitFor(withText, 8000);
  while (!d && Date.now() - t0 < 30000 * MS && ((await lastDialog()) || !(await ready()))) d = await waitFor(withText, 1500);
  if (!d) { R.ui.attn = (await lastDialog()) ? 'other:' : 'none'; return; }
  const t = await txt(d);
  if (!/الانتباه|المرفقات|خاصيه المرفقات/.test(t)) { R.ui.attn = 'other:' + scrubText(t).slice(0, 60); return; }
  const no = await findText(/^(لا|No)$/i, { scope: d, danger: null });
  if (!no) throw new Stop('unexpected', 'attn-no-button');
  await clickSettle(no.el, async () => !(await d.isVisible().catch(() => false)), 'attn-no'); R.ui.attn = no.text;
  await waitFor(async () => !(await d.isVisible().catch(() => false)), 5000);
}
async function openPeriod() {
  curPage = 'obligations';
  // (945 · المهمة #21) الكارت الأول من غير ما نلمس الـhash: لو الـhash بقى filing_obligations قبل الكارت، الـComponent بيرسم القايمة جوه init قبل ما يحط الـmodels
  //  (SeahlpsModel/SubscriptionModel) ⇒ الضغط على الصف بيرمي TypeError ونافذة «أختر النموذج» ما بتفتحش. الـhash احتياطي بس لو مفيش كارت (الشكل القديم)
  let tileDone = await waitFor(async () => (NET.obl ? 'loaded' : clickOblTile()), 20000);
  if (!tileDone) { R.ui.obl_via = 'hash'; await setHash('#/filing_obligations'); } else R.ui.obl_via = 'tile';
  const rx = periodRx(R.ym, PID);
  const rowSel = 'tr, [role="row"], .sapMLIB, li';
  const rowsOf = async () => page.locator(rowSel).evaluateAll((els) => els.filter((e) => e.offsetWidth || e.offsetHeight).map((e) => e.innerText.replace(/\s+/g, ' ').trim()).filter((t) => t && t.length < 400)).catch(() => []);
  let texts = [];
  const listShown = async () => { texts = await rowsOf(); return NET.obl || texts.some((t) => FORM10_RX.test(normDigits(t))) ? true : null; };
  // (935) المهمة #17: الـhash لوحده بيفضّل الصفحة الرئيسية (كروت) — القايمة بتتحمّل بس بعد الضغط على كارت «التزامات التقديم»
  if (!(await waitFor(listShown, tileDone ? 20000 : 6000))) {
    R.ui.home_hash = await page.evaluate(() => location.hash.split('?')[0].slice(0, 40)).catch(() => '');
    const t = await clickOblTile();
    if (!t) throw new Stop('unexpected', 'no-obligations-tile');
  }
  const found = await waitFor(listShown, 30000);
  R.ui.obl_hash = await page.evaluate(() => location.hash.split('?')[0].replace(/'[^']*'/g, "':k'").slice(0, 40)).catch(() => '');
  // (962) بدل النوم 1.2 ث: نستنى الصفوف المرسومة تغطي داتا الالتزامات (أو أي صف نموذج 10) ومفيش مؤشر انشغال
  await waitFor(async () => { if (await busyUi()) return null; texts = await rowsOf(); const f10 = texts.filter((t) => FORM10_RX.test(normDigits(t))).length; return NET.obl ? (f10 >= Math.min(NET.obl.filter((o) => FORM10_RX.test(normDigits(JSON.stringify(o)))).length, 1) && texts.length >= Math.min(NET.obl.length, 3) ? true : null) : f10 ? true : null; }, 4000);
  texts = await rowsOf();
  // من الداتا (OData): الفترات المتاحة + حالة الفترة المطلوبة (أسماء الحقول بس للتقرير)
  let mine = [];
  const scanData = () => {
    if (!NET.obl) return;
    R.obl.n = NET.obl.length; R.obl.keys = [...new Set(NET.obl.flatMap((o) => Object.keys(o || {})))].filter((k) => k !== '__metadata').slice(0, 30);
    R.obl.periods = [...new Set(NET.obl.map(oblKey).filter((x) => /^\d{4}$/.test(x)))].slice(0, 24);
    mine = NET.obl.filter(isMineObl);
    R.obl.in_data = mine.length;
    if (!mine.length) R.obl.near = NET.obl.filter((o) => oblKey(o) === PID).slice(0, 5).map((o) => String(o.FormBundleTypeID || '').slice(0, 8) + '/' + String(o.RevenueType || '').slice(0, 8));   // (944) تشخيص: الفترة موجودة بنوع تاني
    for (const o of mine) { const f = oblFiled(o); if (f) { R.obl.status = f; throw new Stop('already_filed', 'obligation:' + f.k + '=' + f.v); } const s = statusOf(o); R.obl.status = s ? { k: s.k, v: s.v.slice(0, 20) } : Object.prototype.hasOwnProperty.call(o, 'FormBundleSubmitted') ? { k: 'FormBundleSubmitted', v: '' } : null; }
    if (!ACCT) pinAcctFromObl(mine);   // (935) القايمة بتيجي من FilingObligations على المستوى الأعلى (مش Accounts('…')/…) ⇒ الحساب من صف الفترة
  };
  scanData();
  R.obl.rows = texts.length; R.obl.form10_rows = texts.filter((t) => FORM10_RX.test(normDigits(t))).length;
  if (!found && !texts.length) throw new Stop('unexpected', 'no-obligations-page');
  // (942) الفترة مش في قايمة «لم يتم التقديم» ⇒ الفلتر «الكل»: لو ظهرت متقدّمة ⇒ already_filed، ولو مش موجودة خالص ⇒ period_not_found
  if (NET.obl && !mine.length) {
    R.ui.obl_filter = await switchOblFilterAll();
    if (R.ui.obl_filter) { await waitFor(async () => { if (await busyUi()) return null; texts = await rowsOf(); return NET.obl && texts.length >= Math.min(NET.obl.length, 3) ? true : null; }, 4000); texts = await rowsOf(); scanData(); R.obl.rows_all = texts.length; }   // (962) بدل النوم 1.5 ث
    if (!mine.length) { R.obl.match = 'none'; throw new Stop('period_not_found', PID); }
  }
  // الصف: بالـindex من الداتا (id الصف بينتهي بـ-idFilingObligationsTable-N · N = مكانه في results) ⇒ وإلا بالنص (نموذج 10 + الفترة)
  const loc = page.locator(rowSel);
  let row = null, rowTxt = '';
  if (NET.obl && mine.length === 1) {
    const i = NET.obl.indexOf(mine[0]); const cand = page.locator('[id$="-idFilingObligationsTable-' + i + '"]');
    if ((await cand.count().catch(() => 0)) && (await cand.first().isVisible().catch(() => false))) {
      const t = normDigits(((await cand.first().innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim());
      if (FORM10_RX.test(t) && rx.test(t)) { row = cand.first(); rowTxt = t; R.obl.match = 'index'; } else R.obl.index_mismatch = t.replace(/\d{4,}/g, '#').slice(0, 60);
    }
  }
  if (!row) {
    const n = Math.min(await loc.count(), 400);
    for (let i = 0; i < n; i++) {
      const e = loc.nth(i); if (!(await e.isVisible().catch(() => false))) continue;
      const t = normDigits(((await e.innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim()); if (!t || t.length > 400) continue;
      if (FORM10_RX.test(t) && rx.test(t)) { row = e; rowTxt = t; if (/^(tr|li)$/i.test(await e.evaluate((x) => x.tagName).catch(() => ''))) break; }
    }
    if (row) R.obl.match = 'text';
  }
  if (!row) { R.obl.match = 'none'; throw new Stop('period_not_found', PID); }
  if (filedText(rowTxt.replace(FORM10_RX, ''))) { R.obl.row_status = (rowTxt.replace(NOT_FILED_G, ' ').match(FILED_RX) || [''])[0]; throw new Stop('already_filed', 'row'); }
  R.obl.row_actions = await row.locator('button, a, [role="button"], [role="link"], .sapMBtn, .sapMLnk').evaluateAll((els) => els.filter((e) => e.offsetWidth || e.offsetHeight).map((e) => String(e.innerText || e.getAttribute('aria-label') || e.title || '').replace(/\s+/g, ' ').trim().slice(0, 30)).filter(Boolean).slice(0, 8)).catch(() => []);   // (935) للتشخيص لو الفتح فشل
  // فتح النموذج: الصف نفسه ⇒ نافذة «أختر النموذج» ⇒ «موافق» · (احتياطي) رابط جواه ⇒ زرار جواه (مش خطر)
  const oblHash = await page.evaluate(() => location.hash.split('?')[0]).catch(() => '');
  // (935) الفتح: hash فيه Form/VTF/Bundle، أو hash اتغيّر وظهرت تبويبات المبيعات/المشتريات
  const toForm = () => page.evaluate((h0) => { const h = location.hash.split('?')[0]; if (/Form|VTF|Bundle/i.test(h) && h !== h0) return true;
    return h !== h0 && [...document.querySelectorAll('[role="tab"], .sapMITBFilter')].some((e) => /المبيعات|المشتريات|sales|purchases/i.test(e.innerText || '')); }, oblHash).catch(() => false);
  await row.click({ timeout: 8000 }).catch(() => {}); R.ui.open = 'row';
  const chosen = await chooseFormDialog(toForm);
  if (chosen) { if (!(await waitFor(toForm, 25000))) await afterChoiceDialog(toForm); }
  else if (!(await waitFor(toForm, 8000))) {
    const a = await firstVisible(['a', '.sapMLnk'], row); if (a) { await a.el.click({ timeout: 5000 }).catch(() => {}); R.ui.open = 'link'; }
    if (!(await waitFor(toForm, 8000))) { const b = await findText(/فتح|عرض|إنشاء|ملء|الإقرار|open|display|create|edit|تعديل/i, { scope: row, danger: /حذف|delete|إلغاء|cancel/i }); if (b) { await b.el.click({ timeout: 5000 }).catch(() => {}); R.ui.open = 'btn:' + b.text; } }
  }
  if (!(await waitFor(toForm, 20000))) throw new Stop('unexpected', 'form-not-opened');
  curPage = 'form';   // (942) طلبات فتح النموذج تتسجّل على صفحة «form»
  R.ui.form_hash = await page.evaluate(() => location.hash.split('?')[0].slice(0, 30)).catch(() => '');
  await attentionDialog();   // (942) «يرجى الإنتباه» ⇒ «لا»
  step('form', true);
}

// ===== حالة الإقرار للفترة (قبل أي رفع) =====
async function checkBundle() {
  curPage = 'form';
  await waitFor(() => NET.bundles !== null, 15000);
  await settle(5000);   // (962) بدل networkidle 15 ث
  const L = (NET.bundles || []).filter((b) => (!b.PeriodID || String(b.PeriodID) === PID) && (!PAYD || !b.FormBundleTypeID || String(b.FormBundleTypeID) === PM.PAY_FORM.form));
  R.bundle.seen = L.length; R.bundle.keys = [...new Set(L.flatMap((o) => Object.keys(o || {})))].filter((k) => k !== '__metadata').slice(0, 20);
  R.bundle.list = L.slice(0, 10).map((b) => ({ st: String(b.StatusID || '').slice(0, 16), id: String(b.FormBundleID || '').slice(0, 30) }));
  const filed = L.find((b) => b.StatusID && String(b.StatusID).toUpperCase() !== 'DRAFT');
  if (filed) throw new Stop('already_filed', 'bundle:' + String(filed.StatusID).slice(0, 16));
  const dr = L.find((b) => String(b.StatusID || '').toUpperCase() === 'DRAFT' && b.FormBundleID);
  if (dr) { pinDraft(dr.FormBundleID); R.bundle.mode = 'update'; } else R.bundle.mode = 'create';
  if (TRIP) throw new Stop('guard_blocked', TRIP);
  step('bundle', true, { mode: R.bundle.mode });
}

// ===== الموديلات (احتياطي) =====
async function readModel(name) {
  return page.evaluate((n) => {
    try {
      const core = sap.ui.getCore(); let m = core.getModel && core.getModel(n);
      const E = sap.ui.core && sap.ui.core.Element; const reg = E && E.registry && E.registry.all ? E.registry.all() : (core.mElements || {});
      if (!m) for (const id of Object.keys(reg || {})) { const el = reg[id]; const mm = el && el.getModel && el.getModel(n); if (mm) { m = mm; break; } }
      const C = sap.ui.core && sap.ui.core.Component; const creg = C && C.registry && C.registry.all ? C.registry.all() : {};
      if (!m) for (const id of Object.keys(creg || {})) { const mm = creg[id].getModel && creg[id].getModel(n); if (mm) { m = mm; break; } }
      return m && m.getData ? JSON.stringify(m.getData()) : null;
    } catch (e) { return null; }
  }, name).then((t) => { try { return t ? JSON.parse(t) : null; } catch { return null; } }).catch(() => null);
}

// (948) صفوف الشيت من موديل الجدول نفسه (اللي زرار «حذف» والتحقق والحفظ بيشتغلوا عليه) ⇒ مصفوفة، أو null لو مش مقروء
const SHEET = { p: 'ZVTF1_PURCHASES', s: 'ZVTF1_SALES' };
async function sheetRows(k) {
  const t = await page.evaluate((T) => { try { const c = sap.ui.getCore().byId('_' + T + '_table'), m = c && c.getModel && c.getModel(T + 'Model'), d = m && m.getData ? m.getData() : null; return Array.isArray(d) ? JSON.stringify(d) : null; } catch (e) { return null; } }, SHEET[k]).catch(() => null);
  if (t) { try { return JSON.parse(t); } catch { return null; } }
  const d = await readModel(SHEET[k] + 'Model'); return Array.isArray(d) ? d : null;
}
const sheetN = async (k) => { const a = await sheetRows(k); return a ? a.length : null; };
const busyUi = () => page.evaluate(() => [...document.querySelectorAll('.sapUiLocalBusyIndicator, .sapMBusyIndicator, .sapMBusyDialog')].some((e) => e.offsetWidth || e.offsetHeight)).catch(() => false);
// صفوف المسودة ممكن توصل بعد فتح التبويب ⇒ نستنى العدد يثبت 4 قراءات ورا بعض ومفيش مؤشر تحميل
async function stableN(k, ms = 15000) {
  let last = -1, same = 0;
  await waitFor(async () => { const n = await sheetN(k); if (n !== last || (await busyUi())) { last = n; same = 0; } else same++; return same >= 3; }, ms);   // (962) 4 قراءات متطابقة كل POLL مللي (~0.6 ث بدل 1.2)
  return last < 0 ? null : last;
}
// (948 · طلب المالك 24/12 — المهمة #25) التطبيق **بيضيف** صفوف الملف على اللي في المسودة (push) ⇒ الفواتير اتكررت والضريبة اتضاعفت.
//  ⇒ قبل الرفع: تحديد الكل + زرار «حذف» بتاع شريط الجدول نفسه (deleteRowsPress بيشيل من نفس المصفوفة اللي بتتحفظ) لحد ما العدد يبقى 0 — وإلا وقف من غير رفع.
async function clearSheet(k, U) {
  let n0 = await stableN(k);
  if (n0 === 0 && R.bundle.mode === 'update') { await waitFor(async () => (await sheetN(k)) > 0, 8000); n0 = await stableN(k); }   // مسودة موجودة وصفوفها لسه ما ظهرتش ⇒ 8 ث كمان
  if (n0 === null) { if (R.bundle.mode === 'update') throw new Stop('clear_failed', k + ':model'); return; }   // مسودة موجودة ومش عارفين فيها إيه ⇒ وقف · إقرار جديد ⇒ العدد بيتأكد بعد الرفع
  U.before = n0; if (!n0) return;
  let left = n0, r = '';
  for (let i = 0; i < 30 && left > 0 && !timedOut; i++) {
    r = await page.evaluate((T) => { try {
      const t = sap.ui.getCore().byId('_' + T + '_table'); if (!t || !t.selectAll) return 'no-table';
      const tb = t.getHeaderToolbar && t.getHeaderToolbar(), B = ((tb && tb.getContent()) || []).filter((c) => c.getIcon && c.getIcon() === 'sap-icon://delete' && c.firePress);
      if (B.length !== 1) return 'no-button'; if (!B[0].getEnabled()) return 'disabled';
      t.selectAll(); B[0].firePress(); return 'ok'; } catch (e) { return 'err'; } }, SHEET[k]).catch(() => 'err');
    if (r !== 'ok') break;
    const was = left; await waitFor(async () => { const n = await sheetN(k); return n === 0 || (n !== null && n < was); }, 5000);
    const n = await sheetN(k); if (n === null) { r = 'model'; break; } if (n >= was) { r = 'no-effect'; break; } left = n;
  }
  if (left === 0) left = await stableN(k, 6000);
  U.cleared = n0 - (left || 0);
  if (left !== 0) throw new Stop('clear_failed', k + ':' + (r === 'ok' ? 'left' : r));
  step('clear_' + k, true, { n: n0 }); log('cleared ' + k + ' ' + n0);
}
async function recheckCounts(at) {   // الشيتين لسه زي ما رفعناهم (مفيش صفوف مسودة وصلت متأخرة) ⇒ وإلا وقف
  for (const k of ['p', 's']) { const U = R.upload[k] || {}; await waitFor(async () => (await sheetN(k)) === U.rows, 12000); const n = await sheetN(k); if (n !== U.rows && !(n === null && !U.rows)) { U.model_n = n; throw new Stop('count_mismatch', at + '-' + k + ':' + (n === null ? 'model' : n + '/' + U.rows)); } }
}
// أعداد وإجماليات شيت (أرقام بس): صفوف · فواتير (رقم الفاتورة + رقم تسجيل الطرف) · صافي وضريبة — إشعار الدائن (نوع 3) بيتطرح
const numOf = (v) => Number(String(v == null ? '' : v).replace(/,/g, '')) || 0;
function sheetStat(rows) {
  const inv = new Set(); let net = 0, tax = 0;
  for (const o of rows) { const sg = String(o.DOC_TYP_S || o.DOC_TYP_P || '').trim() === '3' ? -1 : 1; if (String(o.INVNUM || '').trim()) inv.add(String(o.INVNUM).trim() + '|' + String(o.CUST_REG_NO || '').trim()); net += sg * numOf(o.NET_AMM); tax += sg * numOf(o.TAX_VAL); }
  const r2 = (x) => Math.round(x * 100) / 100; return { rows: rows.length, inv: inv.size, net: r2(net), tax: r2(tax) };
}
function csvRows(txt) {   // CSV (بعلامات تنصيص) ⇒ مصفوفة سطور
  const L = []; let row = [], f = '', q = false; const t = String(txt || '').replace(/^\ufeff/, '');
  for (let i = 0; i < t.length; i++) { const c = t[i]; if (q) { if (c === '"') { if (t[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; } else if (c === '"') q = true; else if (c === ',') { row.push(f); f = ''; } else if (c === '\n') { row.push(f); L.push(row); row = []; f = ''; } else if (c !== '\r') f += c; }
  if (f || row.length) { row.push(f); L.push(row); }
  return L.filter((r) => r.some((x) => x !== ''));
}
function csvObjs(txt) {   // صفوف بأسماء أكواد السطر التاني
  const D = csvRows(txt), H = D[1] || []; return D.slice(2).map((r) => Object.fromEntries(H.map((h, i) => [h, r[i] || ''])));
}
async function sheetCmp(k) {
  const ours = sheetStat(csvObjs(k === 'p' ? JOBD.csv_p : JOBD.csv_s)), a = await sheetRows(k), site = a ? sheetStat(a) : !ours.rows ? ours : null;
  return { ours, site, cleared: (R.upload[k] && R.upload[k].cleared) || 0, ok: !!site && site.rows === ours.rows && site.inv === ours.inv && Math.abs(site.net - ours.net) <= 0.01 && Math.abs(site.tax - ours.tax) <= 0.01 };
}
// (V4.995 · مهمة 201) سطر عليه ضريبة جدول (TAX_TYP 2) بفئة 0.14: «التحقق» على الموقع حسبه 0.14% مش 14% ⇒ الضريبة ÷ 100. المالك فتح المسودة وضغط «تحقق» تاني ⇒ اتظبطت.
//  ⇒ قبل الحفظ: ① «التحقق» مرة تانية ② لسه ⇒ نعيد رفع الشيت والفئة بالنسبة المئوية (14) للسطور دي بس ③ لسه ⇒ نرجّع ملفنا الأصلي، والمسودة تتحفظ والفرق يظهر زي الأول. الأرقام اللي بنقارن بيها ما بتتغيرش أبداً. الإيقاف: VAT_TAXFIX=0.
const taxOff = async (k) => { const c = await sheetCmp(k); return !!c.site && c.site.rows === c.ours.rows && c.site.inv === c.ours.inv && Math.abs(c.site.net - c.ours.net) <= 0.01 && Math.abs(c.site.tax - c.ours.tax) > 0.01; };
async function offRows(k) {   // السطور المختلفة (أرقام بس، بالترتيب) — null لو ترتيب الموقع مش زي الملف
  const o = csvObjs(k === 'p' ? JOBD.csv_p : JOBD.csv_s), a = await sheetRows(k); if (!a || a.length !== o.length || o.some((x, i) => Math.abs(numOf(x.NET_AMM) - numOf(a[i].NET_AMM)) > 0.01)) return null;
  return o.map((x, i) => ({ i, ty: numOf(x.TAX_TYP), sch: numOf(x.TYP_SCH), cat: numOf(x.TAX_CAT), cat_site: numOf(a[i].TAX_CAT), tax: numOf(x.TAX_VAL), tax_site: numOf(a[i].TAX_VAL) })).filter((x) => Math.abs(x.tax - x.tax_site) > 0.01);
}
async function fixTax(gate) {
  if (process.env.VAT_TAXFIX === '0') return; const F = {};
  for (const k of ['p', 's']) {
    if (!(await taxOff(k))) continue; const L = await offRows(k), X = F[k] = { n: L ? L.length : null, rows: (L || []).slice(0, 10), by: '' }; R.taxfix = F;
    await validate(); gate(); if (!(await taxOff(k))) { X.by = 'again'; continue; }
    const P = await offRows(k), pct = (P || []).filter((x) => x.ty === 2 && x.cat > 0 && x.cat < 1); if (!pct.length || pct.length !== P.length) { X.by = 'no'; continue; }
    const orig = JOBD[k === 'p' ? 'csv_p' : 'csv_s'], D = csvRows(orig), c = (D[1] || []).indexOf('TAX_CAT'); if (c < 0) { X.by = 'no'; continue; }
    for (const x of pct) D[x.i + 2][c] = String(Math.round(x.cat * 1e6) / 1e4);
    await upload(k, '\ufeff' + D.map((r) => r.map((v) => (/[",\r\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v)).join(',')).join('\r\n') + '\r\n'); gate(); await validate(); gate();
    if (!(await taxOff(k))) { X.by = 'pct'; continue; }
    X.by = 'no'; await upload(k); gate(); await validate(); gate();
  }
  if (R.taxfix) step('taxfix', true);
}
async function compareSheets() {   // بعد الحفظ: اللي على الموقع قدّام اللي عندنا
  R.cmp = {};
  for (const k of ['s', 'p']) R.cmp[k] = await sheetCmp(k);
}

// ===== الرفع =====
async function upload(k, alt) {   // k: 'p' (المشتريات) | 's' (المبيعات)
  curPage = 'upload-' + k; const U = R.upload[k] = {};
  // (5017) رسالة المرفقات اتأخرت وظهرت بعد ما عدّينا خطوتها ⇒ «لا» قبل أي ضغط على التبويبات (بتغطي زرار «تحميل»)
  { const x = await lastDialog(); if (x && /الانتباه|خاصيه المرفقات/.test(G.normText((await x.innerText({ timeout: 2000 }).catch(() => '')) || ''))) { await attentionDialog(); R.ui.attn_late = 1; } }
  const csv = alt || (k === 'p' ? JOBD.csv_p : JOBD.csv_s);
  U.rows = Math.max(0, String(csv || '').replace(/^\ufeff/, '').split(/\r?\n/).filter((x) => x.length).length - 2);
  U.tab = await clickText('tab_' + k, k === 'p' ? /^(?:\S+\s)?(المشتريات|Purchases?)(?:\s\S+)?$/i : /^(?:\S+\s)?(المبيعات|Sales)(?:\s\S+)?$/i, { sel: '[role="tab"], .sapMITBFilter, .sapMITBItem, button, a', wait: 15000 });
  if (!U.tab) throw new Stop('no_tab', k);
  await waitFor(async () => !(await busyUi()) && (await sheetRows(k)) !== null, 3000);   // (962) بدل النوم 0.8 ث: جدول التبويب اتربط بموديله
  await clearSheet(k, U);
  if (!U.rows) {   // (V5.021) إقرار صفري أو شيت من غير فواتير: التبويب اتفتح (شرط الموقع) والجدول فاضي ⇒ ما بنرفعش ملف فاضي
    U.model_n = await stableN(k, 8000); if (U.model_n) throw new Stop('count_mismatch', k + ':' + U.model_n + '/0'); U.skip = 1; step('upload_' + k, true, { n: 0, m: U.model_n }); return;
  }
  const before = (await sheetN(k)) || 0;
  U.btn = await clickText('up_' + k, /^(تحميل|Upload|استيراد|Import)$/i, { wait: 10000 });
  if (!U.btn) throw new Stop('no_upload_btn', k);
  const dlg = await waitFor(lastDialog, 10000);
  U.dialog = !!dlg;
  const scope = dlg || page;
  const inp = await waitFor(async () => { const l = scope.locator('input[type="file"]'); return (await l.count()) ? l.last() : null; }, 10000);
  if (!inp) throw new Stop('no_file_input', k);
  U.input = await inp.getAttribute('name').catch(() => '') || 'file';
  await inp.setInputFiles({ name: (k === 'p' ? 'purchases' : 'sales') + '.csv', mimeType: 'text/csv', buffer: Buffer.from(String(csv || ''), 'utf8') });
  await sleep(150 * MS);   // (962) كانت 0.5 ث — FileUploader بيلتقط change فوراً
  // (942) زرار الرفع جوه نافذة «تحديد ملف» اسمه «تحميل» (DOCUMENTS.UPLOAD) زي زرار الفتح — الرفع كله على المتصفح (csvJSON) من غير أي طلب
  U.rise = await clickText('rise_' + k, /^(تحميل|رفع|Upload)$/i, { scope: dlg || null, wait: 8000 });
  if (!U.rise) throw new Stop('no_rise_btn', k);
  // النافذة اتقفلت ⇒ تمام · رسالة ترميز/شكل («يجب أن تكون ملفات CSV بتنسيق UTF-8») ⇒ وقف upload_rejected من غير ما نكمل
  const ENC_RX = /utf-?8|تنسيق|ترميز|encoding|غير صالح|invalid/i;
  const res = await waitFor(async () => { const ld = await lastDialog(); if (ld) { const t = G.normText((await ld.innerText({ timeout: 1500 }).catch(() => '')) || ''); if (ENC_RX.test(t) && !/تحديد ملف/.test(t)) return { enc: scrubText(t).slice(0, 80) }; }
    return dlg && !(await dlg.isVisible().catch(() => false)) ? { closed: true } : null; }, 20000);
  if (res && res.enc) { U.rejected = res.enc; const ld = await lastDialog(); const cb = ld && (await findText(/^(موافق|OK|إغلاق|Close)$/i, { scope: ld, danger: null })); if (cb) await cb.el.click({ timeout: 4000 }).catch(() => {}); throw new Stop('upload_rejected', k + ':' + res.enc.slice(0, 50)); }
  U.closed = !!(res && res.closed);
  // (948) لازم عدد صفوف الموقع = صفوف الملف، ويفضل ثابت ⇒ وإلا وقف قبل «التحقق» والحفظ
  await waitFor(async () => { const n = await sheetN(k); return n === U.rows || (n !== null && n > before && n !== U.rows); }, 20000);
  U.model_n = await stableN(k, 8000);
  if (U.model_n !== U.rows && !(U.model_n === null && !U.rows)) throw new Stop('count_mismatch', k + ':' + (U.model_n === null ? 'model' : U.model_n + '/' + U.rows));
  step('upload_' + k, true, { n: U.rows, m: U.model_n });
}

// ===== (946) نوع الإقرار + بيانات الموقّع — المهمة #22: دي الخمس رسايل اللي الموقع طلبها =====
//  بنكتب في نفس خانات الشاشة (ComboBox/Input) وبنطلق حدث change زي الكتابة باليد. نقص خانة/اختيار ⇒ يتسجل في التقرير ونكمل (الموقع هيطلبها في رسايل التحقق).
//  نوع الإقرار: فيه صفوف ⇒ A «قيمة مضافة» · الملفين فاضيين ⇒ Z «صفري» · المسودة فيها نوع مختار ⇒ بيفضل. بيانات الموقّع من vat_cred (783) — القيم ما بتدخلش التقرير.
async function fillSigner(sig) {
  curPage = 'signer'; const S = R.sig = { on: !!sig, set: [], miss: [] };
  const rows = ((R.upload.p && R.upload.p.rows) || 0) + ((R.upload.s && R.upload.s.rows) || 0);
  const RT = !rows && JOBD.opts && /^[AZ]$/.test(String(JOBD.opts.rt || '')) ? JOBD.opts.rt : '';   // (V5.021 · 947) شهر من غير فواتير: النوع اللي المستخدم اختاره (صفري Z / قيمة مضافة A) بيغلب اللي في المسودة
  const L = [['A_258_TAXP_AME2', 'k', RT || (rows > 0 ? 'A' : 'Z'), RT ? 0 : 1]];
  if (sig) {
    L.push(['A_148_SIG_REP', 'k', String(sig.rep || '')], ['A_150_SIG_NAM', 'v', String(sig.nm || '')], ['A_152_SIG_TYPE', 'k', String(sig.idt || '')],
      [sig.idt === '2' ? 'A_156_SIG_PID' : 'A_154_SIG_NID', 'v', String(sig.id || '')]);
    if (sig.rep === '3') L.push(['A_158_SIG_AUT', 'v', String(sig.aut || '')]);
    L.push(['A_162_SIG', 'v', String(sig.sg || sig.nm || '')]);
  }
  for (const [f, kind, val, keep] of L) {
    const r = !val ? 'empty' : await page.evaluate(([f, kind, val, keep]) => {
      try {
        const c = sap.ui.getCore().byId('_VTF3_' + f + '_input'); if (!c) return 'no-control';
        if (c.getEnabled && !c.getEnabled()) return 'disabled';
        if (kind === 'k') {
          const cur = c.getSelectedKey(); if (cur === val || (keep && cur)) return 'kept:' + cur;
          const it = c.getItems().find((x) => x.getKey() === val); if (!it) return 'no-option';
          c.setSelectedKey(val); c.fireChange({ value: it.getText(), newValue: it.getText() }); return c.getSelectedKey() === val ? 'ok' : 'not-set';
        }
        if (c.getValue() === val) return 'kept:'; c.setValue(val); c.fireChange({ value: val, newValue: val }); return c.getValue() === val ? 'ok' : 'not-set';
      } catch (e) { return 'err'; }
    }, [f, kind, val, !!keep]).catch(() => 'err');
    if (r === 'ok' || /^kept/.test(r)) S.set.push(f); else S.miss.push(f + ':' + r);
    if (f === 'A_258_TAXP_AME2' && RT) S.rt = RT;
    if (f === 'A_258_TAXP_AME2') S.type = /^kept:/.test(r) ? r.slice(5, 7) : r === 'ok' ? val : '';
    await sleep(300 * MS);
  }
  step('signer', !S.miss.length, { n: S.set.length });
}

// ===== التحقق + الحفظ =====
async function validate() {
  curPage = 'validate'; NET.rule01 = null;
  await recheckCounts('validate');
  const ok = await clickText('validate', /^(التحقق|تحقق|التحقق من البيانات|Validate|Check)$/i, { wait: 10000 });
  if (!ok) throw new Stop('no_validate_btn');
  const r = await waitFor(() => NET.rule01, 60000);
  if (!r) throw new Stop(WRITE_BLOCKED ? 'guard_blocked' : 'validate_timeout');
  R.validate = { http: r.st, has_fd: !!(r.d && r.d.FormData), has_msgs: !!(r.d && r.d.MessageData) };
  if (r.st >= 400) throw new Stop('validate_failed', 'http-' + r.st);
  await pageTurn(); await settle(2000);   // (962) بدل النوم 0.8 ث
  // (942) رسالة FIELDNAME = ERROR_PURCHASES/ERROR_SALES ⇒ التطبيق بيفتح نافذة أخطاء الشيت (SalesPurchasesErrorDialog من ErrorMessageSet) ⇒ تتقري متخفية وتتقفل (مش خطر)
  let ms = []; try { ms = r.d && r.d.MessageData ? JSON.parse(r.d.MessageData) : []; } catch { ms = []; }
  const em = (Array.isArray(ms) ? ms : []).find((m) => /^ERROR_(PURCHASES|SALES)$/i.test(String((m && (m.FIELDNAME || m.FieldName)) || '')));
  if (em) await sheetErrorDialog(String(em.FIELDNAME || em.FieldName));
  step('validate', true);
}
async function sheetErrorDialog(field) {
  const d = await waitFor(lastDialog, 10000);
  const E = R.validate.sheet_err = { form: field.slice(0, 20), dialog: !!d };
  if (!d) return;
  const rows = d.locator('tbody tr, tr.sapMLIB, .sapMLIB');
  const n = Math.min(await rows.count().catch(() => 0), 500); E.rows = n; E.sample = [];
  for (let i = 0; i < Math.min(n, 3); i++) E.sample.push(scrubText((await rows.nth(i).innerText().catch(() => '')) || '').slice(0, 100));
  E.title = scrubText((await d.locator('.sapMTitle, header').first().innerText().catch(() => '')) || '').slice(0, 60);
  const cb = await findText(/^(إغلاق|اغلاق|Close|موافق|OK)$/i, { scope: d, danger: null });
  if (cb) { await cb.el.click({ timeout: 5000 }).catch(() => {}); E.closed_by = cb.text; } else { await page.keyboard.press('Escape').catch(() => {}); E.closed_by = 'esc'; }
  await waitFor(async () => !(await d.isVisible().catch(() => false)), 5000);
}
async function dialogGate(d, key) {   // نص الرسالة بعد التطبيع: لازم فيه «حفظ»/«مسودة» ومفيهوش تقديم/إرسال/اعتماد/نهائي… ⇒ وإلا وقف من غير ضغط
  const txt = ((await d.innerText({ timeout: 2000 }).catch(() => '')) || '');
  const v = G.dialogVerdict(txt); R.ui[key + '_len'] = txt.length;
  if (!v.ok) { R.ui.confirm_danger = v.why; R.ui.confirm_at = key; throw new Stop('confirm_danger', key + ':' + v.why); }
}
async function confirmIfAsked() {   // تأكيد الحفظ (MessageBox) — مرة واحدة · نعم/موافق بس، وبعد قراءة نص الرسالة
  const d = await waitFor(lastDialog, 3000); if (!d) return false;
  await dialogGate(d, 'confirm');
  const y = await findText(/^(نعم|موافق|OK|Yes|حفظ)$/i, { scope: d }); if (!y) return false;
  await y.el.click({ timeout: 5000 }).catch(() => {}); R.ui.confirm = y.text; return true;
}
async function saveDraft() {
  if (PAYD) await payRecheck('save'); else await recheckCounts('save');
  curPage = 'save'; NET.save = null; NET.saveErr = null; const wb0 = WRITE_BLOCKED; SAVE_WAIT.on = true;
  try {
    const ok = await clickText('save', PAYD ? /^(حفظ المسودة|حفظ مسودة|حفظ كمسودة)$/ : /^(حفظ|حفظ كمسودة|حفظ مسودة|حفظ المسودة|Save|Save as draft|Save draft)$/i, { wait: 10000 });   // (967) المرتبات: «حفظ المسودة» بالاسم بس
    if (!ok) throw new Stop('no_save_btn');
    if (!(await waitFor(() => NET.save || NET.saveErr || WRITE_BLOCKED > wb0, 2500))) await confirmIfAsked();
    const r = await waitFor(() => NET.save || NET.saveErr || (WRITE_BLOCKED > wb0 ? 'blocked' : null), 60000);
    if (WRITE_BLOCKED > wb0 || r === 'blocked') throw new Stop(/^submit:/.test(TRIP) ? 'submit_blocked' : 'guard_blocked', 'save');
    if (!r) throw new Stop('save_timeout');
    if (NET.saveErr && !NET.save) throw new Stop('save_failed', String(NET.saveErr).slice(0, 40));
    const s = NET.save, d = s.d && typeof s.d === 'object' ? s.d : {};
    R.save = { http: s.st, verb: s.m, mode: s.key ? 'update' : 'create', sent: s.sent, st: String(d.StatusID || s.sent || '').slice(0, 16), id: String(d.FormBundleID || s.key || '').slice(0, 30) };
    if (s.st >= 400) throw new Stop('save_failed', 'http-' + s.st);
    if (String(R.save.st).toUpperCase() !== 'DRAFT') throw new Stop('save_status', R.save.st);
    step('save', true, { mode: R.save.mode });
    await waitFor(async () => (await lastDialog()) || !(await busyUi()), 1500);   // (962) بدل النوم 0.6 ث: رسالة النجاح ظهرت أو الصفحة هدت
    const d2 = await lastDialog(); if (d2) { await dialogGate(d2, 'd2'); const y = await findText(/^(موافق|OK|إغلاق|Close)$/i, { scope: d2 }); if (y) await y.el.click({ timeout: 4000 }).catch(() => {}); }
  } finally { SAVE_WAIT.on = false; }
}

// ===== القراءة: الخانات + الرسائل (من غير بيانات شخصية) =====
const NUM_RX = /^-?[\d,]+(\.\d+)?$/;
const lc = (o) => { const x = {}; for (const k of Object.keys(o || {})) x[k.toUpperCase()] = o[k]; return x; };
const PRIV_RX = /SIG_(NAM|NID|PID|AUT)$|^A_162_SIG$/;   // (946) هوية الموقّع: «مليانة/فاضية» بس في التقرير، ولا رقم
function fieldVal(v) { const s = String(v == null ? '' : v).trim(); if (NUM_RX.test(s) && s.replace(/[,\-.]/g, '').length <= 15) return Number(s.replace(/,/g, '')); return { filled: s !== '' }; }
function parseFD(arr) {
  const out = { main: {}, tables: {} }; let n = 0;
  for (const it0 of Array.isArray(arr) ? arr.slice(0, 5000) : []) {
    const it = lc(it0), g = String(it.TABLEFORM || it.FORMID || '').slice(0, 40); if (!/^VTF3/i.test(g)) continue;   // سطور ZVTF1_* (فيها بيانات العملاء) ما بتتقريش
    const data = Array.isArray(it.DATA) ? it.DATA : [];
    const f = {}; for (const d0 of data.slice(0, 200)) { const d = lc(d0); const k = String(d.FIELDNAME || '').slice(0, 40); if (!/^[\w.-]+$/.test(k)) continue; f[k] = PRIV_RX.test(k) ? { filled: String(d.FIELDVALUE == null ? '' : d.FIELDVALUE).trim() !== '' } : fieldVal(d.FIELDVALUE); n++; }
    if ((!it.TABLEFORM || g === String(it.FORMID || '')) && !/^VTF3T_/i.test(g)) for (const [k, v] of Object.entries(f)) {   // (948) الموقع الحقيقي بيرجّع خانات الجداول جوه VTF3 نفسه — أكتر من فئة ⇒ نفس الخانة بتتكرر ⇒ بتتجمع
      if (typeof v === 'number' && /^A_0(20|22|24|26|34|36|38|40)_/.test(k)) { const rp = out.rep || (out.rep = {}); if ((rp[k] = rp[k] || []).length < 12) rp[k].push(v); }   // (V4.997) كل تكرار للخانة لوحده (القيمة المجمّعة في main زي ما هي — مقارنة التقديم عليها) ⇒ الواجهة تعرف لو فيه صف إجمالي متكرر
      if (typeof v === 'number' && typeof out.main[k] === 'number' && /^A_0(20|22|24|26|34|36|38|40)_/.test(k)) out.main[k] = Math.round((out.main[k] + v) * 100) / 100; else out.main[k] = v; }
    else (out.tables[g] = out.tables[g] || []).push({ i: String(it.FIELDINDEX || '').slice(0, 6), f });
  }
  out.n = n; return out;
}
function fromModels(models) {
  const out = { main: {}, tables: {} }; let n = 0;
  const conv = (o) => { const f = {}; for (const k of Object.keys(o || {}).slice(0, 200)) { if (!/^[\w.-]+$/.test(k) || (o[k] && typeof o[k] === 'object')) continue; f[k] = PRIV_RX.test(k) ? { filled: String(o[k] == null ? '' : o[k]).trim() !== '' } : fieldVal(o[k]); n++; } return f; };
  for (const [name, d] of Object.entries(models)) {
    if (!d) continue;
    if (name === 'VTF3Model') Object.assign(out.main, conv(Array.isArray(d) ? d[0] : d));
    else { const arr = Array.isArray(d) ? d : (Object.values(d).find(Array.isArray) || [d]); out.tables[name] = arr.slice(0, 200).map((o, i) => ({ i: String((o && (o.FieldIndex || o.FIELDINDEX)) || i + 1), f: conv(o) })); }
  }
  out.n = n; return out;
}
const MODEL_TABLES = ['VTF3Model', 'VTF3T_FORM10_SALES', 'VTF3T_FORM10_INPUT', 'VTF3T_FORM10_TSUM1', 'VTF3T_FORM10_TTADDVAL', 'VTF3T_FORM10_VAT', 'VTF3T_FORM10_VIN', 'VTF3T_FORM10_TSUM2', 'VTF3T_FORM10_DOC'];
function scrubText(s) {
  let o = normDigits(String(s == null ? '' : s)).replace(/\s+/g, ' ').trim();
  for (const x of [...SECRETS].sort((a, b) => b.length - a.length)) if (x.length >= 4 && o.includes(x)) o = o.split(x).join('«محذوف»');
  return o.replace(/[23](?:[ -]?\d){13}/g, '«رقم قومي»').replace(/\d{8,}/g, (m) => '…' + m.slice(-4)).replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '<email>').slice(0, 200);
}
// (V4.997) رد «التحقق» على الموقع الحقيقي ممكن يبقى الخانات اللي اتغيّرت بس (مهمة 203: مسودة محسوبة ⇒ 5 خانات ومفيش 040/046/048) ⇒ النموذج الفعلي = اللي الصفحة بعتته في طلب التحقق + فوقه الرد.
//   رد كامل (مفيش خانة رقمية في الطلب ناقصة منه) أو من غير FormData ⇒ زي الأول بالظبط. الشك بيوقف: جسم التقديم لازم يطابق الناتج ده خانة بخانة (vatBodyDiff). الطلب في الذاكرة بس — التقرير فيه أسماء خانات وأعداد من غير قيم.
const fdG = (o, n) => { for (const k of Object.keys(o || {})) if (k.toUpperCase() === n) return o[k]; return undefined; };
const fdK = (o, n) => Object.keys(o || {}).find((k) => k.toUpperCase() === n) || n;
const fdD = (it) => (Array.isArray(fdG(it, 'DATA')) ? fdG(it, 'DATA') : []), fdNo = (v) => String(v == null ? '' : v).trim().replace(/^0+(?=\d)/, '');
const isV3 = (it) => String(fdG(it, 'FORMID') || '') === 'VTF3';
function fdShape(a) { return (a || []).filter(isV3).slice(0, 40).map((it) => ({ t: String(fdG(it, 'TABLEFORM') || '').slice(0, 30), i: fdNo(fdG(it, 'FIELDINDEX')).slice(0, 6), n: fdD(it).length, f: fdD(it).map((d) => String(fdG(d, 'FIELDNAME') || '')).filter((k) => /^A_0(2|3|4|5)\d_/.test(k)).map((k) => k.slice(2, 5)).join(' ').slice(0, 160) })); }
function effFD() {
  const r = NET.rule01, rs = r && r.d && typeof r.d.FormData === 'string' ? r.d.FormData : null; if (!rs || !r.req || env.VAT_OFF_EFFFD === '1') return rs;
  let A, B; try { A = JSON.parse(r.req); B = rs.trim() ? JSON.parse(rs) : []; } catch { return rs; } if (!Array.isArray(A) || !A.length || !Array.isArray(B)) return rs;
  const have = new Set(B.filter(isV3).flatMap((it) => fdD(it).map((d) => String(fdG(d, 'FIELDNAME') || ''))));
  const part = A.filter(isV3).some((it) => fdD(it).some((d) => { const v = fieldVal(fdG(d, 'FIELDVALUE')), k = String(fdG(d, 'FIELDNAME') || ''); return typeof v === 'number' && v && /^A_\d{3}_/.test(k) && !have.has(k); }));
  r.eff = { part, req: fdShape(A), rs: fdShape(B) }; if (!part) return rs;
  const key = (it) => ['FORMID', 'TABLEFORM'].map((n) => String(fdG(it, n) || '').trim()).concat(fdNo(fdG(it, 'FORMNO')), fdNo(fdG(it, 'FIELDINDEX'))).join('|'), nth = (C) => (it) => { const k = key(it); C[k] = (C[k] || 0) + 1; return k + '#' + C[k]; };
  const ka = nth({}), kb = nth({}), out = A.map((it) => ({ ...it, [fdK(it, 'DATA')]: fdD(it).map((d) => ({ ...d })) })), ix = new Map(out.map((it) => [ka(it), it]));
  for (const it of B) {
    const t = ix.get(kb(it)); if (!t) { out.push(it); continue; } const D = t[fdK(t, 'DATA')];
    for (const d of fdD(it)) { const fn = String(fdG(d, 'FIELDNAME') || ''), x = D.find((q) => String(fdG(q, 'FIELDNAME') || '') === fn); if (x) x[fdK(x, 'FIELDVALUE')] = fdG(d, 'FIELDVALUE'); else D.push({ ...d }); }
  }
  return JSON.stringify(out);
}
async function readSite() {
  curPage = 'read';
  const d = NET.rule01 && NET.rule01.d ? NET.rule01.d : {};
  const ef = PAYD ? d.FormData : effFD(); let fd = null; try { fd = ef ? JSON.parse(ef) : null; } catch { fd = null; }
  let site = fd ? parseFD(fd) : null;
  if (site && site.n) site.src = 'rule01';
  else { const models = {}; for (const n of MODEL_TABLES) models[n] = await readModel(n); site = fromModels(models); site.src = site.n ? 'model' : 'none'; site.models = Object.keys(models).filter((k) => models[k]); }
  if (!PAYD && NET.rule01 && NET.rule01.eff) site.eff = NET.rule01.eff;   // (V4.997) شكل الطلب والرد: أسماء خانات وأعداد بس
  R.site = site;
  let ms = []; try { ms = d.MessageData ? JSON.parse(d.MessageData) : []; } catch { ms = []; }
  R.msgs = (Array.isArray(ms) ? ms : []).slice(0, 400).map((m0) => { const m = lc(m0);
    return { t: scrubText(m.MESSAGETEXT || m.MESSAGE || m.TEXT), f: String(m.FIELDNAME || '').slice(0, 40), ty: String(m.MESSAGETYPE || m.TYPE || '').slice(0, 4), form: String(m.FORMID || '').slice(0, 30), no: String(m.FORMNO || '').slice(0, 6), line: String(m.LINE_NO || m.LINENO || '').slice(0, 8) }; });
  step('read', true, { src: site.src, n: site.n, msgs: R.msgs.length });
}

// ===== (V4.964 · pay964) إقرار المرتبات الشهري U001 — مسودة بس =====
//  الدخول لموقع الإقرارات (doLogin) ⇒ منظومة المرتبات بنفس الجلسة (SSO — اتأكد في 66/71؛ لو طلبت دخول ⇒ مرة واحدة بنفس البيانات) ⇒ كارت «التزامات التقديم» ⇒ صف U001 للفترة
//  ⇒ «اختر النموذج» (U001) ⇒ «موافق» ⇒ النموذج ⇒ تبويب العاملين ⇒ أعمدة الجدول من الموقع نفسه (عنوان + مسار الربط) ⇒ المطابقة (pay_map.mjs) — ناقص إجباري ⇒ map_needed من غير أي رفع
//  ⇒ مسح الصفوف القديمة (مسودة موجودة) ⇒ رفع CSV بنفس شكل قالب ق.م ⇒ العدد والإجماليات = إقرارنا (pay_decl) ⇒ «التحقق» (RuleID 01) ⇒ «حفظ المسودة» (DRAFT بس) ⇒ التأكد إنها ظاهرة في FormBundles ⇒ الخروج من الاتنين.
const PAY_OBL = (o) => (!o.FormBundleTypeID || String(o.FormBundleTypeID).trim() === PM.PAY_FORM.form) && (!o.RevenueType || String(o.RevenueType).trim() === PM.PAY_FORM.rev);
async function payEnter(credP) {
  curPage = 'pay'; const t0 = Date.now(); const P = R.pay.enter = {};
  if (!PAY_URL) throw new Stop('unexpected', 'no-pay-url');
  const r = await page.goto(PAY_URL, { waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => null); P.http = r ? r.status() : 0;
  const onPay = async () => { if (page.isClosed() || !isPay(page.url())) return false; let p = ''; try { p = new URL(page.url()).pathname; } catch { /* */ } return !/^\/sap\/saml2\//.test(p) && !(await firstVisible(PW_SELS)) && (await page.evaluate(() => !!(window.sap && sap.ui)).catch(() => false)); };
  const first = await waitFor(async () => (await firstVisible(PW_SELS)) ? 'pw' : (await onPay()) ? 'app' : null, 30000);
  if (first === 'pw') {   // الدخول الموحّد ما اتنقلش ⇒ مرة واحدة بنفس البيانات (من غير إعادة)
    P.sso = 'not-carried'; curPage = 'login'; const cred = await credP;
    const uF = await firstVisible(USER_SELS), pwF = await firstVisible(PW_SELS); if (!uF || !pwF) throw new Stop('unexpected', 'pay-login-fields');
    await uF.el.fill(String(cred.user)); await pwF.el.fill(String(cred.pw)); const sb = await firstVisible(SUBMIT_SELS);
    if (sb) await sb.el.click({ timeout: 8000 }); else await pwF.el.press('Enter');
    await waitFor(async () => (await onPay()) || (await kcMsg()) ? true : null, 45000); curPage = 'pay';
    if (!(await onPay())) { const msg = scrubText(await kcMsg()).replace(/\d{4,}/g, '#'); P.msg = msg;
      if (msg && LOCKED_RX.test(G.normText(msg))) throw new Stop('login_action', 'pay: ' + msg); if (msg && (BADCRED_RX.test(msg) || BADCRED_RX.test(G.normText(msg)))) throw new Stop('login_failed', 'pay: ' + msg);
      throw new Stop('login_unknown', 'pay'); }
    P.login = 'ok';
  } else if (first === 'app') P.sso = 'carried'; else throw new Stop('unexpected', 'pay-not-opened');
  await appReady(); P.ms = Date.now() - t0; step('pay_enter', true, { sso: P.sso });
}
async function payOpenPeriod() {
  curPage = 'pay-obl'; NET.obl = null;
  const t = await waitFor(async () => (NET.obl ? 'loaded' : clickOblTile()), 20000);
  if (!t) throw new Stop('unexpected', 'no-obligations-tile');
  if (!(await waitFor(() => NET.obl, 30000))) throw new Stop('unexpected', 'no-obligations-data');
  const scan = () => { R.obl.n = NET.obl.length; R.obl.keys = [...new Set(NET.obl.flatMap((o) => Object.keys(o || {})))].filter((k) => k !== '__metadata').slice(0, 30);
    R.obl.periods = [...new Set(NET.obl.filter(PAY_OBL).map(oblKey).filter((x) => /^\d{4}$/.test(x)))].slice(0, 24); return NET.obl.filter((o) => oblKey(o) === PID && PAY_OBL(o)); };
  let mine = scan();
  if (!mine.length) { R.ui.obl_filter = await switchOblFilterAll(); if (R.ui.obl_filter) mine = scan(); }
  R.obl.in_data = mine.length;
  if (!mine.length) { R.obl.match = 'none'; throw new Stop('period_not_found', PID); }
  for (const o of mine) { const f = oblFiled(o); if (f) { R.obl.status = f; throw new Stop('already_filed', 'obligation:' + f.k + '=' + f.v); } }
  if (!ACCT) pinAcctFromObl(mine);
  await waitFor(async () => !(await busyUi()), 4000);
  const rx = periodRx(R.ym, PID), rowSel = 'tr, [role="row"], .sapMLIB, li';
  let row = null; const i = NET.obl.indexOf(mine[0]); const cand = page.locator('[id$="-idFilingObligationsTable-' + i + '"]');
  if ((await cand.count().catch(() => 0)) && (await cand.first().isVisible().catch(() => false))) { const tx = normDigits(((await cand.first().innerText().catch(() => '')) || '').replace(/\s+/g, ' ')); if (PM.PAY_FORM.desc.test(tx) && rx.test(tx)) { row = cand.first(); R.obl.match = 'index'; } }
  if (!row) { const loc = page.locator(rowSel); const n = Math.min(await loc.count(), 300);
    for (let k = 0; k < n && !row; k++) { const e = loc.nth(k); if (!(await e.isVisible().catch(() => false))) continue; const tx = normDigits(((await e.innerText().catch(() => '')) || '').replace(/\s+/g, ' ')); if (tx.length < 400 && PM.PAY_FORM.desc.test(tx) && rx.test(tx)) { row = e; R.obl.match = 'text'; } } }
  if (!row) { R.obl.match = 'none'; throw new Stop('period_not_found', PID + ':row'); }
  const oblHash = await page.evaluate(() => location.hash.split('?')[0]).catch(() => '');
  const toForm = () => page.evaluate(([h0, f]) => { const h = location.hash.split('?')[0]; return h !== h0 && (/Form/i.test(h) || h.includes(f)); }, [oblHash, PM.PAY_FORM.form]).catch(() => false);
  await row.click({ timeout: 8000 }).catch(() => {}); R.ui.open = 'row';
  const chosen = await chooseFormDialog(toForm, PM.PAY_FORM.desc);
  if (chosen) { if (!(await waitFor(toForm, 25000))) await afterChoiceDialog(toForm); }
  if (!(await waitFor(toForm, 20000))) throw new Stop('unexpected', 'form-not-opened');
  curPage = 'pay-form'; R.ui.form_hash = await page.evaluate(() => location.hash.split('?')[0].slice(0, 30)).catch(() => '');
  await settle(6000);
  // رسالة وقت الفتح: «يرجى الإنتباه»/المرفقات ⇒ «لا» (زي ق.م) · أي رسالة تانية ⇒ وقف من غير ضغط
  const d = await waitFor(lastDialog, 4000);
  if (d) { const tx = G.normText((await d.innerText({ timeout: 2000 }).catch(() => '')) || '');
    if (/الانتباه|المرفقات/.test(tx)) { const no = await findText(/^(لا|No)$/i, { scope: d, danger: null }); if (!no) throw new Stop('unexpected', 'attn-no-button'); await no.el.click({ timeout: 5000 }).catch(() => {}); R.ui.attn = no.text; }
    else throw new Stop('site_message', 'open:' + scrubText(tx).slice(0, 50)); }
  step('form', true);
}
// جداول الصفحة (UI5) ⇒ [{id, model, path, cols:[{label, path}], n}] — أسماء بس، من غير قيم
const readTables = () => page.evaluate(() => {
  const out = []; let core; try { core = sap.ui.getCore(); } catch (e) { return out; }
  const pathOf = (x) => { if (!x) return ''; for (const k of ['text', 'value', 'selectedKey', 'number']) { try { const p = (x.getBindingPath && x.getBindingPath(k)) || ((x.getBindingInfo && x.getBindingInfo(k) && x.getBindingInfo(k).parts && x.getBindingInfo(k).parts[0]) || {}).path; if (p) return String(p); } catch (e) { /* */ } } return ''; };
  const head = (c) => { try { const h = (c.getHeader && c.getHeader()) || (c.getLabel && c.getLabel()); return String((h && h.getText && h.getText()) || ''); } catch (e) { return ''; } };
  for (const el of [...document.querySelectorAll('.sapMList, .sapMListTbl, .sapUiTable, table')].filter((e) => e.id).slice(0, 30)) {
    let c = null; try { c = core.byId(el.id); } catch (e) { c = null; } if (!c || !c.getBindingInfo) continue;
    const bi = c.getBindingInfo('items') || c.getBindingInfo('rows'); if (!bi) continue;
    const cols = c.getColumns ? c.getColumns() : []; let paths = [];
    if (bi.template && bi.template.getCells) paths = bi.template.getCells().map(pathOf); else paths = cols.map((col) => pathOf(col.getTemplate && col.getTemplate()));
    let n = null; try { const m = c.getModel(bi.model); const d = m && m.getData ? m.getData() : null; const a = !bi.path || bi.path === '/' ? d : String(bi.path).split('/').filter(Boolean).reduce((o, k) => (o ? o[k] : undefined), d); n = Array.isArray(a) ? a.length : null; } catch (e) { /* */ }
    out.push({ id: el.id, model: String(bi.model || ''), path: String(bi.path || ''), cols: paths.map((p, i) => ({ label: head(cols[i]).slice(0, 60), path: p.slice(0, 60) })), n });
  }
  return out; }).catch(() => []);
const empRows = (T) => page.evaluate((T) => { try { const c = sap.ui.getCore().byId(T.id), m = c.getModel(T.model || undefined), d = m.getData(); const a = !T.path || T.path === '/' ? d : T.path.split('/').filter(Boolean).reduce((o, k) => (o ? o[k] : undefined), d); return Array.isArray(a) ? JSON.stringify(a) : null; } catch (e) { return null; } }, T).then((t) => { try { return t ? JSON.parse(t) : null; } catch { return null; } }).catch(() => null);
const empN = async (T) => { const a = await empRows(T); return a ? a.length : null; };
let PAYT = null, PAYMAP = null;
const PAYSITE = () => !!(JOBD && JOBD.pay && JOBD.pay.fmt === 'site');   // (966 · 868) إقرار بقالب الموقع (EI/DTE…) ⇒ ملف الرفع زي ملف المالك بالظبط (سطر أكواد واحد) · الموقع بيحسب الضريبة/الإجماليات
// (966) «نوع الصرفية» — القايمة المنسدلة اللي جنب الرفع على الموقع (UI5 Select/ComboBox بعنوان «نوع الصرفية»): بنقرا الخيارات (نصوص الموقع — مش بيانات شخصية) ونختار اللي في الإقرار.
//  ده اختيار في الشاشة بس (مفيش طلب كتابة) — الحفظ لسه «حفظ مسودة» بس والحارس payHardCheck زي ما هو.
async function payDisb(at) {
  const want = String((JOBD.pay && JOBD.pay.disb) || '').trim(), D = R.pay.disb = R.pay.disb || { want: !!want };
  const r = await page.evaluate((want) => {
    let core; try { core = sap.ui.getCore(); } catch (e) { return { found: false }; }
    const N = (s) => String(s || '').replace(/[\u064B-\u0652\u0640]/g, '').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/\s+/g, ' ').trim(), RX = /نوع\s*(ال)?صرف/;
    let c = null;
    for (const lb of document.querySelectorAll('label, .sapMLabel, .sapMText')) { if (!RX.test(N(lb.textContent)) || lb.textContent.length > 60) continue;
      const ids = [String(lb.getAttribute('for') || '').replace(/-(inner|arrow|label|hiddenSelect|hiddenInput)$/, '')]; try { const lc = core.byId(lb.id); if (lc && lc.getLabelFor) ids.push(String(lc.getLabelFor() || '')); } catch (e) { /* */ }
      for (const id of ids) { const x = id && core.byId(id); if (x && x.getItems && (x.setSelectedKey || x.setSelectedItem)) { c = x; break; } } if (c) break; }
    if (!c) {   // (V4.971) العنوان مش مربوط بالقايمة ⇒ القايمة الوحيدة اللي خياراتها «صرفية …»
      const H = []; for (const e of document.querySelectorAll('.sapMSlt[id], .sapMComboBox[id], .sapMInputBase[id]')) { const x = core.byId(e.id); if (!x || !x.getItems || !(x.setSelectedKey || x.setSelectedItem) || H.includes(x)) continue; if ((x.getItems() || []).slice(0, 30).filter((i) => /^صرفيه/.test(N(i.getText ? i.getText() : ''))).length >= 2) H.push(x); }
      if (H.length === 1) c = H[0]; }
    if (!c) return { found: false };
    const it = (c.getItems() || []).slice(0, 30), items = it.map((x) => ({ k: String(x.getKey ? x.getKey() : ''), t: String(x.getText ? x.getText() : '').slice(0, 60) })).filter((x) => x.t);
    if (!items.length) return { found: false };   // (V4.971) الخيارات لسه بتتحمّل
    const res = { found: true, opts: items.map((x) => x.t), en: !(c.getEnabled && !c.getEnabled()) };
    try { const sk = c.getSelectedKey ? c.getSelectedKey() : ''; const cur = items.find((x) => x.k === sk); res.cur = cur ? cur.t : ''; } catch (e) { res.cur = ''; }
    if (!want) return res;
    const w = N(want), ex = items.filter((x) => N(x.t) === w), part = items.filter((x) => N(x.t).includes(w) || w.includes(N(x.t)));
    const hit = ex.length === 1 ? ex[0] : !ex.length && part.length === 1 ? part[0] : null;
    if (!hit) { res.nomatch = ex.length + part.length > 1 ? 'ambiguous' : 'none'; return res; }
    if (res.cur === hit.t) { res.chosen = hit.t; return res; }   // (V4.971) متختارة خلاص
    if (!res.en) { res.nomatch = 'disabled'; return res; }
    if (c.setSelectedKey) c.setSelectedKey(hit.k); else c.setSelectedItem(it[items.indexOf(hit)]);
    const sel = c.getSelectedItem ? c.getSelectedItem() : null; try { if (c.fireChange) c.fireChange({ selectedItem: sel, value: hit.t }); if (c.fireSelectionChange) c.fireSelectionChange({ selectedItem: sel }); } catch (e) { /* */ }
    res.chosen = hit.t; res.cur = hit.t; return res;
  }, want).catch(() => ({ found: false, err: true }));
  if (!r.found) { if (!D.found) D.found = false; return D; }
  Object.assign(D, { found: true, at, opts: (r.opts || []).map((x) => scrubText(x).slice(0, 60)).slice(0, 30), cur: r.cur ? scrubText(r.cur).slice(0, 60) : '' });
  if (r.chosen) D.chosen = scrubText(r.chosen).slice(0, 60);
  if (r.nomatch) throw new Stop('map_needed', 'disb:' + r.nomatch);
  return D;
}
// (V4.971) على الموقع الحقيقي «نوع الصرفية» في تبويب «بيانات نموذج الاحتساب» (UI5 ما بيرسمش التبويب المقفول) ⇒ نفتحه ونختار منه — مهمة 86 (26/12) كانت بتدوّر وهي واقفة على «بيانات الرواتب»
async function payDisbTab(at) {
  if (!PAYSITE()) return false;
  if (!(await clickText('tab_main', /^(بيانات نموذج الاحتساب|بيانات النموذج)$/, { sel: '[role="tab"], .sapMITBFilter, .sapMITBItem', wait: 5000 }))) return false;
  await settle(3000); return !!(await waitFor(async () => (await payDisb(at)).found, 8000));
}
const payPick = () => waitFor(async () => { const L = (await readTables()).filter((t) => t.cols.length >= 3); if (!L.length) return null; return L.map((t) => ({ t, m: PM.mapColumns(t.cols) })).sort((a, b) => a.m.missing.length - b.m.missing.length || b.t.cols.length - a.t.cols.length)[0]; }, 10000);
async function payFill() {
  curPage = 'pay-emp'; const U = R.upload.emp = {}; const emps = (JOBD.pay && JOBD.pay.emps) || []; U.rows = emps.length;
  if (!emps.length) throw new Stop('no_payroll', '');
  await payDisbTab('main');   // (V4.971) قبل فتح جدول الرواتب
  U.tab = await clickText('tab_emp', /العاملين|الموظفين|بيانات العاملين|بيانات الرواتب|الرواتب|Employees/i, { sel: '[role="tab"], .sapMITBFilter, .sapMITBItem', wait: 15000 });
  if (!U.tab) throw new Stop('no_tab', 'emp');
  const best = await payPick();
  if (PAYSITE() && best) best.m = PM.mapColumns(best.t.cols, PM.EMP_COLS, ['nid', 'name']);   // (966) قالب الموقع: الملف بالأكواد مش بأعمدة الجدول ⇒ الإجباري للمطابقة = الرقم القومي والاسم (لعدّ الصفوف بس)
  R.pay.tables = (await readTables()).map((t) => ({ model: t.model.slice(0, 40), n: t.n, cols: t.cols.map((c) => ({ l: scrubText(c.label).slice(0, 40), p: c.path })) })).slice(0, 6);
  if (!best) throw new Stop('no_emp_table');
  PAYT = best.t; PAYMAP = best.m.map; R.pay.map = { by: best.m.by, cols: best.m.map, missing: best.m.missing, unused: best.m.unused, confirmed: PM.PAY_FORM.confirmed };
  if (best.m.missing.length) throw new Stop('map_needed', best.m.missing.join(','));
  // مسودة فيها صفوف قديمة ⇒ «حذف» بتاع شريط الجدول نفسه لحد 0 (زي ق.م 948) — وإلا وقف من غير رفع
  let n0 = await empN(PAYT); U.before = n0;
  if (n0 === null) throw new Stop('clear_failed', 'emp:model');
  for (let k = 0; k < 20 && n0 > 0 && !timedOut; k++) {
    const r = await page.evaluate((id) => { try { const t = sap.ui.getCore().byId(id); const tb = t.getHeaderToolbar && t.getHeaderToolbar(); const B = ((tb && tb.getContent()) || []).filter((c) => c.getIcon && c.getIcon() === 'sap-icon://delete' && c.firePress);
      if (B.length !== 1 || !t.selectAll) return 'no-button'; if (!B[0].getEnabled()) return 'disabled'; t.selectAll(); B[0].firePress(); return 'ok'; } catch (e) { return 'err'; } }, PAYT.id).catch(() => 'err');
    if (r !== 'ok') throw new Stop('clear_failed', 'emp:' + r);
    const was = n0; await waitFor(async () => { const n = await empN(PAYT); return n !== null && n < was; }, 5000); n0 = await empN(PAYT); if (n0 >= was) throw new Stop('clear_failed', 'emp:no-effect');
  }
  U.cleared = (U.before || 0) - (n0 || 0);
  // الرفع
  const csv = PAYSITE() ? PM.siteCsv(emps) : PM.buildCsv(PAYT.cols, PAYMAP, emps); U.cols = PAYSITE() ? PM.SITE_CODES.length : PAYT.cols.length; U.fmt = PAYSITE() ? 'site' : 'cols';
  U.btn = await clickText('up_emp', /^(تحميل|رفع|Upload|استيراد|Import)$/i, { wait: 10000 });
  if (!U.btn) throw new Stop('no_upload_btn', 'emp');
  const dlg = await waitFor(lastDialog, 10000); U.dialog = !!dlg;
  const inp = await waitFor(async () => { const l = (dlg || page).locator('input[type="file"]'); return (await l.count()) ? l.last() : null; }, 10000);
  if (!inp) throw new Stop('no_file_input', 'emp');
  await payDisb('dialog');   // (966) لو «نوع الصرفية» في نافذة الرفع
  U.accept = String((await inp.getAttribute('accept').catch(() => '')) || '').slice(0, 60);
  if (U.accept && !/csv|text\/|\*/i.test(U.accept)) { const cb = dlg && (await findText(/^(إلغاء|Cancel|إغلاق|Close)$/i, { scope: dlg, danger: null })); if (cb) await cb.el.click({ timeout: 4000 }).catch(() => {}); throw new Stop('upload_format', U.accept.slice(0, 30)); }   // القالب xlsx بس ⇒ محتاج مولّد xlsx (بعد الاستكشاف)
  await inp.setInputFiles({ name: 'payroll_' + PID + '.csv', mimeType: 'text/csv', buffer: Buffer.from(csv, 'utf8') });
  await sleep(150 * MS);
  U.rise = await clickText('rise_emp', /^(تحميل|رفع|Upload)$/i, { scope: dlg || null, wait: 8000 });
  if (!U.rise) throw new Stop('no_rise_btn', 'emp');
  const res = await waitFor(async () => { const ld = await lastDialog(); if (ld && ld !== dlg) { const tx = G.normText((await ld.innerText({ timeout: 1500 }).catch(() => '')) || ''); if (/utf-?8|تنسيق|ترميز|encoding|غير صالح|invalid|خطأ/i.test(tx) && !/تحديد ملف/.test(tx)) return { err: scrubText(tx).slice(0, 80) }; }
    return dlg && !(await dlg.isVisible().catch(() => false)) ? { closed: true } : null; }, 20000);
  if (res && res.err) throw new Stop('upload_rejected', 'emp:' + res.err.slice(0, 50));
  await waitFor(async () => (await empN(PAYT)) === emps.length, 15000);
  await payRecheck('upload');
  const D = await payDisb('form');   // (966) أو في النموذج بعد الرفع
  if (String((JOBD.pay && JOBD.pay.disb) || '').trim() && (await payDisbTab('main2'))) {   // (V4.971) نتأكد إن الاختيار فضل بعد الرفع، ونرجع لجدول الرواتب للمراجعة
    if (!(await clickText('tab_emp2', /^(بيانات الرواتب|بيانات العاملين)$/, { sel: '[role="tab"], .sapMITBFilter, .sapMITBItem', wait: 8000 }))) throw new Stop('no_tab', 'emp');
    await waitFor(async () => (await empN(PAYT)) === emps.length, 10000); }
  if (!(JOBD.pay && String(JOBD.pay.disb || '').trim()) && D.found && D.en !== false && !D.cur && (D.opts || []).length) throw new Stop('disb_needed', String(D.opts.length));   // الموقع طالب نوع صرفية والإقرار من غيره ⇒ الخيارات في التقرير، من غير تحقق ولا حفظ
  if (JOBD.pay && String(JOBD.pay.disb || '').trim() && !D.found) throw new Stop('map_needed', 'disb:not-found');   // نوع الصرفية متحدد في الإقرار ومش لاقيين مكانه ⇒ وقف قبل التحقق/الحفظ
  step('upload_emp', true, { n: emps.length });
}
// صفوف الجدول على الموقع = إقرارنا (pay_decl) (العدد + الإجمالي + الضريبة) ⇒ وإلا وقف قبل التحقق/الحفظ
async function payRecheck(at) {
  const rows = await empRows(PAYT); const K = PAYSITE() ? ['basic'].filter((k) => PAYMAP.basic) : ['gross', 'tax'];   // (966) قالب الموقع: الضريبة/الإجمالي بيحسبهم الموقع ⇒ العدد + المرتب الأساسي بس
  const site = rows ? PM.siteTotals(rows, PAYMAP, PAYSITE() ? K : undefined) : null, ours = PM.empTotals(JOBD.pay.emps);
  R.pay.rows_cmp = { at, ours: { n: ours.n, gross: ours.gross, tax: ours.tax, si: ours.si }, site };
  if (!site || site.n !== ours.n || (site.basic !== undefined && Math.abs(site.basic - ours.basic) > 0.05) || (site.gross !== undefined && Math.abs(site.gross - ours.gross) > 0.05) || (site.tax !== undefined && Math.abs(site.tax - ours.tax) > 0.05)) throw new Stop('count_mismatch', at + ':' + (site ? site.n + '/' + ours.n : 'model'));
  if (SUBJ) { const D = PM.rowDiff(JOBD.pay.emps, rows, PAYMAP, PAYT.cols.map((c) => String(c.path || '').replace(/^\//, '')).filter(Boolean)); if (D.n) { R.submit.rows = { at, ...D }; throw new Stop('submit_rows', at + ':' + (D.bad.length ? 'م ' + D.bad.slice(0, 6).join('،') + (D.n > 6 ? '…' : '') : D.cols.join(',')) + (D.unk.length ? ' ' + D.unk.slice(0, 4).join(',') : '')); } }   // (904) نفس الإجمالي مش كفاية: موظف بموظف، ومن غير أسماء ولا أرقام قومية
}
function payParseFD(arr) {   // خانات النموذج الرئيسية بس (FormId = U001 من غير TableForm) — سطور العاملين (أسماء/أرقام قومية) ما بتتقريش
  const out = { main: {}, n: 0 };
  for (const it0 of Array.isArray(arr) ? arr.slice(0, 5000) : []) { const it = lc(it0), g = String(it.FORMID || it.TABLEFORM || ''); if (g !== PM.PAY_FORM.form || it.TABLEFORM) continue;
    for (const d0 of (Array.isArray(it.DATA) ? it.DATA : []).slice(0, 300)) { const d = lc(d0), k = String(d.FIELDNAME || '').slice(0, 40); if (!/^[\w.-]+$/.test(k)) continue; out.main[k] = /SIGN|SIG_|NAM|NID|PID|_ID$/.test(k) ? { filled: String(d.FIELDVALUE == null ? '' : d.FIELDVALUE).trim() !== '' } : fieldVal(d.FIELDVALUE); out.n++; } }
  return out;
}
// (V4.972) «احتساب» = حساب الإجمالي والضريبة على الموقع (مش تقديم). أي رسالة فيها تقديم/إرسال/نهائي ⇒ وقف من غير ضغط · رسالة خطأ ⇒ وقف قبل الحفظ ونصها في التقرير
async function payCalc() {
  curPage = 'calc'; const C = R.pay.calc = { msgs: [] }; R.validate = { skipped: 'no-button' }; NET.rule01 = null; NET.rule = null; RULES_OUT.clear(); const wb0 = WRITE_BLOCKED; let got = null;
  if (!(await clickText('calc', /^(احتساب|احتساب الضريبة|احتساب الضريبه)$/, { wait: 10000 }))) throw new Stop('no_calc_btn');
  const t0 = Date.now(); let quiet = 0;
  for (let k = 0; k < 4 && !timedOut; k++) {
    quiet = 0;
    const d = await waitFor(async () => { if (WRITE_BLOCKED > wb0) return 'blocked'; const x = await lastDialog(); if (x) return x; if (RULES_OUT.size || (await busyUi())) { quiet = 0; return null; } if (NET.rule !== got) { got = NET.rule; await pageTurn(); quiet = 0; } quiet = quiet || Date.now();   // (903) الهدوء بيتحسب من بعد الرد نفسه: قبل كده رد أبطأ من الـ1.5 ث كان بيعدّي في لحظته، والصفحة لسه ما خدتش الأرقام ⇒ «تقديم»/«حفظ» بجسم من غير خانات النموذج
      return Date.now() - quiet > (NET.rule || k ? 1500 : 6000) * MS ? 'idle' : null; }, 90000);
    if (d === 'blocked') throw new Stop(/^submit:/.test(TRIP) ? 'submit_blocked' : 'guard_blocked', 'calc:' + String(TRIP || '').slice(0, 24));
    if (!d) throw new Stop('calc_timeout'); if (d === 'idle') break;
    const raw = (await d.innerText({ timeout: 2000 }).catch(() => '')) || '', n = G.normText(raw), bad = G.DLG_DANGER.exec(n); C.msgs.push(scrubText(raw).slice(0, 160));
    if (bad) { R.ui.confirm_danger = bad[0].slice(0, 20); throw new Stop('confirm_danger', 'calc:' + bad[0].slice(0, 20)); }
    if (/خطا|خطأ|فشل|غير صحيح|غير صالح|يجب |يرجي|يرجى|برجاء|error|invalid/i.test(n)) throw new Stop('calc_failed', scrubText(raw).replace(/\s+/g, ' ').slice(0, 80));
    const y = await findText(/^(نعم|موافق|OK|Yes|إغلاق|اغلاق|Close)$/i, { scope: d }); if (!y) throw new Stop('calc_failed', 'dialog:no-button');
    await y.el.click({ timeout: 5000 }).catch(() => {}); await waitFor(async () => !(await d.isVisible().catch(() => false)), 5000);
  }
  C.ms = Date.now() - t0; const rv = NET.rule01 || NET.rule; C.http = rv ? rv.st : null; C.rid = rv ? String(rv.id || '').slice(0, 8) : '';
  if (rv && rv.st >= 400) throw new Stop('calc_failed', 'http-' + rv.st);
  let fd = null; try { fd = rv && rv.d && rv.d.FormData ? JSON.parse(rv.d.FormData) : null; } catch { fd = null; } R.site = { ...payParseFD(fd), src: fd ? 'calc' : 'none' };
  if ((await empN(PAYT)) !== ((JOBD.pay && JOBD.pay.emps) || []).length) {   // الاحتساب ممكن ينقل لتبويب تاني ⇒ نرجع للجدول عشان مراجعة قبل الحفظ
    await clickText('tab_emp3', /^(بيانات الرواتب|بيانات العاملين)$/, { sel: '[role="tab"], .sapMITBFilter, .sapMITBItem', wait: 5000 }); await settle(3000); }
  step('calc', true, { msgs: C.msgs.length });
}
async function payVerify() {
  curPage = 'pay-verify'; const V = R.pay.verify = {};
  const u = "/sap/opu/odata/sap/ERP_FMCA_MC_SRV/Accounts('" + ACCT + "')/FormBundles?$format=json&$filter=PeriodID%20eq%20'" + PID + "'";
  const r = await pageGet(u); V.http = r.st; const d = r.st === 200 ? odataD(r.t) : null; const L = d && Array.isArray(d.results) ? d.results : [];
  const mine = L.filter((b) => (!b.FormBundleTypeID || b.FormBundleTypeID === PM.PAY_FORM.form));
  V.list = mine.slice(0, 5).map((b) => ({ st: String(b.StatusID || '').slice(0, 16), id: tail4(b.FormBundleID) }));
  const hit = mine.find((b) => String(b.FormBundleID) === String(R.save.id || GCFG.draftId || '')) || mine.find((b) => /^draft$/i.test(String(b.StatusID || '')));
  V.found = !!hit; V.st = hit ? String(hit.StatusID || '').slice(0, 16) : '';
  if (!hit || !/^draft$/i.test(V.st)) throw new Stop('verify_failed', V.st || 'not-found');
  step('pay_verify', true);
}

// ===== (904 · pay_submit / vat_submit) تقديم إقرار المرتبات أو ق.م بطلب المدير =====
//  مهمة لوحدها (kind=paysubmit/vatsubmit) لأي شركة وشهر: تفتح مسودة الموقع نفسها ⇒ نفس رقم المسودة · الشركة · الشهر · أعداد الصفوف · كل الأرقام اللي المدير أكّدها ⇒ أي فرق وقف. ما بترفعش ولا بتحفظش مسودة (SAVE_WAIT مقفول طول المهمة).
//  ثم «عرض الرسائل»: كل الرسايل بتتجمع بالنوع — خطأ ⇒ وقف · تحذير غير معروف ⇒ وقف لحد ما المدير يأكّد نفس الأنواع للمحاولة دي.
//  المرتبات (known=true): «تقديم» ⇒ «تنبيه» لو فيه رسايل ⇒ «موافق» ⇒ خطوة «بيانات نموذج الاحتساب» ⇒ قراءة حالة النموذج من الموقع — هي بس اللي بتقول «اتقدّم»؛ غير كده «مش معروف».
//  ⛔ ق.م (known=false): بيقف قبل الضغطة (submit_unverified) ويسجّل الشاشة وكود الزرار نفسه (قراءة من الصفحة).
function subDraft() {
  curPage = 'sub-open'; if (R.bundle.mode !== 'update' || GCFG.draftId !== String(SUBJ.draft)) throw new Stop('draft_mismatch', R.bundle.mode === 'update' ? 'other-draft' : 'no-draft');
  if (R.bundle.seen !== 1) throw new Stop('draft_mismatch', 'bundles:' + R.bundle.seen);
}
const subCo = (ok) => { R.submit.co = !!ok; if (!ok) throw new Stop('submit_diff', 'company'); if (R.period_id !== PID || GCFG.period !== PID) throw new Stop('submit_diff', 'month'); };
function subCmp(C) { R.submit.cmp = C; const bad = C.filter((x) => !x.ok); if (!C.length || bad.length) throw new Stop('submit_diff', bad.map((x) => x.k).join(',') || 'figs'); }
function rawMain(form) { const raw = {}; try { for (const it0 of JSON.parse(PAYD ? NET.rule01.d.FormData : effFD())) { const it = lc(it0); if (it.FORMID === form && !it.TABLEFORM) for (const d0 of it.DATA || []) { const d = lc(d0); raw[d.FIELDNAME] = d.FIELDVALUE; } } } catch { /* */ } return raw; }
const digitsOf = (v) => normDigits(v == null ? '' : v).replace(/\D/g, '');
async function paySubOpen() {
  subDraft();
  if (!(await clickText('tab_emp', /العاملين|الموظفين|بيانات العاملين|بيانات الرواتب|الرواتب|Employees/i, { sel: '[role="tab"], .sapMITBFilter, .sapMITBItem', wait: 15000 }))) throw new Stop('no_tab', 'emp');
  const best = await payPick(); if (!best) throw new Stop('no_emp_table');
  if (PAYSITE()) best.m = PM.mapColumns(best.t.cols, PM.EMP_COLS, ['nid', 'name']); PAYT = best.t; PAYMAP = best.m.map; if (best.m.missing.length) throw new Stop('map_needed', best.m.missing.join(','));
  await waitFor(async () => (await empN(PAYT)) === JOBD.pay.emps.length, 15000); await payRecheck('submit'); step('sub_open', true, { n: JOBD.pay.emps.length });
}
async function paySubCheck() {   // «احتساب» (حساب على الموقع من غير حفظ) ⇒ خانات النموذج ⇒ كل رقم أكّده المدير
  await payCalc(); curPage = 'sub-check'; const C = PM.submitCompare(SUBJ.figs, (R.site && R.site.main) || {}); R.submit.cmp = C;
  const rin = digitsOf(rawMain(PM.PAY_FORM.form).A_004_TAX_REGNUM); subCo(rin !== '' && rin === String(JOBD.rin)); subCmp(C);
  await payRecheck('submit2'); step('sub_check', true, { n: C.length });
}
async function vatSubOpen() {   // الشيتين بيتقروا من جدول الموقع نفسه (وفتح التبويبات شرط الموقع: formLoadValidation) — من غير رفع ولا مسح
  subDraft(); const F = SUBJ.figs || {}, T = SUBJ.stats = {};
  for (const k of ['p', 's']) { const want = F[k] && F[k].rows; if (typeof want !== 'number') throw new Stop('submit_diff', k + '.rows');
    if (!(await clickText('tab_' + k, k === 'p' ? /^(?:\S+\s)?(المشتريات|Purchases?)(?:\s\S+)?$/i : /^(?:\S+\s)?(المبيعات|Sales)(?:\s\S+)?$/i, { sel: '[role="tab"], .sapMITBFilter, .sapMITBItem, button, a', wait: 15000 }))) throw new Stop('no_tab', k);
    await waitFor(async () => (await sheetN(k)) === want, 15000); await stableN(k, 6000); const rows = (await sheetRows(k)) || (want === 0 ? [] : null); if (!rows) throw new Stop('submit_diff', k + '.model');
    for (const o of rows) for (const f of ['CUST_NAME', 'CUST_REG_NO', 'CUST_FILE_NO', 'ADDRESS', 'ID', 'PHONE']) addSecret(o[f], 5);   // بيانات العملاء/الموردين ⇒ ما تظهرش في الرسايل ولا التقرير
    T[k] = sheetStat(rows); R.upload[k] = { rows: want, model_n: rows.length }; }
  step('sub_open', true, { n: T.s.rows + T.p.rows });
}
async function vatSubCheck() {   // «التحقق» (من غير حفظ) ⇒ كل خانة رقمية في النموذج + أعداد وإجماليات الشيتين
  subCmp(PM.vatSubmitCompare({ ...SUBJ.figs, main: {} }, {}, SUBJ.stats)); await validate(); await readSite(); curPage = 'sub-check';
  if (!R.site || R.site.src !== 'rule01') throw new Stop('submit_diff', 'no-figs');
  const raw = rawMain('VTF3'), tin = Object.keys(raw).filter((k) => /_TIN$|TAX_REGNUM$/.test(k)).map((k) => digitsOf(raw[k])).filter(Boolean);   // الرقم الضريبي مش دايماً في رد «التحقق» ⇒ الحساب نفسه اللي اتحفظت بيه المسودة، ولو الرقم موجود لازم يطابق
  subCo(!!SUBJ.acct4 && tail4(ACCT) === String(SUBJ.acct4) && tin.every((x) => x === String(JOBD.rin)));
  for (const k of ['s', 'p']) SUBJ.stats[k] = sheetStat((await sheetRows(k)) || []); subCmp(PM.vatSubmitCompare(SUBJ.figs, R.site.main, SUBJ.stats)); await recheckCounts('submit');
  { const rq = NET.rule01 && NET.rule01.req, w = rq ? PM.vatBodyPre({ figs: SUBJ.figs, stat: sheetStat }, rq) : ''; if (w) { R.submit.shape = PM.bodyShape(rq); throw new Stop('submit_diff', 'pre:' + w); } }   // (V4.998)
  await subSign(); step('sub_check', true, { n: R.submit.cmp.length });
}
async function subSign() {   // التوقيع الإلكتروني (كود الموقع: bEnabledServer && !aExecludedForms) — مطلوب أو مش معروف ⇒ وقف وخطوة الشخص نفسه
  const base = '/sap/opu/odata/sap/' + G.SRV_SUB + '/', a = await pageGet(base + 'GetEnable?$format=json'), b = await pageGet(base + 'ExcludedFormSet?$format=json'), d = a.st === 200 ? odataD(a.t) : null, x = b.st === 200 ? odataD(b.t) : null;
  const en = d ? (d.GetEnable && typeof d.GetEnable === 'object' ? d.GetEnable.Enabled : d.Enabled) : undefined, ex = !!(x && Array.isArray(x.results) && x.results.some((f) => f && f.FormType === subForm()));
  R.submit.sign = { on: typeof en === 'boolean' ? en : null, excluded: ex }; if (en !== false && !(en === true && ex)) throw new Stop('submit_sign', en === true ? 'required' : 'unreadable');
}
// ── «عرض الرسائل» ──
const subShown = () => page.evaluate(() => { const V = (e) => e && (e.offsetWidth || e.offsetHeight), T = (e) => (e.innerText || '').replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x660)).trim(); const e = [...document.querySelectorAll('[id$="idFormErrorCount"]')].find(V), L = e ? [e] : [...document.querySelectorAll('.sapMBtn, button')].filter((x) => V(x) && /^\d{1,5}$/.test(T(x)) && (x.className + ' ' + ((x.querySelector('.sapMBtnReject') || {}).className || '')).includes('Reject')); if (!L.length) return null; const t = L.length === 1 ? T(L[0]) : 'x'; return /^\d{1,5}$/.test(t) ? Number(t) : t ? 'bad' : 'empty'; }).catch(() => 'bad');   // null = مفيش عدّاد ظاهر · bad/empty = ظاهر ومش رقم («99+» أو فاضي)
let MSG_FULL = { key: null, list: null, end: false };
async function subMsgAll() {   // زرار الرسايل ⇒ القايمة ⇒ «المزيد» لحد آخرها ⇒ صفوف موديل القايمة (نص + نوع). أي شكل تاني ⇒ null = لسه مقصوصة والمدير يأكّد إن فيه أخطاء ممكن تكون مخفية. end = «المزيد» اختفى فعلاً (لو لسه ظاهر ومفيش جديد ⇒ مش الآخر)
  const b = page.locator('[id$="idFormErrorCount"]').first(); if (!(await b.isVisible().catch(() => false))) return null; await b.click({ timeout: 5000 });
  const read = () => page.evaluate(() => { const V = (e) => e.offsetWidth || e.offsetHeight, core = sap.ui.getCore(); let best = null; for (const e of [...document.querySelectorAll('.sapMDialog .sapMList[id], .sapMPopover .sapMList[id]')].filter(V)) { const c = core.byId(e.id), B = c && c.getBinding && c.getBinding('items'); if (!B || !B.getContexts) continue;
    const L = B.getContexts(0, B.getLength()).map((x) => { const o = x.getObject() || {}, u = {}; for (const k of Object.keys(o)) u[k.toUpperCase()] = o[k]; return { MESSAGETEXT: u.MESSAGETEXT, MESSAGETYPE: u.MESSAGETYPE, LINE_NO: u.LINE_NO }; }); if (!best || L.length > best.length) best = L; } return best ? JSON.stringify(best) : ''; }).then((t) => (t ? JSON.parse(t) : null));
  let L = await waitFor(read, 5000), end = false; for (let i = 0; L && i < 60 && !timedOut; i++) { const m = page.locator('.sapMDialog .sapMGrowingListTrigger, .sapMPopover .sapMGrowingListTrigger').first(), gone = async () => !(await m.isVisible().catch(() => true)); if (await gone()) { await sleep(400 * MS); if (await gone()) { L = (await read()) || L; end = true; break; } } const n = L.length; await m.click({ timeout: 5000 }); const x = await waitFor(async () => { const y = await read(); return y && y.length > n ? y : null; }, 5000); if (!x) break; L = x; }
  const dl = page.locator('.sapMDialog, .sapMPopover').last(), y = await findText(/^(إغلاق|اغلاق|Close)$/i, { scope: dl, danger: null }); if (y) await y.el.click({ timeout: 5000 }).catch(() => {}); else await page.keyboard.press('Escape');
  if (await waitFor(async () => !(await dl.isVisible().catch(() => false)), 5000) === null) throw new Stop('submit_msgs', 'list-open'); return L && L.every((m) => m.MESSAGETEXT && m.MESSAGETYPE) ? { list: L, end } : null;
}
async function subMsgs() {   // MessageData بتاع آخر «احتساب»/«التحقق» = القايمة الكاملة اللي نافذة «عرض الرسائل» بتتبني منها
  const d = NET.rule01 && NET.rule01.st < 400 && NET.rule01.d; let list = null; if (d && typeof d.MessageData === 'string') { try { list = d.MessageData.trim() ? JSON.parse(d.MessageData) : []; } catch { list = null; } }
  let sh = await subShown(), partial = sh === 'bad' || (sh === 'empty' && !!(list && list.length));
  if (list && (partial || list.length === PM.MSG_CAP || Number(sh) > list.length)) { if (MSG_FULL.key !== d.MessageData && !(TICKET && TICKET.pressed)) { const A = await subMsgAll().catch((e) => { if (e instanceof Stop) throw e; return null; }); MSG_FULL = { key: d.MessageData, list: A && A.list, end: !!(A && A.end) }; sh = await subShown(); }   // (مراجعة 2) مقصوصة ⇒ نحاول القايمة الكاملة من الشاشة
    const full = MSG_FULL.key === d.MessageData && MSG_FULL.list; if (full && full.length > list.length) { list = full; R.submit.msgs_from = 'screen'; partial = !MSG_FULL.end || sh !== full.length; } }   // كاملة = وصلنا لآخرها **والعدّاد رقم** بيساوي العدد
  const J = PM.judgeMsgs({ kind: subKind(), list, shown: typeof sh === 'number' ? sh : null, partial, ack: Array.isArray(SUBJ.ack) ? SUBJ.ack : [], scrub: scrubText }); R.submit.msgs = { n: J.n, shown: J.shown, cut: J.cut, need: J.need, groups: J.groups }; return J;
}
async function subJudge() {
  curPage = 'sub-msgs'; const J = await subMsgs(); step('sub_msgs', J.ok, { n: J.n }); if (J.ok) return;
  throw new Stop(J.why === 'errors' ? 'submit_errs' : J.why === 'warn' ? 'submit_warn' : 'submit_msgs', J.why === 'errors' ? 'n:' + J.groups.filter((g) => g.ty === 'E').reduce((a, g) => a + g.n, 0) : J.why === 'warn' ? 'types:' + J.left.filter((k) => k !== 'cut').length + (J.cut ? '+cut' : '') : J.why);
}
// شكل الشاشة قبل الضغطة: الأزرار + كود زرار «تقديم» ودوال الكنترولر اللي بيناديها + نصوص الرسايل (كود الموقع المنشور — من غير بيانات)
const subScreen = () => page.evaluate(() => { const o = { btns: [], fn: {}, txt: {} }; let left = 60000; const core = sap.ui.getCore();
  for (const e of [...document.querySelectorAll('.sapMBtn[id], button[id]')].slice(0, 80)) { const c = core.byId(e.id), t = (e.innerText || '').replace(/\s+/g, ' ').trim(); if (!e.offsetWidth || !t || t.length > 40) continue; o.btns.push({ id: e.id.slice(0, 80), t, en: c && c.getEnabled ? !!c.getEnabled() : !e.disabled });
    if (t !== 'تقديم' || !c || !c.mEventRegistry) continue;
    for (const h of c.mEventRegistry.press || []) { const put = (k, f) => { if (typeof f !== 'function' || o.fn[k]) return; const s = String(f).slice(0, Math.min(9000, left)); left -= s.length; if (s) o.fn[k] = s; }; put('press', h.fFunction);
      const L = h.oListener; for (let p = L, d = 0; p && d < 4; p = Object.getPrototypeOf(p), d++) for (const k of Object.getOwnPropertyNames(p)) if (/submit|processForm|digital|signat|validateFormData|formLoadValidation|openDialog|onFormSaved/i.test(k)) { let f = null; try { f = p[k]; } catch (x) { /* */ } put(k, f); }
      try { const P = L.getDataProvider && L.getDataProvider(); for (let p = P, d = 0; p && d < 4; p = Object.getPrototypeOf(p), d++) for (const k of Object.getOwnPropertyNames(p)) if (/processForm|validateFormData|submit/i.test(k)) put('dp.' + k, p[k]); } catch (x) { /* */ }
      try { for (const k of ['FROMS.SUBMIT_MSG', 'FORMS.SUBMIT_MSG', 'FORMS.CHECKFIRSTMSG', 'FORM_SUBMITTED_SUCCESSFULLY']) o.txt[k] = String(L.getText(k)).slice(0, 200); } catch (x) { /* */ } } }
  return o; }).catch(() => null);
const cairoDay = (t) => new Date(t).toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });   // (مراجعة 2) استلام أقدم من يوم قبل المحاولة = مش هي (نفس شرط 904 — والتاريخ بيرجع UTC، فتقديم بعد نص الليل بيظهر بتاريخ امبارح)
async function subRead() {   // الحالة الفعلية من قايمة النماذج على الموقع
  curPage = 'sub-read'; const r = await pageGet("/sap/opu/odata/sap/ERP_FMCA_MC_SRV/Accounts('" + ACCT + "')/FormBundles?$format=json&$filter=PeriodID%20eq%20'" + PID + "'"), d = r.st === 200 ? odataD(r.t) : null;
  const hit = (d && Array.isArray(d.results) ? d.results : []).find((b) => String(b.FormBundleID) === GCFG.draftId && String(b.FormBundleTypeID || subForm()) === subForm() && String(b.PeriodID || '') === PID && (!b.AccountID || String(b.AccountID) === ACCT)); const S = R.submit; S.read = r.st; S.st = S.at = undefined; if (!hit) return;
  S.st = String(hit.StatusID || '').slice(0, 20); const k = Object.keys(hit).find((x) => /recei|submi/i.test(x) && /^(\/Date\(|\d{4}-)/.test(String(hit[x]))); S.at = k ? sapDate(hit[k]) || null : null;
  if (subC().filed.includes(S.st) && S.at && S.at >= cairoDay(TICKET.armedAt - 86400000)) { S.out = 'submitted'; S.no = String(hit.FormBundleID); }   // «مقدَّم» = حالة معروفة + رقم + تاريخ، لنفس المسودة والحساب والفترة (المسودة كمان ليها تاريخ ⇒ التاريخ لوحده مش دليل)
  step('sub_read', S.out === 'submitted');
}
const dlgParts = (d) => d.evaluate((el) => {   // عنوان · نص · أزرار — النص = كل نص ظاهر في النافذة غير العنوان والأزرار (مش ناقص منه حاجة)
  const V = (e) => !!(e && (e.offsetWidth || e.offsetHeight || e.getClientRects().length)), C = (s) => String(s || '').replace(/\s+/g, ' ').trim(), B = [...el.querySelectorAll('button, [role="button"], .sapMBtn')].filter(V), T = [...el.querySelectorAll('.sapMTitle, .sapMDialogTitle, header')].find(V) || null;
  const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), out = []; for (let n = w.nextNode(); n; n = w.nextNode()) { const p = n.parentElement; if (!C(n.nodeValue) || /^(SCRIPT|STYLE)$/.test(p.tagName) || !V(p) || (T && T.contains(p)) || B.some((b) => b.contains(p))) continue; out.push(C(n.nodeValue)); }
  const inp = [...el.querySelectorAll('input, textarea, select')].filter(V).length; if (inp) out.push('[' + inp + ' input]'); return { title: C(T && T.innerText), text: out.join(' '), btns: [...new Set(B.map((b) => C(b.innerText)).filter(Boolean))] };
}).catch(() => ({ title: '', text: '', btns: [] }));
async function subSubmit() { try { await subPress(); } finally { if (TICKET) TICKET.used = true; } }   // بعد أي نهاية: التذكرة مقفولة — طلب متأخر من الصفحة (وقت الخروج) ما يعدّيش
async function subPress() {
  curPage = 'sub-press'; const S = R.submit; S.screen = await subScreen();
  const pay = !!PAYD, rin = String(JOBD.rin || '');
  TICKET = G.submitTicket({ kind: subKind(), id: GCFG.draftId, acct: ACCT, period: PID, dry: DRY && env.VAT_DRY_SUBMIT === '1', ttl: DRY ? Number(env.VAT_DRY_TTL) || undefined : undefined, proc: NET.rule01 && NET.rule01.proc,
    cmp: (fd) => { const w = (pay ? PM.payBodyDiff({ figs: SUBJ.figs, rin, emps: JOBD.pay.emps, map: PAYMAP, table: String((PAYT || {}).model || '').replace(/Model$/, '') }, fd) : PM.vatBodyDiff({ figs: SUBJ.figs, rin, stat: sheetStat, ref: effFD() }, fd)); if (w) { try { R.submit.shape = PM.bodyShape(fd); } catch { /* */ } } return w; } });
  if (!TICKET.live || (DRY && !TICKET.dry)) throw new Stop('submit_unverified');
  const f = await findText(/^تقديم$/, { danger: null, sel: 'button, [role="button"], .sapMBtn' }); if (!f || !(await f.el.isEnabled().catch(() => false))) throw new Stop('no_submit_btn');
  if (WRITE_BLOCKED || TRIP || timedOut) throw new Stop('guard_blocked', TRIP);
  G.armTicket(TICKET); const late = () => { if (timedOut || G.ticketExpired(TICKET)) throw new Stop('submit_expired', timedOut ? 'job' : ''); };   // المهلة من قبل نداء التسليح
  const arm = await rpc('pay_submit_arm', { p_job: JOB, p_figs: SUBJ.figs, p_msgs: R.submit.msgs }).catch(() => null); if (!arm || !arm.data || arm.data.ok !== true) throw new Stop('submit_refused', String((arm && arm.data && arm.data.err) || 'net').slice(0, 30));   // آخر فحص من القاعدة: المفتاح + المدير + الإقرار + الأرقام + الرسايل + مرة واحدة
  late(); const v = G.payBtnVerdict(f.text, TICKET); if (!v.ok || !v.submit) throw new Stop('submit_blocked', 'btn');
  TICKET.pressed = true; S.out = 'unknown'; S.left = 0; step('sub_press', true); let why = null; S.dialogs = [];   // من هنا: مفيش «ما اتقدّمش» إلا من قراءة الموقع
  try { await f.el.click({ timeout: 15000 * MS, noWaitAfter: true }).catch(() => { S.slow = true; });   // ضغطة واحدة — ما بتتعادش أبداً
    await subFlow(S, late); } catch (e) { why = e instanceof Stop ? e : new Stop('submit_unknown', 'err'); }
  SUB_SHUT = true; await sleep(300 * MS); if (NET.sub) S.http = NET.sub.st;   // ولا طلب كتابة تاني يخرج، وبعدها القراءة
  if (!why && WRITE_BLOCKED) why = new Stop('submit_blocked', String(S.why || TRIP || '').slice(0, 30)); if (!why && !S.left) why = new Stop('submit_noreq');
  S.back = await page.evaluate((t) => [...document.querySelectorAll('li, h1, h2, h3, h4, [role="tab"], [role="listitem"], .sapMTitle, .sapMITBFilter, .sapMWizardStepTitle')].some((e) => (e.offsetWidth || e.offsetHeight) && (e.innerText || '').replace(/\s+/g, ' ').includes(t)), PAYD ? 'بيانات نموذج الاحتساب' : 'المبيعات').catch(() => null);   // للتسجيل بس: الرجوع للنموذج مش دليل تقديم
  for (let i = 0; i < 3; i++) { if (i) await sleep(5000 * MS); await subRead().catch(() => {}); if (S.out === 'submitted') return; if ((!S.left || (/^body:/.test(S.why || '') && !S.left_other && !S.sent)) && S.st === 'DRAFT') { S.out = 'not_sent'; throw why; } }   // «ما اتقدّمش» = نفس المسودة لسه DRAFT ومفيش أي طلب كتابة خرج بعد الضغطة · (V4.998) أو طلب التقديم نفسه اتمسك واترفض عندنا وكل اللي خرج قبله «تحقق» (الموقع بيعمله بعد «نعم»)
  throw new Stop('submit_unknown', (why ? why.reason + ' ' + why.detail : String(S.why || S.http || '')).slice(0, 40));
}
async function subFlow(S, late) {   // النوافذ بعد الضغطة لحد ما الطلب يتبعت أو أي وقفة
  // (5018 · مهمة 267) بعد «نعم» الموقع بيعرض نافذة تحميل فاضية وهو بيتحقق آخر مرة ⇒ من غير عنوان ولا نص ولا أزرار مش نافذة نرد عليها: نستنى الطلب أو نافذة حقيقية (المهلة والتذكرة زي ما هم)
  const real = async () => { const x = await lastDialog(); if (!x) return null; const q = await dlgParts(x); if (q.title || q.text || q.btns.length) return x; R.submit.loader = (R.submit.loader || 0) + 1; return null; };
  const wait = (ms) => waitFor(async () => (NET.sub ? 'sub' : WRITE_BLOCKED ? 'blocked' : (await real()) || null), ms), seen = []; let d = await wait(20000);
  while (d && d !== 'sub' && d !== 'blocked') {   // النوافذ المعروفة بالنص الكامل بس (guard.mjs SUBMIT_DLG)، كل واحدة مرة — أي حاجة تانية ⇒ من غير ضغط
    if (S.sent) break;   // الطلب اتبعت خلاص ⇒ أي نافذة = رد الموقع: ما بنردش عليها، والحكم من قراءة الموقع بس
    const D = await dlgParts(d), V = G.submitDialogVerdict(subKind(), D, seen); S.dialog = scrubText((D.title ? D.title + ': ' : '') + D.text + ' [' + D.btns.join(' / ') + ']').slice(0, 300); if (!V.ok) throw new Stop('submit_dialog', V.why + ' ' + G.normText(D.text).slice(0, 36));
    if (V.id === 'warn') { const J = await subMsgs(); if (!J.ok || !J.n) throw new Stop('submit_dialog', 'msgs:' + (J.why || 'none')); }   // «توجد رسائل…»: «موافق» بس لو الرسايل اللي الموقع بيتكلم عنها اتقرت دلوقتي وعدّت الفحص
    await subAgain(); const y = await findText(new RegExp('^' + V.press + '$'), { scope: d, danger: null }); if (!y) throw new Stop('submit_dialog', 'no-btn'); late(); if (WRITE_BLOCKED || TRIP) return;
    seen.push(V.id); S.dialogs.push(V.id); await y.el.click({ timeout: 5000, noWaitAfter: true }).catch(() => {}); await waitFor(async () => NET.sub || WRITE_BLOCKED || !(await d.isVisible().catch(() => false)), 5000); d = await wait(60000); }
  await settle(5000);
}
async function subAgain() {   // الأرقام تاني والنافذة مفتوحة: آخر حساب من الموقع + الصفوف اللي في الصفحة دلوقتي (الموقع ممكن يكون حسب من جديد بعد الضغطة)
  if (PAYD) { const m = rawMain(PM.PAY_FORM.form); subCo(digitsOf(m.A_004_TAX_REGNUM) === String(JOBD.rin)); subCmp(PM.submitCompare(SUBJ.figs, PM.numMain(m))); return payRecheck('dialog'); }
  const T = {}; for (const k of ['s', 'p']) T[k] = sheetStat((await sheetRows(k)) || []); subCmp(PM.vatSubmitCompare(SUBJ.figs, PM.vatMain(PM.fdItems(effFD())) || {}, T));
}

// ===== الخروج (دايماً) =====
async function doLogout() {
  if (!page || !LOGGED_IN) { R.logout.verified = LOGGED_IN ? 'unknown' : 'n/a'; return; }
  R.logout.called = true; curPage = 'logout';
  let origin = ''; try { origin = new URL(SITE_URL).origin; } catch { /* */ }
  if (PAYD && PAY_URL && R.pay && R.pay.enter) {   // (964) منظومة المرتبات الأول (logoff + تأكيد من غير تحويلات) ثم موقع الإقرارات
    const L = R.pay.logout = {}; let po = ''; try { po = new URL(PAY_URL).origin; } catch { /* */ }
    try { if (page.isClosed()) page = await ctx.newPage(); await page.goto(po + '/sap/public/bc/icf/logoff', { waitUntil: 'domcontentloaded', timeout: 20000 }); L.ui = 'logoff-url'; } catch (e) { L.err = safeErr(e); }
    try { const r = await ctx.request.get(po + '/sap/opu/odata/sap/ERP_FMCA_MC_SRV/$metadata', { maxRedirects: 0, failOnStatusCode: false, timeout: 15000 }); L.http = r.status(); await r.dispose(); L.verified = [401, 403, 302, 303, 307].includes(L.http) ? 'yes' : L.http === 200 ? 'no' : 'unknown'; } catch { L.verified = 'unknown'; }
    log('pay logout verified=' + L.verified);
    try { await page.goto(SITE_URL, { waitUntil: 'domcontentloaded', timeout: 30000 }); } catch { /* */ }
  }
  try {
    if (!page.isClosed() && G.hostKind(page.url(), GCFG) === 'site') {
      const b = await findText(/^(خروج|تسجيل الخروج|تسجيل خروج|Log ?off|Log ?out|Sign ?out)$/i, { danger: null });
      if (b) { await Promise.all([page.waitForNavigation({ timeout: 15000 * MS }).catch(() => null), b.el.click({ timeout: 5000 }).catch(() => {})]); R.logout.ui = 'btn'; }
    }
  } catch (e) { R.logout.ui = 'err'; }
  if (R.logout.ui !== 'btn' && origin) {
    try { if (page.isClosed()) page = await ctx.newPage(); await page.goto(origin + '/sap/public/bc/icf/logoff?redirectURL=' + encodeURIComponent(APP_PATH), { waitUntil: 'domcontentloaded', timeout: 20000 }); R.logout.ui = 'logoff-url'; } catch (e) { R.logout.err = safeErr(e); }
  }
  // التأكيد من غير ما نفتح جلسة جديدة: GET على OData من غير متابعة التحويلات ⇒ 401/302 = خرج
  try { const r = await ctx.request.get(origin + '/sap/opu/odata/sap/ERP_FMCA_MC_SRV/$metadata', { maxRedirects: 0, failOnStatusCode: false, timeout: 15000 }); R.logout.http = r.status(); await r.dispose();
    R.logout.verified = [401, 403, 302, 303, 307].includes(R.logout.http) ? 'yes' : R.logout.http === 200 ? 'no' : 'unknown'; } catch (e) { R.logout.verified = 'unknown'; }
  log('logout verified=' + R.logout.verified);
}

// ===== (948) «الإقرارات المقدّمة»: قايمة النماذج VTF1 المتقدّمة + PDF كل واحد (زرار «طباعة النموذج (PDF)» = GET FormPDFSet(FormNo='…')/$value) — قراءة بس =====
const PDF_MAX = 40, PDF_BYTES = 2500000, PDF_MS = DRY ? 2500 : 60000;   // (V4.950) 40 في المرة (كانت 12) والوقت الحاكم · كل ملف ليه مهلة لوحده · الفاشل بيتعاد مرة وما بيوقفش الباقي، وسببه (كود/نوع بس) في report.pdf.miss
const sapDate = (v) => { const m = /^\/Date\((-?\d+)/.exec(String(v || '')); const d = m ? new Date(Number(m[1])) : /^\d{4}[-\/]\d{2}[-\/]\d{2}/.test(String(v || '')) ? new Date(String(v).slice(0, 10).replace(/\//g, '-') + 'T00:00:00Z') : null; return d && !isNaN(d) ? d.toISOString().slice(0, 10) : null; };
async function pageGet(url, bin) {   // GET من جوه الصفحة (بيعدّي على الحارس) ⇒ {st, t} أو {st, len, b64, ct, hd, ec} — ct/hd/ec: نوع الرد وكود خطأ SAP بس (من غير أي نص)
  return page.evaluate(async ([u, b, mx, ms]) => { const ac = new AbortController(), tm = setTimeout(() => ac.abort(), ms); try { const r = await fetch(u, { headers: { Accept: b ? 'application/pdf' : 'application/json' }, credentials: 'same-origin', signal: ac.signal }); if (!b) return { st: r.status, t: await r.text() };
    const a = new Uint8Array(await r.arrayBuffer()), o = { st: r.status, len: a.length, rd: r.redirected ? 1 : 0, ct: (/^[a-z]+\/[a-z0-9.+-]{1,40}/i.exec(r.headers.get('content-type') || '') || [''])[0].toLowerCase() }, pdf = a[0] === 0x25 && a[1] === 0x50 && a[2] === 0x44 && a[3] === 0x46;
    if (r.status !== 200 || !pdf) { const t = new TextDecoder().decode(a.subarray(0, 4000)), h = t.trimStart(); o.hd = !a.length ? 'empty' : /^<(!doctype )?html/i.test(h) ? 'html' : h[0] === '<' ? 'xml' : h[0] === '{' ? 'json' : pdf ? 'pdf' : 'other'; o.ec = (/<code>([A-Z0-9_\/]{1,30})<\/code>|"code"\s*:\s*"([A-Z0-9_\/]{1,30})"/.exec(t) || []).slice(1).find(Boolean) || ''; return o; }
    if (a.length > mx) return o;
    let s = ''; for (let i = 0; i < a.length; i += 0x8000) s += String.fromCharCode.apply(null, a.subarray(i, i + 0x8000)); o.b64 = btoa(s); return o; } catch (e) { return { st: 0, to: ac.signal.aborted ? 1 : 0 }; } finally { clearTimeout(tm); } }, [url, !!bin, PDF_BYTES, PDF_MS]).catch(() => ({ st: 0 }));
}
async function filedPdfs() {
  curPage = 'filed'; const P = R.pdf = { n: 0, got: 0, fail: 0, left: 0, list: [], miss: [] };
  if (!(await waitFor(() => ACCT, 8000))) {   // الحساب: من عدّادات الصفحة الرئيسية، وإلا من كارت الالتزامات (الحساب واحد لكل الصفوف)
    if (!(await clickOblTile())) throw new Stop('unexpected', 'no-obligations-tile');
    await waitFor(() => NET.obl, 30000); if (!ACCT) pinAcctFromObl(NET.obl);
    if (!ACCT) { await switchOblFilterAll(); if (!ACCT) pinAcctFromObl(NET.obl); }
    if (!ACCT) throw new Stop('unexpected', 'no-account');
  }
  const base = "/sap/opu/odata/sap/ERP_FMCA_MC_SRV/Accounts('" + ACCT + "')/FormBundles?$format=json&$filter=FormBundleTypeID%20eq%20%27VTF1%27", F = '&$select=FormBundleID,FormBundleTypeID,PeriodID,StatusID,StatusText,ReceiptDate,AccountID';
  let r = await pageGet(base + F); if (r.st !== 200) { P.sel = r.st; r = await pageGet(base); }
  const d = r.st === 200 ? odataD(r.t) : null; if (!d || !Array.isArray(d.results)) throw new Stop('pdf_list', 'http-' + r.st);
  const all = d.results.slice(); let nx = d.__next;   // (V4.950) لو الموقع قسّم القايمة صفحات ($skiptoken على نفس المسار) ⇒ نكمّلها، وإلا يبان في التقرير
  for (let i = 0; nx && i < 5; i++) { const q = String(nx).split('?')[1] || '', g = await pageGet(base.split('?')[0] + '?' + q), e = g.st === 200 ? odataD(g.t) : null; if (!e || !Array.isArray(e.results)) { P.more = g.st || 1; break; } all.push(...e.results); nx = e.__next; }
  if (nx && !P.more) P.more = 1;
  P.seen = all.length; P.sts = [...new Set(all.map((b) => String(b.StatusID || '').slice(0, 16)))].slice(0, 10);
  const drop = {}, why0 = (b) => (String(b.FormBundleTypeID || 'VTF1').toUpperCase() !== 'VTF1' ? 'type' : !b.StatusID ? 'nostatus' : /DRAFT/i.test(b.StatusID) ? 'draft' : !/^[A-Za-z0-9]{1,12}$/.test(String(b.FormBundleID || '')) ? 'id' : !/^(0[1-9]|1[0-2])\d{2}$/.test(String(b.PeriodID || '')) ? 'period' : b.AccountID && String(b.AccountID) !== ACCT ? 'acct' : '');
  const L = all.filter((b) => { const w = why0(b); if (w) drop[w] = (drop[w] || 0) + 1; return !w; })
    .map((b) => ({ id: String(b.FormBundleID), ym: '20' + String(b.PeriodID).slice(2) + '-' + String(b.PeriodID).slice(0, 2), st: String(b.StatusID).slice(0, 30), txt: String(b.StatusText || '').slice(0, 60), at: sapDate(b.ReceiptDate) }))
    .sort((a, b) => (a.ym === b.ym ? (a.id < b.id ? 1 : -1) : a.ym < b.ym ? 1 : -1)).slice(0, 200);
  P.drop = drop;   // اللي ما دخلش القايمة وليه (أعداد بس)
  P.n = L.length; if (!L.length) throw new Stop('no_filed', '');
  const put = await rpcR('vat_filed_put', { p_job: JOB, p_rows: L }); if (!put || !put.data || put.data.ok !== true) throw new Stop('error', 'put:' + String((put && put.data && put.data.err) || (put && put.status)).slice(0, 20));
  step('filed_list', true, { n: L.length });
  const have = new Set((put.data.have || []).map(String)), todo = L.filter((x) => !have.has(x.id)); GCFG.pdfIds = new Set(L.map((x) => x.id));
  const miss = (x, why, g) => P.miss.push({ k: x.id.slice(-5), ym: x.ym, why, ...(g ? { st: g.st, kb: Math.round((g.len || 0) / 1024), ...(g.hd ? { hd: g.hd } : {}), ...(g.ct ? { ct: g.ct } : {}), ...(g.ec ? { ec: g.ec } : {}), ...(g.rd ? { rd: 1 } : {}), try: g.n } : {}) });
  let full = put.data.full || '', row = 0, i = 0;   // full: السقف مليان عندنا (quota/db-size) ⇒ من غير تنزيل على الفاضي
  for (; i < todo.length; i++) {
    const x = todo[i];
    if (full) { miss(x, full); P.fail++; continue; }
    if (row >= 3) { miss(x, 'after-fail'); P.fail++; continue; }   // 3 ورا بعض بنفس عطل الاتصال/الجلسة ⇒ الموقع نفسه، والباقي بيتقال عليه
    if (i >= PDF_MAX || timedOut || Date.now() - T0 > 8 * 60e3) { miss(x, 'next'); P.left++; continue; }
    let g, why = '', net = false;
    for (let n = 1; n <= 2; n++) {
      g = await pageGet("/sap/opu/odata/sap/ZGW_SEARCHHELPS_MCF_SRV/FormPDFSet(FormNo='" + x.id + "')/$value", true); g.n = n;
      why = g.to ? 'timeout' : !g.st ? 'net' : g.st !== 200 ? 'http-' + g.st : g.hd ? (g.hd === 'empty' ? 'empty' : 'not-pdf') : !g.b64 ? 'too-big' : ''; net = !!why && why !== 'too-big';
      if (!net || g.st === 404 || timedOut) break; if (n < 2) await sleep(3000 * MS);
    }
    row = net && (!g.st || g.st === 401 || g.st === 403 || g.st >= 500 || g.rd) ? row + 1 : 0;
    if (!why) { const w = await rpcR('vat_filed_pdf', { p_job: JOB, p_form: x.id, p_b64: g.b64 }), er = w && w.data && w.data.ok === true ? '' : String((w && w.data && w.data.err) || (w && w.status) || 0).slice(0, 12); if (er) { why = /^(quota|db-size)$/.test(er) ? er : 'db-' + er; if (/^(quota|db-size)$/.test(er)) full = er; } }
    P.list.push({ ym: x.ym, kb: Math.round((g.len || 0) / 1024), ...(why ? { why } : {}) }); if (why) { P.fail++; miss(x, why, g); } else P.got++;
    await sleep(500 * MS);
  }
  step('filed_pdf', !P.fail, { n: P.got });
  if (P.fail && !P.got) throw new Stop(full === 'quota' ? 'pdf_quota' : full ? 'pdf_dbsize' : 'pdf_failed', (P.miss[0] && P.miss[0].why) || '');
}

// ===== التقرير =====
function scrubDeep(obj) {
  let n = 0; const list = [...SECRETS].filter((x) => x && x.length >= 4).sort((a, b) => b.length - a.length);
  const pii = (s) => { if (!PAYD) return s; const o = s.replace(/[23](?:[ -]?\d){13}/g, '«رقم»').replace(/\d{14,}/g, (m) => '…' + m.slice(-4)); if (o !== s) n++; return o; };   // (مراجعة 863) المرتبات: شكل رقم قومي ⇒ «رقم» · أي 14+ رقم ⇒ آخر 4 (حارس القاعدة احتياطي بس)
  const fix = (s) => { let out = s; for (const b of list) if (out.includes(b)) { out = out.split(b).join('«محذوف»'); n++; } return pii(out); };
  const walk = (v) => (typeof v === 'string' ? fix(v) : typeof v === 'number' && list.includes(String(v)) ? (n++, '«محذوف»') : typeof v === 'number' && PAYD && Number.isInteger(v) && String(Math.abs(v)).length >= 14 ? (n++, '…' + String(Math.abs(v)).slice(-4)) : Array.isArray(v) ? v.map(walk) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [fix(k), walk(x)])) : v);
  return { out: walk(obj), n };
}
function buildReport() {
  R.guard.blocked = R.guard.blocked.map(({ k, ...x }) => x);
  R.guard.trip = TRIP || null; R.guard.redirects = R.guard.redirects.slice(0, 20);
  R.ms = Date.now() - T0;
  const keep = { rin: R.rin, acct: R.acct };
  const { out, n } = scrubDeep({ ...R, rin: '', acct: '' });
  out.rin = keep.rin; out.acct = keep.acct; out.leak_fixed = n; out.at = new Date(T0).toISOString();
  return out;
}
// (V4.971) وقفة «نوع الصرفية» كانت بتطلع برسالة «الأعمدة ما اتطابقتش» — مضللة
const DISB_AR = { 'disb:not-found': 'خانة «نوع الصرفية» مش ظاهرة على نموذج الموقع', 'disb:none': '«نوع الصرفية» اللي في الإقرار مش موجود في خيارات الموقع', 'disb:ambiguous': '«نوع الصرفية» مطابق لأكتر من خيار على الموقع', 'disb:disabled': 'خانة «نوع الصرفية» مقفولة على الموقع' };
const stopTxt = (stop, det) => (det === 'site-blank' ? 'الموقع فتح صفحة فاضية بعد الدخول مرتين — ده عطل مؤقت من الموقع، والإقرار ما اتغيّرش. جرّب تاني بعد دقايق' : stop === 'map_needed' && DISB_AR[det] ? DISB_AR[det] + ' — ما اتحفظش حاجة على الموقع' : STOP_AR[stop] || stop);
const STOP_AR = { acct_mismatch: 'الحساب اللي اتفتح على الموقع برقم تسجيل شركة تانية غير الشركة المطلوبة — وقف وما اتسجلش أي حاجة. راجع بيانات الدخول المحفوظة للشركة', login_failed: 'الدخول فشل — الموقع قال البيانات غلط', sso_blocked: 'الموقع قبل البيانات لكن الحارس منع خطوة استقبال الدخول — مش غلط في البيانات', login_unknown: 'الدخول ما كملش من غير رسالة من الموقع (حالة مش معروفة — مش بالضرورة البيانات)', login_action: 'الموقع طالب إجراء على الحساب (تغيير كلمة المرور/رمز)', period_not_found: 'الفترة مش موجودة في الالتزامات', already_filed: 'الإقرار متقدّم قبل كده للفترة دي — ما اتعملش حاجة',
  guard_blocked: 'الحارس منع طلب كتابة مش مسموح — وقف', confirm_danger: 'رسالة على الموقع مش رسالة حفظ مسودة (أو فيها تقديم/إرسال/اعتماد) — ما اتداسش عليها ووقف', no_tab: 'تبويب المبيعات/المشتريات مش ظاهر', no_upload_btn: 'زرار «تحميل» مش ظاهر', no_file_input: 'خانة اختيار الملف مش ظاهرة', no_rise_btn: 'زرار «تحميل» جوه نافذة «تحديد ملف» مش ظاهر',
  upload_rejected: 'الموقع رفض ملف الشيت (الترميز/الشكل) — وقف قبل التحقق', site_message: 'الموقع عرض رسالة بعد اختيار النموذج (تجديد الخدمة / أكتر من نموذج للفترة) — وقف من غير ضغط',
  no_validate_btn: 'زرار «التحقق» مش ظاهر', no_calc_btn: 'زرار «احتساب» مش ظاهر — ما اتحفظش حاجة على الموقع', calc_timeout: '«احتساب» ما خلصش في الوقت — ما اتحفظش حاجة', calc_failed: 'الموقع رفض «احتساب» — ما اتحفظش حاجة على الموقع', validate_timeout: 'رد «التحقق» ما وصلش', validate_failed: '«التحقق» رجع خطأ', no_save_btn: 'زرار «حفظ» مش ظاهر', save_timeout: 'رد الحفظ ما وصلش', save_failed: 'الحفظ فشل', save_status: 'الحفظ رجع حالة غير المسودة',
  clear_failed: 'المسودة على الموقع فيها صفوف قديمة وما اتمسحتش كلها — وقف من غير رفع ولا حفظ', count_mismatch: 'عدد الصفوف على الموقع مش زي الملف بعد الرفع — وقف قبل الحفظ', no_filed: 'مفيش إقرارات ض.ق.م متقدّمة ظاهرة على الموقع', pdf_list: 'قايمة النماذج ما اتقريتش من الموقع', pdf_failed: 'ولا ملف PDF اتجاب من الموقع', pdf_quota: 'القايمة اتحدّثت، لكن مساحة حفظ ملفات الإقرارات في البرنامج ممتلئة', pdf_dbsize: 'القايمة اتحدّثت، لكن قاعدة البيانات قربت من سقفها فحفظ الملفات موقوف',
  unexpected: 'شكل الموقع مختلف عن المتوقع',
  disb_needed: 'الموقع طالب «نوع الصرفية» والإقرار من غيره — اختار النوع من الخيارات (اتقرت من الموقع) واحفظ واطلب تاني — ما اتحفظش حاجة',
  map_needed: 'أعمدة جدول العاملين على الموقع ما اتطابقتش مع أعمدة إقرارنا (الناقص في التقرير) — ما اترفعش ولا اتحفظ حاجة', no_emp_table: 'جدول العاملين مش ظاهر في النموذج', no_payroll: 'مفيش إقرار مرتبات محفوظ للشهر ده', upload_format: 'الموقع بيقبل ملف Excel بس — لسه محتاجين قالبه (من الاستكشاف)', verify_failed: 'الحفظ رجع تمام بس المسودة ما ظهرتش في قايمة النماذج', submit_blocked: 'الحارس منع طلب شكله تقديم/توقيع/دفع — وقف',
  draft_mismatch: 'مسودة الموقع مش هي المسودة اللي أكّدتها — ما اتقدّمش حاجة', submit_diff: 'رقم على الموقع مختلف عن اللي أكّدته — ما اتقدّمش حاجة', submit_unverified: 'تشغيل تجريبي: المسودة اتراجعت وكل الأرقام متطابقة، ووقف قبل زرار «تقديم» لأن اللي بعد الضغطة لسه ما اتسجّلش من الموقع — ما اتقدّمش حاجة', no_submit_btn: 'زرار «تقديم» مش ظاهر أو مقفول — ما اتقدّمش حاجة', submit_refused: 'البرنامج رفض التقديم في آخر فحص (المفتاح/الصلاحية/الإقرار اتغيّر) — ما اتقدّمش حاجة',
  submit_dialog: 'الموقع عرض رسالة مش معروفة بعد زرار «تقديم» — ما اتداسش عليها، والموقع اتقرا بعدها: لسه مسودة وما اتقدّمش حاجة', submit_rows: 'بيانات موظف أو أكتر على الموقع مختلفة عن الإقرار — ما اتقدّمش حاجة', submit_expired: 'عدّت مهلة الدقيقة بين آخر فحص والضغط — ما اتقدّمش حاجة', submit_noreq: 'اتضغط «تقديم» والموقع ما بعتش أي طلب، والنموذج لسه مسودة — ما اتقدّمش حاجة', submit_warn: 'الموقع عنده تحذيرات غير معتادة — راجعها في البرنامج وأكّدها بنفسك لو تمام — ما اتقدّمش حاجة', submit_errs: 'الموقع عنده رسايل خطأ على الإقرار — صحّحها الأول — ما اتقدّمش حاجة', submit_msgs: 'رسايل الموقع ما اتقرتش — ما اتقدّمش حاجة', submit_sign: 'الموقع طالب توقيع إلكتروني (أو حالته ما اتقرتش) — التقديم خطوتك على الموقع بنفسك — ما اتقدّمش حاجة',
  submit_unknown: '⚠ اتضغط «تقديم» والنتيجة مش مؤكدة — راجع الموقع بنفسك، ومفيش محاولة تانية قبل قراءة الموقع', timeout: 'المهلة خلصت', error: 'خطأ غير متوقع' };
function summary(st, stop) {
  const lo = R.logout.verified === 'yes' ? 'خرج ✓' : 'خرج (' + (R.logout.verified || '?') + ')';
  if (R.kind === 'explore') { const X = R.explore || {}, P = X.portals || {}, s0 = P.site || {}, p0 = P.pay || {}; if (stop === 'acct_mismatch') return ['دخل ✓', STOP_AR[stop], lo].join(' · ');
    return [R.login.st === 'ok' ? 'دخل ✓' : (STOP_AR[stop] || stop), s0.pages ? 'موقع الإقرارات: ' + s0.pages.length + ' شاشة' + (Object.keys(s0.services || {}).length ? ' · ' + Object.keys(s0.services || {}).length + ' خدمة' : '') : '',
      P.pay ? 'منظومة المرتبات: ' + (p0.sso === 'carried' ? 'دخول موحّد ✓' : p0.sso === 'not-carried' ? 'طلب دخول ⇒ ' + (p0.login && p0.login.st === 'ok' ? 'دخل ✓' : STOP_AR[p0.login && p0.login.st] || (p0.login && p0.login.st) || '?') : (p0.login && p0.login.st) || '?') + (p0.pages && p0.pages.length ? ' · ' + p0.pages.length + ' شاشة' + (Object.keys(p0.services || {}).length ? ' · ' + Object.keys(p0.services || {}).length + ' خدمة' : '') : '') : 'منظومة المرتبات ما اتفتحتش',
      ...['site', 'pay'].map((k) => { const g = P[k] && P[k].deep && P[k].deep.agg; if (!g) return ''; const o = g.obligations, a = g.alerts || g.trm;
        return (k === 'site' ? 'عميق (الإقرارات): ' : 'عميق (المرتبات): ') + [o ? 'التزامات مفتوحة ' + o.open + (o.overdue ? ' (متأخر ' + o.overdue + ')' : '') : '', g.forms ? 'نماذج ' + g.forms.n : '', g.balances ? 'حسابات ' + g.balances.n : '', a ? 'تنبيهات ' + a.n : '', g.kpi ? 'مؤشرات ✓' : ''].filter(Boolean).join('، '); }),
      P.ws ? (() => { const w = P.ws, W = w.ws || {}, A = W.agg || {}, c = A.claims;   /* (964) منصة بوابة الممول */
        return 'بوابة الممول: ' + (w.sso === 'carried' ? 'دخول موحّد ✓' : w.login && w.login.st === 'ok' ? 'دخل ✓' : (w.login && w.login.st) || '?') + (w.pages && w.pages.length ? ' · ' + w.pages.length + ' شاشة' : '') + (c && c.n ? ' · مطالبات ' + c.n + (c.unpaid ? ' (غير مسدد ' + c.unpaid + ')' : '') : c ? ' · مفيش مطالبات' : W.api_down ? ' · ⚠ موقع المنصة ما ردّش — المطالبات ما اتحدّثتش' : ' · ⚠ المطالبات ما اتقرتش') + ((W.handoff_click || []).some((h) => (h.nav || []).length) ? ' · التحويل اتسجّل ✓' : ''); })() : '',
      (X.blocked_writes || []).length ? '⚠ طلبات كتابة اتمنعت ' + X.blocked_writes.length : 'مفيش أي كتابة ✓', lo, X.trimmed && X.trimmed.length ? '(التقرير اتقلّم)' : ''].filter(Boolean).join(' · '); }
  if (R.kind === 'docs' && R.docs && st === 'done') { const L = R.docs.docs || [], ok = L.filter((d) => d.ok).length, W = [...new Set(L.filter((d) => !d.ok).map((d) => d.why))]; return ['دخل ✓', 'ملفات جاهزة ' + ok + ' من ' + L.length, W.length ? 'أسباب: ' + W.join('، ') : '', lo].filter(Boolean).join(' · '); }
  if (R.kind === 'pdf' && st === 'done') return ['دخل ✓', 'إقرارات متقدّمة ' + R.pdf.n, 'PDF جديد ' + R.pdf.got, R.pdf.fail ? 'ما اتحفظش ' + R.pdf.fail + ' (' + [...new Set(R.pdf.miss.filter((x) => x.why !== 'next').map((x) => x.why))].slice(0, 4).join('، ') + ')' : '', R.pdf.left ? 'باقي ' + R.pdf.left + ' (اضغط «تحديث» تاني)' : '', lo].filter(Boolean).join(' · ');
  if (/^(pay|vat)submit$/.test(R.kind)) { const S = R.submit || {}; return [st === 'done' && S.out === 'submitted' ? 'اتقدّم على الموقع ✓ رقم النموذج ' + tail4(S.no) : stopTxt(stop, R.stop && R.stop.detail) + (R.stop && R.stop.detail ? ' (' + String(R.stop.detail).slice(0, 40) + ')' : ''), R.login.st === 'ok' ? 'دخل ✓' : '', lo].filter(Boolean).join(' · '); }   // (904)
  if (R.kind === 'paydraft') { const P = R.pay || {}, e = P.enter || {}, c = (P.cmp || []).filter((x) => x.site !== null), bad = c.filter((x) => x.ok === false);
    const pl = P.logout ? (P.logout.verified === 'yes' ? 'خرج من المرتبات ✓' : 'خروج المرتبات (' + (P.logout.verified || '?') + ')') : '';
    if (st === 'done') return ['دخل ✓', e.sso === 'carried' ? 'المرتبات: دخول موحّد ✓' : 'المرتبات: دخل ✓', 'اترفع ' + ((R.upload.emp && R.upload.emp.rows) || 0) + ' موظف' + (R.upload.emp && R.upload.emp.cleared ? ' (اتمسح ' + R.upload.emp.cleared + ' صف قديم)' : ''), P.disb && P.disb.chosen ? 'نوع الصرفية اتختار ✓' : '', R.upload.emp && R.upload.emp.fmt === 'site' ? 'بقالب الموقع (الأكواد)' : '',
      ...(R.validate && R.validate.skipped ? ['الصفوف والمرتب الأساسي زي إقرارنا ✓', '«احتساب» ✓'] : ['«التحقق» ✓ (' + R.msgs.length + ' رسالة)', c.length ? (bad.length ? '⚠ مختلف: ' + bad.map((x) => x.ar).join('، ') : 'الإجماليات زي إقرارنا ✓') : 'الإجماليات ما اتقريتش']), 'اتحفظت مسودة ✓' + (R.save.mode === 'update' ? ' (تعديل المسودة الموجودة)' : '') + ' وظاهرة في النماذج ✓', pl, lo, 'التقديم خطوتك على الموقع'].filter(Boolean).join(' · ');
    return [(stopTxt(stop, R.stop && R.stop.detail)) + (R.stop && R.stop.detail && stop !== 'already_filed' ? ' (' + String(R.stop.detail).slice(0, 40) + ')' : ''), R.login.st === 'ok' ? 'دخل ✓' : '', pl, lo].filter(Boolean).join(' · '); }
  const cs = (k, n) => { const c = R.cmp && R.cmp[k]; return c ? n + ' ' + c.ours.rows + ' صف / ' + c.ours.inv + ' فاتورة ' + (c.ok ? '✓ زي الموقع' : '⚠ مختلف عن الموقع') + (c.cleared ? ' (اتمسح ' + c.cleared + ' صف قديم)' : '') : ''; };
  if (st === 'done') return ['دخل ✓', cs('s', 'المبيعات'), cs('p', 'المشتريات'), '«التحقق» ✓ (' + R.msgs.length + ' رسالة)',
    R.sig && R.sig.on ? (R.sig.miss.length ? 'بيانات الموقّع ناقص منها ' + R.sig.miss.length : 'بيانات الموقّع اتكتبت ✓') : 'بيانات الموقّع مش متسجلة في البرنامج',
    R.sig && R.sig.rt && R.sig.type !== R.sig.rt ? '⚠ الموقع لم يقبل نوع الإقرار الذي اخترته — اختره بنفسك في المسودة قبل التقديم' : '',
    'اتحفظت مسودة ✓' + (R.save.mode === 'update' ? ' (تعديل المسودة الموجودة)' : ''), lo, 'التقديم خطوتك على الموقع'].filter(Boolean).join(' · ');
  return [(stopTxt(stop, R.stop && R.stop.detail)) + (R.stop && R.stop.detail && stop !== 'already_filed' ? ' (' + String(R.stop.detail).slice(0, 40) + ')' : ''), R.login.st === 'ok' ? 'دخل ✓' : '', lo].filter(Boolean).join(' · ');
}

// ===== (V4.984) مخزن المستندات المؤقت: خاص · اسم عشوائي · رابط موقّع 6 ساعات · أي ملف أقدم من كده بيتمسح مع كل مهمة مستندات/استكشاف =====
const DOC_TTL = 6 * 3600, DOC_BK = 'txp-tmp', DOC_URLS = []; let DOC_EXP = '';
const sbSto = (m, p, body, h = {}) => fetch(`${SB_URL}/storage/v1/${p}`, { method: m, headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, ...h }, body, signal: AbortSignal.timeout(60000) });
async function docPut(buf) {
  const n = Date.now() + '-' + crypto.randomUUID() + '.pdf';
  try {
    let r = null; for (let i = 0; i < 2; i++) { r = await sbSto('POST', `object/${DOC_BK}/${n}`, buf, { 'Content-Type': 'application/pdf', 'x-upsert': 'true', 'cache-control': 'max-age=0' }).catch(() => null); if (r) await r.arrayBuffer().catch(() => {}); if (r && r.ok) break; } if (!r || !r.ok) { log('store ' + (r ? r.status : 'net')); return ''; }
    const s = await sbSto('POST', `object/sign/${DOC_BK}/${n}`, JSON.stringify({ expiresIn: DOC_TTL }), { 'Content-Type': 'application/json' }), j = await s.json(); const u = String((j && (j.signedURL || j.signedUrl)) || ''); if (!s.ok || !u.startsWith(`/object/sign/${DOC_BK}/`)) return '';
    DOC_EXP = new Date(Date.now() + DOC_TTL * 1000).toISOString(); return u;
  } catch { return ''; }
}
async function docsSweep() {
  const r = await sbSto('POST', `object/list/${DOC_BK}`, JSON.stringify({ prefix: '', limit: 200, sortBy: { column: 'name', order: 'asc' } }), { 'Content-Type': 'application/json' }); if (!r.ok) return; const L = await r.json();
  const old = (Array.isArray(L) ? L : []).map((x) => String(x.name || '')).filter((n) => /^\d{13}-[0-9a-f-]{36}\.pdf$/.test(n) && Number(n.slice(0, 13)) < Date.now() - DOC_TTL * 1000); if (!old.length) return;
  const d = await sbSto('DELETE', `object/${DOC_BK}`, JSON.stringify({ prefixes: old }), { 'Content-Type': 'application/json' }); await d.arrayBuffer().catch(() => {}); log('swept ' + old.length);
}

// ===== التشغيل =====
async function main() {
  if (!SB_URL || !SB_KEY || !(JOB > 0)) { log('missing env'); return 2; }
  const c = await rpc('vat_job_claim', { p_id: JOB, p_run: 'gh:' + String(env.GITHUB_RUN_ID || 'local').slice(0, 40) });
  if (!c.ok || !c.data || c.data.ok !== true) { log('skip: ' + String((c.data && c.data.err) || c.status).slice(0, 40)); return 1; }
  JOBD = c.data; R.kind = { pdf: 'pdf', explore: 'explore', docs: 'docs', paydraft: 'paydraft', paysubmit: 'paysubmit', vatsubmit: 'vatsubmit', draft: 'vat' }[String(JOBD.kind || '')] || 'unknown';   // (964 · مراجعة 863) نوع مش معروف ⇒ وقف قبل الدخول (أبداً مش «إقرار ق.م» افتراضي)
  const PAYK = /^pay(draft|submit)$/.test(R.kind); if (/^(pay|vat)submit$/.test(R.kind)) { SUBJ = JOBD.submit && JOBD.submit.draft && JOBD.submit.figs ? JOBD.submit : {}; R.submit = { out: 'not_sent', sent: false, live: (PAYK ? G.PAY_SUBMIT : G.VAT_SUBMIT).known }; }   // (904)
  if (PAYK) {   // (964) الحارس: الموقعين «site» · ثوابت U001/UP01 · مدخل المرتبات · بيانات الإقرار (أسماء/أرقام قومية/تليفونات) أسرار في كل المخرجات
    PAYD = true; R.pay = { form: PM.PAY_FORM.form, confirmed: PM.PAY_FORM.confirmed }; GCFG.site = [...GCFG.site, ...PAY_HOSTS_RT]; GCFG.pin = G.PAY_PIN; GCFG.softKeys = true; GCFG.appPaths = [G.PAY_APP_PATH];
    const P0 = JOBD.pay || {}; for (const e of P0.emps || []) { addSecret(e.name, 4); addSecret(e.nid, 6); addSecret(e.phone, 6); addSecret(e.ins_no, 5); for (const w of String(e.name || '').split(/\s+/)) if (w.length >= 4) addSecret(w, 4); }   /* (تصميم 26/12) كل البيانات الشخصية من pay_decl ⇒ أسرار (ما تظهرش في السجلات ولا التقرير) */
    R.pay.ours = PM.empTotals(P0.emps || []); R.pay.warn = (P0.warn || []).slice(0, 10).map((x) => String(x).slice(0, 80)); R.pay.src = 'pay_decl';
  } const PDF = R.kind === 'pdf', EXP = R.kind === 'explore', DOC = R.kind === 'docs'; GCFG.pdf = PDF;   // (948) pdf = قراءة بس: الحارس بيمنع أي كتابة · (962 · 856) explore = استكشاف قراءة بس (portal_explore.mjs)
  PID = String((PAYK || SUBJ ? JOBD.pay_period : JOBD.period_id) || ''); GCFG.period = PID; /* (863) paydraft: period_id = 'paydraft' (سكربت قديم ⇒ bad-period) والفترة في pay_period */ R.period_id = PID; R.ym = String(JOBD.ym || ''); R.rin = tail4(JOBD.rin); addSecret(JOBD.rin);
  // قيم العملاء/الموردين من الملفين ⇒ بتتشال من أي نص (اسم · تسجيل · ملف · عنوان · هوية · موبيل)
  for (const csv of [JOBD.csv_s, JOBD.csv_p]) String(csv || '').split(/\r?\n/).slice(2).forEach((ln) => { const v = ln.split(','); [4, 5, 6, 7, 8, 9].forEach((i) => addSecret((v[i] || '').replace(/^"|"$/g, ''), 5)); });
  let st = 'done', stop = '';
  const LIMIT = 10 * 60e3;
  const wd = setTimeout(() => { timedOut = true; log('timeout'); }, LIMIT);
  const hard = setTimeout(() => { log('hard timeout'); process.exit(3); }, LIMIT + 120e3);
  process.on('SIGTERM', () => { timedOut = true; }); process.on('SIGINT', () => { timedOut = true; });
  try {
    if (R.kind === 'unknown' || (SUBJ && !SUBJ.draft)) throw new Stop('unexpected', SUBJ ? 'no-submit-data' : 'unknown-kind');
    if ((!PDF && !EXP && !DOC && !/^\d{4}$/.test(PID)) || !/^\d{4}-\d{2}$/.test(R.ym)) throw new Stop('unexpected', 'bad-period');
    // (962) بيانات الدخول بتتطلب بالتوازي مع فتح Chromium وتحميل صفحة الموقع (كانت 3 خطوات ورا بعض) — القيم بتتسجّل كأسرار أول ما توصل وقبل أي كتابة
    let SIG = null;
    const credP = rpc('vat_cred', { p_job: JOB }).then((cr) => {
      if (!cr.data || cr.data.ok !== true) throw new Stop('no_cred', String((cr.data && cr.data.err) || cr.status).slice(0, 20));
      const user = String(cr.data.user || ''), pw = String(cr.data.pw || ''); cr.data.user = null; cr.data.pw = null; SIG = cr.data.sig && typeof cr.data.sig === 'object' ? cr.data.sig : null; cr.data.sig = null;
      if (SIG) for (const k of ['id', 'nm', 'sg', 'aut']) addSecret(SIG[k], 3);
      addSecret(user, 3); addSecret(pw, 3); LOGIN_USER = user;
      return { user, pw };
    });
    credP.catch(() => {});   // بيتقري جوه doLogin (getCred) — من غير unhandled rejection لو المتصفح فشل قبله
    R.host = new URL(SITE_URL).host;
    const { chromium } = require(env.PW_MODULE || 'playwright');
    if (EXP) {   // (962 · 856) الاستكشاف: متصفح وحارس قراءة-فقط خاصين بـportal_explore.mjs (الموقع + المرتبات) ⇒ الملخص في التقرير · مفيش رفع ولا حفظ ولا أي كتابة
      const cred = await credP;
      const X = await import('./portal_explore.mjs');
      const deep = !!(JOBD.opts && JOBD.opts.deep) || env.VAT_EXPLORE_DEEP === '1';   // (963 · 860) «عميق»: قراءة الالتزامات/الأرصدة/التنبيهات (GET بس) — من غير الكتالوج
      const PFO = JOBD.opts && /^U001:(0[1-9]|1[0-2])[0-9]{2}$/.test(String(JOBD.opts.payform || "")) ? String(JOBD.opts.payform) : null;   // (964) «+ نموذج المرتبات» (المرحلة A: قراءة بنية U001 من غير حفظ)
      const out = await X.runExplore({ chromium, user: cred.user, pw: cred.pw, log, opts: { payroll: true, payrollLogin: true, rows: false, minutes: PFO ? 10 : 9, maxBytes: 170000, deep, rin: JOBD.rin, /* (975) الرقم الكامل (R.rin آخر 4 بس) اختيار الشركة في المنصة */ ws: !(JOBD.opts && JOBD.opts.ws === false), /* (964) منصة بوابة الممول — قراءة بس */ payform: PFO, payprobe: !!(PFO && JOBD.opts && JOBD.opts.payprobe) } });
      R.explore = out.report; if (out.acctBad) for (const P of Object.values(out.report.portals || {})) if (P) delete P.deep;   // (903) حساب شركة تانية على أي موقع ⇒ ولا قراءة منه في التقرير (vat_job_done بيقرا التقرير)
      const S = (out.report.portals || {}).site || {};
      R.login = { st: S.login && S.login.st === 'ok' ? 'ok' : S.login && S.login.st === 'sso' ? 'ok' : (S.login && S.login.st) || 'login_unknown', ms: (S.login && S.login.ms) || S.ms, site_ms: S.ms };   // (963) ms = الدخول فعلاً (كان زمن موقع الإقرارات كله)
      R.logout = { called: true, verified: (S.logout && S.logout.verified) || 'unknown' };
      step('explore', true, { pages: (S.pages || []).length, services: Object.keys(S.services || {}).length, deep });
      if (R.login.st !== 'ok') throw new Stop(/^login_/.test(R.login.st) ? R.login.st : 'login_unknown', String(S.login && S.login.msg || '').slice(0, 40));
      // (962) منظومة المرتبات: لو الدخول الموحّد ما اتنقلش والموقع رفض البيانات/طلب إجراء ⇒ نفس وقف موقع الإقرارات (login_failed/login_action) عشان البوابة تحسب المحاولة — مش «نجاح»
      const Y = (out.report.portals || {}).pay || {}, yst = String((Y.login && Y.login.st) || '');
      if (Y.sso === 'not-carried' && /^login_(failed|action)$/.test(yst)) { curPage = 'pay'; throw new Stop(yst, 'pay: ' + String((Y.login && Y.login.msg) || '').slice(0, 34)); }
      if (out.acctBad) throw new Stop('acct_mismatch', out.acctBad);   // (903) بيانات دخول شركة تانية محفوظة هنا ⇒ ولا لقطة ولا أرشيف
      // (903) لقطة الموقع (كل النماذج والالتزامات بأرقامها) ⇒ التقويم الضريبي و«الإقرارات المقدّمة» — الدالة مش موجودة/مقفولة ⇒ vat_job_done بيقرا اللي في التقرير
      if (out.site && Object.keys(out.site).length) { const r = await rpcR('tax_site_put', { p_job: JOB, p: out.site }, 2).catch(() => null), d = r && r.data; R.site_put = d && d.ok ? { ok: true, saved: d.saved, vat: d.vat, bad: d.bad } : { ok: false, why: !r ? 'net' : r.status === 404 ? 'no-fn' : String((d && (d.err || d.code)) || r.status).slice(0, 30) }; log('site snapshot ' + JSON.stringify(R.site_put)); }
      // (V4.985 · 883) صفوف إقرارات المرتبات المقدَّمة ⇒ أرشيف الشهر (pay_decl_arc) مباشرة بمفتاح الخدمة — من غير ما تعدّي على التقرير ولا السجل. الدالة مش موجودة/مقفولة ⇒ العدد بس في التقرير
      if ((out.payrows || []).length) { const A = R.arc = { n: out.payrows.length, saved: 0, same: 0, skip: 0 };
        for (const x of out.payrows.sort((a, b) => b.ym.localeCompare(a.ym)).slice(0, 40)) { if (timedOut) { A.why = 'time'; break; } const r = await rpcR('pay_decl_arc_put', { p_job: JOB, p: x }, 2).catch(() => null), d = r && r.data;
          if (!r || r.status === 404 || (d && d.err === 'off')) { A.why = !r ? 'net' : r.status === 404 ? 'no-fn' : 'off'; break; } if (d && d.ok) { if (d.same) A.same++; else A.saved++; } else { A.skip++; A.err = String((d && (d.err || d.code)) || r.status).slice(0, 30); } } out.payrows.length = 0; log('pay archive ' + JSON.stringify(A)); }
      R.result = 'explored'; await docsSweep().catch(() => {});
    } else if (DOC) {   // (V4.984 · 881) مستندات من المواقع نفسها: طباعة المطالبة من المنصة / PDF إقرار المرتبات — قراءة بس · الملفات في مخزن خاص مؤقت برابط قصير (مش في القاعدة)
      const cred = await credP, X = await import('./portal_explore.mjs'), O = JOBD.opts || {};
      // (903) كل ملف بيتحفظ أول ما يجهز. ملف «استخراج» فيه أرقام قومية ⇒ القاعدة على طول بصلاحية أرشيف المرتبات، من غير المخزن المؤقت
      const onDoc = async (d) => { const b64 = d.b64; d.b64 = null;
        if (d.csv) { const r = await rpcR('tax_doc_put', { p_job: JOB, p: { t: d.t, p: d.p, b64 } }, 2).catch(() => null), x = r && r.data; if (x && x.ok) d.saved = true; else { d.ok = false; d.why = 'store'; d.code = !r ? 'net' : r.status === 404 ? 'no-fn' : String((x && (x.err || x.code)) || r.status).slice(0, 40); } return; }
        const u = await docPut(Buffer.from(b64, 'base64')); if (u) { DOC_URLS.push([d.i, u]); await rpcR('tax_doc_put', { p_job: JOB, p: { i: d.i, url: u, exp: DOC_EXP } }, 2).catch(() => null); }   /* الرابط بيتسجّل في المهمة فوراً: لو وقعت قبل الآخر الملفات الجاهزة ما تضيعش — ما اتسجّلش ⇒ التقرير النهائي فيه */ else { d.ok = false; d.why = 'store'; } };
      const out = await X.runDocs({ chromium, user: cred.user, pw: cred.pw, log, opts: { rin: JOBD.rin, onDoc, minutes: (Array.isArray(O.filed) ? O.filed : []).some((x) => /^U001:/.test(x)) ? 9 : 8, claims: O.claims, filed: (Array.isArray(O.filed) ? O.filed : []).map((x) => { const m = /^(U001|PY04|UA01):(\d{4}|\d{2}Q[1-4])$/.exec(String(x)); return m && { t: m[1], p: m[2] }; }).filter(Boolean) } });
      R.login = { st: out.login.st === 'sso' ? 'ok' : out.login.st || 'login_unknown', ms: out.login.ms }; R.logout = { called: true, verified: (out.logout && out.logout.verified) || 'unknown' };
      await docsSweep().catch(() => {});
      for (const d of out.docs) delete d.b64; R.docs = out;
      step('docs', true, { n: out.docs.length, ok: out.docs.filter((d) => d.ok).length });
      if (R.login.st !== 'ok') throw new Stop(/^login_/.test(R.login.st) ? R.login.st : 'login_unknown', String(out.login.msg || '').slice(0, 40));
      if (out.docs.length && out.docs.every((d) => d.why === 'acct-mismatch')) throw new Stop('acct_mismatch', 'docs');
      if (out.err && !out.docs.some((d) => d.ok)) throw new Stop('error', String(out.err).slice(0, 40));
      R.result = 'docs';
    } else {
    ctx = await G.launchCtx(chromium, { dry: DRY, ...(PAYD ? { extraHosts: PAY_HOSTS_RT } : {}) });   // ملف مؤقت + preload مقفول + DNS للموقع/الدخول بس (guard.mjs)
    ctx.setDefaultTimeout(30000);
    await G.hardenCtx(ctx, { onWs: () => { R.guard.ws++; } });   // beacon/keepalive/fetchLater + WebSocket مقفولين
    await ctx.route('**/*', safeRoute);
    ctx.on('request', (rq) => { if (rulesReq(rq)) RULES_OUT.add(rq); onRequest(rq); }); ctx.on('requestfinished', onSettled);
    ctx.on('console', (msg) => { try { const t = msg.text(); if (t.startsWith(G.API_TAG) && Object.keys(R.guard.apis).length < 10) bump(R.guard.apis, t.slice(G.API_TAG.length, G.API_TAG.length + 30)); } catch { /* */ } });   // Worker/WebRTC اتطلب ⇒ يبان في التقرير
    ctx.on('response', onResponse); ctx.on('requestfailed', (rq) => { onSettled(rq); onFailed(rq); });
    for (const p0 of ctx.pages()) await p0.close().catch(() => {});
    page = await ctx.newPage();
    page.on('dialog', (d) => { R.ui.js_dialog = String(d.type()); d.dismiss().catch(() => {}); });   // confirm()/alert() من الصفحة ⇒ رفض (مفيش موافقة تلقائية)
    const gate = () => { if (WRITE_BLOCKED) throw new Stop(/^submit:/.test(TRIP) ? 'submit_blocked' : 'guard_blocked', TRIP || curPage); };   // أي كتابة اتمنعت ⇒ وقف قبل الخطوة الجاية
    await doLogin(() => credP); step('login', true);
    await appReady(true); gate();
    if (PDF) { await filedPdfs(); gate(); R.result = 'pdf_done'; }
    else if (PAYD) {   // (964) إقرار المرتبات U001 — مسودة بس
      await payEnter(credP); gate();
      await payOpenPeriod(); gate();
      await checkBundle(); gate();
      if (SUBJ) { await paySubOpen(); gate(); await paySubCheck(); gate(); await subJudge(); gate(); await subSubmit(); R.result = 'submitted'; }   // (904) تقديم بطلب المدير — من غير أي رفع أو حفظ مسودة
      else {
      await payFill(); gate();
      curPage = 'validate'; NET.rule01 = null; await payRecheck('validate');
      // (V4.972) نموذج U001 الحقيقي مفيهوش «التحقق» (الشريط: احتساب · حفظ المسودة · تقديم — مهمة 91) ⇒ «احتساب» الأول (المالك 27/12: الموقع ما بيحفظش من غيره) ثم «حفظ المسودة»
      const VRX = /^(التحقق|تحقق|التحقق من البيانات|Validate|Check)$/i, noVal = PAYSITE() && !(await waitFor(async () => !!(await findText(VRX)), 4000));
      if (noVal) await payCalc();
      else {
      if (!(await clickText('validate', VRX, { wait: 10000 }))) throw new Stop('no_validate_btn');
      const rv = await waitFor(() => NET.rule01, 60000); if (!rv) throw new Stop(WRITE_BLOCKED ? 'guard_blocked' : 'validate_timeout');
      R.validate = { http: rv.st, has_fd: !!(rv.d && rv.d.FormData), has_msgs: !!(rv.d && rv.d.MessageData) }; if (rv.st >= 400) throw new Stop('validate_failed', 'http-' + rv.st);
      await settle(2000); gate();
      let fd = null; try { fd = rv.d && rv.d.FormData ? JSON.parse(rv.d.FormData) : null; } catch { fd = null; }
      R.site = { ...payParseFD(fd), src: fd ? 'rule01' : 'none' };
      let ms = []; try { ms = rv.d && rv.d.MessageData ? JSON.parse(rv.d.MessageData) : []; } catch { ms = []; }
      R.msgs = (Array.isArray(ms) ? ms : []).slice(0, 300).map((m0) => { const m = lc(m0); return { t: scrubText(m.MESSAGETEXT || m.MESSAGE || m.TEXT), f: String(m.FIELDNAME || '').slice(0, 40), ty: String(m.MESSAGETYPE || m.TYPE || '').slice(0, 4), form: String(m.FORMID || '').slice(0, 30), line: String(m.LINE_NO || m.LINENO || '').slice(0, 8) }; });
      R.pay.cmp = PM.compareTotals(R.pay.ours, R.site.main); step('validate', true, { msgs: R.msgs.length });
      }
      await saveDraft(); gate();
      await payVerify(); gate();
      R.result = 'draft_saved'; }
    }
    else {
    await openPeriod(); gate();
    await checkBundle(); gate();
    if (SUBJ) { await vatSubOpen(); gate(); await vatSubCheck(); gate(); await subJudge(); gate(); await subSubmit(); R.result = 'submitted'; }   // (904) تقديم ق.م بطلب المدير — من غير أي رفع أو حفظ
    else {
    await upload('p'); gate();
    await upload('s'); gate();
    await fillSigner(SIG); gate();
    await validate(); gate();
    await fixTax(gate); gate();
    await saveDraft();
    await compareSheets();
    await readSite();
    R.result = 'draft_saved'; }
    }
    if (WRITE_BLOCKED && !(R.submit && R.submit.out === 'submitted')) throw new Stop(/^submit:/.test(TRIP) ? 'submit_blocked' : 'guard_blocked', TRIP || 'after');
    }   // !EXP
  } catch (e) {
    st = 'failed';
    if (e instanceof Stop) { stop = e.reason; R.stop = { reason: e.reason, detail: scrubText(e.detail).slice(0, 60), page: curPage }; }
    else { stop = timedOut ? 'timeout' : 'error'; R.stop = { reason: stop, detail: safeErr(e), page: curPage }; }
    if (R.login.st === 'not-run') R.login.st = stop;
    R.result = stop;
    // رسائل/خانات «التحقق» لو وصلت قبل الوقوف (مفيدة للمقارنة)
    if (NET.rule01 && !R.site) await readSite().catch(() => {});
    if (LOGGED_IN && stop !== 'already_filed') R.diag = await pageDiag().catch(() => null);   // (934) تشخيص الشاشة عند الوقوف
    log('stop: ' + stop + (R.stop.detail ? ' (' + R.stop.detail + ')' : ''));
  } finally {
    if (!(EXP && R.explore) && !DOC) await doLogout().catch((eL) => { R.logout.err = safeErr(eL); });   // دايماً — إلا الاستكشاف: portal_explore خرج وتحقق بنفسه (page هنا null ⇒ كان بيكتب n/a فوق النتيجة)
    try { if (ctx) await ctx.close(); } catch { /* */ }
    try { if (ctx && ctx.__dir) fs.rmSync(ctx.__dir, { recursive: true, force: true }); } catch { /* */ }
  }
  clearTimeout(wd);
  const rep = buildReport(); if (rep && rep.docs && rep.docs.docs) for (const [i, u] of DOC_URLS) { const d = rep.docs.docs.find((x) => x.i === i); if (d) { d.url = u; d.exp = DOC_EXP; } }   // الرابط الموقّع بيتحط بعد التنقية (نسبي — من غير عنوان المشروع)
  if (SUBJ && R.submit) { const S = R.submit; for (const k of ['out', 'sent', 'st', 'no', 'at', 'back']) if (S[k] !== undefined) rep.submit[k] = S[k]; if (S.msgs && rep.submit.msgs) { rep.submit.msgs.need = S.msgs.need; (rep.submit.msgs.groups || []).forEach((g, i) => { g.k = S.msgs.groups[i].k; g.s = S.msgs.groups[i].s; }); } }   // (904) النتيجة زي ما هي (التنقية ما تغيّرش رقم النموذج)
  const f = await rpcR('vat_job_done', { p_id: JOB, p_st: st, p_stop: stop, p_sum: summary(st, stop), p_report: rep });
  clearTimeout(hard);
  log('finish ' + st + (stop ? ' (' + stop + ')' : '') + ' saved=' + !!(f && f.data && f.data.ok) + ' leak_fixed=' + rep.leak_fixed);
  return st === 'done' ? 0 : 1;
}

main().then((c) => process.exit(c), (e) => { log('fatal ' + safeErr(e)); process.exit(1); });
