// (V4.962 · vat962) 🗺 استكشاف «موقع الإقرارات الضريبية» (ZETA_MCFAPP) + «منظومة ضريبة المرتبات» (uptp.eta.gov.eg · ZMCF_PAYROLL) — **قراءة فقط**.
//  الهدف (طلب المالك 25/12): خريطة كل الصفحات/القوائم/الجداول/الخدمات (OData) المتاحة بعد الدخول، وهل الدخول الموحّد (SSO) بيشيل لموقع المرتبات.
//  بيتشغّل من .github/workflows/vat-explore.yml (الريبو الخاص · workflow_dispatch) — الناتج: OUT_DIR/explore.json + لقطات (artifact خاص) + ملخص متخفي في السجل.
//  الحارس هنا أبسط من guard.mjs لكن بنفس الفلسفة (fail-closed على الكتابة):
//   • الدومينات: الموقع + الدخول + المرتبات بس (DNS للباقي NOTFOUND من launchCtx) · أي دومين تالت ⇒ منع.
//   • GET/HEAD/OPTIONS مسموحين · POST مسموح بس لـ: فورم Keycloak (authenticate/logout) · SAML (protocol/saml · /sap/saml2/sp/…) · مدخل التطبيق index.html (SAML auto-post)
//     · logoff · UnlockObjects بجسم فاضي · $batch كل أجزائه GET (من غير changeset). أي كتابة تانية (POST/PUT/MERGE/PATCH/DELETE أو X-HTTP-Method) ⇒ منع ومتسجّلة.
//   • أزرار فيها تقديم/حفظ/إرسال/حذف/دفع/توقيع/… **ما بتتداسش أبداً** (بتتسجّل بالاسم بس) · الصفوف ما بتتداسش إلا EXPLORE_ROWS=1 (ونافذة بعدها بتتقفل بـ«إلغاء»/Escape).
//  اللي بيتسجّل (من غير قيم): hash الصفحة · العناوين · الكروت · التبويبات · أعمدة الجداول · أسماء الخانات (name/id/type/placeholder) · نصوص الأزرار · روابط القوالب ·
//   مسارات الـrouter وdataSources من manifest كل Component · لكل خدمة OData: EntitySets + FunctionImports (+ HttpMethod) + أسماء خصائص أول سجل وعدد السجلات ($top=1&$inlinecount) · كل نداء (شكل المسار بعد إخفاء المفاتيح).
//  الإخفاء: أرقام ≥4 خانات ⇒ أول خانتين + # · الإيميلات ⇒ <mail> · اسم المستخدم/كلمة المرور بيتشالوا من كل المخرجات · «مرحباً فلان» بيتقطع · قيم الخانات/الخلايا ما بتتقريش أصلاً.
//  التشغيل الحقيقي (856): مهمة vat_jobs kind=explore ⇒ vat-return.yml (الريبو العام) ⇒ vat_return.mjs بيستدعي runExplore() ببيانات vat_cred(p_job) ⇒ الملخص في vat_jobs.report (≤180KB · من غير artifacts ولا لقطات — الريبو عام).
//  اختبار محلي: node tools/vat/explore_test.mjs (ضد mock_site.mjs) · VAT_DRY=1 بيسمح بـ127.0.0.1/localhost بس. التشغيل المباشر (ETA_USER/ETA_PASS) للاختبار المحلي بس.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import * as G from './guard.mjs';
import * as PM from './pay_map.mjs';

const env = process.env, require = createRequire(import.meta.url);
const DRY = env.VAT_DRY === '1';
const T0 = Date.now();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const APP_PATH = G.APP_PATH;
const SITE_URL = DRY && env.VAT_DRY_SITE ? env.VAT_DRY_SITE : 'https://fpascs.eta.gov.eg:44300' + APP_PATH;
const PAYROLL_HOSTS = ['uptp.eta.gov.eg'];
const PAYROLL_URL = DRY ? (env.VAT_DRY_PAYROLL || '') : 'https://uptp.eta.gov.eg/sap/bc/ui5_ui5/sap/ZMCF_PAYROLL/index.html?sap-client=300&sap-language=AR#/home';
const HOSTS = DRY ? { site: ['127.0.0.1'], auth: ['localhost'], pay: env.VAT_DRY_PAYROLL ? [new URL(env.VAT_DRY_PAYROLL).hostname] : [] } : { site: G.SITE_HOSTS, auth: G.AUTH_HOSTS, pay: PAYROLL_HOSTS };
const OUT = env.OUT_DIR || path.join(process.cwd(), 'explore-out');
const MAX_PAGES = Math.max(3, Number(env.EXPLORE_MAX_PAGES) || 30), MAX_SETS = Math.max(5, Number(env.EXPLORE_MAX_SETS) || 60);
let DO_PAY = env.EXPLORE_PAYROLL !== '0', PAY_LOGIN = env.EXPLORE_PAYROLL_LOGIN !== '0', DO_ROWS = env.EXPLORE_ROWS === '1', SHOTS = !!env.EXPLORE_SHOTS && env.EXPLORE_SHOTS !== '0';
// (963) deep=1: المرحلة 2 — قراءات OData بمفتاح الحساب/الفلاتر اللي الواجهة نفسها بتعملها (GET بس) ⇒ عدد/أعمدة/عينة متخفية + تجميعات · الكتالوج بيتشال افتراضياً معاه (الخريطة اتعملت خلاص — 66)
let DEEP = env.EXPLORE_DEEP === '1', CATALOG = env.EXPLORE_CATALOG ? env.EXPLORE_CATALOG !== '0' : !DEEP;
let LIMIT = (Number(env.EXPLORE_MINUTES) || 12) * 60e3;
// (964) payform=U001:MMYY ⇒ المرحلة A لإقرار المرتبات (U001 بس) · EXPLORE_PAYPROBE=1 ⇒ تجربة زرار الحفظ والطلب بيتمنع
export const parsePayform = (v) => { const m = /^(U001):(0[1-9]|1[0-2])(\d{2})$/.exec(String(v || '').trim()); return m ? { form: m[1], period: m[2] + m[3] } : null; };
const MS = DRY ? 0.4 : 1;

// ===== إخفاء القيم من كل المخرجات =====
const SECRETS = new Set();
const rawOut = process.stdout.write.bind(process.stdout), rawErr = process.stderr.write.bind(process.stderr);
const scrubOut = (s) => { let o = String(s); for (const x of SECRETS) if (x && o.includes(x)) o = o.split(x).join('***'); return o; };
// (V4.976 · مهمة 104) المسح على القيم نفسها مش على نص الـJSON: سر رقمي (tax_id: 123…) كان بيتبدّل بـ*** من غير علامات ⇒ JSON مكسور والتقرير كله بيضيع
export const scrubDeep = (v) => (typeof v === 'string' ? scrubOut(v) : typeof v === 'number' || typeof v === 'bigint' ? (scrubOut(String(v)) === String(v) ? v : '***') : Array.isArray(v) ? v.map(scrubDeep) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [scrubOut(k), scrubDeep(x)])) : v);
const plain = (o) => JSON.parse(JSON.stringify(o));
process.stdout.write = (s, ...a) => rawOut(scrubOut(s), ...a); process.stderr.write = (s, ...a) => rawErr(scrubOut(s), ...a);
const addSecret = (v) => { const s = String(v == null ? '' : v).trim(); if (s.length >= 3) SECRETS.add(s); };
let log = (s) => console.log('[explore] ' + s);
const mask = (t) => scrubOut(String(t == null ? '' : t)).replace(/[\u064B-\u065F\u0670]/g, '').replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '<mail>').replace(/[0-9٠-٩]{4,}/g, (m) => m.slice(0, 2) + '#').replace(/(مرحبا|مرحباً|أهلا|أهلاً|welcome|hello)[^|·]{0,60}/i, '$1 <name>').replace(/\s+/g, ' ').trim();
const safeErr = (e) => mask(String((e && (e.name + ': ' + e.message)) || e)).split('\n')[0].replace(/https?:\/\/\S+/g, '<url>').slice(0, 160);
// الكروت تنقّل مش أفعال ⇒ قائمة أضيق (كارت «التزامات التقديم» فيه كلمة تقديم)
const KPI_TILE = /جنيه|موظف|عن السنة الحالية|EGP/;   // (963) كروت مؤشرات (المرتبات) — مش تنقّل
const TILE_SKIP = /خروج|تسجيل الخروج|log ?o(ff|ut)|حذف|دفع|سداد|توقيع|delete|pay|sign/i;
const DANGER = /تقديم|قدم|ارسال|إرسال|ارسل|حفظ|اعتماد|اعتمد|نهائي|حذف|الغاء|إلغاء|مسح|دفع|سداد|سدد|توقيع|وقع|تحميل|رفع|استيراد|إضافة|اضافة|إنشاء|انشاء|تعديل|تحرير|تكرار|خروج|submit|send|save|approve|delete|remove|pay|sign|upload|import|add|create|edit|duplicate|log ?o(ff|ut)|reset|clear/i;

