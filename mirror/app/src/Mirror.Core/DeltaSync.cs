// Smart Manager Local Mirror — المزامنة التزايدية من bak.delta(day)
//   شكل الرد: {"put":[{"t":"<tbl>","k":"<pk1|pk2…>","r":{<الصف to_jsonb>}}…], "end":[{"t":"…","k":"…"}…]}
//     put = نسخة الصف المفتوحة من اليوم ده (جديد أو اتغيّر) ⇒ upsert بالمفتاح الأساسي · end = نسخة اتقفلت اليوم ده (اتغيّرت أو اتحذفت):
//     لو مفيش put بنفس (t,k) ⇒ الصف اتحذف ⇒ delete. k = concat_ws('|', coalesce(pk::text,'')…) زي bak.one، ومن غير مفتاح أساسي: md5(to_jsonb)#n.
//   التطبيق في معاملة واحدة بـ session_replication_role = replica (التريجرات الـ100 ولا pg_net ما يتنفّذوش) + المؤشر في mirror.state('sync_cursor').
//   الجداول المستبعدة (القياس/الأداء + الأسرار + الطوابير) بتتعدّى وتتحسب skipped.
//   البذرة الأولى: SeedTableAsync — صفوف bak.ver المفتوحة لكل جدول صفحة صفحة (2000) بمؤشر 'seed:<tbl>' ⇒ تتقسم على كذا ليلة بميزانية حجم.
using System.Text;
using System.Text.Json;
using Npgsql;

namespace Mirror;

public interface IDeltaSource
{
    Task<JsonDocument> DeltaAsync(DateOnly day, CancellationToken ct);                                   // رد bak.delta(day)
    Task<JsonDocument> SeedPageAsync(string table, string afterKey, int limit, CancellationToken ct);  // [{"k":…,"r":{…}}…] من bak.ver المفتوحة مرتّبة بـ k
    /// <summary>(0.2.5) آخر SeedPageAsync وراها صفوف تانية؟ السحابة بتقصّ الصفحة عند ≈2 MB وبعد المهلة بنصغّرها ⇒ صفحة أصغر من المطلوب مش معناها إن الجدول خلص.</summary>
    bool SeedMore => false;
    Task<string[]> SeedTablesAsync(CancellationToken ct);                                             // أسماء الجداول اللي عندها نسخ مفتوحة في bak.ver
}

/// <summary>مصدر من ملفات JSON (اختبار / نسخة اتسحبت باليد): &lt;dir&gt;/delta_YYYY-MM-DD.json · seed_&lt;tbl&gt;.json</summary>
public sealed class FileDeltaSource : IDeltaSource
{
    readonly string _dir; public FileDeltaSource(string dir) { _dir = dir; }
    public Task<JsonDocument> DeltaAsync(DateOnly day, CancellationToken ct)
    {
        var p = Path.Combine(_dir, "delta_" + day.ToString("yyyy-MM-dd") + ".json");
        return Task.FromResult(JsonDocument.Parse(File.Exists(p) ? File.ReadAllText(p) : "{\"put\":[],\"end\":[]}"));
    }
    public Task<JsonDocument> SeedPageAsync(string table, string afterKey, int limit, CancellationToken ct)
    {
        var p = Path.Combine(_dir, "seed_" + table + ".json");
        if (!File.Exists(p)) return Task.FromResult(JsonDocument.Parse("[]"));
        var all = JsonDocument.Parse(File.ReadAllText(p)).RootElement.EnumerateArray().Select(e => (k: e.GetProperty("k").GetString() ?? "", e)).Where(x => string.CompareOrdinal(x.k, afterKey) > 0).OrderBy(x => x.k, StringComparer.Ordinal).Take(limit);
        return Task.FromResult(JsonDocument.Parse("[" + string.Join(",", all.Select(x => x.e.GetRawText())) + "]"));
    }
    public Task<string[]> SeedTablesAsync(CancellationToken ct) => Task.FromResult(Directory.Exists(_dir) ? Directory.GetFiles(_dir, "seed_*.json").Select(f => Path.GetFileNameWithoutExtension(f)[5..]).OrderBy(x => x, StringComparer.Ordinal).ToArray() : Array.Empty<string>());
}

