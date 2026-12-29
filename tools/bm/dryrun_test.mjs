#!/usr/bin/env node
// اختبار bank_probe.mjs محلياً ضد بنك وهمي (mock_bank.mjs) — من غير أي اتصال بالبنك.
// الاستخدام: PW_MODULE=/path/to/playwright node tools/bm/dryrun_test.mjs
// بيثبت: الحارس بيمنع الـPOST اللي مش مسموح (وما بيوصلش للسيرفر) · الخروج بيتنادى دايماً (حتى بعد خطأ/وقوف) والجلسة بتترفض بعده ·
//        بيانات الدخول مش في المخرجات · التقرير مفيهوش قيم (أرقام حسابات/أسماء/مبالغ) · OTP/reCAPTCHA/كلمة مرور غلط ⇒ وقوف من غير إعادة.
import { spawn } from 'node:child_process';
import path from 'node:path'; import os from 'node:os'; import fs from 'node:fs';
import { startMock, SECRET, STMT_HEADER } from './mock_bank.mjs';
import * as L from './lib.mjs';

const HERE = path.dirname(new URL(import.meta.url).pathname);
let fails = 0;
const ok = (c, m) => { if (!c) { fails++; console.log('  ✖ ' + m); } else console.log('  ✔ ' + m); };
const VALUES = [SECRET.user, SECRET.pw, SECRET.token, SECRET.acct, SECRET.iban, SECRET.name, String(SECRET.amount), '98,765.43', String(SECRET.avail), SECRET.card, SECRET.merchant, SECRET.req, String(SECRET.txAmt), 'TRX-5550002', '2019-03-14', 'مستفيد تاني سري', '1002003009999', '1002003004006', 'TRX-5550009'];
const noValues = (txt, label) => { const hit = VALUES.filter((v) => txt.includes(v)); ok(!hit.length, label + ' — مفيهوش قيم' + (hit.length ? ' (لقى: ' + hit.length + ')' : '')); };

