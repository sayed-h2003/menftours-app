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
  /^\/api\/v1\/documents\/drafts$/, /^\/api\/v1\/documents\/drafts\/[0-9A-Za-z][0-9A-Za-z\-]{0,63}$/,   // (V4.891) المسودات — قراءة بس (القائمة + مسودة واحدة) — والباراميترات تحت (DRAFT_Q)
];
// (V4.891) باراميترات المسودات المسموحة بالظبط: القائمة = OrderBy (+ Ps/Pn اختياري) · المسودة الواحدة = من غير باراميترات
export const DRAFT_LIST = /^\/api\/v1\/documents\/drafts$/, DRAFT_ONE = /^\/api\/v1\/documents\/drafts\/[0-9A-Za-z][0-9A-Za-z\-]{0,63}$/;
const DRAFT_Q: Record<string, RegExp> = { OrderBy: /^lastModificationDateTimeUtc$/, Ps: /^\d{1,3}$/, Pn: /^\d{1,3}$/ };
// (675 · einvdraftw896) قائمة الكتابة المسموحة — **المسودات بس** (قرار المالك 16/12 «المرحلة 1»): إنشاء/تعديل/حذف مسودة على البوابة، من غير أي توقيع ولا إرسال.
//   بتتفعّل بس لما purpose = 'draftw' (من Session.write) · من غير باراميترات · أي كتابة تانية (documentsubmissions, getsignabledata, templates, codes…) لسه Blocked.
export const WRITE_OK: { m: string; re: RegExp }[] = [
  { m: 'POST', re: /^\/api\/v1\/documents\/drafts$/ },
  { m: 'PUT', re: /^\/api\/v1\/documents\/drafts\/[0-9A-Za-z][0-9A-Za-z\-]{0,63}$/ },
  { m: 'DELETE', re: /^\/api\/v1\/documents\/drafts\/[0-9A-Za-z][0-9A-Za-z\-]{0,63}$/ },
];
const ID_GET_OK = [/^\/\.well-known\/openid-configuration$/, /^\/connect\/userinfo$/];                      // قراءة
const ID_GET_LOGIN = /^\/[A-Za-z0-9_.\-\/]{1,100}$/;                                                            // خطوات الدخول (authorize/Account/Login/callback…) — GET بس
const ID_POST_OK = [/^\/connect\/token$/, /^\/(identity\/)?account\/login$/i, /^\/(identity\/)?account\/selecttaxpayer$/i];   // الدخول نفسه + اختيار الممول (V4.880)
const PORTAL_GET_OK = /^\/([A-Za-z0-9_\-\/.]{0,120}\.(js|json)|)$/;            // الصفحة الرئيسية + ملفات js/json العلنية (للاكتشاف) — من غير توكن
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';

export class Blocked extends Error { constructor(m: string) { super('blocked: ' + m); this.name = 'Blocked'; } }
export type Ctx = { fetch: typeof fetch; rpc: (fn: string, body: unknown) => Promise<any>; sleep: (ms: number) => Promise<void>; now: () => number; E?: { id: string; api: string; portal: string } };

