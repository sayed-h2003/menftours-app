// (V4.984) قراءة إجماليات إقرار المرتبات المقدَّم من PDF «طباعة النموذج» نفسه (FormPDFSet) — جوه ذاكرة الـrunner بس.
//  اللي بيخرج: العدد + الإجماليات (أرقام) أو سبب عدم القراءة + «عينة بنية» متخفية (كلمات من قاموس النماذج بس · كل رقم ⇒ # · أي كلمة تانية ⇒ ؟طولها). ولا اسم ولا رقم قومي ولا صف موظف.
//  القاعدة: مفيش تخمين — عنوان واحد ⇒ قيمة واحدة، ولو نفس العنوان جنبه قيم مختلفة ⇒ ambiguous، ولو الأرقام مش منطقية ⇒ sanity.
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import * as PM from './pay_map.mjs';

let LIB = null;
export async function pdfjs() {
  if (LIB) return LIB; const env = process.env, c = [];
  if (env.PDFJS_MODULE) c.push(env.PDFJS_MODULE);
  if (env.PW_MODULE) c.push(path.join(path.dirname(path.dirname(env.PW_MODULE)), 'pdfjs-dist', 'legacy', 'build', 'pdf.mjs'));
  for (const p of c) { try { LIB = await import(pathToFileURL(p).href); return LIB; } catch { /* */ } }
  try { LIB = await import('pdfjs-dist/legacy/build/pdf.mjs'); } catch { LIB = null; } return LIB;
}
// توحيد الكتابة: أشكال العرض (FE70–FEFF) ⇒ حروف عادية · تشكيل/تطويل/علامات اتجاه بتتشال · أ/إ/آ⇒ا · ى⇒ي · ة⇒ه · أرقام عربي ⇒ إنجليزي
export const nz = (s) => String(s == null ? '' : s).normalize('NFKC').replace(/[\u0610-\u061A\u064B-\u065F\u0670\u0640\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, '')
  .replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/٫/g, '.').replace(/٬/g, ',').replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/\s+/g, ' ').trim();
const AR = /[\u0600-\u06FF]/;
const rev = (s) => String(s).replace(/[\u0600-\u06FF]+(?: +[\u0600-\u06FF]+)*/g, (w) => [...w].reverse().join(''));
// القاموس: عناوين أعمدة الموقع نفسها + كلمات النماذج — الأسماء والوظائف والعناوين مش فيه عن قصد
const EXTRA = 'اجمالي الاجمالي مجموع المجموع عدد العاملين الموظفين العاملون عمال العماله مصريين مصريه اجانب اجنبيه محليين المرتبات مرتبات الاجور اجور المدفوعه المنصرفه المسدده المستحقه المستحق مستحق الواجب السداد سدادها سداد المبلغ مبلغ المبالغ قيمه القيمه ضريبه الضريبه ضريبي الضريبي الضرائب مصلحه المصريه نموذج النموذج رقم الشهر شهر الفتره فتره السنه سنه الربع ربع الاول الثاني الثالث الرابع السنوي السنويه الشهري الشهريه سنويه سنوي شهري تسويه التسويه التسويات اقرار الاقرار بيان بيانات البيانات الاحتساب احتساب لضريبه توحيد منظومه التامينات تامينات الاجتماعيه حصه العامل الشركه صاحب العمل المنشاه الصحي الشامل صندوق الشهداء مساهمه المساهمه التكافليه تكافليه اسر دمغه الدمغه النسبيه المهن اسم الاسم كود الكود التاريخ تاريخ التقديم تقديم من الي عن في علي حتي بدايه نهايه نوع الصرفيه صرفيه اساسيه اضافيه مدفوعات خلال الفتره المحتسبه المخصومه المورده الفرق فرق زياده عجز رصيد جنيه قرش صفحه ملاحظات توقيع التوقيع ختم الممول المسجل التسجيل الملف مامور ماموريه المختصه العنوان النشاط الوعاء وعاء الاعفاء اعفاء الشخصي صافي الدخل الاستحقاقات الاستقطاعات اجر الاجر التاميني المحول اصابات عمل دعم ذوي الهمم';
const VOC = new Set([...EXTRA.split(' '), ...PM.SITE_COLS.flatMap((c) => nz(c[1]).split(/[^\u0600-\u06FF]+/)), ...PM.TPL_EXTRA.flatMap((c) => nz(c[1]).split(/[^\u0600-\u06FF]+/)), ...PM.DL_ALIAS.flatMap((c) => nz(c[0]).split(/[^\u0600-\u06FF]+/))].map(nz).filter((w) => w.length > 1));
const words = (s) => nz(s).split(/[^\u0600-\u06FF]+/).filter((w) => w.length > 2);

