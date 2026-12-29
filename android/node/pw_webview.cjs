// (phone) بديل Playwright.launch على الموبايل: بيوصل بمتصفح النظام (WebView) اللي جوه التطبيق بدل ما يفتح متصفح — سكربتات البنك زي ما هي (PW_MODULE = الملف ده).
//  SMP_CDP = عنوان الوصلة المحلية (relay.cjs) · SMP_CDP_KEY = سر الوصلة (عشوائي لكل مهمة) · SMP_PW = مسار playwright-core
//  الـWebView: صفحة واحدة وسياق واحد ⇒ newContext/newPage بيرجّعوا الموجود بعد ما يتنضّف (كوكيز + تخزين + مستمعين)، والقفل بيرجّعه لصفحة فاضية.
'use strict';
const core = require(process.env.SMP_PW || 'playwright-core');
async function wipe(ctx, page) {
  const s = await ctx.newCDPSession(page).catch(() => null);
  try { const o = new URL(page.url()).origin; if (/^https?:/.test(o) && s) await s.send('Storage.clearDataForOrigin', { origin: o, storageTypes: 'all' }); } catch { /* */ }
  await page.goto('about:blank').catch(() => {});
  await ctx.clearCookies().catch(() => {});
  if (s) await s.detach().catch(() => {});
}
// الـWebView مالوش Page.printToPDF ⇒ صورة واضحة (×2) لنفس الجزء جوه ملف PDF صفحة واحدة بنفس المقاس (الإيصالات)
async function shotPdf(ctx, page, q) {
  const w = parseInt(q.width, 10), h = parseInt(q.height, 10); if (!(w > 0 && h > 0 && w <= 2000 && h <= 6000)) throw new Error('size');
  const s = await ctx.newCDPSession(page); let jpg;
  try { await page.evaluate(() => scrollTo(0, 0)); jpg = Buffer.from((await s.send('Page.captureScreenshot', { format: 'jpeg', quality: 88, captureBeyondViewport: true, clip: { x: 0, y: 0, width: w, height: h, scale: 2 } })).data, 'base64'); } finally { await s.detach().catch(() => {}); }
  let iw = 0, ih = 0; for (let i = 2; i < jpg.length - 9;) { const m = jpg[i + 1], n = jpg.readUInt16BE(i + 2); if (jpg[i] !== 255) break; if (m >= 0xc0 && m <= 0xc2) { ih = jpg.readUInt16BE(i + 5); iw = jpg.readUInt16BE(i + 7); break; } i += 2 + n; }
  if (!iw || jpg.length < 4000) throw new Error('jpeg');
  const W = (w * 0.75).toFixed(2), H = (h * 0.75).toFixed(2), draw = `q ${W} 0 0 ${H} 0 0 cm /I Do Q`, out = [], at = []; let len = 0; const put = (b) => { b = Buffer.isBuffer(b) ? b : Buffer.from(b, 'latin1'); out.push(b); len += b.length; };
  put('%PDF-1.4\n'); const obj = (n, d, st) => { at[n] = len; put(n + ' 0 obj\n' + d + '\n'); if (st) { put('stream\n'); put(st); put('\nendstream\n'); } put('endobj\n'); };
  obj(1, '<</Type/Catalog/Pages 2 0 R>>'); obj(2, '<</Type/Pages/Kids[3 0 R]/Count 1>>');
  obj(3, `<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${W} ${H}]/Resources<</XObject<</I 4 0 R>>>>/Contents 5 0 R>>`);
  obj(4, `<</Type/XObject/Subtype/Image/Width ${iw}/Height ${ih}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${jpg.length}>>`, jpg);
  obj(5, `<</Length ${draw.length}>>`, draw); const x = len;
  put('xref\n0 6\n0000000000 65535 f \n' + [1, 2, 3, 4, 5].map((n) => String(at[n]).padStart(10, '0') + ' 00000 n \n').join('') + 'trailer\n<</Size 6/Root 1 0 R>>\nstartxref\n' + x + '\n%%EOF');
  return Buffer.concat(out);
}
async function launch() {
  const browser = await core.chromium.connectOverCDP(process.env.SMP_CDP, { headers: { 'x-smp-key': process.env.SMP_CDP_KEY || '' }, timeout: 30000 });
  const ctx = browser.contexts()[0]; if (!ctx) throw new Error('webview-no-context');
  const first = ctx.pages()[0] || await ctx.waitForEvent('page', { timeout: 10000 });
  await wipe(ctx, first);
  const close0 = browser.close.bind(browser);
  browser.newContext = async (o = {}) => {
    const raw = ctx;
    raw.newPage = async () => {
      const p = first; p.removeAllListeners();
      if (p.url() !== 'about:blank') await p.goto('about:blank').catch(() => {});
      if (o.viewport) await p.setViewportSize(o.viewport).catch(() => {});
      if (o.locale) { const s = await raw.newCDPSession(p).catch(() => null); if (s) await s.send('Emulation.setLocaleOverride', { locale: o.locale }).catch(() => {}); }
      p.pdf = (q) => shotPdf(raw, p, q);
      let shut = false; p.isClosed = () => shut;
      p.close = async () => { if (shut) return; shut = true; p.removeAllListeners(); await p.goto('about:blank').catch(() => {}); };
      return p;
    };
    raw.close = async () => { await raw.unrouteAll({ behavior: 'ignoreErrors' }).catch(() => {}); await wipe(raw, first); };
    return raw;
  };
  browser.close = async () => { await ctx.unrouteAll({ behavior: 'ignoreErrors' }).catch(() => {}); await wipe(ctx, first); await close0().catch(() => {}); };
  return browser;
}
// أي عطل وقت التوصيل (قبل أي صفحة بنك) ⇒ سببه في السجل
const launchL = async () => { try { return await launch(); } catch (e) { console.log('[wv] ' + String((e && e.message) || e).replace(/\s+/g, ' ').slice(0, 280)); throw e; } };
module.exports = { chromium: { launch: launchL } };
