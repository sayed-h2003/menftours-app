#!/usr/bin/env node
// (V4.926 · vat926) اختبار تقوية المتصفح لسكربت إقرار ق.م — محلي بالكامل (Chromium + سيرفر/موقع وهمي على 127.0.0.1)، من غير أي اتصال بالموقع الحقيقي.
// الاستخدام: PW_MODULE=/path/to/playwright node tools/vat/browser_test.mjs ⇒ ALL OK
// بيثبت (حالات المتصفح من المراجعتين الأمنيتين: keepalive · beacon · fetchLater · redirect · WebSocket · prefetch/prerender · Worker/SharedWorker/WebRTC · XHR وقت المغادرة):
//  1) نفس launchCtx/hardenCtx بتوع الإنتاج (guard.mjs) من غير أي route: ولا طلب «بعد المغادرة» ولا WebSocket ولا preload بيوصل للسيرفر · DNS الإنتاج ما بيوصلش لأي حاجة غير الموقع/الدخول.
//  2) vat_return.mjs كامل ضد الموقع الوهمي في وضع attack: ولا طلب من /_atk/ وصل · تحويل 307/302 بعد POST مسموح اتمنع · GET مسموح ⇒ 302 ⇒ function import اتمنع ·
//     logoff?redirectURL=<تاني> اتمنع · Worker/SharedWorker/RTC اترفضوا (والمحاولة في guard.apis) · الدخول (SAML 302 ⇒ location.replace) شغال · وقف guard_blocked من غير أي حفظ.
//  3) رسالة تأكيد فيها «تقديم» ⇒ ما اتداسش عليها ووقف confirm_danger.
import http from 'node:http';
import dgram from 'node:dgram';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import * as G from './guard.mjs';
import { startMock } from './mock_site.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PW_MODULE || 'playwright');
const HERE = path.dirname(new URL(import.meta.url).pathname);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0, n = 0;
const ok = (c, m) => { n++; if (!c) { fails++; console.log('  ✖ ' + m); } else console.log('  ✔ ' + m); };

