#!/usr/bin/env node
// (opsw963) اختبار لينكس لمشغّل «عامل العمليات» (runner.mjs) ضد البنك/القاعدة الوهميين — من غير أي اتصال حقيقي.
//   الاستخدام: PW_MODULE=/opt/node-tools/node_modules/playwright/index.js node tools/opsw/runner_test.mjs
//   بيثبت: الاستكشاف الكامل على mock_bank (claim ⇒ متصفح ⇒ finish ok) · crash السكربت ⇒ bm_job_finish(crash) · الأسرار (SB_KEY/JWT/hex64) مش في أي سطر ·
//          balance auto من غير مستحق ⇒ خروج من غير متصفح · حلقة rc 12/10 · التحويل من غير علامة المضيف ⇒ جاف إجباري · selftest guard ✔ · مدخلات ناقصة ⇒ 2.
import { spawn } from 'node:child_process';
import http from 'node:http';
import path from 'node:path'; import fs from 'node:fs'; import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { startMock, SECRET } from '../bm/mock_bank.mjs';
import { makeRedactor, parseArgs } from './runner.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url)); const RUNNER = path.join(HERE, 'runner.mjs');
let fails = 0; const ok = (c, m) => { if (!c) { fails++; console.log('  ✖ ' + m); } else console.log('  ✔ ' + m); };
const PW = process.env.PW_MODULE || '/opt/node-tools/node_modules/playwright/index.js';

function run(args, extraEnv = {}) {
  return new Promise((done) => {
    const p = spawn(process.execPath, [RUNNER, ...args], { env: { ...process.env, PW_MODULE: PW, GITHUB_ACTIONS: '', ...extraEnv }, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = ''; p.stdout.on('data', (d) => (out += d)); p.stderr.on('data', (d) => (err += d));
    p.on('exit', (code) => { const ev = out.split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return { ev: 'bad', l }; } }); done({ code, out, err, ev, done: ev.find((e) => e.ev === 'done') || {} }); });
  });
}
/** فولدر tools وهمي فيه سكربت واحد بالاسم المطلوب */
function fakeTools(rel, body) { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'opsw-t-')); fs.mkdirSync(path.join(d, path.dirname(rel)), { recursive: true }); fs.writeFileSync(path.join(d, rel), body); return d; }
/** قاعدة وهمية صغيرة: بترد على rpc بالاسم من الجدول وبتسجّل النداءات */
function miniDb(table) {
  const calls = [];
  const srv = http.createServer(async (req, res) => { let b = ''; for await (const c of req) b += c; const fn = req.url.split('/').pop(); calls.push({ fn, body: b ? JSON.parse(b) : null, auth: req.headers.authorization }); const r = table[fn]; res.writeHead(r ? 200 : 404, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(r || { code: 'PGRST202' })); });
  return new Promise((r) => srv.listen(0, '127.0.0.1', () => r({ port: srv.address().port, calls, close: () => new Promise((x) => srv.close(x)) })));
}