// ===== التقرير =====
const newR = () => ({ v: 1, kind: 'explore', dry: DRY, started: new Date().toISOString(), hosts: HOSTS, login: {}, portals: {}, reqs: [], blocked: [], blocked_writes: [], thirdparty: {}, errors: [], ms: 0 });
let R = newR(), T0r = T0;
// (963) نداءات OData اللي الواجهة بعتتها فعلاً (GET مباشر + أجزاء $batch القراءة) — الـURL الكامل في الذاكرة بس (فيه مفتاح الحساب) · للمخرجات: شكل المسار المتخفي
let CAP = { site: new Map(), pay: new Map() };
const capOdata = (kind, abs) => { try { const u = new URL(abs), M = CAP[kind]; if (!M || M.size >= 240 || !/^\/sap\/opu\/odata\//i.test(u.pathname) || /\/(\$metadata|\$batch|\$count|\$value)$/i.test(u.pathname)) return; let q = u.search; try { q = decodeURIComponent(q); } catch { /* */ } const k = pathShape(u.pathname) + q.replace(/'[^']*'/g, "':k'").replace(/[0-9]{4,}/g, '#').slice(0, 120); if (!M.has(k)) M.set(k, u.href); } catch { /* */ } };
// (903) نداءات بيانات النموذج وقت فتحه من الشاشة (FREQ = مصفوفة وهو بيفتح بس، مهما كان DEEP) — رقم النموذج بيتأكد منها مش من الـhash (الموقع بيشيل بيانات النموذج في الذاكرة)
let FREQ = null;
const batchGets = (u, rq) => { const base = u.origin + u.pathname.replace(/\$batch$/i, ''); return (G.parseBatchLoose(rq.postData() || '', String(rq.headers()['content-type'] || '')) || []).filter((o) => String((o && (o.m || o.method)) || '').toUpperCase() === 'GET' && o.url).map((o) => (/^https?:/i.test(o.url) ? o.url : base + String(o.url).replace(/^\/+/, ''))); };
// 'same' = GetFormData أو FormBundles بنفس الرقم ومفيش GetFormData لرقم تاني · 'other' = رقم تاني · 'none' = ولا نداء برقم
export function formNoSeen(urls, id) {
  const n0 = (x) => String(x).replace(/^0+/, ''), ME = n0(id); let same = false, other = false;
  for (const x of urls || []) { let u = String(x); try { u = decodeURIComponent(u); } catch { /* */ } const path = u.split('?')[0], gf = /\/GetFormData$/i.test(path.replace(/\([^)]*\)$/, '')); if (!gf && !/\/FormBundles(\('[^']*'\))?(\/[^?]*)?$/i.test(path)) continue;
    const V = gf ? [...u.matchAll(/FormBundleID\s*=\s*'(\d+)'/gi)] : [...path.matchAll(/FormBundles\('(\d+)'\)/gi), ...u.matchAll(/FormBundleID\s+eq\s+'(\d+)'/gi)]; for (const m of V) { if (!n0(m[1])) continue; if (n0(m[1]) === ME) same = true; else other = true; } }
  return !ME || other ? 'other' : same ? 'same' : 'none';
}
const bump = (o, k) => { o[k] = (o[k] || 0) + 1; };
let ctx = null, page = null, timedOut = false;
const pathShape = (p) => String(p || '').replace(/(\/company\/)[^/?#]+/i, '$1:id').replace(/\/[0-9a-f]{8}-[0-9a-f-]{27,}/gi, '/:uuid').replace(/\('[^']*'\)/g, "(':k')").replace(/\(([^)]*=)[^)]*\)/g, '(:k)').replace(/[0-9]{4,}/g, '#').slice(0, 160);
const hostKind = (u) => { try { const h = new URL(u).hostname; if (HOSTS.site.includes(h)) return 'site'; if (HOSTS.auth.includes(h)) return 'auth'; if (HOSTS.pay.includes(h)) return 'pay'; if ((HOSTS.ws || []).includes(h)) return 'ws'; } catch { /* */ } return 'other'; };

// ===== الحارس (قراءة فقط) =====
function postAllowed(kind, u, rq) {
  const p = u.pathname, ct = String(rq.headers()['content-type'] || '').toLowerCase(), body = rq.postData() || '';
  const hx = rq.headers(); for (const k of Object.keys(hx)) if (/^x-http-method/i.test(k) || /^x-method-override/i.test(k)) return 'method-override';
  if (kind === 'auth') return /\/login-actions\/(authenticate|restart)|\/protocol\/saml|\/protocol\/openid-connect\/(logout|token)|\/logout/i.test(p) ? '' : 'auth-post';
  if (/^\/sap\/saml2\/sp\/(acs|register|slo|newacs)\/\d+/i.test(p)) return G.samlBodyOk(body, ct) ? '' : 'saml-body';
  if (/\/sap\/bc\/ui5_ui5\/sap\/[A-Z0-9_]+\/index\.html$/i.test(p)) return G.appEntryBodyOk(body, ct) ? '' : 'app-entry-body';
  if (/^\/sap\/public\/bc\/icf\/logoff/i.test(p)) return '';
  if (/^\/sap\/opu\/odata\/[^/]+\/[^/]+\/UnlockObjects\b/i.test(p)) return body.trim() === '' || body.trim() === '{}' ? '' : 'unlock-body';
  if (/\/\$batch$/i.test(p)) {
    const ops = G.parseBatchLoose(body, ct); if (!ops || !Array.isArray(ops)) return 'batch-parse';
    for (const o of ops) { const m = String((o && (o.m || o.method)) || '').toUpperCase(); if (m === 'GET') continue; if (m === 'POST' && /(^|\/)UnlockObjects(\?|$)/i.test(String(o.url || '')) && /^(\{\s*\})?$/.test(String(o.body || '').trim())) continue; return 'batch-write:' + (m || '?'); }
    return '';
  }
  return 'write';
}
// (V4.984) وضع المستندات (طباعة المطالبة من المنصة): القراءة المسموحة على مسارات السداد = قايمة المطالبات + «inquire» للمطالبة المطلوبة بس (ده الطلب الوحيد اللي نافذة الطباعة بتبعته — GET) — أي مسار دفع/طلب سداد/استكمال ⇒ منع حتى لو GET
let DOCS = null;
export function docsDeny(u, D = DOCS) {
  const p = String(u.pathname || ''); if (!/\/api\//i.test(p)) return false;
  const m = /\/payment\/([^/]+)\/inquire\/?$/i.exec(p); if (m) return !(D && D.nos.includes(decodeURIComponent(m[1])));
  return /payment-(request|transaction|claim|receipt|gateway)|down-payment|noncore|\/(resume|pay|create|checkout)(\/|$)/i.test(p);
}
async function guardRoute(route) {
  const rq = route.request(); const u = (() => { try { return new URL(rq.url()); } catch { return null; } })();
  const kind = u ? hostKind(rq.url()) : 'other', m = rq.method().toUpperCase();
  if (WSH && u && kind !== 'ws' && rq.isNavigationRequest()) { WSH.push({ host: wsHostOf(rq.url()), p: wsPath(u.pathname), q: [...u.searchParams.keys()].slice(0, 8) }); return route.abort('blockedbyclient').catch(() => {}); }   // (964) تحويل من بوابة الممول ⇒ يتسجّل بس
  if (!u || kind === 'other' || !/^https?:$/.test(u.protocol) || (!DRY && u.protocol !== 'https:')) { bump(R.thirdparty, u ? u.hostname : ':bad'); return route.abort('blockedbyclient').catch(() => {}); }
  let why = DOCS && kind === 'ws' && docsDeny(u) ? 'docs-path' : '';
  if (!why && !['GET', 'HEAD', 'OPTIONS'].includes(m)) why = kind === 'ws' ? 'ws-write' : m === 'POST' ? postAllowed(kind, u, rq) : 'method:' + m;   // (964) بوابة الممول: قراءة بس
  if (PF && kind === 'pay' && m === 'POST' && /^\/sap\/opu\/odata\//i.test(u.pathname)) { why = payFormAllowed(u, rq); if (why) { if (PFW.length < 10) PFW.push(writeShape(m, u, rq, why)); } }   // (964) payform: القواعد 21/01 مسموحة · الحفظ ⇒ منع + شكله
  else if (PF && kind === 'pay' && !['GET', 'HEAD', 'OPTIONS', 'POST'].includes(m) && PFW.length < 10) PFW.push(writeShape(m, u, rq, why));
  if (why) {
    const b = { m, host: kind, p: pathShape(u.pathname), why }; (why === 'write' || /^batch-|^method|^ws-write/.test(why) ? R.blocked_writes : R.blocked).push(b);
    log('BLOCK ' + m + ' ' + kind + ' ' + b.p + ' (' + why + ')');
    return route.abort('blockedbyclient').catch(() => {});
  }
  if (FREQ && kind === 'pay' && FREQ.length < 200) { if (m === 'GET') FREQ.push(u.href); else if (m === 'POST' && /\/\$batch$/i.test(u.pathname)) FREQ.push(...batchGets(u, rq)); }
  if (DEEP && (kind === 'site' || kind === 'pay')) {
    if (m === 'GET') capOdata(kind, u.href);
    else if (m === 'POST' && /\/\$batch$/i.test(u.pathname)) for (const x of batchGets(u, rq)) capOdata(kind, x);
  }
  // (963) صور/فيديو مش لازمين لقراءة البنية ⇒ ما بتتحمّلش (أسرع) — الخطوط والسكربتات زي ما هي
  if (m === 'GET' && /^(image|media)$/.test(rq.resourceType()) && !(DOCS && kind === 'ws' && rq.resourceType() === 'image')) { bump(R, 'skipped_res'); return route.abort('blockedbyclient').catch(() => {}); }
  if (DOCS && DOCS.rew && m === 'GET' && kind === 'ws' && u.origin + u.pathname === DOCS.rew.base) { const x = new URL(DOCS.rew.url); return route.continue({ url: x.href }).catch(() => {}); }   // (V4.984) نفس قراءة القايمة بس على الصفحة اللي فيها المطالبة
  return route.continue().catch(() => {});
}
// كل رد: شكل المسار + الحالة + النوع + (OData JSON) أسماء الخصائص وعدد النتائج — من غير قيم
// (V4.978) قايمة المطالبات بتيجي صفحات (20) ⇒ نكمّل باقي الصفحات بنفس نداء الواجهة (GET + نفس هيدر الدخول — في الذاكرة بس)
let WSPG = null; const claimNo = (r) => { const k = Object.keys(r || {}).find((x) => /^claim_?(no|num)/i.test(x)); return k ? String(r[k]) : ''; };
function wsPageKeep(rq, j) { const it = wsItems(j); if (WSPG || !it || !it.length || !claimNo(it[0])) return; const h = {}; for (const [k, v] of Object.entries(rq.headers())) if (/^(authorization|accept|accept-language|x-[\w-]+)$/i.test(k)) h[k] = v; const meta = {}; const w = (o, d) => { for (const [k, v] of Object.entries(o || {})) { if (Array.isArray(v)) continue; if (v && typeof v === 'object' && d < 3) w(v, d + 1); else if (typeof v === 'number' && /page|total|count|limit|size/i.test(k)) meta[k] = v; } }; w(j, 0); WSPG = { url: rq.url(), h, j, it, meta }; }
const wsGetJ = (u, h) => page.evaluate(async ([x, h]) => { for (const c of ['include', 'omit']) { try { const a = await fetch(x, { headers: h, credentials: c }); if (a.status >= 400 && c === 'include') continue; return { st: a.status, t: (await a.text()).slice(0, 2000000) }; } catch { /* */ } } return { st: 0, t: '' }; }, [u, h]).catch(() => ({ st: 0, t: '' }));
// (V4.981 · مهمة 110) شاشة المطالبات بتفتح بفلتر «دخل» (TaxPaymentType) ⇒ باقي أنواع الضريبة (ق.م وغيرها) ما بتيجيش ⇒ نفس النداء من غير الفلتر/بكل نوع/بكل حالة — GET بس، والتكرار بيتشال برقم المطالبة
async function wsAllTypes(O, G0, have) {
  const base = new URL(G0.url), tk = O.q.find((k) => /tax.?(payment)?.?type/i.test(k)), sk = O.q.find((k) => /statu?s/i.test(k)), pk = O.q.find((k) => /^page/i.test(k)) || 'page'; if (!tk && !sk) return;
  const v0 = tk ? base.searchParams.get(tk) : null, s0 = sk ? base.searchParams.get(sk) : null; O.f0 = [safeCode(v0 || ''), safeCode(s0 || '')]; O.var = [];
  // كود المنصة: TaxPaymentType 1=دخل · 2=خصم وتحصيل · 3=قيمة مضافة، وClaimtStatus=5 غير مسدد/جزئي — الفاضي = الكل
  const lim = Number(base.searchParams.get('limit')) || G0.first || 20, V = []; if (tk) for (const t of ['3', '2', '1']) V.push([t, s0]); V.push([null, null]); if (tk) for (const t of ['3', '2', '1']) V.push([t, null]);
  for (const [t, s] of V) { if (timedOut || Date.now() - T0 > LIMIT - 45e3) break; let nn = 0, tot = 0, st = 0; const by = {};
    for (let n = 1; n <= 15; n++) { const u = new URL(base.href); if (tk) { if (t == null) u.searchParams.delete(tk); else u.searchParams.set(tk, t); } if (sk) { if (s == null) u.searchParams.delete(sk); else u.searchParams.set(sk, s); } u.searchParams.set(pk, String(n));
      const r = await wsGetJ(u.href, G0.h); st = r.st; let it = null; try { it = wsItems(JSON.parse(r.t)); } catch { /* */ } it = (it || []).filter(claimNo); tot += it.length;
      for (const x of it) { const k = mask(String(x.tax_type || x.taxType || '')).slice(0, 30); by[k] = (by[k] || 0) + 1; if (have.has(claimNo(x))) continue; have.add(claimNo(x)); G0.it.push(x); nn++; }
      if (it.length < lim) break; }
    O.var.push([t == null ? '-' : t, s == null ? '-' : safeCode(s), st, tot, nn, by]); }
}
async function wsMorePages() {
  const G0 = WSPG; if (!G0) return null; const u = new URL(G0.url), O = { q: [...u.searchParams.keys()].slice(0, 10), meta: G0.meta, first: G0.it.length, pages: 1 }, have = new Set(G0.it.map(claimNo)); if (hostKind(page.url()) !== 'ws') return O;
  G0.first = G0.it.length; const pk = O.q.find((k) => /^(page|pageNumber|page_number|page_no)$/i.test(k)) || 'page', p0 = Number(u.searchParams.get(pk) || 1);
  for (let n = 1; n <= 9 && !timedOut && Date.now() - T0 < LIMIT - 45e3; n++) { if (G0.meta.total && have.size >= G0.meta.total) break; u.searchParams.set(pk, String(p0 + n));
    const r = await wsGetJ(u.href, G0.h); O.st = r.st; let it = null; try { it = wsItems(JSON.parse(r.t)); } catch { /* */ }
    const nw = (it || []).filter((x) => claimNo(x) && !have.has(claimNo(x))); if (!nw.length) break; for (const x of nw) { have.add(claimNo(x)); G0.it.push(x); } O.pages++; }
  await wsAllTypes(O, G0, have).catch((e) => { O.err = safeErr(e); }); O.n = G0.it.length; return O;
}
// (V5.015 · طلب المالك 30/12) مين سدّد على الإقرار؟ قايمتين المنصة نفسها «إخطارات السداد» و«طلبات السداد» — GET للقايمة بس (نفس هيدر الدخول) · رقم الممول: self لو الشركة نفسها، غير كده آخر 4 والاسم
export function wsPayRow(x, rin) {
  const q = (x && x.payment_request) || x || {}, c = q.company || {}, tx = String(c.tax_id || '').replace(/\D/g, ''), n = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v)), d = (v) => String(v || '').slice(0, 10);
  const o = { who: !tx ? 'na' : tx === rin ? 'self' : 'other', no: t4(x.receipt_number || ''), req: t4(q.request_number), cn: t4(q.payment_claim_number), at: d(x.create_at || x.created_at), amt: n(q.payment_claim_amount), tot: n(x.pg_payment_total_amount), type: mask(q.payment_tax_type).slice(0, 30), item: mask(q.payment_item).slice(0, 60), via: mask(q.payment_type).slice(0, 40), st: mask(q.request_state).slice(0, 30), pf: d(q.payment_tax_period_from), pt: d(q.payment_tax_period_to) };
  if (o.who === 'other') { o.t4 = t4(tx); o.nm = mask(c.taxpayer_name || c.name).slice(0, 60); } return o;
}
async function wsPays() {
  if (!WSPG) return null; const O = {}, base = new URL(WSPG.url); if (hostKind(page.url()) !== 'ws' || !(DRY ? /\/(payment|claims)\/?$/ : /\/payment\/?$/).test(base.pathname)) return { why: 'no-base' };
  for (const k of ['payment-receipt', 'payment-request']) { const L = [], z = O[k] = { n: 0 };
    for (let n = 1; n <= 10 && !timedOut && Date.now() - T0 < LIMIT - 45e3; n++) { const u = base.origin + base.pathname.replace(/\/(payment|claims)\/?$/, '/' + k) + '?page=' + n, r = await wsGetJ(u, WSPG.h); z.st = r.st; let j = null; try { j = JSON.parse(r.t); } catch { /* */ } const it = r.st === 200 && j ? wsItems(j) || [] : [];
      if (n === 1 && it[0]) { z.keys = Object.keys(it[0]).slice(0, 40); const q = it[0].payment_request; if (q) z.rkeys = Object.keys(q).slice(0, 40); } L.push(...it); const lp = Number(j && j.meta && j.meta.last_page) || 1; if (n === 1) z.pages = lp; if (!it.length || n >= lp) break; }
    z.n = L.length; z.list = L.slice(0, 200).map((x) => wsPayRow(x, WS_RIN)); }
  return O;
}
const WSF = new Map();   // (V5.015) طلبات بيانات المنصة اللي فشلت من غير رد: المسار + كود الشبكة بس
function onReqFail(rq) { try { if (hostKind(rq.url()) !== 'ws' || !/^(xhr|fetch)$/.test(rq.resourceType())) return; const k = rq.method() + ' ' + wsPath(new URL(rq.url()).pathname) + ' ' + String((rq.failure() || {}).errorText || '').replace(/[^\w:.-]/g, '').slice(0, 40); if (WSF.has(k) || WSF.size < 30) WSF.set(k, (WSF.get(k) || 0) + 1); } catch { /* */ } }
async function onResponse(resp) {
  try {
    const rq = resp.request(), u = new URL(rq.url()), kind = hostKind(rq.url()); if (kind === 'other') return;
    const ct = String(resp.headers()['content-type'] || '').split(';')[0];
    const e = { host: kind, m: rq.method(), p: pathShape(u.pathname + (u.search ? '?' + u.search.replace(/'[^']*'/g, "':k'").replace(/[0-9]{4,}/g, '#').slice(0, 80) : '')), st: resp.status(), ct, rt: rq.resourceType(), t: Date.now() - T0 };
    if (/\/sap\/opu\/odata\//i.test(u.pathname) && /json/i.test(ct) && rq.method() === 'GET') {
      try { const j = await resp.json(); const d = j && j.d; const first = d && Array.isArray(d.results) ? d.results[0] : d; e.n = d && Array.isArray(d.results) ? d.results.length : d ? 1 : 0; if (first && typeof first === 'object') e.keys = Object.keys(first).filter((k) => k !== '__metadata').slice(0, 40); if (d && d.__count !== undefined) e.count = Number(d.__count); } catch { /* */ }
    }
    if (kind === 'ws' && /^(xhr|fetch)$/.test(rq.resourceType())) { const k = rq.method() + ' ' + wsPath(u.pathname) + ' ' + resp.status(); if (WSN.has(k) || WSN.size < 60) WSN.set(k, (WSN.get(k) || 0) + 1); }
    if (kind === 'ws' && rq.method() === 'GET' && /json/i.test(ct) && resp.status() < 400) {   // (964) بوابة الممول: ردود JSON ⇒ في الذاكرة للتجميع (الأسماء أسرار) + شكلها
      try { const j = await resp.json(); if (!/\/(boot-services|setting|page)(\/|$)/i.test(u.pathname)) wsSecrets(j); const k = wsPath(u.pathname); wsPageKeep(rq, j); if (!WSJ.has(k) && WSJ.size < 80) WSJ.set(k, { st: resp.status(), j }); const it = wsItems(j); e.n = it ? it.length : 1; } catch { /* */ }
    }
    if (PF && kind === 'pay' && rq.method() === 'POST' && /\/sap\/opu\/odata\//i.test(u.pathname) && resp.status() < 400) {   // (964) ردود FormBundleRules (21 الملء الأولي · 01 التحقق) ⇒ شكل FormData + الرسائل
      try { const t = await resp.text(); const ops = /\$batch$/i.test(u.pathname) ? (G.parseBatchLoose(rq.postData() || '', String(rq.headers()['content-type'] || '')) || []) : [{ url: u.pathname, body: rq.postData() || '' }];
        const rs = /\$batch$/i.test(u.pathname) ? (G.parseBatchResponse(t, resp.headers()['content-type']) || []) : [{ status: resp.status(), body: t }];
        ops.forEach((o, i) => { if (!/FormBundleRules/.test(String(o.url || ''))) return; let rid = ''; try { rid = String((JSON.parse(o.body || '{}').d || {}).RuleID || ''); } catch { /* */ } const r = rs[i]; let d = null; try { d = JSON.parse((r && r.body) || '{}').d || null; } catch { /* */ }
          if (rid && !PFR[rid]) PFR[rid] = { http: r ? r.status : 0, keys: d ? Object.keys(d).filter((k) => k !== '__metadata').slice(0, 20) : [], fd: d && d.FormData ? fdShape(d.FormData) : null, msgs: d && d.MessageData ? msgShape(d.MessageData) : [] }; }); } catch { /* */ }
    }
    if (R.reqs.length < 600) R.reqs.push(e);
  } catch { /* */ }
}

// ===== أدوات الصفحة =====
const waitFor = async (fn, ms) => { const t0 = Date.now(); while (Date.now() - t0 < ms * MS && !timedOut) { const v = await fn().catch(() => null); if (v) return v; await sleep(150); } return null; };
const busy = () => page.evaluate(() => [...document.querySelectorAll('.sapUiLocalBusyIndicator, .sapMBusyIndicator, .sapMBusyDialog')].some((e) => e.offsetWidth || e.offsetHeight)).catch(() => false);
const settle = async (ms = 4000) => { await waitFor(async () => !(await busy()), ms); await sleep(250 * MS); };
const ui5Ready = () => waitFor(() => page.evaluate(() => !!(window.sap && sap.ui && sap.ui.getCore && document.body && document.body.innerText.trim().length > 0)), 30000);
const PW_SELS = ['input#password', 'input[name="password"]', 'input[type="password"]'], USER_SELS = ['input#username', 'input[name="username"]', 'input[autocomplete="username"]', 'input[type="text"]'], SUBMIT_SELS = ['input#kc-login', '#kc-login', 'button#kc-login', 'form [type="submit"]'];
async function vis(sel, root) { try { const l = (root || page).locator(sel); const n = Math.min(await l.count(), 8); for (let i = 0; i < n; i++) if (await l.nth(i).isVisible()) return l.nth(i); } catch { /* */ } return null; }
async function firstVisible(sels, root) { for (const s of sels) { const e = await vis(s, root); if (e) return { el: e, sel: s }; } return null; }
const onApp = () => page.evaluate(() => !!(window.sap && sap.ui)).catch(() => false);
const hashOf = () => page.evaluate(() => location.hash.split('?')[0]).catch(() => '');

// لقطة شاشة للـartifact (خاص) — الخانات متغطية
async function shot(name) {
  if (!SHOTS) return;
  try { fs.mkdirSync(path.join(OUT, 'shots'), { recursive: true }); await page.screenshot({ path: path.join(OUT, 'shots', name.replace(/[^\w.-]+/g, '_').slice(0, 60) + '.jpg'), type: 'jpeg', quality: 50, mask: [page.locator('input, textarea')], maskColor: '#334155', animations: 'disabled', timeout: 15000 }); } catch { /* */ }
}
// بنية الشاشة الحالية — من غير قيم
async function pageMap() {
  const d = await page.evaluate(() => {
    const vis = (e) => !!(e.offsetWidth || e.offsetHeight), txt = (e) => String(e.innerText || e.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 80);
    const uniq = (a) => [...new Set(a.filter(Boolean))];
    const tiles = [...document.querySelectorAll('.sapMGT, .sapMTile, .sapMStdTile, .sapMCustomTile, .sapUshellTile')].filter(vis).map((e) => ({ t: txt(e), id: (e.id || '').replace(/\d+/g, '#').slice(0, 40) })).slice(0, 40);
    const tabs = uniq([...document.querySelectorAll('[role="tab"], .sapMITBFilter, .sapMITBItem')].filter(vis).map(txt)).slice(0, 20);
    const heads = uniq([...document.querySelectorAll('h1, h2, h3, .sapMTitle, .sapMPageTitle, .sapMPageHeader .sapMBarChild, .sapMPanelHdr, .sapUxAPObjectPageHeaderTitleText')].filter(vis).map(txt)).slice(0, 25);
    const tables = [...document.querySelectorAll('table, .sapMList, .sapMListTbl, .sapUiTable')].filter(vis).slice(0, 12).map((t) => ({ id: (t.id || '').replace(/\d+/g, '#').slice(0, 50), cols: uniq([...t.querySelectorAll('th, .sapMColumnHeader, .sapMListTblHeaderCell, .sapUiTableColHdrCnt .sapUiTableCellInner, [role="columnheader"]')].map(txt)).slice(0, 30), rows: t.querySelectorAll('tbody tr, .sapMLIB, .sapUiTableTr').length }));
    const labels = uniq([...document.querySelectorAll('label, .sapMLabel')].filter(vis).map(txt)).slice(0, 80);
    const inputs = [...document.querySelectorAll('input, select, textarea')].filter(vis).slice(0, 80).map((e) => ({ n: (e.name || e.id || '').replace(/\d{3,}/g, '#').slice(0, 50), t: e.type || e.tagName.toLowerCase(), ph: (e.placeholder || '').slice(0, 40), acc: (e.accept || '') || undefined, ro: e.readOnly || undefined }));
    const buttons = uniq([...document.querySelectorAll('button, [role="button"], .sapMBtn')].filter(vis).map((e) => txt(e) || e.getAttribute('aria-label') || e.title || '')).slice(0, 60);
    const links = [...document.querySelectorAll('a[href]')].filter(vis).map((a) => { let p = ''; try { const u = new URL(a.href, location.href); p = u.hostname + u.pathname; } catch (e) { p = ''; } return { t: txt(a), h: p.slice(0, 100) }; }).filter((l) => l.t || l.h).slice(0, 40);
    const selects = [...document.querySelectorAll('.sapMSlt, select')].filter(vis).slice(0, 10).map((s) => ({ id: (s.id || '').replace(/\d+/g, '#').slice(0, 50), t: txt(s) }));
    const uploaders = [...document.querySelectorAll('.sapUiFUp, input[type="file"]')].map((e) => ({ id: (e.id || '').replace(/\d+/g, '#').slice(0, 50), acc: e.accept || '', ft: e.getAttribute('data-sap-ui-fileType') || '' })).slice(0, 10);
    const dialogs = [...document.querySelectorAll('[role="dialog"], .sapMDialog')].filter(vis).map((e) => ({ title: txt(e.querySelector('.sapMTitle, header') || e).slice(0, 60), buttons: uniq([...e.querySelectorAll('button, .sapMBtn')].map(txt)).slice(0, 8) }));
    return { title: (document.title || '').slice(0, 60), heads, tiles, tabs, tables, labels, inputs, buttons, links, selects, uploaders, dialogs, text_len: (document.body.innerText || '').length };
  }).catch(() => null);
  if (!d) return null;
  const mk = (x) => (typeof x === 'string' ? mask(x) : x);
  d.heads = d.heads.map(mk); d.tiles = d.tiles.map((t) => ({ ...t, t: mk(t.t) })); d.tabs = d.tabs.map(mk); d.labels = d.labels.map(mk); d.buttons = d.buttons.map(mk); d.selects = d.selects.map((s) => ({ ...s, t: mk(s.t) }));
  d.links = d.links.map((l) => ({ t: mk(l.t), h: pathShape(l.h) })); d.tables = d.tables.map((t) => ({ ...t, cols: t.cols.map(mk) })); d.inputs = d.inputs.map((i) => ({ ...i, ph: mk(i.ph) })); d.dialogs = d.dialogs.map((g) => ({ title: mk(g.title), buttons: g.buttons.map(mk) }));
  d.danger_buttons = d.buttons.filter((b) => DANGER.test(b)); d.buttons = d.buttons.filter((b) => !DANGER.test(b));
  return d;
}
// manifest كل Component: الراوتر + dataSources (مسارات الخدمات)
async function manifests() {
  return page.evaluate(() => {
    try {
      const C = sap.ui.core.Component, reg = C && C.registry && C.registry.all ? C.registry.all() : {}; const out = [];
      for (const id of Object.keys(reg)) { const c = reg[id]; try { const app = c.getManifestEntry('sap.app') || {}, u5 = c.getManifestEntry('sap.ui5') || {}; const rt = u5.routing || {}; out.push({ id: String(app.id || id).slice(0, 60), title: String(app.title || '').slice(0, 60), ds: Object.entries(app.dataSources || {}).map(([k, v]) => ({ k: k.slice(0, 40), uri: String((v && v.uri) || '').slice(0, 120), type: String((v && v.type) || '') })).slice(0, 20), routes: (Array.isArray(rt.routes) ? rt.routes : Object.values(rt.routes || {})).map((r) => ({ n: String(r.name || '').slice(0, 40), p: String(r.pattern == null ? '' : r.pattern).slice(0, 60), t: [].concat(r.target || []).map(String).join(',').slice(0, 60) })).slice(0, 60), targets: Object.keys(rt.targets || {}).slice(0, 60) }); } catch (e) { out.push({ id: String(id).slice(0, 60), err: 1 }); } }
      return out;
    } catch (e) { return []; }
  }).catch(() => []);
}
// GET من جوه الصفحة (بيعدّي على الحارس) — نص بس
const pageGet = (u, accept) => page.evaluate(async ([u, a]) => { const ac = new AbortController(), tm = setTimeout(() => ac.abort(), 20000); try { const r = await fetch(u, { headers: { Accept: a }, credentials: 'same-origin', signal: ac.signal }); return { st: r.status, t: (await r.text()).slice(0, 3000000), ct: r.headers.get('content-type') || '' }; } catch (e) { return { st: 0, t: '' }; } finally { clearTimeout(tm); } }, [u, accept || 'application/json']).catch(() => ({ st: 0, t: '' }));
// (V4.984) PDF من جوه الصفحة ⇒ base64 (GET بس · الحجم الأقصى 3MB)
const pageGetPdf = (u) => page.evaluate(async (u) => { const ac = new AbortController(), tm = setTimeout(() => ac.abort(), 30000); try { const r = await fetch(u, { headers: { Accept: 'application/pdf' }, credentials: 'same-origin', signal: ac.signal }); const a = new Uint8Array(await r.arrayBuffer()); const is = a[0] === 0x25 && a[1] === 0x50 && a[2] === 0x44 && a[3] === 0x46; if (r.status !== 200 || !is || a.length > 3000000) return { st: r.status, len: a.length, is, t: r.status >= 400 ? new TextDecoder().decode(a.subarray(0, 3000)) : undefined }; let s = ''; for (let i = 0; i < a.length; i += 0x8000) s += String.fromCharCode.apply(null, a.subarray(i, i + 0x8000)); return { st: 200, is, len: a.length, b64: btoa(s) }; } catch { return { st: 0 }; } finally { clearTimeout(tm); } }, u).catch(() => ({ st: 0 }));
// (903) الـPDF الرسمي بمحاولات: خطأ الموقع بيتقري — كود SAP «UNSUPPORTED_FORM_TYPE» (بيحصل لكل نماذج U001 الشهرية — إثبات المهمة 126) ⇒ 'unsupported' من غير إعادة · 5xx/شبكة ⇒ محاولتين كمان · غير كده الكود بيتسجّل
async function filedPdfTry(u) {
  let g, net = 0; for (let i = 0; i < 3 && !timedOut; i++) { if (i) await sleep([0, 2500, 6000][i] * MS); g = await pageGetPdf(u); if (g.b64 || !(g.st === 0 || g.st >= 500)) return g; if (g.st === 0 && ++net > 1) break;   // الموقع ما ردّش (30 ث للمحاولة) ⇒ إعادة واحدة بس، ملف واحد ما ياكلش وقت الباقي
    if (/UNSUPPORTED_FORM_TYPE/i.test(g.t || '')) return { ...g, why: 'unsupported', code: 'UNSUPPORTED_FORM_TYPE' }; }
  const m = /<code>([\w/.-]{3,40})<\/code>|"code"\s*:\s*"([\w/.-]{3,40})"/.exec((g && g.t) || ''); return { ...(g || { st: 0 }), why: g ? (g.st ? 'http-' + g.st : 'net') : 'time', code: m ? m[1] || m[2] : undefined };
}
// (963) اسم المنشأة من Accounts ⇒ سر (بيتشال من كل المخرجات — كان بيظهر في عناوين صفحة «ملف التعريف»)
const nameSecrets = (a) => { if (!a || typeof a !== 'object') return; for (const k of ['FullName', 'Name1', 'Name2', 'Name3', 'Name4', 'GroupName1', 'GroupName2']) { const v = String(a[k] || '').trim(); if (v.length >= 5) { addSecret(v); const w = v.split(/\s+/); for (let i = 0; i + 1 < w.length; i++) { const b = w[i] + ' ' + w[i + 1]; if (b.length >= 7) addSecret(b); } } } };   // + كل كلمتين ورا بعض (العنوان أحياناً بيتقص)
// كتالوج خدمة OData: $metadata ⇒ EntitySets/FunctionImports ⇒ $top=1 لكل كيان (أسماء الخصائص + العدد بس)
async function catalog(P, uri) {
  const base = String(uri || '').replace(/\/+$/, ''); if (!/^\/sap\/opu\/odata\//i.test(base)) return;
  const name = base.split('/').pop(); if (P.services[name]) return; const S = P.services[name] = { uri: base, t: Date.now() - T0 };
  const md = await pageGet(base + '/$metadata', 'application/xml'); S.meta_st = md.st; if (md.st !== 200) return;
  S.sets = G.entitySets(md.t); S.fi = G.functionImportMethods(md.t); S.fi_n = G.functionImports(md.t).length;
  S.set_info = {}; let bad = 0;
  // (963) 4 طلبات في نفس الوقت بدل واحد ورا واحد (61 كيان في ERP_FMCA_MC_SRV كانت ~40 ث) — نفس الحدود: 6 أخطاء ورا بعض ⇒ الباقي skipped
  const one = async (es) => {
    if (timedOut || bad >= 6 || Date.now() - T0 > LIMIT - 60e3) { S.set_info[es] = 'skipped'; return; }
    const r = await pageGet(base + '/' + es + '?$top=1&$inlinecount=allpages&$format=json');
    if (r.st !== 200) { S.set_info[es] = 'http-' + r.st; if (r.st === 0 || r.st >= 500) bad++; return; }
    bad = 0; try { const d = JSON.parse(r.t).d, first = d && Array.isArray(d.results) ? d.results[0] : d; if (es === 'Accounts') nameSecrets(first); S.set_info[es] = { n: d && d.__count !== undefined ? Number(d.__count) : d && Array.isArray(d.results) ? d.results.length : 1, keys: first && typeof first === 'object' ? Object.keys(first).filter((k) => k !== '__metadata').slice(0, 40) : [] }; } catch { S.set_info[es] = 'not-json'; }
  };
  const q = S.sets.slice(0, MAX_SETS); await Promise.all([0, 1, 2, 3].map(async () => { while (q.length) await one(q.shift()); }));
}

// ===== الدخول (Keycloak — زي vat_return.mjs بس مختصر) =====
async function login(user, pw, L) {
  const pwF = await firstVisible(PW_SELS); if (!pwF) return false;
  const uF = await firstVisible(USER_SELS); if (!uF) throw new Error('no-username-field');
  L.form = await page.evaluate(() => { const f = (document.querySelector('input[type=password]') || {}).form; return f ? { id: f.id || '', names: [...f.querySelectorAll('input, button')].map((x) => (x.name || x.id || x.type || '').slice(0, 30)).filter(Boolean).slice(0, 12) } : null; }).catch(() => null);
  await uF.el.fill(String(user)); await pwF.el.fill(String(pw));
  const sb = await firstVisible(SUBMIT_SELS);
  const nav = page.waitForURL((u) => hostKind(u.toString()) !== 'auth', { timeout: 45000 }).catch(() => null);
  if (sb) await sb.el.click({ timeout: 8000 }); else await pwF.el.press('Enter');
  // (962) رسالة رفض من Keycloak بتوقف الانتظار بدري (كانت بتستنى 45 ث على تحويل مش هيحصل)
  await Promise.race([nav, waitFor(async () => (await firstVisible(['#input-error', '.kc-feedback-text', '[role="alert"]', '#kc-otp-login-form'])) ? 'err' : null, 45000)]);
  await waitFor(async () => hostKind(page.url()) !== 'auth' && !/^\/sap\/saml2\//.test(new URL(page.url()).pathname) && !(await firstVisible(PW_SELS)), 15000);
  if (await firstVisible(PW_SELS)) { L.msg = mask(await page.evaluate(() => { const e = [...document.querySelectorAll('#input-error, .kc-feedback-text, [role="alert"]')].find((x) => x.offsetWidth || x.offsetHeight); return e ? e.innerText.slice(0, 120) : ''; }).catch(() => '')); L.st = /كلمة|password|غير صحيح|invalid/i.test(L.msg) ? 'login_failed' : 'login_action'; L.fields = (await page.evaluate(() => [...document.querySelectorAll('input')].map((x) => x.name || x.id || x.type).slice(0, 10)).catch(() => [])); return false; }
  L.st = 'ok'; return true;
}

// ===== استكشاف بوابة (الموقع أو المرتبات) =====
async function explorePortal(key, url, cred) {
  const P = R.portals[key] = { url: url.replace(/#.*$/, ''), t0: Date.now() - T0, pages: [], services: {}, manifests: [], login: {}, tm: {} };
  // (963) توقيت كل مرحلة (P.tm بالمللي) — «الدخول 116 ث» في المهمة 66 كان في الحقيقة زمن موقع الإقرارات كله (دخول + 8 شاشات + كتالوج 9 خدمات)
  let tq = Date.now(); const lap = (k) => { const n = Date.now(); P.tm[k] = (P.tm[k] || 0) + (n - tq); tq = n; }; const tStart = Date.now();
  const r = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 }).catch((e) => { P.goto_err = safeErr(e); return null; });
  P.http = r ? r.status() : 0;
  const first = await waitFor(async () => (await firstVisible(PW_SELS)) ? 'pw' : (hostKind(page.url()) !== 'auth' && !/^\/sap\/saml2\//.test(new URL(page.url()).pathname) && (await onApp())) ? 'app' : null, 30000);
  P.first = first || 'none'; P.at_host = hostKind(page.url()); lap('open');
  if (first === 'pw') {
    P.sso = 'not-carried'; P.login.asks = (await page.evaluate(() => [...document.querySelectorAll('input')].filter((x) => x.offsetWidth || x.offsetHeight).map((x) => x.name || x.id || x.type).slice(0, 10)).catch(() => []));
    P.login.realm = (() => { try { return (new URL(page.url()).pathname.match(/\/realms\/([^/]+)/) || [])[1] || ''; } catch { return ''; } })();
    if (!cred) { P.login.st = 'skipped'; log(key + ': login page shown, no credentials ⇒ stop'); return P; }
    log(key + ': login page (realm=' + P.login.realm + ') ⇒ login once');
    if (!(await login(cred.user, cred.pw, P.login))) { log(key + ': ' + P.login.st); return P; }
    lap('login');
  } else if (first === 'app') { P.sso = key === 'site' ? 'n/a' : 'carried'; P.login.st = 'sso'; } else { P.login.st = 'unknown'; P.diag = await pageMap(); log(key + ': neither login nor app'); return P; }
  if (!(await ui5Ready())) {   // (903) الواجهة ما كملتش تحميل (مهمة 144: المرتبات اتسابت من غير قراءة) ⇒ إعادة تحميل مرة · لسه واقفة ⇒ القراءة العميقة لوحدها (GET من نفس الجلسة، مش محتاجة الواجهة)
    P.ui5_retry = true; await page.reload({ waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => {});
    if (!(await ui5Ready())) { P.ui5 = false; P.diag = await pageMap(); if (DEEP && !timedOut && !(await firstVisible(PW_SELS))) { await deepRead(P, key, url).catch((e) => { R.errors.push(key + ':deep:' + safeErr(e)); }); lap('deep'); } return P; }
  } P.ui5 = true;
  await settle(8000); lap('ui5'); P.login.ms = Date.now() - tStart;   // من فتح الرابط لحد ما التطبيق جاهز (تحويلات Keycloak + SAML + تحميل UI5)
  P.manifests = await manifests();
  const home = await pageMap(); P.pages.push({ via: 'start', hash: mask(await hashOf()), ...home }); await shot(key + '-home');
  const homeHash = await hashOf(); lap('home');
  // 1) كل كارت في الرئيسية (غير الخطر) ⇒ صفحة ⇒ تبويباتها ⇒ رجوع
  //  (963) الكارت بيتحدد بنصه كامل (من غير الأرقام) مش أول كلمة — «تقديم المستندات المطلوبة» كان بيفتح «التزامات التقديم» (66) ·
  //  كروت المؤشرات (جنيه/موظف/عن السنة الحالية — المرتبات) بتتسجّل من غير ضغط (ما بتنقلش — كانت 6×10 ث انتظار) · الرجوع للرئيسية بس لو الـhash اتغيّر
  const tiles = (home && home.tiles ? home.tiles : []).filter((t) => t.t && !TILE_SKIP.test(t.t)).slice(0, MAX_PAGES);
  const norm = (x) => String(x || '').replace(/[#0-9٠-٩]+/g, ' ').replace(/<name>/g, ' ').replace(/\s+/g, ' ').trim();
  for (let i = 0; i < tiles.length && !timedOut; i++) {
    const T = tiles[i];
    if (KPI_TILE.test(T.t)) { P.pages.push({ via: 'kpi', tile: T.t }); continue; }
    try {
      const want = norm(T.t);
      const hit = await page.evaluate(([w, i]) => { const N = (x) => String(x || '').replace(/[0-9٠-٩]+/g, ' ').replace(/\s+/g, ' ').trim(); const L = [...document.querySelectorAll('.sapMGT, .sapMTile, .sapMStdTile, .sapMCustomTile, .sapUshellTile')].filter((e) => e.offsetWidth || e.offsetHeight);
        document.querySelectorAll('[data-xt]').forEach((e) => e.removeAttribute('data-xt')); const e = L.find((x) => N(x.innerText) === w) || L.find((x) => w && N(x.innerText).startsWith(w.split(' ').slice(0, 3).join(' '))); if (!e) return false; e.setAttribute('data-xt', String(i)); return true; }, [want.replace(/ ?<name> ?/g, ' ').trim(), i]).catch(() => false);
      const el = page.locator('[data-xt="' + i + '"]').first();
      if (!hit || !(await el.isVisible().catch(() => false))) { P.pages.push({ via: 'tile', tile: T.t, err: 'not-visible' }); continue; }
      const h0 = await hashOf(); await el.click({ timeout: 8000 }).catch(() => {});
      const moved = await waitFor(async () => (await hashOf()) !== h0 || (await page.locator('[role="dialog"], .sapMDialog').first().isVisible().catch(() => false)), 4000);
      if (!moved) { P.pages.push({ via: 'tile', tile: T.t, hash: mask(await hashOf()), same: true }); continue; }   // ما نقلش ⇒ نفس الرئيسية (اتسجلت خلاص)
      await settle(8000);
      const m = await pageMap(); const pg = { via: 'tile', tile: T.t, hash: mask(await hashOf()), ...m }; P.pages.push(pg); await shot(key + '-' + (pg.hash || 'tile' + i));
      if (m && m.dialogs && m.dialogs.length) { await page.keyboard.press('Escape').catch(() => {}); const cb = page.locator('[role="dialog"] button, .sapMDialog button').filter({ hasText: /^(إلغاء|إغلاق|اغلاق|Cancel|Close)$/ }).first(); if (await cb.isVisible().catch(() => false)) await cb.click({ timeout: 3000 }).catch(() => {}); await settle(2000); }
      // تبويبات الصفحة (قراءة) — الفلتر الأول اتعرض خلاص
      for (const tb of (m && m.tabs ? m.tabs : []).slice(1, 8)) {
        if (DANGER.test(tb)) continue; const te = page.locator('[role="tab"], .sapMITBFilter, .sapMITBItem').filter({ hasText: tb.replace(/#/g, '') }).first();
        if (!(await te.isVisible().catch(() => false))) continue; await te.click({ timeout: 5000 }).catch(() => {}); await settle(5000);
        const tm = await pageMap(); P.pages.push({ via: 'tab', parent: pg.hash, tab: tb, hash: mask(await hashOf()), tables: tm && tm.tables, labels: tm && tm.labels, inputs: tm && tm.inputs, buttons: tm && tm.buttons, danger_buttons: tm && tm.danger_buttons, uploaders: tm && tm.uploaders, links: tm && tm.links }); await shot(key + '-' + (pg.hash || 'tile' + i) + '-' + tb);
      }
      // (اختياري) أول صف في أول جدول ⇒ نافذة/تفاصيل ⇒ تسجيل ⇒ إغلاق
      if (DO_ROWS && m && m.tables && m.tables.some((t) => t.rows)) {
        const row = page.locator('tbody tr, .sapMLIB').first(); if (await row.isVisible().catch(() => false)) { const h1 = await hashOf(); await row.click({ timeout: 5000 }).catch(() => {}); await settle(6000); const rm = await pageMap(); P.pages.push({ via: 'row', parent: pg.hash, hash: mask(await hashOf()), dialogs: rm && rm.dialogs, heads: rm && rm.heads, labels: rm && rm.labels, inputs: rm && rm.inputs, tabs: rm && rm.tabs, danger_buttons: rm && rm.danger_buttons, buttons: rm && rm.buttons }); await shot(key + '-' + (pg.hash || 'tile' + i) + '-row');
          const cb = page.locator('[role="dialog"] button, .sapMDialog button').filter({ hasText: /^(إلغاء|إغلاق|اغلاق|Cancel|Close|لا|No)$/ }).first(); if (await cb.isVisible().catch(() => false)) await cb.click({ timeout: 3000 }).catch(() => {}); else await page.keyboard.press('Escape').catch(() => {});
          await settle(2000); if ((await hashOf()) !== h1) { await page.evaluate((h) => { location.hash = h; }, h1).catch(() => {}); await settle(4000); } }
      }
    } catch (e) { P.pages.push({ via: 'tile', tile: T.t, err: safeErr(e) }); }
    // رجوع للرئيسية
    await page.evaluate((h) => { location.hash = h || '#/home'; }, homeHash).catch(() => {});
    if (!(await waitFor(() => page.locator('.sapMGT, .sapMTile, .sapMStdTile, .sapMCustomTile').first().isVisible(), 6000))) { await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => {}); await ui5Ready(); await settle(8000); } else await settle(3000);
  }
  lap('tiles');
  // 2) مسارات الراوتر من غير معاملات (اللي ما اتزارتش بالكروت) — بالـhash
  const seen = new Set(P.pages.map((p) => p.hash)); const routes = [...new Set(P.manifests.flatMap((m) => (m.routes || []).map((r) => r.p)))].filter((p) => p && !/[{:*]/.test(p)).slice(0, MAX_PAGES);
  for (const rp of routes) {
    if (timedOut || Date.now() - T0 > LIMIT - 90e3) break; const h = '#/' + rp.replace(/^\/+/, ''); if (seen.has(mask(h))) continue;
    try { await page.evaluate((x) => { location.hash = x; }, h); await settle(6000); const m = await pageMap(); P.pages.push({ via: 'hash', hash: mask(await hashOf()), route: rp, ...m }); seen.add(mask(h)); await shot(key + '-route-' + rp); } catch (e) { P.pages.push({ via: 'hash', route: rp, err: safeErr(e) }); }
  }
  await page.evaluate((h) => { location.hash = h || '#/home'; }, homeHash).catch(() => {}); await settle(3000); lap('routes');
  // (963) 2.5) القراءة العميقة (deep=1)
  if (DEEP && !timedOut) { await deepRead(P, key, url).catch((e) => { R.errors.push(key + ':deep:' + safeErr(e)); }); lap('deep'); }
  if (key === 'pay' && PF && !timedOut) { await payFormCapture(P, homeHash).catch((e) => { R.errors.push('pay:payform:' + safeErr(e)); (P.payform = P.payform || {}).err = safeErr(e); }); if (P.payform) { P.payform.rules = PFR; P.payform.would_save = PFW.slice(0, 10); } lap('payform'); }
  if (!CATALOG) { P.ms = Date.now() - T0 - P.t0; return P; }
  // 3) كتالوج الخدمات: dataSources من manifest + أي خدمة ظهرت في النداءات
  const svc = new Set(P.manifests.flatMap((m) => (m.ds || []).filter((d) => /odata/i.test(d.type || 'OData')).map((d) => d.uri)));
  for (const e of R.reqs) { const mm = /^(\/sap\/opu\/odata\/[^/]+\/[^/?]+)/i.exec(e.p); if (mm && e.host === key) svc.add(mm[1]); }
  for (const u of svc) { if (timedOut || Date.now() - T0 > LIMIT - 60e3) break; await catalog(P, u).catch((e) => { R.errors.push(key + ':catalog:' + safeErr(e)); }); }
  lap('catalog'); P.ms = Date.now() - T0 - P.t0;
  return P;
}
async function logoff(key, url) {
  const L = R.portals[key] && (R.portals[key].logout = {}); if (!L) return; let origin = ''; try { origin = new URL(url).origin; } catch { return; }
  try { await page.goto(origin + '/sap/public/bc/icf/logoff', { waitUntil: 'domcontentloaded', timeout: 20000 }); L.ui = 'logoff-url'; } catch (e) { L.err = safeErr(e); }
  try { const r = await ctx.request.get(origin + '/sap/opu/odata/sap/ERP_FMCA_MC_SRV/$metadata', { maxRedirects: 0, failOnStatusCode: false, timeout: 15000 }); L.http = r.status(); await r.dispose(); L.verified = [401, 403, 302, 303, 307].includes(L.http) ? 'yes' : L.http === 200 ? 'no' : 'unknown'; } catch { L.verified = 'unknown'; }
  log(key + ' logout verified=' + L.verified);
}

// ===== (963) المرحلة 2: القراءة العميقة (deep=1) — GET بس عن طريق الصفحة (بيعدّي على الحارس) =====
//  بيقرا نفس اللي الواجهة بتعرضه: الالتزامات (المفتوحة + الكل) · النماذج · التنبيهات · حسابات التعاقد + أرصدتها · رصيد الحساب · المدفوعات · المراسلات ·
//  إشعارات TRM · إقرارات الاشتراك · مؤشرات المرتبات (KPISet) + إعادة نداءات الواجهة نفسها اللي اتسجلت وهي بتفتح الشاشات (CAP).
//  لكل مجموعة: الحالة · العدد · الأعمدة · عينة صفين متخفية (الأسماء/العناوين/الأرقام التعريفية ⇒ <x> · أي رقم ≥4 خانات ⇒ ##) — والتجميعات المفيدة للبرنامج.
const PII_KEY = /name|first|last|middle|street|city|house|postal|address|mail|phone|mobile|fax|bank|iban|swift|card|^tin|tin$|national|passport|user|partner|payee|payer|^AccountID$|ContractAccountID|FormBundleID|DocumentID|^ID$|AlertID|Correspondence(ID|Id)$|Number$|No$|Ref|Registration|Signature|Agent/i;
const cairoToday = () => new Date(Date.now() + 2 * 3600e3).toISOString().slice(0, 10);
// تاريخ OData (/Date(ms)/) أو YYYYMMDD أو YYYY/MM/DD أو ISO ⇒ YYYY-MM-DD (التواريخ مش سرية)
export function odDate(v) {
  if (v == null || v === '') return '';
  const s = String(v); let m = /^\/Date\((-?\d+)(?:[+-]\d+)?\)\/$/.exec(s); if (m) { const d = new Date(Number(m[1])); return isNaN(d) ? '' : d.toISOString().slice(0, 10); }
  m = /^(\d{4})[-/.]?(\d{2})[-/.]?(\d{2})(T.*)?$/.exec(s); if (m && +m[2] >= 1 && +m[2] <= 12 && +m[3] >= 1 && +m[3] <= 31) return m[1] + '-' + m[2] + '-' + m[3];
  return '';
}
const isNumLike = (v) => typeof v === 'number' || (typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v.trim()) && v.trim().length <= 18);
const safeCode = (v) => { const s = String(v == null ? '' : v); return /^[A-Za-z0-9_]{1,8}$/.test(s) ? s : mask(s).slice(0, 20); };   // كود نوع/فترة/حالة (VTF1 · 1126 · DRAFT)
function redactVal(k, v) {
  if (v && typeof v === 'object') return v.__deferred ? undefined : Array.isArray(v.results) ? '[' + v.results.length + ']' : '{…}';
  if (v == null || v === '') return v;
  if (PII_KEY.test(k)) return '<x>';
  const d = odDate(v); if (d) return d;
  if (/^(PeriodID|FormBundleTypeID|RevenueType|StatusID|Priority|CorrespondenceTypeID|Currency|CurrencyID|Year|FiscalYear|Gjahr)$/i.test(k)) return safeCode(v);
  return mask(String(v)).slice(0, 60);
}
export const redactRow = (r) => { const o = {}; for (const [k, v] of Object.entries(r || {})) { if (k === '__metadata') continue; const x = redactVal(k, v); if (x !== undefined) o[k] = x; } return o; };
const colsOf = (rows) => [...new Set(rows.slice(0, 5).flatMap((r) => Object.keys(r || {}).filter((k) => k !== '__metadata' && !(r[k] && r[k].__deferred))))].slice(0, 50);
const pick = (o, keys) => { for (const k of keys) if (o && o[k] != null && o[k] !== '') return o[k]; return ''; };
const cnt = (rows, f) => { const o = {}; for (const r of rows) { const k = String(f(r) || '—').slice(0, 40); o[k] = (o[k] || 0) + 1; } return o; };
const perLabel = (t) => { const x = String(t || '').trim(); return /^[\p{L}\s]{0,20}(19|20)\d{2}$/u.test(x) ? x : mask(x).slice(0, 30); };   // «نوفمبر 2026» (السنة مش سر)
const sortPid = (p) => { const s = String(p || ''); return /^\d{4}$/.test(s) ? s.slice(2) + s.slice(0, 2) : s; };   // MMYY ⇒ YYMM للترتيب
// التجميعات
export function aggObligations(all, open, today = cairoToday()) {
  const isOpen = (o) => !o.FormBundleSubmitted && !o.ClearingReason;
  const rows = all && all.length ? all : open || []; const O = all && all.length ? rows.filter(isOpen) : rows;
  const by = {};
  for (const o of rows) { const k = safeCode(o.FormBundleTypeID || '?'); const b = by[k] = by[k] || { d: mask(o.FormBundleTypeDescription || '').slice(0, 60), rev: safeCode(o.RevenueType || ''), open: 0, done: 0, overdue: 0, next_due: '' };
    const due = odDate(o.DueDate); if (isOpen(o) || !(all && all.length)) { b.open++; if (due && due < today) b.overdue++; else if (due && (!b.next_due || due < b.next_due)) b.next_due = due; } else b.done++; }
  const list = O.map((o) => { const P = o.Period || {}, due = odDate(o.DueDate); return { form: safeCode(o.FormBundleTypeID), desc: mask(o.FormBundleTypeDescription || '').slice(0, 60), rev: mask(o.RevenueTypeDescription || '').slice(0, 40), period: safeCode(o.PeriodID), label: perLabel(P.Description), from: odDate(P.StartDate), to: odDate(P.EndDate), due, recv: odDate(o.ReceiptDate), overdue: !!(due && due < today) }; })
    .sort((a, b) => (a.due || '9').localeCompare(b.due || '9'));
  return { src: all && all.length ? 'all' : 'open', total: rows.length, open: O.length, overdue: list.filter((x) => x.overdue).length, next_due: (list.find((x) => !x.overdue && x.due) || {}).due || '', today, by_form: by, list: list.slice(0, 60) };
}
export function aggForms(rows) {
  const by = {}; for (const f of rows) { const t = safeCode(f.FormBundleTypeID || '?'), s = safeCode(f.StatusID || '?'); by[t] = by[t] || {}; by[t][s] = (by[t][s] || 0) + 1; }
  const list = rows.map((f) => ({ type: safeCode(f.FormBundleTypeID), period: safeCode(f.PeriodID), status: safeCode(f.StatusID), text: mask(f.StatusText || '').slice(0, 30), recv: odDate(f.ReceiptDate), ...(f.FormBundleID ? { k: createHash('md5').update(String(f.FormBundleID)).digest('hex').slice(0, 12) } : {}) /* (904) بصمة رقم النموذج */ })).sort((a, b) => sortPid(b.period).localeCompare(sortPid(a.period)));
  return { n: rows.length, by_type: by, list: list.slice(0, 120) };
}
// (903) لقطة الموقع للتقويم الضريبي: كل نماذج الإقرارات وحالاتها + الالتزامات المفتوحة — بتتبعت لـtax_site_put بمفتاح الخدمة (أرقام النماذج برّه التقرير والسجل) · full=false ⇒ القايمة ناقصة فغياب فترة ما يثبتش حاجة
const TX_T = /^(VTF1|VATS|U001|PYM1|PY04|UA01|PYA6)$/, setFull = (r) => !!r && r.st === 200 && !r.why && typeof r.n === 'number' && !r.more && !(r.count > r.n);
export function siteSnap(forms, all, open, S = {}, at = null) {   // forms/obl = null ⇒ القايمة دي ما اتقرتش (التانية بتتسجّل لوحدها) · at = قبل أول طلب
  const got = (r) => !!r && r.st === 200 && !r.why, okF = got(S.forms), okO = got(S.obl_all) || got(S.obl_open); if (!okF && !okO) return null;
  const c = (v) => String(v == null ? '' : v).trim().toUpperCase(), F = (forms || []).filter((f) => TX_T.test(c(f.FormBundleTypeID))).map((f) => [c(f.FormBundleTypeID), c(f.PeriodID), c(f.StatusID).slice(0, 30), String(f.StatusText || '').slice(0, 60), odDate(f.ReceiptDate) || null, String(f.FormBundleID || '')]);
  const useAll = !!(all && all.length), O = (useAll ? all.filter((o) => !o.FormBundleSubmitted && !o.ClearingReason) : open || []).filter((o) => TX_T.test(c(o.FormBundleTypeID))).map((o) => [c(o.FormBundleTypeID), c(o.PeriodID), odDate(o.DueDate) || null]);
  return { at, forms: okF ? F.slice(0, 1000) : null, ffull: setFull(S.forms) && F.length <= 1000, obl: okO ? O.slice(0, 500) : null, ofull: setFull(useAll ? S.obl_all : S.obl_open) && O.length <= 500, oall: useAll };   // oall = القايمة الكاملة رجّعت صفوف ⇒ لو مفيش مفتوح يبقى كله متقدّم/متقفّل (ClearingReason) فعلاً
}
// (V4.975) شكل إقرار مقدَّم (لحفظ الإقرارات السابقة وجدول السنة): أسماء الخانات + الأرقام الإجمالية بس من الجزء الرئيسي — سطور العاملين: العدد وأسماء الأعمدة من غير أي قيمة
export function filedShape(fd) {
  const up = (o) => { const r = {}; for (const [k, v] of Object.entries(o || {})) r[k.toUpperCase()] = v; return r; }, parts = {};
  for (const x of (Array.isArray(fd) ? fd : []).slice(0, 5000)) { const it = up(x), g = safeCode(it.FORMID || '?') + (it.TABLEFORM ? '/' + safeCode(it.TABLEFORM) : ''), P = parts[g] = parts[g] || { rows: 0, f: {} }; P.rows++; if (P.rows > 1 && it.TABLEFORM) continue;
    for (const d0 of (Array.isArray(it.DATA) ? it.DATA : []).slice(0, 200)) { const d = up(d0), k = String(d.FIELDNAME || '').slice(0, 30), v = d.FIELDVALUE; if (!/^[\w.-]+$/.test(k)) continue;
      P.f[k] = v == null || String(v).trim() === '' ? 'empty' : !it.TABLEFORM && isNumLike(v) && Math.abs(Number(v)) < 1e9 && !PII_KEY.test(k) && !/NID|PID|TEL|SIGN/i.test(k) ? Number(v) : isNumLike(v) ? 'num' : 'txt'; } }
  return parts;
}
// (V4.978) كل الإقرارات المقدَّمة بأرقامها الإجمالية: الموقع نفسه بيقرا الإقرار المحفوظ بـGetFormData (مهمة 103) — المعاملات من $metadata · GET بس
export function fiParams(xml, name) { const m = new RegExp('<(?:\\w+:)?FunctionImport\\b[^>]*\\bName="' + name + '"[^>]*?(?:/>|>([\\s\\S]*?)</(?:\\w+:)?FunctionImport>)').exec(String(xml || '')); const out = []; if (!m || !m[1]) return out; const re = /<(?:\w+:)?Parameter\b([^>]*)>/g; let x; while ((x = re.exec(m[1])) && out.length < 20) { const n = /\bName="(\w{1,40})"/.exec(x[1]), t = /\bType="([\w.]{1,40})"/.exec(x[1]); if (n) out.push([n[1], t ? t[1] : '']); } return out; }
export function fiArg(n, f, acct) {
  const s = n.toLowerCase().replace(/_/g, '');
  return /contractaccount/.test(s) ? f.ContractAccount : /contractobject/.test(s) ? f.ContractObject : /formbundletype|formtype/.test(s) ? f.FormBundleTypeID : /formbundle(id|no|num)|fbnum|formno|formid|bundle/.test(s) ? f.FormBundleID : /period/.test(s) ? f.PeriodID : /revenue/.test(s) ? f.RevenueType : /process/.test(s) ? f.FormProcess : /status/.test(s) ? f.StatusID : /account|partner/.test(s) ? acct : '';
}
export function findFD(t) {   // رد بأي شكل ⇒ مصفوفة أجزاء النموذج أو null
  let d; try { d = JSON.parse(t).d; } catch { return null; } if (!d) return null;
  const up = (o) => Object.fromEntries(Object.entries(o || {}).map(([k, v]) => [k.toUpperCase(), v]));
  const walk = (v, dep) => { if (!v || dep > 4) return null;
    if (Array.isArray(v)) { if (!v.length || typeof v[0] !== 'object') return null; const u = up(v[0]); if (Array.isArray(u.DATA)) return v; if (u.FIELDNAME !== undefined && u.FIELDVALUE !== undefined) { const by = {}; for (const r of v.slice(0, 5000)) { const q = up(r), k = (q.FORMID || '') + '|' + (q.TABLEFORM || '') + '|' + (q.TABLEFORM ? q.ROWNO || q.LINENO || '' : ''); (by[k] = by[k] || { FormId: q.FORMID || '', TableForm: q.TABLEFORM || '', Data: [] }).Data.push({ FieldName: q.FIELDNAME, FieldValue: q.FIELDVALUE }); } return Object.values(by); } for (const r of v.slice(0, 5)) { const w = walk(r, dep + 1); if (w) return w; } return null; }
    if (typeof v === 'string') { if (/^\s*[[{]/.test(v)) { try { return walk(JSON.parse(v), dep + 1); } catch { return null; } } return null; }
    if (typeof v === 'object') for (const [k, x] of Object.entries(v)) { if (k === '__metadata') continue; const w = walk(x, dep + 1); if (w) return w; } return null; };
  return walk(d, 0);
}
export function filedMain(fd, type) {   // الأرقام الإجمالية بس (من غير جداول العاملين ولا أرقام التسجيل)
  const parts = filedShape(fd), out = {}; for (const [g, P] of Object.entries(parts)) { if (g.includes('/') || (g !== '?' && g !== type && parts[type])) continue; for (const [k, v] of Object.entries(P.f)) if (typeof v === 'number' && !/INS_NUM|REGNUM|CODE|PHONE|DATE|PERIOD|YEAR|_TYPE/i.test(k) && Object.keys(out).length < 45) out[k] = v; } return out;
}
// (V4.979 · مهمة 109) GetFormData معاملاته FormNo/FormID/FormBundleID/TableForm والتخمين رجّع 400 ⇒ نفتح إقرار مقدَّم من «النماذج» في الموقع نفسه ونسجّل نداءاته، ونعيدها لباقي الإقرارات (رقم النموذج/الفترة/النوع بس بيتغيّروا)
export const tplOf = (url, f) => { let u = String(url); try { u = decodeURIComponent(u); } catch { /* */ } return u.split(String(f.FormBundleID)).join('\u0001').split("'" + f.PeriodID + "'").join("'\u0002'").split("'" + f.FormBundleTypeID + "'").join("'\u0003'"); };
export const tplFill = (t, f) => encodeURI(t.split('\u0001').join(String(f.FormBundleID)).split('\u0002').join(String(f.PeriodID)).split('\u0003').join(String(f.FormBundleTypeID)));
const tplShow = (t) => { const i = t.search(/\/sap\/opu\/odata\//i); return mask(t.slice(i < 0 ? 0 : i).replace(/^\/sap\/opu\/odata\/(sap\/)?/i, '').replace(/\u0001/g, '<ID>').replace(/\u0002/g, '<P>').replace(/\u0003/g, '<T>')).slice(0, 220); };
async function uiOpenForm(f) {
  const O = { type: f.FormBundleTypeID }, sv = [...CAP.pay.entries()], w0 = R.blocked_writes.length;
  await page.evaluate(() => { location.hash = '#/forms'; }).catch(() => {}); await settle(8000); await sleep(800 * MS);
  { const T = page.locator('.sapMGT, .sapMTile, .sapMStdTile, .sapMCustomTile, .sapUshellTile').filter({ hasText: /^\s*النماذج/ }).first(); if (await T.isVisible().catch(() => false)) { O.tile = true; await T.click({ timeout: 6000 }).catch(() => {}); await settle(8000); await sleep(800 * MS); } }   // (903 · مهمة 126) الـhash لوحده سايب الصفحة الرئيسية ⇒ كارت «النماذج» (تنقّل بس)
  let row = page.locator('tr, li, .sapMLIB').filter({ hasText: String(f.FormBundleID).replace(/^0+/, '') }).last();
  // الشاشة بتفتح على فلتر (مسودة/فترة) وبتحمّل بالتدريج ⇒ نجرّب اختيارات فلتر «النماذج» (عرض بس) و«المزيد» لحد ما الصف يظهر
  if (!(await waitFor(() => row.isVisible(), 6000))) { const SF = await page.evaluate(() => { try { const e = [...document.querySelectorAll('.sapMSlt, .sapMComboBox')].filter((x) => /filterForms/i.test(x.id) && x.offsetWidth)[0], c = e && sap.ui.getCore().byId(e.id); return c && c.getItems ? c.getItems().map((i) => [String(i.getKey()), String(i.getText()).slice(0, 40)]) : null; } catch { return null; } }).catch(() => null); O.filters = SF && SF.map((x) => mask(x[1])).slice(0, 15);
    for (const [k] of (SF || []).slice(0, 10)) { await page.evaluate((k) => { const e = [...document.querySelectorAll('.sapMSlt, .sapMComboBox')].filter((x) => /filterForms/i.test(x.id) && x.offsetWidth)[0], c = e && sap.ui.getCore().byId(e.id); if (!c) return; c.setSelectedKey(k); const it = c.getSelectedItem(); (c.fireSelectionChange && c.isA && c.isA('sap.m.ComboBox') ? c.fireSelectionChange({ selectedItem: it }) : 0); c.fireChange({ selectedItem: it }); }, k).catch(() => {}); await settle(6000); if (await waitFor(() => row.isVisible(), 2500)) { O.filter = mask(k); break; } }
    for (let i = 0; i < 4 && !(await row.isVisible().catch(() => false)); i++) { const g = page.locator('.sapMGrowingListTrigger').last(); if (!(await g.isVisible().catch(() => false))) break; await g.click({ timeout: 4000 }).catch(() => {}); await settle(5000); } }
  if (!(await row.isVisible().catch(() => false)) && /^(0[1-9]|1[0-2])\d\d$/.test(String(f.PeriodID))) {   // (903) القايمة ممكن ما تعرضش رقم النموذج ⇒ صف بنفس النوع والشهر ومش مسودة (اللي بينادي بيتأكد من الرقم بعد الفتح)
    const m = +f.PeriodID.slice(0, 2), y = '20' + f.PeriodID.slice(2), MN = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'][m - 1], mm = String(m).padStart(2, '0');
    const c = page.locator('tr.sapMLIB, li.sapMLIB').filter({ hasText: f.FormBundleTypeID === 'U001' ? /U001|الاحتساب\s*الشهري/ : new RegExp(f.FormBundleTypeID) }).filter({ hasText: new RegExp(MN + '\\s*' + y + '|' + mm + '/' + y + '|' + y + '/' + mm + '|(^|\\D)' + f.PeriodID + '(\\D|$)') }).filter({ hasNotText: /مسودة|DRAFT/ }).first(); if (await c.isVisible().catch(() => false)) { row = c; O.match = 'period'; } }
  if (!(await row.isVisible().catch(() => false))) { O.rows = await page.evaluate(() => [...document.querySelectorAll('tr.sapMLIB, li.sapMLIB')].filter((e) => e.offsetWidth).length).catch(() => null); O.why = 'row-not-found'; return { O, T: [] }; }
  CAP.pay.clear(); FREQ = []; const h0 = await page.evaluate(() => location.hash).catch(() => ''), moved = async () => (await page.evaluate(() => location.hash).catch(() => h0)) !== h0;
  for (const [how, l] of [['row', row], ['link', row.locator('a, .sapMLnk, .sapMObjectIdentifierTitle, .sapMLIBImgNav, .sapMLIBNav').first()], ['cell', row.locator('td').nth(1)]]) { if (!(await l.isVisible().catch(() => false))) continue; await l.click({ timeout: 5000 }).catch(() => {}); if (await waitFor(moved, 5000)) { O.by = how; break; } }
  if (!O.by) O.why = 'no-nav'; await settle(15000); await sleep(1500 * MS);
  O.no = formNoSeen(FREQ, f.FormBundleID); O.freq = [...new Set(FREQ.map((u) => tplShow(tplOf(u, f))))].slice(0, 15); FREQ = null;
  const got = [...CAP.pay.values()]; for (const [k, u] of sv) if (!CAP.pay.has(k)) CAP.pay.set(k, u);   // كل فتح بيبدأ من نسخة فاضية (نفس شكل النداء لنوعين)
  O.hash = tplShow(tplOf(await page.evaluate(() => location.hash).catch(() => ''), f));
  const T = got.map((u) => tplOf(u, f)); O.reqs = T.map(tplShow).slice(0, 30); O.blocked = R.blocked_writes.length - w0;
  const V = await page.evaluate(() => [...document.querySelectorAll('input, .sapMText, .sapMObjectNumberText, .sapMLabel ~ span')].filter((e) => e.offsetWidth || e.offsetHeight).slice(0, 600).map((e) => [String(e.id || (e.parentElement && e.parentElement.id) || '').replace(/-inner$/, '').split('--').pop().slice(0, 40), String(e.value !== undefined ? e.value : e.innerText || '').trim().slice(0, 24)])).catch(() => []);
  O.vals = {}; for (const [k, v0] of V) { const v = v0.replace(/,/g, ''); if (!/^[A-Za-z]\w*$/.test(k) || /^__/.test(k) || PII_KEY.test(k) || /NAME|NID|PID|TEL|INS_NUM|REGNUM|CODE|PHONE|DATE|PERIOD/i.test(k) || !isNumLike(v) || Math.abs(Number(v)) >= 1e9 || Object.keys(O.vals).length >= 45) continue; O.vals[k] = Number(v); }
  const m = await pageMap(); if (m) { O.tabs = (m.tabs || []).slice(0, 12); O.heads = (m.heads || []).slice(0, 6); O.labels = (m.labels || []).slice(0, 40); O.dialogs = (m.dialogs || []).slice(0, 2); }
  return { O, T: T.filter((t) => t.includes('\u0001') && /FormData|TableForm|FormBundles/i.test(t)) };
}
// (V4.981 · مهمة 110) TableFormSet(FormNo,PeriodNo).DataFile = شيت الإقرار المقدَّم (CSV بنفس عناوين قالب الموقع) ⇒ العدد + مجموع كل عمود مبالغ — صفوف العاملين ما بتخرجش من الذاكرة
export function dfRows(csv) {
  const R = [], s = String(csv || '').replace(/^\uFEFF/, ''); let row = [], c = '', q = false; const nl = s.indexOf('\n'), h0 = nl < 0 ? s : s.slice(0, nl), D = [',', ';', '\t', '|'].map((d) => [d, h0.split(d).length]).sort((a, b) => b[1] - a[1])[0][0];
  for (let i = 0; i < s.length; i++) { const x = s[i]; if (q) { if (x === '"') { if (s[i + 1] === '"') { c += '"'; i++; } else q = false; } else c += x; } else if (x === '"') q = true; else if (x === D) { row.push(c); c = ''; } else if (x === '\n') { row.push(c); R.push(row); row = []; c = ''; } else if (x !== '\r') c += x; } if (c !== '' || row.length) { row.push(c); R.push(row); }
  return R;
}
export function dfSums(csv) {
  const R = dfRows(csv);
  const hi = R.slice(0, 8).findIndex((r) => r.some((x) => /اسم الموظف|كود الموظف/.test(x))); if (hi < 0) return null; const H = R[hi].map((x) => x.replace(/\s+/g, ' ').trim()), ni = H.findIndex((x) => /اسم الموظف/.test(x)), ki = H.findIndex((x) => /كود الموظف/.test(x));
  const B = R.slice(hi + 1).filter((r) => r.length >= H.length / 2 && ((ni >= 0 && String(r[ni] || '').trim()) || (ki >= 0 && String(r[ki] || '').trim())) && !/^(الإجمالي|الاجمالي|اجمالى|إجمالي)/.test(String(r[ni] || r[0] || '').trim())), sums = {};
  H.forEach((h, i) => { if (!h || /كود|مسلسل|رقم|تاريخ|اسم|الجنسية|حالة|الحالة|عدد|مدة العمل|الوظيفة|المعاملة الضريبية$|جهة|الجهة/.test(h)) return; let t = 0, any = 0; for (const r of B) { const v = String(r[i] == null ? '' : r[i]).replace(/,/g, '').trim(); if (v && isNumLike(v)) { t += Number(v); any = 1; } } if (any && t) sums[h.slice(0, 90)] = Math.round(t * 100) / 100; });
  return { n: B.length, cols: H.length, lines: R.length, s: sums };
}
const DF_KEEP = [['pay', /^اجمال[ىي] الاستحقاقات/], ['ins', /^حصة العامل ف[ىي] التأمينات/], ['tax', /^اجمال[ىي] الضريبة المستحقة/], ['taxp', /^الضريبة المحتسبة عن الفترة$/], ['net', /^صاف[ىي] الأجر/], ['insw', /^الأجر التأمين/], ['mrt', /صندوق الشهداء/], ['emp', /^حصة الشركة ف[ىي] التأمينات/]];
export function dfPick(d) { const o = { n: d.n }; for (const [h, v] of Object.entries(d.s)) { const k = DF_KEEP.find((x) => x[1].test(h)); if (k) o[k[0]] = Math.round(((o[k[0]] || 0) + v) * 100) / 100; } return o; }
// (V4.984 · مهمة 112) الموقع بيرجّع شيت الإقرار المقدَّم بالعناوين بس (0 صف) ⇒ الإجماليات من PDF «طباعة النموذج» نفسه: n + مجاميع أو سبب — الملف والصفوف ما بيخرجوش من الذاكرة
const FPDF = (OD, id) => OD + "ZPYC_TAXPAYER_KPI_SRV/FormPDFSet(FormNo='" + encodeURIComponent(id) + "')/$value";
async function filedFromPdf(L, OD, ms) {
  const X = await import('./pdf_text.mjs'), t0 = Date.now(), M = new Map(), out = { n: 0, ok: 0, why: {}, sample: {} }, q = L.slice(0, 60); if (!(await X.pdfjs())) { out.why['no-pdfjs'] = L.length; return { M, out }; }
  const one = async (f) => { const t = f.FormBundleTypeID; let r = null; if (timedOut || Date.now() - t0 > ms || Date.now() - T0 > LIMIT - 150e3) r = { why: 'time' }; else {
      const g = await pageGetPdf(FPDF(OD, f.FormBundleID)); if (!g.b64) r = { why: g.st === 200 ? (g.is ? 'too-big' : 'not-pdf') : 'http-' + g.st }; else { const P = await X.pdfLines(Buffer.from(g.b64, 'base64')); g.b64 = null; r = X.pdfTotals(P); const s = out.sample[t]; if (!s || (r.why && !s.why2)) { out.sample[t] = X.pdfSample(P); if (r.why) out.sample[t].why2 = r.why; } } }
    out.n++; if (r.why) { bump(out.why, r.why); } else out.ok++; M.set(f.FormBundleID, r); };
  await Promise.all([0, 1, 2].map(async () => { while (q.length) await one(q.shift()).catch(() => bump(out.why, 'error')); })); out.ms = Date.now() - t0; return { M, out };
}
let FILED_PDF = true, FILED_ROWS = true, PAYROWS = new Map();
let TXSITE = {};   // (903) site|pay ⇒ siteSnap
// (V4.985 · مهمة 122) شاشة الموقع نفسها بتقرا صفوف الإقرار المقدَّم بـ GetFormData(FormID='U001_DETAIL', TableForm='X') — صف لكل موظف بأكواد القالب (EI/DTE…).
//  fdTable: جدول بنفس عناوين «تنزيل البيانات المحفوظة» (للأرشيف pay_decl_arc) · fdSums: العدد والإجماليات بس (دي اللي بتدخل التقرير). الصفوف نفسها عمرها ما بتدخل التقرير ولا السجل.
const FD_HEAD = [...PM.SITE_COLS.map((c) => [c[0], c[1]]), ...PM.TPL_EXTRA];
export function fdTable(fd) {
  const up = (o) => Object.fromEntries(Object.entries(o || {}).map(([k, v]) => [k.toUpperCase(), v])), rows = [];
  for (const x of (Array.isArray(fd) ? fd : []).slice(0, 5000)) { const it = up(x), o = {}; if (!it.TABLEFORM) continue; for (const d0 of (Array.isArray(it.DATA) ? it.DATA : []).slice(0, 200)) { const d = up(d0), k = String(d.FIELDNAME || ''); if (PM.CODE_RX.test(k)) o[k] = String(d.FIELDVALUE == null ? '' : d.FIELDVALUE).trim().slice(0, 150); } if (o.EI015 || o.EI025 || o.EI026) rows.push(o); }
  return { h: FD_HEAD.map((c) => c[1]), r: rows.map((o) => FD_HEAD.map((c) => o[c[0]] || '')), rows };
}
// أكواد الموقع لآخر الأعمدة غير عناوين ملف المالك — متأكد منها على 8351 صف مقدَّم (28/12): END705 = الاستحقاقات − التأمينات − TC535 − NAD610 (الصافي) في 8349 · CLD805 = 18.75% من الأجر التأميني في كل الـ1439 المؤمَّن عليهم · NAD665 وTC565 أصفار
const FD_SUM = { pay: 'DTE295', ins: 'DAE405', tax: 'TC530', taxp: 'TC535', net: 'END705', insw: 'EI110', mrt: 'NAD610', emp: 'CLD805', basic: 'DTE160' };
export function fdSums(rows) { const o = { n: rows.length }; for (const [k, c] of Object.entries(FD_SUM)) { if (!rows.some((r) => r[c] !== undefined)) continue; o[k] = Math.round(rows.reduce((t, r) => t + (isNumLike(String(r[c] || '').replace(/,/g, '')) ? Number(String(r[c]).replace(/,/g, '')) : 0), 0) * 100) / 100; } return o; }
export function fdQuarter(fd) {   // PY04: خانات النموذج الرئيسية (مفيش صفوف)
  const P = Object.entries(filedShape(fd)).find(([g]) => !g.includes('/')), f = P ? P[1].f : {}, g = (rx) => { const k = Object.keys(f).find((x) => rx.test(x)); return k && typeof f[k] === 'number' ? f[k] : null; };
  const eg = g(/TOT_EGWORKERS$/), fr = g(/TOT_FRWORKERS$/), pay = g(/TOT_WAGES_PERIOD$/), tax = g(/TOT_WHTAX$/); if (pay == null && eg == null) return null; const o = {}; if (eg != null || fr != null) o.n = (eg || 0) + (fr || 0); if (pay != null) o.pay = pay; if (tax != null) o.tax = tax; return o;
}
// سطر واحد لكل إقرار: {d: إجماليات} أو {dw: السبب} — وصفوف U001 في PAYROWS (الذاكرة بس) لأحدث تقديم للشهر
function fdTake(f, fd) { const t = f.FormBundleTypeID, T = fdTable(fd); if (!T.rows.length) { const q = fdQuarter(fd); return q ? { d: q } : null; }
  if (t === 'U001') { const p = String(f.PeriodID), recv = odDate(f.ReceiptDate) || '', c = PAYROWS.get(p); if (!c || recv >= c.recv) PAYROWS.set(p, { ym: '20' + p.slice(2) + '-' + p.slice(0, 2), recv, h: T.h, r: T.r }); } return { d: fdSums(T.rows) }; }
const FD_DIRECT = { U001: ['U001_DETAIL', 'X'], UA01: ['UA_DETAIL', 'X'], PY04: ['PY04', ''] }, FD_NO = ['001', '002', '003', '004', '1', '2'];
async function filedDirect(L, ERP, ms) {
  const E = encodeURIComponent, t0 = Date.now(), M = new Map(), out = { no: {}, ok: 0, why: {} }, late = () => timedOut || Date.now() - t0 > ms || Date.now() - T0 > LIMIT - 150e3;
  const rd = async (f, no) => { const [id, tf] = FD_DIRECT[f.FormBundleTypeID], r = await pageGet(ERP + "GetFormData?FormBundleID='" + E(f.FormBundleID) + "'&FormID='" + id + "'&FormNo='" + no + "'&TableForm='" + tf + "'&$format=json"); const fd = r.st === 200 ? findFD(r.t) : null; return { st: r.st, x: fd && fd.length ? fdTake(f, fd) : null }; };
  for (const t of Object.keys(FD_DIRECT)) { const Q = L.filter((f) => f.FormBundleTypeID === t); if (!Q.length) continue;
    for (const no of t === 'PY04' ? ['1', '001'] : FD_NO) { if (late()) break; const g = await rd(Q[0], no).catch(() => ({})); if (g.x) { out.no[t] = no; M.set(Q[0].FormBundleID, g.x); out.ok++; break; } }
    if (!out.no[t]) { bump(out.why, t + ':no-rows'); continue; }
    const q = Q.slice(1); await Promise.all([0, 1, 2].map(async () => { while (q.length) { const f = q.shift(); if (late()) { bump(out.why, 'time'); M.set(f.FormBundleID, { dw: 'time' }); continue; } const g = await rd(f, out.no[t]).catch(() => ({ st: 0 })); if (g.x) { out.ok++; M.set(f.FormBundleID, g.x); } else { const w = g.st === 200 ? 'no-rows' : 'http-' + g.st; bump(out.why, w); M.set(f.FormBundleID, { dw: w }); } } })); }
  out.ms = Date.now() - t0; return { M, out };
}
// (V4.988) الأرصدة من إقرارات القيمة المضافة **المقدَّمة** نفسها (الرصيد المرحّل…): نفس نداء شاشة العرض GetFormData بـGET بس — الخانات الرقمية للنموذج الرئيسي VTF3 (أرصدة/إجماليات A_030–A_069) وبس.
//  لا صفوف فواتير ولا أسماء ولا أرقام تسجيل بتدخل التقرير. المسودات مستبعدة، وأحدث تقديم للفترة هو اللي بيتقرا. no = رقم النموذج اللي رد بيه الموقع · why = سبب عدم القراءة.
const VF_RX = /^A_0[3-6]\d_[A-Z0-9_]*(?:TSUM|BAL|TOT|CDB|CR|NET|TAX|DUE|PAY)[A-Z0-9_]*$/, VF_NO = ['001', '1', '0001'];
export function vfPick(fd) { const P = filedShape((Array.isArray(fd) ? fd : []).filter((x) => { const o = {}; for (const [k, v] of Object.entries(x || {})) o[k.toUpperCase()] = v; return String(o.FORMID || '') === 'VTF3' && !o.TABLEFORM; })), f = (P.VTF3 || {}).f || {}, v = {}; for (const [k, x] of Object.entries(f)) if (VF_RX.test(k) && typeof x === 'number' && Object.keys(v).length < 24) v[k] = Math.round(x * 100) / 100; return v; }
async function vatFiled(ERP, forms, ms) {
  const E = encodeURIComponent, t0 = Date.now(), by = new Map(), out = { list: [], n: 0, no: '', why: {} }, late = () => timedOut || Date.now() - t0 > ms || Date.now() - T0 > LIMIT - 60e3;
  for (const f of forms) { const p = String(f.PeriodID || ''); if (f.FormBundleTypeID !== 'VTF1' || /DRAFT/i.test(f.StatusID || 'DRAFT') || !f.FormBundleID || !/^(0[1-9]|1[0-2])\d\d$/.test(p)) continue; const c = by.get(p), rv = odDate(f.ReceiptDate) || ''; if (!c || rv >= c.rv) by.set(p, { p, rv, id: String(f.FormBundleID) }); }
  const L = [...by.values()].sort((a, b) => sortPid(b.p).localeCompare(sortPid(a.p))).slice(0, 24); out.n = L.length;
  const rd = async (f, no) => { const r = await pageGet(ERP + "GetFormData?FormBundleID='" + E(f.id) + "'&FormID='VTF3'&FormNo='" + no + "'&TableForm=''&$format=json"), fd = r.st === 200 ? findFD(r.t) : null, v = fd ? vfPick(fd) : {}; return { why: r.st !== 200 ? 'http-' + r.st : fd ? 'no-fields' : 'no-form', v: Object.keys(v).length ? v : null }; };
  const add = (f, v) => out.list.push({ period: '20' + f.p.slice(2) + '-' + f.p.slice(0, 2), recv: f.rv || null, v });
  let w = ''; for (const f of L.slice(0, 2)) { for (const no of VF_NO) { if (late()) break; const g = await rd(f, no); if (g.v) { out.no = no; break; } w = g.why; } if (out.no) break; }
  if (!out.no) { if (L.length) bump(out.why, w || 'time'); return out; }
  await Promise.all([0, 1].map(async () => { while (L.length) { const f = L.shift(); if (late()) { bump(out.why, 'time'); continue; } const g = await rd(f, out.no); if (g.v) add(f, g.v); else bump(out.why, g.why); } }));
  out.list.sort((a, b) => b.period.localeCompare(a.period)); out.ms = Date.now() - t0; return out;
}
async function filedProbe(ACC, forms, OD, acct) {
  const E = encodeURIComponent, ERP = OD + 'ERP_FMCA_MC_SRV/', t0 = Date.now(), out = { probe: [], all: [] }, full = await readSet(ACC + 'FormBundles'), rows = full.rows.length ? full.rows : forms;
  const md = await pageGet(ERP + '$metadata', 'application/xml'), FP = md.st === 200 ? fiParams(md.t, 'GetFormData') : []; out.fi = FP.map((x) => x.join(':'));
  const kd = await pageGet(OD + 'ZPYC_TAXPAYER_KPI_SRV/$metadata', 'application/xml'); if (kd.st === 200) out.kpi_keys = [...String(kd.t).matchAll(/<(?:\w+:)?EntityType\b[^>]*\bName="(\w*(?:Form|PDF)\w*)"[\s\S]*?<(?:\w+:)?Key>([\s\S]*?)<\/(?:\w+:)?Key>/g)].slice(0, 6).map((m) => m[1] + ':' + [...m[2].matchAll(/Name="(\w+)"/g)].map((x) => x[1]).join(','));
  const lit = (v, t) => (/DateTime/.test(t) ? '' : /Int|Decimal|Boolean/.test(t) ? E(String(v)) : "'" + E(String(v)) + "'");
  const C = [['fi', (f) => (FP.length ? ERP + 'GetFormData?' + FP.map(([n, t]) => { const l = lit(fiArg(n, f, acct) || '', t); return l && n + '=' + l; }).filter(Boolean).join('&') : '')],
    ...[['fiA', 'I', 'T', 'I'], ['fiB', '', 'T', 'I'], ['fiC', 'I', 'T', ''], ['fiD', 'I', '', 'I']].map(([n, a, b, c]) => [n, (f) => { if (!FP.some((x) => x[0] === 'FormNo')) return ''; const v = (x) => "'" + E(x === 'I' ? String(f.FormBundleID) : x === 'T' ? f.FormBundleTypeID : '') + "'"; return ERP + 'GetFormData?FormNo=' + v(a) + '&FormID=' + v(b) + '&FormBundleID=' + v(c) + "&TableForm=''"; }]),
    ['tfs', (f) => OD + "ZPYC_TAXPAYER_KPI_SRV/TableFormSet(FormNo='" + E(f.FormBundleID) + "',PeriodNo='" + E(f.PeriodID) + "')"], ['tff', (f) => OD + "ZPYC_TAXPAYER_KPI_SRV/TableFormSet?$filter=FormNo%20eq%20'" + E(f.FormBundleID) + "'"],
    ['fi2', (f) => (FP.length ? '' : ERP + "GetFormData?FormBundleID='" + E(f.FormBundleID) + "'&FormBundleTypeID='" + E(f.FormBundleTypeID) + "'&PeriodID='" + E(f.PeriodID) + "'")],   // $metadata من غير معاملات ⇒ تخمين واحد بيتسجّل في tried
    ['key', (f) => ERP + "FormBundles('" + E(f.FormBundleID) + "')"], ['acckey', (f) => ACC + "FormBundles('" + E(f.FormBundleID) + "')"], ['named', (f) => ERP + "FormBundles(FormBundleID='" + E(f.FormBundleID) + "')"]];
  const win = {}, seen = {}, L = rows.filter((f) => /^[A-Z0-9]{2,8}$/.test(String(f.FormBundleTypeID || '')) && !/DRAFT/i.test(f.StatusID || 'DRAFT') && f.FormBundleID).sort((a, b) => sortPid(b.PeriodID).localeCompare(sortPid(a.PeriodID))).slice(0, 80);
  // (V4.985) ⓪ صفوف الإقرار من نفس نداء شاشة الموقع ⇒ لو جت لإقرارات U001 مفيش داعي لأي تجربة تانية
  if (FILED_ROWS && L.length) { let z = null; try { z = await filedDirect(L, ERP, 120e3); out.direct = z.out; } catch (e) { out.direct = { err: safeErr(e) }; }
    if (z && z.out.no.U001) { for (const f of L) { const rec = { type: f.FormBundleTypeID, period: safeCode(f.PeriodID), recv: odDate(f.ReceiptDate) }, d = z.M.get(f.FormBundleID); if (d && d.d) rec.d = d.d; else rec.dw = (d && d.dw) || 'no-rows'; out.all.push(rec); } out.ms = Date.now() - t0; return out; } }
  let PM0 = new Map(); if (FILED_PDF && L.length) { try { const z = await filedFromPdf(L, OD, 100e3); PM0 = z.M; out.pdf = z.out; } catch (e) { out.pdf = { err: safeErr(e) }; } }
  if (out.pdf && out.pdf.ok) {   // الأرقام جت من الـPDF ⇒ مفيش داعي للتجارب التانية
    for (const f of L) { const rec = { type: f.FormBundleTypeID, period: safeCode(f.PeriodID), recv: odDate(f.ReceiptDate) }, d = PM0.get(f.FormBundleID); if (d && !d.why) rec.d = d; else rec.dw = (d && d.why) || 'time'; out.all.push(rec); }
    out.ms = Date.now() - t0; return out; }
  // ① شيت الإقرار (TableFormSet) لكل الإقرارات — لو جاب صفوف ما نحتاجش فتح الشاشات
  const DF = new Map(), tfu = (f, p) => OD + "ZPYC_TAXPAYER_KPI_SRV/TableFormSet(FormNo='" + E(f.FormBundleID) + "',PeriodNo='" + E(p) + "')"; let pv = 0; out.df = [];
  const pvs = (p) => { const s = String(p), m = /^(\d\d)(\d\d)$/.exec(s), a = [s, '']; if (m) a.push(m[1] + '20' + m[2], '20' + m[2] + m[1], '20' + m[2], m[1]); return a; };
  for (const f of L) { if (timedOut || Date.now() - t0 > 100e3) break; const P = pvs(f.PeriodID); let best = null; for (const i of DF.size ? [pv] : P.map((_, i) => i)) { const r = await pageGet(tfu(f, P[i] == null ? P[0] : P[i])); let csv = ''; try { csv = JSON.parse(r.t).d.DataFile || ''; } catch { /* */ } const d = r.st === 200 ? dfSums(csv) : null; if (out.df.length < 24) out.df.push([f.FormBundleTypeID, safeCode(f.PeriodID), i, r.st, csv.length, d && d.n, d && d.lines, d && d.cols]); if (d && d.n) { best = d; pv = i; break; } } if (best) DF.set(f.FormBundleID, best); else if (!DF.size && out.df.length >= 24) break; }
  out.dfn = DF.size; for (const f of L) if (DF.has(f.FormBundleID) && !(out.dfs = out.dfs || {})[f.FormBundleTypeID]) out.dfs[f.FormBundleTypeID] = DF.get(f.FormBundleID);   // كل الأعمدة لأول إقرار من كل نوع (للمطابقة)
  // ② تركيبات GetFormData (قراءة) — للأنواع اللي مالهاش شيت
  const FI = []; for (const a of ['I', 'S', '']) for (const b of ['T', 'I', '']) for (const c of ['I', '']) for (const d of ['', 'T']) FI.push([a, b, c, d]);
  const fiu = (f, k) => { const v = (x) => "'" + E(x === 'I' ? String(f.FormBundleID) : x === 'S' ? String(f.FormBundleID).replace(/^0+/, '') : x === 'T' ? f.FormBundleTypeID : '') + "'"; return ERP + 'GetFormData?FormNo=' + v(k[0]) + '&FormID=' + v(k[1]) + '&FormBundleID=' + v(k[2]) + '&TableForm=' + v(k[3]); };
  if (FP.some((x) => x[0] === 'FormNo')) { out.gfd = {}; for (const t of new Set(L.map((f) => f.FormBundleTypeID))) { const f = L.find((x) => x.FormBundleTypeID === t), o = out.gfd[t] = {}; for (const k of FI) { if (timedOut || Date.now() - t0 > 150e3) break; const r = await pageGet(fiu(f, k)), fd = r.st === 200 ? findFD(r.t) : null, key = r.st + '/' + Math.ceil(r.t.length / 512); (o[key] = o[key] || []).push(k.map((x) => x || '-').join('')); if (fd && fd.length) { C.unshift(['g' + k.map((x) => x || '-').join(''), (g) => (g.FormBundleTypeID === t ? fiu(g, k) : '')]); break; } } } }
  const ui = {}; out.ui = []; if (!DF.size && !C.some((c) => /^g/.test(c[0]))) for (const t of [...new Set(L.map((f) => f.FormBundleTypeID))].slice(0, 3)) { if (timedOut || Date.now() - T0 > LIMIT - Math.min(200e3, LIMIT / 3)) break; const f = L.filter((x) => x.FormBundleTypeID === t)[t === 'U001' ? Math.min(2, L.filter((x) => x.FormBundleTypeID === t).length - 1) : 0]; try { const q = await uiOpenForm(f); out.ui.push(q.O); ui[t] = q.T; if (Object.keys(q.O.vals || {}).length) q.O.period = safeCode(f.PeriodID); } catch (e) { out.ui.push({ type: t, err: safeErr(e) }); } }
  await page.evaluate(() => { location.hash = '#/home'; }).catch(() => {}); await settle(4000);
  // كود الموقع نفسه حوالين GetFormData (ملفات اتحمّلت خلاص — قراءة ثابتة) ⇒ معنى المعاملات من غير تخمين
  out.src = await page.evaluate(async () => { const o = [], B0 = location.origin + location.pathname.replace(/[^/]*$/, ''), L = [...new Set([B0 + 'Component-preload.js', B0 + 'Component.js'].concat(performance.getEntriesByType('resource').map((e) => e.name)).filter((n) => n.startsWith(location.origin) && /\.js(\?|$)/.test(n) && !/\/(resources|ui5)\/.*(sap-ui-core|library-preload)/i.test(n)))].slice(0, 60); for (const u of L) { try { const t = await (await fetch(u, { cache: 'force-cache', credentials: 'include' })).text(); for (const w of ['GetFormData', 'TableFormSet', 'FormPDFSet']) { let i = -1, n = 0; while ((i = t.indexOf(w, i + 1)) >= 0 && n++ < 4 && o.length < 14) o.push([w, u.split('?')[0].split('/').slice(-2).join('/'), t.slice(Math.max(0, i - 420), i + 520)]); } } catch { /* */ } if (o.length >= 14) break; } return o; }).then((x) => x.map((r) => r.map((y) => mask(String(y))))).catch(() => []);
  const Cs = (t) => (ui[t] || []).slice(0, 6).map((tp, i) => ['ui' + i, (f) => tplFill(tp, f)]).concat(C);
  for (const f of L) { const t = f.FormBundleTypeID; if (timedOut || Date.now() - t0 > 110e3 || Date.now() - T0 > LIMIT - 150e3) { out.cut = L.length - out.all.length; break; }
    const first = !seen[t]; seen[t] = (seen[t] || 0) + 1; const rec = { type: t, period: safeCode(f.PeriodID), recv: odDate(f.ReceiptDate) }; out.all.push(rec); if (DF.has(f.FormBundleID)) rec.d = dfPick(DF.get(f.FormBundleID)); else if (PM0.has(f.FormBundleID)) rec.dw = PM0.get(f.FormBundleID).why; if (!first && !win[t] && !(t === 'U001' && seen[t] === 4)) continue;
    const o = first ? { type: t, period: rec.period, tried: [] } : null; if (o) out.probe.push(o);
    for (const [how, mk] of win[t] ? Cs(t).filter((c) => c[0] === win[t]) : Cs(t)) { const u = mk(f); if (!u) continue; const r = await pageGet(u), fd = r.st === 200 ? findFD(r.t) : null;
      if (o) { let k = []; try { const d = JSON.parse(r.t).d; k = Object.keys((d.results && d.results[0]) || d).filter((x) => x !== '__metadata').slice(0, 25); } catch { /* */ } let q = {}; if (r.st !== 200) { try { q.msg = mask(String(JSON.parse(r.t).error.message.value)).slice(0, 100); } catch { /* */ } } else if (/^(tf|ui)/.test(how) && !fd) { try { const d = JSON.parse(r.t).d; q.n = d.results ? d.results.length : 1; q.s = redactRow((d.results && d.results[0]) || d); } catch { /* */ } } o.tried.push({ how, st: r.st, kb: Math.round(r.t.length / 1024), k, ...q }); }
      if (fd && fd.length) { win[t] = how; rec.f = filedMain(fd, t); if (!rec.d) { const q = fdTake(f, fd); if (q) { rec.d = q.d; delete rec.dw; } } if (o) o.fd = filedShape(fd); break; } }
    if (o || (t === 'U001' && seen[t] === 4)) { const q = o || { type: t, period: rec.period }; if (!o) out.probe.push(q); q.pdf = {}; for (const [n, sv] of [['mcf', 'ZGW_SEARCHHELPS_MCF_SRV'], ['kpi', 'ZPYC_TAXPAYER_KPI_SRV']]) { const p = await pageGet(OD + sv + "/FormPDFSet(FormNo='" + E(f.FormBundleID) + "')/$value", 'application/pdf'); q.pdf[n] = { st: p.st, ct: String(p.ct || '').split(';')[0].slice(0, 30), kb: Math.round((p.t || '').length / 1024), is: /^%PDF/.test(p.t || ''), ...(p.st >= 400 ? { msg: mask(String(p.t || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')).slice(0, 220) } : {}) }; } }
  }
  out.ms = Date.now() - t0; return out;
}
const nums = (o) => { const r = {}; for (const [k, v] of Object.entries(o || {})) { if (k === '__metadata' || PII_KEY.test(k) || (v && typeof v === 'object')) continue; if (/^(waers|.*currency(id|code)?)$/i.test(k)) r[k] = safeCode(v); else if (isNumLike(v) && !/date|time|period|year|type|status|id$/i.test(k)) r[k] = Math.round(Number(v)); } return r; };
export function aggBalances(rows, acctBal) {
  const L = rows.map((c, i) => { const b = c.ContractAccountBalance && !c.ContractAccountBalance.__deferred ? c.ContractAccountBalance : {}; return { ca: 'CA' + (i + 1), desc: mask(c.Description || '').slice(0, 60), ...nums(b) }; });
  const tot = {}; for (const x of L) for (const [k, v] of Object.entries(x)) if (typeof v === 'number') tot[k] = (tot[k] || 0) + v;
  return { n: rows.length, list: L.slice(0, 20), total: tot, account: acctBal && acctBal.length ? nums(acctBal[0]) : undefined };
}
export function aggAlerts(rows) {
  const PK = ['PriorityText', 'Priority', 'PriorityID', 'SeverityText', 'Severity', 'Importance'], TK = ['AlertTypeDescription', 'AlertType', 'AlertTypeID', 'CategoryText', 'Category', 'CategoryID', 'TypeText', 'Type'], DK = ['CreationDate', 'Date', 'CreatedOn', 'ValidFrom', 'StartDate', 'Timestamp'];
  const L = rows.map((a) => ({ date: odDate(pick(a, DK)), pri: mask(String(pick(a, PK))).slice(0, 20), type: mask(String(pick(a, TK))).slice(0, 30), title: mask(String(pick(a, ['Title', 'Subject', 'Description', 'Text', 'Message']))).slice(0, 80) })).sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  return { n: rows.length, by_priority: cnt(L, (x) => x.pri), by_type: cnt(L, (x) => x.type), latest: L.slice(0, 10) };
}
// (V5.015) دفتر حساب الممول (Invoices): المستحق بالموجب والسداد/الدائن بالسالب — التاريخ والمبلغ والبيان ونوع الضريبة. المصلحة ما بتكتبش هنا مين دفع
export function aggLedger(rows, bal) {
  const T = new Map((bal || []).map((b) => [String(b.ContractAccountID), mask(b.Description).slice(0, 40)])), num = (v) => { const n = Math.round(Number(v == null || v === '' ? 0 : v) * 100) / 100; return Number.isFinite(n) ? n : 0; };
  const L = rows.map((x) => ({ at: odDate(x.InvoiceDate) || '', due: odDate(x.DueDate) || '', amt: num(x.AmountDue), paid: num(x.AmountPaid), rest: num(x.AmountRemaining), tax: T.get(String(x.ContractAccountID)) || '', txt: mask(x.InvoiceDescription).slice(0, 60) })).filter((x) => x.amt || x.paid || x.rest).sort((a, b) => b.at.localeCompare(a.at));
  return { n: rows.length, nz: L.length, list: L.slice(0, 260) };
}
export function aggGeneric(rows) {
  const keys = colsOf(rows), out = { n: rows.length, by: {}, dates: {}, sums: {} };
  for (const k of keys) {
    if (PII_KEY.test(k) || /(^|_)(id|rin|tin|nid)$|registration/i.test(k)) continue; const vals = rows.map((r) => r[k]).filter((v) => v != null && v !== '' && typeof v !== 'object');
    if (!vals.length) continue; const ds = vals.map(odDate).filter(Boolean);
    if (ds.length === vals.length) { ds.sort(); out.dates[k] = [ds[0], ds[ds.length - 1]]; continue; }
    if (/status|type|priority|category|form|currency/i.test(k)) { const c = cnt(vals.map((v) => ({ v })), (x) => safeCode(x.v)); if (Object.keys(c).length <= 12) out.by[k] = c; continue; }
    if (/amount|amt|balance|value|total|tax|sum|count|num|due|paid/i.test(k) && vals.every(isNumLike)) out.sums[k] = Math.round(vals.reduce((s, v) => s + Number(v), 0));
  }
  return out;
}
// ===== (964 · تصميم المالك 26/12) «منصة بوابة الممول» — workspace.eta.gov.eg (قراءة بس) =====
//  نفس الحساب ونفس الجلسة (SSO). بيسجّل: اسم الموقع من العنوان · نافذة «تنويه» (بتتقفل بـ«إغلاق» من غير ما نعلّم الاختيار) · القايمة (والمنسدلة) ·
//  روابط التحويل لموقع الإقرارات/منظومة المرتبات (الرابط بس — ولو زرار من غير رابط: الضغطة بتتسجّل والتنقّل لبرّه بيتمنع) · صفحات القايمة (GET) ·
//  صفحة الشركة /workspace/company/<id> وزرار «منظومة توحيد احتساب ضريبة المرتبات» · ردود JSON (GET) ⇒ شكلها + تجميعات: المطالبات وحالة السداد،
//  الرصيد، المدفوعات، الإشعارات، الاشتراكات (الانتهاء). أرقام المطالبات = آخر 4 بس. أي POST/PUT/DELETE على الموقع ده ⇒ ممنوع ومتسجّل (ws-write).
//  نطاقات API تانية (*.eta.gov.eg) بتتمنع وبتتسجّل في ws.hosts_seen ⇒ تتضاف بالاسم في EXPLORE_WS_HOSTS / opts.wsHosts للتشغيل الجاي.
const WS_REAL = ['workspace.eta.gov.eg', 'sp.workspace.eta.gov.eg'];   // (975) sp = نطاق بيانات المنصة (المهمتين 85/90: كان ممنوع ⇒ «ممنوع الدخول» ومفيش مطالبات) — قراءة بس زي المنصة
export const wsHostList = (v) => String(v || '').split(/[\s,]+/).filter((h) => /^[a-z0-9-]+(\.[a-z0-9-]+)*\.eta\.gov\.eg$/i.test(h)).map((h) => h.toLowerCase());
let WS_URL = DRY ? (env.VAT_DRY_WS || '') : 'https://workspace.eta.gov.eg/workspace/dashboard';
const wsHostsFor = (extra) => (DRY ? (env.VAT_DRY_WS ? [new URL(env.VAT_DRY_WS).hostname, ...String(env.VAT_DRY_WS_API || '').split(',').filter(Boolean)] : []) : [...new Set([...WS_REAL, ...wsHostList(extra)])]);
HOSTS.ws = wsHostsFor(env.EXPLORE_WS_HOSTS);
let DO_WS = env.EXPLORE_WS !== '0', WSH = null; const WSJ = new Map(), WSN = new Map(); let WS_RIN = '';   // (975) WSN = كل نداءات المنصة (الطريقة/المسار/الحالة بس)
const WS_READ_OK = /رصيد|المدفوعات|الإشعارات|اشعارات|الاشتراكات|المطالبات|الإقرارات|الاقرارات|الطعون|بيانات|الممول|الخدمات|الفواتير|dashboard|الرئيسية/i;
const WS_HANDOFF = /توحيد\s*احتساب|ضريبة\s*المرتبات|الخدمات\s*الضريبية|الفواتير\s*الإلكترونية|منظومة\s*التحفيز/;
const t4 = (v) => { const s = String(v == null ? '' : v).replace(/\s+/g, ''); return s ? '…' + s.slice(-4) : ''; };
const wsPath = (p) => pathShape(String(p || '').replace(/(\/company\/)[^/?#]+/i, '$1:id').replace(/\/[0-9a-f]{8}-[0-9a-f-]{27,}/gi, '/:uuid').replace(/\/(?=[^/?#]*\d)(?=[^/?#]*[A-Za-z])[A-Za-z0-9_%=+-]{8,}(?=[/?#]|$)/g, '/:id'));
const wsHostOf = (u) => { try { const x = new URL(u); return /\.eta\.gov\.eg$/i.test(x.hostname) || HOSTS.ws.includes(x.hostname) ? x.hostname : hostKind(u); } catch { return ''; } };
// الرد JSON ⇒ مصفوفة العناصر (لو فيه)
export function wsItems(j) {
  if (Array.isArray(j)) return j;
  if (!j || typeof j !== 'object') return null;
  for (const k of ['data', 'items', 'result', 'results', 'content', 'value', 'list', 'records', 'rows', 'Data', 'Items', 'Result']) { const v = j[k]; if (Array.isArray(v)) return v; if (v && typeof v === 'object') { const w = wsItems(v); if (w) return w; } }
  let best = null; for (const v of Object.values(j)) if (Array.isArray(v) && v.length && typeof v[0] === 'object' && (!best || v.length > best.length)) best = v; return best;
}
const WS_CLS = [['claims', /claim|liabilit|debt|demand|mutalab|motalab|مطالب/i], ['payments', /payment|paid|sadad|settle|سداد|مدفوع/i], ['balance', /balance|wallet|رصيد/i],
  ['notifications', /notif|inbox|alert|message|إشعار|اشعار/i], ['subscriptions', /subscri|اشتراك|licen[cs]e|package/i], ['returns', /declar|return|filing|إقرار|اقرار/i], ['company', /compan|taxpayer|profile|ممول/i]];
export function wsClass(p, keys) { const s = String(p || ''); for (const [c, rx] of WS_CLS) if (rx.test(s)) return c; const k = (keys || []).join(' '); for (const [c, rx] of WS_CLS) if (rx.test(k)) return c; return 'other'; }
const kOf = (r, rx, not) => Object.keys(r || {}).find((k) => rx.test(k) && !(not && not.test(k)));
const numOf = (v) => (typeof v === 'number' ? v : isNumLike(v) ? Number(v) : null);
// المطالبات ⇒ {n, by_status, by_type, sums, unpaid, list: [{no: …1234, type, period, status, amount, paid, due, date}]}
// (V4.981) خانات طباعة المطالبة (نفس خانات نافذة الطباعة على المنصة: Bn في main.chunk) — الرقم الكامل لازم للسداد من البنك/القنوات التانية
export function claimPrint(r) {
  const g = (k) => { const v = r[k]; return v == null ? '' : typeof v === 'object' ? String(v.name || v.label || v.key || v.code || '') : String(v); }, o = {}, no = claimNo(r); if (!/^claim_number$/.test(Object.keys(r).find((x) => /^claim_?(no|num)/i.test(x)) || '')) return o;
  if (/^[\w-]{4,40}$/.test(no)) o.cn = no; for (const [a, k] of [['pf', 'tax_period_from'], ['pt', 'tax_period_to']]) { const d = odDate(r[k]); if (d) o[a] = d; }
  for (const [a, k] of [['rt', 'registration_payment_type'], ['cur', 'claim_currency']]) { const v = mask(g(k) || (a === 'cur' ? g('currency') : '')).slice(0, 40); if (v) o[a] = v; } if (r.allow_partial_payment === true || Number(r.allow_partial_payment) === 1) o.pp = 1; return o;
}
// (V5.016) إخطار السداد جاي جوه المطالبة نفسها (payment_receipt) — نفس خانات wsPayRow · الشكل الحقيقي للمسددة لسه ما اتشافش ⇒ أسماء الخانات بتتسجل في claims.prk
export const claimPr = (r) => { const q = r && r.payment_receipt, L = (Array.isArray(q) ? q : [q]).filter((x) => x && typeof x === 'object').slice(0, 6); return L.length ? { pr: L.map((x) => wsPayRow(x, WS_RIN)) } : {}; };
export function wsClaims(rows) {
  const R0 = (rows || []).filter((r) => r && typeof r === 'object'); if (!R0.length) return { n: 0 };
  const f = R0[0], K = { no: kOf(f, /claim.?(no|num|id|ref)|demand.?(no|id)|^(no|number|ref|reference|claimNumber)$/i), type: kOf(f, /tax.?type|taxtype|revenue|^type(name|desc)?$|category|form/i),
    period: kOf(f, /period|month/i), status: kOf(f, /pay(ment)?.?status|status|state/i, /date/i), amount: kOf(f, /amount|amt|total|value|outstanding|remain|net/i, /paid|date|status/i), paid: kOf(f, /paid/i, /date|status|^is_/i), rest: kOf(f, /^due_?amount|^remain/i), item: kOf(f, /^payment_?item(_?name)?$/i), exp: kOf(f, /^is_?expired$/i),
    due: kOf(f, /due.?date|deadline|expir/i), date: kOf(f, /creat|issue|date/i, /due|expir|^can_/i) };
  const L = R0.map((r) => ({ no: K.no ? t4(r[K.no]) : '', type: K.type ? mask(String(r[K.type] == null ? '' : r[K.type])).slice(0, 40) : '', period: K.period ? (odDate(r[K.period]) || safeCode(r[K.period])) : '',
    status: K.status ? mask(String(r[K.status] == null ? '' : r[K.status])).slice(0, 30) : '', amount: K.amount ? numOf(r[K.amount]) : null, paid: K.paid ? numOf(r[K.paid]) : null, due: K.due ? odDate(r[K.due]) : '', date: K.date ? odDate(r[K.date]) : '', ...claimPrint(r), ...(K.item && r[K.item] ? { item: mask(String(r[K.item])).slice(0, 60) } : {}), ...(K.exp && (r[K.exp] === true || r[K.exp] === 1) ? { exp: 1 } : {}), ...claimPr(r) }))
    .map((x, i) => { const q = K.rest ? numOf(R0[i][K.rest]) : null; return q == null || x.amount == null || x.paid != null ? x : { ...x, paid: Math.round((x.amount - q) * 100) / 100 }; });   // (V4.978) المنصة الحقيقية: claim_amount/due_amount/is_paid ⇒ المسدد = المبلغ − المتبقي
  const sum = (k) => Math.round(L.reduce((s, x) => s + (Number(x[k]) || 0), 0) * 100) / 100;
  const unpaid = L.filter((x) => (x.paid != null && x.amount != null ? x.paid < x.amount : /غير|لم|unpaid|pending|open|مستحق/i.test(x.status))).length;
  const p1 = R0.map((r) => (Array.isArray(r.payment_receipt) ? r.payment_receipt[0] : r.payment_receipt)).find((x) => x && typeof x === 'object');
  return { n: L.length, keys: K, ...(p1 ? { prk: Object.keys(p1).slice(0, 40) } : {}), by_status: cnt(L, (x) => x.status), by_type: cnt(L, (x) => x.type), sums: { amount: sum('amount'), paid: sum('paid') }, unpaid, list: L.sort((a, b) => ((b.paid != null && b.amount != null && b.paid < b.amount) - (a.paid != null && a.amount != null && a.paid < a.amount)) * (L.length > 200 ? 1 : 0) || (b.date || b.due || '').localeCompare(a.date || a.due || '')).slice(0, 200) };
}
export function wsSubs(rows) {
  const R0 = (rows || []).filter((r) => r && typeof r === 'object'); if (!R0.length) return { n: 0 }; const f = R0[0], today = cairoToday();
  const K = { name: kOf(f, /name|title|service|package|type|اسم/i, /user|company|taxpayer/i), status: kOf(f, /status|state|active/i, /date/i), start: kOf(f, /start|from|begin/i), end: kOf(f, /end|expir|to$|until|valid.?to/i) };
  const L = R0.map((r) => { const end = K.end ? odDate(r[K.end]) : ''; return { name: K.name ? mask(String(r[K.name] == null ? '' : r[K.name])).slice(0, 50) : '', status: K.status ? mask(String(r[K.status])).slice(0, 20) : '', start: K.start ? odDate(r[K.start]) : '', end, days_left: end ? Math.round((Date.parse(end) - Date.parse(today)) / 864e5) : null }; });
  return { n: L.length, keys: K, list: L.sort((a, b) => (a.end || '9').localeCompare(b.end || '9')).slice(0, 20), next_end: (L.filter((x) => x.end && x.end >= today).sort((a, b) => a.end.localeCompare(b.end))[0] || {}).end || '' };
}
export function wsNotifs(rows) {
  const R0 = (rows || []).filter((r) => r && typeof r === 'object'); if (!R0.length) return { n: 0 }; const f = R0[0];
  const K = { title: kOf(f, /title|subject|message|text|body|عنوان/i), date: kOf(f, /date|created|time|sent/i), read: kOf(f, /read|seen|opened/i), type: kOf(f, /type|category|priority/i) };
  const L = R0.map((r) => ({ title: K.title ? mask(String(r[K.title] == null ? '' : r[K.title]).replace(/<[^>]+>/g, ' ')).slice(0, 80) : '', date: K.date ? odDate(r[K.date]) : '', read: K.read ? !!r[K.read] : null, type: K.type ? mask(String(r[K.type])).slice(0, 30) : '' }));
  return { n: L.length, keys: K, unread: L.filter((x) => x.read === false).length, by_type: cnt(L, (x) => x.type), latest: L.sort((a, b) => (b.date || '').localeCompare(a.date || '')).slice(0, 10) };
}
// كل ردود JSON المتسجّلة ⇒ api (الشكل) + agg (أكبر رد لكل نوع)
export function wsAgg(entries) {
  const api = [], best = {};
  for (const [p, x] of entries) {
    const it = wsItems(x.j), one = !it && x.j && typeof x.j === 'object' ? (x.j.data && typeof x.j.data === 'object' ? x.j.data : x.j) : null, rows = it || (one ? [one] : []), keys = colsOf(rows.filter((r) => r && typeof r === 'object')).slice(0, 30), cls0 = wsClass(p, keys), cls = cls0 === 'payments' && keys.some((k) => /^claim_?(no|num)/i.test(k)) ? 'claims' : cls0;   // (V4.978) /company/:id/payment = قايمة المطالبات نفسها
    api.push({ p, st: x.st, cls, n: it ? it.length : one ? 1 : 0, keys, sample: rows.slice(0, 2).filter((r) => r && typeof r === 'object').map(redactRow) });
    if (it && !rows.length && cls === 'claims' && !best[cls]) best[cls] = { p, rows };   // (975) اتقرت وفاضية ≠ ما اتقرتش
    if (rows.length && (!best[cls] || rows.length > best[cls].rows.length)) best[cls] = { p, rows };
  }
  const agg = {};
  for (const [cls, b] of Object.entries(best)) agg[cls] = { src: b.p, ...(cls === 'claims' ? wsClaims(b.rows) : cls === 'subscriptions' ? wsSubs(b.rows) : cls === 'notifications' ? wsNotifs(b.rows) : aggGeneric(b.rows)) };
  return { api: api.slice(0, 50), agg };
}
// اسم الشركة/المستخدم من ردود JSON ⇒ أسرار (ما تظهرش في أي مخرجات)
function wsSecrets(j, d = 0) {
  if (!j || typeof j !== 'object' || d > 4) return;
  for (const [k, v] of Object.entries(Array.isArray(j) ? j.slice(0, 200) : j)) {
    if (v && typeof v === 'object') { wsSecrets(v, d + 1); continue; }
    if (typeof v === 'string' && /^(ال)?(ممول(ون|ين)?|ضريبة|ضرائب|محاسب|مفوض|مدير|مستخدم|مندوب|taxpayer|admin|owner|user)$/i.test(v.trim())) continue;   // (V4.978) أسماء الأدوار مش أسرار (كانت بتشوّه التقرير)
    if (typeof v === 'string' && /name|اسم|email|mail|phone|mobile|address|national|nid|tin|registration/i.test(k) && v.trim().length >= 4 && !/payment_?type|tax_?type/i.test(k) && !/^[^0-9]{0,24}(ضريب|مضاف|الدخل|دخل|مرتبات|خصم|دمغ|الشهداء)[^0-9]{0,24}$/.test(v.trim())) {   // (981) أسماء أنواع الضريبة مش أسرار (كانت بتتحول ***)
      addSecret(v.trim()); const w = v.trim().split(/\s+/); for (let i = 0; i + 1 < w.length; i++) if ((w[i] + ' ' + w[i + 1]).length >= 7) addSecret(w[i] + ' ' + w[i + 1]); }
  }
}
const wsSettle = async (ms = 12000) => { await page.waitForLoadState('networkidle', { timeout: ms * MS }).catch(() => {}); await sleep(400 * MS); };
// نافذة «تنويه» أول زيارة ⇒ نسجّل نصها واختياراتها ونقفلها بـ«إغلاق» من غير ما نعلّم المربع
async function wsNotice() {
  const N = { seen: false };
  const dlg = await firstVisible(['[role="dialog"]', '[role="alertdialog"]', '.modal.show', '.modal[style*="block"]', '.mat-dialog-container', '.mat-mdc-dialog-container', '.p-dialog', '.ant-modal', '.swal2-popup']);
  if (!dlg) return N;
  N.seen = true;
  const info = await dlg.el.evaluate((e) => { const t = (x) => String((x && (x.innerText || x.textContent)) || '').replace(/\s+/g, ' ').trim();
    return { title: t(e.querySelector('h1, h2, h3, h4, h5, .modal-title, [class*="title"]') || e).slice(0, 80), text: t(e).slice(0, 400),
      checks: [...e.querySelectorAll('input[type="checkbox"], [role="checkbox"]')].map((c) => t(c.closest('label') || c.parentElement).slice(0, 80) || c.name || c.id), buttons: [...e.querySelectorAll('button, a, [role="button"]')].map((b) => (t(b) || b.getAttribute('aria-label') || '').slice(0, 30)).filter(Boolean).slice(0, 8) }; }).catch(() => null);
  if (info) { N.title = mask(info.title); N.text = mask(info.text); N.checks = info.checks.map(mask); N.buttons = info.buttons.map(mask); }
  const cb = dlg.el.locator('button, [role="button"], a').filter({ hasText: /^\s*(إغلاق|اغلاق|غلق|Close|×|✕)\s*$/ }).first();
  if (await cb.isVisible().catch(() => false)) { await cb.click({ timeout: 5000 }).catch(() => {}); N.by = 'close-button'; }
  else { const x = dlg.el.locator('[aria-label*="close" i], [aria-label*="إغلاق"], .btn-close, .close').first(); if (await x.isVisible().catch(() => false)) { await x.click({ timeout: 5000 }).catch(() => {}); N.by = 'close-icon'; } else { await page.keyboard.press('Escape').catch(() => {}); N.by = 'escape'; } }
  N.closed = !!(await waitFor(async () => !(await dlg.el.isVisible().catch(() => false)), 4000)); N.checkbox_ticked = false;
  return N;
}
// روابط الصفحة (والقوايم المنسدلة) ⇒ [{t, href (للتنقّل جوه الكود بس), host, p, target}]
async function wsLinks() {
  return (await page.evaluate(() => { const vis = (e) => !!(e.offsetWidth || e.offsetHeight), t = (e) => String(e.innerText || e.textContent || e.getAttribute('aria-label') || e.title || '').replace(/\s+/g, ' ').trim().slice(0, 80);
    return [...document.querySelectorAll('a[href], [role="menuitem"], nav button, header button, aside button, .sidebar button, [class*="menu"] button, [class*="nav"] button')].filter(vis).map((a) => ({ t: t(a), href: a.href || '', target: a.target || '', tag: a.tagName.toLowerCase() })).filter((x) => x.t || x.href).slice(0, 150); }).catch(() => [])).map((l) => { const ci = /\/company\/([^/?#]+)/i.exec(l.href || ''); if (ci) addSecret(decodeURIComponent(ci[1]));   /* معرّف الشركة ⇒ سر */ let p = ''; try { const u = new URL(l.href); p = wsPath(u.pathname) + (u.hash ? wsPath(u.hash.split('?')[0]) : ''); } catch { /* */ } return { ...l, t: mask(l.t), host: l.href ? wsHostOf(l.href) : '', p }; });
}
async function wsMenu() {
  const all = new Map(), add = (L, via) => { for (const l of L) { const k = l.t + '|' + l.href; if (!all.has(k)) all.set(k, { ...l, via }); } };
  add(await wsLinks(), 'page');
  const tg = page.locator('[aria-haspopup="true"], [aria-haspopup="menu"], .dropdown-toggle, [mat-menu-trigger-for], [ng-reflect-menu], [data-bs-toggle="dropdown"], [data-toggle="dropdown"]');
  const n = Math.min(await tg.count().catch(() => 0), 12); const opened = [];
  for (let i = 0; i < n && !timedOut; i++) {
    const el = tg.nth(i); if (!(await el.isVisible().catch(() => false))) continue; const tx = mask(((await el.innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim()).slice(0, 60);
    if (DANGER.test(tx) || /خروج|logout|log ?off/i.test(tx)) continue;
    await el.click({ timeout: 4000 }).catch(() => {}); await sleep(600 * MS); const L = await wsLinks(); add(L, 'menu:' + tx); opened.push(tx);
    await page.keyboard.press('Escape').catch(() => {}); await sleep(200 * MS);
  }
  return { list: [...all.values()], opened };
}
// زرار/رابط تحويل من غير href ⇒ الضغط مع تسجيل التنقّل لبرّه (اللي بيتمنع في الحارس) — أو تاب جديد بيتقفل
async function wsHandoffClick(loc, t) {
  const H = { t, via: 'click' }; WSH = []; const before = page.url();
  const pop = ctx.waitForEvent('page', { timeout: 5000 * MS }).catch(() => null);
  await loc.click({ timeout: 5000 }).catch((e) => { H.err = safeErr(e); });
  const np = await pop; await sleep(1500 * MS);
  if (np) { H.new_tab = true; try { H.tab_host = wsHostOf(np.url()); } catch { /* */ } await np.close().catch(() => {}); }
  H.nav = WSH.slice(0, 5); WSH = null;
  if (page.url() !== before) { H.after = wsHostOf(page.url()) + wsPath(new URL(page.url()).pathname); if (hostKind(page.url()) !== 'ws') await page.goto(before, { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {}); }
  return H;
}
const wsPageRec = (via, t, m) => ({ via, t, path: (() => { try { return wsPath(new URL(page.url()).pathname); } catch { return ''; } })(), title: m && m.title, heads: m && m.heads, tabs: m && m.tabs, tables: m && m.tables, labels: m && m.labels && m.labels.slice(0, 30), buttons: m && m.buttons && m.buttons.slice(0, 30), danger: m && m.danger_buttons, dialogs: m && m.dialogs, text_len: m && m.text_len });
// (975) كارت/صف الشركة برقم التسجيل ⇒ data-smco (من غير ضغط)
const wsPickCo = () => waitFor(() => page.evaluate((rin) => { const vis = (e) => !!(e.offsetWidth || e.offsetHeight), t = (e) => String(e.innerText || '').replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[\s\-–.]/g, '');
      const hit = [...document.querySelectorAll('main *, [role="main"] *, body *')].filter((e) => vis(e) && t(e).includes(rin) && ![...e.children].some((c) => t(c).includes(rin)) && !e.closest('header, nav'))[0]; if (!hit) return '';
      const box = hit.closest('a, button, tr, [role="row"], [role="button"], [role="listitem"], li, [class*="card" i], [class*="item" i]') || hit;
      const inn = [...box.querySelectorAll('a, button, [role="button"]')].filter((b) => vis(b) && !/حذف|إلغاء|الغاء|تعديل|ربط|دفع|سداد|تقديم|إضافة|اضافة|delete|edit|remove|link/i.test((b.innerText || '') + ' ' + (b.getAttribute('aria-label') || '') + ' ' + (b.title || '')))[0];
      (inn || box).setAttribute('data-smco', '1'); return inn ? 'button' : 'row'; }, WS_RIN).catch(() => ''), 15000);
async function exploreWs(cred) {
  const P = R.portals.ws = { url: WS_URL.replace(/[?#].*$/, ''), t0: Date.now() - T0, pages: [], services: {}, login: {}, tm: {}, ws: {} }, W = P.ws;
  let tq = Date.now(); const lap = (k) => { const n = Date.now(); P.tm[k] = (P.tm[k] || 0) + (n - tq); tq = n; };
  const r = await page.goto(WS_URL, { waitUntil: 'domcontentloaded', timeout: 60000 }).catch((e) => { P.goto_err = safeErr(e); return null; });
  P.http = r ? r.status() : 0;
  const onWs = async () => hostKind(page.url()) === 'ws' && !(await firstVisible(PW_SELS)) && (await page.evaluate(() => !!(document.body && document.body.innerText.trim().length > 20)).catch(() => false));
  const first = await waitFor(async () => (await firstVisible(PW_SELS)) ? 'pw' : (await onWs()) ? 'app' : null, 30000);
  P.first = first || 'none'; P.at_host = wsHostOf(page.url()); lap('open');
  if (first === 'pw') {
    P.sso = 'not-carried'; P.login.realm = (() => { try { return (new URL(page.url()).pathname.match(/\/realms\/([^/]+)/) || [])[1] || ''; } catch { return ''; } })(); P.login.auth_host = wsHostOf(page.url());
    if (!cred) { P.login.st = 'skipped'; return P; }
    log('ws: login page (realm=' + P.login.realm + ') ⇒ login once');
    if (!(await login(cred.user, cred.pw, P.login))) { log('ws: ' + P.login.st); return P; }
    await waitFor(onWs, 30000); lap('login');
  } else if (first === 'app') { P.sso = 'carried'; P.login.st = 'sso'; } else { P.login.st = 'unknown'; P.diag = await pageMap(); W.at = wsHostOf(page.url()); log('ws: neither login nor app'); return P; }
  await wsSettle(); P.login.ms = Date.now() - T0 - P.t0;
  // (V5.015 · 30/12) الصفحة فتحت وسيرفر بياناتها ما ردّش على ولا طلب ⇒ إعادة تحميل مرتين بفاصل، وبعدها نسجّل السبب بدل قراءة فاضية
  if (!WSN.size) { W.api_try = []; for (const ms of [15000, 30000]) { if (WSN.size || timedOut || Date.now() - T0r > LIMIT - 3 * 60e3) break; await sleep(ms * MS); await page.reload({ waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => {}); await wsSettle(); await waitFor(async () => WSN.size > 0, 15000); W.api_try.push(WSN.size); }
    W.fail = [...WSF.entries()].slice(0, 12).map(([k, n]) => k + ' ×' + n); if (!WSN.size) { W.api_down = true; log('ws: data API did not answer'); } }
  W.title = mask(await page.title().catch(() => '')).slice(0, 100);
  W.brand = (await page.evaluate(() => { const vis = (e) => !!(e.offsetWidth || e.offsetHeight); const o = [];
    for (const e of document.querySelectorAll('header h1, header h2, .navbar-brand, [class*="brand"], [class*="logo"], h1')) if (vis(e)) o.push(String(e.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 80));
    for (const i of document.querySelectorAll('img[alt]')) if (vis(i) && /ممول|بوابة|منصة|portal|workspace|ETA|الضرائب/i.test(i.alt)) o.push(i.alt.slice(0, 80));
    return [...new Set(o.filter(Boolean))].slice(0, 8); }).catch(() => [])).map(mask);
  W.notice = await wsNotice(); lap('notice');
  const home = await pageMap(); P.pages.push(wsPageRec('start', '', home)); await shot('ws-home');
  const M = await wsMenu(); W.menu_opened = M.opened; lap('menu');
  W.menu = M.list.map((l) => ({ t: l.t, host: l.host, p: l.p, target: l.target || undefined, via: l.via, danger: DANGER.test(l.t) || undefined })).slice(0, 90);
  W.handoff = W.menu.filter((l) => l.host && l.host !== 'ws' && l.host !== HOSTS.ws[0]);
  // صفحات القايمة (GET بالرابط) — نفس الموقع بس، من غير أي رابط شكله فعل (سداد/حذف/…) إلا لو اسمه قراءة واضحة
  const seen = new Set([wsPath(new URL(page.url()).pathname)]), readable = (L) => L.filter((l) => l.href && hostKind(l.href) === 'ws' && (!DANGER.test(l.t) || WS_READ_OK.test(l.t)) && (!/سداد|دفع|خروج|logout/i.test(l.t) || /^(المطالبات|حالة)[^]*السداد$/.test(l.t))), raw = readable(M.list);
  let company = M.list.find((l) => l.href && /\/workspace\/company\/[^/?#]+/i.test(l.href));
  const crawl = async (raw, via) => { for (const l of raw) {
    if (timedOut || Date.now() - T0r > LIMIT - 60e3 || P.pages.length >= Math.min(MAX_PAGES, 25)) break;
    let k = ''; try { const u = new URL(l.href); k = wsPath(u.pathname) + (u.hash ? wsPath(u.hash.split('?')[0]) : ''); } catch { continue; } if (seen.has(k)) continue; seen.add(k);
    try { await page.goto(l.href, { waitUntil: 'domcontentloaded', timeout: 45000 }); await wsSettle(); if ((await wsNotice()).seen) W.notice_again = (W.notice_again || 0) + 1;
      const m = await pageMap(); P.pages.push(wsPageRec(via, l.t, m)); await shot('ws-' + k);
      if (!company) { const L2 = await wsLinks(); company = L2.find((x) => x.href && /\/workspace\/company\/[^/?#]+/i.test(x.href)); }
    } catch (e) { P.pages.push({ via, t: l.t, err: safeErr(e) }); }
  } };
  await crawl(raw, 'menu');
  lap('pages');
  // صفحة الشركة + زرار منظومة المرتبات + روابط التحويل
  const HO = W.handoff_click = [];
  const tryHandoff = async (where) => {
    const L = page.locator('a, button, [role="button"], [role="menuitem"]'); const n = Math.min(await L.count().catch(() => 0), 300);
    for (let i = 0; i < n && HO.length < 6 && !timedOut; i++) { const el = L.nth(i); if (!(await el.isVisible().catch(() => false))) continue; const tx = ((await el.innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim(); if (!WS_HANDOFF.test(tx) || tx.length > 80 || HO.some((h) => h.t === mask(tx))) continue;
      const href = await el.getAttribute('href').catch(() => null), tgt = await el.getAttribute('target').catch(() => null);
      if (href && !/^(#|javascript:)/i.test(href)) { let abs = ''; try { abs = new URL(href, page.url()).href; } catch { /* */ } if (hostKind(abs) === 'ws') continue; HO.push({ t: mask(tx), where, via: 'href', host: wsHostOf(abs), p: (() => { try { return wsPath(new URL(abs).pathname); } catch { return ''; } })(), q: (() => { try { return [...new URL(abs).searchParams.keys()].slice(0, 8); } catch { return []; } })(), target: tgt || undefined }); continue; }
      HO.push({ ...(await wsHandoffClick(el, mask(tx))), where }); await wsSettle(6000);
    }
  };
  // (975) اختيار الشركة: رابط /company/ أو كارت/صف فيه رقم التسجيل بتاع المهمة (الحساب ممكن يكون عليه أكتر من شركة) — أي كتابة ممنوعة في الحارس
  let coHow = company ? 'href' : ''; const pre = [];
  if (!company && WS_RIN && !timedOut) {
    await page.goto(WS_URL, { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {}); await wsSettle(); await wsNotice();
    const how = await wsPickCo();
    if (how) { const p0 = page.url(); pre.push(...WSJ.entries()); WSJ.clear(); WSPG = null; await page.locator('[data-smco="1"]').first().click({ timeout: 5000 }).catch(() => {}); await sleep(800 * MS); await wsSettle(); if (hostKind(page.url()) === 'ws') { coHow = how; company = { t: 'card', href: page.url() !== p0 ? page.url() : '', opened: true }; } }
    else W.company_why = 'rin-not-on-page';
  } else if (company) { pre.push(...WSJ.entries()); WSJ.clear(); WSPG = null; }
  W.company_how = coHow; { const ci = /\/company\/([^/?#]+)/i.exec((company && company.href) || ''); if (ci && ci[1].length >= 5) addSecret(ci[1]); }
  if (company && !timedOut) {
    try { if (!company.opened) await page.goto(company.href, { waitUntil: 'domcontentloaded', timeout: 45000 }); await wsSettle(); await wsNotice(); const m = await pageMap(); W.company = wsPageRec('company', company.t, m); P.pages.push(W.company); await shot('ws-company');
      const M2 = await wsMenu(), tabs = page.locator('[role="tab"], [role="menuitem"], button, a:not([href]), [role="button"]'), nT = Math.min(await tabs.count().catch(() => 0), 120), done = new Set();   // (975) شاشات الشركة نفسها: المطالبات/الرصيد/المدفوعات…
      for (let i = 0; i < nT && done.size < 8 && !timedOut; i++) { const el = tabs.nth(i); if (!(await el.isVisible().catch(() => false))) continue; const tx = ((await el.innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim();
        if (!tx || tx.length > 45 || done.has(tx) || !/المطالبات|الالتزامات|رصيد|المدفوعات|حالة السداد|الاشتراكات|الإشعارات/.test(tx) || /^سداد|ادفع|سدد|إنشاء|انشاء|حذف|إلغاء|الغاء|إضافة|اضافة|تحت الحساب/.test(tx)) continue;
        done.add(tx); const b4 = page.url(); await el.click({ timeout: 4000 }).catch(() => {}); await sleep(500 * MS); await wsSettle(6000); P.pages.push(wsPageRec('co-tab', mask(tx), await pageMap()));
        if (hostKind(page.url()) !== 'ws') await page.goto(b4, { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {}); }
      W.company_tabs = [...done].map(mask); W.claims_pages = await wsMorePages(); W.pays = await wsPays().catch((e) => ({ err: safeErr(e) }));
      if (company.href && page.url() !== company.href) { await page.goto(company.href, { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {}); await wsSettle(); }
      await tryHandoff('company'); await crawl(readable(M2.list), 'co-menu'); }
    catch (e) { W.company = { err: safeErr(e) }; }
  } else W.company = { none: true };
  if (!timedOut && HO.length < 3) { await page.goto(WS_URL, { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {}); await wsSettle(); await wsNotice(); await tryHandoff('dashboard'); }
  lap('handoff'); if (!W.claims_pages && WSPG) W.claims_pages = await wsMorePages(); if (!W.pays && WSPG) W.pays = await wsPays().catch((e) => ({ err: safeErr(e) }));
  const A = wsAgg([...WSJ.entries()]), A0 = wsAgg(pre); W.api = A.api.concat(A0.api.map((a) => ({ ...a, pre: true }))).slice(0, 60);
  W.agg = { ...A0.agg, ...A.agg }; if (coHow) for (const k of ['claims', 'payments', 'balance']) if (!A.agg[k] && coHow !== 'href') delete W.agg[k];   // (975) أرقام الشركة بس
  W.net = [...WSN.entries()].slice(0, 60).map(([k, n]) => k + (n > 1 ? ' ×' + n : '')); W.write_paths = [...new Set(R.blocked_writes.filter((b) => b.host === 'ws').map((b) => b.m + ' ' + b.p))].slice(0, 20);
  W.hosts_seen = Object.keys(R.thirdparty).filter((h) => /\.eta\.gov\.eg$/i.test(h) && !HOSTS.ws.includes(h)).slice(0, 20);
  W.writes_blocked = R.blocked_writes.filter((b) => b.host === 'ws').length;
  W.logout = { ui: 'none', note: 'الخروج من الموقع ده مش متجرّب (زرار «خروج» بيتسجّل بس) — الجلسة بتتقفل مع المتصفح + خروج موقع الإقرارات' };
  P.ms = Date.now() - T0 - P.t0;
  return P;
}

const withFmt = (u) => (/[?&]\$format=/.test(u) ? u : u + (u.includes('?') ? '&' : '?') + '$format=json');
// (903) pages: القوايم الطويلة بتيجي صفحات (__next) ⇒ نكمّلها بـGET على نفس المسار ونفس الموقع بس (الـorigin من طلبنا إحنا مش من الرد) · صفحة فشلت/أكتر من 25 ⇒ more = القراءة ناقصة
function nextUrl(u, next) { try { const a = new URL(u, page.url()), b = new URL(String(next), a); return decodeURIComponent(b.pathname) === decodeURIComponent(a.pathname) && b.search ? a.origin + a.pathname + b.search : ''; } catch { return ''; } }
async function readSet(u, pages) {
  const r = await pageGet(withFmt(u), 'application/json'); const rec = { st: r.st };
  if (r.st !== 200) { rec.why = 'http-' + r.st; try { const j = JSON.parse(r.t); const m = j && j.error && j.error.message; rec.msg = mask(String((m && (m.value || m)) || '')).slice(0, 120); } catch { if (r.t) rec.msg = mask(String(r.t).replace(/<[^>]+>/g, ' ')).slice(0, 80); } return { rec, rows: [] }; }
  let d; try { d = JSON.parse(r.t).d; } catch { rec.why = 'not-json'; rec.ct = String(r.ct || '').split(';')[0]; return { rec, rows: [] }; }
  const rows = d && Array.isArray(d.results) ? d.results : d && typeof d === 'object' ? [d] : [];
  let nx = d && d.__next; if (pages) { let k = 1; const seen = new Set(); while (nx && k < 25 && !timedOut) { const v = nextUrl(u, nx); if (!v || seen.has(v)) break; seen.add(v); const q = await pageGet(withFmt(v), 'application/json'); let e = null; try { e = q.st === 200 ? JSON.parse(q.t).d : null; } catch { /* */ } if (!e || !Array.isArray(e.results)) break; rows.push(...e.results); nx = e.__next; k++; } if (k > 1) rec.pages = k; }
  rec.n = rows.length; if (d && d.__count !== undefined) rec.count = Number(d.__count); if (nx) rec.more = true;
  rec.cols = colsOf(rows); rec.sample = rows.slice(0, 2).map(redactRow);
  return { rec, rows };
}
const FI_LIKE = /^(Get|Request|Submit|Unlock|Create|Update|Delete|Post|Send|Approve|Sign|Clear|Change|Set|Save|Cancel|Lock|Release|Check|Validate)[A-Z]/;
// رقم تسجيل الشركة في صف الحساب: 'same' | 'diff' (خانة رقم ضريبي صريحة بس: TIN/TaxNumber/STCD1…) | 'na' (مفيش خانة صريحة — خانات «التسجيل» العامة مش دليل اختلاف) — رقم الحساب نفسه (AccountID) مش رقم تسجيل فاختلافه مش دليل
export function acctTin(row, rin) {
  if (!row || !/^\d{9}$/.test(rin || '')) return 'na'; const dg = (v) => String(v == null || typeof v === 'object' ? '' : v).replace(/[٠-٩]/g, (c) => '٠١٢٣٤٥٦٧٨٩'.indexOf(c)).replace(/[\s\-–.]/g, '').replace(/^0+(?=\d{9}$)/, '');
  const E = Object.entries(row).filter(([k]) => k !== '__metadata'); if (E.some(([, v]) => dg(v) === rin)) return 'same';
  return E.some(([k, v]) => /(^|_)(tin|rin|stcd1?|tax_?(id|no|num|number)|tax_?payer_?(tin|no|num|number)|tax_?identification_?(no|num|number))$/i.test(k.replace(/([a-z])([A-Z])/g, '$1_$2')) && /^\d{9}$/.test(dg(v))) ? 'diff' : 'na';
}
// الحساب بتاع شركة المهمة: أكتر من حساب ⇒ اللي رقمه مطابق (مش الأول) · مفيش مطابق وفيه رقم صريح مختلف ⇒ 'diff' · ولا رقم صريح ⇒ الأول ('na')
export function acctPick(rows, rin) { const L = (rows || []).filter((x) => x && x.AccountID), T = L.map((x) => acctTin(x, rin)), i = T.indexOf('same'); return { row: L[i < 0 ? 0 : i] || null, tin: i >= 0 ? 'same' : T.includes('diff') ? 'diff' : 'na', n: L.length }; }
async function readAccount(ERP) { let a = await readSet(ERP + 'Accounts?$top=50'); if (a.rec.st !== 200 || !a.rows.length) a = await readSet(ERP + 'Accounts?$top=1'); return { ...a, ...acctPick(a.rows, WS_RIN) }; }
async function deepRead(P, key, url) {
  const origin = new URL(url).origin, OD = origin + '/sap/opu/odata/sap/', ERP = OD + 'ERP_FMCA_MC_SRV/', t0 = Date.now();
  const D = P.deep = { sets: {}, agg: {}, captured: [...CAP[key].keys()].slice(0, 40) };
  // الحساب: Accounts (القيمة في الذاكرة بس + سر) — احتياطي: من نداءات الواجهة Accounts('…')
  let A = ''; const a = await readAccount(ERP); D.sets.account = { st: a.rec.st, n: a.rec.n, why: a.rec.why };
  for (const x of a.rows) { addSecret(String(x.AccountID || '')); nameSecrets(x); } if (a.row) A = String(a.row.AccountID);
  if (!A) for (const u of CAP[key].values()) { const m = /Accounts\('([^']+)'\)/.exec(decodeURIComponent(u)); if (m) { A = m[1]; break; } }
  addSecret(A); D.acct = !!A;
  // (903) الحساب لازم يبقى حساب شركة المهمة: لو Accounts رجّع رقم تسجيل ومختلف ⇒ وقف من غير ما نقرا ولا نسجّل حاجة. ما رجّعهوش ⇒ 'na' (أسماء الخانات بس في التقرير)
  D.sets.account.tin = a.tin; if (D.sets.account.tin === 'na') D.sets.account.cols = colsOf(a.rows).slice(0, 40);
  if (D.sets.account.tin === 'diff') { D.acct_bad = true; R.acct_bad = key; log('account mismatch ' + key); return; }
  const ACC = A ? ERP + "Accounts('" + encodeURIComponent(A) + "')/" : '';
  const specs = [];
  if (ACC) specs.push(['obl_open', ACC + "FilingObligations?$expand=Period&$filter=FormBundleSubmitted%20eq%20''%20and%20ClearingReason%20eq%20''"], ['obl_all', ACC + 'FilingObligations?$expand=Period'],
    ['forms', ACC + 'FormBundles?$select=FormBundleID,FormBundleTypeID,PeriodID,StatusID,StatusText,ReceiptDate'], ['alerts', ACC + 'AccountAlerts'], ['balances', ACC + 'ContractAccounts?$expand=ContractAccountBalance'],
    ['acct_balance', ACC + 'AccountBalance'], ['payments', ACC + 'PaymentDocuments?$top=100'], ['corresp', ACC + 'Correspondences?$top=200']);
  if (ACC && key === 'site') { specs.push(['invoices', ACC + 'Invoices']);   // (V5.015) هل تفاصيل السداد متاحة تحت مفتاح الحساب؟
    try { const md = await pageGet(ERP + '$metadata', 'application/xml'); const m = /<EntityType[^>]*Name="Account"[\s\S]*?<\/EntityType>/.exec(md.t || ''); if (m) D.nav = [...m[0].matchAll(/NavigationProperty[^>]*?Name="([A-Za-z]+)"/g)].map((x) => x[1]).slice(0, 60); D.ents = [...String(md.t || '').matchAll(/<EntityType[^>]*Name="([A-Za-z_]*(?:Pay|Invoice|Clear|Item|Fact|Balance|Transact)[A-Za-z_]*)"[\s\S]*?<\/EntityType>/g)].slice(0, 20).map((x) => [x[1], [...x[0].matchAll(/<Property[^>]*?Name="([A-Za-z0-9_]+)"/g)].map((y) => y[1]).slice(0, 40)]); } catch { /* */ } }
  if (key === 'site') specs.push(['trm', OD + 'ZGW_SEARCHHELPS_MCF_SRV/TRMNotificationSet?$top=200'], ['decl', OD + 'ZGW_SUBSCRIPTION_SPRINT3_SRV/ZAPI_GetDeclarationsSet?$top=50']);
  // نداءات الواجهة نفسها (بالفلاتر/المفاتيح اللي بعتتها) — من غير الـFunction Imports — مؤشرات المرتبات (ZPYC_TAXPAYER_KPI_SRV) من هنا لو الرئيسية طلبتها
  const ent = (u) => { try { return decodeURIComponent(new URL(u).pathname).replace(/^.*\/sap\/opu\/odata\/[^/]+\/[^/]+\//i, '').replace(/\('[^']*'\)|\([^)]*\)/g, '').replace(/\/\$count$/, ''); } catch { return ''; } };
  const have = new Set(specs.map(([, u]) => ent(u) + '|' + (new URL(u).search.includes('$filter') ? 'f' : ''))); let nc = 0, kpi = 0;
  for (const [shape, u] of CAP[key]) {
    if (nc >= 12) break; const ac = /Accounts\('([^']+)'\)/.exec(decodeURIComponent(u)); if (A && ac && ac[1] !== A) continue;   // الواجهة مفتوحة على حساب تاني من حسابات نفس الدخول
    const e = ent(u), last = e.split('/').pop(); if (!e || FI_LIKE.test(last) || /^\$/.test(last)) continue;
    const sig = e + '|' + (new URL(u).search.includes('$filter') ? 'f' : ''); if (have.has(sig)) continue; have.add(sig);
    const isK = /\/ZPYC_TAXPAYER_KPI_SRV\//i.test(u); if (isK) kpi++; specs.push([(isK ? 'kpi:' : 'cap:') + e.slice(0, 50), u.replace(/([?&])\$skip=\d+&?/, '$1').replace(/[?&]$/, '')]); nc++; void shape;
  }
  if (key === 'pay' && !kpi) specs.push(['kpi:KPISet', OD + 'ZPYC_TAXPAYER_KPI_SRV/KPISet']);
  const rows = {}, at0 = new Date().toISOString();   // (903) وقت اللقطة = قبل أول طلب، مش وقت الحفظ
  for (const [name, u] of specs) { if (timedOut || Date.now() - T0 > LIMIT - 45e3) { D.sets[name] = { why: 'skipped' }; continue; } const pg = /^(forms|obl_|invoices)/.test(name); let r = await readSet(u, pg); if (pg && (r.rec.st === 0 || r.rec.st >= 500)) { await sleep(2000 * MS); r = await readSet(u, pg); } D.sets[name] = r.rec; rows[name] = r.rows; }
  { const sn = siteSnap(rows.forms, rows.obl_all, rows.obl_open, D.sets, at0); if (sn) TXSITE[key] = sn; }   // (903)
  // التجميعات
  if (rows.obl_all || rows.obl_open) D.agg.obligations = aggObligations(rows.obl_all || [], rows.obl_open || []);
  if (rows.forms && rows.forms.length) D.agg.forms = aggForms(rows.forms);
  if (key === 'site' && rows.forms && rows.forms.some((f) => f.FormBundleTypeID === 'VTF1')) { try { D.vat_filed = await vatFiled(ERP, rows.forms, 60e3); } catch (e) { D.vat_filed = { list: [], why: { [safeErr(e)]: 1 } }; } }
  if (key === 'pay' && ACC && rows.forms) { try { D.filed = await filedProbe(ACC, rows.forms, OD, A); } catch (e) { D.filed = { err: safeErr(e) }; } }
  if (rows.balances && rows.balances.length) D.agg.balances = aggBalances(rows.balances, rows.acct_balance);
  if (rows.alerts && rows.alerts.length) D.agg.alerts = aggAlerts(rows.alerts);
  if (rows.trm && rows.trm.length) D.agg.trm = aggAlerts(rows.trm);
  if (rows.invoices && rows.invoices.length) D.agg.ledger = aggLedger(rows.invoices, rows.balances);
  if (rows.payments && rows.payments.length) D.agg.payments = aggGeneric(rows.payments);
  if (rows.corresp && rows.corresp.length) D.agg.corresp = { ...aggGeneric(rows.corresp), latest: aggAlerts(rows.corresp).latest.map((x) => ({ date: x.date, type: x.type, title: x.title })).slice(0, 10) };
  const K = Object.keys(rows).filter((k) => /^kpi:/.test(k) && rows[k].length);
  if (K.length) D.agg.kpi = Object.fromEntries(K.map((k) => [k.slice(4), rows[k].slice(0, 12).map((r) => { const o = {}; for (const [kk, v] of Object.entries(r)) { if (kk === '__metadata' || PII_KEY.test(kk) || (v && typeof v === 'object')) continue; o[kk] = isNumLike(v) && !/year|period|id$|type/i.test(kk) ? Math.round(Number(v)) : redactVal(kk, v); } return o; })]));
  D.ms = Date.now() - t0;
  log(key + ': deep ' + Object.keys(D.sets).length + ' sets · ok ' + Object.values(D.sets).filter((x) => x.st === 200).length + ' · agg ' + Object.keys(D.agg).join(','));
}

// ===== (V4.964 · pay964) المرحلة A: «نموذج المرتبات» (payform=U001:1126) — قراءة بنية النموذج الشهري من غير حفظ =====
//  طلب المالك 26/12: رفع إقرار المرتبات لغاية «حفظ مسودة». قبل ما نكتب أي حاجة لازم نعرف شكل النموذج الحقيقي ⇒ الاستكشاف بيفتح صف الالتزام U001 للفترة ⇒ «اختر النموذج» ⇒ «موافق»
//  ⇒ النموذج: التبويبات · الجداول (عنوان العمود + مسار الربط bindingPath) · الخانات (ids) · رافع الملفات (accept) · روابط القالب (xlsx ⇒ عناوين الأعمدة بس) · الموديلات (أسماء + عدد + مفاتيح)
//  · رد FormBundleRules 21 (الملء الأولي) و01 («التحقق» — بيتداس مرة على النموذج زي ما هو) ⇒ شكل FormData (FormId/TableForm/أسماء الخانات ونوعها) + الرسائل (متخفية)
//  · كود التطبيق (Component-preload) ⇒ أسماء دوال الحفظ/التقديم/الرفع + الكيانات + أكواد الخانات · (payprobe=1 بس) «حفظ المسودة» بيتداس والطلب بيتمنع قبل ما يتبعت ⇒ شكله بالأسماء.
//  الحارس: GET + الدخول + UnlockObjects + $batch قراءة + FormBundleRules 21/01 بس (ثوابت U001/UP01 والفترة) — أي حفظ/إنشاء/تعديل ⇒ منع ومتسجّل (would_save) · أي شكل تقديم/توقيع/دفع ⇒ منع (payHardCheck).
let PF = null, PROBE = false, PFV = true; const PFW = [], PFR = {};
const PF_OK_RULES = new Set(['read', 'metadata', 'fi-read', 'unlock', 'rules-21', 'rules-01']);
export function fdShape(txt) {   // FormData (نص JSON) ⇒ [{form, table, n, fields:{name: num|txt|empty}}] — من غير قيم
  let a; try { a = typeof txt === 'string' ? JSON.parse(txt || '[]') : txt; } catch { return { err: 'not-json' }; } if (!Array.isArray(a)) return { err: 'not-array' };
  const G2 = new Map();
  for (const it of a.slice(0, 3000)) { const o = {}; for (const [k, v] of Object.entries(it || {})) o[k.toUpperCase()] = v; const key = String(o.FORMID || '').slice(0, 40) + '|' + String(o.TABLEFORM || '').slice(0, 40);
    const g = G2.get(key) || { form: String(o.FORMID || '').slice(0, 40), table: String(o.TABLEFORM || '').slice(0, 40), n: 0, fields: {} }; g.n++;
    for (const d0 of (Array.isArray(o.DATA) ? o.DATA : []).slice(0, 300)) { const d = {}; for (const [k, v] of Object.entries(d0 || {})) d[k.toUpperCase()] = v; const f = String(d.FIELDNAME || '').slice(0, 40); if (!/^[\w.-]+$/.test(f) || Object.keys(g.fields).length >= 150) continue;
      const v = String(d.FIELDVALUE == null ? '' : d.FIELDVALUE).trim(); const t = v === '' ? 'empty' : /^-?[\d,]+(\.\d+)?$/.test(v) ? 'num' : 'txt'; if (!g.fields[f] || g.fields[f] === 'empty') g.fields[f] = t; }
    G2.set(key, g); }
  return [...G2.values()].slice(0, 30);
}
const msgShape = (txt) => { let a = []; try { a = JSON.parse(txt || '[]'); } catch { return []; } return (Array.isArray(a) ? a : []).slice(0, 80).map((m0) => { const m = {}; for (const [k, v] of Object.entries(m0 || {})) m[k.toUpperCase()] = v; return { f: String(m.FIELDNAME || '').slice(0, 40), ty: String(m.MESSAGETYPE || m.TYPE || '').slice(0, 3), form: String(m.FORMID || '').slice(0, 20), t: mask(String(m.MESSAGETEXT || m.MESSAGE || '')).replace(/[\u0600-\u06FF]{2,}\s+[\u0600-\u06FF]{2,}\s+[\u0600-\u06FF]{2,}(\s+[\u0600-\u06FF]{2,})?(?=\s*(غير|$))/g, '<اسم>').slice(0, 90) }; }); };
// شكل طلب كتابة اتمنع (would_save) — الأسماء بس
function writeShape(m, u, rq, why) {
  const ct = String(rq.headers()['content-type'] || ''), body = rq.postData() || ''; const hx = Object.entries(rq.headers()).find(([k]) => /^x-http-method$/i.test(k));
  const one = (mm, url, b, xm) => { const o = { m: mm + (xm ? '/' + xm : ''), p: pathShape(String(url || '').split('?')[0]).replace(/^.*\/sap\/opu\/odata\/sap\//, '') }; let d = null; try { const j = JSON.parse(b || '{}'); d = j && j.d ? j.d : j; } catch { /* */ }
    if (d && typeof d === 'object') { o.keys = Object.keys(d).filter((k) => k !== '__metadata').slice(0, 30); for (const k of ['StatusID', 'RuleID', 'FormBundleTypeID', 'RevenueType', 'FormProcess']) if (typeof d[k] === 'string') o[k] = safeCode(d[k]); if (typeof d.FormData === 'string') o.fd = fdShape(d.FormData); if (d.FormBundleID !== undefined) o.has_id = !!d.FormBundleID; }
    return o; };
  const out = { why, host: 'pay', ops: [] };
  if (/\$batch$/i.test(u.pathname)) { for (const o of (G.parseBatchLoose(body, ct) || []).slice(0, 8)) { const h = Object.entries(o.headers || {}).find(([k]) => /^x-http-method$/i.test(k)); out.ops.push(one(String(o.m || o.method || ''), o.url, o.body, h && h[1])); } }
  else out.ops.push(one(m, u.pathname, body, hx && hx[1]));
  return out;
}
function payFormAllowed(u, rq) {   // ⇒ '' أو السبب
  const body = rq.postData() || ''; const hc = G.payHardCheck({ method: rq.method(), url: u.href, headers: rq.headers(), body }); if (hc.why) return 'pay-hard:' + hc.why;
  const res = G.check({ method: rq.method(), url: u.href, headers: rq.headers(), body }, { site: HOSTS.pay, auth: HOSTS.auth, dry: DRY, requireAcct: false, pin: G.PAY_PIN, period: PF.period, appPaths: [G.PAY_APP_PATH] });
  if (!res.ok) return 'pf:' + res.rule; const bad = res.ops.find((o) => !PF_OK_RULES.has(o.rule)); return bad ? 'pf-write:' + bad.rule : '';
}
const ui5Ids = () => page.evaluate(() => [...new Set([...document.querySelectorAll('[id$="_input"], [id*="--"]')].map((e) => e.id).filter((x) => /^_[A-Z0-9]{3,8}_[A-Z0-9_]{3,40}_input$/.test(x)))].slice(0, 200)).catch(() => []);
const pfTables = () => page.evaluate(() => { const out = []; let core; try { core = sap.ui.getCore(); } catch (e) { return out; }
  const pathOf = (x) => { if (!x) return ''; for (const k of ['text', 'value', 'selectedKey', 'number']) { try { const p = (x.getBindingPath && x.getBindingPath(k)) || ((x.getBindingInfo && x.getBindingInfo(k) && x.getBindingInfo(k).parts && x.getBindingInfo(k).parts[0]) || {}).path; if (p) return String(p); } catch (e) { /* */ } } return ''; };
  const head = (c) => { try { const h = (c.getHeader && c.getHeader()) || (c.getLabel && c.getLabel()); return String((h && h.getText && h.getText()) || ''); } catch (e) { return ''; } };
  for (const el of [...document.querySelectorAll('.sapMList, .sapMListTbl, .sapUiTable, table')].filter((e) => e.id).slice(0, 30)) { let c = null; try { c = core.byId(el.id); } catch (e) { /* */ } if (!c || !c.getBindingInfo) continue;
    const bi = c.getBindingInfo('items') || c.getBindingInfo('rows'); if (!bi) continue; const cols = c.getColumns ? c.getColumns() : [];
    const paths = bi.template && bi.template.getCells ? bi.template.getCells().map(pathOf) : cols.map((col) => pathOf(col.getTemplate && col.getTemplate()));
    const tb = c.getHeaderToolbar && c.getHeaderToolbar(); const icons = tb ? (tb.getContent() || []).map((x) => (x.getIcon ? String(x.getIcon()).replace('sap-icon://', '') : x.getText ? String(x.getText()).slice(0, 20) : '')).filter(Boolean).slice(0, 10) : [];
    out.push({ id: el.id.replace(/\d{3,}/g, '#').slice(0, 60), model: String(bi.model || ''), path: String(bi.path || '').slice(0, 40), cols: paths.map((p, i) => ({ l: head(cols[i]).slice(0, 60), p: String(p).slice(0, 60) })), toolbar: icons }); }
  return out; }).catch(() => []);
const pfModels = () => page.evaluate(() => { const out = {}; try { const E = sap.ui.core.Element, reg = E && E.registry && E.registry.all ? E.registry.all() : {}; const seen = new Set();
  for (const id of Object.keys(reg).slice(0, 4000)) { const el = reg[id]; for (const n of Object.keys((el && el.oModels) || {})) { if (seen.has(n) || seen.size > 40) continue; seen.add(n); try { const d = el.getModel(n).getData ? el.getModel(n).getData() : null; out[n || '(default)'] = Array.isArray(d) ? { arr: d.length, keys: d[0] && typeof d[0] === 'object' ? Object.keys(d[0]).slice(0, 60) : [] } : d && typeof d === 'object' ? { keys: Object.keys(d).slice(0, 60) } : { t: typeof d }; } catch (e) { out[n] = { err: 1 }; } } } } catch (e) { /* */ } return out; }).catch(() => ({}));
const pageBin = (u) => page.evaluate(async (u) => { try { const r = await fetch(u, { credentials: 'same-origin' }); const a = new Uint8Array(await r.arrayBuffer()); if (a.length > 1500000) return { st: r.status, big: a.length }; let s = ''; for (let i = 0; i < a.length; i += 0x8000) s += String.fromCharCode.apply(null, a.subarray(i, i + 0x8000)); return { st: r.status, b64: btoa(s), ct: r.headers.get('content-type') || '' }; } catch (e) { return { st: 0 }; } }, u).catch(() => ({ st: 0 }));
// xlsx (zip) ⇒ نصوص أول صفين من الشيت الأول (عناوين/أكواد الأعمدة) — من غير مكتبات
export function xlsxHead(buf) {
  const zlib = require('node:zlib'); const B = Buffer.from(buf); const files = {};
  let e = B.length - 22; while (e >= 0 && B.readUInt32LE(e) !== 0x06054b50) e--; if (e < 0) return { err: 'not-zip' };
  let p = B.readUInt32LE(e + 16); const n = B.readUInt16LE(e + 10);
  for (let i = 0; i < n && p + 46 <= B.length; i++) { if (B.readUInt32LE(p) !== 0x02014b50) break; const meth = B.readUInt16LE(p + 10), csz = B.readUInt32LE(p + 20), nl = B.readUInt16LE(p + 28), xl = B.readUInt16LE(p + 30), cl = B.readUInt16LE(p + 32), lo = B.readUInt32LE(p + 42); const name = B.toString('utf8', p + 46, p + 46 + nl);
    if (/^xl\/(sharedStrings\.xml|worksheets\/sheet1\.xml)$/.test(name)) { const ln = B.readUInt16LE(lo + 26), lx = B.readUInt16LE(lo + 28), st = lo + 30 + ln + lx, raw = B.subarray(st, st + csz); try { files[name] = (meth === 8 ? zlib.inflateRawSync(raw) : raw).toString('utf8'); } catch { /* */ } }
    p += 46 + nl + xl + cl; }
  const ss = [...String(files['xl/sharedStrings.xml'] || '').matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => [...m[1].matchAll(/<t[^>]*>([^<]*)<\/t>/g)].map((x) => x[1]).join(''));
  const rows = [...String(files['xl/worksheets/sheet1.xml'] || '').matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)].slice(0, 3).map((r) => [...r[1].matchAll(/<c[^>]*?(t="(\w+)")?[^>]*>(?:<v>([^<]*)<\/v>|<is><t>([^<]*)<\/t><\/is>)?/g)].map((c) => (c[2] === 's' ? ss[Number(c[3])] : c[4] != null ? c[4] : c[3]) || '').slice(0, 80));
  return { rows: rows.map((r) => r.map((x) => mask(x).slice(0, 50))), strings: ss.length };
}
async function srcScan() {   // كود التطبيق ⇒ أسماء بس (دوال/كيانات/أكواد خانات/StatusID) — مش قيم
  const roots = await page.evaluate(() => [...new Set(performance.getEntriesByType('resource').map((e) => e.name).filter((n) => /\/sap\/bc\/ui5_ui5\/sap\/Z[A-Z0-9_]+\//i.test(n)).map((n) => n.replace(/^(.*\/sap\/bc\/ui5_ui5\/sap\/Z[A-Z0-9_]+\/).*$/i, '$1')))].slice(0, 5)).catch(() => []);
  const out = { roots: roots.map((r) => pathShape(new URL(r).pathname)), files: {} }; const agg = { handlers: new Set(), ents: new Set(), codes: new Set(), status: new Set(), files: new Set(), models: new Set() };
  for (const r of roots) for (const f of ['Component-preload.js', 'Component.js']) {
    const g = await pageGet(r + f, '*/*'); out.files[pathShape(new URL(r).pathname).split('/').slice(-2)[0] + '/' + f] = g.st + ':' + Math.round((g.t || '').length / 1024) + 'k'; if (g.st !== 200 || !g.t) continue; const t = g.t;
    for (const m of t.matchAll(/\b(on|handle|_?press|_?do|_?save|_?submit)[A-Za-z]*(Save|Draft|Submit|Validat|Upload|Template|Download|Excel|Import|Sign|Pay)[A-Za-z]*\b/g)) if (agg.handlers.size < 80) agg.handlers.add(m[0].slice(0, 50));
    for (const m of t.matchAll(/\b(create|callFunction|update|remove|read)\(\s*["'`]\/?([A-Za-z_][\w]*)/g)) if (agg.ents.size < 80) agg.ents.add(m[1] + ':' + m[2].slice(0, 40));
    for (const m of t.matchAll(/\b[A-Z]_\d{3}_[A-Z0-9_]{2,30}\b/g)) if (agg.codes.size < 400) agg.codes.add(m[0]);
    for (const m of t.matchAll(/StatusID["']?\s*[:=]+\s*["']([A-Za-z_]{2,20})["']/g)) agg.status.add(m[1].slice(0, 20));
    for (const m of t.matchAll(/["'`]([\w./-]{1,60}\.(xlsx|xls|csv))["'`]/gi)) if (agg.files.size < 20) agg.files.add(m[1]);
    for (const m of t.matchAll(/\b(Z[A-Z0-9_]*(U001|PY|EMP|SAL)[A-Z0-9_]*)(Model)?\b/g)) if (agg.models.size < 60) agg.models.add(m[0].slice(0, 50));
    break;   // Component-preload لقى ⇒ مش محتاجين Component.js
  }
  for (const [k, v] of Object.entries(agg)) if (k !== 'files' || v.size) out[k] = [...v]; else out[k] = [];
  return out;
}
async function closeDialogs(F, tag) {
  for (let i = 0; i < 4; i++) { const d = page.locator('[role="dialog"]:visible, [role="alertdialog"]:visible, .sapMDialog:visible').last(); if (!(await d.isVisible().catch(() => false))) return;
    const tx = mask(((await d.innerText().catch(() => '')) || '').replace(/\s+/g, ' ')).slice(0, 160); (F.dialogs = F.dialogs || []).push({ at: tag, t: tx });
    const b = d.locator('button, .sapMBtn').filter({ hasText: /^(إلغاء|إغلاق|اغلاق|Cancel|Close|لا|No|موافق|OK)$/ }).first();
    if (await b.isVisible().catch(() => false)) await b.click({ timeout: 3000 }).catch(() => {}); else await page.keyboard.press('Escape').catch(() => {}); await settle(1500); }
}
async function payFormCapture(P, homeHash) {
  const F = P.payform = { form: PF.form, period: PF.period, probe: PROBE, steps: [] }; const st = (s) => F.steps.push(s);
  await page.evaluate((h) => { location.hash = h || '#/home'; }, homeHash).catch(() => {}); await settle(4000);
  // كارت «التزامات التقديم» (مش كروت المؤشرات)
  const tile = page.locator('.sapMGT, .sapMTile, .sapMStdTile, .sapMCustomTile, .sapUshellTile').filter({ hasText: /التزامات\s*التقديم/ }).filter({ hasNotText: /جنيه|موظف|عن السنة الحالية/ }).first();
  if (!(await tile.isVisible().catch(() => false))) { F.stop = 'no-obl-tile'; return; }
  await tile.click({ timeout: 8000 }).catch(() => {}); await waitFor(() => page.locator('tbody tr, .sapMLIB').first().isVisible(), 15000); await settle(4000); st('obligations');
  const mm = PF.period.slice(0, 2), yy = '20' + PF.period.slice(2), AR = ['', 'يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
  const prx = new RegExp('(' + AR[+mm] + '\\s*' + yy + '|' + mm + '/' + yy + '|' + yy + '/' + mm + '|\\b' + PF.period + '\\b)'), frx = /U001|الاحتساب\s*الشهري/;
  const rows = page.locator('tbody tr, .sapMLIB'); const n = Math.min(await rows.count().catch(() => 0), 200); let row = null;
  for (let i = 0; i < n && !row; i++) { const e = rows.nth(i); const t = ((await e.innerText().catch(() => '')) || '').replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x660)).replace(/\s+/g, ' '); if (frx.test(t) && prx.test(t) && (await e.isVisible().catch(() => false))) row = e; }
  F.obl_rows = n; if (!row) { F.stop = 'no-row'; return; }
  const h0 = await hashOf(); await row.click({ timeout: 8000 }).catch(() => {}); await settle(4000); st('row');
  // «اختر النموذج»: النص + الاختيارات (أسماء) ⇒ U001 ⇒ «موافق» (تنقّل مش كتابة)
  const dl = page.locator('[role="dialog"]:visible, .sapMDialog:visible').last();
  if (await dl.isVisible().catch(() => false)) {
    F.choose = { t: mask(((await dl.innerText().catch(() => '')) || '').replace(/\s+/g, ' ')).slice(0, 160), opts: await page.evaluate(() => { try { const c = [...document.querySelectorAll('[id$="SelectForm"], .sapMSlt')].map((e) => sap.ui.getCore().byId(e.id)).find((x) => x && x.getItems); return c ? c.getItems().map((i) => (i.getKey() + ' ' + i.getText()).slice(0, 60)) : []; } catch (e) { return []; } }).catch(() => []) };
    const sel = await page.evaluate(() => { const e = document.querySelector('[id$="SelectForm"], .sapMDialog .sapMSlt'); return e ? e.innerText : ''; }).catch(() => '');
    if (!F.choose.opts.length && sel) F.choose.opts = [mask(sel.replace(/\s+/g, ' ')).slice(0, 60)];
    if (!frx.test(sel)) { F.stop = 'choose-not-u001'; await closeDialogs(F, 'choose'); return; }
    const ok = dl.locator('button, .sapMBtn').filter({ hasText: /^(موافق|OK)$/ }).first(); if (!(await ok.isVisible().catch(() => false))) { F.stop = 'choose-no-ok'; await closeDialogs(F, 'choose'); return; }
    await ok.click({ timeout: 8000 }).catch(() => {}); st('choose-ok');
  }
  if (!(await waitFor(async () => (await hashOf()) !== h0, 25000))) { F.stop = 'form-not-opened'; F.diag = await pageMap(); await closeDialogs(F, 'open'); return; }
  await settle(10000); F.hash = mask(await hashOf()); st('form');
  const d0 = page.locator('[role="dialog"]:visible, .sapMDialog:visible').last();
  if (await d0.isVisible().catch(() => false)) { const tx = String((await d0.innerText().catch(() => '')) || ''); F.open_dialog = { t: mask(tx.replace(/\s+/g, ' ')).slice(0, 200) };
    const no = d0.locator('button, .sapMBtn').filter({ hasText: /^(لا|No)$/ }).first(); if (/الانتباه|المرفقات/.test(tx) && (await no.isVisible().catch(() => false))) { await no.click({ timeout: 4000 }).catch(() => {}); F.open_dialog.pressed = 'لا'; await settle(4000); } else await closeDialogs(F, 'open'); }
  F.map = await pageMap(); F.tables = await pfTables(); F.ids = await ui5Ids(); F.models = await pfModels();
  F.tabs = []; for (const tb of (F.map && F.map.tabs ? F.map.tabs : []).slice(0, 8)) { if (/مرفق|attach/i.test(tb)) { F.tabs.push({ tab: tb, skipped: 'attach' }); continue; }
    const te = page.locator('[role="tab"], .sapMITBFilter, .sapMITBItem').filter({ hasText: tb.replace(/#/g, '').trim() }).first(); if (!(await te.isVisible().catch(() => false))) continue;
    await te.click({ timeout: 5000 }).catch(() => {}); await settle(5000); const m = await pageMap(); F.tabs.push({ tab: tb, tables: await pfTables(), labels: m && m.labels.slice(0, 50), inputs: m && m.inputs.slice(0, 50), buttons: m && m.buttons, danger: m && m.danger_buttons, uploaders: m && m.uploaders, links: m && m.links, ids: await ui5Ids() });
    // زرار «تحميل/رفع» في التبويب ⇒ نافذة اختيار الملف: نوع الملف المقبول (accept) + نصها ⇒ «إلغاء» (فتح نافذة مش كتابة — الرفع نفسه ما بيحصلش)
    const ub = page.locator('button, .sapMBtn').filter({ hasText: /^(تحميل|رفع|Upload|استيراد|Import|رفع ملف|تحميل ملف)$/ }).first();
    if (await ub.isVisible().catch(() => false)) { await ub.click({ timeout: 5000 }).catch(() => {}); await settle(3000);
      const ud = page.locator('[role="dialog"]:visible, .sapMDialog:visible').last(); const T = F.tabs[F.tabs.length - 1];
      T.upload = { dialog: await ud.isVisible().catch(() => false), t: mask(((await ud.innerText().catch(() => '')) || '').replace(/\s+/g, ' ')).slice(0, 160), inputs: await page.evaluate(() => [...document.querySelectorAll('input[type="file"]')].map((e) => ({ acc: e.accept || '', multi: !!e.multiple, ft: (e.closest('.sapUiFup, .sapUiFUp') || e).getAttribute('data-sap-ui-fileType') || '' })).slice(0, 4)).catch(() => []) };
      await closeDialogs(F, 'upload'); } }
  // القالب: روابط xlsx/csv/«قالب» على نفس الدومين ⇒ GET ⇒ عناوين الأعمدة بس
  const links = [...((F.map && F.map.links) || []), ...F.tabs.flatMap((t) => t.links || [])];
  const tpl = await page.evaluate(() => [...document.querySelectorAll('a[href]')].filter((a) => /قالب|template|xlsx|xls|csv|excel|اكسل|إكسل/i.test(a.innerText + ' ' + a.getAttribute('href'))).map((a) => a.href).slice(0, 3)).catch(() => []);
  F.template = []; for (const h of tpl) { let host = ''; try { host = new URL(h).hostname; } catch { /* */ } if (!HOSTS.pay.includes(host)) { F.template.push({ h: pathShape(h), skip: 'host' }); continue; }
    const b = await pageBin(h); const rec = { h: pathShape(new URL(h).pathname), st: b.st }; if (b.b64) { const buf = Buffer.from(b.b64, 'base64'); rec.kb = Math.round(buf.length / 1024); if (buf[0] === 0x50 && buf[1] === 0x4b) rec.xlsx = xlsxHead(buf); else rec.csv_head = mask(buf.toString('utf8').replace(/^\ufeff/, '').split(/\r?\n/).slice(0, 2).join(' ⏎ ')).slice(0, 400); } F.template.push(rec); }
  void links; st('template');
  // «التحقق» مرة (FormBundleRules 01 — حساب على الخادم من غير حفظ) ⇒ الخانات الإجبارية من الرسائل
  if (PFV) { const vb = page.locator('button, .sapMBtn').filter({ hasText: /^(التحقق|تحقق|Validate|Check)$/ }).first();
    if (await vb.isVisible().catch(() => false)) { await vb.click({ timeout: 8000 }).catch(() => {}); await waitFor(async () => PFR['01'], 30000); await settle(4000); await closeDialogs(F, 'validate'); st('validate'); } else F.no_validate = true; }
  // (payprobe بس) «حفظ المسودة» ⇒ الطلب بيتمنع قبل ما يتبعت ⇒ شكله
  if (PROBE) { const sb = page.locator('button, .sapMBtn').filter({ hasText: /^(حفظ|حفظ المسودة|حفظ كمسودة|حفظ مسودة|Save|Save draft)$/ }).first();
    if (await sb.isVisible().catch(() => false)) { const w0 = PFW.length; await sb.click({ timeout: 8000 }).catch(() => {}); await settle(3000);
      const cd = page.locator('[role="dialog"]:visible, [role="alertdialog"]:visible, .sapMDialog:visible').last();
      if (PFW.length === w0 && (await cd.isVisible().catch(() => false))) { const tx = (await cd.innerText().catch(() => '')) || ''; const v = G.dialogVerdict(tx); F.probe_confirm = { t: mask(tx.replace(/\s+/g, ' ')).slice(0, 160), ok: v.ok, why: v.why };
        const y = cd.locator('button, .sapMBtn').filter({ hasText: /^(نعم|موافق|OK|Yes|حفظ)$/ }).first(); if (v.ok && (await y.isVisible().catch(() => false))) await y.click({ timeout: 4000 }).catch(() => {}); }
      await waitFor(async () => PFW.length > w0, 15000); F.probe = PFW.length > w0 ? 'captured' : 'no-request'; await settle(3000); await closeDialogs(F, 'probe'); st('probe'); } else F.probe = 'no-button'; }
  F.src = await srcScan().catch((e) => ({ err: safeErr(e) })); st('src');
  // الخروج من النموذج من غير حفظ ⇒ الرئيسية (رسالة «خروج بدون حفظ» ⇒ لا/إلغاء — الكتابة ممنوعة أصلاً)
  await page.evaluate((h) => { location.hash = h || '#/home'; }, homeHash).catch(() => {}); await settle(4000); await closeDialogs(F, 'leave'); st('closed');
}

// ===== الملخص للسجل (متخفي ومختصر) =====
function summary() {
  const out = {}; for (const [k, P] of Object.entries(R.portals)) {
    out[k] = { login: P.login || {}, sso: P.sso, http: P.http, ms: P.ms, pages: (P.pages || []).map((p) => ({ via: p.via, hash: p.hash, tile: p.tile, tab: p.tab, route: p.route, heads: p.heads && p.heads.slice(0, 6), tiles: p.tiles && p.tiles.map((t) => t.t), tabs: p.tabs, tables: p.tables && p.tables.map((t) => ({ cols: t.cols, rows: t.rows })), labels: p.labels && p.labels.slice(0, 40), inputs: p.inputs && p.inputs.map((i) => i.n + ':' + i.t + (i.acc ? ':' + i.acc : '')), buttons: p.buttons, danger: p.danger_buttons, uploaders: p.uploaders, links: p.links && p.links.filter((l) => /xlsx|xls|csv|pdf|template|قالب|نموذج/i.test(l.t + l.h)), dialogs: p.dialogs, same: p.same, err: p.err })),
      tm: P.tm, deep: P.deep, payform: P.payform, ws: P.ws, at_host: P.at_host, manifests: P.manifests, services: Object.fromEntries(Object.entries(P.services || {}).map(([n, s]) => [n, { st: s.meta_st, sets: s.sets && s.sets.length, fi: s.fi, set_info: s.set_info }])), logout: P.logout, ms: P.ms };
  }
  return { ms: R.ms, deep: DEEP, catalog: CATALOG, skipped_res: R.skipped_res || 0, portals: out, blocked_writes: R.blocked_writes.slice(0, 20), blocked: R.blocked.slice(0, 20), thirdparty: R.thirdparty, reqs: R.reqs.length, errors: R.errors.slice(0, 10) };
}
// الملخص لازم يدخل vat_jobs.report (≤200KB في vat_job_done) ⇒ تقليم تدريجي لو كبر، والمقصوص بيتسجّل في trimmed
export function trimSummary(sum, max = 180000) {
  const size = () => JSON.stringify(sum).length; sum.trimmed = [];
  const steps = [
    ['wsSample', () => Object.values(sum.portals).forEach((P) => { const W = P.ws; if (!W) return; (W.api || []).forEach((a) => { delete a.sample; }); W.menu = (W.menu || []).slice(0, 50); })],
    ['payformSmall', () => Object.values(sum.portals).forEach((P) => { const F = P.payform; if (!F) return; delete F.map; delete F.models; if (F.src) { F.src.codes = (F.src.codes || []).slice(0, 150); } (F.tabs || []).forEach((t) => { delete t.inputs; delete t.links; t.labels = (t.labels || []).slice(0, 20); }); })],
    ['targets', () => Object.values(sum.portals).forEach((P) => (P.manifests || []).forEach((m) => { delete m.targets; }))],
    ['deepSample', () => Object.values(sum.portals).forEach((P) => Object.values((P.deep && P.deep.sets) || {}).forEach((x) => { delete x.sample; }))],   // (963) العينة أول حاجة تتشال — التجميعات أهم
    ['labels15', () => Object.values(sum.portals).forEach((P) => (P.pages || []).forEach((p) => { if (p.labels) p.labels = p.labels.slice(0, 15); if (p.buttons) p.buttons = p.buttons.slice(0, 15); }))],
    ['keys12', () => Object.values(sum.portals).forEach((P) => Object.values(P.services || {}).forEach((s) => Object.values(s.set_info || {}).forEach((i) => { if (i && i.keys) i.keys = i.keys.slice(0, 12); })))],
    ['inputs20', () => Object.values(sum.portals).forEach((P) => (P.pages || []).forEach((p) => { if (p.inputs) p.inputs = p.inputs.slice(0, 20); if (p.links) p.links = p.links.slice(0, 10); }))],
    ['tabs', () => Object.values(sum.portals).forEach((P) => { P.pages = (P.pages || []).filter((p) => p.via !== 'tab'); })],
    ['pages20', () => Object.values(sum.portals).forEach((P) => { P.pages = (P.pages || []).slice(0, 20); })],
    ['fi', () => Object.values(sum.portals).forEach((P) => Object.values(P.services || {}).forEach((s) => { delete s.fi; }))],
    ['wsList', () => Object.values(sum.portals).forEach((P) => { const g = (P.ws && P.ws.agg) || {}; for (const x of Object.values(g)) { if (x.list) x.list = x.list.slice(0, 15); } if (P.ws) P.ws.api = (P.ws.api || []).slice(0, 25); })],
    ['deepList', () => Object.values(sum.portals).forEach((P) => { const g = (P.deep && P.deep.agg) || {}; if (g.obligations) g.obligations.list = g.obligations.list.slice(0, 20); if (g.forms) g.forms.list = g.forms.list.slice(0, 12); if (P.deep) P.deep.captured = (P.deep.captured || []).slice(0, 10); })],
    ['setinfo', () => Object.values(sum.portals).forEach((P) => Object.values(P.services || {}).forEach((s) => { s.set_info = Object.fromEntries(Object.entries(s.set_info || {}).map(([k, v]) => [k, v && v.n !== undefined ? v.n : v])); }))],
  ];
  for (const [name, fn] of steps) { if (size() <= max) break; fn(); sum.trimmed.push(name); }
  if (size() > max) { sum.portals = Object.fromEntries(Object.entries(sum.portals).map(([k, P]) => [k, { login: P.login, sso: P.sso, pages: (P.pages || []).length, services: Object.keys(P.services || {}), tm: P.tm, deep: P.deep && { agg: P.deep.agg }, ws: P.ws && { title: P.ws.title, notice: P.ws.notice && { seen: P.ws.notice.seen, closed: P.ws.notice.closed }, handoff: P.ws.handoff, handoff_click: P.ws.handoff_click, agg: P.ws.agg } }])); sum.trimmed.push('portals'); }
  return sum;
}
// (962) للاستدعاء من vat_return.mjs (مهمة kind=explore): نفس المسار من غير ملفات ولا لقطات — بيرجّع {report: الملخص (مقلّم ≤max), full: التقرير الكامل}
export async function runExplore({ chromium, user, pw, log: lg, opts = {} } = {}) {
  if (lg) log = lg; R = newR(); T0r = Date.now(); addSecret(user); addSecret(pw);
  TXSITE = {}; PAYROWS = new Map(); FILED_ROWS = opts.filedRows !== false; FILED_PDF = opts.filedPdf !== false; DO_PAY = opts.payroll !== false; PAY_LOGIN = opts.payrollLogin !== false; DO_ROWS = !!opts.rows; SHOTS = false; LIMIT = (Number(opts.minutes) || 8) * 60e3;
  DEEP = !!opts.deep; CATALOG = opts.catalog !== undefined ? !!opts.catalog : !DEEP; CAP = { site: new Map(), pay: new Map() };
  DO_WS = opts.ws !== false && !!WS_URL; HOSTS.ws = wsHostsFor(opts.wsHosts); WSJ.clear(); WSN.clear(); WSF.clear(); WSPG = null; WSH = null; WS_RIN = String(opts.rin || '').replace(/\D/g, ''); if (WS_RIN.length >= 6) addSecret(WS_RIN); else WS_RIN = '';   // (964) بوابة الممول
  PF = parsePayform(opts.payform); PROBE = !!(PF && opts.payprobe); PFV = opts.payvalidate !== false; PFW.length = 0; for (const k of Object.keys(PFR)) delete PFR[k];
  timedOut = false; const wd = setTimeout(() => { timedOut = true; log('timeout'); }, LIMIT);
  try {
    ctx = await G.launchCtx(chromium, { dry: DRY, extraHosts: [...HOSTS.pay, ...HOSTS.ws] });
    ctx.setDefaultTimeout(30000);
    await G.hardenCtx(ctx, { onWs: () => bump(R.thirdparty, ':ws') });
    await ctx.route('**/*', guardRoute); ctx.on('response', onResponse); ctx.on('requestfailed', onReqFail);
    for (const p0 of ctx.pages()) await p0.close().catch(() => {});
    page = await ctx.newPage(); page.on('dialog', (d) => d.dismiss().catch(() => {}));
    const cred = { user, pw };
    const S = await explorePortal('site', SITE_URL, cred);
    log('site: login=' + (S.login && S.login.st) + ' pages=' + S.pages.length + ' services=' + Object.keys(S.services).length);
    if (DO_PAY && PAYROLL_URL && !timedOut && !R.acct_bad && S.login && S.login.st === 'ok') {
      const P = await explorePortal('pay', PAYROLL_URL, PAY_LOGIN ? cred : null);
      log('pay: sso=' + P.sso + ' login=' + (P.login && P.login.st) + ' pages=' + P.pages.length + ' services=' + Object.keys(P.services).length);
      await logoff('pay', PAYROLL_URL);
    }
    if (DO_WS && WS_URL && !timedOut && !R.acct_bad && S.login && S.login.st === 'ok') { const W = await exploreWs(cred).catch((e) => { R.errors.push('ws:' + safeErr(e)); return null; }); if (W) log('ws: sso=' + W.sso + ' login=' + (W.login && W.login.st) + ' pages=' + W.pages.length + ' api=' + ((W.ws && W.ws.api) || []).length); }
    await logoff('site', SITE_URL);
  } catch (e) { R.errors.push('main:' + safeErr(e)); log('error ' + safeErr(e)); }
  finally { try { if (ctx) await ctx.close(); } catch { /* */ } try { if (ctx && ctx.__dir) fs.rmSync(ctx.__dir, { recursive: true, force: true }); } catch { /* */ } ctx = null; page = null; }
  clearTimeout(wd); R.ms = Date.now() - T0r;
  const sum = trimSummary(scrubDeep(plain(summary())), Number(opts.maxBytes) || 180000);
  return { report: sum, full: R, payrows: R.acct_bad ? [] : [...PAYROWS.values()], site: R.acct_bad ? {} : TXSITE, acctBad: R.acct_bad || '' };   // (V4.985) payrows برّه التقرير: بيتحفظوا في أرشيف الشهر (883) بس
}

// (V4.984 · طلب المالك 27/12) المستندات من المواقع نفسها: ① المطالبة من نافذة الطباعة بتاعة منصة بوابة الممول (زرار «طباعة» في «القنوات الأخرى») — الـPDF بيعمله كود المنصة في المتصفح وبناخده زي ما هو
//  ② PDF إقرار المرتبات المقدَّم (FormPDFSet) من منظومة المرتبات. قراءة بس: ولا طلب كتابة — وأي ضغطة بنص ثابت: «السداد عن طريق …» ⇒ «القنوات الأخرى» ⇒ «طباعة» ⇒ «إغلاق»، وعمرها ما «بطاقات الائتمان»/«مقاصة».
//  المنصة بتعرض الطباعة للمطالبة غير المسددة ورقمها ساري بس ⇒ غير كده {why: 'paid' | 'expired'} من غير أي ضغط.
const PDF_HOOK = () => { const c0 = URL.createObjectURL.bind(URL), o0 = window.open; URL.createObjectURL = (b) => { try { if (b && /application\/pdf/i.test(b.type || '')) b.arrayBuffer().then((a) => { const x = new Uint8Array(a); let s = ''; for (let i = 0; i < x.length; i += 0x8000) s += String.fromCharCode.apply(null, x.subarray(i, i + 0x8000)); window.__smPdf = btoa(s); }); } catch { /* */ } return c0(b); }; window.open = function (u) { if (/^blob:/i.test(String(u || ''))) return null; return o0.apply(window, arguments); }; };
const RX_MENU = /^السداد عن طريق\s*(\.{2,3}|…)?$/, RX_OTHER = /^(السداد عن طريق )?القنوات الأخرى$/, RX_PRINT = /^طباعة$/, RX_CLOSE = /^(إغلاق|اغلاق)$/;
async function claimDoc(no, D) {
  const T = { k: 'claim', id: t4(no) }; const G0 = WSPG; if (!G0) return { ...T, why: 'no-list' };
  // ① مكان المطالبة: نفس قراءة القايمة (كل الأنواع/الحالات/الصفحات) لحد ما رقمها يظهر
  D.rew = null; const base = new URL(G0.url), S = D.seen = D.seen || new Map(), lim = Number(base.searchParams.get('limit')) || G0.it.length || 12; if (!S.size) for (const x of G0.it) S.set(claimNo(x), [x, base.href]);
  const s0 = base.searchParams.get('ClaimtStatus'), V = D.todo = D.todo || [[null, s0], ['3', s0], ['1', s0], ['2', s0], [null, null]].map(([t, s]) => ({ t, s, n: 1 }));   // نفس البحث لكل المطالبات (الصفحات اللي اتقرت ما بتتقريش تاني)
  while (!S.has(no) && V.length) { if (timedOut) return { ...T, why: 'time' }; const v = V[0], u = new URL(base.href), set = (k, x) => (x == null ? u.searchParams.delete(k) : u.searchParams.set(k, x)); set('TaxPaymentType', v.t); set('ClaimtStatus', v.s); set('page', String(v.n));
    const g = await wsGetJ(u.href, G0.h); let it = []; try { it = (wsItems(JSON.parse(g.t)) || []).filter(claimNo); } catch { /* */ } for (const x of it) if (!S.has(claimNo(x))) S.set(claimNo(x), [x, u.href]); if (it.length < lim || ++v.n > 15) V.shift(); }
  const [hit, url] = S.get(no) || [];
  if (!hit) return { ...T, why: 'not-found' };
  if (hit.is_paid === true || Number(hit.is_paid) === 1) return { ...T, why: 'paid' }; if (hit.is_expired === true || Number(hit.is_expired) === 1) return { ...T, why: 'expired' };
  // ② نفتح صفحة المطالبات على نفس الصفحة/الفلتر ⇒ صف المطالبة ⇒ نافذة الطباعة بتاعة المنصة
  D.rew = { base: base.origin + base.pathname, url }; await page.goto(D.page, { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {}); await wsSettle(); await wsNotice();
  const row = page.locator('tr').filter({ has: page.locator('td', { hasText: new RegExp('(^|[^\\w-])' + no + '([^\\w-]|$)') }) }).first(); if (!(await waitFor(() => row.isVisible(), 20000))) return { ...T, why: 'no-row' };
  const btn = (root, rx) => root.locator('button, [role="button"], [role="menuitem"]').filter({ hasText: rx }), click = async (l) => { if (!(await waitFor(() => l.first().isVisible(), 8000))) return false; await l.first().click({ timeout: 6000 }); return true; };
  await page.evaluate(() => { window.__smPdf = ''; });
  const direct = btn(row, RX_OTHER); if (await direct.first().isVisible().catch(() => false)) await click(direct); else { if (!(await click(btn(row, RX_MENU)))) return { ...T, why: 'no-print-menu' }; if (!(await click(btn(page.locator('[role="menu"], [role="presentation"], .MuiPopover-root'), RX_OTHER)))) return { ...T, why: 'no-other-channels' }; }
  const box = page.locator('[id="pdfContent-' + no.replace(/["\\]/g, '') + '"]'); if (!(await waitFor(async () => (await box.count()) > 0, 20000))) { await page.keyboard.press('Escape').catch(() => {}); return { ...T, why: 'dialog' }; }
  await sleep(700 * MS); const dlg = page.locator('[role="dialog"]').filter({ has: box }).last(); if (!(await click(btn(dlg, RX_PRINT)))) return { ...T, why: 'no-print-btn' };
  const b64 = await waitFor(() => page.evaluate(() => window.__smPdf || ''), 25000); await click(btn(dlg, RX_CLOSE)).catch(() => {});
  if (!b64) return { ...T, why: 'no-pdf' }; const len = Math.floor(b64.length * 0.75); if (len > 10e6) return { ...T, why: 'too-big' }; if (!b64.startsWith('JVBER')) return { ...T, why: 'not-pdf' };
  return { ...T, ok: true, len, b64 };
}
// (903 · طلب المالك 28/12) إقرار المرتبات الشهري U001: الموقع ما بيطبعوش PDF — ملفه الرسمي CSV من زرار «استخراج» في شريط جدول العاملين («بيانات الرواتب»). بنفتح الإقرار المقدَّم للعرض وندوس الزرار ده بس
//  (النص بالظبط + جوه شريط أدوات جدول) — عمرنا ما «حذف»/«تحميل»/«احتساب»/«تقديم»، والحارس بيمنع أي كتابة زي ما هو. الملف بيتقارن بصفوف نفس الإقرار من الموقع (العدد · الأرقام القومية · إجمالي الاستحقاقات) قبل ما يتحفظ.
//  فيه أرقام قومية ⇒ بيطلع من هنا للقاعدة بس (tax_doc_put): ولا التقرير ولا السجل ولا المخزن المؤقت.
const CSV_HOOK = () => { const c0 = URL.createObjectURL.bind(URL), k0 = HTMLAnchorElement.prototype.click; const put = (a) => { const x = new Uint8Array(a); let s = ''; for (let i = 0; i < x.length; i += 0x8000) s += String.fromCharCode.apply(null, x.subarray(i, i + 0x8000)); window.__smCsv = btoa(s); };
  URL.createObjectURL = (b) => { try { if (window.__smCsvOn && b && b.size && b.size < 1e7 && /csv|excel|sheet|octet|text\/plain/i.test(b.type || '')) b.arrayBuffer().then(put); } catch { /* */ } return c0(b); };
  HTMLAnchorElement.prototype.click = function () { try { if (window.__smCsvOn && /^data:/i.test(this.href || '')) { const i = this.href.indexOf(','), h = this.href.slice(0, i), d = decodeURIComponent(this.href.slice(i + 1)); if (/;base64/i.test(h)) window.__smCsv = d; else put(new TextEncoder().encode(d).buffer); return undefined; } } catch { /* */ } return k0.apply(this, arguments); }; };
const RX_EXTRACT = /^\s*استخراج\s*$/, RX_PAYTAB = /^\s*بيانات الرواتب\s*$/;
// ref = {n, ids:[…], pay} من صفوف الموقع · النتيجة {n, cols} أو {why, …} — من غير أي قيمة شخصية
const idKey = (v) => String(v == null ? '' : v).replace(/^="?|"$/g, '').replace(/^'/, '').replace(/[٠-٩]/g, (c) => '٠١٢٣٤٥٦٧٨٩'.indexOf(c)).replace(/\s/g, '').toUpperCase();
export function csvCheck(buf, ref) {
  let t; if (buf[0] === 0x50 && buf[1] === 0x4b) return { why: 'csv-xlsx' }; try { t = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { return { why: 'csv-encoding' }; }
  const R = dfRows(t), N = PM.normAr, hi = R.slice(0, 8).findIndex((x) => x.some((h) => N(h) === N('الرقم القومي')) && x.some((h) => N(h) === N('اسم الموظف'))); if (hi < 0) return { why: 'not-csv' };
  const H = R[hi].map((h) => N(h)), col = (rx) => H.findIndex((h) => rx.test(h)), ni = col(/^الرقمالقومي$/), pi = H.map((h, i) => (/^رقمجوازالسفر/.test(h) ? i : -1)).filter((i) => i >= 0), nm = col(/^اسمالموظف$/), gi = col(/^اجمالي?الاستحقاقات/);
  const B = R.slice(hi + 1).filter((x) => idKey(x[ni]) || pi.some((i) => idKey(x[i])) || String(x[nm] || '').trim()).filter((x) => !/^(ال)?اجمالي/.test(N(x[nm] || x[0] || '')));
  // تبويبات الجدول (الاستحقاقات · الإعفاءات · الضريبة · الإضافات والخصومات): أغلب أعمدة كل مجموعة لازم تكون في نفس الملف — ملف لتبويب واحد ⇒ مرفوض
  const S = new Set(H), miss = ['EI', 'DTE', 'DAE', 'TC', 'NAD'].filter((g) => { const C = PM.SITE_COLS.filter((c) => c[0].startsWith(g)), al = (c) => PM.DL_ALIAS.some(([h, k]) => k === c[0] && S.has(N(h))); return C.filter((c) => S.has(N(c[1])) || al(c)).length < C.length / 2; });
  const o = { n: B.length, cols: H.length }; if (miss.length) return { ...o, why: 'csv-partial', miss }; if (B.length !== ref.n) return { ...o, why: 'csv-count', site: ref.n };
  const ids = B.map((x) => idKey(x[ni]) || pi.map((i) => idKey(x[i])).find(Boolean) || '').sort(); if (ids.join('|') !== ref.ids.map(idKey).sort().join('|')) return { ...o, why: 'csv-ids' };
  if (ref.pay != null) { if (gi < 0) return { ...o, why: 'csv-partial', miss: ['DTE295'] }; const sum = B.reduce((a, x) => a + (Number(String(x[gi] || '').replace(/,/g, '')) || 0), 0); if (Math.abs(sum - ref.pay) > 0.011 * Math.max(1, B.length)) return { ...o, why: 'csv-total' }; }
  return o;
}
async function filedCsv(f, ERP) {
  const E = encodeURIComponent; let ref = null; for (const no of FD_NO) { if (timedOut) return { why: 'time' }; const g = await pageGet(ERP + "GetFormData?FormBundleID='" + E(f.FormBundleID) + "'&FormID='U001_DETAIL'&FormNo='" + no + "'&TableForm='X'&$format=json"), fd = g.st === 200 ? findFD(g.t) : null, T = fd && fdTable(fd); if (T && T.rows.length) { ref = { n: T.rows.length, ids: T.rows.map((r) => r.EI025 || r.EI026 || r.EI027 || ''), pay: fdSums(T.rows).pay ?? null }; break; } }
  if (!ref) return { why: 'csv-noref' };
  const { O } = await uiOpenForm(f), dg = { by: O.by, tile: O.tile, rows: O.rows, filters: O.filters }; if (O.why) return { why: O.why === 'no-nav' ? 'csv-noopen' : 'csv-norow', dg };
  if (O.no !== 'same') return { why: 'csv-wrongform', dg: { ...dg, no: O.no, hash: O.hash, freq: O.freq } };   // إجباري: الموقع لازم يكون طلب بيانات نفس رقم النموذج وهو بيفتح (والأشكال من غير أرقام للتشخيص)
  const tab = page.locator('[role="tab"], .sapMITBFilter, .sapMITBItem, .sapMSegBBtn, .sapMWizardProgressNavStep, .sapMWizardPhoneHeader').filter({ hasText: /بيانات الرواتب/ }).first(), tab2 = page.locator('a, button, span').filter({ hasText: RX_PAYTAB }).first();
  for (const l of [tab, tab2]) if (await l.isVisible().catch(() => false)) { await l.click({ timeout: 6000 }).catch(() => {}); await settle(8000); dg.tab = true; break; }
  // إقرار مقدَّم = للعرض: «تقديم» أو «حفظ المسودة» مفتوح ⇒ ده مش إقرار مقدَّم ⇒ وقف
  if (await page.evaluate(() => [...document.querySelectorAll('button, .sapMBtn')].some((e) => (e.offsetWidth || e.offsetHeight) && /^(تقديم|حفظ المسودة|حفظ)$/.test(String(e.innerText || '').replace(/\s+/g, ' ').trim()) && !e.disabled && e.getAttribute('aria-disabled') !== 'true' && !/sapMBtnDisabled/.test(e.className + e.innerHTML))).catch(() => true)) return { why: 'csv-editable', dg };
  const BAR = '.sapMTB, .sapUiTableTbr, .sapMListHdrTBar', B = () => page.locator(BAR).locator('button:visible').filter({ hasText: RX_EXTRACT });   // ':visible' مش filter({visible}) — Playwright 1.49.1 (الإنتاج) بيتجاهلها
  let btn = B(); if (!(await waitFor(async () => (await btn.count()) > 0, 10000))) { const more = page.locator(BAR).locator('[id$="-overflowButton"]:visible, .sapMOTBOverflowButton:visible').first(); if (await more.isVisible().catch(() => false)) { await more.click({ timeout: 4000 }).catch(() => {}); await settle(2000); btn = page.locator('.sapMPopover').locator('button:visible').filter({ hasText: RX_EXTRACT }); } }
  const nb = await btn.count().catch(() => 0); if (nb !== 1) { const m = await pageMap(); dg.tabs = (m && m.tabs || []).slice(0, 12); dg.buttons = (m && m.buttons || []).slice(0, 25); dg.n = nb; return { why: 'csv-nobtn', dg }; }
  if (!RX_EXTRACT.test(await btn.innerText().catch(() => ''))) return { why: 'csv-nobtn', dg };
  await page.evaluate(() => { window.__smCsv = ''; window.__smCsvOn = true; }); await btn.click({ timeout: 8000 }); const b64 = await waitFor(() => page.evaluate(() => window.__smCsv || ''), 30000); await page.evaluate(() => { window.__smCsvOn = false; window.__smCsv = ''; }).catch(() => {});
  if (!b64) { const m = await pageMap(); dg.dialogs = (m && m.dialogs || []).slice(0, 2); return { why: 'csv-nofile', dg }; }
  const buf = Buffer.from(b64, 'base64'); if (buf.length > 2.5e6) return { why: 'too-big' }; const c = csvCheck(buf, ref); return c.why ? { ...c, dg } : { ok: true, csv: true, len: buf.length, n: c.n, cols: c.cols, b64: buf.toString('base64') };
}
export async function runDocs({ chromium, user, pw, log: lg, opts = {} } = {}) {
  if (lg) log = lg; R = newR(); T0r = Date.now(); addSecret(user); addSecret(pw); SHOTS = false; DEEP = false; CATALOG = false; PF = null; LIMIT = (Number(opts.minutes) || 8) * 60e3; CAP = { site: new Map(), pay: new Map() };
  HOSTS.ws = wsHostsFor(opts.wsHosts); WSJ.clear(); WSN.clear(); WSF.clear(); WSPG = null; WSH = null; WS_RIN = String(opts.rin || '').replace(/\D/g, ''); if (WS_RIN.length >= 6) addSecret(WS_RIN); else WS_RIN = '';
  const claims = (opts.claims || []).map(String).filter((x) => /^[\w-]{4,40}$/.test(x)).slice(0, 12), filed = (opts.filed || []).slice(0, 12), out = { docs: [], login: {}, tm: {} };
  const push = async (d) => { out.docs.push(d); if (d.ok && opts.onDoc) await opts.onDoc(d).catch((e) => { d.ok = false; d.why = 'store'; d.code = safeErr(e).slice(0, 40); }); };   // (903) كل ملف بيتحفظ أول ما يجهز — مهلة/عطل بعده ما يضيّعوش
  let tq = Date.now(); const lap = (k) => { const n = Date.now(); out.tm[k] = n - tq; tq = n; };
  DOCS = { nos: claims, rew: null, page: '' }; timedOut = false; const wd = setTimeout(() => { timedOut = true; log('timeout'); }, LIMIT);
  try {
    ctx = await G.launchCtx(chromium, { dry: DRY, extraHosts: [...HOSTS.pay, ...HOSTS.ws] }); ctx.setDefaultTimeout(30000);
    await G.hardenCtx(ctx, { onWs: () => bump(R.thirdparty, ':ws') }); await ctx.addInitScript(PDF_HOOK); await ctx.addInitScript(CSV_HOOK); await ctx.route('**/*', guardRoute); ctx.on('response', onResponse); ctx.on('requestfailed', onReqFail);
    for (const p0 of ctx.pages()) await p0.close().catch(() => {}); page = await ctx.newPage(); page.on('dialog', (d) => d.dismiss().catch(() => {}));
    const onApp0 = async (k) => hostKind(page.url()) === k && !/^\/sap\/saml2\//.test(new URL(page.url()).pathname) && !(await firstVisible(PW_SELS));
    await page.goto(SITE_URL, { waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => {});
    await waitFor(async () => (await firstVisible(PW_SELS)) || (await onApp0('site')), 30000);
    if (await firstVisible(PW_SELS)) { if (!(await login(user, pw, out.login))) return out; } else if (await onApp0('site')) out.login.st = 'ok'; else { out.login.st = 'unknown'; return out; } lap('login');
    if (claims.length) {
      await page.goto(WS_URL, { waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => {}); const at = await waitFor(async () => ((await firstVisible(PW_SELS)) ? 'pw' : (await onApp0('ws')) && (await page.evaluate(() => document.body.innerText.trim().length > 20)) ? 'app' : null), 30000);
      if (at === 'pw') { out.ws_login = {}; if (!(await login(user, pw, out.ws_login))) { out.ws_why = out.ws_login.st; } }
      let id = ''; const coOf = (h) => { const m = /\/workspace\/company\/([^/?#]+)/i.exec(String(h || '')); return m ? m[1] : ''; };
      if (at && !out.ws_why) { await wsSettle(); await wsNotice(); const pick = async () => { const L = await page.evaluate((rin) => { const N = (e) => String((e && e.innerText) || '').replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[\s\-–.]/g, ''); const A = [...document.querySelectorAll('a[href*="/workspace/company/"]')]; const h = rin && A.filter((a) => N(a.closest('tr, [role="row"], li, [class*="card" i]')).includes(rin))[0]; const U = [...new Set(A.map((a) => a.pathname.split('/')[3]))]; return h ? h.href : U.length === 1 ? A[0].href : ''; }, WS_RIN).catch(() => ''); return coOf(L); };
        id = (await waitFor(pick, 15000)) || ''; if (!id && WS_RIN && (await wsPickCo())) { await page.locator('[data-smco="1"]').first().click({ timeout: 5000 }).catch(() => {}); await wsSettle(); id = coOf(page.url()); } }
      if (id) { addSecret(id); DOCS.page = new URL('/workspace/company/' + id + '/payments', page.url()).href; WSPG = null; await page.goto(DOCS.page, { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {}); await wsSettle(); await waitFor(async () => WSPG, 20000); await wsNotice(); }
      lap('ws'); for (const [i, no] of claims.entries()) { addSecret(no); let d; try { d = !id ? { k: 'claim', id: t4(no), why: out.ws_why || 'no-company' } : await claimDoc(no, DOCS); } catch (e) { d = { k: 'claim', id: t4(no), why: 'error', err: safeErr(e) }; } d.i = i; await push(d); log('claim ' + (d.ok ? 'ok ' + d.len : d.why)); } DOCS.rew = null; lap('claims');
    }
    if (filed.length && !timedOut) {
      await page.goto(PAYROLL_URL, { waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => {}); await waitFor(async () => (await firstVisible(PW_SELS)) || (await onApp0('pay')), 30000); let why = '';
      if (await firstVisible(PW_SELS)) { out.pay_login = {}; if (!(await login(user, pw, out.pay_login))) why = out.pay_login.st; }
      const OD = new URL(PAYROLL_URL).origin + '/sap/opu/odata/sap/', ERP = OD + 'ERP_FMCA_MC_SRV/'; let rows = []; if (!why) { await sleep(1500 * MS); const a = await readAccount(ERP), id = a.row ? String(a.row.AccountID) : ''; if (!id) why = 'no-account'; else { for (const x of a.rows) { addSecret(String(x.AccountID || '')); nameSecrets(x); } if (a.tin === 'diff') why = 'acct-mismatch'; const f = why ? { rows: [] } : await readSet(ERP + "Accounts('" + encodeURIComponent(id) + "')/FormBundles", true); rows = f.rows; if (!why && !rows.length) why = 'no-forms'; } }
      let opened = 0; for (const [i, q] of [...filed.entries()].sort((x, y) => (x[1].t === 'U001') - (y[1].t === 'U001'))) { const T = { i: claims.length + i, k: 'filed', t: q.t, p: q.p }, L = rows.filter((f) => f.FormBundleTypeID === q.t && String(f.PeriodID) === q.p && /SUBMIT|CLOSED|OPENED/i.test(f.StatusID || '') && f.FormBundleID).sort((a, b) => (odDate(b.ReceiptDate) || '').localeCompare(odDate(a.ReceiptDate) || '')); if (why || !L.length) { await push({ ...T, why: why || 'not-found' }); continue; }
        if (q.t === 'U001') { if (timedOut || LIMIT - (Date.now() - T0r) < 4 * 60e3) { await push({ ...T, why: 'time' }); log('filed csv time'); continue; } let c; try { if (opened++) { await page.goto(PAYROLL_URL, { waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => {}); await waitFor(() => onApp0('pay'), 20000); await settle(4000); } c = await filedCsv(L[0], ERP); } catch (e) { c = { why: 'error', err: safeErr(e) }; } await push({ ...T, ...c }); log('filed csv ' + (c.ok ? 'ok' : c.why)); continue; }   // (903) الشهري = ملف «استخراج» مش PDF — بعد ملفات الـPDF (أسرع بكتير) ولو فاضل 4 دقايق على الأقل
        const g = await filedPdfTry(FPDF(OD, L[0].FormBundleID)); await push(g.b64 ? { ...T, ok: true, len: g.len, b64: g.b64 } : { ...T, why: g.st === 200 ? (g.is ? 'too-big' : 'not-pdf') : g.why || 'http-' + g.st, code: g.code }); }
      R.portals.pay = {}; await logoff('pay', PAYROLL_URL); lap('filed');
    }
    R.portals.site = {}; await logoff('site', SITE_URL); out.logout = R.portals.site.logout;
  } catch (e) { out.err = safeErr(e); log('error ' + out.err); }
  finally { try { if (ctx) await ctx.close(); } catch { /* */ } try { if (ctx && ctx.__dir) fs.rmSync(ctx.__dir, { recursive: true, force: true }); } catch { /* */ } ctx = null; page = null; clearTimeout(wd); DOCS = null; }
  const had = new Set(out.docs.map((d) => d.i)), miss = timedOut ? 'time' : out.login.st !== 'ok' ? 'login' : 'error'; claims.forEach((c, i) => { if (!had.has(i)) out.docs.push({ i, k: 'claim', id: t4(c), why: miss }); }); filed.forEach((q, i) => { if (!had.has(claims.length + i)) out.docs.push({ i: claims.length + i, k: 'filed', t: q.t, p: q.p, why: miss }); }); out.docs.sort((x, y) => x.i - y.i);
  out.blocked = R.blocked_writes.slice(0, 10).map((b) => ({ m: b.m, host: b.host, p: b.p, why: b.why })); out.denied = R.blocked.filter((b) => b.why === 'docs-path').slice(0, 10).map((b) => b.p); out.net = [...WSN.entries()].slice(0, 30).map(([k, n]) => k + (n > 1 ? ' ×' + n : '')); out.ms = Date.now() - T0r; return out;
}

async function main() {
  const user = String(env.ETA_USER || ''), pw = String(env.ETA_PASS || '');
  if (!user || !pw) { log('missing ETA_USER/ETA_PASS'); return 2; }
  addSecret(user); addSecret(pw); WS_RIN = String(env.EXPLORE_RIN || '').replace(/\D/g, ''); if (WS_RIN) addSecret(WS_RIN);
  fs.mkdirSync(OUT, { recursive: true });
  PF = parsePayform(env.EXPLORE_PAYFORM); PROBE = !!(PF && env.EXPLORE_PAYPROBE === '1'); PFV = env.EXPLORE_PAYVALIDATE !== '0';   // (964)
  const wd = setTimeout(() => { timedOut = true; log('timeout'); }, LIMIT); const hard = setTimeout(() => { log('hard timeout'); process.exit(3); }, LIMIT + 90e3);
  let code = 0;
  try {
    const { chromium } = require(env.PW_MODULE || 'playwright');
    ctx = await G.launchCtx(chromium, { dry: DRY, extraHosts: [...HOSTS.pay, ...HOSTS.ws] });
    ctx.setDefaultTimeout(30000);
    await G.hardenCtx(ctx, { onWs: () => bump(R.thirdparty, ':ws') });
    await ctx.route('**/*', guardRoute); ctx.on('response', onResponse); ctx.on('requestfailed', onReqFail);
    for (const p0 of ctx.pages()) await p0.close().catch(() => {});
    page = await ctx.newPage(); page.on('dialog', (d) => d.dismiss().catch(() => {}));
    const cred = { user, pw };
    const S = await explorePortal('site', SITE_URL, cred);
    log('site: login=' + (S.login && S.login.st) + ' pages=' + S.pages.length + ' services=' + Object.keys(S.services).length);
    if (DO_PAY && PAYROLL_URL && !timedOut) {
      const P = await explorePortal('pay', PAYROLL_URL, PAY_LOGIN ? cred : null);
      log('pay: sso=' + P.sso + ' login=' + (P.login && P.login.st) + ' pages=' + P.pages.length + ' services=' + Object.keys(P.services).length);
      await logoff('pay', PAYROLL_URL);
    }
    if (DO_WS && WS_URL && !timedOut) { const W = await exploreWs(cred).catch((e) => { R.errors.push('ws:' + safeErr(e)); return null; }); if (W) log('ws: sso=' + W.sso + ' login=' + (W.login && W.login.st) + ' pages=' + W.pages.length + ' api=' + ((W.ws && W.ws.api) || []).length); }
    await logoff('site', SITE_URL);
  } catch (e) { R.errors.push('main:' + safeErr(e)); log('error ' + safeErr(e)); code = 1; }
  finally { try { if (ctx) await ctx.close(); } catch { /* */ } try { if (ctx && ctx.__dir) fs.rmSync(ctx.__dir, { recursive: true, force: true }); } catch { /* */ } }
  clearTimeout(wd); R.ms = Date.now() - T0;
  R.blocked_writes_n = R.blocked_writes.length;
  fs.writeFileSync(path.join(OUT, 'explore.json'), JSON.stringify(scrubDeep(plain(R)), null, 1));
  const sum = JSON.stringify(scrubDeep(plain(summary()))); fs.writeFileSync(path.join(OUT, 'summary.json'), sum);
  log('SUMMARY ' + sum.length + ' bytes · pages ' + Object.values(R.portals).reduce((n, P) => n + P.pages.length, 0) + ' · services ' + Object.values(R.portals).reduce((n, P) => n + Object.keys(P.services).length, 0) + ' · blocked writes ' + R.blocked_writes.length);
  for (let i = 0; i < sum.length; i += 60000) console.log('[explore-json] ' + sum.slice(i, i + 60000));
  clearTimeout(hard);
  return code;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().then((c) => process.exit(c), (e) => { log('fatal ' + safeErr(e)); process.exit(1); });
