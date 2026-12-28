// Edge Function «msgf» — V4.810 (549_msg_center.sql): بوابة مرفقات مركز الرسائل لمخزن «msg-att» الخاص.
// ليه دالة: postgres مش مالك storage.objects ⇒ ما ينفعش نعمل سياسات RLS للمخزن الجديد. الدالة بتكتب/تقرا بمفتاح الخدمة،
// لكن بعد تحقق «برمز المستخدم نفسه» (PostgREST بيتحقق من توقيع الـ JWT، ودوال القاعدة بتتحقق من المستخدم النشط وأطراف الرسالة):
//   POST /msgf/up?id=<att>   الجسم = الملف ⇒ msg_att_up_ok(id): مكان صادر للمستخدم في آخر يوم ولسه ما اترفعش ⇒ الحجم = المعلن ≤ 10 ميجا
//                            + أول بايتات الملف لازم تطابق النوع (صور/PDF — من غير SVG/HTML) ⇒ رفع بنوع الملف الموحّد.
//   GET  /msgf/get?id=<att>  ⇒ msg_att_get_ok(id): صاحب الرفع أو طرف في الرسالة ⇒ الملف (تنزيل؛ الواجهة بتعرض جوه المتصفح الأنواع الآمنة بس).
//   GET  /msgf/bmr?id=<تحويل> ⇒ (632) bm_rcpt_get_ok(id): المدير بس ⇒ الإيصال الرسمي PDF من مخزن «bm-rcpt» (بنك مصر).
//   GET  /msgf/bmd?id=<مهمة>&n=<رقم اللقطة> ⇒ (761) bm_dry_shot_ok(id, n): المدير بس ⇒ لقطة «التجربة الجافة» المغطّاة (JPEG) من مخزن «bm-dry».
//   GET  /msgf/mf?b=<مخزن>&p=<مسار> ⇒ (895) mirror_file_ok(b, p): **رمز نسخة الويندوز بس** (دور mirror من mirror_login) ⇒ الملف كما هو لتنزيله على الجهاز (مخازن MF بس) + X-Mf-Size/X-Mf-V.
//                            أي رد خطأ من العملية دي فيه mf:true — ده اللي بيفرّق عند الجهاز «ملف واحد مش موجود» عن «الدالة قديمة وما تعرفش mf».
// مفيش أسرار بتطلع للمتصفح. النشر: supabase functions deploy msgf --no-verify-jwt (التحقق جوه الدالة نفسها).
const URL_ = Deno.env.get('SUPABASE_URL')!, KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, ANON = Deno.env.get('SUPABASE_ANON_KEY') || '';
const MAX = 10485760;
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'content-type, apikey, authorization, x-client-info', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' };
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...cors, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
const enc = (p: string) => p.split('/').map(encodeURIComponent).join('/');

