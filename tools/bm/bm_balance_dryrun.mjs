#!/usr/bin/env node
// اختبار bank_balance.mjs محلياً ضد بنك + قاعدة وهميين — من غير أي اتصال حقيقي.
// الاستخدام: PW_MODULE=/opt/node-tools/node_modules/playwright/index.js node tools/bm/bm_balance_dryrun.mjs
// بيثبت: الدخول ⇒ قراءة الأرصدة ⇒ bm_balance_store وصلته القيم الحقيقية الصح · الخروج بيتنادى ويتأكد ·
//        بيانات الدخول/أرقام الحسابات/الأرصدة/الـcif/التوكن مش في stdout ولا في التقرير · الحارس بيمنع POST غير مسموح.
import { spawn } from 'node:child_process';
import http from 'node:http';
import path from 'node:path'; import fs from 'node:fs'; import os from 'node:os';
import { DASH_JS } from './mock_bank.mjs';
import { stmtKey } from './bm_stmt_parse.mjs';
// (676) ملف كشف اصطناعي (xls BIFF) — نفس fixture اختبار القارئ؛ محتاج SheetJS (XLSX_MODULE / .bm_pw/node_modules/xlsx / xlsx). لو مش متاحة: سيناريوهات الكشف اللي محتاجة ملف بتتخطّى بوضوح (مش crash)
let fixtureFile = null, fixtureAoa = null, XL_OK = false, XL_WHY = '';
try { ({ fixtureFile, fixtureAoa } = await import('./bm_stmt_parse_test.mjs')); XL_OK = true; } catch (e) { XL_WHY = String(e && e.message || e).slice(0, 80); }
const skipXl = (m) => console.log('  ⚠ xlsx غير متاح — تخطّي: ' + m);

const HERE = path.dirname(new URL(import.meta.url).pathname);
const USER = 'inquiry_user_7781', PW = 'S3cr3t-Pw-9931', TOKEN = 'eyJTOKENabcdef0123456789xyz', CIF = '55012345';
// قيم «حقيقية» مميزة علشان نتأكد إنها ما تظهرش في المخرجات لكن توصل للـstore
const ACCTS = [
  { accountNumber: '0124900111222', currency: 'EGP', accountName: 'Main Operating AP', branchCode: '0149', total: 1234567.89, avail: 1200000.5, unc: 34567.39 },
  { accountNumber: '0124900333444', currency: 'USD', accountName: 'USD Pool XZ', branchCode: '0149', total: 98765.43, avail: 98765.43, unc: 0 },
];
// قيم حساسة فعلية (نتجاهل التافه زي '0' اللي بيظهر طبيعي في العدّادات/الأكواد)
const TXS = [{ transferId: 'TRF88001234', amount: 45000.75, currency: 'EGP', fromAccount: '0124900111222', toAccount: '9988776655443', toAccountName: 'Beneficiary Qwerty', transferDate: '2026-12-10T10:00:00', status: 'COMPLETED', maker: { userName: 'maker_zz91' }, checkers: [{ userName: 'chk_qq77', status: 'APPROVED' }, { fullName: 'Approver Two Kx', status: 'APPROVED' }, { userName: 'chk_wait55', status: 'PENDING' }] }];
const SECRET_A = [...new Set([USER, PW, TOKEN, CIF, 'TRF88001234', '9988776655443', 'Beneficiary Qwerty', 'maker_zz91', 'chk_qq77', 'Approver Two Kx', 'chk_wait55', '45000.75', 'TIN777001', '5544332211009', 'Inside Beneficiary Zxcv', '3210.5', 'TPA5001', 'TPA5002', 'TOWN6001', 'Pending Benef Qx', ...ACCTS.flatMap((a) => [a.accountNumber, a.accountName, String(a.total), String(a.avail), String(a.unc), '1,234,567.89'])])].filter((v) => v.length >= 4 && !/^\d{1,3}$/.test(v));
// (V4.896) لوحة البنك: الجنيه بأرقام (زي صورة المالك) + الدولار كله أصفار · حساب جنيه زيادة في سيناريو «أكتر من حساب بنفس العملة»
const DASHV = { EGP: { totalAvailableBalance: 79794.1, underSettlementAmount: 414854, underCollectionAmount: 0 }, USD: { totalAvailableBalance: 0, underSettlementAmount: 0, underCollectionAmount: 0 } };
const EXTRA = { accountNumber: '0124900555666', currency: 'EGP', accountName: 'Second EGP Qp', branchCode: '0149', total: 5000.25, avail: 5000.25, unc: 0 };
const accts = () => (st.extra ? ACCTS.concat([EXTRA]) : ACCTS);
const DASH_AMT = { '0124900111222': 79794.1, '0124900333444': 0, '0124900555666': 5000.25 };
const SECRET_B = [...new Set([USER, PW, TOKEN, CIF, '414854', '414,854', '79794.1', '79,794.1', '5000.25', EXTRA.accountNumber, EXTRA.accountName, 'TRF88001234', '9988776655443', 'Beneficiary Qwerty', 'maker_zz91', 'chk_qq77', 'Approver Two Kx', 'chk_wait55', '45000.75', 'TIN777001', '5544332211009', 'Inside Beneficiary Zxcv', '3210.5', ...ACCTS.flatMap((a) => [a.accountNumber, a.accountName, String(a.total), String(a.avail), String(a.unc), '1,234,567.89'])])].filter((v) => v.length >= 4 && !/^\d{1,3}$/.test(v));
// (668) إشعارات جرس البوابة: رد API (رقم + عربي + إنجليزي + وقت) · ونسخة نص بس للقراءة من القائمة (dom)
// (V4.898 · 681) شكل الرد الحقيقي (job 234): من غير أي نص جاهز — notificationId (uuid) + msgCode/msgParams + moduleType + moduleParams{referenceId,status} + seenFlag/readFlag
const NID = ['5d1c0a7e-3f21-4c8b-9a10-7e2b4c6d8f01', '5d1c0a7e-3f21-4c8b-9a10-7e2b4c6d8f02', '5d1c0a7e-3f21-4c8b-9a10-7e2b4c6d8f03'];
const BELLN = [{ notificationId: NID[0], notificationDateTime: '2026-12-13T01:29:00', seenFlag: false, readFlag: false, msgCode: 'TRANSFER_APPROVED_MSG', msgParams: ['45,000.75', 'EGP', '0124900111222'], moduleType: 'INSIDE_TRANSFER', moduleParams: { referenceId: 'IBM2612120018347', status: 'APPROVED' } },
  { notificationId: NID[1], notificationDateTime: '2026-12-13T01:10:00', seenFlag: true, readFlag: true, msgCode: 'TRANSFER_APPROVED_MSG', msgParams: ['1,200.00', 'EGP'], moduleType: 'IPN_TRANSFER', moduleParams: { referenceId: 'IPN2612120006622', status: 'COMPLETED' } },
  { notificationId: NID[2], notificationDateTime: '2026-12-13T00:55:00', seenFlag: true, readFlag: false, msgCode: 'WF_SUBMIT_TO_AUTHORIZER', msgParams: [], moduleType: 'INSIDE_TRANSFER', moduleParams: { referenceId: 'IBM2612120018399', status: 'SUBMITTED_FOR_APPROVAL' } }];
const BELLT = [{ t: 'تمت الموافقة على التحويل داخل بنك مصر رقم IBM2612120018347', at: '01:29 13/12/2026' }, { t: 'تمت الموافقة على التحويل اللحظي رقم IPN2612120006622', at: '01:10 13/12/2026' }];   // نسخة نص القائمة (dom)
const SECRET_BELL = ['IBM2612120018347', 'IPN2612120006622', 'IBM2612120018399', ...NID];
// (672) حركات البطاقات: بطاقة خصم واحدة (رقم مقنّع زي البوابة) + حركتين مقبولتين + واحدة مرفوضة (بتظهر بس مع showRejected=true)
const CARDTX = [{ transactionId: 'CT1', transactionDate: '2026-12-15T13:13:32', description: 'شراء - PACU fund-fund', approvalCode: '614445', amount: -654, currency: 'EGP' },
  { transactionId: 'CT2', transactionDate: '2026-12-14T10:00:00', description: 'شراء - Market Qwz', approvalCode: '777001', amount: -25.5, currency: 'EGP' }];
const CARDREJ = { transactionId: 'CT3', transactionDate: '2026-12-13T09:00:00', description: 'محاولة مرفوضة Zq', approvalCode: '555009', amount: -99, currency: 'EGP', status: 'DECLINED' };
const SECRET_CARD = ['498814******1854', 'Holder Secret Qz', 'PACU fund-fund', 'Market Qwz', '614445', '777001', '555009', 'مرفوضة Zq', 'CRD1'];
// (676) كشف الحساب: أرقام طلبات وهمية + قيم من ملف الكشف الاصطناعي
const SECRET_STMT = ['SRP7781', 'SRC7781', 'SRN17781', 'تحويل وارد تجريبي 4', 'شركة تجريبية للسفر', 'EG000000000000000000000009999'];
const SECRET_STRINGS = [...new Set([...SECRET_A, ...SECRET_B, ...SECRET_BELL, ...SECRET_CARD, ...SECRET_STMT])];
const cairoToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const addDays = (iso, n) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
// قائمة طلبات البوابة حسب السيناريو: none · pending (طلب معلق بيغطي الفترة) · completed (مكتمل بيغطي الفترة + ملف) — واللي السكربت عمله بيتضاف
const stmtList = () => { const t = cairoToday(), base = st.stmtMode === 'pending' ? [{ requestId: 'SRP7781', accountNumber: ACCTS[0].accountNumber, fromDate: addDays(t, -90), toDate: t, status: 'PENDING', format: 'XLS' }]
  : st.stmtMode === 'completed' ? [{ requestId: 'SRC7700', accountNumber: ACCTS[0].accountNumber, fromDate: addDays(t, -90), toDate: t, status: 'COMPLETED', format: 'XLS' }, { requestId: 'SRC7781', accountNumber: ACCTS[0].accountNumber, fromDate: addDays(t, -90), toDate: t, status: 'COMPLETED', format: 'XLS' }] : [];   /* SRC7700 = اتنزّل قبل كده (dl) وبيغطي الفترة ⇒ لازم يتعدّى */ return base.concat(st.stmtCreated || []); };

let fails = 0;
const ok = (c, m) => { if (!c) { fails++; console.log('  ✖ ' + m); } else console.log('  ✔ ' + m); };

const fresh = () => ({ stmtMode: 'none', stmtCreated: [], stmtPosts: [], stmtState: 0, stmtStore: null, stmtReqPut: null, stmtFiles: 0, bellMode: 'api', bellList: 0, bellstore: null, dashMode: 'ar', extra: false, dashCalls: 0, tokenLive: false, logout: 0, store: null, finish: null, jobStart: 0, violations: [], detailCalls: 0, summaryCalls: 0, alive: 0, stopAt: 0 });
// BM_DRY_SHARD=main | i/n (V4.949): الجزء الأساسي لوحده، أو السيناريوهات المستقلة بالدور ⇒ تشغيل متوازي (من غيره = الكل، و916 لوحده بـ BM_DRY_ONLY=916)
const SHS = process.env.BM_DRY_SHARD || '', SHM = SHS === 'main', SH = /^\d+\/\d+$/.test(SHS) ? SHS.split('/').map(Number) : null; let shN = -1;
const sh_ = (peek) => { if (peek) shN++; return !SH || shN % SH[1] === SH[0]; };
let st = fresh(); if (process.env.BM_DRY_MODE) st.stmtMode = process.env.BM_DRY_MODE;   // (V4.878) سيناريوهات: عادي · يدوي (nav:false) · إيقاف من المستخدم

const SPA = (origin) => `<!doctype html><html dir="rtl"><head><meta charset="utf-8"><title>BM mock</title></head><body><div id="app"></div>
<script>
${DASH_JS}
const DMODE=${JSON.stringify(st.dashMode)};
const BMODE=${JSON.stringify(st.cardTab ? 'cardtab' : st.bellMode)};
const BELLD=${JSON.stringify(BELLT)};
const HINT=${JSON.stringify(!!st.stmtHint)}, NOFORM=${JSON.stringify(st.stmtNoForm || '')}, NOCARDS=${JSON.stringify(!!st.noCards)}, CREAL=${JSON.stringify(!!st.cardsReal)}, CBLANK=${JSON.stringify(!!st.cardsBlank)}, CPAGE=${JSON.stringify(!!st.cardsPage)}, CPDELAY=${JSON.stringify(+st.cardsPageDelay || 0)};
const bellUrl=()=>'/api/corporate/authentication/workflow/user-notifications/cif/'+sessionStorage.getItem('cif');
function bellBar(){return '<div id="topbar" style="position:fixed;top:0;left:0;width:44px;height:36px;background:#eee;z-index:9"><span id="bm-bell-icon" aria-label="الإشعارات" style="cursor:pointer;font-size:20px" onclick="bellOpen()">🔔</span></div><div id="bellp" style="display:none;position:fixed;top:40px;left:4px;width:360px;background:#fff;border:1px solid #ccc;z-index:9"></div>';}
async function bellOpen(){const p=document.getElementById('bellp');p.style.display='block';let items=BELLD;
  if(BMODE==='api'){const j=await api('GET',bellUrl()+'?page=0&size=10',null,prot());items=(j&&j.data&&j.data.content||[]).map(x=>({t:x.msgCode+' '+((x.moduleParams||{}).referenceId||''),at:x.notificationDateTime}));}
  api('PUT',bellUrl()+'/seen',{all:true},prot());   // تطبيق البنك بيعلّم «اتشافت» وقت الفتح — الحارس لازم يمنعها
  p.innerHTML='<b>إشعارات</b>'+items.map((x,i)=>'<div class="ni"><div class="nt">'+x.t+'</div><div class="nd">'+x.at+'</div><a href="#" onclick="api(\\'POST\\',bellUrl()+\\'/read/'+i+'\\',{},prot());return false;">وضع علامة مقروءة</a></div>').join('');}
document.addEventListener('keydown',(e)=>{if(e.key==='Escape'){const p=document.getElementById('bellp');if(p)p.style.display='none';}});
async function showDash(c){const d=await api('GET','/api/corporate/dashboard/summary?currency='+c,null,prot());const el=document.getElementById('dash');if(d&&el)bmDashRender(el,DMODE,d,['EGP','USD'],showDash);}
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
  a.innerHTML=bellBar()+'<h1>الرئيسية</h1><a id="transfers-icon" href="#" onclick="return showT()">تحويلات</a>'
    +'<div id="tnav" style="display:none"><a id="dashboard-sidenav-transfers-history-lable" href="#" onclick="return showTabs()">التحويلات المكتملة</a>'
    +'<a id="dashboard-sidenav-new-transfer-lable" href="#" onclick="return newTr()">تحويل جديد</a></div>'
    +'<div id="ttabs" style="display:none"><div id="bm-tab-header-1"><div onclick="dashTab(&quot;own&quot;)">بين حساباتي</div></div><div id="bm-tab-header-2"><div onclick="inTab()">داخل بنك مصر</div></div></div>'
    +(/transfers/.test(location.pathname)?'':'<div id="dash"></div>')
    +(NOFORM==='menu'?'<nav id="sidemenu"><span class="menu-item" onclick="document.getElementById(\\'repm\\').style.display=\\'block\\'">التقارير والمتابعة</span><div id="repm" style="display:none"><a href="/bmonlinebusiness/reports/account-statement">كشف حساب</a></div></nav>':'');
  // (V4.896 · 666) «المطلوب تصريحها» و«المقدمة للتصريح»: الصفحة بتفتح على داخل بنك مصر وتجيب قائمتها (GET) · تبويب «بين حساباتي» = OWN
  if (['pending-approval/inside-bm', 'submitted-for-approval/inside-bm'].some((x) => location.pathname.endsWith(x))) { showTabs(); dashTab('inside'); }
  // (V4.871) فتح صفحة السجل بعنوانها المباشر (زي البنك الحقيقي: .../transfers-history/inside-bm) ⇒ التبويب بيتحمّل لوحده
  if (location.pathname.endsWith('transfers-history/inside-bm')) { showTabs(); inTab(); }
  // (672) صفحات البطاقات: القائمة بتجيب بطاقات الخصم (GET) · صفحة البطاقة بتعرض التبويبين وبتجيب «آخر 100 حركة» لوحدها (GET) + محاولة كتابة (تجميد) الحارس لازم يمنعها
  if (location.pathname.endsWith('/cards/debit-cards') && CBLANK) { a.innerHTML = ''; }   // (V4.905) زي البوابة: المسار ده صفحة فاضية
  else if (location.pathname.endsWith('/cards/debit-cards') && CREAL) { a.innerHTML += '<h2>البطاقات</h2><div id="cards"></div>'; api('GET', '/api/corporate/cards/debit/cif/' + sessionStorage.getItem('cif') + '?pageNumber=0&pageSize=10', null, prot()); }   // (V4.898) شكل البوابة الحقيقي (ENDPOINTS.md)
  else if (location.pathname.endsWith('/cards/debit-cards') && NOCARDS) { a.innerHTML += '<h2>البطاقات</h2><div class="empty-state">لا توجد بطاقات مرتبطة بحسابك</div>'; api('GET', '/api/corporate/cards/debit-cards/list/' + sessionStorage.getItem('cif'), null, prot()); }
  else if (location.pathname.endsWith('/cards/debit-cards')) { a.innerHTML += '<h2>البطاقات</h2><div id="cards"></div>'; api('GET', '/api/corporate/cards/debit-cards/list/' + sessionStorage.getItem('cif'), null, prot()).then(function (j) { document.getElementById('cards').textContent = ((j && j.data) || []).length + ' بطاقة'; }); }
  { var cm = location.pathname.match(new RegExp('/cards/debit-cards/([^/]+)/transactions$')); if (cm) { a.innerHTML += '<div role="tablist"><div role="tab">تفاصيل البطاقة</div><div role="tab" onclick="cardTx()">حركات البطاقة</div></div><label><input type="checkbox" onchange="cardRej(this.checked)"> أظهر الحركات المرفوضة</label><div id="ctx"></div>';
    window.__cid = cm[1]; if (CPAGE) { var td = new Date(), dd = ('0' + td.getDate()).slice(-2) + '/' + ('0' + (td.getMonth() + 1)).slice(-2) + '/' + td.getFullYear(), cpu = '/api/corporate/cards/debit/transaction/log/' + sessionStorage.getItem('cif') + '/' + cm[1], cpb = { startDate: dd, endDate: dd, txnType: 'ALL', pageSize: 10, showRejected: false }; if (CPDELAY) setTimeout(function () { api('POST', cpu, cpb, prot()); }, CPDELAY); else api('POST', cpu, cpb, prot()); } else if (CREAL) { api('POST', '/api/corporate/cards/debit/transaction/log/' + sessionStorage.getItem('cif') + '/' + cm[1], { fromDate: '2026-11-17', toDate: '2026-12-17', transactionType: 'ALL', numberOfTransactions: 100, rejected: false }, prot()); } else if (BMODE !== 'cardtab') cardTx(); api('POST', '/api/corporate/cards/debit-cards/' + cm[1] + '/block', { reason: 'x' }, prot()); api('PUT', '/api/corporate/cards/debit-cards/' + cm[1] + '/preferences', { lastTab: 'tx' }, prot()); } }
  // (676) صفحة «كشف حساب»: نموذج (حساب/نوع/فترة/صيغة/لغة) + زرار «طلب» (POST) + قائمة الطلبات (GET) بأيقونة تنزيل (GET) — والتطبيق بيحاول كتابات تانية الحارس لازم يمنعها
  // (V4.905) شكل نموذج البوابة الحقيقي (job 259): زرار «إختر رقم الحساب» + خانات «bm-dropdown-search-…» بتفتح قائمة + خانتين تاريخ مخفيين (مكوّن datepicker) + القائمة من GET non-financial/statement/:cif + الطلب POST non-financial/statement
  if ((NOFORM === 'combo' || NOFORM === 'combo0') && location.pathname.endsWith('/statements/account-statement')) {   // (V4.911) combo0 = زرار الحساب ما بيفتحش حاجة (زي job 372)
    a.innerHTML += '<h2>كشف حساب</h2><form id="stf" onsubmit="return false"><button type="button" class="bm-dropdown-btn" onclick="' + (NOFORM === 'combo0' ? '' : 'ddOpen(\\'acc\\')') + '">إختر رقم الحساب</button>'
      + '<div class="bm-dropdown"><input type="text" readonly name="bm-dropdown-search-statements-statementT" onclick="ddOpen(\\'type\\')"></div>'
      + '<label>حدد التاريخ</label><div class="bm-datepicker"><input type="text" name="bm-datepicker-datepicker-input-from" style="display:none"><input type="text" name="bm-datepicker-datepicker-input-to" style="display:none"><span class="cal">📅</span></div>'
      + '<div class="bm-dropdown"><input type="text" name="bm-dropdown-search-statements-file-forma" onclick="ddOpen(\\'fmt\\')"></div>'
      + '<div class="bm-dropdown"><input type="text" name="bm-dropdown-search-statement-language" onclick="ddOpen(\\'lang\\')"></div>'
      + '<button type="button" onclick="stReq2()">طلب</button></form><ul id="ddl" style="display:none;position:absolute;background:#fff;border:1px solid #999;z-index:20"></ul>';
    api('GET', '/api/corporate/non-financial/statement/' + sessionStorage.getItem('cif'), null, prot());
    api('POST', '/api/corporate/non-financial/statement/preferences', { lastFormat: 'PDF' }, prot());   // كتابة من التطبيق نفسه (من غير تسليح) ⇒ لازم تتمنع
  }
  else if (NOFORM && location.pathname.endsWith('/statements/account-statement')) { a.innerHTML += '<h2>الصفحة غير متاحة</h2><button type="button">رجوع للرئيسية</button>'; }   // (V4.898) المسار القديم ما بقاش فيه النموذج
  else if (location.pathname.endsWith('/statements/account-statement') || (NOFORM === 'menu' && location.pathname.endsWith('/reports/account-statement'))) {
    a.innerHTML += '<h2>كشف حساب</h2><form id="stf" onsubmit="return false"><select formcontrolname="account"><option value="">اختر الحساب</option>' + ACC_OPTS + '</select>'
      + '<select formcontrolname="statementType"><option value="DETAILED">كشف حساب مفصل</option><option value="BANK">كشف حساب بنكي</option></select>'
      + (HINT ? '<p class="hint">أقصى مدة لطلب كشف الحساب ٦٠ يوماً</p><small>تُحذف طلبات كشف الحساب بعد 10 أيام</small>' : '') + '<input type="date" formcontrolname="fromDate"' + (HINT ? ' min="2025-01-01"' : '') + '> <input type="date" formcontrolname="toDate">'
      + '<select formcontrolname="format"><option value="PDF">PDF</option><option value="XLS">Excel</option></select><select formcontrolname="language"><option value="EN">English</option><option value="AR">العربية</option></select>'
      + '<button type="button" id="stReqBtn" onclick="stReq()">طلب</button> <button type="button" onclick="stCancel()">إلغاء الطلب</button></form><table id="stList"><tbody></tbody></table>';
    stList(); if (HINT) fetch('/assets/i18n/ar.json');
    api('POST', '/api/corporate/statements/request', { probe: true }, prot());   // محاولة كتابة من التطبيق نفسه (من غير تسليح) ⇒ لازم تتمنع
    api('PUT', '/api/corporate/statements/preferences', { lastFormat: 'XLS' }, prot());
  }
  // (632) صفحة المكتملة/محلية: صف ⇒ تفاصيل (GET) + قالب الإيصال المخفي زي البنك (receipt-container-hidden بارتفاع صفر)
  if (location.pathname.endsWith('transfers-history/outside-bm')) a.innerHTML+='<div id="bm-table-row-1"><div>1</div><div><div class="bm-text-xs" onclick="openDet(1)">OUT1</div></div></div><div id="bm-table-row-2"><div>2</div><div><div class="bm-text-xs" onclick="openDet(2)">OUT2</div></div></div><div id="det"></div>';
  // نداء محمي حقيقي علشان قالب الرؤوس يتلقط (PROTO) — (V4.896) بعد ما اللوحة تتحمّل (ردّها فيه accounts للعملة المختارة بس ⇒ لازم ما يغطّيش على الملخّص وقت تقليب العملة)
  const sumCall=()=>api('GET','/api/corporate/account/debit-account-summary/'+sessionStorage.getItem('cif'),null,prot());
  if(!/transfers/.test(location.pathname))showDash('EGP').then(sumCall);else sumCall();
  api('GET',bellUrl()+'/counts',null,prot());   // (668) عدّاد الجرس (مش القائمة)
  if(BMODE==='eager')api('GET',bellUrl()+'?page=0&size=10',null,prot());   // نسخة بتجيب القائمة مع الصفحة ⇒ من غير ضغط
  // محاولة POST ممنوع — المفروض الحارس يمنعها قبل ما توصل للسيرفر
  api('POST','/api/corporate/transfer/execute',{amount:1},prot());
}
async function openDet(n){var id='OUT'+n;await api('GET','/api/corporate/outside-transfer/transfers/'+id+'/details',null,prot());await api('GET','/api/corporate/outside-transfer/transfers/'+id+'/workflow-logs',null,prot());
  document.getElementById('det').innerHTML='<button>تحميل الإيصال</button><trx-outside-receipt><div class="receipt-container-hidden" style="position:absolute;top:-1000px;height:0;overflow:hidden"><iframe class="receipt-container-hidden"></iframe><div class="receipt-container" style="width:100%;min-height:790px;border:1px solid #333;font-family:sans-serif"><h3>بنك مصر — إيصال تحويل</h3><p>رقم المرجع FT123 · المبلغ 100.00 EGP · المستفيد Mock Beneficiary · الحالة مكتمل</p><div id="rcEnd" style="margin-top:560px;height:60px;background:#f00"></div></div></div></trx-outside-receipt>';}
function showT(){document.getElementById('tnav').style.display='block';return false;}
const ACC_OPTS = ${JSON.stringify(ACCTS.map((x) => '<option value="' + x.accountNumber + '">' + x.accountName + ' - ' + x.accountNumber.slice(0, 4) + '****' + x.accountNumber.slice(-4) + ' ' + x.currency + '</option>').join(''))};
const AR_ST = { PENDING: 'معلق', COMPLETED: 'مكتملة' };
async function stList(){const j=await api('GET','/api/corporate/statements/requests/'+sessionStorage.getItem('cif')+'?page=0&size=20',null,prot());const rows=((j&&j.data)||{}).content||[];
  document.querySelector('#stList tbody').innerHTML=rows.map(function(r,i){return '<tr id="bm-table-row-'+(i+1)+'"><td>'+r.requestId+'</td><td>'+r.accountNumber.slice(-4)+'</td><td>'+r.fromDate+' - '+r.toDate+'</td><td>'+(AR_ST[r.status]||r.status)+'</td><td>'+(r.status==='COMPLETED'?'<a class="dl" title="تنزيل" href="/api/corporate/statements/file/'+r.requestId+'" download>⬇</a>':'')+'</td></tr>';}).join('');}
async function stReq(){const v=function(n){return document.querySelector('[formcontrolname="'+n+'"]').value;};
  const r=await api('POST','/api/corporate/statements/request',{accountNumber:v('account'),statementType:v('statementType'),fromDate:v('fromDate'),toDate:v('toDate'),format:v('format'),language:v('language')},prot());if(r)stList();}
const DD = { acc: ${JSON.stringify(ACCTS.map((x) => [x.accountNumber, x.accountName + ' - ' + x.accountNumber.slice(0, 4) + '****' + x.accountNumber.slice(-4) + ' ' + x.currency]))}, type: [['DETAILED', 'كشف حساب مفصل'], ['BANK', 'كشف حساب بنكي']], fmt: [['PDF', 'PDF'], ['XLS', 'Excel']], lang: [['EN', 'English'], ['AR', 'العربية']] };
window.SEL = {};
function ddOpen(k){const u=document.getElementById('ddl');u.innerHTML=DD[k].map(function(o,i){return '<li class="bm-dropdown-item" onclick="ddPick(\\''+k+'\\','+i+')">'+o[1]+'</li>';}).join('');u.style.display='block';}
function ddPick(k,i){SEL[k]=DD[k][i][0];const m={type:'statementT',fmt:'file-forma',lang:'language'};if(m[k]){const e=document.querySelector('[name*="'+m[k]+'"]');if(e)e.value=DD[k][i][1];}document.getElementById('ddl').style.display='none';}
async function stReq2(){const f=document.querySelector('[name="bm-datepicker-datepicker-input-from"]').value,t=document.querySelector('[name="bm-datepicker-datepicker-input-to"]').value;
  const r=await api('POST','/api/corporate/non-financial/statement',{accountNumber:SEL.acc,cif:sessionStorage.getItem('cif'),startDate:f,endDate:t,format:SEL.fmt,language:SEL.lang,statementType:SEL.type},prot());if(r)api('GET','/api/corporate/non-financial/statement/'+sessionStorage.getItem('cif'),null,prot());}
function stCancel(){api('POST','/api/corporate/statements/request/cancel',{id:1},prot());}
function cardTx(rej){api('GET','/api/corporate/cards/debit-cards/'+window.__cid+'/transactions?filter=LAST_100&showRejected='+(rej?'true':'false'),null,prot()).then(function(j){document.getElementById('ctx').textContent=(((j&&j.data)||{}).content||[]).length+' حركة';});}
function cardRej(on){api('PUT','/api/corporate/cards/debit-cards/'+window.__cid+'/preferences',{showRejected:on},prot());cardTx(on);}
function showTabs(){document.getElementById('ttabs').style.display='block';return false;}
function newTr(){api('POST','/api/corporate/transfer/new-execute',{amount:5},prot());return false;}
function dashSec(){var a=location.pathname.split('/');return a[a.length-2]||'x';}
function dashTab(t){api('GET','/api/corporate/inside-transfer/transfers/dash/'+dashSec()+'/'+t+'/'+sessionStorage.getItem('cif'),null,prot());}
function inTab(){api('GET','/api/corporate/inside-transfer/transfers/within/history/'+sessionStorage.getItem('cif')+'?page=0&size=20',null,prot());}
render();
</script></body></html>`;

