// (0.1.7) شكل الرسايل على أندرويد حقيقي: confirm/alert/prompt من البرنامج ⇒ نافذة التطبيق، والرد بيوصل للصفحة صح
import { execSync } from 'node:child_process';
const P = 'com.menftours.smartphone', x = (c) => { try { return execSync(c, { encoding: 'utf8', maxBuffer: 5e7 }); } catch (e) { return String(e.stdout || ''); } }, sh = (c) => x('adb shell ' + JSON.stringify(c)), zz = (ms) => new Promise((r) => setTimeout(r, ms));
let bad = 0; const ok = (n, p, i) => { console.log((p ? '  ✔ ' : '  ✖ ') + n + (p ? '' : ' ' + JSON.stringify(i === undefined ? '' : i).slice(0, 900))); if (!p) bad++; };
const until = async (f, s = 30) => { for (let i = 0; i < s * 2; i++) { const r = await f(); if (r) return r; await zz(500); } return null; }, ui = () => { sh('uiautomator dump /sdcard/u.xml'); return sh('cat /sdcard/u.xml'); };
const see = (t) => until(() => { const u = ui(); return u.includes(t) && u; }, 15), tap = (t) => until(() => { const m = ui().match(new RegExp('<node[^>]*text="' + t + '"[^>]*bounds="\\[(\\d+),(\\d+)\\]\\[(\\d+),(\\d+)\\]"')); if (!m) return null; sh(`input tap ${(+m[1] + +m[3]) >> 1} ${(+m[2] + +m[4]) >> 1}`); return true; }, 15), shot = (n) => x(`adb exec-out screencap -p > msg_${n}.png`);
console.log('▶ شكل الرسايل'); sh(`am start -W -n ${P}/.MainActivity`); const pid = sh(`pidof ${P}`).trim().split(' ')[0]; x(`adb forward tcp:9333 localabstract:webview_devtools_remote_${pid}`);
let ws, id = 0; const wait = {}, ev = (e) => new Promise((r) => { const i = ++id; wait[i] = (m) => r(m.result?.exceptionDetails ? 'ERR ' + JSON.stringify(m.result.exceptionDetails).slice(0, 300) : m.result?.result?.value); ws.send(JSON.stringify({ id: i, method: 'Runtime.evaluate', params: { expression: e, returnByValue: true, awaitPromise: true, userGesture: true } })); });
const ans = (p) => Promise.race([p, zz(8000).then(() => 'TIMEOUT')]);   // الصفحة واقفة لحد الرد
try {
  const t = await until(async () => { try { return (await (await fetch('http://127.0.0.1:9333/json')).json()).find((z) => /umrah-menftours/.test(z.url)); } catch { return null; } }, 90); ws = new WebSocket(t.webSocketDebuggerUrl.replace(/\/\/[^/]+/, '//127.0.0.1:9333')); await new Promise((r) => { ws.onopen = r; }); ws.onmessage = (m) => { const o = JSON.parse(m.data); if (wait[o.id]) { wait[o.id](o); delete wait[o.id]; } };
  await until(() => ev('document.readyState === "complete"'), 60); await zz(6000);
  // نفس حالة الصورة: من إطار srcdoc جوه البرنامج
  await ev(`(() => { const f = document.createElement('iframe'); f.id = 'mT'; f.srcdoc = '<p>x</p>'; document.body.append(f); return new Promise((r) => { f.onload = () => r(1); }); })()`); const F = `document.getElementById('mT').contentWindow`;
  let p = ev(`${F}.prompt('رقم الشركة المطلوب تحديث مستفيديها:\\n0 = الأولى\\n3 = الثانية', '0')`), u = await see('رقم الشركة'); ok('إدخال: من غير about:srcdoc وبعنوان عربي', !!u && !/about:|srcdoc|https?:/.test(u) && /text="إدخال"/.test(u), u && u.slice(0, 300)); shot('prompt'); sh('input keyevent 67'); sh('input text 35'); await zz(500); await tap('موافق'); let r = await ans(p); ok('الكتابة وصلت', /35$/.test(r), r);
  p = ev(`${F}.prompt('اسم؟', 'x')`); await see('اسم؟'); await tap('إلغاء'); r = await ans(p); ok('إلغاء الإدخال ⇒ null', r === null, r);
  p = ev(`${F}.confirm('متابعة التحويل؟')`); u = await see('متابعة التحويل؟'); ok('تأكيد', /text="تأكيد"/.test(u || ''), 0); shot('confirm'); await tap('موافق'); r = await ans(p); ok('موافق ⇒ true', r === true, r);
  p = ev(`${F}.confirm('حذف القيد؟')`); await see('حذف القيد؟'); shot('danger'); await tap('إلغاء'); r = await ans(p); ok('إلغاء ⇒ false', r === false, r);
  p = ev(`${F}.confirm('رجوع؟')`); await see('رجوع؟'); sh('input keyevent 4'); r = await ans(p); ok('زرار الرجوع ⇒ false والصفحة ما بتقفش', r === false, r);
  p = ev(`${F}.confirm('لمسة بره؟')`); await see('لمسة بره؟'); sh('input tap 20 200'); await zz(1500); ok('لمسة بره النافذة ما بتقفلهاش', ui().includes('لمسة بره؟')); await tap('إلغاء'); await ans(p);
  p = ev(`${F}.alert('سطر طويل\\n'.repeat(80))`); u = await see('سطر طويل'); shot('long'); ok('رسالة طويلة ⇒ الزرار ظاهر، وزرار واحد', /text="موافق"/.test(u || '') && !/text="إلغاء"/.test(u || ''), 0); await tap('موافق'); r = await ans(p.then(() => 'done')); ok('التنبيه رجع للصفحة', r === 'done', r);
  p = ev(`${F}.confirm('English only?')`); u = await see('English only?'); ok('إنجليزي', /text="Cancel"/.test(u || '') && /text="OK"/.test(u || ''), 0); await tap('OK'); ok('OK ⇒ true', (await ans(p)) === true);
  p = ev(`${F}.confirm('قفل الشاشة؟')`); await see('قفل الشاشة؟'); sh('settings put system accelerometer_rotation 0'); sh('settings put system user_rotation 1'); await zz(3000); u = ui(); ok('لف الموبايل ⇒ الرسالة موجودة أو اتقفلت برد', u.includes('قفل الشاشة؟') || (await ans(p)) === false, 0); sh('settings put system user_rotation 0'); await zz(2000); if (ui().includes('قفل الشاشة؟')) await tap('إلغاء');
  ok('التطبيق لسه شغال', !!sh(`pidof ${P}`).trim());
} catch (e) { ok('الاختبار كمل', false, String(e.stack || e)); }
process.exit(bad ? 1 : 0);
