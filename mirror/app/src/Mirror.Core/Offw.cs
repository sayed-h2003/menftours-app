// Smart Manager Local Mirror — الكتابة أوفلاين: التسجيل على الجهاز (الرفع في OffwUpload.cs). docs/OFFLINE_WRITES_DESIGN.md
//   الأمر = نفس نداء الواجهة (دالة + معاملات). البوابة بتنفّذه هنا على القاعدة المحلية بصلاحية المستخدم نفسه في معاملة واحدة مع سجله:
//     mirror.offw_q (الأمر) + mirror.offw_chg (كل صف قبل/بعد — 96_offw.sql) + سطر متشفّر في data/offw/journal.dat قبل التثبيت.
//   أمر ما غيّرش صف شغل ⇒ ما بيتسجلش (قراءة). أي اسم مش في offw_policy.json ⇒ مرفوض.
//   الجدول اللي فيه أمر معلّق المزامنة ما بتكتبش فوقه (DirtyAsync) لحد ما الأمر يترفع أو يتلغي.
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Npgsql;

namespace Mirror;

public enum OffwKind { Unknown, Run, Net, File, Sys }

/// <summary>db/offw_policy.json (tools/offw_classify.mjs): ok/special = بتتنفذ أوفلاين · net = محتاجة نت · sys = قراءة/قياس.</summary>
public sealed class OffwPolicy
{
    readonly Dictionary<string, (OffwKind kind, string why)> _m = new(StringComparer.Ordinal);
    public static OffwPolicy Load(string path)
    {
        var p = new OffwPolicy(); if (!File.Exists(path)) return p;
        using var d = JsonDocument.Parse(File.ReadAllText(path)); var r = d.RootElement;
        foreach (var x in r.GetProperty("ok").EnumerateArray()) p._m[x.GetString()!] = (OffwKind.Run, "");
        foreach (var x in r.GetProperty("special").EnumerateObject()) p._m[x.Name] = (x.Value.GetString() == "file" ? OffwKind.File : OffwKind.Run, x.Value.GetString()!);
        foreach (var x in r.GetProperty("net").EnumerateObject()) p._m[x.Name] = (OffwKind.Net, x.Value.GetString()!);
        foreach (var x in r.GetProperty("sys").EnumerateArray()) p._m[x.GetString()!] = (OffwKind.Sys, "");
        return p;
    }
    public (OffwKind kind, string why) Of(string key) => _m.TryGetValue(key, out var v) ? v : (OffwKind.Unknown, "");
    public int Count => _m.Count;
    public static string Key(string fn, JsonElement body) => fn != "rw_call" ? fn : "rw:" + (body.ValueKind == JsonValueKind.Object && body.TryGetProperty("p_fn", out var f) && f.ValueKind == JsonValueKind.String ? f.GetString()!.ToLowerInvariant() : "");
    public static string NetMsg(string why) => why switch
    {
        "bank" => "عمليات البنك تحتاج إلى إنترنت. نفّذها عند عودة الاتصال.", "tax" => "الفاتورة الإلكترونية والضرائب تحتاج إلى إنترنت. نفّذها عند عودة الاتصال.",
        "portal" => "الربط مع البوابات يحتاج إلى إنترنت. نفّذه عند عودة الاتصال.", "google" => "هذه العملية تعمل على جداول جوجل وتحتاج إلى إنترنت.",
        "user" => "المستخدمون وكلمات المرور والأجهزة تُعدَّل من البرنامج عبر الإنترنت فقط.", "file" => "رفع المرفقات يحتاج إلى إنترنت. احفظ العملية الآن وأضف المرفق عند عودة الاتصال.",
        "cfg" => "مفاتيح تشغيل النظام تُغيَّر من البرنامج عبر الإنترنت فقط.",
        _ => "هذه العملية غير متاحة دون اتصال بعد. نفّذها عند عودة الإنترنت."
    };
}

/// <summary>المزامنة لقت جدول فيه أوامر معلّقة ⇒ تستنى.</summary>
public sealed class OffwHoldException : Exception { public string Table { get; } public OffwHoldException(string t) : base("جدول فيه أوراق مستنية الرفع: " + t) { Table = t; } }

/// <summary>سجل على القرص برّه القاعدة: سطر لكل حدث، AES-GCM بمفتاح من secrets.dat (المتشفّر DPAPI). استرجاع نسخة قديمة بيبدّل القاعدة كلها ⇒ الملف ده هو اللي بيرجّع الأوراق.</summary>
public sealed class OffwJournal
{
    readonly string _path; readonly byte[] _key; readonly object _lk = new();
    public OffwJournal(string path, string secret) { _path = path; _key = HKDF.DeriveKey(HashAlgorithmName.SHA256, Encoding.UTF8.GetBytes(secret), 32, info: Encoding.UTF8.GetBytes("offw.journal.v1")); }
    public string FilePath => _path;
    public void Append(object ev)
    {
        var plain = JsonSerializer.SerializeToUtf8Bytes(ev); var nonce = RandomNumberGenerator.GetBytes(12); var tag = new byte[16]; var ct = new byte[plain.Length];
        using (var g = new AesGcm(_key, 16)) g.Encrypt(nonce, plain, ct, tag);
        var line = Encoding.ASCII.GetBytes(Convert.ToBase64String(nonce.Concat(tag).Concat(ct).ToArray()) + "\n");
        lock (_lk)
        {
            Directory.CreateDirectory(Path.GetDirectoryName(_path)!);
            using var f = new FileStream(_path, FileMode.OpenOrCreate, FileAccess.ReadWrite, FileShare.Read);
            if (f.Length > 0) { f.Seek(-1, SeekOrigin.End); if (f.ReadByte() != '\n') f.WriteByte((byte)'\n'); }   // سطر اتقطع بفصل الكهربا ⇒ الجديد يبدأ سطر نضيف
            f.Seek(0, SeekOrigin.End); f.Write(line); f.Flush(true);
        }
    }
    /// <summary>الأحداث السليمة بالترتيب + عدد السطور اللي ما اتقرتش (مقطوعة أو بمفتاح تاني).</summary>
    public (List<JsonObject> ev, int bad) Read()
    {
        var res = new List<JsonObject>(); int bad = 0; if (!File.Exists(_path)) return (res, 0);
        string[] lines; lock (_lk) lines = File.ReadAllLines(_path);
        foreach (var l in lines)
        {
            if (l.Length == 0) continue;
            try { var b = Convert.FromBase64String(l); var pt = new byte[b.Length - 28]; using var g = new AesGcm(_key, 16); g.Decrypt(b.AsSpan(0, 12), b.AsSpan(28), b.AsSpan(12, 16), pt); res.Add(JsonNode.Parse(pt)!.AsObject()); }
            catch { bad++; }
        }
        return (res, bad);
    }
    /// <summary>الأوامر اللي لسه مفتوحة (add من غير end) + اللي اتقفلت.</summary>
    public (List<JsonObject> open, Dictionary<string, string> ended, int bad) State()
    {
        var (ev, bad) = Read(); var open = new List<JsonObject>(); var idx = new Dictionary<string, JsonObject>(); var ended = new Dictionary<string, string>();
        foreach (var e in ev)
        {
            var rid = (string)e["rid"]!;
            var ev_ = (string)e["e"]!;
            if (ev_ == "add") { if (idx.Remove(rid, out var old)) { open[open.IndexOf(old)] = e; foreach (var k in new[] { "cloud", "sending" }) if (old[k] is { } v) e[k] = v.DeepClone(); } else open.Add(e); idx[rid] = e; ended.Remove(rid); }
            else if (ev_ is "sending" or "back" or "sent") { if (idx.TryGetValue(rid, out var o)) { if (ev_ == "sent") { o["cloud"] = e["cloud"]?.DeepClone(); o.Remove("sending"); } else if (ev_ == "back") o.Remove("sending"); else o["sending"] = true; } }   // مراحل الرفع
            else { if (idx.Remove(rid, out var o)) open.Remove(o); ended[rid] = (string?)e["st"] ?? "cancelled"; }
        }
        return (open, ended, bad);
    }
}