public sealed record SyncStats(int Puts, int Deletes, int Skipped, int Tables, int Ms, List<string> Notes);

public sealed class DeltaSync
{
    readonly string _conn; readonly HashSet<string> _exclude; readonly Action<string> _log;
    readonly Dictionary<string, (string[] pk, string[] cols, string[] ident)> _meta = new();
    public DeltaSync(string connString, IEnumerable<string> excludeTables, Action<string> log) { _conn = connString; _exclude = new(excludeTables, StringComparer.Ordinal); _log = log; }

    public static string Conn(MirrorConfig cfg, LocalSecrets sec) => $"Host=127.0.0.1;Port={cfg.PgPort};Database={cfg.DbName};Username=mirror;Password={sec.MirrorPw};Include Error Detail=true;Command Timeout=600";

    // ── المؤشر ──
    public async Task<DateOnly?> CursorAsync()
    {
        await using var c = new NpgsqlConnection(_conn); await c.OpenAsync();
        await using var cmd = new NpgsqlCommand("select v ->> 'day' from mirror.state where k = 'sync_cursor'", c);
        return await cmd.ExecuteScalarAsync() is string s && DateOnly.TryParse(s, out var d) ? d : null;
    }
    static async Task SetStateAsync(NpgsqlConnection c, NpgsqlTransaction tx, string k, string json)
    {
        await using var cmd = new NpgsqlCommand("insert into mirror.state (k, v, at) values ($1, $2::jsonb, now()) on conflict (k) do update set v = excluded.v, at = now()", c, tx);
        cmd.Parameters.AddWithValue(k); cmd.Parameters.AddWithValue(json); await cmd.ExecuteNonQueryAsync();
    }

    /// <summary>كل الأيام من بعد المؤشر لحد اليوم (بعد وقت bak.run) — كل يوم معاملة مستقلة ⇒ لو واحد فشل، اللي قبله ثابت.</summary>
    public async Task<List<(DateOnly day, SyncStats st)>> CatchUpAsync(IDeltaSource src, DateOnly upTo, DateOnly? firstDay = null, CancellationToken ct = default)
    {
        var res = new List<(DateOnly, SyncStats)>();
        var cur = await CursorAsync() ?? (firstDay ?? upTo).AddDays(-1);
        for (var d = cur.AddDays(1); d <= upTo; d = d.AddDays(1))
        {
            ct.ThrowIfCancellationRequested();
            using var doc = await src.DeltaAsync(d, ct);
            if (doc.RootElement.TryGetProperty("off", out _)) throw new InvalidOperationException("مفتاح mirror_pull مقفول من السحابة");
            if (doc.RootElement.TryGetProperty("pending", out _)) { _log($"مزامنة {d:yyyy-MM-dd}: النسخة الليلية لسه ما اشتغلتش في السحابة — نكمل بعدين"); break; }
            SyncStats st;
            try { st = await ApplyDeltaAsync(doc.RootElement, d, ct); }
            catch (OffwHoldException x) { _log($"مزامنة {d:yyyy-MM-dd} مستنية: {x.Message}"); break; }   // اليوم كله يستنى (المؤشر واحد لكل الجداول) — التحديث كل دقيقة بيكمّل باقي الجداول
            res.Add((d, st));
        }
        return res;
    }

