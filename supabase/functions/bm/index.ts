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
async function tryDevice(kind: string, ref: number | null, args: Record<string, unknown>): Promise<{ ok: true; ref: string } | null> {
  try {
    const r = await rpc('ops_enqueue', { p_kind: kind, p_ref: ref, p_args: args });
    if (!r.ok || !r.data || typeof r.data !== 'object' || r.data.id === undefined || r.data.id === null) return null;
    return { ok: true, ref: 'pc:' + String(r.data.worker || 'device').slice(3, 40) };
  } catch { return null; }
}
// (858) GitHub أو الجهاز — نفس شكل الرد {ok, err?}
async function dispatchOrDevice(wf: string, inputs: Record<string, string>, kind: string, ref: number | null, args: Record<string, unknown>, repo: string = GH_REPO): Promise<{ ok: boolean; err?: string; ref: string }> {
  const dv = await tryDevice(kind, ref, args);
  if (dv) return { ok: true, ref: dv.ref };
  const d = await dispatchWf(wf, inputs, repo);
  return { ok: d.ok, err: d.err, ref: d.ok ? 'gh:' + GH_REF : '' };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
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
    const db = await dispatchOrDevice(WF_BAL, {}, 'balance', null, {});
    return json({ ok: db.ok, kind: 'balance', n: qb.data.n, all: qb.data.all, err: db.err || undefined, ref: db.ref || undefined });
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
    const da = await dispatchOrDevice(WF_TF, dry ? { job_id: String(jid), dry: '1' } : { job_id: String(jid) }, 'transfer', jid, { dry });
    await rpc('bm_job_dispatched', { p_id: jid, p_ok: da.ok, p_err: da.err || '', p_ref: da.ref });
    return json({ ok: da.ok, id: jid, ...ref, kind: 'transfer', dry: dry || undefined, err: da.err || undefined });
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
    const dt = await dispatchOrDevice(WF_TF, dry ? { job_id: String(jid), dry: '1' } : { job_id: String(jid) }, 'transfer', jid, { dry });
    await rpc('bm_job_dispatched', { p_id: jid, p_ok: dt.ok, p_err: dt.err || '', p_ref: dt.ref });
    return json({ ok: dt.ok, id: jid, tx: byTx ? qt.data.tx : undefined, kind: 'transfer', dry: dry || undefined, err: dt.err || undefined });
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
