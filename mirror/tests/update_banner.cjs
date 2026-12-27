// (0.4.1) شريط «نسخة ويندوز جديدة … متاحة» اللي local.js بيحقنه في صفحة النسخة المحلية: للمدير بس ولما /_mirror/status.update.newer موجود ·
//   «لاحقاً» بيخفيه لحد الفتح الجاي (sessionStorage) · «تحديث الآن» بينادي /_mirror/admin/appupdate/run بالرؤوس الصح ويعرض الرد · «اتحدّث البرنامج إلى …» مرة واحدة.
//   صفحة صغيرة + بوابة وهمية بالكامل (مفيش برنامج ولا قاعدة):   node mirror/tests/update_banner.cjs   ⇒ ALL OK
const fs = require('fs'), path = require('path'); const { chromium } = require('playwright');
const JS = fs.readFileSync(path.join(__dirname, '..', 'app', 'src', 'Mirror.Core', 'local.js'), 'utf8'), BASE = 'http://127.0.0.1:18777';
let bad = 0; const ok = (c, t, x = '') => { if (!c) bad++; console.log((c ? '✔ ' : '✘ ') + t + (x ? '  ← ' + x : '')); };
const TOK = 'eyJhbGciOiJIUzI1NiJ9.' + Buffer.from(JSON.stringify({ role: 'authenticated', exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url') + '.sig';
(async () => {
  const b = await chromium.launch(); let update = { ver: '0.4.1', newer: '0.4.2', checked: '2026-12-27 10:00', updated: null }, runs = [], runReply = { ok: true, newer: true, msg: 'نزل إصدار 0.4.2 واكتملت مطابقته. سيُغلق البرنامج ويُفتح تلقائياً.' };
  async function open(cx, admin) {
    const p = await cx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
    await p.route(BASE + '/**', async r => {
      const u = new URL(r.request().url()), h = r.request().headers();
      if (u.pathname === '/') return r.fulfill({ contentType: 'text/html; charset=utf-8', body: '<!doctype html><html><head><meta charset="utf-8"><title>x</title><script>window.__SUPA_PUB={url:"' + BASE + '",anon:"anon"};window.__MIRROR_LOCAL__=true;window.authToken="' + TOK + '";window.hasPermission=function(p){return ' + (admin ? 'true' : 'false') + ';};</script><script>' + JS + '</script></head><body><h1>app</h1></body></html>' });
      if (u.pathname === '/_mirror/status') return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true, net: 'ok', netText: '', update }) });
      if (u.pathname === '/_mirror/admin/appupdate/run') { runs.push({ m: r.request().method(), auth: h.authorization || '', xrw: h['x-requested-with'] || '', ct: h['content-type'] || '' }); return r.fulfill({ contentType: 'application/json', body: JSON.stringify(runReply) }); }
      if (u.pathname === '/_mirror/log') return r.fulfill({ status: 204, body: '' });
      return r.fulfill({ status: 404, body: '{}' });
    });
    await p.goto(BASE + '/'); return { p, errs };
  }
  const txt = (p, id) => p.evaluate(id => { const e = document.getElementById(id); return e ? e.firstChild.textContent : null; }, id);
  // ① غير المدير: مفيش شريط حتى مع نسخة أحدث (التيك الأول بعد 1.5 ث)
  let cx = await b.newContext(), { p, errs } = await open(cx, false); await p.waitForTimeout(2500);
  ok(await txt(p, 'mirrUpd') === null, '① غير المدير ⇒ مفيش شريط'); ok(!errs.length, '   من غير أخطاء JS', errs.join(' | ')); await cx.close();
  // ② المدير: الشريط بيظهر من التيك الطبيعي (من غير نداء إضافي) بالرقم
  cx = await b.newContext(); ({ p, errs } = await open(cx, true)); await p.waitForTimeout(2500);
  ok((await txt(p, 'mirrUpd')) === 'نسخة ويندوز جديدة 0.4.2 متاحة', '② المدير ⇒ «نسخة ويندوز جديدة 0.4.2 متاحة»', String(await txt(p, 'mirrUpd')));
  ok(await p.evaluate(() => [...document.querySelectorAll('#mirrUpd button')].map(x => x.textContent).join('|')) === 'تحديث الآن|لاحقاً', '   زرارين: تحديث الآن · لاحقاً');
  // ③ «لاحقاً»: بيختفي، وما بيرجعش مع التيكات التالية ولا بعد إعادة تحميل نفس التبويب (sessionStorage) — ويرجع في تبويب جديد
  await p.click('#mirrUpd button:nth-of-type(2)'); await p.evaluate(u => window.__MIRR_UPD(u), update); ok(await txt(p, 'mirrUpd') === null, '③ «لاحقاً» ⇒ اختفى وما رجعش في التيك التالي');
  await p.reload(); await p.waitForTimeout(2500); ok(await txt(p, 'mirrUpd') === null, '   ولا بعد إعادة تحميل نفس التبويب');
  const p2 = (await open(cx, true)).p; await p2.waitForTimeout(2500); ok((await txt(p2, 'mirrUpd')) !== null, '   تبويب جديد ⇒ الشريط رجع'); await p2.close();
  // رقم أجدد من اللي اتأجّل ⇒ يظهر تاني
  await p.evaluate(() => window.__MIRR_UPD({ ver: '0.4.1', newer: '0.4.3' })); ok((await txt(p, 'mirrUpd')) === 'نسخة ويندوز جديدة 0.4.3 متاحة', '   رقم أجدد (0.4.3) بعد التأجيل ⇒ ظهر');
  // ④ «تحديث الآن»: POST بالرؤوس الصح + الرسالة اللي رجعت
  await p.click('#mirrUpd button:nth-of-type(1)'); await p.waitForTimeout(500);
  ok(runs.length === 1 && runs[0].m === 'POST' && runs[0].auth === 'Bearer ' + TOK && runs[0].xrw === 'SmartManagerMirror' && /application\/json/.test(runs[0].ct), '④ «تحديث الآن» ⇒ POST appupdate/run بالرمز وX-Requested-With', JSON.stringify(runs));
  ok(/0\.4\.2 واكتملت/.test(await txt(p, 'mirrUpd')), '   رسالة الرد ظهرت في الشريط', String(await txt(p, 'mirrUpd')));
  ok(await p.evaluate(() => document.querySelector('#mirrUpd button').disabled), '   زر التحديث اتقفل بعد النجاح');
  // فشل ⇒ الرسالة والزرارين بيرجعوا
  runReply = { ok: false, msg: 'المساحة الفارغة على القرص غير كافية للتحديث.' }; await p.evaluate(() => { sessionStorage.clear(); window.__MIRR_UPD({ ver: '0.4.1', newer: '0.4.4' }); }); await p.click('#mirrUpd button:nth-of-type(1)'); await p.waitForTimeout(500);
  ok(/غير كافية/.test(await txt(p, 'mirrUpd')) && !(await p.evaluate(() => document.querySelector('#mirrUpd button').disabled)), '   فشل ⇒ السبب ظهر والزر اتفتح تاني');
  // ⑤ مفيش أحدث ⇒ الشريط بيتشال · مفتاح الإيقاف
  await p.evaluate(() => window.__MIRR_UPD({ ver: '0.4.1', newer: null })); ok(await txt(p, 'mirrUpd') === null, '⑤ newer=null ⇒ الشريط اتشال');
  await p.evaluate(() => { localStorage.setItem('v041_off_mirupd', '1'); window.__MIRR_UPD({ ver: '0.4.1', newer: '0.4.5' }); }); ok(await txt(p, 'mirrUpd') === null, '   مفتاح الإيقاف v041_off_mirupd ⇒ مفيش شريط'); await p.evaluate(() => localStorage.removeItem('v041_off_mirupd'));
  // ⑥ بعد التحديث: «اتحدّث البرنامج إلى 0.4.1 ✓» مرة واحدة في التبويب، و«تمام» بيقفله
  await p.evaluate(() => window.__MIRR_UPD({ ver: '0.4.1', newer: null, updated: '0.4.1' })); ok((await txt(p, 'mirrUpdDone')) === 'اتحدّث البرنامج إلى 0.4.1 ✓', '⑥ إشعار «اتحدّث البرنامج إلى 0.4.1 ✓»', String(await txt(p, 'mirrUpdDone')));
  await p.click('#mirrUpdDone button'); await p.evaluate(() => window.__MIRR_UPD({ ver: '0.4.1', newer: null, updated: '0.4.1' })); ok(await txt(p, 'mirrUpdDone') === null, '   «تمام» ⇒ اتقفل وما بيتكررش');
  ok(!errs.length, '   من غير أخطاء JS', errs.join(' | ')); await cx.close(); await b.close();
  console.log(bad ? 'FAILED ' + bad : 'ALL OK'); process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
