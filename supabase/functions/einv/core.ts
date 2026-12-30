// «einv» core — الفاتورة الإلكترونية (مصلحة الضرائب المصرية) — **قراءة بس** بحساب الشركة على بوابة الممولين (invoicing.eta.gov.eg).
// (612_einv_read.sql) مفيش إرسال ولا توقيع — (V4.891) المسودات: قراءة (GET القائمة + مسودة واحدة) من غير تخزين · (675 · einvdraftw896) المرحلة 1: إنشاء/تعديل/حذف **مسودات** بس (WRITE_OK) بقرار المالك 16/12. الملف ده منطق خالص (من غير Deno.*) علشان يتجرب على بوابة وهمية محلياً:
//   node --experimental-strip-types tools/einv_mock/test.mjs
// كل الاعتماديات بتيجي في ctx: { fetch, rpc(fn, body), sleep(ms), now() }.
//
// ══════════ مكان التعديل الوحيد بعد أول تجربة حية: ENVS + FLOW_DEFAULT + SEARCH + READ_OK (تحت) ══════════
//  أو من غير نشر: app_config key «einv_flow» (JSON) بيتدمج فوق FLOW_DEFAULT (client_id/scope/redirect_path/mode/الحقول) — الـhosts عمرها ما بتتغير من برّه.
//
// افتراضات الدخول (من المصادر العامة + طريقة شغل المتصفح — **مش متأكد منها 100% لحد أول «اختبار الدخول»**):
//  A1. بوابة الممولين SPA بتعمل OpenID Connect «authorization code + PKCE» مع خادم الهوية id.eta.gov.eg (IdentityServer):
//      /connect/authorize ⇒ صفحة دخول ASP.NET (‎/Account/Login‎) فيها __RequestVerificationToken ⇒ POST ⇒ /connect/authorize/callback ⇒ رجوع للبوابة بـ ?code=
//      ⇒ /connect/token (code + code_verifier) ⇒ access_token (~15 دقيقة) + refresh_token لو الـscope فيه offline_access.
//  A2. client_id / scope / redirect_uri مش منشورين ⇒ بنكتشفهم من ملفات JS العلنية للبوابة (زي ما بنعمل في eu)، أو من override (einv_flow).
//  A3. واجهات القراءة على api.invoicing.eta.gov.eg بنفس التوكن (Bearer): documents/search (continuationToken) · documents/{uuid}/details|pdf
//      · api/v1/receipts/search · codetypes/requests/my (PageNumber/PageSize). أسماء البراميترات في SEARCH.
//  A4. بيانات الممول: من claims التوكن + /connect/userinfo (مفيش endpoint رسمي معروف لملف الممول).
//  A5. لو صفحة الدخول فيها captcha أو طلبت OTP/تحقق بخطوتين ⇒ وقف + تنبيه للمدير (مفيش أي محاولة تانية لوحدها).
//      أول رد «باسورد غلط» ⇒ وقف + قفل (lock = bad_pw) علشان الحساب ما يتقفلش من البوابة — المدير يأكد من الإعدادات.

// ── البيئات (الـhosts ثابتة في الكود — مفيش override) ──
// (V4.879) البوابة بقت بتدخل بـ«implicit» (response_type=id_token token · redirect=clientRoot+login · scope publicportals.bff.api)
//   والقراءة من api-portal (apiVersion 1) — اتأكدنا 15/12 من config.js وملفات البوابة العلنية بقراءة بس. الإيقاف: app_config einv_flow {"mode":"code"}.
export const ENVS: Record<string, { id: string; api: string; portal: string; bff?: string }> = {
  prod: { id: 'https://id.eta.gov.eg', api: 'https://api.invoicing.eta.gov.eg', portal: 'https://invoicing.eta.gov.eg', bff: 'https://api-portal.invoicing.eta.gov.eg' },
  preprod: { id: 'https://id.preprod.eta.gov.eg', api: 'https://api.preprod.invoicing.eta.gov.eg', portal: 'https://preprod.invoicing.eta.gov.eg', bff: 'https://api-portal.preprod.invoicing.eta.gov.eg' },
};
export const FLOW_DEFAULT = {
  mode: 'implicit',  // (V4.879) زي متصفح البوابة دلوقتي — 'code' (PKCE) ·                // 'code' (زي متصفح البوابة) — 'ropc' (grant_type=password) بس لو اتأكدنا إن البوابة بتسمح بيه
  client_id: '',                // فاضي ⇒ اكتشاف من ملفات البوابة
  scope: '',                    // فاضي ⇒ اكتشاف، وإلا 'openid profile InvoicingAPI offline_access'
  scope_fallback: 'openid profile InvoicingAPI offline_access',
  redirect_path: '',            // فاضي ⇒ اكتشاف، وإلا '/'
  user_field: '',               // فاضي ⇒ من فورم صفحة الدخول (أول input نص/إيميل)
  pw_field: '',                 // فاضي ⇒ input type=password
  ui_locales: 'ar',
  search: 'issue',              // (V4.883) زي البوابة: IssueDateFrom/To من غير اتجاه ⇒ الاتجاه من رقم المصدر · 'sub' = الطريقة القديمة (SubmissionDate + Direction)
};
export const SEARCH = {
  page: 100,                    // pageSize
  windowDays: 30,               // أقصى مدى لكل بحث (البوابة بتحدد المدى)
  overlapDays: 7, issueOverlapDays: 45,               // بنعيد قراءة آخر 7 أيام (الإلغاء/الرفض بيحصل خلال أيام من الإرسال)
  docFrom: 'submissionDateFrom', docTo: 'submissionDateTo', docDir: 'direction', dirIss: 'Sent', dirRec: 'Received',
  rcptFrom: 'DateTimeIssuedFrom', rcptTo: 'DateTimeIssuedTo', rcptDir: 'Direction', rcptIss: 'Submitted', rcptRec: 'Received', rcptPage: 'PageSize', rcptTok: 'ContinuationToken',
  codePage: 100,
};
export const PACE_MS = 800;     // هدوء: نداء واحد كل ~0.8 ث (شروط البوابة بتمنع الأتمتة الضارة)
export const MAX_CALLS = 120;   // أقصى نداءات API في التشغيلة الواحدة
export const BUDGET_MS = 110000;
// ── قائمة القراءة المسموحة (GET بس) — أي حاجة تانية بترمي «blocked» قبل ما تطلع من السيرفر ──
export const READ_OK: RegExp[] = [
  /^\/api\/v1\.0\/documents\/search$/,
  /^\/api\/v1\.0\/documents\/[0-9A-Za-z]{10,64}\/details$/,
  /^\/api\/v1\.0\/documents\/[0-9A-Za-z]{10,64}\/pdf$/,
  /^\/api\/v1\/receipts\/search$/,
  /^\/api\/v1\.0\/codetypes\/requests\/my$/,
  /^\/api\/v1\/documents\/search$/, /^\/api\/v1\/documents\/[0-9A-Za-z]{10,64}\/(details|pdf)$/, /^\/api\/v1\/codetypes\/requests\/my$/,   // (V4.879) api-portal
  /^\/api\/v1\/taxpayers\/\d{9}\/light$/, /^\/api\/v1\/taxpayers\/core\/light\/\d{9}$/,   // (V4.910 · einvxl910) بيانات ممول برقم التسجيل (زي «مستند جديد» على البوابة) — قراءة بس، من غير باراميترات
  /^\/api\/v1\/documents\/drafts$/, /^\/api\/v1\/documents\/drafts\/[0-9A-Za-z][0-9A-Za-z\-]{0,63}$/,   // (V4.891) المسودات — قراءة بس (القائمة + مسودة واحدة) — والباراميترات تحت (DRAFT_Q)
  /^\/api\/v1\/latesubmissions\/(lookups|config|current\/requests|current\/request\/[0-9A-Za-z][0-9A-Za-z\-]{0,63})$/,   // (743 · V4.924 late924) ⏰ طلبات الإرسال المتأخر من البوابة (الأسباب/الإعداد/القائمة/طلب واحد) — الباراميترات تحت (LATE_Q)
];
// (743 · V4.924 late924) ⏰ الإرسال المتأخر — مسارات بوابة الممولين (من ملف JS العلني للبوابة R-1105.3.1 — **الأشكال مش مجرّبة حيّاً لحد أول تشغيل**):
//   GET lookups ⇒ {requestReasons:[{id, code, namePrimaryLang, nameSecondaryLang}]} · GET config ⇒ {requestQuota, requestDurationInHours, requestWindow}
//   GET current/requests?RequestType=Invoice&Pn&Ps ⇒ صفحة {…, [requestNumber, requestType, activeFrom, activeTo, requestedBy, reason]} · GET current/request/{no} ⇒ واحد
//   POST current/request {requestType:'Invoice', reasonId, customReason} (Content-Type: application/json-patch+json · Accept: text/plain) ⇒ {requestNumber, consumedQuota, remainingQuota}
export const LATE_LIST = /^\/api\/v1\/latesubmissions\/current\/requests$/, LATE_RO = /^\/api\/v1\/latesubmissions\/(lookups|config|current\/request\/[0-9A-Za-z][0-9A-Za-z\-]{0,63})$/;
const LATE_Q: Record<string, RegExp> = { RequestType: /^(Invoice|Receipt)$/, Pn: /^\d{1,3}$/, Ps: /^\d{1,3}$/ };
export const LATE_W_OK = /^\/api\/v1\/latesubmissions\/current\/request$/;   // POST بس تحت purpose 'latereq'
// (V4.891) باراميترات المسودات المسموحة بالظبط: القائمة = OrderBy (+ Ps/Pn اختياري) · المسودة الواحدة = من غير باراميترات
export const TP_RE = /^\/api\/v1\/taxpayers\/(\d{9}\/light|core\/light\/\d{9})$/;   // (V4.910 · einvxl910)
export const DRAFT_LIST = /^\/api\/v1\/documents\/drafts$/, DRAFT_ONE = /^\/api\/v1\/documents\/drafts\/[0-9A-Za-z][0-9A-Za-z\-]{0,63}$/;
const DRAFT_Q: Record<string, RegExp> = { OrderBy: /^lastModificationDateTimeUtc$/, Ps: /^\d{1,3}$/, Pn: /^\d{1,3}$/ };
// (675 · einvdraftw896) قائمة الكتابة المسموحة — **المسودات بس** (قرار المالك 16/12 «المرحلة 1»): إنشاء/تعديل/حذف مسودة على البوابة، من غير أي توقيع ولا إرسال.
//   بتتفعّل بس لما purpose = 'draftw' (من Session.write) · من غير باراميترات · أي كتابة تانية (documentsubmissions, getsignabledata, templates, codes…) لسه Blocked.
export const WRITE_OK: { m: string; re: RegExp }[] = [
  { m: 'POST', re: /^\/api\/v1\/documents\/drafts$/ },
  { m: 'PUT', re: /^\/api\/v1\/documents\/drafts\/[0-9A-Za-z][0-9A-Za-z\-]{0,63}$/ },
  { m: 'DELETE', re: /^\/api\/v1\/documents\/drafts\/[0-9A-Za-z][0-9A-Za-z\-]{0,63}$/ },
];
// (684 · einvsign899) المرحلة 2 (التوقيع — بقرار المالك 17/12 «موافق على المرحلة 2») + المرحلة 3 (الإرسال — **مقفول**: p2.einv_submit افتراضي false ومحتاج موافقة منفصلة):
//   purpose 'sign'   ⇒ PUT getsignabledata بس (مقارنة النص المعياري بتاعنا بنص البوابة — مفيش أي حفظ على البوابة)
//   purpose 'submit' ⇒ POST documentsubmissions (/ui زي متصفح البوابة، أو الرسمي) + DELETE /drafts/{id} بعد القبول (زي InvoPort) — من غير باراميترات
export const SIGN_OK = /^\/api\/v1\/pipeline\/validations\/documents\/pipeline\/processors\/getsignabledata$/;
export const SUBMIT_OK = /^\/api\/v1\/documentsubmissions(\/ui)?$/;
// (715 · einvcx913) إلغاء مستند صادر — ETA SDK «Cancel Document»: PUT /api/v1.0/documents/state/{uuid}/state {status:"cancelled", reason} (البوابة: /api/v1/… على api-portal)
//   بيتفعّل بس لما purpose = 'cancel' (runCancel) · PUT بس · من غير باراميترات · decline/reject وأي حالة تانية لسه Blocked.
export const CANCEL_OK = /^\/api\/v1(\.0)?\/documents\/state\/[0-9A-Za-z]{10,64}\/state$/;
const ID_GET_OK = [/^\/\.well-known\/openid-configuration$/, /^\/connect\/userinfo$/];                      // قراءة
const ID_GET_LOGIN = /^\/[A-Za-z0-9_.\-\/]{1,100}$/;                                                            // خطوات الدخول (authorize/Account/Login/callback…) — GET بس
const ID_POST_OK = [/^\/connect\/token$/, /^\/(identity\/)?account\/login$/i, /^\/(identity\/)?account\/selecttaxpayer$/i];   // الدخول نفسه + اختيار الممول (V4.880)
const PORTAL_GET_OK = /^\/([A-Za-z0-9_\-\/.]{0,120}\.(js|json)|)$/;            // الصفحة الرئيسية + ملفات js/json العلنية (للاكتشاف) — من غير توكن
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';

export class Blocked extends Error { constructor(m: string) { super('blocked: ' + m); this.name = 'Blocked'; } }
export type Ctx = { fetch: typeof fetch; rpc: (fn: string, body: unknown) => Promise<any>; sleep: (ms: number) => Promise<void>; now: () => number; mac?: (s: string) => Promise<string>; E?: { id: string; api: string; portal: string } };

// ── الحارس: كل طلب بيعدّي من هنا ──
export type Purpose = 'read' | 'login' | 'draftw' | 'sign' | 'submit' | 'cancel' | 'reject' | 'latereq';   // (729 · V4.919 einvrej) 'reject' · (743 · V4.924) 'latereq'
export function guard(method: string, url: string, E: { id: string; api: string; portal: string }, purpose: Purpose = 'read'): 'api' | 'id' | 'portal' {
  let u: URL; try { u = new URL(url); } catch { throw new Blocked('url'); }
  const o = u.origin, m = method.toUpperCase();
  if (o === new URL(E.api).origin) {
    if (m !== 'GET' && purpose === 'draftw' && !u.search && WRITE_OK.some((w) => w.m === m && w.re.test(u.pathname))) return 'api';   // (675) كتابة المسودات بس
    if (m === 'PUT' && purpose === 'sign' && !u.search && SIGN_OK.test(u.pathname)) return 'api';   // (684) النص القابل للتوقيع من البوابة (مقارنة)
    if (purpose === 'submit' && !u.search && ((m === 'POST' && SUBMIT_OK.test(u.pathname)) || (m === 'DELETE' && DRAFT_ONE.test(u.pathname)))) return 'api';   // (684) الإرسال + حذف المسودة بعد القبول
    if (m === 'PUT' && purpose === 'cancel' && !u.search && CANCEL_OK.test(u.pathname)) return 'api';   // (715) طلب إلغاء مستند صادر بس
    if (m === 'PUT' && purpose === 'reject' && !u.search && CANCEL_OK.test(u.pathname)) return 'api';   // (729 · V4.919 einvrej) طلب رفض مستند مستلم بس (نفس المسار، جسم status:"rejected")
    if (m === 'POST' && purpose === 'latereq' && !u.search && LATE_W_OK.test(u.pathname)) return 'api';   // (743 · V4.924 late924) طلب إرسال متأخر جديد بس
    if (m !== 'GET') throw new Blocked(m + ' ' + u.pathname);
    if (!READ_OK.some((r) => r.test(u.pathname))) throw new Blocked('GET ' + u.pathname);
    if (DRAFT_LIST.test(u.pathname)) { for (const [k, v] of u.searchParams) if (!DRAFT_Q[k] || !DRAFT_Q[k].test(v)) throw new Blocked('GET ' + u.pathname + ' ?' + k); if (!u.searchParams.has('OrderBy')) throw new Blocked('GET ' + u.pathname + ' OrderBy'); }   // (V4.891)
    if (DRAFT_ONE.test(u.pathname) && u.search) throw new Blocked('GET ' + u.pathname + ' ?');
    if (TP_RE.test(u.pathname) && u.search) throw new Blocked('GET ' + u.pathname + ' ?');   // (V4.910)
    if (LATE_LIST.test(u.pathname)) { for (const [k, v] of u.searchParams) if (!LATE_Q[k] || !LATE_Q[k].test(v)) throw new Blocked('GET ' + u.pathname + ' ?' + k); if (!u.searchParams.has('RequestType')) throw new Blocked('GET ' + u.pathname + ' RequestType'); }   // (743 · V4.924)
    if (LATE_RO.test(u.pathname) && u.search) throw new Blocked('GET ' + u.pathname + ' ?');   // (743 · V4.924)
    return 'api';
  }
  if (o === new URL(E.id).origin) {
    if (m === 'GET' && (ID_GET_OK.some((r) => r.test(u.pathname)) || (purpose === 'login' && ID_GET_LOGIN.test(u.pathname)))) return 'id';
    if (m === 'POST' && purpose === 'login' && ID_POST_OK.some((r) => r.test(u.pathname))) return 'id';
    throw new Blocked(m + ' id' + u.pathname);
  }
  if (o === new URL(E.portal).origin) {
    if (m === 'GET' && PORTAL_GET_OK.test(u.pathname)) return 'portal';
    if (m === 'GET' && purpose === 'login') return 'portal';   // رجوع الـredirect_uri (ما بنفتحوش — بس بنقرا الـcode من الـLocation)
    throw new Blocked(m + ' portal' + u.pathname);
  }
  throw new Blocked('host ' + u.host);
}

// ── جرة كوكيز ──
export class Jar {
  m = new Map<string, string>();
  take(h: Headers) {
    const all: string[] = (h as any).getSetCookie ? (h as any).getSetCookie() : (h.get('set-cookie') ? h.get('set-cookie')!.split(/,(?=\s*[^;,=\s]+=)/) : []);
    for (const c of all) { const kv = c.split(';')[0]; const i = kv.indexOf('='); if (i > 0) this.m.set(kv.slice(0, i).trim(), kv.slice(i + 1).trim()); }
  }
  hdr() { return [...this.m].map(([k, v]) => `${k}=${v}`).join('; '); }
}

