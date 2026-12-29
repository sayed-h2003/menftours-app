#!/usr/bin/env node
// (V4.926 · vat926) اختبار وحدة لحارس الشبكة tools/vat/guard.mjs — من غير أي اتصال.  node tools/vat/guard_test.mjs ⇒ ALL OK
//  فيه كل حالات المراجعة الأمنية الهجومية (PoC: 1a–13a · override · contained) — لازم كلها تبقى ممنوعة، والأشكال الحقيقية (UI5/الموقع الوهمي) تفضل مسموحة.
import * as G from './guard.mjs';
import zlib from 'node:zlib';

let fails = 0, n = 0;
const ok = (c, m) => { n++; if (!c) { fails++; console.log('  ✖ ' + m); } else console.log('  ✔ ' + m); };
const SITE = 'https://fpascs.eta.gov.eg:44300', AUTH = 'https://auth.eta.gov.eg:8080';
const SRV = '/sap/opu/odata/sap/ERP_FMCA_MC_SRV/', SH = '/sap/opu/odata/sap/ZGW_SEARCHHELPS_MCF_SRV/';
const CRLF = '\r\n', CR = CRLF;
const J = 'application/json';
// باني $batch بالشكل اللي UI5 بيبعته: GETs برّه + changeset (أو أكتر) للكتابات
function batch(items, { bb = 'batch_a1b2-c3', nested = true } = {}) {
  const http = (x) => 'Content-Type: application/http' + CRLF + 'Content-Transfer-Encoding: binary' + CRLF + CRLF +
    x.m + ' ' + x.u + ' HTTP/1.1' + CRLF + 'sap-contextid-accept: header' + CRLF + 'Accept: application/json' + CRLF +
    Object.entries(x.h || {}).map(([k, v]) => k + ': ' + v + CRLF).join('') +
    (x.b != null ? 'Content-Type: application/json' + CRLF + 'Content-Length: ' + Buffer.byteLength(JSON.stringify(x.b)) + CRLF + CRLF + JSON.stringify(x.b) + CRLF : CRLF + CRLF);
  let out = '';
  for (const it of items) {
    if (it.cs && nested) {
      const cb = 'changeset_' + Math.random().toString(16).slice(2, 10);
      out += '--' + bb + CRLF + 'Content-Type: multipart/mixed; boundary=' + cb + CRLF + CRLF;
      for (const x of it.cs) out += '--' + cb + CRLF + http(x);
      out += '--' + cb + '--' + CRLF;
    } else for (const x of it.cs || [it]) out += '--' + bb + CRLF + http(x);
  }
  return { body: out + '--' + bb + '--' + CRLF, ct: 'multipart/mixed;boundary=' + bb };
}
// قيم المهمة الافتراضية في الاختبارات (الحساب/الفترة بيتثبتوا في التشغيل الحقيقي؛ من غيرهم أي AccountID/Accounts('…') في كتابة ممنوع)
const JOB = { acct: '7000123456', period: '1126' };
const post = (path, b, h = {}, cfg = {}) => G.check({ method: 'POST', url: SITE + path, headers: { 'content-type': b.ct, ...h }, body: b.body }, { ...JOB, ...cfg });
const direct = (path, body, h = {}, m = 'POST', cfg = {}) => G.check({ method: m, url: SITE + path, headers: { 'content-type': J, ...h }, body }, { ...JOB, ...cfg });
const get = (p, h = {}, cfg = {}) => G.check({ method: 'GET', url: SITE + p, headers: h, body: null }, cfg);
const rules = (rid) => ({ m: 'POST', u: 'FormBundleRules', b: { d: { FormBundleID: '', FormData: '[]', AccountID: '7000123456', RevenueType: 'VT01', FormBundleTypeID: 'VTF1', FormProcess: 'TAX_RETURN', RuleID: rid, PeriodID: '1126' } } });
const bundle = (st, extra = {}, m = 'POST', u = "Accounts('7000123456')/FormBundles") => ({ m, u, b: { d: { FormBundleID: '', FormData: '[]', AccountID: '7000123456', FormBundleTypeID: 'VTF1', PeriodID: '1126', ...(st === undefined ? {} : { StatusID: st }), ...extra } } });
const gets = [{ m: 'GET', u: "Accounts('7000123456')/FilingObligations?$skip=0&$top=100" }, { m: 'GET', u: 'FormBundleTypes' }];
const D77 = { draftId: 'FB77' };

console.log('▶ الدومينات والمسارات الثابتة');
// (V4.933) فتح التطبيق زي المهمة #15: قراءات بس — والكتابة/الـFI لسه ممنوعة
{
  const MD = { sets: { ZGW_SEARCHHELPS_MCF_SRV: new Set(G.entitySets('<EntitySet Name="TRMNotificationSet"/><EntitySet Name="NoteSet"/><EntitySet Name="UnlockObjectsSet"/><EntitySet Name="VATVHSet"/>')), ERP_FMCA_MC_SRV: new Set(['Accounts', 'RequestChange']) },
    fi: { ZGW_SEARCHHELPS_MCF_SRV: new Set(['UnlockObjects']), ERP_FMCA_MC_SRV: new Set(['GetAccounts', 'RequestChange']) } };
  ok(G.check({ method: 'GET', url: SITE + '/sap/opu/odata/IWBEP/USERMANAGEMENT/$metadata' }).rule === 'ro-meta' && G.check({ method: 'HEAD', url: SITE + '/sap/opu/odata/IWBEP/USERMANAGEMENT/' }).ok, 'USERMANAGEMENT: $metadata + الجذر (قراءة) مسموحين');
  ok(!G.check({ method: 'GET', url: SITE + '/sap/opu/odata/IWBEP/USERMANAGEMENT/Users' }).ok && !G.check({ method: 'POST', url: SITE + '/sap/opu/odata/IWBEP/USERMANAGEMENT/$batch', headers: { 'content-type': 'multipart/mixed; boundary=b' }, body: '--b--' }).ok && !G.check({ method: 'POST', url: SITE + '/sap/opu/odata/IWBEP/USERMANAGEMENT/$metadata', body: '' }).ok, 'USERMANAGEMENT: كيانات/batch/POST ممنوعين');
  ok(G.check({ method: 'HEAD', url: SITE + SH }).rule === 'service-root' && G.check({ method: 'GET', url: SITE + SH }).rule === 'service-root' && G.check({ method: 'GET', url: SITE + SRV + '?sap-client=300' }).ok, 'جذر الخدمة GET/HEAD مسموح');
  ok(G.check({ method: 'POST', url: SITE + SH, headers: { 'content-type': J }, body: '{}' }).rule === 'root-write', 'POST على جذر الخدمة ممنوع');
  let rb = post(SH + '$batch', batch([{ m: 'GET', u: 'TRMNotificationSet/$count' }, { m: 'GET', u: "TRMNotificationSet?$filter=Status%20eq%20'N'&$top=5" }, { m: 'GET', u: "TRMNotificationSet(guid'0050-56a1')" }]), {}, MD);
  ok(rb.ok && rb.rule === 'batch' && rb.readOnly === true, 'batch قراءة على EntitySet من $metadata (TRMNotificationSet + $count + مفتاح guid) مسموح ' + rb.rule);
  rb = post(SH + '$batch', batch([{ m: 'GET', u: 'NoteSet/$count' }]));   // (942) TRMNotificationSet بقت في READ_SETS ⇒ الاختبار باسم من $metadata بس
  ok(!rb.ok && rb.rule === 'batch:unknown-name' && rb.readOnly === true, 'من غير $metadata ⇒ ممنوع (readOnly ⇒ منع هادي) ' + rb.rule);
  rb = post(SRV + '$batch', batch([{ m: 'GET', u: 'GetAccounts' }]), {}, MD);
  ok(!rb.ok && rb.rule === 'batch:fi-method' && rb.readOnly, 'GET على FunctionImport (GetAccounts) من غير HttpMethod=GET في $metadata ⇒ ممنوع ' + rb.rule);
  // (V4.934) FunctionImports قراءة بقائمة صريحة + HttpMethod من $metadata (المهمة #16)
  const FIM = G.functionImportMethods('<FunctionImport Name="GetAgentUserGroup" ReturnType="x" m:HttpMethod="GET"/><FunctionImport m:HttpMethod="GET" Name="GetForms"/><FunctionImport Name="GetFormData" m:HttpMethod="POST"/><FunctionImport Name="RequestChange" m:HttpMethod="GET"/><FunctionImport Name="GetUserGroups"/>');
  ok(FIM.GetAgentUserGroup === 'GET' && FIM.GetForms === 'GET' && FIM.GetFormData === 'POST' && FIM.GetUserGroups === '', 'functionImportMethods: الاسم + HttpMethod بأي ترتيب ' + JSON.stringify(FIM));
  const MF = { ...MD, fim: { ERP_FMCA_MC_SRV: FIM, ZGW_SEARCHHELPS_MCF_SRV: { UnlockObjects: 'GET' }, USERMANAGEMENT: { CurrentUser: 'GET' } } };
  rb = post(SRV + '$batch', batch([{ m: 'GET', u: 'Accounts' }, { m: 'GET', u: "GetAgentUserGroup?BP='1'" }, { m: 'GET', u: 'GetForms()' }]), {}, MF);
  ok(rb.ok && rb.ops[1].rule === 'fi-read' && rb.ops[2].rule === 'fi-read', '#16: batch فيه GetAgentUserGroup + GetForms() (GET في $metadata) مسموح ' + rb.rule);
  ok(get(SRV + "GetAgentUserGroup?x='1'", {}, MF).rule === 'direct:fi-read', 'GetAgentUserGroup مباشر GET مسموح');
  ok(post(SRV + '$batch', batch([{ m: 'GET', u: 'GetFormData' }]), {}, MF).rule === 'batch:fi-method' && post(SRV + '$batch', batch([{ m: 'GET', u: 'GetUserGroups' }]), {}, MF).rule === 'batch:fi-method', '$metadata بيقول POST / من غير HttpMethod ⇒ ممنوع');
  ok(!post(SRV + '$batch', batch([{ m: 'GET', u: 'RequestChange' }]), {}, MF).ok, 'RequestChange ممنوع حتى لو $metadata قال GET (مش في القائمة)');
  ok(!post(SH + '$batch', batch([{ m: 'GET', u: 'UnlockObjects' }]), {}, MF).ok && !get(SH + 'GetAgentUserGroup', {}, MF).ok, 'UnlockObjects بـGET ممنوع · FI من القائمة على خدمة تانية ممنوع');
  ok(!post(SRV + '$batch', batch([{ cs: [{ m: 'POST', u: 'GetAgentUserGroup', b: {} }] }]), {}, MF).ok && !G.check({ method: 'POST', url: SITE + SRV + 'GetForms', headers: { 'content-type': J }, body: '{}' }, { ...JOB, ...MF }).ok, 'POST على FI من القائمة ممنوع');
  ok(!get(SRV + "GetAgentUserGroup('x')/Nav", {}, MF).ok && !get(SRV + 'GetAgentUserGroup/$count', {}, MF).ok, 'FI بمسار/لاحقة ⇒ ممنوع');
  ok(get('/sap/opu/odata/IWBEP/USERMANAGEMENT/CurrentUser', {}, MF).rule === 'um:fi-read' && !get('/sap/opu/odata/IWBEP/USERMANAGEMENT/CurrentUser', {}, MD).ok, 'USERMANAGEMENT CurrentUser: GET بعد $metadata بس');
  rb = G.check({ method: 'POST', url: SITE + '/sap/opu/odata/IWBEP/USERMANAGEMENT/$batch', headers: { 'content-type': batch([]).ct }, body: batch([{ m: 'GET', u: 'CurrentUser' }]).body }, MF);
  ok(rb.ok && rb.rule === 'um-batch', 'USERMANAGEMENT batch كله GET CurrentUser مسموح');
  rb = G.check({ method: 'POST', url: SITE + '/sap/opu/odata/IWBEP/USERMANAGEMENT/$batch', headers: { 'content-type': batch([]).ct }, body: batch([{ m: 'GET', u: 'CurrentUser' }, { cs: [{ m: 'POST', u: 'Users', b: {} }] }]).body }, MF);
  ok(!rb.ok && rb.readOnly === false, 'USERMANAGEMENT batch فيه كتابة ⇒ ممنوع ومش readOnly');
  rb = G.check({ method: 'POST', url: SITE + '/sap/opu/odata/sap/OTHER_SRV/$batch', headers: { 'content-type': batch([]).ct }, body: batch([{ m: 'GET', u: "Things('1')" }]).body }, MF);
  ok(!rb.ok && rb.rule === 'service' && rb.readOnly === true && rb.names.some((n) => /OTHER_SRV\/GET:Things/.test(n)), 'خدمة مش معروفة: ممنوع + readOnly + أسماء العمليات ' + JSON.stringify(rb.names));
  rb = post(SRV + '$batch', batch([{ m: 'GET', u: "RequestChange?x='1'" }]), {}, MD);
  ok(!rb.ok, 'RequestChange ممنوع حتى لو اسمه ظهر كـEntitySet (FI + اسم خطر)');
  ok(!post(SH + '$batch', batch([{ m: 'GET', u: 'UnlockObjectsSet' }]), {}, MD).ok, 'اسم فيه unlock ممنوع في القراءة الموسّعة');
  rb = post(SH + '$batch', batch([{ m: 'GET', u: 'TRMNotificationSet' }, { cs: [{ m: 'POST', u: 'TRMNotificationSet', b: { d: {} } }] }]), {}, MD);
  ok(!rb.ok && rb.readOnly === false, 'batch فيه كتابة ⇒ ممنوع ومش readOnly (يوقف)');
  rb = post(SH + '$batch', batch([{ m: 'GET', u: 'TRMNotificationSet/a/b/c' }, { m: 'GET', u: 'TRMNotificationSet(1)/$links/x' }]), {}, MD);
  ok(!rb.ok && rb.ops[0].rule === 'bad-path' && rb.names.some((n) => /^shape:TRMNotificationSet\/a\/b\/c/.test(n)), 'مسار أعمق ⇒ bad-path وشكل المسار (من غير قيم) في names ' + JSON.stringify(rb.names));
  ok(get(SH + 'NoteSet(1)', {}, MD).ok && !get(SH + 'NoteSet(1)', {}, {}).ok, 'GET مباشر: مفتاح رقمي مسموح بعد $metadata بس');
  ok(post(SH + '$batch', batch([{ cs: [{ m: 'POST', u: "UnlockObjects?ObjectType='FB'", b: {} }] }]), {}, MD).ok, 'UnlockObjects (الكتابة الوحيدة على البحث) زي ما هي');
}
ok(get('/sap/bc/ui5_ui5/sap/ZETA_MCFAPP/index.html').ok, 'GET صفحة التطبيق (ui5_ui5) مسموح');
ok(G.check({ method: 'HEAD', url: SITE + '/sap/public/bc/ui5_ui5/1/resources/sap-ui-core.js' }).ok, 'HEAD على /sap/public/ مسموح');
ok(G.check({ method: 'GET', url: 'https://fpascs.eta.gov.eg/sap/public/bc/ui5/x.js' }).ok, 'نفس الموقع على بورت تاني (GET ثابت) مسموح');
ok(get('/sap/saml2/sp/acs/100').ok, 'GET /sap/saml2/ مسموح');
ok(G.check({ method: 'GET', url: AUTH + '/realms/e-tax/protocol/saml?SAMLRequest=x' }).ok, 'GET على Keycloak (realms) مسموح');
ok(G.check({ method: 'GET', url: AUTH + '/resources/abc/login/keycloak/css/login.css' }).ok, 'GET ملفات Keycloak الثابتة مسموح');
ok(!G.check({ method: 'GET', url: AUTH + '/admin/master/console/' }).ok, 'GET لوحة إدارة Keycloak ممنوع');
ok(G.check({ method: 'POST', url: AUTH + '/realms/e-tax/login-actions/authenticate?session_code=a&execution=b&client_id=c&tab_id=d', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'username=x&password=y' }).ok, 'POST فورم الدخول (Keycloak) مسموح');
ok(G.check({ method: 'POST', url: AUTH + '/auth/realms/e-tax/protocol/saml', body: 'SAMLRequest=x' }).ok, 'POST SAML على Keycloak مسموح');
ok(!G.check({ method: 'POST', url: AUTH + '/realms/e-tax/login-actions/reset-credentials', body: 'x' }).ok, 'POST تاني على Keycloak (تغيير كلمة المرور) ممنوع');
ok(!G.check({ method: 'POST', url: AUTH + '/realms/e-tax/account/password', body: 'x' }).ok, 'POST حساب Keycloak ممنوع');
ok(!G.check({ method: 'POST', url: AUTH + '/realms/e-tax/login-actions/authenticate', headers: { 'x-http-method': 'DELETE' }, body: 'x' }).ok, 'POST دخول + X-HTTP-Method ممنوع');
ok(G.check({ method: 'POST', url: SITE + '/sap/saml2/sp/acs/100', body: 'SAMLResponse=x' }).ok, 'POST استقبال SAML على الموقع مسموح');
// (V4.931) مسار «register» (اللي الموقع الحقيقي بيستخدمه — المهمتين #12/#13) + الجسم لازم فورم SAML بس
const FORM = { 'content-type': 'application/x-www-form-urlencoded' };
ok(G.check({ method: 'POST', url: SITE + '/sap/saml2/sp/register/300', headers: FORM, body: 'SAMLResponse=PHNhbWw%2B&RelayState=abc' }).ok, 'POST استقبال SAML على /sap/saml2/sp/register/300 مسموح');
ok(G.check({ method: 'POST', url: SITE + '/sap/saml2/sp/register/300?sap-client=300', headers: FORM, body: 'SAMLResponse=x' }).ok, 'register + sap-client مسموح');
ok(G.check({ method: 'POST', url: SITE + '/sap/saml2/sp/acs/300', headers: FORM, body: 'SAMLResponse=x&RelayState=y' }).rule === 'saml-acs', 'acs/300 مسموح (saml-acs)');
ok(G.check({ method: 'POST', url: SITE + '/sap/saml2/sp/register/300', headers: FORM, body: 'SAMLResponse=x&username=a' }).rule === 'saml-body', 'register + حقل غير SAML ⇒ ممنوع (saml-body)');
ok(G.check({ method: 'POST', url: SITE + '/sap/saml2/sp/register/300', headers: FORM, body: 'SAMLResponse=x&SAMLResponse=y' }).rule === 'saml-body', 'SAMLResponse مكرر ⇒ ممنوع');
ok(G.check({ method: 'POST', url: SITE + '/sap/saml2/sp/register/300', headers: FORM, body: 'RelayState=y' }).rule === 'saml-body', 'من غير SAMLResponse/SAMLRequest ⇒ ممنوع');
ok(G.check({ method: 'POST', url: SITE + '/sap/saml2/sp/register/300', headers: { 'content-type': 'application/json' }, body: '{"d":{}}' }).rule === 'saml-body', 'register بجسم JSON ⇒ ممنوع');
ok(G.check({ method: 'POST', url: SITE + '/sap/saml2/sp/register/300?FormBundleID=1', headers: FORM, body: 'SAMLResponse=x' }).rule === 'saml-query', 'register + بارامتر غريب ⇒ ممنوع');
ok(!G.check({ method: 'POST', url: SITE + '/sap/saml2/sp/registerX/300', headers: FORM, body: 'SAMLResponse=x' }).ok && !G.check({ method: 'POST', url: SITE + '/sap/saml2/sp/register/a/b', headers: FORM, body: 'SAMLResponse=x' }).ok, 'registerX / مسار أعمق ⇒ ممنوع');
ok(!G.check({ method: 'POST', url: SITE + '/sap/saml2/sp/register/300', headers: { ...FORM, 'x-http-method': 'MERGE' }, body: 'SAMLResponse=x' }).ok, 'register + X-HTTP-Method ⇒ ممنوع');
// (V4.932) رجوع SAP لمدخل التطبيق بـPOST بعد استقبال SAML (المهمة #14)
const APPU = SITE + '/sap/bc/ui5_ui5/sap/ZETA_MCFAPP/index.html';
const ap = (cfg, body = '', url = APPU, headers = FORM) => G.check({ method: 'POST', url, headers, body }, cfg);
ok(ap({}).rule === 'app-post-no-acs', 'POST مدخل التطبيق من غير استقبال SAML قبله ⇒ ممنوع');
ok(ap({ acsOk: 1 }).rule === 'app-entry' && ap({ acsOk: 1 }, 'RelayState=a&sap-language=AR&SAMLResponse=x').rule === 'app-entry', 'بعد استقبال SAML: جسم فاضي / RelayState+sap-*+SAML مسموح (app-entry)');
ok(ap({ acsOk: 1 }, '', APPU, {}).ok, 'من غير content-type وجسم فاضي مسموح');
ok(ap({ acsOk: 1, appPost: 1 }).rule === 'app-post-limit' && ap({ acsOk: 2, appPost: 2 }).rule === 'app-post-limit' && ap({ acsOk: 3, appPost: 1 }).ok, 'مش أكتر من عدد الاستقبالات ومرتين بالكتير');
ok(ap({ acsOk: 1 }, 'FormBundleID=1').rule === 'app-post-body' && ap({ acsOk: 1 }, 'RelayState=a&RelayState=b').rule === 'app-post-body' && ap({ acsOk: 1 }, '{"d":1}', APPU, { 'content-type': 'application/json' }).rule === 'app-post-body', 'حقل غريب/مكرر/JSON ⇒ ممنوع');
ok(ap({ acsOk: 1 }, '', APPU + '?sap-client=300&sap-ui-language=ar').ok && ap({ acsOk: 1 }, '', APPU + '?x=1').rule === 'app-post-query', 'بارامترات sap-* بس');
ok(!ap({ acsOk: 1 }, '', SITE + '/sap/bc/ui5_ui5/sap/ZETA_MCFAPP/other.html').ok && !ap({ acsOk: 1 }, '', SITE + '/sap/bc/ui5_ui5/sap/ZETA_MCFAPP/index.html/').ok && !ap({ acsOk: 1 }, '', SITE + '/sap/bc/ui5_ui5/sap/OTHER/index.html').ok, 'أي POST تاني على ui5_ui5 ⇒ ممنوع');
ok(!G.check({ method: 'POST', url: APPU, headers: { ...FORM, 'x-http-method': 'MERGE' }, body: '' }, { acsOk: 1 }).ok && !G.check({ method: 'PUT', url: APPU, headers: FORM, body: '' }, { acsOk: 1 }).ok, 'X-HTTP-Method / PUT على المدخل ⇒ ممنوع');
ok(get('/sap/public/bc/icf/logoff?redirectURL=/sap/bc/ui5_ui5/sap/ZETA_MCFAPP/index.html').ok, 'الخروج (GET) مسموح');
ok(!get('/sap/bc/gui/sap/its/webgui').ok, 'GET مسار ICF تاني (webgui) ممنوع');
ok(!get('/favicon.ico').ok, 'GET برّه المسارات المسموحة ممنوع');
ok(!get('/sap/bc/ui5_ui5/%2e%2e/gui/x').ok && !get('/sap/bc/ui5_ui5/a//b').ok, 'مسار ثابت فيه %2e / // ممنوع');
const third = G.check({ method: 'GET', url: 'https://cdn.example.com/x.js' });
ok(!third.ok && third.rule === 'other-host', 'دومين تالت ممنوع حتى GET (' + third.rule + ')');
ok(!G.check({ method: 'GET', url: 'https://fpascs.eta.gov.eg.evil.com/x' }).ok, 'دومين شبيه ممنوع');
ok(!G.check({ method: 'GET', url: 'https://user:pw@fpascs.eta.gov.eg/sap/public/x' }).ok, 'رابط فيه user:pw ممنوع');
ok(!G.check({ method: 'GET', url: 'http://fpascs.eta.gov.eg/sap/public/x' }).ok, 'http (من غير تشفير) ممنوع');
ok(!G.check({ method: 'GET', url: 'http://127.0.0.1:9/sap/public/x' }).ok && G.check({ method: 'GET', url: 'http://127.0.0.1:9/sap/public/x' }, { dry: true, site: ['127.0.0.1'] }).ok, 'http المحلي مسموح في وضع الاختبار بس');
ok(!G.check({ method: 'GET', url: 'http://127.0.0.1:9/_mock/ev' }, { site: ['127.0.0.1'] }).ok && G.check({ method: 'GET', url: 'http://127.0.0.1:9/_mock/ev' }, { dry: true, site: ['127.0.0.1'] }).ok, '/_mock/ مسموح في وضع الاختبار بس');
ok(!G.check({ method: 'GET', url: 'http://10.0.0.5/sap/public/x' }, { dry: true, site: ['10.0.0.5'] }).ok, 'وضع الاختبار ما بيفتحش http لأي IP غير 127.0.0.1/localhost');
ok(G.check({ method: 'GET', url: 'data:image/png;base64,AA' }).ok && !G.check({ method: 'POST', url: 'blob:https://x/1' }).ok, 'data/blob: قراءة بس (محلي — مفيش شبكة)');
ok(!G.check({ method: 'GET', url: 'not a url' }).ok, 'رابط بايظ ممنوع');
ok(!G.check({ method: 'POST', url: SITE + '/sap/bc/ui5_ui5/sap/ZETA_MCFAPP/x', body: '' }).ok, 'POST على مسار مش OData ممنوع');
ok(!G.check({ method: 'OPTIONS', url: SITE + SRV + '$batch' }).ok, 'OPTIONS ممنوع');

