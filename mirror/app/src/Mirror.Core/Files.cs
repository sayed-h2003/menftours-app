// Smart Manager Local Mirror — (0.4.3) مرفقات البرنامج على الجهاز: تنزيل ملفات المخازن في الخلفية + فتحها من البوابة أوفلاين/متصل بنفس صلاحيات السحابة
//   القايمة: mirror_files (ملف 895، دور mirror) ⇒ {same} لو مفيش جديد · الملف: GET functions/v1/msgf/mf?b=&p= برمز الجهاز نفسه (مفيش service_role ولا سياسات مخزن للجهاز)
//   التخزين: <base>\data\files\<مخزن>\<xx>\<md5(مخزن/مسار)>-<md5(البصمة)[8]>.bin — الاسم الأصلي ما بيدخلش في مسار الملف أبداً (حروف ممنوعة/أسماء طويلة/.. ⇒ مستحيلة)، والملف ما بيتعدّلش بعد كتابته
//     (نسخة جديدة = اسم جديد) ⇒ الاستئناف مجاني (الموجود بحجمه الصح بيتعدّى) والنسخة الاحتياطية بتنسخ الجديد بس. كتابة ذرّية: .part ثم تبديل الاسم بعد مطابقة الحجم والبصمة.
//   الفهرس: data\files\index.json (المسارات والأحجام وشرط قراءة المخزن) — لو ضاع بيتجاب تاني من غير تنزيل الملفات من جديد. اللي اختفى من السحابة: ما بيتفتحش، وبيتمسح من الجهاز بعد 30 يوم.
//   الإيقاع: بعد كل مزامنة + كل ساعة ({same} غالباً) + زر المدير · 3 ملفات مع بعض · وقت الذروة (1–5 العصر) 10 ميجا بالكتير للتلقائي · سقف مساحة + حد أدنى فاضي على القرص
//   الصلاحية محلياً (FileAccess): شرط storage.objects الحي نفسه (جاي مع القايمة) بيتقيّم على القاعدة المحلية بدور authenticated ورمز المستخدم · msg_att_get_ok / bm_rcpt_get_ok / einv_att_ok عبر PostgREST المحلي
//     — أي خطأ أو شك ⇒ رفض. السحابة قبل 895 أو من غير mf (404/PGRST202) ⇒ سطر واحد في السجل والبوابة زي ما كانت بالظبط. الإيقاف: الإعداد «المرفقات» أو p2.mirror_files (بيوقف التنزيل بس).
using System.Net;
using System.Net.Http.Headers;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Npgsql;

namespace Mirror;

public sealed class FileMirror : IDisposable
{
    public static readonly string[] Buckets = { "bk-att", "gl-att", "bm-rcpt", "msg-att", "einv-att", "logos" };   // = 895
    public const int Parallel = 3, KeepGoneDays = 30, MaxStreak = 5, MaxMoved = 3, PeakMb = 10; public const long MaxFile = 64L << 20;
    public static readonly TimeSpan Every = TimeSpan.FromMinutes(60), Retry = TimeSpan.FromMinutes(10), AbsentWait = TimeSpan.FromHours(6), OffWait = TimeSpan.FromMinutes(30);
    public sealed class Entry { public string B { get; set; } = ""; public string P { get; set; } = ""; public long N { get; set; } public string V { get; set; } = ""; public long T { get; set; } public DateTime? Gone { get; set; } }
    public sealed class Index { public string H { get; set; } = ""; public string Pol { get; set; } = ""; public string[] Pub { get; set; } = Array.Empty<string>(); public string[] Bk { get; set; } = Array.Empty<string>(); public DateTime At { get; set; } public bool? Md5 { get; set; } public List<Entry> F { get; set; } = new(); }

    readonly MirrorConfig _cfg; readonly LocalSecrets _sec; readonly Func<GatewayState> _st; readonly Action<string> _log; readonly Action _save; readonly HttpMessageHandler? _handler; readonly CancellationTokenSource _cts = new();
    readonly object _lk = new(); Index _ix = new(); readonly Dictionary<string, Entry> _by = new(StringComparer.Ordinal); readonly HashSet<string> _have = new(StringComparer.Ordinal); readonly SemaphoreSlim _run = new(1, 1); readonly Dictionary<string, Task<string?>> _now = new(StringComparer.Ordinal);
    CloudApi? _api; MirrorAuth? _auth; HttpClient? _http; Task? _loop; DateTime _next = DateTime.MinValue; string _seenSync = "", _why = "", _err = ""; int _failed, _doneRun, _todoRun, _moved; volatile bool _running, _absentSaid; DateTime _lastDl;
    public FileMirror(MirrorConfig cfg, LocalSecrets sec, Func<GatewayState> st, Action<string> log, Action? saveSecrets = null, HttpMessageHandler? handler = null)
    { _cfg = cfg; _sec = sec; _st = st; _log = log; _save = saveSecrets ?? (() => { }); _handler = handler; Load(); }

