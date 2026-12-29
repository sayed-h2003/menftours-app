// Smart Manager Local Mirror — (0.3.6) إدارة نسخة الجهاز من جوه البرنامج نفسه: الإعدادات ← «🖥️ نسخة الجهاز (Windows)» (للمدير بس)
//   /_mirror/admin/*  ⇒ نفس اللي لوحة WinForms بتعمله (المزامنة · النسخ · الاسترجاع · الاختصارات · التشغيل مع ويندوز · رابط السحابة ومستخدم المزامنة · السجل)
//   مين يدخل: الطلب من 127.0.0.1 بس + Refuse() (Host/Origin/Sec-Fetch-Site) + رمز مستخدم موقّع محلياً وساري فيه perms admin/all
//            + التأكد من app_users المحلي (active + admin/all) لو القاعدة بترد + أي POST لازم يكون JSON ومعاه X-Requested-With (مفيش cookies ⇒ مفيش CSRF)
//   قناة التحكم: IMirrorHost — البوابة شغالة جوه عملية Mirror.App نفسها (MainForm بينفّذها) ⇒ المزامنة والنسخ والاسترجاع بيشتغلوا في البرنامج زي الزراير بالظبط.
//   الأسرار: كلمة سر مستخدم المزامنة بتتكتب بس (sha256 ⇒ secrets.dat بنفس DPAPI) وعمرها ما بترجع في أي رد؛ المفتاح العام يظهر آخر 4 حروف بس.
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Http;
using Npgsql;

namespace Mirror;

/// <summary>قناة التحكم بين البوابة والبرنامج الشغال (نفس العملية): كل أمر بيتنفّذ في Mirror.App زي زرار اللوحة. Mirror.Host (لينكس) من غيرها ⇒ الأوامر بترد 503.</summary>
public interface IMirrorHost
{
    /// <summary>مزامنة يدوية (زي زر «مزامنة الآن») — بترجع فوراً والنتيجة في السجل.</summary>
    void SyncNow();
    Task<(bool ok, string msg)> BackupNowAsync();
    /// <summary>فحص التطابق مع السحابة (من غير إصلاح) — نص النتيجة أو null لو مش متاح.</summary>
    Task<string?> CheckAsync();
    /// <summary>إيقاف ثم تشغيل الخدمات — بعد ما الرد يطلع (البوابة نفسها بتتقفل).</summary>
    void RestartServices();
    /// <summary>أيقونة سطح المكتب: عددها (Shortcuts.Count = تمام).</summary>
    int CreateShortcuts();
    void SetAutoStart(bool on);
    bool AutoStartOn { get; }
    void SaveSecrets();
    /// <summary>استرجاع في قاعدة جانبية (الحالية ما بتتلمسش) — عدد الجداول والصفوف للتأكيد.</summary>
    Task<BackupService.RestoreInfo> RestorePreviewAsync(string file);
    /// <summary>بعد التأكيد: القاعدة المسترجعة تبقى هي الحالية.</summary>
    Task<(bool ok, string msg)> RestoreApplyAsync();
    bool Busy { get; }
    /// <summary>(0.4.0) افتح لوحة نسخة الويندوز فوق البرنامج.</summary>
    void ShowPanel() { }
    /// <summary>(0.4.0) «تحديث النسخة»: apply=false فحص بس · true تنزيل وتبديل وإعادة فتح (الرد بيطلع قبل القفل).</summary>
    Task<(bool ok, bool newer, string msg)> AppUpdateAsync(bool apply) => Task.FromResult((false, false, "التحديث متاح من برنامج ويندوز فقط."));
    /// <summary>(0.3.7) محرك التحويل المحلي (WebView2 مخفي في Mirror.App) موجود؟ الافتراضي لأ ⇒ Mirror.Host (لينكس) بيرد 503 «غير متاح خارج ويندوز» (Render.cs).</summary>
    bool CanRender => false;
    /// <summary>(0.3.7) يفتح docUrl (المستند من البوابة نفسها، لمرة واحدة) ويرجّع بايتات PDF أو PNG حسب job.As — null/استثناء/إلغاء = تعذّر.</summary>
    Task<byte[]?> RenderAsync(RenderJob job, string docUrl, CancellationToken ct) => Task.FromResult<byte[]?>(null);
}

