// محرك قراءات الحسابات اللي بيشتغل جوه المتصفح (window.__gasLocal) — أونلاين بييجي من دالة Edge ‏gas?web=. هنا بيتحط مع البرنامج علشان يشتغل من غير نت.
//   node mirror/engine/build.mjs <فولدر الناتج>  ⇒ rt.js + src.txt + ver.json (نص tools/build_gas_bundle.mjs + تعديلات الجهاز LOCAL في الآخر، والبصمة بتشملها)
import { createHash } from 'node:crypto'; import { execFileSync } from 'node:child_process'; import { mkdirSync, writeFileSync } from 'node:fs'; import { resolve } from 'node:path'; import { fileURLToPath, pathToFileURL } from 'node:url';
const root = fileURLToPath(new URL('../..', import.meta.url)), out = resolve(process.argv[2] || 'mirror/engine/files');
execFileSync(process.execPath, [root + 'tools/build_gas_bundle.mjs'], { stdio: 'inherit' });
const b = await import(pathToFileURL(root + 'supabase/functions/gas/bundle.mjs')), w = await import(pathToFileURL(root + 'supabase/functions/gas/web_rt.mjs'));
// الجهاز قراية بس: نسخ التراجع (ورق جوجل) مش عليه ⇒ السجل المحصّن يفتح من غير أزرار التراجع، وفحص السلامة يتحسب من غير ما يسجّل نتيجته. آخر تعريف للدالة هو اللي بيمشي
const LOCAL = `
function _audUndoIdx_() { return { ent: {}, rowk: {}, rowc: [], trip: {} }; }
function _snapCanRestore_() { return false; }
function audVerify(authToken) {
  requireAuditLogPermission_(authToken);
  var v = _audRpc_('aud_verify', { seq: 0, hash: 'GENESIS', max: 300000 }) || {};
  return { success: true, ok: !!v.ok, broken: v.broken || null, upToSeq: v.upToSeq, total: v.total, done: !!v.done, anchorsOk: v.anchorsOk || 0, db: true, legacy: v.legacy || [] };
}
`, SRC = b.SRC + LOCAL, H = createHash('sha256').update(b.SRC_H + LOCAL).digest('hex').slice(0, 16);
mkdirSync(out, { recursive: true }); writeFileSync(out + '/src.txt', SRC); writeFileSync(out + '/rt.js', w.WEB_RT); writeFileSync(out + '/ver.json', JSON.stringify({ ok: true, h: H, rh: w.RT_H, av: b.SRC_AV }));
console.log('✔ engine:', out);
