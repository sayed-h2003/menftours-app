// (V4.508) محرك بوت الحجوزات — أوامر القراءة المالية من Postgres (120). نقلٌ حرفي لصياغة رسائل HB_Code.gs (tgSendBalanceCard_ / tgRenderBalances_ /
// tgSendStatementText_ / tgCmdBalance_) كي لا يلحظ المستخدم فرقاً سوى السرعة. وحدة صرفة: handle(update, call) ⇒ null (ليست لنا ⇒ Apps Script) أو
// { send:[{chat_id,text,reply_markup}], cb:{id,text,alert}|null, sess:{flow,data}|null|'clear' }. call(op, p) = hbx_tg_data.
const LIMIT = 3900, PAGE = 7;
export const esc = (s) => String(s === null || s === undefined ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const digits = (s) => String(s || '').replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)));
const money = (n) => Math.round(parseFloat(n) || 0).toLocaleString('en-US');
const trim = (s, max) => { s = String(s === null || s === undefined ? '' : s).trim(); max = max || 40; return s.length > max ? (s.slice(0, max - 1) + '…') : s; };
const disp = (iso) => { const p = String(iso || '').split('-'); return p.length === 3 ? (p[2] + '/' + p[1] + '/' + p[0]) : String(iso || ''); };
const btn = (text, data) => ({ text, callback_data: data });
const kb = (rows) => ({ inline_keyboard: rows });
export function norm(s) {
  if (s === null || s === undefined) return '';
  return String(s).replace(/[​-‏؜﻿]/g, '').replace(/[ً-ٰٟ]/g, '').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي').replace(/ة/g, 'ه').replace(/\s+/g, ' ').trim();
}
export function nameScore(query, cand) {
  const q = norm(query).toLowerCase(), c = norm(cand).toLowerCase();
  if (!q || !c) return 0;
  if (q === c) return 100;
  if (c.indexOf(q) === 0 || q.indexOf(c) === 0) return 90;
  if (c.indexOf(q) !== -1 || q.indexOf(c) !== -1) return 75;
  const qw = q.split(' ').filter((w) => w.length >= 3), cw = c.split(' ').filter((w) => w.length >= 3);
  if (!qw.length || !cw.length) return 0;
  let hit = 0;
  qw.forEach((w) => { if (cw.some((x) => x.indexOf(w) !== -1 || w.indexOf(x) !== -1)) hit++; });
  return hit ? 40 + Math.round(60 * hit / Math.max(qw.length, 1)) : 0;
}
function riyadhIso(off) { const d = new Date(Date.now() + 3 * 3600000 + (off || 0) * 86400000); return d.toISOString().slice(0, 10); }
export function parseArDate(s) {
  s = digits(String(s || '').trim());
  if (!s || /^(تخطي|skip|-|—)$/i.test(s)) return '';
  if (/^(اليوم|النهارده|النهاردة|today)$/i.test(s)) return riyadhIso(0);
  if (/^(غدا|غدًا|غداً|الغد|بكرة|بكره|tomorrow)$/i.test(s)) return riyadhIso(1);
  if (/^(امس|أمس|البارحة|yesterday)$/i.test(s)) return riyadhIso(-1);
  const m = s.match(/^(\d{1,2})[\/\-.](\d{1,2})(?:[\/\-.](\d{2,4}))?$/);
  if (!m) return '';
  const y = m[3] ? (m[3].length === 2 ? ('20' + m[3]) : m[3]) : riyadhIso(0).slice(0, 4);
  return y + '-' + String(m[2]).padStart(2, '0') + '-' + String(m[1]).padStart(2, '0');
}
// الأوامر التي يملكها المحرك فقط (البقية ⇒ null)
export function parseDirect(text) {
  const t = digits(String(text || '').trim()).replace(/\s+/g, ' ');
  let m;
  if (/^(?:بحث عام|بحث|search)\s*[:：]?\s+/i.test(t) || /^كشف ?وصول\s*[:：]?\s+/i.test(t) || /^كشف ?حساب\s*[:：]?\s+/i.test(t) || /^ت[أا]كيد ?حجز\s*[:：]?\s+/i.test(t)) return null;
  if (/^[اأإ]رصد[ةه]\s*[:：]?\s*من\s*[:：]?\s*(.+?)\s*(?:الى|إلى)/i.test(t) || /^[اأإ]رصد[ةه]\s*[:：]?\s*دخول\s*[:：]?\s+/i.test(t)) return null;
  if (/^[اأإ]رصد[ةه]\s*[:：]?\s*الكل$/i.test(t)) return { kind: 'balAll' };
  if (/^[اأإ]رصد[ةه]\s*[:：]?\s*(اليوم|النهارده|النهاردة|غدا|غدًا|غداً|الغد|بكرة|بكره)$/i.test(t)) return null;   // أرصدة أصحاب الدخول (حوار نطاق) — Apps Script
  m = t.match(/^[اأإ]رصد[ةه]\s*[:：]?\s*(عملاء|العملاء|موردين|الموردين|موردون|الموردون)\s*[:：]?\s*(.*)$/i);
  if (m) return { kind: 'balAsOf', scope: /مورد/.test(m[1]) ? 'suppliers' : 'clients', asOfRaw: (m[2] || '').trim(), asOfIso: parseArDate(m[2]) };
  m = t.match(/^[اأإ]رصد[ةه]\s*[:：]?\s*(.*)$/i);
  if (m) return { kind: 'balAsOf', scope: 'both', asOfRaw: (m[1] || '').trim(), asOfIso: parseArDate(m[1]) };
  m = t.match(/^رصيد\s*[:：]?\s+([\s\S]+)$/i);
  if (m) {
    const parts = m[1].trim().split(' '); let asOfIso = '';
    if (parts.length > 1) { const iso = parseArDate(parts[parts.length - 1]); if (iso) { asOfIso = iso; parts.pop(); } }
    return { kind: 'balance', query: parts.join(' ').trim(), asOfIso };
  }
  return null;
}
export function balState(num, role) {
  const n = Math.round(parseFloat(num) || 0);
  if (n === 0) return { icon: '⚪', word: 'مُسوّى — لا رصيد قائم', amount: 0 };
  if (role === 'supplier') return n < 0 ? { icon: '🔴', word: 'مستحق له', amount: Math.abs(n) } : { icon: '🟢', word: 'رصيد لنا', amount: Math.abs(n) };
  return n > 0 ? { icon: '🔴', word: 'مستحق عليه', amount: Math.abs(n) } : { icon: '🟢', word: 'رصيد له', amount: Math.abs(n) };
}
const balText = (num, role) => { const st = balState(num, role); return st.amount ? Math.round(st.amount).toLocaleString('en-US') + ' ' + st.word : st.word; };
const balLine = (name, num, role, warn) => { const st = balState(num, role); return st.icon + ' <b>' + esc(trim(name, 34)) + '</b>  <code>' + (st.amount ? money(st.amount) : '—') + '</code>  ' + esc(st.word) + (warn ? ' ⚠️' : ''); };
const accountsWord = (n) => { n = parseInt(n, 10) || 0; return n === 1 ? 'حساب واحد' : n === 2 ? 'حسابان' : n <= 10 ? n + ' حسابات' : n + ' حسابًا'; };
function blockBuilder(reserved) {
  return {
    left: LIMIT - (reserved || 0) - 60, skipped: 0, blocks: [], rows: null,
    open(h) { this.flush(); const cost = h.length + 4; if (this.left - cost < 0) { this.rows = null; return false; } this.left -= cost; this.rows = [h]; return true; },
    add(lines) { if (!this.rows) { this.skipped++; return false; } const cost = lines.join('\n').length + 1; if (this.left - cost < 0) { this.skipped++; return false; } this.left -= cost; lines.forEach((l) => this.rows.push(l)); return true; },
    note(lines) { if (!this.rows) return; const cost = lines.join('\n').length + 1; if (this.left - cost < 0) return; this.left -= cost; lines.forEach((l) => this.rows.push(l)); },
    flush() { if (this.rows && this.rows.length > 1) this.blocks.push(this.rows.join('\n')); this.rows = null; },
    render(unit) { this.flush(); return this.blocks.join('\n\n') + (this.skipped ? ('\n… <i>و' + this.skipped + ' ' + (unit || 'بندًا') + ' آخر — افتح البرنامج للقائمة كاملة</i>') : ''); },
  };
}

async function card(call, chat, u, name, asOfIso, roleHint) {
  const c = await call('card', { name, asof: asOfIso || '' });
  if (asOfIso && !c.moves) return { send: [{ chat_id: chat, text: '❌ لا توجد حركات لحساب "' + esc(name) + '" حتى ذلك التاريخ.' }], sess: { flow: 'balctx', data: { client: name } } };
  if (!c.moves) return { send: [{ chat_id: chat, text: '❌ لا توجد حركات لحساب "' + esc(name) + '".' }], sess: { flow: 'balctx', data: { client: name } } };
  name = c.name || name;
  const role = roleHint || c.role, st = balState(c.bal, role);
  let label;
  if (!asOfIso) label = '🕒 الرصيد التراكمي حتى الآن (' + esc(c.now) + ')';
  else if (asOfIso > c.todayIso) label = '🔮 <b>رصيد متوقَّع</b> بتاريخ ' + esc(disp(asOfIso)) + '\n<i>(يشمل حجوزات تبدأ بعد اليوم — ليس الرصيد القائم الآن)</i>';
  else if (asOfIso === c.todayIso) label = '🕒 الرصيد التراكمي حتى اليوم (' + esc(disp(asOfIso)) + ')';
  else label = '🕒 الرصيد التراكمي حتى ' + esc(disp(asOfIso));
  const lines = ['💳 <b>كشف رصيد — ' + esc(name) + '</b>', '━━━━━━━━━━━━━━', st.icon + ' <b>' + esc(balText(c.bal, role)) + '</b>', '📌 ' + (role === 'supplier' ? '🤝 مورد' : '👤 عميل') + ' — ' + st.word, label];
  if (c.miss) lines.push('', '⚠️ <b>' + c.miss + '</b> حجزًا بلا سعر بيع مسجَّل — لا يظهر أثرها في الرصيد أعلاه.');
  const rows = [];
  if (c.miss && u.prices) rows.push([btn('💵 عرض واستكمال الأسعار الناقصة (' + c.miss + ')', 'bl:miss:1')]);
  rows.push([btn('📄 عرض كشف الحساب هنا', 'bl:show:0:' + (asOfIso || ''))]);
  rows.push([btn('📥 تصدير كشف الحساب (PDF/صورة)', 'bl:stmt:1')]);
  return { send: [{ chat_id: chat, text: lines.join('\n'), reply_markup: kb(rows) }], sess: { flow: 'balctx', data: { client: name } } };
}

async function balances(call, chat, dayIso, scope, showZeros, offerZeros, only) {
  const res = await call('balances', { asof: dayIso || '' });
  const iso = dayIso || res.todayIso;
  const head = only ? ('💰 <b>أرصدة أصحاب الدخول يوم ' + esc(res.cutoffDisp || dayIso) + '</b>') : (iso > res.todayIso) ? ('🔮 <b>أرصدة متوقَّعة بتاريخ ' + esc(res.cutoffDisp || iso) + '</b>\n<i>(تشمل حجوزات لم تبدأ بعد)</i>') : ('📆 <b>الأرصدة التراكمية حتى ' + esc(res.cutoffDisp || 'آخر حركة') + '</b>');
  const pick = (list, allowed) => (list || []).filter((r) => (!allowed || allowed.some((n) => norm(n) === norm(r.name))) && (Math.round(parseFloat(r.bal) || 0) !== 0 || !!only || showZeros));   // = tgRenderBalances_ (وضع «يوم»: أصحاب الدخول فقط، بأصفارهم)
  const idx = []; let any = false;
  const tail = '\n<i>⚠️ = لديه حجوزات بلا سعر مسجَّل</i>';
  const b = blockBuilder(head.length + tail.length + 40);
  const addSec = (title, rows, role) => {
    if (!rows.length) return; any = true;
    b.open(title + '  ·  ' + accountsWord(rows.length));
    rows.slice(0, 40).forEach((r) => { if (!b.add([balLine(r.name, r.bal, role, r.warn)])) return; if (idx.length < 16) idx.push({ name: r.name, role }); });
    if (rows.length > 40) b.note(['… و' + (rows.length - 40) + ' طرفًا آخر']);
  };
  if (scope !== 'suppliers') addSec('👤 <b>العملاء</b>', pick(res.clients, only && only.clients), 'client');
  if (scope !== 'clients') addSec('🤝 <b>الموردون</b>', pick(res.suppliers, only && only.suppliers), 'supplier');
  if (!any) return { send: [{ chat_id: chat, text: head + '\n\n✅ لا توجد أرصدة لعرضها.' }], sess: null };
  const btns = [];
  if (offerZeros) btns.push([btn(showZeros ? '🙈 إخفاء الأرصدة الصفرية' : '👁 إظهار الأرصدة الصفرية أيضًا', 'ba2:' + (showZeros ? 'hide' : 'zeros') + ':1')]);
  for (let i = 0; i < idx.length; i += 2) { const row = [btn('📄 ' + trim(idx[i].name, 22), 'bn:st:' + i)]; if (idx[i + 1]) row.push(btn('📄 ' + trim(idx[i + 1].name, 22), 'bn:st:' + (i + 1))); btns.push(row); }
  return { send: [{ chat_id: chat, text: head + '\n' + b.render('حسابًا') + tail + (btns.length ? '\n📄 اضغط أي اسم لعرض كشف حسابه:' : ''), reply_markup: btns.length ? kb(btns) : undefined }],
    sess: { flow: 'balnames', data: { names: idx, asOf: dayIso || '', asOfDisp: res.cutoffDisp || '' } } };
}

async function stmtText(call, chat, client, offset, asOfIso) {
  const st = await call('stmt', { name: client });
  const all = (st && st.rows) || [];
  if (!all.length) return { send: [{ chat_id: chat, text: '❌ لا توجد حركات مسجَّلة لحساب "' + esc(client) + '".' }], sess: null };
  const role = st.supplierOnly ? 'supplier' : 'client', anchor = asOfIso || st.todayIso;
  const rows = all.filter((r) => (r.iso || '') <= anchor), hidden = all.length - rows.length, total = rows.length;
  if (!total) return { send: [{ chat_id: chat, text: '❌ لا توجد حركات لحساب "' + esc(client) + '" حتى ' + esc(anchor) + '.' }], sess: null };
  offset = Math.max(0, parseInt(offset, 10) || 0);
  if (offset >= total) offset = Math.max(0, total - PAGE);
  const end = total - offset, start = Math.max(0, end - PAGE), page = rows.slice(start, end);
  const last = rows[total - 1], lastSt = balState(last.bal, role);
  const balTxt = lastSt.amount ? money(lastSt.amount) + ' ' + (last.bal > 0 ? 'مدين' : 'دائن') : '0';
  const head = '📄 <b>كشف حساب — ' + esc(trim(client, 38)) + '</b>' + (st.code ? ('  ·  🆔 <code>' + esc(st.code) + '</code>') : '') +
    '\n📑 الحركات <b>' + (start + 1) + '</b>–<b>' + end + '</b> من <b>' + total + '</b>  ·  🕒 حتى ' + esc(asOfIso ? disp(asOfIso) : (st.today || '')) +
    (hidden ? ('\n<i>+' + hidden + ' حجزًا بتاريخ لاحق غير معروض هنا</i>') : '') + '\n';
  const tail = '\n\n📊 <b>الرصيد ' + (asOfIso ? ('بتاريخ ' + esc(disp(asOfIso))) : 'اليوم') + ': ' + esc(balTxt) + '</b>';
  const lines = page.map((r) => {
    const bits = ['📅 <b>' + esc(r.disp || '') + '</b>' + (r.qaid ? (' 🧾' + esc(trim(r.qaid, 12))) : '')];
    bits.push('📝 ' + esc(trim(r.note || '', 55)));
    if (r.excluded) bits.push('⚠️ مستبعد (بلا سعر)');
    else {
      if (r.debit) bits.push('🔺<code>' + money(r.debit) + '</code>مدين');
      if (r.credit) bits.push('🔻<code>' + money(r.credit) + '</code>دائن');
      const bst = balState(r.bal, r.role || role);
      bits.push(bst.icon + '<code>' + (bst.amount ? money(bst.amount) : '—') + '</code>' + esc(bst.word));
    }
    return bits.join('  ');
  });
  const rowsKb = [], nav = [];
  if (start > 0) nav.push(btn('⬅️ حركات أقدم', 'bl:show:' + (offset + PAGE) + ':' + (asOfIso || '')));
  if (offset > 0) nav.push(btn('حركات أحدث ➡️', 'bl:show:' + Math.max(0, offset - PAGE) + ':' + (asOfIso || '')));
  if (nav.length) rowsKb.push(nav);
  rowsKb.push([btn('📥 تصدير كشف الحساب (PDF/صورة)', 'bl:stmt:1')]);
  return { send: [{ chat_id: chat, text: head + lines.join('\n') + tail, reply_markup: kb(rowsKb) }], sess: { flow: 'balctx', data: { client } } };
}

const LV = { '': 0, none: 0, view: 1, add: 2, edit: 3, delete: 4, 'true': 4 };
// = tgRequire_: صلاحية البوت + مستوى الشاشة بالبرنامج (المدير يتجاوز المستوى)
function can(u, perm) {
  if (!u || !u.ok || !u.perms || String(u.perms[perm]) !== 'true') return false;
  const scr = perm === 'statement' ? 'statement' : 'bookings';
  if (!u.admin && (LV[(u.lv || {})[scr]] || 0) < 1) return false;
  return perm === 'statement' ? !u.restricted : true;
}
const who = (from) => { const n = (((from && from.first_name) || '') + ' ' + ((from && from.last_name) || '')).trim(); return n || ((from && from.username) || 'مستخدم'); };
const nightsWord = (n) => { n = parseInt(n, 10); if (!n || n < 1) return ''; return n === 1 ? 'ليلة واحدة' : n === 2 ? 'ليلتان' : n <= 10 ? n + ' ليالي' : n + ' ليلة'; };
const roomsWord = (n) => { n = parseInt(n, 10) || 0; return n === 1 ? 'غرفة واحدة' : n === 2 ? 'غرفتان' : n <= 10 ? n + ' غرف' : n + ' غرفة'; };
const bookingsWord = (n) => { n = parseInt(n, 10) || 0; return n === 1 ? 'حجز واحد' : n === 2 ? 'حجزان' : n <= 10 ? n + ' حجوزات' : n + ' حجزًا'; };
const cityIcon = (c) => { c = String(c || ''); return c.indexOf('مكة') >= 0 ? '🕋' : c.indexOf('مدين') >= 0 ? '🕌' : '📍'; };
// (V4.751) التصميم الجديد للرسائل — الكتلة التالية منسوخة حرفياً من HB_Code.gs؛ أسماء دوال Apps Script المساعدة هنا أسماء بديلة لنفس الدوال.
// مفتاح الرجوع للشكل القديم: TG_V751_OFF = 1 في gas_props (index.ts ⇒ tgDesign كل طلب).
let V751 = true;
export function tgDesign(on) { V751 = on !== false; }
const tgEsc_ = esc, tgCityIcon_ = cityIcon, tgRooms_ = roomsWord, tgNights_ = nightsWord, tgBookings_ = bookingsWord;
// ==== TGF751 BEGIN — (V4.751) تصميم رسائل تليجرام الجديد لبوت الحجوزات: نفس النص حرفياً في HB_Code.gs و supabase/functions/tg/bot.mjs
//   (tools/tg751_test.mjs بيتأكد إن النسختين متطابقتين). أ «بطاقة مرتبة» لكل تنبيه فردي، ج «ملخص بالاقتباس» لملخص الدخول والحجوزات الناقصة.
//   ترتيب الحقول ثابت: رقم الحجز (في العنوان) ← العميل ← الفندق والمدينة ← الغرف ← الليالي ← الدخول/الخروج ← المورد ← رقم حجز الفندق.
//   الاعتماد على: tgEsc_ · tgCityIcon_ · tgRooms_ · tgNights_ · tgBookings_ فقط. الرجوع للشكل القديم: TG_V751_OFF = 1 (gas_props).
var TGF_LIMIT_ = 3900;
var TGF_T_ = { booking_new: ['🆕', 'حجز جديد'], booking_edit: ['✏️', 'تعديل حجز'], req_edit: ['📨', 'طلب تعديل من العميل'], req_new: ['📨', 'طلب حجز جديد من العميل'],
  req_cancel: ['🚫', 'طلب إلغاء من العميل'], req_msg: ['💬', 'رسالة من العميل'], req_bulk: ['📦', 'رفع مجمَّع من العميل'], payment: ['💰', 'تسجيل دفعة'],
  balance_soon: ['📊', 'تغيّر رصيد عميل قريب الدخول'], confirmation: ['📄', 'إصدار تأكيد حجز'] };
