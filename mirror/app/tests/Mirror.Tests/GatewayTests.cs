// البوابة: مين يدخل ومين يترفض — PostgREST وهمي بيسجّل كل طلب وصله (المرفوض لازم ما يوصلوش خالص) + قفل الصلاحيات على Postgres حقيقي
using System.Net;
using System.Text;
using Mirror;
using Npgsql;
using Xunit;

[Collection("db")]
public sealed class GatewayTests : IAsyncLifetime
{
    readonly string _dir = Path.Combine(Path.GetTempPath(), "gwt" + Guid.NewGuid().ToString("N")); readonly HttpListener _up = new(); readonly List<(string path, string auth, string apikey)> _seen = new();
    readonly HttpClient _http = new(new HttpClientHandler { AllowAutoRedirect = false, UseProxy = false }); LocalSecrets _sec = null!; MirrorConfig _cfg = null!; Gateway _gw = null!; readonly GatewayState _state = new(); string Me => "http://127.0.0.1:" + _cfg.Port;

    public async Task InitializeAsync()
    {
        Directory.CreateDirectory(_dir); var html = Path.Combine(_dir, "p.html"); await File.WriteAllTextAsync(html, "<title>x</title>");
        var up = Free(); _up.Prefixes.Add($"http://127.0.0.1:{up}/"); _up.Start(); _ = Task.Run(Serve);
        _sec = LocalSecrets.LoadOrCreate(Path.Combine(_dir, "s.dat"), new PlainFileProtector());
        _cfg = new MirrorConfig { Port = Free(), PostgrestPort = up, AppHtmlPath = html }; _gw = new Gateway(_cfg, _sec, () => _state, _ => { }); await _gw.StartAsync();
    }
    static int Free() { var l = new System.Net.Sockets.TcpListener(IPAddress.Loopback, 0); l.Start(); var p = ((IPEndPoint)l.LocalEndpoint).Port; l.Stop(); return p; }   // من النظام (رقم ثابت ممكن يكون ماسكه اتصال خارج)
    async Task Serve() { while (true) { HttpListenerContext c; try { c = await _up.GetContextAsync(); } catch { return; } lock (_seen) _seen.Add((c.Request.RawUrl!, c.Request.Headers["Authorization"] ?? "", c.Request.Headers["apikey"] ?? "")); c.Response.Headers["Access-Control-Allow-Origin"] = "*"; c.Response.OutputStream.Write("1"u8); c.Response.Close(); } }
    public async Task DisposeAsync() { await _gw.DisposeAsync(); _up.Close(); _http.Dispose(); Directory.Delete(_dir, true); }

    async Task<HttpResponseMessage> Send(string method, string path, string? tok = null, params (string k, string v)[] hs)
    {
        var m = new HttpRequestMessage(new HttpMethod(method), Me + path); if (method == "POST") m.Content = new StringContent("{}", Encoding.UTF8, "text/plain");
        if (tok != null) m.Headers.TryAddWithoutValidation("Authorization", "Bearer " + tok); foreach (var (k, v) in hs) if (k == "Host") m.Headers.Host = v; else m.Headers.TryAddWithoutValidation(k, v);
        return await _http.SendAsync(m);
    }
    string Tok(string role = "authenticated", int sec = 600, string? key = null) => LocalJwt.Sign(key ?? _sec.JwtSecret, role, TimeSpan.FromSeconds(sec), new Dictionary<string, object> { ["app_user"] = "u" });
    static string NoExp(string secret) { string B(string s) => Convert.ToBase64String(Encoding.UTF8.GetBytes(s)).TrimEnd('=').Replace('+', '-').Replace('/', '_'); return LocalJwt.Resign(secret, B("{\"alg\":\"HS256\"}") + "." + B("{\"role\":\"authenticated\"}") + ".x"); }

