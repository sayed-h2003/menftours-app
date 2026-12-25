// Smart Manager Local Mirror — وضع الطوارئ (0.3.6): الخدمات الخارجية من الجهاز مباشرة **بس** لما النت شغال والسحابة مش بترد (NetState.CloudDown) والمدير فاتح الوضع.
//   · الخدمات: تليجرام (إرسال/اختبار) · Gemini (قراءة الجوازات extractPassportData + سؤال المحاسب الذكي من غير أدوات القاعدة) · بوابة العمرة eu (تجربة الدخول وقراءة اسم الشركة بس — المزامنة بتكتب في السحابة ⇒ ✘).
//   · برّه عمداً: البنك، موصلات الشيتات، الفاتورة الإلكترونية/الضرائب، مسار (مفاتيح واسعة أو حركة مالية).
//   · الأسرار (توكن البوت + chat id، مفتاح Gemini، حساب eu) في emergency.dat جنب secrets.dat: DPAPI على ويندوز (Mirror.App بيمرّر Dpapi)، ما بتتسجّلش ولا بتتزامن ولا بتظهر في /_mirror/status — آخر 4 حروف بس للمدير.
//   · كل نداء مباشر بيتسجّل في data/emergency/log.jsonl (الوقت، الخدمة، الفعل، نجح/فشل، المدة — من غير أسرار ولا محتوى) وبيترفع للسحابة أول ما ترجع عن طريق emergency_log_push (ملف 852) بهوية مستخدم المزامنة (دور mirror).
//   · البوابة الحارسة: Gateway.cs بينادي TryHandleAsync بس لو Gate(net, enabled) — أي حالة تانية ⇒ 503 زي الأول. اختبارات: EmergencyTests.cs + mirror/tests/emergency.cjs.
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Http;

namespace Mirror;

/// <summary>أسرار وضع الطوارئ — ملف لوحده (emergency.dat) بنفس حماية secrets.dat. Enabled الافتراضي false.</summary>
public sealed class EmergencySecrets
{
    public bool Enabled { get; set; }
    public string TgToken { get; set; } = "";      // توكن بوت تليجرام (واحد) — الإرسال والاختبار
    public string TgChat { get; set; } = "";       // chat id للتنبيهات (رقم، ممكن بسالب للجروبات)
    public string GeminiKey { get; set; } = "";
    public string GeminiKey2 { get; set; } = "";   // احتياطي (حصة إضافية)
    public string EuUser { get; set; } = "";       // حساب بوابة العمرة (اختياري)
    public string EuPass { get; set; } = "";
    static readonly byte[] Ent = Encoding.UTF8.GetBytes("SmartManagerMirror.emergency.v1");
    public static string Last4(string s) => s.Length == 0 ? "" : s[^Math.Min(4, s.Length)..];
    [System.Text.Json.Serialization.JsonIgnore] public string[] GeminiKeys => new[] { GeminiKey, GeminiKey2 }.Where(k => k.Length > 0).Distinct().ToArray();
    [System.Text.Json.Serialization.JsonIgnore] public bool TgReady => TgToken.Length > 0 && Regex.IsMatch(TgChat, @"^-?\d{3,20}$");
    [System.Text.Json.Serialization.JsonIgnore] public bool EuReady => EuUser.Length > 0 && EuPass.Length > 0;

