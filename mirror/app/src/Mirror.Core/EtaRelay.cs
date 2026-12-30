// Smart Manager Local Mirror — (0.4.9 · ملف 942 · موافقة المالك 30/12) «موقع الضرائب من جهاز المكتب»: موقع المصلحة ما بيردّش على السيرفرات بره مصر ⇒ دالة einv بتحط طلب الـHTTP في eta_rel
//   والجهاز المنفّذ (ops_dev) بياخده eta_rel_take بتوكن mirror ⇒ يبعته زي ما هو ⇒ eta_rel_done بالرد. مفيش أي منطق ضرائب ولا بيانات دخول متخزنة هنا.
//   الأمان: https على *.eta.gov.eg بمنفذ 443 بس · من غير تتبّع تحويلات ولا كوكيز على الجهاز · السجل: الطريقة + المضيف + الحالة بس (من غير مسار ولا جسم ولا رؤوس).
//   الدورة: كل 5 ث وهو فاضي · أول ما ييجي طلب ⇒ انتظار جوه السحابة 3 ث لمدة 30 ث بعد آخر طلب (الرد السريع). {off} ⇒ 3 د · {standby} ⇒ 3 د · فشل الدخول ⇒ 12 د.
using System.Net;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace Mirror;

public sealed class EtaRelay : IDisposable
{
    public static readonly TimeSpan Poll = TimeSpan.FromSeconds(5), Hot = TimeSpan.FromSeconds(30), Off = TimeSpan.FromMinutes(3), AuthBackoff = TimeSpan.FromMinutes(12), NotReady = TimeSpan.FromSeconds(20), ReqTimeout = TimeSpan.FromSeconds(24);
    const int MaxBody = 20_000_000;
    static readonly Regex HostRe = new(@"^([a-z0-9-]+\.)+eta\.gov\.eg$", RegexOptions.CultureInvariant);
    static readonly HashSet<string> Back = new(StringComparer.OrdinalIgnoreCase) { "location", "content-type", "set-cookie", "content-disposition", "retry-after", "date" };
    static readonly HashSet<string> Drop = new(StringComparer.OrdinalIgnoreCase) { "host", "content-length", "connection", "transfer-encoding", "accept-encoding" };
    readonly MirrorConfig _cfg; readonly LocalSecrets _sec; readonly Func<GatewayState> _st; readonly Action<string> _log; readonly Action _save; readonly HttpMessageHandler? _handler;
    CloudApi? _api; MirrorAuth? _auth; HttpClient? _http; readonly CancellationTokenSource _cts = new(); Task? _loop;
    int _done, _failed, _polls, _ms; string _lastErr = "", _why = ""; DateTime _lastAt, _until, _hot;
    public EtaRelay(MirrorConfig cfg, LocalSecrets sec, Func<GatewayState> st, Action<string> log, Action? saveSecrets = null, HttpMessageHandler? handler = null) { _cfg = cfg; _sec = sec; _st = st; _log = log; _save = saveSecrets ?? (() => { }); _handler = handler; }
    public string Worker { get; init; } = "";
    /// <summary>(0.5.0) بوابة العمل المشتركة (WorkGate) + آخر طلب اتنفّذ — للتحديث التلقائي.</summary>
    public WorkGate? Work { get; init; } public DateTime LastJobUtc { get; private set; }

    public bool Ready(out string why)
    {
        if (!_cfg.EtaRelay || !_cfg.OpsOn) { why = "off"; return false; }
        var s = _st(); if (s.Net != NetState.Ok) { why = OnlineMonitor.Key(s.Net); return false; }
        if (!CloudSync.Configured(_cfg, _sec)) { why = "no-cloud-user"; return false; }
        if (DateTime.UtcNow < _until) { why = _why; return false; }
        why = ""; return true;
    }
    public object Status() => new { on = _cfg.EtaRelay, active = Ready(out var w), why = w, done = _done, failed = _failed, polls = _polls, lastMs = _ms, lastErr = _lastErr, lastAt = _lastAt == default ? "" : _lastAt.ToString("yyyy-MM-dd HH:mm:ss") };
    public void Start() { _loop ??= Task.Run(LoopAsync); }
    async Task LoopAsync()
    {
        while (!_cts.IsCancellationRequested)
        {
            var d = NotReady;
            if (Ready(out _) && (Work?.Enter() ?? true))
            {
                d = Poll;
                try { await TickAsync(_cts.Token); if (DateTime.UtcNow < _hot) d = TimeSpan.FromMilliseconds(50); }
                catch (OperationCanceledException) when (_cts.IsCancellationRequested) { break; }
                catch (Exception e) { Note(Short(e.Message)); }
                finally { Work?.Exit(); }
            }
            try { await Task.Delay(d, _cts.Token); } catch { break; }
        }
    }
    DateTime _noteAt; string _noteLast = "";
    void Note(string m) { _lastErr = m; if (m == _noteLast && DateTime.UtcNow - _noteAt < TimeSpan.FromMinutes(10)) return; _noteLast = m; _noteAt = DateTime.UtcNow; _log("موقع الضرائب من الجهاز: " + m); }
    static string Short(string s) => s.Length > 120 ? s[..120] : s;
    static bool AuthFail(Exception e) => e is CloudApiException c ? c.Status is 401 or 403 || c.Code == "42501" : e is InvalidOperationException && e.Message.Contains("دخول المزامنة");
    void Pause(string why, TimeSpan t) { _why = why; _until = DateTime.UtcNow + t; }

