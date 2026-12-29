// Smart Manager Local Mirror — تشغيل المزامنة السحابية كاملة: مخطط (مرة) ⇒ بذرة (بميزانية) ⇒ فرق الأيام ⇒ بصمات ساخنة
using System.Text.Json;
using Npgsql;

namespace Mirror;

public sealed class CloudSync
{
    readonly MirrorConfig _cfg; readonly LocalSecrets _sec; readonly Action<string> _log; readonly string _conn;
    public CloudSync(MirrorConfig cfg, LocalSecrets sec, Action<string> log) { _cfg = cfg; _sec = sec; _log = log; _conn = DeltaSync.Conn(cfg, sec); }

    /// <summary>للاختبار: قاعدة وسحابة من بره.</summary>
    public CloudSync(MirrorConfig cfg, LocalSecrets sec, Action<string> log, string conn, Func<CloudApi> api) { _cfg = cfg; _sec = sec; _log = log; _conn = conn; _api = api; _test = true; }
    readonly Func<CloudApi>? _api; readonly bool _test; CloudApi Api() => _api?.Invoke() ?? new CloudApi(_cfg);
    CloudDeltaSource Source(CloudApi api, Action save) => Source(api, new MirrorAuth(api, _sec, save, _log));
    CloudDeltaSource Source(CloudApi api, MirrorAuth auth) => new(api, auth, _log) { RetryBaseMs = _test ? 1 : 3000 };

    public static bool Configured(MirrorConfig cfg, LocalSecrets sec) => (cfg.CloudUrl.Length > 0 || cfg.CloudRestUrl.Length > 0) && cfg.CloudAnon.Length > 0 && sec.CloudReady;

    async Task<string?> StateAsync(string k) { await using var c = new NpgsqlConnection(_conn); await c.OpenAsync(); await using var cmd = new NpgsqlCommand("select v::text from mirror.state where k = $1", c); cmd.Parameters.AddWithValue(k); return await cmd.ExecuteScalarAsync() as string; }
    async Task SetStateAsync(string k, object v) { await using var c = new NpgsqlConnection(_conn); await c.OpenAsync(); await using var cmd = new NpgsqlCommand("insert into mirror.state (k, v, at) values ($1, $2::jsonb, now()) on conflict (k) do update set v = excluded.v, at = now()", c); cmd.Parameters.AddWithValue(k); cmd.Parameters.AddWithValue(JsonSerializer.Serialize(v)); await cmd.ExecuteNonQueryAsync(); }

    public sealed record Result(bool SchemaDone, int SeedRows, int SeedTablesLeft, int Days, int Calls, string? Error, SchemaSync.Result? Schema = null);

