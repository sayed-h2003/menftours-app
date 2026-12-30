// Smart Manager Local Mirror — النسخة اليومية المحلية: pg_dump -Fc من القاعدة المحلية (مش من Supabase ⇒ صفر خروج) لفولدر المالك
//   الملف بيتكتب الأول في data\tmp (pg_dump/pg_restore ما بيعرفوش المسارات العربي على ويندوز) ثم بيتنقل لفولدر المالك · من غير بيانات app_secrets
//   الاسترجاع: RestoreAsync ⇒ قاعدة جانبية smp_restore + عدّ الجداول والصفوف (القاعدة الحالية ما بتتلمسش) · SwapAsync ⇒ تبديلها بالحالية والقديمة بتفضل باسم <db>_old
//   (0.4.3) المرفقات: attachments\ جنب الملفات — الجديد بس كل يوم (FilesBackup في Files.cs)، وبترجع الناقص بعد التبديل
//   smp_YYYY-MM-DD.dump · تحقق pg_restore --list · احتفاظ N يوم + نسخة أول الشهر M شهر · backup.log جنب الملفات
using System.Text.RegularExpressions;
using Npgsql;

namespace Mirror;

public sealed class BackupService
{
    readonly MirrorConfig _cfg; readonly LocalSecrets _sec; readonly Action<string> _log;
    public BackupService(MirrorConfig cfg, LocalSecrets sec, Action<string> log) { _cfg = cfg; _sec = sec; _log = log; }
    public static string FileName(DateOnly d) => "smp_" + d.ToString("yyyy-MM-dd") + ".dump";
    public string? LastFile() { try { return Directory.Exists(_cfg.BackupDirR) ? Directory.GetFiles(_cfg.BackupDirR, "smp_????-??-??.dump").OrderBy(f => f, StringComparer.Ordinal).LastOrDefault() : null; } catch { return null; } }