public sealed class AdminApi
{
    readonly MirrorConfig _cfg; readonly LocalSecrets _sec; readonly Func<GatewayState> _st; readonly Action<string> _log; readonly IMirrorHost? _host; readonly Func<string, Task<bool?>> _dbAdmin; readonly Func<object?>? _render;
    public const string Header = "X-Requested-With", HeaderValue = "SmartManagerMirror";
    static readonly Regex Secret = new(@"eyJ[\w-]+\.[\w-]+\.[\w-]+|eyJ[\w.-]{20,}|[a-f0-9]{64}", RegexOptions.Compiled);
    string? _pendingRestore; DateTime _pendingAt; string _pendingTok = "";
    (long bytes, DateTime at)? _size;

    public AdminApi(MirrorConfig cfg, LocalSecrets sec, Func<GatewayState> st, Action<string> log, IMirrorHost? host, Func<string, Task<bool?>>? dbAdmin = null, Func<object?>? render = null, OpsWorker? ops = null, Action? saveOps = null, Func<FileMirror?>? files = null)
    { _cfg = cfg; _sec = sec; _st = st; _log = log; _host = host; _dbAdmin = dbAdmin ?? DbAdminAsync; _render = render; _ops = ops; _saveOps = saveOps ?? (() => { }); _files = files ?? (() => null); }
    readonly OpsWorker? _ops; readonly Action _saveOps; readonly Func<FileMirror?> _files;

    /// <summary>المستخدم ده مدير في app_users المحلي؟ null = القاعدة مش بترد (نكتفي بالرمز).</summary>
    async Task<bool?> DbAdminAsync(string user)
    {
        try
        {
            await using var c = new NpgsqlConnection(DeltaSync.Conn(_cfg, _sec) + ";Timeout=3"); await c.OpenAsync();
            await using var q = new NpgsqlCommand("select coalesce(active, true) and (permissions ? 'admin' or permissions ? 'all') from public.app_users where username = $1", c) { Parameters = { new() { Value = user } } };
            return await q.ExecuteScalarAsync() is bool b && b;
        }
        catch { return null; }
    }
    static bool Claims(LocalSecrets sec, HttpRequest req, out string user, out bool admin)
    {
        user = ""; admin = false; var h = req.Headers.Authorization.ToString();
        if (!h.StartsWith("Bearer ", StringComparison.OrdinalIgnoreCase) || !LocalJwt.VerifyUser(sec.JwtSecret, h[7..].Trim(), out var cl)) return false;
        if (!cl.TryGetProperty("app_user", out var u) || u.ValueKind != JsonValueKind.String || u.GetString()!.Length == 0) return false;
        user = u.GetString()!; admin = cl.TryGetProperty("perms", out var p) && p.ValueKind == JsonValueKind.Array && p.EnumerateArray().Any(x => x.ToString() is "admin" or "all"); return true;
    }
    /// <summary>سبب الرفض (403) أو null. بيتنادى بعد Gateway.Refuse.</summary>
    public async Task<string?> DenyAsync(HttpContext ctx)
    {
        var req = ctx.Request;
        if (ctx.Connection.RemoteIpAddress is { } ip && !System.Net.IPAddress.IsLoopback(ip)) return "remote";
        if (!Claims(_sec, req, out var user, out var admin)) return "token";
        if (!admin) return "admin";
        if (await _dbAdmin(user) == false) return "db";
        if (req.Method == "POST" && (req.Headers[Header].ToString() != HeaderValue || !(req.ContentType ?? "").StartsWith("application/json", StringComparison.OrdinalIgnoreCase))) return "csrf";
        return null;
    }

