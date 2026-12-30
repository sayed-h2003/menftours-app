// Edge Function «bm» — بنك مصر، المرحلة 1 (611_bm_probe.sql): زرار «اختبار الدخول» / «استكشاف» في الإعدادات ⇒ هنا ⇒ GitHub Actions.
// • الدالة دي ما بتدخلش البنك خالص ولا بتشوف بيانات الدخول: بتسجّل المهمة (bm_job_req برمز المستخدم نفسه ⇒ المدير بس + القفل)
//   وبعدين بتطلب تشغيل workflow «bank-probe.yml» بـ GitHub workflow_dispatch API، وبتكتب النتيجة (bm_job_dispatched بمفتاح الخدمة).
// • التوكن: سر دالة في Supabase اسمه BM_GH_TOKEN — fine-grained token لريبو المشروع ده بس بصلاحية «Actions: Read and write».
//   المالك بيضيفه بنفسه (Supabase ← Edge Functions ← Secrets)؛ مش بيتطبع ولا بيرجع لأي حد. لو مش موجود ⇒ المهمة بتتقفل «no-token».
//   اختياري: BM_GH_REPO (الافتراضي sayed-h2003/umrah-menftours) · BM_GH_REF (الافتراضي main).
// • الإيقاف: p2.bm_probe = false ⇒ bm_job_req بترفض («off») — مفيش تشغيل.
// • (733) kind 'transfer' ⇒ bank-transfer.yml (تقديم تحويل Maker أو تحديث المستفيدين) — نفس الفكرة: التسجيل برمز المستخدم + dispatch.
//   (761 · V4.928) { kind:'transfer', tx, dry:true } ⇒ bm_tx_out_dry (المدير بس) ⇒ نفس الـworkflow بمدخل dry=1 (تجربة جافة: تعبئة ووقوف قبل التأكيد — من غير تقديم).
// • (747) kind 'vat' ⇒ vat-return.yml: المهمة بتتسجّل من الواجهة (vat_job_req برمز المستخدم — المدير/einv.vat + الملفين) وهنا بس بنتأكد برمز المستخدم نفسه
//   (vat_job_get ⇒ الصلاحية + queued ولسه ما اتبعتتش) وبعدين dispatch + vat_job_dispatched. الملفين ما بيعدّوش من هنا.
// النشر: supabase functions deploy bm --no-verify-jwt (التحقق جوه الدالة) — ضمن deploy-gas.yml.
// • (858 · V4.963) «عامل العمليات» على جهاز الويندوز: قبل أي dispatchWf بنسأل ops_enqueue(kind, ref, args) بمفتاح الخدمة — {id} ⇒ الجهاز هياخد المهمة ومفيش GitHub
//   (bm_job_dispatched/vat_job_dispatched بـ p_ref 'pc:<الجهاز>') · {skip}/{off}/الدالة مش موجودة (PGRST202)/أي خطأ ⇒ GitHub زي النهاردة بالظبط. المفتاح p2.ops_device مقفول افتراضياً.
const URL_ = Deno.env.get('SUPABASE_URL')!, KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, ANON = Deno.env.get('SUPABASE_ANON_KEY') || '';
const GH_TOKEN = Deno.env.get('BM_GH_TOKEN') || '';
const GH_REPO = Deno.env.get('BM_GH_REPO') || 'sayed-h2003/umrah-menftours';
const GH_REF = Deno.env.get('BM_GH_REF') || 'main';
// (V4.964 · مراجعة 863) تجهيز بس (مش مفعّل): مهمة رفع إقرار المرتبات (vat_jobs.kind=paydraft — فيها أسماء وأرقام قومية) ممكن تتنقل للريبو الخاص لما حصته ترجع:
//   BM_GH_REPO_PAY = owner/repo (ولازم vat-return.yml + tools/vat يتنسخوا هناك الأول) — فاضي = نفس BM_GH_REPO (زي دلوقتي).
const GH_REPO_PAY = Deno.env.get('BM_GH_REPO_PAY') || '';
const WF = 'bank-probe.yml';
const WF_BAL = 'bank-balance.yml';
const WF_TF = 'bank-transfer.yml';   // (733 · V4.921) 💸 زر التحويل (Maker) / تحديث المستفيدين
const WF_VAT = 'vat-return.yml';     // (747 · V4.926) 🧾 «جهّز الإقرار على الموقع» (نموذج 10 — مسودة بس)
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'content-type, apikey, authorization, x-client-info', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...cors, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });

