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
import * as NBN from './tf_newbene.mjs';
import * as V from './tf_verify.mjs';

const HERE = path.dirname(new URL(import.meta.url).pathname);
let fails = 0;
const ok = (c, m) => { if (!c) { fails++; console.log('  ✖ ' + m); } else console.log('  ✔ ' + m); };
const VALUES = [T.user, T.pw, T.token, T.cif, T.from, T.ibmAcct, T.ibmNick, T.ibmName, T.achAcct, T.achName, T.newIban, T.newAcct, T.newName, T.newNick, String(T.amount), T.reason, T.otp, T.ref];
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
    const p = spawn(process.execPath, [path.join(HERE, 'bank_transfer.mjs')], { env: { ...process.env, SB_URL: `http://127.0.0.1:${port}`, SB_KEY: 'mock-service-key', JOB_ID: '9', BM_DRY: '1', BM_TF_SUBMIT: '', BM_TF_DRY_EP_IBM: '', BM_TF_DRY_EP_ACH: '', BM_TF_VERIFY_MS: '300', ...extraEnv }, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = ''; p.stdout.on('data', (d) => (out += d)); p.stderr.on('data', (d) => (out += d));
    p.on('exit', (code) => done({ code, out }));
  });
}
let SCN = 0;   // (V4.949) TF_SHARD=i/n ⇒ تقسيم السيناريوهات على عمليات متوازية
async function scenario(name, sc, env, check) {
  { const m = /^(\d+)\/(\d+)$/.exec(process.env.TF_SHARD || ''); if (m && SCN++ % Number(m[2]) !== Number(m[1])) return; }
  if (process.env.TF_ONLY && !new RegExp(process.env.TF_ONLY).test(name)) return;   // تشغيل جزئي وقت التطوير
  console.log('▶ ' + name);
  const m = await startTransferMock(sc);
  const r = await run(m.port, env);
  await m.close();
  const st = m.st, f = st.finish || {}, rep = f.p_report || {};
  noValues(r.out, 'المخرجات');
  noValues(JSON.stringify(f), 'التقرير + الملخص');
  ok(st.violations.length === 0, 'مفيش طلب ممنوع وصل للبنك' + (st.violations.length ? ' ' + JSON.stringify(st.violations) : ''));
  ok(sc.txMode === 'instant' ? !(st.fees > 1) : !st.posts.includes('POST /api/corporate/outside-transfer/ipn/calculateSwiftFees'), 'رسوم النوع التاني (POST) ما وصلتش');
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

  console.log('▶ unit: (bnk956) التأكد من قوايم البنك (tf_verify.mjs)');
  { const tx = { kind: 'ibm', amount: 50, from: '1002003004005', benef: { acct: '1002003004777' } }, row = (id, o) => ({ transferId: id, amount: '50.00', fromAccount: tx.from, toAccount: tx.benef.acct, status: 'TO_APPROVE', transferType: 'IBM', ...o });
    const S = (sub, hist, o = {}) => [{ s: 'in-sub', sub: true, ...V.vfRead({ st: o.a || 200, j: { data: sub, ...(o.j || {}) } }) }, { s: 'in-hist', sub: false, ...V.vfRead({ st: o.b || 200, j: { data: hist } }) }];
    const old = [row('IBM0000000001')], h = [row('IBM0000000000', { status: 'COMPLETED' })], nw = row('IBM0000000002'), d = (b, n) => { const r = V.vfDecide(tx, 'normal', b, n); return r.v + (r.why ? ':' + r.why : '') + (r.ref ? '=' + r.ref.slice(-1) : ''); };
    const B = S(old, h), T1 = [
      ['جديد مطابق', d(B, S([nw, ...old], h)), 'found=2'], ['القديم المطابق بس', d(B, S(old, h)), 'absent'], ['القديم اتنقل للمكتملة', d(B, S([], [...old, ...h])), 'absent'], ['اتنين جداد', d(B, S([nw, row('IBM0000000003')], h)), 'double'],
      ['مبلغ تاني', d(B, S([row('IBM0000000002', { amount: 51 }), ...old], h)), 'absent'], ['مستفيد تاني', d(B, S([row('IBM0000000002', { toAccount: '1002003009999' }), ...old], h)), 'absent'], ['حساب خصم تاني', d(B, S([row('IBM0000000002', { fromAccount: '1002003009999' }), ...old], h)), 'absent'],
      ['المستفيد مقنّع', d(B, S([row('IBM0000000002', { toAccount: '****4777' }), ...old], h)), 'unsure:match'], ['الحساب مش مكتوب', d(B, S([row('IBM0000000002', { fromAccount: null }), ...old], h)), 'unsure:match'], ['مرفوض في القايمة', d(B, S([row('IBM0000000002', { status: 'REJECTED' }), ...old], h)), 'unsure:match'],
      ['من غير صورة قبل + مطابق قديم', d(null, S(old, h)), 'unsure:match'], ['من غير صورة قبل + مفيش مطابق', d(null, S([row('IBM0000000001', { amount: 9 })], [])), 'absent'], ['السجل واقع قبل الإرسال + جديد في المقدّمة', d(S(old, h, { b: 500 }), S([nw, ...old], h)), 'unsure:match'],
      ['قايمة واقعة دلوقتي', d(B, S(old, h, { b: 500 })), 'unsure:list'], ['قايمة واقعة ولقيناه في التانية', d(B, S([nw, ...old], h, { b: 500 })), 'found=2'], ['صفحات تانية', d(B, S(old, h, { j: { totalPages: 2 } })), 'unsure:pages'], ['totalElements أكبر', d(B, S(old, h, { j: { page: { totalElements: 40 } } })), 'unsure:pages'], ['القوايم فاضية', d(S([], []), S([], [])), 'unsure:no-type']];
    for (const [n, g, w] of T1) ok(g === w, n + ' ⇒ ' + w + (g === w ? '' : ' (طلع ' + g + ')'));
    ok(!V.vfRead({ st: 200, j: { message: 'x' } }).ok && !V.vfRead({ st: 200, j: [{ transferId: 'A', amount: null }] }).ok && !V.vfRead(null).ok && V.vfRead({ st: 200, j: { data: [] } }).ok, 'رد من غير مصفوفة/مبلغ مش مقروء ⇒ القايمة مش مقروءة');
  }
  console.log('▶ unit: (943) مستفيد مش متسجّل — الآيبان + مطابقة المراجعة (tf_newbene.mjs)');
  {
    const IB = T.newIban, A16 = T.newAcct, FR = '1002003000001111', OW = [FR, '1002003000002222'], P = { acct: IB, name: 'Vendor X', nick: '', from: FR, own: OW, formOk: true, amount: 100 };
    const rv = (t, x) => NBN.reviewNew(t, { nameStop: true, ...P, ...(x || {}) }), G = 'رقم العملية: 1234567890123450205\nالتاريخ: 24-12-2026\n';
    const W16 = A16.slice(0, 5) + '9' + A16.slice(6), good = (to, amt) => G + 'إلى: Vendor X ' + to + '\nالمبلغ: ' + (amt || '100.00') + ' EGP\nالرسوم: 5.00 EGP';
    ok(NBN.ibanOk(IB) && !NBN.ibanOk(IB.slice(0, -1) + ((Number(IB.slice(-1)) + 1) % 10)) && NBN.acctNum(IB) === A16 && NBN.newBeneBad({ acct: IB }) === '' && NBN.newBeneBad({ acct: A16 }) === '' && NBN.newBeneBad({ acct: '123' }) === 'acct' && NBN.newBeneBad({ acct: IB.slice(0, 3) + '0' + IB.slice(4) }) === 'iban', 'آيبان: رقم التحقق + رقم الحساب من الآيبان');
    for (const [n, to] of [['آيبان كامل', IB], ['رقم 16', A16], ['17 بصفر', '0' + A16], ['متقسّم بمسافات', IB.match(/.{1,4}/g).join(' ')], ['رقم متقسّم بشرط', A16.match(/.{4}/g).join('-')]]) { const r = rv(good(to)); ok(r.ok && r.acct === 'form', n + ' ⇒ مطابق (' + r.why + ')'); }
    ok(rv(good(A16), { acct: A16 }).ok, 'المسودة برقم حساب عادي ⇒ مطابق');
    const bad = [['آخر 4 بس', '**** ' + A16.slice(-4), 'benef-not-full'], ['الاسم بس', '', 'benef-not-full'], ['نجوم في النص', A16.slice(0, 4) + '****' + A16.slice(-4), 'benef-not-full'], ['حساب تاني بنفس آخر 4', W16, 'benef-not-full+benef-other'], ['الصح + حساب تالت', IB + '\nحساب ' + W16, 'benef-other'],
      ['رقم أطول فيه رقمنا', '9' + A16 + '99', 'benef-not-full'], ['نفس الحساب في فرع تاني', IB.slice(0, 8) + '0777' + IB.slice(12), 'benef-not-full']];
    for (const [n, to, w] of bad) { const r = rv(good(to)); ok(!r.ok && r.why.join('+') === w, n + ' ⇒ وقوف (' + r.why.join('+') + ')'); }
    for (const [n, a] of [['100.50 بدل 100', '100.50'], ['1,100.00', '1,100.00'], ['10', '10.00'], ['100,000', '100,000.00']]) ok(rv(good(IB, a)).why.includes('amount'), 'مبلغ ' + n + ' ⇒ وقوف');
    ok(rv(good(IB, '١٠٠٫٠٠')).ok && rv(good(IB, '1,250,000.50'), { amount: 1250000.5 }).ok, 'أرقام عربي + فواصل آلاف');
    ok(!rv(G + 'إلى ' + IB + '\nالرسوم: 5.00', { amount: 24 }).amount, 'المبلغ 24 ما يتطابقش مع يوم التاريخ');
    ok(rv(good(IB) + '\nالإجمالي: 250.00 EGP').why.includes('total') && rv(good(IB) + '\nالإجمالي: 105.00 EGP').ok, 'الإجمالي لازم يتسق');
    ok(rv(good(IB) + '\nمن: **** 2222').why.join() === 'acct-other' && rv(good(IB) + '\nمن: **** 1111').acct === true && rv(good(IB), { formOk: false }).why.join() === 'acct', 'حساب المرسل: تاني ⇒ وقوف · ظاهر ⇒ تمام · مش متأكد ⇒ وقوف');
    { const f2 = '9002003000' + '00' + A16.slice(-4), r = rv(good(IB), { from: f2, own: [f2], formOk: false }); ok(!r.ok && r.why.join() === 'acct', 'آخر 4 للمرسل = آخر 4 للمستفيد ⇒ رقم المستفيد ما يتحسبش للمرسل'); }
    ok(!JSON.stringify(rv(good(W16))).match(/\d{5,}/), 'النتيجة من غير أرقام حسابات');
    // (مراجعة) ③ المبلغ من غير كلمة «المبلغ»
    const am = (t, a) => NBN.amtStrict(t, a).ok;
    ok(!am('5000 EGP\nالرسوم: 100 EGP', 100) && !am('5000 EGP + fees 100 EGP', 100) && !am('5,000.00\nfees 100 EGP', 100) && !am('5000 EGP\n100 EGP', 100) && !am('100 EGP رسوم', 100) && !am('Total amount: 105 EGP', 105), 'من غير «المبلغ»: رقم الرسوم/الإجمالي أو مبلغين مختلفين ⇒ وقوف');
    ok(am('100.00 EGP\nالرسوم: 5.00 EGP\nالإجمالي: 105.00 EGP', 100) && am('EGP 100\nfees 5 EGP', 100) && am('المبلغ: 100 EGP\nمبلغ الرسوم: 5 EGP\nالمبلغ الإجمالي: 105 EGP', 100) && !am('المبلغ: 5000 EGP\n100 EGP', 100), 'مبلغ واحد + رسوم + إجمالي ⇒ تمام · «المبلغ» هو الحكم');
    // ② الاسم
    const nm = (t, n) => NBN.nameShown(t, n).st;
    ok(nm('إلى: أحمد  عبد الله — ' + A16, 'احمد عبدالله') === 'ok' && nm('اسم المستفيد\nعبدالله احمد فاطمه', 'فاطمة أحمد عبد الله') === 'ok' && nm('اسم المستفيد: شركة النُّور ' + IB, 'شركه النور') === 'ok' && nm('Beneficiary Name: SMITH, John', 'john smith') === 'ok' && nm('اسم المستفيدمصطفى علي', 'مصطفي على') === 'ok', 'الاسم بأشكال حروف/مسافات/ترتيب ⇒ مطابق');
    ok(nm('إلى: محمد علي حسن', 'احمد علي حسن') === 'diff' && nm('إلى: محمد علياء', 'محمد علي') === 'diff' && nm('اسم المستفيد: شركة النور للتجارة', 'شركة النور') === 'diff' && nm('Vendor X\nاسم صاحب الحساب: Vendor Y', 'Vendor X') === 'diff' && nm('إلى: ' + IB, 'احمد علي') === 'none' && nm('المبلغ: 100 EGP', 'احمد علي') === 'none', 'اسم مختلف/زيادة ⇒ diff · مش ظاهر ⇒ none');
    { const d = rv(good(IB).replace('Vendor X', 'Other Co')), n = rv(good(IB).replace('Vendor X', '')); ok(d.why.join() === 'benef-name' && d.shown === 'Other Co' && n.why.join() === 'benef-name' && rv(good(IB).replace('Vendor X', ''), { nameOpt: true }).ok && !rv(good(IB).replace('Vendor X', 'Other Co'), { nameOpt: true }).ok, 'benef-name · مفتاح البيئة بيعدّي «مش ظاهر» بس');
      const d2 = rv(good(IB).replace('Vendor X', 'Other Co'), { nameStop: false }), w2 = rv(good(W16).replace('Vendor X', 'Other Co'), { nameStop: false }); ok(d2.ok && d2.name === 'diff' && !w2.ok, '(944) الافتراضي: اسم مختلف + الرقم الصح ⇒ يعدّي ويتسجّل · الرقم الغلط ⇒ وقوف'); }
    // ① حساب الخصم في الفورم
    const ss = (t, x) => NBN.senderShown(t, { from: FR, own: OW, benef: IB, strict: true, ...(x || {}) }).st;
    ok(ss('من\n1002 **** **** 1111\nجاري 5,000.00 EGP') === 'ok' && ss(FR) === 'ok' && ss(FR.match(/.{4}/g).join(' ')) === 'ok' && ss('جاري - 1111 ١٬٢٣٤٫٥٠') === 'ok', 'حساب الخصم ظاهر (مخفي/كامل/متقسّم/آخر 4)');
    ok(ss('1002 **** **** 2222') === 'other' && ss('**** 9999') === 'other' && ss('1111 **** **** 2222') === 'other' && ss('حدد حساب المرسل منه') === 'none' && ss('رصيد 1111.00') === 'none' && ss('**** 1111\n**** 2222') === 'mixed' && ss('9002003000001111') === 'other', 'حساب تاني/مش ظاهر/رصيد ⇒ مش مطابق');
    ok(ss('**** 1111', { own: [...OW, '1009000000001111'] }) === 'same' && ss(FR, { own: [...OW, '1009000000001111'] }) === 'ok' && ss('إلى **** ' + A16.slice(-4), { strict: false, from: '9002003000' + '00' + A16.slice(-4) }) === 'none', 'حسابين بنفس آخر 4 ⇒ محتاج الرقم كامل · رقم المستفيد ما يتحسبش');
  }

  await scenario('(939) صفحة الدخول بتفتح ناقصة أول مرة ⇒ إعادة تحميل مرة واحدة ثم الدخول عادي', { mode: 'benef', sub: { blankFirst: 1 } }, { BM_TF_SUBMIT: '1', ...EP }, ({ st, f, rep }) => {
    ok(rep.login && rep.login.reload === 1, 'اتعمل إعادة تحميل مرة واحدة (' + JSON.stringify(rep.login || {}) + ')');
    ok(f.p_st === 'ok', 'المهمة نجحت بعد إعادة التحميل (' + f.p_st + ' ' + (f.p_stop || '') + ')');
  });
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

  await scenario('(930) من الشاشة: شاشة محلي (ACH) من غير مراجعة/خانة رمز ⇒ وقوف من غير OTP ولا تقديم', { mode: 'tx', kind: 'ach', otp: T.otp }, { BM_TF_SUBMIT: '1', BM_TF_ACH: '1' }, ({ st, f, rep }) => {
    ok(f.p_st === 'failed' && st.takes === 0 && !st.submits.length && !st.uiSubmits && rep.tx.ui === true, 'failed (' + f.p_stop + ') من غير OTP ولا تقديم');
    ok(st.benef && st.benef.p_rows.length === 2, 'المستفيدين اتحدّثوا برضه');
  });

  // ═══ (930 · bmsub) 🚀 التقديم من الشاشة ═══
  const SUBENV = { BM_TF_SUBMIT: '1' };
  const tr = (st) => st.traces.join(',');
  await scenario('🚀 من الشاشة: مراجعة ⇒ تأكيد ⇒ رمز التوكين ⇒ تأكيد ⇒ مرجع + في انتظار الأدمن', { mode: 'tx', kind: 'ibm', otp: T.otp, sub: { on: true } }, SUBENV, ({ st, f, rep, states }) => {
    ok(f.p_st === 'ok' && rep.tx.st === 'submitted' && rep.tx.ui === true, 'submitted (' + f.p_st + '/' + f.p_stop + ' ' + rep.tx.why + ')');
    ok(JSON.stringify(states) === '["otp_wait","submitted"]' && st.states[1].ref === T.ref, 'otp_wait ⇒ submitted + المرجع (' + JSON.stringify(states) + ')');
    ok(st.uiSubmits === 1 && st.uiOtp === T.otp && st.otpGiven === 1, 'تقديم واحد بالرمز الصح');
    ok(rep.tx.review && rep.tx.review.ok && rep.tx.review.fees === 5 && rep.tx.review.benef === 'tail' && st.states[0].info && st.states[0].info.fees === '5', 'المراجعة اتطابقت + الرسوم (' + JSON.stringify(rep.tx.review) + ')');
    ok(rep.tx.req && /inside-transfer\/transfer$/.test(rep.tx.req.p) && rep.tx.req.body.keys.includes('otp:str') && rep.tx.req.hdr.includes('otp'), 'شكل طلب التقديم اتسجّل (أسماء بس) ' + JSON.stringify(rep.tx.req));
    ok(/ok1/.test(tr(st)) && /final/.test(tr(st)) && !/newbenef|back|cancel/.test(tr(st)), 'الضغطات: استمر + تأكيد + تأكيد أخير بس (' + tr(st) + ')');
    ok(rep.tx.result && rep.tx.result.has_ref && rep.tx.result.pending && /من الشاشة/.test(f.p_sum || ''), 'النتيجة: ' + (f.p_sum || ''));
  });
  // ═══ (932 · #524) المستفيد لازم يتثبّت فعلاً (checkbox جوه الكارت + «اختار من المستفيدين» + الدرج يتقفل) ═══
  const sv9 = (rep) => Object.fromEntries(((rep.dry || {}).steps || []).map((q) => [q.s, q]));
  await scenario('🧪 (932) جاف: الاختيار بالـcheckbox + تثبيت ⇒ المستفيد ✓ بالفحص الصارم', { dry: true, kind: 'ibm', sub: { benefCheck: true } }, DRYENV, ({ f, rep }) => {
    const v = sv9(rep), bc = rep.dry.benef_commit || {};
    ok(f.p_st === 'ok' && v.benef.st === 'ok' && v.stop.st === 'before-confirm' && bc.selected === true && bc.via === 'mark' && bc.closed && bc.shown && !bc.err && rep.dry.pre.ok, 'benef ok + اتثبّت (' + JSON.stringify(bc) + ')');
  });
  await scenario('🚀 (932) من الشاشة: checkbox + تثبيت ⇒ تقديم عادي', { mode: 'tx', kind: 'ibm', otp: T.otp, sub: { on: true, benefCheck: true } }, SUBENV, ({ st, f, rep }) => {
    ok(f.p_st === 'ok' && rep.tx.st === 'submitted' && st.uiSubmits === 1, 'submitted (' + f.p_stop + ')');
  });
  await scenario('🚀 (932) من الشاشة: المستفيد ما اتثبّتش (#524) ⇒ benef-not-committed قبل «استمر»', { mode: 'tx', kind: 'ibm', otp: T.otp, sub: { on: true, benefCheck: true, benefNever: true } }, SUBENV, ({ st, f, rep, states }) => {
    const bc = rep.dry.benef_commit || {};
    ok(f.p_st === 'failed' && f.p_stop === 'benef-not-committed' && JSON.stringify(states) === '["failed"]' && !/cont/.test(st.traces.join(',')) && !st.ui, 'وقف قبل «استمر» (' + f.p_stop + ' ' + st.traces.join(',') + ')');
    ok(bc.err === true && bc.selected === false && !bc.shown, 'التشخيص: «برجاء اختيار المستفيد» + مش متعلّم (' + JSON.stringify(bc) + ')');
  });
  await scenario('🚀 (932) من الشاشة: البنك طالب الوصف ⇒ «تحويل» ⇒ تقديم', { mode: 'tx', kind: 'ibm', otp: T.otp, noReason: true, sub: { on: true, benefCheck: true, reasonReq: true } }, SUBENV, ({ st, f, rep }) => {
    ok(f.p_st === 'ok' && rep.tx.st === 'submitted' && rep.dry.pre.reason_forced === true && !/cont-invalid/.test(st.traces.join(',')), 'الوصف اتكتب قبل «استمر» ⇒ submitted (' + f.p_stop + ' ' + JSON.stringify(rep.dry.pre) + ')');
  });
  // ═══ (935 · #532) «استمر» من غير أي أثر ⇒ blur قبل الضغطة + تشخيص + محاولة تانية (Enter) · (#531) مزامنة شغالة بنفس الدخول ⇒ استنى/ارفض ═══
  const SUBC = (x) => ({ mode: 'tx', kind: 'ibm', otp: T.otp, sub: { on: true, benefCheck: true, ...x } });
  await scenario('🚀 (935) الضغطة بتتاكل لو خانة مركّز عليها ⇒ blur الأول ⇒ تقديم من أول ضغطة', SUBC({ contEat: true }), SUBENV, ({ st, rep }) => {
    ok(rep.tx.st === 'submitted' && !(rep.tx.clicks || {}).continue2 && !rep.tx.after_continue, 'submitted من غير محاولة تانية (' + rep.tx.why + ')');
  });
  await scenario('🚀 (935) أول «استمر» ما عملش حاجة ⇒ تشخيص (مفيش طلبات/أخطاء) ⇒ Enter ⇒ تقديم', SUBC({ contFirstNoop: true }), SUBENV, ({ rep }) => {
    const ac = rep.tx.after_continue || {};
    ok(rep.tx.st === 'submitted' && rep.tx.clicks.continue2 === 'enter' && Array.isArray(ac.api) && ac.api.length === 0 && ac.invalid.length === 0 && !ac.url_changed, 'continue2=enter ⇒ submitted (' + rep.tx.why + ' ' + JSON.stringify(ac) + ')');
  });
  await scenario('🚀 (935) «استمر» مالوش أثر خالص ⇒ continue-no-effect (رجوع · مفيش validate)', SUBC({ contNoop: true }), SUBENV, ({ st, rep, states }) => {
    ok(rep.tx.st === 'failed' && rep.tx.why === 'continue-no-effect' && rep.tx.clicks.continue2 === 'enter' && !st.posts.some((x) => /validate|initiate|transfer$/.test(x)) && st.otpGiven === 0, 'continue-no-effect (' + rep.tx.why + ' ' + states.join(',') + ')');
  });
  await scenario('🚀 (935) خانة مخفية ng-invalid ⇒ continue-invalid:beneficiaryId (من غير محاولة تانية)', SUBC({ contHiddenInvalid: true }), SUBENV, ({ rep }) => {
    ok(rep.tx.st === 'failed' && rep.tx.why === 'continue-invalid:beneficiaryId' && !(rep.tx.clicks || {}).continue2, 'continue-invalid (' + rep.tx.why + ')');
  });
  await scenario('🚀 (935) توست بعد «استمر» ⇒ continue-msg + الرسالة من غير أرقام', SUBC({ contToast: true }), SUBENV, ({ rep }) => {
    const m = ((rep.tx.after_continue || {}).msgs || []).join(' ');
    ok(rep.tx.st === 'failed' && rep.tx.why === 'continue-msg' && /برجاء المحاولة لاحقاً/.test(m) && !/40417/.test(JSON.stringify(rep)), 'continue-msg (' + rep.tx.why + ' ' + m + ')');
  });
  await scenario('🚀 (935) مزامنة شغالة بنفس الدخول ⇒ استنى لحد ما تخلص ⇒ تقديم', { ...SUBC({}), syncBusyMs: 1500 }, { ...SUBENV, BM_TF_SYNC_POLL_MS: '300' }, ({ st, rep }) => {
    const q = (st.syncQ || [])[0] || {};
    ok(rep.tx.st === 'submitted' && rep.sync_wait && rep.sync_wait.polls > 1 && rep.sync_wait.busy === false && q.login_id === 'eq.1' && q.status === 'eq.running' && q.id === 'neq.9', 'استنى ثم submitted (' + JSON.stringify(rep.sync_wait) + ' ' + JSON.stringify(q) + ')');
  });
  await scenario('🚀 (935) مهمة تحويل أحدث (رقم أكبر) شغالة ⇒ ما بنستناهاش', { ...SUBC({}), syncRows: [{ id: 50, kind: 'transfer' }] }, SUBENV, ({ rep }) => {
    ok(rep.tx.st === 'submitted' && !rep.sync_wait, 'مفيش انتظار (' + JSON.stringify(rep.sync_wait || null) + ')');
  });
  // ═══ (936 · bmfix936) شاشة البنك بالمعرّفات الحقيقية من تسجيل Chrome Recorder بتاع المالك ═══
  const RC = (x, o) => ({ mode: 'tx', kind: 'ibm', otp: T.otp, ...(o || {}), sub: { on: true, real: true, ...x } });
  await scenario('🚀 (936) شاشة التسجيل: أيقونة التحويلات ⇒ الحساب بآخر 4 ⇒ المستفيد ⇒ المبلغ ⇒ «الان» ⇒ استمر ⇒ تنفيذ التحويل ⇒ 6 خانات ⇒ تقديم', RC({}), SUBENV, ({ st, f, rep, states }) => {
    const d = rep.dry || {}, ar = d.acct_rec || {}, br = d.benef_rec || {}, rb = rep.tx.rec_btn || {};
    ok(f.p_st === 'ok' && rep.tx.st === 'submitted' && JSON.stringify(states) === '["otp_wait","submitted"]' && st.uiSubmits === 1 && st.uiOtp === T.otp, 'submitted بالرمز الصح (' + f.p_stop + ' ' + rep.tx.why + ')');
    ok(d.nav === 'rec' && ar.st === 'ok' && ar.how === 'tail' && ar.closed && br.st === 'ok' && br.closed && d.benef_commit && d.benef_commit.shown, 'التنقّل + الحساب + المستفيد بالمعرّفات (' + JSON.stringify({ nav: d.nav, ar, br, bc: d.benef_commit }) + ')');
    ok(d.pre && d.pre.schedule_set === 'rec-set' && d.pre.ok && d.amount && d.amount.rec === 1 && d.amount.ok, '«الان» من الـfieldset + المبلغ (' + JSON.stringify({ pre: d.pre, amt: d.amount }) + ')');
    ok(rb.continue === 'exact' && rb.confirm === 'exact' && rb.final === 'exact' && rep.tx.otp_field === 'boxes:6' && rep.tx.otp_filled === 6, 'الأزرار بالمعرّف (#btn-details-submit/#transfer-review-make-tansfer/#bm-otp-primary-btn) + 6 خانات (' + JSON.stringify(rb) + ' ' + rep.tx.otp_field + ')');
    ok(/cont/.test(tr(st)) && /ok1/.test(tr(st)) && /final/.test(tr(st)) && !/newbenef|nav-ach|back|cont-invalid/.test(tr(st)), 'الضغطات (' + tr(st) + ')');
    ok(rep.tx.review && rep.tx.review.ok && rep.tx.review.benef === 'tail' && rep.tx.closed === 1 && rep.logout.conf === 1 && /^btn:200$/.test(rep.logout.ui), 'المراجعة + «اغلاق» + الخروج بـ#logout-btn ⇒ #conf-logout-btn (' + JSON.stringify(rep.logout) + ')');
    ok(Array.isArray((d.panel_ids || {}).benef) && d.panel_ids.benef.includes('input#from-account-list-search-input') && d.panel_ids.benef.some((x) => /account-number-lbl-N/.test(x)), 'تشخيص معرّفات الدرج من غير قيم (' + JSON.stringify(d.panel_ids) + ')');
  });
  await scenario('🚀 (936) نفس الشاشة بالطريقة القديمة (BM_TF_REC=0) ⇒ continue-invalid:field — نفس فشل آخر محاولة («الان» راديو مخصّص ما اتداسش)', RC({}, { noReason: true }), { ...SUBENV, BM_TF_REC: '0' }, ({ st, rep }) => {
    ok(rep.tx.st === 'failed' && rep.tx.why === 'continue-invalid:field' && /cont-invalid/.test(tr(st)) && !st.uiSubmits && st.otpGiven === 0, 'اتكرّر الفشل القديم (' + rep.tx.why + ' · schedule=' + (rep.dry.pre || {}).schedule_set + ' · ' + tr(st) + ')');
  });
  await scenario('🚀 (936) شاشة التسجيل: رمز غلط (زي تسجيل المالك) ⇒ رسالة البنك ⇒ وقوف من غير إعادة', RC({}, { otp: '111111' }), SUBENV, ({ st, f, rep }) => {
    ok(f.p_st === 'failed' && /^bank-reject/.test(f.p_stop) && st.uiSubmits === 1 && st.otpGiven === 1 && !rep.tx.closed, 'bank-reject محاولة واحدة (' + f.p_stop + ')');
  });
  await scenario('🚀 (936) شاشة التسجيل: المبلغ في المراجعة مختلف ⇒ «الرجوع» ⇒ «نعم، أريد الإلغاء» من غير تنفيذ', RC({ amtOff: 1 }), SUBENV, ({ st, rep }) => {
    ok(rep.tx.st === 'failed' && /^review-mismatch:amount/.test(rep.tx.why) && /back-yes/.test(tr(st)) && !/ok1|final/.test(tr(st)) && st.otpGiven === 0 && /\+yes$/.test(rep.tx.back || ''), 'رجوع من غير تنفيذ (' + rep.tx.why + ' ' + rep.tx.back + ' ' + tr(st) + ')');
  });
  // ═══ (V4.948 · ach949) 🏦 بنك محلي (ACH) لمستفيد مسجّل: تقديم كامل من الشاشة + كل السلبيات ═══
  { const Q = { amount: 250, acct: T.achAcct, from: T.from }, W = (x) => NBN.achWrite({ stage: 'final', method: 'POST', path: '/api/corporate/outside-transfer/ach/submit-payment', otp: '1', body: JSON.stringify({ amount: '250.00', account: T.from }), ...Q, ...x });
    console.log('▶ (ach949) فحص الكتابات والمراجعة — دوال صافية');
    ok(W({}).ok && W({ body: JSON.stringify({ amount: 250, paymentBankDetails: { iban: T.achAcct } }) }).ok, 'التقديم الصح مسموح');
    const bad = [['من غير رمز', { otp: '' }, 'final-not-submit'], ['مبلغ تاني', { body: '{"amount":251}' }, 'final-amount'], ['من غير مبلغ', { body: '{"x":1}' }, 'final-no-amount'], ['مبلغين', { body: '{"amount":250,"d":{"amount":9}}' }, 'final-amount'], ['حساب تاني', { body: JSON.stringify({ amount: 250, account: '1009998887771' }) }, 'final-acct'], ['داخل البنك', { path: '/api/corporate/inside-transfer/transfer' }, 'final-path'], ['PUT', { method: 'PUT' }, 'final-path'], ['رسوم', { path: '/api/corporate/outside-transfer/ach/calculateFees' }, 'final-not-submit'], ['تقديم وقت «استمر»', { stage: 'continue', otp: '' }, 'submit-early'], ['تقديم وقت التأكيد', { stage: 'confirm', otp: '', path: '/api/corporate/outside-transfer/ach' }, 'submit-early'], ['رمز بدري', { stage: 'confirm', path: '/api/x/validate' }, 'otp-early']];
    for (const [n, x, w] of bad) ok(W(x).why === w && !W(x).ok, n + ' ⇒ ' + W(x).why);
    ok(W({ stage: 'confirm', otp: '', path: '/api/corporate/outside-transfer/ach/initiate' }).ok, 'بدء العملية وقت التأكيد مسموح');
    const V = (a, m) => NBN.reviewAch('المبلغ: ' + (m || '250.00') + ' EGP\nالرسوم: 5.00 EGP\nإلى: X\n' + a, Q), dg = T.achAcct.slice(0, -5) + '9' + T.achAcct.slice(-4);
    ok(V(T.achAcct).benef === 'full' && V(T.achAcct.match(/.{1,4}/g).join(' ')).benef === 'full' && V('**** ' + T.achAcct.slice(-4)).benef === 'tail' && V('').benef === '' && V(dg).benef === '' && V(T.achAcct + '\n' + dg).benef === '' && !V(T.achAcct, '2500').amount && !V(T.achAcct, '250.50').amount, 'المراجعة: كامل/متقسّم/آخر 4 بنجوم ⇒ تمام · من غير رقم/آيبان تاني/مبلغ مختلف ⇒ وقوف');
    const I = T.newIban, U = { amount: 250, acct: I, from: T.from }, z = (x) => NBN.reviewAch('المبلغ: 250.00\nإلى: ' + x, U).benef; ok(z(I) === 'full' && z(I.slice(-17)) === 'full' && z('EG' + (I.slice(2, 4) === '11' ? '12' : '11') + I.slice(4)) === '' && z(I.slice(0, 5) + '9' + I.slice(6)) === '', 'آيبان 27 رقم: كامل/رقم الحساب ⇒ تمام · خانة مختلفة (بنك/تحقق) ⇒ وقوف'); }
  const AX = (x, o) => ({ mode: 'tx', kind: 'ach', otp: T.otp, ...(o || {}), sub: { on: true, real: true, ...x } }), AENV = { BM_TF_SUBMIT: '1', BM_TF_ACH: '1' };
  const noPay = (st) => !st.uiSubmits && st.otpGiven === 0 && st.takes === 0;
  await scenario('🏦 (ach949) محلي كامل: فورم #612 ⇒ مراجعة برقم الحساب ⇒ رمز التوكين ⇒ تقديم واحد ⇒ مرجع', AX({}), AENV, ({ st, f, rep, states }) => {
    ok(f.p_st === 'ok' && rep.tx.st === 'submitted' && JSON.stringify(states) === '["otp_wait","submitted"]' && st.states[1].ref === T.ref, 'submitted + المرجع (' + f.p_stop + ' ' + rep.tx.why + ')');
    ok(st.uiSubmits === 1 && st.uiPath === '/api/corporate/outside-transfer/ach/submit-payment' && st.uiOtp === T.otp && Number(st.uiBody.amount) === Number(T.amount) && st.uiBody.paymentBankDetails.beneficiaryAccountNumber === T.achAcct, 'طلب واحد بالمبلغ والآيبان والرمز الصح');
    ok(rep.tx.review.ok && rep.tx.review.benef === 'full' && rep.tx.review.fees === 57.5 && rep.tx.review.total_ok === true && st.states[0].info.fees === '57.5' && rep.tx.ach_mode === 'normal' && rep.tx.fees_ep === 'ach', 'المراجعة + الرسوم + «تحويل عادي» (' + JSON.stringify(rep.tx.review) + ')');
    ok(st.fees >= 1 && /^cont,ok1,final$/.test(tr(st)), 'الضغطات: ' + tr(st)); });
  // ═══ (V4.949) المراجعة الحقيقية + من يدفع العمولة + الملخص قبل الرمز ═══
  { const RX = (o = {}) => ['رصيد الحساب بعد EGP 98,457.90', 'إلى', 'حساب - البنك التجريبي', T.achAcct + ' - EGP', 'تفاصيل التحويل', 'مبلغ التحويل', 'EGP ' + (o.a || '250.00'), 'تحويل عادي', 'العمولة المطبقة : EGP 57.5', 'من سيدفع', o.p || 'سأدفع العمولة', (o.w || 'اجمالى') + ' المبلغ', 'EGP ' + (o.t || '307.50'), 'سبب التحويل', 'دفعة 12', 'تاريخ التحويل', '24/12/2026'].join('\n'), Q = { acct: T.achAcct, from: T.from, amount: 250 };
    console.log('▶ (V4.949) المراجعة الحقيقية — دوال صافية');
    for (const w of ['اجمالى', 'إجمالي', 'اجمالي', 'إجمالى']) { const v = NBN.reviewAch(RX({ w }), Q), m = NBN.reviewSummary(RX({ w })); ok(v.amount && v.benef === 'full' && m.amount === 250 && m.fees === 57.5 && m.total === 307.5 && m.after === 98457.9 && m.fee_by === 'us' && m.mode === 'normal' && m.date === '24/12/2026', '«' + w + ' المبلغ» ⇒ المبلغ والعمولة والإجمالي والرصيد (' + JSON.stringify([v, m]) + ')'); }
    ok(!NBN.reviewAch(RX({ a: '251.00', t: '308.50' }), Q).amount && !NBN.reviewAch(RX({ a: '2,500.00', t: '2,557.50' }), Q).amount, 'مبلغ مختلف في الشكل الحقيقي ⇒ وقوف');
    ok(NBN.reviewSummary(RX({ p: 'المستفيد سيدفع العمولة', t: '250.00' })).fee_by === 'benef' && NBN.payerIn('سأدفع العمولة\nالمستفيد سيدفع العمولة') === 'both' && NBN.payerIn('العمولة 5') === '', 'من يدفع العمولة من النص');
    const m0 = NBN.reviewSummary('من سيدفع\nسأدفع العمولة\n2026/12/24\nاجمالي المبلغ\nتاريخ 24-12-2026'); ok(m0.fees == null && m0.total == null, 'التاريخ مش عمولة ولا إجمالي (' + JSON.stringify(m0) + ')');
    const B = (v, f) => NBN.achWrite({ stage: 'final', method: 'POST', path: '/api/corporate/outside-transfer/ach/submit-payment', otp: '1', body: JSON.stringify({ amount: 250, ...(v === undefined ? {} : { feesPaidByUs: v }) }), ...Q, feeBy: f });
    ok(B(true, 'us').ok && B(false, 'benef').ok && B(undefined, 'us').ok && B('false', 'benef').ok && B(false, 'us').why === 'final-fee-by' && B(true, 'benef').why === 'final-fee-by', 'feesPaidByUs في الطلب لازم يطابق الاختيار'); }
  const RVI = (st) => ((st.states.find((x) => x.s === 'otp_wait') || {}).info || {}).review || {};
  await scenario('🏦 (V4.949) سأدفع العمولة (الافتراضي) ⇒ الملخص مع otp_wait والقيم مش في التقرير', AX({}), AENV, ({ st, rep }) => { const v = RVI(st), a = Number(T.amount);
    ok(rep.tx.st === 'submitted' && st.uiBody.feesPaidByUs === true && !/fee-/.test(tr(st)), rep.tx.st + ' ' + rep.tx.why);
    ok(v.amount === a && v.fees === 57.5 && v.total === a + 57.5 && v.after === 98457.9 && v.fee_by === 'us' && v.mode === 'normal' && v.date === '24/12/2026' && /3:00 مساءً في يوم العمل التالي/.test(v.note), 'الملخص (' + JSON.stringify(v) + ')');
    ok(!/98457|98,457|24\/12\/2026/.test(JSON.stringify(rep)) && !JSON.stringify(rep).includes(String(a + 57.5)), 'الرصيد والإجمالي والتاريخ مش في التقرير'); });
  for (const [n, x] of [['راديو عادي', {}], ['راديو مخصّص', { feeRadio: 'custom' }]])
    await scenario('🏦 (V4.949) المستفيد سيدفع العمولة — ' + n + ' ⇒ اتختار واتأكد واتقدّم', AX(x, { feeBy: 'benef' }), AENV, ({ st, rep }) => ok(rep.tx.st === 'submitted' && st.uiBody.feesPaidByUs === false && /fee-benef/.test(tr(st)) && rep.dry.fee_by.st === 'ok' && rep.tx.review.fee_by === 'benef' && RVI(st).fee_by === 'benef' && RVI(st).total === Number(T.amount), rep.tx.st + ' ' + rep.tx.why + ' ' + tr(st) + ' ' + JSON.stringify(rep.dry.fee_by)));
  for (const [n, x, o, w] of [['الخانة مش موجودة والمطلوب المستفيد', { feeRadio: 'none' }, { feeBy: 'benef' }, /^fee-by-not-found$/], ['الاختيار ما بيتغيّرش', { feeRadio: 'stuck' }, { feeBy: 'benef' }, /^fee-by-not-set$/], ['الاختيار رجع للافتراضي قبل «استمر»', { feeRadio: 'back' }, { feeBy: 'benef' }, /^(fee-by-changed|review-mismatch:fee-by)$/], ['المراجعة بتقول المستفيد والمطلوب نحن', { rvFee: 'benef' }, {}, /^review-mismatch:fee-by$/], ['المراجعة من غير الاختيار والمطلوب المستفيد', { rvFee: 'none' }, { feeBy: 'benef' }, /^review-mismatch:fee-by$/], ['الإجمالي غلط', { totOff: 3 }, {}, /^review-mismatch:total$/]])
    await scenario('🏦 (V4.949) ' + n + ' ⇒ وقوف قبل الرمز', AX(x, o), AENV, ({ st, rep }) => ok(rep.tx.st === 'failed' && w.test(rep.tx.why) && noPay(st) && !/ok1|final/.test(tr(st)), rep.tx.why + ' · ' + tr(st)));
  await scenario('🏦 (V4.949) الخانة مش موجودة والمطلوب الافتراضي ⇒ يكمّل', AX({ feeRadio: 'none' }), AENV, ({ st, rep }) => ok(rep.tx.st === 'submitted' && st.uiSubmits === 1 && rep.dry.fee_by.st === 'default', rep.tx.st + ' ' + rep.tx.why));
  await scenario('🏦 (V4.949) طلب التقديم فيه من يدفع غير المختار ⇒ ما بيوصلش البنك', AX({ achBody: 'fee' }), AENV, ({ st, rep }) => ok(!st.uiSubmits && rep.tx.why === 'no-final-request:final-fee-by', rep.tx.why));
  await scenario('🏦 (V4.949) شكل المراجعة القديم ⇒ لسه شغال', AX({ achLay: 'old' }), AENV, ({ st, rep }) => ok(rep.tx.st === 'submitted' && st.uiSubmits === 1 && rep.tx.review.fees === 5, rep.tx.st + ' ' + rep.tx.why));
  await scenario('🚀 (V4.949) داخل بنك مصر: مفيش اختيار عمولة ⇒ يتجاهل، والملخص بيتبعت', RC({}, { feeBy: 'benef' }), SUBENV, ({ st, rep }) => ok(rep.tx.st === 'submitted' && !rep.dry.fee_by && RVI(st).fees === 5 && RVI(st).fee_by === undefined, rep.tx.st + ' ' + rep.tx.why + ' ' + JSON.stringify(RVI(st))));
  await scenario('🏦 (ach949) المراجعة بآخر 4 ونجوم ⇒ تقديم', AX({ achRv: 'tail' }), AENV, ({ st, rep }) => ok(rep.tx.st === 'submitted' && st.uiSubmits === 1 && rep.tx.review.benef === 'tail', rep.tx.st + ' ' + rep.tx.why));
  {
    const A = (t, m) => NBN.amtAch(t, m || '10'), F = '\nالرسوم: 57.50 EGP';
    ok([ 'المبلغ المخصوم\n67.50 EGP\nمبلغ التحويل\n10.00 EGP' + F, 'المبلغ الإجمالي 67.50 جنيه\nالمبلغ 10 جنيه' + F, 'المبلغ\nالرصيد المتاح 5,000.00\n10.00 EGP' + F, 'المبلغ المخصوم 67.50 EGP' + F ].every((t) => A(t).ok), '(V4.949) المبلغ + المجموع + الرصيد ⇒ مقبول');
    ok([ 'المبلغ: 11.00 EGP' + F, 'المبلغ 100.00 EGP' + F, 'المبلغ 10,000.00 EGP' + F, 'المبلغ 10 ألف' + F, 'المبلغ 68.50 EGP' + F, 'التاريخ 10/12/2026 10:10' + F, 'حساب ****10', 'الرسوم: 10.00 EGP', 'الرصيد المتاح: 10.00 EGP', '' ].every((t) => !A(t).ok), '(V4.949) مبلغ مختلف/تاريخ/رسوم/رصيد ⇒ وقوف');
    ok(!/\d/.test(JSON.stringify(A('المبلغ: 11.00 EGP' + F).seen)), 'التقرير من غير أرقام');
  }
  await scenario('🏦 (V4.949) مبلغين في المراجعة (#618): المخصوم بالرسوم + المبلغ ⇒ تقديم', AX({ achAmt: 'two' }), AENV, ({ st, rep }) => ok(rep.tx.st === 'submitted' && st.uiSubmits === 1 && /^ach-amt/.test(rep.tx.review.amount_how), rep.tx.st + ' ' + rep.tx.why + ' ' + JSON.stringify(rep.tx.review)));
  await scenario('🏦 (V4.949) مبلغين والاتنين غلط ⇒ وقوف', AX({ achAmt: 'two', amtOff: 1 }), AENV, ({ st, rep }) => ok(/^review-mismatch:amount/.test(rep.tx.why) && noPay(st), rep.tx.why));
  await scenario('🏦 (ach949) اسم مختلف والرقم صح ⇒ ما بيوقفش', AX({ achRv: 'nm' }), AENV, ({ rep }) => ok(rep.tx.st === 'submitted' && rep.tx.review.name !== 'ok', rep.tx.st + ' name=' + rep.tx.review.name));
  for (const [n, x, w] of [['مبلغ مختلف', { amtOff: 1 }, /^review-mismatch:amount/], ['حساب مختلف بنفس آخر 4', { achRv: 'wrong' }, /^review-mismatch:benef$/], ['الاسم بس من غير رقم', { achRv: 'name' }, /^review-mismatch:benef$/], ['شاشة مراجعة مش معروفة', { achNoBtn: 1 }, /^review-not-found$/], ['«تحويل لحظي» هو المختار', { achInstant: 1 }, /^ach-instant$/]])
    await scenario('🏦 (ach949) ' + n + ' ⇒ وقوف قبل الرمز', AX(x), AENV, ({ st, f, rep, states }) => ok(f.p_st === 'failed' && w.test(rep.tx.why) && noPay(st) && JSON.stringify(states) === '["failed"]' && !/ok1|final/.test(tr(st)), rep.tx.why + ' · ' + tr(st)));
  await scenario('🏦 (ach949) الصفحة بتقدّم من غير رمز ⇒ اتمنع قبل ما يوصل البنك', AX({ achEarly: 1 }), AENV, ({ st, rep }) => ok(rep.tx.why === 'no-otp-field' && noPay(st) && rep.tx.writes.some((q) => !q.ok && q.why === 'submit-early'), rep.tx.why + ' ' + rep.tx.ach_block));
  await scenario('🏦 (ach949) الصفحة بعتت التقديم مرتين ⇒ التانية اتمنعت', AX({ double: 1 }), AENV, ({ st, rep }) => ok(st.uiSubmits === 1 && rep.tx.st === 'submitted' && rep.tx.writes.filter((q) => q.stage === 'final' && q.ok).length === 1 && rep.tx.writes.some((q) => q.stage === 'done' && !q.ok), 'واصل للبنك ' + st.uiSubmits));
  await scenario('🏦 (ach949) استعلام رسوم قبل التقديم ⇒ ما بياخدش المرة الوحيدة', AX({ achFeesLate: 1 }), AENV, ({ st, rep }) => ok(st.uiSubmits === 1 && rep.tx.st === 'submitted' && rep.tx.writes.some((q) => q.why === 'final-not-submit'), rep.tx.st + ' ' + rep.tx.why));
  for (const [n, k, w] of [['بمبلغ غير الطلب', 'amt', 'final-amount'], ['بحساب غير المستفيد', 'acct', 'final-acct']])
    await scenario('🏦 (ach949) طلب التقديم نفسه ' + n + ' ⇒ ما بيوصلش البنك', AX({ achBody: k }), AENV, ({ st, rep }) => ok(!st.uiSubmits && rep.tx.st === 'failed' && rep.tx.why === 'no-final-request:' + w, rep.tx.why));
  await scenario('🏦 (ach949) رمز غلط ⇒ البنك رفض، محاولة واحدة', AX({}, { otp: '111111' }), AENV, ({ st, rep }) => ok(rep.tx.st === 'failed' && /^bank-reject/.test(rep.tx.why) && st.uiSubmits === 1 && st.otpGiven === 1, rep.tx.why));
  // ═══ (V4.950) «تحويل لحظي» + مستفيد غير مسجّل لبنك محلي ═══
  { console.log('▶ (V4.950) دوال صافية: النوع والبنك'); const Q = { stage: 'final', method: 'POST', otp: '1', amount: 250, acct: T.achAcct, from: T.from, body: '{"amount":250}' }, W = (x) => NBN.achWrite({ ...Q, ...x }).why || 'ok', PA = '/api/corporate/outside-transfer/ach/submit-payment', PI = '/api/corporate/outside-transfer/ipn/submit-payment';
    ok(W({ path: PI, mode: 'instant' }) === 'ok' && W({ path: PA, mode: 'normal' }) === 'ok' && W({ path: PA, mode: 'instant' }) === 'final-mode' && W({ path: PI, mode: 'normal' }) === 'final-mode', 'مسار التقديم لازم يطابق النوع');
    const bb = (o) => W({ path: PA, mode: 'normal', bic: 'TESTEGC3XXX', body: JSON.stringify({ amount: 250, paymentBankDetails: { accountNumber: T.achAcct, swiftCode: 'TESTEGC3', ...o } }) }); ok(bb({}) === 'ok' && bb({ swiftCode: 'OTHREGCX' }) === 'final-bank' && bb({ swiftCode: undefined }) === 'final-bank' && bb({ accountNumber: undefined }) === 'final-bank', 'غير المسجّل: كود البنك والحساب لازم يبانوا في الطلب');
    const B = { bank_code: '0003', bank_ar: 'بنك تجريبي 3', acct: T.newAcct }; ok(NBN.newBeneBadAch(B) === '' && NBN.newBeneBadAch({ ...B, acct: T.newAchIban }) === '' && NBN.newBeneBadAch({ ...B, bank_code: '' }) === 'bank' && NBN.newBeneBadAch({ ...B, bank_code: '0002' }) === 'bank' && NBN.newBeneBadAch({ ...B, acct: T.newIban }) === 'bank' && NBN.newBeneBadAch({ ...B, acct: T.newAchIban.slice(0, -1) + '0' }) === 'iban', 'بنك فاضي/بنك مصر/آيبان لبنك تاني ⇒ وقوف');
    ok(NBN.bankSame('بنك  تجريبى 3', B) && !NBN.bankSame('بنك تجريبي 3- مصر', B) && !NBN.bankSame('بنك تجريبي', B) && NBN.bankIn('إلى\nحساب - بنك تجريبي 3\nX', B) && !NBN.bankIn('حساب - بنك تجريبي 33', B), 'اسم البنك بالظبط بس'); }
  const IX = (x, o) => AX(x, { txMode: 'instant', payRef: 1, ...(o || {}) });
  await scenario('⏱ (V4.950) لحظي كامل: الراديو اتحوّل ⇒ مراجعة «تحويل لحظي» + عمولته ⇒ تقديم على مسار ipn ⇒ مرجع', IX({ noTD: 1 }), AENV, ({ st, rep, states }) => {
    ok(rep.tx.st === 'submitted' && JSON.stringify(states) === '["otp_wait","submitted"]' && st.states[1].ref === T.payRef, 'submitted + مرجع data.paymentId (' + rep.tx.why + ' ' + JSON.stringify(rep.dry.mode) + ')');
    ok(st.uiSubmits === 1 && st.uiPath === '/api/corporate/outside-transfer/ipn/submit-payment' && st.ipnFees >= 1 && rep.tx.fees_ep === 'ipn' && rep.tx.ach_mode === 'instant', 'المسار ' + st.uiPath + ' · رسوم ' + rep.tx.fees_ep);
    ok(rep.tx.review.mode_ok && rep.tx.review.fees === 60 && rep.tx.review.fee_q === 'same' && st.states[0].info.review.mode === 'instant' && st.states[0].info.fees === '60', 'الملخص: النوع + 60 (' + JSON.stringify(rep.tx.review) + ')');
    ok(/^mode-instant,cont,ok1,final$/.test(tr(st)), tr(st)); });
  await scenario('⏱ (V4.950) لحظي: الفورم رجّعه «عادي» بعد المبلغ ⇒ يتعاد اختياره ويتقدّم لحظي', IX({ ipnR: 'reset' }), AENV, ({ st, rep }) => ok(rep.tx.st === 'submitted' && /\/ipn\//.test(st.uiPath) && tr(st).split('mode-instant').length === 3, rep.tx.why + ' ' + tr(st)));
  for (const [n, x, w, c] of [['الراديو ما بيتغيّرش', { ipnR: 'stuck' }, /^mode-not-set$/, 0], ['مفيش اختيار لحظي في الشاشة', { ipnR: 'none' }, /^mode-not-found$/, 0], ['اللحظي مقفول في الشاشة', { ipnR: 'dis' }, /^mode-disabled$/, 0], ['المبلغ فوق حد البنك', { amtLim: 1 }, /^form-not-ready$/, 0], ['بنك المستفيد غير مشترك', { limMsg: 1 }, /^continue-/, 1], ['المراجعة «عادي»', { rvMode: 'normal' }, /^review-mismatch:mode$/, 1], ['المراجعة من غير نوع معروف', { rvMode: 'none' }, /^review-mismatch:mode/, 1], ['المراجعة من غير عمولة', { rvNoFee: 1 }, /^review-mismatch:.*fees/, 1], ['شاشة مراجعة مش معروفة', { achNoBtn: 1 }, /^review-not-found$/, 1]])
    await scenario('⏱ (V4.950) لحظي: ' + n + ' ⇒ وقوف قبل الرمز ومن غير تبديل لعادي', IX(x), AENV, ({ st, rep }) => ok(rep.tx.st === 'failed' && w.test(rep.tx.why) && noPay(st) && !/ok1|final|mode-normal/.test(tr(st)) && /cont/.test(tr(st)) === !!c && (!(x.amtLim || x.limMsg) || /اللحظي/.test(st.states[0].err)), rep.tx.why + ' · ' + tr(st) + ' · ' + (st.states[0] || {}).err));
  await scenario('⏱ (V4.950) لحظي والصفحة بعتت على مسار العادي ⇒ ما بيوصلش البنك', IX({ achBody: 'mode' }), AENV, ({ st, rep }) => ok(!st.uiSubmits && rep.tx.why === 'no-final-request:final-mode', rep.tx.why));
  await scenario('⏱ (V4.950) عادي والصفحة بعتت على مسار اللحظي ⇒ ما بيوصلش البنك', AX({ achBody: 'mode' }), AENV, ({ st, rep }) => ok(!st.uiSubmits && rep.tx.why === 'no-final-request:final-mode', rep.tx.why));
  await scenario('⏱ (V4.950) المفتاح BM_TF_INSTANT=0 ⇒ وقوف قبل الشاشة (من غير تحويله لعادي)', IX({}), { ...AENV, BM_TF_INSTANT: '0' }, ({ st, rep }) => ok(rep.tx.why === 'instant-off-env' && !st.traces.length && noPay(st), rep.tx.why));
  const DX = (x, o) => ({ dry: true, kind: 'ach', ...(o || {}), sub: { on: true, real: true, noTD: 1, noVal: 1, ...x } });
  const dryOk = ({ st, f, rep }, m, stop) => ok(f.p_st === 'ok' && (f.p_stop || '') === stop && rep.dry.review && rep.dry.review.st === 'ok' && rep.dry.review.rv.mode_shown === m && !/ok1|final/.test(tr(st)) && tr(st).split('cont').length === 2 && !st.uiSubmits && !st.takes && !st.states.length, f.p_stop + ' · ' + tr(st) + ' · ' + JSON.stringify(rep.dry.review || rep.dry.new_benef));
  await scenario('🧪 (V4.950) جاف لحظي مسجّل ⇒ لحد المراجعة: «استمر» مرة وقراية النوع والعمولة ومن غير تنفيذ', DX({}, { txMode: 'instant' }), DRYENV, (x) => { dryOk(x, 'instant', ''); ok(x.rep.dry.review.rv.fees === 60 && x.st.shots.some((s) => /review/.test(s.path)), 'العمولة 60 + لقطة المراجعة'); });
  await scenario('🧪 (V4.950) جاف: المراجعة «عادي» والطلب لحظي ⇒ التجربة بتفشل بالسبب', DX({ rvMode: 'normal' }, { txMode: 'instant' }), DRYENV, ({ st, f }) => ok(f.p_stop === 'dry-review-mismatch:mode' && !/ok1/.test(tr(st)), f.p_stop));
  await scenario('🧪 (V4.950) جاف: «استمر» طلّع طلب كتابة ⇒ اتمنع واتسجّل وما وصلش البنك', DX({ noVal: 0 }, { txMode: 'instant' }), DRYENV, ({ st, rep }) => ok((rep.dry.review.blocked || []).some((x) => /validate/.test(x)) && !(st.ui || []).length && !/ok1/.test(tr(st)), JSON.stringify(rep.dry.review)));
  await scenario('🧪 (V4.950) جاف عادي لمستفيد مسجّل ⇒ زي الأول من غير «استمر»', DX({}), DRYENV, ({ st, f, rep }) => ok(f.p_st === 'ok' && !f.p_stop && !rep.dry.review && !/cont/.test(tr(st)), f.p_stop + ' ' + tr(st)));
  const NL = { local: true };
  for (const [n, nb, o, m] of [['رقم حساب + قايمة البنك (زرار)', {}, {}, 'normal'], ['رقم حساب + قايمة قديمة (btn)', { bank: 'btn' }, {}, 'normal'], ['رقم حساب + قايمة select', { bank: 'select' }, {}, 'normal'], ['آيبان من غير قايمة بنك', { bank: 'none' }, { newIbanAch: true }, 'normal'], ['لحظي + رقم حساب', {}, { txMode: 'instant' }, 'instant']])
    await scenario('🧪📒 (V4.950) جاف غير مسجّل لبنك محلي: ' + n + ' ⇒ لحد المراجعة', DX({ newb: nb }, { ...NL, ...o }), DRYENV, (x) => { dryOk(x, m, ''); ok(x.rep.dry.new_benef.st === 'ok' && x.rep.dry.review.rv.benef === 'full' && x.rep.dry.review.rv.bank_ok, JSON.stringify(x.rep.dry.new_benef)); });
  for (const [n, nb, o, w] of [['خانات التاب مش مفهومة', { odd: 1 }, {}, 'dry-benef-new-no-field'], ['البنك مش في القايمة', { bankMiss: 1 }, {}, 'dry-benef-new-bank-not-listed'], ['اختيار البنك ما ثبتش', { bankStuck: 1 }, {}, 'dry-benef-new-bank-field'], ['رقم حساب ومفيش قايمة بنك', { bank: 'none' }, {}, 'dry-benef-new-no-bank'], ['المراجعة لبنك تاني', { rvBank: 'بنك غيره' }, {}, 'dry-review-mismatch:bank'], ['حساب الخصم اتغيّر', { acctReset: 1 }, {}, 'dry-account-changed:other']])
    await scenario('🧪📒 (V4.950) جاف غير مسجّل: ' + n + ' ⇒ وقوف بسبب واضح', DX({ newb: nb }, { ...NL, ...o }), DRYENV, ({ st, f, rep }) => ok(f.p_stop === w && !/ok1/.test(tr(st)) && (!/benef-new/.test(w) || (rep.dry.new_benef.shape || []).length > 0), f.p_stop + ' ' + tr(st)));
  // ═══ (bnk952 · مهمة #628) كارت «اختار بنك المستفيد» الحقيقي (trx-btn-selectBeneficiersBank) ⇒ درج ═══
  for (const [n, nb, o, x] of [['الكارت مقفول لحد كتابة الحساب', { lock: 1 }, {}, {}], ['الاسم على نفس الزرار (الشكل القديم)', { bankText: 1 }, {}, {}], ['الصف بيظهر بالبحث بس', { searchOnly: 1 }, {}, { via: 'search' }], ['من غير خانة بحث', { noSearch: 1 }, {}, {}], ['بعد الاختيار كارت + «تغيير»', { card: 1 }, {}, {}], ['اختيار البنك بيمسح الحساب', { clearAcct: 1 }, {}, { again: 1 }], ['الآيبان بيحدد البنك لوحده', { auto: 1 }, { newIbanAch: true }, { auto: 1 }], ['الآيبان بيحدده لوحده + كارت', { auto: 1, card: 1 }, { newIbanAch: true }, { auto: 1 }], ['لحظي + الكارت مقفول الأول', { lock: 1 }, { txMode: 'instant' }, {}]])
    await scenario('🏦 (bnk952) جاف: ' + n + ' ⇒ البنك الصح ولحد المراجعة', DX({ newb: nb }, { ...NL, ...o }), DRYENV, (y) => { dryOk(y, o.txMode || 'normal', ''); const q = y.rep.dry.new_benef;
      ok(q.st === 'ok' && q.chk.bank === 'ok' && y.rep.dry.review.rv.bank_ok && (x.auto ? q.bank_auto === 'ok' && !/bank-open/.test(tr(y.st)) : tr(y.st).split('bank-open').length === 2 && tr(y.st).split('bank-pick').length === 2 && y.st.shots.some((s) => /new-bank/.test(s.path))) && (!x.via || q.bank_pick.via === x.via) && !!q.acct_again === !!x.again, JSON.stringify(q) + tr(y.st)); });
  for (const [n, nb, o, w, sh] of [['بنك باسم قريب بس', { bankMiss: 1 }, {}, 'bank-not-listed', 1], ['نفس الاسم مرتين', { bankDup: 1 }, {}, 'bank-many', 1], ['الدرج بشكل مش معروف', { bankOdd: 1 }, {}, 'bank-panel', 1], ['الدرج ما فتحش', { noOpen: 1 }, {}, 'bank-no-open'], ['الكارت فضل مقفول', { lockEver: 1 }, {}, 'bank-disabled'], ['الاسم اللي ظهر بنك تاني', { wrongShow: 1 }, {}, 'bank-field'], ['الآيبان حدد بنك تاني', { auto: 'diff' }, { newIbanAch: true }, 'bank-auto-diff'], ['الآيبان حدد بنك تاني (كارت)', { auto: 'diff', card: 1 }, { newIbanAch: true }, 'bank-auto-diff']])
    await scenario('🏦 (bnk952) جاف: ' + n + ' ⇒ وقوف قبل «استمر»', DX({ newb: nb }, { ...NL, ...o }), DRYENV, ({ st, f, rep }) => { const q = rep.dry.new_benef, z = (q.bank_pick || {}).shape; ok(f.p_stop === 'dry-benef-new-' + w && !/cont|ok1/.test(tr(st)) && (q.shape || []).length > 0 && (!sh || (z && z.kinds.length > 2 && st.shots.some((s) => /new-bank/.test(s.path)))), f.p_stop + ' ' + tr(st) + ' ' + JSON.stringify(q.bank_pick || q)); });
  await scenario('🏦 (bnk952) تقديم حقيقي والمفتاح مفتوح: الدرج الحقيقي ⇒ مرة واحدة بالبنك الصح', AX({ newb: { lock: 1, card: 1 }, noTD: 1 }, { ...NL, achNew: true }), AENV, ({ st, rep }) => ok(rep.tx.st === 'submitted' && st.uiSubmits === 1 && tr(st).split('bank-pick').length === 2, rep.tx.why + ' ' + tr(st)));
  for (const [n, o, w] of [['البنك مش محدد من القايمة', { benefX: { bank_code: '' } }, 'benef-new-bad-bank'], ['بقى متسجّل في البنك', { achList: 'newAcct' }, 'benef-linked']])
    await scenario('🧪📒 (V4.950) جاف غير مسجّل: ' + n + ' ⇒ من غير فتح الشاشة', DX({ newb: {} }, { ...NL, ...o }), DRYENV, ({ st, f }) => ok(String(f.p_stop).includes(w) && !st.traces.length, f.p_stop));
  await scenario('📒🏦 (V4.950) تقديم حقيقي غير مسجّل والمفتاح مقفول ⇒ ach-off قبل الشاشة', AX({ newb: {} }, { ...NL, achNew: false }), AENV, ({ st, rep }) => ok(rep.tx.why === 'ach-off' && !st.traces.length && noPay(st), rep.tx.why));
  for (const m of ['normal', 'instant']) await scenario('📒🏦 (V4.950) تقديم حقيقي غير مسجّل والمفتاح مفتوح (' + m + ') ⇒ مرة واحدة بالبنك الصح', AX({ newb: {}, noTD: 1 }, { ...NL, achNew: true, txMode: m }), AENV, ({ st, rep }) => ok(rep.tx.st === 'submitted' && st.uiSubmits === 1 && st.uiPath.includes(m === 'instant' ? '/ipn/' : '/ach/') && st.uiBody.paymentBankDetails.beneficiaryAccountNumber === T.newAcct, rep.tx.why + ' ' + st.uiPath));
  for (const [n, o, e, w] of [['BM_TF_SUBMIT=0', {}, { BM_TF_SUBMIT: '0' }, 'submit-off-env'], ['BM_TF_SUBMIT فاضي', {}, { BM_TF_SUBMIT: '' }, 'submit-off-env'], ['submit_on=false', { submitOn: false }, {}, 'submit-off'], ['فوق الحد', { cap: 100 }, {}, 'cap'], ['BM_TF_ACHNEW=0', {}, { BM_TF_ACHNEW: '0' }, 'ach-new-off-env']])
    await scenario('📒🏦 (V4.950) غير مسجّل والمفتاح مفتوح + ' + n + ' ⇒ وقوف قبل الشاشة', AX({ newb: {}, noTD: 1 }, { ...NL, achNew: true, ...o }), { ...AENV, ...e }, ({ st, rep }) => ok(rep.tx.why === w && !st.traces.length && noPay(st) && !st.uiSubmits, rep.tx.why));
  await scenario('📒🏦 (V4.950) غير مسجّل: الطلب النهائي لبنك تاني ⇒ ما بيوصلش البنك', AX({ newb: {}, achBody: 'bank' }, { ...NL, achNew: true }), AENV, ({ st, rep }) => ok(!st.uiSubmits && rep.tx.why === 'no-final-request:final-bank', rep.tx.why));
  // ═══ (943 · 778) 📒 مستفيد مش متسجّل في البنك ═══
  const NC = (nb, o) => ({ ...RC({ newb: { ...nb }, rvNoAcct: true }, o), local: true });
  const never = (st, rep) => !/ok1|final/.test(tr(st)) && st.otpGiven === 0 && !st.states.some((x) => x.s === 'otp_wait') && !st.uiSubmits && !(st.ui || []).some((x) => x !== 'validate') && !!rep;
  for (const [n, nb, o] of [['المراجعة بالآيبان كامل', {}, {}], ['المراجعة برقم الحساب 16', { rv: 'acct16' }, {}], ['المراجعة متقسّمة بمسافات', { rv: 'spaced' }, {}], ['رقم حساب عادي مش آيبان', {}, { newPlain: true }]])
    await scenario('📒 (943) مستفيد جديد: ' + n + ' ⇒ تقديم', { ...NC(nb), ...o }, SUBENV, ({ st, f, rep, states }) => {
      const nbf = rep.dry.new_benef || {}, rv = rep.tx.review || {};
      ok(f.p_st === 'ok' && rep.tx.st === 'submitted' && JSON.stringify(states) === '["otp_wait","submitted"]' && st.uiSubmits === 1 && st.uiOtp === T.otp && st.takes >= 1, 'submitted (' + f.p_stop + ' ' + rep.tx.why + ')');
      ok(nbf.st === 'ok' && nbf.chk.acct && nbf.chk.name && nbf.chk2 && !nbf.chk2.why && rv.mode === 'new' && rv.ok && rv.benef === 'full' && rv.acct === 'form' && rv.others === 0, 'الخانات اتأكدت + الرقم كامل في المراجعة (' + JSON.stringify({ nbf, rv }) + ')');
      ok(/^(.*,)?tab-new,cont,ok1,final/.test(tr(st)) && !/newbenef/.test(tr(st)) && rep.tx.writes.filter((w) => w.stage === 'final').length === 1, 'التاب ثم المسار العادي + كتابة أخيرة واحدة (' + tr(st) + ')');
    });
  for (const [n, sub, nb, why] of [['المبلغ مختلف في المراجعة', { amtOff: 1 }, {}, /^review-mismatch:amount$/], ['حساب غلط (نفس آخر 4)', {}, { rv: 'wrong' }, /^review-mismatch:benef-not-full\+benef-other$/], ['آخر 4 بس', {}, { rv: 'mask' }, /^review-mismatch:benef-not-full$/], ['الاسم بس', {}, { rv: 'name' }, /^review-mismatch:benef-not-full$/], ['الصح + حساب تالت', {}, { rv: 'extra' }, /^review-mismatch:benef-other$/], ['حساب تاني للشركة', { rvOtherAcct: true }, {}, /^review-mismatch:acct-other$/]])
    await scenario('📒 (943) مستفيد جديد: ' + n + ' ⇒ رجوع من غير تنفيذ', { ...NC(nb), sub: { ...NC(nb).sub, ...sub } }, SUBENV, ({ st, rep }) => {
      ok(rep.tx.st === 'failed' && why.test(rep.tx.why) && /back-yes/.test(tr(st)) && never(st, rep), 'وقوف (' + rep.tx.why + ' · ' + rep.tx.back + ' · ' + tr(st) + ')');
    });
  // ═══ (943 · مراجعة) ① حساب الخصم اتغيّر · ② اسم صاحب الحساب · ③ مبلغ من غير عنوان ═══
  for (const [n, nb, sub, why] of [['التاب رجّع الحساب لحساب تاني', { acctReset: 1 }, {}, 'other'], ['التاب رجّع الحساب والعرض فاضي', { acctBlank: 1 }, {}, 'unread'], ['الحساب اتغيّر بعد المبلغ', { acctLate: 1 }, {}, 'other'], ['الفورم ما بيعرضش الحساب خالص', {}, { acctHide: 1 }, 'unread']])
    await scenario('📒 (943ر) حساب الخصم: ' + n + ' ⇒ account-changed قبل «استمر»', { ...NC(nb), sub: { ...NC(nb).sub, ...sub } }, SUBENV, ({ st, rep }) => {
      ok(rep.tx.st === 'failed' && rep.tx.why === 'account-changed:' + why && !/cont/.test(tr(st)) && never(st, rep) && st.states[0].err === rep.tx.why, 'وقوف (' + rep.tx.why + ' · ' + tr(st) + ' ' + JSON.stringify(rep.dry.acct_shown) + ')');
    });
  await scenario('🧪 (943ر) جاف: التاب رجّع الحساب لحساب تاني ⇒ dry-account-changed', { dry: true, kind: 'ibm', local: true, sub: { real: true, newb: { acctReset: 1 } } }, DRYENV, ({ f }) => { ok(f.p_stop === 'dry-account-changed:other', f.p_stop); });
  await scenario('🚀 (943ر) مسجّل: الحساب اتغيّر بعد اختيار المستفيد ⇒ account-changed', RC({ benReset: 1, rvNoAcct: true }), SUBENV, ({ st, rep }) => { ok(rep.tx.why === 'account-changed:other' && !/cont/.test(tr(st)) && never(st, rep), rep.tx.why); });
  await scenario('🚀 (943ر) مسجّل: الفورم ما بيعرضش الحساب ⇒ يتسجّل ويكمّل زي الأول', RC({ acctHide: 1, rvNoAcct: true }), SUBENV, ({ rep }) => { ok(rep.tx.st === 'submitted' && (rep.dry.acct_shown || []).every((x) => x.st === 'none'), rep.tx.why + ' ' + JSON.stringify(rep.dry.acct_shown)); });
  for (const [n, nm, env, why] of [['اسم تاني', 'diff', {}, 'benef-name:diff'], ['من غير اسم', 'none', {}, 'benef-name:none'], ['اسم تاني (حتى مع BM_TF_NEWNAME=0)', 'diff', { BM_TF_NEWNAME: '0' }, 'benef-name:diff']])
    await scenario('📒 (943ر) المراجعة: ' + n + ' ⇒ benef-name من غير تأكيد', NC({ nm }), { ...SUBENV, BM_TF_NAMECHK: '1', ...env }, ({ r, st, f, rep }) => {
      ok(rep.tx.st === 'failed' && rep.tx.why === why && /back-yes/.test(tr(st)) && never(st, rep), rep.tx.why + ' · ' + tr(st));
      ok(st.states[0].err === why + (nm === 'diff' ? ':Another Holder Co' : '') && !/Another Holder/.test(r.out + JSON.stringify(f)), 'الاسم المختلف لصاحب الطلب بس، مش في السجل ولا التقرير (' + st.states[0].err + ')');
    });
  for (const [n, nb, env, sub] of [['ترتيب/مسافات/حروف مختلفة', { nm: 'order' }, {}, {}], ['من غير اسم + BM_TF_NEWNAME=0', { nm: 'none' }, { BM_TF_NEWNAME: '0' }, {}], ['المبلغ من غير عنوان + رسوم', {}, {}, { rvAmt: 'plain' }]])
    await scenario('📒 (943ر) المراجعة: ' + n + ' ⇒ تقديم', { ...NC(nb), sub: { ...NC(nb).sub, ...sub } }, { ...SUBENV, ...env }, ({ st, rep }) => { ok(rep.tx.st === 'submitted' && st.uiSubmits === 1 && /^ok:continue$/.test((rep.dry.acct_shown || []).slice(-1).map((x) => x.st + ':' + x.at).join()), rep.tx.why + ' ' + JSON.stringify(rep.dry.acct_shown)); });
  await scenario('📒 (943ر) المراجعة: 5000 من غير عنوان والرسوم = مبلغ الطلب ⇒ review-mismatch:amount', { ...NC({}), sub: { ...NC({}).sub, rvAmt: 'fees' } }, SUBENV, ({ st, rep }) => { ok(rep.tx.why === 'review-mismatch:amount' && /back-yes/.test(tr(st)) && never(st, rep), rep.tx.why); });
  await scenario('📒 (943ر) القاعدة رفضت تسليم الرمز (المستفيد اتحظر) ⇒ فشل واضح من غير طلب نهائي', { ...NC({}), takeRefuse: 'benef-blocked' }, SUBENV, ({ st, rep }) => { ok(rep.tx.st === 'failed' && rep.tx.why === 'benef-blocked' && !/final/.test(tr(st)) && !st.uiSubmits && st.otpGiven === 0 && /back/.test(tr(st)), rep.tx.st + ' ' + rep.tx.why + ' ' + tr(st)); });
  for (const [n, nb, why, cont] of [['البنك رفض الحساب في الخانة', { reject: 1 }, /^benef-new-acct-rejected$/, 0], ['البنك رفض الحساب بعد «استمر»', { rejectAfter: 1 }, /^continue-(msg|invalid)/, 1], ['الخانة قصّت الرقم', { eatAcct: 1 }, /^benef-new-acct-field$/, 0], ['الرقم اتمسح بعد المبلغ', { dropAcct: 1 }, /^benef-new-acct-field$/, 0], ['اسم المستفيد مقفول', { lockName: 1 }, /^benef-new-name-locked$/, 0], ['البنك طلب تحقق بطلب كتابة والحارس منعه', { precheck: 1 }, /^benef-new-acct-check-blocked$/, 0]])
    await scenario('📒 (943) مستفيد جديد: ' + n + ' ⇒ وقوف', NC(nb), SUBENV, ({ st, rep }) => {
      ok(rep.tx.st === 'failed' && why.test(rep.tx.why) && never(st, rep) && /cont/.test(tr(st)) === !!cont, 'وقوف (' + rep.tx.why + ' · ' + tr(st) + ')');
    });
  await scenario('📒 (943) من غير تاب «مستفيد جديد» مفتوح للكتابة (الشاشة ما فتحتش الخانات) ⇒ وقوف', { ...RC({}), local: true }, SUBENV, ({ st, rep }) => {
    ok(rep.tx.st === 'failed' && rep.tx.why === 'benef-new-no-field' && !/cont/.test(tr(st)) && never(st, rep), 'وقوف (' + rep.tx.why + ')');
  });
  for (const [n, o, env, why] of [['BM_TF_NEWBENE=0', {}, { BM_TF_NEWBENE: '0' }, 'newbene-off-env'], ['الحساب بقى متسجّل في البنك', { newLinked: true }, {}, 'benef-linked'], ['محلي لبنك تاني (حتى مع BM_TF_ACH=1)', { kind: 'ach' }, { BM_TF_ACH: '1' }, 'ach-off']])
    await scenario('📒 (943) مقفول قبل فتح الشاشة: ' + n, { ...NC({}), ...o }, { ...SUBENV, ...env }, ({ st, rep }) => { ok(rep.tx.st === 'failed' && rep.tx.why === why && !st.traces.length && never(st, rep) && st.states.map((x) => x.s).join() === 'failed', why + ' (' + rep.tx.why + ')'); });
  await scenario('🏦 (943) تحويل لبنك تاني من غير BM_TF_ACH ⇒ وقوف قبل الشاشة', { mode: 'tx', kind: 'ach', otp: T.otp }, { BM_TF_SUBMIT: '1' }, ({ st, rep }) => { ok(rep.tx.why === 'ach-off-env' && !st.traces.length && st.takes === 0 && !st.submits.length, rep.tx.why); });
  // (944 · تجربة #595) اسم صاحب الحساب بنجوم تحت خانة الرقم
  { const W = T.newName.split(/\s+/), mk = (w, i) => (i ? '*'.repeat(w.length - 1) + w.slice(-1) : w), OKH = W.map(mk).join(' '), BAD = W.map((w, i) => (i ? mk(w, i) : 'سمير')).join(' '), nf = NBN.maskedNameFits;
    ok(nf('سمير ********م ********ه ***د ****ا', 'سمير عبد السلام المستشار سعيد زكريا') === false && nf('سمير ********م ********ه ***د ****ا', 'سمير عبد الكريم المستشاره سعيد زكرياوي') === true && nf('محمد ***ي', 'محمد علي') === false && nf('محمد **ي', 'محمد على') === true && nf('محمد **ي', 'محمد علي حسن') === false && nf('محمد **د', 'محمد علي') === false && !NBN.isMaskedName('رقم الحساب غير صحيح') && !NBN.isMaskedName('****') && !NBN.isMaskedName('**** 1234') && NBN.isMaskedName(OKH), '(944) مقارنة الاسم المخفي: المسافات الملزوقة + القص عند 35 + الطول');
    await scenario('🧪 (944) جاف: البنك عرض اسم صاحب الحساب بنجوم ومطابق ⇒ يكمّل لحد قبل «استمر»', { dry: true, kind: 'ibm', local: true, sub: { real: true, newb: { hint: OKH } } }, DRYENV, ({ f, rep }) => { ok(!/form-not-ready|benef-new/.test(f.p_stop || '') && rep.dry.pre.ok && rep.dry.pre.name_hint === 1 && rep.dry.new_benef.chk2.hint === 'ok', (f.p_stop || '') + ' ' + JSON.stringify(rep.dry.new_benef)); });
    await scenario('🧪 (944) جاف: الاسم بنجوم لشخص تاني ⇒ وقوف', { dry: true, kind: 'ibm', local: true, sub: { real: true, newb: { hint: BAD } } }, { ...DRYENV, BM_TF_NAMECHK: '1' }, ({ f }) => { ok(f.p_stop === 'dry-benef-new-name-diff', f.p_stop); });
    await scenario('📒 (944) تقديم: الاسم بنجوم لشخص تاني ⇒ وقوف قبل «استمر»', NC({ hint: BAD }), { ...SUBENV, BM_TF_NAMECHK: '1' }, ({ st, rep }) => { ok(rep.tx.why === 'benef-new-name-diff' && !/cont/.test(tr(st)) && never(st, rep), rep.tx.why); });
    await scenario('📒 (944ب) تقديم: الاسم مختلف في الفورم والمراجعة والرقم كامل صح ⇒ تقديم والاختلاف متسجّل (قرار المالك)', NC({ hint: BAD, nm: 'diff' }), SUBENV, ({ st, rep }) => { ok(rep.tx.st === 'submitted' && st.uiSubmits === 1 && rep.dry.new_benef.chk.hint !== 'ok' && rep.tx.review.name === 'diff', rep.tx.why + ' ' + JSON.stringify([rep.dry.new_benef, rep.tx.review])); });
    await scenario('📒 (944ب) تقديم: المراجعة من غير اسم ⇒ تقديم', NC({ nm: 'none' }), SUBENV, ({ st, rep }) => { ok(rep.tx.st === 'submitted' && st.uiSubmits === 1, rep.tx.why); });
    await scenario('📒 (944) تقديم: الاسم بنجوم مطابق ⇒ تقديم', NC({ hint: OKH }), SUBENV, ({ st, rep }) => { ok(rep.tx.st === 'submitted' && st.uiSubmits === 1, rep.tx.why); });
  }
  await scenario('🧪 (943) جاف: مستفيد جديد ⇒ الخانات اتملت ⇒ وقوف قبل «استمر»', { dry: true, kind: 'ibm', local: true, sub: { real: true, newb: {} } }, DRYENV, ({ st, f, rep }) => {
    const d = rep.dry || {}, v = sv9(rep);
    ok(f.p_st === 'ok' && v.benef.st === 'ok' && v.stop.st === 'before-confirm' && d.new_benef.st === 'ok' && tr(st) === 'tab-new' && !(d.shots || []).some((s) => s.leak || s.st !== 'ok'), 'وقف قبل «استمر» (' + f.p_stop + ' ' + tr(st) + ' ' + JSON.stringify((d.shots || []).map((s) => s.step + ':' + s.st)) + ')');
    ok(!st.posts.some((p) => !/authentication\/(auth|corp-logout)$/.test(p)), 'مفيش أي كتابة وصلت البنك');
  });
  // ═══ (939) الرمز: الزرار بيتفعّل من الكيبورد بس (زي #571 final-disabled) ═══
  await scenario('🚀 (939) خانات الرمز بتتفعّل من ضغطات الكيبورد بس (زي #571) ⇒ كتابة من أول خانة ⇒ الزرار اتفعّل ⇒ تقديم', RC({ otpKeys: true, rvNoAcct: true }), SUBENV, ({ st, rep }) => {
    ok(rep.tx.st === 'submitted' && rep.tx.otp_mode === 'keys' && rep.tx.otp_filled === 6 && st.uiSubmits === 1 && st.uiOtp === T.otp, 'submitted بالكتابة (' + rep.tx.why + ' · ' + rep.tx.otp_mode + '/' + rep.tx.otp_filled + ')');
  });
  await scenario('🚀 (939) BM_TF_OTPKEYS=0 على نفس الشاشة ⇒ الطريقة القديمة (fill) من غير كتابة', RC({ otpKeys: true, rvNoAcct: true }), { ...SUBENV, BM_TF_OTPKEYS: '0' }, ({ st, rep }) => {
    // الطريقة القديمة (fill) ما بتفعّلش الزرار؛ لو خطوة الـTab (otp_blur) أنقذت الموقف في الوهمي يبقى مقبول — المهم إن الكتابة بالكيبورد ما اتستخدمتش
    ok(rep.tx.otp_mode === '+fill' && rep.tx.otp_filled === 6 && (rep.tx.why === 'final-disabled' || (rep.tx.otp_blur === 1 && rep.tx.st === 'submitted')), 'الطريقة القديمة (' + rep.tx.otp_mode + ' · ' + rep.tx.why + ' · blur=' + rep.tx.otp_blur + ')');
  });
  await scenario('🚀 (939د) الزرار باين مقفول (aria-disabled) بعد الرمز الكامل ⇒ ضغطة بالقوة/Enter ⇒ تقديم', RC({ otpLocked: true, rvNoAcct: true }), SUBENV, ({ st, rep }) => {
    ok(rep.tx.st === 'submitted' && /^click/.test(rep.tx.final_forced || '') && st.uiSubmits === 1 && st.uiOtp === T.otp, 'submitted بالقوة (' + rep.tx.why + ' · ' + rep.tx.final_forced + ')');
  });
  await scenario('🚀 (939د) BM_TF_FORCEFINAL=0 ⇒ final-disabled زي الأول', RC({ otpLocked: true, rvNoAcct: true }), { ...SUBENV, BM_TF_FORCEFINAL: '0' }, ({ st, rep }) => {
    ok(rep.tx.st === 'failed' && rep.tx.why === 'final-disabled' && !st.uiSubmits && rep.tx.final_diag, 'المفتاح مقفول (' + rep.tx.why + ' · diag=' + !!rep.tx.final_diag + ')');
  });
  // ═══ (938) المراجعة من غير حساب المرسل (زي #557) ═══
  await scenario('🚀 (938) المراجعة من غير حساب المرسل (مرجع 19 + التاريخ) ⇒ الحساب اتأكد في الفورم ⇒ acct:form ⇒ تقديم', RC({ rvNoAcct: true }), SUBENV, ({ st, rep }) => {
    const rv = rep.tx.review || {};
    ok(rep.tx.st === 'submitted' && rv.ok && rv.acct === 'form' && rv.acct_chk && rv.acct_chk.form && rv.acct_chk.other_hit === 0 && rv.acct_chk.own_n === 2 && st.uiSubmits === 1, 'submitted بـacct:form (' + rep.tx.why + ' ' + JSON.stringify(rv.acct_chk || null) + ' runs=' + JSON.stringify(rv.runs) + ')');
  });
  await scenario('🚀 (938) المراجعة فيها حساب تاني للشركة ⇒ review-mismatch:acct-other ⇒ رجوع من غير تنفيذ', RC({ rvOtherAcct: true }), SUBENV, ({ st, rep }) => {
    ok(rep.tx.st === 'failed' && rep.tx.why === 'review-mismatch:acct-other' && /back-yes/.test(tr(st)) && !/ok1|final/.test(tr(st)) && st.otpGiven === 0, 'وقوف acct-other (' + rep.tx.why + ' ' + tr(st) + ')');
  });
  await scenario('🚀 (938) BM_TF_ACCTFORM=0 ⇒ نفس السلوك القديم review-mismatch:acct', RC({ rvNoAcct: true }), { ...SUBENV, BM_TF_ACCTFORM: '0' }, ({ st, rep }) => {
    ok(rep.tx.st === 'failed' && rep.tx.why === 'review-mismatch:acct' && !/ok1|final/.test(tr(st)) && st.otpGiven === 0, 'المفتاح مقفول (' + rep.tx.why + ')');
  });
  await scenario('🚀 (936) صفوف المستفيدين من غير معرّف ⇒ الطريقة القديمة على الدرج المفتوح ⇒ تقديم', RC({ beneNoIds: true }), SUBENV, ({ st, rep }) => {
    ok(rep.tx.st === 'submitted' && !rep.dry.benef_rec && rep.dry.benef_commit && rep.dry.benef_commit.shown && st.uiSubmits === 1, 'submitted (' + rep.tx.why + ' ' + JSON.stringify(rep.dry.benef_commit) + ')');
  });
  await scenario('🚀 (936) المستفيد بيظهر بالبحث بس ⇒ بحث باللقب (زي التسجيل) ⇒ تقديم', RC({ beneSearchOnly: true }), SUBENV, ({ st, rep }) => {
    ok(rep.tx.st === 'submitted' && rep.dry.benef_rec && ['acct', 'nick'].includes(rep.dry.benef_rec.q) && st.uiSubmits === 1, 'submitted بعد البحث (' + JSON.stringify(rep.dry.benef_rec) + ')');
  });
  await scenario('🧪 (936) جاف على شاشة التسجيل ⇒ كل حاجة بالمعرّفات ⇒ وقوف قبل «استمر»', { dry: true, kind: 'ibm', sub: { real: true } }, DRYENV, (x) => {
    const { st, f, rep } = x, d = rep.dry || {}, v = sv9(rep);
    ok(f.p_st === 'ok' && v.stop && v.stop.st === 'before-confirm' && d.nav === 'rec' && (d.acct_rec || {}).st === 'ok' && (d.benef_rec || {}).st === 'ok' && d.pre && d.pre.ok && d.pre.schedule_set === 'rec-set', 'وقف قبل «استمر» (' + JSON.stringify(d.steps) + ')');
    ok(!st.traces.length && !st.posts.some((p) => !/authentication\/(auth|corp-logout)$/.test(p)) && !d.refused.length, 'مفيش ضغطة استمر/تأكيد ولا POST (' + JSON.stringify(st.traces) + ')');
    ok(d.continue && d.continue.found && !(d.shots || []).some((s) => s.leak), '«استمر» اتقرا بس + مفيش تسريب في اللقطات (' + JSON.stringify((d.shots || []).map((s) => s.step + ':' + s.st)) + ')');
  });
  for (const [nm, sc0] of [['تقديم', SUBC({})], ['جاف', { dry: true, kind: 'ibm' }]]) {   // مزامنة فضلت شغالة ⇒ رفض قبل الدخول (من غير خروج لأنه ما دخلش)
    console.log('▶ 🚀 (935) مزامنة فضلت شغالة ⇒ «المزامنة شغالة — استنى» من غير دخول للبنك (' + nm + ')');
    const m = await startTransferMock({ ...sc0, syncRows: [{ id: 7, kind: 'balance' }] });
    const r = await run(m.port, { ...(sc0.dry ? DRYENV : SUBENV), BM_TF_SYNC_WAIT_MS: '900', BM_TF_SYNC_POLL_MS: '300' });
    await m.close();
    const f = m.st.finish || {}, rep = f.p_report || {};
    noValues(r.out, 'المخرجات'); noValues(JSON.stringify(f), 'التقرير');
    ok(f.p_st === 'failed' && f.p_stop === 'sync-busy' && /المزامنة شغالة/.test(f.p_sum || '') && rep.sync_wait.busy === true && rep.sync_wait.kinds[0] === 'balance', 'sync-busy (' + f.p_stop + ' ' + JSON.stringify(rep.sync_wait || null) + ')');
    ok(!m.st.posts.some((x) => /auth/.test(x)) && m.st.gets.length === 0 && m.st.logout === 0, 'ما دخلش البنك خالص');
    ok(sc0.dry ? !m.st.states.length : m.st.states.map((x) => x.s + ':' + x.err).join(',') === 'failed:sync-busy', 'حالة الطلب (' + JSON.stringify(m.st.states) + ')');
  }
  // ═══ (934 · #526) المبلغ: كتابة حقيقية + تأكيد من الصفحة · اتمسح بعد المستفيد ⇒ كتابة تانية ═══
  await scenario('🧪 (934) جاف: خانة المبلغ بتاخد الكتابة الحقيقية بس ⇒ type ⇒ amount_ok', { dry: true, kind: 'ibm', sub: { benefCheck: true, amtTypeOnly: true } }, DRYENV, ({ f, rep }) => {
    const a = rep.dry.amount || {};
    ok(f.p_st === 'ok' && a.how === 'type' && a.ok === true && a.match === true && a.len > 0 && rep.dry.pre.ok && !rep.dry.amount_reset, 'type ⇒ ok (' + JSON.stringify(a) + ')');
    ok(!JSON.stringify(rep.dry.amount).includes(String(T.amount)), 'من غير القيمة');
  });
  await scenario('🚀 (934) من الشاشة: المبلغ بالكتابة الحقيقية ⇒ تقديم', { mode: 'tx', kind: 'ibm', otp: T.otp, sub: { on: true, benefCheck: true, amtTypeOnly: true } }, SUBENV, ({ st, f, rep }) => {
    ok(f.p_st === 'ok' && rep.tx.st === 'submitted' && rep.tx.review.amount === true && !/cont-invalid/.test(st.traces.join(',')), 'submitted + المراجعة شافت المبلغ (' + f.p_stop + ')');
  });
  await scenario('🚀 (934) من الشاشة: المبلغ اتمسح بعد المستفيد ⇒ اتكتب تاني قبل «استمر» ⇒ تقديم', { mode: 'tx', kind: 'ibm', otp: T.otp, sub: { on: true, benefCheck: true, amtResetOnBenef: true } }, SUBENV, ({ st, f, rep }) => {
    ok(f.p_st === 'ok' && rep.tx.st === 'submitted' && rep.dry.amount_reset === true && rep.dry.amount_re.ok === true && rep.dry.amount_re.was_len === 0, 'amount_reset + submitted (' + f.p_stop + ' ' + JSON.stringify(rep.dry.amount_re) + ')');
  });
  await scenario('🧪 (934) جاف: الطريقة القديمة (fill) كانت بتسيب المبلغ فاضي في الخانة دي — الفحص بيكشفه', { dry: true, kind: 'ibm', sub: { benefCheck: true, amtTypeOnly: true } }, { ...DRYENV, BM_TF_AMT_FILL_ONLY: '1' }, ({ f, rep }) => {
    const v = Object.fromEntries(rep.dry.steps.map((x) => [x.s, x]));
    ok(v.amount.st === 'not-verified' && rep.dry.amount.match === false && f.p_st !== 'ok', 'fill بس ⇒ not-verified (' + JSON.stringify(rep.dry.amount) + ' ' + f.p_stop + ')');
  });
  // ═══ (933 · #525) خطأ «هذا الحقل…» من غير اسم: «الان/جدول» من غير اختيار ⇒ «الان» · خانة مش معروفة ⇒ وقوف بالاسم ═══
  await scenario('🧪 (933) جاف: «الان/جدول» من غير اختيار ⇒ «الان» ⇒ الفورم جاهز ⇒ قبل التأكيد', { dry: true, kind: 'ibm', noReason: true, sub: { benefCheck: true, schedNone: true } }, DRYENV, ({ f, rep }) => {
    const p = rep.dry.pre || {};
    ok(f.p_st === 'ok' && p.ok === true && p.schedule_set === 'set' && !p.reason_forced && rep.dry.steps.some((x) => x.s === 'stop' && x.st === 'before-confirm'), 'schedule_set=set + pre.ok (' + JSON.stringify(p) + ')');
  });
  await scenario('🚀 (933) من الشاشة: «الان» من غير اختيار ⇒ يتختار ⇒ تقديم', { mode: 'tx', kind: 'ibm', otp: T.otp, noReason: true, sub: { on: true, benefCheck: true, schedNone: true } }, SUBENV, ({ st, f, rep }) => {
    ok(f.p_st === 'ok' && rep.tx.st === 'submitted' && rep.dry.pre.schedule_set === 'set' && !/cont-invalid/.test(st.traces.join(',')), 'submitted (' + f.p_stop + ')');
  });
  await scenario('🧪 (933) جاف: خانة مطلوبة مش معروفة ⇒ form-not-ready + اسمها وعنوانها ومكانها (من غير تعبئة)', { dry: true, kind: 'ibm', noReason: true, sub: { benefCheck: true, otherReq: true } }, DRYENV, ({ f, rep }) => {
    const e = ((rep.dry.pre || {}).errors || [])[0] || {};
    ok(f.p_stop === 'dry-form-not-ready' && e.f === 'internalRef' && e.ctl && e.ctl.tag === 'input' && e.near === 'مرجع داخلي' && /amount:after/.test(e.pos) && /reason:after/.test(e.pos) && !rep.dry.pre.reason_forced, 'الخطأ متسمّي (' + JSON.stringify(rep.dry.pre) + ')');
  });
  // ═══ (931 · #522) «استمر» ما اتداسش: ودجت ثابت فوقه ⇒ Enter على الزرار نفسه · مقفول بالـCSS ⇒ وقوف بتشخيص (من غير تحايل) ═══
  await scenario('🚀 من الشاشة (931): حاجة ثابتة فوق «استمر» ⇒ تشخيص + Enter على الزرار ⇒ تقديم عادي', { mode: 'tx', kind: 'ibm', otp: T.otp, sub: { on: true, cover: true } }, SUBENV, ({ st, f, rep }) => {
    const dg = (rep.tx.click_diag || {}).continue || {};
    ok(f.p_st === 'ok' && rep.tx.st === 'submitted' && st.uiSubmits === 1 && rep.tx.clicks.continue === 'enter', 'submitted عن طريق Enter (' + f.p_stop + ' ' + JSON.stringify(rep.tx.clicks) + ')');
    ok(dg.after && dg.after.covered && /chat-widget/.test(dg.after.top) && dg.after.text === 'استمر' && dg.after.dis === false && dg.fix === 'enter' && /intercepts pointer events|Timeout/i.test(dg.err), 'التشخيص اتسجّل (' + JSON.stringify(dg).slice(0, 400) + ')');
  });
  await scenario('🚀 من الشاشة (931): «استمر» مقفول بالـCSS ⇒ continue-click-fail + تشخيص ومن غير Enter', { mode: 'tx', kind: 'ibm', otp: T.otp, sub: { on: true, cssOff: true } }, SUBENV, ({ st, f, rep, states }) => {
    const dg = (rep.tx.click_diag || {}).continue || {};
    ok(f.p_st === 'failed' && f.p_stop === 'continue-click-fail' && JSON.stringify(states) === '["failed"]' && !/cont/.test(st.traces.join(',')) && !st.ui, 'وقف من غير ضغطة (' + f.p_stop + ' ' + st.traces.join(',') + ')');
    ok(dg.after && dg.after.pe === 'none' && !dg.fix, 'التشخيص: pointer-events none (' + JSON.stringify(dg).slice(0, 300) + ')');
  });
  await scenario('🚀 من الشاشة: المبلغ في المراجعة مختلف ⇒ رجوع من غير تأكيد ولا OTP', { mode: 'tx', kind: 'ibm', otp: T.otp, sub: { on: true, amtOff: 1 } }, SUBENV, ({ st, f, rep, states }) => {
    ok(f.p_st === 'failed' && /^review-mismatch:amount/.test(f.p_stop) && JSON.stringify(states) === '["failed"]' && st.takes === 0, 'review-mismatch:amount (' + f.p_stop + ')');
    ok(/back/.test(tr(st)) && !/ok1|final/.test(tr(st)) && !st.uiSubmits && !(st.ui || []).includes('initiate'), 'رجوع بس (' + tr(st) + ')');
  });
  await scenario('🚀 من الشاشة: الرمز ما وصلش في المهلة ⇒ إلغاء من غير تقديم', { mode: 'tx', kind: 'ibm', otp: null, sub: { on: true } }, { ...SUBENV, BM_TF_OTP_MS: '4000' }, ({ st, f, states }) => {
    ok(f.p_st === 'failed' && f.p_stop === 'otp-timeout' && JSON.stringify(states) === '["otp_wait","failed"]', 'otp-timeout (' + f.p_stop + ' ' + JSON.stringify(states) + ')');
    ok(/cancel/.test(tr(st)) && !/final/.test(tr(st)) && !st.uiSubmits, 'إلغاء من غير تقديم (' + tr(st) + ')');
  });
  await scenario('🚀 من الشاشة: رمز غلط ⇒ رسالة البنك ⇒ وقوف من غير إعادة', { mode: 'tx', kind: 'ibm', otp: '111111', sub: { on: true } }, SUBENV, ({ st, f, rep, states }) => {
    ok(f.p_st === 'failed' && /^bank-reject/.test(f.p_stop) && JSON.stringify(states) === '["otp_wait","failed"]' && /bank-reject/.test(st.states[1].err), 'bank-reject (' + f.p_stop + ')');
    ok(st.uiSubmits === 1 && st.otpGiven === 1 && /رمز التحقق غير صحيح/.test(rep.tx.result.msg), 'محاولة واحدة بس + رسالة البنك اتسجّلت');
  });
  await scenario('🚀 من الشاشة: الصفحة بتبعت التقديم مرتين ⇒ التانية اتمنعت', { mode: 'tx', kind: 'ibm', otp: T.otp, sub: { on: true, double: true } }, SUBENV, ({ st, f, rep }) => {
    ok(f.p_st === 'ok' && st.uiSubmits === 1, 'تقديم واحد بس وصل (' + st.uiSubmits + ')');
    ok(rep.tx.writes.some((w) => w.stage === 'done' && !w.ok && /transfer$/.test(w.p)), 'التاني اتمنع واتسجّل (' + JSON.stringify(rep.tx.writes.map((w) => w.stage + ':' + w.ok)) + ')');
  });
  await scenario('🚀 من الشاشة: المبلغ فوق الحد (bm_tf_cap) ⇒ وقوف قبل فتح الشاشة', { mode: 'tx', kind: 'ibm', otp: T.otp, sub: { on: true }, cap: 1000 }, SUBENV, ({ st, f, states }) => {
    ok(f.p_stop === 'cap' && JSON.stringify(states) === '["failed"]' && !/cont/.test(tr(st)) && !st.ui, 'cap من غير ما يفتح الشاشة (' + f.p_stop + ')');
  });
  await scenario('🚀 من الشاشة: BM_TF_SUBMIT مش 1 ⇒ وقوف', { mode: 'tx', kind: 'ibm', otp: T.otp, sub: { on: true } }, {}, ({ st, f }) => {
    ok(f.p_stop === 'submit-off-env' && !st.ui && st.takes === 0, 'submit-off-env');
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

  await scenario('تحويل لبنك محلي (ACH) كامل', { mode: 'tx', kind: 'ach', otp: T.otp }, { BM_TF_SUBMIT: '1', BM_TF_ACH: '1', ...EP }, ({ st, f, states }) => {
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
  await scenario('🧪 (bmach) محلي زي الشاشة الحقيقية: تنبيه الميعاد مش خطأ + استعلام الرسوم بس اللي بيعدّي', { dry: true, kind: 'ach', achText: true, achReal: 1 }, DRYENV, ({ st, f, rep }) => {
    ok(f.p_st === 'ok' && rep.dry.pre.ok && rep.dry.pre.notices === 1 && rep.dry.steps.some((x) => x.s === 'stop' && x.st === 'before-confirm'), 'وقف قبل «استمر» (' + JSON.stringify(rep.dry.pre) + ')');
    ok(st.fees >= 1 && rep.guard.allowed.some((g) => g.rule === 'fees-query') && rep.guard.blocked.some((g) => /calculateFees/.test(g.p)), 'استعلام الرسوم عدّى، ونفس المسار بحقل زيادة اتمنع (' + st.fees + ')');
    ok(!st.submits.length && !st.traces.length, 'مفيش تقديم');
  });
  await scenario('🧪 (bmach) محلي: خطأ حقيقي جنب التنبيه ⇒ لسه بيوقف', { dry: true, kind: 'ach', achText: true, achReal: 'err' }, DRYENV, ({ f, rep }) => ok(f.p_stop === 'dry-form-not-ready' && rep.dry.pre.errors.length === 1, 'form-not-ready (' + f.p_stop + ')'));
  await scenario('🏦 (789) قايمة البنوك بتوصل القاعدة وقت التجربة الجافة', { dry: true, kind: 'ach', achText: true }, DRYENV, ({ st, rep }) => ok(st.fns.includes('bm_banks_store') && rep.banks && rep.banks.n === 12, 'n=12 (' + JSON.stringify(rep.banks || {}) + ')'));
  await scenario('🏦 (789) البنك رد 500 على القايمة ⇒ التجربة بتكمّل', { dry: true, kind: 'ach', achText: true, banks500: true }, DRYENV, ({ st, f, rep }) => ok(f.p_st === 'ok' && !st.fns.includes('bm_banks_store') && rep.banks.err, 'كمّلت (' + f.p_st + ')'));
  await scenario('🧪 (bmach) BM_TF_FEESQ=0 ⇒ الرسوم ممنوعة زي الأول', { dry: true, kind: 'ach', achText: true, achReal: 1 }, { ...DRYENV, BM_TF_FEESQ: '0' }, ({ st }) => ok(!st.fees, 'ما وصلتش'));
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

  // ═══ (930 · #517) تغطية نصوص الأدراج/الكروت في اللقطات ═══
  console.log('▶ (930) markSensitive على درج بكروت أسماء: القديم بيسيب الأسماء · الجديد مفيش نص مقري برا الغطا');
  if (process.env.PW_NO_LOCAL === '1') console.log('  (مفيش متصفح محلي على جهاز الاختبار ⇒ اتعدّى؛ بيتشغّل في الاختبار العادي)'); else { const pw = await import(process.env.PW_MODULE); const chromium = pw.chromium || (pw.default && pw.default.chromium);
    const br = await chromium.launch(); const pg = await br.newPage();
    await pg.setContent('<html dir="rtl"><body><p>تحويل</p><button>استمر</button><aside class="side-drawer" style="position:fixed;left:0;top:0;width:400px;height:100%;background:#fff"><button aria-label="إغلاق">×</button><h3>المستفيدين</h3><span class="chip">مسح</span>'
      + '<div class="ben-card"><div>شركة النقل السريع</div><div>**** 5678</div><span>EGP</span></div><div class="ben-card"><div>مورد تاني</div><div>حساب جاري</div><small>بنك القاهرة</small></div><button>اختار من المستفيدين</button></aside></body></html>');
    const OS = '[role="dialog"], [class*="drawer"]';
    const old = await pg.evaluate(D.markSensitive, []); const before = await pg.evaluate(D.shotCover, OS);
    const nw = await pg.evaluate(D.markSensitive, { sec: [], extra: '', ovl: OS }); const after = await pg.evaluate(D.shotCover, OS); const aud = await pg.evaluate(D.shotAudit, OS);
    const keep = await pg.evaluate(() => ['استمر', 'المستفيدين', 'مسح', 'اختار من المستفيدين', '×'].filter((t) => [...document.querySelectorAll('button, h3, .chip')].some((e) => e.innerText.trim() === t && !e.closest('[data-bmdry-m]'))).length);
    await br.close();
    ok(old >= 0 && before >= 3, 'القديم كان بيسيب أسماء الكروت مقرية (' + before + ')');
    ok(nw > old && after === 0 && aud === 0, 'الجديد: مفيش نص مقري برا الغطا جوه الدرج (' + after + '/' + aud + ')');
    ok(keep === 5, 'عناوين/أزرار الدرج القصيرة فضلت مقرية (' + keep + '/5)'); }
  await scenario('🧪 درج المستفيدين فضل ظاهر بعد الاختيار ⇒ كل اللقطات متغطّية (مفيش أسماء مقرية)', { dry: true, kind: 'ibm', stickyDrawer: true }, DRYENV, ({ f, rep }) => {
    const sh = rep.dry.shots || [];
    ok(f.p_stop === 'dry-benef-not-committed' && sh.length >= 5 && sh.every((x) => x.st === 'ok') && !rep.dry.mask_leak, '(932) الدرج فضل ⇒ وقوف benef-not-committed + كل اللقطات ok والفحص الهندسي 0 (' + f.p_stop + ' ' + JSON.stringify(sh.map((x) => x.step + ':' + x.st + (x.uncov ? '/' + x.uncov : ''))) + ')');
    ok((rep.dry.drawer_stuck || 0) >= 1, 'الدرج فضل مفتوح فعلاً (drawer_stuck=' + rep.dry.drawer_stuck + ')');
  });
  // ═══ (929b · #515) درج «من» بكروت ═══
  const sv0 = (rep) => Object.fromEntries(((rep.dry || {}).steps || []).map((q) => [q.s, q]));
  await scenario('🧪 درج الحسابات: الأرقام متغطّية كلها ⇒ الترتيب من رد الـAPI (data[])', { dry: true, kind: 'ibm', maskAll: true }, DRYENV, ({ f, rep }) => {
    const v = sv0(rep);
    ok(f.p_st === 'ok' && v.account.st === 'ok' && v.account.by === 'api-order' && v.benef.st === 'ok' && v.stop.st === 'before-confirm', 'الحساب بترتيب data[] ⇒ المستفيد ⇒ وقوف (' + JSON.stringify([v.account, v.benef]) + ')');
  });
  await scenario('🧪 حساب الطلب مش في القايمة وفيه حساب EGP واحد ⇒ يتختار بملاحظة', { dry: true, kind: 'ibm', fromOther: true }, DRYENV, ({ f, rep }) => {
    const v = sv0(rep);
    ok(f.p_st === 'ok' && v.account.st === 'ok' && /^single-cur/.test(v.account.by) && v.benef.st === 'ok', 'single-cur (' + JSON.stringify(v.account) + ')');
  });
  await scenario('🧪 مالقاش الحساب ⇒ الدرج اتقفل + الكروت (آخر 4 بس) ⇒ وقوف نضيف من غير تايم آوت', { dry: true, kind: 'ibm', fromOther: true, twoEgp: true }, DRYENV, ({ f, rep, st }) => {
    const v = sv0(rep), ac = rep.dry.acct_cards || {};
    ok(f.p_st === 'stopped' && f.p_stop === 'dry-account-no-match' && v.account.st === 'no-match' && v.stop.st === 'account-no-match' && !v.benef, 'stopped/dry-account-no-match من غير خطوة المستفيد (' + f.p_st + '/' + f.p_stop + ')');
    ok(ac.cards_n === 2 && ac.closed === true && ac.searched === true && JSON.stringify(ac.cards) === JSON.stringify([{ tails: ['••••0111'], cur: ['EGP'] }, { tails: ['••••4005'], cur: ['EGP'] }]), 'الكروت اتسجّلت آخر 4 + العملة بس والدرج اتقفل (' + JSON.stringify(ac) + ')');
    ok(!JSON.stringify(rep.dry).includes('حساب جاري تاني') && rep.ms < 120000 && !st.traces.length, 'من غير أسماء ومن غير تايم آوت (' + rep.ms + ' ms)');
    ok(/مالقاش الحساب/.test(f.p_sum || ''), 'الملخص: ' + (f.p_sum || ''));
  });
  // ═══ (929b · #513) رد الدخول success والصفحة فاضلة على الدخول ═══
  await scenario('الصفحة بتسيب الدخول بعد 5 ث من رد success ⇒ دخول عادي من غير إعادة', { mode: 'benef', slowHome: 5000 }, { BM_TF_SUBMIT: '1', ...EP }, ({ f, rep, st }) => {
    ok(f.p_st === 'ok' && rep.login.st === 'ok' && !rep.login.retry && st.auths === 1, 'استنى لحد ما الصفحة اتغيّرت (' + JSON.stringify(rep.login) + ')');
  });
  // ═══ (V4.954 · bnk954) ⚡ من غير نوم ثابت ⇒ الشاشات البطيئة/الناقصة ما بتعملش سباق ═══
  const good = ({ st, f, rep, states }, why) => { ok(f.p_st === 'ok' && rep.tx.st === 'submitted' && JSON.stringify(states) === '["otp_wait","submitted"]' && st.uiSubmits === 1 && st.uiOtp === T.otp, why + ' (' + f.p_stop + ' ' + (rep.tx || {}).why + ')');
    const d = rep.dry || {}; ok(d.tm && ['login', 'fill', 'review', 'code', 'user', 'after'].every((k) => typeof d.tm[k] === 'number'), 'توقيت المراحل: ' + JSON.stringify(d.tm) + ' ' + JSON.stringify(d.fw || {})); };
  await scenario('⚡ (954) كل شاشة بتتأخر 2.5 ث ⇒ تقديم عادي', RC({ slow: 2500 }), SUBENV, (x) => good(x, 'submitted'));
  await scenario('⚡ (954) قايمة المستفيدين جت ناقصة والمطلوب ظهر بعد 2.5 ث ⇒ المستفيد الصح', RC({ slowPart: 2500 }), SUBENV, (x) => { good(x, 'submitted');
    const br = (x.rep.dry || {}).benef_rec || {}; ok(br.st === 'ok' && br.how === 'tail', 'الاختيار بآخر 4 (' + JSON.stringify(br) + ')'); });
  await scenario('⚡ (954) المراجعة ظهرت فاضية والبيانات بعد 700ms ⇒ استنى المبلغ', RC({ slowRv: 700 }), SUBENV, (x) => good(x, 'submitted'));
  await scenario('⚡ (954) المراجعة فاضلة فاضية ⇒ وقوف قبل التأكيد (الفحص ما اتغيّرش)', RC({ slowRv: 600000 }), SUBENV, ({ st, rep }) => ok(rep.tx.st === 'failed' && !st.uiSubmits && !/ok1|final/.test(tr(st)), 'وقف: ' + rep.tx.why + ' (' + tr(st) + ')'));
  await scenario('⚡ (954) خانات الرمز بتترسم واحدة واحدة ⇒ الستة اتملوا', RC({ slowOtp: 200, otpKeys: true }), SUBENV, (x) => { good(x, 'submitted'); ok(x.rep.tx.otp_field === 'boxes:6' && x.rep.tx.otp_filled === 6, x.rep.tx.otp_field + '/' + x.rep.tx.otp_filled); });
  await scenario('⚡ (954) حفظ المستفيدين بطيء (25 ث) ⇒ خلص قبل طلب الرمز', { ...RC({}), storeMs: 25000 }, SUBENV, (x) => { good(x, 'submitted'); ok(x.st.storeAt && x.st.states[0].at >= x.st.storeAt, 'otp_wait بعد الحفظ'); });
  await scenario('⚡ (954) البنك المحلي وكل شاشة بتتأخر 2.5 ث ⇒ تقديم عادي', AX({ slow: 2500 }), AENV, (x) => good(x, 'submitted'));
  await scenario('⚡ (954) الموقع بيبعت طلبات طول الوقت (networkidle ما بيحصلش) ⇒ تقديم عادي', RC({ chat: true, slow: 600 }), SUBENV, (x) => good(x, 'submitted'));
  await scenario('⚡ (954) BM_TF_FAST=0 ⇒ الانتظارات القديمة ونفس النتيجة', RC({}), { ...SUBENV, BM_TF_FAST: '0' }, (x) => { good(x, 'submitted'); ok(!x.rep.dry.fw, 'السريع مقفول'); });
  console.log('▶ (929b) رد success والصفحة فضلت على الدخول مرة ⇒ خروج + محاولة تانية واحدة ⇒ دخل');
  { const m = await startTransferMock({ mode: 'benef', stayOnLogin: 1 }); const r = await run(m.port, { BM_TF_SUBMIT: '1', ...EP, BM_TF_RETRY_MS: '500' }); await m.close();
    const f = m.st.finish || {}, rep = f.p_report || {};
    ok(f.p_st === 'ok' && m.st.auths === 2 && rep.login.st === 'ok' && rep.login.retry && rep.login.retry.detail === 'still-on-login', 'محاولة تانية ⇒ ok (' + JSON.stringify(rep.login) + ')');
    ok(m.st.logout === 2 && rep.logout.verified === 'yes' && /بعد محاولة تانية/.test(f.p_sum || ''), 'الجلسة الأولى اتقفلت قبل الإعادة + الخروج في الآخر (' + m.st.logout + ') · ' + (f.p_sum || ''));
    ok(m.st.benef && m.st.benef.p_rows.length === 2 && !m.st.violations.length, 'كمّل عادي بعد الإعادة'); noValues(r.out, 'المخرجات'); noValues(JSON.stringify(f), 'التقرير'); }
  // ═══ (bnk956) كروم بيعيد الطلب النهائي لوحده / البنك رفض / مفيش رد ⇒ قوايم البنك (GET) هي الحكم. القوايم الوهمية فيها دايماً تحويل قديم مطابق (نفس المبلغ والمستفيد والحساب، النهارده) ═══
  const NEWID = '2612250001537', OLDID = '2612240000900', leak = (r, f) => ok(!(r.out + JSON.stringify(f)).includes(NEWID) && !(r.out + JSON.stringify(f)).includes(OLDID), 'أرقام التحويلات مش في المخرجات ولا التقرير');
  const last = (st) => st.states[st.states.length - 1] || {}, vj = (rep) => rep.tx.why + ' ' + JSON.stringify(rep.tx.verify || null);
  await scenario('🔁 (bnk956) داخلي: الوصلة اتقطعت والتحويل اتسجّل، وكروم أعاد فاترد «رمز مرفوض» ⇒ اتقدّم بالمرجع الجديد', RC({}, { vf: { drop: 'ok' } }), SUBENV, ({ r, st, f, rep, states }) => {
    ok(st.uiSubmits >= 2 ? rep.tx.http === 400 : rep.tx.http === 0, st.uiSubmits >= 2 ? 'كروم أعاد الطلب فعلاً (وصل ' + st.uiSubmits + ' · http 400)' : 'كروم ما أعادش المرة دي (وصلة جديدة) ⇒ مفيش رد');
    ok(f.p_st === 'ok' && rep.tx.st === 'submitted' && JSON.stringify(states) === '["otp_wait","submitted"]' && last(st).ref === 'IBM' + NEWID && rep.tx.verify.v === 'found' && rep.tx.verify.base === 'ok' && rep.tx.verify.was === (st.uiSubmits >= 2 ? 'bank-reject' : 'bank-http-0'), 'submitted بمرجع الجديد مش القديم (' + vj(rep) + ')'); leak(r, f);
    ok(st.vfGets.filter((x) => x.startsWith('before')).length === 2, 'القوايم اتقرت مرة قبل الإرسال'); });
  await scenario('🔁 (bnk956) بنك محلي: نفس الحالة ⇒ اتقدّم بالمرجع', AX({}, { vf: { drop: 'ok' } }), AENV, ({ r, st, f, rep }) => { ok(rep.tx.st === 'submitted' && last(st).ref === 'ACH' + NEWID, 'submitted (' + st.uiSubmits + ' ' + vj(rep) + ')'); leak(r, f); });
  await scenario('🔁 (bnk956) التحويل اتسجّل والرد اللي وصل «رمز مرفوض» (من غير الاعتماد على توقيت كروم) ⇒ اتقدّم بالمرجع', RC({}, { vf: { reply: 'resent' } }), SUBENV, ({ st, rep }) => ok(rep.tx.http === 400 && rep.tx.st === 'submitted' && last(st).ref === 'IBM' + NEWID && rep.tx.verify.was === 'bank-reject', 'submitted (' + vj(rep) + ')'));
  await scenario('🔁 (bnk956) لحظي: نفس الحالة ⇒ اتقدّم بالمرجع (4 قوايم)', IX({ noTD: 1 }, { vf: { drop: 'ok' } }), AENV, ({ st, rep }) => ok(rep.tx.st === 'submitted' && last(st).ref === 'IPN' + NEWID && rep.tx.verify.src.length === 4, 'submitted (' + vj(rep) + ')'));
  await scenario('🔁 (bnk956) القايمة اتأخرت في عرض التحويل ⇒ بيعيد القراءة ويلاقيه', RC({}, { vf: { drop: 'ok', lag: 4 } }), SUBENV, ({ st, rep }) => ok(rep.tx.st === 'submitted' && rep.tx.verify.tries === 3 && last(st).ref === 'IBM' + NEWID, 'بعد 3 قراءات (' + vj(rep) + ')'));
  await scenario('🔁 (bnk956) رفض حقيقي (رمز غلط) والقوايم ردّت ⇒ فشل زي ما هو', RC({}, { otp: '111111', vf: {} }), SUBENV, ({ st, rep, states }) => ok(rep.tx.st === 'failed' && /^bank-reject/.test(rep.tx.why) && JSON.stringify(states) === '["otp_wait","failed"]' && st.uiSubmits === 1 && rep.tx.verify.v === 'absent' && rep.tx.verify.tries === 3, 'failed (' + vj(rep) + ')'));
  await scenario('🔁 (bnk956) رفض والقوايم واقعة بعد الإرسال ⇒ غير مؤكد (مش فشل)', RC({}, { otp: '111111', vf: { list: 'after' } }), SUBENV, ({ st, rep, states }) => ok(rep.tx.st === 'unknown' && JSON.stringify(states) === '["otp_wait","unknown"]' && /^reject-unsure:/.test(last(st).err) && rep.tx.verify.why === 'list' && st.uiSubmits === 1, 'unknown (' + vj(rep) + ')'));
  await scenario('🔁 (bnk956) رفض والقوايم مش بترد خالص (معلّقة) ⇒ غير مؤكد', RC({}, { otp: '111111', vf: { list: 'hang' } }), SUBENV, ({ rep }) => ok(rep.tx.st === 'unknown' && /^reject-unsure/.test(rep.tx.why) && rep.tx.verify.v === 'unsure', 'unknown (' + vj(rep) + ')'));
  await scenario('🔁 (bnk956) إعادة كروم + القوايم ما اتقرتش قبل الإرسال ⇒ مش عارفين الجديد من القديم ⇒ غير مؤكد', RC({}, { vf: { drop: 'ok', list: 'base' } }), SUBENV, ({ rep }) => ok(rep.tx.st === 'unknown' && rep.tx.verify.why === 'match' && rep.tx.verify.base === 'part', 'unknown (' + vj(rep) + ')'));
  await scenario('🔁 (bnk956) القوايم فاضية خالص ⇒ «مش موجود» مش دليل ⇒ غير مؤكد', RC({}, { otp: '111111', vf: { empty: 1 } }), SUBENV, ({ rep }) => ok(rep.tx.st === 'unknown' && rep.tx.verify.why === 'no-type', 'unknown (' + vj(rep) + ')'));
  await scenario('🔁 (bnk956) اتنين جداد مطابقين ⇒ double-match غير مؤكد', RC({}, { vf: { drop: 'ok', two: 1 } }), SUBENV, ({ st, rep }) => ok(rep.tx.st === 'unknown' && last(st).err === 'double-match', 'unknown (' + vj(rep) + ')'));
  await scenario('🔁 (bnk956) رفض + تحويل جديد بمبلغ تاني من حد غيرنا ⇒ مش بتاعنا ⇒ فشل', RC({}, { otp: '111111', vf: { other: { amount: 123 } } }), SUBENV, ({ rep }) => ok(rep.tx.st === 'failed' && rep.tx.verify.v === 'absent', 'failed (' + vj(rep) + ')'));
  await scenario('🔁 (bnk956) الوصلة بتتقطع كل مرة من غير رد والتحويل اتسجّل ⇒ اتقدّم بالمرجع', RC({}, { vf: { drop: 'all' } }), SUBENV, ({ st, rep }) => ok(rep.tx.http === 0 && rep.tx.st === 'submitted' && last(st).ref === 'IBM' + NEWID, 'submitted (' + vj(rep) + ')'));
  await scenario('🔁 (bnk956) الوصلة اتقطعت من غير رد والقوايم واقعة ⇒ غير مؤكد', RC({}, { vf: { drop: 'all', list: 'after' } }), SUBENV, ({ st, rep }) => ok(rep.tx.http === 0 && rep.tx.st === 'unknown' && last(st).err === 'bank-http-0', 'unknown (' + vj(rep) + ')'));
  await scenario('🔁 (bnk956) البنك رد 500 والتحويل اتسجّل ⇒ اتقدّم بالمرجع', RC({}, { vf: { reply: 500 } }), SUBENV, ({ st, rep }) => ok(rep.tx.http === 500 && rep.tx.st === 'submitted' && last(st).ref === 'IBM' + NEWID && st.uiSubmits === 1, 'submitted (' + vj(rep) + ')'));
  await scenario('🔁 (bnk956) النجاح العادي ⇒ مفيش أي قراءة بعد الإرسال', RC({}, { vf: {} }), SUBENV, ({ st, rep }) => ok(rep.tx.st === 'submitted' && last(st).ref === T.ref && !rep.tx.verify && !st.vfGets.some((x) => x.startsWith('after')), 'submitted من غير تأكد زيادة'));
  await scenario('🔁 (bnk956) BM_TF_VERIFY=0 ⇒ القديم زي ما هو (التحويل اتسجّل والرد مرفوض ⇒ bank-reject)', RC({}, { vf: { reply: 'resent' } }), { ...SUBENV, BM_TF_VERIFY: '0' }, ({ st, rep }) => ok(rep.tx.st === 'failed' && /^bank-reject/.test(rep.tx.why) && !st.vfGets && !rep.tx.verify, 'failed (' + rep.tx.why + ')'));
  await scenario('🎯 (bnk956) BM_TF_SEND=direct: نجاح عادي ⇒ مرة واحدة + المرجع', RC({}), { ...SUBENV, BM_TF_SEND: 'direct' }, ({ st, rep }) => ok(rep.tx.st === 'submitted' && st.uiSubmits === 1 && st.uiOtp === T.otp && last(st).ref === T.ref && rep.tx.send === 'direct', 'submitted (' + rep.tx.why + ')'));
  await scenario('🎯 (bnk956) BM_TF_SEND=direct: بنك محلي ⇒ مرة واحدة + المرجع', AX({}), { ...AENV, BM_TF_SEND: 'direct' }, ({ st, rep }) => ok(rep.tx.st === 'submitted' && st.uiSubmits === 1 && last(st).ref === T.ref && rep.tx.send === 'direct', 'submitted (' + rep.tx.why + ')'));
  await scenario('🎯 (bnk956) BM_TF_SEND=direct + الوصلة اتقطعت ⇒ البنك شاف طلب واحد بس، والقوايم أكدته', RC({}, { vf: { drop: 'ok' } }), { ...SUBENV, BM_TF_SEND: 'direct' }, ({ st, rep }) => ok(st.uiSubmits === 1 && rep.tx.http === 0 && rep.tx.st === 'submitted' && last(st).ref === 'IBM' + NEWID, 'مرة واحدة (' + st.uiSubmits + ' ' + vj(rep) + ')'));
  await scenario('🎯 (bnk956) BM_TF_SEND=direct + رمز غلط ⇒ فشل زي ما هو', RC({}, { otp: '111111' }), { ...SUBENV, BM_TF_SEND: 'direct' }, ({ st, rep }) => ok(rep.tx.st === 'failed' && /^bank-reject/.test(rep.tx.why) && st.uiSubmits === 1, 'failed (' + vj(rep) + ')'));
  await scenario('🎯 (bnk956) BM_TF_SEND=direct + الطلب ضاع قبل البنك يسجّله ⇒ غير مؤكد', RC({}, { vf: { drop: 'lost' } }), { ...SUBENV, BM_TF_SEND: 'direct' }, ({ st, rep }) => ok(st.uiSubmits === 1 && rep.tx.st === 'unknown' && last(st).err === 'bank-http-0' && rep.tx.verify.v === 'absent', 'unknown (' + vj(rep) + ')'));

  console.log('▶ (929b) الصفحة فضلت على الدخول مرتين ⇒ إعادة واحدة بس ⇒ login_failed');
  { const m = await startTransferMock({ mode: 'benef', stayOnLogin: 9 }); const r = await run(m.port, { BM_TF_SUBMIT: '1', ...EP, BM_TF_RETRY_MS: '500' }); await m.close();
    const f = m.st.finish || {}, rep = f.p_report || {};
    ok(f.p_st === 'stopped' && f.p_stop === 'login_failed' && m.st.auths === 2 && rep.login.retry && rep.logout.verified === 'yes', 'محاولتين بس ⇒ login_failed (' + m.st.auths + ' ' + f.p_st + '/' + f.p_stop + ')'); noValues(r.out, 'المخرجات'); }
  console.log('▶ (929b) كلمة سر غلط (401) ⇒ مفيش إعادة');
  { const m = await startTransferMock({ mode: 'benef', badPw: true }); const r = await run(m.port, { BM_TF_SUBMIT: '1', ...EP, BM_TF_RETRY_MS: '500' }); await m.close();
    const f = m.st.finish || {}, rep = f.p_report || {};
    ok(f.p_stop === 'login_failed' && !rep.login.retry && !m.st.auths, 'http-401 ⇒ وقوف من غير إعادة (' + f.p_stop + ')'); noValues(r.out, 'المخرجات'); }
  console.log('▶ 🧪 تجربة جافة لمهمة مش جافة (القاعدة رجّعت tx) ⇒ رفض قبل الدخول');
  { const m = await startTransferMock({ dry: true, dryMode: 'tx', kind: 'ibm' }); const r = await run(m.port, DRYENV); await m.close();
    ok(m.st.finish && m.st.finish.p_stop === 'dry-mismatch' && !m.st.tokens.size && !m.st.submits.length && r.code !== 0, 'dry-mismatch من غير دخول البنك'); noValues(r.out, 'المخرجات'); }
  console.log('▶ 🧪 مهمة عادية بمدخل dry=1 ⇒ bm_tx_dry_claim بترفض ⇒ ولا حاجة');
  { const m = await startTransferMock({ mode: 'tx', kind: 'ibm', otp: T.otp }); const r = await run(m.port, DRYENV); await m.close();
    ok(!m.st.tokens.size && !m.st.fns.includes('bm_tx_out_claim') && !m.st.submits.length && r.code !== 0, 'مفيش دخول ولا تقديم'); }

  console.log(fails ? '✖ ' + fails + ' failed' : '✔ all passed');
  process.exit(fails ? 1 : 0);
})();