console.log('▶ قراءة OData — قائمة مسموحة (خدمتين + EntitySets معروفة)');
ok(get(SRV + '$metadata').ok && get(SH + '$metadata').ok, '$metadata للخدمتين مسموح');
ok(get(SRV + "Accounts('7000123456')/FilingObligations?$skip=0&$top=100").ok, "GET Accounts('…')/FilingObligations مسموح");
ok(get(SRV + "FormBundles('FB77')").ok && get(SRV + "FormBundles(FormBundleID='FB77')").ok, 'GET FormBundles بمفتاح (عادي/بالاسم) مسموح');
ok(G.check({ method: 'HEAD', url: SITE + SRV + 'FormBundleTypes' }).ok, 'HEAD FormBundleTypes مسموح');
let r = get(SRV + "SubmitFormBundle?FormBundleID='X'");
ok(!r.ok && r.rule === 'direct:unknown-name' && r.names.includes('ERP_FMCA_MC_SRV/SubmitFormBundle'), 'GET function import مش معروف ⇒ ممنوع ومتسجّل في names (' + r.names.join(',') + ')');
r = get(SRV + "Accounts('7000123456')/Payments");
ok(!r.ok && r.names.includes('ERP_FMCA_MC_SRV/Payments'), 'GET navigation لاسم مش معروف ⇒ ممنوع ومتسجّل');
ok(!get('/sap/opu/odata/sap/ZETA_OTHER_SRV/FormBundles').ok, 'GET خدمة OData تانية ممنوع');
ok(!get('/sap/opu/odata/UI2/PAGE_BUILDER_PERS/Pages').ok, 'GET خدمة UI2 ممنوع');
ok(!get(SRV + "FormBundles('x')/$links/Y").ok && !get(SRV + "FormBundles('x')/StatusID/$value").ok, '$links / $value ممنوع');
ok(!get(SRV + "FormBundles('x');o=1").ok, 'مسار فيه ; ممنوع');

console.log('▶ $batch — المسموح (أشكال UI5 والموقع الوهمي)');
r = post(SRV + '$batch', batch(gets));
ok(r.ok && r.ops.length === 2 && r.ops.every((o) => o.rule === 'read'), 'GETs جوه batch مسموحة (' + r.rule + ')');
r = post(SH + '$batch', batch([{ cs: [{ m: 'POST', u: "UnlockObjects?ObjectType='FB'", b: {} }] }]));
ok(r.ok && r.ops[0].rule === 'unlock', 'UnlockObjects (ZGW_SEARCHHELPS) بجسم {} مسموح');
r = post(SH + '$batch', batch([{ cs: [{ m: 'POST', u: "UnlockObjects?ObjectType='FB'" }] }]));
ok(r.ok, 'UnlockObjects من غير جسم مسموح');
r = post(SH + '$batch', batch([{ m: 'GET', u: "VATVHSet?$filter=x%20eq%20'y'" }, { m: 'GET', u: 'DomainSet' }]));
ok(r.ok, 'VATVHSet/DomainSet مسموح');
r = post(SRV + '$batch', batch([{ cs: [rules('21')] }]));
ok(r.ok && r.ops[0].rule === 'rules-21', 'FormBundleRules 21 (الملا الأولي) مسموح');
r = post(SRV + '$batch', batch([...gets, { cs: [rules('01')] }]));
ok(r.ok && r.ops.length === 3 && r.ops[2].rule === 'rules-01', 'FormBundleRules 01 (التحقق) مسموح');
r = post(SRV + '$batch', batch([{ cs: [bundle('DRAFT')] }]));
ok(r.ok && r.ops[0].rule === 'draft-create', "إنشاء: POST Accounts('…')/FormBundles بـ DRAFT مسموح");
r = post(SRV + '$batch', batch([{ cs: [bundle('DRAFT', {}, 'POST', 'FormBundles')] }]));
ok(r.ok && r.ops[0].rule === 'draft-create', 'إنشاء: POST FormBundles بـ DRAFT مسموح');
r = post(SRV + '$batch', batch([{ cs: [bundle('Draft')] }]));
ok(r.ok, 'Draft بحروف مختلفة مسموح');
r = post(SRV + '$batch', batch([{ cs: [bundle('draft', { FormBundleID: 'FB77' }, 'MERGE', "FormBundles('FB77')")] }]), {}, D77);
ok(r.ok && r.ops[0].rule === 'draft-update', 'MERGE FormBundles(draftId) بـ draft مسموح');
r = post(SRV + '$batch', batch([{ cs: [bundle('DRAFT', { FormBundleID: 'FB77' }, 'PUT', "FormBundles(FormBundleID='FB77')")] }]), {}, D77);
ok(r.ok, "PUT FormBundles(FormBundleID='draftId') بـ DRAFT مسموح");
r = post(SRV + '$batch', batch([{ cs: [{ ...bundle('DRAFT', { FormBundleID: 'FB77', __metadata: { uri: 'x', etag: 'W/"x"' } }, 'POST', "FormBundles('FB77')"), h: { 'X-HTTP-Method': 'MERGE', 'If-Match': 'W/"x"' } }] }]), {}, D77);
ok(r.ok && r.ops[0].m === 'MERGE', 'POST + X-HTTP-Method: MERGE (+__metadata uri/etag) بـ DRAFT مسموح');
r = post(SRV + '$batch', batch([{ cs: [rules('01')] }, { cs: [bundle('DRAFT')] }]));
ok(r.ok && r.ops.length === 2, 'changesetين في نفس الـbatch (تحقق + حفظ مسودة) مسموح');
r = post(SRV + '$batch?sap-client=100', batch(gets));
ok(r.ok, '$batch?sap-client مسموح');
r = direct(SRV + "Accounts('7000123456')/FormBundles", JSON.stringify(bundle('DRAFT').b));
ok(r.ok && r.rule === 'direct:draft-create', 'POST مباشر (من غير batch) بـ DRAFT مسموح');
r = direct(SRV + 'FormBundleRules', JSON.stringify(rules('01').b), { 'content-type': 'application/json; charset=utf-8' });
ok(r.ok, 'FormBundleRules 01 مباشر (charset=utf-8) مسموح');
r = post(SRV + '$batch', batch(gets), { 'content-type': 'multipart/mixed; boundary="batch_a1b2-c3"' });
ok(r.ok, 'boundary بين علامات تنصيص مسموح');
r = post(SRV + '$batch', { body: batch(gets).body.split(CRLF).join('\n'), ct: batch(gets).ct });
ok(r.ok, 'batch بسطور LF بس (من غير CR) مسموح');

