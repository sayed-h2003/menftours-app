// (V4.964 · pay964) «📤 رفع إقرار المرتبات الشهري (مسودة)» — جدول المطابقة بين صفوف إقرار المرتبات عندنا (pay_decl · من Excel — منفصل عن المسير) وخانات نموذج U001 على منظومة المرتبات (uptp · ZMCF_PAYROLL).
//  ⚠ افتراضات لحد ما «استكشاف عميق + نموذج المرتبات» (portal_explore payform) يتشغّل على الموقع الحقيقي: أكواد الأعمدة (code) هنا **مش مؤكدة** (confirmed:false) —
//    المطابقة بتتعمل وقت التشغيل من أعمدة جدول الموظفين نفسه على الموقع (عنوان العمود + مسار الربط bindingPath) بالـregex، والكود الثابت احتياطي بس.
//    أي عمود إجباري (req) ما اتلقاش ⇒ المهمة بتقف `map_needed` قبل أي رفع أو حفظ، والتقرير فيه أعمدة الموقع (الأسماء بس) عشان نكمّل الجدول ده.
//  دوال نقية (من غير متصفح) — اختبارها: pay_map_test.mjs.
import { createHash } from 'node:crypto';
import { normText } from './guard.mjs';
export const PAY_FORM = { form: 'U001', rev: 'UP01', desc: /U001|الاحتساب\s*الشهري|ضريبة\s*المرتبات/, confirmed: false };
// أعمدة جدول الموظفين — ours = مفتاح في بيانات المسير (vat_job_claim ⇒ pay.emps[]) · rx على عنوان العمود أو مسار الربط
export const EMP_COLS = [
  { ours: 'nid', site: 'EI025', code: 'NATIONAL_ID', req: true, rx: /national|nat_?id|\bnid\b|الرقم\s*القومي|رقم\s*قومي|القومي|رقم\s*البطاقة|الرقم\s*التعريفي|رقم\s*الهوية/i, ar: 'الرقم القومي' },
  { ours: 'name', site: 'EI015', code: 'EMP_NAME', req: true, rx: /emp_?name|full_?name|^name$|اسم\s*(الموظف|العامل|الممول)|^الاسم/i, ar: 'اسم الموظف' },
  { ours: 'basic', site: 'DTE160', code: 'BASIC_SAL', req: false, rx: /basic|الأساسي|الاساسي|الأجر\s*الأساسي/i, ar: 'الأجر الأساسي' },
  { ours: 'add', site: 'DTE265', code: 'ALLOWANCES', req: false, rx: /allow|بدل|البدلات|الإضافات|الاضافات|متغير/i, ar: 'البدلات والإضافات' },
  { ours: 'gross', site: 'DTE295', code: 'GROSS_SAL', req: true, rx: /gross|tot(al)?_?(sal|wage|inc)|إجمالي\s*(الأجر|المرتب|الدخل)|اجمالي\s*(الاجر|المرتب|الدخل)/i, ar: 'إجمالي الأجر' },
  { ours: 'si', site: 'DAE405', code: 'SOC_INS', req: false, rx: /soc|insur|تأمين|تامين/i, ar: 'حصة العامل في التأمينات' },
  { ours: 'tax', site: 'END705', code: 'TAX_AMT', req: true, rx: /tax_?(amt|val|due|ded)|^tax$|الضريبة\s*(المستقطعة|المستحقة|المحتسبة)|قيمة\s*الضريبة|ضريبة\s*كسب\s*العمل|^الضريبة$/i, ar: 'الضريبة المستقطعة' },
  { ours: 'net', site: 'TC565', code: 'NET_SAL', req: false, rx: /net|الصافي|صافي/i, ar: 'صافي الأجر' },
  // (تصميم المالك 26/12) أعمدة إضافية في قالب إقرار المرتبات عندنا (pay_decl) — اختيارية لحد ما نعرف أعمدة النموذج الحقيقية
  { ours: 'exempt', site: 'DAE430', code: 'EXEMPTIONS', req: false, rx: /exempt|إعفاء|اعفاء|الإعفاءات/i, ar: 'الإعفاءات' },
  { ours: 'phone', site: 'EI030', code: 'MOBILE_NO', req: false, rx: /mobile|phone|tel|الموبايل|المحمول|تليفون|هاتف/i, ar: 'رقم الموبايل' },
  { ours: 'ins_no', site: 'EI075', code: 'INS_NO', req: false, rx: /ins(urance)?_?(no|num)|الرقم\s*التأميني|رقم\s*التأمين/i, ar: 'الرقم التأميني' },
  { ours: 'job', site: 'EI045', code: 'JOB_TITLE', req: false, rx: /job|position|الوظيفة|المسمى/i, ar: 'الوظيفة' },
  { ours: 'nat', site: 'EI020', code: 'NATIONALITY', req: false, rx: /nationality|الجنسية/i, ar: 'الجنسية' },
  { ours: 'hire', site: 'EI080', code: 'HIRE_DATE', req: false, rx: /hire|join|start_?date|تاريخ\s*(التعيين|الالتحاق)/i, ar: 'تاريخ التعيين' },
  { ours: 'leave', site: 'EI090', code: 'LEAVE_DATE', req: false, rx: /leave|end_?date|termin|تاريخ\s*(ترك|انتهاء)/i, ar: 'تاريخ ترك الخدمة' },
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
export function mapColumns(cols, table = EMP_COLS, req = null) {
  const C = (cols || []).map((c) => ({ label: norm(c.label), path: String(c.path || '').replace(/^\//, '') })).filter((c) => c.path);
  const used = new Set(), map = {}, by = {};
  for (const e of table) {
    let hit = C.find((c) => !used.has(c.path) && (c.path.toUpperCase() === e.code || (e.site && c.path.replace(/^.*\//, '').toUpperCase() === e.site))), how = 'code';   // (966) أو كود قالب الموقع (EI025…)
    if (!hit) { hit = C.find((c) => !used.has(c.path) && e.rx.test(c.path)); how = 'path'; }
    if (!hit) { hit = C.find((c) => !used.has(c.path) && e.rx.test(c.label)); how = 'label'; }
    if (hit) { used.add(hit.path); map[e.ours] = hit.path; by[e.ours] = how; }
  }
  return { map, by, missing: table.filter((e) => (req ? req.includes(e.ours) : e.req) && !map[e.ours]).map((e) => e.ours), unused: C.filter((c) => !used.has(c.path)).map((c) => c.label || c.path).slice(0, 40) };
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
export function siteTotals(rows, map, keys = ['gross', 'si', 'tax']) {
  const t = { n: (rows || []).length }; for (const k of keys) if (map[k]) t[k] = r2((rows || []).reduce((s, r) => s + (Number(String(r[map[k]] == null ? '' : r[map[k]]).replace(/,/g, '')) || 0), 0));
  return t;
}

// ═══════ (V4.966 · pay966) قالب الموقع الحقيقي — من ملفات المالك (شيت التجهيز + ملف الرفع + ملف التنزيل) — أسماء الأعمدة بس، من غير أي قيم ═══════
//  ملف الرفع على منظومة المرتبات = CSV بـBOM (UTF-8) · سطر عناوين واحد = أكواد الأعمدة الـ95 بالترتيب ده بالظبط · CRLF وآخر سطر CRLF · من غير علامات تنصيص
//  · الأكواد بخانتين (01) · التليفون 11 رقم بصفر · التاريخ yyyymmdd · الأرقام زي Excel «General» (3350 / 625.5) · الخانة الفاضية فاضية (مش 0).
//  [الكود, عنوان القالب (الصف الأول في شيت الشهر), مفتاحنا في pay_decl.rows, النوع]  الأنواع: t نص · c2 كود بخانتين · nid · ph تليفون · d تاريخ yyyymmdd · n رقم · i عدد صحيح
//  المفاتيح: الـ15 القديمة (863) للمعاني المشتركة + الكود بحروف صغيرة لأي خانة تانية.
export const SITE_COLS = [
  ["EI005", "مسلسل", "ei005", "t"],
  ["EI010", "كود الموظف", "ei010", "t"],
  ["EI015", "اسم الموظف", "name", "t"],
  ["EI020", "الجنسية", "nat", "c2"],
  ["EI025", "الرقم القومي", "nid", "nid"],
  ["EI026", "رقم جواز السفر", "ei026", "t"],
  ["EI030", "رقم التليفون", "phone", "ph"],
  ["EI035", "حالة تصريح العمل لغير المصريين", "ei035", "c2"],
  ["EI040", "رقم تصريح العمل", "ei040", "t"],
  ["EI045", "الوظيفة", "job", "t"],
  ["EI055", "اسم الجهة/الفرع", "ei055", "t"],
  ["EI060", "المعاملة الضريبية", "ei060", "c2"],
  ["EI065", "رقم التسجيل الضريبي لجهة العمل الأصلية", "ei065", "t"],
  ["EI130", "مدة العمل", "ei130", "i"],
  ["EI070", "الحالة التأمينية", "ei070", "c2"],
  ["EI075", "الرقم التأمينى", "ins_no", "t"],
  ["EI080", "تاريخ الالتحاق بالتأمينات", "hire", "d"],
  ["EI085", "قسط مدة سابقة", "ei085", "n"],
  ["EI090", "تاريخ نهاية الخدمة", "leave", "d"],
  ["EI095", "تاريخ انتهاء الاشتراك من التأمينات الاجتماعية", "ei095", "d"],
  ["EI100", "الأجر الشامل", "ei100", "n"],
  ["EI105", "بدلات غير خاضعة تأمينيأ", "ei105", "n"],
  ["EI110", "الأجر التأميني", "ei110", "n"],
  ["EI115", "حالة التأمين  الصحي الشامل", "ei115", "c2"],
  ["EI120", "عدد الزوجات الغير عاملات (التأمين الصحي الشامل)", "ei120", "c2"],
  ["EI125", "عدد المعالين (التأمين الصحي  الشامل)", "ei125", "i"],
  ["DTE160", "المرتب الأساسي", "basic", "n"],
  ["DTE170", "مكافات وحوافز/أجر إضافي/منح", "dte170", "n"],
  ["DTE180", "علاوات خاصة معفاة", "dte180", "n"],
  ["DTE175", "علاوات خاصة خاضعة", "dte175", "n"],
  ["DTE190", "عمولات", "dte190", "n"],
  ["DTE230", "نصيب العامل في الأرباح", "dte230", "n"],
  ["DTE235", "مقابل الخدمة", "dte235", "n"],
  ["DTE260", "البقشيش", "dte260", "n"],
  ["DTE240", "مرتبات ومكافات رؤساء اعضاء مجلس الادارة (مقابل العمل الإداري)", "dte240", "n"],
  ["DTE245", "المقابل النقدى لرصيد الاجازات أثناء الخدمة", "dte245", "n"],
  ["DTE250", "مكافأة نهاية الخدمة الخاضعة", "dte250", "n"],
  ["DTE255", "مبالغ منصرفة بقوانين خاصة (الجزء المعفي منها)", "dte255", "n"],
  ["DTE265", "إضافات وبدلات اخرى خاضعة", "add", "n"],
  ["DTE270", "ما تحملته المنشاة من ضريبة مرتبات", "dte270", "n"],
  ["DTE275", "ما تحملته المنشأة من حصة العامل في التأمينات الاجتماعية", "dte275", "n"],
  ["DTE280", "مبالغ خاضعة منصرفة بصورة ربع سنوية", "dte280", "n"],
  ["DTE285", "مبالغ خاضعة منصرفة بصورة نصف سنوية", "dte285", "n"],
  ["DTE290", "مبالغ خاضعة منصرفة بصورة  سنوية", "dte290", "n"],
  ["DTE200", "مزايا: السيارات", "dte200", "n"],
  ["DTE205", "مزايا: الهواتف المحمولة", "dte205", "n"],
  ["DTE210", "مزايا: قروض وسلف", "dte210", "n"],
  ["DTE215", "مزايا: التأمين على الحياة (حصة صاحب العمل)", "dte215", "n"],
  ["DTE220", "مزايا: اسهم الشركة داخل مصر او خارج مصر", "dte220", "n"],
  ["DTE225", "مزايا أخرى", "dte225", "n"],
  ["DTE295", "اجمالى الاستحقاقات", "gross", "n"],
  ["DAE405", "حصة العامل فى التأمينات الإجتماعية  والمعاشات", "si", "n"],
  ["DAE410", "حصة العامل المستقطعة في التأمين الصحي الشامل", "dae410", "n"],
  ["DAE415", "مبالغ معفاة  بقوانين خاصة", "dae415", "n"],
  ["DAE420", "علاوات خاصة معفاة", "dae420", "n"],
  ["DAE425", "العلاوة الاجتماعية/الإضافية لجهات حكومية و ق.ع. وغير خاضع للخدمة المدنية", "dae425", "n"],
  ["DAE430", "الاعفاء الشخصى", "exempt", "n"],
  ["DAE435", "اقساط (مدة سابقة/اعارة/اعتبارية)", "dae435", "n"],
  ["DAE440", "نصيب العامل في الأرباح", "dae440", "n"],
  ["DAE450", "اشتراكات العاملين فى صناديق التامين التى تنشاء طبقا لاحكام ق 54 لسنة 75", "dae450", "n"],
  ["DAE455", "أقساط التأمين على حياة الممول لمصلحتة ومصلحةزوجته وأولاده القصر", "dae455", "n"],
  ["DAE460", "أقساط التأمين الصحي", "dae460", "n"],
  ["DAE465", "أقساط تأمين لإستحقاق معاش", "dae465", "n"],
  ["DAE470", "إجمالي اشتراكات صناديق التأمين", "dae470", "n"],
  ["DAE475", "اجمالى الاستقطاعات", "dae475", "n"],
  ["TC505", "صافى الدخل (وعاء الفتره)", "tc505", "n"],
  ["TC510", "الوعاء السنوى", "tc510", "n"],
  ["TC515", "الضريبة  المستحقة عن الفترة للعمالة الاصلية", "tc515", "n"],
  ["TC520", "الضريبة  المستحقة عن الفترة للعمالة المدرجه بنموذج 3 مرتبات", "tc520", "n"],
  ["TC525", "الضريبة المستحقة عن الفترة للعمالة المدرجه بنموذج 2 مرتبات", "tc525", "n"],
  ["TC530", "اجمالى الضريبة المستحقة عن جميع انواع العمالة", "tc530", "n"],
  ["END705", "الضريبة المحتسبة عن الفترة", "tax", "n"],
  ["TC535", "الضريبة المحتسبة عن الفترات السابقة للمعاملات الضريبية 1 و4 و5 و6 و7", "tc535", "n"],
  ["TC540", "الضريبة المحتسبة عن الفترة للمعاملات الضريبية 1 و4 و5 و6 و7", "tc540", "n"],
  ["TC545", "الضريبة المحتسبة عن الفترات السابقة للمعاملة ضريبية 2", "tc545", "n"],
  ["TC550", "الضريبة المحتسبة عن الفترة للمعاملة ضريبية 2", "tc550", "n"],
  ["TC555", "الضريبة المحتسبة عن الفترات السابقة للمعاملة ضريبية 3", "tc555", "n"],
  ["TC560", "الضريبة المحتسبة عن الفترة للمعاملة ضريبية 3", "tc560", "n"],
  ["TC565", "صافي الأجر النهائي", "net", "n"],
  ["NAD610", "مشاركه اجتماعيه استقطاع لصندوق الشهداء وما فى حكمها", "nad610", "n"],
  ["CLD825", "دعم ذوي الهمم (قانون 200 لسنة 2020)", "cld825", "n"],
  ["NAD615", "اضافات: قيمة السلفة/قروض", "nad615", "n"],
  ["NAD620", "اضافات: قيمة مكافأة نهاية الخدمة الغير خاضعة", "nad620", "n"],
  ["NAD625", "اضافات: قيمة رصيد الأجازات الغير خاضعة", "nad625", "n"],
  ["NAD630", "اضافات أخرى", "nad630", "n"],
  ["NAD635", "استقطاعات: نفقة", "nad635", "n"],
  ["NAD640", "استقطاعات: قيمة قسط السلفة/القرض", "nad640", "n"],
  ["NAD645", "استقطاعات: اشتراكات نقابات/أندية", "nad645", "n"],
  ["NAD650", "استقطاعات: جزاءات", "nad650", "n"],
  ["NAD655", "استقطاعات: قيمة قسط بوليصة التأمين على الحياة", "nad655", "n"],
  ["NAD660", "استقطاعات أخرى", "nad660", "n"],
  ["NAD665", "حصة الشركة في التأمينات الاجتماعية", "nad665", "n"],
  ["CLD805", "حصة الشركة في التأمين الصحي الشامل", "cld805", "n"],
  ["CLD810", "المساهمة فى صندوق الشهداء", "cld810", "n"],
  ["CLD820", "المبالغ المحولة فعلياً", "cld820", "n"]];
export const SITE_CODES = SITE_COLS.map((c) => c[0]);
export const SITE_KEY = Object.fromEntries(SITE_COLS.map((c) => [c[2], c]));
export const CODE_RX = /^(EI|DTE|DAE|TC|END|NAD|CLD)\d{3}$/;
// ملف «تنزيل البيانات المحفوظة» من الموقع (أرشيف): 111 عمود بعناوين عربي — 95 = أعمدة القالب (87 بنفس العنوان + 8 بعنوان مختلف هنا) + 16 خانة محسوبة/حكومية مش في ملف الرفع
//  (عناوين مكررة: «علاوات خاصة معفاة» و«نصيب العامل في الأرباح» — الأول DTE والتاني DAE ⇒ المطابقة بالترتيب)
export const DL_ALIAS = [['الجنسية / الحالة التعاقدية', 'EI020'], ['قسط مدة سابقة/أنظمة تأمينية بديلة', 'EI085'], ['حصة العامل في التأمين الصحي الشامل', 'DAE410'],
  ['الضريبة  المستحقة من بداية الفترة للعمالة الاصلية', 'TC515'], ['الضريبة  المستحقة من بداية الفترة للعمالة المدرجه بنموذج 3 مرتبات', 'TC520'], ['الضريبة المستحقة من بداية الفترة للعمالة المدرجه بنموذج 2 مرتبات', 'TC525'],
  ['الضريبة المحتسبة عن الفترات السابقة للمعاملات الضريبية 1 و4 و5 و6 و7 و8', 'TC535'], ['الضريبة المحتسبة عن الفترة للمعاملات الضريبية 1 و4 و5 و6 و7 و8', 'TC540']];
export const DL_EXTRA = ['رقم جواز السفر الجديد', 'الدرجة الوظيفية', 'الاجر الوظيفى', 'الاجر المكمل', 'علاوة دورية مقررة بقانون الخدمة المدنية', 'علاوه  تشجيعية', 'علاوة الحافز العلمى', 'علاوة استثنائية', 'حافز تعويضي',
  'المرتب الاساسى المجرد', 'علاوات مضمومة', 'العلاوة الاجتماعية/الإضافية', 'علاوة غلاء معيشة', 'الدمغة النسبية', 'اشتراكات العاملين فى صناديق التامين التى تنشأ طبقا لاحكام ق 155 لسنة 2024', 'الدمغات'];
// (V4.967 · pay967) قاموس الأكواد — من «نموذج القطاع الخاص 2026» الرسمي (ملاحظات الخلايا = رسائل التحقق في الشيت). كود مش في القايمة ⇒ خطأ أحمر في الجدول.
//  القيمة: [[كود, المعنى]] · المعنى '' = الكود مسموح والمعنى مش مكتوب في القالب (في «الدليل الإرشادي» للمنظومة).
export const SITE_CODE_DICT = {
  EI020: [['01', 'مصري - بعقد'], ['02', 'أجنبي - بعقد'], ['03', 'مصري - بدون عقد'], ['04', 'أجنبي - بدون عقد'], ['05', 'مصري - عمالة يومية']],
  EI035: [['01', 'ساري'], ['02', 'قيد الاستخراج'], ['03', 'لا يوجد']],
  EI060: [['01', 'العمالة الدائمة'], ['02', 'العمالة التي تحاسب بضريبة قطعية 10%'], ['03', 'عمالة منتدبة أو معارة (نموذج 3 مرتبات)'], ['04', 'ذوو الاحتياجات الخاصة'], ['05', 'العمالة ذوو الأمراض المزمنة (قرار وزير الصحة 259)'], ['06', ''], ['07', ''], ['08', '']],
  EI070: Array.from({ length: 28 }, (_, i) => [String(i + 1).padStart(2, '0'), '']),
  EI115: [['01', 'خاضعة'], ['02', 'غير خاضعة']],
  EI120: [['01', '1'], ['02', '2'], ['03', '3'], ['04', '4']],
};
export const SITE_FOREIGN = ['02', '04'];   // EI020: أجنبي ⇒ رقم جواز السفر بدل الرقم القومي
export const SITE_MAX_DAYS = 30;            // EI130 مدة العمل: «بحد أقصى 30 يوم»
// أعمدة في القالب الرسمي 2026 (98 عمود) ومش في ملف الرفع اللي المالك بيرفعه (95) — بتتقري في الاستيراد وبيتنبّه عليها، ومش بتطلع في CSV الموقع
export const TPL_EXTRA = [['EI027', 'رقم جواز السفر الجديد'], ['DAE451', 'اشتراكات العاملين فى صناديق التامين التى تنشأ طبقا لاحكام ق 155 لسنة 2024'], ['CLD815', 'المساهمة فى صندوق الشهداء']];
// «نوع الصرفية» على نموذج U001 (صورة المالك 26/12) — القايمة الافتراضية قبل أي قراءة من الموقع
export const DISB_DEFAULT = ['صرفية أساسية', 'صرفية إضافية', 'بدون موظفين', 'صرفية أساسية بدون الدمغة النسبية', 'صرفية إضافية بدون الدمغة النسبية'];
export function codeOk(code, v) { const L = SITE_CODE_DICT[code]; if (!L) return true; const x = siteVal('c2', v); return x === '' || L.some((c) => c[0] === x); }
export const normAr = (s) => String(s == null ? '' : s).replace(/[\s/()\-:.،,*]/g, '').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/[أإآ]/g, 'ا').replace(/[ًٌٍَُِّْـ]/g, '');
const digits = (s) => String(s).replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));
// قيمة خانة ⇒ نص بشكل ملف الموقع ('' = فاضية)
export function siteVal(type, v) {
  if (v == null) return ''; let s = digits(typeof v === 'number' ? (Number.isInteger(v) ? v.toFixed(0) : String(v)) : String(v)).trim(); if (s === '') return '';
  if (type === 'c2') return /^\d$/.test(s) ? '0' + s : s;
  if (type === 'nid') return s.replace(/\D/g, '');
  if (type === 'ph') { s = s.replace(/\D/g, ''); return /^1\d{9}$/.test(s) ? '0' + s : s; }
  if (type === 'd') { let m; if (/^0+$/.test(s)) return ''; if ((m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s))) return m[1] + m[2].padStart(2, '0') + m[3].padStart(2, '0'); if ((m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s))) return m[3] + m[2].padStart(2, '0') + m[1].padStart(2, '0'); return s; }
  if (type === 'n' || type === 'i') { const x = s.replace(/٫/g, '.').replace(/[,٬\s]/g, ''); if (/^-?\d+(\.\d+)?$/.test(x)) { const r = Math.round(Number(x) * 100) / 100; return String(r); } return s; }
  return s;
}
// CSV ⇒ صفوف نصوص (BOM · علامات تنصيص · CRLF) — من غير تحويل أرقام (الأصفار اللي في الأول بتفضل)
export function parseCsv(t) {
  const s = String(t || '').replace(/^\ufeff/, ''), out = []; let row = [], f = '', q = false;
  for (let i = 0; i < s.length; i++) { const ch = s[i];
    if (q) { if (ch === '"') { if (s[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += ch; continue; }
    if (ch === '"') q = true; else if (ch === ',') { row.push(f); f = ''; } else if (ch === '\n' || ch === '\r') { if (ch === '\r' && s[i + 1] === '\n') i++; row.push(f); out.push(row); row = []; f = ''; } else f += ch; }
  if (f !== '' || row.length) { row.push(f); out.push(row); }
  return out;
}
// شكل الشيت: {kind:'codes'|'arc', hdr, map:{عمود: مفتاح}} أو null (القالب القديم بالعناوين العربي بتاعتنا بيتعامل معاه في الواجهة)
export function detectLayout(aoa) {
  for (let i = 0; i < Math.min((aoa || []).length, 15); i++) { const r = aoa[i] || [], M = {}; let n = 0;
    r.forEach((v, ci) => { const c = String(v == null ? '' : v).trim().toUpperCase(); if (CODE_RX.test(c) && SITE_KEY[SITE_COLS.find((x) => x[0] === c)?.[2]]) { M[ci] = SITE_COLS.find((x) => x[0] === c)[2]; n++; } });
    if (n >= 5) return { kind: 'codes', hdr: i, map: M, n }; }
  const A = SITE_COLS.map((c) => [normAr(c[1]), c]), AL = DL_ALIAS.map(([h, c]) => [normAr(h), SITE_COLS.find((x) => x[0] === c)]);
  for (let i = 0; i < Math.min((aoa || []).length, 15); i++) { const r = aoa[i] || [], M = {}, used = new Set(); let n = 0;
    r.forEach((v, ci) => { const h = normAr(v); if (!h) return; const hit = A.find(([a, c]) => a === h && !used.has(c[0])) || AL.find(([a, c]) => a === h && !used.has(c[0])); if (hit) { used.add(hit[1][0]); M[ci] = hit[1][2]; n++; } });
    if (n >= 8 && Object.values(M).includes('nid')) return { kind: 'arc', hdr: i, map: M, n }; }
  return null;
}
// صفوف الشيت ⇒ صفوف pay_decl (المفاتيح الفاضية بتتشال) · arc: الصفر = فاضي (الموقع بيكتب 0.00 للخانات اللي ما اتملتش)
// (V4.971) EI120 عدد الزوجات: 0 / 0.00 ⇒ فاضي · 1.00 ⇒ 01 (نفس txpWives_ في الواجهة)
export function wivesVal(v) { const m = /^(\d+)(?:\.0+)?$/.exec(v); return !m ? v : Number(m[1]) === 0 ? '' : siteVal('c2', String(Number(m[1]))); }
export function rowsFrom(aoa, L) {
  const out = []; for (const r of (aoa || []).slice(L.hdr + 1)) { const o = {};
    for (const [ci, k] of Object.entries(L.map)) { let v = siteVal(SITE_KEY[k][3], r[ci]); if (L.kind === 'arc' && /^[ni]$/.test(SITE_KEY[k][3]) && /^-?0(\.0+)?$/.test(v)) v = ''; if (k === 'ei120') v = wivesVal(v); if (v !== '') o[k] = v; }
    if (Object.keys(o).length) out.push(o); }
  return out;
}
// صفوف pay_decl ⇒ ملف الرفع (بايت ببايت زي ملف المالك — اختبار الذهاب والعودة)
export function siteCsv(rows) {
  const q = (v) => (/[",\r\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v);
  return '\ufeff' + [SITE_CODES.join(','), ...(rows || []).map((r) => SITE_COLS.map((c) => q(siteVal(c[3], r[c[2]]))).join(','))].join('\r\n') + '\r\n';
}

// (904) أرقام المسودة اللي المدير أكّدها (pay_submit.figs) × خانات النموذج على الموقع بعد «احتساب» — نفس خريطة _pay_site_figs في 904. رقم ناقص على الموقع ⇒ فرق
export const SUBMIT_FIGS = { n: 'A_EMP_TOT', basic: 'A_TOT_PAID_SALARY', tax: 'A_EMP_TAXES_DUE', soc: 'A_EMP_SOC_INS', work: 'A_EMP_WORK_INS', mar: 'A_EMP_MAR_INS', hea: 'A_EMP_HEA_INS' };
export function submitCompare(figs, main) {
  const F = figs && typeof figs === 'object' ? figs : {}, need = ['n', 'basic', 'tax'].filter((k) => typeof F[k] !== 'number');
  return [...need.map((k) => ({ k, want: null, site: null, ok: false })), ...Object.keys(F).map((k) => { const s = main && SUBMIT_FIGS[k] ? main[SUBMIT_FIGS[k]] : undefined; return { k, want: F[k], site: typeof s === 'number' ? s : null, ok: typeof s === 'number' && typeof F[k] === 'number' && Math.abs(s - F[k]) < 0.005 }; })];
}

// (904 · مراجعة 2) صف بصف: الموظف بالرقم القومي أو الجواز، ثم الأساسي وكل خانة رفعناها وليها عمود في موديل الموقع ⇒ {n, bad:[المسلسلات], cols:[أكواد الأعمدة]} — من غير أي اسم أو رقم
const blank = (v) => /^[0\s./-]*$/.test(String(v == null ? '' : v)), fold = (v) => normAr(digits(v)).toUpperCase().replace(/^0+(?=\d+$)/, '');
function sameCell(k, t, a, b) {
  if (t === 'n' || t === 'i') { const x = blank(a) ? 0 : Number(siteVal('n', a)), y = blank(b) ? 0 : Number(siteVal('n', b)); return Number.isFinite(x) && Number.isFinite(y) && Math.abs(x - y) < 0.005; }
  if (t === 'd') { const D = (v) => { const s = String(v == null ? '' : v), m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(s), j = /^\/Date\((-?\d+)/.exec(s); return siteVal('d', m ? m[1] + '/' + m[2] + '/' + m[3] : j ? new Date(Number(j[1])).toISOString() : s).slice(0, 8); }; return D(a) === D(b); }
  const V = (v) => fold(k === 'ei120' ? wivesVal(String(v == null ? '' : v).trim()) : siteVal(t, v)); return V(a) === V(b);
}
// أعمدة الموقع بيحسبها بنفسه ⇒ مسموح تبقى فاضية عندنا ومليانة على الموقع. أي عمود تاني كده ⇒ وقف باسمه (unk). المصدر (التفاصيل والأعداد في docs/eta_payroll_map.md §7):
//  (أ) «نموذج القطاع الخاص 2026» الرسمي — رسالة العمود: «يتم احتسابه تلقائياً من النظام» / «ذاتي الملء» · (ب) ملف رفع حقيقي 9/2026 والخانة فاضية × ملف «البيانات المحفوظة» لنفس الشهر ومليانة
//  (ج) إقرارات مقدَّمة مقروءة من الموقع نفسه بالأكواد: TC515 = TC530 وTC535 = TC515 − TC540 في كل الصفوف اللي عليها ضريبة. عناوين الموقع لآخر الأعمدة غير ملف المالك (END705 = صافي الأجر · CLD805 = حصة الشركة في التأمينات)
//  مش هنا رغم إن القالب الرسمي كاتب «يتم احتسابه تلقائياً»: EI110 الأجر التأميني — المالك 26/12: بيتكتب يدوي لكل موظف (docs/eta_payroll_map.md §6)
//  مش هنا لأن حالتها مش معروفة: DAE410 · DAE445 · TC520/525/550/555/560/565 · CLD810 · NAD665 (المبالغ المحولة فعلياً: القالب بيقول «يقبل عملة فقط»)
export const SITE_CALC = ['EI005', 'DTE295', 'DAE405', 'DAE415', 'DAE420', 'DAE430', 'DAE435', 'DAE440', 'DAE470', 'DAE475', 'TC505', 'TC510', 'TC530', 'TC540', 'TC545', 'END705', 'CLD805', 'CLD815', 'CLD820',   // (أ)
  'NAD610',   // (ب) + (ج)
  'TC515', 'TC535'];   // (ج)
const colName = (s) => String(s).replace(/[^A-Za-z0-9_]/g, '').slice(0, 30) || '?';
// extra: أعمدة تانية تتفحص غير الأكواد المعروفة (أعمدة جدول الشاشة · true = كل خانات الصف، لجسم الطلب)
export function rowDiff(ours, rows, map = {}, extra = []) {
  const O = Array.isArray(ours) ? ours : [], L = Array.isArray(rows) ? rows : [], bad = new Set(), cols = new Set(), unk = new Set(), F = [];
  for (const [c, , k, t] of SITE_COLS) { if (c === 'EI005') continue; const p = L.some((r) => r && c in r) ? c : map[k]; if (p) F.push([k, t, p, c]); }
  for (const [k, p] of Object.entries(map)) if (!F.some((f) => f[0] === k)) F.push([k, TEXT_KEYS.includes(k) ? 't' : 'n', p, p]);
  const at = (k) => (F.find((f) => f[0] === k) || [])[2], id = (o, n, p) => { const a = siteVal('nid', o[n]), b = fold(o[p]); return a && !blank(a) ? 'N' + a : b && !blank(b) ? 'P' + b : ''; }, S = new Map();
  if (!at('nid') || !at('basic')) return { n: O.length || 1, bad: [], cols: [at('nid') ? 'DTE160' : 'EI025'], unk: [] };
  L.forEach((r, i) => { const k = id(r || {}, at('nid'), at('ei026')); if (!k) { bad.add(i + 1); cols.add('EI025'); } else S.set(k, [...(S.get(k) || []), i]); });
  O.forEach((o, i) => { const q = S.get(id(o, 'nid', 'ei026')); if (!q || !q.length) { bad.add(i + 1); cols.add('EI025'); return; } const r = L[q.shift()];
    for (const [k, t, p, c] of F) { if (k !== 'basic' && (o[k] == null || String(o[k]).trim() === '')) continue; if (!sameCell(k, t, o[k], r[p])) { bad.add(i + 1); cols.add(c); } }
    const U = new Map(F.map((f) => [f[2], f])); for (const p of Object.keys(r)) { if (!(CODE_RX.test(p) || U.has(p) || extra === true || extra.includes(p)) || SITE_CALC.includes(p) || p === 'EI005') continue; const f = U.get(p); if (f && o[f[0]] != null && String(o[f[0]]).trim() !== '') continue; if (!blank(r[p] && typeof r[p] === 'object' ? 'x' : r[p])) { bad.add(i + 1); unk.add(colName(p)); } } });
  for (const q of S.values()) for (const i of q) { bad.add(i + 1); cols.add('EI025'); }
  return { n: bad.size, bad: [...bad].sort((a, b) => a - b).slice(0, 200), cols: [...cols].slice(0, 20), unk: [...unk].slice(0, 20) };
}
// (904 · مراجعة 2) جسم طلب التقديم نفسه (FormData) ⇒ '' = زي اللي المدير أكّده بالظبط، وإلا السبب (أكواد بس). أي خانة ما بتتقريش ⇒ سبب
export function fdItems(txt) { let a; try { a = JSON.parse(txt); } catch { return null; } if (!Array.isArray(a) || !a.length) return null; const uc = (o) => Object.fromEntries(Object.entries(o || {}).map(([k, v]) => [k.toUpperCase(), v])), out = [];
  for (const x of a.map(uc)) { if (!Array.isArray(x.DATA)) return null; const o = {}; for (const d of x.DATA.map(uc)) { const k = String(d.FIELDNAME || ''); if (!k || (k in o && String(o[k]) !== String(d.FIELDVALUE))) return null; o[k] = d.FIELDVALUE; } out.push({ form: String(x.FORMID || ''), tab: String(x.TABLEFORM || ''), o }); }
  return out; }
export function bodyMain(items, form) { const m = {}; let n = 0; for (const x of items) if (x.form === form && !x.tab) { n++; for (const [k, v] of Object.entries(x.o)) { if (k in m && String(m[k]) !== String(v)) return null; m[k] = v; } } return n ? m : null; }
export const numMain = (m) => Object.fromEntries(Object.entries(m || {}).filter(([, v]) => /^\s*-?[\d,]+(\.\d+)?\s*$/.test(String(v))).map(([k, v]) => [k, Number(String(v).replace(/,/g, ''))]));
const badOf = (C) => { const L = C.filter((x) => !x.ok).map((x) => x.k); return L.length ? 'figs:' + L.slice(0, 4).join(',') : ''; };
// table = جدول الموظفين المعروف (موديل الشاشة من غير Model). أي جدول تاني في الجسم ⇒ table:<الاسم>
const oddTable = (it, known) => { const x = it.find((y) => !known(y)); return x ? 'table:' + colName(x.form + (x.tab ? '_' + x.tab : '')) : ''; };
export function payBodyDiff({ figs, rin, emps, map, table }, fd) {
  const it = fdItems(fd); if (!it) return 'unreadable'; const m = bodyMain(it, PAY_FORM.form); if (!m) return 'main'; if (!rin || digits(m.A_004_TAX_REGNUM == null ? '' : m.A_004_TAX_REGNUM).replace(/\D/g, '') !== String(rin)) return 'rin';
  const tb = String(table || ''), isEmp = (x) => !!tb && x.form === tb && tb !== PAY_FORM.form, od = oddTable(it, (x) => isEmp(x) || (x.form === PAY_FORM.form && !x.tab)); if (od) return od;
  const f = badOf(submitCompare(figs, numMain(m))); if (f) return f; const E = it.filter(isEmp).map((x) => x.o);
  if (E.length !== figs.n || E.length !== (emps || []).length) return 'rows:' + E.length; const D = rowDiff(emps, E, map, true); return D.n ? 'emp:' + D.n + ':' + [...D.unk, ...D.cols].slice(0, 6).join(',') : '';
}
// جداول نموذج ق.م المعروفة (PORTAL_MAP.md — من الموقع الحقيقي)
const VAT_TABS = ['ZVTF1_SALES', 'ZVTF1_PURCHASES', ...['SALES', 'INPUT', 'TSUM1', 'TTADDVAL', 'VAT', 'VIN', 'TSUM2', 'DOC'].map((x) => 'VTF3T_FORM10_' + x)];
// (V4.995) الموقع الحقيقي بيحط صفوف الجداول جوه VTF3 نفسه (نفس الخانة بتتكرر لكل فئة) ⇒ نفس تجميع parseFD في المشغّل بالظبط، وإلا المقارنة هتوقف كل تقديم
// (V4.998 · مهمة 208) الموقع الحقيقي بيبعت صفوف الشيتات بـ TableForm = 'X' (علامة «فورم جدول») مش اسم الجدول ⇒ الاسم من FormId. لجداول ZVTF1 المعروفة بس — أي X على غيرهم لسه «جدول مش معروف»
const VAT_SHEETS = ['ZVTF1_SALES', 'ZVTF1_PURCHASES'], vtab = (x) => (x.tab === 'X' && VAT_SHEETS.includes(x.form) ? x.form : x.tab || x.form);
// (المهمة 307) شيت من غير فواتير: الموقع بيبعت صف واحد من غير ولا خانة (Data فاضية) ⇒ مش صف. بس لو المدير مأكّد صفر صفوف، والصف مفيهوش أي خانة خالص — أي خانة ولو فاضية بتفضل محسوبة
const vsheet = (it, id, fg) => { const L = it.filter((x) => vtab(x) === id); return (fg && fg.rows === 0 && L.length === 1 && !Object.keys(L[0].o).length ? [] : L).map((x) => x.o); };
const isVM = (x) => x.form === 'VTF3' && (!x.tab || x.tab === 'VTF3');
export const VAT_SUM_RX = /^A_0(20|22|24|26|34|36|38|40)_/;
// (V4.998 · مهمة 207) نفس parseFD حرفياً: الخانة المتكررة آخر قيمة فيها هي اللي بتتحسب حتى لو نص (⇒ مش رقم) — قبل كده آخر **رقم** كان بيفضل، فـ A_001_BAS_REG وA_018_SAL_TAXRAT بانوا «مختلفين» بعد الضغطة وهم في المراجعة الأولى مش أرقام. كل صف لسه بيتقارن قيمة بقيمة في vatValsDiff.
const fieldNum = (v) => { const s = String(v == null ? '' : v).trim(); return /^-?[\d,]+(\.\d+)?$/.test(s) && s.replace(/[,\-.]/g, '').length <= 15 ? Number(s.replace(/,/g, '')) : null; };
export function vatMain(items) { const m = {}; let n = 0; for (const x of items || []) if (isVM(x)) { n++; for (const [k, r] of Object.entries(x.o)) { const v = fieldNum(r); m[k] = v !== null && typeof m[k] === 'number' && VAT_SUM_RX.test(k) ? Math.round((m[k] + v) * 100) / 100 : v; } } return n ? Object.fromEntries(Object.entries(m).filter(([, v]) => v !== null)) : null; }
// (V4.995) شرط فتح تقديم ق.م: كل قيمة رقمية (مش صفر) في كل صف من VTF3 وجداولها في جسم الطلب = رد آخر «التحقق» اللي أرقامه اتقارنت بالمؤكَّد. خانة زيادة/ناقصة/مختلفة ⇒ أسماء الخانات
function vatVals(items) { const T = {}; for (const x of items) { if (!/^VTF3/.test(x.tab || x.form)) continue; const t = isVM(x) ? 'VTF3' : x.tab || x.form, r = Object.entries(numMain(x.o)).filter(([k, v]) => v && !VAT_SKIP_RX.test(k)).map(([k, v]) => k + '=' + v).sort(); if (r.length) (T[t] = T[t] || []).push(r); } return T; }
export function vatValsDiff(a, b) { const A = vatVals(a), B = vatVals(b), D = new Set(); for (const t of new Set([...Object.keys(A), ...Object.keys(B)])) { const L = (A[t] || []).map((r) => r.join('|')).sort(), M = (B[t] || []).map((r) => r.join('|')).sort(); if (L.join('\n') === M.join('\n')) continue;
  const c = (Z) => { const C = {}; for (const r of Z || []) for (const x of r) C[x] = (C[x] || 0) + 1; return C; }, p = c(A[t]), q = c(B[t]); let n = D.size; for (const x of new Set([...Object.keys(p), ...Object.keys(q)])) if (p[x] !== q[x]) D.add(x.split('=')[0]); if (D.size === n) D.add(t); } return [...D].slice(0, 4).join(','); }
// قبل الضغطة: جسم آخر «التحقق» مبني بنفس دالة الموقع اللي بتبني جسم التقديم ⇒ جدول مش معروف أو شيت مختلف بيوقف هنا (ما اتقدّمش حاجة) بدل ما يوقف بعدها. من غير صفوف شيتات فيه ⇒ ''
export function vatBodyPre({ figs, stat }, fd) {
  const it = fdItems(fd); if (!it || !it.some((x) => VAT_SHEETS.includes(x.form))) return ''; const od = oddTable(it, (x) => isVM(x) || VAT_TABS.includes(vtab(x))); if (od) return od;
  const R = (id) => stat(vsheet(it, id, (figs || {})[id === 'ZVTF1_SALES' ? 's' : 'p'])); return badOf(vatSubmitCompare({ ...figs, main: {} }, {}, { s: R('ZVTF1_SALES'), p: R('ZVTF1_PURCHASES') }));
}
export function bodyShape(fd) {   // للتشخيص لو الجسم اترفض: الفورم والجدول والعدد وأسماء الخانات — من غير أي قيم
  const it = fdItems(fd); if (!it) return 'unreadable'; const G = {}; for (const x of it) { const k = colName(x.form) + '|' + (x.tab ? colName(x.tab) : ''), g = G[k] || (G[k] = { n: 0, f: [] }); g.n++; for (const f of Object.keys(x.o)) if (g.f.length < 60 && !g.f.includes(colName(f))) g.f.push(colName(f)); }
  return Object.fromEntries(Object.entries(G).slice(0, 20).map(([k, g]) => [k, { n: g.n, f: g.f.join(' ').slice(0, 900) }]));
}
export function vatBodyDiff({ figs, rin, stat, ref }, fd) {   // stat = sheetStat بتاع المشغّل (نفس حساب المراجعة قبل الضغطة) · ref = FormData بتاع آخر «التحقق»
  const it = fdItems(fd); if (!it) return 'unreadable'; const m = vatMain(it); if (!m) return 'main'; const od = oddTable(it, (x) => isVM(x) || VAT_TABS.includes(vtab(x))); if (od) return od;
  const tin = it.filter(isVM).flatMap((x) => Object.entries(x.o)).filter(([k]) => /_TIN$|TAX_REGNUM$/.test(k)).map(([, v]) => digits(v == null ? '' : v).replace(/\D/g, '')).filter(Boolean); if (!rin || tin.some((x) => x !== String(rin))) return 'rin';   // (V4.995) الموقع الحقيقي مش بيرجّع الرقم في النموذج (مهمة 201) ⇒ الشركة متثبتة برقم المسودة + الحساب في الحارس، ولو الرقم موجود لازم يطابق
  const R = (id) => stat(vsheet(it, id, (figs || {})[id === 'ZVTF1_SALES' ? 's' : 'p'])), f = badOf(vatSubmitCompare(figs, m, { s: R('ZVTF1_SALES'), p: R('ZVTF1_PURCHASES') })); if (f) return f;
  const rf = fdItems(ref); if (!rf) return 'noref'; const d = vatValsDiff(it, rf); return d ? 'vals:' + d : '';
}

// ═════════ (904) أرقام إقرار ق.م قبل التقديم: كل خانة رقمية في النموذج الرئيسي (من غير بيانات الموقّع/التعريف) + صفوف وفواتير وصافي وضريبة كل شيت ═════════
export const VAT_SKIP = 'SIG|TAXP|TIN|REGNUM|NID|PID|PHON|TEL|ZIP|POST|STAT|PERIOD';   // نفس النص في 904_tax_drafts_submit.sql (_vat_site_figs) — الاختبار بيقارنهم
const VAT_SKIP_RX = new RegExp(VAT_SKIP, 'i'), numv = (v) => typeof v === 'number' && Number.isFinite(v);
export const VAT_ROWF = ['rows', 'inv', 'net', 'tax'];
export function vatSubmitCompare(figs, main, stats) {   // ⇒ [{k, want, site, ok}] — في الاتجاهين: خانة ظهرت على الموقع ومش في المؤكَّد ⇒ اختلاف (إلا لو صفر)
  const F = figs && typeof figs === 'object' ? figs : {}, M = F.main && typeof F.main === 'object' ? F.main : null, S = main && typeof main === 'object' ? main : {}, out = [], near = (a, b) => Math.abs(a - b) < 0.005;
  for (const s of ['s', 'p']) for (const f of VAT_ROWF) { const w = F[s] && F[s][f], x = stats && stats[s] && stats[s][f]; out.push({ k: s + '.' + f, want: numv(w) ? w : null, site: numv(x) ? x : null, ok: numv(w) && numv(x) && near(w, x) }); }
  if (!M) { out.push({ k: 'main', want: null, site: null, ok: false }); return out; }
  for (const k of [...new Set([...Object.keys(M), ...Object.keys(S).filter((k) => numv(S[k]) && !VAT_SKIP_RX.test(k))])].sort()) { const w = numv(M[k]) ? M[k] : null, x = numv(S[k]) ? S[k] : null; out.push({ k, want: w, site: x, ok: near(w || 0, x || 0) && !(k in M && w === null) }); }
  return out;
}

// ═════════ (904) «عرض الرسائل»: تجميع رسايل الموقع بالنص من غير رقم المسلسل + الحكم قبل الضغط ═════════
//  المصدر: MessageData بتاع آخر «احتساب»/«التحقق» = نفس القايمة اللي زرار الرسايل بيعرضها (_populateErrorButtonList)، والرقم على الزرار للمقارنة.
//  E ⇒ وقف دايماً · النص المعروف (إبلاغ التأمينات) ⇒ عادي · أي نوع تاني ⇒ وقف لحد ما المدير يأكّد نفس الأنواع بالظبط للمحاولة دي بس.
export const MSG_CAP = 100;   // المالك 28/12: 300 موظف والزرار عليه 100 بالظبط ⇒ غالباً القايمة مقصوصة
export const MSG_KNOWN = { pay: ['برجاء العلم بأنه يستوجب إبلاغ الهيئة القومية للتأمين الاجتماعي للمسلسل: #'], vat: [] };
const SER_RX = /(مسلسل|فاتورة رقم|فاتوره رقم|سطر رقم|صف رقم|السطر|الصف)(\s*:?\s*)(\d{1,6})(?!\d)/g;
export const msgKey = (ty, t) => createHash('md5').update(ty + '|' + normText(t).replace(/\s*:\s*/g, ': ')).digest('hex').slice(0, 12);
export function groupMsgs(list, scrub = (x) => String(x == null ? '' : x)) {   // [{MESSAGETEXT, MESSAGETYPE, LINE_NO…}] ⇒ [{k, ty, t, n, s:[المسلسلات]}]
  const G = new Map();
  for (const m0 of Array.isArray(list) ? list : []) { const m = {}; for (const k of Object.keys(m0 || {})) m[k.toUpperCase()] = m0[k];
    const ty0 = String(m.MESSAGETYPE || m.TYPE || '').trim().toUpperCase(), ty = /^[WIS]$/.test(ty0) ? ty0 : 'E'; let s = '';   // نوع فاضي/مش معروف ⇒ خطأ (وقف)
    const t = (scrub(m.MESSAGETEXT || m.MESSAGE || m.TEXT) || '(رسالة من غير نص)').replace(/…\d{1,4}/g, '#').replace(SER_RX, (_, a, b, d) => { s = s || d; return a + b + '#'; }).slice(0, 200), k = msgKey(ty, t);
    if (!s) { const l = String(m.LINE_NO || m.LINENO || '').trim(); if (/^\d{1,6}$/.test(l) && Number(l)) s = String(Number(l)); }
    const g = G.get(k) || { k, ty, t, n: 0, s: [] }; g.n++; if (s && g.s.length < 300 && !g.s.includes(s)) g.s.push(s); G.set(k, g); }
  return [...G.values()].sort((a, b) => 'EWIS'.indexOf(a.ty) - 'EWIS'.indexOf(b.ty) || b.n - a.n);
}
const KNOWN_K = (kind) => new Set((MSG_KNOWN[kind] || []).flatMap((t) => ['W', 'I', 'S'].map((ty) => msgKey(ty, t))));
// list = null ⇒ ما اتقرتش · shown = الرقم على زرار الرسايل (null لو مش ظاهر) · ack = مفاتيح الأنواع اللي المدير أكّدها للمحاولة دي
//  partial = القايمة ما اتأكدش إنها كاملة (العدّاد مش رقم، أو «المزيد» لسه ظاهر) ⇒ مقصوصة. والعدّاد لو رقم لازم يساوي العدد بالظبط
export function judgeMsgs({ kind, list, shown = null, partial = false, ack = [], scrub } = {}) {
  if (!Array.isArray(list)) return { ok: false, why: 'unreadable', n: null, shown, cut: false, groups: [], need: [] };
  const all = groupMsgs(list, scrub), K = KNOWN_K(kind), A = new Set(ack || []), cut = !!partial || list.length === MSG_CAP || (numv(shown) && shown !== list.length) || all.length > 40;
  const groups = all.slice(0, 40).map((g) => (K.has(g.k) ? { ...g, known: true } : g)), err = groups.filter((g) => g.ty === 'E').length;
  const need = [...groups.filter((g) => g.ty !== 'E' && !g.known).map((g) => g.k), ...(cut ? ['cut'] : [])], left = need.filter((k) => !A.has(k));
  return { ok: !err && !left.length, why: err ? 'errors' : left.length ? 'warn' : '', n: list.length, shown, cut, groups, need, left };
}
