// Smart Manager Local Mirror — أرشيف الإقرارات والفواتير الأقدم من فترة التنزيل (906)
//   بعد كل مزامنة ناجحة: كل صف أقدم من «السنة الحالية والسابقة» (الفواتير · PDF الإقرارات) + كل الملفات المرفوعة وأرشيف المرتبات (كل السنين، فيها أرقام قومية ⇒ السجل بالنوع والسنة والعدد بس) بيتنسخ من جداول public المحلية (صفر خروج) لـ mirror.arc_row/arc_blob.
//   الجدولين إضافة بس (trigger دايم بيمنع المسح والتعديل، إلا إصلاح محتوى تالف بمحتوى بصمته هي الأصلية) وبرّه مزامنة السحابة ⇒ مسح السحابة ما بيوصلش ليهم، وبيدخلوا في النسخة اليومية (schema mirror).
//   + ملف لكل فترة في <فولدر النسخ>\archive\arc_<نوع>_<سنة>.jsonl.gz: بيتقرا تاني وبصماته بتتحسب كل مرة، وبيرجّع الناقص لو القاعدة رجعت لنسخة أقدم. ما بيتمسحش مع تنضيف النسخ.
//   بيانات الأرشيف مش بتدخل كل نسخة pg_dump يومية طول ما ملفاتها سليمة في نفس الفولدر (FilesCover) — بترجع منها بعد الاسترجاع (ImportAllAsync)، ونسخة كل أسبوع وأول كل شهر بتبقى كاملة بيها. نسخة رجعت من غير الملفات ⇒ LostAsync بيقول الناقص بالعدد. محتوى تالف في القاعدة بيتصلّح من الجدول الأصلي أو من الملف.
//   الفترات المتوقعة بتيجي من السحابة ⇒ فترة أو صفوف ناقصة على الجهاز بتبان «ناقص» وما بتتأكدش.
//   التأكيد للسحابة (mirror_arc_confirm): العدد والبصمة محسوبين من المحتوى المقروء تاني من الأرشيف، مش من الجداول الأصلية. السحابة من غير 906 ⇒ سكوت.
using System.IO.Compression;
using System.Security.Cryptography;
using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;
using Npgsql;

namespace Mirror;

public sealed class ArchiveService
{
    public sealed record Period(string Kind, int Y, int N, long Bytes, int Missing, int Bad, bool FileOk, bool Ok, string Note);
    public sealed record Status(bool Off, string At, List<Period> Periods, string Err);
    readonly MirrorConfig _cfg; readonly string _conn; readonly Action<string> _log;
    public ArchiveService(MirrorConfig cfg, string conn, Action<string> log) { _cfg = cfg; _conn = conn; _log = log; }
    public string Dir => Path.Combine(_cfg.BackupDirR, "archive");
    static string StatePath(MirrorConfig cfg) => Path.Combine(cfg.BaseDir, "data", "tax_archive.json");
    public static Status? Last(MirrorConfig cfg) { try { return File.Exists(StatePath(cfg)) ? JsonSerializer.Deserialize<Status>(File.ReadAllText(StatePath(cfg))) : null; } catch { return null; } }
    /// <summary>لبطاقة «نسخة الجهاز»: أعداد وتواريخ بس.</summary>
    public static object? Card(MirrorConfig cfg) => Last(cfg) is { Off: false } s ? new { at = s.At, err = s.Err, n = s.Periods.Sum(p => p.N), mb = Math.Round(s.Periods.Sum(p => p.Bytes) / 1048576.0, 1), ok = s.Periods.Count(p => p.Ok), all = s.Periods.Count, stale = !DateTime.TryParse(s.At, System.Globalization.CultureInfo.InvariantCulture, System.Globalization.DateTimeStyles.None, out var at) || (Scheduler.NowCairo() - at).TotalDays > 7, bad = s.Periods.Where(p => !p.Ok).Select(p => p.Kind + " " + p.Y + (p.Note.Length > 0 ? ": " + p.Note : "")).Take(6) } : null;
    public static string Md5(byte[] b) => Convert.ToHexString(MD5.HashData(b)).ToLowerInvariant();
    public static string RowHash(string r, string bh) => Md5(Encoding.UTF8.GetBytes(r + "|" + bh));
    public static string Total(IEnumerable<(string K, string H)> rows) => Md5(Encoding.ASCII.GetBytes(string.Concat(rows.Select(x => (B: Encoding.UTF8.GetBytes(x.K), x.H)).OrderBy(x => x.B, Cmp).Select(x => x.H))));
    static readonly Comparer<byte[]> Cmp = Comparer<byte[]>.Create((a, b) => a.AsSpan().SequenceCompareTo(b));   // ترتيب "C" بتاع Postgres = بايتات UTF-8
    static string FileFor(string dir, string kind, int y) => Path.Combine(dir, $"arc_{kind}_{y}.jsonl.gz");

