// Smart Manager Local Mirror — (0.4.0) «تحديث النسخة»: تحديث برنامج ويندوز نفسه من جوه اللوحة (بدل التنزيل والفك باليد من GitHub).
//   المصدر: Release ثابت الاسم (win-latest) في الريبو العام: manifest.json {ver, file, size, sha256, pg} + ملف zip واحد — نفس الناتج اللي CI بناه وجرّبه على ويندوز. من غير أي رمز أو سر.
//   الأمان: https من عنوان ثابت بس · اسم الملف بشكل محدد · الحجم وSHA-256 لازم يطابقوا قبل الفك · نفس إصدار Postgres الرئيسي لبيانات الجهاز.
//   التبديل: الخدمات بتقف ⇒ كل عنصر في النسخة الجديدة بيتبدّل بإعادة تسمية (القديم في update\old) ⇒ أي خطأ بيرجّع كل اللي اتبدّل ⇒ البرنامج الجديد يتفتح.
//   عمرها ما بتتلمس: mirror.json · secrets.dat · data · backups · sql · runtime · السجل (Keep) — وأي حاجة مش موجودة في النسخة الجديدة.
//   (0.4.1) UpdateWatch تحت: فحص لوحده بعد 30 ث من الفتح ثم كل 6 ساعات ⇒ إشعار (شريط في الصفحة للمدير + نص الزر + بالون جنب الساعة) أو تحديث لوحده لو AutoUpdateOnStart.
using System.IO.Compression;
using System.Net;
using System.Security.Cryptography;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace Mirror;

public sealed record AppRelease(string Ver, string File, long Size, string Sha, int Pg);

public sealed class AppUpdater : IDisposable
{
    public const string BaseUrl = "https://github.com/sayed-h2003/menftours-app/releases/download/win-latest/", AfterSwitch = "--after-update";
    public static readonly HashSet<string> Keep = new(StringComparer.OrdinalIgnoreCase) { "mirror.json", MirrorConfig.UpdateFile, "secrets.dat", "data", "backups", "sql", "runtime", "update", "mirror.log" };
    readonly string _base, _url; readonly Action<string> _log; readonly HttpClient _http; readonly string _exe;
    public AppUpdater(string baseDir, Action<string> log, HttpMessageHandler? handler = null, string? url = null, string exe = "SmartManagerMirror.exe")
    {
        _base = Path.GetFullPath(baseDir); _log = log; _exe = exe;
        // عنوان بديل للاختبار على نفس الجهاز بس (127.0.0.1) — أي عنوان تاني بيتساب
        url ??= Environment.GetEnvironmentVariable("SMM_UPDATE_URL"); _url = url != null && Uri.TryCreate(url, UriKind.Absolute, out var u) && u.IsLoopback ? url.TrimEnd('/') + "/" : BaseUrl;
        _http = handler == null ? new HttpClient() : new HttpClient(handler, true); _http.Timeout = TimeSpan.FromMinutes(40); _http.DefaultRequestHeaders.UserAgent.ParseAdd("SmartManagerMirror/" + MirrorConfig.Version);
    }
    public void Dispose() => _http.Dispose();
    /// <summary>للاختبار: بيتنادى قبل كل عنصر (استثناء IOException = عنصر مقفول).</summary>
    public Action<string>? BeforeMove;
    public string Dir => Path.Combine(_base, "update");
    public string NewDir => Path.Combine(Dir, "new");
    public string OldDir => Path.Combine(Dir, "old");

    public static AppRelease? Parse(string json)
    {
        try
        {
            using var d = JsonDocument.Parse(json); var r = d.RootElement;
            var x = new AppRelease(r.GetProperty("ver").GetString() ?? "", r.GetProperty("file").GetString() ?? "", r.GetProperty("size").GetInt64(), (r.GetProperty("sha256").GetString() ?? "").ToLowerInvariant(), r.TryGetProperty("pg", out var p) && p.TryGetInt32(out var n) ? n : 0);
            return Regex.IsMatch(x.Ver, @"^\d+(\.\d+){1,3}$") && x.File == "SmartManagerMirror-" + x.Ver + ".zip" && Regex.IsMatch(x.Sha, "^[0-9a-f]{64}$") && x.Size is > 100 and < 2_000_000_000 ? x : null;
        }
        catch { return null; }
    }
    /// <summary>آخر نسخة منشورة (أو null مع السبب).</summary>
    public async Task<(AppRelease? rel, string err)> LatestAsync(CancellationToken ct = default)
    {
        try
        {
            using var t = CancellationTokenSource.CreateLinkedTokenSource(ct); t.CancelAfter(TimeSpan.FromSeconds(30));
            using var r = await _http.GetAsync(_url + "manifest.json", t.Token);
            if (r.StatusCode == HttpStatusCode.NotFound) return (null, "لا توجد نسخة منشورة بعد.");
            if (!r.IsSuccessStatusCode) return (null, "تعذّر قراءة بيانات النسخة (HTTP " + (int)r.StatusCode + ").");
            var x = Parse(await r.Content.ReadAsStringAsync(t.Token)); return x == null ? (null, "بيانات النسخة المنشورة غير مفهومة.") : (x, "");
        }
        catch (Exception e) when (e is HttpRequestException or TaskCanceledException) { return (null, "تعذّر الوصول إلى صفحة النسخ — تأكد من الإنترنت."); }
    }
    public static bool Newer(AppRelease r, string? current = null) => UpdateService.CompareVer(r.Ver, current ?? MirrorConfig.Version) > 0;

