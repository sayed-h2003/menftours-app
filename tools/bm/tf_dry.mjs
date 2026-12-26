// (V4.928 · bmdry928 · 761) 🧪 «التجربة الجافة» لزر التحويل — أدوات الحارس الصارم (وحدة لوحدها من غير أي اتصال؛ اختبارها: transfer_dryrun.mjs).
//  التجربة الجافة = دخول Maker ⇒ فتح شاشة التحويل في البنك (IBM/ACH) ⇒ اختيار الحساب والمستفيد وكتابة المبلغ والوصف ⇒ **وقوف** — من غير أي ضغطة
//  تأكيد/تقديم/إرسال/طلب رمز، ومن غير أي طلب كتابة على مسارات التحويل/OTP. الهدف: لقطات + تسجيل الطلبات (أسماء بس) علشان نكمّل التقديم الحقيقي بعدين.
//  الحارس هنا **في الكود** (مش إعداد): 3 طبقات مستقلة —
//   ① clickDenied: أي ضغطة من السكربت على عنصر نصه/خصائصه فيها تأكيد/تقديم/OTP/إرسال/طلب رمز ⇒ خطأ (DryRefuse) والتجربة بتقف.
//   ② PAGE_GUARD (init script في الصفحة نفسها): ضغطات/Enter/submit على نفس العناصر بتتلغي قبل ما كود البنك يشوفها + form.submit/requestSubmit مقفولين.
//   ③ dryNet (Playwright route): أي طلب لمسار شكله OTP/تأكيد/تقديم (حتى GET) + أي كتابة لمسار تحويل/مستفيد/تحقق/رسوم ⇒ abort ويتسجّل (الأسماء بس).
//   (وفوقهم الحارس الأصلي guardRoute/assertDirect: أي كتابة غير الدخول/الخروج/التجديد ممنوعة، والتسليح armOnce عمره ما بيتعمل في الوضع ده.)
import { maskPath, safeKey } from './lib.mjs';

// كلمات بتمنع الضغط (نص العنصر أو خصائصه أو الزرار/الرابط اللي هو جواه). type="submit" محسوب: زرار تقديم = ممنوع حتى لو مكتوب عليه «التالي».
export const CLICK_DENY_SRC = String.raw`confirm|submit|\botp\b|one[\s_-]?time|verif|execut|authori[sz]|approv|\bsend\b|resend|\bpay\b|pay[\s_-]?now|transfer[\s_-]?now|proceed|token|passcode|تأكيد|تاكيد|أكّد|أكد|اكد|إرسال|ارسال|أرسل|ارسل|طلب\s*(ال)?رمز|رمز|تحقق|تنفيذ|نفّذ|نفذ|اعتماد|اعتمد|موافق|تصريح|صرّح|صرح|إتمام|اتمام|تحويل\s*الآن|حوّل|حول\s*الآن|ادفع|دفع\s*الآن|استمر|متابعة|التالي|\bnext\b|\bcontinue\b|مستفيد\s*جديد|(إضافة|اضافة|أضف|اضف)\s*مستفيد|new[\s_-]*benef|add[\s_-]*benef`;   // (929) «استمر» = الخطوة اللي بعدها مراجعة/تقديم · «مستفيد جديد» = كتابة
export const CLICK_DENY = new RegExp(CLICK_DENY_SRC, 'i');
// النص اللي بيتفحص لعنصر (نفس الدالة بتتنفّذ جوه الصفحة) — النص + الخصائص المهمة + الزرار/الرابط الأب
export const ELEM_INFO_SRC = `function (el) {
  var A = ['id', 'name', 'type', 'value', 'title', 'aria-label', 'formcontrolname', 'class', 'href', 'routerlink', 'ng-reflect-router-link', 'data-action', 'data-testid', 'mattooltip', 'ng-reflect-message'];
  var one = function (e) { if (!e || e.nodeType !== 1) return ''; var s = String(e.innerText || e.textContent || '').slice(0, 200);
    for (var i = 0; i < A.length; i++) { var v = e.getAttribute(A[i]); if (v) s += ' ' + String(v).slice(0, 120); } return s; };
  var s = one(el), p = el && el.closest ? el.closest('button, a, [role="button"], input[type="submit"], input[type="button"], [role="menuitem"]') : null;
  if (p && p !== el) s += ' | ' + one(p);
  return s.replace(/\\s+/g, ' ');
}`;
// eslint-disable-next-line no-new-func
export const elemInfo = new Function('return ' + ELEM_INFO_SRC)();
// (929) ضغطات الاختيار المسموحة **بالنص بالظبط** (بعد توحيد المسافات) — أزرار عرض/تنقّل بس في شاشة البنك الحقيقية (تجربة #511):
//  «حدد حساب المرسل منه» بيفتح قايمة الحسابات · «المستفيدين المسجلين» بيفتح قايمة المستفيدين · «اختار من المستفيدين» بيثبّت المستفيد المختار في الفورم.
//  أي زرار تاني بالاسم ممنوع (والحارس clickDenied بيتفحص برضه — الرفض بيكسب). صفوف القوايم (حساب/مستفيد) بتتضغط بـ clickDenied بس لأن نصها متغيّر.
export const DRY_ALLOW = Object.freeze({
  acct: Object.freeze(['حدد حساب المرسل منه']),
  benefList: Object.freeze(['المستفيدين المسجلين']),
  benefPick: Object.freeze(['اختار من المستفيدين']),
});
export const DRY_CONTINUE = Object.freeze(['استمر']);   // بنقرا حالته بس (مفعّل/لأ) — عمره ما بيتضغط
const nT = (t) => String(t || '').replace(/[\u200f\u200e]/g, '').replace(/\s+/g, ' ').trim();
export function allowedText(t, list) { const x = nT(t); return !!x && (list || []).some((a) => nT(a) === x); }
export function clickDenied(info) { const s = String(info || ''); const m = CLICK_DENY.exec(s); return m ? { deny: true, hit: m[0].slice(0, 20) } : { deny: false, hit: '' }; }

