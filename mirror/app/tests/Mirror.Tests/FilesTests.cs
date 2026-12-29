// (0.4.3) المرفقات (Files.cs / FilesHttp.cs) على سحابة وهمية (mirror_login · mirror_files · msgf/mf) وPostgREST وهمي — والشرط الحي على Postgres حقيقي لو SMM_FILES_REAL متضبّط (tools/mfiles_pg/e2e.sh)
using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Mirror;
using Xunit;

public sealed class FilesTests : IDisposable
{
    readonly string _dir = Path.Combine(Path.GetTempPath(), "mf" + Guid.NewGuid().ToString("N")); readonly List<string> _log = new(); readonly GatewayState _st = new() { Net = NetState.Ok, Online = true, LastSync = "1" };
    readonly MirrorConfig _cfg; readonly LocalSecrets _sec; readonly Cloud _c = new();
    public FilesTests() { Directory.CreateDirectory(_dir); _cfg = MirrorConfig.Load(Path.Combine(_dir, "mirror.json")); _cfg.CloudUrl = "https://cloud.test"; _cfg.CloudAnon = "anon-key"; _cfg.BackupDir = Path.Combine(_dir, "bk"); _cfg.FilesMinFreeMb = 0; _sec = LocalSecrets.LoadOrCreate(Path.Combine(_dir, "s.dat"), new PlainFileProtector()); _sec.MirrorUser = "mir"; _sec.MirrorHash = new string('a', 64); }
    public void Dispose() { try { Directory.Delete(_dir, true); } catch { } }
    FileMirror New() => new(_cfg, _sec, () => _st, s => { lock (_log) _log.Add(s); }, null, _c);
    static string Md5(byte[] b) => Convert.ToHexString(MD5.HashData(b)).ToLowerInvariant();
    static byte[] Pdf(int n, byte seed = 1) { var b = new byte[n]; Array.Fill(b, seed); Encoding.ASCII.GetBytes("%PDF-1.7\n").CopyTo(b, 0); return b; }
    static JsonElement J(object o) => JsonSerializer.Deserialize<JsonElement>(JsonSerializer.Serialize(o));