// نداء دالة بالقاعدة «برمز المستخدم» (مش مفتاح الخدمة)
async function asUser(fn: string, body: unknown, auth: string): Promise<{ ok: boolean; status: number; data: any }> {
  const r = await fetch(`${URL_}/rest/v1/rpc/${fn}`, { method: 'POST', headers: { apikey: ANON, Authorization: auth, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const t = await r.text(); let d: any = null; try { d = JSON.parse(t); } catch { /* نص */ }
  return { ok: r.ok, status: r.status, data: d };
}
// نوع الملف من أول بايتاته (صور/PDF بس)
function sniff(b: Uint8Array, len: number): string {
  const s = (i: number, n: number) => String.fromCharCode(...b.slice(i, i + n));
  if (b[0] === 0xFF && b[1] === 0xD8 && b[2] === 0xFF) return 'image/jpeg';
  if (b[0] === 0x89 && s(1, 3) === 'PNG') return 'image/png';
  if (s(0, 4) === 'GIF8') return 'image/gif';
  if (s(0, 5) === '%PDF-') return 'application/pdf';
  if (s(0, 4) === 'RIFF' && s(8, 4) === 'WEBP') return 'image/webp';
  // BMP: «BM» + حجم الملف المكتوب في الترويسة = الحجم الفعلي + بايتات محجوزة صفر (مش مجرد حرفين)
  if (s(0, 2) === 'BM' && (b[2] | (b[3] << 8) | (b[4] << 16) | (b[5] << 24)) >>> 0 === len && b[6] === 0 && b[7] === 0 && b[8] === 0 && b[9] === 0) return 'image/bmp';
  if ((b[0] === 0x49 && b[1] === 0x49 && b[2] === 0x2A && b[3] === 0) || (b[0] === 0x4D && b[1] === 0x4D && b[2] === 0 && b[3] === 0x2A)) return 'image/tiff';
  if (s(4, 4) === 'ftyp') { const br = s(8, 4); if (/^(avif|avis)$/.test(br)) return 'image/avif'; if (/^(heic|heix|hevc|hevx|heim|heis|hevm|hevs)$/.test(br)) return 'image/heic'; if (/^(mif1|msf1|heif)$/.test(br)) return 'image/heif'; }
  return '';
}
const MF = new Set(['bk-att', 'gl-att', 'bm-rcpt', 'msg-att', 'einv-att', 'logos']);   // (895) نفس قايمة mirror_file_ok
const HEIF = new Set(['image/heic', 'image/heif', 'image/avif']);
const sameType = (a: string, b: string) => a === b || (HEIF.has(a) && HEIF.has(b));

// (895) ملف مخزن لنسخة الويندوز: المسار لازم يكون «نضيف» (من غير . أو .. أو مقطع فاضي أو \\ أو حروف تحكم) ⇒ إذن القاعدة برمز الجهاز ⇒ المسار اللي القاعدة رجّعته بالظبط
async function mirrorFile(b: string, p: string, auth: string): Promise<Response> {
  const bad = (error: string, status: number) => json({ ok: false, mf: true, error }, status);
  // deno-lint-ignore no-control-regex
  if (!MF.has(b) || !p || p.length > 500 || /[\\\u0000-\u001f\u007f]/.test(p) || p.split('/').some((s) => s === '' || s === '.' || s === '..')) return bad('path', 400);
  const g = await asUser('mirror_file_ok', { p_bucket: b, p_path: p }, auth);
  if (!g.ok || !g.data || g.data.bucket !== b || g.data.path !== p) return bad((g.data && g.data.message) || 'غير موجود', g.status === 401 ? 401 : g.status === 403 || g.data?.code === '42501' ? 403 : 404);
  const r = await fetch(`${URL_}/storage/v1/object/${b}/${enc(p)}`, { headers: { apikey: KEY, Authorization: 'Bearer ' + KEY } });
  if (!r.ok) { await r.body?.cancel(); return bad('storage ' + r.status, r.status === 400 || r.status === 404 ? 404 : 502); }
  return new Response(r.body, { headers: { ...cors, 'Content-Type': 'application/octet-stream', 'Content-Disposition': 'attachment', 'X-Mf-Size': String(Number(g.data.size) || 0), 'X-Mf-V': String(g.data.v || '').replace(/[^\w.-]/g, ''),
    'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "sandbox; default-src 'none'", 'Cache-Control': 'private, no-store' } });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
  const u = new URL(req.url), op = u.pathname.replace(/\/+$/, '').split('/').pop() || '', id = Number(u.searchParams.get('id') || 0);
  const auth = req.headers.get('authorization') || '';
  if (!/^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(auth) || !ANON) return json({ ok: false, error: 'غير مصرّح' }, 401);
  if (op === 'mf' && req.method === 'GET') {   // (895) تنزيل ملف لنسخة الويندوز — من غير id، فبيتفحص قبل شرطه
    try { return await mirrorFile(u.searchParams.get('b') || '', u.searchParams.get('p') || '', auth); }
    catch (e) { return json({ ok: false, mf: true, error: String((e as Error)?.message || e).slice(0, 200) }, 500); }
  }
  if (!Number.isSafeInteger(id) || id <= 0) return json({ ok: false, error: 'id' }, 400);
  try {
    if (op === 'up' && req.method === 'POST') {
      const g = await asUser('msg_att_up_ok', { p_id: id }, auth);
      if (!g.ok || !g.data || !g.data.path) { await req.body?.cancel(); return json({ ok: false, error: (g.data && g.data.message) || 'غير مسموح' }, g.status === 401 ? 401 : 403); }
      const want = Number(g.data.size);
      // قراءة الجسم كتيار مع قطع فوري أول ما يعدّي الحد (من غير اعتماد على content-length)
      const parts: Uint8Array[] = []; let len = 0;
      if (req.body) { const rd = req.body.getReader();
        for (;;) { const { done, value } = await rd.read(); if (done) break; len += value.length;
          if (len > MAX || len > want) { try { await rd.cancel(); } catch { /* */ } return json({ ok: false, error: 'أكبر من 10 ميجا أو من الحجم المعلن' }, 413); }
          parts.push(value); } }
      if (!len || len !== want) return json({ ok: false, error: 'حجم الملف مش مطابق' }, 400);
      const buf = new Uint8Array(len); { let o = 0; for (const x of parts) { buf.set(x, o); o += x.length; } }
      const real = sniff(buf.subarray(0, 32), len);
      if (!real || !sameType(real, String(g.data.mime))) return json({ ok: false, error: 'المرفقات صور أو PDF بس' }, 415);
      const r = await fetch(`${URL_}/storage/v1/object/msg-att/${enc(String(g.data.path))}`, { method: 'POST', headers: { apikey: KEY, Authorization: 'Bearer ' + KEY, 'Content-Type': String(g.data.mime), 'x-upsert': 'false' }, body: buf });
      if (!r.ok) { await r.body?.cancel(); return json({ ok: false, error: 'storage ' + r.status }, 502); }
      await r.body?.cancel();
      return json({ ok: true });
    }
    if (op === 'get' && req.method === 'GET') {
      const g = await asUser('msg_att_get_ok', { p_id: id }, auth);
      if (!g.ok || !g.data || !g.data.path) return json({ ok: false, error: (g.data && g.data.message) || 'غير موجود' }, g.status === 401 ? 401 : 404);
      const r = await fetch(`${URL_}/storage/v1/object/msg-att/${enc(String(g.data.path))}`, { headers: { apikey: KEY, Authorization: 'Bearer ' + KEY } });
      if (!r.ok) { await r.body?.cancel(); return json({ ok: false, error: 'storage ' + r.status }, r.status === 400 || r.status === 404 ? 404 : 502); }
      return new Response(r.body, { headers: { ...cors, 'Content-Type': 'application/octet-stream', 'Content-Disposition': "attachment; filename*=UTF-8''" + encodeURIComponent(String(g.data.name || 'file')),
        'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "sandbox; default-src 'none'", 'Cache-Control': 'private, no-store' } });
    }
    if (op === 'bmr' && req.method === 'GET') {   // (632) إيصال بنك مصر الرسمي — نفس نمط get بمخزن تاني
      const g = await asUser('bm_rcpt_get_ok', { p_id: id }, auth);
      if (!g.ok || !g.data || !g.data.path) return json({ ok: false, error: (g.data && g.data.message) || 'غير موجود' }, g.status === 401 ? 401 : 404);
      const r = await fetch(`${URL_}/storage/v1/object/bm-rcpt/${enc(String(g.data.path))}`, { headers: { apikey: KEY, Authorization: 'Bearer ' + KEY } });
      if (!r.ok) { await r.body?.cancel(); return json({ ok: false, error: 'storage ' + r.status }, r.status === 400 || r.status === 404 ? 404 : 502); }
      return new Response(r.body, { headers: { ...cors, 'Content-Type': 'application/octet-stream', 'Content-Disposition': "attachment; filename*=UTF-8''receipt.pdf",
        'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "sandbox; default-src 'none'", 'Cache-Control': 'private, no-store' } });
    }
    if (op === 'bmd' && req.method === 'GET') {   // (761) لقطة التجربة الجافة — نفس نمط bmr بمخزن تاني
      const n = Number(u.searchParams.get('n') ?? -1);
      if (!Number.isInteger(n) || n < 0 || n > 20) return json({ ok: false, error: 'n' }, 400);
      const g = await asUser('bm_dry_shot_ok', { p_job: id, p_n: n }, auth);
      if (!g.ok || !g.data || !g.data.path) return json({ ok: false, error: (g.data && g.data.message) || 'غير موجود' }, g.status === 401 ? 401 : 404);
      const r = await fetch(`${URL_}/storage/v1/object/bm-dry/${enc(String(g.data.path))}`, { headers: { apikey: KEY, Authorization: 'Bearer ' + KEY } });
      if (!r.ok) { await r.body?.cancel(); return json({ ok: false, error: 'storage ' + r.status }, r.status === 400 || r.status === 404 ? 404 : 502); }
      return new Response(r.body, { headers: { ...cors, 'Content-Type': 'application/octet-stream', 'Content-Disposition': "attachment; filename*=UTF-8''dry.jpg",
        'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "sandbox; default-src 'none'", 'Cache-Control': 'private, no-store' } });
    }
    return json({ ok: false, error: 'not found' }, 404);
  } catch (e) { return json({ ok: false, error: String((e as Error)?.message || e).slice(0, 200) }, 500); }
});