    // ── الأسماء والفهرس ──
    public static string RootOf(MirrorConfig cfg) => Path.Combine(cfg.BaseDir, "data", "files");
    public string Root => RootOf(_cfg); static string IndexOf(string root) => Path.Combine(root, "index.json");
    static string Hex(string s) => Convert.ToHexString(MD5.HashData(Encoding.UTF8.GetBytes(s))).ToLowerInvariant();
    static string Key(string b, string p) => b + "/" + p;
    /// <summary>المسار النسبي للملف على الجهاز — من البصمات بس (المخزن من القايمة الصريحة).</summary>
    public static string NameOf(string b, string p, string v) { if (!Buckets.Contains(b)) throw new ArgumentException("bucket"); var h = Hex(Key(b, p)); return Path.Combine(b, h[..2], h + "-" + Hex(v)[..8] + ".bin"); }
    string PathOf(Entry e) => Path.Combine(Root, NameOf(e.B, e.P, e.V));
    static bool Ok(string path, long n) { try { var f = new FileInfo(path); return f.Exists && f.Length == n; } catch { return false; } }
    public static Index? ReadIndex(string root)
    {
        try { var p = IndexOf(root); if (!File.Exists(p)) return null; var x = JsonSerializer.Deserialize<Index>(File.ReadAllText(p)); if (x == null) return null; x.F.RemoveAll(e => !Buckets.Contains(e.B) || e.P.Length == 0); return x; } catch (Exception e) when (e is IOException or JsonException or UnauthorizedAccessException) { return null; }
    }
    /// <summary>تحميل الفهرس من القرص (وبعد استرجاع نسخة).</summary>
    public void Load() { var x = ReadIndex(Root) ?? new Index(); lock (_lk) { _ix = x; _by.Clear(); _have.Clear(); foreach (var e in x.F) { _by[Key(e.B, e.P)] = e; if (Ok(PathOf(e), e.N)) _have.Add(Key(e.B, e.P)); } } }
    void Save() { string j; lock (_lk) j = JsonSerializer.Serialize(_ix); Directory.CreateDirectory(Root); var t = IndexOf(Root) + ".tmp"; File.WriteAllText(t, j); File.Move(t, IndexOf(Root), true); }

    // ── الحالة ──
    /// <summary>البوابة تخدم المرفقات من هنا؟ (الإعداد مفتوح وقايمة وصلت مرة على الأقل) — لأ ⇒ المسار القديم زي ما هو.</summary>
    public bool Serving { get { lock (_lk) return _cfg.FilesSync && _ix.H.Length > 0; } }
    public string Policy { get { lock (_lk) return _ix.Pol; } }
    public bool IsPublic(string b) { lock (_lk) return _ix.Pub.Contains(b); }
    /// <summary>المخزن ده مسموح لمستخدم المزامنة؟ (895 بترجّع القايمة: مستخدم mirror بس من غير إيصالات البنك ومرفقات الرسائل) — لأ ⇒ عمره ما يتخدم من الجهاز.</summary>
    public bool Allowed(string b) { lock (_lk) return _ix.Bk.Contains(b); }
    public bool Running => _running;
    public object Status()
    {
        lock (_lk)
        {
            long n = 0, all = 0; int have = 0, tot = 0; foreach (var e in _ix.F) if (e.Gone == null) { tot++; all += e.N; if (_have.Contains(Key(e.B, e.P))) { have++; n += e.N; } }
            return new { on = _cfg.FilesSync, ready = _ix.H.Length > 0, running = _running, total = tot, have, missing = tot - have, mb = Math.Round(n / 1048576.0, 1), totalMb = Math.Round(all / 1048576.0, 1), at = _ix.At == default ? "" : Cairo(_ix.At), lastFile = _lastDl == default ? "" : Cairo(_lastDl), failed = _failed, limited = _ix.H.Length > 0 && _ix.Bk.Length < Buckets.Length, why = _why, whyText = WhyText(_why), err = _err, run = _running ? new { done = _doneRun, total = _todoRun } : null };
        }
    }
    static string Cairo(DateTime utc) { try { return TimeZoneInfo.ConvertTimeFromUtc(DateTime.SpecifyKind(utc, DateTimeKind.Utc), Scheduler.Cairo).ToString("yyyy-MM-dd HH:mm"); } catch { return utc.ToString("yyyy-MM-dd HH:mm"); } }
    /// <summary>سطر اللوحة: «612 من 629 · 140.2 م.ب · آخر تحديث … · الناقص 17».</summary>
    public string Line()
    {
        using var d = JsonDocument.Parse(JsonSerializer.Serialize(Status())); var r = d.RootElement; string S(string k) => r.GetProperty(k).ToString();
        if (!_cfg.FilesSync) return "التنزيل موقوف من الإعدادات"; if (!r.GetProperty("ready").GetBoolean()) return S("whyText").Length > 0 ? S("whyText") : "لم تُنزَّل المرفقات بعد";
        return S("have") + " من " + S("total") + " · " + S("mb") + " م.ب" + (r.GetProperty("missing").GetInt32() > 0 ? " · الناقص " + S("missing") : "") + (S("at").Length > 0 ? " · آخر تحديث " + S("at") : "") + (S("whyText").Length > 0 ? " · " + S("whyText") : "") + (r.GetProperty("limited").GetBoolean() ? " · " + LimitedMsg : "");
    }
    public const string LimitedMsg = "إيصالات البنك ومرفقات الرسائل تتطلب أن يكون مستخدم المزامنة مديراً";
    static string WhyText(string w) => w switch { "" => "", "absent" => "ميزة المرفقات غير متاحة على السحابة بعد", "switch-off" => "موقوفة من مفاتيح السحابة", "auth" => "تعذّر دخول مستخدم المزامنة", "space" => "المساحة الخالية على القرص غير كافية", "cap" => "بلغت المرفقات الحد الأقصى للمساحة", "peak" => "يُستكمل التنزيل بعد وقت الذروة", "net" => "تعذّر الاتصال — تُعاد المحاولة تلقائياً", "moved" => "كانت المرفقات تتغيّر أثناء القراءة — تُعاد المحاولة في الدورة التالية", "partial" => "تعذّر تنزيل بعض الملفات — تُعاد المحاولة تلقائياً", _ => w };