    public static EmergencySecrets LoadOrCreate(string path, ISecretProtector p, Action<string>? log = null)
    {
        if (!File.Exists(path)) return new EmergencySecrets();
        try { return JsonSerializer.Deserialize<EmergencySecrets>(Encoding.UTF8.GetString(p.Unprotect(File.ReadAllBytes(path), Ent))) ?? new EmergencySecrets(); }
        catch (Exception e) { log?.Invoke("⚠ emergency.dat مش بيتقرا (" + e.GetType().Name + ") — وضع الطوارئ هيبدأ من غير أسرار"); return new EmergencySecrets(); }
    }
    public void Save(string path, ISecretProtector p)
    {
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        var bytes = p.Protect(Encoding.UTF8.GetBytes(JsonSerializer.Serialize(this)), Ent);
        var tmp = path + ".tmp"; File.WriteAllBytes(tmp, bytes);
        if (!OperatingSystem.IsWindows()) { try { File.SetUnixFileMode(tmp, UnixFileMode.UserRead | UnixFileMode.UserWrite); } catch { } }
        File.Move(tmp, path, true);
    }
    /// <summary>اللي المدير بيشوفه: محفوظ؟ + آخر 4 بس. ولا سر كامل أبداً.</summary>
    public object Masked() => new
    {
        enabled = Enabled,
        tgToken = TgToken.Length > 0 ? "••••" + Last4(TgToken) : "", tgChat = TgChat.Length > 0 ? "••••" + Last4(TgChat) : "",
        geminiKey = GeminiKey.Length > 0 ? "••••" + Last4(GeminiKey) : "", geminiKey2 = GeminiKey2.Length > 0 ? "••••" + Last4(GeminiKey2) : "",
        euUser = EuUser.Length > 0 ? "••••" + Last4(EuUser) : "", euPass = EuPass.Length > 0 ? "محفوظة" : "",
        tgReady = TgReady, geminiReady = GeminiKeys.Length > 0, euReady = EuReady
    };
    /// <summary>تطبيق حفظ من الشاشة: القيم الفاضية ما بتمسحش (write-only) — المسح بقايمة clear.</summary>
    public bool Apply(JsonElement b)
    {
        if (b.ValueKind != JsonValueKind.Object) return false; var changed = false;
        string S(string k) => b.TryGetProperty(k, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString()!.Trim() : "";
        void Set(string k, Action<string> set, string cur) { var v = S(k); if (v.Length > 0 && v != cur && !v.StartsWith("••••", StringComparison.Ordinal)) { set(v); changed = true; } }
        if (b.TryGetProperty("enabled", out var en) && en.ValueKind is JsonValueKind.True or JsonValueKind.False && en.GetBoolean() != Enabled) { Enabled = en.GetBoolean(); changed = true; }
        Set("tgToken", v => TgToken = v, TgToken); Set("tgChat", v => TgChat = v, TgChat); Set("geminiKey", v => GeminiKey = v, GeminiKey); Set("geminiKey2", v => GeminiKey2 = v, GeminiKey2); Set("euUser", v => EuUser = v, EuUser); Set("euPass", v => EuPass = v, EuPass);
        if (b.TryGetProperty("clear", out var cl) && cl.ValueKind == JsonValueKind.Array)
            foreach (var x in cl.EnumerateArray().Select(x => x.GetString()))
            { changed = true; switch (x) { case "tg": TgToken = TgChat = ""; break; case "gemini": GeminiKey = GeminiKey2 = ""; break; case "eu": EuUser = EuPass = ""; break; default: changed = false; break; } }
        return changed;
    }
}

/// <summary>سطر في سجل الطوارئ المحلي — من غير أسرار ولا محتوى الطلب/الرد.</summary>
public sealed class EmergencyEntry
{
    public string Id { get; set; } = Guid.NewGuid().ToString("N");
    public string At { get; set; } = DateTimeOffset.UtcNow.ToString("o");
    public string Usr { get; set; } = "";
    public string Service { get; set; } = "";   // tg · gemini · eu
    public string Action { get; set; } = "";    // send · test · passport · chat · login
    public bool Ok { get; set; }
    public string Err { get; set; } = "";       // سبب قصير (كود HTTP / نوع الخطأ) — بيتنضّف من أي توكن
    public int Ms { get; set; }
    public bool Up { get; set; }                // اترفع للسحابة
}

/// <summary>السجل على القرص (jsonl): يضاف فقط، والرفع بيعلّم Up. أقصى 5000 سطر (القديم المرفوع بيتشال).</summary>
public sealed class EmergencyJournal
{
    readonly string _path; readonly object _lk = new(); List<EmergencyEntry>? _all;
    public EmergencyJournal(string path) { _path = path; }
    public string FilePath => _path;
    static readonly Regex Secretish = new(@"bot\d{6,}:[\w-]{20,}|key=[\w-]{10,}|AIza[\w-]{20,}|eyJ[\w.-]{20,}|[\w.+-]+@[\w-]+\.[\w.]+", RegexOptions.Compiled);
    public static string Clean(string s) { var c = Secretish.Replace(s.Replace('\n', ' '), "…"); return c.Length > 160 ? c[..160] : c; }
    List<EmergencyEntry> Load()
    {
        if (_all != null) return _all; var l = new List<EmergencyEntry>();
        if (File.Exists(_path)) foreach (var line in File.ReadAllLines(_path)) { if (line.Length == 0) continue; try { if (JsonSerializer.Deserialize<EmergencyEntry>(line) is { } e) l.Add(e); } catch (JsonException) { } }
        return _all = l;
    }
    public EmergencyEntry Add(string usr, string service, string action, bool ok, string err, int ms)
    {
        var e = new EmergencyEntry { Usr = usr, Service = service, Action = action, Ok = ok, Err = Clean(err), Ms = ms };
        lock (_lk) { var l = Load(); l.Add(e); Directory.CreateDirectory(Path.GetDirectoryName(_path)!); File.AppendAllText(_path, JsonSerializer.Serialize(e) + "\n"); if (l.Count > 5000) Rewrite(l.Where((x, i) => !x.Up || i >= l.Count - 5000).ToList()); }
        return e;
    }
    void Rewrite(List<EmergencyEntry> l) { var tmp = _path + ".tmp"; File.WriteAllLines(tmp, l.Select(x => JsonSerializer.Serialize(x))); File.Move(tmp, _path, true); _all = l; }
    public List<EmergencyEntry> Pending() { lock (_lk) return Load().Where(x => !x.Up).ToList(); }
    public List<EmergencyEntry> Last(int n) { lock (_lk) { var l = Load(); return l.Skip(Math.Max(0, l.Count - n)).Reverse().ToList(); } }
    public int Count { get { lock (_lk) return Load().Count; } }
    public void MarkUp(IEnumerable<string> ids) { var s = ids.ToHashSet(StringComparer.Ordinal); lock (_lk) { var l = Load(); foreach (var e in l) if (s.Contains(e.Id)) e.Up = true; Rewrite(l); } }
}

public sealed class Emergency
{
    readonly MirrorConfig _cfg; readonly EmergencySecrets _sec; readonly Action _save; readonly Action<string> _log; readonly EmergencyJournal _jr; readonly HttpClient _http;
    /// <summary>عناوين الخدمات — بتتبدّل في الاختبار بس (SMM_EM_TG / SMM_EM_GEMINI / SMM_EM_EU) بخوادم وهمية على 127.0.0.1.</summary>
    public string TgBase { get; init; } = Environment.GetEnvironmentVariable("SMM_EM_TG") is { Length: > 0 } t ? t.TrimEnd('/') : "https://api.telegram.org";
    public string GeminiBase { get; init; } = Environment.GetEnvironmentVariable("SMM_EM_GEMINI") is { Length: > 0 } g ? g.TrimEnd('/') : "https://generativelanguage.googleapis.com";
    public string EuBase { get; init; } = Environment.GetEnvironmentVariable("SMM_EM_EU") is { Length: > 0 } e ? e.TrimEnd('/') : "https://tourism.egyptumrah.com";
    public Emergency(MirrorConfig cfg, EmergencySecrets sec, Action save, Action<string> log, string? journalPath = null, HttpMessageHandler? handler = null)
    {
        _cfg = cfg; _sec = sec; _save = save; _log = log; _jr = new EmergencyJournal(journalPath ?? Path.Combine(cfg.BaseDir, "data", "emergency", "log.jsonl"));
        _http = handler == null ? new HttpClient(new SocketsHttpHandler { AllowAutoRedirect = false, AutomaticDecompression = System.Net.DecompressionMethods.All }) : new HttpClient(handler); _http.Timeout = TimeSpan.FromSeconds(60);
    }
    public static Emergency Create(MirrorConfig cfg, ISecretProtector p, Action<string> log)
    {
        var path = Path.Combine(cfg.BaseDir, "emergency.dat"); var s = EmergencySecrets.LoadOrCreate(path, p, log);
        return new Emergency(cfg, s, () => s.Save(path, p), log);
    }
    public EmergencySecrets Secrets => _sec;
    public EmergencyJournal Journal => _jr;
    public bool Enabled => _sec.Enabled;
    /// <summary>البوابة الحارسة الوحيدة: النت شغال والسحابة مش بترد **و** المدير فاتح الوضع. ok ⇒ لأ (السحابة هي اللي بتخدم) · no_internet ⇒ لأ (مفيش طريق أصلاً) · unset ⇒ لأ.</summary>
    public static bool Gate(NetState net, bool enabled) => net == NetState.CloudDown && enabled;
    public bool Active(GatewayState st) => Gate(st.Net, _sec.Enabled);
    /// <summary>للبطاقة و/_mirror/status — من غير أسرار.</summary>
    public object Status(GatewayState st) => new { on = _sec.Enabled, active = Active(st), pending = _jr.Pending().Count, tg = _sec.TgReady, gemini = _sec.GeminiKeys.Length > 0, eu = _sec.EuReady };
    public const string Banner = "وضع الطوارئ: الخدمات تعمل من هذا الجهاز مباشرة";
    /// <summary>رسالة 503 حسب الحالة (فصحى): «يلزم الاتصال بالإنترنت» ≠ «الخدمة متوقفة لأن السحابة لا تستجيب».</summary>
    public static string NetMsg(NetState net, bool enabled) => net switch
    {
        NetState.CloudDown => enabled ? "الخدمة متوقفة لأن السحابة لا تستجيب، وهذه الخدمة ليست ضمن وضع الطوارئ. ستعود تلقائياً عند عودة السحابة." : "الخدمة متوقفة لأن السحابة لا تستجيب. ستعود تلقائياً عند عودة السحابة (يمكن للمدير تفعيل وضع الطوارئ لتليجرام وقراءة الجوازات).",
        NetState.NoInternet => "يلزم الاتصال بالإنترنت لتنفيذ هذه الخدمة. نفّذها عند عودة الاتصال.",
        _ => "هذه الخدمة تعمل من السحابة فقط، ولم يُضبط عنوان السحابة على هذا الجهاز.",
    };

