// Smart Manager Local Mirror — (0.3.8) «خدمة التحويل للسحابة»: الجهاز ده بيحوّل مستندات **السحابة** (دالة gas ⇒ render_jobs، ملف 853) بمحرك التحويل المحلي نفسه (RenderEngine.cs)
//   بدل Apps Script ?conv=1 — من غير أي خدمة أو ارتباط خارجي (قرار المالك 25/12: الجهاز هو العامل الوحيد). بيشتغل بس لما: المدير فاتح الإعداد cloudRender (افتراضي مقفول) + net = ok
//   + مستخدم المزامنة متضبّط (نفس توكن mirror بتاع المزامنة) + محرك التحويل متاح (ويندوز + WebView2 + localRender). الدورة: render_take(p_worker, 1) كل 5 ث ثابتة (النبضة بتتكتب في
//   diag_kv من الدالة نفسها ≤ مرة كل 45 ث، ودالة gas بتعتبر الجهاز «حي» لو نبض خلال 45 ث). {off:true} (المفتاح render_q مقفول) ⇒ تراجع 3 دقايق · فشل الدخول (401/locked/42501) ⇒ why=auth
//   وتراجع 12 دقيقة (مش mirror_login كل 5 ث) · المحرك مشغول بتحويل تفاعلي ⇒ ما ياخدش وظيفة.
//   الوظيفة: HTML ⇒ RenderJob (نفس عرض/مقياس السحابة من opts) ⇒ LocalRender.RenderAsync بمهلة ≤ 45 ث ⇒ PUT الملف لرابط الرفع الموقّع opts.up — لازم يكون على نفس مضيف السحابة وبالمسار
//   /storage/v1/object/upload/sign/render-tmp/render/<id>.<ext> (من غير أي مفتاح للمخزن هنا) ⇒ render_done(…, p_worker). الوظيفة كلها (take ⇒ done) محدودة بـ 150 ث < مهلة الركود 180 ث.
//   رد render_done بيتقرا: not_owner/stale (الوظيفة اتسحبت بعد الركود) ⇒ عدّاد rejected منفصل. أي تعذّر ⇒ render_done(ok=false, سبب قصير).
//   سطر في mirror.log لكل وظيفة (رقم مختصر + النوع + الزمن — من غير HTML ولا اسم الملف) · عدّادات في /_mirror/status.render.cloud. الإيقاف: الإعداد نفسه (الإعدادات ← نسخة الجهاز) أو p2.render_q.
using System.Net.Http.Headers;
using System.Text.Json;

namespace Mirror;

public sealed class RenderWorker : IDisposable
{
    public static readonly TimeSpan Poll = TimeSpan.FromSeconds(5), OffBackoff = TimeSpan.FromMinutes(3), AuthBackoff = TimeSpan.FromMinutes(12), NotReady = TimeSpan.FromSeconds(20), RenderTimeout = TimeSpan.FromSeconds(45), JobBudget = TimeSpan.FromSeconds(150);
    public const string Bucket = "render-tmp";
    readonly MirrorConfig _cfg; readonly LocalSecrets _sec; readonly LocalRender _render; readonly Func<GatewayState> _st; readonly Action<string> _log; readonly Action _save;
    readonly HttpMessageHandler? _handler; CloudApi? _api; MirrorAuth? _auth; HttpClient? _up; readonly CancellationTokenSource _cts = new(); Task? _loop;
    int _taken, _done, _failed, _rejected, _ms, _polls; string _lastErr = "", _why = "off"; DateTime _lastAt, _lastPoll; DateTime _until;   // _until: تراجع (off/auth) لحد الوقت ده
    public RenderWorker(MirrorConfig cfg, LocalSecrets sec, LocalRender render, Func<GatewayState> st, Action<string> log, Action? saveSecrets = null, HttpMessageHandler? handler = null)
    { _cfg = cfg; _sec = sec; _render = render; _st = st; _log = log; _save = saveSecrets ?? (() => { }); _handler = handler; }