    // ── الجدولة ──
    public void Start() { _loop ??= Task.Run(LoopAsync); }
    async Task LoopAsync()
    {
        try { await Task.Delay(TimeSpan.FromSeconds(45), _cts.Token); } catch { return; }
        while (!_cts.IsCancellationRequested)
        {
            try { if (Due(DateTime.UtcNow)) await RunAsync(false, _cts.Token); } catch (OperationCanceledException) when (_cts.IsCancellationRequested) { break; } catch (Exception e) { _err = Short(e.Message); _next = DateTime.UtcNow + Retry; _log("المرفقات: " + e.GetType().Name + " " + Short(e.Message)); }
            try { await Task.Delay(TimeSpan.FromSeconds(30), _cts.Token); } catch { break; }
        }
    }
    bool Ready(out string why) { why = ""; if (!_cfg.FilesSync) why = "off"; else if (_st().Net != NetState.Ok) why = "net"; else if (!CloudSync.Configured(_cfg, _sec) || _cfg.CloudUrl.Length == 0) why = "no-cloud-user"; return why.Length == 0; }
    public bool Due(DateTime utc)
    {
        if (!Ready(out _)) return false; var s = _st().LastSync; if (s != _seenSync && _why is not ("absent" or "switch-off" or "auth")) return true;   // خلصت مزامنة جديدة
        return utc >= _next;
    }
    /// <summary>زر المدير: يبدأ في الخلفية (بيتخطى الانتظار وحد الذروة).</summary>
    public (bool ok, string msg) Kick()
    {
        if (!_cfg.FilesSync) return (false, "تنزيل المرفقات موقوف — فعّله من الإعدادات أولاً."); if (_running) return (true, "تنزيل المرفقات جارٍ بالفعل.");
        if (!Ready(out var w)) return (false, w == "net" ? "يلزم الاتصال بالسحابة لتنزيل المرفقات." : "مستخدم المزامنة غير مضبوط."); _absentSaid = false;
        _ = Task.Run(async () => { try { await RunAsync(true, _cts.Token); } catch (Exception e) { _err = Short(e.Message); _log("المرفقات: " + e.GetType().Name + " " + Short(e.Message)); } }); return (true, "بدأ تنزيل المرفقات — تابع التقدّم هنا.");
    }

