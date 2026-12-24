// Smart Manager Local Mirror — التطابق التلقائي مع النسخة الأونلاين (المعلم 3):
//   1) الواجهة: لما رقم إصدار السحابة (app?v=1) يختلف عن index_web.html المحلي ⇒ نسحب الصفحة من دالة Edge «app»، نشيل حقنة __SUPA_PUB/__AS_EXEC__ (البوابة بتحقن بتاعتها)، نتأكد من رقم الإصدار، ونبدّل الملف ذرّياً (+ .prev).
//   2) القاعدة: التطابق بيتم من كتالوج السحابة نفسه (mirror_schema، نفس اللي البذرة بتستخدمه) عبر SchemaSync تحت:
//      بصمة md5 لكل عنصر (kind|name) محفوظة في mirror.state('schema_hash') ⇒ بنطبّق المتغيّر/الجديد بس: دوال/عروض create or replace · جداول/أعمدة/فهارس/قيود/سياسات/تريجرز إضافة الناقص · **ما بنحذفش حاجة أبداً** (اللي اختفى من السحابة بيتسجّل بس).
//      بيتعمل بعد المزامنة الليلية لما إصدار السحابة يتغيّر أو كل 7 أيام (أو يدوياً) — علشان ما نسحبش ≈4 MB كل ليلة.
//   3) sql\ المحلي فضل وضعاً يدوياً اختيارياً: أي ملف NNN_*.sql المالك ينسخه هناك بيتطبّق بـ DbInit.ApplyNewAsync (الشيمات) ويتسجّل في mirror.applied.
using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Npgsql;

namespace Mirror;

public sealed record UpdateResult(bool HtmlChanged, string HtmlVer, int SqlAdded, int SqlOk, int SqlFailed, List<string> Failures, string Note);   // Sql* = ملفات sql\ اليدوية

public sealed class UpdateService : IDisposable
{
    readonly MirrorConfig _cfg; readonly Action<string> _log; readonly HttpClient _http; readonly string? _conn;
    public UpdateService(MirrorConfig cfg, Action<string> log, string? conn = null, HttpMessageHandler? handler = null)
    {
        _cfg = cfg; _log = log; _conn = conn;
        _http = handler == null ? new HttpClient(new HttpClientHandler { AutomaticDecompression = DecompressionMethods.All }) : new HttpClient(handler, true);
        _http.Timeout = TimeSpan.FromSeconds(120);
        _http.DefaultRequestHeaders.UserAgent.ParseAdd("SmartManagerMirror/" + MirrorConfig.Version);
    }

    // ── الواجهة ──
    public static string? VersionOf(string html) { var m = Regex.Match(html, "var (?:CLIENT_)?APP_VERSION = \"([0-9.]+)\""); return m.Success ? m.Groups[1].Value : null; }
    /// <summary>شيل حقنة دالة app (سكربت قبل أول &lt;title&gt; فيه window.__SUPA_PUB) — البوابة المحلية بتحقن نسختها.</summary>
    public static string StripInjection(string html) => Regex.Replace(html, "<script>window\\.__SUPA_PUB=.*?</script>(?=<title>)", "", RegexOptions.Singleline);
    public static int CompareVer(string a, string b)
    {
        var pa = a.Split('.').Select(x => int.TryParse(x, out var i) ? i : 0).ToArray(); var pb = b.Split('.').Select(x => int.TryParse(x, out var i) ? i : 0).ToArray();
        for (int i = 0; i < Math.Max(pa.Length, pb.Length); i++) { var c = (i < pa.Length ? pa[i] : 0).CompareTo(i < pb.Length ? pb[i] : 0); if (c != 0) return c; }
        return 0;
    }
    public string LocalHtmlVersion() { try { return File.Exists(_cfg.AppHtmlR) ? VersionOf(File.ReadAllText(_cfg.AppHtmlR)) ?? "" : ""; } catch { return ""; } }

