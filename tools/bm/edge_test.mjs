#!/usr/bin/env node
// اختبار دالة الحافة bm محلياً (node --experimental-strip-types tools/bm/edge_test.mjs) — Deno + fetch وهميين.
// بيثبت: المستخدم مش مدير ⇒ 403 من غير تشغيل · من غير BM_GH_TOKEN ⇒ المهمة بتتقفل no-token · بالتوكن ⇒ workflow_dispatch صح (الريبو/الملف/الفرع/job_id)
//        والتوكن مش في الرد · GitHub رفض ⇒ المهمة بتتقفل gh-<status> · المهمة اترفضت من القاعدة (busy) ⇒ مفيش تشغيل.
import path from 'node:path'; import fs from 'node:fs'; import os from 'node:os'; import { pathToFileURL } from 'node:url';
const HERE = path.dirname(new URL(import.meta.url).pathname);
let fails = 0; const ok = (c, m) => { if (!c) fails++; console.log((c ? '  ✔ ' : '  ✖ ') + m); };

async function load(envs) {
  let handler = null;
  globalThis.Deno = { env: { get: (k) => envs[k] }, serve: (h) => { handler = h; } };
  const f = path.join(os.tmpdir(), 'bm_edge_' + process.pid + '_' + Math.random().toString(36).slice(2) + '.ts');   // نسخة جديدة لكل تحميل (الثوابت بتتقري من env وقت التحميل)
  fs.copyFileSync(path.join(HERE, '../../supabase/functions/bm/index.ts'), f);
  try { await import(pathToFileURL(f).href); } finally { fs.unlinkSync(f); }
  return handler;
}
async function call(envs, db, gh, auth = 'Bearer ' + 'u'.repeat(40), body = { action: 'run', kind: 'login' }) {
  const log = [];
  globalThis.fetch = async (url, o) => {
    const u = String(url); log.push({ u, o });
    if (u.includes('/rest/v1/rpc/')) { const fn = u.split('/').pop(); const r = db(fn, JSON.parse(o.body), o.headers.Authorization); return new Response(JSON.stringify(r.b), { status: r.st || 200 }); }
    if (u.startsWith('https://api.github.com/')) return new Response(null, { status: gh });
    return new Response('', { status: 404 });
  };
  const h = await load(envs);
  const res = await h(new Request('https://x/functions/v1/bm', { method: 'POST', headers: { authorization: auth, 'content-type': 'application/json' }, body: JSON.stringify(body) }));
  return { st: res.status, j: await res.json(), log };
}
const ENV = { SUPABASE_URL: 'https://db.local', SUPABASE_SERVICE_ROLE_KEY: 'svc', SUPABASE_ANON_KEY: 'anon' };
const dbOk = (marks) => (fn, b, a) => { if (fn === 'bm_job_req') return a === 'Bearer svc' ? { st: 500, b: {} } : { b: { ok: true, id: 41 } }; if (fn === 'bm_job_dispatched') { marks.push(b); return { b: { ok: true } }; } return { st: 404, b: {} }; };

console.log('▶ edge bm');
{ const r = await call(ENV, () => ({ st: 403, b: { code: '42501', message: 'للمدير فقط' } }), 204);
  ok(r.st === 403 && r.j.err === 'admin' && !r.log.some((x) => x.u.includes('github')), 'مش مدير ⇒ 403 ومفيش تشغيل'); }
{ const m = []; const r = await call(ENV, dbOk(m), 204);
  ok(r.j.ok === false && r.j.err === 'no-token' && m[0] && m[0].p_ok === false && m[0].p_err === 'no-token' && !r.log.some((x) => x.u.includes('github')), 'من غير BM_GH_TOKEN ⇒ no-token والمهمة اتقفلت'); }
{ const m = []; const r = await call({ ...ENV, BM_GH_TOKEN: 'github_pat_SECRET123' }, dbOk(m), 204, undefined, { action: 'run', kind: 'explore' });
  const g = r.log.find((x) => x.u.includes('github'));
  ok(r.j.ok === true && r.j.id === 41 && m[0].p_ok === true, 'بالتوكن ⇒ اتبعت والمهمة dispatched');
  ok(g && g.u === 'https://api.github.com/repos/sayed-h2003/umrah-menftours/actions/workflows/bank-probe.yml/dispatches' && JSON.parse(g.o.body).ref === 'main' && JSON.parse(g.o.body).inputs.job_id === '41' && g.o.headers.Authorization === 'Bearer github_pat_SECRET123', 'workflow_dispatch: الريبو/الملف/الفرع/job_id');
  ok(!JSON.stringify(r.j).includes('SECRET123'), 'التوكن مش في الرد');
  const req = r.log.find((x) => x.u.endsWith('/bm_job_req'));
  ok(req && req.o.headers.Authorization === 'Bearer ' + 'u'.repeat(40) && JSON.parse(req.o.body).p_kind === 'explore', 'bm_job_req برمز المستخدم نفسه (المدير + القفل جوه القاعدة)'); }
