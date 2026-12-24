// يبني supabase/functions/gas/bundle.mjs: كل ملفات .gs (بترتيب ثابت) + edge_overrides بآخرها كنص واحد
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
// 🔑 (V4.738 A4) مفتاح محتوى للحزمة: رابط المتصفح يحمل بصمة المحتوى بدل رقم الإصدار ⇒ إصدار لم يغيّر ملفات .gs لا يعيد تنزيلها.
//   سطر «var APP_VERSION» (يتغيّر كل إصدار) يُحيَّد في البصمة، والعميل يعيد كتابته بالقيمة الحالية (AV) بعد التنزيل ⇒ نفس النص حرفياً.
const h16 = (t) => createHash('sha256').update(t).digest('hex').slice(0, 16);
const root = fileURLToPath(new URL('..', import.meta.url));
const files = readdirSync(root).filter((f) => f.endsWith('.gs')).sort((a, b) => (a === 'Code.gs' ? -1 : b === 'Code.gs' ? 1 : a.localeCompare(b)));
let src = files.map((f) => `// ===== ${f} =====\n` + readFileSync(root + f, 'utf8')).join('\n;\n');
src += '\n;\n' + readFileSync(root + 'supabase/functions/gas/edge_overrides.gs.js', 'utf8');
const AVR = /var APP_VERSION = "([0-9.]*)"/g, avm = src.match(AVR) || [];
const SRC_AV = avm.length === 1 ? (/"([0-9.]*)"/.exec(avm[0]) || [])[1] || '' : '';   // (V4.738) غير سطر واحد بالضبط ⇒ بصمة النص كاملاً بلا تحييد
const SRC_H = h16(SRC_AV ? src.replace(AVR, 'var APP_VERSION = ""') : src);
writeFileSync(root + 'supabase/functions/gas/bundle.mjs', '// مولَّد آلياً بـ tools/build_gas_bundle.mjs — لا تعدّله يدوياً\nexport const SRC = ' + JSON.stringify(src) + ';\nexport const FILES = ' + JSON.stringify(files) + ';\nexport const SRC_H = ' + JSON.stringify(SRC_H) + ';\nexport const SRC_AV = ' + JSON.stringify(SRC_AV) + ';\n');
console.log('bundle:', files.length, 'files,', (src.length / 1e6).toFixed(2), 'MB · h=' + SRC_H + ' av=' + SRC_AV);
// (V4.470) نسخة المتصفح من بيئة التشغيل: نفس runtime.mjs بلا import/export + بدائل node:* ⇒ القراءات تُنفَّذ بالمتصفح (لا حد معالج Edge)
const rt = readFileSync(root + 'supabase/functions/gas/runtime.mjs', 'utf8').replace(/^import .*$/gm, '').replace(/^export class /gm, 'class ');
const web = '(function(){' + readFileSync(root + 'supabase/functions/gas/web_shims.js', 'utf8') + '\n' + rt + '\nglobalThis.__GasWebRT = { GasSession: GasSession, PLAT: __PLAT };})();';
writeFileSync(root + 'supabase/functions/gas/web_rt.mjs', '// مولَّد آلياً بـ tools/build_gas_bundle.mjs — لا تعدّله يدوياً\nexport const WEB_RT = ' + JSON.stringify(web) + ';\nexport const RT_H = ' + JSON.stringify(h16(web)) + ';\n');
console.log('web runtime:', (web.length / 1e3).toFixed(1), 'KB · h=' + h16(web));
// 🌐 (V4.602) ملف البرنامج لدالة «app» (يُقدَّم لصفحة GitHub Pages بدل Apps Script) — مولَّد وقت النشر، غير محفوظ بالمستودع
const appHtml = readFileSync(root + 'index_web.html', 'utf8');
const appVer = (appHtml.match(/var CLIENT_APP_VERSION = "([0-9.]+)"/) || [])[1] || '';
writeFileSync(root + 'supabase/functions/app/app_html.mjs', '// مولَّد آلياً — لا تعدّله\nexport const APP_VER = ' + JSON.stringify(appVer) + ';\nexport const APP_HTML = ' + JSON.stringify(appHtml) + ';\n');
console.log('app html:', (appHtml.length / 1e6).toFixed(2), 'MB · V' + appVer);