    /// <summary>لو إصدار السحابة أحدث من المحلي: تنزيل الصفحة والتبديل. بيرجع (اتغيّر؟, الإصدار الحالي, ملاحظة).</summary>
    public async Task<(bool changed, string ver, string note)> UpdateHtmlAsync(string cloudVer, CancellationToken ct = default)
    {
        var local = LocalHtmlVersion();
        if (string.IsNullOrEmpty(cloudVer) || _cfg.CloudUrl.Length == 0) return (false, local, "");
        if (local.Length > 0 && CompareVer(cloudVer, local) <= 0) return (false, local, "");
        string html;
        try
        {
            using var r = await _http.GetAsync(_cfg.CloudUrl.TrimEnd('/') + "/functions/v1/app", ct);
            if (!r.IsSuccessStatusCode) return (false, local, "تنزيل الواجهة: HTTP " + (int)r.StatusCode);
            html = await r.Content.ReadAsStringAsync(ct);
        }
        catch (Exception e) { return (false, local, "تنزيل الواجهة: " + e.Message); }
        var got = VersionOf(html);
        if (got == null || html.Length < 100000 || !html.Contains("</html>")) return (false, local, "الواجهة اللي اتنزّلت مش كاملة");
        if (CompareVer(got, cloudVer) < 0) return (false, local, $"الواجهة اللي اتنزّلت {got} أقدم من المعلن {cloudVer} — نحاول بعدين");
        html = StripInjection(html);
        var path = _cfg.AppHtmlR; Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        var tmp = path + ".tmp"; await File.WriteAllTextAsync(tmp, html, ct);
        if (File.Exists(path)) File.Copy(path, path + ".prev", true);
        File.Move(tmp, path, true);
        _log($"الواجهة اتحدّثت {(local.Length > 0 ? local + " ⇒ " : "")}{got} ({html.Length / 1024} KB) — النسخة السابقة في index_web.html.prev");
        return (true, got, "");
    }

    /// <summary>ملفات sql\ اليدوية اللي لسه ما اتطبّقتش (المالك نسخها بإيده) — من غير قاعدة: 0.</summary>
    public async Task<int> PendingManualSqlAsync(string conn)
    {
        var dir = _cfg.MigrationsDirR; if (!Directory.Exists(dir)) return 0;
        var files = Directory.GetFiles(dir, "*.sql").Select(Path.GetFileName).Where(f => f != null && Regex.IsMatch(f, "^[0-9]")).Select(f => f!).ToHashSet(StringComparer.Ordinal);
        if (files.Count == 0) return 0;
        await using var c = new NpgsqlConnection(conn); await c.OpenAsync();
        await using var cmd = new NpgsqlCommand("select file from mirror.applied where ok", c);
        await using var r = await cmd.ExecuteReaderAsync(); while (await r.ReadAsync()) files.Remove(r.GetString(0));
        return files.Count;
    }

    /// <summary>الدورة: الواجهة (لو الإصدار اتغيّر) + ملفات sql\ اليدوية الجديدة (لو فيه) ⇒ mirror.state('update_last'). تطابق القاعدة من الكتالوج في SchemaSync (CloudSync).</summary>
    public async Task<UpdateResult> RunAsync(DbInit init, string cloudVer, CancellationToken ct = default)
    {
        var (changed, ver, note) = await UpdateHtmlAsync(cloudVer, ct);
        int pending = _conn != null ? await PendingManualSqlAsync(_conn) : 0, ok = 0, fail = 0; var fails = new List<string>();
        // السحابة متضبّطة ⇒ البنية والبيانات جاية منها (SchemaSync + المزامنة)؛ إعادة ملف ترحيل قديم فوقها ممكن تكتب بيانات غلط
        if (pending > 0 && _cfg.CloudUrl.Length > 0) pending = 0;
        if (pending > 0)
        {
            _log($"ملفات SQL يدوية في sql\\: {pending} جديدة — بتتطبّق بالشيمات");
            var r = await init.ApplyNewAsync(new Progress<string>(_log));
            ok = r.Ok; fail = r.Failed; fails = r.Failures.Select(f => f.File + ": " + f.Err).ToList();
        }
        var res = new UpdateResult(changed, ver, pending, ok, fail, fails, note);
        if (_conn != null) { try { await SaveStateAsync(res); } catch (Exception e) { _log("حفظ حالة التحديث: " + e.Message); } }
        return res;
    }
    async Task SaveStateAsync(UpdateResult r)
    {
        await using var c = new NpgsqlConnection(_conn); await c.OpenAsync();
        await using var cmd = new NpgsqlCommand("insert into mirror.state (k, v, at) values ('update_last', $1::jsonb, now()) on conflict (k) do update set v = excluded.v, at = now()", c);
        cmd.Parameters.AddWithValue(JsonSerializer.Serialize(new { at = DateTime.UtcNow, html = r.HtmlVer, htmlChanged = r.HtmlChanged, sqlAdded = r.SqlAdded, sqlOk = r.SqlOk, sqlFailed = r.SqlFailed, failures = r.Failures.Take(20), note = r.Note }));
        await cmd.ExecuteNonQueryAsync();
    }
    /// <summary>ملفات الترحيل الفاشلة في القاعدة المحلية (لبطاقة الحالة).</summary>
    public static async Task<(int failed, List<string> files)> FailedMigrationsAsync(string conn)
    {
        await using var c = new NpgsqlConnection(conn); await c.OpenAsync();
        await using var cmd = new NpgsqlCommand("select file, coalesce(err, '') from mirror.applied where not ok order by file", c);
        var l = new List<string>(); await using var r = await cmd.ExecuteReaderAsync(); while (await r.ReadAsync()) l.Add(r.GetString(0) + (r.GetString(1).Length > 0 ? " — " + r.GetString(1)[..Math.Min(80, r.GetString(1).Length)] : ""));
        return (l.Count, l);
    }
    public void Dispose() => _http.Dispose();
}


