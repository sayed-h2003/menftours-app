// (V4.964 · pay964) «📤 رفع إقرار المرتبات الشهري (مسودة)» — جدول المطابقة بين صفوف إقرار المرتبات عندنا (pay_decl · من Excel — منفصل عن المسير) وخانات نموذج U001 على منظومة المرتبات (uptp · ZMCF_PAYROLL).
//  ⚠ افتراضات لحد ما «استكشاف عميق + نموذج المرتبات» (portal_explore payform) يتشغّل على الموقع الحقيقي: أكواد الأعمدة (code) هنا **مش مؤكدة** (confirmed:false) —
//    المطابقة بتتعمل وقت التشغيل من أعمدة جدول الموظفين نفسه على الموقع (عنوان العمود + مسار الربط bindingPath) بالـregex، والكود الثابت احتياطي بس.
//    أي عمود إجباري (req) ما اتلقاش ⇒ المهمة بتقف `map_needed` قبل أي رفع أو حفظ، والتقرير فيه أعمدة الموقع (الأسماء بس) عشان نكمّل الجدول ده.
//  دوال نقية (من غير متصفح) — اختبارها: pay_map_test.mjs.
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
