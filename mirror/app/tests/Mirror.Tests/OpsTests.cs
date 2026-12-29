// (0.3.9) «عامل العمليات» (Ops.cs): آلة الحالة (الشروط بالترتيب) · الدورة على سحابة وهمية (ops_take ⇒ مشغّل وهمي + نبضة ⇒ ops_done بالعامل) · {off}/فشل الدخول ⇒ تراجع · نوع مش مفتوح ⇒ رفض
//   · الحجب (مفتاح الخدمة/JWT/hex64 ما يظهروش في السجل ولا الحالة) · بيئة المشغّل (التحويل الحقيقي بس لو النوع مفتوح، متغيّرات BM_ بس) · الأسرار write-only (anon مرفوض، service_role مقبول، ••••)
//   · النسخة المشفّرة: تشفير/فك + كلمة سر غلط ⇒ خطأ + التدوير 14 يومية/8 أسبوعية + التشغيل الفعلي مع نسخة لفولدر · بيئة التشغيل: أسباب النقص، بصمة غلط ⇒ الملف يتمسح، التثبيت الكامل بخطواته
//   · الجسر: أوامر config.cmd · مدخلات ناقصة ⇒ رفض من غير تنزيل · مسارات الإدارة ops/* · دخان لينكس: NodeJobRunner الحقيقي بيشغّل tools/opsw/runner.mjs (selftest guard) بـ node النظام.
using System.Net;
using System.Text;
using System.Text.Json;
using Mirror;
using Xunit;

public sealed class OpsTests : IDisposable
{
    readonly string _dir = Path.Combine(Path.GetTempPath(), "ops" + Guid.NewGuid().ToString("N"));
    public OpsTests() { Directory.CreateDirectory(_dir); }
    public void Dispose() { try { Directory.Delete(_dir, true); } catch { } }
    static readonly string Svc = LocalJwt.Sign("s", "service_role", TimeSpan.FromDays(3650)), Anon = LocalJwt.Sign("s", "anon", TimeSpan.FromDays(3650));

