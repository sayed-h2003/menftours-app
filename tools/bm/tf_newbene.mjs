// (V4.943 · bmnb943 · 778) 📒 تحويل لمستفيد مش متسجّل في البنك — أدوات صافية (من غير صفحة ولا اتصال) — اختبارها في transfer_dryrun.mjs.
//  الفكرة: المستفيد المسجّل البنك بيضمنه (اختيار من قايمته) — غير المسجّل رقمه مكتوب بإيدنا، فالضمان الوحيد إن **شاشة المراجعة تعرض نفس الرقم كامل**.
//  الشروط كلها لازم تتحقق (أي واحد ناقص ⇒ وقوف من غير تأكيد):
//   ① المبلغ: الرقم اللي جنب «المبلغ» = مبلغ الطلب بالظبط (100 ≠ 100.50) والإجمالي متسق · مفيش «المبلغ» ⇒ كل المبالغ الظاهرة غير الرسوم والإجمالي لازم = مبلغ الطلب (أي مبلغ تاني ⇒ وقوف).
//   ② حساب المستفيد **كامل** (آيبان 29 أو رقم الحساب) — آخر 4 بس أو أرقام مخفية بنجوم أو الاسم لوحده ⇒ benef-not-full.
//   ③ مفيش أي رقم حساب تاني في المراجعة غير حساب المستفيد وحساب المرسل ⇒ وإلا benef-other.
//   ④ حساب المرسل: ظاهر، أو اتقرا من الفورم نفسه قبل «استمر» على طول (senderShown) ومفيش حساب تاني للشركة ظاهر (نفس قاعدة 938).
//   ⑤ (944 · قرار المالك 24/12: رقم الحساب هو الحَكَم) الاسم بيتسجّل في التقرير بس وما بيوقفش · يرجع يوقف بـBM_TF_NAMECHK=1 ⇒ nameStop. القاعدة القديمة: اسم صاحب الحساب ظاهر ومطابق للاسم المكتوب (nameShown: أ/إ/ا · ة/ه · ى/ي · المسافات · ترتيب الكلام) ⇒ وإلا benef-name. الاسم ما بيعوّضش الرقم.
export const normDigits = (s) => String(s == null ? '' : s).replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x660)).replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 0x6f0));
export const cleanAcct = (s) => normDigits(s).replace(/[^A-Za-z0-9]/g, '').toUpperCase();
export function ibanOk(v) {   // آيبان مصري: EG + تحقق(2) + بنك(4) + فرع(4) + حساب(17) — mod 97
  const s = cleanAcct(v); if (!/^EG\d{27}$/.test(s)) return false;
  let m = 0; for (const c of s.slice(4) + '1416' + s.slice(2, 4)) m = (m * 10 + Number(c)) % 97;
  return m === 1;
}
// رقم الحساب من غير أصفار الشمال (الآيبان ⇒ آخر 17) — نفس _bm_acct_num في القاعدة
export function acctNum(v) { const s = cleanAcct(v); const d = /^EG\d{27}$/.test(s) ? s.slice(12) : /^\d+$/.test(s) ? s : ''; return d.replace(/^0+/, ''); }
// حساب «داخل بنك مصر» صالح للكتابة؟ '' = تمام
export function newBeneBad(b) {
  const s = cleanAcct(b && b.acct);
  if (/^EG/.test(s)) return !ibanOk(s) ? 'iban' : s.slice(4, 8) !== '0002' ? 'bank' : '';
  return /^\d{10,17}$/.test(s) && acctNum(s) ? '' : 'acct';
}
// كل أشكال الرقم (للتنضيف من التقارير واللقطات)
export function acctForms(v) { const s = cleanAcct(v), n = acctNum(s); return [...new Set([s, n, n && n.padStart(17, '0')])].filter((x) => x && x.length >= 6); }

