#!/usr/bin/env node
// اختبار bank_balance.mjs محلياً ضد بنك + قاعدة وهميين — من غير أي اتصال حقيقي.
// الاستخدام: PW_MODULE=/opt/node-tools/node_modules/playwright/index.js node tools/bm/bm_balance_dryrun.mjs
// بيثبت: الدخول ⇒ قراءة الأرصدة ⇒ bm_balance_store وصلته القيم الحقيقية الصح · الخروج بيتنادى ويتأكد ·
//        بيانات الدخول/أرقام الحسابات/الأرصدة/الـcif/التوكن مش في stdout ولا في التقرير · الحارس بيمنع POST غير مسموح.
import { spawn } from 'node:child_process';
import http from 'node:http';
import path from 'node:path';

const HERE = path.dirname(new URL(import.meta.url).pathname);
const USER = 'inquiry_user_7781', PW = 'S3cr3t-Pw-9931', TOKEN = 'eyJTOKENabcdef0123456789xyz', CIF = '55012345';
// قيم «حقيقية» مميزة علشان نتأكد إنها ما تظهرش في المخرجات لكن توصل للـstore
const ACCTS = [
  { accountNumber: '0124900111222', currency: 'EGP', accountName: 'Main Operating AP', branchCode: '0149', total: 1234567.89, avail: 1200000.5, unc: 34567.39 },
  { accountNumber: '0124900333444', currency: 'USD', accountName: 'USD Pool XZ', branchCode: '0149', total: 98765.43, avail: 98765.43, unc: 0 },
];
// قيم حساسة فعلية (نتجاهل التافه زي '0' اللي بيظهر طبيعي في العدّادات/الأكواد)
const TXS = [{ transferId: 'TRF88001234', amount: 45000.75, currency: 'EGP', fromAccount: '0124900111222', toAccount: '9988776655443', toAccountName: 'Beneficiary Qwerty', transferDate: '2026-12-10T10:00:00', status: 'COMPLETED', maker: { userName: 'maker_zz91' } }];
const SECRET_STRINGS = [...new Set([USER, PW, TOKEN, CIF, 'TRF88001234', '9988776655443', 'Beneficiary Qwerty', 'maker_zz91', '45000.75', 'TIN777001', '5544332211009', 'Inside Beneficiary Zxcv', '3210.5', ...ACCTS.flatMap((a) => [a.accountNumber, a.accountName, String(a.total), String(a.avail), String(a.unc), '1,234,567.89'])])].filter((v) => v.length >= 4 && !/^\d{1,3}$/.test(v));

let fails = 0;
const ok = (c, m) => { if (!c) { fails++; console.log('  ✖ ' + m); } else console.log('  ✔ ' + m); };

const fresh = () => ({ tokenLive: false, logout: 0, store: null, finish: null, jobStart: 0, violations: [], detailCalls: 0, summaryCalls: 0, alive: 0, stopAt: 0 });
let st = fresh();   // (V4.878) سيناريوهات: عادي · يدوي (nav:false) · إيقاف من المستخدم