function tgfS_(v) { return (v === null || v === undefined) ? '' : String(v).trim(); }
function tgfCut_(v, max) { var s = tgfS_(v); return s.length > max ? (s.slice(0, max - 1) + '…') : s; }
function tgfHead_(icon, title, ref) { return icon + ' <b>' + title + (tgfS_(ref) ? (' · ' + tgEsc_(tgfCut_(ref, 40))) : '') + '</b>'; }
function tgfFoot_(parts) { var a = (parts || []).map(function (x) { return tgfCut_(x, 120); }).filter(Boolean); return a.length ? ('<i>' + tgEsc_(a.join(' · ')) + '</i>') : ''; }
function tgfMoney_(v) {
  var n = parseFloat(tgfS_(v).replace(/,/g, ''));
  if (isNaN(n) || !/^-?[\d,]+(\.\d+)?$/.test(tgfS_(v))) return tgEsc_(v);
  var r = Math.round(n * 100) / 100, p = String(Math.abs(r)).split('.');
  return (r < 0 ? '-' : '') + p[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (p[1] ? '.' + p[1] : '');
}
function tgfDay_(s) { var m = tgfS_(s).match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/); return m ? Date.UTC(+m[3], +m[2] - 1, +m[1]) : null; }
function tgfNightsOf_(ci, co) { var a = tgfDay_(ci), b = tgfDay_(co); if (a === null || b === null || b <= a) return 0; return Math.round((b - a) / 86400000); }
// «20 غرفة (10 دبل · 6 ثلاثي · 4 رباعي)» من نص التفصيل و/أو العدد
function tgfRoomsTxt_(rooms, roomsN) {
  var s = tgfS_(rooms), n = parseInt(roomsN, 10) || 0;
  if (s === '—' || s === '-') s = '';
  if (!n && s && !/غرف/.test(s)) (s.match(/\d+/g) || []).forEach(function (x) { n += parseInt(x, 10) || 0; });
  if (!s) return n ? tgRooms_(n) : '';
  if (/^\d+$/.test(s)) return tgRooms_(parseInt(s, 10));
  if (!n || /^\d+\s*(غرفة|غرف|غرفتان)$/.test(s)) return tgEsc_(s);
  return tgRooms_(n) + ' <i>(' + tgEsc_(s) + ')</i>';
}
function tgfHotel_(hotel, city) { var h = tgfCut_(hotel, 120), c = tgfS_(city); return (h ? tgEsc_(h) : '⚠️ بدون فندق') + (c ? (' — ' + tgEsc_(c)) : ''); }
// بطاقة الحجز (أ): needHotel = الحجز لازم يكون له فندق ⇒ غيابه يظهر «⚠️ بدون فندق»
function tgfCard_(o, needHotel) {
  var L = [], n;
  if (tgfS_(o.client)) L.push('👤 <b>العميل:</b> ' + tgEsc_(tgfCut_(o.client, 120)));
  if (tgfS_(o.hotel) || needHotel) L.push('🏨 <b>الفندق:</b> ' + tgfHotel_(o.hotel, o.city));
  else if (tgfS_(o.city)) L.push('📍 <b>المدينة:</b> ' + tgEsc_(o.city));
  var rm = tgfRoomsTxt_(o.rooms, o.roomsN); if (rm) L.push('🛏 <b>الغرف:</b> ' + rm);
  n = parseInt(o.nights, 10) || tgfNightsOf_(o.checkIn, o.checkOut); if (n > 0) L.push('🌙 <b>الليالي:</b> ' + tgNights_(n));
  if (tgfS_(o.checkIn) || tgfS_(o.checkOut)) L.push('📅 <b>الدخول:</b> ' + tgEsc_(tgfS_(o.checkIn) || '—') + '   <b>الخروج:</b> ' + tgEsc_(tgfS_(o.checkOut) || '—'));
  if (tgfS_(o.supplier)) L.push('🤝 <b>المورد:</b> ' + tgEsc_(tgfCut_(o.supplier, 120)));
  if (tgfS_(o.hotelRef) && tgfS_(o.hotelRef) !== tgfS_(o.ref)) L.push('🔖 <b>رقم حجز الفندق:</b> <code>' + tgEsc_(tgfCut_(o.hotelRef, 40)) + '</code>');
  return L;
}
// 💰 (V4.816) أسعار الليلة لأنواع الغرف اللي فيها عدد — prices: [{t, c, s}]
function tgfPrices_(pr) {
  var a = (pr || []).filter(function (x) { return x && (Number(x.c) > 0 || Number(x.s) > 0); }), f = function (v) { return Number(v).toLocaleString('en-US', { maximumFractionDigits: 2 }); };
  if (!a.length) return [];
  return ['💰 <b>الأسعار/ليلة:</b>'].concat(a.map(function (x) { return '• ' + tgEsc_(x.t) + ': ' + [Number(x.c) > 0 ? 'تكلفة <b>' + f(x.c) + '</b>' : '', Number(x.s) > 0 ? 'بيع <b>' + f(x.s) + '</b>' : ''].filter(Boolean).join(' · '); }));
}
function tgfBal_(bs) {
  var a = (bs || []).filter(function (b) { return b && tgfS_(b.text); });
  if (!a.length) return [];
  if (a.length === 1) return ['💳 <b>الرصيد بعدها:</b> ' + tgEsc_(a[0].name) + ': ' + tgEsc_(a[0].text)];
  return ['💳 <b>الرصيد بعدها:</b>'].concat(a.map(function (b) { return '• ' + tgEsc_(b.name) + ': ' + tgEsc_(b.text); }));
}
// سطور «القديم ← الجديد» — diffs: [{label, oldVal, newVal}]
function tgfDiff_(diffs, max) {
  var d = diffs || [], L = d.slice(0, max || 10).map(function (x) {
    return '• ' + tgEsc_(tgfCut_(x.label, 60)) + ': <s>' + tgEsc_(tgfCut_(x.oldVal, 120) || '—') + '</s> ← <b>' + tgEsc_(tgfCut_(x.newVal, 120) || '—') + '</b>';
  });
  if (d.length > (max || 10)) L.push('… و' + (d.length - (max || 10)) + ' حقل آخر');
  return L;
}
// يلحق الأرصدة (تُحسب وقت الإرسال) قبل سطر التذييل المائل لو موجود
function tgfWithBal_(text, balances) {
  var bal = tgfBal_(balances); if (!bal.length) return tgfFit_(text);
  var L = String(text || '').split('\n'), last = L[L.length - 1] || '';
  if (/^<i>.*<\/i>$/.test(last) && L.length > 1) { L.splice(L.length - 1, 0, ''); L.splice.apply(L, [L.length - 2, 0].concat(bal)); return tgfFit_(L.join('\n')); }
  return tgfFit_(L.concat([''], bal).join('\n'));
}
// أمان الطول: قص عند حدود سطر + قفل أي وسم مفتوح (HTML صالح دايماً)
function tgfFit_(s, limit) {
  s = String(s || ''); limit = limit || TGF_LIMIT_;
  if (s.length <= limit) return s;
  var cut = s.slice(0, limit - 80), nl = cut.lastIndexOf('\n'); if (nl > limit / 2) cut = cut.slice(0, nl);
  cut = cut.replace(/<[^>]*$/, '').replace(/&[a-z]*$/, '');
  var st = [], re = /<(\/?)([a-z-]+)[^>]*>/g, m;
  while ((m = re.exec(cut))) { if (m[1]) st.pop(); else st.push(m[2]); }
  while (st.length) cut += '</' + st.pop() + '>';
  return cut + '\n<i>… تم اقتطاع الرسالة — التفاصيل كاملة في البرنامج</i>';
}
// تنبيه فردي بالتصميم أ — o = { when, showPrices }
function tgfAlert_(t, p, o) {
  p = p || {}; o = o || {};
  var T = TGF_T_[t] || ['🔔', 'تنبيه'], isReq = /^req_/.test(t), L;
  var amt = (o.showPrices && tgfS_(p.amount)) ? tgfMoney_(p.amount) : '';
  if (t === 'payment') {
    var sup = (p.balances && p.balances[0] && p.balances[0].role === 'supplier') || /^دفعنا/.test(tgfS_(p.note));
    L = [tgfHead_(T[0], T[1], ''), ''];
    if (tgfS_(p.client)) L.push((/←/.test(tgfS_(p.client)) ? '👥 <b>الطرفين:</b> ' : sup ? '🤝 <b>المورد:</b> ' : '👤 <b>العميل:</b> ') + tgEsc_(p.client));
    if (amt) L.push('💵 <b>المبلغ:</b> <b>' + amt + '</b>');
    if (tgfS_(p.payDate)) L.push('📅 <b>التاريخ:</b> ' + tgEsc_(p.payDate));
    if (tgfS_(p.payer)) L.push('📤 <b>الدافع:</b> ' + tgEsc_(tgfCut_(p.payer, 160)));   // (583) مين دفع ومين استلم ومصدر الدفعة
    if (tgfS_(p.recv)) L.push('📥 <b>المستلم:</b> ' + tgEsc_(tgfCut_(p.recv, 160)));
    if (tgfS_(p.src)) L.push('📌 <b>المصدر:</b> ' + tgEsc_(tgfCut_(p.src, 120)));
    if (tgfS_(p.qaid)) L.push('🧾 <b>رقم القيد:</b> <code>' + tgEsc_(tgfCut_(p.qaid, 40)) + '</code>');
    if (tgfS_(p.note)) L.push('📝 <b>البيان:</b> ' + tgEsc_(tgfCut_(p.note, 400)));
  } else if (t === 'balance_soon') {
    L = [tgfHead_(T[0], T[1], ''), ''];
    if (tgfS_(p.client)) L.push('👤 <b>العميل:</b> ' + tgEsc_(p.client));
    if (tgfS_(p.note) || amt) L.push('💵 <b>الحركة:</b> ' + tgEsc_(tgfCut_(p.note, 200)) + (amt ? ((tgfS_(p.note) ? ' ' : '') + '<b>' + amt + '</b>') : ''));
    var ar = p.arrivals || [];
    if (ar.length) {
      L.push('📅 <b>دخول قريب:</b>');
      ar.slice(0, 5).forEach(function (a) { L.push('• ' + tgEsc_(tgfS_(a.when) + ' ' + tgfS_(a.checkIn)) + ' — ' + tgfHotel_(a.hotel, '') + (tgfS_(a.city) ? (' ' + tgCityIcon_(a.city)) : '')); });
      if (ar.length > 5) L.push('… و' + (ar.length - 5) + ' كمان');
    }
    if (tgfS_(p.balance) || tgfS_(p.balanceAtCheckIn)) L.push('');
    if (tgfS_(p.balance)) L.push('💳 <b>الرصيد الآن:</b> ' + tgEsc_(p.balance));
    if (tgfS_(p.balanceAtCheckIn)) L.push('💳 <b>الرصيد يوم الدخول' + (tgfS_(p.balanceAtDate) ? (' ' + tgEsc_(p.balanceAtDate)) : '') + ':</b> ' + tgEsc_(p.balanceAtCheckIn));
  } else if (t === 'confirmation') {
    L = [tgfHead_(T[0], T[1], p.ref), ''];
    if (tgfS_(p.client)) L.push('👤 <b>العميل:</b> ' + tgEsc_(p.client));
    if (tgfS_(p.hotel)) L.push('🏨 <b>الفندق:</b> ' + tgfHotel_(p.hotel, p.city));
    if (tgfS_(p.hotelRef) && tgfS_(p.hotelRef) !== tgfS_(p.ref)) L.push('🔖 <b>رقم حجز الفندق:</b> <code>' + tgEsc_(tgfCut_(p.hotelRef, 40)) + '</code>');
    if (tgfS_(p.confirmType)) L.push('📑 <b>النوع:</b> ' + tgEsc_(p.confirmType));
  } else if (t === 'req_bulk') {
    L = [tgfHead_(T[0], T[1], ''), ''];
    if (tgfS_(p.client)) L.push('👤 <b>العميل:</b> ' + tgEsc_(p.client));
    if (p.count) L.push('📦 <b>عدد الحجوزات:</b> ' + tgBookings_(p.count));
  } else {
    var bk = t === 'booking_new' || t === 'booking_edit' || t === 'req_edit' || t === 'req_new' || t === 'req_cancel';
    L = [tgfHead_(T[0], T[1], p.ref), ''].concat(tgfCard_(p, bk));
    if (t === 'booking_new') L = L.concat(tgfPrices_(p.prices));   // 💰 (V4.816)
    if (p.count) L.push('📦 <b>عدد الحجوزات:</b> ' + tgBookings_(p.count));
    if (amt) L.push('💵 <b>المبلغ:</b> <b>' + amt + '</b>');
    if (tgfS_(p.qaid)) L.push('🧾 <b>رقم القيد:</b> <code>' + tgEsc_(tgfCut_(p.qaid, 40)) + '</code>');
    if (tgfS_(p.confirmType)) L.push('📑 <b>النوع:</b> ' + tgEsc_(p.confirmType));
    if (tgfS_(p.reason)) L.push('', '❗ <b>السبب:</b> ' + tgEsc_(tgfCut_(p.reason, 400)));
    if (tgfS_(p.diffText)) {
      L.push('', '<b>المطلوب:</b>');
      tgfCut_(p.diffText, 1500).split('\n').forEach(function (x) { x = tgfS_(x); if (x) L.push(tgEsc_(/^[•\-]/.test(x) ? x.replace(/^-\s*/, '• ') : ('• ' + x))); });
    }
    if (tgfS_(p.message)) L.push('', '💬 <b>الرسالة:</b> ' + tgEsc_(tgfCut_(p.message, 1500)));
    if (tgfS_(p.note)) L.push('📝 <b>ملاحظات:</b> ' + tgEsc_(tgfCut_(p.note, 600)));
    if (tgfS_(p.balance)) L.push('💳 <b>الرصيد:</b> ' + tgEsc_(p.balance));
  }
  var bal = tgfBal_(p.balances); if (bal.length) L = L.concat([''], bal);
  var f = tgfFoot_([p.by, isReq ? 'من بوابة العملاء' : '', o.when]); if (f) L.push('', f);
  return tgfFit_(L.join('\n'));
}
// /booking — بطاقة بيانات حجز (أ). b: { ref, client, hotel, city, rooms, roomsN, nights, checkIn, checkOut, supplier, hotelRef, status, optionDate, qaid, salesAgent, notes }
function tgfBooking_(b) {
  var L = [tgfHead_('🔎', 'بيانات حجز', b.ref), ''].concat(tgfCard_(b, true));
  L.push('📌 <b>الحالة:</b> ' + tgEsc_(tgfS_(b.status) || '—'));
  if (tgfS_(b.optionDate)) L.push('⏰ <b>Option Date:</b> ' + tgEsc_(b.optionDate));
  if (tgfS_(b.qaid)) L.push('🧾 <b>رقم القيد:</b> <code>' + tgEsc_(tgfCut_(b.qaid, 40)) + '</code>');
  if (tgfS_(b.salesAgent)) L.push('👥 <b>مسؤول البيع:</b> ' + tgEsc_(b.salesAgent));
  if (tgfS_(b.notes)) L.push('📝 <b>ملاحظات:</b> ' + tgEsc_(tgfCut_(b.notes, 800)));
  return tgfFit_(L.join('\n'));
}
// تعديل/إلغاء حجز (أ) — o: بطاقة الحجز + { qaid, diffs, affectsBalance, by, source, when }
function tgfBookingEdit_(o) {
  var diffs = o.diffs || [], st = null;
  diffs.forEach(function (d) { if (/حالة الحجز/.test(tgfS_(d.label)) && /^(لاغي|ملغي)$/.test(tgfS_(d.newVal))) st = d; });
  var L = [tgfHead_(st ? '❌' : '✏️', st ? 'إلغاء حجز' : 'تعديل حجز', o.ref), ''].concat(tgfCard_(o, true));
  if (st && diffs.length === 1) L.push('', '<b>الحالة:</b> <s>' + tgEsc_(tgfS_(st.oldVal) || '—') + '</s> ← <b>' + tgEsc_(st.newVal) + '</b>');
  else if (diffs.length) L = L.concat(['', '<b>التغييرات:</b>'], tgfDiff_(diffs, 10));
  if (tgfS_(o.qaid) || o.affectsBalance) L.push('');
  if (tgfS_(o.qaid)) L.push('🧾 <b>له قيد محاسبي</b> <code>' + tgEsc_(tgfCut_(o.qaid, 40)) + '</code> — راجع القيد');
  if (o.affectsBalance) L.push('💠 <b>غيّر التعديل قيمة الحجز — تأثّر رصيد العميل والمورد</b>');
  var f = tgfFoot_([o.by, o.source, o.when]); if (f) L.push('', f);
  return tgfFit_(L.join('\n'));
}
// تعديل/إلغاء دفعة (أ) — o: { icon, title, rows: [[أيقونة, تسمية, قيمة]], diffs, by, source, when }
function tgfPayEdit_(o) {
  var L = [tgfHead_(o.icon || '✏️', o.title || 'تعديل بيان دفعة', ''), ''];
  (o.rows || []).forEach(function (r) { if (tgfS_(r[2])) L.push(r[0] + ' <b>' + r[1] + ':</b> ' + tgEsc_(tgfCut_(r[2], 300))); });
  if ((o.diffs || []).length) L = L.concat(['', '<b>التغييرات:</b>'], tgfDiff_(o.diffs, 12));
  var f = tgfFoot_([o.by, o.source, o.when]); if (f) L.push('', f);
  return tgfFit_(L.join('\n'));
}
// رفع مجمَّع لحجوزات من البرنامج — results: [{ ref, client, hotel, city, checkIn, checkOut, rooms }]
function tgfBulk_(results, by, when) {
  var L = [tgfHead_('📦', 'رفع مجمَّع لحجوزات · ' + tgBookings_(results.length), ''), ''], left = TGF_LIMIT_ - 300, k = 0;
  for (var i = 0; i < results.length; i++) {
    var r = results[i], ln = (tgfS_(r.ref) ? ('حجز <code>' + tgEsc_(r.ref) + '</code> · ') : '') + '👤 ' + tgEsc_(tgfCut_(r.client, 40)) + ' · 🏨 ' + tgfHotel_(tgfCut_(r.hotel, 40), r.city) +
      (r.rooms ? (' · 🛏 ' + tgRooms_(r.rooms)) : '') + ' · 📅 ' + tgEsc_(tgfS_(r.checkIn) + ' ← ' + tgfS_(r.checkOut));
    if (left - ln.length < 0) break;
    left -= ln.length + 1; L.push(ln); k++;
  }
  if (k < results.length) L.push('<i>… و' + tgBookings_(results.length - k) + ' كمان</i>');
  var f = tgfFoot_([by, when]); if (f) L.push('', f);
  return L.join('\n');
}
// ملخص الدخول (ج) + رقم حجز الفندق لكل حجز. p = { dateDisp, groups: [{ city, rooms, items: [{ client, hotel, rooms, nights, hotelRef, innerRef, checkOut }] }], totalBookings, totalRooms, unpriced }
//   الطول: سطرين لكل حجز؛ لو ما كفّوش ⇒ سطر واحد مختصر؛ لو برضه ⇒ كل مدينة ليها نصيب بنسبة حجوزاتها والباقي «… و N كمان»
function tgfArrivals_(p) {
  p = p || {};
  var head = '🌅 <b>ملخص الدخول</b> · ' + tgEsc_(p.dateDisp || ''), groups = p.groups || [];
  if (!groups.length) return head + '\n\n✅ لا توجد حجوزات دخول في هذا اليوم.';
  var yr = tgfS_(p.dateDisp).slice(-4), noH = 0, total = 0;
  groups.forEach(function (g) { (g.items || []).forEach(function (it) { total++; if (!tgfS_(it.hotel)) noH++; }); });
  var warn = [];
  if (p.unpriced) warn.push(tgBookings_(p.unpriced) + ' بدون سعر بيع');
  if (noH) warn.push(tgBookings_(noH) + ' بدون فندق');
  var tail = warn.length ? ('<i>⚠️ ' + warn.join(' · ') + '</i>') : '';
  var top = [head, '<b>' + tgBookings_(p.totalBookings) + ' · ' + tgRooms_(p.totalRooms) + '</b>'];
  var short = function (d) { d = tgfS_(d); return (yr && d.slice(-5) === '/' + yr) ? d.slice(0, -5) : d; };
  var item = function (it, compact) {
    var a = (tgfS_(it.innerRef) ? ('حجز <code>' + tgEsc_(tgfCut_(it.innerRef, 24)) + '</code> · ') : '') + '👤 ' + (tgEsc_(tgfCut_(it.client, compact ? 28 : 40)) || '؟');
    var ref = tgfS_(it.hotelRef) ? ((compact ? '' : 'رقم الفندق ') + '<code>' + tgEsc_(tgfCut_(it.hotelRef, 30)) + '</code>') : ('<i>' + (compact ? 'بدون رقم' : 'بدون رقم فندق') + '</i>');
    if (compact) return a + ' · 🛏 ' + (parseInt(it.rooms, 10) || 0) + ' · 🔖 ' + ref;
    return a + '\n🛏 ' + tgRooms_(it.rooms) + (it.nights ? (' · 🌙 ' + tgNights_(it.nights)) : '') + (tgfS_(it.checkOut) ? (' · 📅 خروج ' + tgEsc_(short(it.checkOut))) : '') + ' · 🔖 ' + ref;
  };
  var render = function (compact, fair) {
    var L = [], skipped = 0, budget = TGF_LIMIT_ - top.join('\n').length - tail.length - 160, left = budget;
    groups.forEach(function (g) {
      var items = g.items || [], gh = tgCityIcon_(g.city) + ' <b>' + tgEsc_(g.city) + '</b> — ' + tgBookings_(items.length) + ' · ' + tgRooms_(g.rooms);
      var gl = fair ? Math.floor(budget * items.length / Math.max(total, 1)) : left;
      gl = Math.min(gl, left) - gh.length - 2;
      L.push('', gh); left -= gh.length + 2;
      var order = [], byH = {}, gSkip = 0;
      items.forEach(function (it) { var h = tgfS_(it.hotel); if (!byH[h]) { byH[h] = []; order.push(h); } byH[h].push(it); });
      order.forEach(function (h) {
        var arr = byH[h], hh = '<b>🏨 ' + (h ? tgEsc_(tgfCut_(h, 60)) : '⚠️ بدون فندق') + '</b>', rows = [];
        if (gl - hh.length - 60 < 0) { gSkip += arr.length; return; }
        gl -= hh.length + 40; left -= hh.length + 40;
        arr.forEach(function (it) { var ln = item(it, compact); if (gl - ln.length - 1 < 0) { gSkip++; return; } gl -= ln.length + 1; left -= ln.length + 1; rows.push(ln); });
        if (rows.length) L.push('<blockquote' + (rows.length > (compact ? 8 : 4) ? ' expandable' : '') + '>' + hh + '\n' + rows.join('\n') + '</blockquote>');
      });
      if (gSkip) { L.push('<i>… و' + tgBookings_(gSkip) + ' كمان في ' + tgEsc_(g.city) + ' — افتح البرنامج للقائمة كاملة</i>'); left -= 70; }
      skipped += gSkip;
    });
    return { L: L, skipped: skipped };
  };
  var r = render(false, false);
  if (r.skipped) r = render(true, false);
  if (r.skipped) r = render(true, true);
  return top.concat(r.L, tail ? [tail] : []).join('\n');
}
// الحجوزات الناقصة (ج). p = { dateDisp, noHotel: [{ ref, client, hotel, checkIn }], noSupplier, noSale } — كل قسم ليه نصيب من الطول بنسبة بنوده
function tgfMissing_(p) {
  p = p || {};
  var head = '⚠️ <b>حجوزات ناقصة البيانات</b> · ' + tgEsc_(p.dateDisp || ''), L = [head];
  var S = [['🏨 بدون فندق', p.noHotel || []], ['🤝 بدون مورد', p.noSupplier || []], ['💵 بدون سعر بيع', p.noSale || []]].filter(function (x) { return x[1].length; });
  if (!S.length) return head + '\n\n✅ لا توجد حجوزات ناقصة — جميعها مكتملة.';
  var total = 0; S.forEach(function (x) { total += x[1].length; });
  var budget = TGF_LIMIT_ - head.length - 60 * S.length - 60, spare = 0;
  S.forEach(function (x, si) {
    var title = x[0], arr = x[1], hh = '<b>' + title + ' (' + arr.length + ')</b>', rows = [];
    var left = Math.floor(budget * arr.length / total) + spare;
    for (var i = 0; i < arr.length; i++) {
      var it = arr[i], ln = (tgfS_(it.ref) ? ('حجز <code>' + tgEsc_(tgfCut_(it.ref, 24)) + '</code> · ') : '') + '👤 ' + (tgEsc_(tgfCut_(it.client, 40)) || '؟') +
        (tgfS_(it.checkIn) ? (' · 📅 دخول ' + tgEsc_(it.checkIn)) : '');
      if (left - ln.length - 1 < 40) { rows.push('<i>… و' + (arr.length - i) + ' كمان</i>'); left = 0; break; }
      left -= ln.length + 1; rows.push(ln);
    }
    spare = Math.max(left, 0);
    L.push('<blockquote expandable>' + hh + '\n' + rows.join('\n') + '</blockquote>');
  });
  return L.join('\n');
}
// نص رسالة تليجرام + entities (من callback_query.message) ⇒ HTML صالح — عشان سطر الحالة بعد الضغط ما يبوّظش تنسيق البطاقة
function tgfEntHtml_(text, ents) {
  text = String(text || '');
  var N = text.length, MAP = { bold: 'b', italic: 'i', underline: 'u', strikethrough: 's', code: 'code', pre: 'pre', spoiler: 'tg-spoiler', blockquote: 'blockquote', expandable_blockquote: 'blockquote' };
  var E = (ents || []).filter(function (e) { return e && MAP[e.type] && e.length > 0 && e.offset >= 0 && e.offset < N; })
    .map(function (e, i) { var en = Math.min(e.offset + e.length, N); return { s: e.offset, e: en, l: en - e.offset, t: e.type, i: i }; });
  var out = '', pos = 0, stack = [];
  var open = function (x) { return '<' + MAP[x.t] + (x.t === 'expandable_blockquote' ? ' expandable' : '') + '>'; };
  var close = function (x) { return '</' + MAP[x.t] + '>'; };
  var flush = function (to) { if (to > pos) { out += tgEsc_(text.slice(pos, to)); pos = to; } };
  var bounds = {}; E.forEach(function (x) { bounds[x.s] = 1; bounds[x.e] = 1; });
  Object.keys(bounds).map(Number).sort(function (a, b) { return a - b; }).forEach(function (k) {
    flush(k);
    // إقفال: أي كيان انتهى هنا ⇒ نقفل كل اللي فوقه ونرجع نفتح اللي لسه ما خلصش (تداخل غير منتظم ما يطلعش HTML بايظ)
    var low = -1, j;
    for (j = 0; j < stack.length; j++) if (stack[j].e <= k) { low = j; break; }
    if (low >= 0) {
      var above = stack.splice(low);
      for (j = above.length - 1; j >= 0; j--) out += close(above[j]);
      above.forEach(function (x) { if (x.e > k) { out += open(x); stack.push(x); } });
    }
    E.filter(function (x) { return x.s === k; }).sort(function (a, b) { return b.l - a.l || a.i - b.i; }).forEach(function (x) { out += open(x); stack.push(x); });
  });
  flush(N);
  while (stack.length) out += close(stack.pop());
  return out;
}
// ==== TGF751 END
export const tgf = { tgfAlert_, tgfArrivals_, tgfMissing_, tgfBooking_, tgfBookingEdit_, tgfPayEdit_, tgfBulk_, tgfWithBal_, tgfEntHtml_, tgfFit_ };


