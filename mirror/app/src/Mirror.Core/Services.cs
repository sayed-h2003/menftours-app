// Smart Manager Local Mirror — تشغيل الخدمات المحلية كعمليات فرعية (مش خدمات ويندوز): Postgres المحمول (pg_ctl) + PostgREST
//   الكل على 127.0.0.1 بس. أول تشغيل: initdb + postgresql.mirror.conf + الأدوار + الشيمات + البنية الأساسية + إعادة تطبيق ملفات الترحيل (DbInit.cs)
using System.Diagnostics;
using System.Net.Sockets;
using System.Text;

namespace Mirror;

public static class Proc
{
    public sealed record Result(int Code, string Out, string Err) { public bool Ok => Code == 0; public string Tail => (Err.Length > 0 ? Err : Out).Trim() is var t && t.Length > 400 ? t[^400..] : (Err.Length > 0 ? Err : Out).Trim(); }
    public static async Task<Result> RunAsync(string exe, IEnumerable<string> args, IDictionary<string, string>? env = null, string? stdin = null, int timeoutSec = 600, string? cwd = null, bool daemon = false)
    {
        // daemon: الأمر بيسيب عملية شغّالة وراه (pg_ctl start). على ويندوز postgres بيورث أنابيب الإخراج ⇒ ReadToEnd ما بيخلصش أبداً ⇒ من غير تحويل إخراج
        if (daemon) return await RunDaemonStarterAsync(exe, args, timeoutSec);
        var psi = new ProcessStartInfo(exe) { RedirectStandardOutput = true, RedirectStandardError = true, RedirectStandardInput = stdin != null, UseShellExecute = false, CreateNoWindow = true, StandardOutputEncoding = Encoding.UTF8, StandardErrorEncoding = Encoding.UTF8 };
        foreach (var a in args) psi.ArgumentList.Add(a);
        if (cwd != null) psi.WorkingDirectory = cwd;
        if (env != null) foreach (var kv in env) psi.Environment[kv.Key] = kv.Value;
        using var p = Process.Start(psi) ?? throw new InvalidOperationException("مش قادر يشغّل " + exe);
        if (stdin != null) { await p.StandardInput.WriteAsync(stdin); p.StandardInput.Close(); }
        var so = p.StandardOutput.ReadToEndAsync(); var se = p.StandardError.ReadToEndAsync();
        using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(timeoutSec));
        try { await p.WaitForExitAsync(cts.Token); } catch (OperationCanceledException) { try { p.Kill(true); } catch { } return new Result(-1, await so, "timeout after " + timeoutSec + "s"); }
        // psql على ويندوز بيطلّع \r\n ⇒ مقارنة أسماء الملفات المتطبّقة كانت بتفشل وكل فتحة للبرنامج كانت بتعيد كل ملفات الترحيل على البيانات
        return new Result(p.ExitCode, (await so).Replace("\r\n", "\n"), (await se).Replace("\r\n", "\n"));
    }
    static async Task<Result> RunDaemonStarterAsync(string exe, IEnumerable<string> args, int timeoutSec)
    {
        var psi = new ProcessStartInfo(exe) { UseShellExecute = false, CreateNoWindow = true }; foreach (var a in args) psi.ArgumentList.Add(a);
        using var p = Process.Start(psi) ?? throw new InvalidOperationException("مش قادر يشغّل " + exe);
        using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(timeoutSec));
        try { await p.WaitForExitAsync(cts.Token); } catch (OperationCanceledException) { return new Result(-1, "", "timeout after " + timeoutSec + "s"); }
        return new Result(p.ExitCode, "", p.ExitCode == 0 ? "" : "exit " + p.ExitCode);
    }
    /// <summary>من قائمة المنافذ المفتوحة على الجهاز (فوري) — محاولة اتصال بمنفذ مقفول على ويندوز بتاخد وقت وبتهنّج النافذة.</summary>
    public static bool PortOpen(int port)
    {
        try { return System.Net.NetworkInformation.IPGlobalProperties.GetIPGlobalProperties().GetActiveTcpListeners().Any(e => e.Port == port); }
        catch { try { using var c = new TcpClient(); return c.ConnectAsync(System.Net.IPAddress.Loopback, port).Wait(400) && c.Connected; } catch { return false; } }
    }
    /// <summary>أول منفذ فاضي من عند المطلوب (برنامج تاني على الجهاز ممكن يكون واخده).</summary>
    public static int FreePort(int from, params int[] taken) { for (int p = from; p < from + 200; p++) if (!taken.Contains(p) && !PortOpen(p)) return p; return from; }
}