type Res = { st: number; loc: string; ct: string; text: string; j: any; raw?: Response; err?: string };
async function http(ctx: Ctx, E: any, method: string, url: string, o: { jar?: Jar; hdr?: Record<string, string>; body?: string; form?: boolean; purpose?: Purpose; stream?: boolean; accept?: string } = {}): Promise<Res> {
  guard(method, url, E, o.purpose || 'read');
  const ac = new AbortController(), tm = setTimeout(() => ac.abort(), 25000);
  try {
    const r = await ctx.fetch(url, { method, redirect: 'manual', signal: ac.signal, body: o.body,
      headers: { 'User-Agent': UA, Accept: o.accept || 'application/json, text/plain, */*', 'Accept-Language': 'ar,en;q=0.8', ...(o.form ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}),
        ...(o.jar && o.jar.m.size ? { Cookie: o.jar.hdr() } : {}), ...(o.hdr || {}) } });
    if (o.jar) o.jar.take(r.headers);
    const loc = r.headers.get('location') || '', ct = (r.headers.get('content-type') || '').split(';')[0];
    if (o.stream && r.status === 200) return { st: 200, loc, ct, text: '', j: null, raw: r };
    const t = await r.text(); let j: any = null; if (/json/.test(ct) || /^\s*[{[]/.test(t)) { try { j = JSON.parse(t); } catch { /* */ } }
    return { st: r.status, loc, ct, text: t, j };
  } catch (e) { if (e instanceof Blocked) throw e; return { st: 0, loc: '', ct: '', text: '', j: null, err: String((e as Error)?.name || e).slice(0, 60) }; }
  finally { clearTimeout(tm); }
}

// ── أدوات ──
const b64url = (u: Uint8Array) => { let s = ''; for (const c of u) s += String.fromCharCode(c); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
const rnd = (n: number) => b64url(crypto.getRandomValues(new Uint8Array(n)));
async function pkce() { const v = rnd(48); const d = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(v))); return { v, c: b64url(d) }; }
export function jwtClaims(t: string): any { try { const p = t.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'); const bin = atob(p + '='.repeat((4 - p.length % 4) % 4)); return JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)))); } catch { return {}; } }
const attr = (tag: string, a: string) => { const m = tag.match(new RegExp('\\b' + a + '\\s*=\\s*("([^"]*)"|\'([^\']*)\'|([^\\s>]+))', 'i')); return m ? (m[2] ?? m[3] ?? m[4] ?? '') : null; };
// (V4.880) البوابة بتكتب العربي في صفحة «اختر الممول» كـ &#x637; ⇒ فك الكيانات الرقمية (hex/عشري) كلها
const unent = (s: string) => s.replace(/&#x([0-9a-f]{1,6});/gi, (_m, h) => { const c = parseInt(h, 16); return c > 0 && c < 0x110000 ? String.fromCodePoint(c) : ''; })
  .replace(/&#([0-9]{1,7});/g, (_m, d) => { const c = parseInt(d, 10); return c > 0 && c < 0x110000 ? String.fromCodePoint(c) : ''; }).replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#x2F;/gi, '/');
const CAPTCHA = /g-recaptcha|grecaptcha|hcaptcha|data-sitekey|captcha/i;
const OTP = /two-?factor|\b2fa\b|\botp\b|verification\s*code|LoginWith2fa|\bmfa\b|رمز\s*التحقق|كود\s*التحقق|كلمة\s*المرور\s*لمرة/i;
// (V4.880) الرابط: نفحص المسار بس (مفكوك) — «%2Fauthorize» جوه ReturnUrl كان بيطابق «2fa» فالدخول كان بيقف «otp» غلط
const OTP_URL = (u: string) => { try { return /LoginWith2fa|two-?factor|\/otp\b|\/mfa\b|verify-?code/i.test(new URL(u).pathname); } catch { return false; } };
const LOCKOUT = /locked\s*out|lockout|account\s*(is\s*)?locked|تم\s*(قفل|إيقاف)\s*الحساب|الحساب\s*مقفل/i;
const BADPW = /invalid\s*(username|user\s*name|email|login|password|credentials)|incorrect|wrong\s*password|غير\s*صحيح|خطأ\s*في\s*(اسم|كلمة)|validation-summary-errors|field-validation-error/i;

export function parseLoginForm(html: string, base: string, flow: any) {
  const forms = [...html.matchAll(/<form\b[^>]*>[\s\S]*?<\/form>/gi)].map((m) => m[0]);
  const f = forms.find((x) => /type\s*=\s*["']?password/i.test(x));
  if (!f) return null;
  const open = f.match(/<form\b[^>]*>/i)![0];
  const action = new URL(unent(attr(open, 'action') || ''), base).toString();
  const fields: Record<string, string> = {}; let pw = flow.pw_field || '', user = flow.user_field || '';
  for (const m of f.matchAll(/<input\b[^>]*>/gi)) {
    const t = m[0], n = attr(t, 'name'); if (!n) continue; const ty = (attr(t, 'type') || 'text').toLowerCase();
    if (ty === 'password') { if (!pw) pw = n; continue; }
    if (ty === 'hidden') { fields[n] = unent(attr(t, 'value') || ''); continue; }
    if (ty === 'checkbox' || ty === 'radio') { if (/remember/i.test(n)) fields[n] = 'false'; continue; }
    if ((ty === 'text' || ty === 'email') && !user) user = n;
  }
  for (const m of f.matchAll(/<button\b[^>]*>/gi)) { const n = attr(m[0], 'name'), v = attr(m[0], 'value'); if (n && v && /login|sign|دخول/i.test(v)) fields[n] = v; }
  return { action, fields, user, pw, captcha: CAPTCHA.test(f) };
}

// (V4.880) صفحة «من فضلك اختر الممول» (/Account/SelectTaxpayer) — يوزر واحد عليه كذا شركة: فورم فيه <select> + hidden
export function parseSelectForm(html: string, base: string) {
  const forms = [...html.matchAll(/<form\b[^>]*>[\s\S]*?<\/form>/gi)].map((m) => m[0]);
  const f = forms.find((x) => /<select\b/i.test(x) && !/type\s*=\s*["']?password/i.test(x));
  if (!f) return null;
  const open = f.match(/<form\b[^>]*>/i)![0];
  const action = new URL(unent(attr(open, 'action') || ''), base).toString();
  const fields: Record<string, string> = {};
  for (const m of f.matchAll(/<input\b[^>]*>/gi)) { const t = m[0], n = attr(t, 'name'); if (n && (attr(t, 'type') || 'text').toLowerCase() === 'hidden') fields[n] = unent(attr(t, 'value') || ''); }
  for (const m of f.matchAll(/<button\b[^>]*>/gi)) { const n = attr(m[0], 'name'), v = attr(m[0], 'value'); if (n && v) fields[n] = unent(v); }
  const sm = f.match(/<select\b[^>]*>([\s\S]*?)<\/select>/i)!; const sel = attr(sm[0].match(/<select\b[^>]*>/i)![0], 'name') || '';
  const opts = [...sm[1].matchAll(/<option\b([^>]*)>([\s\S]*?)<\/option>/gi)].map((m) => ({ v: unent(attr('<o ' + m[1] + '>', 'value') ?? ''), t: unent(m[2].replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim(), on: /\bselected\b/i.test(m[1]) }))
    .filter((o) => o.v !== '');
  return sel ? { action, fields, sel, opts } : null;
}
// (646) rin = رقم التسجيل (وضع الشركات): بيتطابق مع قيمة الاختيار أو رقم ظاهر في النص · بعده الاسم بالظبط · بعده جزء من الاسم (في وضع الشركات لازم يبقى واحد بس)
export const arNorm = (s: string) => String(s || '').toLowerCase().replace(/[\u064B-\u065F\u0670\u0640]/g, '').replace(/[أإآٱ]/g, 'ا').replace(/[ىئ]/g, 'ي').replace(/ؤ/g, 'و').replace(/ة/g, 'ه').replace(/ء/g, '').replace(/\s+/g, '');
export function pickTaxpayer(opts: { v: string; t: string; on: boolean }[], want: string, rin = '') {
  const w = String(want || '').replace(/\s+/g, ' ').trim(), r = /^\d{9}$/.test(String(rin || '')) ? String(rin) : '';
  if (r) { const re = new RegExp('(^|\\D)' + r + '(\\D|$)'); const x = opts.find((o) => o.v === r) || opts.find((o) => re.test(o.v) || re.test(o.t)); if (x) return x; }
  if (w) {
    const x = opts.find((o) => o.v === w) || opts.find((o) => o.t === w); if (x) return x;
    const nw = arNorm(w), xn = opts.filter((o) => arNorm(o.t) === nw); if (xn.length === 1) return xn[0];   // (V4.880) خليفه/خليفة، على/علي، همزات، مسافات
    const inc = opts.filter((o) => arNorm(o.t).includes(nw));
    return r ? (inc.length === 1 ? inc[0] : null) : inc[0] || null;   // المحدد في الإعدادات (رقم/جزء من الاسم) — لو مش لاقيه ⇒ وقف
  }
  if (r) return null;
  return opts.find((o) => o.on) || opts[0] || null;   // الافتراضي: المختار في الصفحة وإلا الأول
}

// ── اكتشاف client_id/scope/redirect من ملفات البوابة العلنية (من غير دخول ولا توكن) ──
export async function discover(ctx: Ctx, E: any) {
  const out: any = { srcs: 0 };
  const pg = await http(ctx, E, 'GET', E.portal + '/', { accept: 'text/html' }); await ctx.sleep(300);
  const srcs = [...(pg.text || '').matchAll(/<script[^>]+src=["']([^"']+\.js)["']/gi)].map((m) => m[1]).filter((s) => !/^https?:\/\//.test(s) || s.startsWith(E.portal));
  const files = [...srcs.sort((a, b) => (/main/.test(b) ? 1 : 0) - (/main/.test(a) ? 1 : 0)).slice(0, 6).map((s) => new URL(s, E.portal + '/').toString()),
    E.portal + '/assets/config.json', E.portal + '/config.json', E.portal + '/assets/env.json'];
  for (const f of files) {
    if (out.client_id && out.redirect_path) break;
    let r: Res; try { r = await http(ctx, E, 'GET', f, { accept: '*/*' }); } catch { continue; }
    await ctx.sleep(300); out.srcs++;
    const t = r.st === 200 ? r.text : ''; if (!t) continue;
    const near = (re: RegExp) => { const m = t.match(re); return m ? m[1] : ''; };
    out.client_id ||= near(/["']?client_?id["']?\s*[:=]\s*["'`]([A-Za-z0-9_.\-]{3,80})["'`]/i);
    const sc = near(/["']?scope["']?\s*[:=]\s*["'`]([A-Za-z0-9_ .:\-]{3,200})["'`]/i); if (sc && /openid/.test(sc)) out.scope ||= sc;
    const rd = near(/["']?redirect_?uri["']?\s*[:=]\s*[^,;}]{0,80}?["'`](\/[A-Za-z0-9_\-\/]{1,60}|https?:\/\/[^"'`]{4,120})["'`]/i);
    if (rd) out.redirect_path ||= rd.startsWith('http') ? (new URL(rd).origin === new URL(E.portal).origin ? new URL(rd).pathname : '') : rd;
    const rt = near(/["']?response_?type["']?\s*[:=]\s*["'`]([a-z_ ]{2,30})["'`]/i); if (rt) out.response_type ||= rt;
  }
  return out;
}

export function flowOf(cred: any) {
  const f: any = { ...FLOW_DEFAULT }, ok = (k: string, v: any, re: RegExp) => { if (typeof v === 'string' && re.test(v)) f[k] = v; };
  for (const src of [cred?.flow || {}, cred?.flow_ovr || {}]) {   // المكتشف قبل كده ⇒ وفوقه override المالك
    ok('mode', src.mode, /^(code|ropc|implicit)$/); ok('client_id', src.client_id, /^[A-Za-z0-9_.\-]{3,80}$/); ok('scope', src.scope, /^[A-Za-z0-9_ .:\-]{3,200}$/);
    ok('redirect_path', src.redirect_path, /^\/[A-Za-z0-9_\-\/]{0,60}$/); ok('taxpayer', src.taxpayer, /^[^<>"]{1,120}$/); ok('taxpayer_rin', src.taxpayer_rin, /^\d{9}$/); ok('user_field', src.user_field, /^[A-Za-z0-9_.\-]{1,60}$/); ok('pw_field', src.pw_field, /^[A-Za-z0-9_.\-]{1,60}$/); ok('search', src.search, /^(issue|sub)$/); ok('keep_json', src.keep_json, /^(on|off)$/); ok('full', src.full, /^(on|off)$/);
  }
  return f;
}

// ── الدخول (زي المتصفح) ⇒ {sess} أو {stop: bad_pw|captcha|otp|lockout|login_unknown} أو {err: flow|net} ──
export type LoginOut = { sess?: any; stop?: string; err?: string; why?: string; flow?: any; co?: boolean };   // (646) co = مشكلة في الشركة دي بس (مش في الحساب) ⇒ من غير قفل عام
export async function login(ctx: Ctx, E: any, cred: any, sink?: { opts?: { v: string; t: string }[] }): Promise<LoginOut> {   // (696) sink.opts = قائمة «اختر الممول» (اكتشاف شركات حساب إضافي)
  const flow = flowOf(cred), jar = new Jar();
  let oc = await http(ctx, E, 'GET', E.id + '/.well-known/openid-configuration', { jar }); const t0 = ctx.now();
  for (let i = 0; i < 2 && oc.st === 0 && ctx.now() - t0 < 30000; i++) { await ctx.sleep(3000); oc = await http(ctx, E, 'GET', E.id + '/.well-known/openid-configuration', { jar }); }   // (V5.016) موقع المصلحة بيقفل الاتصال أحياناً ⇒ محاولتين كمان
  await ctx.sleep(300);
  if (oc.st !== 200 || !oc.j) return { err: oc.st ? 'flow' : 'net', why: 'openid-configuration ' + oc.st };
  const same = (u: any) => { try { return typeof u === 'string' && new URL(u).origin === new URL(E.id).origin; } catch { return false; } };
  if (!same(oc.j.authorization_endpoint) || !same(oc.j.token_endpoint)) return { err: 'flow', why: 'endpoints host' };
  const tokenUrl = oc.j.token_endpoint;
  let found: any = {};
  if (!flow.client_id || !flow.redirect_path || !flow.scope) {
    found = await discover(ctx, E);
    if (!flow.client_id && found.client_id) flow.client_id = found.client_id;
    if (!flow.scope && found.scope) flow.scope = found.scope;
    if (!flow.redirect_path && found.redirect_path) flow.redirect_path = found.redirect_path;
  }
  flow.scope ||= flow.scope_fallback; flow.redirect_path ||= flow.mode === 'implicit' ? '/login' : '/';   // (V4.879) oidc-client: clientRoot + "login"
  const keep: any = { client_id: flow.client_id, scope: flow.scope, redirect_path: flow.redirect_path, mode: flow.mode };
  if (!flow.client_id) return { err: 'flow', why: 'client_id مش لاقيه في ملفات البوابة (اكتبه في app_config einv_flow)', flow: keep };
  const redirect = E.portal + flow.redirect_path;
  const tok = async (body: Record<string, string>) => {
    const r = await http(ctx, E, 'POST', tokenUrl, { jar, form: true, purpose: 'login', body: new URLSearchParams(body).toString() }); await ctx.sleep(300);
    return r;
  };
  const sessOf = (j: any) => ({ at: j.access_token, rt: j.refresh_token || '', exp: ctx.now() + Math.max(60, Number(j.expires_in) || 900) * 1000, ct: flow.client_id, tu: tokenUrl });
  if (flow.mode === 'ropc') {
    const r = await tok({ grant_type: 'password', username: cred.user, password: cred.pw, client_id: flow.client_id, scope: flow.scope });
    if (r.st === 200 && r.j?.access_token) return { sess: sessOf(r.j), flow: keep };
    if (r.j?.error === 'invalid_grant') return { stop: 'bad_pw', why: String(r.j?.error_description || '').slice(0, 120), flow: keep };
    return { err: r.st ? 'flow' : 'net', why: 'token ' + r.st + ' ' + (r.j?.error || ''), flow: keep };
  }
  const pk = await pkce(), state = rnd(16), nonce = rnd(16), imp = flow.mode === 'implicit';
  let url = oc.j.authorization_endpoint + '?' + new URLSearchParams(imp
    ? { client_id: flow.client_id, redirect_uri: redirect, response_type: 'id_token token', scope: flow.scope, state, nonce, ui_locales: flow.ui_locales }
    : { client_id: flow.client_id, redirect_uri: redirect, response_type: 'code', scope: flow.scope, state, nonce, code_challenge: pk.c, code_challenge_method: 'S256', ui_locales: flow.ui_locales }).toString();
  let impTok: any = null;
  let page: Res | null = null, hops = 0, code = '';
  const atRedirect = (u: string) => u.startsWith(redirect) || (u.startsWith(E.portal) && /[?#&](code|error|access_token)=/.test(u));
  const takeCode = (u: string) => { const q = new URL(u); const p = new URLSearchParams(q.hash.length > 1 ? q.hash.replace(/^#/, '') : q.search); if (p.get('state') !== state) return 'state'; if (p.get('error')) return 'error:' + p.get('error');
    if (imp) { const at = p.get('access_token') || ''; if (!at) return ''; impTok = { access_token: at, expires_in: p.get('expires_in') }; return 'implicit'; }
    return p.get('code') || ''; };
  // (1) authorize ⇒ صفحة الدخول
  while (hops++ < 8) {
    const r = await http(ctx, E, 'GET', url, { jar, accept: 'text/html', purpose: 'login' }); await ctx.sleep(300);
    if (r.st >= 300 && r.st < 400 && r.loc) { const nx = new URL(r.loc, url).toString(); if (atRedirect(nx)) { code = takeCode(nx); break; } url = nx; continue; }
    page = r; break;
  }
  if (!code) {
    if (!page || page.st !== 200) return { err: page?.st ? 'flow' : 'net', why: 'login page ' + (page?.st ?? 0), flow: keep };
    if (OTP.test(page.text) && !/type\s*=\s*["']?password/i.test(page.text)) return { stop: 'otp', flow: keep };
    const F = parseLoginForm(page.text, url, flow);
    if (!F) return { err: 'flow', why: 'فورم الدخول مش لاقيه', flow: keep };
    if (F.captcha || CAPTCHA.test(page.text)) return { stop: 'captcha', flow: keep };   // قبل ما نبعت كلمة المرور
    if (!F.user || !F.pw) return { err: 'flow', why: 'حقول الدخول', flow: keep };
    const body = new URLSearchParams({ ...F.fields, [F.user]: cred.user, [F.pw]: cred.pw }).toString();
    // (2) إرسال بيانات الدخول — مرة واحدة بس
    const r = await http(ctx, E, 'POST', F.action, { jar, form: true, purpose: 'login', body, accept: 'text/html', hdr: { Origin: new URL(E.id).origin, Referer: url } }); await ctx.sleep(300);
    if (r.st === 0) return { err: 'net', why: r.err || '', flow: keep };
    if (r.st >= 300 && r.st < 400 && r.loc) {
      let nx = new URL(r.loc, F.action).toString();
      if (OTP_URL(nx)) return { stop: 'otp', flow: keep };
      if (LOCKOUT.test(nx)) return { stop: 'lockout', flow: keep };
      // (3) نكمّل الـredirects لحد رجوع البوابة بالـcode
      let k = 0, picked = '';
      while (k++ < 8 && !atRedirect(nx)) {
        const g = await http(ctx, E, 'GET', nx, { jar, accept: 'text/html', purpose: 'login' }); await ctx.sleep(300);
        if (g.st >= 300 && g.st < 400 && g.loc) { nx = new URL(g.loc, nx).toString(); if (OTP_URL(nx)) return { stop: 'otp', flow: keep }; continue; }
        if (g.st === 200 && !picked && /selecttaxpayer/i.test(new URL(nx).pathname)) {   // (V4.880) اختيار الممول — مرة واحدة
          const SF = parseSelectForm(g.text, nx);
          if (!SF || !SF.opts.length) return { stop: 'login_unknown', why: 'صفحة اختيار الممول من غير قائمة', flow: keep };
          if (sink) sink.opts = SF.opts.slice(0, 50).map((x) => ({ v: String(x.v).slice(0, 60), t: String(x.t).slice(0, 160) }));   // (696)
          const o = pickTaxpayer(SF.opts, flow.taxpayer, flow.taxpayer_rin);
          if (!o) return { stop: 'login_unknown', why: 'الممول المحدد مش في القائمة: ' + SF.opts.map((x) => x.t).join(' / ').slice(0, 300), flow: keep, co: !!flow.taxpayer_rin };
          picked = o.t;
          const p = await http(ctx, E, 'POST', SF.action, { jar, form: true, purpose: 'login', accept: 'text/html', body: new URLSearchParams({ ...SF.fields, [SF.sel]: o.v }).toString(), hdr: { Origin: new URL(E.id).origin, Referer: nx } }); await ctx.sleep(300);
          if (p.st >= 300 && p.st < 400 && p.loc) { nx = new URL(p.loc, SF.action).toString(); continue; }
          return { stop: 'login_unknown', why: 'بعد اختيار الممول ' + p.st, flow: keep };
        }
        if (g.st === 200 && OTP.test(g.text)) return { stop: 'otp', flow: keep };
        if (g.st === 200 && CAPTCHA.test(g.text)) return { stop: 'captcha', flow: keep };
        return { stop: 'login_unknown', why: 'بعد الدخول ' + g.st, flow: keep };   // صفحة موافقة/غير متوقعة ⇒ وقف (مش هنعيد إرسال كلمة المرور)
      }
      if (!atRedirect(nx)) return { stop: 'login_unknown', why: 'redirects', flow: keep };
      code = takeCode(nx); if (picked) keep.taxpayer_name = picked;
    } else {
      const t = r.text || '';
      if (LOCKOUT.test(t)) return { stop: 'lockout', flow: keep };
      if (OTP.test(t) && !/type\s*=\s*["']?password/i.test(t)) return { stop: 'otp', flow: keep };
      if (CAPTCHA.test(t)) return { stop: 'captcha', flow: keep };
      if (/type\s*=\s*["']?password/i.test(t) || BADPW.test(t)) return { stop: 'bad_pw', flow: keep };
      return { stop: 'login_unknown', why: 'رد الدخول ' + r.st, flow: keep };
    }
  }
  if (!code || code === 'state' || code.startsWith('error:')) return { stop: 'login_unknown', why: 'code ' + (code || 'none'), flow: keep };
  if (imp) return impTok ? { sess: sessOf(impTok), flow: keep } : { stop: 'login_unknown', why: 'token none', flow: keep };   // (V4.879) التوكن جه في الـ#fragment
  // (4) تبديل الـcode بالتوكن
  const t = await tok({ grant_type: 'authorization_code', code, redirect_uri: redirect, client_id: flow.client_id, code_verifier: pk.v });
  if (t.st === 200 && t.j?.access_token) return { sess: sessOf(t.j), flow: keep };
  return { err: t.st ? 'flow' : 'net', why: 'token ' + t.st + ' ' + String(t.j?.error || '').slice(0, 40), flow: keep };
}

export async function refresh(ctx: Ctx, E: any, s: any) {
  if (!s?.rt || !s?.tu || !s?.ct) return null;
  try { if (new URL(s.tu).origin !== new URL(E.id).origin) return null; } catch { return null; }
  const r = await http(ctx, E, 'POST', s.tu, { form: true, purpose: 'login', body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: s.rt, client_id: s.ct }).toString() }); await ctx.sleep(300);
  if (r.st === 200 && r.j?.access_token) return { at: r.j.access_token, rt: r.j.refresh_token || s.rt, exp: ctx.now() + Math.max(60, Number(r.j.expires_in) || 900) * 1000, ct: s.ct, tu: s.tu };
  return null;
}

// ── بيانات الممول: claims آمنة بس (من غير إيميل/موبايل/رقم قومي/معرّفات جلسة) ──
const TP_OK = /taxpayer|rin|tin|registration|name|company|org|branch|activity|type/i, TP_NO = /email|phone|mobile|national|nid|passport|sid|jti|amr|idp|nonce|hash|_at$|^at_|^sub$|^iss$|^aud$|^exp$|^iat$|^nbf$|auth_time|client|scope/i;
export function taxpayerOf(...objs: any[]) {
  const o: any = {};
  for (const src of objs) for (const k of Object.keys(src || {}).slice(0, 60)) {
    const v = src[k]; if (!TP_OK.test(k) || TP_NO.test(k)) continue;
    if (typeof v === 'string' && v.length <= 160 && !/@/.test(v)) o[k] = v; else if (typeof v === 'number') o[k] = v;
  }
  return o;
}

// (646) أرقام التسجيل (9 أرقام) في claims التوكن — من المفاتيح اللي شكلها رقم ممول بس
export function rinsOf(at: string): string[] {
  const tp = taxpayerOf(jwtClaims(at)), out = new Set<string>();
  for (const [k, v] of Object.entries(tp)) if (/rin|tin|regist|tax.?id|taxpayer.?id/i.test(k) && /^\d{9}$/.test(String(v))) out.add(String(v));
  return [...out];
}

// ══ (646) كذا شركة (ممول) تحت نفس مستخدم البوابة ══
//  cred.cos = [{rin, nm}] (المفعّلة بس، من einv_cred لو p2.einv_multi شغال) — فاضية ⇒ كل حاجة زي الأول بالظبط.
//  الجلسات: سر واحد في Vault فيه {"m": {rin: جلسة}} · المؤشر لكل شركة بمفاتيح «<rin>:iss» … · الحالة لكل شركة في co_st.
//  مشكلة في شركة (مش في القائمة / رقم تسجيل مختلف) ⇒ بتتسجل للشركة دي بس ونكمّل الباقي (من غير قفل عام).
//  وقف على مستوى الحساب (باسورد غلط/كابتشا/OTP/قفل) ⇒ قفل عام زي الأول ووقف كل الشركات.
// (696) حسابات بوابة إضافية: الشركة ممكن تيجي بـ acc (رقم الحساب) + user/pw الخاصين بيه (من einv_cred بمفتاح الخدمة بس) ⇒ الدخول للشركة دي ببيانات حسابها.
//   وقف على مستوى الحساب الإضافي (باسورد غلط/كابتشا/OTP/قفل) ⇒ مشكلة في شركاته بس (co) + قفل الحساب ده لوحده (einv_acc_mark) — الحساب الأساسي والشركات التانية تكمّل.
export type Co = { rin: string; nm: string; acc?: number; anm?: string; user?: string; pw?: string };
const accOk = (c: any) => c.acc == null || c.acc === 0 || (Number.isInteger(c.acc) && c.acc > 0 && typeof c.user === 'string' && c.user !== '' && typeof c.pw === 'string' && c.pw !== '');
export const cosOf = (cred: any): Co[] => (Array.isArray(cred?.cos) ? cred.cos : [])
  .filter((c: any) => c && /^\d{9}$/.test(String(c.rin)) && typeof c.nm === 'string' && c.nm.trim().length >= 2 && !/[<>"]/.test(c.nm) && accOk(c))
  .map((c: any) => { const o: Co = { rin: String(c.rin), nm: c.nm.replace(/\s+/g, ' ').trim() }; if (c.acc > 0) { o.acc = c.acc; o.user = c.user; o.pw = c.pw; o.anm = String(c.anm || '').slice(0, 60); } return o; }).slice(0, 20);
export function sessMapOf(cred: any): Record<string, any> {
  try { const o = JSON.parse(cred?.sess || ''); return o && typeof o.m === 'object' && o.m && !Array.isArray(o.m) ? { ...o.m } : {}; } catch { return {}; }
}
// الجلسات الصالحة بس (منتهية من غير refresh ⇒ تتشال) للشركات المفعّلة — والحد 58000 حرف (بنشيل الأقرب للانتهاء) — الترتيب بالرقم ⇒ نفس النص لو مفيش تغيير
export function sessMapText(map: Record<string, any>, cos: Co[], now: number): string {
  const on = new Set(cos.map((c) => c.rin)), m: Record<string, any> = {};
  for (const [k, v] of Object.entries(map || {})) if (on.has(k) && v && typeof v === 'object' && (v.rt || Number(v.exp) > now)) m[k] = v;
  const drop = Object.keys(m).sort((a, b) => Number(m[a].exp || 0) - Number(m[b].exp || 0));
  const txt = () => { const ks = Object.keys(m).sort(); return ks.length ? JSON.stringify({ m: Object.fromEntries(ks.map((k) => [k, m[k]])) }) : ''; };
  let t = txt(); while (t.length > 58000 && drop.length) { delete m[drop.shift()!]; t = txt(); }
  return t;
}

export class Session {
  ctx: Ctx; E: any; cred: any; s: any = null; calls = 0; t0: number; changed = false; failed: LoginOut | null = null; flow: any = null;
  bff = false;
  co: { rin: string; n: number } | null = null;   // (646) وضع الشركات: الشركة المطلوبة + عدد الشركات ⇒ تأكيد إن التوكن للشركة دي
  acc: { id: number; nm: string } | null = null;   // (696) الشركة على حساب إضافي
  sink: { opts?: { v: string; t: string }[] } = {};   // (696) قائمة «اختر الممول» من آخر دخول
  constructor(ctx: Ctx, E: any, cred: any) { this.ctx = ctx; this.cred = cred; this.bff = flowOf(cred).mode === 'implicit' && !!E.bff; this.E = this.bff ? { ...E, api: E.bff } : E; this.t0 = ctx.now(); try { this.s = cred.sess ? JSON.parse(cred.sess) : null; } catch { this.s = null; } }
  left() { return BUDGET_MS - (this.ctx.now() - this.t0); }
  // (646) رقم التسجيل في claims التوكن لازم = الشركة المطلوبة · دخول جديد من غير «اختر الممول» ومن غير رقم في التوكن مع كذا شركة ⇒ مش متأكدين ⇒ مشكلة في الشركة دي بس
  coOk(at: string, fresh: boolean): string | null {
    if (!this.co) return at;
    const r = rinsOf(at), c = this.co; let why = '';
    if (r.length && !r.includes(c.rin)) why = 'البوابة دخّلتنا على شركة تانية (رقم التسجيل في الجلسة ' + r.join('/') + ' مش ' + c.rin + ') — راجع الاسم زي ما هو ظاهر في «اختر الممول» بالظبط';
    else if (fresh && !r.length && !this.flow?.taxpayer_name && c.n > 1) why = 'البوابة ما عرضتش «اختر الممول» والجلسة مفيهاش رقم التسجيل — مش قادرين نتأكد إن الدخول على الشركة دي';
    if (!why) return at;
    this.failed = { stop: 'login_unknown', co: true, why }; this.s = null; this.changed = true; return null;
  }
  async token(fresh = false): Promise<string | null> {
    if (this.failed) return null;
    const now = this.ctx.now();
    if (!fresh && this.s?.at && this.s.exp - 90000 > now) return this.coOk(this.s.at, false);
    if (!fresh && this.s?.rt) { const n = await refresh(this.ctx, this.E, this.s); if (n) { this.s = n; this.changed = true; return this.coOk(n.at, false); } }
    const A = this.acc, bad = A ? this.cred.__bad : null;
    if (A && bad && bad[A.id]) { this.failed = { stop: bad[A.id], co: true, why: accWhy(A, bad[A.id]) }; this.s = null; this.changed = true; return null; }   // (696) نفس التشغيلة ⇒ مفيش محاولة تانية بنفس البيانات
    const L = await login(this.ctx, this.E, this.cred, this.sink); this.flow = L.flow || null;
    if (L.sess) { this.s = L.sess; this.changed = true; if (A) await this.ctx.rpc('einv_acc_mark', { p: { acc: A.id, st: 'ok', lock: '' } }); return this.coOk(L.sess.at, true); }
    if (A && !L.co) {   // (696) وقف/خطأ على مستوى الحساب الإضافي ⇒ قفل الحساب ده بس + مشكلة في الشركة (من غير قفل عام)
      if (L.stop) { if (bad) bad[A.id] = L.stop; await this.ctx.rpc('einv_acc_mark', { p: { acc: A.id, lock: L.stop, st: 'وقف الدخول: ' + L.stop } }); }
      else await this.ctx.rpc('einv_acc_mark', { p: { acc: A.id, st: 'تعذّر الدخول (' + (L.err || '') + '): ' + String(L.why || '').slice(0, 120) } });
      this.failed = { ...L, co: true, why: L.stop ? accWhy(A, L.stop) : 'الحساب «' + A.nm + '»: تعذّر الدخول (' + (L.err || '') + ') ' + String(L.why || '').slice(0, 120) }; this.s = null; this.changed = true; return null;
    }
    this.failed = L; this.s = null; this.changed = true; return null;
  }
  async get(path: string, q: Record<string, string | number> = {}, opt: { stream?: boolean; accept?: string; lang?: string } = {}): Promise<Res> {
    if (++this.calls > MAX_CALLS) return { st: -1, loc: '', ct: '', text: '', j: null, err: 'max-calls' };
    if (this.bff) path = path.replace('/api/v1.0/', '/api/v1/');   // (V4.879) api-portal: apiVersion 1
    const url = this.E.api + path + (Object.keys(q).length ? '?' + new URLSearchParams(Object.entries(q).map(([k, v]) => [k, String(v)])).toString() : '');
    guard('GET', url, this.E);   // قبل أي دخول
    for (let i = 0; i < 2; i++) {
      const at = await this.token(); if (!at) return { st: -2, loc: '', ct: '', text: '', j: null, err: 'login' };
      const r = await http(this.ctx, this.E, 'GET', url, { hdr: { Authorization: 'Bearer ' + at, ...(opt.lang ? { 'Accept-Language': opt.lang } : {}) }, stream: opt.stream, accept: opt.accept });
      await this.ctx.sleep(PACE_MS);
      if (r.st === 401 && i === 0) { if (this.s) this.s.exp = 0; continue; }
      if (r.st === 429) await this.ctx.sleep(5000);
      return r;
    }
    return { st: 401, loc: '', ct: '', text: '', j: null };
  }
  // (675) كتابة على البوابة — المسودات بس (WRITE_OK بـ purpose 'draftw')؛ نفس الهدوء PACE_MS والحد MAX_CALLS و401 ⇒ تجديد مرة واحدة. الجسم JSON (أو من غيره في DELETE).
  async write(method: 'POST' | 'PUT' | 'DELETE', path: string, body?: any, purpose: 'draftw' | 'sign' | 'submit' | 'cancel' | 'reject' | 'latereq' = 'draftw', hdr: Record<string, string> = {}): Promise<Res> {   // (743 · V4.924) hdr = Content-Type/Accept مختلفين (زي متصفح البوابة في الإرسال المتأخر)
    if (++this.calls > MAX_CALLS) return { st: -1, loc: '', ct: '', text: '', j: null, err: 'max-calls' };
    const url = this.E.api + path;
    guard(method, url, this.E, purpose);   // قبل أي دخول — أي مسار برّه WRITE_OK/SIGN_OK/SUBMIT_OK (حسب الغرض) ⇒ Blocked هنا
    const txt = body === undefined ? undefined : JSON.stringify(body);
    for (let i = 0; i < 2; i++) {
      const at = await this.token(); if (!at) return { st: -2, loc: '', ct: '', text: '', j: null, err: 'login' };
      const r = await http(this.ctx, this.E, method, url, { purpose, body: txt, hdr: { Authorization: 'Bearer ' + at, ...(txt !== undefined ? { 'Content-Type': 'application/json' } : {}), ...hdr } });
      await this.ctx.sleep(PACE_MS);
      if (r.st === 401 && i === 0) { if (this.s) this.s.exp = 0; continue; }
      if (r.st === 429) await this.ctx.sleep(5000);
      return r;
    }
    return { st: 401, loc: '', ct: '', text: '', j: null };
  }
}

// (646) جلسة لشركة: الاسم + الرقم بيروحوا لصفحة «اختر الممول» · الجلسة من الخريطة · الوقت/النداءات من بداية التشغيلة كلها
function coSession(ctx: Ctx, E: any, base: any, co: Co, map: Record<string, any>, n: number, t0: number, calls: number) {
  if (!base.__bad) base.__bad = {};   // (696) الحسابات الإضافية اللي وقفت في التشغيلة دي (مشترك بين جلسات الشركات)
  const ac = co.acc ? { user: co.user, pw: co.pw } : {}, nA = cosOf(base).filter((x) => (x.acc || 0) === (co.acc || 0)).length;   // (696) عدد شركات نفس الحساب
  const S = new Session(ctx, E, { ...base, ...ac, sess: map[co.rin] ? JSON.stringify(map[co.rin]) : '', flow_ovr: { ...(base.flow_ovr || {}), taxpayer: co.nm, taxpayer_rin: co.rin } });
  S.co = { rin: co.rin, n: nA || n }; S.acc = co.acc ? { id: co.acc, nm: co.anm || '#' + co.acc } : null; S.t0 = t0; S.calls = calls; return S;
}
const accWhy = (A: { id: number; nm: string }, stop: string) => 'الحساب «' + A.nm + '» اتوقف (' + stop + '): ' + (STOP_MSG[stop] || stop) + ' — صلّح بياناته من «حسابات البوابة الإضافية» في الإعدادات.';
const flowKeep = (f: any) => { if (!f || !f.client_id) return null; const { taxpayer_name: _n, ...o } = f; return o; };
const putMap = async (ctx: Ctx, cred: any, map: Record<string, any>) => { const t = sessMapText(map, cosOf(cred), ctx.now()); if (t !== (cred.sess || '')) await ctx.rpc('einv_sess_put', { p_sess: t }); };
const coName = (c: Co) => c.nm.slice(0, 40);

// ── تحويل الصفوف (أسماء الحقول بأكتر من شكل) ──
const pk1 = (o: any, ...ks: string[]) => { for (const k of ks) { const v = k.split('.').reduce((a: any, p) => (a == null ? a : a[p]), o); if (v !== undefined && v !== null && v !== '') return v; } return null; };
const num = (v: any) => { const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN; return isFinite(n) ? n : null; };
const str = (v: any, n = 200) => (v == null ? null : String(v).slice(0, n));
const ts = (v: any) => { const s = str(v, 40); return s && /^\d{4}-\d{2}-\d{2}/.test(s) ? s : null; };
export const rowsOf = (j: any): any[] => {
  if (Array.isArray(j)) return j;
  for (const k of ['result', 'receipts', 'data', 'items', 'documents', 'value']) { const v = j?.[k]; if (Array.isArray(v)) return v; if (v && typeof v === 'object') for (const k2 of ['result', 'items', 'documents', 'data']) if (Array.isArray(v[k2])) return v[k2]; }
  return [];
};
// شكل القيمة من غير القيمة نفسها: d9 = 9 أرقام · =own = رقم شركتنا · dt = تاريخ · n = رقم · s<طول> = نص
const shapeOf = (o: any, own: Set<string>) => Object.entries(o || {}).slice(0, 80).map(([k, v]) => k + ':' + (v == null ? '-' : own.has(String(v)) ? '=own' : typeof v === 'number' ? 'n' : typeof v === 'boolean' ? 'b' : typeof v === 'object' ? 'o' : /^\d{9}$/.test(String(v)) ? 'd9' : /^\d{4}-\d\d-\d\d/.test(String(v)) ? 'dt' : /^-?\d+(\.\d+)?$/.test(String(v)) ? 'ns' : 's' + Math.min(String(v).length, 99))).join(',').slice(0, 1500);
// (V4.883) الاتجاه: البحث بجلسة الشركة ⇒ الفاتورة يا صادرة منها يا واردة ليها. المستلم = شركتنا ⇒ r، وإلا i
const dirOf = (h: any, own: Set<string>): 'i' | 'r' => {
  const d = h?.source && typeof h.source === 'object' ? h.source : h || {};
  const has = (...ks: string[]) => ks.some((k) => d[k] != null && own.has(String(d[k])));
  if (!own.size) return 'i';
  if (has('recipientId', 'recipientTaxPayerId', 'receiverId', 'receiverRin')) return 'r';
  if (has('submitterId', 'issuerId', 'issuerTaxPayerId', 'issuerRin')) return 'i';
  return 'i';
};
// (V4.885) نسخة المستند كاملة من نتيجة البحث (source) — من غير حقول Elasticsearch — وبحد 64KB
const docJsonOf = (h: any) => { const d = h?.source && typeof h.source === 'object' ? h.source : null; if (!d) return null; const t = JSON.stringify(d); if (t.length <= 65536) return d; const { lineItems, ...rest } = d; return { ...rest, _cut: Array.isArray(lineItems) ? lineItems.length : 1 }; };
const keysOf = (j: any) => (j && typeof j === 'object' && !Array.isArray(j) ? Object.keys(j).slice(0, 25).join(',') : Array.isArray(j) ? '[]' : typeof j);   // تشخيص من غير بيانات
const tyUp = (t: string | null) => (t && /^[a-z]{1,2}$/i.test(t) ? t.toUpperCase() : t);   // (651) البوابة بترجّع 'I' و 'i' (و C/c و D/d) لنفس النوع
export function normDoc(d: any, kind: 'inv' | 'rcpt', dir: 'i' | 'r') {
  // (V4.883) بحث البوابة بيرجّع نتايج Elasticsearch: {id, source:{…}, freezeStatus, publicUrl} ⇒ الحقول من source والـuuid من id
  if (d && typeof d.source === 'object' && d.source) { const h = d; d = { ...h.source }; if (d.uuid == null && d.UUID == null && typeof h.id === 'string') d.uuid = h.id; if (d.freezeStatus == null && h.freezeStatus != null) d.freezeStatus = h.freezeStatus; }
  const x: any = {}; for (const [k, a] of [['cancelReq', 'cancelRequestDate'], ['rejectReq', 'rejectRequestDate'], ['cancelDelay', 'cancelRequestDelayedDate'], ['rejectDelay', 'rejectRequestDelayedDate'], ['freeze', 'freezeStatus.status'], ['late', 'lateSubmissionRequestNumber']]) { const v = pk1(d, a); if (v != null) x[k] = str(v, 60); }
  return { uuid: str(pk1(d, 'uuid', 'UUID', 'Uuid', 'documentUuid', 'documentUUID', 'document.uuid'), 64), kind, dir,
    internal_id: str(pk1(d, 'internalId', 'internalID', 'receiptNumber'), 120), type: tyUp(str(pk1(d, 'typeName', 'documentType', 'documentTypeNamePrimaryLang', 'typeNamePrimaryLang', 'documentTypeNameAr', 'documentTypeNameEn'), 60)),   /* (651) i/c/d ⇒ I/C/D */
    type_ver: str(pk1(d, 'typeVersionName', 'documentTypeVersion', 'typeVersion'), 20),
    issuer_id: str(pk1(d, 'issuerId', 'issuer.id', 'seller.rin', 'submitterId', 'issuerTaxPayerId'), 40)   /* (V4.884) issuerTaxPayerId في البحث رقم داخلي للبوابة، الرقم الضريبي في submitterId */, issuer_name: str(pk1(d, 'issuerName', 'issuer.name', 'seller.companyTradeName', 'issuerTaxPayerName', 'submitterName'), 200),
    receiver_id: str(pk1(d, 'receiverId', 'receiver.id', 'buyer.id', 'recipientId', 'recipientTaxPayerId'), 40), receiver_name: str(pk1(d, 'receiverName', 'receiver.name', 'buyer.name', 'buyerName', 'recipientName'), 200),
    issued_at: ts(pk1(d, 'dateTimeIssued', 'dateTimeIssuedUtc', 'issueDate')), submitted_at: ts(pk1(d, 'dateTimeReceived', 'dateTimeReceivedUtc', 'submissionDate')),
    total_sales: num(pk1(d, 'totalSales')), total_discount: num(pk1(d, 'totalDiscount', 'totalItemsDiscount', 'totalItemsDiscountAmount')), net_amount: num(pk1(d, 'netAmount')),
    total: num(pk1(d, 'total', 'totalAmount', 'totalValue', 'documentTotal', 'totalAmountEGP', 'totalInvoiceAmount')), currency: str(pk1(d, 'currency', 'currencySold'), 8),
    status: str(pk1(d, 'status', 'documentStatus', 'statusName', 'documentStatusName', 'statusNameEn', 'documentStatusEN'), 30), status_reason: str(pk1(d, 'documentStatusReason', 'statusReason'), 200),
    long_id: str(pk1(d, 'longId', 'longID'), 120), submission_uuid: str(pk1(d, 'submissionUUID', 'submissionUuid', 'submissionId'), 64), x: Object.keys(x).length ? x : null };
}
export function normCode(c: any) {
  return { code_type: str(pk1(c, 'codeTypeName', 'codeType', 'codeTypeNamePrimaryLang'), 20) || 'EGS', item_code: str(pk1(c, 'itemCode', 'codeLookupValue', 'code'), 100),
    code_id: str(pk1(c, 'codeID', 'codeId', 'codeUsageRequestID', 'id'), 40), name_ar: str(pk1(c, 'codeNameSecondaryLang', 'codeNameAr'), 300), name_en: str(pk1(c, 'codeNamePrimaryLang', 'codeName'), 300),
    desc_ar: str(pk1(c, 'descriptionSecondaryLang'), 500), desc_en: str(pk1(c, 'descriptionPrimaryLang', 'description'), 500), parent_code: str(pk1(c, 'parentCode', 'parentItemCode'), 60),
    active: typeof c?.active === 'boolean' ? c.active : null, active_from: ts(pk1(c, 'activeFrom')), active_to: ts(pk1(c, 'activeTo')), status: str(pk1(c, 'status', 'requestStatus'), 30) };
}
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 19);   // UTC من غير Z (زي أمثلة البوابة)

// ── المزامنة: نوافذ تاريخ من آخر مؤشر (مع 7 أيام تداخل) ⇒ صفحات continuationToken ⇒ einv_ingest (بيكتب المتغير بس) ──
// (646) pre = بادئة مفاتيح المؤشر لكل شركة («<rin>:») — الوضع القديم ''
// (V4.906 · eipsel906) قراءة فترة تاريخ إصدار محددة بس (زرار «🔄 تحديث حالة البوابة» في تجهيز فواتير العمرة) — نفس بحث المزامنة (قراءة بس)،
//   الفواتير المصدرة بس، من غير ما المؤشر أو الاستكمال يتحركوا ومن غير أكواد/تمريرة عميقة · hint.win = {from:'YYYY-MM-DD', to:'YYYY-MM-DD'} · أقصى مدى WIN_MAX_DAYS
export const WIN_MAX_DAYS = 400;
export type Win = { from: number; to: number; yr?: boolean };
export function winOf(h: any): Win | null {
  const w = h && typeof h === 'object' ? h.win : null; if (!w || typeof w !== 'object') return null;
  const re = /^\d{4}-\d{2}-\d{2}$/; if (!re.test(String(w.from || '')) || !re.test(String(w.to || ''))) return null;
  const f = Date.parse(w.from + 'T00:00:00Z'), t = Date.parse(w.to + 'T00:00:00Z') + 86400000;
  if (!isFinite(f) || !isFinite(t) || t <= f || t - f > WIN_MAX_DAYS * 86400000 || f < Date.parse('2020-01-01T00:00:00Z')) return null;
  return { from: f - 2 * 3600000, to: t, ...(w.yr ? { yr: true } : {}) };   // (906) yr = «تنزيل سنة أقدم» (بتتقص بفترة التنزيل)؛ تحديث الحالة اليدوي من غير yr ⇒ أي تاريخ · التوقيت: البوابة بتوقيت مصر (+2)
}
// (906) فترة التنزيل: السنة الحالية والسابقة بس (cred.win_from من القاعدة) — فترة أقدم بتتقرا بس لو المستخدم فتحها مؤقتاً للشركة (cred.win_tmp). القاعدة القديمة ما بترجّعش win_from ⇒ من غير قص
export function winFloor(cred: any): number { const f = Date.parse(String(cred?.win_from || '') + 'T00:00:00Z'); return isFinite(f) ? f - 2 * 3600000 : 0; }
export function winClamp(win: Win, cred: any, rin: string): Win | null {
  const fl = winFloor(cred); if (!win.yr || !fl || win.from >= fl) return win;
  const y1 = new Date(fl + 2 * 3600000).getUTCFullYear(), jan = (y: number) => Date.UTC(y, 0, 1) - 2 * 3600000;
  for (const t of Array.isArray(cred.win_tmp) ? cred.win_tmp : []) { const y = Number(t?.y); if (String(t?.rin || '') === rin && y < y1 && win.from >= jan(y) && (win.to <= jan(y + 1) + 2 * 3600000 || y + 1 === y1)) return win; }
  return win.to - 2 * 3600000 > fl ? { ...win, from: fl } : null;
}
export async function syncAll(ctx: Ctx, E: any, cred: any, S: Session, only?: string[], pre = '', win: Win | null = null): Promise<any> {
  const N: any = {}, errs: string[] = []; let more = false, clamped = false, next = ''; const floor = winFloor(cred), win0 = win;
  if (win) { win = winClamp(win, cred, pre ? pre.slice(0, -1) : String(flowOf(cred).taxpayer_rin || '')); if (!win) return { N: { iss: { new: 0, upd: 0, same: 0, read: 0, old: true } }, errs, more, old: true, login: true }; clamped = win.from !== win0!.from; }   // (906) الفترة كلها أقدم من فترة التنزيل
  const ing = async (kind: 'doc' | 'code', key: string, rows: any[]) => {
    const B = rows.some((x: any) => x.doc_json) ? 40 : 200;   // (V4.885) الدفعة أصغر لما فيها المستند كامل
    for (let i = 0; i < rows.length; i += B) {
      const r = await ctx.rpc('einv_ingest', { p_kind: kind, p_rows: rows.slice(i, i + B) });
      const c = N[key] = N[key] || { new: 0, upd: 0, same: 0, read: 0 };
      if (r?.ok) { c.new += r.new; c.upd += r.upd; c.same += r.same; } else errs.push('ingest ' + key + ' ' + (r?.err || ''));
    }
  };
  const DAY = 86400000, nowMs = ctx.now();
  // (V4.883) بحث البوابة الحالي: IssueDateFrom/To (تاريخ الإصدار، بـZ) من غير اتجاه ⇒ نداء واحد للمرسلة والمستلمة، والاتجاه من رقم المصدر
  const byIssue = S.bff && flowOf(cred).search !== 'sub';
  const ownSet = new Set<string>(pre ? [pre.slice(0, -1)] : [String(flowOf(cred).taxpayer_rin || '')].filter(Boolean));
  const isoZ = (ms: number) => new Date(ms).toISOString();
  const keepJson = flowOf(cred).keep_json !== 'off';   // (V4.885) نسخة كاملة: البنود والضرائب وكل حقول البوابة في doc_json (من غير نداء تفاصيل)
  const streams: [string, 'inv' | 'rcpt', 'i' | 'r'][] = [['iss', 'inv', 'i'], ['rec', 'inv', 'r'], ['rcpt_i', 'rcpt', 'i'], ['rcpt_r', 'rcpt', 'r']];
  for (const [key, kind, dir] of streams) {
    if (only && !only.includes(key) && !(byIssue && key === 'iss' && only.includes('rec'))) continue;
    if (byIssue && key === 'rec') continue;   // اتقرت مع 'iss'
    if (win && key !== 'iss') continue;   // (V4.906) الفترة: المصدرة بس
    const ck = cred.cursor?.[pre + key], cur = ck ? Date.parse(ck + (/Z$/.test(ck) ? '' : 'Z')) : NaN;
    const ovl = byIssue && kind === 'inv' ? SEARCH.issueOverlapDays : SEARCH.overlapDays;   // تاريخ الإصدار ممكن يسبق الإرسال بأيام
    let from = isFinite(cur) ? cur - ovl * DAY : Date.parse(String(cred.since) + 'T00:00:00Z') - 2 * 3600000 - (byIssue && kind === 'inv' ? ovl * DAY : 0);
    // (V4.885) استكمال من «تاريخ البداية» في الإعدادات: لو المؤشر موجود بس الفترة من since لسه ما اتقرتش (أو since اتغير) ⇒ نبدأ منها ونمشي لقدّام. التقدم في <rin>:<key>_bf = "since|to" أو "since|done"
    // (906) العلامة بتتكتب ببداية القراءة الفعلية (eff = الأحدث من since وبداية الفترة) ⇒ لو الفترة اتوقفت أو بقت أقدم، eff أقدم من العلامة ⇒ الاستكمال يشتغل تاني
    const wf = floor ? String(cred.win_from).slice(0, 10) : '', eff = cred.since ? (wf > String(cred.since) ? wf : String(cred.since)) : '';
    const bfK = pre + key + '_bf', bfV = String(cred.cursor?.[bfK] || ''), bfS = bfV.split('|');
    let bf = false;
    if (from < floor) { from = floor; clamped = clamped || (!win && kind === 'inv' && eff > String(cred.since)); }   // (906) التنبيه للفواتير بس ولو فعلاً فيه فترة مطلوبة اتقصت: شركة من غير إيصالات (404/403) عمرها ما بتحفظ مؤشر ⇒ كانت بتنبّه مع كل مزامنة
    if (win) from = win.from;   // (V4.906)
    else if (byIssue && kind === 'inv' && isFinite(cur) && eff && !(bfS[1] === 'done' && bfS[0] <= eff)) {
      const bfFrom = bfS[0] === eff && isFinite(Date.parse(bfS[1])) ? Date.parse(bfS[1]) : Date.parse(eff + 'T00:00:00Z') - 2 * 3600000;
      if (isFinite(bfFrom) && bfFrom < from) { from = bfFrom; bf = true; clamped = clamped || eff > String(cred.since); }
      else await ctx.rpc('einv_mark', { p: { cursor: { [bfK]: eff + '|done' } } });
    }
    let done = true; const endMs = win ? Math.min(nowMs, win.to) : nowMs;
    while (from < endMs) {
      if (S.left() < 20000 || S.calls >= MAX_CALLS - 3) { more = true; done = false; break; }
      const to = Math.min(endMs, from + SEARCH.windowDays * DAY);
      const rows: any[] = []; let tokn = '', pages = 0, ok = true, na = false;
      do {
        if (S.left() < 15000) { ok = false; break; }
        const q: Record<string, string | number> = kind === 'inv' && byIssue
          ? { IssueDateFrom: isoZ(from), IssueDateTo: isoZ(to), Page: pages + 1, PageSize: SEARCH.page }
          : kind === 'inv' && S.bff
          ? { SubmissionDateFrom: iso(from), SubmissionDateTo: iso(to), Direction: dir === 'i' ? SEARCH.dirIss : SEARCH.dirRec, Page: pages + 1, PageSize: SEARCH.page }   // (V4.879) api-portal: صفحات بالرقم
          : kind === 'inv'
          ? { [SEARCH.docFrom]: iso(from), [SEARCH.docTo]: iso(to), [SEARCH.docDir]: dir === 'i' ? SEARCH.dirIss : SEARCH.dirRec, pageSize: SEARCH.page, ...(tokn ? { continuationToken: tokn } : {}) }
          : { [SEARCH.rcptFrom]: iso(from), [SEARCH.rcptTo]: iso(to), [SEARCH.rcptDir]: dir === 'i' ? SEARCH.rcptIss : SEARCH.rcptRec, [SEARCH.rcptPage]: SEARCH.page, ...(tokn ? { [SEARCH.rcptTok]: tokn } : {}) };
        const r = await S.get(kind === 'inv' ? '/api/v1.0/documents/search' : '/api/v1/receipts/search', q);
        if (r.st === -2) return { N, errs, more, ...(clamped ? { clamped } : {}), login: false };
        if (kind === 'rcpt' && (r.st === 404 || r.st === 403)) { na = true; break; }   // الشركة مش على منظومة الإيصال ⇒ مش خطأ
        if (r.st !== 200 && kind === 'rcpt') { const c: any = N[key] = N[key] || { new: 0, upd: 0, same: 0, read: 0 }; c.skip = r.st; ok = false; break; }   // (943) الإيصالات ما ردّتش ⇒ الفواتير سليمة والمزامنة ناجحة (المؤشر واقف ⇒ المرة الجاية بتكمّل)
        if (r.st !== 200) { errs.push(key + ' ' + r.st); ok = false; break; }
        const rs = rowsOf(r.j); for (const d of rs) { const n: any = normDoc(d, kind, dir); if (byIssue && kind === 'inv' && keepJson) { const j = docJsonOf(d); if (j) n.doc_json = j; } if (byIssue && kind === 'inv') n.dir = dirOf(d, ownSet); if (n.uuid) rows.push(n); }
        if (!pages && !rs.length) (N[key] = N[key] || { new: 0, upd: 0, same: 0, read: 0 }).keys = keysOf(r.j);
        if (!pages && rs[0]?.source && typeof rs[0].source === 'object') { const c = N[key] = N[key] || { new: 0, upd: 0, same: 0, read: 0 }; c.keysS = Object.keys(rs[0].source).slice(0, 80).join(','); c.shape = shapeOf(rs[0].source, ownSet); }   // أسماء الحقول وشكل القيم بس (من غير بيانات)
        if (!pages && rs.length && !rows.length) { const c = N[key] = N[key] || { new: 0, upd: 0, same: 0, read: 0 }; c.got = rs.length; c.keys0 = keysOf(rs[0]); c.keys = keysOf(r.j); }   // صفوف من غير uuid ⇒ أسماء الحقول بس للتشخيص
        const md = r.j?.metadata || {};
        tokn = String(md.continuationToken ?? md.ContinuationToken ?? r.j?.continuationToken ?? '');
        if (kind === 'inv' && S.bff) { const tp = Number(md.totalPages ?? md.TotalPages ?? r.j?.totalPages ?? NaN); tokn = rs.length && (isFinite(tp) ? pages + 1 < tp : rs.length >= SEARCH.page) ? 'p' : ''; if (!pages) (N[key] = N[key] || { new: 0, upd: 0, same: 0, read: 0 }).md = keysOf(md); }   // (V4.885) البوابة ممكن تحدد حجم الصفحة ⇒ بنمشي بـ totalPages
        else if (/^endofresultset$/i.test(tokn) || md.moreReceiptsAvailable === false || rs.length < SEARCH.page) tokn = '';
        pages++;
      } while (tokn && pages < 50);
      (N[key] = N[key] || { new: 0, upd: 0, same: 0, read: 0 }).read += rows.length;
      // (646) فاتورة بين شركتين من بتوعنا: بتتسجل من جهة المُصدر بس (وإلا الصف يتقلب i/r مع كل مزامنة)
      let put = rows;
      if (pre) { const own = new Set((cred.cos || []).map((c: any) => String(c.rin))); put = rows.filter((x: any) => x.dir !== 'r' || !own.has(String(x.issuer_id || ''))); }
      if (byIssue && kind === 'inv') {
        const rr = put.filter((x: any) => x.dir === 'r'), ii = put.filter((x: any) => x.dir !== 'r');
        (N.rec = N.rec || { new: 0, upd: 0, same: 0, read: 0 }).read += rr.length; N[key].read -= rr.length;
        if (ii.length) await ing('doc', key, ii); if (rr.length) await ing('doc', 'rec', rr);
      } else if (put.length) await ing('doc', key, put);
      if (na) { N[key].na = true; break; }
      if (!ok) { done = false; more = more || S.left() < 20000; break; }
      if (!win) await ctx.rpc('einv_mark', { p: { cursor: { [pre + key]: iso(to) + 'Z', ...(bf ? { [bfK]: eff + '|' + (to >= nowMs ? 'done' : iso(to) + 'Z') } : {}) } } });   // النافذة اتقرت كاملة ⇒ المؤشر يتقدم
      from = to;
    }
    if (win && !done) next = new Date(from + 2 * 3600000).toISOString().slice(0, 10);   // (906) اللي وقف عنده ⇒ الواجهة تكمّل منه بدل ما تبدأ من الأول
    if (more) break;   // الوقت/النداءات خلصت ⇒ الباقي في التشغيلة الجاية (خطأ في نوع ⇒ نكمّل الأنواع التانية)
  }
  // أكواد الأصناف المسجلة للشركة (EGS) — قراءة بس
  // (649) وضع الشركات: كل كود بيتكتب برقم تسجيل الشركة (rin) · الشركة الواحدة ⇒ من غير rin زي الأول (والقاعدة بتتجاهله لو p2.einv_codes_co موقوف)
  if (!win && (!only || only.includes('code')) && !more && S.left() > 20000) {
    const rows: any[] = []; let pg = 1, total = 1, ok = true; const crin = /^\d{9}:$/.test(pre) ? pre.slice(0, 9) : '';
    do {
      const r = await S.get('/api/v1.0/codetypes/requests/my', { PageSize: SEARCH.codePage, PageNumber: pg });
      if (r.st === -2) return { N, errs, more, ...(clamped ? { clamped } : {}), login: false };
      if (r.st !== 200) { errs.push('code ' + r.st); ok = false; break; }
      for (const c of rowsOf(r.j)) { const n = normCode(c); if (n.item_code) rows.push(crin ? { ...n, rin: crin } : n); }
      total = Number(r.j?.metadata?.totalPages ?? r.j?.totalPages ?? 1) || 1; pg++;
    } while (pg <= total && pg <= 30 && S.left() > 15000);
    (N.code = N.code || { new: 0, upd: 0, same: 0, read: 0 }).read = rows.length;
    if (rows.length) await ing('code', 'code', rows);
    if (ok) await ctx.rpc('einv_mark', { p: { cursor: { [pre + 'code']: iso(ctx.now()) + 'Z' } } });
  }
  return { N, errs, more, ...(clamped ? { clamped } : {}), ...(next ? { next } : {}), login: true };
}

// ══ (651) التمريرة العميقة: تفاصيل المستند الكاملة (details) ⇒ doc_json.full — كل حقول البوابة (العناوين، أمر الشراء/البيع، وصف البند والكود الداخلي، الدفع، التسليم…) ══
//  بعد البحث بتاع كل الشركات (من الوقت/النداءات اللي فاضلة): einv_full_need ⇒ GET details (نفس الجلسة + PACE_MS) ⇒ einv_full_put (دفعات ≤ 25).
//  الرد: زي «Get Document Details» العلني: حقول فوق + document (نص JSON أو object) — وبنقبل كمان invoiceLines فوق، أو الكل جوه result/data.
//  غير 200 ⇒ {err:'st <code>'} (القاعدة بتفوّته 24 ساعة) · 429/شبكة ⇒ وقف من غير تسجيل · الإيقاف: einv_flow {"full":"off"} أو p2.einv_full.
export const FULL_BATCH = 25;
const FULL_DROP = /^(signatures?|pdf|pdfFile|pdfBase64|base64|documentPdf|printedDocument|qrCodeImage|image)$/i;
const fullClean = (o: any) => { const out: any = {}; for (const [k, v] of Object.entries(o || {})) { if (FULL_DROP.test(k)) continue; if (typeof v === 'string' && v.length > 20000) continue; out[k] = v; } return out; };   // من غير base64/PDF/توقيعات كبيرة
export function fullOf(j: any): any | null {
  if (!j || typeof j !== 'object' || Array.isArray(j)) return null;
  let top = j;
  for (let i = 0; i < 2; i++) for (const k of ['result', 'data', 'value']) { const v = top?.[k]; if (v && typeof v === 'object' && !Array.isArray(v) && (v.document != null || v.invoiceLines || v.uuid || v.issuer)) { top = v; break; } }
  let doc = top.document;
  if (typeof doc === 'string') { try { doc = JSON.parse(doc); } catch { doc = null; } }
  if (doc && typeof doc === 'object' && !Array.isArray(doc) && doc.document && typeof doc.document === 'object' && !doc.invoiceLines) doc = doc.document;   // document متداخل مرتين
  const { document: _d, ...rest } = top;
  const out = { ...(doc && typeof doc === 'object' && !Array.isArray(doc) ? fullClean(doc) : {}), ...fullClean(rest) };   // الحالة الحالية (فوق) بتغلب
  return Object.keys(out).length ? out : null;
}
export async function deepPass(ctx: Ctx, S: Session, cred: any, rin: string): Promise<{ F: any; more: boolean }> {
  const F: any = { need: 0, got: 0, err: 0 };
  if (flowOf(cred).full === 'off') { F.off = 'flow'; return { F, more: false }; }
  if (!/^\d{9}$/.test(rin)) { F.skip = 'rin'; return { F, more: false }; }
  if (S.failed) { F.skip = 'login'; return { F, more: false }; }
  const room = MAX_CALLS - S.calls;
  const nd = await ctx.rpc('einv_full_need', { p: { rin, n: Math.max(1, Math.min(200, room)) } });
  if (!nd?.ok) { F.dberr = String(nd?.err || nd?.code || 'need').slice(0, 60); return { F, more: false }; }
  if (nd.off) { F.off = 'db'; return { F, more: false }; }
  F.need = Number(nd.need) || 0;
  const us: string[] = Array.isArray(nd.u) ? nd.u.map(String) : [];
  let buf: any[] = [], stop = '';
  const flush = async () => { if (!buf.length) return; const r = await ctx.rpc('einv_full_put', { p: { rows: buf } }); buf = []; if (!r?.ok) F.dberr = String(r?.err || r?.code || 'put').slice(0, 60); else if (r.off) F.off = 'db'; };
  for (const u of us) {
    if (S.left() < 20000) { stop = 'time'; break; }
    if (S.calls >= MAX_CALLS) { stop = 'calls'; break; }
    if (!/^[0-9A-Za-z]{10,64}$/.test(u)) { buf.push({ uuid: u, err: 'uuid' }); F.err++; continue; }   // الحارس ما بيسمحش بغيره
    const r = await S.get('/api/v1.0/documents/' + u + '/details');
    if (r.st === -1) { stop = 'calls'; break; }
    if (r.st === -2) { stop = 'login'; break; }
    if (r.st === 0 || r.st === 429 || r.st === 401) { stop = 'st ' + r.st; break; }   // شبكة/ضغط ⇒ نقف من غير ما نعلّم المستند
    if (r.st !== 200) { buf.push({ uuid: u, err: 'st ' + r.st }); F.err++; }
    else { const f = fullOf(r.j); if (f) { buf.push({ uuid: u, full: f }); F.got++; } else { buf.push({ uuid: u, err: 'empty ' + keysOf(r.j) }); F.err++; } }
    if (buf.length >= FULL_BATCH) await flush();
    if (F.off) break;
  }
  await flush();
  if (stop) F.stop = stop;
  return { F, more: !F.off && !F.dberr && stop !== 'login' && F.got + F.err < F.need };
}
const fullOn = (only?: string[]) => !only || only.some((k) => k === 'iss' || k === 'rec' || k === 'full');

export const STOP_MSG: Record<string, string> = {
  bad_pw: 'البوابة رفضت اسم المستخدم/كلمة المرور — اتوقفنا من أول مرة علشان الحساب ما يتقفلش. ادخل البوابة من عندك واتأكد، وبعدين احفظ كلمة المرور من جديد أو «جرّب تاني» من الإعدادات.',
  captcha: 'صفحة الدخول طلبت كابتشا — الدخول التلقائي اتوقف. محتاج قرار: الدخول من السيرفر مش هيعدّي الكابتشا (البديل: System API الرسمي لاحقاً).',
  otp: 'البوابة طلبت كود تحقق (OTP/تحقق بخطوتين) — الدخول التلقائي اتوقف لحد قرار المدير.',
  lockout: 'البوابة قالت إن الحساب مقفول مؤقتاً — اتوقفنا. استنى/افتحه من البوابة، وبعدين «جرّب تاني» من الإعدادات.',
  login_unknown: 'رد غير متوقع من صفحة الدخول بعد إرسال البيانات — اتوقفنا علشان ما نعيدش المحاولة. محتاج مراجعة مسار الدخول (einv_flow).',
};

// ── التشغيلات (بتستخدمها index.ts) ──
// بعد الدخول/التجديد: الجلسة تتحفظ مشفّرة (Vault) + نتيجة الدخول تتسجل (قفل + تنبيه لو وقفنا)
export async function finishLogin(ctx: Ctx, S: Session, who: string) {
  if (S.changed) await ctx.rpc('einv_sess_put', { p_sess: S.s ? JSON.stringify(S.s) : '' });
  const F = S.failed;
  if (F) await markFail(ctx, F, who);
  else if (S.flow && S.flow.client_id) await ctx.rpc('einv_mark', { p: { flow: S.flow } });   // بنحفظ مسار الدخول المكتشف بس بعد دخول ناجح
}
// وقف على مستوى الحساب ⇒ قفل + تنبيه للمدير · خطأ شبكة/مسار ⇒ حالة بس
async function markFail(ctx: Ctx, F: LoginOut, who: string, extra: any = {}) {
  if (F?.stop) {
    await ctx.rpc('einv_mark', { p: { ...extra, st: 'وقف الدخول: ' + F.stop, lock: F.stop, alert: { code: F.stop, msg: STOP_MSG[F.stop] || F.stop } } });
    await ctx.rpc('einv_audit_add', { p_who: who, p_act: 'login_stop', p_info: { stop: F.stop, why: F.why || '' } });
  } else if (F?.err) {
    await ctx.rpc('einv_mark', { p: { ...extra, st: 'تعذّر الدخول (' + F.err + '): ' + String(F.why || '').slice(0, 120) } });
  } else if (Object.keys(extra).length) await ctx.rpc('einv_mark', { p: extra });
}

export async function runTest(ctx: Ctx, cred: any, who: string) {
  if (cosOf(cred).length) return runTestMulti(ctx, cred, who);
  const E = ctx.E || ENVS[cred.env] || ENVS.prod, S = new Session(ctx, E, { ...cred, sess: '' });   // تجربة = دخول جديد فعلاً
  const at = await S.token(true);
  let tp: any = {};
  if (at) {
    tp = taxpayerOf(jwtClaims(at));
    try { const ui = await http(ctx, E, 'GET', E.id + '/connect/userinfo', { hdr: { Authorization: 'Bearer ' + at } }); if (ui.st === 200 && ui.j) tp = { ...tp, ...taxpayerOf(ui.j) }; } catch { /* */ }
  }
  await finishLogin(ctx, S, who);
  if (at) await ctx.rpc('einv_mark', { p: { st: 'ok', lock: '', alert: null, taxpayer: tp } });
  await ctx.rpc('einv_audit_add', { p_who: who, p_act: 'test', p_info: { ok: !!at, env: cred.env, stop: S.failed?.stop || '', err: S.failed?.err || '' } });
  return at ? { ok: true, env: cred.env, taxpayer: tp, flow: S.flow ? { client_id: !!S.flow.client_id, mode: S.flow.mode, redirect: S.flow.redirect_path } : null }
    : { ok: false, err: S.failed?.stop || S.failed?.err || 'login', msg: S.failed?.stop ? STOP_MSG[S.failed.stop] : String(S.failed?.why || '').slice(0, 160) };
}

export async function runSync(ctx: Ctx, mode: string, who: string, hint: any = {}) {
  const t0 = ctx.now();
  const id = await ctx.rpc('einv_run_begin', { p_mode: mode, p_by: who });
  if (id == null || id?.code) return { ok: false, err: 'busy', msg: 'فيه مزامنة شغالة أو بدأت من أقل من 30 ثانية' };
  const cred = await ctx.rpc('einv_cred', { p_force: false });
  if (!cred?.ok) { await ctx.rpc('einv_run_end', { p_id: id, p_ok: false, p_n: {}, p_err: cred?.err || 'cred', p_ms: ctx.now() - t0 }); return { ok: false, err: cred?.err || 'cred', lock: cred?.lock || '' }; }
  if (cosOf(cred).length) return runSyncMulti(ctx, who, hint, cred, id, t0);   // (646)
  const E = ctx.E || ENVS[cred.env] || ENVS.prod, S = new Session(ctx, E, cred);
  let R: any;
  const win = winOf(hint);   // (V4.906)
  try { R = await syncAll(ctx, E, cred, S, Array.isArray(hint?.only) ? hint.only : undefined, '', win); }
  catch (e) { R = { N: {}, errs: [String((e as Error)?.message || e).slice(0, 120)], more: false, login: true }; }
  if (!win && R.login && !R.more && !S.failed && fullOn(Array.isArray(hint?.only) ? hint.only : undefined)) {   // (651) التمريرة العميقة بالباقي من الوقت/النداءات
    const rin = String(flowOf(cred).taxpayer_rin || '') || rinsOf(S.s?.at || '')[0] || '';
    if (S.bff && /^\d{9}$/.test(rin) && (await tpDue(ctx, [rin])).has(rin)) await tpAuto(ctx, S, rin);   // (910)
    try { const D = await deepPass(ctx, S, cred, rin); R.N.full = D.F; R.more = D.more; } catch (e) { R.N.full = { err: 0, x: String((e as Error)?.message || e).slice(0, 80) }; }
  }
  await finishLogin(ctx, S, who);
  const ok = R.login && !R.errs.length;
  if (ok) {
    const tp = S.s?.at ? taxpayerOf(jwtClaims(S.s.at)) : {};
    await ctx.rpc('einv_mark', { p: { st: 'ok', alert: null, ...(Object.keys(tp).length ? { taxpayer: tp } : {}) } });
  }
  await ctx.rpc('einv_run_end', { p_id: id, p_ok: ok, p_n: { ...R.N, more: R.more, calls: S.calls, ...cutOf(R), ...(win ? { win: [hint.win.from, hint.win.to] } : {}) }, p_err: S.failed ? (S.failed.stop || S.failed.err) : R.errs.join(' · ').slice(0, 300), p_ms: ctx.now() - t0 });
  return { ok, n: R.N, more: R.more, calls: S.calls, ...cutOf(R), ...(win ? { win: true } : {}), err: S.failed ? (S.failed.stop || S.failed.err) : (R.errs[0] || ''), msg: S.failed?.stop ? STOP_MSG[S.failed.stop] : undefined };
}

// تفاصيل/PDF وقت الطلب (مش بتتخزن) — بنفس الجلسة المحفوظة (لو مقفولة ⇒ رفض من einv_cred)
// (646) co = رقم تسجيل الشركة (المُصدر/المستلم من الشاشة) ⇒ جلستها — مش معروف/مش في القائمة ⇒ أول شركة مفعّلة
export async function runDoc(ctx: Ctx, what: 'details' | 'pdf', uuid: string, who: string, co = '', lang = ''): Promise<{ status: number; json?: any; res?: Response }> {   // (V4.889) lang = ar|en ⇒ Accept-Language (لغة الـPDF من البوابة)
  if (!/^[0-9A-Za-z]{10,64}$/.test(uuid)) return { status: 400, json: { error: 'uuid' } };
  const cred = await ctx.rpc('einv_cred', { p_force: false });
  if (!cred?.ok) return { status: 409, json: { ok: false, err: cred?.err || 'cred', lock: cred?.lock || '' } };
  const E = ctx.E || ENVS[cred.env] || ENVS.prod, cos = cosOf(cred);
  const c = cos.find((x) => x.rin === String(co || '')) || cos[0] || null, map = sessMapOf(cred);
  const S = c ? coSession(ctx, E, cred, c, map, cos.length, ctx.now(), 0) : new Session(ctx, E, cred);
  const r = await S.get('/api/v1.0/documents/' + uuid + '/' + what, {}, what === 'pdf' ? { stream: true, accept: 'application/pdf', lang: lang === 'en' || lang === 'ar' ? lang : '' } : {});
  if (!c) await finishLogin(ctx, S, who);
  else {
    if (S.changed) { if (S.s) map[c.rin] = S.s; else delete map[c.rin]; await putMap(ctx, cred, map); }
    if (S.failed?.co) await ctx.rpc('einv_mark', { p: { co_st: { [c.rin]: { st: 'مشكلة في الشركة', ok: false, err: S.failed.why || '' } } } });
    else if (S.failed) await markFail(ctx, S.failed, who);
  }
  await ctx.rpc('einv_audit_add', { p_who: who, p_act: what, p_info: { uuid, st: r.st, ...(c ? { co: c.rin } : {}) } });
  if (r.st === -2 && S.failed?.co) return { status: 409, json: { ok: false, err: 'co', msg: S.failed.why } };
  if (r.st === -2) return { status: 409, json: { ok: false, err: S.failed?.stop || S.failed?.err || 'login', msg: S.failed?.stop ? STOP_MSG[S.failed.stop] : undefined } };
  if (r.st !== 200) return { status: 502, json: { ok: false, err: 'st ' + r.st } };
  if (what === 'pdf') {
    const len = Number(r.raw!.headers.get('content-length') || 0);
    if (len > 20 * 1024 * 1024) return { status: 413, json: { error: 'size' } };
    return { status: 200, res: r.raw };
  }
  return { status: 200, json: { ok: true, d: r.j } };
}

// ══ (646) التشغيلات في وضع الشركات ══
const addN = (agg: any, N: any) => { for (const [k, v] of Object.entries(N || {}) as [string, any][]) { const a = agg[k] = agg[k] || { new: 0, upd: 0, same: 0, read: 0 }; for (const f of ['new', 'upd', 'same', 'read']) a[f] += Number(v?.[f]) || 0; if (v?.old) a.old = true; } };
const cutOf = (R: any) => ({ ...(R.old ? { old: true } : {}), ...(R.clamped ? { clamped: true } : {}), ...(R.next ? { next: R.next } : {}) });   // (906) اتقصّ من الطلب إيه — لازم يوصل للواجهة

async function runSyncMulti(ctx: Ctx, who: string, hint: any, cred: any, id: any, t0: number) {
  const E = ctx.E || ENVS[cred.env] || ENVS.prod, all = cosOf(cred), st0 = cred.co_st || {};
  // الأقدم مزامنة الأول (لو الوقت خلص الباقي ياخد دوره المرة الجاية) · hint.co = شركة واحدة بس
  const pick = Array.isArray(hint?.cos) && hint.cos.length ? hint.cos.slice(0, 50).map(String) : hint?.co ? [String(hint.co)] : null;   // (V4.888) hint.cos = كذا شركة
  const cos = all.filter((c) => !pick || pick.includes(String(c.rin))).sort((a, b) => String(st0[a.rin]?.at || '').localeCompare(String(st0[b.rin]?.at || '')));
  const only = Array.isArray(hint?.only) ? hint.only : undefined, map = sessMapOf(cred), base = { ...cred }, win = winOf(hint);   // (V4.906)
  const N: any = {}, agg: any = {}, out: any[] = [], coSt: any = {}, errs: string[] = [];
  let calls = 0, more = false, acct: LoginOut | null = null, flow: any = null; const cut: any = {};
  const deep: { co: Co; S: Session; N: any }[] = [];   // (651) الشركات اللي اتقرت كاملة ⇒ التمريرة العميقة بعد البحث بتاع الكل
  const due = win ? new Set<string>() : await tpDue(ctx, cos.map((c) => c.rin));   // (910)
  for (const co of cos) {
    if (BUDGET_MS - (ctx.now() - t0) < 30000 || calls >= MAX_CALLS - 5) { more = true; break; }
    const S = coSession(ctx, E, base, co, map, all.length, t0, calls);
    let R: any;
    try { R = await syncAll(ctx, E, base, S, only, co.rin + ':', win); }
    catch (e) { R = { N: {}, errs: [String((e as Error)?.message || e).slice(0, 120)], more: false, login: true }; }
    if (due.has(co.rin) && S.bff && R.login && !R.more && !S.failed) await tpAuto(ctx, S, co.rin);   // (910)
    calls = S.calls;
    if (S.changed) { if (S.s) map[co.rin] = S.s; else delete map[co.rin]; }
    const F = S.failed;
    if (!F) { const f = flowKeep(S.flow); if (f) { flow = f; base.flow = { ...(base.flow || {}), ...f }; } }   // المسار المكتشف ⇒ الشركات الجاية من غير اكتشاف تاني
    if (F?.co) {   // مشكلة في الشركة دي بس ⇒ نكمّل الباقي
      coSt[co.rin] = { st: 'مشكلة في الشركة', ok: false, err: String(F.why || '').slice(0, 300) };
      out.push({ rin: co.rin, nm: co.nm, ok: false, err: 'co', msg: F.why || '' }); errs.push(coName(co) + ': ' + String(F.why || '').slice(0, 80)); continue;
    }
    if (F) {   // على مستوى الحساب (وقف ⇒ قفل عام) أو شبكة/مسار ⇒ نوقف كل الشركات
      acct = F; coSt[co.rin] = { st: F.stop ? 'وقف الدخول: ' + F.stop : 'تعذّر الدخول (' + F.err + ')', ok: false, err: String(F.stop || F.why || F.err || '').slice(0, 300) };
      out.push({ rin: co.rin, nm: co.nm, ok: false, err: F.stop || F.err || 'login', msg: F.stop ? STOP_MSG[F.stop] : String(F.why || '').slice(0, 160) }); break;
    }
    const okc = R.login && !R.errs.length; if (R.old) cut.old = true; if (R.clamped) cut.clamped = true; if (R.next && cos.length === 1) cut.next = R.next;
    N[co.rin] = R.N; addN(agg, R.N);
    coSt[co.rin] = { st: okc ? 'ok' : 'أخطاء في القراءة', ok: okc, n: R.N, ...(okc ? {} : { err: R.errs.join(' · ').slice(0, 300) }) };
    out.push({ rin: co.rin, nm: co.nm, ok: okc, n: R.N, ...cutOf(R), ...(okc ? {} : { err: R.errs[0] || '' }) });
    for (const e of R.errs) errs.push(coName(co) + ': ' + e);
    if (R.more) { more = true; break; }
    if (!win && R.login && fullOn(only)) deep.push({ co, S, N: R.N });
  }
  // (651) التمريرة العميقة: بالترتيب نفسه (الأقدم مزامنة الأول) بالباقي من الوقت/النداءات — شركة فيها باقي ⇒ more (والشركات اللي بعدها دورها المرة الجاية)
  if (!more && !acct) {
    const fa: any = { need: 0, got: 0, err: 0 };
    for (const x of deep) {
      if (BUDGET_MS - (ctx.now() - t0) < 25000 || calls >= MAX_CALLS) { more = true; break; }
      x.S.calls = calls;
      let D: { F: any; more: boolean };
      try { D = await deepPass(ctx, x.S, base, x.co.rin); } catch (e) { D = { F: { err: 0, x: String((e as Error)?.message || e).slice(0, 80) }, more: false }; }
      calls = x.S.calls; x.N.full = D.F; for (const f of ['need', 'got', 'err']) fa[f] += Number(D.F[f]) || 0;
      if (x.S.changed) { if (x.S.s) map[x.co.rin] = x.S.s; else delete map[x.co.rin]; }
      if (x.S.failed && !x.S.failed.co) { acct = x.S.failed; break; }
      if (D.more) { more = true; break; }
    }
    if (deep.length) agg.full = fa;
  }
  await putMap(ctx, cred, map);   // الجلسات مرة واحدة في الآخر (لو اتغيرت بس)
  const ok = !acct && out.length > 0 && out.every((x) => x.ok);
  const extra: any = { co_st: coSt, ...(flow ? { flow } : {}) };
  if (acct) await markFail(ctx, acct, who, extra);
  else await ctx.rpc('einv_mark', { p: { ...extra, st: ok ? 'ok' : out.length ? 'شركات فيها مشكلة: ' + out.filter((x) => !x.ok).map((x) => x.nm).join('، ').slice(0, 160) : 'مفيش شركة اتقرت', ...(ok ? { alert: null } : {}) } });
  const err = acct ? (acct.stop || acct.err || 'login') : errs.join(' · ').slice(0, 300);
  await ctx.rpc('einv_run_end', { p_id: id, p_ok: ok, p_n: { ...agg, co: N, more, calls, ...cut, ...(win ? { win: [hint.win.from, hint.win.to] } : {}) }, p_err: err, p_ms: ctx.now() - t0 });
  return { ok, n: agg, cos: out, more, calls, ...cut, ...(win ? { win: true } : {}), err: acct ? err : (errs[0] || ''), msg: acct?.stop ? STOP_MSG[acct.stop] : undefined };
}

async function runTestMulti(ctx: Ctx, cred: any, who: string) {
  const E = ctx.E || ENVS[cred.env] || ENVS.prod, cos = cosOf(cred), map = sessMapOf(cred), base = { ...cred }, t0 = ctx.now();
  const out: any[] = [], coSt: any = {}; let acct: LoginOut | null = null, flow: any = null;
  for (const co of cos) {
    if (BUDGET_MS - (ctx.now() - t0) < 25000) { out.push({ rin: co.rin, nm: co.nm, ok: false, err: 'time', msg: 'الوقت خلص قبل الشركة دي — جرّب تاني' }); continue; }
    const S = coSession(ctx, E, base, co, map, cos.length, t0, 0);
    const at = await S.token(true);   // تجربة = دخول جديد فعلاً لكل شركة
    if (S.changed) { if (S.s) map[co.rin] = S.s; else delete map[co.rin]; }
    if (at) {
      const f = flowKeep(S.flow); if (f) { flow = f; base.flow = { ...(base.flow || {}), ...f }; }
      coSt[co.rin] = { st: 'ok', ok: true };
      out.push({ rin: co.rin, nm: co.nm, ok: true, picked: S.flow?.taxpayer_name || '', taxpayer: taxpayerOf(jwtClaims(at)) }); continue;
    }
    const F = S.failed;
    if (F?.co) { coSt[co.rin] = { st: 'مشكلة في الشركة', ok: false, err: String(F.why || '').slice(0, 300) }; out.push({ rin: co.rin, nm: co.nm, ok: false, err: 'co', msg: F.why || '' }); continue; }
    acct = F || { err: 'login' };
    coSt[co.rin] = { st: F?.stop ? 'وقف الدخول: ' + F.stop : 'تعذّر الدخول', ok: false, err: String(F?.stop || F?.why || F?.err || '').slice(0, 300) };
    out.push({ rin: co.rin, nm: co.nm, ok: false, err: F?.stop || F?.err || 'login', msg: F?.stop ? STOP_MSG[F.stop] : String(F?.why || '').slice(0, 160) }); break;
  }
  await putMap(ctx, cred, map);
  const ok = !acct && out.length > 0 && out.every((x) => x.ok), any = out.some((x) => x.ok);
  const extra: any = { co_st: coSt, ...(flow ? { flow } : {}) };
  if (acct) await markFail(ctx, acct, who, extra);
  else await ctx.rpc('einv_mark', { p: { ...extra, st: ok ? 'ok' : 'شركات فيها مشكلة: ' + out.filter((x) => !x.ok).map((x) => x.nm).join('، ').slice(0, 160), ...(any ? { lock: '', alert: null } : {}) } });
  await ctx.rpc('einv_audit_add', { p_who: who, p_act: 'test', p_info: { ok, env: cred.env, cos: out.map((x) => ({ rin: x.rin, ok: x.ok, err: x.err || '' })), stop: acct?.stop || '', err: acct?.err || '' } });
  const bad = out.find((x) => !x.ok);
  return { ok, env: cred.env, cos: out, flow: flow ? { client_id: true, mode: flow.mode, redirect: flow.redirect_path } : null,
    ...(ok ? {} : { err: acct ? (acct.stop || acct.err || 'login') : 'co', msg: acct?.stop ? STOP_MSG[acct.stop] : bad ? coName(bad) + ': ' + String(bad.msg || bad.err || '').slice(0, 200) : '' }) };
}

// ══ (696) «🔑 اختبار/اكتشاف» حساب بوابة إضافي: دخول جديد ببيانات الحساب ده (einv_acc_cred بمفتاح الخدمة) من غير اختيار شركة معيّنة
//   ⇒ قائمة «اختر الممول» (الاسم + رقم التسجيل لو ظاهر) علشان المدير يضيف الشركات بضغطة — من غير قراءة فواتير ومن غير تخزين الجلسة.
//   وقف (باسورد غلط/كابتشا/OTP/قفل) ⇒ قفل الحساب ده بس (einv_acc_mark) · نجاح ⇒ يتفك قفله. الحساب الأساسي ما بيتلمسش.
export async function runAccTest(ctx: Ctx, who: string, acc: any): Promise<{ status: number; json: any }> {
  const id = Number(acc);
  if (!Number.isInteger(id) || id <= 0) return { status: 400, json: { ok: false, err: 'acc' } };
  const ac = await ctx.rpc('einv_acc_cred', { p_acc: id });
  if (!ac?.ok) return { status: 409, json: { ok: false, err: ac?.err || 'cred' } };
  const E = ctx.E || ENVS[ac.env] || ENVS.prod;
  const S = new Session(ctx, E, { ...ac, sess: '', flow_ovr: { ...(ac.flow_ovr || {}), taxpayer: '', taxpayer_rin: '' } });
  const at = await S.token(true);
  const F = S.failed, found: { nm: string; rin: string }[] = [], seen = new Set<string>();
  for (const o of S.sink.opts || []) {
    const nm = String(o.t || '').replace(/\s+/g, ' ').trim(), m = (String(o.v) + ' ' + nm).match(/(^|\D)(\d{9})(\D|$)/), k = nm + '|' + (m ? m[2] : '');
    if (nm.length >= 2 && !/^-+$/.test(nm) && !seen.has(k)) { seen.add(k); found.push({ nm: nm.replace(/[<>"]/g, '').slice(0, 120), rin: m ? m[2] : '' }); }
  }
  if (at && !found.length) { const tp = taxpayerOf(jwtClaims(at)), nm = String(tp.taxpayer_name || tp.name || '').replace(/[<>"]/g, '').slice(0, 120); found.push({ nm, rin: rinsOf(at)[0] || '' }); }   // حساب عليه شركة واحدة (من غير «اختر الممول»)
  if (at && S.sink.opts?.length) { const r = rinsOf(at)[0], tn = String(S.flow?.taxpayer_name || ''); const x = found.find((f) => f.nm === tn.replace(/\s+/g, ' ').trim()); if (x && !x.rin && r) x.rin = r; }   // الشركة اللي دخلنا عليها: الرقم من التوكن
  if (at) await ctx.rpc('einv_acc_mark', { p: { acc: id, st: 'ok', lock: '' } });
  else if (F?.stop) await ctx.rpc('einv_acc_mark', { p: { acc: id, lock: F.stop, st: 'وقف الدخول: ' + F.stop } });
  else await ctx.rpc('einv_acc_mark', { p: { acc: id, st: 'تعذّر الدخول (' + (F?.err || '') + '): ' + String(F?.why || '').slice(0, 120) } });
  await ctx.rpc('einv_audit_add', { p_who: who, p_act: 'acc_test', p_info: { acc: id, ok: !!at, n: found.length, stop: F?.stop || '', err: F?.err || '' } });
  return { status: 200, json: at ? { ok: true, env: ac.env, found } : { ok: false, err: F?.stop || F?.err || 'login', msg: F?.stop ? STOP_MSG[F.stop] : String(F?.why || '').slice(0, 160), found } };
}

// ══ (V4.891) المسودات — قراءة بس من api-portal وقت الطلب (مش بتتخزن في القاعدة) ══
// القائمة: GET /api/v1/documents/drafts?OrderBy=lastModificationDateTimeUtc (زي البوابة) — لو الرد فيه صفحات (metadata) بنكمّل بـ Ps/Pn لحد DRAFT_CAP
// المسودة: GET /api/v1/documents/drafts/{id} ⇒ المستند كامل (بحد DRAFT_MAX حرف — البنود الزيادة بتتقص)
// شكل الرد مش مضمون ⇒ rowsOf + أسماء حقول بأكتر من شكل · لو الشكل غريب بنرجّع/نسجّل أسماء المفاتيح بس (من غير أي قيمة)
export const DRAFT_CAP = 500, DRAFT_PAGES = 10, DRAFT_MAX = 400000;
// (einvdrpg) البوابة بترجّع 100 مسودة في الصفحة لو ما اتبعتش حجم صفحة ومن غير metadata ⇒ القايمة كانت بتقف عند 100.
//   دلوقتي: Ps/Pn من أول صفحة · الصفحة الجاية لما الصفحة مليانة (أو metadata بتقول فيه) · صفحة من غير أي جديد ⇒ البوابة تجاهلت Pn ⇒ محاولة واحدة Ps=DRAFT_CAP
//   · لو برضه مش مضمون ⇒ maybe (الواجهة بتحذّر) · full = القايمة كاملة أكيد (شاشة التجهيز ما بتحكمش إن مسودة «اتمسحت» غير لو full)
export const DRAFT_PS = 100;
const DRAFT_ORD = { OrderBy: 'lastModificationDateTimeUtc' };
const docOf = (x: any) => { let d = x?.document; if (typeof d === 'string' && d.length < 2000000) { try { d = JSON.parse(d); } catch { d = null; } } return d && typeof d === 'object' && !Array.isArray(d) ? d : null; };
export function normDraft(x: any) {
  if (!x || typeof x !== 'object') return null;
  const d = docOf(x) || {}, B = (...ks: string[]) => pk1(x, ...ks) ?? pk1(d, ...ks);
  const id = str(pk1(x, 'id', 'draftId', 'documentDraftId', 'uuid'), 64);
  const o: any = { id, iid: str(B('internalID', 'internalId'), 120), ty: tyUp(str(B('documentType', 'type', 'documentTypeName'), 40)), ver: str(B('documentTypeVersion', 'typeVersion', 'documentTypeVersionName'), 20),
    ri: str(pk1(d, 'receiver.id') ?? pk1(x, 'receiverId', 'receiver.id', 'recipientId'), 40), rn: str(pk1(d, 'receiver.name') ?? pk1(x, 'receiverName', 'receiver.name', 'recipientName'), 200),
    it: ts(B('dateTimeIssued', 'issueDate', 'dateTimeIssuedUtc')), tt: num(B('totalAmount', 'total', 'totalInvoiceAmount')),
    lm: ts(pk1(x, 'lastModificationDateTimeUtc', 'lastModifiedDateTimeUtc', 'lastModificationDate', 'lastModifiedDate', 'modificationDateTimeUtc', 'creationDateTimeUtc', 'createdDateTimeUtc')),
    by: str(pk1(x, 'lastModifierUserName', 'lastModifiedBy', 'modifiedBy', 'lastModifierUser', 'creatorUserName', 'createdBy'), 80) };
  const rd = pk1(x, 'isSubmissionReady', 'submissionReady'); if (typeof rd === 'boolean') o.rd = rd;
  for (const k of Object.keys(o)) if (o[k] == null) delete o[k];
  return o.id ? o : null;
}
// جلسة لكل شركة (أو الجلسة القديمة من غير شركات) + حفظ الجلسات/الأعطال زي runDoc
async function draftCtx(ctx: Ctx, cred: any, pick: string[]) {
  const E = ctx.E || ENVS[cred.env] || ENVS.prod, all = cosOf(cred), map = sessMapOf(cred);
  const cos = all.length ? (pick.length ? all.filter((c) => pick.includes(c.rin)) : all) : [];
  return { E, all, map, cos };
}
export async function runDrafts(ctx: Ctx, who: string, pick: string[] = []): Promise<{ status: number; json: any }> {
  const cred = await ctx.rpc('einv_cred', { p_force: false });
  if (!cred?.ok) return { status: 409, json: { ok: false, err: cred?.err || 'cred', lock: cred?.lock || '' } };
  const { E, all, map, cos } = await draftCtx(ctx, cred, pick.filter((r) => /^\d{9}$/.test(r)).slice(0, 20));
  if (all.length && !cos.length) return { status: 400, json: { ok: false, err: 'co' } };
  const t0 = ctx.now(), out: any[] = []; let calls = 0, acct: LoginOut | null = null, legacy: Session | null = null, mapCh = false;
  for (const c of (cos.length ? cos : [null])) {
    if (BUDGET_MS - (ctx.now() - t0) < 15000 || calls >= MAX_CALLS - 2) { out.push({ rin: c?.rin || '', nm: c?.nm || '', ok: false, err: 'time', rows: [] }); continue; }
    const S = c ? coSession(ctx, E, cred, c, map, all.length, t0, calls) : (legacy = new Session(ctx, E, cred));
    const R: any = { rin: c?.rin || '', nm: c?.nm || '', ok: false, rows: [] as any[] };
    if (!S.bff) { R.err = 'bff'; out.push(R); continue; }   // المسودات على api-portal بس (وضع الدخول القديم 'code' مالوش مسودات)
    const seen = new Set<string>(); let pn = 1, ps = DRAFT_PS, bad = '', plain = false, big = false, first = -1, stop = false;
    while (pn <= DRAFT_PAGES) {
      const r = await S.get('/api/v1/documents/drafts', plain ? DRAFT_ORD : { ...DRAFT_ORD, Ps: ps, Pn: pn });
      if (r.st === 400 && pn === 1 && !plain) { plain = true; continue; }   // البوابة رفضت Ps/Pn ⇒ الطريقة القديمة (صفحة واحدة)
      if (r.st !== 200) { R.err = r.st === -2 ? (S.failed?.co ? 'co' : S.failed?.stop || S.failed?.err || 'login') : r.st === -1 ? 'max-calls' : 'st ' + r.st; if (S.failed?.co) R.msg = String(S.failed.why || '').slice(0, 200); break; }
      const rs = rowsOf(r.j), j = r.j;
      if (!rs.length && j && typeof j === 'object' && !Array.isArray(j) && !['result', 'data', 'items', 'documents', 'value', 'drafts'].some((k) => k in j)) bad = 'top:' + keysOf(j);
      if (!rs.length && Array.isArray(j?.drafts)) rs.push(...j.drafts);
      let noId = 0, fresh = 0;
      for (const x of rs) { const n = normDraft(x); if (!n) { noId++; if (!bad) bad = 'row:' + keysOf(x) + (docOf(x) ? ' doc:' + keysOf(docOf(x)) : ''); continue; } if (seen.has(n.id)) continue; seen.add(n.id); fresh++; if (R.rows.length < DRAFT_CAP) R.rows.push(n); else { R.cap = true; break; } }
      const md = (j && typeof j === 'object' && !Array.isArray(j) && (j.metadata || j.Metadata)) || {};
      const tp = Number(md.totalPages ?? md.TotalPages ?? j?.totalPages ?? NaN), tc = Number(md.totalCount ?? md.TotalCount ?? md.totalItems ?? j?.totalCount ?? NaN);
      if (isFinite(tc)) R.total = tc;
      if (first < 0) first = rs.length;
      // الصفحة مليانة = جت بالحجم اللي طلبناه، أو (أول صفحة من غير metadata) رقم مدوّر أقل منه (البوابة ممكن تحدد حجم أصغر: 10/20/50…)
      const fullPg = rs.length >= ps || (pn === 1 && !plain && rs.length > 0 && rs.length % 10 === 0);
      const more = rs.length > 0 && !R.cap && (isFinite(tp) ? pn < tp : isFinite(tc) ? seen.size + noId < tc : fullPg);
      if (big) { if (!fresh || more) R.maybe = true; stop = true; break; }   // الصفحة الكبيرة: ما جابتش جديد أو لسه فيه ⇒ مش مضمون (Pn مش شغال)
      if (pn > 1 && rs.length && !fresh && !R.cap) {   // البوابة تجاهلت Pn (رجّعت نفس الصفوف)
        if (first >= DRAFT_PS) { big = true; ps = DRAFT_CAP; pn = 1; continue; }   // أول صفحة كانت مليانة ⇒ محاولة واحدة: صفحة واحدة كبيرة
        stop = true; break;   // أول صفحة جت أقل من المطلوب ⇒ دي كل المسودات
      }
      if (plain) { if (rs.length >= DRAFT_PS || (isFinite(tc) && seen.size + noId < tc) || (isFinite(tp) && tp > 1)) R.maybe = true; break; }
      if (!more) { stop = true; break; }
      if (pn === 1 && rs.length < ps && rs.length > 0) ps = rs.length;   // البوابة حددت حجم أصغر ⇒ نمشي بيه
      if (BUDGET_MS - (ctx.now() - t0) < 15000) { R.part = true; break; }
      pn++;
    }
    if (!R.err) R.ok = true;
    if (bad) { R.shape = bad.slice(0, 400); console.log('einv drafts: unexpected shape', R.rin || '-', R.shape); }   // أسماء المفاتيح بس
    if (pn > DRAFT_PAGES && !R.cap && !stop) R.part = true;
    R.full = !!(R.ok && !R.cap && !R.part && !R.maybe && !bad && (!isFinite(Number(R.total)) || R.rows.length >= Number(R.total)));
    calls = S.calls; out.push(R);
    if (c) { if (S.changed) { if (S.s) map[c.rin] = S.s; else delete map[c.rin]; mapCh = true; } if (S.failed && !S.failed.co) { acct = S.failed; break; } }
    else if (S.failed) acct = S.failed;
  }
  if (legacy) await finishLogin(ctx, legacy, who);
  else { if (mapCh) await putMap(ctx, cred, map); if (acct) await markFail(ctx, acct, who); }
  await ctx.rpc('einv_audit_add', { p_who: who, p_act: 'drafts', p_info: { cos: out.map((x) => ({ rin: x.rin, n: x.rows.length, ...(x.total != null ? { tot: x.total } : {}), ...(x.maybe ? { maybe: true } : {}), ...(x.err ? { err: x.err } : {}) })) } });
  if (acct && !out.some((x) => x.ok)) return { status: 409, json: { ok: false, err: acct.stop || acct.err || 'login', msg: acct.stop ? STOP_MSG[acct.stop] : undefined, cos: out } };
  return { status: 200, json: { ok: out.some((x) => x.ok), cap: DRAFT_CAP, calls, cos: out } };
}
// المستند الكامل بحد DRAFT_MAX: البنود الزيادة بتتقص (_cut = عددها الأصلي)
export function draftCut(j: any) {
  let t = ''; try { t = JSON.stringify(j); } catch { return { j: null, cut: 0 }; }
  if (t.length <= DRAFT_MAX) return { j, cut: 0 };
  const o = JSON.parse(t), d = docOf(o) || o, L = Array.isArray(d.invoiceLines) ? d.invoiceLines : Array.isArray(d.receiptLines) ? d.receiptLines : null;
  if (o.document && typeof o.document === 'string') o.document = d;
  if (!L) return { j: null, cut: -1 };
  const n = L.length; while (L.length > 1 && JSON.stringify(o).length > DRAFT_MAX) L.splice(Math.ceil(L.length / 2));
  if (JSON.stringify(o).length > DRAFT_MAX) return { j: null, cut: -1 };
  d._cut = n; return { j: o, cut: n };
}
export async function runDraft(ctx: Ctx, id: string, who: string, co = ''): Promise<{ status: number; json: any }> {
  if (!/^[0-9A-Za-z][0-9A-Za-z\-]{0,63}$/.test(id)) return { status: 400, json: { error: 'id' } };
  const cred = await ctx.rpc('einv_cred', { p_force: false });
  if (!cred?.ok) return { status: 409, json: { ok: false, err: cred?.err || 'cred', lock: cred?.lock || '' } };
  const { E, all, map } = await draftCtx(ctx, cred, []);
  const c = all.find((x) => x.rin === String(co || '')) || (all.length === 1 ? all[0] : null);
  if (all.length && !c) return { status: 400, json: { ok: false, err: 'co' } };   // المسودة لازم تتقرا بجلسة الشركة صاحبتها
  const S = c ? coSession(ctx, E, cred, c, map, all.length, ctx.now(), 0) : new Session(ctx, E, cred);
  if (!S.bff) return { status: 409, json: { ok: false, err: 'bff' } };
  const r = await S.get('/api/v1/documents/drafts/' + id);
  if (!c) await finishLogin(ctx, S, who);
  else {
    if (S.changed) { if (S.s) map[c.rin] = S.s; else delete map[c.rin]; await putMap(ctx, cred, map); }
    if (S.failed?.co) await ctx.rpc('einv_mark', { p: { co_st: { [c.rin]: { st: 'مشكلة في الشركة', ok: false, err: S.failed.why || '' } } } });
    else if (S.failed) await markFail(ctx, S.failed, who);
  }
  await ctx.rpc('einv_audit_add', { p_who: who, p_act: 'draft', p_info: { id, st: r.st, ...(c ? { co: c.rin } : {}) } });
  if (r.st === -2 && S.failed?.co) return { status: 409, json: { ok: false, err: 'co', msg: S.failed.why } };
  if (r.st === -2) return { status: 409, json: { ok: false, err: S.failed?.stop || S.failed?.err || 'login', msg: S.failed?.stop ? STOP_MSG[S.failed.stop] : undefined } };
  if (r.st !== 200) return { status: 502, json: { ok: false, err: 'st ' + r.st } };
  if (!r.j || typeof r.j !== 'object') { console.log('einv draft: unexpected shape', typeof r.j); return { status: 502, json: { ok: false, err: 'shape', shape: typeof r.j } }; }
  const z = r.j.result && typeof r.j.result === 'object' && !Array.isArray(r.j.result) && !r.j.document ? r.j.result : r.j;   // {result:{…}} أو المستند مباشرة
  if (!docOf(z) && !Array.isArray(z.invoiceLines)) console.log('einv draft: unexpected shape', keysOf(z));   // أسماء المفاتيح بس
  const k = draftCut(z);
  if (!k.j) return { status: 413, json: { ok: false, err: 'size' } };
  return { status: 200, json: { ok: true, d: k.j, cut: k.cut || undefined, row: normDraft(z) || undefined } };
}

// ══ (V4.910 · einvxl910) بيانات ممول برقم التسجيل الضريبي — قراءة بس وقت الطلب (مش بتتخزن) — طلب المالك 19/12:
//   «عند عمل فاتورة لشركة … بيظهر العنوان والاسم كاملا من خلال الرقم الضريبي تلقائي» ⇒ نفس اللي بوابة الممولين بتعمله في «مستند جديد».
//   جلسة الشركة (co) زي المسودة الواحدة · المسارين بالترتيب: /taxpayers/{rin}/light ⇒ /taxpayers/core/light/{rin} (من InvoPort — docs/einv_portal_api_drafts.md)
//   الرد مختصر: الاسم + الحالة + عنوان الفرع الرئيسي (مفيش إيميل ولا تليفون). شكل غريب ⇒ أسماء المفاتيح بس في اللوج.
export function tpPaths(rin: string) { return ['/api/v1/taxpayers/' + rin + '/light', '/api/v1/taxpayers/core/light/' + rin]; }
export const ACT_DEF = '7911';   // (910) الافتراضي لشركات السياحة (المالك 28/12)
// (910) بيانات شركتنا + أنشطتها مع المزامنة: مرة أول مرة وبعدها كل 30 يوم (einv_tp_due) — رفض البوابة ليها ما بيوقفش المزامنة (فشل الدخول نفسه بيظهر زي أي نداء)
export async function tpDue(ctx: Ctx, rins: string[]): Promise<Set<string>> {
  try { const d = rins.length ? await ctx.rpc('einv_tp_due', { p_rins: rins }) : null; return new Set(Array.isArray(d?.rins) ? d.rins.map(String) : []); } catch { return new Set(); }
}
const tpPut = (ctx: Ctx, rin: string, tp: any, fill: boolean) => ctx.rpc('einv_tp_put', { p: tp ? { rin, got: true, fill, nm: tp.nm, acts: tp.acts, addr: { ...tp.addr, street: tp.addr.street || tp.addr.txt, branch: tp.br, txt: undefined } } : { rin, got: false } });
export async function tpAuto(ctx: Ctx, S: Session, rin: string) {
  let tp: any = null;
  try {
    for (const p of tpPaths(rin)) { const r = await S.get(p); if (r.st < 0) break; if (r.st === 200) { tp = normTp(r.j, rin); if (tp) break; } }
    if (tp && tp.rin !== rin) tp = null;   // رد لشركة تانية ⇒ ما يتسجلش
    await tpPut(ctx, rin, tp, true);
  } catch { /* المحاولة الجاية */ }
}
export function normTp(x: any, rin: string) {
  let z = x && typeof x === 'object' ? x : null; if (!z) return null;
  if (z.result && typeof z.result === 'object') z = Array.isArray(z.result) ? z.result[0] : z.result;
  if (Array.isArray(z)) z = z[0];
  if (!z || typeof z !== 'object') return null;
  const s = (v: any, n = 200) => (v == null ? '' : String(v)).replace(/\s+/g, ' ').trim().slice(0, n);
  const pick = (o: any, ...k: string[]) => { for (const x of k) { const v = o?.[x]; if (v != null && String(v).trim() !== '' && typeof v !== 'object') return s(v); } return ''; };
  const brs = [z.taxpayerBranchs, z.taxPayerBranches, z.taxpayerBranches, z.branches].find((b) => Array.isArray(b) && b.length) || [];
  const br = brs.find((b: any) => String(b?.branchNumber ?? b?.branchID ?? '') === '0') || brs[0] || {};
  const a = (br && typeof br.address === 'object' && br.address) || (typeof z.address === 'object' && z.address) || br || {};
  const nm = pick(z, 'nameSecondaryLang', 'nameAr', 'taxpayerNameAr', 'namePrimaryLang', 'name', 'taxpayerName', 'legalName');
  const reg = pick(z, 'registrationNumber', 'rin', 'id', 'taxRegistrationNumber') || rin;
  if (!nm) return null;   // من غير اسم ⇒ شكل مش متوقع
  // (910) كل أنشطة الممول: على مستوى الشركة أو جوه الفروع (الفرع الرئيسي الأول) — من غير تكرار · ساري = من غير toDate أو تاريخه لسه ما جاش
  const lists = [z.taxpayerActivities, z.activities, br?.taxpayerActivities, br?.activities, ...brs.map((b: any) => b?.taxpayerActivities)].filter((b) => Array.isArray(b)), acts: { c: string; n: string; on: boolean }[] = [];
  for (const x of lists.flat()) {
    const c = s(x?.activityTypeCode, 10); if (!/^\d{1,8}$/.test(c)) continue;
    const on = !x.toDate || !(Date.parse(String(x.toDate)) <= Date.now()), old = acts.find((k) => k.c === c);
    if (old) old.on = old.on || on; else if (acts.length < 40) acts.push({ c, n: pick(x, 'activityTypeNameSecondaryLang', 'activityTypeNameAr', 'activityTypeNamePrimaryLang', 'activityTypeName'), on });
  }
  const out: any = {
    rin: /^\d{9}$/.test(reg) ? reg : rin, nm, nmEn: pick(z, 'namePrimaryLang', 'nameEn', 'taxpayerNameEn'),
    active: z.isActive === false || /inactive|suspend|موقوف|غير نشط/i.test(String(z.status ?? '')) ? false : z.isActive === true || /^active$|نشط/i.test(String(z.status ?? '')) ? true : null,
    addr: { country: pick(a, 'country', 'countryCode') || 'EG', gov: pick(a, 'governate', 'governorate', 'governateNameSecondaryLang', 'governorateNameAr', 'governateName'), city: pick(a, 'regionCity', 'city', 'regionCityNameSecondaryLang', 'cityNameAr', 'regionCityName'),
      street: pick(a, 'street', 'streetName'), bldg: pick(a, 'buildingNumber', 'building', 'buildingNo'), txt: pick(a, 'formattedAddressAr', 'formattedAddress', 'formattedAddressEn', 'addressAr', 'fullAddress') },
    act: (acts.find((x) => x.on && x.c === ACT_DEF) || acts.find((x) => x.on))?.c || '', acts, br: pick(br, 'branchNumber', 'branchID'),
  };
  if (out.addr.country.length !== 2) out.addr.country = 'EG';
  return out;
}
export async function runTaxpayer(ctx: Ctx, rin: string, who: string, co = ''): Promise<{ status: number; json: any }> {
  if (!/^\d{9}$/.test(rin)) return { status: 400, json: { ok: false, err: 'rin' } };
  const cred = await ctx.rpc('einv_cred', { p_force: false });
  if (!cred?.ok) return { status: 409, json: { ok: false, err: cred?.err || 'cred', lock: cred?.lock || '' } };
  const { E, all, map } = await draftCtx(ctx, cred, []);
  const c = all.find((x) => x.rin === String(co || '')) || (all.length ? all[0] : null);   // أي شركة متسجلة تنفع (البحث مش مربوط بالمُصدر)
  const S = c ? coSession(ctx, E, cred, c, map, all.length, ctx.now(), 0) : new Session(ctx, E, cred);
  if (!S.bff) return { status: 409, json: { ok: false, err: 'bff' } };
  let r: any = null, tp: any = null, tried = 0;
  for (const p of tpPaths(rin)) {
    tried++; r = await S.get(p);
    if (r.st === -2) break;
    if (r.st === 200) { tp = normTp(r.j, rin); if (tp) break; console.log('einv taxpayer: unexpected shape', keysOf(r.j)); }
  }
  if (!c) await finishLogin(ctx, S, who);
  else {
    if (S.changed) { if (S.s) map[c.rin] = S.s; else delete map[c.rin]; await putMap(ctx, cred, map); }
    if (S.failed?.co) await ctx.rpc('einv_mark', { p: { co_st: { [c.rin]: { st: 'مشكلة في الشركة', ok: false, err: S.failed.why || '' } } } });
    else if (S.failed) await markFail(ctx, S.failed, who);
  }
  if (tp && tp.rin === rin && (all.some((x) => x.rin === rin))) { try { await tpPut(ctx, rin, tp, false); } catch { /* */ } }   // (910) شركتنا ⇒ الأنشطة تتحدث (من غير تسجيل بيانات)
  await ctx.rpc('einv_audit_add', { p_who: who, p_act: 'taxpayer', p_info: { rin, st: r?.st, n: tried, ok: !!tp, ...(c ? { co: c.rin } : {}) } });
  if (r?.st === -2 && S.failed?.co) return { status: 409, json: { ok: false, err: 'co', msg: S.failed.why } };
  if (r?.st === -2) return { status: 409, json: { ok: false, err: S.failed?.stop || S.failed?.err || 'login', msg: S.failed?.stop ? STOP_MSG[S.failed.stop] : undefined } };
  if (!tp) return { status: 200, json: { ok: false, err: r?.st === 404 || r?.st === 400 ? 'nf' : r?.st === 200 ? 'shape' : 'st ' + (r?.st ?? '') } };
  return { status: 200, json: { ok: true, tp } };
}

// ══ (675 · einvdraftw896) المرحلة 1 — كتابة المسودات على البوابة (قرار المالك 16/12 «موافق على المرحلة 1»): إنشاء/تعديل/حذف مسودة بس ══
//  مفيش توقيع (المرحلة 2: موقّع محلي على ويندوز لتوكن Egypt Trust — CAdES-BES على getsignabledata) ومفيش إرسال (المرحلة 3: documentsubmissions/ui) — الاتنين محتاجين موافقة منفصلة.
//  draft_create: دفعة ≤ DRAFTW_BATCH مستند (POST /documents/drafts لكل واحد، هدوء PACE_MS بينهم) · draft_update: PUT /documents/drafts/{id} · draft_delete: DELETE /documents/drafts/{id}
//  الحارس: WRITE_OK بالظبط (purpose 'draftw') — أي كتابة تانية Blocked · البيئة من einv_settings.env (ENVS[env]) — مفيش prod ثابت · القفل (lock) ⇒ einv_cred بترفض ⇒ مفيش كتابة
//  المستند بيتبني في الواجهة (eipDwBuild_) وبيتفحص هنا تاني (draftDocCheck): النوع I/C/D 1.0 (C/D بمرجع — einvhub899) · المُصدر = الشركة اللي بنكتب بجلستها · المستلم B/P/F · البنود ≤ 200 · الحجم ≤ 200KB
//  كل عملية: einv_draft_link_set (ربط المسودة بملف البرنامج + البصمة + الحالة) + einv_audit_add (act = draft_create|draft_update|draft_delete)
export const DRAFTW_BATCH = 10, DRAFTW_MAX = 200000, DRAFTW_LINES = 200;
const DRAFT_ID_RE = /^[0-9A-Za-z][0-9A-Za-z\-]{0,63}$/;
// (einvhub899 · einvnew) إشعار دائن C / مدين D (محرر «➕ فاتورة جديدة»): references = UUID الفاتورة الأصلية — C من غير مرجع ⇒ FullCreditWithoutRef (docs 1.3 مؤكد) · D بالمرجع بس (DebitNote — غير متأكد منه في المرجع)
export const DRAFT_REF_RE = /^[0-9A-Za-z]{10,64}$/;
export function draftTags(doc: any, nowMs: number): string[] {
  const ty = String(doc?.documentType || 'I'), hasRef = Array.isArray(doc?.references) && doc.references.length > 0;
  const t = ty === 'C' ? [hasRef ? 'CreditNote' : 'FullCreditWithoutRef', 'SignatureRequired'] : ty === 'D' ? ['DebitNote', 'SignatureRequired'] : ['FullInvoice', 'SignatureRequired'];   // 1.0 ⇒ SignatureRequired + توقيع placeholder (docs/einv_portal_api_drafts.md 1.3)
  const d = String(doc?.dateTimeIssued || '').slice(0, 10);
  if (d && d !== new Date(nowMs).toISOString().slice(0, 10)) t.push('AutoDateIssued');
  return t;
}
export function draftDocCheck(doc: any, rin: string): string {
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return 'doc';
  let t = ''; try { t = JSON.stringify(doc); } catch { return 'doc'; }
  if (t.length > DRAFTW_MAX) return 'size';
  if (!/^[ICD]$/.test(String(doc.documentType || '')) || doc.documentTypeVersion !== '1.0') return 'type';
  if (doc.references != null && (!Array.isArray(doc.references) || doc.references.length > 10 || !doc.references.every((x: any) => typeof x === 'string' && DRAFT_REF_RE.test(x)))) return 'references';
  if (doc.documentType === 'D' && !(Array.isArray(doc.references) && doc.references.length)) return 'references';
  if (doc.documentType === 'I' && Array.isArray(doc.references) && doc.references.length) return 'references';
  if (typeof doc.internalID !== 'string' || !/^[0-9A-Za-z][0-9A-Za-z\-_/.]{0,49}$/.test(doc.internalID)) return 'internalID';
  if (!doc.issuer || typeof doc.issuer !== 'object' || doc.issuer.type !== 'B' || String(doc.issuer.id || '') !== rin) return 'issuer';
  if (!doc.receiver || typeof doc.receiver !== 'object' || !/^[BPF]$/.test(String(doc.receiver.type || ''))) return 'receiver';
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(String(doc.dateTimeIssued || ''))) return 'dateTimeIssued';
  if (!Array.isArray(doc.invoiceLines) || !doc.invoiceLines.length || doc.invoiceLines.length > DRAFTW_LINES) return 'invoiceLines';
  for (let i = 0; i < doc.invoiceLines.length; i++) {
    const l = doc.invoiceLines[i];
    if (!l || typeof l !== 'object' || !l.description || !l.itemType || !l.itemCode || !l.unitType || !(Number(l.quantity) > 0) || !l.unitValue || !(Number(l.unitValue.amountEGP) >= 0)) return 'line ' + (i + 1);
  }
  for (const k of ['totalSalesAmount', 'totalDiscountAmount', 'netAmount', 'totalAmount']) if (!isFinite(Number(doc[k]))) return k;
  if (!Array.isArray(doc.signatures)) return 'signatures';
  return '';
}
// أكواد البنود للـ PUT (زي InvoPort 1.4) — من غير تكرار
export function lineItemCodesOf(doc: any) {
  const seen = new Set<string>(), out: any[] = [];
  for (const l of Array.isArray(doc?.invoiceLines) ? doc.invoiceLines : []) { const k = String(l.itemType || '') + ':' + String(l.itemCode || ''); if (!l.itemCode || seen.has(k)) continue; seen.add(k); out.push({ codeType: String(l.itemType || 'EGS'), itemCode: String(l.itemCode), codeNamePrimaryLang: String(l.description || '').slice(0, 200), codeNameSecondaryLang: String(l.description || '').slice(0, 200) }); }
  return out;
}
// خطأ البوابة ⇒ {msg, det:[{code,msg,tgt}]} مختصر (الواجهة بتترجمه بالقاموس) — من غير أي بيانات تانية من الرد
export function portalErr(r: Res): { msg: string; det?: { code?: string; msg: string; tgt?: string }[] } {
  const j = r.j, e = j && typeof j === 'object' ? (j.error && typeof j.error === 'object' ? j.error : j) : null;
  const msg = String((e && (e.message || e.Message || e.error || e.title)) || (typeof j === 'string' ? j : '') || (r.text || '').slice(0, 200) || ('st ' + r.st)).slice(0, 300);
  const ds = e && Array.isArray(e.details) ? e.details : e && Array.isArray(e.errors) ? e.errors : [];
  // (30/12) رد الإرسال /ui بيرجّع التفاصيل متداخلة ({error:{message,innerError:[…]}}) ⇒ بنفكّها لأول نص مفهوم بدل [object Object]
  const tx = (v: any, n = 0): string => v == null || n > 5 ? '' : typeof v !== 'object' ? String(v) : Array.isArray(v) ? v.slice(0, 6).map((x) => tx(x, n + 1)).filter(Boolean).join(' · ') : (() => { const inn = tx(v.innerError ?? v.innerErrors ?? v.details ?? v.errors ?? null, n + 1), own = tx(v.errorAr ?? v.messageAr ?? v.message ?? v.Message ?? v.error ?? v.errorEn ?? v.msg ?? v.title ?? v.text ?? null, n + 1), c = v.code ?? v.errorCode, pt = v.propertyPath ?? v.propertyName ?? v.target; const h = [own, inn].filter((x, i, A) => x && A.indexOf(x) === i).join(': '); return h ? h + (typeof c === 'string' || typeof c === 'number' ? ' (' + c + ')' : '') + (typeof pt === 'string' && pt ? ' [' + pt + ']' : '') : JSON.stringify(v).slice(0, 280); })();
  const det = ds.slice(0, 12).map((d: any) => (d && typeof d === 'object' ? { ...(d.code ? { code: String(d.code).slice(0, 40) } : {}), msg: tx([d.message, d.error, d.msg, d.innerError].find((x) => x != null && x !== '') ?? d).slice(0, 300), ...(d.target || d.propertyPath ? { tgt: String(d.target || d.propertyPath).slice(0, 80) } : {}) } : { msg: String(d).slice(0, 300) }));
  return det.length ? { msg, det } : { msg };
}
const draftIdOf = (j: any) => { const v = j && typeof j === 'object' ? (j.draftId ?? j.draftID ?? j.id ?? j.result?.draftId ?? j.result?.id) : null; return v != null && DRAFT_ID_RE.test(String(v)) ? String(v) : ''; };
export type DraftWOp = 'create' | 'update' | 'delete' | 'ready';
// (V4.899 · einvhub899) «🔄 تجهيز للإرسال» من تبويب «📝 المسودات»: المسودة زي ما هي على البوابة (GET /drafts/{id}) ⇒ PUT بنفس المستند + clientsidevalidationresult + lineItemCodes
//   (زي «حفظ» البوابة) — من غير أي تعديل في بيانات الفاتورة غير: تاريخ الإصدار بالثواني (من غير كسور) والتوقيع المؤقت لو ناقص. نفس الحارس WRITE_OK (PUT بس) ونفس draftDocCheck.
export const DRAFT_SIG_PH = 'VGVtcG9yYXJ5IFNpZ25hdHVyZSBIb2xkZXI=';   // «Temporary Signature Holder» — زي eipDwBuild_ (التوقيع الحقيقي في المرحلة 2)
export function readyDocOf(z: any): any | null {
  if (!z || typeof z !== 'object') return null;
  const top = z.result && typeof z.result === 'object' && !Array.isArray(z.result) && !z.document ? z.result : z;
  let d = docOf(top) || (Array.isArray(top.invoiceLines) ? top : null); if (!d) return null;
  d = JSON.parse(JSON.stringify(d));
  for (const k of ['id', 'draftId', 'uuid', 'isSubmissionReady', 'lastModificationDateTimeUtc', 'lastModifierUserName', 'tags', 'lineItemCodes', 'errors', '_cut']) if (k in d && !(k in (docOf(top) || {}))) delete d[k];
  const m = String(d.dateTimeIssued || '').match(/^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.\d+)?(?:Z|\+00:00)?$/); if (m) d.dateTimeIssued = m[1] + 'Z';
  if (!Array.isArray(d.signatures) || !d.signatures.length) d.signatures = [{ signatureType: 'I', value: DRAFT_SIG_PH }];
  return d;
}
export function readyTags(z: any, doc: any, nowMs: number): string[] {
  const t = z && Array.isArray(z.tags) ? z.tags : z?.result && Array.isArray(z.result.tags) ? z.result.tags : null;
  return t && t.length && t.length <= 10 && t.every((x: any) => typeof x === 'string' && /^[A-Za-z]{2,40}$/.test(x)) ? t : draftTags(doc, nowMs);
}
export async function runDraftWrite(ctx: Ctx, op: DraftWOp, who: string, body: any): Promise<{ status: number; json: any }> {
  const co = String(body?.co || '');
  if (!/^\d{9}$/.test(co)) return { status: 400, json: { ok: false, err: 'co' } };
  const items: any[] = op === 'create' ? (Array.isArray(body?.docs) ? body.docs : []) : op === 'ready' ? (Array.isArray(body?.ids) ? body.ids : []).map((id: any) => ({ id: String(id || '') })) : [body || {}];
  if (!items.length) return { status: 400, json: { ok: false, err: 'empty' } };
  if (items.length > DRAFTW_BATCH) return { status: 400, json: { ok: false, err: 'batch', max: DRAFTW_BATCH } };
  const cred = await ctx.rpc('einv_cred', { p_force: false });   // القفل ⇒ {err:'locked'} ⇒ مفيش أي كتابة
  if (!cred?.ok) return { status: 409, json: { ok: false, err: cred?.err || 'cred', lock: cred?.lock || '' } };
  const E = ctx.E || ENVS[String(cred.env)];
  if (!E) return { status: 409, json: { ok: false, err: 'env' } };
  const all = cosOf(cred), map = sessMapOf(cred);
  const c = all.find((x) => x.rin === co) || null;
  if (all.length && !c) return { status: 400, json: { ok: false, err: 'co' } };   // المسودة بتتكتب بجلسة الشركة صاحبتها بس
  if (!all.length && String(flowOf(cred).taxpayer_rin || '') && String(flowOf(cred).taxpayer_rin) !== co) return { status: 400, json: { ok: false, err: 'co' } };
  const S = c ? coSession(ctx, E, cred, c, map, all.length, ctx.now(), 0) : new Session(ctx, E, cred);
  if (!S.bff) return { status: 409, json: { ok: false, err: 'bff' } };
  const t0 = ctx.now(), out: any[] = [], env = String(cred.env || ''); let dtR: DtRule | null | 'err' | undefined;
  const link = async (p: any) => { try { const r = await ctx.rpc('einv_draft_link_set', { p: { rin: co, env, by: who, ...p } }); if (r && r.ok === false) out[out.length - 1].link = r.err || 'link'; } catch { /* الربط مش بيوقف العملية */ } };
  for (const it of items) {
    const R: any = { key: String(it?.key || '').slice(0, 60), iid: String(it?.iid || it?.doc?.internalID || '').slice(0, 60), ok: false };
    out.push(R);
    if (BUDGET_MS - (ctx.now() - t0) < 15000 || S.calls >= MAX_CALLS - 1) { R.err = 'time'; continue; }
    if (S.failed) { R.err = S.failed.co ? 'co' : S.failed.stop || S.failed.err || 'login'; continue; }
    let r: Res; let pl: any = null;
    if (op === 'delete') {
      const id = String(it?.id || ''); if (!DRAFT_ID_RE.test(id)) { R.err = 'id'; continue; } R.id = id;
      r = await S.write('DELETE', '/api/v1/documents/drafts/' + id);
    } else if (op === 'ready') {   // (einvhub899) GET ⇒ نفس المستند ⇒ PUT بنتيجة التحقق
      const id = String(it?.id || ''); if (!DRAFT_ID_RE.test(id)) { R.err = 'id'; continue; } R.id = id;
      const g = await S.get('/api/v1/documents/drafts/' + id);
      if (g.st !== 200) r = g;
      else {
        const doc = readyDocOf(g.j); if (!doc) { R.err = 'shape'; R.msg = keysOf(g.j); console.log('einv draft_ready: unexpected shape', keysOf(g.j)); continue; }
        const bad = draftDocCheck(doc, co); if (bad) { R.err = 'doc'; R.msg = bad; continue; }
        R.iid = String(doc.internalID);
        r = await S.write('PUT', '/api/v1/documents/drafts/' + id, { tags: readyTags(g.j, doc, ctx.now()), document: doc, clientsidevalidationresult: true, lineItemCodes: lineItemCodesOf(doc) });
      }
    } else {
      const bad = draftDocCheck(it?.doc, co); if (bad) { R.err = 'doc'; R.msg = bad; continue; }
      if (it.dt_man !== true && cairoDay(msOf(it.doc.dateTimeIssued)) < cairoDay(ctx.now())) {   // (777) تلقائي بتاريخ قديم (نافذة مفتوحة من امبارح) ⇒ النهارده · تبويب قديم من غير علامة ⇒ «حدّث الصفحة»
        if (dtR === undefined) dtR = await dtRuleOf(ctx, co);
        if (dtR === 'err') { R.err = 'dt_db'; R.msg = ISSUE_AR.dt_db; continue; }
        if (dtR && it.dt_man !== false) { R.err = 'dt_old'; R.msg = ISSUE_AR.dt_old; continue; }
        if (dtR) it.doc = { ...it.doc, dateTimeIssued: isoMin(ctx.now()) };
      }
      R.iid = String(it.doc.internalID); R.hash = String(it?.hash || '').slice(0, 64);
      const payload: any = { tags: draftTags(it.doc, ctx.now()), document: it.doc }; pl = payload;
      if (op === 'update') { const id = String(it?.id || ''); if (!DRAFT_ID_RE.test(id)) { R.err = 'id'; continue; } R.id = id; payload.clientsidevalidationresult = true; payload.lineItemCodes = lineItemCodesOf(it.doc); r = await S.write('PUT', '/api/v1/documents/drafts/' + id, payload); }
      else r = await S.write('POST', '/api/v1/documents/drafts', payload);
    }
    if (r.st === -2) { R.err = S.failed?.co ? 'co' : S.failed?.stop || S.failed?.err || 'login'; if (S.failed?.co) R.msg = String(S.failed.why || '').slice(0, 200); continue; }
    if (r.st === -1) { R.err = 'max-calls'; continue; }
    if (r.st === 0) { R.err = 'net'; R.msg = r.err || ''; continue; }
    if (r.st >= 200 && r.st < 300) {
      if (op === 'create') { const id = draftIdOf(r.j); if (!id) { R.err = 'shape'; R.msg = keysOf(r.j); console.log('einv draft_create: unexpected shape', keysOf(r.j)); continue; } R.id = id;
        // (V4.899) البوابة بتنشئ المسودة «غير جاهزة» لحد ما تتحفظ بنتيجة التحقق ⇒ نفس «حفظ» البوابة: PUT بنفس المستند + clientsidevalidationresult ⇒ «جاهزة للإرسال». فشلها ما بيلغيش المسودة (تتجهّز بعدين بـ «🔄 تحديث مسودة»).
        if (pl && it?.ready !== false && S.calls < MAX_CALLS - 1 && BUDGET_MS - (ctx.now() - t0) >= 15000) {
          const u = await S.write('PUT', '/api/v1/documents/drafts/' + id, { ...pl, clientsidevalidationresult: true, lineItemCodes: lineItemCodesOf(it.doc) });
          if (u.st >= 200 && u.st < 300 && u.j && typeof u.j === 'object') { if (typeof u.j.isSubmissionReady === 'boolean') R.rd = u.j.isSubmissionReady; const es = Array.isArray(u.j.errors) ? u.j.errors : []; if (es.length) R.warn = es.slice(0, 12).map((e: any) => String((e && typeof e === 'object' ? e.error || e.message : e) || '').slice(0, 300)); }
          else if (!(u.st >= 200 && u.st < 300)) R.rdErr = u.st;
        } }
      if ((op === 'update' || op === 'ready') && r.j && typeof r.j === 'object') { if (typeof r.j.isSubmissionReady === 'boolean') R.rd = r.j.isSubmissionReady; const es = Array.isArray(r.j.errors) ? r.j.errors : []; if (es.length) R.warn = es.slice(0, 12).map((e: any) => String((e && typeof e === 'object' ? e.error || e.message : e) || '').slice(0, 300)); }
      R.ok = true;
      if (op === 'ready') await link({ id: R.id, st: 'updated', keep: true, err: '' });   // (einvhub899) نفس المستند ⇒ الربط زي ما هو (بيمسح آخر خطأ بس، وما بيضيفش مسودة البوابة اليدوية)
      else await link({ id: R.id, iid: R.iid, key: R.key, hash: R.hash, st: op === 'create' ? 'draft' : op === 'update' ? 'updated' : 'deleted', err: '', ...(op !== 'delete' && typeof it?.dt_man === 'boolean' ? { dt_man: it.dt_man } : {}) });   // (777)
    } else {
      const pe = portalErr(r); R.err = 'portal'; R.st = r.st; R.msg = pe.msg; if (pe.det) R.det = pe.det;
      if (R.id) await link({ id: R.id, ...(op === 'ready' ? {} : { iid: R.iid, key: R.key, hash: R.hash }), st: op === 'delete' ? 'deleted' : 'updated', keep: true, err: ('st ' + r.st + ' ' + pe.msg).slice(0, 300) });   // الحالة القديمة بتفضل (keep) والخطأ في last_err
    }
  }
  if (c) { if (S.changed) { if (S.s) map[c.rin] = S.s; else delete map[c.rin]; await putMap(ctx, cred, map); } if (S.failed?.co) await ctx.rpc('einv_mark', { p: { co_st: { [c.rin]: { st: 'مشكلة في الشركة', ok: false, err: S.failed.why || '' } } } }); else if (S.failed) await markFail(ctx, S.failed, who); }
  else await finishLogin(ctx, S, who);
  await ctx.rpc('einv_audit_add', { p_who: who, p_act: 'draft_' + op, p_info: { co, env, n: out.length, ok: out.filter((x) => x.ok).length, rows: out.slice(0, DRAFTW_BATCH).map((x) => ({ id: x.id || '', iid: x.iid || '', key: x.key || '', ok: x.ok, ...(x.err ? { err: x.err, msg: String(x.msg || '').slice(0, 160) } : {}) })) } });
  if (S.failed && !S.failed.co && !out.some((x) => x.ok)) return { status: 409, json: { ok: false, err: S.failed.stop || S.failed.err || 'login', msg: S.failed.stop ? STOP_MSG[S.failed.stop] : undefined, res: out } };
  return { status: 200, json: { ok: out.some((x) => x.ok), res: out, calls: S.calls } };
}

// ══════════ (684 · einvsign899) المرحلة 2: التوقيع (بقرار المالك 17/12 «موافق على المرحلة 2») — والمرحلة 3: الإرسال مبني بس **مقفول** (p2.einv_submit افتراضي false) ══════════
//  المسار: الواجهة ⇒ sign_prepare (المستند النهائي من المسودة على البوابة أو من الباني + تنضيف + النص المعياري + البصمة + mac) ⇒ برنامج التوقيع المحلي
//  «Smart Manager Signer» على 127.0.0.1 (توكن Egypt Trust بـ PKCS#11 — الـPIN جوه البرنامج بس) ⇒ CAdES-BES base64 ⇒ sign_check (اختبار: تحقق كامل من غير إرسال)
//  أو submit (لما الإرسال يتفتح): نفس التحقق ⇒ POST documentsubmissions ⇒ قبول/رفض لكل مستند ⇒ حذف المسودة المقبولة (زي InvoPort) ⇒ einv_submit_rec + einv_audit.
//  النص المعياري (ETA «Document serialization approach»): اسم كل خاصية بحروف كبيرة بين علامتين ⇒ قيمتها بين علامتين (الأرقام بنصها زي ما هي في الـJSON)،
//   الكائن = خواصه بالترتيب، المصفوفة = اسم الخاصية قبل كل عنصر. مطابق لمثال ETA الرسمي (tools/einvsign899/eta_example.json) ولمصدرين مفتوحين:
//   ETA SDK C# (Newtonsoft: JsonConvert.ToString للنصوص) و github.com/mostafaism1/eta-einvoice-signer (Java/Gson: النص من غير escape).
//   الاتنين بيختلفوا في النصوص اللي فيها " أو \ أو حروف تحكم ⇒ sanitize بيشيلها من المستند **قبل** التوقيع والإرسال (فالنتيجة واحدة في الاتنين)،
//   وcanonSafe بيرفض أي حاجة الاتنين مختلفين فيها (true/false، أرقام بأس، مصفوفة جوه مصفوفة، رقم جوه مصفوفة، أسماء مش ASCII).
type JN = { t: 'o'; kv: [string, JN][] } | { t: 'a'; v: JN[] } | { t: 's'; v: string } | { t: 'n'; v: string } | { t: 'b'; v: boolean } | { t: 'z' };
export function jsonTree(s: string): JN {
  let i = 0;
  const ws = () => { while (i < s.length && (s[i] === ' ' || s[i] === '\t' || s[i] === '\n' || s[i] === '\r')) i++; };
  const fail = (m: string): never => { throw new Error('json: ' + m + ' @' + i); };
  const str = (): string => {
    if (s[i] !== '"') fail('string'); i++; let o = '';
    for (;;) {
      if (i >= s.length) fail('eof');
      const c = s[i++];
      if (c === '"') return o;
      if (c !== '\\') { o += c; continue; }
      const e = s[i++];
      if (e === 'u') { const h = s.slice(i, i + 4); if (!/^[0-9a-fA-F]{4}$/.test(h)) fail('\\u'); o += String.fromCharCode(parseInt(h, 16)); i += 4; }
      else { const m: Record<string, string> = { '"': '"', '\\': '\\', '/': '/', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t' }; if (!(e in m)) fail('escape'); o += m[e]; }
    }
  };
  const val = (): JN => {
    ws(); const c = s[i];
    if (c === '{') { i++; const kv: [string, JN][] = []; ws(); if (s[i] === '}') { i++; return { t: 'o', kv }; }
      for (;;) { ws(); const k = str(); ws(); if (s[i++] !== ':') fail(':'); kv.push([k, val()]); ws(); const d = s[i++]; if (d === '}') return { t: 'o', kv }; if (d !== ',') fail(','); } }
    if (c === '[') { i++; const v: JN[] = []; ws(); if (s[i] === ']') { i++; return { t: 'a', v }; }
      for (;;) { v.push(val()); ws(); const d = s[i++]; if (d === ']') return { t: 'a', v }; if (d !== ',') fail(','); } }
    if (c === '"') return { t: 's', v: str() };
    if (s.startsWith('true', i)) { i += 4; return { t: 'b', v: true }; }
    if (s.startsWith('false', i)) { i += 5; return { t: 'b', v: false }; }
    if (s.startsWith('null', i)) { i += 4; return { t: 'z' }; }
    const m = /-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?/y; m.lastIndex = i; const r = m.exec(s); if (!r || !r[0]) fail('value'); i += r![0].length; return { t: 'n', v: r![0] };
  };
  const out = val(); ws(); if (i !== s.length) fail('trailing'); return out;
}
// escape زي Newtonsoft JsonConvert.ToString (الافتراضي): \" \\ \b \f \n \r \t · باقي حروف التحكم \u00xx (hex صغير) · U+0085/U+2028/U+2029
export function canonEsc(s: string): string {
  let o = '';
  for (const ch of s) {
    const c = ch.codePointAt(0)!;
    if (ch === '"') o += '\\"'; else if (ch === '\\') o += '\\\\'; else if (ch === '\n') o += '\\n'; else if (ch === '\r') o += '\\r'; else if (ch === '\t') o += '\\t'; else if (ch === '\f') o += '\\f'; else if (ch === '\b') o += '\\b';
    else if (c < 0x20 || c === 0x85 || c === 0x2028 || c === 0x2029) o += '\\u' + c.toString(16).padStart(4, '0');
    else o += ch;
  }
  return o;
}
const canonV = (n: JN, k: string): string => {
  if (n.t === 'o') return n.kv.map(([kk, v]) => '"' + kk.toUpperCase() + '"' + canonV(v, kk)).join('');
  if (n.t === 'a') return n.v.map((x) => '"' + k.toUpperCase() + '"' + (x.t === 'o' || x.t === 's' ? canonV(x, k) : '')).join('');   // عنصر رقم/مصفوفة جوه مصفوفة ⇒ زي C# (فاضي) — canonSafe بيرفضه أصلاً
  if (n.t === 's') return '"' + canonEsc(n.v) + '"';
  if (n.t === 'n') return '"' + n.v + '"';
  if (n.t === 'b') return '"' + (n.v ? 'True' : 'False') + '"';   // زي C# — canonSafe بيرفضه
  return '';   // null ⇒ الاسم بس (C# و Java الاتنين)
};
export function canonText(json: string): string { const t = jsonTree(json); if (t.t !== 'o') throw new Error('json: root'); return canonV(t, ''); }
export const canonOf = (doc: any): string => canonText(JSON.stringify(doc));
// '' = آمن (C# و Java بيدّوا نفس النتيجة) — غير كده السبب
export function canonSafe(doc: any, path = ''): string {
  if (doc === null || doc === undefined) return '';
  if (typeof doc === 'boolean') return 'bool ' + path;
  if (typeof doc === 'number') return isFinite(doc) && /^-?\d+(\.\d+)?$/.test(JSON.stringify(doc)) ? '' : 'num ' + path;
  if (typeof doc === 'string') return /["\\\u0000-\u001f\u0085\u2028\u2029]/.test(doc) ? 'str ' + path : '';
  if (Array.isArray(doc)) { for (let i = 0; i < doc.length; i++) { const x = doc[i]; if (x === null || Array.isArray(x) || (typeof x !== 'object' && typeof x !== 'string')) return 'arr ' + path + '[' + i + ']'; const r = canonSafe(x, path + '[' + i + ']'); if (r) return r; } return ''; }
  if (typeof doc === 'object') { for (const [k, v] of Object.entries(doc)) { if (!/^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(k)) return 'key ' + path + '.' + k.slice(0, 20); const r = canonSafe(v, path + '.' + k); if (r) return r; } return ''; }
  return 'type ' + path;
}
// تنضيف المستند قبل التوقيع والإرسال: من غير signatures · من غير null/undefined · " ⇒ ' و \ ⇒ / وحروف التحكم ⇒ مسافة · الأرقام زي ما هي
export function signClean(doc: any): any {
  const c = (v: any): any => {
    if (v === null || v === undefined) return undefined;
    if (typeof v === 'string') return v.replace(/"/g, "'").replace(/\\/g, '/').replace(/[\u0000-\u001f\u0085\u2028\u2029]/g, ' ');
    if (Array.isArray(v)) return v.map(c).filter((x) => x !== undefined);
    if (typeof v === 'object') { const o: any = {}; for (const [k, x] of Object.entries(v)) { const y = c(x); if (y !== undefined) o[k] = y; } return o; }
    return v;
  };
  const o = c(doc) || {}; delete o.signatures; return o;
}
const hex = (u: Uint8Array) => Array.from(u, (b) => b.toString(16).padStart(2, '0')).join('');
export async function sha256Hex(s: string | Uint8Array): Promise<string> { return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', typeof s === 'string' ? new TextEncoder().encode(s) : s))); }
const b64dec = (s: string) => { const b = atob(String(s).replace(/\s+/g, '')); const u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; };

// ── فحص توقيع CAdES-BES (CMS SignedData detached) من غير مكتبات: DER + WebCrypto ──
type Tlv = { tag: number; s: number; hl: number; e: number };
function tlv(b: Uint8Array, p: number): Tlv {
  if (p + 2 > b.length) throw new Error('der'); const tag = b[p]; if ((tag & 0x1f) === 0x1f) throw new Error('der tag');
  let q = p + 1, len = b[q++];
  if (len & 0x80) { const n = len & 0x7f; if (n < 1 || n > 4) throw new Error('der len'); len = 0; for (let i = 0; i < n; i++) len = len * 256 + b[q++]; }
  if (q + len > b.length) throw new Error('der short'); return { tag, s: p, hl: q - p, e: q + len };
}
const kids = (b: Uint8Array, t: Tlv) => { const o: Tlv[] = []; let p = t.s + t.hl; while (p < t.e) { const c = tlv(b, p); o.push(c); p = c.e; } return o; };
const vOf = (b: Uint8Array, t: Tlv) => b.subarray(t.s + t.hl, t.e), rawOf = (b: Uint8Array, t: Tlv) => b.subarray(t.s, t.e);
function oidOf(v: Uint8Array): string { const o: number[] = [Math.floor(v[0] / 40), v[0] % 40]; let x = 0; for (let i = 1; i < v.length; i++) { x = x * 128 + (v[i] & 0x7f); if (!(v[i] & 0x80)) { o.push(x); x = 0; } } return o.join('.'); }
const OID = { signedData: '1.2.840.113549.1.7.2', data: '1.2.840.113549.1.7.1', digestedData: '1.2.840.113549.1.7.5', sha256: '2.16.840.1.101.3.4.2.1', rsa: '1.2.840.113549.1.1.1', rsaSha256: '1.2.840.113549.1.1.11',
  ct: '1.2.840.113549.1.9.3', md: '1.2.840.113549.1.9.4', st: '1.2.840.113549.1.9.5', scv2: '1.2.840.113549.1.9.16.2.47', cn: '2.5.4.3', o: '2.5.4.10', ser: '2.5.4.5' };
const eqB = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);
function strOf(b: Uint8Array, t: Tlv): string {
  const v = vOf(b, t);
  if (t.tag === 0x1e) { let s = ''; for (let i = 0; i + 1 < v.length; i += 2) s += String.fromCharCode(v[i] * 256 + v[i + 1]); return s; }
  return new TextDecoder().decode(v);
}
function nameAttr(b: Uint8Array, name: Tlv, oid: string): string { for (const rdn of kids(b, name)) for (const atv of kids(b, rdn)) { const [o, v] = kids(b, atv); if (o && v && oidOf(vOf(b, o)) === oid) return strOf(b, v); } return ''; }
function timeOf(b: Uint8Array, t: Tlv): string {
  const s = new TextDecoder().decode(vOf(b, t)); const m = t.tag === 0x17 ? s.match(/^(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)?Z$/) : s.match(/^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)?/);
  if (!m) return ''; const y = t.tag === 0x17 ? (Number(m[1]) >= 50 ? 1900 : 2000) + Number(m[1]) : Number(m[1]);
  return `${y}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6] || '00'}Z`;
}
export function certInfo(b: Uint8Array) {
  const c = tlv(b, 0), [tbs] = kids(b, c), f = kids(b, tbs), o = f[0].tag === 0xa0 ? 1 : 0;
  const [serial, , issuer, validity, subject, spki] = f.slice(o, o + 6), [nb, na] = kids(b, validity);
  return { serial: hex(vOf(b, serial)).replace(/^00(?=[0-9a-f]{2})/, ''), serialRaw: vOf(b, serial), issuerRaw: rawOf(b, issuer), cn: nameAttr(b, subject, OID.cn), org: nameAttr(b, subject, OID.o), icn: nameAttr(b, issuer, OID.cn),
    nb: timeOf(b, nb), na: timeOf(b, na), spki: rawOf(b, spki), der: rawOf(b, c) };
}
export type CmsChk = { ok: boolean; why: string; cn?: string; org?: string; icn?: string; serial?: string; nb?: string; na?: string; ct?: string; ess?: string; at?: string };
// b64 = التوقيع · wantHex = sha256 للنص المعياري (messageDigest لازم يساويه) — كل الشروط بتاعة ETA (CAdES-BES): detached · SHA-256 · contentType + messageDigest + signingCertificateV2 موقّعين ·
//   شهادة الموقّع جوه التوقيع وبصمتها = certHash · من غير unsigned attrs · RSA PKCS#1 v1.5 صحيح على signedAttrs (DER SET)
export async function cmsCheck(b64: string, wantHex: string): Promise<CmsChk> {
  let b: Uint8Array; try { b = b64dec(b64); } catch { return { ok: false, why: 'b64' }; }
  try {
    const ci = tlv(b, 0); if (ci.e !== b.length) return { ok: false, why: 'trailing' };
    const [ctO, sdW] = kids(b, ci); if (!ctO || oidOf(vOf(b, ctO)) !== OID.signedData || !sdW || sdW.tag !== 0xa0) return { ok: false, why: 'not-signeddata' };
    const sd = kids(b, sdW)[0], F = kids(b, sd); let k = 1;
    const dAlgs = kids(b, F[k++]).map((a) => oidOf(vOf(b, kids(b, a)[0]))); if (!dAlgs.includes(OID.sha256)) return { ok: false, why: 'digest-alg' };
    const eci = kids(b, F[k++]), eType = oidOf(vOf(b, eci[0])); if (eci.length > 1) return { ok: false, why: 'not-detached' };
    let certs: Tlv[] = []; if (F[k] && F[k].tag === 0xa0) certs = kids(b, F[k++]); if (F[k] && F[k].tag === 0xa1) k++;
    const sis = kids(b, F[k]); if (sis.length !== 1) return { ok: false, why: 'signers ' + sis.length };
    const si = kids(b, sis[0]); let j = 1; const sid = si[j++], dAlg = oidOf(vOf(b, kids(b, si[j++])[0]));
    if (dAlg !== OID.sha256) return { ok: false, why: 'signer-digest' };
    if (!si[j] || si[j].tag !== 0xa0) return { ok: false, why: 'no-signed-attrs' };
    const saT = si[j++], sAlg = oidOf(vOf(b, kids(b, si[j++])[0])), sig = vOf(b, si[j++]);
    if (si[j]) return { ok: false, why: 'unsigned-attrs' };
    if (sAlg !== OID.rsa && sAlg !== OID.rsaSha256) return { ok: false, why: 'sig-alg ' + sAlg };
    const A: Record<string, Tlv> = {}; for (const a of kids(b, saT)) { const [o, set] = kids(b, a); const id = oidOf(vOf(b, o)); if (A[id]) return { ok: false, why: 'dup-attr' }; A[id] = kids(b, set)[0]; }
    if (!A[OID.ct] || !A[OID.md] || !A[OID.scv2]) return { ok: false, why: 'attrs ' + Object.keys(A).join(',') };
    if (oidOf(vOf(b, A[OID.ct])) !== eType) return { ok: false, why: 'content-type' };
    if (hex(vOf(b, A[OID.md])) !== String(wantHex || '').toLowerCase()) return { ok: false, why: 'digest' };
    // الشهادة: issuerAndSerialNumber
    const sk = kids(b, sid); if (sid.tag !== 0x30 || sk.length !== 2) return { ok: false, why: 'sid' };
    const ser = vOf(b, sk[1]), isr = rawOf(b, sk[0]); let C: ReturnType<typeof certInfo> | null = null;
    for (const c of certs) { if (c.tag !== 0x30) continue; const x = certInfo(rawOf(b, c)); if (eqB(x.serialRaw, ser) && eqB(x.issuerRaw, isr)) { C = x; break; } }
    if (!C) return { ok: false, why: 'no-cert' };
    // signingCertificateV2: SEQ { SEQ OF ESSCertIDv2 { [hashAlgorithm] , certHash OCTET, ... } }
    const ids = kids(b, kids(b, A[OID.scv2])[0]), id0 = kids(b, ids[0]); let ess = 'sha256', hT = id0[0];
    if (hT.tag === 0x30) { ess = oidOf(vOf(b, kids(b, hT)[0])); hT = id0[1]; }
    if (hex(vOf(b, hT)) !== await sha256Hex(C.der)) return { ok: false, why: 'cert-hash' };
    const tbs = rawOf(b, saT).slice(); tbs[0] = 0x31;
    const key = await crypto.subtle.importKey('spki', C.spki, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
    if (!await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, sig, tbs)) return { ok: false, why: 'signature' };
    return { ok: true, why: '', cn: C.cn, org: C.org, icn: C.icn, serial: C.serial, nb: C.nb, na: C.na, ct: eType, ess, at: A[OID.st] ? timeOf(b, A[OID.st]) : '' };
  } catch (e) { return { ok: false, why: 'der ' + String((e as Error)?.message || e).slice(0, 40) }; }
}

export const SIGN_BATCH = 10, SIGN_TTL = 30 * 60000, SUBMIT_BATCH = 10;
export const SUBMIT_PATH_DEFAULT = '/api/v1/documentsubmissions/ui';   // زي متصفح البوابة بجلسة المستخدم (api-portal) — الرسمي /api/v1/documentsubmissions محتاج حساب ERP
export const SIGNERR_AR: Record<string, string> = {
  'b64': 'التوقيع مش Base64', 'not-signeddata': 'التوقيع مش CMS SignedData', 'not-detached': 'التوقيع فيه المحتوى (لازم detached)', 'digest-alg': 'خوارزمية الملخص مش SHA-256', 'signer-digest': 'خوارزمية الملخص مش SHA-256',
  'no-signed-attrs': 'مفيش signed attributes', 'unsigned-attrs': 'فيه unsigned attributes (ETA بيرفضها)', 'digest': 'الملخص في التوقيع مش مطابق للمستند (المستند اتغير بعد التحضير؟)', 'no-cert': 'شهادة الموقّع مش جوه التوقيع',
  'cert-hash': 'signingCertificateV2 مش مطابق للشهادة', 'signature': 'التوقيع نفسه مش سليم (المفتاح مش بتاع الشهادة)', 'content-type': 'contentType مش مطابق', 'mac': 'بيانات التحضير اتغيرت أو انتهت (حضّر تاني)', 'exp': 'التحضير انتهى (30 دقيقة) — حضّر تاني',
};
async function macOf(ctx: Ctx, s: string) { if (!ctx.mac) throw new Error('mac'); return ctx.mac('einvsign899|' + s); }
const docOfDraft = (z: any) => { let d = z && typeof z === 'object' ? (z.document ?? z.result?.document ?? null) : null; if (typeof d === 'string') { try { d = JSON.parse(d); } catch { d = null; } } return d && typeof d === 'object' && !Array.isArray(d) ? d : null; };
async function signSess(ctx: Ctx, co: string) {
  const cred = await ctx.rpc('einv_cred', { p_force: false });
  if (!cred?.ok) return { err: { status: 409, json: { ok: false, err: cred?.err || 'cred', lock: cred?.lock || '' } } };
  const E = ctx.E || ENVS[String(cred.env)]; if (!E) return { err: { status: 409, json: { ok: false, err: 'env' } } };
  const all = cosOf(cred), map = sessMapOf(cred), c = all.find((x) => x.rin === co) || null;
  if (all.length && !c) return { err: { status: 400, json: { ok: false, err: 'co' } } };
  if (!all.length && String(flowOf(cred).taxpayer_rin || '') && String(flowOf(cred).taxpayer_rin) !== co) return { err: { status: 400, json: { ok: false, err: 'co' } } };
  const S = c ? coSession(ctx, E, cred, c, map, all.length, ctx.now(), 0) : new Session(ctx, E, cred);
  if (!S.bff) return { err: { status: 409, json: { ok: false, err: 'bff' } } };
  return { cred, E, map, c, S, env: String(cred.env || '') };
}
async function signDone(ctx: Ctx, z: { cred: any; map: any; c: Co | null; S: Session }, who: string) {
  const { cred, map, c, S } = z;
  if (c) { if (S.changed) { if (S.s) map[c.rin] = S.s; else delete map[c.rin]; await putMap(ctx, cred, map); } if (S.failed?.co) await ctx.rpc('einv_mark', { p: { co_st: { [c.rin]: { st: 'مشكلة في الشركة', ok: false, err: S.failed.why || '' } } } }); else if (S.failed) await markFail(ctx, S.failed, who); }
  else await finishLogin(ctx, S, who);
}
const lineTot = (d: any) => num(d?.totalAmount) ?? 0;
// (692 · einv906) المسودات المحلية + الإرسال المتأخر — حدود تاريخ الإصدار على السيرفر (نفس قواعد _einv_late_chk في القاعدة):
//   مش في المستقبل (سماح 5 دقايق لفرق الساعة) · مش أقدم من days يوم (حد البوابة CF313 «وقت تاريخ الاصدار تجاوز الفتره المسموح بها» — من الإعداد einv_late، الافتراضي 7)
//   الإعداد من einv_late_srv (service_role) — لو 692 مش متطبّق أو مفتاح einv_latesub مقفول ⇒ المستقبل بس (زي الأول: البوابة هي اللي بترفض القديم).
export const ISSUE_FUTURE_MS = 5 * 60000, LATE_DAYS_MAX = 30;
export type LateReq = { rin: string; f: string; t: string };
export type LateCfg = { days: number | null; reqs?: LateReq[] };
// (707 · V911) طلبات الإرسال المتأخر الموافق عليها من البوابة (einv_late_req، المستخدم بيسجّل «اتوافق» + رقم الطلب) ⇒ reqs [{rin, f, t}] أيام بتوقيت القاهرة
//   مستند تاريخه أقدم من الحد بس يومه جوه طلب موافق عليه لنفس الشركة ⇒ مسموح (البوابة هي اللي بتتحقق من الطلب نفسه). من غير 707 ⇒ reqs فاضية = زي الأول بالظبط.
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
export function lateReqsOf(c: any): LateReq[] {
  const a: any[] = c && Array.isArray(c.reqs) ? c.reqs.slice(0, 500) : [];
  return a.filter((x) => x && /^\d{9}$/.test(String(x.rin)) && DAY_RE.test(String(x.f)) && DAY_RE.test(String(x.t)) && String(x.f) <= String(x.t)).map((x) => ({ rin: String(x.rin), f: String(x.f), t: String(x.t) }));
}
export async function lateCfgOf(ctx: Ctx): Promise<LateCfg> {
  try { const c = await ctx.rpc('einv_late_srv', {}); if (c && typeof c === 'object' && c.sw === true && Number(c.days) >= 1) return { days: Math.min(Number(c.days), LATE_DAYS_MAX), reqs: lateReqsOf(c) }; } catch { /* */ }
  return { days: null };
}
export function cairoDay(ms: number): string {
  try { return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms)); } catch { return new Date(ms + 2 * 3600e3).toISOString().slice(0, 10); }
}
export const ISSUE_AR: Record<string, string> = {
  addr: 'عنوان المستلم ناقص (المحافظة/المدينة/الشارع/رقم المبنى) — البوابة هتعتبر الفاتورة «غير صالحة». كمّل العنوان وجرّب تاني',
  future: 'تاريخ الإصدار في المستقبل — البوابة بترفضه (IssuedDateInFuture). صحّح التاريخ', late_max: 'تاريخ الإصدار أقدم من المسموح على البوابة', date: 'تاريخ الإصدار مش مفهوم',
  ldb: 'ملف القاعدة 692 (المسودات المحلية) لسه ما اتطبقش', loff: 'المسودات المحلية موقوفة من مفاتيح الإيقاف (einv_localdraft)', lgone: 'المسودة المحلية مش موجودة أو اتبعتت/اتمسحت — حدّث القائمة',
  dt_db: 'ما قدرناش نتأكد من تاريخ الإصدار (تلقائي ولا يدوي) من القاعدة — جرّب تاني بعد شوية',
  dt_day: 'اليوم اتغيّر بعد التوقيع وتاريخ الفاتورة تلقائي (يوم الإرسال) — ما اتبعتتش. اضغط «توقيع وإرسال» تاني',
  dt_old: 'الصفحة المفتوحة قديمة وتاريخ الإصدار فيها يوم سابق — حدّث الصفحة (Ctrl+Shift+R) واحفظ تاني',
};
export function issueCheck(doc: any, nowMs: number, cfg: LateCfg): string {
  const t = Date.parse(String(doc?.dateTimeIssued || '')); if (!isFinite(t)) return 'date';
  if (t > nowMs + ISSUE_FUTURE_MS) return 'future';
  if (cfg.days != null && t < nowMs - cfg.days * 86400000) {   // (943) بالساعة زي البوابة (30×24 ساعة من وقت الإصدار لوقت الاستلام) — كانت باليوم في 941
    const rin = String(doc?.issuer?.id || ''), d = cairoDay(t);   // (707) طلب إرسال متأخر موافق عليه للشركة ويغطي يوم الإصدار
    if (cfg.reqs && cfg.reqs.some((q) => q.rin === rin && q.f <= d && d <= q.t)) return '';
    return 'late_max';
  }
  return '';
}
// (943) فرد (P) وفاتورته 25,000 فأكتر وعنوانه ناقص ⇒ البوابة بتستلمها وبعدين تطلع «غير صالحة» (NI302) — نفس قاعدة _einv_addr_bad في القاعدة
export function addrBad(doc: any): boolean {
  const r = doc?.receiver || {}, a = r.address || {};
  return String(r.type || '') === 'P' && Number(doc?.totalAmount) >= 25000 && ['governate', 'regionCity', 'street', 'buildingNumber'].some((k) => !String(a[k] ?? '').trim());
}
// (777 · einvdate942) تاريخ الإصدار التلقائي = يوم الإرسال الفعلي (طلب المالك 24/12): المسودة اللي المستخدم ما حددش تاريخها بإيده بتاخد وقت دلوقتي
//   في sign_prepare **قبل** النص المعياري والبصمة والـmac — بعد التوقيع التاريخ عمره ما بيتغيّر (تغييره بيبطّل التوقيع): لو اليوم اتغيّر بين التجهيز والإرسال ⇒ dt_day «وقّع تاني».
//   einv_dt_srv (service_role): علامة «يدوي» لكل مسودة. 777 مش متطبّق (404) أو p2.einv_autodate مقفول ⇒ null = زي الأول بالظبط · أي خطأ تاني ⇒ 'err' ⇒ مفيش تجهيز (أحسن من تاريخ غلط).
export type DtRule = { lids: Record<string, any>; ids: Record<string, any> };
export async function dtRuleOf(ctx: Ctx, co: string, lids: string[] = [], ids: string[] = []): Promise<DtRule | null | 'err'> {
  let r: any = null; try { r = await ctx.rpc('einv_dt_srv', { p: { rin: co, lids, ids } }); } catch { return 'err'; }
  if (r && r.ok === true) return r.on === true ? { lids: r.lids || {}, ids: r.ids || {} } : null;
  return r?.code === 404 || /PGRST202|Could not find/.test(String(r?.err || '')) ? null : 'err';
}
export const isoMin = (ms: number) => new Date(Math.floor(ms / 60000) * 60000).toISOString().slice(0, 19) + 'Z';
// مسودة بوابة من غير علامة (قديمة أو معمولة على موقع البوابة): يوم الإصدار = يوم إنشائها عندنا أو يوم آخر حفظ لها ⇒ تلقائي · غير كده ⇒ حد حدد التاريخ ⇒ يدوي (نفس قاعدة الواجهة einvDa942Man_)
export function dtManOf(mark: any, issued: any, created: any, modified: any): boolean {
  if (typeof mark === 'boolean') return mark;
  const D = (v: any) => { const t = msOf(v); return isFinite(t) ? cairoDay(t) : ''; }, d = D(issued);
  return !(d && (d === D(created) || d === D(modified)));
}
const issueMsg = (k: string, cfg: LateCfg) => (ISSUE_AR[k] || k) + (k === 'late_max' && cfg.days != null ? ' (' + cfg.days + ' يوم من دلوقتي) — اختار تاريخ أحدث، أو قدّم «⏰ طلب إرسال متأخر» على البوابة وسجّل الموافقة عليه' : '');
// (707 · V911) الإشعار الدائن/المدين: فحص المرجع والسقف في القاعدة (einv_cd_srv — service_role) قبل التوقيع وقبل الإرسال.
//   docs [{k, doc}] ⇒ Map(k ⇒ {err, msg}) للممنوع بس. من غير 707 أو المفتاح p2.einv_cd مقفول أو أي خطأ ⇒ مفيش منع (زي الأول، البوابة هي اللي بتفحص).
export const CD_AR: Record<string, string> = {
  cd_ref_issuer: 'المستند الأصلي (المرجع) مش من نفس الشركة المُصدرة', cd_ref_bad: 'المستند الأصلي (المرجع) مش صالح على البوابة (ملغي/مرفوض/غير صالح)', cd_ref_type: 'نوع المرجع مش مسموح (الإشعار بيرجع لفاتورة I أو إشعار مدين D)',
  cd_rcv: 'المستلم في الإشعار مختلف عن مستلم المستند الأصلي', cd_cap: 'إجمالي الإشعارات الدائنة هيعدّي إجمالي المستند الأصلي', cd_noref: 'الإشعار المدين لازم له مرجع',
  cd_act: 'كود النشاط الضريبي في الإشعار مختلف عن المستند الأصلي (البوابة بتمنع تغييره)', cd_date: 'تاريخ الإشعار قبل تاريخ المستند الأصلي (البوابة بتشترط إن الأصلي يكون اتصدر قبله)',
  cd_ref_dn: 'الإشعار الدائن مرجعه إشعار مدين — البوابة بتشترط إن المراجع تكون فواتير صالحة؛ اعمله على الفاتورة الأصلية',
};
export async function cdGate(ctx: Ctx, co: string, list: { k: string; doc: any }[]): Promise<Map<string, { err: string; msg: string }>> {
  const out = new Map<string, { err: string; msg: string }>();
  const L = list.filter((x) => x.doc && /^[CD]$/.test(String(x.doc.documentType || '')));
  if (!L.length) return out;
  let r: any = null;
  try {
    r = await ctx.rpc('einv_cd_srv', { p: { rin: co, docs: L.map((x) => ({ k: x.k, iid: String(x.doc.internalID || ''), type: String(x.doc.documentType), refs: Array.isArray(x.doc.references) ? x.doc.references.slice(0, 10).map(String) : [],
      net: num(x.doc.netAmount) ?? 0, total: num(x.doc.totalAmount) ?? 0, rt: String(x.doc.receiver?.type || ''), rid: String(x.doc.receiver?.id || ''), at: String(x.doc.dateTimeIssued || ''), act: String(x.doc.taxpayerActivityCode || '') })) } });
  } catch { return out; }
  if (!r || r.ok !== true || r.off || !Array.isArray(r.res)) return out;
  for (const y of r.res) if (y && y.err && typeof y.k === 'string') out.set(y.k, { err: String(y.err).slice(0, 40), msg: (CD_AR[String(y.err)] || String(y.err)) + (y.msg ? ' — ' + String(y.msg).slice(0, 200) : '') });
  return out;
}
const LID_RE = /^[0-9]{1,18}$/, DK_RE = /^[0-9A-Za-z_-]{1,40}:[0-9]{1,6}$/;
const macStr = (co: string, key: string, fp: string, sha: string, exp: number, draftId: string, lid: string, dk: string) => [co, key, fp, sha, exp, draftId].join('|') + (lid ? '|L' + lid + '|' + dk : '');   // من غير lid = نفس نص 684 بالظبط
// sign_prepare {co, items:[{key, draftId} | {key, lid} | {key, doc}], cmp?:boolean} ⇒ {res:[{key, ok, iid, draftId, lid, dk, doc, canonical, sha256, fp, mac, exp, total, rcv, cmp}]}
//   (692) lid = مسودة محلية (einv_ldraft): المستند من القاعدة + dk «pkg:g» جوه الـmac · getsignabledata بيقارن نصّنا بنص البوابة زي المسودات بالظبط
export async function runSignPrepare(ctx: Ctx, who: string, body: any): Promise<{ status: number; json: any }> {
  const co = String(body?.co || ''); if (!/^\d{9}$/.test(co)) return { status: 400, json: { ok: false, err: 'co' } };
  const items: any[] = Array.isArray(body?.items) ? body.items : []; if (!items.length) return { status: 400, json: { ok: false, err: 'empty' } };
  if (items.length > SIGN_BATCH) return { status: 400, json: { ok: false, err: 'batch', max: SIGN_BATCH } };
  if (!ctx.mac) return { status: 500, json: { ok: false, err: 'mac' } };
  const needPortal = items.some((it) => it && it.draftId) || body?.cmp !== false;
  // (692) {key, lid} ⇒ المستند المخزّن عندنا (einv_ldraft_docs — service_role) هو اللي بيتوقّع، مش اللي جاي من المتصفح
  const lids = items.map((it) => String(it?.lid ?? '')).filter((x) => LID_RE.test(x));
  let LD: Map<string, any> | null = null, ldErr = '';
  if (lids.length) {
    const r = await ctx.rpc('einv_ldraft_docs', { p: { rin: co, ids: lids } });
    if (r?.ok && Array.isArray(r.rows)) LD = new Map(r.rows.map((x: any) => [String(x.id), x]));
    else ldErr = r?.err === 'off' ? 'loff' : (r?.code === 404 || /PGRST202|Could not find/.test(String(r?.err || ''))) ? 'ldb' : 'ldb';
  }
  const LC = await lateCfgOf(ctx);
  const DT = await dtRuleOf(ctx, co, lids, items.map((it) => String(it?.draftId || '')).filter((x) => DRAFT_ID_RE.test(x)));   // (777)
  if (DT === 'err') return { status: 503, json: { ok: false, err: 'dt_db', msg: ISSUE_AR.dt_db } };
  let z: any = null;
  if (needPortal) { const r = await signSess(ctx, co); if ('err' in r) return r.err as any; z = r; }
  const out: any[] = [];
  for (const it of items) {
    const R: any = { key: String(it?.key || '').slice(0, 60), ok: false }; out.push(R);
    let doc: any = null, man = true;   // (777) man = التاريخ يدوي ⇒ زي ما هو
    if (it?.lid != null && it?.lid !== '') {   // (692) مسودة محلية
      const lid = String(it.lid); if (!LID_RE.test(lid)) { R.err = 'id'; continue; } R.lid = lid;
      if (!LD) { R.err = ldErr || 'ldb'; R.msg = ISSUE_AR[R.err]; continue; }
      const x = LD.get(lid); if (!x || !x.doc || typeof x.doc !== 'object') { R.err = 'lgone'; R.msg = ISSUE_AR.lgone; continue; }
      doc = x.doc; R.dk = DK_RE.test(String(x.dk || '')) ? String(x.dk) : '';
      if (String(doc.internalID || '') !== String(x.iid || '')) { R.err = 'doc'; R.msg = 'internalID'; continue; }
      man = !DT || DT.lids[lid] !== false;
    } else if (it?.draftId) {
      const id = String(it.draftId); if (!DRAFT_ID_RE.test(id)) { R.err = 'id'; continue; } R.draftId = id;
      if (z.S.failed) { R.err = z.S.failed.co ? 'co' : z.S.failed.stop || z.S.failed.err || 'login'; continue; }
      const r = await z.S.get('/api/v1/documents/drafts/' + id);
      if (r.st === -2) { R.err = z.S.failed?.co ? 'co' : z.S.failed?.stop || z.S.failed?.err || 'login'; continue; }
      if (r.st !== 200) { R.err = 'portal'; R.st = r.st; R.msg = portalErr(r).msg; continue; }
      doc = docOfDraft(r.j?.result && typeof r.j.result === 'object' && !Array.isArray(r.j.result) && !r.j.document ? r.j.result : r.j);
      if (!doc) { R.err = 'shape'; R.msg = keysOf(r.j); continue; }
      man = !DT || dtManOf(DT.ids[id]?.m, doc.dateTimeIssued, DT.ids[id]?.c, normDraft(r.j?.result && typeof r.j.result === 'object' && !Array.isArray(r.j.result) && !r.j.document ? { id, ...r.j.result } : { id, ...r.j })?.lm);
    } else { doc = it?.doc; man = !DT || it?.dt_man === true; }
    if (!man && doc && typeof doc === 'object' && !Array.isArray(doc)) { doc = { ...doc, dateTimeIssued: isoMin(ctx.now()) }; R.dta = true; }   // (777) قبل أي فحص أو نص موقّع
    const bad = draftDocCheck(doc && typeof doc === 'object' && !Array.isArray(doc.signatures) ? { ...doc, signatures: [] } : doc, co);
    if (bad) { R.err = 'doc'; R.msg = bad; continue; }
    const ic = issueCheck(doc, ctx.now(), LC); if (ic) { R.err = ic; R.msg = issueMsg(ic, LC); continue; }   // (692)
    if (addrBad(doc)) { R.err = 'addr'; R.msg = ISSUE_AR.addr; continue; }   // (943) قبل التوقيع
    const clean = signClean(doc), uns = canonSafe(clean); if (uns) { R.err = 'canon'; R.msg = uns; continue; }
    const canonical = canonOf(clean), sha = await sha256Hex(canonical), fp = await sha256Hex(JSON.stringify(clean)), exp = ctx.now() + SIGN_TTL;
    Object.assign(R, { iid: String(clean.internalID), doc: clean, canonical, sha256: sha, fp, exp, total: lineTot(clean), rcv: String(clean.receiver?.name || '').slice(0, 80), cmp: 'skip' });
  }
  { const CG = await cdGate(ctx, co, out.filter((x) => x.doc).map((x) => ({ k: x.key, doc: x.doc })));   // (707) الإشعار الدائن/المدين: المرجع والسقف قبل التوقيع
    for (const x of out) { const g = x.doc && CG.get(x.key); if (g) { for (const k of ['doc', 'canonical', 'sha256', 'fp', 'exp', 'total', 'rcv', 'cmp']) delete x[k]; x.err = g.err; x.msg = g.msg; } } }
  // مقارنة بنص البوابة (getsignabledata — PUT بيحسب ومش بيحفظ): لو مختلف ⇒ نوقّع نص البوابة (هو اللي هيتحقق بيه) ونسجّل الاختلاف (طول + أول موضع، من غير محتوى)
  const P = out.filter((x) => x.doc);
  if (P.length && body?.cmp !== false && z && !z.S.failed && z.S.calls < MAX_CALLS - 1) {
    const r = await z.S.write('PUT', '/api/v1/pipeline/validations/documents/pipeline/processors/getsignabledata', { documents: P.map((x) => JSON.stringify(x.doc)), signatureTypeCode: 'I' }, 'sign');
    const ds = r.st >= 200 && r.st < 300 && r.j && typeof r.j === 'object' ? (Array.isArray(r.j.documents) ? r.j.documents : Array.isArray(r.j.result?.documents) ? r.j.result.documents : null) : null;
    if (!ds || ds.length !== P.length) P.forEach((x) => { x.cmp = 'na'; x.cmpSt = r.st; });
    else for (let i = 0; i < P.length; i++) {
      const sd = typeof ds[i] === 'string' ? ds[i] : String(ds[i]?.signableData ?? ds[i]?.SignableData ?? '');
      if (!sd) { P[i].cmp = 'na'; continue; }
      if (sd === P[i].canonical) { P[i].cmp = 'same'; continue; }
      let k = 0; while (k < sd.length && sd[k] === P[i].canonical[k]) k++;
      P[i].cmp = 'diff'; P[i].diff = { at: k, ours: P[i].canonical.length, portal: sd.length }; P[i].canonical = sd; P[i].sha256 = await sha256Hex(sd);
      console.log('einv sign_prepare: canonical differs from portal', JSON.stringify(P[i].diff));
    }
  }
  for (const x of P) { x.mac = await macOf(ctx, macStr(co, x.key, x.fp, x.sha256, x.exp, x.draftId || '', x.lid || '', x.dk || '')); x.ok = true; }
  if (z) await signDone(ctx, z, who);
  await ctx.rpc('einv_audit_add', { p_who: who, p_act: 'sign_prepare', p_info: { co, n: out.length, ok: P.length, rows: out.map((x) => ({ key: x.key, iid: x.iid || '', draftId: x.draftId || '', ...(x.lid ? { lid: x.lid } : {}), ok: x.ok, ...(x.err ? { err: x.err, msg: String(x.msg || '').slice(0, 80) } : { cmp: x.cmp, sha: String(x.sha256).slice(0, 16) }) })) } });
  if (z?.S.failed && !z.S.failed.co && !P.length) return { status: 409, json: { ok: false, err: z.S.failed.stop || z.S.failed.err || 'login', msg: z.S.failed.stop ? STOP_MSG[z.S.failed.stop] : undefined, res: out } };
  return { status: 200, json: { ok: P.length > 0, res: out } };
}
// تحقق عنصر جاهز للإرسال/الاختبار: mac + البصمة + الصلاحية الزمنية + نفس المستند نظيف + CMS على الملخص
export async function signVerify(ctx: Ctx, co: string, it: any): Promise<{ ok: boolean; why: string; doc?: any; chk?: CmsChk; sha?: string; lid?: string; dk?: string }> {
  const doc = it?.doc, exp = Number(it?.exp || 0), key = String(it?.key || '').slice(0, 60), sha = String(it?.sha256 || '').toLowerCase(), draftId = String(it?.draftId || '');
  const lid = String(it?.lid ?? ''), dk = String(it?.dk ?? '');   // (692) مسودة محلية + مفتاح الملف — جوه الـmac
  if ((lid && !LID_RE.test(lid)) || (dk && (!lid || !DK_RE.test(dk)))) return { ok: false, why: 'input' };
  if (!doc || typeof doc !== 'object' || Array.isArray(doc) || !it?.sig || !it?.mac || !/^[0-9a-f]{64}$/.test(sha)) return { ok: false, why: 'input' };
  if (!(exp > ctx.now())) return { ok: false, why: 'exp' };
  const clean = signClean(doc), fp = await sha256Hex(JSON.stringify(clean));
  if (JSON.stringify(clean) !== JSON.stringify(doc)) return { ok: false, why: 'mac' };
  if (await macOf(ctx, macStr(co, key, fp, sha, exp, draftId, lid, dk)) !== String(it.mac)) return { ok: false, why: 'mac' };
  const bad = draftDocCheck({ ...clean, signatures: [] }, co); if (bad) return { ok: false, why: 'doc ' + bad };
  const chk = await cmsCheck(String(it.sig), sha); if (!chk.ok) return { ok: false, why: chk.why, chk };
  return { ok: true, why: '', doc: clean, chk, sha, lid, dk };
}
const certOut = (c?: CmsChk) => (c && c.ok ? { cn: c.cn, org: c.org, icn: c.icn, serial: c.serial, na: c.na, nb: c.nb, ess: c.ess } : undefined);
// sign_check {co, items:[{key, doc, sha256, fp, exp, mac, draftId, sig}]} — «اختبار التوقيع»: نفس تحقق الإرسال بالظبط ومن غير أي نداء للبوابة
export async function runSignCheck(ctx: Ctx, who: string, body: any): Promise<{ status: number; json: any }> {
  const co = String(body?.co || ''); if (!/^\d{9}$/.test(co)) return { status: 400, json: { ok: false, err: 'co' } };
  const items: any[] = Array.isArray(body?.items) ? body.items : []; if (!items.length) return { status: 400, json: { ok: false, err: 'empty' } };
  if (items.length > SIGN_BATCH) return { status: 400, json: { ok: false, err: 'batch', max: SIGN_BATCH } };
  if (!ctx.mac) return { status: 500, json: { ok: false, err: 'mac' } };
  const out: any[] = [];
  for (const it of items) { const v = await signVerify(ctx, co, it); out.push({ key: String(it?.key || '').slice(0, 60), iid: String(it?.doc?.internalID || '').slice(0, 60), ok: v.ok, ...(v.ok ? { cert: certOut(v.chk), at: v.chk?.at } : { err: v.why, msg: SIGNERR_AR[v.why.split(' ')[0]] || v.why }) }); }
  const c0 = out.find((x) => x.cert)?.cert;
  await ctx.rpc('einv_audit_add', { p_who: who, p_act: 'sign_test', p_info: { co, n: out.length, ok: out.filter((x) => x.ok).length, cert: c0 ? { cn: c0.cn, serial: c0.serial, na: c0.na } : null, errs: out.filter((x) => !x.ok).map((x) => x.err).slice(0, 10) } });
  return { status: 200, json: { ok: out.every((x) => x.ok), res: out } };
}
// submit {co, confirm:'submit:<co>:<n>', items:[…نفس sign_check…]} — المرحلة 3: **مقفول** لحد ما المالك يفتح p2.einv_submit (index.ts بيتحقق من einv_submit_ok قبل ما ينده هنا)
//  دفعة ≤ 10 · كل عنصر لازم يعدّي signVerify · حجز في القاعدة (einv_submit_begin: الحد اليومي) قبل أي POST · POST واحد للدفعة كلها · مفيش إعادة محاولة تلقائية
//  (رد مش مفهوم / شبكة ⇒ 'unknown' — «راجع المزامنة قبل ما تبعت تاني» علشان ما يتكررش) · المقبول ⇒ حذف المسودة بتاعته · einv_submit_rec + einv_audit
export async function runSubmit(ctx: Ctx, who: string, body: any, opt: { path?: string } = {}): Promise<{ status: number; json: any }> {
  const co = String(body?.co || ''); if (!/^\d{9}$/.test(co)) return { status: 400, json: { ok: false, err: 'co' } };
  const items: any[] = Array.isArray(body?.items) ? body.items : []; if (!items.length) return { status: 400, json: { ok: false, err: 'empty' } };
  if (items.length > SUBMIT_BATCH) return { status: 400, json: { ok: false, err: 'batch', max: SUBMIT_BATCH } };
  if (String(body?.confirm || '') !== 'submit:' + co + ':' + items.length) return { status: 400, json: { ok: false, err: 'confirm' } };
  if (!ctx.mac) return { status: 500, json: { ok: false, err: 'mac' } };
  const path = opt.path && SUBMIT_OK.test(opt.path) ? opt.path : SUBMIT_PATH_DEFAULT;
  const out: any[] = [], good: any[] = [], seen = new Set<string>(), LC = await lateCfgOf(ctx);
  for (const it of items) {
    const v = await signVerify(ctx, co, it), R: any = { key: String(it?.key || '').slice(0, 60), iid: String(it?.doc?.internalID || '').slice(0, 60), draftId: DRAFT_ID_RE.test(String(it?.draftId || '')) ? String(it.draftId) : '', ok: false, st: 'invalid' };
    out.push(R);
    if (!v.ok) { R.err = v.why; R.msg = SIGNERR_AR[v.why.split(' ')[0]] || v.why; continue; }
    if (v.lid) { R.lid = v.lid; R.dk = v.dk || ''; R.draftId = ''; }   // (692) المحلية: مفيش مسودة بوابة تتمسح
    { const ic = issueCheck(v.doc, ctx.now(), LC); if (ic) { R.err = ic; R.msg = issueMsg(ic, LC); continue; } }   // (692) نفس الحدود وقت الإرسال
    // (777) التوقيع قبل نص الليل والإرسال بعده: المستند التلقائي وقته = لحظة التجهيز (exp − SIGN_TTL، وهي جوه الـmac) ⇒ ما بنغيّرش التاريخ بعد التوقيع، بنطلب توقيع جديد
    { const t = msOf(v.doc.dateTimeIssued); if (cairoDay(t) < cairoDay(ctx.now()) && Math.abs(Number(it.exp) - SIGN_TTL - t) < 5 * 60000 && (await dtRuleOf(ctx, co)) !== null) { R.err = 'dt_day'; R.msg = ISSUE_AR.dt_day; continue; } }
    if (seen.has(R.iid)) { R.err = 'dup'; R.msg = 'نفس الرقم الداخلي مكرر في الدفعة'; continue; } seen.add(R.iid);
    good.push({ R, doc: { ...v.doc, signatures: [{ signatureType: 'I', value: String(it.sig) }] }, cert: v.chk });
  }
  { const CG = await cdGate(ctx, co, good.map((g) => ({ k: g.R.key, doc: g.doc })));   // (707) نفس فحص الإشعار الدائن/المدين وقت الإرسال (ممكن إشعار تاني اتبعت في النص)
    if (CG.size) for (let i = good.length - 1; i >= 0; i--) { const g = CG.get(good[i].R.key); if (g) { Object.assign(good[i].R, { err: g.err, msg: g.msg }); good.splice(i, 1); } } }
  if (!good.length) return { status: 200, json: { ok: false, res: out } };
  const z = await signSess(ctx, co); if ('err' in z) return z.err as any;
  const env = z.env;
  const bg = await ctx.rpc('einv_submit_begin', { p: { rin: co, env, by: who, rows: good.map((g) => ({ key: g.R.dk || g.R.key, iid: g.R.iid, draft: g.R.draftId })) } });   // (692) المحلية ⇒ doc_key «pkg:g» (الاعتماد التلقائي 688)
  if (!bg?.ok) {   // (684) dup = الرقم الداخلي عليه محاولة حية/مقبولة/مش معروفة ⇒ ما يتبعتش تاني (الفهرس الفريد einv_submission_live)
    await signDone(ctx, z, who);
    const msg = bg?.err === 'dup' ? 'الرقم الداخلي «' + String(bg?.iid || '').slice(0, 60) + '» اتبعت قبل كده أو بيتبعت دلوقتي (أو نتيجته مش معروفة) — راجع حالته على البوابة قبل أي إرسال تاني' : bg?.err === 'cap' ? 'وصلت للحد اليومي للإرسال' : undefined;
    if (bg?.err === 'dup') for (const g of good) if (g.R.iid === String(bg?.iid || '')) Object.assign(g.R, { err: 'dup', msg });
    return { status: 409, json: { ok: false, err: bg?.err || 'begin', iid: bg?.iid, msg, cap: bg?.cap, left: bg?.left, res: out } };
  }
  const ids: any[] = Array.isArray(bg.ids) ? bg.ids : []; good.forEach((g, i) => { g.R.rid = ids[i]; g.R.st = 'pending'; });
  { const L = good.filter((g) => g.R.lid); if (L.length) { try { await ctx.rpc('einv_dt_stamp', { p: { rin: co, rows: L.map((g) => ({ lid: g.R.lid, at: String(g.doc.dateTimeIssued) })) } }); } catch { /* السجل بس — مش بيوقف الإرسال */ } } }   // (777) التاريخ الموقّع فعلاً على المسودة المحلية (السجل والتنبيهات)
  const payload = path.endsWith('/ui') ? { submission: { documents: good.map((g) => g.doc) } } : { documents: good.map((g) => g.doc) };
  const r = await z.S.write('POST', path, payload, 'submit');
  let sub = '';
  if (r.st >= 200 && r.st < 300 && r.j && typeof r.j === 'object') {
    const j = r.j.result && typeof r.j.result === 'object' && !Array.isArray(r.j.result) ? { ...r.j, ...r.j.result } : r.j;
    sub = String(j.submissionId ?? j.submissionUUID ?? j.submissionUuid ?? j.submissionID ?? '').slice(0, 64);
    const acc: any[] = Array.isArray(j.acceptedDocuments) ? j.acceptedDocuments : [], rej: any[] = Array.isArray(j.rejectedDocuments) ? j.rejectedDocuments : [];
    const iidOf = (x: any) => String(x?.internalId ?? x?.internalID ?? x?.InternalId ?? '');
    for (const g of good) {
      const a = acc.find((x) => iidOf(x) === g.R.iid), b = rej.find((x) => iidOf(x) === g.R.iid);
      if (a) { Object.assign(g.R, { ok: true, st: 'accepted', uuid: String(a.uuid ?? a.UUID ?? '').slice(0, 64), longId: String(a.longId ?? '').slice(0, 120), hashKey: String(a.hashKey ?? '').slice(0, 120) }); }
      else if (b) { const pe = portalErr({ st: 400, loc: '', ct: '', text: '', j: { error: b.error ?? b } }); Object.assign(g.R, { st: 'rejected', err: 'rejected', msg: pe.msg, why: (pe.det || []).map((x) => (x.code ? x.code + ': ' : '') + x.msg).join(' | ').slice(0, 280), ...(pe.det ? { det: pe.det } : {}) }); }
      else Object.assign(g.R, { st: 'unknown', err: 'unknown', msg: 'المستند مش في رد البوابة — راجع المزامنة قبل ما تبعته تاني' });
    }
  } else if (r.st >= 400 && r.st < 500 && r.st !== 408 && r.st !== 429) {
    const pe = portalErr(r); for (const g of good) Object.assign(g.R, { st: 'rejected', err: 'portal', http: r.st, msg: pe.msg, ...(pe.det ? { det: pe.det } : {}) });
  } else for (const g of good) Object.assign(g.R, { st: 'unknown', err: r.st === -2 ? 'login' : 'unknown', http: r.st, msg: r.st === -2 ? 'الدخول للبوابة فشل — ما اتبعتش' : 'الرد مش واضح (' + r.st + ') — راجع المزامنة قبل ما تبعت تاني' });
  if (r.st === -2) for (const g of good) g.R.st = 'failed';   // ما وصلش البوابة أصلاً
  // حذف المسودة المقبولة (زي InvoPort) — فشله ما بيأثرش على الإرسال
  for (const g of good) if (g.R.ok && g.R.draftId && z.S.calls < MAX_CALLS - 1) { const d = await z.S.write('DELETE', '/api/v1/documents/drafts/' + g.R.draftId, undefined, 'submit'); g.R.del = d.st >= 200 && d.st < 300 ? 'ok' : 'st ' + d.st; }
  await ctx.rpc('einv_submit_rec', { p: { rin: co, env, by: who, sub, rows: good.map((g) => ({ id: g.R.rid, st: g.R.st, uuid: g.R.uuid || '', long_id: g.R.longId || '', err: String((g.R.st === 'rejected' && g.R.why) || g.R.msg || '').slice(0, 300), draft: g.R.draftId, del: g.R.del || '', cert: g.cert ? String(g.cert.serial || '').slice(0, 40) : '' })) } });
  const LR = good.filter((g) => g.R.lid);   // (692) نتيجة المسودات المحلية
  if (LR.length) await ctx.rpc('einv_ldraft_mark', { p: { rin: co, by: who, rows: LR.map((g) => ({ lid: g.R.lid, st: g.R.st, uuid: g.R.uuid || '', sid: g.R.rid, err: String((g.R.st === 'rejected' && g.R.why) || g.R.msg || '').slice(0, 300) })) } });
  await signDone(ctx, z, who);
  await ctx.rpc('einv_audit_add', { p_who: who, p_act: 'submit', p_info: { co, env, sub, path, http: r.st, n: good.length, acc: good.filter((g) => g.R.st === 'accepted').length, rej: good.filter((g) => g.R.st === 'rejected').length, unk: good.filter((g) => g.R.st === 'unknown').length,
    rows: out.map((x) => ({ iid: x.iid, st: x.st, uuid: x.uuid || '', ...(x.lid ? { lid: x.lid } : {}), ...(x.err ? { err: x.err } : {}) })) } });
  return { status: 200, json: { ok: out.some((x) => x.ok), sub, res: out } };
}

// ══════════ (715 · einvcx913) 🚫 إلغاء مستند صادر — «بنفس قواعد موقع الضرائب» (طلب المالك 20/12) ══════════
// المصدر: ETA SDK «Cancel Document» (sdk.invoicing.eta.gov.eg/einvoicingapi/02-cancel-document) + كود بوابة الممولين (ShowCancelButton وحوار «إلغاء الوثيقة»):
//   • المُصدر بس ((issuerId = الشركة) — غيره 403) · الحالة Valid (أو Submitted) · من غير طلب إلغاء/رفض قبل كده · مش مجمّد · جوه مدة الإلغاء (canbeCancelledUntil
//     من workflow parameters لنوع المستند) · مفيش إشعار صالح بيرجع له (ActiveReferencingDocuments ⇒ الإشعار يتلغى الأول — في einv_cancel_begin).
//   • الأسباب زي البوابة: «Wrong buyer details» / «Wrong invoice details» / أخرى (≤ 60 حرف) · النتيجة طلب إلغاء: المستلم ممكن يعترض خلال مدة (cancelRequestDelayedDate).
//   • مفيش حد معدّل منشور للإلغاء (APIs Governance) ⇒ نداء واحد بس، و429/503 ⇒ «ما اتنفذش» (failed) من غير إعادة.
// cancel_check {co, uuid} — قراءة بس (GET details) ⇒ الأهلية الحية · cancel {co, uuid, rc: buyer|invoice|other, txt, cf: الرقم الداخلي مكتوب, confirm:'cancel:<co>:<uuid>'} ⇒ فحص حي ⇒ حجز ⇒ PUT ⇒ قراءة بعده ⇒ تسجيل.
export const CX_REASON: Record<string, string> = { buyer: 'Wrong buyer details', invoice: 'Wrong invoice details' };
export const CX_AR: Record<string, string> = {
  not_issuer: 'المستند ده مش صادر من الشركة دي — الإلغاء للمُصدر بس (المستلم بيعمل «رفض»)', state: 'الإلغاء لمستند صالح (Valid) بس — حالته على البوابة: ',
  cancel_req: 'عليه طلب إلغاء قبل كده (البوابة بتسمح بطلب واحد)', reject_req: 'المستلم طلب رفضه — البوابة مش بتسمح بالإلغاء بعد طلب الرفض',
  frozen: 'المستند مجمّد من مصلحة الضرائب (TryingToCancelFreezedDocument)', period: 'مدة الإلغاء خلصت — اعمل «➖ إشعار دائن» على المستند بدل الإلغاء',
  OperationPeriodOver: 'مدة الإلغاء خلصت (OperationPeriodOver) — اعمل «➖ إشعار دائن» بدل الإلغاء', IncorrectState: 'حالة المستند ما بتسمحش بالإلغاء (IncorrectState) — ممكن يكون اتلغى أو اترفض أو مش صالح',
  ActiveReferencingDocuments: 'عليه إشعار دائن/مدين صالح (ActiveReferencingDocuments) — الغي الإشعار الأول وبعدين المستند', TryingToCancelFreezedDocument: 'المستند مجمّد (TryingToCancelFreezedDocument)',
  Forbidden: 'البوابة رفضت (403): المستند مش صادر منك، أو حسابك عليه منع إلغاء/رفض من مصلحة الضرائب',
  refs: 'عليه إشعار دائن/مدين صالح عندنا — الغي الإشعار الأول (البوابة بترفض: ActiveReferencingDocuments)', dup: 'عليه طلب إلغاء متسجّل قبل كده (أو نتيجته مش معروفة) — راجع حالته على البوابة',
  cap: 'وصلت للحد اليومي لطلبات الإلغاء', off: 'الإلغاء مقفول (einv_cancel) — محتاج موافقة المالك', reason: 'السبب مطلوب (3 حروف على الأقل، و60 بالكتير في «أخرى»)', confirm: 'التأكيد ناقص',
};
const pdOf = (j: any) => { const r = j && typeof j === 'object' && j.result && typeof j.result === 'object' && !Array.isArray(j.result) ? { ...j, ...j.result } : j; if (!r || typeof r !== 'object') return null;
  let doc = r.document; if (typeof doc === 'string' && doc.length < 2000000) { try { doc = JSON.parse(doc); } catch { doc = null; } } return { r, doc: doc && typeof doc === 'object' ? doc : null }; };
const msOf = (v: any) => { const s = v == null ? '' : String(v); if (!/^\d{4}-\d{2}-\d{2}/.test(s)) return NaN; return Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? s : s + 'Z'); };
export type CxChk = { ok: boolean; why: string; msg?: string; st: string; iid: string; type: string; issuer: string; until?: string; creq?: string; rreq?: string; cdelay?: string; rdelay?: string; dcreq?: string; frz?: any };
// الأهلية من رد «Get Document Details» (نفس شروط ShowCancelButton في البوابة + المدة + التجميد)
export function cancelCheck(j: any, co: string, nowMs: number): CxChk {
  const p = pdOf(j); if (!p) return { ok: false, why: 'nodoc', st: '', iid: '', type: '', issuer: '' };
  const { r, doc } = p, g = (...ks: string[]) => pk1(r, ...ks) ?? (doc ? pk1(doc, ...ks) : null);
  const st = String(g('status', 'documentStatusEN', 'documentStatus') ?? ''), issuer = String(g('issuerId', 'issuer.id', 'submitterId') ?? '');
  const o: CxChk = { ok: false, why: '', st, iid: String(g('internalId', 'internalID') ?? '').slice(0, 60), type: String(tyUp(str(g('typeName', 'documentType'), 10)) || ''), issuer };
  const opt = (k: keyof CxChk, ...ks: string[]) => { const v = str(g(...ks), 60); if (v) (o as any)[k] = v; };
  opt('until', 'canbeCancelledUntil', 'canBeCancelledUntil'); opt('creq', 'cancelRequestDate'); opt('rreq', 'rejectRequestDate'); opt('cdelay', 'cancelRequestDelayedDate'); opt('rdelay', 'rejectRequestDelayedDate'); opt('dcreq', 'declineCancelRequestDate');
  const fz = r.freezeStatus && typeof r.freezeStatus === 'object' ? r.freezeStatus : null, fzOn = !!fz && (fz.frozen === true || [1, 2].includes(Number(fz.type)));
  if (fz) o.frz = { type: fz.type ?? null, scope: fz.scope ?? null };
  if (!issuer || issuer !== co) o.why = 'not_issuer';
  else if (!/^(valid|submitted)$/i.test(st)) o.why = 'state';
  else if (o.creq) o.why = 'cancel_req';
  else if (o.rreq) o.why = 'reject_req';
  else if (fzOn) o.why = 'frozen';
  else if (o.until && isFinite(msOf(o.until)) && msOf(o.until) <= nowMs) o.why = 'period';
  o.ok = !o.why; if (o.why) o.msg = (CX_AR[o.why] || o.why) + (o.why === 'state' ? (st || '—') : '');
  return o;
}
export function cancelReason(rc: any, txt: any): string {
  if (CX_REASON[String(rc)]) return CX_REASON[String(rc)];
  if (String(rc) !== 'other') return '';
  const t = String(txt ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
  return t.length >= 3 && t.length <= 60 ? t : '';
}
const CX_CODES = ['OperationPeriodOver', 'IncorrectState', 'ActiveReferencingDocuments', 'TryingToCancelFreezedDocument'];
export async function runCancel(ctx: Ctx, who: string, body: any, check = false): Promise<{ status: number; json: any }> {
  const co = String(body?.co || ''), uuid = String(body?.uuid || '');
  if (!/^\d{9}$/.test(co)) return { status: 400, json: { ok: false, err: 'co' } };
  if (!/^[0-9A-Za-z]{10,64}$/.test(uuid)) return { status: 400, json: { ok: false, err: 'uuid' } };
  const reason = check ? '' : cancelReason(body?.rc, body?.txt);
  if (!check && !reason) return { status: 400, json: { ok: false, err: 'reason', msg: CX_AR.reason } };
  if (!check && String(body?.confirm || '') !== 'cancel:' + co + ':' + uuid) return { status: 400, json: { ok: false, err: 'confirm', msg: CX_AR.confirm } };
  const z = await signSess(ctx, co); if ('err' in z) return z.err as any;
  const env = z.env, path = '/api/v1/documents/state/' + uuid + '/state';
  const d0 = await z.S.get('/api/v1.0/documents/' + uuid + '/details');
  const done = async (act: string, info: any, out: { status: number; json: any }) => { await signDone(ctx, z, who); await ctx.rpc('einv_audit_add', { p_who: who, p_act: act, p_info: { co, env, uuid, ...info } }); return out; };
  if (d0.st === -2) return done(check ? 'cancel_check' : 'cancel', { st: 'login' }, { status: 409, json: { ok: false, err: z.S.failed?.co ? 'co' : z.S.failed?.stop || 'login', msg: z.S.failed?.why || (z.S.failed?.stop ? STOP_MSG[z.S.failed.stop] : 'الدخول للبوابة فشل') } });
  if (d0.st !== 200) return done(check ? 'cancel_check' : 'cancel', { st: 'details ' + d0.st }, { status: 502, json: { ok: false, err: 'st ' + d0.st, msg: d0.st === 404 ? 'المستند مش موجود على البوابة للشركة دي' : 'البوابة ما ردّتش بتفاصيل المستند (' + d0.st + ')' } });
  const ck = cancelCheck(d0.j, co, ctx.now());
  if (check) return done('cancel_check', { ok: ck.ok, why: ck.why, st: ck.st }, { status: 200, json: { ok: true, chk: ck } });
  if (!ck.ok) return done('cancel', { st: 'refused', why: ck.why, pst: ck.st }, { status: 409, json: { ok: false, err: ck.why, msg: ck.msg, chk: ck } });
  const cfx = ck.iid || uuid.slice(-6);   // (مراجعة) التأكيد المكتوب = الرقم الداخلي من البوابة (السيرفر بيقارن مش الواجهة بس)
  if (String(body?.cf ?? '').trim() !== cfx) return done('cancel', { st: 'refused', why: 'confirm' }, { status: 400, json: { ok: false, err: 'confirm', msg: 'الرقم المكتوب للتأكيد مش مطابق لرقم المستند على البوابة (' + cfx + ')', chk: ck } });
  const bg = await ctx.rpc('einv_cancel_begin', { p: { rin: co, env, uuid, iid: ck.iid, reason, by: who, live: true } });   // live = الفحص الحي لسه قال Valid من غير طلب إلغاء
  if (!bg?.ok) {
    const e = String(bg?.err || 'begin'), refs = Array.isArray(bg?.refs) ? bg.refs.slice(0, 10) : undefined;
    return done('cancel', { st: 'refused', why: e }, { status: 409, json: { ok: false, err: e, msg: (CX_AR[e] || 'ما اتسجّلش طلب الإلغاء (' + e + ')') + (refs ? ': ' + refs.map((x: any) => x.iid || x.u || '').join('، ') : ''), refs, cap: bg?.cap, chk: ck } });
  }
  const r = await z.S.write('PUT', path, { status: 'cancelled', reason }, 'cancel');
  let st = 'unknown', code = '', msg = '', pst = '', creq = '', until = '';
  if (r.st >= 200 && r.st < 300) {
    const d1 = await z.S.get('/api/v1.0/documents/' + uuid + '/details'), c1 = d1.st === 200 ? cancelCheck(d1.j, co, ctx.now()) : null;   // الحالة بعد الطلب (مش شرط)
    pst = c1?.st || ''; creq = c1?.creq || ''; until = c1?.cdelay || '';
    st = /^cancelled$/i.test(pst) ? 'cancelled' : 'requested';
    msg = st === 'cancelled' ? 'اتلغى على البوابة' : 'اتبعت طلب الإلغاء — المستلم ممكن يعترض' + (until ? ' لحد ' + until.slice(0, 16).replace('T', ' ') + ' (UTC)' : ' خلال المدة') + '، وبعدها بيبقى ملغي نهائي';
  } else if (r.st === 429 || r.st === 503 || r.st === -2 || r.st === -1) {
    st = 'failed'; msg = r.st === -2 ? 'الدخول للبوابة فشل — ما اتبعتش' : r.st === -1 ? 'وصل لحد النداءات — ما اتبعتش' : 'البوابة مشغولة (' + r.st + ') — ما اتنفذش، جرّب بعد شوية';
  } else if (r.st >= 400 && r.st < 500 && r.st !== 408) {
    st = 'rejected'; const pe = portalErr(r), all = JSON.stringify(r.j ?? '') + ' ' + (r.text || '').slice(0, 2000);
    code = CX_CODES.find((c) => all.includes(c)) || (r.st === 403 ? 'Forbidden' : String((r.j && (r.j.error?.code || r.j.code)) || '').slice(0, 60));
    msg = CX_AR[code] || pe.msg;
  } else msg = 'رد البوابة مش واضح (' + r.st + ') — راجع حالة المستند بالمزامنة قبل أي محاولة تانية';
  await ctx.rpc('einv_cancel_rec', { p: { id: bg.id, rin: co, st, http: r.st, code, err: st === 'requested' || st === 'cancelled' ? '' : msg.slice(0, 300), pst, creq, until } });
  return done('cancel', { st, http: r.st, code, pst, why: reason }, { status: 200, json: { ok: st === 'requested' || st === 'cancelled', st, code: code || undefined, msg, pst: pst || undefined, creq: creq || undefined, until: until || undefined } });
}

// ══════════ (729 · V4.919 einvrej) 🚫 رفض مستند مستلم — «بنفس قواعد موقع الضرائب» (موافقة المالك 21/12 على التجهيز) ══════════
// المصدر: ETA SDK «Reject Document» (PUT /api/v1.0/documents/state/{uuid}/state {status:"rejected", reason}) + سلوك بوابة الممولين:
//   • المستلم بس (receiverId = الشركة، والمُصدر مش هي — غيره 403) · الحالة Valid · من غير طلب رفض/إلغاء قبل كده · مش مجمّد · جوه مدة الرفض (canbeRejectedUntil
//     من workflow parameters لنوع المستند — بعدها OperationPeriodOver والحل «اطلب من المورد إشعار دائن»).
//   • السبب نص حر 3–60 حرف (حوار الرفض في البوابة) · النتيجة طلب رفض: المُصدر ممكن يعترض مرة واحدة خلال مدة (rejectRequestDelayedDate)، وإلا يبقى Rejected.
//   • نداء واحد بس، و429/503 ⇒ «ما اتنفذش» (failed) من غير إعادة — زي الإلغاء.
// reject_check {co, uuid} — قراءة بس (GET details) ⇒ الأهلية الحية · reject {co, uuid, txt, cf: الرقم الداخلي مكتوب, confirm:'reject:<co>:<uuid>'} ⇒ فحص حي ⇒ حجز ⇒ PUT ⇒ قراءة بعده ⇒ تسجيل.
export const RJ_AR: Record<string, string> = {
  not_receiver: 'المستند ده مش مستلم من الشركة دي — الرفض للمستلم بس (المُصدر بيعمل «إلغاء»)', state: 'الرفض لمستند صالح (Valid) بس — حالته على البوابة: ',
  reject_req: 'عليه طلب رفض قبل كده (البوابة بتسمح بطلب واحد)', cancel_req: 'المُصدر طلب إلغاءه — مستني نتيجة طلب الإلغاء (تقدر تعترض أو تسيبه يتلغي)',
  frozen: 'المستند مجمّد من مصلحة الضرائب (TryingToCancelFreezedDocument)', period: 'مدة الرفض خلصت — اطلب من المورد «إشعار دائن» بدل الرفض',
  OperationPeriodOver: 'مدة الرفض خلصت (OperationPeriodOver) — اطلب من المورد «إشعار دائن»', IncorrectState: 'حالة المستند ما بتسمحش بالرفض (IncorrectState) — ممكن يكون اتلغى أو اترفض أو مش صالح',
  TryingToCancelFreezedDocument: 'المستند مجمّد (TryingToCancelFreezedDocument)', TryingToRejectFreezedDocument: 'المستند مجمّد (TryingToRejectFreezedDocument)',
  Forbidden: 'البوابة رفضت (403): المستند مش مستلم بإسمك، أو حسابك عليه منع إلغاء/رفض من مصلحة الضرائب',
  own: 'المستند ده صادر من الشركة نفسها — استخدم «إلغاء» مش «رفض»', dup: 'عليه طلب رفض متسجّل قبل كده (أو نتيجته مش معروفة) — راجع حالته على البوابة',
  cap: 'وصلت للحد اليومي لطلبات الرفض', off: 'الرفض مقفول (einv_reject) — محتاج موافقة المالك', reason: 'سبب الرفض مطلوب (من 3 لـ 60 حرف)', confirm: 'التأكيد ناقص',
};
export type RjChk = { ok: boolean; why: string; msg?: string; st: string; iid: string; type: string; issuer: string; receiver: string; until?: string; creq?: string; rreq?: string; cdelay?: string; rdelay?: string; drreq?: string; frz?: any };
// الأهلية من رد «Get Document Details» (المستلم + Valid + من غير طلب قبل كده + مش مجمّد + جوه canbeRejectedUntil)
export function rejectCheck(j: any, co: string, nowMs: number): RjChk {
  const p = pdOf(j); if (!p) return { ok: false, why: 'nodoc', st: '', iid: '', type: '', issuer: '', receiver: '' };
  const { r, doc } = p, g = (...ks: string[]) => pk1(r, ...ks) ?? (doc ? pk1(doc, ...ks) : null);
  const st = String(g('status', 'documentStatusEN', 'documentStatus') ?? ''), issuer = String(g('issuerId', 'issuer.id', 'submitterId') ?? ''), receiver = String(g('receiverId', 'receiver.id', 'recipientId') ?? '');
  const o: RjChk = { ok: false, why: '', st, iid: String(g('internalId', 'internalID') ?? '').slice(0, 60), type: String(tyUp(str(g('typeName', 'documentType'), 10)) || ''), issuer, receiver };
  const opt = (k: keyof RjChk, ...ks: string[]) => { const v = str(g(...ks), 60); if (v) (o as any)[k] = v; };
  opt('until', 'canbeRejectedUntil', 'canBeRejectedUntil'); opt('creq', 'cancelRequestDate'); opt('rreq', 'rejectRequestDate'); opt('cdelay', 'cancelRequestDelayedDate'); opt('rdelay', 'rejectRequestDelayedDate'); opt('drreq', 'declineRejectRequestDate');
  const fz = r.freezeStatus && typeof r.freezeStatus === 'object' ? r.freezeStatus : null, fzOn = !!fz && (fz.frozen === true || [1, 2].includes(Number(fz.type)));
  if (fz) o.frz = { type: fz.type ?? null, scope: fz.scope ?? null };
  if (!receiver || receiver !== co || issuer === co) o.why = 'not_receiver';
  else if (!/^valid$/i.test(st)) o.why = 'state';
  else if (o.rreq || o.drreq) o.why = 'reject_req';
  else if (o.creq) o.why = 'cancel_req';
  else if (fzOn) o.why = 'frozen';
  else if (o.until && isFinite(msOf(o.until)) && msOf(o.until) <= nowMs) o.why = 'period';
  o.ok = !o.why; if (o.why) o.msg = (RJ_AR[o.why] || o.why) + (o.why === 'state' ? (st || '—') : '');
  return o;
}
export function rejectReason(txt: any): string {
  const t = String(txt ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
  return t.length >= 3 && t.length <= 60 ? t : '';
}
const RJ_CODES = ['OperationPeriodOver', 'IncorrectState', 'TryingToRejectFreezedDocument', 'TryingToCancelFreezedDocument'];
export async function runReject(ctx: Ctx, who: string, body: any, check = false): Promise<{ status: number; json: any }> {
  const co = String(body?.co || ''), uuid = String(body?.uuid || '');
  if (!/^\d{9}$/.test(co)) return { status: 400, json: { ok: false, err: 'co' } };
  if (!/^[0-9A-Za-z]{10,64}$/.test(uuid)) return { status: 400, json: { ok: false, err: 'uuid' } };
  const reason = check ? '' : rejectReason(body?.txt);
  if (!check && !reason) return { status: 400, json: { ok: false, err: 'reason', msg: RJ_AR.reason } };
  if (!check && String(body?.confirm || '') !== 'reject:' + co + ':' + uuid) return { status: 400, json: { ok: false, err: 'confirm', msg: RJ_AR.confirm } };
  const z = await signSess(ctx, co); if ('err' in z) return z.err as any;
  const env = z.env, path = '/api/v1/documents/state/' + uuid + '/state';
  const d0 = await z.S.get('/api/v1.0/documents/' + uuid + '/details');
  const done = async (act: string, info: any, out: { status: number; json: any }) => { await signDone(ctx, z, who); await ctx.rpc('einv_audit_add', { p_who: who, p_act: act, p_info: { co, env, uuid, ...info } }); return out; };
  const A = check ? 'reject_check' : 'reject';
  if (d0.st === -2) return done(A, { st: 'login' }, { status: 409, json: { ok: false, err: z.S.failed?.co ? 'co' : z.S.failed?.stop || 'login', msg: z.S.failed?.why || (z.S.failed?.stop ? STOP_MSG[z.S.failed.stop] : 'الدخول للبوابة فشل') } });
  if (d0.st !== 200) return done(A, { st: 'details ' + d0.st }, { status: 502, json: { ok: false, err: 'st ' + d0.st, msg: d0.st === 404 ? 'المستند مش موجود على البوابة للشركة دي' : 'البوابة ما ردّتش بتفاصيل المستند (' + d0.st + ')' } });
  const ck = rejectCheck(d0.j, co, ctx.now());
  if (check) return done(A, { ok: ck.ok, why: ck.why, st: ck.st }, { status: 200, json: { ok: true, chk: ck } });
  if (!ck.ok) return done(A, { st: 'refused', why: ck.why, pst: ck.st }, { status: 409, json: { ok: false, err: ck.why, msg: ck.msg, chk: ck } });
  const cfx = ck.iid || uuid.slice(-6);   // التأكيد المكتوب = الرقم الداخلي من البوابة (السيرفر بيقارن مش الواجهة بس)
  if (String(body?.cf ?? '').trim() !== cfx) return done(A, { st: 'refused', why: 'confirm' }, { status: 400, json: { ok: false, err: 'confirm', msg: 'الرقم المكتوب للتأكيد مش مطابق لرقم المستند على البوابة (' + cfx + ')', chk: ck } });
  const bg = await ctx.rpc('einv_reject_begin', { p: { rin: co, env, uuid, iid: ck.iid, iss: ck.issuer, reason, by: who, live: true } });   // live = الفحص الحي لسه قال Valid من غير طلب رفض
  if (!bg?.ok) { const e = String(bg?.err || 'begin'); return done(A, { st: 'refused', why: e }, { status: 409, json: { ok: false, err: e, msg: RJ_AR[e] || 'ما اتسجّلش طلب الرفض (' + e + ')', cap: bg?.cap, chk: ck } }); }
  const r = await z.S.write('PUT', path, { status: 'rejected', reason }, 'reject');
  let st = 'unknown', code = '', msg = '', pst = '', rreq = '', until = '';
  if (r.st >= 200 && r.st < 300) {
    const d1 = await z.S.get('/api/v1.0/documents/' + uuid + '/details'), c1 = d1.st === 200 ? rejectCheck(d1.j, co, ctx.now()) : null;   // الحالة بعد الطلب (مش شرط)
    pst = c1?.st || ''; rreq = c1?.rreq || ''; until = c1?.rdelay || '';
    st = /^rejected$/i.test(pst) ? 'rejected' : 'requested';
    msg = st === 'rejected' ? 'اترفض على البوابة' : 'اتبعت طلب الرفض — المورد (المُصدر) ممكن يعترض' + (until ? ' لحد ' + until.slice(0, 16).replace('T', ' ') + ' (UTC)' : ' خلال المدة') + '، وبعدها بيبقى مرفوض نهائي';
  } else if (r.st === 429 || r.st === 503 || r.st === -2 || r.st === -1) {
    st = 'failed'; msg = r.st === -2 ? 'الدخول للبوابة فشل — ما اتبعتش' : r.st === -1 ? 'وصل لحد النداءات — ما اتبعتش' : 'البوابة مشغولة (' + r.st + ') — ما اتنفذش، جرّب بعد شوية';
  } else if (r.st >= 400 && r.st < 500 && r.st !== 408) {
    st = 'refused'; const pe = portalErr(r), all = JSON.stringify(r.j ?? '') + ' ' + (r.text || '').slice(0, 2000);
    code = RJ_CODES.find((c) => all.includes(c)) || (r.st === 403 ? 'Forbidden' : String((r.j && (r.j.error?.code || r.j.code)) || '').slice(0, 60));
    msg = RJ_AR[code] || pe.msg;
  } else msg = 'رد البوابة مش واضح (' + r.st + ') — راجع حالة المستند بالمزامنة قبل أي محاولة تانية';
  await ctx.rpc('einv_reject_rec', { p: { id: bg.id, rin: co, st, http: r.st, code, err: st === 'requested' || st === 'rejected' ? '' : msg.slice(0, 300), pst, rreq, until } });
  return done(A, { st, http: r.st, code, pst, why: reason }, { status: 200, json: { ok: st === 'requested' || st === 'rejected', st, code: code || undefined, msg, pst: pst || undefined, rreq: rreq || undefined, until: until || undefined } });
}

// ══════════ (743 · V4.924 late924) ⏰ طلب الإرسال المتأخر — من البوابة نفسها (طلب المالك 22/12: «الطلب ما بيظهرش على البوابة… اجعل الأسباب والحالة والفترة زي البوابة بالظبط») ══════════
// المصدر: ملف JS العلني لبوابة الممولين (R-1105.3.1) + ملف اللغة /locales/ar/lateRequests.json — **أشكال الردود مش مجرّبة حيّاً** (بنقراها بتسامح: result/items/data).
//   • القواعد زي البوابة: سبب من القائمة (lookups) أو «سبب آخر» 10–100 حرف من غير رموز خاصة (! ؛ # % ^ & …) ولا مسافات متتالية ولا مسافة في الأول/الآخر.
//   • الحالة مشتقة: Active (دلوقتي بين activeFrom وactiveTo) / Closed (activeTo عدّى) / Disabled (المصلحة موقفة الطلبات للممول) · طلب جديد ممنوع وفيه طلب نشط · الحصة سنوية (requestQuota).
//   • late_lookups {co} ⇒ الأسباب + الإعداد · late_list {co} ⇒ القائمة (بصفحات ≤ LATE_PAGES) + الإعداد ⇒ مزامنة لقاعدتنا (einv_late_req a:'sync' بمفتاح الخدمة) · late_get {co, no} ⇒ طلب واحد
//   • late_create {co, reasonId | customReason, confirm:'late:<co>'} ⇒ فحص حي (نشط؟ الحصة؟) ⇒ POST ⇒ قراءة الطلب الجديد ⇒ مزامنة ⇒ تسجيل. الرد من غير أسرار، والتوكن ما بيتسجّلش أبداً.
export const LATE_PAGES = 5, LATE_PS = 20, LATE_TYPE = 'Invoice';
export const LATE_AR: Record<string, string> = {
  reason: 'اكتب السبب: 10–100 حرف، من غير رموز خاصة (! ؛ # % ^ & …) ولا مسافات متتالية ولا مسافة في الأول أو الآخر', rid: 'اختار سبباً من قائمة البوابة أو اكتب سبباً آخر', confirm: 'التأكيد ناقص',
  active: 'فيه طلب إرسال متأخر نشط دلوقتي — البوابة مش بتقبل طلب جديد قبل ما ينتهي', quota: 'خلّصت طلبات الإرسال المتأخر للسنة دي على البوابة', disabled: 'طلبات الإرسال المتأخرة للفواتير متوقفة بواسطة مصلحة الضرائب لهذا الممول — تواصل مع المصلحة',
  off: 'إرسال طلب الإرسال المتأخر للبوابة موقوف من مفاتيح الإيقاف (einv_latereq_w)', login: 'الدخول للبوابة فشل', shape: 'رد البوابة بشكل مش متوقع — راجع الطلب على البوابة', Forbidden: 'البوابة رفضت (403): ليس لديك إذن لإنشاء طلب جديد أو الطلبات متوقفة للممول',
};
// نص «سبب آخر» زي شروط البوابة (reasonText rules) ⇒ النص المقبول أو '' · الرموز الخاصة = أي حاجة مش حرف/رقم (بأي لغة) أو مسافة أو . , - ( ) / ؟ ،
const LATE_BAD_RE = /[^\p{L}\p{N}\p{M} .,\-()\/؟،:]/u;
export function lateReasonText(txt: any): string {
  const t = String(txt ?? '');
  if (t !== t.trim() || /\s{2,}/.test(t) || /[\u0000-\u001f\u007f]/.test(t) || LATE_BAD_RE.test(t)) return '';
  return t.length >= 10 && t.length <= 100 ? t : '';
}
export type LateRow = { no: string; from: string; to: string; by: string; reason: string; rid: number | null; status: 'Active' | 'Closed' | 'Disabled' | '' };
export function lateStatus(_from: string, to: string, nowMs: number): LateRow['status'] { const t = msOf(to); if (!isFinite(t)) return ''; return t <= nowMs ? 'Closed' : 'Active'; }   // البوابة: نشط لحد activeTo، وبعدها مغلق (اللي لسه ما بدأش نادر — بيتعرض نشط)
export function lateRowOf(x: any, nowMs: number): LateRow | null {
  if (!x || typeof x !== 'object') return null;
  const no = str(pk1(x, 'requestNumber', 'requestNo', 'number', 'id'), 64) || '';
  if (!/^[0-9A-Za-z][0-9A-Za-z\-]{0,63}$/.test(no)) return null;
  const from = str(pk1(x, 'activeFrom', 'startDate', 'from'), 40) || '', to = str(pk1(x, 'activeTo', 'endDate', 'to'), 40) || '';
  const rid = num(pk1(x, 'reasonId', 'reason.id'));
  return { no, from, to, by: str(pk1(x, 'requestedBy', 'createdBy', 'requester'), 120) || '', reason: str(pk1(x, 'reasonText', 'reason.namePrimaryLang', 'reason.name', 'customReason', 'reason'), 200) || '', rid: rid != null ? Math.trunc(rid) : null,
    status: String(pk1(x, 'status') || '').toLowerCase() === 'disabled' ? 'Disabled' : lateStatus(from, to, nowMs) };
}
export function lateCfgPortal(j: any): { quota: number | null; hours: number | null; window: number | null } {
  const r = j && typeof j === 'object' && j.result && typeof j.result === 'object' ? j.result : j;
  return { quota: num(pk1(r, 'requestQuota', 'quota')), hours: num(pk1(r, 'requestDurationInHours', 'durationInHours', 'hours')), window: num(pk1(r, 'requestWindow', 'windowDays', 'window')) };
}
export function lateReasonsOf(j: any): { id: number; code: string; ar: string; en: string }[] {
  const r = j && typeof j === 'object' && j.result && typeof j.result === 'object' && !Array.isArray(j.result) ? j.result : j;
  const a: any[] = Array.isArray(r?.requestReasons) ? r.requestReasons : Array.isArray(r?.reasons) ? r.reasons : rowsOf(r);
  return a.slice(0, 50).map((x) => ({ id: Math.trunc(num(x?.id) ?? -1), code: str(x?.code, 40) || '', ar: str(pk1(x, 'namePrimaryLang', 'nameAr', 'name'), 200) || '', en: str(pk1(x, 'nameSecondaryLang', 'nameEn'), 200) || '' })).filter((x) => x.id >= 0 && (x.ar || x.en));
}
// العدد الإجمالي من غلاف الصفحة (metadata.totalCount / totalCount) — لو مش موجود ⇒ null
const lateTotalOf = (j: any): number | null => num(pk1(j, 'metadata.totalCount', 'result.metadata.totalCount', 'totalCount', 'total', 'metadata.total'));
const lateIsDisabled = (r: Res) => r.st === 403 || (r.st === 200 && r.j && typeof r.j === 'object' && (r.j.isDisabled === true || r.j.disabled === true || String(r.j.status || '').toLowerCase() === 'disabled'));
export type LateOp = 'lookups' | 'list' | 'get' | 'create';
export async function runLate(ctx: Ctx, who: string, body: any, op: LateOp): Promise<{ status: number; json: any }> {
  const co = String(body?.co || ''); if (!/^\d{9}$/.test(co)) return { status: 400, json: { ok: false, err: 'co' } };
  let rid: number | null = null, txt = '';
  if (op === 'create') {   // التحقق قبل أي نداء للبوابة
    rid = /^\d{1,9}$/.test(String(body?.reasonId ?? '')) ? Number(body.reasonId) : null; txt = lateReasonText(body?.customReason);
    if (rid == null && body?.customReason != null && String(body.customReason) !== '' && !txt) return { status: 400, json: { ok: false, err: 'reason', msg: LATE_AR.reason } };
    if (rid == null && !txt) return { status: 400, json: { ok: false, err: 'rid', msg: LATE_AR.rid } };
    if (String(body?.confirm || '') !== 'late:' + co) return { status: 400, json: { ok: false, err: 'confirm', msg: LATE_AR.confirm } };
  }
  const no = op === 'get' ? String(body?.no || '') : ''; if (op === 'get' && !/^[0-9A-Za-z][0-9A-Za-z\-]{0,63}$/.test(no)) return { status: 400, json: { ok: false, err: 'no' } };
  const z = await signSess(ctx, co); if ('err' in z) return z.err as any;
  const env = z.env, A = 'late_' + op, nowMs = ctx.now();
  const done = async (info: any, out: { status: number; json: any }) => { await signDone(ctx, z, who); await ctx.rpc('einv_audit_add', { p_who: who, p_act: A, p_info: { co, env, ...info } }); return out; };
  const loginErr = () => ({ status: 409, json: { ok: false, err: z.S.failed?.co ? 'co' : z.S.failed?.stop || 'login', msg: z.S.failed?.why || (z.S.failed?.stop ? STOP_MSG[z.S.failed.stop] : LATE_AR.login) } });
  // الإعداد (الحصة/المدة/النافذة) — بيتقرا في كل العمليات
  const cf = await z.S.get('/api/v1/latesubmissions/config');
  if (cf.st === -2) return done({ st: 'login' }, loginErr());
  const cfg = cf.st === 200 ? lateCfgPortal(cf.j) : { quota: null, hours: null, window: null }, dis = lateIsDisabled(cf);
  if (cf.st === 200 && cfg.quota == null && cfg.window == null) console.log('einv late: unexpected config shape', keysOf(cf.j));
  if (op === 'lookups') {
    const lk = await z.S.get('/api/v1/latesubmissions/lookups');
    if (lk.st === -2) return done({ st: 'login' }, loginErr());
    const reasons = lk.st === 200 ? lateReasonsOf(lk.j) : [];
    if (lk.st === 200 && !reasons.length) console.log('einv late: unexpected lookups shape', keysOf(lk.j));
    return done({ st: lk.st, n: reasons.length, cst: cf.st }, { status: 200, json: { ok: lk.st === 200 && cf.st === 200, reasons, cfg, dis: dis || undefined, st: lk.st === 200 ? undefined : 'lookups ' + lk.st } });
  }
  if (op === 'get') {
    const g = await z.S.get('/api/v1/latesubmissions/current/request/' + no);
    if (g.st === -2) return done({ st: 'login' }, loginErr());
    const x = g.st === 200 ? (g.j && typeof g.j === 'object' && g.j.result && typeof g.j.result === 'object' ? g.j.result : g.j) : null, r = lateRowOf(x, nowMs);
    if (g.st === 200 && !r) console.log('einv late: unexpected request shape', keysOf(g.j));
    return done({ st: g.st, no, ok: !!r }, { status: g.st === 404 ? 404 : 200, json: { ok: !!r, r: r ? { ...r, tpAr: str(pk1(x, 'taxpayerNamePrimaryLang'), 200) || undefined, tpEn: str(pk1(x, 'taxpayerNameSecondaryLang'), 200) || undefined, type: str(pk1(x, 'requestType'), 20) || undefined } : undefined, cfg, err: r ? undefined : g.st === 404 ? 'nf' : g.st === 200 ? 'shape' : 'st ' + g.st } });
  }
  // القائمة (بصفحات — الطلب الأحدث الأول زي البوابة)
  const rows: LateRow[] = []; let bad = '', total: number | null = null, lst = 0;
  for (let pn = 1; pn <= LATE_PAGES; pn++) {
    const r = await z.S.get('/api/v1/latesubmissions/current/requests', { RequestType: LATE_TYPE, Pn: pn, Ps: LATE_PS });
    lst = r.st; if (r.st === -2) return done({ st: 'login' }, loginErr());
    if (r.st !== 200) { if (!lateIsDisabled(r)) bad = 'st ' + r.st; break; }
    const rs = rowsOf(r.j); if (!rs.length && r.j && typeof r.j === 'object' && !Array.isArray(r.j) && !['result', 'data', 'items', 'value'].some((k) => k in r.j)) bad = 'top:' + keysOf(r.j);
    for (const x of rs) { const w = lateRowOf(x, nowMs); if (w) rows.push(w); else if (!bad) bad = 'row:' + keysOf(x); }
    if (total == null) total = lateTotalOf(r.j);
    if (rs.length < LATE_PS || (total != null && rows.length >= total)) break;
  }
  if (bad) console.log('einv late: unexpected list shape', bad.slice(0, 300));   // أسماء المفاتيح بس
  const disAll = dis || lateIsDisabled({ st: lst, loc: '', ct: '', text: '', j: null });
  if (disAll) for (const w of rows) w.status = 'Disabled';
  const yr = cairoDay(nowMs).slice(0, 4), used = rows.filter((w) => w.from.slice(0, 4) === yr).length, left = cfg.quota != null ? Math.max(cfg.quota - used, 0) : null;   // الحصة سنوية (افتراض: السنة الميلادية لـactiveFrom)
  const active = rows.find((w) => w.status === 'Active') || null;
  const sync = async (list: LateRow[]) => { try { const s = await ctx.rpc('einv_late_req', { p: { a: 'sync', rin: co, env, cfg: { quota: cfg.quota, hours: cfg.hours, window: cfg.window }, rows: list.slice(0, 100) } }); return s && typeof s === 'object' && s.ok ? { ins: s.ins, upd: s.upd } : { err: String(s?.err || s?.message || 'rpc').slice(0, 80) }; } catch (e) { return { err: String((e as Error)?.message || e).slice(0, 80) }; } };
  if (op === 'list') {
    const sy = lst === 200 ? await sync(rows) : undefined;
    return done({ st: lst, n: rows.length, used, left, act: !!active, ...(bad ? { shape: bad.slice(0, 120) } : {}) }, { status: 200, json: { ok: lst === 200 || disAll, rows, cfg, used, left, dis: disAll || undefined, active: active?.no, sync: sy, st: lst === 200 ? undefined : 'list ' + lst, shape: bad ? bad.slice(0, 120) : undefined } });
  }
  // late_create — فحص حي قبل الكتابة
  if (disAll) return done({ st: 'refused', why: 'disabled' }, { status: 409, json: { ok: false, err: 'disabled', msg: LATE_AR.disabled, rows, cfg } });
  if (lst !== 200) return done({ st: 'refused', why: 'list ' + lst }, { status: 502, json: { ok: false, err: 'st ' + lst, msg: 'البوابة ما ردّتش بقائمة الطلبات (' + lst + ') — ما اتبعتش طلب جديد', cfg } });
  if (active) return done({ st: 'refused', why: 'active', no: active.no }, { status: 409, json: { ok: false, err: 'active', msg: LATE_AR.active, active: active.no, rows, cfg } });
  if (left === 0) return done({ st: 'refused', why: 'quota', used }, { status: 409, json: { ok: false, err: 'quota', msg: LATE_AR.quota + ' (' + used + '/' + cfg.quota + ')', rows, cfg, used, left } });
  const payload = { requestType: LATE_TYPE, reasonId: rid ?? 0, customReason: txt };
  const w = await z.S.write('POST', '/api/v1/latesubmissions/current/request', payload, 'latereq', { 'Content-Type': 'application/json-patch+json', Accept: 'text/plain' });
  let st = 'unknown', msg = '', newNo = '', consumed: number | null = null, remaining: number | null = null, row: LateRow | null = null, code = '';
  if (w.st >= 200 && w.st < 300) {
    const j = w.j && typeof w.j === 'object' ? (w.j.result && typeof w.j.result === 'object' ? w.j.result : w.j) : null;
    newNo = str(pk1(j, 'requestNumber', 'requestNo', 'number'), 64) || (typeof w.j === 'string' || typeof w.j === 'number' ? String(w.j).slice(0, 64) : '') || (w.text && /^[0-9A-Za-z\-]{1,64}$/.test(w.text.trim()) ? w.text.trim() : '');
    consumed = num(pk1(j, 'consumedQuota')); remaining = num(pk1(j, 'remainingQuota'));
    st = 'created'; msg = 'اتبعت طلب الإرسال المتأخر للبوابة' + (newNo ? ' — رقم الطلب ' + newNo : '');
    if (newNo && /^[0-9A-Za-z][0-9A-Za-z\-]{0,63}$/.test(newNo) && z.S.calls < MAX_CALLS - 1) { const g = await z.S.get('/api/v1/latesubmissions/current/request/' + newNo); if (g.st === 200) row = lateRowOf(g.j && typeof g.j === 'object' && g.j.result && typeof g.j.result === 'object' ? g.j.result : g.j, ctx.now()); }
    if (!row && newNo) row = { no: newNo, from: new Date(ctx.now()).toISOString(), to: cfg.hours != null ? new Date(ctx.now() + cfg.hours * 3600e3).toISOString() : '', by: who, reason: txt, rid, status: 'Active' };
  } else if (w.st === 429 || w.st === 503 || w.st === -2 || w.st === -1) {
    st = 'failed'; msg = w.st === -2 ? 'الدخول للبوابة فشل — ما اتبعتش' : w.st === -1 ? 'وصل لحد النداءات — ما اتبعتش' : 'البوابة مشغولة (' + w.st + ') — ما اتنفذش، جرّب بعد شوية';
  } else if (w.st >= 400 && w.st < 500 && w.st !== 408) {
    st = 'rejected'; const pe = portalErr(w); code = w.st === 403 ? 'Forbidden' : String((w.j && (w.j.error?.code || w.j.code)) || '').slice(0, 60); msg = LATE_AR[code] || pe.msg;
  } else msg = 'رد البوابة مش واضح (' + w.st + ') — افتح «⏰ طلبات الإرسال المتأخر» تاني وشوف القائمة قبل أي محاولة تانية';
  const sy = row ? await sync([row, ...rows]) : undefined;
  return done({ st, http: w.st, code, no: newNo, rid, why: txt ? 'custom' : 'list', consumed, remaining }, { status: 200, json: { ok: st === 'created', st, no: newNo || undefined, consumed, remaining, code: code || undefined, msg, row: row || undefined, sync: sy } });
}