    sealed class Cloud : HttpMessageHandler
    {
        public readonly SortedDictionary<string, (byte[] body, string v)> F = new(StringComparer.Ordinal); public readonly List<string> Gets = new(); public int Lists, Now, Peak;
        public bool NoList, NoMf, Off, LoginFail; public int Page = 2; public Func<string, HttpResponseMessage?>? Mf; public string[] Bk = FileMirror.Buckets; public Func<string>? MovedH; public string Pol = "((bucket_id = 'gl-att'::text) AND true)"; public int Delay;
        public void Put(string k, byte[] b) => F[k] = (b, Md5(b));
        string H() => MovedH?.Invoke() ?? Md5(Encoding.UTF8.GetBytes(string.Join(",", F.Select(x => x.Key + x.Value.v)) + Pol + string.Join(",", Bk)));
        static HttpResponseMessage Js(object? o, int s = 200) => new((HttpStatusCode)s) { Content = new StringContent(o as string ?? JsonSerializer.Serialize(o), Encoding.UTF8, "application/json") };
        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage req, CancellationToken ct)
        {
            var u = req.RequestUri!; var p = u.AbsolutePath;
            if (p.EndsWith("/rpc/mirror_login")) return Js(LoginFail ? "{\"success\":false}" : "{\"success\":true,\"token\":\"" + LocalJwt.Sign("s", "mirror", TimeSpan.FromHours(8)) + "\"}");
            if (p.EndsWith("/rpc/mirror_files"))
            {
                Lists++; if (NoList) return Js(new { code = "PGRST202", message = "no function" }, 404); if (Off) return Js(new { off = true });
                var a = JsonDocument.Parse(await req.Content!.ReadAsStringAsync(ct)).RootElement; var after = a.GetProperty("p_after").GetString()!; if (after == "" && a.GetProperty("p_known").GetString() == H()) return Js(new { same = true, h = H() });
                var L = F.Where(x => Bk.Contains(x.Key[..x.Key.IndexOf('/')])).ToList(); var rows = L.Where(x => string.CompareOrdinal(x.Key, after) > 0).ToList(); var pg = rows.Take(Page).ToList();
                return Js(new { h = H(), n = L.Count, bytes = 0, bk = Bk, pol = Pol, pub = new[] { "logos" }, rows = pg.Select(x => new object[] { x.Key[..x.Key.IndexOf('/')], x.Key[(x.Key.IndexOf('/') + 1)..], x.Value.body.Length, x.Value.v, 1 }), next = rows.Count > Page ? pg[^1].Key : null });
            }
            if (p.EndsWith("/msgf/mf"))
            {
                Assert.StartsWith("eyJ", req.Headers.Authorization!.Parameter); var q = System.Web.HttpUtility.ParseQueryString(u.Query); var k = q["b"] + "/" + q["p"]; lock (Gets) { Gets.Add(k); Peak = Math.Max(Peak, ++Now); }
                try
                {
                    if (Delay > 0) await Task.Delay(Delay, ct); if (NoMf) return Js(new { ok = false, error = "id" }, 400); if (Mf?.Invoke(k) is { } x) return x; if (!F.TryGetValue(k, out var f)) return Js(new { ok = false, mf = true, error = "غير موجود" }, 404);
                    var r = new HttpResponseMessage(HttpStatusCode.OK) { Content = new ByteArrayContent(f.body) }; r.Headers.Add("X-Mf-Size", f.body.Length.ToString()); r.Headers.Add("X-Mf-V", f.v); return r;
                }
                finally { lock (Gets) Now--; }
            }
            throw new Exception("نداء غير متوقع " + p);
        }
        public static HttpResponseMessage Raw(byte[] b, long size, string v) { var r = new HttpResponseMessage(HttpStatusCode.OK) { Content = new ByteArrayContent(b) }; r.Headers.Add("X-Mf-Size", size.ToString()); r.Headers.Add("X-Mf-V", v); return r; }
    }
    /// <summary>تيار بيتقطع في النص</summary>
    sealed class Cut : Stream { int _n = 1000; public override int Read(byte[] b, int o, int c) { if (_n <= 0) throw new IOException("اتقطع"); var k = Math.Min(c, _n); _n -= k; return k; } public override bool CanRead => true; public override bool CanSeek => false; public override bool CanWrite => false; public override long Length => throw new NotSupportedException(); public override long Position { get => 0; set { } } public override void Flush() { } public override long Seek(long o, SeekOrigin s) => 0; public override void SetLength(long v) { } public override void Write(byte[] b, int o, int c) { } }

    [Fact]
    public async Task DownloadsAllThenSameThenOnlyTheNew()
    {
        for (int i = 0; i < 7; i++) _c.Put("gl-att/E1/" + i + ".pdf", Pdf(2000 + i)); _c.Put("bk-att/t/a.jpg", Pdf(900)); _c.Put("logos/x.png", Pdf(50)); _c.Delay = 20;
        using var f = New(); Assert.False(f.Serving); Assert.True(f.Due(DateTime.UtcNow)); Assert.Equal("", await f.RunAsync(false)); Assert.True(f.Serving); Assert.InRange(_c.Peak, 2, FileMirror.Parallel);
        var s = J(f.Status()); Assert.Equal(9, s.GetProperty("have").GetInt32()); Assert.Equal(0, s.GetProperty("missing").GetInt32()); Assert.Equal(9, _c.Gets.Count); Assert.False(f.Due(DateTime.UtcNow));
        var (st, p) = f.Find("gl-att", "E1/3.pdf"); Assert.Equal(FileMirror.Found.File, st); Assert.Equal(Pdf(2003), File.ReadAllBytes(p));
        // أسماء آمنة لويندوز ومن غير الاسم الأصلي، ومفيش بقايا
        var files = Directory.GetFiles(f.Root, "*", SearchOption.AllDirectories).Select(x => Path.GetRelativePath(f.Root, x).Replace('\\', '/')).Where(x => x != "index.json").ToList(); Assert.Equal(9, files.Count); Assert.All(files, x => Assert.Matches(@"^[a-z-]+/[0-9a-f]{2}/[0-9a-f]{32}-[0-9a-f]{8}\.bin$", x));
        _st.LastSync = "2"; Assert.True(f.Due(DateTime.UtcNow)); Assert.Equal("", await f.RunAsync(false)); Assert.Equal(9, _c.Gets.Count);   // {same}
        // تشغيل جديد: الفهرس من القرص، وملف جديد + ملف اتغيّر بس
        _c.Put("gl-att/E2/n.pdf", Pdf(10)); _c.Put("gl-att/E1/0.pdf", Pdf(77, 9)); using var g = New(); Assert.True(g.Serving); await g.RunAsync(false); Assert.Equal(new[] { "gl-att/E1/0.pdf", "gl-att/E2/n.pdf" }, _c.Gets.Skip(9).OrderBy(x => x)); Assert.Equal(Pdf(77, 9), File.ReadAllBytes(g.Find("gl-att", "E1/0.pdf").path));
        // الفهرس ضاع ⇒ القايمة من جديد، والملفات الموجودة ما بتنزلش تاني
        File.Delete(Path.Combine(g.Root, "index.json")); using var h = New(); Assert.False(h.Serving); await h.RunAsync(false); Assert.Equal(11, _c.Gets.Count); Assert.Equal(10, J(h.Status()).GetProperty("have").GetInt32());
        Assert.DoesNotContain(_log, l => l.Contains("E1") || l.Contains(".pdf") || l.Contains("cloud.test"));
    }
    [Fact]
    public async Task CutOrWrongSizeNeverBecomesAFileAndResumes()
    {
        for (int i = 0; i < 4; i++) _c.Put("gl-att/" + i, Pdf(3000 + i)); var ok = _c.F["gl-att/2"];
        _c.Mf = k => k == "gl-att/0" ? Cloud.Raw(Pdf(100), 3000, _c.F[k].v) : k == "gl-att/1" ? Cloud.Raw(Pdf(9000), 3001, _c.F[k].v) : k == "gl-att/2" ? Stream(3002, ok.v) : null;
        HttpResponseMessage Stream(long n, string v) { var r = new HttpResponseMessage(HttpStatusCode.OK) { Content = new StreamContent(new Cut()) }; r.Headers.Add("X-Mf-Size", n.ToString()); r.Headers.Add("X-Mf-V", v); return r; }
        using var f = New(); Assert.Equal("partial", await f.RunAsync(false)); var s = J(f.Status()); Assert.Equal(1, s.GetProperty("have").GetInt32()); Assert.Equal(3, s.GetProperty("failed").GetInt32()); Assert.Empty(Directory.GetFiles(f.Root, "*.part", SearchOption.AllDirectories)); Assert.Equal(FileMirror.Found.Missing, f.Find("gl-att", "0").st);
        await f.RunAsync(false); await f.RunAsync(false); var n = _c.Gets.Count; await f.RunAsync(false); Assert.Equal(n, _c.Gets.Count);   // 3 محاولات في اليوم وبس
        _c.Mf = null; Assert.Equal("", await f.RunAsync(true)); Assert.Equal(4, J(f.Status()).GetProperty("have").GetInt32()); Assert.Equal(1, _c.Gets.Count(x => x == "gl-att/3"));   // الزر بيتخطى الحد، واللي نزل ما بينزلش تاني
    }
    [Fact]
    public async Task HashMismatchIsRejectedWhenTheStoreUsesMd5AndToleratedWhenItNeverDid()
    {
        _c.Put("gl-att/a", Pdf(500)); using (var f = New()) { await f.RunAsync(false); var bad = Pdf(600, 7); _c.Put("gl-att/b", Pdf(600)); _c.Mf = k => k == "gl-att/b" ? Cloud.Raw(bad, 600, _c.F[k].v) : null; Assert.Equal("partial", await f.RunAsync(true)); Assert.Equal(FileMirror.Found.Missing, f.Find("gl-att", "b").st); }
        Directory.Delete(FileMirror.RootOf(_cfg), true); _c.Mf = null; _c.F.Clear(); _c.Gets.Clear(); var x = Pdf(700); _c.F["gl-att/c"] = (x, new string('0', 32)); _c.F["gl-att/d"] = (x, new string('1', 32));
        using var g = New(); Assert.Equal("", await g.RunAsync(false)); Assert.InRange(_c.Gets.Count, 3, 4); Assert.Equal(2, J(g.Status()).GetProperty("have").GetInt32());   // نفس المحتوى مرتين ⇒ البصمة مش md5 ⇒ الحجم بيكفي
    }
    [Fact]
    public async Task AbsentFeatureIsOneLogLineAndQuiet()
    {
        _c.NoList = true; using var f = New(); Assert.Equal("absent", await f.RunAsync(false)); _st.LastSync = "9"; Assert.False(f.Due(DateTime.UtcNow)); Assert.True(f.Due(DateTime.UtcNow.AddHours(7))); await f.RunAsync(false); Assert.Single(_log, l => l.Contains("895")); Assert.False(f.Serving); Assert.Empty(_c.Gets);
        _c.NoList = false; _c.NoMf = true; for (int i = 0; i < 20; i++) _c.Put("gl-att/" + i, Pdf(100 + i)); _log.Clear(); using var g = New(); Assert.Equal("absent", await g.RunAsync(false)); await g.RunAsync(false); Assert.InRange(_c.Gets.Count, 1, 2 * FileMirror.Parallel); Assert.Single(_log, l => l.Contains("mf"));
        _c.Off = true; _log.Clear(); using var h = New(); Assert.Equal("switch-off", await h.RunAsync(false)); await h.RunAsync(false); Assert.Single(_log);
        _c.LoginFail = true; _sec.CloudToken = ""; using var k = New(); Assert.Equal("auth", await k.RunAsync(false)); Assert.False(k.Due(DateTime.UtcNow));
        _cfg.FilesSync = false; Assert.False(g.Serving); Assert.False(g.Due(DateTime.UtcNow.AddDays(1))); Assert.False(g.Kick().ok);
    }
    [Fact]
    public async Task FilesMovedFromDrive900AreMirroredLikeAnyOther()
    {
        var m = "mig900-" + new string('a', 32); var L = new[] { ("bk-att", "t/" + m + ".pdf"), ("gl-att", "JE-000001/" + m + ".jpg"), ("gl-att", "cd/AB1/" + m + ".png") }; int n = 300;
        foreach (var (b, p) in L) _c.Put(b + "/" + p, Pdf(n++)); using var f = New(); Assert.Equal("", await f.RunAsync(false)); foreach (var (b, p) in L) Assert.Equal(FileMirror.Found.File, f.Find(b, p).st);
    }
    [Fact]
    public async Task ListThatKeepsMovingStopsAfterAFewTriesThenWaitsTheNormalCycle()
    {
        for (int i = 0; i < 5; i++) _c.Put("gl-att/" + i, Pdf(100 + i)); int k = 0; _c.MovedH = () => "h" + ++k; using var f = New();
        for (int i = 0; i < FileMirror.MaxMoved; i++) { Assert.Equal("net", await f.RunAsync(false)); Assert.False(f.Due(DateTime.UtcNow)); Assert.True(f.Due(DateTime.UtcNow.AddMinutes(2))); }
        Assert.Equal("moved", await f.RunAsync(false)); Assert.False(f.Due(DateTime.UtcNow.AddMinutes(50))); Assert.True(f.Due(DateTime.UtcNow.AddMinutes(61))); Assert.Single(_log, l => l.Contains("الدورة العادية")); Assert.Empty(_c.Gets);
        _c.MovedH = null; Assert.Equal("", await f.RunAsync(false)); Assert.Equal(5, _c.Gets.Count);
    }
    [Fact]
    public async Task LimitedSyncUserHidesPrivateBucketsAndDowngradeStopsServing()
    {
        _c.Put("gl-att/a", Pdf(100)); _c.Put("bm-rcpt/r", Pdf(101)); _c.Put("msg-att/m", Pdf(102)); using var f = New(); await f.RunAsync(false); Assert.True(f.Allowed("bm-rcpt")); Assert.False(J(f.Status()).GetProperty("limited").GetBoolean());
        _c.Bk = new[] { "bk-att", "einv-att", "gl-att", "logos" }; Assert.Equal("", await f.RunAsync(false)); Assert.False(f.Allowed("bm-rcpt")); Assert.False(f.Allowed("msg-att")); Assert.True(f.Allowed("gl-att")); Assert.Equal(FileMirror.Found.Gone, f.Find("bm-rcpt", "r").st); var n = _c.Gets.Count; Assert.Null(await f.FetchNowAsync("bm-rcpt", "r", default)); await f.RunAsync(true); Assert.Equal(n, _c.Gets.Count);
        var s = J(f.Status()); Assert.True(s.GetProperty("limited").GetBoolean()); Assert.Equal(0, s.GetProperty("missing").GetInt32()); Assert.Contains(FileMirror.LimitedMsg, f.Line()); using var g = New(); Assert.False(g.Allowed("msg-att"));
    }
    [Fact]
    public async Task DeletedInCloudIsHiddenThenPurgedAfterThirtyDays()
    {
        _c.Put("gl-att/a", Pdf(100)); _c.Put("gl-att/b", Pdf(200)); using var f = New(); await f.RunAsync(false); var p = f.Find("gl-att", "a").path; _c.F.Remove("gl-att/a"); await f.RunAsync(false);
        Assert.Equal(FileMirror.Found.Gone, f.Find("gl-att", "a").st); Assert.True(File.Exists(p)); Assert.Equal(0, f.Sweep(DateTime.UtcNow.AddDays(29))); Assert.Equal(1, f.Sweep(DateTime.UtcNow.AddDays(31))); Assert.False(File.Exists(p)); Assert.Equal(FileMirror.Found.None, f.Find("gl-att", "a").st);
        _c.F.Clear(); await f.RunAsync(false); Assert.Equal(FileMirror.Found.File, f.Find("gl-att", "b").st);   // قايمة فاضية = عطل، ما نمسحش
    }
    [Fact]
    public async Task CapSpacePeakAndCircuit()
    {
        for (int i = 0; i < 14; i++) _c.Put("gl-att/" + i.ToString("00"), Pdf(1 << 20, (byte)i)); _cfg.FilesMaxMb = 2; using var f = New(); Assert.Equal("cap", await f.RunAsync(true)); Assert.Equal(2, _c.Gets.Count);
        _cfg.FilesMaxMb = 4096; Assert.Equal("peak", await f.RunAsync(false, default, new DateTime(2026, 12, 28, 14, 0, 0))); Assert.Equal(12, _c.Gets.Count); Assert.Equal("", await f.RunAsync(false, default, new DateTime(2026, 12, 28, 20, 0, 0))); Assert.Equal(14, J(f.Status()).GetProperty("have").GetInt32());
        _c.Put("gl-att/z", Pdf(100)); f.FreeBytes = () => 10; Assert.Equal("space", await f.RunAsync(true)); Assert.Equal(14, _c.Gets.Count); f.FreeBytes = null;
        for (int i = 0; i < 40; i++) _c.Put("bk-att/" + i, Pdf(100)); _c.Mf = _ => new HttpResponseMessage(HttpStatusCode.BadGateway) { Content = new StringContent("x") }; Assert.Equal("net", await f.RunAsync(true)); Assert.InRange(_c.Gets.Count - 14, FileMirror.MaxStreak, FileMirror.MaxStreak + FileMirror.Parallel);
    }
    [Fact]
    public async Task BackupCopiesOnlyNewAndRestoreFillsMissing()
    {
        for (int i = 0; i < 3; i++) _c.Put("gl-att/" + i, Pdf(100 + i)); using var f = New(); await f.RunAsync(false); Assert.Equal(3, FilesBackup.Copy(_cfg).copied); Assert.Equal(0, FilesBackup.Copy(_cfg).copied); _c.Put("gl-att/9", Pdf(9)); await f.RunAsync(false); Assert.Equal((1, 9L, 0), FilesBackup.Copy(_cfg));
        var p = f.Find("gl-att", "1").path; File.Delete(p); Assert.Equal(1, FilesBackup.Restore(_cfg)); Assert.Equal(FileMirror.Found.File, f.Find("gl-att", "1").st);
        _c.F.Remove("gl-att/2"); await f.RunAsync(false); f.Sweep(DateTime.UtcNow.AddDays(40)); await f.RunAsync(true); // الفهرس اتحفظ من غيره
        FilesBackup.Copy(_cfg); var gone = Path.Combine(_cfg.BackupDirR, FilesBackup.Dir, "gone.json"); Assert.True(File.Exists(gone)); File.WriteAllText(gone, File.ReadAllText(gone).Replace(DateTime.UtcNow.Year.ToString(), "2020")); Assert.Equal(1, FilesBackup.Copy(_cfg).pruned);
        Directory.Delete(f.Root, true); Assert.Equal(3, FilesBackup.Restore(_cfg)); using var g = New(); Assert.True(g.Serving); Assert.Equal(3, J(g.Status()).GetProperty("have").GetInt32());
    }
    [Theory]
    [InlineData("a/b.pdf", true)] [InlineData("../x", false)] [InlineData("a/../x", false)] [InlineData("a//b", false)] [InlineData("/a", false)] [InlineData("a\\..\\b", false)] [InlineData("a\0b", false)] [InlineData("a%2e%2e/b", false)] [InlineData("", false)] [InlineData("./a", false)] [InlineData("C:x", true)]
    public void CleanPath(string p, bool ok) { Assert.Equal(ok, FilesHttp.Clean(p)); if (ok) Assert.Matches(@"^gl-att.[0-9a-f]{2}.[0-9a-f]{32}-[0-9a-f]{8}\.bin$", FileMirror.NameOf("gl-att", p, "v")); Assert.Throws<ArgumentException>(() => FileMirror.NameOf("../x", p, "v")); }

    // ── البوابة ──
    static int Free() { var l = new System.Net.Sockets.TcpListener(IPAddress.Loopback, 0); l.Start(); var p = ((IPEndPoint)l.LocalEndpoint).Port; l.Stop(); return p; }
    [Fact]
    public async Task GatewayPermissionsOfflineAndOnline()
    {
        _cfg.Port = Free(); _cfg.PostgrestPort = Free(); using var rest = new HttpListener(); rest.Prefixes.Add("http://127.0.0.1:" + _cfg.PostgrestPort + "/"); rest.Start();
        _ = Task.Run(async () =>
        {
            while (true)
            {
                HttpListenerContext c; try { c = await rest.GetContextAsync(); } catch { return; }
                var tok = c.Request.Headers["Authorization"]![7..]; var good = LocalJwt.Verify(_sec.GatewaySecret, tok, out var cl); var owner = good && cl.GetProperty("app_user").GetString() == "owner"; var fn = c.Request.RawUrl!.Split('/')[^1]; string body; using (var r = new StreamReader(c.Request.InputStream)) body = r.ReadToEnd();
                var (s, j) = fn switch
                {
                    "msg_att_get_ok" or "bm_rcpt_get_ok" => owner ? (200, "{\"path\":\"m/1\",\"name\":\"تقرير.pdf\",\"mime\":\"application/pdf\"}") : (400, "{\"code\":\"P0002\",\"message\":\"المرفق غير موجود\"}"),
                    "einv_ok" => (200, "{\"ok\":true}"), "einv_att_ok" => (200, owner ? "{\"ok\":true,\"path\":\"e/1\",\"mime\":\"application/pdf\",\"name\":\"f.pdf\"}" : "{\"ok\":false,\"err\":\"perm\"}"), _ => (404, "{}"),
                };
                var b = Encoding.UTF8.GetBytes(j); c.Response.StatusCode = s; c.Response.ContentType = "application/json"; c.Response.OutputStream.Write(b); c.Response.Close();
            }
        });
        var html = Encoding.UTF8.GetBytes("<html><script>alert(1)</script>"); _c.Put("gl-att/E 1/قيد.pdf", Pdf(5000)); _c.Put("bk-att/t/x", html); _c.Put("msg-att/m/1", Pdf(60)); _c.Put("bm-rcpt/m/1", Pdf(61)); _c.Put("einv-att/e/1", Pdf(62)); _c.Put("logos/l.png", new byte[] { 0x89, 0x50, 0x4E, 0x47, 13, 10, 26, 10 }.Concat(new byte[50]).ToArray());
        await using var gw = new Gateway(_cfg, _sec, () => _st, s => { lock (_log) _log.Add(s); }, filesHandler: _c); await gw.StartAsync(); var asked = 0; gw.FilesHttp.Policy = (cl, b, p, _) => { asked++; return Task.FromResult<bool?>(cl.Contains("nodb") ? null : cl.Contains("owner")); };
        using var http = new HttpClient(new HttpClientHandler { UseProxy = false }) { BaseAddress = new Uri("http://127.0.0.1:" + _cfg.Port) };
        string Tok(string u) => LocalJwt.Sign(_sec.JwtSecret, "authenticated", TimeSpan.FromMinutes(5), new Dictionary<string, object> { ["app_user"] = u, ["perms"] = new[] { "x" } });
        async Task<(int s, byte[] b, HttpResponseMessage r, string msg)> Get(string p, string? u, string? post = null)
        { var m = new HttpRequestMessage(post == null ? HttpMethod.Get : HttpMethod.Post, p); if (u != null) m.Headers.TryAddWithoutValidation("Authorization", "Bearer " + Tok(u)); if (post != null) m.Content = new StringContent(post, Encoding.UTF8, "application/json"); var r = await http.SendAsync(m); var b = await r.Content.ReadAsByteArrayAsync(); var msg = ""; try { msg = JsonDocument.Parse(b).RootElement.GetProperty("msg").GetString()!; } catch { } return ((int)r.StatusCode, b, r, msg); }
        const string A = "/storage/v1/object/authenticated/"; var gl = A + "gl-att/" + Uri.EscapeDataString("E 1") + "/" + Uri.EscapeDataString("قيد.pdf");
        // قبل أول قايمة: زي الأول بالظبط (أوفلاين 503)
        _st.Net = NetState.NoInternet; _st.Online = false; var x = await Get(gl, "owner"); Assert.Equal(503, x.s); Assert.Contains("\"offline\":true", Encoding.UTF8.GetString(x.b)); Assert.Equal(0, asked);
        _st.Net = NetState.Ok; _st.Online = true; Assert.Equal("", await gw.Files.RunAsync(true)); var n = _c.Gets.Count; Assert.Equal(6, n);
        foreach (var on in new[] { false, true })
        {
            _st.Online = on; _st.Net = on ? NetState.Ok : NetState.NoInternet;
            x = await Get(gl, "owner"); Assert.Equal(200, x.s); Assert.Equal(Pdf(5000), x.b); Assert.Equal("application/pdf", x.r.Content.Headers.ContentType!.ToString()); Assert.Contains("nosniff", x.r.Headers.GetValues("X-Content-Type-Options")); Assert.Contains("sandbox", x.r.Headers.GetValues("Content-Security-Policy").Single()); Assert.Contains("no-store", x.r.Headers.GetValues("Cache-Control").Single()); Assert.Equal("attachment", x.r.Content.Headers.ContentDisposition!.DispositionType);
            x = await Get(gl, "staff"); Assert.Equal(403, x.s); Assert.Equal(FilesHttp.DenyMsg, x.msg); Assert.Equal(401, (await Get(gl, null)).s); Assert.Equal(503, (await Get(gl, "nodb")).s);
            x = await Get(A + "bk-att/t/x", "owner"); Assert.Equal(200, x.s); Assert.Equal("application/octet-stream", x.r.Content.Headers.ContentType!.ToString());   // HTML عمره ما يتعرض
            x = await Get("/functions/v1/msgf/get?id=1", "owner"); Assert.Equal(Pdf(60), x.b); Assert.Equal("تقرير.pdf", x.r.Content.Headers.ContentDisposition!.FileNameStar); x = await Get("/functions/v1/msgf/get?id=1", "staff"); Assert.Equal(404, x.s); Assert.Equal("المرفق غير موجود", x.msg); Assert.Equal(400, (await Get("/functions/v1/msgf/get?id=abc", "owner")).s); Assert.Equal(Pdf(61), (await Get("/functions/v1/msgf/bmr?id=1", "owner")).b); Assert.Equal(404, (await Get("/functions/v1/msgf/bmr?id=1", "staff")).s);
            x = await Get("/functions/v1/einv", "owner", "{\"action\":\"att_url\",\"id\":5}"); Assert.Equal(200, x.s); var url = JsonDocument.Parse(x.b).RootElement.GetProperty("url").GetString()!; Assert.Matches(@"^http://127\.0\.0\.1:\d+/_mirror/file/[0-9a-f]{32}$", url); x = await Get(url, null); Assert.Equal(Pdf(62), x.b); Assert.Equal("inline", x.r.Content.Headers.ContentDisposition!.DispositionType); Assert.DoesNotContain("sandbox", x.r.Headers.GetValues("Content-Security-Policy").Single());
            x = await Get("/functions/v1/einv", "staff", "{\"action\":\"att_url\",\"id\":5}"); Assert.Equal(403, x.s); Assert.Equal(404, (await Get("/_mirror/file/" + new string('0', 32), null)).s);
            x = await Get("/storage/v1/object/public/logos/l.png", null); Assert.Equal(200, x.s); Assert.Equal("image/png", x.r.Content.Headers.ContentType!.ToString());
            foreach (var t in new[] { "gl-att/%2e%2e%2fbk-att/t/x", "gl-att/a%5C..%5Cb", "gl-att/a//b", "gl-att/a%252e%252e/b" }) { x = await Get(A + t, "owner"); Assert.Contains(x.s, new[] { 400, 403, 404, 502, 503 }); Assert.DoesNotContain("alert", Encoding.UTF8.GetString(x.b)); }
            Assert.NotEqual(200, (await Get("/storage/v1/object/public/gl-att/" + Uri.EscapeDataString("E 1") + "/x", null)).s);
        }
        Assert.Equal(n, _c.Gets.Count);   // كله من الجهاز
        // ناقص: أوفلاين ⇒ رسالة · متصل ⇒ بيتنزّل دلوقتي ويتحفظ · من غير صلاحية ⇒ ولا نداء
        _c.Put("gl-att/new", Pdf(321)); _st.Online = false; _st.Net = NetState.NoInternet; x = await Get(A + "gl-att/new", "owner"); Assert.Equal(503, x.s); Assert.Equal(FilesHttp.MissingMsg, x.msg);
        _st.Online = true; _st.Net = NetState.Ok; Assert.Equal(403, (await Get(A + "gl-att/new", "staff")).s); Assert.Equal(n, _c.Gets.Count); x = await Get(A + "gl-att/new", "owner"); Assert.Equal(Pdf(321), x.b); await Get(A + "gl-att/new", "owner"); Assert.Equal(n + 1, _c.Gets.Count); Assert.Equal(502, (await Get(A + "gl-att/none", "owner")).s);
        _st.Online = false; _st.Net = NetState.CloudDown; Assert.Equal(200, (await Get(A + "gl-att/new", "owner")).s);
        // مستخدم مزامنة مش مدير: أوفلاين رسالة واضحة بعد فحص الصلاحية · متصل ⇒ مسار السحابة القديم (الوكيل) من غير لمس القاعدة المحلية
        _c.Bk = new[] { "bk-att", "einv-att", "gl-att", "logos" }; _st.Online = true; _st.Net = NetState.Ok; Assert.Equal("", await gw.Files.RunAsync(true)); _st.Online = false; _st.Net = NetState.NoInternet;
        foreach (var q in new[] { "/functions/v1/msgf/get?id=1", "/functions/v1/msgf/bmr?id=1" }) { x = await Get(q, "owner"); Assert.Equal(503, x.s); Assert.Equal(FilesHttp.LimitMsg, x.msg); x = await Get(q, "staff"); Assert.Equal(404, x.s); Assert.Equal(401, (await Get(q, null)).s); }
        Assert.Equal(200, (await Get(gl, "owner")).s); using (var cl = new HttpListener()) { var cp = Free(); cl.Prefixes.Add("http://127.0.0.1:" + cp + "/"); cl.Start(); _ = Task.Run(async () => { while (true) { HttpListenerContext c; try { c = await cl.GetContextAsync(); } catch { return; } c.Response.StatusCode = 200; c.Response.OutputStream.Write(Encoding.UTF8.GetBytes("CLOUD " + c.Request.Url!.AbsolutePath)); c.Response.Close(); } });
            var cu = _cfg.CloudUrl; _cfg.CloudUrl = "http://127.0.0.1:" + cp; _st.Online = true; _st.Net = NetState.Ok; x = await Get("/functions/v1/msgf/bmr?id=1", "owner"); Assert.Equal("CLOUD /functions/v1/msgf/bmr", Encoding.UTF8.GetString(x.b)); Assert.Equal(Pdf(5000), (await Get(gl, "owner")).b); _cfg.CloudUrl = cu; _st.Online = false; _st.Net = NetState.CloudDown; }
        // الحالة للمدير + الإيقاف
        _cfg.FilesSync = false; x = await Get(gl, "owner"); Assert.Equal(503, x.s); Assert.Contains("\"offline\":true", Encoding.UTF8.GetString(x.b)); rest.Stop();
    }
    [SkippableFact]
    public async Task RealPolicyOnRealDatabase()
    {
        var conn = Environment.GetEnvironmentVariable("SMM_FILES_REAL"); Skip.If(conn == null, "SMM_FILES_REAL not set"); await using var c = new Npgsql.NpgsqlConnection(conn); await c.OpenAsync();
        await DbInit.LockdownAsync(conn!, Path.GetFullPath(Path.Combine(AppContext.BaseDirectory, "../../../../../..")));   // صلاحيات الجهاز الحقيقية (97_lockdown.sql) مش صلاحيات postgres
        await using (var g = new Npgsql.NpgsqlCommand("insert into mirror.acl (obj, priv) select 'f:' || p.oid::regprocedure::text, '{\"authenticated\": [\"EXECUTE\"]}' from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('app_has', 'gl_can_cap') on conflict do nothing", c)) await g.ExecuteNonQueryAsync(); await DbInit.LockdownAsync(conn!, Path.GetFullPath(Path.Combine(AppContext.BaseDirectory, "../../../../../..")));
        string pol; await using (var q = new Npgsql.NpgsqlCommand("select string_agg('(' || qual || ')', ' or ' order by policyname) from pg_policies where schemaname='storage' and tablename='objects' and cmd='SELECT'", c)) pol = "(" + (string)(await q.ExecuteScalarAsync())! + ")";
        async Task<bool?> P(string pl, string b, params string[] perms) => await FileAccessCheck.PolicyAsync(conn!, pl, JsonSerializer.Serialize(new { role = "authenticated", app_user = "zz_files", perms }), b, "x/y.pdf", default);
        // نفس النتيجة اللي storage.objects نفسه بيرجّعها بالدور والرمز ده
        async Task<bool> Live(string b, params string[] perms)
        {
            await using var tx = await c.BeginTransactionAsync(); await using var q = new Npgsql.NpgsqlCommand("insert into storage.objects (bucket_id, name) values ($1, 'x/y.pdf')", c, tx); q.Parameters.AddWithValue(b); await q.ExecuteNonQueryAsync();
            await using (var s = new Npgsql.NpgsqlCommand("select set_config('request.jwt.claims', $1, true)", c, tx)) { s.Parameters.AddWithValue(JsonSerializer.Serialize(new { role = "authenticated", app_user = "zz_files", perms })); await s.ExecuteNonQueryAsync(); } await using (var s = new Npgsql.NpgsqlCommand("set local role authenticated", c, tx)) await s.ExecuteNonQueryAsync();
            await using var r = new Npgsql.NpgsqlCommand("select count(*) > 0 from storage.objects where bucket_id = $1 and name = 'x/y.pdf'", c, tx); r.Parameters.AddWithValue(b); var v = (bool)(await r.ExecuteScalarAsync())!; await tx.RollbackAsync(); return v;
        }
        int yes = 0; foreach (var b in new[] { "gl-att", "bk-att", "msg-att", "bm-rcpt", "einv-att" }) foreach (var pr in new[] { new[] { "admin" }, new[] { "all" }, new[] { "bookings.view" }, new[] { "catering.edit" }, new[] { "visas.view" }, new[] { "accounts.view" }, new[] { "accounts.edit" }, new[] { "mirror" }, new[] { "nothing" }, Array.Empty<string>() }) { var a = await P(pol, b, pr); Assert.Equal(await Live(b, pr), a); if (a == true) yes++; }
        Assert.InRange(yes, 8, 24); Assert.False(await P(pol, "msg-att", "admin"));
        // أي شك ⇒ رفض، ومفيش كتابة
        Assert.False(await P("", "gl-att", "admin")); Assert.False(await P("true; select 1", "gl-att", "admin")); Assert.False(await P("no_such_fn()", "gl-att", "admin")); Assert.False(await P("other_col = 1", "gl-att", "admin")); Assert.False(await P("pg_sleep(9) is null", "gl-att", "admin")); Assert.Null(await FileAccessCheck.PolicyAsync("Host=127.0.0.1;Port=1;Timeout=2", "true", "{}", "gl-att", "x", default));
    }
}
