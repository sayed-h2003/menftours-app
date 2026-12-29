// (840 · bnk955) شاشتين جداد فوق نفس جلسة bank_transfer.mjs — في ملف لوحدهم عشان ما يلمسوش التحويلات الشغالة:
//  ① add = إضافة مستفيد لقائمة بنك مصر نفسها (/beneficiary-management/new-beneficiary): validate/account ⇒ validate ⇒ POST واحد برأس otp ⇒ ينتظر أدمن البنك.
//  ② own = تحويل بين حسابات الشركة (/transfers/transfers-self/bank): POST inside-transfer/own واحد (في الجلسة المسجّلة من غير رمز ⇒ bm_own_go قبل آخر ضغطة · ولو البنك طلب رمز ⇒ مسار الرمز العادي).
//  ⚠️ المسارات وأسماء الحقول من تسجيل المالك (ENDPOINTS.md)، لكن **عناصر الشاشتين لسه ما اتسجّلتش** ⇒ البحث بالمعرّفات المعروفة من شاشات التحويل ثم بالعناوين. أي عنصر ناقص/مكرر ⇒ وقوف بسبب واضح
//   + لقطة مغطّاة + شكل الشاشة (أسماء العناصر من غير قيم) في التقرير.
//  الحارس auxWrite: أي كتابة من الصفحة غير المسموح للنوع والمرحلة بالظبط (المسار + الجسم مطابق للطلب) بتتمنع. الجاف: التحقق (validate) بس، والطلب النهائي ممنوع دايماً.
//  رقم الحساب هو الحَكَم؛ اختلاف الاسم = تنبيه (names) بس.
import * as L from './lib.mjs';
import * as D from './tf_dry.mjs';
import * as N from './tf_newbene.mjs';

const PRE = '^(?:\\/[\\w-]+)?\\/api\\/corporate\\/';
export const ADD_RX = new RegExp(PRE + 'non-financial\\/beneficiaries\\/cif\\/([^/]+)(\\/validate\\/account|\\/validate)?\\/?$');
export const OWN_RX = new RegExp(PRE + 'inside-transfer\\/own\\/?$');
const ADD_KEYS = /^(cif|currency|bankIdentifier|beneficiary(AccessType|AccountNumber|Name|NetworkType|NickName|PaymentType))$/;
const OWN_KEYS = /^(amount|beneficiaryType|cif|fromAccount|reason|toAccount|toCif)$/;
const LIM = { account: 3, validate: 2, final: 1 };
// رقم الحساب: الآيبان الكامل لازم يطابق بالحرف؛ غير كده الرقم من غير أصفار البداية
const key = (v) => N.acctNum(v) || N.cleanAcct(v).replace(/\D/g, '').replace(/^0+/, '');
export function sameAcct(a, b) { const x = N.cleanAcct(a), y = N.cleanAcct(b); if (!x || !y) return false; if (/^EG/.test(x) && /^EG/.test(y)) return x === y; return !!key(x) && key(x) === key(y); }
const empty = (v) => v === null || v === undefined || v === '' || v === false || (Array.isArray(v) && !v.length);
export function bankIdOk(id, a) {   // كود البنك في الطلب = بنك المستفيد
  const s = N.cleanAcct(id); if (!s) return a.kind === 'ibm' || /^EG/.test(N.cleanAcct(a.acct));   // الآيبان فيه كود البنك
  if (a.kind === 'ibm') return s === '0002' || s === '2' || /^BMISEG/.test(s);
  return s === String(a.bank_code || '-') || (!!a.bic && s.slice(0, 8) === N.cleanAcct(a.bic).slice(0, 8));
}
/* كل كتابة من الصفحة ⇒ { ok, why, step } — why من غير قيم.
   c = { mode:'add'|'own', dry, stage:'fill'|'continue'|'confirm'|'otp'|'final'|'done', method, path, search, body, otp (قيمة رأس otp), useOtp (كتبنا رمز؟), n:{account,validate,final}, cif, add, own } */
export function auxWrite(c) {
  const no = (why, step) => ({ ok: false, why, step: step || '' }), p = String(c.path || '');
  if (String(c.method).toUpperCase() !== 'POST') return no('method');
  let j = null; try { j = JSON.parse(String(c.body || '')); } catch { /* */ }
  const obj = j && typeof j === 'object' && !Array.isArray(j);
  if (c.mode === 'add') {
    const m = ADD_RX.exec(p); if (!m) return no('path');
    const step = m[2] === '/validate/account' ? 'account' : m[2] === '/validate' ? 'validate' : 'final';
    if (c.search) return no('query', step); if (!obj) return no('body', step);
    if (!c.cif || decodeURIComponent(m[1]) !== String(c.cif)) return no('cif', step);
    if (!c.add) return no('no-request', step);
    if ((c.n[step] || 0) >= LIM[step]) return no('again', step);
    if (step === 'account') {
      if (!['fill', 'continue'].includes(c.stage)) return no('stage', step);
      if (c.otp) return no('otp-early', step);
      if (!sameAcct(j.account, c.add.acct)) return no('acct', step);
      return netOk(j.networkType, c.add) ? { ok: true, why: '', step } : no('network', step);
    }
    if (step === 'validate' ? !['fill', 'continue'].includes(c.stage) : c.stage !== 'final') return no('stage', step);
    if (step === 'validate' ? !!c.otp : !c.otp || !c.useOtp) return no(step === 'validate' ? 'otp-early' : 'no-otp', step);
    if (step === 'final' && c.dry) return no('dry', step);
    if (Object.keys(j).some((k) => !ADD_KEYS.test(k) && !empty(j[k]))) return no('keys', step);
    if (!sameAcct(j.beneficiaryAccountNumber, c.add.acct)) return no('acct', step);
    if (!bankIdOk(j.bankIdentifier, c.add)) return no('bank', step);
    if (!netOk(j.beneficiaryNetworkType, c.add)) return no('network', step);
    if (!empty(j.currency) && String(j.currency).toUpperCase() !== String(c.add.cur || 'EGP').toUpperCase()) return no('cur', step);
    if (!empty(j.cif) && String(j.cif) !== String(c.cif)) return no('cif', step);
    if (empty(j.beneficiaryName)) return no('name', step);
    return { ok: true, why: '', step };
  }
  if (c.mode === 'own') {
    if (!OWN_RX.test(p)) return no('path');
    const step = 'final', o = c.own;
    if (c.search) return no('query', step); if (!obj) return no('body', step); if (!o) return no('no-request', step);
    if (c.dry) return no('dry', step); if (c.stage !== 'final') return no('stage', step); if ((c.n.final || 0) >= 1) return no('again', step);
    if (!!c.otp !== !!c.useOtp) return no(c.otp ? 'otp-unexpected' : 'no-otp', step);
    if (Object.keys(j).some((k) => !OWN_KEYS.test(k) && !empty(j[k]))) return no('keys', step);
    const am = Number(N.normDigits(j.amount == null ? '' : j.amount).replace(/,/g, '')); if (!(am > 0) || Math.abs(am - Number(o.amount)) >= 0.005) return no('amount', step);
    if (!sameAcct(j.fromAccount, o.from)) return no('from', step); if (!sameAcct(j.toAccount, o.to)) return no('to', step); if (sameAcct(j.fromAccount, j.toAccount)) return no('same', step);
    if (!c.cif || [j.cif, j.toCif].some((x) => !empty(x) && String(x) !== String(c.cif))) return no('cif', step);
    return { ok: true, why: '', step };
  }
  return no('mode');
}
// القيم الحقيقية من قائمة البنك (bm_benef.net_type): داخل بنك مصر WIB · بنك محلي ACH
function netOk(v, a) { if (empty(v)) return true; const s = String(v).toUpperCase(); return a.kind === 'ibm' ? /^(WIB|IBM)$/.test(s) : /^(ACH|IPN)$/.test(s); }

