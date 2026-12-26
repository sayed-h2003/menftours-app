// (V4.964 · pay964) اختبار pay_map.mjs: مطابقة أعمدة جدول العاملين (بالكود/بالعنوان) · ملف الرفع · الإجماليات · المقارنة. الاستخدام: node tools/vat/pay_map_test.mjs
import * as PM from './pay_map.mjs';
let n = 0, fails = 0; const ok = (c, l) => { n++; if (!c) { fails++; console.log('  ✖ ' + l); } };
const C = (l, p) => ({ label: l, path: p });
// 1) بالكود (المفترض)
const cols = [C('الرقم القومي *', 'NATIONAL_ID'), C('اسم الموظف *', 'EMP_NAME'), C('الأجر الأساسي', 'BASIC_SAL'), C('البدلات', 'ALLOWANCES'), C('إجمالي الأجر *', 'GROSS_SAL'), C('حصة العامل في التأمينات', 'SOC_INS'), C('الضريبة المستقطعة *', 'TAX_AMT'), C('صافي الأجر', 'NET_SAL')];
let m = PM.mapColumns(cols); ok(!m.missing.length && m.map.nid === 'NATIONAL_ID' && m.map.tax === 'TAX_AMT' && m.by.nid === 'code', 'بالكود ' + JSON.stringify(m));
// 2) أكواد مختلفة ⇒ بالعنوان العربي
const cols2 = [C('رقم البطاقة القومي', 'ZZ_A'), C('الاسم', 'ZZ_B'), C('إجمالي الدخل', 'ZZ_C'), C('ضريبة كسب العمل', 'ZZ_D'), C('خانة مش معروفة', 'ZZ_E')];
m = PM.mapColumns(cols2); ok(m.map.nid === 'ZZ_A' && m.map.name === 'ZZ_B' && m.map.gross === 'ZZ_C' && m.map.tax === 'ZZ_D' && m.by.tax === 'label' && m.unused.includes('خانة مش معروفة') && !m.missing.length, 'بالعنوان ' + JSON.stringify(m));
// 3) ناقص إجباري
m = PM.mapColumns([C('خانة 1', 'F01'), C('خانة 2', 'F02')]); ok(['nid', 'name', 'gross', 'tax'].every((k) => m.missing.includes(k)), 'الناقص ' + JSON.stringify(m.missing));
// 4) عمود واحد ما يتاخدش مرتين
m = PM.mapColumns([C('الأجر', 'X1'), C('إجمالي الأجر', 'X2')]); ok(m.map.gross === 'X2' && m.map.basic !== 'X2', 'من غير تكرار ' + JSON.stringify(m.map));
// 5) CSV
const emps = [{ name: 'أ ب', nid: ('290' + '01011234567'), basic: 8000, add: 1500, gross: 9500, si: 1050.5, tax: 612.75, net: 7836.75 }, { name: 'ج, د', nid: ('295' + '05051234568'), basic: 6000, add: 0, gross: 6000, si: 660, tax: 210, net: 5130 }];
const mm = PM.mapColumns(cols).map, csv = PM.buildCsv(cols, mm, emps), L = csv.replace(/^\ufeff/, '').trim().split(/\r?\n/);
ok(csv.charCodeAt(0) === 0xfeff && L.length === 4 && L[1].split(',')[0] === 'NATIONAL_ID' && L[2].startsWith('290' + '01011234567,') && L[2].includes('612.75') && L[3].includes('"ج, د"'), 'CSV ' + JSON.stringify(L));
// 6) الإجماليات + المقارنة
const t = PM.empTotals(emps); ok(t.n === 2 && t.gross === 15500 && t.tax === 822.75 && t.si === 1710.5, 'الإجماليات ' + JSON.stringify(t));
let c = PM.compareTotals(t, { A_010_EMP_CNT: 2, A_020_TOT_GROSS: 15500, A_030_TOT_SI: 1710.5, A_040_TOT_TAX: 822.75 }); ok(c.every((x) => x.ok === true), 'مطابقة ' + JSON.stringify(c));
c = PM.compareTotals(t, { A_010_EMP_CNT: 2, A_040_TOT_TAX: 900 }); ok(c.find((x) => x.k === 'tax').ok === false && c.find((x) => x.k === 'gross').ok === null, 'اختلاف/مش متقري ' + JSON.stringify(c));
const s = PM.siteTotals([{ GROSS_SAL: '9,500.00', TAX_AMT: 612.75, SOC_INS: '1050.5' }, { GROSS_SAL: 6000, TAX_AMT: '210', SOC_INS: 660 }], mm); ok(s.n === 2 && s.gross === 15500 && s.tax === 822.75 && s.si === 1710.5, 'إجماليات الموقع ' + JSON.stringify(s));
ok(PM.PAY_FORM.confirmed === false && PM.NOT_IN_PAYROLL.length >= 2, 'الافتراضات معلّمة (confirmed=false)');
{ // (تصميم 26/12) الحقول النصية الجديدة بتتكتب زي ما هي (تليفون بصفر في الأول) · الإعفاءات رقم
  const cols = [{ label: 'الرقم القومي', path: 'NATIONAL_ID' }, { label: 'الموبايل', path: 'MOBILE_NO' }, { label: 'الإعفاءات', path: 'EXEMPTIONS' }];
  const m = PM.mapColumns(cols); const csv = PM.buildCsv(cols, m.map, [{ nid: ('290' + '01011234567'), phone: '01000000009', exempt: 1250 }]);
  ok(m.map.phone === 'MOBILE_NO' && m.map.exempt === 'EXEMPTIONS' && /,01000000009,1250\.00/.test(csv) && PM.empTotals([{ exempt: 1250 }]).exempt === 1250 && PM.PII_KEYS.includes('phone'), 'تليفون/إعفاءات (نص/رقم)');
}
console.log(fails ? `FAIL ${fails}/${n}` : `ALL OK (${n})`); process.exit(fails ? 1 : 0);
