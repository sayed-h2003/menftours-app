#!/usr/bin/env node
// (opsw963 · V4.963) «عامل العمليات» — مشغّل المهام المشترك: نفس خطوات workflows الريبو العام (bank-balance / bank-transfer / bank-probe / vat-return) بس كعملية Node محلية.
//   برنامج الويندوز (Mirror.Core/OpsWorker.cs) بيشغّله: node runner.mjs --kind <balance|transfer|vat|probe|explore|selftest> [--ref N] [--args JSON] [--tools DIR] [--worker pc:x]
//   البيئة من المضيف (مخزن DPAPI): SB_URL + SB_KEY (مفتاح الخدمة — نفس أسماء الـworkflows) + PW_MODULE + XLSX_MODULE + متغيّرات BM_* الاختيارية.
//   المخرجات: سطر JSON لكل حدث على stdout ({ev:'start'|'child'|'log'|'exit'|'done'}) — كل سطر بيعدّي على الحاجب (redact): قيم الأسرار من البيئة + JWT + hex64 ⇒ «…».
//   الخروج: 0 = المهمة اتعملت (حتى لو السكربت وقف بسبب مفهوم زي 10/11) · 1 = فشل · 2 = مدخلات ناقصة. أي crash للسكربت قبل ما يكتب نتيجته ⇒ bm_job_finish/vat_job_done (crash) زي خطوة «Mark job failed».
//   الحارس: التحويل الحقيقي ما بيتشغّلش إلا لو المضيف بعت OPSW_ALLOW_TRANSFER=1 (العلامة من الشاشة) — غير كده بيتحوّل جاف (BM_TF_DRYRUN=1) ومفيش OTP. ومفيش أي تغيير في نموذج OTP/التأكيد (كله في القاعدة والسكربت).
//   selftest: اختبارات tools/bm و tools/vat على البنك/الموقع الوهميين (من غير أي اتصال حقيقي) — زرار «تشغيل الآن (تجربة)».
import { spawn } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const SELF = fileURLToPath(import.meta.url), HERE = path.dirname(SELF);
const argv = parseArgs(process.argv.slice(2));
const KIND = String(argv.kind || '');
const REF = argv.ref !== undefined ? Number(argv.ref) : null;
let ARGS = {}; try { ARGS = argv.args ? JSON.parse(String(argv.args)) : {}; } catch { ARGS = {}; }
const TOOLS = path.resolve(String(argv.tools || path.join(HERE, '..')));   // فولدر tools/ (فيه bm/ و vat/)
const WORKER = String(argv.worker || 'pc:local').replace(/[^A-Za-z0-9_.:-]/g, '').slice(0, 40);
const env = process.env;

export function parseArgs(a) { const o = {}; for (let i = 0; i < a.length; i++) { const k = a[i]; if (k.startsWith('--')) { const n = k.slice(2); const v = a[i + 1] !== undefined && !String(a[i + 1]).startsWith('--') ? a[++i] : '1'; o[n] = v; } } return o; }