function run(port, extraEnv = {}, tmpd) {
  return new Promise((done) => {
    const p = spawn(process.execPath, [path.join(HERE, 'bank_probe.mjs')], { env: { ...process.env, SB_URL: `http://127.0.0.1:${port}`, SB_KEY: 'mock-service-key', JOB_ID: '7', BM_DRY: '1', GITHUB_ACTIONS: '', TMPDIR: tmpd, ...extraEnv }, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = ''; p.stdout.on('data', (d) => (out += d)); p.stderr.on('data', (d) => (out += d));
    p.on('exit', (code) => done({ code, out }));
  });
}
function findNode(tree, key) { if (!tree || typeof tree !== 'object') return null; if (tree.k && tree.k[key]) return tree.k[key]; for (const c of [...Object.values(tree.k || {}), tree.it].filter(Boolean)) { const r = findNode(c, key); if (r) return r; } return null; }

async function scenario(name, opts, check) {
  if (process.env.BM_ONLY && !name.includes(process.env.BM_ONLY)) return;   // تشغيل سيناريو واحد: BM_ONLY='forms mode'
  console.log('▶ ' + name);
  const m = await startMock(opts);
  const tmpd = fs.mkdtempSync(path.join(os.tmpdir(), 'bmtest-'));   // مجلد مؤقت خاص بالسيناريو (مش مشترك مع أي حاجة تانية)
  const r = await run(m.port, opts.env || {}, tmpd);
  await m.close();
  const rep = m.st.finish && m.st.finish.p_report;
  const repTxt = JSON.stringify(m.st.finish || {});
  noValues(r.out, 'المخرجات (stdout/stderr)');
  noValues(repTxt, 'التقرير + الملخص');
  ok(!r.out.includes(SECRET.pw) && !r.out.includes(SECRET.user), 'بيانات الدخول مش في المخرجات');
  ok(m.st.violations.length === 0, 'مفيش طلب ممنوع وصل للسيرفر' + (m.st.violations.length ? ' ' + JSON.stringify(m.st.violations) : ''));
  ok(fs.readdirSync(tmpd).filter((f) => f.startsWith('bm-')).length === 0, 'مفيش ملفات مؤقتة فاضلة');
  fs.rmSync(tmpd, { recursive: true, force: true });
  await check({ r, st: m.st, rep, f: m.st.finish || {} });
}

(async () => {
  // ── وحدة: الحارس ──
  console.log('▶ guard unit');
  const O = 'https://bank.example';
  const G = (m, p) => L.guard(m, O + p, O).ok;
  ok(G('GET', '/api/corporate/anything'), 'GET مسموح');
  ok(G('POST', '/api/corporate/authentication/auth') && G('POST', '/api/corporate/authentication/corp-logout'), 'الدخول/الخروج مسموحين');
  ok(G('POST', '/api/corporate/accounts/details') && G('POST', '/api/corporate/statement/request') && G('POST', '/api/corporate/cards/transactions-history'), 'تفاصيل الحساب/طلب الكشف/حركات البطاقات مسموحين');
  ok(!G('POST', '/api/corporate/transfers/internal/create') && !G('POST', '/api/corporate/payments/bulk') && !G('PUT', '/api/corporate/accounts/details') && !G('DELETE', '/api/corporate/authentication/corp-logout'), 'تحويل/دفع/PUT/DELETE ممنوعين');
  ok(!G('POST', '/api/corporate/statement/delete') && !G('POST', '/api/corporate/accounts/approve/details'), 'كلمة ممنوعة بتغلب على المسموح');
  ok(!L.guard('POST', 'https://evil.example/api/corporate/authentication/auth', O).ok, 'موقع تاني ممنوع');
  ok(L.maskPath('/api/corporate/accounts/1002003004005/details') === '/api/corporate/accounts/:n/details', 'المسار بيتخفى');
  ok(L.maskEx(98765.43) === '99999.99' && L.maskEx('شركة الاختبار') === '«نص 13 حرفًا»' && L.maskEx('2026-12-01') === '9999-99-99', 'المثال المخفي');

  await scenario('explore (ok)', { mode: 'ok', kind: 'explore' }, ({ r, st, rep, f }) => {
    ok(f.p_st === 'ok', 'الحالة ok (' + f.p_st + ' ' + (f.p_stop || '') + ')');
    ok(st.logout === 1 && rep.logout.called && rep.logout.verified === 'yes', 'الخروج اتنادى مرة والجلسة اترفضت بعده (' + JSON.stringify(rep.logout) + ')');
    ok(rep.guard.blocked.some((b) => b.m === 'POST' && b.p === '/api/corporate/transfers/internal/create'), 'الحارس منع POST التحويل واتسجل بالطريقة والمسار');
    ok(!st.posts.includes('POST /api/corporate/transfers/internal/create') && !st.posts.includes('POST /api/corporate/analytics/track'), 'الـPOST الممنوع ما وصلش للسيرفر');
    ok(/BLOCK POST \/api\/corporate\/transfers\/internal\/create/.test(r.out), 'سطر BLOCK في السجل');
    const keys = rep.pages.filter((p) => p.st === 'ok').map((p) => p.key);
    ok(['acct_details', 'cards', 'card_tx', 'tr_internal', 'tr_internal_pend', 'stmt_history'].every((k) => keys.includes(k)), 'الصفحات اتفتحت بالرابط: ' + keys.join(','));
    ok(rep.pages.every((p) => p.key !== 'statement'), 'صفحة طلب الكشف ما اتفتحتش كصفحة عادية');
    ok(!st.posts.some((p) => /transfers\/new/.test(p)), 'رابط «تحويل جديد» ما اتفتحش');
    const acc = rep.apis.find((a) => a.ep === 'GET /api/corporate/accounts');
    ok(acc && acc.params.includes('page') && acc.tree.it && acc.tree.it.k.accountName.vis === 'ظاهر' && acc.tree.it.k.iban.vis === 'مش ظاهر', 'شجرة الحقول + ظاهر/مش ظاهر');
    ok(acc && acc.tree.it.k.balance.t === 'num' && acc.tree.it.k.balance.ex === '99999.99' && /^«نص \d+ حرفًا»$/.test(acc.tree.it.k.accountName.ex), 'النوع + المثال المخفي');
    const tr = rep.apis.find((a) => a.ep === 'GET /api/corporate/transfers/internal');
    ok(tr && tr.filter === 'يتغير' && tr.pages.length === 2, 'الفلتر بيغيّر الرد (' + (tr && tr.filter) + ')');
    ok(rep.statement && rep.statement.st === 'ok' && JSON.stringify(rep.statement.header) === JSON.stringify(STMT_HEADER) && rep.statement.title_rows === 1 && rep.statement.deleted === true, 'كشف Excel: صف العناوين بس والملف اتمسح (' + JSON.stringify(rep.statement) + ')');
    ok(st.posts.includes('POST /api/corporate/statement/request'), 'طلب الكشف (مسموح) وصل');
    ok(rep.login.utype === 'inquiry', 'نوع المستخدم inquiry اتختار');
    ok(st.claimed === 1 && st.cred === 1, 'claim + cred مرة واحدة');
    ok(!rep.forms && !rep.mode, 'الاستكشاف العادي من غير وضع النماذج (الافتراضي ما اتغيرش)');
  });

  // (V4.921) وضع «استكشاف التحويلات والمستفيدين»: قراءة النماذج من غير أي ضغطة إرسال/كتابة/اختيار
  await scenario('forms mode (cfg.forms) ⇒ transfer/beneficiary forms mapped, nothing submitted', { mode: 'forms', kind: 'explore', forms: true }, ({ r, st, rep, f }) => {
    ok(f.p_st === 'ok', 'الحالة ok (' + f.p_st + ' ' + (f.p_stop || '') + ')');
    ok(rep.mode === 'forms' && Array.isArray(rep.forms) && rep.forms_meta, 'التقرير فيه forms + forms_meta');
    const F = (k) => (rep.forms || []).find((x) => x.key === k && x.st === 'ok');
    const out = F('tf_outside'), bl = F('ben_list'), ba = F('ben_add'), pd = F('pend'), nw = F('tf_new');
    ok(nw && nw.tabs.includes('لبنك آخر') && nw.src === 'icon', 'أيقونة التحويلات ⇒ «تحويل جديد» + تبويباته (' + JSON.stringify(nw && nw.tabs) + ')');
    ok((rep.forms || []).some((x) => x.src === 'tab' && /tf_outside/.test(x.key) && x.fields.length >= 5), 'تبويب «لبنك آخر» اتقرا كنموذج');
    ok(out && out.src === 'source', 'نموذج التحويل لبنك آخر اتلقى من مسارات الكود');
    const fld = (fm, re) => fm && [...fm.fields, ...fm.dds].find((x) => re.test(x.label || ''));
    const bank = fld(out, /بنك المستفيد/), acc = fld(out, /من حساب/), amt = fld(out, /المبلغ/), ib = fld(out, /IBAN/), chg = fld(out, /نوع الرسوم/), ben = fld(out, /^المستفيد$/), pur = fld(out, /الغرض/);
    ok(bank && bank.n === 3 && bank.opts.includes('بنك القاهرة') && bank.req, 'قايمة البنوك: العدد + الأسماء + مطلوبة (' + JSON.stringify(bank) + ')');
    ok(acc && acc.n === 2 && !acc.opts, 'قايمة الحسابات: العدد بس من غير نصوص');
    ok(amt && amt.type === 'number' && amt.req === true && amt.name === 'amount', 'خانة المبلغ: النوع + مطلوبة + الاسم');
    ok(ib && ib.max === 29 && ib.pat === 'EG[0-9]{27}', 'خانة الآيبان: الطول + النمط');
    ok(chg && chg.n === 2 && chg.opts.some((x) => /OUR/.test(x)), 'قايمة مخصّصة آمنة (الرسوم) اتفتحت واتقرت ثم Escape (' + JSON.stringify(chg) + ')');
    ok(ben && ben.n === undefined && !ben.opts, 'قايمة المستفيدين المخصّصة ما اتفتحتش');
    ok(pur && pur.opts && pur.opts.includes('رواتب'), 'قايمة الغرض من التحويل');
    ok(out && out.steps.join('|') === 'بيانات التحويل|المراجعة|التأكيد', 'خطوات المعالج (' + JSON.stringify(out && out.steps) + ')');
    ok(out && out.buttons.includes('التالي') && out.buttons.includes('إلغاء'), 'الأزرار اتسجلت كنص بس');
    ok(out && out.notes.some((n) => /الحد الأقصى للتحويل اليومي 5,000,000/.test(n)) && out.notes.some((n) => /آخر موعد/.test(n)) && out.notes.some((n) => n === 'رسوم على الحساب #'), 'ملاحظات الحدود/الرسوم/المواعيد + رقم الحساب اتخفى (' + JSON.stringify(out && out.notes) + ')');
    ok(out && out.apis.includes('GET /api/corporate/outside-transfer/banks') && rep.apis.some((a) => a.ep === 'GET /api/corporate/outside-transfer/banks' && a.tree), 'الـAPI بتاع الصفحة + شكل الرد');
    ok(bl && bl.tables[0] && bl.tables[0].rows === 2 && bl.tables[0].cols.includes('الحالة') && bl.tables[0].status.includes('ACTIVE') && bl.tables[0].status.includes('PENDING_APPROVAL'), 'قايمة المستفيدين: عدد الصفوف + العناوين + الحالات بس (' + JSON.stringify(bl && bl.tables) + ')');
    ok(ba && ['link', 'source'].includes(ba.src) && fld(ba, /نوع المستفيد/).opts.includes('سويفت') && fld(ba, /رمز التحقق/) && (ba.gate || []).includes('otp-visible') && ba.buttons.includes('حفظ'), 'نموذج إضافة مستفيد (رابط/مسار من الكود): الأنواع + خانة OTP (ملاحظة مش وقوف) ' + JSON.stringify(ba));
    ok(!fld(ba, /اسم المستفيد/).opts && !fld(ba, /^رقم الحساب$/).opts, 'خانات الاسم/الحساب من غير قيم');
    ok(pd && pd.tables[0] && pd.tables[0].cols.some((c) => /Maker/.test(c)) && pd.tables[0].cols.some((c) => /Checker/.test(c)) && pd.tables[0].status.includes('PENDING_APPROVAL') && pd.tables[0].rows === 1, 'قايمة بانتظار الاعتماد: Maker/Checker + الحالة');
    ok(st.clicked.length === 0, 'صفر ضغطات على أزرار/كتابة/اختيار في الصفحات (' + JSON.stringify(st.clicked) + ')');
    ok(!st.posts.some((p) => /initiate|beneficiaries\/add|otp\/send|fees\/calculate/.test(p)), 'ولا POST تحويل/مستفيد/OTP وصل للبنك (' + JSON.stringify(st.posts) + ')');
    const blk = rep.guard.blocked;
    ok(blk.some((b) => b.p === '/api/corporate/outside-transfer/fees/calculate' && b.rule === 'not-allowed' || b.p === '/api/corporate/outside-transfer/fees/calculate'), 'الـPOST التلقائي من التطبيق اتمنع واتسجل');
    ok(!blk.some((b) => /initiate|otp\/send|beneficiaries\/add/.test(b.p)), 'ولا محاولة إرسال (يعني ولا ضغطة على زرار إرسال)');
    ok(rep.forms_meta.skipped.some((x) => /delete-all/.test(x)) && !(rep.forms || []).some((x) => /delete/.test(x.path || '')), 'مسارات الحذف اتتخطّت');
    ok(!(rep.forms || []).some((x) => /swift\/new/.test(x.path || '')), 'مسار من الكود من غير صفحة حقيقية ما اتسجلش');
    ok(rep.forms_meta.clicks.dd >= 1 && rep.forms_meta.clicks.tab >= 1 && rep.forms_meta.clicks.icon === 1, 'عدّاد الضغطات المسموحة (' + JSON.stringify(rep.forms_meta.clicks) + ')');
    ok(JSON.stringify(rep).length < 60000, 'حجم التقرير < 60KB (' + JSON.stringify(rep).length + ')');
    ok(/نماذج التحويل\/المستفيدين: \d+ صفحة/.test(f.p_sum || ''), 'سطر في الملخص (' + f.p_sum + ')');
    ok(!rep.statement && !rep.router, 'من غير الكشف ولا الراوتر (وضع النماذج بس)');
    ok(st.logout === 1 && rep.logout.verified === 'yes', 'الخروج اتنادى والجلسة اترفضت');
    ok(!/<email>|@/.test(JSON.stringify(rep.forms)), 'مفيش إيميلات');
  });

  await scenario('login only', { mode: 'ok', kind: 'login' }, ({ st, rep, f }) => {
    ok(f.p_st === 'ok' && rep.login.st === 'ok' && rep.pages.length === 0 && !rep.statement, 'دخول وخروج بس');
    ok(st.logout === 1 && rep.logout.verified === 'yes', 'الخروج اتنادى والجلسة اترفضت بعده (' + rep.logout.verified + ')');
    ok(!st.posts.some((p) => /accounts|cards|statement/.test(p)), 'مفيش أي طلب تاني');
  });

  await scenario('error after login ⇒ logout in finally', { mode: 'ok', kind: 'explore', env: { BM_TEST_THROW: 'explore' } }, ({ st, rep, f }) => {
    ok(f.p_st === 'failed' && f.p_stop === 'error', 'الحالة failed/error');
    ok(st.logout === 1 && rep.logout.called && rep.logout.verified !== 'no', 'الخروج اتنادى رغم الخطأ');
  });

  await scenario('OTP ⇒ stop, no retry', { mode: 'otp', kind: 'explore' }, ({ st, f }) => {
    ok(f.p_st === 'stopped' && f.p_stop === 'otp', 'وقف: otp');
    ok(st.posts.filter((p) => /authentication\/auth$/.test(p)).length === 1, 'محاولة دخول واحدة بس');
    ok(st.logout === 1, 'الخروج اتنادى');
  });

  await scenario('reCAPTCHA ⇒ stop before submit', { mode: 'captcha', kind: 'login' }, ({ st, f }) => {
    ok(f.p_st === 'stopped' && f.p_stop === 'captcha', 'وقف: captcha');
    ok(!st.posts.some((p) => /authentication\/auth$/.test(p)), 'ما بعتش بيانات الدخول');
    ok(st.logout === 1, 'الخروج اتنادى');
  });

  await scenario('two-step login (slow SPA) ⇒ ok', { mode: 'twostep', kind: 'login' }, ({ rep, f }) => {
    ok(f.p_st === 'ok', 'الحالة ok (' + f.p_st + ' ' + (f.p_stop || '') + ')'); ok(rep && rep.login && rep.login.two_step === true, 'اتعرف إنه خطوتين');
  });
  await scenario('password as text#password + API under app prefix ⇒ ok + logout on prefix', { mode: 'textpw', kind: 'login' }, ({ st, rep, f }) => {
    ok(f.p_st === 'ok', 'الحالة ok (' + f.p_st + ' ' + (f.p_stop || '') + ')');
    ok(st.logout === 1 && st.prefixed >= 2 && rep.logout.verified === 'yes', 'الخروج اتبعت على نفس البادئة والجلسة اترفضت (' + JSON.stringify(rep.logout) + ')');
  });
  await scenario('SPA menu (no links) ⇒ pages discovered by clicking nav', { mode: 'menu', kind: 'explore' }, ({ st, rep, f }) => {
    ok(f.p_st === 'ok', 'الحالة ok (' + f.p_st + ' ' + (f.p_stop || '') + ')');
    ok(Array.isArray(rep.menu) && rep.menu.length >= 5, 'عناصر القايمة اتسجلت (' + (rep.menu ? rep.menu.length : 0) + ')');
    ok(rep.menu.some((m) => m.st === 'skipped' && /تحويل جديد|خروج/.test(m.t)), 'عناصر الإنشاء/الخروج اتتخطّت من غير دوس');
    const keys = rep.pages.filter((p) => p.st === 'ok').map((p) => p.key);
    ok(['acct_details', 'cards', 'tr_internal'].every((k) => keys.includes(k)), 'صفحات اتفتحت من القايمة: ' + keys.join(','));
    ok(rep.pages.filter((p) => p.st === 'ok').every((p) => p.src === 'menu'), 'المصدر «menu» مش «link»');
    ok(!st.posts.some((p) => /transfers\/new|internal\/create/.test(p)), 'ولا عملية إنشاء/تحويل اتنفّذت');
    ok(st.logout === 1 && rep.logout.verified === 'yes', 'الخروج اتنادى والجلسة اترفضت');
    noValues(JSON.stringify(rep.menu), 'نصوص القايمة');
  });
  await scenario('SPA router nav (opaque menu) ⇒ feature APIs via direct routing', { mode: 'spa', kind: 'explore' }, ({ st, rep, f }) => {
    ok(f.p_st === 'ok', 'الحالة ok (' + f.p_st + ' ' + (f.p_stop || '') + ')');
    const eps = rep.apis.map((a) => a.ep);
    ok(eps.includes('GET /api/corporate/accounts') && eps.includes('POST /api/corporate/accounts/details'), 'endpoints الحسابات اتسجلت بالتنقّل المباشر');
    ok(eps.includes('GET /api/corporate/cards'), 'endpoint البطاقات اتسجل');
    ok(rep.router && rep.router.hints >= 3 && rep.router.found >= 2, 'الراوتر: أسماء مسارات من i18n + لقى صفحتين+ (' + JSON.stringify({ h: rep.router && rep.router.hints, f: rep.router && rep.router.found }) + ')');
    const rk = rep.pages.filter((p) => p.src === 'router' && p.st === 'ok').map((p) => p.key);
    ok(rk.includes('acct_details') && rk.includes('cards'), 'صفحات اتفتحت بالتنقّل المباشر: ' + rk.join(','));
    ok(!st.posts.some((p) => /internal\/create|\/transfers\/new|\/(create|add|new)$/.test(p)), 'ولا عملية إنشاء/تحويل اتنفّذت');
    ok(st.logout === 1 && rep.logout.verified === 'yes', 'الخروج اتنادى مرة والجلسة اترفضت');
    noValues(JSON.stringify(rep), 'تقرير الراوتر');
  });
  await scenario('source harvest ⇒ endpoints+routes from app JS (incl. lazy chunk)', { mode: 'ok', kind: 'explore' }, ({ rep, f }) => {
    ok(f.p_st === 'ok', 'الحالة ok (' + f.p_st + ' ' + (f.p_stop || '') + ')');
    const s = rep.source;
    ok(s && !s.error, 'الحصاد اشتغل من غير خطأ' + (s && s.error ? ' (' + s.error + ')' : ''));
    ok(s && s.scripts >= 2, 'قرا ملفين JS على الأقل — الأساسي + chunk مؤجَّل (' + (s && s.scripts) + ')');
    ok(s && Array.isArray(s.endpoints) && s.endpoints.includes('/api/corporate/accounts') && s.endpoints.includes('/api/corporate/cards/transactions-history'), 'عناوين الملف الأساسي اتحصدت');
    ok(s && s.endpoints.includes('/api/corporate/transfers/swift') && s.endpoints.includes('/api/corporate/user/profile'), 'عناوين الـchunk المؤجَّل اتحصدت (إثبات تتبّع الـchunks)');
    ok(s && Array.isArray(s.routes) && s.routes.includes('accounts') && s.routes.includes('transfers/swift'), 'مسارات الراوتر اتحصدت من الأساسي والـchunk');
    ok(s && s.ep_total >= 6 && s.rt_total >= 4, 'العدد الإجمالي معقول (' + (s && s.ep_total) + ' endpoint / ' + (s && s.rt_total) + ' route)');
    ok(s && !JSON.stringify(s.endpoints).includes('.js'), 'مفيش ملفات JS متسرّبة في العناوين');
    noValues(JSON.stringify(s), 'مخرجات الحصاد');
  });
  await scenario('no password field ⇒ stop + form shape (no values)', { mode: 'nopw', kind: 'login' }, ({ rep, f }) => {
    ok(f.p_st === 'stopped' && f.p_stop === 'unexpected', 'وقف (' + f.p_st + ' ' + (f.p_stop || '') + ')'); const fm = rep && rep.login && rep.login.form;
    ok(fm && Array.isArray(fm.inp) && fm.inp.some((i) => i.n === 'companyId'), 'شكل النموذج اتسجل');
    ok(fm && fm.btn.includes('Login'), 'نصوص الأزرار اتسجلت');
    ok(rep.logout && rep.logout.verified !== 'no', 'الجلسة مش متعلّمة «لسه شغالة» من غير دخول');
  });
  await scenario('bad password ⇒ login_failed, no retry', { mode: 'badpw', kind: 'login' }, ({ st, f }) => {
    ok(f.p_st === 'stopped' && f.p_stop === 'login_failed', 'وقف: login_failed');
    ok(st.posts.filter((p) => /authentication\/auth$/.test(p)).length === 1, 'محاولة واحدة بس');
    ok(st.logout === 1, 'الخروج اتنادى');
  });

  console.log(fails ? '✖ ' + fails + ' failed' : '✔ all passed');
  process.exit(fails ? 1 : 0);
})();