function arrivalsText(p) {
  if (V751) return tgfArrivals_(p);
  const head = '🌅 <b>ملخص الدخول اليومي</b>\n📅 ' + esc(p.dateDisp || '') + '\n';
  if (!p.groups || !p.groups.length) return head + '\n✅ لا توجد حجوزات دخول اليوم.';
  let tail = '\n📊 <b>الإجمالي:</b> ' + bookingsWord(p.totalBookings) + ' · ' + roomsWord(p.totalRooms);
  if (p.unpriced) tail += '\n⚠️ <b>' + p.unpriced + '</b> منها بلا سعر مسجَّل';
  const b = blockBuilder(head.length + tail.length);
  p.groups.forEach((g) => {
    b.open(cityIcon(g.city) + ' <b>' + esc(g.city) + '</b>  ·  ' + bookingsWord(g.items.length) + '  ·  ' + roomsWord(g.rooms));
    g.items.forEach((it, i) => {
      const ref = it.hotelRef || it.innerRef, bits = ['<b>' + (i + 1) + '.</b> 👤 ' + (esc(trim(it.client, 28)) || '؟'), '🏨 ' + (esc(trim(it.hotel, 26)) || 'بلا فندق')];
      if (ref) bits.push((it.hotelRef ? '🔖' : '🆔') + ' ' + esc(trim(ref, 16)));
      bits.push('🛏 ' + roomsWord(it.rooms));
      if (it.nights) bits.push('🌙 ' + nightsWord(it.nights));
      if (it.checkOut) bits.push('📤 ' + esc(it.checkOut));
      b.add(['', bits.join('  ·  ')]);
    });
  });
  return head + b.render('بندًا') + tail;
}
async function arrivals(call, chat, dayIso) { return { send: [{ chat_id: chat, text: arrivalsText(await call('arrivals', { day: dayIso })) }], keep: true }; }
async function bookingCard(call, chat, u, ref, isPrivate) {
  if (!ref) return { send: [{ chat_id: chat, text: 'أرسل: <code>/booking رقم الحجز</code>' }], keep: true };
  const b = await call('booking', { ref });
  if (!b) return { send: [{ chat_id: chat, text: '❌ لم أجد حجزًا بالرقم <code>' + esc(ref) + '</code>' }], keep: true };
  const RL = ['ثنائية', 'ثلاثية', 'رباعية', 'خماسية'], rooms = (b.rooms || []).map((q, i) => (q > 0 ? q + ' ' + RL[i] : '')).filter(Boolean);
  const rk0 = (can(u, 'confirm') && isPrivate) ? kb([[btn('📄 إصدار تأكيد حجز', 'cf:start:' + b.innerRef)]]) : undefined;
  if (V751) return { send: [{ chat_id: chat, text: tgfBooking_({ ref: b.innerRef || b.hotelRef, client: b.client, hotel: b.hotel, city: b.city, rooms: rooms.join(' · '),
    roomsN: (b.rooms || []).reduce((x, q) => x + (parseInt(q, 10) || 0), 0), nights: b.nights, checkIn: b.checkIn, checkOut: b.checkOut, supplier: b.supplier, hotelRef: b.hotelRef,
    status: b.status, optionDate: b.optionDate, qaid: b.qaid, salesAgent: b.salesAgent, notes: b.notes }), reply_markup: rk0 }], keep: true };
  const lines = ['🔖 <b>الحجز ' + esc(b.innerRef || b.hotelRef) + '</b>', '', '👤 <b>العميل:</b> ' + esc(b.client), '🏨 <b>الفندق:</b> ' + esc(b.hotel || 'بلا فندق'), '<b>المدينة:</b> ' + cityIcon(b.city) + ' ' + esc(b.city),
    '📅 <b>الفترة:</b> ' + esc(b.checkIn) + ' ← ' + esc(b.checkOut) + (b.nights ? (' <i>(' + nightsWord(b.nights) + ')</i>') : ''), '🛏 <b>الغرف:</b> ' + (rooms.length ? rooms.join(' · ') : '—'), '📌 <b>الحالة:</b> ' + esc(b.status || '—')];
  if (b.supplier) lines.push('🏢 <b>المورد:</b> ' + esc(b.supplier));
  if (b.hotelRef && b.hotelRef !== b.innerRef) lines.push('🏨 <b>رقم حجز الفندق:</b> ' + esc(b.hotelRef));
  if (b.optionDate) lines.push('⏰ <b>Option Date:</b> ' + esc(b.optionDate));
  if (b.qaid) lines.push('🧾 <b>رقم القيد:</b> ' + esc(b.qaid));
  if (b.salesAgent) lines.push('👥 <b>مسؤول البيع:</b> ' + esc(b.salesAgent));
  if (b.notes) lines.push('📝 <b>ملاحظات:</b> ' + esc(b.notes));
  const rk = (can(u, 'confirm') && isPrivate) ? kb([[btn('📄 إصدار تأكيد حجز', 'cf:start:' + b.innerRef)]]) : undefined;
  return { send: [{ chat_id: chat, text: lines.join('\n'), reply_markup: rk }], keep: true };
}

// ===== بوت الحسابات (122): أوامر مجموعة الحسابات — نقل _glBotRun_ / _glBotCashTxt_ / glBotHandle_ =====
const GL_CMDS = [['bal', '/glbal', 'رصيد', 'رصيد حساب'], ['cash', '/cash', 'خزينة', 'أرصدة الخزائن والبنوك'], ['custody', '/custody', 'عهد', 'أرصدة العهد'],
  ['stmt', '/glst', 'كشف', 'آخر 15 حركة لحساب'], ['entry', '/entry', 'قيد', 'تفاصيل قيد أو سند']];
