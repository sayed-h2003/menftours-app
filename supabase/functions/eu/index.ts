// Edge Function «eu» — V4.836 (584_eu_acc.sql): تجربة الدخول على «البوابة المصرية للعمرة» بحساب شركة + قراءة فقط.
// • مفيش أي كتابة على البوابة: الدخول نفسه (POST) وبعده طلبات GET لقراءة بيانات الشركة والسجل المالي.
// • كلمة المرور بتتفك من خزنة القاعدة هنا بس (eu_acc_cred بمفتاح الخدمة) وما بتتبعتش للمتصفح ولا بتتكتب في أي سجل.
// • الرد = «شكل» البيانات (أسماء الحقول، الأنواع، الأعداد، الحالة) + اسم الشركة/الترخيص/الرصيد — من غير أي بيانات شخصية
//   (أسماء معتمرين/جوازات/أرقام قومية/إيميلات/توكنات) علشان نعرف نبني المزامنة صح.
// • التحقق: رمز المستخدم (مدير: eu_acc_test_ok) — أو توكن عشوائي للـworkflow «Portal test» (EU_TEST_TOK، بيتغير كل تشغيل).
// • الإيقاف: p2.eu_acc = false ⇒ eu_acc_cred بترفض ⇒ مفيش دخول.
// النشر: supabase functions deploy eu --no-verify-jwt (التحقق جوه الدالة).
// (V4.849 · 598) م2: lookup/draft_create/draft_checks/draft_delete — كتابة مسودة «لم يتم التوجيه» بس، من غير توجيه (تفاصيل عند draftRoute).
const URL_ = Deno.env.get('SUPABASE_URL')!, KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, ANON = Deno.env.get('SUPABASE_ANON_KEY') || '';
const TTOK = Deno.env.get('EU_TEST_TOK') || '';
let HOST = 'https://tourism.egyptumrah.com';   // ممكن يتغير بـ hint.base (نطاقات egyptumrah.com بس)
const HOST0 = HOST;
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'content-type, apikey, authorization, x-client-info', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...cors, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function rpc(fn: string, body: unknown, auth?: string) {
  const r = await fetch(`${URL_}/rest/v1/rpc/${fn}`, { method: 'POST', headers: { apikey: auth ? ANON : KEY, Authorization: auth || `Bearer ${KEY}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const t = await r.text(); let d: any = null; try { d = JSON.parse(t); } catch { /* */ }
  return { ok: r.ok, status: r.status, data: d };
}

// ── جرة كوكيز بسيطة ──
class Jar {
  m = new Map<string, string>();
  take(h: Headers) {
    const all: string[] = (h as any).getSetCookie ? (h as any).getSetCookie() : (h.get('set-cookie') ? h.get('set-cookie')!.split(/,(?=\s*[^;,=\s]+=)/) : []);
    for (const c of all) { const kv = c.split(';')[0]; const i = kv.indexOf('='); if (i > 0) this.m.set(kv.slice(0, i).trim(), kv.slice(i + 1).trim()); }
  }
  hdr() { return [...this.m].map(([k, v]) => `${k}=${v}`).join('; '); }
  names() { return [...this.m.keys()].slice(0, 12); }
}

// ── شكل الـJSON من غير قيم ──
const PII = /name|pass|email|mail|phone|mobile|national|nid|passport|token|iban|address|birth|user/i;
let SD = 4;
function shape(v: any, d = 0): any {
  if (v === null || v === undefined) return null;
  if (Array.isArray(v)) return v.length ? [`len:${v.length}`, d < SD ? shape(v[0], d + 1) : '…'] : ['len:0'];
  if (typeof v === 'object') { if (d >= SD) return '{…}'; const o: any = {}; for (const k of Object.keys(v).slice(0, 60)) o[k] = shape(v[k], d + 1); return o; }
  return typeof v === 'number' ? 'n' : typeof v === 'boolean' ? 'b' : 's';
}
// قيم وصفية آمنة (نوع/حالة/بيان) — الأرقام جوه النص بتتخفى
function safeVals(rows: any[], keys: string[]) {
  const out: any = {};
  for (const k of keys) { const s = new Set<string>(); for (const r of rows.slice(0, 50)) { const v = r?.[k]; if (v !== undefined && v !== null && typeof v !== 'object') s.add(String(v).replace(/\d/g, '#').slice(0, 60)); } if (s.size) out[k] = [...s].slice(0, 8); }
  return out;
}
function findTok(v: any, d = 0): { k: string; v: string }[] {
  const out: { k: string; v: string }[] = [];
  if (!v || typeof v !== 'object' || d > 3) return out;
  for (const k of Object.keys(v)) {
    const x = v[k];
    if (typeof x === 'string' && x.length >= 20 && /token|access|jwt|bearer/i.test(k)) out.push({ k, v: x });
    else if (x && typeof x === 'object') out.push(...findTok(x, d + 1).map((t) => ({ k: `${k}.${t.k}`, v: t.v })));
  }
  return out;
}

function firstUrl(o: any, d = 0): string { if (!o || typeof o !== 'object' || d > 3) return ''; for (const k of Object.keys(o)) { const v = o[k]; if (typeof v === 'string' && /^https:\/\/[a-z0-9.\-]*egyptumrah\.com\//.test(v)) return v; if (v && typeof v === 'object') { const x = firstUrl(Array.isArray(v) ? v[0] : v, d + 1); if (x) return x; } } return ''; }
// حقول فيها روابط ملفات (إيصال/صورة/pdf): اسم الحقل + الدومين + الامتداد بس
function urlInfo(o: any, pre = '', d = 0): string[] {
  const out: string[] = []; if (!o || typeof o !== 'object' || d > 3) return out;
  for (const k of Object.keys(o).slice(0, 80)) { const v = o[k];
    if (typeof v === 'string' && /^(https?:)?\/\/|^\/?(storage|uploads|files)\//.test(v)) { const h = (v.match(/^(?:https?:)?\/\/([^/]+)/) || [])[1] || 'rel'; const ext = (v.split('?')[0].match(/\.([a-z0-9]{2,5})$/i) || [])[1] || ''; out.push(`${pre}${k}:${h}:${ext}`); }
    else if (v && typeof v === 'object') out.push(...urlInfo(Array.isArray(v) ? v[0] : v, pre + k + '.', d + 1)); }
  return out.slice(0, 12);
}

async function get(path: string, jar: Jar, hdr: Record<string, string>, accept = 'application/json') {
  const ac = new AbortController(), tm = setTimeout(() => ac.abort(), 20000), t0 = Date.now();
  try {
    const r = await fetch(path.startsWith('http') ? path : HOST + path, { headers: { 'User-Agent': UA, Accept: accept, 'Accept-Language': 'ar,en;q=0.8', ...(jar.m.size ? { Cookie: jar.hdr() } : {}), ...hdr }, redirect: 'manual', signal: ac.signal });
    jar.take(r.headers);
    const t = await r.text(); let j: any = null; try { j = JSON.parse(t); } catch { /* */ }
    return { st: r.status, ms: Date.now() - t0, ct: (r.headers.get('content-type') || '').split(';')[0], loc: (r.headers.get('location') || '').replace(/^https?:\/\/[^/]+/, '').slice(0, 80), text: t, j };
  } catch (e) { return { st: 0, ms: Date.now() - t0, ct: '', loc: '', text: '', j: null, err: String((e as Error)?.name || e).slice(0, 60) }; }
  finally { clearTimeout(tm); }
}

// ── اكتشاف مسار الدخول من ملفات JS بتاعة صفحة الدخول ──
async function discover(jar: Jar, chq = '', page = '') {
  const pg = await get(page || '/uh/auth/Login', jar, {}, 'text/html');
  const srcs = [...pg.text.matchAll(/<script[^>]+src=["']([^"']+\.js[^"']*)["']/gi)].map((m) => m[1]).filter((s) => !/^https?:\/\/(?!tourism\.egyptumrah\.com)/.test(s));
  const base = (pg.text.match(/<base[^>]+href=["']([^"']+)["']/i) || [])[1] || (page ? '/' : '/uh/');
  const paths = new Set<string>(), hosts = new Set<string>(), hdrs = new Set<string>();
  const ctx: string[] = [];
  for (const s of srcs.sort((a, b) => (/main/.test(b) ? 1 : 0) - (/main/.test(a) ? 1 : 0)).slice(0, 6)) {
    const u = s.startsWith('http') ? s : s.startsWith('/') ? s : base.replace(/\/?$/, '/') + s;
    const r = await get(u, jar, {}, '*/*'); await sleep(500);
    const t = r.text || '';
    for (const m of t.matchAll(/["'`]((?:https?:\/\/[a-z0-9.\-]+)?\/?(?:api|uh\/api|auth)\/[A-Za-z0-9_\-\/{}$.]*)["'`]/gi)) paths.add(m[1].slice(0, 90));
    for (const m of t.matchAll(/https?:\/\/[a-z0-9.\-]*egyptumrah[a-z0-9.\-]*/gi)) hosts.add(m[0]);
    for (const m of t.matchAll(/["'](x-[a-z\-]+|authorization)["']/gi)) hdrs.add(m[1].toLowerCase());
    // سياق حوالين كلمة login (أول 4 مواضع) — كود بس، مفيش بيانات
    let i = -1, n = 0; while (n < 4 && (i = t.search(/login/i)) >= 0 && ctx.length < 8) { ctx.push(t.slice(Math.max(0, i - 120), i + 160).replace(/\s+/g, ' ')); n++; break; }
    for (const m of t.matchAll(/.{0,100}(?:apiUrl|baseUrl|API_URL|apiBase)\s*[:=].{0,80}/g)) { if (ctx.length < 10) ctx.push(m[0].replace(/\s+/g, ' ')); }
  }
  // (2) وحدات Angular اللي بتتحمّل بعدين (auth): اسمها والـhash من runtime ⇒ نجيب كود الدخول ونقرا حوالين access_key / auth/login / x-season
  const deep: string[] = [];
  try {
    const rt = srcs.find((s) => /runtime-es2015/.test(s));
    if (rt) {
      const rr = await get(rt.startsWith('/') ? rt : base.replace(/\/?$/, '/') + rt, jar, {}, '*/*'); await sleep(400);
      const t = rr.text || '';
      const names = [...t.matchAll(/"([^"]*auth-module[^"]*)"\s*:\s*"([0-9a-f]{8,})"/g)].map((m) => `${m[1]}-es2015.${m[2]}.js`).slice(0, 4);
      deep.push('chunks:' + names.length);
      for (const n of names) {
        const r = await get(base.replace(/\/?$/, '/') + n, jar, {}, '*/*'); await sleep(500);
        const c = r.text || '';
        for (const re of [/access_key/g, /auth\/login/g, /x-season/gi, /accessKey/g]) {
          let m: RegExpExecArray | null; let k = 0;
          while ((m = re.exec(c)) && k < 3 && deep.length < 24) { deep.push(c.slice(Math.max(0, m.index - 260), m.index + 260).replace(/\s+/g, ' ')); k++; }
        }
      }
    }
  } catch (e) { deep.push('err ' + String(e).slice(0, 60)); }
  // (V4.839) وحدات الصفحات (حجوزات الطيران/البحري/البري): بنقرا كود الصفحة العلني ونطلع منه مسارات /api بس
  const chunks: any[] = [];
  try {
    const rt = chq && srcs.find((s) => /runtime/.test(s));
    if (rt) {
      const t = (await get(rt.startsWith('/') ? rt : base.replace(/\/?$/, '/') + rt, jar, {}, '*/*')).text || ''; await sleep(400);
      const re = new RegExp(chq, 'i');
      const all = [...t.matchAll(/"([A-Za-z0-9_\-~]+)"\s*:\s*"([0-9a-f]{8,})"/g)];
      const es = /es2015/.test(rt) ? '-es2015' : '';
      const names = all.filter((m) => re.test(m[1])).map((m) => `${m[1]}${es}.${m[2]}.js`).slice(0, 8);
      const mn = srcs.find((x) => /main-es2015/.test(x)) || srcs.find((x) => /main/.test(x)); if (page && mn) names.unshift(mn.replace(/^.*\//, ''));
      chunks.push({ total: all.length, picked: names.map((n) => n.slice(0, 70)), all: all.map((m) => m[1]).filter((n) => /reserv|flight|marit|wild|land|sea|bus|transport/i.test(n)).slice(0, 30) });
      for (const n of names) {
        const c = (await get(base.replace(/\/?$/, '/') + n, jar, {}, '*/*')).text || ''; await sleep(400);
        const ps = new Set<string>(); for (const m of c.matchAll(/["'`]((?:\/)?api\/[A-Za-z0-9_\-\/{}$.?=&]*)["'`]/g)) ps.add(m[1].slice(0, 100));
        const cx: string[] = []; for (const m of c.matchAll(/.{0,90}["'`][A-Za-z0-9_\-\/]*reservation[A-Za-z0-9_\-\/?=]*["'`].{0,90}/gi)) { if (cx.length < 14) cx.push(m[0].replace(/\s+/g, ' ')); }
        chunks.push({ n: n.slice(0, 70), len: c.length, paths: [...ps].slice(0, 40), cx });
      }
    }
  } catch (e) { chunks.push('err ' + String(e).slice(0, 60)); }
  return { chunks, deep, st: pg.st, base, srcs: srcs.map((s) => s.replace(/\?.*$/, '').slice(-60)), cookies: jar.names(), paths: [...paths].slice(0, 80), hosts: [...hosts].slice(0, 10), hdrs: [...hdrs].slice(0, 20), ctx: ctx.map((c) => c.slice(0, 300)) };
}


// ── access_key (نفس LoginService.getKey في البوابة) ──
async function sha256hex(x: string) { const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(x)); return [...new Uint8Array(b)].map((v) => v.toString(16).padStart(2, '0')).join(''); }
const b64 = (u: Uint8Array) => { let s = ''; for (const c of u) s += String.fromCharCode(c); return btoa(s); };
async function aesKeyB64(plain: string, sk: string, si: string) {
  const k = (await sha256hex(sk)).substring(0, 32), iv = (await sha256hex(si)).substring(0, 16);
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(k), { name: 'AES-CBC' }, false, ['encrypt']);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-CBC', iv: new TextEncoder().encode(iv) }, key, new TextEncoder().encode(plain)));
  return btoa(b64(ct));   // CryptoJS: ciphertext base64 ⇒ Utf8.parse ⇒ Base64
}
async function accessKey(jar: Jar): Promise<{ key?: string; why?: string }> {
  const pg = await get('/uh/auth/Login', jar, {}, 'text/html');
  const src = (pg.text.match(/src=["']([^"']*main-es2015[^"']*\.js)["']/) || [])[1];
  if (!src) return { why: 'main.js مش لاقيه (' + pg.st + ')' };
  const base = (pg.text.match(/<base[^>]+href=["']([^"']+)["']/i) || [])[1] || '/uh/';
  const m = await get(src.startsWith('http') || src.startsWith('/') ? src : base.replace(/\/?$/, '/') + src, jar, {}, '*/*'); await sleep(400);
  const sk = (m.text.match(/secret_key\s*:\s*['"]([^'"]+)['"]/) || [])[1], si = (m.text.match(/secret_iv\s*:\s*['"]([^'"]+)['"]/) || [])[1];
  if (!sk || !si) return { why: 'الثوابت مش موجودة في main.js' };
  const tz = await get('/api/auth/local-timezones', jar, {}); await sleep(400);
  const time = tz.j?.timezones?.egypt?.time;
  if (typeof time !== 'string' || !time) return { why: 'وقت مصر مش راجع (' + tz.st + ')' };
  return { key: await aesKeyB64(time, sk, si) };
}


// ── (استكشاف 10/12) قراءة كود البوابة العام بس — من غير دخول: كل استدعاءات http في وحدات Angular (طريقة + مسار) ──
//    site: 'tourism' (بوابة الشركات) أو 'umrah' (umrah.eg — صفحة الباركود العامة). mods: فلتر لأسماء الوحدات.
async function scan(hint: any) {
  const site = hint?.site === 'umrah' ? { host: 'https://umrah.eg', page: '/contracts/contract-details/X' } : { host: HOST0, page: '/uh/auth/Login' };
  const jar = new Jar(), t0 = Date.now();
  const pg = await get(site.host + site.page, jar, {}, 'text/html');
  const base = (pg.text.match(/<base[^>]+href=["']([^"']+)["']/i) || [])[1] || '/';
  const abs = (s: string) => s.startsWith('http') ? s : site.host + (s.startsWith('/') ? s : base.replace(/\/?$/, '/') + s);
  const srcs = [...pg.text.matchAll(/<script[^>]+src=["']([^"']+\.js[^"']*)["']/gi)].map((m) => m[1]).filter((s) => !/^https?:\/\//.test(s) || s.startsWith(site.host));
  const out: any = { site: site.host, st: pg.st, base, srcs: srcs.map((s) => s.slice(-70)), chunks: [] as any[], calls: {} as Record<string, string[]>, consts: [] as string[] };
  const rt = srcs.find((s) => /runtime/.test(s));
  let names: string[] = [];
  if (rt) {
    const r = await get(abs(rt), jar, {}, '*/*');
    const es = /-es2015/.test(rt) ? '-es2015' : '';
    const mre = hint?.mods ? new RegExp(String(hint.mods)) : /./;
    names = [...(r.text || '').matchAll(/"([^"]+)"\s*:\s*"([0-9a-f]{16,})"/g)].map((m) => [m[1], m[2]]).filter(([n]) => mre.test(n) && !/^(canvg|pdfmake|xlsx|dompurify|html2canvas)$/.test(n)).map(([n, h]) => `${n}${es}.${h}.js`);
  }
  const files = [...srcs.filter((s) => !/runtime|polyfills|vendor|gtm|styles/.test(s)).map(abs), ...names.map((n) => abs(n))];
  const seen = new Set<string>();
  for (const f of files.slice(0, Number(hint?.max) || 40)) {
    if (Date.now() - t0 > 110000) { out.cut = true; break; }
    const r = await get(f, jar, {}, '*/*'); await sleep(250);
    const t = r.text || ''; const key = f.split('/').pop()!.replace(/\.[0-9a-f]{16,}\.js.*$/, '').slice(0, 90);
    const calls: string[] = [];
    for (const m of t.matchAll(/\.(get|post|put|patch|delete|request)\(\s*([^;]{0,170})/g)) {
      const a = m[2]; if (!/["'`][^"'`]*\/|url|api|Url|URL/.test(a)) continue;
      const c = m[1].toUpperCase() + ' ' + a.replace(/\s+/g, ' ').slice(0, 150);
      if (!seen.has(c)) { seen.add(c); calls.push(c); }
    }
    for (const m of t.matchAll(/["'`]((?:\/?api\/|https?:\/\/)[A-Za-z0-9_\-\/.{}$?=&]{3,100})["'`]/g)) { const c = 'STR ' + m[1]; if (!seen.has(c)) { seen.add(c); calls.push(c); } }
    if (hint?.paths) for (const m of t.matchAll(/["'`](\/?[a-z][a-z0-9_\-]+(?:\/[a-z0-9_\-]+)+\/?[?]?)["'`]/g)) { if (/^(\.|assets|node_modules)/.test(m[1])) continue; const c = 'P ' + m[1]; if (!seen.has(c)) { seen.add(c); calls.push(c); } }
    for (const m of t.matchAll(/(apiUrl|baseUrl|API_URL|apiBase|serverUrl|BASE_URL)\s*:\s*["'`]([^"'`]{3,100})/g)) out.consts.push(m[1] + '=' + m[2]);
    out.chunks.push({ f: key, st: r.st, kb: Math.round(t.length / 1024), n: calls.length });
    if (calls.length) out.calls[key] = calls.slice(0, 400);
  }
  out.ms = Date.now() - t0; out.consts = [...new Set(out.consts)].slice(0, 20);
  return out;
}


// ════════ (V4.838 · 587) مزامنة «بوابة العمرة» — قراءة بس من البوابة ⇒ eu_rows (الكتابة عندنا بس لو الصف اتغير) ════════
async function portalLogin(id: number, force: boolean): Promise<{ tok?: string; jar: Jar; err?: string }> {
  const jar = new Jar();
  const cr = await rpc('eu_acc_cred', { p_id: id });
  if (!cr.ok || !cr.data?.ok) return { jar, err: cr.data?.err || ('cred ' + cr.status) };
  if (!force) {   // حماية الحساب: بعد أي فشل دخول ما نحاولش تاني لوحدنا
    const last = await fetch(`${URL_}/rest/v1/eu_accounts?select=last_st&id=eq.${id}`, { headers: { apikey: KEY, Authorization: `Bearer ${KEY}` } }).then((r) => r.json()).catch(() => []);
    const ls = String(last?.[0]?.last_st || '');
    if (/^فشل الدخول|^تعذّر حساب مفتاح/.test(ls)) return { jar, err: 'locked' };
  }
  const ak = await accessKey(jar);
  if (!ak.key) { await rpc('eu_acc_mark', { p_id: id, p_st: 'تعذّر حساب مفتاح الدخول', p_info: { why: ak.why || '' } }); return { jar, err: 'key' }; }
  const ac = new AbortController(), tm = setTimeout(() => ac.abort(), 25000);
  try {
    const r = await fetch(HOST0 + '/api/auth/login', { method: 'POST', headers: { 'User-Agent': UA, Accept: 'application/json, text/plain, */*', 'Content-Type': 'application/json', Origin: HOST0, Referer: HOST0 + '/uh/auth/Login', ...(jar.m.size ? { Cookie: jar.hdr() } : {}) }, body: JSON.stringify({ email: cr.data.user, password: cr.data.pw, access_key: ak.key }), redirect: 'manual', signal: ac.signal });
    jar.take(r.headers);
    const t = await r.text(); let j: any = null; try { j = JSON.parse(t); } catch { /* */ }
    if (r.ok && j && typeof j.token === 'string' && j.token.length > 10) return { tok: j.token, jar };
    const msg = String(j?.message || j?.error || '').replace(/[^\s]+@[^\s]+/g, '***').replace(/\d{5,}/g, '#').slice(0, 120);
    await rpc('eu_acc_mark', { p_id: id, p_st: msg ? 'فشل الدخول: ' + msg : 'فشل الدخول (' + r.status + ')', p_info: { st: r.status } });
    return { jar, err: 'login' };
  } catch (e) { return { jar, err: 'net ' + String((e as Error)?.name || e).slice(0, 40) }; }
  finally { clearTimeout(tm); }
}
const pick = (o: any, ks: string[]) => { const r: any = {}; for (const k of ks) if (o?.[k] !== undefined) r[k] = o[k]; return r; };
const port = (p: any) => p ? { n: p.port_name || p.name || '', c: p.code || '', city: p.city?.name || '' } : null;
function flight(f: any) {
  if (!f) return null; const sc = f.schedule || {};
  return { no: f.flight_no || sc.flight_no || '', date: f.flight_date || '', st: f.status || '', dep: sc.departure_time || '', arr: sc.arrival_time || '', dir: sc.direction || '', air: sc.airline?.name || '', term: sc.terminal || '', cap: f.total_capacity ?? null, avail: f.available_capacity ?? null };
}
async function sync(id: number, hint: any) {
  const t0 = Date.now(), BUD = 112000, left = () => BUD - (Date.now() - t0);
  const L = await portalLogin(id, !!hint?.force);
  if (!L.tok) { await rpc('eu_log', { p_acc: id, p_ok: false, p_n: {}, p_err: L.err || 'login' }); return { ok: false, err: L.err }; }
  const jar = L.jar, H: Record<string, string> = { Referer: HOST0 + '/uh/', Origin: HOST0, Authorization: L.tok };
  const N: any = {}, errs: string[] = [];
  const g = async (p: string) => { const r = await get(p, jar, H); await sleep(220); if (r.st === 404 && p.includes('list-package-pilgrims')) return { data: [], meta: { last_page: 1 }, _nf: true }; if (r.st !== 200) errs.push(p.split('?')[0].replace(/\d+/g, '#') + ':' + r.st); return r.st === 200 ? r.j : null; };
  const ing = async (kind: string, rows: { rid: string; d: any }[]) => {
    for (let i = 0; i < rows.length; i += 400) {
      const r = await rpc('eu_ingest', { p_acc: id, p_kind: kind, p_rows: rows.slice(i, i + 400) });
      const c = N[kind] = N[kind] || { new: 0, upd: 0, same: 0 };
      if (r.data?.ok) { c.new += r.data.new; c.upd += r.data.upd; c.same += r.data.same; } else errs.push('ing ' + kind);
    }
  };
  let cut = false;   // أي قائمة ما اتقريتش كاملة (وقت/خطأ) ⇒ ما نمسحش منها حاجة
  const prune = async (kind: string, keep: string[], pre = '') => { if (cut || !keep.length) return; const r = await rpc('eu_prune', { p_acc: id, p_kind: kind, p_keep: keep, p_pre: pre }); if (typeof r.data === 'number' && r.data) (N[kind] = N[kind] || { new: 0, upd: 0, same: 0 }).del = (N[kind].del || 0) + r.data; };
  const pages = async (path: string, stopIf?: (rows: any[]) => boolean) => {
    const all: any[] = []; let pg = 1, last = 1;
    do {
      if (left() < 15000) { errs.push('time ' + path.split('?')[0]); cut = true; break; }
      const j = await g(path + (path.includes('?') ? '&' : '?') + 'page=' + pg);
      if (!j) { cut = true; break; }
      const rows = Array.isArray(j?.data) ? j.data : Array.isArray(j) ? j : [];
      all.push(...rows); last = Number(j?.meta?.last_page || 1);
      if (stopIf && stopIf(rows)) break;
      pg++;
    } while (pg <= last && pg <= 200);
    return all;
  };
  const known = async (kind: string, sel = 'rid') => fetch(`${URL_}/rest/v1/eu_rows?select=${sel}&acc_id=eq.${id}&kind=eq.${kind}`, { headers: { apikey: KEY, Authorization: `Bearer ${KEY}` } }).then((r) => r.json()).catch(() => []);

  // 1) الشركة + الرصيد + إحصائيات الرحلات
  const co = await g('/api/companies/loggd-comp-data'), bal = await g('/api/companies/get-balance'), stt = await g('/api/packages/statistics-status'), ksa = await g('/api/packages/ksa-capacity');
  const coD: any = { name: co?.names?.ar || co?.names?.en || '', name_en: co?.names?.en || '', licence: co?.licens ?? '', balance: (bal?.data ?? bal)?.balance ?? null, stats: stt || null, ksa: ksa?.data ? { ...pick(ksa.data, ['as_of_date', 'pilgrims_currently_in_ksa', 'packages_currently_in_ksa', 'first_return_date_ever', 'returned_pax', 'returned_percentage', 'first_available_entry_date', 'available_capacity_on_first_date']), quota: ksa.data.quota || null, calc_at: ksa.data.meta?.calculated_at || null } : null };   // (V4.839) المؤشرات التشغيلية كاملة — (V4.928) بتتسجّل بعد الرحلات (علشان pend) = كتابة واحدة زي الأول
  // 2) ملفات الوزارة
  cut = false; const files = await pages('/api/files');
  await ing('file', files.filter((f) => f?.file_code).map((f) => ({ rid: String(f.file_code), d: pick(f, ['id', 'file_code', 'departure_date', 'trans_type', 'direct_ministry', 'packages_number', 'status']) })));
  await prune('file', files.filter((f) => f?.file_code).map((f) => String(f.file_code)));
  // 3) الرحلات (كل الحالات)
  const pk: any[] = []; cut = false;
  for (const st of ['Approved', 'Pending', 'Rejected', 'notSend']) { const r = await pages('/api/packages?status=' + st); pk.push(...r); }
  await ing('pkg', pk.filter((x) => x?.id).map((x) => ({ rid: String(x.id), d: { ...pick(x, ['id', 'name', 'type', 'transport_type', 'file_code', 'stars', 'departure_date', 'return_date', 'status', 'has_reservation', 'flight_booking', 'transporter_company', 'user_management_name', 'is_vip', 'is_hotel_modified', 'brn_hotel', 'brn_transportation', 'pnrs_air']), logs: (x.redirectionLogs || []).map((l: any) => pick(l, ['order', 'count', 'date', 'done_by_name', 'status', 'type'])) } })));
  await prune('pkg', pk.filter((x) => x?.id).map((x) => String(x.id)));
  const pkCut = cut;
  // (V4.928 · eupend) الرحلات اللي لسه ما اتعمدتش (لم يتم التوجيه / قيد المراجعة / مرفوضة): «status=notSend» مش بيرجّع حاجة من البوابة
  //   (فلتر البوابة الصح status[]=not_send — نفس draft_create) ⇒ الرحلة زي 70145 ما كانتش بتظهر. بتتحفظ «للعرض بس» في co.pend
  //   (مش في kind pkg) ⇒ ولا عدّاد ولا فاتورة ولا ربط ملفات الوزارة ولا رسوم/مخالصة بيشوفوها. تفاصيلها (pkgd: الفحوصات/السبب) بتتسحب من غير معتمرين.
  //   الإيقاف: p2.eu_pend = false ⇒ السلوك القديم بالظبط (co من غير pend، ومفيش طلبات زيادة).
  let pend: any[] | null = null;
  if ((await rpc('_p2_on', { k: 'eu_pend' })).data !== false) {
    const c0 = cut, seen = new Set<string>(pk.filter((x) => x?.id).map((x) => String(x.id))); pend = [];
    for (const st of ['not_send', 'pending', 'rejected']) { cut = false; const r = await pages('/api/packages?status%5B%5D=' + st);
      for (const x of r) { if (!x?.id || seen.has(String(x.id)) || /^approved$/i.test(String(x.status || '').trim())) continue; seen.add(String(x.id));
        pend.push({ ...pick(x, ['id', 'name', 'type', 'transport_type', 'file_code', 'departure_date', 'return_date', 'status', 'is_vip']), _p: 1 }); } }
    cut = c0; if (pend.length > 300) pend = pend.slice(0, 300);
  }
  await ing('co', [{ rid: 'me', d: pend ? { ...coD, pend } : coD }]);
  // 4) السجل المالي (الأحدث أولاً — نقف لما الصفحة كلها معروفة، إلا لو full)
  const kt = new Set<string>((await known('tx')).map((r: any) => String(r.rid)));
  // (V4.951) قراءة tx وقعت (صفحة فشلت/الوقت خلص) ⇒ ما نسجّلش جزء من السجل ولا طلبات الإضافة req في نفس المزامنة:
  //   نص السجل كان بيخلي وقفة «الصفحة كلها معروفة» تعدّي الحتة الناقصة المرة الجاية، وreq من غير tx بتاعتها = طلب من غير حركة. المزامنة الجاية بتجيب الاتنين.
  //   أول مزامنة أو full: بيتسجّل اللي اتقرا زي الأول. الإيقاف: p2.eu_req_wait = false ⇒ السلوك القديم.
  cut = false; const reqWait = (await rpc('_p2_on', { k: 'eu_req_wait' })).data !== false;
  const tx = await pages('/api/transactions', (rows) => !hint?.full && kt.size > 0 && rows.length > 0 && rows.every((r: any) => kt.has(String(r.id))));
  const txCut = cut, txHold = reqWait && txCut && kt.size > 0 && !hint?.full;
  await ing('tx', (txHold ? [] : tx).filter((t) => t?.id).map((t) => {
    const ds = String(t.description || ''), m = ds.match(/package(?:_id)?\s*[:#]?\s*(\d+)/i), q = ds.match(/transaction ID \[(\d+)\]/i);
    return { rid: String(t.id), d: { ...pick(t, ['id', 'prev_balance', 'type', 'amount', 'current_balance', 'transaction_type', 'status', 'description', 'created_at']), pkg: m ? m[1] : null, req: q ? q[1] : null } };
  }));
  // 5) طلبات الإضافة (رابط الإيصال)
  if (reqWait && (txCut || errs.includes('ing tx'))) { errs.push('req wait tx'); } else {
  cut = false; const rq = await pages('/api/transaction-requests');
  await ing('req', rq.filter((r) => r?.id).map((r) => ({ rid: String(r.id), d: pick(r, ['id', 'receipt_date', 'receipt_number', 'photo', 'updated_at', 'request_date', 'status', 'reason']) })));
  await prune('req', rq.filter((r) => r?.id).map((r) => String(r.id)));
  }
  // 6) تأشيرات أخرى + المشرفين
  cut = false; const ov = await pages('/api/pilgrims/other_visa');
  await ing('ovisa', ov.filter((r) => r?.id).map((r) => ({ rid: String(r.id), d: { ...pick(r, ['id', 'visa_number', 'qrcode', 'consulate_name', 'expire_date', 'issue_date', 'visa_name', 'visa_type_id', 'enumber', 'departure_date', 'arrival_date', 'city', 'hotel_name', 'from_port', 'transporter_name', 'kinship', 'review_status']), pil: r.pilgrim ? pick(r.pilgrim, ['id', 'arabic_name', 'english_name', 'passport_number', 'national_id', 'date_of_birth', 'gender', 'photo', 'expiration_date']) : null } })));
  await prune('ovisa', ov.filter((r) => r?.id).map((r) => String(r.id)));
  cut = false; const sp = await pages('/api/pilgrims/list-package-supervisor-pilgrims');
  await ing('sup', sp.filter((r) => r?.id).map((r) => ({ rid: String(r.package_id || '') + ':' + r.id, d: pick(r, ['id', 'package_id', 'arabic_name', 'english_name', 'passport_number', 'national_id', 'visa_number', 'enumber', 'qrcode', 'photo', 'departure_date', 'return_date']) })));
  await prune('sup', sp.filter((r) => r?.id).map((r) => String(r.package_id || '') + ':' + r.id));
  // 6أ) (V4.843) دليل المشرفين المسجلين على البوابة للشركة (مش بس اللي اتستخدموا في رحلات) — حقول بسيطة بس، من غير صور/مرفقات/روابط
  if (!hint?.nosupl && left() > 45000) {
    cut = false; let sl = await pages('/api/supervisors/list-supervisors');
    if (cut && !sl.length) { cut = false; sl = await pages('/api/packages/supervisors/myCompany'); }
    const flat = (o: any) => { const r: any = {}; let n = 0; for (const [k, v] of Object.entries(o || {})) { if (n >= 40 || /photo|image|attach|file|token|pass(word|code)|secret|url|qr/i.test(k) && !/^passport(_number|_no)?$/i.test(k)) continue; if (v == null || typeof v !== 'object') { if (typeof v === 'string' && /^https?:/i.test(v)) continue; r[k] = typeof v === 'string' ? v.slice(0, 200) : v; n++; } else if (k === 'names' || k === 'supervisor' || k === 'company') { for (const [k2, v2] of Object.entries(v as any)) if (v2 == null || typeof v2 !== 'object') { if (!/photo|image|attach|file|url/i.test(k2)) { r[k + '_' + k2] = typeof v2 === 'string' ? v2.slice(0, 200) : v2; n++; } } } } return r; };
    const rows = sl.filter((r) => r?.id != null).map((r) => ({ rid: String(r.id), d: flat(r) }));
    await ing('supl', rows);
    await prune('supl', rows.map((r) => r.rid));
  }
  // 6ب) (V4.839) حجوزات البوابة (فنادق/طيران/بري/بحري) — كل نوع من مساره؛ المسار اللي مش موجود (404) بيتساب من غير خطأ
  if (left() > 40000) {
    const RES: [string, string][] = [['all', '/api/reservations'], ['ok', '/api/reservations/approved-reservations'], ['air', '/api/flight-bookings'], ['land', '/api/land-reservations'], ['sea', '/api/maritime-reservations'], ['hotel', '/api/reservations/hotels']];
    const rr: { rid: string; d: any }[] = []; let resCut = false; const seenR = new Set<string>();
    // (V4.853b) p2.eu_fbk (الافتراضي شغال) + hint.nofbk: تفاصيل حجوزات الطيران زي «عرض» في البوابة + مفتاح منع التكرار لكل نوع
    const fbkOn = !hint?.nofbk && (await rpc('_p2_on', { k: 'eu_fbk' })).data !== false;
    const airIds: string[] = [];
    for (const [t, path] of RES) {
      if (left() < 30000) { resCut = true; break; }
      const r0 = await get(path + '?page=1', jar, H); await sleep(220);
      if (r0.st === 404 || r0.st === 405) continue;
      if (r0.st !== 200) { errs.push('res ' + t + ':' + r0.st); resCut = true; continue; }
      let j: any = r0.j, pg = 1;
      while (j) {
        const rows = Array.isArray(j?.data) ? j.data : Array.isArray(j?.data?.data) ? j.data.data : Array.isArray(j) ? j : [];
        for (let x of rows) { if (!x || typeof x !== 'object' || x.id == null) continue;
          // (V4.853b) حجز الطيران ما لوش reservation_number ⇒ كان المفتاح id بس ويتشال لو نفس الرقم ظهر في حجوزات الفنادق قبله؛ دلوقتي المفتاح بالنوع (طيران/بري/بحري) والفنادق مع بعض
          const k = fbkOn ? (x.reservation_number || x.reservation_num ? 'n:' + (x.reservation_number || x.reservation_num) : (/^(air|land|sea)$/.test(t) ? t : 'h') + ':' + x.id) : String(x.reservation_number || x.reservation_num || x.id); if (seenR.has(k)) continue; seenR.add(k);
          if (t === 'air') airIds.push(String(x.id));
          // حجز الطيران: المعتمرين/المشرفين بنحفظ منهم الاسم والجواز والحالة بس (الباقي موجود في pil/sup)
          if (t === 'air') { const sl = (a: any) => Array.isArray(a) ? a.map((p: any) => pick(p || {}, ['id', 'name', 'name_ar', 'full_name', 'passport_number', 'status', 'pnr', 'ticket_number', 'seat_type'])) : a; x = { ...x, pilgrims: sl(x.pilgrims), supervisors: sl(x.supervisors), logs: Array.isArray(x.logs) ? x.logs.slice(-5) : x.logs }; }
          const s = JSON.stringify(x); rr.push({ rid: t + ':' + x.id, d: { _t: t, ...(s.length < 15000 ? x : pick(x, ['id', 'reservation_number', 'reservation_num', 'status', 'type', 'package_id', 'file_code', 'check_in', 'check_out', 'created_at'])) } }); }
        const last = Number(j?.meta?.last_page || j?.data?.meta?.last_page || j?.data?.last_page || j?.last_page || 1);
        if (++pg > last || pg > 30 || left() < 25000) { if (pg <= last) resCut = true; break; }
        const rn = await get(path + '?page=' + pg, jar, H); await sleep(220); j = rn.st === 200 ? rn.j : null; if (!j) resCut = true;
      }
    }
    if (rr.length) await ing('res', rr);
    // (V4.853b) تفاصيل حجز الطيران (GET /api/flight-bookings/{id} — نفس «عرض» في صفحة «حجوزات الطيران» على البوابة): بتتسحب بس للحجز الجديد
    // أو اللي اتغيرت بصمته (الحالة/آخر تعديل/العدد/الرحلتين/المراجعة)، بحد أقصى 40 في المزامنة ⇒ صف «fbd:<id>» في نفس النوع res (من غير ملف قاعدة جديد).
    const fbdKeep: string[] = [];
    if (fbkOn && airIds.length) {
      const sigOf = (x: any) => [x.status, x.updated_at, x.pax, x.departure_flight?.id ?? x.departure_flight_id, x.return_flight?.id ?? x.return_flight_id, x.reviewed_at].map((v) => v == null ? '' : String(v)).join('|');
      const kf = new Map<string, string>((await fetch(`${URL_}/rest/v1/eu_rows?select=rid,s:d->>_sig&acc_id=eq.${id}&kind=eq.res&rid=like.fbd%3A*`, { headers: { apikey: KEY, Authorization: `Bearer ${KEY}` } }).then((r) => r.json()).catch(() => [])).map((r: any) => [String(r.rid), String(r.s || '')]));
      const byId = new Map<string, any>(rr.filter((x) => x.d._t === 'air').map((x) => [String(x.d.id), x.d]));
      const leg = (f: any) => f && typeof f === 'object' ? { id: f.id ?? null, no: f.flight_no || f.schedule?.flight_no || '', date: f.flight_date || '', dow: f.day_of_week || '', cap: f.total_capacity ?? null, avail: f.available_capacity ?? null,
        dir: f.schedule?.direction || '', dep: f.schedule?.departure_time || '', arr: f.schedule?.arrival_time || '', from: f.schedule?.departure_airport?.name || '', to: f.schedule?.arrival_airport?.name || '', ac: f.schedule?.aircraft_type || '', term: f.schedule?.terminal || '', air: f.schedule?.airline?.name || '' } : null;
      const recp = (v: any) => v === true || v === 1 || v === '1' || v === 'true';
      const fd: { rid: string; d: any }[] = []; let nf = 0;
      for (const bid of airIds) {
        const rid = 'fbd:' + bid, x = byId.get(bid) || {}, sg = sigOf(x); fbdKeep.push(rid);
        if (kf.get(rid) === sg) continue;
        if (nf >= 40 || left() < 30000) { if (!kf.has(rid)) fbdKeep.pop(); continue; }
        const r = await get('/api/flight-bookings/' + encodeURIComponent(bid), jar, H); await sleep(220); nf++;
        if (r.st !== 200 || !r.j) { errs.push('fbd:' + r.st); if (!kf.has(rid)) fbdKeep.pop(); continue; }
        const o = r.j?.data && !Array.isArray(r.j.data) ? r.j.data : r.j;
        const trav = [...(Array.isArray(o.pilgrims) ? o.pilgrims : []).map((p: any) => ({ t: 'p', n: p?.pilgrim_name || p?.name || '', pp: p?.passport_number || '', nid: p?.national_id || '', g: p?.gender || '', dob: p?.date_of_birth || '', exp: p?.passport_expiry_date || '' })),
          ...(Number(o.supervisors_count) > 0 && Array.isArray(o.supervisors) ? o.supervisors.filter((s: any) => s && !recp(s.is_reception)).map((s: any) => ({ t: 's', n: s.name || '', pp: s.passport_number || '', nid: s.national_id || '', g: s.gender || '', dob: s.date_of_birth || '', exp: s.passport_expiry_date || '' })) : [])];
        fd.push({ rid, d: { _t: 'fbd', _sig: sg, id: o.id ?? bid, status: o.status || '', pax: o.pax ?? null, sup_n: o.supervisors_count ?? null, seats: o.total_seats ?? null, created_at: o.created_at || '', reviewed_at: o.reviewed_at || '', reviewed_by: o.reviewed_by_name || '',
          rej: o.rejection_reason || '', can: o.cancellation_reason || '', co: o.tourism_company ? { name: o.tourism_company.name || '', lic: o.tourism_company.license ?? '' } : null,
          pkg: o.package ? pick(o.package, ['id', 'name', 'file_code', 'departure_date', 'return_date', 'status']) : null, dep: leg(o.departure_flight), ret: leg(o.return_flight),
          pnrs: (Array.isArray(o.pnrs) ? o.pnrs : []).slice(0, 30).map((p: any) => p && typeof p === 'object' ? { pnr: p.pnr || p.code || '', n: p.count ?? null } : { pnr: String(p), n: null }),
          logs: (Array.isArray(o.logs) ? o.logs : []).slice(-20).map((l: any) => ({ t: String(l?.description || l?.action || '').slice(0, 300), at: l?.created_at || '' })), trav: trav.slice(0, 600) } });
      }
      if (fd.length) await ing('res', fd);
    }
    if (!resCut && rr.length) { cut = false; await prune('res', rr.map((x) => x.rid).concat(fbdKeep)); }
  }
  // 7) تفاصيل الرحلات + معتمريها — بالأولوية: اللي ما اتجابتش ⇒ اللي مسافرة قريب (كل 6 س) ⇒ الباقي (كل 7 أيام)، في حدود الوقت
  // (V4.907) الإيقاف: p2.eu_pinc = false ⇒ السلوك القديم (الرحلة الناقصة تتعلّم «اتحدّثت» والدفعة تبدأ عند 14 ث)
  const pincOn = (await rpc('_p2_on', { k: 'eu_pinc' })).data !== false;
  const kd = new Map<string, number>((await known('pkgd', 'rid,at:d->>_at')).map((r: any) => [String(r.rid), Number(r.at || 0)]));
  const today = new Date(Date.now() - 2 * 86400000).toISOString().slice(0, 10), now = Date.now();
  // (V4.906) _at ≤ 0 = قائمة المعتمرين اتقرت ناقصة في المرة اللي فاتت ⇒ تتعامل زي اللي ما اتجابتش خالص (أولوية أولى)
  const ids = pk.concat(pend || []).filter((x) => x?.id).map((x) => { const a0 = kd.get(String(x.id)); return { id: String(x.id), dep: String(x.departure_date || ''), at: a0 == null || !(a0 > 0) ? -1 : a0, p: x._p ? 1 : 0 }; })   // (V4.928) p = رحلة لسه ما اتعمدتش ⇒ تفاصيل وفحوصات بس
    .filter((x) => hint?.full || x.at < 0 || (x.dep >= today && now - x.at > 6 * 3600000) || now - x.at > 7 * 86400000)
    .sort((a, b) => (a.at < 0 ? 0 : 1) - (b.at < 0 ? 0 : 1) || (hint?.full ? a.at - b.at : 0) || (a.dep >= today ? 0 : 1) - (b.dep >= today ? 0 : 1) || a.dep.localeCompare(b.dep));   // (V4.839) full: الأقدم تحديثاً الأول ⇒ كل جولة بتكمّل الباقي
  let done = 0, nInc = 0; const dRows: any[] = [], pRows: any[] = [], pruneL: { pre: string; keep: string[] }[] = [];
  // (V4.838) 3 رحلات في نفس الوقت (كل رحلة 3 طلبات متوازية) — كان رحلة رحلة ⇒ 11 رحلة بس في الدقيقتين
  const one = async (x: any) => { const [d, hm, pl, ck] = await Promise.all([g('/api/packages/' + x.id), x.p ? null : g('/api/hotel-modification/' + x.id), x.p ? { data: [], meta: { last_page: 1 }, _nf: true } : g('/api/pilgrims/list-package-pilgrims?package_id=' + x.id + '&per_page=500'), g('/api/packages/' + x.id + '/checks')]);   // (V4.928) الرحلة اللي ما اتعمدتش: من غير معتمرين (pil) ولا تعديل السكن
    // (V4.839) المعتمرين بييجوا 10 في الصفحة (per_page مش بيتطبق) ⇒ نكمّل باقي الصفحات علشان العدد والجوازات تبقى كاملة
    const lp0 = Number(pl?.meta?.last_page || 1), lp = Math.min(lp0, 30);
    if (pl && !pl._nf && Array.isArray(pl.data) && lp > 1) { for (let k = 2; k <= lp; k++) { if (left() < 16000) { pl.meta = { ...(pl.meta || {}), last_page: 99 }; break; } const pk2 = await g('/api/pilgrims/list-package-pilgrims?package_id=' + x.id + '&per_page=500&page=' + k); if (!Array.isArray(pk2?.data)) { pl.meta = { ...(pl.meta || {}), last_page: 99 }; break; } pl.data = pl.data.concat(pk2.data); } if (Number(pl.meta?.last_page) !== 99) pl.meta = { ...(pl.meta || {}), last_page: lp0 > 30 ? 99 : 1 }; }
    // (V4.906) الصفحة الأولى نفسها فشلت (pl = null) ⇒ القائمة ناقصة برضه
    // (V4.907) أكتر من 30 صفحة (300+ معتمر) ⇒ إعادة السحب مش هتكمّلها ⇒ تتعلّم _pinc بس من غير _at = 0 (وإلا هتتسحب أول كل مزامنة على الفاضي)
    const inc = pincOn && (!pl || (!pl._nf && Number(pl?.meta?.last_page || 1) === 99)), big = inc && lp0 > 30;
    return { x, d, hm, pl, ck, inc, big }; };
  // (V4.839) فحوصات الرحلة (الرصيد/المعايير/التحذيرات — من غير قائمة المعتمرين) ⇒ فيها قيم البوابة اللي مش في الأسعار
  const chk = (c: any) => { const o = c?.data ?? c; if (!o || typeof o !== 'object') return null; const r: any = {}; for (const k of ['balance', 'criteria', 'warnings', 'supervisor', 'reservations', 'brn_hotel', 'brn_transportation']) if (o[k] !== undefined) r[k] = o[k]; return JSON.stringify(r).length < 20000 ? r : null; };
  for (let i = 0; i < ids.length; i += 3) {
    if (left() < (pincOn ? 24000 : 14000)) break;   // (V4.906) كان 14000 والقطع جوه صفحات المعتمرين عند 16000 ⇒ آخر 3 رحلات في كل مزامنة كانت بتاخد الصفحة الأولى بس
    const got = await Promise.all(ids.slice(i, i + 3).map(one));
  for (const { x, d, hm, pl, ck, inc, big } of got) {
    if (!d) continue;
    // (V4.906) سبب «39 في الرأس و10 أسماء بس»: لما الوقت يخلص (left() < 16000) أو صفحة معتمرين تفشل، كانت الصفحة الأولى (10) بتتحفظ
    //   والرحلة بتتعلّم «اتحدّثت دلوقتي» (_at = now) ⇒ الرحلة اللي رجعت ما بتتسحبش تاني غير بعد 7 أيام، والمزامنة اليدوية ما بتلمسهاش.
    //   دلوقتي: القائمة الناقصة ⇒ _at = 0 + _pinc ⇒ أول رحلة في المزامنة الجاية (يدوي أو تلقائي) لحد ما تتقري كاملة.
    if (inc) nInc++;
    dRows.push({ rid: x.id, d: { _at: inc && !big ? 0 : Date.now(), ...(inc ? { _pinc: 1 } : {}), ...pick(d, ['id', 'file_code', 'type', 'package_route_label', 'transport_type', 'departure_date', 'return_date', 'name', 'pax', 'notes', 'stars', 'status', 'transporter_company']),
      segs: (d.segments || []).map((s: any) => ({ t: s.segment_type, from: port(s.details?.from_port), to: port(s.details?.to_port), s: s.start_date, e: s.end_date, room: s.details?.room_type || '' })),
      // (V4.853) الاسم بأكتر من شكل (supervisor.name / employeeName / names) + مشرف الاستقبال والرحلة الأم — كان الاسم الفاضي بيخلّي المقارنة تعرض «—»
      sups: (d.supervisors || []).map((s: any) => ({ sid: s.supervisor_id ?? s.supervisor?.id ?? null, name: s.supervisor?.name || s.supervisor?.employeeName || s.supervisor?.names?.ar || s.supervisor?.arabic_name || s.employeeName || s.name || '', passport: s.supervisor?.passport || '', nid: s.supervisor?.national_id || '', st: s.request_status || '', co: s.company?.name || '', rec: s.is_reception ? 1 : 0, parent: s.parent_package ?? null })),
      prices: d.prices && typeof d.prices === 'object' ? d.prices : null, chk: chk(ck), is_vip: d.is_vip ?? null,   // (V4.839) الأسعار كاملة
      fdep: flight(d.departure_reference_flight), fret: flight(d.return_reference_flight),
      liv: hm?.livings || [], dates: hm?.dates || null, trans: hm?.transporter_details ? pick(hm.transporter_details, ['transporter_name', 'vehicle_name', 'seats_count']) : null } });
    const pls = Array.isArray(pl?.data) ? pl.data : [];
    if (pl && !pl._nf && Array.isArray(pl.data) && Number(pl?.meta?.last_page || 1) <= 1) pruneL.push({ pre: x.id + ':', keep: pls.map((r: any) => x.id + ':' + r.id) });
    for (const r of pls) pRows.push({ rid: x.id + ':' + r.id, d: { pkg: x.id, file: d.file_code || '', ...pick(r, ['id', 'package_pilgrim_id', 'arabic_name', 'english_name', 'passport_number', 'national_id', 'is_infant', 'visa_number', 'enumber', 'ticket_number', 'ticket_attachment', 'ou_name', 'accommodation', 'qrcode', 'photo', 'visa_flag']), mehrem: r.mehrem_type?.name || '' } });
    done++;
  }
    if (dRows.length >= 12) { await ing('pkgd', dRows.splice(0)); await ing('pil', pRows.splice(0)); }
  }
  if (dRows.length) await ing('pkgd', dRows); if (pRows.length) await ing('pil', pRows);
  cut = false; for (const q of pruneL) await prune('pil', q.keep, q.pre);   // معتمر اتشال من رحلة
  void pkCut;
  const n = { ...N, det: { done, left: ids.length - done, inc: nInc }, ms: Date.now() - t0, errs: errs.slice(0, 12) };
  await rpc('eu_log', { p_acc: id, p_ok: true, p_n: n, p_err: errs.length ? errs.slice(0, 5).join(' · ') : null });
  await rpc('eu_acc_mark', { p_id: id, p_st: 'ok', p_info: { sync: true, files: files.length, pkg: pk.length } });
  return { ok: true, n };
}

async function test(id: number, hint: any) {
  const cr = await rpc('eu_acc_cred', { p_id: id });
  if (!cr.ok || !cr.data?.ok) return { ok: false, err: cr.data?.err || ('cred ' + cr.status) };
  const user: string = cr.data.user, pw: string = cr.data.pw;
  // (V4.837) حماية الحساب من الحظر: لو آخر محاولة دخول فشلت ⇒ ما نحاولش تاني لوحدنا. المالك يدخل من عنده الأول وبعدين يأكد (force)
  if (!hint?.force) {
    const last = await fetch(`${URL_}/rest/v1/eu_accounts?select=last_st&id=eq.${id}`, { headers: { apikey: KEY, Authorization: `Bearer ${KEY}` } }).then((r) => r.json()).catch(() => []);
    const ls = String(last?.[0]?.last_st || '');
    if (/^فشل الدخول|^تعذّر حساب مفتاح/.test(ls)) return { ok: false, err: 'locked', last: ls };
  }
  HOST = typeof hint?.base === 'string' && /^https:\/\/[a-z0-9.\-]*egyptumrah\.com$/.test(hint.base) ? hint.base : HOST0;
  const jar = new Jar(), out: any = { ok: false, login: { tried: [] as any[] }, reads: [] as any[] };
  if (hint?.disc) out.disc = await discover(jar, typeof hint?.chunks === 'string' && /^[a-z|\-]{3,80}$/.test(hint.chunks) ? hint.chunks : '', typeof hint?.page === 'string' && /^\/[a-z\-\/]{1,40}$/.test(hint.page) ? hint.page : '');
  // ── الدخول بنفس طريقة صفحة البوابة (LoginService.getKey): access_key = AES-256-CBC(وقت مصر من /api/auth/local-timezones)
  //    بمفتاح = أول 32 حرف من sha256hex(secret_key) و iv = أول 16 حرف من sha256hex(secret_iv) ⇒ base64 ⇒ base64 تاني.
  //    secret_key/secret_iv ثوابت علنية في ملف main الخاص بالبوابة (بيتبعت لأي متصفح) ⇒ بنقراها منه وقت التشغيل وما بنخزنهاش.
  let tok = '';
  const ak = await accessKey(jar);
  out.login.key = { ok: !!ak.key, why: ak.why || '' };
  if (ak.key) {
    const ac = new AbortController(), tm = setTimeout(() => ac.abort(), 25000);
    let st = 0, keys: any = null, err = '';
    try {
      const r = await fetch(HOST + '/api/auth/login', { method: 'POST', headers: { 'User-Agent': UA, Accept: 'application/json, text/plain, */*', 'Content-Type': 'application/json', Origin: HOST, Referer: HOST + '/uh/auth/Login', ...(jar.m.size ? { Cookie: jar.hdr() } : {}) }, body: JSON.stringify({ email: user, password: pw, access_key: ak.key }), redirect: 'manual', signal: ac.signal });
      st = r.status; jar.take(r.headers);
      const t = await r.text(); let j: any = null; try { j = JSON.parse(t); } catch { /* */ }
      keys = j ? shape(j) : (t ? `text:${t.length}` : '');
      if (r.ok && j && typeof j.token === 'string' && j.token.length > 10) tok = j.token;
      if (!r.ok && j) { const msg = j.message || j.error || ''; keys = { shape: keys, msg: String(msg).replace(/[^\s]+@[^\s]+/g, '***').replace(/\d{5,}/g, '#').slice(0, 120) }; }
    } catch (e) { err = String((e as Error)?.name || e).slice(0, 60); }
    finally { clearTimeout(tm); }
    out.login.tried.push({ p: '/api/auth/login', st, keys, err });
    await sleep(1200);
  }
  out.login.ok = !!tok; out.login.cookies = jar.names();
  if (!tok) {
    const t0 = out.login.tried[0];
    await rpc('eu_acc_mark', { p_id: id, p_st: !ak.key ? 'تعذّر حساب مفتاح الدخول' : (t0?.keys?.msg ? 'فشل الدخول: ' + t0.keys.msg : 'فشل الدخول (' + (t0?.st || 0) + ')'), p_info: { key: out.login.key, st: t0?.st || 0 } });
    return out;
  }

  const H: Record<string, string> = { Referer: HOST + '/uh/', Origin: HOST, Authorization: tok, ...(typeof hint?.season === 'string' && /^[0-9A-Za-z\-]{1,20}$/.test(hint.season) ? { 'X-Season': hint.season } : {}) };
  const reads0 = ['/api/companies/loggd-comp-data', '/api/companies/get-balance', '/api/transactions?page=1', '/api/transaction-requests?page=1', '/api/redirection-refund?page=1', '/api/banks/list-request?page=1', '/api/packages?page=1', '/api/files/list'];
  // (استكشاف) hint.reads: مسارات GET إضافية — /api/ بس، ومن غير أي مسار فيه فعل (sync/create/delete/cancel/…). {file}/{pkg} بتتملي من أول صف في القوائم.
  const BAD = /(^|\/|-|_)(sync|resync|create|delete|cancel|logout|add|refresh|store|update|approve|reject|send|ask|renew|init|confirm|change|upload|attach)(\/|-|_|$)/i;
  const extra: string[] = Array.isArray(hint?.reads) ? hint.reads.filter((p: any) => typeof p === 'string' && /^\/api\/[A-Za-z0-9_\-\/?=&{}.]+$/.test(p) && !BAD.test(p.split('?')[0])).slice(0, 45) : [];
  const reads = hint?.only ? ['/api/companies/loggd-comp-data', ...extra] : [...reads0, ...extra];
  const ids: Record<string, string> = {}; SD = Number(hint?.depth) || 4; let probes = 0;
  const info: any = {};
  for (const p0 of reads) {
    if (/\{(file|pkg)\}/.test(p0) && (!ids.file && p0.includes('{file}') || !ids.pkg && p0.includes('{pkg}'))) { out.reads.push({ p: p0, skip: 'no-id' }); continue; }
    const p = p0.replace('{file}', encodeURIComponent(ids.file || '')).replace('{pkg}', encodeURIComponent(ids.pkg || ''));
    const r = await get(p, jar, H, p.includes('/print') || p.includes('/export') ? '*/*' : 'application/json'); await sleep(extra.length ? 700 : 1500);
    const rec: any = { p: p0, st: r.st, ms: r.ms, ct: r.ct, loc: r.loc };
    if (r.j) {
      rec.shape = shape(r.j);
      const rows = Array.isArray(r.j) ? r.j : Array.isArray(r.j?.data) ? r.j.data : Array.isArray(r.j?.data?.data) ? r.j.data.data : null;
      if (rows) {
        rec.n = rows.length; rec.vals = safeVals(rows, ['type', 'status', 'transaction_type', 'trans_type', 'description', 'notes', 'reason', 'kind', 'operation', 'currency', 'state', 'visa_type', 'reservation_status', 'airline_status', 'request_status', 'payment_type', 'gender', 'transportation_type', 'trip_type']);
        rec.urls = urlInfo(rows[0]);
        if (hint?.probe && probes < 6) { const u = firstUrl(rows[0]); if (u) { probes++; const a = await get(u, new Jar(), {}, '*/*'); const b = await get(u, new Jar(), H, '*/*'); rec.probe = { noauth: a.st + ':' + a.ct + ':' + a.text.length, auth: b.st + ':' + b.ct + ':' + b.text.length }; await sleep(400); } }
        const r0 = rows[0] || {};
        if (!ids.file && (r0.file_code || r0.code_file)) ids.file = String(r0.file_code || r0.code_file);
        if (!ids.pkg && /packages/.test(p) && (r0.id || r0.package_id)) ids.pkg = String(r0.package_id || r0.id);
      } else if (r.j && typeof r.j === 'object') rec.urls = urlInfo(r.j?.data ?? r.j);
      { const pk = (r.j?.data ?? r.j)?.packages; if (!ids.pkg && Array.isArray(pk) && pk[0]?.id) ids.pkg = String(pk[0].id); }
      const meta = r.j?.meta || r.j?.data?.meta || null; if (meta) rec.meta = { total: meta.total, last_page: meta.last_page, per_page: meta.per_page };
      if (p.includes('loggd-comp-data')) { const d = r.j?.data || r.j; info.company = String(d?.names?.ar || d?.names?.en || d?.name || d?.company_name || '').slice(0, 80); info.licence = String(d?.licens ?? d?.licence_number ?? d?.license_number ?? '').slice(0, 20); }
      if (p.includes('get-balance')) { const d = r.j?.data ?? r.j; info.balance = typeof d === 'object' ? (d?.balance ?? null) : d; }
      if (p.includes('/api/transactions')) info.tx_total = rec.meta?.total ?? rec.n ?? null;
      if (p.includes('/api/packages')) info.pk_total = rec.meta?.total ?? rec.n ?? null;
    } else rec.text = r.text ? `${r.ct || 'text'}:${r.text.length}` + (r.ct.includes('json') || r.ct.includes('text') ? ':' + r.text.slice(0, 80).replace(/\d{5,}/g, '#').replace(/[^\s"]+@[^\s"]+/g, '***') : '') : '';
    out.reads.push(rec);
  }
  out.ok = out.reads.some((r: any) => r.st === 200 && r.shape);
  out.info = info;
  await rpc('eu_acc_mark', { p_id: id, p_st: out.ok ? 'ok' : 'دخل لكن القراءة فشلت', p_info: { ...info, reads: out.reads.map((x: any) => x.p.split('?')[0] + ':' + x.st) } });
  return out;
}

// (V4.839) تنزيل ملف من البوابة (باركود/إيصال/تذكرة) للمستخدم المصرح — files.egyptumrah.com بس، https، لحد 15MB، من غير دخول ولا توكن
async function fileProxy(u: string) {
  if (!/^https:\/\/files\.egyptumrah\.com\/[^\s?#]+(\?[^\s#]*)?$/.test(u) || u.length > 600) return json({ error: 'url' }, 400);
  const ac = new AbortController(), tm = setTimeout(() => ac.abort(), 25000);
  try {
    const r = await fetch(u, { headers: { 'User-Agent': UA }, redirect: 'error', signal: ac.signal });
    if (r.status !== 200) return json({ error: 'st ' + r.status }, 502);
    const ct = (r.headers.get('content-type') || 'application/octet-stream').split(';')[0];
    if (!/^(application\/pdf|image\/(png|jpe?g|webp|gif)|application\/octet-stream)$/.test(ct)) return json({ error: 'type' }, 415);
    const buf = new Uint8Array(await r.arrayBuffer()); if (buf.length > 15 * 1024 * 1024) return json({ error: 'size' }, 413);
    return new Response(buf, { headers: { ...cors, 'Content-Type': ct, 'Cache-Control': 'no-store' } });
  } catch (e) { return json({ error: String((e as Error)?.name || e).slice(0, 40) }, 502); } finally { clearTimeout(tm); }
}

// ════════ (V4.849 · 598) م2 — «🧪 رفع كمسودة تجريبية» من المعالج (docs/EU_PORTAL_CREATE_SPEC.md) ════════
//  • lookup (قراءة بس): الملفات الصالحة · شركات النقل · المدن · الفنادق المتاحة · المنافذ · المركبات ⇒ id + اسم (من غير بيانات شخصية).
//  • draft_create: basic ⇒ نلاقي الرقم (not_send + الاسم) ⇒ segments ⇒ transportation ⇒ prices ⇒ [attachments لو اتطلبت] ⇒ supervisors ⇒ notes ⇒ checks-v2.
//    تحذير البوابة {force:1, message} بيرجع للواجهة (ما فيش force تلقائي) ⇒ المستخدم يأكد ⇒ نكمّل من نفس الخطوة بـ force.
//    أول خطأ ⇒ وقف ونرجّع الخطوة + رسالة البوابة. ممكن نكمّل بعدين بـ pkg_id + from (المسودة لازم تكون بتاعتنا من السجل).
//  • draft_checks: GET checks-v2 · draft_delete: بس لو الحالة Not send والرحلة اتعملت من عندنا (eu_draft_log) واسمها اتكتب صح.
//  • الحماية: eu_draft_ok (صلاحية admin/eu.draft + p2.eu_draft) لكل الأوامر + eu_draft_live (p2.eu_draft_live = true صريحة) لأي كتابة.
//    مسارات الكتابة بالاسم بس (W_OK) و«التوجيه» (redirect) ممنوع في الكود نفسه — ده م3. كل POST بيتسجل في eu_draft_log.
//  • المعتمرين (pilgrims/add) مش متنفذين في م2: محتاجين صورة/عنوان/وظيفة مش عندنا + بيانات شخصية ⇒ بيترفعوا يدوي على البوابة.
const W_OK = [/^\/api\/packages\/basic$/, /^\/api\/packages\/\d+\/basic-(segments|transportation|prices|attachments|supervisors|notes)$/, /^\/api\/packages\/files$/, /^\/api\/packages\/delete\/\d+$/];
const BRN_RX = /^MQM[0-9A-Z]{6,40}:[0-9A-Z]{4,48}$/;   // (wtg-855w) شكل BRN اللي بيولّده المعالج
const DSTEPS = ['basic', 'find', 'segments', 'transportation', 'prices', 'attachments', 'supervisors', 'notes'];
const clean = (s: unknown) => String(s ?? '').replace(/[^\s"']+@[^\s"']+/g, '***').replace(/\d{9,}/g, '#').replace(/\s+/g, ' ').trim().slice(0, 240);
const nm = (o: any): string => { if (!o) return ''; const n = o.name ?? o.name_ar ?? o.ar_name ?? o.company_name ?? o.transporter_name ?? o.vehicle_name ?? o.employeeName ?? ''; return typeof n === 'string' ? n : String(n?.ar || n?.en || ''); };
const rowsOf = (j: any): any[] => Array.isArray(j) ? j : Array.isArray(j?.data) ? j.data : Array.isArray(j?.data?.data) ? j.data.data : Array.isArray(j?.results) ? j.results : [];
const normAr = (s: unknown) => String(s || '').toLowerCase().replace(/[ً-ْـ]/g, '').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/\s+/g, ' ').trim();
const ymd = (s: unknown) => { const m = String(s || '').match(/^(\d{4}-\d{2}-\d{2})/); return m ? m[1] : ''; };
const dt0 = (s: unknown) => ymd(s) ? ymd(s) + ' 00:00' : '';
function jwtUser(auth: string) {
  try { const p = auth.split(' ')[1].split('.')[1].replace(/-/g, '+').replace(/_/g, '/'); const bin = atob(p + '='.repeat((4 - p.length % 4) % 4));
    const j = JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)))); return String(j.app_user || '').slice(0, 60); } catch { return ''; }
}
function pmsg(r: any): string {
  const j = r?.j;
  if (j && typeof j === 'object') {
    const m = j.message || j.error || '';
    const e = j.errors && typeof j.errors === 'object' ? Object.entries(j.errors).slice(0, 4).map(([k, v]) => k + ': ' + (Array.isArray(v) ? v[0] : typeof v === 'string' ? v : '')).join(' · ') : '';
    const s = clean([m, e].filter(Boolean).join(' — ')); if (s) return s;
  }
  return r?.err ? 'net ' + r.err : clean(r?.text ? r.text.slice(0, 120) : 'HTTP ' + (r?.st || 0));
}
const isForce = (r: any) => !(r.st >= 200 && r.st < 300) && r.j && typeof r.j === 'object' && (r.j.force === 1 || r.j.force === '1' || r.j.force === true);
const ok2 = (r: any) => r.st >= 200 && r.st < 300 && !(r.j && typeof r.j === 'object' && (r.j.status === false || r.j.success === false));

// POST على البوابة — المسارات المسموحة بس، والتوجيه ممنوع مهما حصل
async function wpost(path: string, jar: Jar, hdr: Record<string, string>, body: unknown, form?: FormData) {
  if (/redirect/i.test(path) || !W_OK.some((re) => re.test(path))) throw new Error('path-not-allowed');
  const ac = new AbortController(), tm = setTimeout(() => ac.abort(), 30000);
  try {
    const r = await fetch(HOST0 + path, { method: 'POST', headers: { 'User-Agent': UA, Accept: 'application/json, text/plain, */*', 'Accept-Language': 'ar,en;q=0.8', ...(form ? {} : { 'Content-Type': 'application/json' }), ...(jar.m.size ? { Cookie: jar.hdr() } : {}), ...hdr }, body: form || JSON.stringify(body), redirect: 'manual', signal: ac.signal });
    jar.take(r.headers);
    const t = await r.text(); let j: any = null; try { j = JSON.parse(t); } catch { /* */ }
    return { st: r.status, j, text: t };
  } catch (e) { return { st: 0, j: null, text: '', err: String((e as Error)?.name || e).slice(0, 40) }; }
  finally { clearTimeout(tm); }
}
async function dSession(id: number, season: string) {
  const L = await portalLogin(id, false);
  if (!L.tok) return { err: L.err || 'login' } as any;
  const H: Record<string, string> = { Referer: HOST0 + '/uh/', Origin: HOST0, Authorization: L.tok, ...(/^[0-9A-Za-z\-]{1,20}$/.test(season) ? { 'X-Season': season } : {}) };
  const g = async (p: string) => { const r = await get(HOST0 + p, L.jar, H); await sleep(300); return r; };
  return { jar: L.jar, H, g };
}
const qs = (o: Record<string, unknown>) => Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => encodeURIComponent(k) + '=' + encodeURIComponent(String(v))).join('&');

// ── lookup: قوائم البوابة اللي المعالج محتاجها (id + اسم) ──
//   q = {files, file_code, cities, hotels:[{city|city_id, in, out}], pax, dep, ret, ports:[kw], vehicles:{pax, date}, sups (wtg-855w)}
async function dLookup(id: number, q: any, season: string) {
  const S = await dSession(id, season); if (S.err) return { ok: false, err: S.err };
  const out: any = { ok: true, errs: [] as string[] };
  const fc = typeof q?.file_code === 'string' && /^[A-Za-z0-9_\-]{1,40}$/.test(q.file_code) ? q.file_code : '';
  const rd = async (p: string) => { const r = await S.g(p); if (r.st !== 200) { out.errs.push(p.split('?')[0].replace(/\d+/g, '#') + ':' + r.st); return null; } return r.j; };
  if (q?.files) out.files = rowsOf(await rd('/api/packages/valid-files')).slice(0, 300).map((f: any) => ({ code: String(f.file_code || ''), dep: ymd(f.departure_date), tt: String(f.trans_type || '') })).filter((f: any) => f.code);
  if (fc && q?.transporters) out.transporters = rowsOf(await rd('/api/files/' + encodeURIComponent(fc) + '/transporters-by-type')).slice(0, 100).map((x: any) => ({ id: x.company_id ?? x.id, name: clean(x.company_name || nm(x)) })).filter((x: any) => x.id != null);
  let cities: any[] = [];
  if (q?.cities || Array.isArray(q?.hotels)) { cities = rowsOf(await rd('/api/cities?country=sa')).slice(0, 200).map((c: any) => ({ id: c.id, name: clean(nm(c)) })).filter((c: any) => c.id != null); out.cities = cities; }
  if (Array.isArray(q?.hotels)) {
    out.hotels = [];
    for (const [i, h] of q.hotels.slice(0, 6).entries()) {
      let cid = Number(h?.city_id || 0);
      if (!cid && h?.city) { const n = normAr(h.city).replace(/^ال/, ''); const m = cities.filter((c) => { const x = normAr(c.name); return x && (x === normAr(h.city) || x.includes(n) || n.includes(x.replace(/^ال/, ''))); }); if (m.length === 1) cid = Number(m[0].id); }
      if (!cid) { out.hotels.push({ i, st: 'city' }); continue; }
      const j = await rd('/api/hotels/list?' + qs({ city_id: cid, hotel_start_date: ymd(h.in), hotel_end_date: ymd(h.out), pax: Number(q.pax) || '', file_code: fc, package_departure_date: ymd(q.dep), package_return_date: ymd(q.ret) }));
      out.hotels.push({ i, city_id: cid, st: j ? 'ok' : 'err', rows: rowsOf(j).slice(0, 400).map((o: any) => { const ht = o?.hotel || o; return { id: ht?.id, name: clean(nm(ht)), area: clean(nm(ht?.area)), area_id: ht?.area?.id ?? null, rt: o?.room_types && typeof o.room_types === 'object' ? Object.keys(o.room_types).slice(0, 5) : [] }; }).filter((x: any) => x.id != null) });
    }
  }
  if (Array.isArray(q?.ports)) {
    out.ports = {};
    for (const kw of q.ports.slice(0, 6)) {
      const k = String(kw || '').trim().slice(0, 40); if (!k || out.ports[k]) continue;
      const j = await rd('/api/geo/ports?' + qs({ keywrods: k }));   // «keywrods» كده بالظبط في البوابة (keywords ⇒ 400)
      out.ports[k] = rowsOf(j).slice(0, 30).map((p: any) => ({ id: p.id, name: clean(nm(p)), code: clean(p.code || ''), country_id: p.country_id ?? null, cn: clean(nm(p.country)) })).filter((p: any) => p.id != null);
    }
  }
  if (q?.vehicles && ymd(q.vehicles.date)) {
    out.vehicles = rowsOf(await rd('/api/packages/transporters/list?' + qs({ pax: Number(q.vehicles.pax) || '', trans_arrival_date: ymd(q.vehicles.date) }))).slice(0, 60).map((t: any) => ({ id: t.transporter_id ?? t.id, name: clean(nm(t)), v: (Array.isArray(t.vehicles) ? t.vehicles : []).slice(0, 20).map((v: any) => ({ id: v.vehicle_id ?? v.id, name: clean(nm(v) || v.vehicle_type || ''), avail: Number(v.vehicle_total_availability ?? 0) })) })).filter((t: any) => t.id != null);
  }
  // (wtg-855w) مشرفين الشركة على البوابة (قراءة بس — GET /packages/supervisors/myCompany) ⇒ رقم + اسم + آخر 4 من الرقم القومي + أيام الاستقبال المتبقية (لو موجودة)
  if (q?.sups) {
    out.sups = rowsOf(await rd('/api/packages/supervisors/myCompany')).slice(0, 300).map((s: any) => { const n = String(s.identityNumber ?? s.national_id ?? s.supervisor?.national_id ?? '').replace(/\D/g, '');
      const rd0 = s.reception_remaining_days ?? s.supervisor?.reception_remaining_days; return { id: s.empId ?? s.supervisor_id ?? s.id, name: clean(s.employeeName || nm(s) || nm(s.supervisor)), n4: n ? n.slice(-4) : '', nid: n,   // (V4.880) قرار المالك: الرقم القومي كامل
 co: s.companyID ?? s.company_id ?? null, rdays: rd0 == null || rd0 === '' ? null : Number(rd0) }; }).filter((x: any) => x.id != null);
  }
  out.errs = out.errs.slice(0, 10);
  return out;
}

function cleanChecks(j: any) {
  const o = j?.data && typeof j.data === 'object' && !Array.isArray(j.data) ? j.data : j;
  if (!o || typeof o !== 'object') return null;
  const r: any = {};
  for (const k of Object.keys(o).slice(0, 20)) { const v = o[k]; r[k] = Array.isArray(v) ? v.slice(0, 15).map((x) => typeof x === 'string' ? clean(x) : clean(JSON.stringify(x))) : typeof v === 'string' ? [clean(v)] : v == null ? [] : [clean(JSON.stringify(v))]; }
  return r;
}
async function pkgStatus(S: any, pkg: number) { const r = await S.g('/api/packages/' + pkg); const d = r.j?.data && !Array.isArray(r.j.data) ? r.j.data : r.j; return { st: r.st, status: String(d?.status ?? ''), name: String(d?.name ?? '') }; }
const notSend = (s: string) => /^not[\s_]?send$/i.test(s.trim());

// ── draft_create ──
async function dCreate(id: number, b: any, by: string) {
  const t0 = Date.now(), P = b?.p || {}, K = P.pkg || {}, G = P.segs || {}, dkey = /^[A-Za-z0-9_\-]{1,40}$/.test(String(P.dkey || '')) ? String(P.dkey) : '';
  const name = String(K.package_name || '').trim(), steps: any[] = [];
  const fail = (step: string, msg: string, x: any = {}) => ({ ok: false, step, msg, steps, ...x });
  // 1) فحص شكل الطلب عندنا قبل أي اتصال
  const bad: string[] = [];
  if (!name || name.length > 30) bad.push('اسم الرحلة لازم 1–30 حرف');
  if (!['group', 'individual'].includes(K.type)) bad.push('النوع');
  if (!(Number(K.pax) >= 1)) bad.push('العدد');
  if (!ymd(K.departure_date) || !ymd(K.return_date) || ymd(K.return_date) === ymd(K.departure_date)) bad.push('التواريخ');
  if (!['3', '4', '5'].includes(String(K.package_class))) bad.push('مستوى الرحلة');
  if (!String(K.file_code || '').trim()) bad.push('رقم الملف');
  if (!K.transporter_company_id) bad.push('شركة النقل');
  const pid = (p: any) => p && Number(p.id) > 0;
  if (!pid(G.dep?.from) || !pid(G.dep?.to) || !pid(G.ret?.from) || !pid(G.ret?.to)) bad.push('المنافذ (لازم تتربط بأرقام البوابة)');
  const hotels = Array.isArray(G.hotels) ? G.hotels.slice(0, 6) : [];
  if (!hotels.length || hotels.some((h: any) => !(Number(h.hotel_id) > 0) || !(Number(h.city_id) > 0) || !ymd(h.in) || !ymd(h.out))) bad.push('الفنادق (لازم تتربط بأرقام البوابة + تواريخ)');
  if (bad.length) return fail('validate', 'ناقص/غلط: ' + bad.join('، '));
  const force = String(b.force || ''), from = DSTEPS.includes(String(b.from || '')) ? String(b.from) : '';
  let pkg = Number(b.pkg_id || 0);
  // 2) الملكية ومنع التكرار
  if (pkg) {
    const own = (await rpc('eu_draft_find', { p_acc: id, p_pkg: pkg, p_dkey: null })).data;
    if (!own || own.deleted) return fail('owner', 'الرحلة دي مش مسودة من عندنا (أو اتحذفت)');
    if (dkey && own.dkey && own.dkey !== dkey) return fail('owner', 'رقم المسودة مش مطابق');
  } else if (dkey) {
    const own = (await rpc('eu_draft_find', { p_acc: id, p_pkg: null, p_dkey: dkey })).data;
    if (own && !own.deleted) return fail('dup', 'المسودة دي اترفعت قبل كده على البوابة برقم ' + own.pkg + ' — كمّل عليها أو احذفها الأول', { pkg_id: own.pkg, name: own.name });
  }
  const S = await dSession(id, String(b.season || '')); if (S.err) return fail('login', S.err === 'locked' ? 'آخر دخول فشل — الدخول مقفول لحماية الحساب' : 'تعذّر الدخول (' + S.err + ')');
  const log = (step: string, r: any, extra: any = {}) => rpc('eu_draft_log', { p: { acc: id, pkg: pkg || null, dkey, name, act: 'draft_create', step, http: r?.st ?? null, ok: !!extra.ok, msg: extra.msg ?? (extra.ok ? 'ok' : pmsg(r)), by } });
  const send = async (step: string, path: string, body: any, form?: FormData) => {
    const r = await wpost(path, S.jar, S.H, body, form); await sleep(700);
    const good = ok2(r), f = isForce(r), msg = f ? clean(r.j?.message) : good ? clean(r.j?.message || 'ok') : pmsg(r);
    await log(step, r, { ok: good, msg: (f ? 'force: ' : '') + msg });
    steps.push({ step, st: r.st, ok: good, msg });
    return { r, good, f, msg };
  };
  const byName = async () => rowsOf((await S.g('/api/packages?' + qs({ keyword: name, page: 1 }) + '&status%5B%5D=not_send')).j).filter((x: any) => String(x?.name || '').trim() === name && (!x.status || notSend(String(x.status))));
  // 3) basic + find
  if (!pkg) {
    if (from && from !== 'basic') return fail('owner', 'مفيش رقم رحلة للمتابعة');
    const pre = await byName(); if (pre.length) return fail('basic', 'فيه رحلة «لم يتم التوجيه» على البوابة بنفس الاسم (' + pre.map((x: any) => x.id).slice(0, 3).join('، ') + ') — غيّر الاسم أو احذفها');
    const pk = { type: K.type, file_code: String(K.file_code), package_name: name, transporter_company_id: K.transporter_company_id, pax: String(Number(K.pax)), transportation_type: String(K.transportation_type || ''), departure_date: ymd(K.departure_date), return_date: ymd(K.return_date), package_class: Number(K.package_class), force: force === 'basic' ? 1 : 0 };
    const x = await send('basic', '/api/packages/basic', { package: pk });
    if (x.f) return { ok: false, need_force: { step: 'basic', message: x.msg }, steps };
    if (!x.good) return fail('basic', x.msg, { http: x.r.st });
    const raw = [x.r.j?.id, x.r.j?.data?.id, x.r.j?.package?.id, x.r.j?.data?.package?.id].map(Number).find((v) => v > 0);
    let cand: any[] = []; if (!raw) { cand = await byName(); if (!cand.length) { await sleep(1500); cand = await byName(); } }
    pkg = raw || Math.max(0, ...cand.map((c: any) => Number(c.id) || 0));
    await log('find', { st: pkg ? 200 : 404 }, { ok: !!pkg, msg: pkg ? (raw ? 'من الرد' : 'بالبحث' + (cand.length > 1 ? ' (' + cand.length + ' نتايج — أكبر رقم)' : '')) : 'ما لقيناش الرقم' });
    steps.push({ step: 'find', st: pkg ? 200 : 404, ok: !!pkg, msg: pkg ? String(pkg) : 'ما لقيناش الرقم' });
    if (!pkg) return fail('find', 'الرحلة اتعملت لكن ما لقيناش رقمها في «لم يتم التوجيه» — راجعها على البوابة');
  }
  const after = (s: string) => !from || DSTEPS.indexOf(s) >= DSTEPS.indexOf(from);
  const F = (s: string) => force === s ? { force: 1 } : {};
  const left = () => 125000 - (Date.now() - t0);
  const stop = (s: string) => fail(s, 'الوقت خلص — دوس «كمّل» من نفس الخطوة', { pkg_id: pkg, name, resume: s });
  // 4) مسار الرحلة
  const depEnd = dt0(G.dep.date || K.departure_date);
  if (after('segments')) {
    if (left() < 30000) return stop('segments');
    const segs: Record<string, any> = {}; let n = 0, last = '';
    const ext = (kind: 'departure' | 'return', o: any) => { const d = dt0(o.date || (kind === 'departure' ? K.departure_date : K.return_date)); n++; segs['seg_' + n] = { id: 'seg_' + n, type: 'external', typeid: 1, trip_segment_type_id: 1, trans_segment_type: kind, start_date: d, end_date: d, ord: n, lastEndDate: last || d, details: { from_port: o.from, to_port: o.to, rounded: false, static: false, room_type: 'room' } }; last = d; };
    ext('departure', G.dep);
    for (const h of hotels) {
      const j = (await S.g('/api/hotels/list?' + qs({ city_id: Number(h.city_id), hotel_start_date: ymd(h.in), hotel_end_date: ymd(h.out), pax: Number(K.pax), package_id: pkg, file_code: String(K.file_code), package_departure_date: ymd(K.departure_date), package_return_date: ymd(K.return_date) }))).j;
      const opt = rowsOf(j).find((o: any) => Number((o?.hotel || o)?.id) === Number(h.hotel_id));
      if (!opt) { steps.push({ step: 'segments', st: 0, ok: false, msg: 'الفندق ' + h.hotel_id + ' مش متاح' }); return fail('segments', 'الفندق (' + clean(h.name || h.hotel_id) + ') مش متاح على البوابة في التواريخ دي', { pkg_id: pkg, name }); }
      const ht = opt.hotel || opt, acc = Math.min(5, Math.max(1, Number(h.acc) || 4)), a = dt0(h.in), e = dt0(h.out);
      n++; segs['seg_' + n] = { id: 'seg_' + n, type: 'hotel', typeid: 3, trip_segment_type_id: 3, start_date: a, end_date: e, ord: n, lastEndDate: last, details: { city_id: Number(h.city_id), area_id: ht?.area?.id ?? h.area_id ?? null, area_name: nm(ht?.area), hotel: ht, accommodation_type: acc, rooms: Math.ceil(Number(K.pax) / acc), nightsCount: Math.round((Date.parse(ymd(h.out)) - Date.parse(ymd(h.in))) / 86400000), attraction: false, attraction_id: null, room_type: 'room', ...(typeof h.brn === 'string' && BRN_RX.test(h.brn) ? { brn: h.brn } : {}) } };
      last = e;
    }
    ext('return', G.ret);
    const x = await send('segments', '/api/packages/' + pkg + '/basic-segments', { segments: segs, ...F('segments') });
    if (x.f) return { ok: false, need_force: { step: 'segments', message: x.msg }, pkg_id: pkg, name, steps };
    if (!x.good) return fail('segments', x.msg, { pkg_id: pkg, name, http: x.r.st });
  }
  // 5) النقل الداخلي (لو متحدد)
  const T = P.trans || null;
  if (after('transportation') && T && T.company_id) {
    if (left() < 25000) return stop('transportation');
    const L = rowsOf((await S.g('/api/packages/transporters/list?' + qs({ pax: Number(K.pax), trans_arrival_date: ymd(depEnd), package_id: pkg }))).j);
    const tr = L.find((t: any) => String(t.transporter_id ?? t.id) === String(T.company_id)), vh = tr && (tr.vehicles || []).find((v: any) => String(v.vehicle_id ?? v.id) === String(T.vehicle_id));
    if (!vh) return fail('transportation', 'شركة النقل/المركبة مش متاحة على البوابة للتاريخ والعدد ده', { pkg_id: pkg, name });
    const avail = Number(vh.vehicle_total_availability ?? 0), seats = Math.max(0, Math.min(Number(T.seats) || 0, avail || Number(T.seats) || 0));
    // (wtg-855w) BRN من المعالج بنفس شكل أمثلة المالك (MQM…:…) لو موجود وصالح، وإلا القديم (رقم الرحلة + عشوائي)
    const brn = typeof T.brn === 'string' && BRN_RX.test(T.brn) ? T.brn : pkg + '-' + (Date.now().toString(36) + Math.floor(Math.random() * 1296).toString(36)).toUpperCase();
    const x = await send('transportation', '/api/packages/' + pkg + '/basic-transportation', { company_id: tr.transporter_id ?? tr.id, trans_type: vh.vehicle_id ?? vh.id, trans_count: seats, total_availablity: avail, brn, flight_date: depEnd, ...F('transportation') });
    if (x.f) return { ok: false, need_force: { step: 'transportation', message: x.msg }, pkg_id: pkg, name, steps };
    if (!x.good) return fail('transportation', x.msg, { pkg_id: pkg, name, http: x.r.st });
  }
  // 6) الأسعار
  if (after('prices')) {
    if (left() < 20000) return stop('prices');
    const R = P.prices || {}, nb = (v: unknown) => Number(v) || 0;
    const x = await send('prices', '/api/packages/' + pkg + '/basic-prices', { prices: { prog_per_pound: nb(R.prog_per_pound), ticket_per_pound: nb(R.ticket_per_pound), fees: nb(R.fees), individual_transfer: nb(R.individual_transfer), child_transfer: nb(R.child_transfer) }, ...F('prices') });
    if (x.f) return { ok: false, need_force: { step: 'prices', message: x.msg }, pkg_id: pkg, name, steps };
    if (!x.good) return fail('prices', x.msg, { pkg_id: pkg, name, http: x.r.st });
  }
  // 7) المرفقات (اختياري — مقفول افتراضياً): PDF بس، 3 ملفات × 5MB بالكتير
  const AT = b?.opts?.att === true && Array.isArray(P.att) ? P.att.filter((a: any) => a && typeof a.b64 === 'string' && a.b64.length).slice(0, 3) : [];
  if (after('attachments') && AT.length) {
    if (left() < 30000) return stop('attachments');
    const list: any[] = [];
    for (const a of AT) {
      let bytes: Uint8Array; try { bytes = Uint8Array.from(atob(a.b64), (c) => c.charCodeAt(0)); } catch { return fail('attachments', 'ملف مش سليم: ' + clean(a.name), { pkg_id: pkg, name }); }
      if (bytes.length > 5 * 1024 * 1024 || String.fromCharCode(...bytes.slice(0, 5)) !== '%PDF-') return fail('attachments', 'المرفق لازم PDF أقل من 5MB: ' + clean(a.name), { pkg_id: pkg, name });
      const fd = new FormData(); fd.append('file', new Blob([bytes], { type: 'application/pdf' }), String(a.name || 'file.pdf').replace(/[^\w.\-]+/g, '_').slice(0, 60));
      const u = await wpost('/api/packages/files', S.jar, S.H, null, fd); await sleep(700);
      const j = u.j, path = typeof j === 'string' ? j : (j?.data && typeof j.data === 'string' ? j.data : j?.url || j?.path || j?.file || j?.link || j?.data?.url || j?.data?.path || j?.data?.file || j?.data?.link || (!j && u.text && u.text.length < 400 ? u.text.trim() : ''));
      const good = ok2(u) && !!path; await log('attachments', u, { ok: good, msg: good ? 'upload ok' : 'upload: ' + pmsg(u) });
      if (!good) { steps.push({ step: 'attachments', st: u.st, ok: false, msg: pmsg(u) }); return fail('attachments', 'رفع الملف فشل: ' + pmsg(u), { pkg_id: pkg, name, http: u.st }); }
      list.push({ path, name: String(a.name || 'file.pdf').slice(0, 80), type: a.type === 'shatell_bus' ? 'shatell_bus' : 'tickets', size: Math.round(bytes.length / 1000) });
    }
    const x = await send('attachments', '/api/packages/' + pkg + '/basic-attachments', { attachments: list, ...F('attachments') });
    if (x.f) return { ok: false, need_force: { step: 'attachments', message: x.msg }, pkg_id: pkg, name, steps };
    if (!x.good) return fail('attachments', x.msg, { pkg_id: pkg, name, http: x.r.st });
  }
  // 8) المشرفين: من قائمة البوابة المتاحة للرحلة — بالرقم اللي اختاره المستخدم، أو رقم الهوية، أو الاسم لو وحيد
  const SU = Array.isArray(P.sups) ? P.sups.filter((s: any) => s && (s.name || s.emp_id)).slice(0, 10) : [];
  if (after('supervisors') && SU.length) {
    if (left() < 20000) return stop('supervisors');
    const av = rowsOf((await S.g('/api/packages/' + pkg + '/available-supervisors')).j);
    const pick: any[] = [], list: any[] = [];
    SU.forEach((s: any, i: number) => {
      let m = s.emp_id != null && s.emp_id !== '' ? av.filter((a: any) => String(a.empId) === String(s.emp_id)) : [];
      if (!m.length && s.nid) m = av.filter((a: any) => String(a.identityNumber || '') === String(s.nid));
      if (!m.length) m = av.filter((a: any) => normAr(a.employeeName) === normAr(s.name));
      if (m.length !== 1) { pick.push({ i, name: clean(s.name), n: m.length }); return; }
      const a = m[0];
      if (s.reception && !(Number(s.parent) > 0)) { pick.push({ i, name: clean(s.name), parent: true }); return; }
      list.push({ supervisor_id: a.empId, supervisor_company_id: a.companyID ?? null, is_reception: s.reception ? 1 : 0, parent_package: s.reception ? Number(s.parent) : null, supervisor: { employeeName: a.employeeName, identityNumber: a.identityNumber } });
    });
    if (pick.length) return fail('supervisors', 'فيه مشرفين محتاجين اختيار من قائمة البوابة', { pkg_id: pkg, name, resume: 'supervisors', pick, choices: av.slice(0, 300).map((a: any) => ({ id: a.empId, name: clean(a.employeeName) })) });
    const x = await send('supervisors', '/api/packages/' + pkg + '/basic-supervisors', { supervisors: list, ...F('supervisors') });
    if (x.f) return { ok: false, need_force: { step: 'supervisors', message: x.msg }, pkg_id: pkg, name, steps };
    if (!x.good) return fail('supervisors', x.msg, { pkg_id: pkg, name, http: x.r.st });
  }
  // 9) ملاحظات
  const notes = String(P.notes || '').slice(0, 2000);
  if (after('notes') && notes.trim()) {
    const x = await send('notes', '/api/packages/' + pkg + '/basic-notes', { notes, ...F('notes') });
    if (x.f) return { ok: false, need_force: { step: 'notes', message: x.msg }, pkg_id: pkg, name, steps };
    if (!x.good) return fail('notes', x.msg, { pkg_id: pkg, name, http: x.r.st });
  }
  // 10) فحص البوابة
  const c = await S.g('/api/packages/' + pkg + '/checks-v2');
  return { ok: true, pkg_id: pkg, name, steps, checks: c.st === 200 ? cleanChecks(c.j) : null, checks_st: c.st, ms: Date.now() - t0 };
}

async function dChecks(id: number, b: any) {
  const pkg = Number(b.pkg_id || 0); if (!pkg) return { ok: false, err: 'pkg' };
  const S = await dSession(id, String(b.season || '')); if (S.err) return { ok: false, err: S.err };
  const st = await pkgStatus(S, pkg), c = await S.g('/api/packages/' + pkg + '/checks-v2');
  return { ok: c.st === 200, pkg_id: pkg, status: clean(st.status), checks: c.st === 200 ? cleanChecks(c.j) : null, st: c.st, msg: c.st === 200 ? '' : pmsg(c) };
}

async function dDelete(id: number, b: any, by: string) {
  const pkg = Number(b.pkg_id || 0); if (!pkg) return { ok: false, err: 'pkg' };
  const own = (await rpc('eu_draft_find', { p_acc: id, p_pkg: pkg, p_dkey: null })).data;
  if (!own || own.deleted) return { ok: false, msg: 'الرحلة دي مش مسودة من عندنا (أو اتحذفت قبل كده) — الحذف من هنا للمسودات اللي اترفعت من البرنامج بس' };
  if (String(b.confirm_name || '').trim() !== String(own.name || '').trim()) return { ok: false, msg: 'اسم الرحلة للتأكيد مش مطابق' };
  const S = await dSession(id, String(b.season || '')); if (S.err) return { ok: false, err: S.err };
  const st = await pkgStatus(S, pkg);
  if (st.st !== 200) return { ok: false, msg: 'تعذّر قراءة الرحلة من البوابة (' + st.st + ')' };
  if (!notSend(st.status)) return { ok: false, msg: 'الحالة «' + clean(st.status) + '» — الحذف للمسودات «لم يتم التوجيه» بس' };
  if (st.name && st.name.trim() !== String(own.name).trim()) return { ok: false, msg: 'اسم الرحلة على البوابة اتغير — راجعها يدوي' };
  const r = await wpost('/api/packages/delete/' + pkg, S.jar, S.H, {});
  const good = ok2(r);
  await rpc('eu_draft_log', { p: { acc: id, pkg, dkey: own.dkey || null, name: own.name, act: 'draft_delete', step: 'delete', http: r.st, ok: good, msg: good ? clean(r.j?.message || 'ok') : pmsg(r), by } });
  return { ok: good, pkg_id: pkg, msg: good ? clean(r.j?.message || 'اتحذفت') : pmsg(r), http: r.st };
}

async function draftRoute(req: Request, b: any) {
  const auth = req.headers.get('authorization') || '';
  if (!/^Bearer .{20,}/.test(auth)) return json({ error: 'auth' }, 401);
  const okr = await rpc('eu_draft_ok', {}, auth);
  if (!okr.ok || okr.data !== true) return json({ error: 'لا تملك صلاحية «رفع مسودة على البوابة» (أو الميزة موقوفة)' }, 403);
  const id = Number(b.id || 0); if (!id) return json({ error: 'id' }, 400);
  const write = b.action === 'draft_create' || b.action === 'draft_delete';
  if (write) {   // الموافقة التانية: p2.eu_draft_live = true صريحة (من القاعدة بموافقة المالك)
    const lv = await rpc('eu_draft_live', {});
    if (!lv.ok || lv.data !== true) return json({ error: 'live', msg: 'الرفع على البوابة لسه مقفول (p2.eu_draft_live) — محتاج موافقة المالك' }, 403);
  }
  const by = jwtUser(auth);
  try {
    if (b.action === 'lookup') return json(await dLookup(id, b.q || {}, String(b.season || '')));
    if (b.action === 'draft_checks') return json(await dChecks(id, b));
    if (b.action === 'draft_create') return json(await dCreate(id, b, by));
    if (b.action === 'draft_delete') return json(await dDelete(id, b, by));
  } catch (e) { return json({ ok: false, err: String((e as Error)?.message || e).slice(0, 80) }, 500); }
  return json({ error: 'action' }, 400);
}


Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  let b: any = {}; try { b = await req.json(); } catch { /* */ }
  // (V4.839 / 589) المزامنة التلقائية: pg_cron ⇒ eu_auto_fire ⇒ هنا بسر داخلي — القاعدة هي اللي بتقرر المستحق (ساعات العمل + الفترة)
  if (b.action === 'auto') {
    const due = await rpc('eu_auto_due', { p_sec: String(b.sec || '') });
    if (!due.ok || !due.data?.ok) return json({ error: 'auth' }, 401);
    const ids: number[] = Array.isArray(due.data.ids) ? due.data.ids : [];
    if (!ids.length) return json({ ok: true, idle: true });
    return json({ ok: true, id: ids[0], r: await sync(Number(ids[0]), { auto: true }) });
  }
  // (V4.849 · 598) أوامر المسودة: برمز المستخدم بس (مش توكن الـworkflow) + eu_draft_ok (+ eu_draft_live للكتابة)
  if (['lookup', 'draft_create', 'draft_checks', 'draft_delete'].includes(b.action)) return await draftRoute(req, b);
  const t = req.headers.get('x-eu-tok') || '';
  let viaWf = false;
  if (TTOK.length >= 32 && t === TTOK) viaWf = true;
  else {
    const auth = req.headers.get('authorization') || '';
    if (!/^Bearer .{20,}/.test(auth)) return json({ error: 'auth' }, 401);
    const usr = b.action === 'sync' || b.action === 'file';
    const r = await rpc(usr ? 'eu_sync_ok' : 'eu_acc_test_ok', {}, auth);
    if (!r.ok || r.data !== true) return json({ error: usr ? 'لا تملك صلاحية «بوابة العمرة»' : 'للمدير فقط' }, 403);
  }
  if (b.action === 'scan' && !viaWf) return json({ error: 'wf' }, 403);
  if (b.action === 'file') return await fileProxy(String(b.url || ''));
  if (b.action === 'scan') return json(await scan(b.hint));
  if (b.action === 'sync') { const id = Number(b.id || 0); if (!id) return json({ error: 'id' }, 400); return json(await sync(id, b.hint)); }
  if (b.action === 'test') {
    const id = Number(b.id || 0);
    if (!id && viaWf) { const l = await fetch(`${URL_}/rest/v1/eu_accounts?select=id&enabled=eq.true&order=id&limit=1`, { headers: { apikey: KEY, Authorization: `Bearer ${KEY}` } }).then((r) => r.json()).catch(() => []); if (l?.[0]?.id) return json(await test(l[0].id, b.hint)); return json({ ok: false, err: 'no-accounts' }); }
    if (!id) return json({ error: 'id' }, 400);
    return json(await test(id, b.hint));
  }
  return json({ error: 'action' }, 400);
});
