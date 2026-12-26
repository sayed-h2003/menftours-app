// (V4.962) عمليات التخطيط ⇒ صورة PNG بالكود الخالص (بلا Chromium/WASM): مرسِّم مساحات موقَّع بتنعيم حوافّ (خوارزمية font-rs للتراكم)
//   لمخططات الحروف من fontkit والمستطيلات، ثم ترميز PNG (RGB 8-bit) بـ deflate من node:zlib. نفس عمليات PDF ⇒ نفس الشكل.
import { deflateSync, Buffer } from './deps.mjs';

const HARD_PX = 6e6;   // سقف صلب (index.mjs بيستهدف 4 م.بكسل)
export function pagesToPng(pages, o = {}) {
  const dpi = o.dpi || 200, sc = dpi / 72, pg = pages[o.pageIndex || 0];
  const W = Math.max(8, Math.round(pg.w * sc)), H = Math.max(8, Math.round(pg.h * sc));
  if (W * H > HARD_PX) throw new Error('pdfgen: صورة أكبر من الحد ' + W + 'x' + H);   // استثناء صريح ⇒ المسار القديم، بدل OOM صامت
  const img = new Uint8ClampedArray(W * H * 3).fill(255);
  const fillRect = (x, y, w, h, c) => {
    const x0 = Math.max(0, Math.round(x)), y0 = Math.max(0, Math.round(y)), x1 = Math.min(W, Math.round(x + w)), y1 = Math.min(H, Math.round(y + h));
    const r = Math.round(c[0] * 255), g = Math.round(c[1] * 255), b = Math.round(c[2] * 255);
    for (let yy = y0; yy < y1; yy++) { let i = (yy * W + x0) * 3; for (let xx = x0; xx < x1; xx++) { img[i++] = r; img[i++] = g; img[i++] = b; } }
  };
  const strokeRect = (x, y, w, h, c, lw) => { const t = Math.max(1, Math.round(lw * sc)); fillRect(x, y, w, t, c); fillRect(x, y + h - t, w, t, c); fillRect(x, y, t, h, c); fillRect(x + w - t, y, t, h, c); };
  for (const op of pg.ops) {
    if (op.t === 'rect') { if (op.fill) fillRect(op.x * sc, op.y * sc, op.w * sc, op.h * sc, op.fill); if (op.stroke) strokeRect(op.x * sc, op.y * sc, op.w * sc, op.h * sc, op.stroke, op.lw || 0.5); }
    else if (op.t === 'text') {
      let x = op.x * sc; const y = op.y * sc, col = op.color || [0, 0, 0];
      for (const part of op.parts) { const k = op.size * sc / part.face.upm; for (let i = 0; i < part.gids.length; i++) { drawGlyph(img, W, H, part.face, part.gids[i], x, y, k, col); x += part.adv[i] * k; } }
    }
  }
  return encodePng(img, W, H);
}
// ── مرسِّم الحروف: تراكم المساحة الموقَّعة (font-rs) ثم مجموع تراكمي ⇒ تغطية 0..1 ⇒ مزج اللون ──
function drawGlyph(img, W, H, face, gid, px, py, k, col) {
  const cmds = face.glyphPath(gid); if (!cmds || !cmds.length) return;
  // حدود المخطط بالبكسل
  let minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity; const pts = [];
  const P = (x, y) => { const X = px + x * k, Y = py - y * k; if (X < minx) minx = X; if (X > maxx) maxx = X; if (Y < miny) miny = Y; if (Y > maxy) maxy = Y; return [X, Y]; };
  let cur = null, start = null, polys = [], poly = null;
  const lineTo = (p) => { poly.push(p); };
  for (const c of cmds) {
    const a = c.args;
    if (c.command === 'moveTo') { if (poly && poly.length > 1) polys.push(poly); poly = []; cur = start = P(a[0], a[1]); poly.push(cur); }
    else if (c.command === 'lineTo') { cur = P(a[0], a[1]); lineTo(cur); }
    else if (c.command === 'quadraticCurveTo') { const c1 = P(a[0], a[1]), p1 = P(a[2], a[3]), n = 6; for (let i = 1; i <= n; i++) { const t = i / n, u = 1 - t; lineTo([u * u * cur[0] + 2 * u * t * c1[0] + t * t * p1[0], u * u * cur[1] + 2 * u * t * c1[1] + t * t * p1[1]]); } cur = p1; }
    else if (c.command === 'bezierCurveTo') { const c1 = P(a[0], a[1]), c2 = P(a[2], a[3]), p1 = P(a[4], a[5]), n = 8; for (let i = 1; i <= n; i++) { const t = i / n, u = 1 - t; lineTo([u * u * u * cur[0] + 3 * u * u * t * c1[0] + 3 * u * t * t * c2[0] + t * t * t * p1[0], u * u * u * cur[1] + 3 * u * u * t * c1[1] + 3 * u * t * t * c2[1] + t * t * t * p1[1]]); } cur = p1; }
    else if (c.command === 'closePath') { if (poly && start) { poly.push(start); cur = start; } }
  }
  if (poly && poly.length > 1) polys.push(poly);
  if (!polys.length || !isFinite(minx)) return;
  const bx0 = Math.floor(minx) - 1, by0 = Math.floor(miny) - 1, bw = Math.ceil(maxx) - bx0 + 2, bh = Math.ceil(maxy) - by0 + 2;
  if (bw <= 0 || bh <= 0 || bw * bh > 4e6) return;
  const a = new Float32Array(bw * bh + 4);
  for (const pl of polys) { if (pl[0][0] !== pl[pl.length - 1][0] || pl[0][1] !== pl[pl.length - 1][1]) pl.push(pl[0]); for (let i = 1; i < pl.length; i++) accLine(a, bw, bh, pl[i - 1][0] - bx0, pl[i - 1][1] - by0, pl[i][0] - bx0, pl[i][1] - by0); }
  const r = col[0] * 255, g = col[1] * 255, b = col[2] * 255; let acc = 0;
  for (let yy = 0; yy < bh; yy++) { const Y = by0 + yy; for (let xx = 0; xx < bw; xx++) { acc += a[yy * bw + xx]; let c = Math.abs(acc); if (c > 1) c = 1; if (c < 0.004) continue; const X = bx0 + xx; if (X < 0 || X >= W || Y < 0 || Y >= H) continue; const i = (Y * W + X) * 3; img[i] = img[i] + (r - img[i]) * c; img[i + 1] = img[i + 1] + (g - img[i + 1]) * c; img[i + 2] = img[i + 2] + (b - img[i + 2]) * c; } }
}
function accLine(a, w, h, x0, y0, x1, y1) {
  if (Math.abs(y0 - y1) <= 1e-6) return;
  let dir = 1; if (y0 > y1) { dir = -1; let t = x0; x0 = x1; x1 = t; t = y0; y0 = y1; y1 = t; }
  const dxdy = (x1 - x0) / (y1 - y0); let x = x0; const ys = Math.max(0, Math.floor(y0)); if (y0 < 0) x -= y0 * dxdy;
  const ye = Math.min(h, Math.ceil(y1)), wm = w - 1;
  for (let y = ys; y < ye; y++) {
    const ls = y * w, dy = Math.min(y + 1, y1) - Math.max(y, y0), xnext = x + dxdy * dy, d = dy * dir;
    let xa = x, xb = xnext; if (xa > xb) { const t = xa; xa = xb; xb = t; }
    xa = Math.min(Math.max(xa, 0), wm - 0.001); xb = Math.min(Math.max(xb, 0), wm - 0.001);
    const x0f = Math.floor(xa), x0i = x0f | 0, x1c = Math.ceil(xb), x1i = x1c | 0;
    if (x1i <= x0i + 1) { const xmf = 0.5 * (xa + xb) - x0f; a[ls + x0i] += d - d * xmf; a[ls + x0i + 1] += d * xmf; }
    else {
      const s = 1 / (xb - xa), xf0 = xa - x0f, a0 = 0.5 * s * (1 - xf0) * (1 - xf0), xf1 = xb - x1c + 1, am = 0.5 * s * xf1 * xf1;
      a[ls + x0i] += d * a0;
      if (x1i === x0i + 2) a[ls + x0i + 1] += d * (1 - a0 - am);
      else { const a1 = s * (1.5 - xf0); a[ls + x0i + 1] += d * (a1 - a0); for (let xi = x0i + 2; xi < x1i - 1; xi++) a[ls + xi] += d * s; const a2 = a1 + (x1i - x0i - 3) * s; a[ls + x1i - 1] += d * (1 - a2 - am); }
      a[ls + x1i] += d * am;
    }
    x = xnext;
  }
}
// ── PNG ──
const CRC = (() => { const t = new Int32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c; } return t; })();
const crc32 = (buf) => { let c = -1; for (let i = 0; i < buf.length; i++) c = CRC[(c ^ buf[i]) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
function chunk(type, data) { const b = Buffer.alloc(12 + data.length); b.writeUInt32BE(data.length, 0); b.write(type, 4, 'latin1'); Buffer.from(data.buffer, data.byteOffset, data.length).copy(b, 8); b.writeUInt32BE(crc32(b.subarray(4, 8 + data.length)), 8 + data.length); return b; }
export function encodePng(img, W, H) {
  const raw = Buffer.alloc((W * 3 + 1) * H); const row = W * 3;
  for (let y = 0; y < H; y++) { raw[y * (row + 1)] = 0; raw.set(img.subarray(y * row, (y + 1) * row), y * (row + 1) + 1); }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4); ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const idat = deflateSync(raw, { level: 4 });
  return new Uint8Array(Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0))]));
}
