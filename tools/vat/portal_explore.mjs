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
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import * as G from './guard.mjs';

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
const MS = DRY ? 0.4 : 1;

// ===== إخفاء القيم من كل المخرجات =====
const SECRETS = new Set();
const rawOut = process.stdout.write.bind(process.stdout), rawErr = process.stderr.write.bind(process.stderr);
const scrubOut = (s) => { let o = String(s); for (const x of SECRETS) if (x && o.includes(x)) o = o.split(x).join('***'); return o; };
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
const capOdata = (kind, abs) => { try { const u = new URL(abs), M = CAP[kind]; if (!M || M.size >= 80 || !/^\/sap\/opu\/odata\//i.test(u.pathname) || /\/(\$metadata|\$batch|\$count|\$value)$/i.test(u.pathname)) return; let q = u.search; try { q = decodeURIComponent(q); } catch { /* */ } const k = pathShape(u.pathname) + q.replace(/'[^']*'/g, "':k'").replace(/[0-9]{4,}/g, '#').slice(0, 120); if (!M.has(k)) M.set(k, u.href); } catch { /* */ } };
const bump = (o, k) => { o[k] = (o[k] || 0) + 1; };
let ctx = null, page = null, timedOut = false;
const pathShape = (p) => String(p || '').replace(/\('[^']*'\)/g, "(':k')").replace(/\(([^)]*=)[^)]*\)/g, '(:k)').replace(/[0-9]{4,}/g, '#').slice(0, 160);
const hostKind = (u) => { try { const h = new URL(u).hostname; if (HOSTS.site.includes(h)) return 'site'; if (HOSTS.auth.includes(h)) return 'auth'; if (HOSTS.pay.includes(h)) return 'pay'; } catch { /* */ } return 'other'; };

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
async function guardRoute(route) {
  const rq = route.request(); const u = (() => { try { return new URL(rq.url()); } catch { return null; } })();
  const kind = u ? hostKind(rq.url()) : 'other', m = rq.method().toUpperCase();
  if (!u || kind === 'other' || !/^https?:$/.test(u.protocol) || (!DRY && u.protocol !== 'https:')) { bump(R.thirdparty, u ? u.hostname : ':bad'); return route.abort('blockedbyclient').catch(() => {}); }
  let why = '';
  if (!['GET', 'HEAD', 'OPTIONS'].includes(m)) why = m === 'POST' ? postAllowed(kind, u, rq) : 'method:' + m;
  if (why) {
    const b = { m, host: kind, p: pathShape(u.pathname), why }; (why === 'write' || /^batch-|^method/.test(why) ? R.blocked_writes : R.blocked).push(b);
    log('BLOCK ' + m + ' ' + kind + ' ' + b.p + ' (' + why + ')');
    return route.abort('blockedbyclient').catch(() => {});
  }
  if (DEEP && (kind === 'site' || kind === 'pay')) {
    if (m === 'GET') capOdata(kind, u.href);
    else if (m === 'POST' && /\/\$batch$/i.test(u.pathname)) { const ops = G.parseBatchLoose(rq.postData() || '', String(rq.headers()['content-type'] || '')) || []; const base = u.origin + u.pathname.replace(/\$batch$/i, ''); for (const o of ops) if (String((o && (o.m || o.method)) || '').toUpperCase() === 'GET' && o.url) capOdata(kind, /^https?:/i.test(o.url) ? o.url : base + String(o.url).replace(/^\/+/, '')); }
  }
  // (963) صور/فيديو مش لازمين لقراءة البنية ⇒ ما بتتحمّلش (أسرع) — الخطوط والسكربتات زي ما هي
  if (m === 'GET' && /^(image|media)$/.test(rq.resourceType())) { bump(R, 'skipped_res'); return route.abort('blockedbyclient').catch(() => {}); }
  return route.continue().catch(() => {});
}
// كل رد: شكل المسار + الحالة + النوع + (OData JSON) أسماء الخصائص وعدد النتائج — من غير قيم
async function onResponse(resp) {
  try {
    const rq = resp.request(), u = new URL(rq.url()), kind = hostKind(rq.url()); if (kind === 'other') return;
    const ct = String(resp.headers()['content-type'] || '').split(';')[0];
    const e = { host: kind, m: rq.method(), p: pathShape(u.pathname + (u.search ? '?' + u.search.replace(/'[^']*'/g, "':k'").replace(/[0-9]{4,}/g, '#').slice(0, 80) : '')), st: resp.status(), ct, rt: rq.resourceType(), t: Date.now() - T0 };
    if (/\/sap\/opu\/odata\//i.test(u.pathname) && /json/i.test(ct) && rq.method() === 'GET') {
      try { const j = await resp.json(); const d = j && j.d; const first = d && Array.isArray(d.results) ? d.results[0] : d; e.n = d && Array.isArray(d.results) ? d.results.length : d ? 1 : 0; if (first && typeof first === 'object') e.keys = Object.keys(first).filter((k) => k !== '__metadata').slice(0, 40); if (d && d.__count !== undefined) e.count = Number(d.__count); } catch { /* */ }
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
  if (!(await ui5Ready())) { P.ui5 = false; P.diag = await pageMap(); return P; } P.ui5 = true;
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
  const list = rows.map((f) => ({ type: safeCode(f.FormBundleTypeID), period: safeCode(f.PeriodID), status: safeCode(f.StatusID), text: mask(f.StatusText || '').slice(0, 30), recv: odDate(f.ReceiptDate) })).sort((a, b) => sortPid(b.period).localeCompare(sortPid(a.period)));
  return { n: rows.length, by_type: by, list: list.slice(0, 40) };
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
export function aggGeneric(rows) {
  const keys = colsOf(rows), out = { n: rows.length, by: {}, dates: {}, sums: {} };
  for (const k of keys) {
    if (PII_KEY.test(k)) continue; const vals = rows.map((r) => r[k]).filter((v) => v != null && v !== '' && typeof v !== 'object');
    if (!vals.length) continue; const ds = vals.map(odDate).filter(Boolean);
    if (ds.length === vals.length) { ds.sort(); out.dates[k] = [ds[0], ds[ds.length - 1]]; continue; }
    if (/status|type|priority|category|form|currency/i.test(k)) { const c = cnt(vals.map((v) => ({ v })), (x) => safeCode(x.v)); if (Object.keys(c).length <= 12) out.by[k] = c; continue; }
    if (/amount|amt|balance|value|total|tax|sum|count|num|due|paid/i.test(k) && vals.every(isNumLike)) out.sums[k] = Math.round(vals.reduce((s, v) => s + Number(v), 0));
  }
  return out;
}
const withFmt = (u) => (/[?&]\$format=/.test(u) ? u : u + (u.includes('?') ? '&' : '?') + '$format=json');
async function readSet(u) {
  const r = await pageGet(withFmt(u), 'application/json'); const rec = { st: r.st };
  if (r.st !== 200) { rec.why = 'http-' + r.st; try { const j = JSON.parse(r.t); const m = j && j.error && j.error.message; rec.msg = mask(String((m && (m.value || m)) || '')).slice(0, 120); } catch { if (r.t) rec.msg = mask(String(r.t).replace(/<[^>]+>/g, ' ')).slice(0, 80); } return { rec, rows: [] }; }
  let d; try { d = JSON.parse(r.t).d; } catch { rec.why = 'not-json'; rec.ct = String(r.ct || '').split(';')[0]; return { rec, rows: [] }; }
  const rows = d && Array.isArray(d.results) ? d.results : d && typeof d === 'object' ? [d] : [];
  rec.n = rows.length; if (d && d.__count !== undefined) rec.count = Number(d.__count); if (d && d.__next) rec.more = true;
  rec.cols = colsOf(rows); rec.sample = rows.slice(0, 2).map(redactRow);
  return { rec, rows };
}
const FI_LIKE = /^(Get|Request|Submit|Unlock|Create|Update|Delete|Post|Send|Approve|Sign|Clear|Change|Set|Save|Cancel|Lock|Release|Check|Validate)[A-Z]/;
async function deepRead(P, key, url) {
  const origin = new URL(url).origin, OD = origin + '/sap/opu/odata/sap/', ERP = OD + 'ERP_FMCA_MC_SRV/', t0 = Date.now();
  const D = P.deep = { sets: {}, agg: {}, captured: [...CAP[key].keys()].slice(0, 40) };
  // الحساب: Accounts?$top=1 (القيمة في الذاكرة بس + سر) — احتياطي: من نداءات الواجهة Accounts('…')
  let A = ''; const a = await readSet(ERP + 'Accounts?$top=1'); D.sets.account = { st: a.rec.st, n: a.rec.n, why: a.rec.why };
  if (a.rows[0]) { A = String(a.rows[0].AccountID || ''); nameSecrets(a.rows[0]); }
  if (!A) for (const u of CAP[key].values()) { const m = /Accounts\('([^']+)'\)/.exec(decodeURIComponent(u)); if (m) { A = m[1]; break; } }
  addSecret(A); D.acct = !!A;
  const ACC = A ? ERP + "Accounts('" + encodeURIComponent(A) + "')/" : '';
  const specs = [];
  if (ACC) specs.push(['obl_open', ACC + "FilingObligations?$expand=Period&$filter=FormBundleSubmitted%20eq%20''%20and%20ClearingReason%20eq%20''"], ['obl_all', ACC + 'FilingObligations?$expand=Period'],
    ['forms', ACC + 'FormBundles?$select=FormBundleID,FormBundleTypeID,PeriodID,StatusID,StatusText,ReceiptDate'], ['alerts', ACC + 'AccountAlerts'], ['balances', ACC + 'ContractAccounts?$expand=ContractAccountBalance'],
    ['acct_balance', ACC + 'AccountBalance'], ['payments', ACC + 'PaymentDocuments?$top=100'], ['corresp', ACC + 'Correspondences?$top=200']);
  if (key === 'site') specs.push(['trm', OD + 'ZGW_SEARCHHELPS_MCF_SRV/TRMNotificationSet?$top=200'], ['decl', OD + 'ZGW_SUBSCRIPTION_SPRINT3_SRV/ZAPI_GetDeclarationsSet?$top=50']);
  // نداءات الواجهة نفسها (بالفلاتر/المفاتيح اللي بعتتها) — من غير الـFunction Imports — مؤشرات المرتبات (ZPYC_TAXPAYER_KPI_SRV) من هنا لو الرئيسية طلبتها
  const ent = (u) => { try { return decodeURIComponent(new URL(u).pathname).replace(/^.*\/sap\/opu\/odata\/[^/]+\/[^/]+\//i, '').replace(/\('[^']*'\)|\([^)]*\)/g, '').replace(/\/\$count$/, ''); } catch { return ''; } };
  const have = new Set(specs.map(([, u]) => ent(u) + '|' + (new URL(u).search.includes('$filter') ? 'f' : ''))); let nc = 0, kpi = 0;
  for (const [shape, u] of CAP[key]) {
    if (nc >= 12) break; const e = ent(u), last = e.split('/').pop(); if (!e || FI_LIKE.test(last) || /^\$/.test(last)) continue;
    const sig = e + '|' + (new URL(u).search.includes('$filter') ? 'f' : ''); if (have.has(sig)) continue; have.add(sig);
    const isK = /\/ZPYC_TAXPAYER_KPI_SRV\//i.test(u); if (isK) kpi++; specs.push([(isK ? 'kpi:' : 'cap:') + e.slice(0, 50), u.replace(/([?&])\$skip=\d+&?/, '$1').replace(/[?&]$/, '')]); nc++; void shape;
  }
  if (key === 'pay' && !kpi) specs.push(['kpi:KPISet', OD + 'ZPYC_TAXPAYER_KPI_SRV/KPISet']);
  const rows = {};
  for (const [name, u] of specs) { if (timedOut || Date.now() - T0 > LIMIT - 45e3) { D.sets[name] = { why: 'skipped' }; continue; } const r = await readSet(u); D.sets[name] = r.rec; rows[name] = r.rows; }
  // التجميعات
  if (rows.obl_all || rows.obl_open) D.agg.obligations = aggObligations(rows.obl_all || [], rows.obl_open || []);
  if (rows.forms && rows.forms.length) D.agg.forms = aggForms(rows.forms);
  if (rows.balances && rows.balances.length) D.agg.balances = aggBalances(rows.balances, rows.acct_balance);
  if (rows.alerts && rows.alerts.length) D.agg.alerts = aggAlerts(rows.alerts);
  if (rows.trm && rows.trm.length) D.agg.trm = aggAlerts(rows.trm);
  if (rows.payments && rows.payments.length) D.agg.payments = aggGeneric(rows.payments);
  if (rows.corresp && rows.corresp.length) D.agg.corresp = { ...aggGeneric(rows.corresp), latest: aggAlerts(rows.corresp).latest.map((x) => ({ date: x.date, type: x.type, title: x.title })).slice(0, 10) };
  const K = Object.keys(rows).filter((k) => /^kpi:/.test(k) && rows[k].length);
  if (K.length) D.agg.kpi = Object.fromEntries(K.map((k) => [k.slice(4), rows[k].slice(0, 12).map((r) => { const o = {}; for (const [kk, v] of Object.entries(r)) { if (kk === '__metadata' || PII_KEY.test(kk) || (v && typeof v === 'object')) continue; o[kk] = isNumLike(v) && !/year|period|id$|type/i.test(kk) ? Math.round(Number(v)) : redactVal(kk, v); } return o; })]));
  D.ms = Date.now() - t0;
  log(key + ': deep ' + Object.keys(D.sets).length + ' sets · ok ' + Object.values(D.sets).filter((x) => x.st === 200).length + ' · agg ' + Object.keys(D.agg).join(','));
}

// ===== الملخص للسجل (متخفي ومختصر) =====
function summary() {
  const out = {}; for (const [k, P] of Object.entries(R.portals)) {
    out[k] = { login: P.login || {}, sso: P.sso, http: P.http, ms: P.ms, pages: (P.pages || []).map((p) => ({ via: p.via, hash: p.hash, tile: p.tile, tab: p.tab, route: p.route, heads: p.heads && p.heads.slice(0, 6), tiles: p.tiles && p.tiles.map((t) => t.t), tabs: p.tabs, tables: p.tables && p.tables.map((t) => ({ cols: t.cols, rows: t.rows })), labels: p.labels && p.labels.slice(0, 40), inputs: p.inputs && p.inputs.map((i) => i.n + ':' + i.t + (i.acc ? ':' + i.acc : '')), buttons: p.buttons, danger: p.danger_buttons, uploaders: p.uploaders, links: p.links && p.links.filter((l) => /xlsx|xls|csv|pdf|template|قالب|نموذج/i.test(l.t + l.h)), dialogs: p.dialogs, same: p.same, err: p.err })),
      tm: P.tm, deep: P.deep, manifests: P.manifests, services: Object.fromEntries(Object.entries(P.services || {}).map(([n, s]) => [n, { st: s.meta_st, sets: s.sets && s.sets.length, fi: s.fi, set_info: s.set_info }])), logout: P.logout, ms: P.ms };
  }
  return { ms: R.ms, deep: DEEP, catalog: CATALOG, skipped_res: R.skipped_res || 0, portals: out, blocked_writes: R.blocked_writes.slice(0, 20), blocked: R.blocked.slice(0, 20), thirdparty: R.thirdparty, reqs: R.reqs.length, errors: R.errors.slice(0, 10) };
}
// الملخص لازم يدخل vat_jobs.report (≤200KB في vat_job_done) ⇒ تقليم تدريجي لو كبر، والمقصوص بيتسجّل في trimmed
export function trimSummary(sum, max = 180000) {
  const size = () => JSON.stringify(sum).length; sum.trimmed = [];
  const steps = [
    ['targets', () => Object.values(sum.portals).forEach((P) => (P.manifests || []).forEach((m) => { delete m.targets; }))],
    ['deepSample', () => Object.values(sum.portals).forEach((P) => Object.values((P.deep && P.deep.sets) || {}).forEach((x) => { delete x.sample; }))],   // (963) العينة أول حاجة تتشال — التجميعات أهم
    ['labels15', () => Object.values(sum.portals).forEach((P) => (P.pages || []).forEach((p) => { if (p.labels) p.labels = p.labels.slice(0, 15); if (p.buttons) p.buttons = p.buttons.slice(0, 15); }))],
    ['keys12', () => Object.values(sum.portals).forEach((P) => Object.values(P.services || {}).forEach((s) => Object.values(s.set_info || {}).forEach((i) => { if (i && i.keys) i.keys = i.keys.slice(0, 12); })))],
    ['inputs20', () => Object.values(sum.portals).forEach((P) => (P.pages || []).forEach((p) => { if (p.inputs) p.inputs = p.inputs.slice(0, 20); if (p.links) p.links = p.links.slice(0, 10); }))],
    ['tabs', () => Object.values(sum.portals).forEach((P) => { P.pages = (P.pages || []).filter((p) => p.via !== 'tab'); })],
    ['pages20', () => Object.values(sum.portals).forEach((P) => { P.pages = (P.pages || []).slice(0, 20); })],
    ['fi', () => Object.values(sum.portals).forEach((P) => Object.values(P.services || {}).forEach((s) => { delete s.fi; }))],
    ['deepList', () => Object.values(sum.portals).forEach((P) => { const g = (P.deep && P.deep.agg) || {}; if (g.obligations) g.obligations.list = g.obligations.list.slice(0, 20); if (g.forms) g.forms.list = g.forms.list.slice(0, 12); if (P.deep) P.deep.captured = (P.deep.captured || []).slice(0, 10); })],
    ['setinfo', () => Object.values(sum.portals).forEach((P) => Object.values(P.services || {}).forEach((s) => { s.set_info = Object.fromEntries(Object.entries(s.set_info || {}).map(([k, v]) => [k, v && v.n !== undefined ? v.n : v])); }))],
  ];
  for (const [name, fn] of steps) { if (size() <= max) break; fn(); sum.trimmed.push(name); }
  if (size() > max) { sum.portals = Object.fromEntries(Object.entries(sum.portals).map(([k, P]) => [k, { login: P.login, sso: P.sso, pages: (P.pages || []).length, services: Object.keys(P.services || {}), tm: P.tm, deep: P.deep && { agg: P.deep.agg } }])); sum.trimmed.push('portals'); }
  return sum;
}
// (962) للاستدعاء من vat_return.mjs (مهمة kind=explore): نفس المسار من غير ملفات ولا لقطات — بيرجّع {report: الملخص (مقلّم ≤max), full: التقرير الكامل}
export async function runExplore({ chromium, user, pw, log: lg, opts = {} } = {}) {
  if (lg) log = lg; R = newR(); T0r = Date.now(); addSecret(user); addSecret(pw);
  DO_PAY = opts.payroll !== false; PAY_LOGIN = opts.payrollLogin !== false; DO_ROWS = !!opts.rows; SHOTS = false; LIMIT = (Number(opts.minutes) || 8) * 60e3;
  DEEP = !!opts.deep; CATALOG = opts.catalog !== undefined ? !!opts.catalog : !DEEP; CAP = { site: new Map(), pay: new Map() };
  timedOut = false; const wd = setTimeout(() => { timedOut = true; log('timeout'); }, LIMIT);
  try {
    ctx = await G.launchCtx(chromium, { dry: DRY, extraHosts: HOSTS.pay });
    ctx.setDefaultTimeout(30000);
    await G.hardenCtx(ctx, { onWs: () => bump(R.thirdparty, ':ws') });
    await ctx.route('**/*', guardRoute); ctx.on('response', onResponse);
    for (const p0 of ctx.pages()) await p0.close().catch(() => {});
    page = await ctx.newPage(); page.on('dialog', (d) => d.dismiss().catch(() => {}));
    const cred = { user, pw };
    const S = await explorePortal('site', SITE_URL, cred);
    log('site: login=' + (S.login && S.login.st) + ' pages=' + S.pages.length + ' services=' + Object.keys(S.services).length);
    if (DO_PAY && PAYROLL_URL && !timedOut && S.login && S.login.st === 'ok') {
      const P = await explorePortal('pay', PAYROLL_URL, PAY_LOGIN ? cred : null);
      log('pay: sso=' + P.sso + ' login=' + (P.login && P.login.st) + ' pages=' + P.pages.length + ' services=' + Object.keys(P.services).length);
      await logoff('pay', PAYROLL_URL);
    }
    await logoff('site', SITE_URL);
  } catch (e) { R.errors.push('main:' + safeErr(e)); log('error ' + safeErr(e)); }
  finally { try { if (ctx) await ctx.close(); } catch { /* */ } try { if (ctx && ctx.__dir) fs.rmSync(ctx.__dir, { recursive: true, force: true }); } catch { /* */ } ctx = null; page = null; }
  clearTimeout(wd); R.ms = Date.now() - T0r;
  const sum = trimSummary(JSON.parse(scrubOut(JSON.stringify(summary()))), Number(opts.maxBytes) || 180000);
  return { report: sum, full: R };
}

async function main() {
  const user = String(env.ETA_USER || ''), pw = String(env.ETA_PASS || '');
  if (!user || !pw) { log('missing ETA_USER/ETA_PASS'); return 2; }
  addSecret(user); addSecret(pw);
  fs.mkdirSync(OUT, { recursive: true });
  const wd = setTimeout(() => { timedOut = true; log('timeout'); }, LIMIT); const hard = setTimeout(() => { log('hard timeout'); process.exit(3); }, LIMIT + 90e3);
  let code = 0;
  try {
    const { chromium } = require(env.PW_MODULE || 'playwright');
    ctx = await G.launchCtx(chromium, { dry: DRY, extraHosts: HOSTS.pay });
    ctx.setDefaultTimeout(30000);
    await G.hardenCtx(ctx, { onWs: () => bump(R.thirdparty, ':ws') });
    await ctx.route('**/*', guardRoute); ctx.on('response', onResponse);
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
    await logoff('site', SITE_URL);
  } catch (e) { R.errors.push('main:' + safeErr(e)); log('error ' + safeErr(e)); code = 1; }
  finally { try { if (ctx) await ctx.close(); } catch { /* */ } try { if (ctx && ctx.__dir) fs.rmSync(ctx.__dir, { recursive: true, force: true }); } catch { /* */ } }
  clearTimeout(wd); R.ms = Date.now() - T0;
  R.blocked_writes_n = R.blocked_writes.length;
  fs.writeFileSync(path.join(OUT, 'explore.json'), scrubOut(JSON.stringify(R, null, 1)));
  const sum = scrubOut(JSON.stringify(summary())); fs.writeFileSync(path.join(OUT, 'summary.json'), sum);
  log('SUMMARY ' + sum.length + ' bytes · pages ' + Object.values(R.portals).reduce((n, P) => n + P.pages.length, 0) + ' · services ' + Object.values(R.portals).reduce((n, P) => n + Object.keys(P.services).length, 0) + ' · blocked writes ' + R.blocked_writes.length);
  for (let i = 0; i < sum.length; i += 60000) console.log('[explore-json] ' + sum.slice(i, i + 60000));
  clearTimeout(hard);
  return code;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().then((c) => process.exit(c), (e) => { log('fatal ' + safeErr(e)); process.exit(1); });
