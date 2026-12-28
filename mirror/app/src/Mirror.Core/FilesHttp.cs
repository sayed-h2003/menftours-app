// Smart Manager Local Mirror — (0.4.3) المرفقات في البوابة: نفس المسارات اللي الواجهة بتناديها على السحابة، من الجهاز، بقرار صلاحية محلي مطابق للسحابة
//   GET /storage/v1/object/authenticated/{bk-att|gl-att}/<مسار> ⇒ شرط storage.objects الحي (FileAccessCheck) · GET /storage/v1/object/public/logos/<مسار> ⇒ لو المخزن عام على السحابة
//   GET /functions/v1/msgf/{get|bmr}?id= ⇒ msg_att_get_ok / bm_rcpt_get_ok برمز المستخدم · POST /functions/v1/einv {action:'att_url'} ⇒ einv_att_ok ثم رابط محلي /_mirror/file/<رمز> 10 دقايق
//   الترتيب: دخول (401) ⇒ مسار سليم (400) ⇒ صلاحية (403/404) ⇒ الملف من الجهاز ⇒ متصل: يتنزّل دلوقتي برمز الجهاز · أوفلاين: 503 برسالة واضحة. القايمة لسه ما وصلتش/الإعداد مقفول ⇒ false = المسار القديم.
using System.Collections.Concurrent;
using System.Net.Http.Headers;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Http;

namespace Mirror;

public sealed class FilesHttp
{
    public const string MissingMsg = "لم يُنزَّل هذا المرفق بعد على هذا الجهاز. اتصل بالإنترنت ثم أعد المحاولة.", FailMsg = "تعذّر تنزيل المرفق من السحابة الآن. أعد المحاولة بعد قليل.",
        GoneMsg = "هذا المرفق غير متاح: حُذف من السحابة أو لم يُعتمد بعد.", DenyMsg = "لا تملك صلاحية عرض هذا المرفق.", DbMsg = "تعذّر التحقق من صلاحية عرض المرفق لأن بيانات الجهاز غير متاحة الآن.", BadMsg = "طلب المرفق غير صالح.", LimitMsg = "هذا المرفق غير متاح دون اتصال على هذا الجهاز.", LoginMsg = "سجّل الدخول أولاً.";
    const string Auth = "/storage/v1/object/authenticated/", Pub = "/storage/v1/object/public/", Link = "/_mirror/file/";
    static readonly string[] Safe = { "image/jpeg", "image/png", "image/gif", "image/webp", "image/bmp", "image/avif", "application/pdf" };
    readonly MirrorConfig _cfg; readonly LocalSecrets _sec; readonly FileMirror _f; readonly HttpClient _local; readonly Action<string> _log; readonly Func<GatewayState> _st;
    readonly ConcurrentDictionary<string, (string b, string p, string name, DateTime exp)> _links = new(StringComparer.Ordinal);
    /// <summary>قرار شرط المخزن: (claims, bucket, path) ⇒ مسموح / مرفوض / null القاعدة مش بترد — قابل للاستبدال في الاختبار.</summary>
    public Func<string, string, string, CancellationToken, Task<bool?>> Policy { get; set; }
    public FilesHttp(MirrorConfig cfg, LocalSecrets sec, FileMirror f, HttpClient local, Func<GatewayState> st, Action<string> log)
    { _cfg = cfg; _sec = sec; _f = f; _local = local; _st = st; _log = log; Policy = (cl, b, p, ct) => FileAccessCheck.PolicyAsync(DeltaSync.Conn(cfg, sec), f.Policy, cl, b, p, ct); }

