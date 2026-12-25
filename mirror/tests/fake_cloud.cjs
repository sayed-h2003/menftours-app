// Local Mirror — سحابة وهمية للاختبار (127.0.0.1 بس، بيانات مخترعة): صفحة غلاف + دالة «app» (?v=1 · ?pub=1 · الصفحة text/plain زي الحقيقية) + /rest/v1 ⇒ PostgREST بتاع القاعدة الوهمية
//   node fake_cloud.cjs --port 19900 --rest http://127.0.0.1:3902 --anon <jwt محلي> --html index_web.html [--ver 4.999] [--mode ok|down|slow|503|dbdown|nonet]
//   الأوضاع (0.3.4 — اختبار التلات حالات في Online.cs): ok · down = السحابة بتقفل الاتصال · slow = ترد بعد 9 ث (أطول من مهلة 5 ث) · 503 = كل الردود 503 (مشروع موقوف)
//     · dbdown = دالة app شغالة لكن /rest/v1 بيرد 503 PGRST001 (القاعدة واقعة) · nonet = كل حاجة واقعة ومعاها /_net (مفيش إنترنت)
//   /_net بيرد زي msftconnecttest (فحص «النت شغال؟») · GET /_mode?m=… بيغيّر الوضع وانت شغال · GET /_mode بيقراه
const http = require('node:http'), fs = require('node:fs'), zlib = require('node:zlib');
const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : d; };
const port = +arg('port', 19900), rest = new URL(arg('rest', 'http://127.0.0.1:3902')), anon = arg('anon', ''), self = 'http://127.0.0.1:' + port;
let html = fs.readFileSync(arg('html', 'index_web.html'), 'utf8'); const rx = /var CLIENT_APP_VERSION = "([0-9.]+)"/, ver = arg('ver', rx.exec(html)[1]);
html = html.replace(rx, 'var CLIENT_APP_VERSION = "' + ver + '"').replace('<title>', () => '<script>window.__SUPA_PUB=' + JSON.stringify({ url: self, anon }) + ';window.__AS_EXEC__="";</script><title>');
const gz = zlib.gzipSync(html), seen = {}; let mode = arg('mode', 'ok');
http.createServer((q, s) => {
  const u = new URL(q.url, self), cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' }; seen[u.pathname] = (seen[u.pathname] || 0) + 1;
  if (u.pathname === '/_mode') { if (u.searchParams.has('m')) mode = u.searchParams.get('m'); s.writeHead(200, cors); return s.end(JSON.stringify({ mode })); }
  if (mode === 'nonet') return q.socket.destroy();
  if (u.pathname === '/_net') { s.writeHead(200, { ...cors, 'Content-Type': 'text/plain' }); return s.end('Microsoft Connect Test'); }
  if (mode === 'down') return q.socket.destroy();
  if (mode === 'slow') return setTimeout(() => { s.writeHead(200, cors); s.end('{}'); }, 9000);
  if (mode === '503') { s.writeHead(503, { ...cors, 'Content-Type': 'application/json' }); return s.end('{"message":"Service Unavailable"}'); }
  if (mode === 'dbdown' && u.pathname.startsWith('/rest/v1/')) { s.writeHead(503, { ...cors, 'Content-Type': 'application/json' }); return s.end('{"code":"PGRST001","message":"Database connection error. Retrying the connection."}'); }
  if (q.method === 'OPTIONS') { s.writeHead(204, cors); return s.end(); }
  if (u.pathname === '/_seen') { s.writeHead(200, cors); return s.end(JSON.stringify(seen)); }
  if (u.pathname === '/umrah/') { s.writeHead(200, { ...cors, 'Content-Type': 'text/html; charset=utf-8' });
    return s.end(`<!doctype html><title>online</title><h1 id="online" style="font-family:sans-serif">البرنامج الأونلاين (سحابة تجريبية)</h1><script>var F='${self}/functions/v1/app'</script>`); }
  if (u.pathname === '/functions/v1/app') {
    if (u.searchParams.has('v')) { s.writeHead(200, { ...cors, 'Content-Type': 'application/json' }); return s.end(JSON.stringify({ v: ver, min: '' })); }
    if (u.searchParams.has('pub')) { s.writeHead(200, { ...cors, 'Content-Type': 'application/json' }); return s.end(JSON.stringify({ url: self, anon })); }
    s.writeHead(200, { ...cors, 'Content-Type': 'text/plain; charset=utf-8', 'Content-Encoding': 'gzip' }); return s.end(gz);
  }
  if (u.pathname.startsWith('/rest/v1/')) {
    const p = http.request({ host: rest.hostname, port: rest.port, method: q.method, path: u.pathname.slice(8) + u.search, headers: { ...q.headers, host: rest.host } }, r => { const h = { ...r.headers, ...cors }; if (q.method === 'HEAD') { delete h['transfer-encoding']; h['content-length'] = '0'; } s.writeHead(r.statusCode, h); r.pipe(s); });
    p.on('error', () => { s.writeHead(502, cors); s.end('{}'); }); return q.pipe(p);
  }
  s.writeHead(404, cors); s.end();
}).listen(port, '127.0.0.1', () => console.log('FAKE CLOUD ' + self));
