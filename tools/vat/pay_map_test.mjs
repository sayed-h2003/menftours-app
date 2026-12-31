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
{ // (904) «عرض الرسائل»: التجميع من غير المسلسل · المعروف عادي · المجهول والمقصوص بتأكيد المدير لنفس الأنواع · الخطأ يوقف دايماً
  const W = (i, t = 'برجاء العلم بأنه يستوجب إبلاغ الهيئة القومية للتأمين الاجتماعي للمسلسل: ', ty = 'W') => ({ MESSAGETEXT: t + i, MESSAGETYPE: ty }), J = (list, o = {}) => PM.judgeMsgs({ kind: 'pay', list, ...o }), U = 'الحد الأدنى للأجر غير محقق للمسلسل: ';
  let j = J([W(213), W(7), W(300)], { shown: 3 }); ok(j.ok && j.groups.length === 1 && j.groups[0].n === 3 && j.groups[0].s.join() === '213,7,300' && j.groups[0].known && !/213/.test(j.groups[0].t) && !j.cut, 'رسالة التأمينات ' + JSON.stringify(j));
  j = J([W(1), W(2, U), W(9, U)]); const k = j.need[0]; ok(!j.ok && j.why === 'warn' && j.need.length === 1 && J([W(1), W(2, U), W(9, U)], { ack: [k] }).ok && !J([W(1), W(2, U), W(3, 'تحذير جديد ')], { ack: [k] }).ok, 'المجهول ' + JSON.stringify(j));
  ok(PM.judgeMsgs({ kind: 'vat', list: [W(1)] }).why === 'warn', 'ق.م: مفيش أنواع معروفة لسه ⇒ كله بتأكيد'); ok(J([W(1, undefined, 'E')], { ack: [PM.groupMsgs([W(1, undefined, 'E')])[0].k] }).why === 'errors' && J([W(1, undefined, '')]).why === 'errors' && J([W(1, undefined, 'A')]).why === 'errors', 'خطأ أو نوع مجهول ⇒ وقف حتى مع تأكيد');
  const H = Array.from({ length: 100 }, (_, i) => W(i + 1)); j = J(H); ok(!j.ok && j.cut && j.need.join() === 'cut' && J(H, { ack: ['cut'] }).ok && J(H.slice(1)).ok && !J(H.slice(1), { shown: 100 }).ok, '100 بالظبط ⇒ مقصوصة');
  ok(J(null).why === 'unreadable' && J([]).ok && J([]).n === 0, 'ما اتقرتش ≠ فاضية'); ok(PM.groupMsgs([W(1, U), W(1, U, 'I')]).length === 2 && PM.groupMsgs([{ MESSAGETEXT: 'مبلغ 1500 غير صحيح', MESSAGETYPE: 'W' }])[0].t.includes('1500'), 'الشدة جزء من النوع · المبالغ مش بتتشال');
  const F = { main: { A_1: 10, A_2: 0 }, s: { rows: 1, inv: 1, net: 5, tax: 1 }, p: { rows: 0, inv: 0, net: 0, tax: 0 } }, bad = (m, st = F) => PM.vatSubmitCompare(F, m, st).filter((x) => !x.ok).map((x) => x.k).join(); ok(bad({ A_1: 10 }) === '' && bad({ A_1: 11 }) === 'A_1' && bad({ A_1: 10, A_9: 3 }) === 'A_9' && bad({ A_1: 10, A_162_SIG_NAM: 3 }) === '' && bad({ A_1: 10 }, { ...F, s: { ...F.s, rows: 2 } }) === 's.rows' && PM.vatSubmitCompare({}, {}, F).some((x) => !x.ok), 'أرقام ق.م في الاتجاهين');
  // (مراجعة 2) صف صف + جسم طلب التقديم
  { const id = (i) => '290' + '0101123456' + i, O = [1, 2, 3].map((i) => ({ name: 'موظف وهمي ' + i, nid: id(i), basic: 1000 * i })), M = { nid: 'EI025', name: 'EI015', basic: 'DTE160', ei026: 'EI026' }, row = (o) => ({ EI025: o.nid, EI015: o.name, DTE160: String(o.basic), EI026: '' }), L = O.map(row), rd = (r) => { const d = PM.rowDiff(O, r, M); return d.n + ':' + d.bad.join(); };
    ok(rd(L) === '0:' && rd([L[2], L[0], L[1]]) === '0:', 'صف صف: نفس الموظفين بأي ترتيب ' + rd(L)); ok(rd([{ ...L[0], DTE160: '2000' }, { ...L[1], DTE160: '1000' }, L[2]]) === '2:1,2' && rd([L[0], L[1], { ...L[2], EI025: id(4) }]) !== '0:' && rd([L[0], L[1], L[1]]) !== '0:' && rd(L.slice(1)) !== '0:' && rd([...L, L[0]]) !== '0:' && rd([]) === '3:1,2,3' && PM.rowDiff(O, L.map(() => ({ X: 1 })), {}).n > 0, 'صف صف: أي فرق بيتمسك'); ok(!JSON.stringify(PM.rowDiff(O, L.slice(1), M)).includes(id(1)), 'صف صف: مفيش أرقام قومية في النتيجة');
    const fd = (form, tab, o) => ({ FormID: form, TableForm: tab, Data: Object.entries(o).map(([FieldName, FieldValue]) => ({ FieldName, FieldValue })) }), B = (a, ref = G1) => PM.vatBodyDiff({ figs: F, rin: '290033111', ref, stat: (r) => (r.length ? { rows: 1, inv: 1, net: 5, tax: 1 } : { rows: 0, inv: 0, net: 0, tax: 0 }) }, a), mn = { A_1: '10.00', A_2: '0', A_004_TAX_REGNUM: '290-033-111' }, S1 = fd('ZVTF1_SALES', 'ZVTF1_SALES', { A: '1' }), G1 = JSON.stringify([fd('VTF3', '', mn), S1]);
    ok(B(G1) === '', 'ق.م: الجسم مطابق ' + B(G1)); ok(B('{oops') === 'unreadable' && B('[]') === 'unreadable' && B(undefined) === 'unreadable' && B(JSON.stringify([S1])) === 'main' && B(JSON.stringify([fd('VTF3', '', { ...mn, A_004_TAX_REGNUM: '111222333' }), S1])) === 'rin' && B(JSON.stringify([fd('VTF3', '', { A_1: '10' }), S1])) === '' && /^figs:A_1/.test(B(JSON.stringify([fd('VTF3', '', { ...mn, A_1: '11' }), S1]))) && /^figs:s\.rows/.test(B(JSON.stringify([fd('VTF3', '', mn)]))), 'ق.م: أي فرق أو خانة مش مقروءة ⇒ سبب');
    const T0 = (o) => fd('VTF3', 'VTF3T_FORM10_VAT', o), J = (...x) => JSON.stringify([fd('VTF3', '', mn), S1, ...x]), rf = J(T0({ B_1: '5.0', B_2: '0' }), T0({ B_1: '7' }));   // (V4.995) كل قيمة في الجداول
    ok(B(G1, null) === 'noref' && B(G1, '[]') === 'noref' && B(J(T0({ B_1: '7' }), T0({ B_1: '5' })), rf) === '' && B(J(T0({ B_1: '5' }), T0({ B_1: '8' })), rf) === 'vals:B_1' && B(J(T0({ B_1: '5' })), rf) === 'vals:B_1' && B(J(T0({ B_1: '5', B_2: '1' }), T0({ B_1: '7' })), rf) === 'vals:B_2' && B(G1, rf) === 'vals:B_1' && B(rf, G1) === 'vals:B_1', 'ق.م: قيمة مختلفة/زيادة/ناقصة في أي جدول ⇒ اسم الخانة'); }
  // (الإغلاق) فاضي عندنا ومليان على الموقع + جدول مش معروف
  { const n1 = '290' + '01011234561', O = [{ nid: n1, name: 'موظف وهمي', basic: 1000 }], R = (x, e) => { const d = PM.rowDiff(O, [{ EI025: n1, EI015: 'موظف وهمي', DTE160: '1000.00', ...x }], {}, e); return d.n + ':' + d.unk.join(); }, C = PM.SITE_CODES.filter((c) => !['EI025', 'EI015', 'DTE160'].includes(c));
    ok(PM.SITE_CALC.every((c) => R({ [c]: '5' }) === '0:') && C.filter((c) => !PM.SITE_CALC.includes(c)).every((c) => R({ [c]: '5' }) === '1:' + c) && C.every((c) => R({ [c]: '0.00 ' }) === '0:' && R({ [c]: '00000000' }) === '0:'), 'كل أعمدة القالب: المحسوبة بس تعدّي، والباقي بيقف باسمه'); ok(R({ EI110: '2000.00' }) === '1:EI110' && !PM.SITE_CALC.includes('EI110'), 'الأجر التأميني يدوي: مليان على الموقع وفاضي عندنا ⇒ وقف باسمه'); ok(['DTE105', 'DAE445', 'EI027', 'TC999'].every((c) => R({ [c]: '5' }) === '1:' + c) && R({ FOO: '5' }) === '0:' && R({ FOO: '5' }, ['FOO']) === '1:FOO' && R({ FOO: '5' }, true) === '1:FOO' && R({ 'A<b>x': '5' }, true) === '1:Abx', 'عمود برّه القالب ⇒ وقف باسمه');
    const it = (FormID, TableForm, o) => ({ FormID, TableForm, Data: Object.entries(o).map(([FieldName, FieldValue]) => ({ FieldName, FieldValue })) }), M = it('U001', '', { A_004_TAX_REGNUM: '290033111', A_EMP_TOT: '1', A_TOT_PAID_SALARY: '1000', A_EMP_TAXES_DUE: '5' }), W = (x) => it('U001_DETAIL', 'X', { EI025: n1, EI015: 'موظف وهمي', DTE160: '1000', END705: '900', ...x }), B = (a, table = 'U001_DETAIL') => PM.payBodyDiff({ figs: { n: 1, basic: 1000, tax: 5 }, rin: '290033111', emps: O, map: {}, table }, JSON.stringify(a));
    ok(B([M, W()]) === '' && B([M, W({ NAD640: '7' })]) === 'emp:1:NAD640' && B([M, W({ NEWF: '7' })]) === 'emp:1:NEWF' && B([M, W(), it('U001_BANK', 'Y', { A: '1' })]) === 'table:U001_BANK_Y' && B([M, W(), it('U001', 'Y', { A: '1' })]) === 'table:U001_Y' && B([M, W()], '') === 'table:U001_DETAIL_X' && B([M]) === 'rows:0', 'جسم المرتبات: جدول أو عمود مش معروف ⇒ الاسم ' + B([M, W()]));
    { const st = (r) => ({ rows: r.length, inv: r.length, net: 0, tax: 0 }), z = { rows: 0, inv: 0, net: 0, tax: 0 }, mm = it('VTF3', '', { A_1: '0' }), E = (id) => it(id, 'X', {}), go = (L, s0 = z) => PM.vatBodyDiff({ figs: { main: {}, s: s0, p: z }, rin: '290033111', stat: st, ref: JSON.stringify([mm]) }, JSON.stringify([mm, ...L]));   // (307) صف من غير خانات
      ok(go([E('ZVTF1_SALES'), E('ZVTF1_PURCHASES')]) === '', 'صفري: صف واحد من غير خانات لكل شيت ⇒ صفر صفوف');
      ok(/s\.rows/.test(go([E('ZVTF1_SALES'), E('ZVTF1_SALES')])) && /s\.rows/.test(go([it('ZVTF1_SALES', 'X', { INVNUM: '' })])) && /s\.rows/.test(go([it('ZVTF1_SALES', 'X', { NET_AMM: '5' })])), 'صفري: صفين، أو أي خانة ولو فاضية ⇒ منع');
      ok(/s\.rows/.test(go([E('ZVTF1_SALES')], { rows: 2, inv: 2, net: 0, tax: 0 })) && go([E('ZVTF1_SALES')], { rows: 1, inv: 1, net: 0, tax: 0 }) === '', 'فيه صفوف مؤكَّدة ⇒ الحساب زي الأول'); }
    ok(PM.vatBodyDiff({ figs: {}, rin: '290033111', stat: () => null }, JSON.stringify([it('VTF3', '', { A_004_TAX_REGNUM: '290033111' }), it('ZNEW', '', { A: '1' })])) === 'table:ZNEW', 'ق.م: جدول مش معروف ⇒ الاسم');
    const jm = (n, o) => PM.judgeMsgs({ kind: 'pay', list: Array.from({ length: n }, (_, i) => ({ MESSAGETEXT: PM.MSG_KNOWN.pay[0].replace('#', String(i + 1)), MESSAGETYPE: 'W' })), ...o }); ok(jm(130, { shown: 130 }).ok && jm(130, { shown: 120 }).cut && jm(130, { shown: 131 }).cut && jm(130, { shown: 130, partial: true }).cut && jm(5, { partial: true }).need.join() === 'cut' && !jm(5).cut, 'العدّاد لازم يساوي العدد'); }
}
console.log(fails ? `FAIL ${fails}/${n}` : `ALL OK (${n})`); process.exit(fails ? 1 : 0);
