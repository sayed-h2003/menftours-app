#!/usr/bin/env node
// فحص شبكة لموقع البنك طبقة طبقة (تشخيص بس): DNS ⇒ TCP ⇒ TLS بأشكاله ⇒ هل الطرف التاني بيستلم بياناتنا (tcpdump) ⇒ مقارنة بموقع البنك العام.
//  من غير أي بيانات دخول ولا متصفح، وعدد اتصالات محدود (≈ 12). السجل عام ⇒ أزمنة وأكواد بس: لا عنوان ولا IP.
import dns from 'node:dns/promises'; import net from 'node:net'; import tls from 'node:tls'; import { spawn, execFileSync } from 'node:child_process'; import { pathToFileURL } from 'node:url';
const now = () => performance.now(), ms = (t) => Math.round(now() - t);
/** اتصال TCP، وبعده (اختياري) نبعت payload ونسجّل: فتح في كام · وصل رد؟ كام بايت · اتقفل؟ */
export function raw(ip, port, payload = null, wait = 7000) {
  return new Promise((res) => { const t = now(), r = { tcp: 'timeout', open: null, got: 0, first: null, end: 'silent' }; let s, k; const fin = () => { clearTimeout(k); try { s.destroy(); } catch { /* */ } res(r); };
    k = setTimeout(fin, wait); s = net.connect({ host: ip, port });
    s.once('connect', () => { r.tcp = 'ok'; r.open = ms(t); if (payload) s.write(payload); });
    s.on('data', (b) => { if (r.first == null) r.first = ms(t) - r.open; r.got += b.length; }); s.once('end', () => { r.end = 'closed'; fin(); });
    s.once('error', (e) => { if (r.tcp !== 'ok') r.tcp = e.code || 'err'; else r.end = e.code || 'err'; fin(); }); });
}
export function hello(ip, port, o, wait = 7000) {
  return new Promise((res) => { const t = now(); let s; const end = (v) => { clearTimeout(k); try { s.destroy(); } catch { /* */ } res({ v, ms: ms(t) }); }, k = setTimeout(() => end('timeout'), wait);
    try { s = tls.connect({ host: ip, port, rejectUnauthorized: false, ...o }); } catch (e) { return end(e.code || 'err'); }
    s.once('secureConnect', () => end('ok ' + s.getProtocol())); s.once('error', (e) => end(e.code || 'err')); });
}
/** ملخص الحزم: من غير عناوين. dir من المنفذ: البنك = مصدره port */
export function packets(txt, port) {
  const out = []; let t0 = null;
  for (const l of txt.split('\n')) { const m = l.match(/^(\d+\.\d+).*?ttl (\d+)/) || l.match(/^(\d+\.\d+)/); if (m) { out.push({ t: +m[1], ttl: m[2] ? +m[2] : null }); continue; }
    const p = out.at(-1), q = l.match(/\.(\d+) > \S+\.(\d+): Flags \[([^\]]+)\](.*)/); if (!p || !q || p.f) continue; p.in = +q[1] === port; p.f = q[3]; p.len = +((q[4].match(/length (\d+)/) || [])[1] || 0); p.ack = +((q[4].match(/ack (\d+)/) || [])[1] || 0); p.win = +((q[4].match(/win (\d+)/) || [])[1] || 0); }
  const a = out.filter((p) => p.f); if (!a.length) return { n: 0 }; t0 = a[0].t;
  const sent = a.filter((p) => !p.in && p.len > 0), inn = a.filter((p) => p.in);
  return { n: a.length, sent_data: sent.length, bytes: sent[0]?.len || 0, acked: inn.some((p) => !p.f.includes('S') && p.ack > 1), in_data: inn.reduce((s, p) => s + p.len, 0), rst_in: inn.some((p) => p.f.includes('R')),
    ttl_in: [...new Set(inn.map((p) => p.ttl))], trace: a.slice(0, 24).map((p) => `${(p.t - t0).toFixed(2)}s ${p.in ? '<' : '>'} ${p.f} ${p.len} w${p.win}`), synack_win: inn.find((p) => p.f === 'S.')?.win ?? null, win_opened: inn.some((p) => !p.f.includes('S') && p.win > 0) };
}
async function base() { if (process.env.BM_BASE) return process.env.BM_BASE; const h = { apikey: process.env.SB_KEY, Authorization: 'Bearer ' + process.env.SB_KEY };
  const r = await fetch(process.env.SB_URL + '/rest/v1/bm_cfg?select=base_url&id=eq.1', { headers: h }); const j = await r.json(); if (!j?.[0]?.base_url) throw new Error('no base ' + r.status); return j[0].base_url; }
