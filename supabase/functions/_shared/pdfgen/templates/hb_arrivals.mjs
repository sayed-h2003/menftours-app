// (V4.962) كشف وصول عميل من بوت الحجوزات (= buildArrivalsClientHtml_ في HB_Code.gs): اسم الشركة · العنوان · 4 خانات · سطر الفلاتر · جدول 8 أعمدة · إجمالي · تذييل
//   data: {client, items:[{city, hotel, checkIn, checkOut, rooms, innerRef, status}], startDisp, endDisp, stamp}
import { Doc, hex } from '../layout.mjs';
import { S, cairoDate, footer } from './common.mjs';
const BROWN = hex('#7d5a2c'), INK = hex('#333333'), LINE = hex('#dddddd'), TOTAL = hex('#34495e'), GREY = hex('#6b6b6b');
export const CO = 'شركة منف للسياحة الدولية';
export function build(d, o = {}) {
  d = d || {}; const items = Array.isArray(d.items) ? d.items : [], stamp = S(d.stamp) || cairoDate(true), client = S(d.client), ttl = 'كشف وصول عميل: ' + client;
  const doc = new Doc({ single: !!o.single, margin: { t: 26, r: 23, b: 34, l: 23 }, footer: footer(CO + ' — ' + ttl + ' — صدر في ' + stamp) });
  doc.para(CO, { size: 13, bold: true, color: BROWN, align: 'center', after: 1 });
  doc.para(ttl, { size: 11.5, bold: true, color: INK, align: 'center', after: 5 });
  doc.kvRow([{ label: 'من: ', value: S(d.startDisp) || 'البداية', color: BROWN }, { label: 'إلى: ', value: S(d.endDisp) || 'آخر حجز', color: BROWN }, { label: 'عدد الحجوزات: ', value: String(items.length), color: BROWN }, { label: 'تاريخ الإصدار: ', value: stamp, color: BROWN }], { size: 9.2, bold: true, color: INK, after: 4 });
  doc.hline(doc.x0, doc.y, doc.cw, BROWN, 1.6); doc.gap(5);
  doc.para('الفلاتر المطبَّقة: العميل «' + client + '» · ' + (d.startDisp || d.endDisp ? 'الفترة ' + (S(d.startDisp) || 'البداية') + ' ← ' + (S(d.endDisp) || 'مفتوحة') : 'كل الفترات') + ' · ماعدا الملغي', { size: 8.5, color: GREY, after: 6 });
  let totalRooms = 0;
  const rows = items.map((b, i) => { totalRooms += +b.rooms || 0; return [String(i + 1), S(b.city), S(b.hotel) || 'بلا فندق', S(b.checkIn), S(b.checkOut), S(b.rooms), S(b.innerRef), S(b.status)]; });
  if (!rows.length) rows.push([{ text: 'لا توجد حجوزات في الفترة المحددة', colSpan: 8 }]);
  else rows.push([{ text: 'الإجمالي', colSpan: 5, bold: true, fill: TOTAL, color: [1, 1, 1] }, { text: String(totalRooms), bold: true, fill: TOTAL, color: [1, 1, 1] }, { text: items.length + ' حجزًا', colSpan: 2, bold: true, fill: TOTAL, color: [1, 1, 1] }]);
  doc.table([{ h: '#', w: 0.45 }, { h: 'المدينة', w: 1 }, { h: 'الفندق', w: 2.4 }, { h: 'الدخول', w: 1.1 }, { h: 'الخروج', w: 1.1 }, { h: 'الغرف', w: 0.7 }, { h: 'رقم الحجز', w: 1.3 }, { h: 'الحالة', w: 1.1 }], rows,
    { size: 8.6, headSize: 9.2, headFill: BROWN, border: LINE, pad: 2.8, color: INK });
  return doc.finish();
}