    /// <summary>اسم العامل في diag_kv.render_workers: pc:<اسم الجهاز> (حروف وأرقام بس، ≤ 40) — البادئة pc: هي اللي دالة gas بتعتبرها جهاز حي.</summary>
    public static string Name(string machine) { var s = new string(machine.Where(c => char.IsAsciiLetterOrDigit(c) || c is '_' or '-' or '.').ToArray()); return "pc:" + (s.Length == 0 ? "win" : s.Length > 36 ? s[..36] : s); }
    public string Worker { get; init; } = Name(Environment.MachineName);
    /// <summary>(0.5.0) بوابة العمل المشتركة + فيه وظيفة تحويل/رفع شغالة دلوقتي — للتحديث التلقائي.</summary>
    public WorkGate? Work { get; init; } volatile bool _job; public bool Working => _job;
    /// <summary>الشروط كلها (الإعداد + محرك + متصل + مستخدم مزامنة + مش في تراجع). why = أول شرط ناقص.</summary>
    public bool Ready(out string why)
    {
        if (!_cfg.CloudRender) { why = "off"; return false; }
        if (!_render.Available) { why = "no-engine"; return false; }
        var s = _st(); if (s.Net != NetState.Ok) { why = OnlineMonitor.Key(s.Net); return false; }
        if (!CloudSync.Configured(_cfg, _sec)) { why = "no-cloud-user"; return false; }
        if (DateTime.UtcNow < _until) { why = _why; return false; }
        why = ""; return true;
    }
    public int Polls => _polls;
    public object Status() => new { on = _cfg.CloudRender, active = Ready(out var w), why = w, worker = Worker, taken = _taken, done = _done, failed = _failed, rejected = _rejected, polls = _polls, lastMs = _ms, lastErr = _lastErr, lastAt = _lastAt == default ? "" : _lastAt.ToString("yyyy-MM-dd HH:mm:ss"), lastPoll = _lastPoll == default ? "" : _lastPoll.ToString("HH:mm:ss"), until = _until == default || _until < DateTime.UtcNow ? "" : _until.ToLocalTime().ToString("HH:mm:ss") };

    public void Start() { _loop ??= Task.Run(LoopAsync); }
    async Task LoopAsync()
    {
        while (!_cts.IsCancellationRequested)
        {
            var ok = Ready(out _) && (Work?.Enter() ?? true); TimeSpan d = ok ? Poll : NotReady;
            if (ok)
            {
                try { var r = await TickAsync(_cts.Token); if (r == TickResult.Off) d = OffBackoff; else if (r == TickResult.Auth) d = AuthBackoff; }
                catch (OperationCanceledException) { break; }
                catch (Exception e) { Note("render_take: " + Short(e.Message)); }
                finally { Work?.Exit(); }
            }
            try { await Task.Delay(d, _cts.Token); } catch { break; }
        }
    }
    DateTime _noteAt; string _noteLast = "";
    void Note(string m) { if (m == _noteLast && DateTime.UtcNow - _noteAt < TimeSpan.FromMinutes(10)) return; _noteLast = m; _noteAt = DateTime.UtcNow; _log("خدمة التحويل للسحابة: " + m); }
    static bool AuthFail(Exception e) => e is CloudApiException c ? c.Status is 401 or 403 || c.Code == "42501" : e is InvalidOperationException && e.Message.Contains("دخول المزامنة");

