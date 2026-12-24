// Smart Manager Local Mirror — مصدر الفرق السحابي: PostgREST /rest/v1/rpc/mirror_* بدور `mirror`
//   الدخول: mirror_login(user, sha256) ⇒ JWT بدور mirror (8 ساعات زي app_login) — بيتخزن في secrets.dat وبيتجدد لوحده قبل ما ينتهي.
//   الصفحات: mirror_pull بمؤشر (op,t,k) — المغلق del ثم put · mirror_seed بمؤشر k · كل نداء ≤ 1000 صف (افتراضي 500) / ≈2 MB من ناحية السحابة؛ 57014 ⇒ الصفحة للنص.
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;

namespace Mirror;

public sealed class CloudApiException : Exception { public int Status { get; } public string Code { get; } public string Text { get; init; } = ""; public CloudApiException(int status, string code, string msg) : base(msg) { Status = status; Code = code; } }   // Text = رسالة الخادم كاملة لوحدها

/// <summary>نداءات RPC على PostgREST السحابي (أو محلي للاختبار) — apikey = anon، Authorization = JWT (anon أو mirror).</summary>
public sealed class CloudApi : IDisposable
{
    readonly HttpClient _http; readonly string _rest; readonly string _anon;
    public CloudApi(MirrorConfig cfg, HttpMessageHandler? handler = null)
        : this(string.IsNullOrWhiteSpace(cfg.CloudRestUrl) ? cfg.CloudUrl.TrimEnd('/') + "/rest/v1" : cfg.CloudRestUrl.TrimEnd('/'), cfg.CloudAnon, handler) { }
    public CloudApi(string restBase, string anon, HttpMessageHandler? handler = null)
    {
        _rest = restBase; _anon = anon;
        _http = handler == null ? new HttpClient(new HttpClientHandler { AutomaticDecompression = System.Net.DecompressionMethods.All }) : new HttpClient(handler, disposeHandler: true);
        _http.Timeout = TimeSpan.FromSeconds(90);
    }
    public string RestBase => _rest;
    public long BytesIn { get; private set; }                     // حجم الردود بعد فك الضغط (سقف التحديث كل دقيقة بيتحسب عليه — أكبر من الخروج الفعلي)

    public async Task<JsonDocument> RpcAsync(string fn, object args, string? bearer, CancellationToken ct = default)
    {
        using var req = new HttpRequestMessage(HttpMethod.Post, _rest + "/rpc/" + fn);
        req.Headers.TryAddWithoutValidation("apikey", _anon);
        req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", string.IsNullOrEmpty(bearer) ? _anon : bearer);
        req.Content = new StringContent(JsonSerializer.Serialize(args), Encoding.UTF8, "application/json");
        using var res = await _http.SendAsync(req, HttpCompletionOption.ResponseHeadersRead, ct);
        var body = await res.Content.ReadAsStringAsync(ct); BytesIn += body.Length;
        if (!res.IsSuccessStatusCode)
        {
            // رسالة PostgREST بدون أي بيانات: {code, message, hint}
            string msg = body.Length > 0 && body[0] == '{' ? (Safe(() => JsonDocument.Parse(body).RootElement.TryGetProperty("message", out var m) ? m.GetString() : null) ?? "") : "";
            string code = body.Length > 0 && body[0] == '{' ? (Safe(() => JsonDocument.Parse(body).RootElement.TryGetProperty("code", out var c) ? c.GetString() : null) ?? "") : "";
            throw new CloudApiException((int)res.StatusCode, code, $"{fn}: HTTP {(int)res.StatusCode}" + (code.Length > 0 ? " [" + code + "]" : "") + (msg.Length > 0 ? " — " + Trunc(msg, 160) : "")) { Text = Trunc(msg, 500) };
        }
        return JsonDocument.Parse(body.Length == 0 ? "null" : body);
    }
    static T? Safe<T>(Func<T?> f) { try { return f(); } catch { return default; } }
    static string Trunc(string s, int n) => s.Length <= n ? s : s[..n] + "…";
    public void Dispose() => _http.Dispose();
}

/// <summary>توكن mirror: من الكاش لو باقي ≥ 10 دقايق، وإلا mirror_login من جديد وحفظه.</summary>
public sealed class MirrorAuth
{
    readonly CloudApi _api; readonly LocalSecrets _sec; readonly Action _save; readonly Action<string> _log;
    public MirrorAuth(CloudApi api, LocalSecrets sec, Action save, Action<string> log) { _api = api; _sec = sec; _save = save; _log = log; }

