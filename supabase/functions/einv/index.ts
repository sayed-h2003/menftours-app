// Edge Function «einv» — (612_einv_read.sql) الفاتورة الإلكترونية: قراءة بس من بوابة الممولين بحساب الشركة. المنطق كله في core.ts.
// الأوامر (POST JSON):
//   test     — المدير: دخول جديد + بيانات الممول بس («اختبار الدخول»). hint.force = بعد قفل (المدير أكد إنه جرّب البيانات من عنده).
//   sync     — einv.sync أو المدير: «مزامنة الآن» (الفواتير المصدرة/المستلمة + الإيصالات + الأكواد) بالفرق.
//            (V4.906) hint.win = {from, to} (YYYY-MM-DD، ≤ 400 يوم) ⇒ قراءة الفواتير المصدرة في فترة تاريخ الإصدار دي بس، من غير تحريك المؤشر («🔄 تحديث حالة البوابة» في تجهيز فواتير العمرة).
//   details  — einv.view: تفاصيل مستند وقت الطلب (مش بتتخزن).   pdf — einv.view: الـPDF من البوابة stream (مش بيتخزن).
//   قرار المالك 13/12: الرقم يظهر كامل لمستخدمي einv.view — التفاصيل والـPDF فيهم رقم المستلم (ممكن رقم قومي) كامل، ومتاحين لـ einv.view بس (einv_ok('view')) زي الشاشة والتصدير.
//   (646) كذا شركة تحت نفس المستخدم (einv_settings.cos + p2.einv_multi): sync/test بيلفّوا على الشركات المفعّلة · hint.co = شركة واحدة · details/pdf بياخدوا co (رقم التسجيل).
//   (V4.891) drafts — einv.view + einv.draft (المدير دايماً): قائمة مسودات البوابة لكل شركة (co أو cos[]) — قراءة بس وقت الطلب، مش بتتخزن.
//            draft  — نفس الصلاحية: مسودة واحدة كاملة (id + co). مفيش إنشاء/حذف/إرسال.
//   (675 · einvdraftw896) draft_create {co, docs:[{key,iid,hash,doc}]} (≤ 10) · draft_update {co,id,key,iid,hash,doc} · draft_delete {co,id,key,iid} — المرحلة 1 بقرار المالك 16/12:
//            كتابة **مسودات بس** على البوابة (من غير توقيع ولا إرسال). الصلاحية einv.draftw (المدير دايماً) + مفتاح p2.einv_draft_w عن طريق einv_draft_w_ok() (675) — لو الملف مش متطبق ⇒ 403 برسالة.
//   (einvhub899) draft_ready {co, ids:[≤10]} — «🔄 تجهيز للإرسال» من تبويب المسودات: GET المسودة ⇒ PUT بنفس المستند + clientsidevalidationresult (نفس صلاحية/مفتاح draft_update).
//   (696) acc_test {acc} — المدير: اختبار حساب بوابة إضافي + قائمة شركاته («اختر الممول») — بيانات الحساب من einv_acc_cred (مفتاح الخدمة) وما بترجعش للمتصفح.
//   (q12 · 702) att_up {rin, iid, draft, kind, name, mime, b64} · att_url {id} · att_gc (المدير؛ مقفول افتراضياً) — مرفقات الفاتورة في فولدر خاص بمفتاح الخدمة (att.ts).
//   (V4.910 · einvxl910) taxpayer {rin, co} — einv.view + einv.draft (زي المسودات): اسم الممول وعنوانه برقم التسجيل من البوابة وقت الطلب (مش بيتخزن).
//   auto     — pg_cron (einv_auto_fire) بسر داخلي — القاعدة بتقرر المستحق (p2.einv_cron مقفول افتراضياً).
// التحقق: رمز المستخدم ⇒ einv_ok(act) (الصلاحية + p2.einv_read). كلمة المرور بتتفك جوه السيرفر بس (einv_cred بمفتاح الخدمة) وما بترجعش للمتصفح.
// النشر: supabase functions deploy einv --no-verify-jwt (التحقق جوه الدالة).
//   (684 · einvsign899) sign_prepare {co, items:[{key, draftId}|{key, doc}]} / sign_check {co, items} — المرحلة 2 (التوقيع) بقرار المالك 17/12: einv_sign_ok() (p2.einv_sign + einv.draftw/einv.submit/المدير)
//   (692 · einv906) sign_prepare بيقبل كمان {key, lid} = مسودة محلية في قاعدتنا (einv_ldraft_docs — المستند المخزّن هو اللي بيتوقّع) · submit بيسجّل نتيجتها (einv_ldraft_mark)
//            وdoc_key = «pkg:g» للاعتماد التلقائي (688) · حدود تاريخ الإصدار (مستقبل / أقدم من einv_late.days) في sign_prepare وsubmit.
//            submit {co, confirm, items} — المرحلة 3 (الإرسال): **مقفول** — einv_submit_ok(n) (p2.einv_submit افتراضي false + einv.submit/المدير + الحد اليومي) — أول إرسال حقيقي محتاج موافقة منفصلة.
//   (V909 · sgdl) signer_dl — einv.view + (einv.draftw أو einv.submit أو المدير): آخر نسخة من برنامج التوقيع + رابط تحميل موقّع 10 دقايق من فولدر Storage خاص.
//            signer_up {ver, size} / signer_pub {ver, sha256, size, notes} — المدير بس: رفع نسخة جديدة (رابط رفع موقّع) ثم نشرها. المنطق في signer_dl.ts.
//            (V912 · sglink) signer_link {url, ver, notes} — المدير بس: رابط جوجل درايف للتحميل (signer_dl بيرجّعه في link).
//   (715 · einvcx913) cancel_check {co, uuid} — قراءة بس (تفاصيل المستند من البوابة ⇒ أهلية الإلغاء الحية) · cancel {co, uuid, rc, txt, confirm:'cancel:<co>:<uuid>'} ⇒
//            PUT documents/state/{uuid}/state {status:'cancelled', reason} — einv_cancel_ok() برمز المستخدم (p2.einv_cancel **مقفول افتراضياً** + einv.cancel/المدير + الحد اليومي).
//   (729 · V4.919 einvrej) reject_check {co, uuid} — قراءة بس ⇒ أهلية رفض مستند مستلم · reject {co, uuid, txt, cf, confirm:'reject:<co>:<uuid>'} ⇒
//            PUT documents/state/{uuid}/state {status:'rejected', reason} — einv_reject_ok() برمز المستخدم (p2.einv_reject **مقفول افتراضياً** + einv.reject/المدير + الحد اليومي).
//   (743 · V4.924 late924) late_lookups {co} · late_list {co} · late_get {co, no} — قراءة طلبات الإرسال المتأخر من البوابة (الأسباب/الإعداد/القائمة/طلب واحد) + مزامنة لقاعدتنا ·
//            late_create {co, reasonId | customReason, confirm:'late:<co>'} ⇒ POST latesubmissions/current/request — einv_late_portal_ok(p_w) برمز المستخدم (p2.einv_latereq + einv_latereq_w للكتابة، شغالين افتراضياً + einv.latesub/einv.submit/المدير).
import { runSignerDl } from './signer_dl.ts';
import { runAtt } from './att.ts';
import { makeEtaFetch } from './relay.ts';
import { runAccTest, runCancel, runDoc, runLate, runReject, runDraft, runDrafts, runDraftWrite, runSignCheck, runSignPrepare, runSubmit, runSync, runTaxpayer, runTest } from './core.ts';

