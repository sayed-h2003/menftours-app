// Smart Manager Local Mirror — الإعدادات (ملف mirror.json جنب البرنامج، زي signer.json)
// مفيش أي سر هنا: سر JWT المحلي وكلمات سر Postgres في secrets.dat (DPAPI على ويندوز — Secrets.cs)
using System.Text.Json;
using System.Text.Json.Serialization;

namespace Mirror;

public sealed class MirrorConfig
{
    public const string Version = "0.5.0";
    public int Port { get; set; } = 18766;                         // البوابة المحلية (الواجهة بتفتح http://127.0.0.1:18766)
    public int PgPort { get; set; } = 5433;                        // Postgres المحمول
    public int PostgrestPort { get; set; } = 3001;                 // PostgREST المحلي
    public string CloudUrl { get; set; } = "";                     // https://<project>.supabase.co — بيتكتب من الإعدادات (مش سر)
    public string AppPageUrl { get; set; } = "";                   // رابط البرنامج اللي بيتفتح كل يوم (صفحة الغلاف) — نافذة «متصل» بتفتحه، ومنه بنعرف CloudUrl/CloudAnon (CloudDiscovery)
    public string CloudAnon { get; set; } = "";                    // المفتاح العام anon (عام بطبيعته — نفس اللي الصفحة بتحقنه)
    public string CloudRestUrl { get; set; } = "";                 // فاضي = CloudUrl + /rest/v1 (للاختبار: PostgREST محلي مباشرة)
    public string NetProbeUrl { get; set; } = "http://www.msftconnecttest.com/connecttest.txt";   // فحص «النت شغال؟» لما السحابة ما تردش (نفس رابط ويندوز NCSI) — فاضي = ما نفحصش
    public int SeedRowsPerRun { get; set; } = 80000;               // ميزانية صفوف البذرة الأولى في المزامنة الواحدة (الباقي الليلة الجاية) — رفقاً بالخروج (egress)
    public bool SchemaFromCloud { get; set; } = true;              // أول مزامنة: سحب مخطط القاعدة كامل من pg_catalog (mirror_schema) قبل البذرة
    public string Mode { get; set; } = "auto";                     // auto: متصل ⇒ السحابة زي النهاردة · أوفلاين ⇒ المحلي | local: المحلي دايماً | cloud: السحابة دايماً
    public string BackupDir { get; set; } = "";                    // فولدر النسخة اليومية (داخلي/هارد خارجي) — فاضي = <base>\backups
    public int RetentionDays { get; set; } = 30;                   // الاحتفاظ بالنسخ اليومية
    public int MonthlyKeepMonths { get; set; } = 12;               // نسخة أول الشهر بتتحفظ المدة دي
    public string SyncTime { get; set; } = "03:15";                // وقت المزامنة الليلية (القاهرة) — بعد bak.run (02:40)
    public bool SyncOnStartIfMissed { get; set; } = true;          // الجهاز كان قافل وقت المزامنة ⇒ تتعمل عند أول فتح
    public bool BackupAfterSync { get; set; } = true;
    public bool HotRefresh { get; set; } = true;                   // تحديث ساخن كل ساعة: بصمات data_versions من السحابة (mirror_hot ⇒ {same} غالباً) — الصفوف نفسها ليلياً
    public int HotRefreshMinutes { get; set; } = 60;
    public bool LiveRefresh { get; set; }                          // (0.3.0) تحديث الصفوف كل دقيقة (mirror_live، ملف 782) — مقفول لحد ما يتفتح من الإعدادات
    public int LiveSeconds { get; set; } = 60;                     // الإيقاع في ساعات العمل · بالليل (12–10 القاهرة) كل 5 دقايق
    public int LiveDailyMb { get; set; } = 60;                     // سقف اليوم ⇒ بعده كل 15 دقيقة
    public bool OfflineWrites { get; set; }                        // الكتابة أوفلاين — مقفولة افتراضياً (Offw.cs / OffwUpload.cs)
    public bool OfflineAutoUpload { get; set; }                    // رفع الأوراق لوحده لما النت يرجع — لازم المالك يكون داخل على السحابة في نفس التشغيل (الرمز في الذاكرة بس)
    public bool LocalRender { get; set; } = true;                   // (0.3.7) تحويل PDF/صورة من الجهاز (WebView2 مخفي) لما الصفحة من البوابة المحلية — Render.cs (الإيقاف من الواجهة: localStorage.v960_off_lrender)
    public int RenderTimeoutSec { get; set; } = 60;                 // مهلة التحويل الواحد
    public bool CloudRender { get; set; }                           // (0.3.8) «خدمة التحويل للسحابة»: الجهاز ده بيحوّل مستندات السحابة (render_jobs · ملف 853) بمحركه — مقفول افتراضياً، المدير بيفتحه من الإعدادات ← نسخة الجهاز (RenderWorker.cs)
    // (0.3.9) «عامل العمليات» (Ops.cs): الجهاز بيشغّل مهام البنوك/الإقرار الضريبي بدل GitHub Actions — كله مقفول افتراضياً، المدير بيفتح كل نوع لوحده من الإعدادات ← نسخة الجهاز
    public bool OpsWorker { get; set; }                             // المفتاح الرئيسي للعامل (من غيره ولا نداء للسحابة)
    // (0.4.1) نسخة ويندوز أحدث: فحص دوري (UpdateWatch في AppUpdate.cs) ⇒ إشعار + زر · (0.5.0) وتحديث لوحده لما الجهاز يفضى
    public bool AutoUpdate { get; set; } = true;                    // (0.5.0) فيه أحدث والجهاز فاضي (UpdateGate) ⇒ تنزيل وتبديل وإعادة فتح لوحده. اسم جديد عن قصد: autoUpdateOnStart القديم متخزن false على الأجهزة وبيتساب
    // (0.4.1b) حالة فحص التحديث في ملف جانبي mirror.update.json (مش في mirror.json): إعدادات المستخدم ما تتغيّرش بصمتها من فحص دوري ⇒ اختبار «الإعدادات زي ما هي» بعد التبديل
    [JsonIgnore] public string UpdateNewer { get; set; } = "";       // آخر رقم أحدث اتلقى (فاضي = الحالية هي الأحدث) — بيتقرا عند الفتح قبل أول فحص
    [JsonIgnore] public string UpdateChecked { get; set; } = "";     // وقت آخر فحص اتغيّرت فيه النتيجة (القاهرة)
    [JsonIgnore] public string UpdateNotified { get; set; } = "";    // آخر رقم اتعمل له إشعار جنب الساعة (مرة واحدة لكل رقم)
    [JsonIgnore] public string UpdatePending { get; set; } = "";     // الرقم اللي بنبدّل له دلوقتي ⇒ أول فتح بعده «اتحدّث البرنامج»
    [JsonIgnore] public string UpdateFailVer { get; set; } = "";     // (0.5.0) آخر رقم فشل تطبيقه
    [JsonIgnore] public int UpdateFails { get; set; }                // وعدد مرات فشله (UpdateWatch.MaxFails ⇒ التلقائي يقف للرقم ده)
    public bool EtaRelay { get; set; } = true;                      // (0.4.9) طلبات موقع الضرائب من الجهاز المنفّذ (موافقة المالك 30/12 · EtaRelay.cs · ملف 942)
    public bool OpsBank { get; set; } = true;                       // (0.4.4) وظائف شاشة البنوك جاهزة من غير إعداد (موافقة المالك 29/12): الجهاز اللي السحابة سجّلته «المنفّذ» بينزّل بيئة التشغيل لوحده وبيشتغل بإذن مؤقت من غير مفتاح خدمة. أي حفظ لإعدادات العامل من الشاشة ⇒ false والاختيارات الصريحة هي اللي بتمشي
    public string OpsKinds { get; set; } = "";                      // الأنواع المفتوحة مفصولة بفاصلة: balance · probe · explore · vat · transfer (التحويل لازم يتفتح صراحة — ومن غيره أي مهمة تحويل بتتنفّذ جافة)
    public bool OpsBackup { get; set; }                             // النسخة الليلية المشفّرة (.smpb) من آخر smp_*.dump + تدوير 14 يومية + 8 أسبوعية + نسخة لفولدر اختياري
    public string OpsBackupDir { get; set; } = "";                  // فولدر النسخة المشفّرة الإضافي (مثلاً فولدر Google Drive) — فاضي = من غير نسخة إضافية
    public string OpsBackupTime { get; set; } = "03:40";            // وقت النسخة المشفّرة (القاهرة) — بعد المزامنة والنسخة العادية
    public string OpsRuntimeDir { get; set; } = "";                 // فاضي = <base>\runtime (Node المحمول + playwright + المتصفح)
    public string OpsBridgeRepo { get; set; } = "sayed-h2003/menftours-app";   // جسر GitHub الاختياري: الريبو اللي الـrunner الذاتي بيتسجّل عليه
    public Dictionary<string, string> OpsVars { get; set; } = new();   // متغيّرات BM_* غير سرية (BM_WAIT_MAX, BM_TXSCAN_IN…) بتتبعت للسكربتات زي الـworkflows
    // (0.4.3) مرفقات البرنامج على الجهاز (Files.cs): تنزيل في الخلفية بعد المزامنة ⇒ تتفتح من غير نت
    public bool FilesSync { get; set; } = true;                     // مقفول ⇒ ولا تنزيل، والبوابة تفتح المرفقات من السحابة زي الأول (الملفات اللي على الجهاز بتفضل مكانها)
    public int FilesMaxMb { get; set; } = 4096;                     // سقف مساحة المرفقات على الجهاز
    public int FilesMinFreeMb { get; set; } = 1024;                 // أقل مساحة فاضية تفضل على القرص
    public string PgBinDir { get; set; } = "";                     // فاضي = <base>\pgsql\bin (ويندوز) أو من PATH (لينكس)
    public string PostgrestPath { get; set; } = "";                // فاضي = <base>\postgrest\postgrest.exe أو من PATH
    public string DataDir { get; set; } = "";                      // فاضي = <base>\data\pg
    public string EngineDir { get; set; } = "";                    // فاضي = <base>\app\engine (محرك قراءات الحسابات — mirror/engine/build.mjs)
    public string AppHtmlPath { get; set; } = "";                  // فاضي = <base>\app\index_web.html
    public string VendorDir { get; set; } = "";                    // فاضي = <base>\vendor\files
    public string MigrationsDir { get; set; } = "";                // فاضي = <base>\sql (نسخة من supabase/NNN_*.sql)
    public string DbName { get; set; } = "smp_local";
    public bool AutoStart { get; set; } = true;
    public bool FirstRunDone { get; set; }
    public bool ShortcutsMade { get; set; }                    // (0.3.4) اختصارات سطح المكتب اتعملت بعد أول مزامنة (مرة واحدة؛ زر في الإعدادات يعيدها)
    // الجداول اللي ما بتتنسخش من السحابة (القياس والأداء مستبعدين) — الأسرار والطوابير والكاش برضه
    public List<string> ExcludeTables { get; set; } = new()
    {
        "app_secrets", "gas_props", "app_devices", "login_attempts",
        "perf_hist", "perf_agg", "perf_usr", "perf_daily", "slow_ops", "csn_runs", "aud_trail", "diag_reports", "db_load", "tg_edge_log", "gle_run_log", "gle_js_dump",
        "read_cache", "rx_cache", "rx_cache2", "aci_cache",
        "app_outbox", "gl_outbox", "wake_state", "bm_jobs", "vat_jobs", "hb_led", "app_presence",
    };

