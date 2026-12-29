// (phone) المضيف جوه التطبيق: بيستنى مهمة من BankService (سطر JSON على مقبس داخلي) ⇒ وصلة المتصفح ⇒ tools/opsw/runner.mjs (نفس مشغّل جهاز المكتب) في خيط ⇒ أحداث + نتيجة.
'use strict';
const net = require('net'), path = require('path'), crypto = require('crypto'), { Worker } = require('worker_threads');
const E = process.env, HERE = __dirname, PW = path.join(HERE, 'node_modules/playwright-core'), relay = require('./relay.cjs');
let sock, wk = null, stopped = false;
const say = (o) => { try { sock.write(JSON.stringify(o) + '\n'); } catch { /* */ } };
const lines = (st, f) => { let b = ''; st.setEncoding('utf8'); st.on('data', (d) => { b += d; let i; while ((i = b.indexOf('\n')) >= 0) { const l = b.slice(0, i); b = b.slice(i + 1); if (l) f(l); } }); st.on('end', () => { if (b) f(b); }); };
function thread(file, argv, env, onLine) {
  return new Promise((ok) => {
    let err = ''; const t0 = Date.now();
    wk = new Worker(file, { argv, env, execArgv: ['--require', path.join(HERE, 'poly.cjs')], stdout: true, stderr: true }); lines(wk.stdout, onLine); lines(wk.stderr, onLine);
    wk.on('error', (e) => { err = String((e && e.message) || e).slice(0, 160); });
    wk.on('exit', (c) => { wk = null; setTimeout(() => ok({ rc: err ? 1 : c, err, ms: Date.now() - t0 }), 150); });
  });
}
async function finish(j, r) {   // قفل المهمة في السحابة بنفس المفتاح المؤقت (3 محاولات)
  if (E.SMP_DEBUG === '1' && j.test) return;
  for (let i = 0; i < 3; i++) { try { const x = await fetch(j.url + '/done', { method: 'POST', headers: { Authorization: 'Bearer ' + j.key, 'Content-Type': 'application/json' }, body: JSON.stringify({ ok: r.ok, rc: r.rc, ms: r.ms, err: r.err || '' }) }); if (x.status < 500) return; } catch { /* */ } await new Promise((z) => setTimeout(z, 1500 * (i + 1))); }
}
async function run(j) {
  stopped = false; const beat = () => fetch(j.url + '/beat', { method: 'POST', headers: { Authorization: 'Bearer ' + j.key, 'Content-Type': 'application/json' }, body: '{}' }).then((x) => x.json()).then((d) => { if (d && d.ok === false && j.kind === 'balance' && wk) { say({ ev: 'log', line: 'key ended' }); stopped = true; wk.terminate(); } }, () => {});   // المفتاح اتلغى ⇒ المزامنة تقف (التحويل ما يتقطعش في نصه)
  if (!j.test) beat(); const hb = j.test ? 0 : setInterval(beat, 30e3); const key = crypto.randomBytes(24).toString('hex'); let rel, r = { ok: false, rc: 1, err: 'host' };
  try {
    rel = await relay.start({ pw: PW, key, upstream: { socketPath: E.SMP_DEV }, trace: E.SMP_DEBUG === '1', log: (s) => say({ ev: 'log', line: 'relay ' + s }) });
    const env = { HOME: E.HOME, TMPDIR: E.TMPDIR, PATH: E.PATH || '', PLAYWRIGHT_BROWSERS_PATH: E.PLAYWRIGHT_BROWSERS_PATH, SMP_PW: PW, SMP_CDP: rel.url, SMP_CDP_KEY: key, PW_MODULE: path.join(HERE, 'pw_webview.cjs'), XLSX_MODULE: path.join(HERE, 'node_modules/xlsx'), SMP_PHONE: '1', SMP_CAI_OFF: String(j.tz ?? E.SMP_CAI_OFF ?? ''), SMP_POLY: E.SMP_POLY || '', OPSW_THREADS: '1' };
    if (E.SMP_DEBUG === '1' && j.test) {   // نسخة الاختبار بس: سكربت واحد ببيئة الاختبار
      const x = await thread(path.join(HERE, 'tools/bm', path.basename(j.test.script)), [], { ...j.test.env, ...env, ...(j.test.env.BM_PWDBG ? { DEBUG: 'pw:api' } : {}) }, (l) => say({ ev: 'out', line: l })); r = { ok: x.rc === 0, rc: x.rc, ms: x.ms, err: x.err };
    } else {
      for (const [k, v] of Object.entries(j.vars || {})) if (/^BM_[A-Z0-9_]{1,40}$/.test(k) && typeof v === 'string' && v.length <= 200) env[k] = v;
      Object.assign(env, { SB_URL: j.url, SB_KEY: j.key, OPSW_ALLOW_TRANSFER: '1', OPSW_BUDGET_MS: String((j.kind === 'transfer' ? 15 : 20) * 60e3) });
      let last = null; const argv = ['--kind', j.kind, '--args', JSON.stringify(j.args || {}), '--tools', path.join(HERE, 'tools'), '--worker', String(j.worker || 'ph:x')]; if (j.ref != null) argv.push('--ref', String(j.ref));
      const x = await thread(path.join(HERE, 'tools/opsw/runner.mjs'), argv, env, (l) => { try { const o = JSON.parse(l); if (o.ev === 'done') { last = o; return; } say(o); } catch { /* */ } });
      r = last ? { ok: last.ok, rc: last.rc, ms: last.ms, err: last.err } : { ok: x.rc === 0 && !x.err, rc: x.rc, ms: x.ms, err: x.err || (x.rc ? 'no-result' : '') }   /* المشغّل بيخرج 0 لما كله ينجح بس */;
    }
    if (stopped) r = { ...r, ok: false, err: 'stopped' };
  } catch (e) { r = { ok: false, rc: 1, err: String((e && e.message) || e).slice(0, 160) }; }
  clearInterval(hb); if (rel) rel.close(); await finish(j, r); say({ ev: 'done', id: j.id, kind: j.kind, ok: !!r.ok, rc: r.rc, ms: r.ms, err: r.err || undefined });
}
let busy = false;
sock = net.connect({ path: E.SMP_CTL }, () => say({ ev: 'up', node: process.version }));
sock.on('error', () => process.exit(4));
lines(sock, async (l) => {
  let m; try { m = JSON.parse(l); } catch { return; }
  if (m.c === 'stop') { stopped = true; if (wk) wk.terminate(); return; }
  if (m.c === 'run') { if (busy) return; busy = true; try { await run(m.job); } finally { busy = false; } }
});
process.on('uncaughtException', (e) => say({ ev: 'log', line: 'host ' + String(e && e.message).slice(0, 160) }));
setInterval(() => {}, 1 << 30);
