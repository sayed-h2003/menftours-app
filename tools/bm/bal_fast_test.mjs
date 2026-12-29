#!/usr/bin/env node
// (V4.962 · bnkspeed962) اختبار الأجزاء النقية لتسريع مزامنة البنوك (bal_fast.mjs) — من غير متصفح ولا اتصال.
// الاستخدام: node tools/bm/bal_fast_test.mjs
import * as BF from './bal_fast.mjs';

let fails = 0;
const ok = (c, m) => { console.log((c ? '  ✔ ' : '  ✖ ') + m); if (!c) fails++; };
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// المفتاح العام
ok(BF.fastOn({}) && BF.fastOn({ BM_BAL_FAST: '1' }) && BF.fastOn({ BM_BAL_FAST: '' }), 'FAST شغال افتراضياً (فاضي/1)');
ok(!BF.fastOn({ BM_BAL_FAST: '0' }), 'BM_BAL_FAST=0 يقفل');

// المراحل
ok(BF.safeStep('login') === 'login' && BF.safeStep('logout') === 'logout', 'safeStep: مفتاح معروف يعدّي');
ok(BF.safeStep('Login') === '' && BF.safeStep('x; drop') === '' && BF.safeStep('') === '' && BF.safeStep(null) === '' && BF.safeStep('1234') === '', 'safeStep: أي حاجة تانية ⇒ فاضي (مفيش نص حر للقاعدة)');
ok(BF.stepLabel('read') === 'قراءة الأرصدة' && BF.stepLabel('zzz') === '', 'stepLabel');
ok(BF.STEPS.length === 14 && new Set(BF.STEPS.map((x) => x[0])).size === 14, 'STEPS: 14 مرحلة من غير تكرار');

// التوقيت: العلامات = بدايات المراحل
{ const t0 = 100000; const tm = BF.tmFrom(t0, [['browser', 100500], ['login', 101000], ['read', 117200], ['store', 127000], ['logout', 127400]], 80800, 133400);
  ok(eq(tm, { prep: 19.2, start: 0.5, browser: 0.5, login: 16.2, read: 9.8, store: 0.4, logout: 6 }), 'tmFrom: prep من BM_BAL_T0 + كل مرحلة لحد اللي بعدها + الأخيرة لحد النهاية ' + JSON.stringify(tm)); }
{ const tm = BF.tmFrom(1000, [['login', 1500], ['read', 2000], ['read', 2500]], 0, 4000);
  ok(eq(tm, { start: 0.5, login: 0.5, read: 2 }), 'tmFrom: المرحلة المتكررة بتتجمّع ومن غير prep لو مفيش BM_BAL_T0 ' + JSON.stringify(tm)); }
{ const tm = BF.tmFrom(1000, [['bogus', 1500], ['login', 'x'], ['read', 2000]], 'abc', 3000);
  ok(eq(tm, { start: 1, read: 1 }), 'tmFrom: علامات مش معروفة/غلط بتتجاهل ' + JSON.stringify(tm)); }
ok(eq(BF.tmFrom(1000, [], 500, 2000), { prep: 0.5 }) && eq(BF.tmFrom(1000, [], 1000 - 9e5 - 1, 2000), {}), 'tmFrom: prep بس لو معقول (< 15 دقيقة)');
ok(BF.tmTotal({ prep: 19.2, login: 16.2, read: 9.8, logout: 6 }) === 32 && BF.tmTotal({}) === 0 && BF.tmTotal(null) === 0, 'tmTotal من غير prep');
ok(BF.tmSummary({ prep: 19.2, login: 16.2, read: 9.8, logout: 6 }) === '⏱ 32 ث (+19 تجهيز)' && BF.tmSummary({ login: 3 }) === '⏱ 3 ث' && BF.tmSummary({}) === '' && BF.tmSummary(null) === '', 'tmSummary');

// النطاق السريع
ok(BF.isQuick({ scope: 'quick' }, {}) && !BF.isQuick({ scope: 'full' }, {}) && !BF.isQuick({ scope: 'cards' }, {}) && !BF.isQuick(null, {}), 'isQuick: scope quick بس');
ok(!BF.isQuick({ scope: 'quick' }, { BM_BAL_QUICK: '0' }), 'BM_BAL_QUICK=0 ⇒ مش سريع (مزامنة عادية)');
ok(eq(BF.effScope({ scope: 'quick', nav: false }, {}), { scope: 'quick', nav: false, quick: true }), 'effScope: quick شغال ⇒ quick/nav=false');
ok(eq(BF.effScope({ scope: 'quick', nav: true }, { BM_BAL_QUICK: '0' }), { scope: 'full', nav: false, quick: false }), 'effScope: BM_BAL_QUICK=0 ⇒ ينزل لمزامنة يدوية عادية (full · nav=false) مش مجدولة كاملة');
ok(eq(BF.effScope({ scope: 'full', nav: true }, {}), { scope: 'full', nav: true, quick: false }) && eq(BF.effScope({ scope: 'cards', nav: false }, { BM_BAL_QUICK: '0' }), { scope: 'cards', nav: false, quick: false }) && eq(BF.effScope(null, {}), { scope: undefined, nav: undefined, quick: false }), 'effScope: النطاقات التانية زي ما هي');

// الانتظار بشرط
{ let n = 0; const t = Date.now(); const r = await BF.until(async () => ++n >= 3, 5000, 20, true);
  ok(r === true && n === 3 && Date.now() - t < 1000, 'until: بيرجع أول ما الشرط يتحقق (3 فحوص · < 1 ث بدل 5)'); }
{ const t = Date.now(); const r = await BF.until(() => false, 150, 30, true); ok(r === false && Date.now() - t >= 140 && Date.now() - t < 800, 'until: الشرط ما اتحققش ⇒ بيستنى الحد الأقصى كاملاً ويرجّع false'); }
{ let n = 0; const t = Date.now(); const r = await BF.until(() => { n++; return true; }, 150, 30, false); ok(r === false && n === 0 && Date.now() - t >= 140, 'until: FAST مقفول ⇒ نوم ثابت بالمدة القديمة ومن غير فحص'); }
{ const r = await BF.until(() => { throw new Error('boom'); }, 60, 20, true); ok(r === false, 'until: خطأ في الشرط = مش متحقق (من غير ما يرمي)'); }

console.log(fails ? `\n✖ فشل ${fails}` : '\n✔ كل الفحوص نجحت');
process.exit(fails ? 1 : 0);
