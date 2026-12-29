// NODE_OPTIONS=--require … : اختبارات البنك الوهمي بتشغّل bank_*.mjs كعملية ⇒ هنا بنشغّلها **جوه التطبيق على الأندرويد** بدلها (adb) ونرجّع نفس المخرجات وكود الخروج
'use strict';
const path = require('path'), { spawnSync } = require('child_process'), s = path.basename(process.argv[1] || '');
if (/^bank_(balance|transfer)\.mjs$/.test(s) && !process.env.SMP_IN) {
  const r = spawnSync(process.execPath, [path.join(__dirname, 'adb_child.mjs'), s], { stdio: 'inherit', env: { ...process.env, NODE_OPTIONS: '', SMP_IN: '1' } }); process.exit(r.status === null ? 1 : r.status);
}