// ② حارس الصفحة: بيتحط بـ ctx.addInitScript في الوضع الجاف بس، وبيتسلّح بعد الدخول (sessionStorage.__bmdry = '1') — صفحة الدخول نفسها مش متأثرة.
export const PAGE_GUARD = `(function () {
  if (window.__bmdryG) return; window.__bmdryG = 1; window.__bmdryBlocked = 0;
  var RX = new RegExp(${JSON.stringify(CLICK_DENY_SRC)}, 'i'), info = ${ELEM_INFO_SRC};
  var armed = function () { try { return sessionStorage.getItem('__bmdry') === '1'; } catch (e) { return false; } };
  var stop = function (e) { e.preventDefault(); e.stopImmediatePropagation(); window.__bmdryBlocked = (window.__bmdryBlocked || 0) + 1; };
  var SEL = 'button, a, [role="button"], input[type="submit"], input[type="button"], input[type="image"], [role="menuitem"], [role="option"], mat-option, [onclick], [routerlink]';
  ['click', 'dblclick', 'auxclick', 'mousedown', 'mouseup', 'pointerdown', 'pointerup', 'touchstart', 'touchend', 'keydown', 'keyup', 'keypress', 'submit'].forEach(function (t) {
    window.addEventListener(t, function (e) {
      if (!armed()) return;
      if (t === 'submit') return window.__bmauxTxt ? undefined : stop(e);   // (840) __bmauxTxt = نص الزرار اللي tf_aux بيضغطه دلوقتي بس
      if (/^key/.test(t) && e.key !== 'Enter' && e.key !== ' ' && e.key !== 'Spacebar') return;
      var el = e.target && e.target.closest ? e.target.closest(SEL) : null;
      if (!el && /^key/.test(t) && e.key === 'Enter' && e.target && e.target.form) return stop(e);   // Enter جوه خانة في فورم = تقديم ضمني
      // (943) تاب «مستفيد جديد» جوه شاشة التحويل (id بالظبط bm-tab-header-N + النص بالظبط) — تبديل عرض بس؛ أي زرار تاني بالنص ده لسه ممنوع
      var tb = e.target && e.target.closest ? e.target.closest('[id^="bm-tab-header-"]') : null;
      if (tb && !/^key/.test(t) && /^bm-tab-header-\\d+$/.test(tb.id) && String(tb.innerText || '').replace(/\\s+/g, ' ').trim() === 'مستفيد جديد') return;
      // (V4.950) الجاف لحد المراجعة: «استمر» بالنص بالظبط، والسكربت بيفتحها لحظة الضغطة الواحدة بس
      if (window.__bmdryCont === 1 && el && !/^key/.test(t) && String(el.innerText || '').replace(/\\s+/g, ' ').trim() === 'استمر') return;
      if (window.__bmauxTxt && el && !/^key/.test(t) && String(el.innerText || '').replace(/[\\u200e\\u200f]/g, '').replace(/\\s+/g, ' ').trim() === window.__bmauxTxt) return;   // (840)
      if (el && RX.test(info(el))) stop(e);
    }, true);
  });
  try { var ps = HTMLFormElement.prototype.submit, pr = HTMLFormElement.prototype.requestSubmit;
    HTMLFormElement.prototype.submit = function () { if (armed()) { window.__bmdryBlocked++; return; } return ps.call(this); };
    if (pr) HTMLFormElement.prototype.requestSubmit = function (s) { if (armed()) { window.__bmdryBlocked++; return; } return pr.call(this, s); };
  } catch (e) { /* */ }
})();`;