    /// <summary>مسار ملف مقبول: من غير مقطع فاضي أو . أو .. أو \ أو حروف تحكم أو % باقية من ترميز مزدوج.</summary>
    public static bool Clean(string p) => p.Length is > 0 and <= 500 && !Regex.IsMatch(p, @"[\\%\p{Cc}]") && p.Split('/').All(s => s is not ("" or "." or ".."));
    static async Task<bool> Err(HttpResponse res, int status, string msg, bool offline = false)
    { res.StatusCode = status; res.ContentType = "application/json; charset=utf-8"; res.Headers["Cache-Control"] = "no-store"; await res.WriteAsync(JsonSerializer.Serialize(new { ok = false, mirror = true, offline, error = msg, msg })); return true; }
    string Token(HttpRequest req, out JsonElement claims)
    {
        claims = default; var h = req.Headers.Authorization.ToString(); if (!h.StartsWith("Bearer ", StringComparison.OrdinalIgnoreCase)) return ""; var t = h[7..].Trim();
        return LocalJwt.VerifyUser(_sec.JwtSecret, t, out claims) && claims.TryGetProperty("app_user", out var u) && u.ValueKind == JsonValueKind.String && u.GetString()!.Length > 0 ? t : "";
    }
    /// <summary>الصفحة/المستند ⇒ شعارات الشركات من الجهاز (الرابط العام المخزّن بيشاور على السحابة).</summary>
    public string LocalLogos(string html) => _f.Serving && _f.IsPublic("logos") && _cfg.CloudUrl.Length > 0 ? html.Replace(_cfg.CloudUrl.TrimEnd('/') + Pub + "logos/", _cfg.LocalUrl.TrimEnd('/') + Pub + "logos/") : html;