    static bool Admin(JsonElement cl) => cl.ValueKind == JsonValueKind.Object && cl.TryGetProperty("perms", out var p) && p.ValueKind == JsonValueKind.Array && p.EnumerateArray().Any(x => x.ToString() is "admin" or "all");
    static bool Has(JsonElement cl, string perm) => Admin(cl) || (cl.ValueKind == JsonValueKind.Object && cl.TryGetProperty("perms", out var p) && p.ValueKind == JsonValueKind.Array && p.EnumerateArray().Any(x => x.ToString() == perm));
    static string Usr(JsonElement cl) => cl.ValueKind == JsonValueKind.Object && cl.TryGetProperty("app_user", out var u) && u.ValueKind == JsonValueKind.String ? u.GetString()! : "";
    static async Task Json(HttpResponse res, int status, object o) { res.StatusCode = status; res.ContentType = "application/json; charset=utf-8"; res.Headers["Cache-Control"] = "no-store"; await res.WriteAsync(JsonSerializer.Serialize(o)); }
    static async Task<JsonElement> Body(HttpRequest req) { try { using var d = await JsonDocument.ParseAsync(req.Body); return d.RootElement.Clone(); } catch (JsonException) { return default; } }
    static string Str(JsonElement e, string k) => e.ValueKind == JsonValueKind.Object && e.TryGetProperty(k, out var v) ? (v.ValueKind == JsonValueKind.String ? v.GetString()! : v.ValueKind is JsonValueKind.Number ? v.ToString() : "") : "";
    static JsonElement Arg(JsonElement e, int i) => e.ValueKind == JsonValueKind.Object && e.TryGetProperty("args", out var a) && a.ValueKind == JsonValueKind.Array && a.GetArrayLength() > i ? a[i] : default;
    static string ArgS(JsonElement e, int i) => Arg(e, i) is { ValueKind: JsonValueKind.String } v ? v.GetString()! : "";

    // ── مسارات الواجهة (/functions/v1/…) — البوابة بتنادي دي بس بعد Gate ──
    /// <summary>true = الرد خلص هنا. false = الخدمة دي مش من الطوارئ ⇒ البوابة بترد 503 زي الأول. claims = رمز المستخدم المتحقق منه.</summary>
    public async Task<bool> TryHandleAsync(HttpContext ctx, string path, JsonElement claims)
    {
        if (ctx.Request.Method != "POST") return false; var usr = Usr(claims); if (usr.Length == 0) return false;
        var b = await Body(ctx.Request);
        if (path == "/functions/v1/tg")
        {
            if (Str(b, "emergency") != "send") return false;   // tgFix وغيره = إعدادات الويب هوك على السحابة
            if (!Admin(claims)) { await Json(ctx.Response, 403, new { ok = false, error = "للمدير فقط" }); return true; }
            var r = await TgSendAsync(usr, "send", Str(b, "text"), Str(b, "chat")); await Json(ctx.Response, 200, new { ok = r.ok, error = r.ok ? null : r.err, emergency = true }); return true;
        }
        if (path == "/functions/v1/eu")
        {
            var act = Str(b, "action");
            if (act == "test") { if (!Admin(claims)) { await Json(ctx.Response, 403, new { error = "للمدير فقط" }); return true; } var r = await EuLoginAsync(usr); await Json(ctx.Response, 200, r.ok ? new { ok = true, emergency = true, info = new { company = r.company }, login = new { ok = true } } : (object)new { ok = false, emergency = true, err = r.err }); return true; }
            if (act is "sync" or "file" or "lookup" or "draft_create" or "draft_checks" or "draft_delete") { await Json(ctx.Response, 200, new { ok = false, emergency = true, error = act == "sync" ? "مزامنة البوابة تُسجَّل في قاعدة السحابة، وهي غير متاحة في وضع الطوارئ. تجربة الدخول فقط متاحة من هذا الجهاز." : "هذه العملية تحتاج إلى السحابة ولا تعمل في وضع الطوارئ." }); return true; }
            return false;
        }
        if (path != "/functions/v1/gas") return false;
        var fn = Str(b, "fn"); object? d = null; string err = "";
        switch (fn)
        {
            case "extractPassportData":
                if (!Has(claims, "pass")) { err = "لا تملك صلاحية قراءة الجوازات"; break; }
                d = await PassportAsync(usr, ArgS(b, 0), ArgS(b, 1)); break;
            case "aiChatSend": if (!Has(claims, "ai.use")) { err = "لا تملك صلاحية «المحاسب الذكي»"; break; } d = await ChatSendAsync(usr, ArgS(b, 0), ArgS(b, 1)); break;
            case "aiChatStep": case "aiChatOpen": d = ChatReply(usr, ArgS(b, 0)); break;
            case "aiChatList": d = new { success = true, chats = Chats(usr), enabled = true, hasKeys = _sec.GeminiKeys.Length > 0, isAdmin = Admin(claims), emergency = true }; break;
            case "aiChatDelete": lock (_chats) _chats.Remove(usr + "|" + ArgS(b, 0)); d = new { success = true }; break;
            case "aiGetSettings": d = new { success = true, enabled = true, hasKeys = _sec.GeminiKeys.Length > 0, isAdmin = Admin(claims), emergency = true }; break;
            case "testTgNoticeBot": case "testTgAlertGroups": case "testTelegramNow":
                if (!Admin(claims)) { err = "للمدير فقط"; break; }
                var t = await TgTestAsync(usr); d = new { success = true, checks = t, emergency = true }; break;
            default: return false;
        }
        if (d == null) { await Json(ctx.Response, 200, new { ok = false, error = err.Length > 0 ? err : "تعذّر التنفيذ", emergency = true }); return true; }
        await Json(ctx.Response, 200, new { ok = true, d, emergency = true }); return true;
    }

