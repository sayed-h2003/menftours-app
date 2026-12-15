// (V4.831) ترقية كود الموصل الحي جوه سكربت الشيت (Connector.js المستخرج في sheet-scripts-push.yml) لنفس تعديلات المولّد في Accounts.gs:
//   cs-12 (V4.879): إعادة المزامنة فوراً لو التعديل جه والقفل مشغول.
//   cs-11: خلية مرفوضة (قائمة تحقق في الشيت) ما توقفش باقي الكتابة. idempotent: لو مطبّق أو الـanchor مش موجود ⇒ بيطبع ملاحظة ويسيب الملف زي ما هو.
// الاستخدام: node tools/cs_conn_patch.mjs Connector.js   (ما بيطبعش أي حاجة من إعداد الموصل)
import fs from 'node:fs';
const f = process.argv[2]; if (!f) { console.log('usage: cs_conn_patch.mjs Connector.js'); process.exit(1); }
let s = fs.readFileSync(f, 'utf8'); const before = s;
const A = "if (t) { var cell = sh.getRange(t, c); if (S.txt !== false) cell.setNumberFormat('@'); cell.setValue(v && typeof v === 'object' && v.$d !== undefined ? new Date(v.$d) : v); n++; done[k] = it; }";
const B = "if (t) { try { var cell = sh.getRange(t, c); if (S.txt !== false) cell.setNumberFormat('@'); cell.setValue(v && typeof v === 'object' && v.$d !== undefined ? new Date(v.$d) : v); n++; done[k] = it; } catch (eW) { console.log('csApply ' + k + ': ' + (eW && eW.message)); done[k] = it; } }   // (cs-11) خلية مرفوضة (قائمة تحقق) ما توقفش الباقي";
if (s.includes('(cs-11) خلية مرفوضة')) console.log('cs-11: مطبّق قبل كده');
else if (s.split(A).length === 2) { s = s.replace(A, B); s = s.replace(/"ver":"cs-10"/, '"ver":"cs-11"'); console.log('cs-11: اتطبّق'); }
else console.log('cs-11: الـanchor مش موجود (نسخة موصل مختلفة) — من غير تغيير');
// (V4.879) cs-12: تعديل جه والموصل مشغول ⇒ علامة cs_dirty والمزامنة الشغالة تبعته أول ما تخلص (بدل ما يستنى الفحص الدوري)
const A2 = "  var lk = LockService.getDocumentLock(); if (!lk.tryLock(wait || 3000)) return 'مشغول';\n  try { return csSyncL_(mode, only); } finally { lk.releaseLock(); }";
const B2 = "  var lk = LockService.getDocumentLock(), P = PropertiesService.getDocumentProperties();\n" +
  "  // (V4.879) cs-12: تعديل جه والموصل مشغول ⇒ علامة، والمزامنة الشغالة تبعته أول ما تخلص (بدل ما يستنى الفحص الدوري 5 دقائق)\n" +
  "  if (!lk.tryLock(wait || 3000)) { if (mode === 'edit') try { P.setProperty('cs_dirty', '1'); } catch (eD) {} return 'مشغول'; }\n" +
  "  try { var o = csSyncL_(mode, only); for (var i = 0; i < 2 && P.getProperty('cs_dirty'); i++) { P.deleteProperty('cs_dirty'); o += ' | ' + csSyncL_('edit'); } return o; } finally { lk.releaseLock(); }";
if (s.includes('(V4.879) cs-12')) console.log('cs-12: مطبّق قبل كده');
else if (s.split(A2).length === 2) { s = s.replace(A2, B2); s = s.replace(/"ver":"cs-1[01]"/, '"ver":"cs-12"'); console.log('cs-12: اتطبّق'); }
else console.log('cs-12: الـanchor مش موجود (نسخة موصل مختلفة) — من غير تغيير');
if (s !== before) { new Function(s); fs.writeFileSync(f, s); }
