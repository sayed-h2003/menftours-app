// Smart Manager Local Mirror — تشغيل المزامنة السحابية كاملة: مخطط (مرة) ⇒ بذرة (بميزانية) ⇒ فرق الأيام ⇒ بصمات ساخنة
using System.Text.Json;
using Npgsql;

namespace Mirror;

public sealed class CloudSync
{
    readonly MirrorConfig _cfg; readonly LocalSecrets _sec; readonly Action<string> _log; readonly string _conn;
    public CloudSync(MirrorConfig cfg, LocalSecrets sec, Action<string> log) { _cfg = cfg; _sec = sec; _log = log; _conn = DeltaSync.Conn(cfg, sec); }

    public static bool Configured(MirrorConfig cfg, LocalSecrets sec) => (cfg.CloudUrl.Length > 0 || cfg.CloudRestUrl.Length > 0) && cfg.CloudAnon.Length > 0 && sec.CloudReady;

    async Task<string?> StateAsync(string k) { await using var c = new NpgsqlConnection(_conn); await c.OpenAsync(); await using var cmd = new NpgsqlCommand("select v::text from mirror.state where k = $1", c); cmd.Parameters.AddWithValue(k); return await cmd.ExecuteScalarAsync() as string; }
    async Task SetStateAsync(string k, object v) { await using var c = new NpgsqlConnection(_conn); await c.OpenAsync(); await using var cmd = new NpgsqlCommand("insert into mirror.state (k, v, at) values ($1, $2::jsonb, now()) on conflict (k) do update set v = excluded.v, at = now()", c); cmd.Parameters.AddWithValue(k); cmd.Parameters.AddWithValue(JsonSerializer.Serialize(v)); await cmd.ExecuteNonQueryAsync(); }

    public sealed record Result(bool SchemaDone, int SeedRows, int SeedTablesLeft, int Days, int Calls, string? Error, SchemaSync.Result? Schema = null);