    /// <summary>المزامنة الكاملة (ليلية أو يدوية). secretsSave = حفظ التوكن المتجدد.</summary>
    public async Task<Result> RunAsync(Action secretsSave, bool withSchema = true, bool withSeed = true, bool withDays = true, int? seedBudget = null, CancellationToken ct = default, string cloudVer = "", bool forceSchemaSync = false)
    {
        using var api = Api();
        var auth = new MirrorAuth(api, _sec, secretsSave, _log);
        var src = Source(api, auth);
        if (withSchema && (await Offw.DirtyAsync(_conn, ct)).Count > 0) { withSchema = false; _log("تطابق البنية مستني رفع الأوراق المسجّلة أوفلاين"); }   // تغيير أعمدة تحت أوراق معلّقة ممكن يكسر رجوعها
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
            // تطابق المخطط من كتالوج السحابة (بدل ملفات SQL): لما الإصدار يتغيّر أو كل 7 أيام أو يدوياً — (0.2.5) قبل البيانات علشان العمود الجديد يستقبل بياناته، ومهلة السحابة هنا ما توقفش البيانات
            if (!schemaDone && withSchema && await SchemaSyncDueAsync(cloudVer, forceSchemaSync))
                try
                {
                    ss = await new SchemaSync(_conn, _log).RunAsync(src, ct);
                    rightsDone = await PullRightsAsync(src, ct);
                    await SetStateAsync("schema_sync", new { at = DateTime.UtcNow, ver = cloudVer, changed = ss.Changed, failed = ss.Failed, failures = ss.Failures.Take(20) });
                }
                catch (CloudApiException e) { _log("تطابق المخطط اتأجّل للمزامنة الجاية: " + e.Message); }
            var tables = await TablesAsync(src, ct);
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
                    var (sdone, sv) = SeedState(await StateAsync("seed:" + t));
                    if (sdone && sv >= 2) continue;
                    if (sdone)   // اتعلّم «خلص» بنسخة أقدم من 0.2.5 (كانت بتقف عند صفحة مقصوصة) ⇒ بنعدّ: ناقص ⇒ من الأول
                    {
                        var have = (await ds.LocalCountsAsync(new[] { t }, ct))[t];
                        if (have < 0 || (src.Counts.TryGetValue(t, out var want) && have >= want)) { await SetStateAsync("seed:" + t, new { k = "\uffff", done = true, v = 2, at = DateTime.UtcNow }); continue; }
                        _log($"بذرة {t}: ناقصة من نسخة قديمة ({have}) — بتتكمّل"); await ds.ResetSeedAsync(t, false, ct);
                    }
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
                await VerifyAsync(src, ds, ct);
                if (seedErr.Count == 0 && !_test) await Offw.Create(_cfg, _sec, _log).ReapplyAsync(ct);   // أوراق رجعت من السجل بعد استرجاع نسخة ⇒ تتطبّق على البيانات المحدّثة
            }
            else if (withDays) _log("الفرق اليومي مستني البذرة تخلص الأول");
            if (withDays && !_cfg.LiveRefresh) { var x = await ExtraAsync(src, true, ct); if (x > 0) _log($"جداول الشاشات: {x} اتحدّث"); }   // التحديث المستمر مقفول ⇒ مع كل مزامنة
            if (!rightsDone) await PullRightsAsync(src, ct);   // كل مزامنة (نداء واحد): صلاحية اتسحبت أونلاين ما تفضلش مفتوحة هنا لحد تطابق البنية
            if (!_test) await DbInit.EnsureLocalAsync(_cfg, _sec);
            if (withDays && left == 0 && seedErr.Count == 0)   // (906) بعد ما البيانات اكتملت: أرشيف الفترات الأقدم + تأكيدها للسحابة — فشله ما يوقفش المزامنة
                try
                {
                    if (_cfg.LiveRefresh) await ExtraAsync(src, true, ct);   // PDF الإقرارات والمرفوعات والمرتبات بتيجي من هنا بس ⇒ لازم تكون وصلت قبل ما الأرشيف يتحسب
                    var arc = new ArchiveService(_cfg, _conn, _log); var a1 = await arc.RunAsync((fn, a) => src.CallAsync(fn, a, ct), ct);
                    if (a1 is { Off: false, Err: "" } && a1.Periods.Any(p => !p.Ok)) { await ExtraAsync(src, true, ct); await arc.RunAsync((fn, a) => src.CallAsync(fn, a, ct), ct); }   // حاجة اتغيّرت في السحابة وسط الحساب ⇒ محاولة تانية واحدة قبل ما المدير يشوف «فشل»
                }
                catch (Exception e) when (!ct.IsCancellationRequested) { _log("أرشيف الإقرارات والفواتير اتأجّل: " + (e is PostgresException p ? p.SqlState : e.GetType().Name)); }   // من غير نص الخطأ: ممكن يكون فيه صف كامل
            if (!_test && left == 0 && seedErr.Count == 0) try { await new BackupService(_cfg, _sec, _log).CleanOnceAsync(); } catch (Exception e) { _log("النسخة النضيفة اتأجّلت: " + e.Message); }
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

    static (bool done, int v) SeedState(string? json)
    {
        if (json == null) return (false, 0);
        try { using var j = JsonDocument.Parse(json); var r = j.RootElement; return (r.TryGetProperty("done", out var d) && d.ValueKind == JsonValueKind.True, r.TryGetProperty("v", out var v) && v.ValueKind == JsonValueKind.Number ? v.GetInt32() : 1); } catch { return (false, 0); }
    }
    /// <summary>أسماء الجداول من السحابة. (0.2.5) لو العدّ هناك وقف بالمهلة بعد كل المحاولات وعندنا بداية مزامنة قبل كده ⇒ نفس قايمة المرة اللي فاتت (المزامنة تكمل من غير فحص التطابق).</summary>
    async Task<string[]> TablesAsync(CloudDeltaSource src, CancellationToken ct)
    {
        try { return await src.SeedTablesAsync(ct); }
        catch (CloudApiException e) when (e.Code == "57014")
        {
            if (await StateAsync("sync_cursor") == null) throw;
            var known = new List<string>(); await using var c = new NpgsqlConnection(_conn); await c.OpenAsync(ct);
            await using var cmd = new NpgsqlCommand("select substr(k, 6) from mirror.state where k like 'seed:%' order by 1", c); await using var rd = await cmd.ExecuteReaderAsync(ct);
            while (await rd.ReadAsync(ct)) known.Add(rd.GetString(0));
            if (known.Count == 0) throw;
            _log("قايمة الجداول: السحابة مشغولة — هنكمّل بقايمة المرة اللي فاتت (" + known.Count + ")"); return known.ToArray();
        }
    }