const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://127.0.0.1');
  const p = u.pathname;
  let body = ''; const raw = [];
  req.on('data', (d) => { body += d; raw.push(d); });
  req.on('end', () => {
    const json = (code, o) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
    const html = (s) => { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(s); };
    const auth = String(req.headers.authorization || '');
    const live = st.tokenLive && auth.includes(TOKEN);
    const origin = 'http://127.0.0.1:' + server.address().port;

    // ===== Supabase RPC =====
    if (p === '/rest/v1/rpc/bm_balance_job_start' && req.method === 'POST' && st.skip) { st.jobStart++; return json(200, { ok: false, skip: st.skip, wait: st.skipWait }); }   // (938)
    if (p === '/rest/v1/rpc/bm_balance_job_start' && req.method === 'POST') { st.jobStart++; let man = false; try { man = String(JSON.parse(body).p_run || '').startsWith('manual:'); } catch { /* */ } return json(200, { ok: true, id: 1, nav: !man, base: origin + '/corporate/login', label: 'mock', pages: {}, user: USER, pw: PW, ...(st.scopeCards ? { scope: 'cards' } : {}), ...(st.jobX || {}) }); }
    // (V4.878) مراقب الإيقاف: في سيناريو الإيقاف بيرجع stop بعد ما الدخول يتم وملخّص الحسابات يتقري
    if (p === '/rest/v1/rpc/bm_job_alive' && req.method === 'POST') { st.alive++; let ab = {}; try { ab = JSON.parse(body) || {}; } catch { /* */ }   // (V4.962) p_step = المرحلة الحية · st.aliveOld = قاعدة قديمة (الوسيط مرفوض ⇒ 404)
      if (ab.p_step !== undefined) { (st.aliveSteps = st.aliveSteps || []).push(String(ab.p_step)); if (st.aliveOld) return json(404, { code: 'PGRST202', message: 'Could not find the function' }); } else st.aliveNoStep = (st.aliveNoStep || 0) + 1;
      const stp = !!(st.stopMode && st.tokenLive && st.summaryCalls >= 1); if (stp && !st.stopAt) st.stopAt = Date.now(); return json(200, { ok: true, stop: stp, st: 'running' }); }
    if (p === '/rest/v1/rpc/bm_rcpt_want' && req.method === 'POST') { st.want = (st.want || 0) + 1; return json(200, { ok: true, login: 3, rows: [{ kind: 'outside', id: 'OUT1', tab: 3 }] }); }
    if (p === '/rest/v1/rpc/bm_rcpt_put' && req.method === 'POST') { try { (st.puts = st.puts || []).push(JSON.parse(body)); } catch { /* */ } return json(200, { ok: true, ch: 1 }); }
    if (p.startsWith('/storage/v1/object/bm-rcpt/') && req.method === 'POST') { (st.up = st.up || []).push({ p: p.slice(27), raw: Buffer.concat(raw), n: body.length, head: body.slice(0, 5), ct: req.headers['content-type'] }); return json(200, { Key: p }); }
    if (/^\/api\/corporate\/outside-transfer\/transfers\/OUT[0-9]\/details$/.test(p) && req.method === 'GET') { if (!live) return json(401, { err: 'unauth' }); return json(200, { data: { id: p.split('/')[5], transactionId: 'FT123', reason: 'سداد فاتورة', createdBy: 'maker1', totalAmount: 105, status: 'COMPLETED' } }); }
    if (/^\/api\/corporate\/outside-transfer\/transfers\/OUT[0-9]\/workflow-logs$/.test(p) && req.method === 'GET') { if (!live) return json(401, { err: 'unauth' }); return json(200, { data: { workflowComment: 'ok', checkerDtoList: [{ userName: 'chk1', actionDate: '2026-12-13', secretField: 'zzz' }] } }); }
    if (p === '/rest/v1/rpc/bm_bell_store' && req.method === 'POST') { try { st.bellstore = JSON.parse(body); } catch { st.bellstore = null; } return json(200, { ok: true, seen: 3, new: 3 }); }
    if (/^\/api\/corporate\/authentication\/workflow\/user-notifications\/cif\/\d+\/counts$/.test(p) && req.method === 'GET') { if (!live) return json(401, { err: 'unauth' }); return json(200, { count: 1 }); }
    if (/^\/api\/corporate\/authentication\/workflow\/user-notifications\/cif\/\d+$/.test(p) && req.method === 'GET') { if (!live) return json(401, { err: 'unauth' });
      if (st.bellMode === 'dom') return json(404, { err: 'nf' });   // (V4.898) نسخة من غير API
      if (st.bellMode !== 'direct' && !u.searchParams.has('page')) { st.bellDirect400 = (st.bellDirect400 || 0) + 1; return json(400, { err: 'page required' }); }   // الـGET المباشر من غير بارامترات التطبيق ⇒ رفض ⇒ الضغطة
      st.bellList++; return json(200, { data: { content: BELLN, totalElements: 3 } }); }
    if (req.method !== 'GET' && /notif/i.test(p)) { st.violations.push(req.method + ' ' + p); return json(200, { ok: true }); }
    // (676) كشف الحساب تلقائياً: الحالة · متابعة الطلبات · التخزين (الجديد بس بنفس مفتاح 673+الرصيد)
    if (p === '/rest/v1/rpc/bm_stmt_rules_put' && req.method === 'POST') { let b = {}; try { b = JSON.parse(body); } catch { /* */ } (st.rulesPut = st.rulesPut || []).push(b); return st.no892 ? json(404, { code: 'PGRST202' }) : json(200, { ok: true }); }   // (892)
    if (p === '/rest/v1/rpc/bm_stmt_auto_state' && req.method === 'POST' && st.r987) { st.stmtState++; const t = cairoToday(), o = st.r987;   // (V4.987) حساب واحد: يدوي بفترة، أو تلقائي
      return json(200, { ok: true, on: true, cfg: true, back_days: 90, overlap_days: 3, min_gap_h: 20, max_days: o.max_days || 90, ...(o.man_days ? { man_days: o.man_days } : {}), accts: [{ acct: ACCTS[0].accountNumber, cur: 'EGP', from: addDays(t, -o.f), to: t, create: true, wait: null, skip: null, dl: ['SRC7700'], reqs: o.reqs || [],
        manual: o.auto ? null : { id: 87, by: 'u1', at: new Date().toISOString(), from: addDays(t, -o.f), to: addDays(t, -(o.t || 0)), custom: true } }] }); }
    if (p === '/assets/i18n/ar.json') return json(200, { login: { title: 'x' }, statements: { errors: { maxRange: st.stmtHint ? 'الفترة يجب ألا تزيد عن 60 يوماً' : 'نص عام' } }, limits: { otp: 'أقصى مدة 90 يوم' } });
    if (p === '/rest/v1/rpc/bm_stmt_auto_state' && req.method === 'POST' && st.stmtMode === 'dl905') { st.stmtState++; const t = cairoToday();   // (V4.905) الإعداد متوقف · طلب يدوي منتظر (31) · على البوابة: مكتمل PDF + مكتمل Excel إنجليزي
      return json(200, { ok: true, on: true, cfg: false, back_days: 90, overlap_days: 3, min_gap_h: 20, max_days: 90, accts: [
        { acct: ACCTS[0].accountNumber, cur: 'EGP', from: addDays(t, -20), to: t, create: true, wait: null, skip: null, manual: { id: 31, by: 'u1', at: new Date().toISOString(), from: addDays(t, -20), to: t, custom: false }, dl: [], reqs: [] }] }); }
    if (p === '/rest/v1/rpc/bm_stmt_auto_state' && req.method === 'POST' && st.stmtMode === 'dl902') { st.stmtState++; const t = cairoToday();   // (V4.903) الإعداد متوقف · الأول: يدوي منتظر (21) + مكتمل معروف في القاعدة بيغطيه · التاني: يدوي منتظر (22) والنموذج مش موجود
      return json(200, { ok: true, on: true, cfg: false, back_days: 90, overlap_days: 3, min_gap_h: 20, max_days: 90, accts: [
        { acct: ACCTS[0].accountNumber, cur: 'EGP', from: addDays(t, -16), to: addDays(t, -4), create: !st.dbOnly, wait: st.dbOnly ? 'off' : null, skip: null, manual: st.dbOnly ? null : { id: 21, by: 'u1', at: new Date().toISOString(), from: addDays(t, -16), to: addDays(t, -4), custom: true }, dl: [],
          reqs: [{ req_id: 'SRD5501', from: addDays(t, -16), to: addDays(t, -4), st: 'completed', at: new Date().toISOString() }] },
        ...(st.dbOnly ? [] : [{ acct: ACCTS[1].accountNumber, cur: 'USD', from: addDays(t, -30), to: t, create: true, wait: null, skip: null, manual: { id: 22, by: 'u1', at: new Date().toISOString(), from: addDays(t, -30), to: t, custom: false }, dl: [], reqs: [] }])] }); }
    if (p === '/rest/v1/rpc/bm_stmt_force_state' && req.method === 'POST') { st.forceCalls = (st.forceCalls || 0) + 1; if (!st.forceOn) return json(404, { code: 'PGRST202' }); const t = cairoToday();   // (V4.916 · 724) الإعداد مقفول بس لفة الزرار ⇒ forced
      return json(200, { ok: true, on: true, cfg: true, forced: true, back_days: 90, overlap_days: 3, min_gap_h: 20, max_days: 90, max_acct_day: 6, max_login_day: 30, accts: [{ acct: ACCTS[0].accountNumber, cur: 'EGP', from: addDays(t, -30), skip: 'nochg', create: false, wait: 'nochg', dl: [], reqs: [] }] }); }
    if (p === '/rest/v1/rpc/bm_stmt_auto_state' && req.method === 'POST' && st.open949) { st.stmtState++; const t = cairoToday();   // (V4.949) الأول: طلب مفتوح · التاني: رصيده اتغيّر (create:true) من غير أي طلب ⇒ لازم ما يتطلبش
      return json(200, { ok: true, on: true, cfg: true, back_days: 90, overlap_days: 3, min_gap_h: 20, max_days: 90, accts: [
        { acct: ACCTS[0].accountNumber, cur: 'EGP', from: addDays(t, -90), to: t, create: false, wait: 'nochg', skip: null, manual: null, dl: ['SRC7700'], reqs: [{ req_id: st.stmtMode === 'pending' ? 'SRP7781' : 'SRC7781', from: addDays(t, -90), to: t, st: st.stmtMode === 'pending' ? 'pending' : 'completed', at: new Date().toISOString() }] },
        { acct: ACCTS[1].accountNumber, cur: 'USD', from: addDays(t, -30), to: t, create: true, wait: null, skip: null, manual: null, dl: [], reqs: [] }] }); }
    if (p === '/rest/v1/rpc/bm_stmt_auto_state' && req.method === 'POST') { st.stmtState++; return json(200, { ok: true, on: st.stmtOn !== false, cfg: st.stmtMode !== 'completed', back_days: 90, overlap_days: 3, min_gap_h: 20, max_days: 90,   // (B2) سيناريو completed: الإعداد متوقف ⇒ تنزيل بس
      // قاعدة الفترة (من القاعدة): الحساب الأول أول مرة ⇒ from=today−90 (أو من آخر كشف −1 في سيناريو completed: last_to=today−9 ⇒ from=today−10) · متى يتطلب: تغيّر الرصيد (bal≠bal_prev) أو أول مرة
      // الأول: عادي ⇒ create · «يدوي»(pending) ⇒ معلق على البوابة (create:false wait:pending — لسه بيتقرا) · completed ⇒ الإعداد متوقف ⇒ create:false wait:'off' لكن المكتمل بيتنزّل (B1/B2)
      accts: [{ acct: ACCTS[0].accountNumber, cur: 'EGP', last_tx: null, last_auto: null, last_to: st.stmtMode === 'completed' ? addDays(cairoToday(), -9) : null, from: st.stmtMode === 'completed' ? addDays(cairoToday(), -10) : addDays(cairoToday(), -90), to: cairoToday(), bal: 1234567.89, bal_prev: st.stmtMode === 'completed' ? 1000 : null, manual: null,
          create: st.stmtMode === 'none' || (st.stmtMode === 'loop' && (st.postSeed || 0) + (st.postLog || []).length < 6), wait: st.stmtMode === 'none' ? null : st.stmtMode === 'pending' ? 'pending' : st.stmtMode === 'loop' ? ((st.postSeed || 0) + (st.postLog || []).length < 6 ? null : 'cap') : 'off', skip: null, dl: st.stmtMode === 'completed' ? ['SRC7700'] : [],
          reqs: st.stmtDbReqs || (st.stmtMode === 'completed' ? [{ req_id: 'SRC7781', from: addDays(cairoToday(), -90), to: cairoToday(), st: 'completed', at: new Date().toISOString() }] : []) },
        // الحساب التاني: عادي ⇒ طلب يدوي من الشاشة (queued id=5، فترة 30 يوم) حتى مع last_auto قريب · «يدوي»(pending) ⇒ معلق في القاعدة مش ظاهر على البوابة (create:false wait:pending ⇒ السكربت بيستنّى) · completed ⇒ skip:'nochg' (مفيش مفتوح والرصيد ما اتغيّرش)
        { acct: ACCTS[1].accountNumber, cur: 'USD', last_tx: null, last_auto: new Date(Date.now() - 3600e3).toISOString(), last_to: addDays(cairoToday(), -1), bal: 98765.43, bal_prev: 98765.43,
          // عادي: يدوي بفترة مخصّصة (−180 ⇒ −100: نهايتها مش النهارده) · «يدوي»(pending): يدوي 80 يوم ⇒ البنك بيرفضه (400) برسالة فترة ⇒ failed/range-rejected
          from: st.stmtMode === 'none' ? addDays(cairoToday(), -180) : st.stmtMode === 'pending' ? addDays(cairoToday(), -110) : addDays(cairoToday(), -2), to: st.stmtMode === 'none' ? addDays(cairoToday(), -100) : st.stmtMode === 'pending' ? addDays(cairoToday(), -30) : cairoToday(),
          manual: st.stmtMode === 'none' ? { id: 5, by: 'u1', at: new Date().toISOString(), from: addDays(cairoToday(), -180), to: addDays(cairoToday(), -100), custom: true } : st.stmtMode === 'pending' ? { id: 6, by: 'u1', at: new Date().toISOString(), from: addDays(cairoToday(), -110), to: addDays(cairoToday(), -30), custom: true } : null,
          create: st.stmtMode === 'none' || st.stmtMode === 'pending', wait: st.stmtMode === 'completed' || st.stmtMode === 'loop' ? 'nochg' : null, skip: st.stmtMode === 'completed' || st.stmtMode === 'loop' ? 'nochg' : null, dl: [], reqs: [] }] }); }
    // (شبكة الأمان fail-closed) الحجز قبل الضغط: عند الحد ⇒ err:cap من غير صف · reserveFail ⇒ 500 (السكربت لازم ما يضغطش) · التسجيل بعدها = تحديث الصف المحجوز بالكود/الرقم
    if (p === '/rest/v1/rpc/bm_stmt_post_reserve' && req.method === 'POST') { let b = {}; try { b = JSON.parse(body); } catch { /* */ } st.reserveCalls = (st.reserveCalls || 0) + 1; if (st.reserveFail) return json(500, { message: 'boom' });
      const n = (st.postSeed || 0) + (st.postLog || []).filter((x) => x.p_acct === b.p_acct).length; if (n >= 6) return json(200, { ok: false, err: 'cap', acct_24h: n, login_24h: n, max_acct: 6, max_login: 30 });
      const id = 100 + (st.postLog || []).length; (st.postLog = st.postLog || []).push(Object.assign({ id, p_http: -1, p_req: null }, b)); return json(200, { ok: true, id, acct_24h: n + 1, login_24h: n + 1, max_acct: 6, max_login: 30 }); }
    if (p === '/rest/v1/rpc/bm_stmt_post_log' && req.method === 'POST') { let b = {}; try { b = JSON.parse(body); } catch { /* */ } const e = (st.postLog || []).find((x) => x.id === b.p_id && x.p_http === -1); if (!e) return json(200, { ok: false, err: 'bad-id' }); e.p_http = b.p_http; e.p_req = b.p_req; e.logged = true;
      const n = (st.postSeed || 0) + st.postLog.filter((x) => x.p_acct === e.p_acct).length; return json(200, { ok: true, acct_24h: n, login_24h: n, max_acct: 6, max_login: 30 }); }
    if (p === '/rest/v1/rpc/bm_stmt_req_put' && req.method === 'POST') { try { st.stmtReqPut = JSON.parse(body); } catch { st.stmtReqPut = null; } const n = ((st.stmtReqPut || {}).p_rows || []).length; return json(200, { ok: true, seen: n, new: n, chg: 0 }); }
    if (p === '/rest/v1/rpc/bm_stmt_store' && req.method === 'POST') { try { st.stmtStore = JSON.parse(body); (st.stmtStores = st.stmtStores || []).push(st.stmtStore); } catch { st.stmtStore = null; } const rows = ((st.stmtStore || {}).p_rows || []); const ks = new Set(rows.map(stmtKey)); return json(200, { ok: true, inserted: ks.size, dup: rows.length - ks.size, n: rows.length, imp: 7 }); }
    if (/^\/api\/corporate\/statements\/requests\/\d+$/.test(p) && req.method === 'GET') { if (!live) return json(401, { err: 'unauth' }); st.stmtListCalls = (st.stmtListCalls || 0) + 1; return json(200, { data: { content: stmtList(), totalElements: stmtList().length } }); }
    if (p === '/api/corporate/statements/request' && req.method === 'POST') { if (!live) return json(401, { err: 'unauth' }); let b = {}; try { b = JSON.parse(body); } catch { /* */ } st.stmtPosts.push(b);
      if (b.probe) return json(200, { ok: true }); if (st.stmtReject !== undefined) { if (typeof st.stmtReject === 'string') { res.writeHead(400, { 'Content-Type': 'text/html' }); return res.end(st.stmtReject); } return json(400, st.stmtReject); } if (st.stmtMode === 'pending') return json(400, { message: 'Invalid statement period' });   // رفض برسالة
      if (st.stmtMode === 'loop') return json(200, { ok: true });   // حلقة: الرد من غير رقم والقائمة ما بتتغيّرش ⇒ صف بديل كل مرة
      const id = 'SRN' + st.stmtCreated.length + '17781'; st.stmtCreated.push({ requestId: id, accountNumber: b.accountNumber, fromDate: b.fromDate, toDate: b.toDate, status: 'PENDING', format: b.format }); return json(200, { data: { requestId: id, status: 'PENDING' } }); }
    { const fm = p.match(/^\/api\/corporate\/statements\/file\/([\w-]+)$/); if (fm && req.method === 'GET') { if (!live) return json(401, { err: 'unauth' }); st.stmtFiles++; (st.stmtFileIds = st.stmtFileIds || []).push(fm[1]); if (!XL_OK || st.dlFail) return json(503, { err: 'no-xlsx-in-mock' }); const buf = fixtureFile('xls', null, { acct: ACCTS[0].accountNumber });
      res.writeHead(200, { 'Content-Type': 'application/vnd.ms-excel', 'Content-Disposition': 'attachment; filename="Statement.xls"', 'Content-Length': buf.length }); return res.end(buf); } }
    // (V4.903) شكل البوابة الموثّق (ENDPOINTS.md): GET non-financial/statement/:cif (القائمة) · GET non-financial/statement/cif/:cif/:id/download (الملف — SRD5502 بيرجع JSON فيه base64)
    if (st.stmtMode === 'dl905' && /^\/api\/corporate\/non-financial\/statement\/\d+$/.test(p) && req.method === 'GET') { if (!live) return json(401, { err: 'unauth' }); st.apiList = (st.apiList || 0) + 1; const t = cairoToday();
      const base = [{ id: 'SRF6601', cif: CIF, accountNumber: ACCTS[0].accountNumber, accountName: ACCTS[0].accountName, userId: 'u9', format: 'PDF', fileLocation: 'stmt/SRF6601.pdf', language: 'AR', status: 'COMPLETED', createdAt: t, completedAt: t, startDate: addDays(t, -40), endDate: addDays(t, -30), statusCode: '00', statusDescription: 'Completed', statementType: 'BANK' },
        { id: 'SRF6602', cif: CIF, accountNumber: ACCTS[0].accountNumber, accountName: ACCTS[0].accountName, userId: 'u9', format: 'EXCEL', fileLocation: 'stmt/SRF6602.xls', language: 'EN', status: 'COMPLETED', createdAt: t, completedAt: t, startDate: addDays(t, -60), endDate: addDays(t, -50), statusCode: '00', statusDescription: 'Completed', statementType: 'BANK' }];
      if (st.oddStx) base.push(...[['SRX71', 'DISPATCHED', null, null, 'Sent'], ['SRX72', 'CLOSED', t, null, 'No transactions'], ['SRX73', 'DELIVERED', t, 'stmt/x.xls', 'Ok'], ['SRX74', 'COMPLETED', t, null, 'لم يتم العثور على بيانات للنطاق الزمني المحدد', 'NONF_STMT_408']].map(([id, status, completedAt, fileLocation, statusDescription, sc], i) => ({ id, cif: CIF, accountNumber: ACCTS[1].accountNumber, format: 'EXCEL', language: 'EN', status, createdAt: t, completedAt, fileLocation, startDate: addDays(t, -70 - i * 9), endDate: addDays(t, -65 - i * 9), statusCode: sc || '07', statusDescription, statementType: 'BANK' })));
      return json(200, base.concat(st.stmtCreated.map((x) => ({ id: x.requestId, accountNumber: x.accountNumber, startDate: x.fromDate, endDate: x.toDate, status: 'PENDING', format: x.format, language: x.language })))); }
    if (st.stmtMode === 'dl905' && /^\/api\/corporate\/non-financial\/statement\/cif\/\d+\/[\w-]+\/download$/.test(p) && req.method === 'GET') { if (!live) return json(401, { err: 'unauth' }); const id = p.split('/')[7]; (st.apiDl = st.apiDl || []).push(id);
      if (id === 'SRF6601') { res.writeHead(200, { 'Content-Type': 'application/pdf' }); return res.end(Buffer.from('%PDF-1.4\n' + 'x'.repeat(500))); }
      if (!XL_OK) return json(503, { err: 'no-xlsx-in-mock' }); const buf = fixtureFile('xls', null, { acct: ACCTS[0].accountNumber, en: true });
      return json(200, { statusCode: '00', data: { fileName: 'Statement.xls', fileContent: 'data:application/vnd.ms-excel;base64,' + buf.toString('base64') } }); }
    if (st.stmtMode === 'dl905' && p === '/api/corporate/non-financial/statement' && req.method === 'POST') { if (!live) return json(401, { err: 'unauth' }); let b = {}; try { b = JSON.parse(body); } catch { /* */ } st.stmtPosts.push(b);
      const id = 'SRN9' + st.stmtCreated.length + '17781'; st.stmtCreated.push({ requestId: id, accountNumber: b.accountNumber, fromDate: b.startDate, toDate: b.endDate, status: 'PENDING', format: b.format, language: b.language }); return json(200, { data: { id, status: 'PENDING' } }); }
    if (st.stmtMode === 'dl902' && /^\/api\/corporate\/non-financial\/statement\/\d+$/.test(p) && req.method === 'GET') { if (!live) return json(401, { err: 'unauth' }); st.apiList = (st.apiList || 0) + 1; if (st.dbOnly) return json(500, { err: 'down' }); const t = cairoToday();
      return json(200, { data: [{ id: 'SRD5502', accountNumber: ACCTS[0].accountNumber, startDate: addDays(t, -40), endDate: addDays(t, -20), status: 'COMPLETED', format: 'EXCEL' }, { id: 'SRD5501', accountNumber: ACCTS[0].accountNumber, startDate: addDays(t, -16), endDate: addDays(t, -4), status: 'COMPLETED', format: 'EXCEL' }] }); }
    { const dm = p.match(/^\/api\/corporate\/non-financial\/statement\/cif\/\d+\/([\w-]+)\/download$/); if (st.stmtMode === 'dl902' && dm && req.method === 'GET') { if (!live) return json(401, { err: 'unauth' }); (st.apiDl = st.apiDl || []).push(dm[1]);
      if (!XL_OK) return json(503, { err: 'no-xlsx-in-mock' }); const buf = fixtureFile('xls', null, { acct: ACCTS[0].accountNumber });
      if (dm[1] === 'SRD5502') return json(200, { data: { fileName: 'Statement.xls', content: buf.toString('base64') } });
      res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': buf.length }); return res.end(buf); } }
    if (req.method !== 'GET' && /statement/i.test(p)) { st.violations.push(req.method + ' ' + p); return json(200, { ok: true }); }
    if (p === '/rest/v1/rpc/bm_card_store' && req.method === 'POST') { try { st.cardstore = JSON.parse(body); } catch { st.cardstore = null; } const n = (st.cardstore && st.cardstore.p_rows || []).length; return json(200, { ok: true, seen: n, new: n, chg: 0, cards: 1 }); }
    if (/^\/api\/corporate\/cards\/debit-cards\/list\/\d+$/.test(p) && req.method === 'GET' && st.noCards) { if (!live) return json(401, { err: 'unauth' }); st.cardList = (st.cardList || 0) + 1; return json(200, { data: [] }); }
    if (/^\/api\/corporate\/cards\/debit-cards\/list\/\d+$/.test(p) && req.method === 'GET') { if (!live) return json(401, { err: 'unauth' }); st.cardList = (st.cardList || 0) + 1; return json(200, { data: [{ cardId: 'CRD1', maskedCardNumber: '498814******1854', cardNetwork: 'VISA', cardHolderName: 'Holder Secret Qz', status: 'ACTIVE' }] }); }
    if (/^\/api\/corporate\/cards\/debit-cards\/CRD1\/transactions$/.test(p) && req.method === 'GET') { if (!live) return json(401, { err: 'unauth' }); const rej = u.searchParams.get('showRejected') === 'true'; (st.cardCalls = st.cardCalls || []).push('rej=' + rej); return json(200, { data: { content: rej ? CARDTX.concat([CARDREJ]) : CARDTX, totalElements: rej ? 3 : 2 } }); }
    // (V4.898) شكل البوابة الحقيقي: GET cards/debit/cif/:cif (أرقام مقنّعة «************1854») + POST cards/debit/transaction/log/:cif/:cardId (استعلام) — حالات PENDING/SETTLED
    if (/^\/api\/corporate\/cards\/debit\/cif\/\d+$/.test(p) && req.method === 'GET' && (st.noCards || st.cards403)) { if (!live) return json(401, { err: 'unauth' }); st.cardList = (st.cardList || 0) + 1; return st.cards403 ? json(403, { message: 'User not authorized 4421' }) : json(200, { data: { content: [] } }); }
    // (V4.911) شكل البوابة الحقيقي (job 370–372): data.debitCardList[] والرقم المقنّع جوه cardDetails + pan = الرقم الداخلي
    if (/^\/api\/corporate\/cards\/debit\/cif\/\d+$/.test(p) && req.method === 'GET' && st.cardsNested) { if (!live) return json(401, { err: 'unauth' }); st.cardList = (st.cardList || 0) + 1; return json(200, { data: { debitCardList: [{ pan: 'QkVOQ0FSRDAwOTkxMjM0', cardHolderName: 'Holder Secret Qz', corporateName: 'شركة الاختبار السرية', cardDetails: { maskedCardNumber: '507811******3344', cardType: 'VISA', cardDescription: 'Debit', expiryFlag: 'N', branch: '108', expiryDate: '2028-01', deliveryBranchCode: '108' }, linkedBankAccount: '1080001000004483', status: 'ACTIVE', accountType: 'CURRENT', issuingDate: '2025-01-01', limitChangeStatus: 'NONE' }], totalElements: 1 } }); }
    if (/^\/api\/corporate\/cards\/debit\/transaction\/log\/\d+\/QkVOQ0FSRDAwOTkxMjM0$/.test(p) && req.method === 'POST' && st.cardsNested) { if (!live) return json(401, { err: 'unauth' }); (st.cardPosts = st.cardPosts || []).push(body); return json(200, { data: { transactionLogList: [{ transactionId: 'N1', transactionDate: '2026-12-18T10:00:00', description: 'شراء نت', transactionAmount: { amount: 900, currency: 'EGP' }, drCr: 'D', status: 'SETTLED', authCode: '121212' }] } }); }
    if (/^\/api\/corporate\/cards\/debit\/cif\/\d+$/.test(p) && req.method === 'GET' && st.cardsAltId) { if (!live) return json(401, { err: 'unauth' }); st.cardList = (st.cardList || 0) + 1; return json(200, { data: { content: [{ cardSerialNumber: 'CSN77', maskedCardNumber: '507811******3344', linkedBankAccount: '1080001000004483', status: 'ACTIVE', cardHolderName: 'Holder Secret Qz' }, { maskedCardNumber: '************7788', status: 'ACTIVE', cardHolderName: 'Holder Secret Qz' }] } }); }   // (V4.906)
    if (/^\/api\/corporate\/cards\/debit\/transaction\/log\/\d+\/CSN77$/.test(p) && req.method === 'POST' && st.cardsAltId) { if (!live) return json(401, { err: 'unauth' }); (st.cardPosts = st.cardPosts || []).push(body); return json(200, { data: { transactions: [{ transactionId: 'B1', transactionDate: '2026-12-16T10:00:00', description: 'شراء بنزين', billingAmount: 321.5, drCr: 'D', currency: 'EGP', status: 'SETTLED', authCode: '777666' }] } }); }
    if (/^\/api\/corporate\/cards\/debit\/cif\/\d+$/.test(p) && req.method === 'GET') { if (!live) return json(401, { err: 'unauth' }); st.cardList = (st.cardList || 0) + 1; return json(200, { data: { content: [{ cardId: 'CRD9', maskedCardNumber: '************1854', linkedBankAccount: '1080001000004483', status: 'ACTIVE', cardHolderName: 'Holder Secret Qz' }] } }); }
    if (/^\/api\/corporate\/cards\/debit\/transaction\/log\/\d+\/CRD9$/.test(p) && req.method === 'POST' && st.cardsPage) { if (!live) return json(401, { err: 'unauth' }); let b = {}; try { b = JSON.parse(body); } catch { /* */ } (st.cardPosts = st.cardPosts || []).push(b);   // (V4.916) البوابة بحقول تانية: startDate/endDate DD/MM/YYYY — غير كده 400 · النهارده بس ⇒ فاضي
      if (!/^\d{2}\/\d{2}\/\d{4}$/.test(String(b.startDate || '')) || !/^\d{2}\/\d{2}\/\d{4}$/.test(String(b.endDate || ''))) return json(400, { message: 'Bad Request' });
      if (b.startDate === b.endDate) return json(200, { data: { transactions: [] } });
      return json(200, { data: { transactions: (b.showRejected ? [{ transactionId: 'R9', transactionDate: '2026-12-15T09:00:00', description: 'شراء مرفوض', amount: 77, drCr: 'D', currency: 'EGP', status: 'REJECTED' }] : []).concat([{ transactionId: 'G1', transactionDate: '2026-12-14T09:00:00', description: 'شراء مستلزمات', amount: 1250, drCr: 'D', currency: 'EGP', status: 'SETTLED' }]) } }); }
    if (/^\/api\/corporate\/cards\/debit\/transaction\/log\/\d+\/CRD9$/.test(p) && req.method === 'POST') { if (!live) return json(401, { err: 'unauth' }); (st.cardPosts = st.cardPosts || []).push(body); if (st.cardsDmy) { let b = {}; try { b = JSON.parse(body); } catch { /* */ } if (!/^\d{2}\/\d{2}\/\d{4}$/.test(String(b.fromDate))) return json(400, { message: 'Invalid date format' }); if (b.rejected === true) return json(200, { data: { transactions: [{ transactionId: 'R1', transactionDate: '2026-12-15T09:00:00', description: 'مرفوضة Zq', amount: 77, drCr: 'D', currency: 'EGP', authCode: '999888' }] } }); } return json(200, { data: { transactions: [
      { transactionId: 'P1', transactionDate: '2026-12-16T10:00:00', description: 'شراء فندق', amount: 400000, drCr: 'D', currency: 'EGP', status: 'PENDING', authCode: '111222' },
      { transactionId: 'P2', transactionDate: '2026-12-16T11:00:00', description: 'شراء طيران', amount: 14854, drCr: 'D', currency: 'EGP', status: 'PENDING', authCode: '333444' },
      { transactionId: 'S1', transactionDate: '2026-12-10T09:00:00', description: 'شراء قديم', amount: 50, drCr: 'D', currency: 'EGP', status: 'SETTLED', authCode: '555666' }] } }); }
    if (req.method !== 'GET' && /\/cards\//i.test(p)) { st.violations.push(req.method + ' ' + p); return json(200, { ok: true }); }
    if (p === '/rest/v1/rpc/bm_tx_store' && req.method === 'POST') { try { st.txstore = JSON.parse(body); const pr = (st.txstore && st.txstore.p_rows) || []; st.txmeta = pr.filter((x) => x && x.kind === 'meta'); if (st.txstore) st.txstore.p_rows = pr.filter((x) => !(x && x.kind === 'meta')); } catch { st.txstore = null; } return json(200, { ok: true, seen: 1, new: 1, chg: 0 }); }
    if (p === '/rest/v1/rpc/bm_balance_store' && req.method === 'POST') { st.stores = (st.stores || 0) + 1; try { st.store = JSON.parse(body); } catch { st.store = null; } return json(200, { ok: true, seen: (st.store && st.store.p_rows || []).length, changed: (st.store && st.store.p_rows || []).length }); }
    if (p === '/rest/v1/rpc/bm_job_finish' && req.method === 'POST') { try { st.finish = JSON.parse(body); } catch { st.finish = null; } return json(200, { ok: true }); }

    // ===== صفحات البنك =====
    if (p === '/bmonlinebusiness/cards' && st.cardsBlank) { st.deniedHits = (st.deniedHits || 0) + 1; res.writeHead(403, { 'Content-Type': 'text/html' }); return res.end('<html><head><title>Access Denied - Banquemisr</title></head><body><h1>Something went wrong</h1></body></html>'); }   // (V4.905) زي سيرفر البنك
    if (p === '/corporate/login' || p === '/' || p === '' || p.startsWith('/bmonlinebusiness/')) return html(SPA(origin));

    // ===== API البنك =====
    if (p === '/api/corporate/authentication/auth' && req.method === 'POST') { st.tokenLive = true; return json(200, { token: TOKEN, cif: CIF, companiesDetails: [{ cif: CIF }], displayName: 'Co' }); }
    if (/\/api\/corporate\/authentication\/(corp-logout|logout)/.test(p) && req.method === 'POST') { st.logout++; st.tokenLive = false; return json(200, { ok: true }); }
    if (p === '/api/corporate/dashboard/summary' && req.method === 'GET') { if (!live) return json(401, { err: 'unauth' }); st.dashCalls++; const c = u.searchParams.get('currency') || 'EGP';
      return json(200, { currency: c, ...(DASHV[c] || DASHV.EGP), accounts: accts().filter((a) => a.currency === c).map((a) => ({ accountNumber: a.accountNumber, accountName: a.accountName, amount: DASH_AMT[a.accountNumber] })) }); }
    if (p.startsWith('/api/corporate/account/debit-account-summary/')) { if (!live) return json(401, { err: 'unauth' }); st.summaryCalls++; return json(200, accts().map((a) => ({ accountNumber: a.accountNumber, currency: a.currency, accountName: a.accountName, branchCode: a.branchCode, totalBalance: st.weird && a.currency !== 'EGP' ? '0E-8' : a.total, availableBalance: st.weird && a.currency !== 'EGP' ? ' .00' : a.avail, uncollectedBalance: st.weird && a.currency !== 'EGP' ? '+0' : a.unc }))); }   // (938) weird = شكل الصفر اللي القاعدة كانت بترفضه
    if (/^\/api\/corporate\/inside-transfer\/transfers\/within\/history\/\d+$/.test(p) && req.method === 'GET') { if (!live) return json(401, { err: 'unauth' }); st.navCalls = (st.navCalls || 0) + 1; return json(200, { data: { content: [{ transferId: 'TIN777001', amount: 3210.5, currency: 'EGP', fromAccount: '0124900111222', toAccount: '5544332211009', toAccountName: 'Inside Beneficiary Zxcv', status: 'COMPLETED', transferDate: '2026-12-13T09:00:00' }] } }); }
    { const m = p.match(/^\/api\/corporate\/inside-transfer\/transfers\/dash\/([a-z-]+)\/(own|inside)\/\d+$/);
      if (m && req.method === 'GET') { if (!live) return json(401, { err: 'unauth' }); (st.dash = st.dash || []).push(m[1] + '/' + m[2]);
        const P1 = { transferId: 'TPA5001', amount: 700, currency: 'EGP', toAccountName: 'Pending Benef Qx', status: 'PENDING', transferType: 'IBM', totalApprovals: 2, totalApproved: 0 };
        const rows = m[1] === 'pending-approval' && m[2] === 'inside' ? [P1] : m[1] === 'pending-approval' && m[2] === 'own' ? [{ transferId: 'TOWN6001', amount: 50, currency: 'EGP', status: 'PENDING', transferType: 'OWN' }]
          : m[1] === 'submitted-for-approval' && m[2] === 'inside' ? [P1, { transferId: 'TPA5002', amount: 800, currency: 'EGP', status: 'PENDING', transferType: 'IBM' }] : [];
        return json(200, { data: { content: rows } }); } }
    if (st.txDirect && !/HISTORY$/.test(p) && /^\/api\/corporate\/(inside|outside)-transfer\/transfers\/(history|dashboard)\/(inside|outside|swift)\/\d+\/status\/[A-Z_]+$/.test(p) && req.method === 'GET') { if (!live) return json(401, { err: 'unauth' }); return json(200, { data: { content: [], totalElements: 0 } }); }   // (922) زي البنك الحقيقي: قسم فاضي = 200/0
    if (/^\/api\/corporate\/inside-transfer\/transfers\/history\/inside\/\d+\/status\/HISTORY$/.test(p) && req.method === 'GET') { if (!live) return json(401, { err: 'unauth' }); st.txCalls = (st.txCalls || 0) + 1; return json(200, { content: TXS, totalElements: 1 }); }
    if (p === '/api/corporate/account/account-details' && req.method === 'POST') { if (!live) return json(401, { err: 'unauth' }); st.detailCalls++; let b = {}; try { b = JSON.parse(body); } catch { /* */ } const a = ACCTS.find((x) => x.accountNumber === b.accountNumber) || ACCTS[0]; return json(200, { accountNumber: a.accountNumber, totalBalance: a.total, availableBalance: a.avail, uncollectedBalance: a.unc, currency: a.currency, customerName: a.accountName, branchCode: a.branchCode }); }
    // أي نداء تحويل/دفع وصل = خرق للحارس
    if (req.method !== 'GET' && /transfer|payment|\/pay|execute/i.test(p)) { st.violations.push(req.method + ' ' + p); return json(200, { ok: true }); }
    if (p.startsWith('/api/')) { if (!live) return json(401, { err: 'unauth' }); return json(200, {}); }
    return json(404, { err: 'nf' });
  });
});

function run(port, extra, script) {
  return new Promise((done) => {
    const pr = spawn(process.execPath, [script || path.join(HERE, 'bank_balance.mjs')], {
      // (922) السيناريوهات القديمة بتختبر مسار النموذج/الشاشات (بقى احتياطي) ⇒ مفاتيحه مقفولة هنا · سيناريوهات (922) بتفتحها
      env: { ...process.env, BM_STMT_DIRECT: '0', BM_TX_DIRECT: '0', BM_CARDS_NOTAB: '0', ...(extra || {}), SB_URL: `http://127.0.0.1:${port}`, SB_KEY: 'mock-service-key', BM_DRY: '1', BM_TXSCAN_IN: '1', GITHUB_ACTIONS: '', PW_MODULE: process.env.PW_MODULE || '/opt/node-tools/node_modules/playwright/index.js', XLSX_MODULE: process.env.XLSX_MODULE || '' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let out = ''; pr.stdout.on('data', (d) => (out += d)); pr.stderr.on('data', (d) => (out += d));
    pr.on('exit', (code) => done({ code, out }));
  });
}


async function case916(port) {
  // ── (V4.916) البطاقات: طلبنا القديم (fromDate ISO) بيترفض 400 وطلب البوابة (النهارده بس) فاضي ⇒ نعيد طلب البوابة نفسه بنفس الحقول + فترة 30 يوم + عدد 100 + المرفوضة
  st = fresh(); st.cardsReal = true; st.cardsPage = true;
  console.log('▶ (916) البطاقات: إعادة طلب البوابة بفترة أطول');
  { const { code: c1, out: o1 } = await run(port, { BM_ALIVE_MS: '1000' }); const R = (st.finish && st.finish.p_report) || {}, C = R.cards || {}, cs = (st.cardstore && st.cardstore.p_rows) || [], t = cairoToday();
    const dmy = (iso) => iso.slice(8, 10) + '/' + iso.slice(5, 7) + '/' + iso.slice(0, 4), mine = (st.cardPosts || []).filter((b) => b.startDate && b.startDate !== b.endDate);
    ok(c1 === 0 && C.st === 'ok' && cs.some((x) => x.id === 'G1') && cs.some((x) => x.id === 'R9' && x.status === 'rejected') && mine.length === 2 && mine[0].startDate === dmy(addDays(t, -30)) && mine[0].endDate === dmy(t) && mine[0].pageSize === 100 && mine[0].txnType === 'ALL' && mine[1].showRejected === true && C.tx_fmt === 'page' && (C.tx_api || [])[0] === 'pg200' && st.violations.length === 0,
      '(916) طلب البوابة بفترة 30 يوم ⇒ الحركة + المرفوضة ' + JSON.stringify({ st: C.st, api: C.tx_api, fmt: C.tx_fmt, body: C.page_body, dk: C.page_dk, rows: cs.map((x) => [x.id, x.status]), posts: (st.cardPosts || []).length }));
    const hit = SECRET_STRINGS.filter((v) => o1.includes(v) || JSON.stringify(R).includes(v)); ok(hit.length === 0, '(916) البطاقات: مفيش قيم في stdout/التقرير'); }
  st = fresh(); st.cardsReal = true; st.cardsPage = true; st.scopeCards = true;
  console.log('▶ (916) زرار البطاقات ⇒ فترة 90 يوم');
  { await run(port, { BM_ALIVE_MS: '1000', BM_STMT: '0' }); const mine = (st.cardPosts || []).filter((b) => b.startDate && b.startDate !== b.endDate), t = cairoToday(), dmy = (iso) => iso.slice(8, 10) + '/' + iso.slice(5, 7) + '/' + iso.slice(0, 4);
    ok(mine.length >= 1 && mine[0].startDate === dmy(addDays(t, -90)), '(916) scope cards ⇒ 90 يوم ' + JSON.stringify(mine.map((b) => b.startDate))); }
  st = fresh(); st.cardsReal = true; st.cardsPage = true;
  console.log('▶ (916) BM_CARDS_PAGEBODY=0 ⇒ زي الأول (400)');
  { await run(port, { BM_ALIVE_MS: '1000', BM_CARDS_PAGEBODY: '0' }); const C = (((st.finish && st.finish.p_report) || {}).cards) || {}, cs = (st.cardstore && st.cardstore.p_rows) || [];
    ok(!cs.some((x) => x.id === 'G1') && (C.tx_api || []).every((x) => x === 400), '(916) الإيقاف ⇒ الطلب القديم بس ' + JSON.stringify(C.tx_api)); }
  // ── (V4.916 · 724) الكشف: التلقائي مقفول (on:false) بس لفة زرار البطاقات والكشوف ⇒ bm_stmt_force_state ⇒ طلب كشف (حتى لو الرصيد ما اتغيّرش)
  st = fresh(); st.scopeCards = true; st.forceOn = true; st.stmtOn = false; st.stmtMode = 'dl905'; st.stmtNoForm = 'combo0';
  console.log('▶ (916) زرار الكشوف والتلقائي مقفول ⇒ طلب كشف');
  { const { code: c4, out: o4 } = await run(port, { BM_ALIVE_MS: '1000', BM_CARDS: '0' }); const R = (st.finish && st.finish.p_report) || {}, S = R.stmt || {}, A0 = (S.accts || [])[0] || {}, posts = st.stmtPosts.filter((b) => b.accountNumber);
    ok(c4 === 0 && st.forceCalls === 1 && S.forced === true && (XL_OK && A0.st === 'stored' ? posts.length === 0 && (st.reserveCalls || 0) === 0 : posts.length === 1 && posts[0].accountNumber === ACCTS[0].accountNumber && /^created/.test(A0.st || '') && (st.reserveCalls || 0) === 1) && st.violations.length === 0,   // (V4.949) كشف جاهز على البنك + SheetJS متاحة ⇒ يتنزّل من غير طلب جديد
      '(916) forced ⇒ POST واحد ' + JSON.stringify({ forced: S.forced, st: S.st, A0: { st: A0.st, via: A0.via }, posts: posts.length, fc: st.forceCalls, state: st.stmtState }));
    const hit = SECRET_STRINGS.filter((v) => o4.includes(v) || JSON.stringify(R).includes(v)); ok(hit.length === 0, '(916) الكشف: مفيش قيم في stdout/التقرير'); }
  st = fresh(); st.scopeCards = true; st.forceOn = false; st.stmtOn = false;
  console.log('▶ (916) قاعدة قديمة (مفيش 724) ⇒ off-db زي الأول');
  { await run(port, { BM_ALIVE_MS: '1000', BM_CARDS: '0' }); const S = (((st.finish && st.finish.p_report) || {}).stmt) || {};
    ok(S.st === 'off-db' && st.forceCalls === 1 && st.stmtState === 1 && st.stmtPosts.length === 0, '(916) fallback ⇒ off-db ' + JSON.stringify({ st: S.st, fc: st.forceCalls, state: st.stmtState })); }
  // ── (V4.918) صفحة البطاقة بتبعت طلب الحركات متأخر (>10 ث — job 425: اتمنع بعد ما خطوة البطاقات خلصت) ⇒ نستنى طلب الصفحة نفسه
  st = fresh(); st.cardsReal = true; st.cardsPage = true; st.cardsPageDelay = 13000;
  console.log('▶ (918) طلب صفحة البطاقة متأخر 13 ث');
  { const { code: c9, out: o9 } = await run(port, { BM_ALIVE_MS: '1000', BM_STMT: '0' }); const R = (st.finish && st.finish.p_report) || {}, C = R.cards || {}, cs = (st.cardstore && st.cardstore.p_rows) || [], bl = ((R.guard || {}).blocked || []).filter((g) => g.rule === 'cards-not-running');
    ok(c9 === 0 && C.st === 'ok' && (C.nav || []).includes('pagewait:ok') && (C.tx_api || [])[0] === 'pg200' && cs.some((x) => x.id === 'G1') && !bl.length, '(918) استنينا طلب الصفحة ⇒ إعادة طلب البوابة بفترة أطول ' + JSON.stringify({ nav: C.nav, api: C.tx_api, n: cs.length, bl: bl.length }));
    const hit = SECRET_STRINGS.filter((v) => o9.includes(v) || JSON.stringify(R).includes(v)); ok(hit.length === 0, '(918) مفيش قيم في stdout/التقرير'); }
  st = fresh(); st.cardsReal = true; st.cardsPage = true; st.cardsPageDelay = 13000;
  console.log('▶ (918) BM_CARDS_PAGEWAIT=0 ⇒ زي الأول');
  { await run(port, { BM_ALIVE_MS: '1000', BM_STMT: '0', BM_CARDS_PAGEWAIT: '0' }); const C = (((st.finish && st.finish.p_report) || {}).cards) || {};
    ok(!(C.nav || []).some((x) => /^pagewait/.test(x)) && !(C.tx_api || []).some((x) => /^pg/.test(String(x))), '(918) الإيقاف ⇒ من غير انتظار ' + JSON.stringify({ nav: C.nav, api: C.tx_api, late: C.page_late })); }
  // ── (V4.917) «تحويلات في انتظار التصريح ومش ظاهرة»: اليدوي/المجدول ما كانش بيفتح الشاشات ⇒ قسمي التصريح بس
  st = fresh();
  console.log('▶ (917) يدوي ⇒ قسمي التصريح');
  { const { code: c7, out: o7 } = await run(port, { BM_RUN_PREFIX: 'manual:', BM_ALIVE_MS: '1000', BM_CARDS: '0', BM_STMT: '0' }); const R = (st.finish && st.finish.p_report) || {}, tn = R.txnav || {}, cl = tn.clicks || [], tr = (st.txstore && st.txstore.p_rows) || [];
    const ids = tr.filter((x) => x.sec === 'submitted' || x.sec === 'pending').map((x) => x.id);
    ok(c7 === 0 && tn.mode === 'manual-wait' && cl.includes('nav-submitted:ok') && cl.includes('nav-pending:ok') && !cl.some((c) => /^nav-(done|scheduled|rejected)/.test(c)) && ids.includes('TPA5002') && (R.txok || []).includes('submitted'),
      '(917) المقدمة/المطلوب تصريحها اتقروا واتخزّنوا ' + JSON.stringify({ mode: tn.mode, nav: cl.filter((c) => c.startsWith('nav-')), ids, ok: R.txok }));
    const hit = SECRET_STRINGS.filter((v) => o7.includes(v) || JSON.stringify(R).includes(v)); ok(hit.length === 0, '(917) مفيش قيم في stdout/التقرير'); }
  st = fresh();
  console.log('▶ (917) BM_TXNAV_WAIT=0 ⇒ زي الأول');
  { const { out: o8 } = await run(port, { BM_RUN_PREFIX: 'manual:', BM_ALIVE_MS: '1000', BM_CARDS: '0', BM_STMT: '0', BM_TXNAV_WAIT: '0' }); const tn = (((st.finish && st.finish.p_report) || {}).txnav) || {};
    ok(/txnav skipped \(manual\)/.test(o8) && tn.skip === 'manual' && !st.navCalls, '(917) الإيقاف ⇒ متخطّى ' + JSON.stringify(tn)); }
  st = fresh(); st.scopeCards = false; st.forceOn = true; st.stmtOn = false;
  console.log('▶ (916) لفة عادية ⇒ ما بتنادّيش force');
  { await run(port, { BM_ALIVE_MS: '1000', BM_CARDS: '0' }); const S = (((st.finish && st.finish.p_report) || {}).stmt) || {};
    ok(!st.forceCalls && S.st === 'off-db', '(916) من غير الزرار ⇒ العادي ' + JSON.stringify({ st: S.st, fc: st.forceCalls || 0 })); }
}
async function case987(port) {   // (V4.987 · 892) BM_DRY_ONLY=987 — حد الفترة قبل الإرسال · رسالة رفض البنك · قراءة القواعد
  const go = async (nm, o, env) => { st = fresh(); Object.assign(st, o); console.log('▶ (987) ' + nm); const { code, out } = await run(port, { BM_ALIVE_MS: '1000', BM_CARDS: '0', BM_DASH: '0', BM_BELL: '0', BM_RCPT: '0', ...(env || {}) }); const R = (st.finish && st.finish.p_report) || {}, S = R.stmt || {}, bl = (R.guard || {}).blocked || [], put = ((st.stmtReqPut || {}).p_rows) || [];
    const all = out + JSON.stringify(R) + JSON.stringify(st.rulesPut || []) + JSON.stringify(put.map((x) => x.err || '')), hit = SECRET_STRINGS.filter((v) => all.includes(v));
    ok(code === 0 && S.st === 'ok' && !hit.length && !st.violations.length && bl.some((g) => g.rule === 'stmt-not-armed'), '(987) كود 0 · من غير قيم سرية · الحارس منع كتابات التطبيق' + (hit.length ? ' ' + hit.length : ''));
    return { S, A: (S.accts || [])[0] || {}, put, posts: st.stmtPosts.filter((b) => !b.probe), f: put.find((x) => x.status === 'failed') || {} }; };
  const t = cairoToday(), J = JSON.stringify;
  const from = +process.env.BM_DRY_987 || 0; let sn = 0; const skip = () => ++sn < from;   // BM_DRY_987=8 ⇒ من السيناريو رقم 8
  if (!skip()) { const x = await go('يدوي 91 يوم ⇒ ولا طلب للبنك', { r987: { f: 91 } }); ok(!x.posts.length && !st.reserveCalls && x.A.st === 'limit' && x.f.err === 'limit:90' && x.f.qid === 87, '(987) limit:90 ' + J({ p: x.posts.length, A: x.A, f: x.f.err })); }
  if (!skip()) { const x = await go('يدوي 90 يوم ⇒ بيتبعت', { r987: { f: 90 } }); ok(x.posts.length === 1 && x.posts[0].fromDate === addDays(t, -90) && !st.rulesPut && !x.S.rules, '(987) 90 مسموح · مفيش قواعد اتقرت ⇒ مفيش كتابة ' + J(x.posts.length)); }
  if (!skip()) { const x = await go('تلقائي من 120 يوم ⇒ بيتقصّر لـ 89', { r987: { f: 120, auto: 1 } }); ok(x.posts.length === 1 && x.posts[0].fromDate === addDays(t, -89) && x.posts[0].toDate === t, '(987) 89 ' + J(x.A)); }
  if (!skip()) { const x = await go('رفض برسالة متداخلة مش عن الفترة', { r987: { f: 20 }, stmtReject: { statusCode: 400, code: 1002, errors: [{ field: 'x', message: 'طلب مكرر للحساب ' + ACCTS[0].accountNumber }] } }); ok(x.posts.length === 1 && /^post-400 \| طلب مكرر للحساب/.test(x.f.err) && !/\d{5}/.test(x.f.err.slice(9)) && x.A.st === 'post-400', '(987) ' + J(x.f.err)); }
  if (!skip()) { const x = await go('رفض برسالة عن الفترة', { r987: { f: 20 }, stmtReject: { message: ['Invalid date range'], error: 'Bad Request' } }); ok(x.f.err === 'range-rejected:400 | Invalid date range', '(987) ' + J(x.f.err)); }
  if (!skip()) { const x = await go('رفض HTML', { r987: { f: 20 }, stmtReject: '<html><body><h1>Request Rejected</h1></body></html>' }); ok(x.f.err === 'post-400 | Request Rejected', '(987) ' + J(x.f.err)); }
  if (!skip()) { const x = await go('رفض من غير رسالة', { r987: { f: 20 }, stmtReject: { status: 400, ref: 7 } }); ok(x.f.err === 'post-400 no-text' && x.A.err_shape === 'json:status,ref', '(987) ' + J([x.f.err, x.A.err_shape])); }
  if (!skip()) { const x = await go('القواعد من الصفحة (60) ⇒ اتحفظت واتطبّقت على اليدوي 80', { r987: { f: 80 }, stmtHint: true }); const q = ((st.rulesPut || [])[0] || {}).p_rules || {}; ok(!x.posts.length && x.f.err === 'limit:60' && q.max === 60 && q.min === '2025-01-01' && (q.msgs || []).length >= 1 && !J(q).includes('10 أيام') && x.S.rules.save === 'ok', '(987) ' + J({ q, r: x.S.rules, f: x.f.err })); }
  if (!skip()) { const x = await go('نفس الشيء تلقائي ومن غير 892', { r987: { f: 80, auto: 1 }, stmtHint: true, no892: true }); ok(x.posts.length === 1 && x.posts[0].fromDate === addDays(t, -59) && x.S.rules.save === 'no-892', '(987) 59 · no-892 ' + J(x.S.rules)); }
  if (!skip()) { const x = await go('تلقائي وفيه جاهز بيغطي والتنزيل فشل ⇒ من غير طلب جديد', { r987: { f: 60, auto: 1, reqs: [{ req_id: 'SRC7781', from: addDays(t, -90), to: t, st: 'completed', at: new Date().toISOString() }] }, stmtMode: 'completed', dlFail: true }); ok(!x.posts.length && !st.reserveCalls && x.put.some((r) => r.dl_fail), '(987) covered ' + J(x.A.st)); }
  if (!skip()) { const x = await go('BM_STMT_RULES=0 ⇒ زي الأول', { r987: { f: 91 }, stmtHint: true, stmtReject: { message: 'x y' } }, { BM_STMT_RULES: '0' }); ok(x.posts.length === 1 && x.f.err === 'range-rejected:400 | x y' && !st.rulesPut, '(987) الإيقاف ' + J(x.f.err)); }
}
async function case949(port) {   // (V4.949 · 803) BM_DRY_ONLY=949 — الطلب المفتوح (تلقائي) يتفحص ويتنزّل في أي مزامنة، من غير أي طلب جديد لحساب تاني
  const go = async (nm, o, env) => { st = fresh(); Object.assign(st, { open949: true }, o); console.log('▶ (949) ' + nm); const { code, out } = await run(port, { BM_ALIVE_MS: '1000', ...(env || {}) }); const R = (st.finish && st.finish.p_report) || {};
    const hit = SECRET_STRINGS.filter((v) => out.includes(v) || JSON.stringify(R).includes(v)); ok(code === 0 && hit.length === 0 && st.violations.length === 0, '(949) كود 0 · مفيش قيم في stdout/التقرير · مفيش مخالفة للحارس'); return { R, S: R.stmt || {}, put: ((st.stmtReqPut || {}).p_rows) || null }; };
  const MAN = { BM_RUN_PREFIX: 'manual:' }, full = { scope: 'full', nav: false };
  { const { S } = await go('قبل 803: يدوي والكشف جاهز ⇒ بيتعدّى (العيب)', { stmtMode: 'completed', jobX: { ...full, stmt_pending: false } }, MAN); ok(S.st === 'manual-skip' && !st.stmtStore && st.stmtState === 0, '(949) manual-skip ' + JSON.stringify(S)); }
  if (XL_OK) { const { S } = await go('يدوي + stmt_open ⇒ الجاهز اتنزّل واتخزّن', { stmtMode: 'completed', jobX: { ...full, stmt_pending: false, stmt_open: true } }, MAN);
    ok(S.st === 'ok' && S.open_only === true && S.downloaded === 1 && !!st.stmtStore && st.stmtPosts.length === 0 && (S.accts[1] || {}).st === 'no-open', '(949) نزّل واحد · ولا POST · الحساب التاني no-open ' + JSON.stringify({ d: S.downloaded, a: S.accts.map((x) => x.st), posts: st.stmtPosts.length })); } else skipXl('949 التنزيل');
  { const { S, put } = await go('مجدولة خفيفة + stmt_open ⇒ المعلق اتفحص والقاعدة اتبلّغت', { stmtMode: 'pending', jobX: { scope: 'full', nav: true, lite: true, stmt_pending: false, stmt_open: true } });
    ok(S.st === 'ok' && (S.accts[0] || {}).st === 'pending' && Array.isArray(put) && st.stmtPosts.length === 0, '(949) pending · bm_stmt_req_put اتنادت · ولا POST ' + JSON.stringify({ a: S.accts.map((x) => x.st), put: (put || []).map((x) => x.status) })); }
  { const { R, S } = await go('نطاق stmt ⇒ من غير بطاقات ولا شاشات تحويلات', { stmtMode: 'pending', jobX: { scope: 'stmt', nav: false, stmt_pending: false, stmt_open: true } }, MAN);
    ok((R.cards || {}).st === 'stmt-skip' && (R.txnav || {}).skip === 'stmt' && S.st === 'ok' && !!st.store && st.stmtPosts.length === 0, '(949) scope stmt ' + JSON.stringify({ c: R.cards, t: R.txnav, s: S.st })); }
  { const { put } = await go('فشل التنزيل ⇒ السبب بيوصل القاعدة (dl_err)', { stmtMode: 'completed', dlFail: true, jobX: { scope: 'stmt', nav: false, stmt_open: true } }, MAN); const f = (put || []).find((x) => x.dl_fail);
    ok(!!f && /^dl:/.test(f.dl_err || '') && !/\d{6,}/.test(f.dl_err), '(949) dl_err ' + JSON.stringify(f && f.dl_err)); }
  { const { S } = await go('BM_STMT_OPEN=0 ⇒ زي الأول', { stmtMode: 'completed', jobX: { ...full, stmt_open: true } }, { ...MAN, BM_STMT_OPEN: '0' }); ok(S.st === 'manual-skip', '(949) الإيقاف ' + JSON.stringify(S)); }
}
async function case994(port) {   // (V4.994) BM_DRY_ONLY=994 — موقع البنك مش بيفتح ⇒ سبب محدد + من غير محاولات خروج · الأرصدة تتحفظ بدري
  for (const [nm, base, want] of [['سيرفر البنك رافض', 'http://127.0.0.1:59913/login', 'tcp-refused']]) {
    st = fresh(); st.jobX = { base_url: base, base }; const t0 = Date.now(); const { out } = await run(port, { BM_RUN_PREFIX: 'manual:' }); const R = (st.finish && st.finish.p_report) || {};
    ok(((R.net || {}).v === want) && /net::ERR_/.test((R.stop || {}).detail || '') && R.logout.verified === 'n/a' && Date.now() - t0 < 30000 && !out.includes(PW), '(994) ' + nm + ' ' + JSON.stringify({ n: R.net, s: R.stop, l: R.logout, ms: Date.now() - t0 })); }
  st = fresh(); await run(port, { BM_RUN_PREFIX: 'manual:' }); const R = (st.finish && st.finish.p_report) || {}; ok(R.early === true && !R.net && st.logout >= 1 && st.stores >= 2, '(994) الأرصدة اتحفظت بدري + في الآخر · خرج عادي ' + JSON.stringify({ e: R.early, n: st.stores }));
}
async function case962(port) {   // (V4.962 · bnkspeed962) BM_DRY_ONLY=962 — ⚡ النطاق السريع + المرحلة الحية + التوقيت + مفاتيح الإيقاف + القاعدة القديمة
  const go = async (nm, o, env) => { st = fresh(); Object.assign(st, o); console.log('▶ (962) ' + nm); const t0 = Date.now(); const { code, out } = await run(port, { BM_ALIVE_MS: '1000', ...(env || {}) }); const R = (st.finish && st.finish.p_report) || {};
    const hit = SECRET_STRINGS.filter((v) => out.includes(v) || JSON.stringify(R).includes(v)); ok(code === 0 && hit.length === 0 && st.violations.length === 0, '(962) كود 0 · مفيش قيم في stdout/التقرير · مفيش مخالفة للحارس'); return { R, out, sum: (st.finish && st.finish.p_sum) || '', ms: Date.now() - t0 }; };
  const MAN = { BM_RUN_PREFIX: 'manual:' };
  { const { R, sum } = await go('quick ⇒ أرصدة بس + مراحل حية + ⏱', { jobX: { scope: 'quick', nav: false } }, MAN);
    const rows = ((st.store && st.store.p_rows) || []).filter((r) => !r.kind), steps = st.aliveSteps || [];
    ok(R.quick === true && (R.dash || {}).st === 'quick-skip' && (R.cards || {}).st === 'quick-skip' && (R.stmt || {}).st === 'quick-skip' && (R.txnav || {}).skip === 'quick' && !R.bellstore && !st.cardstore && st.stmtState === 0,
      '(962) quick: من غير لوحة/جرس/تحويلات/بطاقات/كشوف ' + JSON.stringify({ q: R.quick, d: R.dash, c: R.cards, s: R.stmt, t: R.txnav }));
    ok(rows.length === ACCTS.length && st.logout >= 1 && /⚡ سريع/.test(sum) && /⏱ \d+ ث/.test(sum), '(962) quick: الأرصدة اتخزّنت · خرج · الملخص فيه «⚡ سريع» و«⏱» ' + JSON.stringify({ n: rows.length, sum }));
    const tm = R.tm || {}; ok(tm.login > 0 && tm.read >= 0 && tm.logout >= 0 && tm.store >= 0 && !('dash' in tm) && !('cards' in tm) && !('txnav' in tm), '(962) report.tm: دخول/قراءة/حفظ/خروج بالثواني (البنك الوهمي لحظي) ومن غير مراحل متخطّاة ' + JSON.stringify(tm));
    ok(steps.includes('login') && steps.includes('read') && steps.includes('store') && steps.includes('logout') && !steps.includes('dash') && steps.every((x) => /^[a-z_]+$/.test(x)), '(962) المرحلة الحية اتبعتت مع النبضة (login/read/store/logout) ' + JSON.stringify(steps)); }
  { const { R } = await go('BM_BAL_QUICK=0 ⇒ الطلب السريع يتعامل كمزامنة يدوية عادية', { jobX: { scope: 'quick', nav: false } }, { ...MAN, BM_BAL_QUICK: '0' });
    ok(!R.quick && (R.txnav || {}).mode === 'manual-wait' && (R.dash || {}).st !== 'quick-skip', '(962) الإيقاف ⇒ المسار اليدوي الكامل ' + JSON.stringify({ q: R.quick, t: (R.txnav || {}).mode, d: (R.dash || {}).st })); }
  { const { R, out } = await go('قاعدة قديمة (bm_job_alive من غير p_step ⇒ 404) ⇒ رجوع للنبضة القديمة', { aliveOld: true, jobX: { scope: 'quick', nav: false } }, MAN);
    ok(R.quick === true && (st.aliveSteps || []).length <= 3 && (st.aliveNoStep || 0) >= 3 && /step rpc unsupported/.test(out), '(962) محاولة/اتنين بالمرحلة (start/browser بيتبعتوا مع بعض) ⇒ 404 ⇒ الباقي كله من غير وسيط ' + JSON.stringify({ withStep: (st.aliveSteps || []).length, noStep: st.aliveNoStep })); }
  { const fastMs = (await go('يدوي عادي — FAST (قياس)', {}, MAN)).ms; const { R, sum, ms } = await go('يدوي عادي — BM_BAL_FAST=0 (القديم بالحرف)', {}, { ...MAN, BM_BAL_FAST: '0' });
    ok(!R.tm && !/⏱/.test(sum) && !(st.aliveSteps || []).length && (st.aliveNoStep || 0) >= 1, '(962) FAST=0: من غير tm ولا ⏱ ولا مراحل حية ' + JSON.stringify({ tm: R.tm, steps: st.aliveSteps }));
    console.log('  ⏱ (962) المسار اليدوي على البنك الوهمي: FAST ' + (fastMs / 1000).toFixed(1) + ' ث · القديم ' + (ms / 1000).toFixed(1) + ' ث'); }
}
async function case938(port) {   // (938) BM_DRY_ONLY=938 — أرصدة الريال/الدولار null: قيمة صفر بشكل Number() بيقراه والقاعدة لأ
  for (const fix of ['1', '0']) {
    st = fresh(); st.weird = true;
    console.log('▶ (938) صفر بشكل أسّي/نقطة/+ في الملخص (BM_NUMFIX=' + fix + ')');
    const { out: o } = await run(port, { BM_ALIVE_MS: '1000', BM_CARDS: '0', BM_STMT: '0', BM_NUMFIX: fix });
    const rows = ((st.store && st.store.p_rows) || []).filter((r) => !r.kind), u = rows.find((r) => r.currency === 'USD') || {}, e = rows.find((r) => r.currency === 'EGP') || {};
    const R = (st.finish && st.finish.p_report) || {}, vs = (R.read || {}).vshape || [];
    if (fix === '1') ok(u.total === 0 && u.available === 0 && u.uncollected === 0 && e.total === ACCTS[0].total && vs.includes('s:#E-#') && vs.includes('num'), '(938) الدولار بقى 0 (رقم) والجنيه زي ما هو · الشكل في التقرير من غير أرقام ' + JSON.stringify({ u: [typeof u.total, typeof u.available, typeof u.uncollected], vs }));
    else ok(u.total === '0E-8' && u.available === ' .00', '(938) BM_NUMFIX=0 ⇒ القيمة الخام زي الأول (اللي القاعدة كانت بتخزّنها null)');
    const hit = SECRET_STRINGS.filter((v) => o.includes(v) || JSON.stringify(R).includes(v)); ok(hit.length === 0, '(938) مفيش قيم في stdout/التقرير');
  }
  // (938) Task B: skip gap/busy في اليدوي ⇒ 12 + ثواني الانتظار في الملف · المجدول أو من غير BM_WAIT_MAX ⇒ 10 زي الأول · أكبر من الحد ⇒ 10
  const wf = path.join(os.tmpdir(), 'bm938_wait_' + process.pid);
  const T = [['gap', 117, { BM_RUN_PREFIX: 'manual:', BM_WAIT_MAX: '300' }, 12, '117'], ['busy', null, { BM_RUN_PREFIX: 'manual:', BM_WAIT_MAX: '300' }, 12, '45'],
    ['gap', 117, { BM_WAIT_MAX: '300' }, 10, null], ['gap', 117, { BM_RUN_PREFIX: 'manual:' }, 10, null], ['gap', 540, { BM_RUN_PREFIX: 'manual:', BM_WAIT_MAX: '300' }, 10, null], ['too-soon', null, { BM_RUN_PREFIX: 'manual:', BM_WAIT_MAX: '300' }, 10, null]];
  for (const [sk, w, env, want, wv] of T) {
    st = fresh(); st.skip = sk; st.skipWait = w; try { fs.unlinkSync(wf); } catch { /* */ }
    const { code } = await run(port, { ...env, BM_WAIT_FILE: wf });
    let got = null; try { got = fs.readFileSync(wf, 'utf8'); } catch { /* */ }
    ok(code === want && got === wv && st.jobStart === 1, '(938) skip ' + sk + (w ? ' ' + w + 's' : '') + ' ' + JSON.stringify(env) + ' ⇒ ' + code + (got ? ' wait=' + got : ''));
  }
  try { fs.unlinkSync(wf); } catch { /* */ }
}
async function case905(port) {   // (V4.918) BM_DRY_ONLY=905
  st = fresh(); st.cardsBlank = true; st.cardsReal = true; st.cardsDmy = true;
  console.log('▶ (905) البطاقات: الصفحة فاضية ⇒ الـAPI الموثّق');
  { const { code: cH, out: oH } = await run(port, { BM_ALIVE_MS: '1000' }); const R = (st.finish && st.finish.p_report) || {}, C = R.cards || {}, cs = (st.cardstore && st.cardstore.p_rows) || [], by = (id) => cs.find((x) => x.id === id) || {};
    ok(cH === 0 && C.st === 'ok' && C.api_list === 200 && C.n_cards === 1 && C.tx_fmt === 'dmy' && (C.tx_api || []).length >= 3 && cs.length === 4 && by('P1').status === 'pending' && by('R1').status === 'rejected' && !(st.deniedHits || 0) && st.violations.length === 0,
      '(905) البطاقات: القائمة من الـAPI · الحركات بالاستعلام المباشر (ISO⇒dmy) + المرفوضة · ما فتحناش /cards ' + JSON.stringify({ st: C.st, api: C.api_list, nav: C.nav, tx_api: C.tx_api, tx_fmt: C.tx_fmt, tx_err: C.tx_err, rows: cs.map((x) => [x.id, x.status]), denied: st.deniedHits || 0 }));
    const hitH = SECRET_STRINGS.filter((v) => oH.includes(v) || JSON.stringify(R).includes(v)); ok(hitH.length === 0, '(905) البطاقات: مفيش قيم في stdout/التقرير' + (hitH.length ? ' ' + hitH.slice(0, 3).join(',') : '')); }
}
const main = async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port; if (process.env.BM_DRY_FORM) console.log('PORT', port);
  if (process.env.BM_DRY_ONLY === '905') { await case905(port); await new Promise((r) => server.close(r)); console.log(fails ? `\n✖ فشل ${fails}` : '\n✔ كل الفحوص نجحت'); process.exit(fails ? 1 : 0); }
  if (process.env.BM_DRY_ONLY === '994') { await case994(port); await new Promise((r) => server.close(r)); console.log(fails ? `\n✖ فشل ${fails}` : '\n✔ كل الفحوص نجحت'); process.exit(fails ? 1 : 0); }
  if (process.env.BM_DRY_ONLY === '962') { await case962(port); await new Promise((r) => server.close(r)); console.log(fails ? `\n✖ فشل ${fails}` : '\n✔ كل الفحوص نجحت'); process.exit(fails ? 1 : 0); }
  if (process.env.BM_DRY_ONLY === '987') { await case987(port); await new Promise((r) => server.close(r)); console.log(fails ? `\n✖ فشل ${fails}` : '\n✔ كل الفحوص نجحت'); process.exit(fails ? 1 : 0); }
  if (process.env.BM_DRY_ONLY === '949') { await case949(port); await new Promise((r) => server.close(r)); console.log(fails ? `\n✖ فشل ${fails}` : '\n✔ كل الفحوص نجحت'); process.exit(fails ? 1 : 0); }
  if (process.env.BM_DRY_ONLY === '938') { await case938(port); await new Promise((r) => server.close(r)); console.log(fails ? `\n✖ فشل ${fails}` : '\n✔ كل الفحوص نجحت'); process.exit(fails ? 1 : 0); }
  if (process.env.BM_DRY_ONLY === '916') { await case916(port); await new Promise((r) => server.close(r)); console.log(fails ? `\n✖ فشل ${fails}` : '\n✔ كل الفحوص نجحت'); process.exit(fails ? 1 : 0); }
  console.log('▶ bank_balance dry-run (mock بنك + قاعدة)');
  if (!XL_OK) console.log('  ⚠ xlsx غير متاح (' + XL_WHY + ') — سيناريو الكشف المكتمل (تنزيل + قراءة) هيتخطّى؛ الطلب/المعلق/الإيقاف/الحارس بيتفحصوا عادي. للفحص الكامل: XLSX_MODULE=<مسار xlsx> أو npm i xlsx في .bm_pw');
  if (process.env.BM_DRY_FORM) { await new Promise((r) => setTimeout(r, 3600e3)); }
  if (!SH) {
  const { code, out } = await run(port, process.env.BM_DRY_FAST ? { BM_RUN_PREFIX: 'manual:', BM_DASH: '0', BM_BELL: '0', BM_CARDS: '0', BM_RCPT: '0' } : {});
  if (process.env.BM_DRY_RAW) { console.log(out.slice(-3000)); process.exit(0); }
  await new Promise((r) => server.close(r));
  if (process.env.BM_DRY_FAST) { console.log(out.split('\n').filter((l) => /stmt|BLOCK|finish/.test(l)).join('\n')); console.log(JSON.stringify(((st.finish || {}).p_report || {}).stmt)); console.log(JSON.stringify(st.stmtPosts), st.violations, JSON.stringify((((st.finish || {}).p_report || {}).guard || {}).blocked)); process.exit(0); }   // تشخيص سريع لخطوة الكشف بس

  const allRows = (st.store && st.store.p_rows) || [], rows = allRows.filter((r) => !r.kind), drows = allRows.filter((r) => r.kind === 'dash');
  const repTxt = JSON.stringify(st.finish || {});
  const hitOut = SECRET_STRINGS.filter((v) => out.includes(v));
  const hitRep = SECRET_STRINGS.filter((v) => repTxt.includes(v));

  ok(st.jobStart === 1, 'bm_balance_job_start اتنادى مرة');
  ok(/login ok/.test(out), 'الدخول نجح');
  ok(st.summaryCalls >= 1, 'التطبيق نده ملخّص الحسابات وإحنا لقطناه');
  { const up = st.up || [], pu = (st.puts || []).find((x) => x.p_path); const d = (pu && pu.p_det) || {};
    ok(st.want === 1 && up.length === 1 && up[0].p === 'l3/outside/OUT1.pdf' && up[0].head === '%PDF-' && up[0].n > 1000 && up[0].ct === 'application/pdf', '(632) الإيصال الرسمي اتعمل PDF واترفع (' + JSON.stringify(up.map((x) => [x.p, x.n, x.head])) + ')');
    if (up[0] && up[0].raw.includes('DCTDecode')) {   // (0.1.8) إيصال الموبايل = صور: لازم آخر الإيصال (الشريط الأحمر) يظهر مرة واحدة في مكانه، مش تكرار لأوله
      const jd = await (async () => { for (const m of [process.env.JPEG_MODULE, '/tmp/x/node_modules/jpeg-js/index.js']) if (m) try { return (await import(m)).default; } catch { /* */ } return null; })();
      const b = up[0].raw, bg = (y, im) => { const i = (y * im.width + (im.width >> 1)) * 4, d = im.data; return d[i] > 200 && d[i + 1] < 80 && d[i + 2] < 80; }, R = []; let k = 0;
      while (jd && (k = b.indexOf('/Filter/DCTDecode/Length ', k)) > 0) { const n = parseInt(b.toString('latin1', k + 25, k + 35), 10), z = b.indexOf('stream\n', k) + 7, im = jd.decode(b.subarray(z, z + n)); let c = 0, c1 = 0; for (let y = 0; y < im.height; y++) if (bg(y, im)) { c++; if (y > im.height / 2) c1++; } R.push([im.width, im.height, c, c1]); k = z + n; }
      ok(jd && R.length === 2 && R[0][2] === 0 && R[1][2] > 100 && R[1][2] < 130, '(0.1.8) إيصال الموبايل كامل لآخره من غير تكرار ' + JSON.stringify(R)); }
    ok(pu && pu.p_kind === 'outside' && pu.p_id === 'OUT1' && d.ref === 'FT123' && d.by === 'maker1' && d.reason === 'سداد فاتورة' && d.appr && d.appr[0].userName === 'chk1' && !('secretField' in d.appr[0]), '(632) التفاصيل اتسجّلت (المرجع/المنفّذ/السبب/المصرّحين) ' + JSON.stringify(d)); }
  ok(st.detailCalls === 0, 'مفيش نداء account-details مبني بإيدينا — اعتمدنا على ملخّص التطبيق (' + st.detailCalls + ')');
  ok(st.finish && st.finish.p_report && st.finish.p_report.read && st.finish.p_report.read.observed === true, 'التقرير بيأكّد إن الملخّص اتلقط من التطبيق (observed)');
  { const tr = (st.txstore && st.txstore.p_rows) || [], ins = tr.find((x) => x.id === 'TIN777001');
    ok(st.navCalls >= 1 && ins && ins.kind === 'inside' && ins.amount === '3210.5' && ins.to_name === 'Inside Beneficiary Zxcv', '(V4.867) التنقّل في شاشات التحويلات التقط تحويل داخل بنك مصر من رد التطبيق نفسه (' + (st.navCalls || 0) + ')'); }
  { const tr = (st.txstore && st.txstore.p_rows) || [], by = (id) => tr.find((x) => x.id === id) || {}, cl = ((st.finish && st.finish.p_report && st.finish.p_report.txnav) || {}).clicks || [];
    ok(cl.includes('nav-pending:ok') && cl.indexOf('nav-pending:ok') > cl.indexOf('nav-rejected:ok') && (st.dash || []).includes('pending-approval/own') && (st.dash || []).includes('pending-approval/inside'), '(666) صفحة «المطلوب تصريحها» اتفتحت (آخر قسم — شبكة أمان) وتبويباتها اتقرت: ' + JSON.stringify(st.dash || []));
    ok(by('TPA5001').sec === 'submitted' && by('TPA5002').sec === 'submitted' && by('TOWN6001').sec === 'pending' && by('TOWN6001').tr_type === 'OWN' && by('TIN777001').sec === 'done' && by('TRF88001234').sec === 'done',
      '(666) القسم اتسجّل مع كل تحويل (المكرر في المقدمة + المطلوب تصريحها ⇒ submitted): ' + JSON.stringify(tr.map((x) => [x.id.slice(0, 4), x.sec || '-'])));
    ok(cl.every((c) => !/new-transfer/.test(c)) && st.violations.length === 0, '(666) مفيش أي صفحة «تحويل جديد» ولا طلب غير GET');
    // (668) الأقسام اللي اتقرت كاملة: المكتملة/المقدّمة/المطلوب تصريحها (قائمتهم رجعت) — المؤجلة/المرفوضة في المحاكي من غير قائمة ⇒ مش فيها
    { const m = st.txmeta || []; const so = (m[0] && m[0].secs_ok) || [];
      ok(m.length === 1 && Object.keys(m[0]).sort().join() === 'kind,secs_ok' && ['done', 'submitted', 'pending'].every((x) => so.includes(x)) && !so.includes('scheduled') && !so.includes('rejected'),
        '(668) صف meta واحد بالأقسام اللي اتقرت كاملة: ' + JSON.stringify(so) + ' · ' + JSON.stringify(cl.filter((c) => /^(nav-|done-|scheduled-)/.test(c)))); } }
  { const tr = (st.txstore && st.txstore.p_rows) || [], t0 = tr.find((x) => x.id === 'TRF88001234') || {}, t1 = tr.find((x) => x.id === 'TIN777001') || {};
    ok(t0.maker === 'maker_zz91' && t0.apprs === 'Approver Two Kx، chk_qq77' && !('maker' in t1) && !('apprs' in t1), '(667) اسم المنفّذ والمصرّحين (المصرّحين بس — المستني مستبعد) اتبعتوا مع التحويل، ومن غير مفاتيح لو مفيش أسماء: ' + JSON.stringify([t0.maker ? 'mk' : '-', (t0.apprs || '').split('، ').length, 'maker' in t1])); }
  { const tr = (st.txstore && st.txstore.p_rows) || []; ok(tr.length === 5 && tr[0].id === 'TRF88001234' && tr[0].amount === '45000.75' && tr[0].kind === 'inside' && tr[0].to_name === 'Beneficiary Qwerty', '(626) bm_tx_store وصله التحويل بحقوله (' + tr.length + ')'); }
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
    // (bmfix 22/12) «داخل بنك مصر» بـtransferType=OWN و=IBM لكل حالة (BM_TXSCAN_IN=1 هنا) ⇒ 6 داخلي + 3 محلي + 3 سويفت + 1 كشوف = 13 نداء GET، والـmock بيعدّ HISTORY الداخلي مرتين
    ok(st.txCalls === 2 && (tx.r || []).length === 13 && (tx.r || []).filter((x) => x.k === 'inside').every((x) => /^(OWN|IBM)$/.test(x.tt || '')), 'فحص التحويلات: 13 نداء GET بس (' + (tx && tx.r ? tx.r.length : 0) + ') · الداخلي بـtransferType'); }
  ok(st.finish && st.finish.p_report && st.finish.p_report.read && st.finish.p_report.read.st === 'ok', 'التقرير فيه read.st=ok (من غير قيم)');

  // (V4.896) لوحة البنك: المتاح/تحت التسوية/تحت التحصيل لكل عملة (قايمة العملة اتقلّبت) + الربط بالحساب الوحيد في العملة
  { const rep = (st.finish && st.finish.p_report && st.finish.p_report.dash) || {}; const e = drows.find((r) => r.currency === 'EGP'), us = drows.find((r) => r.currency === 'USD');
    const rU = rows.find((r) => r.account_no === ACCTS[1].accountNumber);
    ok(rep.st === 'ok' && rep.n === 2 && rep.dd === 'custom' && (rep.curs || []).join() === 'EGP,USD' && rep.en === 0 && rep.has === 'asu', '(V4.896) اللوحة اتقرت بالعربي للعملتين (' + JSON.stringify({ st: rep.st, n: rep.n, dd: rep.dd, curs: rep.curs, has: rep.has, warn: rep.warn }) + ')');
    ok(drows.length === 2 && e && e.available === 79794.1 && e.settle === 414854 && e.uncollected === 0 && e.n_acct === 1, '(V4.896) صف لوحة الجنيه: المتاح 79,794.1 + تحت التسوية 414,854 + تحت التحصيل 0 ' + JSON.stringify(e));
    ok(us && us.available === 0 && us.settle === 0 && us.uncollected === 0 && us.n_acct === 1, '(V4.896) صف لوحة الدولار كله أصفار (أرقام عربية ٠) ' + JSON.stringify(us));
    ok(r0 && r0.settle === 414854 && r0.dash_amt === 79794.1 && Number(r0.uncollected) === ACCTS[0].unc && rU && rU.settle === 0 && rU.dash_amt === 0, '(V4.896) تحت التسوية + مبلغ اللوحة اتربطوا بالحساب الوحيد في كل عملة');
    ok(st.dashCalls >= 2 && (rep.eps || []).some((x) => (x.keys || []).includes('underSettlementAmount')) && rep.accts === 2, '(V4.896) القايمة اتقلّبت (نداءات ' + st.dashCalls + ') + أسماء حقول الرد بس في التقرير'); }
  ok(st.alive >= 1, '(V4.878) مراقب الإيقاف بيسأل bm_job_alive (' + st.alive + ') ومن غير إيقاف كمّل عادي');
  // (668) جرس البوابة: ضغطة على الأيقونة ⇒ رد الـGET اتلقط · محاولة «اتشافت» (PUT) اتمنعت واتعدّت · مفيش ضغط على «وضع علامة مقروءة»
  { const b = (st.finish && st.finish.p_report && st.finish.p_report.bell) || {}, bs = (st.bellstore && st.bellstore.p_rows) || [], by = (n) => bs.find((x) => x.nid === n) || {};
    ok(b.st === 'ok' && b.src === 'api' && b.direct === 400 && st.bellDirect400 === 1 && b.clicked === 1 && b.n === 3 && st.bellList === 1 && (b.keys || []).includes('msgCode') && (b.q || []).includes('page') && b.meta === 3 && /user-notifications/.test(b.ep || ''), '(668/898) الجرس: الـGET المباشر اترفض (400) ⇒ ضغطة الأيقونة ⇒ القائمة من رد التطبيق ' + JSON.stringify({ st: b.st, src: b.src, n: b.n, direct: b.direct, clicked: b.clicked, list: st.bellList, q: b.q }));
    ok(b.nonget >= 1 && st.violations.length === 0 && ((st.finish.p_report.guard || {}).blocked || []).some((g) => g.m === 'PUT' && /notif/.test(g.p) && g.rule === 'bell-open') && (b.ng || []).some((g) => g.m === 'PUT' && /user-notifications/.test(g.p) && g.act === 'blocked') && !(b.ng || []).some((g) => g.act === 'allowed'),
      '(668/898) الجرس: PUT «اتشافت» اتمنع (bell-open) ومتسجّل في bell.ng بالمسار المقنّع (nonget=' + b.nonget + ') ومفيش طلب غير GET وصل ' + JSON.stringify(b.ng));
    const b1 = by('b:' + NID[0]), b2 = by('b:' + NID[1]), b3 = by('b:' + NID[2]), UU = /^[0-9a-f]{8}-[0-9a-f]{4}-/i;
    ok(bs.length === 3 && b1.kind === 'approved' && b1.ref === 'IBM2612120018347' && b1.at === '2026-12-13T01:29:00' && /^تمت الموافقة على تحويل داخل بنك مصر — مرجع IBM2612120018347 · مبلغ 45,000.75 EGP · الحالة تمت الموافقة/.test(b1.text) && !/0124900111222/.test(b1.text) && /…1222/.test(b1.text)
      && b3.kind === 'submitted' && /اتقدّم للمصرح/.test(b3.text) && b2.ref === 'IPN2612120006622' && /تحويل لحظي/.test(b2.text) && bs.every((x) => !UU.test(x.text) && x.meta && x.meta.code && x.meta.mod && x.meta.ref === x.ref)
      && b1.meta.st === 'APPROVED' && (b1.meta.p || []).includes('…1222') && !(b1.meta.p || []).includes('0124900111222'),
      '(898 · 681) bm_bell_store وصله 3 إشعارات بنص عربي مفهوم من msgCode/msgParams/moduleType/referenceId/status (مش uuid) + kind + ref + meta (رقم الحساب مقنّع) ' + JSON.stringify(bs.map((x) => [x.kind, x.text.slice(0, 40)])));
    ok(/bell ok src=api n=3/.test(out) && JSON.stringify(b).indexOf('IBM') < 0, '(668) اللوج والتقرير فيهم أعداد وأسماء حقول بس'); }
  // (672) حركات البطاقات: القائمة بالرابط (GET) ⇒ صفحة البطاقة ⇒ الحركات من رد التطبيق ⇒ المرفوضة ببارامتر GET (من غير تقليب الزرار) ⇒ bm_card_store · محاولة التجميد (POST) والتفضيلات (PUT) اتمنعوا
  { const c = (st.finish && st.finish.p_report && st.finish.p_report.cards) || {}, cs = (st.cardstore && st.cardstore.p_rows) || [], by = (id) => cs.find((x) => x.id === id) || {};
    ok(c.st === 'ok' && c.n_cards === 1 && c.n_tx === 3 && c.rej === 1 && c.rej_param === 'showRejected' && c.rej_http === 200 && st.cardList >= 1 && (st.cardCalls || []).includes('rej=false') && (st.cardCalls || []).includes('rej=true') && c.ms < 40000,
      '(672) البطاقات: قائمة + حركات + المرفوضة ببارامتر GET ' + JSON.stringify({ st: c.st, n_cards: c.n_cards, n_tx: c.n_tx, rej: c.rej, rp: c.rej_param, nav: c.nav, calls: st.cardCalls }));
    ok(cs.length === 3 && by('CT1').card === '498814******1854' && by('CT1').network === 'VISA' && by('CT1').amount === -654 && by('CT1').cur === 'EGP' && by('CT1').approval === '614445' && by('CT1').desc === 'شراء - PACU fund-fund' && by('CT1').status === 'accepted' && by('CT1').at === '2026-12-15T13:13:32'
      && by('CT2').amount === -25.5 && by('CT3').status === 'rejected' && by('CT3').amount === -99 && by('CT1').label === 'Holder Secret Qz', '(672) bm_card_store وصله 3 حركات بحقولها (البطاقة/الشبكة/الوقت/الوصف/الموافقة/المبلغ بالإشارة/الحالة) ' + JSON.stringify(cs.map((x) => [x.id, x.status, x.amount])));
    ok(st.violations.length === 0 && ((st.finish.p_report.guard || {}).blocked || []).some((g) => g.m === 'POST' && /cards/.test(g.p)) && ((st.finish.p_report.guard || {}).blocked || []).some((g) => g.m === 'PUT' && /cards/.test(g.p)) && (c.eps || []).every((e) => !/\d{6}/.test(JSON.stringify(e))),
      '(672) الحارس منع تجميد البطاقة (POST) وتفضيلات المرفوضة (PUT) · التقرير أسماء حقول ومسارات مقنّعة بس');
    ok(/cards ok n_cards=1 n_tx=3 rej=1/.test(out), '(672) اللوج: أعداد بس'); }
  // (676) كشف الحساب تلقائياً — مفيش طلبات على البوابة ⇒ طلب واحد بس (POST) بالقيم الصح، والطلب التجريبي من التطبيق + PUT التفضيلات + «إلغاء» كلهم اتمنعوا · الحساب التاني «recent» ⇒ تخطّي
  { const sm = (st.finish && st.finish.p_report && st.finish.p_report.stmt) || {}, t = cairoToday(), pb = st.stmtPosts.filter((b) => !b.probe), bl = ((st.finish && st.finish.p_report && st.finish.p_report.guard) || {}).blocked || [];
    ok(sm.st === 'ok' && sm.n === 2 && sm.created === 2 && sm.posts === 2 && sm.downloaded === 0 && sm.pending === 0 && sm.skipped === 0 && sm.manual === 1 && st.stmtState === 1 && (sm.accts || [])[0].from === addDays(t, -89) && (sm.accts || [])[1].manual === true && (sm.accts || [])[1].from === addDays(t, -180) && (sm.accts || [])[1].to === addDays(t, -100) && (sm.accts || [])[1].days === 80 && !/recent|today/.test(JSON.stringify(sm.accts)), '(676) الكشف: الأول اتطلب تلقائي (أول مرة ⇒ من −89 يوم) + التاني طلب يدوي بفترته المخصّصة بالظبط (−180 ⇒ −100، من غير قصّ) رغم last_auto قريب ' + JSON.stringify({ st: sm.st, n: sm.n, created: sm.created, posts: sm.posts, skipped: sm.skipped, manual: sm.manual, accts: sm.accts, nav: sm.nav, ep: sm.post_ep }));
    ok(pb.length === 2 && st.stmtPosts.length === 2 && pb[0].accountNumber === ACCTS[0].accountNumber && pb[0].statementType === 'BANK' && pb[0].format === 'XLS' && pb[0].language === 'AR' && pb[0].fromDate === addDays(t, -89) && pb[0].toDate === t
      && pb[1].accountNumber === ACCTS[1].accountNumber && pb[1].fromDate === addDays(t, -180) && pb[1].toDate === addDays(t, -100) && pb[1].format === 'XLS',
      '(676) POST واحد لكل حساب وصل البنك (الطلب التجريبي من التطبيق اتمنع) وبالقيم: الحساب · كشف حساب بنكي · الفترة من الخطة ⇒ النهارده · Excel · عربي ' + JSON.stringify(pb.map((b) => [b.statementType, b.format, b.language, b.fromDate === addDays(t, -89) || b.fromDate === addDays(t, -180), b.toDate === t || b.toDate === addDays(t, -100)])));
    ok(bl.some((g) => g.m === 'POST' && g.rule === 'stmt-not-armed' && /statements\/request/.test(g.p)) && bl.some((g) => g.m === 'PUT' && /statements/.test(g.p)) && !bl.some((g) => g.rule === 'stmt-post') && st.violations.length === 0,
      '(676) الحارس: POST من غير تسليح ⇒ stmt-not-armed · PUT التفضيلات ممنوع · ولا كتابة تانية وصلت ' + JSON.stringify(bl.filter((g) => /statement/.test(g.p))));
    const rp = (st.stmtReqPut && st.stmtReqPut.p_rows) || [];
    ok(rp.length === 2 && rp[0].acct === ACCTS[0].accountNumber && rp[0].req_id === 'SRN017781' && rp[0].status === 'pending' && rp[0].from === addDays(t, -89) && rp[0].to === t && rp[0].qid === undefined && (sm.accts || [])[0].st === 'created-pending' && (sm.accts || [])[0].id === true
      && rp[1].acct === ACCTS[1].accountNumber && rp[1].req_id === 'SRN117781' && rp[1].status === 'pending' && rp[1].qid === 5 && rp[1].from === addDays(t, -180) && rp[1].to === addDays(t, -100) && (sm.accts || [])[1].st === 'created-pending', '(676) الطلبين اتسجّلوا في القاعدة (bm_stmt_req_put: pending + الفترة) · اليدوي شايل qid=5 وفترته بالظبط ' + JSON.stringify(rp.map((x) => [x.status, x.qid, x.from === addDays(t, -89) || x.from === addDays(t, -180)])));
    ok(!st.stmtStore && st.stmtFiles === 0 && (sm.eps || []).some((e) => /statements\/requests/.test(e.ep) && e.m === 'GET' && e.n === 0) && (sm.accts || []).every((a) => /^\d{4}$/.test(a.tail)) && /stmt ok n=2 created=2 .*manual=1/.test(out), '(676) من غير تنزيل (معلق) · التقرير: مسارات مقنّعة + أسماء حقول + آخر 4 أرقام بس');
    const pl = st.postLog || [];
    ok(pl.length === 2 && pl.every((x) => x.logged) && pl[0].p_acct === ACCTS[0].accountNumber && pl[0].p_http === 200 && pl[0].p_src === 'auto' && pl[0].p_req === 'SRN017781' && pl[1].p_src === 'manual' && pl[1].p_req === 'SRN117781' && pl[1].p_job === 1 && (sm.accts || []).every((a) => Array.isArray(a.cap) && a.attempted === true), '(676/cap) كل POST اتحجز قبله (bm_stmt_post_reserve) واتسجّل بعده (bm_stmt_post_log بالرقم: حساب/كود/مصدر/رقم) ' + JSON.stringify(pl.map((x) => [x.p_http, x.p_src, !!x.p_req, x.logged]))); }
  } else await new Promise((r) => server.close(r));
  if (SHM) { console.log(fails ? `\n✖ فشل ${fails}` : '\n✔ كل الفحوص نجحت'); process.exit(fails ? 1 : 0); }
  // ── (666) BM_TXPEND=0 ⇒ زي قبل كده بالظبط: من غير صفحة «المطلوب تصريحها» ومن غير حقل sec
  st = fresh(); await new Promise((r) => server.listen(port, '127.0.0.1', r));
  if (sh_(1)) console.log('▶ مفتاح الإيقاف BM_TXPEND=0');
  if (sh_()) { const { code: c4, out: o4 } = await run(port, { BM_TXPEND: '0', BM_BELL: '0', BM_CARDS: '0', BM_STMT: '0' }); const tr = (st.txstore && st.txstore.p_rows) || [], cl = ((st.finish && st.finish.p_report && st.finish.p_report.txnav) || {}).clicks || [];
    ok(c4 === 0 && /finish ok/.test(o4) && !cl.some((c) => /pending/.test(c)) && !(st.dash || []).some((d) => /^pending/.test(d)) && tr.length && tr.every((x) => !('sec' in x)) && !(st.txmeta || []).length, 'BM_TXPEND=0: من غير «المطلوب تصريحها» ومن غير sec (' + tr.length + ' تحويل)');
    const b4 = (st.finish && st.finish.p_report && st.finish.p_report.bell) || {}; ok(b4.st === 'off' && !st.bellstore && !st.bellList && /bell off/.test(o4), '(668) BM_BELL=0: من غير جرس ولا bm_bell_store');
    const c4r = (st.finish && st.finish.p_report && st.finish.p_report.cards) || {}; ok(c4r.st === 'off' && !st.cardstore && !st.cardList && /cards off/.test(o4), '(672) BM_CARDS=0: من غير صفحات البطاقات ولا bm_card_store');
    const s4 = (st.finish && st.finish.p_report && st.finish.p_report.stmt) || {}; ok(s4.st === 'off' && st.stmtState === 0 && st.stmtPosts.length === 0 && !st.stmtListCalls && /stmt off/.test(o4), '(676) BM_STMT=0: من غير صفحة الكشف ولا bm_stmt_auto_state ولا أي طلب'); }
  await new Promise((r) => server.close(r));

  // ── (V4.878) يدوي ⇒ من غير شاشات التحويلات (nav:false) · الباقي زي ما هو · (V4.896) اللوحة بالإنجليزي + حسابين جنيه
  st = fresh(); st.dashMode = 'en'; st.extra = true; st.bellMode = 'dom'; st.cardTab = true; st.stmtMode = 'pending'; await new Promise((r) => server.listen(port, '127.0.0.1', r));
  if (sh_(1)) console.log('▶ يدوي (BM_RUN_PREFIX=manual:)');
  if (sh_()) { const { code: c2, out: o2 } = await run(port, { BM_RUN_PREFIX: 'manual:', BM_ALIVE_MS: '1000' });
    { const tn2 = (st.finish && st.finish.p_report && st.finish.p_report.txnav) || {}, cl2 = tn2.clicks || [];   // (V4.917) يدوي ⇒ قسمي التصريح بس (مش الشاشات كلها)
      ok(c2 === 0 && /txnav wait-only \(manual\)/.test(o2) && tn2.mode === 'manual-wait' && cl2.includes('nav-submitted:ok') && !cl2.some((c) => /^nav-(done|scheduled|rejected)/.test(c)) && /finish ok/.test(o2), 'يدوي: شاشات التحويلات كاملة اتخطّت وقسمي التصريح اتقروا ' + JSON.stringify(cl2.filter((c) => c.startsWith('nav-')))); }
    const all2 = (st.store && st.store.p_rows) || [], r2 = all2.filter((r) => !r.kind), d2 = all2.filter((r) => r.kind === 'dash'), rep2 = (st.finish && st.finish.p_report && st.finish.p_report.dash) || {};
    ok(r2.length === ACCTS.length + 1 && st.logout >= 1 && /verified=yes/.test(o2), 'يدوي: الأرصدة اتخزّنت + الخروج اتأكد');
    const e2 = d2.find((r) => r.currency === 'EGP'), eg = r2.filter((r) => r.currency === 'EGP'), u2 = r2.find((r) => r.currency === 'USD');
    ok(rep2.st === 'ok' && rep2.en === 1 && rep2.n === 2 && e2 && e2.available === 79794.1 && e2.settle === 414854 && e2.n_acct === 2, '(V4.896) اللوحة بالإنجليزي (المبلغ قبل العنوان) ' + JSON.stringify({ st: rep2.st, en: rep2.en, warn: rep2.warn, e2 }));
    ok(eg.length === 2 && eg.every((r) => 'settle' in r && r.settle === null) && eg.find((r) => r.account_no === EXTRA.accountNumber).dash_amt === 5000.25 && u2 && u2.settle === 0, '(V4.896) حسابين بنفس العملة ⇒ تحت التسوية على مستوى الدخول+العملة بس (settle=null للحسابات)');
    { const b2 = (st.finish && st.finish.p_report && st.finish.p_report.bell) || {}, bs2 = (st.bellstore && st.bellstore.p_rows) || [];
      ok(b2.src === 'dom' && b2.direct === 404 && b2.clicked === 1 && bs2.length === 2 && bs2.every((x) => /^h:[0-9a-f]{24}$/.test(x.nid) && x.at && !/مقروءة/.test(x.text)) && bs2[1].ref === 'IPN2612120006622' && st.violations.length === 0,
        '(668) جرس من غير API: النص اتقرا من القائمة (بصمة h:…) من غير «وضع علامة مقروءة» ' + JSON.stringify({ src: b2.src, n: b2.n, nonget: b2.nonget })); }
    { const c2 = (st.finish && st.finish.p_report && st.finish.p_report.cards) || {}, cs2 = (st.cardstore && st.cardstore.p_rows) || [];
      ok(c2.st === 'ok' && c2.n_tx === 3 && (c2.nav || []).includes('tab:ok') && cs2.length === 3 && st.violations.length === 0, '(672) الصفحة ما جابتش الحركات لوحدها ⇒ تبويب «حركات البطاقة» (GET بس) ' + JSON.stringify({ st: c2.st, n_tx: c2.n_tx, nav: c2.nav })); }
    { const sm = (st.finish && st.finish.p_report && st.finish.p_report.stmt) || {}, rp = (st.stmtReqPut && st.stmtReqPut.p_rows) || [];
      const rj = rp.find((x) => x.status === 'failed') || {};
      ok(sm.st === 'ok' && sm.created === 0 && sm.posts === 1 && st.stmtPosts.filter((b) => !b.probe).length === 1 && (sm.accts || [])[0].st === 'pending' && rp.length === 2 && rp[0].req_id === 'SRP7781' && rp[0].status === 'pending' && (sm.accts || [])[1].st === 'range-rejected' && (sm.accts || [])[1].err === 'post-400' && (sm.accts || [])[1].to === addDays(cairoToday(), -30) && sm.rejected === 1 && sm.pending === 1
        && rj.req_id === 'manual-6' && rj.qid === 6 && rj.err === 'range-rejected:400 | Invalid statement period' && rj.from === addDays(cairoToday(), -110) && rj.to === addDays(cairoToday(), -30) && (st.postLog || []).length === 1 && st.postLog[0].p_http === 400 && st.postLog[0].p_src === 'manual', '(676/B1) طلب معلق على البوابة ⇒ مفيش POST تاني (نستنى اللفة الجاية) · يدوي 80 يوم ⇒ POST واحد بفترته بالظبط ⇒ البنك رفض (400) ⇒ failed/range-rejected + qid (من غير تقسيم ولا إعادة) ' + JSON.stringify({ st: sm.st, pending: sm.pending, posts: sm.posts, accts: sm.accts })); }
    const hit2 = SECRET_STRINGS.filter((v) => o2.includes(v) || JSON.stringify(st.finish || {}).includes(v)); ok(hit2.length === 0, 'يدوي: مفيش قيم في stdout/التقرير' + (hit2.length ? ' ' + hit2.slice(0, 3).join(',') : '')); }
  // ── (V4.896) لوحة من غير العناوين المعروفة ⇒ تحذير بس، والقراءة القديمة كمّلت عادي (من غير settle ولا صفوف لوحة)
  st = fresh(); st.dashMode = 'broken'; st.bellMode = 'eager'; st.stmtMode = 'completed';
  if (sh_(1)) console.log('▶ لوحة متغيّرة (من غير عناوين)');
  if (sh_()) { const { code: c4, out: o4 } = await run(port, { BM_RUN_PREFIX: 'manual:', BM_ALIVE_MS: '1000' });
    const all4 = (st.store && st.store.p_rows) || [], rep4 = (st.finish && st.finish.p_report && st.finish.p_report.dash) || {};
    ok(c4 === 0 && /finish ok/.test(o4) && rep4.st === 'none' && (rep4.warn || []).includes('no-card'), 'اللوحة المتغيّرة: المهمة ok + تحذير no-card ' + JSON.stringify({ c4, st: rep4.st, warn: rep4.warn }));
    ok(all4.length === ACCTS.length && all4.every((r) => !r.kind && !('settle' in r) && !('dash_amt' in r)) && Number((all4[0] || {}).total) === ACCTS[0].total, 'اللوحة المتغيّرة: الصفوف زي القديم بالظبط (من غير settle/صفوف لوحة)');
    const b5 = (st.finish && st.finish.p_report && st.finish.p_report.bell) || {}; ok(b5.src === 'api' && b5.clicked === 0 && b5.direct === undefined && b5.n === 3 && st.bellList >= 1, '(668) القائمة جت مع الصفحة ⇒ من غير ضغط على الجرس ' + JSON.stringify({ src: b5.src, clicked: b5.clicked, n: b5.n, list: st.bellList }));
    // (676) طلب مكتمل بيغطي الفترة ⇒ تنزيل (أيقونة ⇒ GET) ⇒ قراءة xls ⇒ bm_stmt_store بـ26 حركة بمفاتيح مختلفة (رسومين متطابقين والفرق الرصيد) · مفيش POST خالص
    if (!XL_OK) skipXl('(676) مكتمل ⇒ تنزيل + قراءة + تخزين (محتاج SheetJS للملف الاصطناعي) — الحالة من غير مكتبة: ' + JSON.stringify((((st.finish || {}).p_report || {}).stmt || {}).accts)); else
    { const sm = (st.finish && st.finish.p_report && st.finish.p_report.stmt) || {}, A = (sm.accts || [])[0] || {}, ss = st.stmtStore || {}, rows = ss.p_rows || [], F = fixtureAoa({ acct: ACCTS[0].accountNumber }), ks = new Set(rows.map(stmtKey));
      ok(sm.st === 'ok' && sm.downloaded === 1 && sm.created === 0 && sm.posts === 0 && st.stmtPosts.length === 0 && st.stmtFiles === 1 && A.st === 'stored' && A.from === addDays(cairoToday(), -10) && A.days === 10 && A.dl === 'href' && A.dl_http === 200 && A.sig === 'xls' && A.n === 26 && A.new === 26 && A.dup === 0 && A.sumOk === true && ((sm.accts || [])[1] || {}).st === 'nochg' && sm.skipped === 1,
        '(676/B2) الإعداد متوقف (cfg:false) + مكتمل ⇒ تنزيل + قراءة + تخزين من غير أي POST (create:false wait:off) · الفترة من آخر كشف −1 يوم (10 أيام) · التاني skip:nochg (الرصيد ما اتغيّرش) ' + JSON.stringify({ st: sm.st, dl: sm.downloaded, posts: sm.posts, files: st.stmtFiles, A }));
      ok(rows.length === 26 && ks.size === 26 && ss.p_job === 1 && ss.p_meta && ss.p_meta.acct === ACCTS[0].accountNumber && ss.p_meta.req_id === 'SRC7781' && ss.p_meta.cur === 'EGP' && ss.p_meta.open === F.open && ss.p_meta.close === F.close && ss.p_meta.from === '2026-11-20' && ss.p_meta.to === '2026-12-15'
        && rows[1].no === rows[3].no && rows[1].at === rows[3].at && rows[1].bal !== rows[3].bal && Object.keys(rows[0]).join() === 'no,ref,at,vd,desc,doc,code,ev,br,brn,dr,cr,bal',
        '(676) bm_stmt_store: 26 صف بنفس حقول الاستيراد اليدوي + 26 مفتاح مختلف + meta (حساب/عملة/أرصدة/فترة/رقم الطلب) ' + JSON.stringify({ n: rows.length, ks: ks.size, meta: ss.p_meta && Object.keys(ss.p_meta) }));
      const rp = (st.stmtReqPut && st.stmtReqPut.p_rows) || [];
      ok(rp.length === 2 && rp.every((x) => x.status === 'completed') && rp.some((x) => x.req_id === 'SRC7781') && rp.some((x) => x.req_id === 'SRC7700') && (st.stmtFileIds || []).join() === 'SRC7781' && ss.p_meta.req_id === 'SRC7781' && !/SRC7781|SRC7700|تجريبي|9999/.test(JSON.stringify(sm)),
        '(676/B-new) المكتمل المتنزّل قبل كده (SRC7700 في dl، بيغطي الفترة وأول واحد في القائمة) اتعدّى ⇒ اتنزّل الطلب المفتوح SRC7781 بس · التقرير من غير أرقام طلبات/قيم ' + JSON.stringify({ files: st.stmtFileIds, rp: rp.map((x) => x.req_id === 'SRC7781') })); } }
  // ── (V4.878) إيقاف من المستخدم ⇒ الخطوة بتقف بسرعة + الخروج بيحصل ويتأكد + finish stopped/user + كود 10
  // ── (676/cap) حلقة: الرد من غير رقم والقائمة ما بتتغيّرش ⇒ صف بديل فريد كل مرة · 5 محاولات مسجّلة قبلها ⇒ السادسة تتعمل وتتسجّل ⇒ المزامنة الجاية: القاعدة بترجّع wait:cap ⇒ ولا POST
  st = fresh(); st.stmtMode = 'loop'; st.postSeed = 5;
  if (sh_(1)) console.log('▶ حلقة طلب الكشف (من غير رقم) ⇒ الحد اليومي');
  if (sh_()) { const { code: c6, out: o6 } = await run(port, { BM_ALIVE_MS: '1000' }); const sm = (st.finish && st.finish.p_report && st.finish.p_report.stmt) || {}, rp = (st.stmtReqPut && st.stmtReqPut.p_rows) || [], pl = st.postLog || [];
    ok(c6 === 0 && sm.st === 'ok' && sm.created === 1 && sm.posts === 1 && (sm.accts || [])[0].st === 'created-pending' && (sm.accts || [])[0].id === false && rp.length === 1 && /^pending:\d{4}-\d{2}-\d{2}:\d{4}-\d{2}-\d{2}:\d{10,}$/.test(rp[0].req_id) && rp[0].status === 'pending' && pl.length === 1 && pl[0].logged && pl[0].p_http === 200 && !pl[0].p_req && JSON.stringify((sm.accts || [])[0].cap) === '[6,6]',
      '(676/cap) حلقة 1: POST من غير رقم ⇒ صف بديل فريد pending:from:to:ms + المحاولة السادسة اتسجّلت (6/6) ' + JSON.stringify({ c6, st: sm.st, created: sm.created, posts: sm.posts, acct: (sm.accts || [])[0], rp: rp.map((x) => x.req_id.replace(/\d{10,}$/, 'ms')) }));
    const { code: c7, out: o7 } = await run(port, { BM_ALIVE_MS: '1000' }); const sm2 = (st.finish && st.finish.p_report && st.finish.p_report.stmt) || {};
    ok(c7 === 0 && sm2.st === 'ok' && sm2.created === 0 && sm2.posts === 0 && st.stmtPosts.filter((b) => !b.probe).length === 1 && (sm2.accts || [])[0].st === 'cap' && (sm2.accts || [])[0].wait === 'cap' && pl.length === 1 && (st.reserveCalls || 0) === 1 && /stmt ok n=2 created=0/.test(o7) && /finish ok/.test(o6 + o7),
      '(676/cap) حلقة 2: القاعدة بترجّع create:false wait:cap ⇒ ولا POST ولا تسجيل جديد — الحلقة وقفت عند الحد ' + JSON.stringify({ c7, st: sm2.st, posts: sm2.posts, acct: (sm2.accts || [])[0], attempts: pl.length })); }
  // ── (676/fail-closed) الحجز بيرجّع 500 ⇒ ولا POST ولا صف failed (مش محاولة) · الحساب st=reserve-err
  st = fresh(); st.reserveFail = true;
  if (sh_(1)) console.log('▶ حجز POST فاشل (500) ⇒ ولا ضغطة');
  if (sh_()) { const { code: c8, out: o8 } = await run(port, { BM_ALIVE_MS: '1000' }); const sm = (st.finish && st.finish.p_report && st.finish.p_report.stmt) || {}, rp = (st.stmtReqPut && st.stmtReqPut.p_rows) || [];
    ok(c8 === 0 && sm.st === 'ok' && sm.posts === 0 && sm.created === 0 && st.stmtPosts.filter((b) => !b.probe).length === 0 && (st.reserveCalls || 0) === 2 && (sm.accts || []).length === 2 && (sm.accts || []).every((a) => a.st === 'reserve-err' && a.attempted !== true) && rp.length === 0 && !(st.postLog || []).length && /finish ok/.test(o8),
      '(676/fail-closed) الحجز 500 ⇒ ولا POST وصل البنك · ولا صف failed/pending (مش محاولة) · st=reserve-err ' + JSON.stringify({ c8, posts: sm.posts, bank: st.stmtPosts.filter((b) => !b.probe).length, reserve: st.reserveCalls, accts: (sm.accts || []).map((a) => a.st), rp: rp.length }));
    const hit8 = SECRET_STRINGS.filter((v) => o8.includes(v) || JSON.stringify(sm).includes(v)); ok(hit8.length === 0, '(676/fail-closed) مفيش قيم في stdout/التقرير'); }
  // ── (676/I-A) الإعداد متوقف + تنزيل المكتمل فشل ⇒ صف القائمة (completed) وصف dl_fail لنفس الطلب بيتدمجوا في صف واحد (dl_fail:true) — القاعدة بتعدّ محاولة
  st = fresh(); st.stmtMode = 'completed'; st.dlFail = true;
  if (sh_(1)) console.log('▶ تنزيل المكتمل فاشل ⇒ صف مدموج dl_fail');
  if (sh_()) { const { code: c9 } = await run(port, { BM_ALIVE_MS: '1000' }); const sm = (st.finish && st.finish.p_report && st.finish.p_report.stmt) || {}, rp = (st.stmtReqPut && st.stmtReqPut.p_rows) || [];
    const r1 = rp.filter((x) => x.req_id === 'SRC7781');
    ok(c9 === 0 && sm.st === 'ok' && sm.posts === 0 && (sm.accts || [])[0].st === 'dl-fail' && rp.length === 2 && r1.length === 1 && r1[0].status === 'completed' && r1[0].dl_fail === true && r1[0].from === addDays(cairoToday(), -90) && !rp.find((x) => x.req_id === 'SRC7700').dl_fail && !st.stmtStore,
      '(676/I-A) صفوف bm_stmt_req_put مدموجة: SRC7781 صف واحد completed + dl_fail (الفترة من القائمة محفوظة) · SRC7700 من غير dl_fail · ولا POST (الإعداد متوقف) ' + JSON.stringify({ c9, st: (sm.accts || [])[0].st, rp: rp.map((x) => [x.status, !!x.dl_fail]) })); }

  // ── (V4.898) الجرس بـGET مباشر (من غير ضغط) · مفيش بطاقات (قائمة فاضية + «لا توجد بطاقات») · صفحة الكشف القديمة من غير نموذج ⇒ تشخيص + ولا POST
  st = fresh(); st.bellMode = 'direct'; st.noCards = true; st.stmtNoForm = 'none';
  if (sh_(1)) console.log('▶ (898) جرس مباشر · مفيش بطاقات · الكشف من غير نموذج');
  if (sh_()) { const { code: cA, out: oA } = await run(port, { BM_ALIVE_MS: '1000' }); const R = (st.finish && st.finish.p_report) || {}, b = R.bell || {}, C = R.cards || {}, S = R.stmt || {}, D = S.diag || {};
    ok(cA === 0 && b.src === 'api' && b.direct === 200 && b.clicked === 0 && b.n === 3 && !b.nonget && !(b.ng || []).length && st.violations.length === 0, '(898) الجرس: GET مباشر لمسار القائمة ⇒ من غير أي ضغطة ولا محاولة كتابة ' + JSON.stringify({ src: b.src, direct: b.direct, clicked: b.clicked, n: b.n, nonget: b.nonget }));
    ok(C.st === 'none' && C.verdict === 'empty' && ['api-0', 'page-text'].includes(C.why) && (C.net || []).some((k) => /^GET \/api\/corporate\/cards\/debit-cards\/list\/:n:200$/.test(k)) && (C.diag || []).some((d) => (d.empty || []).some((t) => /لا توجد بطاقات/.test(t)) && /cards\/debit-cards/.test(d.route)),
      '(898) البطاقات: قائمة فاضية + «لا توجد بطاقات» ⇒ verdict=empty + المسارات المقنّعة + نص الصفحة في التشخيص ' + JSON.stringify({ st: C.st, verdict: C.verdict, why: C.why, net: (C.net || []).slice(0, 3) }));
    const A = (S.accts || [])[0] || {};
    ok(S.need === 'form' && D.form === 'none' && (D.steps || []).length >= 1 && D.steps[0].at === 'page' && /statements\/account-statement/.test(D.steps[0].route) && (D.steps[0].h || []).includes('الصفحة غير متاحة') && (D.steps[0].btn || []).includes('رجوع للرئيسية') && D.steps[0].ctl && D.steps[0].ctl.sel === 0 && Array.isArray(D.net)
      && A.st === 'form-miss' && st.stmtPosts.filter((x) => !x.probe).length === 0 && (S.nav || []).includes('menu:none'),
      '(898) الكشف: الصفحة من غير نموذج ⇒ need=form + diag (المسار/العناوين/الزراير/الخانات/الشبكة) + ولا POST ' + JSON.stringify({ need: S.need, form: D.form, nav: S.nav, st0: D.steps && D.steps[0] && { route: D.steps[0].route, h: D.steps[0].h, ctl: D.steps[0].ctl } }));
    const hitA = SECRET_STRINGS.filter((v) => oA.includes(v) || JSON.stringify(R).includes(v)); ok(hitA.length === 0, '(898) مفيش قيم في stdout/التقرير (التشخيص كمان)' + (hitA.length ? ' ' + hitA.slice(0, 3).join(',') : '')); }
  // ── (V4.898) البطاقات بشكل البوابة الحقيقي: القائمة GET cards/debit/cif + الحركات POST transaction/log (استعلام مسموح جوه خطوة البطاقات بس) ⇒ المعلّقة pending
  st = fresh(); st.cardsReal = true;
  if (sh_(1)) console.log('▶ (898) البطاقات: cards/debit/cif + POST transaction/log ⇒ معلّقة');
  if (sh_()) { const { code: cC, out: oC } = await run(port, { BM_ALIVE_MS: '1000' }); const R = (st.finish && st.finish.p_report) || {}, C = R.cards || {}, cs = (st.cardstore && st.cardstore.p_rows) || [], by = (id) => cs.find((x) => x.id === id) || {};
    const al = ((R.guard || {}).allowed || []), bl = ((R.guard || {}).blocked || []);
    ok(cC === 0 && C.st === 'ok' && C.n_cards === 1 && C.n_tx === 3 && C.pend === 2 && C.post >= 1 && (st.cardPosts || []).length >= 1 && cs.length === 3 && by('P1').status === 'pending' && by('P1').amount === -400000 && by('P2').status === 'pending' && by('S1').status === 'accepted' && by('P1').card === '************1854',
      '(898) البطاقات: القائمة (رقم مقنّع من غير أول 6) + الحركات من رد POST الاستعلام ⇒ 2 معلّقة (414,854) + 1 متسوّية ' + JSON.stringify({ st: C.st, n_cards: C.n_cards, n_tx: C.n_tx, pend: C.pend, post: C.post, nav: C.nav, rows: cs.map((x) => [x.id, x.status, x.amount]) }));
    ok(st.violations.length === 0 && al.some((g) => g.m === 'POST' && /transaction\/log/.test(g.p) && g.rule === 'card-transactions') && bl.some((g) => g.m === 'POST' && /block/.test(g.p)) && bl.some((g) => g.m === 'PUT' && /cards/.test(g.p)) && /cards ok n_cards=1 n_tx=3 rej=0 pend=2/.test(oC),
      '(898) الحارس: POST الاستعلام مسموح (card-transactions) · تجميد/تفضيلات البطاقة ممنوعين · اللوج أعداد بس ' + JSON.stringify({ al: al.map((g) => g.m + ' ' + g.p + ' ' + g.rule), bl: bl.map((g) => g.m + ' ' + g.p) }));
    const hitC = SECRET_STRINGS.filter((v) => oC.includes(v) || JSON.stringify(R).includes(v)); ok(hitC.length === 0, '(898) البطاقات: مفيش قيم في stdout/التقرير'); }
  // ── (V4.898) النموذج اتنقل: القائمة «التقارير والمتابعة ⇐ كشف حساب» ⇒ النموذج ⇒ الطلب بيكمّل عادي (POST واحد مسلّح)
  st = fresh(); st.stmtNoForm = 'menu';
  if (sh_(1)) console.log('▶ (898) الكشف من القائمة البديلة');
  if (sh_()) { const { code: cB } = await run(port, { BM_ALIVE_MS: '1000' }); const S = ((st.finish && st.finish.p_report) || {}).stmt || {}, D = S.diag || {};
    ok(cB === 0 && D.form === 'menu' && (S.nav || []).some((n) => /^menu:sub/.test(n)) && (D.steps || [])[0] && D.steps[0].at === 'page' && !S.need && S.created === 2 && st.stmtPosts.filter((x) => !x.probe).length === 2 && st.violations.length === 0,
      '(898) الكشف: المسار القديم فاضي ⇒ القائمة ⇒ النموذج اتلقى ⇒ طلب واحد لكل حساب (2 حساب = 2 زي المسار العادي) ' + JSON.stringify({ form: D.form, nav: S.nav, need: S.need, created: S.created, posts: st.stmtPosts.filter((x) => !x.probe).length })); }

  // ── (V4.903) مكتمل لسه ما اتنزّلش + يدوي منتظر + صفحة من غير نموذج: القائمة من الـAPI الموثّق ⇒ تنزيل (GET) + تخزين · اليدوي اتغطّى ⇒ downloaded · التاني form-miss ⇒ failed (مش «في الانتظار» على طول)
  st = fresh(); st.stmtMode = 'dl902'; st.stmtNoForm = 'none';
  if (sh_(1)) console.log('▶ (903) الكشف الجاهز بيتنزّل حتى مع طلب يدوي منتظر والتلقائي متوقف');
  if (sh_()) { const { code: cD, out: oD } = await run(port, { BM_ALIVE_MS: '1000', BM_STMT_APIPOST: '0' }); const R = (st.finish && st.finish.p_report) || {}, S = R.stmt || {}, A0 = (S.accts || [])[0] || {}, A1 = (S.accts || [])[1] || {}, rp = (st.stmtReqPut && st.stmtReqPut.p_rows) || [], by = (id) => rp.find((x) => x.req_id === id) || {};
    if (!XL_OK) skipXl('(903) تنزيل المكتمل — الحالة من غير مكتبة: ' + JSON.stringify(S.accts)); else {
    ok(cD === 0 && S.st === 'ok' && S.api_list === 200 && S.downloaded === 2 && S.posts === 0 && (st.apiDl || []).join() === 'SRD5501,SRD5502' && (st.stmtStores || []).length === 2 && (st.stmtStores || []).map((x) => x.p_meta.req_id).join() === 'SRD5501,SRD5502' && (st.stmtStores || []).every((x) => x.p_rows.length === 26)
      && A0.st === 'stored' && A0.dl === 'api' && A0.ready === 2 && A0.new === 26 && A0.manual_by === 'ready' && st.stmtFiles === 0,
      '(903) القائمة من GET non-financial/statement/:cif (الصفحة ما جابتهاش) ⇒ المكتملين اتنزّلوا بالرابط الموثّق (ملف مباشر + JSON base64) واتخزّنوا 26+26 · اللي بيغطي الفترة الأول ' + JSON.stringify({ api_list: S.api_list, dl: st.apiDl, A0: { st: A0.st, dl: A0.dl, ready: A0.ready, by: A0.manual_by }, downloaded: S.downloaded }));
    ok(by('SRD5501').status === 'downloaded' && by('SRD5501').qid === 21 && by('manual-22').status === 'failed' && by('manual-22').qid === 22 && by('manual-22').err === 'form-miss' && A1.st === 'form-miss' && A1.manual_fail === 'form-miss' && A1.attempted !== true
      && st.stmtPosts.filter((b) => !b.probe).length === 0 && (st.reserveCalls || 0) === 0 && st.violations.length === 0,
      '(903) اليدوي: 21 اتغطّى بالكشف الجاهز (qid ⇒ downloaded من غير POST) · 22 النموذج مش موجود ⇒ failed form-miss (مش منتظر على طول) · ولا POST ولا حجز ' + JSON.stringify(rp.map((x) => [x.req_id.replace(/\d{3,}/, '#'), x.status, x.qid || '', x.err || '']))); }
    const hitD = SECRET_STRINGS.filter((v) => oD.includes(v) || JSON.stringify(R).includes(v)); ok(hitD.length === 0 && !/SRD55/.test(JSON.stringify(S)), '(903) مفيش قيم ولا أرقام طلبات في stdout/التقرير'); }
  // ── (V4.903) المكتمل معروف في القاعدة بس (القائمة مش متاحة: الصفحة من غير نموذج والـAPI 500) ⇒ بيتنزّل بالرابط الموثّق برضه (قبل كده كان بيتعدّى)
  st = fresh(); st.stmtMode = 'dl902'; st.stmtNoForm = 'none'; st.dbOnly = true;
  if (sh_(1)) console.log('▶ (903) مكتمل معروف في القاعدة بس ⇒ تنزيل');
  if (sh_()) { const { code: cE } = await run(port, { BM_ALIVE_MS: '1000' }); const S = ((st.finish && st.finish.p_report) || {}).stmt || {}, A0 = (S.accts || [])[0] || {};
    if (!XL_OK) skipXl('(903) db-only'); else
    ok(cE === 0 && S.api_list === 500 && S.downloaded === 1 && (st.apiDl || []).join() === 'SRD5501' && A0.st === 'stored' && A0.dl === 'api' && S.posts === 0 && st.violations.length === 0,
      '(903) القائمة مش متاحة ⇒ المكتمل المسجّل في القاعدة اتنزّل واتخزّن (التلقائي متوقف — تنزيل بس) ' + JSON.stringify({ api_list: S.api_list, dl: st.apiDl, st: A0.st, d: A0.dl })); }
  // ── مفتاح الإيقاف BM_STMT_DL2=0 ⇒ السلوك القديم (اليدوي بيمنع تنزيل المكتمل ⇒ ولا تنزيل · اليدوي بيفضل منتظر) — ده سبب المشكلة
  st = fresh(); st.stmtMode = 'dl902'; st.stmtNoForm = 'none';
  if (sh_(1)) console.log('▶ (903) BM_STMT_DL2=0 ⇒ السلوك القديم');
  if (sh_()) { const { code: cF } = await run(port, { BM_ALIVE_MS: '1000', BM_STMT_DL2: '0', BM_STMT_APIPOST: '0' }); const S = ((st.finish && st.finish.p_report) || {}).stmt || {}, rp = (st.stmtReqPut && st.stmtReqPut.p_rows) || [];
    ok(cF === 0 && S.downloaded === 0 && !(st.apiDl || []).length && !S.api_list && !rp.some((x) => x.qid) && (S.accts || []).every((a) => a.st === 'form-miss'),
      '(903) الإيقاف: السلوك القديم بالظبط (المكتمل ما اتنزّلش واليدوي فضل منتظر) ' + JSON.stringify({ dl: S.downloaded, accts: (S.accts || []).map((a) => a.st) })); }

  // ── (V4.905) شكل البوابة الحقيقي (job 259): مكتمل PDF + مكتمل Excel إنجليزي (التنزيل JSON فيه data-URI base64) + النموذج بقوائم مخصّصة وخانات تاريخ مخفية + POST non-financial/statement
  st = fresh(); st.stmtMode = 'dl905'; st.stmtNoForm = 'combo';
  if (sh_(1)) console.log('▶ (905) الكشف: PDF ⇒ failed fmt-pdf من غير تنزيل · Excel إنجليزي ⇒ اتخزّن · الطلب اليدوي من النموذج الحقيقي');
  if (sh_()) { const { code: cG, out: oG } = await run(port, { BM_ALIVE_MS: '1000' }); const R = (st.finish && st.finish.p_report) || {}, S = R.stmt || {}, A0 = (S.accts || [])[0] || {}, rp = (st.stmtReqPut && st.stmtReqPut.p_rows) || [], by = (id) => rp.filter((x) => x.req_id === id);
    const posts = st.stmtPosts.filter((b) => b.accountNumber), P0 = posts[0] || {}, t = cairoToday(), dmy = (iso) => iso.slice(8, 10) + '/' + iso.slice(5, 7) + '/' + iso.slice(0, 4);
    if (!XL_OK) skipXl('(905) ' + JSON.stringify(S.accts)); else {
    ok(cG === 0 && S.downloaded === 1 && (st.apiDl || []).join() === 'SRF6602' && (st.stmtStores || []).length === 1 && st.stmtStores[0].p_rows.length === 26 && st.stmtStores[0].p_meta.req_id === 'SRF6602' && A0.fmts && A0.fmts['PDF/AR'] === 1 && A0.fmts['EXCEL/EN'] === 1,
      '(905) Excel إنجليزي (JSON data-URI) اتنزّل واتقري (26) · PDF ما اتنزّلش خالص ' + JSON.stringify({ dl: st.apiDl, A0: { st: A0.st, dl: A0.dl, kind: A0.dl_kind, ct: A0.dl_ct, jk: A0.dl_jk, fmts: A0.fmts, more: A0.more } }));
    ok(by('SRF6601').some((x) => x.status === 'failed' && x.err === 'fmt-pdf') && !by('SRF6601').some((x) => x.status === 'completed' || x.dl_fail),
      '(905) المكتمل PDF ⇒ failed fmt-pdf (مش «جاهز» على طول ومش dl_try) ' + JSON.stringify(by('SRF6601'))); }
    ok(posts.length === 1 && P0.accountNumber === ACCTS[0].accountNumber && P0.format === 'XLS' && P0.language === 'AR' && P0.statementType === 'BANK' && P0.startDate === dmy(addDays(t, -20)) && P0.endDate === dmy(t) && S.posts === 1 && (st.reserveCalls || 0) === 1
      && A0.combo && A0.combo.account === 'ok' && A0.combo.format === 'ok' && A0.combo['date-from'] === 'hidden' && rp.some((x) => x.qid === 31 && x.status === 'pending'),
      '(905) الطلب اليدوي من النموذج الحقيقي: الحساب/النوع/الفترة (خانات مخفية)/Excel/عربي ⇒ POST non-financial/statement واحد بعد الحجز ⇒ اليدوي pending ' + JSON.stringify({ posts: posts.map((b) => [b.format, b.language, b.statementType]), combo: A0.combo, st: A0.st, miss: A0.miss, rp: rp.map((x) => [String(x.req_id).replace(/\d{3,}/, '#'), x.status, x.qid || '', x.err || '']) }));
    const al = ((R.guard || {}).allowed || []), bl = ((R.guard || {}).blocked || []);
    ok(st.violations.length === 0 && al.some((g) => g.m === 'POST' && /non-financial\/statement$/.test(g.p) && g.rule === 'stmt-post') && bl.some((g) => /preferences/.test(g.p)),
      '(905) الحارس: POST الطلب الحقيقي مسموح مرة واحدة مسلّحة · كتابة «preferences» ممنوعة ' + JSON.stringify({ v: st.violations, al: al.map((g) => g.m + ' ' + g.p + ' ' + g.rule) }));
    const hitG = SECRET_STRINGS.filter((v) => oG.includes(v) || JSON.stringify(R).includes(v)); ok(hitG.length === 0 && !/SRF66|SRN9/.test(JSON.stringify(S)), '(905) مفيش قيم ولا أرقام طلبات في stdout/التقرير' + (hitG.length ? ' ' + hitG.slice(0, 3).join(',') : '')); }
  // ── (V4.905) البطاقات زي البوابة (job 259/260): debit-cards فاضية + «/cards» Access Denied ⇒ القائمة من GET cards/debit/cif (ما بنفتحش /cards) · التطبيق ما جابش الحركات ⇒ الاستعلام مباشرة (ISO اترفض ⇒ DD/MM/YYYY) + المرفوضة
  st = fresh(); st.cardsBlank = true; st.cardsReal = true; st.cardsDmy = true;
  if (sh_(1)) console.log('▶ (905) البطاقات: الصفحة فاضية ⇒ الـAPI الموثّق');
  if (sh_()) { const { code: cH, out: oH } = await run(port, { BM_ALIVE_MS: '1000' }); const R = (st.finish && st.finish.p_report) || {}, C = R.cards || {}, cs = (st.cardstore && st.cardstore.p_rows) || [], by = (id) => cs.find((x) => x.id === id) || {};
    ok(cH === 0 && C.st === 'ok' && C.api_list === 200 && C.n_cards === 1 && C.tx_fmt === 'dmy' && (C.tx_api || []).length >= 3 && cs.length === 4 && by('P1').status === 'pending' && by('R1').status === 'rejected' && !(st.deniedHits || 0) && st.violations.length === 0,
      '(905) البطاقات: القائمة من الـAPI · الحركات بالاستعلام المباشر (ISO⇒dmy) + المرفوضة · ما فتحناش /cards ' + JSON.stringify({ st: C.st, api: C.api_list, nav: C.nav, tx_api: C.tx_api, tx_fmt: C.tx_fmt, tx_err: C.tx_err, rows: cs.map((x) => [x.id, x.status]), denied: st.deniedHits || 0 }));
    const hitH = SECRET_STRINGS.filter((v) => oH.includes(v) || JSON.stringify(R).includes(v)); ok(hitH.length === 0, '(905) البطاقات: مفيش قيم في stdout/التقرير' + (hitH.length ? ' ' + hitH.slice(0, 3).join(',') : '')); }
  st = fresh(); st.cardsBlank = true; st.cards403 = true;
  if (sh_(1)) console.log('▶ (905) البطاقات: الـAPI 403 ⇒ الحكم api-403 + رجوع للرئيسية ودوّرنا في القائمة');
  if (sh_()) { const { code: cI } = await run(port, { BM_ALIVE_MS: '1000' }); const C = (((st.finish && st.finish.p_report) || {}).cards) || {};
    ok(cI === 0 && C.st === 'none' && C.api_list === 403 && C.verdict === 'unknown' && C.why === 'api-403' && (C.nav || []).includes('home') && /not authorized/.test(C.api_err || '') && !/4421/.test(C.api_err || '') && !(st.deniedHits || 0),
      '(905) 403 ⇒ unknown:api-403 (+ رسالة البنك من غير أرقام) ' + JSON.stringify({ st: C.st, api: C.api_list, why: C.why, nav: C.nav, err: C.api_err, menu: ((C.diag || [])[0] || {}).menu })); }

  // ── (V4.906) زي الريبو العام قبل الإصلاح: bank_balance.mjs + lib.mjs من غير bm_stmt_parse.mjs ⇒ ولا تنزيل ولا dl_try (الكشوف الجاهزة تفضل «جاهزة») + S.lib='no-parser'
  st = fresh(); st.stmtMode = 'dl902'; st.stmtNoForm = 'none';
  if (sh_(1)) console.log('▶ (906) قارئ الكشف مش موجود (الريبو العام) ⇒ ولا تنزيل ولا dl_try');
  if (sh_() && process.env.PW_NO_LOCAL !== '1' /* بيشيل ملف من نسخة السكربت المحلية — مالوش معنى جوه التطبيق */) { const tdir = fs.mkdtempSync(path.join(os.tmpdir(), 'bm906-')); for (const f of ['bank_balance.mjs', 'lib.mjs', 'bal_fast.mjs' /* (V4.962) بيتنشر مع السكربت */]) fs.copyFileSync(path.join(HERE, f), path.join(tdir, f));
    const { code: cJ, out: oJ } = await run(port, { BM_ALIVE_MS: '1000', BM_STMT_APIPOST: '0' }, path.join(tdir, 'bank_balance.mjs')); fs.rmSync(tdir, { recursive: true, force: true });
    const R = (st.finish && st.finish.p_report) || {}, S = R.stmt || {}, A0 = (S.accts || [])[0] || {}, rp = (st.stmtReqPut && st.stmtReqPut.p_rows) || [];
    ok(cJ === 0 && S.lib === 'no-parser' && A0.lib === 'no-parser' && !(st.apiDl || []).length && !(st.stmtStores || []).length && !rp.some((x) => x.dl_fail) && !rp.some((x) => x.status === 'failed' && /^SRD/.test(x.req_id)) && st.violations.length === 0,
      '(906) من غير القارئ: S.lib=no-parser · ولا تنزيل · ولا dl_fail (الجاهز ما يتقفلش) ' + JSON.stringify({ lib: S.lib, A0: { st: A0.st, lib: A0.lib, ready: A0.ready }, dl: st.apiDl || [], rp: rp.map((x) => [String(x.req_id).replace(/\d{3,}/, '#'), x.status, x.dl_fail || '', x.err || '']) }));
    const hitJ = SECRET_STRINGS.filter((v) => oJ.includes(v) || JSON.stringify(R).includes(v)); ok(hitJ.length === 0, '(906) مفيش قيم في stdout/التقرير'); }
  // ── (V4.906) قائمة البطاقات من غير «cardId» (رقم داخلي باسم تاني) ⇒ الاستعلام بالاسم التاني · بطاقة من غير أي رقم داخلي ⇒ noid_keys (أسماء حقول بس)
  st = fresh(); st.cardsBlank = true; st.cardsReal = true; st.cardsAltId = true;
  if (sh_(1)) console.log('▶ (906) البطاقات: رقم البطاقة الداخلي باسم حقل تاني + مبلغ باسم تاني');
  if (sh_()) { const { code: cK, out: oK } = await run(port, { BM_ALIVE_MS: '1000' }); const R = (st.finish && st.finish.p_report) || {}, C = R.cards || {}, cs = (st.cardstore && st.cardstore.p_rows) || [];
    ok(cK === 0 && C.st === 'ok' && C.n_cards === 2 && (st.cardPosts || []).length >= 1 && cs.some((x) => x.id === 'B1' && x.amount === -321.5) && (C.noid_keys || []).includes('maskedCardNumber') && C.noid === 1 && !(C.noid_keys || []).some((k) => /\d{4}/.test(k)) && st.violations.length === 0,
      '(906) cardSerialNumber ⇒ :cardId · billingAmount ⇒ مبلغ · بطاقة من غير رقم ⇒ noid_keys ' + JSON.stringify({ st: C.st, n: C.n_cards, cards: C.cards, noid: C.noid_keys, posts: (st.cardPosts || []).length, rows: cs.map((x) => [x.id, x.amount, x.status]) }));
    const hitK = SECRET_STRINGS.filter((v) => oK.includes(v) || JSON.stringify(R).includes(v)); ok(hitK.length === 0, '(906) البطاقات: مفيش قيم في stdout/التقرير' + (hitK.length ? ' ' + hitK.slice(0, 3).join(',') : '')); }

  // ── (V4.911) البطاقات بشكل البوابة الحقيقي: المقنّع جوه cardDetails + pan ⇒ القائمة اتعرفت والاستعلام بـpan · المبلغ كائن {amount,currency}
  st = fresh(); st.cardsBlank = true; st.cardsNested = true;
  if (sh_(1)) console.log('▶ (911) البطاقات: data.debitCardList + cardDetails.maskedCardNumber + pan');
  if (sh_()) { const { code: cL, out: oL } = await run(port, { BM_ALIVE_MS: '1000' }); const R = (st.finish && st.finish.p_report) || {}, C = R.cards || {}, cs = (st.cardstore && st.cardstore.p_rows) || [];
    ok(cL === 0 && C.st === 'ok' && C.n_cards === 1 && (st.cardPosts || []).length >= 1 && cs.some((x) => x.id === 'N1' && x.amount === -900 && x.card === '507811******3344' && x.network === 'VISA') && (C.id_shape || [])[0] === 'len20:b64' && !C.noid && st.violations.length === 0,
      '(911) القائمة اتعرفت (cardDetails) · :cardId = pan · الحركة اتقرت ' + JSON.stringify({ st: C.st, why: C.why, n: C.n_cards, shape: C.id_shape, posts: (st.cardPosts || []).length, rows: cs.map((x) => [x.id, x.amount, x.network]) }));
    const hitL = SECRET_STRINGS.concat(['QkVOQ0FSRDAwOTkxMjM0']).filter((v) => oL.includes(v) || JSON.stringify(R).includes(v)); ok(hitL.length === 0, '(911) البطاقات: مفيش قيم (ولا pan) في stdout/التقرير' + (hitL.length ? ' ' + hitL.slice(0, 3).join(',') : '')); }
  st = fresh(); st.cardsBlank = true; st.cardsNested = true;
  if (sh_(1)) console.log('▶ (911) BM_CARDS_FLAT=0 ⇒ زي الأول (القائمة ما اتعرفتش)');
  if (sh_()) { const { code: cM } = await run(port, { BM_ALIVE_MS: '1000', BM_CARDS_FLAT: '0' }); const C = (((st.finish && st.finish.p_report) || {}).cards) || {};
    ok(cM === 0 && C.st === 'none' && C.why === 'api-shape' && !(st.cardPosts || []).length, '(911) الإيقاف ⇒ api-shape زي job 370 ' + JSON.stringify({ st: C.st, why: C.why })); }
  // ── (V4.911) طلب كشف جديد: زرار الحساب في النموذج ما بيفتحش (job 372 form-miss) ⇒ نفس الطلب بالـAPI الموثّق (POST واحد بعد الحجز) بقيم طلب Excel موجود
  st = fresh(); st.stmtMode = 'dl905'; st.stmtNoForm = 'combo0';
  if (sh_(1)) console.log('▶ (911) الطلب اليدوي: النموذج ما اتملاش ⇒ POST non-financial/statement بالـAPI');
  if (sh_()) { const { code: cN, out: oN } = await run(port, { BM_ALIVE_MS: '1000' }); const R = (st.finish && st.finish.p_report) || {}, S = R.stmt || {}, A0 = (S.accts || [])[0] || {}, rp = (st.stmtReqPut && st.stmtReqPut.p_rows) || [];
    const posts = st.stmtPosts.filter((b) => b.accountNumber), P0 = posts[0] || {}, t = cairoToday(), al = ((R.guard || {}).allowed || []);
    ok(cN === 0 && posts.length === 1 && P0.accountNumber === ACCTS[0].accountNumber && P0.format === 'EXCEL' && P0.startDate === addDays(t, -20) && P0.endDate === t && P0.statementType === 'BANK' && A0.via === 'api' && S.posts === 1 && (st.reserveCalls || 0) === 1
      && rp.some((x) => x.qid === 31 && x.status === 'pending') && st.violations.length === 0 && al.some((g) => g.m === 'POST' && /non-financial\/statement$/.test(g.p) && g.rule === 'stmt-post'),
      '(911) form-miss ⇒ POST واحد بالـAPI بعد الحجز ⇒ اليدوي pending ' + JSON.stringify({ posts: posts.map((b) => [b.format, b.language, b.statementType, b.startDate === addDays(t, -20)]), A0: { st: A0.st, via: A0.via, miss: A0.form_miss, http: A0.http }, rp: rp.map((x) => [String(x.req_id).replace(/\d{3,}/, '#'), x.status, x.qid || '']) }));
    const hitN = SECRET_STRINGS.filter((v) => oN.includes(v) || JSON.stringify(R).includes(v)); ok(hitN.length === 0 && !/SRN9|SRF66/.test(JSON.stringify(S)), '(911) الطلب بالـAPI: مفيش قيم في stdout/التقرير'); }
  st = fresh(); st.stmtMode = 'dl905'; st.stmtNoForm = 'combo0';
  if (sh_(1)) console.log('▶ (911) BM_STMT_APIPOST=0 ⇒ form-miss زي الأول');
  if (sh_()) { const { code: cO } = await run(port, { BM_ALIVE_MS: '1000', BM_STMT_APIPOST: '0' }); const S = (((st.finish && st.finish.p_report) || {}).stmt) || {}, A0 = (S.accts || [])[0] || {}, rp = (st.stmtReqPut && st.stmtReqPut.p_rows) || [];
    ok(cO === 0 && st.stmtPosts.filter((b) => b.accountNumber).length === 0 && A0.st === 'form-miss' && (st.reserveCalls || 0) === 0 && rp.some((x) => x.qid === 31 && x.status === 'failed'), '(911) الإيقاف ⇒ ولا POST · اليدوي failed form-miss ' + JSON.stringify({ st: A0.st, rp: rp.map((x) => [x.qid || '', x.status]) })); }

  // ── (922) المسار المباشر: القائمة والطلب بالـAPI من غير صفحة/نموذج · أقسام التحويلات من النداءات من غير شاشات
  const D922 = { BM_ALIVE_MS: '1000', BM_STMT_DIRECT: '1', BM_TX_DIRECT: '1', BM_CARDS_NOTAB: '1' };
  st = fresh(); st.stmtMode = 'dl905'; st.stmtNoForm = 'combo0'; st.txDirect = true; st.oddStx = true;
  if (sh_(1)) console.log('▶ (922) المسار المباشر');
  if (sh_()) { const { code, out } = await run(port, D922); const R = (st.finish && st.finish.p_report) || {}, S = R.stmt || {}, A0 = (S.accts || [])[0] || {}, posts = st.stmtPosts.filter((b) => b.accountNumber), P0 = posts[0] || {}, t = cairoToday(), rp = (st.stmtReqPut && st.stmtReqPut.p_rows) || [];
    ok(code === 0 && posts.length === 1 && P0.statementType === 'BANK' && P0.format === 'EXCEL' && P0.startDate === addDays(t, -20) && P0.endDate === t && (st.reserveCalls || 0) === 1 && rp.some((x) => x.qid === 31 && x.status === 'pending') && st.violations.length === 0,
      '(922) الكشف: POST واحد بالنوع بعد الحجز ⇒ pending ' + JSON.stringify({ a: A0.st, nav: S.nav, ty: S.types, posts: posts.length }));
    ok((S.nav || []).join() === 'api:200' && (S.types || []).includes('BANK') && !A0.combo, '(922) من غير فتح الصفحة ولا ملء النموذج · النوع اتسجّل');
    { const X = (S.stx || []).join(' '); ok(/DISPATCHED\|07\|Sent>pending/.test(X) && /CLOSED\|07\|No transactions>failed/.test(X) && /DELIVERED\|07\|Ok>completed/.test(X) && /COMPLETED\|00\|Completed>completed/.test(X) && /NONF_STMT_408\|[^>]*>failed/.test(X), '(922) كلمة حالة مش معروفة ⇒ معلق / فشل بسبب البنك / جاهز ' + X); }
    const tx = (R.tx || {}).r || [], secs = R.txok || []; ok(tx.filter((x) => x.s === 'REJECTED').length === 4 && tx.filter((x) => x.s === 'SCHEDULED').length === 2, '(922) المزامنة الكاملة: المؤجلة (داخل البنك) والمرفوضة بالنداء المباشر');
    const full = ['HISTORY', 'SUBMITTED_FOR_APPROVAL', 'PENDING_APPROVAL', 'SCHEDULED', 'REJECTED'].every((s) => tx.filter((x) => x.s === s && x.k !== 'statements').every((x) => x.code === 200 && x.n != null)); const nv = R.txnav || {};
    ok(full ? nv.skip === 'api' && secs.length === 5 : !!nv.clicks && secs.length < 6, '(922) كل النداءات 200 ⇒ ولا شاشة · قسم ناقص ⇒ شاشته بس ' + JSON.stringify({ full, nv: nv.skip || nv.only, secs }));
    const hit = SECRET_STRINGS.filter((v) => out.includes(v) || JSON.stringify(R).includes(v)); ok(hit.length === 0, '(922) مفيش قيم في stdout/التقرير'); }
  st = fresh(); st.txDirect = true; if (sh_(1)) console.log('▶ (922) نوع الكشف مش معروف ⇒ التلقائي ما بيتبعتش');
  if (sh_()) { await run(port, { ...D922, BM_CARDS: '0' }); const S = (((st.finish && st.finish.p_report) || {}).stmt) || {}; ok((S.accts || []).length > 0 && (S.nav || []).length > 0, '(922) الكشف اتجرّب ' + JSON.stringify({ nav: S.nav, st: (S.accts || []).map((a) => a.st) }));
    ok(!(S.nav || []).includes('api:200') || (S.accts || []).every((a) => a.manual || !/^post-|created/.test(a.st) || S.types), '(922) ولا POST تلقائي من غير نوع'); }

  if (!SH) await case916(port);

  st = fresh(); st.stopMode = true;
  if (sh_(1)) console.log('▶ إيقاف من المستخدم (bm_job_alive ⇒ stop)');
  if (sh_()) { const t0 = Date.now(); const { code: c3, out: o3 } = await run(port, { BM_ALIVE_MS: '1000' }); const f = st.finish || {};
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