    /// <summary>(0.5.0) نسخة احتياطية شغالة دلوقتي؟ (بعد المزامنة بتشتغل في الخلفية من غير IMirrorHost.Busy)</summary>
    public static bool Running => Gate.CurrentCount == 0;
    static readonly SemaphoreSlim Gate = new(1, 1);   // نسخة واحدة في المرة (اليدوي + المجدول كانوا بيكتبوا في نفس الملف المؤقت)
    public async Task<(bool ok, string msg)> RunAsync(DateOnly? day = null, bool force = false)
    {
        await Gate.WaitAsync(); try { return await RunCoreAsync(day, force); } finally { Gate.Release(); }
    }
    async Task<(bool ok, string msg)> RunCoreAsync(DateOnly? day, bool force)
    {
        var d = day ?? DateOnly.FromDateTime(DateTime.Now); var dir = _cfg.BackupDirR;
        try { Directory.CreateDirectory(dir); } catch (Exception e) { return Log(false, "فولدر النسخة مش متاح (" + dir + "): " + e.Message + " — لو هارد خارجي وصّله وهنعيد المحاولة"); }
        var file = Path.Combine(dir, FileName(d));
        if (File.Exists(file) && !force) return (true, "نسخة النهاردة موجودة: " + Path.GetFileName(file));
        var tmpDir = Path.Combine(_cfg.BaseDir, "data", "tmp"); Directory.CreateDirectory(tmpDir);
        var tmp = _cfg.Tool(Path.Combine(tmpDir, "backup.part"));
        var env = new Dictionary<string, string> { ["PGPASSWORD"] = _sec.MirrorPw, ["PGCLIENTENCODING"] = "UTF8" };
        var t0 = DateTime.UtcNow;
        // (906) محتوى أرشيف الإقرارات والفواتير موجود سليم في archive\ جنب النسخ ⇒ ما بيتكررش في كل نسخة يومية؛ أي شك في الملفات ⇒ بيدخل النسخة عادي
        //   وجهاز واحد بيكفي ⇒ نسخة كاملة بيه كل أسبوع وأول كل شهر (اللي بتفضل بالشهور): ملف واحد يرجّع كل حاجة على جهاز جديد حتى من غير فولدر archive
        var arc = new ArchiveService(_cfg, DeltaSync.Conn(_cfg, _sec), _log); try { await arc.SumAsync(); } catch (Exception e) { _log("عدّ الأرشيف قبل النسخة: " + e.GetType().Name); }
        var full = d.Day == 1 || LastFull(dir) is not { } lf || lf == d || lf <= d.AddDays(-7) || !await arc.FilesCoverAsync(); var noArc = !full ? new[] { "--exclude-table-data=mirror.arc_blob", "--exclude-table-data=mirror.arc_row" } : Array.Empty<string>();
        var r = await Proc.RunAsync(_cfg.PgBin("pg_dump"), new[] { "-h", "127.0.0.1", "-p", _cfg.PgPort.ToString(), "-U", "mirror", "-d", _cfg.DbName, "-Fc", "-Z", "6", "--schema=public", "--schema=mirror", "--no-owner", "--exclude-table-data=public.app_secrets", "-f", tmp }.Concat(noArc), env, timeoutSec: 1800);
        if (!r.Ok) { try { File.Delete(tmp); } catch { } return Log(false, "pg_dump فشل: " + r.Tail); }
        var chk = await Proc.RunAsync(_cfg.PgBin("pg_restore"), new[] { "--list", tmp }, timeoutSec: 300);
        if (!chk.Ok) { try { File.Delete(tmp); } catch { } return Log(false, "الملف ما اتقراش بـ pg_restore --list: " + chk.Tail); }
        // القرص التاني (هارد خارجي): نسخ كامل ثم تبديل الاسم ⇒ لو اتفصل في النص النسخة القديمة سليمة
        var part = file + ".part";
        try { File.Copy(tmp, part, true); File.Move(part, file, true); }
        catch (Exception e) { try { File.Delete(part); } catch { } return Log(false, "كتابة النسخة في " + dir + ": " + e.Message); }
        finally { try { File.Delete(tmp); } catch { } }
        try { if (full) File.WriteAllText(FullMark(dir), Path.GetFileName(file)); } catch { }
        var mb = new FileInfo(file).Length / 1048576.0;
        var pruned = Prune(d);
        // (0.4.3) المرفقات: الجديد بس في attachments\ جنب ملفات القاعدة — تعذّرها ما بيوقعش نسخة القاعدة
        string att = ""; try { var (n, b, _) = FilesBackup.Copy(_cfg); if (n > 0) att = $" · المرفقات: {n} ملف جديد ({b / 1048576.0:0.0} MB)"; } catch (Exception e) { att = " · ⚠ المرفقات ما اتنسختش: " + e.Message; }
        return Log(true, $"{Path.GetFileName(file)} · {mb:0.0} MB · {(DateTime.UtcNow - t0).TotalSeconds:0}s" + att + (pruned > 0 ? $" · اتشال {pruned} نسخة قديمة" : ""));
    }

    // آخر نسخة فيها الأرشيف كامل: اسم الملف جنب النسخ (بيتنقل معاها)، والملف نفسه لازم لسه موجود
    static string FullMark(string dir) => Path.Combine(dir, "archive_full.txt");
    static DateOnly? LastFull(string dir) { try { var n = File.ReadAllText(FullMark(dir)).Trim(); return File.Exists(Path.Combine(dir, n)) && DateOnly.TryParseExact(n, "'smp_'yyyy-MM-dd'.dump'", out var d) ? d : null; } catch { return null; } }

    public const string RestoreDb = "smp_restore";
    public sealed record RestoreInfo(bool Ok, string Msg, int Tables, long Rows);
    Dictionary<string, string> Env(string db) => new() { ["PGHOST"] = "127.0.0.1", ["PGPORT"] = _cfg.PgPort.ToString(), ["PGUSER"] = "postgres", ["PGPASSWORD"] = _sec.MirrorPw, ["PGDATABASE"] = db, ["PGCLIENTENCODING"] = "UTF8", ["PGOPTIONS"] = "-c lc_messages=C", ["LC_ALL"] = "C" };
    Task<Proc.Result> Psql(string db, params string[] args) => Proc.RunAsync(_cfg.PgBin("psql"), new[] { "-qX", "-v", "ON_ERROR_STOP=1" }.Concat(args), Env(db));

