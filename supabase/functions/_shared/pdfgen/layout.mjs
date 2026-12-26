// (V4.962) محرّك تخطيط المستند بالكود (بلا HTML): صفحات A4 (طولي/عرضي) أو صفحة واحدة طويلة للصورة · نص ملفوف · جداول بخلايا ملفوفة
//   ورأس مكرّر على كل صفحة وكسر صفحات · رأس/تذييل مع «صفحة X من Y». الناتج قائمة عمليات لكل صفحة (نقاط، الأصل أعلى اليسار)
//   تُرسم بـ pdf.mjs (PDF) أو raster.mjs (PNG) بنفس القياسات.
import { shapeLine, wrap, fit, faces } from './text.mjs';

export const A4 = { w: 595.28, h: 841.89 };
export const hex = (h) => { const m = /^#?([0-9a-f]{6})$/i.exec(String(h || '').trim()); if (!m) return [0, 0, 0]; const n = parseInt(m[1], 16); return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]; };
const LH = 1.45;   // ارتفاع السطر نسبةً للحجم

export class Doc {
  /** o: {orient:'portrait'|'landscape', margin:{t,r,b,l}, rtl:true, single:false (صفحة واحدة طويلة), footer:(doc,page,n,total)=>void, header:(doc,page,n)=>void, headerH} */
  constructor(o = {}) {
    const land = o.orient === 'landscape'; this.W = land ? A4.h : A4.w; this.H = o.single ? Infinity : (land ? A4.w : A4.h);
    this.m = Object.assign({ t: 28, r: 24, b: 30, l: 24 }, o.margin || {}); this.rtl = o.rtl !== false; this.single = !!o.single;
    this.footer = o.footer || null; this.header = o.header || null; this.headerH = o.headerH || 0;
    this.pages = []; this.page = null; this.y = 0; this.newPage();
  }
  get x0() { return this.m.l; } get x1() { return this.W - this.m.r; } get cw() { return this.W - this.m.l - this.m.r; }
  get bottom() { return this.H - this.m.b; } get room() { return this.bottom - this.y; }
  newPage() { this.page = { ops: [], h: 0 }; this.pages.push(this.page); this.y = this.m.t; if (this.header) { this.header(this, this.page, this.pages.length); this.y = this.m.t + this.headerH; } }
  /** يضمن مساحة h وإلا صفحة جديدة (في الصفحة الطويلة: بلا كسر أبداً) */
  ensure(h) { if (!this.single && this.y + h > this.bottom && this.y > this.m.t + this.headerH + 0.1) this.newPage(); }
  gap(h) { this.y += h; }
  // ── بدائيات ──
  rect(x, y, w, h, fill, stroke, lw) { this.page.ops.push({ t: 'rect', x, y, w, h, fill: fill || null, stroke: stroke || null, lw: lw || 0.5 }); this._touch(y + h); }
  hline(x, y, w, color, lw) { this.page.ops.push({ t: 'rect', x, y: y - (lw || 0.5) / 2, w, h: lw || 0.5, fill: color, stroke: null, lw: 0 }); this._touch(y); }
  _touch(yb) { if (yb > this.page.h) this.page.h = yb; }
  /** يرسم سطراً واحداً مشكَّلاً عند خط أساس y. align: right|left|center ضمن [x, x+w] */
  line(text, x, y, w, s = {}) {
    const size = s.size || 10, sh = shapeLine(text, size, !!s.bold, s.rtl === undefined ? this.rtl : !!s.rtl), al = s.align || (this.rtl ? 'right' : 'left');
    let px = al === 'right' ? x + w - sh.w : al === 'center' ? x + (w - sh.w) / 2 : x;
    this.page.ops.push({ t: 'text', x: px, y, size, color: s.color || [0.06, 0.09, 0.16], parts: sh.parts }); this._touch(y + size * 0.3); return sh.w;
  }
  /** نص ملفوف داخل صندوق عرضه w ابتداءً من yTop؛ يرجع الارتفاع. maxLines اختياري */
  textBox(text, x, yTop, w, s = {}) {
    const size = s.size || 10, lh = size * (s.lh || LH), iw = Math.max(4, w - (s.pad || 0) * 2); let lines = wrap(text, size, !!s.bold, iw);
    // أسطر زائدة ⇒ قصّ بالقياس الفعلي مع … (السطر الأخير يُقاس كاملاً فلا يفيض)
    if (s.maxLines && lines.length > s.maxLines) { lines = lines.slice(0, s.maxLines); lines[lines.length - 1] = fit(lines[lines.length - 1], size, !!s.bold, iw, true); }
    lines.forEach((ln, i) => this.line(ln, x + (s.pad || 0), yTop + i * lh + this.baseline(s), iw, s));
    return lines.length * lh;
  }
  /** إزاحة خط الأساس للسطر الأول عن أعلى الصندوق في textBox (نفس الحساب) */
  baseline(s = {}) { const size = s.size || 10, lh = size * (s.lh || LH); return (lh - size) / 2 + size * faces()[s.bold ? 'b' : 'r'].ascent * 0.88; }
  measure(text, w, s = {}) { const size = s.size || 10; let n = wrap(text, size, !!s.bold, Math.max(4, w - (s.pad || 0) * 2)).length; if (s.maxLines) n = Math.min(n, s.maxLines); return n * size * (s.lh || LH); }
  /** فقرة في التدفق (بعرض المحتوى أو w) */
  para(text, s = {}) { const w = s.w || this.cw, x = s.x !== undefined ? s.x : (this.rtl ? this.x1 - w : this.x0); const h = this.measure(text, w, s); this.ensure(h); this.textBox(text, x, this.y, w, s); this.y += h + (s.after || 0); return h; }
  /** صف «تسمية: قيمة» بعدة خانات على سطر واحد موزّعة space-between (كرأس كشف الحساب)؛ لو ضاقت المساحة تُقصّ القيم الطويلة بـ… */
  kvRow(items, s = {}) {
    const size = s.size || 10, h = size * LH, gap = 10; this.ensure(h);
    const parts = items.map((it) => { const lbl = it.label ? shapeLine(it.label, size, !!s.bold, this.rtl).w : 0; const val = shapeLine(String(it.value ?? ''), size, !!s.bold, this.rtl).w; return { it, lbl, val, w: lbl + val }; });
    let total = parts.reduce((a, p) => a + p.w, 0) + gap * (parts.length - 1);
    if (total > this.cw) { const over = total - this.cw; const big = parts.slice().sort((a, b) => b.val - a.val)[0]; big.val = Math.max(30, big.val - over); big.w = big.lbl + big.val; total = parts.reduce((a, p) => a + p.w, 0) + gap * (parts.length - 1); }
    const space = parts.length > 1 ? Math.max(gap, (this.cw - parts.reduce((a, p) => a + p.w, 0)) / (parts.length - 1)) : 0;
    let x = this.rtl ? this.x1 : this.x0; const y = this.y + size;
    // القيمة تُرسم سطراً واحداً بالقياس نفسه اللي اتحسب بيه العرض (fit ما بيقصّش إلا لو ضاقت المساحة فعلاً)
    parts.forEach(({ it, lbl, val }) => {
      const st = { size, bold: s.bold, color: s.color }, vs = { size, bold: s.bold, color: it.color || s.valueColor || s.color }, v = fit(String(it.value ?? ''), size, !!s.bold, val);
      if (this.rtl) { if (it.label) this.line(it.label, x - lbl, y, lbl, st); this.line(v, x - lbl - val, y, val, Object.assign({ align: 'right' }, vs)); x -= lbl + val + space; }
      else { if (it.label) this.line(it.label, x, y, lbl, Object.assign({ align: 'left' }, st)); this.line(v, x + lbl, y, val, Object.assign({ align: 'left' }, vs)); x += lbl + val + space; }
    });
    this.y += h + (s.after || 0);
  }
  /** جدول: cols [{w: نسبة أو نقاط, h: عنوان, align}] · rows: [[نص|{text,bold,color,fill,align,colSpan}]] · s: {size, headFill, headColor, border, zebra, pad, rowStyle(rowIdx)=>{fill,color,bold}} */
  table(cols, rows, s = {}) {
    const size = s.size || 9, pad = s.pad === undefined ? 3 : s.pad, border = s.border === null ? null : (s.border || [0.86, 0.89, 0.92]), tw = s.w || this.cw;
    const sum = cols.reduce((a, c) => a + (c.w || 1), 0), ws = cols.map((c) => (c.w || 1) / sum * tw), xs = []; let acc = this.rtl ? this.x1 : this.x0;
    for (let i = 0; i < cols.length; i++) { if (this.rtl) { acc -= ws[i]; xs.push(acc); } else { xs.push(acc); acc += ws[i]; } }
    const cell = (c) => (c && typeof c === 'object' ? c : { text: c });
    const spanW = (i, span) => { let w = 0; for (let k = i; k < Math.min(cols.length, i + span); k++) w += ws[k]; return w; };
    const spanX = (i, span) => this.rtl ? xs[Math.min(cols.length, i + span) - 1] : xs[i];
    // سقف ارتفاع الصف = مساحة صفحة فارغة (بعد الرأس المكرّر) ⇒ أي خلية أطول تُقصّ بـ… بدل ما يضيع نصّها تحت الصفحة
    const headH = cols.some((c) => c.h !== undefined) ? (s.headSize || size) * LH + pad * 2 : 0;
    const maxRowH = this.single ? Infinity : this.H - this.m.t - this.m.b - this.headerH - headH - pad - 1;
    const linesCap = (sz, ml) => { const cap = Math.max(1, Math.floor((maxRowH - pad) / (sz * LH))); return ml ? Math.min(ml, cap) : cap; };
    const drawRow = (cells, st) => {
      const hs = []; let ci = 0; const items = [];
      for (let i = 0; i < cells.length && ci < cols.length; i++) { const c = cell(cells[i]), span = c.colSpan || 1, w = spanW(ci, span), x = spanX(ci, span), bold = c.bold ?? st.bold, sz = c.size || st.size || size, ml = linesCap(sz, c.maxLines || s.maxLines);
        const h = this.measure(String(c.text ?? ''), w, { size: sz, bold, pad, maxLines: ml }); hs.push(h); items.push({ c, x, w, span, bold, sz, ci, ml, th: h }); ci += span; }
      const rh = Math.max(size * LH + pad * 2 * 0.6, ...hs) + pad * 2 * 0.5; return { rh, items };
    };
    const paint = (r, st) => {
      const y = this.y; r.items.forEach(({ c, x, w, bold, sz, ci, ml, th }) => { const fill = c.fill || st.fill; if (fill) this.rect(x, y, w, r.rh, fill, null); if (border) this.rect(x, y, w, r.rh, null, border, 0.5);
        this.textBox(String(c.text ?? ''), x, y + (r.rh - th) / 2, w, { size: sz, bold, pad, color: c.color || st.color, align: c.align || st.align || cols[ci].align || 'center', maxLines: ml, rtl: c.rtl }); });
      this.y += r.rh;
    };
    const head = cols.some((c) => c.h !== undefined) ? drawRow(cols.map((c) => ({ text: c.h || '', align: c.align })), { fill: s.headFill || [0.12, 0.23, 0.54], color: s.headColor || [1, 1, 1], bold: true, size: s.headSize || size }) : null;
    const headSt = { fill: s.headFill || [0.12, 0.23, 0.54], color: s.headColor || [1, 1, 1], bold: true, size: s.headSize || size };
    let first = true;
    const startBlock = () => { if (head) paint(head, headSt); };
    if (head) { this.ensure(head.rh + size * LH * 2); startBlock(); }
    rows.forEach((row, ri) => {
      const st = Object.assign({ fill: s.zebra && ri % 2 ? s.zebra : null, color: s.color || [0.1, 0.12, 0.16], bold: false }, s.rowStyle ? s.rowStyle(ri, row) || {} : {});
      const r = drawRow(row, st);
      if (!this.single && this.y + r.rh > this.bottom && !(first && this.y <= this.m.t + this.headerH + (head ? head.rh : 0) + 0.1)) { this.newPage(); startBlock(); }
      paint(r, st); first = false;
    });
  }
  /** بعد اكتمال المحتوى: التذييل على كل صفحة (مع العدد الكلي) وقصّ الصفحة الطويلة على ارتفاع محتواها */
  finish() {
    const n = this.pages.length, hs = this.pages.map((p) => this.single ? Math.max(this.m.t + 40, (this.y > p.h ? this.y : p.h) + this.m.b + (this.footer ? 16 : 0)) : this.H);
    this.pages.forEach((p, i) => { this.page = p; if (this.footer) this.footer(this, p, i + 1, n, hs[i]); });
    return this.pages.map((p, i) => ({ ops: p.ops, w: this.W, h: hs[i] }));
  }
}
