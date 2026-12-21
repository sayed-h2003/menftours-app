#!/usr/bin/env node
// اختبار bank_transfer.mjs محلياً ضد بنك + قاعدة وهميين (mock_bank.startTransferMock) — من غير أي اتصال بالبنك أو القاعدة.
// الاستخدام: PW_MODULE=/path/to/playwright/index.js node tools/bm/transfer_dryrun.mjs
// بيثبت: مفيش تقديم من غير OTP · الـOTP بيتاخد مرة واحدة وبيتبعت في طلب واحد بس · الحارس بيمنع أي POST تاني (رسوم السويفت/تقديم من الصفحة) ·
//        المفتاح مقفول (env/p2/مسار مش معروف) ⇒ وقوف قبل طلب الـOTP · الخروج دايماً · مفيش قيم (OTP/حسابات/مبالغ/بيانات دخول) في المخرجات ولا التقرير.
import { spawn } from 'node:child_process';
import path from 'node:path';
import { startTransferMock, TSECRET as T } from './mock_bank.mjs';
import * as L from './lib.mjs';

const HERE = path.dirname(new URL(import.meta.url).pathname);
let fails = 0;
const ok = (c, m) => { if (!c) { fails++; console.log('  ✖ ' + m); } else console.log('  ✔ ' + m); };
const VALUES = [T.user, T.pw, T.token, T.cif, T.from, T.ibmAcct, T.ibmNick, T.ibmName, T.achAcct, T.achName, String(T.amount), T.reason, T.otp, T.ref];
const noValues = (txt, label) => { const hit = VALUES.filter((v) => txt.includes(v)); ok(!hit.length, label + ' — مفيهوش قيم' + (hit.length ? ' (لقى ' + hit.length + ')' : '')); };
const EP = { BM_TF_DRY_EP_IBM: 'inside-transfer/dry-ibm', BM_TF_DRY_EP_ACH: 'outside-transfer/dry-ach' };