// ── الحارس: كل طلب بيعدّي من هنا ──
export function guard(method: string, url: string, E: { id: string; api: string; portal: string }, purpose: 'read' | 'login' | 'draftw' = 'read'): 'api' | 'id' | 'portal' {
  let u: URL; try { u = new URL(url); } catch { throw new Blocked('url'); }
  const o = u.origin, m = method.toUpperCase();
  if (o === new URL(E.api).origin) {
    if (m !== 'GET' && purpose === 'draftw' && !u.search && WRITE_OK.some((w) => w.m === m && w.re.test(u.pathname))) return 'api';   // (675) كتابة المسودات بس
    if (m !== 'GET') throw new Blocked(m + ' ' + u.pathname);
    if (!READ_OK.some((r) => r.test(u.pathname))) throw new Blocked('GET ' + u.pathname);
    if (DRAFT_LIST.test(u.pathname)) { for (const [k, v] of u.searchParams) if (!DRAFT_Q[k] || !DRAFT_Q[k].test(v)) throw new Blocked('GET ' + u.pathname + ' ?' + k); if (!u.searchParams.has('OrderBy')) throw new Blocked('GET ' + u.pathname + ' OrderBy'); }   // (V4.891)
    if (DRAFT_ONE.test(u.pathname) && u.search) throw new Blocked('GET ' + u.pathname + ' ?');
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
async function http(ctx: Ctx, E: any, method: string, url: string, o: { jar?: Jar; hdr?: Record<string, string>; body?: string; form?: boolean; purpose?: 'read' | 'login' | 'draftw'; stream?: boolean; accept?: string } = {}): Promise<Res> {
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
export async function login(ctx: Ctx, E: any, cred: any): Promise<LoginOut> {
  const flow = flowOf(cred), jar = new Jar();
  const oc = await http(ctx, E, 'GET', E.id + '/.well-known/openid-configuration', { jar }); await ctx.sleep(300);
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
export type Co = { rin: string; nm: string };
export const cosOf = (cred: any): Co[] => (Array.isArray(cred?.cos) ? cred.cos : [])
  .filter((c: any) => c && /^\d{9}$/.test(String(c.rin)) && typeof c.nm === 'string' && c.nm.trim().length >= 2 && !/[<>"]/.test(c.nm))
  .map((c: any) => ({ rin: String(c.rin), nm: c.nm.replace(/\s+/g, ' ').trim() })).slice(0, 20);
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
    const L = await login(this.ctx, this.E, this.cred); this.flow = L.flow || null;
    if (L.sess) { this.s = L.sess; this.changed = true; return this.coOk(L.sess.at, true); }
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
  async write(method: 'POST' | 'PUT' | 'DELETE', path: string, body?: any): Promise<Res> {
    if (++this.calls > MAX_CALLS) return { st: -1, loc: '', ct: '', text: '', j: null, err: 'max-calls' };
    const url = this.E.api + path;
    guard(method, url, this.E, 'draftw');   // قبل أي دخول — أي مسار برّه WRITE_OK ⇒ Blocked هنا
    const txt = body === undefined ? undefined : JSON.stringify(body);
    for (let i = 0; i < 2; i++) {
      const at = await this.token(); if (!at) return { st: -2, loc: '', ct: '', text: '', j: null, err: 'login' };
      const r = await http(this.ctx, this.E, method, url, { purpose: 'draftw', body: txt, hdr: { Authorization: 'Bearer ' + at, ...(txt !== undefined ? { 'Content-Type': 'application/json' } : {}) } });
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
  const S = new Session(ctx, E, { ...base, sess: map[co.rin] ? JSON.stringify(map[co.rin]) : '', flow_ovr: { ...(base.flow_ovr || {}), taxpayer: co.nm, taxpayer_rin: co.rin } });
  S.co = { rin: co.rin, n }; S.t0 = t0; S.calls = calls; return S;
}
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
export async function syncAll(ctx: Ctx, E: any, cred: any, S: Session, only?: string[], pre = '') {
  const N: any = {}, errs: string[] = []; let more = false;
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
    const ck = cred.cursor?.[pre + key], cur = ck ? Date.parse(ck + (/Z$/.test(ck) ? '' : 'Z')) : NaN;
    const ovl = byIssue && kind === 'inv' ? SEARCH.issueOverlapDays : SEARCH.overlapDays;   // تاريخ الإصدار ممكن يسبق الإرسال بأيام
    let from = isFinite(cur) ? cur - ovl * DAY : Date.parse(String(cred.since) + 'T00:00:00Z') - 2 * 3600000 - (byIssue && kind === 'inv' ? ovl * DAY : 0);
    // (V4.885) استكمال من «تاريخ البداية» في الإعدادات: لو المؤشر موجود بس الفترة من since لسه ما اتقرتش (أو since اتغير) ⇒ نبدأ منها ونمشي لقدّام. التقدم في <rin>:<key>_bf = "since|to" أو "since|done"
    const bfK = pre + key + '_bf', bfV = String(cred.cursor?.[bfK] || ''), bfS = bfV.split('|');
    let bf = false;
    if (byIssue && kind === 'inv' && isFinite(cur) && cred.since && !(bfS[0] === String(cred.since) && bfS[1] === 'done')) {
      const bfFrom = bfS[0] === String(cred.since) && isFinite(Date.parse(bfS[1])) ? Date.parse(bfS[1]) : Date.parse(String(cred.since) + 'T00:00:00Z') - 2 * 3600000;
      if (isFinite(bfFrom) && bfFrom < from) { from = bfFrom; bf = true; }
      else await ctx.rpc('einv_mark', { p: { cursor: { [bfK]: String(cred.since) + '|done' } } });
    }
    let done = true;
    while (from < nowMs) {
      if (S.left() < 20000 || S.calls >= MAX_CALLS - 3) { more = true; done = false; break; }
      const to = Math.min(nowMs, from + SEARCH.windowDays * DAY);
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
        if (r.st === -2) return { N, errs, more, login: false };
        if (kind === 'rcpt' && (r.st === 404 || r.st === 403)) { na = true; break; }   // الشركة مش على منظومة الإيصال ⇒ مش خطأ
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
      await ctx.rpc('einv_mark', { p: { cursor: { [pre + key]: iso(to) + 'Z', ...(bf ? { [bfK]: String(cred.since) + '|' + (to >= nowMs ? 'done' : iso(to) + 'Z') } : {}) } } });   // النافذة اتقرت كاملة ⇒ المؤشر يتقدم
      from = to;
    }
    if (more) break;   // الوقت/النداءات خلصت ⇒ الباقي في التشغيلة الجاية (خطأ في نوع ⇒ نكمّل الأنواع التانية)
  }
  // أكواد الأصناف المسجلة للشركة (EGS) — قراءة بس
  // (649) وضع الشركات: كل كود بيتكتب برقم تسجيل الشركة (rin) · الشركة الواحدة ⇒ من غير rin زي الأول (والقاعدة بتتجاهله لو p2.einv_codes_co موقوف)
  if ((!only || only.includes('code')) && !more && S.left() > 20000) {
    const rows: any[] = []; let pg = 1, total = 1, ok = true; const crin = /^\d{9}:$/.test(pre) ? pre.slice(0, 9) : '';
    do {
      const r = await S.get('/api/v1.0/codetypes/requests/my', { PageSize: SEARCH.codePage, PageNumber: pg });
      if (r.st === -2) return { N, errs, more, login: false };
      if (r.st !== 200) { errs.push('code ' + r.st); ok = false; break; }
      for (const c of rowsOf(r.j)) { const n = normCode(c); if (n.item_code) rows.push(crin ? { ...n, rin: crin } : n); }
      total = Number(r.j?.metadata?.totalPages ?? r.j?.totalPages ?? 1) || 1; pg++;
    } while (pg <= total && pg <= 30 && S.left() > 15000);
    (N.code = N.code || { new: 0, upd: 0, same: 0, read: 0 }).read = rows.length;
    if (rows.length) await ing('code', 'code', rows);
    if (ok) await ctx.rpc('einv_mark', { p: { cursor: { [pre + 'code']: iso(ctx.now()) + 'Z' } } });
  }
  return { N, errs, more, login: true };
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
  try { R = await syncAll(ctx, E, cred, S, Array.isArray(hint?.only) ? hint.only : undefined); }
  catch (e) { R = { N: {}, errs: [String((e as Error)?.message || e).slice(0, 120)], more: false, login: true }; }
  if (R.login && !R.more && !S.failed && fullOn(Array.isArray(hint?.only) ? hint.only : undefined)) {   // (651) التمريرة العميقة بالباقي من الوقت/النداءات
    const rin = String(flowOf(cred).taxpayer_rin || '') || rinsOf(S.s?.at || '')[0] || '';
    try { const D = await deepPass(ctx, S, cred, rin); R.N.full = D.F; R.more = D.more; } catch (e) { R.N.full = { err: 0, x: String((e as Error)?.message || e).slice(0, 80) }; }
  }
  await finishLogin(ctx, S, who);
  const ok = R.login && !R.errs.length;
  if (ok) {
    const tp = S.s?.at ? taxpayerOf(jwtClaims(S.s.at)) : {};
    await ctx.rpc('einv_mark', { p: { st: 'ok', alert: null, ...(Object.keys(tp).length ? { taxpayer: tp } : {}) } });
  }
  await ctx.rpc('einv_run_end', { p_id: id, p_ok: ok, p_n: { ...R.N, more: R.more, calls: S.calls }, p_err: S.failed ? (S.failed.stop || S.failed.err) : R.errs.join(' · ').slice(0, 300), p_ms: ctx.now() - t0 });
  return { ok, n: R.N, more: R.more, calls: S.calls, err: S.failed ? (S.failed.stop || S.failed.err) : (R.errs[0] || ''), msg: S.failed?.stop ? STOP_MSG[S.failed.stop] : undefined };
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
const addN = (agg: any, N: any) => { for (const [k, v] of Object.entries(N || {}) as [string, any][]) { const a = agg[k] = agg[k] || { new: 0, upd: 0, same: 0, read: 0 }; for (const f of ['new', 'upd', 'same', 'read']) a[f] += Number(v?.[f]) || 0; } };

async function runSyncMulti(ctx: Ctx, who: string, hint: any, cred: any, id: any, t0: number) {
  const E = ctx.E || ENVS[cred.env] || ENVS.prod, all = cosOf(cred), st0 = cred.co_st || {};
  // الأقدم مزامنة الأول (لو الوقت خلص الباقي ياخد دوره المرة الجاية) · hint.co = شركة واحدة بس
  const pick = Array.isArray(hint?.cos) && hint.cos.length ? hint.cos.slice(0, 50).map(String) : hint?.co ? [String(hint.co)] : null;   // (V4.888) hint.cos = كذا شركة
  const cos = all.filter((c) => !pick || pick.includes(String(c.rin))).sort((a, b) => String(st0[a.rin]?.at || '').localeCompare(String(st0[b.rin]?.at || '')));
  const only = Array.isArray(hint?.only) ? hint.only : undefined, map = sessMapOf(cred), base = { ...cred };
  const N: any = {}, agg: any = {}, out: any[] = [], coSt: any = {}, errs: string[] = [];
  let calls = 0, more = false, acct: LoginOut | null = null, flow: any = null;
  const deep: { co: Co; S: Session; N: any }[] = [];   // (651) الشركات اللي اتقرت كاملة ⇒ التمريرة العميقة بعد البحث بتاع الكل
  for (const co of cos) {
    if (BUDGET_MS - (ctx.now() - t0) < 30000 || calls >= MAX_CALLS - 5) { more = true; break; }
    const S = coSession(ctx, E, base, co, map, all.length, t0, calls);
    let R: any;
    try { R = await syncAll(ctx, E, base, S, only, co.rin + ':'); }
    catch (e) { R = { N: {}, errs: [String((e as Error)?.message || e).slice(0, 120)], more: false, login: true }; }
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
    const okc = R.login && !R.errs.length;
    N[co.rin] = R.N; addN(agg, R.N);
    coSt[co.rin] = { st: okc ? 'ok' : 'أخطاء في القراءة', ok: okc, n: R.N, ...(okc ? {} : { err: R.errs.join(' · ').slice(0, 300) }) };
    out.push({ rin: co.rin, nm: co.nm, ok: okc, n: R.N, ...(okc ? {} : { err: R.errs[0] || '' }) });
    for (const e of R.errs) errs.push(coName(co) + ': ' + e);
    if (R.more) { more = true; break; }
    if (R.login && fullOn(only)) deep.push({ co, S, N: R.N });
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
  await ctx.rpc('einv_run_end', { p_id: id, p_ok: ok, p_n: { ...agg, co: N, more, calls }, p_err: err, p_ms: ctx.now() - t0 });
  return { ok, n: agg, cos: out, more, calls, err: acct ? err : (errs[0] || ''), msg: acct?.stop ? STOP_MSG[acct.stop] : undefined };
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

// ══ (V4.891) المسودات — قراءة بس من api-portal وقت الطلب (مش بتتخزن في القاعدة) ══
// القائمة: GET /api/v1/documents/drafts?OrderBy=lastModificationDateTimeUtc (زي البوابة) — لو الرد فيه صفحات (metadata) بنكمّل بـ Ps/Pn لحد DRAFT_CAP
// المسودة: GET /api/v1/documents/drafts/{id} ⇒ المستند كامل (بحد DRAFT_MAX حرف — البنود الزيادة بتتقص)
// شكل الرد مش مضمون ⇒ rowsOf + أسماء حقول بأكتر من شكل · لو الشكل غريب بنرجّع/نسجّل أسماء المفاتيح بس (من غير أي قيمة)
export const DRAFT_CAP = 500, DRAFT_PAGES = 10, DRAFT_MAX = 400000;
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
    const seen = new Set<string>(); let pn = 1, ps = 0, bad = '';
    while (pn <= DRAFT_PAGES) {
      const r = await S.get('/api/v1/documents/drafts', pn === 1 ? DRAFT_ORD : { ...DRAFT_ORD, Ps: ps, Pn: pn });
      if (r.st !== 200) { R.err = r.st === -2 ? (S.failed?.co ? 'co' : S.failed?.stop || S.failed?.err || 'login') : r.st === -1 ? 'max-calls' : 'st ' + r.st; if (S.failed?.co) R.msg = String(S.failed.why || '').slice(0, 200); break; }
      const rs = rowsOf(r.j), j = r.j;
      if (!rs.length && j && typeof j === 'object' && !Array.isArray(j) && !['result', 'data', 'items', 'documents', 'value', 'drafts'].some((k) => k in j)) bad = 'top:' + keysOf(j);
      if (!rs.length && Array.isArray(j?.drafts)) rs.push(...j.drafts);
      let noId = 0;
      for (const x of rs) { const n = normDraft(x); if (!n) { noId++; if (!bad) bad = 'row:' + keysOf(x) + (docOf(x) ? ' doc:' + keysOf(docOf(x)) : ''); continue; } if (seen.has(n.id)) continue; seen.add(n.id); if (R.rows.length < DRAFT_CAP) R.rows.push(n); else { R.cap = true; break; } }
      const md = (j && typeof j === 'object' && !Array.isArray(j) && (j.metadata || j.Metadata)) || {};
      const tp = Number(md.totalPages ?? md.TotalPages ?? j?.totalPages ?? NaN), tc = Number(md.totalCount ?? md.TotalCount ?? md.totalItems ?? j?.totalCount ?? NaN);
      if (isFinite(tc)) R.total = tc;
      if (pn === 1) ps = Math.min(Math.max(rs.length, 1), 100);
      const more = rs.length > 0 && !R.cap && ((isFinite(tp) && pn < tp) || (isFinite(tc) && seen.size + noId < tc));
      if (!more) break;
      if (BUDGET_MS - (ctx.now() - t0) < 15000) { R.part = true; break; }
      pn++;
    }
    if (!R.err) R.ok = true;
    if (bad) { R.shape = bad.slice(0, 400); console.log('einv drafts: unexpected shape', R.rin || '-', R.shape); }   // أسماء المفاتيح بس
    if (pn > DRAFT_PAGES && !R.cap) R.part = true;
    calls = S.calls; out.push(R);
    if (c) { if (S.changed) { if (S.s) map[c.rin] = S.s; else delete map[c.rin]; mapCh = true; } if (S.failed && !S.failed.co) { acct = S.failed; break; } }
    else if (S.failed) acct = S.failed;
  }
  if (legacy) await finishLogin(ctx, legacy, who);
  else { if (mapCh) await putMap(ctx, cred, map); if (acct) await markFail(ctx, acct, who); }
  await ctx.rpc('einv_audit_add', { p_who: who, p_act: 'drafts', p_info: { cos: out.map((x) => ({ rin: x.rin, n: x.rows.length, ...(x.err ? { err: x.err } : {}) })) } });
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
  const det = ds.slice(0, 12).map((d: any) => (d && typeof d === 'object' ? { ...(d.code ? { code: String(d.code).slice(0, 40) } : {}), msg: String(d.message || d.error || d.msg || '').slice(0, 300), ...(d.target || d.propertyPath ? { tgt: String(d.target || d.propertyPath).slice(0, 80) } : {}) } : { msg: String(d).slice(0, 300) }));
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
  const t0 = ctx.now(), out: any[] = [], env = String(cred.env || '');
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
      else await link({ id: R.id, iid: R.iid, key: R.key, hash: R.hash, st: op === 'create' ? 'draft' : op === 'update' ? 'updated' : 'deleted', err: '' });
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