// (V4.921) forms: بس مع explore و forms === true ⇒ مدخل forms='1'؛ غير كده المدخلات زي ما هي (job_id بس)
for (const [body, want, lbl] of [[{ action: 'run', kind: 'explore', forms: true }, '1', 'explore+forms ⇒ forms=1'], [{ action: 'run', kind: 'explore' }, undefined, 'explore من غير forms ⇒ job_id بس'],
  [{ action: 'run', kind: 'login', forms: true }, undefined, 'login+forms ⇒ متجاهَل'], [{ action: 'run', kind: 'explore', forms: 'yes' }, undefined, 'forms مش true بالظبط ⇒ متجاهَل']]) {
  const m = []; const r = await call({ ...ENV, BM_GH_TOKEN: 't' }, dbOk(m), 204, undefined, body);
  const g = r.log.find((x) => x.u.includes('github')), inp = g ? JSON.parse(g.o.body).inputs : {};
  ok(r.j.ok === true && inp.job_id === '41' && inp.forms === want && Object.keys(inp).length === (want ? 2 : 1), lbl + ' ' + JSON.stringify(inp));
}
{ const m = []; const r = await call({ ...ENV, BM_GH_TOKEN: 't' }, dbOk(m), 403);
  ok(r.j.ok === false && r.j.err === 'gh-403' && m[0].p_ok === false && m[0].p_err === 'gh-403', 'GitHub رفض ⇒ gh-403 والمهمة اتقفلت'); }
{ const r = await call({ ...ENV, BM_GH_TOKEN: 't' }, () => ({ b: { ok: false, err: 'busy' } }), 204);
  ok(r.j.err === 'busy' && !r.log.some((x) => x.u.includes('github')), 'القاعدة رفضت (busy) ⇒ مفيش تشغيل'); }
{ const r = await call(ENV, () => ({ b: {} }), 204, 'Bearer short');
  ok(r.st === 401, 'من غير رمز ⇒ 401'); }
// ── (733) 💸 التحويل ──
console.log('▶ edge bm — transfer');
const dbTf = (marks, resp) => (fn, b, a) => { marks.push({ fn, b, a }); if (fn === 'bm_tx_out_submit' || fn === 'bm_benef_sync_req') return a === 'Bearer svc' ? { st: 500, b: {} } : { b: resp }; if (fn === 'bm_job_dispatched') return { b: { ok: true } }; return { st: 404, b: {} }; };
{ const m = []; const r = await call({ ...ENV, BM_GH_TOKEN: 't' }, (fn, b, a) => (m.push(fn), { st: 403, b: { code: '42501' } }), 204, undefined, { action: 'run', kind: 'transfer', tx: 5 });
  ok(r.st === 403 && r.j.err === 'perm' && !r.log.some((x) => x.u.includes('github')), 'من غير صلاحية bm.transfer ⇒ 403 ومفيش تشغيل'); }
{ const m = []; const r = await call({ ...ENV, BM_GH_TOKEN: 't' }, dbTf(m, { ok: false, err: 'submit-off' }), 204, undefined, { action: 'run', kind: 'transfer', tx: 5 });
  ok(r.j.ok === false && r.j.err === 'submit-off' && !r.log.some((x) => x.u.includes('github')), 'التقديم مقفول (p2) ⇒ الرد زي ما هو ومفيش تشغيل'); }
{ const m = []; const r = await call({ ...ENV, BM_GH_TOKEN: 't' }, dbTf(m, { ok: false, err: 'pending' }), 204, undefined, { action: 'run', kind: 'transfer', tx: 5 });
  ok(r.j.err === 'pending' && !r.log.some((x) => x.u.includes('github')), 'مستفيد مستني موافقة ⇒ مفيش تشغيل'); }
{ const r = await call({ ...ENV, BM_GH_TOKEN: 't' }, () => ({ b: {} }), 204, undefined, { action: 'run', kind: 'transfer', tx: 'x' });
  ok(r.st === 400 && r.j.err === 'bad-tx', 'رقم طلب غلط ⇒ 400'); }
{ const m = []; const r = await call({ ...ENV, BM_GH_TOKEN: 'github_pat_SECRET9' }, dbTf(m, { ok: true, id: 77, tx: 5 }), 204, undefined, { action: 'run', kind: 'transfer', tx: 5 });
  const g = r.log.find((x) => x.u.includes('github')), sub = m.find((x) => x.fn === 'bm_tx_out_submit'), dp = m.find((x) => x.fn === 'bm_job_dispatched');
  ok(r.j.ok === true && r.j.id === 77 && r.j.tx === 5, 'اتقدّم ⇒ ok + رقم المهمة');
  ok(sub && sub.b.p_id === 5 && sub.a === 'Bearer ' + 'u'.repeat(40), 'bm_tx_out_submit برمز المستخدم نفسه');
  ok(g && /\/workflows\/bank-transfer\.yml\/dispatches$/.test(g.u) && JSON.parse(g.o.body).inputs.job_id === '77', 'workflow_dispatch لـbank-transfer.yml بـjob_id');
  ok(dp && dp.b.p_id === 77 && dp.b.p_ok === true && dp.a === 'Bearer svc', 'bm_job_dispatched بمفتاح الخدمة');
  ok(!JSON.stringify(r.j).includes('SECRET9'), 'التوكن مش في الرد'); }
{ const m = []; const r = await call({ ...ENV, BM_GH_TOKEN: 't' }, dbTf(m, { ok: true, id: 77, tx: 5, same: true }), 204, undefined, { action: 'run', kind: 'transfer', tx: 5 });
  ok(r.j.ok === true && r.j.same === true && !r.log.some((x) => x.u.includes('github')) && !m.some((x) => x.fn === 'bm_job_dispatched'), 'نفس الطلب ومهمته شغّالة ⇒ مفيش تشغيل تاني'); }
{ const m = []; const r = await call({ ...ENV, BM_GH_TOKEN: 't' }, dbTf(m, { ok: true, id: 78 }), 204, undefined, { action: 'run', kind: 'transfer', benef: true, login: 2 });
  const sq = m.find((x) => x.fn === 'bm_benef_sync_req'), g = r.log.find((x) => x.u.includes('github'));
  ok(r.j.ok === true && sq && sq.b.p_login === 2 && !m.some((x) => x.fn === 'bm_tx_out_submit') && g && /bank-transfer\.yml/.test(g.u) && JSON.parse(g.o.body).inputs.job_id === '78', 'تحديث المستفيدين ⇒ bm_benef_sync_req + نفس الـworkflow'); }
{ const m = []; const r = await call(ENV, dbTf(m, { ok: true, id: 79, tx: 6 }), 204, undefined, { action: 'run', kind: 'transfer', tx: 6 });
  const dp = m.find((x) => x.fn === 'bm_job_dispatched');
  ok(r.j.ok === false && r.j.err === 'no-token' && dp && dp.b.p_ok === false, 'من غير توكن ⇒ المهمة اتقفلت no-token'); }
