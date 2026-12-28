// بيئة تشغيل كود Apps Script (ملفات .gs كما هي) داخل Edge Function / Node — V4.445
// • الكود متزامن والشبكة غير متزامنة ⇒ «إعادة تشغيل بشريط مسجَّل»: كل نداء شبكة يُخدَم من لقطة محمَّلة مسبقاً، أو يُؤجَّل (كتابات طبقة التخزين:
//   ردّها معروف مسبقاً)، أو يُعلَّق التشغيل ⇒ يُنفَّذ النداء فعلاً ويُسجَّل ردّه ثم يُعاد التشغيل من البداية (حتمي: ساعة افتراضية + عشوائية بذرية).
// • كل تشغيل نسخة جديدة من الكود (لا حالة مشتركة بين الطلبات). الكتابات المؤجلة تُنفَّذ بالترتيب بعد نجاح التشغيل.
import { createHash } from 'node:crypto';
import { Buffer } from 'node:buffer';
import { gzipSync, gunzipSync } from 'node:zlib';

const FN_CACHE = { src: null, fn: null };
// (V4.565) إصلاح نطاق سبق تلويثه (عامل/صفحة حمّلت إصداراً أقدم): إعادة كل دالة عامة ملفوفة بغلاف Perf.gs إلى أصلها — مرة واحدة
function unwrapHostGlobals() {
  const G = globalThis;
  try { if (!G.__perfInstalled__) return; } catch (e) { return; }
  try { Object.keys(G).forEach((k) => { try { const f = G[k]; if (typeof f === 'function' && typeof f._perfOrig_ === 'function') G[k] = f._perfOrig_; } catch (e) { /* خاصية للقراءة فقط */ } }); } catch (e) { /* */ }
  try { delete G.__perfInstalled__; } catch (e) { try { G.__perfInstalled__ = 0; } catch (e2) { /* */ } }
}
class Suspend { constructor(kind, data) { this.kind = kind; this.data = data; this.__gasSuspend = true; try { this.at = String(new Error().stack || '').split('\n').slice(2, 7).map((l) => l.trim().replace(/^at /, '').replace(/\(?(file|https?):\/\/\S*\/([^/\s:]+:\d+:\d+)\)?/, '$2')).join(' < ').slice(0, 300); } catch (e) { this.at = ''; } } }   // ليس خطأً: طلب «حمِّل هذا ثم أعد التشغيل»
const SUSP = (e) => e && e.__gasSuspend;
const RE = (S) => S.suspended;   // إعادة رمي التعليق القائم (الكود التقط الأول وتابع)
// (V4.455) تشغيل «قراءة فقط» بلا قفل: أول محاولة كتابة (مؤجلة/خاصية/طلب غير معروف/نداء خارجي) ⇒ NEED_LEASE قبل أي أثر ⇒ يعاد التشغيل بالقفل
const NEED_LEASE = 'GAS_NEED_LEASE';
const READ_RPC_RX = /^rpc\/(cs_get|cs_stamps|cs_fix_state|store_read|gl_entry_ver_raw|gas_whoami|gas_snapshot|gas_gl_rows|gas_hb_snap|gas_props_all|rx_\w+|app_kv_get\w*)$/;
// (V4.462) نداءات خارجية للقراءة فقط مسموحة بلا قفل: سحب تحديثات تليجرام (لا يتقدّم offset إلا بنداء لاحق بعد حفظه) وفحص الحالة
const READ_EXT_RX = /^https:\/\/api\.telegram\.org\/bot[^/]+\/(getUpdates|getWebhookInfo|getMe|getChat)\b/;
const TG_SEND_RX = /^https:\/\/api\.telegram\.org\/bot[^/]+\/(sendMessage|editMessageText|editMessageReplyMarkup|editMessageCaption|answerCallbackQuery|sendChatAction|sendDocument|sendPhoto|sendMediaGroup|deleteMessage|pinChatMessage)(\?|$)/;
const NOTE_OP_RX = /^(rpc\/(kv_set|dv_set|bot_mark|store_mirror_prune|ai_chat_put|ai_chat_del|gas_done_put|hb_changelog_add|hb_tg_seen|diag_kv_put|tg_edge_note|gas_once|app_presence_put|hbx_\w+|cd_att_\w+|glbot_pt_find|trip_nn_due|visa_drive_pending|bk_id_used|bk_att_purge_list|cd_mirror_mode|einv_idocr_on|ae_\w+)$|audit_log|gl_aux|read_cache)/;   // (V4.989) كتابات لا تمنع إعادة الطلب من مسار آخر (كاش/علامات/سجل)
const FREE_RPC_RX = /^rpc\/(hb_changelog_add|hb_tg_seen)$/;   // إلحاق ذرّي بالقاعدة: لا يقرأ صورة جدول ولا يحتاج قفل الكتابة
const HEAVY_RX = /^(hb_changelog|hb_tg_queue|hb_payments)$/;
const needLease = (why) => { const e = new Error(NEED_LEASE + ': ' + why); e.needLease = true; return e; };

