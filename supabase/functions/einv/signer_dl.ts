// (V909 · sgdl) ⬇️ تحميل برنامج التوقيع من تخزين Supabase **خاص** — قرار المالك 19/12 («يتنزّل من مكان خاص» ثم «عدّل الباتش على كده»)
//   • الفولدر: bucket «einv-signer» (public=false) — بيتعمل أول مرة المدير يرفع (Storage API بمفتاح الخدمة؛ مفيش ملف قاعدة).
//   • الملفات: signer/<النسخة>/SmartManagerSigner-portable.zip + signer/latest.json (المؤشر: ver, sha256, size, path, at, by, notes).
//   • signer_dl  (einv.view + صلاحية التوقيع/التجهيز: einv.draftw أو einv.submit أو المدير) ⇒ {rel, url} — الرابط موقّع وصالح 10 دقايق بس.
//   • signer_up  (المدير بس) {ver, size} ⇒ رابط رفع موقّع للفولدر الخاص (المتصفح بيرفع الـzip مباشرة — الملف ما بيعدّيش على الدالة).
//   • signer_pub (المدير بس) {ver, sha256, size, notes} ⇒ بيتأكد إن الملف اترفع (الحجم + أول بايتات zip) وبعدين يكتب latest.json.
//     نشر نسخة قديمة تاني = رجوع (الملفات القديمة بتفضل في فولدراتها).
// (V912 · sglink) الـzip بقى 66 ميجا وحد الرفع في Free = 50 ⇒ المالك بيرفعه على جوجل درايف ويحط رابط المشاركة:
//   • signer_link (المدير بس) {url, ver?, notes?} ⇒ signer/link.json {url, ver, at, by, notes} في نفس الفولدر الخاص. url فاضي = مسح.
//     الرابط لازم https على drive.google.com أو docs.google.com بالظبط (تحليل URL صارم، ≤ 500 حرف).
//   • signer_dl بيرجّع كمان link: {url, ver, at, by, notes} | null — وبيشتغل حتى لو مفيش نسخة في الفولدر (rel null). قراءة link.json لو فشلت ⇒ null.
// المفتاح (service role) عمره ما بيطلع للمتصفح؛ المتصفح بياخد روابط موقّعة قصيرة بس.
export const SG_BUCKET = 'einv-signer', SG_MAX = 50 * 1024 * 1024, SG_URL_SEC = 600;   // (queue907) 50 ميجا = حد الرفع العام في خطة Free (فولدر بحد أكبر ممكن يترفض)
export const SG_VER = /^\d{1,3}\.\d{1,3}\.\d{1,3}$/, SG_SHA = /^[0-9a-f]{64}$/;
export const sgPath = (ver: string) => `signer/${ver}/SmartManagerSigner-portable.zip`;
export const SG_LINK_HOSTS: Record<string, 1> = { 'drive.google.com': 1, 'docs.google.com': 1 }, SG_LINK_MAX = 500;
export function sgLinkOk(v: unknown): string | null {   // رابط جوجل درايف سليم ⇒ نفس الرابط (href) · غير كده ⇒ null
  const s = typeof v === 'string' ? v.trim() : '';
  if (!s || s.length > SG_LINK_MAX || /[\s<>"'`\\]/.test(s)) return null;
  let u: URL; try { u = new URL(s); } catch { return null; }
  if (u.protocol !== 'https:' || !SG_LINK_HOSTS[u.hostname] || u.username || u.password || u.port) return null;
  return u.href.length > SG_LINK_MAX ? null : u.href;
}
type F = (u: string, i?: any) => Promise<Response>;
export interface SgCtx { fetch: F; url: string; key: string; now: () => number }

const H = (c: SgCtx, extra: Record<string, string> = {}) => ({ apikey: c.key, Authorization: `Bearer ${c.key}`, ...extra });
async function jsonOf(r: Response) { const t = await r.text(); try { return JSON.parse(t); } catch { return { _raw: t.slice(0, 200) }; } }

export async function sgBucket(c: SgCtx) {   // مرة واحدة: فولدر خاص (لو موجود ⇒ تمام)
  const r = await c.fetch(`${c.url}/storage/v1/bucket/${SG_BUCKET}`, { headers: H(c) });
  if (r.ok) { const b = await r.json(); if (b && b.public) throw new Error('bucket_public'); return 'exists'; }   // أمان: لو حد خلاه عام ⇒ نوقف
  const m = await c.fetch(`${c.url}/storage/v1/bucket`, { method: 'POST', headers: H(c, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({ id: SG_BUCKET, name: SG_BUCKET, public: false, file_size_limit: SG_MAX, allowed_mime_types: ['application/zip', 'application/x-zip-compressed', 'application/octet-stream', 'application/json'] }) });
  if (!m.ok && m.status !== 409) { const j = await jsonOf(m); if (!/already exists|Duplicate/i.test(JSON.stringify(j))) throw new Error('bucket_create ' + m.status); }
  return 'created';
}
export async function sgLatest(c: SgCtx) {
  const r = await c.fetch(`${c.url}/storage/v1/object/authenticated/${SG_BUCKET}/signer/latest.json`, { headers: H(c, { 'Cache-Control': 'no-cache' }) });
  if (r.status === 400 || r.status === 404) { await r.text(); return null; }
  if (!r.ok) throw new Error('latest ' + r.status);
  const j = await r.json(); return j && SG_VER.test(String(j.ver || '')) && SG_SHA.test(String(j.sha256 || '')) ? j : null;
}
export async function sgLink(c: SgCtx) {   // signer/link.json — أي فشل ⇒ null (التحميل من الفولدر يفضل شغال)
  try {
    const r = await c.fetch(`${c.url}/storage/v1/object/authenticated/${SG_BUCKET}/signer/link.json`, { headers: H(c, { 'Cache-Control': 'no-cache' }) });
    if (!r.ok) { await r.text(); return null; }
    const j = await r.json(), url = j && sgLinkOk(j.url);
    if (!url) return null;
    return { url, ver: SG_VER.test(String(j.ver || '')) ? String(j.ver) : '', at: String(j.at || ''), by: String(j.by || '').slice(0, 60), notes: String(j.notes || '').slice(0, 300) };
  } catch { return null; }
}
async function sgSize(c: SgCtx, path: string): Promise<{ size: number; zip: boolean } | null> {   // الحجم + أول 4 بايت (PK\x03\x04) من غير تنزيل الملف كله
  const r = await c.fetch(`${c.url}/storage/v1/object/authenticated/${SG_BUCKET}/${path}`, { headers: H(c, { Range: 'bytes=0-3' }) });
  if (r.status === 400 || r.status === 404) { await r.text(); return null; }
  if (!r.ok) throw new Error('object ' + r.status);
  const b = new Uint8Array(await r.arrayBuffer());
  const cr = r.headers.get('content-range') || '', m = cr.match(/\/(\d+)\s*$/);
  const size = m ? +m[1] : r.status === 200 ? b.length : -1;
  return { size, zip: b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04 };
}

export async function runSignerDl(c: SgCtx, action: string, who: string, b: any): Promise<{ status: number; json: any }> {
  if (action === 'signer_dl') {
    const [lr, link] = await Promise.all([sgLatest(c).then(v => ({ v }), e => ({ e })), sgLink(c)]);   // (V912) الرابط بيتقرا جنب النسخة
    if ('e' in lr && !link) throw lr.e;   // زي الأول بالظبط لو مفيش رابط درايف
    const rel = 'v' in lr ? lr.v : null;
    if (!rel) return { status: 200, json: { ok: true, rel: null, link } };
    const r = await c.fetch(`${c.url}/storage/v1/object/sign/${SG_BUCKET}/${rel.path}`, { method: 'POST', headers: H(c, { 'Content-Type': 'application/json' }), body: JSON.stringify({ expiresIn: SG_URL_SEC }) });
    const j = await jsonOf(r); const su = String(j.signedURL || j.signedUrl || '');
    const rj = { ver: rel.ver, sha256: rel.sha256, size: rel.size, at: rel.at, by: rel.by, notes: rel.notes || '' };
    if (!r.ok || !/^\/object\/sign\//.test(su)) return link ? { status: 200, json: { ok: true, rel: rj, link, warn: 'sign' } } : { status: 502, json: { ok: false, err: 'sign', msg: 'تعذّر عمل رابط التحميل' } };
    const dl = 'SmartManagerSigner-portable-' + rel.ver + '.zip';
    return { status: 200, json: { ok: true, rel: rj, link,
      url: `${c.url}/storage/v1${su}${su.includes('?') ? '&' : '?'}download=${encodeURIComponent(dl)}`, exp: SG_URL_SEC } };
  }
  if (action === 'signer_link') {   // (V912 · sglink) المدير بس (الصلاحية في index.ts)
    if (b?.url != null && typeof b.url !== 'string') return { status: 400, json: { ok: false, err: 'url', msg: 'الرابط مش سليم' } };
    const raw = String(b?.url || '').trim();
    const lv = String(b?.ver || '').trim(), notes = String(b?.notes || '').trim().slice(0, 300);
    if (raw && raw.length > SG_LINK_MAX) return { status: 400, json: { ok: false, err: 'url', msg: 'الرابط أطول من ' + SG_LINK_MAX + ' حرف' } };
    const url = raw ? sgLinkOk(raw) : '';
    if (url === null) return { status: 400, json: { ok: false, err: 'url', msg: 'الرابط لازم يكون https من drive.google.com أو docs.google.com بس' } };
    if (lv && !SG_VER.test(lv)) return { status: 400, json: { ok: false, err: 'ver', msg: 'رقم النسخة لازم يكون زي 1.0.3' } };
    await sgBucket(c);
    const lk = url ? { url, ver: lv, at: new Date(c.now()).toISOString(), by: String(who || '').slice(0, 60), notes } : { url: '', at: new Date(c.now()).toISOString(), by: String(who || '').slice(0, 60) };
    const r = await c.fetch(`${c.url}/storage/v1/object/${SG_BUCKET}/signer/link.json`, { method: 'POST', headers: H(c, { 'x-upsert': 'true', 'Content-Type': 'application/json', 'Cache-Control': 'no-cache' }), body: JSON.stringify(lk) });
    if (!r.ok) { await r.text(); return { status: 502, json: { ok: false, err: 'link', msg: 'تعذّر حفظ الرابط' } }; }
    return { status: 200, json: { ok: true, link: url ? lk : null } };
  }
  const ver = String(b?.ver || ''), size = Number(b?.size);
  if (!SG_VER.test(ver)) return { status: 400, json: { ok: false, err: 'ver', msg: 'رقم النسخة لازم يكون زي 1.0.3' } };
  if (action === 'signer_up') {
    if (!(size > 1000 && size <= SG_MAX)) return { status: 400, json: { ok: false, err: 'size', msg: 'حجم الملف لازم يكون أقل من 50 ميجا' } };
    await sgBucket(c);
    const r = await c.fetch(`${c.url}/storage/v1/object/upload/sign/${SG_BUCKET}/${sgPath(ver)}`, { method: 'POST', headers: H(c, { 'x-upsert': 'true', 'Content-Type': 'application/json' }), body: '{}' });
    const j = await jsonOf(r); const u = String(j.url || '');
    if (!r.ok || !/^\/object\/upload\/sign\//.test(u)) return { status: 502, json: { ok: false, err: 'upurl', msg: 'تعذّر عمل رابط الرفع' } };
    return { status: 200, json: { ok: true, up: `${c.url}/storage/v1${u}`, path: sgPath(ver) } };
  }
  if (action === 'signer_pub') {
    const sha = String(b?.sha256 || '').toLowerCase(), notes = String(b?.notes || '').slice(0, 300);
    if (!SG_SHA.test(sha)) return { status: 400, json: { ok: false, err: 'sha', msg: 'بصمة SHA-256 مش سليمة' } };
    const o = await sgSize(c, sgPath(ver));
    if (!o) return { status: 409, json: { ok: false, err: 'missing', msg: 'ملف النسخة ' + ver + ' مش موجود في الفولدر الخاص — ارفعه الأول' } };
    if (!o.zip) return { status: 409, json: { ok: false, err: 'notzip', msg: 'الملف المرفوع مش zip' } };
    if (size > 0 && o.size >= 0 && o.size !== size) return { status: 409, json: { ok: false, err: 'size', msg: 'حجم الملف المرفوع (' + o.size + ') غير الحجم المتوقع (' + size + ')' } };
    const rel = { ver, sha256: sha, size: o.size >= 0 ? o.size : size, path: sgPath(ver), at: new Date(c.now()).toISOString(), by: String(who || '').slice(0, 60), notes };
    const r = await c.fetch(`${c.url}/storage/v1/object/${SG_BUCKET}/signer/latest.json`, { method: 'POST', headers: H(c, { 'x-upsert': 'true', 'Content-Type': 'application/json', 'Cache-Control': 'no-cache' }), body: JSON.stringify(rel) });
    if (!r.ok) { await r.text(); return { status: 502, json: { ok: false, err: 'latest', msg: 'تعذّر حفظ النسخة الحالية' } }; }
    return { status: 200, json: { ok: true, rel } };
  }
  return { status: 400, json: { ok: false, err: 'action' } };
}