// ── (806 · V4.950) seen ⇒ bm_tx_out_submit_seen · الجاف بيتجاهله ──
{ const F = (m) => (fn, b, a) => { m.push({ fn, b, a }); return { b: fn === 'bm_job_dispatched' ? { ok: true } : { ok: true, id: 92, tx: 5 } }; }, m = [], d = [];
  const r = await call({ ...ENV, BM_GH_TOKEN: 't' }, F(m), 204, undefined, { action: 'run', kind: 'transfer', tx: 5, seen: { mode: 'instant', amount: 5, x: 1 } }), s = m.find((x) => x.fn === 'bm_tx_out_submit_seen');
  ok(r.j.ok === true && s && JSON.stringify(s.b) === '{"p_id":5,"p_seen":{"mode":"instant","amount":"5"}}' && s.a === 'Bearer ' + 'u'.repeat(40) && !m.some((x) => x.fn === 'bm_tx_out_submit'), 'seen ⇒ bm_tx_out_submit_seen برمز المستخدم');
  await call({ ...ENV, BM_GH_TOKEN: 't' }, F(d), 204, undefined, { action: 'run', kind: 'transfer', tx: 5, dry: true, seen: { mode: 'instant' } }); ok(d.some((x) => x.fn === 'bm_tx_out_dry') && !d.some((x) => /submit/.test(x.fn)), 'الجاف + seen ⇒ الجاف بس'); }
// ── (761 · V4.928) 🧪 التجربة الجافة: dry:true ⇒ bm_tx_out_dry (مش bm_tx_out_submit) + مدخل dry='1' ──
console.log('▶ edge bm — transfer dry');
const dbDry = (marks, resp) => (fn, b, a) => { marks.push({ fn, b, a }); if (fn === 'bm_tx_out_dry' || fn === 'bm_tx_out_submit') return a === 'Bearer svc' ? { st: 500, b: {} } : { b: resp }; if (fn === 'bm_job_dispatched') return { b: { ok: true } }; return { st: 404, b: {} }; };
{ const m = []; const r = await call({ ...ENV, BM_GH_TOKEN: 't' }, dbDry(m, { ok: true, id: 90, tx: 5 }), 204, undefined, { action: 'run', kind: 'transfer', tx: 5, dry: true });
  const g = r.log.find((x) => x.u.includes('github')), inp = g ? JSON.parse(g.o.body).inputs : {}, dq = m.find((x) => x.fn === 'bm_tx_out_dry');
  ok(r.j.ok === true && r.j.dry === true && r.j.id === 90 && dq && dq.b.p_id === 5 && dq.a === 'Bearer ' + 'u'.repeat(40) && !m.some((x) => x.fn === 'bm_tx_out_submit'), 'dry ⇒ bm_tx_out_dry برمز المستخدم (مش التقديم)');
  ok(g && /bank-transfer\.yml/.test(g.u) && inp.job_id === '90' && inp.dry === '1' && Object.keys(inp).length === 2, 'workflow_dispatch بـjob_id + dry=1 ' + JSON.stringify(inp)); }
{ const m = []; const r = await call({ ...ENV, BM_GH_TOKEN: 't' }, dbDry(m, { ok: true, id: 91, tx: 5 }), 204, undefined, { action: 'run', kind: 'transfer', tx: 5, dry: 'yes' });
  const g = r.log.find((x) => x.u.includes('github')), inp = g ? JSON.parse(g.o.body).inputs : {};
  ok(m.some((x) => x.fn === 'bm_tx_out_submit') && !m.some((x) => x.fn === 'bm_tx_out_dry') && inp.dry === undefined, 'dry مش true بالظبط ⇒ المسار العادي (التقديم بأقفاله) ومن غير dry'); }
{ const m = []; const r = await call({ ...ENV, BM_GH_TOKEN: 't' }, (fn) => (m.push(fn), { st: 404, b: { code: 'PGRST202' } }), 204, undefined, { action: 'run', kind: 'transfer', tx: 5, dry: true });
  ok(r.j.err === 'no-761' && !r.log.some((x) => x.u.includes('github')), '761 مش متطبق ⇒ no-761 ومفيش تشغيل'); }
{ const m = []; const r = await call({ ...ENV, BM_GH_TOKEN: 't' }, (fn) => (m.push(fn), { st: 403, b: { code: '42501' } }), 204, undefined, { action: 'run', kind: 'transfer', tx: 5, dry: true });
  ok(r.st === 403 && r.j.err === 'perm' && !r.log.some((x) => x.u.includes('github')), 'مش مدير ⇒ 403 ومفيش تشغيل'); }
{ const m = []; const r = await call({ ...ENV, BM_GH_TOKEN: 't' }, dbDry(m, { ok: true, id: 90, tx: 5, same: true }), 204, undefined, { action: 'run', kind: 'transfer', tx: 5, dry: true });
  ok(r.j.same === true && !r.log.some((x) => x.u.includes('github')), 'نفس التجربة لسه شغّالة ⇒ مفيش تشغيل تاني'); }