/// <summary>رقم اتولد في تنفيذ ⇐ رقمه في تنفيذ تاني لنفس الأمر (إعادة تطبيق محلية دلوقتي، والسحابة في المرحلة الجاية). بيتبني من مقارنة الصفوف اللي الأمر أضافها.</summary>
public sealed class IdMap
{
    readonly Dictionary<string, string> _s = new(StringComparer.Ordinal); readonly Dictionary<string, string> _weak = new(StringComparer.Ordinal);   // رقم قصير ممكن يتلخبط مع مبلغ/عدد ⇒ (المؤقت ⇐ النهائي المتوقع، '' = مش معروف) والمستخدم يأكّد مكان مكان
    static readonly Regex Idish = new(@"^(?=.*\d)[\p{L}\d][\p{L}\d_\-:/#|]{5,}$", RegexOptions.Compiled), DateLike = new(@"^\d{1,4}[-/]\d{1,2}[-/]\d{1,4}([T ].*)?$|^\d{4}-\d\d-\d\dT", RegexOptions.Compiled), Tok = new(@"[\p{L}\d]+(?:-[\p{L}\d]+)*", RegexOptions.Compiled);
    static bool LocalNum(string s) => long.TryParse(s, out var n) && n is >= 2_000_000_000 and <= 2_147_483_647;
    static bool Strong(string s) => s.All(char.IsDigit) ? LocalNum(s) : Idish.IsMatch(s) && !DateLike.IsMatch(s);
    public int Count => _s.Count;
    public IReadOnlyCollection<string> Weak => _weak.Keys;
    /// <summary>صفوف نفس الأمر في التنفيذين: كل جدول بترتيب الإضافة. عدد مختلف ⇒ الجدول ده ما يتقارنش وأرقامه تبقى «محتاجة مراجعة».</summary>
    public void Pair(IEnumerable<(string t, JsonElement row)> a, IEnumerable<(string t, JsonElement row)> b, Func<string, string[]> pk)
    {
        var B = b.GroupBy(x => x.t).ToDictionary(g => g.Key, g => g.Select(x => x.row).ToList());
        foreach (var g in a.GroupBy(x => x.t))
        {
            var la = g.Select(x => x.row).ToList(); var ok = B.TryGetValue(g.Key, out var lb) && lb.Count == la.Count; var keys = pk(g.Key);
            for (int i = 0; i < la.Count; i++)
            {
                if (ok) Walk(la[i], lb![i], "");
                foreach (var (x, y) in Keys(la[i], keys).Zip(ok ? Keys(lb![i], keys) : Keys(la[i], keys).Select(_ => "\0"))) if (x != y && x.Length > 0 && !_s.ContainsKey(x)) { if (_weak.TryGetValue(x, out var w) && w != y) _weak[x] = ""; else _weak[x] = y == "\0" ? "" : y; }
            }
        }
    }
    public void PairRes(JsonElement a, JsonElement b) => Walk(a, b, "");
    static IEnumerable<string> Keys(JsonElement r, string[] pk)
    {
        foreach (var c in pk) if (r.TryGetProperty(c, out var v)) yield return v.ToString();
        if (r.TryGetProperty("raw", out var raw) && raw.ValueKind == JsonValueKind.Array && raw.GetArrayLength() > 0 && raw[0].ValueKind is JsonValueKind.String or JsonValueKind.Number) yield return raw[0].ToString();   // رقم السجل في جداول المخزن = أول خانة
    }
    void Walk(JsonElement a, JsonElement b, string name)
    {
        if (a.ValueKind != b.ValueKind) return;
        switch (a.ValueKind)
        {
            case JsonValueKind.Object: foreach (var p in a.EnumerateObject()) if (b.TryGetProperty(p.Name, out var q)) Walk(p.Value, q, p.Name); break;
            case JsonValueKind.Array: if (a.GetArrayLength() == b.GetArrayLength()) for (int i = 0; i < a.GetArrayLength(); i++) Walk(a[i], b[i], name); break;
            case JsonValueKind.String or JsonValueKind.Number:
                var x = a.ToString(); var y = b.ToString(); if (x == y || !Strong(x)) break;
                if (_s.TryGetValue(x, out var z) && z != y) { _s.Remove(x); _weak[x] = ""; } else if (!_weak.ContainsKey(x)) _s[x] = y; break;
        }
    }
    public sealed record Doubt(string Path, string Old, string New);
    /// <summary>المعاملات بعد التبديل + أي قيمة ممكن تكون رقم مؤقت ومش متأكدين منها (بمكانها) ⇒ الأمر يقف لمراجعة الإنسان. pick = قرارات المراجعة: مكان ⇒ بدّل/سيبه.</summary>
    public (JsonNode? args, List<Doubt> unsure) Apply(JsonNode? n, IReadOnlyDictionary<string, bool>? pick = null)
    {
        var unsure = new List<Doubt>();
        JsonNode? Go(JsonNode? x, string path)
        {
            switch (x)
            {
                case JsonObject o: var ro = new JsonObject(); foreach (var p in o) ro[_s.TryGetValue(p.Key, out var nk) ? nk : p.Key] = Go(p.Value, path + "/" + p.Key); return ro;
                case JsonArray r: var ra = new JsonArray(); for (int i = 0; i < r.Count; i++) ra.Add(Go(r[i], path + "/" + i)); return ra;
                case JsonValue v:
                    var s = v.ToString(); string? to = null;
                    if (_weak.TryGetValue(s, out var w)) { if (pick == null || !pick.TryGetValue(path, out var yes) || (yes && w.Length == 0)) { unsure.Add(new(path, s, w)); return v.DeepClone(); } if (!yes) return v.DeepClone(); to = w; }
                    if (v.GetValueKind() == JsonValueKind.Number) return (to ?? (_s.TryGetValue(s, out var nn) ? nn : null)) is { } nx && long.TryParse(nx, out var l) ? JsonValue.Create(l) : v.DeepClone();
                    if (v.GetValueKind() != JsonValueKind.String) return v.DeepClone();
                    return JsonValue.Create(to ?? (_s.TryGetValue(s, out var ns) ? ns : Tok.Replace(s, m => _s.TryGetValue(m.Value, out var t) ? t : m.Value)));
                default: return null;
            }
        }
        return (Go(n, ""), unsure);
    }
    /// <summary>مفتاح صف (أجزاء بينها |) بالأرقام النهائية. هنا الرقم القصير مش ملتبس: ده مفتاح مش مبلغ.</summary>
    public string Key(string k) => string.Join("|", k.Split('|').Select(p => _s.TryGetValue(p, out var y) ? y : _weak.TryGetValue(p, out var w) && w.Length > 0 ? w : p));
    /// <summary>المؤقت ⇐ النهائي للأرقام اللي المستخدم بيشوفها.</summary>
    public string? Final(string n) => _s.TryGetValue(n, out var y) ? y : null;
}

public sealed partial class Offw
{
    public const long LockKey = 1868981879;   // 'offw' — نفس الرقم في 96_offw.sql
    readonly string _conn; readonly MirrorConfig _cfg; readonly OffwPolicy _pol; readonly OffwJournal _jr; readonly Action<string> _log;
    public Offw(string conn, MirrorConfig cfg, OffwPolicy pol, OffwJournal jr, Action<string> log) { _conn = conn; _cfg = cfg; _pol = pol; _jr = jr; _log = log; }
    public static Offw Create(MirrorConfig cfg, LocalSecrets sec, Action<string> log) => new(DeltaSync.Conn(cfg, sec), cfg, OffwPolicy.Load(Path.Combine(cfg.BaseDir, "db", "offw_policy.json")), new OffwJournal(Path.Combine(cfg.BaseDir, "data", "offw", "journal.dat"), sec.JwtSecret), log);
    public const int MaxPapers = 100;
    public bool Enabled => _cfg.OfflineWrites;
    /// <summary>البوابة تشتغل (قايمة/رفع/إلغاء) طول ما فيه أوراق مفتوحة، حتى لو التسجيل اتقفل — من غيرها الأوراق كانت بتتحبس.</summary>
    public bool Active => _cfg.OfflineWrites || HasOpenFast();
    DateTime _hoAt; bool _ho; bool HasOpenFast() { if (DateTime.UtcNow - _hoAt > TimeSpan.FromSeconds(30)) { _ho = HasOpen; _hoAt = DateTime.UtcNow; } return _ho; }
    public OffwPolicy Policy => _pol;
    /// <summary>فيه أوراق مفتوحة في سجل القرص؟ (حتى لو الإعداد اتقفل)</summary>
    public bool HasOpen => _jr.State().open.Count > 0;