(async () => {
  console.log('▶ unit: parseArgs + redactor');
  const a = parseArgs(['--kind', 'vat', '--ref', '7', '--dry', '--args', '{"x":1}']); ok(a.kind === 'vat' && a.ref === '7' && a.dry === '1' && a.args === '{"x":1}', 'parseArgs');
  const red = makeRedactor({ SB_KEY: 'service-role-secret-123', BM_PASS: 'pw-secret-9', SHORT: 'ab', NAME: 'not-a-secret-value' });
  const t = red('key=service-role-secret-123 pw=pw-secret-9 jwt=eyJhbGciOiJIUzI1NiJ9.eyJhIjoxfQ.c2lnbmF0dXJl hash=' + 'a'.repeat(64) + ' name=not-a-secret-value');
  ok(!t.includes('service-role-secret-123') && !t.includes('pw-secret-9') && !t.includes('eyJ') && !t.includes('a'.repeat(64)) && t.includes('not-a-secret-value'), 'الحاجب بيشيل الأسرار والـJWT والهاش ويسيب الباقي');

  console.log('▶ explore على البنك الوهمي (claim ⇒ متصفح ⇒ finish ok)');
  { const m = await startMock({ mode: 'ok', kind: 'explore' });
    const r = await run(['--kind', 'explore', '--ref', '7', '--tools', path.join(HERE, '..'), '--worker', 'pc:TEST'], { SB_URL: `http://127.0.0.1:${m.port}`, SB_KEY: 'mock-service-key', BM_DRY: '1' });
    await m.close();
    ok(r.code === 0 && r.done.ok === true && r.done.rc === 0, 'خرج 0 و done ok (' + JSON.stringify(r.done) + ')');
    ok(m.st.finish && m.st.finish.p_st === 'ok', 'bm_job_finish ok من السكربت نفسه');
    ok(m.st.claimed === 1 && m.st.cred === 1, 'claim + cred مرة واحدة');
    ok(r.ev.some((e) => e.ev === 'start' && e.kind === 'explore' && e.worker === 'pc:TEST') && r.ev.some((e) => e.ev === 'child' && e.script === 'bm/bank_probe.mjs') && r.ev.some((e) => e.ev === 'exit' && e.rc === 0), 'أحداث start/child/exit');
    ok(!r.ev.some((e) => e.ev === 'bad'), 'كل السطور JSON سليم');
    const vals = [SECRET.user, SECRET.pw, SECRET.token, SECRET.acct, SECRET.iban, 'mock-service-key'];
    ok(!vals.some((v) => r.out.includes(v)), 'مفيش أسرار/قيم في المخرجات');
    const claim = m.st.posts; ok(Array.isArray(claim), 'mock state سليم'); }

  console.log('▶ crash السكربت ⇒ bm_job_finish(crash)');
  { const m = await startMock({ mode: 'ok', kind: 'explore' });
    const tools = fakeTools('bm/bank_probe.mjs', "console.log('boom ' + process.env.SB_KEY + ' eyJhbGciOiJIUzI1NiJ9.eyJhIjoxfQ.c2lnbmF0dXJl'); process.exit(3);");
    const r = await run(['--kind', 'probe', '--ref', '7', '--tools', tools], { SB_URL: `http://127.0.0.1:${m.port}`, SB_KEY: 'mock-service-key' });
    await m.close(); fs.rmSync(tools, { recursive: true, force: true });
    ok(r.code === 1 && r.done.ok === false && r.done.rc === 3, 'خرج 1 و rc=3 (' + JSON.stringify(r.done) + ')');
    ok(m.st.finish && m.st.finish.p_st === 'failed' && m.st.finish.p_stop === 'crash' && m.st.finish.p_id === 7, 'bm_job_finish(crash) اتنادى بالرقم الصح');
    const logLine = r.ev.find((e) => e.ev === 'log' && e.line.startsWith('boom'));
    ok(logLine && !logLine.line.includes('mock-service-key') && !logLine.line.includes('eyJ') && logLine.line.includes('…'), 'سطر السكربت اتحجب فيه المفتاح والـJWT'); }

  console.log('▶ vat crash ⇒ vat_job_done(crash) · guard_test الحقيقي بيعدّي');
  { const db = await miniDb({ vat_job_done: { ok: true } });
    const tools = fakeTools('vat/vat_return.mjs', 'process.exit(7);'); fs.copyFileSync(path.join(HERE, '..', 'vat', 'guard_test.mjs'), path.join(tools, 'vat', 'guard_test.mjs')); fs.copyFileSync(path.join(HERE, '..', 'vat', 'guard.mjs'), path.join(tools, 'vat', 'guard.mjs'));
    const r = await run(['--kind', 'vat', '--ref', '21', '--tools', tools], { SB_URL: `http://127.0.0.1:${db.port}`, SB_KEY: 'k-service-key-x' });
    await db.close(); fs.rmSync(tools, { recursive: true, force: true });
    ok(r.code === 1 && r.done.rc === 7, 'vat crash ⇒ خرج 1 rc=7 (' + JSON.stringify(r.done) + ')');
    ok(r.ev.filter((e) => e.ev === 'child').map((e) => e.script).join(',') === 'vat/guard_test.mjs,vat/vat_return.mjs', 'guard_test الأول ثم vat_return');
    const c = db.calls.find((x) => x.fn === 'vat_job_done'); ok(c && c.body.p_id === 21 && c.body.p_st === 'failed' && c.body.p_stop === 'crash' && c.auth === 'Bearer k-service-key-x', 'vat_job_done(crash) بمفتاح الخدمة'); }

  console.log('▶ balance auto من غير مستحق ⇒ خروج من غير أي سكربت · حلقة rc 12 ⇒ انتظار ⇒ rc 10 ⇒ وقوف');
  { const db = await miniDb({ bm_balance_due: { due: false, why: 'sched' } });
    const r = await run(['--kind', 'balance', '--args', '{"auto":"1"}', '--tools', '/nonexistent/tools'], { SB_URL: `http://127.0.0.1:${db.port}`, SB_KEY: 'k-service-key-x' });
    await db.close();
    ok(r.code === 0 && r.done.ok === true && r.done.note === 'nothing-due' && !r.ev.some((e) => e.ev === 'child'), 'nothing due ⇒ ok من غير متصفح (' + JSON.stringify(r.done) + ')');
    const tools = fakeTools('bm/bank_balance.mjs', "import fs from 'node:fs';const f=process.env.OPSW_T+'/n';const n=fs.existsSync(f)?+fs.readFileSync(f,'utf8'):0;fs.writeFileSync(f,String(n+1));console.log('prefix='+process.env.BM_RUN_PREFIX+' wait='+process.env.BM_WAIT_MAX+' run='+process.env.GITHUB_RUN_ID);if(n===0){fs.writeFileSync(process.env.BM_WAIT_FILE,'1');process.exit(12);} if(n===1){process.exit(0);} process.exit(10);");
    const tdir = fs.mkdtempSync(path.join(os.tmpdir(), 'opsw-n-'));
    const r2 = await run(['--kind', 'balance', '--tools', tools, '--worker', 'pc:W1'], { SB_URL: 'http://127.0.0.1:1', SB_KEY: 'k-service-key-x', OPSW_T: tdir });
    fs.rmSync(tools, { recursive: true, force: true }); fs.rmSync(tdir, { recursive: true, force: true });
    const exits = r2.ev.filter((e) => e.ev === 'exit').map((e) => e.rc);
    ok(r2.code === 0 && exits.join(',') === '12,0,10' && r2.done.note === 'logins=1 waits=1', 'الحلقة: 12 (انتظار 1 ث) ⇒ 0 (دخول) ⇒ 10 (وقوف) ⇒ ok (' + exits + ' · ' + r2.done.note + ')');
    ok(r2.ev.some((e) => e.ev === 'log' && e.line === 'waiting 1s (#1)'), 'سطر الانتظار');
    ok(r2.ev.some((e) => e.ev === 'log' && e.line.includes('prefix=manual:') && e.line.includes('wait=300') && e.line.includes('run=pc-W1-')), 'يدوي ⇒ manual: + BM_WAIT_MAX=300 + GITHUB_RUN_ID=pc-…'); }

  console.log('▶ التحويل من غير علامة المضيف ⇒ جاف إجباري · بالعلامة ⇒ حقيقي · dry صريح يفضل جاف');
  { const tools = fakeTools('bm/bank_transfer.mjs', "console.log('dry='+process.env.BM_TF_DRYRUN+' submit='+(process.env.BM_TF_SUBMIT||'-')+' job='+process.env.JOB_ID); process.exit(0);");
    const db = await miniDb({});
    const r1 = await run(['--kind', 'transfer', '--ref', '55', '--tools', tools], { SB_URL: `http://127.0.0.1:${db.port}`, SB_KEY: 'k-service-key-x', BM_TF_SUBMIT: '1' });
    const r2 = await run(['--kind', 'transfer', '--ref', '55', '--tools', tools], { SB_URL: `http://127.0.0.1:${db.port}`, SB_KEY: 'k-service-key-x', BM_TF_SUBMIT: '1', OPSW_ALLOW_TRANSFER: '1' });
    const r3 = await run(['--kind', 'transfer', '--ref', '55', '--args', '{"dry":true}', '--tools', tools], { SB_URL: `http://127.0.0.1:${db.port}`, SB_KEY: 'k-service-key-x', BM_TF_SUBMIT: '1', OPSW_ALLOW_TRANSFER: '1' });
    const r4 = await run(['--kind', 'transfer', '--tools', tools], { SB_URL: `http://127.0.0.1:${db.port}`, SB_KEY: 'k-service-key-x' });
    await db.close(); fs.rmSync(tools, { recursive: true, force: true });
    const line = (r) => (r.ev.find((e) => e.ev === 'log' && e.line.startsWith('dry=')) || {}).line || '';
    ok(line(r1) === 'dry=1 submit=- job=55' && r1.ev.some((e) => e.ev === 'log' && e.line.includes('forced dry-run')), 'من غير العلامة ⇒ BM_TF_DRYRUN=1 و BM_TF_SUBMIT فاضي (' + line(r1) + ')');
    ok(line(r2) === 'dry=0 submit=1 job=55', 'بالعلامة ⇒ حقيقي (' + line(r2) + ')');
    ok(line(r3) === 'dry=1 submit=- job=55', 'dry صريح ⇒ جاف حتى مع العلامة (' + line(r3) + ')');
    ok(r4.code === 1 && r4.done.err === 'bad job id' && db.calls.length === 0, 'من غير رقم مهمة ⇒ فشل من غير أي نداء');
    ok(db.calls.length === 0, 'نجاح السكربت ⇒ مفيش bm_job_finish من المشغّل'); }

  console.log('▶ selftest guard (الحقيقي) · مدخلات ناقصة ⇒ 2 · نوع غريب ⇒ 2');
  { const r = await run(['--kind', 'selftest', '--args', '{"which":"guard"}', '--tools', path.join(HERE, '..')]);
    ok(r.code === 0 && r.done.ok === true && r.ev.some((e) => e.ev === 'child' && e.script === 'vat/guard_test.mjs'), 'selftest guard ✔ (' + JSON.stringify(r.done) + ')');
    const r2 = await run(['--kind', 'probe', '--ref', '1'], { SB_URL: '', SB_KEY: '' });
    ok(r2.code === 2 && String(r2.done.err).startsWith('missing env'), 'SB_URL/SB_KEY ناقصين ⇒ 2 (' + r2.done.err + ')');
    const r3 = await run(['--kind', 'nuke'], { SB_URL: 'http://127.0.0.1:1', SB_KEY: 'k-service-key-x' });
    ok(r3.code === 2 && r3.done.err === 'unknown kind', 'نوع غريب ⇒ 2');
    const r4 = await run(['--kind', 'selftest', '--args', '{"which":"nope"}']);
    ok(r4.code === 1 && r4.done.err === 'unknown selftest', 'selftest غريب ⇒ 1'); }

  console.log(fails ? `✖ ${fails} failed` : '✔ all passed'); process.exit(fails ? 1 : 0);
})();