    /// <summary>تنزيل + مطابقة الحجم والبصمة + فك في update\new + التأكد إن النسخة كاملة. null = تمام، وإلا السبب (ومفيش حاجة اتغيّرت في البرنامج).</summary>
    public async Task<string?> DownloadAsync(AppRelease rel, string dataDir, Action<int>? progress = null, CancellationToken ct = default)
    {
        try
        {
            if (File.Exists(Path.Combine(dataDir, "PG_VERSION")) && int.TryParse(File.ReadAllText(Path.Combine(dataDir, "PG_VERSION")).Trim(), out var have) && have != rel.Pg) return "النسخة الجديدة تحتاج تجهيزاً يدوياً (إصدار قاعدة البيانات مختلف).";
            Clean(NewDir); Directory.CreateDirectory(Dir);
            try { var free = new DriveInfo(Path.GetPathRoot(_base)!).AvailableFreeSpace; if (free < rel.Size * 5) return "المساحة الفارغة على القرص غير كافية للتحديث."; } catch (Exception e) when (e is ArgumentException or IOException or UnauthorizedAccessException) { }
            var zip = Path.Combine(Dir, "pkg.zip"); using var sha = IncrementalHash.CreateHash(HashAlgorithmName.SHA256); long n = 0; int last = -1;
            using (var r = await _http.GetAsync(_url + rel.File, HttpCompletionOption.ResponseHeadersRead, ct))
            {
                if (!r.IsSuccessStatusCode) return "تعذّر تنزيل النسخة (HTTP " + (int)r.StatusCode + ").";
                await using var s = await r.Content.ReadAsStreamAsync(ct); await using var f = File.Create(zip); var buf = new byte[1 << 17];
                while (true)
                {
                    using var idle = CancellationTokenSource.CreateLinkedTokenSource(ct); idle.CancelAfter(TimeSpan.FromSeconds(60));
                    var k = await s.ReadAsync(buf, idle.Token); if (k == 0) break; n += k; if (n > rel.Size) break; sha.AppendData(buf, 0, k); await f.WriteAsync(buf.AsMemory(0, k), ct);
                    var pc = (int)(n * 100 / rel.Size); if (pc != last) { last = pc; progress?.Invoke(pc); }
                }
            }
            if (n != rel.Size || Convert.ToHexString(sha.GetHashAndReset()).ToLowerInvariant() != rel.Sha) { File.Delete(zip); return "الملف الذي نُزّل غير مطابق للنسخة المنشورة — لم يتغيّر شيء. حاول مرة أخرى."; }
            ZipFile.ExtractToDirectory(zip, NewDir); File.Delete(zip);
            if (!File.Exists(Path.Combine(NewDir, _exe)) || !Directory.Exists(Path.Combine(NewDir, "db")) || !File.Exists(Path.Combine(NewDir, "app", "index_web.html")) || !Directory.Exists(Path.Combine(NewDir, "pgsql"))) { Clean(NewDir); return "النسخة المنشورة غير كاملة — لم يتغيّر شيء."; }
            _log("تحديث النسخة: " + rel.Ver + " اتنزّلت واتطابقت بصمتها (" + rel.Size / 1048576 + " MB)"); return null;
        }
        catch (OperationCanceledException) { return "انقطع التنزيل — لم يتغيّر شيء. حاول مرة أخرى."; }
        catch (Exception e) when (e is HttpRequestException or IOException or UnauthorizedAccessException or InvalidDataException) { _log("تحديث النسخة: " + e.Message); return "تعذّر تجهيز النسخة: " + e.Message; }
    }