    // جداول بتتغيّر مع أي حفظ (عدّادات/سجلات/كاش): ما بتخليش الأمر «ورقة»، وما بتتحسبش تعارض
    static readonly Regex Soft = new(@"(cache|log$|presence|login_attempts|app_devices|data_versions|pref|_memo$|_hot$|_seen$|outbox|^perf_|slow_ops|^csn|^gas_done$|^row_ver$|^store_meta$|audit|^wake_|^gl_chg|^gle_state$|errors$|^glx_balc$|^rx_mf_c$|^gle_coal_want$|^pp_name_dict$|^hb_led$|^hb_led_meta$|^hb_snap_ovr$|^aci_ovr_state$|^hb_gl_sar$|^einv_doc_tax$|^bms_(pend|state)$|^gle_(coal|defer|fp)$|^glm_heal$|^gl_live$|^cs_(row_snap|recon)$|^vz_al_state$|_lease(_st)?$)", RegexOptions.Compiled);
    /// <summary>جداول السحابة بترفض أي سؤال عنها (_offw_deny في 804: إعدادات/مستخدمين/أسرار/كاش + اللي ما بيتنقلش للجهاز) ⇒ الورقة بتترفع من غير ما تبعت صفوفها: من غير كشف تعارض ليها، وقيمتها النهائية بتوصل الجهاز مع المزامنة.</summary>
    public static readonly HashSet<string> Blind = new(StringComparer.Ordinal) { "aci_cache", "aci_ovr_state", "app_config", "app_devices", "app_fn_bak", "app_outbox", "app_presence", "app_secrets", "app_tick_jobs", "app_tick_memo", "app_tick_ms", "app_tick_state", "app_users", "aud_trail", "bm_jobs", "bm_otp", "bot_probe", "bot_probe2", "cs_fix_scan_at", "cs_hits", "cs_pv", "cs_recon", "cs_row_snap", "cs_seen", "cs_sheets", "csn_parity", "csn_runs", "csn_shadow_ops", "data_versions", "db_load", "diag_kv", "diag_reports", "einv_prep_tpl", "einv_sign_dev", "einv_sign_job", "gas_done", "gas_lease", "gas_once", "gas_props", "gas_ver", "gl_chg_del", "gl_live", "gl_outbox", "gle_fp", "gle_js_dump", "gle_run_log", "gle_state", "glm_heal", "glx_balc", "hb_bk_seen", "hb_led", "hb_led_meta", "hb_mm_seen", "hb_newp_seen", "hb_scan_wm", "hb_snap", "hb_snap_meta", "hb_snap_ovr", "hb_snap_stage", "hb_sso", "live_read", "login_attempts", "masar_agents", "masar_lease", "masar_lease_st", "offw_done", "perf_agg", "perf_daily", "perf_hist", "perf_usr", "pp_probe", "pp_shadow", "print_tokens", "read_cache", "rt_last", "rx_cache", "rx_cache2", "rxc_calc", "slow_ops", "store_meta", "store_mirror_errors", "tg_cache", "tg_edge_log", "tg_pg_sess", "pay_decl_arc", "tax_file", "vat_filed", "vat_filed_part", "vat_jobs", "vat_portal_login", "visa_files", "wake_hist", "wake_state" };
    bool IsSoft(string t, string k) => Soft.IsMatch(t) || _cfg.ExcludeTables.Contains(t) || (t == "gl_settings" && k.StartsWith("seq_", StringComparison.Ordinal));

    // ── تنفيذ أمر ──
    public sealed record Reply(int Status, string Json, string? Rid = null);
    static Reply Err(int st, string code, string msg) => new(st, JsonSerializer.Serialize(new { code, message = msg, details = (string?)null, hint = (string?)null }));

    /// <summary>نداء من الواجهة. fn = اسم الدالة في /rest/v1/rpc · claims = محتوى رمز المستخدم اللي البوابة اتحققت منه.</summary>
    public async Task<Reply> ExecAsync(string fn, JsonElement body, JsonElement claims, CancellationToken ct = default)
    {
        // أمر حفظ واحد في المرة: القفل جوه القاعدة بيبدأ مع أول كتابة، ودالة بتقرا آخر رقم في نفس الجملة كانت ممكن تدّي رقمين زي بعض. النداءات متعددة الاستخدام (أغلبها قراءة) ما بتستناش
        var one = !ReadMostly.IsMatch(fn); if (one) await _one.WaitAsync(ct);
        try
        {
            try { await ReadyAsync(ct); }
            catch (PostgresException e) { _log("⚠ أوفلاين: تجهيز جداول التسجيل فشل: " + e.MessageText); return Err(400, "P0001", "تعذّر تجهيز التسجيل دون اتصال على هذا الجهاز. أعد تشغيل البرنامج ثم حاول مرة أخرى."); }
            for (int i = 0; ; i++)
                try { return await RunAsync(Guid.NewGuid(), fn, body, claims.GetRawText(), null, ct); }
                catch (PostgresException e) when (e.SqlState is "40P01" && i == 0) { }   // تعارض أقفال مع المزامنة ⇒ محاولة واحدة كمان
                catch (PostgresException e) { return Map(e); }
        }
        finally { if (one) _one.Release(); }
    }
    /// <summary>الإعداد اتفتح والبرنامج شغال (EnsureLocalAsync بيتنادى مع التشغيل والمزامنة بس) ⇒ جداول السجل ومدى الأرقام ناقصين: «mirror.offw_chg does not exist» وأرقام مكررة. الفحص مع كل أمر (سؤال صغير محلي) والتجهيز مرة واحدة.</summary>
    async Task ReadyAsync(CancellationToken ct)
    {
        const string has = "select to_regclass('mirror.offw_q') is not null and to_regclass('mirror.offw_chg') is not null and to_regprocedure('mirror.offw_seq(bigint)') is not null";
        await using var c = new NpgsqlConnection(_conn); await c.OpenAsync(ct);
        await using (var q = new NpgsqlCommand(has, c)) if (await q.ExecuteScalarAsync(ct) is true) return;
        await _prep.WaitAsync(ct);
        try
        {
            await using (var q = new NpgsqlCommand(has, c)) if (await q.ExecuteScalarAsync(ct) is true) return;
            var sql = await File.ReadAllTextAsync(Path.Combine(_cfg.BaseDir, "db", "96_offw.sql"), ct);
            for (int i = 0; ; i++)
                try { await using var g = new NpgsqlCommand(sql, c) { CommandTimeout = 120 }; await g.ExecuteNonQueryAsync(CancellationToken.None); break; }
                catch (PostgresException e) when (e.SqlState is "40P01" or "55P03" && i < 2) { }   // المزامنة ماسكة جدول
            _log("أوفلاين: اتجهّزت جداول التسجيل دون اتصال");
        }
        finally { _prep.Release(); }
        await ReconcileAsync();   // أوراق في سجل القرص من قبل كده
    }
    readonly SemaphoreSlim _prep = new(1, 1);
    readonly SemaphoreSlim _one = new(1, 1); static readonly Regex ReadMostly = new(@"^(hbk\d?|hbn|hbp|hb_aci|hb_cfco|cd_stmt|einv_rep)$", RegexOptions.Compiled);
    static Reply Map(PostgresException e) => e.SqlState switch
    {
        "0A000" => Err(400, "P0001", "هذا الجزء من العملية يعتمد على خدمات عبر الإنترنت. نفّذه عند عودة الاتصال."),
        "55P03" => Err(400, "P0001", "المزامنة تعمل الآن. حاول مرة أخرى بعد لحظات."),
        "42501" => Err(403, "42501", e.MessageText), "57014" => Err(500, "57014", e.MessageText),
        var s => Err(s.StartsWith("P0") || s.StartsWith("22") || s.StartsWith("23") || s.StartsWith("GL") ? 400 : 500, s, e.MessageText)
    };

