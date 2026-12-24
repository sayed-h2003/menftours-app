// الكتابة أوفلاين من الواجهة الحقيقية: الجهاز «من غير أي شبكة» (navigator.onLine=false) ⇒ دخول محلي ⇒ حفظ قيد بنفس نداء الشاشة ⇒ الشارة ⇒ الإلغاء. مفيش أي طلب يطلع برّه 127.0.0.1.
//   (بوابة بـ offlineWrites:true + PostgREST + fixture.sql) · node mirror/tests/offw_ui.cjs [base] [user] [pass]
const { chromium } = require('playwright'); const base = process.argv[2] || 'http://127.0.0.1:18766', user = process.argv[3] || 'mirror_test', pass = process.argv[4] || 'mirror123', out = process.env.SMOKE_OUT;
(async () => {
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1280, height: 860 } }); const ext = [], ok = (c, m, x) => { console.log((c ? '✔ ' : '✘ ') + m + (c ? '' : ' ⇒ ' + JSON.stringify(x))); if (!c) process.exitCode = 1; };
  await p.addInitScript(() => Object.defineProperty(Navigator.prototype, 'onLine', { configurable: true, get: () => false }));
  await p.route('**/*', r => { const u = new URL(r.request().url()); if (u.hostname !== '127.0.0.1') { ext.push(u.hostname); return r.abort(); } r.continue(); });
  p.on('dialog', d => d.accept());
  await p.goto(base + '/', { waitUntil: 'domcontentloaded' }); await p.waitForSelector('#loginUsername', { state: 'visible', timeout: 60000 });
  await p.fill('#loginUsername', user); await p.fill('#loginPassword', pass); await p.click('#loginForm button[type=submit], #loginForm .btn-primary');
  await p.waitForFunction(() => !!localStorage.getItem('authToken'), null, { timeout: 60000 }); await p.waitForTimeout(6000);
  ok(await p.evaluate(() => navigator.onLine) === true, 'الصفحة المحلية ما بتعتبرش الجهاز أوفلاين');
  const run = (fn, ...a) => p.evaluate(([fn, a]) => new Promise(res => { const t = setTimeout(() => res({ timeout: true }), 20000); google.script.run.withSuccessHandler(r => { clearTimeout(t); res({ r }); }).withFailureHandler(e => { clearTimeout(t); res({ err: String((e && e.message) || e) }); })[fn](localStorage.getItem('authToken'), ...a); }), [fn, a]);
  const gl = (fn, ...a) => p.evaluate(([fn, a]) => new Promise(res => { setTimeout(() => res({ timeout: true }), 20000); glRun(fn, a, r => res({ r }), e => res({ err: String((e && e.message) || e) })); }), [fn, a]);
  const L = (account, debit, credit) => ({ account, debit, credit });
  const s = await gl('glSaveEntry', { type: 'سند قبض', date: '05/12/2026', desc: 'تجربة', lines: [L('1101', 900, 0), L('1201', 0, 900)] }, true); ok(s.r && s.r.success && /^JE-9/.test(s.r.id), 'حفظ سند قبض من نداء الشاشة', s);
  // علامة «مؤقت»: على الشاشة وفي نافذة طباعة السند الحقيقية، ومش على رقم حقيقي
  const vno = (s.r && s.r.voucherNo) || '-', real = vno.replace(/\d+$/, '99999'); await p.waitForFunction(() => /: 1$/.test((document.getElementById('offwBadge') || {}).textContent || ''), null, { timeout: 10000 });
  await p.evaluate(([v, r, j]) => { const d = document.createElement('div'); d.id = 'tmpT'; d.innerHTML = '<p>سند ' + v + ' قيد ' + j + '</p><p class="r">سند ' + r + ' و ' + v + '7</p>'; document.body.appendChild(d); }, [vno, real, s.r.id]); await p.waitForTimeout(400);
  const scr = () => p.evaluate(() => ({ n: [...document.querySelectorAll('#tmpT .offwTmp')].map(e => e.textContent + getComputedStyle(e, '::after').content), t: document.getElementById('tmpT').textContent, r: document.querySelectorAll('#tmpT .r .offwTmp').length })); const m1 = await scr();
  ok(/^REC-/.test(vno) && m1.n.length === 2 && m1.n.every(x => /مؤقت/.test(x)) && m1.r === 0 && !/مؤقت/.test(m1.t), 'رقم السند والقيد عليهم «مؤقت» على الشاشة، والرقم الحقيقي لأ', [vno, m1]);
  const vp = await gl('glVoucherPrint', s.r.id); ok(vp.r && vp.r.voucherNo === vno, 'بيانات طباعة السند من الجهاز نفسه', vp);
  const [w] = await Promise.all([p.context().waitForEvent('page'), p.evaluate(id => glPrintVoucher(id), s.r.id)]); await w.waitForSelector('.receipt-a4-card', { timeout: 30000 }).catch(() => {}); await w.waitForTimeout(400); await w.emulateMedia({ media: 'print' });
  const vis = d => d.evaluate(() => ({ n: document.querySelectorAll('.receipt-a4-card .offwTmp').length, note: !!(document.getElementById('offwNote') || {}).offsetHeight, wm: !!(document.getElementById('offwWm') || {}).offsetHeight, b: document.body.innerText.slice(0, 120) })); const pr = await vis(w); ok(pr.n >= 1 && pr.note && pr.wm, 'السند المطبوع عليه «مؤقت» + سطر تنبيه + علامة مائية', pr); if (out) await w.screenshot({ path: out + '/offw_print.png', fullPage: true });
  const fr = await p.evaluate(async v => { const f = document.createElement('iframe'); document.body.appendChild(f); f.contentDocument.open(); f.contentDocument.write('<body><b>' + v + '</b></body>'); f.contentDocument.close(); await new Promise(r => setTimeout(r, 200)); const d = f.contentDocument, x = !!d.querySelector('.offwTmp') && !!d.getElementById('offwWm'); f.remove(); return x; }, vno); ok(fr, 'الطباعة من إطار داخلي برضه عليها العلامة');
  const c = await run('addClientRecord', 'عميل وهمي', '0100', ''); ok(c.r && c.r.success, 'إضافة عميل', c);
  const bad = await gl('glSaveEntry', { type: 'قيد يومية', date: '05/12/2026', desc: 'x', lines: [L('1101', 900, 0), L('1201', 0, 800)] }, true); ok(/متوازن|متزن/.test(bad.err || (bad.r && bad.r.error) || ''), 'قيد مش متوازن بيترفض', bad); console.log('   ', JSON.stringify(bad).slice(0, 200));
  const le = await gl('glLedger', ''); ok(/اختر حساب/.test(le.err || ''), 'رسالة محرك الحسابات الأصلية بتظهر مش «محتاجة إنترنت»', le);
  const nt = await run('changeUserPassword', 'x', 'y'); ok(/إنترنت|الأونلاين/.test(nt.err || ''), 'عملية محتاجة نت بتقول كده بوضوح', nt);
  const e2 = await run('addClientRecord', '', '', ''); ok(e2.err === 'اسم العميل مطلوب', 'رسالة الرفض الأصلية بتوصل للشاشة', e2);
  await p.waitForTimeout(1500); const t = await p.textContent('#offwBadge'); ok(/: 2$/.test(t), 'الشارة عليها 2', t); await p.evaluate(() => document.querySelectorAll('#_smartPopupOverlay').forEach(e => e.remove())); await p.click('#offwBadge', { timeout: 5000 }); if (out) await p.screenshot({ path: out + '/offw.png' });
  await p.locator('#offwPanel .offwCancel').first().click(); await p.locator('#offwPanel .offwCancel').first().click(); await p.waitForFunction(() => /: 1$/.test(document.getElementById('offwBadge').textContent), null, { timeout: 10000 }); ok(true, 'إلغاء ورقة من القايمة');
  await p.locator('#offwPanel .offwCancel').first().click(); await p.locator('#offwPanel .offwCancel').first().click(); await p.waitForFunction(() => document.getElementById('offwBadge').style.display === 'none', null, { timeout: 10000 }); await p.waitForTimeout(300); const m2 = await scr(), pr2 = await vis(w); ok(!m2.n.length && !pr2.n && !pr2.note && !pr2.wm, 'الورقة خرجت من الانتظار ⇒ العلامة اختفت', [m2, pr2]);
  ok(!ext.filter(h => h !== 'fonts.googleapis.com').length, 'مفيش طلب طلع برّه الجهاز', [...new Set(ext)]); await b.close();
})().catch(e => { console.error('✘', e.message); process.exit(1); });