    /// <summary>بعد وقوف الخدمات: تبديل العناصر بإعادة التسمية. null = تمام؛ وإلا كل حاجة رجعت زي ما كانت والسبب.</summary>
    public string? Swap(int retries = 20, int waitMs = 500)
    {
        var done = new List<(string name, bool had)>();
        try
        {
            KeepNewerHtml(); Clean(OldDir); Directory.CreateDirectory(OldDir);
            foreach (var src in Directory.GetFileSystemEntries(NewDir))
            {
                var name = Path.GetFileName(src); if (Keep.Contains(name)) continue;
                BeforeMove?.Invoke(name); var cur = Path.Combine(_base, name); bool had = File.Exists(cur) || Directory.Exists(cur);
                if (had) Retry(() => Move(cur, Path.Combine(OldDir, name)), retries, waitMs);
                done.Add((name, had)); BeforeMove?.Invoke("+" + name); Retry(() => Move(src, cur), retries, waitMs);
            }
            _log("تحديث النسخة: " + done.Count + " عنصر اتبدّل — السابقة في update\\old"); return null;
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException)
        {
            _log("تحديث النسخة: التبديل وقف (" + e.Message + ") — بنرجّع النسخة الحالية"); var bad = 0;
            foreach (var (name, had) in Enumerable.Reverse(done))
                try { var cur = Path.Combine(_base, name); if (File.Exists(cur) || Directory.Exists(cur)) Retry(() => Move(cur, Path.Combine(NewDir, name)), retries, waitMs); if (had) Retry(() => Move(Path.Combine(OldDir, name), cur), retries, waitMs); } catch (Exception x) { bad++; _log("الرجوع: " + name + ": " + x.Message); }
            return (bad == 0 ? "لم يتم التبديل وعادت النسخة الحالية كما هي: " : "لم يتم التبديل، و" + bad + " عنصر في update\\old يحتاج إعادة يدوية: ") + e.Message;
        }
    }
    /// <summary>صفحة البرنامج المحلية بتتحدّث لوحدها من السحابة ⇒ لو أحدث من اللي في النسخة نفضل عليها.</summary>
    void KeepNewerHtml()
    {
        string cur = Path.Combine(_base, "app", "index_web.html"), nw = Path.Combine(NewDir, "app", "index_web.html"); if (!File.Exists(cur) || !File.Exists(nw)) return;
        var a = UpdateService.VersionOf(File.ReadAllText(cur)); var b = UpdateService.VersionOf(File.ReadAllText(nw)); if (a != null && (b == null || UpdateService.CompareVer(a, b) > 0)) File.Copy(cur, nw, true);
    }
    static void Move(string a, string b) { if (Directory.Exists(a)) Directory.Move(a, b); else File.Move(a, b); }
    static void Retry(Action f, int n, int ms) { for (int i = 1; ; i++) try { f(); return; } catch (Exception e) when (i < n && (e is IOException || e is UnauthorizedAccessException)) { Thread.Sleep(ms); } }
    static void Clean(string d) { if (Directory.Exists(d)) Directory.Delete(d, true); }
    /// <summary>أول تشغيل بعد التحديث: البرنامج القديم لازم يقفل الأول (رقم العملية من الوسائط).</summary>
    public static int WaitPid(IReadOnlyList<string> args) { var i = args.ToList().FindIndex(x => x == AfterSwitch); return i >= 0 && i + 1 < args.Count && int.TryParse(args[i + 1], out var p) ? p : 0; }
}

