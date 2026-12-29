// بنك مصر — قارئ كشف الحساب Excel (المرحلة 2 · V4.896 · 676): نسخة Node من قارئ الواجهة bmstParse_ في index_web.html — نفس السلوك بالظبط
//  (صف العناوين بالمحتوى، رأس «عنوان ⇐ قيمة»، نفس التطبيع والأرقام والتواريخ، ونفس بصمة الحركة tx_key = md5(رقم الحركة|الرقم المرجعي|التاريخ|مدين|دائن|البيان|الرصيد بعد المعاملة))
//  ⇒ اللي السكربت بيخزّنه تلقائياً (bm_stmt_store) والمستورد يدوياً من الشاشة (bm_stmt_import) بيتلاقوا على نفس المفتاح ⇒ مفيش تكرار.
//  القراءة من الملف نفسه (xls BIFF / xlsx / csv) بمكتبة SheetJS — بتتحمّل من: XLSX_MODULE (مسار) ⇒ .bm_pw/node_modules/xlsx ⇒ xlsx العادية ⇒ /opt/node-tools.
//  (V4.905) العناوين بالإنجليزي كمان (كشف «English» من البوابة: Transaction Date/Value Date/Description/Debit/Credit/Balance/Reference…) — نفس التعديل في BMST_COLS_/BMST_HDR_ بالواجهة.
//  من غير أي اتصال ومن غير أي طباعة — الدالة بترجّع الصفوف للمنادي بس. أي تعديل هنا لازم يتعمل في bmstParse_ كمان (والعكس) — اختبار: tools/bm/bm_stmt_parse_test.mjs
import { createRequire } from 'node:module';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const require = createRequire(import.meta.url);
const HERE = path.dirname(new URL(import.meta.url).pathname);

let XLSX_ = null;
export function loadXlsx(opt) {
  if (XLSX_) return XLSX_;
  const env = process.env;
  const cands = [opt && opt.module, env.XLSX_MODULE, env.XLSX_JS, path.join(HERE, '..', '..', '.bm_pw', 'node_modules', 'xlsx'), 'xlsx', '/opt/node-tools/node_modules/xlsx'].filter(Boolean);
  const errs = [];
  for (const c of cands) { try { const m = require(c); if (m && m.read && m.utils) { XLSX_ = m; return m; } } catch (e) { errs.push(String(c).split('/').pop() + ':' + String(e && e.code || e.message || e).slice(0, 30)); } }
  throw new Error('xlsx-missing (' + errs.join(', ') + ')');
}

// ── نفس دوال الواجهة (bmstNum_ / bmstNorm_ / bmstDate_) ──
export function stmtNum(v) { if (v == null || v === '') return null; if (typeof v === 'number') return isFinite(v) ? v : null; const s = String(v).replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x660)).replace(/[٬,\s]/g, '').replace('٫', '.'); if (!/^-?\d+(\.\d+)?$/.test(s)) return null; return +s; }
export function stmtNorm(s) { return String(s == null ? '' : s).replace(/[\u064B-\u0652\u0640]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/\s+/g, '').trim(); }
export function stmtDate(v, XLSX) {   // «2026-12-15 13:13:32» / رقم Excel التسلسلي ⇒ نص (زي bmstDate_: الرقم بيتحوّل بـ XLSX.SSF لو متاحة)
  if (v == null || v === '') return '';
  if (typeof v === 'number' && XLSX && XLSX.SSF) { const p = XLSX.SSF.parse_date_code(v); if (!p) return String(v); const z = (n) => ('0' + n).slice(-2); return p.y + '-' + z(p.m) + '-' + z(p.d) + ((p.H || p.M || p.S) ? ' ' + z(p.H) + ':' + z(p.M) + ':' + z(p.S) : ''); }
  return String(v).replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x660)).trim();
}
export const STMT_COLS = [['bal', /^الرصيد|^(running|ledger|closing)?balance/i], ['cr', /^دائن$|^(credit|cr|creditamount|deposits?|depositamount):?$/i], ['dr', /^مدين$|^(debit|dr|debitamount|withdrawals?|withdrawalamount):?$/i], ['vd', /الحق|الاستحقاق|valuedate/i], ['at', /تاريخ|date/i], ['desc', /^البيان$|الوصف|التفاصيل|^(description|narrative|narration|details|transactiondetails|transactiondescription|particulars|remarks?):?$/i], ['doc', /المستند|^document|^cheque/i], ['ref', /المرجع|reference|^ref(no)?:?$/i], ['code', /كودالحركه|كودالعمليه|رمزالحركه|^(transaction|trn|txn|tran)code:?$/i], ['no', /رقمالحركه|رقمالعمليه|^(transaction|trn|txn|tran)(no|number|id):?$/i], ['ev', /^الحدث$|^event:?$/i], ['br', /كودفرع|رقمفرع|^branch(code|no|number):?$/i], ['brn', /اسمفرع|فرعالتنفيذ|^(branch|branchname|executionbranch):?$/i]];
export const STMT_HDR = [['name', /^اسمالعميل$|^(customername|clientname|accountname):?$/i], ['branch', /^رقمالفرع$|^(branch|branchno|branchnumber|branchcode):?$/i], ['acct', /^رقمالحساب$|^(accountnumber|accountno|accountnum|account):?$/i], ['iban', /^رقمالحسابالدولي$|iban/i], ['cif', /^الرقمالتعريفي$|^(cif|cifno|customerid|customernumber|customerno):?$/i], ['cur', /^العمله$|^(currency|ccy):?$/i], ['open', /^الرصيدالافتتاحي$|^openingbalance:?$/i], ['close', /^الرصيدالحالي$|^(closingbalance|currentbalance|ledgerbalance):?$/i], ['avail', /^الرصيدالمتاح$|^availablebalance:?$/i], ['from', /^تاريخالبدايه$|^(fromdate|startdate|datefrom|periodfrom|from):?$/i], ['to', /^تاريخالنهايه$|^(todate|enddate|dateto|periodto|to):?$/i]];