// ── (840) إضافة مستفيد لقائمة البنك / بين حسابات الشركة ──
console.log('▶ edge bm — 840 add/own');
{ const T8 = async (body, resp) => { const m = []; const r = await call({ ...ENV, BM_GH_TOKEN: 'github_pat_SECRET840' }, (fn, b, a) => { m.push({ fn, b, a }); if (/^bm_(ben_add|own)_(dry|submit)$/.test(fn)) return a === 'Bearer svc' ? { st: 500, b: {} } : (resp.st ? resp : { b: resp }); return fn === 'bm_job_dispatched' ? { b: { ok: true } } : { st: 404, b: {} }; }, 204, undefined, { action: 'run', kind: 'transfer', ...body }); return { r, m, g: r.log.find((x) => x.u.includes('github')) }; };
  for (const [b, fn, inp, args] of [[{ add: 5, dry: true }, 'bm_ben_add_dry', { job_id: '88', dry: '1' }, { p_id: 5 }], [{ add: 5, seen: { tail: '1234567', name: 'N', x: 1 } }, 'bm_ben_add_submit', { job_id: '88' }, { p_id: 5, p_seen: { tail: '1234', name: 'N' } }], [{ own: 6, dry: true }, 'bm_own_dry', { job_id: '88', dry: '1' }, { p_id: 6 }], [{ own: 6, seen: { from: '1', to: '2', amount: '10', cur: 'EGP', confirm: 'yes' } }, 'bm_own_submit', { job_id: '88' }, { p_id: 6, p_seen: { from: '1', to: '2', amount: '10', cur: 'EGP', confirm: 'yes' } }]]) {
    const { r, m, g } = await T8(b, { ok: true, id: 88 }); ok(r.j.ok === true && r.j.id === 88 && m[0].fn === fn && JSON.stringify(m[0].b) === JSON.stringify(args) && m[0].a === 'Bearer ' + 'u'.repeat(40) && g && JSON.stringify(JSON.parse(g.o.body).inputs) === JSON.stringify(inp) && m.filter((x) => /_(dry|submit)$/.test(x.fn)).length === 1, fn + ' برمز المستخدم ⇒ workflow ' + JSON.stringify(inp)); }
  for (const [n, b, resp, st, err] of [['حقيقي من غير seen', { own: 6 }, { ok: true, id: 1 }, 200, 'seen-changed'], ['رقم غلط', { add: 'x', dry: true }, { ok: true, id: 1 }, 400, 'bad-tx'], ['الاتنين مع بعض', { add: 1, own: 2, dry: true }, { ok: true, id: 1 }, 400, 'bad-tx'], ['مع tx', { own: 2, tx: 5, dry: true }, { ok: true, id: 1 }, 400, 'bad-tx'], ['المفتاح مقفول', { add: 5, seen: { tail: '1' } }, { ok: false, err: 'add-submit-off' }, 200, 'add-submit-off'], ['من غير صلاحية', { own: 5, seen: {} }, { st: 403, b: { code: '42501' } }, 403, 'perm'], ['840 مش متطبّق', { add: 5, dry: true }, { st: 404, b: { code: 'PGRST202' } }, 200, 'no-840']]) { const { r, g } = await T8(b, resp); ok(r.st === st && r.j.err === err && !g, n + ' ⇒ ' + r.j.err + ' ومفيش تشغيل'); }
  { const { r, g } = await T8({ own: 6, dry: true }, { ok: true, id: 88, same: true }); ok(r.j.same === true && !g, 'same ⇒ مفيش تشغيل تاني'); } }
// ── (922 · V5.001) جهاز المكتب مقفول ⇒ ولا نداء لـGitHub · موجود/مشغول ⇒ بتستنى عليه ──
console.log('▶ edge bm — 922 office pc only');
{ const T = async (body, enq) => { const m = []; const r = await call({ ...ENV, BM_GH_TOKEN: 't' }, (fn, b) => { m.push({ fn, b }); if (fn === 'ops_enqueue') return { b: enq }; if (fn === 'bm_balance_req') return { b: { ok: true, n: 1 } }; return { b: { ok: true, id: 88 } }; }, 204, undefined, body); return { r, m, g: r.log.find((x) => x.u.includes('github')) }; };
  for (const b of [{ action: 'run', kind: 'balance' }, { action: 'run', kind: 'transfer', tx: 5 }, { action: 'run', kind: 'transfer', benef: true, login: 2 }, { action: 'run', kind: 'explore' }]) {
    const n = b.kind + (b.benef ? '/benef' : ''); const o = await T(b, { skip: true, offline: true, seen_s: 900 }); ok(o.r.j.ok === false && o.r.j.err === 'pc-off' && !o.g, n + ': الجهاز مقفول ⇒ pc-off ومفيش GitHub');
    const dp = o.m.find((x) => x.fn === 'bm_job_dispatched'); ok(b.kind === 'balance' ? !dp : !!dp && dp.b.p_ok === false && dp.b.p_err === 'pc-off', n + ': المهمة اتقفلت بسببها (مش معلّقة)');
    const p = await T(b, { id: 7, worker: 'pc:X' }); ok(p.r.j.ok === true && !p.g, n + ': الجهاز موجود ⇒ عليه ومفيش GitHub');
    const q = await T(b, { skip: true, offline: false, seen_s: -1 }); ok(q.r.j.ok === true && !!q.g, n + ': المفتاح مقفول ⇒ GitHub زي الأول'); } }