    public const string Ddl = @"create schema if not exists mirror;
create table if not exists mirror.arc_blob (h text primary key check (h ~ '^[0-9a-f]{32}$'), b bytea not null);
create table if not exists mirror.arc_row (kind text not null, k text not null, h text not null, y int not null, r text not null, bh text not null, at timestamptz not null default clock_timestamp(), primary key (kind, k, h));
create index if not exists arc_row_y on mirror.arc_row (kind, y);
create or replace function mirror.arc_guard() returns trigger language plpgsql as $f$ begin
  if tg_op = 'UPDATE' then
    if tg_table_name = 'arc_blob' then if new.h = old.h and md5(new.b) = old.h and md5(old.b) <> old.h then return new; end if;
    elsif (new.kind, new.k, new.h, new.y, new.at) is not distinct from (old.kind, old.k, old.h, old.y, old.at) and md5(new.r || '|' || new.bh) = old.h and md5(old.r || '|' || old.bh) <> old.h then return new; end if;
  end if;
  raise exception 'أرشيف الإقرارات والفواتير: المسح والتعديل ممنوعين'; end $f$;
do $d$ declare t text; begin foreach t in array array['arc_blob', 'arc_row'] loop
  if not exists (select 1 from pg_trigger where tgname = 'arc_guard' and tgrelid = ('mirror.' || t)::regclass) then
    execute format('create trigger arc_guard before delete or truncate on mirror.%I for each statement execute function mirror.arc_guard()', t); execute format('alter table mirror.%I enable always trigger arc_guard', t);
    execute format('create trigger arc_guard_u before update on mirror.%I for each row execute function mirror.arc_guard()', t); execute format('alter table mirror.%I enable always trigger arc_guard_u', t); end if; end loop; end $d$;";