const SEP = '[ \\u00a0-]?';   // أرقام متقسّمة بمسافة/شرطة في نفس السطر
const TOK = new RegExp('EG' + SEP + '\\d(?:' + SEP + '\\d){26}(?!\\d)|\\d(?:' + SEP + '\\d)+', 'gi');
// الأرقام اللي في المراجعة: كل رقم بشكلين — متصل، ومتجمّع لو متقسّم مجموعات · masked = جنبه نجوم
function tokens(t) {
  const out = [];
  for (const m of t.matchAll(TOK)) {
    const near = t.slice(Math.max(0, m.index - 3), m.index) + t.slice(m.index + m[0].length, m.index + m[0].length + 3);
    const masked = /[*•]|x{2,}/i.test(near), raw = cleanAcct(m[0]);
    out.push({ v: raw, masked, joined: true });
    const parts = m[0].split(/[ \u00a0-]/); if (parts.length > 1 && !/^EG/i.test(m[0])) for (const p of parts) if (/^\d+$/.test(p)) out.push({ v: p, masked, joined: false });
  }
  return out;
}
const FEE = '(?:رسوم|مصاريف|عمول[هة]|fees?|charges?|commission)', TOT = '(?:[إأا]جمال[يى]|total)';   // (V4.949) البنك بيكتبها «اجمالى المبلغ» كمان
export function amtStrict(t, amt) {
  const a = Number(amt); if (!(a > 0)) return { ok: false };
  const s = normDigits(t).replace(/٫/g, '.').replace(/[,٬،](?=\d{3}(\D|$))/g, '');
  const eq = (x) => Math.abs(Number(x) - a) < 0.005, N = '(\\d+(?:\\.\\d+)?)';
  // الرقم مقروء كامل؟ «100,50» · «1 000.00» · «1.000» (ألف بالنقطة) · «100 ألف» ⇒ مش مفهوم ⇒ وقوف
  const whole = (i, v) => !/\.\d{3,}$/.test(v) && !/^(?:[,٬،]\d|[ \u00a0]\d{3}(?!\d)|[ \u00a0]{0,3}(?:[أا]لف|آلاف|الاف|مليون|ملايين|مليار|(?:k|m|thousand|million)(?![a-z])))/i.test(s.slice(i + v.length))
    && !/(?:^|[^\d.,])\d{1,3}(?:[ \u00a0]\d{3})*[ \u00a0]$/.test(/^\d{3}(?!\d)/.test(v) ? s.slice(Math.max(0, i - 24), i) : '');
  const lab = [...s.matchAll(new RegExp('(?<!' + TOT + '\\s{0,3})(?:المبلغ|مبلغ|amount)(?!\\s{0,3}(?:ال)?(?:' + TOT + '|' + FEE + '))[^\\d]{0,30}?' + N + '(?![\\d.]*\\d)', 'gi'))].map((m) => [m.index + m[0].length - m[1].length, m[1]]);
  if (lab.length) return { ok: lab.every(([i, v]) => eq(v) && whole(i, v)), how: 'label' };   // فيه «المبلغ» مكتوب ⇒ لازم هو اللي يطابق (أي قيمة مختلفة تحته ⇒ وقوف)
  // مفيش «المبلغ» ⇒ كل رقم شكله مبلغ (جنب عملة أو بخانتين عشري) إلا اللي مكتوب جنبه رسوم/إجمالي ⇒ لازم كلهم = مبلغ الطلب، وواحد على الأقل
  const C = '(?:EGP|جنيه|ج\\.?\\s?م|L\\.?E)', at = new Map();
  const rx = new RegExp('(?<![\\d./:-])(?:' + N + '(?=\\s{0,3}' + C + ')|(?<=' + C + '\\s{0,3})' + N + '(?![\\d.]*\\d)|(\\d+\\.\\d{2})(?![\\d.]))', 'gi');
  for (const m of s.matchAll(rx)) at.set(m.index, m[1] || m[2] || m[3]);
  const side = (i, v) => { const b = (/[^\d]{0,40}$/.exec(s.slice(0, i)) || [''])[0], f = (/^[^\d\n]{0,40}/.exec(s.slice(i + v.length)) || [''])[0], next = /^\d/.test(s.slice(i + v.length + f.length));
    const w = b + (next ? '' : ' ' + f); return new RegExp(FEE + '|' + TOT, 'i').test(w); };   // الكلمة بعد الرقم بتاعة الرقم ده بس لو مفيش رقم بعدها
  const main = [...at].filter(([i, v]) => !side(i, v));
  return { ok: main.length > 0 && main.every(([i, v]) => eq(v) && whole(i, v)), how: at.size ? 'cur' : '' };
}
// ── حساب الخصم المعروض في الفورم ── text = نص منطقة «حساب المرسل» (strict) أو الفورم كله · ⇒ { st: ok | other | mixed | same | none, own: حساب تاني للشركة ظاهر }
export function senderShown(text, { from, own, benef, strict }) {
  const t = normDigits(text), me = acctNum(from), t4 = (x) => String(x).slice(-4), bn = acctNum(benef);
  const nums = [...new Set((own || []).map(acctNum).filter((x) => x.length >= 4 && x !== me))];
  if (me.length < 4) return { st: 'none', own: false };
  let mine = 0, full = 0, oth = 0, unk = 0;
  for (const k of tokens(t)) if (!k.masked && acctNum(k.v) === me) full++;
  // آخر الرقم بس: مش رصيد (1,234.56) ومش أول الرقم المخفي (1080 **** 0110) ومش مجموعة في نص رقم متقسّم
  for (const m of t.matchAll(/(?<![\d.,٫])\d{4,}(?!\d|[.,٫]\d)(?![ \u00a0-]*(?:[*•●]|x{2}))(?![ \u00a0-]\d{4}(?![\d.,]))/gi)) {
    const v = m[0], n = (v.length === 27 ? v.slice(-17) : v).replace(/^0+/, ''), lone = v.length < 10, masked = /[*•●]|x{2}/i.test(t.slice(Math.max(0, m.index - 4), m.index));
    if (!strict && bn && (n === bn || (lone && t4(v) === t4(bn)))) continue;   // الفورم كله: رقم المستفيد مش رقم المرسل
    if (lone ? t4(v) === t4(me) : n === me) mine++;
    else if (nums.some((x) => (lone ? t4(x) === t4(v) : x === n))) oth++;
    else if (strict && (masked || !lone)) unk++;
  }
  const hit = full || mine, same = !full && nums.some((x) => t4(x) === t4(me));   // حسابين بنفس آخر 4 ⇒ لازم الرقم كامل
  return { st: hit ? (oth ? 'mixed' : same ? 'same' : 'ok') : oth || unk ? 'other' : 'none', own: oth > 0 };
}
// ── اسم صاحب الحساب في المراجعة ── ⇒ { st: ok | diff | none, shown: الاسم المختلف زي ما البنك عارضه (من غير أرقام) }
const foldN = (x) => normDigits(x).normalize('NFKC').replace(/[\u064b-\u065f\u0670\u0640\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '').replace(/[أإآٱ]/g, 'ا').replace(/[ىئ]/g, 'ي').replace(/ؤ/g, 'و').replace(/ة/g, 'ه').replace(/ء/g, '').toLowerCase()
  .replace(/x{2,}(?=[\s-]*\d)/g, ' ').replace(/(^|[^a-z])eg(?=\s?\d)/g, '$1 ');
const LBL = ['الي', 'لصالح', 'المستفيد', 'مستفيد', 'جديد', 'بيانات', 'اسم', 'الاسم', 'صاحب', 'الحساب', 'حساب', 'رقم', 'بنكمصر', 'داخل', 'جاري', 'ايبان', 'الايبان', 'جنيه', 'egp', 'iban', 'to', 'beneficiary', 'name', 'account', 'holder', 'number', 'new', 'banquemisr'];
// (944 · تجربة #595) البنك بيعرض تحت خانة الرقم اسم صاحب الحساب بنجوم («سمير ********م ***د») — تأكيد مش خطأ. بيقصّه عند 35 حرف وساعات بيلزق كلمتين
//  ⇒ بنقارن من غير مسافات: كل حرف ظاهر + عدد النجوم = نفس مكانه في الاسم المكتوب · الاسم كله، إلا لو البنك وصل لحد القص (≥35) فأول الاسم يكفي
const HINT_CUT = 35;
export const isMaskedName = (t) => { const s = String(t || '').replace(/\s+/g, ' ').trim(); return /^[\p{L}\p{M}*•.\- ]{5,90}$/u.test(s) && /[*•]{2,}/.test(s) && /\p{L}/u.test(s); };
export function maskedNameFits(shown, name) {
  const raw = String(shown || '').replace(/\s+/g, ' ').trim(), fd = (x) => foldN(String(x || '').replace(/ء/g, 'ʔ')).replace(/[^\p{L}]+/gu, ''), nm = fd(name);
  if (!isMaskedName(raw) || !nm) return false;
  const pat = [...raw.replace(/[\s.\-]+/g, '')].map((c) => (/[*•]/.test(c) ? '*' : fd(c))).join(''), n = [...nm];
  if (!/\p{L}/u.test(pat) || (raw.length >= HINT_CUT ? pat.length > n.length : pat.length !== n.length)) return false;
  return [...pat].every((c, i) => c === '*' || c === n[i]);
}
export function nameShown(text, name) {
  const words = foldN(name).split(/[^\p{L}]+/u).filter(Boolean), comp = (x) => foldN(x).replace(/[^\p{L}]+/gu, '');
  if (!words.length || words.length > 14) return { st: 'none', shown: '' };
  const tile = (s, left) => (!left.length ? s === '' : left.some((w, i) => s.startsWith(w) && tile(s.slice(w.length), left.filter((_, k) => k !== i))));
  const len = words.join('').length, isName = (s) => s.length === len && tile(s, words);
  // النص = كلمات الاسم كلها (بأي ترتيب ومسافات) من غير أي كلمة زيادة — غير كلمات العناوين قبله أو بعده («إلى» · «اسم المستفيد» · «حساب»…)
  const strip = (s0, ok) => { const seen = new Set(), q = [s0]; while (q.length) { const s = q.pop(); if (seen.has(s)) continue; seen.add(s); if (ok(s)) return true; for (const l of LBL) { if (s.startsWith(l)) q.push(s.slice(l.length)); if (s.endsWith(l)) q.push(s.slice(0, -l.length)); } } return false; };
  const hit = (x) => strip(comp(x), isName), blank = (x) => strip(comp(x), (s) => s === '');
  const L = String(text || '').split(/\n+/).map((x) => x.trim()).filter(Boolean);
  const show = (x) => normDigits(x).replace(/\bEG(?=\s?\d)/gi, '').replace(/[\d*•●:<>]+/g, ' ').replace(/\s+/g, ' ').replace(/^[\s—–\-|،,]+|[\s—–\-|،,]+$/g, '').slice(0, 60);
  // اسم مكتوب جنب عنوانه ⇒ لازم هو اللي يطابق (حتى لو الاسم المطلوب ظاهر في مكان تاني)
  // العناوين: اسم المستفيد/صاحب الحساب/الحساب/العميل/المستلم… أو «الاسم:» لوحدها — غير اسم المرسل (المكتوب صراحة إنه المرسل)
  const NL = /(?:اسم\s*(?:المستفيد|(?:صاحب|مالك)\s*الحساب|الحساب|العميل|المستلم|المحول\s*(?:إليه|اليه|له))|(?:beneficiary|account\s*holder|holder|account|customer|client|recipient|receiver|payee)(?:'s)?\s*name)\s*[:：]?(.*)$/i;
  const FROM = /^\s*(?:المرسل|الراسل|المحول\s*منه|الخصم|المدين|sender|from|debit)/i, FIELD = /[:：]|نوع|رقم|مبلغ|تاريخ|تحويل|بنك|عمل[هة]|فرع|رسوم|عمول|مصاريف|سبب|غرض|تفاصيل|type|number|amount|date|transfer|bank|currency|branch|fee|purpose|details/i;
  for (let i = 0; i < L.length; i++) {
    const n = NL.exec(L[i]) || /^(?:الاسم|name)\s*(?:[:：](.*))?$/i.exec(L[i]), g = n || /^(?:إلى|الى|إلي|الي|المستفيد|to|beneficiary)\s*(?:[:：](.*))?$/i.exec(L[i]);
    if (!g || FROM.test(g[1] || '') || /(?:sender|from|debit)[^:：]{0,12}$/i.test(L[i].slice(0, g.index))) continue;
    let v = g[1] || ''; const nx = L[i + 1] || '';
    if (blank(v)) v = n ? nx : nx.split(/\s+/).length > 1 && !FIELD.test(nx) ? nx : '';   // «المستفيد» لوحدها: السطر اللي بعدها اسم بس لو مش عنوان خانة
    if (v && !blank(v) && !hit(v) && !(v === nx && hit(nx + ' ' + (L[i + 2] || '')))) return { st: 'diff', shown: show(v) };
  }
  return { st: L.some((x, i) => hit(x) || (L[i + 1] && hit(x + ' ' + L[i + 1]))) ? 'ok' : 'none', shown: '' };
}
/* p = { acct, name, nick, from, own: [أرقام حسابات الشركة], formOk: الحساب اتأكد في الفورم, amount, nameOpt: البنك ما بيعرضش الاسم } ⇒ { ok, why[], … } من غير قيم (غير shown = الاسم المختلف — ما يتحطش في التقرير) */
export function reviewNew(text, p) {
  const t = normDigits(text), tk = tokens(t), me = acctNum(p.from), bn = acctNum(p.acct), t4 = (x) => String(x).slice(-4);
  const same = (k, n) => !k.masked && !!n && acctNum(k.v) === n;
  const am = amtStrict(t, p.amount), r = { mode: 'new', amount: am.ok, amount_how: am.how };
  const full = tk.some((k) => same(k, bn) && k.v.length >= 10), iban = cleanAcct(p.acct);
  // لو الاتنين آيبان لازم الآيبان كله يطابق (فرع/بنك مختلف بنفس الرقم ⇒ مش هو)
  const ibs = tk.filter((k) => /^EG\d{27}$/.test(k.v));
  const ibBad = ibs.some((k) => acctNum(k.v) === bn && (!ibanOk(k.v) || k.v.slice(4, 8) !== '0002' || (/^EG/.test(iban) && k.v !== iban)));
  r.benef = full && !ibBad ? 'full' : '';
  r.benef_tail = tk.some((k) => t4(k.v) === t4(bn));   // تشخيص: آخر 4 ظاهرين بس
  const others = tk.filter((k) => !same(k, bn) && !same(k, me) && (/^EG\d{27}$/.test(k.v) || (/^\d{15,17}$/.test(k.v) && (!k.joined || !tk.some((q) => !q.joined && k.v.includes(q.v) && (same(q, bn) || same(q, me)))))));
  r.others = others.length;
  // حساب المرسل: من غير ما رقم المستفيد نفسه يتحسب (لو آخر 4 زي بعض)
  const rest = tk.filter((k) => !same(k, bn) && k.v.length >= 4), own4 = [...new Set((p.own || []).map((x) => t4(acctNum(x))).filter((x) => x.length === 4 && x !== t4(me)))];
  const otherOwn = rest.some((k) => (k.masked || k.v.length >= 10) && k.v.length <= 17 && own4.includes(t4(k.v)));
  const shown = rest.some((k) => same(k, me) || (k.masked && t4(k.v) === t4(me)));
  r.acct_other = otherOwn || undefined;
  r.acct = otherOwn ? false : shown ? true : p.formOk && (p.own || []).length ? 'form' : false;
  const num = (rx) => { const m = rx.exec(t.replace(/[,٬](?=\d{3})/g, '')); return m ? Number(m[1]) : null; };
  r.fees = num(/(?:الرسوم|رسوم|المصاريف|مصاريف|العمولة|fees?|charges?)[^\d\n]{0,30}(\d+(?:\.\d+)?)/i);
  const tot = num(/(?:[إأا]جمال[يى]|total)[^\d\n]{0,30}(\d+(?:\.\d+)?)/i);
  r.total_ok = tot == null ? null : Math.abs(tot - Number(p.amount) - (r.fees || 0)) < 0.01 || Math.abs(tot - Number(p.amount)) < 0.01;
  const nm = nameShown(t, p.name); r.name = nm.st; if (nm.shown) r.shown = nm.shown;
  r.why = [!r.amount && 'amount', !r.acct && (otherOwn ? 'acct-other' : 'acct'), !r.benef && 'benef-not-full', others.length && 'benef-other', r.total_ok === false && 'total', p.nameStop && (nm.st === 'diff' || (nm.st === 'none' && !p.nameOpt)) && 'benef-name'].filter(Boolean);
  r.ok = !r.why.length;
  return r;
}

// (V4.949) مبلغ مراجعة البنك المحلي — تجربة #618: المستفيد والحساب ظهروا والرسوم 57.5، بس فيه رقم تاني تحت كلمة «المبلغ» ⇒ amtStrict وقف.
//  القاعدة: المبلغ المطلوب لازم يظهر بالظبط كمبلغ (تحت «المبلغ» أو جنب عملة أو بخانتين) — أو المجموع (مبلغ + الرسوم المكتوبة) لو هو اللي معروض بس. أي قيمة تانية بتتسجّل في التقرير بنوعها من غير الرقم.
//  مش بديل عن achWrite: طلب التقديم نفسه لسه لازم يكون بنفس المبلغ بالظبط وإلا بيتمنع قبل ما يوصل البنك.
const AMT_WORDS = /(?:ال)?(?:مبلغ|رسوم|[إأا]جمال[يى]|تحويل|خصم|مصاريف|عمول[هة]|رصيد|متاح|حد|يومي|مستفيد|مرسل|ضريب[هة]|دمغ[هة]|سعر|صرف|صافي|مستحق|عادي|لحظي)|amount|fees?|total|balance|available|limit|charges?|tax|net|debit|credit/gi;
export function amtAch(text, amt) {
  const a = Number(amt); if (!(a > 0)) return { ok: false, how: '', seen: [] };
  const s = normDigits(text).replace(/٫/g, '.').replace(/[,٬،](?=\d{3}(\D|$))/g, ''), near = (x, y) => Math.abs(x - y) < 0.005;
  const C = '(?:EGP|جنيه|جم(?![\\u0600-\\u06ff])|ج\\.?\\s?م|L\\.?E)', L = '(?:المبلغ|مبلغ|amount)', all = [];
  for (const m of s.matchAll(/(?<![\d.*•])\d+(?:\.\d+)?(?![\d*•]|\.\d)/g)) {
    const v = m[0], i = m.index, pre = s.slice(Math.max(0, i - 48), i), post = s.slice(i + v.length, i + v.length + 14);
    if (/\.\d{3,}$/.test(v) || v.replace(/\..*/, '').length > 9 || /[\/:-]$/.test(pre) || /^[\/:]\d|^-\d/.test(post)) continue;                                       // تاريخ/وقت/رقم حساب
    if (/^(?:[,٬،]\d|[ \u00a0]\d{3}(?!\d)|[ \u00a0]{0,3}(?:[أا]لف|آلاف|الاف|مليون|ملايين|مليار|(?:k|m|thousand|million)(?![a-z])))/i.test(post)) continue;             // رقم مش مقروء كامل
    if (/^\d{3}(?!\d)/.test(v) && /(?:^|[^\d.,])\d{1,3}(?:[ \u00a0]\d{3})*[ \u00a0]$/.test(pre)) continue;
    const lb = (/[^\d]{0,40}$/.exec(pre) || [''])[0], cur = new RegExp('^\\s{0,3}' + C, 'i').test(post) || new RegExp(C + '\\s{0,3}$', 'i').test(pre);
    const fee = new RegExp(FEE, 'i').test(lb), tot = new RegExp(TOT, 'i').test(lb), bal = /رصيد|متاح|balance|available|limit|الحد/i.test(lb), lab = new RegExp(L, 'i').test(lb);
    if (!(cur || lab || fee || tot || /\.\d{2}$/.test(v))) continue;
    all.push({ v: Number(v), fee, tot, bal, lab, w: (lb.match(AMT_WORDS) || []).slice(-3).join(' ') });
  }
  const fees = all.filter((x) => x.fee && !x.bal && x.v > 0).map((x) => x.v), sum = fees.reduce((p, x) => p + x, 0);
  const isSum = (v) => fees.some((f) => near(v, a + f)) || (sum > 0 && near(v, a + sum));
  const kind = (x) => (x.bal ? 'bal' : near(x.v, a) ? 'amt' : isSum(x.v) ? 'sum' : x.fee ? 'fee' : 'other');
  const seen = all.slice(0, 12).map((x) => kind(x) + (x.w ? ':' + x.w : ''));
  if (all.some((x) => kind(x) === 'amt' && !x.fee && !x.tot)) return { ok: true, how: 'amt', seen };
  if (all.some((x) => kind(x) === 'sum') && !all.some((x) => x.lab && kind(x) === 'other')) return { ok: true, how: 'sum', seen };
  return { ok: false, how: all.length ? 'other' : '', seen };
}
// ═══ (V4.948 · ach949) 🏦 تحويل لبنك محلي (ACH) لمستفيد **مسجّل** — مسار التقديم الحقيقي لسه ما اتسجّلش (المعروف submit-payment بتاع اللحظي) ⇒ أي حاجة مش مفهومة = وقوف ═══
// المراجعة: رقم الحساب/الآيبان هو الحَكَم (كامل، أو نجوم + آخر 4 من غير أي آيبان تاني) — الاسم لوحده ما يكفيش واختلافه ما بيوقفش · المبلغ بالقاعدة الصارمة
const achKey = (v) => acctNum(v) || cleanAcct(v).replace(/\D/g, '').replace(/^0+/, '');   // رقم حساب بنك تاني ممكن يكون بطول غير قياسي
export function reviewAch(text, { acct, from, amount }) {
  const t = normDigits(text), tk = tokens(t), bn = achKey(acct), me = acctNum(from), t4 = (x) => String(x).slice(-4), am = amtStrict(t, amount), ib = cleanAcct(acct);
  const isB = (k) => (/^EG\d{27}$/.test(k.v) && /^EG\d{27}$/.test(ib) ? k.v === ib : !!bn && achKey(k.v) === bn);
  const other = tk.filter((k) => k.v.replace(/\D/g, '').length >= 20 && !k.masked && !isB(k) && acctNum(k.v) !== me).length;   // آيبان تاني كامل ظاهر
  const full = tk.some((k) => !k.masked && k.v.length >= 8 && isB(k)), tail = bn.length >= 4 && t4(bn) !== t4(me) && tk.some((k) => k.masked && t4(k.v) === t4(bn));   // آخر 4 للمستفيد = آخر 4 للمرسل ⇒ لازم الرقم كامل
  if (!am.ok && process.env.BM_TF_ACHAMT !== '0') { const w = amtAch(t, amount); am.ok = w.ok; am.how = 'ach-' + w.how; am.seen = w.seen; }   // (V4.949)
  return { amount: am.ok, amount_how: am.how, benef: other ? '' : full ? 'full' : tail ? 'tail' : '', benef_other: other || undefined, amount_seen: am.seen };
}
// كل كتابة من الصفحة وقت تحويل ACH (فوق حدود العدد في subGuard) ⇒ { ok, why } — why من غير أي قيم
//  continue/confirm: ممنوع أي طلب شكله تقديم أو معاه رمز · final: POST على outside-transfer معاه الرمز، ومبلغه = مبلغ الطلب، ومفيهوش حساب غير المرسل/المستفيد
const PAY_RX = /(^|\/)(submit[\w-]*|[\w-]*-submit|pay|payment|payments|execute[\w-]*|transfer|ach|ipn)$/i;
export function achWrite({ stage, method, path, otp, body, amount, acct, from, feeBy, mode, bic }) {
  let j = null; try { j = JSON.parse(String(body || '')); } catch { /* */ }
  const am = [], ac = [], fp = [], sw = [], keys = []; let badKey = false;
  const walk = (v, k, d) => { if (d > 6) return; if (Array.isArray(v)) return v.forEach((x) => walk(x, k, d + 1)); if (v && typeof v === 'object') return Object.keys(v).forEach((q) => { keys.push(q); walk(v[q], q, d + 1); });
    if (v == null || v === '') return; if (/^amount$/i.test(k)) am.push(v); if (/^(swift|bic)(code)?$/i.test(k)) sw.push(cleanAcct(v)); if (/^fees?paidbyus$/i.test(k)) fp.push(String(v).toLowerCase()); const c = cleanAcct(v);
    if (/^EG\d{20,30}$/.test(c) || (/acc(oun)?t|iban/i.test(k) && /^\d{10,30}$/.test(c))) ac.push(c); if (/^(otp|otpcode|token|softtoken)$/i.test(k)) badKey = true; };
  walk(j, '', 0);
  const hasOtp = !!otp || badKey, p = String(path || '').replace(/\/+$/, '');
  if (stage !== 'final') return hasOtp ? { ok: false, why: 'otp-early' } : PAY_RX.test(p) ? { ok: false, why: 'submit-early' } : { ok: true, why: '' };
  if (String(method).toUpperCase() !== 'POST' || !/\/outside-transfer\//.test(p)) return { ok: false, why: 'final-path' };
  if (/calculate|fees|validate|cutoff/i.test(p.split('/').pop()) || !hasOtp) return { ok: false, why: 'final-not-submit' };
  if (mode && /\/ipn\//.test(p) !== (mode === 'instant')) return { ok: false, why: 'final-mode' };   // (V4.950) لحظي = outside-transfer/ipn/… بس · عادي = أي مسار غيره (ach)
  if (!am.length) return { ok: false, why: 'final-no-amount' };
  if (!am.every((x) => Math.abs(Number(normDigits(x).replace(/,/g, '')) - Number(amount)) < 0.005)) return { ok: false, why: 'final-amount' };
  if (feeBy && fp.some((x) => x !== (feeBy === 'benef' ? 'false' : 'true'))) return { ok: false, why: 'final-fee-by' };   // (V4.949) من يدفع العمولة في الطلب نفسه لازم = اختيار صاحب الطلب
  const mine = [achKey(acct), achKey(from)].filter(Boolean);
  if (ac.some((x) => !mine.includes(achKey(x)) || (/^EG/.test(x) && /^EG\d{27}$/.test(cleanAcct(acct)) && achKey(x) === mine[0] && x !== cleanAcct(acct)))) return { ok: false, why: 'final-acct' };
  if (bic) { const w = cleanAcct(bic).slice(0, 8); if (w.length !== 8 || !sw.length || sw.some((x) => x.slice(0, 8) !== w) || !ac.some((x) => achKey(x) === mine[0])) return { ok: false, why: 'final-bank' }; }   // (V4.950) غير المسجّل: كود البنك ورقم الحساب لازم يبانوا في الطلب نفسه
  return { ok: true, why: '' };
}
// ═══ (V4.949 · طلب المالك) ملخص شاشة المراجعة زي ما البنك عارضه — الشكل الحقيقي (24/12): «رصيد الحساب بعد EGP n» · «مبلغ التحويل / EGP n» · «تحويل عادي / العمولة المطبقة : EGP 57.5» · «من سيدفع / سأدفع العمولة» · «اجمالي المبلغ / EGP n» · سبب/تاريخ التحويل ═══
//  القيم دي بتروح للقاعدة بس (bm_tx_out.review لصاحب الطلب) — ممنوع تتحط في R/التقرير/السجل (غير fees و fee_by زي الأول).
const foldT = (x) => String(x || '').replace(/[\u200e\u200f\u0640\u064b-\u065f]/g, '').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/\s+/g, ' ').trim();
export const MODES = { normal: 'تحويل عادي', instant: 'تحويل لحظي' };   // (V4.950) بعد foldT
// (V4.950) بنك المستفيد غير المسجّل — نفس الاسم بالظبط (عربي/إنجليزي) من قايمة البنك
const foldB = (x) => String(x || '').toLowerCase().replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/[^\p{L}\p{N}]+/gu, '');
const bNames = (b) => [b && b.bank_ar, b && b.bank_en].map(foldB).filter((x) => x.length >= 3);
export const bankSame = (t, b) => bNames(b).includes(foldB(t));
export const bankIn = (t, b) => String(t || '').split(/\n+/).some((l) => { const v = foldB(l.replace(/^\s*(?:حساب|البنك|بنك\s*المستفيد|اسم\s*البنك)?\s*[-–:：]\s*/, '')); return bNames(b).includes(v); });
export const bankOther = (t, b) => { const m = /(?:^|\n)\s*حساب\s*[-–]\s*([^\n]{3,80})/.exec(String(t || '')); return !!m && /[\p{L}]{3}/u.test(m[1]) && !bNames(b).some((w) => foldB(m[1]).includes(w)); };   // «حساب - <اسم بنك>» مختلف
export function newBeneBadAch(b) {
  const s = cleanAcct(b && b.acct), c = String((b && b.bank_code) || '');
  if (!/^\d{4}$/.test(c) || c === '0002' || !bNames(b).length) return 'bank';
  if (/^EG/.test(s)) return !ibanOk(s) ? 'iban' : s.slice(4, 8) !== c ? 'bank' : '';
  return /^\d{6,30}$/.test(s) && acctNum(s) ? '' : 'acct';
}
export const PAYER = { us: 'سادفع العموله', benef: 'المستفيد سيدفع العموله' };   // بعد foldT
export function payerIn(text) {   // us | benef | both | '' — من سطور كاملة (زي ما البنك كاتبها)
  const L = String(text || '').split(/\n+/).map(foldT), h = (k) => L.some((x) => x === PAYER[k] || x === 'من سيدفع ' + PAYER[k] || x === 'من سيدفع: ' + PAYER[k]);
  return h('us') ? (h('benef') ? 'both' : 'us') : h('benef') ? 'benef' : '';
}
export function reviewSummary(text) {
  const t = normDigits(text).replace(/[\u200e\u200f]/g, '').replace(/٫/g, '.').replace(/[,٬،](?=\d{3}(\D|$))/g, ''), C = '(?:EGP|USD|EUR|SAR|GBP|جنيه|ج\\.?\\s?م|L\\.?E)', o = {};
  // العنوان ثم (باقي السطر من غير أرقام) ثم رقم — في نفس السطر أو السطر اللي بعده لو بادئ بعملة/رقم
  const num = (lb) => { const m = new RegExp('(?:' + lb + ')[^\\d\\n]{0,30}(?:\\n\\s*(?:' + C + ')?[\\s:]*)?(?<![\\d.])(\\d{1,12}(?:\\.\\d{1,3})?)(?![\\d.]*\\d|[\\/:-]\\d)', 'i').exec(t); return m ? Number(m[1]) : null; };
  const line = (lb) => { const L = t.split(/\n+/).map((x) => x.replace(/\s+/g, ' ').trim()).filter(Boolean), i = L.findIndex((x) => foldT(x).startsWith(foldT(lb))); if (i < 0) return ''; const r = L[i].slice(lb.length).replace(/^\s*[:：]?\s*/, ''); return (r || L[i + 1] || '').slice(0, 60); };
  o.amount = num('مبلغ\\s+التحويل'); o.fees = num('العمولة\\s+المطبقة|(?:ال)?رسوم|(?:ال)?مصاريف|(?<!دفع\\s{1,3})العمولة|fees?'); o.total = num(TOT + '(?:\\s+المبلغ|\\s+مبلغ\\s+(?:التحويل|الخصم))?'); o.after = num('رصيد\\s+الحساب\\s+بعد|الرصيد\\s+بعد(?:\\s+التحويل)?');
  const p = payerIn(t); o.fee_by = p === 'both' ? '' : p;
  o.mode = /(^|\n)\s*تحويل\s+لحظي/.test(t) ? 'instant' : /(^|\n)\s*تحويل\s+عادي/.test(t) ? 'normal' : '';
  const d = line('تاريخ التحويل'); o.date = /\d/.test(d) || /^(الان|الآن|اليوم)$/.test(d) ? d.slice(0, 40) : '';
  for (const k of Object.keys(o)) if (o[k] == null || o[k] === '') delete o[k];
  return o;
}
