// Edge Function «gas» — V4.445: تشغيل دوال Apps Script (نفس ملفات .gs) فوق Postgres بلا Apps Script.
// النشر:  node tools/build_gas_bundle.mjs && supabase functions deploy gas --no-verify-jwt
// الأسرار: APP_JWT_SECRET (نفس login) · ALLOWED_ORIGIN اختياري. SUPABASE_URL/SUPABASE_SERVICE_ROLE_KEY تلقائيان.
// الطلب: POST {fn, args} + Authorization: Bearer <JWT البرنامج>. الرد: {ok, d} أو {ok:false, error, unsupported}.
import { GasSession } from './runtime.mjs';
import { SRC, SRC_H, SRC_AV } from './bundle.mjs';
import { WEB_RT, RT_H } from './web_rt.mjs';
const MV900 = /function _fm900Held_\(/.test(SRC) ? 900 : 0;

const URL_ = Deno.env.get('SUPABASE_URL')!, KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const origin = Deno.env.get('ALLOWED_ORIGIN') || '*';
const cors = { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Headers': 'content-type, authorization, apikey, x-client-info', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Vary': 'Origin' };
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const H = { apikey: KEY, Authorization: 'Bearer ' + KEY, 'Content-Type': 'application/json' };
const SHARED_CACHE = new Map(), SNAP_CACHE = new Map();   // ذاكرة العامل بين الطلبات
// (V4.943) المهام المجدولة بلا جلسة ما تتناديش من مستخدم (نفس قائمة _apiHook_ في Code.gs)
const JOB_DENY = /^(supaCron|AutoOpen$|purgeShareTempFolder$|syncCustodySheets$|drainTelegramQueue$|sendArrivalAlerts$|sendTelegramArrivalAlerts$)|(Cron|CronClose|Tick|Job)$/;
const DENY = /^(do(Get|Post)|onOpen|onEdit|store(Cutover|Rollback)|supa(Sync|Write|Issue)|gl(StoreCutover|ShadowSync)|mg[A-Z]|setup|install|uninstall)/i, DENY_X = /^(login|logout|checkSession|hbSsoLogin|hbSupaToken)$/, CRON_FNS = /^(supaCronTick|supaCronGl)$/;

async function db(fn: string, args: Record<string, unknown>) {
  const r = await fetch(`${URL_}/rest/v1/rpc/${fn}`, { method: 'POST', headers: H, body: JSON.stringify(args || {}) });
  const t = await r.text();
  if (!r.ok) throw new Error(`GAS_EDGE: ${fn} (${r.status}) ${t.slice(0, 300)}`);
  return t ? JSON.parse(t) : null;
}
// الإعدادات مع إعادة المحاولة (تعثّر عابر بالقاعدة كان يُردّ «ممنوع» فيُحسب فشلاً ويفتح القاطع)
async function propsRetry(): Promise<Record<string, string> | null> {
  for (let i = 0; i < 3; i++) { try { const p = await db('gas_props_all', {}); if (p && typeof p === 'object') return p; } catch { /* يعاد */ } await new Promise((r) => setTimeout(r, 250 * (i + 1))); }
  return null;
}
async function http(q: { m: string; p: string; b?: unknown; pref?: string }) {
  const h: Record<string, string> = { ...H }; if (q.pref) h.Prefer = q.pref;
  const r = await fetch(`${URL_}/rest/v1/${q.p}`, { method: q.m.toUpperCase(), headers: h, body: q.b === undefined || q.b === null ? undefined : JSON.stringify(q.b) });
  return { code: r.status, text: await r.text() };
}
/* 🖨️ (V4.568) محوّل المستندات (HTML ⇒ PDF نصّي / صورة PNG عالية الدقة) — مستقل عن حصص Google:
   ① محوّل خارجي يُختار بأسرار الدالة (Edge Function secrets):
        RENDER_KIND=cloudflare + CF_ACCOUNT_ID + CF_API_TOKEN            (Cloudflare Browser Rendering REST — بلا خادم تنشره)
        RENDER_KIND=gotenberg  + RENDER_URL [+ RENDER_USER/RENDER_PASS]   (حاوية Gotenberg على Render/Koyeb…)
      اختياري: RENDER_CF_BASE (مسار المنتج إن تغيّر اسمه) · RENDER_PNG_WIDTH (عرض الصفحة بالبكسل، افتراضي 900) · RENDER_PNG_SCALE (افتراضي 3).
   ② احتياطاً: محوّل Google (Apps Script ?conv=1) كما في 4.567.   القالب نفسه بلا تغيير؛ يُضاف رابط خطَّي Tajawal/Cairo إن لم يكن بالقالب. */
const FONT_LINK = '<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link href="https://fonts.googleapis.com/css2?family=Tajawal:wght@400;500;700;800&family=Cairo:wght@400;600;700;800&display=swap" rel="stylesheet">';
function withFonts(html: string): string {
  let h = String(html || '');
  if (!/<html[\s>]/i.test(h)) h = '<!DOCTYPE html><html dir="rtl" lang="ar"><head><meta charset="utf-8"></head><body>' + h + '</body></html>';
  if (/fonts\.googleapis\.com\/css/i.test(h)) return h;
  return /<head[^>]*>/i.test(h) ? h.replace(/<head[^>]*>/i, (m) => m + FONT_LINK) : h.replace(/<html[^>]*>/i, (m) => m + '<head>' + FONT_LINK + '</head>');
}
const b64of = (u8: Uint8Array) => { let bin = ''; for (let i = 0; i < u8.length; i += 0x8000) bin += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(bin); };
async function fetchT(url: string, init: RequestInit, ms: number): Promise<Response> { const c = new AbortController(), t = setTimeout(() => c.abort(), ms); try { return await fetch(url, { ...init, signal: c.signal }); } finally { clearTimeout(t); } }
async function renderExternal(q: { as: string; html?: string; name?: string }): Promise<{ b64: string; ct: string; via: string } | { err: string } | null> {
  const kind = (Deno.env.get('RENDER_KIND') || '').trim().toLowerCase(); if (!kind || !q.html) return null;
  const html = withFonts(q.html), png = q.as === 'png', W = Math.max(600, +(Deno.env.get('RENDER_PNG_WIDTH') || 900) || 900), SC = Math.min(4, Math.max(1, +(Deno.env.get('RENDER_PNG_SCALE') || 3) || 3));
  const land = /@page\s*\{[^}]*landscape/i.test(html);
  try {
    if (kind === 'cloudflare') {
      const acc = (Deno.env.get('CF_ACCOUNT_ID') || '').trim(), tok = (Deno.env.get('CF_API_TOKEN') || '').trim(); if (!acc || !tok) return { err: 'cloudflare: CF_ACCOUNT_ID/CF_API_TOKEN غير مضبوطين' };
      const base = 'https://api.cloudflare.com/client/v4/accounts/' + acc + '/' + ((Deno.env.get('RENDER_CF_BASE') || 'browser-rendering').replace(/^\/+|\/+$/g, '')) + '/';
      const body = png ? { html, viewport: { width: land ? Math.round(W * 1.414) : W, height: 1200, deviceScaleFactor: SC }, screenshotOptions: { fullPage: true, type: 'png' }, gotoOptions: { waitUntil: 'networkidle0', timeout: 30000 } }
                       : { html, pdfOptions: { format: 'a4', landscape: land, printBackground: true, preferCSSPageSize: true }, gotoOptions: { waitUntil: 'networkidle0', timeout: 30000 } };
      let last = '';
      for (let i = 0; i < 3; i++) {   // الخطة المجانية تحدّ معدل الطلبات ⇒ 429 يُعاد بعد مهلة قصيرة
        const r = await fetchT(base + (png ? 'screenshot' : 'pdf'), { method: 'POST', headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }, 45000);
        const ct = String(r.headers.get('content-type') || '');
        if (r.ok && !/json/i.test(ct)) { const u8 = new Uint8Array(await r.arrayBuffer()); if (u8.length > 800) return { b64: b64of(u8), ct: png ? 'image/png' : 'application/pdf', via: 'cloudflare' }; last = 'ملف فارغ'; }
        else { last = r.status + ' ' + (await r.text()).slice(0, 160); if (r.status !== 429 && r.status < 500) break; }
        await new Promise((x) => setTimeout(x, 4000 + i * 4000));
      }
      return { err: 'cloudflare: ' + last };
    }
    if (kind === 'gotenberg') {
      const url = (Deno.env.get('RENDER_URL') || '').trim().replace(/\/+$/, ''); if (!/^https:\/\//.test(url)) return { err: 'gotenberg: RENDER_URL غير مضبوط' };
      // الصورة: Gotenberg يلتقط بمقياس 1 ⇒ نكبّر الصفحة نفسها (zoom) ونوسّع النافذة بالنسبة نفسها فتخرج بدقة عالية
      const doc = png ? html.replace(/<\/head>/i, '<style>html{zoom:' + SC + '}</style></head>') : html;
      const fd = new FormData(); fd.append('files', new Blob([doc], { type: 'text/html' }), 'index.html'); fd.append('waitDelay', '1s'); fd.append('skipNetworkIdleEvent', 'false');
      if (png) { fd.append('format', 'png'); fd.append('width', String((land ? Math.round(W * 1.414) : W) * SC)); fd.append('height', String(1200 * SC)); fd.append('clip', 'false'); fd.append('optimizeForSpeed', 'false'); }
      else { fd.append('preferCssPageSize', 'true'); fd.append('printBackground', 'true'); fd.append('paperWidth', '8.27'); fd.append('paperHeight', '11.7'); fd.append('landscape', String(land)); }
      const h: Record<string, string> = {}, u = Deno.env.get('RENDER_USER') || '', pw = Deno.env.get('RENDER_PASS') || ''; if (u) h.Authorization = 'Basic ' + btoa(u + ':' + pw);
      const r = await fetchT(url + '/forms/chromium/' + (png ? 'screenshot' : 'convert') + '/html', { method: 'POST', headers: h, body: fd }, 75000);   // مهلة أطول: الحاوية المجانية تنام وتحتاج إقلاعاً
      if (!r.ok) return { err: 'gotenberg: ' + r.status + ' ' + (await r.text()).slice(0, 160) };
      const u8 = new Uint8Array(await r.arrayBuffer()); if (u8.length < 800) return { err: 'gotenberg: ملف فارغ' };
      return { b64: b64of(u8), ct: png ? 'image/png' : 'application/pdf', via: 'gotenberg' };
    }
    return { err: 'RENDER_KIND غير معروف: ' + kind };
  } catch (x) { return { err: kind + ': ' + String((x as Error)?.message || x).slice(0, 160) }; }
}
// المحوّل الاحتياطي (Google عبر Apps Script) — كما في 4.567
async function renderGoogle(q: { as: string; html?: string; pdfB64?: string; name?: string }): Promise<{ b64: string; ct: string; via: string } | { err: string }> {
  const P = (await propsRetry()) || {}, u = String(P.TG_RELAY_EXEC || ''), sec = P.TG_RELAY_SECRET;
  if (!/^https:\/\/script\.google\.com\//.test(u) || !sec) return { err: 'google: غير مهيّأ' };
  try {
    const png = q.as === 'png';
    const r = await fetchT(u.split('?')[0] + '?conv=1', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ as: q.as, mode: png ? 'thumb' : undefined, via: 'sb', name: q.name || '', html: q.html, pdfB64: q.pdfB64, s: sec }) }, png ? 60000 : 45000);
    const t = await r.text(); let j: any = null; try { j = JSON.parse(t); } catch { return { err: 'google: ' + r.status + ' ' + t.slice(0, 100).replace(/\s+/g, ' ') }; }
    // 🖼️ (V4.569) صورة FHD من مصغّرة الدرايف: الدالة تجلبها بنفسها (لا حصة UrlFetch بحساب Google). المصغّرة تتجهّز خلال ثوانٍ ⇒ إعادة محاولات قصيرة
    if (png && j && j.ok && j.thumb) {
      const W = Math.max(1280, +(Deno.env.get('RENDER_PNG_WIDTH') || 1920) || 1920), urls: string[] = [];
      if (j.link) urls.push(String(j.link).replace(/=s\d+(-[a-z0-9-]+)?$/i, '') + '=w' + W);
      urls.push('https://drive.google.com/thumbnail?id=' + encodeURIComponent(j.thumb) + '&sz=w' + W);
      let last = '';
      for (let i = 0; i < 8; i++) {
        for (const tu of urls) {
          try { const im = await fetchT(tu, { redirect: 'follow' }, 15000), ct = String(im.headers.get('content-type') || '');
            if (im.ok && /^image\//i.test(ct)) { const u8 = new Uint8Array(await im.arrayBuffer()); if (u8.length > 15000) return { b64: b64of(u8), ct, via: 'google-thumb' }; last = 'صغيرة ' + u8.length; }
            else { last = im.status + ' ' + ct.slice(0, 20); await im.body?.cancel(); }
          } catch (x) { last = String((x as Error)?.message || x).slice(0, 60); }
        }
        await new Promise((x) => setTimeout(x, i < 3 ? 1500 : 2500));
      }
      return { err: 'google-thumb: المصغّرة لم تجهز (' + last + ')' };
    }
    if (j && j.ok && j.sb) { const f = await fetchT(`${URL_}/storage/v1/object/bk-att/${j.sb}`, { headers: { Authorization: 'Bearer ' + KEY, apikey: KEY } }, 30000); if (!f.ok) return { err: 'google: storage ' + f.status }; return { b64: b64of(new Uint8Array(await f.arrayBuffer())), ct: j.ct || 'application/pdf', via: 'google' }; }
    if (j && j.ok && j.b64) return { b64: j.b64, ct: j.ct || 'application/pdf', via: 'google' };
    return { err: 'google: ' + String((j && j.error) || t).slice(0, 160) };
  } catch (x) { return { err: 'google: ' + String((x as Error)?.message || x).slice(0, 120) }; }
}
/* 🧵 (V4.961 · ملف 853) طابور التحويل الداخلي — بديل Apps Script لنسخة السحابة من غير أي ارتباط خارجي (قرار المالك 25/12: لا GitHub ولا خدمة عرض): المستند يتسجّل في render_jobs
   والعامل الوحيد = برنامج الويندوز 0.3.8 (المدير فاتح «خدمة التحويل للسحابة» — بيسأل render_take كل 5 ث ⇒ عادةً 2–6 ث). مفيش جهاز حي (نبضة pc: خلال 45 ث) ⇒ {skip} فوراً ⇒ المسار
   القديم تحت (RENDER_KIND ⇒ Apps Script ?conv=1) من غير انتظار — لحد ما يتبني مولّد PDF بالكود جوه القاعدة/الدوال (مرحلة لاحقة).
   الملف بيترفع من الجهاز برابط موقّع للمخزن الخاص render-tmp (مسار render/<id>.<ext>؛ من غير أي مفتاح عند الجهاز، ومن غير أي سياسة للمتصفح) وبيتقرا هنا ثم يتمسح؛ وكنس كل ساعة لأي ملف أقدم من يومين.
   المستخدم المستني: انتظار RENDER_Q_WAIT (25 ث) ⇒ إلغاء ثم المسار القديم. البوت (bg): الميزانية كلها ≤ 40 ث (مهلة tg 100 ث وقفل gas_lease 60 ث) — 25 ث ⇒ 202 {queued,id} ⇒ إعادة فحص واحدة
   ≤ 15 ث (ومع قفل __LEASE_OWNER: 20 + 10 ≤ 30 ث) ⇒ لو ما خلصش: runtime.convert بيعيد الطلب الأصلي بـ noq:true ⇒ المسار القديم. ملاحظات مرة/ساعة لكل نوع في diag_kv.render_q_note_<kind>.
   render_enqueue مش موجودة (404 — الملف 853 لسه ما اتطبّقش) ⇒ الطابور يتعتبر مقفول ساعة في ذاكرة العامل. الإيقاف: p2.render_q = false ⇒ سلوك النهاردة بالظبط. مفيش HTML في أي سجل. */
const RQ_BUCKET = 'render-tmp'; let RQ_NOTE_AT: Record<string, number> = {}, RQ_SWEEP = 0, RQ_OFF_UNTIL = 0;
function rqNote(kind: string, extra = '') {
  const now = Date.now(); if (now - (RQ_NOTE_AT[kind] || 0) < 3600000) return; RQ_NOTE_AT[kind] = now;
  console.log('render_q {' + kind + '}', extra.slice(0, 120));
  db('diag_kv_put', { p_k: 'render_q_note_' + kind.replace(/[^a-z0-9_]/gi, '').slice(0, 20), p_v: { at: new Date().toISOString(), note: extra.slice(0, 80) } }).catch(() => {});
}
const rqObj = (p: string) => `${URL_}/storage/v1/object/${RQ_BUCKET}/${p.split('/').map(encodeURIComponent).join('/')}`;
async function rqSign(path: string): Promise<string | null> {
  const r = await fetchT(`${URL_}/storage/v1/object/upload/sign/${RQ_BUCKET}/${path.split('/').map(encodeURIComponent).join('/')}`, { method: 'POST', headers: { Authorization: 'Bearer ' + KEY, apikey: KEY, 'Content-Type': 'application/json' }, body: '{}' }, 10000);
  const j: any = await r.json().catch(() => null);
  if (!r.ok || !j || !j.url) return null;
  return `${URL_}/storage/v1${String(j.url).startsWith('/') ? '' : '/'}${j.url}`;
}
// كنس المخزن (مرة كل ساعة لكل عامل): ملفات render/ الأقدم من يومين — الطالب اللي رجع للمسار القديم وسابها، أو ملف ما اتقراش
async function rqSweep() {
  if (Date.now() - RQ_SWEEP < 3600000) return; RQ_SWEEP = Date.now();
  try {
    const r = await fetchT(`${URL_}/storage/v1/object/list/${RQ_BUCKET}`, { method: 'POST', headers: { Authorization: 'Bearer ' + KEY, apikey: KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ prefix: 'render/', limit: 100, sortBy: { column: 'created_at', order: 'asc' } }) }, 15000);
    const l: any = await r.json().catch(() => null); if (!r.ok || !Array.isArray(l)) return;
    const old = l.filter((o: any) => o && o.name && Date.parse(o.created_at || '') < Date.now() - 2 * 86400000).map((o: any) => 'render/' + o.name).slice(0, 100);
    if (old.length) await fetchT(`${URL_}/storage/v1/object/${RQ_BUCKET}`, { method: 'DELETE', headers: { Authorization: 'Bearer ' + KEY, apikey: KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ prefixes: old }) }, 20000).then((x) => x.body?.cancel());
  } catch { /* كنس بس */ }
}
async function rqWait(id: string, ms: number): Promise<any> {
  const t1 = Date.now() + ms; let last: any = { status: 'queued' };
  for (let i = 0; Date.now() < t1; i++) {
    await new Promise((x) => setTimeout(x, Math.min(i === 0 ? 700 : 1000, Math.max(50, t1 - Date.now()))));
    last = await db('render_wait', { p_id: id }).catch(() => last);
    if (last && (last.status === 'done' || last.status === 'failed' || last.status === 'missing')) break;
  }
  return last || { status: 'queued' };
}
// الملف من المخزن ثم مسحه (fire-and-forget)
async function rqFetch(w: any): Promise<{ b64: string; ct: string; via: string } | { err: string }> {
  const path = String(w.path || ''); if (!/^render\/[0-9a-f-]{36}\.(pdf|png)$/.test(path)) return { err: 'queue: مسار غير صالح' };
  const f = await fetchT(rqObj(path), { headers: { Authorization: 'Bearer ' + KEY, apikey: KEY } }, 30000);
  if (!f.ok) { await f.body?.cancel(); return { err: 'queue: storage ' + f.status }; }
  const u8 = new Uint8Array(await f.arrayBuffer());
  fetchT(rqObj(path), { method: 'DELETE', headers: { Authorization: 'Bearer ' + KEY, apikey: KEY } }, 15000).then((x) => x.body?.cancel()).catch(() => {});
  if (u8.length < 800) return { err: 'queue: ملف فارغ' };
  return { b64: b64of(u8), ct: path.endsWith('.png') ? 'image/png' : 'application/pdf', via: 'queue:' + String(w.worker || '').slice(0, 40) };
}
// النتيجة بعد الانتظار: ملف · {queued} للخلفية (فحص واحد بعدها) · {err} ⇒ المسار القديم (والوظيفة تتلغي لو لسه منتظرة)
async function rqAfter(id: string, w: any, bg: boolean, last: boolean): Promise<{ b64: string; ct: string; via: string } | { queued: true; id: string } | { err: string }> {
  if (w && w.status === 'done') return rqFetch(w);
  if (w && w.status === 'failed') return { err: 'queue: ' + String(w.err || 'failed').slice(0, 100) };
  if (w && w.status === 'missing') return { err: 'queue: الوظيفة اختفت' };
  if (bg && !last) return { queued: true, id };
  db('render_cancel', { p_id: id }).catch(() => {});
  return { err: 'queue: مفيش جهاز خلّص في الوقت (' + String(w && w.status || '?') + ')' };
}
const rqSec = (k: string, d: number) => Math.max(3, +(Deno.env.get(k) || d) || d) * 1000;
async function renderQueue(q: { as: string; html?: string; name?: string; bg?: boolean; lease?: boolean; noq?: boolean }): Promise<{ b64: string; ct: string; via: string } | { queued: true; id: string } | { err: string } | null> {
  if (!q.html || q.noq) return null;   // pdfB64 ⇒ صورة (نادر) مش في الطابور · noq: البوت رجع بعد ما الطابور ما خلّصش ⇒ المسار القديم مباشرة
  if (Date.now() < RQ_OFF_UNTIL) return null;
  const on = await db('p2_edge_on', { p_key: 'render_q' }).then((v) => v === true).catch(() => false); if (!on) return null;
  const bg = !!q.bg, png = q.as === 'png';
  let pr: any;
  try { pr = await db('render_enqueue', { p: { probe: true, bg } }); }
  catch (x) { const m = String((x as Error)?.message || x); if (/\(404\)|PGRST202|Could not find the function/i.test(m)) { RQ_OFF_UNTIL = Date.now() + 3600000; rqNote('nofn', m.slice(0, 80)); return null; } return { err: 'queue: ' + m.slice(0, 120) }; }
  if (!pr || pr.off) return null;
  if (pr.skip) { rqNote('noworker', 'seen_s=' + pr.seen_s); return null; }
  try {
    const id = crypto.randomUUID(), path = 'render/' + id + (png ? '.png' : '.pdf'), up = await rqSign(path);
    if (!up) return { err: 'queue: تعذّر رابط الرفع' };
    const html = withFonts(q.html), W = Math.max(600, +(Deno.env.get('RENDER_PNG_WIDTH') || 900) || 900), SC = Math.min(4, Math.max(1, +(Deno.env.get('RENDER_PNG_SCALE') || 3) || 3)), land = /@page\s*\{[^}]*landscape/i.test(html);
    const en = await db('render_enqueue', { p: { id, kind: png ? 'png' : 'pdf', html, name: String(q.name || '').slice(0, 120), opts: { w: W, sc: SC, land, up, src: bg ? 'bot' : 'ui' }, bg } });
    if (!en || !en.id) return en && (en.off || en.skip) ? null : { err: 'queue: ' + JSON.stringify(en || null).slice(0, 80) };
    rqSweep();
    // الميزانية: مستخدم 25 ث · بوت 25 ث (أو 20 ث وهو ماسك قفل gas_lease) ثم فحص واحد في renderQueueWait
    const w = await rqWait(id, bg ? Math.min(rqSec('RENDER_Q_WAIT', 25), q.lease ? 20000 : 25000) : rqSec('RENDER_Q_WAIT', 25));
    return rqAfter(id, w, bg, false);
  } catch (x) { return { err: 'queue: ' + String((x as Error)?.message || x).slice(0, 120) }; }
}
// البوت بيعيد الفحص مرة واحدة (runtime.convert): {wait: id, lease} ⇒ ملف · 502 (وبعدها runtime بيعيد الطلب الأصلي بـ noq)
async function renderQueueWait(id: string, lease: boolean) {
  if (!/^[0-9a-f-]{36}$/.test(id)) return { code: 400, text: 'bad id', ct: 'text/plain' };
  const w = await rqWait(id, Math.min(rqSec('RENDER_Q_WAIT_BG', 15), lease ? 10000 : 15000));
  const r = await rqAfter(id, w, true, true);
  if ('b64' in r) return { code: 200, b64: r.b64, ct: r.ct, name: r.via };
  return { code: 502, text: 'err' in r ? r.err : 'queue', ct: 'text/plain' };
}
// 🧾 (V4.962) مولّد PDF/PNG بالكود داخل الدالة (supabase/functions/_shared/pdfgen — pdf-lib + fontkit + مرسِّم خاص، بلا HTML/Chromium/خدمة خارجية):
//   للبوتات بس (bg) ولما الطلب شايل doc:{type,data} (tgDocHint_ في .gs). مفتاح p2.pdfgen (الافتراضي شغّال). أي خطأ ⇒ ملاحظة diag_kv pdfgen_<type> ⇒ السلسلة القديمة كما هي.
let PDFGEN: Promise<any> | null = null, PDFGEN_OFF_UNTIL = 0;
const pdfgenMod = () => (PDFGEN ||= import('../_shared/pdfgen/index.mjs').catch((x) => { PDFGEN = null; throw x; }));
async function renderPdfgen(q: { as: string; bg?: boolean; doc?: { type?: string; data?: unknown; png?: string } }): Promise<{ b64: string; ct: string; via: string } | { err: string } | null> {
  const type = q.doc && typeof q.doc === 'object' ? String(q.doc.type || '') : '';
  if (!q.bg || !type || !/^[a-z_]{2,30}$/.test(type) || Date.now() < PDFGEN_OFF_UNTIL) return null;
  const on = await db('p2_edge_on', { p_key: 'pdfgen' }).then((v) => v === true).catch(() => false); if (!on) return null;
  const t0 = Date.now();
  try {
    const m = await pdfgenMod(); if (!m.TYPES.includes(type)) return null;
    const r = await m.render(q.doc, q.as === 'png' ? 'png' : 'pdf', { dpi: +(Deno.env.get('PDFGEN_PNG_DPI') || 200) || 200 });
    return { b64: b64of(r.bytes), ct: r.ct, via: 'pdfgen:' + type + ' p' + r.pages + ' ' + r.ms + 'ms' };
  } catch (x) {
    const m = String((x as Error)?.message || x).slice(0, 160); if (/Module not found|Cannot find module|import/i.test(m)) PDFGEN_OFF_UNTIL = Date.now() + 3600000;
    db('diag_kv_put', { p_k: 'pdfgen_' + type, p_v: { err: m, as: q.as, ms: Date.now() - t0, at: new Date().toISOString() } }).catch(() => {});
    return { err: 'pdfgen: ' + m };
  }
}
async function renderDoc(q: { as: string; html?: string; pdfB64?: string; name?: string; bg?: boolean; lease?: boolean; noq?: boolean; doc?: { type?: string; data?: unknown; png?: string } }) {
  const errs: string[] = [];
  // (V4.962) أولاً للبوتات: المولّد بالكود لو فيه بيانات مستند — تعذّر ⇒ السلسلة تحت كما هي
  const pg = await renderPdfgen(q);
  if (pg && 'b64' in pg) return { code: 200, b64: pg.b64, ct: pg.ct, name: pg.via };
  if (pg && 'err' in pg) errs.push(pg.err);
  // (V4.961 · 853) أولاً: الطابور الداخلي (جهاز الويندوز) لو فيه جهاز حي — بوت ومفيش جهاز خلّص في 25 ث ⇒ 202 {queued,id} والبوت يعيد الفحص مرة · تعذّر/مقفول/مفيش جهاز ⇒ المسار القديم تحت كما هو
  const z = await renderQueue(q);
  if (z && 'b64' in z) return { code: 200, b64: z.b64, ct: z.ct, name: z.via };
  if (z && 'queued' in z) return { code: 202, text: JSON.stringify({ queued: true, id: z.id }), ct: 'application/json' };
  if (z && 'err' in z) errs.push(z.err);
  const a = await renderExternal(q); if (a && 'b64' in a) return { code: 200, b64: a.b64, ct: a.ct, name: a.via }; if (a && 'err' in a) errs.push(a.err);
  // (mig957 · 843) p2.q2_render_noas (مقفول افتراضياً): محرك خارجي مضبوط ⇒ من غير الرجوع لـApps Script ?conv=1 (الملف يتسلّم كـ HTML للمتصفح بدل PDF)
  // (V4.989) طلبات الواجهة (مش البوت): المتصفح عنده مولّد PDF محلي ⇒ المفتاح يسري لها حتى من غير محرك خارجي
  if ((Deno.env.get('RENDER_KIND') || !q.bg) && await db('p2_edge_on', { p_key: 'q2_render_noas' }).then((v) => v === true).catch(() => false)) return { code: 502, text: ('بدون Apps Script: ' + errs.join(' · ')).slice(0, 400), ct: 'text/plain' };
  const g = await renderGoogle(q); if ('b64' in g) return { code: 200, b64: g.b64, ct: g.ct, name: g.via + (errs.length ? ' (بعد تعذّر: ' + errs.join(' · ').slice(0, 120) + ')' : '') }; errs.push(g.err);
  return { code: 502, text: errs.join(' · ').slice(0, 400), ct: 'text/plain' };
}
async function ext(e: { url: string; opt: Record<string, any> }) {
  if (/^https:\/\/conv\.invalid\/render/.test(String(e.url))) { let q: any = {}; try { q = JSON.parse(String((e.opt || {}).payload || '{}')); } catch { q = {}; } if (q.wait) return renderQueueWait(String(q.wait), !!q.lease); return renderDoc(q); }
  const o = e.opt || {}, h: Record<string, string> = Object.assign({}, o.headers || {});
  if (o.contentType) h['Content-Type'] = o.contentType;
  // (V4.523) حمولة ثنائية / نموذج (كما يفعل UrlFetchApp: كائن ⇒ نموذج، وبه ملف ⇒ multipart) + ردّ ثنائي (b64)
  const unb = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  let body: BodyInit | undefined;
  if (o.payloadB64) body = unb(o.payloadB64);
  else if (o.form && o.formFile) { const fd = new FormData(); for (const k of Object.keys(o.form)) { const v = o.form[k]; if (v && typeof v === 'object') fd.append(k, new Blob([unb(v.b64)], { type: v.type || 'application/octet-stream' }), v.name || 'file'); else fd.append(k, String(v)); } body = fd; delete h['Content-Type']; }
  else if (o.form) { body = new URLSearchParams(o.form as Record<string, string>).toString(); if (!h['Content-Type']) h['Content-Type'] = 'application/x-www-form-urlencoded'; }
  else if (o.payload !== undefined) body = typeof o.payload === 'string' ? o.payload : JSON.stringify(o.payload);
  // ⏱️ (V4.828) مهلة لكل نداء خارجي (كان بلا مهلة ⇒ الدالة تفضل معلّقة لحد ما المتصفح يلغي بعد 90 ث) ⇒ فشل سريع ⇒ Apps Script
  const tmo = /generativelanguage|vision\.googleapis|ocr\.space|api\.anthropic|openai|api\.telegram\.org/.test(String(e.url)) ? 55000 : 20000;
  let r: Response;
  try { r = await fetchT(e.url, { method: String(o.method || 'get').toUpperCase(), headers: h, body }, tmo); }
  catch (x) { if ((x as Error)?.name === 'AbortError') throw new Error('GAS_EDGE_TIMEOUT: ext timeout ' + String(e.url).replace(/^https?:\/\/([^/?#]+).*$/, '$1')); throw x; }
  const ct = String(r.headers.get('content-type') || '');
  if (/^(text\/|application\/(json|xml|javascript))/i.test(ct) || !ct) return { code: r.status, text: await r.text(), ct };
  const u8 = new Uint8Array(await r.arrayBuffer()); let bin = ''; for (let i = 0; i < u8.length; i += 0x8000) bin += String.fromCharCode(...u8.subarray(i, i + 0x8000));
  return { code: r.status, b64: btoa(bin), ct, name: decodeURIComponent(String(e.url).split('?')[0].split('/').pop() || '') };
}
function b64u(s: string) { s = s.replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; return Uint8Array.from(atob(s), (c) => c.charCodeAt(0)); }
async function verifyJwt(tok: string, secret: string) {
  // 1) تحقق محلي إن وُجد السر ونجح (سريع)
  try {
    const [h, p, sig] = tok.split('.');
    if (secret && h && p && sig) {
      const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret.trim()), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
      if (await crypto.subtle.verify('HMAC', k, b64u(sig), new TextEncoder().encode(h + '.' + p))) {
        const c = JSON.parse(new TextDecoder().decode(b64u(p)));
        if (c.app_user && !(c.exp && c.exp * 1000 < Date.now())) return c;
      }
    }
  } catch { /* ننتقل للتحقق عبر Supabase */ }
  // 2) PostgREST يتحقق من التوقيع بسر المشروع ويعيد هوية المستخدم (لا يلزم تطابق APP_JWT_SECRET)
  const r = await fetch(`${URL_}/rest/v1/rpc/gas_whoami`, { method: 'POST', headers: { apikey: Deno.env.get('SUPABASE_ANON_KEY') || KEY, Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' }, body: '{}' });
  if (!r.ok) return null;
  const w = await r.json().catch(() => null);
  return w && w.user ? { app_user: w.user, perms: w.perms || [], hb: w.hb || null } : null;
}

// (V4.564) رفضٌ غير ملتقَط بأي موضع كان يُسقط العامل كله (500 لكل الطلبات الجارية معه) — يُسجَّل ولا يُسقط شيئاً
let UNH = 0;
// (V4.738 A4) نسخة gzip من نصوص المتصفح (rt/src) — تُحسب عند أول طلب وتبقى بذاكرة العامل
const WEB_GZ: Record<string, Promise<Uint8Array> | undefined> = {};
async function gzWeb(txt: string): Promise<Uint8Array> { return new Uint8Array(await new Response(new Blob([txt]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer()); }
if (typeof (globalThis as any).addEventListener === 'function') (globalThis as any).addEventListener('unhandledrejection', (ev: any) => {
  try { ev.preventDefault(); } catch { /* */ }
  const m = errText(ev && ev.reason); console.log('unhandledrejection', m.slice(0, 300));
  if (UNH++ < 5) db('tg_edge_note', { p_bot: 'gas', p_kind: 'unhandled', p_ms: 0, p_runs: 0, p_res: 'warn', p_note: m.slice(0, 300) }).catch(() => {});
});
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
  // 🧠 (V4.470) تشغيل القراءات بالمتصفح: يُسلَّم كود التشغيل (rt) وملفات .gs (src) لمستخدم مسجَّل فقط — نص ثابت بلا حساب (لا يستهلك معالج Edge)
  if (req.method === 'GET') {
    const WQ = new URL(req.url).searchParams, W = WQ.get('web');
    if (W === 'mv') return json({ ok: true, mv: MV900 });   // (900) الكود المنشور بيحافظ على أصول Drive المنقولة؟ رقم بس — بيسأله filesDrive900Link قبل تحويل الروابط
    if (W !== 'rt' && W !== 'src' && W !== 'ver') return json({ ok: false, error: 'method' }, 405);
    const cl = await verifyJwt(String(req.headers.get('authorization') || '').replace(/^Bearer\s+/i, ''), Deno.env.get('APP_JWT_SECRET') || '').catch(() => null);
    if (!cl) return json({ ok: false, error: 'unauthorized' }, 401);
    // 🔑 (V4.738 A4) ?web=ver ⇒ بصمات المحتوى (h للـ.gs، rh لبيئة التشغيل) + رقم APP_VERSION الحالي — العميل يطلب ?web=src&h=<h> فيبقى مخزَّناً بالمتصفح بين الإصدارات
    if (W === 'ver') return new Response(JSON.stringify({ ok: true, h: SRC_H, rh: RT_H, av: SRC_AV, rk: String(Deno.env.get('RENDER_KIND') || '') /* (mig957) rk: محرك العرض الخارجي المضبوط ('' = لا شيء ⇒ renderGoogle لسه لازم) */ }), { status: 200, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
    // بصمة مطلوبة ≠ الحالية (نشر جارٍ/صفحة قديمة) ⇒ النص الحالي بلا تخزين (لا يُحفظ محتوى تحت بصمة لا تطابقه). الرابط القديم ?v= كما كان.
    const txt = W === 'rt' ? WEB_RT : SRC, HH = W === 'rt' ? RT_H : SRC_H, qh = WQ.get('h');
    const hd: Record<string, string> = { ...cors, 'Vary': 'Origin, Accept-Encoding', 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': qh && qh !== HH ? 'no-store' : 'private, max-age=31536000, immutable', 'X-Gas-H': HH, 'Access-Control-Expose-Headers': 'X-Gas-H', 'Timing-Allow-Origin': origin };
    // 🗜️ (V4.738 A4) gzip مرة واحدة لكل عامل (نفس نمط دالة app): 4.2 ميجا ⇒ ~1.17 ميجا. للإيقاف: سر الدالة GAS_WEB_GZ=0
    if (/\bgzip\b/.test(req.headers.get('accept-encoding') || '') && Deno.env.get('GAS_WEB_GZ') !== '0') {
      try { const z = await (WEB_GZ[W] || (WEB_GZ[W] = gzWeb(txt))); return new Response(z, { status: 200, headers: { ...hd, 'Content-Encoding': 'gzip' } }); }
      catch { delete WEB_GZ[W]; /* بلا ضغط */ }
    }
    return new Response(txt, { status: 200, headers: hd });
  }
  if (req.method !== 'POST') return json({ ok: false, error: 'method' }, 405);
  // 📨 (V4.461) مستقبِل تليجرام: ?tgw=<TG_RELAY_SECRET>&q=<استعلام البوت الأصلي> ⇒ رد 200 فوراً (تليجرام لا يتبع تحويل 302 الذي يرده Apps Script
  //    فيعتبره فشلاً ويعيد الإرسال/يوقف الـWebhook) ثم يمرّر التحديث كما هو لـdoPost بالبرنامج بالخلفية. الاستقبال بـApps Script لا يُحسب من حصة UrlFetch.
  const U = new URL(req.url);
  if (U.searchParams.has('tgw')) {
    const P = await db('gas_props_all', {}).catch(() => ({}));
    if (!P.TG_RELAY_SECRET || U.searchParams.get('tgw') !== P.TG_RELAY_SECRET || !/^https:\/\/script\.google\.com\//.test(String(P.TG_RELAY_EXEC || ''))) return new Response('forbidden', { status: 403 });
    const upd = await req.text();
    const q = String(U.searchParams.get('q') || '').replace(/^\?/, '');
    const target = String(P.TG_RELAY_EXEC).split('?')[0] + (q ? '?' + q : '');
    // (mig957 مراجعة) q5_relay_off ما بيتطبّقش هنا: المسار ده تمرير صِرف من غير محاولة edge ⇒ إسقاطه = ضياع تحديثات. الإسكات في دالة tg بس بعد «غير مدعوم» فعلي.
    const fwd = fetch(target, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: upd, redirect: 'follow' })
      .then((r) => { if (r.status >= 400) console.log('tg relay', r.status, q.slice(0, 40)); return r.text(); }).catch((e) => console.log('tg relay err', String(e)));
    // (V4.483) انتظار التمرير حتى 25 ث قبل الرد: المهام الخلفية (waitUntil) قد تُقطع بخطة Free فلا يصل الأمر للبرنامج أبداً
    await Promise.race([fwd, new Promise((r) => setTimeout(r, 25000))]);
    return new Response('ok', { status: 200 });
  }
  // 🤖 (V4.523) تشغيل معالجات البوتات الأصلية هنا بدل Apps Script: ?botrun=<TG_RELAY_SECRET>&q=<استعلام الويب هوك> والجسم = تحديث تليجرام.
  //    أو مهمة مجدولة للبوتات: &job=<اسم الدالة> (قائمة محددة). حالة المحادثات في tg_cache (131). يستدعيها tg / pg_cron فقط.
  if (U.searchParams.has('botrun')) {
    const P = await propsRetry();
    if (!P) return json({ ok: false, busy: true, error: 'props' }, 503);   // (V4.564) تعذّر عابر بقراءة الإعدادات ليس «ممنوع»
    if (!P.TG_RELAY_SECRET || U.searchParams.get('botrun') !== P.TG_RELAY_SECRET) return new Response('forbidden', { status: 403 });
    return botRun(String(U.searchParams.get('q') || '').replace(/^\?/, ''), await req.text(), String(U.searchParams.get('job') || ''));
  }
  // 🧪 (V4.564) تجربة أمر بوت على البيانات الفعلية بلا أي أثر: ?botdry=<TG_RELAY_SECRET>&q=… والجسم {upd, cache} — لا قفل، لا كتابة، لا رسائل
  if (U.searchParams.has('botdry')) {
    const P = await propsRetry();
    if (!P) return json({ ok: false, busy: true, error: 'props' }, 503);
    if (!P.TG_RELAY_SECRET || U.searchParams.get('botdry') !== P.TG_RELAY_SECRET) return new Response('forbidden', { status: 403 });
    let B: any = {}; try { B = JSON.parse((await req.text()) || '{}'); } catch { return json({ ok: false, error: 'bad json' }, 400); }
    return botRun(String(B.q || U.searchParams.get('q') || '').replace(/^\?/, ''), JSON.stringify(B.upd || {}), String(B.job || ''), { cache: B.cache || {} });
  }
  // ⏰ (V4.460) مهام مجدولة من pg_cron (084): {fn, cron: CRON_SECRET} — بلا JWT، بقائمة دوال محددة وجلسة «system»
  let raw = '';
  try { raw = await req.text(); } catch { return json({ ok: false, error: 'bad body' }, 400); }
  let body: { fn?: string; args?: unknown[]; raw?: boolean; cron?: string };
  try { body = JSON.parse(raw || '{}'); } catch { return json({ ok: false, error: 'bad json' }, 400); }
  if (body.cron) {
    const P = await db('gas_props_all', {});
    const fnc = String(body.fn || '');
    if (!P.CRON_SECRET || body.cron !== P.CRON_SECRET || P.CRON_ON_SUPA !== '1' || !CRON_FNS.test(fnc)) return json({ ok: false, error: 'cron denied' }, 403);
    return runFn(fnc, [], { username: 'system', permissions: 'admin', fullName: 'system', hb: null }, true);   // (V4.462) بيانات الحجوزات فقط (لا تحميل القيود كلها)
  }
  // 🔗 (V4.616) مسار عام محدود: صفحة العميل برابط مشاركة الرحلة (?pub=trip) — دالة واحدة فقط، قراءة فقط، والحماية برمز الرابط نفسه
  if (U.searchParams.get('pub') === 'trip') {
    const tk = String((body as { t?: string }).t || '');
    if (!/^[A-Za-z0-9_-]{16,128}$/.test(tk)) return json({ ok: false, error: 'رابط غير صالح' }, 400);
    return runFn('clientTripViewHtml', [tk], { username: '', permissions: '', fullName: '', hb: null }, false);
  }
  // 🌐 (V4.617) مسار عام محدود لبوابة العملاء (?pub=portal): دوال portalXxx فقط (كما هي متاحة علناً بصفحة Apps Script) — كل دالة تتحقق من رمز جلسة العميل الموقَّع بنفسها
  if (U.searchParams.get('pub') === 'portal') {
    const pf = String(body.fn || '');
    if (!/^portal[A-Z][A-Za-z]{2,40}$/.test(pf)) return json({ ok: false, error: 'دالة غير مسموحة', unsupported: true }, 400);
    return runFn(pf, Array.isArray(body.args) ? body.args : [], { username: '', permissions: '', fullName: '', hb: null }, true);
  }
  const claims = await verifyJwt(String(req.headers.get('authorization') || '').replace(/^Bearer\s+/i, ''), Deno.env.get('APP_JWT_SECRET') || '').catch(() => null);
  if (!claims) return json({ ok: false, error: 'جلسة غير صالحة أو منتهية - يرجى تسجيل الدخول مرة أخرى' }, 401);
  // 🛂 (V4.852 · 605) قراءة الجواز بالمحركين من ملف مؤقت في المخزن الخاص pp-tmp: {pp:{op:'sign'|'read'|'drop', …}}
  if ((body as any).pp && typeof (body as any).pp === 'object') return ppRoute(claims as Record<string, unknown>, (body as any).pp);
  // 📨 (V4.481 · 4d) إرسال تنبيهات تليجرام جاهزة النص (حسبها متصفح المستخدم): اقتناص البنود (فلا تُرسل مرتين) ثم الإرسال — بلا تشغيل ملفات .gs
  if (Array.isArray((body as any).tgSend)) {
    const perms: string[] = (claims.perms || []) as string[];
    if (!(perms.includes('admin') || perms.some((x) => /^hotels\./.test(x)) || claims.hb)) return json({ ok: false, error: 'forbidden' }, 403);
    const items = ((body as any).tgSend as { id?: string; text?: string; kb?: unknown }[]).filter((x) => x && x.id && typeof x.text === 'string' && x.text.length > 0 && x.text.length <= 4096).slice(0, 15);
    if (!items.length) return json({ ok: true, sent: 0 });
    const P = await db('gas_props_all', {});
    let cfg: any = {}; try { cfg = JSON.parse(P.TELEGRAM_CFG || '{}'); } catch { cfg = {}; }
    if (!P.TELEGRAM_TOKEN || !cfg.chatId || !cfg.enabled) return json({ ok: true, sent: 0, reason: 'off' });
    const claimed: string[] = (await db('tg_queue_claim', { p_ids: items.map((x) => String(x.id)) })) || [];
    let sent = 0;
    for (const it of items) {
      if (!claimed.includes(String(it.id))) continue;
      const pl: Record<string, unknown> = { chat_id: String(cfg.chatId), text: it.text, parse_mode: 'HTML', disable_web_page_preview: true };
      if (it.kb) pl.reply_markup = it.kb;
      let err = '';
      try {
        const r = await fetch(`https://api.telegram.org/bot${P.TELEGRAM_TOKEN}/sendMessage`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(pl) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok || !j.ok) err = String(j.description || 'HTTP ' + r.status);
      } catch (e) { err = String((e as Error)?.message || e); }
      if (err) await db('tg_queue_fail', { p_id: String(it.id), p_err: err.slice(0, 250) }).catch(() => {}); else sent++;
    }
    return json({ ok: true, sent, claimed: claimed.length });
  }
  const fn = String(body.fn || '');
  if (!/^[A-Za-z][A-Za-z0-9]{2,60}$/.test(fn) || DENY.test(fn) || DENY_X.test(fn) || JOB_DENY.test(fn) || fn === 'glAccountDelete' /* (V4.989) بتثبّت علامات الحذف ثم تقف عند AuditLog ⇒ حذف جزئي — لحد ما تتعمل بمعاملة واحدة */) return json({ ok: false, error: 'دالة غير مسموحة: ' + fn, unsupported: true }, 400);
  const A = Array.isArray(body.args) ? body.args : [];   // raw: برنامج الحجوزات يرسل رمز جلسته بنفسه كأول معامل
  // 🛡️ (V4.528) كتابة آمنة: الطلب يحمل rid ⇒ سجل إتمام بالمعاملة نفسها (136). بلا 136 ⇒ «غير مدعوم» قبل أي تنفيذ (الواجهة تبقى على مسارها)
  const rid = typeof (body as any).rid === 'string' && /^[A-Za-z0-9-]{16,64}$/.test((body as any).rid) ? String((body as any).rid) : '';
  if (rid) { if (DONE_OK === null || (!DONE_OK && Date.now() - DONE_AT > 60000)) { DONE_AT = Date.now(); try { DONE_OK = !!(await db('gas_done_ready', {})); } catch { DONE_OK = false; } }
    if (!DONE_OK) return json({ ok: false, error: 'gas_done غير مفعّل (136)', unsupported: true }); }
  return runFn(fn, body.raw ? A : [null].concat(A), { username: claims.app_user, permissions: (claims.perms || []).join(','), fullName: claims.app_user, hb: claims.hb || null }, !!body.raw, rid);
});

// 📎 (V4.525) دوال الملفات والذكاء الاصطناعي من الواجهة: بلا كتابة ببيانات البرنامج (رفع للمخزن + قراءة Gemini) ⇒ تحميل خفيف، والملفات لمخزن bk-att
let DONE_OK: boolean | null = null, DONE_AT = 0;
const FILE_AI_FNS = /^(getBookingNoticeHtmlForImage|accStatementPdf|glStmtPdf|flightCmpPdf|generateHousingPdf|htmlToPdfText|createBookingPdfFromHtml|uploadAndAnalyzeTicket|uploadCateringAttachment|uploadCompanyLogo|glVchCoLogoUpload|extractPassportData|extractPassportDataManual|extractPassportOcrV2|visionKeyStatus|fetchSarSellRate|extractPassportFromText|analyzeTicketTextServer|extractCateringContract|extractCateringContractText|extractHousingAgreement|hbConfExtract|extractRoomFeeReceiptSmart|einvIdExtract|flightPrintExtract|flightPrintOcr|parseTicketTextOnly|aiChatList|aiChatOpen|aiChatSend|aiChatStep|aiChatDelete|aiGetSettings|aiSaveSettings|aiTestConnection)$/;
// (V4.989) هل الخطأ تعثّر عابر من القاعدة/الشبكة (مش نقص في الدالة)؟
function gasTransient(m: string): boolean { return !/GAS_EDGE_UNSUPPORTED/.test(m) && (/GAS_EDGE: \w+ \((408|429|5\d\d)\)/.test(m) || /GAS_EDGE: \w+ \(\d+\)[\s\S]*"code"\s*:\s*"(57014|57P0\d|55P03|40P01|40001|53\w{3}|08\w{3}|PGRST00\d)"/.test(m) || /^(TypeError: )?(error sending request|fetch failed|connection (reset|closed|refused)|client error|network error)/i.test(m)); }
async function runFn(fn: string, args: unknown[], session: Record<string, unknown>, hbPre: boolean, rid = '') {
  const owner = crypto.randomUUID(), t0 = Date.now();
  let got = false, why = '', cur: any = null, propsAt = false;
  try {
    const lite = FILE_AI_FNS.test(fn);
    const secretKeys: Record<string, string> = lite ? { SUPA_URL: URL_, SUPA_SERVICE_KEY: KEY, __EDGE_FILES: '1' } : { SUPA_URL: URL_, SUPA_SERVICE_KEY: KEY };
    const mk = async (ro: boolean) => {
      const props = Object.assign(await db('gas_props_all', {}), secretKeys);
      return new GasSession({ src: SRC, db, http, ext, props, cache: SHARED_CACHE, snapCache: SNAP_CACHE, tz: props.APP_TZ || 'Africa/Cairo', ro, preload: hbPre ? 'hb' : (lite ? 'lite' : undefined),
        session, log: (x: string) => console.log(x),
        final: rid ? (d: unknown) => { let res: unknown = d === undefined ? null : d; try { if (JSON.stringify(res).length > 600000) res = { __big: true }; } catch { res = { __big: true }; } return { m: 'post', p: 'rpc/gas_done_put', b: { p_rid: rid, p_user: String(session.username || ''), p_fn: fn, p_res: res } }; } : undefined });
    };
    // (V4.455) 1) قراءة بلا قفل (لا تنتظر الكتّاب ولا بعضها) · 2) أول محاولة كتابة ⇒ NEED_LEASE قبل أي أثر ⇒ إعادة التشغيل بقفل التأجير (كاتب واحد في وقت واحد — بديل LockService)
    let s = cur = await mk(!lite), d;   // دوال الملفات/الذكاء: بلا قفل الكتابة (لا تكتب ببيانات البرنامج) وبلا تشغيل «قراءة فقط» أولاً
    try { d = lite ? await s.run(fn, args, 30) : await s.run(fn, args); }
    catch (e0) {
      if (!(e0 && (e0 as { needLease?: boolean }).needLease)) throw e0;
      why = String((e0 as Error).message || '').replace(/^GAS_NEED_LEASE:\s*/, '').slice(0, 80);
      for (let i = 0; i < 12 && !got; i++) { got = await db('gas_lease_take', { p_name: 'gas', p_owner: owner, p_ttl_sec: 120, p_what: 'app:' + String(fn).slice(0, 60) }); if (!got) await new Promise((r) => setTimeout(r, 500)); }
      if (!got) return json({ ok: false, error: 'الخادم مشغول — أعد المحاولة بعد لحظات', busy: true }, 503);
      s = cur = await mk(false); d = await s.run(fn, args);
    }
    // خصائص السكربت التي تغيّرت ⇒ gas_props + صادر kvset لـ Apps Script (ما دام يعمل)
    const w = s.propW as Record<string, string | null>, put: Record<string, string> = {}, del: string[] = [];
    Object.keys(w).forEach((k) => { if (k in secretKeys) return; if (w[k] === null) del.push(k); else put[k] = w[k] as string; });
    // (V4.989) الناتج وسجل الإتمام اتثبّتوا قبل الخصائص ⇒ تعثّر عابر هنا يُعاد (put/del آمنة الإعادة)، ولو فضل واقف ⇒ partial (مش «تم» ومش «غير مدعوم»)
    const pdb = async (f: string, a: Record<string, unknown>) => { for (let i = 0; ; i++) { try { return await db(f, a); } catch (e) { if (i >= 2 || !gasTransient(String((e as Error)?.message || e))) throw e; await new Promise((r) => setTimeout(r, 400 * (i + 1))); } } };
    propsAt = Object.keys(put).length > 0 || del.length > 0;
    if (Object.keys(put).length) await pdb('gas_props_put', { p: put, p_src: 'edge' });   // (085) مملوكة لـgas 15 دقيقة (لا يكتب فوقها رفع Apps Script)
    if (del.length) await pdb('gas_props_del', { p_keys: del });
    propsAt = false;
    if (Object.keys(put).length || del.length) { const kv: Record<string, string> = Object.assign({}, put, Object.fromEntries(del.map((k) => [k, ''])));
      // (دفعة النقل) خصائص داخلية لمهام تعمل الآن على Supabase فقط (مزامنة الشيتات · البيانات المساعدة) لا تُنسخ لـ Apps Script — كانت توقظه ≈75 مرة يومياً بلا فائدة
      for (const k of Object.keys(kv)) if (/^(GL_CS_PV_|GL_CS_LAST_AUTO$|GL_CS_SIG$|GLBOT_CS_|SUPA_GLAUX_VER$)/.test(k)) delete kv[k];
      if (Object.keys(kv).length) await http({ m: 'post', p: 'app_outbox', b: { kind: 'kvset', payload: { kv } } }); }
    return json({ ok: true, d: d === undefined ? null : d, ms: Date.now() - t0, runs: s.runs + 1, lease: got, why: why || undefined });
  } catch (e) {
    const m = String((e as Error)?.message || e);
    /* (V4.989) ثلاث حالات بدل «غير مدعوم» لكل GAS_EDGE:
         • تعثّر عابر من القاعدة (5xx/408/429 · 57014 · PGRST00x · انقطاع) ⇒ 503 {transient, wrote} — الواجهة تسأل gas_done_get (gas_apply 504 ممكن يكون اتثبّت) قبل أي إعادة.
         • اتثبّت جزء من بيانات كتابة لها rid ثم وقفت ⇒ {partial} من غير unsupported ⇒ مفيش إعادة على مسار تاني (رسالة مراجعة).
         • غير مدعوم فعلاً وما اتكتبش حاجة ⇒ unsupported زي الأول. */
    const tr = gasTransient(m), unsup = /GAS_EDGE_UNSUPPORTED|GAS_EDGE:/.test(m);
    if ((rid && unsup && !tr && cur && cur.wrote) || propsAt) { console.log('gas partial', fn, m.slice(0, 200)); return json({ ok: false, partial: true, error: 'لم تكتمل العملية: حُفظ جزء منها ثم توقف الخادم. يرجى تحديث الشاشة ومراجعة النتيجة قبل إعادة المحاولة.', unsupported: false }, 200); }
    if (tr) return json({ ok: false, transient: true, wrote: !!(cur && cur.wrote), error: m.replace(/^Error:\s*/, ''), unsupported: false }, 503);
    return json({ ok: false, error: m.replace(/^Error:\s*/, ''), unsupported: unsup }, 200);
  } finally { if (got) await db('gas_lease_drop', { p_name: 'gas', p_owner: owner }).catch(() => {}); }
}

// ===== 🤖 (V4.523) البوتات داخل Supabase =====
const BOT_STATE_RX = /^(glbot_ask_|glbot_pt_|tgseenc_|tglastseen_|tgsess_|tgupd_|tgact_|TGCC_STATE_|tgbn_|mvq_|srchq_|supphq_|supphres_|srchres_|fltq_|tgedge_|gem_rr|glbot_u_)/;
const BOT_JOBS = /^(tgDailyArrivalsJob|tgDailyMissingJob|sendTelegramArrivalAlerts|sendArrivalAlerts)$/;   // (mig957 · 843) + بريد تحركات الغد (Resend أو تسجيل nokey)
// 🐘 (V4.574) مهام الحسابات العامة (178): تحميل كامل للقيود (لا «خفيف») وقفل أطول
const GL_JOBS = /^(glEdgeAutoJob|glEdgeCsJob|glEdgeOutJob|glEdgeFxJob|fxOnDemandJob|ppOcrProbeJob|supaGlAuxJob|audAnchorCron)$/;
const BOT_READ_TAPE = /^(get |post rpc\/(cs_get|cs_stamps|cs_fix_state|store_read|store_vers|gas_\w+|rx\w*|app_kv_get\w*|hbx_\w+|gl_entry_ver_raw)\b|ext \w+ https:\/\/api\.telegram\.org\/(file\/)?bot[^/]+\/(getFile|getMe|getChat|getWebhookInfo|sendChatAction|answerCallbackQuery|[^ ]+\.(jpg|jpeg|png|pdf|webp|oga|mp4)))/i;
// (V4.564) قراءات يُسمح بها للبوت بلا قفل الكتابة: دوال محرك الفنادق + تنزيل ملف من تليجرام + قراءة Gemini
const BOT_RO_RPC = /^rpc\/(hbx_\w+|store_vers|gas_hb_tok|gas_hb_snap|gas_hb_pay_rows|gas_hb_cancel_ev)$/;
const BOT_RO_EXT = /^https:\/\/(api\.telegram\.org\/(file\/)?bot[^/]+\/(getFile|[^ ?]+\.(jpg|jpeg|png|pdf|webp|oga|mp4))|generativelanguage\.googleapis\.com\/|conv\.invalid\/render)/i;
// نص الخطأ كاملاً: رسالة نصية، أو محتوى الكائن المرمي، مع أول موضعين بالمكدّس (كان يُسجَّل «[object Object]» بلا أي دلالة)
function errText(x: any): string {
  let t = ''; const m = x && x.message;
  if (typeof m === 'string' && m) t = m; else { try { t = 'obj:' + JSON.stringify(m && typeof m === 'object' ? m : x); } catch { t = String(x); } }
  if (x && x.__gasSuspend) t = 'suspend:' + String(x.kind) + ' @ ' + String(x.at || '').slice(0, 200);
  const st = x && typeof x.stack === 'string' ? x.stack.split('\n').slice(1, 4).map((l: string) => l.trim().replace(/^at /, '').replace(/\(?(file|https?):\/\/\S*\/([^/\s:]+:\d+:\d+)\)?/, '$2')).join(' < ') : '';
  return (t || 'خطأ غير معروف').slice(0, 700) + (st && !/GAS_EDGE|GAS_NEED/.test(t) ? ' @ ' + st.slice(0, 220) : '');
}
// q: استعلام الويب هوك · upd: تحديث تليجرام · job: مهمة مجدولة · dry: تجربة بلا أثر (لا قفل، لا كتابة، لا إرسال) تعيد القياسات وما كان سيُرسَل
// 🧹 (304/306) تنظيف مخزن bk-att بدورة حياة المرفق (جدول bk_att): المؤقت الأقدم من يومين والمحذوف/الملغى ⇒ يُحذف ملفه من المخزن. القائمة من القاعدة (bk_att_purge_list —
//  تستثني أي ملف ما زال مذكوراً بإشعار/رحلة). كانت مهمة Apps Script (_bkAttPurge_).
async function bkAttSweep() {
  let n = 0, fail = 0, total = 0;
  try {
    for (let round = 0; round < 15; round++) {
      const names: string[] = ((await db('bk_att_purge_list', {})) || []).filter((x: unknown) => typeof x === 'string' && /^t\//.test(x as string));
      if (!names.length) break; total += names.length; const done: string[] = [];
      for (const nm of names) {
        try { const r = await fetchT(`${URL_}/storage/v1/object/bk-att/${nm.split('/').map(encodeURIComponent).join('/')}`, { method: 'DELETE', headers: { Authorization: 'Bearer ' + KEY, apikey: KEY } }, 15000);
          if (r.ok || r.status === 404 || r.status === 400) { done.push(nm); n++; } else fail++; await r.body?.cancel(); }
        catch { fail++; }
      }
      if (done.length) await db('bk_att_purged', { p_paths: done }); else break;
    }
    await db('bk_att_swept', { p: { res: fail ? 'partial' : 'ok', note: `deleted ${n} of ${total}` + (fail ? ` · failed ${fail}` : '') } }).catch(() => {});
    return json({ ok: true, n, fail, total });
  } catch (x) { await db('bk_att_swept', { p: { res: 'err', note: String((x as Error)?.message || x).slice(0, 180) } }).catch(() => {}); return json({ ok: false, error: String((x as Error)?.message || x) }, 200); }
}
// ✉️ (V4.810 · 549) تنظيف مخزن msg-att (مرفقات مركز الرسائل): ملف ملهوش صف في msg_att وأقدم من يومين ⇒ يتحذف (القايمة من msg_att_orphans).
//  بتتنادى من msg_att_sweep (مهمة slow يومية — تتخطى وقت الانشغال) عن طريق _gl_edge_fire('msgAttSweep') بس لو فيه ملفات فعلاً.
async function msgAttSweep() {
  let n = 0, fail = 0, total = 0;
  try {
    for (let round = 0; round < 10; round++) {
      const names: string[] = ((await db('msg_att_orphans', {})) || []).filter((x: unknown) => typeof x === 'string' && x && !(x as string).includes('..'));
      if (!names.length) break; total += names.length; let done = 0;
      for (const nm of names) {
        try { const r = await fetchT(`${URL_}/storage/v1/object/msg-att/${nm.split('/').map(encodeURIComponent).join('/')}`, { method: 'DELETE', headers: { Authorization: 'Bearer ' + KEY, apikey: KEY } }, 15000);
          if (r.ok || r.status === 404 || r.status === 400) { done++; n++; } else fail++; await r.body?.cancel(); }
        catch { fail++; }
      }
      if (!done) break;
    }
    await db('msg_att_swept', { p: { res: fail ? 'partial' : 'ok', note: `deleted ${n} of ${total}` + (fail ? ` · failed ${fail}` : '') } }).catch(() => {});
    return json({ ok: true, n, fail, total });
  } catch (x) { await db('msg_att_swept', { p: { res: 'err', note: String((x as Error)?.message || x).slice(0, 180) } }).catch(() => {}); return json({ ok: false, error: String((x as Error)?.message || x) }, 200); }
}
/* 🛂 (V4.853 · 605) قراءة الجواز من ملف مؤقت في Supabase بدل Google Drive — بالطريقة اللي المستخدم اختارها بزرار شاشة الرحلات (قرار المالك 12/12: مش تلقائي ومفيش دمج):
   • sign: رابط رفع موقّع (مفتاح الخدمة) لمسار u<بصمة المستخدم>/<عشوائي>.<امتداد> في المخزن الخاص pp-tmp — مفيش أي سياسة للمتصفح على المخزن.
   • read {path, eng}: الملف مرة واحدة من المخزن ⇒ محرك واحد بس:
       eng='manual' (زرار «📄 من الجوازات (بدون AI)») ⇒ extractPassportDataManual زي ما هي (OCR.Space ⇒ المحلّل الحتمي بخانات التحقق) — مفيش أي نداء لـ Gemini.
         لو محتاجة Drive (مفيش مفتاح OCR.Space) ⇒ unsup/خطأ Drive والمتصفح يكمّل بالنداء القديم (Apps Script).
       eng='ai' (زرار «🛂 استخلاص بالذكاء الاصطناعي») ⇒ extractPassportData زي ما هي (Gemini بالمفتاحين والموديلات، وquotaWait للعدّاد في المتصفح)،
         بمهلة PP_AI_MS (افتراضي 85 ث زي مهلة النداء المباشر النهارده) ⇒ timeout والمتصفح يعرض رسالة «أعد المحاولة أو اقرا يدوي» (مفيش تحويل تلقائي).
   • drop: حذف ملفات المستخدم نفسه بس (بمفتاح الخدمة). والتنظيف اليومي ppTmpSweep لأي ملف أقدم من 24 ساعة.
   الإيقاف: p2.pp_tmp=false ⇒ off للزرارين (المتصفح يرجع للنداء المباشر القديم) · p2.pp_gem=false ⇒ off لزرار الذكاء الاصطناعي بس (نداء extractPassportData المباشر القديم). */
const PP_MIME: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf' };
const PP_EXT_MIME: Record<string, string> = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', pdf: 'application/pdf' };
const TXP_PATH_RX = /^\d{13}-[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.pdf$/;   // (V4.984 · 881) ملفات مستندات بوابة الممول المؤقتة (vat_return.mjs docPut)
const PP_PATH_RX = /^u[0-9a-f]{16}\/[a-z0-9]{10,40}\.(jpg|png|webp|pdf)$/;
async function ppPre(user: string): Promise<string> {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('pp-tmp:' + user)));
  return 'u' + Array.from(h.slice(0, 8)).map((b) => b.toString(16).padStart(2, '0')).join('');
}
const ppObj = (p: string) => `${URL_}/storage/v1/object/pp-tmp/${p.split('/').map(encodeURIComponent).join('/')}`;
async function ppDel(paths: string[], bucket: 'pp-tmp' | 'txp-tmp' = 'pp-tmp'): Promise<number> {
  if (!paths.length) return 0;
  const r = await fetchT(`${URL_}/storage/v1/object/${bucket}`, { method: 'DELETE', headers: { Authorization: 'Bearer ' + KEY, apikey: KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ prefixes: paths }) }, 20000);
  const j = await r.json().catch(() => null);
  if (!r.ok) throw new Error('storage ' + r.status);
  return Array.isArray(j) ? j.length : paths.length;
}
async function ppRoute(claims: Record<string, unknown>, q: Record<string, any>) {
  const user = String(claims.app_user || ''); if (!user) return json({ ok: false, error: 'unauthorized' }, 401);
  const pre = await ppPre(user), op = String(q.op || '');
  try {
    if (op === 'drop') {   // مسموح حتى لو المفتاح مقفول (تنضيف)
      const paths = (Array.isArray(q.paths) ? q.paths : []).filter((p: unknown) => typeof p === 'string' && PP_PATH_RX.test(p as string) && (p as string).startsWith(pre + '/')).slice(0, 60) as string[];
      return json({ ok: true, d: { n: await ppDel(paths) } });
    }
    let cfg: any = null; try { cfg = await db('pp_tmp_ok', { p_pre: pre }); } catch { cfg = null; }
    if (!cfg) return json({ ok: false, error: 'pp-tmp غير مفعّل (605)', unsupported: true });
    if (!cfg.on) return json({ ok: false, off: true, error: 'off' });
    const eng = String(q.eng || 'manual') === 'ai' ? 'ai' : 'manual';
    if (eng === 'ai' && !cfg.gem) return json({ ok: false, off: true, scope: 'ai', error: 'off' });
    if (op === 'sign') {
      const ext = PP_MIME[String(q.mime || '')]; if (!ext) return json({ ok: false, error: 'النوع غير مدعوم (صور أو PDF)' });
      // (605) حدود المخزن المؤقت: 40 للمستخدم (دفعة رحلة كاملة لحد النقل للكشف) · 80 للكل · 300 ميجا (الخطة المجانية 1 جيجا لكل المخازن) ⇒ رفض ⇒ المتصفح يكمّل بالمسار القديم
      if ((+cfg.mine || 0) >= 40 || (+cfg.all || 0) >= 80 || (+cfg.bytes || 0) >= 300 * 1048576) return json({ ok: false, full: true, error: 'ملفات مؤقتة كتير — اقفل نافذة الاستخلاص وجرّب تاني' });
      const path = pre + '/' + Date.now().toString(36) + crypto.randomUUID().replace(/-/g, '').slice(0, 14) + '.' + ext;
      const r = await fetchT(`${URL_}/storage/v1/object/upload/sign/pp-tmp/${path.split('/').map(encodeURIComponent).join('/')}`, { method: 'POST', headers: { Authorization: 'Bearer ' + KEY, apikey: KEY, 'Content-Type': 'application/json' }, body: '{}' }, 15000);
      const j: any = await r.json().catch(() => null);
      if (!r.ok || !j || !j.url) return json({ ok: false, error: 'sign ' + r.status });
      return json({ ok: true, d: { path, url: `${URL_}/storage/v1${String(j.url).startsWith('/') ? '' : '/'}${j.url}` } });
    }
    if (op === 'read') {
      const path = String(q.path || ''); if (!PP_PATH_RX.test(path) || !path.startsWith(pre + '/')) return json({ ok: false, error: 'مسار غير صالح' }, 400);
      const f = await fetchT(ppObj(path), { headers: { Authorization: 'Bearer ' + KEY, apikey: KEY } }, 20000);
      if (!f.ok) { await f.body?.cancel(); return json({ ok: false, error: 'الملف المؤقت مش موجود (' + f.status + ')' }); }
      const b64 = b64of(new Uint8Array(await f.arrayBuffer()));
      const mime = PP_EXT_MIME[path.split('.').pop() || ''] || 'image/jpeg';
      const sess = { username: user, permissions: ((claims.perms || []) as string[]).join(','), fullName: user, hb: claims.hb || null };
      const AI_MS = Math.max(20000, Math.min(130000, +(Deno.env.get('PP_AI_MS') || 85000) || 85000));
      const t0 = Date.now();
      const p = runFn(eng === 'ai' ? 'extractPassportData' : 'extractPassportDataManual', [null, b64, mime], sess, false).then((r) => r.json()).catch((e) => ({ ok: false, error: String((e as Error)?.message || e) }));
      const x: any = eng === 'ai' ? await Promise.race([p, new Promise((res) => setTimeout(() => res({ ok: false, error: 'timeout', timeout: true }), AI_MS))]) : await p;
      return json({ ok: true, d: { eng, r: x.ok ? x.d : null, err: x.ok ? '' : String(x.error || '').slice(0, 300), unsup: !x.ok && !!x.unsupported, timeout: !!x.timeout, ms: Date.now() - t0 } });
    }
    return json({ ok: false, error: 'op' }, 400);
  } catch (x) { return json({ ok: false, error: String((x as Error)?.message || x).slice(0, 200) }); }
}
// 🧹 (605) تنظيف pp-tmp: أي ملف أقدم من 24 ساعة (القايمة من pp_tmp_orphans) — بتتنادى من pp_tmp_sweep_tick (pg_cron يومي) بس لو فيه ملفات
//    (V4.984 · 881) + txp-tmp (PDF بوابة الممول): أقدم من 6 ساعات (txp_tmp_orphans). كل مخزن بقايمته وشكل اسمه، وفشل واحد ما بيوقفش التاني.
async function sweepBucket(bucket: 'pp-tmp' | 'txp-tmp', fn: string, rx: RegExp) {
  let n = 0, total = 0;
  for (let round = 0; round < 10; round++) {
    const names: string[] = ((await db(fn, {})) || []).filter((x: unknown) => typeof x === 'string' && rx.test(x as string));
    if (!names.length) break; total += names.length;
    let d = 0; for (let i = 0; i < names.length; i += 100) d += await ppDel(names.slice(i, i + 100), bucket);
    n += d; if (!d) break;
  }
  return { n, total };
}
async function ppTmpSweep() {
  const er = (x: unknown) => String((x as Error)?.message || x); let a = { n: 0, total: 0 }, t = { n: 0, total: 0 }; const errs: string[] = [];
  try { a = await sweepBucket('pp-tmp', 'pp_tmp_orphans', PP_PATH_RX); } catch (x) { errs.push(er(x)); }
  try { t = await sweepBucket('txp-tmp', 'txp_tmp_orphans', TXP_PATH_RX); } catch (x) { if (!/PGRST202|\(404\)/.test(er(x))) errs.push('txp: ' + er(x)); }   // 404 = ملف 881 لسه ما اتطبقش
  await db('pp_tmp_swept', { p: errs.length ? { res: 'err', note: errs.join(' · ').slice(0, 180) } : { res: 'ok', note: `deleted ${a.n} of ${a.total}` + (t.total ? ` · txp ${t.n} of ${t.total}` : '') } }).catch(() => {});
  return errs.length ? json({ ok: false, error: errs.join(' · ') }, 200) : json({ ok: true, n: a.n, total: a.total, txp: t });
}
async function botRun(q: string, upd: string, job: string, dry: { cache?: Record<string, string> } | null = null) {
  if (job === 'bkAttSweep') return await bkAttSweep();
  if (job === 'ppTmpSweep') return await ppTmpSweep();   // (V4.852 · 605)
  if (job === 'msgAttSweep') return await msgAttSweep();   // (V4.810)
  const owner = crypto.randomUUID(), t0 = Date.now();
  const isGl = GL_JOBS.test(job), isHb = /(^|&)tghook=/.test(q), bot = isGl ? 'gljob' : job ? 'job' : isHb ? 'hb' : /(^|&)glbot=/.test(q) ? 'gl' : /(^|&)bot=catering/.test(q) ? 'cat' : 'main';
  let got = false, s: any = null, kind = job || '', leaseMs = 0, mode = '';
  try {
    if (job && !BOT_JOBS.test(job) && !isGl) return json({ ok: false, error: 'job denied' }, 403);
    let uidk = '';
    if (!job) { try { const u = JSON.parse(upd || '{}'); kind = u.callback_query ? 'cb:' + String(u.callback_query.data || '').slice(0, 24) : u.message ? (u.message.document || u.message.photo ? 'file' : 'msg:' + String(u.message.text || '').slice(0, 24)) : 'other'; if (u.update_id) uidk = 'tgedge_u_' + bot + '_' + u.update_id; } catch { return json({ ok: false, error: 'bad update' }, 400); } }
    const props = Object.assign((await propsRetry()) || (await db('gas_props_all', {})), { SUPA_URL: URL_, SUPA_SERVICE_KEY: KEY, __EDGE_BOT: '1' });
    // منع تكرار التحديث نفسه ذرّياً بالقاعدة (170) — بلا حاجة للقفل. غياب الدالة ⇒ المسار السابق (القفل أولاً)
    let claim: boolean | null = null;
    if (!job && !dry && uidk) { try { claim = !!(await db('tg_upd_claim', { p_k: uidk })); } catch { claim = null; } if (claim === false) return json({ ok: true, dup: true }); }
    const loadCache = async () => { const rows = (await db('tg_cache_load', {})) || {}; const m = new Map<string, { v: string; exp: number }>(Object.keys(rows).map((k) => [k, rows[k]])); if (dry && dry.cache) Object.keys(dry.cache).forEach((k) => m.set(k, { v: String(dry.cache![k]), exp: Date.now() + 600000 })); return m; };
    const mk = (ro: boolean, cache: Map<string, { v: string; exp: number }>) => new GasSession({ src: SRC, db, http, ext, props: Object.assign({}, props, { __LEASE_OWNER: owner }),   /* (573 · V4.827) البوت ماسك قفل الكتابة ⇒ دوال القاعدة تشاركه بدل «مشغولة» */
      cache, snapCache: SNAP_CACHE, tz: props.APP_TZ || 'Africa/Cairo', ro, dry: !!dry, deferTg: true, lazyHeavy: true, hbTok: true, unifiedPay: isHb, convCache: CONV,
      roRpc: BOT_RO_RPC, roExt: BOT_RO_EXT, preload: (job === 'glEdgeAutoJob' || job === 'glEdgeOutJob') ? undefined : job === 'ppOcrProbeJob' ? 'lite' : (job === 'glEdgeCsJob' || job === 'glEdgeFxJob' || job === 'fxOnDemandJob') ? 'glcs' : isHb ? 'hb' : 'lite', allowPrivate: true, session: { username: 'system', permissions: 'admin', fullName: 'bot', hb: null }, log: (x: string) => console.log(x) });
    const CONV = new Map();
    const e = { parameter: Object.fromEntries(new URLSearchParams(q)), postData: { contents: upd, type: 'application/json' } };
    let jobRes: unknown = undefined;
    let err = '', needL = '', tm: any = { load: 0, exec: 0, io: 0, flush: 0 }, runs = 0;
    const add = (x: any) => { if (x && x.tm) { tm.load += x.tm.load; tm.exec += x.tm.exec; tm.io += x.tm.io; tm.flush += x.tm.flush; } runs += (x && x.runs || 0) + 1; };
    // ① بلا قفل: الأزرار والاستعلامات لا تكتب ببيانات البرنامج ⇒ لا تنتظر كاتباً آخر ولا تتعطل لو علق القفل (السبب الجذري لانتظار 30–50 ث)
    const free = (!job && (!!dry || claim === true)) || (!!job && !!dry);   // (V4.574) تجربة مهمة بلا أثر ⇒ بلا قفل
    if (free) {
      mode = dry ? 'dry' : 'ro';
      s = mk(!dry, await loadCache());
      try { jobRes = await s.run(job || 'doPost', job ? [] : [e], 40); } catch (x) { if (x && (x as any).needLease) needL = String((x as Error).message || '').replace(/^GAS_NEED_LEASE:\s*/, '').slice(0, 60); else err = errText(x); }
      add(s);
    }
    // ② يكتب ببيانات البرنامج (أو مهمة مجدولة/مسار سابق) ⇒ قفل الكتابة ثم تشغيل جديد من حالة حديثة
    if (!free || needL) {
      mode = 'lk';
      const tl = Date.now();
      for (let i = 0; i < 40 && !got; i++) { got = await db('gas_lease_take', { p_name: 'gas', p_owner: owner, p_ttl_sec: isGl ? 140 : 60, p_what: String(job || (bot + ':' + kind)).slice(0, 60) }); if (!got) await new Promise((r) => setTimeout(r, 500)); }
      leaseMs = Date.now() - tl;
      if (!got) { let hold = ''; try { hold = String(await db('gas_lease_who', { p_name: 'gas' }) || ''); } catch { hold = ''; } await db('tg_edge_note', { p_bot: bot, p_kind: kind, p_ms: Date.now() - t0, p_runs: 0, p_res: 'busy', p_note: 'lease ' + leaseMs + 'ms ' + needL + ' held=' + hold }).catch(() => {}); return json({ ok: false, busy: true, error: 'busy' }); }
      const cache = await loadCache();
      if (!job && claim === null && uidk) { if (cache.has(uidk)) return json({ ok: true, dup: true }); await db('tg_cache_put', { p: [{ k: uidk, v: '1', ttl: 7200 }] }).catch(() => {}); }
      s = mk(false, cache); err = '';
      try { jobRes = await s.run(job || 'doPost', job ? [] : [e], 40); } catch (x) { err = errText(x); }
      add(s);
    }
    // (V4.961 · مراجعة) مهمة BOT_JOBS رجّعت {ok:false} (مثلاً sendArrivalAlerts: تليجرام فشل/جزئي) ⇒ تُعدّ متعثّرة ⇒ tg_job_unclaim تحت (Apps Script أو المحاولة التالية)
    if (!err && job && BOT_JOBS.test(job) && jobRes && typeof jobRes === 'object' && (jobRes as any).ok === false) err = 'job ' + job + ': ' + String((jobRes as any).error || 'ok:false').slice(0, 200);
    const dirty = (s.tape || []).some((t: any) => t.done && !BOT_READ_TAPE.test(String(t.k)));
    const unsupported = /GAS_EDGE_UNSUPPORTED|GAS_EDGE:/.test(err);
    const ms = Date.now() - t0;
    const tmTxt = mode + (needL ? '(' + needL + ')' : '') + ' L' + leaseMs + ' P' + tm.load + ' X' + tm.exec + ' I' + tm.io + ' F' + tm.flush + (s.hbHit ? ' hb=mem' : s.hb ? ' hb=db' : '') + (CONV.size ? ' file=' + Array.from(CONV.values()).map((c: any) => String(c.ct).split('/').pop() + ':' + Math.round(c.buf.length / 1024) + 'k@' + String(c.via || '').slice(0, 40)).join(',') : '') + (s.convErr ? ' convErr=' + String(s.convErr).slice(0, 90) : '');
    if (dry) {   // لا أثر: ما كان سيُرسَل وما كان سيُكتب، مع القياسات
      const tx = (t: any) => { const o = (t.ext && t.ext.opt) || {}, f = o.form || {}; let p: any = f; if (typeof o.payload === 'string') { try { p = JSON.parse(o.payload); } catch { p = {}; } } return String(t.ext.url).split('/').pop() + ': ' + String(p.text || p.caption || (p.document ? '[ملف]' : '') || '').replace(/\s+/g, ' ').slice(0, 90); };
      const sends = (s.tape || []).filter((t: any) => t.ext && t.deferred).map(tx);
      const writes = (s.tape || []).filter((t: any) => t.req && t.deferred).map((t: any) => String(t.req.p).slice(0, 40) + (t.free ? '(free)' : '')).concat(s.dryW || []).concat(Object.keys(s.propW || {}).map((k) => 'prop ' + k));
      return json({ ok: !err, dry: true, bot, kind, error: err || undefined, unsupported, ms, runs, conv: Array.from(CONV.values()).map((c: any) => String(c.ct) + ' ' + c.buf.length + 'b via ' + String(c.via || '')), convErr: s.convErr, step: s.step, trail: (s.trail || []).join(' > ').slice(0, 300), tm, hb: s.hbHit ? 'mem' : s.hb ? 'db' : '-', needsLease: writes.some((w: string) => !/\(free\)$/.test(w)), writes: writes.slice(0, job ? 40 : 12), nWrites: writes.length, sends: sends.slice(0, 12), res: job ? jobRes : undefined });
    }
    // حالة المحادثات ⇒ tg_cache · خصائص السكربت التي تغيّرت ⇒ gas_props + صادر kvset (ما دام Apps Script يعمل)
    if (!err || dirty) {
      const cw = ((s.cacheW || []) as [string, { v: string; exp: number } | null][]).filter(([k, x]) => BOT_STATE_RX.test(k) && (!x || String(x.v).length <= 90000));
      if (cw.length) await db('tg_cache_put', { p: cw.map(([k, x]) => (x ? { k, v: x.v, ttl: Math.max(1, Math.round((x.exp - s.t0) / 1000)) } : { k, del: true })) }).catch((x) => console.log('tg_cache_put', String(x)));
      const w = (s.propW || {}) as Record<string, string | null>, put: Record<string, string> = {}, del: string[] = [];
      Object.keys(w).forEach((k) => { if (/^(SUPA_URL|SUPA_SERVICE_KEY|__EDGE_BOT|__LEASE_OWNER)$/.test(k)) return; if (w[k] === null) del.push(k); else put[k] = w[k] as string; });
      if (Object.keys(put).length) await db('gas_props_put', { p: put, p_src: 'edge' }).catch(() => {});
      if (del.length) await db('gas_props_del', { p_keys: del }).catch(() => {});
      if (Object.keys(put).length || del.length) { const kv: Record<string, string> = Object.assign({}, put, Object.fromEntries(del.map((k) => [k, ''])));
      // (دفعة النقل) خصائص داخلية لمهام تعمل الآن على Supabase فقط (مزامنة الشيتات · البيانات المساعدة) لا تُنسخ لـ Apps Script — كانت توقظه ≈75 مرة يومياً بلا فائدة
      for (const k of Object.keys(kv)) if (/^(GL_CS_PV_|GL_CS_LAST_AUTO$|GL_CS_SIG$|GLBOT_CS_|SUPA_GLAUX_VER$)/.test(k)) delete kv[k];
      if (Object.keys(kv).length) await http({ m: 'post', p: 'app_outbox', b: { kind: 'kvset', payload: { kv } } }).catch(() => {}); }
    }
    // تعثّر بلا أي أثر ⇒ يُفرَج عن معرّف التحديث كي يعالجه المسار الاحتياطي (وإلا عُدّ مكرراً)
    if (err && !dirty && claim === true && uidk) await db('tg_cache_put', { p: [{ k: uidk, del: true }] }).catch(() => {});
    await db('tg_edge_note', { p_bot: bot, p_kind: kind, p_ms: ms, p_runs: runs, p_res: err ? (unsupported ? (dirty ? 'unsup-dirty' : 'unsup') : 'error') : 'ok', p_note: (err ? err.slice(0, 200) + ' | ' : '') + tmTxt }).catch(() => {});
    if (job && err && !dirty) await db('tg_job_unclaim', { p_job: job }).catch(() => {});   // تعثّرت المهمة بلا أثر ⇒ يُفرَج عنها (يرسلها Apps Script أو المحاولة التالية)
    if (err) console.log('botrun', bot, kind, err.slice(0, 400));
    return json({ ok: !err, error: err || undefined, unsupported, dirty, ms, runs });
  } catch (x) {
    const m = errText(x);
    if (!dry) await db('tg_edge_note', { p_bot: bot, p_kind: kind, p_ms: Date.now() - t0, p_runs: 0, p_res: 'fail', p_note: m.slice(0, 300) }).catch(() => {});
    return json({ ok: false, error: m, unsupported: false, dirty: true });
  } finally { if (got) await db('gas_lease_drop', { p_name: 'gas', p_owner: owner }).catch(() => {}); }
}
// redeploy 1795393351