    /// <summary>سحابة وهمية: mirror_login + ops_take/ops_beat/ops_done — بتسجّل كل نداء</summary>
    sealed class FakeCloud : HttpMessageHandler
    {
        public readonly List<(string fn, JsonElement args, string auth)> Rpc = new(); public string TakeBody = "[]"; public string DevBody = "{\"ok\":true,\"mine\":true,\"name\":\"OFFICE\"}"; public string DoneBody = "{\"ok\":true,\"status\":\"done\"}"; public bool LoginFail; public int TakeStatus = 200; public int Takes;
        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage req, CancellationToken ct)
        {
            var fn = req.RequestUri!.ToString().Split("/rpc/")[1]; var args = JsonDocument.Parse(await req.Content!.ReadAsStringAsync(ct)).RootElement.Clone();
            lock (Rpc) Rpc.Add((fn, args, req.Headers.Authorization?.Parameter ?? ""));
            Assert.Equal("anon-key", req.Headers.GetValues("apikey").Single());
            if (fn == "ops_take" && TakeStatus != 200) return new HttpResponseMessage((HttpStatusCode)TakeStatus) { Content = new StringContent("{\"code\":\"42501\",\"message\":\"mirror فقط\"}", Encoding.UTF8, "application/json") };
            string body = fn switch
            {
                "mirror_login" => LoginFail ? "{\"success\":false,\"locked\":true}" : "{\"success\":true,\"token\":\"" + LocalJwt.Sign("s", "mirror", TimeSpan.FromHours(8)) + "\"}",
                "ops_take" => ++Takes == 1 ? TakeBody : "[]",
                "ops_dev" => DevBody,
                "ops_beat" => "{\"ok\":true,\"queued\":0}",
                "ops_done" => DoneBody,
                _ => "null",
            };
            return new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent(body, Encoding.UTF8, "application/json") };
        }
    }
    sealed class FakeRunner : IJobRunner
    {
        public readonly List<(OpsJob job, Dictionary<string, string> env, TimeSpan budget)> Runs = new(); public OpsResult Result = new(true, 0, 1234, "", "logins=1"); public string[] Lines = Array.Empty<string>(); public TimeSpan Delay = TimeSpan.Zero;
        public async Task<OpsResult> RunAsync(OpsJob job, IReadOnlyDictionary<string, string> env, TimeSpan budget, Action<string> log, CancellationToken ct)
        { lock (Runs) Runs.Add((job, new Dictionary<string, string>(env), budget)); foreach (var l in Lines) log(l); if (Delay > TimeSpan.Zero) await Task.Delay(Delay, ct); return Result; }
    }
    /// <summary>بيئة تشغيل «جاهزة» بملفات فاضية (node + playwright بنفس نسخة الملف + متصفح + runner.mjs) أو ناقصة</summary>
    string Tools()
    {
        var t = Path.Combine(_dir, "tools"); Directory.CreateDirectory(Path.Combine(t, "opsw", "pw"));
        File.WriteAllText(Path.Combine(t, "opsw", "runtime.json"), "{\"node\":{\"version\":\"22.24.0\",\"url\":\"https://nodejs.test/node.zip\",\"sha256\":\"" + new string('0', 64) + "\",\"dir\":\"node-v22.24.0-win-x64\"},\"playwright\":\"1.49.1\",\"xlsx\":\"0.18.5\",\"runner\":{\"url\":\"https://gh.test/r-{ver}.zip\"}}");
        File.WriteAllText(Path.Combine(t, "opsw", "runner.mjs"), "// stub"); File.WriteAllText(Path.Combine(t, "opsw", "pw", "package.json"), "{}"); File.WriteAllText(Path.Combine(t, "opsw", "pw", "package-lock.json"), "{}");
        return t;
    }
    void ReadyRuntime(MirrorConfig cfg, bool browser = true, string pwVer = "1.49.1")
    {
        var rt = cfg.OpsRuntimeDirR; Directory.CreateDirectory(Path.Combine(rt, "node")); File.WriteAllText(Path.Combine(rt, "node", OperatingSystem.IsWindows() ? "node.exe" : "node"), "");
        Directory.CreateDirectory(Path.Combine(rt, "pw", "node_modules", "playwright")); File.WriteAllText(Path.Combine(rt, "pw", "node_modules", "playwright", "package.json"), "{\"version\":\"" + pwVer + "\"}");
        if (browser) Directory.CreateDirectory(Path.Combine(rt, "browsers", "chromium_headless_shell-1148"));
    }
    (OpsWorker w, FakeCloud c, FakeRunner r, GatewayState st, List<string> log, MirrorConfig cfg, OpsSecrets os) Make(bool on = true, string kinds = "balance,probe", bool key = true, bool runtime = true, NetState net = NetState.Ok, bool user = true, Func<bool>? halt = null)
    {
        var d = Path.Combine(_dir, Guid.NewGuid().ToString("N")[..8]); Directory.CreateDirectory(d);   // فولدر لكل عامل (القفل + بيئة التشغيل)
        var cfg = MirrorConfig.Load(Path.Combine(d, "mirror.json")); cfg.CloudUrl = "https://cloud.test"; cfg.CloudAnon = "anon-key"; cfg.OpsWorker = on; cfg.OpsKinds = kinds; cfg.OpsBank = false;
        var sec = new LocalSecrets { MirrorUser = user ? "mir" : "", MirrorHash = user ? new string('a', 64) : "" }; var os = new OpsSecrets { SbKey = key ? Svc : "", BackupPass = "pass-word-1234" };
        var tools = Tools(); if (runtime) ReadyRuntime(cfg);
        var c = new FakeCloud(); var r = new FakeRunner(); var st = new GatewayState { Net = net, Online = net == NetState.Ok, PgUp = true, PostgrestUp = true }; var log = new List<string>();
        var rt = new OpsRuntime(cfg, log.Add, c) { ToolsDir = tools };
        var w = new OpsWorker(cfg, sec, os, rt, () => st, log.Add, null, r, c, halt) { Worker = "pc:TEST" };
        return (w, c, r, st, log, cfg, os);
    }
    static JsonElement J(object o) => JsonSerializer.Deserialize<JsonElement>(JsonSerializer.Serialize(o));
    const string Job = "[{\"id\":41,\"kind\":\"balance\",\"ref\":null,\"args\":{\"auto\":\"1\"},\"age_s\":3}]";

    [Fact]
    public void ReadyChecksEveryConditionInOrder()
    {
        var (w, _, _, st, _, cfg, os) = Make(on: false); Assert.False(w.Ready(out var why)); Assert.Equal("off", why);
        cfg.OpsWorker = true; cfg.OpsKinds = ""; Assert.False(w.Ready(out why)); Assert.Equal("no-kinds", why);
        cfg.OpsKinds = "balance, bogus ,probe"; Assert.Equal(new[] { "balance", "probe" }, cfg.OpsKindList); os.SbKey = ""; Assert.True(w.Ready(out why)); cfg.OpsKinds = "vat"; Assert.False(w.Ready(out why)); Assert.Equal("no-key", why); cfg.OpsKinds = "balance,probe";
        os.SbKey = Svc; File.Delete(Path.Combine(cfg.OpsRuntimeDirR, "pw", "node_modules", "playwright", "package.json")); Assert.False(w.Ready(out why)); Assert.Equal("no-runtime", why);
        ReadyRuntime(cfg); st.Net = NetState.CloudDown; Assert.False(w.Ready(out why)); Assert.Equal("cloud_down", why);
        st.Net = NetState.Ok; Assert.True(w.Ready(out why)); Assert.Equal("", why);
        using var w2 = new OpsWorker(cfg, new LocalSecrets(), os, w.Runtime, () => st, _ => { }, null, new FakeRunner(), null); Assert.False(w2.Ready(out why)); Assert.Equal("locked", why);   // نسخة تانية من البرنامج على نفس الفولدر ⇒ القفل
        w.Dispose();
    }
    [Fact]
    public async Task NoCallsWhenNotReady()
    {
        foreach (var (w, c) in new[] { Make(on: false), Make(user: false), Make(net: NetState.NoInternet), Make(kinds: "vat", key: false), Make(runtime: false), Make(halt: () => true) }.Select(m => (m.w, m.c)))
        { Assert.False(w.Ready(out _)); Assert.Empty(c.Rpc); w.Dispose(); }
        var (w3, _, _, _, _, _, _) = Make(halt: () => true); Assert.False(w3.Ready(out var why)); Assert.Equal("halt", why); w3.Dispose();
    }
    [Fact]
    public async Task TakesRunsBeatsAndReportsDone()
    {
        var (w, c, r, _, log, cfg, _) = Make(); c.TakeBody = Job; r.Delay = TimeSpan.FromMilliseconds(50); r.Lines = new[] { "  log line with key " + Svc };
        Assert.Equal(OpsWorker.TickResult.Job, await w.TickAsync());
        Assert.Equal(new[] { "mirror_login", "ops_take", "ops_done" }, c.Rpc.Select(x => x.fn).ToArray());
        var t = c.Rpc[1].args; Assert.Equal("pc:TEST", t.GetProperty("p_worker").GetString()); Assert.Equal(new[] { "balance", "probe" }, t.GetProperty("p_kinds").EnumerateArray().Select(x => x.GetString()).ToArray()); Assert.True(t.GetProperty("p_env").GetProperty("ready").GetBoolean()); Assert.Equal("1.49.1", t.GetProperty("p_env").GetProperty("pw").GetString()); Assert.StartsWith("eyJ", c.Rpc[1].auth);
        var d = c.Rpc[2].args; Assert.Equal(41, d.GetProperty("p_id").GetInt64()); Assert.True(d.GetProperty("p_ok").GetBoolean()); Assert.Equal(0, d.GetProperty("p_rc").GetInt32()); Assert.True(d.GetProperty("p_ms").GetInt32() >= 50); Assert.Equal(JsonValueKind.Null, d.GetProperty("p_err").ValueKind); Assert.Equal("pc:TEST", d.GetProperty("p_worker").GetString());
        // المشغّل اتنادى بالمهمة وبيئة الـworkflows وميزانية الأرصدة (80 دقيقة) — ومفيش تحويل حقيقي لأن النوع مش مفتوح
        var run = r.Runs.Single(); Assert.Equal(41, run.job.Id); Assert.Equal("balance", run.job.Kind); Assert.Null(run.job.Ref); Assert.Contains("\"auto\"", run.job.Args); Assert.Equal(TimeSpan.FromMinutes(80), run.budget);
        Assert.Equal("https://cloud.test", run.env["SB_URL"]); Assert.Equal(Svc, run.env["SB_KEY"]); Assert.Equal("0", run.env["OPSW_ALLOW_TRANSFER"]); Assert.Equal("pc:TEST", run.env["OPSW_WORKER"]); Assert.EndsWith(Path.Combine("playwright", "index.js"), run.env["PW_MODULE"]); Assert.Equal(cfg.OpsRuntimeDirR + Path.DirectorySeparatorChar + "browsers", run.env["PLAYWRIGHT_BROWSERS_PATH"]);
        // الحالة والسجل: المهمة في آخر 20 · العدّادات · ولا مفتاح في أي مكان
        var s = J(w.Status()); Assert.Equal(1, s.GetProperty("done").GetInt32()); Assert.Equal(0, s.GetProperty("failed").GetInt32()); Assert.Equal(41, s.GetProperty("jobs")[0].GetProperty("id").GetInt64()); Assert.Equal("logins=1", s.GetProperty("jobs")[0].GetProperty("note").GetString());
        var all = JsonSerializer.Serialize(w.Status()) + string.Join("\n", log); Assert.DoesNotContain(Svc, all); Assert.DoesNotContain("eyJ", all); Assert.Contains(s.GetProperty("log").EnumerateArray(), l => l.GetString()!.Contains("log line with key …"));
        Assert.Contains(log, l => l.Contains("▶ balance #41")); Assert.Contains(log, l => l.Contains("✓ balance #41"));
        Assert.Equal(OpsWorker.TickResult.Empty, await w.TickAsync()); w.Dispose();
    }
    [Fact]
    public async Task LongJobKeepsBeating()
    {
        var (w, c, r, _, _, _, _) = Make(); c.TakeBody = Job; r.Delay = OpsWorker.Beat + TimeSpan.FromMilliseconds(600);
        Assert.Equal(OpsWorker.TickResult.Job, await w.TickAsync());
        var beats = c.Rpc.Where(x => x.fn == "ops_beat").ToList(); Assert.True(beats.Count >= 1, "beat during job"); Assert.Equal("pc:TEST", beats[0].args.GetProperty("p_worker").GetString()); Assert.Equal("ops_done", c.Rpc.Last().fn); w.Dispose();
    }
    [Fact]
    public async Task FailureAndRejectionAreReportedWithoutSecrets()
    {
        var (w, c, r, _, log, _, _) = Make(); c.TakeBody = Job.Replace("\"id\":41", "\"id\":42"); r.Result = new(false, 11, 900, "login failed key=" + Svc + " hash " + new string('b', 64), ""); c.DoneBody = "{\"ok\":false,\"why\":\"not_owner\"}";
        await w.TickAsync();
        var d = c.Rpc.Single(x => x.fn == "ops_done").args; Assert.False(d.GetProperty("p_ok").GetBoolean()); Assert.Equal(11, d.GetProperty("p_rc").GetInt32()); var err = d.GetProperty("p_err").GetString()!; Assert.DoesNotContain(Svc, err); Assert.DoesNotContain("bbbb", err); Assert.StartsWith("login failed key=…", err);
        var s = J(w.Status()); Assert.Equal(1, s.GetProperty("failed").GetInt32()); Assert.Contains(log, l => l.Contains("ops_done رفض #42") && l.Contains("not_owner")); w.Dispose();
    }
    [Fact]
    public async Task KindNotEnabledIsRefusedEvenIfQueueSendsIt()
    {
        var (w, c, r, _, _, _, _) = Make(kinds: "balance"); c.TakeBody = "[{\"id\":9,\"kind\":\"transfer\",\"ref\":55,\"args\":{},\"age_s\":1}]";
        await w.TickAsync(); Assert.Empty(r.Runs); var d = c.Rpc.Single(x => x.fn == "ops_done").args; Assert.False(d.GetProperty("p_ok").GetBoolean()); Assert.Equal("kind not enabled on device", d.GetProperty("p_err").GetString()); w.Dispose();
    }
    // (0.4.4 · 917) وظائف البنوك من غير مفتاح خدمة: إذن مؤقت للمهمة · متغيّرات السحابة · الجهاز المنفّذ · تنزيل البيئة لوحدها للمنفّذ بس
    [Fact]
    public async Task BankJobsRunWithTemporaryKeyAndNoServiceKey()
    {
        var (w, c, r, _, log, cfg, os) = Make(on: false, kinds: "", key: false); cfg.OpsBank = true; Assert.True(w.Ready(out _)); Assert.DoesNotContain("vat", cfg.OpsKindList);
        var key = new string('c', 64); c.TakeBody = "[{\"id\":7,\"kind\":\"transfer\",\"ref\":55,\"args\":{\"dry\":false},\"key\":\"" + key + "\",\"vars\":{\"BM_TF_SUBMIT\":\"1\",\"PATH\":\"x\",\"BM_SECRET\":\"y\"},\"age_s\":1}]"; r.Lines = new[] { "k " + key };
        Assert.Equal(OpsWorker.TickResult.Job, await w.TickAsync()); var e = r.Runs.Single().env;
        Assert.Equal("https://cloud.test/functions/v1/bm/ops", e["SB_URL"]); Assert.Equal(key, e["SB_KEY"]); Assert.Equal("1", e["OPSW_ALLOW_TRANSFER"]); Assert.Equal("1", e["BM_TF_SUBMIT"]); Assert.False(e.ContainsKey("BM_SECRET")); Assert.False(e.TryGetValue("PATH", out var pv) && pv == "x");
        Assert.DoesNotContain(key, JsonSerializer.Serialize(w.Status()) + string.Join("\n", log)); w.Dispose();
        // مهمة من غير إذن ولا مفتاح ⇒ مرفوضة من غير تشغيل
        var (w2, c2, r2, _, _, cfg2, _) = Make(on: false, kinds: "", key: false); cfg2.OpsBank = true; c2.TakeBody = Job; await w2.TickAsync(); Assert.Empty(r2.Runs); Assert.Equal("no key", c2.Rpc.Single(x => x.fn == "ops_done").args.GetProperty("p_err").GetString()); w2.Dispose();
    }
    [Fact]
    public async Task OnlyTheDesignatedDeviceWorksOrDownloads()
    {
        var (w, c, _, _, _, cfg, _) = Make(on: false, kinds: "", key: false, runtime: false); cfg.OpsBank = true; c.DevBody = "{\"ok\":true,\"mine\":false,\"name\":\"OTHER\"}";
        Assert.False(w.Ready(out var why)); Assert.Equal("no-runtime", why); await w.PrepareAsync(); Assert.False(w.Ready(out why)); Assert.Equal("standby", why); Assert.Equal(1, c.Rpc.Count(x => x.fn == "ops_dev")); Assert.False(Directory.Exists(cfg.OpsRuntimeDirR)); await w.PrepareAsync(); Assert.Equal(1, c.Rpc.Count(x => x.fn == "ops_dev"));
        c.DevBody = "{\"ok\":false,\"why\":\"busy\"}"; Assert.False((await w.DeviceAsync(true)).ok); c.DevBody = "{\"ok\":true,\"mine\":true,\"name\":\"X\"}"; Assert.True((await w.DeviceAsync(true)).ok); Assert.True(c.Rpc.Last().args.GetProperty("p_take").GetBoolean()); w.Dispose();
        var (w2, c2, _, _, _, cfg2, _) = Make(on: false, kinds: "", key: false); cfg2.OpsBank = true; c2.TakeBody = "{\"standby\":true}"; c2.DevBody = "{\"ok\":true,\"mine\":false,\"name\":\"OTHER\"}";
        Assert.Equal(OpsWorker.TickResult.Standby, await w2.TickAsync()); Assert.False(w2.Ready(out why)); Assert.Equal("standby", why); w2.Dispose();
    }
    [Fact]
    public async Task OffAndAuthBackoff()
    {
        var (w, c, _, _, log, _, _) = Make(); c.TakeBody = "{\"off\":true}";
        Assert.Equal(OpsWorker.TickResult.Off, await w.TickAsync()); Assert.False(w.Ready(out var why)); Assert.Equal("switch-off", why); Assert.Contains(log, l => l.Contains("ops_device مقفول")); w.Dispose();
        var (w2, c2, _, _, log2, _, _) = Make(); c2.LoginFail = true;
        Assert.Equal(OpsWorker.TickResult.Auth, await w2.TickAsync()); Assert.False(w2.Ready(out why)); Assert.Equal("auth", why); Assert.Single(c2.Rpc); Assert.Contains(log2, l => l.Contains("الدخول فشل")); w2.Dispose();
        var (w3, c3, _, _, _, _, _) = Make(); c3.TakeStatus = 403; Assert.Equal(OpsWorker.TickResult.Auth, await w3.TickAsync()); Assert.False(w3.Ready(out why)); Assert.Equal("auth", why); w3.Dispose();
    }
    [Fact]
    public void BuildEnvAllowsTransferOnlyWhenEnabledAndFiltersVars()
    {
        var (w, _, _, _, _, cfg, _) = Make(kinds: "balance,transfer"); cfg.OpsVars = new() { ["BM_WAIT_MAX"] = "240", ["BM_TXSCAN_IN"] = "1", ["PATH"] = "x", ["BM_SECRET_KEY"] = "y", ["bm_lower"] = "z", ["BM_TOK"] = "eyJhbGciOiJIUzI1NiJ9.eyJhIjoxfQ.c2lnbmF0dXJl" };
        var e = w.BuildEnv(); Assert.Equal("1", e["OPSW_ALLOW_TRANSFER"]); Assert.Equal("240", e["BM_WAIT_MAX"]); Assert.Equal("1", e["BM_TXSCAN_IN"]); Assert.False(e.ContainsKey("PATH")); Assert.False(e.ContainsKey("BM_SECRET_KEY")); Assert.False(e.ContainsKey("bm_lower")); Assert.False(e.ContainsKey("BM_TOK")); Assert.Equal("", e["GITHUB_ACTIONS"]);
        cfg.OpsKinds = "balance"; Assert.Equal("0", w.BuildEnv()["OPSW_ALLOW_TRANSFER"]); w.Dispose();
    }
    [Fact]
    public void SecretsAreWriteOnlyAndValidated()
    {
        var os = new OpsSecrets(); var p = Path.Combine(_dir, "ops_secrets.dat");
        Assert.Equal("المفتاح المطلوب هنا هو مفتاح الخدمة (service_role) — ده مش هو.", os.Apply(J(new { sbKey = Anon })).err); Assert.Equal("", os.SbKey);
        Assert.Contains("12 حرف", os.Apply(J(new { backupPass = "short" })).err);
        var (ch, err) = os.Apply(J(new { sbKey = Svc, backupPass = "long-enough-pass" })); Assert.True(ch); Assert.Equal("", err); os.Save(p, new PlainFileProtector());
        var m = J(os.Masked()); Assert.Equal("••••" + Svc[^4..], m.GetProperty("sbKey").GetString()); Assert.Equal("محفوظة", m.GetProperty("backupPass").GetString()); Assert.True(m.GetProperty("sbReady").GetBoolean()); Assert.DoesNotContain(Svc[..20], JsonSerializer.Serialize(os.Masked()));
        Assert.False(os.Apply(J(new { sbKey = "••••" + Svc[^4..], backupPass = "" })).changed);   // إعادة إرسال القناع/الفاضي ما بتغيّرش
        var back = OpsSecrets.LoadOrCreate(p, new PlainFileProtector()); Assert.Equal(Svc, back.SbKey); Assert.Equal("long-enough-pass", back.BackupPass);
        Assert.True(os.Apply(J(new { clear = new[] { "sbKey" } })).changed); Assert.Equal("", os.SbKey); Assert.Equal("long-enough-pass", os.BackupPass);
        Assert.True(CloudDiscovery.IsServiceRole("sb_secret_abc"));
    }
    [Fact]
    public async Task EncryptedBackupRoundTripRotationAndRun()
    {
        var src = Path.Combine(_dir, "smp.dump"); var data = new byte[70000]; Random.Shared.NextBytes(data); File.WriteAllBytes(src, data); var enc = Path.Combine(_dir, "x.smpb");
        OpsBackup.Encrypt(src, enc, "pass-word-1234"); var raw = File.ReadAllBytes(enc); Assert.Equal("SMPB1", Encoding.ASCII.GetString(raw, 0, 5)); Assert.Equal(data.Length + 5 + 16 + 12 + 4 + 16, raw.Length); Assert.False(data.AsSpan(0, 64).SequenceEqual(raw.AsSpan(37, 64)));
        Assert.Equal(data, OpsBackup.Decrypt(enc, "pass-word-1234")); Assert.ThrowsAny<System.Security.Cryptography.CryptographicException>(() => OpsBackup.Decrypt(enc, "pass-word-1235"));
        // التدوير: 30 يوم متتالي ⇒ 14 الأحدث + 8 أسبوعية (الأحدث في كل أسبوع) — الباقي بيتمسح
        var names = Enumerable.Range(0, 120).Select(i => OpsBackup.FileName(new DateOnly(2026, 12, 25).AddDays(-i))).ToList(); var del = OpsBackup.ToDelete(names);
        var keep = names.Except(del).ToList(); Assert.Equal(22, keep.Count); Assert.Equal(names.Take(14), keep.Take(14)); Assert.Contains("smpb_2026-12-11.smpb", keep); Assert.DoesNotContain("smpb_2026-12-10.smpb", keep); Assert.DoesNotContain("smpb_2026-09-01.smpb", keep);
        Assert.Empty(OpsBackup.ToDelete(new[] { "smpb_2026-12-25.smpb", "other.txt" })); Assert.Equal(98, del.Count);
        // التشغيل الفعلي: آخر smp_*.dump ⇒ data/opsbak + نسخة للفولدر الإضافي
        var cfg = MirrorConfig.Load(Path.Combine(_dir, "mirror.json")); Directory.CreateDirectory(cfg.BackupDirR); File.WriteAllBytes(Path.Combine(cfg.BackupDirR, "smp_2026-12-24.dump"), new byte[10]); File.WriteAllBytes(Path.Combine(cfg.BackupDirR, "smp_2026-12-25.dump"), data);
        cfg.OpsBackupDir = Path.Combine(_dir, "gdrive"); var log = new List<string>(); var b = new OpsBackup(cfg, log.Add);
        Assert.False((await b.RunAsync("", new DateOnly(2026, 12, 25))).ok);
        var (ok, msg) = await b.RunAsync("pass-word-1234", new DateOnly(2026, 12, 25)); Assert.True(ok, msg); Assert.Contains("نسخة في الفولدر الإضافي ✓", msg);
        Assert.Equal(data, OpsBackup.Decrypt(Path.Combine(b.Dir, "smpb_2026-12-25.smpb"), "pass-word-1234")); Assert.True(File.Exists(Path.Combine(cfg.OpsBackupDir, "smpb_2026-12-25.smpb"))); Assert.Single(b.List());
        // من العامل: مرة في اليوم بعد الوقت
        var (w, _, _, _, _, cfg2, _) = Make(); cfg2.OpsBackup = true; cfg2.OpsBackupTime = "03:40"; Directory.CreateDirectory(cfg2.BackupDirR); File.WriteAllBytes(Path.Combine(cfg2.BackupDirR, "smp_2026-12-25.dump"), data);
        Assert.False(await w.BackupTickAsync(new DateTime(2026, 12, 25, 3, 30, 0))); Assert.True(await w.BackupTickAsync(new DateTime(2026, 12, 25, 3, 41, 0))); Assert.False(await w.BackupTickAsync(new DateTime(2026, 12, 25, 9, 0, 0)));   // اتعملت النهاردة
        Assert.Equal("2026-12-25", J(w.Status()).GetProperty("backup").GetProperty("day").GetString()); w.Dispose();
    }
    sealed class FakeDl : HttpMessageHandler
    {
        public byte[] Body = Array.Empty<byte>(); public int Status = 200; public readonly List<string> Urls = new();
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage req, CancellationToken ct) { Urls.Add(req.RequestUri!.ToString()); return Task.FromResult(new HttpResponseMessage((HttpStatusCode)Status) { Content = new ByteArrayContent(Body) }); }
    }
    static byte[] NodeZip() { using var ms = new MemoryStream(); using (var z = new System.IO.Compression.ZipArchive(ms, System.IO.Compression.ZipArchiveMode.Create, true)) { using (var e = z.CreateEntry("node-v22.24.0-win-x64/" + (OperatingSystem.IsWindows() ? "node.exe" : "node")).Open()) e.Write(Encoding.ASCII.GetBytes("MZ")); using (var n = z.CreateEntry("node-v22.24.0-win-x64/node_modules/npm/bin/npm-cli.js").Open()) n.Write(Encoding.ASCII.GetBytes("//npm")); } return ms.ToArray(); }
    static string Sha(byte[] b) => Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(b)).ToLowerInvariant();
    [Fact]
    public async Task RuntimeCheckDownloadVerifyAndInstall()
    {
        var cfg = MirrorConfig.Load(Path.Combine(_dir, "mirror.json")); var tools = Tools(); var dl = new FakeDl(); var log = new List<string>(); var runs = new List<(string exe, string[] a, string? cwd)>();
        var rt = new OpsRuntime(cfg, log.Add, dl) { ToolsDir = tools, Run = (exe, a, env, cwd, t) => { runs.Add((exe, a, cwd)); if (a.Contains("install")) Directory.CreateDirectory(Path.Combine(env!["PLAYWRIGHT_BROWSERS_PATH"], "chromium_headless_shell-1148")); else { Directory.CreateDirectory(Path.Combine(cwd!, "node_modules", "playwright")); File.WriteAllText(Path.Combine(cwd!, "node_modules", "playwright", "package.json"), "{\"version\":\"1.49.1\"}"); } return Task.FromResult(new Proc.Result(0, "", "")); } };
        Assert.Equal("no-node", rt.Check().why); ReadyRuntime(cfg, browser: false, pwVer: "1.40.0"); Assert.Equal("playwright-version", rt.Check().why); ReadyRuntime(cfg, browser: false); Assert.Equal("no-browser", rt.Check().why); ReadyRuntime(cfg); Assert.True(rt.Check().ready);
        Directory.Delete(cfg.OpsRuntimeDirR, true);
        // بصمة غلط ⇒ الملف يتمسح ومفيش فك ولا أي أمر
        var zip = NodeZip(); dl.Body = zip; var (ok, msg) = await rt.InstallAsync(); Assert.False(ok); Assert.Contains("البصمة مش مطابقة", msg); Assert.False(File.Exists(Path.Combine(cfg.OpsRuntimeDirR, "dl", "node.zip"))); Assert.False(Directory.Exists(Path.Combine(cfg.OpsRuntimeDirR, "node"))); Assert.Empty(runs); Assert.StartsWith("البصمة مش مطابقة", rt.LastError);
        // بصمة صح ⇒ فك ⇒ npm ci (قفل الحزم اتنسخ) ⇒ playwright install --only-shell chromium ⇒ جاهزة
        File.WriteAllText(Path.Combine(tools, "opsw", "runtime.json"), File.ReadAllText(Path.Combine(tools, "opsw", "runtime.json")).Replace(new string('0', 64), Sha(zip)));
        (ok, msg) = await rt.InstallAsync(); Assert.True(ok, msg); Assert.True(File.Exists(rt.Node)); Assert.Equal(2, runs.Count);
        Assert.Equal(rt.Node, runs[0].exe); Assert.Contains("ci", runs[0].a); Assert.Contains("--ignore-scripts", runs[0].a); Assert.EndsWith("npm-cli.js", runs[0].a[0]); Assert.True(File.Exists(Path.Combine(runs[0].cwd!, "package-lock.json")));
        Assert.Equal(new[] { "install", "--only-shell", "chromium" }, runs[1].a.Skip(1).ToArray()); Assert.EndsWith(Path.Combine("playwright", "cli.js"), runs[1].a[0]);
        Assert.True(rt.Check().ready); Assert.Equal(100, rt.Pct); Assert.Equal("https://nodejs.test/node.zip", dl.Urls.Distinct().Single()); Assert.False(Directory.Exists(Path.Combine(cfg.OpsRuntimeDirR, "dl")));
        (ok, _) = await rt.InstallAsync(); Assert.True(ok); Assert.Equal(2, runs.Count);   // تاني مرة: كله موجود ⇒ ولا تنزيل ولا أمر
        Assert.Equal(2, dl.Urls.Count);
    }
    [Fact]
    public async Task BridgeValidatesBeforeDownloadingAndRunsConfig()
    {
        var cfg = MirrorConfig.Load(Path.Combine(_dir, "mirror.json")); var tools = Tools(); var dl = new FakeDl(); var runs = new List<(string exe, string[] a)>(); var log = new List<string>();
        var rt = new OpsRuntime(cfg, log.Add, dl) { ToolsDir = tools, Run = (exe, a, env, cwd, t) => { runs.Add((exe, a)); return Task.FromResult(new Proc.Result(0, "", "")); } };
        Assert.Equal("sayed-h2003/menftours-app", cfg.OpsBridgeRepo); Assert.True(OpsBridge.RepoOk(cfg.OpsBridgeRepo)); Assert.False(OpsBridge.RepoOk("bad repo"));
        Assert.False((await OpsBridge.InstallAsync(cfg, rt, "2.321.0", "", "A" + new string('x', 30), log.Add)).ok); Assert.False((await OpsBridge.InstallAsync(cfg, rt, "latest", new string('a', 64), "A" + new string('x', 30), log.Add)).ok); Assert.False((await OpsBridge.InstallAsync(cfg, rt, "2.321.0", new string('a', 64), "short", log.Add)).ok); Assert.Empty(dl.Urls);
        using var ms = new MemoryStream(); using (var z = new System.IO.Compression.ZipArchive(ms, System.IO.Compression.ZipArchiveMode.Create, true)) { using var e = z.CreateEntry("config.cmd").Open(); e.Write(Encoding.ASCII.GetBytes("@echo off")); } var zip = ms.ToArray(); dl.Body = zip;
        var tok = "AAAAABBBBBCCCCCDDDDDEEEEE12345"; var (ok, msg) = await OpsBridge.InstallAsync(cfg, rt, "2.321.0", Sha(zip), tok, log.Add); Assert.True(ok, msg);
        Assert.Equal("https://gh.test/r-2.321.0.zip", dl.Urls.Single()); var r = runs.Single(); Assert.EndsWith("config.cmd", r.exe); Assert.Equal(OpsBridge.ConfigArgs(cfg.OpsBridgeRepo, tok, Environment.MachineName.Length > 0 ? r.a[7] : "win"), r.a); Assert.Contains("--runasservice", r.a); Assert.Equal("https://github.com/sayed-h2003/menftours-app", r.a[1]);
        File.WriteAllText(Path.Combine(OpsBridge.Dir(cfg), ".runner"), "{}"); Assert.True(J(OpsBridge.Status(cfg)).GetProperty("installed").GetBoolean()); Assert.DoesNotContain(log, l => l.Contains(tok));
        Assert.True((await OpsBridge.RemoveAsync(cfg, rt, tok, log.Add)).ok); Assert.Equal(new[] { "remove", "--token", tok }, runs[1].a); Assert.False(Directory.Exists(OpsBridge.Dir(cfg)));
    }
    [Fact]
    public async Task SelfTestRunsOnlyWhenRuntimeReadyAndNeverWithCloudKeys()
    {
        var (w, _, r, _, log, cfg, _) = Make(runtime: false); Assert.False(w.RunSelfTest("guard")); ReadyRuntime(cfg);
        Assert.False(w.RunSelfTest("rm -rf")); Assert.True(w.RunSelfTest("probe")); await Task.Delay(200);
        var run = r.Runs.Single(); Assert.Equal("selftest", run.job.Kind); Assert.Contains("\"probe\"", run.job.Args); Assert.Equal("", run.env["SB_KEY"]); Assert.Equal("", run.env["SB_URL"]); Assert.Equal("0", run.env["OPSW_ALLOW_TRANSFER"]);
        Assert.StartsWith("✓ probe", J(w.Status()).GetProperty("manual").GetString()); w.Dispose();
    }
    [Fact]
    public async Task NodeRunnerSmokeOnLinux()
    {
        // الدخان الحقيقي: node النظام + tools/opsw/runner.mjs من الريبو ⇒ selftest guard (من غير سحابة) ⇒ done ok + أحداث محجوبة
        var repoTools = Repo("tools"); if (repoTools == null || !OperatingSystem.IsLinux()) return;
        var cfg = MirrorConfig.Load(Path.Combine(_dir, "mirror.json")); var log = new List<string>();
        var rt = new OpsRuntime(cfg, log.Add) { ToolsDir = repoTools, NodeExe = "node" }; var runner = new NodeJobRunner(rt);
        var env = new Dictionary<string, string> { ["SB_URL"] = "", ["SB_KEY"] = "", ["PW_MODULE"] = "/opt/node-tools/node_modules/playwright/index.js", ["OPSW_WORKER"] = "pc:TEST" };
        var r = await runner.RunAsync(new OpsJob(0, "selftest", null, "{\"which\":\"guard\"}", 0), env, TimeSpan.FromMinutes(2), log.Add, default);
        Assert.True(r.Ok, r.Err); Assert.Equal(0, r.Rc); Assert.True(r.Ms > 0); Assert.Contains(log, l => l.Contains("child vat/guard_test.mjs")); Assert.Contains(log, l => l.Contains("exit rc=0"));
        // crash ⇒ rc من حدث done · مهلة ⇒ -1 timeout
        var bad = await runner.RunAsync(new OpsJob(0, "probe", 7, "{}", 0), new Dictionary<string, string> { ["SB_URL"] = "http://127.0.0.1:1", ["SB_KEY"] = "k-service-key-x", ["PW_MODULE"] = "x" }, TimeSpan.FromMinutes(2), log.Add, default);
        Assert.False(bad.Ok); Assert.Equal(1, bad.Rc);
        var fake = Path.Combine(_dir, "t"); Directory.CreateDirectory(Path.Combine(fake, "opsw")); File.WriteAllText(Path.Combine(fake, "opsw", "runner.mjs"), "setTimeout(() => {}, 60000);");
        var slow = await new NodeJobRunner(new OpsRuntime(cfg, log.Add) { ToolsDir = fake, NodeExe = "node" }).RunAsync(new OpsJob(0, "probe", 1, "{}", 0), env, TimeSpan.FromMilliseconds(800), log.Add, default);
        Assert.False(slow.Ok); Assert.Equal(-1, slow.Rc); Assert.Equal("timeout", slow.Err);
        // النسخة المشفّرة من .NET بتتفك بـ tools/opsw/backup_decrypt.mjs (نفس الصيغة) — كلمة السر عبر البيئة مش الأمر
        var dump = Path.Combine(_dir, "smp_2026-12-25.dump"); var bytes = new byte[12345]; Random.Shared.NextBytes(bytes); File.WriteAllBytes(dump, bytes); var enc = Path.Combine(_dir, "b.smpb"); OpsBackup.Encrypt(dump, enc, "pass-word-1234");
        var dec = await Proc.RunAsync("node", new[] { Path.Combine(repoTools, "opsw", "backup_decrypt.mjs"), enc, Path.Combine(_dir, "out.dump") }, new Dictionary<string, string> { ["SMPB_PASS"] = "pass-word-1234" }, timeoutSec: 60);
        Assert.True(dec.Ok, dec.Tail); Assert.Equal(bytes, File.ReadAllBytes(Path.Combine(_dir, "out.dump")));
        var wrong = await Proc.RunAsync("node", new[] { Path.Combine(repoTools, "opsw", "backup_decrypt.mjs"), enc, Path.Combine(_dir, "out2.dump") }, new Dictionary<string, string> { ["SMPB_PASS"] = "pass-word-9999" }, timeoutSec: 60); Assert.False(wrong.Ok);
    }
    static string? Repo(string sub) { var d = new DirectoryInfo(AppContext.BaseDirectory); while (d != null) { var p = Path.Combine(d.FullName, sub, "opsw", "runner.mjs"); if (File.Exists(p)) return Path.Combine(d.FullName, sub); d = d.Parent; } return null; }
}