    /// <summary>المزامنة الكاملة (ليلية أو يدوية). secretsSave = حفظ التوكن المتجدد.</summary>
    public async Task<Result> RunAsync(Action secretsSave, bool withSchema = true, bool withSeed = true, bool withDays = true, int? seedBudget = null, CancellationToken ct = default, string cloudVer = "", bool forceSchemaSync = false)
    {
        using var api = new CloudApi(_cfg);
        var auth = new MirrorAuth(api, _sec, secretsSave, _log);
        var src = new CloudDeltaSource(api, auth, _log);
        bool schemaDone = false; int seedRows = 0, left = 0, days = 0; SchemaSync.Result? ss = null; var rightsDone = false; var seedErr = new List<string>();
        try
        {
            if (withSchema && _cfg.SchemaFromCloud && await StateAsync("schema_seed") == null)
            {
                var r = await new SchemaSeed(_conn, _log).PullAndApplyAsync(src, ct, Path.Combine(_cfg.BaseDir, "data", "schema_seed.sql"));
                await SetStateAsync("schema_seed", new { at = DateTime.UtcNow, ok = r.Ok, failed = r.Failed, left = r.Failures.Take(50) });
                await MarkMigrationsAppliedAsync();
                await new SchemaSync(_conn, _log).RunAsync(src, ct, hashesOnly: true);   // بصمات البذرة ⇒ التطابق الليلي يطبّق المتغيّر بس
                await SetStateAsync("schema_sync", new { at = DateTime.UtcNow, ver = cloudVer });
                schemaDone = true;
            }
            rightsDone = await PullRightsAsync(src, ct);   // (0.2.3) قبل البيانات: لو البذرة أو الفرق وقفوا، الصلاحيات تكون وصلت والشاشات تفتح باللي موجود
            var tables = await src.SeedTablesAsync(ct);
            if (await StateAsync("sync_cursor") == null && src.AsOf is DateOnly asOf)
            {
                // أول مرة: المؤشر = ليلة البذرة (الحالة المفتوحة في bak.ver = نهاية الليلة دي) ⇒ الفرق يبدأ من اليوم اللي بعدها
                await SetStateAsync("sync_cursor", new { day = asOf.ToString("yyyy-MM-dd"), at = DateTime.UtcNow, seed = true });
                _log("بداية المزامنة: البذرة كما في ليلة " + asOf.ToString("yyyy-MM-dd"));
            }
            if (withSeed)
            {
                var ds = new DeltaSync(_conn, _cfg.ExcludeTables, _log); var budget = seedBudget ?? _cfg.SeedRowsPerRun;
                foreach (var t in tables)
                {
                    ct.ThrowIfCancellationRequested();
                    if (_cfg.ExcludeTables.Contains(t)) continue;
                    var st = await StateAsync("seed:" + t);
                    if (st != null && st.Contains("\"done\":true")) continue;
                    if (budget - seedRows <= 0) { left++; continue; }
                    try { var (n, done) = await ds.SeedTableAsync(src, t, Math.Max(1, budget - seedRows), 500, ct); seedRows += n; if (!done) left++; }
                    catch (PostgresException e) { left++; seedErr.Add(t + ": " + e.SqlState + " " + e.MessageText); _log("بذرة " + t + " وقفت (نكمل الباقي): " + e.SqlState + " " + e.MessageText); }   // جدول واحد ما يوقفش الباقي — والفرق اليومي يفضل مستني لحد ما يخلص
                }
                if (left > 0) _log($"البذرة: {seedRows} صف في الجولة دي · {left} جدول لسه (تكمل في المزامنة الجاية)");
            }
            if (withDays && left == 0)
            {
                var ds = new DeltaSync(_conn, _cfg.ExcludeTables, _log);
                var res = await ds.CatchUpAsync(src, DateOnly.FromDateTime(Scheduler.NowCairo()), null, ct);
                days = res.Count;
            }
            else if (withDays) _log("الفرق اليومي مستني البذرة تخلص الأول");
            // تطابق المخطط من كتالوج السحابة (بدل ملفات SQL): لما الإصدار يتغيّر أو كل 7 أيام أو يدوياً
            if (!schemaDone && withSchema && await SchemaSyncDueAsync(cloudVer, forceSchemaSync))
            {
                ss = await new SchemaSync(_conn, _log).RunAsync(src, ct);
                rightsDone = await PullRightsAsync(src, ct);
                await SetStateAsync("schema_sync", new { at = DateTime.UtcNow, ver = cloudVer, changed = ss.Changed, failed = ss.Failed, failures = ss.Failures.Take(20) });
            }
            if (!rightsDone) await PullRightsAsync(src, ct);   // كل مزامنة (نداء واحد): صلاحية اتسحبت أونلاين ما تفضلش مفتوحة هنا لحد تطابق البنية
            await DbInit.EnsureLocalAsync(_cfg, _sec);
            return new Result(schemaDone, seedRows, left, days, src.Calls, seedErr.Count == 0 ? null : $"{seedErr.Count} جدول ما اتنقلش: " + string.Join(" · ", seedErr.Take(3)), ss);
        }
        catch (Exception e)
        {
            _log("المزامنة السحابية: " + e.Message);
            if (!rightsDone && e is PostgresException) try { await PullRightsAsync(src, ct); } catch (Exception e3) { _log("صلاحيات السحابة: " + e3.Message); }
            try { await DbInit.EnsureLocalAsync(_cfg, _sec); } catch (Exception e2) { _log("قفل الصلاحيات: " + e2.Message); }   // وقفت في النص ⇒ اللي اتعمل ياخد نفس القفل
            return new Result(schemaDone, seedRows, left, days, src.Calls, e.Message, ss);
        }
    }