    /// <summary>true = الرد خلص هنا · false = مش مرفق (أو الميزة لسه مش جاهزة) ⇒ يكمّل زي الأول.</summary>
    public async Task<bool> TryAsync(HttpContext ctx, string path)
    {
        var req = ctx.Request; var res = ctx.Response; var get = req.Method is "GET" or "HEAD";
        bool Cloud(string b) => !_f.Allowed(b) && _st().Online && _cfg.CloudUrl.Length > 0;   // مخزن مش مسموح لمستخدم المزامنة: متصل ⇒ مسار السحابة القديم · أوفلاين ⇒ LimitMsg (في SendAsync بعد فحص الصلاحية)
        if (path.StartsWith(Link, StringComparison.Ordinal)) return await LinkAsync(ctx, path[Link.Length..]);
        if (!_f.Serving) return false;
        if (get && path.StartsWith(Pub, StringComparison.Ordinal))
        { var (pb, pp) = Split(path[Pub.Length..]); if (!_f.IsPublic(pb)) return false; if (!Clean(pp)) return await Err(res, 400, BadMsg); return await SendAsync(ctx, pb, pp, "", true, true); }
        if (get && path.StartsWith(Auth, StringComparison.Ordinal))
        {
            var (b, p) = Split(path[Auth.Length..]); if (b is not ("bk-att" or "gl-att") || Cloud(b)) return false;
            if (Token(req, out var cl).Length == 0) return await Err(res, 401, LoginMsg); if (!Clean(p)) return await Err(res, 400, BadMsg);
            var ok = await Policy(cl.GetRawText(), b, p, ctx.RequestAborted); if (ok != true) return await Err(res, ok == null ? 503 : 403, ok == null ? DbMsg : DenyMsg);
            return await SendAsync(ctx, b, p, "", false, false);
        }
        if (req.Method == "GET" && path is "/functions/v1/msgf/get" or "/functions/v1/msgf/bmr")
        {
            if (Cloud(path.EndsWith("bmr", StringComparison.Ordinal) ? "bm-rcpt" : "msg-att")) return false;
            var tok = Token(req, out _); if (tok.Length == 0) return await Err(res, 401, LoginMsg); if (!long.TryParse(req.Query["id"], out var id) || id <= 0) return await Err(res, 400, BadMsg);
            var bmr = path.EndsWith("bmr", StringComparison.Ordinal); var (st, j) = await RpcAsync(bmr ? "bm_rcpt_get_ok" : "msg_att_get_ok", new { p_id = id }, tok, ctx.RequestAborted);
            if (st == 0) return await Err(res, 503, DbMsg); var fp = S(j, "path"); if (st is < 200 or > 299 || fp.Length == 0) return await Err(res, S(j, "code") == "42501" || st == 403 ? 403 : 404, S(j, "code") is "42501" or "P0001" or "P0002" && S(j, "message").Length > 0 ? S(j, "message") : DenyMsg);
            if (!Clean(fp)) return await Err(res, 400, BadMsg); return await SendAsync(ctx, bmr ? "bm-rcpt" : "msg-att", fp, bmr ? "receipt.pdf" : S(j, "name").Length > 0 ? S(j, "name") : "file", false, false);
        }
        if (req.Method == "POST" && path == "/functions/v1/einv" && req.ContentLength is > 0 and < 4096 && !Cloud("einv-att")) return await EinvAsync(ctx);
        return false;
    }
    static (string b, string p) Split(string s) { var i = s.IndexOf('/'); return i <= 0 ? (s, "") : (s[..i], s[(i + 1)..]); }
    static string S(JsonElement e, string k) => e.ValueKind == JsonValueKind.Object && e.TryGetProperty(k, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString()! : "";
    async Task<(int st, JsonElement j)> RpcAsync(string fn, object args, string tok, CancellationToken ct)
    {
        try
        {
            using var m = new HttpRequestMessage(HttpMethod.Post, "http://127.0.0.1:" + _cfg.PostgrestPort + "/rpc/" + fn) { Content = new StringContent(JsonSerializer.Serialize(args), Encoding.UTF8, "application/json") };
            m.Headers.Authorization = new AuthenticationHeaderValue("Bearer", LocalJwt.Resign(_sec.GatewaySecret, tok)); using var r = await _local.SendAsync(m, ct); var t = await r.Content.ReadAsStringAsync(ct);
            try { using var d = JsonDocument.Parse(t); return ((int)r.StatusCode, d.RootElement.Clone()); } catch (JsonException) { return (r.IsSuccessStatusCode ? 502 : (int)r.StatusCode, default); }
        }
        catch (Exception e) when (e is HttpRequestException or IOException || e is OperationCanceledException && !ct.IsCancellationRequested) { return (0, default); }
    }
    // ── الإرسال ──
    async Task<bool> SendAsync(HttpContext ctx, string b, string p, string name, bool logo, bool inline)
    {
        var res = ctx.Response; if (!_f.Allowed(b)) return await Err(res, 503, LimitMsg, true);
        var (st, file) = _f.Find(b, p); var on = _st().Net == NetState.Ok;
        if (st != FileMirror.Found.File && on) { var f = await _f.FetchNowAsync(b, p, ctx.RequestAborted); if (f != null) (st, file) = (FileMirror.Found.File, f); }
        if (st != FileMirror.Found.File) return st == FileMirror.Found.Gone ? await Err(res, 404, GoneMsg) : await Err(res, on ? 502 : 503, on ? FailMsg : MissingMsg, !on);
        var ct = FileMirror.Sniff(file); if (logo && ct.Length == 0 && IsSvg(file)) ct = "image/svg+xml"; var ok = Safe.Contains(ct) || logo && ct.Length > 0; if (!ok) { ct = "application/octet-stream"; inline = false; }
        res.StatusCode = 200; res.ContentType = ct; res.ContentLength = new FileInfo(file).Length; res.Headers["X-Content-Type-Options"] = "nosniff"; res.Headers["Cache-Control"] = logo ? "private, max-age=300" : "private, no-store"; res.Headers["X-Mirror-File"] = "1";
        // sandbox ممكن يوقف عارض PDF المدمج في بعض النسخ ⇒ للـPDF المفتوح في تبويب بس بيتشال (النوع متأكد من البايتات + nosniff ⇒ عمره ما يتقرا HTML) — الرابط الموقّع على السحابة نفسه من غير CSP
        res.Headers["Content-Security-Policy"] = ct == "application/pdf" && inline ? "frame-ancestors 'self'" : "sandbox; default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'self'";
        res.Headers["Content-Disposition"] = (inline ? "inline" : "attachment") + (name.Length > 0 ? "; filename*=UTF-8''" + Uri.EscapeDataString(name.Length > 150 ? name[..150] : name) : "");
        if (ctx.Request.Method != "HEAD") await res.SendFileAsync(file, ctx.RequestAborted); return true;
    }
    static bool IsSvg(string f) { try { using var r = new StreamReader(f); var b = new char[400]; var n = r.Read(b, 0, 400); return Regex.IsMatch(new string(b, 0, n), @"^\s*(<\?xml[^>]*>\s*)?(<!--.*?-->\s*)*<svg[\s>]", RegexOptions.Singleline); } catch { return false; } }

    // ── مرفقات الفاتورة: الواجهة بتاخد رابط وتفتحه في تبويب (من غير رمز) ⇒ رابط محلي عشوائي 128 بت لمدة 10 دقايق، زي الرابط الموقّع على السحابة ──
    async Task<bool> EinvAsync(HttpContext ctx)
    {
        var req = ctx.Request; var res = ctx.Response; req.EnableBuffering(1 << 16); long id; try
        {
            using var d = await JsonDocument.ParseAsync(req.Body, default, ctx.RequestAborted); var r = d.RootElement; if (S(r, "action") != "att_url") return false;
            id = r.TryGetProperty("id", out var v) && (v.ValueKind == JsonValueKind.Number && v.TryGetInt64(out var n) || v.ValueKind == JsonValueKind.String && long.TryParse(v.GetString(), out n)) ? n : 0;
        }
        catch (JsonException) { return false; }
        finally { req.Body.Position = 0; }
        var tok = Token(req, out _); if (tok.Length == 0) return await Err(res, 401, LoginMsg); if (id <= 0) return await Err(res, 400, BadMsg);
        var (est, ej) = await RpcAsync("einv_ok", new { p_act = "view" }, tok, ctx.RequestAborted); if (est == 0) return await Err(res, 503, DbMsg); if (!True(ej)) return await Err(res, 403, DenyMsg);   // نفس بوابة الدالة على السحابة قبل فحص الصف
        var (st, j) = await RpcAsync("einv_att_ok", new { p = new { a = "get", id } }, tok, ctx.RequestAborted); if (st == 0) return await Err(res, 503, DbMsg);
        var p = S(j, "path"); if (st is < 200 or > 299 || !True(j) || !Clean(p)) return await Err(res, S(j, "err") == "nf" ? 404 : 403, S(j, "err") == "nf" ? GoneMsg : DenyMsg);
        if (!_f.Allowed("einv-att")) return await Err(res, 503, LimitMsg, true);
        var on = _st().Net == NetState.Ok; if (_f.Find("einv-att", p).st != FileMirror.Found.File && (!on || await _f.FetchNowAsync("einv-att", p, ctx.RequestAborted) == null)) return await Err(res, on ? 502 : 503, on ? FailMsg : MissingMsg, !on);
        foreach (var k in _links) if (k.Value.exp < DateTime.UtcNow) _links.TryRemove(k.Key, out _);
        var t = Convert.ToHexString(RandomNumberGenerator.GetBytes(16)).ToLowerInvariant(); _links[t] = ("einv-att", p, S(j, "name"), DateTime.UtcNow.AddMinutes(10));
        res.ContentType = "application/json; charset=utf-8"; res.Headers["Cache-Control"] = "no-store"; await res.WriteAsync(JsonSerializer.Serialize(new { ok = true, url = _cfg.LocalUrl.TrimEnd('/') + Link + t, exp = 600, mime = S(j, "mime"), name = S(j, "name") })); return true;
    }
    static bool True(JsonElement e) => e.ValueKind == JsonValueKind.Object && e.TryGetProperty("ok", out var v) && v.ValueKind == JsonValueKind.True;
    async Task<bool> LinkAsync(HttpContext ctx, string t)
    { if (ctx.Request.Method != "GET" || !_links.TryGetValue(t, out var l) || l.exp < DateTime.UtcNow) return await Err(ctx.Response, 404, "انتهت صلاحية رابط المرفق. افتحه من البرنامج مرة أخرى."); return await SendAsync(ctx, l.b, l.p, l.name, false, true); }
}