// ── الحاجب: قيم الأسرار من البيئة (أسماء فيها KEY/TOKEN/PASS/SECRET أو SB_KEY) + JWT + hex64 ──
export function makeRedactor(e) {
  const vals = Object.entries(e).filter(([k, v]) => /(KEY|TOKEN|PASS|SECRET|PWD)/i.test(k) && typeof v === 'string' && v.length >= 8).map(([, v]) => v).sort((x, y) => y.length - x.length);
  const rx = [/eyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]{5,}/g, /\b[a-f0-9]{64}\b/g];
  return (s) => { let t = String(s ?? ''); for (const v of vals) t = t.split(v).join('…'); for (const r of rx) t = t.replace(r, '…'); return t; };
}
const redact = makeRedactor(env);
const emit = (o) => { process.stdout.write(redact(JSON.stringify(o)) + '\n'); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function rpc(fn, body) {
  const base = String(env.SB_URL || '').replace(/\/+$/, ''), key = env.SB_KEY || '';
  if (!base || !key) return { ok: false, data: null, status: 0 };
  const ac = new AbortController(); const t = setTimeout(() => ac.abort(), 20000);
  try {
    const r = await fetch(`${base}/rest/v1/rpc/${fn}`, { method: 'POST', signal: ac.signal, headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
    let d = null; try { d = await r.json(); } catch { /* */ }
    return { ok: r.ok, status: r.status, data: d };
  } catch { return { ok: false, status: 0, data: null }; } finally { clearTimeout(t); }
}

/** (phone) الموبايل ما بيسمحش بعمليات فرعية ⇒ نفس السكربت في خيط (worker) — نفس النتيجة {rc, ms, err}. */
async function runThread(script, extraEnv, timeoutMs, onLine) {
  const { Worker } = await import('node:worker_threads');
  return new Promise((done) => {
    const t0 = Date.now(); let err = '', killed = false;
    const w = new Worker(script, { execArgv: process.execArgv, env: { ...env, ...extraEnv }, stdout: true, stderr: true });
    for (const st of [w.stdout, w.stderr]) { let b = ''; st.setEncoding('utf8'); st.on('data', (d) => { b += d; let i; while ((i = b.indexOf('\n')) >= 0) { const l = b.slice(0, i); b = b.slice(i + 1); if (l) onLine?.(l); } }); }
    const tm = setTimeout(() => { killed = true; w.terminate(); }, timeoutMs);
    w.on('error', (e) => { err = String((e && e.message) || e).slice(0, 120); });
    w.on('exit', (c) => { clearTimeout(tm); setTimeout(() => done({ rc: killed ? -1 : err ? 1 : c, ms: Date.now() - t0, err: killed ? 'timeout' : err }), 100); });
  });
}

/** تشغيل سكربت واحد: stdout/stderr ⇒ أحداث log (محجوبة) ⇒ rc. مهلة قاسية بتقتل العملية (شجرة). */
export function runChild(script, extraEnv, timeoutMs, { nodeExe = process.execPath, cwd, onLine } = {}) {
  if (env.OPSW_THREADS === '1') return runThread(script, extraEnv, timeoutMs, onLine);
  return new Promise((done) => {
    const t0 = Date.now();
    let p;
    try { p = spawn(nodeExe, [script], { env: { ...env, ...extraEnv }, cwd: cwd || path.dirname(script), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }); }
    catch (e) { return done({ rc: -2, ms: 0, err: 'spawn: ' + String(e && e.message || e).slice(0, 120) }); }
    let buf = '', killed = false;
    const feed = (d) => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i).replace(/\r$/, ''); buf = buf.slice(i + 1); if (line) onLine?.(line); } };
    p.stdout.on('data', feed); p.stderr.on('data', feed);
    const tm = setTimeout(() => { killed = true; try { process.platform === 'win32' ? spawn('taskkill', ['/pid', String(p.pid), '/T', '/F'], { windowsHide: true }) : p.kill('SIGKILL'); } catch { /* */ } }, timeoutMs);
    p.on('error', (e) => { clearTimeout(tm); done({ rc: -2, ms: Date.now() - t0, err: 'spawn: ' + String(e && e.message || e).slice(0, 120) }); });
    p.on('exit', (code, sig) => { clearTimeout(tm); if (buf) onLine?.(buf); done({ rc: killed ? -1 : (code ?? (sig ? 1 : 0)), ms: Date.now() - t0, err: killed ? 'timeout' : (sig ? 'signal ' + sig : '') }); });
  });
}

const LOG_MAX = 400; let logN = 0;
const onLine = (line) => { if (++logN <= LOG_MAX) emit({ ev: 'log', line: line.slice(0, 300) }); else if (logN === LOG_MAX + 1) emit({ ev: 'log', line: '… (باقي السطور اتحجب)' }); };
const script = (rel) => path.join(TOOLS, rel);
const runId = () => 'pc-' + WORKER.replace(/^pc:/, '') + '-' + (REF || Date.now().toString(36));
const common = () => ({ GITHUB_ACTIONS: '', GITHUB_RUN_ID: runId(), BM_RUN_PREFIX: '' });