    // ── الجولة ──
    (CloudApi api, MirrorAuth auth, HttpClient http) Clients()
    {
        lock (_lk)
        {
            if (_api == null) { _api = new CloudApi(_cfg, _handler); _auth = new MirrorAuth(_api, _sec, _save, _log); _http = _handler == null ? new HttpClient(new SocketsHttpHandler { AllowAutoRedirect = false, AutomaticDecompression = DecompressionMethods.None }) : new HttpClient(_handler, false); _http.Timeout = TimeSpan.FromSeconds(100); }
            return (_api, _auth!, _http!);
        }
    }
    static bool NoFeature(CloudApiException e) => e.Status == 404 || e.Code is "PGRST202" or "42883";
    sealed class AbsentException : Exception { } sealed class RejectedException : Exception { }   // Absent: الدالة/الملف مش على السحابة · Rejected: الرمز اترفض
    /// <summary>جولة كاملة: القايمة ⇒ الناقص ⇒ التنضيف. بترجع سبب التوقف ("" = كله نزل).</summary>
    public async Task<string> RunAsync(bool manual, CancellationToken ct = default, DateTime? nowCairo = null)
    {
        if (!await _run.WaitAsync(0, ct)) return "busy";
        _running = true; _doneRun = _todoRun = _failed = 0; _err = ""; var t0 = Environment.TickCount64; long got = 0; _seenSync = _st().LastSync;
        try
        {
            string tok; var (api, auth, _) = Clients();
            try { tok = await auth.TokenAsync(ct); } catch (InvalidOperationException e) { return Stop("auth", Retry * 2, _why == "auth" ? null : "الدخول: " + Short(e.Message)); }
            string list;
            try { list = await ListAsync(api, tok, ct); }
            catch (CloudApiException e) when (NoFeature(e)) { return Absent("ملف القاعدة 895 غير مطبّق على السحابة"); }
            catch (CloudApiException e) when (e.Status is 401 or 403 || e.Code == "42501") { _sec.CloudToken = ""; return Stop("auth", Retry * 2, _why == "auth" ? null : "القائمة: " + Short(e.Message)); }
            catch (Exception e) when (Net(e, ct)) { return Stop("net", Retry, "القائمة: " + Short(e.Message)); }
            if (list == "off") return Stop("switch-off", OffWait, _why == "switch-off" ? null : "التنزيل موقوف من مفتاح السحابة mirror_files");
            // رفع حصل بين صفحتين ⇒ من الأول بعد دقيقة — 3 مرات بالكتير، وبعدها الدورة العادية (خطأ ثابت في القايمة ما يبقاش تنزيل قايمة كل دقيقة للأبد)
            if (list == "moved") { if (++_moved <= MaxMoved) return Stop("net", TimeSpan.FromMinutes(1), null); _moved = 0; return Stop("moved", Every, "القايمة اتغيّرت أثناء القراءة " + (MaxMoved + 1) + " مرات — هنستنى الدورة العادية"); }
            _moved = 0;

            List<Entry> todo; long have; lock (_lk) { foreach (var e in _ix.F) if (e.Gone == null && Ok(PathOf(e), e.N)) _have.Add(Key(e.B, e.P)); else _have.Remove(Key(e.B, e.P));   // اللي رجع من نسخة / اتمسح بإيد حد
                todo = _ix.F.Where(e => e.Gone == null && !_have.Contains(Key(e.B, e.P))).OrderByDescending(e => e.T).ToList(); have = _ix.F.Where(e => _have.Contains(Key(e.B, e.P))).Sum(e => e.N); }
            var why = ""; long cap = _cfg.FilesMaxMb * 1048576L, peak = !manual && LiveSync.Peak(nowCairo ?? Scheduler.NowCairo()) ? PeakMb * 1048576L : long.MaxValue; var pick = new List<Entry>(); long sum = 0;
            foreach (var e in todo) { if (e.N > MaxFile || !manual && Tried(e, false) >= MaxTries) { _failed++; continue; } if (have + sum + e.N > cap) { why = "cap"; continue; } if (sum + e.N > peak) { why = "peak"; break; } sum += e.N; pick.Add(e); }
            _todoRun = pick.Count; int streak = 0; string stop = "";
            using (var inner = CancellationTokenSource.CreateLinkedTokenSource(ct))
                try
                {
                    await System.Threading.Tasks.Parallel.ForEachAsync(pick, new ParallelOptions { MaxDegreeOfParallelism = Parallel, CancellationToken = inner.Token }, async (e, c) =>
                    {
                        if (stop.Length > 0) return;
                        if (!Space(e.N)) { stop = "space"; inner.Cancel(); return; }
                        try { if (await GetAsync(e.B, e.P, e, tok, c) != null) { Interlocked.Increment(ref _doneRun); Interlocked.Add(ref got, e.N); Volatile.Write(ref streak, 0); } else { Tried(e, true); Interlocked.Increment(ref _failed); } }
                        catch (AbsentException) { stop = "absent"; inner.Cancel(); }
                        catch (RejectedException) { stop = "auth"; _sec.CloudToken = ""; inner.Cancel(); }
                        catch (Exception x) when (x is IOException or HttpRequestException or UnauthorizedAccessException or OperationCanceledException)
                        { if (c.IsCancellationRequested) return; Tried(e, true); _err = Short(x.Message); Interlocked.Increment(ref _failed); if (Interlocked.Increment(ref streak) >= MaxStreak) { stop = "net"; inner.Cancel(); } }
                    });
                }
                catch (OperationCanceledException) when (!ct.IsCancellationRequested) { }
            Sweep(DateTime.UtcNow); lock (_lk) if (_ix.Md5 != null || _doneRun > 0) Save();
            if (_doneRun > 0 || _failed > 0) _log($"المرفقات: نزل {_doneRun} من {todo.Count} ({got / 1048576.0:0.0} ميجا · {(Environment.TickCount64 - t0) / 1000} ث)" + (_failed > 0 ? $" · تعذّر {_failed}" + (_err.Length > 0 ? " (" + _err + ")" : "") : ""));
            if (stop == "absent") return Absent("دالة msgf على السحابة من غير عملية المرفقات (mf)");
            if (stop.Length > 0) return Stop(stop, stop == "space" ? Every : Retry, stop == "space" ? "المساحة الفاضية على القرص أقل من الحد (" + _cfg.FilesMinFreeMb + " ميجا)" : null);
            if (why.Length == 0 && _failed > 0) why = "partial";
            return Stop(why, why is "partial" or "peak" ? Retry * 3 : Every, null);
        }
        finally { _running = false; _run.Release(); }
    }
    string Stop(string why, TimeSpan wait, string? say) { if (say != null) _log("المرفقات: " + say); _why = why; _next = DateTime.UtcNow + wait; return why; }
    string Absent(string say) { var first = !_absentSaid; _absentSaid = true; return Stop("absent", AbsentWait, first ? say + " — المرفقات تفضل من السحابة كما كانت" : null); }   // مرة واحدة في السجل
    static bool Net(Exception e, CancellationToken ct) => e is CloudApiException or HttpRequestException or IOException or JsonException || e is OperationCanceledException && !ct.IsCancellationRequested;
    bool Space(long n) { try { var d = new DriveInfo(Path.GetPathRoot(Path.GetFullPath(Root))!); return FreeBytes?.Invoke() is { } f ? f - n > _cfg.FilesMinFreeMb * 1048576L : d.AvailableFreeSpace - n > _cfg.FilesMinFreeMb * 1048576L; } catch { return FreeBytes == null; } }
    public Func<long>? FreeBytes { get; set; }   // للاختبار