    sealed record Carry(long? Ord, string At, JsonNode? Base, string? Title);
    async Task<Reply> RunAsync(Guid rid, string fn, JsonElement body, string claims, Carry? carry, CancellationToken ct)
    {
        await using var c = new NpgsqlConnection(_conn); await c.OpenAsync(ct); await using var tx = await c.BeginTransactionAsync(ct);
        using var cd = JsonDocument.Parse(claims); var usr = cd.RootElement.TryGetProperty("app_user", out var u) ? u.GetString() ?? "" : "";
        // إعادة تطبيق: رقم النسخة (baseVer) اللي اتبعت أول مرة اتغيّر مع الاسترجاع ⇒ بيتشال وفحصه بيتقفل جوه المعاملة دي بس؛ البديل = مقارنة بصمات الصفوف نفسها تحت (أدق)
        string? enf = null; var run = body.GetRawText();
        if (carry != null)
        {
            run = NoVer(JsonNode.Parse(run))!.ToJsonString(); await LockDirtyAsync(c, tx, ct); if (await HasGl(c, tx, ct)) { await using var q = new NpgsqlCommand("select value from public.gl_settings where key = 'ver_enforce'", c, tx); enf = await q.ExecuteScalarAsync(ct) as string ?? ""; }
            if (enf != null) await Exec(c, tx, "set local session_replication_role = replica; insert into public.gl_settings (key, value) values ('ver_enforce', 'لا') on conflict (key) do update set value = 'لا'; set local session_replication_role = origin", ct);
        }
        await using (var s = new NpgsqlCommand(@"select set_config('mirror.offw', $1, true), set_config('request.jwt.claims', $2, true), set_config('request.method', 'POST', true), set_config('request.path', '/rpc/' || $3, true), set_config('request.headers', '{}', true),
            set_config('search_path', 'public, extensions', true), set_config('timezone', 'UTC', true), set_config('lock_timeout', '20s', true), set_config('statement_timeout', '120s', true)", c, tx))
        { s.Parameters.AddWithValue(rid.ToString()); s.Parameters.AddWithValue(claims); s.Parameters.AddWithValue(fn); await s.ExecuteNonQueryAsync(ct); }
        var sql = await CallSqlAsync(c, tx, fn, body, ct); if (sql == null) return Err(404, "PGRST202", "الدالة غير موجودة على الجهاز: " + fn);
        await Exec(c, tx, "set local role authenticated", ct);
        string res;
        await using (var q = new NpgsqlCommand(sql, c, tx) { CommandTimeout = 130 }) { q.Parameters.AddWithValue(run); res = await q.ExecuteScalarAsync(ct) as string ?? "null"; }
        await Exec(c, tx, "set constraints all immediate; reset role; select set_config('mirror.offw', '', true)", ct);
        if (enf != null) { await Exec(c, tx, "set local session_replication_role = replica", ct); await using (var q = new NpgsqlCommand(enf == "" ? "delete from public.gl_settings where key = 'ver_enforce' and $1 = ''" : "update public.gl_settings set value = $1 where key = 'ver_enforce'", c, tx)) { q.Parameters.AddWithValue(enf); await q.ExecuteNonQueryAsync(ct); } await Exec(c, tx, "set local session_replication_role = origin", ct); }

        // إيه اللي اتغيّر؟
        var chg = new List<(string t, string k, string op, string? h, string? a)>();
        await using (var q = new NpgsqlCommand("select t, k, op::text, md5(b::text), a::text from mirror.offw_chg where rid = $1 order by id", c, tx))
        { q.Parameters.AddWithValue(rid); await using var r = await q.ExecuteReaderAsync(ct); while (await r.ReadAsync(ct)) chg.Add((r.GetString(0), r.GetString(1), r.GetString(2), r.IsDBNull(3) ? null : r.GetString(3), r.IsDBNull(4) ? null : r.GetString(4))); }
        if (!chg.Any(x => !IsSoft(x.t, x.k))) { await tx.RollbackAsync(ct); return new(200, res); }   // قراءة أو تحقق فشل ⇒ مش ورقة

        if (carry == null)   // توصية 5: حد أقصى للمتراكم (كل ما يزيد يكتر احتمال التعارض)
        {
            await using var q = new NpgsqlCommand("select count(*), coalesce(min(at) < now() - interval '7 days', false) from mirror.offw_q where st in ('pending', 'stuck')", c, tx); await using var r = await q.ExecuteReaderAsync(ct); await r.ReadAsync(ct);
            if (r.GetInt64(0) >= MaxPapers || r.GetBoolean(1)) { await r.DisposeAsync(); await tx.RollbackAsync(ct); return Err(400, "P0001", $"الأوراق في انتظار الرفع بلغت الحد ({MaxPapers} ورقة أو 7 أيام). ارفعها أو ألغها قبل تسجيل ورقة جديدة."); }
        }
        // [جدول، مفتاح، بصمة|null = صف جديد|* = ورقة قبلها لمسته، 1 = اتحذف] — الهوية بتترفع حتى مع * علشان السحابة تتأكد إن الأمر لمس نفس الصف (حذف الرحلة بيشتغل برقم الصف)
        // الأساس: بصمة الصف كما في السحابة وقت آخر مزامنة (أول لمسة بس، ولو مفيش أمر معلّق قبله لمس نفس الصف) ⇒ كشف التعارض وقت الرفع
        var seen = new HashSet<(string, string)>(); var bas = new JsonArray(); var last = new Dictionary<(string, string), string?>();
        foreach (var x in chg) { last[(x.t, x.k)] = x.a; }
        var earlier = new HashSet<(string, string)>();
        await using (var q = new NpgsqlCommand("select distinct x.t, x.k from mirror.offw_chg x join mirror.offw_q q using (rid) where q.st = 'pending' and (x.t, x.k) in (select t, k from mirror.offw_chg where rid = $1)", c, tx))
        { q.Parameters.AddWithValue(rid); await using var r = await q.ExecuteReaderAsync(ct); while (await r.ReadAsync(ct)) earlier.Add((r.GetString(0), r.GetString(1))); }
        foreach (var x in chg) if (seen.Add((x.t, x.k)) && !IsSoft(x.t, x.k)) bas.Add(new JsonArray(x.t, x.k, x.h == null ? null : earlier.Contains((x.t, x.k)) ? "*" : x.h, last[(x.t, x.k)] == null ? 1 : 0));
        // إعادة تطبيق: لازم تلمس نفس الصفوف القديمة وهي بنفس حالتها (حد عدّلها على السحابة، أو دوال زي حذف الرحلة بتشتغل برقم الصف، والترتيب ممكن يكون اتغيّر) ⇒ غير كده تقف ومفيش حاجة تتكتب
        if (carry?.Base is JsonArray was && !Old(was).SetEquals(Old(bas))) { await tx.RollbackAsync(ct); return Err(409, "OFFW1", "تغيّر السجل منذ كتابة الورقة. تحتاج إلى مراجعة."); }
        var made = new JsonArray(); var born = new HashSet<(string, string)>();
        foreach (var x in chg) if (x.op == "I" && !IsSoft(x.t, x.k) && born.Add((x.t, x.k)) && last[(x.t, x.k)] is string img) made.Add(new JsonObject { ["t"] = x.t, ["k"] = x.k, ["a"] = JsonNode.Parse(img) });
        var title = carry?.Title ?? Title(fn, body, chg); var at = carry?.At ?? DateTimeOffset.UtcNow.ToString("o"); var baseJ = (carry?.Base ?? bas).ToJsonString(); long ord;
        await using (var q = new NpgsqlCommand(@"insert into mirror.offw_q (rid, ord, fn, args, usr, claims, at, res, title, base, made) values ($1, coalesce($2, nextval('mirror.offw_ord')), $3, $4::jsonb, $5, $6::jsonb, $7::timestamptz, $8::jsonb, $9, $10::jsonb, $11::jsonb)
            on conflict (rid) do update set st = 'pending', err = null, args = excluded.args, res = excluded.res, made = excluded.made returning ord", c, tx))
        {
            q.Parameters.AddWithValue(rid); q.Parameters.Add(new NpgsqlParameter { Value = (object?)carry?.Ord ?? DBNull.Value, NpgsqlDbType = NpgsqlTypes.NpgsqlDbType.Bigint }); q.Parameters.AddWithValue(fn); q.Parameters.AddWithValue(body.GetRawText()); q.Parameters.AddWithValue(usr); q.Parameters.AddWithValue(claims);
            q.Parameters.AddWithValue(at); q.Parameters.AddWithValue(res.Length <= 100_000 ? res : "{\"__big\": true}"); q.Parameters.AddWithValue(title); q.Parameters.AddWithValue(baseJ); q.Parameters.AddWithValue(made.ToJsonString()); ord = (long)(await q.ExecuteScalarAsync(ct))!;
        }
        // الملف قبل التثبيت: لو الجهاز فصل بينهم الورقة بتظهر «محتاجة إعادة تطبيق» — أحسن من إنها تضيع
        _jr.Append(new { e = "add", rid = rid.ToString(), ord, fn, args = JsonNode.Parse(body.GetRawText()), usr, claims = JsonNode.Parse(claims), at, title, @base = JsonNode.Parse(baseJ), made, res = JsonNode.Parse(res.Length <= 100_000 ? res : "null") });
        try { await tx.CommitAsync(CancellationToken.None); } catch { _jr.Append(new { e = "end", rid = rid.ToString(), st = "aborted" }); throw; }
        _log($"أوفلاين: اتسجلت ورقة #{ord} ({(fn == "rw_call" ? OffwPolicy.Key(fn, body) : fn)}) — {chg.Count} صف"); return new(200, res, rid.ToString());
    }

    static readonly Dictionary<string, string> Names = new(StringComparer.Ordinal)
    {
        ["addclientrecord"] = "عميل جديد", ["savebookingtoserver"] = "حفظ إشعار حجز", ["savetrip"] = "حفظ رحلة", ["deletetrip"] = "حذف رحلة", ["savetrippilgrims"] = "حفظ معتمري رحلة", ["glsaveentry"] = "حفظ قيد/سند", ["glreverseentry"] = "عكس قيد", ["saveaccpayment"] = "دفعة عميل", ["saveagentpayment"] = "دفعة وكيل",
        ["cal_save_u"] = "تذكير/موعد", ["todo_save_u"] = "مهمة", ["payroll_save_u"] = "كشف رواتب", ["payroll_emp_save_u"] = "بيانات موظف"
    };
    static JsonNode? NoVer(JsonNode? n)
    {
        if (n is JsonObject o) { o.Remove("baseVer"); foreach (var p in o.ToList()) NoVer(p.Value); } else if (n is JsonArray a) foreach (var x in a) NoVer(x);
        return n;
    }
    static async Task<bool> HasGl(NpgsqlConnection c, NpgsqlTransaction tx, CancellationToken ct) { await using var q = new NpgsqlCommand("select to_regclass('public.gl_settings') is not null", c, tx); return await q.ExecuteScalarAsync(ct) is true; }
    static HashSet<string> Old(JsonArray b) => b.Where(x => x![2] != null && (string?)x[2] != "*").Select(x => x![0] + "\0" + x![1] + "\0" + x![2]).ToHashSet(StringComparer.Ordinal);

    /// <summary>نداء بالأسماء زي PostgREST: الدالة اللي كل معاملاتها المطلوبة موجودة وكل اللي مبعوت معروف. null = مفيش.</summary>
    static async Task<string?> CallSqlAsync(NpgsqlConnection c, NpgsqlTransaction tx, string fn, JsonElement body, CancellationToken ct)
    {
        var have = body.ValueKind == JsonValueKind.Object ? body.EnumerateObject().Select(p => p.Name).ToArray() : Array.Empty<string>();
        await using var q = new NpgsqlCommand(@"select p.proretset, coalesce((select array_agg(p.proargnames[i]) from generate_series(1, p.pronargs) i), '{}'), coalesce((select array_agg(format_type(p.proargtypes[i - 1], null)) from generate_series(1, p.pronargs) i), '{}')
            from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = $1 and p.prokind = 'f' and p.pronargs - p.pronargdefaults <= cardinality($2::text[])
              and $2::text[] <@ coalesce((select array_agg(p.proargnames[i]) from generate_series(1, p.pronargs) i), '{}')
              and coalesce((select array_agg(p.proargnames[i]) from generate_series(1, p.pronargs - p.pronargdefaults) i), '{}') <@ $2::text[] order by p.pronargs limit 1", c, tx);
        q.Parameters.AddWithValue(fn); q.Parameters.AddWithValue(have);
        await using var r = await q.ExecuteReaderAsync(ct); if (!await r.ReadAsync(ct)) return null;
        var set = r.GetBoolean(0); var names = (string[])r[1]; var types = (string[])r[2]; var use = Enumerable.Range(0, names.Length).Where(i => have.Contains(names[i])).ToArray();
        static string Q(string s) => "\"" + s.Replace("\"", "\"\"") + "\"";
        var call = $"public.{Q(fn)}({string.Join(", ", use.Select(i => Q(names[i]) + " => r." + Q(names[i])))})";
        var from = use.Length == 0 ? "(select $1::jsonb) r" : $"jsonb_to_record($1::jsonb) as r({string.Join(", ", use.Select(i => Q(names[i]) + " " + types[i]))})";
        return set ? $"select coalesce(json_agg(x), '[]')::text from {from}, lateral {call} x" : $"select to_json({call})::text from {from}";
    }

    /// <summary>عنوان مفهوم للورقة من سجل المراجعة اللي الدالة نفسها كتبته (نوع العملية — السجل)، وإلا اسم الدالة.</summary>
    static string Title(string fn, JsonElement body, List<(string t, string k, string op, string? h, string? a)> chg)
    {
        foreach (var x in chg.Where(x => x.a != null && x.t is "app_outbox" or "gl_audit" or "audit_log"))
            try
            {
                var o = JsonNode.Parse(x.a!)!.AsObject(); var p = x.t == "app_outbox" ? ((string?)o["kind"] == "audit" ? o["payload"] as JsonObject : null) : o; var act = (string?)p?["action"]; if (string.IsNullOrWhiteSpace(act)) continue;
                var rec = p!["record"]?.ToString() ?? p["entry_id"]?.ToString() ?? p["record_id"]?.ToString() ?? ""; return act + (rec.Length > 0 ? " — " + rec : "");
            }
            catch (Exception e) when (e is JsonException or InvalidOperationException or FormatException) { }
        var k = OffwPolicy.Key(fn, body).Replace("rw:", ""); return Names.TryGetValue(k, out var ar) ? ar : k;
    }

    // ── حماية المزامنة ──
    /// <summary>جوه معاملة المزامنة: القفل المشترك ثم الجداول اللي عليها أوامر معلّقة. القاعدة من غير سجل ⇒ فاضي.</summary>
    public static async Task<HashSet<string>> LockDirtyAsync(NpgsqlConnection c, NpgsqlTransaction? tx, CancellationToken ct = default)
    {
        var s = new HashSet<string>(StringComparer.Ordinal);
        await using (var q = new NpgsqlCommand("select to_regclass('mirror.offw_q') is not null", c, tx)) if (await q.ExecuteScalarAsync(ct) is not true) return s;
        if (tx != null) await Exec(c, tx, "select pg_advisory_xact_lock(" + LockKey + ")", ct);
        await using var d = new NpgsqlCommand("select distinct x.t from mirror.offw_chg x join mirror.offw_q q using (rid) where q.st = 'pending'", c, tx);
        await using var r = await d.ExecuteReaderAsync(ct); while (await r.ReadAsync(ct)) s.Add(r.GetString(0)); return s;
    }
    public static async Task<HashSet<string>> DirtyAsync(string conn, CancellationToken ct = default) { await using var c = new NpgsqlConnection(conn); await c.OpenAsync(ct); return await LockDirtyAsync(c, null, ct); }

    // ── القايمة والإلغاء ──
    public sealed record Item(string Rid, long Ord, string St, string Fn, string Usr, string At, string Title, string? Err, int Rows, int Days, string[] Nums, string? Up, bool Sent, string? Made, string? Cloud)
    {
        /// <summary>سجلات السحابة عدّلتها مع الورقة ومش فيها (804: extra) ⇒ تنبيه ظاهر.</summary>
        public JsonElement? Extra { get { if (Cloud == null) return null; using var d = JsonDocument.Parse(Cloud); return d.RootElement.TryGetProperty("extra", out var e) && e.ValueKind == JsonValueKind.Array && e.GetArrayLength() > 0 ? e.Clone() : null; } }
    }
    public async Task<List<Item>> ListAsync(string? usr = null, bool all = false)
    {
        var l = new List<Item>(); await using var c = new NpgsqlConnection(_conn); await c.OpenAsync();
        await using (var e = new NpgsqlCommand("select to_regclass('mirror.offw_q') is not null", c)) if (await e.ExecuteScalarAsync() is not true) return l;
        await using var q = new NpgsqlCommand(@"select rid::text, ord, st, case when fn = 'rw_call' then args ->> 'p_fn' else fn end, usr, to_char(at at time zone 'Africa/Cairo', 'DD/MM/YYYY HH24:MI'), coalesce(title, ''), err, (select count(*) from mirror.offw_chg x where x.rid = q.rid)::int, extract(day from now() - at)::int,
              -- أرقام اتولدت على الجهاز وهتتغيّر وقت الرفع (رقم القيد + رقم سند القبض/الصرف) ⇒ الواجهة بتحط عليها «مؤقت»
              case when st in ('pending', 'stuck') then array(select distinct n from jsonb_array_elements(case when jsonb_typeof(made) = 'array' then made else '[]' end) m, unnest(array[m -> 'a' ->> 'entry_id', substr(m -> 'a' ->> 'source_key', 5), m -> 'a' ->> 'reference']) n where m ->> 't' = 'gl_entries' and n ~ '^(REC|PAY|JE)-[0-9]+$') else '{}'::text[] end, up::text, cloud is not null, case when cloud is not null then made::text end, cloud::text
            from mirror.offw_q q where ($1::text is null or usr = $1) and ($2 or st in ('pending', 'stuck') or (st = 'done' and ended_at > now() - interval '2 days')) order by ord limit 1000", c);
        q.Parameters.Add(new NpgsqlParameter { Value = (object?)usr ?? DBNull.Value, NpgsqlDbType = NpgsqlTypes.NpgsqlDbType.Text }); q.Parameters.AddWithValue(all);
        await using var r = await q.ExecuteReaderAsync(); while (await r.ReadAsync()) l.Add(new(r.GetString(0), r.GetInt64(1), r.GetString(2), r.GetString(3), r.GetString(4), r.GetString(5), r.GetString(6), r.IsDBNull(7) ? null : r.GetString(7), r.GetInt32(8), r.GetInt32(9), r.GetFieldValue<string[]>(10), r.IsDBNull(11) ? null : r.GetString(11), r.GetBoolean(12), r.IsDBNull(13) ? null : r.GetString(13), r.IsDBNull(14) ? null : r.GetString(14)));
        return l;
    }

    /// <summary>إلغاء ورقة قبل الرفع: كل صف يرجع زي ما كان. ورقة بعدها معتمدة عليها (نفس الصف أو رقم اتولد فيها) ⇒ مرفوض لحد ما اللي بعدها يتلغي.</summary>
    public async Task<(bool ok, string msg)> CancelAsync(string ridS, string? usr)
    {
        if (!Guid.TryParse(ridS, out var rid)) return (false, "رقم غير صالح");
        await using var c = new NpgsqlConnection(_conn); await c.OpenAsync(); await using var tx = await c.BeginTransactionAsync(); await LockDirtyAsync(c, tx);
        string st, made, owner; long ord; bool sent, sending;
        await using (var q = new NpgsqlCommand("select st, ord, usr, made::text, cloud is not null, coalesce(up ->> 'st', '') = 'sending' from mirror.offw_q where rid = $1 for update", c, tx)) { q.Parameters.AddWithValue(rid); await using var r = await q.ExecuteReaderAsync(); if (!await r.ReadAsync()) return (false, "الورقة غير موجودة"); st = r.GetString(0); ord = r.GetInt64(1); owner = r.GetString(2); made = r.GetString(3); sent = r.GetBoolean(4); sending = r.GetBoolean(5); }
        if (usr != null && usr != owner) return (false, "هذه الورقة مسجّلة باسم مستخدم آخر");
        if (st is not ("pending" or "stuck")) return (false, "هذه الورقة أُغلقت بالفعل");
        if (sent) return (false, "رُفعت الورقة بالفعل. عدّلها أو اعكسها من البرنامج عبر الإنترنت."); if (sending) return (false, "لم تتأكد آخر محاولة رفع بسبب انقطاع الاتصال. اضغط «رفع» أولاً لمعرفة هل وصلت الورقة أم لا.");
        if (st == "pending")
        {
            var later = new List<string>();
            await using (var q = new NpgsqlCommand(@"select distinct q.ord, coalesce(q.title, q.fn), x.t, x.k from mirror.offw_q q join mirror.offw_chg x on x.rid = q.rid where q.st = 'pending' and q.ord > $2 and (x.t, x.k) in (select t, k from mirror.offw_chg where rid = $1) order by 1", c, tx))
            { q.Parameters.AddWithValue(rid); q.Parameters.AddWithValue(ord); await using var r = await q.ExecuteReaderAsync(); while (await r.ReadAsync()) if (!IsSoft(r.GetString(2), r.GetString(3))) later.Add("#" + r.GetInt64(0) + " " + r.GetString(1)); }
            var ids = Ids(made); if (ids.Count > 0)
                await using (var q = new NpgsqlCommand("select ord, coalesce(title, fn) from mirror.offw_q where st in ('pending', 'stuck') and ord > $1 and exists (select 1 from unnest($2::text[]) i where strpos(args::text, i) > 0) order by 1", c, tx))
                { q.Parameters.AddWithValue(ord); q.Parameters.AddWithValue(ids.ToArray()); await using var r = await q.ExecuteReaderAsync(); while (await r.ReadAsync()) later.Add("#" + r.GetInt64(0) + " " + r.GetString(1)); }
            if (later.Count > 0) return (false, "توجد أوراق بعدها تعتمد عليها. ألغها أولاً: " + string.Join("، ", later.Distinct().Take(5)));
            await UndoAsync(c, tx, rid, ord);
        }
        await using (var q = new NpgsqlCommand("update mirror.offw_q set st = 'cancelled', ended_at = now() where rid = $1", c, tx)) { q.Parameters.AddWithValue(rid); await q.ExecuteNonQueryAsync(); }
        await BumpUiAsync(c, tx); await tx.CommitAsync(); _jr.Append(new { e = "end", rid = rid.ToString(), st = "cancelled", at = DateTimeOffset.UtcNow }); _log($"أوفلاين: اتلغت ورقة #{ord}"); ClearUp(); return (true, "");
    }
    static List<string> Ids(string made)
    {
        var l = new HashSet<string>(StringComparer.Ordinal); using var d = JsonDocument.Parse(made);
        foreach (var m in d.RootElement.EnumerateArray()) { foreach (var p in m.GetProperty("k").GetString()!.Split('|')) if (p.Length >= 6) l.Add(p); if (m.GetProperty("a").TryGetProperty("raw", out var raw) && raw.ValueKind == JsonValueKind.Array && raw.GetArrayLength() > 0 && raw[0].ToString() is { Length: >= 3 } s) l.Add(s.All(char.IsDigit) ? "\"" + s + "\"" : s); }
        return l.ToList();
    }

    /// <summary>رجوع صفوف أمر واحد (rid) أو كل الأوامر المعلّقة (null) لأول صورة قبلها. الصف اللي ورقة تانية لمسته بعدها بيفضل، والورقة التانية بتاخد الصورة الأصلية.</summary>
    async Task<int> UndoAsync(NpgsqlConnection c, NpgsqlTransaction tx, Guid? rid, long ord)
    {
        await Exec(c, tx, "set local session_replication_role = replica; set local search_path = public, extensions; set local timezone = 'UTC'");
        if (rid != null)
            await using (var h = new NpgsqlCommand(@"update mirror.offw_chg z set b = f.b from (select distinct on (t, k) t, k, b from mirror.offw_chg where rid = $1 order by t, k, id) f,
                (select distinct on (x.t, x.k) x.id, x.t, x.k from mirror.offw_chg x join mirror.offw_q q using (rid) where q.st = 'pending' and q.ord > $2 order by x.t, x.k, x.id) n where n.t = f.t and n.k = f.k and z.id = n.id", c, tx))
            { h.Parameters.AddWithValue(rid.Value); h.Parameters.AddWithValue(ord); await h.ExecuteNonQueryAsync(); }
        var rows = new List<(string t, string? b, string img)>();
        await using (var q = new NpgsqlCommand(@"select distinct on (x.t, x.k) x.t, x.b::text, coalesce(x.b, x.a)::text from mirror.offw_chg x join mirror.offw_q q using (rid) where q.st = 'pending' and ($1::uuid is null or q.rid = $1)
              and ($1::uuid is null or not exists (select 1 from mirror.offw_chg y join mirror.offw_q p using (rid) where p.st = 'pending' and p.ord > $2 and y.t = x.t and y.k = x.k)) order by x.t, x.k, x.id", c, tx))
        { q.Parameters.Add(new NpgsqlParameter { Value = (object?)rid ?? DBNull.Value, NpgsqlDbType = NpgsqlTypes.NpgsqlDbType.Uuid }); q.Parameters.AddWithValue(ord); await using var r = await q.ExecuteReaderAsync(); while (await r.ReadAsync()) rows.Add((r.GetString(0), r.IsDBNull(1) ? null : r.GetString(1), r.GetString(2))); }
        var ds = new DeltaSync(_conn, _cfg.ExcludeTables, _log); int n = 0;
        foreach (var g in rows.GroupBy(x => x.t))
        {
            var meta = await ds.MetaPublicAsync(c, tx, g.Key); if (meta is not { } m) continue; var tq = "public." + DeltaSync.QPub(g.Key);
            var on = m.pk.Length > 0 ? string.Join(" and ", m.pk.Select(p => $"x.{DeltaSync.QPub(p)} = s.{DeltaSync.QPub(p)}")) : "to_jsonb(x) = to_jsonb(s)";
            await using (var d = new NpgsqlCommand($"delete from {tq} x using jsonb_populate_recordset(null::{tq}, $1::jsonb) s where {on}", c, tx)) { d.Parameters.AddWithValue("[" + string.Join(",", g.Select(x => x.img)) + "]"); n += await d.ExecuteNonQueryAsync(); }
            var back = g.Where(x => x.b != null).Select(x => JsonDocument.Parse(x.b!).RootElement).ToList(); if (back.Count > 0) await ds.UpsertPublicAsync(c, tx, g.Key, m, back, new());
        }
        await using (var q = new NpgsqlCommand("delete from mirror.offw_chg x using mirror.offw_q q where q.rid = x.rid and q.st = 'pending' and ($1::uuid is null or q.rid = $1)", c, tx)) { q.Parameters.Add(new NpgsqlParameter { Value = (object?)rid ?? DBNull.Value, NpgsqlDbType = NpgsqlTypes.NpgsqlDbType.Uuid }); await q.ExecuteNonQueryAsync(); }
        await Exec(c, tx, "set local session_replication_role = origin"); return n;
    }
    /// <summary>بصمات الواجهة ⇒ الشاشات تعيد القراءة بعد رجوع/إعادة تطبيق.</summary>
    static async Task BumpUiAsync(NpgsqlConnection c, NpgsqlTransaction tx) => await Exec(c, tx, "do $$ begin if to_regclass('public.data_versions') is not null then update public.data_versions set token = coalesce(token, '') || 'z', updated_at = now(); end if; end $$");

    // ── بعد استرجاع نسخة / قاعدة جديدة ──
    /// <summary>مطابقة السجل اللي في القاعدة بالملف. متطابقين ⇒ مفيش حاجة. مختلفين (نسخة قديمة رجعت) ⇒ المعلّق اللي في القاعدة يترجع، وكل المفتوح في الملف يتحط «محتاج إعادة تطبيق» لحد المزامنة.</summary>
    public async Task<(int stuck, string note)> ReconcileAsync()
    {
        await using var c = new NpgsqlConnection(_conn); await c.OpenAsync(); await using var tx = await c.BeginTransactionAsync(); await LockDirtyAsync(c, tx);
        var (open, ended, bad) = _jr.State(); if (bad > 0) _log($"⚠ أوفلاين: {bad} سطر في سجل الأوراق ما اتقراش");   // بعد القفل: الورقة بتتكتب في الملف قبل التثبيت بلحظة
        var db = new Dictionary<string, JsonObject>();
        await using (var q = new NpgsqlCommand("select jsonb_build_object('e', 'add', 'rid', rid, 'ord', ord, 'fn', fn, 'args', args, 'usr', usr, 'claims', claims, 'at', at, 'title', title, 'base', base, 'made', made, 'res', res, 'st', st, 'cloud', cloud, 'up', up)::text from mirror.offw_q", c, tx))
        await using (var r = await q.ExecuteReaderAsync()) while (await r.ReadAsync()) { var o = JsonNode.Parse(r.GetString(0))!.AsObject(); db[(string)o["rid"]!] = o; }
        static bool Act(JsonObject o) => (string)o["st"]! is "pending" or "stuck";
        foreach (var o in open.Where(o => db.TryGetValue((string)o["rid"]!, out var d) && !Act(d)).ToList()) { var rid = (string)o["rid"]!; _jr.Append(new { e = "end", rid, st = (string)db[rid]["st"]! }); open.Remove(o); }   // اتقفلت في القاعدة والملف ما لحقش
        foreach (var d in db.Values.Where(Act).Where(d => !ended.ContainsKey((string)d["rid"]!) && !open.Any(o => (string)o["rid"]! == (string)d["rid"]!)).ToList()) { var e = d.DeepClone().AsObject(); e.Remove("st"); if (e["cloud"] == null) e.Remove("cloud"); if ((string?)e["up"]?["st"] == "sending") e["sending"] = true; e.Remove("up"); _jr.Append(e); open.Add(e); }   // الملف ضاع ⇒ القاعدة تملاه
        var want = open.Select(o => (string)o["rid"]!).ToHashSet(); var have = db.Values.Where(Act).Select(d => (string)d["rid"]!).ToHashSet();
        foreach (var o in open.Where(o => o["cloud"] != null && db.TryGetValue((string)o["rid"]!, out var d) && d["cloud"] == null)) { await using var q = new NpgsqlCommand("update mirror.offw_q set cloud = $2::jsonb, up = null, err = null where rid = $1::uuid", c, tx); q.Parameters.AddWithValue((string)o["rid"]!); q.Parameters.AddWithValue(o["cloud"]!.ToJsonString()); await q.ExecuteNonQueryAsync(); }   // الرد اتكتب في الملف والقاعدة ما لحقتش
        if (want.SetEquals(have)) { await tx.CommitAsync(); return (db.Values.Count(d => (string)d["st"]! == "stuck"), ""); }
        await UndoAsync(c, tx, null, 0); await Exec(c, tx, "select mirror.offw_seq(100000)");
        foreach (var rid in have.Where(x => !want.Contains(x))) await Set(c, tx, rid, ended.TryGetValue(rid, out var s) && s == "done" ? "done" : "cancelled", null);
        foreach (var o in open)
        {
            var up = o["cloud"] != null;   // اترفعت قبل الاسترجاع ⇒ ما تتطبّقش تاني (المزامنة بتجيبها) — بتفضل علشان خريطة الأرقام للأوراق اللي بعدها
            await using var q = new NpgsqlCommand(@"insert into mirror.offw_q (rid, ord, st, fn, args, usr, claims, at, title, base, made, err, res, cloud, up, ended_at) values ($1::uuid, $2, case when $13::jsonb is null then 'stuck' else 'done' end, $3, $4::jsonb, $5, $6::jsonb, $7::timestamptz, $8, $9::jsonb, $10::jsonb, $11, $12::jsonb, $13::jsonb, $14::jsonb, case when $13::jsonb is not null then now() end)
                on conflict (rid) do update set st = excluded.st, err = excluded.err, cloud = excluded.cloud, up = excluded.up, ended_at = excluded.ended_at", c, tx);
            q.Parameters.AddWithValue((string)o["rid"]!); q.Parameters.AddWithValue(o["ord"]!.GetValue<long>()); q.Parameters.AddWithValue((string)o["fn"]!); q.Parameters.AddWithValue(o["args"]!.ToJsonString()); q.Parameters.AddWithValue((string)o["usr"]!); q.Parameters.AddWithValue(o["claims"]!.ToJsonString());
            q.Parameters.AddWithValue(o["at"]!.ToString()); q.Parameters.AddWithValue((string?)o["title"] ?? ""); q.Parameters.AddWithValue(o["base"]!.ToJsonString()); q.Parameters.AddWithValue(o["made"]!.ToJsonString()); q.Parameters.Add(new NpgsqlParameter { Value = up ? DBNull.Value : WaitMsg, NpgsqlDbType = NpgsqlTypes.NpgsqlDbType.Text }); q.Parameters.AddWithValue(o["res"]?.ToJsonString() ?? "null");
            q.Parameters.Add(new NpgsqlParameter { Value = (object?)o["cloud"]?.ToJsonString() ?? DBNull.Value, NpgsqlDbType = NpgsqlTypes.NpgsqlDbType.Text }); q.Parameters.Add(new NpgsqlParameter { Value = o["sending"] != null ? "{\"st\": \"sending\"}" : DBNull.Value, NpgsqlDbType = NpgsqlTypes.NpgsqlDbType.Text }); await q.ExecuteNonQueryAsync();
        }
        await Exec(c, tx, "select setval('mirror.offw_ord', greatest((select coalesce(max(ord), 0) from mirror.offw_q), (select last_value from mirror.offw_ord)))");
        await BumpUiAsync(c, tx); await tx.CommitAsync(); foreach (var o in open.Where(o => o["cloud"] != null)) _jr.Append(new { e = "end", rid = (string)o["rid"]!, st = "done" }); var left = open.Count(o => o["cloud"] == null);
        _log($"أوفلاين: القاعدة اتغيّرت — {left} ورقة رجعت من السجل ومستنية إعادة التطبيق بعد المزامنة"); return (left, WaitMsg);
    }
    const string WaitMsg = "في انتظار المزامنة لإعادة تطبيقها";
    static async Task Set(NpgsqlConnection c, NpgsqlTransaction tx, string rid, string st, string? err) { await using var q = new NpgsqlCommand("update mirror.offw_q set st = $2, err = $3, ended_at = case when $2 in ('done', 'cancelled') then now() end where rid = $1::uuid", c, tx); q.Parameters.AddWithValue(rid); q.Parameters.AddWithValue(st); q.Parameters.Add(new NpgsqlParameter { Value = (object?)err ?? DBNull.Value, NpgsqlDbType = NpgsqlTypes.NpgsqlDbType.Text }); await q.ExecuteNonQueryAsync(); }

    /// <summary>تطبيق «محتاج إعادة تطبيق» بالترتيب، مع تبديل الأرقام اللي اتولدت في المرة الأولى بالجديدة. أول ورقة تفشل بتوقف اللي بعدها (ممكن يكون معتمد عليها).</summary>
    public async Task<(int ok, int left)> ReapplyAsync(CancellationToken ct = default)
    {
        var todo = new List<JsonObject>(); Dictionary<string, string[]> pk;
        await using (var c = new NpgsqlConnection(_conn))
        {
            await c.OpenAsync(ct); await using (var e = new NpgsqlCommand("select to_regclass('mirror.offw_q') is not null", c)) if (await e.ExecuteScalarAsync(ct) is not true) return (0, 0);
            await using (var q = new NpgsqlCommand("select jsonb_build_object('rid', rid, 'ord', ord, 'fn', fn, 'args', args, 'claims', claims, 'at', at, 'title', title, 'base', base, 'made', made, 'res', res)::text from mirror.offw_q where st = 'stuck' order by ord", c)) await using (var r = await q.ExecuteReaderAsync(ct)) while (await r.ReadAsync(ct)) todo.Add(JsonNode.Parse(r.GetString(0))!.AsObject());
            if (todo.Count == 0) return (0, 0);
            pk = await PksAsync(c, ct);
        }
        var map = await SentMapAsync(pk, ct); int ok = 0;
        foreach (var o in todo)
        {
            var rid = (string)o["rid"]!; string err; var (args, unsure) = map.Apply(o["args"]);
            if (unsure.Count > 0) err = "فيها رقم تغيّر بعد الاسترجاع وتحتاج إلى مراجعة: " + string.Join("، ", unsure.Select(u => u.Old).Distinct().Take(3));
            else
                try
                {
                    using var body = JsonDocument.Parse(args!.ToJsonString()); var r = await RunAsync(Guid.Parse(rid), (string)o["fn"]!, body.RootElement, o["claims"]!.ToJsonString(), new(o["ord"]!.GetValue<long>(), o["at"]!.ToString(), o["base"], (string?)o["title"]), ct);
                    if (r.Rid != null) { ok++; var now = await MadeAsync(rid, ct); using var was = JsonDocument.Parse(o["made"]!.ToJsonString()); map.Pair(Rows(was.RootElement), Rows(now.RootElement), t => pk.TryGetValue(t, out var p) ? p : Array.Empty<string>());
                        using var r0 = JsonDocument.Parse(o["res"]?.ToJsonString() ?? "null"); using var r1 = JsonDocument.Parse(r.Json); map.PairRes(r0.RootElement, r1.RootElement); continue;
                    }
                    err = r.Status == 200 ? "لم تغيّر شيئاً في وضع البيانات الحالي. راجعها: " + (r.Json.Length > 200 ? r.Json[..200] : r.Json) : JsonNode.Parse(r.Json)?["message"]?.ToString() ?? r.Json;
                }
                catch (PostgresException e) { err = e.MessageText; }
            await using (var c = new NpgsqlConnection(_conn)) { await c.OpenAsync(ct); await using var tx = await c.BeginTransactionAsync(ct); await Set(c, tx, rid, "stuck", err); await tx.CommitAsync(ct); }
            _log($"أوفلاين: ورقة #{o["ord"]} وقفت: {err}"); break;
        }
        if (ok > 0) { await using var c = new NpgsqlConnection(_conn); await c.OpenAsync(ct); await using var tx = await c.BeginTransactionAsync(ct); await BumpUiAsync(c, tx); await tx.CommitAsync(ct); }
        return (ok, todo.Count - ok);
    }
    async Task<JsonDocument> MadeAsync(string rid, CancellationToken ct) { await using var c = new NpgsqlConnection(_conn); await c.OpenAsync(ct); await using var q = new NpgsqlCommand("select made::text from mirror.offw_q where rid = $1::uuid", c); q.Parameters.AddWithValue(rid); return JsonDocument.Parse((string)(await q.ExecuteScalarAsync(ct))!); }
    static IEnumerable<(string, JsonElement)> Rows(JsonElement made) => made.EnumerateArray().Select(m => (m.GetProperty("t").GetString()!, m.GetProperty("a"))).ToList();
    static async Task Exec(NpgsqlConnection c, NpgsqlTransaction tx, string sql, CancellationToken ct = default) { await using var cmd = new NpgsqlCommand(sql, c, tx); await cmd.ExecuteNonQueryAsync(ct); }
}