    // ── (0.2.5) فحص التطابق: عدد صفوف كل جدول على الجهاز مقابل آخر نسخة ليلية على السحابة ──
    public sealed record Diff(string Table, long Cloud, long Local);
    /// <summary>Stale = الجهاز لسه ما وصلش لنفس ليلة السحابة ⇒ الفروق ممكن تكون فرق الأيام بس.</summary>
    public sealed record Check(string AsOf, bool Stale, int Tables, long Rows, List<Diff> Bad, List<string> Missing, bool Live);
    async Task<Check?> VerifyAsync(CloudDeltaSource src, DeltaSync ds, CancellationToken ct)
    {
        if (await LiveCheckAsync(src, ds, ct) is Check lv) return lv;
        if (await LiveUsedAsync(ct) && await LiveOnAsync(src, ct)) return null;   // (0.4.6) الجهاز ماشي مع السحابة دقيقة بدقيقة ⇒ مقارنته بأعداد نسخة الليل بتطلّع فروق وهمية — نقول «جرّب بعد شوية» أحسن
        if (src.AsOf is not DateOnly asOf || src.Counts.Count == 0) return null;
        var want = src.Counts.Where(x => !_cfg.ExcludeTables.Contains(x.Key)).OrderBy(x => x.Key, StringComparer.Ordinal).ToList();
        var have = await ds.LocalCountsAsync(want.Select(x => x.Key), ct);
        var bad = want.Where(x => have[x.Key] >= 0 && have[x.Key] != x.Value).Select(x => new Diff(x.Key, x.Value, have[x.Key])).ToList();
        var held = await Offw.DirtyAsync(_conn, ct); bad.RemoveAll(b => held.Contains(b.Table));   // مختلف بسبب أوراق لسه ما اترفعتش — مش خطأ مزامنة
        var missing = want.Where(x => have[x.Key] < 0).Select(x => x.Key).ToList();   // جدول في النسخة الليلية وبنيته مش على الجهاز (اتمسح من السحابة أو لسه ما اتعملش) — بيتقال لوحده
        return await SaveCheckAsync(new Check("ليلة " + asOf.ToString("yyyy-MM-dd"), await ds.CursorAsync() != asOf, want.Count - missing.Count, have.Values.Where(x => x > 0).Sum(), bad, missing, false));
    }
    async Task<Check> SaveCheckAsync(Check res)
    {
        var (bad, missing) = (res.Bad, res.Missing);
        await SetStateAsync("verify", new { at = Scheduler.NowCairo().ToString("yyyy-MM-dd HH:mm"), as_of = res.AsOf, stale = res.Stale, tables = res.Tables, rows = res.Rows, missing = missing.Count, bad = bad.Count, list = bad.Take(50) });
        _log(bad.Count == 0 ? $"فحص التطابق ✓ {res.Tables} جدول · {res.Rows:N0} صف — زي السحابة {res.AsOf}" : $"فحص التطابق ⚠ {bad.Count} جدول مختلف من {res.Tables}: " + string.Join(" · ", bad.Take(5).Select(b => $"{b.Table} {b.Local}/{b.Cloud}")));
        if (missing.Count > 0) _log($"فحص التطابق: {missing.Count} جدول مش موجود على الجهاز: " + string.Join(" · ", missing.Take(8)));
        return res;
    }
    public async Task<Check?> CheckAsync(Action secretsSave, CancellationToken ct = default)
    {
        using var api = Api(); var src = Source(api, secretsSave);
        await src.SeedTablesAsync(ct); return await VerifyAsync(src, new DeltaSync(_conn, _cfg.ExcludeTables, _log), ct);
    }
    /// <summary>إصلاح الجداول المختلفة بس: الناقص يتكمّل · الزيادة يتفضّى ويتنقل من جديد — وبعدها فحص تاني.</summary>
    public async Task<Check?> RepairAsync(IEnumerable<Diff> bad, Action secretsSave, CancellationToken ct = default)
    {
        using var api = Api(); var src = Source(api, secretsSave);
        var held = await Offw.DirtyAsync(_conn, ct); bad = bad.Where(b => !held.Contains(b.Table)).ToList();
        var ds = new DeltaSync(_conn, _cfg.ExcludeTables, _log);
        if (await LiveOnAsync(src, ct))   // (0.3.0) التحديث المستمر شغال ⇒ مسح مؤشر الجدول المختلف بس، والدورة الجاية بتقارن مفاتيحه بالسحابة وتجيب الناقص وتشيل الزيادة
        {
            await using (var c = new NpgsqlConnection(_conn)) { await c.OpenAsync(ct); await using var cmd = new NpgsqlCommand("delete from mirror.state where k = any ($1)", c); cmd.Parameters.AddWithValue(bad.Select(b => "live:" + b.Table).ToArray()); await cmd.ExecuteNonQueryAsync(ct); }
            return await VerifyAsync(src, ds, ct);
        }
        foreach (var b in bad.Where(b => b.Local >= 0 && !_cfg.ExcludeTables.Contains(b.Table)))
        {
            await ds.ResetSeedAsync(b.Table, b.Local > b.Cloud, ct);
            while (!(await ds.SeedTableAsync(src, b.Table, 100000, 500, ct)).done) ct.ThrowIfCancellationRequested();
        }
        await src.SeedTablesAsync(ct); return await VerifyAsync(src, ds, ct);
    }

