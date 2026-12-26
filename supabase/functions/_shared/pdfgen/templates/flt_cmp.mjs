// (V4.962) تقرير مطابقة برنت الطيران من البوت الرئيسي (= _fltReportHtml_ في Code.gs): شريط كحلي · سطر الملخص · جدول ملوّن حسب الحالة
//   data: {trip, pnr, summary, rows:[{n, kind: ok|variant|fix|missing|extra, titleBad, print, exp, name, passport}]}
import { Doc, hex } from '../layout.mjs';
import { S, footer } from './common.mjs';
const NAVY = hex('#0f2557'), INK = hex('#111827'), LINE = hex('#cbd5e1'), PRE = hex('#f8fafc'), PREB = hex('#e2e8f0');
const K = { ok: ['✓ مطابق', '#dcfce7'], variant: ['✓ مقبول', '#ecfdf5'], fix: ['✎ يُعدّل', '#fef3c7'], missing: ['✗ ناقص بالبرنت', '#fee2e2'], extra: ['+ زائد بالبرنت', '#e0e7ff'] }, ORD = { fix: 0, missing: 1, extra: 2, variant: 3, ok: 4 };
export function build(d, o = {}) {
  d = d || {}; const title = 'مطابقة برنت الطيران — ' + S(d.trip) + (d.pnr ? ' — PNR ' + S(d.pnr) : '');
  const doc = new Doc({ single: !!o.single, margin: { t: 28, r: 28, b: 32, l: 28 }, footer: footer(title) });
  doc.ensure(30); doc.rect(doc.x0, doc.y, doc.cw, 28, NAVY, null); doc.line('✈ ' + title, doc.x0 + 12, doc.y + 19, doc.cw - 24, { size: 13.5, bold: true, color: [1, 1, 1] }); doc.y += 34;
  if (d.summary) { const h = doc.measure(S(d.summary), doc.cw - 12, { size: 9.5 }) + 10; doc.ensure(h); doc.rect(doc.x0, doc.y, doc.cw, h, PRE, PREB, 0.6); doc.textBox(S(d.summary), doc.x0 + 6, doc.y + 5, doc.cw - 12, { size: 9.5, color: INK }); doc.y += h + 8; }
  const rows = (Array.isArray(d.rows) ? d.rows.slice() : []).sort((a, b) => ((ORD[a.kind] ?? 9) - (ORD[b.kind] ?? 9)) || ((a.n ?? 999) - (b.n ?? 999)));
  const R = rows.map((r) => { const k = K[r.kind] || K.ok, fill = hex(k[1]); return [{ text: r.n == null ? '—' : String(r.n), fill }, { text: k[0] + (r.titleBad ? ' ⚠ اللقب' : ''), fill }, { text: S(r.print) || '—', fill, rtl: false, align: 'left' }, { text: S(r.exp) || '—', fill, bold: true, rtl: false, align: 'left' }, { text: S(r.name), fill }, { text: S(r.passport), fill, rtl: false, align: 'left' }]; });
  doc.table([{ h: '#', w: 0.5 }, { h: 'الحالة', w: 1.5 }, { h: 'بالبرنت', w: 2.6 }, { h: 'الصحيح', w: 2.6 }, { h: 'المعتمر', w: 2.2 }, { h: 'الجواز', w: 1.3 }], R, { size: 9, headSize: 9.5, headFill: NAVY, border: LINE, pad: 3, color: INK });
  return doc.finish();
}
