// (q12 · 702) 📎 مرفقات الفاتورة الإلكترونية (صورة/PDF البطاقة أو البطاقة الضريبية) في فولدر Storage **خاص** «einv-att» — مراجعة 20/12:
//   المتصفح ما بيكلمش Storage خالص (postgres مش مالك storage.objects ⇒ مفيش سياسات؛ زي برنامج التوقيع وفولدرات 549/632).
//   • att_up  {rin, iid, draft?, kind, name, mime, b64} — الصلاحية برمز المستخدم (einv_att_ok {a:'add'} = المدير أو einv.draftw + مفاتيح الإيقاف)
//             ⇒ النوع jpeg/png/webp/pdf + أول بايتات الملف مطابقة + ≤ 10 ميجا ⇒ المسار بيتعمل هنا (id/<rin>/<yyyymm>/<24 hex>.<ext>)
//             ⇒ رفع بمفتاح الخدمة ⇒ einv_att_add (service_role بس). فشل التسجيل ⇒ الملف بيتمسح.
//   • att_url {id} — einv_att_ok {a:'get', id} برمز المستخدم (المدير أو einv.draftw + الصف موجود ومش محذوف) ⇒ رابط موقّع 10 دقايق.
//   • att_gc  (المدير بس) — تنضيف: ملفات مالهاش صف (> يوم) + المحذوف منطقياً من > 30 يوم. **مقفول افتراضياً** (p2.einv_att_gc) — القرار جوه einv_att_gc.
// مفتاح الخدمة عمره ما بيطلع للمتصفح، والمسار ما بيرجعش للمتصفح.
export const ATT_BUCKET = 'einv-att', ATT_MAX = 10 * 1024 * 1024, ATT_URL_SEC = 600;
export const ATT_MIME: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf' };
type F = (u: string, i?: any) => Promise<Response>;
export interface AttCtx { fetch: F; url: string; key: string; now: () => number; rand: () => string; rpcSvc: (fn: string, b: unknown) => Promise<any>; rpcUser: (fn: string, b: unknown) => Promise<any> }

const H = (c: AttCtx, extra: Record<string, string> = {}) => ({ apikey: c.key, Authorization: `Bearer ${c.key}`, ...extra });
async function jsonOf(r: Response) { const t = await r.text(); try { return JSON.parse(t); } catch { return { _raw: t.slice(0, 200) }; } }