    // ── (0.3.0) التحديث كل دقيقة ──
    static bool NoLive(CloudApiException e) => e.Status == 404 || e.Code is "PGRST202" or "42883";   // ملف 782 لسه ما اتطبّقش على السحابة
    /// <summary>دورة واحدة. St = off لو السحابة ما عندهاش mirror_live أو المفتاح مقفول. Bytes = حجم الردود (سقف اليوم).</summary>
    public async Task<(LiveSync.Result r, long bytes)> LiveAsync(Action secretsSave, CancellationToken ct = default)
    {
        using var api = Api(); var src = Source(api, secretsSave);
        try { return (await LiveAsync(src, ct), api.BytesIn); } finally { LiveBytes = api.BytesIn; }
    }
    public long LiveBytes { get; private set; }   // حجم آخر دورة حتى لو فشلت (السقف اليومي)
    async Task<LiveSync.Result> LiveAsync(CloudDeltaSource src, CancellationToken ct)
    {
        var ls = new LiveSync(_conn, _cfg.ExcludeTables, _log); Task<JsonDocument> Rpc(string fn, object a) => src.CallAsync(fn, a, ct); LiveSync.Result r;
        try { r = await ls.RunAsync(Rpc, ct); } catch (CloudApiException e) when (NoLive(e)) { return new("off", 0, 0, 0, 0); }
        var x = r.St is "off" ? 0 : await ExtraAsync(src, r.St == "wait", ct);
        if (r.Tables + x > 0) try { await HotAsync(src, false, ct); } catch (Exception e) when (e is CloudApiException or HttpRequestException) { }   // بصمات الشاشات المفتوحة ⇒ بتعيد القراءة على الصفوف الجديدة
        return x > 0 ? r with { St = r.St == "same" ? "ok" : r.St, Tables = r.Tables + x } : r;
    }
    /// <summary>(809) شيتات العهد، و(tabs) جداول الشاشات اللي مش في النسخة الليلية لوحدها. السحابة قبل 809 ⇒ 0 من غير أي نداء تاني.</summary>
    async Task<int> ExtraAsync(CloudDeltaSource src, bool tabs, CancellationToken ct)
    {
        var ls = new LiveSync(_conn, _cfg.ExcludeTables, _log); Task<JsonDocument> Rpc(string fn, object a) => src.CallAsync(fn, a, ct);
        // تكملة فوق دورة ناجحة: أي فشل هنا بيتسجّل بس — ما يوقعش الدورة ولا يبطّأ الإيقاع، ويتعاد الدقيقة الجاية
        async Task<int> Try(string what, Func<Task<int>> f, Func<int> got)
        {
            try { return await f(); }
            catch (CloudApiException e) when (NoLive(e)) { return -1; }
            catch (Exception e) when (e is CloudApiException or PostgresException or HttpRequestException or InvalidOperationException or OffwHoldException || e is OperationCanceledException && !ct.IsCancellationRequested)
            { _log(what + ": " + (e is CloudApiException a ? a.Status + " " + a.Code : e is PostgresException p ? p.SqlState + " " + p.MessageText : e.GetType().Name) + " — يتعاد الدورة الجاية"); return got(); }
        }
        var n = await Try("شيتات العهد", () => ls.CsAsync(Rpc, ct), () => ls.CsDone); if (n < 0) return 0;
        return tabs ? n + Math.Max(0, await Try("جداول الشاشات", async () => (await ls.RunAsync(Rpc, ct, only: LiveSync.Extra)).Tables, () => 0)) : n;
    }
    async Task<bool> LiveUsedAsync(CancellationToken ct) { if (!_cfg.LiveRefresh) return false; await using var c = new NpgsqlConnection(_conn); await c.OpenAsync(ct); await using var q = new NpgsqlCommand("select exists (select 1 from mirror.state where k like 'live:%')", c); return await q.ExecuteScalarAsync(ct) is true; }
    async Task<bool> LiveOnAsync(CloudDeltaSource src, CancellationToken ct) => _cfg.LiveRefresh && await CountsAsync(src, Array.Empty<string>(), ct) != null;
    static async Task<Dictionary<string, long>?> CountsAsync(CloudDeltaSource src, string[]? only, CancellationToken ct)
    {
        var res = new Dictionary<string, long>(StringComparer.Ordinal); string after = "";
        try
        {
            while (true)
            {
                using var d = await src.CallAsync("mirror_live_counts", new { p_after = after, p_only = only }, ct); var r = d.RootElement;
                if (r.ValueKind != JsonValueKind.Object || !r.TryGetProperty("t", out var t)) return null;
                foreach (var p in t.EnumerateObject()) res[p.Name] = p.Value.GetInt64();
                if (!r.TryGetProperty("next", out var nx) || nx.ValueKind != JsonValueKind.String) return res;
                after = nx.GetString()!;
            }
        }
        catch (CloudApiException e) when (NoLive(e)) { return null; }
    }
    /// <summary>الفحص مقابل السحابة دلوقتي (مش نسخة الليلة): دورة تحديث ⇒ عدّ ⇒ المختلف بس يتراجع مرة كمان بعد 12 ث (إحصائيات السحابة بتتأخر ثواني).</summary>
    async Task<Check?> LiveCheckAsync(CloudDeltaSource src, DeltaSync ds, CancellationToken ct)
    {
        if (!_cfg.LiveRefresh || (await LiveAsync(src, ct)).St is "off" or "wait") return null;
        var want = await CountsAsync(src, null, ct); if (want == null) return null;
        foreach (var x in _cfg.ExcludeTables.Concat(await Offw.DirtyAsync(_conn, ct))) want.Remove(x);
        var have = await ds.LocalCountsAsync(want.Keys, ct); var bad = want.Keys.Where(t => have[t] >= 0 && have[t] != want[t]).ToArray();
        for (int i = 0; i < 2 && bad.Length > 0; i++)
        {
            await Task.Delay(_test ? 1200 : 12000, ct); await LiveAsync(src, ct);
            foreach (var kv in await CountsAsync(src, bad, ct) ?? new()) want[kv.Key] = kv.Value;
            foreach (var kv in await ds.LocalCountsAsync(bad, ct)) have[kv.Key] = kv.Value;
            bad = bad.Where(t => have[t] != want[t]).ToArray();
        }
        var missing = want.Keys.Where(t => have[t] < 0).OrderBy(t => t, StringComparer.Ordinal).ToList();
        return await SaveCheckAsync(new Check(Scheduler.NowCairo().ToString("yyyy-MM-dd HH:mm"), false, want.Count - missing.Count, have.Values.Where(x => x > 0).Sum(), bad.OrderBy(t => t, StringComparer.Ordinal).Select(t => new Diff(t, want[t], have[t])).ToList(), missing, true));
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
        using var api = Api(); var auth = new MirrorAuth(api, _sec, secretsSave, _log); return await HotAsync(new CloudDeltaSource(api, auth, _log), true, ct);
    }
    async Task<string[]?> HotAsync(CloudDeltaSource src, bool say, CancellationToken ct)
    {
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
        if (say) _log("تحديث ساخن: اتغيّر في السحابة — " + string.Join("، ", changed) + " (الصفوف بتتزامن ليلياً)");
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
