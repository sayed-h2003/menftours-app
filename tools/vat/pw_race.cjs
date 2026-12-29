// (903 · اختبار بس) غلاف Playwright لـ dryrun_test: وقت ctx.close بيعدّي على الحارس طلب قراءة رده اتشال (نفس خطأ Playwright الحقيقي)، من غير أي طلب على الشبكة
const pw = require(process.env.PW_RACE);
const launch = pw.chromium.launchPersistentContext.bind(pw.chromium);
pw.chromium.launchPersistentContext = async (...a) => {
  const ctx = await launch(...a); let h = null, rq = null;
  const route = ctx.route.bind(ctx), close = ctx.close.bind(ctx);
  ctx.route = (m, fn) => { h = fn; return route(m, (r) => { const q = r.request(); if (!rq && q.method() === 'GET' && /\/sap\/bc\/ui5_ui5\//.test(q.url())) rq = q; return fn(r); }); };
  ctx.close = async () => {
    if (h && rq) {
      require('node:fs').writeSync(2, 'PW_RACE fired\n'); const gone = async () => { throw new Error('Fetch response has been disposed'); };
      h({ request: () => rq, fetch: async () => ({ status: () => 200, headers: () => ({}), headersArray: () => [], body: gone }), fulfill: gone, abort: gone, continue: gone });
      await new Promise((d) => setTimeout(d, 50));
    }
    return close();
  };
  return ctx;
};
module.exports = pw;
