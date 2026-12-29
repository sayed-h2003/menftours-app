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