// ── الأنواع ──
async function balance() {
  // (bank-balance.yml) auto=1 ⇒ سؤال رخيص bm_balance_due ⇒ مفيش مستحق ⇒ خروج من غير متصفح · يدوي ⇒ manual: + انتظار بشرط (BM_WAIT_MAX 300)
  const auto = String(ARGS.auto || '') === '1';
  if (auto) {
    const r = await rpc('bm_balance_due', {});
    const d = r.data && r.data.due;
    if (d === false) { emit({ ev: 'log', line: 'nothing due (' + String(r.data.why || '') + ')' }); return { ok: true, rc: 0, note: 'nothing-due' }; }
  }
  const waitFile = path.join(os.tmpdir(), 'opsw_bm_wait_' + process.pid);
  const ex = { ...common(), BM_RUN_PREFIX: auto ? '' : 'manual:', BM_WAIT_FILE: waitFile, BM_WAIT_MAX: auto ? (env.BM_WAIT_MAX || '') : (env.BM_WAIT_MAX || '300'), BM_BAL_T0: String(Date.now()), BM_TXSCAN_IN: env.BM_TXSCAN_IN || '1' };
  let fail = 0, logins = 0, waits = 0, waited = 0, last = 0;
  const t0 = Date.now(), budget = Number(env.OPSW_BUDGET_MS) || 75 * 60e3;
  for (let i = 1; i <= 16; i++) {
    if (Date.now() - t0 > budget) { emit({ ev: 'log', line: 'budget reached' }); break; }
    try { fs.rmSync(waitFile, { force: true }); } catch { /* */ }
    emit({ ev: 'child', script: 'bm/bank_balance.mjs', i });
    const r = await runChild(script('bm/bank_balance.mjs'), ex, Math.max(60e3, budget - (Date.now() - t0)), { onLine });
    last = r.rc; emit({ ev: 'exit', rc: r.rc, ms: r.ms, err: r.err || undefined });
    if (r.rc === 12) {
      let w = 30; try { w = Number(String(fs.readFileSync(waitFile, 'utf8')).replace(/\D/g, '')) || 30; } catch { /* */ } if (w > 300) w = 300;
      if (waits >= 14 || waited + w > 1200) { emit({ ev: 'log', line: `wait limit (waits=${waits} waited=${waited}s)` }); break; }
      waits++; waited += w + 5; emit({ ev: 'log', line: `waiting ${w}s (#${waits})` }); await sleep((w + 5) * 1000); continue;
    }
    if (r.rc === 10 || r.rc === 11) { emit({ ev: 'log', line: 'no more logins (rc=' + r.rc + ')' }); if (r.rc === 11) fail = 1; break; }
    if (r.rc !== 0) fail = 1;
    logins++; if (logins >= 6) break;
    await sleep(3000);
  }
  try { fs.rmSync(waitFile, { force: true }); } catch { /* */ }
  return { ok: fail === 0, rc: last, note: `logins=${logins} waits=${waits}` };
}

async function transfer() {
  // (bank-transfer.yml) JOB_ID + dry ⇒ BM_TF_DRYRUN=1 و BM_TF_SUBMIT فاضي · الحقيقي محتاج علامة المضيف OPSW_ALLOW_TRANSFER=1 وإلا بيتحوّل جاف
  if (!Number.isInteger(REF) || REF <= 0) return { ok: false, rc: 2, err: 'bad job id' };
  const wantDry = ARGS.dry === true || String(ARGS.dry) === '1';
  const allowed = env.OPSW_ALLOW_TRANSFER === '1';
  const dry = wantDry || !allowed;
  if (!wantDry && !allowed) emit({ ev: 'log', line: 'transfer kind not enabled on this device ⇒ forced dry-run (no submit, no OTP)' });
  const ex = { ...common(), JOB_ID: String(REF), BM_TF_DRYRUN: dry ? '1' : '0', BM_TF_T0: String(Date.now()), BM_TF_SUBMIT: dry ? '' : (env.BM_TF_SUBMIT || ''), BM_TF_ACH: env.BM_TF_ACH || '1' };
  emit({ ev: 'child', script: 'bm/bank_transfer.mjs', dry });
  const r = await runChild(script('bm/bank_transfer.mjs'), ex, Number(env.OPSW_BUDGET_MS) || 15 * 60e3, { onLine });
  emit({ ev: 'exit', rc: r.rc, ms: r.ms, err: r.err || undefined });
  if (r.rc !== 0) await rpc('bm_job_finish', { p_id: REF, p_st: 'failed', p_stop: 'crash', p_sum: 'عامل الجهاز وقف قبل ما يكتب النتيجة', p_report: null });
  return { ok: r.rc === 0, rc: r.rc, err: r.err };
}

async function vat() {
  // (vat-return.yml) guard_test من غير شبكة ⇒ vat_return.mjs بـ JOB_ID ⇒ crash ⇒ vat_job_done
  if (!Number.isInteger(REF) || REF <= 0) return { ok: false, rc: 2, err: 'bad job id' };
  emit({ ev: 'child', script: 'vat/guard_test.mjs' });
  const g = await runChild(script('vat/guard_test.mjs'), { ...common() }, 120e3, { onLine: () => {} });
  emit({ ev: 'exit', rc: g.rc, ms: g.ms });
  if (g.rc !== 0) { await rpc('vat_job_done', { p_id: REF, p_st: 'failed', p_stop: 'crash', p_sum: 'اختبار الحارس فشل على الجهاز', p_report: null }); return { ok: false, rc: g.rc, err: 'guard_test failed' }; }
  emit({ ev: 'child', script: 'vat/vat_return.mjs' });
  const r = await runChild(script('vat/vat_return.mjs'), { ...common(), JOB_ID: String(REF) }, Number(env.OPSW_BUDGET_MS) || 15 * 60e3, { onLine });
  emit({ ev: 'exit', rc: r.rc, ms: r.ms, err: r.err || undefined });
  if (r.rc !== 0) await rpc('vat_job_done', { p_id: REF, p_st: 'failed', p_stop: 'crash', p_sum: 'عامل الجهاز وقف قبل ما يكتب النتيجة', p_report: null });
  return { ok: r.rc === 0, rc: r.rc, err: r.err };
}

