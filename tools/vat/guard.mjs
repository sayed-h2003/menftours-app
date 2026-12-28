// (V4.926 · vat926 · 747) حارس الشبكة لسكربت إقرار ق.م (tools/vat/vat_return.mjs) — وحدة لوحدها من غير أي اتصال (اختبارها: guard_test.mjs).
//  الفكرة: كل طلب بيطلع من المتصفح بيعدّي على context.route ⇒ check(req) ⇒ {ok, rule, ops, names}. أي حاجة مش مسموحة صراحةً ⇒ ok=false (abort) — fail-closed.
//  (اتشدّ بعد مراجعة أمنية هجومية — كل حالات الـPoC في guard_test.mjs، وحالات المتصفح في browser_test.mjs):
//  • الدومينات: fpascs.eta.gov.eg (الموقع) و auth.eta.gov.eg (الدخول) بس، https بس (وضع الاختبار dry: http على 127.0.0.1/localhost بس).
//  • القراءة (GET/HEAD) بقت بقائمة: مسارات ثابتة (/sap/bc/ui5_ui5/ · /sap/public/ · /sap/saml2/) + OData على خدمتين بس (ERP_FMCA_MC_SRV · ZGW_SEARCHHELPS_MCF_SRV)
//    لـEntitySets معروفة (READ_SETS) أو $metadata. أي اسم تاني (function import زي Submit…) ⇒ ممنوع ومتسجّل في names (نوسّع القائمة بعد أول تشغيل حقيقي).
//  • الكتابة (مباشر أو جوه $batch):
//      UnlockObjects: POST على ZGW_SEARCHHELPS_MCF_SRV بس والجسم فاضي أو {} · FormBundleRules: POST على المجموعة بس و RuleID ∈ {"21","01"}
//      · FormBundles: إنشاء = POST على المجموعة بس (مرة واحدة في التشغيل ومن غير مسودة موجودة) · تعديل = MERGE/PUT/PATCH على FormBundles('<draftId>') بس — StatusID = draft.
//  • X-HTTP-Method: مقبول بس لو الأصل POST والقيمة MERGE/PUT/PATCH بالظبط · X-HTTP-Method-Override / X-Method-Override ⇒ ممنوع دايماً.
//  • multipart صارم: boundary من الهيدر بس (param واحد كامل) · الحد في أول سطر · مفيش preamble/epilogue غير مسافات · هيدر مكرر/مطوي ⇒ منع ·
//    CTE غير binary ⇒ منع · charset غير utf-8 ⇒ منع · changeset مستوى واحد بس.
//  • JSON صارم: مفاتيح مكررة (حتى بـ\u) ⇒ منع · d جنب مفاتيح تانية ⇒ منع · مفاتيح مسموحة لكل كيان من غير كائنات/مصفوفات متداخلة (__metadata نصوص بس) ·
//    أي مفتاح فيه status/action (في أي مستوى) لازم قيمته draft · أي مفتاح فيه rule لازم 21/01.
//  • المسار: regex صارم (خدمة + كيان + مفتاح ('…') أو (Name='…') + navigation واحد بالكتير) · مفيش % \ .. ; # // · مسارات جوه الـbatch نسبية بس.
//  التسجيل: الأسماء بس (الكيان/الفعل/RuleID/StatusID/أسماء المفاتيح) — مفيش قيم ولا مفاتيح (Accounts('…') بتتخفى).
//  (V4.942 · vat942 — تسجيل المالك 23/12 على الموقع الحقيقي، tools/vat/PORTAL_MAP.md): قراءات زيادة الموقع محتاجها عشان يرسم الشاشات —
//   • READ_SETS اتوسّعت بأسماء اتشافت في التسجيل (ICR_FormsSet · TRMNotificationSet · AccountAlerts · ContractAccounts · UserCollection) + ErrorMessageSet (من كود نافذة أخطاء الشيت).
//   • خدمة الاشتراك ZGW_SUBSCRIPTION_SPRINT3_SRV قراءة بس بقائمة صريحة (RO_SERVICES: TINSet · ZAPI_INDICTSet · ExcludedFormSet · ZDIGITAL_SIGNATURESet + FI GetEnable بـGET) —
//     أي كتابة عليها (ومنها إنشاء ZDIGITAL_SIGNATURESet = التوقيع الإلكتروني) ⇒ ممنوع ro-srv-write.
//   • 4 خدمات بيطلب التطبيق $metadata بتاعها بس وقت الفتح (META_ONLY_SERVICES) ⇒ الجذر و$metadata بس · CATALOGSERVICE;v=2/Annotations(…)/$value بـGET بس (catalog-anno).
//   • تعديل المسودة: الموقع بيبعت MERGE على Accounts('<الحساب>')/FormBundles('<المسودة>') (مش FormBundles('…') لوحدها) ⇒ الشكلين مسموحين والحساب مثبّت.
//   الكتابة لسه زي ما هي: UnlockObjects · FormBundleRules 21/01 · FormBundles DRAFT بس — مفيش أي endpoint تقديم/اعتماد (SUBMITTED/StatusID غير draft ممنوع دايماً).

export const SITE_HOSTS = ['fpascs.eta.gov.eg'];
export const AUTH_HOSTS = ['auth.eta.gov.eg'];
export const RULES_OK = new Set(['21', '01']);
export const SRV_ERP = 'ERP_FMCA_MC_SRV', SRV_SH = 'ZGW_SEARCHHELPS_MCF_SRV';
export const SERVICES = new Set([SRV_ERP, SRV_SH]);
// EntitySets/navigation المعروفة للقراءة — أي اسم تاني ⇒ ممنوع ومتسجّل (names) ⇒ نوسّع القائمة بعد أول تشغيل حقيقي
export const READ_SETS = new Set(['FilingObligations', 'FormBundles', 'FormBundleTypes', 'Accounts', 'VATVHSet', 'DomainSet',
  // (942 · تسجيل 23/12) القايمة العليا/الصفحة الرئيسية/اختيار النموذج: ICR_FormsSet (نافذة «أختر النموذج») · TRMNotificationSet (الإشعارات) · AccountAlerts/$count · ContractAccounts (الأرصدة) · UserCollection('…') (USERMANAGEMENT)
  'ICR_FormsSet', 'TRMNotificationSet', 'AccountAlerts', 'ContractAccounts', 'UserCollection',
  // (942) نافذة أخطاء شيت المبيعات/المشتريات (SalesPurchasesErrorDialog) بتقرا SeahlpsModel>/ErrorMessageSet — من كود التطبيق (ما ظهرتش في التسجيل لأن مفيش أخطاء شيت حصلت)
  'ErrorMessageSet',
  // (964) منظومة المرتبات (71): قوايم النماذج/الفترات في ZGW_SEARCHHELPS_MCF_SRV — قراءة بس
  'TaxFormSet', 'PeriodFormsSet']);
// (942 · تسجيل 23/12) خدمات قراءة بس بقائمة صريحة (مش من $metadata): زرار «موافق» في «أختر النموذج» بيقرا TINSet('…') (حالة الاشتراك) + ZAPI_INDICTSet (المخالفات)،
//  وفتح النموذج بيقرا ExcludedFormSet + ZDIGITAL_SIGNATURESet (حالة التوقيع) + GetEnable (FI بـGET). أي كتابة على الخدمة دي ⇒ ro-srv-write (التوقيع الإلكتروني POST ZDIGITAL_SIGNATURESet ممنوع).
export const SRV_SUB = 'ZGW_SUBSCRIPTION_SPRINT3_SRV';
export const RO_SERVICES = { [SRV_SUB]: new Set(['TINSet', 'ZAPI_INDICTSet', 'ExcludedFormSet', 'ZDIGITAL_SIGNATURESet']),
  ZPYC_TAXPAYER_KPI_SRV: new Set(['KPISet']) };   // (964) كروت مؤشرات منظومة المرتبات (قراءة بس — 66/71)
