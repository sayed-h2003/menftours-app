// \p{…} ⇒ مدى صريح (Node الموبايل من غير ICU).  node lower_u.mjs <node_modules فيه babel> <ملفات…>
import { createRequire } from 'node:module'; import fs from 'node:fs'; import path from 'node:path';
const [nm, ...files] = process.argv.slice(2), require = createRequire(path.resolve(nm) + '/x.js'), babel = require('@babel/core');
for (const f of files) { const s = fs.readFileSync(f, 'utf8'); if (!/\\p\{/i.test(s)) continue;
  const r = babel.transformSync(s, { babelrc: false, configFile: false, sourceType: 'module', retainLines: true, compact: false, generatorOpts: { jsescOption: { minimal: true } }, plugins: [require.resolve('@babel/plugin-transform-unicode-property-regex')] }).code;
  if (/\\p\{/i.test(r.replace(/\/\/.*$/gm, ''))) throw new Error('left \\p in ' + f); fs.writeFileSync(f, r); console.log('lowered ' + path.basename(f)); }