    /// <summary>تطبيق فرق يوم واحد (شكل bak.delta) في معاملة واحدة + تقديم المؤشر لليوم ده.</summary>
    public async Task<SyncStats> ApplyDeltaAsync(JsonElement delta, DateOnly day, CancellationToken ct = default)
    {
        var t0 = DateTime.UtcNow; var notes = new List<string>(); int puts = 0, dels = 0, skipped = 0;
        var put = delta.TryGetProperty("put", out var p) && p.ValueKind == JsonValueKind.Array ? p.EnumerateArray().ToList() : new();
        var end = delta.TryGetProperty("end", out var e) && e.ValueKind == JsonValueKind.Array ? e.EnumerateArray().ToList() : new();
        // الترتيب: end (المغلق) قبل put لنفس المفتاح — bak.run بيقفل النسخة القديمة ويفتح الجديدة في نفس الليلة ⇒ الحذف الأول ثم الكتابة تسيب النسخة الجديدة
        var byTable = put.GroupBy(x => Str(x, "t")).ToDictionary(g => g.Key, g => g.ToList());
        var delByTable = end.GroupBy(x => Str(x, "t")).ToDictionary(g => g.Key, g => g.Select(x => Str(x, "k")).Distinct().ToList());
        var tables = byTable.Keys.Union(delByTable.Keys).OrderBy(x => x, StringComparer.Ordinal).ToList();

        await using var c = new NpgsqlConnection(_conn); await c.OpenAsync(ct);
        await using var tx = await c.BeginTransactionAsync(ct);
        await Exec(c, tx, "set local session_replication_role = replica; set local search_path = public, extensions; set local lock_timeout = '30s';");
        var dirty = await Offw.LockDirtyAsync(c, tx, ct); if (tables.FirstOrDefault(t => dirty.Contains(t) && !_exclude.Contains(t)) is { } hold) throw new OffwHoldException(hold);
        foreach (var t in tables)
        {
            ct.ThrowIfCancellationRequested();
            if (_exclude.Contains(t)) { skipped += (byTable.TryGetValue(t, out var l1) ? l1.Count : 0) + (delByTable.TryGetValue(t, out var l2) ? l2.Count : 0); continue; }
            var meta = await MetaAsync(c, tx, t);
            if (meta == null) { notes.Add("جدول مش موجود محلياً: " + t); skipped += (byTable.TryGetValue(t, out var l1) ? l1.Count : 0) + (delByTable.TryGetValue(t, out var l2) ? l2.Count : 0); continue; }
            if (delByTable.TryGetValue(t, out var keys)) dels += await DeleteAsync(c, tx, t, meta.Value, keys);
            if (byTable.TryGetValue(t, out var rows)) puts += await UpsertAsync(c, tx, t, meta.Value, rows.Select(r => r.GetProperty("r")), notes);
        }
        var ms = (int)(DateTime.UtcNow - t0).TotalMilliseconds;
        await SetStateAsync(c, tx, "sync_cursor", JsonSerializer.Serialize(new { day = day.ToString("yyyy-MM-dd"), at = DateTime.UtcNow }));
        await Exec(c, tx, "delete from mirror.state where k like 'live:%'");   // (0.3.0) فرق الليلة = وضع 2:40 وممكن يرجّع صف أحدث ⇒ التحديث المستمر يراجع كل اللي بعد الليلة دي من الأول
        await using (var lg = new NpgsqlCommand("insert into mirror.sync_log (day, kind, puts, dels, skipped, ms, note) values ($1, 'delta', $2, $3, $4, $5, $6)", c, tx))
        { lg.Parameters.AddWithValue(day); lg.Parameters.AddWithValue(puts); lg.Parameters.AddWithValue(dels); lg.Parameters.AddWithValue(skipped); lg.Parameters.AddWithValue(ms); lg.Parameters.AddWithValue(notes.Count == 0 ? (object)DBNull.Value : string.Join(" · ", notes.Take(20))); await lg.ExecuteNonQueryAsync(ct); }
        await tx.CommitAsync(ct);
        _log($"مزامنة {day:yyyy-MM-dd}: {puts} صف اتكتب · {dels} اتحذف · {skipped} متعدّي · {tables.Count} جدول · {ms} ms" + (notes.Count > 0 ? " · " + string.Join(" · ", notes.Take(5)) : ""));
        return new SyncStats(puts, dels, skipped, tables.Count, ms, notes);
    }

