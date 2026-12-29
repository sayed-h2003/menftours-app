// Smart Manager Local Mirror — (0.3.0) تحديث كل دقيقة: الصفوف اللي اتغيّرت بس من mirror_live (قراءة بس على السحابة — ملف 782)
//   · المؤشر لكل جدول في mirror.state('live:<tbl>') = {c: عدّادات السحابة، x: xid لقطة آخر فحص} — بيتحفظ في نفس معاملة تطبيق الجدول
//   · التطبيق: مفاتيح زيادة (اتحذفت في السحابة) + المفاتيح الجاية ⇒ حذف، ثم إدراج — معاملة واحدة للجدول ⇒ الشاشة ما تشوفش حالة نص نص
//   · المزامنة الليلية بتمسح المؤشرات (DeltaSync.ApplyDeltaAsync) ⇒ أول نداء بعدها يراجع كل اللي اتغيّر بعد النسخة الليلية
using System.Text.Json;
using Npgsql;

namespace Mirror;

public sealed class LiveSync
{
    readonly string _conn; readonly HashSet<string> _exclude; readonly Action<string> _log; readonly DeltaSync _ds;
    public LiveSync(string conn, IEnumerable<string> exclude, Action<string> log) { _conn = conn; _log = log; _exclude = new(exclude.Except(Extra), StringComparer.Ordinal); _ds = new DeltaSync(conn, _exclude, log); }
    /// <summary>(809) جداول شاشات مش في النسخة الليلية ⇒ بتيجي من هنا بس. إعداد ExcludeTables المحفوظ على الأجهزة من نسخ قديمة فيه بعضها.</summary>
    public static readonly string[] Extra = { "store_meta", "hb_snap", "hb_snap_meta", "hb_snap_ovr", "hb_bk_seen", "hb_newp_seen", "gas_ver", "masar_agents", "masar_lease", "masar_lease_st", "bm_jobs", "vat_jobs", "vat_filed", "vat_filed_part", "einv_prep_tpl", "cs_recon", "aud_trail", "tax_file", "pay_decl_arc", "vat_loc_draft" };   // (906) مرفوعات الإقرارات وأرشيف المرتبات · (904) مسودة ق.م
    // أرقام الإصدار بتتطبّق بعد بياناتها: لو سبقت، شاشة مفتوحة في النص كانت بتحفظ رد قديم بالرقم الجديد (rx_cache لحد نص ساعة)
    static readonly string[] Last = { "store_meta", "hb_snap_meta" };

    public sealed record Result(string St, int Tables, int Puts, int Dels, int Calls);   // St: same | ok | off | wait
    sealed class Tab { public string T = "", C = "", X = "", Cur = ""; public List<(string k, JsonElement? r, string h)> Rows = new(); public int Nb; public Dictionary<int, (long n, string h)> B = new(); }

    // جدول السحابة ما لحقتش تجهّز صفوفه (57014 حتى بصف واحد) أو كان مقفول (55P03): بيستنى لوحده 10 دقايق ثم 20 … 60، وباقي الجداول بتكمّل. في الذاكرة بس ⇒ مؤشره المحفوظ ما اتقدّمش
    static readonly Dictionary<string, (DateTime until, int n, string c, string x)> _defer = new(StringComparer.Ordinal);
    public static IReadOnlyCollection<string> Deferred => _defer.Where(d => d.Value.until > DateTime.UtcNow).Select(d => d.Key).ToList();
    public static void ClearDeferred() => _defer.Clear();
    static bool Slow(CloudApiException e) => e.Code is "57014" or "55P03";
    /// <summary>أول دورة كاملة بعد الليلي بتقرا كل الجداول ⇒ ممنوعة وقت الذروة (1–5 العصر).</summary>
    public static bool Peak(DateTime cairo) => cairo.Hour is >= 13 and < 17;
    static int _size = 1000;   // حجم الصفحة بيعيش بين الدورات (بيصغر عند 57014)
    public static int PageSize => _size;