    /// <summary>استرجاع ملف نسخة في قاعدة جانبية + التأكد من محتواها. القاعدة الحالية ما بتتغيّرش.</summary>
    public async Task<RestoreInfo> RestoreAsync(string file)
    {
        RestoreInfo Bad(string m) { _log("الاسترجاع ✖ " + m); return new(false, m, 0, 0); }
        if (!File.Exists(file)) return Bad("الملف مش موجود");
        var tmpDir = Path.Combine(_cfg.BaseDir, "data", "tmp"); Directory.CreateDirectory(tmpDir); var tmp = _cfg.Tool(Path.Combine(tmpDir, "restore.dump"));
        try
        {
            File.Copy(file, tmp, true);
            var chk = await Proc.RunAsync(_cfg.PgBin("pg_restore"), new[] { "--list", tmp }, timeoutSec: 300); if (!chk.Ok) return Bad("الملف مش نسخة سليمة: " + chk.Tail);
            var r = await Psql("postgres", "-c", $"drop database if exists {RestoreDb} with (force)", "-c", $"create database {RestoreDb}"); if (!r.Ok) return Bad(r.Tail);
            r = await Psql(RestoreDb, "-f", _cfg.Tool(Path.Combine(_cfg.BaseDir, "db", "01_bootstrap.sql")), "-c", "drop schema mirror cascade", "-c", "drop schema public cascade"); if (!r.Ok) return Bad(r.Tail);
            r = await Proc.RunAsync(_cfg.PgBin("pg_restore"), new[] { "-d", RestoreDb, "--no-owner", tmp }, Env(RestoreDb), timeoutSec: 3600);
            if (!r.Ok && !await FixFkAsync(r.Err)) return Bad("pg_restore: " + r.Tail);
            var (t, n) = await CountAsync(RestoreDb);
            _log($"الاسترجاع ✓ {Path.GetFileName(file)} ⇒ {t} جدول · {n} صف (في قاعدة جانبية)");
            return new(true, "", t, n);
        }
        catch (Exception e) { return Bad(e.Message); }
        finally { try { File.Delete(tmp); } catch { } }
    }
    /// <summary>جداول بتتنقل فاضية عمداً (محطات مسار، الأجهزة) وجداول تانية بتشاور عليها ⇒ المفتاح الأجنبي مش بيتبني وقت الاسترجاع مع إن البيانات سليمة. لو كل الأخطاء من النوع ده بنضيفه NOT VALID، وأي خطأ غيره = استرجاع فاشل.</summary>
    async Task<bool> FixFkAsync(string err)
    {
        var e = err.Replace("\r", ""); int all = Regex.Matches(e, @"^pg_restore: error:", RegexOptions.Multiline).Count;
        var fk = Regex.Matches(e, @"^pg_restore: error: could not execute query: ERROR: .*violates foreign key constraint[^\n]*\n(?:DETAIL:[^\n]*\n)?Command was: (ALTER TABLE ONLY [^;]*? FOREIGN KEY [^;]*);", RegexOptions.Multiline);
        if (fk.Count == 0 || fk.Count != all) return false;
        foreach (Match m in fk) { var r = await Psql(RestoreDb, "-c", m.Groups[1].Value + " NOT VALID"); if (!r.Ok) return false; }
        _log($"الاسترجاع: {fk.Count} ربط بين الجداول رجع من غير مراجعة القديم (جداول بتتنقل فاضية)"); return true;
    }
    public async Task<(int tables, long rows)> CountAsync(string db)
    {
        await using var c = new NpgsqlConnection($"Host=127.0.0.1;Port={_cfg.PgPort};Database={db};Username=mirror;Password={_sec.MirrorPw};Pooling=false;Command Timeout=600"); await c.OpenAsync();
        await using var q = new NpgsqlCommand("select count(*)::int, coalesce(sum((xpath('/row/c/text()', query_to_xml(format('select count(*) c from public.%I', relname), false, true, '')))[1]::text::bigint), 0)::bigint from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and relname <> 'app_secrets'", c);
        await using var r = await q.ExecuteReaderAsync(); await r.ReadAsync(); return (r.GetInt32(0), r.GetInt64(1));
    }
    /// <summary>القاعدة المسترجعة تبقى هي الحالية؛ الحالية بتفضل باسم &lt;db&gt;_old (نسخة واحدة). PostgREST لازم يكون واقف.</summary>
    public async Task<(bool ok, string msg)> SwapAsync()
    {
        NpgsqlConnection.ClearAllPools(); var db = _cfg.DbName; var old = db + "_old";
        var r = await Psql("postgres", "-c", $"select pg_terminate_backend(pid) from pg_stat_activity where datname in ('{db}', '{RestoreDb}') and pid <> pg_backend_pid()",
            "-c", $"drop database if exists \"{old}\" with (force)", "-c", $"alter database \"{db}\" rename to \"{old}\"", "-c", $"alter database {RestoreDb} rename to \"{db}\"");
        if (!r.Ok) { await Psql("postgres", "-c", $"alter database \"{old}\" rename to \"{db}\""); return Log(false, "تبديل القاعدة: " + r.Tail); }
        await DbInit.EnsureLocalAsync(_cfg, _sec); var warn = "";   // (906) الأرشيف بيرجع من ملفاته، والناقص بيتقال بوضوح (رسالة + backup.log)
        try
        {
            var arc = new ArchiveService(_cfg, DeltaSync.Conn(_cfg, _sec), _log); try { await arc.ImportAllAsync(); } catch (Exception e) { _log("أرشيف الإقرارات ما رجعش من ملفاته: " + e.GetType().Name); }
            var (n, what) = await arc.LostAsync();
            if (n > 0) { warn = $"الأرشيف المحلي ناقص بعد الاسترجاع: {n} سجل — {what}. النسخة دي من غير محتوى الأرشيف وفولدر archive مش موجود أو ناقص جنب النسخ: انقل فولدر archive لجنب النسخ ثم زامن، أو استرجع النسخة الكاملة" + (LastFull(_cfg.BackupDirR) is { } lf ? " " + FileName(lf) : "") + ". الموجود في السحابة بيتبني لوحده مع المزامنة الجاية."; Log(false, "بعد الاسترجاع: " + warn); }
        }
        catch (Exception e) { _log("فحص الأرشيف بعد الاسترجاع: " + e.GetType().Name); }
        try { var n = FilesBackup.Restore(_cfg); if (n > 0) _log("المرفقات: رجع " + n + " ملف ناقص من فولدر النسخ"); } catch (Exception e) { _log("المرفقات ما رجعتش من فولدر النسخ: " + e.Message); }
        _log("القاعدة المسترجعة بقت هي الحالية (القديمة محفوظة باسم " + old + ")"); return (true, warn);
    }

