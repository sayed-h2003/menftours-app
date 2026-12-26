// (V4.962) كشف حساب بوت الحسابات العامة (= _glBotStmtPdf_ في Accounts.gs): رأس بخط ذهبي · جدول لكل عملة · صف إجمالي/رصيد نهائي
//   data: {co, name, code, date, curs:[{label, rows:[{date, ref, desc, debit, credit, bal}], totDr, totCr, closing}]}
import { Doc, hex } from '../layout.mjs';
import { S, strip, cairoDate, footer } from './common.mjs';
const NAVY = hex('#1e3a8a'), GOLD = hex('#c8a24a'), INK = hex('#0f172a'), LINE = hex('#e2e8f0'), TOT = hex('#f1f5f9');
export function build(data, o = {}) {
  const d = data || {}, title = 'كشف حساب: ' + S(d.name);
  const doc = new Doc({ single: !!o.single, margin: { t: 26, r: 22, b: 30, l: 22 }, footer: footer(title + (d.co ? ' — ' + S(d.co) : '')) });
  if (d.co) doc.para(S(d.co), { size: 10.5, bold: true, color: INK, after: 1 });
  doc.para(title, { size: 15, bold: true, color: NAVY, after: 1 });
  doc.para('الكود ' + S(d.code) + ' · حتى ' + (S(d.date) || cairoDate()), { size: 9.5, color: INK, after: 4 });
  doc.hline(doc.x0, doc.y, doc.cw, GOLD, 2.2); doc.gap(8);
  const curs = Array.isArray(d.curs) && d.curs.length ? d.curs : [{ label: 'جنيه', rows: [], totDr: '', totCr: '', closing: '' }];
  curs.forEach((c, i) => {
    doc.ensure(60); if (i) doc.gap(8);
    doc.para('العملة: ' + S(c.label), { size: 11, bold: true, color: NAVY, after: 3 });
    const rows = (c.rows || []).map((r) => [S(r.date), S(r.ref), { text: strip(r.desc).slice(0, 110), align: 'right' }, S(r.debit), S(r.credit), S(r.bal)]);
    rows.push([{ text: 'الإجمالي / الرصيد النهائي', colSpan: 3, bold: true, fill: TOT }, { text: S(c.totDr), bold: true, fill: TOT }, { text: S(c.totCr), bold: true, fill: TOT }, { text: S(c.closing), bold: true, fill: TOT }]);
    doc.table([{ h: 'التاريخ', w: 1 }, { h: 'السند/القيد', w: 1.15 }, { h: 'البيان', w: 3.6, align: 'right' }, { h: 'مدين', w: 1 }, { h: 'دائن', w: 1 }, { h: 'الرصيد', w: 1.35 }], rows,
      { size: 8.6, headSize: 8.6, headFill: NAVY, border: LINE, pad: 2.6, color: INK });
  });
  return doc.finish();
}
