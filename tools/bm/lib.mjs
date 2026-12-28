// بنك مصر — المرحلة 1 (611): أدوات مشتركة لسكربت الاستكشاف bank_probe.mjs (من غير أي اتصال).
//  • guard: حارس «قراءة فقط» — أي طلب غير GET بيتمنع إلا القائمة المسموحة من الدراسة (الدخول · تجديد الجلسة · تفاصيل الحساب ·
//    طلب كشف الحساب · سجل حركات البطاقات · الخروج)، وفيه قائمة كلمات ممنوعة بتغلب على المسموح (تحويل/دفع/اعتماد/…).
//  • shape: شجرة أسماء الحقول + الأنواع + مثال مخفي (9999 / «نص 12 حرفًا») + هل القيمة ظاهرة في نص الصفحة — من غير أي قيمة.
//  • xlsxHeader: يقرأ صف العناوين بس من ملف Excel (zip) من غير مكتبات.
import zlib from 'node:zlib';

export const LOGIN_PATH = '/api/corporate/authentication/auth';
export const LOGOUT_PATH = '/api/corporate/authentication/corp-logout';
// الموقع الحقيقي ممكن يحط الـ API تحت بادئة التطبيق (/bmonlinebusiness/…) ⇒ بادئة واحدة اختيارية
export const PREFIX_RE = '(?:\\/[\\w-]+)?';
export const isLoginPath = (p) => new RegExp('^' + PREFIX_RE + LOGIN_PATH.replace(/\//g, '\\/') + '\\/?$').test(String(p || ''));
export const loginPrefix = (p) => { const s = String(p || '').replace(/\/$/, ''); return s.endsWith(LOGIN_PATH) ? s.slice(0, -LOGIN_PATH.length) : ''; };

// القائمة المسموحة (غير GET) — [اسم القاعدة, regex على المسار من غير query]. أي حاجة تانية بتتمنع وبتتسجل (الطريقة + المسار المخفي بس).
export const ALLOW = [
  ['login', /^(?:\/[\w-]+)?\/api\/corporate\/authentication\/auth\/?$/],
  ['logout', /^(?:\/[\w-]+)?\/api\/corporate\/(authentication\/)?([\w-]+[-\/])?(logout|log-out|signout|sign-out)\/?$/i],
  ['refresh', /^(?:\/[\w-]+)?\/api\/corporate\/authentication\/(refresh|refresh-token|token\/refresh|keep-?alive|extend-session)\/?$/i],
  ['account-details', /^(?:\/[\w-]+)?\/api\/corporate\/(accounts?\/)?([\w-]+\/)?(account-?)?details?\/?$/i],
  ['statement-request', /^(?:\/[\w-]+)?\/api\/corporate\/(accounts?\/)?(account-?)?statements?(\/(request|generate|export|excel|download|history|list|search|inquiry))?\/?$/i],
  // (V4.905) مسار طلب الكشف الحقيقي (ENDPOINTS.md §2): POST non-financial/statement — نفس القاعدة: مسموح بس وقت تسليح stmtAuto (ضغطة «طلب» واحدة بعد الحجز) وممنوع من النداءات المباشرة
  ['statement-request', /^(?:\/[\w-]+)?\/api\/corporate\/non-financial\/statements?\/?$/i],
  ['card-transactions', /^(?:\/[\w-]+)?\/api\/corporate\/cards?\/([\w-]+\/)?(card-?)?(transactions?(-?history)?|history)\/?$/i],
  // (V4.898) شكل البوابة الحقيقي (ENDPOINTS.md): POST cards/debit/transaction/log/:cif/:cardId — body فترة/نوع/عدد/مرفوضة = استعلام بس.
  //  مسموح بس وقت قراءة البطاقات (bank_balance.mjs: CARDS.run) — برا كده بيتمنع ويتسجّل
  ['card-transactions', /^(?:\/[\w-]+)?\/api\/corporate\/cards?\/debit\/transactions?\/log\/[\w-]+\/[\w-]+\/?$/i],
];
// كلمات ممنوعة بتغلب على المسموح (ما عدا الدخول/الخروج/التجديد)
export const DENY = /(transfer|payment|\bpay\b|\/pay\/|approv|authori[sz]|submit|create|\badd\b|\/add|delete|remove|update|edit|beneficiar|cancel|reject|activat|block|limit|\bpin\b|\/pin|otp|confirm|execute|initiate|\bsave\b|\/save)/i;
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export function guard(method, url, origin) {
  const m = String(method || '').toUpperCase();
  if (SAFE_METHODS.has(m)) return { ok: true, rule: 'read' };
  let u; try { u = new URL(url); } catch { return { ok: false, rule: 'bad-url' }; }
  if (u.origin !== origin) return { ok: false, rule: 'other-host' };
  const p = u.pathname;
  for (const [name, re] of ALLOW) {
    if (!re.test(p)) continue;
    if (name !== 'login' && name !== 'logout' && name !== 'refresh' && DENY.test(p)) return { ok: false, rule: 'deny-word' };
    if (m !== 'POST') return { ok: false, rule: 'method' };   // المسموح POST بس (PUT/PATCH/DELETE ممنوعين دايماً)
    return { ok: true, rule: name };
  }
  return { ok: false, rule: 'not-allowed' };
}

// ── (V4.921 · 733) تسليح لطلب كتابة واحد بس — تقديم التحويل (bank_transfer.mjs). guard() فوق زي ما هو (التحويل ممنوع فيه دايماً):
//    armOnce(path) بيتعمل قبل نداء التقديم مباشرة ⇒ armedOk بيسمح **مرة واحدة** لـPOST على نفس المسار بالظبط (من غير query) ومن نفس الموقع وخلال 30 ث،
//    وبس لو المسار من مسارات التحويل (inside-transfer/outside-transfer) — أي مسار تاني ما ينفعش يتسلّح أصلاً. بعد أول استخدام المسلّح بيقفل.
export const ARM_PATH_RE = /^(?:\/[\w-]+)?\/api\/corporate\/(?:inside|outside)-transfer\/[\w/-]{1,120}$/;
export function armOnce(p) { const s = String(p || ''); return { path: s, m: 'POST', n: 0, at: Date.now(), valid: ARM_PATH_RE.test(s) && !/\.\./.test(s) }; }
export function armedOk(arm, method, url, origin, ttlMs = 30000) {
  if (!arm || !arm.valid || arm.n >= 1) return false;
  if (String(method || '').toUpperCase() !== arm.m) return false;
  let u; try { u = new URL(url); } catch { return false; }
  if (u.origin !== origin || u.pathname !== arm.path || u.search || u.hash) return false;
  if (Date.now() - arm.at > ttlMs) return false;
  arm.n = 1; return true;
}

// المسار من غير قيم: أرقام/معرفات ⇒ :n / :id (علشان أرقام الحسابات والبطاقات ما تتسجلش)
export function maskPath(p) {
  return String(p || '').split('?')[0].split('/').map((s) => {
    if (!s) return s;
    if (/^\d{3,}$/.test(s)) return ':n';
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(s) || /^[0-9a-f]{16,}$/i.test(s) || (s.length >= 20 && /^[\w=+-]+$/.test(s) && /\d/.test(s))) return ':id';
    if ((s.match(/\d/g) || []).length >= 4) return ':x';
    return s.length > 60 ? ':long' : s;
  }).join('/');
}
export function maskUrlForLog(url) {
  try { const u = new URL(url); return maskPath(u.pathname) + (u.hash ? '#' + maskPath(u.hash.slice(1)) : ''); } catch { return ':bad'; }
}
export const paramNames = (url) => { try { return [...new Set([...new URL(url).searchParams.keys()])].filter(safeKey).slice(0, 40).sort(); } catch { return []; } };

// اسم حقل ممكن يكون هو نفسه قيمة (خريطة بأرقام الحسابات مثلاً) ⇒ بيتخفى
export function safeKey(k) { const s = String(k); return !((s.match(/\d/g) || []).length >= 4 || s.length > 60 || /^[0-9a-f]{12,}$/i.test(s) || /^[A-Z]{2}\d{2}/.test(s)); }
const keyName = (k) => (safeKey(k) ? String(k) : '<مفتاح-رقمي>');

// ── مثال مخفي ──
const DATE_RE = /^\d{1,4}[-/.]\d{1,2}[-/.]\d{1,4}([ T]\d{1,2}:\d{2}(:\d{2})?(\.\d+)?(Z|[+-]\d{2}:?\d{2})?)?$/;
export function maskEx(v) {
  if (v === null || v === undefined) return null;
  if (typeof v === 'number') return Number.isFinite(v) ? String(v).replace(/\d/g, '9') : 'NaN';
  if (typeof v === 'boolean') return 'true/false';
  const s = String(v);
  if (DATE_RE.test(s.trim())) return s.trim().replace(/\d/g, '9');
  if (/^[\d\s,.+-]{1,30}$/.test(s.trim()) && /\d/.test(s)) return s.trim().replace(/\d/g, '9');
  return '«نص ' + [...s].length + ' حرفًا»';
}
export const typeOf = (v) => (v === null || v === undefined ? 'null' : Array.isArray(v) ? 'arr' : typeof v === 'object' ? 'obj' : typeof v === 'number' ? 'num' : typeof v === 'boolean' ? 'bool' : 'str');

// ── شجرة الحقول (بتتدمج عبر كل الردود) — العقدة: {t:{نوع:عدد}, ex, vis:{y,n}, k:{}, it} ──
export function newNode() { return { t: {}, ex: null, vis: { y: 0, n: 0 }, k: null, it: null, nmax: 0 }; }
export function mergeShape(node, v, leaves, path = '', d = 0) {
  const t = typeOf(v); node.t[t] = (node.t[t] || 0) + 1;
  if (d > 10) return;
  if (t === 'obj') {
    node.k = node.k || {};
    const ks = Object.keys(v).slice(0, 200);
    for (const k of ks) { const kn = keyName(k); node.k[kn] = node.k[kn] || newNode(); mergeShape(node.k[kn], v[k], leaves, path + '.' + kn, d + 1); }
  } else if (t === 'arr') {
    node.nmax = Math.max(node.nmax, v.length);
    node.it = node.it || newNode();
    for (const x of v.slice(0, 20)) mergeShape(node.it, x, leaves, path + '[]', d + 1);
  } else {
    if (node.ex === null && t !== 'null') node.ex = maskEx(v);
    if ((t === 'str' || t === 'num') && leaves && leaves.length < 3000) leaves.push({ node, v });
  }
}
// ظاهر في نص الصفحة؟ (القيمة بتتقارن في الذاكرة بس وبعدين بتترمي)
export function normText(s) { return String(s || '').replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x660)).replace(/\s+/g, ' '); }
export function isVisible(v, text) {
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) return false;
    const c = new Set([String(v), v.toLocaleString('en-US'), v.toFixed(2), v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })]);
    return [...c].some((x) => x.length >= 2 && text.includes(x));
  }
  const s = normText(v).trim();
  if (s.length < 2 || s.length > 200) return false;
  return text.includes(s);
}
export function markVisibility(leaves, pageText) {
  const text = normText(pageText);
  for (const { node, v } of leaves) { if (isVisible(v, text)) node.vis.y++; else node.vis.n++; }
  leaves.length = 0;
}
// العقدة ⇒ JSON للتقرير
export function nodeOut(n) {
  const types = Object.keys(n.t);
  const o = { t: types.length === 1 ? types[0] : types.sort().join('|') };
  if (n.ex !== null) o.ex = n.ex;
  if (n.vis.y || n.vis.n) o.vis = n.vis.y && !n.vis.n ? 'ظاهر' : !n.vis.y ? 'مش ظاهر' : 'ظاهر أحياناً';
  if (n.k) { o.k = {}; for (const k of Object.keys(n.k).sort()) o.k[k] = nodeOut(n.k[k]); }
  if (n.it) { o.it = nodeOut(n.it); o.nmax = n.nmax; }
  return o;
}
// بصمة شكل الرد (علشان نعرف الفلاتر بتغيّر الرد ولا لأ) — أعداد ومفاتيح بس
export function respSig(v) {
  const t = typeOf(v);
  if (t === 'arr') return 'a' + v.length + ':' + (v[0] && typeof v[0] === 'object' ? Object.keys(v[0]).length : 0);
  if (t === 'obj') return 'o:' + Object.keys(v).map((k) => k + '=' + (Array.isArray(v[k]) ? 'a' + v[k].length : typeOf(v[k]))).join(',');
  return t;
}
export function hashStr(s) { let h = 2166136261; for (const c of String(s)) { h ^= c.codePointAt(0); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); }

