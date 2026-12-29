// Smart Manager Local Mirror — Host: نفس المنطق اللي Mirror.App (ويندوز) بيشغّله، بس من الطرفية (لينكس للاختبار + تشخيص على ويندوز)
using Mirror;

var cfg = MirrorConfig.Load();
void Log(string s) { Console.Error.WriteLine(DateTime.Now.ToString("HH:mm:ss") + "  " + s); }
var sec = LocalSecrets.LoadOrCreate(Path.Combine(cfg.BaseDir, "secrets.dat"), new PlainFileProtector(), Log);   // TODO لينكس: من غير تشفير (DPAPI على ويندوز بس)
var cmd = args.Length > 0 ? args[0] : "status";
var anon = Gateway.AnonKey(sec);
var state = new GatewayState();
var em = Emergency.Create(cfg, new PlainFileProtector(), Log);   // (0.3.6) وضع الطوارئ — نفس حماية secrets.dat (لينكس: من غير تشفير)

switch (cmd)
{
    case "gateway":
    {
        // البوابة بس (Postgres/PostgREST شغّالين برّه أو بـ `services`) — للاختبار بالمتصفح: http://127.0.0.1:<Port>/
        var online = new OnlineMonitor(cfg, on => Log(on ? "🟢 متصل بالسحابة" : "🔴 أوفلاين"));
        if (!args.Contains("--no-online")) online.Start();
        state.PgUp = Proc.PortOpen(cfg.PgPort); state.PostgrestUp = Proc.PortOpen(cfg.PostgrestPort);
        await using var gw = new Gateway(cfg, sec, () => { state.Online = online.Online; state.Net = online.State; state.NetWhy = online.Why; state.PgUp = Proc.PortOpen(cfg.PgPort); state.PostgrestUp = Proc.PortOpen(cfg.PostgrestPort); return state; }, Log, Offw.Create(cfg, sec, Log), em: em);
        await gw.StartAsync();
        Console.WriteLine("READY " + cfg.LocalUrl);
        await Task.Delay(Timeout.Infinite);
        break;
    }
    case "services":
    {
        // Postgres + PostgREST + البوابة (زي ما البرنامج بيعمل) — لينكس: PgBinDir/PostgrestPath في mirror.json
        var pg = new PostgresService(cfg, Log); var pr = new PostgrestService(cfg, Log);
        if (!pg.Initialized && !await pg.InitAsync(sec.MirrorPw, Path.Combine(cfg.BaseDir, "db", "postgresql.mirror.conf"))) return 2;
        if (!await pg.StartAsync()) return 2;
        var init = new DbInit(cfg, sec, Log);
        if (!await init.DbExistsAsync()) { if (!await init.CreateAsync()) return 2; var r = await init.ApplyNewAsync(new Progress<string>(Log)); Log($"replay: ok={r.Ok} fail={r.Failed} skipped={r.Skipped}"); }
        await DbInit.EnsureLocalAsync(cfg, sec);
        if (!await pr.StartAsync(sec.AuthenticatorPw, sec.GatewaySecret)) return 2;
        var online = new OnlineMonitor(cfg); online.Start();
        await using var gw = new Gateway(cfg, sec, () => { state.Online = online.Online; state.Net = online.State; state.NetWhy = online.Why; state.PgUp = pg.Up; state.PostgrestUp = pr.Up; return state; }, Log, Offw.Create(cfg, sec, Log), em: em);
        await gw.StartAsync(); Console.WriteLine("READY " + cfg.LocalUrl);
        Console.CancelKeyPress += (_, e) => { e.Cancel = true; pr.Stop(); pg.StopAsync().Wait(); Environment.Exit(0); };
        await Task.Delay(Timeout.Infinite);
        break;
    }
    case "postgrest":
    {
        // PostgREST بس على قاعدة موجودة (الاختبار على لينكس: Postgres بتاع النظام) · --as-cloud = زي السحابة: دور anon وسر المستخدمين مباشرة (السحابة الوهمية)
        var asCloud = args.Contains("--as-cloud");
        var pr = new PostgrestService(cfg, Log);
        if (!await pr.StartAsync(sec.AuthenticatorPw, asCloud ? sec.JwtSecret : sec.GatewaySecret, asCloud)) return 2;
        Console.WriteLine("READY postgrest " + cfg.PostgrestPort);
        Console.CancelKeyPress += (_, e) => { e.Cancel = true; pr.Stop(); Environment.Exit(0); };
        await Task.Delay(Timeout.Infinite);
        break;
    }
    case "init":
    {
        var init = new DbInit(cfg, sec, Log);
        if (!await init.CreateAsync()) return 2;
        var r = await init.ApplyNewAsync(new Progress<string>(Log)); Console.WriteLine($"replay: ok={r.Ok} fail={r.Failed} skipped={r.Skipped}");
        break;
    }
    case "replay":
    {
        var r = await new DbInit(cfg, sec, Log).ApplyNewAsync(new Progress<string>(Log)); Console.WriteLine($"replay: ok={r.Ok} fail={r.Failed} skipped={r.Skipped}");
        return r.Failed == 0 ? 0 : 1;
    }
    case "sync-file":
    {
        // تطبيق ملفات delta_YYYY-MM-DD.json من فولدر (شكل bak.delta) لحد النهاردة
        var src = new FileDeltaSource(args[1]);
        var ds = new DeltaSync(DeltaSync.Conn(cfg, sec), cfg.ExcludeTables, Log);
        var first = args.Length > 2 ? DateOnly.Parse(args[2]) : DateOnly.FromDateTime(DateTime.Now);
        var upTo = args.Length > 3 ? DateOnly.Parse(args[3]) : DateOnly.FromDateTime(DateTime.Now);
        foreach (var (d, st) in await ds.CatchUpAsync(src, upTo, first)) Console.WriteLine($"{d:yyyy-MM-dd} puts={st.Puts} dels={st.Deletes} skipped={st.Skipped} tables={st.Tables} ms={st.Ms}");
        break;
    }
    case "seed-file":
    {
        var src = new FileDeltaSource(args[1]); var ds = new DeltaSync(DeltaSync.Conn(cfg, sec), cfg.ExcludeTables, Log);
        foreach (var t in args.Length > 2 ? new[] { args[2] } : await src.SeedTablesAsync(default)) { var (n, done) = await ds.SeedTableAsync(src, t); Console.WriteLine($"{t} rows={n} done={done}"); }
        break;
    }
    case "files":
    {
        // (0.4.3) جولة مرفقات واحدة بمستخدم المزامنة المحفوظ (تشخيص): dotnet Mirror.Host.dll files
        state.Net = NetState.Ok; state.Online = true; using var fm = new FileMirror(cfg, sec, () => state, Log, () => sec.Save(Path.Combine(cfg.BaseDir, "secrets.dat"), new PlainFileProtector()));
        var why = await fm.RunAsync(true); Console.WriteLine((why.Length == 0 ? "ok" : why) + " · " + fm.Line()); return why.Length == 0 ? 0 : 1;
    }
    case "login-cloud":
    {
        // مستخدم المزامنة (app_users بصلاحية mirror أو admin): كلمة السر من stdin (مش من الأمر) ⇒ بيتخزن sha256 بس + تجربة mirror_login فوراً
        if (args.Length < 2) { Console.Error.WriteLine("usage: login-cloud <username>   (password on stdin)"); return 2; }
        var pw = (Console.ReadLine() ?? "").Trim(); if (pw.Length == 0) { Console.Error.WriteLine("password required on stdin"); return 2; }
        sec.MirrorUser = args[1].Trim(); sec.MirrorHash = LocalSecrets.Sha256Hex(pw); sec.CloudToken = "";
        var secPath = Path.Combine(cfg.BaseDir, "secrets.dat"); sec.Save(secPath, new PlainFileProtector());
        using var api = new CloudApi(cfg);
        var tok = await new MirrorAuth(api, sec, () => sec.Save(secPath, new PlainFileProtector()), Log).TokenAsync();
        Console.WriteLine("OK mirror token exp=" + DateTimeOffset.FromUnixTimeSeconds(MirrorAuth.ExpiresAt(tok) ?? 0).ToString("u"));
        break;
    }
    case "sync-cloud":
    {
        // المزامنة السحابية الكاملة: [--no-schema] [--no-seed] [--no-days] [--budget N] [--schema-sync] (إجبار تطابق المخطط) [--ver X]
        if (!CloudSync.Configured(cfg, sec)) { Console.Error.WriteLine("cloud not configured: CloudUrl/CloudAnon in mirror.json + login-cloud"); return 2; }
        var secPath = Path.Combine(cfg.BaseDir, "secrets.dat"); int? budget = null; var bi = Array.IndexOf(args, "--budget"); if (bi > 0 && bi + 1 < args.Length) budget = int.Parse(args[bi + 1]);
        var vi2 = Array.IndexOf(args, "--ver"); string cv2 = vi2 > 0 && vi2 + 1 < args.Length ? args[vi2 + 1] : "";
        var r = await new CloudSync(cfg, sec, Log).RunAsync(() => sec.Save(secPath, new PlainFileProtector()), !args.Contains("--no-schema"), !args.Contains("--no-seed"), !args.Contains("--no-days"), budget, default, cv2, args.Contains("--schema-sync"));
        Console.WriteLine($"schema={r.SchemaDone} seedRows={r.SeedRows} seedLeft={r.SeedTablesLeft} days={r.Days} calls={r.Calls}" + (r.Schema != null ? $" schemaSync: fetched={r.Schema.Fetched} changed={r.Schema.Changed} applied={r.Schema.Applied} failed={r.Schema.Failed} gone={r.Schema.Gone}" : "") + (r.Error != null ? " ERR " + r.Error : ""));
        foreach (var f in r.Schema?.Failures ?? new()) Console.WriteLine("  ✖ " + f);
        return r.Error == null ? 0 : 1;
    }
    case "init-empty": return await new DbInit(cfg, sec, Log).CreateAsync(withBase: false) ? 0 : 2;   // زي أول تشغيل على ويندوز والسحابة متضبّطة: البنية كلها من أول مزامنة
    case "live":
    {
        // دورة واحدة من «التحديث كل دقيقة»
        var secPath = Path.Combine(cfg.BaseDir, "secrets.dat"); var (r, bytes) = await new CloudSync(cfg, sec, Log).LiveAsync(() => sec.Save(secPath, new PlainFileProtector()));
        Console.WriteLine($"live={r.St} tables={r.Tables} puts={r.Puts} dels={r.Dels} calls={r.Calls} bytes={bytes}"); break;
    }
    case "hot":
    {
        if (!CloudSync.Configured(cfg, sec)) { Console.Error.WriteLine("cloud not configured"); return 2; }
        var secPath = Path.Combine(cfg.BaseDir, "secrets.dat");
        var ch = await new CloudSync(cfg, sec, Log).HotAsync(() => sec.Save(secPath, new PlainFileProtector()));
        Console.WriteLine(ch == null ? "same" : "changed: " + string.Join(",", ch)); break;
    }
    case "update":
    {
        // التطابق التلقائي للواجهة: [--ver X] إصدار السحابة (افتراضياً من app?v=1) ⇒ الواجهة + ملفات sql\ اليدوية لو فيه (تطابق القاعدة من الكتالوج: sync-cloud --schema-sync)
        var vi = Array.IndexOf(args, "--ver"); string cv = vi > 0 && vi + 1 < args.Length ? args[vi + 1] : "";
        if (cv.Length == 0) { var on = new OnlineMonitor(cfg); await on.CheckAsync(); cv = on.CloudVersion; on.Dispose(); }
        using var up = new UpdateService(cfg, Log, DeltaSync.Conn(cfg, sec));
        var r = await up.RunAsync(new DbInit(cfg, sec, Log), cv);
        Console.WriteLine($"html={r.HtmlVer} changed={r.HtmlChanged} sqlAdded={r.SqlAdded} ok={r.SqlOk} failed={r.SqlFailed}" + (r.Note.Length > 0 ? " note=" + r.Note : ""));
        foreach (var f in r.Failures) Console.WriteLine("  ✖ " + f);
        break;
    }
    case "backup":
    {
        var (ok, msg) = await new BackupService(cfg, sec, Log).RunAsync(force: args.Contains("--force")); Console.WriteLine((ok ? "OK " : "ERR ") + msg); return ok ? 0 : 1;
    }
    case "restore":
    {
        // تجربة استرجاع ملف نسخة في قاعدة جانبية (smp_restore) + مقارنة العدد بالقاعدة الحالية · --swap = تبقى هي الحالية
        var bs = new BackupService(cfg, sec, Log); var f = args.Skip(1).FirstOrDefault(a => !a.StartsWith("--")) ?? bs.LastFile() ?? "";
        var ri = await bs.RestoreAsync(f); var (lt, ln) = await bs.CountAsync(cfg.DbName);
        Console.WriteLine($"{(ri.Ok ? "OK" : "ERR " + ri.Msg)} restored tables={ri.Tables} rows={ri.Rows} · live tables={lt} rows={ln}");
        if (!ri.Ok) return 1;
        if (args.Contains("--swap")) { var (so, sm) = await bs.SwapAsync(); Console.WriteLine(so ? "swapped" + (sm.Length > 0 ? " ⚠ " + sm : "") : "ERR " + sm); return so ? 0 : 1; }
        return 0;
    }
    case "ensure-local": await DbInit.EnsureLocalAsync(cfg, sec); Console.WriteLine("ok"); break;
    case "anon": Console.WriteLine(anon); break;
    case "emergency":
    {   // (0.3.6) للاختبار/الدعم: emergency [--on|--off] [--tg-token X --tg-chat N] [--gemini K] [--eu-user U --eu-pass P] ⇒ بيحفظ في emergency.dat ويطبع الحالة المقنّعة بس
        string? Opt(string n) { var i = Array.IndexOf(args, "--" + n); return i > 0 && i + 1 < args.Length ? args[i + 1] : null; }
        var o = new System.Text.Json.Nodes.JsonObject(); if (args.Contains("--on")) o["enabled"] = true; if (args.Contains("--off")) o["enabled"] = false;
        foreach (var (k, n) in new[] { ("tgToken", "tg-token"), ("tgChat", "tg-chat"), ("geminiKey", "gemini"), ("geminiKey2", "gemini2"), ("euUser", "eu-user"), ("euPass", "eu-pass") }) if (Opt(n) is { } v) o[k] = v;
        if (em.Secrets.Apply(System.Text.Json.JsonDocument.Parse(o.ToJsonString()).RootElement)) em.Secrets.Save(Path.Combine(cfg.BaseDir, "emergency.dat"), new PlainFileProtector());
        if (args.Contains("--token")) { Console.WriteLine(LocalJwt.Sign(sec.JwtSecret, "authenticated", TimeSpan.FromMinutes(15), new Dictionary<string, object> { ["app_user"] = Opt("token-user") ?? "test", ["perms"] = new[] { Opt("token-perm") ?? "admin" } })); break; }   // رمز مستخدم محلي قصير العمر لاختبارات البوابة (نفس توقيع app_login المحلي)
        Console.WriteLine(System.Text.Json.JsonSerializer.Serialize(em.Secrets.Masked())); break;
    }
    case "net":
    {   // حالة الاتصال مرة واحدة (اختبار السحابة الوهمية بأوضاعها): ok / cloud_down / no_internet / unset + السبب
        using var on = new OnlineMonitor(cfg); await on.CheckAsync(); Console.WriteLine(OnlineMonitor.Key(on.State) + (on.Why.Length > 0 ? " " + on.Why : "") + (on.CloudVersion.Length > 0 ? " v=" + on.CloudVersion : "")); break;
    }
    case "html":
    {
        // الواجهة المحقونة زي ما البوابة بتقدّمها (للفحص)
        Console.Write(Gateway.PrepareHtml(await File.ReadAllTextAsync(cfg.AppHtmlR), cfg.LocalUrl, anon)); break;
    }
    default:
        Console.WriteLine($"Smart Manager Local Mirror host {MirrorConfig.Version} · config {cfg.Path}\n  pg={Proc.PortOpen(cfg.PgPort)} postgrest={Proc.PortOpen(cfg.PostgrestPort)} gateway={Proc.PortOpen(cfg.Port)}\n  commands: update [--ver X] | login-cloud <user> | sync-cloud [--no-schema|--no-seed|--no-days|--budget N] | hot | gateway [--no-online] | services | postgrest | init | replay | sync-file <dir> [first] [upTo] | seed-file <dir> [tbl] | backup [--force] | anon | html");
        break;
}
return 0;