    public async Task HandleAsync(HttpContext ctx, string path)
    {
        var res = ctx.Response; res.Headers["Cache-Control"] = "no-store";
        if (await DenyAsync(ctx) is { } why) { await Json(res, why == "token" ? 401 : 403, new { ok = false, why, msg = why == "token" ? "سجّل الدخول أولاً." : "هذه الصفحة للمدير فقط." }); return; }
        var op = path["/_mirror/admin/".Length..].TrimEnd('/'); var get = ctx.Request.Method == "GET";
        if (get && op == "state") { await Json(res, 200, State()); return; }
        if (get && op == "log") { await Json(res, 200, new { ok = true, lines = LogTail(int.TryParse(ctx.Request.Query["n"], out var n) ? Math.Clamp(n, 10, 400) : 80) }); return; }
        if (get) { await Json(res, 404, new { ok = false }); return; }
        if (ctx.Request.Method != "POST") { await Json(res, 405, new { ok = false }); return; }
        JsonElement b; try { using var d = await JsonDocument.ParseAsync(ctx.Request.Body); b = d.RootElement.Clone(); } catch (JsonException) { b = default; }
        if (op == "settings") { await Json(res, 200, Settings(b)); return; }
        if (op.StartsWith("ops/", StringComparison.Ordinal)) { await Json(res, 200, await OpsAsync(op[4..], b)); return; }   // (0.3.9) عامل العمليات — من غير مضيف ويندوز كمان (الحالة/الإعدادات)
        if (op == "files/run") { var (ok, msg) = _files()?.Kick() ?? (false, "المرفقات غير متاحة."); if (ok) _log("الإعدادات من داخل البرنامج: تنزيل المرفقات الآن"); await Json(res, 200, new { ok, msg }); return; }   // (0.4.3)
        if (_host == null) { await Json(res, 503, new { ok = false, msg = "هذه العملية متاحة من برنامج ويندوز فقط." }); return; }
        switch (op)
        {
            case "sync": if (_host.Busy) { await Json(res, 200, new { ok = false, msg = "المزامنة تعمل الآن — انتظر حتى تنتهي." }); return; } _log("الإعدادات من داخل البرنامج: مزامنة الآن"); _host.SyncNow(); await Json(res, 200, new { ok = true, msg = "بدأت المزامنة — تابع السجل." }); return;
            case "backup": { _log("الإعدادات من داخل البرنامج: نسخة احتياطية الآن"); var (ok, msg) = await _host.BackupNowAsync(); await Json(res, 200, new { ok, msg = ok ? "تمت النسخة: " + Scrub(msg) : Scrub(msg) }); return; }
            case "check": { if (_host.Busy) { await Json(res, 200, new { ok = false, msg = "المزامنة تعمل الآن — انتظر حتى تنتهي." }); return; } var r = await _host.CheckAsync(); await Json(res, 200, new { ok = r != null, msg = r ?? "الفحص يحتاج اتصالاً بالسحابة وخدمات تعمل." }); return; }
            case "restart": _log("الإعدادات من داخل البرنامج: إعادة تشغيل الخدمات"); await Json(res, 200, new { ok = true, msg = "جارٍ إعادة تشغيل الخدمات — الصفحة ستعود خلال لحظات." }); _host.RestartServices(); return;
            case "shortcuts": { var n = _host.CreateShortcuts(); var ok = n == Shortcuts.Count; if (ok) { _cfg.ShortcutsMade = true; _cfg.Save(); } await Json(res, 200, new { ok, n, msg = ok ? "تم إنشاء أيقونة «Smart Manager» على سطح المكتب." : "تعذّر إنشاء الأيقونة — راجع السجل." }); return; }
            case "panel": _host.ShowPanel(); await Json(res, 200, new { ok = true, msg = "فُتحت لوحة نسخة الويندوز." }); return;
            case "appupdate/check": case "appupdate/run": { var run = op.EndsWith("run", StringComparison.Ordinal); if (run) _log("الإعدادات من داخل البرنامج: تحديث النسخة"); var (ok, newer, msg) = await _host.AppUpdateAsync(run); await Json(res, 200, new { ok, newer, msg = Scrub(msg) }); return; }
            case "autostart": { var on = b.ValueKind == JsonValueKind.Object && b.TryGetProperty("on", out var o) && o.ValueKind == JsonValueKind.True; _cfg.AutoStart = on; _cfg.Save(); _host.SetAutoStart(on); await Json(res, 200, new { ok = true, on = _host.AutoStartOn }); return; }
            case "restore": await Restore(res, b); return;
            case "restore/apply": await RestoreApply(res, b); return;
        }
        await Json(res, 404, new { ok = false });
    }