    public static long? ExpiresAt(string jwt)
    {
        try
        {
            var parts = jwt.Split('.'); if (parts.Length != 3) return null;
            var p = parts[1].Replace('-', '+').Replace('_', '/'); p = p.PadRight(p.Length + (4 - p.Length % 4) % 4, '=');
            var e = JsonDocument.Parse(Convert.FromBase64String(p)).RootElement;
            return e.TryGetProperty("exp", out var x) && x.ValueKind == JsonValueKind.Number ? x.GetInt64() : null;
        }
        catch { return null; }
    }
    public static bool Fresh(string jwt, int minSec = 600) => ExpiresAt(jwt) is long x && x - DateTimeOffset.UtcNow.ToUnixTimeSeconds() > minSec;

    public async Task<string> TokenAsync(CancellationToken ct = default)
    {
        if (Fresh(_sec.CloudToken)) return _sec.CloudToken;
        if (!_sec.CloudReady) throw new InvalidOperationException("مفيش مستخدم مزامنة متضبّط — اكتب مستخدم/كلمة سر النسخة المحلية في الإعدادات");
        using var doc = await _api.RpcAsync("mirror_login", new { p_user = _sec.MirrorUser, p_hash = _sec.MirrorHash }, null, ct);
        var r = doc.RootElement;
        if (r.ValueKind != JsonValueKind.Object || !(r.TryGetProperty("success", out var ok) && ok.ValueKind == JsonValueKind.True))
        {
            var why = r.ValueKind == JsonValueKind.Object && r.TryGetProperty("off", out _) ? "مفتاح mirror_pull مقفول من السحابة"
                    : r.ValueKind == JsonValueKind.Object && r.TryGetProperty("noperm", out _) ? "المستخدم ما عندوش صلاحية mirror"
                    : r.ValueKind == JsonValueKind.Object && r.TryGetProperty("locked", out _) ? "الحساب متقفل مؤقتاً (محاولات كتير)"
                    : "اسم المستخدم أو كلمة السر غلط (أو الحساب موقوف)";
            throw new InvalidOperationException("دخول المزامنة فشل: " + why);
        }
        _sec.CloudToken = r.GetProperty("token").GetString() ?? "";
        _save(); _log("دخول المزامنة ✓ (" + _sec.MirrorUser + ")");
        return _sec.CloudToken;
    }
}

/// <summary>IDeltaSource فوق mirror_pull / mirror_seed / mirror_seed_tables — بيجمّع الصفحات في رد واحد بشكل bak.delta.</summary>
public sealed class CloudDeltaSource : IDeltaSource
{
    readonly CloudApi _api; readonly MirrorAuth _auth; readonly int _page; readonly Action<string> _log;
    public DateOnly? AsOf { get; private set; }
    public int Calls { get; private set; }
    public CloudDeltaSource(CloudApi api, MirrorAuth auth, Action<string> log, int page = 500) { _api = api; _auth = auth; _log = log; _page = Math.Clamp(page, 1, 1000); }
    int _cur; public int PageSize => _cur == 0 ? _page : _cur;
    /// <summary>نداء بصفحة: لو السحابة ردّت 57014 (statement_timeout 8s عند authenticator) نصغّر الصفحة للنص ونعيد (حد أدنى 25).</summary>
    async Task<JsonDocument> PagedAsync(string fn, Func<int, object> args, string tok, CancellationToken ct)
    {
        while (true)
        {
            try { return PageSize > 25 ? await RetryAsync(fn, args(PageSize), tok, ct, timeoutToo: false) : await RetryAsync(fn, args(PageSize), tok, ct); }
            catch (CloudApiException e) when (e.Code == "57014" && PageSize > 25) { _cur = Math.Max(25, PageSize / 2); _log($"{fn}: مهلة السحابة — الصفحة بقت {_cur}"); }
        }
    }

    /// <summary>(0.2.5) إعادة المحاولة على الأعطال المؤقتة: مهلة السحابة 57014 · 429 · 5xx · انقطاع الشبكة — 3 إعادات بانتظار متزايد. الأخطاء الحقيقية (42501، 22023…) بترجع على طول.</summary>
    public int RetryBaseMs { get; set; } = 3000;
    static bool Transient(Exception e, CancellationToken ct, bool timeoutToo) => e switch
    {
        CloudApiException c => c.Code == "57014" ? timeoutToo : c.Status == 429 || c.Status is 502 or 503 or 504 or 520 or 521 or 522 or 524,
        HttpRequestException or IOException => true,
        OperationCanceledException => !ct.IsCancellationRequested,   // مهلة HttpClient
        _ => false
    };
    async Task<JsonDocument> RetryAsync(string fn, object args, string tok, CancellationToken ct, bool timeoutToo = true)
    {
        for (int i = 0; ; i++)
        {
            try { var d = await _api.RpcAsync(fn, args, tok, ct); Calls++; return d; }
            catch (Exception e) when (i < 3 && Transient(e, ct, timeoutToo)) { var ms = RetryBaseMs * (1 << i); _log($"{fn}: السحابة مشغولة — محاولة تانية بعد {ms / 1000} ث"); await Task.Delay(ms, ct); }
        }
    }

