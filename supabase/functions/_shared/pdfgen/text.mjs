// (V4.962) نص عربي بلا HTML: تقسيم ثنائي الاتجاه (UAX#9 مبسّط) + تشكيل الحروف بمحرّك OpenType المدمج في fontkit (GSUB: init/medi/fina/liga)
//   وقلب الأقواس في المقاطع اليمينية. الناتج مقاطع مرتبة بصرياً (يسار ⇐ يمين) بمعرّفات الحروف وعرضها — نفس القياس للـPDF والصورة.
import { fontkit } from './deps.mjs';
import { TAJAWAL_REGULAR, TAJAWAL_BOLD } from './fonts.mjs';

const b64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const MIRROR = { '(': ')', ')': '(', '[': ']', ']': '[', '{': '}', '}': '{', '<': '>', '>': '<', '«': '»', '»': '«' };
const isR = (c) => (c >= 0x0590 && c <= 0x08ff) || (c >= 0xfb1d && c <= 0xfdff) || (c >= 0xfe70 && c <= 0xfeff);
const isEN = (c) => (c >= 0x30 && c <= 0x39) || (c >= 0x660 && c <= 0x669) || (c >= 0x6f0 && c <= 0x6f9);
const isL = (c) => !isR(c) && !isEN(c) && /\p{L}/u.test(String.fromCodePoint(c));
const NUM_SEP = /[.,:\/\-%٫٬]/;   // فواصل داخل الرقم: 12/05/2025 · 1,250.50 · 10:30 · 5%
const isET = (c) => c === 0x23 || c === 0x24 || c === 0x25 || c === 0xb0 || c === 0x66a || c === 0x2030 || (c >= 0xa2 && c <= 0xa5) || (c >= 0x20a0 && c <= 0x20cf) || c === 0xfdfc || c === 0x60b;   // UAX#9 ET: # $ % ° ٪ ‰ ¢£¤¥ عملات ﷼ ؋
const EPS = 0.01;   // تسامح قياس (نقاط): مجموع الكلمات قد يختلف عن قياس السطر كاملاً بأجزاء من ulp

/** وجه خط واحد (عادي/عريض) فوق fontkit مع كاش للرسم والتخطيط */
export class Face {
  constructor(bytes, key) {
    this.bytes = bytes; this.key = key; this.font = fontkit.create(bytes); this.upm = this.font.unitsPerEm; this.cache = new Map(); this.paths = new Map();
    this.ascent = this.font.ascent / this.upm; this.descent = this.font.descent / this.upm;
  }
  /** تخطيط مقطع واحد باتجاه معلوم ⇒ معرّفات الحروف بترتيب العرض + تقدّم كل حرف (بوحدات الخط) */
  shape(text, rtl) {
    const k = (rtl ? 'r' : 'l') + text; let r = this.cache.get(k); if (r) return r;
    const run = this.font.layout(text, { kern: false }, rtl ? 'arab' : 'latn', undefined, rtl ? 'rtl' : 'ltr');
    const gids = [], adv = []; let w = 0;
    for (let i = 0; i < run.glyphs.length; i++) { const g = run.glyphs[i]; gids.push(g.id); const a = g.advanceWidth || 0; adv.push(a); w += a; }
    r = { gids, adv, w }; if (this.cache.size < 5000) this.cache.set(k, r); return r;
  }
  glyphPath(gid) { let p = this.paths.get(gid); if (p === undefined) { try { p = this.font.getGlyph(gid).path.commands; } catch { p = []; } this.paths.set(gid, p); } return p; }
}
let FACES = null;
export function faces() { if (!FACES) FACES = { r: new Face(b64(TAJAWAL_REGULAR), 'r'), b: new Face(b64(TAJAWAL_BOLD), 'b') }; return FACES; }