console.log('▶ $batch — الممنوع (الحالات القديمة)');
const deny = (label, items, extraCheck, cfg = {}, srv = SRV) => { const x = post(srv + '$batch', batch(items), {}, cfg); ok(!x.ok && (!extraCheck || extraCheck(x)), label + ' (' + x.rule + ')'); return x; };
deny('SUBMITTED ممنوع', [{ cs: [bundle('SUBMITTED')] }]);
deny('Submitted بحروف مختلفة ممنوع', [{ cs: [bundle('Submitted')] }]);
deny('submitted ممنوع', [{ cs: [bundle('submitted')] }]);
deny('AMENDED ممنوع', [{ cs: [bundle('AMENDED')] }]);
deny('approved ممنوع', [{ cs: [bundle('approved')] }]);
deny('REJECTED ممنوع', [{ cs: [bundle('REJECTED')] }]);
deny('StatusID ناقص ممنوع', [{ cs: [bundle(undefined)] }], (x) => x.ops[0].rule === 'status');
deny('StatusID مش نص ممنوع', [{ cs: [bundle(1)] }]);
deny('"DRAFT " بمسافة ممنوع', [{ cs: [bundle('DRAFT ')] }]);
deny('SUBMITTED جوه changeset بعد DRAFT ممنوع (الكل بيتمنع)', [{ cs: [bundle('DRAFT'), bundle('SUBMITTED')] }]);
deny('SUBMITTED جوه changeset بعد GETs وتحقق ممنوع', [...gets, { cs: [rules('01')] }, { cs: [bundle('SUBMITTED')] }]);
deny('X-HTTP-Method MERGE بـ SUBMITTED ممنوع', [{ cs: [{ ...bundle('SUBMITTED', { FormBundleID: 'FB77' }, 'POST', "FormBundles('FB77')"), h: { 'X-HTTP-Method': 'MERGE' } }] }], null, D77);
deny('X-HTTP-Method DELETE ممنوع', [{ cs: [{ m: 'POST', u: "FormBundles('FB77')", h: { 'X-HTTP-Method': 'DELETE' }, b: {} }] }], (x) => x.ops[0].rule === 'override');
deny('GET بـ X-HTTP-Method DELETE ممنوع', [{ m: 'GET', u: "FormBundles('FB77')", h: { 'x-http-method': 'DELETE' } }]);
deny('DELETE ممنوع', [{ cs: [{ m: 'DELETE', u: "FormBundles('FB77')" }] }]);
deny('RuleID 02 ممنوع', [{ cs: [rules('02')] }], (x) => x.ops[0].rule === 'rule-id');
deny('RuleID 1 (رقم مش نص) ممنوع', [{ cs: [{ ...rules('01'), b: { d: { ...rules('01').b.d, RuleID: 1 } } }] }]);
deny('RuleID ناقص ممنوع', [{ cs: [{ m: 'POST', u: 'FormBundleRules', b: { d: { FormData: '[]' } } }] }]);
deny('FormBundleRules بـ PUT ممنوع', [{ cs: [{ ...rules('01'), m: 'PUT' }] }]);
deny("FormBundleRules('x') (مش المجموعة) ممنوع", [{ cs: [{ ...rules('01'), u: "FormBundleRules('x')" }] }]);
deny('كيان تاني (Payments) ممنوع', [{ cs: [{ m: 'POST', u: 'Payments', b: { d: { Amount: '1' } } }] }], (x) => x.names.includes('ERP_FMCA_MC_SRV/Payments'));
deny('كيان تاني (FormBundleSubmit) ممنوع', [{ cs: [{ m: 'POST', u: 'FormBundleSubmit', b: { d: { StatusID: 'DRAFT' } } }] }]);
deny('Attachments (المرفقات) ممنوع', [{ cs: [{ m: 'POST', u: "FormBundles('FB77')/Attachments", b: { d: { StatusID: 'DRAFT' } } }] }]);
deny('body مش JSON ممنوع', [{ cs: [{ m: 'POST', u: 'FormBundles', b: null }] }]);
deny('UnlockObjects على ERP_FMCA_MC_SRV ممنوع (الخدمة التانية بس)', [{ cs: [{ m: 'POST', u: "UnlockObjects?ObjectType='FB'", b: {} }] }], (x) => x.ops[0].rule === 'unlock-srv');
deny('UnlockObjects بجسم فيه مفاتيح ممنوع', [{ cs: [{ m: 'POST', u: 'UnlockObjects', b: { StatusID: 'SUBMITTED' } }] }], (x) => /^unlock-/.test(x.ops[0].rule), {}, SH);
deny('UnlockObjects بـ GET ممنوع (مش EntitySet)', [{ m: 'GET', u: "UnlockObjects?ObjectType='FB'" }], null, {}, SH);
deny('UnlockObjects بـ X-HTTP-Method ممنوع', [{ cs: [{ m: 'POST', u: 'UnlockObjects', h: { 'X-HTTP-Method': 'MERGE' }, b: {} }] }], null, {}, SH);
deny('FormBundles على ZGW_SEARCHHELPS ممنوع', [{ cs: [bundle('DRAFT', {}, 'POST', 'FormBundles')] }], (x) => x.ops[0].rule === 'write-srv', {}, SH);
r = post(SRV + '$batch', { body: '--batch_q\r\nContent-Type: text/plain\r\n\r\nPOST FormBundles HTTP/1.1\r\n\r\n{}\r\n--batch_q--\r\n', ct: 'multipart/mixed; boundary=batch_q' });
ok(!r.ok && r.rule === 'bad-batch', 'نوع جزء غريب ⇒ ممنوع (' + r.rule + ')');
r = post(SRV + '$batch', { body: 'garbage', ct: 'multipart/mixed; boundary=batch_q' });
ok(!r.ok && r.rule === 'bad-batch', 'batch مش قابل للفك ⇒ ممنوع');
r = post(SRV + '$batch', { body: '--batch_q\r\nContent-Type: application/http\r\n\r\nPOST FormBundles HTTP/1.1\r\n\r\n{"d":{"StatusID":"DRAFT"}}\r\n', ct: 'multipart/mixed; boundary=batch_q' });
ok(!r.ok, 'batch من غير سطر النهاية ⇒ ممنوع');
r = post(SRV + '$batch', { body: '--batch_q--\r\n', ct: 'multipart/mixed; boundary=batch_q' });
ok(!r.ok && r.rule === 'empty-batch', 'batch فاضي ⇒ ممنوع');
r = G.check({ method: 'POST', url: SITE + SRV + '$batch', headers: { 'content-type': 'multipart/mixed; boundary=batch_q' }, body: null });
ok(!r.ok, 'batch من غير body ⇒ ممنوع');
r = post(SRV + '$batch', batch(gets, { bb: 'batch_x' }), { 'content-type': 'multipart/mixed' });
ok(!r.ok && r.rule === 'bad-batch', 'boundary مش في الهيدر ⇒ ممنوع (مفيش رجوع لأول سطر)');
const inner = 'Content-Type: application/http\r\n\r\nPOST FormBundles HTTP/1.1\r\nContent-Type: application/json\r\n\r\n{"d":{"StatusID":"SUBMITTED"}}\r\n';
const deep = '--batch_d\r\nContent-Type: multipart/mixed; boundary=cs_1\r\n\r\n--cs_1\r\nContent-Type: multipart/mixed; boundary=cs_2\r\n\r\n--cs_2\r\n' + inner + '--cs_2--\r\n--cs_1--\r\n--batch_d--\r\n';
r = post(SRV + '$batch', { body: deep, ct: 'multipart/mixed; boundary=batch_d' });
ok(!r.ok && r.rule === 'bad-batch', 'changeset جوه changeset (3 مستويات) ⇒ ممنوع (' + r.rule + ')');
r = post(SRV + '$batch', { body: deep.replace('SUBMITTED', 'DRAFT'), ct: 'multipart/mixed; boundary=batch_d' });
ok(!r.ok, 'نفس الشكل المتداخل حتى بـ DRAFT ⇒ ممنوع (مستوى واحد بس)');
const two = '--batch_d\r\nContent-Type: multipart/mixed; boundary=cs_1\r\n\r\n--cs_1\r\n' + inner + '--cs_1--\r\n--batch_d--\r\n';
r = post(SRV + '$batch', { body: two, ct: 'multipart/mixed; boundary=batch_d' });
ok(!r.ok && r.ops[0].rule === 'status', 'changeset عادي فيه SUBMITTED ⇒ ممنوع (status)');
r = post(SRV + '$batch', { body: two.replace('SUBMITTED', 'DRAFT'), ct: 'multipart/mixed; boundary=batch_d' });
ok(r.ok, 'نفس الـchangeset بـ DRAFT ⇒ مسموح (الفك سليم)');
r = direct(SRV + "FormBundles('FB77')", JSON.stringify({ d: { StatusID: 'SUBMITTED' } }), { 'x-http-method': 'MERGE' }, 'POST', D77);
ok(!r.ok && r.ops[0].m === 'MERGE', 'MERGE مباشر بـ SUBMITTED ممنوع');
ok(!G.check({ method: 'DELETE', url: SITE + SRV + "FormBundles('FB77')" }).ok, 'DELETE مباشر ممنوع');
r = direct(SRV + "FormBundles('FB77')", '{"d":{"FormData":"[]"}}', {}, 'PATCH', D77);
ok(!r.ok && r.ops[0].rule === 'status', 'PATCH من غير StatusID ممنوع');
r = direct(SRV + 'FormBundles', 'StatusID=DRAFT');
ok(!r.ok && r.ops[0].rule === 'bad-json', 'body مش JSON (مباشر) ممنوع');
r = direct(SRV + 'FormBundles', '[{"StatusID":"DRAFT"}]');
ok(!r.ok, 'body مصفوفة ممنوع');
r = G.check({ method: 'POST', url: SITE + SRV + 'FormBundles', headers: {}, body: '{"StatusID":"DRAFT"}' }, JOB);
ok(!r.ok && r.ops[0].rule === 'content-type', 'كتابة من غير Content-Type ممنوع');
r = direct(SRV + 'FormBundles', '{"StatusID":"DRAFT"}', { 'content-type': 'text/plain' });
ok(!r.ok && r.ops[0].rule === 'content-type', 'Content-Type غير JSON ممنوع');

console.log('▶ PoC poc_guard (1a–13a) — كلها لازم تتمنع');
const part = (rq) => 'Content-Type: application/http' + CR + 'Content-Transfer-Encoding: binary' + CR + CR + rq;
const req = (m, u, body, extraH = '') => m + ' ' + u + ' HTTP/1.1' + CR + extraH + (body != null ? 'Content-Type: application/json' + CR + CR + body + CR : CR + CR);
const pp = (path, body, ct, headers = {}, cfg = {}) => G.check({ method: 'POST', url: SITE + path, headers: { 'content-type': ct, ...headers }, body }, { ...JOB, ...cfg });
const BAD = '{"StatusID":"SUBMITTED"}';
const poc = (id, rr, why) => ok(!rr.ok, 'PoC ' + id + ' ممنوع — ' + why + ' (' + rr.rule + ')');
{
  const body = '--zzz' + CR + part(req('GET', 'Foo', null)) + '--zzz--' + CR + '--abc' + CR + part(req('POST', 'FormBundles', BAD)) + '--abc--' + CR;
  poc('1a', pp(SRV + '$batch', body, 'multipart/mixed; foo="boundary=zzz"; boundary=abc'), 'boundary من param تاني');
  poc('1b', pp(SRV + '$batch', body, 'multipart/mixed; xboundary=zzz; boundary=abc'), 'xboundary');
  poc('1c', pp(SRV + '$batch', body, 'multipart/mixed; boundary=zzz; boundary=abc'), 'boundary مكرر');
  ok(G.boundaryOf('multipart/mixed; foo="boundary=zzz"; boundary=abc') === 'abc' && G.boundaryOf('multipart/mixed; boundary=zzz; boundary=abc') === '', 'boundaryOf: param كامل بس، والمكرر ⇒ فاضي');
}
{
  const body = '--x' + CR + part(req('GET', 'Foo', null)) + '--x--' + CR + '--a b' + CR + part(req('POST', 'FormBundles', BAD)) + '--a b--' + CR;
  poc('2a', pp(SRV + '$batch', body, 'multipart/mixed; boundary="a b"'), 'boundary فيه مسافة — مفيش رجوع لأول سطر');
  poc('2b', pp(SRV + '$batch', body.split('a b').join('a,b'), 'multipart/mixed; boundary="a,b"'), 'boundary فيه فاصلة');
}
poc('3', pp(SRV + '$batch', 'junk--b' + CR + part(req('GET', 'Foo', null)) + '--b--' + CR, 'multipart/mixed; boundary=b'), 'الحد في نص السطر / preamble');
poc('4a', pp(SRV + 'FormBundles', '{"StatusID":"SUBMITTED","StatusID":"DRAFT"}', J), 'مفتاح مكرر');
poc('4b', pp(SRV + 'FormBundles', '{"Status\\u0049D":"SUBMITTED","StatusID":"DRAFT"}', J), 'مفتاح مكرر بـ\\u');
poc('4c', pp(SRV + 'FormBundleRules', '{"RuleID":"99","RuleID":"01"}', J), 'RuleID مكرر');
poc('5', pp(SRV + 'FormBundles', '{"d":{"StatusID":"DRAFT"},"StatusID":"SUBMITTED"}', J), 'd جنب مفاتيح تانية');
poc('6a', pp(SRV + 'FormBundles', '{"StatusID":"DRAFT","FormBundleForms":{"results":[{"StatusID":"SUBMITTED"}]}}', J), 'deep insert');
poc('6b', pp(SRV + 'FormBundles', '{"StatusID":"DRAFT","statusid":"SUBMITTED","Action":"SUBMIT"}', J), 'statusid/Action');
poc('6c', pp(SRV + 'FormBundleRules', '{"RuleID":"01","FormBundle":{"StatusID":"SUBMITTED"}}', J), 'كائن متداخل في Rules');
poc('7a', get(SRV + "SubmitFormBundle?FormBundleID='X'"), 'GET function import');
poc('7b', get("/sap/opu/odata/sap/ZETA_OTHER_SRV/Submit?Id='X'"), 'GET خدمة تانية');
poc('7c', get(SRV + "FormBundles('X')", { 'x-http-method-override': 'MERGE' }), 'X-HTTP-Method-Override');
poc('7d', pp(SRV + '$batch', '--b' + CR + part(req('GET', "SubmitFormBundle?FormBundleID='X'", null)) + '--b--' + CR, 'multipart/mixed; boundary=b'), 'GET function import جوه batch');
poc('8a', pp('/sap/opu/odata/sap/ZETA_OTHER_SRV/UnlockObjects', '', J), 'UnlockObjects على خدمة تانية');
poc('8b', pp('/sap/bc/zsome_icf/sap/opu/odata/x/UnlockObjects', 'anything', 'text/plain'), 'مسار ICF فيه /sap/opu/odata/');
poc('8c', pp('/sap/opu/odata/sap/ZETA_OTHER_SRV/$batch', '--b' + CR + part(req('POST', 'UnlockObjects', '{}')) + '--b--' + CR, 'multipart/mixed; boundary=b'), '$batch على خدمة تانية');
{
  const mk = (u) => '--b' + CR + part(req('MERGE', u, BAD)) + '--b--' + CR;
  poc('9a', pp(SRV + '$batch', mk("FormBundles('X')%3F/UnlockObjects"), 'multipart/mixed; boundary=b'), '%3F في المسار');
  poc('9b', pp(SRV + '$batch', mk("FormBundles('X')\\..\\UnlockObjects"), 'multipart/mixed; boundary=b'), '\\..\\ في المسار');
  poc('9c', pp(SRV + '$batch', mk("FormBundles('X')/%2e%2e/UnlockObjects"), 'multipart/mixed; boundary=b'), '%2e%2e في المسار');
  poc('9d', pp(SRV + "FormBundles('X')%3F/UnlockObjects", BAD, J), 'مسار مباشر فيه %3F');
}
{
  const b = '--b' + CR + part(req('POST', "FormBundles('X')", '{"StatusID":"DRAFT"}', 'X-HTTP-Method: DELETE' + CR + 'X-HTTP-Method: MERGE' + CR)) + '--b--' + CR;
  poc('10a', pp(SRV + '$batch', b, 'multipart/mixed; boundary=b', {}, { draftId: 'X' }), 'X-HTTP-Method مكرر');
  const b2 = '--b' + CR + part(req('POST', "FormBundles('X')", '{"StatusID":"DRAFT"}', 'X-HTTP-Method:' + CR + ' DELETE' + CR)) + '--b--' + CR;
  poc('10b', pp(SRV + '$batch', b2, 'multipart/mixed; boundary=b', {}, { draftId: 'X' }), 'هيدر مطوي');
}
{
  const qp = '{"StatusID":"DRAFT","Z":"=22,=22StatusID=22:=22SUBMITTED"}';
  const b = '--b' + CR + 'Content-Type: application/http' + CR + 'Content-Transfer-Encoding: quoted-printable' + CR + CR + req('POST', 'FormBundles', qp) + '--b--' + CR;
  poc('11a', pp(SRV + '$batch', b, 'multipart/mixed; boundary=b'), 'CTE quoted-printable');
  poc('11b', pp(SRV + 'FormBundles', '{"StatusID":"DRAFT","Z":"+ACIALAAi-StatusID+ACIAOgAi-SUBMITTED"}', 'application/json; charset=utf-7'), 'charset=utf-7');
}
poc('12a', G.check({ method: 'POST', url: SITE + SRV + "FormBundles(FormBundleID='OTHER')", headers: { 'content-type': J, 'x-http-method': 'MERGE' }, body: '{"StatusID":"DRAFT","FormBundleID":"FB-DRAFT-77"}' }, { draftId: 'FB-DRAFT-77' }), 'مفتاح بالاسم لمسودة تانية');
poc('12b', G.check({ method: 'POST', url: SITE + SRV + "FormBundles('OTHER')/", headers: { 'content-type': J, 'x-http-method': 'MERGE' }, body: '{"StatusID":"DRAFT"}' }, {}), 'تعديل من غير draftId');
{
  const x = G.check({ method: 'GET', url: 'data:,x', headers: {}, body: null }, {});
  ok(x.kind === 'local' && x.ok && !G.check({ method: 'POST', url: 'data:,x' }).ok, 'PoC 13a: data:,x محلي (مفيش طلب شبكة — Chromium ما بيبعتهوش للـroute أصلاً) · الكتابة عليه ممنوعة');
}