    /// <summary>نداء مباشر بتوكن mirror (التحديث كل دقيقة) — من غير إعادة على 57014: الدورة الجاية بعد دقيقة.</summary>
    public async Task<JsonDocument> CallAsync(string fn, object args, CancellationToken ct) => await RetryAsync(fn, args, await _auth.TokenAsync(ct), ct, timeoutToo: false);

    public async Task<JsonDocument> DeltaAsync(DateOnly day, CancellationToken ct)
    {
        var tok = await _auth.TokenAsync(ct);
        // المؤشر (op, t, k): المغلق 'del' الأول ثم الجديد 'put' — بنجمّع end و put كل واحد في مصفوفته، والعميل بيطبّق end قبل put (DeltaSync)
        string op = "del", t = "", k = ""; var put = new StringBuilder("["); var end = new StringBuilder("["); int np = 0, ne = 0, pages = 0;
        while (true)
        {
            ct.ThrowIfCancellationRequested();
            var (o, tt, kk) = (op, t, k);
            using var doc = await PagedAsync("mirror_pull", sz => new { p_day = day.ToString("yyyy-MM-dd"), p_op = o, p_t = tt, p_k = kk, p_size = sz }, tok, ct);
            var r = doc.RootElement;
            if (r.ValueKind != JsonValueKind.Object) throw new InvalidOperationException("mirror_pull: رد غير متوقع");
            if (r.TryGetProperty("off", out _)) return JsonDocument.Parse("{\"off\":true}");
            if (r.TryGetProperty("pending", out _)) return JsonDocument.Parse("{\"pending\":true}");
            if (r.TryGetProperty("same", out _)) return JsonDocument.Parse("{\"put\":[],\"end\":[]}");
            if (r.TryGetProperty("end", out var e) && e.ValueKind == JsonValueKind.Array)
                foreach (var row in e.EnumerateArray()) { if (ne++ > 0) end.Append(','); end.Append(row.GetRawText()); }
            if (r.TryGetProperty("put", out var p) && p.ValueKind == JsonValueKind.Array)
                foreach (var row in p.EnumerateArray()) { if (np++ > 0) put.Append(','); put.Append(row.GetRawText()); }
            pages++;
            if (!r.TryGetProperty("next", out var nx) || nx.ValueKind != JsonValueKind.Object) break;
            op = nx.GetProperty("op").GetString() ?? "put"; t = nx.GetProperty("t").GetString() ?? ""; k = nx.GetProperty("k").GetString() ?? "";
            if (pages > 20000) throw new InvalidOperationException("mirror_pull: صفحات أكتر من اللازم");
        }
        if (pages > 1) _log($"مزامنة {day:yyyy-MM-dd}: {pages} صفحة من السحابة ({np} صف · {ne} حذف)");
        return JsonDocument.Parse("{\"day\":\"" + day.ToString("yyyy-MM-dd") + "\",\"put\":" + put.Append(']') + ",\"end\":" + end.Append(']') + "}");
    }

    public bool SeedMore { get; private set; }
    public async Task<JsonDocument> SeedPageAsync(string table, string afterKey, int limit, CancellationToken ct)
    {
        var tok = await _auth.TokenAsync(ct);
        using var doc = await PagedAsync("mirror_seed", sz => new { p_tbl = table, p_after = afterKey, p_size = Math.Min(Math.Clamp(limit, 1, 1000), sz) }, tok, ct);
        var r = doc.RootElement;
        if (r.ValueKind == JsonValueKind.Object && r.TryGetProperty("off", out _)) throw new InvalidOperationException("مفتاح mirror_pull مقفول من السحابة");
        // (0.2.5) next = فيه صفوف بعد الصفحة. سحابة ما بتبعتش next ⇒ الصفحة المليانة بالحجم اللي اتطلب فعلاً (بعد التصغير) معناها فيه تاني
        var got = r.ValueKind == JsonValueKind.Object && r.TryGetProperty("rows", out var rs) && rs.ValueKind == JsonValueKind.Array ? rs.GetArrayLength() : 0;
        SeedMore = got > 0 && (r.TryGetProperty("next", out var nx) ? nx.ValueKind == JsonValueKind.String : got >= Math.Min(Math.Clamp(limit, 1, 1000), PageSize));
        return JsonDocument.Parse(got > 0 ? r.GetProperty("rows").GetRawText() : "[]");
    }