    /// <summary>صلاحيات الدوال والجداول الحقيقية (mirror_schema نوع acl) ⇒ mirror.acl. السحابة ما تعرفش النوع ده (22023) أو ردّت فاضي ⇒ اللي عندنا بيفضل، ولو مفيش: كل حاجة بعد الدخول مقفولة.</summary>
    public async Task<bool> PullRightsAsync(CloudDeltaSource src, CancellationToken ct)
    {
        List<(string n, string d)> items;
        try { items = await src.SchemaAsync("acl", ct, 1000); } catch (CloudApiException e) when (e.Code == "22023") { items = new(); }
        if (items.Count == 0) { _log("⚠ السحابة لسه ما بتبعتش صلاحيات الدوال — الافتراضي المنع: الدخول شغال والشاشات مقفولة لحد ما تتضاف"); return false; }
        await using var c = new NpgsqlConnection(_conn); await c.OpenAsync(ct); await using var tx = await c.BeginTransactionAsync(ct);
        await using (var cmd = new NpgsqlCommand("create schema if not exists mirror; create table if not exists mirror.acl (obj text primary key, priv jsonb not null); delete from mirror.acl;", c, tx)) await cmd.ExecuteNonQueryAsync(ct);
        await using (var cmd = new NpgsqlCommand("insert into mirror.acl (obj, priv) select o, p::jsonb from unnest($1::text[], $2::text[]) x (o, p) on conflict (obj) do nothing", c, tx)) { cmd.Parameters.AddWithValue(items.Select(i => i.n).ToArray()); cmd.Parameters.AddWithValue(items.Select(i => i.d).ToArray()); await cmd.ExecuteNonQueryAsync(ct); }
        await tx.CommitAsync(ct); _log($"صلاحيات السحابة: {items.Count} دالة وجدول"); return true;
    }

    async Task<bool> SchemaSyncDueAsync(string cloudVer, bool force)
    {
        if (force) return true;
        var st = await StateAsync("schema_sync"); if (st == null) return true;
        using var j = JsonDocument.Parse(st); var r = j.RootElement;
        var at = r.TryGetProperty("at", out var a) && a.TryGetDateTime(out var dt) ? dt : DateTime.MinValue;
        var ver = r.TryGetProperty("ver", out var v) ? v.GetString() ?? "" : "";
        if (r.TryGetProperty("failed", out var f) && f.ValueKind == JsonValueKind.Number && f.GetInt32() > 0) return true;   // فيه فاشل ⇒ نعيد كل ليلة
        return (cloudVer.Length > 0 && ver != cloudVer) || (DateTime.UtcNow - at).TotalDays >= 7;
    }

    /// <summary>بعد سحب المخطط كامل من السحابة: كل ملفات supabase الموجودة تتعلّم «مطبّقة» علشان replay ما يعيدهاش فوق المخطط.</summary>
    async Task MarkMigrationsAppliedAsync()
    {
        var dir = _cfg.MigrationsDirR; if (!Directory.Exists(dir)) return;
        var files = Directory.GetFiles(dir, "*.sql").Select(Path.GetFileName).Where(f => f != null && System.Text.RegularExpressions.Regex.IsMatch(f, "^[0-9]")).OrderBy(f => f, StringComparer.Ordinal).ToList();
        await using var c = new NpgsqlConnection(_conn); await c.OpenAsync();
        await using var cmd = new NpgsqlCommand("insert into mirror.applied (file, ms, ok, err, mode) select f, 0, true, null, 'seed' from unnest($1::text[]) f on conflict (file) do update set ok = true, err = null, mode = 'seed' where not mirror.applied.ok", c);
        cmd.Parameters.AddWithValue(files.ToArray()!); var n = await cmd.ExecuteNonQueryAsync();
        _log($"ملفات الترحيل: {files.Count} اتعلّمت مطبّقة من المخطط السحابي ({n} صف)");
    }