/// <summary>Postgres المحمول: initdb مرة واحدة ثم pg_ctl start/stop. البيانات في DataDir، السجل data/pg.log.</summary>
public sealed class PostgresService
{
    readonly MirrorConfig _cfg; readonly Action<string> _log;
    public PostgresService(MirrorConfig cfg, Action<string> log) { _cfg = cfg; _log = log; }
    public bool Up => Proc.PortOpen(_cfg.PgPort);
    public bool Initialized => File.Exists(Path.Combine(_cfg.DataDirR, "PG_VERSION"));
    public string LogPath => Path.Combine(Path.GetDirectoryName(_cfg.DataDirR) ?? _cfg.BaseDir, "pg.log");

    /// <summary>initdb بمستخدم postgres وكلمة سر mirror (scram) + تضمين postgresql.mirror.conf (المنفذ، pg_stat_statements…)</summary>
    public async Task<bool> InitAsync(string superPw, string confTemplatePath)
    {
        if (Initialized) return true;
        Directory.CreateDirectory(Path.GetDirectoryName(_cfg.DataDirR)!);
        var pwf = Path.Combine(Path.GetDirectoryName(_cfg.DataDirR)!, ".pw"); await File.WriteAllTextAsync(pwf, superPw);
        try
        {
            var r = await Proc.RunAsync(_cfg.PgBin("initdb"), new[] { "-D", _cfg.Tool(_cfg.DataDirR), "-U", "postgres", "--auth=scram-sha-256", "--pwfile=" + _cfg.Tool(pwf), "-E", "UTF8", "--locale=C", "--no-instructions" });
            if (!r.Ok) { _log("initdb فشل: " + r.Tail); return false; }
        }
        finally { try { File.Delete(pwf); } catch { } }
        var conf = File.Exists(confTemplatePath) ? await File.ReadAllTextAsync(confTemplatePath) : "listen_addresses = '127.0.0.1'\nshared_preload_libraries = 'pg_stat_statements'\n";
        conf = System.Text.RegularExpressions.Regex.Replace(conf, @"(?m)^port\s*=.*$", "port = " + _cfg.PgPort);
        await File.WriteAllTextAsync(Path.Combine(_cfg.DataDirR, "postgresql.mirror.conf"), conf);
        await File.AppendAllTextAsync(Path.Combine(_cfg.DataDirR, "postgresql.conf"), "\ninclude 'postgresql.mirror.conf'\n");
        await File.WriteAllTextAsync(Path.Combine(_cfg.DataDirR, "pg_hba.conf"), "# Local Mirror: loopback only, passwords (scram)\nhost all all 127.0.0.1/32 scram-sha-256\nhost all all ::1/128 scram-sha-256\n");
        _log("Postgres: initdb تم في " + _cfg.DataDirR);
        return true;
    }
    public async Task<bool> StartAsync()
    {
        if (Up)
        {
            if (await OursAsync()) return true;
            var np = Proc.FreePort(_cfg.PgPort + 1, _cfg.Port, _cfg.PostgrestPort); _log($"المنفذ {_cfg.PgPort} مشغول ببرنامج تاني — هنستخدم {np}"); _cfg.PgPort = np; _cfg.Save();
        }
        if (!Initialized) { _log("Postgres: مفيش بيانات (initdb الأول)"); return false; }
        var r = await Proc.RunAsync(_cfg.PgBin("pg_ctl"), new[] { "-D", _cfg.Tool(_cfg.DataDirR), "-l", _cfg.Tool(LogPath), "-w", "-t", "60", "-o", "-p " + _cfg.PgPort, "start" }, timeoutSec: 90, daemon: true);
        if (!r.Ok && !Up) { _log("Postgres مش راضي يشتغل: " + r.Tail + " — التفاصيل في data\\pg.log"); return false; }
        _log("Postgres شغال على 127.0.0.1:" + _cfg.PgPort); return true;
    }
    /// <summary>اللي على المنفذ ده هو قاعدتنا (pg_ctl status على نفس فولدر البيانات)؟</summary>
    async Task<bool> OursAsync() => Initialized && (await Proc.RunAsync(_cfg.PgBin("pg_ctl"), new[] { "-D", _cfg.Tool(_cfg.DataDirR), "status" }, timeoutSec: 20)).Ok;
    public async Task StopAsync()
    {
        if (!Initialized || !await OursAsync()) return;
        var r = await Proc.RunAsync(_cfg.PgBin("pg_ctl"), new[] { "-D", _cfg.Tool(_cfg.DataDirR), "-m", "fast", "-w", "-t", "30", "stop" }, timeoutSec: 45);
        _log(r.Ok ? "Postgres اتقفل" : "Postgres قفل: " + r.Tail);
    }
}