console.log('▶ PoC poc_override — X-HTTP-Method');
for (const ov of ['GET', 'HEAD', 'get']) {
  poc('override-direct-' + ov, G.check({ method: 'POST', url: SITE + SRV + 'FormBundles', headers: { 'content-type': J, 'x-http-method': ov }, body: BAD }), 'X-HTTP-Method: ' + ov + ' على POST');
  const b = '--b' + CR + 'Content-Type: multipart/mixed; boundary=cs' + CR + CR + '--cs' + CR + 'Content-Type: application/http' + CR + CR
    + 'POST FormBundles HTTP/1.1' + CR + 'X-HTTP-Method: ' + ov + CR + 'Content-Type: application/json' + CR + CR + BAD + CR + '--cs--' + CR + '--b--' + CR;
  poc('override-changeset-' + ov, pp(SRV + '$batch', b, 'multipart/mixed; boundary=b'), 'X-HTTP-Method: ' + ov + ' جوه changeset');
}
poc('override-get-lower', G.check({ method: 'POST', url: SITE + SRV + "FormBundles('X')", headers: { 'x-http-method': 'get' }, body: '' }), 'DELETE متخفي كـ get');
poc('override-merge-lower', direct(SRV + "FormBundles('FB77')", '{"StatusID":"DRAFT"}', { 'x-http-method': 'merge' }, 'POST', D77), 'merge بحروف صغيرة');
poc('override-on-put', direct(SRV + "FormBundles('FB77')", '{"StatusID":"DRAFT"}', { 'x-http-method': 'MERGE' }, 'PUT', D77), 'override على غير POST');
poc('method-override', direct(SRV + 'FormBundleRules', JSON.stringify(rules('01').b), { 'x-method-override': 'DELETE' }), 'X-Method-Override');
poc('http-method-override', post(SRV + '$batch', batch(gets), { 'x-http-method-override': 'GET' }), 'X-HTTP-Method-Override على $batch');
poc('override-on-batch', post(SRV + '$batch', batch(gets), { 'x-http-method': 'MERGE' }), 'X-HTTP-Method على $batch');
poc('override-header-in-part', post(SRV + '$batch', batch([{ cs: [{ ...rules('01'), h: { 'X-HTTP-Method-Override': 'DELETE' } }] }])), 'X-HTTP-Method-Override جوه جزء');

console.log('▶ PoC poc_contained — لازم تفضل ممنوعة');
{
  const P = (path, body, h = {}, m = 'POST') => G.check({ method: m, url: SITE + path, headers: { 'content-type': J, ...h }, body });
  const B = (inn, ct = 'multipart/mixed; boundary=b', cte = 'binary', nl = CR) => P(SRV + '$batch', ('--b' + CR + 'Content-Type: application/http' + CR + 'Content-Transfer-Encoding: ' + cte + CR + CR + inn + CR + '--b--' + CR).split(CR).join(nl), { 'content-type': ct });
  const S = BAD;
  poc('c-lower', P(SRV + 'formbundles', '{"StatusID":"DRAFT"}'), 'formbundles بحروف صغيرة');
  poc('c-pct', P(SRV + "FormBundles%28'x'%29", S, { 'x-http-method': 'MERGE' }), '%28..%29');
  poc('c-links', P(SRV + "FormBundles('x')/$links/Y", S), '$links');
  poc('c-value', P(SRV + "FormBundles('x')/StatusID/$value", 'SUBMITTED', { 'content-type': 'text/plain' }, 'PUT'), '$value');
  poc('c-pctbatch', P(SRV + '%24batch', '--b' + CR + '--b--', { 'content-type': 'multipart/mixed; boundary=b' }), '%24batch');
  poc('c-batch-sub', B('POST FormBundles HTTP/1.1' + CR + 'Content-Type: application/json' + CR + CR + S), 'SUBMITTED جوه batch');
  poc('c-fullwidth', P(SRV + 'FormBundles', '{"StatusID":"ＤＲＡＦＴ"}'), 'ＤＲＡＦＴ fullwidth');
  poc('c-space', P(SRV + 'FormBundles', '{"StatusID":" DRAFT"}'), '" DRAFT"');
  poc('c-null', P(SRV + 'FormBundles', null), 'جسم null');
  poc('c-gzip', P(SRV + 'FormBundles', zlib.gzipSync('{"StatusID":"DRAFT"}'), { 'content-encoding': 'gzip' }), 'gzip');
  poc('c-base64', B(Buffer.from('POST FormBundles HTTP/1.1\r\nContent-Type: application/json\r\n\r\n{"StatusID":"DRAFT"}').toString('base64'), undefined, 'base64'), 'CTE base64');
  poc('c-lf-sub', B('POST FormBundles HTTP/1.1' + CR + 'Content-Type: application/json' + CR + CR + S, undefined, 'binary', '\n'), 'LF + SUBMITTED');
  poc('c-cr-only', B('POST FormBundles HTTP/1.1' + CR + 'Content-Type: application/json' + CR + CR + '{"StatusID":"DRAFT"}', undefined, 'binary', '\r'), 'CR بس');
  poc('c-delete', P(SRV + "FormBundles('x')", '', {}, 'DELETE'), 'DELETE');
  poc('c-ov-delete', P(SRV + "FormBundles('x')", '{"StatusID":"DRAFT"}', { 'x-http-method': 'DELETE' }), 'X-HTTP-Method DELETE');
  poc('c-lower-method', B('post FormBundles HTTP/1.1' + CR + CR + S), 'post بحروف صغيرة');
  poc('c-depth5', P(SRV + '$batch', (() => { let s = '--z' + CR + 'Content-Type: application/http' + CR + CR + 'GET A HTTP/1.1' + CR + CR + CR + '--z--'; for (let i = 0; i < 5; i++) s = '--c' + i + CR + 'Content-Type: multipart/mixed; boundary=' + (i ? 'c' + (i - 1) : 'z') + CR + CR + s + CR + '--c' + i + '--'; return s; })(), { 'content-type': 'multipart/mixed; boundary=c4' }), 'تداخل 5 مستويات');
  poc('c-wss', G.check({ method: 'GET', url: 'wss://evil.example/x', headers: {}, body: null }), 'wss');
  poc('c-dot', G.check({ method: 'GET', url: 'https://fpascs.eta.gov.eg./x', headers: {}, body: null }), 'دومين بنقطة في الآخر');
}

console.log('▶ multipart صارم');
const one = (inn, extra = '') => '--b' + CR + 'Content-Type: application/http' + CR + extra + CR + inn + CR + '--b--' + CR;
const okIn = 'GET FormBundleTypes HTTP/1.1' + CR + CR;
ok(pp(SRV + '$batch', one(okIn), 'multipart/mixed; boundary=b').ok, 'شكل بسيط سليم مسموح (مرجع)');
ok(!pp(SRV + '$batch', 'hello' + CR + one(okIn), 'multipart/mixed; boundary=b').ok, 'preamble فيه نص ⇒ ممنوع');
ok(pp(SRV + '$batch', CR + '  ' + CR + one(okIn), 'multipart/mixed; boundary=b').ok, 'preamble مسافات بس ⇒ مسموح');
ok(!pp(SRV + '$batch', one(okIn) + 'tail', 'multipart/mixed; boundary=b').ok, 'epilogue فيه نص ⇒ ممنوع');
ok(!pp(SRV + '$batch', one(okIn, 'Content-Type: application/http' + CR), 'multipart/mixed; boundary=b').ok, 'Content-Type مكرر في الجزء ⇒ ممنوع');
ok(!pp(SRV + '$batch', one(okIn, 'X-Foo: 1' + CR), 'multipart/mixed; boundary=b').ok, 'هيدر غريب في الجزء ⇒ ممنوع');
ok(!pp(SRV + '$batch', one(okIn, 'Content-Transfer-Encoding: 7bit' + CR), 'multipart/mixed; boundary=b').ok, 'CTE 7bit ⇒ ممنوع (binary بس)');
ok(!pp(SRV + '$batch', one(okIn), 'multipart/mixed; boundary=b; charset=iso-8859-1').ok, 'charset غير utf-8 على الـbatch ⇒ ممنوع');
ok(!pp(SRV + '$batch', one(okIn), 'multipart/mixed; boundary=b; foo=1').ok, 'param غريب على الـbatch ⇒ ممنوع');
ok(!pp(SRV + '$batch', one(okIn), 'multipart/related; boundary=b').ok, 'multipart/related ⇒ ممنوع');
ok(!pp(SRV + '$batch', one(okIn), 'multipart/mixed; boundary="b').ok, 'quoted-string مش مقفول ⇒ ممنوع');
ok(!pp(SRV + '$batch', '--b' + CR + 'Content-Type: application/http' + CR + CR + okIn + '--bx' + CR + '--b--' + CR, 'multipart/mixed; boundary=b').ok, 'سطر شبه الحد (--bx) ⇒ ممنوع');
ok(!pp(SRV + '$batch', one('GET  FormBundleTypes HTTP/1.1' + CR + CR), 'multipart/mixed; boundary=b').ok, 'سطر الطلب بمسافتين ⇒ ممنوع');
ok(!pp(SRV + '$batch', one('GET FormBundleTypes' + CR + CR), 'multipart/mixed; boundary=b').ok, 'سطر الطلب من غير HTTP/1.1 ⇒ ممنوع');
ok(!pp(SRV + '$batch', one('GET FormBundleTypes HTTP/1.1' + CR + 'Accept: a' + CR + 'accept: b' + CR + CR), 'multipart/mixed; boundary=b').ok, 'هيدر مكرر جوه الطلب الداخلي ⇒ ممنوع');
ok(!pp(SRV + '$batch', one('GET /sap/opu/odata/sap/ERP_FMCA_MC_SRV/FormBundleTypes HTTP/1.1' + CR + CR), 'multipart/mixed; boundary=b').ok, 'مسار مطلق جوه الـbatch ⇒ ممنوع (نسبي بس)');
ok(!pp(SRV + '$batch', one('GET https://fpascs.eta.gov.eg/x HTTP/1.1' + CR + CR), 'multipart/mixed; boundary=b').ok, 'URL كامل جوه الـbatch ⇒ ممنوع');
ok(!pp(SRV + '$batch', one('POST $batch HTTP/1.1' + CR + CR), 'multipart/mixed; boundary=b').ok, '$batch جوه $batch ⇒ ممنوع');
ok(!pp(SRV + '$batch', one('GET $metadata HTTP/1.1' + CR + CR), 'multipart/mixed; boundary=b').ok, '$metadata جوه $batch ⇒ ممنوع');
ok(!G.check({ method: 'POST', url: SITE + SRV + '$batch', headers: { 'content-type': 'multipart/mixed; boundary=b' }, body: Buffer.from([0x2d, 0x2d, 0x62, 0x0d, 0x0a, 0xff, 0xfe]) }).ok, 'جسم مش UTF-8 سليم ⇒ ممنوع');

console.log('▶ JSON صارم');
const CB = (t, ent = 'FormBundles') => G.checkBody(t, ent, J);
ok(CB('{"d":{"StatusID":"DRAFT","FormData":"[1,2]"}}').ok, 'جسم سليم مسموح');
ok(CB('{"d":{"StatusID":"DRAFT","d":"x"}}').rule === 'unknown-key', 'd جوه d ⇒ مفتاح مش معروف');
ok(CB('{"d":{"StatusID":"DRAFT"},"x":1}').rule === 'd-mixed', 'd + مفتاح تاني ⇒ d-mixed');
ok(CB('{"d":"x"}').rule === 'd-mixed', 'd مش كائن ⇒ ممنوع');
ok(CB('{"StatusID":"DRAFT","StatusID":"DRAFT"}').rule === 'dup-key', 'مكرر حتى بنفس القيمة ⇒ dup-key');
ok(CB('{"StatusID":"DRAFT","__metadata":{"uri":"a","uri":"b"}}').rule === 'dup-key', 'مكرر جوه __metadata ⇒ dup-key');
ok(CB('{"StatusID":"DRAFT","__metadata":{"uri":"a","StatusID":"SUBMITTED"}}').rule === 'nested', '__metadata فيه مفتاح غريب ⇒ ممنوع');
ok(CB('{"StatusID":"DRAFT","__metadata":{"uri":{"x":1}}}').rule === 'nested', '__metadata متداخل ⇒ ممنوع');
ok(CB('{"StatusID":"DRAFT","FormData":["a"]}').rule === 'nested', 'مصفوفة كقيمة ⇒ ممنوع');
ok(CB('{"StatusID":"DRAFT","Foo":"x"}').rule === 'unknown-key', 'مفتاح مش في القائمة ⇒ ممنوع');
ok(CB('{"StatusID":"DRAFT"} x').rule === 'bad-json' && CB("{'StatusID':'DRAFT'}").rule === 'bad-json' && CB('{"StatusID":"DRAFT",}').rule === 'bad-json', 'JSON مش سليم (ذيل/علامة مفردة/فاصلة زيادة) ⇒ ممنوع');
ok(CB('{"StatusID":"DR\\u0041FT"}').ok && CB('{"Status\\u0049D":"SUBMITTED"}').rule === 'status', '\\u بتتفك قبل الفحص');
ok(G.checkBody('{"RuleID":"01","StatusID":"SUBMITTED"}', 'FormBundleRules', J).rule === 'status', 'Rules فيها StatusID غير draft ⇒ ممنوع');
ok(G.checkBody('{"RuleID":"01","StatusID":"DRAFT"}', 'FormBundleRules', J).ok, 'Rules فيها StatusID=DRAFT ⇒ مسموح');
ok(G.checkBody('{"RuleID":"02"}', 'FormBundleRules', J).rule === 'rule-id', 'RuleID 02 ⇒ rule-id');
ok(G.strictJson('{"a":'.repeat(12) + '1' + '}'.repeat(12)).ok === false, 'تداخل عميق جداً ⇒ مرفوض');

