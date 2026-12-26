// (V4.964 · pay964) «📤 رفع إقرار المرتبات الشهري (مسودة)» — جدول المطابقة بين صفوف إقرار المرتبات عندنا (pay_decl · من Excel — منفصل عن المسير) وخانات نموذج U001 على منظومة المرتبات (uptp · ZMCF_PAYROLL).
//  ⚠ افتراضات لحد ما «استكشاف عميق + نموذج المرتبات» (portal_explore payform) يتشغّل على الموقع الحقيقي: أكواد الأعمدة (code) هنا **مش مؤكدة** (confirmed:false) —
//    المطابقة بتتعمل وقت التشغيل من أعمدة جدول الموظفين نفسه على الموقع (عنوان العمود + مسار الربط bindingPath) بالـregex، والكود الثابت احتياطي بس.
//    أي عمود إجباري (req) ما اتلقاش ⇒ المهمة بتقف `map_needed` قبل أي رفع أو حفظ، والتقرير فيه أعمدة الموقع (الأسماء بس) عشان نكمّل الجدول ده.
//  دوال نقية (من غير متصفح) — اختبارها: pay_map_test.mjs.
export const PAY_FORM = { form: 'U001', rev: 'UP01', desc: /U001|الاحتساب\s*الشهري|ضريبة\s*المرتبات/, confirmed: false };
// أعمدة جدول الموظفين — ours = مفتاح في بيانات المسير (vat_job_claim ⇒ pay.emps[]) · rx على عنوان العمود أو مسار الربط
export const EMP_COLS = [
  { ours: 'nid', code: 'NATIONAL_ID', req: true, rx: /national|nat_?id|\bnid\b|الرقم\s*القومي|رقم\s*قومي|القومي|رقم\s*البطاقة|الرقم\s*التعريفي|رقم\s*الهوية/i, ar: 'الرقم القومي' },
  { ours: 'name', code: 'EMP_NAME', req: true, rx: /emp_?name|full_?name|^name$|اسم\s*(الموظف|العامل|الممول)|^الاسم/i, ar: 'اسم الموظف' },
  { ours: 'basic', code: 'BASIC_SAL', req: false, rx: /basic|الأساسي|الاساسي|الأجر\s*الأساسي/i, ar: 'الأجر الأساسي' },
  { ours: 'add', code: 'ALLOWANCES', req: false, rx: /allow|بدل|البدلات|الإضافات|الاضافات|متغير/i, ar: 'البدلات والإضافات' },
  { ours: 'gross', code: 'GROSS_SAL', req: true, rx: /gross|tot(al)?_?(sal|wage|inc)|إجمالي\s*(الأجر|المرتب|الدخل)|اجمالي\s*(الاجر|المرتب|الدخل)/i, ar: 'إجمالي الأجر' },
  { ours: 'si', code: 'SOC_INS', req: false, rx: /soc|insur|تأمين|تامين/i, ar: 'حصة العامل في التأمينات' },
  { ours: 'tax', code: 'TAX_AMT', req: true, rx: /tax_?(amt|val|due|ded)|^tax$|الضريبة\s*(المستقطعة|المستحقة|المحتسبة)|قيمة\s*الضريبة|ضريبة\s*كسب\s*العمل|^الضريبة$/i, ar: 'الضريبة المستقطعة' },
  { ours: 'net', code: 'NET_SAL', req: false, rx: /net|الصافي|صافي/i, ar: 'صافي الأجر' },
  // (تصميم المالك 26/12) أعمدة إضافية في قالب إقرار المرتبات عندنا (pay_decl) — اختيارية لحد ما نعرف أعمدة النموذج الحقيقية
  { ours: 'exempt', code: 'EXEMPTIONS', req: false, rx: /exempt|إعفاء|اعفاء|الإعفاءات/i, ar: 'الإعفاءات' },
  { ours: 'phone', code: 'MOBILE_NO', req: false, rx: /mobile|phone|tel|الموبايل|المحمول|تليفون|هاتف/i, ar: 'رقم الموبايل' },
  { ours: 'ins_no', code: 'INS_NO', req: false, rx: /ins(urance)?_?(no|num)|الرقم\s*التأميني|رقم\s*التأمين/i, ar: 'الرقم التأميني' },
  { ours: 'job', code: 'JOB_TITLE', req: false, rx: /job|position|الوظيفة|المسمى/i, ar: 'الوظيفة' },
  { ours: 'nat', code: 'NATIONALITY', req: false, rx: /nationality|الجنسية/i, ar: 'الجنسية' },
  { ours: 'hire', code: 'HIRE_DATE', req: false, rx: /hire|join|start_?date|تاريخ\s*(التعيين|الالتحاق)/i, ar: 'تاريخ التعيين' },
  { ours: 'leave', code: 'LEAVE_DATE', req: false, rx: /leave|end_?date|termin|تاريخ\s*(ترك|انتهاء)/i, ar: 'تاريخ ترك الخدمة' },
];
// الحقول النصية (بتتكتب زي ما هي — الباقي أرقام بعشريتين) — وكلها بيانات شخصية: السكربت بيضيفها للأسرار (ما تظهرش في السجلات/التقرير)
export const TEXT_KEYS = ['nid', 'name', 'phone', 'ins_no', 'job', 'nat', 'hire', 'leave'];
export const PII_KEYS = ['nid', 'name', 'phone', 'ins_no'];
// خانات «بيانات النموذج» بعد «التحقق» (FormData الرئيسية) للمقارنة — بالكود أو العنوان
export const HDR_CMP = [
  { k: 'n', ar: 'عدد العاملين', rx: /EMP_?(CNT|NO|NUM|COUNT)|COUNT|عدد\s*(العاملين|الموظفين)/i },
  { k: 'gross', ar: 'إجمالي الأجور', rx: /TOT_?GROSS|GROSS|TOT_?(SAL|WAGE)|إجمالي\s*الأجور/i },
  { k: 'si', ar: 'التأمينات', rx: /TOT_?SI|SOC|INS/i },
  { k: 'tax', ar: 'إجمالي الضريبة', rx: /TOT_?TAX|TAX/i },
];
// الخانات اللي النموذج ممكن يطلبها ومش في قالبنا لحد دلوقتي (بتظهر في التقرير — تتضاف للقالب بعد الاستكشاف الحي)
export const NOT_IN_PAYROLL = ['الأجر التأميني (الأساسي/المتغير)', 'تفاصيل الإعفاءات (الشخصي/ذوي الهمم)', 'كود الوظيفة على المنظومة'];

