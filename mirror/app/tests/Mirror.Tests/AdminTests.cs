// (0.3.6) إدارة نسخة الجهاز من جوه البرنامج: بوابة /_mirror/admin/* — مين يدخل (مدير بس) وإيه اللي بيوصل لقناة التحكم IMirrorHost (مضيف وهمي بيسجّل كل أمر)
using System.Net;
using System.Text;
using System.Text.Json;
using Mirror;
using Xunit;

public sealed class AdminTests : IAsyncLifetime
{
    sealed class FakeHost : IMirrorHost
    {
        public readonly List<string> Calls = new(); public bool Busy { get; set; } public bool AutoStartOn { get; private set; } = true; public int Shortcuts = 1; public void ShowPanel() => Calls.Add("panel"); public Task<(bool ok, bool newer, string msg)> AppUpdateAsync(bool apply) { Calls.Add("appupdate:" + apply); return Task.FromResult((true, true, "متاح 0.5.0")); } public bool PreviewOk = true;
        public void SyncNow() => Calls.Add("sync");
        public Task<(bool ok, string msg)> BackupNowAsync() { Calls.Add("backup"); return Task.FromResult((true, "smp_2026-12-25.dump · 3.0 MB")); }
        public Task<string?> CheckAsync() { Calls.Add("check"); return Task.FromResult<string?>("كل الجداول متطابقة ✓"); }
        public void RestartServices() => Calls.Add("restart");
        public int CreateShortcuts() { Calls.Add("shortcuts"); return Shortcuts; }
        public void SetAutoStart(bool on) { Calls.Add("autostart:" + on); AutoStartOn = on; }
        public void SaveSecrets() => Calls.Add("savesecrets");
        public Task<BackupService.RestoreInfo> RestorePreviewAsync(string file) { Calls.Add("preview:" + Path.GetFileName(file)); return Task.FromResult(new BackupService.RestoreInfo(PreviewOk, PreviewOk ? "" : "ملف بايظ", 7, 1200)); }
        public Task<(bool ok, string msg)> RestoreApplyAsync() { Calls.Add("apply"); return Task.FromResult((true, "")); }
    }
    readonly string _dir = Path.Combine(Path.GetTempPath(), "adm" + Guid.NewGuid().ToString("N")); readonly HttpClient _http = new(new HttpClientHandler { AllowAutoRedirect = false, UseProxy = false });
    LocalSecrets _sec = null!; MirrorConfig _cfg = null!; Gateway _gw = null!; readonly FakeHost _host = new(); readonly List<string> _log = new(); bool? _dbSays = true; string _dbAsked = "";
    string Me => "http://127.0.0.1:" + _cfg.Port;

    public async Task InitializeAsync()
    {
        Directory.CreateDirectory(_dir); var html = Path.Combine(_dir, "index_web.html"); await File.WriteAllTextAsync(html, "<title>x</title><script>var APP_VERSION = \"4.959\";</script>");
        Directory.CreateDirectory(Path.Combine(_dir, "backups")); await File.WriteAllTextAsync(Path.Combine(_dir, "backups", "smp_2026-12-24.dump"), "x"); await File.WriteAllTextAsync(Path.Combine(_dir, "backups", "smp_2026-12-25.dump"), "xx");
        await File.WriteAllTextAsync(Path.Combine(_dir, "mirror.log"), "2026-12-25 10:00:00  البرنامج اشتغل\n2026-12-25 10:00:01  رمز eyJhbGciOiJIUzI1NiJ9.eyJhIjoxfQ.c2ln اتجدد\n2026-12-25 10:00:02  هاش " + new string('a', 64) + "\n");
        _sec = LocalSecrets.LoadOrCreate(Path.Combine(_dir, "s.dat"), new PlainFileProtector());
        _cfg = MirrorConfig.Load(Path.Combine(_dir, "mirror.json")); _cfg.Port = Free(); _cfg.PostgrestPort = 1; _cfg.AppHtmlPath = html;
        _gw = new Gateway(_cfg, _sec, () => new GatewayState { PgUp = true, PostgrestUp = true, LastSync = "2026-12-25 03:20" }, _log.Add, null, _host, u => { _dbAsked = u; return Task.FromResult(_dbSays); }); await _gw.StartAsync();
    }
    static int Free() { var l = new System.Net.Sockets.TcpListener(IPAddress.Loopback, 0); l.Start(); var p = ((IPEndPoint)l.LocalEndpoint).Port; l.Stop(); return p; }
    public async Task DisposeAsync() { await _gw.DisposeAsync(); _http.Dispose(); try { Directory.Delete(_dir, true); } catch { } }