const URL_ = Deno.env.get('SUPABASE_URL')!, KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, ANON = Deno.env.get('SUPABASE_ANON_KEY') || '';
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'content-type, apikey, authorization, x-client-info', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...cors, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });

async function rpcAs(fn: string, body: unknown, auth?: string) {
  const r = await fetch(`${URL_}/rest/v1/rpc/${fn}`, { method: 'POST', headers: { apikey: auth ? ANON : KEY, Authorization: auth || `Bearer ${KEY}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const t = await r.text(); let d: any = null; try { d = JSON.parse(t); } catch { /* */ }
  return r.ok ? d : { code: r.status, err: (d && (d.message || d.code)) || 'rpc ' + r.status };
}
// 🔐 (V4.927 · 751) _pm927(key, old=true) برمز المستخدم: p2.perm927 مقفول ⇒ true (زي الأول) · 751 لسه ما اتطبقش (404/PGRST202) ⇒ true (زي الأول)
async function pm927(key: string, auth: string) {
  const r = await rpcAs('_pm927', { p_key: key, p_old: true }, auth);
  if (r === true) return true;
  if (r && typeof r === 'object' && (r.code === 404 || /PGRST202|Could not find/.test(String(r.err || '')))) return true;
  return false;
}
// (684) mac للتحضير (sign_prepare ⇒ sign_check/submit): HMAC-SHA256 بمفتاح مشتق من مفتاح الخدمة (مش بيطلع من السيرفر) — من غير تخزين في القاعدة
let macKey: CryptoKey | null = null;
async function mac(s: string) {
  if (!macKey) { const k0 = await crypto.subtle.importKey('raw', new TextEncoder().encode(KEY), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']); const d = await crypto.subtle.sign('HMAC', k0, new TextEncoder().encode('einvsign899-mac')); macKey = await crypto.subtle.importKey('raw', d, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']); }
  return Array.from(new Uint8Array(await crypto.subtle.sign('HMAC', macKey, new TextEncoder().encode(s))), (b) => b.toString(16).padStart(2, '0')).join('');
}
// (942) لكل طلب مسار ثابت: مباشر أو من جهاز المكتب لو موقع الضرائب ما بيردّش على السيرفر
const mkCtx = () => ({ fetch: makeEtaFetch((u: any, i?: any) => fetch(u, i), (fn, x) => rpcAs(fn, x)), rpc: (fn: string, b: unknown) => rpcAs(fn, b), sleep: (ms: number) => new Promise<void>((r) => setTimeout(r, ms)), now: () => Date.now(), mac });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  let b: any = {}; try { b = await req.json(); } catch { /* */ }
  const ctx = mkCtx();
  try {
    if (b.action === 'auto') {
      const due = await rpcAs('einv_auto_due', { p_sec: String(b.sec || '') });
      if (!due?.ok) return json({ error: 'auth' }, 401);
      if (!due.due) return json({ ok: true, idle: true });
      return json(await runSync(ctx, 'auto', 'cron'));
    }
    const DW: Record<string, 'create' | 'update' | 'delete' | 'ready'> = { draft_create: 'create', draft_update: 'update', draft_delete: 'delete', draft_ready: 'ready' };   // (675) + (einvhub899) draft_ready {co, ids≤10}
    const SG: Record<string, 1> = { sign_prepare: 1, sign_check: 1, submit: 1 };   // (684)
    const SD: Record<string, 1> = { signer_dl: 1, signer_up: 1, signer_pub: 1, signer_link: 1 };   // (V909 · sgdl) + (V912 · sglink) signer_link للمدير بس
    const AT: Record<string, 1> = { att_up: 1, att_url: 1, att_gc: 1 };   // (q12 · 702)
    const CX: Record<string, 1> = { cancel: 1, cancel_check: 1 };   // (715)
    const RJ: Record<string, 1> = { reject: 1, reject_check: 1 };   // (729 · V4.919 einvrej)
    const LT: Record<string, 'lookups' | 'list' | 'get' | 'create'> = { late_lookups: 'lookups', late_list: 'list', late_get: 'get', late_create: 'create' };   // (743 · V4.924 late924)
    const act = b.action === 'test' || b.action === 'acc_test' ? 'test' : b.action === 'sync' ? 'sync' : b.action === 'details' || b.action === 'pdf' || b.action === 'drafts' || b.action === 'draft' || b.action === 'taxpayer' || AT[b.action] || DW[b.action] || SG[b.action] || CX[b.action] || RJ[b.action] || LT[b.action] || SD[b.action] ? 'view' : '';
    if (!act) return json({ error: 'action' }, 400);
    const auth = req.headers.get('authorization') || '';
    if (!/^Bearer .{20,}/.test(auth)) return json({ error: 'auth' }, 401);
    const ok = await rpcAs('einv_ok', { p_act: act }, auth);
    if (!ok?.ok) return json({ error: act === 'test' ? 'للمدير فقط' : 'لا تملك صلاحية «الفاتورة الإلكترونية» (أو موقوفة)' }, 403);
    const who = String(ok.who || '').slice(0, 60);
    if (b.action === 'test') {
      const cred = await rpcAs('einv_cred', { p_force: !!b.hint?.force });
      if (!cred?.ok) return json({ ok: false, err: cred?.err || 'cred', lock: cred?.lock || '' });
      return json(await runTest(ctx, cred, who));
    }
    if (b.action === 'acc_test') {   // (696) حساب بوابة إضافي: اختبار + اكتشاف شركاته (المدير بس — نفس einv_ok('test'))
      const r = await runAccTest(ctx, who, b.acc);
      return json(r.json, r.status);
    }
    if (b.action === 'sync') return json(await runSync(ctx, 'manual', who, b.hint || {}));
    if (DW[b.action]) {   // (675) كتابة المسودات: مفتاح الإيقاف p2.einv_draft_w + صلاحية einv.draftw جوه einv_draft_w_ok() (برمز المستخدم) — القفل/البيئة/الشركة جوه runDraftWrite
      const g = await rpcAs('einv_draft_w_ok', {}, auth);
      if (g?.code === 404 || /PGRST202|Could not find/.test(String(g?.err || ''))) return json({ ok: false, err: 'db', msg: 'ملف القاعدة 675 (مسودات البوابة) لسه ما اتطبقش' }, 409);
      if (g?.off) return json({ ok: false, err: 'off', msg: 'إنشاء المسودات موقوف من مفاتيح الإيقاف (einv_draft_w)' }, 409);
      if (!g?.ok) return json({ error: 'لا تملك صلاحية «إنشاء مسودات على بوابة الضرائب»' }, 403);
      // 🔐 (V4.927 · 751) قرارات حساسة بصلاحية لوحدها: حذف مسودة على البوابة ⇒ einv.del · مسودة إشعار دائن/مدين (C/D) ⇒ einv.cdn
      const docs927 = [b.doc, ...(Array.isArray(b.docs) ? b.docs.map((x: any) => x?.doc) : [])].filter(Boolean);
      const need927 = DW[b.action] === 'delete' ? 'einv.del' : (DW[b.action] === 'create' || DW[b.action] === 'update') && docs927.some((d: any) => /^[CD]$/.test(String(d?.documentType || ''))) ? 'einv.cdn' : '';
      if (need927) { const p = await pm927(need927, auth); if (p !== true) return json({ error: need927 === 'einv.del' ? 'لا تملك صلاحية «🗑️ حذف مسودات الفاتورة الإلكترونية»' : 'لا تملك صلاحية «📝 إشعارات دائن/مدين»' }, 403); }
      const r = await runDraftWrite(ctx, DW[b.action], who, b);
      return json(r.json, r.status);
    }
    if (SG[b.action]) {   // (684) التوقيع: einv_sign_ok · الإرسال: einv_submit_ok(n) (مقفول افتراضياً) — الاتنين برمز المستخدم
      const nI = Array.isArray(b.items) ? b.items.length : 0;
      const g = b.action === 'submit' ? await rpcAs('einv_submit_ok', { p_n: nI }, auth) : await rpcAs('einv_sign_ok', {}, auth);
      if (g?.code === 404 || /PGRST202|Could not find/.test(String(g?.err || ''))) return json({ ok: false, err: 'db', msg: 'ملف القاعدة 684 (التوقيع والإرسال) لسه ما اتطبقش' }, 409);
      if (g?.off) return json({ ok: false, err: 'off', msg: b.action === 'submit' ? 'الإرسال لبوابة الضرائب مقفول (einv_submit) — محتاج موافقة المالك الصريحة' : 'التوقيع موقوف من مفاتيح الإيقاف (einv_sign)' }, 409);
      if (b.action === 'submit' && g?.err === 'cap') return json({ ok: false, err: 'cap', cap: g.cap, left: g.left, msg: 'وصلت للحد اليومي للإرسال (' + g.cap + ' مستند)' }, 409);
      if (!g?.ok) return json({ error: b.action === 'submit' ? 'لا تملك صلاحية «إرسال الفواتير لبوابة الضرائب»' : 'لا تملك صلاحية «توقيع الفواتير الإلكترونية»' }, 403);
      const r = b.action === 'sign_prepare' ? await runSignPrepare(ctx, who, b) : b.action === 'sign_check' ? await runSignCheck(ctx, who, b) : await runSubmit(ctx, who, b);
      return json(r.json, r.status);
    }
    if (CX[b.action]) {   // (715) الإلغاء: einv_cancel_ok برمز المستخدم (fail-closed) — الفحص الحي (cancel_check) ما بيعدّش في الحد اليومي
      const g = await rpcAs('einv_cancel_ok', {}, auth);
      if (g?.code === 404 || /PGRST202|Could not find/.test(String(g?.err || ''))) return json({ ok: false, err: 'db', msg: 'ملف القاعدة 715 (إلغاء الفاتورة) لسه ما اتطبقش' }, 409);
      if (g?.off) return json({ ok: false, err: 'off', msg: 'إلغاء الفواتير على بوابة الضرائب مقفول (einv_cancel) — محتاج موافقة المالك الصريحة' }, 409);
      if (g?.err === 'cap' && b.action === 'cancel') return json({ ok: false, err: 'cap', cap: g.cap, msg: 'وصلت للحد اليومي لطلبات الإلغاء (' + g.cap + ')' }, 409);
      if (!g?.ok && g?.err !== 'cap') return json({ error: 'لا تملك صلاحية «🚫 إلغاء الفواتير الإلكترونية»' }, 403);
      const r = await runCancel(ctx, who, b, b.action === 'cancel_check');
      return json(r.json, r.status);
    }
    if (RJ[b.action]) {   // (729 · V4.919 einvrej) رفض مستند مستلم: einv_reject_ok برمز المستخدم (fail-closed) — الفحص الحي (reject_check) ما بيعدّش في الحد اليومي
      const g = await rpcAs('einv_reject_ok', {}, auth);
      if (g?.code === 404 || /PGRST202|Could not find/.test(String(g?.err || ''))) return json({ ok: false, err: 'db', msg: 'ملف القاعدة 729 (رفض الفاتورة المستلمة) لسه ما اتطبقش' }, 409);
      if (g?.off) return json({ ok: false, err: 'off', msg: 'رفض الفواتير المستلمة على بوابة الضرائب مقفول (einv_reject) — محتاج موافقة المالك الصريحة' }, 409);
      if (g?.err === 'cap' && b.action === 'reject') return json({ ok: false, err: 'cap', cap: g.cap, msg: 'وصلت للحد اليومي لطلبات الرفض (' + g.cap + ')' }, 409);
      if (!g?.ok && g?.err !== 'cap') return json({ error: 'لا تملك صلاحية «🚫 رفض الفواتير المستلمة»' }, 403);
      const r = await runReject(ctx, who, b, b.action === 'reject_check');
      return json(r.json, r.status);
    }
    if (LT[b.action]) {   // (743 · V4.924 late924) طلبات الإرسال المتأخر على البوابة: einv_late_portal_ok(p_w) برمز المستخدم — القراءة لأي حد عنده الفاتورة الإلكترونية + p2.einv_latereq · الكتابة einv.latesub/einv.submit/المدير + p2.einv_latereq_w
      const g = await rpcAs('einv_late_portal_ok', { p_w: LT[b.action] === 'create' }, auth);
      if (g?.code === 404 || /PGRST202|Could not find/.test(String(g?.err || ''))) return json({ ok: false, err: 'db', msg: 'ملف القاعدة 743 (طلب الإرسال المتأخر من البوابة) لسه ما اتطبقش' }, 409);
      if (g?.off) return json({ ok: false, err: 'off', msg: LT[b.action] === 'create' ? 'إرسال طلب الإرسال المتأخر للبوابة موقوف من مفاتيح الإيقاف (einv_latereq_w)' : 'طلبات الإرسال المتأخر موقوفة من مفاتيح الإيقاف (einv_latereq)' }, 409);
      if (!g?.ok) return json({ error: LT[b.action] === 'create' ? 'لا تملك صلاحية «⏰ الإرسال المتأخر» أو «📤 الإرسال»' : 'لا تملك صلاحية «الفاتورة الإلكترونية»' }, 403);
      const r = await runLate(ctx, who, b, LT[b.action]);
      return json(r.json, r.status);
    }
    if (SD[b.action]) {   // (V909 · sgdl) برنامج التوقيع من الفولدر الخاص: التحميل لصلاحية التوقيع/التجهيز · الرفع والنشر للمدير بس (app_has برمز المستخدم — admin/all بتعدّي)
      const adm = (await rpcAs('app_has', { p: 'admin' }, auth)) === true;
      if (b.action !== 'signer_dl' && !adm) return json({ error: 'للمدير فقط' }, 403);
      if (!adm && (await rpcAs('app_has', { p: 'einv.draftw' }, auth)) !== true && (await rpcAs('app_has', { p: 'einv.submit' }, auth)) !== true) return json({ error: 'لا تملك صلاحية «توقيع الفواتير الإلكترونية»' }, 403);
      const r = await runSignerDl({ fetch: (u, i) => fetch(u, i), url: URL_, key: KEY, now: () => Date.now() }, b.action, who, b);
      return json(r.json, r.status);
    }
    if (AT[b.action]) {   // (q12 · 702) الصلاحية والإيقاف جوه einv_att_ok برمز المستخدم · التسجيل/التنضيف بمفتاح الخدمة
      const adm = b.action === 'att_gc' ? (await rpcAs('app_has', { p: 'admin' }, auth)) === true : false;
      const rand = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (x) => x.toString(16).padStart(2, '0')).join('');
      const r = await runAtt({ fetch: (u, i) => fetch(u, i), url: URL_, key: KEY, now: () => Date.now(), rand, rpcSvc: (fn, x) => rpcAs(fn, x), rpcUser: (fn, x) => rpcAs(fn, x, auth) }, b.action, who, b, adm);
      return json(r.json, r.status);
    }
    if (b.action === 'taxpayer') {   // (V4.910 · einvxl910) نفس صلاحية المسودات (einv.draft — admin/all بتعدّي)
      if ((await rpcAs('app_has', { p: 'einv.draft' }, auth)) !== true) return json({ error: 'لا تملك صلاحية «مسودات الفاتورة الإلكترونية»' }, 403);
      const r = await runTaxpayer(ctx, String(b.rin || '').replace(/\D/g, '').slice(0, 9), who, /^\d{9}$/.test(String(b.co || '')) ? String(b.co) : '');
      return json(r.json, r.status);
    }
    if (b.action === 'drafts' || b.action === 'draft') {   // (V4.891) صلاحية إضافية einv.draft (app_has بيقرا الصلاحيات من رمز المستخدم نفسه — admin/all بتعدّي)
      if ((await rpcAs('app_has', { p: 'einv.draft' }, auth)) !== true) return json({ error: 'لا تملك صلاحية «مسودات الفاتورة الإلكترونية»' }, 403);
      const co = /^\d{9}$/.test(String(b.co || '')) ? String(b.co) : '';
      const r = b.action === 'drafts' ? await runDrafts(ctx, who, Array.isArray(b.cos) ? b.cos.slice(0, 20).map(String) : co ? [co] : [])
        : await runDraft(ctx, String(b.id || ''), who, co);
      return json(r.json, r.status);
    }
    const r = await runDoc(ctx, b.action, String(b.uuid || ''), who, /^\d{9}$/.test(String(b.co || '')) ? String(b.co) : '', b.lang === 'en' ? 'en' : b.lang === 'ar' ? 'ar' : '');   // (646) co = الشركة · (V4.889) lang
    if (r.res) return new Response(r.res.body, { headers: { ...cors, 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="${String(b.uuid).replace(/[^0-9A-Za-z]/g, '')}.pdf"`, 'Cache-Control': 'no-store' } });
    return json(r.json, r.status);
  } catch (e) {
    const m = String((e as Error)?.message || e);
    return json({ ok: false, err: /^blocked:/.test(m) ? m.slice(0, 80) : 'error', msg: m.slice(0, 120) }, /^blocked:/.test(m) ? 403 : 500);
  }
});