    /// <summary>البذرة الأولى لجدول: صفحات من bak.ver المفتوحة، بمؤشر محلي 'seed:&lt;tbl&gt;' = آخر k. بيرجع عدد الصفوف اللي اتكتبت في النداء ده. maxRows = ميزانية الليلة.</summary>
    public async Task<(int rows, bool done)> SeedTableAsync(IDeltaSource src, string table, int maxRows = 100000, int page = 500, CancellationToken ct = default)
    {
        if (_exclude.Contains(table)) return (0, true);
        int total = 0; bool done = false;
        await using var c = new NpgsqlConnection(_conn); await c.OpenAsync(ct);
        string after;
        await using (var cmd = new NpgsqlCommand("select v ->> 'k' from mirror.state where k = $1", c)) { cmd.Parameters.AddWithValue("seed:" + table); after = await cmd.ExecuteScalarAsync(ct) as string ?? ""; }
        if (after == "\uffff") return (0, true);
        while (total < maxRows)
        {
            ct.ThrowIfCancellationRequested();
            using var doc = await src.SeedPageAsync(table, after, page, ct);
            var rows = doc.RootElement.EnumerateArray().ToList();
            if (rows.Count == 0) { done = true; break; }
            await using var tx = await c.BeginTransactionAsync(ct);
            await Exec(c, tx, "set local session_replication_role = replica; set local search_path = public, extensions;");
            if ((await Offw.LockDirtyAsync(c, tx, ct)).Contains(table)) { await tx.RollbackAsync(ct); _log("بذرة " + table + " مستنية: فيه أوراق مستنية الرفع"); return (total, false); }
            var meta = await MetaAsync(c, tx, table);
            if (meta == null) { _log("بذرة: جدول مش موجود محلياً " + table); await tx.RollbackAsync(ct); return (0, true); }
            var notes = new List<string>();
            total += await UpsertAsync(c, tx, table, meta.Value, rows.Select(r => r.GetProperty("r")), notes);
            after = rows[^1].GetProperty("k").GetString() ?? "";
            await SetStateAsync(c, tx, "seed:" + table, JsonSerializer.Serialize(new { k = after, n = total, at = DateTime.UtcNow }));
            await tx.CommitAsync(ct);
            if (rows.Count < page && !src.SeedMore) { done = true; break; }
        }
        if (done) { await using var tx = await c.BeginTransactionAsync(ct); await SetStateAsync(c, tx, "seed:" + table, JsonSerializer.Serialize(new { k = "\uffff", done = true, v = 2, at = DateTime.UtcNow })); await tx.CommitAsync(ct); }
        _log($"بذرة {table}: {total} صف" + (done ? " ✓ خلصت" : " (تكمل الليلة الجاية)"));
        return (total, done);
    }

    // ── للتحديث المستمر (LiveSync) — نفس الكتابة والحذف بالظبط ──
    internal static string QPub(string ident) => Q(ident);
    internal Task<(string[] pk, string[] cols, string[] ident)?> MetaPublicAsync(NpgsqlConnection c, NpgsqlTransaction tx, string t) => MetaAsync(c, tx, t);
    internal Task<int> DeletePublicAsync(NpgsqlConnection c, NpgsqlTransaction tx, string t, (string[] pk, string[] cols, string[] ident) m, List<string> keys) => DeleteAsync(c, tx, t, m, keys);
    internal Task<int> UpsertPublicAsync(NpgsqlConnection c, NpgsqlTransaction tx, string t, (string[] pk, string[] cols, string[] ident) m, IEnumerable<JsonElement> rows, List<string> notes) => UpsertAsync(c, tx, t, m, rows, notes);
    /// <summary>(0.2.5) إعادة بذرة جدول من الأول. wipe = فيه صفوف زيادة محلياً ⇒ يتفضّى الأول (في نفس معاملة تصفير المؤشر).</summary>
    public async Task ResetSeedAsync(string table, bool wipe, CancellationToken ct = default)
    {
        await using var c = new NpgsqlConnection(_conn); await c.OpenAsync(ct); await using var tx = await c.BeginTransactionAsync(ct);
        await Exec(c, tx, "set local session_replication_role = replica; set local search_path = public, extensions;");
        if ((await Offw.LockDirtyAsync(c, tx, ct)).Contains(table)) throw new OffwHoldException(table);
        if (wipe && await MetaAsync(c, tx, table) != null) await Exec(c, tx, "delete from public." + Q(table));
        await SetStateAsync(c, tx, "seed:" + table, JsonSerializer.Serialize(new { k = "", at = DateTime.UtcNow }));
        await using (var lv = new NpgsqlCommand("delete from mirror.state where k = $1", c, tx)) { lv.Parameters.AddWithValue("live:" + table); await lv.ExecuteNonQueryAsync(ct); }   // (0.3.0) البذرة = وضع آخر ليلة ⇒ التحديث المستمر يراجعه من عندها
        await tx.CommitAsync(ct);
    }
    /// <summary>عدد صفوف كل جدول على الجهاز — الجدول اللي مش موجود = -1.</summary>
    public async Task<Dictionary<string, long>> LocalCountsAsync(IEnumerable<string> tables, CancellationToken ct = default)
    {
        var res = new Dictionary<string, long>(StringComparer.Ordinal);
        await using var c = new NpgsqlConnection(_conn); await c.OpenAsync(ct);
        foreach (var t in tables)
        {
            await using var ex = new NpgsqlCommand("select exists (select 1 from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and relname = $1)", c); ex.Parameters.AddWithValue(t);
            if (!(bool)(await ex.ExecuteScalarAsync(ct))!) { res[t] = -1; continue; }
            await using var cmd = new NpgsqlCommand("select count(*) from public." + Q(t), c) { CommandTimeout = 120 }; res[t] = (long)(await cmd.ExecuteScalarAsync(ct))!;
        }
        return res;
    }

