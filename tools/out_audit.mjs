// (30/12) كل أوامر النسخ/التصدير/الطباعة في الواجهة لازم تكون من اللي تطبيق أندرويد بيدعمه (webshim.js) ومتجربة. أي أمر متصفح جديد ⇒ الفحص بيقف هنا، مش بيتكتشف بالصدفة.
//  دعم أمر جديد: ضيفه في android/app/src/main/assets/webshim.js + اختبار في tools/phone/out_test.mjs، وبعدها شيله من هنا أو زوّد العدد.
import fs from 'node:fs';
export function audit(root) {
  const s = fs.readFileSync(root + '/index_web.html', 'utf8'), out = [], n = (re) => (s.match(re) || []).length;
  // ممنوع: WebView ما بيدعمهوش ومفيش بديل في التطبيق
  for (const [re, why] of [[/navigator\.clipboard\.read(Text)?\s*\(/g, 'قراءة الحافظة'], [/msSaveBlob|msSaveOrOpenBlob/g, 'حفظ إكسبلورر'], [/showOpenFilePicker\s*\(/g, 'اختيار ملف من المتصفح (استخدم input type=file)'], [/execCommand\(\s*['"](cut|paste|print|saveAs)['"]/g, 'execCommand غير copy'], [/getDisplayMedia/g, 'تصوير الشاشة'], [/navigator\.clipboard\s*\[/g, 'وصول للحافظة بطريقة ما بتتفحصش']]) if (n(re)) out.push(`${why}: ${s.match(re)[0]} (${n(re)})`);
  // مشروط: لازم يكون قبله فحص وجود وله بديل
  const L = s.split('\n'); L.forEach((l, i) => {
    if (l.length > 100000) return;   // السكربتات المدمجة (مسار/الضرائب) بتشتغل في متصفح الكمبيوتر، ونسختها في التطبيق ليها اختبارها masar_test.mjs
    const near = L.slice(Math.max(0, i - 6), i + 1).join('\n');
    if (/show(SaveFile|Directory)Picker\s*\(/.test(l) && !/window\.show(SaveFile|Directory)Picker\s*(\?|&&|\))|EUV\.dir \?|^function einvBkPick_\(/m.test(near)) out.push(`حفظ باسم من غير بديل: سطر ${i + 1}`);
    if (/clipboard\.write\s*\(\s*\[/.test(l) && !/ClipboardItem\(\{\s*'(image\/png|text\/(plain|html))'/.test(l)) out.push(`نسخ بنوع غير مجرَّب: سطر ${i + 1}`); });
  return out;
}
if (process.argv[1] && process.argv[1].endsWith('out_audit.mjs')) { const o = audit(process.argv[2] || '.'); console.log(o.length ? '✖ ' + o.join('\n✖ ') : '✔ أوامر النسخ والتصدير كلها مدعومة في التطبيق'); process.exit(o.length ? 1 : 0); }