    [JsonIgnore] public string Path { get; private set; } = "";
    [JsonIgnore] public string BaseDir => System.IO.Path.GetDirectoryName(Path) ?? AppContext.BaseDirectory;
    public string Resolve(string v, params string[] dflt) => string.IsNullOrWhiteSpace(v) ? System.IO.Path.Combine(new[] { BaseDir }.Concat(dflt).ToArray()) : v;
    [JsonIgnore] public string BackupDirR => Resolve(BackupDir, "backups");
    [JsonIgnore] public string DataDirR => Resolve(DataDir, "data", "pg");
    [JsonIgnore] public string EngineDirR => Resolve(EngineDir, "app", "engine");
    [JsonIgnore] public string AppHtmlR => Resolve(AppHtmlPath, "app", "index_web.html");
    [JsonIgnore] public string VendorDirR => Resolve(VendorDir, "vendor", "files");
    [JsonIgnore] public string MigrationsDirR => Resolve(MigrationsDir, "sql");
    [JsonIgnore] public string OpsRuntimeDirR => Resolve(OpsRuntimeDir, "runtime");
    [JsonIgnore] public bool OpsOn => OpsWorker || OpsBank;
    [JsonIgnore] public string[] OpsKindList => (OpsBank ? "balance,transfer,probe,explore," + OpsKinds : OpsKinds).Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries).Where(k => k is "balance" or "probe" or "explore" or "vat" or "transfer").Distinct().ToArray();
    [JsonIgnore] public string LocalUrl => "http://127.0.0.1:" + Port;
    public string PgBin(string exe)
    {
        var d = string.IsNullOrWhiteSpace(PgBinDir) ? System.IO.Path.Combine(BaseDir, "pgsql", "bin") : PgBinDir;
        var p = System.IO.Path.Combine(d, exe + (OperatingSystem.IsWindows() ? ".exe" : ""));
        return File.Exists(p) ? Tool(p) : exe;   // مش موجود جنب البرنامج ⇒ من PATH (لينكس: /usr/lib/postgresql/16/bin في PATH)
    }
    /// <summary>مسار يصلح لأدوات Postgres حتى لو فولدر البرنامج اسمه عربي (WinPath).</summary>
    public string Tool(string path) => WinPath.Map(path, BaseDir);
    public string PgBinPath => Tool(string.IsNullOrWhiteSpace(PgBinDir) ? System.IO.Path.Combine(BaseDir, "pgsql", "bin") : PgBinDir);
    public string PostgrestExe()
    {
        if (!string.IsNullOrWhiteSpace(PostgrestPath)) return PostgrestPath;
        var p = System.IO.Path.Combine(BaseDir, "postgrest", OperatingSystem.IsWindows() ? "postgrest.exe" : "postgrest");
        return File.Exists(p) ? Tool(p) : "postgrest";
    }
    public TimeOnly SyncAt => TimeOnly.TryParse(SyncTime, out var t) ? t : new TimeOnly(3, 15);

    static readonly JsonSerializerOptions J = new() { WriteIndented = true, PropertyNamingPolicy = JsonNamingPolicy.CamelCase, Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping };
    public static string DefaultPath()
    {
        var env = Environment.GetEnvironmentVariable("SMM_CONFIG");
        if (!string.IsNullOrEmpty(env)) return env;
        var exeDir = AppContext.BaseDirectory;
        try { var probe = System.IO.Path.Combine(exeDir, ".write_probe"); File.WriteAllText(probe, "x"); File.Delete(probe); return System.IO.Path.Combine(exeDir, "mirror.json"); }
        catch
        {
            var la = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData, Environment.SpecialFolderOption.Create);
            if (string.IsNullOrEmpty(la)) la = System.IO.Path.GetTempPath();
            var d = System.IO.Path.Combine(la, "SmartManagerMirror"); Directory.CreateDirectory(d); return System.IO.Path.Combine(d, "mirror.json");
        }
    }
    public static MirrorConfig Load(string? path = null)
    {
        path ??= DefaultPath();
        MirrorConfig c;
        try { c = File.Exists(path) ? JsonSerializer.Deserialize<MirrorConfig>(File.ReadAllText(path), J) ?? new MirrorConfig() : new MirrorConfig(); }
        catch { c = new MirrorConfig(); }
        c.Path = path;
        if (!File.Exists(path)) c.Save();
        c.LoadUpdate();
        return c;
    }
    readonly object _lk = new();
    public void Save() { lock (_lk) { var tmp = Path + ".tmp"; File.WriteAllText(tmp, JsonSerializer.Serialize(this, J)); File.Move(tmp, Path, true); } }

    // (0.4.1b) حالة التحديث: ملف جانبي جنب mirror.json (في Keep عشان يعدّي التبديل) — بيتكتب بس لما قيمة تتغيّر
    public const string UpdateFile = "mirror.update.json";
    [JsonIgnore] public string UpdatePath => System.IO.Path.Combine(System.IO.Path.GetDirectoryName(Path) ?? ".", UpdateFile);
    sealed class UpdState { public string Newer { get; set; } = ""; public string Checked { get; set; } = ""; public string Notified { get; set; } = ""; public string Pending { get; set; } = ""; public string FailVer { get; set; } = ""; public int Fails { get; set; } }
    void LoadUpdate()
    {
        try { if (!File.Exists(UpdatePath)) return; var u = JsonSerializer.Deserialize<UpdState>(File.ReadAllText(UpdatePath), J); if (u == null) return; UpdateNewer = u.Newer ?? ""; UpdateChecked = u.Checked ?? ""; UpdateNotified = u.Notified ?? ""; UpdatePending = u.Pending ?? ""; UpdateFailVer = u.FailVer ?? ""; UpdateFails = u.Fails; } catch { }
    }
    public void SaveUpdate()
    {
        lock (_lk)
        {
            var u = new UpdState { Newer = UpdateNewer, Checked = UpdateChecked, Notified = UpdateNotified, Pending = UpdatePending, FailVer = UpdateFailVer, Fails = UpdateFails };
            if (u.Newer.Length == 0 && u.Checked.Length == 0 && u.Notified.Length == 0 && u.Pending.Length == 0 && u.FailVer.Length == 0) { try { File.Delete(UpdatePath); } catch { } return; }
            var tmp = UpdatePath + ".tmp"; File.WriteAllText(tmp, JsonSerializer.Serialize(u, J)); File.Move(tmp, UpdatePath, true);
        }
    }
}
