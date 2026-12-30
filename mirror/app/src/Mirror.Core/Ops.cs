// Smart Manager Local Mirror — (0.3.9) «عامل العمليات»: الجهاز الدايم بيشغّل مهام GitHub Actions (مزامنة أرصدة البنوك · التحويلات · الإقرار الضريبي · الاستكشاف) **محلياً**
//   بنفس سكربتات tools/bm و tools/vat (بتتنسخ مع البرنامج في <base>\tools) عن طريق tools/opsw/runner.mjs على Node محمول + Playwright + متصفح (OpsRuntime — «تنزيل بيئة التشغيل» بالبصمات).
//   · التوجيه في السحابة (ملف 858): دالة الحافة bm بتسأل ops_enqueue قبل GitHub — الجهاز حي (نبضة ≤ 60 ث) + النوع مفتوح عنده + بيئته جاهزة + p2.ops_device = true ⇒ المهمة هنا، غير كده GitHub زي النهاردة.
//   · الدورة (OpsWorker): كل 10 ث ops_take(p_worker, p_kinds, p_env) بتوكن mirror (نفس مستخدم المزامنة) ⇒ مهمة ⇒ runner.mjs كعملية ابن بمهلة ⇒ ops_beat كل 20 ث وهي شغالة ⇒ ops_done.
//     {off:true} ⇒ تراجع 3 دقايق · فشل الدخول ⇒ تراجع 12 دقيقة · net ≠ ok أو الطوارئ ⇒ ولا نداء · قفل ملف (data/ops.lock) ⇒ نسخة واحدة من البرنامج بس هي العامل.
//   · الأمان: كل نوع مقفول افتراضياً (OpsKinds) — **التحويل** لازم يتفتح صراحة، ومن غيره المشغّل بيحوّل أي مهمة تحويل جافة (OPSW_ALLOW_TRANSFER). نموذج OTP/التأكيد زي ما هو في القاعدة/تليجرام.
//     الأسرار (مفتاح الخدمة SB_KEY اللي السكربتات محتاجاه زي الـworkflows + كلمة سر النسخة) في ops_secrets.dat (DPAPI على ويندوز) — write-only، آخر 4 حروف بس، وبتتحجب من كل سطر سجل.
//     ⚠ ده أول مرة مفتاح الخدمة يتخزن على جهاز (README كان بيرفضه) — بموافقة المالك على «عامل العمليات»؛ من غيره العامل مش بيشتغل (why=no-key).
//   · النسخة المشفّرة (OpsBackup): آخر smp_*.dump ⇒ .smpb (PBKDF2-SHA256 200k + AES-256-GCM) في data/opsbak + تدوير 14 يومية + 8 أسبوعية + نسخة لفولدر اختياري (Google Drive مثلاً). فك: tools/opsw/backup_decrypt.mjs.
//   · الجسر (OpsBridge): تثبيت/إزالة GitHub self-hosted runner كخدمة ويندوز للريبو العام — اختياري، بصمة الإصدار من صفحة الإصدارات، التوكن بيتستخدم مرة ومش بيتخزن.
using System.Diagnostics;
using System.IO.Compression;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace Mirror;

