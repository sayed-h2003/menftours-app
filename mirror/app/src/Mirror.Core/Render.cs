// Smart Manager Local Mirror — (0.3.7) محرك تحويل HTML ⇒ PDF / صورة PNG **من الجهاز** (قرار المالك 25/12: «محرك تحويل PDF داخل برنامج الويندوز لنسخة الويندوز،
// لكن نسخة السحابة سيبها زي ما هي على جوجل سكريبت»). بيشتغل بس لما الصفحة متقدَّمة من البوابة المحلية (window.__MIRROR_LOCAL__) وفي كل حالات الاتصال (ok/cloud_down/no_internet).
//   · التنفيذ الفعلي في Mirror.App (WebView2 مخفي — RenderEngine.cs) عبر IMirrorHost.RenderAsync؛ Mirror.Host (لينكس) من غير مضيف ⇒ 503 «غير متاح خارج ويندوز».
//   · هنا: طابور بوظيفة واحدة في الوقت (SemaphoreSlim) · مهلة 60 ث · المستند بيتقدّم للـWebView2 من البوابة نفسها (GET /_mirror/render/doc/<id> لمرة واحدة) بعد ما روابط الخطوط
//     (fonts.googleapis ⇒ /vendor/fonts المحلية — Cairo/Tajawal محزومين) تتبدّل ⇒ الخط العربي شغال أوفلاين · فحص بداية الملف (%PDF- / PNG) والحجم.
//   · الواجهة ما بتتغيّرش تقريباً: نفس نداء السحابة POST /functions/v1/gas {fn: htmlToPdfText|glStmtPdf|…, args:[html, name]} بيتجاوب عليه محلياً بنفس الشكل {ok, d:{success, pdfBase64, fileName}}.
//     الصورة: POST /_mirror/render {as:'png', html, name, width, scale} ⇒ {ok, b64, ct, name} (نفس شكل renderDoc في دالة gas). الإيقاف من الواجهة: localStorage.v960_off_lrender='1'، ومن الإعدادات localRender=false.
//   · تحويلات البوتات والطوابير (conv.invalid عبر Apps Script) زي ما هي على السحابة — مش هنا.
using System.Collections.Concurrent;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace Mirror;

/// <summary>طلب تحويل واحد. As = pdf | png · Width/Scale للصورة بس (الافتراضي زي محوّل السحابة: 900 بكسل × 3).</summary>
public sealed record RenderJob(string As, string Html, string Name, bool Landscape, int Width, double Scale);
public sealed record RenderOut(bool Ok, byte[] Bytes, string Ct, string Err, int Ms)
{
    public static RenderOut Fail(string err, int ms = 0) => new(false, Array.Empty<byte>(), "", err, ms);
}

public sealed class LocalRender
{
    public const string Unavailable = "التحويل المحلي غير متاح خارج ويندوز.", FailedMsg = "تعذّر التحويل محلياً.";
    /// <summary>دوال الواجهة اللي بتبعت HTML وبتستنى {pdfBase64}: args = [html, name] (الرمز اتشال قبل الإرسال في edgeFileCall/edgePost_).</summary>
    public static readonly string[] PdfFns = { "htmlToPdfText", "glStmtPdf", "accStatementPdf", "flightCmpPdf", "generateHousingPdf" };
    static readonly Regex LandRx = new(@"@page\s*\{[^}]*landscape", RegexOptions.IgnoreCase | RegexOptions.Compiled);
    static readonly Regex BadName = new(@"[\\/:*?""<>|]", RegexOptions.Compiled);
    const string FontLink = "<link rel=\"stylesheet\" href=\"https://fonts.googleapis.com/css2?family=Tajawal:wght@400;500;700;800&family=Cairo:wght@400;600;700;800&display=swap\">";

    readonly MirrorConfig _cfg; readonly IMirrorHost? _host; readonly Action<string> _log; readonly SemaphoreSlim _one = new(1, 1);
    readonly ConcurrentDictionary<string, (string html, DateTime at)> _docs = new();
    int _done, _failed, _ms; string _lastErr = "";
    public LocalRender(MirrorConfig cfg, IMirrorHost? host, Action<string> log) { _cfg = cfg; _host = host; _log = log; }