const norm = (s) => String(s == null ? '' : s).replace(/[*:]/g, ' ').replace(/\s+/g, ' ').trim();
// cols: [{label, path}] من جدول الموظفين على الموقع ⇒ {map: {ours: path}, by: {ours: 'code'|'path'|'label'}, missing: [ours إجباري ناقص], unused: [عناوين أعمدة الموقع ما اتربطتش]}
export function mapColumns(cols, table = EMP_COLS) {
  const C = (cols || []).map((c) => ({ label: norm(c.label), path: String(c.path || '').replace(/^\//, '') })).filter((c) => c.path);
  const used = new Set(), map = {}, by = {};
  for (const e of table) {
    let hit = C.find((c) => !used.has(c.path) && c.path.toUpperCase() === e.code), how = 'code';
    if (!hit) { hit = C.find((c) => !used.has(c.path) && e.rx.test(c.path)); how = 'path'; }
    if (!hit) { hit = C.find((c) => !used.has(c.path) && e.rx.test(c.label)); how = 'label'; }
    if (hit) { used.add(hit.path); map[e.ours] = hit.path; by[e.ours] = how; }
  }
  return { map, by, missing: table.filter((e) => e.req && !map[e.ours]).map((e) => e.ours), unused: C.filter((c) => !used.has(c.path)).map((c) => c.label || c.path).slice(0, 40) };
}
const r2 = (x) => Math.round((Number(x) || 0) * 100) / 100;
const q = (v) => { const s = String(v == null ? '' : v); return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
// ملف الرفع بنفس شكل قالب ق.م (747): السطر الأول عناوين الأعمدة · التاني أكواد الأعمدة (مسار الربط) · بعدهم سطر لكل موظف — بترتيب أعمدة الجدول على الموقع
export function buildCsv(cols, map, emps) {
  const C = (cols || []).filter((c) => c.path), inv = {}; for (const [k, p] of Object.entries(map || {})) inv[String(p).replace(/^\//, '')] = k;
  const val = (e, k) => (TEXT_KEYS.includes(k) ? String(e[k] == null ? '' : e[k]) : k ? r2(e[k]).toFixed(2) : '');
  const L = [C.map((c) => q(norm(c.label))), C.map((c) => q(String(c.path).replace(/^\//, ''))), ...(emps || []).map((e) => C.map((c) => q(val(e, inv[String(c.path).replace(/^\//, '')]))))];
  return '\ufeff' + L.map((r) => r.join(',')).join('\r\n') + '\r\n';
}
export function empTotals(emps) {
  const t = { n: 0, basic: 0, add: 0, gross: 0, si: 0, exempt: 0, tax: 0, net: 0 };
  for (const e of emps || []) { t.n++; for (const k of ['basic', 'add', 'gross', 'si', 'exempt', 'tax', 'net']) t[k] += Number(e[k]) || 0; }
  for (const k of Object.keys(t)) t[k] = r2(t[k]); return t;
}
// main: {FIELD: number|{filled}} من FormData بعد «التحقق» ⇒ صفوف المقارنة (اللي عندنا قدّام اللي على الموقع)
export function compareTotals(ours, main) {
  const used = new Set();
  return HDR_CMP.map((h) => { const k = Object.keys(main || {}).find((f) => !used.has(f) && typeof main[f] === 'number' && h.rx.test(f)); if (k) used.add(k);
    const site = k ? main[k] : null, o = ours ? ours[h.k] : null;
    return { k: h.k, ar: h.ar, field: k || '', ours: o, site, ok: site === null ? null : Math.abs(Number(site) - Number(o)) <= (h.k === 'n' ? 0 : 0.5) }; });
}
// صفوف الموقع بعد الرفع (موديل الجدول) ⇒ نفس الإجماليات بمفاتيحنا (بالمطابقة) — للتأكد إن الرفع وصل زي ما هو قبل التحقق/الحفظ
export function siteTotals(rows, map) {
  const t = { n: (rows || []).length }; for (const k of ['gross', 'si', 'tax']) if (map[k]) t[k] = r2((rows || []).reduce((s, r) => s + (Number(String(r[map[k]] == null ? '' : r[map[k]]).replace(/,/g, '')) || 0), 0));
  return t;
}