export function attMagic(mime: string, b: Uint8Array) {   // أول بايتات الملف لازم تطابق النوع المكتوب
  const s = (i: number, t: string) => t.split('').every((ch, k) => b[i + k] === ch.charCodeAt(0));
  if (mime === 'image/jpeg') return b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
  if (mime === 'image/png') return b[0] === 0x89 && s(1, 'PNG');
  if (mime === 'image/webp') return s(0, 'RIFF') && s(8, 'WEBP');
  if (mime === 'application/pdf') return s(0, '%PDF');
  return false;
}
export function attB64(b64: string): Uint8Array | null {
  const t = String(b64 || '').replace(/^data:[^,]*,/, '').replace(/\s+/g, '');
  if (!t || t.length > Math.ceil(ATT_MAX / 3) * 4 + 8 || !/^[A-Za-z0-9+/]+={0,2}$/.test(t)) return null;
  try { const bin = atob(t), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; } catch { return null; }
}
export async function attBucket(c: AttCtx) {   // مرة واحدة: فولدر خاص بنوع وحجم محددين (لو موجود ⇒ تمام، ولو عام ⇒ نوقف)
  const r = await c.fetch(`${c.url}/storage/v1/bucket/${ATT_BUCKET}`, { headers: H(c) });
  if (r.ok) { const b = await r.json(); if (b && b.public) throw new Error('bucket_public'); return 'exists'; }
  await r.text();
  const m = await c.fetch(`${c.url}/storage/v1/bucket`, { method: 'POST', headers: H(c, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({ id: ATT_BUCKET, name: ATT_BUCKET, public: false, file_size_limit: ATT_MAX, allowed_mime_types: Object.keys(ATT_MIME) }) });
  if (!m.ok && m.status !== 409) { const j = await jsonOf(m); if (!/already exists|Duplicate/i.test(JSON.stringify(j))) throw new Error('bucket_create ' + m.status); }
  return 'created';
}
const gate = (g: any) => g?.code === 404 || /PGRST202|Could not find/.test(String(g?.err || '')) ? { status: 409, json: { ok: false, err: 'db', msg: 'ملف القاعدة 702 (مرفقات الفاتورة) لسه ما اتطبقش' } }
  : g?.off ? { status: 409, json: { ok: false, err: 'off', msg: 'مرفقات الفاتورة موقوفة من مفاتيح الإيقاف (einv_att)' } }
  : !g?.ok ? { status: 403, json: { ok: false, err: g?.err || 'perm', msg: g?.err === 'nf' ? 'المرفق مش موجود أو اتحذف' : 'لا تملك صلاحية «مرفقات الفاتورة الإلكترونية»' } } : null;

export async function runAtt(c: AttCtx, action: string, who: string, b: any, admin: boolean): Promise<{ status: number; json: any }> {
  if (action === 'att_up') {
    const g = await c.rpcUser('einv_att_ok', { p: { a: 'add' } }); const no = gate(g); if (no) return no;
    const rin = String(b?.rin || ''), iid = String(b?.iid || '').trim(), mime = String(b?.mime || '').toLowerCase(), ext = ATT_MIME[mime];
    if (!/^\d{9}$/.test(rin) || !/^[0-9A-Za-z][0-9A-Za-z/._-]{0,49}$/.test(iid)) return { status: 400, json: { ok: false, err: 'key', msg: 'الشركة أو الرقم الداخلي مش مظبوط' } };
    if (!ext) return { status: 400, json: { ok: false, err: 'mime', msg: 'المرفقات صور (JPG/PNG/WEBP) أو PDF بس' } };
    const bytes = attB64(b?.b64);
    if (!bytes || !bytes.length) return { status: 400, json: { ok: false, err: 'file', msg: 'الملف فاضي أو مش مقروء' } };
    if (bytes.length > ATT_MAX) return { status: 413, json: { ok: false, err: 'size', msg: 'الملف أكبر من 10 ميجا' } };
    if (!attMagic(mime, bytes)) return { status: 400, json: { ok: false, err: 'magic', msg: 'محتوى الملف مش مطابق لنوعه' } };
    await attBucket(c);
    const ym = new Date(c.now()).toISOString().slice(0, 7).replace('-', ''), path = `id/${rin}/${ym}/${c.rand()}.${ext}`;
    const u = await c.fetch(`${c.url}/storage/v1/object/${ATT_BUCKET}/${path}`, { method: 'POST', headers: H(c, { 'Content-Type': mime, 'x-upsert': 'false' }), body: bytes });
    if (!u.ok) { await u.text(); return { status: 502, json: { ok: false, err: 'upload', msg: 'تعذّر رفع الملف (' + u.status + ')' } }; }
    const kind = ['id', 'tax', 'other'].includes(String(b?.kind)) ? String(b.kind) : 'other';
    const r = await c.rpcSvc('einv_att_add', { p: { who, rin, iid, draft: String(b?.draft || ''), path, name: String(b?.name || '').slice(0, 120), mime, size: bytes.length, kind } });
    if (!r?.ok) {   // ما اتسجلش ⇒ نمسح الملف (مفيش ملفات يتيمة)
      try { const d = await c.fetch(`${c.url}/storage/v1/object/${ATT_BUCKET}`, { method: 'DELETE', headers: H(c, { 'Content-Type': 'application/json' }), body: JSON.stringify({ prefixes: [path] }) }); await d.text(); } catch { /* */ }
      return { status: r?.err === 'off' ? 409 : 400, json: { ok: false, err: r?.err || 'reg', msg: r?.err === 'off' ? 'مرفقات الفاتورة موقوفة' : String(r?.err || 'تعذّر تسجيل المرفق').slice(0, 160) } };
    }
    return { status: 200, json: { ok: true, id: r.id } };
  }
  if (action === 'att_url') {
    const id = String(b?.id || ''); if (!/^\d{1,15}$/.test(id)) return { status: 400, json: { ok: false, err: 'id' } };
    const g = await c.rpcUser('einv_att_ok', { p: { a: 'get', id } }); const no = gate(g); if (no) return no;
    const r = await c.fetch(`${c.url}/storage/v1/object/sign/${ATT_BUCKET}/${g.path}`, { method: 'POST', headers: H(c, { 'Content-Type': 'application/json' }), body: JSON.stringify({ expiresIn: ATT_URL_SEC }) });
    const j = await jsonOf(r); const su = String(j.signedURL || j.signedUrl || '');
    if (!r.ok || !/^\/object\/sign\//.test(su)) return { status: 502, json: { ok: false, err: 'sign', msg: 'تعذّر عمل رابط الفتح' } };
    return { status: 200, json: { ok: true, url: `${c.url}/storage/v1${su}`, exp: ATT_URL_SEC, mime: g.mime } };
  }
  if (action === 'att_gc') {
    if (!admin) return { status: 403, json: { ok: false, err: 'perm', msg: 'للمدير فقط' } };
    const p0 = await c.rpcSvc('einv_att_gc', { p: { a: 'plan', objs: [] } });
    if (p0?.off) return { status: 200, json: { ok: true, off: true, msg: 'التنضيف مقفول (p2.einv_att_gc) لحد موافقة المالك' } };
    const objs: { name: string; at: string }[] = [];
    const list = async (prefix: string, depth: number): Promise<void> => {
      for (let off = 0; off < 5000 && objs.length < 5000; off += 1000) {
        const r = await c.fetch(`${c.url}/storage/v1/object/list/${ATT_BUCKET}`, { method: 'POST', headers: H(c, { 'Content-Type': 'application/json' }), body: JSON.stringify({ prefix, limit: 1000, offset: off }) });
        if (!r.ok) { await r.text(); return; }
        const L: any[] = await r.json(); if (!Array.isArray(L) || !L.length) return;
        for (const x of L) {
          const nm = prefix + String(x?.name || '');
          if (x?.id == null) { if (depth < 2) await list(nm + '/', depth + 1); } else objs.push({ name: nm, at: String(x.created_at || '') });
        }
        if (L.length < 1000) return;
      }
    };
    await list('id/', 0);
    const pl = await c.rpcSvc('einv_att_gc', { p: { a: 'plan', objs } });
    const del: string[] = Array.isArray(pl?.del) ? pl.del.filter((x: unknown) => typeof x === 'string' && /^id\/\d{9}\/\d{6}\/[^/]+$/.test(x as string)) : [];
    const done: string[] = [];
    for (let i = 0; i < del.length; i += 100) {
      const part = del.slice(i, i + 100);
      const r = await c.fetch(`${c.url}/storage/v1/object/${ATT_BUCKET}`, { method: 'DELETE', headers: H(c, { 'Content-Type': 'application/json' }), body: JSON.stringify({ prefixes: part }) });
      await r.text(); if (r.ok) done.push(...part);
    }
    await c.rpcSvc('einv_att_gc', { p: { a: 'done', paths: done, who } });
    return { status: 200, json: { ok: true, seen: objs.length, del: done.length } };
  }
  return { status: 400, json: { ok: false, err: 'action' } };
}