    // ── نسخ أقدم من منع هاشات كلمات السر: نسخة جديدة نضيفة متأكد منها بالاسترجاع، وبعدها المسح بضغطة من المدير (/_mirror/oldbackups) — عمرنا ما بنمسح لوحدنا ──
    string CleanMark => Path.Combine(_cfg.BaseDir, "data", "backup_clean.json");
    sealed record Mark(DateTime At, string File);
    Mark? ReadMark() { try { return File.Exists(CleanMark) ? System.Text.Json.JsonSerializer.Deserialize<Mark>(File.ReadAllText(CleanMark)) : null; } catch { return null; } }
    public const string HashSql = "select (select count(*) from public.store_rows where tbl in ('hb_users', 'hb_portal', 'app_users') and raw::text ~ '\"[a-f0-9]{64}\"') + (select count(*) from public.app_config where key = 'masar_station' and value::text ~ '[a-f0-9]{64}')";
    /// <summary>مرة واحدة بعد الترقية. بيرجع false لو لسه (الهارد مش متوصل، النسخة ما اتأكدتش…) ⇒ يتعاد مع المزامنة الجاية.</summary>
    public async Task<bool> CleanOnceAsync()
    {
        if (ReadMark() != null) return true;
        var at = DateTime.UtcNow; Directory.CreateDirectory(Path.GetDirectoryName(CleanMark)!); string file = "";
        if (LastFile() != null)
        {
            var day = DateOnly.FromDateTime(DateTime.Now); var (ok, _) = await RunAsync(day, force: true); if (!ok) return false;
            file = Path.Combine(_cfg.BackupDirR, FileName(day)); var r = await RestoreAsync(file); if (!r.Ok || r.Tables == 0 || r.Rows == 0) return false;
            try
            {
                await using var c = new NpgsqlConnection($"Host=127.0.0.1;Port={_cfg.PgPort};Database={RestoreDb};Username=mirror;Password={_sec.MirrorPw};Pooling=false;Command Timeout=300"); await c.OpenAsync();
                await using var q = new NpgsqlCommand(HashSql, c); if (Convert.ToInt64(await q.ExecuteScalarAsync()) != 0) { _log("النسخة الجديدة لسه فيها هاشات كلمات سر — النسخ القديمة زي ما هي"); return false; }
            }
            finally { await Psql("postgres", "-c", $"drop database if exists {RestoreDb} with (force)"); }
        }
        await File.WriteAllTextAsync(CleanMark, System.Text.Json.JsonSerializer.Serialize(new Mark(at, file))); return true;
    }
    /// <summary>النسخ اللي اتعملت قبل النسخة النضيفة. فاضي لو النضيفة مش موجودة دلوقتي (ما نعرضش مسح من غير بديل).</summary>
    public List<FileInfo> OldFiles()
    {
        var m = ReadMark(); if (m == null || m.File == "" || !File.Exists(m.File) || new FileInfo(m.File).Length == 0) return new();
        return new DirectoryInfo(Path.GetDirectoryName(m.File)!).GetFiles("smp_????-??-??.dump").Where(f => f.LastWriteTimeUtc < m.At && !f.FullName.Equals(new FileInfo(m.File).FullName, StringComparison.OrdinalIgnoreCase)).OrderBy(f => f.Name, StringComparer.Ordinal).ToList();
    }
    public string CleanFile => Path.GetFileName(ReadMark()?.File ?? "");
    /// <summary>بيمسح بالظبط اللي المستخدم شافه في العرض (بالاسم) ولسه في القايمة.</summary>
    public async Task<(int n, int failed)> DeleteOldAsync(ICollection<string> names)
    {
        int n = 0, bad = 0; foreach (var f in OldFiles().Where(f => names.Contains(f.Name))) try { f.Delete(); n++; } catch { bad++; }
        if (n > 0 && bad == 0) await Psql("postgres", "-c", $"drop database if exists \"{_cfg.DbName}_old\" with (force)");   // القاعدة القديمة من آخر استرجاع (لو موجودة) فيها نفس الحاجة
        _log($"النسخ القديمة: اتمسح {n}" + (bad > 0 ? $" · {bad} ما اتمسحش" : "")); return (n, bad);
    }

    /// <summary>الاحتفاظ: آخر RetentionDays يوم + نسخة أول كل شهر لمدة MonthlyKeepMonths. بيرجع عدد الملفات اللي اتشالت.</summary>
    public int Prune(DateOnly today)
    {
        int n = 0;
        foreach (var f in Directory.GetFiles(_cfg.BackupDirR, "smp_????-??-??.dump"))
        {
            if (!DateOnly.TryParseExact(Path.GetFileNameWithoutExtension(f)[4..], "yyyy-MM-dd", out var d)) continue;
            var keep = d >= today.AddDays(-_cfg.RetentionDays) || (d.Day == 1 && d >= today.AddMonths(-_cfg.MonthlyKeepMonths));
            if (!keep) { try { File.Delete(f); n++; } catch { } }
        }
        return n;
    }
    (bool, string) Log(bool ok, string msg)
    {
        _log((ok ? "النسخة اليومية ✓ " : "النسخة اليومية ✖ ") + msg);
        try { File.AppendAllText(Path.Combine(_cfg.BackupDirR, "backup.log"), DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss") + (ok ? "  OK  " : "  ERR ") + msg + Environment.NewLine); } catch { }
        return (ok, msg);
    }
}