    // ── /_mirror/emergency/* (المدير) + السكربت ──
    public async Task ApiAsync(HttpContext ctx, string path, bool user, JsonElement claims, GatewayState st)
    {
        var res = ctx.Response; res.Headers["Cache-Control"] = "no-store";
        if (path == "/_mirror/emergency.js") { res.ContentType = "application/javascript; charset=utf-8"; await using var s = typeof(Emergency).Assembly.GetManifestResourceStream("emergency.js")!; await s.CopyToAsync(res.Body); return; }
        if (!user) { await Json(res, 401, new { ok = false, msg = "سجّل الدخول أولاً." }); return; }
        var admin = Admin(claims);
        if (path == "/_mirror/emergency/info" && ctx.Request.Method == "GET")
        {
            var pend = _jr.Pending().Count;
            if (!admin) { await Json(res, 200, new { ok = true, admin = false, on = _sec.Enabled, active = Active(st), net = OnlineMonitor.Key(st.Net), banner = Banner }); return; }
            await Json(res, 200, new { ok = true, admin = true, on = _sec.Enabled, active = Active(st), net = OnlineMonitor.Key(st.Net), banner = Banner, sec = _sec.Masked(), pending = pend, total = _jr.Count, log = _jr.Last(50).Select(e => new { e.At, e.Usr, e.Service, e.Action, e.Ok, e.Err, e.Ms, e.Up }) }); return;
        }
        if (!admin) { await Json(res, 403, new { ok = false, msg = "وضع الطوارئ للمدير فقط." }); return; }
        if (path == "/_mirror/emergency/save" && ctx.Request.Method == "POST")
        {
            var b = await Body(ctx.Request); var was = _sec.Enabled; var ch = _sec.Apply(b);
            if (ch) { try { _save(); } catch (Exception e) { _log("حفظ أسرار الطوارئ: " + e.GetType().Name); await Json(res, 500, new { ok = false, msg = "تعذّر حفظ الأسرار على الجهاز." }); return; } }
            if (was != _sec.Enabled) _log("وضع الطوارئ " + (_sec.Enabled ? "اتفتح" : "اتقفل") + " (" + Usr(claims) + ")");
            await Json(res, 200, new { ok = true, sec = _sec.Masked() }); return;
        }
        if (path == "/_mirror/emergency/test" && ctx.Request.Method == "POST")
        {   // اختبار صريح من المدير (بيتسجّل في السجل زي أي نداء): tg = getMe + رسالة · gemini = نداء صغير · eu = تجربة الدخول
            var b = await Body(ctx.Request); var usr = Usr(claims);
            switch (Str(b, "what"))
            {
                case "tg": await Json(res, 200, new { ok = true, checks = await TgTestAsync(usr) }); return;
                case "gemini": var g = await GeminiAsync(usr, "test", new JsonObject { ["contents"] = new JsonArray(new JsonObject { ["parts"] = new JsonArray(new JsonObject { ["text"] = "Reply with the single word OK." }) }) }, PassportModels); await Json(res, 200, new { ok = g.ok, msg = g.ok ? "مفتاح Gemini يعمل ✓ (" + g.model + ")" : g.err }); return;
                case "eu": var e = await EuLoginAsync(usr); await Json(res, 200, new { ok = e.ok, msg = e.ok ? "تم الدخول إلى البوابة ✓" + (e.company.Length > 0 ? " — " + e.company : "") : e.err }); return;
            }
            await Json(res, 400, new { ok = false }); return;
        }
        await Json(res, 404, new { ok = false });
    }