    async Task<string> ListAsync(CloudApi api, string tok, CancellationToken ct)
    {
        string known, h = "", after = "", pol = ""; var pub = Array.Empty<string>(); var bk = pub; var all = new List<Entry>(); lock (_lk) known = _ix.H; long n = 0;
        for (int page = 0; page < 1000; page++)
        {
            using var d = await api.RpcAsync("mirror_files", new { p_after = after, p_size = 1000, p_known = after.Length == 0 ? known : "" }, tok, ct); var r = d.RootElement;
            if (r.ValueKind != JsonValueKind.Object) throw new JsonException("mirror_files");
            if (r.TryGetProperty("off", out _)) return "off";
            if (r.TryGetProperty("same", out _)) { lock (_lk) _ix.At = DateTime.UtcNow; Save(); return "same"; }
            var ph = r.GetProperty("h").GetString() ?? ""; if (page == 0) { h = ph; n = r.GetProperty("n").GetInt64(); pol = r.TryGetProperty("pol", out var pj) && pj.ValueKind == JsonValueKind.String ? pj.GetString()! : ""; if (r.TryGetProperty("pub", out var pu) && pu.ValueKind == JsonValueKind.Array) pub = pu.EnumerateArray().Select(x => x.GetString() ?? "").Where(Buckets.Contains).ToArray(); if (r.TryGetProperty("bk", out var bj) && bj.ValueKind == JsonValueKind.Array) bk = bj.EnumerateArray().Select(x => x.GetString() ?? "").Where(Buckets.Contains).ToArray(); } else if (ph != h) return "moved";
            foreach (var x in r.GetProperty("rows").EnumerateArray()) { var b = x[0].GetString() ?? ""; var p = x[1].GetString() ?? ""; if (Buckets.Contains(b) && p.Length > 0) all.Add(new Entry { B = b, P = p, N = x[2].GetInt64(), V = x[3].GetString() ?? "", T = x[4].ValueKind == JsonValueKind.Number ? x[4].GetInt64() : 0 }); }
            if (!r.TryGetProperty("next", out var nx) || nx.ValueKind != JsonValueKind.String) break; after = nx.GetString()!;
        }
        if (all.Count != n) return "moved";
        lock (_lk)
        {
            var now = DateTime.UtcNow; var seen = new HashSet<string>(StringComparer.Ordinal);
            if (all.Count == 0 && _have.Count > 0) { _log("المرفقات: السحابة ردّت بقايمة فاضية — اللي على الجهاز زي ما هو"); return "same"; }
            foreach (var e in all)
            {
                var k = Key(e.B, e.P); seen.Add(k);
                if (_by.TryGetValue(k, out var o)) { o.Gone = null; o.T = e.T; if (o.V != e.V || o.N != e.N) { Retire(o, now); o.V = e.V; o.N = e.N; if (Ok(PathOf(o), o.N)) _have.Add(k); else _have.Remove(k); } }
                else { _by[k] = e; _ix.F.Add(e); if (Ok(PathOf(e), e.N)) _have.Add(k); }
            }
            foreach (var o in _ix.F) if (o.Gone == null && !seen.Contains(Key(o.B, o.P))) o.Gone = now;
            _ix.H = h; _ix.Pol = pol; _ix.Pub = pub; _ix.Bk = bk; _ix.At = now;
        }
        Save(); return "ok";
    }
    // النسخة القديمة من ملف اتغيّر: وقتها يبقى «دلوقتي» ⇒ التنضيف يستنى 30 يوم من التغيير
    void Retire(Entry o, DateTime now) { try { var p = PathOf(o); if (File.Exists(p)) File.SetLastWriteTimeUtc(p, now); } catch { } }
    /// <summary>اللي اختفى من السحابة من 30 يوم · ملفات مالهاش صف أقدم من 30 يوم · بقايا تنزيل مقطوع.</summary>
    public int Sweep(DateTime utc)
    {
        int n = 0; HashSet<string> keep;
        lock (_lk)
        {
            foreach (var e in _ix.F.Where(e => e.Gone is { } g && utc - g > TimeSpan.FromDays(KeepGoneDays)).ToList()) { try { File.Delete(PathOf(e)); n++; } catch { continue; } _ix.F.Remove(e); _by.Remove(Key(e.B, e.P)); _have.Remove(Key(e.B, e.P)); }
            keep = _ix.F.Select(PathOf).ToHashSet(StringComparer.OrdinalIgnoreCase);
        }
        if (Directory.Exists(Root)) foreach (var f in Directory.EnumerateFiles(Root, "*", SearchOption.AllDirectories))
                try { var age = utc - File.GetLastWriteTimeUtc(f); if (f.EndsWith(".part") ? age > TimeSpan.FromHours(6) : f.EndsWith(".bin") && age > TimeSpan.FromDays(KeepGoneDays) && !keep.Contains(f)) { File.Delete(f); n++; } } catch { }
        return n;
    }