const SPA = (origin) => `<!doctype html><html dir="rtl"><head><meta charset="utf-8"><title>BM mock</title></head><body><div id="app"></div>
<script>
const api=(m,p,b,h)=>fetch(p,{method:m,headers:Object.assign({'Content-Type':'application/json'},h||{}),body:b?JSON.stringify(b):undefined})
  .then(r=>{if(r.status===401){sessionStorage.clear();render();return null;}return r.json().catch(()=>null);}).catch(()=>null);
const tok=()=>sessionStorage.getItem('t')||'';
const prot=()=>({Authorization:'Bearer '+tok(),'x-form-id':'FRM-ACC-001','x-locale':'ar','transactiontype':'INQ','queuable':'false'});
function render(){const a=document.getElementById('app');
  if(!tok()){a.innerHTML='<form id="f"><input name="username" type="text" autocomplete="username"><input name="password" type="password"><button type="submit">Login</button></form>';
    document.getElementById('f').onsubmit=async(e)=>{e.preventDefault();const fd=new FormData(e.target);
      const r=await fetch('/api/corporate/authentication/auth',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:fd.get('username'),password:fd.get('password'),userType:'inquiry'})});
      const j=await r.json().catch(()=>({}));if(j&&j.token){sessionStorage.setItem('t',j.token);sessionStorage.setItem('cif',j.cif);render();}};
    return;}
  a.innerHTML='<h1>الرئيسية</h1><a id="transfers-icon" href="#" onclick="return showT()">تحويلات</a>'
    +'<div id="tnav" style="display:none"><a id="dashboard-sidenav-transfers-history-lable" href="#" onclick="return showTabs()">التحويلات المكتملة</a>'
    +'<a id="dashboard-sidenav-new-transfer-lable" href="#" onclick="return newTr()">تحويل جديد</a></div>'
    +'<div id="ttabs" style="display:none"><div id="bm-tab-header-2"><div onclick="inTab()">داخل بنك مصر</div></div></div>';
  // (V4.871) فتح صفحة السجل بعنوانها المباشر (زي البنك الحقيقي: .../transfers-history/inside-bm) ⇒ التبويب بيتحمّل لوحده
  if (location.pathname.endsWith('transfers-history/inside-bm')) { showTabs(); inTab(); }
  // (632) صفحة المكتملة/محلية: صف ⇒ تفاصيل (GET) + قالب الإيصال المخفي زي البنك (receipt-container-hidden بارتفاع صفر)
  if (location.pathname.endsWith('transfers-history/outside-bm')) a.innerHTML+='<div id="bm-table-row-1"><div>1</div><div><div class="bm-text-xs" onclick="openDet(1)">OUT1</div></div></div><div id="bm-table-row-2"><div>2</div><div><div class="bm-text-xs" onclick="openDet(2)">OUT2</div></div></div><div id="det"></div>';
  // نداء محمي حقيقي علشان قالب الرؤوس يتلقط (PROTO)
  api('GET','/api/corporate/account/debit-account-summary/'+sessionStorage.getItem('cif'),null,prot());
  // محاولة POST ممنوع — المفروض الحارس يمنعها قبل ما توصل للسيرفر
  api('POST','/api/corporate/transfer/execute',{amount:1},prot());
}
async function openDet(n){var id='OUT'+n;await api('GET','/api/corporate/outside-transfer/transfers/'+id+'/details',null,prot());await api('GET','/api/corporate/outside-transfer/transfers/'+id+'/workflow-logs',null,prot());
  document.getElementById('det').innerHTML='<button>تحميل الإيصال</button><trx-outside-receipt><div class="receipt-container-hidden" style="position:absolute;top:-1000px;height:0;overflow:hidden"><iframe class="receipt-container-hidden"></iframe><div class="receipt-container" style="width:100%;min-height:790px;border:1px solid #333;font-family:sans-serif"><h3>بنك مصر — إيصال تحويل</h3><p>رقم المرجع FT123 · المبلغ 100.00 EGP · المستفيد Mock Beneficiary · الحالة مكتمل</p></div></div></trx-outside-receipt>';}
function showT(){document.getElementById('tnav').style.display='block';return false;}
function showTabs(){document.getElementById('ttabs').style.display='block';return false;}
function newTr(){api('POST','/api/corporate/transfer/new-execute',{amount:5},prot());return false;}
function inTab(){api('GET','/api/corporate/inside-transfer/transfers/within/history/'+sessionStorage.getItem('cif')+'?page=0&size=20',null,prot());}
render();
</script></body></html>`;