    [Fact]
    public async Task RestNeedsLiveLocallySignedUserToken()
    {
        var good = Tok(); var none = good[..(good.LastIndexOf('.') + 1)];
        foreach (var t in new[] { null, Gateway.AnonKey(_sec), Tok(sec: -5), Tok(key: new string('k', 64)), Tok(key: _sec.GatewaySecret), Tok("service_role"), Tok("mirror"), Tok("postgres"), NoExp(_sec.JwtSecret), none, good[..^3] + "AAA", "a.b.c", "zz", "" })
            foreach (var (m, p) in new[] { ("POST", "/rest/v1/rpc/demo_phone"), ("GET", "/rest/v1/rpc/demo_phone?p_id=7"), ("GET", "/rest/v1/demo_people"), ("GET", "/rest/v1/") })
                Assert.Equal(HttpStatusCode.Unauthorized, (await Send(m, p, t)).StatusCode);
        Assert.Empty(_seen);
        Assert.Equal(HttpStatusCode.OK, (await Send("POST", "/rest/v1/rpc/demo_phone", good, ("apikey", "x"))).StatusCode);
        var (path, auth, key) = Assert.Single(_seen); Assert.Equal("/rpc/demo_phone", path); Assert.Equal("", key);
        // PostgREST ما بيشوفش غير توقيع سر البوابة — بنفس المحتوى
        var up = auth["Bearer ".Length..]; Assert.False(LocalJwt.Verify(_sec.JwtSecret, up, out _)); Assert.True(LocalJwt.Verify(_sec.GatewaySecret, up, out var pl)); Assert.Equal("u", pl.GetProperty("app_user").GetString());
    }