/// <summary>PostgREST الأصلي (ملف واحد): jwt-secret = سر البوابة ومن غير دور anon ⇒ اللي يناديه مباشرة على منفذه بياخد 401. (anonRole = تشغيل السحابة الوهمية في الاختبار بس)</summary>
public sealed class PostgrestService : IDisposable
{
    readonly MirrorConfig _cfg; readonly Action<string> _log; Process? _p; string? _confPath;
    public PostgrestService(MirrorConfig cfg, Action<string> log) { _cfg = cfg; _log = log; }
    public bool Up => Proc.PortOpen(_cfg.PostgrestPort);
    public static string Conf(MirrorConfig cfg, string authenticatorPw, string jwtSecret, bool anonRole = false) =>
        "# Local Mirror - generated; do not edit (regenerated on every start)\n" +
        $"db-uri = \"postgres://authenticator:{Uri.EscapeDataString(authenticatorPw)}@127.0.0.1:{cfg.PgPort}/{cfg.DbName}\"\n" +
        "db-schemas = \"public\"\n" + (anonRole ? "db-anon-role = \"anon\"\n" : "") + "db-extra-search-path = \"public, extensions\"\n" +
        $"jwt-secret = \"{jwtSecret}\"\njwt-role-claim-key = \".role\"\n" +
        $"server-host = \"127.0.0.1\"\nserver-port = {cfg.PostgrestPort}\n" +
        "db-pool = 10\ndb-pool-acquisition-timeout = 10\nlog-level = \"error\"\n";
    public async Task<bool> StartAsync(string authenticatorPw, string jwtSecret, bool anonRole = false)
    {
        if (_p is { HasExited: false } && Up) return true;
        KillOrphans();
        if (Up) { var np = Proc.FreePort(_cfg.PostgrestPort + 1, _cfg.Port, _cfg.PgPort); _log($"المنفذ {_cfg.PostgrestPort} مشغول ببرنامج تاني — هنستخدم {np}"); _cfg.PostgrestPort = np; _cfg.Save(); }
        var dir = Path.Combine(_cfg.BaseDir, "data"); Directory.CreateDirectory(dir);
        _confPath = Path.Combine(dir, "postgrest.conf");
        await File.WriteAllTextAsync(_confPath, Conf(_cfg, authenticatorPw, jwtSecret, anonRole));
        if (!OperatingSystem.IsWindows()) { try { File.SetUnixFileMode(_confPath, UnixFileMode.UserRead | UnixFileMode.UserWrite); } catch { } }
        var psi = new ProcessStartInfo(_cfg.PostgrestExe()) { UseShellExecute = false, CreateNoWindow = true, RedirectStandardError = true, RedirectStandardOutput = true };
        psi.ArgumentList.Add(_cfg.Tool(_confPath));
        // postgrest.exe محتاج LIBPQ.dll وأخواتها ⇒ موجودين في pgsql\bin بتاع Postgres المحمول (من غيرها بيقفل فوراً بكود 0xC0000135)
        if (OperatingSystem.IsWindows()) psi.Environment["PATH"] = _cfg.PgBinPath + ";" + Environment.GetEnvironmentVariable("PATH");
        try { _p = Process.Start(psi); } catch (Exception e) { _log("PostgREST مش موجود (" + _cfg.PostgrestExe() + "): " + e.Message); return false; }
        if (_p == null) return false;
        _p.ErrorDataReceived += (_, e) => { if (!string.IsNullOrWhiteSpace(e.Data) && !System.Text.RegularExpressions.Regex.IsMatch(e.Data, "Schema cache|Config reloaded|Successfully connected|Received a|Listening for|Starting PostgREST")) _log("PostgREST: " + e.Data); }; _p.BeginErrorReadLine(); _p.BeginOutputReadLine();
        for (int i = 0; i < 100 && !Up; i++) { if (_p.HasExited) { _log("PostgREST وقف (كود " + _p.ExitCode + ")"); return false; } await Task.Delay(100); }
        _log(Up ? "PostgREST شغال على 127.0.0.1:" + _cfg.PostgrestPort : "PostgREST ما فتحش المنفذ"); return Up;
    }
    /// <summary>postgrest فاضل من مرة سابقة (البرنامج اتقفل فجأة) — نفس الملف بتاعنا بس.</summary>
    void KillOrphans()
    {
        if (!OperatingSystem.IsWindows()) return;
        foreach (var p in Process.GetProcessesByName("postgrest"))
            try { var f = p.MainModule?.FileName ?? ""; if (f.Equals(_cfg.PostgrestExe(), StringComparison.OrdinalIgnoreCase) || f.StartsWith(_cfg.BaseDir, StringComparison.OrdinalIgnoreCase)) { p.Kill(); p.WaitForExit(3000); _log("PostgREST قديم اتقفل"); } } catch { } finally { p.Dispose(); }
    }
    public void Stop() { try { if (_p != null && !_p.HasExited) { _p.Kill(true); _p.WaitForExit(3000); } } catch { } _p = null; try { if (_confPath != null) File.Delete(_confPath); } catch { } }
    public void Dispose() => Stop();
}
