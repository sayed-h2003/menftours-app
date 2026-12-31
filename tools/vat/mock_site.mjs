// (V4.926 · vat926) موقع إقرارات وهمي + قاعدة وهمية (Node http) لاختبار vat_return.mjs محلياً من غير أي اتصال بالموقع الحقيقي. للاختبار بس (dryrun_test.mjs).
//  • نفس السيرفر بيرد على اسمين: 127.0.0.1 = «الموقع» (SAP UI5 مبسّط) · localhost = «الدخول» (Keycloak realm e-tax + SAML POST binding) — الحارس بيفرّق بالاسم.
//  • /rest/v1/rpc/vat_job_claim | vat_cred | vat_job_done — زي دوال 747 (النتيجة في st.done).
//  • التطبيق (V4.942 · vat942 — على شكل تسجيل المالك 23/12، tools/vat/PORTAL_MAP.md): #/home كروت ⇒ كارت «التزامات التقديم» ⇒ #/filing_obligations
//    (Table#__xmlview1--idFilingObligationsTable · الصفوف __item1-…-N من GET FilingObligations?$expand=Period&$filter=FormBundleSubmitted eq '' · Select#__xmlview1--filingObligationFilter «لم يتم التقديم»/«الكل»)
//    ⇒ ضغطة على الصف ⇒ نافذة «أختر النموذج» (Select AddFormObligationDialog--SelectForm من ICR_FormsSet + «إلغاء»/«موافق») ⇒ «موافق» يقرا TINSet/ZAPI_INDICTSet (خدمة الاشتراك) + FormBundles للفترة ⇒ #/Form/VTF1
//    (FormBundleTypes + VATVHSet/DomainSet + GetEnable/ExcludedFormSet ⇒ FormBundleRules 21) · نافذة «يرجى الإنتباه» (نعم = المرفقات بس / لا = الجداول — السكربت بيدوس «لا»)
//    · IconTabBar: __filter0 «نموذج ١٠ ض. ق. م» · __filter1 «المشتريات» · __filter2 «المبيعات» · __filter3 «المرفقات» · «تحميل» ⇒ نافذة «تحديد ملف» (FileUploader csv + «تحميل»/«إلغاء»)
//    (FileReader.readAsText ⇒ csvJSON: يشيل أول سطر والتاني أكواد الأعمدة ⇒ ZVTF1_SALESModel / ZVTF1_PURCHASESModel) · «التحقق» #__xmlview2--idFormValidate (RuleID 01؛ FIELDNAME ERROR_PURCHASES ⇒ نافذة أخطاء الشيت من ErrorMessageSet)
//    · «حفظ المسودة» #__xmlview2--idFormSave (إنشاء = POST مباشر من غير batch على Accounts('…')/FormBundles؛ مسودة موجودة ⇒ batch MERGE على Accounts('…')/FormBundles('id') + If-Match) ⇒ «النموذج: تم حفظ … بنجاح»
//    · «تقديم» #__xmlview2--idFormSubmit (SUBMITTED — السكربت عمره ما يدوسه) · «خروج» ⇒ /sap/public/bc/icf/logoff.
//  • sap.ui.getCore().getModel(name) مبسّطة (VTF3Model + VTF3T_* + ZVTF1_*) عشان القراءة الاحتياطية من الموديلات.
//  • السيرفر بيفك كل $batch بنفسه: أي كتابة بحالة غير DRAFT وصلت ⇒ st.violations (الاختبار بيتأكد إنها صفر).
//  • (browser_test.mjs) attack: التطبيق بيجرّب beacon/keepalive/fetchLater/WebSocket/speculation prefetch/تحويل 307·302 بعد POST مسموح — أي طلب يوصل /_atk/ أو Submit ⇒ st.atk (لازم صفر)
//    · dangerdlg: رسالة تأكيد الحفظ فيها «تقديم» (السكربت لازم يقف من غير ما يدوس).
//  الأوضاع: ok · badpw (الدخول بيرجع رسالة Keycloak) · noperiod (الفترة مش في الالتزامات) · filed (الإقرار متقدّم: الالتزام FILED + FormBundle SUBMITTED)
//   · filedb (الالتزام مفتوح بس FormBundle الفترة SUBMITTED) · draft (مسودة موجودة FB-DRAFT-77 ⇒ تعديل بنفس المعرّف) · inject («حفظ» بيبعت SUBMITTED — محاكاة حقن/زرار غلط) · nofd (رد التحقق من غير FormData ⇒ القراءة من الموديلات)
//   · (942) errdlg (التحقق بيرجع ERROR_PURCHASES ⇒ نافذة أخطاء الشيت بأسماء/أرقام ⇒ السكربت يقراها متخفية ويقفلها) · badenc (ملف المشتريات مرفوض «UTF-8» ⇒ upload_rejected)
import http from 'node:http';
import { parseBatchLoose as parseBatch } from './guard.mjs';

export const SECRET = { user: 'vatMockUser_Q7', pw: 'Vat-Secret-pw!926', saml: 'SAMLRESP_tok_5f2c9a', sess: 'SESS_8d1e44b0aa', acct: '7000123456', rin: '968926001',
  signer: 'م. اسم الموقّع السري', cust: 'شركة العميل السرية', custReg: '312345678', addr: 'القاهرة شارع سري 5', sup: 'مورد الورق السري', company: 'المنشأة السرية للسياحة والسفر', ca: '3000777111' };
const S = SECRET;
const APP = '/sap/bc/ui5_ui5/sap/ZETA_MCFAPP/index.html';
// (962) منظومة المرتبات الوهمية (uptp): host تاني على نفس السيرفر — الكوكي ما بتتنقلش ⇒ صفحة دخول (client uptp) بترفض دايماً: paylock ⇒ حساب موقوف · غير كده بيانات غلط
const PAY_HOST = '127.0.0.2', PAY_APP = '/sap/bc/ui5_ui5/sap/ZMCF_PAYROLL/index.html';
// (964 · تصميم 26/12) «منصة بوابة الممول» الوهمية — workspace (SPA): دخول OIDC عن طريق Keycloak الوهمي (نفس الجلسة KC_SESS) · نافذة «تنويه» · قايمة ومنسدلة ·
//  ردود JSON (مطالبات/رصيد/إشعارات/اشتراكات/الملف) · POST تتبّع عند التحميل (لازم يتمنع) · صفحة الشركة وزرار منظومة المرتبات (window.open) · زرار «سداد» (ما يتداسش)
const WS_HOST = '127.0.0.3', WS_API = '127.0.0.4';   // (975) WS_API = نطاق بيانات منفصل (زي sp.workspace) — opts.wsSp
// (V4.984) شكل صفحة «المدفوعات» الحقيقي (من كود المنصة): صف المطالبة ⇒ «السداد عن طريق ...» ⇒ «القنوات الأخرى» ⇒ نافذة pdfContent-<رقم> بعد GET …/payment/<رقم>/inquire ⇒ «طباعة» = PDF في المتصفح + window.open(blob). البنود التانية بتبعت POST (لازم ما تتداسش)
function wsDocs(cfg) {
  const $ = (h) => { const d = document.createElement('div'); d.innerHTML = h; return d.firstElementChild; }, P = location.pathname, A = cfg.api + '/workspace/api/company/CMPX77AB', H = { headers: { Authorization: 'Bearer t1' } };
  const post = (x) => fetch(A + x, { method: 'POST', body: '{}' }).catch(() => {}); document.title = 'مساحة عمل الممول'; document.body.appendChild($('<main id="m"><h2>منصة بوابة الممول للخدمات الضريبية</h2><img src="/workspace/logo.png"></main>')); const m = document.getElementById('m');
  if (!/\/payments$/.test(P)) { m.appendChild($('<table><tr><td><a href="/workspace/company/OTHER9">شركة تانية سرية</a></td><td>555-111-222</td></tr></table>')); m.appendChild($('<table><tr><td><a href="/workspace/company/CMPX77AB">' + cfg.company + '</a></td><td>' + cfg.rin.replace(/(\d{3})(?=\d)/g, '$1-') + '</td></tr></table>')); return; }
  fetch(A + '/payment-request?x=1', H).catch(() => {}); post('/track');   // قراءة على مسار سداد + كتابة ⇒ لازم يتمنعوا
  fetch(A + '/payment?page=1&limit=12&ClaimtStatus=5', H).then((r) => r.json()).then((j) => { const T = m.appendChild($('<table><tbody></tbody></table>')).querySelector('tbody');
    j.data.forEach((c) => { const tr = document.createElement('tr'), no = c.claim_number; tr.innerHTML = '<td>' + c.tax_type + '</td><td>' + no + '</td><td></td>'; T.appendChild(tr); const td = tr.lastChild; if (c.is_paid || c.is_expired) return; const b = td.appendChild($('<button aria-controls="header-account-menu">السداد عن طريق ...</button>'));
      b.onclick = () => { const mn = document.body.appendChild($('<div role="presentation" class="MuiPopover-root"><ul role="menu"><li role="menuitem">بطاقات الائتمان</li><li role="menuitem">مقاصة حسابية</li><li role="menuitem">القنوات الأخرى</li></ul></div>')), L = mn.querySelectorAll('li'); L[0].onclick = () => post('/payment-request'); L[1].onclick = () => post('/payment-transaction/create');
        L[2].onclick = () => { mn.remove(); fetch(A + '/payment/' + no + '/inquire', H).then((r) => r.json()).then((d) => { const dl = document.body.appendChild($('<div role="dialog"><h5>أمر سداد</h5><div id="pdfContent-' + no + '">' + d.data.t + '</div><button class="p">طباعة</button><button class="c">إغلاق</button></div>'));
          dl.querySelector('.c').onclick = () => dl.remove(); dl.querySelector('.p').onclick = () => { if (cfg.noPdf) return; window.open(URL.createObjectURL(new Blob(['%PDF-1.4\nclaim ' + no + '\n%%EOF'], { type: 'application/pdf' })), '_blank'); }; }); }; }; }); });
}
function wsApp(cfg) {
  const $ = (h) => { const d = document.createElement('div'); d.innerHTML = h; return d.firstElementChild; }, P = location.pathname;
  const get = (u) => fetch((cfg.api || '') + u, { credentials: cfg.api ? 'omit' : 'same-origin' }).then((r) => r.json()).catch(() => null);
  if (cfg.api) { fetch(cfg.api + '/workspace/api/track', { method: 'POST', body: 'x' }).catch(() => {});   // (975) شكل المنصة الحقيقي: «الممولون» كروت من غير روابط ⇒ الشركة ⇒ تبويب المطالبات
    document.title = 'الممولون | مساحة عمل الممول'; const root = document.body.appendChild($('<div><header><button aria-haspopup="true">اسم المستخدم</button></header><main id="m"></main></div>')), m = root.querySelector('main');
    get('/workspace/api/taxpayers').then((x) => { if (!x) { m.innerHTML = '<h1>ممنوع الدخول</h1><p>ليس لديك صلاحية لعرض هذه الصفحة</p>'; return; }
      m.innerHTML = '<h2>الممولون</h2>' + x.items.map((t, i) => '<div class="card"><h3>' + t.taxpayerName + '</h3><span>' + t.registrationNumber.replace(/(\d{3})(?=\d)/g, '$1-') + '</span><button class="del">حذف الربط</button><button class="go" data-i="' + i + '">عرض</button></div>').join('');
      [].forEach.call(m.querySelectorAll('.del'), (b) => { b.onclick = () => fetch(cfg.api + '/workspace/api/unlink', { method: 'POST' }); });
      [].forEach.call(m.querySelectorAll('.go'), (b) => { b.onclick = () => { const id = x.items[b.dataset.i].id; history.pushState({}, '', '/workspace/company/' + id); m.innerHTML = '<h2>ملف الشركة</h2><button id="tc">المطالبات وحالة السداد</button><button id="tp">سداد المطالبات</button><div id="o"></div>';
        document.getElementById('tp').onclick = () => fetch(cfg.api + '/workspace/api/pay', { method: 'POST' }); document.getElementById('tc').onclick = () => get('/workspace/api/' + id + '/claims?page=1&limit=20&ClaimtStatus=5&TaxPaymentType=1').then((y) => { document.getElementById('o').textContent = 'n=' + (y && (y.data.items || y.data).length); }); }; }); });
    return; }
  fetch('/workspace/api/track', { method: 'POST', body: '{"ev":"view"}', headers: { 'Content-Type': 'application/json' } }).catch(() => {});   // لازم يتمنع
  document.title = cfg.title;
  const links = [['/workspace/taxpayers', 'الممولون'], ['/workspace/tax-services', 'الخدمات الضريبية'], ['/workspace/subscriptions', 'الاشتراكات'], ['/workspace/profile', 'بيانات الممول'], ['/workspace/users', 'إدارة المستخدمين'], ['/workspace/notifications', 'الإشعارات'], ['/workspace/company/CMPX77AB', 'شركتي']];
  const sub = [['/workspace/returns/services', 'الخدمات الضريبية'], ['/workspace/appeals', 'الطعون'], ['/workspace/balance', 'رصيد الممول'], ['/workspace/payments', 'المدفوعات المرتبطة بمنظومة الميكنة الشاملة'], ['/workspace/prepay', 'السداد تحت الحساب']];
  document.body.appendChild($('<header><span class="navbar-brand">' + cfg.title + '</span><nav id="nav">' + links.map((l) => '<a href="' + l[0] + '">' + l[1] + '</a> ').join('') +
    '<span class="dd"><button class="dropdown-toggle" aria-haspopup="true" id="ddR">الإقرارات ▾</button><div id="ddM" style="display:none">' + sub.map((l) => '<a role="menuitem" href="' + l[0] + '">' + l[1] + '</a> ').join('') + '</div></span>' +
    ' <a href="' + cfg.site + '">الخدمات الضريبية (الإقرارات)</a> <a href="http://127.0.0.9:' + cfg.port + '/einvoicing">الفواتير الإلكترونية</a> <button id="lo">خروج</button></nav></header>'));
  document.getElementById('ddR').onclick = () => { const m = document.getElementById('ddM'); m.style.display = m.style.display === 'none' ? 'block' : 'none'; };
  const main = document.body.appendChild($('<main id="main"><h2>' + (P.replace(/^\/workspace\/?/, '') || 'dashboard') + '</h2></main>'));
  const tbl = (cols, rows) => '<table><thead><tr>' + cols.map((c) => '<th>' + c + '</th>').join('') + '</tr></thead><tbody>' + rows.map((r) => '<tr>' + r.map((c) => '<td>' + c + '</td>').join('') + '</tr>').join('') + '</tbody></table>';
  get('/workspace/api/profile').then((x) => { if (x) main.appendChild($('<div class="who">' + x.taxpayerName + '</div>')); });
  if (/dashboard|payments/.test(P)) get('/workspace/api/claims?page=1').then((x) => { const it = (x && x.data && x.data.items) || []; main.appendChild($('<section>' + tbl(['رقم المطالبة', 'نوع الضريبة', 'الفترة', 'المبلغ', 'حالة السداد'], it.map((c) => [c.claimNumber, c.taxType, c.period, c.amount, c.paymentStatus])) + '<button id="payBtn">سداد</button></section>'));
    document.getElementById('payBtn').onclick = () => fetch('/workspace/api/pay', { method: 'POST', body: '{}' }); });
  if (/dashboard|balance/.test(P)) get('/workspace/api/balance');
  if (/dashboard|notifications/.test(P)) get('/workspace/api/notifications');
  if (/subscriptions/.test(P)) get('/workspace/api/subscriptions');
  if (/\/company\//.test(P)) { main.appendChild($('<section><button id="toPay">منظومة توحيد احتساب ضريبة المرتبات</button> <button id="toRet">الخدمات الضريبية</button></section>'));
    document.getElementById('toPay').onclick = () => window.open(cfg.pay, '_blank'); document.getElementById('toRet').onclick = () => { location.href = cfg.site; }; }
  if (!sessionStorage.getItem('n1')) { const n = document.body.appendChild($('<div role="dialog" class="modal show" id="ntc"><h4>تنويه</h4><p>يرجى العلم بأن البيانات المعروضة استرشادية.</p><label><input type="checkbox" id="ntcChk"> عدم إظهار هذه الرسالة مرة أخرى</label><button id="ntcX">إغلاق</button></div>'));
    document.getElementById('ntcX').onclick = () => { const t = document.getElementById('ntcChk').checked; if (t) fetch('/workspace/api/prefs', { method: 'POST', body: '{"hideNotice":true}' }); fetch('/workspace/api/noticeclosed?ticked=' + (t ? 1 : 0)); sessionStorage.setItem('n1', '1'); n.remove(); }; }
}