// ── حارس التسريب: أي نص في التقرير فيه قيمة شافها السكربت في ردود البنك أو بيانات الدخول ⇒ بيتشال ──
export function collectValues(v, set, d = 0) {
  if (set.size > 20000 || d > 12) return;
  if (typeof v === 'string') { const s = v.trim(); if (s.length >= 5 && s.length <= 300) set.add(s); return; }
  if (typeof v === 'number') { if (Number.isFinite(v) && Math.abs(v) >= 1000) set.add(String(v)); return; }
  if (Array.isArray(v)) { for (const x of v.slice(0, 200)) collectValues(x, set, d + 1); return; }
  if (v && typeof v === 'object') for (const k of Object.keys(v).slice(0, 300)) collectValues(v[k], set, d + 1);
}
export function scrubDeep(obj, bad) {
  let n = 0; const list = [...bad].filter((x) => x && x.length >= 4).sort((a, b) => b.length - a.length);
  const fix = (s) => { let out = s; for (const b of list) if (out.includes(b)) { out = out.split(b).join('«محذوف»'); n++; } return out; };
  const walk = (v) => {
    if (typeof v === 'string') return fix(v);
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === 'object') { const o = {}; for (const k of Object.keys(v)) o[fix(k)] = walk(v[k]); return o; }
    return v;
  };
  return { out: walk(obj), n };
}