// ── (924) تطبيق الموبايل: الطلب بيتاخد له فوراً · ولا جهاز تاني ولا GitHub لو اترفض ──
console.log('▶ edge bm — 924 phone');
{ const W = 'ph:00000000000000aa', T = async (body, dev, take) => { const m = []; const r = await call({ ...ENV, BM_GH_TOKEN: 't' }, (fn, b, a) => { m.push({ fn, b, a }); if (fn === 'ops_phone_dev') return dev; if (fn === 'ops_phone_take') return { b: take }; if (fn === 'bm_balance_req') return { b: { ok: true, n: 1 } }; return { b: { ok: true, id: 88 } }; }, 204, undefined, body); return { r, m, g: r.log.some((x) => x.u.includes('github')), has: (f) => m.find((x) => x.fn === f) }; };
  const ON = { b: { ok: true, mine: true } }, JOB = { ok: true, job: { id: 5, key: 'k' } };
  for (const b of [{ action: 'run', kind: 'balance' }, { action: 'run', kind: 'transfer', tx: 5 }, { action: 'run', kind: 'transfer', add: 5, dry: true }, { action: 'run', kind: 'transfer', benef: true, login: 2 }]) { const n = b.kind + (b.tx ? '/tx' : b.add ? '/add' : b.benef ? '/benef' : '');
    let x = await T({ ...b, phone: W }, ON, JOB); ok(x.r.j.ok === true && x.r.j.job.key === 'k' && !x.g && !x.has('ops_enqueue') && x.has('ops_phone_dev').a === 'Bearer ' + 'u'.repeat(40) && x.has('ops_phone_take').a === 'Bearer svc', n + ': الموبايل المتسجّل ⇒ المهمة ليه (الفحص برمز المستخدم)');
    if (b.kind === 'transfer') ok(x.has('ops_phone_take').b.p_ref === 88 && x.has('ops_phone_take').b.p_args.dry === (b.dry === true) && x.has('bm_job_dispatched').b.p_ref === W, n + ': رقم المهمة والتجربة');
    x = await T({ ...b, phone: W }, { b: { ok: true, mine: false } }, JOB); ok(x.r.j.err === 'phone-off' && x.m.length === 1 && !x.g, n + ': موبايل حد تاني ⇒ ولا مهمة بتتسجّل');
    x = await T({ ...b, phone: W }, ON, { ok: false, why: 'pc-busy' }); ok(x.r.j.ok === false && x.r.j.err === 'pc-busy' && !x.r.j.job && !x.g && !x.has('ops_enqueue'), n + ': مشغول ⇒ رفض من غير تحويل لجهاز تاني'); }
  let x = await T({ action: 'run', kind: 'balance', phone: 'pc:x' }, ON, JOB); ok(x.r.st === 400 && !x.m.length, 'معرّف غلط ⇒ 400');
  x = await T({ action: 'run', kind: 'balance' }, ON, JOB); ok(!x.has('ops_phone_take') && !x.r.j.job, 'من غير موبايل ⇒ الطريق العادي'); 
  for (const [w, fn] of [['beat', 'ops_key_beat'], ['done', 'ops_key_done']]) { let c = []; globalThis.fetch = async (u, o) => { c.push([String(u).split('/').pop(), JSON.parse(o.body)]); return new Response(w === 'beat' ? 'true' : '{"ok":true}'); }; const h = await load({ ...ENV }), q = (k) => h(new Request('https://x/bm/ops/' + w, { method: 'POST', headers: { authorization: 'Bearer ' + k }, body: '{"ok":true,"rc":0}' }));
    const good = await (await q('a'.repeat(64))).json(), n0 = c.length, bad = await q('zz'); ok(good.ok === true && c[0][0] === fn && bad.status === 401 && c.length === n0, '/ops/' + w + ' بمفتاح المهمة بس'); } }
