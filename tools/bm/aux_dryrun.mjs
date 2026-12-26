#!/usr/bin/env node
// (840 · bnk955) اختبار إضافة مستفيد لقائمة البنك + بين حسابات الشركة ضد mock_aux.mjs — من غير أي اتصال بالبنك أو القاعدة.
//  PW_MODULE=… [TF_SHARD=i/n] [TF_ONLY=rx] [TF_VERBOSE=1] node tools/bm/aux_dryrun.mjs
import { spawn } from 'node:child_process';
import path from 'node:path';
import { startAuxMock, O } from './mock_aux.mjs';
import { TSECRET as T } from './mock_bank.mjs';
import * as A from './tf_aux.mjs';

const HERE = path.dirname(new URL(import.meta.url).pathname); let fails = 0, SCN = 0;
const ok = (c, m) => { if (!c) { fails++; console.log('  ✖ ' + m); } else console.log('  ✔ ' + m); };
const VALUES = [T.user, T.pw, T.token, T.cif, T.newIban, T.newAcct, T.newName, T.newNick, T.otp, O.from, O.to, O.other, O.reason, O.cust, O.ref, O.oref, '2,750.50', '2750.5'];
const run = (port, env) => new Promise((done) => { const p = spawn(process.execPath, [path.join(HERE, 'bank_transfer.mjs')], { env: { ...process.env, SB_URL: 'http://127.0.0.1:' + port, SB_KEY: 'mock-service-key', JOB_ID: '9', BM_DRY: '1', BM_TF_SUBMIT: '1', ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = ''; p.stdout.on('data', (d) => (out += d)); p.stderr.on('data', (d) => (out += d)); p.on('exit', (code) => done({ code, out })); });
async function scn(name, sc, check, env = {}) {
  { const m = /^(\d+)\/(\d+)$/.exec(process.env.TF_SHARD || ''); if (m && SCN++ % Number(m[2]) !== Number(m[1])) return; }
  if (process.env.TF_ONLY && !new RegExp(process.env.TF_ONLY).test(name)) return;
  console.log('▶ ' + name); const m = await startAuxMock(sc), r = await run(m.port, { ...(sc.dry ? { BM_TF_DRYRUN: '1' } : {}), ...env }); await m.close(); const st = m.st, f = st.finish || {}, rep = f.p_report || {};
  if (process.env.TF_VERBOSE) console.log(r.out, JSON.stringify(rep.dry), JSON.stringify(rep.tx));
  for (const [l, x] of [['المخرجات', r.out], ['التقرير', JSON.stringify(f)]]) { const h = VALUES.filter((v) => x.includes(v)); ok(!h.length, l + ' من غير قيم' + (h.length ? ' (لقى ' + h.map((v) => VALUES.indexOf(v)) + ')' : '')); }
  ok(!st.violations.length, 'مفيش طلب ممنوع وصل البنك ' + (st.violations.length ? JSON.stringify(st.violations) : '')); ok(!sc.noLogin === (st.logout === 1), 'الخروج'); ok(!st.traces.includes('trap'), 'فخ «إضافة فوراً» ما اتضغطش');
  if (sc.dry) ok(!st.finals.length && !st.traces.includes('confirm') && !st.fns.some((x) => /state|take|go$|need_otp/.test(x)), 'جاف: مفيش تأكيد ولا طلب نهائي ولا تغيير حالة (' + st.traces + ')');
  await check({ st, f, rep, states: st.states.map((s) => s.s), last: st.states[st.states.length - 1] || {}, d: rep.dry || {} });
}
(() => {   // الحارس + المراجعة
  if (process.env.TF_SHARD && !/^0\//.test(process.env.TF_SHARD)) return; console.log('▶ unit');
  const add = { kind: 'ibm', acct: T.newIban, bank_code: '0002', cur: 'EGP' }, ach = { kind: 'ach', acct: T.newAcct, bank_code: '9004', bic: 'TESTEGC3XXX' }, P = '/bmonlinebusiness/api/corporate/non-financial/beneficiaries/cif/77', n = { account: 0, validate: 0, final: 0 };
  const b = { bankIdentifier: '0002', beneficiaryAccessType: 'GLOBAL', beneficiaryAccountNumber: T.newAcct, beneficiaryName: 'X', beneficiaryNetworkType: 'WIB', beneficiaryNickName: 'x', beneficiaryPaymentType: 'BANK', currency: 'EGP' };
  const w = (x, bx = {}) => A.auxWrite({ mode: 'add', dry: false, stage: 'final', method: 'POST', path: P, search: '', otp: '1', useOtp: true, n, cif: '77', add, body: JSON.stringify({ ...b, ...bx }), ...x });
  ok(w({}).ok, 'إضافة: الطلب المطابق مسموح');
  for (const [l, x, bx, y] of [['جاف', { dry: true }, {}, 'dry'], ['مرة تانية', { n: { ...n, final: 1 } }, {}, 'again'], ['من غير رمز', { otp: '' }, {}, 'no-otp'], ['رمز مش من عندنا', { useOtp: false }, {}, 'no-otp'], ['مرحلة بدري', { stage: 'confirm' }, {}, 'stage'], ['حساب تاني', {}, { beneficiaryAccountNumber: T.newAcct.replace(/9991$/, '8991') }, 'acct'], ['بنك تاني', {}, { bankIdentifier: '0003' }, 'bank'], ['شبكة تانية', {}, { beneficiaryNetworkType: 'ACH' }, 'network'], ['حقل زيادة', {}, { extra: 'v' }, 'keys'], ['عملة تانية', {}, { currency: 'USD' }, 'cur'], ['CIF تاني', { cif: '78' }, {}, 'cif'], ['query', { search: '?a=1' }, {}, 'query'], ['PUT', { method: 'PUT' }, {}, 'method'], ['DELETE', { method: 'DELETE' }, {}, 'method'], ['مسار تاني', { path: P + '/delete' }, {}, 'path'], ['تحويل', { path: '/api/corporate/inside-transfer/own' }, {}, 'path'], ['جسم مش JSON', { body: 'x' }, {}, 'body']]) { const r = w(x, bx); ok(!r.ok && r.why === y, 'إضافة — ' + l + ' ⇒ ممنوع (' + r.why + ')'); }
  ok(w({ dry: true, stage: 'continue', path: P + '/validate', otp: '', useOtp: false }).ok && !w({ stage: 'final', path: P + '/validate', otp: '' }).ok && !w({ stage: 'continue', path: P + '/validate' }).ok, 'التحقق مسموح في الجاف من غير رمز وفي مرحلته بس');
  ok(w({ add: ach }, { bankIdentifier: '9004', beneficiaryNetworkType: 'ACH' }).ok && w({ add: ach }, { bankIdentifier: 'TESTEGC3XXX', beneficiaryNetworkType: 'ACH' }).ok && w({ add: ach }, { bankIdentifier: '', beneficiaryNetworkType: 'ACH' }).why === 'bank', 'محلي: كود البنك أو BIC · فاضي مع رقم حساب ⇒ ممنوع');
  const own = { amount: 100, from: O.from, to: O.to }, q = (x, bx = {}) => A.auxWrite({ mode: 'own', dry: false, stage: 'final', method: 'POST', path: '/api/corporate/inside-transfer/own', search: '', otp: '', useOtp: false, n, cif: '77', own, body: JSON.stringify({ amount: '100', beneficiaryType: 'OWN', cif: '77', toCif: '77', fromAccount: O.from, toAccount: O.to, reason: 'x', ...bx }), ...x });
  ok(q({}).ok, 'بين الحسابات: الطلب المطابق مسموح');
  for (const [l, x, bx, y] of [['جاف', { dry: true }, {}, 'dry'], ['تاني', { n: { ...n, final: 1 } }, {}, 'again'], ['قبل البوابة', { stage: 'confirm' }, {}, 'stage'], ['مبلغ تاني', {}, { amount: 1000 }, 'amount'], ['من تاني', {}, { fromAccount: O.other }, 'from'], ['إلى تاني', {}, { toAccount: O.other }, 'to'], ['معكوس', {}, { fromAccount: O.to, toAccount: O.from }, 'from'], ['CIF مستلم تاني', {}, { toCif: '88' }, 'cif'], ['مسار داخل البنك', { path: '/api/corporate/inside-transfer/ibm' }, {}, 'path'], ['رمز ما اتكتبش', { otp: '1' }, {}, 'otp-unexpected']]) { const r = q(x, bx); ok(!r.ok && r.why === y, 'بين الحسابات — ' + l + ' ⇒ ممنوع (' + r.why + ')'); }
  const m4 = (a) => '**** ' + a.slice(-4), wr = T.newAcct.slice(0, 5) + '9' + T.newAcct.slice(6);
  ok(A.reviewAdd('الحساب ' + T.newAcct, add).ok && A.reviewAdd('الحساب ' + m4(T.newAcct), add).ok && !A.reviewAdd('الحساب ' + wr, add, true).ok && !A.reviewAdd('اسم بس', add, false).ok && A.reviewAdd('اسم بس', add, true).acct === 'validated', 'مراجعة الإضافة');
  const T2 = (f, t, a) => 'من\n' + m4(f) + '\nإلى\n' + m4(t) + '\nمبلغ التحويل\nEGP ' + a, all = [O.from, O.to, O.other];
  ok(A.reviewOwn(T2(O.from, O.to, '100.00'), own, all).ok && !A.reviewOwn(T2(O.from, O.other, '100.00'), own, all).ok && !A.reviewOwn(T2(O.from, O.to, '1,000.00'), own, all).ok, 'مراجعة بين الحسابات');
})();
const otp = T.otp, BNF = '/api/corporate/non-financial/beneficiaries/cif/' + T.cif;
const oneFinal = (st) => ok(st.finals.length === 1, 'طلب نهائي واحد بالظبط (' + st.finals.length + ')'), none = (st) => ok(!st.finals.length, 'مفيش طلب نهائي');
await scn('add ibm dry', { mode: 'add', dry: true }, ({ f, d, st }) => { ok(f.p_st === 'ok' && d.steps.some((x) => x.st === 'before-confirm'), 'وصل للمراجعة ووقف: ' + f.p_sum); ok(st.valids.join() === 'account,validate' && d.review.acct === 'full' && d.names === 'same', 'التحقق اتبعت + الرقم مطابق'); ok(d.shape.length > 3 && d.review_shape.length && d.shots.length >= 4, 'شكل الشاشة اتسجّل + لقطات ' + d.shots.length); });
await scn('add ach dry بعناوين بس', { mode: 'add', kind: 'ach', dry: true, ui: { lab: 1 } }, ({ f, d }) => ok(f.p_st === 'ok' && d.steps.some((x) => x.s === 'bank' && x.st === 'ok'), f.p_sum));
await scn('add ibm نجاح', { mode: 'add', otp }, ({ st, f, states, last }) => { oneFinal(st); ok(f.p_st === 'ok' && states.join() === 'otp_wait,submitted' && last.ref === O.ref && st.finals[0].otp === otp && st.given === 1, 'otp_wait ⇒ submitted + المرجع'); ok(f.p_sum.includes('ينتظر أدمن البنك'), f.p_sum); });
await scn('add ach نجاح + اسم مختلف', { mode: 'add', kind: 'ach', otp, ui: { name: 'diff' } }, ({ st, f, states, d }) => { oneFinal(st); ok(states.join() === 'otp_wait,submitted' && d.names === 'diff' && /مختلف/.test(f.p_sum), 'اختلاف الاسم تنبيه بس'); ok(st.finals[0].body.bankIdentifier === '9004', 'كود البنك'); });
await scn('add رمز غلط', { mode: 'add', otp: '111222' }, ({ st, last }) => { oneFinal(st); ok(last.s === 'failed' && last.err === 'otp-rejected', last.err); });
await scn('add 500 مبهم', { mode: 'add', otp, ui: { http: 500 } }, ({ st, last }) => { oneFinal(st); ok(last.s === 'unknown', last.s + ' ' + last.err); });
await scn('add اتصال اتقطع', { mode: 'add', otp, ui: { http: 'drop' } }, ({ st, last }) => { oneFinal(st); ok(last.s === 'unknown', last.s + ' ' + last.err); });
await scn('add رفض 400', { mode: 'add', otp, ui: { http: 400 } }, ({ st, last }) => { oneFinal(st); ok(last.s === 'failed' && /^bank-reject/.test(last.err), last.err); });
await scn('add الصفحة بعتت مرتين', { mode: 'add', otp, ui: { double: 1 } }, ({ st, last, rep }) => { oneFinal(st); ok(last.s === 'submitted' && rep.tx.writes.some((x) => x.why === 'again' || x.why === 'stage'), 'التاني اتمنع'); });
await scn('add الصفحة بعتت قبل الرمز', { mode: 'add', otp, ui: { early: 1 } }, ({ st, last }) => { ok(st.finals.length <= 1 && st.finals.every((x) => x.otp === otp), 'مفيش طلب من غير رمز وصل'); ok(/submitted|failed/.test(last.s), last.s + ' ' + last.err); });
await scn('add جسم متغيّر', { mode: 'add', otp, ui: { tamper: 1 } }, ({ st, last }) => { none(st); ok(last.s === 'failed' && /^no-final-request/.test(last.err), last.err); });
await scn('add المراجعة حساب تاني', { mode: 'add', otp, ui: { rv: 'wrong' } }, ({ st, last, states }) => { none(st); ok(last.err === 'review-mismatch:acct' && !states.includes('otp_wait'), last.err); });
await scn('add المراجعة آخر 4', { mode: 'add', dry: true, ui: { rv: 'mask' } }, ({ f, d }) => ok(f.p_st === 'ok' && d.review.acct === 'tail', f.p_sum));
await scn('add البنك مش في القايمة', { mode: 'add', kind: 'ach', otp, ui: { noBank: 1 } }, ({ st, last }) => { none(st); ok(/^bank-/.test(last.err), last.err); });
await scn('add الحساب مش مقبول', { mode: 'add', otp, ui: { valBad: 1 } }, ({ st, last }) => { none(st); ok(/^acct-rejected/.test(last.err), last.err); });
await scn('add validate اترفض', { mode: 'add', otp, ui: { val2Bad: 1 } }, ({ st, last }) => { none(st); ok(/^bank-validate/.test(last.err), last.err); });
await scn('add موجود في قائمة البنك', { mode: 'add', otp, linked: 1 }, ({ st, last }) => { none(st); ok(last.err === 'benef-linked' && !st.valids.length, last.err); });
await scn('add عنصر ناقص جاف', { mode: 'add', dry: true, ui: { noAcct: 1 } }, ({ f, d }) => ok(f.p_stop === 'dry-acct-not-found' && d.shape.length && d.shots.length, f.p_stop + ' + لقطة + شكل'));
await scn('add الشاشة ما فتحتش', { mode: 'add', dry: true, ui: { noForm: 1 } }, ({ f }) => ok(f.p_stop === 'dry-no-form', f.p_stop));
await scn('add مفيش رمز', { mode: 'add' }, ({ st, last }) => { none(st); ok(last.s === 'failed' && last.err === 'otp-timeout', last.err); }, { BM_TF_OTP_MS: '6000' });
await scn('add اتلغى', { mode: 'add', cancel: 1 }, ({ st, states }) => { none(st); ok(states.join() === 'otp_wait', states.join()); });
await scn('add مهمة اتاخدت قبل كده', { mode: 'add', claimed: 1, noLogin: 1, otp }, ({ st }) => ok(!st.posts.length, 'مفيش دخول للبنك'));
await scn('add جاف/حقيقي مش متطابق', { mode: 'add', wrongDry: 1, noLogin: 1, otp }, ({ st }) => ok(!st.posts.length && st.finish, 'وقفت قبل الدخول'));
await scn('add مفتاح البيئة مقفول', { mode: 'add', noLogin: 1, otp }, ({ st, last }) => ok(!st.posts.length && last.err === 'submit-off-env', String(last.err)), { BM_TF_SUBMIT: '' });
await scn('add مفتاح القاعدة مقفول', { mode: 'add', noLogin: 1, otp, submitOn: false }, ({ st, last }) => ok(!st.posts.length && last.err === 'submit-off-env', String(last.err)));
await scn('own dry', { mode: 'own', dry: true }, ({ f, d, st }) => { ok(f.p_st === 'ok' && d.review.ok && d.review.from === 'tail' && d.review.to === 'tail', f.p_sum); ok(!st.own_go, 'البوابة ما اتندهتش'); });
await scn('own نجاح من غير رمز', { mode: 'own', ui: { lab: 1 } }, ({ st, f, last }) => { oneFinal(st); ok(st.own_go === 1 && st.goAt === 0 && !st.takes, 'البوابة اتندهت قبل الطلب ومفيش رمز'); ok(f.p_st === 'ok' && last.s === 'submitted' && last.ref === O.oref && st.finals[0].body.toAccount === O.to, last.s); });
await scn('own البوابة رفضت', { mode: 'own', goErr: 'own-confirm-old' }, ({ st }) => { none(st); ok(!st.traces.includes('confirm') && !st.states.length, 'مفيش ضغطة تأكيد'); });
await scn('own البنك طلب رمز', { mode: 'own', otp, ui: { ownOtp: 1 } }, ({ st, last }) => { oneFinal(st); ok(st.need === 1 && st.given === 1 && st.finals[0].otp === otp && last.s === 'submitted', 'مسار الرمز العادي ⇒ ' + last.s); });
await scn('own الصفحة بعتت مرتين', { mode: 'own', ui: { double: 1 } }, ({ st, last }) => { oneFinal(st); ok(last.s === 'submitted', last.s); });
await scn('own مستلم متغيّر', { mode: 'own', ui: { tamper: 'to' } }, ({ st, last }) => { none(st); ok(last.s === 'failed' && /no-final-request/.test(last.err), last.err); });
await scn('own مبلغ متغيّر', { mode: 'own', ui: { tamper: 'amt' } }, ({ st, last }) => { none(st); ok(last.s === 'failed', last.err); });
await scn('own المراجعة حساب تاني', { mode: 'own', ui: { rv: 'wrong' } }, ({ st, last }) => { none(st); ok(!st.own_go && /^review-mismatch/.test(last.err), last.err); });
await scn('own المراجعة مبلغ تاني', { mode: 'own', ui: { rv: 'amt' } }, ({ st, last }) => { none(st); ok(!st.own_go && /amount/.test(last.err), last.err); });
await scn('own رد 502', { mode: 'own', ui: { http: 502 } }, ({ st, last }) => { oneFinal(st); ok(last.s === 'unknown', last.s); });
await scn('own اتصال اتقطع', { mode: 'own', ui: { http: 'drop' } }, ({ st, last }) => { oneFinal(st); ok(last.s === 'unknown', last.s + ' ' + last.err); });
await scn('own رد فاضي', { mode: 'own', ui: { vague: 1 } }, ({ st, last }) => { oneFinal(st); ok(/unknown|submitted/.test(last.s), last.s + ' ' + (last.err || '')); });
await scn('own آخر 4 متكرر', { mode: 'own', twin: 1 }, ({ st, last }) => { none(st); ok(last.err === 'own-tail-same', last.err); });
await scn('own فوق الحد', { mode: 'own', cap: 1000 }, ({ st, last }) => { none(st); ok(last.err === 'cap', last.err); });
await scn('own BM_TF_OWN=0', { mode: 'own' }, ({ st, last }) => { none(st); ok(last.err === 'own-off-env', last.err); }, { BM_TF_OWN: '0' });
console.log(fails ? '✖ ' + fails + ' failed' : '✔ all passed'); process.exit(fails ? 1 : 0);
