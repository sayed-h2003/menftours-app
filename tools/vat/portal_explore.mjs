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
const TILE_SKIP = /خروج|تسجيل الخروج|log ?o(ff|ut)|حذف|دفع|سداد|توقيع|delete|pay|sign/i;
const DANGER = /تقديم|قدم|ارسال|إرسال|ارسل|حفظ|اعتماد|اعتمد|نهائي|حذف|الغاء|إلغاء|مسح|دفع|سداد|سدد|توقيع|وقع|تحميل|رفع|استيراد|إضافة|اضافة|إنشاء|انشاء|تعديل|تحرير|تكرار|خروج|submit|send|save|approve|delete|remove|pay|sign|upload|import|add|create|edit|duplicate|log ?o(ff|ut)|reset|clear/i;

// ===== التقرير =====
const newR = () => ({ v: 1, kind: 'explore', dry: DRY, started: new Date().toISOString(), hosts: HOSTS, login: {}, portals: {}, reqs: [], blocked: [], blocked_writes: [], thirdparty: {}, errors: [], ms: 0 });
let R = newR(), T0r = T0;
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
// كتالوج خدمة OData: $metadata ⇒ EntitySets/FunctionImports ⇒ $top=1 لكل كيان (أسماء الخصائص + العدد بس)
async function catalog(P, uri) {
  const base = String(uri || '').replace(/\/+$/, ''); if (!/^\/sap\/opu\/odata\//i.test(base)) return;
  const name = base.split('/').pop(); if (P.services[name]) return; const S = P.services[name] = { uri: base, t: Date.now() - T0 };
  const md = await pageGet(base + '/$metadata', 'application/xml'); S.meta_st = md.st; if (md.st !== 200) return;
  S.sets = G.entitySets(md.t); S.fi = G.functionImportMethods(md.t); S.fi_n = G.functionImports(md.t).length;
  S.set_info = {}; let bad = 0;
  for (const es of S.sets.slice(0, MAX_SETS)) {
    if (timedOut || bad >= 6 || Date.now() - T0 > LIMIT - 60e3) { S.set_info[es] = 'skipped'; continue; }
    const r = await pageGet(base + '/' + es + '?$top=1&$inlinecount=allpages&$format=json');
    if (r.st !== 200) { S.set_info[es] = 'http-' + r.st; if (r.st === 0 || r.st >= 500) bad++; continue; }
    bad = 0; try { const d = JSON.parse(r.t).d, first = d && Array.isArray(d.results) ? d.results[0] : d; S.set_info[es] = { n: d && d.__count !== undefined ? Number(d.__count) : d && Array.isArray(d.results) ? d.results.length : 1, keys: first && typeof first === 'object' ? Object.keys(first).filter((k) => k !== '__metadata').slice(0, 40) : [] }; } catch { S.set_info[es] = 'not-json'; }
  }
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
  const P = R.portals[key] = { url: url.replace(/#.*$/, ''), t0: Date.now() - T0, pages: [], services: {}, manifests: [], login: {} };
  const r = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 }).catch((e) => { P.goto_err = safeErr(e); return null; });
  P.http = r ? r.status() : 0;
  const first = await waitFor(async () => (await firstVisible(PW_SELS)) ? 'pw' : (hostKind(page.url()) !== 'auth' && !/^\/sap\/saml2\//.test(new URL(page.url()).pathname) && (await onApp())) ? 'app' : null, 30000);
  P.first = first || 'none'; P.at_host = hostKind(page.url());
  if (first === 'pw') {
    P.sso = 'not-carried'; P.login.asks = (await page.evaluate(() => [...document.querySelectorAll('input')].filter((x) => x.offsetWidth || x.offsetHeight).map((x) => x.name || x.id || x.type).slice(0, 10)).catch(() => []));
    P.login.realm = (() => { try { return (new URL(page.url()).pathname.match(/\/realms\/([^/]+)/) || [])[1] || ''; } catch { return ''; } })();
    if (!cred) { P.login.st = 'skipped'; log(key + ': login page shown, no credentials ⇒ stop'); return P; }
    log(key + ': login page (realm=' + P.login.realm + ') ⇒ login once');
    if (!(await login(cred.user, cred.pw, P.login))) { log(key + ': ' + P.login.st); return P; }
  } else if (first === 'app') { P.sso = key === 'site' ? 'n/a' : 'carried'; P.login.st = 'sso'; } else { P.login.st = 'unknown'; P.diag = await pageMap(); log(key + ': neither login nor app'); return P; }
  if (!(await ui5Ready())) { P.ui5 = false; P.diag = await pageMap(); return P; } P.ui5 = true;
  await settle(8000);
  P.manifests = await manifests();
  const home = await pageMap(); P.pages.push({ via: 'start', hash: mask(await hashOf()), ...home }); await shot(key + '-home');
  const homeHash = await hashOf();
  // 1) كل كارت في الرئيسية (غير الخطر) ⇒ صفحة ⇒ تبويباتها ⇒ رجوع
  const tiles = (home && home.tiles ? home.tiles : []).filter((t) => t.t && !TILE_SKIP.test(t.t)).slice(0, MAX_PAGES);
  for (let i = 0; i < tiles.length && !timedOut; i++) {
    const T = tiles[i];
    try {
      const el = page.locator('.sapMGT, .sapMTile, .sapMStdTile, .sapMCustomTile, .sapUshellTile').filter({ hasText: T.t.replace(/#/g, '').split(' ')[0] }).first();
      if (!(await el.isVisible().catch(() => false))) { P.pages.push({ via: 'tile', tile: T.t, err: 'not-visible' }); continue; }
      const h0 = await hashOf(); await el.click({ timeout: 8000 }).catch(() => {});
      await waitFor(async () => (await hashOf()) !== h0 || (await page.locator('[role="dialog"], .sapMDialog').first().isVisible().catch(() => false)), 10000); await settle(8000);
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
    await page.evaluate((h) => { location.hash = h || '#/home'; }, homeHash).catch(() => {}); await settle(6000);
    if (!(await page.locator('.sapMGT, .sapMTile, .sapMStdTile, .sapMCustomTile').first().isVisible().catch(() => false))) { await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => {}); await ui5Ready(); await settle(8000); }
  }
  // 2) مسارات الراوتر من غير معاملات (اللي ما اتزارتش بالكروت) — بالـhash
  const seen = new Set(P.pages.map((p) => p.hash)); const routes = [...new Set(P.manifests.flatMap((m) => (m.routes || []).map((r) => r.p)))].filter((p) => p && !/[{:*]/.test(p)).slice(0, MAX_PAGES);
  for (const rp of routes) {
    if (timedOut || Date.now() - T0 > LIMIT - 90e3) break; const h = '#/' + rp.replace(/^\/+/, ''); if (seen.has(mask(h))) continue;
    try { await page.evaluate((x) => { location.hash = x; }, h); await settle(6000); const m = await pageMap(); P.pages.push({ via: 'hash', hash: mask(await hashOf()), route: rp, ...m }); seen.add(mask(h)); await shot(key + '-route-' + rp); } catch (e) { P.pages.push({ via: 'hash', route: rp, err: safeErr(e) }); }
  }
  await page.evaluate((h) => { location.hash = h || '#/home'; }, homeHash).catch(() => {}); await settle(3000);
  // 3) كتالوج الخدمات: dataSources من manifest + أي خدمة ظهرت في النداءات
  const svc = new Set(P.manifests.flatMap((m) => (m.ds || []).filter((d) => /odata/i.test(d.type || 'OData')).map((d) => d.uri)));
  for (const e of R.reqs) { const mm = /^(\/sap\/opu\/odata\/[^/]+\/[^/?]+)/i.exec(e.p); if (mm && e.host === key) svc.add(mm[1]); }
  for (const u of svc) { if (timedOut || Date.now() - T0 > LIMIT - 60e3) break; await catalog(P, u).catch((e) => { R.errors.push(key + ':catalog:' + safeErr(e)); }); }
  P.ms = Date.now() - T0 - P.t0;
  return P;
}
async function logoff(key, url) {
  const L = R.portals[key] && (R.portals[key].logout = {}); if (!L) return; let origin = ''; try { origin = new URL(url).origin; } catch { return; }
  try { await page.goto(origin + '/sap/public/bc/icf/logoff', { waitUntil: 'domcontentloaded', timeout: 20000 }); L.ui = 'logoff-url'; } catch (e) { L.err = safeErr(e); }
  try { const r = await ctx.request.get(origin + '/sap/opu/odata/sap/ERP_FMCA_MC_SRV/$metadata', { maxRedirects: 0, failOnStatusCode: false, timeout: 15000 }); L.http = r.status(); await r.dispose(); L.verified = [401, 403, 302, 303, 307].includes(L.http) ? 'yes' : L.http === 200 ? 'no' : 'unknown'; } catch { L.verified = 'unknown'; }
  log(key + ' logout verified=' + L.verified);
}

// ===== الملخص للسجل (متخفي ومختصر) =====
function summary() {
  const out = {}; for (const [k, P] of Object.entries(R.portals)) {
    out[k] = { login: P.login || {}, sso: P.sso, http: P.http, ms: P.ms, pages: (P.pages || []).map((p) => ({ via: p.via, hash: p.hash, tile: p.tile, tab: p.tab, route: p.route, heads: p.heads && p.heads.slice(0, 6), tiles: p.tiles && p.tiles.map((t) => t.t), tabs: p.tabs, tables: p.tables && p.tables.map((t) => ({ cols: t.cols, rows: t.rows })), labels: p.labels && p.labels.slice(0, 40), inputs: p.inputs && p.inputs.map((i) => i.n + ':' + i.t + (i.acc ? ':' + i.acc : '')), buttons: p.buttons, danger: p.danger_buttons, uploaders: p.uploaders, links: p.links && p.links.filter((l) => /xlsx|xls|csv|pdf|template|قالب|نموذج/i.test(l.t + l.h)), dialogs: p.dialogs, err: p.err })),
      manifests: P.manifests, services: Object.fromEntries(Object.entries(P.services || {}).map(([n, s]) => [n, { st: s.meta_st, sets: s.sets && s.sets.length, fi: s.fi, set_info: s.set_info }])), logout: P.logout, ms: P.ms };
  }
  return { ms: R.ms, portals: out, blocked_writes: R.blocked_writes.slice(0, 20), blocked: R.blocked.slice(0, 20), thirdparty: R.thirdparty, reqs: R.reqs.length, errors: R.errors.slice(0, 10) };
}
// الملخص لازم يدخل vat_jobs.report (≤200KB في vat_job_done) ⇒ تقليم تدريجي لو كبر، والمقصوص بيتسجّل في trimmed
export function trimSummary(sum, max = 180000) {
  const size = () => JSON.stringify(sum).length; sum.trimmed = [];
  const steps = [
    ['targets', () => Object.values(sum.portals).forEach((P) => (P.manifests || []).forEach((m) => { delete m.targets; }))],
    ['labels15', () => Object.values(sum.portals).forEach((P) => (P.pages || []).forEach((p) => { if (p.labels) p.labels = p.labels.slice(0, 15); if (p.buttons) p.buttons = p.buttons.slice(0, 15); }))],
    ['keys12', () => Object.values(sum.portals).forEach((P) => Object.values(P.services || {}).forEach((s) => Object.values(s.set_info || {}).forEach((i) => { if (i && i.keys) i.keys = i.keys.slice(0, 12); })))],
    ['inputs20', () => Object.values(sum.portals).forEach((P) => (P.pages || []).forEach((p) => { if (p.inputs) p.inputs = p.inputs.slice(0, 20); if (p.links) p.links = p.links.slice(0, 10); }))],
    ['tabs', () => Object.values(sum.portals).forEach((P) => { P.pages = (P.pages || []).filter((p) => p.via !== 'tab'); })],
    ['pages20', () => Object.values(sum.portals).forEach((P) => { P.pages = (P.pages || []).slice(0, 20); })],
    ['fi', () => Object.values(sum.portals).forEach((P) => Object.values(P.services || {}).forEach((s) => { delete s.fi; }))],
    ['setinfo', () => Object.values(sum.portals).forEach((P) => Object.values(P.services || {}).forEach((s) => { s.set_info = Object.fromEntries(Object.entries(s.set_info || {}).map(([k, v]) => [k, v && v.n !== undefined ? v.n : v])); }))],
  ];
  for (const [name, fn] of steps) { if (size() <= max) break; fn(); sum.trimmed.push(name); }
  if (size() > max) { sum.portals = Object.fromEntries(Object.entries(sum.portals).map(([k, P]) => [k, { login: P.login, sso: P.sso, pages: (P.pages || []).length, services: Object.keys(P.services || {}) }])); sum.trimmed.push('portals'); }
  return sum;
}
// (962) للاستدعاء من vat_return.mjs (مهمة kind=explore): نفس المسار من غير ملفات ولا لقطات — بيرجّع {report: الملخص (مقلّم ≤max), full: التقرير الكامل}
export async function runExplore({ chromium, user, pw, log: lg, opts = {} } = {}) {
  if (lg) log = lg; R = newR(); T0r = Date.now(); addSecret(user); addSecret(pw);
  DO_PAY = opts.payroll !== false; PAY_LOGIN = opts.payrollLogin !== false; DO_ROWS = !!opts.rows; SHOTS = false; LIMIT = (Number(opts.minutes) || 8) * 60e3;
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