const TOK = /EG(?:[ \u00a0-]?\d){27}|\d(?:[ \u00a0-]?\d)+/gi;
export function nums(text) {   // أرقام الحسابات في نص: { v, masked }
  const t = N.normDigits(text), o = [];
  for (const m of t.matchAll(TOK)) { const near = t.slice(Math.max(0, m.index - 3), m.index) + t.slice(m.index + m[0].length, m.index + m[0].length + 3); o.push({ v: N.cleanAcct(m[0]), masked: /[*•]|x{2,}/i.test(near) }); }
  return o;
}
const t4 = (v) => key(v).slice(-4);
// هل الحساب ظاهر؟ full (كامل) · tail (نجوم + آخر 4) · '' — amb: حسابات تانية ممكن تتلخبط معاه بآخر 4
export function shownAcct(text, acct, amb = []) {
  const ns = nums(text); if (ns.some((k) => !k.masked && k.v.length >= 6 && sameAcct(k.v, acct))) return 'full';
  if (amb.some((x) => !sameAcct(x, acct) && t4(x) === t4(acct))) return '';
  return ns.some((k) => k.masked && t4(acct).length === 4 && k.v.slice(-4) === t4(acct)) ? 'tail' : '';
}
// مراجعة إضافة المستفيد: الرقم ظاهر، أو مش معروض والبنك نفسه قبِل validate بنفس الرقم · رقم حساب تاني كامل ظاهر ⇒ لأ
export function reviewAdd(text, a, validated) {
  const s = shownAcct(text, a.acct), other = nums(text).some((k) => !k.masked && (/^EG\d{27}$/.test(k.v) || /^\d{12,17}$/.test(k.v)) && !sameAcct(k.v, a.acct));
  return { ok: !other && !!(s || validated), acct: s || (validated ? 'validated' : ''), ...(other ? { other: true } : {}) };
}
export function reviewOwn(text, o, all = []) {
  const am = N.amtStrict(text, o.amount).ok || N.amtAch(text, o.amount).ok, sm = N.reviewSummary(text), others = all.filter((x) => !sameAcct(x, o.from) && !sameAcct(x, o.to));
  const f = shownAcct(text, o.from, [o.to, ...others]), to = shownAcct(text, o.to, [o.from, ...others]), bad = others.some((x) => shownAcct(text, x, all));
  const amount = am && !(sm.amount != null && Math.abs(sm.amount - Number(o.amount)) >= 0.01);
  const why = [!amount && 'amount', !to && 'to', bad && 'other-acct'].filter(Boolean);
  return { ok: !why.length, why, amount, from: f, to, sum: sm };
}
export const otpBad = (t) => /(رمز|otp|token|code)[^\n]{0,60}(غير\s*(صحيح|صالح)|خطأ|خاطئ|منتهي|invalid|incorrect|wrong|expired)|(invalid|incorrect|wrong|expired)[^\n]{0,30}(otp|token|code)/i.test(String(t || ''));

const TXT = Object.freeze({
  cont: ['استمر', 'التالي', 'متابعة'], confirm: ['تأكيد', 'تأكيد الإضافة', 'تأكيد التحويل', 'تأكيد العملية', 'تأكيد الطلب', 'تنفيذ', 'تنفيذ التحويل', 'إضافة المستفيد', 'إضافة مستفيد', 'إضافة', 'حفظ'],
  final: ['تأكيد', 'تأكيد التحويل', 'تأكيد العملية', 'تنفيذ', 'تنفيذ التحويل', 'إضافة المستفيد', 'إضافة مستفيد', 'إضافة', 'تحقق', 'متابعة', 'إرسال'], check: ['تحقق', 'التحقق', 'تحقق من الحساب', 'التحقق من الحساب'],
  type: { ibm: ['داخل بنك مصر', 'بنك مصر', 'مستفيد داخل بنك مصر', 'حساب بنك مصر', 'حساب في بنك مصر', 'داخل البنك'], ach: ['بنك محلي', 'بنوك محلية', 'خارج بنك مصر', 'بنك آخر', 'بنك محلي آخر', 'بنوك أخرى', 'مستفيد بنك محلي', 'داخل مصر'] },
  from: ['حدد حساب المرسل منه', 'حدد الحساب المحول منه', 'حدد حساب المرسل', 'من حساب'], to: ['حدد حساب المرسل إليه', 'حدد حساب المرسل اليه', 'حدد الحساب المحول إليه', 'حدد حساب المستلم', 'حدد حساب المستفيد', 'إلى حساب', 'الى حساب'],
});
const NEVER = /resend|إعادة\s*(إرسال|ارسال)|اعادة\s*(إرسال|ارسال)|حذف|delete|remove/i;
const ROUTE = { add: 'beneficiary-management/new-beneficiary', own: 'transfers/transfers-self/bank' };
export const AR = { submitted: 'اتقدّم للبنك — ينتظر أدمن البنك', failed: 'ما اتقدّمش', unknown: 'مش معروف (اتبعت والرد مش واضح) — راجع موقع البنك', cancelled: 'اتلغى', 'otp-timeout': 'ما وصلش الرمز' };