// ── صف العناوين من ملف xlsx (zip) ──
function unzipEntries(buf) {
  const out = new Map();
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('not-zip');
  const n = buf.readUInt16LE(eocd + 10); let p = buf.readUInt32LE(eocd + 16);
  for (let i = 0; i < n; i++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('bad-cd');
    const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20), nl = buf.readUInt16LE(p + 28), el = buf.readUInt16LE(p + 30), cl = buf.readUInt16LE(p + 32), off = buf.readUInt32LE(p + 42);
    const name = buf.slice(p + 46, p + 46 + nl).toString('utf8');
    const lnl = buf.readUInt16LE(off + 26), lel = buf.readUInt16LE(off + 28), ds = off + 30 + lnl + lel;
    const raw = buf.slice(ds, ds + csize);
    out.set(name, () => (method === 0 ? raw : zlib.inflateRawSync(raw)).toString('utf8'));
    p += 46 + nl + el + cl;
  }
  return out;
}
const xmlText = (s) => s.replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
export function xlsxRows(buf, maxRows = 15) {
  const z = unzipEntries(buf);
  const ss = z.has('xl/sharedStrings.xml') ? [...z.get('xl/sharedStrings.xml')().matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => xmlText(m[1])) : [];
  const sheetName = [...z.keys()].filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/.test(k)).sort()[0];
  if (!sheetName) throw new Error('no-sheet');
  const xml = z.get(sheetName)();
  const rows = [];
  for (const m of xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
    const cells = [];
    for (const c of m[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = c[1] || '', body = c[2] || '', t = (attrs.match(/\bt="(\w+)"/) || [])[1] || '';
      const v = (body.match(/<v>([\s\S]*?)<\/v>/) || [])[1];
      cells.push(t === 's' ? ss[+v] ?? '' : t === 'inlineStr' ? xmlText(body) : v !== undefined ? xmlText(v) : '');
    }
    rows.push(cells);
    if (rows.length >= maxRows) break;
  }
  return rows;
}
// صف العناوين = أول صف فيه 3 خانات نصية أو أكتر (صفوف العنوان اللي قبله بتتعد بس)، وكل خانة بتتخفى لو فيها أرقام/طويلة
export function headerOnly(rows) {
  const idx = rows.findIndex((r) => r.filter((c) => String(c).trim() && !/^[\d\s,.+-]+$/.test(String(c))).length >= 3);
  if (idx < 0) return { header: [], skipped: rows.length };
  const header = rows[idx].map((c) => { const s = String(c).trim(); if (!s) return ''; if ((s.match(/\d/g) || []).length >= 4) return '«رقم»'; return [...s].length > 40 ? '«نص ' + [...s].length + ' حرفًا»' : s; });
  return { header, skipped: idx };
}

