#!/usr/bin/env node
// اختبار قارئ كشف الحساب Node (bm_stmt_parse.mjs) — ملف اصطناعي (xls BIFF + xlsx) بـ26 حركة (منها تحويل + رسومه بنفس رقم الحركة والمرجع)
//  ⇒ نفس النتيجة بالظبط من قارئ الواجهة bmstParse_ (بيتقرا من index_web.html ويتشغّل في vm بنفس SheetJS) + نفس بصمة md5 ⇒ مفاتيح مختلفة للتحويل والرسوم.
//  الاستخدام: XLSX_MODULE=<مسار xlsx> node tools/bm/bm_stmt_parse_test.mjs [index_web.html]   · BM_STMT_SAMPLE=<ملف حقيقي> ⇒ أعداد بس (من غير أي قيمة)
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import vm from 'node:vm'; import crypto from 'node:crypto';
import { loadXlsx, parseStmtBuffer, parseStmtAoa, stmtKey, stmtRowsForDb, stmtHeadHint } from './bm_stmt_parse.mjs';

const HERE = path.dirname(new URL(import.meta.url).pathname);
const IDX = process.argv[2] || path.join(HERE, '..', '..', 'index_web.html');
let fails = 0; const ok = (c, m) => { if (!c) fails++; console.log((c ? '  ✔ ' : '  ✖ ') + m); };
const XLSX = loadXlsx();

// ── ملف اصطناعي زي شكل ملف البنك (حساب وهمي، أرقام وهمية) ──
export const ACCT = '1080001000009999';
const HDR = ['الرصيد بعد المعاملة', 'دائن', 'مدين', 'تاريخ و وقت المعاملة', 'تاريخ الحق', 'البيان', 'رقم المستند', 'الرقم المرجعي', 'كود الحركة', 'رقم الحركة', 'الحدث', 'كود فرع التنفيذ', 'اسم فرع التنفيذ'];
// (V4.905) نفس الكشف بالإنجليزي (لغة «English» في نموذج البوابة) — عناوين أعمدة ورأس إنجليزي
const HDR_EN = ['Balance After Transaction', 'Credit', 'Debit', 'Transaction Date & Time', 'Value Date', 'Description', 'Document No', 'Reference No', 'Transaction Code', 'Transaction No', 'Event', 'Branch Code', 'Branch Name'];
export function fixtureTxs(n = 26) {
  const T = [];
  for (let i = 0; i < n; i++) {
    const d = new Date(Date.UTC(2026, 10, 20 + Math.floor(i / 2), 9 + (i % 7), 5 * (i % 11), i)), at = d.toISOString().slice(0, 19).replace('T', ' '), day = at.slice(0, 10);
    const ref = '90000000' + String(1000 + Math.floor(i / 2)).slice(-4), no = '108IP' + String(1e9 + Math.floor(i / 2)).slice(-10) + 'A';
    if (i % 2 === 0) T.push([0, 500 + i * 10.25, at, day, 'تحويل وارد تجريبي ' + i, '', ref, 'IP1', no, 'INIT', '495', 'قطاع التجزئة']);
    else T.push([5, 0, at.slice(0, 18) + '1', day, 'رسوم التحويل', '', ref, 'CHF', no, 'INIT', '495', 'قطاع التجزئة']);   // نفس رقم الحركة والمرجع ⇒ حركة تانية (الرسوم)
  }
  T[7][4] = ' طلب دفتر شيكات | '; T[7][5] = 'D7';   // بيان بمسافات زايدة + رقم مستند
  T[3] = T[1].slice();   // رسوم تانية متطابقة تماماً مع الأولى (نفس الثانية/المرجع/الرقم/المبلغ/البيان) — الفرق الرصيد بعد المعاملة بس ⇒ مفتاحين
  return T;
}
export function fixtureAoa(opt = {}) {
  const OPEN = 1000, T = fixtureTxs(opt.n); let bal = OPEN;
  const rows = T.map((t) => { bal = Math.round((bal + t[1] - t[0]) * 100) / 100; return [bal, t[1], t[0]].concat(t.slice(2)); });
  if (opt.desc) rows.reverse();   // الأحدث الأول (زي بعض الملفات) ⇒ القارئ بيقلبها
  const L = opt.en ? ['Customer Name', 'Currency', 'Start Date', 'Branch No', 'Opening Balance', 'End Date', 'Account Number', 'Current Balance', 'IBAN', 'Available Balance', 'CIF'] : ['اسم العميل', 'العملة', 'تاريخ البداية', 'رقم الفرع', 'الرصيد الافتتاحي', 'تاريخ النهاية', 'رقم الحساب', 'الرصيد الحالي', 'رقم الحساب الدولي', 'الرصيد المتاح', 'الرقم التعريفي'];
  const a = [[opt.en ? 'Account Statement' : 'كشف حساب'], [], [], ['', '', L[0], 'شركة تجريبية للسفر', '', L[1], 'EGP', '', L[2], '2026-11-20'],
    ['', '', L[3], '108', '', L[4], String(OPEN), '', L[5], '2026-12-15'],
    ['', '', L[6], opt.acct || ACCT, '', L[7], String(bal)], ['', '', L[8], 'EG000000000000000000000009999', '', L[9], String(bal)],
    ['', '', L[10], '99999999'], [], opt.en ? HDR_EN : HDR].concat(rows, [['', '', '', '', '', '', '', '', '', '', '', '', '']]);
  return { aoa: a, open: OPEN, close: bal, n: rows.length };
}
export function fixtureFile(ext, dir, opt) { const { aoa } = fixtureAoa(opt); const ws = XLSX.utils.aoa_to_sheet(aoa), wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, 'Statement'); return Buffer.from(XLSX.write(wb, { type: 'buffer', bookType: ext === 'xls' ? 'biff8' : 'xlsx' })); }