// d = أدوات bank_transfer.mjs (الصفحة/اللقطات/اختيار البنك…) — مفيش state مشترك غير R
export function makeAux(cfg, d) {
  const mode = cfg.mode, dry = cfg.dry !== false, add = cfg.add || null, own = cfg.own || null, R = d.R, env = d.env;
  const S = { stage: 'fill', n: { account: 0, validate: 0, final: 0 }, writes: [], final: null, useOtp: false, val: null, vres: null, blocked: '', on: false, clicks: {} };
  const pg = () => d.page(), sleep = d.sleep, B = () => (R.tx.aux = R.tx.aux || {});
  const st = (s, v, x) => { R.dry.steps.push({ s, st: v, ...(x || {}) }); d.log('aux ' + s + ' ' + v); };
  const fail = (why, extra) => ({ st: 'failed', why, ...(extra || {}) });

  // ── الشبكة ── 'allow' | 'final' (يتبعت مرة واحدة من غير إعادة) | 'block' | null (القواعد العامة: قراءات + دخول/خروج)
  function route(rq, m, u) {
    let x; try { x = new URL(u); } catch { return null; }
    if (x.origin !== d.origin()) return null;
    if (['GET', 'HEAD', 'OPTIONS'].includes(m)) return S.on && (dry || !['otp', 'final', 'done'].includes(S.stage)) && !D.STATIC_RX.test(x.pathname) && D.NET_DENY_ANY.test(x.pathname) ? 'block' : null;
    const g = L.guard(m, u, d.origin()); if (g.ok && ['login', 'logout', 'refresh'].includes(g.rule)) return null;
    const h = rq.headers(); let pd = ''; try { pd = rq.postData() || ''; } catch { /* */ }
    const r = !S.on ? { ok: false, why: 'not-ready' } : auxWrite({ mode, dry, stage: S.stage, method: m, path: x.pathname, search: x.search, body: pd, otp: h.otp || h['x-otp'] || '', useOtp: S.useOtp, n: S.n, cif: d.cif(), add, own });
    const rec = { stage: S.stage, m, p: D.maskedPath(u), step: r.step || undefined, body: D.bodyShape(pd, h['content-type']), hdr: D.hdrNames(h), ok: r.ok, ...(r.why ? { why: r.why } : {}) };
    if (S.writes.length < 24) S.writes.push(rec);
    if (!r.ok) { if (!S.blocked || r.step) S.blocked = (r.step || 'other') + '-' + r.why; return 'block'; }
    S.n[r.step]++;
    if (r.step === 'final') { S.final = { rq, rec }; S.stage = 'done'; return 'final'; }
    return 'allow';
  }
  async function onResp(rs) {   // رد التحقق (الاسم من البنك + أخطاء)
    try {
      const p = new URL(rs.url()).pathname, m = ADD_RX.exec(p); if (mode !== 'add' || !m || !m[2] || rs.request().method() !== 'POST') return;
      let j = null; try { j = await rs.json(); } catch { /* */ } const o = (j && j.data && typeof j.data === 'object' ? j.data : j) || {}, e = o.validationErrors ?? (j && j.validationErrors);
      const bad = rs.status() >= 400 || (e && (Array.isArray(e) ? e.length : typeof e === 'object' ? Object.keys(e).length : String(e).trim())) || /^(fail|error)/i.test(String((j && j.status) || ''));
      const r = { http: rs.status(), bad: !!bad, msg: bad ? d.say((Array.isArray(e) ? e.map((q) => (q && typeof q === 'object' ? q.message || q.code || '' : q)).join(' ') : typeof e === 'string' ? e : '') || (j && j.message) || '') : '' };
      if (m[2] === '/validate/account') { r.num = o.accountNumber ? sameAcct(o.accountNumber, add.acct) : null; r.cust = String(o.customerName || '').replace(/\s+/g, ' ').trim().slice(0, 140); if (r.cust) { d.addSecret(r.cust); d.shotSec(r.cust); } S.vres = r; } else S.val = r;
    } catch { /* */ }
  }

  // ── الصفحة ──
  async function tap(loc, why, txt) {   // ضغطة على نص من قايمة السماح (في الجاف حارس الصفحة بيفتح للنص ده بس ولحظة الضغطة بس)
    const t = String(await loc.innerText().catch(() => '')).replace(/[\u200e\u200f]/g, '').replace(/\s+/g, ' ').trim(), info = await loc.evaluate(D.elemInfo).catch(() => '');
    if (NEVER.test(info) || (txt && !D.allowedText(t, txt))) { R.dry.refused.push({ why, hit: 'aux' }); throw new d.Stop('dry-refused', why); }
    await loc.scrollIntoViewIfNeeded({ timeout: 3000 }).catch(() => {});
    if (dry) await pg().evaluate((x) => { window.__bmauxTxt = x; }, t).catch(() => {});
    try { await loc.click({ timeout: 6000 }); R.dry.allowed_clicks.push(why); return true; } catch (e) { return false; } finally { if (dry) await pg().evaluate(() => { window.__bmauxTxt = ''; }).catch(() => {}); }
  }
  async function press(list, why) {   // زرار بالنص بالظبط — مرة واحدة لكل خطوة
    if (S.clicks[why]) throw new d.Stop('guard', 'aux-click-twice:' + why);
    const b = await d.findExact(list); if (!b) return 'not-found'; if (b.dis) return 'disabled';
    S.clicks[why] = 1; return (await tap(pg().locator('[data-bmdry-b="1"]').first(), why, list)) ? 'ok' : 'click-fail';
  }
  const settle = async (ms = 6000) => { await pg().waitForLoadState('networkidle', { timeout: ms }).catch(() => {}); await sleep(500); };
  async function halt(why, name) {   // وقوف + لقطة + شكل الشاشة
    await d.shot(name || 'stop'); R.dry.form = await pg().evaluate(D.readFormShape).catch(() => null); R.dry.shape = await shape(); st('stop', why); R.dry.halt = why; return fail(why);
  }
  async function shape() {   // أسماء العناصر بس (من غير قيم)
    return pg().evaluate(() => { const vis = (e) => !!(e.offsetWidth || e.offsetHeight || e.getClientRects().length), cl = (s, n) => String(s || '').replace(/\s+/g, ' ').trim().replace(/[\d٠-٩]+/g, '#').slice(0, n || 40);
      const root = document.querySelector('bm-legacy-stepper, lib-transfers, main') || document.body;
      return [...root.querySelectorAll('input, select, textarea, button, mat-select, ng-select, [role="combobox"], [role="tab"], [role="radio"], label, [id^="bm-tab"], [id^="trx-"]')].filter(vis).slice(0, 90).map((e) => ({ tag: e.tagName.toLowerCase(), id: cl(e.id), fc: cl(e.getAttribute('formcontrolname') || e.getAttribute('name')), type: cl(e.getAttribute('type')),
        t: e.matches('input, textarea, select') ? cl(e.getAttribute('placeholder') || e.getAttribute('aria-label')) : (e.innerText || '').length <= 40 ? cl(e.innerText) : 'len' + e.innerText.length, up: cl((e.parentElement && e.parentElement.closest('[id]') || {}).id), dis: e.disabled || undefined, ro: e.readOnly || undefined })); })
      .then((a) => JSON.parse(d.scrub(JSON.stringify(a)))).catch(() => []);
  }
  async function open(ready) {
    const rel = d.appBase() + '/' + ROUTE[mode];
    for (const [how, fn] of [['spa', () => d.dryNav(rel)], ['url', async () => { await pg().goto(d.origin() + rel, { waitUntil: 'domcontentloaded', timeout: 30000 }); await settle(10000); }]]) {
      try { await fn(); } catch (e) { if (e instanceof d.Stop) throw e; }
      if (await d.isLoginPage()) throw new d.Stop('unexpected', 'session-lost:aux');
      for (let w = 0; w < 16; w++) { if (await ready()) { R.dry.nav = how; R.dry.route = L.maskPath(new URL(pg().url()).pathname); return true; } await sleep(500); }
    }
    return false;
  }
  // خانات شاشة الإضافة ⇒ العلامة data-bmaux = acct | acct2 (تأكيد الرقم) | name | nick
  async function marks() {
    return pg().evaluate(() => {
      const vis = (e) => !!(e.offsetWidth || e.offsetHeight || e.getClientRects().length), out = {};
      document.querySelectorAll('[data-bmaux]').forEach((e) => e.removeAttribute('data-bmaux'));
      const lab = (e) => { const w = e.closest('[id$="-input"], mat-form-field, .form-group, .form-field') || (e.parentElement && e.parentElement.querySelectorAll('input, select, textarea').length === 1 ? e.parentElement : null), f = e.id && document.querySelector('label[for="' + CSS.escape(e.id) + '"]'), l = f || (w && w.querySelector('label, mat-label')) || e.closest('label');
        return [e.id, e.getAttribute('formcontrolname'), e.getAttribute('name'), e.getAttribute('placeholder'), e.getAttribute('aria-label'), w && w.id, l && l.innerText].filter(Boolean).join(' '); };
      const inp = [...document.querySelectorAll('input:not([type="radio"]):not([type="checkbox"]):not([type="hidden"])')].filter((e) => vis(e) && !e.closest('bm-legacy-side-panel, header, nav, [role="dialog"]') && !/search|بحث/i.test(lab(e)) && e.getAttribute('role') !== 'combobox').map((e) => ({ e, l: lab(e) }));
      const put = (k, a) => { a.forEach((x) => { x.e.setAttribute('data-bmaux', k); x.k = k; }); out[k] = a.length; };
      const AC = /iban|آيبان|ايبان|account.?(num|no)|رقم\s*(ال)?حساب/i, CF = /confirm|re-?enter|repeat|تأكيد|تاكيد|إعادة|اعادة/i, NK = /nick|لقب|مختصر|مستعار|الاسم\s*المفضل/i;
      put('nick', inp.filter((x) => NK.test(x.l))); const r = inp.filter((x) => !x.k);
      const ex = r.filter((x) => x.e.id === 'accountNumber'); put('acct2', r.filter((x) => AC.test(x.l) && CF.test(x.l))); put('acct', ex.length ? ex : r.filter((x) => !x.k && AC.test(x.l)));
      const nx = r.filter((x) => x.e.id === 'beneficiariesName'); put('name', nx.length ? nx : r.filter((x) => !x.k && /beneficiar\w*.?name|payee|اسم\s*(المستفيد|صاحب|الحساب)|الاسم/i.test(x.l)));
      out.type = 0; return out;
    }).catch(() => ({}));
  }
  const loc = (k) => pg().locator('[data-bmaux="' + k + '"]').first();
  async function pickType() {   // «داخل بنك مصر» / «بنك محلي»: بالنص بالظبط · العلامة data-bmaux-t
    const r = await pg().evaluate(([W, O]) => {
      const f = (s) => String(s || '').replace(/[\u200e\u200f\u0640]/g, '').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/\s+/g, ' ').trim(), vis = (e) => !!(e.offsetWidth || e.offsetHeight || e.getClientRects().length), w = W.map(f), o = O.map(f);
      document.querySelectorAll('[data-bmaux-t]').forEach((e) => e.removeAttribute('data-bmaux-t'));
      for (const s of document.querySelectorAll('select')) { if (!vis(s)) continue; const i = [...s.options].findIndex((x) => w.includes(f(x.text))); if (i >= 0 && [...s.options].some((x) => o.includes(f(x.text)))) { s.setAttribute('data-bmaux-t', '1'); return { how: 'select', i, n: 1 }; } }
      const all = [...document.querySelectorAll('button, [role="tab"], [role="radio"], [role="button"], mat-radio-button, label, .bm-radio, [id^="bm-tab-header"]')].filter((e) => vis(e) && !e.closest('header, nav, bm-legacy-side-panel'));
      let h = all.filter((e) => w.includes(f(e.innerText))); h = h.filter((e) => !h.some((x) => x !== e && e.contains(x)));
      if (h.length === 1) h[0].setAttribute('data-bmaux-t', '1'); return { how: 'click', n: h.length, other: all.some((e) => o.includes(f(e.innerText))) };
    }, [TXT.type[add.kind], TXT.type[add.kind === 'ibm' ? 'ach' : 'ibm']]).catch(() => ({ n: 0, err: 1 }));
    if (r.n > 1) return 'type-many'; if (!r.n) return r.other ? 'type-not-found' : 'none';   // مفيش اختيار نوع خالص ⇒ البنك/الشبكة بتتأكد من الحارس
    const l = pg().locator('[data-bmaux-t="1"]').first();
    if (r.how === 'select') await l.selectOption({ index: r.i }); else if (!(await tap(l, 'type', null))) return 'type-click';
    await settle(5000); return 'ok';
  }
  async function type(k, v, delay) {
    const l = loc(k); if (!(await l.isEditable().catch(() => false))) return false;
    await l.focus(); await l.fill(''); await l.pressSequentially(v, { delay: delay || 35 }); await pg().keyboard.press('Tab'); await settle(5000); return true;
  }
  const val = async (k) => loc(k).inputValue().catch(() => '');
  const typedOk = async () => { const m = await marks(); return m.acct === 1 && sameAcct(await val('acct'), add.acct); };
  const errs = async () => ((await d.formErrors().catch(() => [])) || []).filter((x) => !D.isNotice(x.t));
  const wrote = () => (S.blocked ? 'write-blocked:' + S.blocked : '');

  async function fillAdd() {
    st('open', (await open(async () => { const m = await marks(); return m.acct || (await d.findExact(TXT.type[add.kind])); })) ? 'ok' : 'not-found', { nav: R.dry.nav });
    if (!R.dry.nav) return halt('no-form', 'no-form');
    await d.shot('form');
    const ty = await pickType(); st('type', ty); if (/^type-/.test(ty)) return halt(ty);
    let m = await marks(); for (let w = 0; w < 10 && !m.acct; w++) { await sleep(500); m = await marks(); }
    R.dry.found = { ...m }; if (m.acct !== 1 || m.acct2 > 1) return halt(m.acct ? 'acct-many' : 'acct-not-found');
    const wantBank = add.kind === 'ach', bank = async () => { const bm = await d.newAchMark(); return { n: bm.bank, st: d.bankState(bm, bk) }; }, bk = { ...add };
    let bs = await bank(); if (!wantBank && bs.n && ty === 'none') return halt('type-not-found');   // شاشة بنك محلي ومطلوب داخل بنك مصر
    const pick = async () => { const o = {}; const w = await d.pickNewBank(bk, o); R.dry.bank_pick = o.bank_pick; return w; };
    if (wantBank && bs.st === 'empty' && !(await loc('acct').isEditable().catch(() => false))) { const w = await pick(); if (w) return halt(w); m = await marks(); }
    const ac = N.cleanAcct(add.acct); if (!(await type('acct', ac, 45))) return halt('acct-locked'); if (m.acct2) await type('acct2', ac, 45);
    if (wantBank) {
      bs = await bank(); for (let w = 0; w < 6 && bs.st === 'empty'; w++) { await sleep(400); bs = await bank(); }
      if (bs.st === 'empty') { const w = await pick(); if (w) return halt(w); m = await marks(); if (!(await typedOk()) && !(await type('acct', ac, 45))) return halt('acct-locked'); bs = await bank(); }
      if (bs.st !== 'ok' && !(bs.st === 'none' && /^EG/.test(ac))) return halt('bank-' + bs.st); st('bank', bs.st === 'ok' ? 'ok' : 'iban');
    }
    // تحقق البنك من الحساب (اسم صاحب الحساب) — لوحده بعد الكتابة، أو بزرار «تحقق»
    for (let w = 0; w < 8 && !S.vres && !S.blocked; w++) await sleep(400);
    if (!S.vres && !S.blocked && (await d.findExact(TXT.check))) { if ((await press(TXT.check, 'check')) === 'ok') for (let w = 0; w < 20 && !S.vres && !S.blocked; w++) await sleep(400); }
    if (S.blocked) return halt(wrote());
    if (S.vres) { if (S.vres.num === false) return halt('bank-acct-diff'); if (S.vres.bad) { const h = await halt('acct-rejected'); return { ...h, err: 'acct-rejected' + (S.vres.msg ? ':' + S.vres.msg : '') }; } }
    st('account', 'ok', { check: S.vres ? 'bank' : 'none' });
    m = await marks(); for (let w = 0; w < 6 && !m.name; w++) { await sleep(400); m = await marks(); }
    if (m.name > 1) return halt('name-many');
    if (m.name === 1) { const v = (await val('name')).trim(); if (!v) { if (!(await type('name', String(add.name).replace(/\s+/g, ' ').trim()))) return halt('name-locked'); st('name', 'ok'); } else st('name', 'bank-filled'); }
    else if (!S.vres || !S.vres.cust) return halt('name-not-found'); else st('name', 'bank-only');
    if (m.nick === 1 && !(await val('nick')).trim()) { const mx = Number(await loc('nick').getAttribute('maxlength').catch(() => 0)) || 35; st('nick', (await type('nick', String(add.nick || add.name).replace(/\s+/g, ' ').trim().slice(0, mx))) ? 'ok' : 'locked'); }
    const cs = pg().locator('select').filter({ visible: true }), nc = await cs.count().catch(() => 0);   // العملة (قايمة عادية فيها EGP/جنيه)
    for (let i = 0; i < nc; i++) { const o = await cs.nth(i).locator('option').allInnerTexts().catch(() => []), k = o.findIndex((x) => /\bEGP\b|جنيه\s*مصر/i.test(x)); if (k >= 0 && (await cs.nth(i).evaluate((e) => e.selectedIndex).catch(() => k)) !== k) { await cs.nth(i).selectOption({ index: k }).catch(() => {}); st('cur', 'ok'); } }
    names(S.vres && S.vres.cust); if (S.blocked) return halt(wrote());
    if (!(await typedOk())) return halt('acct-field');
    await d.shot('filled'); R.dry.form = await pg().evaluate(D.readFormShape).catch(() => null); R.dry.shape = await shape();
    return null;
  }
  const names = (cust) => { if (!cust) return; const same = N.nameShown(cust, add.name).st === 'ok' || N.maskedNameFits(cust, add.name); R.dry.names = same ? 'same' : 'diff'; };   // تنبيه بس

  // «استمر» ⇒ شاشة المراجعة (أو خانة الرمز على طول)
  async function review() {
    S.stage = 'continue'; await pg().evaluate(() => { const a = document.activeElement; if (a && a !== document.body && a.blur) a.blur(); }).catch(() => {}); await sleep(500);
    if (mode === 'add' && !(await typedOk())) return { bad: 'acct-field' };
    const p = await press(TXT.cont, 'continue'); if (p !== 'ok') { const e = await errs(); return { bad: 'continue-' + p + (e.length ? ':' + (e[0].f || 'field') : '') }; }
    let ot = null, cf = null; const hid = async () => !(await d.findExact(TXT.cont));
    for (let w = 0; w < 30 && !ot && !cf && !S.blocked && !(S.val && S.val.bad); w++) { await sleep(500); ot = await d.otpInputs(); if (!ot && (await hid())) cf = await d.findExact(TXT.confirm); }
    if (S.blocked) return { bad: wrote() };
    if (S.val && S.val.bad) return { bad: 'bank-validate', err: 'bank-validate' + (S.val.msg ? ':' + S.val.msg : '') };
    if (!ot && !cf) { const e = await errs(); R.dry.after = { errs: e.slice(0, 4), msg: d.say(await d.pageMsg()) }; return { bad: e.length ? 'continue-invalid:' + (e[0].f || 'field') : 'review-not-found', err: e.length ? 'continue-invalid:' + d.say(e[0].t) : '' }; }
    await settle(3000); await d.shot('review'); S.stage = 'confirm'; R.dry.review_shape = await shape();
    return { ot, text: await d.pageText() };
  }
  async function typeOtp(oi, otp) {
    const filled = () => oi.loc.evaluateAll((es) => es.filter((e) => String(e.value || '').length > 0).length).catch(() => -1);
    if (oi.kind !== 'boxes') { await oi.loc.fill(''); await oi.loc.pressSequentially(otp, { delay: 40 }); return true; }
    await oi.loc.nth(0).click({ timeout: 3000 }).catch(() => {}); await pg().keyboard.type(otp.slice(0, oi.n), { delay: 90 }); let n = await filled();
    if (n !== oi.n) { for (let i = 0; i < Math.min(oi.n, otp.length); i++) if ((await oi.loc.nth(i).inputValue().catch(() => '')) !== otp[i]) await oi.loc.nth(i).fill(otp[i]); n = await filled(); }
    B().otp_filled = n; return n === oi.n;
  }
  const waitOi = async (n) => { let o = null; for (let w = 0; w < n && !(o = await d.otpInputs()); w++) await sleep(500); if (o && o.kind === 'one') { await sleep(800); o = (await d.otpInputs()) || o; } return o; };
  // الرمز: حالة otp_wait في القاعدة ⇒ استلام مرة واحدة ⇒ كتابة ⇒ ضغطة أخيرة واحدة
  async function otpPhase(oi, waitFn, takeFn) {
    S.stage = 'otp'; await d.shot('otp'); const s1 = await waitFn(); if (!s1 || s1.ok !== true) return fail(String((s1 && s1.err) || 'state').slice(0, 30), { noState: true });
    d.log('waiting for OTP'); const otp = await d.waitOtp(takeFn);
    if (!otp) return R.otp && R.otp.stop ? { st: /^state/.test(R.otp.stop) ? 'cancelled' : 'failed', why: R.otp.stop, noState: true } : { st: 'otp-timeout', why: 'otp-timeout' };
    if (!/^[0-9]{6,8}$/.test(otp)) return fail('otp-format');
    try { if (!(await typeOtp(oi, otp))) return fail('otp-type'); } catch { return fail('otp-type'); }
    S.useOtp = true; S.stage = 'final'; for (let w = 0; w < 14; w++) { const b = await d.findExact(TXT.final); if (b && !b.dis) break; if (w === 8) await pg().keyboard.press('Tab').catch(() => {}); await sleep(400); }
    const c = await press(TXT.final, 'final'); return sent(c, false);
  }
  async function sent(c, otpMayShow) {   // بعد آخر ضغطة: الطلب طلع؟
    let oi = null; for (let w = 0; w < (c === 'ok' ? 40 : 8) && !S.final; w++) { await sleep(400); if (otpMayShow && w > 2 && !S.final && (oi = await d.otpInputs())) break; if (S.blocked && w > 4) break; }
    if (!S.final) { S.stage = 'otp'; await sleep(300); }   // قفل الكتابة الأول، وبعده الحكم
    if (!S.final) { if (oi && !S.blocked) return { needOtp: oi }; await d.shot('final'); B().msg = d.say(await d.pageMsg()); return fail(c === 'ok' ? 'no-final-request' + (S.blocked ? ':' + S.blocked : '') : 'final-' + c); }
    R.tx.posted = 1; let rs = null, j = null; try { rs = await S.final.rq.response(); } catch { /* */ } const http = rs ? rs.status() : 0; if (rs) { try { j = await rs.json(); } catch { /* */ } }
    B().http = http; B().resp = j && typeof j === 'object' ? D.keyShape(j).slice(0, 30) : []; await settle(8000); await sleep(800);
    const msg = await d.pageMsg(), raw = [String(msg || ''), j && typeof j.message === 'string' ? j.message : '', j && j.data && typeof j.data.message === 'string' ? j.data.message : ''].join('\n'); await d.shot('result'); B().msg = d.say(msg);
    if (!rs || http === 0 || http >= 500 || [408, 409, 425, 429].includes(http)) return { st: 'unknown', why: 'bank-http-' + http };
    if (http >= 400) return S.useOtp && otpBad(raw) ? fail('otp-rejected') : fail('bank-reject' + (B().msg ? ':' + B().msg.slice(0, 80) : ':http-' + http));
    const ref = d.refOf(j), status = String((j && (j.status || (j.data && j.data.status) || (j.transferDetails && j.transferDetails.status))) || '');
    if (/fail|error|reject|declin/i.test(status) || otpBad(raw)) return { st: 'unknown', why: 'bank-says-' + (status ? 'fail' : 'otp') };   // 200 ومعاها رفض ⇒ مراجعة موقع البنك
    if (ref || /pending|success|completed|في\s*انتظار|بانتظار|بنجاح|تم\s*(إرسال|ارسال|تقديم|تسجيل|إضافة|اضافة)/i.test(status + '\n' + raw)) return { st: 'submitted', ref };
    return { st: 'unknown', why: 'no-result' };
  }

  async function runAdd(rows) {
    if (env.BM_BNF_ADD === '0') return fail('add-off-env');
    const bad = add.kind === 'ibm' ? N.newBeneBad(add) : N.newBeneBadAch(add); if (bad) return fail('benef-new-bad-' + bad);
    if (rows.some((b) => b.kind === add.kind && sameAcct(b.acct, add.acct) && (add.kind === 'ibm' || /^EG/.test(N.cleanAcct(b.acct)) || b.bank_code === add.bank_code))) return fail('benef-linked');   // موجود في القائمة فعلاً
    const f = await fillAdd(); if (f) return f;
    const v = await review(); if (v.bad) { const h = await halt(v.bad); return { ...h, ...(v.err ? { err: v.err } : {}) }; }
    const rv = reviewAdd(v.text, add, !!(S.val && !S.val.bad)); R.dry.review = rv; st('review', rv.ok ? 'ok' : 'mismatch'); if (!rv.ok) return halt('review-mismatch:acct');
    if (dry) { st('stop', 'before-confirm'); return { st: 'ok' }; }
    let oi = v.ot; if (!oi) { const c = await press(TXT.confirm, 'confirm'); if (c !== 'ok') return halt('confirm-' + c); oi = await waitOi(50); if (!oi) return halt(wrote() || 'no-otp-field'); }
    return otpPhase(oi, () => d.rpc('bm_ben_add_state', { p_job: d.job, p_status: 'otp_wait', p_ref: '', p_err: '', p_info: { bank_name: (S.vres && S.vres.cust) || '' } }), 'bm_ben_add_otp_take');
  }

  // ── own ──
  async function openers() {   // زرار «من» / «إلى» ⇒ data-bmaux = from | to
    return pg().evaluate(([IF, IT, F, T]) => {
      const vis = (e) => !!(e.offsetWidth || e.offsetHeight || e.getClientRects().length), nT = (t) => String(t || '').replace(/[\u200f\u200e]/g, '').replace(/\s+/g, ' ').trim(); document.querySelectorAll('[data-bmaux]').forEach((e) => e.removeAttribute('data-bmaux'));
      const by = (s, L) => { const e = [...document.querySelectorAll(s)].filter(vis); if (e.length === 1) return e[0]; const c = [...document.querySelectorAll('button, [role="button"], [role="combobox"]')].filter((x) => vis(x) && L.includes(nT(x.innerText))); return c.length === 1 ? c[0] : null; };
      const f = by(IF, F), t = by(IT, T); if (f && t && f === t) return { from: 0, to: 0, same: 1 }; if (f) f.setAttribute('data-bmaux', 'from'); if (t) t.setAttribute('data-bmaux', 'to'); return { from: f ? 1 : 0, to: t ? 1 : 0 };
    }, [d.REC.acctBtn, d.REC.benBtn, TXT.from, TXT.to]).catch(() => ({ from: 0, to: 0 }));
  }
  async function pickAcct(k, no) {   // الدرج بآخر 4 بس (من غير تخمين بالترتيب/العملة) — والحارس بيقارن الرقم كامل في الطلب نفسه
    const o = await openers(); if (!o[k]) return k + '-not-found';
    const r = await d.recPick({ opener: '[data-bmaux="' + k + '"]', t4: t4(no), words: [], api: null, cur: '', queries: [[t4(no), 'tail']], why: k });
    if (!r) return k + '-not-found'; if (r.st !== 'ok') { (R.dry.pick = R.dry.pick || {})[k] = { st: r.st, n: r.n, cards: r.cards }; await d.recPanelClose().catch(() => {}); return k + '-' + r.st; }
    if (r.how !== 'tail') return k + '-not-exact'; if (!r.closed) await d.recPanelClose(); return '';
  }
  async function runOwn() {
    if (env.BM_TF_OWN === '0') return fail('own-off-env');
    if (!(Number(own.amount) > 0) || sameAcct(own.from, own.to)) return fail('own-same');
    if (!dry && !(Number(own.amount) <= (Number(cfg.cap) > 0 ? Number(cfg.cap) : 200000))) return fail('cap');
    const all = (await d.ownAccts()).map((a) => a.no).filter(Boolean); R.dry.own_n = all.length;
    if (all.length && (!all.some((x) => sameAcct(x, own.from)) || !all.some((x) => sameAcct(x, own.to)))) return fail('own-not-in-bank');
    if (t4(own.from) === t4(own.to) || all.some((x) => !sameAcct(x, own.from) && !sameAcct(x, own.to) && [t4(own.from), t4(own.to)].includes(t4(x)))) return fail('own-tail-same');   // اختيار بآخر 4 مش قاطع
    st('open', (await open(async () => { const o = await openers(); return o.from || o.to; })) ? 'ok' : 'not-found', { nav: R.dry.nav }); if (!R.dry.nav) return halt('no-form', 'no-form');
    await d.shot('form');
    for (const [k, no] of [['from', own.from], ['to', own.to]]) { const w = await pickAcct(k, no); st(k, w || 'ok'); if (w) return halt(w); await settle(4000); }
    const am = pg().locator('input#amount, input[formcontrolname="amount"]').filter({ visible: true }); if ((await am.count().catch(() => 0)) !== 1) return halt('amount-not-found');
    const a = await d.writeAmount(am.first(), own.amount); st('amount', a.ok ? 'ok' : 'not-verified'); if (!a.ok) return halt('amount-not-verified');
    if (own.reason) { const r = pg().locator(d.REC.reason + ', #reasonOfTransfer, [formcontrolname="reasonOfTransfer"], [formcontrolname="reason"]').filter({ visible: true }).first();
      if (await r.count().catch(() => 0)) { const tg = await r.evaluate((e) => e.tagName).catch(() => ''); if (tg === 'SELECT') st('reason', 'list'); else { await r.fill(own.reason).catch(() => {}); await r.blur().catch(() => {}); st('reason', 'ok'); } } else st('reason', 'not-found'); }
    st('now', await d.ensureNow()); if (S.blocked) return halt(wrote()); { const x = await d.amountCheck(own.amount); if (!x.ok) return halt('amount-changed'); }
    await d.shot('filled'); R.dry.form = await pg().evaluate(D.readFormShape).catch(() => null); R.dry.shape = await shape();
    const v = await review(); if (v.bad) { const h = await halt(v.bad); return { ...h, ...(v.err ? { err: v.err } : {}) }; }
    const rv = reviewOwn(v.text, own, all), { sum, ...safe } = rv; R.dry.review = safe; st('review', rv.ok ? 'ok' : 'mismatch'); if (!rv.ok) return halt('review-mismatch:' + rv.why.join('+'));
    R.dry.otp_shown = !!v.ot; if (dry) { st('stop', 'before-confirm'); return { st: 'ok' }; }
    const info = { review: sum }, take = 'bm_otp_take', wait = () => d.rpc('bm_tx_out_state', { p_job: d.job, p_status: 'otp_wait', p_ref: '', p_err: '', p_info: info });
    if (v.ot) return otpPhase(v.ot, wait, take);
    const go = await d.rpc('bm_own_go', { p_job: d.job, p_info: info }); if (!go || go.ok !== true) return fail(String((go && go.err) || 'own-go').slice(0, 30), { noState: true });   // البوابة الأخيرة (المفتاح + التأكيد لسه ساري)
    S.stage = 'final'; const r = await sent(await press(TXT.confirm, 'confirm'), true); if (!r.needOtp) return r;
    B().otp_after_confirm = 1; return otpPhase((await waitOi(4)) || r.needOtp, () => d.rpc('bm_own_need_otp', { p_job: d.job }), take);
  }

  async function run(rows) {
    R.dry.kind = mode === 'add' ? 'add-' + add.kind : 'own'; S.on = true; pg().on('response', onResp); d.arm(dry); await d.shot('home'); let r;
    const save = async (x) => { if (dry || x.noState || x.st === 'cancelled') return; const s = x.st === 'otp-timeout' ? 'failed' : x.st, p = { p_job: d.job, p_status: s, p_ref: x.ref || '', p_err: s === 'submitted' ? '' : x.err || x.why || x.st, p_info: null };
      const q = await d.rpc(mode === 'add' ? 'bm_ben_add_state' : 'bm_tx_out_state', p).catch(() => null); if (!q || q.ok !== true) B().state_err = String((q && q.err) || 'rpc').slice(0, 30); };
    try { r = mode === 'add' ? await runAdd(rows) : await runOwn(); }
    catch (e) { S.stage = 'done'; R.tx.writes = S.writes; if (!dry) { R.tx.st = S.final ? 'unknown' : 'failed'; await save({ st: R.tx.st, why: 'stop:' + ((e && e.reason) || 'error') }); } throw e; }
    finally { S.stage = 'done'; }
    R.tx.writes = S.writes; if (dry) { R.dry.writes = S.writes; if (r.st !== 'ok') { R.dry.halt = R.dry.halt || r.why; return { st: 'stopped', stop: ('dry-' + r.why).slice(0, 40) }; } return { st: 'ok', stop: '' }; }
    R.tx.st = r.st; R.tx.why = r.why || ''; R.tx.has_ref = !!r.ref; await save(r); d.log('aux result ' + r.st + (r.why ? ' ' + r.why : ''));
    return r.st === 'submitted' ? { st: 'ok', stop: '' } : { st: 'failed', stop: r.why || r.st };
  }
  const LB = { open: 'الشاشة', type: 'النوع', account: 'الحساب', bank: 'البنك', name: 'الاسم', from: 'من', to: 'إلى', amount: 'المبلغ', review: 'المراجعة' };
  const summary = () => (dry ? '🧪 تجربة جافة (' : '🚀 (') + (mode === 'add' ? 'إضافة مستفيد · ' + (add.kind === 'ibm' ? 'بنك مصر' : 'بنك محلي') : 'بين حسابات الشركة') + '): ' + R.dry.steps.filter((x) => LB[x.s]).map((x) => LB[x.s] + ' ' + (/^(ok|iban|bank-)/.test(x.st) ? '✓' : x.st === 'none' ? '—' : '✗')).join(' · ')
    + (R.dry.names === 'diff' ? ' · ⚠️ الاسم في البنك مختلف' : '') + (dry && !R.dry.halt && R.dry.steps.some((x) => x.st === 'before-confirm') ? ' · وقفت قبل التأكيد ✓' : R.dry.halt ? ' · وقفت: ' + R.dry.halt : '') + (dry ? '' : ' · ' + (AR[R.tx.st] || R.tx.st) + (R.tx.why ? ' (' + R.tx.why + ')' : ''));
  const secrets = () => (add ? [add.acct, add.name, add.nick, ...N.acctForms(add.acct)] : [own.from, own.to, ...N.acctForms(own.from), ...N.acctForms(own.to), String(own.amount), Number(own.amount).toFixed(2), Number(own.amount).toLocaleString('en-US'), own.reason]).map((x) => String(x == null ? '' : x).trim()).filter((x) => x.length >= 3);
  return { mode, dry, run, route, summary, secrets };
}