// PDF ⇒ سطور [{p, y, it: [{x, w, s}]}] (من فوق لتحت) + خانات AcroForm لو موجودة
export async function pdfLines(bytes) {
  const L = await pdfjs(); if (!L) return { why: 'no-pdfjs' };
  let doc = null; const o = { pages: 0, lines: [], fields: [], chars: 0, imgs: 0 };
  try {
    doc = await L.getDocument({ data: new Uint8Array(bytes), isEvalSupported: false, disableFontFace: true, useSystemFonts: false, verbosity: 0, stopAtErrors: false }).promise; o.pages = doc.numPages;
    for (let n = 1; n <= Math.min(doc.numPages, 40); n++) {
      const pg = await doc.getPage(n), tc = await pg.getTextContent(), I = [];
      for (const t of tc.items) { const s = nz(t.str); if (!s) continue; o.chars += s.length; I.push({ x: t.transform[4], y: t.transform[5], w: t.width || 0, h: Math.abs(t.transform[3]) || t.height || 8, s }); }
      if (!I.length) { const ops = await pg.getOperatorList().catch(() => null); if (ops && ops.fnArray.some((f) => f === L.OPS.paintImageXObject || f === L.OPS.paintInlineImageXObject || f === L.OPS.paintImageMaskXObject)) o.imgs++; }
      for (const a of await pg.getAnnotations().catch(() => [])) if (a.fieldName && a.fieldValue != null && a.fieldValue !== '' && o.fields.length < 400) o.fields.push([String(a.fieldName), String(a.fieldValue)]);
      o.lines.push(...toLines(I, n));
      pg.cleanup();
    }
  } catch (e) { return { why: /password/i.test(String(e && e.name)) ? 'password' : 'bad-pdf' }; } finally { try { if (doc) await doc.destroy(); } catch { /* */ } }
  if (!o.chars && !o.fields.length) return { ...o, why: o.imgs ? 'image-only' : 'no-text' };
  return orient(o);
}
// قطع النص ⇒ سطور بالإحداثيات (y متقارب = نفس السطر)
export function toLines(I, p) { const L = []; let cur = null; for (const i of I.slice().sort((a, b) => b.y - a.y || b.x - a.x)) { if (!cur || Math.abs(cur.y - i.y) > Math.max(2.5, i.h * 0.45)) L.push(cur = { p, y: i.y, it: [] }); cur.it.push({ x: i.x, w: i.w, h: i.h, s: i.s }); } return L; }
// اتجاه النص بعد تجميع القطع (فيه ملفات كل حرف قطعة لوحده): بنعدّ كلمات القاموس بالقراءة العادية وبقطع مقلوبة ⇒ الأكتر بيكسب
export function orient(o) {
  const V = (fn) => o.lines.map((l) => ({ ...l, it: joinRtl(l.it.map((i) => ({ ...i, s: fn(i.s) }))) })), cnt = (L) => { let k = 0, a = 0; for (const l of L) for (const i of l.it) for (const w of words(i.s)) { a++; if (VOC.has(w)) k++; } return [k, a]; };
  const A = V((s) => s), B = V(rev), [f, ar] = cnt(A), [r] = cnt(B); o.voc = [f, r, ar]; o.rev = r > f * 1.5 && r >= 2; o.lines = o.rev ? B : A;
  if (!o.fields.length && Math.max(f, r) < 2) o.why = ar ? 'unknown-words' : 'no-arabic';   // خط من غير ToUnicode ⇒ رموز مش مقروءة
  return o;
}
// أجزاء الكلمات/العناوين المتجاورة على نفس السطر ⇒ خانة واحدة (المسافة الكبيرة = خانة تانية)
function joinRtl(it) {
  const S = it.slice().sort((a, b) => b.x + b.w - (a.x + a.w)), out = [];
  for (const i of S) { const c = out[out.length - 1], gap = c ? c.x - (i.x + i.w) : 99, num = /^[-\d.,()%/]+$/.test(i.s), cnum = c && /^[-\d.,()%/]+$/.test(c.s);
    const h = i.h || 8, split = /^[\d.,]$/.test(i.s) && cnum;
    if (split && gap < h * 0.2) { c.s = i.s + c.s; c.w = c.x + c.w - i.x; c.x = i.x; }   // رقم متقطّع خانة خانة (الأرقام من الشمال لليمين)
    else if (c && !num && !cnum && gap < Math.max(3.5, h * 0.4)) { c.s += (gap > h * 0.12 || / $/.test(c.s) ? ' ' : '') + i.s; c.w = c.x + c.w - i.x; c.x = i.x; } else out.push({ ...i }); }
  return out;
}
const numOf = (s) => { const t = String(s).replace(/\s/g, '').replace(/^\((.*)\)$/, '-$1').replace(/(جنيه|ج\.م\.?|egp)$/i, ''); return /^-?(\d{1,3}(,\d{3})+|\d{1,12})(\.\d{1,3})?$/.test(t) ? Number(t.replace(/,/g, '')) : null; };
// المفاتيح: n العدد · pay المرتبات · ins التأمينات · tax الضريبة · net الصافي (الترتيب = الأولوية)
const KEYS = [
  ['n', [/^(اجمالي )?عدد (ال)?(عاملين|موظفين|عمال)( بالمنشاه| بالشركه)?$/, /^اجمالي (العاملين|الموظفين)$/]],
  ['pay', [/^اجمالي (ال)?(مرتبات|اجور)( والاجور| و الاجور)?( وما في حكمها)?( المدفوعه| المنصرفه| المسدده)?( خلال الفتره| عن الفتره)?$/, /^اجمالي الاستحقاقات$/, /^اجمالي المبالغ المدفوعه( للعاملين)?$/]],
  ['ins', [/^(اجمالي )?حصه العامل(ين)? في التامينات( الاجتماعيه)?( والمعاشات)?$/, /^(اجمالي )?(ال)?تامينات( ال)?اجتماعيه( حصه العامل(ين)?)?$/]],
  ['tax', [/^(اجمالي )?الضريبه (المستحقه|المحتسبه)( عن الفتره| للسداد| السداد)?$/, /^اجمالي الضريبه المستحقه عن جميع انواع العماله$/, /^اجمالي (قيمه )?الضريبه$/, /^الضريبه الواجبه السداد$/]],
  ['net', [/^(اجمالي )?صافي الاجر( النهائي)?$/, /^اجمالي الصافي$/]]];
