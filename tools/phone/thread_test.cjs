// نتيجة المشغّل جوه خيط (زي التطبيق): سطر done لازم يوصل. node tools/phone/thread_test.cjs <فولدر أدوات وهمية>
const { Worker } = require('worker_threads'), path = require('path'), fs = require('fs'), os = require('os');
const T = fs.mkdtempSync(path.join(os.tmpdir(), 'th-')); fs.mkdirSync(T + '/bm');
fs.writeFileSync(T + '/bm/bank_balance.mjs', "import fs from 'node:fs';const f=process.env.THN;const n=fs.existsSync(f)?+fs.readFileSync(f,'utf8'):0;fs.writeFileSync(f,String(n+1));console.log('run '+n);process.exit(n?10:0);");
const one = (i) => new Promise((ok) => { let b = '', got = null; const w = new Worker(process.env.RUNNER || path.join(__dirname, '../opsw/runner.mjs'), { argv: ['--kind', 'balance', '--tools', T, '--worker', 'ph:t'], env: { SB_URL: 'http://127.0.0.1:9', SB_KEY: 'k', PW_MODULE: 'x', OPSW_THREADS: '1', THN: T + '/n' + i }, stdout: true, stderr: true });
  w.stdout.on('data', (d) => { b += d; for (const l of b.split('\n')) if (/"ev":"done"/.test(l) && l.endsWith('}')) got = JSON.parse(l); }); w.on('exit', (rc) => setTimeout(() => ok({ rc, got: got && got.ok }), 150)); });
Promise.all(Array.from({ length: 8 }, (_, i) => one(i))).then((a) => { const n = a.filter((x) => x.got === true && x.rc === 0).length; console.log((n === 8 ? '✔' : '✖') + ' سطر done وصل ' + n + '/8 ' + JSON.stringify(a[0])); process.exit(n === 8 ? 0 : 1); });