// ---------- أدوات ----------
function prng(seed) { let s = seed >>> 0 || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }
function tzName(tz) { const m = /^(?:GMT|UTC)([+-])(\d{1,2})(?::?(\d{2}))?$/.exec(String(tz || '')); if (m && !m[3]) return 'Etc/GMT' + (m[1] === '+' ? '-' : '+') + (+m[2]); return tz || 'Africa/Cairo'; }
function parts(d, tz) {
  const f = new Intl.DateTimeFormat('en-US', { timeZone: tzName(tz), year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23', weekday: 'short' });
  const o = {}; for (const p of f.formatToParts(d)) o[p.type] = p.value; return o;
}
// (V4.455) التوقيت المحلي = منطقة السكربت (كما في Apps Script) بدل UTC بيئة Edge: إزاحة المنطقة عند لحظة ما + تحويل «وقت محلي» ⇒ لحظة
function tzKit(tz) {
  const f = new Intl.DateTimeFormat('en-US', { timeZone: tzName(tz), year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
  const C = new Map(), Q = 900000;
  const off = (ms) => {
    if (!isFinite(ms)) return 0;
    const k = Math.floor(ms / Q); let v = C.get(k);
    if (v === undefined) { const o = {}; for (const p of f.formatToParts(new Date(k * Q))) o[p.type] = p.value; const u = new Date(0); u.setUTCFullYear(+o.year, +o.month - 1, +o.day); u.setUTCHours(+o.hour % 24, +o.minute, +o.second, 0); v = u.getTime() - k * Q; C.set(k, v); }
    return v;
  };
  const fromLocal = (L) => { if (!isFinite(L)) return NaN; const o1 = off(L - off(L)); return L - o1; };
  return { off, fromLocal };
}
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONL = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYL = { Sun: 'Sunday', Mon: 'Monday', Tue: 'Tuesday', Wed: 'Wednesday', Thu: 'Thursday', Fri: 'Friday', Sat: 'Saturday' };
function formatDate(d, tz, pat) {
  if (!(d instanceof Date)) d = new Date(d);
  const p = parts(d, tz), ms = String(d.getUTCMilliseconds()).padStart(3, '0'), H = +p.hour, mo = +p.month;
  let out = '', i = 0; pat = String(pat);
  while (i < pat.length) {
    const c = pat[i];
    if (c === "'") { const j = pat.indexOf("'", i + 1); out += j < 0 ? pat.slice(i + 1) : (j === i + 1 ? "'" : pat.slice(i + 1, j)); i = j < 0 ? pat.length : j + 1; continue; }
    if (!/[A-Za-z]/.test(c)) { out += c; i++; continue; }
    let n = 1; while (pat[i + n] === c) n++;
    const v = { y: n === 2 ? p.year.slice(-2) : p.year, M: n >= 4 ? MONL[mo - 1] : n === 3 ? MON[mo - 1] : n === 2 ? p.month : String(mo), d: n >= 2 ? p.day : String(+p.day),
      H: n >= 2 ? p.hour : String(H), h: String(H % 12 || 12).padStart(n, '0'), m: n >= 2 ? p.minute : String(+p.minute), s: n >= 2 ? p.second : String(+p.second),
      S: ms.slice(0, n), a: H < 12 ? 'AM' : 'PM', E: n >= 4 ? DAYL[p.weekday] : p.weekday, Z: '', z: '', X: '' }[c];
    out += v === undefined ? c.repeat(n) : v; i += n;
  }
  return out;
}
const toBytes = (x) => (typeof x === 'string' ? Array.from(Buffer.from(x, 'utf8')) : Array.from(x || []));
// (V4.525) ملفات كبيرة (صور/PDF بالميغابايت): المصفوفة الموقَّعة تُحسب مرة وتبقى مربوطة بمخزنها (__buf/__signed) ⇒ لا تحويل متكرر مع كل إعادة تشغيل
const signed = (buf) => { if (buf && buf.__signed) return buf.__signed; const a = Array.from(buf).map((b) => (b > 127 ? b - 256 : b)); try { if (a.length > 4096) { Object.defineProperty(a, '__buf', { value: buf, enumerable: false }); Object.defineProperty(buf, '__signed', { value: a, enumerable: false }); } } catch (e) {} return a; };
const unsigned = (a) => (a && a.__buf ? a.__buf : Buffer.from((a || []).map((b) => b & 255)));
function blob(data, type, name) {
  const bytes = typeof data === 'string' ? Buffer.from(data, 'utf8') : Buffer.isBuffer(data) ? data : unsigned(data);   // (V4.567) مخزن جاهز (ملف محوَّل) بلا تحويله لمصفوفة أرقام
  const o = { getBytes: () => signed(bytes), getDataAsString: () => bytes.toString('utf8'), getContentType: () => type || 'application/octet-stream', getName: () => name || '',
    setName: (n) => { name = n; return o; }, setContentType: (t) => { type = t; return o; }, copyBlob: () => blob(signed(bytes), type, name), _buf: bytes };
  return o;
}

// (V4.523) بديل تحويل HTML⇒PDF على الخادم (كان محوّل Google): الملف يُرسَل HTML مستقلاً بشريط «حفظ PDF» — يولَّد الـPDF على جهاز المستلم
// (V4.570) البديل الاحتياطي حين يتعذّر المحوّل: صفحة HTML مستقلة تُنتج على جهاز المستلم PDF مقسّماً لصفحات A4 وصورة FHD منسّقتين.
//   • تخطيط ثابت بعرض صفحة A4 (794px) مهما كان الجهاز — كان يُرسم بعرض شاشة الهاتف فيُقتطع ويختلّ التنسيق.
//   • الخطوط العربية (Tajawal/Cairo) تُحمَّل وتُنتظر قبل الرسم · الصورة بعرض ≈1920px · PDF: تقسيم صفحات لا يقطع الصفوف ويكرر رأس الجدول.
//   • مشاركة مباشرة للملف (الموبايل) أو تنزيله، ونسخ الصورة للحافظة حيث يسمح المتصفح.
function pdfHtmlBlob(html, name) {
  let nm = String(name || 'مستند').replace(/\.(html?|pdf)$/i, '');
  const build = () => {
    const land = /@page\s*\{[^}]*landscape/i.test(html), W = land ? 1123 : 794;
    const css = '<style id="__fbcss">html,body{margin:0;background:#e5e7eb}#__pg{width:' + W + 'px;margin:0 auto;background:#fff;box-sizing:border-box;padding:18px 20px;font-family:Tajawal,Cairo,Tahoma,Arial,sans-serif}' +
      '#__pg table{max-width:100%}#__pg img{max-width:100%}#__bar{position:sticky;top:0;z-index:2147483647;background:#0f3d33;padding:10px 6px;text-align:center;font-family:Tahoma,Arial,sans-serif;direction:rtl;box-shadow:0 2px 8px rgba(0,0,0,.25)}' +
      '#__bar button{font:bold 15px Tahoma,Arial;padding:10px 16px;margin:3px;border:0;border-radius:10px;cursor:pointer}#__bar .p{background:#c8a24a;color:#111}#__bar .i{background:#16a34a;color:#fff}#__bar .c{background:#fff;color:#0f3d33}#__bar .w{background:#334155;color:#fff}' +
      '#__msg{color:#fde68a;font:13px Tahoma,Arial;margin-top:4px;min-height:16px}@media print{#__bar{display:none!important}html,body{background:#fff}#__pg{width:auto;padding:0;margin:0}}</style>';
    const fonts = /fonts\.googleapis\.com\/css/i.test(html) ? '' : '<link href="https://fonts.googleapis.com/css2?family=Tajawal:wght@400;500;700;800&family=Cairo:wght@400;600;700;800&display=swap" rel="stylesheet">';
    const bar = '<div id="__bar"><button class="p" onclick="__savePdf()">📄 حفظ / مشاركة PDF</button><button class="i" onclick="__saveImg(false)">🖼 صورة FHD</button>' +
      '<button class="c" onclick="__saveImg(true)">📋 نسخ الصورة</button><button class="w" onclick="window.print()">🖨 طباعة</button><div id="__msg"></div></div>';
    const js = '<script src="https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js"></' + 'script><script src="https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js"></' + 'script><script>' +
      'var __NM=' + JSON.stringify(nm) + ',__W=' + W + ',__L=' + (land ? 'true' : 'false') + ';' +
      'function __m(t){var e=document.getElementById("__msg");if(e)e.textContent=t||"";}' +
      'function __ready(){return (document.fonts&&document.fonts.ready?document.fonts.ready:Promise.resolve()).then(function(){return new Promise(function(r){setTimeout(r,150);});});}' +
      'function __shot(scale){var pg=document.getElementById("__pg");if(!window.html2canvas)return Promise.reject(new Error("تعذّر تحميل أداة الرسم — تحقق من الاتصال"));' +
      'return __ready().then(function(){return html2canvas(pg,{scale:scale,useCORS:true,backgroundColor:"#ffffff",windowWidth:__W+60,width:pg.offsetWidth,height:pg.scrollHeight,scrollX:0,scrollY:-window.scrollY});});}' +
      'function __out(blob,fn,type){try{var f=new File([blob],fn,{type:type});if(navigator.canShare&&navigator.canShare({files:[f]})){return navigator.share({files:[f],title:fn}).catch(function(){});}}catch(e){}' +
      'var a=document.createElement("a");a.href=URL.createObjectURL(blob);a.download=fn;document.body.appendChild(a);a.click();a.remove();}' +
      'function __saveImg(copy){__m("⏳ جارٍ تجهيز الصورة…");var p=__shot(1920/__W).then(function(c){return new Promise(function(r){c.toBlob(r,"image/png");});});' +
      'if(copy&&navigator.clipboard&&window.ClipboardItem){navigator.clipboard.write([new ClipboardItem({"image/png":p})]).then(function(){__m("✅ نُسخت الصورة — الصقها في المحادثة");},function(){__m("المتصفح لا يسمح بالنسخ هنا — سيُحفظ الملف");p.then(function(b){__out(b,__NM+".png","image/png");});});return;}' +
      'p.then(function(b){__m("");__out(b,__NM+".png","image/png");},function(e){__m("تعذّرت الصورة: "+e.message);});}' +
      // PDF: لقطة واحدة عالية الدقة ثم تقطيعها لصفحات A4 عند حدود الصفوف (لا يُقطع صف) مع تكرار رأس الجدول أعلى كل صفحة تالية
      'function __savePdf(){__m("⏳ جارٍ تجهيز PDF…");var pg=document.getElementById("__pg"),S=2.2;__shot(S).then(function(c){var J=window.jspdf&&window.jspdf.jsPDF;if(!J)throw new Error("تعذّر تحميل أداة PDF");' +
      'var pdf=new J({unit:"pt",format:"a4",orientation:__L?"landscape":"portrait"}),PW=pdf.internal.pageSize.getWidth(),PH=pdf.internal.pageSize.getHeight(),M=18,k=(PW-2*M)/c.width,pagePx=Math.floor((PH-2*M)/k);' +
      'var top0=pg.getBoundingClientRect().top,cuts=[],th=null,thH=0;[].forEach.call(pg.querySelectorAll("tr"),function(tr){var r=tr.getBoundingClientRect();cuts.push([Math.round((r.top-top0)*S),Math.round((r.bottom-top0)*S)]);});' +
      'var hd=pg.querySelector("thead");if(hd){var hr=hd.getBoundingClientRect();th=[Math.round((hr.top-top0)*S),Math.round((hr.bottom-top0)*S)];thH=th[1]-th[0];}' +
      'var y=0,first=true,n=0;while(y<c.height-2){var room=first?pagePx:pagePx-(th&&y>th[1]?thH:0),end=Math.min(c.height,y+room);if(end<c.height){var best=0;cuts.forEach(function(t){if(t[1]<=end&&t[1]>y+room*0.4&&t[1]>best)best=t[1];});if(best)end=best;}' +
      'var sh=end-y,addH=(!first&&th&&y>th[1])?thH:0,cv=document.createElement("canvas");cv.width=c.width;cv.height=sh+addH;var g=cv.getContext("2d");g.fillStyle="#fff";g.fillRect(0,0,cv.width,cv.height);' +
      'if(addH)g.drawImage(c,0,th[0],c.width,thH,0,0,c.width,thH);g.drawImage(c,0,y,c.width,sh,0,addH,c.width,sh);if(n)pdf.addPage();n++;pdf.addImage(cv.toDataURL("image/jpeg",0.88),"JPEG",M,M,c.width*k,(sh+addH)*k);' +
      'pdf.setFontSize(8);pdf.setTextColor(120);pdf.text(String(n),PW/2,PH-6,{align:"center"});y=end;first=false;}' +
      'var b=pdf.output("blob");__m("");__out(b,__NM+".pdf","application/pdf");}).catch(function(e){__m("تعذّر PDF: "+e.message+" — جرّب الطباعة");});}' +
      '</' + 'script>';
    let h = String(html);
    h = h.replace(/<meta[^>]+name=["']?viewport[^>]*>/ig, '');
    const head = '<meta name="viewport" content="width=' + (W + 40) + '">' + fonts + css;
    h = /<head[^>]*>/i.test(h) ? h.replace(/<head[^>]*>/i, (m) => m + head) : (/<html[^>]*>/i.test(h) ? h.replace(/<html[^>]*>/i, (m) => m + '<head><meta charset="utf-8">' + head + '</head>') : '<!DOCTYPE html><html dir="rtl" lang="ar"><head><meta charset="utf-8">' + head + '</head><body>' + h + '</body></html>');
    if (/<body[^>]*>/i.test(h)) h = h.replace(/<body[^>]*>/i, (m) => m + bar + '<div id="__pg">').replace(/<\/body>/i, '</div>' + js + '</body>');
    else h = h + bar + js;
    return Buffer.from(h, 'utf8');
  };
  const o = { getBytes: () => signed(build()), getDataAsString: () => build().toString('utf8'), getContentType: () => 'text/html', getName: () => nm + '.html',
    setName: (n) => { nm = String(n || nm).replace(/\.(html?|pdf)$/i, ''); return o; }, setContentType: () => o, copyBlob: () => pdfHtmlBlob(html, nm), getAs: () => o, __pdfHtml: true };
  Object.defineProperty(o, '_buf', { get: build });
  return o;
}

// ---------- الجلسة: الشريط + اللقطة + الكتابات المؤجلة ----------
export class GasSession {
  constructor(opt) {
    this.o = opt;                       // {src, db(rpc), http(fetch-like), props, session, tz, now}
    this.tape = []; this.snap = { vers: {}, meta: {}, rows: {} }; this.gl = {}; this.props0 = Object.assign({}, opt.props || {}); this.props = Object.assign({}, this.props0);
    this.propW = {}; this.cacheShared = opt.cache || new Map(); this.t0 = opt.now || Date.now(); this.seed = (opt.seed || (Math.random() * 4294967296)) >>> 0; this.runs = 0; this.need = new Set();
  }
  // ===== تحميل اللقطة =====
  // اللقطة مع ذاكرة على مستوى العامل (opt.snapCache): لا يُعاد جلب جدول لم يتغيّر إصداره منذ طلب سابق
  async loadTables(tbls) {
    const C = this.o.snapCache || null;
    if (!this.versLoaded) {
      const v = await this.o.db('gas_snapshot', { p_tbls: [] });
      this.snap.vers = v.vers || {}; this.glver = v.glver || {}; this.csver = v.csver || {}; this.versLoaded = true;
    }
    const want = (tbls || Object.keys(this.snap.vers)).filter((t) => !this.snap.rows[t]);
    const fetchList = [];
    want.forEach((t) => {
      const c = C && C.get('t:' + t);
      if (c && String(c.ver) === String(this.snap.vers[t])) { this.snap.rows[t] = c.rows; this.snap.meta[t] = c.meta; }
      else fetchList.push(t);
    });
    if (fetchList.length) {
      const r = await this.o.db('gas_snapshot', { p_tbls: fetchList });
      Object.assign(this.snap.meta, r.meta || {}); Object.assign(this.snap.rows, r.rows || {});
      fetchList.forEach((t) => { if (C && this.snap.rows[t]) C.set('t:' + t, { ver: (r.vers || {})[t], rows: this.snap.rows[t], meta: this.snap.meta[t] }); });
    }
    // (V4.564) البوت: سجل الدفعات من المصدر الموحّد (الدفتر المبني من القيود) بدل جدول النسخ الموقوف — للقراءة فقط
    if (this.o.unifiedPay && want.indexOf('hb_payments') >= 0) {
      try { const u = await this.o.db('gas_hb_pay_rows', {}); if (u && u.gl && Array.isArray(u.rows)) { this.snap.rows.hb_payments = u.rows; this.payU = true; } } catch (e) { /* 170 لم يُشغَّل ⇒ الجدول كما هو */ }
    }
    if (!tbls) Object.keys(this.snap.vers).forEach((t) => { if (!this.snap.rows[t]) this.snap.rows[t] = []; });
    Array.from(this.need).forEach((t) => { if (!this.snap.rows[t]) { this.snap.rows[t] = []; this.snap.meta[t] = { hdr: [], exists: false }; } });
    (tbls || []).forEach((t) => { if (!this.snap.rows[t]) { this.snap.rows[t] = []; this.snap.meta[t] = { hdr: [], exists: false }; } });
    this.need.clear();
  }
  // (V4.456) صورة شيت موصول (cs_get) بالذاكرة بين الطلبات بإصدارها (082) — نص الرد نفسه كما يعيده PostgREST
  async loadCs(code) {
    if (!this.cs) this.cs = {};
    if (this.cs[code]) return;
    const C = this.o.snapCache || null, v = String((this.csver || {})[code] ?? ''), c = C && C.get('cs:' + code);
    if (c && v !== '' && c.ver === v) { this.cs[code] = c.r; return; }
    const r = await this.o.http({ m: 'post', p: 'rpc/cs_get', b: { p_code: code } });
    this.cs[code] = r;
    if (C && v !== '' && r && r.code < 300) C.set('cs:' + code, { ver: v, r });
  }
  // مجموعة الجدول: hb_* / gl_* تُجلب معاً (طلب واحد بدل إعادة تشغيل لكل جدول) — ولا تحميل لكل الجداول أبداً
  tblGroup(list) {
    const out = new Set(list), all = Object.keys(this.snap.vers), lz = this.o.lazyHeavy ? HEAVY_RX : null;   // (V4.564) البوتات: السجلات الكبيرة لا تُجلب إلا إن طُلبت بذاتها
    list.forEach((t) => { if (lz && lz.test(t)) return; const m = /^(hb|gl)_/.exec(t); if (m) all.forEach((x) => { if (x.indexOf(m[1] + '_') === 0 && !(lz && lz.test(x))) out.add(x); }); });
    return Array.from(out);
  }
  // (V4.564) لقطة ملف الحجوزات بذاكرة العامل ما دامت بصمتها (gas_hb_tok) لم تتغيّر — كانت تُجلب كاملة (≈0.6 م.ب + ثانية بالقاعدة) مع كل أمر
  async loadHb() {
    const C = this.o.snapCache || null, c = C && C.get('hb');
    if (c && c.tok && this.o.hbTok) {
      try { const t = await this.o.db('gas_hb_tok', {}); if (t && t.tok && t.tok === c.tok) { this.hb = Object.assign({}, c.snap, { age: t.age, n: t.n }); this.hbHit = true; return; } } catch (e) { /* 170 لم يُشغَّل ⇒ جلب كامل */ }
    }
    this.hb = await this.o.db('gas_hb_snap', {});
    if (C && this.o.hbTok && this.hb && this.hb.tok) C.set('hb', { tok: this.hb.tok, snap: this.hb });
  }
  async loadGl(key) {
    const C = this.o.snapCache || null, v = String((this.glver || {})['gl_' + key] ?? ''), c = C && C.get('gl:' + key);
    if (c && v !== '' && c.ver === v) { this.gl[key] = c.rows; return; }
    // 📉 (V4.691 — 370) الفرق فقط: نسخة القيود والسطور بذاكرة العامل (بالمعرّف) تُحدَّث بما تغيّر منذ آخر رقم تغيير بدل إعادة جلب ≈4 م.ب عند كل تعديل.
    //    ord فريد وغير فارغ بالجدولين ⇒ الترتيب به وحده يطابق gas_gl_rows. أي تعثّر ⇒ الجلب الكامل كما كان.
    if (C && this._glDp) { try { await this._glDp; } catch (e) { /* يكمل */ } if (this.gl[key]) return; }
    if (C) {
      let done_; this._glDp = new Promise((r) => { done_ = r; });
      try {
        let D = C.get('glD');
        const d = await this.o.db('gas_gl_delta', { p_since: D ? D.seq : 0 });
        if (d && Array.isArray(d.e) && Array.isArray(d.l) && d.seq !== undefined) {
          if (!D || d.full || +d.seq < D.seq) D = { seq: 0, e: new Map(), l: new Map() };
          (d.de || []).forEach((k) => D.e.delete(String(k))); (d.dl || []).forEach((k) => D.l.delete(String(k)));
          d.e.forEach((x) => D.e.set(String(x[0]), [+x[1], x[2]]));
          d.l.forEach((x) => D.l.set(String(x[0]) + '|' + String(x[1]), [+x[2], x[3]]));
          D.seq = +d.seq; C.set('glD', D);
          const sorted = (m) => Array.from(m.values()).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
          const E = sorted(D.e), L = sorted(D.l), ve = String((this.glver || {}).gl_entries ?? ''), vl = String((this.glver || {}).gl_lines ?? '');
          this.gl.entries = E; this.gl.lines = L;
          if (ve !== '') C.set('gl:entries', { ver: ve, rows: E }); if (vl !== '') C.set('gl:lines', { ver: vl, rows: L });
          if (this.gl[key]) { done_(); return; }
        }
      } catch (e) { /* 370 غير مطبَّق أو تعثّر ⇒ الجلب الكامل */ }
      done_(); this._glDp = null;
    }
    this.gl[key] = await this.o.db('gas_gl_rows', { p_key: key });
    if (C && v !== '') C.set('gl:' + key, { ver: v, rows: this.gl[key] });
  }
  // ===== التشغيل =====
  instantiate() {
    const S = this, rnd = prng(S.seed), tick = { n: 0 };   // بذرة فريدة لكل طلب وثابتة بين إعادات تشغيله (معرّفات الصفوف لا تتكرر بين الطلبات)
    const clock = () => S.t0 + (tick.n++);
    const K = tzKit(S.o.tz), RD = Date, T = (d) => RD.prototype.getTime.call(d), LP = (d) => { const t = T(d); return new RD(t + K.off(t)); };
    const ABS_RX = /(Z|[+-]\d\d:?\d\d|GMT|UTC)(\s*\(.*\))?\s*$/i, DONLY_RX = /^\s*\d{4}(-\d\d(-\d\d)?)?\s*$/;
    class GDate extends RD {
      constructor(...a) {
        if (a.length === 0) super(clock());
        else if (a.length >= 2) { const u = new RD(0); u.setUTCFullYear(+a[0] >= 0 && +a[0] <= 99 ? 1900 + +a[0] : +a[0], +a[1], a.length > 2 ? +a[2] : 1); u.setUTCHours(+(a[3] || 0), +(a[4] || 0), +(a[5] || 0), +(a[6] || 0)); super(K.fromLocal(u.getTime())); }
        else if (typeof a[0] === 'string') super(GDate.parse(a[0]));
        else super(a[0] instanceof RD ? T(a[0]) : a[0]);
      }
      static now() { return clock(); }
      // (V4.490) نص بلا منطقة زمنية: المضيف يحلّله بمنطقته هو (UTC بـEdge، لكن منطقة جهاز المستخدم بالمتصفح) ⇒ نُلغي إزاحة المضيف أولاً
      //          ثم نطبّق منطقة السكربت — كان التاريخ يزحف يوماً بالمتصفح (حجوزات 17/11 تحت يوم 16/11)
      static parse(x) { const s = String(x), u = RD.parse(s); if (!isFinite(u) || ABS_RX.test(s) || DONLY_RX.test(s)) return u; return K.fromLocal(u - new RD(u).getTimezoneOffset() * 60000); }
      toLocaleDateString(l, o) { return RD.prototype.toLocaleDateString.call(this, l, Object.assign({ timeZone: tzName(S.o.tz) }, o || {})); }
      toLocaleTimeString(l, o) { return RD.prototype.toLocaleTimeString.call(this, l, Object.assign({ timeZone: tzName(S.o.tz) }, o || {})); }
      toLocaleString(l, o) { return RD.prototype.toLocaleString.call(this, l, Object.assign({ timeZone: tzName(S.o.tz) }, o || {})); }
      getFullYear() { return LP(this).getUTCFullYear(); } getMonth() { return LP(this).getUTCMonth(); } getDate() { return LP(this).getUTCDate(); } getDay() { return LP(this).getUTCDay(); }
      getHours() { return LP(this).getUTCHours(); } getMinutes() { return LP(this).getUTCMinutes(); } getSeconds() { return LP(this).getUTCSeconds(); } getMilliseconds() { return LP(this).getUTCMilliseconds(); }
      getYear() { return this.getFullYear() - 1900; }
      getTimezoneOffset() { return -K.off(T(this)) / 60000; }
      _lset(m, a) { const L = LP(this); RD.prototype[m].apply(L, a); return RD.prototype.setTime.call(this, K.fromLocal(L.getTime())); }
      setFullYear(...a) { return this._lset('setUTCFullYear', a); } setMonth(...a) { return this._lset('setUTCMonth', a); } setDate(...a) { return this._lset('setUTCDate', a); }
      setHours(...a) { return this._lset('setUTCHours', a); } setMinutes(...a) { return this._lset('setUTCMinutes', a); } setSeconds(...a) { return this._lset('setUTCSeconds', a); } setMilliseconds(...a) { return this._lset('setUTCMilliseconds', a); }
    }
    const GMath = Object.create(Math); GMath.random = rnd;
    const uuid = () => { const h = Array.from({ length: 32 }, () => Math.floor(rnd() * 16).toString(16)).join(''); return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`; };
    const cache = new Map(), cacheW = [];
    const mkCache = () => ({
      get: (k) => { const v = cache.has(k) ? cache.get(k) : S.cacheShared.get(k); return v && v.exp > clock() ? v.v : null; },
      getAll: (ks) => { const o = {}; ks.forEach((k) => { const c = mkCache().get(k); if (c !== null) o[k] = c; }); return o; },
      put: (k, v, ttl) => { const e = { v: String(v), exp: clock() + (ttl || 600) * 1000 }; cache.set(k, e); cacheW.push([k, e]); },
      putAll: (m, ttl) => Object.keys(m).forEach((k) => mkCache().put(k, m[k], ttl)),
      remove: (k) => { cache.set(k, { v: null, exp: 0 }); cacheW.push([k, null]); }, removeAll: (ks) => ks.forEach((k) => mkCache().remove(k)) });
    const propsSvc = { getProperty: (k) => (Object.prototype.hasOwnProperty.call(S.props, k) ? S.props[k] : null), getProperties: () => Object.assign({}, S.props), getKeys: () => Object.keys(S.props),
      setProperty: (k, v) => { S.props[k] = String(v); S.propW[k] = String(v); return propsSvc; }, setProperties: (m, del) => { if (del) Object.keys(S.props).forEach((k) => { if (!(k in m)) propsSvc.deleteProperty(k); }); Object.keys(m).forEach((k) => propsSvc.setProperty(k, m[k])); return propsSvc; },
      deleteProperty: (k) => { delete S.props[k]; S.propW[k] = null; return propsSvc; }, deleteAllProperties: () => { Object.keys(S.props).forEach((k) => propsSvc.deleteProperty(k)); return propsSvc; } };
    const lock = () => { let h = false; return { waitLock: () => { h = true; }, tryLock: () => (h = true), releaseLock: () => { h = false; }, hasLock: () => h }; };
    // أي وصول خارج طبقة التخزين (ورقة غير منقولة · ملف خارجي · Drive…) يُبطل التشغيل كله حتى لو التقطه الكود ⇒ لا كتابة ⇒ Apps Script
    const unsupported = (what) => () => { S.unsup = S.unsup || what; throw new Error('GAS_EDGE_UNSUPPORTED: ' + what); };
    const known = () => [S.props.GL_SPREADSHEET_ID, S.props.MAIN_SPREADSHEET_ID, 'main'].filter(Boolean);
    const ss = (id) => {
      id = id || 'main';
      if (known().indexOf(id) < 0) unsupported('openById ' + id)();
      return { getId: () => id, getSheetByName: (n) => unsupported('sheet «' + n + '»')(), getSheets: unsupported('getSheets'), insertSheet: unsupported('insertSheet'), deleteSheet: unsupported('deleteSheet'),
        getUrl: () => 'https://docs.google.com/spreadsheets/d/' + id, getSpreadsheetTimeZone: () => S.o.tz, getName: () => 'edge', toast: () => {}, getRange: unsupported('ss.getRange'), getActiveSheet: unsupported('getActiveSheet') };
    };
    const env = {
      Date: GDate, Math: GMath,
      Logger: { log: (...a) => { if (S.o.log) S.o.log(a.join(' ')); } },
      console: { log: () => {}, info: () => {}, warn: () => {}, error: (...a) => { if (S.o.log) S.o.log('ERR ' + a.join(' ')); } },
      Session: { getScriptTimeZone: () => S.o.tz, getActiveUser: () => ({ getEmail: () => '' }), getEffectiveUser: () => ({ getEmail: () => '' }), getTemporaryActiveUserKey: () => 'edge' },
      PropertiesService: { getScriptProperties: () => propsSvc, getUserProperties: () => propsSvc, getDocumentProperties: () => propsSvc },
      CacheService: { getScriptCache: mkCache, getUserCache: mkCache, getDocumentCache: mkCache },
      LockService: { getScriptLock: lock, getDocumentLock: lock, getUserLock: lock },
      SpreadsheetApp: { getActiveSpreadsheet: () => ss(), getActive: () => ss(), openById: (id) => ss(id), openByUrl: unsupported('openByUrl'), flush: () => {}, create: unsupported('SpreadsheetApp.create') },
      ScriptApp: { getService: () => ({ getUrl: () => S.props.WEBAPP_URL || '' }), getProjectTriggers: () => [], newTrigger: unsupported('newTrigger'), deleteTrigger: () => {}, getScriptId: () => 'edge',
        getOAuthToken: unsupported('getOAuthToken'), AuthMode: {}, EventType: {} },
      UrlFetchApp: { fetch: (url, opt) => S.fetch(url, opt || {}), fetchAll: (reqs) => reqs.map((q) => S.fetch(q.url, q)) },
      Utilities: { formatDate, getUuid: uuid, sleep: () => {}, newBlob: (d, t, n) => { const b = blob(d, t, n); b.getAs = (to) => { if (S.props.__EDGE_BOT === '1' && /html/i.test(b.getContentType()) && /pdf/i.test(String(to))) return S.convert({ as: 'pdf', html: b.getDataAsString(), name: b.getName() }) || pdfHtmlBlob(b.getDataAsString(), b.getName()); if (S.props.__EDGE_FILES === '1' && /html/i.test(b.getContentType()) && /pdf/i.test(String(to))) { const c = S.convert({ as: 'pdf', html: b.getDataAsString(), name: b.getName() }); if (c) return c; return unsupported('محوّل PDF غير متاح الآن')(); } return unsupported('Blob.getAs ' + to)(); }; return b; }, formatString: (f, ...a) => { let i = 0; return String(f).replace(/%[sd]/g, () => String(a[i++])); },
        base64Encode: (x) => (typeof x === 'string' ? Buffer.from(x, 'utf8') : unsigned(x)).toString('base64'), base64EncodeWebSafe: (x) => Buffer.from(typeof x === 'string' ? Buffer.from(x, 'utf8') : unsigned(x)).toString('base64url'),
        base64Decode: (s) => { s = String(s); if (s.length < 8192) return signed(Buffer.from(s, 'base64')); const M = (S.b64m = S.b64m || new Map()); let v = M.get(s); if (!v) { v = signed(Buffer.from(s, 'base64')); M.set(s, v); } return v; }, base64DecodeWebSafe: (s) => signed(Buffer.from(String(s), 'base64url')),
        gzip: (b) => blob(signed(gzipSync(b._buf || unsigned(b))), 'application/x-gzip'), ungzip: (b) => blob(signed(gunzipSync(b._buf || unsigned(b))), 'text/plain'),
        computeDigest: (alg, s) => signed(createHash({ MD5: 'md5', SHA_1: 'sha1', SHA_256: 'sha256', SHA_512: 'sha512' }[alg] || 'md5').update(typeof s === 'string' ? Buffer.from(s, 'utf8') : unsigned(s)).digest()),
        computeHmacSha256Signature: unsupported('hmac'), DigestAlgorithm: { MD5: 'MD5', SHA_1: 'SHA_1', SHA_256: 'SHA_256', SHA_512: 'SHA_512' }, Charset: { UTF_8: 'UTF_8' },
        parseDate: (s) => new GDate(s), jsonStringify: JSON.stringify, jsonParse: JSON.parse },
      HtmlService: { createHtmlOutput: unsupported('HtmlService'), createTemplateFromFile: unsupported('HtmlService'), createHtmlOutputFromFile: unsupported('HtmlService') },
      ContentService: { createTextOutput: (t) => ({ setMimeType: function () { return this; }, getContent: () => t }), MimeType: { JSON: 'json', TEXT: 'text' } },
      DriveApp: new Proxy({}, { get: (t, k) => unsupported('DriveApp.' + String(k)) }), MailApp: new Proxy({}, { get: (t, k) => unsupported('MailApp.' + String(k)) }),
      GmailApp: new Proxy({}, { get: (t, k) => unsupported('GmailApp.' + String(k)) }), DocumentApp: new Proxy({}, { get: (t, k) => unsupported('DocumentApp.' + String(k)) }),
      Drive: new Proxy({}, { get: (t, k) => unsupported('Drive.' + String(k)) }),
      __EDGE: S.edgeApi(),
      // 🧱 (V4.565) عزل النطاق العام: كود .gs (Perf.gs) كان «يلفّ» كل دالة يجدها على globalThis — وهنا globalThis هو نطاق الدالة/صفحة المتصفح نفسها،
      //   فلُفَّت fetch وsetTimeout (ودوال الواجهة كلها بالمتصفح) بغلاف يشغّل «حفظ نهاية الطلب» لعالَم .gs قديم عند كل نداء ⇒ تعليق يفلت خطأً «[object Object]»،
      //   وسقوط العامل، وبطء. الآن يرى كود .gs كائناً فارغاً خاصاً به بدل النطاق العام.
      globalThis: {},
    };
    unwrapHostGlobals();
    const names = Object.keys(env);
    // (V4.523) الترجمة مرة واحدة لكل عامل (لا لكل جلسة): نص المصدر نفسه ⇒ الدالة المترجمة نفسها
    if (!S._fn) { if (FN_CACHE.src !== S.o.src) { FN_CACHE.src = S.o.src; FN_CACHE.fn = new Function(...names, S.o.src + '\n;return function (__n) { return eval(__n); };'); } S._fn = FN_CACHE.fn; }
    // (V4.564) التصفير قبل تنفيذ الكود العلوي للملفات: لو طلب الكود العلوي نفسه جدولاً/نداءً (تعليق) يُعامَل كأي تعليق آخر بدل أن يفلت خطأً بلا معنى
    S.pos = 0; S.suspended = null; S.unsup = null; S.cacheW = cacheW;
    const get = S._fn.apply(env.globalThis, names.map((n) => env[n]));
    return get;
  }
  // واجهة يراها كود .gs (edge_overrides)
  edgeApi() {
    const S = this;
    return {
      session: () => S.o.session,
      readTable: (t) => {
        if (S.suspended) throw RE(S);
        if (!S.snap.rows[t] && S.allLoaded) { S.snap.rows[t] = []; S.snap.meta[t] = { hdr: [], exists: false }; }   // لا وجود له بطبقة التخزين
        if (!S.snap.rows[t]) { S.need.add(t); throw (S.suspended = new Suspend('table', t)); }
        return { ver: String(S.verOf(t)), exists: !!(S.snap.meta[t] && S.snap.meta[t].exists !== false), hdr: (S.snap.meta[t] || {}).hdr || [], rows: S.snap.rows[t].slice() };
      },
      vers: (tbls) => { const o = {}; (tbls || Object.keys(S.snap.vers)).forEach((t) => { if (S.snap.vers[t] !== undefined) o[t] = S.snap.vers[t]; }); return o; },
      glRows: (key) => {
        if (S.suspended) throw RE(S);
        if (!S.gl[key]) throw (S.suspended = new Suspend('gl', key));
        return S.gl[key];
      },
      req: (m, p, b, pref) => S.req(m, p, b, pref),
      propChanged: (k) => Object.prototype.hasOwnProperty.call(S.propW, k),
      unsup: (what) => { S.unsup = S.unsup || what; throw new Error('GAS_EDGE_UNSUPPORTED: ' + what); },
      convert: (o) => S.convert(o),
      setDoc: (d) => { S.docNext = d && typeof d === 'object' && d.type ? d : null; },   // (V4.962) بيانات المستند للمولّد بالكود (pdfgen) تُرفق بالتحويل التالي
      // نسخة ملف برنامج الحجوزات (hb_snap): {tbl: [[rn, raw]...]} — قراءة فقط
      hbRows: (tbl) => {
        if (S.suspended) throw RE(S);
        if (!S.hb) throw (S.suspended = new Suspend('hb'));
        if (!(S.hb.n >= 5) || !(S.hb.age <= 900)) { S.unsup = S.unsup || 'hb_snap قديمة أو ناقصة (' + S.hb.age + ' ث)'; throw new Error('GAS_EDGE_UNSUPPORTED: ' + S.unsup); }
        return (S.hb.tables || {})[tbl] || [];
      },
    };
  }
  // 🖨️ (V4.567) تحويل مستند البوت إلى ملف حقيقي (PDF نصّي / صورة PNG) عبر محوّل Google — المستند يُبنى هنا من بيانات القاعدة، والمحوّل لا يقرأ شيئاً.
  //   يعيد Blob أو null (تعذّر ⇒ البديل السابق). نداء خارجي واحد يُسجَّل بالشريط كأي نداء.
  convert(o) {
    // نتيجة تحويل سابقة بالطلب نفسه (التشغيل بلا قفل ثم إعادته بالقفل) ⇒ لا يُحوَّل المستند مرتين
    const CC = this.o.convCache || null, ck = CC ? o.as + ':' + createHash('md5').update(String(o.html || o.pdfB64 || '')).digest('hex') : '';
    // (V4.962) doc:{type,data}: بيانات المستند ⇒ دالة gas تجرّب المولّد بالكود (_shared/pdfgen) قبل أي HTML؛ تُمرَّر صراحةً أو من setDoc (تبقى لحد setDoc(null))
    const doc = (o.doc && o.doc.type ? o.doc : null) || this.docNext || null;
    const mk = (c0) => { const b = blob(c0.buf, c0.ct, c0.name); if (o.html && o.as === 'pdf') b.__srcHtml = o.html; if (doc && o.as === 'pdf') b.__srcDoc = doc; return b; };   // مصدر الـPDF يبقى معه (لتوليد صورته من القالب نفسه)
    if (CC && CC.has(ck)) return mk(CC.get(ck));
    // (V4.568) النداء لعنوان داخلي ثابت يعترضه المنفّذ (دالة gas): محوّل خارجي مستقل (Cloudflare / Gotenberg) ثم محوّل Google احتياطاً — بلا أي سر داخل الشريط
    // (V4.961 · 853) bg: بوت/طابور (مش مستخدم مستني) ⇒ الطابور الداخلي (جهاز الويندوز) يرد 202 {queued,id} لو الجهاز ما خلّصش في 25 ث ⇒ فحص واحد (≤ 15 ث، أو ≤ 10 ث ومعانا قفل gas_lease)
    //   ⇒ لو برضه ما خلصش: الطلب الأصلي تاني بـ noq:true ⇒ المسار القديم (Apps Script) من غير طابور. الميزانية كلها ≤ 40 ث (≤ 30 ث مع القفل) علشان مهلة tg 100 ث وقفل gas_lease 60 ث.
    const bg = this.props.__EDGE_BOT === '1', lease = !!this.props.__LEASE_OWNER, body = { as: o.as, name: String(o.name || ''), html: o.html, pdfB64: o.pdfB64, bg, lease, doc: doc || undefined };
    let res = this.fetch('https://conv.invalid/render', { method: 'post', contentType: 'application/json', muteHttpExceptions: true, payload: JSON.stringify(body) });
    if (res.getResponseCode() === 202) {
      let qd = {}; try { qd = JSON.parse(res.getContentText() || '{}'); } catch (e) { qd = {}; }
      if (qd.queued && qd.id) res = this.fetch('https://conv.invalid/render', { method: 'post', contentType: 'application/json', muteHttpExceptions: true, payload: JSON.stringify({ wait: String(qd.id), lease }) });
      if (res.getResponseCode() !== 200) { if (this.o.log) this.o.log('convert: queue ' + res.getResponseCode() + ' ⇒ noq'); res = this.fetch('https://conv.invalid/render', { method: 'post', contentType: 'application/json', muteHttpExceptions: true, payload: JSON.stringify(Object.assign({ noq: true }, body)) }); }
    }
    const r = res._r || {};
    if (res.getResponseCode() !== 200 || !r.b64) { this.convErr = o.as + ' ' + res.getResponseCode() + ': ' + String(r.text || '').slice(0, 200); if (this.o.log) this.o.log('convert: ' + this.convErr); return null; }
    const M = (this.convM = this.convM || new Map()), mkey = r.b64.length + ':' + r.b64.slice(0, 60); let bl = M.get(mkey);
    if (!bl) { bl = { buf: Buffer.from(r.b64, 'base64'), ct: r.ct || (o.as === 'png' ? 'image/png' : 'application/pdf'), name: '', via: r.name || '' }; M.set(mkey, bl); }
    this.convVia = bl.via; if (CC) CC.set(ck, bl);
    return mk(bl);
  }
  // نداء REST نحو Supabase من كود .gs
  req(m, p, b, pref) {
    if (this.suspended) throw RE(this);
    m = String(m).toLowerCase();
    // قراءات طبقة التخزين من اللقطة (لا تدخل الشريط)
    if (m === 'post' && p === 'rpc/store_vers') {
      if (!this.versLoaded) throw (this.suspended = new Suspend('vers'));
      const o = {}; const ts = b && b.p_tbls ? b.p_tbls : Object.keys(this.snap.vers); ts.forEach((t) => { if (this.snap.vers[t] !== undefined) o[t] = this.verOf(t); });
      return { code: 200, text: JSON.stringify(o) };
    }
    if (m === 'post' && p === 'rpc/cs_get' && b && b.p_code && this.versLoaded) {
      const code = String(b.p_code);
      if (this.cs && this.cs[code]) return this.cs[code];
      throw (this.suspended = new Suspend('cs', code));
    }
    if (m === 'post' && p === 'rpc/store_read') {
      const t = this.edgeApi().readTable(b.p_tbl), off = +b.p_off || 0, lim = +b.p_lim || 1000;
      return { code: 200, text: JSON.stringify({ ver: +t.ver, exists: t.exists, hdr: t.hdr, n: t.rows.length, rows: t.rows.slice(off, off + lim) }) };
    }
    const k = m + ' ' + p + ' ' + (b === undefined || b === null ? '' : JSON.stringify(b));
    const t = this.tape[this.pos];
    if (t) { if (t.k !== k) throw (this.suspended = new Suspend('diverge', { at: this.pos, want: t.k.slice(0, 200), got: k.slice(0, 200) })); this.pos++; return t.r; }
    const def = this.deferable(m, p, b);
    if (def) { this.tape.push({ k, r: def, deferred: true, done: false, free: m === 'post' && FREE_RPC_RX.test(p), req: { m, p, b, pref } }); this.pos++; return def; }
    throw (this.suspended = new Suspend('req', { k, req: { m, p, b, pref } }));
  }
  // (V4.564) كتابة مؤجلة تستلزم قفل الكتابة؟ — رسائل تليجرام (بوت) والإلحاق الذرّي بالقاعدة (free) لا يستلزمانه
  pendW(t) { return !!(t.deferred && !t.done && !(this.o.deferTg && t.ext) && !t.free); }
  // (V4.719) وضع التسجيل (dry + rec): الكتابات المؤجلة تُنقل لقائمة rec بترتيبها الحقيقي قبل أي كتابة فورية وفي النهاية
  recFlush() { this.tape.forEach((t) => { if (t.deferred && !t.done && !t.recd && t.req) { t.recd = true; (this.rec = this.rec || []).push({ req: t.req }); } }); }
  // إصدار الجدول = إصدار اللقطة + عدد ما رفعناه له بهذا التشغيل حتى الآن (حتمي بين إعادات التشغيل)
  verOf(t) { let v = +this.snap.vers[t] || 0; for (let i = 0; i < this.pos && i < this.tape.length; i++) { const x = this.tape[i]; if (x.req && x.req.p === 'rpc/store_put' && x.req.b && x.req.b.p && x.req.b.p.t === t) v++; } return v; }
  // كتابات ردّها معروف مسبقاً ⇒ تُؤجَّل
  deferable(m, p, b) {
    if (m === 'post' && p === 'rpc/store_put') { const t = b && b.p && b.p.t; if (this.payU && t === 'hb_payments') { this.unsup = this.unsup || 'كتابة بسجل الدفعات من البوت'; throw new Error('GAS_EDGE_UNSUPPORTED: ' + this.unsup); } return { code: 200, text: JSON.stringify({ ver: this.verOf(t) + 1, mirror: { ok: 0, err: 0 } }) }; }
    if (m === 'post' && /^rpc\/(gl_store_put|gl_store_delete|kv_set|bot_mark|dv_set|store_mirror_prune|cs_queue|ai_chat_put|ai_chat_del|gas_done_put|hb_changelog_add|hb_tg_seen)$/.test(p)) return { code: 200, text: 'null' };
    if (m === 'post' && /^(app_outbox|gl_outbox|audit_log)(\?|$)/.test(p)) return { code: 201, text: '' };
    if (m === 'post' && /^(gl_aux|read_cache|app_config)\?on_conflict=[\w,]+$/.test(p)) return { code: 201, text: '' };
    return null;
  }
  fetch(url, opt) {
    const base = String(this.props.SUPA_URL || '').replace(/\/+$/, '') + '/rest/v1/';
    // (V4.523) ردّ ثنائي (ملف من تليجرام/صورة): b64 ⇒ بايتات حقيقية بـgetBlob/getContent
    const resp = (r) => { const bl = () => (r.b64 ? blob(signed(Buffer.from(r.b64, 'base64')), r.ct || 'application/octet-stream', r.name || '') : blob(r.text || '', r.ct || 'text/plain'));
      return { _r: r, getResponseCode: () => r.code, getContentText: () => (r.text !== undefined && r.text !== null ? r.text : (r.b64 ? Buffer.from(r.b64, 'base64').toString('utf8') : '')), getBlob: bl, getAs: () => bl(), getContent: () => bl().getBytes(), getHeaders: () => (r.ct ? { 'Content-Type': r.ct } : {}), getAllHeaders: () => (r.ct ? { 'Content-Type': r.ct } : {}) }; };
    if (base.length > 9 && String(url).indexOf(base) === 0) {
      const body = opt.payload === undefined ? undefined : (typeof opt.payload === 'string' ? JSON.parse(opt.payload) : opt.payload);
      return resp(this.req(opt.method || 'get', String(url).slice(base.length), body));
    }
    if (this.suspended) throw RE(this);
    // (V4.523) حمولة ثنائية (Blob) أو نموذج به ملفات ⇒ تُسلَّم للمنفّذ بصيغة قابلة للنقل (payloadB64 / form) بدل كائن لا يُسلسَل
    let P = opt.payload, kp = P ? String(P).slice(0, 2000) : '', o2 = opt;
    const isBlob = (x) => x && typeof x === 'object' && x._buf && typeof x.getBytes === 'function';
    const h8 = (b) => createHash('md5').update(b).digest('hex').slice(0, 12);
    if (isBlob(P)) { o2 = Object.assign({}, opt, { payload: undefined, payloadB64: P._buf.toString('base64') }); kp = 'blob:' + P._buf.length + ':' + h8(P._buf); }
    // (V4.849) مصفوفة بايتات (getContent()/getBytes() — زي Apps Script) ⇒ بايتات حقيقية؛ كانت بتتبعت كنموذج «0=-1&1=-40…» فالصورة بتتخزن بايظة
    else if (Array.isArray(P) || P instanceof Uint8Array) { const bb = Buffer.from(Array.from(P, (x) => x & 255)); o2 = Object.assign({}, opt, { payload: undefined, payloadB64: bb.toString('base64') }); kp = 'bytes:' + bb.length + ':' + h8(bb); }
    else if (P && typeof P === 'object') {
      const form = {}; let hasFile = false; const ks = [];
      Object.keys(P).forEach((k) => { const v = P[k]; if (isBlob(v)) { hasFile = true; form[k] = { b64: v._buf.toString('base64'), type: v.getContentType(), name: v.getName() || 'file' }; ks.push(k + '=blob:' + v._buf.length + ':' + h8(v._buf)); } else { form[k] = v === null || v === undefined ? '' : String(v); ks.push(k + '=' + form[k]); } });
      o2 = Object.assign({}, opt, { payload: undefined, form, formFile: hasFile }); kp = 'form:' + ks.join('&').slice(0, 2000);
    }
    const k = 'ext ' + (opt.method || 'get') + ' ' + url + ' ' + kp;
    const t = this.tape[this.pos];
    if (t) { if (t.k !== k) throw (this.suspended = new Suspend('diverge', { at: this.pos, want: t.k.slice(0, 200), got: k.slice(0, 200) })); this.pos++; return resp(t.r); }
    // (V4.523) البوتات: نداءات الإرسال لتليجرام لا يُستعمل ردّها ⇒ تُؤجَّل (ردّ نجاح افتراضي) وتُنفَّذ بالترتيب بعد اكتمال التشغيل ونجاح الكتابات —
    //   فالأمر يُنفَّذ مرة واحدة (لا إعادة تشغيل لكل رسالة ⇒ أقل استهلاك للمعالج)، وأي انقطاع قبل النهاية لا يترك أثراً (رجوع نظيف للمسار الاحتياطي).
    if (this.o.deferTg && TG_SEND_RX.test(String(url))) { const r0 = { code: 200, text: '{"ok":true,"result":{"message_id":0}}' }; this.tape.push({ k, r: r0, deferred: true, done: false, ext: { url, opt: o2 } }); this.pos++; return resp(r0); }
    throw (this.suspended = new Suspend('req', { k, ext: { url, opt: o2 } }));
  }
  // تنفيذ الكتابات المؤجلة المتراكمة بالترتيب
  // تُنفَّذ كلها بمعاملة واحدة (gas_apply) — كلها أو لا شيء
  async flushDeferred() {
    const pendAll = this.tape.filter((t) => t.deferred && !t.done); if (!pendAll.length) return;
    const free = pendAll.filter((t) => t.req && t.free), pend = pendAll.filter((t) => t.req && !t.free), sends = pendAll.filter((t) => t.ext);
    for (const t of free) { t.done = true; try { await this.o.db(/^rpc\/(\w+)$/.exec(t.req.p)[1], t.req.b || {}); } catch (e) { if (this.o.log) this.o.log('free write ' + t.req.p + ' ' + String(e && e.message || e).slice(0, 160)); } }
    if (pend.length) {
    const ops = pend.map((t) => { const q = t.req, rpc = /^rpc\/(\w+)$/.exec(q.p), tb = /^(\w+)/.exec(q.p)[1];
      if (rpc) return { rpc: rpc[1], b: q.b || {} };
      const oc = /on_conflict=([\w,]+)/.exec(q.p);
      if (oc && tb !== 'audit_log') return { upsert: tb, conflict: oc[1].split(','), rows: [].concat(q.b) };
      return tb === 'audit_log' ? { up: 'audit_log', rows: [].concat(q.b) } : { ins: tb, rows: [].concat(q.b) }; });
    await this.o.db('gas_apply', { ops });
    pend.forEach((t) => { t.done = true; if (!NOTE_OP_RX.test(t.req.p) && !(/^app_outbox/.test(t.req.p) && [].concat(t.req.b).every((x) => x && x.kind === 'audit'))) this.wrote = (this.wrote || 0) + 1; });   // (V4.989) بيانات اتثبّتت فعلاً (مش كاش/سجل تعديلات)
    }
    // رسائل تليجرام المؤجلة: بعد نجاح الكتابات، بالترتيب. رفض وسوم HTML ⇒ إعادة بلا <blockquote> ثم نصاً خاماً (كما كان يفعل tgSendTo_)
    for (const t of sends) {
      t.done = true;
      try {
        let r = await this.o.ext(t.ext);
        const f = t.ext.opt && t.ext.opt.form;
        if (r && r.code === 400 && f && typeof f.text === 'string' && /parse entities|unsupported start tag|can't find end tag/i.test(String(r.text))) {
          const f2 = Object.assign({}, f, { text: f.text.replace(/<\/?blockquote[^>]*>/g, '') });
          r = await this.o.ext({ url: t.ext.url, opt: Object.assign({}, t.ext.opt, { form: f2 }) });
          if (r && r.code === 400) { const f3 = Object.assign({}, f2, { text: f2.text.replace(/<[^>]+>/g, '') }); delete f3.parse_mode; r = await this.o.ext({ url: t.ext.url, opt: Object.assign({}, t.ext.opt, { form: f3 }) }); }
        }
        if (r && r.code !== 200 && this.o.log && !/answerCallbackQuery|sendChatAction/.test(t.ext.url)) this.o.log('tg send ' + r.code + ' ' + String(t.ext.url).replace(/bot[^/]+/, 'bot*').slice(-40) + ' ' + String(r.text).slice(0, 160));
        t.sent = r ? r.code : 0;
      } catch (e) { if (this.o.log) this.o.log('tg send err ' + String(e && e.message || e)); }
    }
  }
  async preload() {
    await this.loadTables([]);
    if (this.o.preload === 'hb') {   // برنامج الحجوزات: جداوله + شيتات الموصل معاً (تشغيل واحد غالباً) — القيود عند الحاجة فقط
      let codes = []; try { const c = JSON.parse(this.props.HB_SRC_CONN || 'null'); if (c && c.on && c.tabs) codes = Object.keys(c.tabs).map((k) => c.tabs[k].code).filter(Boolean); } catch (e) { codes = []; }
      await Promise.all([this.loadTables(this.tblGroup(Object.keys(this.snap.vers).filter((t) => /^hb_/.test(t) && !(this.o.lazyHeavy && HEAVY_RX.test(t)))).concat(this.snap.vers.gl_settings !== undefined ? ['gl_settings'] : [])), ...codes.map((c) => this.loadCs(c))]);   // (V4.523) + إعدادات الحسابات (معرّف ملف الحجوزات) ⇒ تشغيل واحد
      return;
    }
    if (this.o.preload === 'glcs') {   // (V4.575) مزامنة شيتات العهد الموصولة: كل ما تقرؤه دفعة واحدة مقدّماً (بدل ~10 إعادات تنفيذ تستهلك حد المعالج)
      let codes = []; try { codes = Object.keys((await this.o.db('cs_stamps', {})) || {}); } catch (e) { codes = []; }
      const gl = Object.keys(this.snap.vers).filter((t) => /^gl_/.test(t)), hb = Object.keys(this.snap.vers).filter((t) => /^hb_/.test(t) && !/^hb_(changelog|tg_queue)$/.test(t));
      await Promise.all([this.loadTables(this.tblGroup(gl.concat(hb))), this.loadGl('entries'), this.loadGl('lines'), ...codes.map((c) => this.loadCs(c))]);
      return;
    }
    if (this.o.preload === 'lite') { if (this.snap.vers.gl_settings !== undefined) await this.loadTables(['gl_settings']); return; }   // (V4.523) البوتات غير الفندقية: الإصدارات + الإعدادات فقط، والباقي عند الطلب
    const gl = Object.keys(this.snap.vers).filter((t) => /^gl_/.test(t));
    await this.loadTables(gl);
    await Promise.all([this.loadGl('entries'), this.loadGl('lines')]);
  }
  async run(fn, args, maxRuns = 14) {
    const TM = (this.tm = this.tm || { load: 0, exec: 0, io: 0, flush: 0 }); let tq = Date.now();   // (V4.564) أين يذهب الوقت: تحميل · تنفيذ · نداءات · إرسال
    if (this.o.preload !== false && !this.allLoaded) await this.preload();
    TM.load += Date.now() - tq;
    for (this.runs = 0; this.runs < maxRuns; this.runs++) {
      tq = Date.now(); this.step = 'exec';
      this.props = Object.assign({}, this.props0); this.propW = {};   // (V4.460) كل إعادة تشغيل تبدأ من خصائص الطلب الأصلية (لا أثر لتشغيل سابق علّق)
      let result, err = null, get = null;
      try {
        get = this.instantiate();
        const f = get(fn); if (typeof f !== 'function' || (/_$/.test(fn) && !this.o.allowPrivate)) throw new Error('دالة غير موجودة: ' + fn);
        result = f.apply(null, args || []);
        get('__edgeEnd')();
      } catch (e) { err = e; }
      TM.exec += Date.now() - tq; tq = Date.now(); this.step = 'post';
      const sp = this.suspended || (SUSP(err) ? err : null);
      (this.trail = this.trail || []).push(sp ? sp.kind + (typeof sp.data === 'string' ? ':' + sp.data : sp.data && sp.data.req ? ':' + String(sp.data.req.p).slice(0, 30) : sp.data && sp.data.ext ? ':ext' : '') : (err ? 'err' : 'end'));
      if (!sp && this.unsup) throw new Error('GAS_EDGE_UNSUPPORTED: ' + this.unsup);
      if (!sp) {
        if (this.o.dry) { if (err) throw err; if (this.o.rec) this.recFlush(); return result; }   // (V4.527) وضع المقارنة: يُحسب الناتج وتُهمَل كل الكتابات (لا شيء يُرسَل للقاعدة) · (V4.719) rec: تُسجَّل الكتابات بترتيبها لتطبيقها لاحقاً دفعة واحدة (gas_apply)
        if (this.o.ro) { const pend = this.tape.filter((t) => this.pendW(t)); if (pend.length) throw needLease(pend[0].req ? pend[0].req.p : 'ext'); const pk = Object.keys(this.propW); if (pk.length) throw needLease('prop ' + pk[0]); }
        // (V4.528) سجل الإتمام (rid + الناتج) يُكتب بالمعاملة نفسها مع كتابات الطلب ⇒ المسار الاحتياطي يعرف يقيناً هل حُفظ أم لا
        if (!err && !this.o.ro && this.o.final) { const op = this.o.final(result); if (op) this.tape.push({ k: 'final', r: { code: 200, text: 'null' }, deferred: true, done: false, req: op }); }
        await this.flushDeferred();
        TM.flush += Date.now() - tq;
        if (err) throw err;
        this.cacheW.forEach(([k, e]) => { if (e) this.cacheShared.set(k, e); else this.cacheShared.delete(k); });
        return result;
      }
      // تعليق: احذف ما سُجّل بعد نقطة التعليق (لم يُنفَّذ) ثم لبِّ الحاجة وأعد التشغيل
      if (this.o.debug) this.o.debug('suspend ' + sp.kind + ' ' + JSON.stringify(sp.data || '').slice(0, 300) + ' pos=' + this.pos + ' tape=' + this.tape.length);
      if (sp.kind === 'diverge') { const red = (x) => String(x || '').replace(/key=[^&\s]+/g, 'key=*').replace(/bot\d+:[^/\s]+/g, 'bot*').replace(/Bearer\s+\S+/g, 'Bearer *'); throw new Error('GAS_EDGE: تشغيل غير حتمي عند النداء ' + sp.data.at + ' — ' + red(sp.data.want) + ' ≠ ' + red(sp.data.got)); }
      this.tape = this.tape.slice(0, this.pos); this.step = 'sp-' + sp.kind;
      if (sp.kind === 'table') await this.loadTables(this.tblGroup(Array.from(this.need)));
      else if (sp.kind === 'cs') await this.loadCs(sp.data);
      else if (sp.kind === 'vers') { await this.loadTables([]); this.versLoaded = true; }
      else if (sp.kind === 'hb') await this.loadHb();
      else if (sp.kind === 'gl') await Promise.all(['entries', 'lines'].filter((k) => k === sp.data || !this.gl[k]).map((k) => this.loadGl(k)));   // القيود وسطورها معاً (رحلة واحدة)
      else {
        if (this.o.ro && !(this.o.dry && this.o.rec)) {   // (V4.730) وضع التسجيل (اعتماد الشيتات بالمتصفح): الكتابات تُسجَّل بترتيبها لتطبّقها web_apply — لا NEED_LEASE
          const X = sp.data.ext, okExt = X && (READ_EXT_RX.test(String(X.url)) || !!(this.o.roExt && this.o.roExt.test(String(X.url))));   // (V4.464) أيّاً كانت الطريقة (tgApi_ يرسل POST)
          const bad = X ? !okExt : (String(sp.data.req.m).toLowerCase() !== 'get' && !READ_RPC_RX.test(sp.data.req.p) && !(this.o.roRpc && this.o.roRpc.test(sp.data.req.p)));
          if (bad || this.tape.some((t) => this.pendW(t))) throw needLease(X ? 'ext ' + String(X.url).replace(/bot[^/]+/, 'bot*').slice(0, 60) : sp.data.req.m + ' ' + sp.data.req.p);
        }
        if (this.unsup) throw new Error('GAS_EDGE_UNSUPPORTED: ' + this.unsup);   // (V4.989) اتأكد إنها غير مدعومة ⇒ ممنوع تثبيت كتابات مؤجلة قبل ما نرجع «غير مدعوم» (كانت بتسيب حفظ جزئي)
        if (!(this.o.ro && this.o.deferTg) && !this.o.dry) await this.flushDeferred();   // (V4.564) بوت بلا قفل: الرسائل تُرسل عند اكتمال التشغيل فقط (فلا تتكرر لو أُعيد التشغيل بالقفل)
        let r; this.step = 'req-exec';
        if (this.o.dry) {   // (V4.564) تجربة بلا أثر: القراءات تُنفَّذ فعلاً، وأي كتابة/إرسال يُرَدّ عليه بنجاح وهمي ولا يُنفَّذ
          const X2 = sp.data.ext, rd = X2 ? (READ_EXT_RX.test(String(X2.url)) || !!(this.o.roExt && this.o.roExt.test(String(X2.url)))) : (String(sp.data.req.m).toLowerCase() === 'get' || READ_RPC_RX.test(sp.data.req.p) || !!(this.o.roRpc && this.o.roRpc.test(sp.data.req.p)));
          if (rd) r = X2 ? await this.o.ext(X2) : await this.o.http(sp.data.req);
          else { r = X2 ? { code: 200, text: '{"ok":true,"result":{}}' } : { code: 200, text: 'null' }; if (this.o.rec) { this.recFlush(); (this.rec = this.rec || []).push(X2 ? { ext: String(X2.url).replace(/bot[^/]+/, 'bot*').slice(0, 120) } : { req: sp.data.req }); } (this.dryW = this.dryW || []).push(X2 ? 'ext ' + String(X2.url).replace(/bot[^/]+/, 'bot*').slice(0, 80) : sp.data.req.m + ' ' + sp.data.req.p); }
        } else r = sp.data.ext ? await this.o.ext(sp.data.ext) : await this.o.http(sp.data.req);
        if (!this.o.dry && sp.data.req && r && r.code < 300 && String(sp.data.req.m).toLowerCase() !== 'get' && !READ_RPC_RX.test(sp.data.req.p) && !/_get$|_list$|_md5$|_ready$/.test(sp.data.req.p) && !NOTE_OP_RX.test(sp.data.req.p)) this.wrote = (this.wrote || 0) + 1;   // (V4.989)
        this.tape.push({ k: sp.data.k, r, done: true }); this.step = 'req-done';
      }
      TM.io += Date.now() - tq; this.step = 'loop';
    }
    throw new Error('GAS_EDGE: تجاوز عدد مرات إعادة التشغيل');
  }
}