const FLD = [['n', /EMP_TOT$/i], ['pay', /TOT_PAID_SALARY/i], ['ins', /EMP_SOC_INS/i], ['tax', /EMP_TAXES_DUE|TAXES_DUE$/i]];
const clean = (s) => nz(s).replace(/^[\d.\-–()\s:]+|[\d.\-–()\s:*]+$/g, '').replace(/\((.*?)\)/g, ' $1 ').replace(/[،,:/]/g, ' ').replace(/\s+/g, ' ').trim();
const empRow = (l) => l.it.some((i) => /\d{14}/.test(i.s.replace(/\s/g, '')));
export function pdfTotals(P) {
  if (P.why) return { why: P.why }; const got = {}, how = {}, amb = [];
  const add = (k, v, w) => { (got[k] = got[k] || []).push(v); how[k] = how[k] || w; };
  for (const [f, v0] of P.fields) for (const [k, rx] of FLD) if (rx.test(f.replace(/\[\d+\]/g, ''))) { const v = numOf(nz(v0)); if (v != null) add(k, v, 'field'); }
  const lines = P.lines;
  if (!Object.keys(got).length) {
    for (const [k, RX] of KEYS) for (const rx of RX) { if (got[k]) break;   // أول صيغة لقيناها هي اللي بتتاخد
      lines.forEach((l, li) => empRow(l) || l.it.forEach((c, ci) => { if (!rx.test(clean(c.s))) return;
        // ① نفس السطر: أول خانة بعد العنوان (شماله) لازم تكون الرقم — ② وإلا السطر اللي تحته في نفس العمود
        const nx = l.it.slice(ci + 1).find((x) => !/^[:\-–|]*$|^(جنيه|ج\.م)$/.test(x.s)), v = nx ? numOf(nx.s) : null;
        if (v != null) return add(k, v, 'line');
        const d = lines[li + 1]; if (!d || empRow(d) || d.p !== l.p || l.y - d.y > 30) return; const m = d.it.filter((x) => numOf(x.s) != null && x.x < c.x + c.w && x.x + x.w > c.x); if (m.length !== 1) return;
        const d2 = lines[li + 2]; if (d2 && d2.p === l.p && d.y - d2.y < 30 && d2.it.some((x) => numOf(x.s) != null && x.x < c.x + c.w && x.x + x.w > c.x)) return;   // عمود جدول (أكتر من رقم تحت العنوان) ⇒ ده صف موظف مش إجمالي
        add(k, numOf(m[0].s), 'below'); })); }
  }
  const o = {}; for (const [k, L] of Object.entries(got)) { const u = [...new Set(L)]; if (u.length === 1) o[k] = u[0]; else amb.push(k); }
  if (!Object.keys(o).length) return { why: amb.length ? 'ambiguous:' + amb.join(',') : 'labels-not-found' };
  if ((o.n != null && (!Number.isInteger(o.n) || o.n < 0 || o.n > 20000)) || Object.values(o).some((v) => v < 0 || v > 1e10) || (o.pay != null && ['tax', 'ins', 'net'].some((k) => o[k] != null && o[k] > o.pay * 1.0001 + 0.01))) return { why: 'sanity' };
  if (o.pay == null && o.tax == null && o.ins == null) return { why: 'amounts-not-found' };
  return { ...o, how: [...new Set(Object.values(how))].join('+'), ...(amb.length ? { amb } : {}) };
}
// عينة البنية: سطور فيها كلمتين معروفتين على الأقل · صف موظف/اسم ⇒ عدد بس · الكلمة المجهولة طولها بس · خانات AcroForm بأسماءها من غير قيم
export function pdfSample(P, max = 60) {
  const S = { why: P.why, pages: P.pages, chars: P.chars, imgs: P.imgs || undefined, rev: P.rev || undefined, voc: P.voc, emp_rows: 0, hidden: 0, lines: [] }; if (!P.lines) return S;
  const seen = new Set(); for (const l of P.lines) { if (empRow(l)) { S.emp_rows++; continue; }
    const kw = l.it.flatMap((i) => words(i.s)).filter((w) => VOC.has(w)); const nn = l.it.filter((i) => numOf(i.s) != null).length;
    const t = kw.length < 2 ? (nn >= 1 && !l.it.some((i) => /[\u0600-\u06FFA-Za-z]/.test(i.s)) ? l.it.map((i) => i.s.replace(/\d/g, '#')).join(' | ') : '') : l.it.map((i) => i.s.replace(/[\u0600-\u06FF]+/g, (w) => (VOC.has(nz(w)) || w.length < 2 ? w : '؟' + w.length)).replace(/[A-Za-z]{2,}/g, (w) => (/^(EGP|PDF|U001|PY04|UA01)$/i.test(w) ? w : 'x' + w.length)).replace(/\d/g, '#')).join(' | ');
    if (!t) { S.hidden++; continue; } const q = t.replace(/#+/g, '#'); if (seen.has(q) || S.lines.length >= max) continue; seen.add(q); S.lines.push([l.p, Math.round(l.y), t.slice(0, 200)]); }
  if (P.fields && P.fields.length) S.fields = [...new Set(P.fields.map((f) => f[0].replace(/\d{5,}/g, '#').split('.').pop().slice(0, 40)))].slice(0, 80);
  return S;
}
export const PDF_WHY = { 'no-pdfjs': 'مكتبة قراءة PDF مش موجودة', 'image-only': 'الملف صورة', 'no-text': 'الملف من غير نص', 'unknown-words': 'خط الملف مش مقروء', 'no-arabic': 'مفيش نص عربي', 'labels-not-found': 'العناوين مختلفة', 'amounts-not-found': 'المبالغ مش ظاهرة', sanity: 'أرقام مش منطقية', 'bad-pdf': 'ملف تالف', password: 'ملف بكلمة سر' };