async function main() {
  const u = new URL(await base()), host = u.hostname, port = +u.port || 443, L = (k, v) => console.log(k.padEnd(14) + JSON.stringify(v)); console.log('::add-mask::' + host);
  const via = async (srv) => { try { const r = new dns.Resolver({ timeout: 3000, tries: 1 }); if (srv) r.setServers([srv]); return (await r.resolve4(host)).sort(); } catch (e) { return e.code; } };
  const [a, g, c] = await Promise.all([via(), via('8.8.8.8'), via('1.1.1.1')]); const ip = (Array.isArray(a) ? a : g)[0]; for (const x of [a, g, c].flat()) if (net.isIP(x)) console.log('::add-mask::' + x);
  L('dns', { count: a.length, google_same: String(a) === String(g), cloudflare_same: String(a) === String(c) }); if (!ip) return;
  const pub = 'www.' + host.split('.').slice(/\.(com|gov|net|org)\.[a-z]{2}$/.test(host) ? -3 : -2).join('.'); let pip = ''; try { pip = (await dns.resolve4(pub))[0]; console.log('::add-mask::' + pip); } catch { /* */ }
  const [t1, t2] = [await raw(ip, port, null, 6000), await raw(ip, port, Buffer.from('GET / HTTP/1.0\r\n\r\n'), 6000)]; L('tcp_idle', t1); L('plain_on_tls', t2);
  // التقاط الحزم: موقع الشركات (استنى 30 ث: يمكن النافذة تفتح) والموقع العام للمقارنة. synack_win = 0 ⇒ الطرف التاني قبل الاتصال ومانع أي بيانات
  const cap = async (k, d, pt, o, wait) => { let td = null, buf = ''; if (process.platform === 'linux') { td = spawn('sudo', ['tcpdump', '-n', '-tt', '-v', '-l', '-i', 'any', 'host', d, 'and', 'port', String(pt)], { stdio: ['ignore', 'pipe', 'ignore'] }); td.stdout.on('data', (z) => { buf += z; }); await new Promise((r) => setTimeout(r, 2500)); }
    L(k + '_tls', await hello(d, pt, o, wait)); if (td) { await new Promise((r) => setTimeout(r, 800)); try { execFileSync('sudo', ['kill', String(td.pid)]); } catch { /* */ } L(k + '_packets', packets(buf, pt)); } };
  await Promise.all([cap('bank', ip, port, { servername: host }, 30000), pip ? cap('public', pip, 443, { servername: pub }, 8000) : null]);
  const [x, y, z, w] = await Promise.all([hello(ip, port, { servername: host, maxVersion: 'TLSv1.2', ecdhCurve: 'prime256v1' }), hello(ip, port, {}), raw(ip, 80, Buffer.from('GET / HTTP/1.0\r\nHost: ' + host + '\r\n\r\n')), pip ? raw(pip, 443, null, 3000) : null]);
  L('tls12_small', x); L('tls_no_sni', y); L('port80', z); L('public_tcp', w ? { tcp: w.tcp, open: w.open } : 'no-dns'); L('same_net', pip ? pip.split('.').slice(0, 2).join() === ip.split('.').slice(0, 2).join() : null);
  if (process.platform === 'linux') for (const [k, d, pt] of [['route_bank', ip, port], ['route_public', pip, 443]]) if (d) { try { const o = execFileSync('sudo', ['traceroute', '-T', '-p', String(pt), '-n', '-q', '1', '-w', '1', '-m', '24', d], { timeout: 30000 }).toString().split('\n').slice(1).filter(Boolean).map((l) => (l.match(/([\d.]+) ms/) || [])[1] || '*'); L(k, { hops: o.length, ms: o.join(' ') }); } catch { L(k, 'n/a'); } }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().then(() => process.exit(0), (e) => { console.log('fail ' + (e.code || e.name)); process.exit(1); });