    /// <summary>دورة كاملة. rpc = نداء دالة سحابية (اسم، معاملات) — مفصول علشان الاختبار.</summary>
    public async Task<Result> RunAsync(Func<string, object, Task<JsonDocument>> rpc, CancellationToken ct = default, int maxCalls = 400, DateTime? nowCairo = null, string[]? only = null)
    {
        await using var c = new NpgsqlConnection(_conn); await c.OpenAsync(ct);
        string? day; await using (var cmd = new NpgsqlCommand("select v ->> 'day' from mirror.state where k = 'sync_cursor'", c)) day = await cmd.ExecuteScalarAsync(ct) as string;
        if (day == null) return new("wait", 0, 0, 0, 0);
        var known = new Dictionary<string, object>(StringComparer.Ordinal);
        await using (var cmd = new NpgsqlCommand("select substr(k, 6), v ->> 'c', v ->> 'x' from mirror.state where k like 'live:%'", c))
        await using (var r = await cmd.ExecuteReaderAsync(ct)) while (await r.ReadAsync(ct)) known[r.GetString(0)] = new { c = r.GetString(1), x = r.GetString(2) };
        bool first; await using (var cmd = new NpgsqlCommand("select v ->> 'day' from mirror.state where k = 'livefull'", c)) first = known.Count == 0 || await cmd.ExecuteScalarAsync(ct) as string != day;
        if (first && only == null && Peak(nowCairo ?? Scheduler.NowCairo())) return new("wait", 0, 0, 0, 0);
        async Task FullAsync() { if (!first || only != null) return; await using var q = new NpgsqlCommand("insert into mirror.state (k, v, at) values ('livefull', jsonb_build_object('day', $1::text), now()) on conflict (k) do update set v = excluded.v, at = now()", c); q.Parameters.AddWithValue(day); await q.ExecuteNonQueryAsync(ct); }
        foreach (var d in _defer.Where(d => d.Value.until > DateTime.UtcNow)) known[d.Key] = new { c = d.Value.c, x = d.Value.x };
        // جدول عليه أوراق مستنية الرفع: ما بيتكتبش، ومؤشره الحقيقي (live:) ما بيتقدّمش — 'livehold:' آخر حالة اتشافت بس، علشان السحابة ما تبعتش نفس الصفوف كل دقيقة
        var dirty = await Offw.LockDirtyAsync(c, null, ct);
        await using (var cmd = new NpgsqlCommand("delete from mirror.state where k like 'livehold:%' and not (substr(k, 10) = any ($1))", c)) { cmd.Parameters.AddWithValue(dirty.ToArray()); await cmd.ExecuteNonQueryAsync(ct); }
        await using (var cmd = new NpgsqlCommand("select substr(k, 10), v ->> 'c', v ->> 'x' from mirror.state where k like 'livehold:%'", c))
        await using (var r = await cmd.ExecuteReaderAsync(ct)) while (await r.ReadAsync(ct)) known[r.GetString(0)] = new { c = r.GetString(1), x = r.GetString(2) };
        int calls = 0, tabs = 0, puts = 0, dels = 0; Tab? open = null; string? nextK = null; var failed = new HashSet<string>(StringComparer.Ordinal);
        int short_ = 0; var late = new List<Tab>();
        async Task OneAsync(Tab tab)
        {
            var t = tab.T;
            var waits = _defer.TryGetValue(t, out var df) && df.until > DateTime.UtcNow;
            try { if (!waits) { var (p, d, n) = await ApplyAsync(c, tab, rpc, ct); puts += p; dels += d; calls += n; if (p + d > 0) tabs++; _defer.Remove(t); } }
            catch (CloudApiException x) when (Slow(x))
            {
                var n = df.n + 1; _defer[t] = (DateTime.UtcNow.AddMinutes(Math.Min(60, 10 * n)), n, tab.C.TrimEnd('~'), tab.X); _log("تحديث مستمر — " + t + " اتأجّل " + Math.Min(60, 10 * n) + " دقيقة: مهلة السحابة (" + x.Code + ")، وباقي الجداول كمّلت");
            }
            catch (OffwHoldException)
            {
                await using var hc = new NpgsqlCommand("insert into mirror.state (k, v, at) values ($1, jsonb_build_object('c', $2::text, 'x', $3::text), now()) on conflict (k) do update set v = excluded.v, at = now()", c);
                hc.Parameters.AddWithValue("livehold:" + t); hc.Parameters.AddWithValue(tab.C); hc.Parameters.AddWithValue(tab.X); await hc.ExecuteNonQueryAsync(ct);
            }
            catch (PostgresException x) { failed.Add(t); _log("تحديث مستمر — " + t + " اتأجّل: " + x.SqlState + " " + x.MessageText); }
        }
        while (calls < maxCalls)
        {
            ct.ThrowIfCancellationRequested();
            var a = new Dictionary<string, object> { ["day"] = day, ["size"] = _size, ["t"] = known }; if (only != null) a["only"] = only; if (open != null) a["at"] = new { t = open.T, k = nextK, x = open.Cur };
            object args = new { p = a };
            JsonDocument? got;
            try { got = await rpc("mirror_live", args); calls++; }
            catch (CloudApiException e) when (e.Code == "57014" && _size > 25 && short_ < 6) { calls++; short_++; _size = Math.Max(25, _size / 2); _log("تحديث مستمر: مهلة السحابة ⇒ الصفحة " + _size); continue; }
            using var doc = got;
            var root = doc.RootElement;
            if (root.ValueKind != JsonValueKind.Object || root.TryGetProperty("off", out _)) return new("off", tabs, puts, dels, calls);   // «المتأخرين» ما اتطبّقوش ⇒ مؤشرهم ما اتقدّمش ⇒ الدورة الجاية
            if (root.TryGetProperty("nobase", out _)) return new("wait", tabs, puts, dels, calls);
            if (root.TryGetProperty("same", out _)) { if (short_ == 0) _size = Math.Min(1000, _size * 2); foreach (var l in late) await OneAsync(l); await FullAsync(); return new(tabs == 0 ? "same" : "ok", tabs, puts, dels, calls); }
            foreach (var e in root.GetProperty("tabs").EnumerateArray())
            {
                var t = e.GetProperty("t").GetString()!;
                // جدول على صفحات: عدّادات ومؤشر **أول** صفحة هما اللي بيتحفظوا ⇒ أي تغيير وسط الصفحات يتراجع الدورة الجاية
                var tab = open != null && open.T == t ? open : new Tab { T = t, C = e.GetProperty("c").GetString()!, X = e.GetProperty("x").GetString()! };
                foreach (var w in e.GetProperty("rows").EnumerateArray())
                    tab.Rows.Add((w.GetProperty("k").GetString()!, w.TryGetProperty("r", out var rr) ? rr.Clone() : null, w.TryGetProperty("h", out var hh) ? hh.GetString()! : ""));
                if (e.TryGetProperty("next", out var nx) && nx.ValueKind == JsonValueKind.String) { open = tab; nextK = nx.GetString(); tab.Cur = e.GetProperty("cur").GetString()!; continue; }
                open = null; nextK = null;
                tab.Nb = e.TryGetProperty("nb", out var nb) && nb.ValueKind == JsonValueKind.Number ? nb.GetInt32() : 0;   // 0 = المفاتيح ما اتغيّرتش
                if (tab.Nb > 0) foreach (var b in e.GetProperty("b").EnumerateArray()) tab.B[b[0].GetInt32()] = (b[1].GetInt64(), b[2].GetString()!);
                if (Last.Contains(t)) late.Add(tab); else await OneAsync(tab);
                known[t] = new { c = tab.C.TrimEnd('~'), x = tab.X };   // الفاشل: في الذاكرة بس (المؤشر المحفوظ ما اتقدّمش ⇒ يتعاد الدورة الجاية)
            }
            if (!root.GetProperty("more").GetBoolean()) { foreach (var l in late) await OneAsync(l); await FullAsync(); break; }
        }
        if (short_ == 0 && _size < 1000) _size = Math.Min(1000, _size * 2);   // دورة من غير مهلة ⇒ نرجّع الحجم تدريجي
        if (failed.Count > 0 && tabs == 0) throw new InvalidOperationException(failed.Count + " جدول ما اتحدّثش: " + string.Join("، ", failed.Take(3)));
        return new(tabs == 0 ? "same" : "ok", tabs, puts, dels, calls);
    }