/** تقسيم نص منطقي إلى مقاطع {text, rtl} حسب اتجاه الفقرة — الأرقام وفواصلها مقطع يساري دائماً، والمحايد يتبع جاريه أو الفقرة */
export function bidiRuns(text, rtl) {
  const cps = Array.from(String(text || '')); if (!cps.length) return [];
  const cls = cps.map((ch) => { const c = ch.codePointAt(0); return isET(c) ? 'T' : isR(c) ? 'R' : isEN(c) ? 'N' : isL(c) ? 'L' : 'X'; });   // ET قبل R: ٪ ؋ ﷼ في نطاق العربية
  // فاصل بين رقمين ⇒ جزء من الرقم
  for (let i = 1; i < cls.length - 1; i++) if (cls[i] === 'X' && NUM_SEP.test(cps[i]) && cls[i - 1] === 'N' && cls[i + 1] === 'N') cls[i] = 'N';
  // UAX#9 W5: علامات ملاصقة للرقم (5% · 10٪ · $5 · 20°) ⇒ جزء من الرقم؛ الباقي محايد
  for (let i = 1; i < cls.length; i++) if (cls[i] === 'T' && cls[i - 1] === 'N') cls[i] = 'N';
  for (let i = cls.length - 2; i >= 0; i--) if (cls[i] === 'T' && cls[i + 1] === 'N') cls[i] = 'N';
  for (let i = 0; i < cls.length; i++) if (cls[i] === 'T') cls[i] = 'X';
  // UAX#9 W7: رقم سبقه حرف لاتيني (عبر محايدات) ⇒ يساري مثله (Ahmed 1,250 · REC-0001 تبقى كتلة واحدة)
  for (let i = 0, last = rtl ? 'R' : 'L'; i < cls.length; i++) { if (cls[i] === 'R' || cls[i] === 'L') last = cls[i]; else if (cls[i] === 'N' && last === 'L') cls[i] = 'L'; }
  // المحايد: بين متشابهين ⇒ مثلهما، وإلا اتجاه الفقرة (الرقم يُعامل كيميني في حسم المحايد حسب UAX#9 N1)
  const str = (c) => (c === 'R' || c === 'N' ? 'R' : c === 'L' ? 'L' : null);
  const out = new Array(cls.length); let i = 0;
  while (i < cls.length) {
    if (cls[i] !== 'X') { out[i] = cls[i] === 'N' ? 'N' : cls[i]; i++; continue; }
    let j = i; while (j < cls.length && cls[j] === 'X') j++;
    let prev = null; for (let p = i - 1; p >= 0; p--) if (cls[p] !== 'X') { prev = str(cls[p]); break; }
    let next = null; for (let q = j; q < cls.length; q++) if (cls[q] !== 'X') { next = str(cls[q]); break; }
    const d = prev && prev === next ? prev : (rtl ? 'R' : 'L');
    for (let k = i; k < j; k++) out[k] = d; i = j;
  }
  // تجميع: R ⇒ يميني · L أو N ⇒ يساري (الرقم داخل مقطع يميني يُفصل مقطعاً يسارياً مستقلاً)
  const runs = []; let cur = null;
  for (let k = 0; k < cps.length; k++) {
    const r = out[k] === 'R'; if (cur && cur.rtl === r) cur.text += cps[k]; else { cur = { text: cps[k], rtl: r }; runs.push(cur); }
  }
  // اتجاه العرض: فقرة يمينية ⇒ المقاطع من اليمين لليسار (= عكس الترتيب المنطقي عند الرسم من اليسار)
  if (rtl) runs.reverse();
  return runs;
}
const mirror = (s) => Array.from(s).map((c) => MIRROR[c] || c).join('');
// رموز مش في Tajawal (أسهم/علامات/إيموجي) ⇒ بديل نصّي أو تُحذف — بدل مربّع .notdef
const SUBST = { '→': '-', '←': '-', '⟵': '<-', '⟶': '->', '⇐': '<=', '⇒': '=>', '✓': '', '✔': '', '✗': 'x', '✘': 'x', '✎': '', '✏': '', '⚠': '!', '•': '·', '…': '...', '\u00a0': ' ', '\u200f': '', '\u200e': '', '\ufe0f': '' };
export function sanitize(text) {
  const f = faces().r.font; let out = '';
  for (const ch of Array.from(String(text || ''))) { const c = ch.codePointAt(0); if (c === 10 || c === 32 || c === 9) { out += c === 9 ? ' ' : ch; continue; } if (f.hasGlyphForCodePoint(c)) { out += ch; continue; } const r = SUBST[ch]; out += r !== undefined ? r : (c >= 0x300 && c <= 0x36f) || (c >= 0x610 && c <= 0x61a) || (c >= 0x64b && c <= 0x65f) ? '' : (c > 0xffff || c >= 0x2000) ? '' : '?'; }
  return out;
}

/** تشكيل سطر كامل ⇒ قطع بصرية [{face, gids, adv(وحدات), w(نقاط)}] بترتيب الرسم من اليسار + العرض الكلي بالنقاط */
export function shapeLine(text, size, bold, rtl) {
  const F = faces(), face = bold ? F.b : F.r, k = size / face.upm, parts = []; let w = 0;
  for (const r of bidiRuns(sanitize(text), rtl)) { const s = face.shape(r.rtl ? mirror(r.text) : r.text, r.rtl); const pw = s.w * k; parts.push({ face, gids: s.gids, adv: s.adv, w: pw }); w += pw; }
  return { parts, w, face };
}
export function widthOf(text, size, bold) { return shapeLine(text, size, bold, true).w; }
/** سطر واحد يسع maxW: يرجع النص كما هو لو وسع، وإلا يقصّه بالحروف ويضيف … (بقياس السطر الفعلي ⇒ لا قصّ زائف) */
export function fit(text, size, bold, maxW, ell = false) {
  text = sanitize(String(text || '')).replace(/\n/g, ' '); if (!ell && widthOf(text, size, bold) <= maxW + EPS) return text;
  const E = '…', cps = Array.from(text.replace(/\s+$/, '')), W = (n) => widthOf(cps.slice(0, n).join('').replace(/\s+$/, '') + E, size, bold);
  let lo = 0, hi = cps.length; while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (W(mid) <= maxW + EPS) lo = mid; else hi = mid - 1; }
  return cps.slice(0, lo).join('').replace(/\s+$/, '') + E;
}

/** لفّ نص على عرض معيّن (كلمات ثم حروف لو الكلمة أطول من السطر) ⇒ أسطر منطقية */
export function wrap(text, size, bold, maxW) {
  const lines = []; const F = faces(), face = bold ? F.b : F.r, k = size / face.upm, sp = face.shape(' ', false).w * k;
  for (const para of sanitize(String(text || '').replace(/\r/g, '')).split('\n')) {
    const words = para.split(' ').filter((x, i, a) => x !== '' || a.length === 1); let cur = '', cw = 0;
    for (let wd of words) {
      let ww = widthOf(wd, size, bold);
      if (ww > maxW + EPS) {   // كلمة أطول من السطر ⇒ تُقطع حروفاً
        if (cur) { lines.push(cur); cur = ''; cw = 0; }
        let piece = '';
        for (const ch of Array.from(wd)) { const t = piece + ch; if (widthOf(t, size, bold) > maxW + EPS && piece) { lines.push(piece); piece = ch; } else piece = t; }
        wd = piece; ww = widthOf(wd, size, bold);
      }
      if (!cur) { cur = wd; cw = ww; } else if (cw + sp + ww <= maxW + EPS) { cur += ' ' + wd; cw += sp + ww; } else { lines.push(cur); cur = wd; cw = ww; }
    }
    lines.push(cur);
  }
  return lines;
}