    // ── تليجرام ──
    async Task<(bool ok, string err)> TgSendAsync(string usr, string action, string text, string chat = "")
    {
        var t0 = Environment.TickCount64; string err = "";
        try
        {
            if (!_sec.TgReady) { err = "توكن بوت تليجرام أو معرّف المحادثة غير مضبوطين في وضع الطوارئ."; return (false, err); }
            text = text.Trim(); if (text.Length == 0) return (false, err = "النص فارغ."); if (text.Length > 4000) text = text[..4000];
            var to = Regex.IsMatch(chat, @"^-?\d{3,20}$") ? chat : _sec.TgChat;
            using var r = await _http.PostAsync(TgBase + "/bot" + _sec.TgToken + "/sendMessage", new StringContent(JsonSerializer.Serialize(new { chat_id = to, text }), Encoding.UTF8, "application/json"));
            if (r.IsSuccessStatusCode) return (true, "");
            var body = await r.Content.ReadAsStringAsync(); string desc = ""; try { using var j = JsonDocument.Parse(body); desc = j.RootElement.TryGetProperty("description", out var dd) ? dd.GetString() ?? "" : ""; } catch (JsonException) { }
            return (false, err = "تليجرام رفض الإرسال (" + (int)r.StatusCode + (desc.Length > 0 ? " " + desc : "") + ")");
        }
        catch (Exception e) when (e is HttpRequestException or TaskCanceledException) { return (false, err = "تعذّر الوصول إلى تليجرام (" + e.GetType().Name + ")"); }
        finally { _jr.Add(usr, "tg", action, err.Length == 0, err, (int)(Environment.TickCount64 - t0)); }
    }
    async Task<List<object>> TgTestAsync(string usr)
    {
        var checks = new List<object>(); var t0 = Environment.TickCount64; string err = "";
        if (_sec.TgToken.Length == 0) { checks.Add(new { ok = false, label = "توكن البوت", detail = "غير مضبوط في وضع الطوارئ" }); return checks; }
        try
        {
            using var r = await _http.GetAsync(TgBase + "/bot" + _sec.TgToken + "/getMe"); var body = await r.Content.ReadAsStringAsync(); string me = "";
            try { using var j = JsonDocument.Parse(body); if (j.RootElement.TryGetProperty("ok", out var ok) && ok.ValueKind == JsonValueKind.True) me = "@" + j.RootElement.GetProperty("result").GetProperty("username").GetString(); else err = j.RootElement.TryGetProperty("description", out var d) ? d.GetString() ?? "" : "HTTP " + (int)r.StatusCode; } catch (Exception e) when (e is JsonException or KeyNotFoundException or InvalidOperationException) { err = "رد غير مفهوم"; }
            checks.Add(me.Length > 0 ? new { ok = true, label = "الاتصال بالبوت", detail = me + " متصل ويعمل (من هذا الجهاز)" } : new { ok = false, label = "الاتصال بالبوت", detail = "تليجرام رفض التوكن: " + err });
        }
        catch (Exception e) when (e is HttpRequestException or TaskCanceledException) { err = e.GetType().Name; checks.Add(new { ok = false, label = "الاتصال بالبوت", detail = "تعذّر الوصول إلى تليجرام" }); }
        _jr.Add(usr, "tg", "test", err.Length == 0, err, (int)(Environment.TickCount64 - t0));
        var s = await TgSendAsync(usr, "test", "🟠 اختبار وضع الطوارئ — هذه الرسالة أُرسلت من جهاز النسخة المحلية مباشرة (" + DateTime.Now.ToString("yyyy-MM-dd HH:mm") + ")");
        checks.Add(s.ok ? new { ok = true, label = "رسالة اختبار", detail = "وصلت ✓" } : new { ok = false, label = "رسالة اختبار", detail = s.err });
        checks.Add(new { ok = false, label = "الويب هوك والطوابير", detail = "استقبال أوامر البوت والتنبيهات المجدولة تبقى على السحابة — لا تعمل من هذا الجهاز" });
        return checks;
    }

