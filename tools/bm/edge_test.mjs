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
{ const m = []; const r = await call({ ...ENV, BM_GH_TOKEN: 't' }, dbOk(m), 403);
  ok(r.j.ok === false && r.j.err === 'gh-403' && m[0].p_ok === false && m[0].p_err === 'gh-403', 'GitHub رفض ⇒ gh-403 والمهمة اتقفلت'); }
{ const r = await call({ ...ENV, BM_GH_TOKEN: 't' }, () => ({ b: { ok: false, err: 'busy' } }), 204);
  ok(r.j.err === 'busy' && !r.log.some((x) => x.u.includes('github')), 'القاعدة رفضت (busy) ⇒ مفيش تشغيل'); }
{ const r = await call(ENV, () => ({ b: {} }), 204, 'Bearer short');
  ok(r.st === 401, 'من غير رمز ⇒ 401'); }
console.log(fails ? '✖ ' + fails + ' failed' : '✔ all passed');
process.exit(fails ? 1 : 0);
