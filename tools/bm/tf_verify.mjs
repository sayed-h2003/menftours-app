// (bnk956) بعد الطلب النهائي للتحويل: البنك رفض أو ما ردّش ⇒ نقرا قوايمه (GET بس) ونشوف التحويل اتسجّل ولا لأ.
// السبب: كروم بيعيد الـPOST لوحده لو الوصلة اتقطعت قبل الرد ⇒ الأول ينجح والتاني يترد عليه «رمز مرفوض» (الرمز بيستخدم مرة) ⇒ كان بيتسجّل «فشل» وهو اتقدّم.
// ⚠️ «خلال آخر دقايق» مش ممكنة بالتاريخ: transferDate للمقدَّم للتصريح = نص الليل بتوقيت القاهرة (من غير ساعة — اتأكد من bm_transfers) ⇒
//    بنقرا نفس القوايم قبل ما الرمز يوصل (الصورة الأولى) والتحويل «بتاعنا» = رقم ما كانش موجود فيها. كده تحويل قديم مطابق (زر التكرار) عمره ما يتحسب الجديد.
// النتيجة: found (واحد بس مطابق وجديد) · absent (كل القوايم اتقرت كاملة ومفيش) · double (أكتر من واحد) · unsure (أي حاجة تانية ⇒ غير مؤكد).
// دوال صافية من غير أي قيم في المخرجات غير المرجع نفسه.
export function vfSources(kind, mode, cif) {
  if (kind === 'ibm') return ['SUBMITTED_FOR_APPROVAL', 'HISTORY'].map((s) => ({ s: s === 'HISTORY' ? 'in-hist' : 'in-sub', sub: s !== 'HISTORY', ep: 'inside-transfer/transfers/history/inside/' + cif + '/status/' + s + '?transferType=IBM' }));
  const out = ['SUBMITTED_FOR_APPROVAL', 'HISTORY'].map((s) => ({ s: s === 'HISTORY' ? 'out-hist' : 'out-sub', sub: s !== 'HISTORY', ep: 'outside-transfer/transfers/history/outside/' + cif + '/status/' + s }));
  if (mode === 'instant') out.push({ s: 'ipn-sub', sub: true, ep: 'outside-transfer/ipn/' + cif + '/BANK/submitted-for-approval' }, { s: 'ipn-hist', sub: false, ep: 'outside-transfer/ipn/' + cif + '/BANK/payments-history' });
  return out;
}
const str = (v) => (v == null || typeof v === 'object' ? '' : String(v).trim());
const acc = (v) => str(v).replace(/[\s-]+/g, '').toUpperCase();
function firstArr(j, d = 0) {
  if (Array.isArray(j)) return j; if (!j || typeof j !== 'object' || d > 3) return null;
  for (const v of Object.values(j)) if (Array.isArray(v)) return v;
  for (const v of Object.values(j)) { const r = firstArr(v, d + 1); if (r) return r; }
  return null;
}
// القايمة مقسومة على صفحات وفيه صفحات تانية؟ (أسماء الحقول مش مؤكدة ⇒ أي totalPages>1 أو total…>العدد)
function partial(j, n, d = 0) {
  if (!j || typeof j !== 'object' || Array.isArray(j) || d > 3) return false;
  for (const [k, v] of Object.entries(j)) {
    if (/^total_?pages$/i.test(k) && Number(v) > 1) return true;
    if (/^total_?(elements|records|count|items|rows|size)?$/i.test(k) && Number(v) > n) return true;
    if (/^(has_?next|has_?more)$/i.test(k) && v === true) return true;
    if (v && typeof v === 'object' && partial(v, n, d + 1)) return true;
  }
  return false;
}
// رد قايمة ⇒ {ok, part, rows[{id, amt, to, from, st, type}]} · ok = 2xx + مصفوفة + كل صف ليه رقم ومبلغ مقروء
export function vfRead(r) {
  const a = r && r.st >= 200 && r.st < 300 ? firstArr(r.j) : null; if (!a) return { ok: false, http: r ? r.st : 0, rows: [] };
  const rows = a.map((x) => { x = x && typeof x === 'object' ? x : {}; const p = x.paymentDetails && typeof x.paymentDetails === 'object' ? x.paymentDetails : {}; return { id: str(x.transferId != null ? x.transferId : x.id != null ? x.id : x.paymentId), amt: str(x.amount) === '' ? NaN : Number(str(x.amount).replace(/,/g, '')),
    to: acc(x.toAccount != null ? x.toAccount : x.accountNumber != null ? x.accountNumber : p.accountNumber), from: acc(x.fromAccount != null ? x.fromAccount : x.account), st: str(x.status).toUpperCase(), type: str(x.transferType).toUpperCase() }; });
  return { ok: rows.every((x) => x.id && Number.isFinite(x.amt)), part: partial(r.j, rows.length), http: r.st, rows };
}
const same = (a, b) => (!a || !b || /[*X•]{2,}/.test(a) ? null : a === b || (Math.min(a.length, b.length) >= 10 && (a.endsWith(b) || b.endsWith(a))));   // null = مش مقروء (فاضي/مقنّع)
const typeOk = (x, kind, mode) => (kind === 'ibm' ? /^IBM/ : mode === 'instant' ? /^IPN/ : /^(ACH|OBM)/).test(x.id.toUpperCase()) || x.type === (kind === 'ibm' ? 'IBM' : mode === 'instant' ? 'IPN' : 'ACH');
// base/now = [{s, sub, ...vfRead}] بنفس ترتيب المصادر. base = null لو ما اتقرتش قبل الإرسال
export function vfDecide(tx, mode, base, now) {
  const B = (s) => (base || []).find((x) => x.s === s && x.ok), allB = !!base && base.length === now.length && base.every((x) => x.ok);
  const old = new Set((base || []).flatMap((x) => x.rows.map((r) => r.id))), hits = new Map(); let fuzzy = 0;
  // نفس الرقم ممكن يظهر في قايمتين بحقول ناقصة في واحدة ⇒ ندمج الأول
  const M = new Map(); for (const src of now) for (const r of src.rows) { if (!r.id || old.has(r.id)) continue; const m = M.get(r.id) || { ...r, known: false }; for (const k of ['to', 'from', 'st', 'type']) if (!m[k]) m[k] = r[k]; if (!Number.isFinite(m.amt)) m.amt = r.amt;
    if (allB || (src.sub && B(src.s))) m.known = true; M.set(r.id, m); }   // «جديد فعلاً» = القايمة دي (أو كلهم) اتقرت قبل الإرسال وما كانش فيها
  for (const m of M.values()) {
    if (Number.isFinite(m.amt) && Math.abs(m.amt - Number(tx.amount)) > 0.004) continue;
    const t = same(m.to, acc(tx.benef && tx.benef.acct)), f = same(m.from, acc(tx.from)); if (t === false || f === false) continue;
    if (t && f && m.known && Number.isFinite(m.amt) && !/REJECT|FAIL|CANCEL|DECLIN|EXPIRE/.test(m.st)) hits.set(m.id, m); else fuzzy++;
  }
  if (hits.size > 1) return { v: 'double', n: hits.size };
  if (hits.size === 1 && !fuzzy) return { v: 'found', ref: [...hits.keys()][0] };
  if (hits.size || fuzzy) return { v: 'unsure', why: 'match' };
  if (!now.length || !now.every((x) => x.ok)) return { v: 'unsure', why: 'list' };
  if (now.some((x) => x.part)) return { v: 'unsure', why: 'pages' };
  if (!now.some((x) => x.rows.some((r) => typeOk(r, tx.kind, mode)))) return { v: 'unsure', why: 'no-type' };   // القوايم دي ما فيهاش ولا تحويل من النوع ده ⇒ «مش موجود» مش دليل
  return { v: 'absent' };
}