    /// <summary>التحديث الساخن: بصمات data_versions — {same} غالباً؛ لو اتغيّرت: تحديث data_versions المحلي وتسجيل المجموعات.</summary>
    public async Task<string[]?> HotAsync(Action secretsSave, CancellationToken ct = default)
    {
        using var api = new CloudApi(_cfg); var auth = new MirrorAuth(api, _sec, secretsSave, _log); var src = new CloudDeltaSource(api, auth, _log);
        var known = new Dictionary<string, string>(StringComparer.Ordinal);
        await using (var c = new NpgsqlConnection(_conn))
        {
            await c.OpenAsync(ct);
            await using var cmd = new NpgsqlCommand("select group_name, coalesce(token, '') from data_versions", c);
            await using var r = await cmd.ExecuteReaderAsync(ct); while (await r.ReadAsync(ct)) known[r.GetString(0)] = r.GetString(1);
        }
        var res = await src.HotAsync(known, ct);
        if (res == null) return null;
        var (ver, changed) = res.Value;
        await using (var c = new NpgsqlConnection(_conn))
        {
            await c.OpenAsync(ct);
            await using var tx = await c.BeginTransactionAsync(ct);
            await using (var s = new NpgsqlCommand("set local session_replication_role = replica", c, tx)) await s.ExecuteNonQueryAsync(ct);
            foreach (var kv in ver)
            {
                await using var up = new NpgsqlCommand("insert into data_versions (group_name, token, updated_at) values ($1, $2, now()) on conflict (group_name) do update set token = excluded.token, updated_at = now() where data_versions.token is distinct from excluded.token", c, tx);
                up.Parameters.AddWithValue(kv.Key); up.Parameters.AddWithValue(kv.Value); await up.ExecuteNonQueryAsync(ct);
            }
            await using (var st = new NpgsqlCommand("insert into mirror.state (k, v, at) values ('hot_changed', $1::jsonb, now()) on conflict (k) do update set v = excluded.v, at = now()", c, tx)) { st.Parameters.AddWithValue(JsonSerializer.Serialize(new { at = DateTime.UtcNow, changed })); await st.ExecuteNonQueryAsync(ct); }
            await tx.CommitAsync(ct);
        }
        _log("تحديث ساخن: اتغيّر في السحابة — " + string.Join("، ", changed) + " (الصفوف بتتزامن ليلياً)");
        return changed;
    }
}

/// <summary>بذرة المخطط: DDL من pg_catalog السحابي (mirror_schema) ⇒ data/schema_seed.sql ⇒ تطبيق متسامح بجولات (الاعتماديات بتتحل بالتكرار).</summary>
public sealed class SchemaSeed
{
    readonly string _conn; readonly Action<string> _log;
    public static readonly string[] Kinds = { "ext", "types", "seq", "tables", "idx", "fn", "views", "fk", "trg", "pol" };
    public SchemaSeed(string conn, Action<string> log) { _conn = conn; _log = log; }
    public sealed record Result(int Ok, int Failed, List<string> Failures);

    public async Task<Result> PullAndApplyAsync(CloudDeltaSource src, CancellationToken ct, string? saveTo = null)
    {
        var all = new List<(string kind, string n, string d)>();
        foreach (var k in Kinds) { var items = await src.SchemaAsync(k, ct); all.AddRange(items.Select(i => (k, i.n, i.d))); _log($"مخطط {k}: {items.Count}"); }
        if (saveTo != null) { Directory.CreateDirectory(Path.GetDirectoryName(saveTo)!); await File.WriteAllTextAsync(saveTo, string.Join("\n\n", all.Select(x => $"-- {x.kind} {x.n}\n{x.d}")), ct); }
        return await ApplyAsync(all, ct);
    }

    public async Task<Result> ApplyAsync(List<(string kind, string n, string d)> items, CancellationToken ct)
    {
        // نفس تطبيق التطابق الليلي: لو القاعدة كان عليها بنية قديمة (ملفات sql\) الأعمدة الناقصة بتتضاف بدل ما «if not exists» يعدّيها
        var (ok, errs) = await new SchemaSync(_conn, _log).ApplyAsync(items, ct);
        var fails = errs.Select(e => e.Key.Replace("|", " ") + ": " + e.Value).ToList();
        _log($"بذرة المخطط: {ok} عنصر اتطبّق · {fails.Count} فشل" + (fails.Count > 0 ? " — " + string.Join(" · ", fails.Take(5)) : ""));
        return new Result(ok, fails.Count, fails);
    }
}