    // ── الحالة ──
    object State()
    {
        var s = _st(); var bs = new BackupService(_cfg, _sec, _log); var ex = Path.GetFileName(Environment.ProcessPath ?? "");
        return new
        {
            ok = true, ver = MirrorConfig.Version, htmlVer = HtmlVer(), host = _host != null, busy = _host?.Busy ?? false,
            pg = s.PgUp, postgrest = s.PostgrestUp, online = s.Online, net = OnlineMonitor.Key(s.Net), netText = OnlineMonitor.Text(s.Net), netWhy = s.NetWhy,
            lastSync = s.LastSync, lastBackup = s.LastBackup, rights = s.RightsKnown, sqlFailed = s.SqlFailed, updateNote = Scrub(s.UpdateNote), dataMb = DataMb(), render = _render?.Invoke(), update = s.Update(), files = _files()?.Status(), taxArc = ArchiveService.Card(_cfg),   // (906) أرشيف الإقرارات والفواتير · (0.4.3) المرفقات · (0.3.8) حالة محرك التحويل + خدمة التحويل للسحابة
            cfg = new
            {
                backupDir = _cfg.BackupDirR, backupDirSet = _cfg.BackupDir, retentionDays = _cfg.RetentionDays, monthlyKeepMonths = _cfg.MonthlyKeepMonths, syncTime = _cfg.SyncTime, mode = _cfg.Mode,
                appPageUrl = _cfg.AppPageUrl, cloudUrl = _cfg.CloudUrl, cloudAnonLast4 = Last4(_cfg.CloudAnon), mirrorUser = _sec.MirrorUser, mirrorPwSet = _sec.MirrorHash.Length == 64,
                autoStart = _host?.AutoStartOn ?? _cfg.AutoStart, syncOnStartIfMissed = _cfg.SyncOnStartIfMissed, backupAfterSync = _cfg.BackupAfterSync, liveRefresh = _cfg.LiveRefresh, offlineWrites = _cfg.OfflineWrites, cloudRender = _cfg.CloudRender, autoUpdateOnStart = _cfg.AutoUpdateOnStart, filesSync = _cfg.FilesSync, shortcutsMade = _cfg.ShortcutsMade, port = _cfg.Port, exe = ex
            },
            backups = Backups(bs), log = LogTail(60)
        };
    }
    static string Last4(string s) => s.Length >= 8 ? "…" + s[^4..] : s.Length > 0 ? "…" : "";
    string HtmlVer() { try { var m = Regex.Match(File.ReadAllText(_cfg.AppHtmlR), "var (?:CLIENT_)?APP_VERSION = \"([0-9.]+)\""); return m.Success ? m.Groups[1].Value : ""; } catch { return ""; } }
    double DataMb()
    {
        if (_size is { } c && DateTime.UtcNow - c.at < TimeSpan.FromMinutes(5)) return Math.Round(c.bytes / 1048576.0);
        long n = 0; try { if (Directory.Exists(_cfg.DataDirR)) foreach (var f in new DirectoryInfo(_cfg.DataDirR).EnumerateFiles("*", SearchOption.AllDirectories)) n += f.Length; } catch { }
        _size = (n, DateTime.UtcNow); return Math.Round(n / 1048576.0);
    }
    IEnumerable<object> Backups(BackupService bs)
    {
        try
        {
            if (!Directory.Exists(_cfg.BackupDirR)) return Array.Empty<object>();
            return new DirectoryInfo(_cfg.BackupDirR).GetFiles("smp_????-??-??.dump").OrderByDescending(f => f.Name, StringComparer.Ordinal).Take(60).Select(f => (object)new { name = f.Name, mb = Math.Round(f.Length / 1048576.0, 1), at = f.LastWriteTime.ToString("yyyy-MM-dd HH:mm") }).ToList();
        }
        catch { return Array.Empty<object>(); }
    }
    /// <summary>آخر سطور mirror.log من غير أي رمز/هاش (الملف أصلاً من غير أسرار — ده حزام أمان).</summary>
    public IReadOnlyList<string> LogTail(int n)
    {
        try
        {
            var p = Path.Combine(_cfg.BaseDir, "mirror.log"); if (!File.Exists(p)) return Array.Empty<string>();
            using var fs = new FileStream(p, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete); var len = fs.Length; var take = Math.Min(len, 64 * 1024); fs.Position = len - take;
            var buf = new byte[take]; var read = 0; while (read < take) { var k = fs.Read(buf, read, (int)(take - read)); if (k <= 0) break; read += k; }
            var lines = System.Text.Encoding.UTF8.GetString(buf, 0, read).Split('\n').Select(l => l.TrimEnd('\r')).Where(l => l.Length > 0).ToList();
            if (take < len && lines.Count > 0) lines.RemoveAt(0);
            return lines.TakeLast(n).Select(Scrub).ToList();
        }
        catch { return Array.Empty<string>(); }
    }
    public static string Scrub(string s) => Secret.Replace(s ?? "", "…");

