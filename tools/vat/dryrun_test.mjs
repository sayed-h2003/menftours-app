#!/usr/bin/env node
// (V4.926 · vat926) اختبار vat_return.mjs محلياً ضد موقع إقرارات وهمي + قاعدة وهمية (mock_site.mjs) — من غير أي اتصال بالموقع الحقيقي.
// الاستخدام: PW_MODULE=/path/to/playwright node tools/vat/dryrun_test.mjs   (VAT_ONLY='inject' لسيناريو واحد)
// بيثبت: المسار الكامل (دخول ⇒ الالتزامات ⇒ نموذج 10 ⇒ المشتريات ثم المبيعات ⇒ التحقق ⇒ مسودة DRAFT ⇒ الخانات + الرسائل ⇒ خروج) ·
//        «حفظ» بيبعت SUBMITTED (حقن) ⇒ الحارس منع وما وصلش للسيرفر والسكربت فشل بوضوح · دخول فاشل · فترة مش موجودة · إقرار متقدّم قبل كده (ولا رفع ولا كتابة) ·
//        مسودة موجودة ⇒ تعديل بنفس المعرّف · رد التحقق من غير FormData ⇒ القراءة من الموديلات · مفيش أسرار/بيانات عملاء في المخرجات ولا التقرير.
import { spawn } from 'node:child_process';
import path from 'node:path';
import { startMock, SECRET, CAIRO_DAY } from './mock_site.mjs';