// ── (747 · V4.926) 🧾 إقرار ق.م ──
console.log('▶ edge bm — vat');
const dbVat = (marks, get) => (fn, b, a) => { marks.push({ fn, b, a }); if (fn === 'vat_job_get') return a === 'Bearer svc' ? { st: 500, b: {} } : get; if (fn === 'vat_job_dispatched') return { b: { ok: true } }; return { st: 404, b: {} }; };
{ const m = []; const r = await call({ ...ENV, BM_GH_TOKEN: 't' }, dbVat(m, { st: 403, b: { code: '42501' } }), 204, undefined, { action: 'run', kind: 'vat', job: 9 });
  ok(r.st === 403 && r.j.err === 'perm' && !r.log.some((x) => x.u.includes('github')), 'من غير صلاحية einv.vat ⇒ 403 ومفيش تشغيل'); }
{ const r = await call({ ...ENV, BM_GH_TOKEN: 't' }, () => ({ b: {} }), 204, undefined, { action: 'run', kind: 'vat', job: 'x' });
  ok(r.st === 400 && r.j.err === 'bad-job', 'رقم مهمة غلط ⇒ 400'); }
{ const m = []; const r = await call({ ...ENV, BM_GH_TOKEN: 'github_pat_SECRET747' }, dbVat(m, { b: { ok: true, id: 9, status: 'queued', dispatched_at: null } }), 204, undefined, { action: 'run', kind: 'vat', job: 9 });
  const g = r.log.find((x) => x.u.includes('github')), gt = m.find((x) => x.fn === 'vat_job_get'), dp = m.find((x) => x.fn === 'vat_job_dispatched');
  ok(r.j.ok === true && r.j.id === 9 && r.j.kind === 'vat', 'مهمة queued ⇒ اتبعتت');
  ok(gt && gt.b.p_id === 9 && gt.a === 'Bearer ' + 'u'.repeat(40), 'vat_job_get برمز المستخدم نفسه (الصلاحية جوه القاعدة)');
  ok(g && /\/workflows\/vat-return\.yml\/dispatches$/.test(g.u) && JSON.parse(g.o.body).inputs.job_id === '9' && Object.keys(JSON.parse(g.o.body).inputs).length === 1, 'workflow_dispatch لـvat-return.yml بـjob_id بس');
  ok(dp && dp.b.p_id === 9 && dp.b.p_ok === true && dp.a === 'Bearer svc', 'vat_job_dispatched بمفتاح الخدمة');
  ok(!JSON.stringify(r.j).includes('SECRET747'), 'التوكن مش في الرد'); }
{ const m = []; const r = await call({ ...ENV, BM_GH_TOKEN: 't' }, dbVat(m, { b: { ok: true, id: 9, status: 'running' } }), 204, undefined, { action: 'run', kind: 'vat', job: 9 });
  ok(r.j.ok === false && r.j.err === 'state:running' && !r.log.some((x) => x.u.includes('github')), 'مهمة شغّالة ⇒ مفيش تشغيل تاني'); }
{ const m = []; const r = await call({ ...ENV, BM_GH_TOKEN: 't' }, dbVat(m, { b: { ok: true, id: 9, status: 'queued', dispatched_at: '2026-12-22T10:00:00Z' } }), 204, undefined, { action: 'run', kind: 'vat', job: 9 });
  ok(r.j.ok === true && r.j.same === true && !r.log.some((x) => x.u.includes('github')), 'اتبعتت قبل كده ⇒ same ومفيش تشغيل تاني'); }
{ const m = []; const r = await call(ENV, dbVat(m, { b: { ok: true, id: 9, status: 'queued' } }), 204, undefined, { action: 'run', kind: 'vat', job: 9 });
  const dp = m.find((x) => x.fn === 'vat_job_dispatched');
  ok(r.j.ok === false && r.j.err === 'no-token' && dp && dp.b.p_ok === false, 'من غير توكن ⇒ المهمة اتقفلت no-token'); }

