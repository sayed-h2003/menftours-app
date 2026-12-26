// (V4.962) كشف حساب بوت الحجوزات (= buildStatementHtml_ في HB_Code.gs): رأس بنّي بأربع خانات · رصيد أول المدة · حركات (المستبعد بلون تحذير) · إجماليات
//   data = st: {party, start, end, today, opening, rows:[{qaid, ref, dateDisp, note, debit, credit, balance, excluded}], totals:{debit, credit, balance}}
import { Doc, hex } from '../layout.mjs';
import { S, strip, footer } from './common.mjs';
const BROWN = hex('#7d5a2c'), INK = hex('#333333'), LINE = hex('#dddddd'), OPEN = hex('#faf8f3'), TOTAL = hex('#34495e'), EXCL = hex('#faf0da'), EXCLC = hex('#92620a');
export function build(st, o = {}) {
  st = st || {}; const title = 'كشف حساب ' + S(st.party);
  const doc = new Doc({ single: !!o.single, margin: { t: 28, r: 23, b: 34, l: 23 }, footer: footer(title) });
  doc.kvRow([{ label: 'اسم الحساب: ', value: S(st.party), color: BROWN }, { label: 'من: ', value: S(st.start) || '---', color: BROWN }, { label: 'إلى: ', value: S(st.end) || '---', color: BROWN }, { label: 'تاريخ الإصدار: ', value: S(st.today), color: BROWN }], { size: 9.5, bold: true, color: INK, after: 5 });
  doc.hline(doc.x0, doc.y, doc.cw, BROWN, 1.6); doc.gap(8);
  const rows = [[{ text: '', colSpan: 3, fill: OPEN }, { text: 'رصيد أول المدة', align: 'right', bold: true, fill: OPEN }, { text: '0', bold: true, fill: OPEN }, { text: '0', bold: true, fill: OPEN }, { text: S(st.opening), bold: true, fill: OPEN }]];
  (st.rows || []).forEach((r) => { const ex = !!r.excluded, c = ex ? { fill: EXCL, color: EXCLC } : {};
    rows.push([{ text: S(r.qaid), ...c }, { text: S(r.ref), ...c }, { text: S(r.dateDisp), ...c }, { text: strip(r.note), align: 'right', maxLines: 12, ...c }, { text: r.debit == null ? '' : S(r.debit), ...c }, { text: r.credit == null ? '' : S(r.credit), ...c }, { text: r.balance == null ? '' : S(r.balance), ...c }]); });
  if (st.totals) rows.push([{ text: '', colSpan: 3, fill: TOTAL }, { text: 'الإجماليات', bold: true, fill: TOTAL, color: [1, 1, 1], size: 10 }, { text: S(st.totals.debit), bold: true, fill: TOTAL, color: [1, 1, 1], size: 10 }, { text: S(st.totals.credit), bold: true, fill: TOTAL, color: [1, 1, 1], size: 10 }, { text: S(st.totals.balance), bold: true, fill: TOTAL, color: [1, 1, 1], size: 10 }]);
  doc.table([{ h: 'القيد', w: 0.9 }, { h: 'المرجع', w: 1.1 }, { h: 'التاريخ', w: 1 }, { h: 'تفاصيل البيان', w: 3.6, align: 'right' }, { h: 'مدين', w: 1 }, { h: 'دائن', w: 1 }, { h: 'الرصيد', w: 1.3 }], rows,
    { size: 8.4, headSize: 9, headFill: BROWN, border: LINE, pad: 2.8, color: INK });
  return doc.finish();
}
