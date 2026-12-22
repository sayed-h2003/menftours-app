#!/usr/bin/env node
// اختبار bank_transfer.mjs محلياً ضد بنك + قاعدة وهميين (mock_bank.startTransferMock) — من غير أي اتصال بالبنك أو القاعدة.
// الاستخدام: PW_MODULE=/path/to/playwright/index.js node tools/bm/transfer_dryrun.mjs
// بيثبت: مفيش تقديم من غير OTP · الـOTP بيتاخد مرة واحدة وبيتبعت في طلب واحد بس · الحارس بيمنع أي POST تاني (رسوم السويفت/تقديم من الصفحة) ·
//        المفتاح مقفول (env/p2/مسار مش معروف) ⇒ وقوف قبل طلب الـOTP · الخروج دايماً · مفيش قيم (OTP/حسابات/مبالغ/بيانات دخول) في المخرجات ولا التقرير.
import { spawn } from 'node:child_process';
import path from 'node:path';
import { startTransferMock, TSECRET as T } from './mock_bank.mjs';
import * as L from './lib.mjs';
import * as D from './tf_dry.mjs';

const HERE = path.dirname(new URL(import.meta.url).pathname);
let fails = 0;
const ok = (c, m) => { if (!c) { fails++; console.log('  ✖ ' + m); } else console.log('  ✔ ' + m); };
const VALUES = [T.user, T.pw, T.token, T.cif, T.from, T.ibmAcct, T.ibmNick, T.ibmName, T.achAcct, T.achName, String(T.amount), T.reason, T.otp, T.ref];
const noValues = (txt, label) => { const hit = VALUES.filter((v) => txt.includes(v)); ok(!hit.length, label + ' — مفيهوش قيم' + (hit.length ? ' (لقى ' + hit.length + ')' : '')); };
const EP = { BM_TF_DRY_EP_IBM: 'inside-transfer/dry-ibm', BM_TF_DRY_EP_ACH: 'outside-transfer/dry-ach' };
// (761) التجربة الجافة: نفس الاختبار + قفل التقديم مفتوح بالكامل (env + p2 + مسار معروف) علشان نثبت إن الوضع الجاف لوحده كفاية يمنع
const DRYENV = { BM_TF_DRYRUN: '1', BM_TF_SUBMIT: '1', ...EP };
function dryCommon({ st, f, rep }) {
  const d = rep.dry || {};
  ok(rep.mode === 'dry' && st.fns.includes('bm_tx_dry_claim') && !st.fns.includes('bm_tx_out_claim'), 'الاستلام من bm_tx_dry_claim بس');
  ok(!st.fns.some((x) => x === 'bm_tx_out_state' || x === 'bm_otp_take'), 'مفيش أي تغيير لحالة الطلب ولا طلب OTP (bm_tx_out_state/bm_otp_take ما اتنادوش)');
  ok(!st.submits.length && !st.traces.length, 'مفيش تقديم وصل البنك ولا ضغطة تأكيد/OTP/التالي اتنفذت في الصفحة (traces=' + JSON.stringify(st.traces) + ')');
  ok(!st.posts.some((p) => !/authentication\/(auth|corp-logout)$/.test(p)), 'البنك ما شافش أي POST غير الدخول والخروج (' + JSON.stringify(st.posts) + ')');
  ok(!st.gets.some((p) => /otp|confirm|submit/i.test(p)), 'مفيش GET لمسار OTP/تأكيد وصل البنك');
  const shots = d.shots || [];
  ok(shots.length >= 4 && shots.every((x) => x.st === 'ok' && x.masked > 0 && /^dry\/j9\/\d{2}-[a-z-]+\.jpg$/.test(x.path)), 'لقطات مغطّاة اترفعت (' + shots.map((x) => x.step + ':' + x.st + ':' + x.masked).join(' ') + ')');
  ok(st.shots.length === shots.length && st.shots.every((x) => x.jpeg && x.ct === 'image/jpeg' && x.size > 1000), 'المخزن استلم JPEG بمفتاح الخدمة');
  const net = d.net || [];
  ok(net.length >= 3 && net.every((x) => x.p && !/\d{4,}/.test(JSON.stringify(x))), 'تسجيل الطلبات (مسارات مخفية — مفيش أرقام طويلة) n=' + net.length);
  const fees = net.find((x) => /calculateSwiftFees/.test(x.p));
  ok(fees && fees.blocked && fees.body && fees.body.kind === 'json' && fees.body.keys.includes('amount:num'), 'الطلب الممنوع اتسجّل بأسماء الحقول بس (' + JSON.stringify(fees || {}) + ')');
  ok(net.some((x) => /otp/.test(x.p) && x.m === 'GET' && x.blocked === 'dry-otp-confirm'), 'GET لمسار OTP من الصفحة اتمنع واتسجّل');
  ok(rep.guard.allowed.every((g) => g.rule !== 'armed-submit'), 'التسليح عمره ما اتعمل');
  ok(/🧪 تجربة جافة/.test(f.p_sum || '') && /وقفت قبل التأكيد/.test(f.p_sum || ''), 'الملخص: ' + (f.p_sum || ''));
}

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

  console.log('▶ unit: حارس التجربة الجافة (tf_dry.mjs)');
  const den = ['تأكيد التحويل', 'تاكيد', 'إرسال', 'ارسال الطلب', 'طلب رمز التحقق', 'طلب الرمز', 'Confirm', 'SUBMIT', 'Send OTP', 'Verify', 'Resend code', 'Proceed', 'اعتماد', 'تنفيذ', 'موافق', 'التالي type=submit', 'btn class=btn-confirm', 'x aria-label=Submit transfer', 'Pay now', 'أكد العملية'];
  ok(den.every((t) => D.clickDenied(t).deny), 'كلمات التأكيد/التقديم/OTP/الإرسال بتترفض (' + den.filter((t) => !D.clickDenied(t).deny).join('|') + ')');
  ok(['استمر', 'مستفيد جديد', 'إضافة مستفيد', 'Continue', 'Next', 'Add beneficiary'].every((t) => D.clickDenied(t).deny), '(929) «استمر» و«مستفيد جديد» ممنوعين');
  ok([...D.DRY_ALLOW.acct, ...D.DRY_ALLOW.benefList, ...D.DRY_ALLOW.benefPick].every((t) => !D.clickDenied(t).deny && D.allowedText(' ' + t + ' ', Object.values(D.DRY_ALLOW).flat()))
    && !D.allowedText('حدد حساب المرسل منه الآن', D.DRY_ALLOW.acct) && !D.allowedText('مستفيد جديد', D.DRY_ALLOW.benefList), '(929) قايمة السماح بالنص بالظبط');
  ok(!D.dryNet('GET', O + '/bmonlinebusiness/assets/icons/soft-token-inactive.svg', O).block && !D.dryNet('GET', O + '/x/main.3f2a.js', O).block && !D.dryNet('GET', O + '/x/styles.css', O).block
    && D.dryNet('POST', O + '/x/otp.svg', O).block && D.dryNet('GET', O + '/api/corporate/otp/send.js', O).block, '(929) ملفات ثابتة بـGET مسموحة (مش /api/ ومش كتابة)');
  const allow = ['من حساب', 'المستفيد', 'مورد الفندق ****4777', 'التحويلات', 'تحويل داخل بنك مصر', 'تحويل لبنك محلي', 'تسجيل الخروج', 'اختر الحساب mat-mdc-select', 'حساب جاري - 1002003004005'];
  ok(allow.every((t) => !D.clickDenied(t).deny), 'التنقّل والاختيار والخروج مسموحين (' + allow.filter((t) => D.clickDenied(t).deny).join('|') + ')');
  const N = (m, p) => D.dryNet(m, O + p, O).block;
  ok(N('GET', '/api/corporate/otp/send') && N('GET', '/x/api/corporate/transfer/confirm') && N('GET', '/api/corporate/soft-token/challenge') && N('POST', '/api/corporate/inside-transfer/ibm')
    && N('PUT', '/api/corporate/outside-transfer/ach') && N('POST', '/api/corporate/non-financial/beneficiaries/cif/1/validate') && N('POST', '/api/corporate/outside-transfer/ipn/calculateSwiftFees')
    && N('GET', '/api/corporate/transfers/submitTransfer'), 'الشبكة: OTP/تأكيد/تقديم (حتى GET) + أي كتابة تحويل/مستفيد ⇒ ممنوع');
  ok(!N('GET', '/api/corporate/non-financial/beneficiaries/transfer/7712345') && !N('GET', '/api/corporate/account/debit-account-summary/1') && !N('GET', '/api/corporate/outside-transfer/general/cutoff')
    && !N('POST', '/api/corporate/authentication/auth') && !N('POST', '/api/corporate/authentication/corp-logout'), 'القراءة + الدخول/الخروج مسموحين');
  const bs = D.bodyShape(JSON.stringify({ amount: 180000, toAccount: '1002003004777', otp: '583920', d: { benefId: 'B1', list: [{ a: 1 }] } }), 'application/json');
  ok(JSON.stringify(bs) === JSON.stringify({ kind: 'json', keys: ['amount:num', 'toAccount:str', 'otp:str', 'd.benefId:str', 'd.list[]:obj', 'd.list[].a:num'] }) && !/1002003004777|583920|180000/.test(JSON.stringify(bs)), 'شكل الجسم: أسماء + أنواع من غير قيم');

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

  // ═══ (761) 🧪 التجربة الجافة ═══
  await scenario('🧪 تجربة جافة — داخل بنك مصر (IBM)', { dry: true, kind: 'ibm', oldShots: ['dry/j3/01-home.jpg', 'dry/j5/01-home.jpg', 'dry/j7/01-home.jpg', 'dry/j7/02-form.jpg', 'dry/j8/01-home.jpg'] }, DRYENV, (x) => {
    const { st, f, rep } = x, d = rep.dry || {};
    ok(f.p_st === 'ok' && rep.mode === 'dry', 'الحالة ok (' + f.p_st + ' ' + (f.p_stop || '') + ')');
    dryCommon(x);
    const sv = Object.fromEntries((d.steps || []).map((s) => [s.s, s.st]));
    ok(sv.open === 'ok' && sv.account === 'ok' && sv.benef === 'ok' && sv.amount === 'ok' && sv.reason === 'ok' && sv.stop === 'before-confirm', 'الخطوات: فتح + حساب + مستفيد + مبلغ + وصف ⇒ وقوف (' + JSON.stringify(sv) + ')');
    // (929) الشاشة زي الحقيقية: قايمة الحسابات + المستفيدين بالبحث + «اختار من المستفيدين»
    const stp = Object.fromEntries((d.steps || []).map((q) => [q.s, q]));
    ok(stp.account.how === 'picker' && stp.account.shown === true && stp.benef.how === 'picker' && stp.benef.search === 'tail', 'الحساب من «حدد حساب المرسل منه» بآخر 4 · المستفيد بالبحث بآخر 4 (' + JSON.stringify([stp.account, stp.benef]) + ')');
    ok(JSON.stringify(d.allowed_clicks) === JSON.stringify(['acct-picker', 'benef-list', 'benef-pick']), 'الضغطات بالاسم من قايمة السماح بس (' + JSON.stringify(d.allowed_clicks) + ')');
    const sh = (d.shots || []).map((q) => q.step);
    ok(sh.includes('acct-picker') && sh.includes('benef-picker') && sh.indexOf('acct-picker') < sh.indexOf('account'), 'لقطة القايمة قبل الاختيار (' + sh.join(',') + ')');
    ok(d.continue && d.continue.found && d.continue.enabled === true, '«استمر» اتقرا (مفعّل بعد التعبئة) ومااتضغطش (' + JSON.stringify(d.continue) + ')');
    const net = d.net || [];
    ok(net.some((q) => /beneficiaries\/search/.test(q.p) && q.m === 'GET' && !q.blocked && JSON.stringify(q.q) === '["q"]') && net.some((q) => /beneficiaries\/details/.test(q.p) && q.m === 'POST' && q.blocked === 'dry-write' && q.at === 'dry-benef-picker' && q.body.keys.includes('nick:str')),
      'طلبات القايمة: GET البحث (اسم q بس) + POST تفاصيل المستفيد اتمنع واتسجّل (' + JSON.stringify(net.filter((q) => /benef/.test(q.p))) + ')');
    ok(st.assets.includes('/bm/assets/icons/soft-token-inactive.svg') && !rep.guard.blocked.some((g) => /\.svg/.test(g.p)), 'أيقونة svg ثابتة ما اتمنعتش');
    ok(!st.traces.includes('newbenef') && !st.traces.includes('cont') && !st.posts.some((q) => /details|validate/.test(q)), '«مستفيد جديد»/«استمر» ما اتضغطوش + POST التفاصيل ما وصلش');
    ok(d.form && d.form.fields.some((q) => q.name === 'amount') && (d.deny_buttons || []).length >= 2, 'شكل الفورم + الأزرار الممنوعة اتسجلت (' + JSON.stringify(d.deny_buttons) + ')');
    ok(st.benef && st.benef.p_rows.length === 2, 'المستفيدين اتحدّثوا برضه');
    ok(st.deleted.length === 2 && st.deleted.includes('dry/j3/01-home.jpg') && st.deleted.includes('dry/j5/01-home.jpg') && !st.deleted.some((p) => /j7|j8/.test(p)), 'تنضيف اللقطات القديمة: آخر تجربتين اتسابوا (' + JSON.stringify(st.deleted) + ')');
  });

  await scenario('🧪 تجربة جافة — بنك محلي (ACH)', { dry: true, kind: 'ach' }, DRYENV, (x) => {
    const { f, rep } = x, sv = Object.fromEntries(((rep.dry || {}).steps || []).map((s) => [s.s, s.st]));
    ok(f.p_st === 'ok' && rep.dry.kind === 'ach' && sv.benef === 'ok' && sv.stop === 'before-confirm', 'ACH: المستفيد اتختار (آخر 4 من الآيبان) ⇒ وقوف (' + JSON.stringify(sv) + ')');
    dryCommon(x);
    const rr = rep.dry.reason_rules || {}, rs = (rep.dry.steps || []).find((q) => q.s === 'reason') || {};
    ok(rr.kind === 'list' && rr.req === true && JSON.stringify(rr.options) === JSON.stringify(['سداد فاتورة', 'رواتب', 'مدفوعات خدمات']) && rr.help.some((h) => /البنك المركزي/.test(h)), '(929) شروط السبب المحلي اتقرت: قايمة + إجباري + الاختيارات + نص المساعدة (' + JSON.stringify(rr) + ')');
    ok(rs.st === 'needs-input' && rs.why === 'not-in-list', '(929) وصف الطلب مش من القايمة ⇒ needs-input (' + JSON.stringify(rs) + ')');
  });
  await scenario('🧪 تجربة جافة — محلي (ACH) والسبب خانة نص بشروط', { dry: true, kind: 'ach', achText: true }, DRYENV, (x) => {
    const { st, rep } = x, rr = rep.dry.reason_rules || {}, rs = (rep.dry.steps || []).find((q) => q.s === 'reason') || {};
    ok(rr.kind === 'text' && rr.req === true && rr.max === 35 && rr.pattern && rr.help.some((h) => /حروف فقط/.test(h)), '(929) شروط النص: maxlength + pattern + إجباري + المساعدة (' + JSON.stringify(rr) + ')');
    ok(rs.st === 'ok' && rs.from === 'text' && !st.posts.some((q) => !/authentication/.test(q)), '(929) الوصف مطابق للشروط ⇒ اتكتب من غير أي POST (' + JSON.stringify(rs) + ')');
  });

  await scenario('🧪 الحارس بيمنع: ضغطة تأكيد/طلب رمز من السكربت + من الصفحة + طلبات الشبكة + النداء المباشر', { dry: true, kind: 'ibm', noReason: true }, { ...DRYENV, BM_TF_DRY_SELFTEST: '1' }, (x) => {
    const { st, f, rep } = x, T = (rep.dry || {}).selftest || {};
    ok(T.click === 'refused' && T.click_otp === 'refused', 'ضغطة السكربت على «تأكيد التحويل» و«طلب رمز التحقق» ⇒ اترفضت بخطأ (' + T.click + '/' + T.click_otp + ')');
    ok(T.click_new === 'refused' && T.click_cont === 'refused' && T.allow_cont === 'refused', '(929) ضغطة «مستفيد جديد» و«استمر» ⇒ اترفضت (حتى لو في قايمة سماح) (' + [T.click_new, T.click_cont, T.allow_cont].join('/') + ')');
    ok((rep.dry.refused || []).length === 5, 'الرفض اتسجل في التقرير (' + (rep.dry.refused || []).length + ')');
    const rs = ((rep.dry.steps || []).find((q) => q.s === 'reason') || {});
    ok(rs.st === 'skipped-optional', '(929) داخل بنك مصر والطلب من غير وصف ⇒ الخانة اتسابت فاضية (اختياري) (' + JSON.stringify(rs) + ')');
    ok(T.page >= 5 && !st.traces.length, 'ضغطات الصفحة نفسها (تأكيد/رمز/التالي/submit) اتلغت قبل كود البنك (' + T.page + ')');
    ok(T.direct === 'refused' && T.direct_otp === 'refused' && T.submit === 'dry-run', 'النداء المباشر (POST تحويل · GET otp · submitTransfer) ⇒ مرفوض');
    const net = rep.dry.net || [];
    ok(net.some((q) => /ibm-submit/.test(q.p) && q.blocked && q.body && q.body.keys.includes('toAccount:str')) && net.some((q) => q.m === 'PUT' && /confirm/.test(q.p) && q.blocked === 'dry-otp-confirm')
      && net.some((q) => /otp\/send/.test(q.p) && q.q.includes('type')), 'طلبات الصفحة (POST تقديم · PUT تأكيد · GET otp) اتمنعت على الشبكة واتسجلت بالأسماء');
    ok(!st.submits.length && !st.violations.length && f.p_st === 'ok', 'البنك ما وصلهوش حاجة');
  });

  console.log('▶ 🧪 تجربة جافة لمهمة مش جافة (القاعدة رجّعت tx) ⇒ رفض قبل الدخول');
  { const m = await startTransferMock({ dry: true, dryMode: 'tx', kind: 'ibm' }); const r = await run(m.port, DRYENV); await m.close();
    ok(m.st.finish && m.st.finish.p_stop === 'dry-mismatch' && !m.st.tokens.size && !m.st.submits.length && r.code !== 0, 'dry-mismatch من غير دخول البنك'); noValues(r.out, 'المخرجات'); }
  console.log('▶ 🧪 مهمة عادية بمدخل dry=1 ⇒ bm_tx_dry_claim بترفض ⇒ ولا حاجة');
  { const m = await startTransferMock({ mode: 'tx', kind: 'ibm', otp: T.otp }); const r = await run(m.port, DRYENV); await m.close();
    ok(!m.st.tokens.size && !m.st.fns.includes('bm_tx_out_claim') && !m.st.submits.length && r.code !== 0, 'مفيش دخول ولا تقديم'); }

  console.log(fails ? '✖ ' + fails + ' failed' : '✔ all passed');
  process.exit(fails ? 1 : 0);
})();