    string Tok(params string[] perms) => LocalJwt.Sign(_sec.JwtSecret, "authenticated", TimeSpan.FromMinutes(10), new Dictionary<string, object> { ["app_user"] = "sayed", ["perms"] = perms });
    async Task<HttpResponseMessage> Call(string method, string op, string? tok, object? body = null, bool csrf = true, string? origin = null, string? host = null)
    {
        var m = new HttpRequestMessage(new HttpMethod(method), Me + "/_mirror/admin/" + op);
        if (method == "POST") { m.Content = new StringContent(body == null ? "{}" : JsonSerializer.Serialize(body), Encoding.UTF8, csrf ? "application/json" : "text/plain"); if (csrf) m.Headers.TryAddWithoutValidation(AdminApi.Header, AdminApi.HeaderValue); }
        if (tok != null) m.Headers.TryAddWithoutValidation("Authorization", "Bearer " + tok); if (origin != null) m.Headers.TryAddWithoutValidation("Origin", origin); if (host != null) m.Headers.Host = host;
        return await _http.SendAsync(m);
    }
    static async Task<JsonElement> J(HttpResponseMessage r) => JsonDocument.Parse(await r.Content.ReadAsStringAsync()).RootElement;

    [Fact]
    public async Task OnlyAdminFromTheLocalPageGetsIn()
    {
        // من غير رمز / المفتاح العام / رمز منتهي ⇒ 401 — مستخدم عادي ⇒ 403 — مدير ⇒ 200، ومفيش أمر وصل للمضيف في المرفوض
        Assert.Equal(HttpStatusCode.Unauthorized, (await Call("GET", "state", null)).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await Call("GET", "state", Gateway.AnonKey(_sec))).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await Call("GET", "state", LocalJwt.Sign(_sec.JwtSecret, "authenticated", TimeSpan.FromSeconds(-5), new Dictionary<string, object> { ["app_user"] = "x", ["perms"] = new[] { "admin" } }))).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await Call("GET", "state", Tok("umrah", "gl_view"))).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await Call("POST", "sync", Tok("umrah"))).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await Call("POST", "sync", Tok())).StatusCode);
        // موقع تاني (Origin غريب) أو Host غريب ⇒ 403 قبل أي حاجة
        Assert.Equal(HttpStatusCode.Forbidden, (await Call("POST", "sync", Tok("admin"), origin: "http://evil.local")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await Call("GET", "state", Tok("admin"), host: "smm.example:" + _cfg.Port)).StatusCode);
        // POST من غير ترويسة X-Requested-With / من غير JSON ⇒ 403 (مفيش cookies أصلاً — ده حزام تاني)
        Assert.Equal(HttpStatusCode.Forbidden, (await Call("POST", "sync", Tok("admin"), csrf: false)).StatusCode);
        Assert.Empty(_host.Calls);
        // مدير بالرمز لكن app_users المحلي بيقول لأ (اتشالت صلاحيته) ⇒ 403؛ القاعدة مش بترد ⇒ الرمز كفاية
        _dbSays = false; Assert.Equal(HttpStatusCode.Forbidden, (await Call("GET", "state", Tok("admin"))).StatusCode); Assert.Equal("sayed", _dbAsked);
        _dbSays = null; Assert.Equal(HttpStatusCode.OK, (await Call("GET", "state", Tok("all"))).StatusCode); _dbSays = true;
        var r = await Call("GET", "state", Tok("admin")); Assert.Equal(HttpStatusCode.OK, r.StatusCode); var j = await J(r);
        Assert.True(j.GetProperty("ok").GetBoolean()); Assert.True(j.GetProperty("pg").GetBoolean()); Assert.Equal("4.959", j.GetProperty("htmlVer").GetString()); Assert.Equal("2026-12-25 03:20", j.GetProperty("lastSync").GetString());
        Assert.Equal(2, j.GetProperty("backups").GetArrayLength()); Assert.Equal("smp_2026-12-25.dump", j.GetProperty("backups")[0].GetProperty("name").GetString());
        Assert.True(j.GetProperty("host").GetBoolean()); Assert.True(j.GetProperty("cfg").GetProperty("autoStart").GetBoolean());
        Assert.Equal(HttpStatusCode.NotFound, (await Call("GET", "nothing", Tok("admin"))).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await Call("POST", "nothing", Tok("admin"))).StatusCode);
    }

    [Fact]
    public async Task ActionsReachTheHostAndSecretsNeverComeBack()
    {
        var t = Tok("admin");
        Assert.True((await J(await Call("POST", "sync", t))).GetProperty("ok").GetBoolean()); Assert.Contains("sync", _host.Calls);
        _host.Busy = true; Assert.False((await J(await Call("POST", "sync", t))).GetProperty("ok").GetBoolean()); _host.Busy = false; Assert.Single(_host.Calls, "sync");
        Assert.True((await J(await Call("POST", "backup", t))).GetProperty("ok").GetBoolean()); Assert.Contains("backup", _host.Calls);
        Assert.Contains("متطابقة", (await J(await Call("POST", "check", t))).GetProperty("msg").GetString());
        var sc = await J(await Call("POST", "shortcuts", t)); Assert.True(sc.GetProperty("ok").GetBoolean()); Assert.True(_cfg.ShortcutsMade);
        var au = await J(await Call("POST", "autostart", t, new { on = false })); Assert.False(au.GetProperty("on").GetBoolean()); Assert.False(_cfg.AutoStart); Assert.Contains("autostart:False", _host.Calls);
        Assert.True((await J(await Call("POST", "restart", t))).GetProperty("ok").GetBoolean()); Assert.Contains("restart", _host.Calls);
        // الإعدادات: كلمة السر بتتخزن بصمة بس وما بترجعش؛ المفتاح العام آخر 4 بس؛ مفتاح الخادم مرفوض؛ وقت غلط مرفوض
        var s = await J(await Call("POST", "settings", t, new { syncTime = "04:05", retentionDays = 45, mode = "local", mirrorUser = "mir", mirrorPass = "secret-pw", cloudUrl = "https://x.supabase.co/", cloudAnon = "eyJanonanonanonanon.key.1234", appPageUrl = "https://x.supabase.co/functions/v1/app", liveRefresh = true, autoStart = true }));
        Assert.True(s.GetProperty("ok").GetBoolean(), s.ToString()); Assert.Equal("04:05", _cfg.SyncTime); Assert.Equal(45, _cfg.RetentionDays); Assert.Equal("local", _cfg.Mode); Assert.Equal("https://x.supabase.co", _cfg.CloudUrl); Assert.True(_cfg.LiveRefresh); Assert.True(_cfg.AutoStart);
        Assert.Equal("mir", _sec.MirrorUser); Assert.Equal(LocalSecrets.Sha256Hex("secret-pw"), _sec.MirrorHash); Assert.Contains("savesecrets", _host.Calls);
        var st = await (await Call("GET", "state", t)).Content.ReadAsStringAsync(); Assert.DoesNotContain("secret-pw", st); Assert.DoesNotContain(_sec.MirrorHash, st); Assert.DoesNotContain(_sec.JwtSecret, st); Assert.DoesNotContain("eyJanonanonanonanon", st);
        var sj = JsonDocument.Parse(st).RootElement.GetProperty("cfg"); Assert.True(sj.GetProperty("mirrorPwSet").GetBoolean()); Assert.Equal("…1234", sj.GetProperty("cloudAnonLast4").GetString());
        var cfgFile = await File.ReadAllTextAsync(_cfg.Path); Assert.Contains("04:05", cfgFile); Assert.DoesNotContain("secret-pw", cfgFile); Assert.DoesNotContain(_sec.MirrorHash, cfgFile);
        // (0.5.0) «تحديث النسخة تلقائياً»: مفتوح افتراضياً، المفتاح للواجهة autoUpdateOnStart زي ما هو وفي الملف autoUpdate، بيتحفظ من الصفحة وبيرجع في state.cfg، وupdate موجود في state
        Assert.True(sj.GetProperty("autoUpdateOnStart").GetBoolean()); Assert.True((await J(await Call("POST", "settings", t, new { autoUpdateOnStart = false }))).GetProperty("ok").GetBoolean()); Assert.False(_cfg.AutoUpdate); Assert.Contains("autoUpdate\": false", await File.ReadAllTextAsync(_cfg.Path));
        var st2 = await J(await Call("GET", "state", t)); Assert.False(st2.GetProperty("cfg").GetProperty("autoUpdateOnStart").GetBoolean()); Assert.Equal(MirrorConfig.Version, st2.GetProperty("update").GetProperty("ver").GetString()); Assert.Contains(_log, l => l.Contains("تحديث النسخة تلقائياً اتقفل"));
        Assert.False((await J(await Call("POST", "settings", t, new { syncTime = "25:99" }))).GetProperty("ok").GetBoolean()); Assert.Equal("04:05", _cfg.SyncTime);
        string B64(string x) => Convert.ToBase64String(Encoding.UTF8.GetBytes(x)).TrimEnd('=');
        Assert.False((await J(await Call("POST", "settings", t, new { cloudAnon = B64("{\"alg\":\"HS256\"}") + "." + B64("{\"role\":\"service_role\"}") + ".sig" }))).GetProperty("ok").GetBoolean()); Assert.Equal("eyJanonanonanonanon.key.1234", _cfg.CloudAnon);
        Assert.False((await J(await Call("POST", "settings", t, new { cloudUrl = "http://x.example" }))).GetProperty("ok").GetBoolean());
        Assert.False((await J(await Call("POST", "settings", t, new { mode = "weird" }))).GetProperty("ok").GetBoolean());
        // السجل من غير رموز ولا هاشات
        var lg = await J(await Call("GET", "log?n=50", t)); var all = string.Join("\n", lg.GetProperty("lines").EnumerateArray().Select(x => x.GetString())); Assert.Contains("البرنامج اشتغل", all); Assert.DoesNotContain("eyJhbGci", all); Assert.DoesNotContain(new string('a', 64), all);
    }

    [Fact]
    public async Task RestoreNeedsPreviewThenOneTimeConfirmation()
    {
        var t = Tok("admin");
        Assert.Equal(HttpStatusCode.BadRequest, (await Call("POST", "restore", t, new { file = "../secrets.dat" })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await Call("POST", "restore", t, new { file = "smp_2030-01-01.dump" })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await Call("POST", "restore/apply", t, new { file = "smp_2026-12-25.dump", confirm = "guess" })).StatusCode);
        Assert.Empty(_host.Calls);
        var p = await J(await Call("POST", "restore", t, new { file = "smp_2026-12-25.dump" })); Assert.True(p.GetProperty("ok").GetBoolean()); Assert.Equal(7, p.GetProperty("tables").GetInt32()); Assert.Equal(1200, p.GetProperty("rows").GetInt64());
        var confirm = p.GetProperty("confirm").GetString()!; Assert.Equal("preview:smp_2026-12-25.dump", Assert.Single(_host.Calls));
        Assert.Equal(HttpStatusCode.BadRequest, (await Call("POST", "restore/apply", t, new { file = "smp_2026-12-24.dump", confirm })).StatusCode);   // ملف تاني غير اللي اتعاين ⇒ لأ، والرمز اتحرق
        Assert.Equal(HttpStatusCode.BadRequest, (await Call("POST", "restore/apply", t, new { file = "smp_2026-12-25.dump", confirm })).StatusCode);
        Assert.DoesNotContain("apply", _host.Calls);
        p = await J(await Call("POST", "restore", t, new { file = "smp_2026-12-25.dump" })); confirm = p.GetProperty("confirm").GetString()!;
        var a = await J(await Call("POST", "restore/apply", t, new { file = "smp_2026-12-25.dump", confirm })); Assert.True(a.GetProperty("ok").GetBoolean()); Assert.Contains("apply", _host.Calls);
        Assert.Equal(HttpStatusCode.BadRequest, (await Call("POST", "restore/apply", t, new { file = "smp_2026-12-25.dump", confirm })).StatusCode);   // مرة واحدة بس
        _host.PreviewOk = false; Assert.False((await J(await Call("POST", "restore", t, new { file = "smp_2026-12-24.dump" }))).GetProperty("ok").GetBoolean());
    }

    [Fact]
    public async Task WithoutAHostActionsSay503ButStateAndSettingsWork()
    {
        var cfg = MirrorConfig.Load(Path.Combine(_dir, "m2.json")); cfg.Port = Free(); cfg.PostgrestPort = 1; cfg.AppHtmlPath = _cfg.AppHtmlR;
        await using var gw = new Gateway(cfg, _sec, () => new GatewayState(), _ => { }, null, null, _ => Task.FromResult<bool?>(true)); await gw.StartAsync();
        var t = Tok("admin"); var me = "http://127.0.0.1:" + cfg.Port;
        async Task<HttpStatusCode> P(string op) { var m = new HttpRequestMessage(HttpMethod.Post, me + "/_mirror/admin/" + op) { Content = new StringContent("{}", Encoding.UTF8, "application/json") }; m.Headers.TryAddWithoutValidation(AdminApi.Header, AdminApi.HeaderValue); m.Headers.TryAddWithoutValidation("Authorization", "Bearer " + t); return (await _http.SendAsync(m)).StatusCode; }
        Assert.Equal(HttpStatusCode.ServiceUnavailable, await P("sync")); Assert.Equal(HttpStatusCode.ServiceUnavailable, await P("restore"));
        var g = new HttpRequestMessage(HttpMethod.Get, me + "/_mirror/admin/state"); g.Headers.TryAddWithoutValidation("Authorization", "Bearer " + t);
        var j = await J(await _http.SendAsync(g)); Assert.False(j.GetProperty("host").GetBoolean()); Assert.Equal(HttpStatusCode.OK, await P("settings"));
    }

    [Fact]
    public void ScrubHidesTokensAndHashes()
    {
        Assert.Equal("رمز … اتجدد", AdminApi.Scrub("رمز eyJhbGciOiJIUzI1NiJ9.eyJhIjoxfQ.c2lnbmF0dXJl اتجدد"));
        Assert.Equal("هاش …", AdminApi.Scrub("هاش " + new string('b', 64)));
        Assert.Equal("المزامنة ✓ بذرة 12 صف", AdminApi.Scrub("المزامنة ✓ بذرة 12 صف"));
    }
    [Fact]
    public async Task OpsRoutesAreAdminOnlyWriteOnlyAndValidated()
    {
        // (0.3.9) عامل العمليات: الحالة (مقفول افتراضياً) · الإعدادات بأنواع معروفة بس · الأسرار write-only (anon مرفوض · service_role ⇒ «محفوظ ✓» وآخر 4 بس) · موظف ⇒ 403
        Assert.Equal(HttpStatusCode.Forbidden, (await Call("POST", "ops/state", Tok("umrah"))).StatusCode);
        var st = await J(await Call("POST", "ops/state", Tok("admin"))); var ops = st.GetProperty("ops"); Assert.True(ops.GetProperty("on").GetBoolean()); Assert.True(ops.GetProperty("bank").GetBoolean()); Assert.Equal(4, ops.GetProperty("kinds").GetArrayLength()); Assert.False(ops.GetProperty("runtime").GetProperty("ready").GetBoolean()); Assert.False(ops.GetProperty("secrets").GetProperty("sbReady").GetBoolean());
        Assert.False((await J(await Call("POST", "ops/settings", Tok("admin"), new { kinds = new[] { "balance", "nuke" } }))).GetProperty("ok").GetBoolean());
        var r = await J(await Call("POST", "ops/settings", Tok("admin"), new { on = true, kinds = new[] { "balance", "probe" }, backup = true, backupTime = "03:40", vars = new Dictionary<string, string> { ["BM_WAIT_MAX"] = "240", ["PATH"] = "x" } })); Assert.True(r.GetProperty("ok").GetBoolean());
        Assert.True(_cfg.OpsWorker); Assert.Equal("balance,probe", _cfg.OpsKinds); Assert.True(_cfg.OpsBackup); Assert.Equal(new[] { "BM_WAIT_MAX" }, _cfg.OpsVars.Keys.ToArray()); Assert.Equal("unset", r.GetProperty("ops").GetProperty("why").GetString()); Assert.False(_cfg.OpsBank);   // (0.4.4) البنوك من غير مفتاح ⇒ الشرط اللي بعده (السحابة مش متضبّطة)
        var anon = LocalJwt.Sign("s", "anon", TimeSpan.FromDays(1)); var svc = LocalJwt.Sign("s", "service_role", TimeSpan.FromDays(1));
        Assert.False((await J(await Call("POST", "ops/secrets", Tok("admin"), new { sbKey = anon }))).GetProperty("ok").GetBoolean());
        var sr = await J(await Call("POST", "ops/secrets", Tok("admin"), new { sbKey = svc, backupPass = "strong-pass-word" })); Assert.True(sr.GetProperty("ok").GetBoolean()); Assert.Equal("محفوظ ✓", sr.GetProperty("msg").GetString()); Assert.Equal("••••" + svc[^4..], sr.GetProperty("secrets").GetProperty("sbKey").GetString());
        var txt = await (await Call("POST", "ops/state", Tok("admin"))).Content.ReadAsStringAsync(); Assert.DoesNotContain(svc[..30], txt); Assert.DoesNotContain("strong-pass-word", txt); Assert.True(File.Exists(Path.Combine(_dir, "ops_secrets.dat")));
        Assert.Equal("unset", (await J(await Call("POST", "ops/state", Tok("admin")))).GetProperty("ops").GetProperty("why").GetString());
        Assert.False((await J(await Call("POST", "ops/run", Tok("admin"), new { which = "probe" }))).GetProperty("ok").GetBoolean());   // بيئة التشغيل مش جاهزة
        Assert.False((await J(await Call("POST", "ops/bridge/install", Tok("admin"), new { version = "2.321.0", sha256 = "", token = "x" }))).GetProperty("ok").GetBoolean());
        Assert.False((await J(await Call("POST", "ops/nope", Tok("admin")))).GetProperty("ok").GetBoolean());
        Assert.Contains(_log, l => l.Contains("أنواع عامل العمليات")); Assert.DoesNotContain(_log, l => l.Contains(svc[..30]));
    }
    [Fact]
    public async Task PanelAndAppUpdateAreAdminOnly()
    {
        foreach (var op in new[] { "panel", "appupdate/check", "appupdate/run" }) { Assert.Equal(HttpStatusCode.Forbidden, (await Call("POST", op, Tok("umrah"))).StatusCode); Assert.Equal(HttpStatusCode.Unauthorized, (await Call("POST", op, null)).StatusCode); Assert.Equal(HttpStatusCode.Forbidden, (await Call("POST", op, Tok("admin"), csrf: false)).StatusCode); }
        Assert.Empty(_host.Calls); var t = Tok("admin");
        Assert.True((await J(await Call("POST", "panel", t))).GetProperty("ok").GetBoolean()); var c = await J(await Call("POST", "appupdate/check", t)); Assert.True(c.GetProperty("newer").GetBoolean()); await Call("POST", "appupdate/run", t);
        Assert.Equal(new[] { "panel", "appupdate:False", "appupdate:True" }, _host.Calls);
    }
}