// (942) خدمات التطبيق بيطلب $metadata بتاعها بس وقت الفتح (موديلات Component.init: التحقق/الجغرافيا/الرفع الموسّع/مجموعات القيم) ⇒ الجذر و$metadata بس، أي كيان/كتابة ⇒ service
export const META_ONLY_SERVICES = new Set(['ZMCF_FORMS_VALIDATION_SRV', 'ZCDS_GEO_ALLOCATION_CDS', 'ZMCF_UPLOAD_EXT_SRV', 'ZMCF_VALUE_SET_SRV']);
// (942) ملف annotations لموديل الجغرافيا: GET بالظبط على CATALOGSERVICE;v=2/Annotations(TechnicalName='…',Version='…')/$value (المسار فيه ; فمش بيعدّي على BAD_PATH — regex كامل بدله)
const CATALOG_ANNO_RE = /^\/sap\/opu\/odata\/IWFND\/CATALOGSERVICE;v=2\/Annotations\(TechnicalName='[A-Za-z0-9_]{1,80}',Version='[A-Za-z0-9_]{1,10}'\)\/\$value$/;
export const STATIC_PREFIXES = ['/sap/bc/ui5_ui5/', '/sap/public/', '/sap/saml2/'];
const BUNDLE_KEYS = ['FormBundleID', 'AccountID', 'RevenueType', 'FormBundleTypeID', 'FormProcess', 'PeriodID', 'FormData', 'MessageData', 'StatusID'];
export const BODY_KEYS = {
  FormBundles: new Set(BUNDLE_KEYS),
  FormBundleRules: new Set([...BUNDLE_KEYS, 'RuleID']),
  UnlockObjects: new Set([]),
};
const META_KEYS = new Set(['uri', 'etag', 'id']);   // type ممنوع (ممكن يوجّه الكتابة لنوع كيان تاني)
// قيم ثابتة للإقرار ده (نموذج 10) — أي قيمة تانية في الجسم ⇒ منع · AccountID/PeriodID بيتثبتوا على المهمة (cfg.acct/cfg.period)
export const PIN_CONST = { FormBundleTypeID: 'VTF1', RevenueType: 'VT01', FormProcess: 'TAX_RETURN' };
export const APP_PATH = '/sap/bc/ui5_ui5/sap/ZETA_MCFAPP/index.html';
// المصدر الوحيد لتثبيت رقم الحساب: مسار قراءة ERP_FMCA_MC_SRV/Accounts('…')/FilingObligations|FormBundles ⇒ الرقم أو ''
export const acctPinFrom = (path) => { const m = /^\/sap\/opu\/odata\/sap\/ERP_FMCA_MC_SRV\/Accounts\('([^'\/]{3,40})'\)\/(?:FilingObligations|FormBundles)(?:[/(?]|$)/.exec(String(path || '')); return m ? m[1] : ''; };
const UPD_VERBS = new Set(['MERGE', 'PUT', 'PATCH']);
const METHODS = new Set(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'MERGE', 'DELETE']);
const PART_HDRS = new Set(['content-type', 'content-transfer-encoding', 'content-id', 'content-length']);
// (V4.931 · vat931) «register» = مسار استقبال SAML التاني في SAP ABAP («Register ACS URL» — الموقع الحقيقي بيستخدم /sap/saml2/sp/register/300:
//  المهمتين #12/#13 Keycloak قبل الدخول وبعت SAMLResponse عليه والحارس منعه ⇒ الصفحة فضلت على الدخول). الجسم لازم فورم SAML بس (SAMLResponse/SAMLRequest/RelayState/SigAlg/Signature).
const SAML_ACS_RE = /^\/sap\/saml2\/sp\/(acs|slo|register)(\/[\w.-]*)?\/?$/;
const SAML_KEYS = new Set(['SAMLResponse', 'SAMLRequest', 'RelayState', 'SigAlg', 'Signature']);
// (V4.932 · vat932) بعد استقبال SAML، SAP بيرجّع المتصفح لصفحة التطبيق الأصلية بـPOST (فورم تلقائي — المهمة #14 اتمنعت هنا مرتين).
//  مسموح بس: POST على مدخل التطبيق بالظبط · بعد استقبال SAML ناجح في نفس الجلسة (cfg.acsOk) · مرتين بالكتير ومش أكتر من عدد الاستقبالات (cfg.appPost)
//  · الجسم فاضي أو حقول SAML/RelayState/sap-* بس (urlencoded، من غير تكرار) · التنقّل الرئيسي بس (السكربت بيتأكد — guardRoute).
export const APP_ENTRY_MAX = 2;
export function appEntryBodyOk(body, ct) {
  if (body == null || body === '') return true;
  if (ct !== null && ct !== undefined && !/^application\/x-www-form-urlencoded(\s*;.*)?$/i.test(String(ct))) return false;
  let f; try { f = new URLSearchParams(String(body)); } catch { return false; }
  const seen = new Set();
  for (const [k] of f) { if (!(SAML_KEYS.has(k) || /^sap-[a-z0-9-]{1,40}$/i.test(k)) || seen.has(k)) return false; seen.add(k); }
  return true;
}
// أسماء حقول الجسم بس (من غير قيم) — للتشخيص لو اتمنع
export function formKeys(body) { try { return [...new URLSearchParams(String(body || ''))].map(([k]) => nm(k).slice(0, 30)).slice(0, 12); } catch { return ['?']; } }
export function samlBodyOk(body, ct) {
  if (body == null || body === '') return true;   // SLO بـGET/POST من غير جسم
  if (ct !== null && ct !== undefined && !/^application\/x-www-form-urlencoded(\s*;.*)?$/i.test(String(ct))) return false;
  let f; try { f = new URLSearchParams(String(body)); } catch { return false; }
  const seen = new Set(); let n = 0;
  for (const [k] of f) { n++; if (!SAML_KEYS.has(k) || seen.has(k)) return false; seen.add(k); }
  return n > 0 && (seen.has('SAMLResponse') || seen.has('SAMLRequest'));
}
const LOGOFF_RE = /^\/sap\/public\/bc\/icf\/logoff\/?$/;
const KC_POST_RE = /^(?:\/auth)?\/realms\/[\w.-]+\/(login-actions\/authenticate|protocol\/saml(\/[\w.-]*)?|protocol\/openid-connect\/logout)\/?$/;
const KC_GET_RE = /^(?:\/auth)?\/(realms\/[\w.-]+\/|resources\/|js\/)/;
const BAD_PATH = /[%\\;#]|\.\.|\/\/|[^\x21-\x7e]/;
const QPARAM_OK = new Set(['sap-client', 'sap-language']);   // بارامترات SAP العامة المسموحة على طلبات الكتابة
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

// ── إخفاء: Accounts('…')/FormBundles(FormBundleID='…') ⇒ (':k') · أرقام ≥4 ⇒ # — للتسجيل بس ──
export function maskOData(p) {
  return String(p || '').split('?')[0].replace(/\('[^']*'\)/g, "(':k')").replace(/\(([A-Za-z_]\w*)='[^']*'\)/g, "($1=':k')").replace(/\([^)':=]*\)/g, '(:k)').replace(/\d{4,}/g, '#').slice(0, 160);
}
export function maskUrl(u) { try { const x = new URL(u); return x.host + maskOData(x.pathname); } catch { return ':bad'; } }
const nm = (s) => String(s || '').replace(/\('[^']*'\)/g, '').replace(/[^\w$.:/=-]/g, '').replace(/\d{4,}/g, '#').slice(0, 60);   // اسم للتسجيل (من غير قيم)

// ── اسم الكيان من مسار OData (لقراءة الردود بس — مش للأمان) ──
export function entityOf(path) {
  const p = String(path || '').split('?')[0].replace(/\/+$/, '');
  const last = p.split('/').pop() || '';
  return last.replace(/\(.*\)$/, '');
}
const hdr = (h, name) => { if (!h) return null; const k = Object.keys(h).find((x) => x.toLowerCase() === name.toLowerCase()); return k === undefined ? null : String(h[k]); };

// ═════════ Content-Type: نوع + params (token أو quoted-string) — param مكرر/شكل غلط ⇒ null ═════════
const TOK = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+/;
export function ctParams(ct) {
  const s = String(ct == null ? '' : ct); let i = 0; const n = s.length;
  const ws = () => { while (i < n && (s[i] === ' ' || s[i] === '\t')) i++; };
  ws(); const m = /^([!#$%&'*+.^_`|~0-9A-Za-z-]+)\/([!#$%&'*+.^_`|~0-9A-Za-z-]+)/.exec(s.slice(i)); if (!m) return null;
  i += m[0].length; const type = (m[1] + '/' + m[2]).toLowerCase(), params = new Map();
  for (;;) {
    ws(); if (i >= n) break; if (s[i] !== ';') return null; i++; ws();
    const k = TOK.exec(s.slice(i)); if (!k) return null; i += k[0].length;
    if (s[i] !== '=') return null; i++;
    let v = '';
    if (s[i] === '"') {
      i++; let done = false;
      while (i < n) { const c = s[i]; if (c === '\\') { if (i + 1 >= n) return null; v += s[i + 1]; i += 2; continue; } if (c === '"') { i++; done = true; break; } v += c; i++; }
      if (!done) return null;
    } else { const t = TOK.exec(s.slice(i)); if (!t) return null; v = t[0]; i += v.length; }
    const key = k[0].toLowerCase(); if (params.has(key)) return null; params.set(key, v);
  }
  return { type, params };
}
const charsetOk = (p) => !p.params.has('charset') || /^utf-8$/i.test(p.params.get('charset'));
export function boundaryOf(ct) { const p = ctParams(ct); return (p && p.params.get('boundary')) || ''; }

// ═════════ هيدرز صارمة: مفيش طي (سطر بيبدأ بمسافة) ولا تكرار ولا سطر من غير «:» ═════════
function strictHeaders(lines) {
  const h = {};
  for (const ln of lines) {
    if (/^[ \t]/.test(ln)) return null;                                                   // obs-fold
    const m = /^([!#$%&'*+.^_`|~0-9A-Za-z-]+):[ \t]*(.*?)[ \t]*$/.exec(ln); if (!m) return null;
    const k = m[1].toLowerCase(); if (has(h, k)) return null;                             // مكرر
    h[k] = m[2];
  }
  return h;
}
// طلب HTTP جوه جزء application/http: «METHOD URL HTTP/1.1» + هيدرز + سطر فاضي + جسم
function parseInnerStrict(lines) {
  const m = /^([A-Z]+) (\S+) HTTP\/1\.1$/.exec(lines[0] || ''); if (!m || !METHODS.has(m[1])) return null;
  let e = lines.indexOf('', 1); if (e < 0) e = lines.length;
  const headers = strictHeaders(lines.slice(1, e)); if (!headers) return null;
  return { method: m[1], url: m[2], headers, body: lines.slice(e + 1).join('\r\n').replace(/\s+$/, '') };
}
// ═════════ multipart/mixed صارم (طلبات $batch) ⇒ [{method,url,headers,body,cs?}] أو null ═════════
export function parseBatch(body, contentType, depth = 0) {
  if (depth > 1 || body == null) return null;                                             // batch ⇒ changeset (مفيش أعمق)
  const p = ctParams(contentType); if (!p || p.type !== 'multipart/mixed' || !charsetOk(p)) return null;
  for (const k of p.params.keys()) if (k !== 'boundary' && k !== 'charset') return null;
  const b = p.params.get('boundary'); if (!b || !/^[0-9A-Za-z'()+_,\-./:=?]{1,70}$/.test(b)) return null;
  const txt = String(body); if (/\r(?!\n)/.test(txt) || txt.includes('\0')) return null;
  const lines = txt.split('\n').map((x) => x.replace(/\r$/, ''));
  const D = '--' + b, trim = (l) => l.replace(/[ \t]+$/, '');
  let i = 0;
  while (i < lines.length && trim(lines[i]) !== D && trim(lines[i]) !== D + '--') { if (lines[i].trim() !== '') return null; i++; }   // preamble: مسافات بس
  if (i >= lines.length) return null;
  const parts = []; let cur = [], closed = trim(lines[i]) === D + '--';
  for (i = i + 1; !closed && i < lines.length; i++) {
    const l = lines[i], t = trim(l);
    if (t === D || t === D + '--') { parts.push(cur); cur = []; if (t === D + '--') { closed = true; i++; break; } continue; }
    if (l.startsWith(D)) return null;                                                     // سطر شبه الحد ⇒ ملتبس
    cur.push(l);
  }
  if (!closed) return null;
  if (!parts.length) i = Math.max(i, lines.findIndex((l) => trim(l) === D + '--') + 1);
  for (; i < lines.length; i++) if (lines[i].trim() !== '') return null;                  // epilogue: مسافات بس
  const ops = [];
  for (const pl of parts) {
    const e = pl.indexOf(''); if (e <= 0) return null;
    const h = strictHeaders(pl.slice(0, e)); if (!h) return null;
    for (const k of Object.keys(h)) if (!PART_HDRS.has(k)) return null;
    if (has(h, 'content-transfer-encoding') && !/^binary$/i.test(h['content-transfer-encoding'])) return null;
    const pc = ctParams(h['content-type']); if (!pc || !charsetOk(pc)) return null;
    const rest = pl.slice(e + 1);
    if (pc.type === 'multipart/mixed') {
      if (depth >= 1) return null;
      const sub = parseBatch(rest.join('\r\n'), h['content-type'], depth + 1); if (!sub) return null;
      sub.forEach((o) => { o.cs = true; ops.push(o); }); continue;
    }
    if (pc.type === 'application/http') {
      for (const k of pc.params.keys()) if (k !== 'msgtype' && k !== 'charset') return null;
      const r = parseInnerStrict(rest); if (!r) return null; ops.push(r); continue;
    }
    return null;   // نوع جزء مش معروف ⇒ fail-closed
  }
  return ops;
}

// ═════════ فك متسامح — للردود بس (قراءة الخانات/الرسائل، مش للأمان) + الموقع الوهمي ═════════
function splitLoose(body, boundary) {
  const d = '--' + boundary, txt = String(body);
  const start = txt.indexOf(d); if (start < 0) return null;
  const parts = []; let pos = start;
  for (let g = 0; g < 500; g++) {
    let lineEnd = txt.indexOf('\n', pos); if (lineEnd < 0) lineEnd = txt.length;
    const marker = txt.slice(pos, lineEnd).replace(/\r$/, '').replace(/[ \t]+$/, '');
    if (marker === d + '--') return parts;
    if (marker !== d || lineEnd >= txt.length) return null;
    const next = txt.indexOf('\n' + d, lineEnd); if (next < 0) return null;
    let chunk = txt.slice(lineEnd + 1, next); if (chunk.endsWith('\r')) chunk = chunk.slice(0, -1);
    parts.push(chunk); pos = next + 1;
  }
  return null;
}
function headBodyLoose(chunk) {
  const ph = (t) => { const h = {}; for (const ln of String(t).split(/\r?\n/)) { const i = ln.indexOf(':'); if (i > 0) h[ln.slice(0, i).trim().toLowerCase()] = ln.slice(i + 1).trim(); } return h; };
  const m = /\r?\n\r?\n/.exec(chunk); if (!m) return { headers: ph(chunk), body: '' };
  return { headers: ph(chunk.slice(0, m.index)), body: chunk.slice(m.index + m[0].length) };
}
export function parseInnerHttp(t) {
  const s = String(t).replace(/^\s+/, ''); const nl = s.search(/\r?\n/); const first = nl < 0 ? s : s.slice(0, nl);
  const m = /^([A-Z]+)\s+(\S+)(?:\s+HTTP\/\d(?:\.\d)?)?$/.exec(first.trim()); if (!m) return null;
  const rest = nl < 0 ? '' : s.slice(nl).replace(/^\r?\n/, '');
  const hb = /^\r?\n/.test(rest) ? { headers: {}, body: rest.replace(/^\r?\n/, '') } : headBodyLoose(rest);
  return { method: m[1], url: m[2], headers: hb.headers, body: hb.body.replace(/\s+$/, '') };
}
export function parseInnerResp(t) {
  const s = String(t).replace(/^\s+/, ''); const nl = s.search(/\r?\n/); const first = nl < 0 ? s : s.slice(0, nl);
  const m = /^HTTP\/\d(?:\.\d)?\s+(\d{3})/.exec(first.trim()); if (!m) return null;
  const rest = nl < 0 ? '' : s.slice(nl).replace(/^\r?\n/, '');
  const hb = /^\r?\n/.test(rest) ? { headers: {}, body: rest.replace(/^\r?\n/, '') } : headBodyLoose(rest);
  return { status: Number(m[1]), headers: hb.headers, body: hb.body.replace(/\s+$/, '') };
}
export function parseBatchLoose(body, contentType, depth = 0, inner = parseInnerHttp) {
  if (depth > 3 || body == null) return null;
  let b = (/boundary=("?)([^";,\s]+)\1/i.exec(String(contentType || '')) || [])[2] || '';
  if (!b) { const m = /^\s*--([\w.'()+,\/:=?-]{1,90})\r?\n/.exec(String(body)); if (!m) return null; b = m[1]; }
  const parts = splitLoose(body, b); if (!parts) return null;
  const ops = [];
  for (const p of parts) {
    const { headers, body: pb } = headBodyLoose(p.replace(/^\r?\n/, ''));
    const ct = headers['content-type'] || '';
    if (/^multipart\/mixed/i.test(ct)) { const sub = parseBatchLoose(pb, ct, depth + 1, inner); if (!sub) return null; ops.push(...sub); continue; }
    if (/^application\/http/i.test(ct)) { const r = inner(pb); if (!r) return null; ops.push(r); continue; }
    return null;
  }
  return ops;
}
export const parseBatchResponse = (body, contentType) => parseBatchLoose(body, contentType, 0, parseInnerResp);

// ═════════ JSON صارم: tokenizer كامل (RFC 8259) — مفتاح مكرر بعد فك الـescapes ⇒ dup-key ═════════
export function strictJson(text) {
  const s = String(text); let i = 0; const n = s.length;
  const fail = (e) => { throw new Error(e); };
  const ws = () => { while (i < n && (s[i] === ' ' || s[i] === '\t' || s[i] === '\n' || s[i] === '\r')) i++; };
  const ESC = { '"': '"', '\\': '\\', '/': '/', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t' };
  const str = () => {
    i++; let o = '';
    for (;;) {
      if (i >= n) fail('eof'); const c = s[i];
      if (c === '"') { i++; return o; }
      if (c === '\\') {
        const e = s[i + 1]; i += 2;
        if (e === 'u') { const h = s.slice(i, i + 4); if (!/^[0-9a-fA-F]{4}$/.test(h)) fail('esc'); o += String.fromCharCode(parseInt(h, 16)); i += 4; }
        else if (e !== undefined && has(ESC, e)) o += ESC[e];
        else fail('esc');
        continue;
      }
      if (c.charCodeAt(0) < 0x20) fail('ctl'); o += c; i++;
    }
  };
  const val = (dep) => {
    if (dep > 8) fail('deep'); ws(); const c = s[i];
    if (c === '{') {
      i++; const o = Object.create(null), keys = []; ws();
      if (s[i] === '}') { i++; return { t: 'obj', o, keys }; }
      for (;;) {
        ws(); if (s[i] !== '"') fail('key'); const k = str(); ws(); if (s[i] !== ':') fail('colon'); i++;
        if (has(o, k)) fail('dup-key'); o[k] = val(dep + 1); keys.push(k); ws();
        if (s[i] === ',') { i++; continue; } if (s[i] === '}') { i++; return { t: 'obj', o, keys }; } fail('obj');
      }
    }
    if (c === '[') {
      i++; const a = []; ws(); if (s[i] === ']') { i++; return { t: 'arr', a }; }
      for (;;) { a.push(val(dep + 1)); ws(); if (s[i] === ',') { i++; continue; } if (s[i] === ']') { i++; return { t: 'arr', a }; } fail('arr'); }
    }
    if (c === '"') return { t: 'str', v: str() };
    const m = /^(?:-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null)/.exec(s.slice(i)); if (!m) fail('tok');
    i += m[0].length; const v = m[0];
    return v === 'true' || v === 'false' ? { t: 'bool', v: v === 'true' } : v === 'null' ? { t: 'null', v: null } : { t: 'num', v: Number(v) };
  };
  try { const v = val(0); ws(); if (i !== n) fail('trail'); return { ok: true, v }; } catch (e) { return { ok: false, err: e.message === 'dup-key' ? 'dup-key' : 'bad-json' }; }
}
const scalar = (x) => x.t === 'str' || x.t === 'num' || x.t === 'bool' || x.t === 'null';
// جسم الكتابة ⇒ {ok, rule, v (القيم البسيطة), names} · ctype: هيدر Content-Type (undefined = ما تفحصهوش — جسم فاضي)
// (V4.973 · المالك 27/12: «حل جذري») حفظ مسودة المرتبات: مهمة 96 وقفت على ContractObject بس لأنها مش في القايمة. القاعدة بدل القايمة (cfg.softKeys — المرتبات بس · FormBundles بس):
//  أي خانة زيادة مسموحة لو قيمة بسيطة (أو null/كائن فاضي) واسمها مش خطر وقيمتها مش كلمة تقديم/توقيع/دفع — والحماية من الثوابت: StatusID=DRAFT بالظبط + الحساب + الفترة + U001/UP01 + المسار (بعد checkBody زي ما هي)
const SOFT_KEY = /^[A-Za-z][A-Za-z0-9_]{0,40}$/;
const softOk = (k, x) => SOFT_KEY.test(k) && !PAY_DANGER_NAME.test(k) && !/status|action|rule|process|operation|mode|method|function|event/i.test(k) && ((scalar(x) && !(x.t === 'str' && (x.v.length > 120 || PAY_DANGER_VAL.test(x.v)))) || (x.t === 'obj' && !x.keys.length));
export function checkBody(text, ent, ctype, cfg = {}) {
  const out = { ok: false, rule: '', v: {}, names: [] };
  const t = text == null ? '' : String(text);
  if (ent === 'UnlockObjects' && t.trim() === '') { out.ok = true; return out; }
  if (ctype !== undefined) {
    const p = ctParams(ctype);
    if (!p || p.type !== 'application/json' || !charsetOk(p) || [...p.params.keys()].some((k) => k !== 'charset')) { out.rule = 'content-type'; return out; }
  }
  const j = strictJson(t); if (!j.ok) { out.rule = j.err; return out; }
  let v = j.v; if (v.t !== 'obj') { out.rule = 'bad-body'; return out; }
  if (has(v.o, 'd')) { if (v.keys.length !== 1 || v.o.d.t !== 'obj') { out.rule = 'd-mixed'; return out; } v = v.o.d; }
  const allow = BODY_KEYS[ent] || new Set();
  for (const k of v.keys) {
    const x = v.o[k];
    if (k === '__metadata') { if (x.t !== 'obj' || x.keys.some((mk) => !META_KEYS.has(mk) || x.o[mk].t !== 'str')) { out.rule = 'nested'; out.names.push(ent + '.__metadata'); return out; } continue; }
    if (!allow.has(k) && cfg.softKeys && ent === 'FormBundles' && softOk(k, x)) { (out.soft = out.soft || []).push(nm(k)); continue; }
    if (!allow.has(k)) { out.rule = 'unknown-key'; out.names.push(ent + '.' + nm(k)); return out; }
    if (!scalar(x)) { out.rule = 'nested'; out.names.push(ent + '.' + nm(k)); return out; }
    out.v[k] = x.v;
  }
  // فحص عميق (كل المفاتيح في كل المستويات): status/action ⇒ draft · rule ⇒ 21/01
  const deep = (o) => {
    for (const k of o.keys) {
      const x = o.o[k];
      if (/status|action/i.test(k) && !(x.t === 'str' && x.v.toLowerCase() === 'draft')) return 'status';
      if (/rule/i.test(k) && !(x.t === 'str' && RULES_OK.has(x.v))) return 'rule-id';
      if (x.t === 'obj') { const r = deep(x); if (r) return r; }
    }
    return '';
  };
  const dr = deep(v); if (dr) { out.rule = dr; return out; }
  out.ok = true; return out;
}

// ═════════ المسار النسبي جوه الخدمة ⇒ {special, segs:[{name,key,kname}]} أو null — صارم ═════════
const SEG_RE = /^([A-Za-z_][A-Za-z0-9_]{0,60})(?:\('([^'\/\\%#;?()]*)'\)|\(([A-Za-z_][A-Za-z0-9_]{0,40})='([^'\/\\%#;?()]*)'\))?$/;
// (V4.933 · vat933) مسار قراءة أوسع (GET/HEAD بس): لحد 3 أجزاء · مفاتيح بأي نوع (رقم/guid'…'/مركّبة) · لاحقة $count/$value — الاسم لسه لازم يعدّي على القائمة
const RSEG_RE = /^([A-Za-z_][A-Za-z0-9_]{0,60})(?:\(([^()\/\\%#;?]{0,200})\))?$/;
export function parseReadPath(rel) {
  const r = String(rel); if (!r || BAD_PATH.test(r) || r.startsWith('/') || r.endsWith('/')) return null;
  const parts = r.split('/'); let suffix = '';
  if (parts.length > 1 && /^\$(count|value)$/.test(parts[parts.length - 1])) suffix = parts.pop();
  if (!parts.length || parts.length > 3) return null;
  const segs = []; for (const x of parts) { const m = RSEG_RE.exec(x); if (!m) return null; segs.push({ name: m[1] }); }
  return { segs, suffix };
}
// شكل المسار من غير قيم (للتسجيل لما يتمنع): المفاتيح ⇒ (:k) · الأرقام ⇒ #
export const pathShape = (rel) => String(rel || '').split('?')[0].replace(/\([^)]*\)/g, '(:k)').replace(/\d{4,}/g, '#').slice(0, 60);
// EntitySets من $metadata (الأسماء بس) — القراءة عليها مسموحة لو مش FunctionImport ومش اسم خطر
export function entitySets(xml) {
  const out = []; const re = /<(?:\w+:)?EntitySet\b[^>]*?\bName="([A-Za-z_]\w{0,60})"/g; let x;
  while ((x = re.exec(String(xml || ''))) && out.length < 300) out.push(x[1]);
  return out;
}
const DANGER_NAME = /submit|send|approve|delete|remove|request|change|unlock|lock|create|update|post|file|cancel|sign/i;
export function readNameOk(srv, name, cfg = {}) {
  if (has(RO_SERVICES, srv)) return RO_SERVICES[srv].has(name);   // (942) خدمة قراءة بس: القايمة الصريحة بس (مش $metadata)
  if (READ_SETS.has(name)) return true;
  const sets = cfg.sets && cfg.sets[srv], fi = cfg.fi && cfg.fi[srv];
  return !!(sets && sets.has(name) && !(fi && fi.has(name)) && !DANGER_NAME.test(name));
}
// خدمات قراءة بس (الجذر + $metadata · من غير batch ولا كيانات): USERMANAGEMENT بيتطلب وقت فتح التطبيق
const RO_META_RE = /^\/sap\/opu\/odata\/IWBEP\/USERMANAGEMENT\/(\$metadata)?$/;
const UM_RE = /^\/sap\/opu\/odata\/IWBEP\/(USERMANAGEMENT)\/(.+)$/;   // (934) قراءة بس: GET مباشر أو batch كله GET
// (V4.934 · vat934) FunctionImports قراءة بقائمة صريحة (المهمة #16: GetAgentUserGroup اتمنع ⇒ التطبيق ما بناش صفحة البداية):
//  GET بس (مباشر أو جوه batch) · على الخدمة دي بس · و$metadata الخدمة لازم معلنها m:HttpMethod="GET" (POST/غير معروف ⇒ منع)
//  RequestChange / UnlockObjects (GET) / أي FI تاني ⇒ ممنوع.
export const FI_GET_OK = { ERP_FMCA_MC_SRV: new Set(['GetAgentUserGroup', 'GetUserGroups', 'GetAccounts', 'GetAllowedCommunicationMethods', 'GetForms', 'GetFormData']), USERMANAGEMENT: new Set(['CurrentUser']),
  [SRV_SUB]: new Set(['GetEnable']) };   // (942 · تسجيل 23/12) GetEnable (حالة تفعيل التوقيع) — $metadata الاشتراك معلنها GET
export function functionImportMethods(xml) {
  const out = {}; const re = /<(?:\w+:)?FunctionImport\b([^>]*)>/g; let x, n = 0;
  while ((x = re.exec(String(xml || ''))) && n++ < 120) {
    const nmM = /\bName="([A-Za-z_]\w{0,60})"/.exec(x[1]); if (!nmM) continue;
    const hm = /\b(?:\w+:)?HttpMethod="([A-Za-z]{3,7})"/.exec(x[1]);
    out[nmM[1]] = hm ? hm[1].toUpperCase() : '';
  }
  return out;
}
export function parseResPath(rel) {
  const r = String(rel); if (!r || BAD_PATH.test(r) || r.startsWith('/') || r.endsWith('/')) return null;
  if (r === '$batch' || r === '$metadata') return { special: r, segs: [] };
  const segs = r.split('/'); if (segs.length > 2) return null;
  const out = [];
  for (const s of segs) { const m = SEG_RE.exec(s); if (!m) return null; out.push({ name: m[1], key: m[2] !== undefined ? m[2] : m[4] !== undefined ? m[4] : null, kname: m[3] || '' }); }
  return { special: '', segs: out };
}
const ODATA_RE = /^\/sap\/opu\/odata\/sap\/([A-Za-z0-9_]{1,60})\/(.*)$/;
const splitQuery = (u) => { const s = String(u); const q = s.indexOf('?'); return q < 0 ? [s, ''] : [s.slice(0, q), s.slice(q + 1)]; };
function queryOk(q, write) {
  if (!q) return true; if (/[#\\\s]/.test(q)) return false;
  if (!write) return true;
  for (const kv of q.split('&')) { const k = kv.split('=')[0]; if (!QPARAM_OK.has(k) || !/^[\w-]*$/.test(kv.slice(k.length + 1))) return false; }
  return true;
}
const decodeSafe = (s) => { try { return decodeURIComponent(s); } catch { return '\u0000'; } };

// ═════════ عملية OData واحدة ⇒ {ok, rule, m, ent, rid?, st?, names} ═════════
//  op: {method, url (نسبي للخدمة), headers, body} · ctx: {srv, batch:boolean, cfg:{draftId, created}}
const PDF_RE = /^FormPDFSet\(FormNo='([A-Za-z0-9]{1,12})'\)\/\$value$/;
export function checkOp(op, ctx) {
  const cfg = ctx.cfg || {}, m0 = String(op.method || '');
  const o = { m: m0, ent: '', ok: false, rule: '', names: [] };
  const no = (r, name) => { o.rule = r; if (name) o.names.push(nm(name)); return o; };
  if (!METHODS.has(m0)) return no('method');
  const h = op.headers || {};
  if (hdr(h, 'x-http-method-override') !== null || hdr(h, 'x-method-override') !== null) return no('override-header');
  const ovRaw = hdr(h, 'x-http-method');
  let m = m0;
  if (ovRaw !== null) { const ov = ovRaw.trim(); if (m0 !== 'POST' || !UPD_VERBS.has(ov)) return no('override'); m = ov; o.m = m; }
  if (m === 'DELETE') return no('delete');
  const [rawPath, q] = splitQuery(op.url);
  if (ctx.batch && (/^[a-z][a-z0-9+.-]*:/i.test(rawPath) || rawPath.startsWith('/'))) return no('abs-path');
  if ((m === 'GET' || m === 'HEAD') && rawPath !== '$metadata' && rawPath !== '$batch') {   // (933) القراءة بالمسار الأوسع
    if (!queryOk(q, false)) return no('bad-query');
    const fiM = /^([A-Za-z_]\w{0,60})(?:\(\))?$/.exec(rawPath);   // (934) FunctionImport قراءة من القائمة
    if (fiM && FI_GET_OK[ctx.srv] && FI_GET_OK[ctx.srv].has(fiM[1])) {
      o.ent = fiM[1];
      const meth = cfg.fim && cfg.fim[ctx.srv] ? cfg.fim[ctx.srv][fiM[1]] : undefined;
      if (m !== 'GET' || meth !== 'GET') return no('fi-method', ctx.srv + '/' + fiM[1] + ':' + (meth || 'unknown'));
      o.ok = true; o.rule = 'fi-read'; return o;
    }
    if (/FormPDF/i.test(rawPath)) {   // (948) «طباعة النموذج (PDF)»: GET بالشكل المضبوط بس، في مهمة الطباعة بس، ولرقم نموذج من القايمة المقروءة
      o.ent = 'FormPDFSet/$value'; const pm = PDF_RE.exec(rawPath);
      if (ctx.srv !== SRV_SH || m !== 'GET' || ctx.batch || q || !pm) return no('pdf-shape');
      if (cfg.pdf !== true || !(cfg.pdfIds && cfg.pdfIds.has(pm[1]))) return no('pdf-mode');
      o.ok = true; o.rule = 'pdf-read'; return o;
    }
    const rr = parseReadPath(rawPath); if (!rr) return no('bad-path', 'shape:' + pathShape(rawPath));
    o.ent = rr.segs[rr.segs.length - 1].name + (rr.suffix ? '/' + rr.suffix : '');
    for (const s of rr.segs) if (!readNameOk(ctx.srv, s.name, cfg)) return no('unknown-name', ctx.srv + '/' + s.name);
    o.ok = true; o.rule = 'read'; return o;
  }
  const res = parseResPath(rawPath); if (!res) return no('bad-path', 'shape:' + pathShape(rawPath));
  if (res.special === '$batch') return no('nested-batch');
  const segs = res.segs, last = segs[segs.length - 1] || { name: res.special, key: null };
  o.ent = last.name;
  if (m === 'GET' || m === 'HEAD') {
    if (!queryOk(q, false)) return no('bad-query');
    if (res.special === '$metadata') { if (ctx.batch) return no('metadata-in-batch'); o.ok = true; o.rule = 'metadata'; return o; }
    for (const s of segs) if (!readNameOk(ctx.srv, s.name, cfg)) return no('unknown-name', ctx.srv + '/' + s.name);
    o.ok = true; o.rule = 'read'; return o;
  }
  // ── كتابة ──
  const ent = last.name;
  if (ent === 'UnlockObjects') {
    if (ctx.srv !== SRV_SH) return no('unlock-srv', ctx.srv + '/UnlockObjects');
    if (m !== 'POST' || ovRaw !== null || segs.length !== 1 || last.key !== null) return no('unlock-verb');
    if (!queryOk(q, false)) return no('bad-query');
    for (const kv of q ? q.split('&') : []) {
      const k = kv.split('=')[0];
      if (!/^[A-Za-z]\w{0,40}$/.test(k) || !/^'?[\w-]{0,40}'?$/.test(decodeSafe(kv.slice(k.length + 1)))) return no('unlock-query', 'UnlockObjects?' + k);
    }
    const nonEmpty = op.body != null && String(op.body).trim() !== '';
    const b = checkBody(op.body, 'UnlockObjects', nonEmpty ? (hdr(h, 'content-type') ?? '') : undefined); o.names.push(...b.names);
    if (!b.ok) return no('unlock-' + b.rule);
    o.ok = true; o.rule = 'unlock'; return o;
  }
  if (cfg.pdf === true) return no('pdf-readonly', ctx.srv + '/' + ent);   // (948) مهمة الطباعة قراءة بس — ولا حتى مسودة
  if (ent !== 'FormBundleRules' && ent !== 'FormBundles') return no('not-allowed', ctx.srv + '/' + ent);
  if (cfg.requireAcct !== false && !cfg.acct) return no('no-acct');   // أي كتابة قبل ما رقم الحساب يتثبت (من FilingObligations/FormBundles تحت Accounts) ⇒ منع
  if (ctx.srv !== SRV_ERP) return no('write-srv', ctx.srv + '/' + ent);
  if (!queryOk(q, true)) return no('bad-query');
  const b = checkBody(op.body, ent, hdr(h, 'content-type') ?? '', cfg); o.names.push(...b.names); if (b.soft) o.soft = b.soft;
  const pinBad = b.ok ? pinCheck(b.v, segs, cfg) : ''; if (pinBad) { o.rid = typeof b.v.RuleID === 'string' ? b.v.RuleID.slice(0, 8) : ''; return no(pinBad, ent + '.' + pinBad.slice(4)); }
  if (ent === 'FormBundleRules') {
    o.rid = typeof b.v.RuleID === 'string' ? b.v.RuleID.slice(0, 8) : '';
    if (m !== 'POST' || ovRaw !== null || segs.length !== 1 || last.key !== null) return no('rules-verb');
    if (!b.ok) return no(b.rule);
    if (typeof b.v.RuleID !== 'string' || !RULES_OK.has(b.v.RuleID)) return no('rule-id');
    o.ok = true; o.rule = 'rules-' + b.v.RuleID; return o;
  }
  // FormBundles
  o.st = typeof b.v.StatusID === 'string' ? b.v.StatusID.slice(0, 16) : '';
  if (!b.ok) return no(b.rule);
  if (typeof b.v.StatusID !== 'string' || b.v.StatusID.toLowerCase() !== 'draft') return no('status');
  const bid = typeof b.v.FormBundleID === 'string' ? b.v.FormBundleID : b.v.FormBundleID == null ? '' : '?';
  if (m === 'POST' && ovRaw === null) {   // إنشاء: POST على المجموعة بس (FormBundles أو Accounts('…')/FormBundles)
    const coll = last.key === null && (segs.length === 1 || (segs[0].name === 'Accounts' && segs[0].key !== null && !segs[0].kname));
    if (!coll) return no('create-path');
    if (bid !== '') return no('create-with-id');
    if (cfg.draftId || cfg.created) return no('draft-exists');   // فيه مسودة (أو اتعملت واحدة في التشغيل ده) ⇒ التعديل عليها بس
    o.ok = true; o.rule = 'draft-create'; return o;
  }
  if (!UPD_VERBS.has(m)) return no('bundle-verb');
  // (942 · تسجيل 23/12) الموقع بيعدّل المسودة على Accounts('<الحساب>')/FormBundles('<المسودة>') (getAccountPath()+"FormBundles"+id) — الحساب بيتفحص في pinCheck
  const updColl = segs.length === 1 || (segs.length === 2 && segs[0].name === 'Accounts' && segs[0].key !== null && !segs[0].kname);
  if (!updColl || last.key === null || (last.kname && last.kname !== 'FormBundleID')) return no('update-path');
  if (!cfg.draftId) return no('no-draft');
  if (last.key !== cfg.draftId || (bid !== '' && bid !== cfg.draftId)) return no('other-draft');
  o.ok = true; o.rule = 'draft-update'; return o;
}

// قيم الجسم + مفتاح Accounts('…') في المسار لازم تطابق المهمة ⇒ '' أو 'pin:<Key>'
function pinCheck(v, segs, cfg) {
  for (const [k, want] of Object.entries(cfg.pin || PIN_CONST)) if (has(v, k) && (want instanceof RegExp ? !(typeof v[k] === 'string' && want.test(v[k])) : v[k] !== want)) return 'pin:' + k;   // (964) cfg.pin: ثوابت نموذج تاني (إقرار المرتبات U001/UP01)
  const acct = cfg.acct ? String(cfg.acct) : '', need = cfg.requireAcct !== false;   // fail-closed: من غير رقم حساب مثبّت ⇒ أي AccountID/Accounts('…') في كتابة ممنوع
  if (has(v, 'AccountID') && (acct ? v.AccountID !== acct : need)) return 'pin:AccountID';
  if (has(v, 'PeriodID') && cfg.period && v.PeriodID !== String(cfg.period)) return 'pin:PeriodID';
  for (const sg of segs) if (sg.name === 'Accounts' && (acct ? sg.key !== acct : need)) return 'pin:Accounts';
  return '';
}

// ═════════ التصنيف حسب الدومين ═════════
export function hostKind(url, cfg = {}) {
  let u; try { u = new URL(url); } catch { return 'bad'; }
  if (u.protocol === 'data:' || u.protocol === 'blob:') return 'local';
  if (u.username || u.password) return 'bad';
  const site = cfg.site || SITE_HOSTS, auth = cfg.auth || AUTH_HOSTS;
  const dryOk = cfg.dry && u.protocol === 'http:' && /^(127\.0\.0\.[12]|localhost)$/.test(u.hostname);   // (964) 127.0.0.2 = منظومة المرتبات الوهمية
  if (u.protocol !== 'https:' && !dryOk) return 'other';
  if (site.includes(u.hostname)) return 'site';
  if (auth.includes(u.hostname)) return 'auth';
  return 'other';
}

// ═════════ الطلب كله ⇒ {ok, rule, kind, m, p, ops, names} ═════════
//  req: {method, url, headers, body (نص أو Buffer أو null)} · cfg: {site, auth, dry, draftId, created, acct, period, requireAcct}
export function check(req, cfg = {}) {
  const m = String(req.method || ''), url = String(req.url || '');
  const kind = hostKind(url, cfg);
  const out = { ok: false, rule: '', kind, m, p: maskUrl(url), ops: [], names: [] };
  const no = (r, name) => { out.rule = r; if (name) out.names.push(nm(name)); return out; };
  if (kind === 'local') { out.ok = m === 'GET'; out.rule = out.ok ? 'local' : 'local-write'; return out; }
  if (kind === 'bad') return no('bad-url');
  if (kind === 'other') return no('other-host');
  if (!METHODS.has(m)) return no('method');
  const h = req.headers || {};
  if (hdr(h, 'x-http-method-override') !== null || hdr(h, 'x-method-override') !== null) return no('override-header');
  const xm = hdr(h, 'x-http-method');
  const u = new URL(url), path = u.pathname, read = (m === 'GET' || m === 'HEAD') && xm === null;
  let body = null;
  if (req.body != null) {
    if (Buffer.isBuffer(req.body)) { try { body = new TextDecoder('utf-8', { fatal: true }).decode(req.body); } catch { return no('bad-utf8'); } }
    else body = String(req.body);
  }
  const ce = hdr(h, 'content-encoding'); if (ce !== null && !/^identity$/i.test(ce)) return no('content-encoding');
  if (kind === 'auth') {
    if (BAD_PATH.test(path)) return no('bad-path');
    if (read && KC_GET_RE.test(path)) { out.ok = true; out.rule = 'kc-read'; return out; }
    if (m === 'POST' && xm === null && KC_POST_RE.test(path)) { out.ok = true; out.rule = 'kc-login'; return out; }
    return no('auth-not-allowed', 'auth:' + path.split('/').slice(0, 4).join('/'));
  }
  // ── الموقع ──
  if (m === 'POST' && xm === null && SAML_ACS_RE.test(path)) {
    for (const [k] of u.searchParams) if (!QPARAM_OK.has(k)) return no('saml-query', 'saml?' + k);
    if (!samlBodyOk(body, hdr(h, 'content-type'))) return no('saml-body', 'saml-body');
    out.ok = true; out.rule = 'saml-acs'; return out;
  }
  if (m === 'POST' && xm === null && (path === APP_PATH || (cfg.appPaths || []).includes(path))) {   // (964) cfg.appPaths: مدخل منظومة المرتبات   // (932) رجوع SAP لمدخل التطبيق بعد الدخول
    const acs = Number(cfg.acsOk || 0), n = Number(cfg.appPost || 0);
    if (!(acs > 0)) return no('app-post-no-acs', 'app-post');
    if (n >= APP_ENTRY_MAX || n >= acs) return no('app-post-limit', 'app-post');
    for (const [k] of u.searchParams) if (!(QPARAM_OK.has(k) || /^sap-[a-z0-9-]{1,40}$/i.test(k))) return no('app-post-query', 'app?' + k);
    if (!appEntryBodyOk(body, hdr(h, 'content-type'))) return no('app-post-body', 'app-post-body');
    out.ok = true; out.rule = 'app-entry'; return out;
  }
  if ((read || (m === 'POST' && xm === null)) && LOGOFF_RE.test(path)) {   // الخروج: redirectURL فاضي أو صفحة التطبيق بس (مش open redirect)
    for (const [k, v] of u.searchParams) if (!(k === 'redirectURL' && (v === '' || v === APP_PATH || (cfg.appPaths || []).includes(v))) && !QPARAM_OK.has(k)) return no('logoff-redirect', 'logoff?' + k);
    out.ok = true; out.rule = 'logoff'; return out;
  }
  if (read && RO_META_RE.test(path) && queryOk(u.search.slice(1), false)) { out.ok = true; out.rule = 'ro-meta'; return out; }   // (933)
  const um = UM_RE.exec(path);
  if (um && um[2] !== '$metadata') {   // (934) USERMANAGEMENT: قراءة بس (CurrentUser + EntitySets من $metadata بتاعها) — أي كتابة ⇒ منع (ووقف)
    const srvU = um[1];
    if (um[2] === '$batch') {
      if (m !== 'POST' || xm !== null) return no('batch-verb');
      const ops = parseBatch(body, hdr(h, 'content-type')); if (!ops) return no('bad-batch'); if (!ops.length) return no('empty-batch');
      for (const op of ops) { const r = (op.method === 'GET' || op.method === 'HEAD') ? checkOp(op, { srv: srvU, batch: true, cfg }) : { m: op.method, ent: '', ok: false, rule: 'um-write', names: ['um-write'] }; out.ops.push(r); out.names.push(...r.names); }
      const bad = out.ops.find((x) => !x.ok); out.readOnly = out.ops.every((x) => x.m === 'GET' || x.m === 'HEAD');
      out.ok = !bad; out.rule = bad ? 'um-batch:' + bad.rule : 'um-batch'; return out;
    }
    if (!read) return no('um-write', 'um:' + srvU);
    const op = checkOp({ method: m, url: um[2] + u.search, headers: h, body }, { srv: srvU, batch: false, cfg }); out.ops.push(op); out.names.push(...op.names);
    out.ok = op.ok; out.rule = 'um:' + op.rule; return out;
  }
  if (read && CATALOG_ANNO_RE.test(path) && queryOk(u.search.slice(1), false)) { out.ok = true; out.rule = 'catalog-anno'; return out; }   // (942)
  const od = ODATA_RE.exec(path);
  if (!od) {
    if (read && !BAD_PATH.test(path) && STATIC_PREFIXES.some((x) => path.startsWith(x))) { out.ok = true; out.rule = 'static'; return out; }
    if (read && cfg.dry && /^\/_mock\/\w+$/.test(path)) { out.ok = true; out.rule = 'mock'; return out; }   // الاختبار المحلي بس
    return no(read ? 'not-allowed-path' : 'not-odata', 'path:' + path.split('/').slice(0, 4).join('/'));
  }
  const srv = od[1];
  if (META_ONLY_SERVICES.has(srv)) {   // (942) الجذر و$metadata بس (GET/HEAD) — أي حاجة تانية ⇒ service
    if (read && (od[2] === '' || od[2] === '$metadata') && queryOk(u.search.slice(1), false)) { out.ok = true; out.rule = od[2] ? 'meta-only' : 'service-root'; return out; }
    return no('service', 'srv:' + srv);
  }
  const ro = has(RO_SERVICES, srv);   // (942) خدمة قراءة بس: نفس مسار الفحص، بس أي كتابة (مباشر أو جوه batch) ⇒ ro-srv-write
  if (!SERVICES.has(srv) && !ro) {   // (934) خدمة مش معروفة: ممنوع دايماً — بس الـbatch بيتفك للتسجيل (أسماء) وعشان لو كله قراءة يبقى منع هادي
    if (od[2] === '$batch' && m === 'POST' && xm === null) { const ops = parseBatch(body, hdr(h, 'content-type')); if (ops && ops.length) { out.readOnly = ops.every((o) => o.method === 'GET' || o.method === 'HEAD'); for (const o of ops.slice(0, 8)) out.names.push(nm(srv + '/' + o.method + ':' + pathShape(splitQuery(o.url)[0]))); } }
    return no('service', 'srv:' + srv);
  }
  if (od[2] === '') { if (read && queryOk(u.search.slice(1), false)) { out.ok = true; out.rule = 'service-root'; return out; } return no('root-write', 'root:' + srv); }   // (933) جذر الخدمة: GET/HEAD بس
  if (od[2] === '$batch') {
    if (m !== 'POST' || xm !== null) return no('batch-verb');
    if (!queryOk(u.search.slice(1), true)) return no('bad-query');
    const ops = parseBatch(body, hdr(h, 'content-type'));
    if (!ops) return no('bad-batch');
    if (!ops.length) return no('empty-batch');
    let cfgL = cfg;   // أكتر من إنشاء مسودة في نفس الطلب ⇒ التاني بيتمنع (draft-exists)
    for (const op of ops) {
      const w = !(op.method === 'GET' || op.method === 'HEAD') || hdr(op.headers || {}, 'x-http-method') !== null;
      const r = ro && w ? { m: String(op.method || ''), ent: '', ok: false, rule: 'ro-srv-write', names: [nm(srv + '/' + pathShape(splitQuery(op.url)[0]))] } : checkOp(op, { srv, batch: true, cfg: cfgL });
      out.ops.push(r); out.names.push(...r.names); if (r.ok && r.rule === 'draft-create') cfgL = { ...cfgL, created: true }; }
    const bad = out.ops.find((x) => !x.ok);
    out.readOnly = out.ops.every((x) => x.m === 'GET' || x.m === 'HEAD');   // (933) batch قراءة بس ⇒ لو اتمنع يتسجّل من غير وقف
    out.ok = !bad; out.rule = bad ? 'batch:' + bad.rule : 'batch'; return out;
  }
  if (ro && !read) return no('ro-srv-write', srv + '/' + pathShape(od[2]));   // (942)
  const op = checkOp({ method: m, url: od[2] + u.search, headers: h, body }, { srv, batch: false, cfg }); out.ops.push(op); out.names.push(...op.names);
  out.ok = op.ok; out.rule = 'direct:' + op.rule; return out;
}

// ── عملية مفككة للتسجيل (من غير قيم) ──
export const opBrief = (o) => o.m + ' ' + o.ent + (o.rid ? ' rule=' + o.rid : '') + (o.st !== undefined && o.st !== '' ? ' st=' + o.st : '') + (o.ok ? '' : ' ✖' + o.rule);

// ── أسماء FunctionImport من $metadata (للتقرير — الأسماء بس؛ كلها ممنوعة غير UnlockObjects لأنها مش في READ_SETS) ──
export function functionImports(xml) {
  const out = []; const re = /<(?:\w+:)?FunctionImport\b[^>]*?\bName="([A-Za-z_]\w{0,60})"/g; let x;
  while ((x = re.exec(String(xml || ''))) && out.length < 80) out.push(x[1]);
  return out;
}

// ═════════ تقوية المتصفح (vat_return.mjs + browser_test.mjs بيستخدموا نفس الكود) ═════════
// سكربت بيشتغل قبل أي سكربت في كل frame/popup: طلبات «بعد مغادرة الصفحة» ممنوعة (sendBeacon · fetch keepalive · fetchLater) —
//  دي ممكن تطلع وقت الـunload لما الـroute ما يلحقش يحكم عليها.
export const INIT_JS = `(() => {
  const lock = (o, k, v) => { try { Object.defineProperty(o, k, { value: v, writable: false, configurable: false }); } catch (e) { /* */ } };
  // نسخ أصلية قبل أي سكربت للصفحة (bind ⇒ تغيير Function.prototype.call/console بعدين ما بيأثرش)
  const sip = Function.prototype.call.bind(Event.prototype.stopImmediatePropagation);
  lock(Event.prototype, 'stopImmediatePropagation', Event.prototype.stopImmediatePropagation);
  lock(Event.prototype, 'stopPropagation', Event.prototype.stopPropagation);
  lock(EventTarget.prototype, 'addEventListener', EventTarget.prototype.addEventListener);
  lock(EventTarget.prototype, 'removeEventListener', EventTarget.prototype.removeEventListener);
  const note = Function.prototype.call.bind(console.debug, console);
  const rec = (k) => { try { note('__vatguard_api:' + k); } catch (e) { /* */ } };
  if (typeof Navigator !== 'undefined') lock(Navigator.prototype, 'sendBeacon', function () { return false; });
  const F = window.fetch;
  lock(window, 'fetch', function (input, init) {
    let r; try { r = new Request(input, init); } catch (e) { return Promise.reject(e); }
    if (r.keepalive) return Promise.reject(new TypeError('keepalive blocked'));
    return F.call(this, r);
  });
  try { delete window.fetchLater; } catch (e) { /* */ }
  try { if (typeof Window !== 'undefined' && Window.prototype) delete Window.prototype.fetchLater; } catch (e) { /* */ }
  lock(window, 'fetchLater', undefined);
  // أحداث مغادرة الصفحة ما بتوصلش لكود الصفحة خالص: الطلبات اللي بتطلع وقت الـunload ممكن تفلت من route (اتشاف مع XHR في pagehide).
  //  الـlistener ده بيتسجّل قبل أي سكربت (capture على window) فبيوقف الحدث قبل أي listener تاني (window/document/onpagehide).
  for (const t of ['pagehide', 'unload', 'beforeunload', 'visibilitychange', 'freeze', 'pageswap']) addEventListener(t, (e) => { sip(e); }, true);
  // Worker/SharedWorker (طلباتهم — وطلبات الـworker المتداخل — ما بتعدّيش على route كلها) · WebRTC (UDP لأي IP) · WebTransport ⇒ مقفولين.
  //  المحاولة بتتسجّل (console ⇒ report.guard.apis) عشان لو الموقع الحقيقي محتاج Worker يبان في أول تشغيل.
  for (const k of ${JSON.stringify(['Worker', 'SharedWorker', 'RTCPeerConnection', 'webkitRTCPeerConnection', 'RTCDataChannel', 'WebTransport'])}) {
    lock(window, k, function () { rec(k); throw new TypeError(k + ' blocked by guard'); });
  }
  // Worklet.addModule (audioWorklet/paintWorklet/…) ⇒ تحميل الموديول ما بيعدّيش على route ⇒ رفض
  for (const W of [typeof Worklet !== 'undefined' && Worklet, typeof AudioWorklet !== 'undefined' && AudioWorklet]) if (W && W.prototype) lock(W.prototype, 'addModule', function () { rec('Worklet'); return Promise.reject(new TypeError('Worklet blocked by guard')); });
})();`;
export const API_TAG = '__vatguard_api:';
// التحميل المسبق (speculation rules prefetch/prerender) بيطلع من غير route ⇒ مقفول من إعدادات الملف الشخصي (الفلاجات ما بتقفلوش)
export const PREFS = { net: { network_prediction_options: 2 } };
// DNS: أي دومين غير الموقع والدخول ⇒ NOTFOUND (حتى الطلبات اللي ما بتعدّيش على route). الاختبار بيستثني المحلي بس — الإنتاج ثابت.
export const resolveHosts = (dry) => (dry ? ['127.0.0.1', 'localhost'] : [...SITE_HOSTS, ...AUTH_HOSTS]);
export const resolverArg = (hosts) => '--host-resolver-rules=MAP * ~NOTFOUND, ' + hosts.map((h) => 'EXCLUDE ' + h).join(', ');
// Chromium (headless الجديد — channel chromium) بملف شخصي مؤقت فيه PREFS + قاعدة DNS ⇒ context (c.__dir = الملف للمسح بعدين)
export async function launchCtx(chromium, { dry = false, args = [], extraHosts = [] } = {}) {   // (962) extraHosts: للاستكشاف بس (portal_explore.mjs — موقع المرتبات)؛ vat_return.mjs ما بيبعتهاش
  const fs = await import('node:fs'), os = await import('node:os'), path = await import('node:path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vat-pw-'));
  fs.mkdirSync(path.join(dir, 'Default'));
  fs.writeFileSync(path.join(dir, 'Default', 'Preferences'), JSON.stringify(PREFS));
  const c = await chromium.launchPersistentContext(dir, { headless: true, channel: 'chromium', args: [resolverArg([...resolveHosts(dry), ...extraHosts.filter((h) => /^[a-z0-9.-]+$/i.test(String(h)))]), '--no-pings', ...args], locale: 'ar-EG',
    viewport: { width: 1440, height: 950 }, serviceWorkers: 'block', acceptDownloads: false, ignoreHTTPSErrors: false });
  c.__dir = dir;
  return c;
}
// init script + قفل WebSocket (أي ws/wss بيتقفل قبل ما يوصل للسيرفر)
export async function hardenCtx(ctx, { onWs } = {}) {
  await ctx.addInitScript({ content: INIT_JS });
  await ctx.routeWebSocket(/.*/, (ws) => { try { if (onWs) onWs(ws.url()); } catch { /* */ } ws.close().catch(() => {}); });
}

// ═════════ رسائل التأكيد على الموقع (confirmIfAsked + رسالة ما بعد الحفظ) ═════════
//  تطبيع: NFKC (أشكال العرض العربية ⇒ حروف عادية) · شيل التشكيل والتطويل والحروف الخفية (ZW/اتجاه/soft hyphen) · ی⇒ي · ک⇒ك
const CONF = { 'Ѕ': 'S', 'ѕ': 's', 'А': 'A', 'а': 'a', 'Е': 'E', 'е': 'e', 'О': 'O', 'о': 'o', 'Р': 'P', 'р': 'p', 'С': 'C', 'с': 'c', 'У': 'Y', 'у': 'y', 'Х': 'X', 'х': 'x', 'І': 'I', 'і': 'i', 'Ј': 'J', 'ј': 'j', 'Β': 'B', 'β': 'b', 'Ο': 'O', 'ο': 'o', 'Ι': 'I', 'ι': 'i' };   // حروف كيريلي/يوناني شبه اللاتيني
export function normText(t) {
  return String(t == null ? '' : t).normalize('NFKC')
    .replace(/[\u064B-\u065F\u0670\u06D6-\u06ED\u0640\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180E\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g, '')
    .replace(/[\u06CC\u0649\u064A]/g, '\u064A').replace(/\u06A9/g, '\u0643').replace(/[\u0622\u0623\u0625\u0671]/g, '\u0627')
    .replace(/[\u0405\u0455\u0410\u0430\u0415\u0435\u041E\u043E\u0420\u0440\u0421\u0441\u0423\u0443\u0425\u0445\u0406\u0456\u0408\u0458\u0392\u03B2\u039F\u03BF\u0399\u03B9]/g, (c) => CONF[c] || c)
    .replace(/\s+/g, ' ').trim();
}
export const DLG_DANGER = /تقديم|قدم|ارسال|ارسل|اعتماد|اعتمد|تعتمد|نهائي|رفع الاقرار|حذف|الغاء الاقرار|مرفق|تسليم|تسليمه|ايداع|اودع|يودع|submit|send|approve|final|file the|delete|remove|attach/i;   // على النص بعد normText (أ/إ/آ⇒ا) · «إلغاء» لوحدها زرار عادي في MessageBox
export const DLG_OK = /حفظ|مسودة|مسوده/;
// ⇒ {ok, why}: الضغط مسموح بس لو الرسالة فيها «حفظ»/«مسودة» (قائمة مسموحة) ومفيهاش أي كلمة خطرة (بعد التطبيع)
export function dialogVerdict(txt) {
  const n = normText(txt);
  const d = DLG_DANGER.exec(n) || /submit|approve|finali[sz]e|delete/i.exec(n.replace(/[^A-Za-z]/g, ''));   // + الحروف اللاتيني من غير مسافات/رموز (s u b m i t)
  if (d) return { ok: false, why: d[0].slice(0, 20) };
  if (!DLG_OK.test(n)) return { ok: false, why: 'not-save' };
  return { ok: true, why: '' };
}

// ═════════ (V4.967 · pay967) أزرار نموذج U001 على الموقع (صورة المالك 26/12): الشريط تحت فيه «احتساب» · «حفظ المسودة» · «تقديم» ═════════
//  السكربت بيدوس «حفظ المسودة» بس (+ التحقق/التحميل/التبويبات) — أي زرار نصه فيه «تقديم»/إرسال/اعتماد/توقيع/دفع ⇒ ممنوع دايماً (حتى لو اتطلب بالغلط) ⇒ الضغطة ما بتحصلش والمهمة بتقف.
export const PAY_BTN_SAVE = /^(حفظ المسوده|حفظ مسوده|حفظ كمسوده)$/;   // بعد normText + ة⇒ه (الاسم الحقيقي: «حفظ المسودة»)
export const PAY_BTN_NEVER = /تقديم|ارسال|اعتماد|توقيع|سداد|دفع|نهائي|submit|send|approve|\bsign\b|\bpay\b/i;   // من غير كلمات بتطلع جوه كلام عادي («الموقع» · «مقدم»)
export function payBtnVerdict(txt, ticket) {   // (904) ticket: تذكرة تقديم (submitTicket — مرتبات أو ق.م) — «تقديم» بالاسم بالظبط ومرة واحدة، وأي نص تاني لسه ممنوع
  if (ticket && ticket.live === true && TICKETS.has(ticket) && !ticket.pressed && !ticketExpired(ticket) && normText(txt) === SUBMITS[ticket.kind].C.btn) return { ok: true, why: '', submit: true };
  const n = normText(txt).replace(/ة/g, 'ه'), l = n.replace(/[^A-Za-z]/g, '');
  const d = PAY_BTN_NEVER.exec(n) || /submit|approve|send/i.exec(l);
  if (d) return { ok: false, why: 'submit-btn:' + d[0].slice(0, 12) };
  return { ok: true, why: '', save: PAY_BTN_SAVE.test(n) };
}

// ═════════ (V4.964 · pay964) حارس إضافي لإقرار المرتبات (مسودة بس) — فوق check() ═════════
//  طلب المالك 26/12: «لغاية حفظ مسودة» — التقديم/التوقيع/الدفع خطوته هو. أي طلب شكله تقديم/توقيع/دفع/اعتماد (في المسار أو اسم العملية أو الجسم)
//  ⇒ منع + وقف المهمة كلها (submit_blocked) حتى لو check() كان هيقبله. القراءة اللي اسمها كده (PaymentDocuments …) بتتمنع بهدوء من غير وقف.
export const PAY_APP_PATH = '/sap/bc/ui5_ui5/sap/ZMCF_PAYROLL/index.html';
export const PAY_HOSTS = ['uptp.eta.gov.eg'];
export const PAY_PIN = { FormBundleTypeID: 'U001', RevenueType: 'UP01', FormProcess: /^[A-Z][A-Z0-9_]{0,19}$/ };   // FormProcess لسه مش مؤكد من تسجيل حقيقي ⇒ كود قصير بس (والكلمات الخطرة تحت)
const PAY_DANGER_NAME = /submit|sign(at|ed|$|_)|signature|digital|payment|(^|_)pay(_|$)|epay|e-?payment|approv|release|finali[sz]|(^|[^a-z])send|transmit|declare|file_?return|post_?return/i;
const PAY_DANGER_VAL = /SUBMIT|SIGN|APPROV|FINAL|RELEASE|PAID|PAYMENT|FILED|SENT/i;
// ⇒ '' (مسموح يكمل لـcheck) أو سبب المنع · quiet = قراءة ⇒ منع هادي
export function payHardCheck(req) {
  const m = String(req.method || '').toUpperCase(); let u; try { u = new URL(String(req.url || '')); } catch { return { why: 'bad-url', quiet: false }; }
  const read = (m === 'GET' || m === 'HEAD') && hdr(req.headers || {}, 'x-http-method') === null;
  let path = ''; try { path = decodeURIComponent(u.pathname); } catch { path = u.pathname; }
  const odata = /^\/sap\/opu\/odata\//i.test(path);
  if (odata) for (const seg of path.split('/').slice(4)) { const nmx = seg.replace(/\(.*$/, ''); if (nmx && PAY_DANGER_NAME.test(nmx) && !/^(PaymentDocuments|ContractAccountBalance)$/.test(nmx)) return { why: 'danger-name:' + nm(nmx), quiet: read }; }
  if (read) return { why: '', quiet: true };
  let body = req.body == null ? '' : Buffer.isBuffer(req.body) ? req.body.toString('utf8') : String(req.body);
  // جوه الـbatch: سطور الطلبات + أي StatusID/Action قيمته خطرة
  for (const mm of body.matchAll(/^(GET|POST|PUT|PATCH|MERGE|DELETE)\s+(\S+)\s+HTTP\/1\.1/gim)) { const last = mm[2].split('?')[0].split('/').map((x) => x.replace(/\(.*$/, '')).filter(Boolean); if (last.some((x) => PAY_DANGER_NAME.test(x))) return { why: 'danger-op:' + nm(last.join('/')), quiet: false }; }
  for (const mm of body.matchAll(/"(StatusID|Status|Action|ActionID|Operation|Process|FormProcess|Mode)"\s*:\s*"([^"]{0,40})"/g)) if (PAY_DANGER_VAL.test(mm[2])) return { why: 'danger-val:' + mm[1], quiet: false };
  if (odata && /\$batch$/i.test(path) === false && /FormBundles/i.test(path) && !/"StatusID"\s*:\s*"DRAFT"/i.test(body) && m !== 'DELETE') return { why: 'bundle-no-draft', quiet: false };
  return { why: '', quiet: false };
}

// ═════════ (904 · pay_submit / vat_submit) التقديم بطلب المدير: مرتبات U001 + ق.م VTF1 — الاستثناءين الوحيدين من «ولا تقديم»، وكل واحد مقفول بثابت في الكود ═════════
//  المرتبات — known=true: المالك قدّم إقرار حقيقي بإيده (فترة 1026) ووصف التسلسل كله: «تقديم» ⇒ نافذة «تنبيه» لو فيه رسايل (صورته 28/12) ⇒ «موافق» ⇒ رجوع لخطوة «بيانات نموذج الاحتساب» — من غير توقيع ولا رمز ولا نافذة تانية.
//   الرجوع للخطوة مش دليل نجاح: الحكم من قراءة حالة النموذج نفسه (رقم المسودة + الحساب + الفترة + حالة مقدَّم + تاريخ). شكل طلب الشبكة نفسه لسه ما اتسجّلش ⇒ لو مش MERGE/PUT على نفس المسودة بنفس الثوابت والأرقام الحارس بيمنعه (submit_blocked)، وبرضه الحكم من قراءة الموقع بس.
//  ق.م — المعروف من **كود** الموقع في تسجيل 24/12 (FullScreenForms.controller.js · model/DataProvider.js · OnlineDataProvider.js · i18n_ar): handleSubmitPress ⇒ MessageBox «برجاء تأكيد طلب التقديم» (YES/NO)
//   ⇒ لازم كل التبويبات متحمّلة و«التحقق» اتداس ⇒ توقيع إلكتروني لو GetEnable=true والنموذج مش مستثنى (كان false يوم التسجيل) ⇒ _submitHelper ⇒ (لو checkBeforeSubmit) FormBundleRules والرسايل ⇒ نافذة «تنبيه» نفسها
//   ⇒ processForm(SUBMITTED) = MERGE على Accounts('…')/FormBundles('المسودة') بنفس جسم المسودة. **مش** معروف: ولا تقديم حقيقي اتسجّل (رد السيرفر · أي نافذة بعده).
//  ⇒ ق.م known=false: مفيش تذكرة حية على الموقع الحقيقي، والمشغّل بيقف قبل الضغطة ويسجّل الشاشة. التحويل لـtrue = تعديل كود بعد أول تقديم بإشراف (مش إعداد). دليل المرتبات ما بيثبتش حاجة لق.م — كل مسار بثابته.
//  filed = حالة الإقرار المتقدِّم في قايمة الموقع زي ما اتقرت من الاستكشافات الحقيقية لغاية 28/12: المرتبات SUBMITTED (310 صف) · ق.م OPENED/CLOSED + تاريخ استلام (354 صف) — وعمرها ما كانت SUBMITTED.
export const PAY_SUBMIT = Object.freeze({ known: true, btn: normText('تقديم'), status: 'SUBMITTED', filed: Object.freeze(['SUBMITTED', 'OPENED', 'CLOSED']) });
//  ⚠ شرط قبل ما VAT_SUBMIT.known يبقى true: جداول VTF3T_FORM10_* (SALES/INPUT/TSUM1/TTADDVAL/VAT/VIN/TSUM2/DOC) لازم تتقارن **بالقيم** باللي المدير أكّده — vatBodyDiff (pay_map.mjs) دلوقتي بيتأكد من أسماء الجداول دي بس
export const VAT_SUBMIT = Object.freeze({ known: false, btn: normText('تقديم'), status: 'SUBMITTED', filed: Object.freeze(['SUBMITTED', 'OPENED', 'CLOSED']) });
// النوافذ المعروفة بالنص الكامل (مش «يحتوي على») وبأزرارها بالظبط — أي حاجة تانية ⇒ وقف من غير ضغط. warn: FORMS.WARNING_ON_SUBMIT · ask: FROMS.SUBMIT_MSG
export const SUBMIT_DLG = Object.freeze({
  warn: Object.freeze({ title: normText('تنبيه'), text: normText('توجد رسائل تحذير/معلومات. هل لا تزال تريد تقديم النموذج؟'), btns: Object.freeze([normText('موافق'), normText('إلغاء')]), press: 'موافق' }),
  ask: Object.freeze({ title: '', text: normText('برجاء تأكيد طلب التقديم'), btns: Object.freeze([normText('نعم'), normText('لا')]), press: 'نعم' }) });
const SUBMITS = { pay: { C: PAY_SUBMIT, dlg: ['warn'] }, vat: { C: VAT_SUBMIT, dlg: ['ask', 'warn'] } };
// d = {title, text, btns} من النافذة نفسها · seen = النوافذ اللي اتردّ عليها في المحاولة دي (كل واحدة مرة) ⇒ {ok, id, press, why}
export function submitDialogVerdict(kind, d, seen = []) {
  const K = has(SUBMITS, String(kind)) ? SUBMITS[kind] : null, t = normText(d && d.text), T = normText(d && d.title), B = ((d && d.btns) || []).map(normText).filter(Boolean); if (!K) return { ok: false, why: 'kind' };
  for (const id of K.dlg) { const W = SUBMIT_DLG[id]; if (t !== W.text) continue;
    if (W.title && T !== W.title) return { ok: false, why: 'title' }; if (B.length !== W.btns.length || W.btns.some((x) => !B.includes(x))) return { ok: false, why: 'buttons' };
    if (seen.includes(id) || (id === 'ask' && seen.length)) return { ok: false, why: 'repeat' }; return { ok: true, id, press: W.press, why: '' }; }
  return { ok: false, why: 'text' };
}
const TICKETS = new WeakSet();   // التذكرة من submitTicket بس — كائن متقلّد ⇒ مرفوض
//  (مراجعة 2) cmp = مقارنة FormData بتاع الطلب باللي المدير أكّده (payBodyDiff/vatBodyDiff) — من غيرها مفيش طلب بيعدّي · proc = FormProcess بتاع «احتساب»/«التحقق» · المهلة من التسليح: 60 ث للضغطة و«موافق» والطلب نفسه
export const SUBMIT_TTL = 60000;
export function submitTicket({ kind, id, acct, period, dry = false, cmp = null, proc = '', ttl } = {}) {
  const K = has(SUBMITS, String(kind)) ? SUBMITS[kind] : null, t = { kind: String(kind || ''), id: String(id || ''), acct: String(acct || ''), period: String(period || ''), dry: dry === true, live: false, pressed: false, used: false, cmp: typeof cmp === 'function' ? cmp : null, proc: String(proc || ''), ttl: dry === true && ttl > 0 ? Math.min(ttl, SUBMIT_TTL) : SUBMIT_TTL, armedAt: 0 };
  t.live = !!K && (K.C.known === true || dry === true) && /^\d{6,20}$/.test(t.id) && t.acct !== '' && /^\d{4}$/.test(t.period);
  Object.defineProperties(t, { kind: { writable: false }, id: { writable: false }, acct: { writable: false }, period: { writable: false }, live: { writable: false }, dry: { writable: false }, cmp: { writable: false }, proc: { writable: false }, ttl: { writable: false }, armedAt: { writable: false, configurable: true } });
  TICKETS.add(t); return t;
}
export function armTicket(t, now = Date.now()) { if (TICKETS.has(t) && t.live && !t.armedAt) Object.defineProperty(t, 'armedAt', { value: now, writable: false, configurable: false }); return t; }   // مرة واحدة، قبل نداء pay_submit_arm
export const ticketExpired = (t, now = Date.now()) => !t || !t.armedAt || !(now >= t.armedAt && now - t.armedAt <= t.ttl);
// (مراجعة 2) FormBundleRules بعد الضغطة: نفس FormProcess بتاع الحساب بالظبط (ومن غير حالة) — الموقع ممكن يقدّم من هنا ⇒ أي حاجة تانية أو جسم ما بيتقريش ⇒ منع
export function submitRulesVerdict(req, ticket) {
  let u; try { u = new URL(String(req.url || '')); } catch { return 'bad-url'; } const b = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : String(req.body == null ? '' : req.body);
  const L = /\/\$batch$/.test(u.pathname) ? parseBatch(b, hdr(req.headers || {}, 'content-type')) : [{ method: req.method, url: u.pathname, body: b }]; if (!L) return 'batch';
  for (const o of L) { if (/^(GET|HEAD)$/i.test(o.method) || entityOf(String(o.url).split('?')[0]) !== 'FormBundleRules') continue; let d = null; try { d = JSON.parse(o.body); d = d && d.d ? d.d : d; } catch { /* */ }
    if (!d || !ticket || !ticket.proc || d.FormProcess !== ticket.proc) return 'process'; if (d.StatusID !== undefined) return 'status'; }
  return '';
}
export const payTicket = (o = {}) => submitTicket({ ...o, kind: 'pay' });
// طلب واحد بس: تعديل حالة نفس المسودة المؤكَّدة إلى SUBMITTED على موقعها هي. الفحوص القديمة كلها شغالة: check() لازم يرفض الأصل بسبب الحالة **بس**،
//  ونفس الطلب بحالة DRAFT لازم يعدّي من payHardCheck وcheck بكل ثوابتهم (الحساب · الفترة · U001/UP01 أو VTF1/VT01 · رقم المسودة · المسار) ⇒ {ok, why}
export function submitVerdict(req, cfg, ticket) {
  const no = (why) => ({ ok: false, why });
  if (!ticket || !TICKETS.has(ticket) || ticket.live !== true) return no('no-ticket');
  if (!ticket.pressed) return no('not-pressed'); if (ticket.used) return no('used'); if (ticketExpired(ticket)) return no('expired');
  const vat = ticket.kind === 'vat', form = vat ? PIN_CONST.FormBundleTypeID : PAY_PIN.FormBundleTypeID;
  if (!cfg || cfg.acct !== ticket.acct || String(cfg.period) !== ticket.period || cfg.draftId !== ticket.id || (vat ? cfg.pin !== undefined && cfg.pin !== PIN_CONST : cfg.pin !== PAY_PIN) || cfg.requireAcct === false) return no('scope');
  let u; try { u = new URL(String(req.url || '')); } catch { return no('bad-url'); }
  if (ticket.dry ? !(cfg.dry && u.hostname === (vat ? '127.0.0.1' : '127.0.0.2')) : !(vat ? SITE_HOSTS : PAY_HOSTS).includes(u.hostname)) return no('host');   // تذكرة الاختبار ما تنفعش على موقع حقيقي · وتذكرة موقع ما تنفعش على التاني
  const c = check(req, cfg); if (c.ok) return no('not-submit');
  if (!/^(batch|direct):status$/.test(c.rule) || c.ops.length !== 1) return no('shape:' + c.rule);
  let op, base = u.origin + u.pathname;
  if (/\/\$batch$/.test(u.pathname)) { const L = parseBatch(Buffer.isBuffer(req.body) ? req.body.toString('utf8') : String(req.body), hdr(req.headers || {}, 'content-type')); if (!L || L.length !== 1) return no('batch'); op = L[0]; base = u.origin + u.pathname.replace(/\$batch$/, '') + op.url; }
  else op = { method: req.method, headers: req.headers || {}, body: Buffer.isBuffer(req.body) ? req.body.toString('utf8') : String(req.body) };
  let hit = 0; const body = String(op.body).replace(/("StatusID"\s*:\s*")SUBMITTED"/g, (m, a) => { hit++; return a + 'DRAFT"'; }); if (hit !== 1) return no('status');
  let jd = null; try { jd = JSON.parse(body); jd = jd && jd.d ? jd.d : jd; } catch { /* */ } if (!jd || jd.FormBundleTypeID !== form || jd.PeriodID !== ticket.period) return no('missing-pin');   // لازم مكتوبين في الجسم، مش مجرد «مش مخالفين»
  const as = { method: op.method, url: base, headers: op.headers, body };
  const h = payHardCheck(as); if (h.why) return no('hard:' + h.why);
  const d = check(as, cfg); if (!d.ok || d.rule !== 'direct:draft-update') return no('pin:' + d.rule);
  let w = 'no-compare'; try { if (ticket.cmp) w = ticket.cmp(jd.FormData); } catch { w = 'unreadable'; } if (w !== '') return no('body:' + String(w));   // الجسم نفسه = الأرقام والشركة والموظفين اللي المدير أكّدهم
  ticket.used = true; return { ok: true, why: '' };
}
export const paySubmitVerdict = (req, cfg, ticket) => (ticket && ticket.kind === 'pay' ? submitVerdict(req, cfg, ticket) : { ok: false, why: 'no-ticket' });
