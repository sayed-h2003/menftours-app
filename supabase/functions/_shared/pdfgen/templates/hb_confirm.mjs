// (V4.962) خطاب تأكيد حجز فندقي من بوت الحجوزات (= buildConfirmationHtml_ في HB_Code.gs) — إنجليزي يسار⇐يمين مع أسماء عربية
//   data: {confirmType, dateStamp, to, attn, resNo, hotel, arrival, departure, guestName, rooms:[{qty,type,rate}], totalNet, optionDate, remarks, meal, manager, terms?}
import { Doc, hex } from '../layout.mjs';
import { S } from './common.mjs';
const GREEN = hex('#16332a'), INK = hex('#1a1a1a'), GREY = hex('#555555'), LINE = hex('#cccccc'), LBL = hex('#f5f5f5'), ROLE = hex('#7d8fa8');
const ROOM = { doubles: 'DBL', triples: 'TPL', quads: 'Quad', quints: 'C.Quad' };
export const TERMS = [
  '* We hope that we have covered all your request waiting for your reply by the option date otherwise the reservation will be released automatically without prior notice.',
  '* Above rates are net and non-commissionable quoted in Saudi Riyals',
  '- Check in after 16:00 hour and check out at 12:00 hour',
  '- Check in or check out amendment for individuals should be done 48 hours prior to guest check in',
  '- Check in or check out amendment for Group should be done 7 days prior to guest check in',
  '- For definite group, 10% of the total number of rooms can be reduced without any charge',
  '- In case of no-show for Group full amount will be charged',
  '- Triple or Quad occupancy will be through extra bed if standard room is not available',
  '- This reservation should be guaranteed by cash or voucher'];