/// <summary>أسرار العامل — ملف لوحده (ops_secrets.dat). مفيش قراءة من الشاشة أبداً.</summary>
public sealed class OpsSecrets
{
    public string SbKey { get; set; } = "";        // مفتاح الخدمة (SB_KEY في الـworkflows) — السكربتات بتكتب في bm_jobs/bm_balances… بيه
    public string BackupPass { get; set; } = "";   // كلمة سر النسخة المشفّرة (.smpb)
    static readonly byte[] Ent = Encoding.UTF8.GetBytes("SmartManagerMirror.ops.v1");
    public static OpsSecrets LoadOrCreate(string path, ISecretProtector p, Action<string>? log = null)
    {
        if (!File.Exists(path)) return new OpsSecrets();
        try { return JsonSerializer.Deserialize<OpsSecrets>(Encoding.UTF8.GetString(p.Unprotect(File.ReadAllBytes(path), Ent))) ?? new OpsSecrets(); }
        catch (Exception e) { log?.Invoke("⚠ ops_secrets.dat مش بيتقرا (" + e.GetType().Name + ") — عامل العمليات هيبدأ من غير أسرار"); return new OpsSecrets(); }
    }
    public void Save(string path, ISecretProtector p)
    {
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        var tmp = path + ".tmp"; File.WriteAllBytes(tmp, p.Protect(Encoding.UTF8.GetBytes(JsonSerializer.Serialize(this)), Ent));
        if (!OperatingSystem.IsWindows()) { try { File.SetUnixFileMode(tmp, UnixFileMode.UserRead | UnixFileMode.UserWrite); } catch { } }
        File.Move(tmp, path, true);
    }
    public object Masked() => new { sbKey = SbKey.Length > 0 ? "••••" + EmergencySecrets.Last4(SbKey) : "", backupPass = BackupPass.Length > 0 ? "محفوظة" : "", sbReady = SbKey.Length > 0, backupReady = BackupPass.Length > 0 };
    /// <summary>حفظ من الشاشة: الفاضي ما بيمسحش · «••••» ما بيتخزنش · clear:[names] بيمسح. مفتاح الخدمة لازم يكون JWT بدور service_role (مش anon).</summary>
    public (bool changed, string err) Apply(JsonElement b)
    {
        if (b.ValueKind != JsonValueKind.Object) return (false, "بيانات غير صالحة.");
        string S(string k) => b.TryGetProperty(k, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString()!.Trim() : "";
        var changed = false; var key = S("sbKey");
        if (key.Length > 0 && !key.StartsWith("••••", StringComparison.Ordinal))
        {
            if (!CloudDiscovery.IsServiceRole(key)) return (false, "المفتاح المطلوب هنا هو مفتاح الخدمة (service_role) — ده مش هو.");
            if (key != SbKey) { SbKey = key; changed = true; }
        }
        var bp = S("backupPass"); if (bp.Length > 0 && !bp.StartsWith("••••", StringComparison.Ordinal) && bp != BackupPass) { if (bp.Length < 12) return (false, "كلمة سر النسخة لازم تكون 12 حرف على الأقل."); BackupPass = bp; changed = true; }
        if (b.TryGetProperty("clear", out var c) && c.ValueKind == JsonValueKind.Array)
            foreach (var x in c.EnumerateArray()) { var n = x.GetString(); if (n == "sbKey" && SbKey.Length > 0) { SbKey = ""; changed = true; } if (n == "backupPass" && BackupPass.Length > 0) { BackupPass = ""; changed = true; } }
        return (changed, "");
    }
}

/// <summary>بيئة التشغيل: Node المحمول + playwright/xlsx + المتصفح في &lt;base&gt;\runtime — بالنسخ والبصمات من tools/opsw/runtime.json. التنزيل خطوة خطوة بتقدّم ظاهر في الشاشة.</summary>
public sealed class OpsRuntime
{
    readonly MirrorConfig _cfg; readonly Action<string> _log; readonly HttpMessageHandler? _h;
    /// <summary>تشغيل عملية (قابل للاستبدال في الاختبار): exe, args, env, cwd ⇒ نتيجة.</summary>
    public Func<string, string[], IDictionary<string, string>?, string?, int, Task<Proc.Result>> Run { get; init; } = (exe, a, env, cwd, t) => Proc.RunAsync(exe, a, env, null, t, cwd);
    public OpsRuntime(MirrorConfig cfg, Action<string> log, HttpMessageHandler? handler = null) { _cfg = cfg; _log = log; _h = handler; }
    public string Dir => _cfg.OpsRuntimeDirR;
    public string ToolsDir { get; init; } = "";
    string Tools => ToolsDir.Length > 0 ? ToolsDir : Path.Combine(_cfg.BaseDir, "tools");
    public string RunnerScript => Path.Combine(Tools, "opsw", "runner.mjs");
    public string NodeExe { get; init; } = "";
    public string Node => NodeExe.Length > 0 ? NodeExe : Path.Combine(Dir, "node", OperatingSystem.IsWindows() ? "node.exe" : "node");
    public string PwModule => Path.Combine(Dir, "pw", "node_modules", "playwright", "index.js");
    public string XlsxModule => Path.Combine(Dir, "pw", "node_modules", "xlsx", "xlsx.js");
    public string Browsers => Path.Combine(Dir, "browsers");
    public sealed record Manifest(string NodeVersion, string NodeUrl, string NodeSha, string NodeDir, string Playwright, string Xlsx, string RunnerUrl);
    public Manifest? ReadManifest()
    {
        try
        {
            using var d = JsonDocument.Parse(File.ReadAllText(Path.Combine(Tools, "opsw", "runtime.json"))); var r = d.RootElement; var n = r.GetProperty("node");
            return new(n.GetProperty("version").GetString()!, n.GetProperty("url").GetString()!, n.GetProperty("sha256").GetString()!.ToLowerInvariant(), n.GetProperty("dir").GetString()!, r.GetProperty("playwright").GetString()!, r.GetProperty("xlsx").GetString()!, r.TryGetProperty("runner", out var ru) && ru.TryGetProperty("url", out var uu) ? uu.GetString() ?? "" : "");
        }
        catch { return null; }
    }
    static string PkgVersion(string pkgJson) { try { using var d = JsonDocument.Parse(File.ReadAllText(pkgJson)); return d.RootElement.GetProperty("version").GetString() ?? ""; } catch { return ""; } }
    string Browser() { try { return Directory.Exists(Browsers) ? Directory.GetDirectories(Browsers).Select(Path.GetFileName).FirstOrDefault(n => n!.StartsWith("chromium", StringComparison.Ordinal)) ?? "" : ""; } catch { return ""; } }
    /// <summary>جاهزة؟ (Node + playwright بنفس نسخة الملف + متصفح + runner.mjs). الكائن ده هو p_env اللي بيتبعت في النبضة (من غير أي مسار).</summary>
    public (bool ready, object env, string why) Check()
    {
        var m = ReadManifest(); var node = File.Exists(Node); var pw = PkgVersion(Path.Combine(Dir, "pw", "node_modules", "playwright", "package.json")); var br = Browser(); var runner = File.Exists(RunnerScript);
        var why = m == null ? "no-manifest" : !runner ? "no-runner" : !node ? "no-node" : pw.Length == 0 ? "no-playwright" : pw != m.Playwright ? "playwright-version" : br.Length == 0 ? "no-browser" : "";
        return (why.Length == 0, new { ready = why.Length == 0, node = node ? m?.NodeVersion ?? "?" : "", pw, browser = br, ver = MirrorConfig.Version }, why);
    }
    public string Step { get; private set; } = ""; public int Pct { get; private set; } public bool Installing { get; private set; } public string LastError { get; private set; } = "";
    public object Status() { var (ready, env, why) = Check(); return new { ready, why, env, installing = Installing, step = Step, pct = Pct, lastError = LastError, dir = Dir, sizeMb = SizeMb() }; }
    double SizeMb() { try { if (!Directory.Exists(Dir)) return 0; long n = 0; foreach (var f in new DirectoryInfo(Dir).EnumerateFiles("*", SearchOption.AllDirectories)) n += f.Length; return Math.Round(n / 1048576.0); } catch { return 0; } }
    readonly SemaphoreSlim _one = new(1, 1);
    /// <summary>تنزيل Node (بصمة SHA-256 من الملف) ⇒ فك ⇒ npm ci (قفل tools/opsw/pw) ⇒ playwright install --only-shell chromium. أي بصمة غلط ⇒ الملف بيتمسح ومفيش فك.</summary>
    public async Task<(bool ok, string msg)> InstallAsync(CancellationToken ct = default)
    {
        if (!await _one.WaitAsync(0, ct)) return (false, "التنزيل شغّال بالفعل.");
        Installing = true; LastError = "";
        try
        {
            var m = ReadManifest(); if (m == null) return Fail("ملف runtime.json مش موجود مع البرنامج — أعد تثبيت نسخة الجهاز.");
            Directory.CreateDirectory(Dir); var dl = Path.Combine(Dir, "dl"); Directory.CreateDirectory(dl);
            if (!File.Exists(Node))
            {
                Set("تنزيل Node " + m.NodeVersion, 5); var zip = Path.Combine(dl, "node.zip");
                var (dok, derr) = await DownloadAsync(m.NodeUrl, zip, m.NodeSha, p => Set("تنزيل Node " + m.NodeVersion, 5 + p * 30 / 100), ct); if (!dok) return Fail(derr);
                Set("فك Node", 40); var tmp = Path.Combine(dl, "node_x"); if (Directory.Exists(tmp)) Directory.Delete(tmp, true);
                ZipFile.ExtractToDirectory(zip, tmp); var inner = Path.Combine(tmp, m.NodeDir); if (!Directory.Exists(inner)) return Fail("محتوى ملف Node مش متوقع.");
                var dst = Path.Combine(Dir, "node"); if (Directory.Exists(dst)) Directory.Delete(dst, true); Directory.Move(inner, dst); Directory.Delete(tmp, true); File.Delete(zip);
            }
            var pwDir = Path.Combine(Dir, "pw"); Directory.CreateDirectory(pwDir);
            foreach (var f in new[] { "package.json", "package-lock.json" }) { var src = Path.Combine(Tools, "opsw", "pw", f); if (!File.Exists(src)) return Fail("ملف " + f + " مش موجود مع البرنامج."); File.Copy(src, Path.Combine(pwDir, f), true); }
            if (PkgVersion(Path.Combine(pwDir, "node_modules", "playwright", "package.json")) != m.Playwright)
            {
                Set("تثبيت playwright " + m.Playwright + " + xlsx " + m.Xlsx, 45);
                var npm = Path.Combine(Dir, "node", "node_modules", "npm", "bin", "npm-cli.js");
                var r = await Run(Node, new[] { npm, "ci", "--no-audit", "--no-fund", "--ignore-scripts", "--loglevel=error" }, new Dictionary<string, string> { ["PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD"] = "1" }, pwDir, 900);
                if (!r.Ok) return Fail("npm ci: " + AdminApi.Scrub(r.Tail));
            }
            if (Browser().Length == 0)
            {
                Set("تنزيل المتصفح (Chromium headless shell ≈ 95 ميجا)", 70);
                var r = await Run(Node, new[] { Path.Combine(pwDir, "node_modules", "playwright", "cli.js"), "install", "--only-shell", "chromium" }, new Dictionary<string, string> { ["PLAYWRIGHT_BROWSERS_PATH"] = Browsers }, pwDir, 1200);
                if (!r.Ok) return Fail("playwright install: " + AdminApi.Scrub(r.Tail));
            }
            try { Directory.Delete(dl, true); } catch { }
            var (ready, _, why) = Check(); Set(ready ? "جاهزة ✓" : "ناقصة: " + why, 100);
            _log("بيئة التشغيل: " + (ready ? "اتثبّتت ✓ (" + SizeMb() + " ميجا)" : "لسه ناقصة: " + why));
            return ready ? (true, "بيئة التشغيل جاهزة.") : (false, "لسه ناقصة: " + why);
        }
        catch (OperationCanceledException) { return Fail("اتلغى."); }
        catch (Exception e) { return Fail(e.GetType().Name + ": " + AdminApi.Scrub(e.Message)); }
        finally { Installing = false; _one.Release(); }
    }
    (bool, string) Fail(string m) { LastError = m; Step = "✖ " + m; _log("بيئة التشغيل ✖ " + m); return (false, m); }
    void Set(string s, int p) { Step = s; Pct = p; }
    /// <summary>تنزيل لملف مع حساب SHA-256 أثناء النزول — بصمة مختلفة ⇒ مسح الملف ورفض.</summary>
    public async Task<(bool ok, string err)> DownloadAsync(string url, string dest, string sha256, Action<int>? progress, CancellationToken ct)
    {
        if (!Regex.IsMatch(sha256, "^[a-f0-9]{64}$")) return (false, "البصمة لازم تكون 64 حرف hex.");
        using var http = _h == null ? new HttpClient() : new HttpClient(_h, disposeHandler: false); http.Timeout = TimeSpan.FromMinutes(30);
        try
        {
            using var res = await http.GetAsync(url, HttpCompletionOption.ResponseHeadersRead, ct); if (!res.IsSuccessStatusCode) return (false, "التنزيل رجع " + (int)res.StatusCode + " — " + new Uri(url).Host);
            var total = res.Content.Headers.ContentLength ?? -1; long got = 0; using var sha = IncrementalHash.CreateHash(HashAlgorithmName.SHA256);
            await using (var fs = new FileStream(dest, FileMode.Create, FileAccess.Write, FileShare.None, 1 << 16)) await using (var s = await res.Content.ReadAsStreamAsync(ct))
            { var buf = new byte[1 << 16]; int n; while ((n = await s.ReadAsync(buf, ct)) > 0) { await fs.WriteAsync(buf.AsMemory(0, n), ct); sha.AppendData(buf, 0, n); got += n; if (total > 0) progress?.Invoke((int)(got * 100 / total)); } }
            var hex = Convert.ToHexString(sha.GetHashAndReset()).ToLowerInvariant();
            if (hex != sha256) { try { File.Delete(dest); } catch { } return (false, "البصمة مش مطابقة (" + hex[..12] + "… ≠ " + sha256[..12] + "…) — الملف اتمسح ومفيش تثبيت."); }
            return (true, "");
        }
        catch (OperationCanceledException) { throw; }
        catch (Exception e) { try { File.Delete(dest); } catch { } return (false, "التنزيل تعذّر: " + e.GetType().Name); }
    }
}

/// <summary>النسخة المشفّرة: smp_*.dump ⇒ .smpb (PBKDF2-SHA256 200000 + AES-256-GCM). الصيغة: "SMPB1" · salt16 · nonce12 · iter(int32 LE) · ciphertext · tag16.</summary>
public sealed class OpsBackup
{
    public const int Iterations = 200_000; static readonly byte[] Magic = Encoding.ASCII.GetBytes("SMPB1");
    readonly MirrorConfig _cfg; readonly Action<string> _log;
    public OpsBackup(MirrorConfig cfg, Action<string> log) { _cfg = cfg; _log = log; }
    public string Dir => Path.Combine(_cfg.BaseDir, "data", "opsbak");
    public static byte[] Key(string pass, byte[] salt, int iter) => Rfc2898DeriveBytes.Pbkdf2(Encoding.UTF8.GetBytes(pass), salt, iter, HashAlgorithmName.SHA256, 32);
    public static void Encrypt(string src, string dst, string pass)
    {
        var plain = File.ReadAllBytes(src); var salt = RandomNumberGenerator.GetBytes(16); var nonce = RandomNumberGenerator.GetBytes(12); var tag = new byte[16]; var ct = new byte[plain.Length];
        using (var aes = new AesGcm(Key(pass, salt, Iterations), 16)) aes.Encrypt(nonce, plain, ct, tag, Magic);
        var tmp = dst + ".tmp";
        using (var fs = new FileStream(tmp, FileMode.Create)) { fs.Write(Magic); fs.Write(salt); fs.Write(nonce); fs.Write(BitConverter.GetBytes(Iterations)); fs.Write(ct); fs.Write(tag); }
        File.Move(tmp, dst, true);
    }
    public static byte[] Decrypt(string src, string pass)
    {
        var all = File.ReadAllBytes(src); if (all.Length < 5 + 16 + 12 + 4 + 16 || !all.AsSpan(0, 5).SequenceEqual(Magic)) throw new InvalidDataException("مش ملف .smpb");
        var salt = all.AsSpan(5, 16).ToArray(); var nonce = all.AsSpan(21, 12).ToArray(); var iter = BitConverter.ToInt32(all, 33); var ct = all.AsSpan(37, all.Length - 37 - 16); var tag = all.AsSpan(all.Length - 16, 16);
        var plain = new byte[ct.Length]; using var aes = new AesGcm(Key(pass, salt, iter), 16); aes.Decrypt(nonce, ct, tag, plain, Magic); return plain;
    }
    public static string FileName(DateOnly d) => "smpb_" + d.ToString("yyyy-MM-dd") + ".smpb";
    static DateOnly? DateOf(string name) => Regex.Match(Path.GetFileName(name), @"^smpb_(\d{4}-\d\d-\d\d)\.smpb$") is { Success: true } m && DateOnly.TryParseExact(m.Groups[1].Value, "yyyy-MM-dd", out var d) ? d : null;
    /// <summary>التدوير (دالة صافية): بنحتفظ بأحدث 14 يوماً + أحدث ملف في كل أسبوع من آخر 8 أسابيع قبلهم — الباقي بيتمسح.</summary>
    public static IReadOnlyList<string> ToDelete(IEnumerable<string> names, int daily = 14, int weekly = 8)
    {
        var dated = names.Select(n => (n, d: DateOf(n))).Where(x => x.d != null).OrderByDescending(x => x.d).ToList();
        var keep = new HashSet<string>(dated.Take(daily).Select(x => x.n)); var weeks = new HashSet<(int, int)>();
        foreach (var x in dated.Skip(daily)) { var d = x.d!.Value; var wk = (System.Globalization.ISOWeek.GetYear(d.ToDateTime(TimeOnly.MinValue)), System.Globalization.ISOWeek.GetWeekOfYear(d.ToDateTime(TimeOnly.MinValue))); if (weeks.Count < weekly && weeks.Add(wk)) keep.Add(x.n); else if (weeks.Contains(wk) || weeks.Count >= weekly) { } }
        return dated.Where(x => !keep.Contains(x.n)).Select(x => x.n).ToList();
    }
    /// <summary>ملفات archive\arc_*.jsonl.gz ⇒ arc_*.smpb بنفس الصيغة وكلمة السر، هنا وفي الفولدر الإضافي — الناقص أو الأقدم من أصله بس. ما بيتمسحوش مع التدوير.</summary>
    static bool Opens(string f, string pass) { try { Decrypt(f, pass); return true; } catch { return false; } }   // كلمة السر اتغيّرت أو الملف تلف ⇒ يتشفّر من جديد
    int Archive(string pass)
    {
        var src = Path.Combine(_cfg.BackupDirR, "archive"); if (!Directory.Exists(src)) return 0; var n = 0;
        foreach (var f in Directory.GetFiles(src, "arc_*.jsonl.gz"))
        {
            var name = Path.GetFileName(f).Replace(".jsonl.gz", ".smpb"); var dst = Path.Combine(Dir, name); var t = File.GetLastWriteTimeUtc(f);
            if (!File.Exists(dst) || File.GetLastWriteTimeUtc(dst) < t || !Opens(dst, pass)) { Encrypt(f, dst, pass); n++; }
            if (_cfg.OpsBackupDir.Length > 0) try { Directory.CreateDirectory(_cfg.OpsBackupDir); var o = Path.Combine(_cfg.OpsBackupDir, name); if (!File.Exists(o) || new FileInfo(o).Length != new FileInfo(dst).Length || File.GetLastWriteTimeUtc(o) < File.GetLastWriteTimeUtc(dst)) File.Copy(dst, o, true); } catch { }
        }
        return n;
    }
    public IEnumerable<object> List() { try { return Directory.Exists(Dir) ? new DirectoryInfo(Dir).GetFiles("smpb_*.smpb").OrderByDescending(f => f.Name, StringComparer.Ordinal).Take(30).Select(f => (object)new { name = f.Name, mb = Math.Round(f.Length / 1048576.0, 1), at = f.LastWriteTime.ToString("yyyy-MM-dd HH:mm") }).ToList() : Array.Empty<object>(); } catch { return Array.Empty<object>(); } }
    /// <summary>آخر smp_*.dump ⇒ مشفّر ⇒ تدوير ⇒ نسخة للفولدر الإضافي (لو متضبّط ومتاح). بيرجع نص للسجل.</summary>
    public async Task<(bool ok, string msg)> RunAsync(string pass, DateOnly today)
    {
        if (pass.Length == 0) return (false, "كلمة سر النسخة المشفّرة مش متضبّطة.");
        string? src; try { src = Directory.Exists(_cfg.BackupDirR) ? Directory.GetFiles(_cfg.BackupDirR, "smp_????-??-??.dump").OrderByDescending(f => f, StringComparer.Ordinal).FirstOrDefault() : null; } catch { src = null; }
        if (src == null) return (false, "مفيش نسخة smp_*.dump في فولدر النسخ لسه.");
        try
        {
            Directory.CreateDirectory(Dir); var dst = Path.Combine(Dir, FileName(today)); var t0 = DateTime.UtcNow;
            await Task.Run(() => Encrypt(src, dst, pass));
            var arc = await Task.Run(() => Archive(pass));   // (906) النسخة اليومية من غير محتوى الأرشيف ⇒ ملفاته بتتشفّر معاها (المتغيّر بس)
            var del = ToDelete(Directory.GetFiles(Dir, "smpb_*.smpb").Select(Path.GetFileName)!); foreach (var n in del) { try { File.Delete(Path.Combine(Dir, n!)); } catch { } }
            var copy = ""; if (_cfg.OpsBackupDir.Length > 0) { try { Directory.CreateDirectory(_cfg.OpsBackupDir); File.Copy(dst, Path.Combine(_cfg.OpsBackupDir, FileName(today)), true); foreach (var n in ToDelete(Directory.GetFiles(_cfg.OpsBackupDir, "smpb_*.smpb").Select(Path.GetFileName)!)) { try { File.Delete(Path.Combine(_cfg.OpsBackupDir, n!)); } catch { } } copy = " · نسخة في الفولدر الإضافي ✓"; } catch (Exception e) { copy = " · الفولدر الإضافي ✖ " + e.GetType().Name; } }
            var msg = $"{Path.GetFileName(dst)} · {new FileInfo(dst).Length / 1048576.0:0.0} MB · {(DateTime.UtcNow - t0).TotalSeconds:0}s" + (arc > 0 ? $" · الأرشيف: {arc} ملف" : "") + (del.Count > 0 ? $" · اتشال {del.Count} قديمة" : "") + copy;
            _log("النسخة المشفّرة ✓ " + msg); return (true, msg);
        }
        catch (Exception e) { _log("النسخة المشفّرة ✖ " + e.Message); return (false, e.Message); }
    }
}

public sealed record OpsJob(long Id, string Kind, long? Ref, string Args, int AgeS) { public string Key { get; init; } = ""; public IReadOnlyDictionary<string, string> Vars { get; init; } = new Dictionary<string, string>(); }   // (0.4.4) Key = إذن مؤقت للمهمة دي بس · Vars = متغيّرات BM_ من السحابة
public sealed record OpsResult(bool Ok, int Rc, int Ms, string Err, string Note);
/// <summary>مشغّل مهمة واحدة — قابل للاستبدال في الاختبار.</summary>
public interface IJobRunner { Task<OpsResult> RunAsync(OpsJob job, IReadOnlyDictionary<string, string> env, TimeSpan budget, Action<string> log, CancellationToken ct); }

/// <summary>المشغّل الحقيقي: node runner.mjs --kind … كعملية ابن؛ كل سطر JSON بيتحجب وبيتسجّل؛ النتيجة من حدث done (أو كود الخروج).</summary>
public sealed class NodeJobRunner : IJobRunner
{
    readonly OpsRuntime _rt; public NodeJobRunner(OpsRuntime rt) { _rt = rt; }
    public async Task<OpsResult> RunAsync(OpsJob job, IReadOnlyDictionary<string, string> env, TimeSpan budget, Action<string> log, CancellationToken ct)
    {
        var psi = new ProcessStartInfo(_rt.Node) { UseShellExecute = false, RedirectStandardOutput = true, RedirectStandardError = true, CreateNoWindow = true, WorkingDirectory = Path.GetDirectoryName(_rt.RunnerScript) };
        foreach (var a in new[] { _rt.RunnerScript, "--kind", job.Kind, "--tools", Path.GetDirectoryName(Path.GetDirectoryName(_rt.RunnerScript))!, "--args", job.Args.Length > 0 ? job.Args : "{}" }) psi.ArgumentList.Add(a);
        if (job.Ref is { } r) { psi.ArgumentList.Add("--ref"); psi.ArgumentList.Add(r.ToString()); }
        if (env.TryGetValue("OPSW_WORKER", out var w)) { psi.ArgumentList.Add("--worker"); psi.ArgumentList.Add(w); }
        foreach (var (k, v) in env) psi.Environment[k] = v;
        var t0 = Environment.TickCount64; OpsResult? done = null; int lines = 0;
        using var p = new Process { StartInfo = psi }; try { if (!p.Start()) return new(false, -2, 0, "spawn failed", ""); } catch (Exception e) { return new(false, -2, 0, "spawn: " + e.GetType().Name, ""); }
        void Line(string? l)
        {
            if (string.IsNullOrWhiteSpace(l)) return; lines++;
            try
            {
                using var d = JsonDocument.Parse(l); var o = d.RootElement; var ev = o.TryGetProperty("ev", out var e) ? e.GetString() : "";
                if (ev == "done") done = new(o.TryGetProperty("ok", out var ok) && ok.ValueKind == JsonValueKind.True, o.TryGetProperty("rc", out var rc) && rc.ValueKind == JsonValueKind.Number ? rc.GetInt32() : 1, 0, o.TryGetProperty("err", out var er) && er.ValueKind == JsonValueKind.String ? er.GetString()! : "", o.TryGetProperty("note", out var nt) && nt.ValueKind == JsonValueKind.String ? nt.GetString()! : "");
                else if (ev == "log" && lines <= 300) log("  " + (o.TryGetProperty("line", out var ln) ? ln.GetString() : ""));
                else if (ev is "child" or "exit") log("  " + ev + " " + (ev == "child" ? o.GetProperty("script").GetString() : "rc=" + o.GetProperty("rc")));
            }
            catch { if (lines <= 300) log("  " + l); }
        }
        p.OutputDataReceived += (_, e) => Line(e.Data); p.ErrorDataReceived += (_, e) => Line(e.Data); p.BeginOutputReadLine(); p.BeginErrorReadLine();
        using var cts = CancellationTokenSource.CreateLinkedTokenSource(ct); cts.CancelAfter(budget);
        try { await p.WaitForExitAsync(cts.Token); }
        catch (OperationCanceledException) { try { p.Kill(entireProcessTree: true); } catch { } try { await p.WaitForExitAsync(new CancellationTokenSource(5000).Token); } catch { } return new(false, -1, (int)(Environment.TickCount64 - t0), ct.IsCancellationRequested ? "cancelled" : "timeout", ""); }
        var ms = (int)(Environment.TickCount64 - t0);
        return done is { } dn ? dn with { Ms = ms } : new(p.ExitCode == 0, p.ExitCode, ms, p.ExitCode == 0 ? "" : "exit " + p.ExitCode, "");
    }
}

/// <summary>العامل نفسه: الشروط ⇒ ops_take ⇒ المشغّل (مع نبضة) ⇒ ops_done · النسخة المشفّرة في وقتها · سجل حلقي (200 سطر محجوب) + آخر 20 مهمة.</summary>
public sealed class OpsWorker : IDisposable
{
    public static readonly TimeSpan Poll = TimeSpan.FromSeconds(10), NotReady = TimeSpan.FromSeconds(20), OffBackoff = TimeSpan.FromMinutes(3), AuthBackoff = TimeSpan.FromMinutes(12), Beat = TimeSpan.FromSeconds(20);
    public static TimeSpan Budget(string kind) => kind == "balance" ? TimeSpan.FromMinutes(80) : TimeSpan.FromMinutes(20);
    readonly MirrorConfig _cfg; readonly LocalSecrets _sec; readonly OpsSecrets _os; readonly OpsRuntime _rt; readonly IJobRunner _runner; readonly Func<GatewayState> _st; readonly Action<string> _log; readonly Action _save; readonly Func<bool>? _halt;
    readonly HttpMessageHandler? _handler; CloudApi? _api; MirrorAuth? _auth; readonly CancellationTokenSource _cts = new(); Task? _loop; FileStream? _lock;
    readonly List<string> _ring = new(); readonly List<object> _jobs = new(); readonly object _lk = new();
    int _taken, _done, _failed, _polls; string _lastErr = "", _why = "off", _manual = ""; DateTime _lastAt, _lastPoll, _until; OpsJob? _cur; DateTime _curAt; DateOnly? _bakDay; string _bakLast = "";
    public OpsWorker(MirrorConfig cfg, LocalSecrets sec, OpsSecrets os, OpsRuntime rt, Func<GatewayState> st, Action<string> log, Action? saveSecrets = null, IJobRunner? runner = null, HttpMessageHandler? handler = null, Func<bool>? halt = null)
    { _cfg = cfg; _sec = sec; _os = os; _rt = rt; _runner = runner ?? new NodeJobRunner(rt); _st = st; _log = log; _save = saveSecrets ?? (() => { }); _handler = handler; _halt = halt; }
    public string Worker { get; init; } = WorkerName();
    /// <summary>(0.5.0) بوابة العمل المشتركة + فيه مهمة/تجربة/نسخة مشفّرة/تنزيل بيئة شغالة دلوقتي — للتحديث التلقائي.</summary>
    public WorkGate? Work { get; init; } volatile bool _baking; public bool Busy => _cur != null || _manual.StartsWith("▶", StringComparison.Ordinal) || _baking || _rt.Installing;
    /// <summary>(0.4.4) الاسم + جزء من رقم الجهاز — جهازين بنفس الاسم ما يتلخبطوش (الجهاز المنفّذ متسجّل بالاسم ده في السحابة).</summary>
    static string WorkerName() { var n = RenderWorker.Name(Environment.MachineName); if (n.Length > 28) n = n[..28]; var m = ArchiveService.MachineId(); return m.Length < 8 ? n : n + "-" + Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes("ops|" + m))).ToLowerInvariant()[..8]; }
    public OpsSecrets Secrets => _os; public OpsRuntime Runtime => _rt;
    /// <summary>الشروط كلها — why = أول شرط ناقص (off · no-kinds · no-key · no-runtime · locked · cloud_down/no_internet · no-cloud-user · halt · switch-off/auth).</summary>
    public bool Ready(out string why)
    {
        if (!_cfg.OpsOn) { why = "off"; return false; }
        if (_cfg.OpsKindList.Length == 0) { why = "no-kinds"; return false; }
        if (Kinds.Length == 0) { why = "no-key"; return false; }   // (0.4.4) وظائف البنوك بإذن مؤقت من السحابة — المفتاح للإقرار الضريبي بس
        if (!Lock()) { why = "locked"; return false; }
        var s = _st(); if (s.Net != NetState.Ok) { why = OnlineMonitor.Key(s.Net); return false; }
        if (_halt?.Invoke() == true) { why = "halt"; return false; }
        if (!CloudSync.Configured(_cfg, _sec)) { why = "no-cloud-user"; return false; }
        if (DateTime.UtcNow < _until) { why = _why; return false; }
        if (!_rt.Check().ready) { why = _dev == false ? "standby" : "no-runtime"; return false; }
        why = ""; return true;
    }
    /// <summary>نسخة واحدة من البرنامج بس هي العامل (قفل ملف data/ops.lock طول عمر العملية).</summary>
    bool Lock()
    {
        if (_lock != null) return true;
        try { var p = Path.Combine(_cfg.BaseDir, "data", "ops.lock"); Directory.CreateDirectory(Path.GetDirectoryName(p)!); _lock = new FileStream(p, FileMode.OpenOrCreate, FileAccess.ReadWrite, FileShare.None, 1, FileOptions.DeleteOnClose); return true; }
        catch { return false; }
    }
    public object Status()
    {
        var active = Ready(out var w); object[] jobs; string[] ring; lock (_lk) { jobs = _jobs.ToArray(); ring = _ring.TakeLast(60).ToArray(); }
        return new
        {
            on = _cfg.OpsOn, bank = _cfg.OpsBank, dev = new { mine = _dev, name = _devName }, kinds = _cfg.OpsKindList, active, why = w, worker = Worker, taken = _taken, done = _done, failed = _failed, polls = _polls, lastErr = _lastErr, lastAt = _lastAt == default ? "" : _lastAt.ToString("yyyy-MM-dd HH:mm:ss"), lastPoll = _lastPoll == default ? "" : _lastPoll.ToString("HH:mm:ss"),
            until = _until == default || _until < DateTime.UtcNow ? "" : _until.ToLocalTime().ToString("HH:mm:ss"), current = _cur == null ? null : new { _cur.Id, _cur.Kind, secs = (int)(DateTime.UtcNow - _curAt).TotalSeconds }, manual = _manual,
            runtime = _rt.Status(), secrets = _os.Masked(), backup = new { on = _cfg.OpsBackup, time = _cfg.OpsBackupTime, dir = _cfg.OpsBackupDir, last = _bakLast, day = _bakDay?.ToString("yyyy-MM-dd") ?? "", files = new OpsBackup(_cfg, _log).List() },
            bridge = OpsBridge.Status(_cfg), jobs, log = ring
        };
    }
    public void Start() { _loop ??= Task.Run(LoopAsync); }
    async Task LoopAsync()
    {
        while (!_cts.IsCancellationRequested)
        {
            if (!(Work?.Enter() ?? true)) { try { await Task.Delay(1000, _cts.Token); } catch { break; } continue; }   // (0.5.0) التحديث بيبدّل البرنامج ⇒ ما ناخدش مهمة جديدة
            TimeSpan d;
            try
            {
            var ok = Ready(out var w0); d = ok ? Poll : NotReady;
            if (w0 is "no-runtime" or "standby") try { await PrepareAsync(_cts.Token); } catch (OperationCanceledException) { break; } catch (Exception e) { Note("التجهيز: " + Short(e.Message)); }
            if (ok) { try { var r = await TickAsync(_cts.Token); if (r is TickResult.Off or TickResult.Standby) d = OffBackoff; else if (r == TickResult.Auth) d = AuthBackoff; } catch (OperationCanceledException) { break; } catch (Exception e) { Note("ops_take: " + Short(e.Message)); } }
            try { await BackupTickAsync(Scheduler.NowCairo()); } catch (Exception e) { Note("النسخة المشفّرة: " + Short(e.Message)); }
            }
            finally { Work?.Exit(); }
            try { await Task.Delay(d, _cts.Token); } catch { break; }
        }
    }
    /// <summary>النسخة المشفّرة مرة في اليوم بعد OpsBackupTime (القاهرة) — من غير سحابة.</summary>
    public async Task<bool> BackupTickAsync(DateTime nowCairo, bool force = false)
    {
        var today = DateOnly.FromDateTime(nowCairo);
        if (!force) { if (!_cfg.OpsBackup || _bakDay == today || !TimeOnly.TryParse(_cfg.OpsBackupTime, out var t) || TimeOnly.FromDateTime(nowCairo) < t) return false; }
        bool ok; string msg; _baking = true; try { (ok, msg) = await new OpsBackup(_cfg, _log).RunAsync(_os.BackupPass, today); } finally { _baking = false; } _bakLast = (ok ? "✓ " : "✖ ") + msg; if (ok || !force) _bakDay = today; Add("النسخة المشفّرة " + _bakLast); return ok;
    }
    DateTime _noteAt; string _noteLast = "";
    void Note(string m) { Add(m); if (m == _noteLast && DateTime.UtcNow - _noteAt < TimeSpan.FromMinutes(10)) return; _noteLast = m; _noteAt = DateTime.UtcNow; _log("عامل العمليات: " + m); }
    /// <summary>سطر في السجل الحلقي — محجوب (مفتاح الخدمة + كلمة السر + أنماط JWT/hex64).</summary>
    public void Add(string m) { m = Redact(m); lock (_lk) { _ring.Add(DateTime.Now.ToString("HH:mm:ss") + " " + m); if (_ring.Count > 200) _ring.RemoveRange(0, _ring.Count - 200); } }
    public string Redact(string s) { s = AdminApi.Scrub(s ?? ""); if (_os.SbKey.Length >= 8) s = s.Replace(_os.SbKey, "…"); if (_os.BackupPass.Length >= 8) s = s.Replace(_os.BackupPass, "…"); return s; }
    static bool AuthFail(Exception e) => e is CloudApiException c ? c.Status is 401 or 403 || c.Code == "42501" : e is InvalidOperationException && e.Message.Contains("دخول المزامنة");
    (CloudApi api, MirrorAuth auth) Clients() { if (_api == null) { _api = new CloudApi(_cfg, _handler); _auth = new MirrorAuth(_api, _sec, _save, _log); } return (_api, _auth!); }
    /// <summary>البيئة اللي بتتبعت للمشغّل (نفس أسماء الـworkflows) — التحويل الحقيقي بس لو النوع مفتوح. متغيّرات OpsVars: أسماء BM_/VAT_ بس وقيم قصيرة من غير أسرار.</summary>
    public Dictionary<string, string> BuildEnv(OpsJob? job = null)
    {
        var e = new Dictionary<string, string>
        {
            ["SB_URL"] = _cfg.CloudUrl, ["SB_KEY"] = _os.SbKey, ["PW_MODULE"] = _rt.PwModule, ["XLSX_MODULE"] = _rt.XlsxModule, ["PLAYWRIGHT_BROWSERS_PATH"] = _rt.Browsers,
            ["OPSW_WORKER"] = Worker, ["OPSW_ALLOW_TRANSFER"] = _cfg.OpsKindList.Contains("transfer") ? "1" : "0", ["GITHUB_ACTIONS"] = "", ["CI"] = ""
        };
        // (0.4.4) الإذن المؤقت: السكربتات بتنادي دالة الحافة bm/ops بمفتاح المهمة بدل القاعدة مباشرة بمفتاح الخدمة
        if (job is { Key.Length: > 0 } && Bank(job.Kind)) { e["SB_URL"] = _cfg.CloudUrl.TrimEnd('/') + "/functions/v1/bm/ops"; e["SB_KEY"] = job.Key; }
        foreach (var (k, v) in _cfg.OpsVars.Concat(job?.Vars ?? new Dictionary<string, string>())) if (Regex.IsMatch(k, "^(BM|VAT)_[A-Z0-9_]{1,40}$") && !Regex.IsMatch(k, "KEY|TOKEN|PASS|SECRET") && v.Length <= 200 && !AdminApi.Scrub(v).Contains('…')) e[k] = v;
        return e;
    }
    string[] Kinds => _os.SbKey.Length > 0 ? _cfg.OpsKindList : _cfg.OpsKindList.Where(Bank).ToArray();   // الإقرار الضريبي محتاج مفتاح الخدمة ⇒ من غيره ما بنطلبهوش
    static bool Bank(string k) => k is "balance" or "transfer" or "probe" or "explore";
    bool? _dev; string _devName = ""; DateTime _devAt, _instAt;
    /// <summary>(0.4.4 · ملف 917) الجهاز ده هو المنفّذ؟ أول جهاز بحساب مدير بيتسجّل لوحده · take = تبديل بضغطة المدير.</summary>
    public async Task<(bool ok, string msg)> DeviceAsync(bool take, CancellationToken ct = default)
    {
        try
        {
            var (api, auth) = Clients(); var tok = await auth.TokenAsync(ct); using var d = await api.RpcAsync("ops_dev", new { p_worker = Worker, p_name = Environment.MachineName, p_take = take }, tok, ct); var r = d.RootElement;
            bool T(string k) => r.TryGetProperty(k, out var v) && v.ValueKind == JsonValueKind.True;
            if (r.TryGetProperty("name", out var n) && n.ValueKind == JsonValueKind.String) _devName = n.GetString()!;
            if (T("off")) { _dev = null; return (false, "تنفيذ مهام البنوك من الأجهزة موقوف من السحابة."); }
            if (r.TryGetProperty("why", out _)) return (false, "الجهاز الحالي ينفّذ مهمة بنك الآن — أعد المحاولة بعد انتهائها.");
            _dev = T("mine"); _devAt = DateTime.UtcNow; if (take && _dev == true) _until = default;
            return _dev == true ? (true, "هذا الجهاز هو منفّذ مهام البنوك.") : (false, "منفّذ مهام البنوك هو الجهاز: " + _devName);
        }
        catch (Exception e) when (e is not OperationCanceledException) { _lastErr = Redact(Short(e.Message)); if (AuthFail(e)) { _why = "auth"; _until = DateTime.UtcNow + AuthBackoff; } return (false, "تعذّر سؤال السحابة: " + _lastErr); }
    }
    /// <summary>بيئة التشغيل ناقصة: السحابة بتقول مين المنفّذ (كل 10 دقايق)، والمنفّذ بس بينزّلها لوحده — محاولة كل نص ساعة ومساحة فاضية ≥ 1.5 جيجا.</summary>
    public async Task PrepareAsync(CancellationToken ct = default)
    {
        if (!_cfg.OpsOn || !_cfg.OpsKindList.Any(Bank) || _rt.Installing) return;
        if (_dev != true || DateTime.UtcNow - _devAt > TimeSpan.FromMinutes(10)) { if (DateTime.UtcNow - _devAt < TimeSpan.FromMinutes(3)) return; _devAt = DateTime.UtcNow; await DeviceAsync(false, ct); }
        if (_dev != true || _rt.Check().ready || DateTime.UtcNow - _instAt < TimeSpan.FromMinutes(30)) return;
        _instAt = DateTime.UtcNow;
        try { var free = new DriveInfo(Path.GetPathRoot(Path.GetFullPath(_rt.Dir))!).AvailableFreeSpace; if (free < 1_500_000_000L) { Note("مساحة القرص غير كافية لبيئة تشغيل البنوك (المطلوب 1.5 جيجا)"); return; } } catch { }
        Note("تنزيل بيئة تشغيل البنوك تلقائياً (≈ 140 ميجا)"); var (ok, msg) = await _rt.InstallAsync(ct); Note(ok ? "بيئة تشغيل البنوك جاهزة ✓" : "تنزيل بيئة التشغيل تعذّر: " + Short(msg));
    }
    public enum TickResult { Empty, Job, Off, Auth, Standby }
    /// <summary>جولة واحدة: ops_take ⇒ (مهمة) ⇒ المشغّل + نبضات ⇒ ops_done. ما بتفحصش الشروط — اللي بينادي بيفحص.</summary>
    public async Task<TickResult> TickAsync(CancellationToken ct = default)
    {
        var (api, auth) = Clients(); _lastPoll = DateTime.Now; _polls++; string tok;
        try { tok = await auth.TokenAsync(ct); }
        catch (Exception e) when (AuthFail(e)) { _why = "auth"; _until = DateTime.UtcNow + AuthBackoff; _lastErr = Short(e.Message); Note("الدخول فشل ⇒ توقف " + (int)AuthBackoff.TotalMinutes + " دقيقة: " + Short(e.Message)); return TickResult.Auth; }
        var env = _rt.Check().env; JsonDocument doc;
        try { doc = await api.RpcAsync("ops_take", new { p_worker = Worker, p_kinds = Kinds, p_env = env }, tok, ct); }
        catch (CloudApiException e) when (AuthFail(e)) { _why = "auth"; _until = DateTime.UtcNow + AuthBackoff; _lastErr = Short(e.Message); _sec.CloudToken = ""; Note("ops_take مرفوض ⇒ توقف " + (int)AuthBackoff.TotalMinutes + " دقيقة: " + Short(e.Message)); return TickResult.Auth; }
        OpsJob? job;
        using (doc)
        {
            var root = doc.RootElement;
            if (root.ValueKind == JsonValueKind.Object && root.TryGetProperty("off", out var off) && off.ValueKind == JsonValueKind.True) { _why = "switch-off"; _until = DateTime.UtcNow + OffBackoff; Note("مفتاح ops_device مقفول من السحابة ⇒ توقف " + (int)OffBackoff.TotalMinutes + " دقايق"); return TickResult.Off; }
            if (root.ValueKind == JsonValueKind.Object && root.TryGetProperty("standby", out var sb) && sb.ValueKind == JsonValueKind.True) { var (mine, _) = await DeviceAsync(false, ct); if (mine) return TickResult.Empty; _why = "standby"; _until = DateTime.UtcNow + OffBackoff; return TickResult.Standby; }   // (917) جهاز تاني هو المنفّذ (أو أول مرة ⇒ بيتسجّل)
            if (root.ValueKind != JsonValueKind.Array || root.GetArrayLength() == 0) return TickResult.Empty;
            var j = root[0];
            job = new OpsJob(j.GetProperty("id").GetInt64(), j.GetProperty("kind").GetString() ?? "", j.TryGetProperty("ref", out var rj) && rj.ValueKind == JsonValueKind.Number ? rj.GetInt64() : null, j.TryGetProperty("args", out var aj) ? aj.GetRawText() : "{}", j.TryGetProperty("age_s", out var ag) && ag.ValueKind == JsonValueKind.Number ? ag.GetInt32() : 0)
            {
                Key = j.TryGetProperty("key", out var kj) && kj.ValueKind == JsonValueKind.String && Regex.IsMatch(kj.GetString()!, "^[a-f0-9]{64}$") ? kj.GetString()! : "",
                Vars = j.TryGetProperty("vars", out var vj) && vj.ValueKind == JsonValueKind.Object ? vj.EnumerateObject().Where(p => p.Value.ValueKind == JsonValueKind.String).ToDictionary(p => p.Name, p => p.Value.GetString()!) : new Dictionary<string, string>()
            };
        }
        await JobAsync(api, auth, tok, job, ct); return TickResult.Job;
    }
    async Task JobAsync(CloudApi api, MirrorAuth auth, string tok, OpsJob job, CancellationToken ct)
    {
        if (!_cfg.OpsKindList.Contains(job.Kind)) { await DoneAsync(api, tok, job, new(false, 2, 0, "kind not enabled on device", ""), ct); return; }   // حزام أمان (ops_take أصلاً بيرجّع أنواعنا بس)
        if (job.Key.Length == 0 && _os.SbKey.Length == 0) { await DoneAsync(api, tok, job, new(false, 2, 0, "no key", ""), ct); return; }
        Interlocked.Increment(ref _taken); _cur = job; _curAt = DateTime.UtcNow; Add($"▶ #{job.Id} {job.Kind}" + (job.Ref != null ? " ref=" + job.Ref : "") + (job.Args is { Length: > 2 } ? " " + job.Args : ""));
        _log($"عامل العمليات: ▶ {job.Kind} #{job.Id}" + (job.Ref != null ? " (مهمة " + job.Ref + ")" : ""));
        using var beatCts = CancellationTokenSource.CreateLinkedTokenSource(ct);
        var beat = Task.Run(async () => { while (!beatCts.IsCancellationRequested) { try { await Task.Delay(Beat, beatCts.Token); using var _ = await api.RpcAsync("ops_beat", new { p_worker = Worker, p_kinds = Kinds, p_env = _rt.Check().env }, await auth.TokenAsync(beatCts.Token), beatCts.Token); } catch (OperationCanceledException) { break; } catch { } } });
        OpsResult r;
        try { r = await _runner.RunAsync(job, BuildEnv(job), Budget(job.Kind), Add, ct); }
        catch (OperationCanceledException) { beatCts.Cancel(); throw; }
        catch (Exception e) { r = new(false, 1, 0, "runner: " + Short(e.Message), ""); }
        beatCts.Cancel(); try { await beat; } catch { }
        try { tok = await auth.TokenAsync(ct); } catch (OperationCanceledException) { throw; } catch { }   // مهمة طويلة ⇒ رمز جديد لـ ops_done
        await DoneAsync(api, tok, job, r, ct);
    }
    async Task DoneAsync(CloudApi api, string tok, OpsJob job, OpsResult r, CancellationToken ct)
    {
        _cur = null; _lastAt = DateTime.Now; var err = r.Ok ? "" : Redact(Short(r.Err));
        lock (_lk) { _jobs.Insert(0, new { id = job.Id, kind = job.Kind, @ref = job.Ref, ok = r.Ok, rc = r.Rc, ms = r.Ms, err, note = r.Note, at = DateTime.Now.ToString("yyyy-MM-dd HH:mm") }); if (_jobs.Count > 20) _jobs.RemoveRange(20, _jobs.Count - 20); }
        if (r.Ok) Interlocked.Increment(ref _done); else { Interlocked.Increment(ref _failed); _lastErr = err; }
        Add($"{(r.Ok ? "✓" : "✗")} #{job.Id} {job.Kind} rc={r.Rc} {r.Ms / 1000}s {(r.Ok ? r.Note : err)}"); _log($"عامل العمليات: {(r.Ok ? "✓" : "✗")} {job.Kind} #{job.Id} rc={r.Rc} {r.Ms / 1000}s" + (r.Ok ? "" : " " + err));
        try
        {
            using var d = await api.RpcAsync("ops_done", new { p_id = job.Id, p_ok = r.Ok, p_rc = r.Rc, p_ms = r.Ms, p_err = r.Ok ? null : err, p_worker = Worker }, tok, ct);
            var dr = d.RootElement; if (!(dr.ValueKind == JsonValueKind.Object && dr.TryGetProperty("ok", out var okj) && okj.ValueKind == JsonValueKind.True)) Note("ops_done رفض #" + job.Id + ": " + (dr.TryGetProperty("why", out var w) ? w.GetString() : "?"));
        }
        catch (OperationCanceledException) { throw; }
        catch (Exception e) { Note("ops_done تعذّر #" + job.Id + ": " + Short(e.Message)); }
    }
    /// <summary>«تشغيل الآن (تجربة)»: اختبار ذاتي على الوهمي (مفيش سحابة ولا بنك) — في الخلفية والنتيجة في السجل.</summary>
    public bool RunSelfTest(string which)
    {
        if (!Regex.IsMatch(which, "^(guard|probe|balance|transfer|vat|explore)$") || !_rt.Check().ready) return false;
        if (_cur != null || _manual.StartsWith("▶")) return false;
        _manual = "▶ " + which; Add("تجربة " + which + " بدأت");
        _ = Task.Run(async () =>
        {
            var env = BuildEnv(); env["SB_URL"] = ""; env["SB_KEY"] = ""; env["OPSW_ALLOW_TRANSFER"] = "0";
            var r = await _runner.RunAsync(new OpsJob(0, "selftest", null, JsonSerializer.Serialize(new { which }), 0), env, TimeSpan.FromMinutes(12), Add, _cts.Token);
            _manual = (r.Ok ? "✓ " : "✗ ") + which + " " + r.Ms / 1000 + "s" + (r.Ok ? "" : " " + Redact(Short(r.Err))); Add("تجربة " + _manual); _log("عامل العمليات: تجربة " + _manual);
        });
        return true;
    }
    static string Short(string s) { s = (s ?? "").Replace('\n', ' '); return s.Length > 160 ? s[..160] : s; }
    public void Dispose() { _cts.Cancel(); try { _api?.Dispose(); } catch { } try { _lock?.Dispose(); } catch { } }
}

