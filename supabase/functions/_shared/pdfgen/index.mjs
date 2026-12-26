// (V4.962) مولّد مستندات البوتات بالكود داخل Supabase — بلا HTML ولا Chromium ولا أي خدمة خارجية.
//   render({type, data, png}, as) ⇒ {bytes, ct, pages, ms}. الأنواع: gl_stmt · hb_stmt · hb_arrivals · hb_confirm · flt_cmp (templates/).
//   PDF: نصّي حقيقي بخط Tajawal مقتطَع (pdf.mjs). PNG: مرسِّم بالكود (raster.mjs) — png:'first' صفحة أولى A4 · غير كده صفحة واحدة طويلة بكل المحتوى.
import { pagesToPdf } from './pdf.mjs';
import { pagesToPng } from './raster.mjs';
import * as glStmt from './templates/gl_stmt.mjs';
import * as hbStmt from './templates/hb_stmt.mjs';
import * as hbArrivals from './templates/hb_arrivals.mjs';
import * as hbConfirm from './templates/hb_confirm.mjs';
import * as fltCmp from './templates/flt_cmp.mjs';

export const TEMPLATES = { gl_stmt: glStmt, hb_stmt: hbStmt, hb_arrivals: hbArrivals, hb_confirm: hbConfirm, flt_cmp: fltCmp };
export const TYPES = Object.keys(TEMPLATES);
// سقوف الصورة: ≤ 4 م.بكسل (ذاكرة المرسِّم ~3 بايت/بكسل + مخزن PNG) · دقة ≥ 120 dpi عشان تتقري · الصفحة الطويلة ≤ 2400 نقطة
//   (≈ 3 صفحات A4 · 150 صف) — أطول من كده ⇒ ترجع صفحات A4 وتُرسم الأولى بس (cut:true) بدل صورة 72 dpi غير مقروءة أو OOM بلا استثناء.
export const MAX_PX = 4e6, MIN_DPI = 120, MAX_LONG_H = 2400, MAX_LONG_ROWS = 150;
// تقدير عدد الصفوف (rows/items ومجموع curs[].rows) ⇒ المستندات الكبيرة ما تتبنيش مرتين
const estRows = (d) => { if (!d || typeof d !== 'object') return 0; let n = 0; for (const k of ['rows', 'items']) if (Array.isArray(d[k])) n += d[k].length; if (Array.isArray(d.curs)) for (const c of d.curs) if (c && Array.isArray(c.rows)) n += c.rows.length; return n; };
export async function render(doc, as = 'pdf', o = {}) {
  const t0 = Date.now(), type = String(doc && doc.type || ''), T = TEMPLATES[type]; if (!T) throw new Error('pdfgen: نوع غير معروف ' + type);
  const png = as === 'png', single = png && doc.png !== 'first';
  let pages = single && estRows(doc.data) <= MAX_LONG_ROWS ? T.build(doc.data, { single: true }) : null, cut = false;
  if (single && pages && (pages[0].h > MAX_LONG_H || Math.sqrt(MAX_PX / (pages[0].w * pages[0].h)) * 72 < MIN_DPI)) pages = null;
  if (!pages) { pages = T.build(doc.data, { single: false }); cut = single && pages.length > 1; }
  const tLay = Date.now() - t0;
  if (!png) { const bytes = await pagesToPdf(pages, { title: String(doc.title || type) }); return { bytes, ct: 'application/pdf', pages: pages.length, ms: Date.now() - t0, tm: { layout: tLay, out: Date.now() - t0 - tLay } }; }
  let dpi = Math.min(300, Math.max(MIN_DPI, +(o.dpi || 200) || 200)); const pg = pages[0], px = (pg.w * dpi / 72) * (pg.h * dpi / 72);
  if (px > MAX_PX) dpi = Math.max(MIN_DPI, Math.floor(dpi * Math.sqrt(MAX_PX / px)));
  const bytes = pagesToPng(pages, { dpi, pageIndex: 0 });
  return { bytes, ct: 'image/png', pages: pages.length, cut, ms: Date.now() - t0, dpi, tm: { layout: tLay, out: Date.now() - t0 - tLay } };
}
