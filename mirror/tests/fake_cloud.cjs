// Local Mirror — سحابة وهمية للاختبار (127.0.0.1 بس، بيانات مخترعة): صفحة غلاف + دالة «app» (?v=1 · ?pub=1 · الصفحة text/plain زي الحقيقية) + /rest/v1 ⇒ PostgREST بتاع القاعدة الوهمية
//   node fake_cloud.cjs --port 19900 --rest http://127.0.0.1:3902 --anon <jwt محلي> --html index_web.html [--ver 4.999]
const http = require('node:http'), fs = require('node:fs'), zlib = require('node:zlib');
const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : d; };
const port = +arg('port', 19900), rest = new URL(arg('rest', 'http://127.0.0.1:3902')), anon = arg('anon', ''), self = 'http://127.0.0.1:' + port;
let html = fs.readFileSync(arg('html', 'index_web.html'), 'utf8'); const rx = /var CLIENT_APP_VERSION = "([0-9.]+)"/, ver = arg('ver', rx.exec(html)[1]);
html = html.replace(rx, 'var CLIENT_APP_VERSION = "' + ver + '"').replace('<title>', () => '<script>window.__SUPA_PUB=' + JSON.stringify({ url: self, anon }) + ';window.__AS_EXEC__="";</script><title>');
const gz = zlib.gzipSync(html), seen = {};
http.createServer((q, s) => {
  const u = new URL(q.url, self), cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' }; seen[u.pathname] = (seen[u.pathname] || 0) + 1;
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
    const p = http.request({ host: rest.hostname, port: rest.port, method: q.method, path: u.pathname.slice(8) + u.search, headers: { ...q.headers, host: rest.host } }, r => { s.writeHead(r.statusCode, { ...r.headers, ...cors }); r.pipe(s); });
    p.on('error', () => { s.writeHead(502, cors); s.end('{}'); }); return q.pipe(p);
  }
  s.writeHead(404, cors); s.end();
}).listen(port, '127.0.0.1', () => console.log('FAKE CLOUD ' + self));