// ③ حارس الشبكة الجاف: أي طريقة على مسار OTP/تأكيد/تقديم · وأي كتابة على تحويل/مستفيد/تحقق/رسوم/دفع
export const NET_DENY_ANY = /(^|[/_.-])(otp|one-?time|send-?(code|otp|sms)|resend|challenge|soft-?token|confirm\w*|submit\w*|execut\w*|initiat\w*|authori[sz]\w*|approv\w*|verify\w*)([/_.?-]|$)/i;
export const NET_DENY_WRITE = /transfer|beneficiar|validat|fees?\b|calculat|payment|\bpay\b|otp|token|confirm|submit|execut|initiat|approv/i;
export const STATIC_RX = /\.(svg|png|jpe?g|gif|webp|ico|bmp|css|js|mjs|map|woff2?|ttf|otf|eot)$/i;
export function dryNet(method, url, origin) {
  let u; try { u = new URL(url); } catch { return { block: true, rule: 'dry-bad-url' }; }
  if (origin && u.origin !== origin) return { block: false, rule: '' };   // موقع تاني: الحارس الأصلي هو اللي بيقرر (بيمنع الكتابة)
  const p = u.pathname, m = String(method || '').toUpperCase();
  // (929) ملفات ثابتة (أيقونات/خطوط/ستايل/سكربت) بـGET برا /api/ ⇒ مش طلبات (تجربة #511 منعت soft-token-inactive.svg)
  if ((m === 'GET' || m === 'HEAD') && STATIC_RX.test(p) && !/\/api\//i.test(p)) return { block: false, rule: '' };
  if (NET_DENY_ANY.test(p)) return { block: true, rule: 'dry-otp-confirm' };
  if (!['GET', 'HEAD', 'OPTIONS'].includes(m) && NET_DENY_WRITE.test(p)) return { block: true, rule: 'dry-write' };
  return { block: false, rule: '' };
}

// (bmach · 24/12) استعلام رسوم «بنك محلي»: الاستثناء الوحيد من منع الكتابة قبل «استمر» — مساران بالظبط، POST، من غير query، وكل أسماء الحقول من القايمة (استعلام بيرجّع الرسوم، مش تقديم)
//  عادي: ach/calculateFees {amount, paymentType, cif, transferType} · لحظي: ipn/calculateSwiftFees {amount, paymentType, cif, swiftCode}
export const FEES_RX = /^(?:\/[\w-]+)?\/api\/corporate\/outside-transfer\/(?:ach\/calculateFees|ipn\/calculateSwiftFees)$/;
export function feesQuery(method, url, origin, body) {
  let u, b; try { u = new URL(url); b = JSON.parse(String(body || '')); } catch { return false; }
  if (String(method || '').toUpperCase() !== 'POST' || !origin || u.origin !== origin || u.search || u.hash || !FEES_RX.test(u.pathname)) return false;
  if (!b || typeof b !== 'object' || Array.isArray(b)) return false;
  const k = Object.keys(b); if (k.includes(/\/ach\//.test(u.pathname) ? 'swiftCode' : 'transferType')) return false;   // كل مسار بحقوله
  return ['amount', 'paymentType', 'cif'].every((x) => k.includes(x)) && k.every((x) => /^(amount|paymentType|cif|transferType|swiftCode)$/.test(x) && (b[x] === null || typeof b[x] !== 'object'));
}
// (bmach) سطر البنك عن ميعاد التنفيذ («سيتم تنفيذ التحويلات المنفذة بعد الساعة … في يوم العمل التالي») = تنبيه مش خطأ (تجربة #608)
export const isNotice = (t) => /^\s*سيتم\s+تنفيذ\s+التحويلات\s[^\n]{0,80}يوم\s+العمل\s+التالي\s*\.?\s*$/.test(String(t || ''));

// أسماء الحقول + الأنواع بس (من غير أي قيمة) — لجسم الطلب/الرد: ['amount:num', 'transferDetails.toAccount:str', 'items[]:obj', …]
export function keyShape(v, pre = '', out = [], d = 0) {
  if (out.length >= 60 || d > 4) return out;
  if (Array.isArray(v)) { out.push((pre || '') + '[]:' + (v.length ? tName(v[0]) : 'empty')); if (v[0] && typeof v[0] === 'object') keyShape(v[0], (pre || '') + '[]', out, d + 1); return out; }
  if (v && typeof v === 'object') {
    for (const k of Object.keys(v).slice(0, 40)) {
      const kn = safeKey(k) ? k : '<مفتاح>'; const p = pre ? pre + '.' + kn : kn; const x = v[k];
      if (x && typeof x === 'object') keyShape(x, p, out, d + 1); else out.push(p + ':' + tName(x));
      if (out.length >= 60) break;
    }
  }
  return out;
}
const tName = (x) => (x === null || x === undefined ? 'null' : Array.isArray(x) ? 'arr' : typeof x === 'object' ? 'obj' : typeof x === 'number' ? 'num' : typeof x === 'boolean' ? 'bool' : 'str');
// جسم طلب (نص) ⇒ أسماء الحقول: JSON ⇒ keyShape · form-urlencoded ⇒ الأسماء · غير كده ⇒ النوع والطول بس
export function bodyShape(txt, ct) {
  const s = String(txt || ''); if (!s) return { kind: 'empty' };
  if (/json/i.test(ct || '') || /^\s*[[{]/.test(s)) { try { return { kind: 'json', keys: keyShape(JSON.parse(s)) }; } catch { /* */ } }
  if (/x-www-form-urlencoded/i.test(ct || '')) { try { return { kind: 'form', keys: [...new URLSearchParams(s).keys()].filter(safeKey).slice(0, 40) }; } catch { /* */ } }
  return { kind: 'other', len: s.length };
}
// أسماء الرؤوس غير القياسية بس (القيم عمرها ما بتتسجّل) — علشان نعرف لو فيه رأس زي otp / x-form-id
const STD_HDR = /^(accept|accept-language|accept-encoding|content-type|content-length|user-agent|origin|referer|cookie|connection|host|sec-[\w-]+|priority|pragma|cache-control|dnt|upgrade-insecure-requests)$/i;
export const hdrNames = (h) => Object.keys(h || {}).map((k) => k.toLowerCase()).filter((k) => !STD_HDR.test(k) && safeKey(k)).sort().slice(0, 20);
export const queryNames = (url) => { try { return [...new Set([...new URL(url).searchParams.keys()])].filter(safeKey).slice(0, 20).sort(); } catch { return []; } };
export const tail4 = (s) => { const d = String(s || '').replace(/\s+/g, ''); return d ? '••••' + d.slice(-4) : ''; };
export const maskedPath = (url) => { try { return maskPath(new URL(url).pathname); } catch { return ':bad'; } };

// تعليم العناصر اللي لازم تتغطّى في اللقطة (بيتنفّذ جوه الصفحة): كل الخانات/القوايم/الاختيارات + أي نص فيه ≥4 أرقام (حسابات/أرصدة/مبالغ/تواريخ)
//  + أي نص فيه قيمة من القيم السرية (اسم/لقب المستفيد، الوصف…). اللقطة بعد كده بـ mask على [data-bmdry-m].
//  (929) arg ممكن يبقى { sec, extra }: extra = selector إضافي يتغطّى كله (صفوف قوايم الحسابات/المستفيدين في لقطة القايمة)
export function markSensitive(arg) {
  const secrets = Array.isArray(arg) ? arg : (arg && arg.sec) || [], extra = arg && !Array.isArray(arg) ? arg.extra : '', ovl = arg && !Array.isArray(arg) ? arg.ovl : '';
  document.querySelectorAll('[data-bmdry-m]').forEach((e) => e.removeAttribute('data-bmdry-m'));
  const norm = (s) => String(s || '').replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x660)).replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 0x6f0));
  const sec = (secrets || []).map(norm).filter((x) => x && x.length >= 3);
  let n = 0;
  const tag = (el) => { if (el && el.nodeType === 1 && !el.hasAttribute('data-bmdry-m')) { el.setAttribute('data-bmdry-m', '1'); n++; } };
  const w = document.createTreeWalker(document.body || document.documentElement, NodeFilter.SHOW_TEXT);
  while (w.nextNode()) {
    const t = norm(w.currentNode.nodeValue); if (!t.trim()) continue;
    if (((t.match(/\d/g) || []).length >= 4) || sec.some((s) => t.includes(s))) tag(w.currentNode.parentElement);
  }
  document.querySelectorAll('input, textarea, select, mat-select, ng-select, [role="combobox"], [role="listbox"], [role="option"], mat-option, .ng-value, [contenteditable="true"], iframe, canvas').forEach(tag);
  if (extra) { try { document.querySelectorAll(extra).forEach(tag); } catch (e) { return -1; } }
  // (930 · #517) أي نص جوه درج/نافذة/كارت (أسماء المستفيدين/الحسابات التانية) يتغطّى — حتى لو مفيهوش أرقام ومش من القيم السرية
  //  المسموح يفضل مقري: نص أزرار/عناوين قصير من غير أرقام (×، «من»، «مسح»، «اختار من المستفيدين»…)
  const ui = 'button, [role="button"], h1, h2, h3, h4, h5, mat-chip, [class*="chip"], label';
  if (ovl !== undefined) {
    let roots = []; try { roots = [...document.querySelectorAll((ovl ? ovl + ', ' : '') + '[data-bmdry-card], [data-bmdry-root]')]; } catch (e) { return -1; }
    for (const r of roots) {
      const w2 = document.createTreeWalker(r, NodeFilter.SHOW_TEXT);
      while (w2.nextNode()) {
        const node = w2.currentNode, t = norm(node.nodeValue).trim(), el = node.parentElement; if (!t || !el) continue;
        if (el.closest('[data-bmdry-m]')) continue;
        const keep = !/\d/.test(t) && t.length <= 30 && el.closest(ui) && !el.closest('[data-bmdry-card]');
        if (!keep) tag(el);
      }
    }
  }
  return n;
}
// (930) فحص هندسي مستقل (بيتنفّذ قبل اللقطة): كل نص مقري ظاهر جوه درج/كارت لازم مركزه يقع جوه مستطيل عنصر متغطّي ⇒ يرجّع عدد اللي برا الغطا
export function shotCover(ovl) {
  const vis = (e) => !!(e.offsetWidth || e.offsetHeight || e.getClientRects().length);
  const masks = [...document.querySelectorAll('[data-bmdry-m]')].map((e) => e.getBoundingClientRect()).filter((r) => r.width && r.height);
  const ui = 'button, [role="button"], h1, h2, h3, h4, h5, mat-chip, [class*="chip"], label';
  let roots = []; try { roots = [...document.querySelectorAll((ovl ? ovl + ', ' : '') + '[data-bmdry-card], [data-bmdry-root]')].filter(vis); } catch (e) { return -1; }
  let n = 0;
  for (const r of roots) {
    const w = document.createTreeWalker(r, NodeFilter.SHOW_TEXT);
    while (w.nextNode()) {
      const t = String(w.currentNode.nodeValue || '').trim(), el = w.currentNode.parentElement;
      if (!t || !el || !/[\p{L}\p{N}]/u.test(t) || !vis(el)) continue;
      if (!/\d/.test(t) && t.length <= 30 && el.closest(ui) && !el.closest('[data-bmdry-card]')) continue;
      const rg = document.createRange(); rg.selectNodeContents(w.currentNode);
      for (const b of rg.getClientRects()) { if (!b.width || !b.height) continue; const x = b.left + b.width / 2, y = b.top + b.height / 2;
        if (!masks.some((m) => x >= m.left && x <= m.right && y >= m.top && y <= m.bottom)) { n++; break; } }
    }
  }
  return n;
}
// (930) فحص قبل اللقطة: عدد النصوص المقرية (حروف/أرقام) جوه الأدراج/الكروت اللي مش تحت غطا ⇒ لازم 0 (وبتتغطّى لو لقيناها — fail-closed)
export function shotAudit(ovl) {
  const vis = (e) => !!(e.offsetWidth || e.offsetHeight || e.getClientRects().length);
  const ui = 'button, [role="button"], h1, h2, h3, h4, h5, mat-chip, [class*="chip"], label';
  let roots = []; try { roots = [...document.querySelectorAll((ovl ? ovl + ', ' : '') + '[data-bmdry-card], [data-bmdry-root]')].filter(vis); } catch (e) { return -1; }
  let n = 0;
  for (const r of roots) {
    const w = document.createTreeWalker(r, NodeFilter.SHOW_TEXT);
    while (w.nextNode()) {
      const t = String(w.currentNode.nodeValue || '').trim(), el = w.currentNode.parentElement;
      if (!t || !el || !/[\p{L}\p{N}]/u.test(t) || el.closest('[data-bmdry-m]') || !vis(el)) continue;
      if (!/\d/.test(t) && t.length <= 30 && el.closest(ui) && !el.closest('[data-bmdry-card]')) continue;
      el.setAttribute('data-bmdry-m', '1'); n++;
    }
  }
  return n;
}

// قراءة شكل الفورم (من غير قيم): الخانات (النوع/الاسم/العنوان/مطلوبة) + نصوص الأزرار الظاهرة (عناوين قصيرة من غير أرقام)
export function readFormShape() {
  const vis = (e) => !!(e.offsetWidth || e.offsetHeight || e.getClientRects().length);
  const clean = (s, n) => { s = String(s || '').replace(/\s+/g, ' ').trim(); if ((s.match(/\d/g) || []).length >= 4) return '«رقم»'; return s.slice(0, n || 60); };
  const lab = (e) => { const id = e.id; let l = id ? document.querySelector('label[for="' + CSS.escape(id) + '"]') : null; if (!l) l = e.closest('label, mat-form-field, .form-group, .mat-mdc-form-field'); const t = l ? (l.querySelector('label, mat-label') || l).innerText : (e.getAttribute('aria-label') || e.getAttribute('placeholder') || ''); return clean(t, 60); };
  const fields = [...document.querySelectorAll('input, textarea, select, mat-select, ng-select, [role="combobox"]')].filter(vis).slice(0, 40).map((e) => ({
    tag: e.tagName.toLowerCase(), type: e.getAttribute('type') || '', name: clean(e.getAttribute('formcontrolname') || e.getAttribute('name') || e.id || '', 40), label: lab(e), req: e.required || e.getAttribute('aria-required') === 'true' || undefined }));
  const buttons = [...document.querySelectorAll('button, [role="button"], input[type="submit"], input[type="button"]')].filter(vis).slice(0, 30)
    .map((e) => ({ t: clean(e.innerText || e.value || e.getAttribute('aria-label') || '', 40), type: e.getAttribute('type') || '', dis: e.disabled || undefined })).filter((b) => b.t && b.t !== '«رقم»');
  return { fields, buttons };
}