    /// <summary>المضيف موجود وبيقدر يحوّل (ويندوز + WebView2) والإعداد مفتوح.</summary>
    public bool Available => _cfg.LocalRender && _host is { CanRender: true };
    public TimeSpan Timeout => TimeSpan.FromSeconds(Math.Clamp(_cfg.RenderTimeoutSec, 1, 300));
    public object Status(object? cloud = null) => new { on = _cfg.LocalRender, host = _host is { CanRender: true }, available = Available, done = _done, failed = _failed, lastMs = _ms, lastErr = _lastErr, cloud };   // cloud: (0.3.8) عدّادات «خدمة التحويل للسحابة» (RenderWorker)

    public static bool IsPdfFn(string fn) => Array.IndexOf(PdfFns, fn) >= 0;
    public static bool Landscape(string html) => LandRx.IsMatch(html ?? "");
    public static string CleanName(string? name, string dflt) { var n = BadName.Replace(name ?? "", "-").Trim(); n = Regex.Replace(n, @"\.(html?|pdf|png)$", "", RegexOptions.IgnoreCase).Trim(); return n.Length == 0 ? dflt : n; }
    /// <summary>نفس withFonts في دالة gas: مستند كامل + رابط خطَّي Tajawal/Cairo لو مش موجود (البوابة بتبدّله بالنسخة المحلية).</summary>
    public static string WithFonts(string html)
    {
        var h = html ?? "";
        if (!Regex.IsMatch(h, @"<html[\s>]", RegexOptions.IgnoreCase)) h = "<!DOCTYPE html><html dir=\"rtl\" lang=\"ar\"><head><meta charset=\"utf-8\"></head><body>" + h + "</body></html>";
        if (Regex.IsMatch(h, @"fonts\.googleapis\.com/css|/vendor/fonts/css2", RegexOptions.IgnoreCase)) return h;
        var m = Regex.Match(h, @"<head[^>]*>", RegexOptions.IgnoreCase); if (m.Success) return h.Insert(m.Index + m.Length, FontLink);
        m = Regex.Match(h, @"<html[^>]*>", RegexOptions.IgnoreCase); return m.Success ? h.Insert(m.Index + m.Length, "<head>" + FontLink + "</head>") : FontLink + h;
    }
    /// <summary>الملف شكله صح؟ (%PDF- أو توقيع PNG) وحجمه معقول.</summary>
    public static bool LooksLike(byte[]? b, string @as)
    {
        if (b == null || b.Length < 800) return false;
        return @as == "png" ? b.Length > 8 && b[0] == 0x89 && b[1] == 0x50 && b[2] == 0x4E && b[3] == 0x47
                            : b[0] == (byte)'%' && b[1] == (byte)'P' && b[2] == (byte)'D' && b[3] == (byte)'F' && b[4] == (byte)'-';
    }
    /// <summary>الطلب من JSON الواجهة: {as, html, name, width, scale}.</summary>
    public static RenderJob? Parse(JsonElement b)
    {
        if (b.ValueKind != JsonValueKind.Object || !b.TryGetProperty("html", out var h) || h.ValueKind != JsonValueKind.String || h.GetString()!.Trim().Length == 0) return null;
        var html = h.GetString()!; var @as = b.TryGetProperty("as", out var a) && a.ValueKind == JsonValueKind.String && a.GetString() == "png" ? "png" : "pdf";
        int w = 900; double sc = 3;
        if (b.TryGetProperty("width", out var wj) && wj.ValueKind == JsonValueKind.Number) w = (int)wj.GetDouble();
        if (b.TryGetProperty("scale", out var sj) && sj.ValueKind == JsonValueKind.Number) sc = sj.GetDouble();
        w = Math.Clamp(w, 600, 4000); sc = Math.Clamp(sc, 1, 4); if (w * sc > 4000) sc = Math.Round(4000.0 / w, 2);
        return new RenderJob(@as, html, CleanName(b.TryGetProperty("name", out var n) && n.ValueKind == JsonValueKind.String ? n.GetString() : null, @as == "png" ? "صورة" : "مستند"), Landscape(html), w, sc);
    }