// نفس بصمة القاعدة (673) والواجهة (bmstKey_): md5 utf8
export function stmtKey(o) { const t = [o.no || '', o.ref || '', o.at || '', o.dr == null ? '' : String(o.dr), o.cr == null ? '' : String(o.cr), o.desc || '', o.bal == null ? '' : String(o.bal)].join('|'); return crypto.createHash('md5').update(t, 'utf8').digest('hex'); }

// aoa (مصفوفة صفوف) ⇒ { acct, iban, name, branch, cif, cur, open, close, avail, from, to, rows:[{no, ref, at, vd, desc, doc, code, ev, br, brn, dr, cr, bal, k}], sdr, scr, sumOk, lastOk, warn, desc_order }
export function parseStmtAoa(aoa, XLSX) {
  const P = { rows: [], warn: [], hdr: {} }; let hi = -1, map = null;
  for (let i = 0; i < Math.min(aoa.length, 60); i++) {
    const row = aoa[i] || [], m = {}; let n = 0;
    row.forEach((c, j) => { if (typeof c !== 'string' || !c.trim()) return; const k = stmtNorm(c); for (let t = 0; t < STMT_COLS.length; t++) { if (STMT_COLS[t][1].test(k)) { if (m[STMT_COLS[t][0]] == null) { m[STMT_COLS[t][0]] = j; n++; } break; } } });
    if (n >= 5 && m.desc != null && (m.at != null || m.vd != null)) { hi = i; map = m; break; }
  }
  if (hi < 0) throw new Error('ما لقيتش صف عناوين الأعمدة (البيان / تاريخ المعاملة / مدين / دائن …) — الملف لازم يكون كشف حساب Excel بالعربي من بوابة بنك مصر');
  for (let r0 = 0; r0 < hi; r0++) { const hr = aoa[r0] || []; for (let c0 = 0; c0 < hr.length; c0++) { const lab = typeof hr[c0] === 'string' ? stmtNorm(hr[c0]) : ''; if (!lab) continue;
    for (let h = 0; h < STMT_HDR.length; h++) { if (STMT_HDR[h][1].test(lab) && P.hdr[STMT_HDR[h][0]] == null) { let val = ''; for (let c1 = c0 + 1; c1 <= c0 + 3 && c1 < hr.length; c1++) { if (hr[c1] !== '' && hr[c1] != null) { val = hr[c1]; break; } } P.hdr[STMT_HDR[h][0]] = val; break; } } } }
  const H = P.hdr;
  P.acct = String(H.acct == null ? '' : H.acct).replace(/\D/g, ''); P.iban = String(H.iban || '').replace(/\s/g, ''); P.name = String(H.name || '').trim(); P.branch = String(H.branch == null ? '' : H.branch).trim(); P.cif = String(H.cif == null ? '' : H.cif).trim();
  P.cur = String(H.cur || '').replace(/[^A-Za-z]/g, '').toUpperCase().slice(0, 3); P.open = stmtNum(H.open); P.close = stmtNum(H.close); P.avail = stmtNum(H.avail); P.from = stmtDate(H.from, XLSX).slice(0, 10); P.to = stmtDate(H.to, XLSX).slice(0, 10);
  const g = (row, k) => (map[k] == null ? '' : row[map[k]]); let sdr = 0, scr = 0; const seen = {};
  for (let i2 = hi + 1; i2 < aoa.length; i2++) {
    const rw = aoa[i2] || [], at = stmtDate(g(rw, 'at'), XLSX), vd = stmtDate(g(rw, 'vd'), XLSX).slice(0, 10), desc = String(g(rw, 'desc') == null ? '' : g(rw, 'desc')).replace(/\s+/g, ' ').trim(), dr = stmtNum(g(rw, 'dr')), cr = stmtNum(g(rw, 'cr'));
    if (!at && !desc && dr == null && cr == null) continue;
    if (!at) { P.warn.push('صف ' + (i2 + 1) + ' من غير تاريخ — اتخطّى'); continue; }
    const o = { no: String(g(rw, 'no') == null ? '' : g(rw, 'no')).trim(), ref: String(g(rw, 'ref') == null ? '' : g(rw, 'ref')).trim(), at: at.slice(0, 40), vd, desc: desc.slice(0, 400), doc: String(g(rw, 'doc') == null ? '' : g(rw, 'doc')).trim(), code: String(g(rw, 'code') || '').trim().toUpperCase(), ev: String(g(rw, 'ev') || '').trim().toUpperCase(), br: String(g(rw, 'br') == null ? '' : g(rw, 'br')).trim(), brn: String(g(rw, 'brn') || '').trim(), dr, cr, bal: stmtNum(g(rw, 'bal')) };
    o.k = stmtKey(o); if (seen[o.k]) P.warn.push('صف ' + (i2 + 1) + ' مكرر جوه الملف نفسه'); seen[o.k] = 1;
    sdr += dr || 0; scr += cr || 0; P.rows.push(o);
  }
  P.sdr = Math.round(sdr * 100) / 100; P.scr = Math.round(scr * 100) / 100;
  if (P.rows.length > 1 && P.rows[0].at > P.rows[P.rows.length - 1].at) { P.rows.reverse(); P.desc_order = true; }   // الأقدم الأول (الرصيد الجاري)
  if (P.open != null && P.close != null) P.sumOk = Math.abs(P.open + P.scr - P.sdr - P.close) < 0.01;
  if (P.close != null && P.rows.length) { const lb = P.rows[P.rows.length - 1].bal; P.lastOk = lb == null ? null : Math.abs(lb - P.close) < 0.01; }
  if (!P.acct) P.warn.push('رقم الحساب مش موجود في رأس الملف');
  return P;
}

