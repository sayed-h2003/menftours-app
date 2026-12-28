// دالة الحافة msgf — عملية mf (895) على Deno وfetch وهميين: node mirror/tests/msgf_mf.mjs   (node ≥ 22.6: بيشيل أنواع TypeScript لوحده)
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path'; import { stripTypeScriptTypes } from 'node:module';
const src = readFileSync(new URL('../../supabase/functions/msgf/index.ts', import.meta.url), 'utf8'); let H = null, n = 0, bad = 0; const calls = [];
globalThis.Deno = { env: { get: (k) => ({ SUPABASE_URL: 'http://sb', SUPABASE_SERVICE_ROLE_KEY: 'SVC', SUPABASE_ANON_KEY: 'ANON' })[k] }, serve: (f) => { H = f; } };
const F = { 'gl-att/E1/a b.pdf': '%PDF-1', 'bm-dry/x': 'no', 'msg-att/7': 'x' };
globalThis.fetch = async (u, i = {}) => {
  calls.push({ u, a: i.headers?.Authorization, b: i.body }); const J = (o, s = 200) => new Response(JSON.stringify(o), { status: s });
  if (u.endsWith('/rpc/mirror_file_ok')) { const b = JSON.parse(i.body);
    if (i.headers.Authorization !== 'Bearer m.m.m') return J({ code: '42501', message: 'permission denied' }, 403);
    const k = b.p_bucket + '/' + b.p_path; if (k === 'gl-att/swap') return J({ bucket: 'gl-att', path: 'other', size: 1, v: 'z' });
    return F[k] ? J({ bucket: b.p_bucket, path: b.p_path, size: F[k].length, v: 'abc' }) : J({ code: 'P0002', message: 'الملف غير موجود' }, 400); }
  if (u.endsWith('/rpc/msg_att_get_ok')) return J({ path: '7', name: 'x.pdf' });
  const m = /\/storage\/v1\/object\/(.+)$/.exec(u); if (m) { const k = decodeURIComponent(m[1]); return F[k] ? new Response(F[k]) : J({}, 404); }
  return J({}, 500);
};
const d = mkdtempSync(join(tmpdir(), 'msgf')); writeFileSync(join(d, 'i.mjs'), stripTypeScriptTypes(src, { mode: 'strip' })); await import('file://' + join(d, 'i.mjs')); rmSync(d, { recursive: true });
const ck = (b, t, x) => { n++; if (!b) { bad++; console.log('✘', t, x ?? ''); } else console.log('✓', t); };
const get = async (q, tok = 'm.m.m', method = 'GET') => { calls.length = 0; const r = await H(new Request('http://f/msgf/' + q, { method, headers: tok ? { authorization: 'Bearer ' + tok } : {} })); const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch { /* */ } return { s: r.status, t, j, h: r.headers }; };
let r = await get('mf?b=gl-att&p=' + encodeURIComponent('E1/a b.pdf'));
ck(r.s === 200 && r.t === '%PDF-1' && r.h.get('x-mf-size') === '6' && r.h.get('x-mf-v') === 'abc', 'ملف مسموح برمز الجهاز', r);
ck(calls[0].a === 'Bearer m.m.m' && calls[1].a === 'Bearer SVC' && calls[1].u.endsWith('/gl-att/E1/a%20b.pdf'), 'الإذن برمز الجهاز، والقراية بمفتاح الخدمة جوه الدالة بس');
ck(r.h.get('cache-control') === 'private, no-store' && /sandbox/.test(r.h.get('content-security-policy')) && r.h.get('x-content-type-options') === 'nosniff', 'رؤوس الأمان');
r = await get('mf?b=gl-att&p=E1/a%20b.pdf', 'u.u.u'); ck(r.s === 403 && r.j.mf === true && calls.length === 1, 'مستخدم عادي ⇒ 403 والمخزن ما اتقراش', r);
r = await get('mf?b=gl-att&p=E1/a.pdf', ''); ck(r.s === 401 && !calls.length, 'من غير رمز ⇒ 401');
for (const q of ['b=bm-dry&p=x', 'b=render-tmp&p=x', 'b=&p=x', 'b=gl-att&p=', 'b=gl-att&p=../bm-dry/x', 'b=gl-att&p=a/../../x', 'b=gl-att&p=a//b', 'b=gl-att&p=./a', 'b=gl-att&p=a%5C..%5Cb', 'b=gl-att&p=a%00b', 'b=gl-att/../bm-dry&p=x', 'b=gl-att&p=' + 'a'.repeat(501)]) {
  r = await get('mf?' + q); ck(r.s === 400 && r.j.mf === true && !calls.length, 'مرفوض قبل أي نداء: ' + q.slice(0, 40), r); }
r = await get('mf?b=gl-att&p=nope'); ck(r.s === 404 && r.j.mf === true, 'ملف مش موجود ⇒ 404 ومعاه mf', r);
r = await get('mf?b=gl-att&p=swap'); ck(r.s === 404 && calls.length === 1, 'القاعدة رجّعت مسار تاني ⇒ مرفوض');
r = await get('get?id=7', 'u.u.u'); ck(r.s === 200 && r.t === 'x', 'get القديمة زي ما هي'); r = await get('get'); ck(r.s === 400 && r.j.error === 'id', 'شرط id القديم زي ما هو');
r = await get('mf?b=gl-att&p=x', 'm.m.m', 'POST'); ck(r.s === 400 && r.j.error === 'id', 'POST mf مش عملية');
console.log(bad ? `✘ ${bad} من ${n}` : `✔ msgf mf: ${n} فحص`); process.exit(bad ? 1 : 0);
