// (0.3.7) محرك التحويل المحلي (Render.cs + مسارات البوابة): مضيف وهمي بيرجّع بايتات — شكل الرد زي السحابة بالظبط، وظيفة واحدة في الوقت، المهلة، من غير مضيف ⇒ 503، تعذّر ⇒ السحابة لو متصلة وإلا رسالة
using System.Net;
using System.Text;
using System.Text.Json;
using Mirror;
using Xunit;

public sealed class RenderTests : IAsyncLifetime
{
    sealed class FakeHost : IMirrorHost
    {
        public bool Can = true; public byte[]? Reply; public int DelayMs; public bool WaitCancel; public readonly List<(RenderJob job, string url)> Jobs = new(); public int Conc, MaxConc;
        public bool CanRender => Can;
        public async Task<byte[]?> RenderAsync(RenderJob job, string docUrl, CancellationToken ct)
        {
            lock (Jobs) { Jobs.Add((job, docUrl)); Conc++; MaxConc = Math.Max(MaxConc, Conc); }
            try { if (WaitCancel) await Task.Delay(Timeout.Infinite, ct); if (DelayMs > 0) await Task.Delay(DelayMs, ct); return Reply; }
            finally { lock (Jobs) Conc--; }
        }
        public void SyncNow() { } public Task<(bool ok, string msg)> BackupNowAsync() => Task.FromResult((true, "")); public Task<string?> CheckAsync() => Task.FromResult<string?>(null); public void RestartServices() { }
        public int CreateShortcuts() => 2; public void SetAutoStart(bool on) { } public bool AutoStartOn => true; public void SaveSecrets() { } public bool Busy => false;
        public Task<BackupService.RestoreInfo> RestorePreviewAsync(string file) => Task.FromResult(new BackupService.RestoreInfo(true, "", 0, 0)); public Task<(bool ok, string msg)> RestoreApplyAsync() => Task.FromResult((true, ""));
    }
    static byte[] Pdf() { var b = new byte[3000]; Encoding.ASCII.GetBytes("%PDF-1.7\n").CopyTo(b, 0); return b; }
    static byte[] Png() { var b = new byte[2000]; new byte[] { 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A }.CopyTo(b, 0); return b; }

    readonly string _dir = Path.Combine(Path.GetTempPath(), "rnd" + Guid.NewGuid().ToString("N")); readonly HttpClient _http = new(new HttpClientHandler { AllowAutoRedirect = false, UseProxy = false });
    readonly HttpListener _cloud = new(); readonly List<(string path, string body)> _cloudSeen = new();
    LocalSecrets _sec = null!; MirrorConfig _cfg = null!; Gateway _gw = null!; readonly FakeHost _host = new(); readonly GatewayState _st = new() { PgUp = true, PostgrestUp = true, Net = NetState.NoInternet, Online = false }; readonly List<string> _log = new();
    string Me => "http://127.0.0.1:" + _cfg.Port;

    public async Task InitializeAsync()
    {
        Directory.CreateDirectory(_dir); var html = Path.Combine(_dir, "index_web.html"); await File.WriteAllTextAsync(html, "<title>x</title><script>var APP_VERSION = \"4.960\";</script>");
        var cp = Free(); _cloud.Prefixes.Add($"http://127.0.0.1:{cp}/"); _cloud.Start(); _ = Task.Run(ServeCloud);
        _sec = LocalSecrets.LoadOrCreate(Path.Combine(_dir, "s.dat"), new PlainFileProtector());
        _cfg = MirrorConfig.Load(Path.Combine(_dir, "mirror.json")); _cfg.Port = Free(); _cfg.PostgrestPort = 1; _cfg.AppHtmlPath = html; _cfg.CloudUrl = "http://127.0.0.1:" + cp; _cfg.CloudAnon = "anon-cloud";
        _gw = new Gateway(_cfg, _sec, () => _st, _log.Add, null, _host); await _gw.StartAsync();
    }
    async Task ServeCloud() { while (true) { HttpListenerContext c; try { c = await _cloud.GetContextAsync(); } catch { return; } string body; using (var r = new StreamReader(c.Request.InputStream)) body = await r.ReadToEndAsync(); lock (_cloudSeen) _cloudSeen.Add((c.Request.RawUrl!, body)); c.Response.ContentType = "application/json"; var o = Encoding.UTF8.GetBytes("{\"ok\":true,\"d\":{\"success\":true,\"pdfBase64\":\"Y2xvdWQ=\",\"fileName\":\"cloud\"}}"); c.Response.OutputStream.Write(o); c.Response.Close(); } }
    static int Free() { var l = new System.Net.Sockets.TcpListener(IPAddress.Loopback, 0); l.Start(); var p = ((IPEndPoint)l.LocalEndpoint).Port; l.Stop(); return p; }
    public async Task DisposeAsync() { await _gw.DisposeAsync(); _cloud.Close(); _http.Dispose(); try { Directory.Delete(_dir, true); } catch { } }