async function probe() {
  // (bank-probe.yml) JOB_ID + forms ⇒ bank_probe.mjs ⇒ crash ⇒ bm_job_finish
  if (!Number.isInteger(REF) || REF <= 0) return { ok: false, rc: 2, err: 'bad job id' };
  const forms = ARGS.forms === true || String(ARGS.forms) === '1';
  emit({ ev: 'child', script: 'bm/bank_probe.mjs', forms });
  const r = await runChild(script('bm/bank_probe.mjs'), { ...common(), JOB_ID: String(REF), BM_FORMS: forms ? '1' : '0' }, Number(env.OPSW_BUDGET_MS) || 15 * 60e3, { onLine });
  emit({ ev: 'exit', rc: r.rc, ms: r.ms, err: r.err || undefined });
  if (r.rc !== 0) await rpc('bm_job_finish', { p_id: REF, p_st: 'failed', p_stop: 'crash', p_sum: 'عامل الجهاز وقف قبل ما يكتب النتيجة', p_report: null });
  return { ok: r.rc === 0, rc: r.rc, err: r.err };
}

export const SELFTESTS = { guard: 'vat/guard_test.mjs', probe: 'bm/dryrun_test.mjs', balance: 'bm/bm_balance_dryrun.mjs', transfer: 'bm/transfer_dryrun.mjs', vat: 'vat/dryrun_test.mjs', explore: 'vat/explore_test.mjs' };
async function selftest() {
  // اختبارات على الوهمي بس — من غير SB_URL/SB_KEY (الاختبارات بتعمل قاعدتها الوهمية بنفسها)
  const which = String(ARGS.which || 'guard'); const rel = SELFTESTS[which];
  if (!rel) return { ok: false, rc: 2, err: 'unknown selftest' };
  emit({ ev: 'child', script: rel });
  const r = await runChild(script(rel), { ...common(), SB_URL: '', SB_KEY: '' }, Number(env.OPSW_BUDGET_MS) || 12 * 60e3, { onLine });
  emit({ ev: 'exit', rc: r.rc, ms: r.ms, err: r.err || undefined });
  return { ok: r.rc === 0, rc: r.rc, err: r.err };
}

async function main() {
  const t0 = Date.now();
  const need = KIND === 'selftest' ? ['PW_MODULE'] : ['SB_URL', 'SB_KEY', 'PW_MODULE'];
  const missing = need.filter((k) => !env[k]);
  emit({ ev: 'start', kind: KIND, ref: REF, args: ARGS, worker: WORKER, tools: TOOLS, node: process.version });
  if (!['balance', 'transfer', 'vat', 'probe', 'explore', 'selftest'].includes(KIND)) { emit({ ev: 'done', ok: false, rc: 2, ms: 0, err: 'unknown kind' }); return 2; }
  if (missing.length) { emit({ ev: 'done', ok: false, rc: 2, ms: 0, err: 'missing env: ' + missing.join(',') }); return 2; }
  let r;
  try { r = await ({ balance, transfer, vat, probe, explore: probe, selftest })[KIND](); }
  catch (e) { r = { ok: false, rc: 1, err: String(e && e.message || e).slice(0, 160) }; }
  emit({ ev: 'done', ok: !!r.ok, rc: r.rc ?? (r.ok ? 0 : 1), ms: Date.now() - t0, err: r.ok ? undefined : (r.err || 'failed'), note: r.note });
  return r.ok ? 0 : 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === SELF) {
  const out = env.OPSW_THREADS === '1' ? 400 : 0;   // جوه خيط: process.exit بيرمي آخر سطور stdout ⇒ مهلة قصيرة لحد ما سطر done يوصل
  main().then(async (c) => { if (out) await sleep(out); process.exit(c); }, (e) => { emit({ ev: 'done', ok: false, rc: 1, ms: 0, err: 'fatal ' + String(e && e.message || e).slice(0, 160) }); process.exit(1); });
}