    async Task<(int puts, int dels, int calls)> ApplyAsync(NpgsqlConnection c, Tab tab, Func<string, object, Task<JsonDocument>> rpc, CancellationToken ct)
    {
        int calls = 0, puts = 0, dels = 0, slow = 0, take = 500;
        await using var tx = await c.BeginTransactionAsync(ct);
        await Exec(c, tx, "set local session_replication_role = replica; set local search_path = public, extensions; set local lock_timeout = '15s'; set local timezone = 'UTC'");
        if (!_exclude.Contains(tab.T) && (await Offw.LockDirtyAsync(c, tx, ct)).Contains(tab.T)) throw new OffwHoldException(tab.T);
        var meta = _exclude.Contains(tab.T) ? null : await _ds.MetaPublicAsync(c, tx, tab.T);
        if (meta is { pk.Length: > 0 } m)
        {
            var kx = "concat_ws('|', " + string.Join(", ", m.pk.Select(p => "coalesce(" + DeltaSync.QPub(p) + "::text, '')")) + ")"; var tq = "public." + DeltaSync.QPub(tab.T);
            var rows = new Dictionary<string, JsonElement>(StringComparer.Ordinal); var want = new List<string>();
            var big = tab.Rows.Where(x => x.r == null).ToDictionary(x => x.k, x => x.h, StringComparer.Ordinal);
            foreach (var x in tab.Rows) if (x.r is JsonElement el) rows[x.k] = el;
            if (big.Count > 0)   // صف كبير: لو بصمته المحلية زي السحابة ما يتنزّلش
            {
                await using var cmd = new NpgsqlCommand($"select {kx}, md5(to_jsonb(t)::text) from {tq} t where {kx} = any ($1)", c, tx); cmd.Parameters.AddWithValue(big.Keys.ToArray());
                await using (var r = await cmd.ExecuteReaderAsync(ct)) while (await r.ReadAsync(ct)) if (big[r.GetString(0)] == r.GetString(1)) big.Remove(r.GetString(0));
                want.AddRange(big.Keys);
            }
            // المفاتيح: المحلي (∪ الجاي) على نفس مجموعات السحابة ⇒ المختلف بس يتطلب
            var inc = rows.Keys.Concat(want).Distinct().ToArray(); var diff = new List<int>();
            if (tab.Nb > 0) await using (var cmd = new NpgsqlCommand($@"select b, count(*), sum(('x' || substr(m, 9, 13))::bit(52)::bigint)::text from (select md5(k) m, (('x' || substr(md5(k), 1, 8))::bit(32)::bigint % $1)::int b from (select {kx} k from {tq} union select unnest($2::text[])) q) g group by 1", c, tx))
            {
                cmd.Parameters.AddWithValue(tab.Nb); cmd.Parameters.AddWithValue(inc); var mine = new Dictionary<int, (long, string)>();
                await using (var r = await cmd.ExecuteReaderAsync(ct)) while (await r.ReadAsync(ct)) mine[r.GetInt32(0)] = (r.GetInt64(1), r.GetString(2));
                diff.AddRange(mine.Keys.Union(tab.B.Keys).Where(b => !mine.TryGetValue(b, out var a) || !tab.B.TryGetValue(b, out var z) || a != z));
            }
            var extra = new List<string>();
            var parts = new Stack<int[]>(diff.Chunk(40));
            while (parts.Count > 0)
            {
                var part = parts.Pop(); JsonDocument kd;
                try { calls++; kd = await rpc("mirror_live_keys", new { p_t = tab.T, p_nb = tab.Nb, p_b = part }); }
                catch (CloudApiException e) when (e.Code == "57014" && part.Length > 1 && slow++ < 12) { parts.Push(part[(part.Length / 2)..]); parts.Push(part[..(part.Length / 2)]); continue; }
                using var _ = kd;
                var cloud = kd.RootElement.GetProperty("keys").EnumerateArray().Select(x => x.GetString()!).ToHashSet(StringComparer.Ordinal); var local = new HashSet<string>(StringComparer.Ordinal);
                await using var cmd = new NpgsqlCommand($"select k from (select {kx} k from {tq}) q where (('x' || substr(md5(k), 1, 8))::bit(32)::bigint % $1) = any ($2)", c, tx); cmd.Parameters.AddWithValue(tab.Nb); cmd.Parameters.AddWithValue(part);
                await using (var r = await cmd.ExecuteReaderAsync(ct)) while (await r.ReadAsync(ct)) local.Add(r.GetString(0));
                extra.AddRange(local.Where(k => !cloud.Contains(k))); want.AddRange(cloud.Where(k => !local.Contains(k) && !rows.ContainsKey(k)));
            }
            var left = want.Distinct(StringComparer.Ordinal).ToList(); var gone = new HashSet<string>(StringComparer.Ordinal);
            while (left.Count > 0)
            {
                var part = left.Take(take).ToArray(); JsonDocument rd;
                try { calls++; rd = await rpc("mirror_live_rows", new { p_t = tab.T, p_k = part }); }
                catch (CloudApiException e) when (e.Code == "57014" && part.Length > 1 && slow++ < 12) { take = Math.Max(1, part.Length / 4); continue; }
                using var _ = rd; var got = new HashSet<string>(StringComparer.Ordinal);
                foreach (var w in rd.RootElement.GetProperty("rows").EnumerateArray()) { var k = w.GetProperty("k").GetString()!; rows[k] = w.GetProperty("r").Clone(); got.Add(k); }
                foreach (var g in rd.RootElement.GetProperty("gone").EnumerateArray()) { var k = g.GetString()!; gone.Add(k); got.Add(k); }
                if (got.Count == 0) throw new InvalidOperationException("mirror_live_rows: رد فاضي (" + tab.T + ")");
                left.RemoveAll(got.Contains);
            }
            extra.AddRange(gone);
            if (extra.Count > 0) dels = await _ds.DeletePublicAsync(c, tx, tab.T, m, extra);
            if (rows.Count > 0) { await _ds.DeletePublicAsync(c, tx, tab.T, m, rows.Keys.ToList()); var notes = new List<string>(); puts = await _ds.UpsertPublicAsync(c, tx, tab.T, m, rows.Values, notes); }
        }
        await using (var st = new NpgsqlCommand("insert into mirror.state (k, v, at) values ($1, jsonb_build_object('c', $2::text, 'x', $3::text), now()) on conflict (k) do update set v = excluded.v, at = now()", c, tx))
        { st.Parameters.AddWithValue("live:" + tab.T); st.Parameters.AddWithValue(tab.C); st.Parameters.AddWithValue(tab.X); await st.ExecuteNonQueryAsync(ct); }
        await tx.CommitAsync(ct); return (puts, dels, calls);
    }
    // ── شيتات العهد (mirror_cs): البيانات من غير الصفوف، والصفوف كل 100 ببصمة ⇒ المجموعات المتغيّرة بس ──
    const string CsBlocks = "select ((e.o - 1) / 100)::int i, md5(string_agg(e.r::text, ',' order by e.o)) h from cs_sheets s, jsonb_array_elements(s.rows) with ordinality e(r, o) where s.code = $1 group by 1 order by 1";
    /// <summary>عدد الشيتات اللي اتغيّرت، أو -1 لو السحابة ما عندهاش 809 (أو مقفولة).</summary>
    public int CsDone { get; private set; }   // اتطبّق كام شيت حتى لو الدورة وقفت في النص
    public async Task<int> CsAsync(Func<string, object, Task<JsonDocument>> rpc, CancellationToken ct = default)
    {
        await using var c = new NpgsqlConnection(_conn); await c.OpenAsync(ct); await using (var q = new NpgsqlCommand("select to_regclass('public.cs_sheets') is not null", c)) if (await q.ExecuteScalarAsync(ct) is not true) return 0;
        if ((await Offw.LockDirtyAsync(c, null, ct)).Contains("cs_sheets")) return 0;   // أوراق مستنية الرفع عدّلت شيت ⇒ ما بيتكتبش فوقها
        var known = new Dictionary<string, object>(StringComparer.Ordinal); var vs = new Dictionary<string, string>(StringComparer.Ordinal);
        await using (var q = new NpgsqlCommand("select substr(m.k, 4), m.v ->> 'm', m.v ->> 'v' from mirror.state m join cs_sheets s on s.code = substr(m.k, 4) where m.k like 'cs:%'", c))
        await using (var r = await q.ExecuteReaderAsync(ct)) while (await r.ReadAsync(ct)) { known[r.GetString(0)] = new { m = r.GetString(1), v = r.GetString(2) }; vs[r.GetString(0)] = r.GetString(2); }
        using var doc = await rpc("mirror_cs", new { p = known }); var root = doc.RootElement; if (root.TryGetProperty("off", out _)) return -1; if (root.TryGetProperty("same", out _)) return 0;
        int n = 0;
        foreach (var t in root.GetProperty("tabs").EnumerateArray())
        {
            string code = t.GetProperty("code").GetString()!, v = t.GetProperty("v").GetString()!; int want = t.GetProperty("n").GetInt32(); string blocks = "[]"; bool full = false, skip = false;
            var keep = vs.TryGetValue(code, out var have) && have == v;
            if (!keep && want > 0)
                for (int i = 0; ; i++)
                {
                    var b = new List<string>(); if (i == 0) await using (var q = new NpgsqlCommand(CsBlocks, c)) { q.Parameters.AddWithValue(code); await using var r = await q.ExecuteReaderAsync(ct); while (await r.ReadAsync(ct)) b.Add(r.GetString(1)); }
                    using var d = await rpc("mirror_cs_rows", new { p_code = code, p_b = b }); if (!d.RootElement.TryGetProperty("b", out var bl)) { skip = true; break; }   // off/gone في النص ⇒ الشيت زي ما هو ومن غير مؤشر، والدورة الجاية تحسمه
                    v = d.RootElement.GetProperty("v").GetString()!; want = d.RootElement.GetProperty("n").GetInt32(); blocks = bl.GetRawText(); full = b.Count == 0;
                    if (full || await CsMergeAsync(c, code, blocks, want, ct) != null) break;   // العدد ما طلعش مظبوط ⇒ الشيت كامل
                }
            if (skip) continue;
            await using var tx = await c.BeginTransactionAsync(ct); if ((await Offw.LockDirtyAsync(c, tx, ct)).Contains("cs_sheets")) return n;   // ورقة اتسجّلت في النص
            await Exec(c, tx, "set local session_replication_role = replica; set local search_path = public, extensions; set local timezone = 'UTC'");
            var rows = keep ? null : want == 0 ? "[]" : full ? await CsMergeAsync(c, code, blocks, want, ct, true) : await CsMergeAsync(c, code, blocks, want, ct); if (!keep && rows == null) { await tx.RollbackAsync(ct); continue; }
            const string Cols = "sheet_id, tab, title, first_row, last_col, hash, pending, pushed_at, changed_at, pulled_at, created_at, agent, every_min, ver";
            if (rows != null) await using (var q = new NpgsqlCommand("delete from cs_sheets where code = $1", c, tx)) { q.Parameters.AddWithValue(code); await q.ExecuteNonQueryAsync(ct); }
            await using (var q = new NpgsqlCommand(rows == null ? $"update cs_sheets s set ({Cols}) = (select {Cols} from jsonb_populate_record(null::cs_sheets, $2::jsonb)) where s.code = $1"
                : $"insert into cs_sheets (code, key_hash, rows, {Cols}) select $1, '', $3::jsonb, {Cols} from jsonb_populate_record(null::cs_sheets, $2::jsonb)", c, tx))
            { q.Parameters.AddWithValue(code); q.Parameters.AddWithValue(t.GetProperty("meta").GetRawText()); if (rows != null) q.Parameters.AddWithValue(rows); await q.ExecuteNonQueryAsync(ct); }
            await using (var q = new NpgsqlCommand("insert into mirror.state (k, v, at) values ('cs:' || $1, jsonb_build_object('m', $2::text, 'v', $3::text), now()) on conflict (k) do update set v = excluded.v, at = now()", c, tx))
            { q.Parameters.AddWithValue(code); q.Parameters.AddWithValue(t.GetProperty("m").GetString()!); q.Parameters.AddWithValue(v); await q.ExecuteNonQueryAsync(ct); }
            await tx.CommitAsync(ct); CsDone = ++n;
        }
        foreach (var g in root.GetProperty("gone").EnumerateArray())
        {
            await using var tx = await c.BeginTransactionAsync(ct); if ((await Offw.LockDirtyAsync(c, tx, ct)).Contains("cs_sheets")) return n;
            await Exec(c, tx, "set local session_replication_role = replica");
            await using (var q = new NpgsqlCommand("with a as (delete from cs_sheets where code = $1) delete from mirror.state where k = 'cs:' || $1", c, tx)) { q.Parameters.AddWithValue(g.GetString()!); await q.ExecuteNonQueryAsync(ct); }
            await tx.CommitAsync(ct); CsDone = ++n;
        }
        return n;
    }
    /// <summary>صفوف الشيت الجديدة = المجموعات الجاية فوق الموجود. null = العدد مش مطابق.</summary>
    static async Task<string?> CsMergeAsync(NpgsqlConnection c, string code, string blocks, int want, CancellationToken ct, bool full = false)
    {
        await using var q = new NpgsqlCommand(@"with b as (select (x ->> 0)::int i, x -> 1 j from jsonb_array_elements($2::jsonb) x),
              a as (select b.i, e.o, e.r from b, jsonb_array_elements(b.j) with ordinality e(r, o)
                    union all select ((e.o - 1) / 100)::int, (e.o - 1) % 100 + 1, e.r from cs_sheets s, jsonb_array_elements(s.rows) with ordinality e(r, o) where not $4 and s.code = $1 and e.o <= $3 and not exists (select 1 from b where b.i = (e.o - 1) / 100))
            select case when count(*) = $3 then jsonb_agg(r order by i, o)::text end from a", c);
        q.Parameters.AddWithValue(code); q.Parameters.AddWithValue(blocks); q.Parameters.AddWithValue(want); q.Parameters.AddWithValue(full); return await q.ExecuteScalarAsync(ct) as string;
    }
    static async Task Exec(NpgsqlConnection c, NpgsqlTransaction tx, string sql) { await using var cmd = new NpgsqlCommand(sql, c, tx); await cmd.ExecuteNonQueryAsync(); }
}

/// <summary>إيقاع التحديث: كل دقيقة طول اليوم (نداء «مفيش جديد» مقاس 6 مللي على السحابة) · خطأ ⇒ يتضاعف لحد 10 دقايق · بعد سقف اليوم كل 15 دقيقة.</summary>
public sealed class LivePace
{
    readonly MirrorConfig _cfg; DateTime _next = DateTime.MinValue; DateOnly _day; int _fail;
    /// <summary>العدّاد محفوظ على الجهاز: قفل البرنامج وفتحه ما يصفّرش سقف اليوم.</summary>
    public async Task LoadAsync(string conn)
    {
        await using var c = new NpgsqlConnection(conn); await c.OpenAsync(); await using var q = new NpgsqlCommand("select v ->> 'day', (v ->> 'b')::bigint from mirror.state where k = 'live_bytes'", c);
        await using var r = await q.ExecuteReaderAsync(); if (await r.ReadAsync() && DateOnly.TryParseExact(r.GetString(0), "yyyy-MM-dd", out var d)) { _day = d; BytesToday = r.GetInt64(1); }
    }
    public async Task SaveAsync(string conn)
    {
        await using var c = new NpgsqlConnection(conn); await c.OpenAsync(); await using var q = new NpgsqlCommand("insert into mirror.state (k, v, at) values ('live_bytes', jsonb_build_object('day', $1::text, 'b', $2::bigint), now()) on conflict (k) do update set v = excluded.v, at = now()", c);
        q.Parameters.AddWithValue(_day.ToString("yyyy-MM-dd")); q.Parameters.AddWithValue(BytesToday); await q.ExecuteNonQueryAsync();
    }
    public long BytesToday { get; private set; }
    public DateTime? LastOk { get; private set; }
    public bool Capped => BytesToday >= _cfg.LiveDailyMb * 1048576L;
    public LivePace(MirrorConfig cfg) { _cfg = cfg; }
    public bool Due(DateTime nowCairo) { var d = DateOnly.FromDateTime(nowCairo); if (d != _day) { _day = d; BytesToday = 0; } return _cfg.LiveRefresh && nowCairo >= _next; }
    public void Done(DateTime nowCairo, bool ok, long bytes)
    {
        BytesToday += bytes; _fail = ok ? 0 : _fail + 1; if (ok) LastOk = nowCairo;
        var s = Math.Max(30, _cfg.LiveSeconds); if (Capped) s = Math.Max(s, 900);
        if (_fail > 0) s = (int)Math.Min(600, s * Math.Pow(2, Math.Min(_fail, 6)));
        _next = nowCairo.AddSeconds(s - 5);   // الجدولة بتدق كل 60 ث — هامش عشان ما تفوتش دورة
    }
}