// ملف (Buffer) ⇒ نفس نتيجة parseStmtAoa — نفس خيارات الواجهة (type:'array', cellDates:false, raw:true · ورقة «Statement» أو الأولى · header:1, raw:true, defval:'')
export function parseStmtBuffer(buf, opt) {
  const XLSX = loadXlsx(opt);
  const wb = XLSX.read(new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength), { type: 'array', cellDates: false, raw: true });
  const nm = wb.SheetNames.indexOf('Statement') >= 0 ? 'Statement' : wb.SheetNames[0], ws = wb.Sheets[nm];
  const aoa = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '' });
  return parseStmtAoa(aoa, XLSX);
}
// (V4.905) تشخيص لما الملف ما يتقريش: عناوين صف شبه صف الأعمدة بس (≥2 كلمة من مفردات الكشف) — من غير أي قيمة (خلايا فيها أرقام بتتشال)
export function stmtHeadHint(buf, opt) {
  try {
    const XLSX = loadXlsx(opt); const wb = XLSX.read(new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength), { type: 'array', cellDates: false, raw: true });
    const ws = wb.Sheets[wb.SheetNames.indexOf('Statement') >= 0 ? 'Statement' : wb.SheetNames[0]], aoa = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '' });
    const VOC = /تاريخ|مدين|دائن|رصيد|بيان|وصف|مرجع|date|debit|credit|balance|desc|narrat|amount|refer|detail/i;
    for (let i = 0; i < Math.min(aoa.length, 60); i++) {
      const cells = (aoa[i] || []).filter((c) => typeof c === 'string' && c.trim());
      if (cells.filter((c) => VOC.test(c)).length >= 2) return 'r' + i + ':' + cells.filter((c) => c.length <= 30 && !/\d{2,}|@/.test(c)).map((c) => c.replace(/\s+/g, ' ').trim()).slice(0, 14).join(',').slice(0, 220);
    }
    return 'nohdr:' + wb.SheetNames.length + 's/' + aoa.length + 'r';
  } catch (e) { return 'read-err'; }
}
export function parseStmtFile(p, opt) { return parseStmtBuffer(fs.readFileSync(p), opt); }

// الصفوف بالشكل اللي bm_stmt_import/bm_stmt_store بياخدوه (من غير k)
export function stmtRowsForDb(P) { return P.rows.map((r) => ({ no: r.no, ref: r.ref, at: r.at, vd: r.vd, desc: r.desc, doc: r.doc, code: r.code, ev: r.ev, br: r.br, brn: r.brn, dr: r.dr, cr: r.cr, bal: r.bal })); }
