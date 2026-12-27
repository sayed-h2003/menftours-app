// (V4.984) اختبار pdf_text.mjs بملفات PDF حقيقية من Chromium (بيانات وهمية): سطر «عنوان: قيمة» · جدول أعمدة فيه موظفين · عربي مقلوب · صورة · تالف — والعينة المتخفية من غير أي اسم/رقم
//  الاستخدام: PW_MODULE=<playwright>/index.js PDFJS_MODULE=<pdfjs-dist>/legacy/build/pdf.mjs node tools/vat/pdf_text_test.mjs
import { createRequire } from 'node:module'; import { pathToFileURL } from 'node:url'; import * as X from './pdf_text.mjs';
const require = createRequire(import.meta.url); let fails = 0, n = 0; const ok = (c, l) => { n++; console.log((c ? '  ✔ ' : '  ✖ ') + l); if (!c) fails++; };
const NAME = 'سلطان عبدالجواد مرزوق', NID = '2900101' + '1234567', ADDR = 'زقاق البرتقال';
const emps = (k) => Array.from({ length: k }, (_, i) => `<tr><td>${i + 1}</td><td>${NAME}</td><td>${NID}</td><td>${3000 + i}.00</td><td>${100 + i}.50</td></tr>`).join('');
export const HTML = {
  lines: `<h2>نموذج 1 مرتبات</h2><p>اسم الممول: ${NAME}</p><p>العنوان: ${ADDR}</p><table>${[['إجمالي عدد العاملين', '14'], ['إجمالي المرتبات المدفوعة', '47,140.00'], ['التأمينات الاجتماعية', '10,576.00'], ['الضريبة المستحقة', '1,250.50']].map((r) => `<tr><td style="width:300px">${r[0]}</td><td>${r[1]}</td></tr>`).join('')}</table><table border=1><tr><th>مسلسل</th><th>اسم الموظف</th><th>الرقم القومي</th><th>إجمالي الاستحقاقات</th><th>الضريبة المحتسبة عن الفترة</th></tr>${emps(3)}</table>`,
  table: `<h2>إقرار المرتبات</h2><table border=1><tr><th>مسلسل</th><th>اسم الموظف</th><th>الرقم القومي</th><th style="width:140px">إجمالي الاستحقاقات</th><th style="width:140px">الضريبة المحتسبة عن الفترة</th></tr>${emps(3)}</table>`,
  clash: `<table><tr><td style="width:300px">الضريبة المستحقة</td><td>10.00</td></tr><tr><td>الضريبة المستحقة</td><td>20.00</td></tr></table>`,
  sane: `<table><tr><td style="width:300px">إجمالي المرتبات</td><td>100.00</td></tr><tr><td>الضريبة المستحقة</td><td>900.00</td></tr></table>`,
};
export async function makePdfs(chromium) { const b = await chromium.launch(), o = {}; try { const p = await b.newPage(); for (const [k, h] of Object.entries(HTML)) { await p.setContent('<html lang="ar" dir="rtl"><meta charset="utf-8"><body style="font:16px sans-serif">' + h + '</body></html>'); o[k] = await p.pdf({ format: 'A4' }); } await p.setContent('<div style="width:500px;height:300px;background:#fff">scan</div>'); const im = (await p.screenshot()).toString('base64'); await p.setContent('<img src="data:image/png;base64,' + im + '">'); o.image = await p.pdf({ format: 'A4' }); } finally { await b.close(); } return o; }
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { chromium } = require(process.env.PW_MODULE || 'playwright'); const F = await makePdfs(chromium), T = {}, P = {};
  for (const [k, b] of Object.entries(F)) { P[k] = await X.pdfLines(b); T[k] = X.pdfTotals(P[k]); if (process.env.VAT_DEBUG) console.log(k, JSON.stringify(T[k]), JSON.stringify(X.pdfSample(P[k])).slice(0, 900)); }
  const eq = (a, b) => Object.entries(b).every(([k, v]) => a[k] === v);
  ok(eq(T.lines, { n: 14, pay: 47140, ins: 10576, tax: 1250.5 }), 'عنوان: قيمة ⇒ العدد والمرتبات والتأمينات والضريبة (رغم وجود جدول موظفين) ' + JSON.stringify(T.lines));
  ok(/^(labels-not-found|amounts-not-found)$/.test(T.table.why) && T.table.pay === undefined, 'جدول موظفين من غير سطر إجمالي ⇒ ما بيخمّنش من صف موظف: ' + T.table.why);
  // ملف بيخزّن كل عنوان مقلوب (ترتيب مرئي) وبأشكال العرض FExx — والرقم خانة خانة في سطر
  const it = (x, y, s, w) => ({ x, y, w: w || s.length * 5, h: 10, s: X.nz(s) }), RV = [['إجمالي عدد العاملين', '14'], ['إجمالي المرتبات', '47,140.00'], ['الضريبة المستحقة', '1,250.50']].flatMap((q, i) => [it(400, 700 - i * 20, [...q[0]].reverse().join('')), ...(i ? [it(200, 700 - i * 20, q[1])] : [it(200, 700, '1', 5), it(205, 700, '4', 5)])]);
  const Rv = X.orient({ pages: 1, chars: 1, fields: [], lines: X.toLines(RV, 1) }), Tv = X.pdfTotals(Rv); ok(Rv.rev === true && eq(Tv, { n: 14, pay: 47140, tax: 1250.5 }), 'عربي مقلوب ⇒ اتعرف واتعدل ' + JSON.stringify([Rv.rev, Rv.voc, Tv]));
  ok(X.nz('\uFEBF\uFEAE\uFEF3\uFE92\uFE94') === X.nz('ضريبة'), 'أشكال العرض (FExx) بتتحول لحروف عادية');
  const Un = X.orient({ pages: 1, chars: 9, fields: [], lines: X.toLines([it(400, 700, 'خغثطظ زرذدخ')], 1) }); ok(X.pdfTotals(Un).why === 'unknown-words', 'خط رموزه مش مفهومة ⇒ unknown-words');
  ok(T.image.why === 'image-only', 'ملف صورة ⇒ image-only'); ok(T.clash.why === 'ambiguous:tax', 'قيمتين مختلفتين لنفس العنوان ⇒ ' + T.clash.why); ok(T.sane.why === 'sanity', 'ضريبة أكبر من المرتبات ⇒ sanity');
  ok((await X.pdfLines(Buffer.from('%PDF-1.4\nbroken'))).why === 'bad-pdf', 'ملف تالف ⇒ bad-pdf');
  const S = Object.fromEntries(Object.entries(P).map(([k, p]) => [k, X.pdfSample(p)])), txt = JSON.stringify(S);
  ok(!/\d{5,}/.test(JSON.stringify(Object.values(S).map((s) => s.lines.map((l) => l[2])))) && !NAME.split(' ').concat(ADDR.split(' ')).some((w) => txt.includes(w)) && !/\d/.test(S.lines.lines.map((l) => l[2]).join('')), 'العينة: ولا رقم ولا اسم ولا عنوان');
  ok(S.lines.emp_rows === 3 && S.lines.lines.some((l) => /المرتبات.*#/.test(l[2])), 'العينة: صفوف الموظفين عدد بس (3) + العناوين ظاهرة ' + JSON.stringify(S.lines.lines[1]));
  const env0 = X.pdfTotals({ fields: [['form1[0].A_EMP_TOT[0]', '14'], ['form1[0].A_TOT_PAID_SALARY[0]', '47,140.00'], ['A_EMP_TAXES_DUE', '٠'], ['A_002_NAME', NAME]], lines: [] }); ok(eq(env0, { n: 14, pay: 47140, tax: 0, how: 'field' }), 'خانات AcroForm بأسماء U001 ' + JSON.stringify(env0));
  console.log(fails ? '✖ pdf_text_test: ' + fails + '/' + n : '✔ pdf_text_test: ' + n); process.exit(fails ? 1 : 0);
}