const glFmt = (n) => { const v = Math.round((+n || 0) * 100) / 100, p = String(Math.abs(v)).split('.'); return (v < 0 ? '-' : '') + p[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (p[1] ? '.' + p[1] : ''); };
const glBalTxt = (b) => { const lbl = { EGP: 'جنيه', SAR: 'ريال', USD: 'دولار' }, out = []; ['EGP', 'SAR', 'USD'].forEach((k) => { const v = (b && +b[k]) || 0; if (Math.abs(v) >= 0.01) out.push(glFmt(Math.abs(v)) + ' ' + lbl[k] + (v > 0 ? ' مدين' : ' دائن')); }); return out.join(' · ') || '0'; };
async function glCash(call, kinds) {
  const rows = (await call('gl:cash', { kinds })) || [], lbl = { safe: '💵 الخزائن', bank: '🏦 البنوك', custody: '👜 العهد' }, out = [];
  kinds.forEach((k) => { const r = rows.filter((x) => x.kind === k).map((x) => '• ' + esc(x.name) + ': ' + glBalTxt(x.bal)); if (r.length) out.push('<b>' + lbl[k] + '</b>\n' + r.join('\n')); });
  return out.join('\n\n') || 'لا توجد أرصدة.';
}
// = _glBotMenuKb_
const glMenuKb = (c) => { const on = (k) => !(c.cmds && c.cmds[k] === false), rows = []; let row = []; const add = (t, d, st) => { const b = { text: t, callback_data: d }; if (st) b.style = st; row.push(b); if (row.length === 2) { rows.push(row); row = []; } };
  if (on('cash')) add('💰 الخزائن والبنوك', 'gl:m:cash', 'success'); if (on('custody')) add('👜 العهد', 'gl:m:custody', 'success'); if (on('bal')) add('📊 رصيد حساب', 'gl:m:bal', 'primary');
  if (on('stmt')) add('📒 كشف حساب PDF/صورة', 'gl:m:stmt', 'primary'); if (on('pending')) add('⏳ تغييرات بانتظار الاعتماد', 'gl:m:pending', 'danger'); if (on('entry')) add('🧾 تفاصيل قيد/سند', 'gl:m:entry');
  add('👜 صفوف عهد ناقصة', 'gl:m:csx', 'danger'); if (row.length) rows.push(row); return { inline_keyboard: rows }; };
const GL_HELP = [['help', '/gl', 'حسابات', 'قائمة أوامر الحسابات'], ['bal', '/glbal', 'رصيد', 'رصيد حساب: رصيد اسم العميل أو الكود'], ['cash', '/cash', 'خزينة', 'أرصدة الخزائن والبنوك'], ['custody', '/custody', 'عهد', 'أرصدة العهد'],
  ['stmt', '/glst', 'كشف', 'آخر 15 حركة لحساب: كشف اسم الحساب'], ['entry', '/entry', 'قيد', 'تفاصيل قيد أو سند: قيد JE-000123 أو REC-00012'], ['pending', '/pending', 'اعتماد', 'عدد التغييرات بانتظار الاعتماد']];
// أزرار القائمة «الخزائن والبنوك / العهد» وأمر القائمة نفسه (مجموعة الحسابات)
export async function glMenu(upd, call) {
  const cb = upd && upd.callback_query, msg = upd && upd.message;
  if (cb) {
    const d = String(cb.data || ''); if (d !== 'gl:m:cash' && d !== 'gl:m:custody') return null;
    const chat = String(cb.message && cb.message.chat && cb.message.chat.id || ''), c = await call('gl:cfg', {}); if (!c || !c.enabled || !c.chatId || chat !== c.chatId) return null;
    const f = cb.from || {}, nm = (((f.first_name || '') + ' ' + (f.last_name || '')).trim() || (f.username ? '@' + f.username : 'مستخدم')), k = d.slice(5);
    return { send: [{ chat_id: chat, text: '👤 <b>' + esc(nm) + '</b> طلب: ' + (k === 'cash' ? '💰 الخزائن والبنوك' : '👜 العهد') },
      { chat_id: chat, text: k === 'cash' ? '💰 <b>النقدية الآن</b>\n' + await glCash(call, ['safe', 'bank']) : '👜 <b>العهد الآن</b>\n' + await glCash(call, ['custody']) }], cb: { id: cb.id, text: '' }, keep: true };
  }
  if (!msg || typeof msg.text !== 'string' || !msg.chat || !msg.from) return null;
  const first = msg.text.replace(/@\w+/, '').trim().split(/\s+/)[0]; if (first.toLowerCase() !== '/gl' && first !== 'حسابات') return null;
  const chat = String(msg.chat.id), c = await call('gl:cfg', {}); if (!c || !c.enabled || !c.chatId || chat !== c.chatId || (c.cmds && c.cmds.help === false)) return null;
  const f = msg.from, nm = (((f.first_name || '') + ' ' + (f.last_name || '')).trim() || (f.username ? '@' + f.username : 'مستخدم'));
  return { send: [{ chat_id: chat, text: '👤 <b>' + esc(nm) + '</b> طلب: ' + esc('قائمة أوامر الحسابات') },
    { chat_id: chat, text: '📖 <b>أوامر الحسابات</b>\n' + GL_HELP.map((x) => (x[2] ? '<code>' + x[2] + '</code> أو ' : '') + '<code>' + x[1] + '</code> — ' + esc(x[3])).join('\n'), reply_markup: glMenuKb(c) }], keep: true };
}
// يرجع null (ليست لنا) أو { send, keep:true } — لمجموعة الحسابات فقط (المحادثة الخاصة تحتاج ربط الموظف ⇒ Apps Script)
export async function glHandle(upd, call) {
  const msg = upd && upd.message; if (!msg || typeof msg.text !== 'string' || !msg.chat || !msg.from) return null;
  const chat = String(msg.chat.id), w = msg.text.replace(/@\w+/, '').trim(), first = w.split(/\s+/)[0], arg = w.slice(first.length).trim();
  if (!GL_CMDS.some((x) => first.toLowerCase() === x[1] || first === x[2])) return null;
  const c = await call('gl:cfg', {});
  if (!c || !c.enabled || !c.chatId || chat !== c.chatId) return null;
  const cmd = GL_CMDS.filter((x) => first.toLowerCase() === x[1] || first === x[2])[0];
  if (c.cmds && c.cmds[cmd[0]] === false) return null;   // رسالة «الأمر متوقف» ⇒ Apps Script
  const nm = (((msg.from.first_name || '') + ' ' + (msg.from.last_name || '')).trim() || (msg.from.username ? '@' + msg.from.username : 'مستخدم'));   // = _glBotWhoName_
  const send = [{ chat_id: chat, text: '👤 <b>' + esc(nm) + '</b> طلب: ' + esc(cmd[3] + (arg ? ' — ' + arg : '')) }];
  let out, stmtKb;
  if (cmd[0] === 'cash') out = '💰 <b>النقدية الآن</b>\n' + await glCash(call, ['safe', 'bank']);
  else if (cmd[0] === 'custody') out = '👜 <b>العهد الآن</b>\n' + await glCash(call, ['custody']);
  else if (cmd[0] === 'entry') {
    if (!arg) out = 'اكتب رقم القيد أو السند، مثال: <code>قيد REC-00012</code>';
    else {
      const e = await call('gl:entry', { id: arg });
      if (!e) out = '🔎 لا يوجد قيد/سند برقم «' + esc(arg) + '».';
      else { const lbl = { EGP: 'جنيه', SAR: 'ريال', USD: 'دولار' }, a = e.amt || {}, amt = ['EGP', 'SAR', 'USD'].filter((c) => +a[c]).map((c) => glFmt(a[c]) + ' ' + lbl[c]).join(' + ') || '0';
        out = '🧾 <b>' + esc(e.type) + '</b> ' + esc((e.vno ? e.vno + ' · ' : '') + e.id) + ' — ' + esc(e.status) + '\n📅 ' + esc(e.date) + '\n💰 ' + esc(amt) + '\n👥 ' + esc(e.parties || '') + '\n📝 ' + esc(e.desc) + '\n👤 ' + esc(e.by); }
    }
  }
  else {
    if (!arg) out = 'اكتب الاسم بعد الأمر، مثال: <code>' + (cmd[0] === 'bal' ? 'رصيد' : 'كشف') + ' شركة النور</code>';
    else {
      const hits = (await call('gl:find', { q: arg })) || [];
      if (!hits.length) out = '🔎 لا يوجد حساب يطابق «' + esc(arg) + '».';
      else if (hits.length > 1) out = '🔎 أكثر من حساب — أعد الأمر بالكود:\n' + hits.map((a) => '<code>' + esc(a.code) + '</code> ' + esc(a.name)).join('\n');
      else if (cmd[0] === 'bal') out = '📊 <b>' + esc(hits[0].name) + '</b> (' + esc(hits[0].code) + ')\nالرصيد: ' + glBalTxt(await call('gl:bal', { code: hits[0].code }));
      else {
        const st = await call('gl:stmt', { code: hits[0].code }), L = { EGP: 'ج', SAR: 'ر', USD: '$' }, rows = (st && st.rows) || [];
        out = '📒 <b>كشف ' + esc(hits[0].name) + '</b> — آخر ' + rows.length + ' حركة\n' + rows.map((x) => esc(x.date) + ' · ' + (+x.debit ? '+' + glFmt(x.debit) : '−' + glFmt(x.credit)) + ' ' + (L[x.cur] || x.cur) + ' · ' + esc(String(x.desc || '').slice(0, 45))).join('\n') + '\n<b>الرصيد:</b> ' + glBalTxt(st && st.closing);
        stmtKb = { inline_keyboard: [[{ text: '📄 كشف PDF', callback_data: 'gl:sp:' + hits[0].code }, { text: '🖼️ صورة HD', callback_data: 'gl:si:' + hits[0].code }]] };
      }
    }
  }
  send.push({ chat_id: chat, text: out, reply_markup: stmtKb });
  return { send, keep: true };
}
// هل هذه المحادثة مجموعة الحسابات؟ (بوت الحجوزات لا يجيب فيها — «رصيد» هناك للحسابات العامة)
async function isGlChat(call, chat) { try { const c = await call('gl:cfg', {}); return !!(c && c.enabled && c.chatId && c.chatId === chat); } catch (e) { return false; } }

const askScope = (chat, kind, dayIso, label) => ({ send: [{ chat_id: chat, text: '👥 <b>' + esc(label) + '</b>\nاختر ما تريد عرضه:', reply_markup: kb([[btn('👤 العملاء', 'bs:go:clients'), btn('🤝 الموردون', 'bs:go:suppliers')], [btn('👥 كلاهما', 'bs:go:both')], [btn('❌ إلغاء', 'cf:abort:1')]]) }],
  sess: { flow: 'balscope', data: { kind, dayIso } } });   // = tgAskBalanceScope_
const TG_PERMS = [['query', 'استعلام (/booking · /today · /client)'], ['respond', 'الرد على طلبات العملاء بالأزرار'], ['confirm', 'إصدار تأكيد حجز (PDF)'], ['statement', 'كشف حساب (PDF) — بيانات مالية'],
  ['sendGroup', 'العمل داخل الجروب مباشرة (تأكيد/كشف حساب) — بلا هذه الصلاحية يُحوَّل التفاعل للخاص تلقائيًا'], ['newbooking', 'تسجيل حجز جديد (من نص حر أو نموذج)'], ['prices', 'تسجيل أسعار التكلفة/البيع الناقصة']];
// = tgRenderBalancesRange_
async function balRange(call, chat, fromIso, toIso) {
  const res = await call('hb:range', { from: fromIso, to: toIso }), days = (res && res.days) || [];
  const head = '📅 <b>أرصدة الدخول من ' + esc(disp(fromIso)) + ' إلى ' + esc(disp(toIso)) + '</b>';
  if (res && res.tooLong) return { send: [{ chat_id: chat, text: head + '\n\n⚠️ الفترة أطول من 3 أشهر — اختر فترة أقصر.' }], keep: true };
  if (!days.length) return { send: [{ chat_id: chat, text: head + '\n\n✅ لا توجد حجوزات دخول في هذه الفترة.' }], keep: true };
  const idx = [], tail = '\n🟢 رصيد لصالحنا · 🔴 مستحق · ⚠️ حجوزات بلا سعر مسجَّل', b = blockBuilder(head.length + tail.length + 40);
  days.forEach((d) => {
    b.open('🗓 <b>' + esc(d.dateDisp) + '</b>  ·  📥 ' + bookingsWord(d.count));
    const sec = (title, rows, role) => { if (!rows.length) return; b.add(['', title]);
      rows.forEach((g) => { if (!b.add([balLine(g.name, g.bal, role, g.warn)])) return; if (idx.length < 16) idx.push({ name: g.name, role, asOf: d.dateKey || '', asOfDisp: d.dateDisp || '' }); }); };
    sec('👤 <b>العملاء</b> <i>(رصيد تراكمي حتى هذا اليوم)</i>', d.clients || [], 'client');
    sec('🤝 <b>الموردون</b>', d.suppliers || [], 'supplier');
  });
  const btns = [];
  for (let i = 0; i < idx.length; i += 2) { const row = [btn('📄 ' + trim(idx[i].name, 22), 'bn:st:' + i)]; if (idx[i + 1]) row.push(btn('📄 ' + trim(idx[i + 1].name, 22), 'bn:st:' + (i + 1))); btns.push(row); }
  return { send: [{ chat_id: chat, text: head + '\n' + b.render('حسابًا') + tail + (btns.length ? '\n📄 اضغط أي اسم لعرض كشف حسابه:' : ''), reply_markup: btns.length ? kb(btns) : undefined }],
    sess: idx.length ? { flow: 'balnames', data: { names: idx } } : null };
}
// = tgHelpText_ (للمربوط)
function helpText(p) {
  const lines = ['📖 <b>الأوامر المتاحة لك</b>', '<i>كل أمر هنا له زر مقابل في /menu — لا حاجة لحفظ أي صيغة.</i>', ''];
  if (p.query) {
    lines.push('🔎 <code>/booking 45670</code> — بيانات حجز (بالرقم الداخلي أو رقم الفندق)');
    lines.push('🔍 <code>بحث جنادرية سويلم</code> — بحث متقاطع (يعرض الغرف والمورد ورقم الفندق)');
    lines.push('🌅 <code>دخول اليوم</code> · <code>دخول غدا</code> · <code>دخول 5-9</code> — ملخص الدخول');
    lines.push('📋 <code>كشف وصول العميل من 3-9 الى 30-9 pdf</code> — الفترة والصيغة اختياريتان (بلا تحديد: من اليوم وبلا نهاية)');
  }
  if (p.confirm) {
    lines.push('📄 <code>/confirm 45670</code> أو <code>تاكيد حجز 45670</code> — تأكيد حجز (PDF أو صورة)' +
      (p.sendGroup ? '' : ' <i>(يصلك في الخاص لو طلبته من الجروب)</i>'));
  }
  if (p.statement) {
    lines.push('💳 <code>رصيد اسم العميل</code> — رصيده التراكمي اليوم (وأضف تاريخًا: <code>رصيد اسم العميل 5-9</code>)');
    lines.push('📊 <code>كشف حساب اسم العميل</code> — كشف حساب كامل (عرض هنا أو PDF أو صورة)');
    lines.push('👤 <code>ارصدة عملاء</code> · 🤝 <code>ارصدة موردين</code> · 👥 <code>ارصدة</code> — أرصدة تراكمية اليوم');
    lines.push('📆 وأضف تاريخًا لأيٍّ منها: <code>ارصدة عملاء 5-9</code> — الأرصدة حتى ذلك اليوم');
    lines.push('📚 <code>ارصدة الكل</code> — جرد كل الحسابات، مع زر لإظهار الأرصدة الصفرية');
    lines.push('💰 <code>ارصدة اليوم</code> · <code>ارصدة غدا</code> — أرصدة أصحاب الدخول اليوم/غدًا');
    lines.push('🌅 <code>ارصدة دخول 5-9</code> — أرصدة أصحاب الدخول بأي تاريخ (لا اليوم/غدًا فقط)');
    lines.push('📅 <code>ارصدة من 1-9 الى 30-9</code> — لكل يوم دخول: أرصدة عملائه ثم مورديه');
  }
  if (p.newbooking) {
    lines.push('🆕 <code>/حجز</code> — تسجيل حجز جديد بنموذج مجمَّع أو بنص حر');
    lines.push('⚡️ أو أرسل الأمر وبياناته في رسالة واحدة مباشرة (بلا انتظار الرد) — ابدأ الرسالة بسطر "حجز جديد" ثم بقية الحقول "مفتاح: قيمة" (العلامة ":" اختيارية)، وستُعرَض عليك شاشة مراجعة قبل التسجيل دائمًا');
    lines.push('📄 أرسل <b>تأكيد الفندق (PDF)</b> كملف وسأقرأه تلقائيًا، أستخلص بياناته، أعرضها لمراجعتك، ثم أطلب العميل والمورد وأسجّله حجزًا مؤكدًا');
  }
  if (p.prices) {
    lines.push('✏️ <code>/تعديل 45670</code> — تعديل حجز (فندق/مورد/تواريخ/غرف/أسعار/حالة)');
    lines.push('💵 <code>/اسعار</code> — استكمال أسعار البيع والتكلفة الناقصة');
  }
  lines.push('', '💡 <i>النقطتان بعد اسم الأمر اختيارية، والتاريخ يُقبَل يومًا وشهرًا فقط (تُكمَّل السنة تلقائيًا) أو بكلمة "اليوم"/"غدا".</i>');
  lines.push('', '👤 <code>/whoami</code> — من أنا وما صلاحياتي');
  lines.push('🆔 <code>/chatid</code> — معرّف هذه المحادثة (لضبط الجروب في الإعدادات)');
  lines.push('🏓 <code>/ping</code> — اختبار وصول الأوامر للبوت');
  lines.unshift('🧭 <code>/menu</code> — أزرار لكل ما سبق بدل كتابة الأوامر يدويًا');
  lines.push('❌ <code>/cancel</code> — إلغاء أي نموذج قيد التنفيذ');
  if (!p.query && !p.confirm && !p.statement && !p.prices && !p.newbooking) {
    lines.push('', '⚠️ لا توجد صلاحيات مفعّلة لك على البوت — راجع المدير.');
  }
  return lines.join('\n');
}

export async function handle(upd, call) {
  const msg = upd && upd.message, cb = upd && upd.callback_query;
  const chatObj = msg ? msg.chat : (cb && cb.message && cb.message.chat), from = msg ? msg.from : (cb && cb.from);
  if (!chatObj || !from || ['private', 'group', 'supergroup'].indexOf(chatObj.type) < 0) return null;
  const chat = String(chatObj.id), uid = String(from.id), priv = chatObj.type === 'private';
  if (!priv && await isGlChat(call, chat)) return null;
  // داخل الجروب: سطر «فلان طلب: …» قبل الرد (= tgAnnounceIfGroup_)
  const ann = (r, label) => { if (r && !priv && label) r.send = [{ chat_id: chat, text: '👤 <b>' + esc(who(from)) + '</b> طلب: ' + label }].concat(r.send || []); return r; };
  if (msg) {
    if (typeof msg.text !== 'string') return null;
    let text = msg.text.trim();
    const cm = text.match(/^\/([A-Za-z_؀-ۿ]+)(?:@([A-Za-z0-9_]{3,}))?(?:\s+([\s\S]*))?$/);
    if (cm) {
      const name = cm[1].toLowerCase(), arg = (cm[3] || '').trim();
      if (name === 'ping') {   // = tgPingText_
        const lk = await call('hb:link', { uid }), d = new Date(Date.now() + 3 * 3600000), p2 = (n) => String(n).padStart(2, '0');
        return { send: [{ chat_id: chat, text: '🏓 <b>وصلت رسالتك</b>\n🕒 ' + p2(d.getUTCDate()) + '/' + p2(d.getUTCMonth() + 1) + '/' + d.getUTCFullYear() + ' ' + p2(d.getUTCHours()) + ':' + p2(d.getUTCMinutes()) + ':' + p2(d.getUTCSeconds()) +
          '\n🔗 الربط: ' + (lk ? ('مربوط بـ<code>' + esc(lk.username) + '</code>') : 'غير مربوط') + '\n📂 المحادثة: ' + esc(chatObj.type || '') }], keep: true };
      }
      if (name === 'chatid' || name === 'id') {   // = tgChatIdText_
        const isGroup = chatObj.type && chatObj.type !== 'private';
        return { send: [{ chat_id: chat, text: '🆔 <b>معرّف هذه المحادثة</b>\n<code>' + esc(chat) + '</code>\n📛 ' + esc(chatObj.title || chatObj.username || chatObj.first_name || '') + '\n📂 النوع: ' + esc(chatObj.type || '') +
          (isGroup ? '\n\nانسخ الرقم أعلاه كما هو (بالإشارة السالبة) والصقه في:\nالإعدادات ← تنبيهات تليجرام ← <b>معرّف الجروب</b>.' : '\n\nهذه محادثة خاصة — معرّف الجروب يُطلب من داخل الجروب نفسه.') }], keep: true };
      }
      if (name === 'help') {   // للمربوط فقط — غير المربوط له حوار الربط في Apps Script
        const lk = await call('hb:link', { uid }); if (!lk) return null;
        const pp = {}; Object.keys(lk.perms || {}).forEach((k) => { pp[k] = String(lk.perms[k]) === 'true'; });
        return { send: [{ chat_id: chat, text: helpText(pp) }], keep: true };
      }
      if (name === 'whoami') {   // = tgWhoamiText_
        const lk = await call('hb:link', { uid }); if (!lk) return { send: [{ chat_id: chat, text: 'غير مربوط. اكتب /help.' }], keep: true };
        const on = TG_PERMS.filter((x) => String((lk.perms || {})[x[0]]) === 'true').map((x) => '✅ ' + x[1]);
        return { send: [{ chat_id: chat, text: '👤 <b>' + esc(lk.displayName || lk.username) + '</b>\n🔑 حساب البرنامج: <code>' + esc(lk.username) + '</code>\n📌 الحالة: ' + (lk.active ? 'نشط' : '<b>موقوف</b>') + '\n\n<b>صلاحيات البوت:</b>\n' + (on.length ? on.join('\n') : '— لا شيء') }], keep: true };
      }
      if (name === 'menu') {   // = tgMenuKb_ (صلاحيات البوت للمستخدم)
        const u = await call('user', { uid }); if (!u || !u.ok) return null;
        const P = u.perms || {}, on = (k) => String(P[k]) === 'true', b = [];
        if (on('query')) b.push(btn('🔎 استعلام عن حجز', 'mn:bk'), btn('🔍 بحث عام', 'mn:sr'), btn('🌅 دخول اليوم', 'mn:td'), btn('🌆 دخول غدًا', 'mn:tm'), btn('📋 كشف وصول', 'mn:ar'));
        if (on('confirm')) b.push(btn('📄 إصدار تأكيد حجز', 'mn:cf'));
        if (on('statement')) b.push(btn('📊 كشف حساب', 'mn:st'), btn('💳 رصيد عميل', 'mn:rs'), btn('💰 أرصدة اليوم', 'mn:bd'), btn('💰 أرصدة غدًا', 'mn:bt'), btn('📆 أرصدة بتاريخ / حتى تاريخه', 'mn:ba'), btn('📅 أرصدة دخول خلال فترة', 'mn:br'));
        if (on('newbooking')) b.push(btn('🆕 تسجيل حجز جديد', 'mn:nb'));
        if (on('prices')) b.push(btn('✏️ تعديل حجز', 'mn:eb'), btn('💵 حجوزات بلا أسعار', 'mn:pr'));
        b.push(btn('🔑 صلاحياتي', 'mn:wh'), btn('❓ المساعدة', 'mn:hp'));
        const rows = []; for (let i = 0; i < b.length; i += 2) rows.push(b.slice(i, i + 2));
        return { send: [{ chat_id: chat, text: '📋 <b>القائمة الرئيسية</b>\nاختر أحد الأزرار أدناه للوصول السريع لأي أمر بدل كتابته يدويًا — نفس أوامر /help بالضبط.', reply_markup: kb(rows) }], keep: true };
      }
      if (['today', 'tomorrow', 'booking'].indexOf(name) < 0) return null;
      const u = await call('user', { uid }); if (!can(u, 'query')) return null;
      if (name === 'booking') { if (!u.cityAll) return null; return bookingCard(call, chat, u, arg, priv); }
      return ann(await arrivals(call, chat, riyadhIso(name === 'today' ? 0 : 1)), name === 'today' ? '🌅 دخول اليوم' : '🌆 دخول غدًا');
    }
    const sm = digits(text).replace(/\s+/g, ' ').match(/^(?:بحث عام|بحث|search)\s*[:：]?\s+([\s\S]+)$/i);
    if (sm) {
      const u = await call('user', { uid }); if (!can(u, 'query')) return null;
      const q = sm[1].trim(), res = await call('hb:search', { q });
      if (!res.total) return { send: [{ chat_id: chat, text: '🔍 <b>بحث:</b> ' + esc(q) + '\n\n❌ لا توجد حجوزات تطابق كل الكلمات المطلوبة.' }], keep: true };
      const RL = ['دبل', 'ثلاثي', 'رباعي', 'خماسي'], lines = ['🔍 <b>بحث:</b> ' + esc(q), '📊 النتائج: <b>' + res.total + '</b>' + (res.total > res.items.length ? (' — يُعرض أول ' + res.items.length) : ''), ''];
      res.items.forEach((b) => { const rt = (b.rooms || []).map((n, i) => (parseInt(n, 10) || 0) > 0 ? n + ' ' + RL[i] : '').filter(Boolean).join(' · ') || '—';
        lines.push(cityIcon(b.city) + ' <code>' + esc(b.innerRef || '—') + '</code> · 🏨 ' + esc(b.hotelRef || '—') + ' · ' + esc(b.client) + ' · ' + esc(b.hotel) + ' · 🤝 ' + esc(b.supplier || '—') + ' · 🛏 ' + esc(rt) + ' · ' + esc(b.checkIn) + '→' + esc(b.checkOut) + (b.status ? (' · ' + esc(b.status)) : '')); });
      lines.push('', '💡 أرسل الآن <b>رقم الحجز</b> (الداخلي أو رقم الفندق) لعرض بياناته كاملة.');
      return { send: [{ chat_id: chat, text: lines.join('\n') }], sess: { flow: 'askArg', data: { action: 'bk' } } };
    }
    // رقم حجز بعد نتائج بحث أجابها المحرك (جلسته عندنا)
    if (!/^\//.test(text) && text.length <= 40) {
      const ss = await call('sess_get', { chat, uid });
      if (ss && ss.flow === 'askArg' && ss.data && ss.data.action === 'bk' && text.length <= 40) {
        const u = await call('user', { uid }); if (!can(u, 'query') || !u.cityAll) return null;
        const r = await bookingCard(call, chat, u, text, priv); r.keep = false; r.sess = 'clear'; return r;
      }
    }
    const dm = digits(text).replace(/\s+/g, ' ').match(/^دخول\s*[:：]?\s+(.+)$/i);
    if (dm) {
      const iso = parseArDate(dm[1]); if (!iso) return null;
      const u = await call('user', { uid }); if (!can(u, 'query')) return null;
      return ann(await arrivals(call, chat, iso), '🌅 دخول ' + disp(iso));
    }
    const rg = digits(text).replace(/\s+/g, ' ').match(/^[اأإ]رصد[ةه]\s*[:：]?\s*من\s*[:：]?\s*(.+?)\s*(?:الى|إلى)\s*[:：]?\s*(.+)$/i);
    if (rg) {   // = tgCmdBalancesRangeDirect_
      const f = parseArDate(rg[1]), t = parseArDate(rg[2]); if (!f || !t) return null;
      const u = await call('user', { uid }); if (!can(u, 'statement')) return null;
      if (t < f) return { send: [{ chat_id: chat, text: '⚠️ تاريخ النهاية قبل تاريخ البداية — أعد الأمر.' }], keep: true };
      return ann(await balRange(call, chat, f, t), '📅 أرصدة الدخول من ' + disp(f) + ' إلى ' + disp(t));
    }
    const bd = digits(text).replace(/\s+/g, ' ').match(/^[اأإ]رصد[ةه]\s*[:：]?\s*(?:(اليوم|النهارده|النهاردة|غدا|غدًا|غداً|الغد|بكرة|بكره)|دخول\s*[:：]?\s+(.+))$/i);
    if (bd) {   // = tgCmdDayBalances_ / tgCmdArrivalsDayBalancesDirect_
      const iso = bd[1] ? riyadhIso(/اليوم|النهارد/.test(bd[1]) ? 0 : 1) : parseArDate(bd[2]); if (!iso) return null;
      const u = await call('user', { uid }); if (!can(u, 'statement')) return null;
      const lbl = bd[1] ? (/اليوم|النهارد/.test(bd[1]) ? 'اليوم' : 'غدًا') : '';
      return ann(askScope(chat, 'day', iso, bd[1] ? 'أرصدة أصحاب الدخول ' + lbl : 'أرصدة أصحاب الدخول يوم ' + disp(iso)), bd[1] ? '💰 أرصدة ' + lbl : '💰 أرصدة دخول ' + disp(iso));
    }
    const d = parseDirect(text);
    if (!d) return null;
    const u = await call('user', { uid }); if (!can(u, 'statement')) return null;
    if (d.kind === 'balAll') return ann(await balances(call, chat, '', 'both', false, true), '📚 أرصدة كل الحسابات');
    if (d.kind === 'balAsOf') {
      if (d.asOfRaw && !d.asOfIso) return null;   // رسالة «لم أفهم التاريخ» ⇒ Apps Script
      const label = d.scope === 'clients' ? 'أرصدة العملاء' : d.scope === 'suppliers' ? 'أرصدة الموردين' : 'أرصدة العملاء والموردين';
      return ann(await balances(call, chat, d.asOfIso || '', d.scope, false, false), '💰 ' + label + ' حتى ' + disp(d.asOfIso || riyadhIso(0)));
    }
    if (d.kind === 'balance') {
      if (!d.query) return null;
      const names = await call('names', {});
      const scored = (names || []).map((n) => ({ name: n, score: nameScore(d.query, n) })).filter((r) => r.score > 0).sort((a, b) => (b.score - a.score) || ((norm(b.name) === norm(d.query) ? 1 : 0) - (norm(a.name) === norm(d.query) ? 1 : 0)));   // التطابق التام يسبق تطابق الكلمات عند التعادل
      if (!scored.length) return { send: [{ chat_id: chat, text: '❌ لم أجد حسابًا باسم قريب من "' + esc(d.query) + '".' }], sess: null };
      const lbl = '💰 رصيد — ' + esc(d.query) + (d.asOfIso ? (' حتى ' + disp(d.asOfIso)) : '');
      const top = scored[0], second = scored[1];
      if (top.score >= 90 || !second || (top.score - second.score) >= 25) return ann(await card(call, chat, u, top.name, d.asOfIso || '', ''), lbl);
      const list = scored.slice(0, 6).map((m) => m.name), rows = list.map((n, i) => [btn(n, 'bl:pick:' + i)]);
      rows.push([btn('❌ إلغاء', 'cf:abort:1')]);
      return ann({ send: [{ chat_id: chat, text: '🤔 وجدت أكثر من اسم قريب من "' + esc(d.query) + '" — اختر المقصود:', reply_markup: kb(rows) }], sess: { flow: 'balpick', data: { names: list, asOf: d.asOfIso || '' } } }, lbl);
    }
    return null;
  }
  // أزرار: نملكها فقط لو آخر تفاعل لهذه المحادثة كان من المحرك (جلسته عندنا) — وإلا Apps Script
  const data = String(cb.data || ''), p = data.split(':'), pre = p[0], action = p[1] || '', arg = p.slice(2).join(':');
  if (pre === 'mn' && (action === 'bd' || action === 'bt')) {   // أزرار /menu: أرصدة اليوم/غدًا
    const u0 = await call('user', { uid }); if (!can(u0, 'statement')) return null;
    return Object.assign({ cb: { id: cb.id, text: '' } }, ann(askScope(chat, 'day', riyadhIso(action === 'bd' ? 0 : 1), 'أرصدة أصحاب الدخول ' + (action === 'bd' ? 'اليوم' : 'غدًا')), action === 'bd' ? '💰 أرصدة اليوم' : '💰 أرصدة غدًا'));
  }
  if (pre === 'bs' && action === 'go') {   // = tgCbBalanceScope_ (جلستنا فقط)
    const ss = await call('sess_get', { chat, uid }); if (!ss || ss.flow !== 'balscope' || !ss.data) return null;
    const u0 = await call('user', { uid }); if (!can(u0, 'statement')) return null;
    const only = ss.data.kind === 'day' ? await call('hb:arrparties', { day: ss.data.dayIso }) : null;
    return Object.assign({ cb: { id: cb.id, text: '⏳ جارِ الحساب...' } }, await balances(call, chat, ss.data.dayIso || '', arg || 'both', false, false, only));
  }
  if (pre === 'mn' && (action === 'td' || action === 'tm')) {   // أزرار /menu: دخول اليوم/غدًا (= tgCbMenu_ ⇒ tgCmdDay_)
    const u0 = await call('user', { uid }); if (!can(u0, 'query')) return null;
    return Object.assign({ cb: { id: cb.id, text: '' } }, ann(await arrivals(call, chat, riyadhIso(action === 'td' ? 0 : 1)), action === 'td' ? '🌅 دخول اليوم' : '🌆 دخول غدًا'));
  }
  if (!((pre === 'bl' && (action === 'pick' || action === 'show')) || (pre === 'bn' && action === 'st') || pre === 'ba2')) return null;
  const sess = await call('sess_get', { chat, uid }); if (!sess) return null;
  const u = await call('user', { uid }); if (!can(u, 'statement')) return null;
  const ok = (r) => Object.assign({ cb: { id: cb.id, text: '' } }, r);
  if (pre === 'bl' && action === 'pick') {
    if (sess.flow !== 'balpick' || !sess.data || !sess.data.names) return null;
    const name = sess.data.names[parseInt(arg, 10)]; if (!name) return { send: [], cb: { id: cb.id, text: '' }, sess: 'clear' };
    return ok(await card(call, chat, u, name, sess.data.asOf || '', ''));
  }
  if (pre === 'bl' && action === 'show') {
    if (sess.flow !== 'balctx' || !sess.data || !sess.data.client) return null;
    const bits = String(arg || '').split(':');
    return ok(await stmtText(call, chat, sess.data.client, bits[0], bits[1] || ''));
  }
  if (pre === 'bn') {
    if (sess.flow !== 'balnames' || !sess.data || !sess.data.names) return null;
    const pk = sess.data.names[parseInt(arg, 10)]; if (!pk) return null;
    return ok(await card(call, chat, u, pk.name, pk.asOf || sess.data.asOf || '', pk.role || ''));
  }
  if (pre === 'ba2') {
    if (sess.flow !== 'balnames') return null;
    const r = await balances(call, chat, (sess.data && sess.data.asOf) || '', 'both', action === 'zeros', action !== 'zeros');
    return Object.assign({ cb: { id: cb.id, text: '⏳ جارِ الحساب...' } }, r);
  }
  return null;
}

// ===== البوت الرئيسي (123): أزرار «تحركات/وصول اليوم/الغد» و/menu — نقل حرفي لـ sendTelegramArrivalAlerts_Custom_ / sendTelegramBookings_Custom_ / sendTelegramMenu_ =====
const userLabel = (f) => !f ? 'غير معروف' : f.username ? '@' + f.username : (((f.first_name || '') + ' ' + (f.last_name || '')).trim() || ('ID:' + f.id));
const reqTag = (f) => '👤 <b>طلب الأمر:</b> ' + esc(userLabel(f)) + '\n';
const dmy = (off) => { const iso = riyadhIso(off); return iso.slice(8, 10) + '/' + iso.slice(5, 7) + '/' + iso.slice(0, 4); };
function moveLabel(type) {
  type = String(type || '');
  let m = type.match(/^التوجه إلى (.+?) للمغادرة/); if (m) return 'مغادرة من ' + m[1];
  m = type.match(/^استقبال(?: وصول)? من (.+?) على رحلة/); if (m) return 'وصول ' + m[1];
  return /^التحرك من /.test(type) ? 'تحرك داخلي' : '';
}
export function nonoticeText(list, tag) {
  list = Array.isArray(list) ? list : [];
  let m = '⏰ <b>رحلات بلا إشعار وصول خلال 72 ساعة</b> 📋 العدد: (' + list.length + ')\n' + (tag || '') + '━━━━━━━━━━━━━━━━━━\n';
  if (!list.length) return m + '✅ كل الرحلات القريبة ليها إشعار وصول.';
  list.forEach((t, i) => { const dd = +t.days, when = dd === 0 ? 'النهارده' : dd === 1 ? 'بكرة' : 'بعد ' + dd + ' أيام';
    m += '🔹 <b>(' + (i + 1) + ') ' + esc(t.name) + '</b>\n🗓️ <b>السفر:</b> ' + esc(t.departDate || '—') + ' (' + when + ')\n🏢 <b>الشركة:</b> ' + esc(t.company || '—') + '  |  🤝 <b>الوكيل:</b> ' + esc(t.agent || '—') + '\n';
    if (i < list.length - 1) m += '▪️\n'; });
  return m;
}
const MAIN_MENU = { inline_keyboard: [[{ text: '🟢 تحركات اليوم', callback_data: 'moves_today' }, { text: '🔵 تحركات الغد', callback_data: 'moves_tomorrow' }],
  [{ text: '🛫 وصول اليوم', callback_data: 'arrival_today' }, { text: '🛬 وصول الغد', callback_data: 'arrival_tomorrow' }], [{ text: '📅 تحركات بتاريخ معيّن', callback_data: 'moves_bydate' }], [{ text: '⏰ رحلات بلا إشعار (72 ساعة)', callback_data: 'trips_nonotice' }],
  [{ text: '🔎 بحث عن معتمر', callback_data: 'srch_start' }], [{ text: '📱 تسجيل جوال مشرف', callback_data: 'supph_start' }], [{ text: '📑 اتفاقيات الإعاشة', callback_data: 'cc_start' }], [{ text: '✈️ مطابقة برنت الطيران', callback_data: 'flt_start' }]] };
// = _tgMainChatAllowed_ من خصائص البرنامج (P)
export function mainAllowed(P, chatId, from) {
  const id = String(chatId == null ? '' : chatId).trim(); if (!id) return false;
  const ok = {}, add = (v) => { v = String(v == null ? '' : v).trim().toLowerCase(); if (v) ok[v] = 1; };
  const J = (k) => { try { return JSON.parse(P[k] || 'null') || {}; } catch (e) { return {}; } };
  (J('TG_ALERT_CFG').groups || []).forEach((g) => add(g.chatId)); add(P.TELEGRAM_CHAT_ID);
  (J('TGBN_CFG').groups || []).forEach((g) => add(g.chatId)); const cc = J('TGCC_CFG'); (cc.groups || []).forEach((g) => add(g.chatId));
  String(P.TG_MAIN_EXTRA_CHATS || '').split(/[\s,،;]+/).map((x) => x.trim().replace(/^@/, '').toLowerCase()).filter(String).forEach(add);
  if (ok[id.toLowerCase()]) return true;
  if (from && Number(id) > 0) {
    if (ok[String(from.id)] || (from.username && ok[String(from.username).toLowerCase()])) return true;
    if (cc.enabled && !cc.acceptEveryone && (cc.allowedUsers || []).some((u) => u === String(from.id) || u === String(from.username || ''))) return true;
  }
  return false;
}
export async function mainHandle(upd, call, P) {
  const cb = upd && upd.callback_query, msg = upd && upd.message;
  if (cb) {
    const d = String(cb.data || '');
    if (d === 'moves_bydate' || d === 'mvq_cancel') {   // «تحركات بتاريخ معيّن»: جلسة بمفتاح خاص بالبوت الرئيسي (m:) كي لا تتصادم مع جلسات بوت الحجوزات بنفس المحادثة
      const chat0 = String(cb.message.chat.id), k = { chat: 'm:' + chat0, uid: String(cb.from.id) };
      if (d === 'mvq_cancel') { await call('sess_clear', k); return { send: [{ chat_id: chat0, text: '✔️ تم الإلغاء.' }], cb: { id: cb.id, text: '' }, keep: true }; }
      await call('sess_set', Object.assign({ flow: 'main:mvdate', data: {} }, k));
      return { send: [{ chat_id: chat0, text: '📅 اكتب <b>التاريخ</b> المطلوب معرفة تحركاته.\nيقبل الصيغة القصيرة مثل <code>12/9</code> (تُكمَّل السنة الحالية تلقائياً) أو الكاملة <code>12/9/2026</code>.', reply_markup: { inline_keyboard: [[{ text: '✖️ إلغاء', callback_data: 'mvq_cancel' }]] } }], cb: { id: cb.id, text: '' }, keep: true };
    }
    if (d === 'trips_nonotice') {   // (V4.817) رحلات سفرها خلال 72 ساعة بلا إشعار وصول (560: trip_nn_due — من غير المتعلّمة «بدون إشعار» واللي سافرت)
      const chatN = String(cb.message.chat.id), list = await call('main:nonotice', {});
      return { send: chunks(chatN, nonoticeText(list, reqTag(cb.from))), cb: { id: cb.id, text: '' }, keep: true };
    }
    if (['moves_today', 'moves_tomorrow', 'arrival_today', 'arrival_tomorrow'].indexOf(d) < 0) return null;
    const chat = String(cb.message.chat.id), off = /tomorrow$/.test(d) ? 1 : 0, day = dmy(off);
    if (/^moves/.test(d)) {
      const list = await call('main:moves', { day });
      let m = '🚌 <b>' + (off ? 'تحركات الغد' : 'تحركات اليوم') + ' (' + day + ')</b> 📋 العدد: (' + list.length + ')\n' + reqTag(cb.from) + '━━━━━━━━━━━━━━━━━━\n';
      if (!list.length) m += '⚪ لا توجد تحركات مجدولة لهذا اليوم.';
      else list.forEach((x, i) => { const l = moveLabel(x.movementType), t = l ? (l + ' : ' + x.movementType) : x.movementType;
        m += '🔹 <b>(' + (i + 1) + ') ' + t + '</b>\n🎫 <b>الإشعار:</b> <code>' + (x.bookingId || '—') + '</code>\n👥 <b>العميل:</b> ' + (x.client || '—') + '\n⏰ <b>الساعة:</b> ' + (x.movementTime || '—') + '\n🚌 <b>الباصات:</b> ' + (x.buses || '—') + '  |  🧑‍🤝‍🧑 <b>العدد:</b> ' + (x.count || '—') + ' معتمر\n🏢 <b>الشركة:</b> ' + (x.company || '—') + '\n🇸🇦 <b>الوكيل:</b> ' + (x.agent || '—') + '\n';
        if (i < list.length - 1) m += '▪️\n'; });
      return { send: chunks(chat, m), cb: { id: cb.id, text: '' }, keep: true };
    }
    const list = await call('main:arrivals', { day });
    let m = '🛬 <b>' + (off ? 'وصول الغد' : 'وصول اليوم') + ' (' + day + ')</b> 📋 العدد: (' + list.length + ')\n' + reqTag(cb.from) + '━━━━━━━━━━━━━━━━━━\n';
    if (!list.length) m += '⚪ لا توجد وصولات مجدولة لهذا اليوم.';
    else list.forEach((b, i) => { m += '🔹 <b>(' + (i + 1) + ') وصول معتمرين</b>\n🎫 <b>الإشعار:</b> <code>' + (b.id || '—') + '</code>\n👥 <b>العميل:</b> ' + (b.client || '—') + '\n⏰ <b>الساعة:</b> ' + (b.arrivalTime || '—') + '\n✈️ <b>الرحلة:</b> ' + (b.arrivalFlight || '—') + '\n🧑‍🤝‍🧑 <b>العدد:</b> ' + (b.count || '—') + ' معتمر\n🏢 <b>الشركة:</b> ' + (b.company || '—') + '\n🧑‍✈️ <b>المشرف:</b> ' + (b.supervisor || '—') + '\n';
      if (i < list.length - 1) m += '▪️\n'; });
    return { send: chunks(chat, m), cb: { id: cb.id, text: '' }, keep: true };
  }
  if (msg && typeof msg.text === 'string' && msg.from && msg.text.trim().length <= 20 && !/^\//.test(msg.text.trim())) {
    const k = { chat: 'm:' + String(msg.chat.id), uid: String(msg.from.id) }, ss = await call('sess_get', k);
    if (ss && ss.flow === 'main:mvdate') {
      const chat0 = String(msg.chat.id), day = shortDate(msg.text);
      if (!day) return { send: [{ chat_id: chat0, text: '⚠️ صيغة تاريخ غير صحيحة. اكتب مثل <code>12/9</code> أو <code>12/9/2026</code>، أو ألغِ الطلب.', reply_markup: { inline_keyboard: [[{ text: '✖️ إلغاء', callback_data: 'mvq_cancel' }]] } }], keep: true };
      await call('sess_clear', k);
      let tg = {}; try { tg = JSON.parse(P.NOTIF_TOGGLES || '{}') || {}; } catch (e) { tg = {}; }
      if (tg.tg_movements === false) return { send: [{ chat_id: chat0, text: '⛔ إرسال التحركات معطَّل من «مركز التنبيهات» بإعدادات البرنامج.' }], keep: true };
      const list = await call('main:moves', { day, all: true });
      let m = '🚌 <b>تحركات بتاريخ (' + day + ')</b> 📋 العدد: (' + list.length + ')\n' + reqTag(msg.from) + '━━━━━━━━━━━━━━━━━━\n';
      if (!list.length) m += '⚪ لا توجد تحركات مسجَّلة في هذا التاريخ.';
      else list.forEach((x, i) => { const l = moveLabel(x.movementType), t = l ? (l + ' : ' + x.movementType) : x.movementType;
        m += '🔹 <b>(' + (i + 1) + ') ' + t + '</b>\n🎫 <b>الإشعار:</b> <code>' + (x.bookingId || '—') + '</code>\n👥 <b>العميل:</b> ' + (x.client || '—') + '\n⏰ <b>الساعة:</b> ' + (x.movementTime || '—') + '\n🚌 <b>الباصات:</b> ' + (x.buses || '—') + '  |  🧑‍🤝‍🧑 <b>العدد:</b> ' + (x.count || '—') + ' معتمر\n🏢 <b>الشركة:</b> ' + (x.company || '—') + '\n🇸🇦 <b>الوكيل:</b> ' + (x.agent || '—') + '\n';
        if (i < list.length - 1) m += '▪️\n'; });
      return { send: chunks(chat0, m), keep: true };
    }
  }
  if (msg && typeof msg.text === 'string') {
    const cmd = msg.text.trim().split('@')[0];
    if (cmd !== '/menu' && cmd !== '/start') return null;
    if (!mainAllowed(P, msg.chat.id, msg.from)) return null;   // رسالة الرفض ⇒ Apps Script
    return { send: [{ chat_id: String(msg.chat.id), text: '🕋 <b>نظام الاستعلام اللحظي لعمليات العمرة</b>\nإختر من الأزرار التفاعلية أدناه لعرض الجدول المطلوب مباشرة من الجوجل شيت:', reply_markup: MAIN_MENU }], keep: true };
  }
  return null;
}
// = _tgMoveParseShortOrFullDate_
function shortDate(v) {
  v = digits(String(v || '').trim()).replace(/[\-.]/g, '/');
  let m = v.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/), dd, mm, yy;
  if (m) { dd = +m[1]; mm = +m[2]; yy = +m[3]; if (m[3].length === 2) yy += 2000; }
  else { m = v.match(/^(\d{1,2})\/(\d{1,2})$/); if (!m) return null; dd = +m[1]; mm = +m[2]; yy = +riyadhIso(0).slice(0, 4); }
  if (dd < 1 || dd > 31 || mm < 1 || mm > 12 || yy < 2020 || yy > 2100) return null;
  const dt = new Date(Date.UTC(yy, mm - 1, dd)); if (dt.getUTCDate() !== dd || dt.getUTCMonth() !== mm - 1) return null;
  return String(dd).padStart(2, '0') + '/' + String(mm).padStart(2, '0') + '/' + yy;
}
// تليجرام يقبل 4096 حرفاً للرسالة — تقسيم على حدود البنود (Apps Script كان يرسلها كاملة فتُرفض لو طالت)
function chunks(chat, text) {
  if (text.length <= 4000) return [{ chat_id: chat, text }];
  const parts = text.split('▪️\n'), out = []; let cur = '';
  parts.forEach((p) => { if ((cur + p).length > 3900 && cur) { out.push({ chat_id: chat, text: cur }); cur = ''; } cur += (cur ? '▪️\n' : '') + p; });
  if (cur) out.push({ chat_id: chat, text: cur });
  return out;
}