    [Fact]
    public async Task PreLoginListOnlyIsOpen()
    {
        var anon = Gateway.AnonKey(_sec);
        foreach (var f in Gateway.PreLogin) Assert.Equal(HttpStatusCode.OK, (await Send("POST", "/rest/v1/rpc/" + f, anon)).StatusCode);
        Assert.All(_seen, s => { Assert.True(LocalJwt.Verify(_sec.GatewaySecret, s.auth["Bearer ".Length..], out var p)); Assert.Equal("anon", p.GetProperty("role").GetString()); }); _seen.Clear();
        foreach (var p in new[] { "rpc/app_login2", "rpc/app_login/", "rpc/app_login%3Fa", "rpc/app_login%2Fx", "rpc/APP_LOGIN", "app_login", "rpc//app_login" }) Assert.Equal(HttpStatusCode.Unauthorized, (await Send("POST", "/rest/v1/" + p, anon)).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await Send("GET", "/rest/v1/rpc/app_login", anon)).StatusCode); Assert.Empty(_seen);
    }

    [Fact]
    public async Task ForeignSitesAreRefusedBeforeAnythingRuns()
    {
        var t = Tok(); var bad = new[] { ("Origin", "https://evil.example"), ("Origin", "null"), ("Origin", "http://127.0.0.1:1"), ("Origin", "https://127.0.0.1:" + _cfg.Port), ("Origin", "http://127.0.0.1:" + _cfg.Port + ".evil.example"), ("Sec-Fetch-Site", "cross-site"), ("Sec-Fetch-Site", "same-site"), ("Host", "127.0.0.1:1"), ("Host", "127.0.0.1"), ("Host", "evil.example:" + _cfg.Port) };
        foreach (var h in bad) foreach (var (m, p) in new[] { ("OPTIONS", "/rest/v1/rpc/demo_phone"), ("POST", "/rest/v1/rpc/demo_phone"), ("GET", "/rest/v1/demo_people"), ("POST", "/rest/v1/rpc/app_login"), ("GET", "/"), ("GET", "/_mirror/status"), ("POST", "/functions/v1/x"), ("GET", "/vendor/x") })
            { var r = await Send(m, p, t, h); Assert.Equal(HttpStatusCode.Forbidden, r.StatusCode); Assert.False(r.Headers.Contains("Access-Control-Allow-Origin")); }
        Assert.Empty(_seen);
        var ok = await Send("POST", "/rest/v1/rpc/demo_phone", t, ("Origin", Me), ("Sec-Fetch-Site", "same-origin")); Assert.Equal(HttpStatusCode.OK, ok.StatusCode); Assert.Equal(Me, ok.Headers.GetValues("Access-Control-Allow-Origin").Single());
        Assert.False((await Send("GET", "/")).Headers.Contains("Access-Control-Allow-Origin"));
        var lh = await Send("GET", "/", null, ("Host", "localhost:" + _cfg.Port)); Assert.Equal(HttpStatusCode.Redirect, lh.StatusCode); Assert.Equal(Me + "/", lh.Headers.Location!.ToString());
    }

    [Fact]
    public void PostgrestHasNoAnonymousRoleAndItsOwnSecret()
    {
        var c = PostgrestService.Conf(_cfg, "p", _sec.GatewaySecret); Assert.DoesNotContain("db-anon-role", c); Assert.Contains(_sec.GatewaySecret, c); Assert.NotEqual(_sec.GatewaySecret, _sec.JwtSecret);
    }

    static string DbDir([System.Runtime.CompilerServices.CallerFilePath] string f = "") => Path.GetFullPath(Path.Combine(Path.GetDirectoryName(f)!, "..", "..", ".."));   // mirror/ (جواه db/)
    [SkippableFact]
    public async Task LockdownDeniesUnknownAndFollowsCloudRights()
    {
        var conn = Environment.GetEnvironmentVariable("SMM_TEST_CONN"); Skip.If(conn == null, "SMM_TEST_CONN مش متضبّط");
        await using var c = new NpgsqlConnection(conn); await c.OpenAsync();
        async Task X(string s) => await new NpgsqlCommand(s, c).ExecuteNonQueryAsync(); async Task<bool> Q(string s) => (bool)(await new NpgsqlCommand("select " + s, c).ExecuteScalarAsync())!;
        var clean = "drop view if exists public.lk_v; drop table if exists public.lk_t cascade; drop function if exists public.lk_a(), public.lk_b(), public.lk_c(), public.app_login(text, text); delete from mirror.acl;";
        await DbInit.LockdownAsync(conn!, DbDir());
        await X(clean + "create function public.lk_a() returns int language sql as 'select 1'; create function public.lk_b() returns int language sql as 'select 1'; create function public.app_login(text, text) returns int language sql as 'select 1'; create table public.lk_t (a int); create view public.lk_v as select * from public.lk_t;");
        string F(string r, string f) => $"has_function_privilege('{r}', 'public.{f}', 'EXECUTE')";
        Assert.False(await Q(F("authenticated", "lk_a()")));   // جديدة ⇒ بتتولد مقفولة حتى قبل ما القفل يتنادى
        await X("grant execute on function public.lk_a(), public.lk_b() to public, anon, authenticated; grant all on public.lk_t, public.lk_v to anon, authenticated;");
        await DbInit.LockdownAsync(conn!, DbDir());
        foreach (var r in new[] { "anon", "authenticated" }) { Assert.False(await Q(F(r, "lk_a()"))); Assert.False(await Q($"has_table_privilege('{r}', 'public.lk_t', 'SELECT')")); }
        Assert.True(await Q(F("anon", "app_login(text, text)"))); Assert.False(await Q(F("authenticated", "app_login(text, text)")));
        await X("insert into mirror.acl values ('f:lk_a()', '{\"authenticated\": [\"EXECUTE\"], \"anon\": [\"EXECUTE\"]}'), ('f:app_login(text,text)', '{\"anon\": [\"EXECUTE\"]}'), ('t:lk_t', '{\"authenticated\": [\"SELECT\", \"TRUNCATE\"]}'), ('t:lk_v', '{\"authenticated\": [\"SELECT\"], \"inv\": true}');");
        await DbInit.LockdownAsync(conn!, DbDir()); await DbInit.LockdownAsync(conn!, DbDir());
        Assert.True(await Q(F("authenticated", "lk_a()"))); Assert.False(await Q(F("anon", "lk_a()"))); Assert.False(await Q(F("authenticated", "lk_b()"))); Assert.True(await Q(F("anon", "app_login(text, text)")));
        Assert.True(await Q("has_table_privilege('authenticated', 'public.lk_t', 'SELECT')")); Assert.False(await Q("has_table_privilege('authenticated', 'public.lk_t', 'TRUNCATE')")); Assert.True(await Q("(select reloptions::text like '%security_invoker=true%' from pg_class where relname = 'lk_v')"));
        await X("update mirror.acl set priv = '{\"authenticated\": [\"SELECT\"]}' where obj = 't:lk_v'; delete from mirror.acl where obj = 'f:lk_a()'"); await DbInit.LockdownAsync(conn!, DbDir());
        Assert.False(await Q(F("authenticated", "lk_a()"))); Assert.False(await Q("has_table_privilege('authenticated', 'public.lk_v', 'SELECT')")); await X(clean);
    }

    [Fact]
    public async Task CloudDownAndNoInternetAreToldApart()
    {   // (0.3.4) السحابة واقعة والنت شغال ≠ مفيش نت: الحالة في /_mirror/status والرسالة على خدمات السحابة بتقول السبب الصح — والاتنين بيقفلوا /functions/v1 (503)
        static async Task<System.Text.Json.JsonElement> J(HttpResponseMessage r) => System.Text.Json.JsonDocument.Parse(await r.Content.ReadAsStringAsync()).RootElement;
        _cfg.CloudUrl = "https://example.invalid"; _state.Online = false; _state.Net = NetState.CloudDown; _state.NetWhy = "rest 503";
        var st = await J(await Send("GET", "/_mirror/status")); Assert.Equal("cloud_down", st.GetProperty("net").GetString()); Assert.Contains("مش بترد", st.GetProperty("netText").GetString()); Assert.Equal("rest 503", st.GetProperty("netWhy").GetString());
        var r = await Send("POST", "/functions/v1/tg", Tok()); Assert.Equal(503, (int)r.StatusCode); var b = await J(r); Assert.Equal("cloud_down", b.GetProperty("net").GetString()); Assert.Contains("السحابة لا تستجيب", b.GetProperty("msg").GetString()); Assert.False(b.GetProperty("emergency").GetBoolean());   // (0.3.6) فصحى + من غير Emergency ⇒ emergency=false
        _state.Net = NetState.NoInternet; r = await Send("POST", "/functions/v1/tg", Tok()); Assert.Equal(503, (int)r.StatusCode); b = await J(r); Assert.Equal("no_internet", b.GetProperty("net").GetString()); Assert.Contains("يلزم الاتصال بالإنترنت", b.GetProperty("msg").GetString());
        Assert.True((await J(await Send("GET", "/functions/v1/app?v=1"))).GetProperty("local").GetBoolean());   // رقم الإصدار من الملف المحلي في الحالتين
        _state.Net = NetState.Ok; _state.Online = true; Assert.Equal("ok", (await J(await Send("GET", "/_mirror/status"))).GetProperty("net").GetString());
        _cfg.CloudUrl = "";
    }
    [Fact]
    public async Task StatusTellsAboutNewerWindowsBuild()
    {   // (0.4.1) update {ver, newer, checked, updated} في /_mirror/status — الصفحة (local.js) بتعرض الشريط للمدير منه
        static async Task<System.Text.Json.JsonElement> J(HttpResponseMessage r) => System.Text.Json.JsonDocument.Parse(await r.Content.ReadAsStringAsync()).RootElement;
        var u = (await J(await Send("GET", "/_mirror/status"))).GetProperty("update"); Assert.Equal(MirrorConfig.Version, u.GetProperty("ver").GetString()); Assert.Equal(System.Text.Json.JsonValueKind.Null, u.GetProperty("newer").ValueKind); Assert.Equal(System.Text.Json.JsonValueKind.Null, u.GetProperty("updated").ValueKind);
        _state.UpdateNewer = "9.9.9"; _state.UpdateChecked = "2026-12-27 10:00"; _state.UpdatedTo = "0.4.1";
        u = (await J(await Send("GET", "/_mirror/status"))).GetProperty("update"); Assert.Equal("9.9.9", u.GetProperty("newer").GetString()); Assert.Equal("2026-12-27 10:00", u.GetProperty("checked").GetString()); Assert.Equal("0.4.1", u.GetProperty("updated").GetString());
        _state.UpdateNewer = _state.UpdateChecked = _state.UpdatedTo = "";
    }
}