const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://127.0.0.1');
  const p = u.pathname;
  let body = '';
  req.on('data', (d) => (body += d));
  req.on('end', () => {
    const json = (code, o) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
    const html = (s) => { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(s); };
    const auth = String(req.headers.authorization || '');
    const live = st.tokenLive && auth.includes(TOKEN);
    const origin = 'http://127.0.0.1:' + server.address().port;

    // ===== Supabase RPC =====
    if (p === '/rest/v1/rpc/bm_balance_job_start' && req.method === 'POST') { st.jobStart++; let man = false; try { man = String(JSON.parse(body).p_run || '').startsWith('manual:'); } catch { /* */ } return json(200, { ok: true, id: 1, nav: !man, base: origin + '/corporate/login', label: 'mock', pages: {}, user: USER, pw: PW }); }
    // (V4.878) مراقب الإيقاف: في سيناريو الإيقاف بيرجع stop بعد ما الدخول يتم وملخّص الحسابات يتقري
    if (p === '/rest/v1/rpc/bm_job_alive' && req.method === 'POST') { st.alive++; const stp = !!(st.stopMode && st.tokenLive && st.summaryCalls >= 1); if (stp && !st.stopAt) st.stopAt = Date.now(); return json(200, { ok: true, stop: stp, st: 'running' }); }
    if (p === '/rest/v1/rpc/bm_rcpt_want' && req.method === 'POST') { st.want = (st.want || 0) + 1; return json(200, { ok: true, login: 3, rows: [{ kind: 'outside', id: 'OUT1', tab: 3 }] }); }
    if (p === '/rest/v1/rpc/bm_rcpt_put' && req.method === 'POST') { try { (st.puts = st.puts || []).push(JSON.parse(body)); } catch { /* */ } return json(200, { ok: true, ch: 1 }); }
    if (p.startsWith('/storage/v1/object/bm-rcpt/') && req.method === 'POST') { (st.up = st.up || []).push({ p: p.slice(27), n: body.length, head: body.slice(0, 5), ct: req.headers['content-type'] }); return json(200, { Key: p }); }
    if (/^\/api\/corporate\/outside-transfer\/transfers\/OUT[0-9]\/details$/.test(p) && req.method === 'GET') { if (!live) return json(401, { err: 'unauth' }); return json(200, { data: { id: p.split('/')[5], transactionId: 'FT123', reason: 'سداد فاتورة', createdBy: 'maker1', totalAmount: 105, status: 'COMPLETED' } }); }
    if (/^\/api\/corporate\/outside-transfer\/transfers\/OUT[0-9]\/workflow-logs$/.test(p) && req.method === 'GET') { if (!live) return json(401, { err: 'unauth' }); return json(200, { data: { workflowComment: 'ok', checkerDtoList: [{ userName: 'chk1', actionDate: '2026-12-13', secretField: 'zzz' }] } }); }
    if (p === '/rest/v1/rpc/bm_tx_store' && req.method === 'POST') { try { st.txstore = JSON.parse(body); } catch { st.txstore = null; } return json(200, { ok: true, seen: 1, new: 1, chg: 0 }); }
    if (p === '/rest/v1/rpc/bm_balance_store' && req.method === 'POST') { try { st.store = JSON.parse(body); } catch { st.store = null; } return json(200, { ok: true, seen: (st.store && st.store.p_rows || []).length, changed: (st.store && st.store.p_rows || []).length }); }
    if (p === '/rest/v1/rpc/bm_job_finish' && req.method === 'POST') { try { st.finish = JSON.parse(body); } catch { st.finish = null; } return json(200, { ok: true }); }

    // ===== صفحات البنك =====
    if (p === '/corporate/login' || p === '/' || p === '' || p.startsWith('/bmonlinebusiness/')) return html(SPA(origin));

    // ===== API البنك =====
    if (p === '/api/corporate/authentication/auth' && req.method === 'POST') { st.tokenLive = true; return json(200, { token: TOKEN, cif: CIF, companiesDetails: [{ cif: CIF }], displayName: 'Co' }); }
    if (/\/api\/corporate\/authentication\/(corp-logout|logout)/.test(p) && req.method === 'POST') { st.logout++; st.tokenLive = false; return json(200, { ok: true }); }
    if (p.startsWith('/api/corporate/account/debit-account-summary/')) { if (!live) return json(401, { err: 'unauth' }); st.summaryCalls++; return json(200, ACCTS.map((a) => ({ accountNumber: a.accountNumber, currency: a.currency, accountName: a.accountName, branchCode: a.branchCode, totalBalance: a.total, availableBalance: a.avail, uncollectedBalance: a.unc }))); }
    if (/^\/api\/corporate\/inside-transfer\/transfers\/within\/history\/\d+$/.test(p) && req.method === 'GET') { if (!live) return json(401, { err: 'unauth' }); st.navCalls = (st.navCalls || 0) + 1; return json(200, { data: { content: [{ transferId: 'TIN777001', amount: 3210.5, currency: 'EGP', fromAccount: '0124900111222', toAccount: '5544332211009', toAccountName: 'Inside Beneficiary Zxcv', status: 'COMPLETED', transferDate: '2026-12-13T09:00:00' }] } }); }
    if (/^\/api\/corporate\/inside-transfer\/transfers\/history\/inside\/\d+\/status\/HISTORY$/.test(p) && req.method === 'GET') { if (!live) return json(401, { err: 'unauth' }); st.txCalls = (st.txCalls || 0) + 1; return json(200, { content: TXS, totalElements: 1 }); }
    if (p === '/api/corporate/account/account-details' && req.method === 'POST') { if (!live) return json(401, { err: 'unauth' }); st.detailCalls++; let b = {}; try { b = JSON.parse(body); } catch { /* */ } const a = ACCTS.find((x) => x.accountNumber === b.accountNumber) || ACCTS[0]; return json(200, { accountNumber: a.accountNumber, totalBalance: a.total, availableBalance: a.avail, uncollectedBalance: a.unc, currency: a.currency, customerName: a.accountName, branchCode: a.branchCode }); }
    // أي نداء تحويل/دفع وصل = خرق للحارس
    if (req.method !== 'GET' && /transfer|payment|\/pay|execute/i.test(p)) { st.violations.push(req.method + ' ' + p); return json(200, { ok: true }); }
    if (p.startsWith('/api/')) { if (!live) return json(401, { err: 'unauth' }); return json(200, {}); }
    return json(404, { err: 'nf' });
  });
});

