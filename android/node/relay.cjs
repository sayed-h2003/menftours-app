// (phone) وصلة بين playwright-core ومقبس DevTools بتاع الـWebView (نفس التطبيق بس) — 127.0.0.1 بسر عشوائي لكل مهمة، علشان أي تطبيق تاني على الموبايل ما يقدرش يوصلها.
//  وبترد بنفسها على أوامر «إدارة المتصفح» اللي الـWebView ما بيدعمهاش.
'use strict';
const http = require('http'), path = require('path'), crypto = require('crypto');
function start({ pw, key, upstream, strict = false, trace = false, log = () => {} }) {   // upstream: {socketPath} أو {port}
  const { ws: WS, wsServer: WSS } = require(path.join(pw, 'lib/utilsBundle.js'));
  const same = (a) => { const x = Buffer.from(String(a || '')), y = Buffer.from(key); return x.length === y.length && crypto.timingSafeEqual(x, y); };
  const conn = () => (upstream.socketPath ? { createConnection: () => require('net').connect({ path: upstream.socketPath }) } : {});
  const base = upstream.socketPath ? 'ws://localhost' : 'ws://127.0.0.1:' + upstream.port;
  const ver = () => new Promise((ok, no) => { http.get({ ...(upstream.socketPath ? { socketPath: upstream.socketPath } : { host: '127.0.0.1', port: upstream.port }), path: '/json/version', headers: { Host: 'localhost' } }, (r) => { let b = ''; r.on('data', (d) => { b += d; }); r.on('end', () => { try { ok(JSON.parse(b)); } catch (e) { no(e); } }); }).on('error', no); });
  const STUB = { 'Browser.setDownloadBehavior': {}, 'Browser.getWindowForTarget': { windowId: 1, bounds: {} }, 'Browser.setWindowBounds': {} };
  const DENY = new Set(['Target.createBrowserContext', 'Target.createTarget', 'Target.disposeBrowserContext', 'Browser.close']);
  const srv = http.createServer(async (q, r) => {
    if (!same(q.headers['x-smp-key'])) { r.writeHead(403); return r.end(); }
    try { const v = await ver(); r.writeHead(200, { 'Content-Type': 'application/json' }); r.end(JSON.stringify({ ...v, webSocketDebuggerUrl: `ws://127.0.0.1:${srv.address().port}/b` })); } catch (e) { log('ver ' + e.message); r.writeHead(502); r.end(); }
  });
  const wss = new WSS({ noServer: true, maxPayload: 256 << 20 });
  srv.on('upgrade', async (q, sock, head) => {
    if (!same(q.headers['x-smp-key'])) return sock.destroy();
    let up; try { const v = await ver(); up = new WS(base + (new URL(v.webSocketDebuggerUrl || 'ws://x/devtools/browser').pathname), { perMessageDeflate: false, maxPayload: 256 << 20, ...conn() }); } catch (e) { log('up ' + e.message); return sock.destroy(); }
    wss.handleUpgrade(q, sock, head, (c) => {
      const wait = [], names = new Map(); let open = false;
      c.on('message', (m) => {
        const s = m.toString(); let j; try { j = JSON.parse(s); } catch { return; }
        if (STUB[j.method]) return c.send(JSON.stringify({ id: j.id, sessionId: j.sessionId, result: STUB[j.method] }));
        if (DENY.has(j.method) || (strict && j.method === 'Page.printToPDF')) return c.send(JSON.stringify({ id: j.id, sessionId: j.sessionId, error: { code: -32000, message: 'Not supported' } }));
        if (trace) { names.set(j.id, j.method); if (names.size < 40) log('> ' + j.method); }
        open ? up.send(s) : wait.push(s);
      });
      up.on('open', () => { open = true; wait.splice(0).forEach((s) => up.send(s)); });
      up.on('message', (m) => { const s = m.toString(); if (trace && s.length < 4000 && /^\{"id":\d+,"error"|^\{"error"/.test(s)) log('cdp ' + (names.get(JSON.parse(s).id) || '?') + ' ' + s.slice(0, 160)); if (c.readyState === 1) c.send(s); });
      const end = () => { try { c.close(); } catch { /* */ } try { up.close(); } catch { /* */ } };
      up.on('close', end); up.on('error', (e) => { log('up ' + e.message); end(); }); c.on('close', end); c.on('error', end);
    });
  });
  return new Promise((ok, no) => { srv.on('error', no); srv.listen(0, '127.0.0.1', () => ok({ url: `http://127.0.0.1:${srv.address().port}`, close: () => srv.close() })); });
}
module.exports = { start };