// ── قارئ الواجهة من index_web.html في vm (نفس SheetJS + md5 Node) ──
function browserParser() {
  const src = fs.readFileSync(IDX, 'utf8');
  const pick = (re) => { const m = src.match(re); if (!m) throw new Error('browser fn missing: ' + re); return m[0]; };
  const code = [pick(/function bmstNum_\(v\)[^\n]*\n/), pick(/function bmstNorm_\(s\)[^\n]*\n/), pick(/function bmstDate_\(v\) \{[\s\S]*?\n\}\n/), pick(/var BMST_COLS_ = [^\n]*\n/), pick(/var BMST_HDR_ = [^\n]*\n/), pick(/function bmstParse_\(aoa\) \{[\s\S]*?\n\}\n/), pick(/function bmstKey_\(o\) \{[\s\S]*?\n\}\n/)].join('\n');
  const ctx = { XLSX, mfMd5_: (t) => crypto.createHash('md5').update(t, 'utf8').digest('hex') };
  vm.createContext(ctx); vm.runInContext(code + '\nthis.parse = bmstParse_;', ctx);
  return ctx.parse;
}

const main = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bmstp-'));
  const bParse = browserParser();
  for (const ext of ['xls', 'xlsx']) {
    const buf = fixtureFile(ext, dir), F = fixtureAoa();
    ok(ext !== 'xls' || buf.slice(0, 4).toString('hex') === 'd0cf11e0', ext + ': BIFF signature');
    const P = parseStmtBuffer(buf);
    ok(P.rows.length === F.n && F.n === 26, ext + ': 26 حركة (' + P.rows.length + ')');
    ok(P.acct === ACCT && P.cur === 'EGP' && P.open === F.open && P.close === F.close && P.from === '2026-11-20' && P.to === '2026-12-15' && P.sumOk === true && P.lastOk === true, ext + ': الرأس (حساب/عملة/أرصدة/فترة) + الاتساق');
    const keys = new Set(P.rows.map((r) => r.k)); ok(keys.size === 26 && P.warn.length === 0, ext + ': 26 مفتاح مختلف (التحويل والرسوم بنفس رقم الحركة ⇒ مفتاحين) ومفيش تحذيرات');
    ok(P.rows[0].no === P.rows[1].no && P.rows[0].ref === P.rows[1].ref && P.rows[0].k !== P.rows[1].k && P.rows[1].desc === 'رسوم التحويل' && P.rows[1].dr === 5 && P.rows[1].cr === 0, ext + ': الصف 1 و2 نفس رقم الحركة/المرجع ومفتاح مختلف');
    ok(P.rows[7].desc === 'طلب دفتر شيكات |' && P.rows[7].doc === 'D7', ext + ': البيان بيتنضّف من المسافات الزايدة');
    { const a = P.rows[1], b = P.rows[3], same = ['no', 'ref', 'at', 'desc', 'dr', 'cr'].every((f) => a[f] === b[f]);
      ok(same && a.bal !== b.bal && a.k !== b.k && a.k === crypto.createHash('md5').update([a.no, a.ref, a.at, String(a.dr), String(a.cr), a.desc, String(a.bal)].join('|'), 'utf8').digest('hex'), ext + ': رسومين متطابقين والفرق الرصيد بس ⇒ مفتاحين مختلفين (الرصيد في المفتاح = صيغة القاعدة)'); }
    // نفس نتيجة قارئ الواجهة (نفس aoa من SheetJS)
    const wb = XLSX.read(new Uint8Array(buf), { type: 'array', cellDates: false, raw: true }), aoa = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: '' });
    const B = bParse(aoa);
    const strip = (Q) => JSON.stringify({ acct: Q.acct, cur: Q.cur, open: Q.open, close: Q.close, avail: Q.avail, from: Q.from, to: Q.to, sdr: Q.sdr, scr: Q.scr, sumOk: Q.sumOk, lastOk: Q.lastOk, warn: Q.warn, rows: Q.rows });
    ok(strip(B) === strip(P), ext + ': نفس نتيجة قارئ الواجهة bmstParse_ حرفياً (الصفوف + المفاتيح md5)');
    ok(P.rows.every((r) => r.k === stmtKey(r) && /^[0-9a-f]{32}$/.test(r.k)), ext + ': المفتاح = md5(no|ref|at|dr|cr|desc)');
    const db = stmtRowsForDb(P); ok(db.length === 26 && !('k' in db[0]) && Object.keys(db[0]).join() === 'no,ref,at,vd,desc,doc,code,ev,br,brn,dr,cr,bal', ext + ': صفوف القاعدة بنفس حقول bm_stmt_import');
  }
  // (V4.905) الكشف بالإنجليزي ⇒ نفس الصفوف والمفاتيح بالظبط (القيم واحدة — العناوين بس اللي اتغيّرت) + نفس قارئ الواجهة
  for (const ext of ['xls', 'xlsx']) {
    const P = parseStmtBuffer(fixtureFile(ext, null, { en: true })), A = parseStmtBuffer(fixtureFile(ext));
    const wb = XLSX.read(new Uint8Array(fixtureFile(ext, null, { en: true })), { type: 'array', cellDates: false, raw: true }), B = bParse(XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: '' }));
    ok(P.rows.length === 26 && P.acct === ACCT && P.cur === 'EGP' && P.from === '2026-11-20' && P.to === '2026-12-15' && P.sumOk === true && P.lastOk === true && JSON.stringify(P.rows.map((r) => r.k)) === JSON.stringify(A.rows.map((r) => r.k)) && JSON.stringify(B.rows.map((r) => r.k)) === JSON.stringify(P.rows.map((r) => r.k)) && P.warn.length === 0,
      ext + ' (V4.905) English: 26 حركة + الرأس + نفس مفاتيح العربي ونفس قارئ الواجهة'); }
  // (V4.905) ملف من غير صف عناوين معروف ⇒ تلميح بالعناوين بس (من غير قيم)
  { const ws = XLSX.utils.aoa_to_sheet([['x'], ['Txn Dt', 'Narr', 'Amount Debit', 'Amount Credit', 'Bal Amt'], ['2026-12-01', 'شركة تجريبية للسفر', 5, 0, 100]]), wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, 'S');
    const h = stmtHeadHint(Buffer.from(XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }))); ok(/^r1:/.test(h) && /Amount Debit/.test(h) && !/شركة|100/.test(h), '(V4.905) تلميح العناوين: ' + h); }
  // الأحدث الأول ⇒ بيتقلب للأقدم الأول · ملف غلط ⇒ خطأ واضح
  { const P = parseStmtAoa(fixtureAoa({ desc: true }).aoa, XLSX); ok(P.desc_order === true && P.rows[0].at < P.rows[25].at && P.lastOk === true, 'الأحدث الأول ⇒ اتقلب للأقدم الأول'); }
  { let e = ''; try { parseStmtAoa([['عمود', 'تاني'], [1, 2]], XLSX); } catch (x) { e = x.message; } ok(/ما لقيتش صف عناوين/.test(e), 'ملف غلط ⇒ «ما لقيتش صف عناوين الأعمدة»'); }
  // (اختياري) ملف حقيقي — أعداد بس
  if (process.env.BM_STMT_SAMPLE) {
    const P = parseStmtBuffer(fs.readFileSync(process.env.BM_STMT_SAMPLE)); const ks = new Set(P.rows.map((r) => r.k));
    const nos = new Set(P.rows.map((r) => r.no)), B = browserParser()(XLSX.utils.sheet_to_json(XLSX.read(fs.readFileSync(process.env.BM_STMT_SAMPLE), { type: 'buffer', cellDates: false, raw: true }).Sheets[XLSX.read(fs.readFileSync(process.env.BM_STMT_SAMPLE), { type: 'buffer' }).SheetNames[0]], { header: 1, raw: true, defval: '' }));
    ok(P.rows.length > 0 && ks.size === P.rows.length && P.acct.length >= 6, 'الملف الحقيقي: ' + P.rows.length + ' حركة · ' + ks.size + ' مفتاح مختلف · أرقام حركة مختلفة ' + nos.size + ' · حساب ' + (P.acct ? 'موجود' : 'ناقص') + ' · عملة ' + (P.cur ? 'موجودة' : 'ناقصة') + ' · sumOk=' + P.sumOk + ' lastOk=' + P.lastOk + ' · تحذيرات ' + P.warn.length);
    ok(JSON.stringify(B.rows.map((r) => r.k)) === JSON.stringify(P.rows.map((r) => r.k)), 'الملف الحقيقي: نفس مفاتيح قارئ الواجهة');
  }
  fs.rmSync(dir, { recursive: true, force: true });
  console.log(fails ? '\n✖ فشل ' + fails : '\n✔ كل الفحوص نجحت');
  process.exit(fails ? 1 : 0);
};
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) main();