    (CloudApi api, MirrorAuth auth, HttpClient up) Clients()
    {
        if (_api == null) { _api = new CloudApi(_cfg, _handler); _auth = new MirrorAuth(_api, _sec, _save, _log); _up = _handler == null ? new HttpClient() : new HttpClient(_handler, disposeHandler: false); _up.Timeout = TimeSpan.FromSeconds(60); }
        return (_api, _auth!, _up!);
    }
    /// <summary>رابط الرفع لازم يكون على مضيف السحابة نفسه وبمسار المخزن render-tmp للوظيفة دي بالظبط — وإلا ما نرفعش (مفيش بايت يروح لأي مكان تاني).</summary>
    public static bool UploadOk(string url, string cloudUrl, string id, string kind)
    {
        if (!Uri.TryCreate(url, UriKind.Absolute, out var u) || !Uri.TryCreate(cloudUrl, UriKind.Absolute, out var c)) return false;
        return u.Scheme == "https" && string.Equals(u.Host, c.Host, StringComparison.OrdinalIgnoreCase) && u.AbsolutePath == "/storage/v1/object/upload/sign/" + Bucket + "/render/" + id + "." + (kind == "png" ? "png" : "pdf");
    }
    public enum TickResult { Empty, Jobs, Off, Auth, Busy }
    /// <summary>جولة واحدة: render_take ⇒ تحويل ⇒ رفع ⇒ render_done. ما بتفحصش الشروط — اللي بينادي بيفحص.</summary>
    public async Task<TickResult> TickAsync(CancellationToken ct = default)
    {
        if (_render.Busy) return TickResult.Busy;   // تحويل تفاعلي شغّال ⇒ الجولة الجاية
        var (api, auth, up) = Clients(); _lastPoll = DateTime.Now; _polls++;
        string tok;
        try { tok = await auth.TokenAsync(ct); }
        catch (Exception e) when (AuthFail(e)) { _why = "auth"; _until = DateTime.UtcNow + AuthBackoff; _lastErr = Short(e.Message); Note("الدخول فشل ⇒ توقف " + (int)AuthBackoff.TotalMinutes + " دقيقة: " + Short(e.Message)); return TickResult.Auth; }
        JsonDocument doc;
        try { doc = await api.RpcAsync("render_take", new { p_worker = Worker, p_n = 1 }, tok, ct); }
        catch (CloudApiException e) when (AuthFail(e)) { _why = "auth"; _until = DateTime.UtcNow + AuthBackoff; _lastErr = Short(e.Message); _sec.CloudToken = ""; Note("render_take مرفوض ⇒ توقف " + (int)AuthBackoff.TotalMinutes + " دقيقة: " + Short(e.Message)); return TickResult.Auth; }
        using (doc)
        {
            var root = doc.RootElement;
            if (root.ValueKind == JsonValueKind.Object && root.TryGetProperty("off", out var off) && off.ValueKind == JsonValueKind.True) { _why = "switch-off"; _until = DateTime.UtcNow + OffBackoff; Note("مفتاح render_q مقفول من السحابة ⇒ توقف " + (int)OffBackoff.TotalMinutes + " دقايق"); return TickResult.Off; }
            if (root.ValueKind != JsonValueKind.Array || root.GetArrayLength() == 0) return TickResult.Empty;
            _job = true; try { foreach (var j in root.EnumerateArray()) await JobAsync(api, up, tok, j, ct); } finally { _job = false; }
            return TickResult.Jobs;
        }
    }
    async Task JobAsync(CloudApi api, HttpClient up, string tok, JsonElement j, CancellationToken ct)
    {
        var id = j.TryGetProperty("id", out var idj) && idj.ValueKind == JsonValueKind.String ? idj.GetString()! : ""; if (id.Length != 36) return;
        var t0 = Environment.TickCount64; Interlocked.Increment(ref _taken);
        var kind = j.TryGetProperty("kind", out var kj) && kj.GetString() == "png" ? "png" : "pdf"; var html = j.TryGetProperty("html", out var hj) && hj.ValueKind == JsonValueKind.String ? hj.GetString()! : "";
        var o = j.TryGetProperty("opts", out var oj) && oj.ValueKind == JsonValueKind.Object ? oj : default;
        int w = 900; double sc = 3; bool land = LocalRender.Landscape(html); string upUrl = "";
        if (o.ValueKind == JsonValueKind.Object)
        {
            if (o.TryGetProperty("w", out var wj) && wj.ValueKind == JsonValueKind.Number) w = (int)wj.GetDouble();
            if (o.TryGetProperty("sc", out var sj) && sj.ValueKind == JsonValueKind.Number) sc = sj.GetDouble();
            if (o.TryGetProperty("land", out var lj) && lj.ValueKind == JsonValueKind.True) land = true;
            if (o.TryGetProperty("up", out var uj) && uj.ValueKind == JsonValueKind.String) upUrl = uj.GetString()!;
        }
        w = Math.Clamp(w, 600, 4000); sc = Math.Clamp(sc, 1, 4); if (w * sc > 4000) sc = Math.Round(4000.0 / w, 2);
        string err = ""; byte[]? bytes = null; var path = "render/" + id + (kind == "png" ? ".png" : ".pdf");
        using var budget = CancellationTokenSource.CreateLinkedTokenSource(ct); budget.CancelAfter(JobBudget);
        if (html.Length < 20) err = "empty html";
        else if (!UploadOk(upUrl, _cfg.CloudUrl, id, kind)) err = "bad upload url";
        else
        {
            var r = await _render.RenderAsync(new RenderJob(kind, html, "cloud-" + id[..8], land, w, sc), RenderTimeout, budget.Token);
            if (!r.Ok) err = r.Err; else bytes = r.Bytes;
        }
        if (bytes != null)
        {
            try
            {
                using var put = new HttpRequestMessage(HttpMethod.Put, upUrl) { Content = new ByteArrayContent(bytes) };
                put.Content.Headers.ContentType = new MediaTypeHeaderValue(kind == "png" ? "image/png" : "application/pdf"); put.Headers.TryAddWithoutValidation("x-upsert", "true");
                using var res = await up.SendAsync(put, budget.Token);
                if (!res.IsSuccessStatusCode) { err = "upload " + (int)res.StatusCode; bytes = null; }
            }
            catch (OperationCanceledException) when (ct.IsCancellationRequested) { throw; }
            catch (OperationCanceledException) { err = "upload timeout"; bytes = null; }
            catch (Exception e) { err = "upload " + e.GetType().Name; bytes = null; }
        }
        var ms = (int)(Environment.TickCount64 - t0); _ms = ms; _lastAt = DateTime.Now;
        if (ms > JobBudget.TotalMilliseconds && bytes != null) { err = "slow " + ms / 1000 + "s"; bytes = null; }   // عدّى الميزانية ⇒ الطابور غالباً سحبها ⇒ ما نعلنش نجاح
        try
        {
            using var d = await api.RpcAsync("render_done", new { p_id = id, p_ok = bytes != null, p_path = bytes != null ? path : null, p_err = bytes != null ? null : Short(err), p_ms = ms, p_bytes = bytes?.Length ?? 0, p_worker = Worker }, tok, ct);
            var dr = d.RootElement; var okd = dr.ValueKind == JsonValueKind.Object && dr.TryGetProperty("ok", out var okj) && okj.ValueKind == JsonValueKind.True; var why = !okd && dr.ValueKind == JsonValueKind.Object && dr.TryGetProperty("why", out var wj2) ? wj2.GetString() ?? "" : "";
            if (!okd) { Interlocked.Increment(ref _rejected); _lastErr = "done: " + why; _log("تحويل للسحابة: " + kind + " ⚠ الطابور رفض النتيجة (" + why + ") (" + id[..8] + " · " + ms + "ms)"); }
            else if (bytes != null) { Interlocked.Increment(ref _done); _log("تحويل للسحابة: " + kind + " ✓ " + ms + "ms (" + id[..8] + " · " + bytes.Length / 1024 + "KB)"); }
            else { Interlocked.Increment(ref _failed); _lastErr = err; _log("تحويل للسحابة: " + kind + " ✗ " + err + " (" + id[..8] + " · " + ms + "ms)"); }
        }
        catch (OperationCanceledException) { throw; }
        catch (Exception e) { Interlocked.Increment(ref _failed); _lastErr = "render_done: " + Short(e.Message); _log("تحويل للسحابة: render_done تعذّر (" + id[..8] + ") " + Short(e.Message)); }
    }
    static string Short(string s) { s = (s ?? "").Replace('\n', ' '); return s.Length > 160 ? s[..160] : s; }
    public void Dispose() { _cts.Cancel(); try { _api?.Dispose(); } catch { } try { _up?.Dispose(); } catch { } }
}