    /// <summary>عدد صفوف كل جدول في آخر نسخة ليلية على السحابة (من آخر SeedTablesAsync).</summary>
    public Dictionary<string, long> Counts { get; } = new(StringComparer.Ordinal);
    public async Task<string[]> SeedTablesAsync(CancellationToken ct)
    {
        var tok = await _auth.TokenAsync(ct);
        using var doc = await RetryAsync("mirror_seed_tables", new { }, tok, ct);
        var r = doc.RootElement;
        if (r.ValueKind != JsonValueKind.Object) return Array.Empty<string>();
        if (r.TryGetProperty("off", out _)) throw new InvalidOperationException("مفتاح mirror_pull مقفول من السحابة");
        if (r.TryGetProperty("error", out var er)) throw new InvalidOperationException("mirror_seed_tables: " + er.GetString());
        if (r.TryGetProperty("as_of", out var a) && a.ValueKind == JsonValueKind.String && DateOnly.TryParse(a.GetString(), out var d)) AsOf = d;
        Counts.Clear();
        if (r.TryGetProperty("tables", out var tn) && tn.ValueKind == JsonValueKind.Array) foreach (var x in tn.EnumerateArray()) if (x.TryGetProperty("n", out var nn) && nn.ValueKind == JsonValueKind.Number) Counts[x.GetProperty("t").GetString() ?? ""] = nn.GetInt64();
        return r.TryGetProperty("tables", out var ts) && ts.ValueKind == JsonValueKind.Array
            ? ts.EnumerateArray().Select(x => x.GetProperty("t").GetString() ?? "").Where(x => x.Length > 0).OrderBy(x => x, StringComparer.Ordinal).ToArray() : Array.Empty<string>();
    }
    /// <summary>mirror_hot: بصمات data_versions — null = نفس اللي عندنا ({same}).</summary>
    public async Task<(Dictionary<string, string> ver, string[] changed)?> HotAsync(Dictionary<string, string> known, CancellationToken ct)
    {
        var tok = await _auth.TokenAsync(ct);
        using var doc = await _api.RpcAsync("mirror_hot", new { p_known = known }, tok, ct); Calls++;
        var r = doc.RootElement;
        if (r.ValueKind != JsonValueKind.Object) return null;
        if (r.TryGetProperty("off", out _)) throw new InvalidOperationException("مفتاح mirror_pull مقفول من السحابة");
        if (r.TryGetProperty("same", out _)) return null;
        var ver = new Dictionary<string, string>(StringComparer.Ordinal);
        if (r.TryGetProperty("ver", out var v) && v.ValueKind == JsonValueKind.Object) foreach (var kv in v.EnumerateObject()) ver[kv.Name] = kv.Value.GetString() ?? "";
        var ch = r.TryGetProperty("changed", out var c) && c.ValueKind == JsonValueKind.Array ? c.EnumerateArray().Select(x => x.GetString() ?? "").ToArray() : Array.Empty<string>();
        return (ver, ch);
    }

    /// <summary>mirror_schema: كل عناصر نوع واحد (صفحات بمؤشر الاسم).</summary>
    public async Task<List<(string n, string d)>> SchemaAsync(string kind, CancellationToken ct, int page = 200)
    {
        var tok = await _auth.TokenAsync(ct); var items = new List<(string, string)>(); var after = "";
        while (true)
        {
            using var doc = await PagedAsync("mirror_schema", sz => new { p_kind = kind, p_after = after, p_size = Math.Min(page, sz) }, tok, ct);
            var r = doc.RootElement;
            if (r.ValueKind != JsonValueKind.Object) break;
            if (r.TryGetProperty("off", out _)) throw new InvalidOperationException("مفتاح mirror_pull مقفول من السحابة");
            if (r.TryGetProperty("items", out var its) && its.ValueKind == JsonValueKind.Array)
                foreach (var it in its.EnumerateArray()) items.Add((it.GetProperty("n").GetString() ?? "", it.GetProperty("d").GetString() ?? ""));
            if (!r.TryGetProperty("next", out var nx) || nx.ValueKind != JsonValueKind.String) break;
            after = nx.GetString() ?? "";
            if (items.Count > 100000) break;
        }
        return items;
    }
}