// ── (V4.898 · 681) إشعارات جرس البوابة: رد البنك الحقيقي (job 234) شكله {notificationId, notificationDateTime, seenFlag, readFlag, msgCode, msgParams,
//    moduleType, moduleParams:{referenceId, status}} — من غير أي نص جاهز. قبل كده الحقل الوحيد اللي «شكله نص» كان notificationId (uuid) ⇒ اتخزّن uuid بس.
//    هنا: نص عربي مفهوم من msgCode + msgParams + moduleType + referenceId + status (قوالب للأكواد المعروفة بالشكل، والباقي «إشعار <النوع>: <الكود> — مرجع … · الحالة …»)
//    وkind من الحالة/الكود، وref = referenceId (للربط بالتحويلات)، وmeta (code/mod/st/ref/p — قيم قصيرة، الأرقام الطويلة مقنّعة) — عمر النص ما يبقى uuid لوحده.
export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BELL_MOD = [[/swift|international|foreign|عالمي/i, 'تحويل عالمي (سويفت)'], [/ipn|insta|instant|لحظ/i, 'تحويل لحظي'], [/inside|within|internal|own|داخل/i, 'تحويل داخل بنك مصر'],
  [/outside|ach|rtgs|local|domestic|محلي/i, 'تحويل محلي'], [/bulk|payroll|salar|batch|مرتب/i, 'دفعة مجمّعة / مرتبات'], [/bill|gov|tax|custom|insurance|payment|pay|مدفوع/i, 'مدفوعات'],
  [/statement|report|كشف/i, 'كشف حساب'], [/card|بطاق/i, 'بطاقات'], [/benef|مستفيد/i, 'مستفيد'], [/cheque|check|شيك/i, 'شيكات'], [/deposit|وديع/i, 'ودائع'], [/user|profile|password|login/i, 'المستخدم'], [/transfer|تحويل/i, 'تحويل']];