async function rpc(fn: string, body: unknown, auth?: string) {
  const r = await fetch(`${URL_}/rest/v1/rpc/${fn}`, { method: 'POST', headers: { apikey: auth ? ANON : KEY, Authorization: auth || `Bearer ${KEY}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const t = await r.text(); let d: any = null; try { d = JSON.parse(t); } catch { /* */ }
  return { ok: r.ok, status: r.status, data: d };
}

async function dispatchWf(wf: string, inputs: Record<string, string>, repo: string = GH_REPO): Promise<{ ok: boolean; err?: string }> {
  if (!GH_TOKEN) return { ok: false, err: 'no-token' };
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo) || !/^[\w./-]+$/.test(GH_REF)) return { ok: false, err: 'bad-repo' };
  const ac = new AbortController(), tm = setTimeout(() => ac.abort(), 15000);
  try {
    const r = await fetch(`https://api.github.com/repos/${repo}/actions/workflows/${wf}/dispatches`, {
      method: 'POST', signal: ac.signal,
      headers: { Authorization: `Bearer ${GH_TOKEN}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'smart-manager-bm', 'Content-Type': 'application/json' },
      body: JSON.stringify({ ref: GH_REF, inputs }),
    });
    await r.body?.cancel();
    if (r.status === 204 || r.status === 200) return { ok: true };
    return { ok: false, err: 'gh-' + r.status };   // 401/403 = التوكن غلط أو صلاحيته ناقصة · 404 = الريبو/الملف · 422 = الفرع/المدخلات
  } catch (e) { return { ok: false, err: 'gh-' + String((e as Error)?.name || 'err').slice(0, 30) }; }
  finally { clearTimeout(tm); }
}

// (858) يحاول يسجّل المهمة لعامل الجهاز. بيرجع {ok:true, ref:'pc:…'} لو الجهاز هياخدها، وإلا null ⇒ GitHub. أي خطأ ⇒ null (مفيش تعطيل).
//  (922) الجهاز مقفول وp2.bm_pc_only شغال ⇒ offline:true ⇒ ما بنبعتش لـGitHub (البنك بيرفض الاتصال من برّه مصر).
async function tryDevice(kind: string, ref: number | null, args: Record<string, unknown>): Promise<{ ok: true; ref: string } | { ok: false; offline: true } | null> {
  try {
    const r = await rpc('ops_enqueue', { p_kind: kind, p_ref: ref, p_args: args });
    if (r.ok && r.data && r.data.offline === true) return { ok: false, offline: true };
    if (!r.ok || !r.data || typeof r.data !== 'object' || r.data.id === undefined || r.data.id === null) return null;
    const wk = String(r.data.worker || 'pc:device'); return { ok: true, ref: /^ph:[a-f0-9]{16}$/.test(wk) ? wk : 'pc:' + wk.slice(3, 40) };   // (928) ph: = الموبايل الاحتياطي
  } catch { return null; }
}
// (858) GitHub أو الجهاز — نفس شكل الرد {ok, err?}
async function dispatchOrDevice(wf: string, inputs: Record<string, string>, kind: string, ref: number | null, args: Record<string, unknown>, repo: string = GH_REPO, phone = ''): Promise<{ ok: boolean; err?: string; ref: string; job?: unknown }> {
  if (phone) {   // (924) اتطلبت من جوه تطبيق الموبايل ⇒ بتتاخد له فوراً بمفتاح مؤقت — ولو اترفضت ما بتتحوّلش لجهاز تاني من غير علم المستخدم
    const t = await rpc('ops_phone_take', { p_worker: phone, p_kind: kind, p_ref: ref, p_args: args }).catch(() => null);
    return t?.ok && t.data?.ok === true ? { ok: true, ref: phone, job: t.data.job } : { ok: false, err: String(t?.data?.why || 'phone-db').slice(0, 20), ref: '' };
  }
  const dv = await tryDevice(kind, ref, args);
  if (dv && !dv.ok) return { ok: false, err: 'pc-off', ref: '' };
  if (dv) return { ok: true, ref: dv.ref };
  const d = await dispatchWf(wf, inputs, repo);
  return { ok: d.ok, err: d.err, ref: d.ok ? 'gh:' + GH_REF : '' };
}

// (917) «الإذن المحدود» لجهاز المكتب: سكربتات البنوك على الجهاز بتنادي هنا (/bm/ops/rest|storage/v1/…) بمفتاح مؤقت من ops_take بدل مفتاح الخدمة.
//  المسموح: دوال البنوك دي بالاسم وللنوع بتاعها بس، ورقم مهمة البنك في الطلب لازم يكون بتاع نفس المهمة (ops_key_ok). أي حاجة تانية 403 من غير تنفيذ. الإقرار الضريبي برّه.
const OPS_BAL = ['bm_balance_job_start', 'bm_balance_store', 'bm_bell_store', 'bm_card_store', 'bm_rcpt_put', 'bm_rcpt_want', 'bm_stmt_force_state', 'bm_stmt_post_log', 'bm_stmt_post_reserve', 'bm_stmt_req_put', 'bm_stmt_rules_put', 'bm_stmt_store', 'bm_tx_store', 'bm_job_alive', 'bm_job_finish'];
const OPS_TF = ['bm_tx_out_claim', 'bm_tx_dry_claim', 'bm_aux_claim', 'bm_tx_out_state', 'bm_banks_store', 'bm_benef_store', 'bm_ben_add_state', 'bm_ben_add_otp_take', 'bm_otp_take', 'bm_own_go', 'bm_own_need_otp', 'bm_job_alive', 'bm_job_finish'];
const OPS_PR = ['bm_job_claim', 'bm_cred', 'bm_job_alive', 'bm_job_finish'];
const OPS_FN: Record<string, string[]> = { balance: OPS_BAL, transfer: OPS_TF, probe: OPS_PR, explore: OPS_PR };
const OPS_FREE = ['bm_balance_due', 'bm_stmt_auto_state', 'bm_balance_job_start'];   // من غير رقم مهمة — لمزامنة الأرصدة بس
async function opsRelay(req: Request, kind: string, rest: string, q: URLSearchParams): Promise<Response> {
  const no = (why: string, st = 403) => json({ code: 'OPS', message: why }, st);
  const key = (req.headers.get('authorization') || '').replace(/^Bearer /, ''); if (!/^[a-f0-9]{64}$/.test(key)) return no('key', 401);
  const chk = async (job: number | null) => { const r = await rpc('ops_key_ok', { p_key: key, p_job: job }); if (!r.ok) throw new Error('chk'); return r.data?.ok === true ? r.data : null; };   // عطل مؤقت ⇒ 503 (السكربت بيعيد) مش 401
  const H = { apikey: KEY, Authorization: `Bearer ${KEY}` };
  const pass = async (r: Response) => new Response(await r.arrayBuffer(), { status: r.status, headers: { 'Content-Type': r.headers.get('content-type') || 'application/json', 'Cache-Control': 'no-store' } });
  const m = /^rpc\/([a-z_0-9]{3,40})$/.exec(rest);
  if (kind === 'rest' && m && req.method === 'POST') {
    const fn = m[1]; let b: any = null; try { b = await req.json(); } catch { /* */ } if (!b || typeof b !== 'object' || Array.isArray(b)) return no('body', 400);
    const ids = ['p_id', 'p_job'].filter((k) => k in b && !(fn === 'bm_rcpt_put' && k === 'p_id') && !(fn === 'bm_stmt_post_log' && k === 'p_id')), jb = ids.length === 1 ? Number(b[ids[0]]) : NaN, free = OPS_FREE.includes(fn);
    if (!free && !(Number.isInteger(jb) && jb > 0)) return no('job', 400);
    const j = await chk(free ? null : jb); if (!j) return no('key', 401);
    if (free ? j.kind !== 'balance' : !(OPS_FN[j.kind] || []).includes(fn)) return no('fn');
    if (j.kind === 'transfer' && ((j.dry && fn === 'bm_tx_out_claim') || (fn === 'bm_aux_claim' && j.dry && b.p_dry !== true))) return no('dry');   // المهمة الجافة ما تتحوّلش حقيقية
    const r = await fetch(`${URL_}/rest/v1/rpc/${fn}`, { method: 'POST', headers: { ...H, 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
    if (fn !== 'bm_balance_job_start' || !r.ok) return pass(r);
    const t = await r.text(); let d: any = null; try { d = JSON.parse(t); } catch { /* */ }
    if (d?.ok === true && Number(d.id) > 0) { const a = await rpc('ops_key_add', { p_key: key, p_job: Number(d.id) }); if (!a.ok || a.data !== true) { await rpc('bm_job_finish', { p_id: Number(d.id), p_st: 'failed', p_stop: 'crash', p_sum: 'تعذّر ربط المهمة بجهاز المكتب', p_report: null }); return no('bind', 409); } }
    return new Response(t, { status: 200, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  }
  const j = await chk(null); if (!j) return no('key', 401);
  if (kind === 'rest' && rest === 'bm_jobs' && req.method === 'GET' && j.kind === 'transfer') {   // «فيه جلسة تانية شغالة لنفس الدخول؟» — id,kind بس
    const p = new URLSearchParams({ select: 'id,kind', status: 'eq.running', limit: '5' }), rx: Record<string, RegExp> = { login_id: /^eq\.\d{1,12}$/, id: /^neq\.\d{1,12}$/, started_at: /^gte\.[0-9T:.+Z-]{10,40}$/ };
    for (const k of Object.keys(rx)) { const v = q.get(k) || ''; if (!rx[k].test(v)) return no('query', 400); p.set(k, v); }
    return pass(await fetch(`${URL_}/rest/v1/bm_jobs?${p}`, { headers: H }));
  }
  if (kind === 'storage') {
    const up = /^object\/(bm-rcpt\/l\d{1,12}\/[a-z_]{1,20}\/[\w.-]{1,120}\.pdf|bm-dry\/dry\/j(\d{1,12})\/[\w.-]{1,80}\.jpg)$/.exec(rest), pdf = !!up && !up[2];
    if (up && req.method === 'POST') {
      if (pdf ? j.kind !== 'balance' : j.kind !== 'transfer' || Number(up[2]) !== Number(j.ref)) return no('path');
      const buf = await req.arrayBuffer(); if (buf.byteLength > 3e6) return no('big', 413);
      return pass(await fetch(`${URL_}/storage/v1/${rest}`, { method: 'POST', headers: { ...H, 'Content-Type': pdf ? 'application/pdf' : 'image/jpeg', 'x-upsert': 'true' }, body: buf }));
    }
    if (j.kind === 'transfer' && ((rest === 'object/list/bm-dry' && req.method === 'POST') || (rest === 'object/bm-dry' && req.method === 'DELETE'))) {
      const b: any = await req.json().catch(() => null), del = req.method === 'DELETE';
      if (del ? !Array.isArray(b?.prefixes) || b.prefixes.length > 200 || !b.prefixes.every((x: unknown) => /^dry\/j\d{1,12}\/[\w.-]{1,80}$/.test(String(x)) && !String(x).startsWith(`dry/j${j.ref}/`)) : !/^dry\/(j\d{1,12}\/)?$/.test(String(b?.prefix))) return no('path');
      return pass(await fetch(`${URL_}/storage/v1/${rest}`, { method: req.method, headers: { ...H, 'Content-Type': 'application/json' }, body: JSON.stringify(del ? { prefixes: b.prefixes } : { prefix: b.prefix, limit: 100, offset: 0 }) }));
    }
  }
  return no('path');
}

// (924) تطبيق الموبايل: نبضة/قفل المهمة بنفس مفتاحها المؤقت
async function phoneNote(req: Request, what: string): Promise<Response> {
  const key = (req.headers.get('authorization') || '').replace(/^Bearer /, ''); if (!/^[a-f0-9]{64}$/.test(key)) return json({ ok: false }, 401);
  const b: any = await req.json().catch(() => ({})), n = (v: unknown) => (Number.isInteger(v) ? v : null);
  const r = await rpc(what === 'beat' ? 'ops_key_beat' : 'ops_key_done', what === 'beat' ? { p_key: key } : { p_key: key, p_ok: b?.ok === true, p_rc: n(b?.rc), p_ms: n(b?.ms), p_err: String(b?.err || '').slice(0, 160) }).catch(() => null);
  return r?.ok ? json({ ok: r.data === true || r.data?.ok === true }) : json({ ok: false }, 503);
}

// (928) تطبيق الموبايل في الخلفية بمفتاح الجهاز الدائم: تنبيهات صاحبه + مهمة بنك لو هو الاحتياطي (كل القواعد جوه ph_agent_tick)
async function phoneAgent(req: Request): Promise<Response> {
  const key = (req.headers.get('authorization') || '').replace(/^Bearer /, ''); if (!/^[a-f0-9]{64}$/.test(key)) return json({ ok: false }, 401);
  const b: any = await req.json().catch(() => ({})), r = await rpc('ph_agent_tick', { p_key: key, p_ready: b?.ready === true, p_ack: b && typeof b === 'object' ? { o: String(b.ack?.o ?? ''), m: String(b.ack?.m ?? ''), f: String(b.ack?.f ?? ''), rd: String(b.ack?.rd ?? '').slice(0, 3000), sh: String(b.ack?.sh ?? '').slice(0, 3000), tok: String(b.tok ?? '').slice(0, 1000) } : null }).catch(() => null);
  if (!r?.ok || !r.data) return json({ ok: false }, 503);
  if (r.data.push === true) { const c = fcmClient(); if (c) r.data.fcm = c; } delete r.data.push;   // (931) إعدادات Firebase العامة (مش سر) للموبايل المسجّل بس
  return json(r.data, r.data.why === 'key' ? 401 : 200);
}

// ===== (931) إشعارات لحظية: القاعدة بتنادي هنا ⇒ إشارة FCM «فيه جديد» من غير أي محتوى، والتطبيق بيجيب التفاصيل بمفتاحه =====
// الأسرار (المالك بيضيفها في أسرار دوال Supabase): FCM_SA = ملف حساب الخدمة · FCM_CLIENT = google-services.json
function fcmClient(): Record<string, string> | null {
  try {
    const g = JSON.parse(Deno.env.get('FCM_CLIENT') || ''), c = (g.client || []).find((x: any) => x?.client_info?.android_client_info?.package_name === 'com.menftours.smartphone');
    const o = { p: g.project_info?.project_id, s: g.project_info?.project_number, a: c?.client_info?.mobilesdk_app_id, k: c?.api_key?.[0]?.current_key };
    return Object.values(o).every((v) => typeof v === 'string' && v) ? o as Record<string, string> : null;
  } catch { return null; }
}
let fcmTok = { v: '', exp: 0 }; const FCM_GAP = Number(Deno.env.get('FCM_GAP_MS') || 10500);
const b64u = (x: string | Uint8Array) => btoa(typeof x === 'string' ? x : String.fromCharCode(...x)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
async function fcmAuth(sa: any): Promise<string> {
  const now = Math.floor(Date.now() / 1000); if (fcmTok.v && fcmTok.exp > now + 120) return fcmTok.v;
  const u = b64u(JSON.stringify({ alg: 'RS256', typ: 'JWT' })) + '.' + b64u(JSON.stringify({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/firebase.messaging', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 }));
  const der = Uint8Array.from(atob(String(sa.private_key).replace(/-----[^-]+-----|\s/g, '')), (c) => c.charCodeAt(0));
  const k = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']), sg = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', k, new TextEncoder().encode(u)));
  const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=' + u + '.' + b64u(sg), signal: AbortSignal.timeout(10000) }), j: any = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) throw new Error('auth ' + r.status); fcmTok = { v: j.access_token, exp: now + Number(j.expires_in || 3600) }; return fcmTok.v;
}
async function phonePush(req: Request): Promise<Response> {
  const sec = req.headers.get('x-ph-sec') || ''; if (!/^[a-f0-9]{32,}$/.test(sec)) return json({ ok: false }, 401);
  let sa: any = null; try { sa = JSON.parse(Deno.env.get('FCM_SA') || ''); } catch { /* لسه ما اتضافش */ }
  if (!sa?.project_id || !sa.private_key || !sa.client_email) return json({ ok: false, err: 'no-key' }, 503);   // قبل القايمة: الإشارة ما تتحسبش اتبعتت
  const sv = await rpc('ph_push_fail', { p_sec: sec }).catch(() => null); if (!sv?.ok) return json({ ok: false }, 503); if (sv.data !== true) return json({ ok: false }, 401);   // السر الأول
  let at = ''; try { at = await fcmAuth(sa); } catch { return json({ ok: false, err: 'fcm-auth' }, 502); }
  let n = 0, bad = 0; const send = async (t: string) => {
    for (let i = 0; i < 3; i++) {
      let st = 0, e = ''; try { const r = await fetch('https://fcm.googleapis.com/v1/projects/' + encodeURIComponent(sa.project_id) + '/messages:send', { method: 'POST', headers: { Authorization: 'Bearer ' + at, 'Content-Type': 'application/json' }, body: JSON.stringify({ message: { token: t, data: { n: '1' }, android: { priority: 'HIGH', ttl: '3600s', collapse_key: 'n' } } }), signal: AbortSignal.timeout(10000) }); st = r.status; if (r.ok) { await r.body?.cancel(); n++; return; } e = (await r.text()).slice(0, 2000); } catch { /* شبكة */ }
      if (st === 404 || /UNREGISTERED|SENDER_ID_MISMATCH/.test(e)) { await rpc('ph_push_fail', { p_sec: sec, p_tok: t, p_gone: true }).catch(() => null); bad++; return; }
      if (st && st < 500 && st !== 429) break; await new Promise((r) => setTimeout(r, 1000 * (i + 1)));
    }
    bad++; await rpc('ph_push_fail', { p_sec: sec, p_tok: t }).catch(() => null);   // عطل مؤقت ⇒ تتبعت تاني مع أول حدث
  };
  for (let k = 0; k < 2; k++) {   // تحت مهلة pg_net (20 ث) · again = فيه جديد جه بعد إشارة من أقل من 10 ثواني ⇒ إشارة ختامية
    const l = await rpc('ph_push_list', { p_sec: sec, p_last: k > 0 }).catch(() => null); if (!l?.ok || !l.data?.ok) return json({ ok: false }, 503);
    await Promise.all((l.data.t || []).map(send)); if (!l.data.again || k) break; await new Promise((r) => setTimeout(r, FCM_GAP));
  }
  return json({ ok: true, n, bad });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
  { const u = new URL(req.url), pd = /\/ops\/(done|beat)$/.exec(u.pathname), m = /\/ops\/(rest|storage)\/v1\/(.+)$/.exec(u.pathname); if (pd && req.method === 'POST') return await phoneNote(req, pd[1]); if (/\/ops\/agent$/.test(u.pathname) && req.method === 'POST') return await phoneAgent(req); if (/\/ops\/push$/.test(u.pathname) && req.method === 'POST') return await phonePush(req); if (m) { try { return await opsRelay(req, m[1], m[2], u.searchParams); } catch { return json({ code: 'OPS', message: 'relay' }, 503); } } }   // (917)
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  let b: any = {}; try { b = await req.json(); } catch { /* */ }
  // (653) المزامنة التلقائية من القاعدة: pg_cron «bm-auto» ⇒ bm_auto_fire ⇒ هنا بسر داخلي (BM_AUTO_SEC) ⇒ نفس بوابة bm_balance_due ⇒ bank-balance.yml.
  if (b.action === 'auto') {
    const d = await rpc('bm_auto_due', { p_sec: String(b.sec || '').slice(0, 200) });
    if (!d.ok || !d.data?.ok) return json({ error: 'auth' }, 401);
    if (!d.data.due) return json({ ok: true, idle: true, why: d.data.why || '' });
    const r = await dispatchOrDevice(WF_BAL, { auto: '1' }, 'balance', null, { auto: '1' });
    return json({ ok: r.ok, kind: 'auto', err: r.err || undefined, ref: r.ref || undefined });
  }
  const auth = req.headers.get('authorization') || '';
  if (!/^Bearer .{20,}/.test(auth)) return json({ error: 'auth' }, 401);
  if (b.action !== 'run') return json({ error: 'action' }, 400);
  let phone = '';   // (924) الموبايل لازم يكون متسجّل بنفس المستخدم (مدير) — قبل تسجيل أي مهمة
  if (b.phone !== undefined && (b.kind === 'balance' || b.kind === 'transfer')) {
    if (!/^ph:[a-f0-9]{16}$/.test(String(b.phone))) return json({ ok: false, err: 'phone-bad' }, 400);
    const pv = await rpc('ops_phone_dev', { p_worker: String(b.phone) }, auth);
    if (!pv.ok || pv.data?.ok !== true || pv.data.mine !== true) return json({ ok: false, err: 'phone-off' });
    phone = String(b.phone);
  }
  // مزامنة الأرصدة الآن (للمدير): بتتأكد من المدير + التفعيل + مفيش مهمة شغّالة (bm_balance_req) ⇒ تشغيل bank-balance.yml.
  // البوابة الحقيقية (ساعات/50د/اختيار الأقدم) جوه bm_balance_job_start وقت تشغيل الـworkflow. مفيش job_id — الـworkflow بيعمل المهمة بنفسه.
  if (b.kind === 'balance') {
    // login: null/'*' = كل الشركات · رقم صحيح ≥ 0 = شركة واحدة (0 = الحساب الأساسي)
    const raw = b.login, pl = raw === null || raw === undefined || raw === '*' || raw === '' ? null : Number(raw);
    if (pl !== null && !(Number.isInteger(pl) && pl >= 0 && pl < 1e12)) return json({ ok: false, err: 'bad-login' }, 400);
    // (721 · V4.914) scope: 'cards' = زرار «مزامنة البطاقات والكشوف» المنفصل (بيتبعت بس لو موجود عشان القاعدة القديمة تفضل شغالة)
    // (855 · V4.962) scope: 'quick' = «⚡ تحديث سريع» (أرصدة بس) — القاعدة القديمة/المفتاح bm_quick مقفول ⇒ بتسجّله 'full' (مزامنة عادية)
    const scope = b.scope === 'cards' ? 'cards' : b.scope === 'quick' ? 'quick' : '';
    const qb = await rpc('bm_balance_req', scope ? { p_login: pl, p_scope: scope } : { p_login: pl }, auth);
    if (!qb.ok) return json({ ok: false, err: qb.status === 403 || qb.data?.code === '42501' ? 'admin' : (qb.data?.code === 'PGRST202' ? 'no-621' : 'db') }, qb.status === 403 ? 403 : 200);
    if (!qb.data?.ok) return json(qb.data || { ok: false, err: 'db' });
    const db = await dispatchOrDevice(WF_BAL, {}, 'balance', null, {}, GH_REPO, phone);
    return json({ ok: db.ok, kind: 'balance', n: qb.data.n, all: qb.data.all, err: db.err || undefined, ref: db.ref || undefined, job: db.job });
  }
  // (733 · V4.921) 💸 التحويل: { kind:'transfer', tx:<رقم الطلب> } ⇒ bm_tx_out_submit · { kind:'transfer', benef:true, login } ⇒ bm_benef_sync_req (تحديث المستفيدين بس).
  //  الصلاحية (bm.transfer/المدير) + المفاتيح (p2.bm_tf + p2.bm_tf_submit) + المستفيد المعتمد + القفل كلهم جوه القاعدة برمز المستخدم نفسه.
  //  same=true (نفس الطلب اتبعت قبل كده ومهمته لسه شغّالة) ⇒ مفيش تشغيل تاني.
  // (840) { kind:'transfer', add:<bm_benef_add.id> } إضافة مستفيد لقائمة البنك · { kind:'transfer', own:<bm_tx_out.id> } بين حسابات الشركة — dry:true = تجربة جافة، وإلا seen إجباري (اللي المدير شافه وأكّده). المدير + المفاتيح + القفل جوه القاعدة.
  if (b.kind === 'transfer' && (b.add !== undefined || b.own !== undefined)) {
    const isAdd = b.add !== undefined, aid = Number(isAdd ? b.add : b.own), dry = b.dry === true, sn = b.seen && typeof b.seen === 'object' ? b.seen : null;
    if (!(Number.isInteger(aid) && aid > 0 && aid < 1e12) || (b.add !== undefined && b.own !== undefined) || b.tx !== undefined) return json({ ok: false, err: 'bad-tx' }, 400);
    if (!dry && !sn) return json({ ok: false, err: 'seen-changed' });
    const s = (k: string, n: number) => String(sn?.[k] ?? '').slice(0, n);
    const seen = isAdd ? { tail: s('tail', 4), name: s('name', 140) } : { from: s('from', 15), to: s('to', 15), amount: s('amount', 24), cur: s('cur', 8), confirm: s('confirm', 5) };
    const qa = await rpc((isAdd ? 'bm_ben_add_' : 'bm_own_') + (dry ? 'dry' : 'submit'), dry ? { p_id: aid } : { p_id: aid, p_seen: seen }, auth);
    if (!qa.ok) return json({ ok: false, err: qa.status === 403 || qa.data?.code === '42501' ? 'perm' : (qa.data?.code === 'PGRST202' ? 'no-840' : 'db') }, qa.status === 403 ? 403 : 200);
    if (!qa.data?.ok) return json(qa.data || { ok: false, err: 'db' });
    const jid = Number(qa.data.id), ref = isAdd ? { add: aid } : { tx: aid };
    if (qa.data.same) return json({ ok: true, id: jid, ...ref, same: true, dry: dry || undefined });
    const da = await dispatchOrDevice(WF_TF, dry ? { job_id: String(jid), dry: '1' } : { job_id: String(jid) }, 'transfer', jid, { dry }, GH_REPO, phone);
    await rpc('bm_job_dispatched', { p_id: jid, p_ok: da.ok, p_err: da.err || '', p_ref: da.ref });
    return json({ ok: da.ok, job: da.job, id: jid, ...ref, kind: 'transfer', dry: dry || undefined, err: da.err || undefined });
  }
  if (b.kind === 'transfer') {
    const txId = Number(b.tx), byTx = b.benef !== true, dry = byTx && b.dry === true;   // (761) dry لازم true صريح
    if (byTx && !(Number.isInteger(txId) && txId > 0 && txId < 1e12)) return json({ ok: false, err: 'bad-tx' }, 400);
    const seen = byTx && !dry && b.seen && typeof b.seen === 'object' ? { mode: String(b.seen.mode ?? '').slice(0, 10), amount: String(b.seen.amount ?? '').slice(0, 24) } : null;   // (806) النوع والمبلغ اللي المستخدم شافهم (الواجهة القديمة ما بتبعتوش)
    const pl = Number(b.login ?? 0);
    if (!byTx && !(Number.isInteger(pl) && pl >= 0 && pl < 1e12)) return json({ ok: false, err: 'bad-login' }, 400);
    const qt = dry ? await rpc('bm_tx_out_dry', { p_id: txId }, auth) : byTx ? (seen ? await rpc('bm_tx_out_submit_seen', { p_id: txId, p_seen: seen }, auth) : await rpc('bm_tx_out_submit', { p_id: txId }, auth)) : await rpc('bm_benef_sync_req', { p_login: pl }, auth);
    if (!qt.ok) return json({ ok: false, err: qt.status === 403 || qt.data?.code === '42501' ? 'perm' : (qt.data?.code === 'PGRST202' ? (dry ? 'no-761' : 'no-733') : 'db') }, qt.status === 403 ? 403 : 200);
    if (!qt.data?.ok) return json(qt.data || { ok: false, err: 'db' });
    const jid = Number(qt.data.id);
    if (qt.data.same) return json({ ok: true, id: jid, tx: qt.data.tx, same: true, dry: dry || undefined });
    const dt = await dispatchOrDevice(WF_TF, dry ? { job_id: String(jid), dry: '1' } : { job_id: String(jid) }, 'transfer', jid, { dry }, GH_REPO, phone);
    await rpc('bm_job_dispatched', { p_id: jid, p_ok: dt.ok, p_err: dt.err || '', p_ref: dt.ref });
    return json({ ok: dt.ok, job: dt.job, id: jid, tx: byTx ? qt.data.tx : undefined, kind: 'transfer', dry: dry || undefined, err: dt.err || undefined });
  }
  // (747 · V4.926) 🧾 إقرار ق.م: { kind:'vat', job:<vat_jobs.id> }
  if (b.kind === 'vat') {
    const jid = Number(b.job);
    if (!(Number.isInteger(jid) && jid > 0 && jid < 1e12)) return json({ ok: false, err: 'bad-job' }, 400);
    const qv = await rpc('vat_job_get', { p_id: jid }, auth);
    if (!qv.ok) return json({ ok: false, err: qv.status === 403 || qv.data?.code === '42501' ? 'perm' : (qv.data?.code === 'PGRST202' ? 'no-747' : 'db') }, qv.status === 403 ? 403 : 200);
    if (!qv.data?.ok || qv.data.none) return json({ ok: false, err: 'not-found' });
    if (qv.data.status !== 'queued') return json({ ok: false, err: 'state:' + String(qv.data.status).slice(0, 12) });
    if (qv.data.dispatched_at) return json({ ok: true, id: jid, same: true });
    const dv = await dispatchOrDevice(WF_VAT, { job_id: String(jid) }, 'vat', jid, {}, /^(paydraft|paysubmit|vatsubmit)$/.test(String(qv.data.kind)) && GH_REPO_PAY ? GH_REPO_PAY : GH_REPO);   // (964) paydraft ⇒ BM_GH_REPO_PAY لو متظبط · (904) ومهام التقديم زيها
    await rpc('vat_job_dispatched', { p_id: jid, p_ok: dv.ok, p_err: dv.err || '', p_ref: dv.ref });
    return json({ ok: dv.ok, id: jid, kind: 'vat', err: dv.err || undefined });
  }
  const kind = b.kind === 'explore' ? 'explore' : b.kind === 'login' ? 'login' : '';
  if (!kind) return json({ error: 'kind' }, 400);
  // التسجيل برمز المستخدم نفسه: app_has('admin') + القفل + سجل التتبع جوه القاعدة
  const q = await rpc('bm_job_req', { p_kind: kind, p_force: b.force === true }, auth);
  if (!q.ok) return json({ ok: false, err: q.status === 403 || q.data?.code === '42501' ? 'admin' : (q.data?.code === 'PGRST202' ? 'no-611' : 'db') }, q.status === 403 ? 403 : 200);
  if (!q.data?.ok) return json(q.data || { ok: false, err: 'db' });
  const id = Number(q.data.id);
  // (V4.921) «استكشاف التحويلات والمستفيدين»: نفس مهمة الاستكشاف + مدخل forms=1 للـworkflow (قراءة نماذج بس — الحارس زي ما هو). من غير تغيير في القاعدة.
  const forms = kind === 'explore' && b.forms === true;
  const d = await dispatchOrDevice(WF, forms ? { job_id: String(id), forms: '1' } : { job_id: String(id) }, kind === 'explore' ? 'explore' : 'probe', id, forms ? { forms: true } : {});
  await rpc('bm_job_dispatched', { p_id: id, p_ok: d.ok, p_err: d.err || '', p_ref: d.ref });
  return json({ ok: d.ok, id, err: d.err || undefined });
});
