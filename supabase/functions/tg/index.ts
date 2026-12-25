// Edge Function «tg» — V4.484: مستقبِل تليجرام + إرسال التنبيهات، خفيفة جداً (لا تحمّل حزمة .gs).
// السبب الجذري لتعطل البوتات: كانت تمر بدالة gas التي تحمّل ملفات البرنامج كلها (ميغابايتات) عند كل إقلاع ⇒ حد المعالج 2 ث
// ⇒ 546/503 ⇒ تليجرام يعتبر الـWebhook معطّلاً ويؤخر/يوقف التسليم. هنا: قراءة إعدادات + تمرير/إرسال فقط.
// النشر: supabase functions deploy tg --no-verify-jwt (يتم آلياً من GitHub Actions).
import { handle, glHandle, glMenu, mainHandle, mainSearch, glAlertText, glCsxMsgs, glPendMsgs, glPendCb, tgHookExpected, tgHealDecide, tgFixBots, glDailyText, hbAlertBuild, hbQuiet, tgDesign, visaStMsgs, visaTargets, nrText } from './bot.mjs';
const URL_ = Deno.env.get('SUPABASE_URL')!, KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const cors = { 'Access-Control-Allow-Origin': Deno.env.get('ALLOWED_ORIGIN') || '*', 'Access-Control-Allow-Headers': 'content-type, authorization, apikey, x-client-info', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Vary': 'Origin' };
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const H = { apikey: KEY, Authorization: 'Bearer ' + KEY, 'Content-Type': 'application/json' };
let PC: { at: number; p: Record<string, string> } | null = null;   // إعدادات مخبّأة 60 ث بذاكرة العامل

async function db(fn: string, args: Record<string, unknown>) {
  const r = await fetch(`${URL_}/rest/v1/rpc/${fn}`, { method: 'POST', headers: H, body: JSON.stringify(args || {}) });
  const t = await r.text();
  if (!r.ok) throw new Error(`${fn} (${r.status}) ${t.slice(0, 200)}`);
  return t ? JSON.parse(t) : null;
}
// (677) إرسال رسالة تليجرام واحدة: 429 مع retry_after ≤ 5 ث ⇒ انتظار ومحاولة واحدة كمان بس
async function tgPost(tk: string, body: Record<string, unknown>): Promise<{ ok: boolean; err: string }> {
  for (let i = 0; i < 2; i++) {
    try {
      const r = await fetch('https://api.telegram.org/bot' + tk + '/sendMessage', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      if (r.ok) return { ok: true, err: '' };
      const t = await r.text(); let ra = 0;
      try { ra = +((JSON.parse(t) || {}).parameters || {}).retry_after || 0; } catch { ra = 0; }
      if (r.status === 429 && i === 0 && ra > 0 && ra <= 5) { await new Promise((res) => setTimeout(res, ra * 1000 + 200)); continue; }
      return { ok: false, err: r.status + ' ' + t.slice(0, 200) };
    } catch (e) { return { ok: false, err: String(e) }; }
  }
  return { ok: false, err: '429' };
}
// 🤖 (V4.523) هل تُشغَّل معالجات البوتات داخل Supabase (131)؟ — يُخبَّأ 30 ث. غياب الدالة (131 لم يُشغَّل) أو الإيقاف/القاطع ⇒ المسار السابق (Apps Script)
// (V4.532) إيقاف بوت بعينه (hb/gl/main) دون غيره: tg_edge_state2 (141) — غيابها ⇒ السلوك السابق
let EC: { at: number; on: boolean; off: string } | null = null;
// 🔌 (mig957 · 844) p2.q5_relay_off: البوتات على edge بس — «غير مدعوم/فشل» ما يتمررش لـApps Script (TG_RELAY_EXEC). كاش 60 ث · تعذّر القراءة (قبل 843) ⇒ التمرير زي الأول
let RC: { at: number; off: boolean } | null = null;
async function relayOff(): Promise<boolean> {
  if (RC && Date.now() - RC.at < 60000) return RC.off;
  const off = await db('p2_edge_on', { p_key: 'q5_relay_off' }).then((v) => v === true).catch(() => false);
  RC = { at: Date.now(), off }; return off;
}
async function edgeOn(q?: string): Promise<boolean> {
  if (!EC || Date.now() - EC.at >= 30000) {
    let on = false, off = '';
    try { const r = await db('tg_edge_state2', {}) as { on?: boolean; off?: string } | null; on = !!(r && r.on); off = String((r && r.off) || ''); }
    catch { try { on = !!(await db('tg_edge_state', {})); } catch { on = false; } }
    EC = { at: Date.now(), on, off };
  }
  if (!EC.on) return false;
  const kind = /(^|&)tghook=/.test(q || '') ? 'hb' : /(^|&)glbot=/.test(q || '') ? 'gl' : 'main';
  return (',' + EC.off + ',').indexOf(',' + kind + ',') < 0;
}
async function props(): Promise<Record<string, string>> {
  if (PC && Date.now() - PC.at < 60000) return PC.p;
  const p = (await db('gas_props_all', {})) || {};
  PC = { at: Date.now(), p }; return p;
}
function b64u(s: string) { s = s.replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; return Uint8Array.from(atob(s), (c) => c.charCodeAt(0)); }
async function verifyJwt(tok: string) {
  try {
    const secret = (Deno.env.get('APP_JWT_SECRET') || '').trim(), [h, p, sig] = tok.split('.');
    if (secret && h && p && sig) {
      const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
      if (await crypto.subtle.verify('HMAC', k, b64u(sig), new TextEncoder().encode(h + '.' + p))) {
        const c = JSON.parse(new TextDecoder().decode(b64u(p)));
        if (c.app_user && !(c.exp && c.exp * 1000 < Date.now())) return c;
      }
    }
  } catch { /* التحقق عبر Supabase */ }
  const r = await fetch(`${URL_}/rest/v1/rpc/gas_whoami`, { method: 'POST', headers: { apikey: Deno.env.get('SUPABASE_ANON_KEY') || KEY, Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' }, body: '{}' });
  if (!r.ok) return null;
  const w = await r.json().catch(() => null);
  return w && w.user ? { app_user: w.user, perms: w.perms || [], hb: w.hb || null } : null;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
  const U = new URL(req.url);
  // 📊 (V4.532) سجل دفعات الفنادق CSV لشيت خارجي: =IMPORTDATA("…/tg?csv=hbpay&k=<المفتاح>&party=<اسم>") — المفتاح من نتيجة 132
  if (req.method === 'GET' && U.searchParams.get('csv') === 'hbpay') {
    try {
      const rows = ((await db('hb_pay_export', { p_key: U.searchParams.get('k') || '', p_party: U.searchParams.get('party') || null })) as string[][]) || [];
      const q = (v: unknown) => { const x = String(v ?? ''); return /[",\n\r]/.test(x) ? '"' + x.replace(/"/g, '""') + '"' : x; };
      const csv = ['التاريخ,الطرف,الاتجاه,المبلغ,البيان,ملاحظات'].concat(rows.map((r) => r.map(q).join(','))).join('\r\n');
      return new Response('\uFEFF' + csv, { status: 200, headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Cache-Control': 'no-store' } });
    } catch { return new Response('forbidden', { status: 403 }); }
  }
  if (req.method === 'GET') return json({ ok: true, fn: 'tg', v: 'V4.924' });   // فحص حياة (للتشخيص)
  if (req.method !== 'POST') return json({ ok: false, error: 'method' }, 405);

  // 🏨 (V4.522) تنبيهات بوت الحجوزات من Supabase (130): ?hbq=<TG_RELAY_SECRET> ⇒ طابور hb_tg_queue: اقتناص ⇒ أرصدة من المحرك ⇒ صياغة ⇒ إرسال
  if (U.searchParams.has('hbq')) {
    let P: Record<string, string> = {};
    try { P = await props(); } catch { return json({ ok: false }); }
    if (!P.TG_RELAY_SECRET || U.searchParams.get('hbq') !== P.TG_RELAY_SECRET) return new Response('forbidden', { status: 403 });
    tgDesign(P.TG_V751_OFF !== '1');   // (V4.751) تصميم الرسائل الجديد — TG_V751_OFF=1 يرجّع القديم
    let cfg: any = {}; try { cfg = JSON.parse(P.TELEGRAM_CFG || '{}') || {}; } catch { cfg = {}; }
    const tz = P.APP_TZ || 'Asia/Riyadh', tok = P.TELEGRAM_TOKEN;
    if (!cfg.enabled || !String(cfg.chatId || '').trim() || !tok) return json({ ok: true, sent: 0, reason: 'off' });
    if (hbQuiet(cfg, tz)) return json({ ok: true, sent: 0, reason: 'quiet' });
    const call = (op: string, p: unknown) => db('hbx_tg_call', { p_op: op, p: p || {} });
    const rows = ((await db('tg_queue_pending', { p_n: 15 })) as any[]) || [];
    let sent = 0, failed = 0;
    for (const x of rows) {
      const got = ((await db('tg_queue_claim', { p_ids: [x.id] })) as string[]) || [];
      if (got.indexOf(x.id) < 0) continue;   // اقتنصه مسار آخر
      try {
        let payload: any = {}; try { payload = JSON.parse(x.payload || '{}'); } catch { payload = {}; }
        const m = await hbAlertBuild(x.type, payload, cfg, tz, call, !!P.TELEGRAM_HOOK_SECRET);
        const body: any = { chat_id: String(cfg.chatId), text: String(m.text).slice(0, 4090), parse_mode: 'HTML', disable_web_page_preview: true };
        if (m.kb) body.reply_markup = m.kb;
        const r = await fetch('https://api.telegram.org/bot' + tok + '/sendMessage', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
        if (r.ok) sent++; else { failed++; await db('tg_queue_fail', { p_id: x.id, p_err: 'تليجرام: ' + r.status + ' ' + (await r.text()).slice(0, 180) }); }
      } catch (e) { failed++; await db('tg_queue_fail', { p_id: x.id, p_err: String(e).slice(0, 200) }); }
    }
    console.log('hb alerts', sent, failed);
    return json({ ok: true, sent, failed });
  }

  // 🩺 (mig936 · الدفعة 5 خ2) ?heal=<TG_RELAY_SECRET> من pg_cron كل 30 د — بدل tgWebhookSelfHeal_ في نبضة tg على Apps Script.
  //   بيكتب في tg_edge_log بس لو عمل حاجة أو فشل (res 'heal'/'err' — مش 'fail' عشان ما يفتحش قاطع البوتات). الإيقاف: TG_V936_OFF_HEAL=1 في gas_props.
  if (U.searchParams.has('heal')) {
    let P: Record<string, string> = {};
    try { P = await props(); } catch { return json({ ok: false }); }
    if (!P.TG_RELAY_SECRET || U.searchParams.get('heal') !== P.TG_RELAY_SECRET) return new Response('forbidden', { status: 403 });
    if (P.TG_V936_OFF_HEAL === '1' || P.TELEGRAM_BOT_MODE !== 'webhook' || !P.TELEGRAM_TOKEN) return json({ ok: true, skip: true });
    const t0 = Date.now(), api = (m: string, b: unknown) => fetch('https://api.telegram.org/bot' + P.TELEGRAM_TOKEN + '/' + m, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b || {}) }).then((r) => r.json()).catch((e) => ({ ok: false, description: String(e) }));
    const exp = tgHookExpected(P), info = await api('getWebhookInfo', {}), d = tgHealDecide(info && info.result, exp);
    if (d === 'mismatch' || d === 'missing') {
      const r = await api('setWebhook', { url: exp, allowed_updates: JSON.stringify(['message', 'callback_query', 'my_chat_member']), drop_pending_updates: 'false', max_connections: '5' });
      await db('tg_edge_note', { p_bot: 'heal', p_kind: 'hbhook', p_ms: Date.now() - t0, p_runs: 1, p_res: r && r.ok ? 'heal' : 'err', p_note: d + (r && r.ok ? '' : ': ' + String((r && r.description) || '').slice(0, 120)) }).catch(() => {});
      return json({ ok: !!(r && r.ok), d });
    }
    if (!(info && info.ok)) await db('tg_edge_note', { p_bot: 'heal', p_kind: 'hbhook', p_ms: Date.now() - t0, p_runs: 1, p_res: 'err', p_note: 'getWebhookInfo: ' + String((info && info.description) || '').slice(0, 120) }).catch(() => {});
    return json({ ok: true, d });
  }

  // 📒 (V4.517) تنبيهات بوت الحسابات من Supabase (125): ?gls=<TG_RELAY_SECRET> ⇒ اقتناص أحداث gl_outbox (bot:*) وصياغتها وإرسالها
  if (U.searchParams.has('gls')) {
    let P: Record<string, string> = {};
    try { P = await props(); } catch { return json({ ok: false }); }
    if (!P.TG_RELAY_SECRET || U.searchParams.get('gls') !== P.TG_RELAY_SECRET) return new Response('forbidden', { status: 403 });
    const tok = P.GLBOT_TOKEN || P.TELEGRAM_TOKEN;   // = _glBotApi_: بوت حسابات مستقل وإلا بوت الحجوزات
    let sent = 0, skipped = 0, failed = 0;
    if (U.searchParams.get('daily') === '1') {   // (V4.518) الملخص اليومي للنقدية = glBotTick_/daily — مرة واحدة يومياً بعد الساعة المضبوطة (بتوقيت البرنامج)
      try {
        const cfg = ((await db('tg_gl_claim', { p_n: 0 })) as any)?.cfg || {}, ev = Object.assign({ daily_cash: true }, cfg.events || {});
        const tz = P.APP_TZ || 'Africa/Cairo', now = new Date(), parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' }).formatToParts(now).map((x) => [x.type, x.value]));
        const hour = cfg.dailyHour === undefined || cfg.dailyHour === '' ? 21 : Math.max(0, Math.min(23, parseInt(cfg.dailyHour, 10) || 0)), day = parts.year + parts.month + parts.day;
        if (cfg.enabled && String(cfg.chatId || '').trim() && ev.daily_cash && +parts.hour >= hour && tok && await db('tg_gl_daily_claim', { p_day: day })) {
          const call = (op: string, p: unknown) => db('hbx_tg_call', { p_op: op, p: p || {} });
          const text = await glDailyText(call, parts.day + '/' + parts.month + '/' + parts.year);
          const r = await fetch('https://api.telegram.org/bot' + tok + '/sendMessage', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ chat_id: String(cfg.chatId).trim(), text, parse_mode: 'HTML' }) });
          if (!r.ok) await db('tg_gl_daily_undo', { p_day: day });
          return json({ ok: r.ok, daily: true });
        }
      } catch (e) { console.log('glbot daily err', String(e)); }
      return json({ ok: true, daily: false });
    }
    for (let round = 0; round < 3; round++) {
      const c = await db('tg_gl_claim', { p_n: 20 }) as any, rows = (c && c.rows) || [], cfg = (c && c.cfg) || {};
      if (!rows.length) break;
      const bad: number[] = []; let lastErr = '', partial = false;
      for (const x of rows) {
        // 🛂 (677) حالة المعتمر في نسك · 🧭 (679) نسخة تليجرام من تنبيه جرس — البوت الرئيسي (أو بوت الحسابات لو التوجيه قال كده) لجهات محسوبة؛ مش مربوطة بإعداد بوت الحسابات
        if (x.kind === 'bot:visa_st' || x.kind === 'bot:nr') {
          const pl = x.payload || {}, rt = pl.route || {};
          const tk = rt.bot === 'gl' ? (P.GLBOT_TOKEN || P.TELEGRAM_TOKEN) : P.TELEGRAM_BOT_TOKEN;   // (V4.924) «الرئيسي» = بوت العمرة TELEGRAM_BOT_TOKEN بس — من غير رجوع لـTELEGRAM_TOKEN (ده بوت الحجوزات ⇒ «chat not found» في جروب الشركة)
          const to = x.kind === 'bot:visa_st' ? visaTargets(P, pl) : (rt.chat ? [String(rt.chat)] : rt.bot === 'gl' && cfg.chatId ? [String(cfg.chatId).trim()] : P.TELEGRAM_CHAT_ID ? [String(P.TELEGRAM_CHAT_ID)] : []);
          const ms = x.kind === 'bot:visa_st' ? visaStMsgs(pl) : [nrText(pl)];
          if (!to.length || !ms.length) { skipped++; continue; }
          if (!tk) { bad.push(x.id); lastErr = rt.bot === 'gl' ? 'لا توكن بوت الحسابات' : 'لا توكن بوت العمرة (TELEGRAM_BOT_TOKEN)'; continue; }
          // (مراجعة 677–679) كل رسالة ليها مفتاح «chat#رقم» — اللي وصل قبل كده (payload.sent) ما يتبعتش تاني · 429 بانتظار ≤ 5 ث ⇒ محاولة واحدة كمان
          //  كله وصل ⇒ الصف خلص · جزء وصل ⇒ tg_gl_part (يحفظ اللي وصل ويرجّع الصف للطابور بمحاولة زيادة — الحد 5) · ولا حاجة ⇒ tg_gl_fail
          const done = new Set<string>((Array.isArray(pl.sent) ? pl.sent : []).map(String)), now: string[] = []; let miss = 0;
          for (const chat of to) for (let mi = 0; mi < ms.length; mi++) {
            const key = chat + '#' + mi; if (done.has(key)) continue;
            const r = await tgPost(tk, { chat_id: chat, text: ms[mi], parse_mode: 'HTML', disable_web_page_preview: true });
            if (r.ok) { sent++; now.push(key); } else { miss++; lastErr = r.err; console.log('visa/nr part fail', x.id, mi, lastErr); }
          }
          if (!miss) continue;
          if (now.length) { partial = true; failed++; try { await db('tg_gl_part', { p_id: x.id, p_done: now, p_err: lastErr }); } catch (e) { console.log('tg_gl_part err', String(e)); bad.push(x.id); } }
          else bad.push(x.id);   // ولا رسالة جديدة وصلت ⇒ يرجع للطابور (محاولة تانية)
          continue;
        }
        // 🧭 (679) توجيه تنبيهات بوت الحسابات: مقفول/جرس بس ⇒ مفيش تليجرام · جروب تاني ⇒ يتبعت هناك
        const nr = (cfg.nr && cfg.nr[String((x.payload && x.payload.nrk) || String(x.kind).replace(/^bot:/, ''))]) || null;   // (744) nrk: نوع التوجيه لو غير نوع الحدث (einv_doc ⇒ einv_in/einv_out)
        if (nr && (nr.ch === 'off' || nr.ch === 'bell')) { skipped++; continue; }
        // 👜 (572 · V4.826) صفوف عهدة ناقصة: رسالة لكل صف بأزرار (= _glBotCsxAlert_)؛ فشل أول رسالة بس ⇒ إعادة الحدث (يمنع التكرار)
        const msgs: any[] | null = x.kind === 'bot:custody_err' ? glCsxMsgs(x.payload, cfg) : x.kind === 'bot:pending' ? glPendMsgs(x.payload, cfg) /* (767) */ : ((t) => t ? [{ text: t }] : null)(glAlertText(x.kind, x.payload, cfg));
        if (!msgs || !msgs.length) { skipped++; continue; }
        if (!tok) { bad.push(x.id); lastErr = 'لا توكن بوت'; continue; }
        for (let mi = 0; mi < msgs.length; mi++) {
          const m = msgs[mi], body: any = { chat_id: nr && nr.chat ? String(nr.chat) : String(cfg.chatId).trim(), text: String(m.text).slice(0, 4090), parse_mode: 'HTML' };   // (679) جروب من التوجيه
          if (m.reply_markup) { body.reply_markup = m.reply_markup; body.disable_web_page_preview = true; }
          try {
            const r = await fetch('https://api.telegram.org/bot' + (nr && nr.bot === 'main' && P.TELEGRAM_BOT_TOKEN ? P.TELEGRAM_BOT_TOKEN : tok) + '/sendMessage', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
            if (r.ok) sent++; else { lastErr = r.status + ' ' + (await r.text()).slice(0, 200); if (mi === 0) { bad.push(x.id); break; } console.log('glbot part fail', x.id, mi, lastErr); }
          } catch (e) { lastErr = String(e); if (mi === 0) { bad.push(x.id); break; } console.log('glbot part fail', x.id, mi, lastErr); }
        }
      }
      if (bad.length) { failed += bad.length; try { await db('tg_gl_fail', { p_ids: bad, p_err: lastErr }); } catch (e) { console.log('tg_gl_fail err', String(e)); } break; }   // (V4.924 مراجعة) فشل الرجوع للطابور ما يوقّعش الدالة
      if (partial) break;   // (677) صف رجع للطابور بعد إرسال جزئي ⇒ ما نعيدوش في نفس النداء (نبضة glb-retry كل دقيقتين)
    }
    console.log('glbot alerts', sent, skipped, failed);
    return json({ ok: true, sent, skipped, failed });
  }

  // 📨 مستقبِل تليجرام: ?tgw=<TG_RELAY_SECRET>&q=<استعلام البوت> ⇒ يمرّر التحديث لـdoPost بالبرنامج ثم يرد 200
  if (U.searchParams.has('tgw')) {
    let P: Record<string, string> = {};
    try { P = await props(); } catch (e) { console.log('tg props err', String(e)); return new Response('ok', { status: 200 }); }
    if (!P.TG_RELAY_SECRET || U.searchParams.get('tgw') !== P.TG_RELAY_SECRET || !/^https:\/\/script\.google\.com\//.test(String(P.TG_RELAY_EXEC || ''))) return new Response('forbidden', { status: 403 });
    tgDesign(P.TG_V751_OFF !== '1');   // (V4.751) /booking و«دخول اليوم» بالتصميم الجديد — TG_V751_OFF=1 يرجّع القديم
    const upd = await req.text();
    const q = String(U.searchParams.get('q') || '').replace(/^\?/, '');
    let target = String(P.TG_RELAY_EXEC).split('?')[0] + (q ? '?' + q : '');
    // ⚡ (V4.503) بوت الحجوزات: «رصيد <اسم>» يُجاب من محرك Postgres (hbx_tg، 114) خلال أقل من ثانية؛ ثم يُمرَّر لـApps Script بعلامة pgdone (أزرار الكشف فقط).
    //   أي تعذّر/حالة غير قاطعة ⇒ handled=false ⇒ المسار السابق كاملاً.
    // ⚡ (V4.508) محرك البوت بـPostgres (bot.mjs + 120): أوامر الرصيد/الأرصدة/عرض الكشف وأزرارها تُجاب هنا كاملة، ثم يُبلَّغ Apps Script بالجلسة فقط
    //   (pgdone=2 + pgsess) كي تعمل أزراره الباقية (تصدير PDF، الأسعار). ما ليس لنا ⇒ تُمسح جلستنا ويمرّ كما كان. الإيقاف: TG_PG_FAST=0.
    const EDGE = await edgeOn(q);   // (V4.523) البوتات داخل Supabase
    let fastDone = false;
    try {
      const isHb = /(^|&)tghook=/.test(q), isGl = /(^|&)glbot=/.test(q), isMain = !isHb && !isGl && !/(^|&)bot=/.test(q);   // (V4.513) + البوت الرئيسي   // (V4.510) بوت الحسابات: مساره المستقل، أو عبر بوت الحجوزات داخل مجموعة الحسابات
      if ((isHb || isGl || isMain) && (P.TELEGRAM_TOKEN || P.GLBOT_TOKEN || P.TELEGRAM_BOT_TOKEN) && P.TG_PG_FAST !== '0' && (P.TG_PG_ACK || EDGE)) {   // TG_PG_ACK: Apps Script المنشور يفهم pgdone=2 (≥ V4.517) — وإلا رد مزدوج
        const u0 = JSON.parse(upd || '{}');
        const call = (op: string, p: unknown) => db('hbx_tg_call', { p_op: op, p: p || {} });
        let tok = P.TELEGRAM_TOKEN;
        const tgApi = (m: string, b: unknown) => fetch('https://api.telegram.org/bot' + tok + '/' + m, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
        const chat = String(u0?.message?.chat?.id ?? u0?.callback_query?.message?.chat?.id ?? ''), uid = String(u0?.message?.from?.id ?? u0?.callback_query?.from?.id ?? '');
        const run = async () => { if (!isMain && P.TG_V936_OFF_PENDCB !== '1') { const gp = await glPendCb(u0, call); if (gp) { tok = isGl ? (P.GLBOT_TOKEN || P.TELEGRAM_TOKEN) : P.TELEGRAM_TOKEN; return gp; } }   // (mig936) أزرار الاعتماد من Edge — بتوكن البوت اللي استلم الزر (= _glBotApi_ لو ?glbot، بوت الحجوزات لو ?tghook)
          if (isMain) { if (!P.TELEGRAM_BOT_TOKEN) return null; const m = (await mainHandle(u0, call, P)) || (await mainSearch(u0, call, P)); if (m) tok = P.TELEGRAM_BOT_TOKEN; return m; } const g = (await glHandle(u0, call)) || (await glMenu(u0, call)); if (g) { tok = P.GLBOT_TOKEN || P.TELEGRAM_TOKEN; return g; } return (isHb && P.TELEGRAM_TOKEN) ? handle(u0, call) : null; };
        const r = await Promise.race([run(), new Promise((x) => setTimeout(() => x(null), 6000))]) as any;
        if (r) {
          let okAll = true;
          if (r.cb) tgApi('answerCallbackQuery', { callback_query_id: r.cb.id, text: r.cb.text || undefined, show_alert: !!r.cb.alert }).catch(() => {});
          if (r.edit) tgApi('editMessageText', r.edit).catch(() => {});   // (mig936) = _glBotEdit_
          for (const m of (r.send || [])) { const sr = await tgApi('sendMessage', Object.assign({ parse_mode: 'HTML' }, m)); if (!sr.ok) { okAll = false; console.log('tg pg send', sr.status, (await sr.text()).slice(0, 200)); } }
          if (okAll) {
            if (!r.keep) { if (r.sess === 'clear' || !r.sess) await call('sess_clear', { chat, uid }); else await call('sess_set', { chat, uid, flow: r.sess.flow, data: r.sess.data }); }   // keep: أمر لا يمسّ الجلسة (دخول/بيانات حجز)
            const ps = r.sess && r.sess !== 'clear' ? btoa(Array.from(new TextEncoder().encode(JSON.stringify(r.sess)), (c) => String.fromCharCode(c)).join('')).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') : '';
            if (EDGE) {   // الجلسة تُسلَّم لمعالجات .gs العاملة هنا (tg_cache) بدل Apps Script — نفس ما كان يفعله pgdone=2 هناك
              fastDone = true;
              if (isHb && chat && uid && !r.keep) await db('tg_cache_put', { p: [r.sess && r.sess !== 'clear' ? { k: 'tgsess_' + chat + '_' + uid, v: JSON.stringify({ flow: r.sess.flow, step: 'ready', data: r.sess.data || {} }), ttl: 1800 } : { k: 'tgsess_' + chat + '_' + uid, del: true }] }).catch((e) => console.log('tg sess put', String(e)));
            } else
            target += (target.includes('?') ? '&' : '?') + 'pgdone=2' + (r.keep ? '&pgkeep=1' : (ps ? '&pgsess=' + ps : ''));
          }
          console.log('tg pg', okAll ? 'handled' : 'send-failed');
        } else if (isHb && chat && uid) { call('sess_clear', { chat, uid }).catch(() => {}); }
      }
    } catch (e) { console.log('tg fast err', String(e)); }
    // ⌨️ (V4.500) إحساس فوري بالاستجابة: «يكتب…» يظهر بتليجرام خلال أجزاء من الثانية قبل أن ينتهي Apps Script (1–8 ث) من معالجة الأمر
    try {
      const u = JSON.parse(upd || '{}'), cid = u?.message?.chat?.id, isCmd = typeof u?.message?.text === 'string';
      const typTok = /(^|&)bot=/.test(q) ? '' : /(^|&)tghook=/.test(q) ? P.TELEGRAM_TOKEN : /(^|&)glbot=/.test(q) ? (P.GLBOT_TOKEN || P.TELEGRAM_TOKEN) : P.TELEGRAM_BOT_TOKEN;   // (V4.924 مراجعة) «يكتب…» بتوكن نفس البوت (كان دايماً بوت الحجوزات)
      if (cid && isCmd && typTok) fetch('https://api.telegram.org/bot' + typTok + '/sendChatAction', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ chat_id: cid, action: 'typing' }) }).catch(() => {});
    } catch { /* لا يمنع التمرير */ }
    if (fastDone) return new Response('ok', { status: 200 });
    // 🤖 (V4.523) كل ما لم يُجبه المحرك السريع ⇒ معالجات البوتات الأصلية داخل دالة gas (?botrun) — بلا Apps Script.
    //   «غير مدعوم» بلا أي أثر ⇒ يُمرَّر لـApps Script كما كان (ما دام يعمل). تعذّر تام للدالة ⇒ يُمرَّر أيضاً ويُسجَّل (القاطع بـ131 يوقف المحرك مؤقتاً عند التكرار).
    let edgeUnsupported = false;   // (mig957 · 844) edge حاول فعلاً ورجّع «غير مدعوم» بلا أثر — ده بس اللي يسكت لما q5_relay_off شغال؛ القاطع/off_bots/فشل تام/مشغول ⇒ Apps Script زي الأول
    if (EDGE) {
      const t1 = Date.now(); let er: any = null, hard = '';
      try {
        const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), 100000);
        const rr = await fetch(`${URL_}/functions/v1/gas?botrun=${encodeURIComponent(P.TG_RELAY_SECRET)}&q=${encodeURIComponent(q)}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + KEY, apikey: KEY }, body: upd, signal: ctl.signal });
        clearTimeout(tm);
        const tx = await rr.text();
        if (rr.status === 200) er = JSON.parse(tx);
        else { let j: any = null; try { j = JSON.parse(tx); } catch { j = null; } if (rr.status === 503 && j && j.busy) er = j; else hard = 'HTTP ' + rr.status + ' ' + tx.slice(0, 80); }   // (V4.564) «مشغول» العابر ليس فشلاً (لا يُحسب على القاطع) — يُمرَّر للمسار الاحتياطي فقط
      } catch (e) { hard = String((e as Error)?.message || e); }
      if (hard) { await db('tg_edge_note', { p_bot: 'tg', p_kind: q.slice(0, 20), p_ms: Date.now() - t1, p_runs: 0, p_res: 'fail', p_note: hard.slice(0, 280) }).catch(() => {}); EC = null; }
      console.log('tg edge', q.slice(0, 20), hard || JSON.stringify(er).slice(0, 160));
      const toGas = !!hard || (er && !er.ok && ((er.unsupported && !er.dirty) || er.busy));
      edgeUnsupported = !hard && !!(er && !er.ok && er.unsupported && !er.dirty && !er.busy);
      if (!toGas) {
        if (req.headers.get('x-tg-diag') === '1') return json({ ok: true, edge: er });
        return new Response('ok', { status: 200 });
      }
    }
    if (edgeUnsupported && await relayOff()) {   // (mig957 · 844) edge رجّع «غير مدعوم» فعلاً + q5_relay_off ⇒ من غير Apps Script: تسجيل بس — الرد 200 عشان تليجرام ما يعيدش الإرسال
      await db('tg_edge_note', { p_bot: 'tg', p_kind: q.slice(0, 20), p_ms: 0, p_runs: 0, p_res: 'noas', p_note: 'relay off (q5_relay_off)' }).catch(() => {});
      if (req.headers.get('x-tg-diag') === '1') return json({ ok: true, forward: 'off' });
      return new Response('ok', { status: 200 });
    }
    const t0 = Date.now(); let res = 'timeout 25s';
    const fwd = fetch(target, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: upd, redirect: 'follow' })
      .then(async (r) => { const t = await r.text(); res = r.status + ' ' + (Date.now() - t0) + 'ms ' + t.slice(0, 120).replace(/\s+/g, ' '); console.log('tg relay', q.slice(0, 30), res); })
      .catch((e) => { res = 'err ' + String(e); console.log('tg relay err', String(e)); });
    await Promise.race([fwd, new Promise((r) => setTimeout(r, 25000))]);
    if (req.headers.get('x-tg-diag') === '1') return json({ ok: true, forward: res, target: '…' + target.split('?')[0].slice(-30) });   // خطة Free قد تقطع المهام الخلفية ⇒ ننتظر التمرير
    return new Response('ok', { status: 200 });
  }

  let body: any = {};
  try { body = JSON.parse((await req.text()) || '{}'); } catch { return json({ ok: false, error: 'bad json' }, 400); }
  const claims = await verifyJwt(String(req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '')).catch(() => null);
  if (!claims) return json({ ok: false, error: 'جلسة غير صالحة' }, 401);

  // 🔧 (mig957 · 844) {tgFix:1} — إصلاح ويب هوك البوتات (= tgFixNow/tgRelayOn على Apps Script) للمدير فقط · p2.q5_tgfix_edge · بيرجّع اسم البوت والنتيجة بس (لا توكن ولا رابط)
  if (body.tgFix) {
    const perms: string[] = (claims.perms || []) as string[];
    if (!perms.includes('admin')) return json({ ok: false, error: 'forbidden' }, 403);
    if (!(await db('p2_edge_on', { p_key: 'q5_tgfix_edge' }).then((v) => v === true).catch(() => false))) return json({ ok: false, error: 'الأداة متوقفة (q5_tgfix_edge) — استخدم tgFixNow من محرر Apps Script' }, 409);
    const P = await props(); if (P.TG_RELAY_ON !== '1') return json({ ok: false, error: 'TG_RELAY_ON ليس 1 — شغّل tgRelayOn من Apps Script مرة واحدة' }, 409);
    const out: { name: string; ok: boolean; note: string; via: string }[] = [];
    for (const b of tgFixBots(P)) {
      const via = /\/functions\/v1\//.test(b.url) ? 'edge' : 'apps-script';
      try {
        const r = await fetch('https://api.telegram.org/bot' + b.token + '/setWebhook', { method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: b.url, allowed_updates: b.up, drop_pending_updates: false }) });
        const j: any = await r.json().catch(() => ({}));
        out.push({ name: b.name, ok: !!j.ok, note: String(j.description || '').replace(/https?:\/\/\S+/g, '…').slice(0, 120), via });
      } catch (e) { out.push({ name: b.name, ok: false, note: String((e as Error)?.message || e).slice(0, 120), via }); }
    }
    await db('tg_edge_note', { p_bot: 'tg', p_kind: 'tgfix', p_ms: 0, p_runs: out.length, p_res: out.every((x) => x.ok) ? 'ok' : 'fail', p_note: out.map((x) => x.name + ':' + (x.ok ? 'ok' : x.note)).join(' · ').slice(0, 280) }).catch(() => {});
    return json({ ok: true, bots: out, n: out.length, by: claims.app_user });
  }

  // 📨 إرسال تنبيهات جاهزة النص (يحسبها متصفح من حفظ): اقتناص البنود (لا تُرسل مرتين) ثم الإرسال
  if (Array.isArray(body.tgSend)) {
    const perms: string[] = (claims.perms || []) as string[];
    if (!(perms.includes('admin') || perms.some((x) => /^hotels\./.test(x)) || claims.hb)) return json({ ok: false, error: 'forbidden' }, 403);
    const items = (body.tgSend as { id?: string; text?: string; kb?: unknown }[]).filter((x) => x && x.id && typeof x.text === 'string' && x.text.length > 0 && x.text.length <= 4096).slice(0, 15);
    if (!items.length) return json({ ok: true, sent: 0 });
    const P = await props();
    let cfg: any = {}; try { cfg = JSON.parse(P.TELEGRAM_CFG || '{}'); } catch { cfg = {}; }
    if (!P.TELEGRAM_TOKEN || !cfg.chatId || !cfg.enabled) return json({ ok: true, sent: 0, reason: !P.TELEGRAM_TOKEN ? 'no-token' : !cfg.chatId ? 'no-chat' : 'disabled' });
    const claimed: string[] = (await db('tg_queue_claim', { p_ids: items.map((x) => String(x.id)) })) || [];
    let sent = 0; const errs: string[] = [];
    for (const it of items) {
      if (!claimed.includes(String(it.id))) continue;
      const pl: Record<string, unknown> = { chat_id: String(cfg.chatId), text: it.text, parse_mode: 'HTML', disable_web_page_preview: true };
      if (it.kb) pl.reply_markup = it.kb;
      let err = '';
      try {
        const r = await fetch(`https://api.telegram.org/bot${P.TELEGRAM_TOKEN}/sendMessage`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(pl) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok || !j.ok) err = String(j.description || 'HTTP ' + r.status);
      } catch (e) { err = String((e as Error)?.message || e); }
      if (err) { errs.push(err.slice(0, 120)); await db('tg_queue_fail', { p_id: String(it.id), p_err: err.slice(0, 250) }).catch(() => {}); } else sent++;
    }
    console.log('tg send', sent + '/' + claimed.length, errs.join(' | ').slice(0, 200));
    return json({ ok: true, sent, claimed: claimed.length, errors: errs });
  }
  return json({ ok: false, error: 'unsupported' }, 400);
});