    // ملف بيقع كل مرة (حجم/بصمة غلط على السحابة): 3 محاولات في اليوم بالكتير ⇒ ما نسحبوش كل نص ساعة (زر المدير بيتخطاها)
    const int MaxTries = 3; readonly Dictionary<string, (DateTime day, int n)> _tries = new(StringComparer.Ordinal);
    int Tried(Entry e, bool add) { var k = Key(e.B, e.P) + "|" + e.V; lock (_tries) { var n = _tries.TryGetValue(k, out var t) && t.day == DateTime.UtcNow.Date ? t.n : 0; if (add) _tries[k] = (DateTime.UtcNow.Date, ++n); return n; } }

    // ── ملف واحد ──
    /// <summary>تنزيل ملف (نداء واحد لكل ملف في نفس اللحظة). null = مش موجود على السحابة/ناقص · AbsentException = السحابة من غير العملية.</summary>
    Task<string?> GetAsync(string b, string p, Entry? known, string tok, CancellationToken ct)
    {
        var k = Key(b, p); lock (_now)
        {
            if (_now.TryGetValue(k, out var t)) return t;
            t = Task.Run(async () => { try { return await FetchAsync(b, p, known, tok, ct); } finally { lock (_now) _now.Remove(k); } }); _now[k] = t; return t;
        }
    }
    async Task<string?> FetchAsync(string b, string p, Entry? known, string tok, CancellationToken ct)
    {
        string? first = null;
        for (int i = 0; ; i++)
        {
            var (path, md5, want) = await OnceAsync(b, p, known, tok, first, ct); if (path != null || md5 == null) return path;
            if (i >= 1) return null; first = md5; _log("المرفقات: بصمة ملف مش مطابقة — محاولة تانية (" + Hex(Key(b, p))[..8] + ")");
        }
    }
    /// <summary>first = بصمة المحاولة اللي فاتت لو ما طابقتش: نفس المحتوى مرتين والسحابة عمرها ما طابقت md5 ⇒ eTag المخزن ده مش md5 ⇒ الحجم بيكفي من هنا ورايح.</summary>
    async Task<(string? path, string? md5, string want)> OnceAsync(string b, string p, Entry? known, string tok, string? first, CancellationToken ct)
    {
        using var lim = CancellationTokenSource.CreateLinkedTokenSource(ct); lim.CancelAfter(TimeSpan.FromMinutes(3));
        using var req = new HttpRequestMessage(HttpMethod.Get, _cfg.CloudUrl.TrimEnd('/') + "/functions/v1/msgf/mf?b=" + Uri.EscapeDataString(b) + "&p=" + Uri.EscapeDataString(p));
        req.Headers.TryAddWithoutValidation("apikey", _cfg.CloudAnon); req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", tok);
        using var res = await Clients().http.SendAsync(req, HttpCompletionOption.ResponseHeadersRead, lim.Token);
        if (!res.IsSuccessStatusCode)
        {
            var body = await res.Content.ReadAsStringAsync(lim.Token); var mine = Regex.IsMatch(body, "\"mf\"\\s*:\\s*true");
            if (!mine && (int)res.StatusCode is 400 or 404) throw new AbsentException();
            if ((int)res.StatusCode == 401) throw new RejectedException();
            if (mine && (int)res.StatusCode is 400 or 403 or 404) return (null, null, "");
            throw new HttpRequestException("msgf " + (int)res.StatusCode);
        }
        string Hd(string n) => res.Headers.TryGetValues(n, out var v) ? v.FirstOrDefault() ?? "" : "";
        var ver = Hd("X-Mf-V"); var size = long.TryParse(Hd("X-Mf-Size"), out var sz) && sz > 0 ? sz : known?.N ?? -1; if (ver.Length == 0) ver = known?.V ?? ""; if (size < 0 || ver.Length == 0) throw new AbsentException();   // رد 200 من حاجة تانية غير mf
        if (size > MaxFile) return (null, null, "");
        var e = new Entry { B = b, P = p, N = size, V = ver, T = known?.T ?? DateTimeOffset.UtcNow.ToUnixTimeSeconds() }; var file = PathOf(e); Directory.CreateDirectory(Path.GetDirectoryName(file)!);
        if (Ok(file, size)) { Add(e); return (file, null, ver); }
        var part = file + "." + Guid.NewGuid().ToString("N")[..6] + ".part"; string md5;
        try
        {
            using (var h = IncrementalHash.CreateHash(HashAlgorithmName.MD5))
            {
                long n = 0;
                await using (var src = await res.Content.ReadAsStreamAsync(lim.Token))
                await using (var fs = new FileStream(part, FileMode.CreateNew, FileAccess.Write, FileShare.None, 81920, true))
                {
                    var buf = new byte[81920]; int k; while ((k = await src.ReadAsync(buf, lim.Token)) > 0) { if ((n += k) > size) break; h.AppendData(buf, 0, k); await fs.WriteAsync(buf.AsMemory(0, k), lim.Token); }
                    await fs.FlushAsync(lim.Token); fs.Flush(true);
                }
                if (n != size) throw new IOException("حجم الملف " + n + " والمتوقع " + size);
                md5 = Convert.ToHexString(h.GetHashAndReset()).ToLowerInvariant();
            }
            if (Regex.IsMatch(ver, "^[0-9a-f]{32}$"))
            {
                bool? kind; lock (_lk) kind = _ix.Md5;
                if (md5 == ver) { lock (_lk) _ix.Md5 = true; }
                else if (kind == true || kind == null && md5 != first) return (null, md5, ver);
                else if (kind == null) { lock (_lk) _ix.Md5 = false; _log("المرفقات: بصمة المخزن مش md5 — المطابقة بالحجم"); }
            }
            File.Move(part, file, true); Add(e); _lastDl = DateTime.UtcNow; return (file, null, ver);
        }
        finally { try { File.Delete(part); } catch { } }
    }
    void Add(Entry e)
    {
        lock (_lk)
        {
            var k = Key(e.B, e.P); if (_by.TryGetValue(k, out var o)) { if (o.V != e.V || o.N != e.N) { Retire(o, DateTime.UtcNow); o.V = e.V; o.N = e.N; } o.Gone = null; } else { _by[k] = e; _ix.F.Add(e); }
            _have.Add(k);
        }
    }