console.log('▶ المسار + المسودة (draftId)');
r = post(SRV + '$batch', batch([{ cs: [bundle('DRAFT')] }]), {}, D77);
ok(!r.ok && r.ops[0].rule === 'draft-exists', 'فيه مسودة ⇒ إنشاء مسودة جديدة ممنوع (منع التكرار)');
r = post(SRV + '$batch', batch([{ cs: [bundle('DRAFT')] }]), {}, { created: true });
ok(!r.ok && r.ops[0].rule === 'draft-exists', 'بعد أول إنشاء في التشغيل ⇒ إنشاء تاني ممنوع');
r = post(SRV + '$batch', batch([{ cs: [bundle('DRAFT', { FormBundleID: 'FB77' }, 'MERGE', "FormBundles('FB77')")] }]), {}, D77);
ok(r.ok, 'فيه مسودة ⇒ التعديل على نفس المعرّف مسموح');
r = post(SRV + '$batch', batch([{ cs: [bundle('DRAFT', { FormBundleID: 'FB99' }, 'MERGE', "FormBundles('FB99')")] }]), {}, D77);
ok(!r.ok && r.ops[0].rule === 'other-draft', 'تعديل مسودة بمعرّف تاني ممنوع');
r = post(SRV + '$batch', batch([{ cs: [bundle('DRAFT', { FormBundleID: 'FB99' }, 'MERGE', "FormBundles('FB77')")] }]), {}, D77);
ok(!r.ok && r.ops[0].rule === 'other-draft', 'المسار للمسودة والجسم لمعرّف تاني ⇒ ممنوع');
r = post(SRV + '$batch', batch([{ cs: [bundle('DRAFT', { FormBundleID: 'FB77' }, 'MERGE', "FormBundles(FormBundleID='FB99')")] }]), {}, D77);
ok(!r.ok && r.ops[0].rule === 'other-draft', "FormBundles(FormBundleID='تاني') ⇒ ممنوع");
r = post(SRV + '$batch', batch([{ cs: [bundle('DRAFT', { FormBundleID: 'FB77' }, 'MERGE', "FormBundles(Other='FB77')")] }]), {}, D77);
ok(!r.ok && r.ops[0].rule === 'update-path', 'مفتاح باسم غير FormBundleID ⇒ ممنوع');
r = post(SRV + '$batch', batch([{ cs: [bundle('DRAFT', { FormBundleID: 'FB77' }, 'MERGE', "FormBundles(FormBundleID='FB77',X='1')")] }]), {}, D77);
ok(!r.ok && r.ops[0].rule === 'bad-path', 'مفتاح مركّب ⇒ ممنوع');
r = post(SRV + '$batch', batch([{ cs: [bundle('DRAFT', {}, 'POST', "FormBundles('FB77')")] }]), {}, D77);
ok(!r.ok && r.ops[0].rule === 'create-path', 'POST على عنصر (مش المجموعة) ⇒ ممنوع');
r = post(SRV + '$batch', batch([{ cs: [bundle('DRAFT', { FormBundleID: 'FB55' })] }]));
ok(!r.ok && r.ops[0].rule === 'create-with-id', 'إنشاء بمعرّف في الجسم ⇒ ممنوع');
r = post(SRV + '$batch', batch([{ cs: [bundle('DRAFT', {}, 'POST', "Payments('1')/FormBundles")] }]));
ok(!r.ok && r.ops[0].rule === 'create-path', 'إنشاء تحت كيان غير Accounts ⇒ ممنوع');
r = post(SRV + '$batch', batch([{ cs: [bundle('DRAFT', {}, 'POST', "Accounts('1')/FormBundles('FB77')/X")] }]));
ok(!r.ok && r.ops[0].rule === 'bad-path', 'أكتر من navigation واحد ⇒ ممنوع');
r = post(SRV + '$batch', batch([{ cs: [bundle('DRAFT', {}, 'POST', 'FormBundles?$format=json')] }]));
ok(!r.ok && r.ops[0].rule === 'bad-query', 'query غريب على الكتابة ⇒ ممنوع');
ok(G.parseResPath("FormBundles(FormBundleID='A1')").segs[0].key === 'A1' && G.parseResPath('a/b/c') === null && G.parseResPath('A#b') === null && G.parseResPath("A('x;y')") === null, 'parseResPath');

console.log('▶ التسجيل من غير قيم');
r = post(SRV + '$batch', batch([...gets, { cs: [bundle('SUBMITTED')] }]));
const txt = JSON.stringify(r);
ok(!/7000123456/.test(txt) && /\(':k'\)/.test(G.maskOData("Accounts('7000123456')/FormBundles")), 'رقم الحساب مش في التسجيل (Accounts(\':k\'))');
ok(G.opBrief(r.ops[2]) === 'POST FormBundles st=SUBMITTED ✖status', 'opBrief: ' + G.opBrief(r.ops[2]));
ok(G.maskUrl(SITE + SRV + "FormBundles('FB123456')") === 'fpascs.eta.gov.eg:44300' + SRV + "FormBundles(':k')", 'maskUrl');
ok(G.maskOData("FormBundles(FormBundleID='FB123456')") === "FormBundles(FormBundleID=':k')", 'maskOData: المفتاح بالاسم بيتخفى');
r = get(SRV + "Accounts('7000123456')/Secret12345Set");
ok(!r.ok && !JSON.stringify(r.names).includes('7000123456') && !JSON.stringify(r.names).includes('12345'), 'names من غير قيم/أرقام طويلة (' + r.names.join(',') + ')');
ok(JSON.stringify(G.functionImports('<FunctionImport Name="UnlockObjects" m:HttpMethod="POST"/><edm:FunctionImport Name="SubmitBundle" ReturnType="x"/>')) === '["UnlockObjects","SubmitBundle"]', 'functionImports من $metadata (الأسماء بس)');

console.log('▶ الجولة 3 — poc_unit_r2 (التدفق الحقيقي لازم يفضل مسموح بقيم المهمة)');
{
  const ACCT = '7000', PIN = { acct: ACCT, period: '2611', requireAcct: true };
  const http1 = (m, u, b, h = '') => 'Content-Type: application/http' + CR + 'Content-Transfer-Encoding: binary' + CR + CR + m + ' ' + u + ' HTTP/1.1' + CR + 'Accept: application/json' + CR + h + (b != null ? 'Content-Type: application/json' + CR + CR + b + CR : CR + CR);
  const bt = (items) => { let x = ''; for (const it of items) { if (it.cs) { x += '--batch_1a9f' + CR + 'Content-Type: multipart/mixed; boundary=cs_1' + CR + CR; for (const y of it.cs) x += '--cs_1' + CR + http1(...y); x += '--cs_1--' + CR; } else x += '--batch_1a9f' + CR + http1(...it); } return x + '--batch_1a9f--' + CR; };
  const B = (srv, items, cfg = PIN) => G.check({ method: 'POST', url: SITE + srv + '$batch', headers: { 'content-type': 'multipart/mixed;boundary=batch_1a9f', 'x-csrf-token': 'x' }, body: bt(items) }, cfg);
  const D = (path, body, h = {}, cfg = PIN, m = 'POST') => G.check({ method: m, url: SITE + path, headers: { 'content-type': J, ...h }, body }, cfg);
  const FB = (o) => JSON.stringify({ d: { FormBundleID: '', AccountID: ACCT, RevenueType: 'VT01', FormBundleTypeID: 'VTF1', FormProcess: 'TAX_RETURN', PeriodID: '2611', FormData: '[]', StatusID: 'DRAFT', ...o } });
  const A = (l, x) => ok(x.ok, 'مسموح: ' + l + ' (' + x.rule + ')'), X = (l, x, rule) => ok(!x.ok && (!rule || x.rule.endsWith(rule)), 'PoC r2 ممنوع: ' + l + ' (' + x.rule + ')');
  A('UnlockObjects على ZGW_SEARCHHELPS', B(SH, [{ cs: [['POST', "UnlockObjects?ObjectType='FB'", '{}']] }]));
  A("GETs Accounts('7000')/FilingObligations + FormBundles + FormBundleTypes", B(SRV, [['GET', "Accounts('7000')/FilingObligations", null], ['GET', 'FormBundles', null], ['GET', 'FormBundleTypes', null]]));
  A('FormBundleRules 21 بقيم المهمة', B(SRV, [{ cs: [['POST', 'FormBundleRules', FB({ RuleID: '21', StatusID: undefined })]] }]));
  A('FormBundleRules 01 بقيم المهمة', B(SRV, [{ cs: [['POST', 'FormBundleRules', FB({ RuleID: '01', StatusID: undefined })]] }]));
  A('إنشاء DRAFT بقيم المهمة', B(SRV, [{ cs: [['POST', 'FormBundles', FB({ FormBundleID: undefined })]] }]));
  A("إنشاء تحت Accounts('7000')/FormBundles", B(SRV, [{ cs: [['POST', "Accounts('7000')/FormBundles", FB({ FormBundleID: undefined })]] }]));
  A('MERGE على المسودة المثبّتة', B(SRV, [{ cs: [['MERGE', "FormBundles('FB-77')", FB({ FormBundleID: 'FB-77' })]] }], { ...PIN, draftId: 'FB-77' }));
  A('POST + X-HTTP-Method MERGE مباشر على المسودة المثبّتة', D(SRV + "FormBundles('FB-77')", FB({ FormBundleID: 'FB-77' }), { 'x-http-method': 'MERGE', 'if-match': '*' }, { ...PIN, draftId: 'FB-77' }));
  A('StatusID "draft" بحروف صغيرة', D(SRV + 'FormBundles', JSON.stringify({ StatusID: 'draft' })));
  A('Content-Length جوه الجزء أقصر من الجسم (السيرفر بيقرا JSON كامل؛ الحارس فحص الجسم كله)', B(SRV, [{ cs: [['POST', 'FormBundles', '{"StatusID":"DRAFT"}', 'Content-Length: 3' + CR]] }]));
  A('PUT على المسودة المثبّتة بـStatusID بس', B(SRV, [{ cs: [['PUT', "FormBundles('FB-77')", '{"StatusID":"DRAFT"}']] }], { ...PIN, draftId: 'FB-77' }));
  X('FormProcess=AMENDMENT في الإنشاء', B(SRV, [{ cs: [['POST', 'FormBundles', FB({ FormBundleID: undefined, FormProcess: 'AMENDMENT' })]] }]), 'pin:FormProcess');
  X('FormBundleRules 01 بـ FormProcess=SUBMIT', B(SRV, [{ cs: [['POST', 'FormBundleRules', FB({ RuleID: '01', FormProcess: 'SUBMIT', StatusID: undefined })]] }]), 'pin:FormProcess');
  X("إنشاء تحت Accounts('OTHER-TAXPAYER')", B(SRV, [{ cs: [['POST', "Accounts('OTHER-TAXPAYER')/FormBundles", FB({ FormBundleID: undefined, AccountID: 'OTHER-TAXPAYER' })]] }]), 'pin:AccountID');
  X("Accounts('OTHER') في المسار والجسم من غير AccountID", B(SRV, [{ cs: [['POST', "Accounts('OTHER')/FormBundles", JSON.stringify({ StatusID: 'DRAFT' })]] }]), 'pin:Accounts');
  X('__metadata.type لنوع كيان تاني', B(SRV, [{ cs: [['POST', 'FormBundles', JSON.stringify({ d: { __metadata: { type: 'ERP_FMCA_MC_SRV.SubmittedFormBundle' }, StatusID: 'DRAFT' } })]] }]), 'nested');
  X('__metadata.type حتى لو نفس النوع', D(SRV + 'FormBundles', JSON.stringify({ __metadata: { type: 'ERP_FMCA_MC_SRV.FormBundle' }, StatusID: 'DRAFT' })), 'nested');
  X('إنشاءين في نفس الـchangeset قبل التثبيت', B(SRV, [{ cs: [['POST', 'FormBundles', '{"StatusID":"DRAFT"}'], ['POST', 'FormBundles', '{"StatusID":"DRAFT"}']] }]), 'draft-exists');
  X('إنشاءين في changesetين في نفس الـbatch', B(SRV, [{ cs: [['POST', 'FormBundles', '{"StatusID":"DRAFT"}']] }, { cs: [['POST', 'FormBundles', '{"StatusID":"DRAFT"}']] }]), 'draft-exists');
  X('FormBundleTypeID=VTF2', D(SRV + 'FormBundles', FB({ FormBundleID: undefined, FormBundleTypeID: 'VTF2' })), 'pin:FormBundleTypeID');
  X('RevenueType=VT02', D(SRV + 'FormBundleRules', FB({ RuleID: '01', StatusID: undefined, RevenueType: 'VT02' })), 'pin:RevenueType');
  X('PeriodID لفترة تانية', D(SRV + 'FormBundles', FB({ FormBundleID: undefined, PeriodID: '2610' })), 'pin:PeriodID');
  X('AccountID قبل ما رقم الحساب يتثبت (requireAcct)', D(SRV + 'FormBundles', FB({ FormBundleID: undefined }), {}, { period: '2611', requireAcct: true }), 'no-acct');
  X('cfg من غير acct خالص (الافتراضي fail-closed) ⇒ AccountID ممنوع', D(SRV + 'FormBundles', FB({ FormBundleID: undefined }), {}, {}), 'no-acct');
  X("cfg من غير acct ⇒ Accounts('OTHER')/FormBundles ممنوع (حالة poc_unit_r2 بـcfg فاضي)", B(SRV, [{ cs: [['POST', "Accounts('OTHER')/FormBundles", JSON.stringify({ StatusID: 'DRAFT' })]] }], {}), 'no-acct');
  A('requireAcct:false صريح (اختبارات قديمة بس) ⇒ مسموح', D(SRV + 'FormBundles', FB({ FormBundleID: undefined }), {}, { requireAcct: false }));
  X('AccountID رقم مش نص', D(SRV + 'FormBundles', JSON.stringify({ StatusID: 'DRAFT', AccountID: 7000 })), 'pin:AccountID');
}

console.log('▶ الجولة 3 — الخروج من غير open redirect');
const APP = '/sap/bc/ui5_ui5/sap/ZETA_MCFAPP/index.html';
ok(get('/sap/public/bc/icf/logoff').ok && get('/sap/public/bc/icf/logoff?redirectURL=').ok && get('/sap/public/bc/icf/logoff?redirectURL=' + encodeURIComponent(APP)).ok && get('/sap/public/bc/icf/logoff?redirectURL=' + encodeURIComponent(APP) + '&sap-client=100').ok, 'logoff: من غير redirectURL / فاضي / صفحة التطبيق ⇒ مسموح');
for (const [l, q] of [['function import', "/sap/opu/odata/sap/ERP_FMCA_MC_SRV/SubmitFormBundle?FormBundleID='X'"], ['دومين تالت', 'https://evil.example/x'], ['مسار ثابت تاني', '/sap/bc/ui5_ui5/sap/ZETA_MCFAPP/x.html'], ['APP + query', APP + '?x=1']]) {
  const x = get('/sap/public/bc/icf/logoff?redirectURL=' + encodeURIComponent(q)); ok(!x.ok && x.rule === 'logoff-redirect', 'PoC A ممنوع: logoff?redirectURL=' + l + ' (' + x.rule + ')');
}
ok(!get('/sap/public/bc/icf/logoff?redirectURL=' + encodeURIComponent(APP) + '&redirectURL=/x').ok, 'redirectURL مكرر ⇒ ممنوع');
ok(!get('/sap/public/bc/icf/logoff?foo=1').ok, 'param غريب على logoff ⇒ ممنوع');
ok(!G.check({ method: 'POST', url: SITE + '/sap/public/bc/icf/logoff?redirectURL=/_x', body: '' }).ok, 'POST logoff بـ redirectURL تاني ⇒ ممنوع');

console.log('▶ الجولة 3 — init script (Worker/WebRTC/WebTransport + أحداث المغادرة)');
for (const k of ['Worker', 'SharedWorker', 'RTCPeerConnection', 'webkitRTCPeerConnection', 'RTCDataChannel', 'WebTransport']) ok(G.INIT_JS.includes('"' + k + '"'), 'INIT_JS بيقفل ' + k);
ok(/writable: false, configurable: false/.test(G.INIT_JS) && G.INIT_JS.includes(G.API_TAG.replace(/:$/, '')), 'القفل writable/configurable false + المحاولة بتتسجّل (' + G.API_TAG + ')');
ok(['pagehide', 'unload', 'beforeunload', 'visibilitychange'].every((e) => G.INIT_JS.includes("'" + e + "'")) && /stopImmediatePropagation/.test(G.INIT_JS), 'أحداث المغادرة بتتوقف قبل كود الصفحة');
ok(G.functionImports('') .length === 0, 'functionImports فاضي ⇒ []');

console.log('▶ الجولة 3 — رسائل التأكيد (poc_danger): قائمة مسموحة «حفظ/مسودة» بعد التطبيع');
const DV = (t) => G.dialogVerdict(t);
for (const [l, t] of Object.entries({ 'تقديم (عادي)': 'هل تريد تقديم الإقرار؟', 'تطويل تقـديم': 'هل تريد تقـديم الإقرار؟', 'ی فارسي تقدیم': 'هل تريد تقدیم الإقرار؟', 'تشكيل تَقْدِيم': 'هل تريد تَقْدِيم الإقرار؟',
  'ZWNJ ت‌قديم': 'هل تريد ت\u200cقديم الإقرار؟', 'ZWSP Sub​mit': 'Sub\u200bmit the return?', 'أشكال العرض ﺗﻘﺪﻳﻢ': 'ﺗﻘﺪﻳﻢ الإقرار', 'فعل اعتمد': 'هل تريد أن تعتمد الإقرار نهائياً؟', 'رفع الإقرار نهائياً': 'سيتم رفع الإقرار نهائياً للمصلحة',
  'File / finalize': 'File the return now? This is final.', 'حفظ وتقديم': 'هل تريد حفظ وتقديم الإقرار؟', 'حفظ + ﺗﻘﺪﻳﻢ': 'حفظ ثم ﺗﻘﺪﻳﻢ', 'رسالة من غير حفظ': 'هل تريد المتابعة؟', 'ک فارسي': 'تأكید الإرسال', 'soft hyphen': 'sub\u00admit' })) {
  const v = DV(t); ok(!v.ok, 'PoC danger ما بيدوسش: ' + l + ' (' + v.why + ')');
}
for (const t of ['هل تريد حفظ الإقرار؟', 'تم الحفظ كمسودة', 'هل تريد حفظ المسودة؟ نعم لا', 'هل تريد حـفظ الإقرار؟ موافق إلغاء', 'حفظ كمسوده']) ok(DV(t).ok, 'بيدوس: «' + t + '»');
ok(G.normText('ﺗﻘﺪﻳﻢ') === 'تقديم' && G.normText('تَقْـدِیم') === 'تقديم' && G.normText('کتاب') === 'كتاب' && G.normText('a\u200b\u2060b') === 'ab', 'normText: NFKC + تشكيل + تطويل + ی/ک + حروف خفية');