    /// <summary>تحويل واحد في الوقت: المستند يتحفظ لمرة واحدة ⇒ المضيف يفتح رابطه من البوابة ويحوّله ⇒ فحص البايتات. أي خطأ ⇒ Ok=false (البوابة تقرّر: السحابة لو متصلة وإلا رسالة).</summary>
    /// <summary>(0.3.8) فيه تحويل شغّال دلوقتي (تفاعلي أو للسحابة) — عامل السحابة ما بياخدش وظيفة وهو مشغول.</summary>
    public bool Busy => _one.CurrentCount == 0;
    public Task<RenderOut> RenderAsync(RenderJob job, CancellationToken ct = default) => RenderAsync(job, null, ct);
    /// <summary>timeout: مهلة أقصر من الإعداد (عامل السحابة ≤ 45 ث علشان الوظيفة كلها تخلص قبل مهلة ركود الطابور 180 ث).</summary>
    public async Task<RenderOut> RenderAsync(RenderJob job, TimeSpan? timeout, CancellationToken ct = default)
    {
        var tmo = timeout is { } t && t < Timeout ? t : Timeout;
        if (!Available) return RenderOut.Fail(Unavailable);
        var t0 = Environment.TickCount64; string id = Guid.NewGuid().ToString("N");
        try { await _one.WaitAsync(ct); } catch (OperationCanceledException) { return RenderOut.Fail("cancelled"); }
        try
        {
            Sweep(); _docs[id] = (WithFonts(job.Html), DateTime.UtcNow);
            using var cts = CancellationTokenSource.CreateLinkedTokenSource(ct); cts.CancelAfter(tmo);
            byte[]? bytes;
            try { bytes = await _host!.RenderAsync(job, _cfg.LocalUrl + "/_mirror/render/doc/" + id, cts.Token); }
            catch (OperationCanceledException) when (!ct.IsCancellationRequested) { return Done(false, "timeout " + (int)tmo.TotalSeconds + "s", t0, job); }
            catch (Exception e) { return Done(false, e.GetType().Name + " " + Trim(e.Message), t0, job); }
            if (!LooksLike(bytes, job.As)) return Done(false, bytes == null || bytes.Length == 0 ? "empty" : "bad " + job.As + " (" + bytes.Length + " bytes)", t0, job);
            Done(true, "", t0, job); return new RenderOut(true, bytes!, job.As == "png" ? "image/png" : "application/pdf", "", (int)(Environment.TickCount64 - t0));
        }
        finally { _docs.TryRemove(id, out _); _one.Release(); }
    }
    RenderOut Done(bool ok, string err, long t0, RenderJob job)
    {
        var ms = (int)(Environment.TickCount64 - t0); _ms = ms;
        if (ok) { Interlocked.Increment(ref _done); _log("التحويل المحلي: " + job.As + " ✓ " + ms + "ms"); return new RenderOut(true, Array.Empty<byte>(), "", "", ms); }
        Interlocked.Increment(ref _failed); _lastErr = err; _log("التحويل المحلي: " + job.As + " ✗ " + err + " (" + ms + "ms)"); return RenderOut.Fail(err, ms);
    }
    /// <summary>المستند للـWebView2 المخفي — لمرة واحدة (بيتشال أول ما يتقرا)، ومن غير أي رمز لأن الرابط عشوائي وعلى 127.0.0.1 بس.</summary>
    public string? TakeDoc(string id) => _docs.TryRemove(id, out var d) ? d.html : null;
    void Sweep() { var old = DateTime.UtcNow.AddMinutes(-5); foreach (var k in _docs.Where(x => x.Value.at < old).Select(x => x.Key).ToList()) _docs.TryRemove(k, out _); }
    static string Trim(string s) => s.Length > 120 ? s[..120] : s;
}