// (917) الإذن المحدود لجهاز المكتب: /ops/…
{ const K = 'c'.repeat(64), job = { kind: 'transfer', ref: 55, jobs: [], dry: false }; let up = [];
  const run = async (method, p, body, key = K) => { up = []; globalThis.fetch = async (url, o = {}) => { const u = String(url), a = o.headers && (o.headers.Authorization || ''); if (u.endsWith('/rpc/ops_key_ok')) { const b = JSON.parse(o.body); const y = b.p_key === K && (b.p_job == null || b.p_job === job.ref || job.jobs.includes(b.p_job)); return new Response(JSON.stringify(y ? { ok: true, id: 1, kind: job.kind, ref: job.ref, dry: job.dry } : { ok: false })); } if (u.endsWith('/rpc/ops_key_add')) { job.jobs.push(JSON.parse(o.body).p_job); return new Response('true'); } up.push({ u, a, m: o.method || 'GET', b: o.body }); return new Response(JSON.stringify(u.endsWith('bm_balance_job_start') ? { ok: true, id: 900 } : { ok: true }), { headers: { 'content-type': 'application/json' } }); };
    const h = await load({ ...ENV }); const r = await h(new Request('https://x/bm/ops/' + p, { method, headers: { authorization: 'Bearer ' + key, 'content-type': 'application/json' }, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) })); return { st: r.status, t: await r.text(), n: up.length, up }; };
  const R = (fn, b, k) => run('POST', 'rest/v1/rpc/' + fn, b, k);
  let r = await R('bm_tx_out_claim', { p_job: 55, p_run: 'x' }); ok(r.st === 200 && r.n === 1 && r.up[0].a === 'Bearer svc' && !r.t.includes('svc'), 'ops: دالة مسموحة لنفس المهمة ⇒ بتتنفّذ والمفتاح مش في الرد');
  r = await R('bm_tx_out_claim', { p_job: 56 }); ok(r.st === 401 && r.n === 0, 'ops: مهمة تانية ⇒ مرفوضة'); r = await R('bm_tx_out_claim', { p_job: 55 }, 'd'.repeat(64)); ok(r.st === 401 && r.n === 0, 'ops: مفتاح غلط ⇒ مرفوض'); r = await R('bm_tx_out_claim', { p_job: 55 }, 'svc'); ok(r.st === 401, 'ops: مفتاح بشكل تاني ⇒ مرفوض');
  for (const f of ['app_login', 'bm_cred', 'bm_balance_store', 'vat_cred', 'ops_enqueue', 'bm_balance_due']) { r = await R(f, { p_job: 55 }); ok(r.st === 403 && r.n === 0, 'ops: ' + f + ' برّه إذن التحويل'); }
  job.dry = true; r = await R('bm_tx_out_claim', { p_job: 55 }); ok(r.st === 403 && r.n === 0, 'ops: المهمة الجافة ما تاخدش مطالبة حقيقية'); r = await R('bm_aux_claim', { p_job: 55, p_dry: false }); ok(r.st === 403 && r.n === 0, 'ops: ولا المساعدة'); job.dry = false;
  r = await run('GET', 'rest/v1/bm_jobs?select=*&status=eq.running&login_id=eq.0&id=neq.55&started_at=gte.2026-12-29T00:00:00.000Z'); ok(r.st === 200 && r.up[0].u.includes('select=id%2Ckind') && !r.up[0].u.includes('*'), 'ops: قراءة bm_jobs بعمودين بس'); r = await run('GET', 'rest/v1/app_users?select=*'); ok(r.st === 403 && r.n === 0, 'ops: أي جدول تاني ⇒ مرفوض');
  r = await run('POST', 'storage/v1/object/bm-dry/dry/j55/01-a.jpg', 'x'); ok(r.st === 200 && r.n === 1, 'ops: لقطة نفس المهمة'); for (const q of ['bm-dry/dry/j56/01-a.jpg', 'bm-rcpt/l1/tx/1.pdf', 'bm-dry/dry/j55/../../x.jpg', 'files/a.jpg']) { r = await run('POST', 'storage/v1/object/' + q, 'x'); ok(r.st === 403 && r.n === 0, 'ops: رفع مرفوض ' + q); }
  r = await run('DELETE', 'storage/v1/object/bm-dry', { prefixes: ['dry/j12/1.jpg'] }); ok(r.st === 200 && r.n === 1, 'ops: تنضيف لقطات قديمة'); r = await run('DELETE', 'storage/v1/object/bm-dry', { prefixes: ['dry/j12/1.jpg', 'x/y'] }); ok(r.st === 403 && r.n === 0, 'ops: مسح برّه المسار ⇒ مرفوض');
  Object.assign(job, { kind: 'balance', ref: null, jobs: [] }); r = await R('bm_balance_store', { p_job: 900 }); ok(r.st === 401 && r.n === 0, 'ops: رقم قبل البداية ⇒ مرفوض'); r = await R('bm_balance_job_start', { p_run: 'pc-1' }); ok(r.st === 200 && job.jobs.includes(900) && JSON.parse(r.t).id === 900, 'ops: بداية المزامنة بتربط رقمها'); r = await R('bm_balance_store', { p_job: 900, p_rows: [] }); ok(r.st === 200 && r.n === 1, 'ops: وبعدها مسموح');
  r = await R('bm_rcpt_put', { p_job: 900, p_id: '12', p_kind: 'tx' }); ok(r.st === 200, 'ops: bm_rcpt_put رقم المهمة p_job'); r = await R('bm_tx_out_claim', { p_job: 900 }); ok(r.st === 403 && r.n === 0, 'ops: مهمة أرصدة ما تعملش تحويل'); }
// (928) تطبيق الموبايل في الخلفية: /ops/agent
{ const K = 'e'.repeat(64); let got = null, ret = { ok: true, next: 900 }, st = 200; const go = async (key, body, m = 'POST') => { got = null; globalThis.fetch = async (u, o = {}) => { got = { u: String(u), b: JSON.parse(o.body), a: o.headers.Authorization }; return new Response(JSON.stringify(ret), { status: st }); }; const h = await load({ ...ENV }); const r = await h(new Request('https://x/bm/ops/agent', { method: m, headers: { authorization: 'Bearer ' + key, 'content-type': 'application/json' }, body: m === 'POST' ? body : undefined })); return { st: r.status, j: await r.json().catch(() => null) }; };
  let r = await go(K, '{"ready":true,"ack":{"o":5,"x":1}}'); ok(JSON.stringify(got.b.p_ack) === '{"o":"5","m":"","f":"","rd":"","sh":"","tok":""}' && r.st === 200 && r.j.next === 900 && got.u.endsWith('/rpc/ph_agent_tick') && got.b.p_key === K && got.b.p_ready === true && got.a === 'Bearer svc', 'agent: بيعدّي للقاعدة بمفتاح الخدمة');
  r = await go(K, '{"ready":"yes"}'); ok(got.b.p_ready === false, 'agent: ready لازم true صريح'); r = await go('svc', '{}'); ok(r.st === 401 && !got, 'agent: مفتاح بشكل تاني ⇒ مرفوض من غير نداء');
  ret = { ok: false, why: 'key' }; r = await go(K, '{}'); ok(r.st === 401 && r.j.why === 'key', 'agent: ملغي ⇒ 401 بسبب واضح'); st = 500; ret = { message: 'x' }; r = await go(K, 'zz'); ok(r.st === 503 && !r.j.why, 'agent: عطل القاعدة ⇒ 503 من غير «ملغي»'); r = await go(K, '', 'GET'); ok(r.st === 405 && !got, 'agent: GET مرفوض'); }