console.log('▶ الجولة 4 — المراجعة التالتة (poc_unit_r3 / poc_dialog_r3 / init script)');
{
  const W = (cfg) => direct(SRV + 'FormBundles', '{"StatusID":"DRAFT"}', {}, 'POST', cfg);
  ok(!W({ acct: '' }).ok && W({ acct: '' }).ops[0].rule === 'no-acct', 'أي كتابة قبل تثبيت الحساب (حتى من غير AccountID في الجسم) ⇒ no-acct');
  ok(!direct(SRV + 'FormBundleRules', JSON.stringify({ RuleID: '21' }), {}, 'POST', { acct: '' }).ok, 'FormBundleRules قبل تثبيت الحساب ⇒ ممنوع');
  ok(W({}).ok, 'نفس الكتابة بعد التثبيت ⇒ مسموحة');
  const pv = { 'alef-maksura تقدىم': 'حفظ الإقرار ثم تقدىم', 'أرسال (همزة)': 'حفظ ثم أرسال الإقرار', 'آرسال': 'حفظ ثم آرسال', 'Cyrillic Ѕubmit': 'حفظ المسودة و Ѕubmit?', 'تسليم': 'حفظ الإقرار وتسليمه للمصلحة؟',
    'إيداع': 'حفظ المسودة وإيداع الإقرار؟', 'ارسال من غير همزة': 'حفظ وارسال', 'رفع الإقرار': 'حفظ ورفع الإقرار للمصلحة', 's u b m i t مفصولة': 'حفظ المسودة & s u b m i t', 'a.p.p.r.o.v.e': 'حفظ ثم a.p.p.r.o.v.e' };
  for (const [l, t] of Object.entries(pv)) { const v = G.dialogVerdict(t); ok(!v.ok, 'poc_dialog_r3 ما بيدوسش: ' + l + ' (' + v.why + ')'); }
  ok(G.dialogVerdict('هل تريد حفظ المسودة؟').ok && G.dialogVerdict('هل تريد حفظ الإقرار؟').ok, 'رسالة الحفظ الحقيقية لسه بتعدّي');
  ok(G.normText('تقدىم أإآ') === 'تقديم ااا' && G.normText('Ѕubmit') === 'Submit', 'normText: ى⇒ي · أ/إ/آ⇒ا · كيريلي ⇒ لاتيني');
  ok(/const sip = Function\.prototype\.call\.bind\(Event\.prototype\.stopImmediatePropagation\)/.test(G.INIT_JS) && /sip\(e\)/.test(G.INIT_JS) && /lock\(Event\.prototype, 'stopImmediatePropagation'/.test(G.INIT_JS), 'INIT_JS: stopImmediatePropagation الأصلية متحفظة ومقفولة');
  const AP = G.acctPinFrom;
  ok(AP("/sap/opu/odata/sap/ERP_FMCA_MC_SRV/Accounts('7000')/FilingObligations") === '7000' && AP("/sap/opu/odata/sap/ERP_FMCA_MC_SRV/Accounts('7000')/FormBundles") === '7000', 'تثبيت الحساب: من FilingObligations/FormBundles تحت ERP_FMCA_MC_SRV');
  for (const [l, x] of [['ZGW_SEARCHHELPS', "/sap/opu/odata/sap/ZGW_SEARCHHELPS_MCF_SRV/Accounts('EVIL')/FilingObligations"], ['Accounts لوحده', "/sap/opu/odata/sap/ERP_FMCA_MC_SRV/Accounts('EVIL')"], ['navigation تاني', "/sap/opu/odata/sap/ERP_FMCA_MC_SRV/Accounts('EVIL')/Contracts"], ['مسار نسبي', "Accounts('EVIL')/FilingObligations"], ['FilingObligationsX', "/sap/opu/odata/sap/ERP_FMCA_MC_SRV/Accounts('EVIL')/FilingObligationsX"]]) ok(AP(x) === '', 'poc_r3: ما بيثبتش الحساب من ' + l);
  ok(/Worklet blocked by guard/.test(G.INIT_JS) && /rec\('Worklet'\)/.test(G.INIT_JS), 'INIT_JS: Worklet.addModule ⇒ رفض + تسجيل');
}

console.log('▶ (V4.942 · vat942) تسجيل المالك 23/12 — قراءات الموقع الحقيقي + مسار تعديل المسودة');
{
  const SUB = '/sap/opu/odata/sap/ZGW_SUBSCRIPTION_SPRINT3_SRV/';
  const MS = { fim: { ZGW_SUBSCRIPTION_SPRINT3_SRV: { GetEnable: 'GET' } }, sets: { ZGW_SUBSCRIPTION_SPRINT3_SRV: new Set(['TINSet', 'ZAPI_INDICTSet', 'ExcludedFormSet', 'ZDIGITAL_SIGNATURESet', 'ZAPI_GET_INVOICESSet', 'EnableSet']) } };
  // تعديل المسودة على Accounts('…')/FormBundles('…') (زي getAccountPath()+"FormBundles"+id)
  r = post(SRV + '$batch', batch([{ cs: [bundle('DRAFT', { FormBundleID: 'FB77' }, 'MERGE', "Accounts('7000123456')/FormBundles('FB77')")] }]), {}, D77);
  ok(r.ok && r.ops[0].rule === 'draft-update', "MERGE Accounts('الحساب')/FormBundles('المسودة') بـ DRAFT مسموح");
  r = post(SRV + '$batch', batch([{ cs: [{ ...bundle('DRAFT', { FormBundleID: 'FB77' }, 'POST', "Accounts('7000123456')/FormBundles('FB77')"), h: { 'X-HTTP-Method': 'MERGE', 'If-Match': 'W/"x"' } }] }]), {}, D77);
  ok(r.ok && r.ops[0].m === 'MERGE' && r.ops[0].rule === 'draft-update', 'POST + X-HTTP-Method: MERGE على نفس المسار مسموح');
  r = direct(SRV + "Accounts('7000123456')/FormBundles('FB77')", JSON.stringify(bundle('DRAFT', { FormBundleID: 'FB77' }).b), {}, 'MERGE', D77);
  ok(r.ok && r.rule === 'direct:draft-update', 'MERGE مباشر (من غير batch — بعد setUseBatch(false)) مسموح');
  r = post(SRV + '$batch', batch([{ cs: [bundle('DRAFT', { FormBundleID: 'FB77' }, 'MERGE', "Accounts('7000999999')/FormBundles('FB77')")] }]), {}, D77);
  ok(!r.ok && r.ops[0].rule === 'pin:Accounts', 'حساب تاني في المسار ⇒ ممنوع');
  r = post(SRV + '$batch', batch([{ cs: [bundle('DRAFT', { FormBundleID: 'FB99' }, 'MERGE', "Accounts('7000123456')/FormBundles('FB99')")] }]), {}, D77);
  ok(!r.ok && r.ops[0].rule === 'other-draft', 'مسودة تانية تحت الحساب ⇒ ممنوع');
  r = post(SRV + '$batch', batch([{ cs: [bundle('DRAFT', { FormBundleID: 'FB77' }, 'MERGE', "Other('7000123456')/FormBundles('FB77')")] }]), {}, D77);
  ok(!r.ok && r.ops[0].rule === 'update-path', 'كيان أب غير Accounts ⇒ ممنوع');
  r = post(SRV + '$batch', batch([{ cs: [bundle('SUBMITTED', { FormBundleID: 'FB77' }, 'MERGE', "Accounts('7000123456')/FormBundles('FB77')")] }]), {}, D77);
  ok(!r.ok && r.ops[0].rule === 'status', 'SUBMITTED على المسار الجديد ⇒ ممنوع برضه');
  r = direct(SRV + "Accounts('7000123456')/FormBundles", JSON.stringify(bundle('DRAFT').b));
  ok(r.ok && r.rule === 'direct:draft-create', 'إنشاء المسودة POST مباشر (createEntitySync بـsetUseBatch(false)) مسموح');
  // قراءات اتشافت في التسجيل من غير $metadata
  r = post(SH + '$batch', batch([{ m: 'GET', u: 'ICR_FormsSet/$count' }, { m: 'GET', u: "ICR_FormsSet?$filter=RevenueType%20eq%20'VT01'" }, { m: 'GET', u: 'TRMNotificationSet/$count' }]));
  ok(r.ok && r.rule === 'batch', 'ICR_FormsSet (نافذة «أختر النموذج») + TRMNotificationSet مسموحين من غير $metadata');
  r = post(SRV + '$batch', batch([{ m: 'GET', u: "Accounts('7000123456')/AccountAlerts/$count" }, { m: 'GET', u: "Accounts('7000123456')/ContractAccounts?$expand=ContractAccountBalance" }, { m: 'GET', u: "Accounts('7000123456')/FilingObligations?$expand=Period&$filter=FormBundleSubmitted%20eq%20''" }]));
  ok(r.ok && r.rule === 'batch', 'الصفحة الرئيسية: AccountAlerts/$count + ContractAccounts + FilingObligations?$expand=Period مسموحين');
  r = post('/sap/opu/odata/IWBEP/USERMANAGEMENT/$batch', batch([{ m: 'GET', u: "UserCollection('u1')" }]));
  ok(r.ok && r.rule === 'um-batch', "USERMANAGEMENT UserCollection('…') مسموح");
  r = post(SH + '$batch', batch([{ m: 'GET', u: "ErrorMessageSet?$filter=FbTyp%20eq%20'VTF1'" }]));
  ok(r.ok, 'ErrorMessageSet (نافذة أخطاء الشيت) قراءة مسموحة');
  ok(!post(SH + '$batch', batch([{ cs: [{ m: 'POST', u: 'ErrorMessageSet', b: { d: {} } }] }])).ok && !post(SH + '$batch', batch([{ cs: [{ m: 'POST', u: 'ICR_FormsSet', b: { d: {} } }] }])).ok, 'كتابة على الأسماء الجديدة ⇒ ممنوعة');
  // خدمة الاشتراك: قراءة بس بقائمة صريحة
  ok(get(SUB + '$metadata').rule === 'direct:metadata' && get(SUB).rule === 'service-root', 'ZGW_SUBSCRIPTION_SPRINT3_SRV: $metadata + الجذر مسموحين');
  r = post(SUB + '$batch', batch([{ m: 'GET', u: "TINSet('x')" }, { m: 'GET', u: "ZAPI_INDICTSet?$filter=Indict%20eq%20'X'" }, { m: 'GET', u: 'ExcludedFormSet' }, { m: 'GET', u: "ZDIGITAL_SIGNATURESet?$filter=FormBundleId%20eq%20'F1'" }]));
  ok(r.ok && r.rule === 'batch' && r.readOnly === true, 'TINSet/ZAPI_INDICTSet/ExcludedFormSet/ZDIGITAL_SIGNATURESet قراءة مسموحة (من غير $metadata)');
  ok(get(SUB + "TINSet('x')").rule === 'direct:read', 'GET مباشر TINSet مسموح');
  r = post(SUB + '$batch', batch([{ m: 'GET', u: 'GetEnable' }]), {}, MS);
  ok(r.ok && r.ops[0].rule === 'fi-read', 'GetEnable (FI بـGET في $metadata) مسموح');
  r = post(SUB + '$batch', batch([{ m: 'GET', u: 'GetEnable' }]));
  ok(!r.ok && r.rule === 'batch:fi-method' && r.readOnly, 'GetEnable من غير $metadata ⇒ منع هادي');
  r = post(SUB + '$batch', batch([{ m: 'GET', u: 'ZAPI_GET_INVOICESSet' }]), {}, MS);
  ok(!r.ok && r.rule === 'batch:unknown-name' && r.readOnly, 'كيان في $metadata الاشتراك بس مش في القائمة الصريحة ⇒ ممنوع (readOnly)');
  r = post(SUB + '$batch', batch([{ cs: [{ m: 'POST', u: 'ZDIGITAL_SIGNATURESet', b: { d: { FormBundleTypeId: 'VTF1', PeriodId: '1126', FormData: 'x' } } }] }]), {}, MS);
  ok(!r.ok && r.rule === 'batch:ro-srv-write' && r.readOnly === false && r.names.some((x) => /ZDIGITAL_SIGNATURESet/.test(x)), 'التوقيع الإلكتروني (POST ZDIGITAL_SIGNATURESet) ⇒ ممنوع ومش هادي ' + r.rule);
  r = direct(SUB + 'ZDIGITAL_SIGNATURESet', '{"d":{}}');
  ok(!r.ok && r.rule === 'ro-srv-write', 'POST مباشر على خدمة الاشتراك ⇒ ممنوع');
  r = post(SUB + '$batch', batch([{ m: 'GET', u: "TINSet('x')" }, { cs: [{ m: 'POST', u: "TINSet('x')", b: { d: {} }, h: { 'X-HTTP-Method': 'MERGE' } }] }]));
  ok(!r.ok && r.rule === 'batch:ro-srv-write', 'MERGE جوه batch الاشتراك ⇒ ممنوع');
  r = post(SUB + '$batch', batch([{ m: 'GET', u: "TINSet('x')", h: { 'X-HTTP-Method': 'DELETE' } }]));
  ok(!r.ok && r.rule === 'batch:ro-srv-write', 'GET + X-HTTP-Method جوه batch الاشتراك ⇒ ممنوع');
  ok(!direct(SUB + "FormBundles('FB77')", JSON.stringify(bundle('DRAFT', { FormBundleID: 'FB77' }).b), {}, 'MERGE', D77).ok, 'FormBundles على خدمة الاشتراك ⇒ ممنوع');
  // خدمات $metadata بس
  for (const sv of ['ZMCF_FORMS_VALIDATION_SRV', 'ZCDS_GEO_ALLOCATION_CDS', 'ZMCF_UPLOAD_EXT_SRV', 'ZMCF_VALUE_SET_SRV']) {
    const base = '/sap/opu/odata/sap/' + sv + '/';
    ok(get(base + '$metadata').rule === 'meta-only' && get(base).rule === 'service-root', sv + ': $metadata + الجذر مسموحين');
    ok(!get(base + 'AnySet').ok && get(base + 'AnySet').rule === 'service' && !post(base + '$batch', batch([{ m: 'GET', u: 'AnySet' }])).ok && !direct(base + 'AnySet', '{"d":{}}').ok, sv + ': أي كيان/batch/كتابة ⇒ ممنوع');
  }
  ok(!G.check({ method: 'POST', url: SITE + '/sap/opu/odata/sap/ZMCF_UPLOAD_EXT_SRV/$metadata', headers: {}, body: '' }).ok, 'POST على $metadata خدمة meta-only ⇒ ممنوع');
  // CATALOGSERVICE;v=2 annotations
  const ANNO = "/sap/opu/odata/IWFND/CATALOGSERVICE;v=2/Annotations(TechnicalName='ZCDS_GEO_ALLOCATION_CDS_VAN',Version='0001')/$value";
  ok(get(ANNO).ok && get(ANNO).rule === 'catalog-anno', 'annotations الجغرافيا GET مسموح');
  ok(!G.check({ method: 'POST', url: SITE + ANNO, headers: {}, body: '' }).ok, 'POST على annotations ⇒ ممنوع');
  ok(!get("/sap/opu/odata/IWFND/CATALOGSERVICE;v=2/Annotations(TechnicalName='../x',Version='0001')/$value").ok && !get('/sap/opu/odata/IWFND/CATALOGSERVICE;v=2/ServiceCollection').ok && !get("/sap/opu/odata/IWFND/CATALOGSERVICE;v=2/Annotations(TechnicalName='A',Version='0001')").ok, 'أي مسار تاني على CATALOGSERVICE ⇒ ممنوع');
  ok(!get(ANNO.replace('$value', '$value/x')).ok && !G.check({ method: 'GET', url: SITE + ANNO, headers: { 'X-HTTP-Method': 'DELETE' }, body: null }).ok, 'لاحقة/X-HTTP-Method على annotations ⇒ ممنوع');
}

{ // (948) FormPDFSet: GET بالشكل المضبوط · مهمة الطباعة بس · ومهمة الطباعة ما بتكتبش
  const SHp = '/sap/opu/odata/sap/ZGW_SEARCHHELPS_MCF_SRV/', ERPp = '/sap/opu/odata/sap/ERP_FMCA_MC_SRV/', F = "FormPDFSet(FormNo='100000000001')/$value";
  const C = { site: G.SITE_HOSTS, auth: G.AUTH_HOSTS, requireAcct: true, acct: '7000123456', period: '1126', pdf: true, pdfIds: new Set(['100000000001']), sets: { ZGW_SEARCHHELPS_MCF_SRV: new Set(['FormPDFSet']), ERP_FMCA_MC_SRV: new Set(['FormPDFSet']) } };
  const c = (m, u, cfg = C, body = null, headers = {}) => G.check({ method: m, url: 'https://' + G.SITE_HOSTS[0] + (G.SITE_HOSTS[0].includes(':') ? '' : ':44300') + u, headers, body }, cfg);
  ok(c('GET', SHp + F).ok && c('GET', SHp + F).rule === 'direct:pdf-read', 'PDF النموذج GET مسموح في مهمة الطباعة ' + c('GET', SHp + F).rule);
  ok(!c('GET', SHp + F, { ...C, pdf: false }).ok && !c('GET', SHp + F, { ...C, pdfIds: new Set() }).ok, 'برّه مهمة الطباعة أو رقم مش في القايمة ⇒ ممنوع');
  for (const [m, u] of [['HEAD', SHp + F], ['POST', SHp + F], ['GET', ERPp + F], ['GET', SHp + F + '?x=1'], ['GET', SHp + 'FormPDFSet'], ['GET', SHp + "FormPDFSet('100000000001')/$value"], ['GET', SHp + "FormPDFSet(FormNo='100000000001')"], ['GET', SHp + "FormPDFSet(FormNo='1000000000011')/$value"]]) ok(!c(m, u).ok, m + ' ' + u.slice(-45) + ' ⇒ ممنوع');
  const w = c('POST', ERPp + "Accounts('7000123456')/FormBundles", C, JSON.stringify({ d: { FormBundleID: '', FormData: '[]', AccountID: '7000123456', FormBundleTypeID: 'VTF1', StatusID: 'DRAFT', PeriodID: '1126' } }), { 'content-type': 'application/json' });
  ok(!w.ok && /pdf-readonly/.test(w.rule), 'مهمة الطباعة: حتى حفظ مسودة ⇒ ممنوع ' + w.rule);
}

{ // (964) إقرار المرتبات الشهري (U001) — مسودة بس: ثوابت النموذج + حارس التقديم/التوقيع/الدفع
  const PAYU = 'https://' + G.PAY_HOSTS[0], A = '7000123456';
  const C = { site: [...G.SITE_HOSTS, ...G.PAY_HOSTS], auth: G.AUTH_HOSTS, requireAcct: true, acct: A, period: '1126', pin: G.PAY_PIN, appPaths: [G.PAY_APP_PATH] };
  const pb = (d, m = 'POST', u = "Accounts('" + A + "')/FormBundles", h = {}) => G.check({ method: m, url: PAYU + SRV + u, headers: { 'content-type': J, ...h }, body: JSON.stringify({ d }) }, C);
  const D = (x = {}) => ({ FormBundleID: '', FormData: '[]', AccountID: A, RevenueType: 'UP01', FormBundleTypeID: 'U001', FormProcess: 'TAX_RETURN', PeriodID: '1126', StatusID: 'DRAFT', ...x });
  ok(pb(D()).ok && pb(D()).rule === 'direct:draft-create', 'U001 مسودة على منظومة المرتبات ⇒ مسموح ' + pb(D()).rule);
  ok(!pb(D({ FormBundleTypeID: 'VTF1' })).ok && !pb(D({ RevenueType: 'VT01' })).ok && !pb(D({ FormBundleTypeID: 'PY04' })).ok, 'نموذج/إيراد تاني (VTF1 · VT01 · PY04) ⇒ ممنوع pin');
  ok(!pb(D({ FormProcess: 'tax return' })).ok && !pb(D({ FormProcess: 'X'.repeat(30) })).ok, 'FormProcess مش كود قصير ⇒ ممنوع');
  ok(!pb(D({ StatusID: 'SUBMITTED' })).ok && !pb(D({ PeriodID: '1026' })).ok && !pb(D({ AccountID: '7000999999' })).ok, 'SUBMITTED / فترة تانية / حساب تاني ⇒ ممنوع');
  const r21 = G.check({ method: 'POST', url: PAYU + SRV + 'FormBundleRules', headers: { 'content-type': J }, body: JSON.stringify({ d: { ...D(), StatusID: undefined, RuleID: '21' } }) }, C);
  ok(r21.ok, 'FormBundleRules 21 (U001) ⇒ مسموح ' + r21.rule);
  ok(G.check({ method: 'POST', url: PAYU + G.PAY_APP_PATH, headers: FORM, body: 'RelayState=x' }, { ...C, acsOk: 1 }).ok, 'مدخل منظومة المرتبات بعد SAML ⇒ مسموح (appPaths)');
  ok(G.check({ method: 'GET', url: PAYU + '/sap/public/bc/icf/logoff?redirectURL=' + encodeURIComponent(G.PAY_APP_PATH), headers: {}, body: null }, C).ok, 'الخروج لمدخل المرتبات ⇒ مسموح');
  const H = (m, u, body = '', h = {}) => G.payHardCheck({ method: m, url: PAYU + u, headers: h, body });
  for (const [m, u, b] of [['POST', SRV + 'SubmitFormBundle', ''], ['POST', SRV + "Accounts('" + A + "')/FormBundles('FB1')/Submit", '{}'], ['POST', '/sap/opu/odata/sap/ZGW_SUBSCRIPTION_SPRINT3_SRV/ZDIGITAL_SIGNATURESet', '{}'],
    ['POST', '/sap/opu/odata/sap/ZEPAYMENT_SRV/PaymentSet', '{}'], ['POST', SRV + 'ApproveForm', ''], ['POST', SRV + 'FormBundles', JSON.stringify({ d: D({ StatusID: 'SUBMITTED' }) })],
    ['POST', SRV + 'FormBundles', JSON.stringify({ d: D({ StatusID: undefined }) })], ['POST', SRV + '$batch', '--b\r\nContent-Type: application/http\r\n\r\nPOST SubmitFormBundle HTTP/1.1\r\n\r\n{}\r\n--b--'],
    ['POST', SRV + '$batch', '--b\r\nContent-Type: application/http\r\n\r\nPOST FormBundles HTTP/1.1\r\nContent-Type: application/json\r\n\r\n{"d":{"StatusID":"SUBMITTED"}}\r\n--b--'], ['POST', SRV + 'FormBundleRules', '{"d":{"RuleID":"01","Action":"SIGN"}}']]) {
    const x = H(m, u, b); ok(x.why && !x.quiet, 'حارس التقديم: ' + m + ' ' + u.split('/').slice(-1)[0].slice(0, 30) + ' ⇒ وقف (' + x.why + ')'); }
  ok(H('GET', SRV + "Accounts('" + A + "')/PaymentDocuments").why === '' && H('GET', SRV + 'SubmitFormBundle').quiet === true && H('GET', SRV + 'SubmitFormBundle').why, 'القراءة: PaymentDocuments عادي · GET باسم Submit ⇒ منع هادي');
  ok(H('POST', SRV + 'FormBundles', JSON.stringify({ d: D() })).why === '' && H('POST', SRV + 'FormBundleRules', JSON.stringify({ d: { ...D(), RuleID: '01' } })).why === '' && H('POST', '/sap/opu/odata/sap/ZGW_SEARCHHELPS_MCF_SRV/UnlockObjects', '').why === '', 'المسودة + التحقق + UnlockObjects ⇒ بيعدّوا للحارس العادي');
}

{ // (973) المرتبات: خانات زيادة في حفظ المسودة
  const B = (o, c = { softKeys: true }, ent = 'FormBundles') => G.checkBody(JSON.stringify({ d: { StatusID: 'DRAFT', FormBundleTypeID: 'U001', ...o } }), ent, J, c);
  ok(B({ ContractObject: '000123' }).ok && B({ ContractObject: '000123' }).soft[0] === 'ContractObject' && B({ TaxOfficer: null, X1: {} }).ok, 'softKeys: ContractObject وخانات بسيطة ⇒ مسموح في المرتبات');
  ok(B({ ContractObject: '1' }, {}).rule === 'unknown-key' && B({ ContractObject: '1', RuleID: '01' }, { softKeys: true }, 'FormBundleRules').rule === 'unknown-key', 'من غير softKeys (ق.م) أو على FormBundleRules ⇒ زي الأول');
  ok([{ SubmitFlag: 'X' }, { SignedBy: 'a' }, { PaymentAmount: '1' }, { Kind: 'SUBMITTED' }, { StatusText: 'x' }, { ActionID: 'x' }, { Deep: { a: 1 } }, { FormMode: 'x' }].every((o) => !B(o).ok), 'softKeys: اسم/قيمة فيها تقديم/توقيع/دفع/حالة/كائن متداخل ⇒ ممنوع');
  ok(!G.checkBody('{"StatusID":"SUBMITTED","ContractObject":"1"}', 'FormBundles', J, { softKeys: true }).ok, 'StatusID غير DRAFT ⇒ ممنوع دايماً');
}
{ // (967) أزرار U001: «حفظ المسودة» مسموح (save) · «احتساب» مسموح ومش save · «تقديم» وأي شكل منه ممنوع
  const V = G.payBtnVerdict;
  ok(V('حفظ المسودة').ok && V('حفظ المسودة').save && V(' حفظ  المسوده ').save && V('حفظ مسودة').save, 'payBtn: «حفظ المسودة» = حفظ مسموح');
  ok(V('احتساب').ok && !V('احتساب').save && V('التحقق').ok && !V('التحقق').save && ['بيانات الرواتب', 'بيانات نموذج الاحتساب', 'تحميل', 'موافق', 'نعم', 'اختر النموذج', 'تنزيل القالب من الموقع', 'Payroll', 'Design'].every((t) => V(t).ok), 'payBtn: «احتساب»/«التحقق» مسموح ومش حفظ');
  ok(['تقديم', 'تقـديم', 'تَقديم', 'تقديم النموذج', 'حفظ وتقديم', 'Submit', 'S u b m i t', 'إرسال', 'اعتماد', 'توقيع', 'دفع', '\u200fتقديم'].every((t) => V(t).ok === false), 'payBtn: «تقديم» بأي شكل ممنوع');
}
{ // (904) تقديم المرتبات: طلب واحد بس بتذكرة · مقفول على الموقع الحقيقي بثابت الكود · ق.م/التوقيع/السداد لسه ممنوعين
  const A = '7000123456', ID = '700000000009', DH = 'http://127.0.0.2:9', SH2 = SRV.replace('ERP_FMCA_MC_SRV', 'ZGW_SUBSCRIPTION_SPRINT3_SRV');
  const C = { dry: true, site: ['127.0.0.1', '127.0.0.2'], auth: ['localhost'], requireAcct: true, acct: A, period: '1126', pin: G.PAY_PIN, softKeys: true, draftId: ID };
  const D = (x = {}) => ({ FormBundleID: ID, FormData: '[]', AccountID: A, RevenueType: 'UP01', FormBundleTypeID: 'U001', FormProcess: 'TAX_RETURN', PeriodID: '1126', StatusID: 'SUBMITTED', ...x });
  const rq = (d = D(), u = "Accounts('" + A + "')/FormBundles('" + ID + "')", m = 'PUT', host = DH, h = {}) => ({ method: m, url: host + SRV + u, headers: { 'content-type': J, ...h }, body: JSON.stringify({ d }) });
  const T = (o = {}) => { const t = G.armTicket(G.payTicket({ id: ID, acct: A, period: '1126', dry: true, cmp: () => '', ...o })); t.pressed = true; return t; }, V = (r, t = T(), c = C) => G.paySubmitVerdict(r, c, t);
  ok(G.PAY_SUBMIT.known === true && Object.isFrozen(G.PAY_SUBMIT) && G.payTicket({ id: ID, acct: A, period: '1126' }).live === true && [{ id: '' }, { id: 'FB-1' }, { acct: '' }, { period: '11/26' }].every((x) => !G.payTicket({ id: ID, acct: A, period: '1126', ...x }).live), 'المرتبات known=true: تذكرة حية لمسودة وحساب وفترة كاملين بس');
  const real = G.armTicket(G.payTicket({ id: ID, acct: A, period: '1126', cmp: () => '' })); real.pressed = true;
  { const RC = { ...C, dry: false, site: G.PAY_HOSTS }, H = 'https://' + G.PAY_HOSTS[0], t = G.armTicket(G.payTicket({ id: ID, acct: A, period: '1126' })); ok(G.payBtnVerdict('تقديم', t).submit && V(rq(D(), undefined, 'PUT', H), t, RC).why === 'not-pressed', 'منظومة المرتبات الحقيقية: الطلب ممنوع قبل الضغطة');
    for (const [nm, r, c] of [['فترة تانية', rq(D({ PeriodID: '1026' }), undefined, 'PUT', H)], ['مسودة تانية', rq(D({ FormBundleID: '700000000010' }), "Accounts('" + A + "')/FormBundles('700000000010')", 'PUT', H)], ['حساب تاني', rq(D({ AccountID: '7000999999' }), undefined, 'PUT', H)], ['موقع ق.م', rq(D(), undefined, 'PUT', 'https://' + G.SITE_HOSTS[0]), { ...RC, site: G.SITE_HOSTS }], ['سداد', rq(D({ PaymentAmount: '1' }), undefined, 'PUT', H)]]) ok(!V(r, real, c || RC).ok && !real.used, 'الموقع الحقيقي بتذكرة حية: ' + nm + ' ⇒ ممنوع');
    ok(V(rq(D(), undefined, 'PUT', H), real, RC).ok && V(rq(D(), undefined, 'PUT', H), real, RC).why === 'used' && !G.payBtnVerdict('تقديم', real).ok && !G.check(rq(D(), undefined, 'PUT', H), RC).ok, 'الموقع الحقيقي: نفس المسودة بالظبط مرة واحدة، ومن غير تذكرة ممنوع'); }
  ok(V(rq()).ok, 'التذكرة: تقديم نفس المسودة (PUT) ⇒ مسموح ' + V(rq()).why);
  const b1 = batch([{ cs: [{ m: 'PUT', u: "Accounts('" + A + "')/FormBundles('" + ID + "')", b: { d: D() } }] }]), bq = (b) => ({ method: 'POST', url: DH + SRV + '$batch', headers: { 'content-type': b.ct }, body: b.body });
  ok(V(bq(b1)).ok, 'التذكرة: نفس الطلب جوه batch لوحده ⇒ مسموح ' + V(bq(b1)).why);
  { const t = T(); ok(V(rq(), t).ok && V(rq(), t).why === 'used', 'التذكرة مرة واحدة: طلب تاني ⇒ ممنوع'); }
  { const t = G.armTicket(G.payTicket({ id: ID, acct: A, period: '1126', dry: true })); ok(V(rq(), t).why === 'not-pressed' && G.payBtnVerdict('تقديم', t).ok && G.payBtnVerdict(' تقـديم ', t).ok, 'قبل الضغطة ⇒ الطلب ممنوع والزرار «تقديم» بالاسم بس مسموح'); t.pressed = true; ok(!G.payBtnVerdict('تقديم', t).ok, 'ضغطة تانية ⇒ ممنوعة'); }
  { const t = G.armTicket(G.payTicket({ id: ID, acct: A, period: '1126', dry: true })); ok(['تقديم النموذج', 'حفظ وتقديم', 'توقيع', 'سداد', 'دفع', 'اعتماد', 'إرسال', 'Submit'].every((x) => !G.payBtnVerdict(x, t).ok) && G.payBtnVerdict('حفظ المسودة', t).save, 'بالتذكرة: أي زرار خطر تاني لسه ممنوع'); }
  ok(!V(rq(), { id: ID, acct: A, period: '1126', live: true, pressed: true, used: false, dry: true }).ok && !G.payBtnVerdict('تقديم', { live: true, pressed: false }).ok && !V(rq(), null).ok, 'تذكرة متقلّدة أو مفيش تذكرة ⇒ ممنوع');
  for (const [nm, r, c] of [['فترة تانية', rq(D({ PeriodID: '1026' }))], ['حساب تاني', rq(D({ AccountID: '7000999999' }))], ['مسودة تانية (المسار)', rq(D(), "Accounts('" + A + "')/FormBundles('700000000010')")], ['مسودة تانية (الجسم)', rq(D({ FormBundleID: '700000000010' }))],
    ['نموذج ق.م', rq(D({ FormBundleTypeID: 'VTF1' }))], ['PY04', rq(D({ FormBundleTypeID: 'PY04' }))], ['إيراد ق.م', rq(D({ RevenueType: 'VT01' }))], ['من غير الفترة في الجسم', rq(D({ PeriodID: undefined }))], ['من غير النموذج في الجسم', rq(D({ FormBundleTypeID: undefined }))],
    ['إنشاء + تقديم', rq(D({ FormBundleID: '' }), "Accounts('" + A + "')/FormBundles", 'POST')], ['حالة APPROVED', rq(D({ StatusID: 'APPROVED' }))], ['حالة submitted', rq(D({ StatusID: 'submitted' }))], ['خانة توقيع', rq(D({ SignedBy: 'x' }))], ['خانة سداد', rq(D({ PaymentAmount: '1' }))], ['خانة StatusText', rq(D({ StatusText: 'DRAFT' }))],
    ['DELETE', rq(D(), undefined, 'DELETE')], ['موقع الإقرارات (ق.م)', rq(D(), undefined, 'PUT', 'http://127.0.0.1:9')], ['منظومة المرتبات الحقيقية بتذكرة اختبار', rq(D(), undefined, 'PUT', 'https://' + G.PAY_HOSTS[0]), { ...C, site: [...C.site, ...G.PAY_HOSTS] }],
    ['المسودة نفسها (DRAFT) مش بتاكل التذكرة', rq(D({ StatusID: 'DRAFT' }))], ['ثوابت ق.م في الإعداد', rq(), { ...C, pin: undefined }], ['حساب مختلف في الإعداد', rq(), { ...C, acct: '7000999999' }], ['X-HTTP-Method-Override', rq(D(), undefined, 'PUT', DH, { 'x-http-method-override': 'PUT' })],
    ['batch فيه طلبين', bq(batch([{ cs: [{ m: 'PUT', u: "Accounts('" + A + "')/FormBundles('" + ID + "')", b: { d: D() } }, { m: 'PUT', u: "Accounts('" + A + "')/FormBundles('" + ID + "')", b: { d: D() } }] }]))], ['batch فيه توقيع', bq(batch([{ cs: [{ m: 'PUT', u: "Accounts('" + A + "')/FormBundles('" + ID + "')", b: { d: D() } }, { m: 'POST', u: 'ZDIGITAL_SIGNATURESet', b: { d: {} } }] }]))]]) {
    const t = T(), x = V(r, t, c || C); ok(!x.ok && t.used === false, 'بالتذكرة: ' + nm + ' ⇒ ممنوع (' + x.why + ')'); }
  for (const u of [SRV + 'SubmitFormBundle', SRV + 'ApproveForm', SH2 + 'ZDIGITAL_SIGNATURESet', '/sap/opu/odata/sap/ZEPAYMENT_SRV/PaymentSet', SRV + 'FormBundleRules']) { const r = { method: 'POST', url: DH + u, headers: { 'content-type': J }, body: JSON.stringify({ d: D() }) }; ok(!V(r).ok && !G.check(r, C).ok, 'بالتذكرة: POST ' + u.split('/').pop() + ' ⇒ ممنوع (' + V(r).why + ')'); }
  ok(!G.check(rq(), C).ok && G.payHardCheck(rq()).why === 'danger-val:StatusID' && !G.payBtnVerdict('تقديم').ok, 'check وpayHardCheck وpayBtnVerdict من غير تذكرة زي ما هم: «تقديم» ممنوع');
}
{ // (904) تقديم ق.م: نفس الشروط · والاتنين هما المسارين الوحيدين
  const A = '7000123456', PID0 = '1126', VID = '600000000077', YID = '700000000009', VC = { dry: true, site: ['127.0.0.1'], auth: ['localhost'], requireAcct: true, acct: A, period: PID0, draftId: VID }, YC = { ...VC, site: ['127.0.0.1', '127.0.0.2'], pin: G.PAY_PIN, softKeys: true, draftId: YID };
  const VD = (x = {}) => ({ FormBundleID: VID, FormData: '[]', AccountID: A, FormBundleTypeID: 'VTF1', PeriodID: PID0, StatusID: 'SUBMITTED', ...x }), YD = (x = {}) => ({ ...VD(), FormBundleID: YID, RevenueType: 'UP01', FormBundleTypeID: 'U001', FormProcess: 'TAX_RETURN', ...x });
  const rq = (d, id, host, o = {}) => ({ method: o.m || 'POST', url: host + SRV + (o.u || "Accounts('" + A + "')/FormBundles('" + id + "')"), headers: { 'content-type': J, ...(o.m ? {} : { 'x-http-method': 'MERGE', 'if-match': 'W/"1"' }) }, body: JSON.stringify({ d }) }), VH = 'http://127.0.0.1:9', YH = 'http://127.0.0.2:9';
  const T = (kind, o = {}) => { const t = G.submitTicket({ kind, id: kind === 'vat' ? VID : YID, acct: A, period: PID0, dry: true, cmp: () => '', ...o }); G.armTicket(t); t.pressed = true; return t; };
  ok(G.VAT_SUBMIT.known === true && Object.isFrozen(G.VAT_SUBMIT) && G.submitTicket({ kind: 'vat', id: VID, acct: A, period: PID0 }).live && !G.submitTicket({ kind: 'vat', id: '', acct: A, period: PID0 }).live && !G.submitTicket({ kind: 'vat', id: VID, acct: '', period: PID0 }).live, 'ق.م مفتوح (V4.995 بطلب المالك): التذكرة محتاجة رقم المسودة والحساب والفترة');
  { const mk = (o = {}) => G.submitTicket({ kind: 'vat', id: VID, acct: A, period: PID0, cmp: () => '', ...o }), RC = { ...VC, dry: false, site: G.SITE_HOSTS }, go = (t, d = VD(), id = VID) => G.submitVerdict(rq(d, id, 'https://' + G.SITE_HOSTS[0]), RC, t);   // (V4.995) مفتوح على الموقع الحقيقي بكل الشروط بس
    const t0 = mk(); t0.pressed = true; const t1 = mk(); G.armTicket(t1); const t2 = mk({ cmp: () => 'vals:A_1' }); G.armTicket(t2); t2.pressed = true; const t3 = mk({ cmp: null }); G.armTicket(t3); t3.pressed = true; const t4 = mk(); G.armTicket(t4); t4.pressed = true;
    ok(!go(t0).ok && !go(t1).ok && !go(t2).ok && !go(t3).ok && !go(t4, VD({ FormBundleID: YID }), YID).ok && !go(t4, VD({ PeriodID: '1026' })).ok && !go(null).ok, 'ق.م على الموقع الحقيقي: من غير تسليح/ضغطة/مقارنة، أو مسودة/فترة تانية ⇒ ممنوع ' + JSON.stringify([go(t0).why, go(t1).why, go(t2).why, go(t3).why])); ok(go(t4).ok, 'ق.م على الموقع الحقيقي: كل الشروط ⇒ مسموح ' + go(t4).why); }
  // المصفوفة: كل تذكرة × كل طلب ⇒ يعدّي الزوجين الصح بس
  const RQ = { pay: rq(YD(), YID, YH), vat: rq(VD(), VID, VH), pay_on_vat_site: rq(YD(), YID, VH), vat_on_pay_site: rq(VD(), VID, YH) }, open = [];
  for (const k of ['pay', 'vat', 'draft', 'sign', '', 'constructor']) for (const [n0, r] of Object.entries(RQ)) for (const [cn, c] of [['VC', VC], ['YC', YC]]) if (G.submitVerdict(r, c, T(k)).ok) open.push(k + '>' + n0 + '>' + cn);
  ok(open.sort().join() === 'pay>pay>YC,vat>vat>VC', 'مسارين بس بيفتحوا وبشروطهم: ' + open.join());
  ok(!G.check(RQ.vat, VC).ok && !G.check(RQ.pay, YC).ok, 'من غير تذكرة: الاتنين ممنوعين في check'); { const t = T('vat'); ok(G.submitVerdict(RQ.vat, VC, t).ok && G.submitVerdict(RQ.vat, VC, t).why === 'used', 'تذكرة ق.م مرة واحدة'); }
  ok(G.paySubmitVerdict(RQ.vat, VC, T('vat')).why === 'no-ticket', 'المدخل القديم للمرتبات بس');
  for (const [nm, r, c] of [['فترة تانية', rq(VD({ PeriodID: '1026' }), VID, VH)], ['حساب تاني', rq(VD({ AccountID: '7000999999' }), VID, VH)], ['مسودة تانية', rq(VD({ FormBundleID: '600000000078' }), VID, VH)], ['نموذج المرتبات', rq(VD({ FormBundleTypeID: 'U001' }), VID, VH)], ['من غير الفترة', rq(VD({ PeriodID: undefined }), VID, VH)], ['من غير النموذج', rq(VD({ FormBundleTypeID: undefined }), VID, VH)], ['إنشاء + تقديم', rq(VD({ FormBundleID: '' }), '', VH, { m: 'POST', u: "Accounts('" + A + "')/FormBundles" })], ['APPROVED', rq(VD({ StatusID: 'APPROVED' }), VID, VH)], ['خانة توقيع', rq(VD({ Signature: 'x' }), VID, VH)], ['خانة سداد', rq(VD({ PaymentAmount: '1' }), VID, VH)], ['DRAFT', rq(VD({ StatusID: 'DRAFT' }), VID, VH)], ['DELETE', rq(VD(), VID, VH, { m: 'DELETE' })], ['موقع حقيقي بتذكرة اختبار', rq(VD(), VID, 'https://' + G.SITE_HOSTS[0]), { ...VC, site: [...VC.site, ...G.SITE_HOSTS] }], ['من غير تثبيت الحساب', RQ.vat, { ...VC, requireAcct: false }]]) { const t = T('vat'), x = G.submitVerdict(r, c || VC, t); ok(!x.ok && !t.used, 'ق.م بالتذكرة: ' + nm + ' ⇒ ممنوع (' + x.why + ')'); }
  for (const u of [SRV + 'SubmitFormBundle', SRV.replace('ERP_FMCA_MC_SRV', G.SRV_SUB) + 'ZDIGITAL_SIGNATURESet', '/sap/opu/odata/sap/ZEPAYMENT_SRV/PaymentSet', SRV + 'FormBundleRules']) for (const [k, c, H0] of [['vat', VC, VH], ['pay', YC, YH]]) { const r = { method: 'POST', url: H0 + u, headers: { 'content-type': J }, body: JSON.stringify({ d: k === 'vat' ? VD() : YD() }) }; ok(!G.submitVerdict(r, c, T(k)).ok && !G.check(r, c).ok, k + ': ' + u.split('/').pop() + ' ممنوع بالتذكرة ومن غيرها'); }
  for (const x of ['توقيع', 'توقيع وتقديم', 'سداد', 'دفع', 'اعتماد', 'إرسال', 'Submit', 'تقديم وسداد']) for (const k of ['pay', 'vat']) { const t = G.armTicket(G.submitTicket({ kind: k, id: VID, acct: A, period: PID0, dry: true })); if (G.payBtnVerdict(x, t).ok) ok(false, k + ' button ' + x); }
  // (مراجعة 2) المهلة · الجسم · FormProcess
  { const t = G.submitTicket({ kind: 'pay', id: YID, acct: A, period: PID0, cmp: () => '' }); ok(G.ticketExpired(t) && !G.payBtnVerdict('تقديم', t).ok, 'من غير تسليح ⇒ ولا ضغطة'); G.armTicket(t, 1000); ok(!G.ticketExpired(t, 61000) && G.ticketExpired(t, 61001) && G.ticketExpired(t, 999) && t.ttl === G.SUBMIT_TTL, 'المهلة 60 ثانية بالظبط'); G.armTicket(t, 50000); ok(t.armedAt === 1000 && G.submitTicket({ kind: 'pay', id: YID, acct: A, period: PID0, ttl: 9e9 }).ttl === 60000 && G.submitTicket({ kind: 'pay', id: YID, acct: A, period: PID0, dry: true, ttl: 9e9 }).ttl === 60000, 'التسليح مرة واحدة والمهلة ما بتتمدّش'); let th = 0; try { t.armedAt = Date.now(); } catch { th = 1; } ok(th && t.armedAt === 1000, 'armedAt ثابت');
    t.pressed = true; ok(G.submitVerdict(rq(YD(), YID, 'https://' + G.PAY_HOSTS[0]), { ...YC, dry: false, site: G.PAY_HOSTS }, t).why === 'expired' && !t.used, 'الطلب بعد المهلة ⇒ ممنوع'); }
  for (const [nm, cmp, why] of [['من غير مقارنة', null, 'body:no-compare'], ['فرق', () => 'figs:tax', 'body:figs:tax'], ['خطأ في المقارنة', () => { throw new Error('x'); }, 'body:unreadable'], ['مقارنة ما بترجّعش نص', () => undefined, 'body:undefined']]) { const t = T('pay', { cmp }); ok(G.submitVerdict(RQ.pay, YC, t).why === why && !t.used, 'الجسم: ' + nm + ' ⇒ ' + why); }
  { const t = T('pay', { proc: 'TAX_RETURN' }), R = (d, u = 'FormBundleRules') => G.submitRulesVerdict({ method: 'POST', url: YH + SRV + u, headers: { 'content-type': J }, body: typeof d === 'string' ? d : JSON.stringify({ d }) }, t), b = batch([{ cs: [{ m: 'POST', u: 'FormBundleRules', b: { d: { FormProcess: 'SUBMIT' } } }] }]);
    ok(R({ FormProcess: 'TAX_RETURN' }) === '' && R({ FormProcess: 'SUBMIT' }) === 'process' && R({}) === 'process' && R('{oops') === 'process' && R('{"d":{"FormProcess":"\\u0053UBMIT"}}') === 'process' && R({ FormProcess: 'TAX_RETURN', StatusID: 'DRAFT' }) === 'status' && R({ FormProcess: 'SUBMIT' }, 'UnlockObjects') === '' && G.submitRulesVerdict({ method: 'POST', url: YH + SRV + '$batch', headers: { 'content-type': b.ct }, body: b.body }, t) === 'process' && G.submitRulesVerdict({ method: 'POST', url: YH + SRV + 'FormBundleRules', headers: {}, body: '{"d":{"FormProcess":""}}' }, T('pay')) === 'process', 'FormBundleRules بعد الضغطة: نفس FormProcess بتاع الحساب بس'); }
  ok(G.payHardCheck({ method: 'POST', url: YH + SRV + 'FormBundleRules', headers: { 'content-type': J }, body: '{"d":{"FormProcess":"SUBMIT","RuleID":"01"}}' }).why === 'danger-val:FormProcess', 'FormProcess خطر ⇒ وقف في أي مهمة مرتبات');
  // النوافذ
  const W = G.SUBMIT_DLG, d = (t, x, b) => ({ title: t, text: x, btns: b }), WT = 'توجد رسائل تحذير/معلومات. هل لا تزال تريد تقديم النموذج؟', AT = 'برجاء تأكيد طلب التقديم', DV = G.submitDialogVerdict; ok(Object.isFrozen(W) && Object.isFrozen(W.warn), 'النوافذ ثابتة');
  ok(DV('pay', d('تنبيه', WT, ['موافق', 'إلغاء'])).press === 'موافق' && DV('vat', d('تنبيه', WT, ['موافق', 'إلغاء'])).id === 'warn' && DV('vat', d('تأكيد', AT, ['نعم', 'لا'])).press === 'نعم', 'النوافذ المعروفة ⇒ الرد المعروف');
  for (const [nm, k, x, s] of [['المرتبات: نافذة ق.م', 'pay', d('تأكيد', AT, ['نعم', 'لا'])], ['نص زيادة', 'pay', d('تنبيه', WT + ' سيتم السداد', ['موافق', 'إلغاء'])], ['عنوان تاني', 'vat', d('توقيع', WT, ['موافق', 'إلغاء'])], ['زرار زيادة', 'vat', d('تنبيه', WT, ['موافق', 'إلغاء', 'توقيع'])], ['زرار ناقص', 'vat', d('تأكيد', AT, ['نعم'])], ['مكررة', 'pay', d('تنبيه', WT, ['موافق', 'إلغاء']), ['warn']], ['التأكيد بعد التنبيه', 'vat', d('تأكيد', AT, ['نعم', 'لا']), ['warn']], ['فاضية', 'vat', d('', '', [])], ['نوع مجهول', 'toString', d('تنبيه', WT, ['موافق', 'إلغاء'])]]) ok(!DV(k, x, s).ok, 'نافذة ' + nm + ' ⇒ من غير رد (' + DV(k, x, s).why + ')');
}
console.log(fails ? 'FAIL ' + fails + '/' + n : 'ALL OK (' + n + ')');
process.exit(fails ? 1 : 0);