    // ── الإعدادات (نفس قواعد SettingsForm.SaveAsync) ──
    object Settings(JsonElement b)
    {
        if (b.ValueKind != JsonValueKind.Object) return new { ok = false, msg = "بيانات غير صالحة." };
        string? S(string k) => b.TryGetProperty(k, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString()!.Trim() : null;
        bool? B(string k) => b.TryGetProperty(k, out var v) && (v.ValueKind == JsonValueKind.True || v.ValueKind == JsonValueKind.False) ? v.GetBoolean() : null;
        int? I(string k) => b.TryGetProperty(k, out var v) && v.ValueKind == JsonValueKind.Number && v.TryGetInt32(out var i) ? i : null;
        var time = S("syncTime"); if (time != null && !TimeOnly.TryParse(time, out _)) return new { ok = false, msg = "وقت المزامنة يجب أن يكون بالشكل HH:mm." };
        var url = S("cloudUrl")?.TrimEnd('/'); if (url is { Length: > 0 } && !CloudDiscovery.UrlOk(url)) return new { ok = false, msg = "عنوان السحابة يجب أن يبدأ بـ https://" };
        var an = S("cloudAnon"); if (an is { Length: > 0 } && CloudDiscovery.IsServiceRole(an)) return new { ok = false, msg = "هذا هو المفتاح السري للخادم — ممنوع وضعه على الجهاز." };
        var dir = S("backupDir"); if (dir != null && dir.Length > 0 && !FolderOk(dir, out var why)) return new { ok = false, msg = why };
        var mode = S("mode"); if (mode != null && mode is not ("auto" or "local" or "cloud")) return new { ok = false, msg = "وضع التشغيل غير معروف." };
        var days = I("retentionDays"); var months = I("monthlyKeepMonths"); if (days is < 3 or > 3650 || months is < 0 or > 120) return new { ok = false, msg = "مدة الاحتفاظ خارج الحدود (3–3650 يوم · 0–120 شهر)." };
        if (dir != null) _cfg.BackupDir = dir == Path.Combine(_cfg.BaseDir, "backups") ? "" : dir;
        if (days != null) _cfg.RetentionDays = days.Value; if (months != null) _cfg.MonthlyKeepMonths = months.Value; if (time != null) _cfg.SyncTime = time; if (mode != null) _cfg.Mode = mode;
        if (S("appPageUrl") is { } page) _cfg.AppPageUrl = page; if (url != null) _cfg.CloudUrl = url; if (an != null) _cfg.CloudAnon = an;
        if (B("syncOnStartIfMissed") is { } m1) _cfg.SyncOnStartIfMissed = m1; if (B("backupAfterSync") is { } m2) _cfg.BackupAfterSync = m2; if (B("liveRefresh") is { } m3) _cfg.LiveRefresh = m3; if (B("offlineWrites") is { } m4) _cfg.OfflineWrites = m4; if (B("cloudRender") is { } m5) { if (m5 != _cfg.CloudRender) _log("الإعدادات من داخل البرنامج: خدمة التحويل للسحابة " + (m5 ? "اتفتحت" : "اتقفلت")); _cfg.CloudRender = m5; }
        if (B("autoStart") is { } a) { _cfg.AutoStart = a; _host?.SetAutoStart(a); }
        if (B("autoUpdateOnStart") is { } m6) { if (m6 != _cfg.AutoUpdateOnStart) _log("الإعدادات من داخل البرنامج: تحديث النسخة تلقائياً عند الفتح " + (m6 ? "اتفتح" : "اتقفل")); _cfg.AutoUpdateOnStart = m6; }   // (0.4.1)
        if (B("filesSync") is { } m7) { if (m7 != _cfg.FilesSync) _log("الإعدادات من داخل البرنامج: تنزيل المرفقات إلى الجهاز " + (m7 ? "اتفتح" : "اتقفل")); _cfg.FilesSync = m7; }   // (0.4.3)
        _cfg.Save();
        var mu = S("mirrorUser"); var mp = b.TryGetProperty("mirrorPass", out var pv) && pv.ValueKind == JsonValueKind.String ? pv.GetString()! : "";
        if ((mu != null && mu != _sec.MirrorUser) || mp.Length > 0)
        {
            if (mu != null) _sec.MirrorUser = mu; if (mp.Length > 0) _sec.MirrorHash = LocalSecrets.Sha256Hex(mp); if (_sec.MirrorUser.Length == 0) _sec.MirrorHash = ""; _sec.CloudToken = "";
            _host?.SaveSecrets(); _log("الإعدادات من داخل البرنامج: مستخدم المزامنة اتحدّث" + (mp.Length > 0 ? " (كلمة السر اتخزنت كبصمة)" : ""));
        }
        else _log("الإعدادات من داخل البرنامج: اتحفظت ✓");
        return new { ok = true, msg = "تم حفظ الإعدادات." };
    }
    // ── (0.3.9) عامل العمليات: state · settings · secrets · runtime/install · run · backup/now · bridge/install · bridge/remove ──
    async Task<object> OpsAsync(string op, JsonElement b)
    {
        if (_ops == null) return new { ok = false, msg = "عامل العمليات غير متاح." };
        string S(string k) => b.ValueKind == JsonValueKind.Object && b.TryGetProperty(k, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString()!.Trim() : "";
        bool? B(string k) => b.ValueKind == JsonValueKind.Object && b.TryGetProperty(k, out var v) && (v.ValueKind == JsonValueKind.True || v.ValueKind == JsonValueKind.False) ? v.GetBoolean() : null;
        switch (op)
        {
            case "state": return new { ok = true, ops = _ops.Status() };
            case "settings":
            {
                if (b.ValueKind != JsonValueKind.Object) return new { ok = false, msg = "بيانات غير صالحة." };
                var kinds = b.TryGetProperty("kinds", out var kj) && kj.ValueKind == JsonValueKind.Array ? kj.EnumerateArray().Where(x => x.ValueKind == JsonValueKind.String).Select(x => x.GetString()!).ToArray() : null;
                if (kinds != null && kinds.Any(k => k is not ("balance" or "probe" or "explore" or "vat" or "transfer"))) return new { ok = false, msg = "نوع مهمة غير معروف." };
                var bdir = S("backupDir"); if (b.TryGetProperty("backupDir", out _) && bdir.Length > 0 && !FolderOk(bdir, out var why)) return new { ok = false, msg = why };
                var bt = S("backupTime"); if (bt.Length > 0 && !TimeOnly.TryParse(bt, out _)) return new { ok = false, msg = "وقت النسخة بالشكل HH:mm." };
                var repo = S("bridgeRepo"); if (repo.Length > 0 && !OpsBridge.RepoOk(repo)) return new { ok = false, msg = "اسم الريبو بالشكل owner/name." };
                if (B("on") is { } on) { if (on != _cfg.OpsOn) _log("الإعدادات من داخل البرنامج: عامل العمليات " + (on ? "اتفتح" : "اتقفل")); _cfg.OpsWorker = on; _cfg.OpsBank = false; }
                if (kinds != null) { var had = _cfg.OpsKindList.Contains("transfer"); var nk = string.Join(",", kinds.Distinct()); if (nk != _cfg.OpsKinds) _log("الإعدادات من داخل البرنامج: أنواع عامل العمليات ⇒ " + (nk.Length > 0 ? nk : "لا شيء") + (kinds.Contains("transfer") && !had ? " ⚠ التحويلات الحقيقية اتفتحت على الجهاز" : "")); _cfg.OpsKinds = nk; if (_cfg.OpsBank) { _cfg.OpsWorker = true; _cfg.OpsBank = false; } }
                if (B("backup") is { } bk) _cfg.OpsBackup = bk; if (b.TryGetProperty("backupDir", out _)) _cfg.OpsBackupDir = bdir; if (bt.Length > 0) _cfg.OpsBackupTime = bt; if (repo.Length > 0) _cfg.OpsBridgeRepo = repo;
                if (b.TryGetProperty("vars", out var vj) && vj.ValueKind == JsonValueKind.Object) { var d = new Dictionary<string, string>(); foreach (var pr in vj.EnumerateObject()) if (pr.Value.ValueKind == JsonValueKind.String && Regex.IsMatch(pr.Name, "^(BM|VAT)_[A-Z0-9_]{1,40}$") && pr.Value.GetString()!.Length <= 200) d[pr.Name] = pr.Value.GetString()!.Trim(); _cfg.OpsVars = d; }
                _cfg.Save(); return new { ok = true, msg = "تم الحفظ.", ops = _ops.Status() };
            }
            case "secrets":
            {
                var (changed, err) = _ops.Secrets.Apply(b); if (err.Length > 0) return new { ok = false, msg = err };
                if (changed) { _saveOps(); _log("الإعدادات من داخل البرنامج: أسرار عامل العمليات اتحدّثت"); }
                return new { ok = true, msg = changed ? "محفوظ ✓" : "لا تغيير.", secrets = _ops.Secrets.Masked() };
            }
            case "runtime/install": { if (_ops.Runtime.Installing) return new { ok = false, msg = "التنزيل شغّال بالفعل." }; _log("الإعدادات من داخل البرنامج: تنزيل بيئة التشغيل"); _ = Task.Run(() => _ops.Runtime.InstallAsync()); return new { ok = true, msg = "بدأ التنزيل — تابع التقدّم." }; }
            case "dev/take": { var (ok, msg) = await _ops.DeviceAsync(true); _log("الإعدادات من داخل البرنامج: هذا الجهاز ينفّذ مهام البنوك ⇒ " + (ok ? "تم" : "لم يتم")); return new { ok, msg, ops = _ops.Status() }; }   // (0.4.4) تبديل الجهاز المنفّذ بضغطة المدير
            case "run": { var w = S("which"); return _ops.RunSelfTest(w) ? new { ok = true, msg = "بدأت التجربة (" + w + ") — النتيجة في سجل العامل." } : new { ok = false, msg = "تعذّر البدء: بيئة التشغيل مش جاهزة أو فيه مهمة/تجربة شغّالة." }; }
            case "backup/now": { var ok = await _ops.BackupTickAsync(Scheduler.NowCairo(), force: true); return new { ok, msg = ok ? "تمت النسخة المشفّرة." : "تعذّر — راجع سجل العامل." }; }
            case "bridge/install": { var (ok, msg) = await OpsBridge.InstallAsync(_cfg, _ops.Runtime, S("version"), S("sha256").ToLowerInvariant(), S("token"), _log); return new { ok, msg }; }
            case "bridge/remove": { var (ok, msg) = await OpsBridge.RemoveAsync(_cfg, _ops.Runtime, S("token"), _log); return new { ok, msg }; }
        }
        return new { ok = false, msg = "عملية غير معروفة." };
    }
    static bool FolderOk(string dir, out string why)
    {
        why = "";
        try { if (!Path.IsPathFullyQualified(dir)) throw new IOException(); Directory.CreateDirectory(dir); var p = Path.Combine(dir, ".smm_test"); File.WriteAllText(p, "x"); File.Delete(p); return true; }
        catch { why = "تعذّر الحفظ في هذا المجلد: " + dir + " — اختر مجلداً آخر (وإن كان قرصاً خارجياً فتأكد من توصيله)."; return false; }
    }

    // ── الاسترجاع على خطوتين: معاينة في قاعدة جانبية ⇒ رمز تأكيد لمرة واحدة (10 دقايق) ⇒ التبديل ──
    string? BackupPath(JsonElement b)
    {
        var name = b.ValueKind == JsonValueKind.Object && b.TryGetProperty("file", out var f) && f.ValueKind == JsonValueKind.String ? f.GetString()! : "";
        if (!Regex.IsMatch(name, @"^smp_\d{4}-\d\d-\d\d\.dump$")) return null;   // بالاسم بس من فولدر النسخ (مفيش مسارات)
        var p = Path.Combine(_cfg.BackupDirR, name); return File.Exists(p) ? p : null;
    }
    async Task Restore(HttpResponse res, JsonElement b)
    {
        var file = BackupPath(b); if (file == null) { await Json(res, 400, new { ok = false, msg = "اختر ملف نسخة من القائمة." }); return; }
        if (_host!.Busy) { await Json(res, 200, new { ok = false, msg = "المزامنة تعمل الآن — انتظر حتى تنتهي." }); return; }
        _log("الإعدادات من داخل البرنامج: معاينة استرجاع " + Path.GetFileName(file));
        var r = await _host.RestorePreviewAsync(file);
        if (!r.Ok) { _pendingRestore = null; await Json(res, 200, new { ok = false, msg = "تعذّر الاسترجاع: " + Scrub(r.Msg) }); return; }
        _pendingRestore = file; _pendingAt = DateTime.UtcNow; _pendingTok = Convert.ToHexString(System.Security.Cryptography.RandomNumberGenerator.GetBytes(16));
        await Json(res, 200, new { ok = true, tables = r.Tables, rows = r.Rows, confirm = _pendingTok, file = Path.GetFileName(file), msg = $"النسخة سليمة: {r.Tables} جدول فيها {r.Rows:N0} صف. هل تستخدمها بدل بيانات هذا الجهاز الآن؟ (البرنامج عبر الإنترنت لا يتغيّر، والبيانات الحالية تبقى محفوظة.)" });
    }
    async Task RestoreApply(HttpResponse res, JsonElement b)
    {
        var tok = b.ValueKind == JsonValueKind.Object && b.TryGetProperty("confirm", out var c) && c.ValueKind == JsonValueKind.String ? c.GetString()! : "";
        var file = BackupPath(b);
        if (_pendingRestore == null || file != _pendingRestore || tok.Length == 0 || tok != _pendingTok || DateTime.UtcNow - _pendingAt > TimeSpan.FromMinutes(10)) { _pendingRestore = null; await Json(res, 400, new { ok = false, msg = "انتهت مهلة التأكيد — ابدأ الاسترجاع من جديد." }); return; }
        _pendingRestore = null; _pendingTok = ""; _log("الإعدادات من داخل البرنامج: تبديل القاعدة بالنسخة " + Path.GetFileName(file!));
        var (ok, msg) = await _host!.RestoreApplyAsync();
        await Json(res, 200, new { ok, warn = ok && msg.Length > 0, msg = ok ? "تم — النسخة المسترجعة هي العاملة الآن. أعد تحميل الصفحة." + (msg.Length > 0 ? " ⚠️ " + Scrub(msg) : "") : "لم يتم التبديل والبيانات كما هي: " + Scrub(msg) });
    }
    static async Task Json(HttpResponse res, int status, object o) { res.StatusCode = status; res.ContentType = "application/json; charset=utf-8"; await res.WriteAsync(JsonSerializer.Serialize(o)); }
}