// (931) الإشعار اللحظي: /ops/push + إعدادات Firebase العامة في رد /ops/agent
{ const { privateKey, publicKey } = (await import('node:crypto')).generateKeyPairSync('rsa', { modulusLength: 2048, publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } }), S = 'ab'.repeat(24), SA = JSON.stringify({ project_id: 'pp', client_email: 'x@pp', private_key: privateKey });
  const CL = JSON.stringify({ project_info: { project_id: 'pp', project_number: '77' }, client: [{ client_info: { mobilesdk_app_id: 'no', android_client_info: { package_name: 'other' } }, api_key: [{ current_key: 'no' }] }, { client_info: { mobilesdk_app_id: '1:77:android:1', android_client_info: { package_name: 'com.menftours.smartphone' } }, api_key: [{ current_key: 'KK' }] }] });
  const run = async (env, pth, hd, list, fcm) => { const L = []; globalThis.fetch = async (u, o = {}) => { u = String(u); L.push({ u, b: String(o.body || ''), a: o.headers?.Authorization }); if (/oauth2/.test(u)) return Response.json({ access_token: 'AT', expires_in: 3600 }); if (/ph_push_fail/.test(u)) return Response.json(list.ok !== false); if (/ph_push_list/.test(u)) { const z = Array.isArray(list) ? list.shift() : list; return Response.json(z); } if (/fcm\.googleapis/.test(u)) return fcm(JSON.parse(o.body)); return Response.json(/ph_agent_tick/.test(u) ? list : null); };
    const h = await load({ ...ENV, ...env }), r = await h(new Request('https://x/bm/ops/' + pth, { method: 'POST', headers: { 'content-type': 'application/json', ...hd }, body: '{"tok":"T1"}' })); return { st: r.status, j: await r.json().catch(() => null), L }; };
  const A = { ok: true, next: 900, push: true }, au = { authorization: 'Bearer ' + 'e'.repeat(64) }; let r = await run({ FCM_CLIENT: CL }, 'agent', au, A); ok(r.j.fcm && r.j.fcm.p === 'pp' && r.j.fcm.a === '1:77:android:1' && r.j.fcm.k === 'KK' && r.j.fcm.s === '77' && !('push' in r.j) && /"tok":"T1"/.test(r.L[0].b), 'push: إعدادات التطبيق الصح بس');
  r = await run({}, 'agent', au, A); ok(r.st === 200 && !r.j.fcm, 'push: من غير إعدادات ⇒ شغال عادي'); r = await run({ FCM_CLIENT: CL }, 'agent', au, { ok: true, push: false }); ok(!r.j.fcm, 'push: المفتاح مقفول ⇒ مفيش إعدادات');
  r = await run({ FCM_SA: SA }, 'push', {}, {}); ok(r.st === 401 && !r.L.length, 'push: من غير سر ⇒ مرفوض من غير نداء'); r = await run({}, 'push', { 'x-ph-sec': S }, {}); ok(r.st === 503 && !r.L.length, 'push: من غير FCM_SA ⇒ مفيش إشارة تتحسب');
  r = await run({ FCM_SA: SA }, 'push', { 'x-ph-sec': S }, { ok: false }); ok(r.st === 401 && !r.L.some((x) => /googleapis/.test(x.u)), 'push: سر غلط ⇒ القاعدة بترفض');
  let n5 = 0; r = await run({ FCM_SA: SA }, 'push', { 'x-ph-sec': S }, { ok: true, t: ['TA', 'TB', 'TC'] }, (b) => b.message.token === 'TB' ? new Response('{"error":{"status":"UNREGISTERED"}}', { status: 404 }) : b.message.token === 'TC' && !n5++ ? new Response('x', { status: 503 }) : Response.json({ name: 'm' })); const fc = r.L.filter((x) => /fcm\.goog/.test(x.u)), jw = r.L.find((x) => /oauth2/.test(x.u)).b.split('assertion=')[1].split('.');
  ok(r.j.n === 2 && r.j.bad === 1 && fc.length === 4 && fc.every((x) => x.a === 'Bearer AT') && r.L.some((x) => /ph_push_fail/.test(x.u) && /TB/.test(x.b) && /"p_gone":true/.test(x.b)), 'push: إرسال + إعادة محاولة + رمز ميت بيتشال'); ok(fc.every((x) => JSON.stringify(JSON.parse(x.b).message.data) === '{"n":"1"}' && !('notification' in JSON.parse(x.b).message)), 'push: مفيش محتوى بيروح لجوجل');
  r = await run({ FCM_SA: SA, FCM_GAP_MS: '5' }, 'push', { 'x-ph-sec': S }, [{ ok: true, t: ['TA'], again: true }, { ok: true, t: ['TA'], again: false }, { ok: true, t: ['ZZ'] }], () => Response.json({})); ok(r.j.n === 2 && !r.L.some((x) => /"ZZ"/.test(x.b)), 'push: سيل ⇒ إشارة ختامية وبس');
  r = await run({ FCM_SA: SA }, 'push', { 'x-ph-sec': S }, { ok: true, t: ['TA'] }, () => new Response('bad', { status: 400 })); ok(r.j.bad === 1 && r.L.some((x) => /ph_push_fail/.test(x.u) && /TA/.test(x.b) && !/p_gone/.test(x.b)), 'push: فشل مؤقت بيرجّع حقه في الإشارة');
  ok((await import('node:crypto')).createVerify('RSA-SHA256').update(jw[0] + '.' + jw[1]).verify(publicKey, Buffer.from(jw[2], 'base64url')), 'push: توقيع حساب الخدمة سليم'); }
console.log(fails ? '✖ ' + fails + ' failed' : '✔ all passed');
process.exit(fails ? 1 : 0);
