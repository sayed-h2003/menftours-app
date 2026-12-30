// (V4.962 · vat962) اختبار portal_explore.mjs ضد الموقع الوهمي (mock_site.mjs): دخول ⇒ خريطة الرئيسية والكروت والخدمات ⇒ خروج —
//  ومفيش أي كتابة وصلت السيرفر غير UnlockObjects، ومفيش قيم سرية في المخرجات ولا في explore.json. الاستخدام: PW_MODULE=<playwright>/index.js node tools/vat/explore_test.mjs
import path from 'node:path'; import fs from 'node:fs'; import os from 'node:os'; import { spawn } from 'node:child_process'; import { fileURLToPath } from 'node:url';
import { startMock, SECRET } from './mock_site.mjs';
const HERE = path.dirname(fileURLToPath(import.meta.url)); let fails = 0, n = 0;
const ok = (c, l) => { n++; console.log((c ? '  ✔ ' : '  ✖ ') + l); if (!c) fails++; };
const VALUES = [SECRET.user, SECRET.pw, SECRET.saml, SECRET.sess, SECRET.acct, SECRET.rin, SECRET.signer, SECRET.cust, SECRET.custReg];
// (981) كل قسم موقع وهمي ومتصفح لوحده ⇒ بيشتغلوا مع بعض (≈دقيقة بدل 3)
const sec0 = async () => {
const m = await startMock({ mode: 'ok' });
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'explore-t-'));
const r = await new Promise((done) => { const p = spawn(process.execPath, [path.join(HERE, 'portal_explore.mjs')], { env: { ...process.env, VAT_DRY: '1', VAT_DRY_SITE: m.site, ETA_USER: SECRET.user, ETA_PASS: SECRET.pw, OUT_DIR: out, EXPLORE_PAYROLL: '0', EXPLORE_MINUTES: '3', EXPLORE_SHOTS: '1', EXPLORE_ROWS: process.env.EXPLORE_ROWS || '0' }, stdio: ['ignore', 'pipe', 'pipe'] }); let o = ''; p.stdout.on('data', (d) => (o += d)); p.stderr.on('data', (d) => (o += d)); p.on('exit', (code) => done({ code, out: o })); });
await m.close();
if (process.env.VAT_DEBUG) console.log(r.out.slice(0, 6000));
const J = JSON.parse(fs.readFileSync(path.join(out, 'explore.json'), 'utf8')); const S = J.portals.site || {};
ok(r.code === 0, 'خرج 0 (code=' + r.code + ')');
ok(S.login && S.login.st === 'ok', 'الدخول ok ' + JSON.stringify(S.login));
ok(S.pages.length >= 2 && S.pages[0].tiles && S.pages[0].tiles.length >= 1, 'الرئيسية فيها كروت + صفحات اتزارت (' + S.pages.length + ')');
ok(S.pages.some((p) => p.via === 'tile' && /filing_obligations/.test(p.hash || '')), 'كارت الالتزامات اتفتح وسجّل hash');
ok(S.pages.some((p) => p.tables && p.tables.some((t) => t.cols.length)), 'أعمدة جدول اتسجلت');
ok(Object.keys(S.services).length >= 1 && Object.values(S.services).some((s) => s.sets && s.sets.length), 'كتالوج خدمة OData (EntitySets) ' + Object.keys(S.services).join(','));
ok(S.logout && S.logout.verified === 'yes' && m.st.logoff >= 1, 'الخروج اتأكد');
const txt = r.out + fs.readFileSync(path.join(out, 'explore.json'), 'utf8');
ok(!VALUES.some((v) => txt.includes(v)), 'مفيش قيم سرية في المخرجات ولا explore.json');
ok(m.st.violations.length === 0 && !m.st.writes.some((w) => w.ent && w.ent !== 'UnlockObjects'), 'مفيش كتابة وصلت السيرفر غير UnlockObjects ' + JSON.stringify(m.st.writes.map((w) => w.ent)));
ok(!m.st.ev.some((e) => /^(submit_click|att_click|save_click)/.test(e)), 'ولا زرار خطر اتداس (' + m.st.ev.filter((e) => /click/.test(e)).join(',') + ')');
ok(/\[explore-json\] /.test(r.out) && !/"user"|"pw"/.test(r.out), 'ملخص JSON في السجل');
ok(fs.existsSync(path.join(out, 'shots')) && fs.readdirSync(path.join(out, 'shots')).length >= 1, 'لقطات اتحفظت');
ok(!S.pages.some((p) => /تقديم المستندات/.test(p.tile || '') && /filing_obligations/.test(p.hash || '')), '(963) كارت «تقديم المستندات المطلوبة» ما بقاش بيفتح «التزامات التقديم» (التحديد بالنص كامل)');
ok(S.tm && S.tm.login >= 0 && S.tm.tiles >= 0 && S.tm.catalog >= 0 && S.login.ms > 0 && S.login.ms < S.ms, '(963) توقيت المراحل ' + JSON.stringify(S.tm) + ' · الدخول ' + S.login.ms + ' من ' + S.ms);
ok(!txt.includes(SECRET.company), '(963) اسم المنشأة (من Accounts) اتشال من العناوين');
fs.rmSync(out, { recursive: true, force: true });

};
const sec1 = async () => {
// ── (963) المرحلة 2: deep=1 + منظومة المرتبات بدخول موحّد ──
console.log('▶ deep=1 + payroll SSO');
const m2 = await startMock({ mode: 'ok', paySso: true, vatFiled: true });
const out2 = fs.mkdtempSync(path.join(os.tmpdir(), 'explore-d-'));
const r2 = await new Promise((done) => { const p = spawn(process.execPath, [path.join(HERE, 'portal_explore.mjs')], { env: { ...process.env, VAT_DRY: '1', VAT_DRY_SITE: m2.site, VAT_DRY_PAYROLL: m2.pay, ETA_USER: SECRET.user, ETA_PASS: SECRET.pw, OUT_DIR: out2, EXPLORE_DEEP: '1', EXPLORE_MINUTES: '3' }, stdio: ['ignore', 'pipe', 'pipe'] }); let o = ''; p.stdout.on('data', (d) => (o += d)); p.stderr.on('data', (d) => (o += d)); p.on('exit', (code) => done({ code, out: o })); });
await m2.close();
if (process.env.VAT_DEBUG) console.log(r2.out.slice(0, 6000));
const J2 = JSON.parse(fs.readFileSync(path.join(out2, 'explore.json'), 'utf8')), S2 = J2.portals.site || {}, Y2 = J2.portals.pay || {}, g = (S2.deep && S2.deep.agg) || {}, gy = (Y2.deep && Y2.deep.agg) || {};
{ const L = g.ledger || {}; ok(L.n === 3 && L.nz === 2 && L.list[0].amt === -180884.91 && L.list[0].at === '2026-12-30' && L.list[1].amt === 3183154.39, '(5015) دفتر الحساب: السداد بتاريخه ومبلغه، والصفوف الصفرية ما بتظهرش ' + JSON.stringify(L)); }
ok(r2.code === 0 && S2.login.st === 'ok' && S2.deep && S2.deep.acct === true, 'خرج 0 + الحساب اتعرف ' + JSON.stringify({ c: r2.code, l: S2.login.st, a: S2.deep && S2.deep.acct }));
ok(!Object.keys(S2.services).length && S2.tm.deep >= 0 && S2.tm.catalog === undefined, 'الكتالوج اتشال في العميق (الخريطة اتعملت) ' + JSON.stringify(S2.tm));
ok(g.obligations && g.obligations.total === 3 && g.obligations.open === 2 && g.obligations.overdue === 2 && g.obligations.by_form.PYM1 && g.obligations.by_form.VATS.done === 1 && g.obligations.list[0].due === '2026-11-30', 'الالتزامات: الكل/المفتوح/المتأخر لكل نوع ' + JSON.stringify(g.obligations && { t: g.obligations.total, o: g.obligations.open, d: g.obligations.overdue }));
ok(g.balances && g.balances.n === 2 && g.balances.total.CurrentBalance === 12500 && g.balances.list[0].Currency === 'EGP' && g.balances.account.CurrentBalance === 12500, 'أرصدة حسابات التعاقد (مقرّبة) ' + JSON.stringify(g.balances && g.balances.total));
ok(g.alerts && g.alerts.n === 2 && g.alerts.by_priority['عالية'] === 1 && g.trm && g.trm.n === 1 && g.trm.latest[0].date === '2026-12-20', 'التنبيهات بالأولوية + إشعارات TRM');
ok(S2.deep.sets.payments.why === 'http-400' && /\*\*\*|##|#/.test(S2.deep.sets.payments.msg) && !S2.deep.sets.payments.msg.includes(SECRET.acct), 'المدفوعات 400 + رسالة الخطأ متخفية: ' + S2.deep.sets.payments.msg);
ok(S2.deep.sets.alerts.sample[0].AlertID === '<x>' && /\*\*\*/.test(S2.deep.sets.alerts.sample[0].Title) && S2.deep.sets.balances.sample[0].ContractAccountID === '<x>', 'العينة متخفية (المعرّفات <x> · رقم الحساب ***)');
ok((S2.deep.captured || []).some((c) => /FilingObligations\?.*\$filter/.test(c)) && Object.keys(S2.deep.sets).some((k) => /^cap:/.test(k)), 'نداءات الواجهة اتسجلت واتعادت ' + Object.keys(S2.deep.sets).filter((k) => /^cap:/.test(k)).join(','));
ok(Y2.sso === 'carried' && Y2.login.st === 'sso' && gy.kpi && gy.kpi.KPISet[0].Employees === 13 && gy.kpi.KPISet[0].Year === '2026', 'المرتبات: SSO + مؤشرات الرئيسية من نفس نداء الكروت (بفلتر السنة) ' + JSON.stringify(gy.kpi));
ok(gy.forms && gy.forms.by_type.PYM1 && gy.forms.by_type.PYM1.DRAFT === 1 && gy.forms.list[0].period === '1126', 'نماذج المرتبات بالحالة والفترة ' + JSON.stringify(gy.forms && gy.forms.by_type));
{ const V = S2.deep.vat_filed || {}, L = V.list || []; ok(V.n === 2 && V.no === '1' && L.length === 2 && L[0].period === '2026-10' && L[0].v.A_051_TSUM1_CDB === 49000 && L[1].period === '2026-09' && L[1].v.A_051_TSUM1_CDB === 50000.25 && L[1].recv === '2026-10-25' && L.every((x) => Object.keys(x.v).sort().join() === 'A_040_TOT_TAX,A_050_TSUM1_PRE_CR_BAL,A_051_TSUM1_CDB'), '(988) أرصدة إقرارات ق.م المقدَّمة: أحدث تقديم للفترة · خانات الأرصدة بس ' + JSON.stringify(V));
  ok(!(m2.st.vfu || []).some((x) => /11D|09A/.test(x)) && !m2.st.atk.length && (m2.st.writes || []).every((w) => w.ent === 'UnlockObjects') && !m2.st.violations.length, '(988) المسودة والتقديم الأقدم ما اتقروش · ولا كتابة وصلت ' + JSON.stringify([m2.st.vfu, m2.st.writes, m2.st.violations])); }
{ const D = Y2.deep.filed || {}, a = D.all || [], q = (D.probe || [])[0] || {}; ok(a.length === 2 && a.every((x) => x.f && x.f.TOT_TAX === 1250.5 && Object.keys(x.f).length === 1) && a[0].period === '1026' && a[0].recv === '2026-11-14' && q.tried[0].how === 'ui0' && D.ui[0].by === 'row' && D.ui[0].vals.A_TOT_TAX === 1250.5 && D.ui[0].vals.A_002_NAME === undefined && D.ui[0].reqs.some((x) => /GetFormData\?FormNo='<ID>'/.test(x)) && q.fd.PYM1.f.FULLNAME === 'txt' && q.fd['PYM1/EMP'].f.EI020 === 'num' && (D.fi || []).length === 4 && !JSON.stringify(D).includes('2900101' + '1234567'), 'كل الإقرارات المقدَّمة بأرقامها الإجمالية (GetFormData) من غير بيانات العاملين ' + JSON.stringify(D).slice(0, 700)); }
ok(/runExplore\([\s\S]{0,300}\brin: JOBD\.rin\b/.test((await import('node:fs')).readFileSync(new URL('./vat_return.mjs', import.meta.url), 'utf8')), 'رقم التسجيل بيوصل للاستكشاف كامل (مش آخر 4)');
ok(Y2.pages.filter((p) => p.via === 'kpi').length === 3 && !m2.st.ev.some((e) => /^paytile:k/.test(e)), 'كروت المؤشرات اتسجلت من غير ضغط');
ok(Y2.logout && Y2.logout.verified === 'yes' && m2.st.payLogoff === 1 && S2.logout.verified === 'yes', 'خروج من الاتنين');
const txt2 = r2.out + fs.readFileSync(path.join(out2, 'explore.json'), 'utf8');
ok(![...VALUES, SECRET.company, SECRET.ca].some((v) => txt2.includes(v)), 'مفيش قيم سرية (ولا اسم المنشأة ولا رقم حساب التعاقد)');
ok(m2.st.violations.length === 0 && m2.st.writes.every((w) => w.ent === 'UnlockObjects') && (m2.st.gets || []).length >= 10, 'قراءة بس: ولا كتابة غير UnlockObjects · GET مباشر ' + (m2.st.gets || []).length);
console.log('  ⏱ site ' + S2.ms + ' ms ' + JSON.stringify(S2.tm) + ' · pay ' + Y2.ms + ' ms ' + JSON.stringify(Y2.tm));
fs.rmSync(out2, { recursive: true, force: true });

};
const sec2 = async () => {
// ── (964) المرحلة A: payform=U001:1126 (+ payprobe) — بنية نموذج المرتبات من غير حفظ ──
for (const probe of [false, true]) {
  console.log('▶ payform U001:1126' + (probe ? ' + payprobe' : ''));
  const m3 = await startMock({ mode: 'ok', paySso: true, payForm: true });
  const out3 = fs.mkdtempSync(path.join(os.tmpdir(), 'explore-f-'));
  const r3 = await new Promise((done) => { const p = spawn(process.execPath, [path.join(HERE, 'portal_explore.mjs')], { env: { ...process.env, VAT_DRY: '1', VAT_DRY_SITE: m3.site, VAT_DRY_PAYROLL: m3.pay, ETA_USER: SECRET.user, ETA_PASS: SECRET.pw, OUT_DIR: out3, EXPLORE_DEEP: '1', EXPLORE_MINUTES: '4', EXPLORE_PAYFORM: 'U001:1126', EXPLORE_PAYPROBE: probe ? '1' : '0' }, stdio: ['ignore', 'pipe', 'pipe'] }); let o = ''; p.stdout.on('data', (d) => (o += d)); p.stderr.on('data', (d) => (o += d)); p.on('exit', (code) => done({ code, out: o })); });
  await m3.close();
  if (process.env.VAT_DEBUG) console.log(r3.out.slice(0, 8000));
  const J3 = JSON.parse(fs.readFileSync(path.join(out3, 'explore.json'), 'utf8')), F = ((J3.portals.pay || {}).payform) || {};
  const emp = (F.tabs || []).flatMap((t) => t.tables || []).find((t) => t.model === 'ZU001_EMPModel');
  ok(r3.code === 0 && F.hash && /Form/.test(F.hash) && !F.stop && F.steps.includes('closed'), 'النموذج اتفتح واتقفل ' + JSON.stringify({ c: r3.code, h: F.hash, st: F.stop, s: F.steps, e: F.err }));
  ok(F.choose && F.choose.opts.some((x) => /U001/.test(x)), '«اختر النموذج» اتسجّل ' + JSON.stringify(F.choose && F.choose.opts));
  ok(emp && emp.cols.length === 8 && emp.cols.some((c) => c.p === 'NATIONAL_ID' && /القومي/.test(c.l)) && emp.toolbar.includes('delete'), 'جدول العاملين: العناوين + مسارات الربط + أدوات الجدول ' + JSON.stringify(emp && emp.cols.map((c) => c.p)));
  ok((F.tabs || []).some((t) => t.upload && t.upload.inputs.some((i) => i.acc === '.csv')) && (F.tabs || []).some((t) => t.skipped === 'attach') && !m3.st.ev.some((e) => /^pay_upload/.test(e)), 'نافذة الرفع اتسجلت (accept) واتقفلت من غير رفع + تبويب المرفقات اتساب ' + JSON.stringify((F.tabs || []).map((t) => t.tab + ':' + (t.skipped || (t.upload ? 'up' : '')))));
  ok(F.rules && F.rules['21'] && F.rules['01'] && Array.isArray(F.rules['01'].fd) && F.rules['01'].fd.some((g) => g.form === 'U001' && g.fields.A_040_TOT_TAX) && F.rules['01'].msgs.length >= 1, 'ردود القواعد 21/01: شكل FormData + الرسائل ' + JSON.stringify(F.rules && Object.keys(F.rules)));
  ok(F.template && F.template[0] && F.template[0].st === 200 && (F.template[0].xlsx || F.template[0].csv_head), 'القالب اتقرا (العناوين بس) ' + JSON.stringify(F.template && F.template[0] && { st: F.template[0].st, k: F.template[0].kb }));
  if (probe) ok(F.probe === 'captured' && F.would_save.some((w) => w.ops.some((o) => /FormBundles/.test(o.p) && o.StatusID === 'DRAFT' && o.fd)) && !m3.st.paySaved, '«حفظ المسودة» اتداس والطلب اتمنع قبل ما يتبعت — شكله اتسجل ' + JSON.stringify(F.would_save && F.would_save.map((w) => w.ops.map((o) => o.m + ' ' + o.p + ' ' + (o.StatusID || '')))));
  else ok(!F.probe && !m3.st.ev.includes('pay_save'), 'من غير payprobe: زرار الحفظ ما اتداسش');
  const txt3 = r3.out + fs.readFileSync(path.join(out3, 'explore.json'), 'utf8');
  ok(![...VALUES, SECRET.company].some((v) => txt3.includes(v)) && !txt3.includes('موظف تجريبي'), 'مفيش قيم سرية (ولا الموقّع ولا أسماء الموظفين)');
  ok(m3.st.violations.length === 0 && m3.st.writes.every((w) => w.ent === 'UnlockObjects' || (w.ent === 'FormBundleRules' && ['21', '01'].includes(w.rid))) && !m3.st.paySaved && !m3.st.ev.includes('submit_click') && !m3.st.atk.length, 'الكتابة: القواعد 21/01 + UnlockObjects بس — ولا حفظ ولا تقديم ' + JSON.stringify(m3.st.writes.map((w) => w.ent + (w.rid || ''))));
  fs.rmSync(out3, { recursive: true, force: true });
}
};
const sec3 = async () => {
// ── (964 · تصميم 26/12) منصة بوابة الممول (workspace) — قراءة بس: SSO · «تنويه» من غير تعليم المربع · القايمة والمنسدلة · المطالبات وحالة السداد (آخر 4) · روابط/زراير التحويل · مفيش كتابة ──
{
  console.log('▶ workspace (منصة بوابة الممول)');
  const m4 = await startMock({ mode: 'ok', paySso: true });
  const out4 = fs.mkdtempSync(path.join(os.tmpdir(), 'explore-w-'));
  const r4 = await new Promise((done) => { const p = spawn(process.execPath, [path.join(HERE, 'portal_explore.mjs')], { env: { ...process.env, VAT_DRY: '1', VAT_DRY_SITE: m4.site, VAT_DRY_PAYROLL: m4.pay, VAT_DRY_WS: m4.ws, EXPLORE_RIN: SECRET.rin, ETA_USER: SECRET.user, ETA_PASS: SECRET.pw, OUT_DIR: out4, EXPLORE_PAYROLL: '0', EXPLORE_CATALOG: '0', EXPLORE_MINUTES: '4' }, stdio: ['ignore', 'pipe', 'pipe'] }); let o = ''; p.stdout.on('data', (d) => (o += d)); p.stderr.on('data', (d) => (o += d)); p.on('exit', (code) => done({ code, out: o })); });
  await m4.close();
  if (process.env.VAT_DEBUG) console.log(r4.out.slice(0, 8000));
  const J4 = JSON.parse(fs.readFileSync(path.join(out4, 'explore.json'), 'utf8')), P4 = J4.portals.ws || {}, W = P4.ws || {}, A = W.agg || {};
  ok(r4.code === 0 && P4.sso === 'carried' && P4.login.st === 'sso' && m4.st.wsAuth >= 1, 'SSO اتنقل (OIDC بنفس جلسة Keycloak) ' + JSON.stringify({ c: r4.code, sso: P4.sso, l: P4.login, e: J4.errors }));
  ok(/منصة بوابة الممول/.test(W.title || ''), 'اسم الموقع من العنوان: ' + W.title);
  ok(W.notice && W.notice.seen && W.notice.closed && W.notice.by === 'close-button' && /تنويه/.test(W.notice.title) && W.notice.checks.length === 1 && m4.st.wsNotice && m4.st.wsNotice.ticked === false, '«تنويه» اتقفلت بـ«إغلاق» من غير تعليم المربع ' + JSON.stringify(W.notice) + ' ' + JSON.stringify(m4.st.wsNotice));
  ok(W.menu_opened && W.menu_opened.some((x) => /الإقرارات/.test(x)) && W.menu.some((l) => /رصيد الممول/.test(l.t)) && W.menu.some((l) => /الطعون/.test(l.t)), 'القايمة والمنسدلة «الإقرارات» ' + JSON.stringify(W.menu_opened));
  ok(P4.pages.length >= 5 && P4.pages.some((p) => /balance/.test(p.path || '')) && !m4.st.wsGets.includes('/workspace/prepay'), 'صفحات القايمة اتزارت (GET) — و«السداد تحت الحساب» لأ (' + P4.pages.length + ')');
  ok(W.company && /company\/:id/.test(W.company.path || '') && W.company.buttons.some((b) => /توحيد احتساب ضريبة المرتبات/.test(b)), 'صفحة الشركة + زرار منظومة المرتبات ' + JSON.stringify(W.company && W.company.path));
  const hp = (W.handoff_click || []).find((h) => /توحيد احتساب/.test(h.t)), hr = (W.handoff_click || []).find((h) => /^الخدمات الضريبية$/.test(h.t) && h.via === 'click');
  ok(hp && hp.nav.some((n) => n.host === 'pay' && /ZMCF_PAYROLL/.test(n.p) && n.q.includes('sap-client')) && !m4.st.payOpen, 'زرار المرتبات ⇒ التحويل اتسجّل (منظومة المرتبات) والتنقّل اتمنع ' + JSON.stringify(hp));
  ok(hr && hr.nav.some((n) => n.host === 'site' && /ZETA_MCFAPP/.test(n.p)), 'زرار «الخدمات الضريبية» ⇒ موقع الإقرارات ' + JSON.stringify(hr));
  ok((W.handoff || []).some((h) => h.host === 'site') && (W.handoff || []).some((h) => /الفواتير/.test(h.t)), 'روابط التحويل في القايمة ' + JSON.stringify(W.handoff));
  ok(A.claims && A.claims.n === 3 && A.claims.unpaid === 1 && A.claims.sums.amount === 16623.25 && A.claims.list.every((c) => /^…\d{4}$/.test(c.no)) && A.claims.by_status['غير مسدد'] === 1 && A.claims.by_type['ضريبة المرتبات'] === 2, 'المطالبات: العدد/غير المسدد/الإجمالي/الحالة/النوع (الرقم آخر 4 بس) ' + JSON.stringify(A.claims && { n: A.claims.n, u: A.claims.unpaid, s: A.claims.sums, b: A.claims.by_status }));
  ok(A.subscriptions && A.subscriptions.n === 2 && A.subscriptions.next_end === '2027-01-31' && A.notifications && A.notifications.unread === 1 && A.balance && A.balance.n === 1, 'الاشتراكات (الانتهاء) + الإشعارات (غير المقروء) + الرصيد ' + JSON.stringify({ s: A.subscriptions && A.subscriptions.next_end, u: A.notifications && A.notifications.unread }));
  ok(W.api && W.api.some((a) => a.cls === 'claims' && a.keys.includes('paymentStatus')), 'شكل ردود الـAPI ' + JSON.stringify((W.api || []).map((a) => a.p + ':' + a.cls)));
  ok(!m4.st.atk.length && J4.blocked_writes.some((b) => b.host === 'ws' && /track/.test(b.p)) && W.writes_blocked >= 1, 'POST التتبّع اتمنع · مفيش كتابة وصلت ' + JSON.stringify(m4.st.atk));
  const txt4 = r4.out + fs.readFileSync(path.join(out4, 'explore.json'), 'utf8');
  const LK = [...VALUES, SECRET.company, 'CLM-2026-00012345', '00012399', 'owner.mock@example.com', 'CMPX77AB'].filter((v) => txt4.includes(v));
  ok(!LK.length, 'leak: ' + LK.map((v) => String(v).slice(0, 3) + '…'));
  ok(!LK.length, 'مفيش اسم الشركة/أرقام المطالبات كاملة/الإيميل/معرّف الشركة في المخرجات');
  fs.rmSync(out4, { recursive: true, force: true });
}
};
const sec4 = async (L5) => {
// ── (975) شكل المنصة الحقيقي: البيانات من نطاق تاني (sp.workspace) + الشركات كروت من غير روابط (مهمة 90: «ممنوع الدخول») ──
for (const open of L5) {
  console.log('▶ workspace sp ' + (open === 'dead' ? 'ما بيردش' : open === 'late' ? 'رد بعد إعادة التحميل' : open === 'real' ? 'الشكل الحقيقي' : open ? 'مسموح' : 'ممنوع'));
  const m5 = await startMock({ mode: 'ok', paySso: true, wsSp: open === 'real' ? 'real' : true, wsDead: open === 'dead' ? true : open === 'late' ? 1 : 0 }), out5 = fs.mkdtempSync(path.join(os.tmpdir(), 'explore-sp-'));
  const r5 = await new Promise((done) => { const p = spawn(process.execPath, [path.join(HERE, 'portal_explore.mjs')], { env: { ...process.env, VAT_DRY: '1', VAT_DRY_SITE: m5.site, VAT_DRY_PAYROLL: m5.pay, VAT_DRY_WS: m5.ws, VAT_DRY_WS_API: open ? '127.0.0.4' : '', EXPLORE_RIN: SECRET.rin, ETA_USER: SECRET.user, ETA_PASS: SECRET.pw, OUT_DIR: out5, EXPLORE_PAYROLL: '0', EXPLORE_CATALOG: '0', EXPLORE_MINUTES: '4' }, stdio: ['ignore', 'pipe', 'pipe'] }); let o = ''; p.stdout.on('data', (d) => (o += d)); p.stderr.on('data', (d) => (o += d)); p.on('exit', (code) => done({ code, out: o })); });
  await m5.close(); const tx = fs.readFileSync(path.join(out5, 'explore.json'), 'utf8'), W = ((JSON.parse(tx).portals.ws) || {}).ws || {}, A = W.agg || {};
  if (open === 'real') { const q = ((A.claims || {}).list || []).find((x) => x.pr); ok(q && q.pr[0].who === 'other' && q.pr[0].t4 === '…8777' && q.pr[0].at === '2026-12-20' && q.pr[0].amt === 100 && !tx.includes('999888777') && (A.claims.prk || []).includes('receipt_number'), '(5016) إخطار السداد من جوه المطالبة: مين وامتى وكام ' + JSON.stringify(q && q.pr)); }
  if (process.env.VAT_DEBUG) console.log(JSON.stringify(W, null, 1).slice(0, 5000));
  if (open === 'dead') ok(W.api_down === true && !A.claims && (W.fail || []).length > 0 && r5.code === 0, 'سيرفر البيانات ما ردّش ⇒ السبب متسجّل ' + JSON.stringify([W.api_down, W.api_try, W.fail])); else if (open === 'late') ok(!W.api_down && W.api_try && W.api_try.length === 1 && A.claims && A.claims.n === 2, 'رد بعد إعادة التحميل ⇒ المطالبات اتقرت ' + JSON.stringify([W.api_try, A.claims && A.claims.n]));
  else if (open) {
    ok(W.company_how === 'button' && /company\/:id/.test((W.company || {}).path || ''), 'الشركة اتختارت برقم التسجيل من الكارت ' + JSON.stringify([W.company_how, W.company_why, W.company && W.company.path]));
    if (open === 'real') { const pr = (W.pays || {})['payment-receipt'] || {}, L0 = pr.list || []; ok(pr.st === 200 && pr.n === 2 && L0[0] && L0[0].who === 'self' && L0[1] && L0[1].who === 'other' && L0[1].t4 === '…1222' && L0[1].tot === 3000 && L0[1].pf === '2026-11-01' && W.pays['payment-request'].n === 0 && !/555111222/.test(JSON.stringify(W.pays)), '(5015) إخطارات السداد: صفحتين + مين دفع (الشركة/غيرها) من غير الرقم الكامل ' + JSON.stringify(W.pays)); }
    if (open === 'real') { const c = A.claims || {}; const v3 = (c.list || []).find((x) => /مضاف/.test(x.type || '')) || {}; ok(v3.cn === '7700112233' && v3.pf === '2026-11-01' && v3.pt === '2026-11-30' && v3.pp === 1 && v3.amount === 9000.5 && v3.rt === 'القيمة المضافة', '(981) مطالبة القيمة المضافة ظهرت بخانات الطباعة ' + JSON.stringify([v3, W.claims_pages && W.claims_pages.var]));
      ok(c.n === 24 && c.unpaid === 23 && c.sums.amount === 11300.5 && c.sums.paid === 160 && c.list.filter((x) => x.exp).length === 3 && c.list.some((x) => /الشهداء/.test(x.item || '')) && W.claims_pages && W.claims_pages.pages === 2, 'المطالبات بالشكل الحقيقي: كل الصفحات + المتبقي + البند ' + JSON.stringify([c.n, c.unpaid, c.sums, W.claims_pages, (c.list || [])[0]])); }
    else ok(A.claims && A.claims.n === 2 && A.claims.unpaid === 1 && A.claims.sums.amount === 1622.75 && (W.company_tabs || []).some((t) => /المطالبات/.test(t)) && !(W.company_tabs || []).some((t) => /^سداد/.test(t)), 'المطالبات اتقرت من نطاق البيانات ' + JSON.stringify([A.claims && A.claims.n, W.company_tabs]));
    ok((W.net || []).some((x) => /^GET .*claims 200/.test(x)) && (W.write_paths || []).some((x) => /track/.test(x)), 'نداءات المنصة متسجّلة ' + JSON.stringify([W.net, W.write_paths]));
  } else ok(!A.claims && (W.hosts_seen || W.brand) && r5.code === 0, 'النطاق ممنوع ⇒ المطالبات «ما اتقرتش» مش صفر');
  ok(!m5.st.atk.length, 'ولا كتابة/سداد/حذف وصل ' + JSON.stringify(m5.st.atk));
  const lk = [SECRET.rin, ...(open && open !== 'dead' ? [SECRET.company] : []), '00012399', 'CMPX77AB', '555111222', 'شركة تانية'].filter((v) => (r5.out + tx).includes(v)); ok(!lk.length, 'مفيش تسريب ' + lk.length + ' ' + lk.map((v) => v.slice(0, 3)));
  fs.rmSync(out5, { recursive: true, force: true });
}
};
await Promise.all([sec0(), sec1(), sec2(), sec3(), sec4([true, false, 'real']), sec4(['dead', 'late'])]);
// (976 · مهمة 104) رقم التسجيل كقيمة رقمية في رد المنصة ⇒ التقرير يفضل JSON سليم والرقم متخفي، ومن غير ما يتجمع كمبلغ
{ const t = spawn(process.execPath, ['--input-type=module', '-e', "const X = await import(" + JSON.stringify(path.join(HERE, 'portal_explore.mjs')) + "); const g = X.aggGeneric([{ tax_id: 123456789, balance: 10 }]); const o = await X.runExplore({ chromium: { launch: async () => { throw new Error('no-browser'); }, launchPersistentContext: async () => { throw new Error('no-browser'); } }, user: 'uuuuuu', pw: 'pppppp', log: () => {}, opts: { rin: '123456789', ws: false } }); const d = X.scrubDeep({ a: 123456789, b: ['x123456789y', 5, null, true], c: { tax_id: 123456789 } }); process.stdout.write('RES' + JSON.stringify({ g, d, k: !!o.report }));"], { env: { ...process.env, VAT_DRY: '1' } }); let o = ''; t.stdout.on('data', (d) => (o += d)); t.stderr.on('data', (d) => (o += d)); await new Promise((r) => t.on('exit', r)); let j = null; try { j = JSON.parse(o.split('RES')[1]); } catch { /* */ }
  ok(j && j.k && j.d.a === '***' && j.d.b[0] === 'x***y' && j.d.b[1] === 5 && j.d.b[3] === true && j.d.c.tax_id === '***' && j.g.sums.balance === 10 && j.g.sums.tax_id === undefined, 'السر الرقمي بيتخفي من غير ما يكسر التقرير ' + (j ? JSON.stringify(j.d) : o.slice(0, 300))); }
{ const src = fs.readFileSync(path.join(HERE, 'portal_explore.mjs'), 'utf8'); ok(/const WS_REAL = \['workspace\.eta\.gov\.eg', 'sp\.workspace\.eta\.gov\.eg'\];/.test(src), 'النطاقات الحقيقية: المنصة + نطاق بياناتها بس'); }
console.log(fails ? `FAIL ${fails}/${n}` : `ALL OK (${n})`); process.exit(fails ? 1 : 0);