export function build(d, o = {}) {
  d = d || {}; const typeLabel = d.confirmType === 'tentative' ? 'TENTATIVE CONFIRMATION' : 'DEFINITE CONFIRMATION';
  const doc = new Doc({ single: !!o.single, rtl: false, margin: { t: 40, r: 34, b: 40, l: 34 }, footer: (dc, _p, n, t, h) => { if (t > 1) dc.line('Page ' + n + ' of ' + t, dc.x0, h - 14, dc.cw, { size: 7.5, align: 'center', color: GREY, rtl: false }); } });
  const L = (txt, x, y, w, s) => doc.line(txt, x, y, w, Object.assign({ rtl: false, align: 'left', color: INK, size: 12.5 }, s || {}));
  // الرأس: العلامة يسار · شارة خضراء يمين
  const y0 = doc.y, bw = 170, bh = 44, bx = doc.x1 - bw;
  L('Menf International Tours', doc.x0, y0 + 18, doc.cw - bw - 10, { size: 19, bold: true, color: GREEN });
  doc.line('شركة منف للسياحة الدولية', doc.x0, y0 + 34, doc.cw - bw - 10, { size: 10.5, color: GREY, align: 'left', rtl: true });
  doc.rect(bx, y0, bw, bh, GREEN, null);
  L(typeLabel, bx, y0 + 19, bw, { size: 13, bold: true, color: [1, 1, 1], align: 'center' });
  L('R e s e r v a t i o n   C o n f i r m e d', bx, y0 + 34, bw, { size: 7.5, color: [0.86, 0.9, 0.88], align: 'center' });
  doc.y = y0 + bh + 10; doc.hline(doc.x0, doc.y, doc.cw, LINE, 0.8); doc.gap(8);
  // قيمة حقل: سطر واحد لو وسعت، وإلا خط أصغر، وإلا سطران بـ… — ما تفيضش عن عرضها أبداً (كانت doc.line بتتجاهل العرض وتخرج عن الصفحة)
  const val = (txt, x, w, ar) => { txt = S(txt); let st = null; for (const size of [12.5, 11, 9.5]) { st = { size, color: INK, align: 'left', rtl: !!ar, maxLines: 2, lh: 1.2 }; if (doc.measure(txt, w, st) <= size * 1.2 + 0.01) break; }
    const h = doc.measure(txt, w, st); return { h, draw: (yBase) => doc.textBox(txt, x, yBase - doc.baseline(st), w, st) }; };
  const info = (lbl, v, ar) => { const vv = val(v, doc.x0 + 62, doc.cw - 62, ar), rh = Math.max(17, vv.h + 3); doc.ensure(rh); L(lbl, doc.x0, doc.y + 11, 52, { bold: true }); L(':', doc.x0 + 52, doc.y + 11, 8); vv.draw(doc.y + 11); doc.y += rh; };
  info('Date', d.dateStamp); info('To', d.to, true); info('Attn.', d.attn, true); info('From', 'Menf International Tours');
  doc.gap(8); doc.para('Thank you for your interest on Menf International Tours', { size: 12.5, rtl: false, align: 'left', color: INK, after: 6 });
  doc.hline(doc.x0, doc.y, doc.cw, LINE, 0.8); doc.gap(8);
  const half = doc.cw / 2 - 12, two = (a, b) => { const lw = 100, prep = (it, x, w) => it ? Object.assign({ it, x }, val(it[1], x + lw + 8, w - lw - 8, !!it[2])) : null, A = prep(a, doc.x0, b ? half : doc.cw), B = prep(b, doc.x0 + half + 24, half);   // خانة وحيدة في الصف ⇒ عرض الصفحة كله
    const rh = Math.max(16, ...[A, B].filter(Boolean).map((v) => v.h + 2)); doc.ensure(rh);
    for (const v of [A, B]) { if (!v) continue; L(v.it[0], v.x, doc.y + 11, lw, { bold: true }); L(':', v.x + lw, doc.y + 11, 8); v.draw(doc.y + 11); } doc.y += rh; };
  two(['Res. NO', d.resNo], ['Hotel Name', d.hotel || '-', true]); two(['Arrival date', d.arrival], ['Departure date', d.departure]); two(['Guest Name', d.guestName, true], null);
  doc.gap(8);
  const rows = (d.rooms || []).map((r) => [S(r.qty), ROOM[r.type] || S(r.type), S(r.rate), S(d.meal)]); if (!rows.length) rows.push([{ text: '-', colSpan: 4 }]);
  doc.table([{ h: 'QTY', w: 1 }, { h: 'Room Type', w: 1.4 }, { h: 'Room Rate', w: 1.4 }, { h: 'Meal', w: 1.4 }], rows, { size: 11, headFill: GREEN, border: LINE, pad: 5, color: INK });
  doc.gap(10); doc.ensure(20);
  L('Total Net Value : ', doc.x0, doc.y + 12, 120, { bold: true }); L('SAR ' + S(d.totalNet), doc.x0 + 112, doc.y + 12, 200, { bold: true, size: 14.5, color: GREEN }); doc.y += 22;
  const box = (lbl, val, ar, bold) => { const h = Math.max(30, doc.measure(S(val), doc.cw - 118 - 24, { size: 12.5, bold: !!bold }) + 16); doc.ensure(h); doc.rect(doc.x0, doc.y, doc.cw, h, null, LINE, 0.8); doc.rect(doc.x0, doc.y, 118, h, LBL, LINE, 0.8); L(lbl, doc.x0 + 12, doc.y + 19, 100, { bold: true }); doc.textBox(S(val), doc.x0 + 130, doc.y + 8, doc.cw - 130 - 12, { size: 12.5, bold: !!bold, color: INK, align: 'left', rtl: !!ar }); doc.y += h + 8; };
  box('Option Date :', d.optionDate ? 'Please Send Payment by ' + S(d.optionDate) : '', false, true); box('Remarks', d.remarks, true, false);
  doc.gap(4);
  (Array.isArray(d.terms) && d.terms.length ? d.terms : TERMS).forEach((t) => doc.para(t, { size: 9.5, rtl: false, align: 'left', color: INK, lh: 1.6 }));
  doc.gap(26); doc.ensure(50);
  doc.para('Thanks and Best Regards', { size: 11, rtl: false, align: 'center', color: GREY, after: 4 });
  doc.para(S(d.manager) || 'Eman Mohamed', { size: 13, bold: true, rtl: false, align: 'center', color: INK, after: 1 });
  doc.para('Reservation Manager', { size: 10, rtl: false, align: 'center', color: ROLE });
  return doc.finish();
}