function run(port, extraEnv = {}) {
  return new Promise((done) => {
    const p = spawn(process.execPath, [path.join(HERE, 'bank_transfer.mjs')], { env: { ...process.env, SB_URL: `http://127.0.0.1:${port}`, SB_KEY: 'mock-service-key', JOB_ID: '9', BM_DRY: '1', BM_TF_SUBMIT: '', BM_TF_DRY_EP_IBM: '', BM_TF_DRY_EP_ACH: '', ...extraEnv }, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = ''; p.stdout.on('data', (d) => (out += d)); p.stderr.on('data', (d) => (out += d));
    p.on('exit', (code) => done({ code, out }));
  });
}
async function scenario(name, sc, env, check) {
  console.log('▶ ' + name);
  const m = await startTransferMock(sc);
  const r = await run(m.port, env);
  await m.close();
  const st = m.st, f = st.finish || {}, rep = f.p_report || {};
  noValues(r.out, 'المخرجات');
  noValues(JSON.stringify(f), 'التقرير + الملخص');
  ok(st.violations.length === 0, 'مفيش طلب ممنوع وصل للبنك' + (st.violations.length ? ' ' + JSON.stringify(st.violations) : ''));
  ok(!st.posts.includes('POST /api/corporate/outside-transfer/ipn/calculateSwiftFees'), 'رسوم السويفت (POST) ما وصلتش');
  ok(st.logout === 1 && rep.logout && rep.logout.verified === 'yes', 'الخروج اتنادى مرة والجلسة اترفضت بعده (' + JSON.stringify(rep.logout || {}) + ')');
  ok(st.claimed === 1, 'claim مرة واحدة');
  if (process.env.TF_VERBOSE) console.log(r.out);
  await check({ r, st, f, rep, states: st.states.map((s) => s.s) });
}

(async () => {
  console.log('▶ unit: armOnce/armedOk + الحارس');
  const O = 'https://bank.example';
  const a = L.armOnce('/bmonlinebusiness/api/corporate/inside-transfer/x-submit');
  ok(a.valid && L.armedOk(a, 'POST', O + '/bmonlinebusiness/api/corporate/inside-transfer/x-submit', O), 'التسليح بيسمح بأول طلب');
  ok(!L.armedOk(a, 'POST', O + '/bmonlinebusiness/api/corporate/inside-transfer/x-submit', O), 'تاني طلب ممنوع (مرة واحدة بس)');
  const b = L.armOnce('/api/corporate/outside-transfer/ach');
  ok(!L.armedOk(b, 'POST', O + '/api/corporate/outside-transfer/other', O) && !L.armedOk(b, 'POST', 'https://evil.example/api/corporate/outside-transfer/ach', O)
    && !L.armedOk(b, 'PUT', O + '/api/corporate/outside-transfer/ach', O) && !L.armedOk(b, 'POST', O + '/api/corporate/outside-transfer/ach?x=1', O), 'مسار/موقع/طريقة/query مختلفين ممنوعين');
  ok(L.armedOk(b, 'POST', O + '/api/corporate/outside-transfer/ach', O), 'وبعدهم الطلب الصح لسه مسموح مرة');
  ok(!L.armOnce('/api/corporate/authentication/auth').valid && !L.armOnce('/api/corporate/non-financial/beneficiaries/add').valid && !L.armOnce('/api/corporate/inside-transfer/../x').valid, 'مسار مش تحويل ما ينفعش يتسلّح');
  const c = L.armOnce('/api/corporate/inside-transfer/own'); c.at -= 31000;
  ok(!L.armedOk(c, 'POST', O + '/api/corporate/inside-transfer/own', O), 'التسليح بينتهي بعد 30 ث');
  ok(!L.guard('POST', O + '/api/corporate/inside-transfer/own', O).ok && !L.guard('POST', O + '/api/corporate/outside-transfer/ipn/calculateSwiftFees', O).ok, 'الحارس العادي لسه بيمنع التحويل ورسوم السويفت');

  await scenario('مهمة «تحديث المستفيدين» بس', { mode: 'benef' }, { BM_TF_SUBMIT: '1', ...EP }, ({ st, f, states }) => {
    ok(f.p_st === 'ok', 'الحالة ok (' + f.p_st + ' ' + (f.p_stop || '') + ')');
    ok(st.benef && st.benef.p_rows.length === 2 && st.benef.p_login === 1, 'المستفيدين (2) اتبعتوا للقاعدة');
    const ach = st.benef.p_rows.find((x) => x.kind === 'ach');
    ok(ach && ach.bank_code === '0003' && ach.acct === T.achAcct && ach.id === 'B-ACH-2', 'شكل صف ACH (كود البنك/الحساب/المعرّف)');
    ok(!states.length && st.takes === 0 && !st.submits.length, 'مفيش otp_wait ولا OTP ولا تقديم');
  });

  await scenario('مفتاح البيئة مقفول (BM_TF_SUBMIT مش 1) ⇒ وقوف قبل طلب OTP', { mode: 'tx', kind: 'ibm', otp: T.otp }, { ...EP }, ({ st, f, states }) => {
    ok(f.p_st === 'failed' && f.p_stop === 'submit-off-env', 'failed/submit-off-env (' + f.p_stop + ')');
    ok(JSON.stringify(states) === '["failed"]' && st.takes === 0 && !st.submits.length, 'مفيش otp_wait ولا OTP ولا تقديم');
  });

  await scenario('p2.bm_tf_submit مقفول ⇒ وقوف', { mode: 'tx', kind: 'ibm', otp: T.otp, submitOn: false }, { BM_TF_SUBMIT: '1', ...EP }, ({ st, f }) => {
    ok(f.p_stop === 'submit-off' && st.takes === 0 && !st.submits.length, 'submit-off من غير OTP ولا تقديم');
  });

  await scenario('مسار التقديم مش معروف (الإنتاج لحد التسجيل) ⇒ وقوف', { mode: 'tx', kind: 'ach', otp: T.otp }, { BM_TF_SUBMIT: '1' }, ({ st, f }) => {
    ok(f.p_stop === 'submit-endpoint-unknown' && st.takes === 0 && !st.submits.length, 'submit-endpoint-unknown من غير OTP ولا تقديم');
    ok(st.benef && st.benef.p_rows.length === 2, 'المستفيدين اتحدّثوا برضه');
  });

  await scenario('المستفيد مش موجود في البنك ⇒ وقوف', { mode: 'tx', kind: 'ibm', otp: T.otp, benefMissing: true }, { BM_TF_SUBMIT: '1', ...EP }, ({ st, f }) => {
    ok(f.p_stop === 'benef-not-in-bank' && st.takes === 0 && !st.submits.length, 'benef-not-in-bank من غير OTP ولا تقديم');
  });

  await scenario('الـOTP ما وصلش ⇒ انتهاء المهلة من غير تقديم', { mode: 'tx', kind: 'ibm', otp: null }, { BM_TF_SUBMIT: '1', BM_TF_OTP_MS: '4000', ...EP }, ({ st, f, states }) => {
    ok(f.p_st === 'failed' && f.p_stop === 'otp-timeout', 'failed/otp-timeout (' + f.p_stop + ')');
    ok(JSON.stringify(states) === '["otp_wait","failed"]' && st.takes >= 2 && !st.submits.length, 'otp_wait ⇒ failed، ومفيش أي تقديم (' + JSON.stringify(states) + ')');
  });

  await scenario('اتلغى وهو مستني OTP ⇒ من غير تقديم', { mode: 'tx', kind: 'ibm', otp: null, cancel: true }, { BM_TF_SUBMIT: '1', ...EP }, ({ st, f, states }) => {
    ok(f.p_stop === 'cancelled' || /state/.test(f.p_stop || ''), 'وقف بسبب الإلغاء (' + f.p_stop + ')');
    ok(JSON.stringify(states) === '["otp_wait"]' && !st.submits.length, 'مفيش تقديم ومفيش failed فوق الإلغاء');
  });

  await scenario('تحويل داخل بنك مصر (IBM) كامل', { mode: 'tx', kind: 'ibm', otp: T.otp }, { BM_TF_SUBMIT: '1', ...EP }, ({ st, f, rep, states }) => {
    ok(f.p_st === 'ok', 'الحالة ok (' + f.p_st + ' ' + (f.p_stop || '') + ')');
    ok(JSON.stringify(states) === '["otp_wait","submitted"]', 'otp_wait ⇒ submitted (' + JSON.stringify(states) + ')');
    ok(st.states[0].info && /2:30/.test(st.states[0].info.cutoff || ''), 'ميعاد آخر تنفيذ اتبعت مع otp_wait');
    ok(st.states[1].ref === T.ref, 'رقم مرجع البنك اتسجل في القاعدة');
    ok(st.otpGiven === 1, 'الـOTP اتسلّم مرة واحدة');
    ok(st.submits.length === 1 && st.submits[0].path === '/api/corporate/inside-transfer/dry-ibm' && st.submits[0].otp === T.otp && st.submits[0].auth, 'طلب تقديم واحد بس، برأس otp، بجلسة سليمة');
    ok(st.submits[0].body && st.submits[0].body.toAccount === T.ibmAcct && st.submits[0].body.fromAccount === T.from && Number(st.submits[0].body.amount) === T.amount && st.submits[0].body.cif === T.cif, 'جسم الطلب (من/إلى/المبلغ/cif)');
    ok(st.posts.filter((p) => /dry-ibm/.test(p)).length === 1, 'محاولة الصفحة للتقديم اتمنعت (السيرفر شاف طلب واحد بس)');
    ok(rep.guard.blocked.some((g) => /calculateSwiftFees/.test(g.p)) && rep.guard.blocked.some((g) => /dry-ibm/.test(g.p)), 'الحارس سجّل منع رسوم السويفت + تقديم الصفحة');
    ok(rep.guard.allowed.filter((g) => g.rule === 'armed-submit').length === 1 && rep.tx.posted === 1, 'التسليح اتستخدم مرة واحدة');
  });

  await scenario('تحويل لبنك محلي (ACH) كامل', { mode: 'tx', kind: 'ach', otp: T.otp }, { BM_TF_SUBMIT: '1', ...EP }, ({ st, f, states }) => {
    ok(f.p_st === 'ok' && JSON.stringify(states) === '["otp_wait","submitted"]', 'ok + submitted');
    ok(st.submits.length === 1 && st.submits[0].path === '/api/corporate/outside-transfer/dry-ach' && st.submits[0].otp === T.otp && st.submits[0].body.bankCode === '0003', 'طلب ACH واحد برأس otp وكود البنك');
  });

  await scenario('البنك رد 500 بعد التقديم ⇒ «مش معروف» (من غير إعادة)', { mode: 'tx', kind: 'ibm', otp: T.otp, bank500: true }, { BM_TF_SUBMIT: '1', ...EP }, ({ st, f, states }) => {
    ok(f.p_st === 'failed' && JSON.stringify(states) === '["otp_wait","unknown"]', 'unknown (' + JSON.stringify(states) + ')');
    ok(st.submits.length === 1, 'طلب واحد بس — مفيش إعادة');
  });

  console.log(fails ? '✖ ' + fails + ' failed' : '✔ all passed');
  process.exit(fails ? 1 : 0);
})();
