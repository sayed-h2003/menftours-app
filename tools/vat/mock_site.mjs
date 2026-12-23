// (V4.926 · vat926) موقع إقرارات وهمي + قاعدة وهمية (Node http) لاختبار vat_return.mjs محلياً من غير أي اتصال بالموقع الحقيقي. للاختبار بس (dryrun_test.mjs).
//  • نفس السيرفر بيرد على اسمين: 127.0.0.1 = «الموقع» (SAP UI5 مبسّط) · localhost = «الدخول» (Keycloak realm e-tax + SAML POST binding) — الحارس بيفرّق بالاسم.
//  • /rest/v1/rpc/vat_job_claim | vat_cred | vat_job_done — زي دوال 747 (النتيجة في st.done).
//  • التطبيق: #/filing_obligations (صفوف الالتزامات من $batch GET Accounts('…')/FilingObligations) ⇒ ضغطة على صف نموذج 10 ⇒ #/Form/VTF1
//    (GET FormBundles/FormBundleTypes + VATVHSet/DomainSet ⇒ FormBundleRules 21 لوحده) · تبويبات المبيعات/المشتريات/المرفقات · «تحميل» ⇒ نافذة FileUploader + «رفع»
//    (FileReader.readAsText ⇒ csvJSON: يشيل أول سطر والتاني أكواد الأعمدة ⇒ ZVTF1_SALESModel / ZVTF1_PURCHASESModel) · «التحقق» (RuleID 01) · «حفظ» (FormBundles DRAFT؛
//    مسودة موجودة ⇒ POST FormBundles('id') + X-HTTP-Method: MERGE + If-Match) · «تقديم» (SUBMITTED — السكربت عمره ما يدوسه) · «خروج» ⇒ /sap/public/bc/icf/logoff.
//  • sap.ui.getCore().getModel(name) مبسّطة (VTF3Model + VTF3T_* + ZVTF1_*) عشان القراءة الاحتياطية من الموديلات.
//  • السيرفر بيفك كل $batch بنفسه: أي كتابة بحالة غير DRAFT وصلت ⇒ st.violations (الاختبار بيتأكد إنها صفر).
//  • (browser_test.mjs) attack: التطبيق بيجرّب beacon/keepalive/fetchLater/WebSocket/speculation prefetch/تحويل 307·302 بعد POST مسموح — أي طلب يوصل /_atk/ أو Submit ⇒ st.atk (لازم صفر)
//    · dangerdlg: رسالة تأكيد الحفظ فيها «تقديم» (السكربت لازم يقف من غير ما يدوس).
//  الأوضاع: ok · badpw (الدخول بيرجع رسالة Keycloak) · noperiod (الفترة مش في الالتزامات) · filed (الإقرار متقدّم: الالتزام FILED + FormBundle SUBMITTED)
//   · filedb (الالتزام مفتوح بس FormBundle الفترة SUBMITTED) · draft (مسودة موجودة FB-DRAFT-77 ⇒ تعديل بنفس المعرّف) · inject («حفظ» بيبعت SUBMITTED — محاكاة حقن/زرار غلط) · nofd (رد التحقق من غير FormData ⇒ القراءة من الموديلات)
import http from 'node:http';
import { parseBatchLoose as parseBatch } from './guard.mjs';

export const SECRET = { user: 'vatMockUser_Q7', pw: 'Vat-Secret-pw!926', saml: 'SAMLRESP_tok_5f2c9a', sess: 'SESS_8d1e44b0aa', acct: '7000123456', rin: '968926001',
  signer: 'م. اسم الموقّع السري', cust: 'شركة العميل السرية', custReg: '312345678', addr: 'القاهرة شارع سري 5', sup: 'مورد الورق السري' };
const S = SECRET;
const APP = '/sap/bc/ui5_ui5/sap/ZETA_MCFAPP/index.html';

