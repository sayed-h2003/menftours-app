#!/usr/bin/env node
// فحص قبل الحفظ/النشر (V4.738): ① أخطاء الكتابة في كل <script> داخل index_web.html وكل ملف .gs
// ② أسماء عامة مكررة (var/let/const/function على أول السطر) تمسح بعض — في index_web.html، وعبر ملفات .gs كلها (Apps Script يشاركها نطاقاً واحداً).
// التكرارات القديمة المعروفة محفوظة في tools/check_allow.json؛ أي تكرار جديد = فشل.
// الاستخدام: node tools/check.mjs            (فحص)
//            node tools/check.mjs --update   (تحديث قائمة التكرارات المسموحة — فقط بعد مراجعة يدوية)
import url from 'node:url';
import fs from 'node:fs'; import vm from 'node:vm'; import path from 'node:path';
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const allowF = path.join(root, 'tools/check_allow.json');
const errs = [];
const syntax = (code, label) => { try { new vm.Script(code, { filename: label }); } catch (e) { errs.push('خطأ كتابة: ' + label + ' — ' + String(e.message).split('\n')[0]); } };
const names = (txt) => { const c = {}; for (const m of txt.matchAll(/^(?:var|let|const)\s+([A-Za-z_$][\w$]*)\s*=|^function\s+([A-Za-z_$][\w$]*)\s*\(/gm)) { const n = m[1] || m[2]; c[n] = (c[n] || 0) + 1; } return c; };
// ① index_web.html
const html = fs.readFileSync(path.join(root, 'index_web.html'), 'utf8');
const blocks = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
blocks.forEach((b, i) => syntax(b, 'index_web.html#script' + i));
const webC = names(blocks.join('\n'));
// ② .gs
const gs = fs.readdirSync(root).filter((f) => f.endsWith('.gs')).sort();
const gsC = {};
for (const f of gs) { const t = fs.readFileSync(path.join(root, f), 'utf8'); syntax(t, f); for (const [n, k] of Object.entries(names(t))) gsC[n] = (gsC[n] || 0) + k; }
const dups = (c) => Object.fromEntries(Object.entries(c).filter(([, k]) => k > 1));
const cur = { web: dups(webC), gs: dups(gsC) };
if (process.argv.includes('--update')) { fs.writeFileSync(allowF, JSON.stringify(cur, null, 1) + '\n'); console.log('check_allow.json updated:', Object.keys(cur.web).length, 'web,', Object.keys(cur.gs).length, 'gs'); process.exit(0); }
// ③ (V4.907) سكربت الموظفين: @version = BUILT (المُحمِّل) = VER — 1.38 اتنشر و BUILT '1.37' ⇒ المُحمِّل شغّل نفسه لحد ما الـ stack خلص (tools/masar/loader_test.cjs)
{ const m = html.match(/var VZ_MASAR_TPL19_ = ("(?:[^"\\]|\\.)*");/); if (m) { const t = JSON.parse(m[1]);
  const v = (t.match(/^\/\/ @version\s+([0-9.]+)/m) || [])[1], b = (t.match(/const BUILT = '([0-9.]+)'/) || [])[1], r = (t.match(/const VER = '([0-9.]+)'/) || [])[1];
  if (!(v && v === b && v === r)) errs.push('سكربت الموظفين (VZ_MASAR_TPL19_): @version ' + v + ' / BUILT ' + b + ' / VER ' + r + ' لازم يكونوا واحد'); } }
// ④ (V4.991) سكربت الدخول لمواقع الضرائب: النسخة المدمجة = tools/eta/eta_login.user.js بالحرف (python3 tools/eta/embed.py) · @version = VER · ‎@sandbox DOM‎ موجود. الريبو العام مفيهوش المصدر ⇒ المقارنة بتتخطّى هناك بس
{ const f = path.join(root, 'tools/eta/eta_login.user.js'), m = html.match(/var ETA_LOGIN_TPL_ = ("(?:[^"\\]|\\.)*");/), src = fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : null, t = m ? JSON.parse(m[1]) : null;
  if (src !== null && src !== t) errs.push('سكربت مواقع الضرائب: النسخة المدمجة (ETA_LOGIN_TPL_) مختلفة عن المصدر — شغّل python3 tools/eta/embed.py');
  if (t !== null) { const v = (t.match(/^\/\/ @version\s+([0-9.]+)/m) || [])[1], r = (t.match(/const VER = '([0-9.]+)'/) || [])[1]; if (!v || v !== r) errs.push('سكربت مواقع الضرائب: @version ' + v + ' ≠ VER ' + r);
    if (!/^\/\/ @sandbox\s+DOM$/m.test(t)) errs.push('سكربت مواقع الضرائب: سطر @sandbox DOM ناقص'); } }
// ⑤ (30/12) أوامر النسخ والتصدير والطباعة لازم تكون مدعومة ومتجربة في تطبيق أندرويد (tools/out_audit.mjs)
{ const f = path.join(root, 'tools/out_audit.mjs'); if (fs.existsSync(f)) (await import(url.pathToFileURL(f).href)).audit(root).forEach((x) => errs.push('أمر تصدير مش مدعوم في تطبيق أندرويد — ' + x)); }
const allow = fs.existsSync(allowF) ? JSON.parse(fs.readFileSync(allowF, 'utf8')) : { web: {}, gs: {} };
for (const k of ['web', 'gs']) for (const [n, c] of Object.entries(cur[k])) if (c > ((allow[k] || {})[n] || 1)) errs.push('اسم مكرر جديد (' + (k === 'web' ? 'index_web.html' : 'ملفات .gs') + '): ' + n + ' ×' + c);
console.log('script blocks:', blocks.length, '· gs files:', gs.length, '· errors:', errs.length);
if (errs.length) { errs.forEach((e) => console.error('✖ ' + e)); process.exit(1); }
console.log('✔ check passed');