export function bellModAr(m) { const s = String(m || ''); for (const [re, t] of BELL_MOD) if (re.test(s)) return t; return s ? s.replace(/[_-]+/g, ' ').toLowerCase().slice(0, 30) : 'البنك'; }
export const BELL_ST_AR = { APPROVED: 'تمت الموافقة', COMPLETED: 'مكتمل', SUCCESS: 'مكتمل', SUCCESSFUL: 'مكتمل', EXECUTED: 'منفّذ', DONE: 'مكتمل', REJECTED: 'مرفوض', DECLINED: 'مرفوض', FAILED: 'فشل',
  CANCELLED: 'ملغي', CANCELED: 'ملغي', SUBMITTED_FOR_APPROVAL: 'مقدَّم للتصريح', SUBMITTED: 'مقدَّم', PENDING_APPROVAL: 'مطلوب تصريحه', PENDING: 'معلق', SCHEDULED: 'مؤجل',
  IN_PROGRESS: 'جاري التنفيذ', INPROGRESS: 'جاري التنفيذ', PROCESSING: 'جاري التنفيذ', EXPIRED: 'منتهي', FAILED_AND_REFUNDED: 'فشل وتم رد المبلغ', REFUNDED: 'تم رد المبلغ' };
export function bellStAr(s) { const k = String(s || '').trim().toUpperCase().replace(/[\s-]+/g, '_'); return BELL_ST_AR[k] || (s ? String(s).replace(/[_-]+/g, ' ').toLowerCase().slice(0, 30) : ''); }
export function bellKindOf(st, code, text) {
  const s = String(st || '') + ' ' + String(code || '');
  if (/reject|declin|fail|cancel|رفض|مرفوض/i.test(s)) return 'rejected';
  if (/submit|pending|await|تقديم|مقدم/i.test(s)) return 'submitted';   // قبل approv: PENDING_APPROVAL / SUBMITTED_FOR_APPROVAL
  if (/approv|complet|success|execut|done|تمت الموافقة|موافقة/i.test(s)) return 'approved';
  const t = String(text || '');
  return /رفض|مرفوض|reject|declin/i.test(t) ? 'rejected' : /تمت الموافقة|موافقة|approved/i.test(t) ? 'approved' : /تقديم|مقدم|submitted/i.test(t) ? 'submitted' : 'other';
}
// قيمة بارامتر آمنة للعرض: نص قصير، الأرقام الطويلة (حسابات/بطاقات ≥10 أرقام) آخر 4 بس — أرقام التحويلات (حروف + أرقام) بتفضل للربط
function bellParam(v) {
  if (v == null || typeof v === 'object') return '';
  let s = String(v).replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, '').replace(/\s+/g, ' ').trim();
  if (!s || UUID_RE.test(s) || s.length > 60 || !/[\p{L}\d]/u.test(s)) return '';
  if (/^[\d\s*Xx•-]{10,}$/.test(s) && (s.match(/\d/g) || []).length >= 10) s = '…' + s.replace(/\D/g, '').slice(-4);
  return s;
}
function bellParams(p) {
  let v = p;
  if (typeof v === 'string') { const t = v.trim(); if (/^[[{]/.test(t)) { try { v = JSON.parse(t); } catch { v = [t]; } } else v = t ? t.split(/[|;,]\s*/) : []; }
  const out = [];
  if (Array.isArray(v)) { for (const x of v.slice(0, 8)) { const s = bellParam(x); if (s) out.push(s); } }
  else if (v && typeof v === 'object') { for (const k of Object.keys(v).slice(0, 8)) { const s = bellParam(v[k]); if (s) out.push(s); } }
  return out.slice(0, 5);
}
const bellAmt = (s) => (/^-?\d{1,3}(,\d{3})+(\.\d{1,3})?$/.test(s) || /^-?\d{1,9}\.\d{1,3}$/.test(s) ? s : '');   // مبلغ = فيه فاصلة آلاف أو كسور (مش رقم مرجع)
// x = عنصر من رد قائمة الإشعارات ⇒ {id, text, at, kind, ref, meta} أو null
export function bellParse(x) {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return null;
  const strs = []; const walk = (o, d, pre) => { for (const k of Object.keys(o).slice(0, 40)) { const v = o[k]; if (typeof v === 'string' || typeof v === 'number') strs.push([pre + k, v]); else if (v && typeof v === 'object' && !Array.isArray(v) && d < 1) walk(v, d + 1, pre + k + '.'); } };
  walk(x, 0, '');
  const TIME = /(\d{1,2}:\d{2}(?::\d{2})?\s+\d{1,2}\/\d{1,2}\/\d{4}|\d{1,2}\/\d{1,2}\/\d{4}\s+\d{1,2}:\d{2}(?::\d{2})?)/;
  const at = strs.find(([k, v]) => /date|time|^(created|sent)(at|on)?$|(^|\.)at$/i.test(k) && v !== '' && v != null);
  const id = strs.find(([k, v]) => /^(id|notificationId|notifId|uuid|_id)$/i.test(k) && v !== '' && v != null);
  const mp = x.moduleParams && typeof x.moduleParams === 'object' && !Array.isArray(x.moduleParams) ? x.moduleParams : {};
  const code = String(x.msgCode ?? x.messageCode ?? x.code ?? '').trim().slice(0, 60);
  const mod = String(x.moduleType ?? x.module ?? '').trim().slice(0, 40);
  const st = String(mp.status ?? x.status ?? '').trim().slice(0, 40);
  let ref = String(mp.referenceId ?? mp.referenceNumber ?? mp.transferId ?? mp.reference ?? x.referenceId ?? '').trim();
  if (!/^[A-Za-z0-9][A-Za-z0-9_.-]{3,39}$/.test(ref) || UUID_RE.test(ref) || /^\d{10,}$/.test(ref)) ref = '';   // uuid / رقم طويل (زي رقم حساب) مش رقم تحويل — نفس قاعدة 681 (≤40)
  const params = bellParams(x.msgParams ?? x.messageParams ?? x.params);
  // ① نص جاهز من البنك (عربي/إنجليزي) لو موجود — أي حقل اسمه رسالة/نص، مش معرّف ومش uuid ومش الكود نفسه
  const txt = strs.filter(([k, v]) => typeof v === 'string' && /message|body|text|desc|content|title|notif|^msg$|(^|\.)msg(ar|en)?$/i.test(k) && !/(id|code|type|flag|params?|date|time|status)$/i.test(k)
      && !UUID_RE.test(v.trim()) && !/^\d{4}-\d{2}-\d{2}[T ]?/.test(v.trim()) && v.trim().length >= 3 && v.length <= 600 && !TIME.test(v.trim()) && v.trim() !== code)
    .sort((a, b) => (/[؀-ۿ]/.test(b[1]) - /[؀-ۿ]/.test(a[1])) || (b[1].length - a[1].length))[0];
  let text = txt ? txt[1] : '';
  const kind = bellKindOf(st, code, text);
  const meta = {}; if (code) meta.code = code; if (mod) meta.mod = mod; if (st) meta.st = st; if (ref) meta.ref = ref; if (params.length) meta.p = params.slice(0, 6);
  if (JSON.stringify(meta).length > 580) delete meta.p;   // (681) القاعدة بتقبل meta ≤ 600 حرف
  if (!text && (code || mod || ref)) {   // ② من الكود والبارامترات
    const m = bellModAr(mod || code), sa = bellStAr(st), amt = params.map(bellAmt).find(Boolean);
    const cur = params.find((p) => /^[A-Z]{3}$/.test(p)) || '';
    const lead = kind === 'approved' ? 'تمت الموافقة على ' + m : kind === 'rejected' ? 'تم رفض ' + m : kind === 'submitted' ? m + ' اتقدّم للمصرح' : 'إشعار ' + m + (code ? ': ' + code : '');
    const extra = params.filter((p) => p !== amt && p !== cur && p !== ref).slice(0, 3);
    text = lead + (ref ? ' — مرجع ' + ref : '') + (amt ? ' · مبلغ ' + amt + (cur ? ' ' + cur : '') : '') + (sa ? ' · الحالة ' + sa : '') + (extra.length ? ' · ' + extra.join(' · ') : '');
  }
  text = String(text || '').replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, '').replace(/\s+/g, ' ').trim().slice(0, 400);
  if (!text || UUID_RE.test(text)) return null;   // عمره ما يتخزّن uuid لوحده
  if (!ref) { const m = /\b([A-Z]{2,5}\d{6,30})\b/.exec(text); if (m) ref = m[1]; }
  return { id: id ? id[1] : null, text, at: at ? at[1] : null, kind, ref, meta: Object.keys(meta).length ? meta : null };
}

// ── (V4.987 · 892) قواعد طلب كشف الحساب — دوال نص خالصة (من غير أي اتصال). الاختبار: tools/bm/stmt_rules_test.mjs
const latin = (s) => String(s == null ? '' : s).replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x660)).replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 0x6F0));
// نص من البنك ⇒ نص يتعرض: من غير وسوم/روابط/إيميلات/رموز طويلة/أرقام طويلة (حتى لو متقسّمة بمسافات) — التواريخ وعدد الأيام بيفضلوا
export function cleanBankText(s, max = 140) {
  const dates = [];
  return latin(s).replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]*>/g, ' ').replace(/[|·"«»{}<>\\]/g, ' ')
    .replace(/https?:\/\/\S+/gi, ' ').replace(/\S+@\S+/g, '***')
    .replace(/\b(?:20\d{2}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}[-/]\d{1,2}[-/]20\d{2})\b/g, (d) => { dates.push(d); return ' \u0001' + String.fromCharCode(0xE000 + dates.length - 1) + ' '; })
    .replace(/[A-Za-z0-9_\-+/=.]{20,}/g, (w) => (/\d/.test(w) || w.length > 40 ? '***' : w))
    .replace(/\d(?:[\s.,-]?\d){4,}/g, '#')
    .replace(/\u0001([\uE000-\uF8FF])/g, (_, c) => dates[c.charCodeAt(0) - 0xE000] || '')
    .replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();
}
const ERR_KEY = /^(\w*message\w*|\w*msg|\w*descr?iption\w*|\w*desc|detail\w*|reason\w*|title|error\w*|errors|validation\w*|violations?|fault\w*|cause|status|data|response|result|body|info|ar|en)$/i;
const ERR_SKIP = /token|session|secret|password|trace|stack|path|url|timestamp|account|cif|name|iban/i;
// جسم رد الرفض (JSON بأي شكل، أو نص/HTML) ⇒ رسالة البنك. الكود الرقمي لوحده مش رسالة؛ الكود النصي (زي INVALID_PERIOD) آخر حل.
export function bankErrText(raw, max = 140) {
  let j = raw; if (typeof raw === 'string') { const t = raw.replace(/^\uFEFF/, '').trim(); if (!t) return ''; try { j = JSON.parse(t); } catch { const b = t.match(/<body[\s\S]*<\/body>/i); return cleanBankText(b ? b[0] : t, max); } }
  const out = [], codes = [];
  const walk = (v, k, d) => {
    if (v == null || d > 5 || out.length >= 6) return;
    if (typeof v === 'string') {
      const s = v.trim(); if (!s || /^\d+$/.test(s)) return;
      if (/^[\[{]/.test(s)) { try { walk(JSON.parse(s), k, d + 1); return; } catch { /* نص عادي */ } }
      if (/^[A-Z0-9_.-]+$/i.test(s) && !/\s/.test(s)) { if (/code|error|status|message/i.test(k) && /[A-Za-z]{3}/.test(s)) codes.push(s); return; }
      if (!out.includes(s)) out.push(s); return;
    }
    if (Array.isArray(v)) { for (const x of v.slice(0, 5)) walk(x, k, d + 1); return; }
    if (typeof v === 'object') for (const kk of Object.keys(v)) { if (ERR_SKIP.test(kk)) continue; if (ERR_KEY.test(kk) || /code$/i.test(kk) || (/^errors?$|validation|violation/i.test(k) && typeof v[kk] !== 'number')) walk(v[kk], kk, d + 1); }
  };
  walk(j, 'message', 0);
  // «Bad Request» وأخواتها عنوان عام: ما تتقالش لو فيه نص أوضح
  const gen = /^(bad request|error|failed|failure|validation failed|internal server error|unprocessable entity)\.?$/i, good = out.filter((s) => !gen.test(s));
  const ar = good.filter((s) => /[\u0600-\u06FF]/.test(s)), pick = ar.length ? ar : good.length ? good : codes.length ? codes : out;
  return cleanBankText(pick.slice(0, 3).join(' — '), max);
}
// الرسالة نفسها بتقول إن المشكلة في الفترة/التاريخ؟ (غير كده: «البنك رفض الطلب» بس)
export const errIsPeriod = (m) => /(period|date[\s_-]*range|range|(from|to|start|end)[\s_-]*date|date[\s_-]*(from|to)|\b\d{1,3}\s*(day|month)s?\b|الفترة|فترة|المدة|مدة|تاريخ|التاريخ|\d{1,3}\s*(يوم|شهر|أشهر))/i.test(latin(m));
const MAX_W = '(?:max(?:imum)?(?:\\s+[A-Za-z]+){0,4}|(?:not|cannot|can\'t|must\\s+not)\\s+exceed|exceeds?|up\\s+to|(?:no\\s+)?(?:more|longer|greater)\\s+than|أقصى|اقصى|(?:تزيد|يزيد|تتجاوز|يتجاوز|تتعدى|يتعدى|تجاوز)(?:\\s+(?:عن|على))?|أكثر\\s+من|اكثر\\s+من|أطول\\s+من|اطول\\s+من|حتى)';
const NUM_AR = { 'ثلاثة': 3, 'ثلاث': 3, 'ستة': 6, 'ست': 6, 'اثني عشر': 12 };
const UNIT = '(يوم[اً]*|أيام|ايام|days?|شهر[اً]*|شهور|أشهر|اشهر|months?|سنة|عام|years?)';
const RE_MAX = new RegExp(MAX_W + '[^.\\d]{0,40}?(\\d{1,3}|' + Object.keys(NUM_AR).join('|') + ')\\s*-?\\s*' + UNIT, 'i');
const RE_MAX_Y = new RegExp(MAX_W + '[^.\\d]{0,30}?(سنة|عام|one\\s+year|a\\s+year)', 'i');
const RE_MIN = /(?:before|earlier\s+than|prior\s+to|قبل|أقدم\s+من|اقدم\s+من)[^\d]{0,30}(\d{4}-\d{2}-\d{2}|\d{1,2}[/-]\d{1,2}[/-]\d{4})/i;
export const ruleDay = (s) => { const t = latin(s).trim(); let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/); if (m) return m[1] + '-' + m[2].padStart(2, '0') + '-' + m[3].padStart(2, '0'); m = t.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})/); if (m) return m[3] + '-' + m[2].padStart(2, '0') + '-' + m[1].padStart(2, '0'); m = t.match(/^\w{3} (\w{3}) (\d{1,2}) (\d{4})/); if (m) { const d = new Date(m[2] + ' ' + m[1] + ' ' + m[3] + ' 12:00 UTC'); return isNaN(d) ? '' : d.toISOString().slice(0, 10); } return ''; };
const maxOk = (n) => n >= 28 && n <= 366, minOk = (iso, today) => /^\d{4}-\d{2}-\d{2}$/.test(iso) && iso > '2000-01-01' && Date.parse(today) - Date.parse(iso) >= 27 * 864e5;
// {texts: جمل من الصفحة/ملف الترجمة · attrs: [{k: اسم الخانة/الخاصية, v}] · api: ردود اتحمّلت لصفحة الكشف} ⇒ {max?, min?, msgs[], src[]} — اللي مش مؤكد ما بيتسجّلش
export function stmtRules({ texts = [], attrs = [], api = [] } = {}, today = new Date().toISOString().slice(0, 10)) {
  const o = { msgs: [], src: [] }, max = [], min = [], src = (s) => { if (!o.src.includes(s)) o.src.push(s); };
  for (const t1 of texts) {
    const t0 = t1 && t1.t != null ? t1.t : t1, own = !!(t1 && t1.st);   // st = من مفاتيح كشف الحساب في ملف الترجمة
    const t = latin(t0).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim(); if (!t || t.length > 400 || /\{\{|\$\{|%[sd]/.test(t)) continue;
    if (!/(period|range|statement|duration|date|فترة|الفترة|مدة|المدة|كشف|تاريخ|التاريخ)/i.test(t)) continue;
    let hit = false; const avail = /(download|availab|valid|expir|deliver|تحميل|تنزيل|متاح|إتاحة|اتاحة|صلاحية|صالح ل|سيتم|الرد|خلال|بحث|search|حركات|transactions?|من تاريخ اليوم|respon|within)/i.test(t) || !(own || /(statement|كشف|كشوف)/i.test(t)), m = avail ? null : t.match(RE_MAX);   // الحد من جملة عن كشف الحساب نفسه بس (مش بحث/حركات/مدة رد أو إتاحة)
    if (m) { const n0 = /^\d/.test(m[1]) ? +m[1] : NUM_AR[m[1]], n = /شهر|شهور|أشهر|اشهر|month/i.test(m[2]) ? (n0 === 12 ? 365 : n0 * 30) : /سنة|عام|year/i.test(m[2]) ? n0 * 365 : n0; if (maxOk(n)) { max.push(n); hit = true; } }
    else if (!avail && RE_MAX_Y.test(t)) { max.push(365); hit = true; }
    const e = t.match(RE_MIN); if (e) { const d = ruleDay(e[1]); if (minOk(d, today)) { min.push(d); hit = true; } }
    if (hit) src('text');
    if (hit || /(must|cannot|can't|invalid|should|exceed|required|يجب|لا يمكن|غير صحيح|غير صالح|تجاوز|أقصى|اقصى)/i.test(t)) { const c = cleanBankText(t); if (c && !o.msgs.includes(c) && o.msgs.length < 5) o.msgs.push(c); }
  }
  for (const a of attrs) {
    const k = String((a && a.k) || ''), v = String((a && a.v) || ''); if (!v) continue;
    if (/max[-_]?(days|range|period|duration)/i.test(k) && /^\d{1,3}$/.test(v) && maxOk(+v)) { max.push(+v); src('attr'); }
    else if (/(^|[\s:-])(ng-reflect-)?(data-)?min([-_]?date)?$/i.test(k) && !/(^|[^a-z])(to|end)([A-Z\s_:-]|$)/.test(k)) { const d = ruleDay(v); if (minOk(d, today)) { min.push(d); src('attr'); } }
  }
  const walk = (x, d) => { if (!x || typeof x !== 'object' || d > 5) return; for (const k of Object.keys(x)) { const v = x[k]; if (v && typeof v === 'object') { walk(v, d + 1); continue; }
    if (/max\w*(day|period|duration|range)|(period|range|duration)\w*max/i.test(k) && /^\d{1,3}$/.test(String(v))) { const n = /month/i.test(k) ? +v * 30 : +v; if (maxOk(n)) { max.push(n); src('api'); } }
    else if (/^(min|earliest|oldest)\w*(date|from)$/i.test(k)) { const dd = ruleDay(v); if (minOk(dd, today)) { min.push(dd); src('api'); } } } };
  for (const j of api) walk(j, 0);
  if (max.length) o.max = Math.min(...max);   // أكتر من رقم ⇒ الأصغر (الأكثر أماناً)
  if (min.length) o.min = min.sort()[0];      // أكتر من تاريخ ⇒ الأقدم (ما نمنعش فترة ممكن تكون مقبولة)
  return o;
}