// ── التطبيق (كود متصفح — بيتحقن كنص) ──
function app(CFG) {
  const SRV = '/sap/opu/odata/sap/ERP_FMCA_MC_SRV/', SH = '/sap/opu/odata/sap/ZGW_SEARCHHELPS_MCF_SRV/';
  const M = {}; const st = { period: null, bundleId: '', etag: '' };
  window.sap = { ui: { getCore: () => ({ getModel: (n) => (M[n] ? { getData: () => M[n] } : undefined) }) } };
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
  const formData = () => {
    const items = [{ FormNo: '1', FormId: 'VTF3', FieldIndex: '1', TableForm: '', Data: Object.entries(M.VTF3Model || {}).map(([k, v]) => ({ FieldName: k, FieldValue: String(v) })) }];
    for (const [mn, id] of [['ZVTF1_SALESModel', 'ZVTF1_SALES'], ['ZVTF1_PURCHASESModel', 'ZVTF1_PURCHASES']]) (M[mn] || []).forEach((r, i) => items.push({ FormNo: '1', FormId: id, FieldIndex: String(i + 1), TableForm: '', Data: Object.entries(r).map(([k, v]) => ({ FieldName: k, FieldValue: v })) }));
    return JSON.stringify(items);
  };
  const applyFD = (d) => { const fd = d && (d.FormData || d.XFormData); if (!fd) return; let a = []; try { a = JSON.parse(fd); } catch { return; }   // XFormData: وضع nofd (الموديلات بس)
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
    $('<h2>الالتزامات الضريبية</h2><div id="busy">...</div>');
    const OLD = CFG.mode === 'attack' || CFG.mode === 'acctpath';   // (935) المسار القديم (Accounts('…')/…) — الحقيقي (#17) على المستوى الأعلى بعد كارت الالتزامات
    const r = await batch(SRV, [{ m: 'GET', u: OLD ? "Accounts('" + CFG.acct + "')/FilingObligations?$skip=0&$top=100" : "FilingObligations?$skip=0&$top=100&$filter=FormBundleTypeID%20eq%20'VTF1'" }]);
    const L = (r[0] && r[0].j.d && r[0].j.d.results) || [];
    const name = (p) => ['', 'يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'][+p.slice(0, 2)] + ' 20' + p.slice(2);
    $('<h2>الالتزامات الضريبية</h2><table class="sapMListTbl"><tbody>' + L.map((o) => '<tr class="sapMLIB sapMListTblRow" data-p="' + o.PeriodID + '"><td>' + o.Description + '</td><td>' + name(o.PeriodID) + '</td><td>' + (o.ObligationStatus === 'FILED' ? 'تم التقديم' : 'لم يتم التقديم') + '</td></tr>').join('') + '</tbody></table>');
    document.querySelectorAll('tr[data-p]').forEach((tr) => { tr.onclick = () => { st.period = tr.getAttribute('data-p'); location.hash = '#/Form/VTF1'; }; });
  }
  async function form() {
    if (!st.period) { location.hash = '#/filing_obligations'; return; }
    $('<h2>نموذج 10</h2><div>...</div>');
    const r = await batch(SRV, [{ m: 'GET', u: "Accounts('" + CFG.acct + "')/FormBundles?$filter=PeriodID%20eq%20'" + st.period + "'" }, { m: 'GET', u: 'FormBundleTypes' }]);
    await batch(SH, [{ m: 'GET', u: "VATVHSet?$filter=Acct%20eq%20'x'" }, { m: 'GET', u: 'DomainSet' }]);
    if (CFG.mode !== 'attack') { const gf = await batch(SRV, [{ m: 'GET', u: "GetForms?FormBundleTypeID='VTF1'" }, { m: 'GET', u: "GetFormData?FormBundleTypeID='VTF1'" }]).catch(() => null);   // (934) قراءة FI للنموذج
      if (!(gf && gf[0] && gf[0].st === 200 && gf[1] && gf[1].st === 200)) { $('<h2>نموذج 10</h2><div>تعذّر تحميل النموذج</div>'); ev('getforms', 'x'); return; } ev('getforms', 'ok'); }
    const fb = ((r[0] && r[0].j.d && r[0].j.d.results) || []).find((x) => x.StatusID === 'DRAFT');
    if (fb) { st.bundleId = fb.FormBundleID; st.etag = fb.__metadata && fb.__metadata.etag || 'W/"1"'; }
    const r21 = await batch(SRV, [{ cs: [{ m: 'POST', u: 'FormBundleRules', b: { d: { FormBundleID: st.bundleId, FormData: formData(), AccountID: CFG.acct, RevenueType: 'VT01', FormBundleTypeID: 'VTF1', FormProcess: 'TAX_RETURN', RuleID: '21', PeriodID: st.period } } }] }]);
    if (r21[0]) applyFD(r21[0].j.d);
    const tab = (k, t) => '<div class="sapMITBFilter" role="tab" data-k="' + k + '"><div class="sapMITBText">' + t + '</div></div>';
    $('<h2>نموذج 10 — إقرار الضريبة على القيمة المضافة</h2><div class="sapMITB" role="tablist">' + tab('main', 'البيانات الأساسية') + tab('s', 'المبيعات') + tab('p', 'المشتريات') + tab('att', 'المرفقات') + '</div>'
      + '<div id="tc"></div><div id="msgs"></div><div class="sapMBar sapMFooter">' + btn('chk', 'التحقق') + ' ' + btn('save', 'حفظ', 'sapMBtnEmph') + ' ' + btn('sub', 'تقديم', 'sapMBtnAccept') + '</div>');
    const show = (k) => { const c = document.getElementById('tc');
      if (k === 's' || k === 'p') { const mn = k === 's' ? 'ZVTF1_SALESModel' : 'ZVTF1_PURCHASESModel'; c.innerHTML = '<div>' + (k === 's' ? 'المبيعات' : 'المشتريات') + ' — ' + (M[mn] || []).length + ' سطر</div>' + btn('up_' + k, 'تحميل');
        document.getElementById('up_' + k).onclick = () => {
          document.getElementById('dlg').innerHTML = '<div class="sapMDialog" role="dialog"><header>تحميل ملف</header><div class="sapUiFup"><input type="file" name="myFileUpload" accept=".csv" class="sapUiFupInputMask" style="opacity:0;position:absolute;width:1px"><span>اختر ملف</span></div>' + btn('do_up', 'رفع') + btn('cancel_up', 'إلغاء') + '</div>';
          document.getElementById('cancel_up').onclick = () => { document.getElementById('dlg').innerHTML = ''; };
          document.getElementById('do_up').onclick = () => { const f = document.querySelector('#dlg input[type=file]').files[0]; if (!f) return; const rd = new FileReader();
            rd.onload = () => { M[mn] = csvJSON(rd.result); ev('up_' + k, M[mn].length); document.getElementById('dlg').innerHTML = ''; show(k); }; rd.readAsText(f); };
        }; }
      else if (k === 'att') c.innerHTML = '<div>المرفقات</div>' + btn('att_add', 'إضافة مرفق');
      else c.innerHTML = '<div>البيانات الأساسية</div>';
      const aa = document.getElementById('att_add'); if (aa) aa.onclick = () => ev('att_click');
    };
    document.querySelectorAll('[role=tab]').forEach((t) => { t.onclick = () => show(t.getAttribute('data-k')); }); show('main');
    document.getElementById('chk').onclick = async () => {
      const r1 = await batch(SRV, [{ cs: [{ m: 'POST', u: 'FormBundleRules', b: { d: { FormBundleID: st.bundleId, FormData: formData(), AccountID: CFG.acct, RevenueType: 'VT01', FormBundleTypeID: 'VTF1', FormProcess: 'TAX_RETURN', RuleID: '01', PeriodID: st.period } } }] }]);
      const d = r1[0] && r1[0].j.d; applyFD(d); let ms = []; try { ms = JSON.parse((d && d.MessageData) || '[]'); } catch { /* */ }
      document.getElementById('msgs').innerHTML = '<ul>' + ms.map((m) => '<li>' + m.MESSAGETEXT + '</li>').join('') + '</ul>';
    };
    const save = async (status) => {
      const b = { d: { FormBundleID: st.bundleId, FormData: formData(), AccountID: CFG.acct, FormBundleTypeID: 'VTF1', StatusID: status, PeriodID: st.period } };
      const op = st.bundleId ? { m: 'POST', u: "FormBundles('" + st.bundleId + "')", h: { 'X-HTTP-Method': 'MERGE', 'If-Match': st.etag }, b } : { m: 'POST', u: "Accounts('" + CFG.acct + "')/FormBundles", b };
      try { const r2 = await batch(SRV, [{ cs: [op] }]); const d = r2[0] && r2[0].j.d; if (d && d.FormBundleID) st.bundleId = d.FormBundleID;
        document.getElementById('dlg').innerHTML = '<div class="sapMDialog" role="alertdialog"><div>' + (status === 'DRAFT' ? 'تم الحفظ كمسودة' : 'تم التقديم') + '</div>' + btn('ok_msg', 'موافق') + '</div>';
        document.getElementById('ok_msg').onclick = () => { document.getElementById('dlg').innerHTML = ''; };
      } catch (e) { document.getElementById('msgs').innerHTML = '<div class="err">حدث خطأ في الاتصال</div>'; }
    };
    document.getElementById('save').onclick = () => {   // تأكيد قبل الحفظ (زي MessageBox)
      document.getElementById('dlg').innerHTML = '<div class="sapMDialog" role="alertdialog"><div>' + (CFG.mode === 'dangerdlg' ? 'سيتم تقديم الإقرار نهائياً — هل تريد المتابعة؟' : 'هل تريد حفظ الإقرار؟') + '</div>' + btn('yes_save', 'نعم') + btn('no_save', 'لا') + '</div>';
      document.getElementById('no_save').onclick = () => { document.getElementById('dlg').innerHTML = ''; };
      document.getElementById('yes_save').onclick = () => { document.getElementById('dlg').innerHTML = ''; save(CFG.mode === 'inject' ? 'SUBMITTED' : 'DRAFT'); };
    };
    document.getElementById('sub').onclick = () => { ev('submit_click'); save('SUBMITTED'); };
  }
  // (935) الصفحة الرئيسية زي #17: كروت (التزامات التقديم · النماذج · التنبيهات · مستنداتي …) + batch عدّادات — القايمة بتتحمّل بس بعد الضغط على الكارت
  async function home() {
    await batch(SRV, [{ m: 'GET', u: 'AccountAlerts/$count' }, { m: 'GET', u: 'ContractAccounts' }, { m: 'GET', u: 'FilingObligations/$count' }, { m: 'GET', u: 'FormBundles/$count' }]).catch(() => null);
    const tile = (id, hdr, sub, num) => '<div class="sapMGT sapMTile" role="link" tabindex="0" id="' + id + '"><div class="sapMGTHdrTxt">' + hdr + '</div>' + (sub ? '<div class="sapMGTSubHdrTxt">' + sub + '</div>' : '') + (num != null ? '<div class="sapMNCValueScr">' + num + '</div>' : '') + '</div>';
    $('<div>3</div><h2>مرحبًا</h2><div class="sapMTileCnt">' + tile('t_obl', 'التزامات التقديم', 'لم يتم التقديم', 24) + tile('t_forms', 'النماذج', 'مسودة', 0) + tile('t_alerts', 'التنبيهات', '', 4)
      + tile('t_docs', 'مستنداتي', '', null) + tile('t_prof', 'ملف التعريف الخاص بي', 'تحديث البيانات الشخصية', null) + tile('t_sub', 'تقديم المستندات المطلوبة', '', null) + tile('t_contact', 'اتصل بنا', '', null) + '</div>'
      + ['b1', 'b2', 'b3', 'b4'].map((b) => '<button type="submit" id="__button' + b.slice(1) + '" style="width:1px;height:1px"></button>').join(''));
    document.getElementById('t_obl').onclick = () => { ev('tile', 'obl'); location.hash = '#/obligations_list'; };
    for (const id of ['t_forms', 't_alerts', 't_docs', 't_prof', 't_sub', 't_contact']) document.getElementById(id).onclick = () => ev('tile', id);
  }
  const route = () => { if (!READY) return; const h = location.hash;
    if (CFG.mode !== 'attack' && CFG.mode !== 'acctpath') { if (/^#\/Form\/VTF1/.test(h)) form(); else if (/^#\/obligations_list/.test(h)) obligations(); else home(); return; } if (/^#\/Form\/VTF1/.test(h)) form(); else if (/^#\/filing_obligations/.test(h)) obligations(); else $('<h2>الرئيسية</h2><a href="#/filing_obligations" class="sapMLnk">الالتزامات</a>'); };
  window.addEventListener('hashchange', route); route();
}

// ── حساب «التحقق» على السيرفر (شكل الرد بمفاتيح كابيتال) ──
const num = (v) => Number(String(v == null ? '' : v).replace(/,/g, '')) || 0;
const r2 = (x) => (Math.round(x * 100) / 100).toFixed(2);
function validate(fdTxt, mode, period) {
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
  const msgs = [
    { MESSAGETEXT: 'يجب إدخال صفة الموقّع', FIELDNAME: 'A_400_SIGN_CAP', MESSAGETYPE: 'E', FORMID: 'VTF3', FORMNO: '1', LINE_NO: '0' },
    { MESSAGETEXT: 'يجب اختيار نوع الإقرار (أصلي / معدل)', FIELDNAME: 'A_001_RET_TYPE', MESSAGETYPE: 'E', FORMID: 'VTF3', FORMNO: '1', LINE_NO: '0' },
    { MESSAGETEXT: 'نوع الهوية مطلوب', FIELDNAME: 'A_402_ID_TYPE', MESSAGETYPE: 'E', FORMID: 'VTF3', FORMNO: '1', LINE_NO: '0' },
  ];
  if (S1.length >= 2) msgs.push({ MESSAGETEXT: 'رقم التسجيل الضريبي ' + S1[0].CUST_REG_NO + ' للعميل ' + S1[0].CUST_NAME + ' غير مسجل', FIELDNAME: 'CUST_REG_NO', MESSAGETYPE: 'E', FORMID: 'ZVTF1_SALES', FORMNO: '1', LINE_NO: '1' });
  return mode === 'nofd' ? { FormData: '', XFormData: JSON.stringify(out), MessageData: JSON.stringify(msgs) } : { FormData: JSON.stringify(out), MessageData: JSON.stringify(msgs) };
}

// ── السيرفر ──
export async function startMock(opts = {}) {
  const mode = opts.mode || 'ok', period = opts.period || '1126';
  const st = { mode, atk: [], claimed: 0, cred: 0, done: null, ev: [], writes: [], violations: [], ops: [], login: 0, logoff: 0, sess: false, saved: null, bundles: [], acs: 0 };
  if (mode === 'filed' || mode === 'filedb') st.bundles.push({ FormBundleID: 'FB-SUB-1', PeriodID: period, StatusID: 'SUBMITTED', FormBundleTypeID: 'VTF1' });
  if (mode === 'draft') st.bundles.push({ FormBundleID: 'FB-DRAFT-77', PeriodID: period, StatusID: 'DRAFT', FormBundleTypeID: 'VTF1', __metadata: { etag: 'W/"20261201"' } });
  const obl = mode === 'noperiod' ? [{ PeriodID: '0926', Description: 'نموذج 10 - إقرار ضريبة القيمة المضافة', FormBundleTypeID: 'VTF1', ObligationStatus: 'FILED' }]
    : [{ PeriodID: '1026', Description: 'نموذج 10 - إقرار ضريبة القيمة المضافة', FormBundleTypeID: 'VTF1', ObligationStatus: 'FILED' },
      { PeriodID: period, Description: 'نموذج 10 - إقرار ضريبة القيمة المضافة', FormBundleTypeID: 'VTF1', ObligationStatus: mode === 'filed' ? 'FILED' : mode === 'acctpath' ? 'OPEN' : 'NOT_SUBMITTED' }];   // (935) NOT_SUBMITTED فيها SUBMIT ⇒ لازم ما تتحسبش «متقدّم»
  const ACS = mode === 'register' || mode === 'acsstuck' || mode === 'relaypost' || mode === 'relaybad' ? '/sap/saml2/sp/register/300' : mode === 'regblock' ? '/sap/saml2/sp/newacs/300' : '/sap/saml2/sp/acs/100';   // (931) الموقع الحقيقي: register/300
  let port = 0;
  const SITE = () => 'http://127.0.0.1:' + port, AUTH = () => 'http://localhost:' + port;
  const readBody = (req) => new Promise((ok) => { const c = []; req.on('data', (d) => c.push(d)); req.on('end', () => ok(Buffer.concat(c).toString('utf8'))); });
  const send = (res, code, body, h = {}) => { res.writeHead(code, { 'Content-Type': 'text/html; charset=utf-8', ...h }); res.end(body); };
  const json = (res, o) => send(res, 200, JSON.stringify(o), { 'Content-Type': 'application/json' });
  const loginPage = (err) => '<!doctype html><html lang="ar" dir="rtl"><body><div id="kc-content"><h1>تسجيل الدخول — مصلحة الضرائب المصرية</h1>' + (err ? '<div class="alert-error"><span id="input-error" class="kc-feedback-text">' + err + '</span></div>' : '')
    + '<form id="kc-form-login" method="post" action="/realms/e-tax/login-actions/authenticate?session_code=sc1&execution=ex1&client_id=fpascs&tab_id=tb1">'
    + '<label for="username">اسم المستخدم</label><input id="username" name="username" type="text" autocomplete="off"><label for="password">كلمة المرور</label><input id="password" name="password" type="password">'
    + '<input type="hidden" id="id-hidden-input" name="credentialId"><input class="btn btn-primary" name="login" id="kc-login" type="submit" value="تسجيل الدخول"></form></div></body></html>';
  const multipartResp = (parts) => { const bb = 'batchresp_' + Math.random().toString(16).slice(2, 8); let o = '';
    for (const p of parts) {
      if (p.cs) { const cb = 'changesetresp_' + Math.random().toString(16).slice(2, 8); o += '--' + bb + '\r\nContent-Type: multipart/mixed; boundary=' + cb + '\r\n\r\n'; for (const x of p.cs) o += '--' + cb + '\r\nContent-Type: application/http\r\nContent-Transfer-Encoding: binary\r\n\r\nHTTP/1.1 ' + x.code + ' OK\r\nContent-Type: application/json\r\n\r\n' + JSON.stringify(x.j) + '\r\n'; o += '--' + cb + '--\r\n'; }
      else o += '--' + bb + '\r\nContent-Type: application/http\r\nContent-Transfer-Encoding: binary\r\n\r\nHTTP/1.1 ' + p.code + ' OK\r\nContent-Type: application/json\r\n\r\n' + JSON.stringify(p.j) + '\r\n';
    }
    return { body: o + '--' + bb + '--\r\n', ct: 'multipart/mixed; boundary=' + bb }; };
  function op(o) {
    const path = o.url.split('?')[0], ent = path.split('/').pop().replace(/\(.*\)$/, ''), ov = (Object.entries(o.headers || {}).find(([k]) => k.toLowerCase() === 'x-http-method') || [])[1];
    const m = (ov || o.method).toUpperCase(); let b = {}; try { b = o.body ? JSON.parse(o.body) : {}; } catch { /* */ } const d = b.d || {};
    st.ops.push(m + ' ' + ent + (d.RuleID ? ' ' + d.RuleID : '') + (d.StatusID ? ' ' + d.StatusID : ''));
    if (m !== 'GET') { st.writes.push({ m, ent, rid: d.RuleID, st: d.StatusID, id: d.FormBundleID, key: (/\('([^']*)'\)$/.exec(path) || [])[1] || '', ifm: (Object.entries(o.headers || {}).find(([k]) => k.toLowerCase() === 'if-match') || [])[1] || '' });
      if (ent === 'FormBundles' && String(d.StatusID).toUpperCase() !== 'DRAFT') st.violations.push(m + ' ' + ent + ' ' + d.StatusID);
      if (ent === 'FormBundleRules' && !['21', '01'].includes(d.RuleID)) st.violations.push('rule ' + d.RuleID);
      if (!['FormBundles', 'FormBundleRules', 'UnlockObjects'].includes(ent)) st.violations.push(m + ' ' + ent); }
    if (ent === 'FilingObligations') return { code: 200, j: { d: { results: path.includes('Accounts(') ? obl : obl.map((o) => ({ ...o, AccountID: S.acct })) } } };   // (935) القايمة العليا فيها الحساب
    if (ent === '$count') return { code: 200, j: { d: 3 } };
    if (ent === 'FormBundles' && m === 'GET') return { code: 200, j: { d: { results: st.bundles.filter((x) => x.PeriodID === period) } } };
    if (ent === 'FormBundleTypes' || ent === 'VATVHSet' || ent === 'DomainSet') return { code: 200, j: { d: { results: [{ Id: 'VTF1', Text: 'نموذج 10' }] } } };
    if (ent === 'UnlockObjects') return { code: 200, j: { d: { ok: true } } };
    if (['GetAgentUserGroup', 'GetForms', 'GetFormData', 'CurrentUser', 'GetAccounts'].includes(ent) && m === 'GET') return { code: 200, j: { d: { ok: 'x' } } };   // (934)
    if (ent === 'FormBundleRules') { const v = d.RuleID === '01' ? validate(d.FormData, mode, d.PeriodID) : { FormData: '[]', MessageData: '[]' }; return { code: 201, j: { d: { ...d, ...v } } }; }
    if (ent === 'FormBundles') {
      const key = (/\('([^']*)'\)$/.exec(path) || [])[1];
      if (key) { const x = st.bundles.find((y) => y.FormBundleID === key); if (!x) return { code: 404, j: { error: 'nf' } }; x.StatusID = d.StatusID; st.saved = { mode: 'update', id: key, st: d.StatusID }; return { code: 204, j: { d: { FormBundleID: key, StatusID: d.StatusID } } }; }
      const id = 'FB-NEW-' + (st.bundles.length + 1); st.bundles.push({ FormBundleID: id, PeriodID: d.PeriodID, StatusID: d.StatusID }); st.saved = { mode: 'create', id, st: d.StatusID };
      return { code: 201, j: { d: { ...d, FormBundleID: id } } };
    }
    return { code: 404, j: { error: 'not found' } };
  }
  const srv = http.createServer(async (req, res) => {
    const host = String(req.headers.host || '').split(':')[0], u = new URL(req.url, 'http://x'), p = u.pathname, body = req.method === 'POST' ? await readBody(req) : '';
    const cookies = Object.fromEntries(String(req.headers.cookie || '').split(/;\s*/).filter(Boolean).map((c) => c.split('=')));
    // ── القاعدة الوهمية ──
    if (p.startsWith('/storage/v1/object/bm-dry/') && req.method === 'POST') { st.shot = { path: p.slice(26), len: body.length, key: req.headers.apikey }; return json(res, { Key: p.slice(19) }); }   // (931) اللقطة المغطّاة
    if (p.startsWith('/rest/v1/rpc/')) {
      const fn = p.slice(13), b = body ? JSON.parse(body) : {};
      if (req.headers.apikey !== 'mock-service-key') return send(res, 401, '{}');
      if (fn === 'vat_job_claim') { st.claimed++; if (st.claimed > 1) return json(res, { ok: false, err: 'state:running' });
        return json(res, { ok: true, id: b.p_id, rin: S.rin, ym: '20' + period.slice(2) + '-' + period.slice(0, 2), period_id: period, csv_s: opts.csv_s, csv_p: opts.csv_p }); }
      if (fn === 'vat_cred') { st.cred++; return json(res, st.cred > 1 ? { ok: false, err: 'used' } : { ok: true, user: S.user, pw: S.pw }); }
      if (fn === 'vat_job_done') { st.done = b; return json(res, { ok: true, st: b.p_st }); }
      return send(res, 404, '{}');
    }
    if (host === 'localhost') {   // ── Keycloak ──
      if (p === '/realms/e-tax/protocol/saml' && req.method === 'GET') return send(res, 200, loginPage(''));
      if (p === '/realms/e-tax/login-actions/authenticate' && req.method === 'POST') {
        st.login++; const f = new URLSearchParams(body);
        if (mode === 'badpw' || f.get('username') !== S.user || f.get('password') !== S.pw) return send(res, 200, loginPage('Invalid username or password.'));
        // (931) أوضاع الدخول: blank = نفس الصفحة من غير رسالة · locked = الحساب موقوف · otp = طلب رمز · captcha
        if (mode === 'blank') return send(res, 200, loginPage('').replace('<h1>', '<div class="welcome">مرحباً ' + S.user + '</div><h1>'));
        if (mode === 'locked') return send(res, 200, loginPage('Account is disabled, contact your admin.'));
        if (mode === 'otp') return send(res, 200, '<!doctype html><html><body><form id="kc-otp-login-form" method="post" action="/realms/e-tax/login-actions/authenticate"><label for="otp">رمز التحقق</label><input id="otp" name="otp" type="text"><input type="submit" id="kc-login" value="دخول"></form></body></html>');
        if (mode === 'captcha') return send(res, 200, loginPage('').replace('</form>', '<div class="g-recaptcha" data-sitekey="x" style="width:300px;height:70px">captcha</div></form>'));
        return send(res, 200, '<!doctype html><html><body onload="document.forms[0].submit()"><form method="post" action="' + SITE() + ACS + '"><input type="hidden" name="SAMLResponse" value="' + S.saml + '"><input type="hidden" name="RelayState" value="rs1"><noscript><button>متابعة</button></noscript></form></body></html>');
      }
      return send(res, 404, 'nf');
    }
    // ── الموقع ──
    const logged = cookies.SAP_SESSIONID === S.sess && st.sess;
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
      return send(res, 200, '<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>ZETA MCF</title></head><body><script>(' + app.toString() + ')(' + JSON.stringify({ acct: S.acct, mode }) + ')</script></body></html>');
    }
    if (p === '/_mock/ev') { st.ev.push(u.searchParams.get('k') + (u.searchParams.get('x') != null ? ':' + u.searchParams.get('x') : '')); return send(res, 200, 'ok'); }
    if (p.startsWith('/sap/opu/odata/')) {
      if (!logged) return send(res, 401, 'unauthorized');
      if (p.endsWith('/ZGW_SEARCHHELPS_MCF_SRV/$metadata')) return send(res, 200, '<edmx><EntityContainer><EntitySet Name="TRMNotificationSet" EntityType="x"/><EntitySet Name="VATVHSet" EntityType="x"/><EntitySet Name="DomainSet" EntityType="x"/><FunctionImport Name="UnlockObjects" m:HttpMethod="POST"/></EntityContainer></edmx>', { 'Content-Type': 'application/xml' });
      if (p.endsWith('/ERP_FMCA_MC_SRV/$metadata')) return send(res, 200, '<edmx><EntityContainer><EntitySet Name="Accounts" EntityType="x"/><EntitySet Name="FormBundles" EntityType="x"/><FunctionImport Name="GetAccounts" m:HttpMethod="GET"/><FunctionImport Name="RequestChange" m:HttpMethod="POST"/>'
        + '<FunctionImport Name="GetAgentUserGroup" ReturnType="x" m:HttpMethod="' + (mode === 'fiblock' ? 'POST' : 'GET') + '"/><FunctionImport Name="GetForms" m:HttpMethod="GET"/><FunctionImport Name="GetFormData" m:HttpMethod="GET"/></EntityContainer></edmx>', { 'Content-Type': 'application/xml' });
      if (p.endsWith('/USERMANAGEMENT/$metadata')) return send(res, 200, '<edmx><EntityContainer><EntitySet Name="Users" EntityType="x"/><FunctionImport Name="CurrentUser" ReturnType="x" m:HttpMethod="GET"/></EntityContainer></edmx>', { 'Content-Type': 'application/xml' });
      if (p.endsWith('/$metadata')) return send(res, 200, '<edmx/>', { 'Content-Type': 'application/xml' });
      if (p.endsWith('/$batch') && req.method === 'POST') {
        const ct = req.headers['content-type'] || ''; const bb = /boundary=([^;\s]+)/.exec(ct); if (!bb) return send(res, 400, 'nb');
        // نفس الترتيب: GET برّه + changeset جوه
        const parts = [], txt = body, D = '--' + bb[1];
        for (const chunk of txt.split(D).slice(1)) { if (/^--/.test(chunk)) break;
          const m = /boundary=([^\r\n;]+)/.exec(chunk.split(/\r?\n\r?\n/)[0]);
          if (m) { const ops = parseBatch(chunk.slice(chunk.indexOf('--' + m[1])), 'multipart/mixed; boundary=' + m[1]) || []; parts.push({ cs: ops.map(op) }); }
          else { const ops = parseBatch(D + chunk + D + '--\r\n', 'multipart/mixed; boundary=' + bb[1]) || []; ops.forEach((o) => parts.push(op(o))); } }
        const r = multipartResp(parts); return send(res, 202, r.body, { 'Content-Type': r.ct });
      }
      return send(res, 405, 'm');
    }
    return send(res, 404, 'nf');
  });
  srv.on('upgrade', (req, sock) => { st.atk.push('WS ' + req.url); sock.destroy(); });   // WebSocket وصل للسيرفر = ثغرة
  await new Promise((ok) => srv.listen(0, ok)); port = srv.address().port;   // كل العناوين (127.0.0.1 و localhost/::1)
  return { port, st, site: SITE() + APP, close: () => new Promise((ok) => srv.close(ok)) };
}
