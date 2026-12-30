// Smart Manager Local Mirror — البوابة المحلية على 127.0.0.1:<Port> (Kestrel جوه نفس العملية — من غير URL ACL ولا صلاحيات مدير)
//   GET  /                         ⇒ index_web.html محقون فيه window.__SUPA_PUB={url:'http://127.0.0.1:<Port>', anon:'<JWT anon محلي>'} + __AS_EXEC__=''
//                                    (نفس حقنة دالة Edge «app» حرفياً: قبل أول <title>) وروابط الـCDN العشرة متبدّلة بنسخ محلية /vendor/…
//   GET  /vendor/{jsdelivr|cdnjs}/… ⇒ الملفات من mirror/vendor/files (fetch.mjs) · /vendor/fonts/css2?family=X ⇒ خطوط جوجل المحلية
//   *    /rest/v1/…                ⇒ PostgREST المحلي (127.0.0.1:<PostgrestPort>) — بس برمز مستخدم موقّع محلياً وساري (أو واحدة من PreLogin) والبوابة بتوقّعه بسرها
//   *    /functions/v1/… /storage/v1/… ⇒ متصل: تمرير للسحابة (المفتاح العام المحلي يتبدّل بمفتاح السحابة) · أوفلاين: 503 {offline:true}
//   GET  /_mirror/status           ⇒ حالة الخدمات (من غير أسرار) + حالة الاتصال net: ok / cloud_down / no_internet / unset (Online.cs) ونصها وسببها + (0.4.1) update {ver, newer, checked, updated}
//   GET  /_mirror/offw/list · POST /_mirror/offw/{cancel,reapply} ⇒ الأوراق المستنية الرفع (رمز مستخدم) — بس لو offlineWrites مفتوح
//   GET  /_mirror/admin/state · POST /_mirror/admin/{sync,backup,check,restart,shortcuts,autostart,settings,restore,restore/apply} ⇒ (0.3.6) إدارة نسخة الجهاز من جوه البرنامج — للمدير بس (Admin.cs)
//   (0.4.3) المرفقات (FilesHttp.cs): GET /storage/v1/object/{authenticated/bk-att|authenticated/gl-att|public/logos}/… · GET /functions/v1/msgf/{get,bmr} · einv att_url ⇒ من الجهاز بعد فحص نفس صلاحية السحابة محلياً · /_mirror/file/<رمز 10 دقايق>
//   (0.3.8) «خدمة التحويل للسحابة» (RenderWorker.cs): الجهاز بياخد وظايف render_jobs من السحابة (ملف 853) ويحوّلها بالمحرك المحلي ويرفع الملف — لما المدير يفتح cloudRender ونحن متصلين · العدّادات في /_mirror/status.render.cloud
//   (0.3.7) التحويل المحلي (Render.cs): POST /functions/v1/gas {fn: htmlToPdfText|glStmtPdf|…} بيتجاوب عليه من الجهاز بنفس شكل السحابة · POST /_mirror/render {as:pdf|png, html, name} ⇒ {ok, b64, ct, name} · GET /_mirror/render/doc/<id> المستند للـWebView2 المخفي (لمرة واحدة) — المضيف مش موجود ⇒ 503 «غير متاح خارج ويندوز»
//   (0.3.6) وضع الطوارئ (Emergency.cs): /_mirror/emergency/* للمدير · /functions/v1/{gas,tg,eu} بتتخدم من الجهاز **بس** لما net = cloud_down والوضع مفتوح، وإلا 503 برسالة الحالة (فصحى: «يلزم الاتصال بالإنترنت» ≠ «السحابة لا تستجيب»)
// كل حاجة على 127.0.0.1 بس + Refuse() قبل أي تنفيذ: Host بمنفذ البوابة (ضد DNS rebinding) · Origin غريب أو طلب جاي من موقع تاني ⇒ 403. مفيش CORS لأي موقع.
using System.Net;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace Mirror;

public sealed class GatewayState
{
    public bool Online { get; set; }            // السحابة متاحة (Online.cs)
    public NetState Net { get; set; }           // الحالة بالتفصيل: ok / cloud_down / no_internet / unset (Online.cs)
    public string NetWhy { get; set; } = "";    // سبب قصير (app 503 · rest مهلة)
    public bool PgUp { get; set; }
    public bool PostgrestUp { get; set; }
    public string LastSync { get; set; } = "";  // آخر يوم فرق اتطبّق
    public string LastBackup { get; set; } = "";
    public string Note { get; set; } = "";
    public string UpdateNote { get; set; } = "";     // آخر تحديث تلقائي (واجهة/SQL) — ملاحظة قصيرة للبطاقة
    public bool RightsKnown { get; set; } = true;    // صلاحيات الدوال وصلت من السحابة؟ لأ ⇒ الشاشات مقفولة بعد الدخول (الافتراضي المنع)
    public int SqlFailed { get; set; }               // ملفات ترحيل فاشلة في mirror.applied (تظهر في البطاقة)
    public string UpdateNewer { get; set; } = "";    // (0.4.1) نسخة ويندوز أحدث متاحة (فاضي = لأ) — UpdateWatch
    public string UpdateChecked { get; set; } = "";  // وقت آخر فحص ناجح
    public string UpdatedTo { get; set; } = "";      // أول تشغيل بعد التحديث: الرقم الجديد (إشعار مرة واحدة في الصفحة)
    /// <summary>(0.4.1) كائن update في /_mirror/status وstate الإدارة.</summary>
    public object Update() => new { ver = MirrorConfig.Version, newer = UpdateNewer.Length > 0 ? UpdateNewer : null, @checked = UpdateChecked, updated = UpdatedTo.Length > 0 ? UpdatedTo : null };
}

public sealed class Gateway : IAsyncDisposable
{
    readonly MirrorConfig _cfg; readonly Func<GatewayState> _st; readonly LocalSecrets _sec; readonly string _anon; readonly Action<string> _log;
    WebApplication? _app; readonly HttpClient _local, _cloud;
    string _html = "", _htmlVer = ""; byte[] _htmlB = Array.Empty<byte>(); DateTime _htmlMtime; readonly object _hlk = new();
    static readonly HashSet<string> HopHeaders = new(StringComparer.OrdinalIgnoreCase) { "Host", "Connection", "Keep-Alive", "Transfer-Encoding", "TE", "Trailer", "Upgrade", "Proxy-Authorization", "Proxy-Authenticate", "Content-Length", "Accept-Encoding" };
    static readonly HashSet<string> DropResp = new(StringComparer.OrdinalIgnoreCase) { "Transfer-Encoding", "Connection", "Keep-Alive", "Content-Encoding", "Content-Length", "Server", "Alt-Svc" };