// ===== تنبيهات بوت الحسابات (125) — نقل _glBotFmt_ / _glBotHead_ / _glBotLinesTxt_ / _glBotGroups_ / _glBotBase_ / _glAmtTxt_ =====
const GLB_EVENTS_DEF = { vch_new: true, entry_edit: true, entry_void: true, cd_new: true, stmt: false, cs_fix_daily: true, custody_err: true, eu_pkg: true, eu_req: true, eu_daily: true, bm_alert: true, bm_done: true, bm_bal: true, cs_row: true, cs_orphan: true, cs_recon: true, einv_doc: true };   // (744) einv_doc: فاتورة/إشعار إلكتروني وارد أو صادر
function glbGroups(p) {
  const by = {}, order = [];
  (p.ls || []).forEach((l) => { const k = String(l[1]); if (!by[k]) { by[k] = { name: k, parts: [], tag: '', dr: 0, cr: 0, ok: true }; order.push(k); }
    const g = by[k], b = l[3] === 'EGP' ? +l[2] : (+l[6] ? +l[2] * +l[6] : NaN);
    if (isNaN(b)) g.ok = false; else if (l[0] === 'م') g.dr += b; else g.cr += b;
    g.parts.push(l); if (!g.tag && l[5]) g.tag = String(l[5]); });
  return order.map((k) => by[k]);
}
function glbLines(p) {
  const curL = { EGP: 'جنيه', SAR: 'ريال', USD: 'دولار' };
  if (!p.ls || !p.ls.length) return '';
  return '\n━━━━━━━━━━━━\n' + glbGroups(p).map((g) => { const hasD = g.parts.some((l) => l[0] === 'م'), hasC = g.parts.some((l) => l[0] !== 'م');
    return (hasD && hasC ? '🔁 ' : hasD ? '🟢 ' : '🔴 ') + '<b>' + esc(g.name) + '</b>: ' + g.parts.map((l) => (l[0] === 'م' ? 'مدين ' : 'دائن ') + glFmt(l[2]) + ' ' + (curL[l[3]] || l[3]) + (l[6] ? ' <i>(سعر ' + l[6] + ')</i>' : '')).join(' · ') + (g.tag && g.tag !== g.name ? ' · 🏷️ ' + esc(g.tag) : '');
  }).join('\n') + (p.lsN > p.ls.length ? '\n… و' + (p.lsN - p.ls.length) + ' سطر آخر' : '');
}
// (583) مصدر القيد + الدافع (الدائن صافي) والمستلم (المدين صافي) — محسوبين في القاعدة من غير فرق العملة · بيظهر بس لو القاعدة بعتت src (مفتاح p2.tg_pay_src)
function glbWho(p) {
  if (!p.src) return '';
  const w = p.who || {};
  return '\n📌 المصدر: ' + esc(p.src) + (w.payer ? '\n📤 الدافع: <b>' + esc(w.payer) + '</b>' : '') + (w.recv ? '\n📥 المستلم: <b>' + esc(w.recv) + '</b>' : '');
}
function glbBase(p) {
  const b = +p.base || 0; if (!b || !p.ls || (p.lsN && p.lsN > p.ls.length)) return b;
  let cut = 0; glbGroups(p).forEach((g) => { if (g.ok && g.dr > 0 && g.cr > 0) cut += Math.min(g.dr, g.cr); });
  const r = b - cut; return r > b * 0.05 ? Math.round(r * 100) / 100 : b;
}
const glbAmt = (p) => { const by = {}, lbl = { EGP: 'جنيه', SAR: 'ريال', USD: 'دولار' }; (p.ls || []).forEach((l) => { if (l[0] === 'م') by[l[3] || 'EGP'] = Math.round(((by[l[3] || 'EGP'] || 0) + +l[2]) * 100) / 100; });
  return ['EGP', 'SAR', 'USD'].filter((c) => by[c]).map((c) => glFmt(by[c]) + ' ' + lbl[c]).join(' + ') || '0'; };
const cairoStamp = (d) => { const x = new Date(new Date(d || Date.now()).getTime() + 2 * 3600000), p = (n) => String(n).padStart(2, '0');   // = _glNow_ (توقيت القاهرة)
  return p(x.getUTCDate()) + '/' + p(x.getUTCMonth() + 1) + '/' + x.getUTCFullYear() + ' ' + p(x.getUTCHours()) + ':' + p(x.getUTCMinutes()) + ':' + p(x.getUTCSeconds()); };
