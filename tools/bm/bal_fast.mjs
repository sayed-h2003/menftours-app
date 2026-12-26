// (V4.962 · bnkspeed962) ⚡ تسريع مزامنة البنوك — الأجزاء النقية (من غير متصفح ولا اتصال) المشتركة بين bank_balance.mjs والاختبار bal_fast_test.mjs.
//  • المفتاح العام: متغير البيئة BM_BAL_FAST ('0' = الانتظارات القديمة الثابتة بالحرف · أي قيمة تانية/فاضي = شغال).
//  • المراحل (step): اسم قصير بيتبعت مع bm_job_alive(p_id, p_step) كل ما يتغيّر ⇒ bm_sync_status.runs[].step ⇒ الشاشة تعرض «دخول البنك ✓ · قراءة الأرصدة…».
//    القاعدة القديمة (bm_job_alive(bigint) بس) بترفض الوسيط ⇒ السكربت بيرجع للنداء القديم من غير step (مرة واحدة).
//  • التوقيت (tm): ثواني لكل مرحلة من غير أي قيمة — بيتكتب في report.tm (زي report.dry.tm في التحويلات) وفي ملخص المهمة «⏱ N ث».
//  • النطاق quick («⚡ تحديث سريع»): أرصدة بس (دخول ⇒ ملخص الحسابات + التفاصيل ⇒ خروج) — من غير لوحة/جرس/تحويلات/بطاقات/كشوف.

export const fastOn = (env) => String((env || {}).BM_BAL_FAST || '') !== '0';

// ترتيب المراحل زي ما بتحصل في bank_balance.mjs — نفس المفاتيح في الواجهة (BMBS_STEPS_ في index_web.html)
export const STEPS = [
  ['prep', 'تجهيز الجهاز'], ['start', 'بدء المهمة'], ['browser', 'فتح المتصفح'], ['login', 'دخول البنك'], ['dash', 'لوحة البنك'], ['bell', 'إشعارات البنك'],
  ['read', 'قراءة الأرصدة'], ['tx', 'التحويلات'], ['txnav', 'شاشات التحويلات'], ['cards', 'البطاقات'], ['stmt', 'كشوف الحساب'], ['store', 'حفظ النتائج'], ['rcpt', 'الإيصالات'], ['logout', 'الخروج من البنك'],
];
const STEP_KEYS = new Set(STEPS.map((x) => x[0]));
export const stepLabel = (k) => { const f = STEPS.find((x) => x[0] === k); return f ? f[1] : ''; };
// قيمة آمنة للإرسال للقاعدة: مفتاح معروف بس (مفيش نص حر ولا أرقام)
export const safeStep = (k) => (STEP_KEYS.has(String(k || '')) ? String(k) : '');

// علامات زمنية ⇒ ثواني لكل مرحلة (من غير أي قيمة): marks = [[step, msعند بدايتها], …] بترتيب الحدوث.
//  مدة المرحلة = من بدايتها لبداية اللي بعدها (الأخيرة لحد tEnd). 'start' = من بداية السكربت (t0) لأول علامة.
//  prep = من بداية الـjob (BM_BAL_T0 بالمللي من الـworkflow) لحد بداية السكربت (t0). المرحلة المتكررة بتتجمّع.
export function tmFrom(t0, marks, j0, tEnd) {
  const o = {}; const j = Number(j0) || 0, end = Number(tEnd) || Date.now();
  if (j > 0 && t0 > j && t0 - j < 9e5) o.prep = Math.round((t0 - j) / 100) / 10;
  const m = (marks || []).filter((x) => x && STEP_KEYS.has(x[0]) && Number.isFinite(x[1])).slice().sort((a, b) => a[1] - b[1]);
  if (!m.length) return o;
  if (m[0][1] > t0) o.start = Math.round((m[0][1] - t0) / 100) / 10;
  for (let i = 0; i < m.length; i++) { const [k, t] = m[i], n = i + 1 < m.length ? m[i + 1][1] : end; if (n < t) continue; o[k] = Math.round(((o[k] || 0) + (n - t) / 1000) * 10) / 10; }
  return o;
}
// إجمالي ثواني المراحل (من غير prep — ده قبل السكربت) للملخص
export function tmTotal(tm) { let s = 0; for (const k of Object.keys(tm || {})) if (k !== 'prep' && typeof tm[k] === 'number') s += tm[k]; return Math.round(s); }
export const tmSummary = (tm) => { const s = tmTotal(tm); return s > 0 ? '⏱ ' + s + ' ث' + (tm && typeof tm.prep === 'number' ? ' (+' + Math.round(tm.prep) + ' تجهيز)' : '') : ''; };

// النطاق السريع: القاعدة بترجّع scope:'quick' (855) · البيئة BM_BAL_QUICK=0 بتقفله (⇒ يتعامل كـ«مزامنة الآن» العادية)
export const isQuick = (cfg, env) => !!cfg && cfg.scope === 'quick' && String((env || {}).BM_BAL_QUICK || '') !== '0';
// النطاق الفعلي بعد المفتاح: quick شغال ⇒ {scope:'quick', nav:false} · quick مقفول (BM_BAL_QUICK=0) ⇒ ينزل لـ«مزامنة الآن» العادية {scope:'full', nav:false}
//  (مش أتقل: لو سبنا scope='quick' زي ما هو كان bank_balance بيعتبره مجدولة كاملة ⇒ بطاقات + كشوف) · أي نطاق تاني بيرجع زي ما هو.
export function effScope(cfg, env) {
  const c = cfg || {}; const quick = isQuick(c, env);
  if (quick) return { scope: 'quick', nav: false, quick: true };
  if (c.scope === 'quick') return { scope: 'full', nav: false, quick: false };
  return { scope: c.scope, nav: c.nav, quick: false };
}

// انتظار بشرط بدل النوم الثابت: بيرجع أول ما الشرط يتحقق (أو بعد cap). FAST مقفول ⇒ ينام المدة القديمة كاملة.
//  fn: دالة async بترجع truthy لما الشرط يتحقق · cap: أقصى انتظار (= الانتظار القديم) · every: فاصل الفحص.
export async function until(fn, cap, every = 150, fast = true, sleepFn) {
  const sleep = sleepFn || ((ms) => new Promise((r) => setTimeout(r, ms)));
  if (!fast) { await sleep(cap); return false; }
  const end = Date.now() + Math.max(0, cap);
  for (;;) { let v = false; try { v = await fn(); } catch { v = false; } if (v) return true; if (Date.now() >= end) return false; await sleep(Math.min(every, Math.max(10, end - Date.now()))); }
}