    // ── Gemini ──
    static readonly string[] PassportModels = { "gemini-2.5-flash", "gemini-2.0-flash", "gemini-1.5-flash", "gemini-1.5-flash-8b", "gemini-1.5-pro" }, ChatModels = { "gemini-2.5-flash", "gemini-2.5-pro", "gemini-flash-latest", "gemini-2.5-flash-lite" };
    /// <summary>نفس سلسلة Code.gs: مفتاح ⇒ موديل ⇒ 429/5xx ⇒ اللي بعده · خطأ تاني ⇒ وقف. بيرجع نص أول مرشّح.</summary>
    async Task<(bool ok, string text, string err, string model, int wait)> GeminiAsync(string usr, string action, JsonObject payload, string[] models)
    {
        var t0 = Environment.TickCount64; string last = ""; int wait = 0; var keys = _sec.GeminiKeys;
        try
        {
            if (keys.Length == 0) return (false, "", last = "مفتاح Gemini غير مضبوط في وضع الطوارئ — يضيفه المدير من «⚙ الطوارئ».", "", 0);
            var body = payload.ToJsonString();
            foreach (var k in keys)
                foreach (var m in models)
                {
                    int code; string txt;
                    try { using var r = await _http.PostAsync(GeminiBase + "/v1beta/models/" + m + ":generateContent?key=" + Uri.EscapeDataString(k), new StringContent(body, Encoding.UTF8, "application/json")); code = (int)r.StatusCode; txt = await r.Content.ReadAsStringAsync(); }
                    catch (Exception e) when (e is HttpRequestException or TaskCanceledException) { last = "تعذّر الوصول إلى Gemini (" + e.GetType().Name + ")"; return (false, "", last, "", 0); }
                    try
                    {
                        using var j = JsonDocument.Parse(txt);
                        if (code == 200 && j.RootElement.TryGetProperty("candidates", out var c) && c.ValueKind == JsonValueKind.Array && c.GetArrayLength() > 0 && c[0].TryGetProperty("content", out var ct) && ct.TryGetProperty("parts", out var parts) && parts.ValueKind == JsonValueKind.Array)
                        { var text = string.Concat(parts.EnumerateArray().Where(p => p.TryGetProperty("text", out _) && !(p.TryGetProperty("thought", out var th) && th.ValueKind == JsonValueKind.True)).Select(p => p.GetProperty("text").GetString())); last = ""; return (true, text, "", j.RootElement.TryGetProperty("modelVersion", out var mv) ? mv.GetString() ?? m : m, 0); }
                        last = j.RootElement.TryGetProperty("error", out var er) && er.TryGetProperty("message", out var msg) ? msg.GetString() ?? "" : "HTTP " + code;
                    }
                    catch (JsonException) { last = "HTTP " + code; }
                    var rm = Regex.Match(last, @"retry in ([0-9.]+)s", RegexOptions.IgnoreCase); if (rm.Success && double.TryParse(rm.Groups[1].Value, System.Globalization.CultureInfo.InvariantCulture, out var w)) { var wi = (int)Math.Ceiling(w); if (wait == 0 || wi < wait) wait = wi; }
                    if (code is not (429 or 500 or 503)) goto done;   // خطأ مش مؤقت ⇒ وقف كلي
                }
            done: return (false, "", last.Length > 0 ? last : "رد غير صالح", "", wait);
        }
        finally { _jr.Add(usr, "gemini", action, last.Length == 0, last, (int)(Environment.TickCount64 - t0)); }
    }
    const string PassportPrompt = "This image contains ONE OR MORE identity documents: PASSPORTS (Egyptian or other) and/or SAUDI E-VISAS. Extract EVERY person found and respond with pure JSON only (no markdown):\n{\"persons\":[{\"docType\": \"<passport or visa>\", \"name\": \"<full name — the ARABIC name exactly as printed is REQUIRED if visible; otherwise English>\", \"latinName\": \"<the LATIN/English full name exactly as printed under Full Name, or from MRZ>\", \"issueDate\": \"<passport issue date dd/mm/yyyy or empty>\", \"passport\": \"<passport number>\", \"gender\": \"<M or F — MANDATORY: from the sex field, MRZ, or infer confidently from the first name. Never empty>\", \"birthDate\": \"<dd/mm/yyyy or empty>\", \"expiryDate\": \"<passport expiry dd/mm/yyyy or empty>\", \"militaryStatus\": \"<Egyptian male passports: الموقف من التجنيد text exactly as printed, else empty>\", \"visaType\": \"<if visa: type as printed e.g. عمرة / Personal Visit, else empty>\"}]}\nIf two passports appear side by side, return TWO entries. If unreadable, return {\"persons\":[]}.";
    /// <summary>نفس _extractPassportDataCore_ في Code.gs (الرد بنفس الشكل: success/name/passport/type/…/persons) — من غير تعريب الأسماء اللاتينية ولا تخمين النوع من الاسم.</summary>
    public async Task<object> PassportAsync(string usr, string b64, string mime)
    {
        if (b64.Length == 0) return new { success = false, error = "لا توجد صورة" };
        var payload = new JsonObject { ["contents"] = new JsonArray(new JsonObject { ["parts"] = new JsonArray(new JsonObject { ["text"] = PassportPrompt }, new JsonObject { ["inline_data"] = new JsonObject { ["mime_type"] = mime.Length > 0 ? mime : "image/jpeg", ["data"] = b64 } }) }) };
        var g = await GeminiAsync(usr, "passport", payload, PassportModels);
        if (!g.ok) return g.wait > 0 ? new { success = false, quotaWait = g.wait, error = "جاري استخلاص البيانات — إعادة محاولة تلقائية" } : new { success = false, error = "الذكاء الاصطناعي: " + g.err };
        return ParsePersons(g.text);
    }
    public static object ParsePersons(string text)
    {
        text = Regex.Replace(text, "```json|```", "").Trim(); var m = Regex.Match(text, @"\{[\s\S]*\}"); if (m.Success) text = m.Value;
        JsonElement data; try { data = JsonDocument.Parse(text).RootElement; } catch (JsonException) { return new { success = false, error = "رد الذكاء الاصطناعي غير مفهوم — أعد المحاولة أو استخدم الاستخلاص اليدوي" }; }
        var raw = data.ValueKind == JsonValueKind.Object && data.TryGetProperty("persons", out var ps) && ps.ValueKind == JsonValueKind.Array ? ps.EnumerateArray().ToList() : data.ValueKind == JsonValueKind.Object && data.TryGetProperty("name", out _) ? new List<JsonElement> { data } : new();
        if (raw.Count == 0) return new { success = false, error = "لم يُعثر على أي مستند مقروء في الصورة" };
        static string S(JsonElement e, string k) => e.ValueKind == JsonValueKind.Object && e.TryGetProperty(k, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString()!.Trim() : "";
        var persons = new List<Person>();
        foreach (var p in raw)
        {
            var name = S(p, "name"); if (name.Length == 0) continue;
            var gender = S(p, "gender").ToUpperInvariant(); if (gender is not ("M" or "F")) gender = "";
            double? age = null; if (DateTime.TryParseExact(S(p, "birthDate"), new[] { "dd/MM/yyyy", "d/M/yyyy" }, System.Globalization.CultureInfo.InvariantCulture, System.Globalization.DateTimeStyles.None, out var bd)) { age = (DateTime.UtcNow - bd).TotalDays / 365.25; if (age < 0) age = null; }
            var type = age is < 2 ? "رضيع" : age is >= 2 and < 12 ? "طفل" : gender == "M" ? "ذكر" : gender == "F" ? "أنثى" : "";
            var mil = type == "ذكر" && S(p, "militaryStatus").Contains("في سن التجنيد") ? "مطلوب تصريح سفر" : "";
            var vt = S(p, "visaType");
            if (vt.Length > 0)
            {
                if (Regex.IsMatch(vt, "Personal Visit", RegexOptions.IgnoreCase)) vt = "زيارة شخصية"; else if (Regex.IsMatch(vt, "Family Visit", RegexOptions.IgnoreCase)) vt = "زيارة عائلية"; else if (Regex.IsMatch(vt, "Umrah", RegexOptions.IgnoreCase)) vt = "عمرة"; else if (Regex.IsMatch(vt, "Hajj", RegexOptions.IgnoreCase)) vt = "حج"; else if (Regex.IsMatch(vt, "Tourist", RegexOptions.IgnoreCase)) vt = "سياحية";
                var ar = Regex.Match(vt, @"[\u0600-\u06FF][\u0600-\u06FF\s]*"); if (ar.Success) vt = ar.Value.Trim();
            }
            persons.Add(new Person(name, S(p, "passport"), type, S(p, "docType") is { Length: > 0 } dt ? dt : "passport", vt, S(p, "latinName"), S(p, "birthDate"), S(p, "issueDate"), S(p, "expiryDate"), mil));
        }
        if (persons.Count == 0) return new { success = false, error = "لم يُعثر على اسم مقروء في الصورة" };
        var f = persons[0];
        return new { success = true, f.name, f.passport, f.type, f.docType, f.visaType, f.latinName, f.birthDate, f.issueDate, f.expiryDate, f.militaryNote, persons, emergency = true };
    }
    public sealed record Person(string name, string passport, string type, string docType, string visaType, string latinName, string birthDate, string issueDate, string expiryDate, string militaryNote);

