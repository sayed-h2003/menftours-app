// (942) مسار طلبات موقع الضرائب: مباشر لو الموقع بيردّ على السيرفر، وإلا عن طريق جهاز المكتب (eta_rel · برنامج ويندوز 0.4.9 EtaRelay.cs).
//  الطريق بيتحدد مرة لكل تشغيل قبل أي طلب (فحص GET علني ≤ 6 ث) ومش بيتبدّل في النص — الجلسة كلها من مكان واحد، وطلب كتابة عمره ما بيتبعت من الطريقين.
type RpcFn = (fn: string, b: unknown) => Promise<any>;
export const ETA_RE = /^https:\/\/([a-z0-9-]+\.)+eta\.gov\.eg(\/|$)/;
const PROBE = 'https://id.eta.gov.eg/.well-known/openid-configuration', PROBE_MS = 6000;
const b64 = (u: Uint8Array) => { let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s); };
const unb64 = (s: string) => Uint8Array.from(atob(s || ''), (c) => c.charCodeAt(0));
export function makeEtaFetch(f0: (u: any, i?: any) => Promise<Response>, rpc: RpcFn, now = () => Date.now(), sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))) {
  let route = '', pend: Promise<string> | null = null;
  async function pick(): Promise<string> {
    const r = await rpc('eta_rel_route', {}).catch(() => null);
    if (!r || r.alive !== true) return 'direct';
    const ac = new AbortController(), tm = setTimeout(() => ac.abort(), PROBE_MS);
    try { const x = await f0(PROBE, { redirect: 'manual', signal: ac.signal }); await x.body?.cancel?.(); return x.status > 0 && x.status < 500 ? 'direct' : 'pc'; } catch { return 'pc'; } finally { clearTimeout(tm); }
  }
  async function viaPc(u: string, i: any): Promise<Response> {
    const h: [string, string][] = []; new Headers(i?.headers || {}).forEach((v, k) => h.push([k, v]));
    const body = i?.body == null ? null : typeof i.body === 'string' ? b64(new TextEncoder().encode(i.body)) : b64(new Uint8Array(await new Response(i.body).arrayBuffer()));
    const p = await rpc('eta_rel_put', { p_req: { u, m: String(i?.method || 'GET').toUpperCase(), h, b: body } });
    if (!p || p.ok !== true) throw new TypeError('eta relay: ' + String(p?.err || 'put').slice(0, 40));
    const t0 = now(); let bad = 0;
    while (now() - t0 < 32000) {
      if (i?.signal?.aborted) throw new DOMException('aborted', 'AbortError');
      const g = await rpc('eta_rel_get', { p_id: p.id, p_ms: 4000 });
      if (g?.ok === true) {
        const x = g.res || {}; if (!(x.st >= 200 && x.st < 600)) throw new TypeError('eta relay: ' + String(x.err || 'net').slice(0, 60));
        const hs = new Headers(); const ck: string[] = [];
        for (const [k, v] of x.h || []) { if (/^set-cookie$/i.test(k)) ck.push(v); else { try { hs.append(k, v); } catch { /* */ } } }
        const R = new Response(x.st === 204 || x.st === 205 || x.st === 304 ? null : unb64(x.b), { status: x.st, headers: hs });
        Object.defineProperty(R.headers, 'getSetCookie', { value: () => ck });
        return R;
      }
      if (g?.wait !== true && (g?.err === 'gone' || ++bad > 2)) throw new TypeError('eta relay: ' + String(g?.err || 'get').slice(0, 40));
      if (g?.wait !== true) await sleep(300);
    }
    throw new TypeError('eta relay: timeout');
  }
  const fn = async (u: any, i?: any): Promise<Response> => {
    const url = String(u); if (!ETA_RE.test(url)) return f0(u, i);
    if (!route) { pend ||= pick().finally(() => { pend = null; }); route = await pend; }
    return route === 'pc' ? viaPc(url, i) : f0(u, i);
  };
  return Object.assign(fn, { route: () => route });
}
