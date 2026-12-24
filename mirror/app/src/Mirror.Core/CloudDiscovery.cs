// Smart Manager Local Mirror — أول تشغيل: من «رابط البرنامج اللي بتفتحه كل يوم» بنوصل لوحدنا لعنوان السحابة والمفتاح العام
//   صفحة الغلاف (GitHub Pages) فيها رابط دالة app ⇒ app?pub=1 بيرجّع {url, anon} (نفس الإعداد العام اللي أي متصفح بياخده). مفيش أسرار ومفيش نسخ مفاتيح.
using System.Net;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace Mirror;

public static class CloudDiscovery
{
    public sealed record Found(string PageUrl, string CloudUrl, string Anon);
    static readonly Regex FnRx = new(@"https://[a-z0-9]+\.supabase\.co/functions/v1/app\b", RegexOptions.IgnoreCase);
    static readonly Regex LoopRx = new(@"http://127\.0\.0\.1:\d+/functions/v1/app\b");   // سحابة تجريبية على نفس الجهاز (اختبار بس)

    /// <summary>https دايماً — وhttp على الجهاز نفسه بس (الاختبار).</summary>
    public static bool UrlOk(string u) => Uri.TryCreate(u, UriKind.Absolute, out var x) && (x.Scheme == "https" || (x.Scheme == "http" && x.Host == "127.0.0.1"));
    public static string? FnFromPage(string html, bool loopback) => FnRx.Match(html) is { Success: true } m ? m.Value : loopback && LoopRx.Match(html) is { Success: true } l ? l.Value : null;
    public static bool IsServiceRole(string jwt)
    {
        try
        {
            if (jwt.StartsWith("sb_secret_", StringComparison.Ordinal)) return true;
            var s = jwt.Split('.'); if (s.Length != 3) return false;
            var p = s[1].Replace('-', '+').Replace('_', '/'); p = p.PadRight(p.Length + (4 - p.Length % 4) % 4, '=');
            using var j = JsonDocument.Parse(Convert.FromBase64String(p)); return j.RootElement.TryGetProperty("role", out var r) && r.GetString() == "service_role";
        }
        catch { return false; }
    }

    public static async Task<Found> FindAsync(string link, HttpMessageHandler? handler = null, CancellationToken ct = default)
    {
        link = link.Trim(); if (link.Length > 0 && !link.Contains("://")) link = "https://" + link;
        if (!UrlOk(link)) throw new InvalidOperationException("الرابط مش مظبوط. انسخه من شريط العنوان فوق وأنت فاتح البرنامج — بيبدأ بـ https://");
        using var http = handler == null ? new HttpClient(new HttpClientHandler { AutomaticDecompression = DecompressionMethods.All }) : new HttpClient(handler, false);
        http.Timeout = TimeSpan.FromSeconds(30);
        string? fn = FnFromPage(link, false), page = link;
        if (fn != null) page = "";   // لصق رابط الدالة نفسها ⇒ نعرف السحابة بس مش صفحة العرض
        else
        {
            string html;
            try { using var r = await http.GetAsync(link, ct); if (!r.IsSuccessStatusCode) throw new InvalidOperationException("الصفحة دي ما فتحتش (كود " + (int)r.StatusCode + "). اتأكد إن الرابط هو نفسه اللي بتفتح منه البرنامج."); html = await r.Content.ReadAsStringAsync(ct); }
            catch (Exception e) when (e is HttpRequestException or TaskCanceledException) { throw new InvalidOperationException("مش قادر أوصل للرابط. اتأكد إن النت شغال وجرّب تاني."); }
            fn = FnFromPage(html, new Uri(link).Host == "127.0.0.1") ?? throw new InvalidOperationException("الصفحة دي مش صفحة البرنامج. افتح البرنامج في المتصفح زي كل يوم وانسخ الرابط من فوق.");
        }
        try
        {
            using var r = await http.GetAsync(fn + "?pub=1", ct);
            if (!r.IsSuccessStatusCode) throw new InvalidOperationException("سيرفر البرنامج رد بكود " + (int)r.StatusCode + " — جرّب بعد شوية.");
            using var j = JsonDocument.Parse(await r.Content.ReadAsStringAsync(ct));
            var url = (j.RootElement.GetProperty("url").GetString() ?? "").TrimEnd('/'); var anon = j.RootElement.GetProperty("anon").GetString() ?? "";
            if (!UrlOk(url) || anon.Length == 0 || IsServiceRole(anon)) throw new InvalidOperationException("إعداد السحابة رجع ناقص — كلّم الدعم.");
            return new Found(page, url, anon);
        }
        catch (Exception e) when (e is HttpRequestException or TaskCanceledException or JsonException or KeyNotFoundException) { throw new InvalidOperationException("سيرفر البرنامج ما ردش صح — جرّب بعد شوية."); }
    }
}