// يرجع null لو الحدث معطّل بإعدادات البوت (يُعلَّم منجزاً بلا إرسال)
const EU_ST = { approved: '✅ معتمدة', pending: '⏳ قيد المراجعة', rejected: '❌ مرفوضة', notsend: '📝 لم تُرسل', 'not send': '📝 لم تُرسل', 'not sent': '📝 لم تُرسل', sent: '📤 مُرسلة' };
const euSt = (s) => EU_ST[String(s || '').toLowerCase()] || esc(s || '—');
const euDt = (s) => { const m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? (+m[3]) + '/' + (+m[2]) : esc(s || '—'); };
export function euAlertText(t, p) {
  p = p || {};
  if (t === 'eu_pkg') return (p.new ? '🆕 <b>رحلة جديدة على البوابة</b>' : '🕋 <b>تغيّر حالة رحلة على البوابة</b>') + ' — ' + esc(p.co) +
    '\n✈️ ' + esc(p.name || '') + ' · رقم <b>' + esc(p.id) + '</b>' + (p.file ? ' · ملف ' + esc(p.file) : '') + (p.vip ? ' · VIP' : '') +
    '\n🔁 ' + (p.new ? '' : euSt(p.from) + ' ⬅️ ') + '<b>' + euSt(p.to) + '</b>' +
    '\n📅 سفر ' + euDt(p.dep) + ' · عودة ' + euDt(p.ret) + (p.pax ? ' · 👥 ' + (+p.pax) : '');
  if (t === 'eu_req') return '💳 <b>طلب إضافة رصيد على البوابة</b> — ' + esc(p.co) + '\n🧾 إيصال <b>' + esc(p.no || '—') + '</b> · ' + euDt(p.date) + (p.amount ? ' · 💰 ' + glFmt(+p.amount) + ' ج' : '') +
    '\n🔁 ' + (p.new ? '' : euSt(p.from) + ' ⬅️ ') + '<b>' + euSt(p.to) + '</b>' + (p.reason ? '\n❓ ' + esc(p.reason) : '');
  if (t === 'eu_daily') {
    const L = (p.cos || []).map((c) => '🏢 <b>' + esc(c.co) + '</b>' +
      '\n   💳 الرصيد: <b>' + (c.bal == null ? '—' : glFmt(+c.bal)) + '</b> ج · 🕋 جوه المملكة: ' + (+c.ksa || 0) + ' معتمر / ' + (+c.ksap || 0) + ' رحلة' +
      '\n   📅 أول مغادرة متاحة: <b>' + (c.fa ? euDt(c.fa) : '—') + '</b>' + (c.cap != null ? ' (سعة ' + (+c.cap) + ')' : '') + (c.pct != null ? ' · نسبة العودة ' + c.pct + '%' : '') +
      ((+c.ret0 || +c.ret1 || +c.dep0 || +c.dep1) ? '\n   🛬 راجعين: النهارده ' + (+c.ret0) + ' · بكرة ' + (+c.ret1) + ' — 🛫 مسافرين: النهارده ' + (+c.dep0) + ' · بكرة ' + (+c.dep1) : '') +
      ((+c.pend || +c.rej) ? '\n   ⏳ قيد المراجعة: ' + (+c.pend) + (+c.rej ? ' · ❌ مرفوضة (لسه ما سافرتش): ' + (+c.rej) : '') : ''));
    return '☀️ <b>ملخص بوابة العمرة — ' + esc(p.day || '') + '</b>\n━━━━━━━━━━━━\n' + L.join('\n\n') + '\n━━━━━━━━━━━━\n<i>التفاصيل: البرنامج ← بوابة العمرة ← «🏁 مقارنة الشركات»</i>';
  }
  return null;
}
export function glAlertText(kind, p, cfg) {
  const t = String(kind || '').replace(/^bot:/, ''); p = Object.assign({}, p || {});
  const ev = Object.assign({}, GLB_EVENTS_DEF, (cfg && cfg.events) || {});
  if (!cfg || !cfg.enabled || !String(cfg.chatId || '').trim() || !ev[t]) return null;
  if (t === 'vch_new' && +cfg.minAmount && (+p.base || 0) < +cfg.minAmount) return null;
  // 💼 (V4.624) حركة جديدة سجّلها مسؤول العهدة بصفحة العهدة — بانتظار تحديد الطرف المقابل والاعتماد من المحاسب
  if (t === 'cd_new') return '💼 <b>حركة عهدة جديدة — بانتظار الطرف المقابل</b>\n🗂 العهدة: <b>' + esc(p.desk || p.acc || '—') + '</b>\n📅 ' + esc(p.date || '—') +
    '\n' + (+p.in > 0 ? '⬇️ وارد: <b>' + glFmt(+p.in) : '⬆️ منصرف: <b>' + glFmt(+p.out)) + ' ' + esc(({ EGP: 'جنيه', SAR: 'ريال', USD: 'دولار' })[p.cur] || p.cur || '') + '</b>' +
    (p.desc ? '\n📝 ' + esc(p.desc) : '') + (p.party ? '\n👥 الطرف المقابل (كتبه المسؤول): ' + esc(p.party) : '') +
    '\n━━━━━━━━━━━━\n👤 ' + esc(p.by || '') + ' · 🕒 ' + esc(cairoStamp(p.at)) + '\n<i>للاعتماد: البرنامج ← الحسابات العامة ← شريط «صفوف بصفحات العهد» ← مراجعة</i>';
  // (454 · V4.748) ملخص يومي لمعالجة شيتات العهد تلقائياً (تم · كان هيتلغى في وضع التجربة · محتاج قرار)
  if (t === 'cs_fix_daily') {
    const L = { relink: 'ربط بصف', clear: 'مسح رقم قديم', release: 'تحرير', void: 'إلغاء', link: 'ربط يدوي', kept: 'إبقاء' }, A = p.acts || {};
    return '<b>معالجة شيتات العهد تلقائياً — ملخص ' + esc(p.day || '') + '</b>\n✅ تم: <b>' + (+p.done || 0) + '</b>' +
      (Object.keys(A).length ? ' (' + Object.keys(A).map((k) => esc(L[k] || k) + ' ' + A[k]).join(' · ') + ')' : '') +
      (+p.wv ? '\n⏸ كان هيتلغى (وضع التجربة): <b>' + p.wv + '</b>' + ((p.wvl || []).length ? '\n' + p.wvl.slice(0, 10).map((x) => '▫️ ' + esc(x)).join('\n') : '') : '') +
      (+p.keep ? '\n⚠️ محتاج قرار: <b>' + p.keep + '</b>' + ((p.kpl || []).length ? ' — ' + p.kpl.slice(0, 8).map(esc).join(' · ') : '') : '') +
      '\n<i>المراجعة: الحسابات العامة ← شيت العهدة ← «قيود بلا صف»</i>';
  }
  // 👜 (572 · V4.826) صفوف عهدة ناقصة — النص البسيط (= _glBotFmt_ 'custody_err')؛ الرسائل بالأزرار من glCsxMsgs
  if (t === 'custody_err') return '👜 <b>عهدة تحتاج مراجعة</b> — ' + esc(p.name) + '\n' + p.n + ' صف بالشيت لم يُقيَّد (حساب غير معروف أو بيانات ناقصة) — راجعها من شاشة العهد.';
  // 🕋 (593 · V4.844) بوابة العمرة: تغيّر حالة رحلة / طلب إضافة رصيد / ملخص الصبح
  if (t === 'eu_pkg' || t === 'eu_req' || t === 'eu_daily') return euAlertText(t, p);
  // 📨 (744 · V4.924) فاتورة إلكترونية / إشعار دائن / إشعار مدين — 📥 واردة (شركتنا المستلم) أو 📤 صادرة (إرسالنا اتقبل / بقت صالحة في المزامنة) — نفس نص الجرس
  //   التوجيه (679): payload.nrk = einv_in | einv_out ⇒ index.ts بيقرأ cfg.nr[nrk] (مقفول/جرس بس ⇒ مفيش تليجرام · جروب تاني ⇒ هناك)
  if (t === 'einv_doc') {
    const TY = { I: 'فاتورة', C: 'إشعار دائن', D: 'إشعار مدين' }, ty = String(p.ty || '').toUpperCase(), tyn = TY[ty] || (p.ty ? String(p.ty) : 'مستند'), fem = tyn === 'فاتورة', inn = p.dir === 'in';
    const ST = { valid: 'صالحة ✅', invalid: 'غير صالحة ❌', submitted: 'مُرسلة (قيد التحقق)', cancelled: 'ملغاة', rejected: 'مرفوضة', accepted: 'مقبولة على البوابة (قيد التحقق)' }, stn = ST[String(p.st || '').toLowerCase()] || esc(p.st || '—');
    const who = (o, d) => o && (o.nm || o.rin) ? '<b>' + esc(o.nm || d || 'غير محدد') + '</b>' + (o.rin ? ' (<code>' + esc(o.rin) + '</code>)' : '') : '';
    const dt = (d) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(d || '')); return m ? m[3] + '/' + m[2] + '/' + m[1] : ''; };
    const amt = p.total != null && p.total !== '' && !isNaN(+p.total) ? glFmt(+p.total) + ' ' + esc(p.cur || 'EGP') : '';
    const head = (inn ? '📥 ' : '📤 ') + '<b>' + tyn + (fem ? ' إلكترونية' : ' إلكتروني') + (inn ? (fem ? ' واردة' : ' وارد') : (fem ? ' صادرة' : ' صادر')) + '</b>' + (p.env === 'preprod' ? ' <i>(بيئة تجريبية)</i>' : '') + ' — ' + (who(p.co, 'شركتنا') || 'شركتنا');
    const L = [p.iid ? '🔢 رقم <b>' + esc(p.iid) + '</b>' : '', amt ? '💰 ' + amt : '', dt(p.issued) ? '📅 ' + dt(p.issued) : '', '🚦 ' + stn].filter(Boolean).join(' · ');
    return head + (who(p.cp) ? '\n' + (inn ? '👤 من: ' : '👤 إلى: ') + who(p.cp) : '') + '\n' + L +
      '\n<i>الفاتورة الإلكترونية ← ' + (inn ? 'المستلمة' : 'المصدرة') + (p.uuid ? ' · <code>' + esc(String(p.uuid).slice(0, 12)) + '…</code>' : '') + '</i>';
  }
  // 🧾 (740 · V4.922) شيت الخزينة/البنك: صفوف اتمسحت · تعديل في مبلغ/تاريخ · دفعة ناقصة (mass) · دفعة كبيرة (big — أكتر من حد السجل) — رسالة واحدة للدفعة
  if (t === 'cs_row') {
    const R = Array.isArray(p.rows) ? p.rows : [], Mo = Array.isArray(p.mods) ? p.mods : [], nm = esc(p.name || p.code || '—'), cd = ' (' + esc(p.code) + ')';
    const head = p.mass ? '⚠️ <b>اختفاء صفوف كتير من شيت ' + nm + '</b>' + cd + '\nصفوف البيانات كانت <b>' + (+p.o || 0) + '</b> وبقت <b>' + (+p.n || 0) + '</b>' +
        ' — ممكن مسح جماعي أو مشكلة في الموصل. نسخة الشيت قبلها محفوظة في السجل.' + (p.over ? ' (الفرق أكبر من حد المقارنة ⇒ من غير تفاصيل الصفوف)' : '')
      : p.big ? '📚 <b>تغيير كبير في شيت ' + nm + '</b>' + cd + ' — اتمسح ' + (+p.del || 0) + ' صف واتعدّل ' + (+p.mod || 0) + ' في دفعة واحدة (السجل فيه أول جزء بس)'
      : +p.del ? '🗑️ <b>اتمسح ' + (+p.del) + ' صف من شيت ' + nm + '</b>' + cd
      : '✏️ <b>تعديل مبلغ/تاريخ في شيت ' + nm + '</b>' + cd;
    const L = R.slice(0, 30).map((x) => '▫️ صف ' + (+x.r || '?') + ': ' + esc(x.t || '—')).join('\n');
    const M = Mo.slice(0, 30).map((x) => '✏️ صف ' + (+x.r || '?') + ': ' + esc(x.t || '—') + '\n    ⬅️ ' + esc(x.t2 || '—')).join('\n');
    return head + (L ? '\n' + L : '') + (+p.del > R.length && R.length ? '\n… و' + (+p.del - R.length) + ' صف كمان' : '') +
      (M ? '\n' + M : '') + (+p.modm > Mo.length && Mo.length ? '\n… و' + (+p.modm - Mo.length) + ' تعديل كمان' : '') +
      (!p.big && +p.mod > (+p.modm || 0) ? '\n📝 واتعدّل ' + (+p.mod - (+p.modm || 0)) + ' صف في بيانات تانية (من غير المبلغ/التاريخ)' : '') +
      '\n━━━━━━━━━━━━\n👤 ' + esc(p.who || 'غير محدد') + (p.at ? ' · 🕒 ' + esc(cairoStamp(p.at)) : '') + '\n<i>التفاصيل: الحسابات العامة ← الخزينة/البنوك ← 📜 سجل تعديلات الشيت</i>';
  }
  // 👻 (741 · V4.922) قيود بلا صف: قيد مسجّل من شيت الخزينة/البنك وصفه اتمسح من الشيت (بعد مهلة 30 د) — رسالة واحدة للشيت
  if (t === 'cs_orphan') {
    if (p.mass) return '⚠️ <b>تغيير كبير في شيت ' + esc(p.name || p.code || '—') + '</b> (' + esc(p.code) + ')\n' +
      '<b>' + (+p.n || 0) + '</b> قيد في البرنامج مش لاقيين رقمهم في الشيت' + (+p.o && +p.r < +p.o ? ' — وصفوف الشيت قلّت من ' + (+p.o) + ' لـ ' + (+p.r) : '') +
      '\nممكن صورة الشيت ناقصة، أو تاب جديد، أو مسح جماعي — ما اتسجلوش واحد واحد. راجع الشيت والموصل (والرسالة دي مرة في اليوم بالكتير).' +
      '\n━━━━━━━━━━━━\n<i>المراجعة: الحسابات العامة ← الخزينة/البنوك ← 📜 سجل تعديلات الشيت</i>';
    const I = Array.isArray(p.items) ? p.items : [], CU = { EGP: 'ج', SAR: 'ر', USD: '$' };
    const amt = (a) => Object.keys(a || {}).map((c) => { const v = +a[c] || 0; return (v >= 0 ? '⬇️ وارد ' : '⬆️ صادر ') + glFmt(Math.abs(v)) + ' ' + esc(CU[c] || c); }).join(' + ') || '—';
    const dt = (d) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(d || '')); return m ? m[3] + '/' + m[2] + '/' + m[1] : esc(d || '—'); };
    const L = I.slice(0, 10).map((x) => (x.rm ? '⏰ ' : x.nq ? '✍️ ' : '▫️ ') + '<b>' + esc(x.id) + '</b> · ' + dt(x.d) + ' · ' + amt(x.a) + (x.t ? '\n    📝 ' + esc(x.t) : '') +
      '\n    📍 ' + esc(x.h || 'مكانه في الشيت مش معروف') + (x.rm ? ' — <i>تذكير: الصف لسه ما رجعش</i>' : ''));
    return '👻 <b>قيود في البرنامج صفها مش موجود في شيت ' + esc(p.name || p.code || '—') + '</b> (' + esc(p.code) + ')\n' +
      'الرصيد في البرنامج هيختلف عن الشيت لحد ما الصف يرجع أو القيد يتلغى.\n' + L.join('\n') +
      (+p.n > I.length && I.length ? '\n… و' + (+p.n - I.length) + ' قيد كمان' : '') +
      '\n━━━━━━━━━━━━\n<i>المراجعة: الحسابات العامة ← الخزينة/البنوك ← «⚠️ قيود بلا صف» (إلغاء القيد / الصف هيترجع)</i>';
  }
  // 🧮 (741 · V4.922) المطابقة الليلية: رصيد الشيت ≠ رصيد البرنامج — الفرق فين (اليوم + القيد/الصف)
  if (t === 'cs_recon') {
    const CU = { EGP: 'ج', SAR: 'ر', USD: '$' }, f = (o, sg) => Object.keys(o || {}).map((c) => (sg && +o[c] > 0 ? '+' : '') + glFmt(+o[c]) + ' ' + esc(CU[c] || c)).join(' · ') || '0';
    const K = { L: 'مبلغ الصف غير القيد', S: 'صف مالوش قيد', G: 'قيد مالوش صف' };
    const D = (Array.isArray(p.days) ? p.days : []).slice(0, 5).map((d) => '📅 <b>' + esc(d.d || 'من غير تاريخ') + '</b>: الفرق ' + f(d.df, true) +
      (Array.isArray(d.it) ? d.it.slice(0, 5).map((i) => '\n    ▫️ ' + esc(K[i.k] || i.k) + ': ' +
        (i.k !== 'S' ? 'القيد <b>' + esc(i.id) + '</b>' : '') + (Array.isArray(i.r) && i.r.length ? (i.k !== 'S' ? ' · ' : '') + 'الصف ' + i.r.slice(0, 3).map((r) => +r).join('، ') : '') +
        (i.s != null ? ' · الشيت ' + glFmt(+i.s) : '') + (i.g != null ? ' · البرنامج ' + glFmt(+i.g) : '') + (i.t ? ' — ' + esc(String(i.t).slice(0, 60)) : '')).join('') : '') +
      (+d.n > Math.min(5, (d.it || []).length) ? '\n    … و' + (+d.n - Math.min(5, (d.it || []).length)) + ' كمان' : ''));
    return '🧮 <b>مطابقة شيت ' + esc(p.name || p.code || '—') + '</b> (' + esc(p.code) + ') — ' + esc(p.day || '') +
      '\n📄 رصيد الشيت: ' + f(p.sheet) + '\n💻 البرنامج: ' + f(p.gl) + '\n⚖️ الفرق (الشيت − البرنامج): <b>' + f(p.diff, true) + '</b>' +
      (p.open && Object.keys(p.open).length ? '\n📦 منه قبل صف البداية ' + esc(p.sr || '') + ' (صفوف قديمة): ' + f(p.open, true) : '') +
      (D.length ? '\n' + D.join('\n') : '') + (+p.nd > D.length && D.length ? '\n… و' + (+p.nd - D.length) + ' يوم كمان' : '') +
      '\n━━━━━━━━━━━━\n<i>التفاصيل: الحسابات العامة ← الخزينة/البنوك ← «🧮 مطابقة الشيت»</i>';
  }
  // 🏦 (611) بنك مصر — استكشاف قراءة فقط اتوقف (reCAPTCHA / OTP / صفحة مش متوقعة / كلمة مرور) أو فشل. من غير أي قيمة.
  if (t === 'bm_alert') {
    const W = { captcha: 'ظهر reCAPTCHA', otp: 'البنك طلب رمز OTP', login_failed: 'الدخول اترفض', unexpected: 'صفحة مش متوقعة', timeout: 'المهلة خلصت', error: 'خطأ في السكربت', crash: 'الـworkflow وقف', logout_unverified: 'الخروج ما اتأكدش', 'no-cred': 'بيانات الدخول مش متاحة', 'bad-base': 'رابط صفحة الدخول', read_failed: 'قراءة الأرصدة فشلت', store_failed: 'تخزين الأرصدة فشل', 'no-rows': 'مفيش حسابات اتقرت', 'no-cif': 'رقم العميل (cif) مش ظاهر', guard: 'الحارس منع نداء',
      // (761 · مراجعة 733) أسباب مهمة التحويل
      'submit-off': 'التقديم الفعلي مقفول (p2)', 'submit-off-env': 'التقديم مقفول من إعداد GitHub', 'submit-endpoint-unknown': 'مسار التقديم في البنك لسه مش متسجّل', 'submit-endpoint-bad': 'مسار التقديم مش مقبول',
      'otp-timeout': 'رمز OTP ما وصلش في المهلة', 'otp-format': 'رمز OTP شكله غلط', 'benef-not-in-bank': 'المستفيد مش موجود في البنك', 'no-maker': 'بيانات مستخدم Maker مش متاحة', 'leak-guard': 'حارس التسريب منع التقرير', unknown: 'التقديم اتبعت ومش معروف اتنفذ ولا لأ — راجع البنك قبل أي إعادة' };
    const K = { login: 'اختبار الدخول', explore: 'الاستكشاف', balance: 'قراءة الأرصدة', transfer: 'التحويل / تحديث المستفيدين' };   // (761) transfer كانت بتطلع «الاستكشاف»
    return '🏦 <b>بنك مصر — ' + (K[p.kind] || 'الاستكشاف') + ' ' + (p.st === 'stopped' ? 'اتوقف' : 'فشل') + '</b> · مهمة #' + esc(p.job) +
      '\n❓ ' + esc((p.stop === 'error' && /الدخول: error/.test(String(p.sum || '')) ? 'موقع البنك ما فتحش أو ما ردّش وقت الدخول' : '') || W[p.stop] || W[p.err] || p.stop || p.err || '—') + (p.sum ? '\n📝 ' + esc(p.sum) : '') +
      '\n<i>مفيش إعادة محاولة تلقائية. التفاصيل: الإعدادات ← بنك مصر</i>';
  }
  // ✅ (923 · V5.001) مزامنة بنك طلبها مستخدم خلصت بنجاح (آخر 4 أرقام بس)
  if (t === 'bm_done') {
    const A = Array.isArray(p.acc) ? p.acc : [], s = Math.max(0, +p.sec || 0), n = +p.n || 0;
    return '✅ <b>تمت مزامنة ' + esc(p.label || 'بنك مصر') + '</b>' + (s ? ' · ' + (s < 60 ? s + ' ث' : Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0') + ' د') : '') +
      A.slice(0, 15).map((a) => '\n• ***' + esc(a.tail || '----') + ' ' + esc(a.cur || '') + ': <b>' + (a.total == null ? '—' : glFmt(+a.total)) + '</b>').join('') +
      (A.length > 15 ? '\n… و' + (A.length - 15) + ' حساب كمان' : '') + '\n' + (n > 0 ? '🔔 تغيّر رصيد ' + n + ' من الحسابات' : 'لم يتغيّر أي رصيد');
  }
  // 🏦 (614) بنك مصر — تغيّر رصيد حساب (قراءة دورية). من غير أرقام حسابات كاملة (آخر 4 بس).
  if (t === 'bm_bal') {
    const acc = Array.isArray(p.acc) ? p.acc : [];
    // (637 · طلب المالك 15/12) اسم الشركة من الإعدادات (label) زي تنبيه الجرس 628: «🏦 الشركة ***1816 EGP: الرصيد كان … ⇐ وأصبح … (−…)»
    // بيشتغل بس لو القاعدة بعتت label لكل حساب (مفتاح p2 bm_tg_label) — غير كده الشكل القديم زي ما هو.
    if (acc.length && acc.every((a) => a && a.label)) {
      const M = (v) => (v == null ? '—' : glFmt(+v));
      const L2 = acc.slice(0, 20).map((a) => { const d = +a.delta || 0;
        return '🏦 <b>' + esc(a.label) + '</b> ***' + esc(a.tail || '----') + ' ' + esc(a.cur || '') + ': الرصيد كان ' + M(a.old) + ' ⇐ وأصبح <b>' + M(a.total) + '</b> (' +
          (d >= 0 ? '+' : '−') + glFmt(Math.abs(d)) + ')' + (a.avail == null || +a.avail === +a.total ? '' : ' · متاح ' + glFmt(+a.avail)); });
      return L2.join('\n') + (acc.length > 20 ? '\n… و' + (acc.length - 20) + ' حساب كمان' : '') + '\n<i>المطابقة: الإعدادات ← بنك مصر — الأرصدة والمطابقة</i>';
    }
    const L = acc.slice(0, 20).map((a) => { const d = +a.delta || 0;
      return '💳 ••••' + esc(a.tail || '----') + ' (' + esc(a.cur || '') + '): ' + (d >= 0 ? '⬆️ +' : '⬇️ −') + glFmt(Math.abs(d)) +
        ' · الرصيد <b>' + (a.total == null ? '—' : glFmt(+a.total)) + '</b>' + (a.avail == null ? '' : ' · متاح ' + glFmt(+a.avail)); });
    return '🏦 <b>بنك مصر — تغيّر رصيد</b> (' + (+p.n || acc.length) + ' حساب)\n' + L.join('\n') +
      '\n<i>المطابقة: الإعدادات ← بنك مصر — الأرصدة والمطابقة</i>';
  }
  // 📒 (285) إصدار كشف حساب — كان يرسله Apps Script (_glBotFmt_ 'stmt')
  if (t === 'stmt') return '📒 <b>صدر كشف حساب</b> ' + esc(p.serial) + ' — ' + esc(p.name) + '\n' + esc(p.balances) + '\n👤 ' + esc(p.by) + ' · ' + esc(p.output);
  if (Array.isArray(p.parties)) p.parties = p.parties.join(' ← ');
  if (!p.amt) p.amt = glbAmt(p);
  const head = '\n📅 تاريخ القيد: <b>' + esc(p.date || '—') + '</b>' + (p.vno ? ' · 🔖 ' + esc(p.vno) : '') + (p.id ? ' · 🆔 ' + esc(p.id) : '') +
    '\n💰 ' + esc(p.amt) + (p.base ? ' <i>(المعادل ' + glFmt(glbBase(p)) + ' جنيه)</i>' : '') + '\n👥 ' + esc(p.parties) + glbWho(p) + (p.trip ? '\n🧳 الرحلة: ' + esc(p.trip) : '') + (p.desc ? '\n📝 ' + esc(p.desc) : '');
  const at = p.at ? cairoStamp(p.at) : '';
  // (567 · V4.823) تسجيل من الشاشة بانتظار الاعتماد (pend) ≠ اعتماده من الطابور (appr) — قبل كده الرسالتين بنفس العنوان
  if (t === 'vch_new' && p.pend) return '⏳ <b>' + esc(p.type || 'قيد') + ' بانتظار الاعتماد</b>' + head + glbLines(p) + '\n━━━━━━━━━━━━\n👤 سجّله: ' + esc(p.by) + (at ? ' · 🕒 ' + esc(at) : '');
  if (t === 'vch_new' && p.appr) return '✅ <b>اتعتمد ' + esc(p.type || 'قيد') + '</b>' + head + glbLines(p) + '\n━━━━━━━━━━━━\n👤 سجّله: ' + esc(p.maker || '—') + ' · ✅ اعتمده: ' + esc(p.by) + (at ? ' · 🕒 ' + esc(at) : '');
  if (t === 'vch_new') return '🧾 <b>' + esc(p.type || 'قيد') + ' جديد</b>' + head + glbLines(p) + '\n━━━━━━━━━━━━\n👤 ' + esc(p.by) + (at ? ' · 🕒 ' + esc(at) : '');
  if (t === 'entry_edit') return '✏️ <b>تعديل ' + esc(p.type || 'قيد') + ' مرحّل</b>' + head + glbLines(p) + '\n━━━━━━━━━━━━\n👤 ' + esc(p.by) + (at ? ' · 🕒 ' + esc(at) : '');
  if (t === 'entry_void') return '🗑️ <b>' + (p.deleted ? 'حذف' : 'إلغاء') + ' ' + esc(p.type || 'قيد') + '</b>' + head + (p.reason ? '\n❓ السبب: ' + esc(p.reason) : '') + glbLines(p) + '\n━━━━━━━━━━━━\n👤 ' + esc(p.by) + ' · 🕒 ' + esc(cairoStamp());
  return null;
}

// 👜 (572 · V4.826) = _glBotCsxAlert_ + _glBotCsxRowMsg_ (Accounts.gs): رسالة لكل صف بأزرار الاقتراحات + «حساب آخر» + «اعتماد الكل» بآخر رسالة
//   نفس callback_data بالظبط (gl:cs:CODE:ROW:ACC · gl:csall:CODE) ⇒ نفس معالجات الأزرار. null = الحدث معطّل
// ⏳ (767 · mig936) «تغيير على قيد مسجَّل ينتظر الاعتماد» من Edge بدل Apps Script (= _glBotPendAlert_ + _glBotPendKb_): رسالة لكل مفتاح بأزرار
//   gl:ap / gl:rj / gl:pd + بصمة _glPendHash_ (djb2 مزدوج، أول 12 حرف) — الضغطة نفسها لسه بتتمرّر لـ Apps Script (الدفعة 5).
//   سطور «السبب» جاية جاهزة من القاعدة (payload.why = {مفتاح: [سطور 🧾/➕/➖]}، أول 5). الحدث مقفول في الإعدادات (events.pending افتراضياً false) ⇒ null.
export function glPendHash(k) {
  const s = String(k); let h1 = 5381, h2 = 52711;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); h1 = ((h1 << 5) + h1 + c) | 0; h2 = ((h2 << 5) + h2 ^ c) | 0; }
  return ((h1 >>> 0).toString(36) + (h2 >>> 0).toString(36)).slice(0, 12);
}
export function glPendMsgs(p, cfg) {
  p = p || {};
  const ev = Object.assign({}, GLB_EVENTS_DEF, (cfg && cfg.events) || {});
  if (!cfg || !cfg.enabled || !String(cfg.chatId || '').trim() || !ev.pending) return null;
  const keys = Array.isArray(p.keys) ? p.keys.map(String) : [], items = Array.isArray(p.items) ? p.items : [], why = (p.why && typeof p.why === 'object') ? p.why : {};
  if (!keys.length) return null;
  const btn = (t, d, st) => ({ text: t, callback_data: d, style: st });
  return keys.map((k, i) => {
    let txt = items[i] !== undefined && items[i] !== null && items[i] !== '' ? String(items[i]) : esc(k);
    const cz = Array.isArray(why[k]) ? why[k] : [];
    if (cz.length) txt += '\n🔎 <b>السبب:</b>\n' + cz.slice(0, 5).map(esc).join('\n') + (cz.length > 5 ? '\n…' : '');
    const more = i === keys.length - 1 ? (+p.more || 0) : 0, h = glPendHash(k);
    return { text: '⏳ <b>تغيير على قيد مسجَّل ينتظر الاعتماد</b>' + (+p.n > 1 ? ' (الإجمالي بانتظار الاعتماد: ' + (+p.n) + ')' : '') + '\n' + txt +
        (more ? '\n━━━━━━━━━━━━\n… و' + more + ' تغيير آخر — من تبويب «القيود التلقائية»' : ''),
      reply_markup: { inline_keyboard: [[btn('✅ اعتماد', 'gl:ap:' + h, 'success'), btn('❌ رفض', 'gl:rj:' + h, 'danger'), btn('🔍 التفاصيل', 'gl:pd:' + h, 'primary')]] } };
  });
}
// 🩺 (mig936 · الدفعة 5 خ2) فحص ويب هوك بوت الحجوزات من Edge بدل tgWebhookSelfHeal_ (نبضة tg على Apps Script):
//   الرابط المتوقع = tgWebhookUrl_() = _tgRelayUrl_(tgExecBase_(TELEGRAM_HOOK_BASEURL|APP_EXEC_URL) + '?tghook=' + TELEGRAM_HOOK_SECRET) — كله من gas_props.
//   null ⇒ مش قادرين نحسبه (يفضل على Apps Script). نفس قرار AS: سليم ⇒ لا شيء · خطأ تسليم بس (الرابط صح) ⇒ تسجيل بس · ناقص/مختلف ⇒ setWebhook.
export function tgHookExpected(P) {
  P = P || {}; const sec = String(P.TELEGRAM_HOOK_SECRET || ''); if (!sec) return null;
  if (P.TG_RELAY_ON === '1') {
    const sup = String(P.SUPA_URL || '').replace(/\/+$/, ''), rs = String(P.TG_RELAY_SECRET || '');
    if (!sup || !rs) return null;
    return sup + '/functions/v1/' + (P.TG_RELAY_FN || 'tg') + '?tgw=' + encodeURIComponent(rs) + '&q=' + encodeURIComponent('tghook=' + sec);
  }
  let u = String(P.TELEGRAM_HOOK_BASEURL || P.APP_EXEC_URL || '').trim(); if (!u) return null;
  u = u.split('?')[0].split('#')[0].replace(/\/+$/, '');
  if (/\/dev$/.test(u)) u = u.replace(/\/dev$/, '/exec'); else if (!/\/exec$/.test(u) && /\/macros\/s\//.test(u)) u += '/exec';
  return u + '?tghook=' + sec;
}
export function tgHealDecide(info, expected) {
  const url = String((info && info.url) || ''), err = String((info && info.last_error_message) || '');
  if (!expected) return 'skip';
  if (url && url === expected && !err) return 'ok';
  if (url && url === expected && err) return 'failing';   // إعادة التسجيل ما بتصلحوش (V4.569)
  return url ? 'mismatch' : 'missing';
}
// ⏳ (mig936 · الدفعة 5 خ2) أزرار تنبيه «بانتظار الاعتماد» gl:ap / gl:rj / gl:pd من Edge (= glBotCallback_ في Accounts.gs):
//   القائمة والمستخدم والصلاحية من القاعدة (gl:pendlist — نفس _glBotTgUser_)، والتنفيذ rw2_glpendingapprove/reject بهوية الموظف (gl:pendact).
//   أي حالة ليها رسالة خاصة بـ AS (ربط الحساب) أو عائلة مش مدعومة بالقاعدة (0A000) أو المفتاح مقفول ⇒ null ⇒ Apps Script زي الأول.
const glClean = (s) => String(s == null ? '' : s).replace(/\s*⟦(?:cf|src):[^⟧]+⟧\s*/gi, ' ').replace(/\s+/g, ' ').trim();   // = _glCleanDesc_
export async function glPendCb(upd, call) {
  const cb = upd && upd.callback_query; if (!cb) return null;
  const m = /^gl:(ap|rj|pd):([0-9a-z]{1,16})$/.exec(String(cb.data || '')); if (!m) return null;
  const act = m[1], h = m[2], chat = String((cb.message && cb.message.chat && cb.message.chat.id) || ''), msgId = cb.message && cb.message.message_id, uid = String((cb.from && cb.from.id) || '');
  const L = await call('gl:pendlist', { uid, chat }); if (!L || L.off) return null;
  if (!L.inGroup && !(L.who && L.who.view)) return null;   // رسالة «اربط حسابك» ⇒ Apps Script
  const txt0 = esc((cb.message && cb.message.text) || ''), done = (t) => ({ chat_id: chat, message_id: msgId, text: (txt0 + t).slice(0, 4090), parse_mode: 'HTML', disable_web_page_preview: true, reply_markup: { inline_keyboard: [] } });
  const r = (L.rows || []).filter((x) => glPendHash(x.key) === h)[0];
  if (!r) return { cb: { id: cb.id, text: 'هذا التغيير لم يعد بانتظار الاعتماد (اعتُمد أو تغيّر مصدره)', alert: true }, edit: done('\n\n✔️ <i>لم يعد معلّقاً</i>'), send: [], keep: true };
  const kb = { inline_keyboard: [[{ text: '✅ اعتماد', callback_data: 'gl:ap:' + h, style: 'success' }, { text: '❌ رفض', callback_data: 'gl:rj:' + h, style: 'danger' }, { text: '🔍 التفاصيل', callback_data: 'gl:pd:' + h, style: 'primary' }]] };
  if (act === 'pd') {
    const dB = glClean(r.d0), dA = glClean(r.d1);
    return { cb: { id: cb.id, text: '' }, keep: true, send: [{ chat_id: chat, reply_markup: kb, text: '🔍 <b>تفاصيل التغيير</b>' + (r.e ? ' — قيد ' + esc(r.e) : '') +
      (dB === dA ? '\n📝 ' + esc(dA || '—') : '\n📝 قبل: ' + esc(dB || '—') + '\n📝 بعد: ' + esc(dA || '—')) +
      '\n💰 المبلغ القديم: ' + esc(r.a0 || '—') + ' · الجديد: ' + esc(r.a1 || '—') + '\n━━━━━━━━━━━━\n' + esc(r.det || '—') }] };
  }
  if (!L.who || !L.who.approve) return null;   // «اربط حسابك ومنحه صلاحية الاعتماد» ⇒ Apps Script
  const res = await call('gl:pendact', { uid, act, key: r.key });
  if (!res || res.fallback || res.off) return null;
  if (res.error) return { cb: { id: cb.id, text: '⚠️ ' + String(res.error).slice(0, 180), alert: true }, send: [], keep: true };
  const by = esc(res.user || L.who.username || '');
  if (act === 'rj') return { cb: { id: cb.id, text: '❌ رُفض' }, edit: done('\n\n❌ <b>رُفض</b> بواسطة ' + by), send: [], keep: true };
  const blk = Array.isArray(res.blocked) && res.blocked.length > 0;
  return { cb: { id: cb.id, text: blk ? '⚠️ محجوز بفترة مقفلة' : '✅ اعتُمد' }, edit: done('\n\n' + (blk ? '⚠️ <b>لم يُعتمد</b> — القيد في فترة مقفلة' : '✅ <b>اعتُمد</b> بواسطة ' + by)), send: [], keep: true };
}
export function glCsxMsgs(p, cfg) {
  p = p || {};
  const plain = glAlertText('bot:custody_err', p, cfg);
  if (!plain) return null;
  const rows = Array.isArray(p.rows) ? p.rows : [], code = String(p.code || '');
  if (!code || !rows.length) return [{ text: plain }];
  const curL = { EGP: 'جنيه', SAR: 'ريال', USD: 'دولار' }, cS = { EGP: 'ج', SAR: 'ر', USD: '$' }, nm = p.name || code;
  const total = +p.n || rows.length, anySg = rows.some((x) => x && Array.isArray(x.sugg) && x.sugg.length);
  const btn = (t, d, st) => { const b = { text: t, callback_data: d }; if (st) b.style = st; return b; };
  return rows.map((x, i) => {
    const last = i === rows.length - 1, bulk = last && total > 1 && anySg ? total : 0, cu = curL[x.cur] || '';
    const kb = []; let row = [];
    (Array.isArray(x.sugg) ? x.sugg : []).slice(0, 3).forEach((sg) => {
      if (!sg || typeof sg !== 'object' || !sg.code) return;   // شكل قديم (أكواد بس) ⇒ بلا زر اقتراح
      row.push(btn('✅ ' + String(sg.name || sg.code).slice(0, sg.cc ? 18 : 28) + (sg.cc ? ' ⇄ ' + glFmt(sg.cc.amt) + ' ' + (cS[sg.cc.cur] || sg.cc.cur) : ''), 'gl:cs:' + code + ':' + x.row + ':' + sg.code, 'success'));
      if (row.length === 2) { kb.push(row); row = []; }
    });
    row.push(btn('✏️ حساب آخر', 'gl:cs:' + code + ':' + x.row + ':?', 'primary')); kb.push(row);
    if (bulk) kb.push([btn('✅ اعتماد أول اقتراح لكل الصفوف الناقصة بالشيت (' + bulk + ')', 'gl:csall:' + code, 'success')]);
    const text = '👜 <b>' + esc(nm) + '</b> — صف ' + x.row + ' جديد بالشيت ينتظر تحديد الطرف' +
      '\n📅 ' + esc(x.date || '—') + (x.inAmt ? ' · وارد ' + glFmt(x.inAmt) : '') + (x.outAmt ? ' · منصرف ' + glFmt(x.outAmt) : '') + (cu ? ' ' + cu : '') +
      '\n📝 ' + esc(x.desc || '—') + '\n🏷️ الطرف بالشيت: <b>' + esc(x.hint || '— فارغ —') + '</b>' + (x.msg ? '\n⚠️ ' + esc(x.msg) : '') +
      (total > 1 ? '\n⏳ إجمالي الصفوف الناقصة بهذا الشيت: <b>' + total + '</b>' : '') + '\nاختر الحساب الصحيح:';
    return { text, reply_markup: { inline_keyboard: kb } };
  });
}

// ===== البوت الرئيسي (126): «بحث : اسم/جواز» = _tgRunSearch_ / _tgSearchPilgrim_ / _tgPilgrimDetailMsg_ =====
const dmyMs = (s) => { const m = String(s || '').match(/^(\d{2})\/(\d{2})\/(\d{4})$/); return m ? Date.UTC(+m[3], +m[2] - 1, +m[1]) : NaN; };
const TRIP_KEYS = ['name', 'company', 'agent', 'supervisor', 'supervisorPhones', 'departDate', 'returnDate', 'madinahHotel', 'madinahCheckIn', 'madinahCheckOut', 'makkahHotel', 'makkahCheckIn', 'makkahCheckOut', 'linkedBookingId'];
function pilPeople(res) {
  const trips = res.trips || {}, today = dmyMs(res.today), by = {}, order = [];
  (res.rows || []).forEach((r) => { const key = r.passport ? ('P:' + r.passport) : ('N:' + r.name + '|' + r.tripName); if (!by[key]) { by[key] = []; order.push(key); } by[key].push(r); });
  return order.map((key) => {
    const g = by[key]; let best = g[0], bestActive = false, bestMs = -Infinity;
    g.forEach((r) => { const t = trips[r.tripName] || {}, d = dmyMs(t.departDate), rr = dmyMs(t.returnDate), active = !isNaN(d) && !isNaN(rr) && today >= d && today <= rr, dc = isNaN(d) ? -Infinity : d;
      if (active && !bestActive) { best = r; bestActive = true; bestMs = dc; } else if (active === bestActive && dc > bestMs) { best = r; bestMs = dc; } });
    const t0 = trips[best.tripName] || {}, trip = {}; TRIP_KEYS.forEach((k) => { if (t0[k]) trip[k] = t0[k]; });
    const has = (sel, ps) => ps && (sel.indexOf(ps) >= 0 || sel.indexOf('P:' + ps) >= 0);
    const mfAll = (res.mf || {})[best.tripName] || [], mfEx = mfAll.filter((f) => (f.selected || []).length && has(f.selected, best.passport));
    const mf = (mfEx.length ? mfEx : mfAll.filter((f) => !(f.selected || []).length)).map((f) => (f.fileNo || 'بلا رقم') + (f.reviewDate ? ' ✓' : ' ⏳'));
    const vz = ((res.vz || {})[best.tripName] || []).filter((f) => (f.selected || []).length ? has(f.selected, best.passport) : (f.breakdown || []).length ? f.breakdown.some((b) => b && b.name === best.client) : true)
      .map((f) => (f.ref || ('#' + f.seq)) + (f.status ? ' (' + f.status + ')' : ''));
    const row = {}; ['name', 'passport', 'client', 'tripName', 'bookingId', 'accommodation', 'hotelMadinah', 'hotelMakkah', 'roomNoMadinah', 'roomNoMakkah', 'roomNo'].forEach((k) => { if (best[k]) row[k] = best[k]; });
    return { row, trip, active: bestActive, mf, vz, today: res.today };
  });
}
function pilDetail(pp, from) {
  const r = pp.row, t = pp.trip || {}, today = dmyMs(pp.today), within = (a, b) => !isNaN(a) && !isNaN(b) && today >= a && today < b;
  let stay = null;
  if (within(dmyMs(t.madinahCheckIn), dmyMs(t.madinahCheckOut))) stay = { city: 'المدينة المنوَّرة 🕌', hotel: r.hotelMadinah || t.madinahHotel, room: r.roomNoMadinah || r.roomNo };
  else if (within(dmyMs(t.makkahCheckIn), dmyMs(t.makkahCheckOut))) stay = { city: 'مكة المكرَّمة 🕋', hotel: r.hotelMakkah || t.makkahHotel, room: r.roomNoMakkah || r.roomNo };
  let m = '🔎 <b>بيانات المعتمر</b>\n' + reqTag(from) + '━━━━━━━━━━━━━━━━━━\n';
  m += '👤 <b>الاسم:</b> ' + (r.name || '—') + '\n🛂 <b>رقم الجواز:</b> ' + (r.passport || '—') + '\n👥 <b>العميل:</b> ' + (r.client || '—') + '\n';
  m += '🧳 <b>الرحلة:</b> ' + (r.tripName || '—') + (pp.active ? '  ▶ <b>جارية الآن</b>' : '') + '\n';
  if (t.departDate || t.returnDate) m += '🛫 <b>السفر:</b> ' + (t.departDate || '—') + '   🛬 <b>العودة:</b> ' + (t.returnDate || '—') + '\n';
  m += '🧑‍✈️ <b>المشرف:</b> ' + (t.supervisor || '—') + '\n';
  if (t.supervisorPhones) m += '📱 <b>جوال المشرف:</b> ' + t.supervisorPhones + '\n';
  if (stay) m += '📍 <b>مكانه الآن — ' + stay.city + ':</b>\n   🏨 الفندق: ' + (stay.hotel || '—') + (r.accommodation ? '  |  🛏️ ' + r.accommodation : '') + (stay.room ? '  |  🔑 غرفة ' + stay.room : '') + '\n';
  else m += '📍 <b>السكن (خارج فترتي الإقامة المسجَّلتين حالياً):</b>\n   🕌 المدينة: ' + (r.hotelMadinah || t.madinahHotel || '—') + (r.roomNoMadinah ? ' — غرفة ' + r.roomNoMadinah : '') + '\n   🕋 مكة: ' + (r.hotelMakkah || t.makkahHotel || '—') + (r.roomNoMakkah ? ' — غرفة ' + r.roomNoMakkah : '') + '\n';
  m += '🏛️ <b>ملف مراجعة الوزارة:</b> ' + (pp.mf.length ? pp.mf.join('، ') : 'لا يوجد') + '\n';
  m += '🎫 <b>رقم الإشعار:</b> ' + (r.bookingId || t.linkedBookingId || '—') + '\n';
  m += '🛂 <b>مجموعة التأشيرات:</b> ' + (pp.vz.length ? pp.vz.join('، ') : 'لا يوجد') + '\n';
  m += '🇸🇦 <b>الوكيل السعودي:</b> ' + (t.agent || '—') + '\n🏢 <b>الشركة المصرية:</b> ' + (t.company || '—');
  return m;
}
export async function mainSearch(upd, call, P) {
  const msg = upd && upd.message, cb = upd && upd.callback_query;
  if (cb) {
    const d = String(cb.data || ''); if (d.indexOf('srch:') !== 0) return null;
    const chat = String(cb.message.chat.id), parts = d.split(':'), ss = await call('sess_get', { chat: 'm:' + chat, uid: String(cb.from.id) });
    if (!ss || ss.flow !== 'main:srch' || !ss.data || ss.data.sid !== parts[1]) return null;   // نتائج بحث أجراه Apps Script ⇒ هو يعرضها
    const pp = (ss.data.people || [])[parseInt(parts[2], 10)];
    return { send: [{ chat_id: chat, text: pp ? pilDetail(pp, cb.from) : '⚠️ انتهت صلاحية نتائج هذا البحث. أعد البحث من جديد.' }], cb: { id: cb.id, text: '' }, keep: true };
  }
  if (!msg || typeof msg.text !== 'string' || !msg.from) return null;
  const mm = msg.text.trim().match(/^بحث(?:\s*[:：]\s*|\s+)(.+)$/); if (!mm) return null;
  if (!mainAllowed(P, msg.chat.id, msg.from)) return null;
  const chat = String(msg.chat.id), q = mm[1].trim();
  const people = pilPeople(await call('main:pil', { q }));
  if (!people.length) return { send: [{ chat_id: chat, text: '🚫 لم يُعثر على معتمر مطابق لـ «' + q + '».\nجرِّب اسماً أقصر أو جزءاً من رقم الجواز.' }], keep: true };
  if (people.length === 1) return { send: [{ chat_id: chat, text: pilDetail(people[0], msg.from) }], keep: true };
  if (people.length > 20) return { send: [{ chat_id: chat, text: '⚠️ عدد النتائج كبير جداً (' + people.length + ') — اكتب اسماً أكثر تحديداً أو رقم الجواز كاملاً.' }], keep: true };
  const sid = Math.random().toString(36).slice(2, 8);
  await call('sess_set', { chat: 'm:' + chat, uid: String(msg.from.id), flow: 'main:srch', data: { sid, people } });
  const rows = people.map((p, i) => { let l = '👤 ' + p.row.name + (p.row.passport ? ' — 🛂 ' + p.row.passport : '') + (p.row.tripName ? ' — 🧳 ' + p.row.tripName : ''); if (l.length > 60) l = l.substring(0, 57) + '...'; return [{ text: l, callback_data: 'srch:' + sid + ':' + i }]; });
  return { send: [{ chat_id: chat, text: '🔎 <b>تعدَّدت المطابقات (' + people.length + ') — اختر المعتمر المطلوب:</b>\n' + reqTag(msg.from), reply_markup: { inline_keyboard: rows } }], keep: true };
}

// الملخص اليومي (= glBotTick_/daily)
export async function glDailyText(call, dateDisp) { return '🌙 <b>ملخص النقدية — ' + dateDisp + '</b>\n' + await glCash(call, ['safe', 'bank', 'custody']); }

// ===== تنبيهات بوت الحجوزات (130) — نقل حرفي: tgBuildMessage_ / tgBuildDigest_ / tgBalancesBlock_ / tgFillBalances_ / tgActionKeyboard_ / drainTelegramQueue =====
const HB_EV_TITLE = { req_edit: 'طلب تعديل حجز', req_new: 'طلب حجز جديد', req_cancel: 'طلب إلغاء حجز', req_bulk: 'رفع مجمَّع لحجوزات', req_msg: 'رسالة جديدة من عميل', payment: 'تسجيل دفعة', daily_arrivals: 'ملخص الدخول اليومي',
  daily_missing: 'حجوزات ناقصة البيانات', balance_soon: 'تغيّر رصيد عميل قريب الدخول', confirmation: 'إصدار تأكيد حجز', booking_new: 'تسجيل حجز جديد', booking_edit: 'تعديل بيانات حجز' };
const HB_EV_ICON = { req_edit: '✏️', req_new: '🆕', req_cancel: '❌', req_bulk: '📦', req_msg: '💬', payment: '💰', daily_arrivals: '🌅', daily_missing: '⚠️', balance_soon: '📊', confirmation: '📄', booking_new: '🆕', booking_edit: '✏️' };
const hbEvTitle = (t) => HB_EV_TITLE[t] || 'تنبيه', hbEvIcon = (t) => HB_EV_ICON[t] || '🔔';
const hbCta = (t) => (['req_edit', 'req_new', 'req_cancel', 'req_bulk', 'req_msg'].indexOf(t) >= 0) ? '🔗 افتح البرنامج ← شاشة الطلبات لاتخاذ إجراء' : t === 'balance_soon' ? '🔗 افتح كشف حساب العميل للمراجعة قبل الدخول' : t === 'payment' ? '🔗 افتح كشف الحساب لمراجعة الحركة' : '';
function tzParts(ts, tz) { const o = {}; new Intl.DateTimeFormat('en-GB', { timeZone: tz || 'Asia/Riyadh', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(ts)).forEach((x) => { o[x.type] = x.value; }); return o; }
const stampTz = (ts, tz) => { const o = tzParts(ts, tz); return o.day + '/' + o.month + '/' + o.year + ' ' + o.hour + ':' + o.minute; };
function hbBalBlock(balances, inline) {
  const arr = (balances || []).filter(Boolean); if (!arr.length) return '';
  const rows = arr.map((b) => (b.role === 'supplier' ? '🤝' : '👤') + ' ' + esc(b.name) + ': ' + esc(b.text));
  return inline ? '\n📊 الرصيد بعدها — ' + rows.join(' · ') : '\n📊 <b>الرصيد التراكمي بعد الحركة:</b>\n' + rows.map((r) => '   • ' + r).join('\n');
}
function hbDigest(eventType, p) {
  if (V751) return eventType === 'daily_arrivals' ? tgfArrivals_(p) : tgfMissing_(p);
  const head = hbEvIcon(eventType) + ' <b>' + hbEvTitle(eventType) + '</b>\n📅 ' + esc(p.dateDisp || '') + '\n';
  if (eventType === 'daily_arrivals') return arrivalsText(p);
  const tailM = '\n🔗 افتح "كل الحجوزات" لاستكمال البيانات';
  const bm = blockBuilder(head.length + tailM.length); let any = false;
  var addSec = function (label, arr) {
    if (!arr || !arr.length) return;
    any = true;
    bm.open('<b>' + label + ' (' + arr.length + ')</b>');
    arr.slice(0, 12).forEach(function (it, i) {
      var bits = ['<b>' + (i + 1) + '.</b> 👤 ' + (esc(trim(it.client, 28)) || '؟'),
        '🏨 ' + (esc(trim(it.hotel, 26)) || 'بلا فندق')];
      if (it.checkIn) bits.push('📥 ' + esc(it.checkIn));
      bm.add(['', bits.join('  ·  ')]);
    });
    if (arr.length > 12) bm.note(['', '… و' + (arr.length - 12) + ' غيرها']);
  };
  addSec('🏨 بدون اسم فندق', p.noHotel);
  addSec('🏢 بدون مورد', p.noSupplier);
  addSec('💵 بدون سعر بيع', p.noSale);
  if (!any) return head + '\n✅ لا توجد حجوزات ناقصة البيانات — كل شيء مكتمل.';
  return head + bm.render('بندًا') + tailM;
}
export function hbAlertText(eventType, p, style, cfg, tz) {
  p = p || {};
  if (p.edit751 && !p.preformatted) p = Object.assign({}, p, { preformatted: tgfBookingEdit_(p.edit751) });   // (770 · mig936) تعديل حجز من hbk_after = tgBookingEditMsg_ (التصميم أ)
  cfg = cfg || {};
  // (V4.751) التصميم الجديد: أ لكل تنبيه فردي (الافتراضي «مفصّل» و«بطاقة» القديمة اللي <pre> بتاعها بيبوّظ العربي) · ج للملخصات · «مضغوط/مختصر» زي ما هما
  if (V751) {
    if (p.preformatted) return tgfWithBal_(p.preformatted, p.balances);
    if (eventType === 'daily_arrivals' || eventType === 'daily_missing') return hbDigest(eventType, p);
    if (style !== 'compact' && style !== 'minimal') return tgfAlert_(eventType, p, { when: stampTz(p.ts || Date.now(), tz), showPrices: !!cfg.showPrices });
  }
  // رسالة مبنية مسبقًا بالكامل (تنبيه تعديل الحجز) — تُعرض كما هي بلا إعادة تنسيق. أسطر
  // الأرصدة وحدها تُلحَق بعدها لأنها لا تكون جاهزة وقت البناء (تُحسَب في مهمة التفريغ)
  if (p.preformatted) {
    var bbPre = hbBalBlock(p.balances, false);
    return p.preformatted + (bbPre ? ('\n━━━━━━━━━━━━━━' + bbPre) : '');
  }
  // التنبيهات المجدولة قوائم مجمَّعة لا حجزًا واحدًا — لها بنّاء منفصل لا يتأثر بنمط العرض
  if (eventType === 'daily_arrivals' || eventType === 'daily_missing') return hbDigest(eventType, p);
  var icon = hbEvIcon(eventType), title = hbEvTitle(eventType);
  var when = stampTz(p.ts || Date.now(), tz);
  var city = p.city ? (cityIcon(p.city) + ' ' + esc(p.city)) : '';
  var dates = (p.checkIn || p.checkOut) ? (esc(p.checkIn || '؟') + ' ← ' + esc(p.checkOut || '؟')) : '';
  var money = (cfg.showPrices && p.amount) ? ('\n💵 المبلغ: <b>' + esc(p.amount) + '</b>') : '';
  // تنبيه الدفعة (مفردة أو مزدوجة): سطر المبلغ أول رقم يريد الموظف رؤيته عند فتح التنبيه،
  // فيُكتَب في السطر التالي لاسم العميل/الحسابين مباشرة بدل ذيل الرسالة كباقي التنبيهات —
  // بنفس إعداد "إظهار المبالغ" الذي يتحكم بالمبلغ في كل تنبيه آخر (لا حساسية سعر حجز هنا،
  // لكن نبقيه خاضعًا لنفس المفتاح حتى لا نُفاجئ من أوقفه عمدًا)
  var isPayEvt = eventType === 'payment';
  var payAmountRaw = (isPayEvt && cfg.showPrices && p.amount) ? esc(p.amount) : '';
  if (isPayEvt) money = ''; // يُدرَج يدويًا في مكانه الصحيح أدناه داخل كل نمط بدل الذيل

  if (style === 'minimal') {
    var bits = [esc(p.client)];
    if (payAmountRaw) bits.push('💵 ' + payAmountRaw);
    if (p.hotel) bits.push(esc(p.hotel));
    if (dates) bits.push(dates);
    if (p.rooms) bits.push('🛏 ' + esc(p.rooms));
    if (p.hotelRef) bits.push('🏨🔖 ' + esc(p.hotelRef));
    if (p.count) bits.push(esc(p.count) + ' حجز');
    var tail = p.reason ? ('\n❗ ' + esc(p.reason)) : (p.message ? ('\n💬 ' + esc(p.message)) : '');
    // التعديل المطلوب (قديم ⟶ جديد) — بلا هذا السطر لا يظهر للموظف ماذا طلب العميل تحديدًا
    if (p.diffText) tail += '\n📝 <b>التعديل المطلوب:</b>\n' + esc(p.diffText);
    tail += hbBalBlock(p.balances, true);
    return icon + ' <b>' + title + '</b> — ' + bits.filter(Boolean).join(' · ') + tail + money;
  }

  if (style === 'compact') {
    var l2 = [];
    if (payAmountRaw) l2.push('💵 ' + payAmountRaw);
    if (p.hotel) l2.push('🏨 ' + esc(p.hotel));
    if (city) l2.push(city);
    if (dates) l2.push('📅 ' + dates);
    if (p.nights) l2.push('🌙 ' + nightsWord(p.nights));
    if (p.rooms) l2.push('🛏 ' + esc(p.rooms));
    if (p.ref) l2.push('🔖 ' + esc(p.ref));
    if (p.hotelRef) l2.push('🏨🔖 ' + esc(p.hotelRef));
    if (p.count) l2.push('📦 ' + esc(p.count) + ' حجز');
    return icon + ' <b>' + title + '</b> · 👤 ' + esc(p.client) +
      (l2.length ? ('\n' + l2.join(' · ')) : '') +
      // السبب والرسالة هما جوهر تنبيه الإلغاء/الرسالة — إسقاطهما يُفرِغ التنبيه من معناه
      (p.arrivals && p.arrivals.length
        ? ('\n🚨 دخول قريب: ' + p.arrivals.slice(0, 3).map(function (a) {
            return a.when + ' ' + esc(a.hotel || '؟');
          }).join(' · ')) : '') +
      (p.balance ? ('\n📊 الرصيد بعد الحركة: <b>' + esc(p.balance) + '</b>') : '') +
      hbBalBlock(p.balances, true) +
      (p.payDate ? ('\n📅 تاريخ السداد: <b>' + esc(p.payDate) + '</b>') : '') +
      (p.qaid ? ('\n🧾 رقم القيد: <code>' + esc(p.qaid) + '</code>') : '') +
      (p.confirmType ? ('\n📑 ' + esc(p.confirmType)) : '') +
      (p.by ? ('\n👥 ' + esc(p.by)) : '') +
      (p.reason ? ('\n❗ <b>السبب:</b> ' + esc(p.reason)) : '') +
      (p.message ? ('\n💬 ' + esc(p.message)) : '') +
      (p.note ? ('\n📝 ' + esc(p.note)) : '') +
      (p.diffText ? ('\n📝 <b>التعديل المطلوب:</b>\n' + esc(p.diffText)) : '') + money +
      '\n<i>⏰ ' + when + '</i>';
  }

  if (style === 'card') {
    var pad = function (k) { return (k + '            ').slice(0, 12); };
    var rows = [];
    if (p.client) rows.push(pad('العميل') + ': ' + esc(p.client));
    if (payAmountRaw) rows.push(pad('المبلغ') + ': ' + payAmountRaw);
    if (p.hotel) rows.push(pad('الفندق') + ': ' + esc(p.hotel));
    if (p.city) rows.push(pad('المدينة') + ': ' + esc(p.city));
    if (p.checkIn) rows.push(pad('الدخول') + ': ' + esc(p.checkIn));
    if (p.checkOut) rows.push(pad('الخروج') + ': ' + esc(p.checkOut));
    if (p.nights) rows.push(pad('الليالي') + ': ' + nightsWord(p.nights));
    if (p.rooms) rows.push(pad('الغرف') + ': ' + esc(p.rooms));
    if (p.ref) rows.push(pad('رقم الحجز') + ': ' + esc(p.ref));
    if (p.hotelRef) rows.push(pad('رقم الفندق') + ': ' + esc(p.hotelRef));
    if (p.count) rows.push(pad('عدد الحجوزات') + ': ' + esc(p.count));
    if (!isPayEvt && cfg.showPrices && p.amount) rows.push(pad('المبلغ') + ': ' + esc(p.amount));
    if (p.payDate) rows.push(pad('تاريخ السداد') + ': ' + esc(p.payDate));
    if (p.qaid) rows.push(pad('رقم القيد') + ': ' + esc(p.qaid));
    if (p.balance) rows.push(pad('الرصيد') + ': ' + esc(p.balance));
    (p.balances || []).forEach(function (b, i) {
      rows.push(pad(i === 0 ? 'الرصيد بعدها' : '') + ': ' + esc(b.name) + ' — ' + esc(b.text));
    });
    if (p.confirmType) rows.push(pad('نوع التأكيد') + ': ' + esc(p.confirmType));
    if (p.by) rows.push(pad('بواسطة') + ': ' + esc(p.by));
    if (p.arrivals && p.arrivals.length) {
      p.arrivals.slice(0, 4).forEach(function (a, i) {
        rows.push(pad(i === 0 ? 'دخول قريب' : '') + ': ' + a.when + ' ' + esc(a.hotel || '؟'));
      });
    }
    // \n بعد </pre> ضروري: بدونه يلتصق أول سطر تالٍ بآخر صف داخل الجدول
    return icon + ' <b>' + title + '</b>\n' +
      '<pre>' + rows.join('\n') + '</pre>\n' +
      (p.reason ? ('❗ <b>السبب:</b> ' + esc(p.reason) + '\n') : '') +
      (p.message ? ('💬 ' + esc(p.message) + '\n') : '') +
      (p.note ? ('📝 ' + esc(p.note) + '\n') : '') +
      (p.diffText ? ('📝 <b>التعديل المطلوب:</b>\n' + esc(p.diffText) + '\n') : '') +
      '<i>⏰ ' + when + '</i>';
  }

  // detailed (الافتراضي)
  var lines = [icon + ' <b>' + title + '</b>', ''];
  if (p.client) lines.push('👤 <b>العميل:</b> ' + esc(p.client));
  if (payAmountRaw) lines.push('💵 <b>المبلغ:</b> ' + payAmountRaw);
  if (p.hotel) lines.push('🏨 <b>الفندق:</b> ' + esc(p.hotel));
  if (city) lines.push('<b>المدينة:</b> ' + city);
  if (dates) lines.push('📅 <b>الفترة:</b> ' + dates + (p.nights ? (' <i>(' + nightsWord(p.nights) + ')</i>') : ''));
  if (p.rooms) lines.push('🛏 <b>الغرف:</b> ' + esc(p.rooms));
  if (p.ref) lines.push('🔖 <b>رقم الحجز:</b> ' + esc(p.ref));
  if (p.hotelRef) lines.push('🏨 <b>رقم حجز الفندق:</b> ' + esc(p.hotelRef));
  if (p.count) lines.push('📦 <b>عدد الحجوزات:</b> ' + esc(p.count));
  if (p.arrivals && p.arrivals.length) {
    lines.push('🚨 <b>دخول قريب:</b>');
    p.arrivals.slice(0, 5).forEach(function (a) {
      lines.push('   • ' + esc(a.when) + ' ' + esc(a.checkIn) + ' — ' +
        esc(a.hotel || 'بلا فندق') + ' ' + cityIcon(a.city));
    });
    if (p.arrivals.length > 5) lines.push('   … و' + (p.arrivals.length - 5) + ' غيرها');
  }
  // الرصيد المتوقَّع يوم أول دخول — السطر الأهم للمراجعة قبل وصول الضيوف
  if (p.balanceAtCheckIn) {
    lines.push('💠 <b>رصيده يوم الدخول ' + esc(p.balanceAtDate || '') + ' هو:</b> ' + esc(p.balanceAtCheckIn));
  }
  if (p.balance) lines.push('📊 <b>الرصيد بعد الحركة:</b> ' + esc(p.balance));
  if (p.payDate) lines.push('📅 <b>تاريخ السداد:</b> ' + esc(p.payDate));
  if (p.qaid) lines.push('🧾 <b>رقم القيد:</b> <code>' + esc(p.qaid) + '</code>');
  if (p.balances && p.balances.length) lines.push(hbBalBlock(p.balances, false).replace(/^\n/, ''));
  if (p.confirmType) lines.push('📑 <b>نوع التأكيد:</b> ' + esc(p.confirmType));
  if (p.by) lines.push('👥 <b>بواسطة:</b> ' + esc(p.by));
  if (p.reason) lines.push('❗ <b>السبب:</b> ' + esc(p.reason));
  if (p.message) lines.push('💬 <b>الرسالة:</b> ' + esc(p.message));
  if (p.note) lines.push('📝 <b>ملاحظات:</b> ' + esc(p.note));
  if (p.diffText) lines.push('📝 <b>التعديل المطلوب:</b>', esc(p.diffText));
  if (!isPayEvt && cfg.showPrices && p.amount) lines.push('💵 <b>المبلغ:</b> ' + esc(p.amount));
  lines.push('', '⏰ <i>' + when + '</i>');
  var cta = hbCta(eventType);
  if (cta) lines.push(cta);
  return lines.join('\n');
}

// ==========================================================
// الرصيد التراكمي بعد الحركة — لطرف واحد أو لطرفي الدفعة المزدوجة
// ==========================================================
// يُحسَب في مهمة التفريغ الخلفية لا لحظة الحفظ: كشف الحساب عملية ثقيلة، وإقحامها في
// registerPayment أو في مسار تعديل الحجز كان سيُضيف ثوانيَ على انتظار المستخدم بلا داعٍ.
// لذلك يُدرَج في الطابور اسم الطرف ودوره المُرجَّح فقط (balParties)، ويُملأ balances قبل
// الإرسال مباشرةً — نفس مبدأ needsBalance المطبَّق أصلاً في تنبيه "رصيد عميل قريب الدخول"
// هل الآن ضمن ساعات الصمت؟ (= tgInQuietHours_ بتوقيت البرنامج)
export function hbQuiet(cfg, tz) {
  const mm = (s) => { const m = String(s || '').match(/^(\d{1,2}):(\d{2})$/); return m ? (+m[1] * 60 + +m[2]) : null; }, f = mm(cfg.quietFrom), t = mm(cfg.quietTo);
  if (f === null || t === null || f === t) return false;
  const o = tzParts(Date.now(), tz), cur = +o.hour * 60 + +o.minute; return f < t ? (cur >= f && cur < t) : (cur >= f || cur < t);
}
const balTxtDC = (n) => { const v = Math.round(+n || 0); return v === 0 ? '0' : money(Math.abs(v)) + (v > 0 ? ' مدين' : ' دائن'); };   // صيغة أرصدة كشف الحساب
// تجهيز الحمولة (الأرصدة من المحرك) ثم النص والأزرار — يرجع { text, kb }
export async function hbAlertBuild(eventType, payload, cfg, tz, call, hasHook) {
  const p = Object.assign({}, payload || {});
  if (p.needsBalance && p.client) {
    try { const b = await call('hb:bal', { name: p.client }); if (b && b.moves) p.balance = balTxtDC(b.all); } catch (e) { /* بلا رقم الرصيد */ }
    try { const fa = (p.arrivals || []).slice().sort((a, b) => (a.checkInTs || 0) - (b.checkInTs || 0))[0];
      if (fa && fa.checkInIso) { const b2 = await call('hb:bal', { name: p.client, asof: fa.checkInIso }); if (b2 && b2.moves) { p.balanceAtCheckIn = balTxtDC(b2.asof); p.balanceAtDate = fa.checkIn; } } } catch (e) { /* اختياري */ }
    delete p.needsBalance;
  }
  if (p.balParties && p.balParties.length) {
    const out = [];
    for (const bp of p.balParties) { if (!bp || !bp.name) continue;
      try { const b = await call('hb:bal', { name: bp.name }); if (!b || !b.moves) continue;
        const role = b.profRole === 'مورد' ? 'supplier' : b.profRole === 'عميل' ? 'client' : (bp.roleHint || 'client'), st = balState(b.today, role);
        out.push({ name: bp.name, role, text: st.icon + ' ' + (st.amount ? money(st.amount) : '—') + ' ' + st.word }); } catch (e) { /* تُرسَل بقية الأطراف */ } }
    if (out.length) p.balances = out; delete p.balParties;
  }
  let kb = null;
  if (p.reqId && hasHook && ['req_edit', 'req_new', 'req_cancel', 'req_msg'].indexOf(eventType) >= 0) {
    const id = p.reqId, rows = [[{ text: '✅ تأكيد', callback_data: 'rq:ok:' + id }, { text: '❌ رفض الطلب', callback_data: 'rq:no:' + id }], [{ text: '🔎 جاري بحث الإمكانية', callback_data: 'rq:hold:' + id }, { text: '☑️ تم التنفيذ', callback_data: 'rq:done:' + id }]];
    if (eventType === 'req_new') rows.push([{ text: '🕓 تسجيل الطلب وجاري تأكيده', callback_data: 'rq:reg:' + id }]);
    kb = { inline_keyboard: rows };
  }
  return { text: hbAlertText(eventType, p, cfg.style || 'detailed', cfg, tz), kb };
}

// 🛂 (677 · V4.897) تنبيه حالة المعتمر في نسك: تجاوز مدة البرنامج / متأخر +90 يوم (أحمر) · خرج من المملكة (أخضر).
//  بلوك لكل معتمر بسطور معنونة (نفس بيانات صف شاشة المتابعة + بياناتنا)، متجمّع برحلتنا (رأس الرحلة بالعدد)، ومتقسّم لكذا رسالة تحت حد تليجرام — من غير قص لأي بيانات.
//  (685 · V4.899) res = متجاوز (ovr/l90) اتحوّل لأي حالة تانية ⇒ أزرق «🔄 تغيّرت حالة متجاوز — اتحلّت؟» + «الحالة: السابقة → الجديدة» + وقت التغيير.
const VST_LBL = { ovr: 'تجاوز مدة البرنامج', l90: 'متأخر عن المغادرة — متواجد أكتر من 90 يوم', out: 'خرج من المملكة', res: 'تغيّرت حالة متجاوز' };
export function visaStMsgs(p, lim) {
  p = p || {}; lim = lim || 3900;
  const rows = Array.isArray(p.rows) ? p.rows : [], out = p.cls === 'out', res = p.cls === 'res', D = (v) => (v === undefined || v === null || v === '' ? '—' : esc(v));
  const head = (p.sum ? '📋 <b>ملخص المتجاوزين الحاليين</b> (بطلب المدير)\n' : '') + (out ? '✅🟢 <b>خرج من المملكة</b>' : res ? '🔄🔵 <b>تغيّرت حالة متجاوز — اتحلّت؟</b>' : '⚠️🔴 <b>' + esc(VST_LBL[p.cls] || p.cls || '') + '</b>') + ' — <b>' + rows.length + '</b> معتمر\n🏢 ' + esc(p.co || '—') + ' · وكيل مسار: ' + esc(p.agent || '—');
  const byTrip = []; const ix = {};
  rows.forEach((r) => { const k = r.t || ''; if (!(k in ix)) { ix[k] = byTrip.length; byTrip.push({ t: k, go: r.go || '', rows: [] }); } byTrip[ix[k]].rows.push(r); });
  const blocks = [];   // [نص, رأس الرحلة]
  byTrip.forEach((g) => {
    const th = '\n🚌 <b>' + (g.t ? esc(g.t) : 'مش مربوط برحلة عندنا') + '</b> — عدد ' + g.rows.length + (g.go ? ' · سفر ' + esc(g.go) : '');
    g.rows.forEach((r, i) => {
      const L = ['━━━━━━━━━━', '👤 <b>' + D(r.nm) + '</b>' + (r.nm2 && r.nm2 !== r.nm ? ' (عندنا: ' + esc(r.nm2) + ')' : ''),
        '🛂 الجواز: <code>' + D(r.pp) + '</code> · ينتهي: ' + D(r.pexp),
        '👥 العميل: <b>' + D(r.c) + '</b>',
        '🎫 التأشيرة: ' + D(r.vno) + (r.mofa ? ' · موفا ' + esc(r.mofa) : '') + ' · ' + D(r.vst) + ' · ' + D(r.vtype) + (r.vext ? ' · تمديد: ' + esc(r.vext) : ''),
        res ? '⛔ الحالة السابقة: ' + D(r.pst || VST_LBL[r.prev]) + '\n🔄 الحالة الجديدة: <b>' + D(r.evst || r.st) + '</b>\n🕒 وقت التغيير: ' + D(r.chg)
          + (r.ndays ? '\n🗓 <b>مدة البرنامج: ' + esc(r.ndays) + ' يوم · نهاية البرنامج: ' + D(r.xexp) + '</b>' + (r.xpast ? ' <i>(فاتت — نسك لسه ما سجّلش مدة جديدة)</i>' : '') : '')   /* (723) التمديد = مدة برنامج جديدة في نسك */
          : '📌 حالة المعتمر: <b>' + D(r.st || r.evst) + '</b>',
        '🛬 الدخول: ' + D(r.entry) + ' ' + D(r.etime) + ' · ✈️ ' + D(r.flt) + ' · 🏢 ' + D(r.port),
        '⏳ إقامة <b>' + D(r.stay) + '</b> يوم / برنامج ' + D(r.prog) + ' يوم · 🔢 الحدود: <code>' + D(r.border) + '</code>'];
      if (out) L.push('🛫 <b>الخروج: ' + D(r.exit) + ' ' + D(r.xtime) + ' · ✈️ ' + D(r.dflt) + ' · 🏢 ' + D(r.xport) + '</b>' + (r.prev ? '\n↩️ كان: ' + esc(VST_LBL[r.prev] || r.prev) : ''));
      L.push('📁 المجموعة: ' + D(r.gno) + (r.gname ? ' — ' + esc(r.gname) : '') + ' · 🇸🇦 الوكيل: ' + D(r.ag || p.agent));
      blocks.push([(i === 0 ? th + '\n' : '\n') + L.join('\n'), th]);
    });
  });
  const msgs = []; let cur = head, curTrip = '';
  blocks.forEach(([b, th]) => {
    if (cur.length + b.length > lim && cur !== head) { msgs.push(cur); cur = head + ' <i>(تابع)</i>' + (b.indexOf(th) === 0 ? '' : th + ' <i>(تابع)</i>'); }
    while (b.length > lim) { const cut = b.lastIndexOf('\n', lim - cur.length - 10) > 0 ? b.lastIndexOf('\n', lim - cur.length - 10) : lim - cur.length - 10; msgs.push(cur + b.slice(0, cut)); cur = head + ' <i>(تابع)</i>'; b = b.slice(cut); }
    cur += b; curTrip = th;
  });
  msgs.push(cur + '\n━━━━━━━━━━\n<i>' + (out ? 'المعتمر خرج — مفيش إجراء مطلوب.' : res ? 'اتأكد إن وضعه اتوفّق فعلاً — متابعة التأشيرات ← 🚨 تجاوزات' : 'تابعهم من البرنامج: متابعة التأشيرات ← 🚨 تجاوزات') + '</i>');
  return msgs.length > 1 ? msgs.map((m, i) => m + '\n<i>(' + (i + 1) + '/' + msgs.length + ')</i>') : msgs;
}
// 🧭 (679) نسخة تليجرام من تنبيه جرس اتوجّه للتليجرام من «توجيه التنبيهات»
export function nrText(p) {
  p = p || {};
  return '🔔 <b>' + esc(p.name || p.t || 'تنبيه') + '</b>\n' + esc(String(p.text || '').replace(/\s*⟦[^⟧]*⟧/g, '')) + (p.client ? '\n👥 العميل: ' + esc(p.client) : '') + (p.trip ? '\n🚌 الرحلة: ' + esc(p.trip) : '');
}
// الجهات: route.chat (من التوجيه) ⇒ هي بس · غير كده تنبيه المعتمرين ⇒ جروبات «تنبيهات التليجرام» اللي فيها الشركة (أو كل الشركات) ⇒ وإلا الجروب القديم
export function visaTargets(P, p) {
  const J = (k) => { try { return JSON.parse(P[k] || 'null') || {}; } catch (e) { return {}; } };
  const rt = (p && p.route) || {};
  if (rt.chat) return [String(rt.chat)];
  const gs = (J('TG_ALERT_CFG').groups || []).filter((g) => g && g.chatId && (!(g.companies || []).length || (g.companies || []).indexOf(p.co) >= 0)).map((g) => String(g.chatId));
  if (gs.length) return Array.from(new Set(gs));
  return P.TELEGRAM_CHAT_ID ? [String(P.TELEGRAM_CHAT_ID)] : [];
}

// 🔧 (mig957 · الدفعة 5) أداة «إصلاح ويب هوك البوتات» من edge = _tgRelayBots_ + _tgRelayUrl_ في Code.gs بس من gas_props:
//   الأساس = TELEGRAM_HOOK_BASEURL|APP_EXEC_URL (dev ⇒ exec) · TG_RELAY_ON=1 ⇒ دالة tg ?tgw=<secret>&q=<استعلام البوت> · التوكنات: الرئيسي TELEGRAM_BOT_TOKEN
//   (الإعاشة TGCC_CFG.token لو مختلف) · الحسابات GLBOT_TOKEN+GLBOT_HOOK · الحجوزات TELEGRAM_TOKEN لو TELEGRAM_BOT_MODE=webhook (+TELEGRAM_HOOK_SECRET).
//   بترجع [{ name, token, url, up }] — التوكنات والرابط ما يتطبعوش للمستخدم (الـcaller بيرجّع الاسم والنتيجة بس).
export function tgExecBaseP(P) {
  let u = String((P || {}).TELEGRAM_HOOK_BASEURL || (P || {}).APP_EXEC_URL || '').trim(); if (!u) return '';
  u = u.split('?')[0].split('#')[0].replace(/\/+$/, '');
  if (/\/dev$/.test(u)) u = u.replace(/\/dev$/, '/exec'); else if (!/\/exec$/.test(u) && /\/macros\/s\//.test(u)) u += '/exec';
  return u;
}
export function tgRelayUrlP(P, q) {
  P = P || {}; const exec = tgExecBaseP(P), full = exec + (q ? '?' + q : '');
  if (P.TG_RELAY_ON !== '1') return full;
  const sup = String(P.SUPA_URL || '').replace(/\/+$/, ''), rs = String(P.TG_RELAY_SECRET || ''); if (!sup || !rs) return full;
  return sup + '/functions/v1/' + (P.TG_RELAY_FN || 'tg') + '?tgw=' + encodeURIComponent(rs) + (q ? '&q=' + encodeURIComponent(q) : '');
}
export function tgFixBots(P) {
  P = P || {}; const bots = [], up = ['message', 'callback_query'];
  const main = String(P.TELEGRAM_BOT_TOKEN || '');
  if (main) bots.push({ name: 'البوت الرئيسي', token: main, url: tgRelayUrlP(P, ''), up });
  let cc = {}; try { cc = JSON.parse(P.TGCC_CFG || '{}') || {}; } catch { cc = {}; }
  if (cc.token && cc.token !== main) bots.push({ name: 'بوت اتفاقيات الإعاشة', token: String(cc.token), url: tgRelayUrlP(P, 'bot=catering'), up });
  if (P.GLBOT_TOKEN && P.GLBOT_HOOK) bots.push({ name: 'بوت الحسابات', token: String(P.GLBOT_TOKEN), url: tgRelayUrlP(P, 'glbot=' + P.GLBOT_HOOK), up });
  if (P.TELEGRAM_TOKEN && P.TELEGRAM_HOOK_SECRET && String(P.TELEGRAM_BOT_MODE || '') === 'webhook') bots.push({ name: 'بوت الحجوزات', token: String(P.TELEGRAM_TOKEN), url: tgRelayUrlP(P, 'tghook=' + P.TELEGRAM_HOOK_SECRET), up: up.concat(['my_chat_member']) });
  return bots.filter((b) => b.url);
}