/// <summary>(0.4.1) الفحص الدوري لنسخة ويندوز أحدث: النتيجة في الذاكرة (GatewayState ⇒ /_mirror/status.update) وفي mirror.update.json لما تتغيّر (مش mirror.json — 0.4.1b)؛ من غير نت سطر واحد في السجل ومفيش حاجة تتغيّر.</summary>
public sealed class UpdateWatch : IDisposable
{
    readonly MirrorConfig _cfg; readonly GatewayState _st; readonly Func<CancellationToken, Task<(AppRelease? rel, string err)>> _latest; readonly Action<string> _log; readonly CancellationTokenSource _cts = new(); Task? _loop; string _lastErr = "";
    public TimeSpan FirstDelay = TimeSpan.FromSeconds(30), Every = TimeSpan.FromHours(6);
    /// <summary>نسخة أحدث اتلقت (في كل فحص بيلاقيها) — اللوحة بتغيّر نص الزر وتبلّغ جنب الساعة مرة لكل رقم (UpdateNotified).</summary>
    public event Action<string>? Found;
    /// <summary>أول فحص بعد الفتح لقى أحدث وAutoUpdateOnStart شغال ⇒ التحديث نفسه (نفس مسار الزر). بيتنادى مرة واحدة في التشغيل.</summary>
    public Func<string, Task>? AutoApply;
    public int Checks { get; private set; }
    public UpdateWatch(MirrorConfig cfg, GatewayState st, Func<CancellationToken, Task<(AppRelease? rel, string err)>> latest, Action<string> log)
    {
        _cfg = cfg; _st = st; _latest = latest; _log = log;
        // اللي اتلقى في تشغيل سابق بيظهر فوراً قبل أول فحص — ولو بقينا عليه (أو أحدث) يتمسح
        if (cfg.UpdateNewer.Length > 0) { if (UpdateService.CompareVer(cfg.UpdateNewer, MirrorConfig.Version) > 0) { st.UpdateNewer = cfg.UpdateNewer; st.UpdateChecked = cfg.UpdateChecked; } else { cfg.UpdateNewer = ""; cfg.SaveUpdate(); } }
    }
    public static string? Newer(AppRelease? rel, string? current = null) => rel != null && AppUpdater.Newer(rel, current) ? rel.Ver : null;
    /// <summary>فحص واحد: الرقم الأحدث أو null (مفيش أحدث / تعذّر الوصول). الحالة وmirror.json بيتحدّثوا لو النتيجة اتغيّرت.</summary>
    public async Task<string?> CheckAsync(CancellationToken ct = default)
    {
        Checks++; (AppRelease? rel, string err) r; try { r = await _latest(ct); } catch (Exception e) when (e is not OperationCanceledException) { r = (null, e.Message); }
        if (r.rel == null) { if (r.err.Length > 0 && r.err != _lastErr) _log("فحص نسخة ويندوز: " + r.err); _lastErr = r.err; return null; }   // نفس السبب ما بيتكررش في السجل كل 6 ساعات
        _lastErr = ""; var ver = Newer(r.rel); Record(ver); if (ver != null) Found?.Invoke(ver); return ver;
    }
    /// <summary>تسجيل نتيجة فحص (الدوري أو من الزر): الحالة فوراً، وmirror.json والسجل لما الرقم يتغيّر بس (ما نكتبش على القرص من غير داعي).</summary>
    public void Record(string? newer)
    {
        var v = newer ?? ""; var now = Scheduler.NowCairo().ToString("yyyy-MM-dd HH:mm"); _st.UpdateNewer = v; _st.UpdateChecked = now;
        if (_cfg.UpdateNewer == v) return; _cfg.UpdateNewer = v; _cfg.UpdateChecked = now; _cfg.SaveUpdate();
        _log(v.Length > 0 ? "نسخة ويندوز جديدة " + v + " متاحة (الحالية " + MirrorConfig.Version + ")" : "نسخة ويندوز: الحالية " + MirrorConfig.Version + " هي الأحدث ✓");
    }
    /// <summary>الحلقة: بعد FirstDelay فحص أول (ومعاه التحديث التلقائي لو مفتوح) ثم كل Every.</summary>
    public void Start() => _loop ??= Task.Run(async () =>
    {
        try { await Task.Delay(FirstDelay, _cts.Token); } catch { return; }
        bool first = true;
        while (!_cts.IsCancellationRequested)
        {
            try { var v = await CheckAsync(_cts.Token); if (first && v != null && _cfg.AutoUpdateOnStart && AutoApply != null) { _log("تحديث النسخة تلقائياً عند الفتح ⇒ " + v); await AutoApply(v); } }
            catch (OperationCanceledException) { break; } catch (Exception e) { _log("فحص نسخة ويندوز: " + e.Message); }
            first = false; try { await Task.Delay(Every, _cts.Token); } catch { break; }
        }
    });
    /// <summary>قبل التبديل: نسجّل الرقم اللي رايحين له (أول فتح بعده بيعرف إنه اتحدّث).</summary>
    public void MarkPending(string ver) { _cfg.UpdatePending = ver; _cfg.SaveUpdate(); }
    public void ClearPending() { if (_cfg.UpdatePending.Length == 0) return; _cfg.UpdatePending = ""; _cfg.SaveUpdate(); }
    /// <summary>أول تشغيل بعد التبديل (--after-update أو UpdatePending في mirror.json): «اتحدّث البرنامج إلى …» مرة واحدة في السجل والصفحة، وبيتمسح. بيرجع الرقم أو null.</summary>
    public string? AfterUpdate(bool afterSwitch)
    {
        var p = _cfg.UpdatePending; if (p.Length == 0 && !afterSwitch) return null;
        if (p.Length > 0) { _cfg.UpdatePending = ""; if (p == MirrorConfig.Version) { _cfg.UpdateNewer = ""; _st.UpdateNewer = ""; } _cfg.SaveUpdate(); }
        if (p.Length > 0 && p != MirrorConfig.Version) { _log("تحديث النسخة: كان المتوقع " + p + " والشغال " + MirrorConfig.Version); return null; }
        _st.UpdatedTo = MirrorConfig.Version; _log("اتحدّث البرنامج إلى " + MirrorConfig.Version + " ✓"); return MirrorConfig.Version;
    }
    public void Dispose() => _cts.Cancel();
}
