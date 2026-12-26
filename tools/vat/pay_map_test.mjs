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
{ // (966) قالب الموقع: 95 كود بترتيب ملف الرفع · العناوين العربي · الذهاب والعودة على fixture اصطناعي · ملف الأرشيف · شيت التجهيز (أكواد في الصف التاني)
  const fs = await import('node:fs'), url = await import('node:url');
  // fixture اصطناعي بيتبني وقت التشغيل (مفيش أرقام قومية مكتوبة في ملفات بتتنسخ للريبو العام) · السطر الأول متكتب يدوي (مستقل عن siteCsv)
  const N = (a, b) => a + b, FX = [
    { ei010: '1', name: 'موظف وهمي أول', nat: '01', nid: N('290', '01011234567'), phone: '01000000001', job: 'محاسب', ei055: 'فرع تجريبي', ei060: '01', ei130: '30', ei070: '21', ei115: '02', basic: '3350' },
    { ei010: '2', name: 'موظفة وهمية تانية', nat: '01', nid: N('295', '05051234568'), phone: '01200000002', job: 'مندوب مبيعات', ei055: 'فرع تجريبي', ei060: '01', ei130: '30', ei070: '01', ins_no: '1234567', hire: '20200225', ei100: '3500', ei105: '625', ei115: '02', basic: '3350.5' },
    { ei010: '3', name: 'موظف, بفاصلة', nat: '01', nid: N('298', '12121234569'), phone: '01100000003', job: 'سائق', ei055: 'فرع تجريبي', ei060: '01', ei130: '15', ei070: '01', ins_no: '7654321', hire: '20251001', leave: '20251015', ei100: '3350', ei115: '02', basic: '1675' }];
  const raw = PM.siteCsv(FX), L1 = PM.SITE_CODES.map((c) => ({ EI010: '1', EI015: 'موظف وهمي أول', EI020: '01', EI025: N('290', '01011234567'), EI030: '01000000001', EI045: 'محاسب', EI055: 'فرع تجريبي', EI060: '01', EI130: '30', EI070: '21', EI115: '02', DTE160: '3350' }[c] || '')).join(',');
  ok(raw.startsWith('\ufeff' + PM.SITE_CODES.join(',') + '\r\n' + L1 + '\r\n') && raw.split('\r\n').length === 5 && raw.includes(',"موظف, بفاصلة",'), 'شكل ملف الرفع بايت ببايت (BOM · صف أكواد · CRLF · تنصيص)');
  ok(PM.SITE_COLS.length === 95 && new Set(PM.SITE_CODES).size === 95 && new Set(PM.SITE_COLS.map((c) => c[2])).size === 95 && PM.SITE_CODES[0] === 'EI005' && PM.SITE_CODES[94] === 'CLD820' && PM.SITE_CODES.every((c) => PM.CODE_RX.test(c)), '95 كود فريد بالترتيب');
  ok(['nid', 'name', 'phone', 'ins_no', 'job', 'nat', 'hire', 'leave', 'basic', 'add', 'gross', 'si', 'exempt', 'tax', 'net'].every((k) => PM.SITE_KEY[k]) && PM.SITE_KEY.nid[0] === 'EI025' && PM.SITE_KEY.basic[0] === 'DTE160' && PM.SITE_KEY.tax[0] === 'END705', 'المفاتيح الـ15 القديمة ليها أكواد');
  ok(PM.DL_ALIAS.length === 8 && PM.DL_EXTRA.length === 16 && 95 + PM.DL_EXTRA.length === 111, 'ملف التنزيل: 95 + 16 = 111 عمود');
  const aoa = PM.parseCsv(raw), L = PM.detectLayout(aoa), rows = PM.rowsFrom(aoa, L);
  ok(raw.charCodeAt(0) === 0xfeff && /\r\n$/.test(raw) && L.kind === 'codes' && L.hdr === 0 && L.n === 95 && rows.length === 3 && rows[2].name === 'موظف, بفاصلة' && rows[0].nat === '01', 'قراءة ملف الرفع (BOM · تنصيص · الأصفار) ' + JSON.stringify(L && { k: L.kind, n: L.n }));
  ok(PM.siteCsv(rows) === raw, 'الذهاب والعودة: استيراد ⇒ تصدير = نفس البايتات');
  const num = rows.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, /^[ni]$/.test(PM.SITE_KEY[k][3]) ? Number(v) : v])));   // زي ما القاعدة بترجّعها (أرقام JSON)
  ok(PM.siteCsv(num) === raw, 'الذهاب والعودة بعد القاعدة (أرقام) = نفس البايتات');
  ok(PM.siteVal('c2', 1) === '01' && PM.siteVal('ph', 1012345678) === '01012345678' && PM.siteVal('d', '2020-02-25') === '20200225' && PM.siteVal('d', '25/02/2020') === '20200225' && PM.siteVal('d', '00000000') === '' && PM.siteVal('n', '3,500.00') === '3500' && PM.siteVal('n', '625.50 ') === '625.5' && PM.siteVal('nid', '٢٩٠٠١٠١١٢٣٤٥٦٧') === N('290', '01011234567'), 'تطبيع القيم');
  // ملف الأرشيف (عناوين عربي، أعمدة زيادة، الصفر = فاضي) ⇒ نفس صفوف الإقرار
  const ar = [['مسلسل', 'كود الموظف', 'اسم الموظف', 'الجنسية / الحالة التعاقدية', 'الرقم القومي', 'رقم جواز السفر الجديد', 'رقم التليفون', 'المرتب الأساسي', 'علاوات خاصة معفاة', 'علاوات خاصة معفاة', 'تاريخ نهاية الخدمة', 'اجمالى الاستحقاقات'], ['1', '1', 'س', '01', N('290', '01011234567'), '', '01000000001', '3350.00 ', '0.00 ', '5.00 ', '00000000', '3350.00 ']];
  const LA = PM.detectLayout(ar), RA = PM.rowsFrom(ar, LA);
  ok(LA.kind === 'arc' && RA.length === 1 && RA[0].basic === '3350' && RA[0].nat === '01' && !('dte180' in RA[0]) && RA[0].dae420 === '5' && !('leave' in RA[0]) && RA[0].gross === '3350', 'ملف الأرشيف: عناوين مكررة بالترتيب · الصفر فاضي · 00000000 فاضي ' + JSON.stringify(RA[0]));
  // شيت التجهيز: صف عناوين عربي ثم صف أكواد
  const prep = [PM.SITE_COLS.map((c) => c[1]), PM.SITE_CODES, PM.SITE_COLS.map((c) => (c[2] === 'nid' ? ('290' + '01011234567') : c[2] === 'name' ? 'س' : ''))]; const LP = PM.detectLayout(prep);
  ok(LP.kind === 'codes' && LP.hdr === 1 && PM.rowsFrom(prep, LP).length === 1, 'شيت التجهيز (العناوين فوق الأكواد)');
  // الواجهة: نفس الجدول بالظبط في index_web.html (TXP_SC_)
  const H = fs.readFileSync(url.fileURLToPath(new URL('../../index_web.html', import.meta.url)), 'utf8'), m = /var TXP_SC_ = (\[[\s\S]*?\]\]);/.exec(H);
  ok(m && JSON.stringify(JSON.parse(m[1])) === JSON.stringify(PM.SITE_COLS), 'الواجهة (TXP_SC_) = pay_map.mjs (SITE_COLS)');
  // (967) قاموس الأكواد من القالب الرسمي 2026 · القايمة الافتراضية لنوع الصرفية · الأجر التأميني مش محسوب
  const g = (rx) => { const x = rx.exec(H); return x ? JSON.parse(x[1]) : null; };
  ok(JSON.stringify(g(/var TXP_SC_CODES_ = (\{[^\n]*\});/)) === JSON.stringify(PM.SITE_CODE_DICT) && JSON.stringify(g(/var TXP_SC_DISB0_ = (\[[^\n]*?\]);/)) === JSON.stringify(PM.DISB_DEFAULT) && JSON.stringify(g(/var TXP_SC_TPLX_ = (\[[^\n]*?\]\]);/)) === JSON.stringify(PM.TPL_EXTRA), 'الواجهة = pay_map.mjs (قاموس الأكواد · نوع الصرفية · أعمدة القالب الزيادة)');
  ok(Object.keys(PM.SITE_CODE_DICT).every((c) => PM.SITE_CODES.includes(c) && ['c2'].includes(PM.SITE_COLS.find((x) => x[0] === c)[3])) && PM.SITE_CODE_DICT.EI020.length === 5 && PM.SITE_CODE_DICT.EI070.length === 28 && PM.SITE_CODE_DICT.EI060.length === 8, 'الأعمدة المكوّدة كلها خانتين (EI020 ×5 · EI060 ×8 · EI070 01–28 · EI035 · EI115 · EI120)');
  ok(PM.codeOk('EI020', '1') && PM.codeOk('EI020', 5) && !PM.codeOk('EI020', '06') && PM.codeOk('EI070', 21) && !PM.codeOk('EI070', '29') && !PM.codeOk('EI115', '03') && PM.codeOk('EI115', '') && PM.codeOk('EI010', 'x'), 'codeOk (1 ⇒ 01 · خارج القايمة ⇒ غلط · الفاضي مقبول)');
  ok(PM.DISB_DEFAULT.length === 5 && PM.DISB_DEFAULT[0] === 'صرفية أساسية' && PM.SITE_KEY.ei120[3] === 'c2' && PM.siteCsv([{ name: 'x', ei120: 2 }]).split('\r\n')[1].split(',')[24] === '02', 'نوع الصرفية (5) · عدد الزوجات بيطلع 02 في الملف');
  ok(!/'EI110'/.test(/var TXP_SC_CALC_ = (\[[^\n]*?\]);/.exec(H)[1]) && /'ei110'/.test(/var TXP_SC_CORE_ = (\[[^\n]*?\]);/.exec(H)[1]), 'الأجر التأميني EI110 بيتكتب يدوي (مش في المحسوبة · ظاهر في الجدول)');
}
{ // (V4.971) EI120: الصفر من الشيت ⇒ فاضي · 1.00 ⇒ 01 · القيمة الغلط بتفضل ظاهرة — في pay_map والواجهة
  const fs = await import('node:fs'), url = await import('node:url');
  const H = fs.readFileSync(url.fileURLToPath(new URL('../../index_web.html', import.meta.url)), 'utf8'), grab = (n) => { const a = H.indexOf('function ' + n + '('); let i = H.indexOf('{', a), d = 0; for (; i < H.length; i++) { if (H[i] === '{') d++; else if (H[i] === '}' && --d === 0) break; } return H.slice(a, i + 1); };
  const ui = new Function('localStorage', grab('txpSiteNum_') + grab('txpSiteVal_') + grab('txpWives_') + ';return txpWives_;'), on = ui({ getItem: () => null }), off = ui({ getItem: () => '1' });
  const cs = [['0.00', ''], ['0', ''], ['00', ''], ['', ''], ['1.00', '01'], ['02', '02'], ['4', '04'], ['5', '05'], ['1.5', '1.5'], ['x', 'x']];
  ok(cs.every(([a, b]) => PM.wivesVal(a) === b && on(a) === b) && off('0.00') === '0.00', 'عدد الزوجات ' + JSON.stringify(cs.map(([a]) => [a, PM.wivesVal(a), on(a)])));
  const aoa = [['EI010', 'EI015', 'EI025', 'EI120', 'EI115', 'EI130'], ['1', 'أ', '', '0.00', '02', '30.00'], ['2', 'ب', '', 0, '02', 30], ['3', 'ج', '', '1.00', '02', 30]], R = PM.rowsFrom(aoa, PM.detectLayout(aoa));
  ok(R.length === 3 && !('ei120' in R[0]) && !('ei120' in R[1]) && R[2].ei120 === '01' && R[0].ei115 === '02', 'الاستيراد ' + JSON.stringify(R));
}
console.log(fails ? `FAIL ${fails}/${n}` : `ALL OK (${n})`); process.exit(fails ? 1 : 0);