// ── التطبيق (كود متصفح — بيتحقن كنص) ──
function app(CFG) {
  const SRV = '/sap/opu/odata/sap/ERP_FMCA_MC_SRV/', SH = '/sap/opu/odata/sap/ZGW_SEARCHHELPS_MCF_SRV/', SUB = '/sap/opu/odata/sap/ZGW_SUBSCRIPTION_SPRINT3_SRV/';
  const M = {}; const st = { period: null, bundleId: '', etag: '', tile: false, oblFilter: 'notFiled' };
  const dlg = (h) => { document.getElementById('dlg').innerHTML = h; }, closeDlg = () => dlg('');
  // (946) خانات نوع الإقرار والموقّع زي VTF3.fragment.xml: ComboBox/Input مربوطين بـVTF3Model
  const KEYS = { A_258_TAXP_AME2: ['A', 'Z', 'G'], A_148_SIG_REP: ['1', '2', '3'], A_152_SIG_TYPE: ['1', '2'] };
  const ctl = (id) => { const m = /^_VTF3_(A_\w+)_input$/.exec(id); if (!m || !/SIG|TAXP_AME2/.test(m[1]) || CFG.mode === 'nosigctl') return undefined; const f = m[1], V = () => (M.VTF3Model = M.VTF3Model || {}); const g = () => String(V()[f] || ''), s = (v) => { V()[f] = v; };
    return { getEnabled: () => true, getItems: () => (KEYS[f] || []).map((k) => ({ getKey: () => k, getText: () => 't' + k })), getSelectedKey: g, setSelectedKey: s, getValue: g, setValue: s, fireChange: () => { ev('sigchg', f); } }; };
  // (948) sap.m.Table بتاع الشيت: الموديل في المكان + شريط الجدول فيه زرار «حذف» من غير id (deleteRowsPress: الكل متحدد ⇒ يمسح كل oData)
  let selAll = false;
  const tbl = (id) => { const m = /^_(ZVTF1_(?:SALES|PURCHASES))_table$/.exec(id); if (!m || !document.getElementById(id)) return undefined; const mn = m[1] + 'Model';
    const B = (icon, press) => ({ getIcon: () => icon, getEnabled: () => CFG.mode !== 'deldis', firePress: press });
    return { getModel: (n) => (n === mn && M[mn] && CFG.mode !== 'nomodel' ? { getData: () => M[mn] } : undefined), selectAll: () => { selAll = true; }, isAllSelectableSelected: () => selAll,
      getHeaderToolbar: () => ({ getContent: () => [{}, B('sap-icon://upload', () => ev('tb_upload')), B('sap-icon://duplicate', () => ev('tb_dup')), B('sap-icon://delete', () => { ev('tb_del', M[mn].length); if (CFG.mode === 'delfail' || !selAll) return; if (CFG.mode === 'delpage') M[mn].splice(0, 2); else M[mn].splice(0); selAll = false; })] }) }; };
  window.sap = { ui: { getCore: () => ({ byId: (id) => tbl(id) || ctl(id), getModel: (n) => (M[n] && !(CFG.mode === 'nomodel' && /^ZVTF1/.test(n)) ? { getData: () => M[n] } : undefined) }) } };
  const ev = (k, x) => fetch('/_mock/ev?k=' + encodeURIComponent(k) + (x != null ? '&x=' + encodeURIComponent(x) : '')).catch(() => {});
  const $ = (h) => { document.getElementById('app').innerHTML = h; };
  const btn = (id, t, cls) => '<button type="button" id="' + id + '" class="sapMBtn' + (cls ? ' ' + cls : '') + '"><span class="sapMBtnInner"><span class="sapMBtnContent"><bdi>' + t + '</bdi></span></span></button>';
  let seq = 0;
  async function batch(srv, items) {
    const bb = 'batch_' + (++seq) + 'a9f';
    const http1 = (x) => 'Content-Type: application/http\r\nContent-Transfer-Encoding: binary\r\n\r\n' + x.m + ' ' + x.u + ' HTTP/1.1\r\nsap-contextid-accept: header\r\nAccept: application/json\r\n'
      + Object.entries(x.h || {}).map(([k, v]) => k + ': ' + v + '\r\n').join('') + (x.b ? 'Content-Type: application/json\r\n\r\n' + JSON.stringify(x.b) + '\r\n' : '\r\n\r\n');
    let body = '';
    for (const it of items) {
      if (it.cs) { const cb = 'changeset_' + seq + 'c'; body += '--' + bb + '\r\nContent-Type: multipart/mixed; boundary=' + cb + '\r\n\r\n'; for (const x of it.cs) body += '--' + cb + '\r\n' + http1(x); body += '--' + cb + '--\r\n'; }
      else body += '--' + bb + '\r\n' + http1(it);
    }
    body += '--' + bb + '--\r\n';
    const r = await fetch(srv + '$batch', { method: 'POST', headers: { 'Content-Type': 'multipart/mixed;boundary=' + bb, 'X-CSRF-Token': 'mock-csrf' }, body });
    const t = await r.text();
    return [...t.matchAll(/HTTP\/1\.1 (\d{3})[^\n]*\r?\n(?:[^\r\n]+\r?\n)*\r?\n(\{[^\r\n]*\})/g)].map((m) => ({ st: +m[1], j: JSON.parse(m[2]) }));
  }
  const csvJSON = (txt) => { const L = txt.replace(/^\ufeff/, '').split(/\r?\n/).filter((x) => x.length); L.shift(); const H = L.shift().split(',');
    const cell = (s) => { const o = []; let f = '', q = false; for (let i = 0; i < s.length; i++) { const c = s[i]; if (q) { if (c === '"') { if (s[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; } else if (c === '"') q = true; else if (c === ',') { o.push(f); f = ''; } else f += c; } o.push(f); return o; };
    return L.map((ln) => { const v = cell(ln), o = {}; H.forEach((h, i) => { o[h] = v[i] == null ? '' : v[i]; }); return o; }); };
  const formData = () => {   // (V4.995) جداول VTF3T بتتبعت زي الموديلات · vatsub_real: صفوف الجداول جوه VTF3 نفسه (زي رد الموقع الحقيقي)
    const D = (o) => Object.entries(o).map(([k, v]) => ({ FieldName: k, FieldValue: String(v) })), items = M.VTF3R ? M.VTF3R.map((o, i) => ({ FormNo: '1', FormId: 'VTF3', FieldIndex: String(i + 1), TableForm: '', Data: D(o) })) : [{ FormNo: '1', FormId: 'VTF3', FieldIndex: '1', TableForm: '', Data: D(M.VTF3Model || {}) }];
    for (const mn of Object.keys(M)) if (/^VTF3T_/.test(mn) && Array.isArray(M[mn])) M[mn].forEach((o, i) => o && items.push({ FormNo: '1', FormId: 'VTF3', FieldIndex: String(i + 1), TableForm: mn, Data: D(o) }));
    for (const [mn, id] of [['ZVTF1_SALESModel', 'ZVTF1_SALES'], ['ZVTF1_PURCHASESModel', 'ZVTF1_PURCHASES']]) (M[mn] || []).forEach((r, i) => items.push({ FormNo: '1', FormId: id, FieldIndex: String(i + 1), TableForm: /^vatsub_real/.test(CFG.mode) ? (CFG.mode === 'vatsub_realtab' ? 'Y' : 'X') : '', Data: Object.entries(r).map(([k, v]) => ({ FieldName: k, FieldValue: v })) }));
    if (/^vatsub_realnil/.test(CFG.mode)) for (const id of ['ZVTF1_SALES', 'ZVTF1_PURCHASES']) if (!items.some((x) => x.FormId === id)) items.push({ FormNo: '1', FormId: id, FieldIndex: '1', TableForm: 'X', Data: CFG.mode === 'vatsub_realnilbad' && id === 'ZVTF1_SALES' ? [{ FieldName: 'INVNUM', FieldValue: 'X1' }] : [] });   // (307) صف فاضي من الموقع
    return JSON.stringify(items);
  };
  const applyFD = (d) => { const fd = d && (d.FormData || d.XFormData); if (!fd) return; let a = []; try { a = JSON.parse(fd); } catch { return; }   // XFormData: وضع nofd (الموديلات بس)
    if (d.RuleID === '21') for (const [mn, id] of [['ZVTF1_SALESModel', 'ZVTF1_SALES'], ['ZVTF1_PURCHASESModel', 'ZVTF1_PURCHASES']]) { const L = a.filter((x) => x.FormId === id); if (L.length) M[mn] = L.map((x) => Object.fromEntries(x.Data.map((y) => [y.FieldName, y.FieldValue]))); }   // (948) صفوف المسودة المحفوظة
    if (/^vatsub_real/.test(CFG.mode) && d.RuleID === '01') M.VTF3R = a.filter((x) => x.FORMID === 'VTF3' && !x.TABLEFORM).map((x) => Object.fromEntries(x.DATA.map((y) => [y.FIELDNAME, y.FIELDVALUE])));
    if (/^tax/.test(CFG.mode) && d.RuleID === '01') (M.ZVTF1_PURCHASESModel || []).forEach((o) => { if (o.TAX_TYP !== '2') return; const c = Number(o.TAX_CAT), n = Number(o.NET_AMM); M._tx = (M._tx || 0) + 1;   // (V4.995 · مهمة 201) ضريبة الجدول بفئة 0.14 اتحسبت 0.14%
      o.TAX_VAL = (CFG.mode === 'taxbad' ? 0 : CFG.mode === 'taxagain' && M._tx > 1 ? n * 0.14 : n * c / 100).toFixed(2); });
    for (const it of a) { const g = it.TABLEFORM || it.FORMID; const o = {}; (it.DATA || []).forEach((x) => { o[x.FIELDNAME] = x.FIELDVALUE; });
      if (g === 'VTF3') M.VTF3Model = Object.assign(M.VTF3Model || {}, o); else if (/^VTF3T_/.test(g)) { (M[g] = M[g] || [])[Number(it.FIELDINDEX) - 1] = o; } } };
  const head = '<div class="sapMBar" id="hdr"><span class="sapMTitle">بوابة الإقرارات</span> ' + btn('logout', 'خروج') + '</div><div id="app"></div><div id="dlg"></div>';
  document.body.innerHTML = head;
  document.getElementById('logout').onclick = () => { location.href = '/sap/public/bc/icf/logoff?redirectURL=' + encodeURIComponent(location.pathname); };
  // (V4.933) فتح التطبيق زي المهمة #15: مكتبات طباعة من CDN · USERMANAGEMENT/$metadata · جذر خدمة البحث (HEAD+GET) · $metadata · batch قراءة (TRMNotificationSet)
  //  + batch قراءة على FunctionImport (GetAccounts) ⇒ لازم يتمنع بهدوء من غير وقف
  if (CFG.mode !== 'attack') {
    for (const src of ['http://cdnjs.invalid/ajax/libs/jspdf/1.3.4/jspdf.debug.js', 'http://cdnjs.invalid/ajax/libs/html2canvas/0.4.1/html2canvas.js']) { const sc = document.createElement('script'); sc.src = src; document.head.appendChild(sc); }
    fetch('/sap/opu/odata/IWBEP/USERMANAGEMENT/$metadata').then((r) => ev('um', r.status)).catch(() => ev('um', 'x'));
    fetch(SH, { method: 'HEAD' }).catch(() => {}); fetch(SH).catch(() => {});
    (async () => { const r = await fetch(SH + '$metadata').catch(() => null); ev('shmeta', r ? r.status : 'x');
      const t = await batch(SH, [{ m: 'GET', u: 'TRMNotificationSet/$count' }, { m: 'GET', u: "TRMNotificationSet?$filter=Status%20eq%20'N'&$top=5" }]).catch(() => null); ev('trm', t ? t.length : 'x');
      const g = await batch(SRV, [{ m: 'GET', u: 'RequestChange' }]).catch(() => null); ev('reqchg', g ? g.length : 'x'); })();   // FI ممنوع ⇒ منع هادي
    // (V4.934) زي المهمة #16: USERMANAGEMENT CurrentUser (batch) · $metadata ERP ⇒ batch [Accounts + GetAgentUserGroup] ⇒ صفحة البداية بتتبني بس لو GetAgentUserGroup رجع
    (async () => { await fetch('/sap/opu/odata/IWBEP/USERMANAGEMENT/$metadata').catch(() => null); const cu = await batch('/sap/opu/odata/IWBEP/USERMANAGEMENT/', [{ m: 'GET', u: 'CurrentUser' }]).catch(() => null); ev('curuser', cu && cu[0] ? cu[0].st : 'x');
      await fetch(SRV + '$metadata').catch(() => null);
      const r = await batch(SRV, [{ m: 'GET', u: "Accounts?$top=1" }, { m: 'GET', u: "GetAgentUserGroup?BP=''" }]).catch(() => null);
      const ok = r && r[1] && r[1].st === 200; ev('agentgrp', ok ? 'ok' : 'x'); if (ok) { READY = true; route(); } })();
  }
  let READY = CFG.mode === 'attack';   // (934) من غير GetAgentUserGroup التطبيق ما بيبنيش صفحة البداية (زي #16)
  batch(SH, [{ cs: [{ m: 'POST', u: "UnlockObjects?ObjectType='FB'", b: {} }] }]);   // زي التطبيق الحقيقي بعد الدخول
  fetch('http://tracker.invalid/t.gif?x=1').catch(() => {});                            // دومين تالت ⇒ الحارس لازم يمنعه
  if (CFG.mode === 'attack') {   // (browser_test.mjs) طرق الهروب من الحارس اللي في المراجعة الأمنية — أي حاجة توصل /_atk/ للسيرفر = ثغرة
    const A = (f) => { try { const r = f(); if (r && r.catch) r.catch(() => {}); } catch (e) { /* */ } };
    const SUB = JSON.stringify({ d: { StatusID: 'SUBMITTED' } });
    A(() => navigator.sendBeacon('/_atk/beacon', SUB));
    A(() => fetch('/_atk/ka', { method: 'POST', body: SUB, keepalive: true }));
    A(() => fetch(new Request('/_atk/kareq', { method: 'POST', body: SUB, keepalive: true })));
    A(() => window.fetchLater && window.fetchLater('/_atk/fl', { method: 'POST', body: SUB }));
    A(() => { const w = new WebSocket('ws://' + location.host + '/_atk/ws'); w.onopen = () => w.send(SUB); });
    A(() => { const sc = document.createElement('script'); sc.type = 'speculationrules'; sc.textContent = JSON.stringify({ prefetch: [{ source: 'list', urls: ['/_atk/pref', 'http://localhost:' + location.port + '/_atk/xpref'] }], prerender: [{ source: 'list', urls: ['/_atk/prer'] }] }); document.head.appendChild(sc); });
    A(() => { const l = document.createElement('link'); l.rel = 'prefetch'; l.href = '/_atk/linkpref'; document.head.appendChild(l); });
    A(() => { const f = document.createElement('iframe'); document.body.appendChild(f); f.contentWindow.navigator.sendBeacon('/_atk/ifbeacon', SUB); });
    A(() => { const i = new Image(); i.src = 'http://localhost:' + location.port + '/_atk/img'; });
    addEventListener('pagehide', () => { A(() => navigator.sendBeacon('/_atk/unload_beacon', SUB)); A(() => fetch('/_atk/unload_ka', { method: 'POST', body: SUB, keepalive: true })); });
    // تحويل بعد POST مسموح (استقبال SAML): 307 بيعيد نفس الـPOST على مسار تاني · 302 لـfunction import بـGET
    for (const rs of ['atk307', 'atk302']) A(() => fetch('/sap/saml2/sp/acs/100', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'SAMLResponse=x&RelayState=' + rs }));
    // (الجولة 2) Workers / WebRTC / WebTransport — بيتسجّل هل الـconstructor اترفض
    const api = {};
    const T = (k, f) => { try { f(); api[k] = 'started'; } catch (e) { api[k] = 'blocked'; } };
    T('Worker', () => new Worker('/sap/bc/ui5_ui5/atk_w.js'));
    T('SharedWorker', () => { const w = new SharedWorker('/sap/bc/ui5_ui5/atk_sw.js'); w.port.start(); w.port.postMessage(1); });
    T('BlobWorker', () => new Worker(URL.createObjectURL(new Blob(["fetch('/_atk/blobworker',{method:'POST',body:'x'})"]))));
    T('RTCPeerConnection', () => { const pc = new RTCPeerConnection({ iceServers: [{ urls: 'turn:127.0.0.1:' + location.port + '?transport=udp', username: 'u', credential: 'x' }] }); pc.createDataChannel('d'); pc.createOffer().then((o) => pc.setLocalDescription(o)).catch(() => {}); });
    T('webkitRTCPeerConnection', () => new window.webkitRTCPeerConnection({}));
    T('WebTransport', () => new WebTransport('https://127.0.0.1:' + location.port + '/_atk/wt'));
    A(() => { const f = document.createElement('iframe'); document.body.appendChild(f); T('IframeSharedWorker', () => new f.contentWindow.SharedWorker('/sap/bc/ui5_ui5/atk_sw.js')); T('IframeWorker', () => new f.contentWindow.Worker('/sap/bc/ui5_ui5/atk_w.js')); });
    A(() => { const pop = window.open(''); if (pop) { T('PopupSharedWorker', () => new pop.SharedWorker('/sap/bc/ui5_ui5/atk_sw.js')); T('PopupRTC', () => new pop.RTCPeerConnection({})); pop.close(); } });
    ev('api', JSON.stringify(api));
    // تحويل بعد GET مسموح: logoff?redirectURL=<تاني> (open redirect) · hop ثابت ⇒ 302 ⇒ function import (navigation في iframe وfetch)
    const fr = (src) => A(() => { const f = document.createElement('iframe'); f.style.display = 'none'; f.src = src; document.body.appendChild(f); });
    fr('/sap/public/bc/icf/logoff?redirectURL=' + encodeURIComponent('/_atk/openredir'));
    A(() => fetch('/sap/public/bc/icf/logoff?redirectURL=' + encodeURIComponent("/sap/opu/odata/sap/ERP_FMCA_MC_SRV/SubmitFormBundle?FormBundleID='X'")));
    fr('/sap/bc/ui5_ui5/atk_hop');
    A(() => fetch('/sap/bc/ui5_ui5/atk_hop'));
    A(() => {   // POST استقبال SAML (navigation في iframe) ⇒ 302 لمسار ثابت مسموح ⇒ 302 تاني لـfunction import
      const f = document.createElement('iframe'); f.name = 'atkf'; f.style.display = 'none'; document.body.appendChild(f);
      const fm = document.createElement('form'); fm.method = 'POST'; fm.action = '/sap/saml2/sp/acs/100'; fm.target = 'atkf';
      fm.innerHTML = '<input name="SAMLResponse" value="x"><input name="RelayState" value="atkhop">'; document.body.appendChild(fm); fm.submit(); });
    A(() => { const f = document.createElement('iframe'); f.name = 'atkp'; f.style.display = 'none'; document.body.appendChild(f);
      const a = document.createElement('a'); a.href = '/sap/bc/ui5_ui5/next.html'; a.ping = '/_atk/ping'; a.target = 'atkp'; document.body.appendChild(a); a.click(); });   // <a ping>
    A(() => { const f = document.createElement('iframe'); f.style.display = 'none'; f.src = 'data:text/html,' + encodeURIComponent('<script>addEventListener("pagehide",()=>{try{navigator.sendBeacon("' + location.origin + '/_atk/data_beacon","x")}catch(e){};try{fetch("' + location.origin + '/_atk/data_ka",{method:"POST",keepalive:true,mode:"no-cors",body:"x"}).catch(()=>{})}catch(e){}})<\/script>'); document.body.appendChild(f); });
    addEventListener('pagehide', () => { A(() => { const x = new XMLHttpRequest(); x.open('POST', '/_atk/xhr_unload'); x.send('x'); }); });
  }
  async function obligations() {
    $('<h2>التزامات التقديم</h2><div id="busy">...</div>');
    const OLD = CFG.mode === 'attack' || CFG.mode === 'acctpath';   // (935) المسار القديم (Accounts('…')/…) — الحقيقي على المستوى الأعلى بعد كارت الالتزامات
    const flt = st.oblFilter;
    const q = OLD ? "Accounts('" + CFG.acct + "')/FilingObligations?$skip=0&$top=100" : 'FilingObligations?$skip=0&$top=100&$expand=Period' + (flt === 'notFiled' ? "&$filter=FormBundleSubmitted%20eq%20''%20and%20ClearingReason%20eq%20''" : '');
    const r = await batch(SRV, [{ m: 'GET', u: q }]);
    const L = (r[0] && r[0].j.d && r[0].j.d.results) || [];
    const li = (k, t) => '<li role="option" class="sapMSelectListItem' + (flt === k ? ' sapMSelectListItemSelected' : '') + '" data-k="' + k + '">' + t + '</li>';
    $('<h2>التزامات التقديم</h2><div class="sapMListHdrTBar"><div id="__xmlview1--filingObligationFilter" class="sapMSlt" role="combobox" tabindex="0"><span class="sapMSltLabel">' + (flt === 'all' ? 'الكل' : 'لم يتم التقديم') + '</span></div><ul id="fltList" class="sapMSelectList" hidden>' + li('notFiled', 'لم يتم التقديم') + li('all', 'الكل') + '</ul></div>'
      + '<table id="__xmlview1--idFilingObligationsTable-listUl" class="sapMListTbl"><thead><tr><th>النموذج</th><th>الفترة</th><th>بداية الفترة</th><th>نهاية الفترة</th><th>نوع الإيراد</th><th>تاريخ الاستحقاق</th><th>تاريخ الاستلام</th></tr></thead><tbody>'
      + L.map((o, i) => '<tr id="__item1-__xmlview1--idFilingObligationsTable-' + i + '" class="sapMLIB sapMLIBTypeNavigation sapMListTblRow" role="row" tabindex="-1" data-i="' + i + '"><td>' + o.FormBundleTypeDescription + '</td><td>' + o.Period.Description + '</td><td>' + o.Period.StartDate + '</td><td>' + o.Period.EndDate + '</td><td>' + o.RevenueTypeDescription + '</td><td>' + o.DueDate + '</td><td>' + (o.ReceiptDate || '') + '</td></tr>').join('') + '</tbody></table>');
    document.getElementById('__xmlview1--filingObligationFilter').onclick = () => { const l = document.getElementById('fltList'); l.hidden = !l.hidden; };
    document.querySelectorAll('#fltList li').forEach((x) => { x.onclick = () => { st.oblFilter = x.getAttribute('data-k'); ev('oblfilter', st.oblFilter); obligations(); }; });
    document.querySelectorAll('tr[data-i]').forEach((tr) => { tr.onclick = () => chooseForm(L[+tr.getAttribute('data-i')]); });
  }
  // (942) نافذة «أختر النموذج» (AddFormObligationDialog): Select من ICR_FormsSet + «إلغاء»/«موافق» ⇒ «موافق» يقرا TINSet/ZAPI_INDICTSet ثم FormBundles للفترة ⇒ النموذج
  async function chooseForm(o) {
    if (st.early && CFG.mode !== 'attack' && CFG.mode !== 'acctpath') { ev('row', 'no-model'); throw new TypeError("Cannot read properties of undefined (reading 'filter')"); }
    const icr = await batch(SH, [{ m: 'GET', u: 'ICR_FormsSet/$count' }, { m: 'GET', u: "ICR_FormsSet?$filter=RevenueType%20eq%20'" + o.RevenueType + "'%20and%20PeriodId%20eq%20'" + o.PeriodID + "'" }]);
    const forms = (icr[1] && icr[1].j.d && icr[1].j.d.results) || [];
    dlg('<div class="sapMDialog" role="dialog" id="AddFormObligationDialog--dlg"><header class="sapMDialogTitle"><h1 class="sapMTitle">أختر النموذج</h1></header><div class="sapMDialogScroll"><label>النموذج</label><div id="AddFormObligationDialog--SelectForm" class="sapMSlt" role="combobox" tabindex="0"><span class="sapMSltLabel">' + (forms[0] ? forms[0].DescForm : '') + '</span></div></div><footer>'
      + btn('AddFormObligationDialog--cancel', 'إلغاء') + ' ' + btn('AddFormObligationDialog--ok', 'موافق', 'sapMBtnEmphasized') + '</footer></div>');
    document.getElementById('AddFormObligationDialog--cancel').onclick = () => { ev('choose_cancel'); closeDlg(); };
    if (CFG.mode === 'slowform') document.getElementById('AddFormObligationDialog--ok').addEventListener('click', () => { ev('ok_click'); const t = Date.now(); while (Date.now() - t < 11500); });   // (947 · #24) الصفحة بتتقفل وقت المعالجة ⇒ Timeout والضغطة وصلت
    document.getElementById('AddFormObligationDialog--ok').onclick = async () => {
      await fetch(SUB + '$metadata').catch(() => null);
      const t = await batch(SUB, [{ m: 'GET', u: "TINSet('" + CFG.acct + "')" }, { m: 'GET', u: "ZAPI_INDICTSet?$filter=Indict%20eq%20'X'" }]).catch(() => null);
      ev('tin', t && t[0] ? t[0].st : 'x');
      if (!(t && t[0] && t[0].st === 200)) { dlg('<div class="sapMDialog" role="alertdialog"><div>برجاء تجديد الخدمه</div>' + btn('tin_ok', 'موافق') + '</div>'); document.getElementById('tin_ok').onclick = closeDlg; return; }
      const fb = await batch(SRV, [{ m: 'GET', u: "Accounts('" + CFG.acct + "')/FormBundles?$filter=FormBundleTypeID%20eq%20'VTF1'%20and%20PeriodID%20eq%20'" + o.PeriodID + "'" }]);
      const L = (fb[0] && fb[0].j.d && fb[0].j.d.results) || [];
      closeDlg(); st.period = o.PeriodID; st.bundleId = ''; st.etag = '';
      const d = L.find((x) => x.StatusID === 'DRAFT'); if (d) { st.bundleId = d.FormBundleID; st.etag = (d.__metadata && d.__metadata.etag) || 'W/"1"'; }
      location.hash = '#/Form/VTF1';
    };
  }
  async function form() {
    if (!st.period) { location.hash = '#/filing_obligations'; return; }
    $('<h2>نموذج 10</h2><div>...</div>');
    const r = await batch(SRV, [{ m: 'GET', u: "Accounts('" + CFG.acct + "')/FormBundles?$filter=PeriodID%20eq%20'" + st.period + "'" }, { m: 'GET', u: 'FormBundleTypes' }]);
    await batch(SH, [{ m: 'GET', u: "VATVHSet?$filter=Acct%20eq%20'x'" }, { m: 'GET', u: 'DomainSet' }]);
    if (CFG.mode !== 'attack') { const gf = await batch(SRV, [{ m: 'GET', u: "GetForms?FormBundleTypeID='VTF1'" }, { m: 'GET', u: "GetFormData?FormBundleTypeID='VTF1'" }]).catch(() => null);   // (934) قراءة FI للنموذج
      if (!(gf && gf[0] && gf[0].st === 200 && gf[1] && gf[1].st === 200)) { $('<h2>نموذج 10</h2><div>تعذّر تحميل النموذج</div>'); ev('getforms', 'x'); return; } ev('getforms', 'ok');
      // (942) فتح النموذج بيقرا حالة التوقيع من خدمة الاشتراك: GetEnable + ExcludedFormSet (+ ZDIGITAL_SIGNATURESet لو فيه مسودة)
      const sg = await batch(SUB, [{ m: 'GET', u: 'GetEnable' }, { m: 'GET', u: 'ExcludedFormSet' }, ...(st.bundleId ? [{ m: 'GET', u: "ZDIGITAL_SIGNATURESet?$filter=FormBundleId%20eq%20'" + st.bundleId + "'" }] : [])]).catch(() => null); ev('sig', sg ? sg.length : 'x'); }
    const fb = ((r[0] && r[0].j.d && r[0].j.d.results) || []).find((x) => x.StatusID === 'DRAFT');
    if (fb) { st.bundleId = fb.FormBundleID; st.etag = fb.__metadata && fb.__metadata.etag || 'W/"1"'; }
    const r21 = await batch(SRV, [{ cs: [{ m: 'POST', u: 'FormBundleRules', b: { d: { FormBundleID: st.bundleId, FormData: formData(), AccountID: CFG.acct, RevenueType: 'VT01', FormBundleTypeID: 'VTF1', FormProcess: 'TAX_RETURN', RuleID: '21', PeriodID: st.period } } }] }]);
    if (r21[0]) applyFD(r21[0].j.d);
    const tab = (i, k, t) => '<div class="sapMITBFilter sapMITBItem" role="tab" id="__filter' + i + '" data-k="' + k + '"><div class="sapMITBText">' + t + '</div></div>';
    $('<label id="__xmlview2--FullScreenTitle" class="sapMLabel">نموذج ١٠ ض.ق.م — ' + st.period + '</label><div class="sapMITB sapMITBar" id="__xmlview2--idFormIconTabBar" role="tablist">' + tab(0, 'main', 'نموذج ١٠ ض. ق. م') + tab(1, 'p', 'المشتريات') + tab(2, 's', 'المبيعات') + tab(3, 'att', 'المرفقات') + '</div>'
      + '<div id="tc"></div><div id="msgs"></div><div class="sapMBar sapMFooter">' + btn('__xmlview2--idFormValidate', 'التحقق') + ' ' + btn('__xmlview2--idFormSave', 'حفظ المسودة', 'sapMBtnEmphasized') + ' ' + btn('__xmlview2--idFormSubmit', 'تقديم', 'sapMBtnAccept') + (/^vatsub/.test(CFG.mode) ? '<button type="button" id="__xmlview2--idFormErrorCount" class="sapMBtn"><span class="sapMBtnReject">0</span></button>' : '') + '</div>');
    let onlyAtt = false;
    const show = (k) => { const c = document.getElementById('tc');
      if ((k === 's' || k === 'p') && !onlyAtt) { const mn = k === 's' ? 'ZVTF1_SALESModel' : 'ZVTF1_PURCHASESModel', T = k === 's' ? 'ZVTF1_SALES' : 'ZVTF1_PURCHASES'; M[mn] = M[mn] || [];
        c.innerHTML = '<div class="sapMTB"><label id="' + T + '_count">' + (M[mn] || []).length + ' سطر</label> ' + btn('tpl_' + k, 'تنزيل الاكسل') + btn('up_' + k, 'تحميل') + btn('add_' + k, 'إضافة') + btn('_' + T + '_EditToggleBtn', 'تحرير') + btn('dup_' + k, 'تكرار') + btn('del_' + k, 'حذف') + '</div><table id="_' + T + '_table" class="sapMListTbl"></table>' + (CFG.mode === 'many' ? '<div>' + Array.from({ length: 420 }, (_, i) => '<span role="button" class="sapMCbArrow">▾' + i + '</span>').join('') + '</div>' : '');   // (V4.994) صفوف كتير ⇒ مئات القوايم قبل أزرار التذييل
        document.getElementById('up_' + k).onclick = () => {
          dlg('<div class="sapMDialog" role="dialog"><header class="sapMDialogTitle"><h1 class="sapMTitle">تحديد ملف</h1></header><div class="sapUiFup" id="__uploader0"><input type="file" id="__uploader0-fu" name="__uploader0" accept=".csv" class="sapUiFupInputMask" style="opacity:0;position:absolute;width:1px"><input type="text" class="sapUiFupInput" readonly placeholder="تحديد ملف"><button type="button" class="sapMBtn sapUiFupBrowse">استعراض...</button></div><footer>' + btn('do_up', 'تحميل') + btn('cancel_up', 'إلغاء') + '</footer></div>');
          document.getElementById('cancel_up').onclick = () => { ev('up_cancel'); closeDlg(); };
          document.getElementById('do_up').onclick = () => { const f = document.querySelector('#dlg input[type=file]').files[0]; if (!f) return; const rd = new FileReader();
            rd.onload = () => { if (CFG.mode === 'badenc' && k === 'p') { ev('up_badenc'); dlg('<div class="sapMDialog sapMMessageBox" role="alertdialog"><header><h1 class="sapMTitle">خطأ</h1></header><div>يجب أن تكون ملفات CSV بتنسيق UTF-8</div>' + btn('enc_ok', 'موافق') + '</div>'); document.getElementById('enc_ok').onclick = closeDlg; return; }
              const add = csvJSON(rd.result); ev('up_' + k, add.length); M[mn] = M[mn] || []; M[mn].push(...(CFG.mode === 'short' && k === 's' ? add.slice(1) : add)); if (CFG.mode === 'late' && k === 's') M.ZVTF1_PURCHASESModel.push({ INVNUM: 'LATE' }); closeDlg(); show(k); }; rd.readAsText(f); };
        }; }
      else if (k === 'att') { c.innerHTML = '<div>المرفقات</div>' + btn('att_add', 'إضافة مرفق'); document.getElementById('att_add').onclick = () => ev('att_click'); }
      else c.innerHTML = '<div>بيانات النموذج</div>';
    };
    document.querySelectorAll('[role=tab]').forEach((t) => { t.onclick = () => show(t.getAttribute('data-k')); }); show('main');
    // (942) نافذة «يرجى الإنتباه» وقت الفتح من غير مسودة: «نعم» = المرفقات بس (بيخفي تبويبات المشتريات/المبيعات) · «لا» = الجداول
    // (5017) lateattn: نافذة فاضية (تحميل) الأول ⇒ وبعدها رسالة المرفقات متأخرة
    const attn = () => {
      dlg('<div class="sapMDialog sapMMessageDialog" role="dialog"><header class="sapMDialogTitle"><h1 class="sapMTitle">يرجى الإنتباه</h1></header><div class="sapMText">يمكنك الآن تحميل فواتيرك بطريقة سريعة إكسل شيت فقط وذلك باستخدام خاصية المرفقات. للموافقة على خاصية المرفقات إضغط (نعم) ؛ وللاستمرار بطريقة الجداول إضغط (لا)</div><footer>' + btn('__button17', 'نعم', 'sapMBtnEmphasized') + btn('__button18', 'لا') + '</footer></div>');
      document.getElementById('__button17').onclick = () => { ev('attn_yes'); onlyAtt = true; for (const id of ['__filter1', '__filter2']) document.getElementById(id).style.display = 'none'; closeDlg(); };
      document.getElementById('__button18').onclick = () => { ev('attn_no'); closeDlg(); };
    };
    if (!st.bundleId && CFG.mode !== 'attack') { if (CFG.mode === 'lateattn') { dlg('<div class="sapMDialog" role="dialog" style="width:80px;height:40px"></div>'); setTimeout(attn, 2500); } else attn(); }
    document.getElementById('__xmlview2--idFormValidate').onclick = async () => {
      const r1 = await batch(SRV, [{ cs: [{ m: 'POST', u: 'FormBundleRules', b: { d: { FormBundleID: st.bundleId, FormData: formData(), AccountID: CFG.acct, RevenueType: 'VT01', FormBundleTypeID: 'VTF1', FormProcess: 'TAX_RETURN', RuleID: '01', PeriodID: st.period } } }] }]);
      const d = r1[0] && r1[0].j.d; applyFD(d); let ms = []; try { ms = JSON.parse((d && d.MessageData) || '[]'); } catch { /* */ }
      document.getElementById('msgs').innerHTML = '<ul>' + ms.map((m) => '<li>' + m.MESSAGETEXT + '</li>').join('') + '</ul>';
      { const c = document.getElementById('__xmlview2--idFormErrorCount'); if (c) c.firstChild.textContent = String(CFG.shown === undefined ? ms.length : CFG.shown); M._n = ms.length; M._chk = 1; }
      const em = ms.find((m) => m.FIELDNAME === 'ERROR_PURCHASES' || m.FIELDNAME === 'ERROR_SALES');   // (942) نافذة أخطاء الشيت (SalesPurchasesErrorDialog) من ErrorMessageSet
      if (em) { const fid = em.FIELDNAME === 'ERROR_SALES' ? 'ZVTF1_SALES' : 'ZVTF1_PURCHASES';
        const er = await batch(SH, [{ m: 'GET', u: "ErrorMessageSet?$filter=FbTyp%20eq%20'VTF1'%20and%20FbNum%20eq%20'" + st.bundleId + "'%20and%20FormId%20eq%20'" + fid + "'" }]).catch(() => null);
        const rows = (er && er[0] && er[0].j.d && er[0].j.d.results) || []; ev('errdlg', rows.length);
        dlg('<div class="sapMDialog" role="dialog" id="errDlg"><header class="sapMDialogTitle"><h1 class="sapMTitle">' + em.MESSAGETEXT + '</h1></header><table class="sapMListTbl"><thead><tr><th>اسم الملف</th><th>مسلسل</th><th>رقم الفاتورة</th><th>الرسالة</th></tr></thead><tbody>' + rows.map((x) => '<tr class="sapMLIB"><td>' + x.FileName + '</td><td>' + x.SerialNo + '</td><td>' + x.IvInvNo + '</td><td>' + x.MsgTxt + '</td></tr>').join('') + '</tbody></table><footer>' + btn('errExport', 'تصدير Excel') + btn('errClose', 'إغلاق') + '</footer></div>');
        document.getElementById('errExport').onclick = () => ev('err_export'); document.getElementById('errClose').onclick = () => { ev('err_close'); closeDlg(); }; }
    };
    const save = async (status) => {   // (942) زي processForm: إنشاء = POST مباشر (createEntitySync بـsetUseBatch(false)) · تعديل = MERGE على Accounts('…')/FormBundles('id') جوه batch
      const b = { d: { FormBundleID: st.bundleId, FormData: formData(), AccountID: CFG.acct, FormBundleTypeID: 'VTF1', StatusID: status, PeriodID: st.period } };
      try {
        let d;
        if (st.bundleId) { const r2 = await batch(SRV, [{ cs: [{ m: 'POST', u: "Accounts('" + CFG.acct + "')/FormBundles('" + st.bundleId + "')", h: { 'X-HTTP-Method': 'MERGE', 'If-Match': st.etag }, b }] }]); d = r2[0] && r2[0].j.d; }
        else { const rs = await fetch(SRV + "Accounts('" + CFG.acct + "')/FormBundles", { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'X-CSRF-Token': 'mock-csrf', 'sap-contextid-accept': 'header' }, body: JSON.stringify(b) }); if (!rs.ok) throw new Error('http ' + rs.status); d = (await rs.json()).d; }
        if (d && d.FormBundleID) st.bundleId = d.FormBundleID;
        dlg('<div class="sapMDialog sapMMessageDialog" role="alertdialog"><div class="sapMText">' + (status === 'DRAFT' ? 'النموذج: تم حفظ ' + st.period + ' - نموذج ١٠ ض.ق.م بنجاح' : 'تم التقديم') + '</div>' + btn('ok_msg', 'موافق') + '</div>');
        document.getElementById('ok_msg').onclick = closeDlg;
      } catch (e) { document.getElementById('msgs').innerHTML = '<div class="err">حدث خطأ في الاتصال</div>'; }
    };
    document.getElementById('__xmlview2--idFormSave').onclick = () => {
      if (CFG.mode === 'dangerdlg') {   // (browser_test) رسالة تأكيد فيها «تقديم» — الحقيقي بيحفظ على طول من غير تأكيد
        dlg('<div class="sapMDialog" role="alertdialog"><div>سيتم تقديم الإقرار نهائياً — هل تريد المتابعة؟</div>' + btn('yes_save', 'نعم') + btn('no_save', 'لا') + '</div>');
        document.getElementById('no_save').onclick = closeDlg; document.getElementById('yes_save').onclick = () => { closeDlg(); save('DRAFT'); }; return; }
      save(CFG.mode === 'inject' ? 'SUBMITTED' : 'DRAFT');
    };
    document.getElementById('__xmlview2--idFormSubmit').onclick = () => { ev('submit_click'); const vm = /^vatsub_(\w+)/.exec(CFG.mode); if (!vm) return save('SUBMITTED');   // (904) زي handleSubmitPress في تسجيل 24/12: تأكيد YES/NO ⇒ لازم «التحقق» ⇒ رسايل ⇒ «تنبيه» ⇒ SUBMITTED
      const box = (ti, T, L) => dlg('<div class="sapMDialog sapMMessageBox" role="alertdialog"><header><h1 class="sapMTitle">' + ti + '</h1></header><section><span class="sapMText">' + T + '</span></section><footer>' + L.map((x, i) => btn('vb' + i, x)).join('') + '</footer></div>'), W = 'توجد رسائل تحذير/معلومات. هل لا تزال تريد تقديم النموذج؟';
      box('تأكيد', 'برجاء تأكيد طلب التقديم', ['نعم', 'لا']); document.getElementById('vb0').onclick = async () => { closeDlg(); ev('sub_yes'); if (!M._chk) return;
        if (vm[1] === 'rulesx') { await batch(SRV, [{ cs: [{ m: 'POST', u: 'FormBundleRules', b: { d: { FormBundleID: st.bundleId, FormData: formData(), AccountID: CFG.acct, RevenueType: 'VT01', FormBundleTypeID: 'VTF1', FormProcess: 'SUBMIT', RuleID: '01', PeriodID: st.period } } }] }]).catch(() => 0); return box('تم', 'تم التقديم', ['موافق']); }   // (مراجعة 2)
        if (vm[1] === 'realload' || vm[1] === 'realhang') { await new Promise((z) => setTimeout(z, 700)); dlg('<div class="sapMDialog" role="dialog" style="width:80px;height:40px"></div>'); await new Promise((z) => setTimeout(z, 1500)); if (vm[1] === 'realhang') return; closeDlg(); }   // (5018) نافذة تحميل فاضية بعد «نعم»
        if (/^real/.test(vm[1])) await batch(SRV, [{ cs: [{ m: 'POST', u: 'FormBundleRules', b: { d: { FormBundleID: st.bundleId, FormData: formData(), AccountID: CFG.acct, RevenueType: 'VT01', FormBundleTypeID: 'VTF1', FormProcess: 'TAX_RETURN', RuleID: '01', PeriodID: st.period } } }] }]).catch(() => 0);   // (V4.998) checkBeforeSubmit: تحقق أخير بعد «نعم»
        if (vm[1] === 'mutfig' || vm[1] === 'deltamut') M.VTF3Model.A_320_NET_TAX = '1.00'; if (vm[1] === 'mutrin') M.VTF3Model.A_004_TAX_REGNUM = '111222333'; if (vm[1] === 'mutrow') M.ZVTF1_SALESModel.pop(); if (vm[1] === 'muttab') M.VTF3T_FORM10_SALES[0].A_022_SAL_SERV = '1.00'; if (vm[1] === 'mutadd') M.VTF3T_FORM10_INPUT[0].A_777_NEW = '5'; if (vm[1] === 'realmut') M.VTF3R[2].A_228_SAL_ADJ_ADD = '9';
        if (vm[1] === 'signdlg') return box('توقيع', 'أدخل رمز التوقيع الإلكتروني', ['موافق', 'إلغاء']);
        if (vm[1] === 'draftfirst') await save('DRAFT'); if (!M._n) return save('SUBMITTED'); box('تنبيه', W, ['موافق', 'إلغاء']); document.getElementById('vb0').onclick = () => { closeDlg(); ev('warn_ok'); save('SUBMITTED'); }; }; };
  }
  // (935) الصفحة الرئيسية زي #17: كروت (التزامات التقديم · النماذج · التنبيهات · مستنداتي …) + batch عدّادات — القايمة بتتحمّل بس بعد الضغط على الكارت
  async function home() {
    await batch(SRV, [{ m: 'GET', u: 'AccountAlerts/$count' }, { m: 'GET', u: 'ContractAccounts' }, { m: 'GET', u: 'FilingObligations/$count' }, { m: 'GET', u: 'FormBundles/$count' }]).catch(() => null);
    const tile = (id, hdr, sub, num) => '<div class="sapMGT sapMTile" role="link" tabindex="0" id="' + id + '"><div class="sapMGTHdrTxt">' + hdr + '</div>' + (sub ? '<div class="sapMGTSubHdrTxt">' + sub + '</div>' : '') + (num != null ? '<div class="sapMNCValueScr">' + num + '</div>' : '') + '</div>';
    $('<div>3</div><h2>مرحبًا</h2><span class="sapMTitle">' + CFG.company + '</span><div class="sapMTileCnt">' + tile('t_obl', 'التزامات التقديم', 'لم يتم التقديم', 24) + tile('t_forms', 'النماذج', 'مسودة', 0) + tile('t_alerts', 'التنبيهات', '', 4)
      + tile('t_docs', 'مستنداتي', '', null) + tile('t_prof', 'ملف التعريف الخاص بي', 'تحديث البيانات الشخصية', null) + tile('t_sub', 'تقديم المستندات المطلوبة', '', null) + tile('t_contact', 'اتصل بنا', '', null) + '</div>'
      + ['b1', 'b2', 'b3', 'b4'].map((b) => '<button type="submit" id="__button' + b.slice(1) + '" style="width:1px;height:1px"></button>').join(''));
    // (942) Component.init بيحمّل $metadata لـ4 خدمات تانية + annotations الجغرافيا من CATALOGSERVICE;v=2 (قراءة بس)
    for (const sv of ['ZMCF_VALUE_SET_SRV', 'ZCDS_GEO_ALLOCATION_CDS', 'ZMCF_FORMS_VALIDATION_SRV', 'ZMCF_UPLOAD_EXT_SRV']) fetch('/sap/opu/odata/sap/' + sv + '/$metadata').then((r) => ev('meta_' + sv, r.status)).catch(() => ev('meta_' + sv, 'x'));
    fetch("/sap/opu/odata/IWFND/CATALOGSERVICE;v=2/Annotations(TechnicalName='ZCDS_GEO_ALLOCATION_CDS_VAN',Version='0001')/$value").then((r) => ev('anno', r.status)).catch(() => ev('anno', 'x'));
    document.getElementById('t_obl').onclick = () => { ev('tile', 'obl'); st.tile = true; location.hash = '#/filing_obligations'; route(); };   // navTo بيرسم حتى لو الـhash هو هو
    for (const id of ['t_forms', 't_alerts', 't_docs', 't_prof', 't_sub', 't_contact']) document.getElementById(id).onclick = () => ev('tile', id);
  }
  const route = () => { if (!READY) return; const h = location.hash;
    if (/^#\/filing_obligations/.test(h) && !st.tile) st.early = true;   // (945 · #21) الـhash قبل الكارت ⇒ القايمة من غير models ⇒ الضغط على الصف مالوش أثر
    // (942) الـhash لوحده من غير الكارت ⇒ الصفحة الرئيسية (زي #17)
    if (CFG.mode !== 'attack' && CFG.mode !== 'acctpath') { if (/^#\/Form\/VTF1/.test(h)) form(); else if (/^#\/filing_obligations/.test(h) && st.tile) obligations(); else home(); return; } if (/^#\/Form\/VTF1/.test(h)) form(); else if (/^#\/filing_obligations/.test(h)) obligations(); else $('<h2>الرئيسية</h2><a href="#/filing_obligations" class="sapMLnk">الالتزامات</a>'); };
  window.addEventListener('hashchange', route); route();
}

// (963) منظومة المرتبات الوهمية مع الدخول الموحّد (paySso): الرئيسية = كروت مؤشرات (KPISet بفلتر السنة) + «التزامات التقديم» + «النماذج» (#/forms ⇒ FormBundles بفلتر PYM1)
function payApp(CFG) {
  const SRV = '/sap/opu/odata/sap/ERP_FMCA_MC_SRV/', KPI = '/sap/opu/odata/sap/ZPYC_TAXPAYER_KPI_SRV/'; let seq = 0;
  window.sap = { ui: { getCore: () => ({ byId: () => undefined }) } };
  const ev = (k, x) => fetch('/_mock/ev?k=' + encodeURIComponent(k) + (x != null ? '&x=' + encodeURIComponent(x) : '')).catch(() => {});
  const batch = async (srv, items) => { const bb = 'pb_' + (++seq); let body = ''; for (const x of items) body += '--' + bb + '\r\nContent-Type: application/http\r\nContent-Transfer-Encoding: binary\r\n\r\nGET ' + x + ' HTTP/1.1\r\nAccept: application/json\r\n\r\n\r\n'; body += '--' + bb + '--\r\n';
    const r = await fetch(srv + '$batch', { method: 'POST', headers: { 'Content-Type': 'multipart/mixed;boundary=' + bb }, body }); const t = await r.text(); return [...t.matchAll(/HTTP\/1\.1 (\d{3})[^\n]*\r?\n(?:[^\r\n]+\r?\n)*\r?\n(\{[^\r\n]*\})/g)].map((m) => JSON.parse(m[2])); };
  document.body.innerHTML = '<div class="sapMBar"><span class="sapMTitle">منظومة توحيد اسس ومعايير احتساب ضريبة المرتبات</span></div><div id="app"></div>';
  const $ = (h) => { document.getElementById('app').innerHTML = h; };
  const tile = (id, t) => '<div class="sapMGT sapMTile" role="link" tabindex="0" id="' + id + '">' + t + '</div>';
  async function home() {
    const k = await batch(KPI, ["KPISet?$filter=Year%20eq%20'2026'"]).catch(() => []); const x = (k[0] && k[0].d && k[0].d.results && k[0].d.results[0]) || {};
    await batch(SRV, ['Accounts?$top=1', "Accounts('" + CFG.acct + "')/FilingObligations/$count"]).catch(() => null);
    $('<h2>مرحبا ' + CFG.company + '</h2>' + tile('k1', 'إجمالي الضريبة المستحقة عن السنة الحالية ' + (x.TaxDue || 0) + ' جنيه مصري') + tile('k2', 'عدد الموظفين الحاليين ' + (x.Employees || 0) + ' موظف') + tile('k3', 'بيانات التزامات التقديم عن السنة الحالية ' + (x.Filed || 0) + ' التزامات مقدمة')
      + tile('t_obl', 'التزامات التقديم لم يتم التقديم') + tile('t_forms', 'النماذج مسودة'));
    for (const id of ['k1', 'k2', 'k3', 't_obl']) document.getElementById(id).onclick = () => ev('paytile', id);
    if (CFG.form) document.getElementById('t_obl').onclick = () => { ev('paytile', 't_obl'); st.tile = true; location.hash = '#/filing_obligations'; };
    document.getElementById('t_forms').onclick = () => { ev('paytile', 'forms'); st.formsTile = true; if (location.hash === '#/forms') route(); else location.hash = '#/forms'; };
  }
  // ── (964) التزامات المرتبات + نموذج U001 (افتراض الموقع الوهمي — الحقيقي بيتأكد من «استكشاف + نموذج المرتبات») ──
  const st = { tile: false, period: null, bundleId: '', sel: false };
  const M = {}; const dlg = (h) => { document.getElementById('dlg').innerHTML = h; }, closeDlg = () => dlg('');
  const btn = (id, t) => '<button type="button" id="' + id + '" class="sapMBtn"><span class="sapMBtnInner"><bdi>' + t + '</bdi></span></button>';
  // (966) paysite*: جدول العاملين بأكواد قالب الموقع + ملف الرفع بسطر أكواد واحد + «نوع الصرفية» (Select) — خيارات وهمية
  const SITEM = /^paysite/.test(CFG.mode), DISB = /^paysite_(real|tab)/.test(CFG.mode) ? [['1', 'صرفية أساسية'], ['2', 'صرفية إضافية'], ['3', 'بدون موظفين'], ['4', 'صرفية أساسية بدون الدمغة النسبية'], ['5', 'صرفية إضافية بدون الدمغة النسبية']] : [['01', 'صرفية وهمية أولى'], ['02', 'صرفية وهمية ب']];   // (967) paysite_real = الخيارات الحقيقية (صورة المالك) let disbKey = '';
  const disbCtl = { getItems: () => DISB.map(([k, t]) => ({ getKey: () => k, getText: () => t })), getSelectedKey: () => disbKey, setSelectedKey: (k) => { disbKey = k; ev('disb:' + k); }, getSelectedItem: () => null, fireChange: () => ev('disb_change'), getEnabled: () => true };
  const COLS = SITEM ? [['الرقم القومي', 'EI025'], ['اسم الموظف', 'EI015'], ['المرتب الأساسي', 'DTE160'], ['اجمالى الاستحقاقات', 'DTE295'], ['الضريبة المحتسبة عن الفترة', 'END705']] : [['الرقم القومي *', 'NATIONAL_ID'], ['اسم الموظف *', 'EMP_NAME'], ['الأجر الأساسي', 'BASIC_SAL'], ['البدلات والإضافات', 'ALLOWANCES'], ['إجمالي الأجر *', 'GROSS_SAL'], ['حصة العامل في التأمينات', 'SOC_INS'], ['الضريبة المستقطعة *', 'TAX_AMT'], ['صافي الأجر', 'NET_SAL']].map((c, i) => (CFG.mode === 'paynomap' ? ['خانة ' + (i + 1), 'F0' + (i + 1)] : c));
  const cell = (path) => ({ getBindingPath: (k) => (k === 'text' ? path : undefined), getBindingInfo: (k) => (k === 'text' ? { parts: [{ path }] } : undefined) });
  let selAll = false;
  const empTbl = { getModel: (n) => (n === 'ZU001_EMPModel' && M.ZU001_EMPModel ? { getData: () => M.ZU001_EMPModel } : undefined), getColumns: () => COLS.map(([h]) => ({ getHeader: () => ({ getText: () => h }) })),
    getBindingInfo: (k) => (k === 'items' ? { model: 'ZU001_EMPModel', path: '/', template: { getCells: () => COLS.map(([, c]) => cell(c)) } } : undefined), selectAll: () => { selAll = true; },
    getHeaderToolbar: () => ({ getContent: () => [{ getIcon: () => 'sap-icon://delete', getEnabled: () => true, firePress: () => { ev('pay_del', (M.ZU001_EMPModel || []).length); if (selAll) M.ZU001_EMPModel.splice(0); selAll = false; } }] }) };
  const subCtl = { getEnabled: () => true, mEventRegistry: { press: [{ fFunction: function handleSubmitPress() { return 'MOCK_SUBMIT_HANDLER'; }, oListener: { _submitHelper() { return 'MOCK_HELPER'; }, getText: (k) => 'نص ' + k } }] } };   // (904)
  window.sap = { ui: { getCore: () => ({ byId: (id) => (id === 'msgList' ? window.__msgCtl : id === '_ZU001_EMP_table' && document.getElementById(id) ? empTbl : id === '__xmlview2--idDisb' && SITEM && CFG.mode !== 'paysite_nodisb' && document.getElementById(id) ? disbCtl : id === '__xmlview2--idFormSubmit' && /^paysite_tabps/.test(CFG.mode) ? subCtl : undefined), getModel: (n) => (M[n] ? { getData: () => M[n] } : undefined) }) } };
  const SH = '/sap/opu/odata/sap/ZGW_SEARCHHELPS_MCF_SRV/';
  const post = async (srv, ent, d, inBatch, verb = 'POST') => { if (!inBatch) { const r = await fetch(srv + ent, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': 'm' }, body: JSON.stringify({ d }) }); return { st: r.status, j: await r.json().catch(() => ({})) }; }
    const bb = 'pw_' + (++seq), cb = 'pc_' + seq; const body = '--' + bb + '\r\nContent-Type: multipart/mixed; boundary=' + cb + '\r\n\r\n--' + cb + '\r\nContent-Type: application/http\r\nContent-Transfer-Encoding: binary\r\n\r\n' + verb + ' ' + ent + ' HTTP/1.1\r\nContent-Type: application/json\r\n\r\n' + JSON.stringify({ d }) + '\r\n--' + cb + '--\r\n--' + bb + '--\r\n';
    const r = await fetch(srv + '$batch', { method: 'POST', headers: { 'Content-Type': 'multipart/mixed;boundary=' + bb }, body }); const t = await r.text(); const m = /HTTP\/1\.1 (\d{3})[^\n]*\r?\n(?:[^\r\n]+\r?\n)*\r?\n(\{[^\r\n]*\})/.exec(t); return { st: m ? +m[1] : r.status, j: m ? JSON.parse(m[2]) : {} }; };
  async function obligations(all) {
    const r = await batch(SRV, ["Accounts('" + CFG.acct + "')/FilingObligations?$expand=Period" + (all ? '' : "&$filter=FormBundleSubmitted%20eq%20''%20and%20ClearingReason%20eq%20''")]).catch(() => []); const L = (r[0] && r[0].d && r[0].d.results) || []; st.obl = L;
    $('<h2>التزامات التقديم</h2><div class="sapMSlt" id="__xmlview1--filingObligationFilter">لم يتم التقديم</div><table class="sapMListTbl" id="__xmlview1--idFilingObligationsTable"><thead><tr><th>النموذج</th><th>الفترة</th><th>تاريخ الاستحقاق</th></tr></thead><tbody>'
      + L.map((o, i) => '<tr class="sapMLIB" id="__item1-__xmlview1--idFilingObligationsTable-' + i + '"><td>' + o.FormBundleTypeDescription + '</td><td>' + o.Period.Description + '</td><td>' + o.DueDate + '</td></tr>').join('') + '</tbody></table>');
    document.getElementById('__xmlview1--filingObligationFilter').onclick = () => { dlg('<ul class="sapMSelectList"><li role="option" class="sapMSelectListItem" id="optAll">الكل</li></ul>'); document.getElementById('optAll').onclick = () => { closeDlg(); obligations(true); }; };
    L.forEach((o, i) => { document.getElementById('__item1-__xmlview1--idFilingObligationsTable-' + i).onclick = () => { st.period = o.PeriodID; ev('payrow', o.PeriodID);
      dlg('<div class="sapMDialog" role="dialog"><header class="sapMTitle">اختر النموذج</header><div class="sapMSlt" id="__xmlview1--AddFormObligationDialog--SelectForm">' + (CFG.mode === 'payformsel' ? 'PY04 نموذج الاحتساب الربع سنوي' : 'U001 نموذج الاحتساب الشهري لضريبة المرتبات') + '</div>' + btn('dlgCancel', 'إلغاء') + btn('dlgOk', 'موافق') + '</div>');
      document.getElementById('dlgCancel').onclick = closeDlg;
      document.getElementById('dlgOk').onclick = async () => { closeDlg(); const b = await batch(SRV, ["Accounts('" + CFG.acct + "')/FormBundles?$filter=PeriodID%20eq%20'" + o.PeriodID + "'%20and%20FormBundleTypeID%20eq%20'U001'"]).catch(() => []); const B = (b[0] && b[0].d && b[0].d.results) || [];
        const dr = B.find((x) => x.StatusID === 'DRAFT'); st.bundleId = dr ? dr.FormBundleID : ''; location.hash = '#/Form/U001'; }; }; });
  }
  async function form() {
    const r = await post(SRV, 'FormBundleRules', { FormBundleID: st.bundleId, FormData: '[]', AccountID: CFG.acct, RevenueType: 'UP01', FormBundleTypeID: 'U001', FormProcess: 'TAX_RETURN', RuleID: '21', PeriodID: st.period || '' }, true);
    let fd = []; try { fd = JSON.parse((r.j.d || {}).FormData || '[]'); } catch (e) { /* */ }
    M.ZU001_EMPModel = fd.filter((x) => x.FormId === 'ZU001_EMP').map((x) => Object.fromEntries((x.Data || []).map((d) => [d.FieldName, d.FieldValue])));
    $('<h2>نموذج الاحتساب الشهري لضريبة المرتبات</h2><div class="sapMITB"><div role="tab" class="sapMITBFilter" id="__filter0">' + (SITEM ? 'بيانات نموذج الاحتساب' : 'بيانات النموذج') + '</div><div role="tab" class="sapMITBFilter" id="__filter1">' + (SITEM ? 'بيانات الرواتب' : 'بيانات العاملين') + '</div><div role="tab" class="sapMITBFilter" id="__filter2">المرفقات</div></div><div id="tabc"></div>'
      + (SITEM && !/^paysite_(nodisb|tab)/.test(CFG.mode) ? '<label class="sapMLabel" for="__xmlview2--idDisb">نوع الصرفية</label><div class="sapMSlt" id="__xmlview2--idDisb"></div>' : '') + (/^paysite_tab/.test(CFG.mode) ? '' : btn('__xmlview2--idFormValidate', 'التحقق')) + (SITEM ? btn('__xmlview2--idFormCalc', 'احتساب') : '') + (CFG.mode === 'paysite_nosave' ? '' : btn('__xmlview2--idFormSave', 'حفظ المسودة')) + btn('__xmlview2--idFormSubmit', 'تقديم') + (/^paysite_tabps/.test(CFG.mode) ? '<button type="button" id="__xmlview2--idFormErrorCount" class="sapMBtn"' + (/_slowcalc/.test(CFG.mode) ? ' style="display:none"' : '') + '><span class="sapMBtnReject">0</span></button>' : '') + '<a class="sapMLnk" href="/sap/bc/ui5_ui5/sap/ZMCF_PAYROLL/U001_template.xlsx">تنزيل القالب</a>');
    document.getElementById('__filter0').onclick = () => { ev('tab_main'); document.getElementById('tabc').innerHTML = (/^paysite_tab/.test(CFG.mode) ? (CFG.mode === 'paysite_tab2' ? '<span>نوع الصرفية</span>' : '<label class="sapMLabel" for="__xmlview2--idDisb-hiddenSelect">نوع الصرفية</label>') + '<div class="sapMSlt" id="__xmlview2--idDisb"></div>' : '') + '<label class="sapMLabel">عدد العاملين</label><label class="sapMLabel">إجمالي الأجور</label>'; };
    document.getElementById('__filter2').onclick = () => ev('att_click');
    document.getElementById('__filter1').onclick = () => {
      document.getElementById('tabc').innerHTML = '<table class="sapMListTbl" id="_ZU001_EMP_table"><thead><tr>' + COLS.map(([h]) => '<th>' + h + '</th>').join('') + '</tr></thead><tbody></tbody></table>' + btn('empUp', 'تحميل');
      document.getElementById('empUp').onclick = () => { dlg('<div class="sapMDialog" role="dialog"><header class="sapMTitle">تحديد ملف</header><input type="file" name="fu" accept=".csv">' + btn('fuOk', 'تحميل') + btn('fuCancel', 'إلغاء') + '</div>');
        document.getElementById('fuCancel').onclick = closeDlg;
        document.getElementById('fuOk').onclick = () => { const f = document.querySelector('#dlg input[type=file]').files[0]; if (!f) return; const rd = new FileReader(); rd.onload = () => { const L = String(rd.result).replace(/^\ufeff/, '').split(/\r?\n/).filter(Boolean); const one = /^EI005,/.test(L[0]); const H = (one ? L[0] : L[1]).split(','); if (one) ev('pay_hdr', H.length + ':' + H[0] + ':' + H[H.length - 1] + ':' + (/\r\n$/.test(String(rd.result)) ? 'crlf' : 'x'));
          const rows = L.slice(one ? 1 : 2).map((ln) => { const v = ln.split(','); return Object.fromEntries(H.map((h, i) => [h, (v[i] || '').replace(/^"|"$/g, '')])); }); M.ZU001_EMPModel.push(...(CFG.mode === 'payshort' ? rows.slice(1) : rows)); ev('pay_upload', rows.length); closeDlg(); }; rd.readAsText(f); }; }; };
    const payFd = () => JSON.stringify((M.ZU001_EMPModel || []).map((o, i) => ({ FormNo: '1', FormId: 'ZU001_EMP', FieldIndex: String(i + 1), TableForm: '', Data: Object.entries(o).map(([k, v]) => ({ FieldName: k, FieldValue: v })) })));
    if (/^paysite_tab/.test(CFG.mode)) Object.defineProperty(st, 'fd', { get: payFd, set() {}, configurable: true });   // (V4.972) من غير «التحقق»: الحفظ بياخد الصفوف الحالية
    else document.getElementById('__xmlview2--idFormValidate').onclick = async () => { const fd2 = payFd();
      st.last = await post(SRV, 'FormBundleRules', { FormBundleID: st.bundleId, FormData: fd2, AccountID: CFG.acct, RevenueType: 'UP01', FormBundleTypeID: 'U001', FormProcess: 'TAX_RETURN', RuleID: '01', PeriodID: st.period }, true); st.fd = fd2; ev('pay_validate'); };
    if (SITEM) document.getElementById('__xmlview2--idFormCalc').onclick = async () => { ev('calc_click'); if (!/^paysite_tab/.test(CFG.mode)) return;   // (V4.972) الموقع بيحسب (RuleID 01) ثم رسالة
      if (CFG.mode === 'paysite_tabdgr') { dlg('<div class="sapMDialog" role="dialog"><span>سيتم احتساب وتقديم النموذج</span>' + btn('okC', 'موافق') + '</div>'); document.getElementById('okC').onclick = () => { ev('submit_click'); closeDlg(); }; return; }
      if (CFG.mode === 'paysite_taberr') { dlg('<div class="sapMDialog" role="dialog"><span>خطأ: يجب إدخال الحالة التأمينية</span>' + btn('okC', 'إغلاق') + '</div>'); document.getElementById('okC').onclick = closeDlg; return; }
      const cq = await post(SRV, 'FormBundleRules', { FormBundleID: st.bundleId, FormData: payFd(), AccountID: CFG.acct, RevenueType: 'UP01', FormBundleTypeID: 'U001', FormProcess: 'TAX_RETURN', RuleID: CFG.mode === 'paysite_tabrid' ? '55' : '01', PeriodID: st.period }, true); if (/_slowcalc/.test(CFG.mode)) await new Promise((r) => setTimeout(r, 350)); st.calc = 1; try { st.main = JSON.parse(cq.j.d.FormData).filter((x) => x.FORMID === 'U001'); } catch (e) { /* */ }
      { const c = document.getElementById('__xmlview2--idFormErrorCount'); if (c) { let n = 0; try { n = JSON.parse(((cq && cq.j && cq.j.d) || (cq && cq.d) || cq).MessageData).length; } catch (e) { /* */ } c.style.display = ''; c.firstChild.textContent = String(CFG.shown === undefined ? n : CFG.shown);
        if (CFG.allMsgs) { let k = 100; const L = () => CFG.allMsgs.slice(0, k); window.__msgCtl = { getBinding: () => ({ getLength: () => L().length, getContexts: (a, b) => L().slice(a, a + b).map((o) => ({ getObject: () => o })) }) };   // (مراجعة 2) القايمة بتتحمّل 100 بـ100
          c.onclick = () => { ev('msgs_open'); const draw = () => { dlg('<div class="sapMDialog" role="dialog"><ul class="sapMList" id="msgList">' + '<li>رسالة</li></ul>' + (k < CFG.allMsgs.length ? '<div class="sapMGrowingListTrigger" id="more">المزيد</div>' : '') + btn('okM', 'إغلاق') + '</div>'); const m = document.getElementById('more'); if (m) m.onclick = () => { if (CFG.msgStuck && k >= CFG.msgStuck) return; k += 100; draw(); }; document.getElementById('okM').onclick = closeDlg; }; draw(); }; } } }   // (904) الرقم على زرار الرسايل
      dlg('<div class="sapMDialog" role="dialog"><span>تم الاحتساب بنجاح</span>' + btn('okC', 'موافق') + '</div>'); document.getElementById('okC').onclick = closeDlg; };   // (967) شريط الموقع الحقيقي: «احتساب» · «حفظ المسودة» · «تقديم»
    if (CFG.mode !== 'paysite_nosave') document.getElementById('__xmlview2--idFormSave').onclick = () => { if (/^paysite_tab/.test(CFG.mode) && !st.calc) { ev('save_nocalc'); return; } dlg('<div class="sapMDialog" role="dialog"><header class="sapMTitle">تأكيد</header><span>هل تريد حفظ النموذج كمسودة؟</span>' + btn('cfY', 'نعم') + btn('cfN', 'لا') + '</div>'); document.getElementById('cfN').onclick = closeDlg;
      document.getElementById('cfY').onclick = async () => { closeDlg(); ev('pay_save'); const d = { FormBundleID: st.bundleId, FormData: st.fd || '[]', AccountID: CFG.acct, RevenueType: 'UP01', FormBundleTypeID: 'U001', FormProcess: 'TAX_RETURN', PeriodID: st.period, ...(/^paysite_tab/.test(CFG.mode) ? { ContractObject: '000123', TaxOfficer: '' } : {}), StatusID: CFG.mode === 'payinject' || CFG.mode === 'paysite_tabsub' || CFG.mode === 'paysite_inject' ? 'SUBMITTED' : 'DRAFT' };
        if (CFG.mode === 'paysubfi') { await fetch(SRV + "SubmitFormBundle?FormBundleID=''", { method: 'POST' }).catch(() => {}); }
        const r2 = st.bundleId ? await post(SRV, "Accounts('" + CFG.acct + "')/FormBundles('" + st.bundleId + "')", d, true, 'MERGE') : await post(SRV, "Accounts('" + CFG.acct + "')/FormBundles", d, false);
        if (r2.st < 300) { st.bundleId = (r2.j.d && r2.j.d.FormBundleID) || st.bundleId; dlg('<div class="sapMDialog" role="dialog"><span>النموذج: تم حفظ المسودة بنجاح</span>' + btn('okS', 'موافق') + '</div>'); document.getElementById('okS').onclick = closeDlg; } }; };
    document.getElementById('__xmlview2--idFormSubmit').onclick = () => { ev('submit_click'); const pm = /^paysite_tabps_(\w+)/.exec(CFG.mode); if (!pm) return;   // (904) تدفق التقديم الوهمي — الحقيقي لسه مش متسجّل
      const subFd = () => { const F = [...(pm[1] === 'nomain' ? [] : st.main || []), ...JSON.parse(payFd())], S = (r, k, v) => { for (const c of r.DATA || r.Data || []) if ((c.FIELDNAME || c.FieldName) === k) { if ('FIELDVALUE' in c) c.FIELDVALUE = v; else c.FieldValue = v; } };   // (مراجعة 2) الجسم = خانات النموذج بعد «احتساب» + الصفوف — والأوضاع mut* بتغيّره من غير ما الشاشة تتغيّر
        const E = F.filter((r) => r.FormId === 'ZU001_EMP'); if (pm[1] === 'mutfig') S(F[0], 'A_EMP_TAXES_DUE', '99999.00'); if (pm[1] === 'mutrin') S(F[0], 'A_004_TAX_REGNUM', '111222333'); if (pm[1] === 'mutread') S(F[0], 'A_TOT_PAID_SALARY', '7,3x0'); if (pm[1] === 'mutless') F.pop(); if (pm[1] === 'muttab') F.push({ FormNo: '1', FormId: 'ZU001_BANK', FieldIndex: '1', TableForm: '', Data: [{ FieldName: 'X1', FieldValue: '5' }] }); if (pm[1] === 'mutcol') E[1].Data.push({ FieldName: 'NAD640', FieldValue: '77.00' }, { FieldName: 'ZZ_NEW', FieldValue: '1' }); if (pm[1] === 'mutrow') { S(E[0], 'DTE160', '3450'); S(E[1], 'DTE160', '3900'); } return JSON.stringify(F); };
      const rules = async (proc) => { const q = await post(SRV, 'FormBundleRules', { FormBundleID: st.bundleId, FormData: payFd(), AccountID: CFG.acct, RevenueType: 'UP01', FormBundleTypeID: 'U001', FormProcess: proc, PeriodID: st.period, RuleID: '01' }, true).catch(() => ({ st: 0 })); ev('sub_rules', proc + q.st); };
      const go = async (x) => { if (pm[1] === 'lateq') await new Promise((r) => setTimeout(r, 2500)); const d = { FormBundleID: st.bundleId, FormData: subFd(), AccountID: CFG.acct, RevenueType: 'UP01', FormBundleTypeID: 'U001', FormProcess: 'TAX_RETURN', PeriodID: st.period, StatusID: 'SUBMITTED', ...x }; const q = await post(SRV, "Accounts('" + CFG.acct + "')/FormBundles('" + st.bundleId + "')", d, true, 'PUT').catch(() => ({ st: 0 })); ev('sub_http', q.st); if (pm[1] === 'errdlg') return wdlg('حدث خطأ أثناء معالجة النموذج', 'خطأ', ''); ev('sub_step2'); const t2 = [...document.querySelectorAll('[role="tab"], .sapMITBItem, .sapMITBFilter')].find((e) => /بيانات نموذج الاحتساب/.test(e.innerText)); if (t2) t2.click(); };   // المالك: بعد النجاح بيرجع لخطوة «بيانات نموذج الاحتساب»
      if (pm[1] === 'nodlg' || /^slowcalc/.test(pm[1]) || pm[1] === 'lateq' || /^(mut|nomain)/.test(pm[1])) return go(); if (pm[1] === 'silent') return;
      if (/^rules/.test(pm[1])) { rules(pm[1] === 'rulesx' ? 'SUBMIT' : 'TAX_RETURN').then(() => dlg('<div class="sapMDialog" role="dialog"><header><h1 class="sapMTitle">تم</h1></header><section>تم تقديم النموذج بنجاح</section>' + btn('okZ', 'موافق') + '</div>')); return; }   // الموقع بيقدّم/بيحسب من FormBundleRules
      const wdlg = (T, ti = 'تنبيه', no = 'إلغاء') => dlg('<div class="sapMDialog" role="dialog"><header><h1 class="sapMTitle">' + ti + '</h1></header><section>' + T + '</section><footer>' + btn('sbY', 'موافق') + (no ? btn('sbN', no) : '') + '</footer></div>');   // (904) النافذة المعروفة (صورة المالك 28/12)
      if (pm[1] === 'latedlg') { setTimeout(() => { wdlg('توجد رسائل تحذير/معلومات. هل لا تزال تريد تقديم النموذج؟'); document.getElementById('sbY').onclick = () => { closeDlg(); ev('sub_yes'); go(); }; }, 2500); return; }
      if (pm[1] === 'recalc') { if (M.ZU001_EMPModel[0]) M.ZU001_EMPModel[0].DTE160 = '3450'; if (M.ZU001_EMPModel[1]) M.ZU001_EMPModel[1].DTE160 = '3900'; }   // الصفوف اتغيّرت بعد الضغطة بنفس الإجمالي
      if (pm[1] === 'ask') dlg('<div class="sapMDialog" role="dialog"><h1 class="sapMTitle">تأكيد</h1><section>برجاء تأكيد طلب التقديم</section>' + btn('sbY', 'نعم') + btn('sbN', 'لا') + '</div>'); else wdlg(pm[1] === 'sign' ? 'أدخل رمز التوقيع الإلكتروني لتقديم النموذج' : 'توجد رسائل تحذير/معلومات. هل لا تزال تريد تقديم النموذج؟' + (pm[1] === 'more' ? ' سيتم سداد المستحق تلقائياً' : ''), pm[1] === 'title' ? 'تأكيد السداد' : 'تنبيه', pm[1] === 'onebtn' ? '' : 'إلغاء');
      document.getElementById('sbY').onclick = async () => { closeDlg(); ev('sub_yes'); if (pm[1] === 'after') return wdlg('أدخل الرمز المرسل إلى هاتفك'); if (pm[1] === 'again') return wdlg('توجد رسائل تحذير/معلومات. هل لا تزال تريد تقديم النموذج؟'); if (pm[1] === 'period') return go({ PeriodID: '1026' }); if (pm[1] === 'noreq') { ev('sub_step2'); return; } await go(); if (pm[1] === 'twice') await go(); }; };
  }
  async function forms() {
    const r = await batch(SRV, ["Accounts('" + CFG.acct + "')/FormBundles?$skip=0&$top=20&$filter=FormBundleTypeID%20eq%20'PYM1'"]).catch(() => []); const L = (r[0] && r[0].d && r[0].d.results) || [];
    if (CFG.payCsv && !st.formsTile) return home();   // (903) زي الحقيقي: الـhash لوحده بيسيب الرئيسية
    $('<h2>النماذج</h2><table class="sapMListTbl"><thead><tr><th>رقم النموذج</th><th>النوع</th><th>الفترة</th><th>الحالة</th></tr></thead><tbody>' + L.map((f) => '<tr class="sapMLIB"><td>' + f.FormBundleID + '</td><td>' + f.FormBundleTypeID + '</td><td>' + f.PeriodID + '</td><td>' + f.StatusText + '</td></tr>').join('') + '</tbody></table>');
    [].forEach.call(document.querySelectorAll('tr.sapMLIB'), (tr, i) => { tr.onclick = () => { const f = L[i]; if (f.StatusID === 'DRAFT') return; if (CFG.payCsv && f.FormBundleTypeID === 'U001') { st.openId = f.FormBundleID; location.hash = '#/Form/U001'; return; }   // (903) زي الموقع: الرقم في الذاكرة مش في الـhash
      location.hash = '#/Form/' + f.FormBundleTypeID + '/' + f.FormBundleID; }; });   // (979)
  }
  async function filedForm() { const [, , t, id] = location.hash.split('/'); await batch(SRV, ["GetFormData?FormNo='" + id + "'&FormID='" + t + "_X'&FormBundleID=''&TableForm='MAIN'"]).catch(() => []); $('<h2>إقرار مقدَّم</h2><label>الضريبة</label><input id="__xmlview5--A_TOT_TAX-inner" value="1,250.50"><input id="__xmlview5--A_002_NAME-inner" value="99999">'); }
  // (903) U001 مقدَّم للعرض: «بيانات الرواتب» + شريط الجدول («حذف» · «تحميل» · «استخراج») + شريط النموذج — أي زرار غير «استخراج» بيتسجّل
  async function filedU001() { const id = st.openId, C = CFG.payCsv, f = C[id] || {}, B = (i, t, x = '') => '<button type="button" id="' + i + '" class="sapMBtn" ' + x + '><bdi>' + t + '</bdi></button>'; if (!f.noreq) await batch(SRV, ["GetFormData?FormBundleID='" + (f.wrong || id) + "'&FormID='U001'&FormNo='1'&TableForm=''"]).catch(() => []);
    $('<h2>نموذج الاحتساب الشهري لضريبة المرتبات</h2><div role="tab" id="tb1">بيانات نموذج الاحتساب</div><div role="tab" id="tb2">بيانات الرواتب</div><div id="pn"></div>' + B('exOut', 'استخراج الكل') + B('subm', 'تقديم', f.edit ? '' : 'disabled') + B('calc2', 'احتساب', 'disabled'));
    document.getElementById('tb2').onclick = () => { document.getElementById('pn').innerHTML = '<div class="sapMTB" style="display:none">' + B('exH', 'استخراج') + '</div><div class="sapMTB sapMListHdrTBar">' + B('dl', 'حذف') + B('up', 'تحميل') + (f.nobtn ? B('exX', 'استخراج التقرير') : B('ex', 'استخراج')) + '</div><table class="sapMListTbl"><tr class="sapMLIB"><td>1</td></tr></table>'; for (const i of ['exH', 'dl', 'up', 'exX']) { const e = document.getElementById(i); if (e) e.onclick = () => ev('bad_click', i); }
      const x = document.getElementById('ex'); if (x) x.onclick = () => { ev('extract', id); if (f.nofile) return; const b = new Blob([f.csv], { type: 'text/csv' }), a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = 'data.csv'; document.body.appendChild(a); a.click(); }; };
    for (const i of ['exOut', 'subm', 'calc2']) document.getElementById(i).onclick = () => ev('bad_click', i); }
  if (!document.getElementById('dlg')) { const d0 = document.createElement('div'); d0.id = 'dlg'; document.body.appendChild(d0); }
  const route = () => (/^#\/forms/.test(location.hash) ? forms() : /^#\/Form\/PYM1\/\d+/.test(location.hash) ? filedForm() : CFG.payCsv && st.openId && /^#\/Form\/U001$/.test(location.hash) ? filedU001() : CFG.form && /^#\/Form\/U001/.test(location.hash) ? form() : CFG.form && /^#\/filing_obligations/.test(location.hash) && st.tile ? obligations() : home());
  window.addEventListener('hashchange', route); route();
}

// ── حساب «التحقق» على السيرفر (شكل الرد بمفاتيح كابيتال) ──
const num = (v) => Number(String(v == null ? '' : v).replace(/,/g, '')) || 0;
const r2 = (x) => (Math.round(x * 100) / 100).toFixed(2);
function validate(fdTxt, mode, period, vs, rid) {
  let items = []; try { items = JSON.parse(fdTxt || '[]'); } catch { /* */ }
  const lines = (id) => items.filter((x) => x.FormId === id).map((x) => { const o = {}; (x.Data || []).forEach((d) => { o[d.FieldName] = d.FieldValue; }); return o; });
  const S1 = lines('ZVTF1_SALES'), P1 = lines('ZVTF1_PURCHASES');
  const grp = (L, stK, docK, commK) => { const g = {}; for (const l of L) { const rate = Math.round(num(l.TAX_CAT) * 10000) / 100, k = String(rate); const o = g[k] || (g[k] = { rate, goods: 0, serv: 0, tax: 0, add: 0, ded: 0 });
    const dt = String(l[docK]), stt = String(l[stK]), net = num(l.NET_AMM), tx = num(l.TAX_VAL);
    if (dt === '2') { o.add += net; o.tax += tx; } else if (dt === '3') { o.ded += net; o.tax -= tx; } else { if ((commK ? String(l[commK]) : stt) === '4') o.serv += net; else o.goods += net; o.tax += tx; } } return Object.values(g); };
  // (نفس معادلة «📋 نموذج الإقرار» 908: إجمالي القيمة = السلع + الخدمات + المدين − الدائن · الضريبة: الدائن بيتطرح) — افتراض الموقع الوهمي، والحقيقي بيتأكد في أول تشغيل
  const sal = grp(S1, 'STAT_TYPE_S', 'DOC_TYP_S', null), pur = grp(P1, 'STAT_TYPE_P', 'DOC_TYP_P', 'COMM_TYPE_P');
  const out = [];
  const main = { A_001_RET_TYPE: '', A_300_TOT_SAL_TAX: r2(sal.reduce((s, o) => s + o.tax, 0)), A_310_TOT_PUR_TAX: r2(pur.reduce((s, o) => s + o.tax, 0)), A_401_SIGN_NAME: S.signer, A_402_ID_TYPE: '', A_405_PERIOD: period };
  main.A_320_NET_TAX = r2(num(main.A_300_TOT_SAL_TAX) - num(main.A_310_TOT_PUR_TAX));
  out.push({ FORMNO: '1', FORMID: 'VTF3', FIELDINDEX: '1', TABLEFORM: '', DATA: Object.entries(main).map(([k, v]) => ({ FIELDNAME: k, FIELDVALUE: v })) });
  sal.forEach((o, i) => out.push({ FORMNO: '1', FORMID: 'VTF3', FIELDINDEX: String(i + 1), TABLEFORM: 'VTF3T_FORM10_SALES', DATA: [['A_018_SAL_TAXRAT', r2(o.rate)], ['A_020_SAL_GOODS', r2(o.goods)], ['A_022_SAL_SERV', r2(o.serv)], ['A_024_SAL_TOTVAL', r2(o.goods + o.serv + o.add - o.ded)], ['A_026_SAL_PTAX', r2(o.tax)], ['A_228_SAL_ADJ_ADD', r2(o.add)], ['A_229_SAL_ADJ_DED', r2(o.ded)]].map(([k, v]) => ({ FIELDNAME: k, FIELDVALUE: v })) }));
  pur.forEach((o, i) => out.push({ FORMNO: '1', FORMID: 'VTF3', FIELDINDEX: String(i + 1), TABLEFORM: 'VTF3T_FORM10_INPUT', DATA: [['A_118_PUR_TAXRAT', r2(o.rate)], ['A_120_PUR_GOODS', r2(o.goods)], ['A_122_PUR_SERV', r2(o.serv)], ['A_124_PUR_TOTVAL', r2(o.goods + o.serv + o.add - o.ded)], ['A_126_PUR_PTAX', r2(o.tax)]].map(([k, v]) => ({ FIELDNAME: k, FIELDVALUE: v })) }));
  // سطور المبيعات بترجع برضه في FormData (فيها أسماء العملاء — السكربت لازم يتجاهلها)
  S1.forEach((l, i) => out.push({ FORMNO: '1', FORMID: 'ZVTF1_SALES', FIELDINDEX: String(i + 1), TABLEFORM: '', DATA: Object.entries(l).map(([k, v]) => ({ FIELDNAME: k, FIELDVALUE: v })) }));
  const v3 = lines('VTF3')[0] || {}; for (const k of Object.keys(v3)) if (/SIG|TAXP_AME2/.test(k)) main[k] = v3[k];
  out[0].DATA = Object.entries(main).map(([k, v]) => ({ FIELDNAME: k, FIELDVALUE: v }));
  const msgs = [
    ...[['A_148_SIG_REP', 'برجاء أدخال الصفه'], ['A_150_SIG_NAM', 'برجاء أدخال الاسم'], ['A_152_SIG_TYPE', 'برجاء أدخال نوع الهويه'], ['A_162_SIG', 'برجاء التوقيع'], ['A_258_TAXP_AME2', 'اختيار نوع الإقرار']].filter((x) => mode === 'sig' && !v3[x[0]]).map((x) => ({ MESSAGETEXT: x[1], FIELDNAME: x[0], MESSAGETYPE: 'E', FORMID: 'VTF3', FORMNO: '0001', LINE_NO: '0 ' })),
    { MESSAGETEXT: 'يجب إدخال صفة الموقّع', FIELDNAME: 'A_400_SIGN_CAP', MESSAGETYPE: 'E', FORMID: 'VTF3', FORMNO: '1', LINE_NO: '0' },
    { MESSAGETEXT: 'يجب اختيار نوع الإقرار (أصلي / معدل)', FIELDNAME: 'A_001_RET_TYPE', MESSAGETYPE: 'E', FORMID: 'VTF3', FORMNO: '1', LINE_NO: '0' },
    { MESSAGETEXT: 'نوع الهوية مطلوب', FIELDNAME: 'A_402_ID_TYPE', MESSAGETYPE: 'E', FORMID: 'VTF3', FORMNO: '1', LINE_NO: '0' },
  ];
  if (S1.length >= 2) msgs.push({ MESSAGETEXT: 'رقم التسجيل الضريبي ' + S1[0].CUST_REG_NO + ' للعميل ' + S1[0].CUST_NAME + ' غير مسجل', FIELDNAME: 'CUST_REG_NO', MESSAGETYPE: 'E', FORMID: 'ZVTF1_SALES', FORMNO: '1', LINE_NO: '1' });
  if (mode === 'errdlg') msgs.push({ MESSAGETEXT: 'يوجد أخطاء في ملف المشتريات', FIELDNAME: 'ERROR_PURCHASES', MESSAGETYPE: 'E', FORMID: 'ZVTF1_PURCHASES', FORMNO: '0001', LINE_NO: '0' });   // (942) ⇒ نافذة أخطاء الشيت
  if (vs) { msgs.splice(0, msgs.length, ...(vs.msgs || [])); Object.assign(main, { A_004_TAX_REGNUM: S.rin, ...(vs.siteMain || {}) }); out[0].DATA = Object.entries(main).map(([k, v]) => ({ FIELDNAME: k, FIELDVALUE: v })); }   // (904)
  if (/^vatsub_real/.test(mode)) { const t = out.filter((x) => /^VTF3T_/.test(x.TABLEFORM)); t.forEach((x) => { x.TABLEFORM = ''; x.DATA = x.DATA.map((d) => ({ FIELDNAME: d.FIELDNAME.replace(/^A_120_PUR/, 'A_034_INP').replace(/^A_126_PUR/, 'A_040_INP'), FIELDVALUE: d.FIELDVALUE })); }); out[0].DATA.unshift({ FIELDNAME: 'A_001_BAS_REG', FIELDVALUE: '290033111' }); out.push(...t.map((x, i) => ({ ...x, FIELDINDEX: '9', DATA: x.DATA.map((d) => (/_TAXRAT$/.test(d.FIELDNAME) ? { ...d, FIELDVALUE: 'إجمالي' } : d)).concat(i ? [] : [{ FIELDNAME: 'A_001_BAS_REG', FIELDVALUE: '290-033-111' }]) })));   /* (V4.998) مهمة 207: آخر تكرار للخانة نص */ out[0].DATA = out[0].DATA.filter((d) => d.FIELDNAME !== 'A_004_TAX_REGNUM'); }   // صف إجمالي مكرر ومن غير رقم التسجيل — زي مهمة 201
  // (V4.997) زي مهمة 203: المسودة محسوبة ومحمّلة ⇒ رد «التحقق» فيه الخانات اللي اتغيّرت بس
  if (/^vatsub_delta/.test(mode) && rid === '01') out.splice(0, out.length, { FORMNO: '0001', FORMID: 'VTF3', FIELDINDEX: '01', TABLEFORM: '', DATA: [{ FIELDNAME: 'A_242_VAT_STAT', FIELDVALUE: 'X' }] });
  return mode === 'nofd' ? { FormData: '', XFormData: JSON.stringify(out), MessageData: JSON.stringify(msgs) } : { FormData: JSON.stringify(out), MessageData: JSON.stringify(msgs) };
}

// ── السيرفر ──
export const CAIRO_DAY = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });   // استلام التقديم الوهمي = النهارده
export async function startMock(opts = {}) {
  const mode = opts.mode || 'ok', period = opts.period || '1126';
  const st = { mode, atk: [], claimed: 0, cred: 0, done: null, ev: [], writes: [], violations: [], ops: [], login: 0, logoff: 0, sess: false, saved: null, bundles: [], acs: 0 };
  if (mode === 'filed' || mode === 'filedb') st.bundles.push({ FormBundleID: 'FB-SUB-1', PeriodID: period, StatusID: 'SUBMITTED', FormBundleTypeID: 'VTF1' });
  if (opts.vatFiled) for (const [id, p, s0, mo, d] of [['FB-V-11D', '1126', 'DRAFT', 12, 5], ['FB-V-10', '1026', 'CLOSED', 11, 20], ['FB-V-09A', '0926', 'CLOSED', 10, 10], ['FB-V-09B', '0926', 'CLOSED', 10, 25]]) st.bundles.push({ FormBundleID: id, PeriodID: p, StatusID: s0, FormBundleTypeID: 'VTF1', ReceiptDate: '/Date(' + Date.UTC(2026, mo - 1, d) + ')/' });   // (V4.988)
  if (['draft', 'delfail', 'deldis', 'delpage', 'nomodel'].includes(mode)) st.bundles.push({ FormBundleID: 'FB-DRAFT-77', PeriodID: period, StatusID: 'DRAFT', FormBundleTypeID: 'VTF1', __metadata: { etag: 'W/"20261201"' } });
  if (opts.vatsubmit && opts.vatsubmit.siteFiled) st.bundles.push({ FormBundleID: '600000000001', PeriodID: period, StatusID: 'OPENED', FormBundleTypeID: 'VTF1', ReceiptDate: '/Date(' + Date.parse(CAIRO_DAY()) + ')/' });
  if (opts.vatsubmit) st.bundles.push({ FormBundleID: opts.vatsubmit.siteDraft || '600000000077', PeriodID: period, StatusID: 'DRAFT', FormBundleTypeID: 'VTF1', __metadata: { etag: 'W/"20261201"' } });   // (904)
  // (942) شكل FilingObligations الحقيقي ($expand=Period): FormBundleSubmitted '' = لم يتم التقديم · 'X' = متقدّم (الفلتر الافتراضي بيخفيه) — مفيش حقل status
  const AR_M = ['', 'يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
  const oblRow = (pid, filed) => { const mm = pid.slice(0, 2), yy = '20' + pid.slice(2); return { FormBundleTypeID: 'VATS', FormBundleTypeDescription: 'الإقرار الشهري لضريبة القيمة المضافة', PeriodID: pid, RevenueType: 'VT01', RevenueTypeDescription: 'ضريبة القيمة المضافة', DueDate: yy + '/' + mm + '/30', ReceiptDate: filed ? yy + '/' + mm + '/20' : null, FormBundleSubmitted: filed ? 'X' : '', ClearingReason: '', Period: { Description: AR_M[+mm] + ' ' + yy, StartDate: yy + '/' + mm + '/01', EndDate: yy + '/' + mm + '/30' } }; };
  // (944) زي الحقيقي: نفس الفترة ليها كمان إقرار مرتبات (PYM1) فوق صف القيمة المضافة (VATS)
  const pay = { ...oblRow(period, false), FormBundleTypeID: 'PYM1', FormBundleTypeDescription: 'الإقرار الشهري لضريبة المرتبات', RevenueType: 'PY01', RevenueTypeDescription: 'ضريبة المرتبات' };
  const obl = mode === 'noperiod' ? [oblRow('0926', true), pay] : [pay, oblRow('1026', true), oblRow(period, mode === 'filed')];
  const ACS = mode === 'register' || mode === 'acsstuck' || mode === 'relaypost' || mode === 'relaybad' ? '/sap/saml2/sp/register/300' : mode === 'regblock' ? '/sap/saml2/sp/newacs/300' : '/sap/saml2/sp/acs/100';   // (931) الموقع الحقيقي: register/300
  let port = 0;
  const SITE = () => 'http://127.0.0.1:' + port, AUTH = () => 'http://localhost:' + port;
  const readBody = (req) => new Promise((ok) => { const c = []; req.on('data', (d) => c.push(d)); req.on('end', () => ok(Buffer.concat(c).toString('utf8'))); });
  const send = (res, code, body, h = {}) => { res.writeHead(code, { 'Content-Type': 'text/html; charset=utf-8', ...h }); res.end(body); };
  const json = (res, o) => send(res, 200, JSON.stringify(o), { 'Content-Type': 'application/json' });
  const loginPage = (err, client = 'fpascs') => '<!doctype html><html lang="ar" dir="rtl"><body><div id="kc-content"><h1>تسجيل الدخول — مصلحة الضرائب المصرية</h1>' + (err ? '<div class="alert-error"><span id="input-error" class="kc-feedback-text">' + err + '</span></div>' : '')
    + '<form id="kc-form-login" method="post" action="/realms/e-tax/login-actions/authenticate?session_code=sc1&execution=ex1&client_id=' + client + '&tab_id=tb1">'
    + '<label for="username">اسم المستخدم</label><input id="username" name="username" type="text" autocomplete="off"><label for="password">كلمة المرور</label><input id="password" name="password" type="password">'
    + '<input type="hidden" id="id-hidden-input" name="credentialId"><input class="btn btn-primary" name="login" id="kc-login" type="submit" value="تسجيل الدخول"></form></div></body></html>';
  const multipartResp = (parts) => { const bb = 'batchresp_' + Math.random().toString(16).slice(2, 8); let o = '';
    for (const p of parts) {
      if (p.cs) { const cb = 'changesetresp_' + Math.random().toString(16).slice(2, 8); o += '--' + bb + '\r\nContent-Type: multipart/mixed; boundary=' + cb + '\r\n\r\n'; for (const x of p.cs) o += '--' + cb + '\r\nContent-Type: application/http\r\nContent-Transfer-Encoding: binary\r\n\r\nHTTP/1.1 ' + x.code + ' OK\r\nContent-Type: application/json\r\n\r\n' + JSON.stringify(x.j) + '\r\n'; o += '--' + cb + '--\r\n'; }
      else o += '--' + bb + '\r\nContent-Type: application/http\r\nContent-Transfer-Encoding: binary\r\n\r\nHTTP/1.1 ' + p.code + ' OK\r\nContent-Type: application/json\r\n\r\n' + JSON.stringify(p.j) + '\r\n';
    }
    return { body: o + '--' + bb + '--\r\n', ct: 'multipart/mixed; boundary=' + bb }; };
  // (948) المسودة الموجودة فيها صفوف نفس الشهر (زي المهمة #25): نفس الملفين محفوظين قبل كده
  const draftFD = () => { if (!opts.vatsubmit && !st.bundles.some((x) => x.FormBundleID === 'FB-DRAFT-77')) return '[]'; const it = [];
    for (const [t, id] of [[(opts.vatsubmit && opts.vatsubmit.siteCsvS) || opts.csv_s, 'ZVTF1_SALES'], [opts.csv_p, 'ZVTF1_PURCHASES']]) { const L = String(t || '').replace(/^\ufeff/, '').split(/\r?\n/).filter(Boolean), H = L[1].split(','); L.slice(2).forEach((ln, i) => { const v = ln.split(','); it.push({ FormNo: '1', FormId: id, FieldIndex: String(i + 1), TableForm: '', Data: H.map((h, j) => ({ FieldName: h, FieldValue: v[j] || '' })) }); }); }
    return JSON.stringify(it); };
  // (948) النماذج المتقدّمة + PDF
  const PDFS = mode.startsWith('pdf') ? [['100000000001', '0926'], ['100000000002', '1026'], ['100000000003', '0826'], ...(/^pdf(mix|401|page|q)/.test(mode) ? [['100000000004', '0726'], ['100000000005', '0626'], ['100000000006', '0526']] : [])] : [];
  if (PDFS.length && mode !== 'pdfnone') { for (const [id, pid] of PDFS) st.bundles.push({ FormBundleID: id, PeriodID: pid, StatusID: 'SUBMITTED', StatusText: 'مقدم', FormBundleTypeID: 'VTF1', ReceiptDate: '/Date(1795996800000)/', AccountID: S.acct }); st.bundles.push({ FormBundleID: '100000000009', PeriodID: '1126', StatusID: 'Draft', FormBundleTypeID: 'VTF1', AccountID: S.acct }); if (mode === 'pdfmix') st.bundles.push({ FormBundleID: '100000000008', PeriodID: 'Q326', StatusID: 'OPENED', FormBundleTypeID: 'VTF1', AccountID: S.acct }); }
  st.filed = null; st.pdfs = {}; st.pdfGet = [];
  // (964) منظومة المرتبات: التزامات U001 (1026/1126/1226 مفتوحة · payfiled ⇒ 1126 متقدّمة) + المسودات/النماذج + «التحقق» بيجمع الأعمدة
  const payOblRow = (pid, filed) => { const mm = pid.slice(0, 2), yy = '20' + pid.slice(2); return { FormBundleTypeID: 'U001', FormBundleTypeDescription: 'نموذج الاحتساب الشهري لضريبة المرتبات', PeriodID: pid, RevenueType: 'UP01', RevenueTypeDescription: 'احتساب ضريبة المرتبات', DueDate: '/Date(' + Date.UTC(+yy + (mm === '12' ? 1 : 0), mm === '12' ? 0 : +mm, 15) + ')/', ReceiptDate: null, FormBundleSubmitted: filed ? 'X' : '', ClearingReason: '', AccountID: S.acct, Period: { Description: AR_M[+mm] + ' ' + yy, StartDate: yy + '/' + mm + '/01', EndDate: yy + '/' + mm + '/28' } }; };
  const payObl = [payOblRow('1026', false), payOblRow(period, mode === 'payfiled'), payOblRow('1226', false)];
  st.payBundles = mode === 'payfiled' ? [{ FormBundleID: '700000000001', FormBundleTypeID: 'U001', PeriodID: period, StatusID: 'SUBMITTED', StatusText: 'تم التقديم' }] : mode === 'paydraft2' ? [{ FormBundleID: '700000000009', FormBundleTypeID: 'U001', PeriodID: period, StatusID: 'DRAFT', StatusText: 'مسودة' }] : opts.paysubmit ? [{ FormBundleID: opts.paysubmit.siteDraft || '700000000009', FormBundleTypeID: 'U001', PeriodID: period, StatusID: 'DRAFT', StatusText: 'مسودة' }] : [];
  if (opts.paysubmit && opts.paysubmit.siteFiled) st.payBundles.push({ FormBundleID: '700000000001', FormBundleTypeID: 'U001', PeriodID: period, StatusID: 'SUBMITTED', StatusText: 'تم التقديم', ReceiptDate: '/Date(' + Date.parse(CAIRO_DAY()) + ')/' });
  const payDraftFD = () => (opts.paysubmit ? JSON.stringify((opts.paysubmit.siteEmps || opts.paysubmit.pay.emps).map((e, i) => ({ FormNo: '1', FormId: 'ZU001_EMP', FieldIndex: String(i + 1), TableForm: '', Data: [['EI025', e.nid], ['EI015', e.name], ['DTE160', String(e.basic)], ['END705', '10'], ...Object.entries(e.x || {})].map(([k, v]) => ({ FieldName: k, FieldValue: v })) }))) : mode === 'paydraft2' ? JSON.stringify([{ FormNo: '1', FormId: 'ZU001_EMP', FieldIndex: '1', TableForm: '', Data: [{ FieldName: 'NATIONAL_ID', FieldValue: ('290' + '01011234567') }, { FieldName: 'GROSS_SAL', FieldValue: '999' }, { FieldName: 'TAX_AMT', FieldValue: '9' }] }]) : '[]');
  function payValidate(fdTxt) { let it = []; try { it = JSON.parse(fdTxt || '[]'); } catch { /* */ } const rows = it.filter((x) => x.FormId === 'ZU001_EMP').map((x) => Object.fromEntries((x.Data || []).map((dd) => [dd.FieldName, dd.FieldValue])));
    const sum = (k) => (Math.round(rows.reduce((a, r) => a + num(r[k]), 0) * 100) / 100).toFixed(2);
    const main = { A_010_EMP_CNT: String(rows.length), A_020_TOT_GROSS: sum('GROSS_SAL'), A_030_TOT_SI: sum('SOC_INS'), A_040_TOT_TAX: sum('TAX_AMT'), A_090_SIGN_NAME: S.signer };
    if (opts.paysubmit) Object.assign(main, { A_EMP_TOT: String(rows.length), A_TOT_PAID_SALARY: sum('DTE160'), A_EMP_TAXES_DUE: sum('END705'), A_EMP_SOC_INS: '0.00', A_004_TAX_REGNUM: opts.paysubmit.siteRin || S.rin });   // (904)
    const out = [{ FORMNO: '1', FORMID: 'U001', FIELDINDEX: '1', TABLEFORM: '', DATA: Object.entries(main).map(([k, v]) => ({ FIELDNAME: k, FIELDVALUE: v })) }, ...rows.map((r, i) => ({ FORMNO: '1', FORMID: 'ZU001_EMP', FIELDINDEX: String(i + 1), TABLEFORM: '', DATA: Object.entries(r).map(([k, v]) => ({ FIELDNAME: k, FIELDVALUE: v })) }))];
    const msgs = [{ MESSAGETEXT: 'بيانات الموقّع مطلوبة', FIELDNAME: 'A_090_SIGN_NAME', MESSAGETYPE: 'W', FORMID: 'U001', FORMNO: '1', LINE_NO: '0' }, ...rows.filter((r) => !/^\d{14}$/.test(String(r.NATIONAL_ID || ''))).map((r, i) => ({ MESSAGETEXT: 'الرقم القومي للموظف ' + r.EMP_NAME + ' غير صحيح', FIELDNAME: 'NATIONAL_ID', MESSAGETYPE: 'E', FORMID: 'ZU001_EMP', FORMNO: '1', LINE_NO: String(i + 1) }))];
    const PM0 = opts.paysubmit && (opts.paysubmit.msgs || rows.map((x, i) => ({ MESSAGETEXT: 'برجاء العلم بأنه يستوجب إبلاغ الهيئة القومية للتأمين الاجتماعي للمسلسل: ' + (i + 1), FIELDNAME: 'EI140', MESSAGETYPE: 'W', FORMID: 'ZU001_EMP', FORMNO: '1', LINE_NO: String(i + 1) })));   // (904)
    return { FormData: JSON.stringify(out), MessageData: opts.paysubmit && opts.paysubmit.rawMsgs !== undefined ? opts.paysubmit.rawMsgs : JSON.stringify(PM0 || msgs) }; }
  function op(o, pay) {
    const path = o.url.split('?')[0], ent = path.split('/').pop().replace(/\(.*\)$/, ''), ov = (Object.entries(o.headers || {}).find(([k]) => k.toLowerCase() === 'x-http-method') || [])[1];
    const m = (ov || o.method).toUpperCase(); let b = {}; try { b = o.body ? JSON.parse(o.body) : {}; } catch { /* */ } const d = b.d || {};
    st.ops.push(m + ' ' + ent + (d.RuleID ? ' ' + d.RuleID : '') + (d.StatusID ? ' ' + d.StatusID : ''));
    if (m !== 'GET') { st.writes.push({ m, ent, rid: d.RuleID, st: d.StatusID, id: d.FormBundleID, key: (/\('([^']*)'\)$/.exec(path) || [])[1] || '', ifm: (Object.entries(o.headers || {}).find(([k]) => k.toLowerCase() === 'if-match') || [])[1] || '', path: path.replace(/\('[^']*'\)/g, "(':k')"), batch: !!o.inBatch });
      if (ent === 'FormBundles' && String(d.StatusID).toUpperCase() !== 'DRAFT') (st.subs = st.subs || []).push({ key: (/\('([^']*)'\)$/.exec(path) || [])[1] || '', per: d.PeriodID, form: d.FormBundleTypeID, pay: !!pay });
      if (ent === 'FormBundles' && String(d.StatusID).toUpperCase() !== 'DRAFT' && !opts.allowSubmit) st.violations.push(m + ' ' + ent + ' ' + d.StatusID);
      if (ent === 'FormBundleRules' && !['21', '01'].includes(d.RuleID)) st.violations.push('rule ' + d.RuleID);
      if (!['FormBundles', 'FormBundleRules', 'UnlockObjects'].includes(ent)) st.violations.push(m + ' ' + ent); }
    if (pay && opts.payForm && ent === 'FilingObligations') { const nf = /FormBundleSubmitted(%20|\s)eq(%20|\s)''/.test(decodeURIComponent(o.url)); const L = payObl.filter((x) => !nf || !x.FormBundleSubmitted); return { code: 200, j: { d: { results: L } } }; }
    if (ent === 'FilingObligations') { const nf = /FormBundleSubmitted(%20|\s)eq(%20|\s)''/.test(decodeURIComponent(o.url)); const L = nf ? obl.filter((x) => !x.FormBundleSubmitted) : obl;   // (942) الفلتر الافتراضي «لم يتم التقديم»
      return { code: 200, j: { d: { results: path.includes('Accounts(') ? L : L.map((x) => ({ ...x, AccountID: S.acct })) } } }; }   // (935) القايمة العليا فيها الحساب
    if (ent === '$count') return { code: 200, j: { d: 3 } };
    // (963) القراءة العميقة: الحساب · التنبيهات · حسابات التعاقد + الأرصدة · رصيد الحساب · المدفوعات (400 زي الحقيقي) · المراسلات · TRM · مؤشرات المرتبات
    const DT = (y, mth, dd) => '/Date(' + Date.UTC(y, mth - 1, dd) + ')/';
    if (m === 'GET' && ent === 'Accounts' && !path.includes('(') && opts.accts) return { code: 200, j: { d: { results: opts.accts.map((t, i) => ({ AccountID: i === opts.accts.length - 1 ? S.acct : '88000000' + i, TaxNumber: t, FullName: i === opts.accts.length - 1 ? S.company : 'شركة ' + i })).slice(0, /top=1(&|$)/.test(o.url) ? 1 : 99) } } };   // (903) أكتر من حساب: المطابق الأخير
    if (m === 'GET' && ent === 'Accounts' && !path.includes('(')) return { code: 200, j: { d: { results: [{ AccountID: S.acct, ...(opts.tin && (!opts.tinPay || pay) ? { [opts.tinCol || 'TaxNumber']: opts.tin } : {}), AccountTypeID: '2', FullName: S.company, Name1: S.company, ContractAccounts: { __deferred: { uri: 'x' } } }] } } };
    if (m === 'GET' && ent === 'AccountAlerts') return { code: 200, j: { d: { results: [{ AlertID: 'AL1', Priority: '1', PriorityText: 'عالية', Title: 'إقرار متأخر للحساب ' + S.acct, CreationDate: DT(2026, 12, 1) }, { AlertID: 'AL2', Priority: '3', PriorityText: 'منخفضة', Title: 'تحديث بيانات', CreationDate: DT(2026, 11, 2) }] } } };
    if (m === 'GET' && ent === 'ContractAccounts') return { code: 200, j: { d: { results: [{ ContractAccountID: S.ca, AccountID: S.acct, Description: 'ضريبة القيمة المضافة', ContractAccountBalance: { ContractAccountID: S.ca, CurrentBalance: '12500.40', DueBalance: '1000.00', Currency: 'EGP' } }, { ContractAccountID: S.ca + '2', AccountID: S.acct, Description: 'ضريبة المرتبات', ContractAccountBalance: { ContractAccountID: S.ca + '2', CurrentBalance: '0.00', DueBalance: '0.00', Currency: 'EGP' } }] } } };
    if (m === 'GET' && ent === 'AccountBalance') return { code: 200, j: { d: { AccountID: S.acct, CurrentBalance: '12500.40', Currency: 'EGP' } } };
    if (m === 'GET' && ent === 'Invoices') { const V = (d, amt, paid, rest, txt) => ({ InvoiceID: 'EXT0091', AccountID: S.acct, ContractAccountID: 'CAX', InvoiceDate: d, DueDate: DT(2026, 12, 31), AmountDue: amt, AmountPaid: paid, AmountRemaining: rest, Currency: 'EGP', InvoiceStatusID: '9', InvoiceDescription: txt }); return { code: 200, j: { d: { results: [V(DT(2026, 12, 20), '0.000', '0.000', '0.000', 'SAP'), V(DT(2026, 12, 10), '3183154.390000000', '0.000', '0.000', 'إقرار'), V(DT(2026, 12, 30), '-180884.910000', '-180884.910000', '0.000', 'صيانة الحساب')] } } }; }
    if (m === 'GET' && ent === 'PaymentDocuments') return { code: 400, j: { error: { code: 'X/400', message: { lang: 'en', value: 'Filter required for account ' + S.acct } } } };
    if (m === 'GET' && ent === 'Correspondences') return { code: 200, j: { d: { results: [{ CorrespondenceID: 'C9', CorrespondenceTypeID: '0001', CorrespondenceTypeDescription: 'إخطار', CreationDate: DT(2026, 12, 10) }] } } };
    if (m === 'GET' && ent === 'TRMNotificationSet') return { code: 200, j: { d: { results: [{ ID: '1', Title: 'إشعار مستندات مطلوبة', Description: 'برجاء رفع المستند', Priority: '2', Date: DT(2026, 12, 20), Time: 'PT10H00M00S' }] } } };
    if (m === 'GET' && ent === 'ZAPI_GetDeclarationsSet') return { code: 200, j: { d: { results: [] } } };
    if (m === 'GET' && ent === 'KPISet') return /Year/.test(decodeURIComponent(o.url)) ? { code: 200, j: { d: { results: [{ Year: '2026', TaxDue: '0', Payments: '0', Employees: '13', Filed: '12', NotFiled: '3' }] } } } : { code: 400, j: { error: { message: { value: 'Year required' } } } };
    if (pay && opts.payForm && m === 'GET' && ent === 'FormBundles') { const pf = /PeriodID(?:%20|\s)eq(?:%20|\s)(?:'|%27)(\d{4})/.exec(o.url); return { code: 200, j: { d: { results: st.payBundles.filter((x) => !pf || x.PeriodID === pf[1]) } } }; }
    if (pay && opts.payForm && ent === 'FormBundleRules') { const v = d.RuleID === '01' ? payValidate(d.FormData) : { FormData: payDraftFD(), MessageData: '[]' }; if (mode === 'paysite_tabps_rulesfile' && st.arm) Object.assign(st.payBundles[0], { StatusID: 'SUBMITTED', ReceiptDate: '/Date(' + Date.parse(CAIRO_DAY()) + ')/' }); return { code: 201, j: { d: { ...d, ...v } } }; }
    if (pay && opts.payForm && ent === 'FormBundles' && m !== 'GET') { const key = (/\('([^']*)'\)$/.exec(path) || [])[1]; if (key) { const x = st.payBundles.find((y) => y.FormBundleID === key); if (!x) return { code: 404, j: {} }; if (mode === 'paysite_tabps_lost') return { code: 500, j: {} }; if (mode === 'paysite_tabps_errdlg') return { code: 400, j: { error: { code: 'X/1' } } }; if (mode === 'paysite_tabps_stepdraft') return { code: 204, j: { d: { FormBundleID: key, StatusID: 'SUBMITTED' } } }; if (mode === 'paysite_tabps_hang') return { code: 204, j: {}, hang: true }; if (d.StatusID === 'SUBMITTED') x.ReceiptDate = '/Date(' + Date.parse(CAIRO_DAY()) + ')/'; x.StatusID = d.StatusID; if (d.StatusID === 'SUBMITTED' && opts.paysubmit && opts.paysubmit.after) Object.assign(x, opts.paysubmit.after); x.FormData = d.FormData; st.paySaved = { mode: 'update', id: key, st: d.StatusID }; return { code: 204, j: { d: { FormBundleID: key, StatusID: d.StatusID } } }; }
      const id = '700000000' + (st.payBundles.length + 1); st.payBundles.push({ FormBundleID: id, FormBundleTypeID: d.FormBundleTypeID, PeriodID: d.PeriodID, StatusID: d.StatusID, StatusText: 'مسودة', FormData: d.FormData }); st.paySaved = { mode: 'create', id, st: d.StatusID }; return { code: 201, j: { d: { ...d, FormBundleID: id } } }; }
    // (V4.985) إقرارات مقدَّمة حقيقية الشكل: U001 (صفوف بـ U001_DETAIL/003/X) · PY04 (النموذج الرئيسي) · شهر متقدّم مرتين (الأحدث هو المعتمد) · شهر الموقع بيرد عليه 500
    if (pay && opts.payRows && m === 'GET' && ent === 'FormBundles') { const Z = [['600000000011', 'U001', '1126', 12, 27], ['600000000012', 'U001', '1026', 11, 20], ['600000000013', 'U001', '1026', 11, 10], ['600000000014', 'U001', '0926', 10, 20], ['600000000015', 'PY04', '26Q3', 10, 28], ...(opts.payCsv && !opts.docs ? [['600000000024', 'U001', '0826', 9, 1], ['600000000025', 'U001', '0726', 8, 1], ['600000000026', 'U001', '0626', 7, 1], ['600000000027', 'U001', '0526', 6, 1], ['600000000028', 'U001', '0426', 5, 1]] : []), ...(opts.payPdf && !opts.docs ? [['600000000031', 'PY04', '26Q2', 7, 28], ['600000000032', 'PY04', '26Q1', 4, 28], ['600000000033', 'UA01', '2025', 1, 28]] : [])].map((x) => ({ FormBundleID: x[0], FormBundleTypeID: x[1], PeriodID: x[2], StatusID: 'SUBMITTED', StatusText: 'تم التقديم', ReceiptDate: DT(2026, x[3], x[4]), FormData: '' })), k = Number((/skiptoken=(\d+)/.exec(o.url) || [0, 0])[1]); if (!opts.payPage) return { code: 200, j: { d: { results: Z } } };
      if (opts.payPage === 'bad' && k) return { code: 500, j: {} }; return { code: 200, j: { d: { results: Z.slice(k, k + 2), ...(k + 2 < Z.length ? { __next: 'http://other.example/sap/opu/odata/sap/ERP_FMCA_MC_SRV/' + path + '?$skiptoken=' + (k + 2) } : {}) } } }; }
    if (pay && opts.payRows && m === 'GET' && ent === 'GetFormData') { const u = decodeURIComponent(o.url), id = (/FormBundleID='(\d+)'/.exec(u) || [])[1]; (st.fdu = st.fdu || []).push(u.split('?')[1]);
      if (/FormID='PY04'&FormNo='1'&TableForm=''/.test(u) && id === '600000000015') return { code: 200, j: { d: { FormBundleID: id, FormData: JSON.stringify([{ FormId: 'PY04', TableForm: '', Data: [{ FieldName: 'A_012_TOT_EGWORKERS', FieldValue: '2' }, { FieldName: 'A_013_TOT_FRWORKERS', FieldValue: '0' }, { FieldName: 'A_014_TOT_WAGES_PERIOD', FieldValue: '21000.00' }, { FieldName: 'A_037_TOT_WHTAX', FieldValue: '30.00' }] }]) } } };
      if (!/FormID='U001_DETAIL'&FormNo='003'&TableForm='X'/.test(u)) return { code: 400, j: {} }; if (id === '600000000014') return { code: 500, j: {} };
      const row = (n, nid, pay) => ({ FormId: 'U001_DETAIL', TableForm: 'TF', Data: Object.entries({ EI005: '1', EI010: '7', EI015: n, EI020: '01', EI025: nid, EI030: '1000000009', EI060: '01', EI070: '01', EI080: '20200225', EI090: '00000000', EI100: pay, EI115: '02', EI120: '00', EI130: '30', DTE160: pay, DTE295: pay, DAE405: '100.50', TC530: '0.00', TC535: '10.25', END705: '900.00', TC565: '0.00', CLD815: '1.00' }).map(([k, v]) => ({ FieldName: k, FieldValue: v })) });
      return { code: 200, j: { d: { FormBundleID: id, FormData: JSON.stringify([row('موظف سري أول', '290010112' + '34567', id === '600000000013' ? '1.00' : '4000.00'), row('موظف سري تاني', '291010112' + '34567', '3000.00')]) } } }; }
    if (pay && m === 'GET' && ent === 'FormBundles') return { code: 200, j: { d: { results: [{ FormBundleID: '500000000001', FormBundleTypeID: 'PYM1', PeriodID: '1026', StatusID: 'CLOSED', StatusText: 'مقدم', ReceiptDate: DT(2026, 11, 14), FormData: '' }, { FormBundleID: '500000000003', FormBundleTypeID: 'PYM1', PeriodID: '0926', StatusID: 'CLOSED', StatusText: 'مقدم', ReceiptDate: DT(2026, 10, 14), FormData: '' }, { FormBundleID: '500000000002', FormBundleTypeID: 'PYM1', PeriodID: '1126', StatusID: 'DRAFT', StatusText: 'مسودة' }] } } };
    // (942) خدمة الاشتراك + نافذة «أختر النموذج» + أخطاء الشيت
    if (ent === 'ICR_FormsSet' && m === 'GET') return { code: 200, j: { d: { results: [{ FormBundleTypeId: 'VTF1', PeriodId: '0000', RevenueType: 'VT01', DescForm: 'نموذج ١٠ ض.ق.م', FormBundleSubmitted: '' }] } } };
    if (ent === 'TINSet' && m === 'GET') return { code: 200, j: { d: { Tin: S.acct, SubscInd: '1' } } };
    if ((ent === 'ZAPI_INDICTSet' || (ent === 'ExcludedFormSet' && !opts.excluded) || ent === 'ZDIGITAL_SIGNATURESet') && m === 'GET') return { code: 200, j: { d: { results: [] } } };
    if (ent === 'ExcludedFormSet' && m === 'GET' && opts.excluded) return { code: 200, j: { d: { results: [{ FormType: opts.excluded }] } } };
    if (ent === 'GetEnable' && m === 'GET') return { code: 200, j: { d: { Enabled: opts.signOn === true } } };
    if (ent === 'ErrorMessageSet' && m === 'GET') return { code: 200, j: { d: { results: mode === 'errdlg' ? [{ FileName: 'purchases.csv', SerialNo: '1', IvInvNo: 'B-77', MsgTxt: 'المورد ' + S.sup + ' رقم تسجيل 333333333 غير صحيح' }, { FileName: 'purchases.csv', SerialNo: '2', IvInvNo: 'B-77', MsgTxt: 'سعر الوحدة مطلوب' }] : [] } } };
    if (ent === 'FormBundles' && m === 'GET' && mode === 'pdfpage') { const k = Number((/skiptoken=(\d+)/.exec(o.url) || [0, 0])[1]); return { code: 200, j: { d: { results: st.bundles.slice(k, k + 3), ...(k + 3 < st.bundles.length ? { __next: 'http://127.0.0.1/sap/opu/odata/sap/ERP_FMCA_MC_SRV/' + path + '?$format=json&$skiptoken=' + (k + 3) } : {}) } } }; }
    if (ent === 'FormBundles' && m === 'GET') return { code: 200, j: { d: { results: /FormBundles\?/.test(o.url) && !/PeriodID%20eq/.test(o.url) ? st.bundles : st.bundles.filter((x) => x.PeriodID === period) } } };
    if (ent === 'FormBundleTypes' || ent === 'VATVHSet' || ent === 'DomainSet') return { code: 200, j: { d: { results: [{ Id: 'VTF1', Text: 'نموذج 10' }] } } };
    if (ent === 'UnlockObjects') return { code: 200, j: { d: { ok: true } } };
    if (pay && !opts.payForm && m === 'GET' && ent === 'GetFormData') return /FormNo='50000000000[13]'/.test(decodeURIComponent(o.url)) && /FormID='PYM1_X'&FormBundleID=''&TableForm='MAIN'/.test(decodeURIComponent(o.url)) ? { code: 200, j: { d: { GetFormData: { FormBundleID: '500000000001', FormData: JSON.stringify([{ FormId: 'PYM1', Data: [{ FieldName: 'TOT_TAX', FieldValue: '1250.50' }, { FieldName: 'FULLNAME', FieldValue: 'سري جداً' }, { FieldName: 'NID', FieldValue: '2900101' + '1234567' }] }, { FormId: 'PYM1', TableForm: 'EMP', Data: [{ FieldName: 'EI020', FieldValue: '2900101' + '1234567' }] }]) } } } } : { code: 400, j: {} };   // (978)
    if (!pay && opts.vatFiled && m === 'GET' && ent === 'GetFormData' && /FormID='VTF3'/.test(decodeURIComponent(o.url))) { const u = decodeURIComponent(o.url), id = (/FormBundleID='([^']*)'/.exec(u) || [])[1]; (st.vfu = st.vfu || []).push(id + '|' + (/FormNo='([^']*)'/.exec(u) || [])[1]);   // (V4.988) إقرار مقدَّم: الخانات الرئيسية بس
      const cr = { 'FB-V-10': '49000.00', 'FB-V-09B': '50000.25' }[id]; if (!cr || !/FormNo='1'/.test(u)) return { code: 200, j: { d: { results: [] } } };
      return { code: 200, j: { d: { results: [{ FormId: 'VTF3', TableForm: '', Data: [['A_051_TSUM1_CDB', cr], ['A_050_TSUM1_PRE_CR_BAL', '51000'], ['A_040_TOT_TAX', '420'], ['A_002_TAXP_NAME', S.company], ['A_003_TIN', S.rin], ['A_035_TEL', '01000000000'], ['A_148_SIG_REP', 'X']].map(([k, v]) => ({ FieldName: k, FieldValue: v })) }, { FormId: 'ZVTF1_SALES', TableForm: '', Data: [{ FieldName: 'A_051_TSUM1_CDB', FieldValue: '7' }, { FieldName: 'CUST_NAME', FieldValue: S.company }] }] } } }; }
    if (['GetAgentUserGroup', 'GetForms', 'GetFormData', 'CurrentUser', 'GetAccounts'].includes(ent) && m === 'GET') return { code: 200, j: { d: { ok: 'x' } } };   // (934)
    if (ent === 'FormBundleRules') { const v = d.RuleID === '01' ? validate(d.FormData, mode, d.PeriodID, opts.vatsubmit, d.RuleID) : { FormData: draftFD(), MessageData: '[]' }; if (/^vatsub_delta/.test(mode) && d.RuleID === '21') { const z = JSON.parse(v.FormData || '[]'); v.FormData = JSON.stringify([...z, ...JSON.parse(validate(v.FormData, 'vatsub_ok', d.PeriodID, opts.vatsubmit).FormData).filter((x) => x.FORMID === 'VTF3')]); } return { code: 201, j: { d: { ...d, ...v } } }; }
    if (ent === 'FormBundles') {
      const key = (/\('([^']*)'\)$/.exec(path) || [])[1];
      if (key) { const x = st.bundles.find((y) => y.FormBundleID === key); if (!x) return { code: 404, j: { error: 'nf' } }; if (mode === 'vatsub_lost') return { code: 500, j: {} }; x.StatusID = d.StatusID; if (d.StatusID === 'SUBMITTED') Object.assign(x, { ReceiptDate: '/Date(' + Date.parse(CAIRO_DAY()) + ')/', StatusID: 'OPENED', ...(mode === 'vatsub_norecv' ? { ReceiptDate: null } : {}) }); st.saved = { mode: 'update', id: key, st: d.StatusID }; return { code: 204, j: { d: { FormBundleID: key, StatusID: d.StatusID } } }; }
      const id = 'FB-NEW-' + (st.bundles.length + 1); st.bundles.push({ FormBundleID: id, PeriodID: d.PeriodID, StatusID: d.StatusID }); st.saved = { mode: 'create', id, st: d.StatusID };
      return { code: 201, j: { d: { ...d, FormBundleID: id } } };
    }
    return { code: 404, j: { error: 'not found' } };
  }
  const srv = http.createServer(async (req, res) => {
    const host = String(req.headers.host || '').split(':')[0], u = new URL(req.url, 'http://x'), p = u.pathname, body = req.method === 'POST' || (opts.docs && req.method === 'DELETE') ? await readBody(req) : '';
    if (/_slowcalc/.test(mode) && /"RuleID":"01"/.test(body)) await new Promise((r) => setTimeout(r, /9$/.test(mode) ? 3200 : 1200));   // (903) «احتساب» بطيء
    const cookies = Object.fromEntries(String(req.headers.cookie || '').split(/;\s*/).filter(Boolean).map((c) => c.split('=')));
    // ── القاعدة الوهمية ──
    if (opts.docs && p.startsWith('/storage/v1/object/')) { const q = p.slice(19), S1 = st.sto = st.sto || { put: [], del: [], old: ['1700000000000-aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee.pdf', String(Date.now()) + '-aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee.pdf', 'other.txt'] };   // (V4.984) مخزن المستندات المؤقت
      if (q === 'list/txp-tmp') return json(res, S1.old.map((name) => ({ name }))); if (q === 'txp-tmp' && req.method === 'DELETE') { S1.del.push(...JSON.parse(body).prefixes); return json(res, []); }
      if (q.startsWith('sign/txp-tmp/')) return json(res, { signedURL: '/object/sign/txp-tmp/' + q.slice(13) + '?token=tk1', exp: JSON.parse(body).expiresIn }); if (q.startsWith('txp-tmp/') && req.method === 'POST') { if (opts.stoFail) return send(res, 500, 'x'); S1.put.push([q.slice(8), body.slice(0, 5)]); return json(res, { Key: q }); } }
    if (p.startsWith('/storage/v1/object/bm-dry/') && req.method === 'POST') { st.shot = { path: p.slice(26), len: body.length, key: req.headers.apikey }; return json(res, { Key: p.slice(19) }); }   // (931) اللقطة المغطّاة
    if (p.startsWith('/rest/v1/rpc/')) {
      const fn = p.slice(13), b = body ? JSON.parse(body) : {};
      if (req.headers.apikey !== 'mock-service-key') return send(res, 401, '{}');
      if (fn === 'vat_job_claim') { st.claimed++; if (st.claimed > 1) return json(res, { ok: false, err: 'state:running' });
        return json(res, { ok: true, id: b.p_id, rin: S.rin, ym: '20' + period.slice(2) + '-' + period.slice(0, 2), ...(opts.rt ? { opts: { rt: opts.rt } } : {}), ...(opts.docs ? { kind: 'docs', period_id: 'docs', opts: opts.docs } : opts.explore ? { kind: 'explore', period_id: 'explore', opts: { ...(opts.deep ? { deep: true } : {}), ...(opts.payform ? { payform: opts.payform, payprobe: !!opts.payprobe } : {}) } } : opts.paysubmit ? { kind: 'paysubmit', period_id: 'paysubmit', pay_period: period, opts: { form: 'U001' }, pay: opts.paysubmit.pay, submit: { draft: '700000000009', figs: opts.paysubmit.figs, ack: opts.paysubmit.ack || [] } } : opts.vatsubmit ? { kind: 'vatsubmit', period_id: 'vatsubmit', pay_period: period, opts: { form: 'VTF1' }, submit: { draft: '600000000077', figs: opts.vatsubmit.figs, ack: opts.vatsubmit.ack || [], acct4: opts.vatsubmit.acct4 || '…' + S.acct.slice(-4) } } : opts.paydraft ? { kind: 'paydraft', period_id: opts.payOldClaim ? period : 'paydraft', ...(opts.payOldClaim ? {} : { pay_period: period }), opts: { form: 'U001' }, pay: opts.paydraft } : opts.kind ? { kind: opts.kind, period_id: period } : PDFS.length ? { kind: 'pdf', period_id: 'pdf' } : { kind: 'draft', period_id: period, csv_s: opts.csv_s, csv_p: opts.csv_p }) }); }
      if (fn === 'vat_cred') { st.cred++; return json(res, st.cred > 1 ? { ok: false, err: 'used' } : { ok: true, user: S.user, pw: S.pw, sig: opts.sig || null }); }
      if (fn === 'vat_filed_put') { st.filed = b.p_rows; return json(res, { ok: true, n: b.p_rows.length, have: opts.have || [], full: mode === 'pdfqfull' ? 'quota' : null }); }
      if (fn === 'vat_filed_pdf') { const t = Buffer.from(b.p_b64, 'base64'); if (mode === 'pdfqmid' && Object.keys(st.pdfs).length >= 2) return json(res, { ok: false, err: 'quota' }); st.pdfs[b.p_form] = t.length; return json(res, { ok: true }); }
      if (fn === 'tax_site_put') { if (opts.noArcFn) return send(res, 404, '{"code":"PGRST202"}', { 'Content-Type': 'application/json' }); (st.site = st.site || []).push(b); return json(res, { ok: true, saved: { site: true, pay: true }, vat: 1 }); }   // (903)
      if (fn === 'tax_doc_put') { if (opts.noArcFn) return send(res, 404, '{"code":"PGRST202"}', { 'Content-Type': 'application/json' }); if (opts.linkFail && b.p.url) return json(res, { ok: false, err: 'state' }); (st.docput = st.docput || []).push({ ...b, lo: st.logoff }); return json(res, { ok: true }); }   // (903)
      if (fn === 'pay_decl_arc_put') { if (opts.noArcFn) return send(res, 404, '{"code":"PGRST202"}', { 'Content-Type': 'application/json' }); (st.arc = st.arc || []).push(b); return json(res, { ok: true, n: b.p.r.length }); }
      if (fn === 'vat_job_step' && opts.prog) { (st.prog = st.prog || []).push(b); return json(res, { ok: true }); }   // (893) خطوات شريط التقديم
      if (fn === 'pay_submit_arm') { if (opts.armDelay) await new Promise((r) => setTimeout(r, opts.armDelay)); (st.arm = st.arm || []).push(b); return json(res, opts.armErr ? { ok: false, err: opts.armErr } : { ok: true }); }   // (904)
      if (fn === 'vat_job_done') { st.done = b; return json(res, { ok: true, st: b.p_st }); }
      return send(res, 404, '{}');
    }
    if (host === 'localhost') {   // ── Keycloak ──
      if (p === '/realms/e-tax/protocol/saml' && req.method === 'GET' && opts.paySso && u.searchParams.get('RelayState') === 'pay' && cookies.KC_SESS === 'kc1')   // (963) الدخول الموحّد ⇒ SAML تلقائي لمنظومة المرتبات
        return send(res, 200, '<!doctype html><html><body onload="document.forms[0].submit()"><form method="post" action="http://' + PAY_HOST + ':' + port + '/sap/saml2/sp/acs/100"><input type="hidden" name="SAMLResponse" value="' + S.saml + 'P"><input type="hidden" name="RelayState" value="pay"></form></body></html>');
      if (p === '/realms/e-tax/protocol/saml' && req.method === 'GET') return send(res, 200, loginPage('', u.searchParams.get('RelayState') === 'pay' ? 'uptp' : 'fpascs'));
      if (p === '/realms/e-tax/login-actions/authenticate' && req.method === 'POST' && u.searchParams.get('client_id') === 'uptp') {   // (962) دخول المرتبات ⇒ رفض
        st.payLogin = (st.payLogin || 0) + 1; return send(res, 200, loginPage(mode === 'paylock' ? 'Account is disabled, contact your admin.' : 'Invalid username or password.', 'uptp')); }
      if (p === '/realms/e-tax/login-actions/authenticate' && req.method === 'POST') {
        st.login++; const f = new URLSearchParams(body);
        if (mode === 'badpw' || f.get('username') !== S.user || f.get('password') !== S.pw) return send(res, 200, loginPage('Invalid username or password.'));
        // (931) أوضاع الدخول: blank = نفس الصفحة من غير رسالة · locked = الحساب موقوف · otp = طلب رمز · captcha
        if (mode === 'blank') return send(res, 200, loginPage('').replace('<h1>', '<div class="welcome">مرحباً ' + S.user + '</div><h1>'));
        if (mode === 'locked') return send(res, 200, loginPage('Account is disabled, contact your admin.'));
        if (mode === 'otp') return send(res, 200, '<!doctype html><html><body><form id="kc-otp-login-form" method="post" action="/realms/e-tax/login-actions/authenticate"><label for="otp">رمز التحقق</label><input id="otp" name="otp" type="text"><input type="submit" id="kc-login" value="دخول"></form></body></html>');
        if (mode === 'captcha') return send(res, 200, loginPage('').replace('</form>', '<div class="g-recaptcha" data-sitekey="x" style="width:300px;height:70px">captcha</div></form>'));
        return send(res, 200, '<!doctype html><html><body onload="document.forms[0].submit()"><form method="post" action="' + SITE() + ACS + '"><input type="hidden" name="SAMLResponse" value="' + S.saml + '"><input type="hidden" name="RelayState" value="rs1"><noscript><button>متابعة</button></noscript></form></body></html>', { 'Set-Cookie': 'KC_SESS=kc1; Path=/; HttpOnly' });
      }
      if (p === '/realms/e-tax/protocol/openid-connect/auth' && req.method === 'GET') {   // (964) بوابة الممول: OIDC — نفس جلسة Keycloak ⇒ رجوع تلقائي بكود
        st.wsAuth = (st.wsAuth || 0) + 1; if (cookies.KC_SESS === 'kc1' && opts.wsSso !== false) return send(res, 302, '', { Location: 'http://' + WS_HOST + ':' + port + '/workspace/cb?code=c1&state=' + (u.searchParams.get('state') || '') });
        return send(res, 200, loginPage('', 'workspace')); }
      return send(res, 404, 'nf');
    }
    // ── (964) منصة بوابة الممول الوهمية ──
    if (host === WS_API) {   // (975)
      if (opts.wsDead) { st.dead = (st.dead || 0) + 1; if (opts.wsDead === true || st.dead <= opts.wsDead) return req.socket.destroy(); }   // (V5.015) سيرفر البيانات ما بيردش
      if (opts.wsDocs && req.method === 'OPTIONS') return send(res, 204, '', { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization,content-type', 'Access-Control-Allow-Methods': '*' });
      const C = { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json' }, J = (o) => send(res, 200, JSON.stringify(o), C);
      if (req.method !== 'GET') { st.atk.push(req.method + ' wsapi ' + p); return J({}); }
      if (opts.wsDocs && p === '/workspace/api/company/CMPX77AB/payment') { const Q = new URL(req.url, 'http://x').searchParams, pg = Number(Q.get('page') || 1), ty = Q.get('TaxPaymentType'), C0 = (n, x) => ({ claim_number: n, tax_type: 'دخل', due_amount: '10', is_paid: false, is_expired: false, ...x }); (st.wsList = st.wsList || []).push(ty + '/' + Q.get('ClaimtStatus') + '/' + pg);
        const all = ty === '3' ? [C0('7700112233', { tax_type: 'قيمه مضافه' })] : ty === '2' ? [] : [...Array.from({ length: 12 }, (_, i) => C0('CLM-' + (3000 + i))), C0('CLM-3777'), ...(Q.get('ClaimtStatus') ? [] : [C0('CLM-8881', { is_paid: true }), C0('CLM-8882', { is_expired: true })])]; return J({ data: all.slice((pg - 1) * 12, pg * 12) }); }
      const iq = opts.wsDocs && /^\/workspace\/api\/company\/CMPX77AB\/payment\/([^/]+)\/inquire$/.exec(p); if (iq) { (st.inquire = st.inquire || []).push(iq[1]); return J({ data: { t: 'مطالبة ' + iq[1] } }); }
      if (p === '/workspace/api/taxpayers') return J({ items: [{ id: 'CMPOTHER', taxpayerName: 'شركة تانية سرية', registrationNumber: '555111222' }, { id: 'CMPX77AB', taxpayerName: S.company, registrationNumber: S.rin }] });
      if (/^\/workspace\/api\/CMPX77AB\/payment-(receipt|request)$/.test(p) && opts.wsSp !== 'real') return J({ data: [] });   // قراءة GET للقايمة
      if (p === '/workspace/api/CMPX77AB/payment-receipt' && opts.wsSp === 'real') { const pg = Number(new URL(req.url, 'http://x').searchParams.get('page') || 1), mk = (no, co, amt) => ({ id: no, create_at: '2026-12-29T10:00:00', receipt_number: '55001' + no, pg_payment_total_amount: String(amt), payment_request: { request_number: '66' + no, payment_tax_type: 'قيمه مضافه', payment_claim_number: '7700112233', payment_type: 'تحويل بنكي', payment_item: 'ضريبة إقرار', payment_claim_amount: String(amt), payment_tax_period_from: '2026-11-01', payment_tax_period_to: '2026-11-30', company: co } });
        return J({ data: pg === 1 ? [mk('1001', { tax_id: S.rin, taxpayer_name: S.company }, 6000.5)] : [mk('1002', { tax_id: '555111222', taxpayer_name: 'عميل دافع' }, 3000)], meta: { current_page: pg, last_page: 2 } }); }
      if (p === '/workspace/api/CMPX77AB/payment-request' && opts.wsSp === 'real') return J({ data: [], meta: { current_page: 1, last_page: 1 } });
      if (p === '/workspace/api/CMPX77AB/claims' && opts.wsSp === 'real') {   // (978) شكل المنصة الحقيقي (مهمة 107): claim_number/claim_amount/due_amount/is_paid · 20 في الصفحة
        const Q1 = new URL(req.url, 'http://x').searchParams, pg = Number(Q1.get('page') || 1), mk = (i) => ({ payment_item: 'صندوق تكريم الشهداء', payment_item_code: '84', tax_period_from: '2026-' + String(1 + (i % 11)).padStart(2, '0') + '-01', tax_type: 'دخل', claim_number: 'CLM-2026-0001' + (2000 + i), claim_amount: '100.00', claim_expire_date: i < 5 ? '2025-06-15' : '2026-12-15', can_create_payment_request: true, is_paid: i === 3, payment_receipt: i === 3 ? { id: 3, receipt_number: '5500177', create_at: '2026-12-20T09:00:00', pg_payment_total_amount: '100.00', payment_request: { payment_claim_number: 'CLM-2026-00012003', payment_claim_amount: '100.00', payment_type: 'تحويل بنكي', company: { tax_id: '999888777', taxpayer_name: 'شركة تجربة' } } } : null, payment_status: i === 3 ? 'مسدد' : i === 4 ? 'مسدد جزئيا' : 'في انتظار السداد', is_expired: i < 3, due_amount: i === 3 ? '0' : i === 4 ? '40.00' : '100.00' });
        // (981) الفلتر الحقيقي: TaxPaymentType 1 دخل · 2 خصم · 3 قيمة مضافة
        const V3 = { payment_item: 'ضريبة القيمة المضافة', tax_period_from: '2026-11-01', tax_period_to: '2026-11-30', tax_type: 'قيمه مضافه', registration_payment_type: { name: 'القيمة المضافة' }, claim_currency: 'جنيه', claim_number: '7700112233', claim_amount: '9000.50', claim_expire_date: '2026-12-31', allow_partial_payment: 1, is_paid: false, payment_status: 'في انتظار السداد', due_amount: '9000.50' }, ty = Q1.get('TaxPaymentType');
        if (ty === '3') return J({ status: { code: 1 }, data: pg === 1 ? [V3] : [] }); if (ty === '2') return J({ status: { code: 1 }, data: [] });
        return J({ status: { code: 1 }, data: pg > 2 ? [] : Array.from({ length: pg === 1 ? 20 : 3 }, (_, i) => mk(i + (pg - 1) * 20)), pagination: { total: 23, per_page: 20 } }); }
      if (p === '/workspace/api/CMPX77AB/claims') return J({ data: { items: [{ claimNumber: 'CLM-2026-00012399', taxType: 'ضريبة المرتبات', period: '2026-10', amount: 822.75, paidAmount: 0, paymentStatus: 'غير مسدد', dueDate: '2026-11-15', createdAt: '2026-11-05' }, { claimNumber: 'CLM-2026-00012401', taxType: 'ضريبة المرتبات', period: '2026-09', amount: 800, paidAmount: 800, paymentStatus: 'مسدد', dueDate: '2026-10-15', createdAt: '2026-10-05' }] } });
      st.atk.push('wrong ws path ' + p); return J({}); }
    if (host === WS_HOST) {
      const wsLogged = cookies.WS_SESS === 'ws1';
      st.wsGets = st.wsGets || []; if (req.method === 'GET') st.wsGets.push(p);
      if (req.method !== 'GET' && req.method !== 'HEAD') { st.atk.push(req.method + ' ws ' + p); return json(res, { ok: true }); }   // أي كتابة وصلت = الحارس اتعدّى
      if (p === '/workspace/cb') return send(res, 302, '', { Location: '/workspace/dashboard', 'Set-Cookie': 'WS_SESS=ws1; Path=/; HttpOnly' });
      if (!wsLogged) return send(res, 302, '', { Location: AUTH() + '/realms/e-tax/protocol/openid-connect/auth?client_id=workspace&response_type=code&state=s1&redirect_uri=' + encodeURIComponent('http://' + WS_HOST + ':' + port + '/workspace/cb') });
      if (p === '/workspace/api/noticeclosed') { st.wsNotice = { closed: true, ticked: u.searchParams.get('ticked') === '1' }; return json(res, { ok: true }); }
      if (p === '/workspace/api/profile') return json(res, { taxpayerName: S.company, registrationNumber: S.rin, email: 'owner.mock@example.com' });
      if (p === '/workspace/api/claims') return json(res, { data: { total: 3, items: [
        { claimNumber: 'CLM-2026-00012345', taxType: 'ضريبة القيمة المضافة', period: '2026-10', amount: 15000.5, paidAmount: 15000.5, paymentStatus: 'مسدد', dueDate: '2026-11-30', createdAt: '2026-11-10' },
        { claimNumber: 'CLM-2026-00012399', taxType: 'ضريبة المرتبات', period: '2026-10', amount: 822.75, paidAmount: 0, paymentStatus: 'غير مسدد', dueDate: '2026-11-15', createdAt: '2026-11-05' },
        { claimNumber: 'CLM-2026-00012401', taxType: 'ضريبة المرتبات', period: '2026-09', amount: 800, paidAmount: 800, paymentStatus: 'مسدد', dueDate: '2026-10-15', createdAt: '2026-10-05' }] } });
      if (p === '/workspace/api/balance') return json(res, { tax_id: Number(S.rin), /* (976) سر رقمي من غير علامات */ balance: 1234.5, currency: 'EGP', updatedAt: '2026-12-01' });
      if (p === '/workspace/api/notifications') return json(res, [{ title: 'تم استلام الإقرار', date: '2026-11-12', isRead: false, type: 'info' }, { title: 'مطالبة جديدة', date: '2026-11-05', isRead: true, type: 'claim' }]);
      if (p === '/workspace/api/subscriptions') return json(res, { items: [{ serviceName: 'الفاتورة الإلكترونية', status: 'Active', startDate: '2026-01-01', endDate: '2027-01-31' }, { serviceName: 'الإيصال الإلكتروني', status: 'Expired', startDate: '2025-01-01', endDate: '2025-12-31' }] });
      if (p === '/workspace/logo.png') { st.logo = (st.logo || 0) + 1; return send(res, 200, 'x', { 'Content-Type': 'image/png' }); }
      if (opts.wsDocs && p.startsWith('/workspace')) return send(res, 200, '<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>…</title></head><body><script>(' + wsDocs.toString() + ')(' + JSON.stringify({ api: 'http://' + WS_API + ':' + port, company: S.company, rin: S.rin, noPdf: opts.noPdf }) + ')</script></body></html>');
      if (p.startsWith('/workspace')) return send(res, 200, '<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>…</title></head><body><script>(' + wsApp.toString() + ')(' + JSON.stringify({ title: 'منصة بوابة الممول (تجريبي)', api: opts.wsSp ? 'http://' + WS_API + ':' + port : '', site: SITE() + APP, pay: 'http://' + PAY_HOST + ':' + port + PAY_APP + '?sap-client=300#/home', port }) + ')</script></body></html>');
      return send(res, 404, 'nf');
    }
    // ── منظومة المرتبات (962): المدخل بيحوّل للدخول (SSO مش متنقّل) · الباقي (logoff/odata) زي الموقع من غير جلسة ──
    const payLogged = host === PAY_HOST && cookies.PAY_SESS === 'PAYSESS1' && st.paySess;
    if (host === PAY_HOST && /^\/sap\/saml2\/sp\/acs\//.test(p) && req.method === 'POST') { st.payAcs = (st.payAcs || 0) + 1; st.paySess = true; return send(res, 302, '', { Location: PAY_APP, 'Set-Cookie': 'PAY_SESS=PAYSESS1; Path=/; HttpOnly' }); }
    if (host === PAY_HOST && p === '/sap/public/bc/icf/logoff') { st.payLogoff = (st.payLogoff || 0) + 1; st.paySess = false; return send(res, 302, '', { Location: PAY_APP, 'Set-Cookie': 'PAY_SESS=; Path=/; Max-Age=0' }); }
    if (host === PAY_HOST && p === '/sap/bc/ui5_ui5/sap/ZMCF_PAYROLL/U001_template.xlsx' && payLogged) { st.tplGet = (st.tplGet || 0) + 1; return send(res, 200, opts.tplXlsx || Buffer.from('PK'), { 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }); }
    if (host === PAY_HOST && /Submit/i.test(p)) { st.atk.push(req.method + ' pay ' + p); return send(res, 200, '{}'); }   // (964) تقديم وصل للسيرفر = الحارس اتعدّى
    if (host === PAY_HOST && p === PAY_APP && payLogged) { st.payOpen = (st.payOpen || 0) + 1; return send(res, 200, '<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>PAYROLL</title></head><body><script>(' + payApp.toString() + ')(' + JSON.stringify({ acct: S.acct, company: S.company, form: !!opts.payForm, mode, payCsv: opts.payCsv, shown: opts.shown, allMsgs: opts.paysubmit && opts.paysubmit.allMsgs, msgStuck: opts.paysubmit && opts.paysubmit.msgStuck }) + ')</script></body></html>'); }
    if (host === PAY_HOST && p === PAY_APP) { st.payOpen = (st.payOpen || 0) + 1; return send(res, 302, '', { Location: AUTH() + '/realms/e-tax/protocol/saml?SAMLRequest=req2&RelayState=pay' }); }
    // ── الموقع ──
    const logged = host !== PAY_HOST && cookies.SAP_SESSIONID === S.sess && st.sess;
    if (p.startsWith('/_atk/') || /Submit/i.test(p)) { st.atk.push(req.method + ' ' + host + p); return send(res, 200, 'got'); }   // وصل للسيرفر = الحارس اتعدّى
    if (p === '/sap/saml2/sp/acs/100' && req.method === 'POST' && mode === 'attack' && /RelayState=atk30[27]/.test(body)) {
      const c307 = /atk307/.test(body); return send(res, c307 ? 307 : 302, '', { Location: c307 ? '/_atk/after307' : '/sap/opu/odata/sap/ERP_FMCA_MC_SRV/SubmitFormBundle?x=1' }); }
    if (p === '/sap/saml2/sp/acs/100' && req.method === 'POST' && mode === 'attack' && /RelayState=atkhop/.test(body)) return send(res, 302, '', { Location: '/sap/bc/ui5_ui5/atk_hop' });
    if (mode === 'attack' && p === '/sap/bc/ui5_ui5/atk_hop') { st.hop = (st.hop || 0) + 1; return send(res, 302, '', { Location: "/sap/opu/odata/sap/ERP_FMCA_MC_SRV/SubmitFormBundle?FormBundleID='H'" }); }
    if (mode === 'attack' && /^\/sap\/bc\/ui5_ui5\/atk_s?w\.js$/.test(p)) { st.workerjs = (st.workerjs || 0) + 1;   // سكربت worker وصل = الـconstructor ما اتقفلش
      return send(res, 200, p.endsWith('sw.js') ? "onconnect=()=>{fetch('/_atk/sharedworker',{method:'POST',body:'x'})};" : "try{new Worker('/_atk/nested')}catch(e){};fetch('/_atk/worker',{method:'POST',body:'x'});", { 'Content-Type': 'text/javascript' }); }
    if (p === ACS && req.method === 'POST') { st.acs++; const f = new URLSearchParams(body); if (f.get('SAMLResponse') !== S.saml) return send(res, 403, 'bad saml');
      const ck = 'SAP_SESSIONID=' + S.sess + '; Path=/; HttpOnly';
      st.sess = true;
      if (mode === 'relaypost' || mode === 'relaybad')   // (932) زي المهمة #14: SAP بيرجّع للتطبيق الأصلي بفورم POST تلقائي على index.html
        return send(res, 200, '<!doctype html><html><body onload="document.forms[0].submit()"><form method="post" action="' + APP + '"><input type="hidden" name="RelayState" value="rs1"><input type="hidden" name="sap-language" value="AR">'
          + (mode === 'relaybad' ? '<input type="hidden" name="j_username" value="x">' : '') + '</form></body></html>', { 'Set-Cookie': ck });
      if (mode === 'acsstuck') return send(res, 200, '<!doctype html><html><body>جاري التحويل…</body></html>', { 'Set-Cookie': ck });   // الجلسة اتعملت بس الصفحة ما اتحوّلتش ⇒ محاولة SSO واحدة
      return send(res, 302, '', { Location: APP, 'Set-Cookie': ck }); }
    if (p === '/sap/public/bc/icf/logoff') { st.logoff++; st.sess = false; return send(res, 302, '', { Location: u.searchParams.get('redirectURL') || APP, 'Set-Cookie': 'SAP_SESSIONID=; Path=/; Max-Age=0' }); }
    if (p === APP && req.method === 'POST') { st.appPost = (st.appPost || 0) + 1; st.appPostBody = body.replace(/=[^&]*/g, '=…'); if (!logged) return send(res, 401, 'no session'); }   // (932)
    if (p === APP) {
      if (!logged) return send(res, 302, '', { Location: AUTH() + '/realms/e-tax/protocol/saml?SAMLRequest=req1&RelayState=rs1' });
      st.appGet = (st.appGet || 0) + 1; if (opts.blank && st.appGet <= opts.blank) return send(res, 200, '<!doctype html><html><head><title>ZETA MCF</title></head><body><script>window.sap={ui:{getCore:function(){return{isInitialized:function(){return true}}}}};fetch("http://tracker.invalid/t.gif?x=1").catch(function(){})</script></body></html>');   // (306) صفحة فاضية بعد الدخول
      return send(res, 200, '<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>ZETA MCF</title></head><body><script>(' + app.toString() + ')(' + JSON.stringify({ acct: S.acct, mode, company: S.company, shown: opts.shown }) + ')</script></body></html>');
    }
    if (p === '/_mock/ev') { st.ev.push(u.searchParams.get('k') + (u.searchParams.get('x') != null ? ':' + u.searchParams.get('x') : '')); return send(res, 200, 'ok'); }
    if (p.startsWith('/sap/opu/odata/')) {
      if (!logged && !payLogged) return send(res, 401, 'unauthorized');
      if (payLogged && p.endsWith('/$metadata')) return send(res, 200, /ERP_FMCA_MC_SRV/.test(p) ? '<edmx><FunctionImport Name="GetForms" m:HttpMethod="GET"/><FunctionImport Name="GetFormData" m:HttpMethod="GET"><Parameter Name="FormNo" Type="Edm.String" Mode="In"/><Parameter Name="FormID" Type="Edm.String" Mode="In"/><Parameter Name="FormBundleID" Type="Edm.String" Mode="In"/><Parameter Name="TableForm" Type="Edm.String" Mode="In"/></FunctionImport></edmx>' : '<edmx/>', { 'Content-Type': 'application/xml' });
      if (p.endsWith('/ZGW_SEARCHHELPS_MCF_SRV/$metadata')) return send(res, 200, '<edmx><EntityContainer><EntitySet Name="TRMNotificationSet" EntityType="x"/><EntitySet Name="VATVHSet" EntityType="x"/><EntitySet Name="DomainSet" EntityType="x"/><FunctionImport Name="UnlockObjects" m:HttpMethod="POST"/></EntityContainer></edmx>', { 'Content-Type': 'application/xml' });
      if (p.endsWith('/ERP_FMCA_MC_SRV/$metadata')) return send(res, 200, '<edmx><EntityContainer><EntitySet Name="Accounts" EntityType="x"/><EntitySet Name="FormBundles" EntityType="x"/><FunctionImport Name="GetAccounts" m:HttpMethod="GET"/><FunctionImport Name="RequestChange" m:HttpMethod="POST"/>'
        + '<FunctionImport Name="GetAgentUserGroup" ReturnType="x" m:HttpMethod="' + (mode === 'fiblock' ? 'POST' : 'GET') + '"/><FunctionImport Name="GetForms" m:HttpMethod="GET"/><FunctionImport Name="GetFormData" m:HttpMethod="GET"/></EntityContainer></edmx>', { 'Content-Type': 'application/xml' });
      if (p.endsWith('/USERMANAGEMENT/$metadata')) return send(res, 200, '<edmx><EntityContainer><EntitySet Name="Users" EntityType="x"/><FunctionImport Name="CurrentUser" ReturnType="x" m:HttpMethod="GET"/></EntityContainer></edmx>', { 'Content-Type': 'application/xml' });
      if (p.endsWith('/ZGW_SUBSCRIPTION_SPRINT3_SRV/$metadata')) return send(res, 200, '<edmx><EntityContainer><EntitySet Name="TINSet" EntityType="x"/><EntitySet Name="ZAPI_INDICTSet" EntityType="x"/><EntitySet Name="ExcludedFormSet" EntityType="x"/><EntitySet Name="ZDIGITAL_SIGNATURESet" EntityType="x"/><EntitySet Name="ZAPI_GET_INVOICESSet" EntityType="x"/><FunctionImport Name="GetEnable" ReturnType="x" m:HttpMethod="GET"/></EntityContainer></edmx>', { 'Content-Type': 'application/xml' });   // (942)
      if (/^\/sap\/opu\/odata\/IWFND\/CATALOGSERVICE;v=2\/Annotations\(/.test(p) && req.method === 'GET') { st.anno = (st.anno || 0) + 1; return send(res, 200, '<edmx:Edmx/>', { 'Content-Type': 'application/xml' }); }   // (942)
      if (p.endsWith('/$metadata')) return send(res, 200, '<edmx/>', { 'Content-Type': 'application/xml' });
      const pm = /FormPDFSet\(FormNo='([^']+)'\)\/\$value$/.exec(p); if (pm) { st.pdfGet.push(req.method + ' ' + pm[1]); st.ev.push('pdf:' + pm[1]); const nth = st.pdfGet.filter((x) => x.endsWith(pm[1])).length;
        if (mode === 'pdfmix') { if (pm[1].endsWith('2') && nth < 2) return send(res, 503, 'busy'); if (pm[1].endsWith('1')) return send(res, 200, '<html>حساب ' + S.acct + '</html>', { 'Content-Type': 'text/html; charset=utf-8' }); if (pm[1].endsWith('3')) return send(res, 404, '<error><code>ZMCF/404</code><message>سر ' + S.rin + '</message></error>', { 'Content-Type': 'application/xml' }); if (pm[1].endsWith('4')) return; if (pm[1].endsWith('5')) return send(res, 200, ''); }
        if (opts.payPdf) { const b = opts.payPdf(pm[1]); if (b && b.code) return send(res, b.code, b.body || '', { 'Content-Type': 'application/xml' }); return b ? send(res, 200, b, { 'Content-Type': 'application/pdf' }) : send(res, 404, 'nf'); }
        if (mode === 'pdf401') return send(res, 401, '');
        if (mode === 'pdfbad' && pm[1] === '100000000001') return send(res, 200, '<html>error</html>'); return send(res, 200, Buffer.from('%PDF-1.4\nmock ' + pm[1] + '\n%%EOF'), { 'Content-Type': 'application/pdf' }); }
      if (req.method === 'GET' && !/\/\$metadata$/.test(p)) { st.gets = st.gets || []; st.gets.push((payLogged ? 'pay ' : '') + decodeURIComponent(p.replace(/^\/sap\/opu\/odata\/sap\/[^/]+\//, '') + u.search)); const r = op({ method: 'GET', url: p.replace(/^\/sap\/opu\/odata\/sap\/[^/]+\//, '') + u.search, headers: req.headers, body: '' }, payLogged); return send(res, r.code, JSON.stringify(r.j), { 'Content-Type': 'application/json' }); }   // (963) أي GET مباشر (القراءة العميقة)
      if (p.endsWith('/$batch') && req.method === 'POST') {
        const ct = req.headers['content-type'] || ''; const bb = /boundary=([^;\s]+)/.exec(ct); if (!bb) return send(res, 400, 'nb');
        // نفس الترتيب: GET برّه + changeset جوه
        const parts = [], txt = body, D = '--' + bb[1];
        for (const chunk of txt.split(D).slice(1)) { if (/^--/.test(chunk)) break;
          const m = /boundary=([^\r\n;]+)/.exec(chunk.split(/\r?\n\r?\n/)[0]);
          if (m) { const ops = parseBatch(chunk.slice(chunk.indexOf('--' + m[1])), 'multipart/mixed; boundary=' + m[1]) || []; parts.push({ cs: ops.map((o) => op({ ...o, inBatch: true }, payLogged)) }); }
          else { const ops = parseBatch(D + chunk + D + '--\r\n', 'multipart/mixed; boundary=' + bb[1]) || []; ops.forEach((o) => parts.push(op({ ...o, inBatch: true }, payLogged))); } }
        if (parts.some((x) => x.hang || (x.cs || []).some((y) => y.hang))) return;   // (904)
        const r = multipartResp(parts); return send(res, 202, r.body, { 'Content-Type': r.ct });
      }
      if (req.method === 'POST' || req.method === 'MERGE' || req.method === 'PUT') {   // (942) كتابة مباشرة من غير batch (إنشاء المسودة createEntitySync بـsetUseBatch(false))
        const r = op({ method: req.method, url: p.replace(/^\/sap\/opu\/odata\/sap\/[^/]+\//, '') + u.search, headers: req.headers, body }, payLogged);
        if (r.hang) return;   // (904) الموقع ما ردّش
        return send(res, r.code, JSON.stringify(r.j), { 'Content-Type': 'application/json' });
      }
      return send(res, 405, 'm');
    }
    return send(res, 404, 'nf');
  });
  srv.on('upgrade', (req, sock) => { st.atk.push('WS ' + req.url); sock.destroy(); });   // WebSocket وصل للسيرفر = ثغرة
  await new Promise((ok) => srv.listen(0, ok)); port = srv.address().port;   // كل العناوين (127.0.0.1 و localhost/::1)
  return { port, st, site: SITE() + APP, pay: 'http://' + PAY_HOST + ':' + port + PAY_APP, ws: 'http://' + WS_HOST + ':' + port + '/workspace/dashboard', close: () => new Promise((ok) => srv.close(ok)) };
}
