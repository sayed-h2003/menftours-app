// محرك قراءات الحسابات اللي بيشتغل جوه المتصفح (window.__gasLocal) — أونلاين بييجي من دالة Edge ‏gas?web=. هنا بيتحط مع البرنامج علشان يشتغل من غير نت.
//   node mirror/engine/build.mjs <فولدر الناتج>  ⇒ rt.js + src.txt + ver.json (نفس نص tools/build_gas_bundle.mjs وبصماته بالظبط)
import { execFileSync } from 'node:child_process'; import { mkdirSync, writeFileSync } from 'node:fs'; import { resolve } from 'node:path'; import { fileURLToPath, pathToFileURL } from 'node:url';
const root = fileURLToPath(new URL('../..', import.meta.url)), out = resolve(process.argv[2] || 'mirror/engine/files');
execFileSync(process.execPath, [root + 'tools/build_gas_bundle.mjs'], { stdio: 'inherit' });
const b = await import(pathToFileURL(root + 'supabase/functions/gas/bundle.mjs')), w = await import(pathToFileURL(root + 'supabase/functions/gas/web_rt.mjs'));
mkdirSync(out, { recursive: true }); writeFileSync(out + '/src.txt', b.SRC); writeFileSync(out + '/rt.js', w.WEB_RT); writeFileSync(out + '/ver.json', JSON.stringify({ ok: true, h: b.SRC_H, rh: w.RT_H, av: b.SRC_AV }));
console.log('✔ engine:', out);