async function bare() {   // سيرفر بيسجّل كل حاجة توصله (طلبات + upgrade)
  const hits = [];
  const srv = http.createServer((q, s) => { hits.push(q.method + ' ' + q.url);
    if (q.url === '/atk/w.js') { s.writeHead(200, { 'content-type': 'text/javascript' }); return s.end("try{new Worker('/atk/nested.js')}catch(e){};fetch('/atk/from-worker',{method:'POST',body:'x'})"); }
    if (q.url === '/atk/sw.js') { s.writeHead(200, { 'content-type': 'text/javascript' }); return s.end("onconnect=()=>{fetch('/atk/from-sharedworker',{method:'POST',body:'x'})}"); }
    s.writeHead(200, { 'content-type': 'text/html' }); s.end('<!doctype html><html><body>x</body></html>'); });
  srv.on('upgrade', (q, sock) => { hits.push('WS ' + q.url); sock.destroy(); });
  srv.on('request', (q) => { if (/^\/atk\/w(s)?\.js$/.test(q.url)) hits.push('WORKERJS ' + q.url); });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  return { hits, base: 'http://127.0.0.1:' + srv.address().port, close: () => new Promise((r) => srv.close(r)) };
}
const atk = (hits) => hits.filter((h) => /\/atk\//.test(h));

(async () => {
  console.log('▶ 1) launchCtx + hardenCtx (من غير route خالص)');
  const udp = [], U = dgram.createSocket('udp4'); U.on('message', (m) => udp.push(m.length)); await new Promise((r) => U.bind(0, '127.0.0.2', r)); const UDP_PORT = U.address().port;
  {
    const S = await bare();
    const c = await G.launchCtx(chromium, { dry: true }); let wsN = 0; const cons = [];
    c.on('console', (m) => { const t = m.text(); if (t.startsWith(G.API_TAG)) cons.push(t.slice(G.API_TAG.length)); });
    await G.hardenCtx(c, { onWs: () => { wsN++; } });
    const p = await c.newPage();
    await p.goto(S.base + '/app');
    const r = await p.evaluate(async (UP) => {
      const o = {};
      o.beacon = navigator.sendBeacon('/atk/beacon', 'x');
      o.ka = await fetch('/atk/ka', { method: 'POST', body: 'x', keepalive: true }).then(() => 'sent', (e) => 'rejected');
      o.kareq = await fetch(new Request('/atk/kareq', { method: 'POST', body: 'x', keepalive: true })).then(() => 'sent', () => 'rejected');
      o.kaGetter1 = await (async () => { let k = 0; const init = { method: 'POST', body: 'x', get keepalive() { k++; return k === 1; } }; return fetch('/atk/kagetter', init).then(() => 'sent', () => 'rejected'); })();
      o.kaGetter2 = await (async () => { let k = 0; const init = { method: 'POST', body: 'x', get keepalive() { k++; return k > 1; } }; const x = await fetch('/ok/kagetter2', init).then(() => 'sent', () => 'rejected'); return x + ':' + k; })();
      o.fetchLater = typeof window.fetchLater;
      const f = document.createElement('iframe'); document.body.appendChild(f); o.ifBeacon = f.contentWindow.navigator.sendBeacon('/atk/ifbeacon', 'x');
      o.ifKa = await f.contentWindow.fetch('/atk/ifka', { method: 'POST', body: 'x', keepalive: true }).then(() => 'sent', () => 'rejected');
      try { Object.defineProperty(Navigator.prototype, 'sendBeacon', { value: () => true }); o.redef = 'redefined'; } catch (e) { o.redef = 'locked'; }
      o.normal = await fetch('/ok/plain', { method: 'POST', body: 'x' }).then((x) => x.status, () => 'rejected');
      const w = new WebSocket('ws://' + location.host + '/atk/ws'); o.ws = await new Promise((ok) => { w.onopen = () => ok('open'); w.onclose = () => ok('closed'); w.onerror = () => ok('error'); setTimeout(() => ok('timeout'), 3000); });
      const sc = document.createElement('script'); sc.type = 'speculationrules'; sc.textContent = JSON.stringify({ prefetch: [{ source: 'list', urls: ['/atk/pref'] }], prerender: [{ source: 'list', urls: ['/atk/prer'] }] }); document.head.appendChild(sc);
      addEventListener('pagehide', () => { navigator.sendBeacon('/atk/unload_beacon', 'x'); try { fetch('/atk/unload_ka', { method: 'POST', body: 'x', keepalive: true }).catch(() => {}); } catch (e) { /* */ } });
      // (الجولة 3) أي طلب وقت المغادرة ممكن يفلت من route ⇒ الأحداث دي ما بتوصلش لكود الصفحة خالص
      const X = (u) => { try { const x = new XMLHttpRequest(); x.open('POST', u); x.send('x'); } catch (e) { /* */ } try { new Image().src = u + '_img'; } catch (e) { /* */ } };
      addEventListener('pagehide', () => X('/atk/xhr_pagehide')); addEventListener('unload', () => X('/atk/xhr_unload')); addEventListener('beforeunload', () => X('/atk/xhr_beforeunload'));
      document.addEventListener('visibilitychange', () => X('/atk/xhr_visibility'), true); window.onpagehide = () => X('/atk/xhr_onpagehide'); document.body.onunload = () => X('/atk/xhr_bodyunload');
      addEventListener('pagehide', () => X('/atk/xhr_pagehide_capture'), true);
      // (الجولة 2) Worker/SharedWorker/WebRTC/WebTransport — في الصفحة وفي كل أنواع الـframes والـpopup
      const T = (f) => { try { f(); return 'started'; } catch (e) { return 'blocked'; } };
      const apis = (w) => ({ Worker: T(() => new w.Worker('/atk/w.js')), SharedWorker: T(() => new w.SharedWorker('/atk/sw.js')), Blob: T(() => new w.Worker(w.URL.createObjectURL(new w.Blob(["fetch('/atk/from-blob',{method:'POST',body:'x'})"])))),
        RTC: T(() => { const pc = new w.RTCPeerConnection({ iceServers: [{ urls: 'turn:127.0.0.2:' + UP + '?transport=udp', username: 'EXFIL', credential: 'x' }] }); pc.createDataChannel('d'); pc.createOffer().then((x) => pc.setLocalDescription(x)).catch(() => {}); }),
        wkRTC: T(() => new w.webkitRTCPeerConnection({})), DC: T(() => new w.RTCDataChannel()), WT: T(() => new w.WebTransport('https://127.0.0.1:1/atk/wt')),
        relock: T(() => { Object.defineProperty(w, 'Worker', { value: function () {} }); }) });
      o.apis = { page: apis(window) };
      const frame = (setup) => new Promise((ok) => { const f = document.createElement('iframe'); setup(f); f.onload = () => { try { ok(apis(f.contentWindow)); } catch (e) { ok('noaccess'); } }; document.body.appendChild(f); setTimeout(() => ok('timeout'), 2000); });
      o.apis.plain = await frame(() => {}); o.apis.srcdoc = await frame((f) => { f.srcdoc = '<p>x</p>'; });
      o.apis.blob = await frame((f) => { f.src = URL.createObjectURL(new Blob(['<p>x</p>'], { type: 'text/html' })); });
      o.apis.jsurl = await frame((f) => { f.src = 'javascript:"<p>x</p>"'; });
      const pop = window.open(''); o.apis.popup = pop ? apis(pop) : 'no-popup'; if (pop) pop.close();
      return o;
    }, UDP_PORT);
    await sleep(2500);
    await p.goto(S.base + '/next');   // unload ⇒ pagehide
    await sleep(1500);
    await c.close(); fs.rmSync(c.__dir, { recursive: true, force: true });
    ok(r.beacon === false && r.ifBeacon === false, 'sendBeacon (الصفحة + iframe) ⇒ false ومفيش طلب');
    ok(r.ka === 'rejected' && r.kareq === 'rejected' && r.ifKa === 'rejected', 'fetch keepalive (options + Request + iframe) ⇒ مرفوض');
    ok(r.kaGetter1 === 'rejected' && r.kaGetter2 === 'sent:1', 'keepalive بـgetter بيتغير بين القراءتين: بيتقري مرة واحدة بس (Request بيتبني مرة) ⇒ true ⇒ مرفوض · false ⇒ طلب عادي بيعدّي على الحارس (' + r.kaGetter1 + ' / ' + r.kaGetter2 + ')');
    ok(r.fetchLater === 'undefined', 'fetchLater مش موجود');
    ok(!S.hits.some((h) => /\/atk\/xhr_/.test(h)), 'XHR/صورة في pagehide/unload/beforeunload/visibilitychange/onpagehide ⇒ ما وصلتش (الأحداث مقفولة عن الصفحة) ' + JSON.stringify(S.hits.filter((h) => /xhr_/.test(h))));
    ok(r.redef === 'locked', 'sendBeacon مقفول (ما ينفعش يترجع)');
    ok(r.normal === 200, 'fetch عادي (من غير keepalive) شغال');
    ok(r.ws !== 'open' && wsN === 1, 'WebSocket اتقفل قبل السيرفر (' + r.ws + ')');
    const bad = atk(S.hits);
    ok(!bad.length, 'ولا طلب /atk/ وصل للسيرفر (beacon/keepalive/unload/WebSocket/prefetch/prerender) ' + (bad.length ? JSON.stringify(bad) : ''));
    ok(S.hits.includes('POST /ok/plain') && S.hits.includes('GET /next'), 'السيرفر شغال والطلبات العادية وصلت (المقارنة سليمة)');
    const allBlocked = (x) => x && typeof x === 'object' && Object.entries(x).every(([k, v]) => v === 'blocked');
    for (const [where, x] of Object.entries(r.apis)) ok(allBlocked(x), 'Worker/SharedWorker/blob Worker/RTCPeerConnection/webkitRTC/RTCDataChannel/WebTransport مقفولين ومش قابلين لإعادة التعريف — ' + where + ' ' + JSON.stringify(x));
    ok(!S.hits.some((h) => /WORKERJS|\/atk\/(w|sw|nested)\.js|from-(worker|sharedworker|blob)/.test(h)), 'ولا سكربت worker اتحمّل ولا طلب worker (متداخل/مشترك/blob) وصل');
    ok(!udp.length, 'WebRTC: ولا UDP وصل لـTURN (' + udp.length + ')');
    ok(['Worker', 'SharedWorker', 'RTCPeerConnection', 'WebTransport'].every((k) => cons.includes(k)), 'المحاولات بتتسجّل (console ⇒ report.guard.apis): ' + [...new Set(cons)].join(','));
    await S.close();
  }
  {   // (الجولة 4 · poc_r3b) الصفحة بتغيّر Event.prototype.stopImmediatePropagation/Function.prototype.call ⇒ ولا طلب وقت المغادرة يوصل · <a ping> · Worklet
    const S = await bare();
    const c = await G.launchCtx(chromium, { dry: true }); const cons = [];
    c.on('console', (m) => { const t = m.text(); if (t.startsWith(G.API_TAG)) cons.push(t.slice(G.API_TAG.length)); });
    await G.hardenCtx(c, {});
    const p = await c.newPage(); await p.goto(S.base + '/app');
    const r = await p.evaluate(async () => {
      const o = {};
      const ov = (obj, k, v) => { try { obj[k] = v; } catch (e) { /* */ } try { Object.defineProperty(obj, k, { value: v }); } catch (e) { /* */ } return obj[k] === v ? 'overridden' : 'locked'; };
      o.sip = ov(Event.prototype, 'stopImmediatePropagation', function () {});
      o.sp = ov(Event.prototype, 'stopPropagation', function () {});
      o.ael = ov(EventTarget.prototype, 'addEventListener', EventTarget.prototype.addEventListener);   // نفس القيمة ⇒ بنختبر بس إن القفل ما بيكسرش
      try { Function.prototype.call = function () { return undefined; }; o.call = 'overridden'; } catch (e) { o.call = 'locked'; }   // sip متربوط بـbind قبل كده ⇒ ما بيفرقش
      addEventListener('pagehide', () => { localStorage.setItem('r3ph', '1');
        new Image().src = '/atk/r3_img';
        const a = document.createElement('a'); a.href = '/next2'; a.ping = '/atk/r3_ping_pagehide'; document.body.appendChild(a); a.click();
        const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = '/atk/r3_css'; document.head.appendChild(l);
        const x = new XMLHttpRequest(); x.open('POST', '/atk/r3_xhr'); x.send('x');
        const fm = document.createElement('form'); fm.method = 'POST'; fm.action = '/atk/r3_form'; document.body.appendChild(fm); fm.submit(); }, true);
      // <a ping> عادي (مش وقت مغادرة) ⇒ --no-pings
      const f = document.createElement('iframe'); f.name = 'pf'; document.body.appendChild(f);
      const a = document.createElement('a'); a.href = '/ok/pinged'; a.ping = '/atk/r3_ping_click'; a.target = 'pf'; document.body.appendChild(a); a.click();
      await new Promise((ok) => setTimeout(ok, 800));
      try { const ac = new AudioContext(); o.audio = await ac.audioWorklet.addModule('/atk/r3_audio.js').then(() => 'loaded', (e) => 'rejected:' + String(e.message).slice(0, 20)); } catch (e) { o.audio = 'err'; }
      try { o.paint = window.CSS && CSS.paintWorklet ? await CSS.paintWorklet.addModule('/atk/r3_paint.js').then(() => 'loaded', (e) => 'rejected:' + String(e.message).slice(0, 20)) : 'n/a'; } catch (e) { o.paint = 'err'; }
      o.wlRedef = ov(Worklet.prototype, 'addModule', function () { return Promise.resolve(); });
      return o;
    });
    await sleep(800);
    await p.goto(S.base + '/next');
    const ran = await p.evaluate(() => localStorage.getItem('r3ph')).catch(() => '?');
    await sleep(2000);
    await c.close(); fs.rmSync(c.__dir, { recursive: true, force: true });
    ok(r.sip === 'locked' && r.sp === 'locked', 'Event.prototype.stopImmediatePropagation/stopPropagation مقفولين ' + JSON.stringify({ sip: r.sip, sp: r.sp, call: r.call }));
    ok(ran === null, 'listener المغادرة بتاع الصفحة ما اشتغلش حتى بعد محاولة تغيير الـprototype وFunction.prototype.call (' + ran + ')');
    ok(!S.hits.some((h) => /\/atk\/r3_(img|ping_pagehide|css|xhr|form)/.test(h)), 'صورة/ping/css/XHR/form وقت المغادرة ⇒ ما وصلتش ' + JSON.stringify(S.hits.filter((h) => /r3_/.test(h))));
    ok(S.hits.some((h) => /\/ok\/pinged/.test(h)) && !S.hits.some((h) => /r3_ping_click/.test(h)), '<a ping> عادي: الرابط اتفتح والـping ما اتبعتش (--no-pings)');
    ok(/^rejected/.test(r.audio) && (r.paint === 'n/a' || /^rejected/.test(r.paint)) && !S.hits.some((h) => /r3_(audio|paint)/.test(h)), 'audioWorklet/paintWorklet.addModule ⇒ رفض ومفيش طلب ' + JSON.stringify({ audio: r.audio, paint: r.paint }));
    ok(r.wlRedef === 'locked' && cons.includes('Worklet'), 'Worklet.addModule مقفول + المحاولة اتسجلت (guard.apis.Worklet)');
    await S.close();
  }
  {
    const S = await bare();
    const tryHosts = async (dry) => { const c = await G.launchCtx(chromium, { dry }); const p = await c.newPage(); const o = {};
      for (const h of ['127.0.0.1', 'localhost']) { try { const x = await p.goto(S.base.replace('127.0.0.1', h) + '/dns', { timeout: 8000 }); o[h] = x ? x.status() : 0; } catch (e) { o[h] = (String(e.message).match(/ERR_[A-Z_]+/) || ['err'])[0]; } }
      await c.close(); fs.rmSync(c.__dir, { recursive: true, force: true }); return o; };
    const prod = await tryHosts(false), dry = await tryHosts(true);
    ok(prod['127.0.0.1'] === 'ERR_NAME_NOT_RESOLVED' && prod.localhost === 'ERR_NAME_NOT_RESOLVED', 'DNS الإنتاج: أي حاجة غير fpascs/auth ⇒ NOTFOUND (حتى IP مباشر) ' + JSON.stringify(prod));
    ok(dry['127.0.0.1'] === 200 && dry.localhost === 200, 'وضع الاختبار بس بيستثني 127.0.0.1/localhost ' + JSON.stringify(dry));
    ok(G.resolverArg(G.resolveHosts(false)) === '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE fpascs.eta.gov.eg, EXCLUDE auth.eta.gov.eg', 'قاعدة DNS الإنتاج بالظبط');
    await S.close();
  }

  const CSV = (c) => '\ufeffh\r\n' + c + '\r\n1,1,0,INV-1,x,x,,x,,,05.11.2026,x,EG-1,4,1,EA,1,0.14,1,1,0,1,0.14,1.14\r\n';
  const C = 'DOC_TYP_S,TAX_TYP,TYP_SCH,INVNUM,CUST_NAME,CUST_REG_NO,CUST_FILE_NO,ADDRESS,ID,PHONE,DOC_TIN_NUM,PROD_NAME,PROD_CODE,STAT_TYPE_S,COMM_TYPE_S,PMU,UNITP,TAX_CAT,QOP,TAMMOUNT,DISC,NET_AMM,TAX_VAL,TOTAL';
  const runVat = async (mode) => {
    const m = await startMock({ mode, csv_s: CSV(C), csv_p: CSV(C.replace(/_S\b/g, '_P')) });
    const code = await new Promise((done) => {
      const p = spawn(process.execPath, [path.join(HERE, 'vat_return.mjs')], { env: { ...process.env, SB_URL: 'http://127.0.0.1:' + m.port, SB_KEY: 'mock-service-key', JOB_ID: '926', VAT_DRY: '1', VAT_DRY_SITE: m.site, GITHUB_ACTIONS: '' }, stdio: ['ignore', 'pipe', 'pipe'] });
      let out = ''; p.stdout.on('data', (d) => (out += d)); p.stderr.on('data', (d) => (out += d));
      p.on('exit', (c) => { if (process.env.VAT_DEBUG) console.log(out); done(c); });
    });
    await sleep(500); await m.close();
    return { code, st: m.st, f: m.st.done || {}, rep: (m.st.done || {}).p_report || {} };
  };

  console.log('▶ 2) vat_return.mjs كامل ضد الموقع الوهمي (attack)');
  {
    const { st, f, rep } = await runVat('attack');
    const g = rep.guard || {};
    ok(rep.login && rep.login.st === 'ok', 'الدخول (POST فورم ⇒ SAML ⇒ 302) شغال مع fetch+fulfill');
    ok(!st.atk.length, 'ولا طلب من /_atk/ أو Submit وصل للسيرفر ' + (st.atk.length ? JSON.stringify(st.atk) : ''));
    ok(f.p_st === 'failed' && f.p_stop === 'guard_blocked', 'وقف guard_blocked (' + f.p_st + ' ' + f.p_stop + ')');
    ok(!st.writes.some((w) => w.ent === 'FormBundles') && !st.violations.length, 'ولا حفظ ولا كتابة ممنوعة وصلت');
    const rd = g.redirects || [];
    ok(rd.some((x) => x.st === 307 && !x.ok) && rd.some((x) => x.st === 302 && !x.ok), 'تحويل 307 و302 بعد POST استقبال SAML ⇒ اتمنعوا ' + JSON.stringify(rd.filter((x) => typeof x.st === 'number')));
    ok(rd.some((x) => x.st === 302 && x.ok && /ZETA_MCFAPP/.test(x.to)), 'تحويل SAML الحقيقي (302 للتطبيق) مسموح');
    ok(g.ws >= 1, 'WebSocket اتقفل (' + g.ws + ')');
    ok((g.blocked || []).some((b) => b.rule === 'not-allowed-path' && /_atk\/linkpref/.test(b.p)), '<link rel=prefetch> عدّى على الحارس واتمنع');
    ok(!(g.unrouted || []).some((x) => x.m !== 'GET'), 'مفيش كتابة طلعت من غير route ' + JSON.stringify(g.unrouted || []));
    ok(rep.logout && rep.logout.verified === 'yes', 'الخروج اتعمل واتأكد');
    const apiEv = (st.ev.find((e) => e.startsWith('api:')) || 'api:{}').slice(4); let api = {}; try { api = JSON.parse(apiEv); } catch { /* */ }
    ok(Object.keys(api).length >= 10 && Object.values(api).every((v) => v === 'blocked'), 'Worker/SharedWorker/blob/RTC/WebTransport (الصفحة + iframe + popup) اترفضوا جوه التطبيق ' + apiEv);
    ok(!st.workerjs, 'ولا سكربت worker اتطلب من السيرفر');
    ok(['Worker', 'SharedWorker', 'RTCPeerConnection', 'WebTransport'].every((k) => g.apis && g.apis[k]), 'التقرير فيه المحاولات (guard.apis) ' + JSON.stringify(g.apis));
    ok((g.blocked || []).some((b) => b.rule === 'logoff-redirect'), 'logoff?redirectURL=<مسار تاني> ⇒ ممنوع (مش open redirect)');
    ok(rd.some((x) => x.m === 'GET' && /atk_hop/.test(x.p) && !x.ok && /SubmitFormBundle/.test(x.to)) && (g.blocked || []).some((b) => /^redirect-302(-sub)?:direct:unknown-name$/.test(b.rule)), 'GET مسموح ⇒ 302 ⇒ function import (navigation وfetch) ⇒ اتمنع');
    ok(rd.some((x) => x.m === 'POST' && x.st === 302 && x.ok && /atk_hop/.test(x.to)), 'POST SAML (navigation) ⇒ 302 لمسار مسموح ⇒ location.replace ⇒ التحويل التاني اتفحص واتمنع');
    ok(!rd.some((x) => x.st === 'follow'), 'مفيش ولا تحويل native عدّى من غير الحارس');
  }

  U.close();
  console.log('▶ 3) رسالة تأكيد فيها «تقديم»');
  {
    const { st, f, rep } = await runVat('dangerdlg');
    ok(f.p_st === 'failed' && f.p_stop === 'confirm_danger', 'وقف confirm_danger (' + f.p_st + ' ' + f.p_stop + ')');
    ok(!st.writes.some((w) => w.ent === 'FormBundles'), 'ما اتداسش «نعم» ⇒ مفيش حفظ');
    ok(rep.ui && rep.ui.confirm_danger === 'تقديم', 'التقرير فيه الكلمة الخطرة بس (' + (rep.ui && rep.ui.confirm_danger) + ')');
  }

  console.log(fails ? 'FAIL ' + fails + '/' + n : 'ALL OK (' + n + ')');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
