// Edge Function «mscript» — V4.803: تنزيل آخر نسخة من سكربت الموظفين (مسار/التأشيرات) لما البرنامج يبلّغ إن فيه تحديث.
// الرابط: /functions/v1/mscript/<ver>/<tok>/masar-sync-staff.user.js — الرابط بينتهي بـ .user.js علشان Tampermonkey يعرض «Update».
// tok = رمز مرتبط بالنسخة ومفتاح المحطة الحالي (masar_script_get يتحقق منه). السكربت المتنزّل ما فيهوش مفتاح المحطة:
// السكربت المثبّت بيحتفظ بالمفتاح في تخزينه (GM) وبيستخدمه بعد التحديث. مفيش polling: الطلب ده بيحصل بس لما الموظف يدوس «تحديث».
// النشر: supabase functions deploy mscript --no-verify-jwt (آلياً من GitHub Actions).
const URL_ = Deno.env.get('SUPABASE_URL')!, KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const txt = (s: string, status = 200) => new Response(s, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } });
Deno.serve(async (req) => {
  if (req.method !== 'GET') return txt('method', 405);
  const m = new URL(req.url).pathname.match(/\/mscript\/([0-9]{1,3}(?:\.[0-9]{1,3}){1,3})\/([0-9a-f]{32})\/[\w.-]*\.user\.js$/);
  if (!m) return txt('not found', 404);
  try {
    const r = await fetch(`${URL_}/rest/v1/rpc/masar_script_get`, { method: 'POST', headers: { apikey: KEY, Authorization: 'Bearer ' + KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ p_ver: m[1], p_tok: m[2] }) });
    if (!r.ok) return txt('error', 502);
    const body = await r.json();
    if (typeof body !== 'string' || !body) return txt('not found', 404);
    return new Response(body, { status: 200, headers: { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-store' } });
  } catch { return txt('error', 502); }
});