    /// <summary>رقم ثابت للنسخة دي (عشوائي) + رقم الجهاز من النظام نفسه (MachineGuid في ويندوز · /etc/machine-id في لينكس) — مش اسم الجهاز: الاسم بيتغيّر وبيتكرر. نسختين على نفس الجهاز = جهاز واحد. من غير رقم ⇒ مفيش تأكيد.</summary>
    public (string Dev, string Mach) Device()
    {
        var m = MachineId(); if (m.Length < 8) return ("", "");
        var f = Path.Combine(_cfg.BaseDir, "data", "device.id"); string id = "";
        try { if (File.Exists(f)) id = File.ReadAllText(f).Trim(); } catch { }
        if (id.Length != 32) { id = Guid.NewGuid().ToString("N"); Directory.CreateDirectory(Path.GetDirectoryName(f)!); File.WriteAllText(f, id); }
        static string H(string s) => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(s))).ToLowerInvariant()[..32];
        return (H("dev|" + m + "|" + id), H("mach|" + m));
    }
    public static Func<string> MachineId { get; set; } = () =>
    {
        try
        {
            if (OperatingSystem.IsWindows()) { using var k = Microsoft.Win32.RegistryKey.OpenBaseKey(Microsoft.Win32.RegistryHive.LocalMachine, Microsoft.Win32.RegistryView.Registry64).OpenSubKey(@"SOFTWARE\Microsoft\Cryptography"); return (k?.GetValue("MachineGuid") as string ?? "").Trim().ToLowerInvariant(); }
            return File.Exists("/etc/machine-id") ? File.ReadAllText("/etc/machine-id").Trim() : "";
        }
        catch { return ""; }
    };

    async Task<T?> One<T>(NpgsqlConnection c, string sql, CancellationToken ct, params object[] a) { await using var q = new NpgsqlCommand(sql, c) { CommandTimeout = 300 }; foreach (var x in a) q.Parameters.AddWithValue(x); return await q.ExecuteScalarAsync(ct) is T v ? v : default; }

    /// <summary>الدورة كاملة. rpc = نداء السحابة (mirror_arc_confirm) أو null (أرشفة من غير تأكيد). null = الملف 906 لسه ما وصلش للجهاز.</summary>
    public async Task<Status?> RunAsync(Func<string, object, Task<JsonDocument>>? rpc, CancellationToken ct = default)
    {
        await using var c = new NpgsqlConnection(_conn); await c.OpenAsync(ct);
        if (!await One<bool>(c, "select to_regprocedure('public._tax_arc_man(timestamptz)') is not null", ct)) return null;
        if (!await One<bool>(c, "select public._p2_on('tax_arc')", ct)) return Save(new(true, Now(), new(), ""));
        await using (var q = new NpgsqlCommand(Ddl, c)) await q.ExecuteNonQueryAsync(ct);
        var err = ""; var dirOk = true; try { Directory.CreateDirectory(Dir); } catch (Exception e) { dirOk = false; err = "فولدر الأرشيف مش متاح: " + e.Message; }
        if (dirOk) await ImportDirAsync(c, ct);
        var periods = new List<(string K, int Y)>();
        await using (var q = new NpgsqlCommand("select kind, y from public._tax_arc_man() order by 1, 2", c) { CommandTimeout = 300 }) await using (var r = await q.ExecuteReaderAsync(ct)) while (await r.ReadAsync(ct)) periods.Add((r.GetString(0), r.GetInt32(1)));
        var (exp, expErr) = rpc == null ? (null, "") : await ExpectedAsync(rpc); if (expErr.Length > 0) err = expErr;
        if (exp != null) foreach (var x in exp.Keys) if (!periods.Contains(x)) periods.Add(x);   // فترة عند السحابة ومش عند الجهاز ⇒ لازم تبان
        var res = new List<(Period P, string H)>();
        foreach (var (kind, y) in periods)
        {
            ct.ThrowIfCancellationRequested(); var (cur, missing, bad0) = await CaptureAsync(c, kind, y, ct);
            if (exp != null && exp.TryGetValue((kind, y), out var want) && want > cur.Count + missing + bad0) missing = want - cur.Count - bad0;
            var fixedN = await RepairAsync(c, kind, y, ct); if (fixedN > 0) _log($"الأرشيف: اتصلّح {fixedN} صف تالف في {kind} {y}");
            var (n, bytes, h, bad) = await ReadBackAsync(c, kind, y, cur, ct); bad += bad0; var fok = false; var note = "";
            if (dirOk && bad == 0) try { fok = await FileAsync(c, kind, y, ct); if (!fok) note = "ملف الأرشيف ما اتقراش سليم"; } catch (Exception e) when (e is IOException or UnauthorizedAccessException or InvalidDataException) { note = e.Message; }
            if (missing > 0) note = missing + " صف ناقص على الجهاز (ما وصلش من السحابة أو محتواه مش موجود)"; else if (bad > 0) note = bad + " صف بصمته مش مظبوطة";
            res.Add((new(kind, y, n, bytes, missing, bad, fok, false, note), h));
        }
        if (rpc != null && expErr.Length == 0)
            try
            {
                var (dev, mach) = Device();
                using var d = await rpc("mirror_arc_confirm", new { p = new { dev, mach, name = Environment.MachineName, ver = MirrorConfig.Version, fin = true, rows = res.Where(x => x.P.Missing == 0 && x.P.Bad == 0).Select(x => new { kind = x.P.Kind, y = x.P.Y, n = x.P.N, h = x.H, file_ok = x.P.FileOk }) } });
                var ok = new HashSet<(string, int)>(); if (d.RootElement.TryGetProperty("rows", out var rs)) foreach (var x in rs.EnumerateArray()) if (x.GetProperty("ok").GetBoolean()) ok.Add((x.GetProperty("kind").GetString()!, x.GetProperty("y").GetInt32()));
                if (d.RootElement.TryGetProperty("err", out var er)) err = er.GetString() ?? "";
                res = res.Select(x => (x.P with { Ok = ok.Contains((x.P.Kind, x.P.Y)), Note = ok.Contains((x.P.Kind, x.P.Y)) || x.P.Note.Length > 0 ? x.P.Note : "لسه مختلف عن السحابة — بيتراجع مع المزامنة الجاية" }, x.H)).ToList();
            }
            catch (Exception e) when (e is CloudApiException or HttpRequestException or IOException) { err = Why(e); }
        var st = Save(new(false, Now(), res.Select(x => x.P).ToList(), err));
        if (st.Periods.Count > 0) _log($"أرشيف الإقرارات والفواتير: {st.Periods.Sum(p => p.N)} صف في {st.Periods.Count} فترة · مؤكد {st.Periods.Count(p => p.Ok)}" + (err.Length > 0 ? " · " + err : ""));
        return st;
    }
    static string Why(Exception e) => e is CloudApiException { } c && (c.Code is "PGRST202" or "42883" || c.Status == 404) ? "السحابة لسه من غير ملف 906" : e.Message;
    /// <summary>الفترات اللي السحابة مستنياها وعدد صفوف كل واحدة (من غير بصمات).</summary>
    async Task<(Dictionary<(string, int), int>? Exp, string Err)> ExpectedAsync(Func<string, object, Task<JsonDocument>> rpc)
    {
        try
        {
            var (dev, mach) = Device(); if (dev.Length == 0) return (null, "رقم الجهاز مش متاح من النظام — مفيش تأكيد للسحابة");
            using var d = await rpc("mirror_arc_confirm", new { p = new { dev, mach, rows = Array.Empty<object>() } }); if (!d.RootElement.TryGetProperty("rows", out var rs)) return (null, d.RootElement.TryGetProperty("err", out var e) ? e.GetString() ?? "" : "السحابة موقّفة تأكيد الأرشيف");
            return (rs.EnumerateArray().ToDictionary(x => (x.GetProperty("kind").GetString()!, x.GetProperty("y").GetInt32()), x => x.GetProperty("n").GetInt32()), "");
        }
        catch (Exception e) when (e is CloudApiException or HttpRequestException or IOException) { return (null, Why(e)); }
    }
    /// <summary>كل فترات الأرشيف متكتوبة ومقروءة سليمة في فولدر النسخ الحالي؟ ⇒ النسخة اليومية ما تكررش بياناتها. أي شك ⇒ false (البيانات تدخل النسخة).</summary>
    public async Task<bool> FilesCoverAsync(CancellationToken ct = default)
    {
        try
        {
            await using var c = new NpgsqlConnection(_conn); await c.OpenAsync(ct); if (!await One<bool>(c, "select to_regclass('mirror.arc_row') is not null", ct)) return true;
            var ps = new List<(string, int)>(); await using (var q = new NpgsqlCommand("select distinct kind, y from mirror.arc_row", c)) await using (var r = await q.ExecuteReaderAsync(ct)) while (await r.ReadAsync(ct)) ps.Add((r.GetString(0), r.GetInt32(1)));
            foreach (var (k, y) in ps) if (!await HasAll(FileFor(Dir, k, y), await WantAsync(c, k, y, ct))) return false;
            return true;
        }
        catch { return false; }
    }
    /// <summary>قبل كل نسخة يومية: عدد صفوف كل فترة جوه القاعدة نفسها (mirror.state) ⇒ بعد الاسترجاع نعرف الناقص حتى لو فولدر archive مش موجود.</summary>
    public async Task SumAsync(CancellationToken ct = default)
    {
        await using var c = new NpgsqlConnection(_conn); await c.OpenAsync(ct); if (!await One<bool>(c, "select to_regclass('mirror.arc_row') is not null and to_regclass('mirror.state') is not null", ct)) return;
        await using var q = new NpgsqlCommand("insert into mirror.state (k, v, at) select 'arc_sum', coalesce(jsonb_object_agg(g.p, g.n), '{}'), now() from (select kind || ' ' || y p, count(*) n from mirror.arc_row group by 1) g on conflict (k) do update set v = excluded.v, at = now() where mirror.state.v is distinct from excluded.v", c); await q.ExecuteNonQueryAsync(ct);
    }
    /// <summary>صفوف أرشيف كانت موجودة وقت النسخة ومش موجودة دلوقتي: (العدد، «نوع سنة» × العدد). 0 = كله رجع.</summary>
    public async Task<(long N, string What)> LostAsync(CancellationToken ct = default)
    {
        await using var c = new NpgsqlConnection(_conn); await c.OpenAsync(ct); if (!await One<bool>(c, "select to_regclass('mirror.arc_row') is not null and to_regclass('mirror.state') is not null", ct)) return (0, "");
        await using var q = new NpgsqlCommand("select coalesce(sum(z.m), 0)::bigint, coalesce(string_agg(z.p || ' (' || z.m || ')', '، ' order by z.p), '') from (select e.key p, e.value::bigint - (select count(*) from mirror.arc_row r where r.kind || ' ' || r.y = e.key) m from mirror.state s, jsonb_each_text(s.v) e where s.k = 'arc_sum') z where z.m > 0", c);
        await using var r = await q.ExecuteReaderAsync(ct); await r.ReadAsync(ct); return (r.GetInt64(0), r.GetString(1));
    }
    /// <summary>بعد استرجاع نسخة: محتوى الأرشيف بيرجع من ملفاته.</summary>
    public async Task<int> ImportAllAsync(CancellationToken ct = default)
    {
        if (!Directory.Exists(Dir)) return 0; await using var c = new NpgsqlConnection(_conn); await c.OpenAsync(ct); await using (var q = new NpgsqlCommand(Ddl, c)) await q.ExecuteNonQueryAsync(ct); return await ImportDirAsync(c, ct);
    }
    async Task<int> ImportDirAsync(NpgsqlConnection c, CancellationToken ct)
    {
        var all = 0;
        foreach (var f in Directory.GetFiles(Dir, "arc_*.jsonl.gz")) try { var n = await ImportAsync(c, f, ct); all += n; if (n > 0) _log($"الأرشيف: رجع {n} صف من {Path.GetFileName(f)}"); } catch (Exception e) when (e is IOException or InvalidDataException or JsonException or FormatException) { _log("الأرشيف: ملف تالف وهيتكتب تاني " + Path.GetFileName(f)); }
        return all;
    }
    /// <summary>محتوى أو صف بصمته مش مظبوطة في القاعدة (تلف قرص) ⇒ نسخة سليمة من الجدول الأصلي أو من ملف الأرشيف. القاعدة نفسها بترفض أي تعديل غير محتوى بصمته هي الأصلية.</summary>
    async Task<int> RepairAsync(NpgsqlConnection c, string kind, int y, CancellationToken ct)
    {
        var blobs = new Dictionary<string, string>(StringComparer.Ordinal); var rows = new HashSet<string>(StringComparer.Ordinal);
        await using (var q = new NpgsqlCommand("select r.k, r.h, r.bh, r.bh <> '' and md5(b.b) is distinct from r.bh, md5(r.r || '|' || r.bh) <> r.h from mirror.arc_row r left join mirror.arc_blob b on b.h = r.bh and r.bh <> '' where r.kind = $1 and r.y = $2 and ((r.bh <> '' and md5(b.b) is distinct from r.bh) or md5(r.r || '|' || r.bh) <> r.h)", c) { CommandTimeout = 600 })
        { q.Parameters.AddWithValue(kind); q.Parameters.AddWithValue(y); await using var r = await q.ExecuteReaderAsync(ct); while (await r.ReadAsync(ct)) { if (r.GetBoolean(3)) blobs[r.GetString(2)] = r.GetString(0); if (r.GetBoolean(4)) rows.Add(r.GetString(0) + "\n" + r.GetString(1)); } }
        if (blobs.Count + rows.Count == 0) return 0; var n = 0;
        async Task Blob(string h, byte[] b)
        {
            await using var u = new NpgsqlCommand("insert into mirror.arc_blob as t (h, b) values ($1, $2) on conflict (h) do update set b = excluded.b", c); u.Parameters.AddWithValue(h); u.Parameters.AddWithValue(b); n += await u.ExecuteNonQueryAsync(ct); blobs.Remove(h);
        }
        foreach (var (h, k) in blobs.ToList()) if (await One<byte[]>(c, "select public._tax_arc_blob($1, $2)", ct, kind, k) is { } b && Md5(b) == h) await Blob(h, b);
        if (blobs.Count + rows.Count == 0 || !File.Exists(FileFor(Dir, kind, y))) return n;
        try
        {
            await foreach (var (l, b) in ReadFileAsync(FileFor(Dir, kind, y)))
            {
                if (b != null && blobs.ContainsKey(l.bh)) await Blob(l.bh, b);
                if (rows.Contains(l.k + "\n" + l.h)) { await using var u = new NpgsqlCommand("update mirror.arc_row set r = $4, bh = $5 where kind = $1 and k = $2 and h = $3", c); foreach (var v in new object[] { kind, l.k, l.h, l.r, l.bh }) u.Parameters.AddWithValue(v); n += await u.ExecuteNonQueryAsync(ct); }
            }
        }
        catch (Exception e) when (e is IOException or InvalidDataException or JsonException or FormatException) { _log("الأرشيف: الإصلاح من الملف وقف — " + e.Message); }
        return n;
    }
    static string Now() => Scheduler.NowCairo().ToString("yyyy-MM-dd HH:mm");
    Status Save(Status s) { try { Directory.CreateDirectory(Path.GetDirectoryName(StatePath(_cfg))!); File.WriteAllText(StatePath(_cfg), JsonSerializer.Serialize(s)); } catch { } return s; }

    async Task<(Dictionary<string, string> Cur, int Missing, int Bad)> CaptureAsync(NpgsqlConnection c, string kind, int y, CancellationToken ct)
    {
        var rows = new List<(string K, string R, string Bh)>();
        await using (var q = new NpgsqlCommand("select k, r, bh from public._tax_arc_rows($1, $2)", c) { CommandTimeout = 300 })
        { q.Parameters.AddWithValue(kind); q.Parameters.AddWithValue(y); await using var r = await q.ExecuteReaderAsync(ct); while (await r.ReadAsync(ct)) rows.Add((r.GetString(0), r.GetString(1), r.GetString(2))); }
        var have = new HashSet<string>(StringComparer.Ordinal); await using (var q = new NpgsqlCommand("select h from mirror.arc_blob", c)) await using (var r = await q.ExecuteReaderAsync(ct)) while (await r.ReadAsync(ct)) have.Add(r.GetString(0));
        var cur = new Dictionary<string, string>(StringComparer.Ordinal); int missing = 0, bad = 0;
        await using var tx = await c.BeginTransactionAsync(ct);
        foreach (var (k, rt, bh) in rows)
        {
            if (bh.Length > 0 && !have.Contains(bh))
            {
                var b = await One<byte[]>(c, "select public._tax_arc_blob($1, $2)", ct, kind, k);
                if (b == null) { missing++; continue; }
                if (Md5(b) != bh) { bad++; continue; }
                await using var ib = new NpgsqlCommand("insert into mirror.arc_blob (h, b) values ($1, $2) on conflict do nothing", c, tx); ib.Parameters.AddWithValue(bh); ib.Parameters.AddWithValue(b); await ib.ExecuteNonQueryAsync(ct); have.Add(bh);
            }
            var h = RowHash(rt, bh); cur[k] = h;
            await using var ir = new NpgsqlCommand("insert into mirror.arc_row (kind, k, h, y, r, bh) values ($1, $2, $3, $4, $5, $6) on conflict do nothing", c, tx);
            foreach (var v in new object[] { kind, k, h, y, rt, bh }) ir.Parameters.AddWithValue(v); await ir.ExecuteNonQueryAsync(ct);
        }
        await tx.CommitAsync(ct); return (cur, missing, bad);
    }
    /// <summary>قراءة تانية من الأرشيف نفسه وإعادة حساب كل البصمات من المحتوى.</summary>
    static async Task<(int N, long Bytes, string H, int Bad)> ReadBackAsync(NpgsqlConnection c, string kind, int y, Dictionary<string, string> cur, CancellationToken ct)
    {
        var L = new List<(string, string)>(); long bytes = 0; int bad = 0;
        await using var q = new NpgsqlCommand("select r.k, r.h, r.r, r.bh, b.b from mirror.arc_row r left join mirror.arc_blob b on b.h = r.bh and r.bh <> '' where r.kind = $1 and r.y = $2", c) { CommandTimeout = 600 }; q.Parameters.AddWithValue(kind); q.Parameters.AddWithValue(y);
        await using var r = await q.ExecuteReaderAsync(ct);
        while (await r.ReadAsync(ct))
        {
            var k = r.GetString(0); if (!cur.TryGetValue(k, out var want) || want != r.GetString(1)) continue;
            var b = r.IsDBNull(4) ? null : r.GetFieldValue<byte[]>(4); var bh = b == null ? "" : Md5(b); bytes += b?.Length ?? 0;
            if (bh != r.GetString(3) || RowHash(r.GetString(2), bh) != want) { bad++; continue; }
            L.Add((k, want));
        }
        bad += cur.Count - L.Count - bad; return (L.Count, bytes, Total(L), bad);
    }

    static readonly JsonSerializerOptions J = new() { Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping };
    sealed record Line(string kind, string k, string h, int y, string r, string bh, string? b);
    /// <summary>قراءة ملف أرشيف: كل سطر بصمته بتتحسب من محتواه؛ سطر غلط ⇒ InvalidDataException.</summary>
    static async IAsyncEnumerable<(Line L, byte[]? B)> ReadFileAsync(string path)
    {
        await using var fs = File.OpenRead(path); await using var gz = new GZipStream(fs, CompressionMode.Decompress); using var rd = new StreamReader(gz, Encoding.UTF8); var seen = new HashSet<string>(StringComparer.Ordinal); var end = -1; var n = 0;
        while (await rd.ReadLineAsync() is { } s)
        {
            if (end >= 0) throw new InvalidDataException("after-end"); if (s.StartsWith("{\"end\":", StringComparison.Ordinal)) { using var d = JsonDocument.Parse(s); end = d.RootElement.GetProperty("end").GetInt32(); continue; }
            var l = JsonSerializer.Deserialize<Line>(s) ?? throw new InvalidDataException("line"); var b = l.b == null ? null : Convert.FromBase64String(l.b); n++;
            if (b != null) { if (Md5(b) != l.bh) throw new InvalidDataException("blob"); seen.Add(l.bh); } else if (l.bh.Length > 0 && !seen.Contains(l.bh)) throw new InvalidDataException("no-blob");
            if (RowHash(l.r, l.bh) != l.h) throw new InvalidDataException("row"); yield return (l, b);
        }
        if (end != n) throw new InvalidDataException("truncated");
    }
    /// <summary>ملف الفترة فيه كل نسخ الصفوف ومقروء سليم؟ غير كده ⇒ يتكتب من الأول (مؤقت ⇒ قراءة تانية ⇒ تبديل).</summary>
    async Task<bool> FileAsync(NpgsqlConnection c, string kind, int y, CancellationToken ct)
    {
        var want = await WantAsync(c, kind, y, ct);
        var file = FileFor(Dir, kind, y); if (await HasAll(file, want)) return true;
        var tmp = file + ".tmp";
        await using (var fs = new FileStream(tmp, FileMode.Create, FileAccess.Write, FileShare.None))
        {
            await using (var gz = new GZipStream(fs, CompressionLevel.Optimal, leaveOpen: true)) await using (var w = new StreamWriter(gz, new UTF8Encoding(false)))
            {
                await using var q = new NpgsqlCommand("select r.k, r.h, r.r, r.bh, b.b from mirror.arc_row r left join mirror.arc_blob b on b.h = r.bh and r.bh <> '' where r.kind = $1 and r.y = $2 order by r.at, r.k", c) { CommandTimeout = 600 }; q.Parameters.AddWithValue(kind); q.Parameters.AddWithValue(y);
                await using var r = await q.ExecuteReaderAsync(ct); var seen = new HashSet<string>(StringComparer.Ordinal); var n = 0;
                while (await r.ReadAsync(ct)) { var bh = r.GetString(3); var b = r.IsDBNull(4) || !seen.Add(bh) ? null : Convert.ToBase64String(r.GetFieldValue<byte[]>(4)); await w.WriteAsync(JsonSerializer.Serialize(new Line(kind, r.GetString(0), r.GetString(1), y, r.GetString(2), bh, b), J) + "\n"); n++; }
                await w.WriteAsync("{\"end\":" + n + "}\n");
            }
            fs.Flush(true);
        }
        if (!await HasAll(tmp, want)) { File.Delete(tmp); return false; }
        File.Move(tmp, file, true); return true;
    }
    static async Task<HashSet<string>> WantAsync(NpgsqlConnection c, string kind, int y, CancellationToken ct)
    {
        var want = new HashSet<string>(StringComparer.Ordinal);
        await using (var q = new NpgsqlCommand("select k || chr(10) || h from mirror.arc_row where kind = $1 and y = $2", c)) { q.Parameters.AddWithValue(kind); q.Parameters.AddWithValue(y); await using var r = await q.ExecuteReaderAsync(ct); while (await r.ReadAsync(ct)) want.Add(r.GetString(0)); }
        return want;
    }
    static async Task<bool> HasAll(string file, HashSet<string> want)
    {
        if (!File.Exists(file)) return false; var got = new HashSet<string>(StringComparer.Ordinal);
        try { await foreach (var (l, _) in ReadFileAsync(file)) got.Add(l.k + "\n" + l.h); } catch (Exception e) when (e is InvalidDataException or JsonException or FormatException or EndOfStreamException) { return false; }
        return want.IsSubsetOf(got);
    }
    /// <summary>القاعدة رجعت لنسخة أقدم (أو جهاز جديد نقلنا له الملفات) ⇒ الناقص بيرجع من الملف.</summary>
    static async Task<int> ImportAsync(NpgsqlConnection c, string file, CancellationToken ct)
    {
        var have = new HashSet<string>(StringComparer.Ordinal); await using (var q = new NpgsqlCommand("select kind || chr(10) || k || chr(10) || h from mirror.arc_row", c)) await using (var r = await q.ExecuteReaderAsync(ct)) while (await r.ReadAsync(ct)) have.Add(r.GetString(0));
        var n = 0; await using var tx = await c.BeginTransactionAsync(ct);
        await foreach (var (l, b) in ReadFileAsync(file))
        {
            if (b != null) { await using var ib = new NpgsqlCommand("insert into mirror.arc_blob (h, b) select $1, $2 where not exists (select 1 from mirror.arc_blob where h = $1)", c, tx); ib.Parameters.AddWithValue(l.bh); ib.Parameters.AddWithValue(b); if (!have.Contains(l.kind + "\n" + l.k + "\n" + l.h)) await ib.ExecuteNonQueryAsync(ct); }
            if (have.Contains(l.kind + "\n" + l.k + "\n" + l.h)) continue;
            await using var ir = new NpgsqlCommand("insert into mirror.arc_row (kind, k, h, y, r, bh) values ($1, $2, $3, $4, $5, $6) on conflict do nothing", c, tx); foreach (var v in new object[] { l.kind, l.k, l.h, l.y, l.r, l.bh }) ir.Parameters.AddWithValue(v); n += await ir.ExecuteNonQueryAsync(ct);
        }
        await tx.CommitAsync(ct); return n;
    }
}
