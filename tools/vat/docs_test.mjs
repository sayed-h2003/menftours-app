// (V4.984) اختبار المستندات من المواقع نفسها ضد الموقع الوهمي: runDocs (طباعة المطالبة من نافذة المنصة + PDF إقرار المرتبات) + إجماليات الإقرارات من الـPDF في الاستكشاف — ولا كتابة ولا طلب سداد وصل السيرفر
//  PW_MODULE=<playwright>/index.js PDFJS_MODULE=<pdf.mjs> node tools/vat/docs_test.mjs
import { createRequire } from 'node:module'; import { startMock, SECRET } from './mock_site.mjs'; import { makePdfs } from './pdf_text_test.mjs';
const require = createRequire(import.meta.url), { chromium } = require(process.env.PW_MODULE || 'playwright'); let fails = 0, n = 0; const ok = (c, l) => { n++; console.log((c ? '  ✔ ' : '  ✖ ') + l); if (!c) fails++; };
const which = process.argv[2] || 'all', clean0 = (t) => ![SECRET.user, SECRET.pw, SECRET.acct, SECRET.rin, SECRET.company, 'CMPX77AB'].some((v) => t.includes(v));
if (which === 'all') {   // كل قسم عملية لوحدها (روابط الموقع الوهمي بتتقري من البيئة وقت التحميل) وبيشتغلوا مع بعض
  const { spawn } = await import('node:child_process'); const R = await Promise.all(['docs', 'nopdf', 'filed', 'filedoff', 'e2e', 'e2efail'].map((k) => new Promise((d) => { const p = spawn(process.execPath, [process.argv[1], k], { env: process.env }); let o = ''; p.stdout.on('data', (x) => { o += x; }); p.stderr.on('data', (x) => { o += x; }); p.on('close', (c) => d([c, o])); })));
  for (const [, o] of R) process.stdout.write(o); const bad = R.filter(([c]) => c).length, tot = (R.map((x) => x[1]).join('').match(/^ {2}[✔✖]/gm) || []).length; console.log(bad ? '✖ docs_test: فشل ' + bad + ' قسم' : '✔ docs_test: ' + tot); process.exit(bad ? 1 : 0);
}
if (/^e2e/.test(which)) {   // المهمة كاملة: vat_return.mjs (kind=docs) ⇒ مخزن خاص + رابط موقّع نسبي في التقرير + كنس القديم
  const { spawn } = await import('node:child_process'), bad = which === 'e2efail'; const m = await startMock({ mode: bad ? 'badpw' : 'ok', paySso: true, wsSp: true, wsDocs: true, payPdf: () => '%PDF-1.4 x', docs: { claims: ['CLM-3002', 'CLM-8881'], filed: ['PYM1:1026', 'U001:1026'] } });
  const r = await new Promise((d) => { const p = spawn(process.execPath, [new URL('./vat_return.mjs', import.meta.url).pathname], { env: { ...process.env, SB_URL: 'http://127.0.0.1:' + m.port, SB_KEY: 'mock-service-key', JOB_ID: '984', VAT_DRY: '1', VAT_DRY_SITE: m.site, VAT_DRY_PAYROLL: m.pay, VAT_DRY_WS: m.ws, VAT_DRY_WS_API: '127.0.0.4', GITHUB_ACTIONS: '' } }); let o = ''; p.stdout.on('data', (x) => { o += x; }); p.stderr.on('data', (x) => { o += x; }); p.on('close', (code) => d({ code, o })); }); await m.close();
  const f = m.st.done || {}, D = (((f.p_report || {}).docs || {}).docs) || [], S = m.st.sto || { put: [], del: [] }; if (process.env.VAT_DEBUG) console.log(r.o, JSON.stringify(f, null, 1));
  if (!bad) {
    ok(f.p_st === 'done' && D.length === 3 && D[0].ok && /^\/object\/sign\/txp-tmp\/\d{13}-[0-9a-f-]{36}\.pdf\?token=/.test(D[0].url) && Date.parse(D[0].exp) > Date.now() + 5 * 3600e3, 'المهمة نجحت ورابط الملف نسبي وبمدة ' + JSON.stringify(D[0]).slice(0, 120));
    ok(D[1].why === 'paid' && !D[1].url && D[2].why === 'not-found' && /ملفات جاهزة 1 من 3/.test(f.p_sum), 'السبب لكل ملف ما اتجابش · ' + f.p_sum); ok(S.put.length === 1 && S.put[0][1] === '%PDF-', 'اترفع المخزن الخاص بس (' + S.put.length + ')'); ok(S.del.length === 1 && S.del[0].startsWith('1700000000000'), 'الملفات الأقدم من 6 ساعات بس اتمسحت');
    ok(!JSON.stringify(f).includes('b64') && !JSON.stringify(f).includes('CLM-3002') && !JSON.stringify((f.p_report || {}).docs).includes('127.0.0.1:' + m.port), 'مفيش ملف ولا رقم مطالبة كامل ولا عنوان القاعدة في التقرير');
  } else ok(f.p_st === 'failed' && f.p_stop === 'login_failed' && !S.put.length && !D.some((d) => d.ok), 'الدخول اترفض ⇒ login_failed (بيتحسب في قفل الحساب) ' + f.p_stop);
  ok(clean0(r.o + JSON.stringify(f)) && !m.st.atk.length && m.st.violations.length === 0, 'ولا كتابة ولا سر'); process.exit(fails ? 1 : 0);
}
const PD = await makePdfs(chromium);
const m = await startMock({ mode: 'ok', paySso: true, wsSp: true, wsDocs: which === 'docs' || which === 'nopdf', noPdf: which === 'nopdf', payPdf: (id) => (which === 'filedoff' ? PD.image : PD.lines) });
Object.assign(process.env, { VAT_DRY: '1', VAT_DRY_SITE: m.site, VAT_DRY_PAYROLL: m.pay, VAT_DRY_WS: m.ws, VAT_DRY_WS_API: '127.0.0.4' });
const X = await import('./portal_explore.mjs'), L = [], log = (x) => { L.push(String(x)); if (process.env.VAT_DEBUG) console.log('   ·', x); };
const base = { chromium, user: SECRET.user, pw: SECRET.pw, log }, clean = clean0;
if (which === 'docs' || which === 'nopdf') {
  const claims = which === 'docs' ? ['CLM-3002', 'CLM-3777', '7700112233', 'CLM-8881', 'CLM-8882', 'CLM-0000'] : ['CLM-3002'];
  const o = await X.runDocs({ ...base, opts: { rin: SECRET.rin, claims, filed: which === 'docs' ? [{ t: 'PYM1', p: '1026' }, { t: 'U001', p: '0119' }] : [], minutes: 4 } }), D = o.docs, txt = (i) => Buffer.from(D[i].b64 || '', 'base64').toString('latin1');
  if (process.env.VAT_DEBUG) console.log(JSON.stringify({ ...o, docs: D.map((d) => ({ ...d, b64: d.b64 && d.b64.length })) }));
  if (which === 'docs') {
    ok(D.length === 8 && D.every((d, i) => d.i === i) && o.login.st === 'ok', 'كل مستند ليه نتيجة بترتيب الطلب (' + D.length + ')');
    ok(D[0].ok && /claim CLM-3002/.test(txt(0)), 'مطالبة في أول صفحة ⇒ PDF المنصة نفسه'); ok(D[1].ok && /claim CLM-3777/.test(txt(1)), 'مطالبة في الصفحة التانية ⇒ نفس الصف الصح'); ok(D[2].ok && /claim 7700112233/.test(txt(2)), 'مطالبة ق.م (فلتر نوع الضريبة) ⇒ PDF');
    ok(D[3].why === 'paid' && D[4].why === 'expired' && D[5].why === 'not-found', 'مسددة/منتهية/مش موجودة ⇒ السبب من غير ضغط ' + [D[3].why, D[4].why, D[5].why]);
    ok(D[6].ok && D[6].len > 1000 && D[7].why === 'not-found', 'PDF إقرار المرتبات المقدَّم من الموقع + فترة مش مقدَّمة ⇒ not-found ' + [D[6].len, D[7].why]);
    ok((m.st.inquire || []).join() === 'CLM-3002,CLM-3777,7700112233' && m.st.logo >= 1, 'نافذة الطباعة = GET inquire للمطالبة المطلوبة بس · الشعار اتحمّل'); ok(o.denied.some((p) => /payment-request/.test(p)), 'القراءة على مسارات السداد ممنوعة كمان ' + o.denied[0]);
    ok(m.st.logoff >= 1 && o.logout && o.logout.verified === 'yes', 'الخروج اتأكد');
    const U = (p) => new URL('https://sp.workspace.eta.gov.eg/api' + p), G = { nos: ['A1'] }; ok(!X.docsDeny(U('/company/1/payment'), G) && !X.docsDeny(U('/company/1/payment/A1/inquire'), G) && ['/company/1/payment/B2/inquire', '/company/1/payment-request', '/company/1/payment-request/9/resume', '/payment-transaction/create', '/company/1/payment-claim', '/company/1/down-payment'].every((p) => X.docsDeny(U(p), G)), 'docsDeny: القايمة وinquire المطلوبة بس');
  } else ok(D[0].why === 'no-pdf', 'المنصة ما عملتش ملف ⇒ no-pdf (مش نجاح كداب)');
  ok(!m.st.atk.length && m.st.violations.length === 0 && m.st.writes.every((w) => w.ent === 'UnlockObjects'), 'ولا كتابة ولا طلب سداد وصل السيرفر ' + JSON.stringify(m.st.atk).slice(0, 80)); ok(clean(JSON.stringify({ ...o, docs: D.map((d) => ({ ...d, b64: 0 })) }) + L.join('\n')), 'مفيش أسرار في النتيجة ولا السجل');
} else {
  const { report } = await X.runExplore({ ...base, opts: { payroll: true, payrollLogin: true, rows: false, minutes: 4, deep: true, rin: SECRET.rin, ws: false } }), F = (((report.portals || {}).pay || {}).deep || {}).filed || {}, a = F.all || []; if (process.env.VAT_DEBUG) console.log(JSON.stringify(F).slice(0, 3000));
  if (which === 'filed') ok(a.length === 2 && a.every((x) => x.d && x.d.n === 14 && x.d.pay === 47140 && x.d.ins === 10576 && x.d.tax === 1250.5) && F.pdf.ok === 2 && !F.ui, 'إجماليات الإقرارات من PDF الموقع ⇒ الجدول ' + JSON.stringify(a[0]));
  else ok(a.length === 2 && a.every((x) => !x.d && x.dw === 'image-only') && F.pdf.why['image-only'] === 2 && Array.isArray(F.probe), 'ملف صورة ⇒ السبب في كل صف + التجارب التانية لسه شغالة ' + JSON.stringify(a[0]));
  const S = JSON.stringify(F.pdf.sample); ok(F.pdf.sample[a[0].type] && !/سلطان|مرزوق|البرتقال|\d{8}/.test(JSON.stringify(report)), 'العينة المتخفية رجعت من غير اسم/رقم قومي ' + S.slice(0, 160)); ok(!m.st.atk.length && m.st.violations.length === 0 && m.st.writes.every((w) => w.ent === 'UnlockObjects'), 'قراءة بس');
}
await m.close(); if (fails) console.log('✖ ' + which + ': ' + fails + '/' + n); process.exit(fails ? 1 : 0);
