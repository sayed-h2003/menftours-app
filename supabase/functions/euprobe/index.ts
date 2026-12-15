// Edge Function «euprobe» — اختبار وصول لبوابة العمرة المصرية (مرحلة 0، قرار المالك 10/12).
// بيفتح صفحة الدخول العامة بس (GET) — من غير أي حساب ولا كلمة سر ولا بيانات — ويرجّع «شكل» الرد:
// الحالة، الوقت، النوع، الحجم، أسماء الكوكيز (من غير قيم)، وهل فيه نموذج دخول/توكن CSRF/كود تحقق.
// مش proxy: الرابط ثابت في الكود ومفيش أي مدخلات من الطلب. مقفولة بتوكن عشوائي (EUPROBE_TOK) بيتغير كل تشغيل.
// النشر والتشغيل من workflow «Portal probe» بعد موافقة المالك فقط.
const KEY = Deno.env.get('EUPROBE_TOK') || '';   // توكن عشوائي بيتولّد في الـworkflow كل تشغيل (secret للدالة)
const TARGETS = ['https://tourism.egyptumrah.com/uh/auth/Login', 'https://tourism.egyptumrah.com/'];
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

async function one(u: string) {
  const t0 = Date.now(), ac = new AbortController(), tm = setTimeout(() => ac.abort(), 20000);
  try {
    const r = await fetch(u, { headers: { 'User-Agent': UA, 'Accept': 'text/html', 'Accept-Language': 'ar,en;q=0.8' }, redirect: 'follow', signal: ac.signal });
    const body = await r.text();
    const ck: string[] = []; r.headers.forEach((v, k) => { if (k.toLowerCase() === 'set-cookie') v.split(/,(?=\s*[^;,=\s]+=)/).forEach((c) => ck.push(c.split('=')[0].trim())); });
    return {
      url: u.replace(/^https:\/\/[^/]+/, ''), st: r.status, ms: Date.now() - t0, final: new URL(r.url).pathname, ct: (r.headers.get('content-type') || '').split(';')[0],
      bytes: body.length, server: r.headers.get('server') || '', poweredBy: r.headers.get('x-powered-by') || '', cookieNames: ck.slice(0, 10),
      form: /<form[^>]*method=["']?post/i.test(body), passwordField: /type=["']?password/i.test(body), csrf: /name=["']?(_token|__RequestVerificationToken|csrf)/i.test(body) || /csrf-token/i.test(body),
      captcha: /captcha|recaptcha|hcaptcha|turnstile/i.test(body), cloudflare: /cf-ray|cloudflare|challenge-platform/i.test(body) || !!r.headers.get('cf-ray'),
      blockedHint: /access denied|forbidden|not available in your (country|region)|blocked/i.test(body),
    };
  } catch (e) { return { url: u.replace(/^https:\/\/[^/]+/, ''), err: (String((e as Error)?.name || '') + ': ' + String((e as Error)?.message || e)).replace(/\d+\.\d+\.\d+\.\d+/g, '#.#.#.#').slice(0, 160), ms: Date.now() - t0 }; }
  finally { clearTimeout(tm); }
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ err: 'method' }, 405);
  if (KEY.length < 32 || (req.headers.get('x-probe-tok') || '') !== KEY) return json({ err: 'auth' }, 401);
  const out = [];
  for (const u of TARGETS) { out.push(await one(u)); await new Promise((r) => setTimeout(r, 1500)); }
  return json({ ok: true, region: Deno.env.get('SB_REGION') || Deno.env.get('DENO_REGION') || '', at: new Date().toISOString(), out });
});
