// (0.3.8) «خدمة التحويل للسحابة» (RenderWorker.cs): سحابة وهمية (mirror_login/render_take/render_done + مخزن PUT) ومضيف وهمي بيرجّع بايتات —
//   بياخد الوظيفة ويحوّلها ويرفعها ويبلّغ done (بـ p_worker) · مقفول/cloud_down/من غير مستخدم مزامنة/من غير محرك ⇒ ولا نداء · تعذّر التحويل أو الرفع ⇒ done ok=false بسبب · رابط رفع غريب ⇒ ولا بايت
//   · فشل الدخول ⇒ مرة واحدة لكل نافذة تراجع · {off:true} ⇒ تراجع · رد render_done {ok:false} ⇒ عدّاد rejected · المحرك مشغول ⇒ ما ياخدش · الإعداد من الإعدادات داخل البرنامج بيفتح ويقفل الاستطلاع
using System.Net;
using System.Text;
using System.Text.Json;
using Mirror;
using Xunit;

public sealed class RenderWorkerTests
{
    sealed class FakeHost : IMirrorHost
    {
        public bool Can = true; public byte[]? Reply; public readonly List<RenderJob> Jobs = new();
        public bool CanRender => Can;
        public Task<byte[]?> RenderAsync(RenderJob job, string docUrl, CancellationToken ct) { lock (Jobs) Jobs.Add(job); return Task.FromResult(Reply); }
        public void SyncNow() { } public Task<(bool ok, string msg)> BackupNowAsync() => Task.FromResult((true, "")); public Task<string?> CheckAsync() => Task.FromResult<string?>(null); public void RestartServices() { }
        public int CreateShortcuts() => 2; public void SetAutoStart(bool on) { } public bool AutoStartOn => true; public void SaveSecrets() { } public bool Busy => false;
        public Task<BackupService.RestoreInfo> RestorePreviewAsync(string file) => Task.FromResult(new BackupService.RestoreInfo(true, "", 0, 0)); public Task<(bool ok, string msg)> RestoreApplyAsync() => Task.FromResult((true, ""));
    }
    /// <summary>سحابة وهمية: PostgREST (rpc) + مخزن (PUT) — بتسجّل كل حاجة</summary>
    sealed class FakeCloud : HttpMessageHandler
    {
        public readonly List<(string fn, JsonElement args, string auth)> Rpc = new(); public readonly List<(string url, byte[] body, string ct, string upsert)> Puts = new();
        public int PutStatus = 200; public string Html = "<!DOCTYPE html><html dir=\"rtl\"><body><h1>كشف حساب سري للسحابة</h1></body></html>"; public int Takes; public string Kind = "pdf";
        public string Up = "https://cloud.test/storage/v1/object/upload/sign/render-tmp/render/11111111-2222-4333-8444-555555555555.{kind}?token=t"; public string TakeBody = ""; public string DoneBody = "{\"ok\":true,\"status\":\"done\"}"; public bool LoginFail; public int TakeStatus = 200;
        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage req, CancellationToken ct)
        {
            var u = req.RequestUri!.ToString();
            if (req.Method == HttpMethod.Put) { var bb = await req.Content!.ReadAsByteArrayAsync(ct); lock (Puts) Puts.Add((u, bb, req.Content.Headers.ContentType?.MediaType ?? "", req.Headers.TryGetValues("x-upsert", out var v) ? string.Join("", v) : "")); return new HttpResponseMessage((HttpStatusCode)PutStatus) { Content = new StringContent("{}") }; }
            var fn = u.Split("/rpc/")[1]; var args = JsonDocument.Parse(await req.Content!.ReadAsStringAsync(ct)).RootElement.Clone();
            lock (Rpc) Rpc.Add((fn, args, req.Headers.Authorization?.Parameter ?? ""));
            Assert.Equal("anon-key", req.Headers.GetValues("apikey").Single());
            if (fn == "render_take" && TakeStatus != 200) return new HttpResponseMessage((HttpStatusCode)TakeStatus) { Content = new StringContent("{\"code\":\"42501\",\"message\":\"mirror فقط\"}", Encoding.UTF8, "application/json") };
            string body = fn switch
            {
                "mirror_login" => LoginFail ? "{\"success\":false,\"locked\":true}" : "{\"success\":true,\"token\":\"" + LocalJwt.Sign("s", "mirror", TimeSpan.FromHours(8)) + "\"}",
                "render_take" => TakeBody.Length > 0 ? TakeBody : ++Takes == 1 ? JsonSerializer.Serialize(new[] { new { id = "11111111-2222-4333-8444-555555555555", kind = Kind, name = "كشف/عميل", html = Html, opts = new { w = 1100, sc = 3.49, land = true, up = Up.Replace("{kind}", Kind) }, bg = true, age_s = 2 } }) : "[]",
                "render_done" => DoneBody,
                _ => "null",
            };
            return new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent(body, Encoding.UTF8, "application/json") };
        }
    }
    static byte[] Pdf() { var b = new byte[3000]; Encoding.ASCII.GetBytes("%PDF-1.7\n").CopyTo(b, 0); return b; }
    static (RenderWorker w, FakeCloud c, FakeHost h, GatewayState st, List<string> log, MirrorConfig cfg, LocalSecrets sec) Make(bool on = true, NetState net = NetState.Ok, bool user = true)
    {
        var dir = Path.Combine(Path.GetTempPath(), "rw" + Guid.NewGuid().ToString("N")); Directory.CreateDirectory(dir);
        var cfg = MirrorConfig.Load(Path.Combine(dir, "mirror.json")); cfg.CloudUrl = "https://cloud.test"; cfg.CloudAnon = "anon-key"; cfg.CloudRender = on;
        var sec = new LocalSecrets { MirrorUser = user ? "mir" : "", MirrorHash = user ? new string('a', 64) : "" };
        var h = new FakeHost { Reply = Pdf() }; var c = new FakeCloud(); var st = new GatewayState { Net = net, Online = net == NetState.Ok, PgUp = true, PostgrestUp = true }; var log = new List<string>();
        var w = new RenderWorker(cfg, sec, new LocalRender(cfg, h, log.Add), () => st, log.Add, null, c) { Worker = "pc:TEST" };
        return (w, c, h, st, log, cfg, sec);
    }

    [Fact]
    public async Task TakesRendersUploadsAndReportsDone()
    {
        var (w, c, h, _, log, _, _) = Make();
        Assert.True(w.Ready(out var why)); Assert.Equal("", why);
        Assert.Equal(RenderWorker.TickResult.Jobs, await w.TickAsync());
        // الدخول بتوكن mirror ثم take باسم العامل ثم done بالمسار والحجم واسم العامل
        Assert.Equal(new[] { "mirror_login", "render_take", "render_done" }, c.Rpc.Select(x => x.fn).ToArray());
        Assert.Equal("pc:TEST", c.Rpc[1].args.GetProperty("p_worker").GetString()); Assert.Equal(1, c.Rpc[1].args.GetProperty("p_n").GetInt32()); Assert.StartsWith("eyJ", c.Rpc[1].auth);
        var d = c.Rpc[2].args; Assert.True(d.GetProperty("p_ok").GetBoolean()); Assert.Equal("render/11111111-2222-4333-8444-555555555555.pdf", d.GetProperty("p_path").GetString()); Assert.Equal(3000, d.GetProperty("p_bytes").GetInt32()); Assert.Equal(JsonValueKind.Null, d.GetProperty("p_err").ValueKind); Assert.Equal("pc:TEST", d.GetProperty("p_worker").GetString());
        // المحرك اتنادى بنفس معاملات السحابة (landscape من opts · العرض/المقياس مقصوصين لـ 4000 بكسل)
        var job = h.Jobs.Single(); Assert.Equal("pdf", job.As); Assert.True(job.Landscape); Assert.Equal(1100, job.Width); Assert.True(job.Width * job.Scale <= 4000); Assert.Contains("كشف حساب سري", job.Html);
        // الرفع برابط السحابة الموقّع من غير أي مفتاح
        var p = c.Puts.Single(); Assert.StartsWith("https://cloud.test/storage/v1/object/upload/sign/render-tmp/render/", p.url); Assert.Equal(Pdf(), p.body); Assert.Equal("application/pdf", p.ct); Assert.Equal("true", p.upsert);
        // العدّادات والسجل من غير HTML ولا اسم الملف
        var s = JsonSerializer.Deserialize<JsonElement>(JsonSerializer.Serialize(w.Status())); Assert.Equal(1, s.GetProperty("done").GetInt32()); Assert.Equal(0, s.GetProperty("failed").GetInt32()); Assert.True(s.GetProperty("active").GetBoolean());
        Assert.Contains(log, l => l.StartsWith("تحويل للسحابة: pdf ✓") && l.Contains("11111111")); Assert.DoesNotContain(log, l => l.Contains("كشف") || l.Contains("<h1>"));
        Assert.Equal(RenderWorker.TickResult.Empty, await w.TickAsync());   // الطابور فاضي
        Assert.Equal(RenderWorker.Poll, TimeSpan.FromSeconds(5));   // الاستطلاع ثابت 5 ث وهو شغّال
    }
    [Fact]
    public async Task ForeignUploadUrlNeverReceivesBytes()
    {
        // رابط رفع على مضيف تاني / مخزن تاني / وظيفة تانية ⇒ ولا بايت يتبعت ⇒ done ok=false
        foreach (var bad in new[] { "https://evil.test/storage/v1/object/upload/sign/render-tmp/render/11111111-2222-4333-8444-555555555555.pdf?t=1", "https://cloud.test/storage/v1/object/upload/sign/gl-att/render/11111111-2222-4333-8444-555555555555.pdf", "https://cloud.test/storage/v1/object/upload/sign/render-tmp/render/99999999-2222-4333-8444-555555555555.pdf", "http://cloud.test/storage/v1/object/upload/sign/render-tmp/render/11111111-2222-4333-8444-555555555555.pdf" })
        {
            var (w, c, _, _, _, _, _) = Make(); c.Up = bad;
            Assert.Equal(RenderWorker.TickResult.Jobs, await w.TickAsync()); Assert.Empty(c.Puts);
            var d = c.Rpc.Single(x => x.fn == "render_done").args; Assert.False(d.GetProperty("p_ok").GetBoolean()); Assert.Equal("bad upload url", d.GetProperty("p_err").GetString());
        }
        Assert.True(RenderWorker.UploadOk("https://cloud.test/storage/v1/object/upload/sign/render-tmp/render/11111111-2222-4333-8444-555555555555.png?token=x", "https://cloud.test", "11111111-2222-4333-8444-555555555555", "png"));
    }
    [Fact]
    public async Task AuthFailureBacksOffOncePerWindowAndOffSwitchBacksOff()
    {
        var (w, c, _, _, log, _, _) = Make(); c.LoginFail = true;
        Assert.Equal(RenderWorker.TickResult.Auth, await w.TickAsync());
        Assert.False(w.Ready(out var why)); Assert.Equal("auth", why);   // مش جاهز لحد ما النافذة تعدّي ⇒ الحلقة ما بتناديش mirror_login تاني
        Assert.Single(c.Rpc.Where(x => x.fn == "mirror_login")); Assert.Contains(log, l => l.Contains("الدخول فشل ⇒ توقف 12 دقيقة"));
        var s = JsonSerializer.Deserialize<JsonElement>(JsonSerializer.Serialize(w.Status())); Assert.Equal("auth", s.GetProperty("why").GetString()); Assert.NotEqual("", s.GetProperty("until").GetString());
        // take مرفوض 403/42501 (التوكن اتشال) ⇒ نفس التراجع
        var (w2, c2, _, _, _, _, sec2) = Make(); c2.TakeStatus = 403;
        Assert.Equal(RenderWorker.TickResult.Auth, await w2.TickAsync()); Assert.False(w2.Ready(out var why2)); Assert.Equal("auth", why2); Assert.Equal("", sec2.CloudToken);
        // {off:true} ⇒ تراجع 3 دقايق ومن غير done
        var (w3, c3, _, _, log3, _, _) = Make(); c3.TakeBody = "{\"off\":true}";
        Assert.Equal(RenderWorker.TickResult.Off, await w3.TickAsync()); Assert.False(w3.Ready(out var why3)); Assert.Equal("switch-off", why3); Assert.DoesNotContain(c3.Rpc, x => x.fn == "render_done"); Assert.Contains(log3, l => l.Contains("render_q مقفول"));
        Assert.Equal(TimeSpan.FromMinutes(3), RenderWorker.OffBackoff); Assert.Equal(TimeSpan.FromMinutes(12), RenderWorker.AuthBackoff);
    }
    [Fact]
    public async Task DoneRejectedCountsSeparatelyAndBusyEngineSkipsTake()
    {
        var (w, c, _, _, log, _, _) = Make(); c.DoneBody = "{\"ok\":false,\"why\":\"not_owner\",\"worker\":\"pc:OTHER\"}";
        Assert.Equal(RenderWorker.TickResult.Jobs, await w.TickAsync()); Assert.Single(c.Puts);
        var s = JsonSerializer.Deserialize<JsonElement>(JsonSerializer.Serialize(w.Status())); Assert.Equal(1, s.GetProperty("rejected").GetInt32()); Assert.Equal(0, s.GetProperty("done").GetInt32()); Assert.Equal(0, s.GetProperty("failed").GetInt32()); Assert.Equal("done: not_owner", s.GetProperty("lastErr").GetString());
        Assert.Contains(log, l => l.Contains("الطابور رفض النتيجة (not_owner)"));
        // المحرك مشغول بتحويل تفاعلي ⇒ ما بيسألش الطابور خالص
        var (w2, c2, h2, _, _, cfg2, _) = Make(); var lr = new LocalRender(cfg2, h2, _ => { }); var gate = new TaskCompletionSource<byte[]?>();
        var slow = new SlowHost(gate.Task); var lr2 = new LocalRender(cfg2, slow, _ => { }); var w3 = new RenderWorker(cfg2, new LocalSecrets { MirrorUser = "mir", MirrorHash = new string('a', 64) }, lr2, () => new GatewayState { Net = NetState.Ok, Online = true }, _ => { }, null, c2);
        var busy = lr2.RenderAsync(new RenderJob("pdf", "<html>x</html>", "n", false, 900, 3)); await Task.Delay(50);
        Assert.True(lr2.Busy); Assert.Equal(RenderWorker.TickResult.Busy, await w3.TickAsync()); Assert.Empty(c2.Rpc);
        gate.SetResult(Pdf()); await busy; Assert.False(lr2.Busy);
        Assert.Equal(TimeSpan.FromSeconds(45), RenderWorker.RenderTimeout); Assert.True(RenderWorker.JobBudget < TimeSpan.FromSeconds(180));
        _ = w; _ = w2; _ = lr;
    }
    sealed class SlowHost : IMirrorHost
    {
        readonly Task<byte[]?> _t; public SlowHost(Task<byte[]?> t) { _t = t; }
        public bool CanRender => true; public Task<byte[]?> RenderAsync(RenderJob job, string docUrl, CancellationToken ct) => _t;
        public void SyncNow() { } public Task<(bool ok, string msg)> BackupNowAsync() => Task.FromResult((true, "")); public Task<string?> CheckAsync() => Task.FromResult<string?>(null); public void RestartServices() { }
        public int CreateShortcuts() => 0; public void SetAutoStart(bool on) { } public bool AutoStartOn => false; public void SaveSecrets() { } public bool Busy => false;
        public Task<BackupService.RestoreInfo> RestorePreviewAsync(string file) => Task.FromResult(new BackupService.RestoreInfo(true, "", 0, 0)); public Task<(bool ok, string msg)> RestoreApplyAsync() => Task.FromResult((true, ""));
    }
    [Fact]
    public async Task RenderOrUploadFailureIsReportedNotHidden()
    {
        var (w, c, h, _, log, _, _) = Make(); h.Reply = Encoding.ASCII.GetBytes(new string('x', 2000));   // مش PDF
        Assert.Equal(RenderWorker.TickResult.Jobs, await w.TickAsync());
        var d = c.Rpc.Single(x => x.fn == "render_done").args; Assert.False(d.GetProperty("p_ok").GetBoolean()); Assert.StartsWith("bad pdf", d.GetProperty("p_err").GetString()); Assert.Equal(JsonValueKind.Null, d.GetProperty("p_path").ValueKind); Assert.Empty(c.Puts);
        var (w2, c2, _, _, _, _, _) = Make(); c2.PutStatus = 500;
        Assert.Equal(RenderWorker.TickResult.Jobs, await w2.TickAsync());
        var d2 = c2.Rpc.Single(x => x.fn == "render_done").args; Assert.False(d2.GetProperty("p_ok").GetBoolean()); Assert.Equal("upload 500", d2.GetProperty("p_err").GetString()); Assert.Single(c2.Puts);
        var s = JsonSerializer.Deserialize<JsonElement>(JsonSerializer.Serialize(w2.Status())); Assert.Equal(1, s.GetProperty("failed").GetInt32()); Assert.Equal("upload 500", s.GetProperty("lastErr").GetString());
    }
    [Fact]
    public void NotReadyWhenOffOrOfflineOrUnconfiguredOrNoEngine()
    {
        Assert.False(Make(on: false).w.Ready(out var a)); Assert.Equal("off", a);
        Assert.False(Make(net: NetState.CloudDown).w.Ready(out var b)); Assert.Equal("cloud_down", b);
        Assert.False(Make(net: NetState.NoInternet).w.Ready(out var b2)); Assert.Equal("no_internet", b2);
        Assert.False(Make(user: false).w.Ready(out var c)); Assert.Equal("no-cloud-user", c);
        var m = Make(); m.h.Can = false; Assert.False(m.w.Ready(out var d)); Assert.Equal("no-engine", d);
        m = Make(); m.cfg.LocalRender = false; Assert.False(m.w.Ready(out var e)); Assert.Equal("no-engine", e);
        Assert.Equal("pc:Office-PC_1", RenderWorker.Name("Office-PC_1")); Assert.Equal("pc:win", RenderWorker.Name("جهاز")); Assert.Equal(39, RenderWorker.Name(new string('a', 60)).Length);
    }
    [Fact]
    public async Task DisabledGatewayNeverPollsAndSettingTurnsItOn()
    {
        // بوابة كاملة ومعاها سحابة وهمية: الإعداد مقفول (الافتراضي) ⇒ ولا نداء للسحابة رغم إننا متصلين · المدير بيفتحه من الإعدادات داخل البرنامج ⇒ بيتحفظ وبيبدأ ياخد وظايف
        var dir = Path.Combine(Path.GetTempPath(), "rwg" + Guid.NewGuid().ToString("N")); Directory.CreateDirectory(dir); var html = Path.Combine(dir, "index_web.html"); await File.WriteAllTextAsync(html, "<title>x</title><script>var APP_VERSION = \"4.961\";</script>");
        var sec = LocalSecrets.LoadOrCreate(Path.Combine(dir, "s.dat"), new PlainFileProtector()); sec.MirrorUser = "mir"; sec.MirrorHash = new string('a', 64);
        var cfg = MirrorConfig.Load(Path.Combine(dir, "mirror.json")); cfg.Port = Free(); cfg.PostgrestPort = 1; cfg.AppHtmlPath = html; cfg.CloudUrl = "https://cloud.test"; cfg.CloudAnon = "anon-key";
        cfg.OpsBank = false; Assert.False(cfg.CloudRender);
        var c = new FakeCloud(); var h = new FakeHost { Reply = Pdf() }; var st = new GatewayState { Net = NetState.Ok, Online = true, PgUp = true, PostgrestUp = true }; var log = new List<string>();
        await using var gw = new Gateway(cfg, sec, () => st, log.Add, null, h, _ => Task.FromResult<bool?>(true), renderHandler: c); await gw.StartAsync();
        using var http = new HttpClient(new HttpClientHandler { UseProxy = false }); var me = "http://127.0.0.1:" + cfg.Port;
        await Task.Delay(700); Assert.Empty(c.Rpc);
        var s0 = JsonDocument.Parse(await http.GetStringAsync(me + "/_mirror/status")).RootElement.GetProperty("render").GetProperty("cloud"); Assert.False(s0.GetProperty("on").GetBoolean()); Assert.Equal("off", s0.GetProperty("why").GetString());
        // الإعداد من /_mirror/admin/settings (مدير)
        var tok = LocalJwt.Sign(sec.JwtSecret, "authenticated", TimeSpan.FromMinutes(10), new Dictionary<string, object> { ["app_user"] = "sayed", ["perms"] = new[] { "admin" } });
        var req = new HttpRequestMessage(HttpMethod.Post, me + "/_mirror/admin/settings") { Content = new StringContent("{\"cloudRender\":true}", Encoding.UTF8, "application/json") }; req.Headers.TryAddWithoutValidation("Authorization", "Bearer " + tok); req.Headers.TryAddWithoutValidation(AdminApi.Header, AdminApi.HeaderValue);
        var r = await http.SendAsync(req); Assert.Equal(HttpStatusCode.OK, r.StatusCode); Assert.True(cfg.CloudRender); Assert.Contains("\"cloudRender\": true", await File.ReadAllTextAsync(cfg.Path));
        Assert.Contains(log, l => l.Contains("خدمة التحويل للسحابة اتفتحت"));
        var sreq = new HttpRequestMessage(HttpMethod.Get, me + "/_mirror/admin/state"); sreq.Headers.TryAddWithoutValidation("Authorization", "Bearer " + tok);
        var stj = JsonDocument.Parse(await (await http.SendAsync(sreq)).Content.ReadAsStringAsync()).RootElement; Assert.True(stj.GetProperty("cfg").GetProperty("cloudRender").GetBoolean()); Assert.True(stj.GetProperty("render").GetProperty("cloud").GetProperty("on").GetBoolean());
        // الحلقة بتلقط الإعداد في الجولة الجاية (≤ 20 ث وهي مش جاهزة) — هنا بنستنى الوظيفة تتعمل
        for (var i = 0; i < 250 && !c.Rpc.Any(x => x.fn == "render_done"); i++) await Task.Delay(100);
        Assert.Contains(c.Rpc, x => x.fn == "render_done"); Assert.Single(c.Puts);
        var s1 = JsonDocument.Parse(await http.GetStringAsync(me + "/_mirror/status")).RootElement.GetProperty("render").GetProperty("cloud"); Assert.Equal(1, s1.GetProperty("done").GetInt32()); Assert.Equal("pc:" + RenderWorker.Name(Environment.MachineName)[3..], s1.GetProperty("worker").GetString());
        // قفل الإعداد ⇒ الاستطلاع بيقف (عدد render_take ما بيزيدش بعد الجولة الجارية)
        var off = new HttpRequestMessage(HttpMethod.Post, me + "/_mirror/admin/settings") { Content = new StringContent("{\"cloudRender\":false}", Encoding.UTF8, "application/json") }; off.Headers.TryAddWithoutValidation("Authorization", "Bearer " + tok); off.Headers.TryAddWithoutValidation(AdminApi.Header, AdminApi.HeaderValue);
        Assert.Equal(HttpStatusCode.OK, (await http.SendAsync(off)).StatusCode); Assert.False(cfg.CloudRender); Assert.Contains(log, l => l.Contains("خدمة التحويل للسحابة اتقفلت"));
        await Task.Delay(300); var takes = c.Rpc.Count(x => x.fn == "render_take"); await Task.Delay(6000); Assert.Equal(takes, c.Rpc.Count(x => x.fn == "render_take"));
        var s2 = JsonDocument.Parse(await http.GetStringAsync(me + "/_mirror/status")).RootElement.GetProperty("render").GetProperty("cloud"); Assert.False(s2.GetProperty("on").GetBoolean()); Assert.Equal("off", s2.GetProperty("why").GetString());
        try { Directory.Delete(dir, true); } catch { }
    }
    static int Free() { var l = new System.Net.Sockets.TcpListener(IPAddress.Loopback, 0); l.Start(); var p = ((IPEndPoint)l.LocalEndpoint).Port; l.Stop(); return p; }
}