    /// <summary>المفتاح العام المحلي للصفحة (الواجهة محتاجة قيمة) — لوحده ما بيفتحش غير دوال PreLogin.</summary>
    public static string AnonKey(LocalSecrets sec) => LocalJwt.Sign(sec.JwtSecret, "anon", TimeSpan.FromDays(3650));
    readonly Offw? _offw; readonly AdminApi _admin; readonly Emergency? _em; readonly LocalRender _render; readonly RenderWorker _rw; readonly OpsWorker _ops; readonly EtaRelay _eta; readonly FileMirror _files; readonly FilesHttp _fh;
    public Gateway(MirrorConfig cfg, LocalSecrets sec, Func<GatewayState> state, Action<string> log, Offw? offw = null, IMirrorHost? host = null, Func<string, Task<bool?>>? dbAdmin = null, Emergency? em = null, HttpMessageHandler? renderHandler = null, ISecretProtector? opsProtector = null, IJobRunner? opsRunner = null, OpsRuntime? opsRuntime = null, HttpMessageHandler? filesHandler = null)
    {
        _offw = offw; _em = em; _render = new LocalRender(cfg, host, log);
        _rw = new RenderWorker(cfg, sec, _render, state, log, host != null ? host.SaveSecrets : null, renderHandler) { Work = _work };   // (0.3.8) خدمة التحويل للسحابة — بتبدأ في StartAsync وبتشتغل بس لما الإعداد مفتوح
        var opsPath = Path.Combine(cfg.BaseDir, "ops_secrets.dat"); var opsProt = opsProtector ?? new PlainFileProtector(); var ops = OpsSecrets.LoadOrCreate(opsPath, opsProt, log); var rt = opsRuntime ?? new OpsRuntime(cfg, log, renderHandler);
        _ops = new OpsWorker(cfg, sec, ops, rt, state, log, host != null ? host.SaveSecrets : null, opsRunner, renderHandler, () => em is { Enabled: true } && state().Net == NetState.CloudDown) { Work = _work };   // (0.3.9) عامل العمليات — مقفول افتراضياً؛ بيقف وقت الطوارئ
        _eta = new EtaRelay(cfg, sec, state, log, host != null ? host.SaveSecrets : null, renderHandler) { Worker = _ops.Worker, Work = _work };   // (0.4.9) موقع الضرائب من الجهاز المنفّذ
        _admin = new AdminApi(cfg, sec, state, log, host, dbAdmin, () => _render.Status(_rw.Status()), _ops, () => ops.Save(opsPath, opsProt), () => _files);
        _cfg = cfg; _sec = sec; _anon = AnonKey(sec); _st = state; _log = log;
        _local = new HttpClient(new SocketsHttpHandler { AllowAutoRedirect = false, UseProxy = false, AutomaticDecompression = DecompressionMethods.None }) { Timeout = TimeSpan.FromSeconds(120) };
        _files = new FileMirror(cfg, sec, state, log, host != null ? host.SaveSecrets : null, filesHandler); _fh = new FilesHttp(cfg, sec, _files, _local, state, log);   // (0.4.3) المرفقات على الجهاز — Files.cs / FilesHttp.cs
        _cloud = new HttpClient(new SocketsHttpHandler { AllowAutoRedirect = false, AutomaticDecompression = DecompressionMethods.All }) { Timeout = TimeSpan.FromSeconds(120) };
    }
    public int Port => _cfg.Port;
    /// <summary>(0.3.7) محرك التحويل المحلي — للاختبار وللحالة.</summary>
    public LocalRender Render => _render;
    /// <summary>(0.3.8) عامل «خدمة التحويل للسحابة» — للاختبار وللحالة.</summary>
    public RenderWorker CloudRender => _rw;
    /// <summary>(0.3.9) «عامل العمليات» — للاختبار وللحالة.</summary>
    public OpsWorker Ops => _ops;
    public EtaRelay Eta => _eta;
    // ── (0.5.0) التحديث التلقائي: الجهاز فاضي؟ (UpdateGate في AppUpdate.cs) ──
    readonly WorkGate _work = new(); long _userAt;
    /// <summary>آخر طلب من شاشة البرنامج على البوابة المحلية (UTC) — من غير الصفحة نفسها ولا ملفاتها ولا سؤال الحالة/الإصدار.</summary>
    public DateTime LastUserUtc => new(Interlocked.Read(ref _userAt), DateTimeKind.Utc);
    public static bool Interactive(string method, string path) => method != "OPTIONS" && (path.StartsWith("/rest/v1/", StringComparison.Ordinal) || path.StartsWith("/storage/v1/", StringComparison.Ordinal) || (path.StartsWith("/functions/v1/", StringComparison.Ordinal) && path != "/functions/v1/app")
        || (method == "POST" && path.StartsWith("/_mirror/", StringComparison.Ordinal) && path != "/_mirror/log"));
    /// <summary>نصيب البوابة من حالة الانشغال (الباقي من MainForm).</summary>
    public IdleState Idle(DateTime utc) => new()
    {
        Utc = utc, Ops = _ops.Busy, Render = _render.Busy || _rw.Working, EtaAt = _eta.LastJobUtc, UserAt = LastUserUtc,
        Pending = _offw is { HasOpen: true } or { Up.Running: true } || _em?.Journal.Pending().Count > 0
    };
    /// <summary>قبل التبديل: العمال ما ياخدوش شغل جديد، ونستنى الجولة الشغالة تخلص. false = لسه فيه شغل (واتفتحوا تاني).</summary>
    public async Task<bool> HoldWorkersAsync(TimeSpan max)
    {
        _work.Hold(true); for (var t = DateTime.UtcNow + max; DateTime.UtcNow < t; await Task.Delay(100)) if (_work.Empty) return true;
        _work.Hold(false); return false;
    }
    public void ReleaseWorkers() => _work.Hold(false);
    /// <summary>(0.4.3) مرفقات البرنامج على الجهاز.</summary>
    public FileMirror Files => _files; public FilesHttp FilesHttp => _fh;

    public async Task StartAsync()
    {
        if (Proc.PortOpen(_cfg.Port)) { var np = Proc.FreePort(_cfg.Port + 1, _cfg.PgPort, _cfg.PostgrestPort); _log($"المنفذ {_cfg.Port} مشغول ببرنامج تاني — هنستخدم {np}"); _cfg.Port = np; _cfg.Save(); }
        var b = WebApplication.CreateBuilder(new WebApplicationOptions { Args = new[] { "--hostBuilder:reloadConfigOnChange=false" }, ContentRootPath = _cfg.BaseDir });   // (0.4.3) من غير مراقب ملفات على فولدر البرنامج كله
        // فلتر العناوين الجاهز كان بيرفض طلب سليم («Invalid Hostname») لو الإعدادات اتقرت من جديد في نفس اللحظة ⇒ يتشال؛ الفحص الأشدّ في Refuse (أول سطر في Handle)
        foreach (var d in b.Services.Where(d => d.ServiceType == typeof(IStartupFilter) && (d.ImplementationType ?? d.ImplementationInstance?.GetType())?.Name == "HostFilteringStartupFilter").ToList()) b.Services.Remove(d);
        b.Logging.ClearProviders();
        b.WebHost.ConfigureKestrel(o => { o.Listen(IPAddress.Loopback, _cfg.Port); o.Limits.MaxRequestBodySize = 64L * 1024 * 1024; o.AddServerHeader = false; });
        _app = b.Build();
        _app.Run(Handle);
        await _app.StartAsync(); if (_offw != null || _em != null) _auto = new Timer(_ => _ = AutoUploadAsync(), null, 60_000, 60_000);
        _rw.Start();   // (0.3.8) بيفحص الشروط كل جولة؛ مقفول ⇒ ولا نداء
        _eta.Start();
        _ops.Start();   // (0.3.9) نفس الفكرة — مقفول افتراضياً
        _files.Start();   // (0.4.3) بعد 45 ثانية ثم بعد كل مزامنة/ساعة — السحابة من غير 895/mf ⇒ سطر واحد وساكت
        _log("البوابة شغالة على " + _cfg.LocalUrl);
    }
    /// <summary>فيه أوراق لسه ما خلصتش رفع؟ (شريط نافذة البرنامج)</summary>
    public bool HasPapers => _offw is { HasOpen: true };
    Timer? _auto; bool CloudSet => _cfg.CloudAnon.Length > 0 && (_cfg.CloudUrl.Length > 0 || _cfg.CloudRestUrl.Length > 0);
    // الرفع التلقائي: الإعداد مفتوح + المالك داخل على السحابة + النت شغال، وآخر محاولة ما وقفتش على حاجة محتاجة إنسان
    async Task AutoUploadAsync()
    {
        try { if (_cfg.OfflineAutoUpload && CloudSet && _offw!.LoggedIn.Length > 0 && _st().Online && _offw.Up is { Running: false, St: "idle" or "ok" or "net" } && _offw.HasOpen) await _offw.UploadAsync(() => new CloudApi(_cfg)); }
        catch (Exception e) { _log("الرفع التلقائي: " + e.Message); }
        try { if (_em != null && CloudSet && _st().Online && _sec.CloudReady) await _em.UploadAsync(() => new CloudApi(_cfg), _sec); } catch (Exception e) { _log("رفع سجل الطوارئ: " + e.Message); }   // (0.3.6) سجل الطوارئ بهوية مستخدم المزامنة
    }
    public async ValueTask DisposeAsync() { _auto?.Dispose(); _rw.Dispose(); _ops.Dispose(); _eta.Dispose(); _files.Dispose(); if (_app != null) { try { await _app.StopAsync(TimeSpan.FromSeconds(3)); } catch { } await _app.DisposeAsync(); } _local.Dispose(); _cloud.Dispose(); }