    // ── المحاسب الذكي في الطوارئ: سؤال وجواب من غير أدوات القاعدة (المحادثة في ذاكرة البرنامج بس، ما بتتحفظش) ──
    sealed class Chat { public string Id = ""; public string Title = ""; public string Model = ""; public int Reqs; public readonly JsonArray Contents = new(); public readonly List<object> Items = new(); public string Updated = ""; }
    readonly Dictionary<string, Chat> _chats = new(StringComparer.Ordinal);
    const string ChatSystem = "أنت «المحاسب الذكي» داخل برنامج شركة سياحة دينية (عمرة وحج وحجوزات فنادق) تعمل بين مصر والسعودية. أنت الآن في «وضع الطوارئ»: السحابة لا تستجيب، ولا تتوفر لك أدوات قراءة بيانات البرنامج. أجب بالعربية باختصار عن الأسئلة المحاسبية والتنظيمية العامة، ولا تخترع أي رقم أو قيد أو اسم؛ إن سُئلت عن بيانات فعلية من البرنامج فقل صراحة إن قراءتها غير متاحة حتى تعود السحابة.";
    object ChatReply(string usr, string id)
    {
        lock (_chats) { if (!_chats.TryGetValue(usr + "|" + id, out var c)) return new { success = false, error = "هذه المحادثة غير متاحة في وضع الطوارئ (المحادثات المحفوظة تُفتح من نسخة الجهاز بعد عودة السحابة)." }; return Reply(c); }
    }
    static object Reply(Chat c) => new { success = true, id = c.Id, title = c.Title, status = "done", events = Array.Empty<string>(), items = c.Items.ToArray(), usage = new { reqs = c.Reqs, inTok = 0, outTok = 0, model = c.Model }, emergency = true };
    List<object> Chats(string usr) { lock (_chats) return _chats.Where(kv => kv.Key.StartsWith(usr + "|", StringComparison.Ordinal)).Select(kv => (object)new { id = kv.Value.Id, title = kv.Value.Title, updated = kv.Value.Updated, turns = kv.Value.Reqs }).ToList(); }
    async Task<object> ChatSendAsync(string usr, string id, string text)
    {
        text = text.Trim(); if (text.Length == 0) return new { success = false, error = "اكتب سؤالك" }; if (text.Length > 4000) return new { success = false, error = "السؤال طويل جداً (الحد 4000 حرف)" };
        Chat c; lock (_chats)
        {
            if (id.Length == 0 || !_chats.TryGetValue(usr + "|" + id, out c!)) { c = new Chat { Id = "EM-" + DateTime.Now.ToString("yyMMddHHmmss") + "-" + Guid.NewGuid().ToString("N")[..4], Title = text.Length > 70 ? text[..70] : text, Model = ChatModels[0] }; _chats[usr + "|" + c.Id] = c; if (_chats.Count > 50) _chats.Remove(_chats.Keys.First()); }
            c.Contents.Add(new JsonObject { ["role"] = "user", ["parts"] = new JsonArray(new JsonObject { ["text"] = text }) }); c.Items.Add(new { t = "u", text });
            if (c.Items.Count == 1) c.Items.Insert(0, new { t = "note", text = "وضع الطوارئ: الإجابة من Gemini مباشرة من هذا الجهاز، من غير قراءة بيانات البرنامج. المحادثة لا تُحفظ." });
        }
        var payload = new JsonObject { ["systemInstruction"] = new JsonObject { ["parts"] = new JsonArray(new JsonObject { ["text"] = ChatSystem }) }, ["contents"] = JsonNode.Parse(c.Contents.ToJsonString()), ["generationConfig"] = new JsonObject { ["temperature"] = 0.2, ["maxOutputTokens"] = 8192 } };
        var g = await GeminiAsync(usr, "chat", payload, ChatModels);
        lock (_chats)
        {
            c.Updated = DateTime.Now.ToString("yyyy-MM-dd HH:mm");
            if (!g.ok) { c.Contents.RemoveAt(c.Contents.Count - 1); return new { success = false, id = c.Id, error = g.wait > 0 ? "الذكاء الاصطناعي مشغول (حصة المفاتيح) — أعد المحاولة بعد " + g.wait + " ثانية" : "الذكاء الاصطناعي: " + g.err, wait = g.wait, items = c.Items.ToArray(), title = c.Title }; }
            c.Reqs++; c.Model = g.model; c.Contents.Add(new JsonObject { ["role"] = "model", ["parts"] = new JsonArray(new JsonObject { ["text"] = g.text }) }); c.Items.Add(new { t = "a", text = g.text });
            return Reply(c);
        }
    }