    public static bool UrlOk(string url) => Uri.TryCreate(url, UriKind.Absolute, out var u) && u.Scheme == "https" && u.Port == 443 && u.UserInfo == "" && HostRe.IsMatch(u.Host);

    /// <summary>جولة واحدة: take ⇒ تنفيذ الطلبات بالتوازي ⇒ done. بيرجّع عدد الطلبات.</summary>
    public async Task<int> TickAsync(CancellationToken ct = default)
    {
        if (_api == null)
        {
            _api = new CloudApi(_cfg, _handler); _auth = new MirrorAuth(_api, _sec, _save, _log);
            _http = _handler == null ? new HttpClient(new SocketsHttpHandler { AllowAutoRedirect = false, UseCookies = false, AutomaticDecompression = DecompressionMethods.All, PooledConnectionLifetime = TimeSpan.FromMinutes(5), ConnectTimeout = TimeSpan.FromSeconds(12) }) : new HttpClient(_handler, false);
            _http.Timeout = ReqTimeout; _http.MaxResponseContentBufferSize = MaxBody;
        }
        _polls++; JsonDocument doc; string tok;
        try { tok = await _auth!.TokenAsync(ct); doc = await _api.RpcAsync("eta_rel_take", new { p_worker = Worker, p_ver = MirrorConfig.Version, p_ms = DateTime.UtcNow < _hot ? 3000 : 0 }, tok, ct); }
        catch (Exception e) when (AuthFail(e)) { Pause("auth", AuthBackoff); _sec.CloudToken = ""; Note("الدخول مرفوض: " + Short(e.Message)); return 0; }
        using (doc)
        {
            var r = doc.RootElement; bool T(string k) => r.ValueKind == JsonValueKind.Object && r.TryGetProperty(k, out var v) && v.ValueKind == JsonValueKind.True;
            if (T("off")) { Pause("switch-off", Off); return 0; }
            if (T("standby")) { Pause("standby", Off); return 0; }
            if (r.ValueKind != JsonValueKind.Object || !r.TryGetProperty("jobs", out var js) || js.ValueKind != JsonValueKind.Array || js.GetArrayLength() == 0) return 0;
            _hot = DateTime.UtcNow + Hot; LastJobUtc = DateTime.UtcNow; var L = js.EnumerateArray().ToArray();
            await Task.WhenAll(L.Select(j => JobAsync(j, tok, ct))); LastJobUtc = DateTime.UtcNow; _hot = DateTime.UtcNow + Hot; return L.Length;
        }
    }
    async Task JobAsync(JsonElement j, string tok, CancellationToken ct)
    {
        var id = j.GetProperty("id").GetString()!; var q = j.GetProperty("req"); var url = q.GetProperty("u").GetString() ?? ""; var m = q.GetProperty("m").GetString() ?? "GET"; var t0 = Environment.TickCount64; object res; var line = m;
        try
        {
            if (!UrlOk(url)) throw new InvalidOperationException("host");
            line = m + " " + new Uri(url).Host;
            using var req = new HttpRequestMessage(new HttpMethod(m), url);
            var body = q.TryGetProperty("b", out var bj) && bj.ValueKind == JsonValueKind.String ? Convert.FromBase64String(bj.GetString()!) : null; if (body != null) req.Content = new ByteArrayContent(body);
            if (q.TryGetProperty("h", out var hj) && hj.ValueKind == JsonValueKind.Array)
                foreach (var kv in hj.EnumerateArray()) { var k = kv[0].GetString()!; var v = kv[1].GetString() ?? ""; if (Drop.Contains(k)) continue; if (!req.Headers.TryAddWithoutValidation(k, v)) req.Content?.Headers.TryAddWithoutValidation(k, v); }
            using var r = await _http!.SendAsync(req, HttpCompletionOption.ResponseContentRead, ct); var bytes = await r.Content.ReadAsByteArrayAsync(ct);
            var h = r.Headers.Concat(r.Content.Headers).Where(x => Back.Contains(x.Key)).SelectMany(x => x.Value.Select(v => new[] { x.Key.ToLowerInvariant(), v })).ToArray();
            res = new { st = (int)r.StatusCode, h, b = Convert.ToBase64String(bytes) }; line += " " + (int)r.StatusCode; Interlocked.Increment(ref _done);
        }
        catch (OperationCanceledException) when (ct.IsCancellationRequested) { throw; }
        catch (Exception e) { var err = e is TaskCanceledException ? "timeout" : e.InnerException is System.Net.Sockets.SocketException se ? se.SocketErrorCode.ToString() : e is InvalidOperationException ? "refused" : e.GetType().Name; res = new { st = 0, err }; line += " ✗ " + err; Interlocked.Increment(ref _failed); _lastErr = err; }
        _ms = (int)(Environment.TickCount64 - t0); _lastAt = DateTime.Now; _log("موقع الضرائب من الجهاز: " + line + " " + _ms + "ms");
        try { using var d = await _api!.RpcAsync("eta_rel_done", new { p_worker = Worker, p_id = id, p_res = res }, tok, ct); }
        catch (OperationCanceledException) when (ct.IsCancellationRequested) { throw; }
        catch (Exception e) { Note("done: " + Short(e.Message)); }
    }
    public void Dispose() { _cts.Cancel(); try { _loop?.Wait(1500); } catch { } _api?.Dispose(); _http?.Dispose(); }
}
