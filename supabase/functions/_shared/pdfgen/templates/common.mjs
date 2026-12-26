// (V4.962) مشتركات القوالب: تذييل «صفحة X من Y» + تاريخ القاهرة + أدوات نص
export const S = (v) => (v === null || v === undefined ? '' : String(v));
export const strip = (v) => S(v).replace(/<[^>]*>/g, '');
export const cairoDate = (withTime) => { const d = new Date(), p = (n) => String(n).padStart(2, '0'); const z = new Date(d.getTime() + 2 * 3600000); const s = p(z.getUTCDate()) + '/' + p(z.getUTCMonth() + 1) + '/' + z.getUTCFullYear(); return withTime ? s + ' ' + p(z.getUTCHours()) + ':' + p(z.getUTCMinutes()) : s; };
/** تذييل موحّد: يسار «صفحة n من N» · يمين عنوان المستند (رمادي صغير) */
export const footer = (title, color) => (doc, _p, n, total, h) => {
  const y = h - 12, c = color || [0.55, 0.58, 0.63];
  doc.line('صفحة ' + n + ' من ' + total, doc.x0, y, doc.cw, { size: 7.5, align: 'left', color: c, rtl: true });
  if (title) doc.line(title, doc.x0, y, doc.cw, { size: 7.5, align: 'right', color: c, maxLines: 1 });
};