    async Task Handle(HttpContext ctx)
    {
        var req = ctx.Request; var res = ctx.Response; var path = req.Path.Value ?? "/";
        res.Headers["X-Content-Type-Options"] = "nosniff";
        res.Headers["Cross-Origin-Resource-Policy"] = "same-origin"; res.Headers["Content-Security-Policy"] = "frame-ancestors 'self'";
        var origin = req.Headers.Origin.ToString();
        if (Refuse(_cfg.Port, req.Headers.Host.ToString(), origin, req.Headers["Sec-Fetch-Site"].ToString()) is { } why) { res.StatusCode = 403; await res.WriteAsync(why); return; }
        if (origin.Length > 0) { res.Headers["Access-Control-Allow-Origin"] = origin; res.Headers["Vary"] = "Origin"; }   // العنوان المحلي نفسه بس
        if (req.Method == "OPTIONS")
        {
            res.Headers["Access-Control-Allow-Headers"] = req.Headers["Access-Control-Request-Headers"].ToString() is { Length: > 0 } h ? h : "content-type, apikey, authorization, prefer, x-client-info, range";
            res.Headers["Access-Control-Allow-Methods"] = "GET, POST, PUT, PATCH, DELETE, OPTIONS"; res.Headers["Access-Control-Max-Age"] = "86400"; res.StatusCode = 204; return;
        }
        if (Interactive(req.Method, path)) Interlocked.Exchange(ref _userAt, DateTime.UtcNow.Ticks);   // (0.5.0)
        try
        {
            if (path == "/" && req.Host.Host == "localhost") { res.Redirect(_cfg.LocalUrl + "/"); return; }   // عنوان واحد للصفحة ⇒ كل نداءاتها same-origin
            if (path == "/" || path == "/index.html" || path == "/index_web.html") { await ServeHtml(ctx); return; }
            if (path == "/favicon.ico") { res.StatusCode = 204; return; }
            if (path.StartsWith("/vendor/")) { await ServeVendor(ctx, path[8..]); return; }
            if (path == "/_mirror/status") { await Json(res, 200, Status()); return; }
            if (path == "/_mirror/log" && req.Method == "POST") { await PageLog(ctx); return; }
            if (path == "/_mirror/oldbackups") { await OldBackups(ctx); return; }
            if (path.StartsWith("/_mirror/admin/", StringComparison.Ordinal)) { await _admin.HandleAsync(ctx, path); return; }   // (0.3.6) للمدير بس — Admin.cs
            if (path.StartsWith("/_mirror/render/doc/", StringComparison.Ordinal) && req.Method == "GET") { await RenderDoc(ctx, path[20..]); return; }   // (0.3.7) المستند للـWebView2 المخفي
            if (path == "/_mirror/render" && req.Method == "POST") { await RenderApi(ctx); return; }   // (0.3.7) صورة/PDF من الجهاز للواجهة مباشرة
            var rest = path.StartsWith("/rest/v1/", StringComparison.Ordinal) ? RestToken(req, path) : null;
            if (rest == "") { res.Headers["Cache-Control"] = "no-store"; await Json(res, 401, new { code = "PGRST301", message = "سجّل الدخول الأول", details = (string?)null, hint = (string?)null }); return; }
            if (path.StartsWith("/_mirror/offw", StringComparison.Ordinal) && _offw is { Active: true }) { await OffwApi(ctx, path); return; }
            if (path.StartsWith("/_mirror/emergency", StringComparison.Ordinal) && _em != null) { var u = User(req, out var ecl); await _em.ApiAsync(ctx, path, u, ecl, _st()); return; }
            if (rest is { Length: > 0 } && _offw is { Enabled: true } && req.Method == "POST" && path.StartsWith("/rest/v1/rpc/", StringComparison.Ordinal) && !PreLogin.Contains(path[13..]) && await OffwCall(ctx, path[13..].TrimEnd('/'))) return;
            if (rest != null && IsWrite(req.Method, path[9..]))
            { await Json(res, 400, new { code = "P0001", message = ReadOnlyMsg, details = (string?)null, hint = (string?)null }); return; }   // P0001 = رسالة شغل ⇒ الواجهة بتعرضها زي ما هي
            if (rest != null) { await Proxy(ctx, _local, "http://127.0.0.1:" + _cfg.PostgrestPort + req.Path.ToUriComponent()[8..], rest); return; }
            if (path == "/functions/v1/gas" && req.Method == "GET" && req.Query.ContainsKey("web")) { await ServeEngine(ctx, req.Query["web"].ToString()); return; }   // دايماً من الجهاز (رمز الدخول المحلي السحابة ما بتقبلوش)
            if ((path.StartsWith("/storage/v1/object/") || path.StartsWith("/functions/v1/msgf/") || path == "/functions/v1/einv" || path.StartsWith("/_mirror/file/")) && await _fh.TryAsync(ctx, path)) return;   // (0.4.3) المرفقات من الجهاز
            if (path.StartsWith("/functions/v1/") || path.StartsWith("/storage/v1/"))
            {
                var st = _st();
                if (path == "/functions/v1/gas" && req.Method == "POST" && _render.Available && await RenderGas(ctx)) return;   // (0.3.7) PDF من الجهاز — تعذّر ⇒ السحابة لو متصلة وإلا 503 برسالة
                if (path == "/functions/v1/app" && req.Query.ContainsKey("v") && (!st.Online || _cfg.CloudUrl.Length == 0))
                { await Json(res, 200, new { v = HtmlVersion(), min = "", local = true }); return; }   // الواجهة بتسأل رقم الإصدار عند الإقلاع — أوفلاين: إصدار الملف المحلي
                if (!st.Online || _cfg.CloudUrl.Length == 0)
                {
                    // (0.3.6) وضع الطوارئ: cloud_down + مفتوح + رمز مستخدم سليم ⇒ Emergency بتخدم المسارات بتاعتها من الجهاز؛ أي حالة تانية ⇒ 503 زي الأول
                    var emOn = _em is { Enabled: true }; if (_em != null && Emergency.Gate(st.Net, emOn) && User(req, out var ecl) && await _em.TryHandleAsync(ctx, path, ecl)) return;
                    res.Headers["Cache-Control"] = "no-store"; var m = Emergency.NetMsg(_cfg.CloudUrl.Length == 0 ? NetState.Unset : st.Net, emOn);
                    await Json(res, 503, new { ok = false, offline = true, error = m, net = OnlineMonitor.Key(st.Net), emergency = _em != null && Emergency.Gate(st.Net, emOn), msg = m }); return;
                }
                await Proxy(ctx, _cloud, _cfg.CloudUrl.TrimEnd('/') + req.Path.ToUriComponent(), null); return;
            }
            res.StatusCode = 404; await res.WriteAsync("not found");
        }
        catch (Exception e) when (e is HttpRequestException or TaskCanceledException or IOException)
        {
            _log("البوابة: " + path + " ⇒ " + e.GetType().Name + " " + Trim(e.Message));
            if (!res.HasStarted) { res.StatusCode = 502; await Json(res, 502, new { ok = false, error = "upstream", msg = Trim(e.Message) }); }
        }
    }
    // ── مين مسموح له ──
    /// <summary>الدوال اللي الواجهة بتناديها بالمفتاح العام قبل ما يبقى فيه رمز مستخدم (كل نداءات «Bearer + anon» في index_web.html) — نفس القائمة في db/97_lockdown.sql.</summary>
    public static readonly string[] PreLogin = { "app_login", "app_store_info", "app_dev_resume", "app_dev_revoke" };
    /// <summary>سبب الرفض أو null. المتصفح بيبعت Origin مع كل POST وSec-Fetch-Site مع كل طلب (حتى الصور والـscripts من غير preflight)، والصفحة نفسها ما بتبعتش غير same-origin/none.</summary>
    public static string? Refuse(int port, string host, string origin, string fetchSite)
    {
        string a = "127.0.0.1:" + port, b = "localhost:" + port;
        if (!host.Equals(a, StringComparison.Ordinal) && !host.Equals(b, StringComparison.OrdinalIgnoreCase)) return "host";
        if (origin.Length > 0 && origin != "http://" + a && origin != "http://" + b) return "origin";
        if (fetchSite.Length > 0 && fetchSite != "same-origin" && fetchSite != "none") return "site";
        return null;
    }
    /// <summary>الرمز اللي هيروح لـPostgREST (بتوقيع سر البوابة) — "" = مرفوض.</summary>
    string RestToken(HttpRequest req, string path)
    {
        var h = req.Headers.Authorization.ToString(); var tok = h.StartsWith("Bearer ", StringComparison.OrdinalIgnoreCase) ? h[7..].Trim() : "";
        if (LocalJwt.VerifyUser(_sec.JwtSecret, tok, out _)) return LocalJwt.Resign(_sec.GatewaySecret, tok);
        return (h.Length == 0 || tok == _anon) && req.Method == "POST" && path.StartsWith("/rest/v1/rpc/", StringComparison.Ordinal) && PreLogin.Contains(path[13..])
            ? LocalJwt.Sign(_sec.GatewaySecret, "anon", TimeSpan.FromMinutes(1)) : "";
    }
    // ── قراءة فقط (المرحلة 1): أي كتابة على القاعدة المحلية كانت هتبان «اتحفظت» وتضيع مع أول مزامنة ⇒ بتترفض برسالة واضحة. الكتابة أوفلاين مرحلة لاحقة (طابور). ──
    public const string ReadOnlyMsg = "النسخة المحلية للعرض بس — سجّل ده من البرنامج الأونلاين لما النت يرجع";
    static readonly Regex WriteRx = new(@"(^|_)(save|del|delete|set|add|approve|reject|cancel|req|purge|stop|clear|put|import|post|apply|undo|link|unlink|restore|decide|register|redate|create|fix|run|step|act|push|lease|manual|retry|autolink|close|upd|update|insert|merge|move|send)(_u)?(_|$)", RegexOptions.Compiled);
    static readonly Regex ReadEndRx = new(@"_(get|list|info|status|stat|find|bal|cfg|log|cnt|count|counts)(_u)?$", RegexOptions.Compiled);
    static readonly HashSet<string> WriteOk = new(StringComparer.Ordinal) { "app_save_ui_pref", "perf_put" };   // تفضيلات شاشة/قياس محلي
    /// <summary>اسمها شكله كتابة وهي قراية (متراجعة على نص الدوال في القاعدة). masar_applyall_set من غير قيمة = قراية، وبقيمة بيرفضها قفل 98_read_only.sql.</summary>
    static readonly HashSet<string> ReadOk = new(StringComparer.Ordinal) { "cs_fix_state", "cs_fix_state_u", "masar_kpi_link", "masar_applyall_set" };
    /// <summary>rest = اللي بعد /rest/v1/ — جدول مباشر بغير GET، أو rpc اسمها كتابة.</summary>
    public static bool IsWrite(string method, string rest)
    {
        if (method is "GET" or "HEAD" or "OPTIONS") return false;
        if (!rest.StartsWith("rpc/", StringComparison.Ordinal)) return true;
        var fn = rest[4..].TrimEnd('/'); if (WriteOk.Contains(fn) || ReadOk.Contains(fn)) return false;
        return fn == "rw_call" || (WriteRx.IsMatch(fn) && !ReadEndRx.IsMatch(fn));
    }
    static string Trim(string s) => s.Length > 160 ? s[..160] : s;