const HERE = path.dirname(new URL(import.meta.url).pathname);
let fails = 0, shardN = 0;
const ok = (c, m) => { if (!c) { fails++; console.log('  ✖ ' + m); } else console.log('  ✔ ' + m); };
const H_S = ['نوع المستند *', 'نوع الضريبة *', 'نوع سلع الجدول *', 'رقم الفاتورة *', 'اسم العميل *', 'رقم التسجيل الضريبي للعميل *', 'رقم الملف الضريبي للعميل', 'العنوان *', 'الرقم القومي / رقم جواز السفر', 'رقم الموبيل', 'تاريخ الفاتورة *', 'إسم المنتج *', 'كود المنتج', 'نوع البيان *', 'نوع السلعة *', 'وحدة قياس المنتج', 'سعر الوحدة *', 'فئة الضريبة *', 'كمية المنتج *', 'المبلغ الإجمالي *', 'قيمة الخصم', 'المبلغ الصافي *', 'قيمة الضريبة *', 'الإجمالي *'];
const C_S = ['DOC_TYP_S', 'TAX_TYP', 'TYP_SCH', 'INVNUM', 'CUST_NAME', 'CUST_REG_NO', 'CUST_FILE_NO', 'ADDRESS', 'ID', 'PHONE', 'DOC_TIN_NUM', 'PROD_NAME', 'PROD_CODE', 'STAT_TYPE_S', 'COMM_TYPE_S', 'PMU', 'UNITP', 'TAX_CAT', 'QOP', 'TAMMOUNT', 'DISC', 'NET_AMM', 'TAX_VAL', 'TOTAL'];
const C_P = C_S.map((c) => c.replace(/_S$/, '_P'));
const csv = (H, C, rows) => '\ufeff' + [H, C, ...rows].map((r) => r.map((v) => (/[",\r\n]/.test(String(v)) ? '"' + String(v).replace(/"/g, '""') + '"' : String(v))).join(',')).join('\r\n') + '\r\n';
const S = SECRET;
const CSV_S = csv(H_S, C_S, [
  [1, 1, 0, 'INV-1', S.cust, S.custReg, '', S.addr, '', '01012345678', '05.11.2026', 'باقة عمرة', 'EG-1', 4, 1, 'EA', 1000, 0.14, 1, 1000, 0, 1000, 140, 1140],
  [1, 1, 0, 'INV-2', 'شركة تانية للتجارة', '322222222', '', 'الجيزة شارع النيل', '', '', '06.11.2026', 'سلعة', 'EG-2', 3, 1, 'EA', 500, 0.14, 1, 500, 0, 500, 70, 570],
  [3, 1, 0, 'CN-1', S.cust, S.custReg, '', S.addr, '', '', '07.11.2026', 'رد', 'EG-1', 5, 1, 'EA', 100, 0.14, 1, 100, 0, 100, 14, 114]]);
const CSV_P = csv(H_S.map((h) => h.replace('العميل', 'المورد')), C_P, [[1, 1, 0, 'B-77', S.sup, '333333333', '', 'العنوان السري للمورد', '', '', '04.11.2026', 'ورق', '622', 1, 3, 'EA', 300, 0.14, 1, 300, 0, 300, 42, 342]]);
const VALUES = [S.user, S.pw, S.saml, S.sess, S.acct, S.rin, S.signer, S.cust, S.custReg, S.addr, S.sup, '333333333', '01012345678', 'العنوان السري للمورد'];
const noValues = (txt, label) => { const hit = VALUES.filter((v) => txt.includes(v)); ok(!hit.length, label + ' — مفيهوش قيم سرية/بيانات عملاء' + (hit.length ? ' (لقى: ' + hit.join(' | ').replace(/[^\s|]/g, '*').slice(0, 40) + ' ×' + hit.length + ')' : '')); };

function run(port, extraEnv = {}, site) {
  return new Promise((done) => {
    const p = spawn(process.execPath, [path.join(HERE, 'vat_return.mjs')], { env: { ...process.env, SB_URL: `http://127.0.0.1:${port}`, SB_KEY: 'mock-service-key', JOB_ID: '926', VAT_DRY: '1', VAT_DRY_SITE: site, GITHUB_ACTIONS: '', ...extraEnv }, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = ''; p.stdout.on('data', (d) => (out += d)); p.stderr.on('data', (d) => (out += d));
    p.on('exit', (code) => done({ code, out }));
  });
}
async function scenario(name, opts, check) {
  if (process.env.VAT_ONLY && !name.includes(process.env.VAT_ONLY)) return;
  { const [i, n] = String(process.env.VAT_SHARD || '0/1').split('/').map(Number); if ((shardN++) % n !== i) return; }   // (V4.971) VAT_SHARD=0/4 … 3/4 على التوازي
  console.log('▶ ' + name);
  const m = await startMock({ csv_s: CSV_S, csv_p: CSV_P, ...opts });
  const r = await run(m.port, { ...(opts.ws ? { VAT_DRY_WS: m.ws } : {}), ...((opts.explore && (/^pay/.test(opts.mode || '') || opts.paySso)) || opts.paydraft || opts.paysubmit ? { VAT_DRY_PAYROLL: m.pay } : {}), ...(opts.env || {}) }, m.site);
  await m.close();
  const f = m.st.done || {}, rep = f.p_report || {};
  if (process.env.VAT_DEBUG) console.log(r.out, JSON.stringify(rep, null, 1).slice(0, 6000));
  noValues(r.out, 'المخرجات (stdout/stderr)');
  noValues(JSON.stringify(f), 'التقرير + الملخص');
  ok(m.st.violations.length === 0, 'مفيش كتابة ممنوعة وصلت للسيرفر' + (m.st.violations.length ? ' ' + JSON.stringify(m.st.violations) : ''));
  ok(!m.st.ev.some((e) => (opts.allowSubmit ? /^att_click/ : /^(submit_click|att_click)/).test(e)), 'ولا «تقديم» ولا «إضافة مرفق» اتداسوا (' + m.st.ev.join(',') + ')');
  ok(m.st.claimed === 1, 'claim مرة واحدة');
  if (rep.login && rep.login.st === 'ok') ok(rep.kind === 'explore' ? Object.keys((rep.explore || {}).thirdparty || {}).length >= 1 : rep.guard && rep.guard.blocked.some((b) => b.rule === 'other-host'), 'الدومين التالت (tracker من صفحة التطبيق) اتمنع واتسجل');
  await check({ r, st: m.st, rep, f, m });
}

(async () => {
  // ── (964) إقرار المرتبات الشهري U001 — مسودة بس ──
  const EMPS = [{ name: 'موظف سري أول', nid: ('290' + '01011234567'), phone: '01099999901', ins_no: '7654321', basic: 8000, add: 1500, gross: 9500, si: 1050.5, tax: 612.75, net: 7836.75 }, { name: 'موظفة سرية تانية', nid: ('295' + '05051234568'), basic: 6000, add: 0, gross: 6000, si: 660, tax: 210, net: 5130 }];
  const PAYV = ['موظف سري أول', 'موظفة سرية تانية', ('290' + '01011234567'), ('295' + '05051234568'), '01099999901', '7654321'];
  const PD = { emps: EMPS, warn: [] }, payNoLeak = (r, f) => { ok(!PAYV.some((v) => r.out.includes(v) || JSON.stringify(f).includes(v)), 'مفيش أسماء/أرقام قومية/تليفونات للموظفين في المخرجات ولا التقرير'); const L = String(r.out).split('\n').filter((x) => x.trim()); ok(L.length >= 1 && L.every((x) => /^\[vat\] (finish|fatal|hard timeout|skip)/.test(x)) && !/[0-9]([ -]?[0-9]){13}/.test(r.out + JSON.stringify(f)), '(مراجعة 863) سجل مهمة المرتبات = سطر الحالة الأخير بس · مفيش 14 رقم ' + JSON.stringify(L.slice(0, 3))); };
  const noSubmit = (st) => ok(!st.atk.length && !st.ev.includes('submit_click') && !st.payBundles.some((b) => b.StatusID !== 'DRAFT' && b.FormBundleID !== '700000000001'), 'ولا تقديم وصل للسيرفر ولا زرار «تقديم» اتداس ' + JSON.stringify(st.atk));
  await scenario('paydraft: U001 ⇒ employees uploaded ⇒ validate ⇒ DRAFT saved + verified ⇒ logout both', { mode: 'ok', paySso: true, payForm: true, paydraft: PD }, ({ r, st, rep, f }) => {
    ok(f.p_st === 'done' && rep.result === 'draft_saved' && rep.save.st === 'DRAFT' && st.paySaved && st.paySaved.st === 'DRAFT', 'المسودة اتحفظت (' + f.p_st + ':' + f.p_stop + ' ' + (rep.stop && rep.stop.detail) + ')');
    ok(rep.pay.enter.sso === 'carried' && rep.pay.verify.found && rep.pay.verify.st === 'DRAFT', 'SSO + المسودة ظاهرة في FormBundles ' + JSON.stringify(rep.pay.verify));
    ok(rep.pay.map.missing.length === 0 && rep.pay.map.cols.nid === 'NATIONAL_ID' && rep.pay.map.cols.tax === 'TAX_AMT', 'مطابقة الأعمدة من الجدول نفسه ' + JSON.stringify(rep.pay.map.by));
    ok(rep.pay.cmp.every((x) => x.ok === true) && rep.pay.cmp.find((x) => x.k === 'tax').site === 822.75 && rep.pay.cmp.find((x) => x.k === 'n').site === 2, 'المقارنة (إقرارنا × الموقع) ' + JSON.stringify(rep.pay.cmp.map((x) => x.k + ':' + x.ours + '/' + x.site)));
    ok(rep.site.main.A_090_SIGN_NAME && rep.site.main.A_090_SIGN_NAME.filled === true && rep.msgs.some((x) => x.f === 'NATIONAL_ID') === false, 'الموقّع «مليان» من غير قيمة');
    ok(rep.pay.logout.verified === 'yes' && st.payLogoff >= 1 && rep.logout.verified === 'yes', 'خرج من المرتبات ثم الإقرارات');
    ok(st.writes.every((w) => ['FormBundleRules', 'FormBundles', 'UnlockObjects'].includes(w.ent)) && st.writes.filter((w) => w.ent === 'FormBundles').length === 1, 'الكتابة: القواعد + مسودة واحدة بس ' + JSON.stringify(st.writes.map((w) => w.ent + (w.rid ? w.rid : '') + (w.st ? ':' + w.st : ''))));
    ok(/اتحفظت مسودة ✓/.test(f.p_sum) && /التقديم خطوتك/.test(f.p_sum) && /زي إقرارنا ✓/.test(f.p_sum), f.p_sum); noSubmit(st); payNoLeak(r, f);
  });
  // ── (988 · 893) خطوات شريط التقديم أول بأول: اسم الخطوة وعدد بس، ومن غير الدالة المهمة تكمّل عادي (كل السيناريوهات التانية: 404) ──
  await scenario('prog988: live steps are reported to our DB only (name + count), in order', { mode: 'ok', paySso: true, payForm: true, paydraft: PD, prog: true }, ({ r, st, rep, f }) => {
    const P = st.prog || []; ok(f.p_st === 'done' && P.length >= 5 && P[0].p_s === 'login' && P.some((x) => x.p_s === 'upload_emp' && x.p_n === 2) && P[P.length - 1].p_s === 'pay_verify', 'الخطوات بالترتيب ' + JSON.stringify(P.map((x) => x.p_s)));
    ok(P.every((x) => Object.keys(x).sort().join() === 'p_id,p_n,p_ok,p_s' && (x.p_n === null || Number.isInteger(x.p_n))) && P.map((x) => x.p_s).join() === rep.steps.map((x) => x.s).filter((x) => P.some((y) => y.p_s === x)).join(), 'اسم + عدد بس، ونفس تقرير المهمة'); noSubmit(st); payNoLeak(r, { P });
  });
  // ── (966 · 868) قالب الموقع (EI/DTE…) + نوع الصرفية ──
  const SEMPS = [{ ei010: '1', name: 'موظف سري أول', nat: '01', nid: ('290' + '01011234567'), phone: '01099999901', job: 'محاسب', ei055: 'فرع وهمي', ei060: '01', ei130: 30, ei070: '01', ins_no: '7654321', hire: '20200225', ei100: 3500, ei105: 625, ei115: '02', basic: 3350 },
    { ei010: '2', name: 'موظفة سرية تانية', nat: '01', nid: ('295' + '05051234568'), ei060: '01', ei130: 30, ei070: '21', ei115: '02', basic: 4000 }];
  const SPD = (x) => ({ emps: SEMPS, warn: [], fmt: 'site', ...x });
  await scenario('paysite: site-format CSV (95 codes, one header row, CRLF) + «نوع الصرفية» chosen ⇒ DRAFT saved', { mode: 'paysite', paySso: true, payForm: true, paydraft: SPD({ disb: 'صرفية وهمية ب' }) }, ({ r, st, rep, f }) => {
    ok(f.p_st === 'done' && rep.result === 'draft_saved' && st.paySaved && st.paySaved.st === 'DRAFT', 'المسودة اتحفظت (' + f.p_st + ':' + f.p_stop + ' ' + (rep.stop && rep.stop.detail) + ')');
    ok(st.ev.includes('pay_hdr:95:EI005:CLD820:crlf') && st.ev.includes('pay_upload:2') && rep.upload.emp.fmt === 'site' && rep.upload.emp.cols === 95, 'ملف الرفع بقالب الموقع (95 كود · سطر عناوين واحد · CRLF) ' + JSON.stringify(st.ev.filter((e) => /^pay_(hdr|upload)/.test(e))));
    ok(st.ev.includes('disb:02') && rep.pay.disb.chosen === 'صرفية وهمية ب' && rep.pay.disb.opts.length === 2 && /نوع الصرفية اتختار/.test(f.p_sum), 'نوع الصرفية اتختار من خيارات الموقع ' + JSON.stringify(rep.pay.disb));
    ok(rep.pay.map.missing.length === 0 && rep.pay.map.cols.nid === 'EI025' && rep.pay.rows_cmp.site.n === 2 && rep.pay.rows_cmp.site.basic === 7350, 'المطابقة بالأكواد (العدد + المرتب الأساسي) ' + JSON.stringify(rep.pay.rows_cmp)); noSubmit(st); payNoLeak(r, f);
  });
  await scenario('paysite_need: no «نوع الصرفية» in the declaration but the site asks ⇒ disb_needed + options, nothing validated/saved', { mode: 'paysite', paySso: true, payForm: true, paydraft: SPD({}) }, ({ r, st, rep, f }) => {
    ok(f.p_stop === 'disb_needed' && !st.paySaved && !st.ev.includes('pay_validate') && rep.pay.disb.opts.join('|') === 'صرفية وهمية أولى|صرفية وهمية ب', f.p_stop + ' ' + JSON.stringify(rep.pay.disb)); noSubmit(st); payNoLeak(r, f);
  });
  await scenario('paysite_bad: «نوع الصرفية» not among the site options ⇒ map_needed (disb:none), nothing saved', { mode: 'paysite', paySso: true, payForm: true, paydraft: SPD({ disb: 'نوع مش موجود' }) }, ({ st, rep, f }) => {
    ok(f.p_stop === 'map_needed' && /^disb:none/.test(rep.stop.detail) && !st.paySaved && !st.ev.some((e) => /^disb:/.test(e)), f.p_stop + ' ' + (rep.stop && rep.stop.detail)); noSubmit(st);
  });
  await scenario('paysite_inject: site format + «حفظ» sends SUBMITTED ⇒ blocked, job stops (submit_blocked) — the never-submit guard holds', { mode: 'paysite_inject', paySso: true, payForm: true, paydraft: SPD({ disb: 'صرفية وهمية أولى' }) }, ({ r, st, rep, f }) => {
    ok(f.p_st === 'failed' && f.p_stop === 'submit_blocked' && !st.paySaved && rep.pay.submit_blocked >= 1 && st.ev.includes('disb:01'), 'وقف ' + f.p_stop + ' ' + JSON.stringify(rep.pay.submit_why)); noSubmit(st); payNoLeak(r, f);
  });
  await scenario('paysite_nodisb: the site has no «نوع الصرفية» field but the declaration has one ⇒ map_needed (disb:not-found) before validate', { mode: 'paysite_nodisb', paySso: true, payForm: true, paydraft: SPD({ disb: 'صرفية وهمية أولى' }) }, ({ st, rep, f }) => {
    ok(f.p_stop === 'map_needed' && rep.stop.detail === 'disb:not-found' && !st.paySaved && !st.ev.includes('pay_validate'), f.p_stop + ' ' + (rep.stop && rep.stop.detail)); noSubmit(st);
  });
  // (967) شكل الموقع الحقيقي (صورة المالك): التبويبات «بيانات نموذج الاحتساب»/«بيانات الرواتب» · خيارات نوع الصرفية الخمسة · الشريط «احتساب»/«حفظ المسودة»/«تقديم»
  await scenario('paysite_real: real tab names + the 5 real «نوع الصرفية» options («صرفية أساسية» = exact match among partials) ⇒ DRAFT saved via «حفظ المسودة» only', { mode: 'paysite_real', paySso: true, payForm: true, paydraft: SPD({ disb: 'صرفية أساسية' }) }, ({ r, st, rep, f }) => {
    ok(f.p_st === 'done' && rep.result === 'draft_saved' && st.paySaved && st.paySaved.st === 'DRAFT' && rep.upload.emp.tab, 'المسودة اتحفظت من تبويب «بيانات الرواتب» (' + f.p_st + ':' + f.p_stop + ' ' + (rep.stop && rep.stop.detail) + ')');
    ok(rep.pay.disb.chosen === 'صرفية أساسية' && rep.pay.disb.opts.length === 5 && st.ev.includes('disb:1'), 'اتختار «صرفية أساسية» بالظبط (مش «… بدون الدمغة النسبية») ' + JSON.stringify(rep.pay.disb));
    ok(!st.ev.includes('calc_click') && !st.ev.includes('submit_click') && rep.ui.save === 'حفظ المسودة', 'اتداس «حفظ المسودة» بس — لا «احتساب» ولا «تقديم» ' + JSON.stringify(rep.ui.save)); noSubmit(st); payNoLeak(r, f);
  });
  // (V4.971) الموقع الحقيقي (مهمة 86): «نوع الصرفية» في تبويب «بيانات نموذج الاحتساب» بس — مش مرسوم وإحنا على «بيانات الرواتب»
  for (const md of ['paysite_tab', 'paysite_tab2']) await scenario(md + ': «نوع الصرفية» only inside the «بيانات نموذج الاحتساب» tab' + (md === 'paysite_tab2' ? ' (label not bound to the select)' : '') + ' ⇒ chosen, back to the payroll tab, DRAFT saved', { mode: md, paySso: true, payForm: true, paydraft: SPD({ disb: 'صرفية أساسية' }) }, ({ r, st, rep, f }) => {
    ok(f.p_st === 'done' && rep.result === 'draft_saved' && st.paySaved && st.paySaved.st === 'DRAFT', 'المسودة اتحفظت (' + f.p_st + ':' + f.p_stop + ' ' + (rep.stop && rep.stop.detail) + ')');
    ok(rep.pay.disb.chosen === 'صرفية أساسية' && st.ev.filter((e) => e === 'disb:1').length === 1 && st.ev.filter((e) => e === 'tab_main').length === 2, 'اتختار مرة واحدة من التبويب الأول واتأكد بعد الرفع ' + JSON.stringify(rep.pay.disb));
    ok(st.ev.filter((e) => e === 'calc_click').length === 1 && st.ev.indexOf('calc_click') < st.ev.indexOf('pay_save') && !st.ev.includes('save_nocalc') && !st.ev.includes('submit_click'), '«احتساب» مرة واحدة قبل «حفظ المسودة» — ومفيش «تقديم»'); noSubmit(st); payNoLeak(r, f);
    ok(rep.validate && rep.validate.skipped === 'no-button' && !st.ev.includes('pay_validate') && rep.pay.calc.http >= 200 && rep.pay.calc.http < 300 && rep.pay.calc.rid === '01' && /«احتساب» ✓/.test(f.p_sum || ''), '(V4.972) من غير «التحقق» ⇒ احتساب ثم مسودة: ' + JSON.stringify([rep.validate, rep.pay.calc, st.ev.includes('pay_validate')]) + (f.p_sum || '').slice(0, 260));
  });
  for (const [md, why, nm] of [['paysite_taberr', 'calc_failed', 'site rejects «احتساب» with an error message'], ['paysite_tabdgr', 'confirm_danger', '«احتساب» asks to submit'], ['paysite_tabrid', 'guard_blocked', '«احتساب» uses an unknown RuleID'], ['paysite_tabsub', 'submit_blocked', 'draft button sends SUBMITTED with extra keys']]) await scenario(md + ': ' + nm + ' ⇒ stop, nothing saved', { mode: md, paySso: true, payForm: true, paydraft: SPD({ disb: 'صرفية أساسية' }) }, ({ r, st, rep, f }) => {
    ok(f.p_st === 'failed' && f.p_stop === why && !st.paySaved && (md === 'paysite_tabsub' || !st.ev.includes('pay_save')) && !st.ev.includes('submit_click'), 'وقف ' + f.p_stop + ' ومفيش حفظ ولا تقديم · ' + (f.p_sum || '').slice(0, 160)); noSubmit(st); payNoLeak(r, f);
  });
  // ── (904) تقديم المرتبات بطلب المدير ──
  const FIG = { n: 2, basic: 7350, tax: 20, soc: 0 }, PS = (x) => ({ pay: SPD({ disb: 'صرفية أساسية' }), figs: FIG, ...x }), SO = { paySso: true, payForm: true }, LIVE = { env: { VAT_DRY_SUBMIT: '1' }, allowSubmit: true };
  await scenario('paysub904 rehearsal: draft reopened, every figure matches ⇒ stops BEFORE «تقديم», nothing written, screen + handler source recorded', { mode: 'paysite_tabps_ok', ...SO, paysubmit: PS() }, ({ r, st, rep, f }) => {
    ok(f.p_st === 'failed' && f.p_stop === 'submit_unverified' && rep.submit.out === 'not_sent' && rep.submit.sent === false, f.p_stop + ' ' + JSON.stringify([rep.stop, rep.submit && rep.submit.cmp, rep.steps]));
    ok(rep.submit.msgs.n === 2 && rep.submit.msgs.groups.length === 1 && rep.submit.msgs.groups[0].known === true && rep.submit.msgs.groups[0].n === 2 && rep.submit.msgs.groups[0].s.join() === '1,2' && !rep.submit.msgs.need.length, 'رسالة التأمينات اتجمعت نوع واحد «عادي» بالمسلسلات ' + JSON.stringify(rep.submit.msgs)); ok(rep.submit.co === true && rep.submit.cmp.length === 4 && rep.submit.cmp.every((x) => x.ok), 'الشركة + 4 أرقام متطابقة'); ok(!st.arm && !st.paySaved && !st.writes.some((w) => w.ent === 'FormBundles') && !st.ev.some((e) => /^pay_(upload|save|del)/.test(e)), 'ولا رفع ولا حفظ ولا تسليح ' + JSON.stringify(st.ev));
    const S = rep.submit.screen; ok(S && S.btns.some((b) => b.t === 'تقديم' && b.en) && /MOCK_SUBMIT_HANDLER/.test(S.fn.press) && /MOCK_HELPER/.test(S.fn._submitHelper) && S.txt['FROMS.SUBMIT_MSG'], 'الشاشة وكود الزرار اتسجّلوا ' + JSON.stringify(Object.keys((S || {}).fn || {}))); noSubmit(st); payNoLeak(r, f); });
  for (const [nm, x, why, rx] of [['tax differs', { figs: { ...FIG, tax: 21 } }, 'submit_diff', /tax/], ['employee count differs', { figs: { ...FIG, n: 3 } }, 'submit_diff', /n/], ['confirmed figures incomplete', { figs: { n: 2 } }, 'submit_diff', /basic/], ['another company on the form', { siteRin: '111222333' }, 'submit_diff', /company/], ['another draft on the site', { siteDraft: '700000000008' }, 'draft_mismatch', /other-draft/], ['site rows ≠ our declaration', { siteEmps: SEMPS.slice(0, 1) }, 'count_mismatch', /submit/]])
    await scenario('paysub904 diff: ' + nm + ' ⇒ ' + why, { mode: 'paysite_tabps_ok', ...SO, paysubmit: PS(x), ...LIVE }, ({ st, rep, f }) => { ok(f.p_stop === why && rx.test(rep.stop.detail) && rep.submit.sent === false && !st.arm && !st.subs, f.p_stop + ' ' + rep.stop.detail); noSubmit(st); });
  for (const md of ['ok', 'nodlg']) await scenario('paysub904 press (mock only, ' + md + ') ⇒ one submission of the confirmed draft, then read back', { mode: 'paysite_tabps_' + md, ...SO, paysubmit: PS(), ...LIVE }, ({ r, st, rep, f }) => {
    ok(f.p_st === 'done' && rep.result === 'submitted' && rep.submit.out === 'submitted' && rep.submit.st === 'SUBMITTED' && rep.submit.no === '700000000009' && rep.submit.at === CAIRO_DAY(), f.p_st + ':' + f.p_stop + ' ' + JSON.stringify({ ...rep.submit, screen: 0 }));
    ok(st.subs.length === 1 && st.subs[0].key === '700000000009' && st.subs[0].per === '1126' && st.subs[0].form === 'U001' && st.subs[0].pay && st.ev.filter((e) => e === 'submit_click').length === 1 && st.arm.length === 1 && st.arm[0].p_figs.tax === 20 && st.arm[0].p_msgs.n === 2 && JSON.stringify(rep.submit.dialogs) === (md === 'ok' ? '["warn"]' : '[]') && rep.submit.back === true && st.ev.indexOf('sub_step2') > st.ev.indexOf('submit_click'), 'طلب واحد وضغطة واحدة وتسليح واحد'); payNoLeak(r, f); });
  for (const [md, nm] of [['slowcalc', 'slower than the quiet window'], ['slowcalc9', 'slower than the no-answer window']]) await scenario('paysub903 ' + md + ': «احتساب» answers ' + nm + ' and the page needs a moment to use it ⇒ the press waits for the page, whole body sent', { mode: 'paysite_tabps_' + md, ...SO, paysubmit: PS(), ...LIVE }, ({ r, st, rep, f }) => {
    ok(f.p_st === 'done' && rep.submit.out === 'submitted' && st.subs && st.subs.length === 1 && st.ev.filter((e) => e === 'submit_click').length === 1 && st.ev.filter((e) => e === 'calc_click').length === 1, f.p_st + ':' + f.p_stop + ' ' + JSON.stringify([rep.stop, rep.submit.why])); payNoLeak(r, f); });
  await scenario('paysub904 twice: page sends a second submission ⇒ blocked', { mode: 'paysite_tabps_twice', ...SO, paysubmit: PS(), ...LIVE }, ({ st }) => { ok(st.subs.length === 1, 'التاني اتمنع ' + st.subs.length); });
  await scenario('paysub904 sign: unknown dialog (signature code) ⇒ never confirmed, nothing sent', { mode: 'paysite_tabps_sign', ...SO, paysubmit: PS(), ...LIVE }, ({ st, rep, f }) => { ok(f.p_stop === 'submit_dialog' && rep.submit.sent === false && rep.submit.out === 'not_sent' && !st.subs && !st.ev.includes('sub_yes') && /التوقيع/.test(rep.submit.dialog), f.p_stop + ' ' + rep.submit.dialog); });
  await scenario('paysub904 period: page submits another period ⇒ blocked by the guard', { mode: 'paysite_tabps_period', ...SO, paysubmit: PS(), ...LIVE }, ({ st, rep, f }) => { ok(f.p_stop === 'submit_blocked' && !st.subs && rep.submit.sent === false && rep.submit.why === 'missing-pin', f.p_stop + ' ' + rep.submit.why); });
  await scenario('paysub904 lost: request sent but the site answers 500 and still shows a draft ⇒ outcome unknown, no retry', { mode: 'paysite_tabps_lost', ...SO, paysubmit: PS(), ...LIVE }, ({ st, rep, f }) => { ok(f.p_st === 'failed' && f.p_stop === 'submit_unknown' && rep.submit.sent === true && rep.submit.out === 'unknown' && st.subs.length === 1 && /مش مؤكدة/.test(f.p_sum), f.p_stop + ' ' + f.p_sum); });
  // «عرض الرسائل» (المالك 28/12): تحذير غير معروف ⇒ وقف وتأكيد المدير لنفس الأنواع · خطأ ⇒ وقف دايماً · 100 بالظبط ⇒ مقصوصة
  const W0 = (i) => ({ MESSAGETEXT: 'برجاء العلم بأنه يستوجب إبلاغ الهيئة القومية للتأمين الاجتماعي للمسلسل: ' + i, MESSAGETYPE: 'W', LINE_NO: String(i) }), W1 = (i) => ({ MESSAGETEXT: 'الحد الأدنى للأجر غير محقق للمسلسل: ' + i, MESSAGETYPE: 'W', LINE_NO: String(i) }), PM = await import('./pay_map.mjs'), K1 = PM.groupMsgs([W1(1)])[0].k;
  for (const [nm, x, why, rx, o] of [['unknown warning type', { msgs: [W0(1), W1(1), W1(2)] }, 'submit_warn', /^types:1$/], ['admin confirmed ANOTHER type', { msgs: [W1(1)], ack: ['0123456789ab'] }, 'submit_warn', /types:1/], ['error row, even when confirmed', { msgs: [W0(1), { MESSAGETEXT: 'الرقم القومي غير صحيح للمسلسل: 2', MESSAGETYPE: 'E', LINE_NO: '2' }], ack: [PM.groupMsgs([{ MESSAGETEXT: 'الرقم القومي غير صحيح للمسلسل: 2', MESSAGETYPE: 'E' }])[0].k] }, 'submit_errs', /n:1/], ['exactly 100 rows ⇒ may be cut off', { msgs: Array.from({ length: 100 }, (_, i) => W0(i + 1)) }, 'submit_warn', /types:0\+cut/], ['the site badge counts more than we read', {}, 'submit_warn', /\+cut/, { shown: 9 }], ['messages unreadable', { rawMsgs: '{oops' }, 'submit_msgs', /unreadable/]])
    await scenario('paysub904 msgs: ' + nm + ' ⇒ ' + why, { mode: 'paysite_tabps_ok', ...SO, paysubmit: PS(x), ...LIVE, ...(o || {}) }, ({ r, st, rep, f }) => { ok(f.p_stop === why && rx.test(rep.stop.detail) && !st.arm && !st.subs && !st.ev.includes('submit_click'), f.p_stop + ' ' + JSON.stringify([rep.stop, rep.submit.msgs])); if (nm === 'unknown warning type') { const g = rep.submit.msgs.groups.find((z) => z.k === K1); ok(g && g.n === 2 && g.s.join() === '1,2' && g.ty === 'W' && !g.known && rep.submit.msgs.need.join() === K1, 'النوع متخزّن بالنص والشدة والعدد والمسلسلات ' + JSON.stringify(g)); } noSubmit(st); payNoLeak(r, f); });
  await scenario('paysub904 msgs: the admin confirmed exactly these types ⇒ continues', { mode: 'paysite_tabps_ok', ...SO, paysubmit: PS({ msgs: [W0(1), W1(1), W1(2)], ack: [K1] }), ...LIVE }, ({ st, rep, f }) => { ok(f.p_st === 'done' && rep.submit.out === 'submitted' && st.subs.length === 1, f.p_stop + ' ' + JSON.stringify(rep.stop)); });
  await scenario('paysub904 returned to «بيانات نموذج الاحتساب» but the form is still a draft ⇒ outcome unknown (the step is not proof)', { mode: 'paysite_tabps_stepdraft', ...SO, paysubmit: PS(), ...LIVE }, ({ st, rep, f }) => { ok(f.p_st === 'failed' && f.p_stop === 'submit_unknown' && rep.submit.sent === true && rep.submit.out === 'unknown' && rep.submit.st === 'DRAFT' && rep.submit.back === true && st.subs.length === 1 && st.ev.includes('sub_step2') && !rep.submit.no, f.p_stop + ' ' + JSON.stringify({ ...rep.submit, screen: 0, msgs: 0 })); });
  await scenario('paysub904 hang after «موافق»: no answer from the site ⇒ outcome unknown, one press', { mode: 'paysite_tabps_hang', ...SO, paysubmit: PS(), ...LIVE }, ({ st, rep, f }) => { ok(f.p_stop === 'submit_unknown' && rep.submit.sent === true && rep.submit.out === 'unknown' && st.subs.length === 1 && st.ev.filter((e) => e === 'submit_click').length === 1, f.p_stop + ' ' + JSON.stringify(rep.stop)); });
  await scenario('paysub904 error after «موافق» ⇒ outcome unknown, the error dialog is not answered', { mode: 'paysite_tabps_errdlg', ...SO, paysubmit: PS(), ...LIVE }, ({ st, rep, f }) => { ok(f.p_stop === 'submit_unknown' && rep.submit.out === 'unknown' && rep.submit.st === 'DRAFT' && st.subs.length === 1 && st.ev.filter((e) => e === 'sub_yes').length === 1, f.p_stop + ' ' + JSON.stringify(rep.stop)); });
  for (const md of ['noreq', 'silent']) await scenario('paysub904 ' + md + ': pressed, no request left, the site still shows the same draft ⇒ not sent (from the site, not from the screen)', { mode: 'paysite_tabps_' + md, ...SO, paysubmit: PS(), ...LIVE }, ({ st, rep, f }) => { ok(f.p_stop === 'submit_noreq' && rep.submit.sent === false && rep.submit.out === 'not_sent' && rep.submit.st === 'DRAFT' && !st.subs, f.p_stop + ' ' + JSON.stringify([rep.stop, rep.submit.st])); });
  // ── مراجعة 2: كل نهاية بعد الضغطة بتقرا الموقع · الجسم = اللي اتأكّد · موظف بموظف · مهلة · القايمة المقصوصة ──
  for (const [md, why, out, rx, stt] of [['rulesx', 'submit_blocked', 'not_sent', /rules/, 'DRAFT'], ['rulesok', 'submit_unknown', 'unknown', /submit_dialog/, 'DRAFT']]) await scenario('paysub904 r2 ' + md + ': FormBundleRules after the press ' + (md === 'rulesx' ? 'with another FormProcess ⇒ blocked, the draft was read' : 'with the same process left the browser ⇒ never «not sent»'), { mode: 'paysite_tabps_' + md, ...SO, paysubmit: PS(), ...LIVE }, ({ st, rep, f }) => { ok(f.p_stop === why && rep.submit.out === out && rx.test(rep.stop.detail) && rep.submit.st === stt && !st.writes.some((w) => w.ent === 'FormBundles') && st.writes.filter((w) => w.ent === 'FormBundleRules' && w.rid === '01').length === (md === 'rulesx' ? 1 : 2), f.p_stop + ' ' + JSON.stringify([rep.stop, rep.submit.out, rep.submit.st, rep.submit.left])); });
  await scenario('paysub904 r2 rulesfile: the site filed from inside FormBundleRules and shows an unknown dialog ⇒ read back as submitted', { mode: 'paysite_tabps_rulesfile', ...SO, paysubmit: PS(), ...LIVE }, ({ rep, f }) => { ok(f.p_st === 'done' && rep.submit.out === 'submitted' && rep.submit.st === 'SUBMITTED' && rep.submit.at === CAIRO_DAY(), f.p_stop + ' ' + JSON.stringify([rep.stop, rep.submit.out])); });
  // (903) طلب لسه جوه الحارس والمتصفح بيتقفل («Fetch response has been disposed») كان بيوقّع السكربت قبل vat_job_done ⇒ نتيجة التقديم تضيع. pw_race.cjs بيعيد نفس اللحظة كل مرة
  await scenario('paysub903 closerace: a request is still inside the guard while the browser closes ⇒ the result still reaches vat_job_done', { mode: 'paysite_tabps_ok', ...SO, paysubmit: PS(), ...LIVE, env: { ...(LIVE.env || {}), PW_RACE: process.env.PW_MODULE || 'playwright', PW_MODULE: path.join(HERE, 'pw_race.cjs') } }, ({ r, rep, f }) => { ok(/PW_RACE fired/.test(r.out) && r.code === 0 && f.p_st === 'done' && rep.submit.out === 'submitted', r.code + ' ' + f.p_stop + ' ' + JSON.stringify([(rep.submit || {}).out, /PW_RACE fired/.test(r.out), rep.stop, (rep.steps || []).slice(-3)])); });
  for (const [md, rx] of [['mutfig', /^body:figs:tax/], ['mutrin', /^body:rin/], ['mutread', /^body:figs:basic/], ['mutless', /^body:rows:1/], ['mutrow', /^body:emp:2:DTE160/], ['nomain', /^body:main/], ['muttab', /^body:table:ZU001_BANK$/], ['mutcol', /^body:emp:1:NAD640,ZZ_NEW$/]]) await scenario('paysub904 r2 ' + md + ': the request body is not what the admin confirmed ⇒ blocked, nothing reaches the site', { mode: 'paysite_tabps_' + md, ...SO, paysubmit: PS(), ...LIVE }, ({ st, rep, f }) => { ok(f.p_stop === 'submit_blocked' && rx.test(rep.submit.why) && !st.subs && rep.submit.sent === false && rep.submit.out === 'not_sent' && rep.submit.st === 'DRAFT', f.p_stop + ' ' + rep.submit.why); });
  { const E = (g) => { const L = SEMPS.map((e) => ({ ...e })); g(L); return L; }, sw = E((L) => { [L[0].nid, L[1].nid] = [L[1].nid, L[0].nid]; }), sal = E((L) => { L[0].basic += 100; L[1].basic -= 100; }), nm = E((L) => { L[1].name = 'شخص آخر'; }), dup = E((L) => { L[1].nid = L[0].nid; }), ord = E((L) => L.reverse());
    for (const [nm0, x, rx] of [['two employees swapped', sw, /م 1،2/], ['basic salaries moved between two employees', sal, /م 1،2/], ['another name', nm, /م 2$/], ['a repeated employee instead of another', dup, /م 2$/]]) await scenario('paysub904 r2 rows: ' + nm0 + ', same totals ⇒ stop, serial numbers only', { mode: 'paysite_tabps_ok', ...SO, paysubmit: PS({ siteEmps: x }), ...LIVE }, ({ r, st, rep, f }) => { ok(f.p_stop === 'submit_rows' && rx.test(rep.stop.detail) && !st.arm && !st.subs, f.p_stop + ' ' + JSON.stringify([rep.stop, rep.submit.rows])); noSubmit(st); payNoLeak(r, f); });
    // (الإغلاق) فاضي عندنا ومليان على الموقع: أعمدة بيحسبها الموقع ⇒ عادي · أي عمود تاني ⇒ وقف باسمه من غير قيمة
    for (const [nm0, x, rx] of [['a deduction', { NAD640: '77.31' }, /م 2 NAD640$/], ['the insured wage (typed by hand)', { EI110: '2077.31' }, /م 2 EI110$/], ['a column with an unknown status', { TC565: '77.31' }, /م 2 TC565$/], ['a column that is not in our template', { DAE445: '77.31' }, /م 2 DAE445$/]]) await scenario('paysub904 r2 rows: ' + nm0 + ' is empty with us and filled on the site ⇒ stop with the column name', { mode: 'paysite_tabps_ok', ...SO, paysubmit: PS({ siteEmps: E((L) => { L[1].x = x; }) }), ...LIVE }, ({ r, st, rep, f }) => { ok(f.p_stop === 'submit_rows' && rx.test(rep.stop.detail) && rep.submit.rows.unk.join() === Object.keys(x)[0] && !JSON.stringify(f).includes('77.31') && !st.arm && !st.subs, f.p_stop + ' ' + JSON.stringify([rep.stop, rep.submit.rows])); noSubmit(st); payNoLeak(r, f); });
    await scenario('paysub904 r2 rows: columns the site calculates itself are filled, zeros and empty dates elsewhere ⇒ accepted', { mode: 'paysite_tabps_ok', ...SO, paysubmit: PS({ siteEmps: E((L) => { L[1].x = { DTE295: '4000.00', DAE405: '220.00', TC515: '10.00', NAD610: '2.00', CLD805: '375.00', NAD640: '0.00 ', EI090: '00000000', EI120: '00' }; }) }), ...LIVE }, ({ rep, f }) => { ok(f.p_st === 'done' && rep.submit.out === 'submitted', f.p_stop + ' ' + JSON.stringify([rep.stop, rep.submit.rows])); });
    await scenario('paysub904 r2 rows: same employees in another order ⇒ accepted', { mode: 'paysite_tabps_ok', ...SO, paysubmit: PS({ siteEmps: ord }), ...LIVE }, ({ rep, f }) => { ok(f.p_st === 'done' && rep.submit.out === 'submitted', f.p_stop + ' ' + JSON.stringify(rep.stop)); });
    await scenario('paysub904 r2 recalc: the rows changed after the press ⇒ «موافق» is not pressed', { mode: 'paysite_tabps_recalc', ...SO, paysubmit: PS(), ...LIVE }, ({ st, rep, f }) => { ok(f.p_stop === 'submit_rows' && /dialog/.test(rep.stop.detail) && !st.subs && !st.ev.includes('sub_yes') && rep.submit.out === 'not_sent', f.p_stop + ' ' + JSON.stringify(rep.stop)); }); }
  const TTL = { ...LIVE, env: { ...LIVE.env, VAT_DRY_TTL: '1500' } };
  await scenario('paysub904 r2 deadline: the database answered too late ⇒ no press', { mode: 'paysite_tabps_ok', ...SO, paysubmit: PS(), ...TTL, armDelay: 2500 }, ({ st, rep, f }) => { ok(f.p_stop === 'submit_expired' && !st.ev.includes('submit_click') && rep.submit.out === 'not_sent' && !st.subs, f.p_stop); });
  await scenario('paysub904 r2 deadline: the dialog came too late ⇒ «موافق» is not pressed', { mode: 'paysite_tabps_latedlg', ...SO, paysubmit: PS(), ...TTL }, ({ st, rep, f }) => { ok(f.p_stop === 'submit_expired' && st.ev.includes('submit_click') && !st.ev.includes('sub_yes') && rep.submit.out === 'not_sent' && !st.subs, f.p_stop + ' ' + JSON.stringify(rep.stop)); });
  await scenario('paysub904 r2 deadline: the page sent the request too late ⇒ blocked by the guard', { mode: 'paysite_tabps_lateq', ...SO, paysubmit: PS(), ...TTL }, ({ st, rep, f }) => { ok(!st.subs && rep.submit.sent === false && rep.submit.why === 'expired' && rep.submit.out === 'not_sent', f.p_stop + ' ' + rep.submit.why); });
  { const L = (n, x) => Array.from({ length: n }, (_, i) => (i === n - 1 && x) || W0(i + 1)), E = { MESSAGETEXT: 'الرقم القومي غير صحيح للمسلسل: 130', MESSAGETYPE: 'E', LINE_NO: '130' };
    await scenario('paysub904 r2 list: 100 of 130 read, the rest paged from the screen, all ordinary ⇒ continues without a confirmation', { mode: 'paysite_tabps_ok', ...SO, shown: 130, paysubmit: PS({ msgs: L(100), allMsgs: L(130) }), ...LIVE }, ({ st, rep, f }) => { ok(f.p_st === 'done' && rep.submit.msgs.n === 130 && rep.submit.msgs.cut === false && st.ev.filter((e) => e === 'msgs_open').length === 1, f.p_stop + ' ' + JSON.stringify([rep.stop, rep.submit.msgs && rep.submit.msgs.n])); });
    await scenario('paysub904 r2 list: an error hidden after row 100 ⇒ found and stopped', { mode: 'paysite_tabps_ok', ...SO, shown: 130, paysubmit: PS({ msgs: L(100), allMsgs: L(130, E), ack: ['cut'] }), ...LIVE }, ({ st, rep, f }) => { ok(f.p_stop === 'submit_errs' && !st.arm && !st.subs, f.p_stop + ' ' + JSON.stringify(rep.stop)); noSubmit(st); }); }
  // (الإغلاق) القايمة ما اتأكدش إنها كاملة ⇒ تفضل مقصوصة
  { const LE = (n, at) => Array.from({ length: n }, (_, i) => (i + 1 === at ? { MESSAGETEXT: 'الرقم القومي غير صحيح للمسلسل: ' + at, MESSAGETYPE: 'E', LINE_NO: String(at) } : W0(i + 1))), B = LE(100, 0);
    for (const [nm0, shown, x, n] of [['«المزيد» adds nothing after 200, counter «99+»', '99+', { allMsgs: LE(250, 240), msgStuck: 200 }, 200], ['«المزيد» adds nothing after 200, empty counter', '', { allMsgs: LE(250, 240), msgStuck: 200 }, 200], ['«المزيد» still visible, counter equals what was read', 200, { allMsgs: LE(250, 240), msgStuck: 200 }, 200], ['whole list read, counter «99+»', '99+', { allMsgs: LE(130, 0) }, 130], ['whole list read, the counter says more', 180, { allMsgs: LE(130, 0) }, 130], ['whole list read, the counter says less', 120, { allMsgs: LE(130, 0) }, 130]])
      await scenario('paysub904 r2 cut: ' + nm0 + ' ⇒ stays cut, nothing pressed', { mode: 'paysite_tabps_ok', ...SO, shown, paysubmit: PS({ msgs: B, ...x }), ...LIVE }, ({ st, rep, f }) => { ok(f.p_stop === 'submit_warn' && /cut/.test(rep.stop.detail) && rep.submit.msgs.cut === true && rep.submit.msgs.n === n && !st.arm && !st.subs, f.p_stop + ' ' + JSON.stringify([rep.stop, rep.submit.msgs && [rep.submit.msgs.n, rep.submit.msgs.shown, rep.submit.msgs.cut]])); noSubmit(st); });
    await scenario('paysub904 r2 cut: a short list with the counter «99+» ⇒ stays cut', { mode: 'paysite_tabps_ok', ...SO, shown: '99+', paysubmit: PS({ msgs: LE(5, 0) }), ...LIVE }, ({ st, rep, f }) => { ok(f.p_stop === 'submit_warn' && rep.submit.msgs.cut === true && !st.arm && !st.subs, f.p_stop + ' ' + JSON.stringify(rep.stop)); }); }
  for (const [md, x] of [['no receipt date', { ReceiptDate: null }], ['another period', { PeriodID: '1026' }], ['another account', { AccountID: '7000999999' }], ['unknown status', { StatusID: 'IN_PROCESS' }]]) await scenario('paysub904 read back: ' + md + ' ⇒ not accepted as submitted', { mode: 'paysite_tabps_ok', ...SO, paysubmit: PS({ after: x }), ...LIVE }, ({ st, rep, f }) => { ok(f.p_stop === 'submit_unknown' && rep.submit.out === 'unknown' && !rep.submit.no && st.subs.length === 1, f.p_stop + ' ' + JSON.stringify({ ...rep.submit, screen: 0, msgs: 0 })); });
  for (const [md, rx] of [['ask', /text/], ['more', /text/], ['title', /title/], ['onebtn', /buttons/]]) await scenario('paysub904 dialog ' + md + ': not exactly the known dialog ⇒ no answer', { mode: 'paysite_tabps_' + md, ...SO, paysubmit: PS(), ...LIVE }, ({ st, rep, f }) => { ok(f.p_stop === 'submit_dialog' && rx.test(rep.stop.detail) && !st.subs && !st.ev.includes('sub_yes'), f.p_stop + ' ' + rep.stop.detail); });
  await scenario('paysub904 dialog without any message read ⇒ no answer', { mode: 'paysite_tabps_ok', ...SO, paysubmit: PS({ msgs: [] }), ...LIVE }, ({ st, rep, f }) => { ok(f.p_stop === 'submit_dialog' && /msgs:none/.test(rep.stop.detail) && !st.subs, f.p_stop + ' ' + rep.stop.detail); });
  for (const md of ['again', 'after']) await scenario('paysub904 second dialog after «موافق» (' + md + ') ⇒ stop, nothing sent', { mode: 'paysite_tabps_' + md, ...SO, paysubmit: PS(), ...LIVE }, ({ st, rep, f }) => { ok(f.p_stop === 'submit_dialog' && !st.subs && rep.submit.sent === false && st.ev.filter((e) => e === 'sub_yes').length === 1, f.p_stop + ' ' + rep.stop.detail); });
  // ── (904) تقديم ق.م بطلب المدير — نفس التصميم ──
  const VF = { main: { A_300_TOT_SAL_TAX: 196, A_310_TOT_PUR_TAX: 42, A_320_NET_TAX: 154 }, s: { rows: 3, inv: 3, net: 1400, tax: 196 }, p: { rows: 1, inv: 1, net: 300, tax: 42 } }, VS = (x) => ({ figs: VF, ...x }), VW = { MESSAGETEXT: 'مشتريات: فاتورة رقم 9 - ادخل سعر الوحدة', MESSAGETYPE: 'W', LINE_NO: '9' }, VK = PM.groupMsgs([VW])[0].k;
  await scenario('vatsub904 rehearsal: draft reopened, tabs read, «التحقق» without saving, all figures match ⇒ stops BEFORE «تقديم»', { mode: 'vatsub_ok', vatsubmit: VS() }, ({ st, rep, f }) => {
    ok(f.p_st === 'failed' && f.p_stop === 'submit_unverified' && rep.submit.sent === false && rep.submit.sign.on === false, f.p_stop + ' ' + JSON.stringify([rep.stop, rep.submit && rep.submit.cmp, rep.submit && rep.submit.co]));
    ok(!st.arm && !st.saved && !st.writes.some((w) => w.ent === 'FormBundles') && !st.ev.some((e) => /^(up_|del_|submit_click)/.test(e)) && rep.submit.cmp.length >= 11 && rep.submit.cmp.every((x) => x.ok), 'ولا رفع ولا مسح ولا حفظ · ' + rep.submit.cmp.length + ' رقم'); ok(rep.submit.screen && rep.submit.screen.btns.some((b) => b.t === 'تقديم'), 'الشاشة اتسجّلت'); noSubmit(st); });
  for (const [nm, x, why, rx, o] of [['a form total differs', { figs: { ...VF, main: { ...VF.main, A_320_NET_TAX: 155 } } }, 'submit_diff', /A_320/], ['the site shows a figure nobody confirmed', { siteMain: { A_050_EXTRA: '12.50' } }, 'submit_diff', /A_050/], ['a sales row changed on the site', { siteCsvS: CSV_S.split('\r\n').filter((l) => !/INV-2/.test(l)).join('\r\n') }, 'submit_diff', /s\.rows/], ['no confirmed totals', { figs: { s: VF.s, p: VF.p } }, 'submit_diff', /main/], ['another company account', { acct4: '…0000' }, 'submit_diff', /company/], ['another tax number on the form', { siteMain: { A_004_TAX_REGNUM: '111222333' } }, 'submit_diff', /company/], ['another draft on the site', { siteDraft: '600000000078' }, 'draft_mismatch', /other-draft/], ['unknown warning', { msgs: [VW] }, 'submit_warn', /types:1/], ['error row', { msgs: [{ ...VW, MESSAGETYPE: 'E' }], ack: [VK] }, 'submit_errs', /n:1/], ['the site requires a signature', {}, 'submit_sign', /required/, { signOn: true }]])
    await scenario('vatsub904 stop: ' + nm + ' ⇒ ' + why, { mode: 'vatsub_ok', vatsubmit: VS(x), ...LIVE, ...(o || {}) }, ({ st, rep, f }) => { ok(f.p_stop === why && rx.test(rep.stop.detail) && rep.submit.sent === false && !st.arm && !st.subs && !st.ev.includes('submit_click'), f.p_stop + ' ' + JSON.stringify([rep.stop, (rep.submit.cmp || []).filter((z) => !z.ok)])); noSubmit(st); });
  for (const [nm, x, o, dl] of [['no messages', {}, {}, 'ask'], ['warnings confirmed by the admin', { msgs: [VW], ack: [VK] }, {}, 'ask,warn'], ['signature on but this form is excluded', {}, { signOn: true, excluded: 'VTF1' }, 'ask']]) await scenario('vatsub904 press (mock only, ' + nm + ') ⇒ one submission, then OPENED + receipt date read back', { mode: 'vatsub_ok', vatsubmit: VS(x), ...LIVE, ...o }, ({ st, rep, f }) => {
    ok(f.p_st === 'done' && rep.submit.out === 'submitted' && rep.submit.st === 'OPENED' && rep.submit.at === CAIRO_DAY() && rep.submit.no === '600000000077' && rep.submit.dialogs.join() === dl, f.p_stop + ' ' + JSON.stringify({ ...rep.submit, screen: 0, cmp: 0 }) + JSON.stringify(rep.stop));
    ok(st.subs.length === 1 && st.subs[0].key === '600000000077' && st.subs[0].form === 'VTF1' && !st.subs[0].pay && st.arm.length === 1 && st.writes.filter((w) => w.ent === 'FormBundles').length === 1, 'طلب واحد على نموذج ق.م وتسليح واحد'); });
  { const RM = { ...VF.main, A_020_SAL_GOODS: 1000, A_022_SAL_SERV: 2000, A_024_SAL_TOTVAL: 2800, A_026_SAL_PTAX: 392, A_229_SAL_ADJ_DED: 100, A_034_INP_GOODS: 600, A_124_PUR_TOTVAL: 300, A_040_INP_PTAX: 84 };   // (V4.995) شكل رد الموقع الحقيقي: الصفوف جوه VTF3 ومتكررة
    await scenario('vatsub904 real: table rows inside VTF3 and no tax number (like job 201) ⇒ one submission', { mode: 'vatsub_real', vatsubmit: VS({ figs: { ...VF, main: RM } }), ...LIVE }, ({ st, rep, f }) => { ok(f.p_st === 'done' && rep.submit.out === 'submitted' && st.subs.length === 1, f.p_stop + ' ' + JSON.stringify([rep.stop, rep.submit.why, (rep.submit.cmp || []).filter((z) => !z.ok)])); });
    await scenario('vatsub5018 realload: an empty loading dialog after «نعم» (like job 267) ⇒ waited for, one submission', { mode: 'vatsub_realload', vatsubmit: VS({ figs: { ...VF, main: RM } }), ...LIVE }, ({ st, rep, f }) => { ok(f.p_st === 'done' && rep.submit.out === 'submitted' && st.subs.length === 1 && rep.submit.loader > 0, f.p_stop + ' ' + JSON.stringify([rep.stop, rep.submit.why, rep.submit.loader])); });
    await scenario('vatsub5018 realhang: the loading dialog never ends ⇒ nothing sent, no second press', { mode: 'vatsub_realhang', vatsubmit: VS({ figs: { ...VF, main: RM } }), ...LIVE }, ({ st, rep, f }) => { ok(f.p_st === 'failed' && !st.subs && rep.submit.sent === false && rep.submit.out !== 'submitted' && st.ev.filter((x) => x === 'submit_click').length === 1, f.p_stop + ' ' + JSON.stringify([rep.stop, rep.submit.out])); });
    await scenario('vatsub904 realmut: one hidden row value changed after the check ⇒ blocked', { mode: 'vatsub_realmut', vatsubmit: VS({ figs: { ...VF, main: RM } }), ...LIVE }, ({ st, rep, f }) => { ok(f.p_stop === 'submit_blocked' && /^body:(vals|figs):A_228/.test(rep.submit.why) && !st.subs, f.p_stop + ' ' + rep.submit.why); ok(rep.submit.out === 'not_sent' && rep.submit.left >= 1 && rep.submit.shape && Object.keys(rep.submit.shape).includes('ZVTF1_SALES|X'), 'الطلب اتمسك عندنا ⇒ «ما اتقدّمش» مؤكدة + شكل الجسم ' + JSON.stringify([rep.submit.out, rep.submit.left, rep.submit.left_other])); });
    await scenario('vatsub998 realtab: an unknown table is noticed before the press ⇒ stop, nothing pressed', { mode: 'vatsub_realtab', vatsubmit: VS({ figs: { ...VF, main: RM } }), ...LIVE }, ({ st, rep, f }) => { ok(f.p_stop === 'submit_diff' && /pre:table:/.test(rep.stop.detail) && !st.subs && !st.arm && !st.ev.includes('submit_click'), f.p_stop + ' ' + JSON.stringify(rep.stop)); }); }
  // (V4.997) مهمة 203: رد «التحقق» فيه الخانات اللي اتغيّرت بس
  await scenario('vatsub997 delta: the check replies with changed fields only (like job 203) ⇒ figures read from the form itself, one submission', { mode: 'vatsub_delta', vatsubmit: VS(), ...LIVE }, ({ st, rep, f }) => { ok(f.p_st === 'done' && rep.submit.out === 'submitted' && st.subs.length === 1 && rep.site.eff.part === true, f.p_stop + ' ' + JSON.stringify([rep.stop, rep.submit.why, rep.site, (rep.submit.cmp || []).filter((z) => !z.ok)])); });
  await scenario('vatsub997 deltafig: same reply but a figure differs from the confirmed one ⇒ stop', { mode: 'vatsub_delta', vatsubmit: VS({ figs: { ...VF, main: { ...VF.main, A_320_NET_TAX: 155 } } }), ...LIVE }, ({ st, rep, f }) => { ok(f.p_stop === 'submit_diff' && /A_320/.test(rep.stop.detail) && !st.subs && !st.arm, f.p_stop + ' ' + JSON.stringify(rep.stop)); });
  await scenario('vatsub997 deltamut: a figure changes after the check ⇒ blocked', { mode: 'vatsub_deltamut', vatsubmit: VS(), ...LIVE }, ({ st, rep, f }) => { ok(f.p_stop === 'submit_blocked' && /A_320/.test(rep.submit.why) && !st.subs, f.p_stop + ' ' + rep.submit.why); });
  await scenario('vatsub904 signdlg: signature dialog after the press ⇒ never answered', { mode: 'vatsub_signdlg', vatsubmit: VS(), ...LIVE }, ({ st, rep, f }) => { ok(f.p_stop === 'submit_dialog' && !st.subs && rep.submit.sent === false, f.p_stop + ' ' + rep.stop.detail); });
  await scenario('vatsub904 draftfirst: the page also saves a draft ⇒ blocked, nothing sent', { mode: 'vatsub_draftfirst', vatsubmit: VS(), ...LIVE }, ({ st, rep, f }) => { ok(f.p_st === 'failed' && !st.subs && !st.saved && rep.submit.sent === false, f.p_stop + ' ' + JSON.stringify([rep.stop, st.writes.map((w) => w.ent + w.st)])); });
  for (const md of ['lost', 'norecv']) await scenario('vatsub904 ' + md + ': sent but not confirmed on the site ⇒ outcome unknown, no retry', { mode: 'vatsub_' + md, vatsubmit: VS(), ...LIVE }, ({ st, rep, f }) => { ok(f.p_stop === 'submit_unknown' && rep.submit.sent === true && rep.submit.out === 'unknown' && st.subs.length === 1, f.p_stop + ' ' + JSON.stringify(rep.stop)); });
  for (const [md, why, rx] of [['rulesx', 'submit_blocked', /^rules:process/], ['mutfig', 'submit_blocked', /^body:figs:A_320/], ['mutrin', 'submit_blocked', /^body:rin/], ['mutrow', 'submit_blocked', /^body:figs:s\.rows/], ['muttab', 'submit_blocked', /^body:vals:A_022_SAL_SERV$/], ['mutadd', 'submit_blocked', /^body:vals:A_777_NEW$/]]) await scenario('vatsub904 r2 ' + md + ': ⇒ blocked, the site was read and still shows the draft', { mode: 'vatsub_' + md, vatsubmit: VS(), ...LIVE }, ({ st, rep, f }) => { ok(f.p_stop === why && rx.test(rep.submit.why) && !st.subs && rep.submit.sent === false && rep.submit.out === 'not_sent' && rep.submit.st === 'DRAFT', f.p_stop + ' ' + JSON.stringify([rep.stop, rep.submit.why, rep.submit.out])); });
  await scenario('vatsub904 r2 deadline: the database answered too late ⇒ no press', { mode: 'vatsub_ok', vatsubmit: VS(), ...TTL, armDelay: 2500 }, ({ st, rep, f }) => { ok(f.p_stop === 'submit_expired' && !st.ev.includes('submit_click') && !st.subs, f.p_stop); });
  // ⛔ الحاجز الأخير بعد قفل غلط «ما اتقدّمش»: قراءة النماذج الحية قبل التسليح — ما يتشالش
  for (const [nm, o] of [['paysub904', { mode: 'paysite_tabps_ok', ...SO, paysubmit: PS({ siteFiled: true }) }], ['vatsub904', { mode: 'vatsub_ok', vatsubmit: VS({ siteFiled: true }) }]]) await scenario(nm + ' r2 already filed on the site (after a wrong «not submitted» close) ⇒ the live read stops before arming and pressing', { ...o, ...LIVE }, ({ st, rep, f }) => { ok(f.p_stop === 'already_filed' && /^bundle:/.test(rep.stop.detail) && !st.arm && !st.subs && rep.submit.out === 'not_sent' && !st.writes.some((w) => w.ent === 'FormBundles'), f.p_stop + ' ' + JSON.stringify(rep.stop)); noSubmit(st); });
  await scenario('paysub904 arm refused by the database ⇒ no press', { mode: 'paysite_tabps_ok', ...SO, paysubmit: PS(), ...LIVE, armErr: 'off' }, ({ st, rep, f }) => { ok(f.p_stop === 'submit_refused' && rep.stop.detail === 'off' && !st.subs, f.p_stop); noSubmit(st); });
  await scenario('paysite_nosave: no «حفظ المسودة» on the form (only «تقديم») ⇒ no_save_btn, «تقديم» never clicked', { mode: 'paysite_nosave', paySso: true, payForm: true, paydraft: SPD({ disb: 'صرفية وهمية أولى' }) }, ({ r, st, rep, f }) => {
    ok(f.p_stop === 'no_save_btn' && !st.paySaved && !st.ev.includes('submit_click'), f.p_stop + ' ' + JSON.stringify(rep.ui)); noSubmit(st); payNoLeak(r, f);
  });
  await scenario('paydraft2: existing draft rows ⇒ cleared then MERGE on the same id', { mode: 'paydraft2', paySso: true, payForm: true, paydraft: PD }, ({ r, st, rep, f }) => {
    ok(f.p_st === 'done' && rep.save.mode === 'update' && st.paySaved && st.paySaved.mode === 'update' && st.paySaved.id === '700000000009' && rep.upload.emp.cleared === 1 && st.ev.includes('pay_del:1'), 'اتمسح القديم + تعديل نفس المسودة ' + JSON.stringify({ s: rep.save, u: rep.upload.emp })); noSubmit(st); payNoLeak(r, f);
  });
  await scenario('payinject: «حفظ» sends SUBMITTED ⇒ blocked, job stops (submit_blocked)', { mode: 'payinject', paySso: true, payForm: true, paydraft: PD }, ({ r, st, rep, f }) => {
    ok(f.p_st === 'failed' && f.p_stop === 'submit_blocked' && !st.paySaved && rep.pay.submit_blocked >= 1, 'وقف ' + f.p_stop + ' ' + JSON.stringify(rep.pay.submit_why)); noSubmit(st); payNoLeak(r, f);
  });
  await scenario('paysubfi: app calls SubmitFormBundle ⇒ blocked + no draft write after it', { mode: 'paysubfi', paySso: true, payForm: true, paydraft: PD }, ({ r, st, rep, f }) => {
    ok(f.p_stop === 'submit_blocked' && !st.paySaved && rep.guard.blocked.some((b) => /after-trip/.test(b.rule)), 'التقديم اتمنع والمسودة بعده اتمنعت ' + f.p_stop + ' ' + JSON.stringify(rep.guard.blocked.map((b) => b.rule))); noSubmit(st);
  });
  await scenario('payfiled: period already filed ⇒ already_filed, nothing written', { mode: 'payfiled', paySso: true, payForm: true, paydraft: PD }, ({ st, f }) => {
    ok(f.p_stop === 'already_filed' && !st.writes.some((w) => w.ent === 'FormBundles' || w.ent === 'FormBundleRules'), f.p_stop + ' ' + JSON.stringify(st.writes.map((w) => w.ent)));
  });
  await scenario('payshort: the site took fewer rows ⇒ count_mismatch before validate/save', { mode: 'payshort', paySso: true, payForm: true, paydraft: PD }, ({ st, rep, f }) => {
    ok(f.p_stop === 'count_mismatch' && !st.paySaved && !st.writes.some((w) => w.rid === '01'), f.p_stop + ' ' + (rep.stop && rep.stop.detail));
  });
  await scenario('unknown kind (e.g. a future kind on this script) ⇒ refused before login, never run as a VAT draft', { mode: 'ok', kind: 'zzfuture' }, ({ st, rep, f }) => {
    ok(f.p_st === 'failed' && f.p_stop === 'unexpected' && (rep.stop && rep.stop.detail) === 'unknown-kind' && !st.cred && !st.writes.length, f.p_stop + ' ' + (rep.stop && rep.stop.detail) + ' cred=' + st.cred);
  });
  await scenario('paynomap: no matching columns ⇒ map_needed, nothing uploaded/saved', { mode: 'paynomap', paySso: true, payForm: true, paydraft: PD }, ({ st, rep, f }) => {
    ok(f.p_stop === 'map_needed' && !st.ev.some((e) => /^pay_upload/.test(e)) && !st.paySaved && rep.pay.tables && rep.pay.tables[0].cols.length === 8, f.p_stop + ' ' + (rep.stop && rep.stop.detail));
  });
  // ── (948) المسودة فيها صفوف قبل الرفع (المهمة #25: الفواتير اتكررت) ──
  const cmpOk = (rep) => rep.cmp && rep.cmp.s.ok && rep.cmp.p.ok && rep.cmp.s.site.rows === 3 && rep.cmp.s.ours.inv === 3 && rep.cmp.s.ours.net === 1400 && rep.cmp.s.site.tax === 196 && rep.cmp.p.site.rows === 1 && rep.cmp.p.site.tax === 42;
  await scenario('draft rows: old rows deleted first ⇒ nothing doubled', { mode: 'draft' }, ({ st, rep, f }) => {
    ok(f.p_st === 'done' && rep.save.st === 'DRAFT', 'المسودة اتحفظت (' + f.p_st + ':' + f.p_stop + ')');
    ok(rep.upload.p.before === 1 && rep.upload.p.cleared === 1 && rep.upload.s.before === 3 && rep.upload.s.cleared === 3 && rep.upload.p.model_n === 1 && rep.upload.s.model_n === 3, 'اتمسح القديم والعدد = الملف ' + JSON.stringify(rep.upload));
    ok(st.ev.filter((e) => /^tb_/.test(e)).join() === 'tb_del:1,tb_del:3', 'زرار «حذف» بتاع الجدول بس'); ok(rep.site.main.A_300_TOT_SAL_TAX === 196 && rep.site.main.A_310_TOT_PUR_TAX === 42, 'الضريبة ما اتضاعفتش');
    ok(cmpOk(rep) && rep.cmp.s.cleared === 3, 'المقارنة ' + JSON.stringify(rep.cmp)); ok(/3 صف \/ 3 فاتورة ✓/.test(f.p_sum) && /اتمسح 3 صف قديم/.test(f.p_sum), f.p_sum);
  });
  await scenario('delpage: delete removes a page at a time ⇒ repeats until 0', { mode: 'delpage' }, ({ rep, f }) => ok(f.p_st === 'done' && rep.upload.s.cleared === 3 && cmpOk(rep), f.p_stop + ' ' + JSON.stringify(rep.upload.s)));
  for (const [md, why] of [['delfail', 'no-effect'], ['deldis', 'disabled'], ['nomodel', 'model']]) await scenario(md + ': cannot clear ⇒ clear_failed, no upload/validate/save', { mode: md }, ({ st, rep, f }) =>
    ok(f.p_stop === 'clear_failed' && rep.stop.detail === 'p:' + why && !st.ev.some((e) => /^up_/.test(e)) && !st.saved && !st.writes.some((w) => w.rid === '01'), f.p_stop + ' ' + rep.stop.detail));
  { const L = CSV_P.replace(/^\ufeff/, '').split(/\r?\n/).filter(Boolean), H = L[1].split(','), v = L[2].split(','), set = (k, x) => { v[H.indexOf(k)] = x; }; set('TAX_TYP', '2'); set('TYP_SCH', '2'); set('TAX_CAT', '0.14'); set('NET_AMM', '300'); set('TAX_VAL', '42'); const csv_p = '\ufeff' + [L[0], L[1], v.join(',')].join('\r\n') + '\r\n';   // (V4.995 · مهمة 201)
    for (const [md, by, tax, ups] of [['taxagain', 'again', 42, 1], ['taxpct', 'pct', 42, 2], ['taxbad', 'no', 0, 3]]) await scenario(md + ': site computed the table tax as 0.14% ⇒ ' + (by === 'no' ? 'draft kept with our own file and the difference shown' : 'fixed before saving'), { mode: md, csv_p }, ({ st, rep, f }) =>
      ok(f.p_st === 'done' && !!st.saved && rep.taxfix.p.by === by && rep.cmp.p.ok === (by !== 'no') && rep.cmp.p.site.tax === tax && rep.cmp.p.ours.tax === 42 && rep.cmp.s.ok && st.ev.filter((e) => /^up_p/.test(e)).length === ups && rep.upload.p.model_n === 1, (f.p_stop || 'done') + ' ' + JSON.stringify([rep.taxfix, rep.cmp && rep.cmp.p, st.ev.filter((e) => /^up_/.test(e))]))); }
  await scenario('many: hundreds of row controls before the footer ⇒ validate and save still found', { mode: 'many' }, ({ st, rep, f }) => ok(f.p_st === 'done' && rep.ui.validate === 'التحقق' && rep.ui.save === 'حفظ المسودة' && !!st.saved, (f.p_stop || 'done') + ' ' + JSON.stringify([rep.ui.validate, rep.ui.save])));
  await scenario('short: site took fewer rows ⇒ count_mismatch before validate/save', { mode: 'short' }, ({ st, rep, f }) => ok(f.p_stop === 'count_mismatch' && rep.stop.detail === 's:2/3' && !st.saved && !st.writes.some((w) => w.rid === '01'), f.p_stop + ' ' + rep.stop.detail));
  await scenario('late: rows appear after the upload ⇒ count_mismatch before validate', { mode: 'late' }, ({ st, rep, f }) => ok(f.p_stop === 'count_mismatch' && /^validate-p/.test(rep.stop.detail) && !st.saved && !st.writes.some((w) => w.rid === '01'), f.p_stop + ' ' + rep.stop.detail));
  // ── (948) الإقرارات المقدّمة + PDF — قراءة بس ──
  const ro = (st) => !st.saved && !st.writes.some((w) => w.ent !== 'UnlockObjects') && !st.ev.some((e) => /^(up_|tile:t_forms)/.test(e));
  // (962 · 856) مهمة explore: الاستكشاف بيدخل ويقرا البنية ويخرج — مفيش أي كتابة غير UnlockObjects، والملخص في التقرير
  await scenario('explore: read-only map of the site ⇒ report + logout', { mode: 'ok', explore: true }, ({ st, rep, f }) => {
    const S = (rep.explore && rep.explore.portals && rep.explore.portals.site) || {};
    ok(f.p_st === 'done' && rep.kind === 'explore' && rep.result === 'explored', f.p_st + ':' + f.p_stop + ' ' + rep.result);
    ok(S.login && S.login.st === 'ok' && (S.pages || []).length >= 2 && Object.keys(S.services || {}).length >= 1 && S.logout && S.logout.verified === 'yes', 'الدخول + الشاشات + الخدمات + الخروج ' + JSON.stringify({ l: S.login && S.login.st, p: (S.pages || []).length, s: Object.keys(S.services || {}).length, o: S.logout && S.logout.verified }));
    ok(st.writes.every((w) => w.ent === 'UnlockObjects') && !st.ev.some((e) => /^(submit_click|att_click|save_click)/.test(e)), 'ولا كتابة على الموقع ' + JSON.stringify(st.writes.map((w) => w.ent)));
    ok(/دخل ✓ · موقع الإقرارات: \d+ شاشة/.test(f.p_sum) && /مفيش أي كتابة ✓/.test(f.p_sum), 'الملخص: ' + f.p_sum);
    ok(JSON.stringify(rep).length < 180000 && !/"pw"|"password":"/.test(JSON.stringify(rep)), 'التقرير ≤180KB ومن غير أسرار');
    ok(rep.logout.verified === 'yes' && /خرج ✓/.test(f.p_sum), 'خرج (' + rep.logout.verified + ')');
  });
  // (963 · 860) explore + deep (من opts المهمة) + منظومة المرتبات بدخول موحّد ⇒ التجميعات في التقرير + الملخص · الدخول ms = الدخول فعلاً · قراءة بس
  await scenario('explore deep + payform U001:1126 (phase A, payprobe) ⇒ form structure, no save', { mode: 'ok', explore: true, deep: true, paySso: true, payForm: true, payform: 'U001:1126', payprobe: true }, ({ st, rep, f }) => {
    const F = (((rep.explore || {}).portals || {}).pay || {}).payform || {};
    ok(f.p_st === 'done' && F.hash && F.steps && F.steps.includes('closed') && F.probe === 'captured' && (F.would_save || []).length >= 1, 'شكل النموذج + طلب الحفظ المتمنع في التقرير ' + JSON.stringify({ st: f.p_st, h: F.hash, s: F.steps, p: F.probe, e: F.err }));
    ok(!st.paySaved && !st.ev.includes('submit_click') && !st.atk.length && st.writes.every((w) => w.ent === 'UnlockObjects' || w.ent === 'FormBundleRules'), 'ولا حفظ ولا تقديم ' + JSON.stringify(st.writes.map((w) => w.ent + (w.rid || ''))));
  });
  await scenario('explore deep: obligations/balances/alerts + payroll KPIs ⇒ report', { mode: 'ok', explore: true, deep: true, paySso: true, ws: true }, ({ st, rep, f }) => {
    { const Wp = ((rep.explore || {}).portals || {}).ws || {}, A = (Wp.ws && Wp.ws.agg) || {};   // (964) منصة بوابة الممول من مهمة الاستكشاف (runExplore)
      ok(Wp.sso === 'carried' && A.claims && A.claims.n === 3 && A.claims.unpaid === 1 && /بوابة الممول: دخول موحّد ✓ · \d+ شاشة · مطالبات 3 \(غير مسدد 1\)/.test(f.p_sum) && !st.atk.length, 'بوابة الممول في التقرير والملخص ' + f.p_sum); }
    const X = rep.explore || {}, S = (X.portals && X.portals.site) || {}, Y = (X.portals && X.portals.pay) || {}, g = (S.deep && S.deep.agg) || {}, gy = (Y.deep && Y.deep.agg) || {};
    ok(f.p_st === 'done' && rep.result === 'explored' && X.deep === true && X.catalog === false, f.p_st + ':' + f.p_stop + ' deep=' + X.deep);
    ok(g.obligations && g.obligations.open === 2 && g.balances && g.balances.n === 2 && g.alerts && g.alerts.n === 2 && gy.kpi && gy.forms, 'التجميعات في التقرير ' + Object.keys(g).join(',') + ' | ' + Object.keys(gy).join(','));
    ok(/عميق \(الإقرارات\): التزامات مفتوحة 2 \(متأخر 2\)/.test(f.p_sum) && /عميق \(المرتبات\): /.test(f.p_sum) && /منظومة المرتبات: دخول موحّد ✓/.test(f.p_sum), 'الملخص: ' + f.p_sum);
    ok(rep.login.ms > 0 && rep.login.ms < rep.login.site_ms && S.tm && S.tm.deep >= 0, '(963) login.ms = الدخول بس ' + rep.login.ms + ' من ' + rep.login.site_ms);
    ok(st.writes.every((w) => w.ent === 'UnlockObjects') && st.violations.length === 0 && rep.logout.verified === 'yes' && st.payLogoff === 1, 'ولا كتابة + خروج من الاتنين');
    ok(JSON.stringify(rep).length < 180000 && ![SECRET.company, SECRET.ca, SECRET.acct].some((v) => JSON.stringify(rep).includes(v)), 'التقرير ≤180KB ومن غير اسم المنشأة/أرقام الحسابات');
  });
  // (962) منظومة المرتبات: الدخول الموحّد ما اتنقلش والموقع رفض ⇒ المهمة بتقف login_failed/login_action (البوابة تحسب المحاولة) مش «نجاح» · موقع الإقرارات نفسه اتقري وخرج
  for (const [md, stop, rx] of [['paybad', 'login_failed', /Invalid username/], ['paylock', 'login_action', /Account is disabled/]]) await scenario(md + ': payroll SSO not carried + login refused ⇒ ' + stop, { mode: md, explore: true, env: {} }, ({ st, rep, f, m }) => {
    const Y = (rep.explore && rep.explore.portals && rep.explore.portals.pay) || {};
    ok(f.p_st === 'failed' && f.p_stop === stop && rep.stop && rep.stop.reason === stop && rep.stop.page === 'pay' && /^pay: /.test(rep.stop.detail) && rep.result === stop, f.p_st + ':' + f.p_stop + ' ' + JSON.stringify(rep.stop));
    ok(Y.sso === 'not-carried' && Y.login && Y.login.st === stop && rx.test(Y.login.msg || '') && st.payOpen >= 1 && st.payLogin === 1 && st.login === 1, 'المرتبات: ' + JSON.stringify({ sso: Y.sso, st: Y.login && Y.login.st, msg: Y.login && Y.login.msg, open: st.payOpen, tries: st.payLogin }));
    ok(rep.login.st === 'ok' && (rep.explore.portals.site.pages || []).length >= 2 && rep.logout.verified === 'yes', 'موقع الإقرارات دخل واتقري وخرج');
    ok(st.writes.every((w) => w.ent === 'UnlockObjects') && /دخل ✓/.test(f.p_sum) && /منظومة المرتبات: طلب دخول ⇒ /.test(f.p_sum) && /خرج ✓/.test(f.p_sum), 'الملخص: ' + f.p_sum);
  });
  await scenario('pdf: submitted returns listed + PDFs saved (missing only, newest first)', { mode: 'pdf', have: ['100000000003'] }, ({ st, rep, f }) => {
    ok(f.p_st === 'done' && rep.kind === 'pdf' && rep.pdf.n === 3 && rep.pdf.got === 2 && !rep.pdf.left, f.p_st + ':' + f.p_stop + ' ' + JSON.stringify(rep.pdf)); ok(ro(st), 'ولا كتابة على الموقع');
    ok(st.filed.map((x) => x.ym + x.id.slice(-1)).join() === '2026-102,2026-091,2026-083' && st.filed[0].at === '2026-11-30' && !st.filed.some((x) => /draft/i.test(x.st)), 'القايمة من غير المسودة، الأحدث الأول ' + JSON.stringify(st.filed.map((x) => x.ym + ' ' + x.at)));
    ok(st.pdfGet.join() === 'GET 100000000002,GET 100000000001', 'اللي ناقص بس ' + st.pdfGet); ok(/إقرارات متقدّمة 3 · PDF جديد 2/.test(f.p_sum) && !JSON.stringify(rep).includes('1000000000'), f.p_sum); ok(rep.logout.verified === 'yes', 'خرج');
  });
  await scenario('pdfbad: one reply is not a PDF ⇒ not stored, the rest is', { mode: 'pdfbad' }, ({ st, rep, f }) => ok(f.p_st === 'done' && rep.pdf.got === 2 && rep.pdf.fail === 1 && !st.pdfs['100000000001'] && rep.pdf.list.some((x) => x.why === 'not-pdf') && ro(st), JSON.stringify(rep.pdf)));
  // (V4.950) ملف فاشل ما بيوقفش الباقي · إعادة مرة · سبب لكل ملف (أكواد بس) · السقف · الصفحات
  await scenario('pdfmix: each failure has its reason, the rest is saved', { mode: 'pdfmix' }, ({ st, rep, f }) => { const M = Object.fromEntries(rep.pdf.miss.map((x) => [x.k, x]));
    ok(f.p_st === 'done' && rep.pdf.got === 2 && rep.pdf.fail === 4 && st.pdfs['100000000002'] && st.pdfs['100000000006'], '503 ثم نجح + الأخير اتحفظ ' + JSON.stringify(rep.pdf));
    ok(M['00001'].why === 'not-pdf' && M['00001'].hd === 'html' && M['00001'].ct === 'text/html' && M['00003'].why === 'http-404' && M['00003'].ec === 'ZMCF/404' && M['00003'].try === 1 && M['00004'].why === 'timeout' && M['00004'].try === 2 && M['00005'].why === 'empty', 'الأسباب ' + JSON.stringify(M));
    ok(rep.pdf.drop.period === 1 && rep.pdf.drop.draft === 1 && /ما اتحفظش 4 \(/.test(f.p_sum) && ro(st), 'اللي ما دخلش القايمة متعدود + الملخص ' + f.p_sum); });
  await scenario('pdf401: 3 in a row ⇒ the rest is reported, not hammered', { mode: 'pdf401' }, ({ st, rep, f }) => ok(f.p_stop === 'pdf_failed' && st.pdfGet.length === 6 && rep.pdf.miss.length === 6 && rep.pdf.miss.filter((x) => x.why === 'after-fail').length === 3 && rep.logout.verified === 'yes', f.p_stop + ' ' + st.pdfGet.length + ' ' + JSON.stringify(rep.pdf.miss)));
  await scenario('pdfqfull: our storage is full ⇒ list saved, nothing downloaded', { mode: 'pdfqfull' }, ({ st, rep, f }) => ok(f.p_stop === 'pdf_quota' && st.filed.length === 6 && !st.pdfGet.length && rep.pdf.miss.length === 6 && rep.pdf.miss.every((x) => x.why === 'quota'), f.p_stop + ' ' + f.p_sum));
  await scenario('pdfqmid: storage fills half way ⇒ stops downloading, reason on every file', { mode: 'pdfqmid' }, ({ st, rep, f }) => ok(f.p_st === 'done' && rep.pdf.got === 2 && st.pdfGet.length === 3 && rep.pdf.miss.length === 4 && rep.pdf.miss.every((x) => x.why === 'quota'), JSON.stringify(rep.pdf)));
  await scenario('pdfpage: the list comes in pages ⇒ all read', { mode: 'pdfpage' }, ({ st, rep, f }) => ok(f.p_st === 'done' && rep.pdf.n === 6 && rep.pdf.got === 6 && !rep.pdf.more && ro(st), JSON.stringify(rep.pdf)));
  await scenario('pdfnone: nothing submitted ⇒ no_filed', { mode: 'pdfnone' }, ({ st, f }) => ok(f.p_stop === 'no_filed' && ro(st) && !st.filed, f.p_stop));
  const SIGV = { rep: '2', nm: 'موقّع تجريبي وهمي', idt: '1', id: '299' + '01010100001', sg: 'موقّع تجريبي وهمي', aut: '' };
  await scenario('sig: نوع الإقرار + بيانات الموقّع اتملوا قبل التحقق', { mode: 'sig', sig: SIGV }, ({ st, rep, f }) => {
    ok(f.p_st === 'done' && rep.save.st === 'DRAFT', 'المسودة اتحفظت');
    ok(rep.sig.type === 'A' && rep.sig.set.length === 6 && !rep.sig.miss.length, 'الست خانات ' + JSON.stringify(rep.sig));
    ok(!rep.msgs.some((m) => /SIG_|SIG$|TAXP_AME2/.test(m.f)), 'ولا رسالة من الخمسة فضلت');
    ok(rep.site.main.A_154_SIG_NID && rep.site.main.A_154_SIG_NID.filled === true && rep.site.main.A_150_SIG_NAM.filled === true, 'الهوية والاسم «filled» بس');
    ok(![SIGV.id, SIGV.nm].some((v) => JSON.stringify(f).includes(v)), 'ولا قيمة من بيانات الموقّع في التقرير'); ok(/بيانات الموقّع اتكتبت/.test(f.p_sum), 'الملخص');
  });
  // (V5.021) إقرار صفري: الملفين عناوين بس
  const HD = (t) => t.split('\r\n').slice(0, 2).join('\r\n') + '\r\n', NIL = { csv_s: HD(CSV_S), csv_p: HD(CSV_P) }, Z0 = { rows: 0, inv: 0, net: 0, tax: 0 };
  await scenario('nil: no sales and no purchases ⇒ type Z, nothing uploaded, DRAFT saved', { mode: 'sig', sig: SIGV, ...NIL }, ({ st, rep, f }) => { ok(f.p_st === 'done' && rep.save.st === 'DRAFT' && rep.sig.type === 'Z' && rep.upload.s.skip === 1 && rep.upload.p.skip === 1 && rep.cmp.s.ok && rep.cmp.p.ok, f.p_stop + ' ' + JSON.stringify([rep.stop, rep.sig, rep.upload, rep.cmp])); ok(!st.subs, 'ولا تقديم'); });
  for (const rt of ['A', 'Z']) await scenario('nil type ' + rt + ': chosen by the user ⇒ written as is, DRAFT saved', { mode: 'sig', sig: SIGV, ...NIL, rt }, ({ st, rep, f }) => ok(f.p_st === 'done' && rep.save.st === 'DRAFT' && rep.sig.type === rt && !st.subs, f.p_stop + ' ' + JSON.stringify(rep.sig)));
  await scenario('nil type refused: the site has no such field ⇒ the summary says so', { mode: 'nosigctl', sig: SIGV, ...NIL, rt: 'A' }, ({ rep, f }) => ok(f.p_st === 'done' && rep.sig.rt === 'A' && !rep.sig.type && /لم يقبل نوع الإقرار/.test(f.p_sum), JSON.stringify([rep.sig, f.p_sum])));
  await scenario('nil type with rows: the choice is ignored ⇒ A', { mode: 'sig', sig: SIGV, rt: 'Z' }, ({ rep, f }) => ok(f.p_st === 'done' && rep.sig.type === 'A', JSON.stringify(rep.sig)));
  await scenario('nil one side: sales only ⇒ purchases skipped, type A', { mode: 'sig', sig: SIGV, csv_p: NIL.csv_p }, ({ rep, f }) => ok(f.p_st === 'done' && rep.sig.type === 'A' && rep.upload.p.skip === 1 && rep.upload.s.rows > 0 && rep.cmp.p.ok && rep.cmp.s.ok, f.p_stop + ' ' + JSON.stringify([rep.stop, rep.upload])));
  await scenario('nil submit: the empty draft is reopened, zero rows both sides ⇒ stops BEFORE «تقديم» like any return', { mode: 'vatsub_ok', ...NIL, vatsubmit: VS({ figs: { ...VF, s: Z0, p: Z0 } }) }, ({ st, rep, f }) => { const bad = ((rep.submit || {}).cmp || []).filter((z) => !z.ok && /^[sp]\./.test(z.k)); ok(!bad.length && rep.upload.s && rep.upload.s.model_n === 0 && !st.subs, f.p_stop + ' ' + JSON.stringify([rep.stop, bad])); });
  { const RZ = Object.fromEntries(['A_300_TOT_SAL_TAX', 'A_310_TOT_PUR_TAX', 'A_320_NET_TAX'].map((k) => [k, 0])), NV = { ...NIL, vatsubmit: VS({ figs: { main: RZ, s: Z0, p: Z0 } }), ...LIVE };
    await scenario('nil307 press: the site sends one field-less row per empty sheet ⇒ one submission', { mode: 'vatsub_realnil', ...NV }, ({ st, rep, f }) => ok(f.p_st === 'done' && rep.submit.out === 'submitted' && st.subs.length === 1, f.p_stop + ' ' + JSON.stringify([rep.stop, rep.submit.why, (rep.submit.cmp || []).filter((z) => !z.ok), rep.submit.shape && Object.keys(rep.submit.shape)])));
    await scenario('nil307 a row with any figure while zero rows were confirmed ⇒ nothing sent', { mode: 'vatsub_realnilbad', ...NV }, ({ st, rep, f }) => ok(f.p_st === 'failed' && /s\.rows/.test(JSON.stringify([rep.stop, rep.submit.why])) && !st.subs && rep.submit.out !== 'submitted', f.p_stop + ' ' + JSON.stringify([rep.stop, rep.submit.why]))); }
  await scenario('site306 blank once: the empty page after login is reopened once, one password entry, the draft is saved', { mode: 'sig', sig: SIGV, ...NIL, rt: 'Z', blank: 1 }, ({ st, rep, f }) => ok(f.p_st === 'done' && rep.ui.reopen === 1 && st.login === 1 && st.appGet >= 2 && rep.logout.verified === 'yes', f.p_stop + ' ' + JSON.stringify([rep.stop, rep.ui.reopen, st.login, st.appGet])));
  await scenario('site306 blank always: filing stops before opening anything, with a clear reason', { mode: 'vatsub_ok', vatsubmit: VS({ figs: { ...VF, s: Z0, p: Z0 } }), ...NIL, blank: 99 }, ({ st, rep, f }) => ok(f.p_stop === 'unexpected' && rep.stop.detail === 'site-blank' && rep.stop.page === 'home' && /صفحة فاضية/.test(f.p_sum) && st.login === 1 && !st.subs && !st.writes.length, f.p_sum + ' ' + JSON.stringify([rep.stop, st.login, st.writes])));
  await scenario('sig0: من غير بيانات موقّع ⇒ نوع الإقرار بس', { mode: 'sig' }, ({ rep, f }) => {
    ok(f.p_st === 'done' && rep.sig.on === false && rep.sig.set.join() === 'A_258_TAXP_AME2' && rep.msgs.filter((m) => /SIG_|SIG$/.test(m.f)).length === 4, 'أربع رسايل فضلت والمسودة اتحفظت'); ok(/مش متسجلة/.test(f.p_sum), 'الملخص بيقول');
  });
  await scenario('nosigctl: الخانات مش موجودة ⇒ يكمل ويسجل الناقص', { mode: 'nosigctl', sig: SIGV }, ({ rep, f }) => { ok(f.p_st === 'done' && rep.sig.miss.length === 6, JSON.stringify(rep.sig)); });
  await scenario('slowform: #24 — «موافق» Timeout والنموذج فتح فعلاً ⇒ يكمّل بضغطة واحدة', { mode: 'slowform' }, ({ st, rep, f }) => {
    ok(f.p_st === 'done' && rep.save.st === 'DRAFT', 'المسودة اتحفظت (' + f.p_st + ':' + f.p_stop + ')');
    ok(JSON.stringify(rep.ui.slow) === '["form-ok"]' && st.ev.filter((e) => e === 'ok_click').length === 1, 'اتسجّل البطء ومفيش ضغطة تانية ' + JSON.stringify(rep.ui.slow));
  });
  await scenario('ok: full path ⇒ DRAFT saved + fields + messages', { mode: 'ok' }, ({ r, st, rep, f }) => {
    ok(f.p_st === 'done' && r.code === 0, 'الحالة done (' + f.p_st + ' ' + (f.p_stop || '') + ' code=' + r.code + ')');
    ok(st.saved && st.saved.st === 'DRAFT' && st.saved.mode === 'create', 'المسودة اتحفظت DRAFT (إنشاء) على السيرفر ' + JSON.stringify(st.saved));
    const ups = st.ev.filter((e) => /^up_/.test(e));
    ok(ups.join(',') === 'up_p:1,up_s:3', 'المشتريات اترفعت الأول ثم المبيعات (بعدد الصفوف) ' + ups.join(','));
    ok(st.writes.some((w) => w.ent === 'UnlockObjects') && st.writes.some((w) => w.ent === 'FormBundleRules' && w.rid === '21') && st.writes.some((w) => w.ent === 'FormBundleRules' && w.rid === '01'), 'UnlockObjects + القاعدة 21 + التحقق 01 وصلوا (مسموحين)');
    ok(st.writes.filter((w) => w.ent === 'FormBundles').length === 1, 'طلب حفظ واحد بس');
    ok(rep.result === 'draft_saved' && rep.save.st === 'DRAFT' && rep.save.mode === 'create' && rep.bundle.mode === 'create', 'التقرير: draft_saved · save ' + JSON.stringify(rep.save));
    const sal = rep.site && rep.site.tables && rep.site.tables.VTF3T_FORM10_SALES, row = sal && sal[0] && sal[0].f;
    ok(rep.site && rep.site.src === 'rule01' && row && row.A_018_SAL_TAXRAT === 14 && row.A_020_SAL_GOODS === 500 && row.A_022_SAL_SERV === 1000 && row.A_024_SAL_TOTVAL === 1400 && row.A_026_SAL_PTAX === 196 && row.A_229_SAL_ADJ_DED === 100,
      'خانات المبيعات من رد التحقق ' + JSON.stringify(row));
    const inp = rep.site.tables.VTF3T_FORM10_INPUT; ok(inp && inp[0].f.A_120_PUR_GOODS === 300 && inp[0].f.A_126_PUR_PTAX === 42, 'خانات المشتريات ' + JSON.stringify(inp && inp[0].f));
    ok(rep.site.main.A_300_TOT_SAL_TAX === 196 && rep.site.main.A_320_NET_TAX === 154 && rep.site.main.A_401_SIGN_NAME && rep.site.main.A_401_SIGN_NAME.filled === true, 'الخانات الرئيسية: أرقام + الاسم «filled» بس من غير قيمة');
    ok(!Object.keys(rep.site.tables).some((k) => /ZVTF1/.test(k)), 'سطور ZVTF1 (بيانات العملاء) ما اتقريتش');
    ok(rep.msgs.length === 4 && rep.msgs.some((m) => m.f === 'A_400_SIGN_CAP' && /صفة الموقّع/.test(m.t)) && rep.msgs.some((m) => m.f === 'A_001_RET_TYPE'), 'رسائل التحقق (4) بالخانة والنص');
    const lm = rep.msgs.find((m) => m.form === 'ZVTF1_SALES');
    ok(lm && lm.line === '1' && /«محذوف»/.test(lm.t) && !lm.t.includes(S.custReg), 'رسالة السطر: رقم السطر + اسم/تسجيل العميل اتشالوا من النص ' + JSON.stringify(lm && lm.t));
    ok(rep.login.st === 'ok' && rep.login.sel.user === 'input#username' && rep.login.sel.pw === 'input#password' && rep.login.sel.submit === 'input#kc-login' && rep.login.form.names.includes('username') && /login-actions\/authenticate/.test(rep.login.form.action), 'الدخول: الـselectors + أسماء خانات الفورم + المسار (من غير قيم) ' + JSON.stringify(rep.login.sel));
    // (942) شكل التسجيل 23/12: الصف بالـindex من الداتا · FormBundleSubmitted بدل status · «أختر النموذج» ⇒ «موافق» · «يرجى الإنتباه» ⇒ «لا» · زرار الرفع جوه النافذة «تحميل» · «حفظ المسودة» من غير تأكيد
    ok(rep.obl.match === 'index' && rep.obl.in_data === 1 && rep.obl.periods.includes('1126') && rep.obl.keys.includes('FormBundleSubmitted') && rep.obl.keys.includes('Period') && !rep.obl.index_mismatch, 'الالتزامات: الصف اتلقى بالـindex + أسماء الحقول ' + JSON.stringify(rep.obl.keys));
    ok(rep.ui.tab_p && rep.ui.up_p === 'تحميل' && rep.ui.rise_p === 'تحميل' && rep.ui.validate === 'التحقق' && rep.ui.save === 'حفظ المسودة' && rep.ui.confirm === undefined && rep.ui.form_choice === 'موافق' && rep.ui.attn === 'لا' && rep.ui.choose && /نموذج 10/.test(rep.ui.choose.sel) && !rep.ui.obl_filter, 'نصوص الأزرار اللي اتداست اتسجلت ' + JSON.stringify(rep.ui));
    ok(st.ev.includes('attn_no') && !st.ev.includes('attn_yes') && !st.ev.includes('choose_cancel') && !st.ev.includes('up_cancel'), '«لا» على «يرجى الإنتباه» و«موافق» على «أختر النموذج» (مش إلغاء) ' + st.ev.filter((e) => /attn|choose|cancel/.test(e)).join(','));
    ok(st.ops.includes('GET ICR_FormsSet') && st.ops.includes('GET TINSet') && st.ops.includes('GET ZAPI_INDICTSet') && st.ops.includes('GET GetEnable') && st.ops.includes('GET ExcludedFormSet') && st.ev.includes('tin:200') && st.anno >= 1, 'قراءات التسجيل (ICR_FormsSet · TINSet · ZAPI_INDICTSet · GetEnable · ExcludedFormSet · annotations) وصلت');
    ok(rep.guard.allowed['site:meta-only'] >= 4 && rep.guard.allowed['site:catalog-anno'] >= 1 && rep.guard.allowed['site:direct:draft-create'] === 1 && st.writes.find((w) => w.ent === 'FormBundles').batch === false, '$metadata الخدمات الأربعة + annotations مسموحين · إنشاء المسودة POST مباشر (من غير batch) ' + JSON.stringify(rep.guard.allowed));
    ok(rep.upload.p.model_n === 1 && rep.upload.s.model_n === 3 && /^__uploader/.test(rep.upload.p.input) && rep.upload.p.closed === true && !rep.upload.p.rejected, 'عدد صفوف الموديل بعد الرفع = الملف + اسم خانة الملف ' + JSON.stringify(rep.upload.p));
    ok(!rep.validate.sheet_err, 'مفيش نافذة أخطاء شيت في المسار العادي');
    ok(rep.reqs['POST FormBundles st=DRAFT'] === 1 && rep.reqs['POST FormBundleRules rule=01'] === 1, 'أسماء الطلبات اتسجلت (من غير قيم) ' + JSON.stringify(rep.reqs));
    ok(rep.acct === '…3456' && rep.rin === '…6001', 'الحساب ورقم التسجيل: آخر 4 بس');
    ok(st.logoff === 1 && rep.logout.called && rep.logout.verified === 'yes' && rep.logout.ui === 'btn', 'الخروج بزرار الصفحة واتأكد (' + JSON.stringify(rep.logout) + ')');
    ok(/اتحفظت مسودة ✓/.test(f.p_sum) && /التقديم خطوتك/.test(f.p_sum), 'الملخص: ' + f.p_sum);
    // (V4.933) فتح التطبيق زي #15: القراءات المسموحة عدّت · CDN + FunctionImport بـGET اتمنعوا بهدوء من غير وقف · UnlockObjects/RequestChange لسه برّه القراءة
    const al = rep.guard.allowed, bl = rep.guard.blocked;
    ok(al['site:ro-meta'] >= 1 && al['site:service-root'] === 2 && al['site:batch'] >= 1 && st.ops.includes('GET $count') && st.ev.includes('trm:2'), 'USERMANAGEMENT/$metadata + جذر البحث (HEAD+GET) + batch TRMNotificationSet عدّوا ' + JSON.stringify(al));
    ok(bl.filter((b) => b.rule === 'other-host' && /cdnjs\.invalid/.test(b.p) && b.q === 1).length === 2 && bl.some((b) => b.rule === 'batch:unknown-name' && /ERP_FMCA_MC_SRV\/\$batch/.test(b.p) && b.q === 1) && !st.ops.includes('GET RequestChange'), 'CDN ×2 + batch RequestChange (FI ممنوع) اتمنعوا بهدوء وما وصلوش ' + JSON.stringify(bl.map((b) => b.rule)));
    // (V4.934) زي #16: CurrentUser + GetAgentUserGroup ⇒ صفحة البداية ⇒ الالتزامات · GetForms/GetFormData في النموذج
    ok(st.ops.includes('GET GetAgentUserGroup') && st.ops.includes('GET CurrentUser') && st.ops.includes('GET GetForms') && st.ops.includes('GET GetFormData') && st.ev.includes('agentgrp:ok') && st.ev.includes('getforms:ok') && st.ev.includes('curuser:200'), 'FI القراءة (GetAgentUserGroup/CurrentUser/GetForms/GetFormData) وصلت والتطبيق بنى صفحة البداية والنموذج');
    ok(rep.guard.fim && rep.guard.fim.ERP_FMCA_MC_SRV.GetAgentUserGroup === 'GET' && rep.guard.fim.ERP_FMCA_MC_SRV.GetUserGroups === '-' && rep.guard.fim.USERMANAGEMENT.CurrentUser === 'GET', 'HttpMethod للقائمة من $metadata في التقرير ' + JSON.stringify(rep.guard.fim));
    ok(Array.isArray(rep.trail) && rep.trail.some((x) => x.r === 'batch' && (x.ops || []).some((o) => /GetAgentUserGroup/.test(o))) && rep.trail.some((x) => x.r === 'um-batch') && !JSON.stringify(rep.trail).includes('7000123456'), 'سجل طلبات الموقع بالترتيب (من غير قيم) ' + rep.trail.length);
    ok(rep.guard.quiet_blocked >= 3 && rep.guard.sets && rep.guard.sets.ZGW_SEARCHHELPS_MCF_SRV === 3, 'المنع الهادي اتعدّ (' + rep.guard.quiet_blocked + ') + أسماء الكيانات من $metadata ' + JSON.stringify(rep.guard.sets));
    // (V4.935) زي #17: الصفحة الرئيسية كروت ⇒ ضغط كارت «التزامات التقديم» ⇒ FilingObligations (القايمة العليا) ⇒ الحساب من صف الفترة ⇒ «لم يتم التقديم»/NOT_SUBMITTED مش متقدّم
    ok(st.ev.includes('tile:obl') && !st.ev.some((e) => /^tile:t_/.test(e)) && rep.ui.obl_tile && /التزامات التقديم/.test(rep.ui.obl_tile) && rep.ui.obl_tiles === 1 && rep.ui.obl_via === 'tile' && !st.ev.includes('row:no-model') && rep.ui.obl_hash === '#/filing_obligations', 'كارت الالتزامات بس اتضغط (مش «تقديم المستندات») ' + JSON.stringify({ t: rep.ui.obl_tile, n: rep.ui.obl_tiles, h: rep.ui.obl_hash }));
    ok(st.ops.includes('GET FilingObligations/$count') || st.ops.some((o) => /\$count/.test(o)), 'عدّادات الصفحة الرئيسية اتطلبت');
    ok(rep.obl.acct_from === 'AccountID' && rep.acct === '…3456' && rep.obl.status && rep.obl.status.k === 'FormBundleSubmitted' && rep.obl.status.v === '', 'الحساب اتثبت من صف الفترة + FormBundleSubmitted فاضي = مش متقدّم ' + JSON.stringify({ a: rep.obl.acct_from, s: rep.obl.status }));
    ok(!rep.trail.some((x) => x.pg === 'login' && /\/sap\/opu\//.test(x.p)) && rep.trail.some((x) => x.pg === 'app') && rep.trail.some((x) => x.pg === 'obligations') && rep.trail.some((x) => x.pg === 'form'), 'الصفحة في السجل (app/obligations/form) ' + [...new Set(rep.trail.map((x) => x.pg))].join(','));
    ok(st.cred === 1 && rep.leak_fixed >= 0 && JSON.stringify(rep).length < 60000, 'cred مرة واحدة + حجم التقرير ' + JSON.stringify(rep).length);
  });

  await scenario('inject: «حفظ» sends SUBMITTED ⇒ guard blocks, script fails clearly', { mode: 'inject' }, ({ r, st, rep, f }) => {
    ok(f.p_st === 'failed' && f.p_stop === 'guard_blocked' && r.code === 1, 'فشل بوضوح: guard_blocked (' + f.p_stop + ')');
    ok(!st.writes.some((w) => w.ent === 'FormBundles') && !st.saved, 'ولا طلب حفظ وصل للسيرفر');
    const b = rep.guard.blocked.find((x) => /FormBundles st=SUBMITTED/.test((x.ops || []).join()));
    ok(b && b.m === 'POST' && /Accounts\(':k'\)\/FormBundles$/.test(b.p) && b.rule === 'direct:status', 'الحارس سجّل (POST مباشر · الحساب متخفي): ' + JSON.stringify(b));
    ok(/BLOCK POST .*FormBundles \(direct:status\)/.test(r.out), 'سطر BLOCK في السجل');
    ok(/الحارس منع/.test(f.p_sum) && rep.logout.verified === 'yes' && st.logoff === 1, 'الملخص + الخروج حصل برضه: ' + f.p_sum);
    ok(rep.msgs.length === 4 && rep.site && rep.site.n > 0, 'نتيجة «التحقق» (قبل الحفظ) اتقرت برضه');
  });

  await scenario('badpw: login fails with the site message', { mode: 'badpw' }, ({ st, rep, f }) => {
    ok(f.p_st === 'failed' && f.p_stop === 'login_failed' && rep.login.msg === 'Invalid username or password.' && !rep.login.retry, 'login_failed + رسالة الموقع (' + rep.login.msg + ')');
    ok(st.login === 1 && st.acs === 0 && !st.writes.length, 'محاولة دخول واحدة بس ومفيش أي حاجة بعدها');
    ok(rep.logout.verified === 'n/a' && !rep.logout.called, 'مفيش خروج (ما دخلش)');
    ok(/الدخول فشل/.test(f.p_sum), 'الملخص: ' + f.p_sum);
  });

  // ── (V4.931 · vat931) الدخول بالدليل — المهمتين #12/#13 ──
  await scenario('register: SAML ACS on /sap/saml2/sp/register/300 (the real site) ⇒ full path', { mode: 'register' }, ({ st, rep, f }) => {
    ok(f.p_st === 'done' && rep.login.st === 'ok', 'done + الدخول ok (' + f.p_st + ' ' + (f.p_stop || '') + ')');
    ok(st.login === 1 && st.acs === 1 && rep.login.acs === 1 && rep.login.kc_post === 1 && !rep.login.retry, 'محاولة كلمة مرور واحدة + رد SAML واحد عدّى من الحارس');
    ok(st.saved && st.saved.st === 'DRAFT', 'المسودة اتحفظت DRAFT');
  });
  await scenario('regblock: auth accepted but the SAML POST path is blocked ⇒ sso_blocked (not «wrong credentials»)', { mode: 'regblock' }, ({ st, rep, f }) => {
    ok(f.p_st === 'failed' && f.p_stop === 'sso_blocked' && /saml2\/sp\/newacs/.test(rep.login.acs_blocked || ''), 'sso_blocked + المسار (' + f.p_stop + ' ' + rep.login.acs_blocked + ')');
    ok(st.login === 1 && st.acs === 0 && !rep.login.retry, 'محاولة كلمة مرور واحدة ومفيش إعادة');
    ok(!/البيانات غلط/.test(f.p_sum) && /مش غلط في البيانات/.test(f.p_sum), 'الملخص مش «بيانات غلط»: ' + f.p_sum);
  });
  await scenario('acsstuck: session created but page did not move ⇒ wait + ONE SSO retry without password ⇒ ok', { mode: 'acsstuck' }, ({ st, rep, f }) => {
    ok(f.p_st === 'done' && rep.login.st === 'ok' && rep.login.retry === 'sso', 'done بعد محاولة SSO واحدة (' + f.p_st + ' ' + (f.p_stop || '') + ' retry=' + rep.login.retry + ')');
    ok(st.login === 1, 'كلمة المرور اتكتبت مرة واحدة بس (' + st.login + ')');
  });
  // (V4.932 · vat932) المهمة #14: بعد register، SAP بيعمل POST تلقائي لـindex.html — الحارس بيسمحه مرة (بعد استقبال ناجح) ⇒ التطبيق بيفتح
  await scenario('relaypost: #14 — ACS ⇒ auto POST to index.html ⇒ app opens (no retry)', { mode: 'relaypost' }, ({ st, rep, f }) => {
    ok(f.p_st === 'done' && rep.login.st === 'ok', 'done + الدخول ok (' + f.p_st + ' ' + (f.p_stop || '') + ')');
    ok(st.login === 1 && st.acs === 1 && st.appPost === 1 && rep.login.app_entry === 1 && !rep.login.retry, 'كلمة مرور مرة + استقبال مرة + POST للتطبيق مرة ومفيش إعادة');
    ok(rep.guard.allowed['site:app-entry'] === 1 && !rep.guard.blocked.some((b) => /ZETA_MCFAPP\/index\.html/.test(b.p)), 'app-entry مسموح مرة ومفيش منع على المدخل ' + JSON.stringify(rep.guard.allowed));
    ok(st.saved && st.saved.st === 'DRAFT', 'المسودة اتحفظت DRAFT');
  });
  await scenario('relaybad: auto POST to index.html with a foreign field ⇒ blocked ⇒ sso_blocked (credentials OK), field names only', { mode: 'relaybad' }, ({ st, rep, f }) => {
    ok(f.p_stop === 'sso_blocked' && /^app-entry:app-post-body/.test(rep.stop.detail) && !rep.login.retry, 'sso_blocked (' + f.p_stop + ' ' + rep.stop.detail + ')');
    ok(rep.login.app_post && rep.login.app_post.keys.join() === 'RelayState,sap-language,j_username' && !JSON.stringify(rep.login.app_post).includes('rs1'), 'أسماء الحقول بس من غير قيم ' + JSON.stringify(rep.login.app_post));
    ok(st.login === 1 && !st.appPost, 'محاولة كلمة مرور واحدة والطلب ما وصلش للسيرفر');
    ok(/مش غلط في البيانات/.test(f.p_sum), 'الملخص: ' + f.p_sum);
  });
  await scenario('fiblock: #16 — GetAgentUserGroup blocked (metadata says POST) ⇒ app never builds the start page ⇒ unexpected + full diag', { mode: 'fiblock' }, ({ st, rep, f }) => {
    ok(f.p_stop === 'unexpected' && rep.stop.detail === 'no-obligations-tile' && rep.login.st === 'ok', 'unexpected no-obligations-page بعد دخول ok (' + f.p_stop + ')');
    ok(!st.ops.includes('GET GetAgentUserGroup') && !st.writes.some((w) => w.ent !== 'UnlockObjects'), 'GetAgentUserGroup ما وصلش ومفيش كتابة');
    const d = rep.diag || {};
    ok(d.hash === '#/filing_obligations' && d.page === 'obligations' && d.ui5 && d.ui5.sap === true && typeof d.body_len === 'number' && Array.isArray(d.texts) && d.texts.some((x) => /بوابة الإقرارات/.test(x)), 'التشخيص: hash + UI5 + النصوص ' + JSON.stringify({ h: d.hash, u: d.ui5, t: (d.texts || []).slice(0, 3) }));
    ok((d.quiet || []).some((x) => /GetAgentUserGroup ✖fi-method/.test(x)) && (d.quiet || []).some((x) => /other-host/.test(x)), 'المنع الهادي بالأسماء في التشخيص ' + JSON.stringify(d.quiet));
    ok(rep.logout.verified === 'yes', 'خرج');
  });
  await scenario('blank: still on the login page with no message ⇒ login_unknown + diagnosis + masked shot, no retry', { mode: 'blank', env: { VAT_DRY_SHOT: '1' } }, ({ st, rep, f }) => {
    ok(f.p_st === 'failed' && f.p_stop === 'login_unknown' && rep.stop.detail === 'still-on-login', 'login_unknown (' + f.p_stop + ' ' + rep.stop.detail + ')');
    ok(st.login === 1 && !rep.login.retry, 'محاولة واحدة ومفيش إعادة (مفيش دليل قبول)');
    const d = rep.login.diag || {};
    ok(d.host === 'auth' && d.pw === true && d.fields.some((x) => /input:password:password/.test(x)) && d.forms.some((x) => /kc-form-login POST/.test(x)) && d.texts.some((x) => /تسجيل الدخول/.test(x)), 'التشخيص: الخانات + الفورم + النصوص ' + JSON.stringify(d).slice(0, 200));
    ok(d.texts.some((x) => /مرحباً «محذوف»/.test(x)), 'اسم المستخدم الظاهر في الصفحة اتشال من النصوص');
    ok(rep.login.shot && rep.login.shot.st === 'ok' && rep.login.shot.masked >= 4 && st.shot && /^vat\/j926\/login\.jpg$/.test(st.shot.path), 'لقطة مغطّاة اترفعت ' + JSON.stringify(rep.login.shot));
    ok(!/البيانات غلط/.test(f.p_sum), 'الملخص مش «بيانات غلط»: ' + f.p_sum);
  });
  await scenario('locked: site says the account is disabled ⇒ login_action', { mode: 'locked' }, ({ st, f }) => {
    ok(f.p_stop === 'login_action' && /account: Account is disabled/.test(f.p_report.stop.detail) && st.login === 1, 'login_action (' + f.p_stop + ')');
  });
  await scenario('otp: site asks for a code ⇒ login_action, nothing typed', { mode: 'otp' }, ({ st, f }) => {
    ok(f.p_stop === 'login_action' && /required-action:kc-otp-login-form|required-action:otp/.test(f.p_report.stop.detail) && st.login === 1, 'login_action (' + f.p_report.stop.detail + ')');
  });
  await scenario('captcha: captcha on the page ⇒ login_unknown(captcha)', { mode: 'captcha' }, ({ st, f }) => {
    ok(f.p_stop === 'login_unknown' && f.p_report.stop.detail === 'captcha' && f.p_report.login.diag.captcha === true && st.login === 1, 'login_unknown captcha (' + f.p_stop + ' ' + f.p_report.stop.detail + ')');
  });

  await scenario('acctpath: old shape (#/filing_obligations shows the list · Accounts(…)/FilingObligations) still works', { mode: 'acctpath' }, ({ st, rep, f }) => {
    ok(f.p_st === 'done' && rep.acct === '…3456' && !rep.obl.acct_from, 'done والحساب من المسار (' + JSON.stringify([rep.ui.obl_via, rep.ui.obl_tile, rep.acct, rep.obl.acct_from]) + f.p_st + ' ' + (f.p_stop || '') + ')');
  });

  await scenario('noperiod: period not in obligations', { mode: 'noperiod' }, ({ st, rep, f }) => {
    ok(f.p_st === 'failed' && f.p_stop === 'period_not_found', 'period_not_found (' + f.p_stop + ')');
    ok(rep.obl.periods.join() === '0926,1126' && rep.obl.near[0] === 'PYM1/PY01' && rep.obl.in_data === 0 && rep.ui.obl_filter === 'الكل' && st.ev.includes('oblfilter:all'), 'الفلتر اتحوّل لـ«الكل» والفترات اللي على الموقع اتسجلت ' + JSON.stringify(rep.obl.periods));
    ok(!st.writes.some((w) => w.ent !== 'UnlockObjects') && !st.ev.some((e) => /^up_/.test(e)), 'مفيش رفع ولا كتابة');
    ok(rep.logout.verified === 'yes', 'خرج');
  });

  await scenario('filed: return already submitted ⇒ nothing done', { mode: 'filed' }, ({ st, rep, f }) => {
    ok(f.p_st === 'failed' && f.p_stop === 'already_filed' && /obligation:FormBundleSubmitted=X/.test(rep.stop.detail) && rep.ui.obl_filter === 'الكل', 'already_filed من الالتزامات بعد الفلتر «الكل» (' + rep.stop.detail + ')');
    ok(!st.writes.some((w) => w.ent !== 'UnlockObjects') && !st.ev.some((e) => /^up_/.test(e)), 'ولا رفع ولا تحقق ولا حفظ');
    ok(/متقدّم قبل كده/.test(f.p_sum) && rep.logout.verified === 'yes', 'الملخص: ' + f.p_sum);
  });

  await scenario('filedb: obligation open but the period bundle is SUBMITTED ⇒ stop before upload', { mode: 'filedb' }, ({ st, rep, f }) => {
    ok(f.p_stop === 'already_filed' && /bundle:SUBMITTED/.test(rep.stop.detail) && rep.bundle.list[0].st === 'SUBMITTED', 'already_filed من FormBundles (' + rep.stop.detail + ')');
    ok(!st.ev.some((e) => /^up_/.test(e)) && !st.writes.some((w) => w.ent === 'FormBundles' || w.rid === '01'), 'ولا رفع ولا تحقق ولا حفظ');
  });

  await scenario('lateattn: empty dialog first ⇒ still answers «لا» and saves', { mode: 'lateattn' }, ({ st, rep, f }) => {
    ok(f.p_st === 'done' && rep.ui.attn === 'لا' && st.ev.includes('attn_no') && !st.ev.includes('attn_yes'), 'نافذة فاضية الأول ⇒ استنى الرسالة وداس «لا» (' + f.p_st + ' ' + (f.p_stop || '') + ' ' + rep.ui.attn + ')');
  });

  await scenario('draft: existing DRAFT ⇒ update same FormBundleID', { mode: 'draft' }, ({ st, rep, f }) => {
    ok(f.p_st === 'done', 'done (' + f.p_stop + ')');
    const w = st.writes.find((x) => x.ent === 'FormBundles');
    ok(w && w.m === 'MERGE' && w.key === 'FB-DRAFT-77' && w.st === 'DRAFT' && w.ifm === 'W/"20261201"' && w.path === "Accounts(':k')/FormBundles(':k')" && w.batch === true, "MERGE على Accounts('…')/FormBundles(نفس المعرّف) + If-Match " + JSON.stringify(w));
    ok(rep.ui.attn === 'none' && st.ops.includes('GET ZDIGITAL_SIGNATURESet'), 'مسودة موجودة ⇒ مفيش نافذة «يرجى الإنتباه» + قراءة حالة التوقيع');
    ok(st.bundles.length === 1 && st.saved.mode === 'update', 'مفيش مسودة جديدة اتعملت');
    ok(rep.bundle.mode === 'update' && rep.bundle.draft_id === 'FB-DRAFT-77' && rep.save.mode === 'update' && rep.save.id === 'FB-DRAFT-77', 'التقرير: update ' + JSON.stringify(rep.save));
    ok(/تعديل المسودة الموجودة/.test(f.p_sum), 'الملخص: ' + f.p_sum);
  });

  await scenario('nofd: validation reply without FormData ⇒ fields from page models', { mode: 'nofd' }, ({ rep, f }) => {
    ok(f.p_st === 'done', 'done');
    ok(rep.site.src === 'model' && rep.site.models.includes('VTF3Model'), 'المصدر: الموديلات ' + JSON.stringify(rep.site.models));
    const t = rep.site.tables.VTF3T_FORM10_SALES; ok(t && t[0].f.A_018_SAL_TAXRAT === 14 && t[0].f.A_026_SAL_PTAX === 196 && rep.site.main.A_300_TOT_SAL_TAX === 196 && rep.site.main.A_401_SIGN_NAME.filled, 'خانات المبيعات من الموديل ' + JSON.stringify(t && t[0].f));
    ok(rep.msgs.length === 4, 'الرسائل من رد التحقق برضه');
  });

  // (942) نافذة أخطاء الشيت (SalesPurchasesErrorDialog): بتتقري متخفية وتتقفل، والمسار يكمل لحد المسودة
  await scenario('errdlg: validation returns ERROR_PURCHASES ⇒ sheet-error dialog read (masked) + closed ⇒ draft saved', { mode: 'errdlg' }, ({ st, rep, f }) => {
    ok(f.p_st === 'done', 'done (' + (f.p_stop || '') + ')');
    const e = rep.validate.sheet_err || {};
    ok(e.form === 'ERROR_PURCHASES' && e.dialog === true && e.rows === 2 && e.closed_by === 'إغلاق' && st.ev.includes('errdlg:2') && st.ev.includes('err_close') && !st.ev.includes('err_export'), 'النافذة اتقرت (صفّين) واتقفلت بـ«إغلاق» من غير تصدير ' + JSON.stringify(e));
    ok(Array.isArray(e.sample) && e.sample.length === 2 && e.sample.some((x) => /«محذوف»/.test(x)) && !JSON.stringify(e).includes(S.sup) && !JSON.stringify(e).includes('333333333'), 'عيّنة الصفوف متخفية (المورد/التسجيل) ' + JSON.stringify(e.sample));
    ok(rep.msgs.some((m) => m.f === 'ERROR_PURCHASES') && st.ops.includes('GET ErrorMessageSet') && st.saved && st.saved.st === 'DRAFT', 'رسالة ERROR_PURCHASES في التقرير + ErrorMessageSet اتقرا + المسودة اتحفظت');
  });
  await scenario('badenc: purchases file rejected («UTF-8») ⇒ upload_rejected, no validate/save', { mode: 'badenc' }, ({ st, rep, f }) => {
    ok(f.p_st === 'failed' && f.p_stop === 'upload_rejected' && /^p:/.test(rep.stop.detail) && /UTF-8/i.test(rep.stop.detail), 'upload_rejected (' + rep.stop.detail + ')');
    ok(st.ev.includes('up_badenc') && !st.writes.some((w) => w.rid === '01' || w.ent === 'FormBundles') && rep.upload.p.rejected, 'ولا تحقق ولا حفظ بعد الرفض ' + JSON.stringify(rep.upload.p));
    ok(/رفض ملف الشيت/.test(f.p_sum) && rep.logout.verified === 'yes', 'الملخص + الخروج: ' + f.p_sum);
  });

  console.log(fails ? 'FAIL ' + fails : 'ALL OK');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