/// <summary>تطابق مخطط القاعدة المحلية مع كتالوج السحابة (mirror_schema) — إضافة/تحديث بس، بدون حذف.</summary>
public sealed class SchemaSync
{
    readonly string _conn; readonly Action<string> _log;
    public SchemaSync(string conn, Action<string> log) { _conn = conn; _log = log; }
    public sealed record Result(int Fetched, int Changed, int Applied, int Failed, int Gone, List<string> Failures);

    public static string Md5(string s) => Convert.ToHexString(MD5.HashData(Encoding.UTF8.GetBytes(s))).ToLowerInvariant();
    static readonly Regex ColRx = new(@"^(""(?:[^""]|"""")*""|[A-Za-z_][A-Za-z0-9_$]*)\s+(.+)$", RegexOptions.Singleline);
    /// <summary>أعمدة create table اللي السحابة بتولّدها: (اسم بدون اقتباس, التعريف) — الاسم بين `(\n  ` و`\n);` مفصول بـ `,\n  `.</summary>
    public static List<(string name, string def)> ParseColumns(string tableDdl)
    {
        var res = new List<(string, string)>();
        int a = tableDdl.IndexOf("(\n  ", StringComparison.Ordinal), b = tableDdl.IndexOf("\n);", StringComparison.Ordinal);
        if (a < 0 || b < a) return res;
        foreach (var part in tableDdl.Substring(a + 4, b - a - 4).Split(",\n  "))
        {
            var m = ColRx.Match(part.Trim()); if (!m.Success) continue;
            var name = m.Groups[1].Value; if (name.StartsWith('"')) name = name[1..^1].Replace("\"\"", "\"");
            res.Add((name, m.Groups[2].Value.Trim()));
        }
        return res;
    }
    public static string TableName(string tableDdl) { var m = Regex.Match(tableDdl, @"create table if not exists public\.(""(?:[^""]|"""")*""|[A-Za-z_][A-Za-z0-9_$]*)"); var n = m.Groups[1].Value; return n.StartsWith('"') ? n[1..^1].Replace("\"\"", "\"") : n; }
    static string Q(string ident) => "\"" + ident.Replace("\"", "\"\"") + "\"";

    /// <summary>بصمات آخر تطابق/بذرة (kind|name ⇒ md5).</summary>
    public async Task<Dictionary<string, string>> HashesAsync()
    {
        await using var c = new NpgsqlConnection(_conn); await c.OpenAsync();
        await using var cmd = new NpgsqlCommand("select v::text from mirror.state where k = 'schema_hash'", c);
        var j = await cmd.ExecuteScalarAsync() as string; var d = new Dictionary<string, string>(StringComparer.Ordinal);
        if (j != null) foreach (var kv in JsonDocument.Parse(j).RootElement.EnumerateObject()) d[kv.Name] = kv.Value.GetString() ?? "";
        return d;
    }
    public async Task SaveHashesAsync(Dictionary<string, string> h)
    {
        await using var c = new NpgsqlConnection(_conn); await c.OpenAsync();
        await using var cmd = new NpgsqlCommand("insert into mirror.state (k, v, at) values ('schema_hash', $1::jsonb, now()) on conflict (k) do update set v = excluded.v, at = now()", c);
        cmd.Parameters.AddWithValue(JsonSerializer.Serialize(h)); await cmd.ExecuteNonQueryAsync();
    }

    /// <summary>سحب الكتالوج كله ثم تطبيق المتغيّر/الجديد بس. firstTime = بعد البذرة مباشرة (كل حاجة «جديدة» ⇒ بس بنسجّل البصمات).</summary>
    public async Task<Result> RunAsync(CloudDeltaSource src, CancellationToken ct, bool hashesOnly = false)
    {
        var all = new List<(string kind, string n, string d)>();
        foreach (var k in SchemaSeed.Kinds) { var items = await src.SchemaAsync(k, ct); all.AddRange(items.Select(i => (k, i.n, i.d))); }
        var old = await HashesAsync(); var now = new Dictionary<string, string>(StringComparer.Ordinal);
        var changed = new List<(string kind, string n, string d)>();
        foreach (var it in all) { var key = it.kind + "|" + it.n; var h = Md5(it.d); now[key] = h; if (!old.TryGetValue(key, out var oh) || oh != h) changed.Add(it); }
        var gone = old.Keys.Where(k => !now.ContainsKey(k)).ToList();
        if (gone.Count > 0) _log($"تطابق المخطط: {gone.Count} عنصر اختفى من السحابة (ما بنحذفش محلياً): " + string.Join("، ", gone.Take(5)) + (gone.Count > 5 ? " …" : ""));
        foreach (var g in gone) now[g] = old[g];   // نحتفظ بالبصمة علشان ما نكرّرش التنبيه كـ«جديد» لو رجع
        if (hashesOnly || changed.Count == 0) { await SaveHashesAsync(now); _log(hashesOnly ? $"تطابق المخطط: البصمات اتسجّلت ({all.Count} عنصر)" : $"تطابق المخطط: مفيش تغيير ({all.Count} عنصر)"); return new Result(all.Count, 0, 0, 0, gone.Count, new()); }
        var (ok, fails) = await ApplyAsync(changed, ct);
        foreach (var f in fails.Keys) now.Remove(f);   // الفاشل يتعاد المحاولة الليلة الجاية
        await SaveHashesAsync(now);
        _log($"تطابق المخطط: {changed.Count} متغيّر من {all.Count} · اتطبّق {ok} · فشل {fails.Count}" + (fails.Count > 0 ? " — " + string.Join(" · ", fails.Take(3).Select(x => x.Key + ": " + x.Value)) : ""));
        return new Result(all.Count, changed.Count, ok, fails.Count, gone.Count, fails.Select(x => x.Key + ": " + x.Value).ToList());
    }

    /// <summary>تطبيق عناصر: الجداول = إضافة الأعمدة الناقصة + DDL (قيود/RLS idempotent) · الباقي DDL كما هو (كله create or replace / if not exists / do-if-not-exists) · جولات لحل الاعتماديات.</summary>
    public async Task<(int ok, Dictionary<string, string> fails)> ApplyAsync(List<(string kind, string n, string d)> items, CancellationToken ct)
    {
        await using var c = new NpgsqlConnection(_conn); await c.OpenAsync(ct);
        await using (var s = new NpgsqlCommand("set check_function_bodies = off; set search_path = public, extensions; set client_min_messages = warning; set lock_timeout = '20s';", c)) await s.ExecuteNonQueryAsync(ct);
        var pending = items.OrderBy(i => Array.IndexOf(SchemaSeed.Kinds, i.kind)).ToList(); var errs = new Dictionary<string, string>(); int ok = 0;
        for (int pass = 0; pass < 6 && pending.Count > 0; pass++)
        {
            var next = new List<(string, string, string)>();
            foreach (var it in pending)
            {
                ct.ThrowIfCancellationRequested(); var key = it.kind + "|" + it.n;
                try
                {
                    if (it.kind == "tables") await AddMissingColumnsAsync(c, it.d, ct);
                    await using var cmd = new NpgsqlCommand(it.d, c) { CommandTimeout = 120 }; await cmd.ExecuteNonQueryAsync(ct); ok++; errs.Remove(key);
                }
                catch (PostgresException e) { next.Add(it); errs[key] = e.MessageText; }
            }
            if (next.Count == pending.Count) { pending = next; break; }
            pending = next;
        }
        return (ok, pending.ToDictionary(p => p.kind + "|" + p.n, p => errs.TryGetValue(p.kind + "|" + p.n, out var m) ? m : ""));
    }

    async Task AddMissingColumnsAsync(NpgsqlConnection c, string ddl, CancellationToken ct)
    {
        var t = TableName(ddl); if (t.Length == 0) return;
        var have = new HashSet<string>(StringComparer.Ordinal);
        await using (var q = new NpgsqlCommand("select column_name from information_schema.columns where table_schema = 'public' and table_name = $1", c)) { q.Parameters.AddWithValue(t); await using var r = await q.ExecuteReaderAsync(ct); while (await r.ReadAsync(ct)) have.Add(r.GetString(0)); }
        if (have.Count == 0) return;   // الجدول مش موجود ⇒ create table if not exists هيعمله كامل
        foreach (var (name, def) in ParseColumns(ddl))
        {
            if (have.Contains(name)) continue;
            var sql = $"alter table public.{Q(t)} add column if not exists {Q(name)} {def}";
            try { await using var a = new NpgsqlCommand(sql, c); await a.ExecuteNonQueryAsync(ct); _log($"عمود جديد: {t}.{name}"); }
            catch (PostgresException e) when (def.Contains(" not null") && e.SqlState == "23502")
            {   // صفوف موجودة وعمود not null من غير default ⇒ نضيفه nullable ونسجّل
                await using var a2 = new NpgsqlCommand(sql.Replace(" not null", ""), c); await a2.ExecuteNonQueryAsync(ct); _log($"عمود جديد (nullable محلياً لوجود صفوف): {t}.{name}");
            }
        }
    }
}