/// <summary>الجسر الاختياري: GitHub self-hosted runner كخدمة ويندوز على الريبو العام (OpsBridgeRepo). التوكن (من صفحة Settings ← Actions ← Runners ← New) بيتستخدم مرة واحدة ومش بيتخزن.</summary>
public static class OpsBridge
{
    public static string Dir(MirrorConfig cfg) => Path.Combine(cfg.BaseDir, "runner");
    public static object Status(MirrorConfig cfg) => new { repo = cfg.OpsBridgeRepo, installed = File.Exists(Path.Combine(Dir(cfg), ".runner")), dir = Dir(cfg) };
    public static bool RepoOk(string r) => Regex.IsMatch(r, @"^[A-Za-z0-9_.-]{1,39}/[A-Za-z0-9_.-]{1,100}$");
    /// <summary>الأمر اللي بيتنفّذ (للاختبار والعرض): config.cmd --url … --token … --unattended --runasservice --name pc --labels smm-device --replace</summary>
    public static string[] ConfigArgs(string repo, string token, string name) => new[] { "--url", "https://github.com/" + repo, "--token", token, "--unattended", "--runasservice", "--name", name, "--labels", "smm-device", "--replace", "--work", "_work" };
    public static async Task<(bool ok, string msg)> InstallAsync(MirrorConfig cfg, OpsRuntime rt, string version, string sha256, string token, Action<string> log, CancellationToken ct = default)
    {
        if (!RepoOk(cfg.OpsBridgeRepo)) return (false, "اسم الريبو مش صالح.");
        if (!Regex.IsMatch(version, @"^\d+\.\d+\.\d+$")) return (false, "رقم الإصدار بالشكل 2.3xx.x من صفحة إصدارات actions/runner.");
        if (!Regex.IsMatch(sha256, "^[a-f0-9]{64}$")) return (false, "بصمة SHA-256 (64 حرف) من نفس الصفحة مطلوبة — من غيرها مفيش تنزيل.");
        if (token.Length < 20) return (false, "توكن التسجيل مطلوب (من Settings ← Actions ← Runners ← New self-hosted runner).");
        var m = rt.ReadManifest(); var url = (m?.RunnerUrl is { Length: > 0 } u ? u : "https://github.com/actions/runner/releases/download/v{ver}/actions-runner-win-x64-{ver}.zip").Replace("{ver}", version);
        var dir = Dir(cfg); Directory.CreateDirectory(dir); var zip = Path.Combine(dir, "runner.zip");
        var (dok, derr) = await rt.DownloadAsync(url, zip, sha256, null, ct); if (!dok) return (false, derr);
        try { ZipFile.ExtractToDirectory(zip, dir, true); File.Delete(zip); } catch (Exception e) { return (false, "فك الملف: " + e.GetType().Name); }
        var cmd = Path.Combine(dir, "config.cmd"); if (!File.Exists(cmd)) return (false, "config.cmd مش موجود بعد الفك — ده مش ملف runner لويندوز.");
        var r = await rt.Run(cmd, ConfigArgs(cfg.OpsBridgeRepo, token, RenderWorker.Name(Environment.MachineName)[3..]), null, dir, 300);
        var msg = r.Ok ? "اتسجّل كخدمة ويندوز على " + cfg.OpsBridgeRepo + " ✓" : "التسجيل فشل: " + AdminApi.Scrub(r.Tail).Replace(token, "…");
        log("جسر GitHub: " + msg); return (r.Ok, msg);
    }
    public static async Task<(bool ok, string msg)> RemoveAsync(MirrorConfig cfg, OpsRuntime rt, string token, Action<string> log)
    {
        var dir = Dir(cfg); var cmd = Path.Combine(dir, "config.cmd"); if (!File.Exists(cmd)) return (false, "مفيش runner مثبّت.");
        if (token.Length < 20) return (false, "توكن الإزالة مطلوب (من صفحة الـRunners ← Remove).");
        var r = await rt.Run(cmd, new[] { "remove", "--token", token }, null, dir, 300);
        if (r.Ok) { try { Directory.Delete(dir, true); } catch { } }
        var msg = r.Ok ? "الـrunner اتشال ✓" : "الإزالة فشلت: " + AdminApi.Scrub(r.Tail).Replace(token, "…"); log("جسر GitHub: " + msg); return (r.Ok, msg);
    }
}