    // ── للبوابة (بعد فحص الصلاحية) ──
    public enum Found { File, Missing, Gone, None }
    /// <summary>الملف من الجهاز. Missing = في القايمة ولسه ما نزلش · None = مش في القايمة.</summary>
    public (Found st, string path) Find(string b, string p)
    {
        lock (_lk)
        {
            if (!_by.TryGetValue(Key(b, p), out var e)) return (Found.None, ""); if (e.Gone != null) return (Found.Gone, "");
            var f = PathOf(e); if (Ok(f, e.N)) return (Found.File, f); _have.Remove(Key(b, p)); return (Found.Missing, "");
        }
    }
    /// <summary>متصل والملف مش على الجهاز ⇒ يتنزّل دلوقتي ويتحفظ (نفس مسار الخلفية). null = تعذّر.</summary>
    public async Task<string?> FetchNowAsync(string b, string p, CancellationToken ct)
    {
        if (!Allowed(b) || !Ready(out _) || _why == "switch-off") return null; Entry? e; lock (_lk) _by.TryGetValue(Key(b, p), out e); if (!Space(e?.N ?? 0)) return null;
        try { var f = await GetAsync(b, p, e, await Clients().auth.TokenAsync(ct), _cts.Token).WaitAsync(ct); if (f != null) Save(); return f; }
        catch (Exception x) when (x is AbsentException or RejectedException or InvalidOperationException or HttpRequestException or CloudApiException or IOException or UnauthorizedAccessException || x is OperationCanceledException && !ct.IsCancellationRequested) { _log("المرفقات: فتح مباشر تعذّر — " + x.GetType().Name); return null; }
    }
    static string Short(string s) { s = Regex.Replace(s ?? "", @"https?://\S+|[\r\n]+", " "); return s.Length > 140 ? s[..140] : s; }
    public void Dispose() { _cts.Cancel(); try { _api?.Dispose(); } catch { } try { _http?.Dispose(); } catch { } }

    // ── النوع الآمن من أول بايتات الملف (= sniff في msgf) — غير كده octet-stream ──
    public static string Sniff(string file)
    {
        var b = new byte[16]; int n; try { using var f = File.OpenRead(file); n = f.ReadAtLeast(b, 16, false); } catch (IOException) { return ""; }
        string S(int i, int k) => Encoding.Latin1.GetString(b, i, k); if (n < 5) return "";
        if (b[0] == 0xFF && b[1] == 0xD8 && b[2] == 0xFF) return "image/jpeg"; if (b[0] == 0x89 && S(1, 3) == "PNG") return "image/png"; if (S(0, 4) == "GIF8") return "image/gif"; if (S(0, 5) == "%PDF-") return "application/pdf";
        if (S(0, 4) == "RIFF" && S(8, 4) == "WEBP") return "image/webp"; if (S(0, 2) == "BM" && b[6] == 0 && b[7] == 0) return "image/bmp"; if (S(4, 4) == "ftyp" && S(8, 4) is "avif" or "avis") return "image/avif"; return "";
    }
}

