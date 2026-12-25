// Edge Function «app» — V4.602 (المرحلة 2 من الاستقلال عن Apps Script): يقدّم ملف البرنامج (index_web.html) لصفحة GitHub Pages
// بدل تحميله من Apps Script مع كل فتح. نص ثابت مولَّد وقت النشر (tools/build_gas_bundle.mjs ⇒ app_html.mjs) + حقن الإعداد العام فقط:
// رابط Supabase والمفتاح العام (anon — عام بطبيعته كما كان يحقنه doGet) ورابط بوابة Apps Script الاحتياطية. لا أسرار.
//   GET ?v=1  ⇒ {"v":"4.602"}  (رقم الإصدار — صغير، بلا تخزين)
//   GET       ⇒ نص البرنامج (text/plain؛ الغلاف يضعه في إطار srcdoc)
import { APP_HTML, APP_VER } from './app_html.mjs';

const URL_ = Deno.env.get('SUPABASE_URL')!, KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, ANON = Deno.env.get('SUPABASE_ANON_KEY') || '';
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'content-type, apikey, authorization, x-client-info', 'Access-Control-Allow-Methods': 'GET, OPTIONS' };
let EXEC = '', EXEC_AT = 0, PAGE = '', GZ: Uint8Array | null = null;
// 🗜️ (V4.635) ملف البرنامج (≈5 ميجا) يُرسل مضغوطاً gzip (≈0.9 ميجا): كل إصدار جديد كان ينزّله كل مستخدم كاملاً ⇒ أغلب «Egress» بحصة الخطة المجانية
async function gz(txt: string): Promise<Uint8Array> { return new Uint8Array(await new Response(new Blob([txt]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer()); }

async function execUrl(): Promise<string> {
  if (EXEC && Date.now() - EXEC_AT < 600000) return EXEC;
  try {
    const r = await fetch(`${URL_}/rest/v1/gas_props?k=eq.TG_RELAY_EXEC&select=v`, { headers: { apikey: KEY, Authorization: 'Bearer ' + KEY } });
    const j = await r.json(); const v = String((j && j[0] && j[0].v) || '');
    if (/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(v.split('?')[0])) { EXEC = v.split('?')[0]; EXEC_AT = Date.now(); PAGE = ''; }
  } catch { /* يبقى السابق */ }
  return EXEC;
}

// ⬆️ (V4.636) أدنى إصدار مسموح (app_config.app_min_ver — يضبطه المدير بـ«فرض التحديث للجميع») ⇒ الواجهات الأقدم تُحدَّث إلزامياً. يُقرأ كل 3 دقائق.
let MINV = '', MINV_AT = 0;
async function minVer(): Promise<string> {
  if (Date.now() - MINV_AT < 180000) return MINV;
  MINV_AT = Date.now();
  try { const r = await fetch(`${URL_}/rest/v1/app_config?key=eq.app_min_ver&select=value`, { headers: { apikey: KEY, Authorization: 'Bearer ' + KEY } });
    const j = await r.json(); const v = String((j && j[0] && j[0].value && j[0].value.v) || ''); MINV = /^[0-9.]+$/.test(v) ? v : ''; } catch { /* يبقى السابق */ }
  return MINV;
}
// 📴 (V4.961 · الدفعة 7) المفتاح الرئيسي «الرجوع إلى Apps Script» (app_config.p2.as_fallback — 850) للصفحات المستقلة — **من غير** قائمة المستخدمين (as_fallback_users): ?pub=1 عام بلا رمز، وتعداد أسماء المستخدمين علناً ممنوع؛ الصفحة بتقرا حالتها الشخصية عبر ui_cfg_get_u بالرمز (854). المستقلة (portal/custody) عبر ?pub=1. يُقرأ كل 3 دقائق؛ تعذّر القراءة ⇒ مسموح.
let ASFB: { on: boolean } = { on: true }, ASFB_AT = 0;
async function asFb(): Promise<{ on: boolean }> {
  if (Date.now() - ASFB_AT < 180000) return ASFB;
  ASFB_AT = Date.now();
  try { const r = await fetch(`${URL_}/rest/v1/app_config?key=eq.p2&select=value`, { headers: { apikey: KEY, Authorization: 'Bearer ' + KEY } });
    const j = await r.json(); const p2 = (j && j[0] && j[0].value && typeof j[0].value === 'object') ? j[0].value : {};
    const v = p2.as_fallback, on = !(v === false || /^(false|0|off|no)$/i.test(String(v ?? 'true')));
    ASFB = { on }; } catch { /* يبقى السابق */ }
  return ASFB;
}
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
  if (req.method !== 'GET') return new Response('method', { status: 405, headers: cors });
  const u = new URL(req.url);
  if (u.searchParams.has('v')) return new Response(JSON.stringify({ v: APP_VER, min: await minVer() }), { headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  // (V4.612) الإعداد العام فقط (رابط القاعدة + المفتاح العام) للصفحات المستقلة مثل صفحة العهدة
  if (u.searchParams.has('pub')) { const fb = await asFb(); return new Response(JSON.stringify({ url: URL_.replace(/\/+$/, ''), anon: ANON, as_fb: fb.on }), { headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=300' } }); }   // (V4.961) + المفتاح الرئيسي للرجوع إلى Apps Script (850/854) للصفحات المستقلة
  const ex = await execUrl();
  if (!PAGE) {
    const inj = '<script>window.__SUPA_PUB=' + JSON.stringify({ url: URL_.replace(/\/+$/, ''), anon: ANON }).replace(/</g, '\\u003c') + ';window.__AS_EXEC__=' + JSON.stringify(ex) + ';</script>';
    PAGE = APP_HTML.replace('<title>', inj + '<title>'); GZ = null;
  }
  if (/\bgzip\b/.test(req.headers.get('accept-encoding') || '')) {
    try { if (!GZ) GZ = await gz(PAGE);
      return new Response(GZ, { headers: { ...cors, 'Content-Type': 'text/plain; charset=utf-8', 'Content-Encoding': 'gzip', 'Vary': 'Accept-Encoding', 'Cache-Control': 'public, max-age=60', 'X-App-Version': APP_VER } });
    } catch { /* بلا ضغط */ }
  }
  return new Response(PAGE, { headers: { ...cors, 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=60', 'X-App-Version': APP_VER } });
});