function run(port, extra) {
  return new Promise((done) => {
    const pr = spawn(process.execPath, [path.join(HERE, 'bank_balance.mjs')], {
      env: { ...process.env, ...(extra || {}), SB_URL: `http://127.0.0.1:${port}`, SB_KEY: 'mock-service-key', BM_DRY: '1', BM_TXSCAN_IN: '1', GITHUB_ACTIONS: '', PW_MODULE: process.env.PW_MODULE || '/opt/node-tools/node_modules/playwright/index.js' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let out = ''; pr.stdout.on('data', (d) => (out += d)); pr.stderr.on('data', (d) => (out += d));
    pr.on('exit', (code) => done({ code, out }));
  });
}

const main = async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  console.log('▶ bank_balance dry-run (mock بنك + قاعدة)');
  const { code, out } = await run(port);
  await new Promise((r) => server.close(r));

  const rows = (st.store && st.store.p_rows) || [];
  const repTxt = JSON.stringify(st.finish || {});
  const hitOut = SECRET_STRINGS.filter((v) => out.includes(v));
  const hitRep = SECRET_STRINGS.filter((v) => repTxt.includes(v));

  ok(st.jobStart === 1, 'bm_balance_job_start اتنادى مرة');
  ok(/login ok/.test(out), 'الدخول نجح');
  ok(st.summaryCalls >= 1, 'التطبيق نده ملخّص الحسابات وإحنا لقطناه');
  { const up = st.up || [], pu = (st.puts || []).find((x) => x.p_path); const d = (pu && pu.p_det) || {};
    ok(st.want === 1 && up.length === 1 && up[0].p === 'l3/outside/OUT1.pdf' && up[0].head === '%PDF-' && up[0].n > 1000 && up[0].ct === 'application/pdf', '(632) الإيصال الرسمي اتعمل PDF واترفع (' + JSON.stringify(up.map((x) => [x.p, x.n, x.head])) + ')');
    ok(pu && pu.p_kind === 'outside' && pu.p_id === 'OUT1' && d.ref === 'FT123' && d.by === 'maker1' && d.reason === 'سداد فاتورة' && d.appr && d.appr[0].userName === 'chk1' && !('secretField' in d.appr[0]), '(632) التفاصيل اتسجّلت (المرجع/المنفّذ/السبب/المصرّحين) ' + JSON.stringify(d)); }
  ok(st.detailCalls === 0, 'مفيش نداء account-details مبني بإيدينا — اعتمدنا على ملخّص التطبيق (' + st.detailCalls + ')');
  ok(st.finish && st.finish.p_report && st.finish.p_report.read && st.finish.p_report.read.observed === true, 'التقرير بيأكّد إن الملخّص اتلقط من التطبيق (observed)');
  { const tr = (st.txstore && st.txstore.p_rows) || [], ins = tr.find((x) => x.id === 'TIN777001');
    ok(st.navCalls >= 1 && ins && ins.kind === 'inside' && ins.amount === '3210.5' && ins.to_name === 'Inside Beneficiary Zxcv', '(V4.867) التنقّل في شاشات التحويلات التقط تحويل داخل بنك مصر من رد التطبيق نفسه (' + (st.navCalls || 0) + ')'); }
  { const tr = (st.txstore && st.txstore.p_rows) || []; ok(tr.length === 2 && tr[0].id === 'TRF88001234' && tr[0].amount === '45000.75' && tr[0].kind === 'inside' && tr[0].to_name === 'Beneficiary Qwerty', '(626) bm_tx_store وصله التحويل بحقوله (' + tr.length + ')'); }
  ok(rows.length === ACCTS.length, 'bm_balance_store وصله ' + ACCTS.length + ' صف (' + rows.length + ')');
  // القيم الحقيقية وصلت للـstore صح (العلق كمان)
  const r0 = rows.find((r) => r.account_no === ACCTS[0].accountNumber);
  ok(r0 && Number(r0.total) === ACCTS[0].total && Number(r0.available) === ACCTS[0].avail && Number(r0.uncollected) === ACCTS[0].unc, 'الأرقام (إجمالي/متاح/علق) وصلت للـstore صح');
  ok(r0 && r0.cif === CIF && r0.currency === 'EGP', 'cif + العملة في صف الـstore');
  ok(hitOut.length === 0, 'مفيش أي قيمة في stdout' + (hitOut.length ? ' (لقى ' + hitOut.length + ': ' + hitOut.slice(0, 3).join(',') + ')' : ''));
  ok(hitRep.length === 0, 'مفيش أي قيمة في التقرير' + (hitRep.length ? ' (لقى ' + hitRep.length + ')' : ''));
  ok(st.violations.length === 0, 'الحارس منع التحويل/الدفع (وصل للسيرفر: ' + JSON.stringify(st.violations) + ')');
  ok(st.logout >= 1 && /verified=yes/.test(out), 'الخروج اتنادى واتأكد');
  ok(/finish ok/.test(out), 'المهمة خلصت ok');
  { const tx = st.finish && st.finish.p_report && st.finish.p_report.tx; const h = tx && (tx.r || []).find((x) => x.k === 'inside' && x.s === 'HISTORY');
    ok(!!h && h.code === 200 && h.n === 1 && (h.keys || []).includes('amount') && (h.keys || []).includes('maker.userName'), 'فحص التحويلات (V4.863): الحالة + العدد + أسماء الحقول بس في التقرير');
    ok(st.txCalls === 1 && (tx.r || []).length === 10, 'فحص التحويلات: 10 نداءات GET بس (' + (tx && tx.r ? tx.r.length : 0) + ')'); }
  ok(st.finish && st.finish.p_report && st.finish.p_report.read && st.finish.p_report.read.st === 'ok', 'التقرير فيه read.st=ok (من غير قيم)');

  ok(st.alive >= 1, '(V4.878) مراقب الإيقاف بيسأل bm_job_alive (' + st.alive + ') ومن غير إيقاف كمّل عادي');

  // ── (V4.878) يدوي ⇒ من غير شاشات التحويلات (nav:false) · الباقي زي ما هو
  st = fresh(); await new Promise((r) => server.listen(port, '127.0.0.1', r));
  console.log('▶ يدوي (BM_RUN_PREFIX=manual:)');
  { const { code: c2, out: o2 } = await run(port, { BM_RUN_PREFIX: 'manual:', BM_ALIVE_MS: '1000' });
    ok(c2 === 0 && /txnav skipped \(manual\)/.test(o2) && !st.navCalls && /finish ok/.test(o2), 'يدوي: txNav اتخطّى (navCalls=' + (st.navCalls || 0) + ') والمهمة خلصت ok');
    ok(st.store && (st.store.p_rows || []).length === ACCTS.length && st.logout >= 1 && /verified=yes/.test(o2), 'يدوي: الأرصدة اتخزّنت + الخروج اتأكد'); }
  // ── (V4.878) إيقاف من المستخدم ⇒ الخطوة بتقف بسرعة + الخروج بيحصل ويتأكد + finish stopped/user + كود 10
  st = fresh(); st.stopMode = true;
  console.log('▶ إيقاف من المستخدم (bm_job_alive ⇒ stop)');
  { const t0 = Date.now(); const { code: c3, out: o3 } = await run(port, { BM_ALIVE_MS: '1000' }); const f = st.finish || {};
    ok(c3 === 10 && /stop requested by user/.test(o3), 'الإيقاف: السكربت شاف الطلب وخرج بكود 10 (' + c3 + ')');
    ok(f.p_st === 'stopped' && f.p_stop === 'user' && /^أوقفها المستخدم/.test(f.p_sum || ''), 'الإيقاف: bm_job_finish(stopped, user, «أوقفها المستخدم…») ' + JSON.stringify({ st: f.p_st, stop: f.p_stop, sum: f.p_sum }));
    ok(st.logout >= 1 && /logout http=200/.test(o3), 'الإيقاف: الخروج من البنك اتنادى (' + st.logout + ') ' + ((o3.match(/logout http=\S+ verified=\S+/) || [''])[0]));
    ok(!st.puts && !st.up, 'الإيقاف: الإيصالات ما اشتغلتش بعد الإيقاف');
    ok(st.stopAt && Date.now() - st.stopAt < 60000, 'الإيقاف: من الطلب للنهاية ' + Math.round((Date.now() - (st.stopAt || t0)) / 1000) + ' ث');
    const hit3 = SECRET_STRINGS.filter((v) => o3.includes(v) || JSON.stringify(f).includes(v)); ok(hit3.length === 0, 'الإيقاف: مفيش قيم في stdout/التقرير'); }
  await new Promise((r) => server.close(r));

  console.log(fails ? `\n✖ فشل ${fails}` : '\n✔ كل الفحوص نجحت');
  process.exit(fails ? 1 : 0);
};
main().catch((e) => { console.log('fatal', e); process.exit(1); });