    // ── داخلي ──
    static string Str(JsonElement e, string k) => e.TryGetProperty(k, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() ?? "" : "";
    static async Task Exec(NpgsqlConnection c, NpgsqlTransaction tx, string sql) { await using var cmd = new NpgsqlCommand(sql, c, tx); await cmd.ExecuteNonQueryAsync(); }
    static string Q(string ident) => "\"" + ident.Replace("\"", "\"\"") + "\"";

    async Task<(string[] pk, string[] cols, string[] ident)?> MetaAsync(NpgsqlConnection c, NpgsqlTransaction tx, string t)
    {
        if (_meta.TryGetValue(t, out var m)) return m;
        await using var cmd = new NpgsqlCommand(@"select coalesce((select array_agg(a.attname::text order by array_position(i.indkey::int2[], a.attnum)) from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any (i.indkey) where i.indrelid = c.oid and i.indisprimary), '{}'),
                 (select array_agg(a.attname::text order by a.attnum) from pg_attribute a where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped and a.attgenerated = ''),
                 coalesce((select array_agg(a.attname::text) from pg_attribute a where a.attrelid = c.oid and a.attidentity = 'a' and not a.attisdropped), '{}')
            from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and c.relname = $1", c, tx);
        cmd.Parameters.AddWithValue(t);
        await using var r = await cmd.ExecuteReaderAsync();
        if (!await r.ReadAsync()) return null;
        var meta = ((string[])r[0], (string[])r[1], (string[])r[2]); _meta[t] = meta; return meta;
    }

    /// <summary>upsert بالجملة: jsonb_populate_recordset على مصفوفة الصفوف (بس الأعمدة الموجودة محلياً — الزيادة بتتجاهل) + on conflict (pk) do update.</summary>
    static async Task<int> UpsertAsync(NpgsqlConnection c, NpgsqlTransaction tx, string t, (string[] pk, string[] cols, string[] ident) meta, IEnumerable<JsonElement> rows, List<string> notes)
    {
        // overriding system value (0.2.3): 28 جدول معرّفهم generated always as identity ⇒ من غيرها 428C9 والمزامنة بتقف. مالهاش تأثير على باقي الجداول
        int n = 0; var list = rows.ToList(); if (list.Count == 0) return 0;
        var cols = meta.cols; var colSet = new HashSet<string>(cols);
        // تحذير مرة واحدة لو السحابة عندها أعمدة مش عندنا (ملف ترحيل لسه ما اتطبّقش محلياً)
        var extra = list[0].EnumerateObject().Select(p => p.Name).Where(nm => !colSet.Contains(nm)).ToList();
        if (extra.Count > 0) notes.Add(t + ": أعمدة مش موجودة محلياً اتجاهلت (" + string.Join(",", extra.Take(4)) + ")");
        // (0.2.4) العمود الناقص من صف النسخة الليلية (اتضاف للسحابة بعدها) ما يدخلش الأمر خالص: إدراج ⇒ القيمة الافتراضية · تحديث ⇒ القيمة المحلية تفضل —
        //  jsonb_populate_recordset كانت بترجّعه NULL ⇒ 23502 على أعمدة NOT NULL. الصفوف بتتجمّع حسب الأعمدة الموجودة فيها فعلاً
        foreach (var g in list.GroupBy(r => { var have = new HashSet<string>(r.EnumerateObject().Select(p => p.Name)); return string.Join("\u0001", cols.Where(have.Contains)); }))
            n += await UpsertGroupAsync(c, tx, t, meta, g.Key.Length == 0 ? Array.Empty<string>() : g.Key.Split('\u0001'), g.ToList());
        return n;
    }
    static async Task<int> UpsertGroupAsync(NpgsqlConnection c, NpgsqlTransaction tx, string t, (string[] pk, string[] cols, string[] ident) meta, string[] cols, List<JsonElement> list)
    {
        if (cols.Length == 0) return 0; int n = 0;
        var colList = string.Join(", ", cols.Select(Q));
        string sql;
        if (meta.pk.Length > 0)
        {
            var upd = cols.Where(x => !meta.pk.Contains(x) && !meta.ident.Contains(x)).ToArray();   // generated always ما بيقبلش update
            sql = $"insert into public.{Q(t)} ({colList}) overriding system value select {colList} from jsonb_populate_recordset(null::public.{Q(t)}, $1::jsonb) on conflict ({string.Join(", ", meta.pk.Select(Q))}) do "
                + (upd.Length == 0 ? "nothing" : "update set " + string.Join(", ", upd.Select(x => Q(x) + " = excluded." + Q(x))));
        }
        else   // من غير مفتاح أساسي (einv_item_codes): الصف موجود لو to_jsonb متطابق — وإلا إدراج
            sql = $"insert into public.{Q(t)} ({colList}) overriding system value select {colList} from jsonb_populate_recordset(null::public.{Q(t)}, $1::jsonb) s where not exists (select 1 from public.{Q(t)} x where not exists (select 1 from unnest($2::text[]) k where to_jsonb(x) -> k is distinct from to_jsonb(s) -> k))";
        for (int i = 0; i < list.Count; i += 500)
        {
            var chunk = "[" + string.Join(",", list.Skip(i).Take(500).Select(r => r.GetRawText())) + "]";
            await using var cmd = new NpgsqlCommand(sql, c, tx); cmd.Parameters.AddWithValue(chunk); if (meta.pk.Length == 0) cmd.Parameters.AddWithValue(cols);
            n += await cmd.ExecuteNonQueryAsync();
        }
        return n;
    }
    /// <summary>حذف بالمفتاح k زي ما bak.one بيبنيه: concat_ws('|', coalesce(pk::text,'')…) — ومن غير مفتاح: md5(to_jsonb)#n ⇒ أول صف بنفس البصمة.</summary>
    static async Task<int> DeleteAsync(NpgsqlConnection c, NpgsqlTransaction tx, string t, (string[] pk, string[] cols, string[] ident) meta, List<string> keys)
    {
        int n = 0;
        if (meta.pk.Length > 0)
        {
            var kx = string.Join(", ", meta.pk.Select(p => "coalesce(" + Q(p) + "::text, '')"));
            await using var cmd = new NpgsqlCommand($"delete from public.{Q(t)} where concat_ws('|', {kx}) = any ($1)", c, tx);
            cmd.Parameters.AddWithValue(keys.ToArray()); n = await cmd.ExecuteNonQueryAsync();
        }
        else
            foreach (var k in keys)
            {
                await using var cmd = new NpgsqlCommand($"delete from public.{Q(t)} where ctid = (select ctid from public.{Q(t)} x where md5(to_jsonb(x)::text) = $1 limit 1)", c, tx);
                cmd.Parameters.AddWithValue(k.Split('#')[0]); n += await cmd.ExecuteNonQueryAsync();
            }
        return n;
    }
}