    string Tok() => LocalJwt.Sign(_sec.JwtSecret, "authenticated", TimeSpan.FromMinutes(10), new Dictionary<string, object> { ["app_user"] = "sayed", ["perms"] = new[] { "gl_view" } });
    async Task<HttpResponseMessage> Post(string path, object body, string? tok)
    {
        var m = new HttpRequestMessage(HttpMethod.Post, Me + path) { Content = new StringContent(JsonSerializer.Serialize(body), Encoding.UTF8, "application/json") };
        if (tok != null) m.Headers.TryAddWithoutValidation("Authorization", "Bearer " + tok); m.Headers.TryAddWithoutValidation("apikey", Gateway.AnonKey(_sec));
        return await _http.SendAsync(m);
    }
    static async Task<JsonElement> J(HttpResponseMessage r) => JsonDocument.Parse(await r.Content.ReadAsStringAsync()).RootElement;
    const string Html = "<!DOCTYPE html><html dir=\"rtl\"><head><meta charset=\"utf-8\"><style>@page{size:A4 landscape;margin:9mm}</style></head><body><h1>كشف حساب تجريبي</h1></body></html>";

    [Fact]
    public async Task GasPdfCallIsAnsweredLocallyInTheCloudShape()
    {
        // أوفلاين تماماً (no_internet): نفس نداء الواجهة لدالة gas بيرجع {ok, d:{success, pdfBase64, fileName}} من الجهاز — والمضيف فتح المستند من البوابة مرة واحدة بخطوط محلية
        _host.Reply = Pdf();
        var r = await Post("/functions/v1/gas", new { fn = "glStmtPdf", args = new object[] { Html, "كشف/عميل:1" } }, Tok());
        Assert.Equal(HttpStatusCode.OK, r.StatusCode); var j = await J(r);
        Assert.True(j.GetProperty("ok").GetBoolean()); var d = j.GetProperty("d"); Assert.True(d.GetProperty("success").GetBoolean()); Assert.True(d.GetProperty("local").GetBoolean());
        Assert.Equal(Pdf(), Convert.FromBase64String(d.GetProperty("pdfBase64").GetString()!)); Assert.Equal("كشف-عميل-1", d.GetProperty("fileName").GetString()); Assert.Equal("", d.GetProperty("downloadUrl").GetString());
        var (job, url) = _host.Jobs.Single(); Assert.Equal("pdf", job.As); Assert.True(job.Landscape); Assert.StartsWith(Me + "/_mirror/render/doc/", url);
        Assert.Empty(_cloudSeen);   // الـHTML ما خرجش للسحابة
        var st = await J(await _http.GetAsync(Me + "/_mirror/status")); var rs = st.GetProperty("render"); Assert.True(rs.GetProperty("available").GetBoolean()); Assert.Equal(1, rs.GetProperty("done").GetInt32());
    }
    [Fact]
    public async Task TheDocumentIsServedOnceWithLocalFonts()
    {
        // المضيف (زي WebView2) بيقرا المستند من البوابة وهو بيحوّل: خطوط جوجل اتبدّلت بـ/vendor/fonts والنص موجود ومستند كامل rtl — والقراية التانية 404 (لمرة واحدة) وبعد التحويل الرابط ما بقاش موجود
        var h2 = new FakeHostReader(_http); var cfg2 = MirrorConfig.Load(Path.Combine(_dir, "m2.json")); cfg2.Port = Free(); cfg2.PostgrestPort = 1; cfg2.AppHtmlPath = _cfg.AppHtmlPath;
        await using var gw2 = new Gateway(cfg2, _sec, () => _st, _ => { }, null, h2); await gw2.StartAsync();
        var r = await _http.SendAsync(new HttpRequestMessage(HttpMethod.Post, "http://127.0.0.1:" + cfg2.Port + "/_mirror/render") { Content = new StringContent(JsonSerializer.Serialize(new { @as = "pdf", html = "<b>مرحباً</b>", name = "x" }), Encoding.UTF8, "application/json"), Headers = { { "Authorization", "Bearer " + Tok() } } });
        Assert.Equal(HttpStatusCode.OK, r.StatusCode); var t = h2.Doc!;
        Assert.Contains("<b>مرحباً</b>", t); Assert.Contains("/vendor/fonts/css2?family=Tajawal", t); Assert.DoesNotContain("fonts.googleapis.com", t); Assert.Contains("<html dir=\"rtl\"", t);
        Assert.Equal(HttpStatusCode.NotFound, h2.Second); Assert.Equal(HttpStatusCode.NotFound, (await _http.GetAsync(h2.Url)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await _http.GetAsync("http://127.0.0.1:" + cfg2.Port + "/_mirror/render/doc/zz")).StatusCode);
    }
    sealed class FakeHostReader : IMirrorHost
    {   // بيعمل زي WebView2: GET للمستند (ثم تاني علشان نتأكد إنه لمرة واحدة) وبيرجع PDF
        readonly HttpClient _c; public string? Doc, Url; public HttpStatusCode Second; public FakeHostReader(HttpClient c) { _c = c; } public bool CanRender => true;
        public async Task<byte[]?> RenderAsync(RenderJob job, string docUrl, CancellationToken ct) { Url = docUrl; Doc = await _c.GetStringAsync(docUrl, ct); Second = (await _c.GetAsync(docUrl, ct)).StatusCode; return Pdf(); }
        public void SyncNow() { } public Task<(bool ok, string msg)> BackupNowAsync() => Task.FromResult((true, "")); public Task<string?> CheckAsync() => Task.FromResult<string?>(null); public void RestartServices() { }
        public int CreateShortcuts() => 2; public void SetAutoStart(bool on) { } public bool AutoStartOn => true; public void SaveSecrets() { } public bool Busy => false;
        public Task<BackupService.RestoreInfo> RestorePreviewAsync(string file) => Task.FromResult(new BackupService.RestoreInfo(true, "", 0, 0)); public Task<(bool ok, string msg)> RestoreApplyAsync() => Task.FromResult((true, ""));
    }
    [Fact]
    public async Task PngViaRenderApiHasTheRenderDocShape()
    {
        _host.Reply = Png();
        var r = await Post("/_mirror/render", new { @as = "png", html = "<p>صورة</p>", name = "كشف: عميل?.png", width = 1100, scale = 3.49 }, Tok());
        Assert.Equal(HttpStatusCode.OK, r.StatusCode); var j = await J(r);
        Assert.True(j.GetProperty("ok").GetBoolean()); Assert.Equal("image/png", j.GetProperty("ct").GetString()); Assert.Equal("كشف- عميل-.png", j.GetProperty("name").GetString()); Assert.Equal(Png(), Convert.FromBase64String(j.GetProperty("b64").GetString()!));
        var job = _host.Jobs.Single().job; Assert.Equal("png", job.As); Assert.Equal(1100, job.Width); Assert.True(job.Width * job.Scale <= 4000 && job.Scale >= 3.4); Assert.False(job.Landscape);
        Assert.Equal(HttpStatusCode.Unauthorized, (await Post("/_mirror/render", new { @as = "png", html = "<p>x</p>" }, null)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await Post("/_mirror/render", new { @as = "png", name = "x" }, Tok())).StatusCode);
        Assert.Single(_host.Jobs);
    }
    [Fact]
    public async Task JobsRunOneAtATime()
    {
        _host.Reply = Pdf(); _host.DelayMs = 120;
        var rs = await Task.WhenAll(Enumerable.Range(0, 4).Select(i => Post("/functions/v1/gas", new { fn = "htmlToPdfText", args = new object[] { "<p>" + i + "</p>", "m" + i } }, Tok())));
        Assert.All(rs, r => Assert.Equal(HttpStatusCode.OK, r.StatusCode)); Assert.Equal(4, _host.Jobs.Count); Assert.Equal(1, _host.MaxConc);
    }
    [Fact]
    public async Task TimeoutFallsBackToTheCloudWhenOnlineElseSaysSo()
    {
        _host.WaitCancel = true; _cfg.RenderTimeoutSec = 1;
        // أوفلاين ⇒ 503 برسالة فصحى والسبب timeout، ومفيش حاجة راحت للسحابة
        var r = await Post("/functions/v1/gas", new { fn = "accStatementPdf", args = new object[] { Html, "x" } }, Tok());
        Assert.Equal(503, (int)r.StatusCode); var j = await J(r); Assert.Equal("تعذّر التحويل محلياً.", j.GetProperty("error").GetString()); Assert.StartsWith("timeout", j.GetProperty("why").GetString()); Assert.Equal("no_internet", j.GetProperty("net").GetString()); Assert.Empty(_cloudSeen);
        // متصل ⇒ نفس المسار القديم: الطلب كامل بيتمرّر للسحابة ورد السحابة بيرجع زي ما هو
        _st.Online = true; _st.Net = NetState.Ok;
        r = await Post("/functions/v1/gas", new { fn = "accStatementPdf", args = new object[] { Html, "x" } }, Tok());
        Assert.Equal(HttpStatusCode.OK, r.StatusCode); j = await J(r); Assert.Equal("cloud", j.GetProperty("d").GetProperty("fileName").GetString());
        var seen = _cloudSeen.Single(); Assert.Equal("/functions/v1/gas", seen.path); using var sb = JsonDocument.Parse(seen.body); Assert.Equal("accStatementPdf", sb.RootElement.GetProperty("fn").GetString()); Assert.Contains("كشف حساب تجريبي", sb.RootElement.GetProperty("args")[0].GetString());
        var st = await J(await _http.GetAsync(Me + "/_mirror/status")); Assert.Equal(2, st.GetProperty("render").GetProperty("failed").GetInt32());
        _st.Online = false; _st.Net = NetState.NoInternet; _cfg.RenderTimeoutSec = 60;
    }
    [Fact]
    public async Task BadBytesOrOtherCallsAreNotTakenLocally()
    {
        // ملف مش PDF ⇒ تعذّر (مش بيتسلّم للواجهة) · دالة مش تحويل أو من غير رمز أو من غير html ⇒ المسار القديم (503 أوفلاين) والمضيف ما اتنادهش
        _host.Reply = Encoding.ASCII.GetBytes(new string('x', 2000));
        var r = await Post("/functions/v1/gas", new { fn = "htmlToPdfText", args = new object[] { "<p>x</p>", "x" } }, Tok()); Assert.Equal(503, (int)r.StatusCode); Assert.Contains("bad pdf", (await J(r)).GetProperty("why").GetString());
        var n = _host.Jobs.Count;
        r = await Post("/functions/v1/gas", new { fn = "aiChatSend", args = new object[] { "hi" } }, Tok()); Assert.Equal(503, (int)r.StatusCode); Assert.Contains("يلزم الاتصال بالإنترنت", (await J(r)).GetProperty("msg").GetString());
        r = await Post("/functions/v1/gas", new { fn = "glStmtPdf", args = new object[] { Html, "x" } }, null); Assert.Equal(503, (int)r.StatusCode); Assert.Contains("يلزم الاتصال بالإنترنت", (await J(r)).GetProperty("msg").GetString());
        r = await Post("/functions/v1/gas", new { fn = "glStmtPdf", args = new object[] { "", "x" } }, Tok()); Assert.Equal(503, (int)r.StatusCode);
        Assert.Equal(n, _host.Jobs.Count);
        // الإعداد مقفول ⇒ زي من غير مضيف
        _cfg.LocalRender = false; r = await Post("/_mirror/render", new { @as = "pdf", html = "<p>x</p>" }, Tok()); Assert.Equal(503, (int)r.StatusCode); Assert.Contains("غير متاح خارج ويندوز", (await J(r)).GetProperty("error").GetString()); _cfg.LocalRender = true;
    }
    [Fact]
    public async Task WithoutAHostItIs503AndThePageIsNotTold()
    {
        var cfg2 = MirrorConfig.Load(Path.Combine(_dir, "m3.json")); cfg2.Port = Free(); cfg2.PostgrestPort = 1; cfg2.AppHtmlPath = _cfg.AppHtmlPath;
        await using var gw2 = new Gateway(cfg2, _sec, () => _st, _ => { }); await gw2.StartAsync(); var me = "http://127.0.0.1:" + cfg2.Port;
        var r = await _http.SendAsync(new HttpRequestMessage(HttpMethod.Post, me + "/_mirror/render") { Content = new StringContent("{\"as\":\"pdf\",\"html\":\"<p>x</p>\"}", Encoding.UTF8, "application/json"), Headers = { { "Authorization", "Bearer " + Tok() } } });
        Assert.Equal(503, (int)r.StatusCode); Assert.Contains("غير متاح خارج ويندوز", (await J(r)).GetProperty("error").GetString());
        var st = await J(await _http.GetAsync(me + "/_mirror/status")); Assert.False(st.GetProperty("render").GetProperty("host").GetBoolean()); Assert.False(st.GetProperty("render").GetProperty("available").GetBoolean());
        var page = await _http.GetStringAsync(me + "/"); Assert.DoesNotContain("window.__MIRROR_RENDER__=true;", page); Assert.Contains("__MIRROR_LOCAL__=true", page);
        Assert.Contains("window.__MIRROR_RENDER__=true", await _http.GetStringAsync(Me + "/"));   // البوابة اللي معاها مضيف بتقول للصفحة
    }
    [Fact]
    public void HelpersMatchTheEdgeFunction()
    {
        Assert.True(LocalRender.Landscape(Html)); Assert.False(LocalRender.Landscape("<style>@page{size:A4;margin:9mm}</style>"));
        var w = LocalRender.WithFonts("<b>x</b>"); Assert.StartsWith("<!DOCTYPE html><html dir=\"rtl\" lang=\"ar\">", w); Assert.Contains("family=Tajawal", w); Assert.Equal(w, LocalRender.WithFonts(w));   // مرة واحدة بس
        Assert.Contains("<head><link", LocalRender.WithFonts("<html><body>x</body></html>"));
        Assert.Equal("كشف-حساب", LocalRender.CleanName("كشف/حساب.pdf", "x")); Assert.Equal("x", LocalRender.CleanName("  ", "x")); Assert.Equal("مستند", LocalRender.CleanName(null, "مستند"));
        Assert.True(LocalRender.LooksLike(Pdf(), "pdf")); Assert.True(LocalRender.LooksLike(Png(), "png")); Assert.False(LocalRender.LooksLike(Pdf(), "png")); Assert.False(LocalRender.LooksLike(new byte[100], "pdf")); Assert.False(LocalRender.LooksLike(null, "pdf"));
        Assert.True(LocalRender.IsPdfFn("glStmtPdf")); Assert.False(LocalRender.IsPdfFn("createBookingPdfFromHtml"));
        var job = LocalRender.Parse(JsonDocument.Parse("{\"html\":\"<p>x</p>\",\"width\":2000,\"scale\":4}").RootElement)!; Assert.Equal("pdf", job.As); Assert.Equal(2000, job.Width); Assert.Equal(2, job.Scale); Assert.Null(LocalRender.Parse(JsonDocument.Parse("{\"as\":\"png\"}").RootElement));
        Assert.Contains("__MIRROR_RENDER__=true", Gateway.PrepareHtml("<title>t</title>", "http://127.0.0.1:1", "a", render: true)); Assert.DoesNotContain("window.__MIRROR_RENDER__=true;", Gateway.PrepareHtml("<title>t</title>", "http://127.0.0.1:1", "a"));
    }
}
