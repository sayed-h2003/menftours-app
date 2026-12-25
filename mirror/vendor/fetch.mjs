// Local Mirror — download the CDN assets index_web.html uses into mirror/vendor/files (run once per build; needs node + npm).
//   node mirror/vendor/fetch.mjs            ⇒ files/jsdelivr/…  files/cdnjs/…  files/fonts/<Family>.css + woff2/
// Sources: the same npm packages the CDNs serve (registry.npmjs.org, via `npm pack`) + Google Fonts CSS/woff2 (fonts.googleapis.com / fonts.gstatic.com).
// Nothing is committed: files/ is in .gitignore; VERSIONS.txt lists what was fetched.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync, existsSync, cpSync, rmSync, readdirSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const here = dirname(fileURLToPath(import.meta.url)), man = JSON.parse(readFileSync(join(here, 'manifest.json'), 'utf8'));
const out = join(here, 'files'), tmp = join(here, '.tmp'); rmSync(tmp, { recursive: true, force: true }); mkdirSync(tmp, { recursive: true });
const versions = [];
const packed = new Map();
function pkgDir(spec) {
  if (packed.has(spec)) return packed.get(spec);
  const d = join(tmp, spec.replace(/[@/]/g, '_')); mkdirSync(d, { recursive: true });
  const name = execFileSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['pack', spec, '--silent', '--pack-destination', d], { encoding: 'utf8', shell: process.platform === 'win32' }).trim().split('\n').pop();
  execFileSync('tar', ['-xzf', join(d, name), '-C', d]);
  versions.push(spec + '  (' + name + ')'); packed.set(spec, join(d, 'package')); return join(d, 'package');
}
for (const [cdn, map] of [['jsdelivr', man.jsdelivr], ['cdnjs', man.cdnjs]]) {
  for (const [path, [spec, inner]] of Object.entries(map)) {
    // on disk: '/' in the CDN path becomes '~' (a file and a folder may share a prefix on the CDN, e.g. flatpickr and flatpickr/dist/…)
    const src = join(pkgDir(spec), inner), dst = join(out, cdn, path.replace(/\/$/, '').replace(/\//g, '~'));
    mkdirSync(dirname(dst), { recursive: true });
    if (inner.endsWith('/')) cpSync(src, dst, { recursive: true }); else cpSync(src, dst);
  }
}
// Google Fonts: one CSS per family with every weight the app asks for; a Chrome UA so Google returns woff2 + unicode-range subsets
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';
mkdirSync(join(out, 'fonts', 'woff2'), { recursive: true });
for (const [fam, axes] of Object.entries(man.fonts)) {
  const css = await (await fetch('https://fonts.googleapis.com/css2?family=' + fam + ':' + axes + '&display=swap', { headers: { 'User-Agent': UA } })).text();
  let local = css;
  for (const u of new Set([...css.matchAll(/https:\/\/fonts\.gstatic\.com\/[^)]+/g)].map(m => m[0]))) {
    const last = u.split('/').pop(), fn = /^[\w.-]+\.woff2$/.test(last) ? last : createHash('md5').update(u).digest('hex') + '.woff2';   // «font?kit=…» isn't a legal Windows file name
    const p = join(out, 'fonts', 'woff2', fn);
    if (!existsSync(p)) { const b = Buffer.from(await (await fetch(u)).arrayBuffer()); if (b.subarray(0, 4).toString() !== 'wOF2') throw new Error('not woff2: ' + fam); writeFileSync(p, b); }
    local = local.split(u).join('/vendor/fonts/woff2/' + fn);
  }
  writeFileSync(join(out, 'fonts', fam + '.css'), local); versions.push('Google Fonts ' + fam + ':' + axes);
}
// صفحات البرنامج المستقلة (GitHub Pages العام) — PAGES_DIR = نسخة محلية بدل التنزيل
mkdirSync(join(out, 'pages'), { recursive: true });
for (const n of man.pages) {
  const t = process.env.PAGES_DIR ? readFileSync(join(process.env.PAGES_DIR, n), 'utf8') : await (async r => { if (!r.ok) throw new Error(n + ' HTTP ' + r.status); return r.text(); })(await fetch('https://sayed-h2003.github.io/umrah-menftours/' + n));
  if (t.length < 5000 || !/<\/(html|script|body|div)>\s*$/i.test(t) || !/<title>/i.test(t)) throw new Error('bad page ' + n); writeFileSync(join(out, 'pages', n), t); versions.push('page ' + n + ' md5 ' + createHash('md5').update(t).digest('hex'));
}
writeFileSync(join(out, 'VERSIONS.txt'), 'fetched ' + new Date().toISOString() + '\n' + versions.join('\n') + '\n');
rmSync(tmp, { recursive: true, force: true });
const walk = d => readdirSync(d).reduce((n, f) => { const p = join(d, f); return n + (statSync(p).isDirectory() ? walk(p) : statSync(p).size); }, 0);
console.log('vendor ok: ' + versions.length + ' sources, ' + (walk(out) / 1048576).toFixed(1) + ' MB in ' + out);
