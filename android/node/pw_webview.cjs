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
// الـWebView مالوش Page.printToPDF ⇒ صور واضحة (×2) لنفس الجزء جوه ملف PDF صفحة واحدة بنفس المقاس (الإيصالات)
//  (0.1.8) شاشة العرض 1366×900 بكسل ⇒ مع التكبير ×2 أول 450 بس بيترسموا والباقي بيطلع **تكرار لأول الإيصال** (كان بيقص بيانات المستفيد) ⇒ شرايح: المحتوى بيطلع لفوق وكل شريحة جوه الشاشة، والملف بيجمعهم
async function shotPdf(ctx, page, q) {
  const w = parseInt(q.width, 10), h = parseInt(q.height, 10); if (!(w > 0 && h > 0 && w <= 2000 && h <= 6000)) throw new Error('size');
  const vp = page.viewportSize() || { width: 1366, height: 900 }, sc = Math.min(2, vp.width / w), step = Math.floor(vp.height / sc) - 4; if (step < 100) throw new Error('viewport');
  const s = await ctx.newCDPSession(page), T = [], move = (y) => page.evaluate((y) => new Promise((ok) => { const d = document.documentElement.style; if (y === null) d.removeProperty('transform'); else d.setProperty('transform', 'translateY(' + -y + 'px)', 'important'); scrollTo(0, 0); requestAnimationFrame(() => requestAnimationFrame(() => ok())); setTimeout(ok, 1500); }), y);
  try {
    for (let y = 0; y < h; y += step) {   // +2 بكسل تداخل علشان ما يبانش خط بين الشرايح
      const th = Math.min(step + 2, h - y); await move(y);
      T.push({ y, h: th, jpg: Buffer.from((await s.send('Page.captureScreenshot', { format: 'jpeg', quality: 88, captureBeyondViewport: true, clip: { x: 0, y: 0, width: w, height: th, scale: sc } })).data, 'base64') });
    }
  } finally { await move(null).catch(() => {}); await s.detach().catch(() => {}); }
  for (const t of T) { const j = t.jpg; for (let i = 2; i < j.length - 9;) { const m = j[i + 1], n = j.readUInt16BE(i + 2); if (j[i] !== 255) break; if (m >= 0xc0 && m <= 0xc2) { t.ih = j.readUInt16BE(i + 5); t.iw = j.readUInt16BE(i + 7); break; } i += 2 + n; } if (!t.iw) throw new Error('jpeg'); }
  if (T[0].jpg.length < 4000 || T.slice(1).some((t) => t.jpg.equals(T[0].jpg))) throw new Error('jpeg');   // شريحة = أول الإيصال ⇒ تكرار: نرفض بدل ما نحفظ إيصال ناقص
  const W = (w * 0.75).toFixed(2), H = (h * 0.75).toFixed(2), out = [], at = []; let len = 0; const put = (b) => { b = Buffer.isBuffer(b) ? b : Buffer.from(b, 'latin1'); out.push(b); len += b.length; };
  const draw = T.map((t, i) => `q ${W} 0 0 ${(t.h * 0.75).toFixed(2)} 0 ${((h - t.y - t.h) * 0.75).toFixed(2)} cm /I${i} Do Q`).join('\n'), N = 4 + T.length;
  put('%PDF-1.4\n'); const obj = (n, d, st) => { at[n] = len; put(n + ' 0 obj\n' + d + '\n'); if (st) { put('stream\n'); put(st); put('\nendstream\n'); } put('endobj\n'); };
  obj(1, '<</Type/Catalog/Pages 2 0 R>>'); obj(2, '<</Type/Pages/Kids[3 0 R]/Count 1>>');
  obj(3, `<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${W} ${H}]/Resources<</XObject<<${T.map((t, i) => `/I${i} ${5 + i} 0 R`).join(' ')}>>>>/Contents 4 0 R>>`);
  obj(4, `<</Length ${draw.length}>>`, draw); T.forEach((t, i) => obj(5 + i, `<</Type/XObject/Subtype/Image/Width ${t.iw}/Height ${t.ih}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${t.jpg.length}>>`, t.jpg));
  const x = len, L = Array.from({ length: N }, (_, i) => i + 1);
  put(`xref\n0 ${N + 1}\n0000000000 65535 f \n` + L.map((n) => String(at[n]).padStart(10, '0') + ' 00000 n \n').join('') + `trailer\n<</Size ${N + 1}/Root 1 0 R>>\nstartxref\n` + x + '\n%%EOF');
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