/// <summary>مين يفتح إيه محلياً — نفس قرار السحابة بالظبط، من القاعدة المحلية وبرمز المستخدم. null = ما قدرناش نتأكد (بيتعامل كرفض).</summary>
public static class FileAccessCheck
{
    /// <summary>شرط storage.objects للمستخدم العادي (نص الكتالوج الحي) على صف (bucket_id, name) بدور authenticated ومعاملة قراءة بس. أي خطأ/عمود غير معروف/شرط فاضي ⇒ رفض.</summary>
    public static async Task<bool?> PolicyAsync(string conn, string pol, string claims, string b, string p, CancellationToken ct)
    {
        if (pol.Length == 0 || pol.Contains(';')) return false;
        try
        {
            await using var c = new NpgsqlConnection(conn); await c.OpenAsync(ct); await using var tx = await c.BeginTransactionAsync(ct);
            await using (var s = new NpgsqlCommand("select set_config('transaction_read_only', 'on', true), set_config('statement_timeout', '4s', true), set_config('search_path', 'public, extensions', true), set_config('request.jwt.claims', $1, true)", c, tx)) { s.Parameters.AddWithValue(claims); await s.ExecuteNonQueryAsync(ct); }
            await using (var s = new NpgsqlCommand("set local role authenticated", c, tx)) await s.ExecuteNonQueryAsync(ct);
            await using var q = new NpgsqlCommand("select coalesce((" + pol + "), false) from (select $1::text bucket_id, $2::text name) objects", c, tx); q.Parameters.AddWithValue(b); q.Parameters.AddWithValue(p);
            return await q.ExecuteScalarAsync(ct) is true;
        }
        catch (PostgresException) { return false; }
        catch (Exception e) when (e is NpgsqlException or TimeoutException or IOException or System.Net.Sockets.SocketException) { return null; }
    }
}

/// <summary>المرفقات مع النسخة اليومية: attachments\ جنب ملفات smp_*.dump — الجديد بس (أسماء الملفات ثابتة المحتوى)، والمحذوف بيفضل مدة الاحتفاظ.</summary>
public static class FilesBackup
{
    public const string Dir = "attachments"; const string Gone = "gone.json";
    static string Rel(string root, string f) => Path.GetRelativePath(root, f).Replace('\\', '/');
    static void CopyAtomic(string from, string to) { Directory.CreateDirectory(Path.GetDirectoryName(to)!); var t = to + ".part"; File.Copy(from, t, true); File.Move(t, to, true); }
    /// <summary>نسخ الناقص بس. بيرمي IOException لو فولدر النسخ مش متاح (المستدعي بيكتبها جنب نتيجة القاعدة).</summary>
    public static (int copied, long bytes, int pruned) Copy(MirrorConfig cfg)
    {
        var src = FileMirror.RootOf(cfg); var ix = FileMirror.ReadIndex(src); if (ix == null || ix.H.Length == 0) return (0, 0, 0);
        var dst = Path.Combine(cfg.BackupDirR, Dir); Directory.CreateDirectory(dst); int n = 0, cut = 0; long b = 0; var want = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var e in ix.F)
        {
            var rel = FileMirror.NameOf(e.B, e.P, e.V); var f = new FileInfo(Path.Combine(src, rel)); want.Add(rel.Replace('\\', '/')); if (!f.Exists || f.Length != e.N) continue;
            var to = new FileInfo(Path.Combine(dst, rel)); if (to.Exists && to.Length == f.Length) continue; CopyAtomic(f.FullName, to.FullName); n++; b += f.Length;
        }
        CopyAtomic(Path.Combine(src, "index.json"), Path.Combine(dst, "index.json"));
        // اللي ما بقاش في الفهرس: بيتسجّل أول يوم اختفى فيه، وبيتمسح بعد مدة الاحتفاظ
        var gp = Path.Combine(dst, Gone); Dictionary<string, DateTime> old; try { old = File.Exists(gp) ? JsonSerializer.Deserialize<Dictionary<string, DateTime>>(File.ReadAllText(gp)) ?? new() : new(); } catch (JsonException) { old = new(); }
        var now = new Dictionary<string, DateTime>(); var keep = TimeSpan.FromDays(Math.Max(30, cfg.RetentionDays));
        foreach (var f in Directory.EnumerateFiles(dst, "*.bin", SearchOption.AllDirectories).ToList())
        { var r = Rel(dst, f); if (want.Contains(r)) continue; var at = old.TryGetValue(r, out var d) ? d : DateTime.UtcNow; if (DateTime.UtcNow - at > keep) { try { File.Delete(f); cut++; continue; } catch { } } now[r] = at; }
        if (now.Count > 0) File.WriteAllText(gp, JsonSerializer.Serialize(now)); else if (File.Exists(gp)) File.Delete(gp);
        return (n, b, cut);
    }
    /// <summary>بعد استرجاع نسخة: الملفات الناقصة من الجهاز بترجع من فولدر النسخ (الموجود ما بيتلمسش)، والفهرس بس لو ضاع.</summary>
    public static int Restore(MirrorConfig cfg)
    {
        var src = Path.Combine(cfg.BackupDirR, Dir); var ix = FileMirror.ReadIndex(src); if (ix == null) return 0; var dst = FileMirror.RootOf(cfg); int n = 0; var cur = FileMirror.ReadIndex(dst);
        foreach (var e in ix.F.Concat(cur?.F ?? new())) { var rel = FileMirror.NameOf(e.B, e.P, e.V); var f = new FileInfo(Path.Combine(src, rel)); var to = Path.Combine(dst, rel); if (!f.Exists || f.Length != e.N || File.Exists(to) && new FileInfo(to).Length == e.N) continue; CopyAtomic(f.FullName, to); n++; }
        if (cur == null) CopyAtomic(Path.Combine(src, "index.json"), Path.Combine(dst, "index.json")); return n;
    }
}