    // ── بوابة العمرة: تجربة الدخول بس (نفس طريقة eu edge: access_key = AES-CBC(وقت مصر) بثوابت علنية من main.js) ⇒ اسم الشركة. مفيش كتابة ولا مزامنة. ──
    public async Task<(bool ok, string company, string err)> EuLoginAsync(string usr)
    {
        var t0 = Environment.TickCount64; string err = ""; string company = "";
        try
        {
            if (!_sec.EuReady) return (false, "", err = "حساب بوابة العمرة غير مضبوط في وضع الطوارئ.");
            var cookies = new Dictionary<string, string>(StringComparer.Ordinal);
            async Task<(int st, string text, JsonElement j)> Get(string path, string? auth = null)
            {
                using var q = new HttpRequestMessage(HttpMethod.Get, path.StartsWith("http") ? path : EuBase + path); q.Headers.TryAddWithoutValidation("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36"); q.Headers.TryAddWithoutValidation("Accept", "*/*");
                if (cookies.Count > 0) q.Headers.TryAddWithoutValidation("Cookie", string.Join("; ", cookies.Select(kv => kv.Key + "=" + kv.Value))); if (auth != null) q.Headers.TryAddWithoutValidation("Authorization", auth);
                using var r = await _http.SendAsync(q); Take(r); var t = await r.Content.ReadAsStringAsync(); JsonElement j = default; try { j = JsonDocument.Parse(t).RootElement.Clone(); } catch (JsonException) { } return ((int)r.StatusCode, t, j);
            }
            void Take(HttpResponseMessage r) { if (r.Headers.TryGetValues("Set-Cookie", out var cs)) foreach (var c in cs) { var kv = c.Split(';')[0]; var i = kv.IndexOf('='); if (i > 0) cookies[kv[..i].Trim()] = kv[(i + 1)..].Trim(); } }
            var pg = await Get("/uh/auth/Login"); var src = Regex.Match(pg.text, @"src=[""']([^""']*main-es2015[^""']*\.js)[""']").Groups[1].Value;
            if (src.Length == 0) return (false, "", err = "صفحة دخول البوابة تغيّرت (main.js غير موجود، " + pg.st + ")");
            var bas = Regex.Match(pg.text, @"<base[^>]+href=[""']([^""']+)[""']", RegexOptions.IgnoreCase).Groups[1].Value is { Length: > 0 } bb ? bb : "/uh/";
            var mj = await Get(src.StartsWith("http") || src.StartsWith('/') ? src : bas.TrimEnd('/') + "/" + src);
            var sk = Regex.Match(mj.text, @"secret_key\s*:\s*['""]([^'""]+)['""]").Groups[1].Value; var si = Regex.Match(mj.text, @"secret_iv\s*:\s*['""]([^'""]+)['""]").Groups[1].Value;
            if (sk.Length == 0 || si.Length == 0) return (false, "", err = "ثوابت الدخول غير موجودة في main.js");
            var tz = await Get("/api/auth/local-timezones"); var time = tz.j.ValueKind == JsonValueKind.Object && tz.j.TryGetProperty("timezones", out var tzs) && tzs.TryGetProperty("egypt", out var eg) && eg.TryGetProperty("time", out var tm) && tm.ValueKind == JsonValueKind.String ? tm.GetString()! : "";
            if (time.Length == 0) return (false, "", err = "وقت مصر لم يصل من البوابة (" + tz.st + ")");
            var key = EuAccessKey(time, sk, si);
            using var lq = new HttpRequestMessage(HttpMethod.Post, EuBase + "/api/auth/login") { Content = new StringContent(JsonSerializer.Serialize(new { email = _sec.EuUser, password = _sec.EuPass, access_key = key }), Encoding.UTF8, "application/json") };
            lq.Headers.TryAddWithoutValidation("User-Agent", "Mozilla/5.0"); lq.Headers.TryAddWithoutValidation("Origin", EuBase); lq.Headers.TryAddWithoutValidation("Referer", EuBase + "/uh/auth/Login"); if (cookies.Count > 0) lq.Headers.TryAddWithoutValidation("Cookie", string.Join("; ", cookies.Select(kv => kv.Key + "=" + kv.Value)));
            using var lr = await _http.SendAsync(lq); Take(lr); var lt = await lr.Content.ReadAsStringAsync(); string tok = "";
            try { using var lj = JsonDocument.Parse(lt); if (lr.IsSuccessStatusCode && lj.RootElement.TryGetProperty("token", out var tk) && tk.ValueKind == JsonValueKind.String && tk.GetString()!.Length > 10) tok = tk.GetString()!; else err = "فشل الدخول (" + (int)lr.StatusCode + ")"; } catch (JsonException) { err = "فشل الدخول (" + (int)lr.StatusCode + ")"; }
            if (tok.Length == 0) return (false, "", err);
            var co = await Get("/api/companies/loggd-comp-data", tok);
            if (co.j.ValueKind == JsonValueKind.Object && co.j.TryGetProperty("names", out var nm) && nm.ValueKind == JsonValueKind.Object) company = nm.TryGetProperty("ar", out var ar) && ar.ValueKind == JsonValueKind.String && ar.GetString()!.Length > 0 ? ar.GetString()! : nm.TryGetProperty("en", out var en) && en.ValueKind == JsonValueKind.String ? en.GetString()! : "";
            return (true, company, "");
        }
        catch (Exception e) when (e is HttpRequestException or TaskCanceledException) { return (false, "", err = "تعذّر الوصول إلى البوابة (" + e.GetType().Name + ")"); }
        finally { _jr.Add(usr, "eu", "login", err.Length == 0, err, (int)(Environment.TickCount64 - t0)); }
    }
    /// <summary>نفس LoginService.getKey في البوابة: AES-256-CBC(وقت مصر) بمفتاح = أول 32 حرف من sha256hex(secret_key) و iv = أول 16 حرف من sha256hex(secret_iv) ⇒ base64 ⇒ base64 تاني.</summary>
    public static string EuAccessKey(string time, string sk, string si)
    {
        static string Hex(string s) => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(s))).ToLowerInvariant();
        using var aes = Aes.Create(); aes.Mode = CipherMode.CBC; aes.Padding = PaddingMode.PKCS7; aes.Key = Encoding.UTF8.GetBytes(Hex(sk)[..32]); aes.IV = Encoding.UTF8.GetBytes(Hex(si)[..16]);
        var ct = aes.CreateEncryptor().TransformFinalBlock(Encoding.UTF8.GetBytes(time), 0, Encoding.UTF8.GetByteCount(time));
        return Convert.ToBase64String(Encoding.ASCII.GetBytes(Convert.ToBase64String(ct)));
    }

    // ── الرفع للسحابة (emergency_log_push — ملف 852) بهوية مستخدم المزامنة (دور mirror). بينادى من البوابة مع الرفع التلقائي لما الحالة ترجع ok ──
    readonly SemaphoreSlim _upOne = new(1, 1); DateTime _upFailAt; public string UpNote { get; private set; } = "";
    public async Task<int> UploadAsync(Func<CloudApi> mk, LocalSecrets sec, CancellationToken ct = default)
    {
        var pend = _jr.Pending(); if (pend.Count == 0 || !await _upOne.WaitAsync(0, ct)) return 0;
        try
        {
            if (DateTime.UtcNow - _upFailAt < TimeSpan.FromMinutes(10)) return 0;   // فشل قريب ⇒ ما نزنّش على السحابة
            using var api = mk(); var tok = await new MirrorAuth(api, sec, () => { }, _log).TokenAsync(ct); int n = 0;
            foreach (var part in pend.Chunk(200))
            {
                using var r = await api.RpcAsync("emergency_log_push", new { p = new { dev = Environment.MachineName, rows = part.Select(e => new { id = e.Id, at = e.At, usr = e.Usr, service = e.Service, action = e.Action, ok = e.Ok, err = e.Err, ms = e.Ms }) } }, tok, ct);
                if (!(r.RootElement.ValueKind == JsonValueKind.Object && r.RootElement.TryGetProperty("ok", out var ok) && ok.ValueKind == JsonValueKind.True)) { UpNote = "السحابة رفضت سجل الطوارئ"; _upFailAt = DateTime.UtcNow; return n; }
                _jr.MarkUp(part.Select(e => e.Id)); n += part.Length;
            }
            UpNote = ""; if (n > 0) _log("سجل الطوارئ: اترفع " + n + " سطر للسحابة"); return n;
        }
        catch (CloudApiException e) when (e.Status == 404 || e.Code is "PGRST202" or "42883") { UpNote = "خدمة سجل الطوارئ غير موجودة على السحابة بعد (ملف 852)"; _upFailAt = DateTime.UtcNow; return 0; }
        catch (Exception e) when (e is HttpRequestException or TaskCanceledException or IOException or CloudApiException or InvalidOperationException) { UpNote = "رفع سجل الطوارئ: " + e.GetType().Name; _upFailAt = DateTime.UtcNow; _log(UpNote); return 0; }
        finally { _upOne.Release(); }
    }
}