    async Task ServeEngine(HttpContext ctx, string w)
    {
        var res = ctx.Response; res.Headers["Cache-Control"] = "no-store"; if (!User(ctx.Request, out _)) { await Json(res, 401, new { ok = false, error = "unauthorized" }); return; }
        var f = Path.Combine(_cfg.EngineDirR, w switch { "ver" => "ver.json", "rt" => "rt.js", "src" => "src.txt", _ => "-" }); if (!File.Exists(f)) { await Json(res, 404, new { ok = false, error = "engine" }); return; }
        if (w != "ver") { using var v = JsonDocument.Parse(await File.ReadAllTextAsync(Path.Combine(_cfg.EngineDirR, "ver.json"))); res.Headers["X-Gas-H"] = v.RootElement.GetProperty(w == "rt" ? "rh" : "h").GetString(); }
        res.ContentType = w == "ver" ? "application/json" : "text/plain; charset=utf-8"; await res.SendFileAsync(f);
    }
    // ── الكتابة أوفلاين (Offw.cs) ──
    bool User(HttpRequest req, out JsonElement claims)
    { var h = req.Headers.Authorization.ToString(); claims = default; return h.StartsWith("Bearer ", StringComparison.OrdinalIgnoreCase) && LocalJwt.VerifyUser(_sec.JwtSecret, h[7..].Trim(), out claims) && claims.TryGetProperty("app_user", out var u) && u.ValueKind == JsonValueKind.String && u.GetString()!.Length > 0; }
    // كل نسخة محلية (الكتابة مفتوحة أو مقفولة): local.js — onLine ثابت، من غير وضع الضغط، وسبب أي «محتاجة إنترنت» يتسجّل
    static readonly string LocalInject = "<script>" + new StreamReader(typeof(Gateway).Assembly.GetManifestResourceStream("local.js")!, Encoding.UTF8).ReadToEnd() + "</script>";
    const string NoGas = "setTimeout(function () { if (onF) onF(new Error('بوابة الخادم غير مضبوطة'), uo); }, 0); return;", NoGasLocal = "window.__MIRR_CALL(fn, args, onS, onF, uo); return;";
    // صفحات البرنامج المستقلة (قوالب الكشف، تسعير الرحلات، المتابعة اللحظية): نسخة محزومة، وبتتحدّث في الخلفية لما يبقى فيه نت
    const string PagesUrl = "https://sayed-h2003.github.io/umrah-menftours/"; static readonly string[] Pages = { "statement.html", "costing.html", "live.html" }; readonly Dictionary<string, DateTime> _pageAt = new();
    static bool Admin(JsonElement cl) => cl.TryGetProperty("perms", out var p) && p.ValueKind == JsonValueKind.Array && p.EnumerateArray().Any(x => x.ToString() is "admin" or "all");
    /// <summary>true = الرد خلص هنا. false = مش كتابة معروفة ⇒ المسار العادي (PostgREST، وقفل القراءة لسه شغال).</summary>
    async Task<bool> OffwCall(HttpContext ctx, string fn)
    {
        if (!User(ctx.Request, out var claims)) return false;
        ctx.Request.EnableBuffering(1 << 20); JsonDocument body;
        try { body = await JsonDocument.ParseAsync(ctx.Request.Body, default, ctx.RequestAborted); } catch (JsonException) { ctx.Request.Body.Position = 0; return false; }
        using (body)
        {
            ctx.Request.Body.Position = 0; var (kind, why) = _offw!.Policy.Of(OffwPolicy.Key(fn, body.RootElement));
            if (kind == OffwKind.Sys || (kind == OffwKind.Unknown && !IsWrite("POST", "rpc/" + fn))) return false;
            Offw.Reply r;
            if (!Admin(claims)) r = new(403, JsonSerializer.Serialize(new { code = "42501", message = "التسجيل دون اتصال متاح للمالك والمدير فقط في الفترة الحالية.", details = (string?)null, hint = (string?)null }));   // توصية 1
            else if (kind == OffwKind.Run) r = await _offw.ExecAsync(fn, body.RootElement, claims, CancellationToken.None);   // الصفحة لو اتقفلت الأمر يكمّل أو يرجع كله
            else r = new(400, JsonSerializer.Serialize(new { code = "P0001", message = OffwPolicy.NetMsg(why), details = (string?)null, hint = (string?)null }));
            var res = ctx.Response; if (r.Rid != null) res.Headers["X-Offw-Rid"] = r.Rid; res.Headers["Cache-Control"] = "no-store"; res.StatusCode = r.Status; res.ContentType = "application/json; charset=utf-8"; await res.WriteAsync(r.Json); return true;
        }
    }
    /// <summary>عرض مسح النسخ الاحتياطية القديمة (فيها هاشات كلمات سر) بعد ما نسخة نضيفة اتعملت واتأكدنا منها — للمدير بس، والمسح بالأسماء اللي اتعرضت عليه.</summary>
    async Task OldBackups(HttpContext ctx)
    {
        var res = ctx.Response; res.Headers["Cache-Control"] = "no-store"; if (!User(ctx.Request, out var cl)) { await Json(res, 401, new { ok = false }); return; }
        if (!Admin(cl)) { await Json(res, 200, new { ok = true, files = Array.Empty<string>() }); return; }
        var bs = new BackupService(_cfg, _sec, _log);
        if (ctx.Request.Method == "GET") { var l = bs.OldFiles(); await Json(res, 200, new { ok = true, files = l.Select(f => f.Name), mb = Math.Round(l.Sum(f => f.Length) / 1048576.0), clean = bs.CleanFile, dir = _cfg.BackupDirR }); return; }
        if (ctx.Request.Method != "POST") { await Json(res, 405, new { ok = false }); return; }
        List<string>? names; try { names = await JsonSerializer.DeserializeAsync<List<string>>(ctx.Request.Body); } catch (JsonException) { names = null; }
        if (names is not { Count: > 0 }) { await Json(res, 400, new { ok = false }); return; }
        var (n, failed) = await bs.DeleteOldAsync(names); await Json(res, 200, new { ok = failed == 0, n, failed });
    }
    async Task OffwApi(HttpContext ctx, string path)
    {
        var res = ctx.Response; res.Headers["Cache-Control"] = "no-store";
        if (path == "/_mirror/offw.js") { res.ContentType = "application/javascript; charset=utf-8"; await using var s = typeof(Gateway).Assembly.GetManifestResourceStream("offw.js")!; await s.CopyToAsync(res.Body); return; }
        if (!User(ctx.Request, out var cl)) { await Json(res, 401, new { ok = false, msg = "سجّل الدخول أولاً." }); return; }
        var admin = Admin(cl); var me = admin ? null : cl.GetProperty("app_user").GetString();
        if (path == "/_mirror/offw/list" && ctx.Request.Method == "GET") { var l = await _offw!.ListAsync(me, ctx.Request.Query["all"] == "1"); await Json(res, 200, new { ok = true, items = l.Select(x => new { rid = x.Rid, ord = x.Ord, st = x.St, fn = x.Fn, usr = x.Usr, at = x.At, title = x.Title, err = x.Err, rows = x.Rows, days = x.Days, nums = x.Nums, sent = x.Sent, up = x.Up == null ? (JsonElement?)null : JsonSerializer.Deserialize<JsonElement>(x.Up), finals = Offw.Finals(x), extra = x.Extra }), up = UpJs(), users = admin ? _offw.LoggedIn : Array.Empty<string>(), auto = _cfg.OfflineAutoUpload, me = cl.GetProperty("app_user").GetString(), admin, cloud = CloudSet }); return; }
        object UpJs() { var u = _offw!.Up; return new { running = u.Running, done = u.Done, total = u.Total, ord = u.Ord, st = u.St, msg = u.Msg }; }
        async Task<JsonElement> Body() { try { using var d = await JsonDocument.ParseAsync(ctx.Request.Body); return d.RootElement.Clone(); } catch (JsonException) { return default; } }
        static string Str(JsonElement e, string k) => e.ValueKind == JsonValueKind.Object && e.TryGetProperty(k, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString()! : "";
        if (path == "/_mirror/offw/diff" && ctx.Request.Method == "GET" && admin) { await Json(res, 200, await _offw!.DiffAsync(ctx.Request.Query["rid"].ToString())); return; }
        if (path == "/_mirror/offw/check" && ctx.Request.Method == "GET" && admin) { var w = await _offw!.CheckAsync(); await Json(res, 200, new { ok = true, warn = w.Select(x => new { x.ord, x.title, x.msgs }) }); return; }
        if (ctx.Request.Method == "POST" && admin && path is "/_mirror/offw/login" or "/_mirror/offw/upload" && !CloudSet) { await Json(res, 200, new { ok = false, msg = "لم يُضبط عنوان السحابة على هذا الجهاز. أدخله من الإعدادات أولاً." }); return; }
        if (path == "/_mirror/offw/login" && ctx.Request.Method == "POST" && admin) { var b = await Body(); using var api = new CloudApi(_cfg); var (ok, msg) = await _offw!.LoginAsync(api, Str(b, "user"), Str(b, "pass")); await Json(res, 200, new { ok, msg }); return; }
        if (path == "/_mirror/offw/logout" && ctx.Request.Method == "POST" && admin) { _offw!.Logout(); await Json(res, 200, new { ok = true }); return; }
        if (path == "/_mirror/offw/upload" && ctx.Request.Method == "POST" && admin) { var t = _offw!.UploadAsync(() => new CloudApi(_cfg)); await Task.WhenAny(t, Task.Delay(700)); await Json(res, 200, new { ok = true, up = UpJs() }); return; }   // بيكمّل في الخلفية لو الصفحة اتقفلت
        if (path == "/_mirror/offw/auto" && ctx.Request.Method == "POST" && admin) { var b = await Body(); _cfg.OfflineAutoUpload = b.ValueKind == JsonValueKind.Object && b.TryGetProperty("on", out var on) && on.ValueKind == JsonValueKind.True; _cfg.Save(); await Json(res, 200, new { ok = true, auto = _cfg.OfflineAutoUpload }); return; }
        if (path == "/_mirror/offw/pick" && ctx.Request.Method == "POST" && admin)
        { var b = await Body(); var pk = new Dictionary<string, bool>(); if (b.ValueKind == JsonValueKind.Object && b.TryGetProperty("pick", out var pj) && pj.ValueKind == JsonValueKind.Object) foreach (var x in pj.EnumerateObject()) pk[x.Name] = x.Value.ValueKind == JsonValueKind.True; var (ok, msg) = await _offw!.PickAsync(Str(b, "rid"), pk); await Json(res, 200, new { ok, msg }); return; }
        if (path == "/_mirror/offw/cancel" && ctx.Request.Method == "POST")
        {
            string rid = ""; try { using var d = await JsonDocument.ParseAsync(ctx.Request.Body); rid = d.RootElement.GetProperty("rid").GetString() ?? ""; } catch (Exception e) when (e is JsonException or KeyNotFoundException or InvalidOperationException) { }
            var (ok, msg) = await _offw!.CancelAsync(rid, me); await Json(res, 200, new { ok, msg }); return;
        }
        if (path == "/_mirror/offw/reapply" && ctx.Request.Method == "POST" && admin) { var (ok, left) = await _offw!.ReapplyAsync(); await Json(res, 200, new { ok = left == 0, applied = ok, left }); return; }
        await Json(res, 404, new { ok = false });
    }

    // ── (0.3.7) التحويل المحلي (Render.cs) ──
    /// <summary>المستند اللي الـWebView2 المخفي هيفتحه: لمرة واحدة، روابط الخطوط/الـCDN متبدّلة بالنسخ المحلية ⇒ شغال أوفلاين.</summary>
    async Task RenderDoc(HttpContext ctx, string id)
    {
        var res = ctx.Response; res.Headers["Cache-Control"] = "no-store";
        var html = Regex.IsMatch(id, @"^[0-9a-f]{32}$") ? _render.TakeDoc(id) : null;
        if (html == null) { res.StatusCode = 404; await res.WriteAsync("no doc"); return; }
        res.ContentType = "text/html; charset=utf-8"; await res.WriteAsync(Cdn(_fh.LocalLogos(html), _cfg.LocalUrl.TrimEnd('/') + "/vendor/"));
    }
    /// <summary>POST /_mirror/render {as, html, name, width, scale} برمز مستخدم ⇒ {ok, b64, ct, name} (شكل renderDoc في دالة gas) · تعذّر ⇒ 503 {ok:false, error}.</summary>
    async Task RenderApi(HttpContext ctx)
    {
        var res = ctx.Response; res.Headers["Cache-Control"] = "no-store";
        if (!User(ctx.Request, out _)) { await Json(res, 401, new { ok = false, error = "سجّل الدخول أولاً." }); return; }
        if (!_render.Available) { await Json(res, 503, new { ok = false, error = LocalRender.Unavailable, local = false }); return; }
        RenderJob? job; try { using var d = await JsonDocument.ParseAsync(ctx.Request.Body, default, ctx.RequestAborted); job = LocalRender.Parse(d.RootElement); } catch (JsonException) { job = null; }
        if (job == null) { await Json(res, 400, new { ok = false, error = "طلب غير صالح: html مطلوب" }); return; }
        var r = await _render.RenderAsync(job, ctx.RequestAborted);
        if (!r.Ok) { await Json(res, 503, new { ok = false, error = LocalRender.FailedMsg, why = r.Err, local = true }); return; }
        await Json(res, 200, new { ok = true, b64 = Convert.ToBase64String(r.Bytes), ct = r.Ct, name = job.Name + (job.As == "png" ? ".png" : ".pdf"), size = r.Bytes.Length, ms = r.Ms, via = "mirror" });
    }
    /// <summary>نداء الواجهة المعتاد لدالة gas {fn, args:[html, name]} لدوال PDF ⇒ نفس رد السحابة {ok, d:{success, pdfBase64, fileName}} من الجهاز.
    /// true = الرد خلص هنا · false = مش طلب تحويل (أو تعذّر والسحابة متصلة ⇒ يكمّل للسحابة زي الأول، والجسم اترجع لأوله).</summary>
    async Task<bool> RenderGas(HttpContext ctx)
    {
        var req = ctx.Request; if (!User(req, out _)) return false;
        req.EnableBuffering(8 << 20); JsonDocument body;
        try { body = await JsonDocument.ParseAsync(req.Body, default, ctx.RequestAborted); } catch (JsonException) { req.Body.Position = 0; return false; }
        using (body)
        {
            req.Body.Position = 0; var b = body.RootElement;
            if (b.ValueKind != JsonValueKind.Object || !b.TryGetProperty("fn", out var fnj) || fnj.ValueKind != JsonValueKind.String || !LocalRender.IsPdfFn(fnj.GetString()!)) return false;
            if (!b.TryGetProperty("args", out var args) || args.ValueKind != JsonValueKind.Array || args.GetArrayLength() < 1 || args[0].ValueKind != JsonValueKind.String || args[0].GetString()!.Trim().Length == 0) return false;
            var html = args[0].GetString()!; var name = LocalRender.CleanName(args.GetArrayLength() > 1 && args[1].ValueKind == JsonValueKind.String ? args[1].GetString() : null, fnj.GetString() == "htmlToPdfText" ? "مستند" : "كشف حساب");
            var r = await _render.RenderAsync(new RenderJob("pdf", html, name, LocalRender.Landscape(html), 900, 3), ctx.RequestAborted);
            var res = ctx.Response; res.Headers["Cache-Control"] = "no-store";
            if (r.Ok) { await Json(res, 200, new { ok = true, d = new { success = true, ok = true, local = true, fileId = "", downloadUrl = "", pdfBase64 = Convert.ToBase64String(r.Bytes), fileName = name, via = "mirror" }, runs = 0, ms = r.Ms }); return true; }
            var st = _st(); if (st.Online && _cfg.CloudUrl.Length > 0) { _log("التحويل المحلي تعذّر ⇒ السحابة (" + r.Err + ")"); return false; }   // المسار القديم بالظبط
            await Json(res, 503, new { ok = false, offline = true, local = true, error = LocalRender.FailedMsg, msg = LocalRender.FailedMsg, why = r.Err, net = OnlineMonitor.Key(st.Net) }); return true;
        }
    }

    // سبب رجوع أي نداء في الصفحة (local.js): اسم الدالة وكود الخطأ بس، وبحد 300 سطر في اليوم
    int _plN; DateTime _plDay;
    async Task PageLog(HttpContext ctx)
    {
        ctx.Response.StatusCode = 204; if (ctx.Request.ContentLength is not (> 0 and < 2048)) return;
        try
        {
            using var d = await JsonDocument.ParseAsync(ctx.Request.Body); var fn = d.RootElement.GetProperty("fn").GetString() ?? ""; var why = Regex.Replace(d.RootElement.GetProperty("why").GetString() ?? "", @"[\p{C}]|eyJ[\w.-]+", " ");
            if (_plDay != DateTime.Today) { _plDay = DateTime.Today; _plN = 0; }
            if (!Regex.IsMatch(fn, @"^[\w:?]{1,80}$") || Interlocked.Increment(ref _plN) > 300) return;
            _log("الشاشة: " + fn + " ⇒ " + (why.Length > 200 ? why[..200] : why));
        }
        catch (Exception e) when (e is JsonException or KeyNotFoundException or InvalidOperationException) { }
    }
    object Status()
    {
        var s = _st();
        return new { ok = true, app = "SmartManagerMirror", ver = MirrorConfig.Version, mode = _cfg.Mode, online = s.Online, net = OnlineMonitor.Key(s.Net), netText = OnlineMonitor.Text(s.Net), netWhy = s.NetWhy, pg = s.PgUp, postgrest = s.PostgrestUp, updateNote = s.UpdateNote, sqlFailed = s.SqlFailed, lastSync = s.LastSync, lastBackup = s.LastBackup, htmlVer = HtmlVersion(), rights = s.RightsKnown, note = s.Note, url = _cfg.LocalUrl, emergency = _em?.Status(s), render = _render.Status(_rw.Status()), eta = _eta.Status(), update = s.Update(), ops = new { on = _cfg.OpsWorker, active = _ops.Ready(out var ow), why = ow, kinds = _cfg.OpsKindList } };
    }
    static async Task Json(HttpResponse res, int status, object o)
    {
        res.StatusCode = status; res.ContentType = "application/json; charset=utf-8";
        await res.WriteAsync(JsonSerializer.Serialize(o));
    }

    // ── الواجهة ──
    bool _htmlOffw; public string HtmlVersion() { LoadHtml(); return _htmlVer; }
    void LoadHtml()
    {
        var p = _cfg.AppHtmlR; var fi = new FileInfo(p);
        if (!fi.Exists) { lock (_hlk) { _html = ""; _htmlVer = ""; } return; }
        lock (_hlk)
        {
            var act = _offw is { Active: true }; if (_html.Length > 0 && fi.LastWriteTimeUtc == _htmlMtime && act == _htmlOffw) return; _htmlOffw = act;
            var raw = File.ReadAllText(p, Encoding.UTF8);
            _html = PrepareHtml(raw, _cfg.LocalUrl, _anon, act, _em != null, _render.Available); _htmlB = Encoding.UTF8.GetBytes(_html); _htmlMtime = fi.LastWriteTimeUtc;
            var m = Regex.Match(raw, "var (?:CLIENT_)?APP_VERSION = \"([0-9.]+)\""); _htmlVer = m.Success ? m.Groups[1].Value : "";
            _log("الواجهة: " + fi.Name + " (" + (fi.Length / 1024) + " KB، إصدار " + _htmlVer + ") اتجهّزت للعرض المحلي");
        }
    }
    /// <summary>نفس حقنة دالة Edge «app» (قبل أول &lt;title&gt; بس — زي String.replace في JS) + تبديل روابط الـCDN بالنسخ المحلية.</summary>
    public static string PrepareHtml(string html, string localUrl, string anonJwt, bool offw = false, bool em = false, bool render = false)
    {
        var pub = JsonSerializer.Serialize(new { url = localUrl.TrimEnd('/'), anon = anonJwt }, new JsonSerializerOptions { Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping }).Replace("<", "\\u003c");
        var inj = "<script>window.__SUPA_PUB=" + pub + ";window.__AS_EXEC__=\"\";window.__MIRROR_LOCAL__=true;" + (render ? "window.__MIRROR_RENDER__=true;" : "") + "</script>" + LocalInject + (offw ? "<script src=\"/_mirror/offw.js\"></script>" : "") + (em ? "<script src=\"/_mirror/emergency.js\"></script>" : "");
        var i = html.IndexOf("<title>", StringComparison.Ordinal);
        html = i >= 0 ? html[..i] + inj + html[i..] : inj + html;
        var v = localUrl.TrimEnd('/') + "/vendor/";
        return Cdn(html
            .Replace(NoGas, NoGasLocal)
            .Replace("'" + PagesUrl + "statement.html'", "'" + v + "pages/statement.html'").Replace("'" + PagesUrl + "costing.html'", "'" + v + "pages/costing.html'").Replace("src=\"' + _wrapBase_() + 'live.html", "src=\"" + v + "pages/live.html")
            .Replace("function stormMark(why) {", "function stormMark(why) { if (window.__MIRROR_LOCAL__) return;")   // «التهدئة» بتحمي السحابة من الزحمة — القاعدة هنا على الجهاز
            , v);
    }
    public static string Cdn(string html, string v) => html
            .Replace("https://cdn.jsdelivr.net/npm/", v + "jsdelivr/")
            .Replace("https://cdnjs.cloudflare.com/ajax/libs/", v + "cdnjs/")
            .Replace("https://fonts.googleapis.com/css2?", v + "fonts/css2?")
            .Replace("https://fonts.googleapis.com", v + "fonts")
            .Replace("https://fonts.gstatic.com", v + "fonts");
    async Task ServePage(HttpContext ctx, string name)
    {
        var res = ctx.Response; if (!Pages.Contains(name)) { res.StatusCode = 404; return; }
        string fresh = Path.Combine(_cfg.BaseDir, "data", "pages", name), bundled = Path.Combine(_cfg.VendorDirR, "pages", name), f = File.Exists(fresh) && (!File.Exists(bundled) || File.GetLastWriteTimeUtc(fresh) > File.GetLastWriteTimeUtc(bundled)) ? fresh : bundled;
        var due = false; lock (_pageAt) if (_st().Online && (!_pageAt.TryGetValue(name, out var at) || DateTime.UtcNow - at > TimeSpan.FromHours(1))) { _pageAt[name] = DateTime.UtcNow; due = true; }
        if (due) _ = Task.Run(async () => { try { var t = await _cloud.GetStringAsync(PagesUrl + name + "?v=" + DateTime.UtcNow.Ticks); if (t.Length > 5000 && t.TrimEnd().EndsWith("</html>", StringComparison.OrdinalIgnoreCase)) { Directory.CreateDirectory(Path.GetDirectoryName(fresh)!); await File.WriteAllTextAsync(fresh + ".tmp", t); File.Move(fresh + ".tmp", fresh, true); } } catch (Exception e) { _log("صفحة " + name + ": " + e.GetType().Name); } });
        if (!File.Exists(f)) { res.StatusCode = 404; await res.WriteAsync("page not bundled: " + name); _log("⚠ صفحة مش محزومة: " + name); return; }
        res.ContentType = "text/html; charset=utf-8"; res.Headers["Cache-Control"] = "no-store"; await res.WriteAsync(Cdn(await File.ReadAllTextAsync(f), _cfg.LocalUrl.TrimEnd('/') + "/vendor/"));
    }
    async Task ServeHtml(HttpContext ctx)
    {
        LoadHtml();
        if (_html.Length == 0) { await Json(ctx.Response, 503, new { ok = false, error = "no_html", msg = "ملف الواجهة مش موجود: " + _cfg.AppHtmlR }); return; }
        ctx.Response.ContentType = "text/html; charset=utf-8"; ctx.Response.Headers["Cache-Control"] = "no-store";
        // 10MB: البايتات جاهزة ودفعات بطول معروف (WriteAsync للنص كله كان بيطلع آلاف القطع في نداء واحد)
        var b = _htmlB; ctx.Response.ContentLength = b.Length;
        for (var i = 0; i < b.Length; i += 131072) { await ctx.Response.Body.WriteAsync(b.AsMemory(i, Math.Min(131072, b.Length - i)), ctx.RequestAborted); await ctx.Response.Body.FlushAsync(ctx.RequestAborted); }
    }

    // ── الملفات المحلية بدل الـCDN ──
    static readonly Dictionary<string, string> Mime = new(StringComparer.OrdinalIgnoreCase)
    { [".js"] = "application/javascript; charset=utf-8", [".css"] = "text/css; charset=utf-8", [".woff2"] = "font/woff2", [".woff"] = "font/woff", [".ttf"] = "font/ttf", [".svg"] = "image/svg+xml", [".png"] = "image/png", [".map"] = "application/json", [".json"] = "application/json", [".wasm"] = "application/wasm", [".mjs"] = "application/javascript; charset=utf-8" };
    public string? VendorFile(string rel)
    {
        // rel = "jsdelivr/bootstrap@5.3.2/dist/css/bootstrap.rtl.min.css" | "cdnjs/font-awesome/6.4.0/webfonts/fa-solid-900.woff2" | "fonts/css2" | "fonts/woff2/x.woff2"
        var root = Path.GetFullPath(_cfg.VendorDirR);
        var slash = rel.IndexOf('/'); if (slash <= 0) return null;
        var cdn = rel[..slash]; var key = Uri.UnescapeDataString(rel[(slash + 1)..]).TrimEnd('/');
        if (key.Contains("..") || cdn.Contains("..")) return null;
        string? cand = null;
        if (cdn == "fonts") cand = Path.Combine(root, "fonts", key.Replace('/', Path.DirectorySeparatorChar));
        else
        {
            var f = Path.Combine(root, cdn, key.Replace('/', '~'));
            if (File.Exists(f)) cand = f;
            else
            {
                var seg = key.Split('/');
                for (int i = seg.Length - 1; i >= 1 && cand == null; i--)
                {
                    var dir = Path.Combine(root, cdn, string.Join('~', seg[..i]));
                    if (Directory.Exists(dir)) cand = Path.Combine(dir, Path.Combine(seg[i..]));
                }
            }
        }
        if (cand == null) return null;
        var full = Path.GetFullPath(cand);
        return full.StartsWith(root, StringComparison.Ordinal) && File.Exists(full) ? full : null;
    }
    async Task ServeVendor(HttpContext ctx, string rel)
    {
        var res = ctx.Response;
        if (rel == "fonts" || rel == "fonts/") { res.StatusCode = 204; return; }   // preconnect
        if (rel.StartsWith("pages/")) { await ServePage(ctx, rel[6..]); return; }
        if (rel.StartsWith("fonts/css2"))
        {
            var fam = (ctx.Request.Query["family"].FirstOrDefault() ?? "").Split(':')[0].Replace('+', ' ').Trim();
            var f = fam.Length > 0 && !fam.Contains("..") ? Path.Combine(_cfg.VendorDirR, "fonts", fam + ".css") : null;
            if (f == null || !File.Exists(f)) { res.StatusCode = 404; res.ContentType = "text/css"; await res.WriteAsync("/* local mirror: font family not bundled: " + fam + " */"); return; }
            res.ContentType = "text/css; charset=utf-8"; res.Headers["Cache-Control"] = "public, max-age=86400"; await res.SendFileAsync(f); return;
        }
        var file = VendorFile(rel);
        if (file == null) { res.StatusCode = 404; await res.WriteAsync("vendor file not bundled: " + rel); _log("⚠ ملف CDN مش محزوم: " + rel); return; }
        // من غير امتداد (sweetalert2@11, flatpickr = ملف الحزمة الافتراضي على jsdelivr) ⇒ جافاسكربت
        res.ContentType = Mime.TryGetValue(Path.GetExtension(file), out var m) ? m : Path.GetExtension(file).Length == 0 ? Mime[".js"] : "application/octet-stream";
        res.Headers["Cache-Control"] = "public, max-age=604800";
        await res.SendFileAsync(file);
    }

    // ── التمرير (PostgREST محلي / السحابة) ──
    async Task Proxy(HttpContext ctx, HttpClient client, string target, string? restToken)
    {   // restToken = رمز البوابة لـPostgREST المحلي · null = تمرير للسحابة
        var req = ctx.Request; var qs = req.QueryString.HasValue ? req.QueryString.Value : "";
        using var up = new HttpRequestMessage(new HttpMethod(req.Method), target + qs);
        if (req.ContentLength is > 0 || req.Headers.ContainsKey("Transfer-Encoding"))
        {
            var ms = new MemoryStream(); await req.Body.CopyToAsync(ms); ms.Position = 0;
            up.Content = new StreamContent(ms);
            if (req.ContentType != null) up.Content.Headers.TryAddWithoutValidation("Content-Type", req.ContentType);
        }
        foreach (var h in req.Headers)
        {
            if (HopHeaders.Contains(h.Key) || h.Key.Equals("Content-Type", StringComparison.OrdinalIgnoreCase) || h.Key.StartsWith("Sec-", StringComparison.OrdinalIgnoreCase) || h.Key.Equals("Origin", StringComparison.OrdinalIgnoreCase) || h.Key.Equals("Referer", StringComparison.OrdinalIgnoreCase)) continue;
            var vals = h.Value.ToArray(); var toCloud = restToken == null;
            if (!toCloud && (h.Key.Equals("apikey", StringComparison.OrdinalIgnoreCase) || h.Key.Equals("Authorization", StringComparison.OrdinalIgnoreCase))) continue;
            if (toCloud && (h.Key.Equals("apikey", StringComparison.OrdinalIgnoreCase) || (h.Key.Equals("Authorization", StringComparison.OrdinalIgnoreCase) && vals.Length == 1 && vals[0] == "Bearer " + _anon)))
                vals = h.Key.Equals("apikey", StringComparison.OrdinalIgnoreCase) ? new[] { _cfg.CloudAnon } : new[] { "Bearer " + _cfg.CloudAnon };   // المفتاح المحلي ما يعنيش حاجة للسحابة
            if (!up.Headers.TryAddWithoutValidation(h.Key, vals) && up.Content != null) up.Content.Headers.TryAddWithoutValidation(h.Key, vals);
        }
        if (restToken != null) up.Headers.TryAddWithoutValidation("Authorization", "Bearer " + restToken);
        using var r = await client.SendAsync(up, HttpCompletionOption.ResponseHeadersRead, ctx.RequestAborted);
        var res = ctx.Response; res.StatusCode = (int)r.StatusCode;
        foreach (var h in r.Headers.Concat(r.Content.Headers)) if (!DropResp.Contains(h.Key) && !h.Key.StartsWith("Access-Control-", StringComparison.OrdinalIgnoreCase)) res.Headers[h.Key] = h.Value.ToArray();
        res.Headers["Access-Control-Expose-Headers"] = "content-range, x-app-version";
        await r.Content.CopyToAsync(res.Body, ctx.RequestAborted);
    }
}
