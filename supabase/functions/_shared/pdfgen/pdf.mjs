// (V4.962) عمليات التخطيط ⇒ PDF نصّي حقيقي (pdf-lib + fontkit): خط Tajawal مضمَّن ومقتطَع (subset) · الحروف تُكتب بمعرّفاتها بعد التشكيل
//   (نفس ترتيب العرض من text.mjs) ⇒ نص قابل للتحديد والبحث، بلا Chromium ولا خدمة خارجية.
import { PDFDocument, PDFHexString, beginText, endText, setFontAndSize, setTextMatrix, showText, setFillingRgbColor, rgb, fontkit } from './deps.mjs';
import { faces } from './text.mjs';

const hex4 = (n) => n.toString(16).padStart(4, '0');
export async function pagesToPdf(pages, meta = {}) {
  const doc = await PDFDocument.create(); doc.registerFontkit(fontkit);
  doc.setTitle(String(meta.title || 'مستند')); doc.setProducer('Smart Manager Pro pdfgen'); doc.setCreator('menftours pdfgen (pdf-lib)'); doc.setLanguage('ar');
  const F = faces(), emb = {};
  for (const k of ['r', 'b']) emb[k] = await doc.embedFont(F[k].bytes, { subset: true, features: { kern: false } });
  // ترميز حروف مقطع بمعرّفاتها داخل المقتطَع (كما يفعل CustomFontSubsetEmbedder.encodeText لكن بترتيبنا البصري)
  const enc = (fk, face, gids) => { const e = fk.embedder, out = new Array(gids.length); for (let i = 0; i < gids.length; i++) { const g = face.font.getGlyph(gids[i]), sid = e.subset.includeGlyph(g); e.glyphs[sid - 1] = g; e.glyphIdMap.set(g.id, sid); out[i] = hex4(sid); } e.glyphCache.invalidate(); return PDFHexString.of(out.join('')); };
  for (const pg of pages) {
    const page = doc.addPage([pg.w, pg.h]), H = pg.h, keys = {};
    for (const k of ['r', 'b']) { page.setFont(emb[k]); keys[k] = page.fontKey; }
    for (const op of pg.ops) {
      if (op.t === 'rect') {
        if (op.fill) page.drawRectangle({ x: op.x, y: H - op.y - op.h, width: op.w, height: op.h, color: rgb(...op.fill), borderWidth: 0 });
        if (op.stroke) page.drawRectangle({ x: op.x, y: H - op.y - op.h, width: op.w, height: op.h, borderColor: rgb(...op.stroke), borderWidth: op.lw || 0.5 });
      } else if (op.t === 'text') {
        let x = op.x; const c = op.color || [0, 0, 0], ops = [beginText(), setFillingRgbColor(c[0], c[1], c[2])];
        for (const part of op.parts) { if (!part.gids.length) { x += part.w; continue; } ops.push(setFontAndSize(keys[part.face.key], op.size), setTextMatrix(1, 0, 0, 1, x, H - op.y), showText(enc(emb[part.face.key], part.face, part.gids))); x += part.w; }
        ops.push(endText()); page.pushOperators(...ops);
      }
    }
  }
  return doc.save({ useObjectStreams: true });
}
