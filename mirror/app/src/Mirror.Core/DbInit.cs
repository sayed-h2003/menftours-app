// Smart Manager Local Mirror — تهيئة القاعدة المحلية وإعادة تطبيق ملفات الترحيل (نفس خطوات mirror/db/init_db.sh بالظبط، بس من البرنامج وبـ psql.exe المحمول):
//   ext/ ⇒ share/extension (شيمات pg_cron/pg_net/supabase_vault) · 00_roles · 01_bootstrap · 02_base_schema · كل supabase/NNN_*.sql بالترتيب (معاملة لكل ملف،
//   وإعادة من غير معاملة للملفات اللي فيها VACUUM/CONCURRENTLY) مع سجل mirror.applied · 99_post_replay
//   ApplyNewAsync(): بعد التحديث ⇒ بس الملفات اللي مش في السجل (التطابق التلقائي مع الأونلاين).
using System.Text.RegularExpressions;

namespace Mirror;

public sealed class DbInit
{
    readonly MirrorConfig _cfg; readonly LocalSecrets _sec; readonly Action<string> _log; readonly string _dbDir;
    public DbInit(MirrorConfig cfg, LocalSecrets sec, Action<string> log, string? dbScriptsDir = null) { _cfg = cfg; _sec = sec; _log = log; _dbDir = cfg.Tool(dbScriptsDir ?? Path.Combine(cfg.BaseDir, "db")); }

    Dictionary<string, string> Env(string? db = null) => new() { ["PGHOST"] = "127.0.0.1", ["PGPORT"] = _cfg.PgPort.ToString(), ["PGUSER"] = "postgres", ["PGPASSWORD"] = _sec.MirrorPw, ["PGDATABASE"] = db ?? "postgres", ["PGCLIENTENCODING"] = "UTF8" };
    Task<Proc.Result> Psql(string? db, IEnumerable<string> args, string? stdin = null, int timeout = 600) => Proc.RunAsync(_cfg.PgBin("psql"), new[] { "-qX", "-v", "ON_ERROR_STOP=1" }.Concat(args), Env(db), stdin, timeout);
    public async Task<string> ScalarAsync(string sql, string? db = null) { var r = await Psql(db ?? _cfg.DbName, new[] { "-At", "-c", sql }); return r.Ok ? r.Out.Trim() : throw new InvalidOperationException(r.Tail); }

    public async Task<bool> DbExistsAsync() { try { return await ScalarAsync("select 1 from pg_database where datname = '" + _cfg.DbName.Replace("'", "''") + "'", "postgres") == "1"; } catch { return false; } }

    /// <summary>أول مرة: الشيمات + القاعدة + الأدوار + البنية. بيرجع false لو حاجة أساسية فشلت.
    /// withBase=false: السحابة متضبّطة ⇒ الأدوار والشيمات بس، والبنية كلها بتيجي من mirror_schema في أول مزامنة (NNN_*.sql على قاعدة فاضية نصها بيفشل — REPLAY_NOTES).</summary>
    public async Task<bool> CreateAsync(bool withBase = true)
    {
        if (await CreateCoreAsync(withBase)) return true;
        // فشلت في النص ⇒ نمسح القاعدة الناقصة علشان المرة الجاية تبدأ من الأول (من غير كده كانت بتتحسب «جاهزة» وهي فاضية)
        await Psql("postgres", new[] { "-c", "drop database if exists \"" + _cfg.DbName + "\" with (force)" }); return false;
    }
    async Task<bool> CreateCoreAsync(bool withBase)
    {
        // الشيمات لازم تبقى في share/extension بتاع Postgres المحمول قبل create extension
        var share = await Proc.RunAsync(_cfg.PgBin("pg_config"), new[] { "--sharedir" });
        if (share.Ok) { var ext = Path.Combine(share.Out.Trim(), "extension"); try { foreach (var f in Directory.GetFiles(Path.Combine(_dbDir, "ext"))) File.Copy(f, Path.Combine(ext, Path.GetFileName(f)), true); } catch (Exception e) { _log("⚠ نسخ الشيمات لـ " + ext + ": " + e.Message); } }
        if (!await DbExistsAsync())
        {
            var r = await Psql("postgres", new[] { "-c", "create database \"" + _cfg.DbName + "\"" }); if (!r.Ok) { _log("إنشاء القاعدة فشل: " + r.Tail); return false; }
        }
        var roles = await Psql("postgres", new[] { "-v", "auth_pw=" + _sec.AuthenticatorPw, "-v", "mirror_pw=" + _sec.MirrorPw, "-f", Path.Combine(_dbDir, "00_roles.sql") }); if (!roles.Ok) { _log("الأدوار: " + roles.Tail); return false; }
        var boot = await Psql(_cfg.DbName, new[] { "-f", Path.Combine(_dbDir, "01_bootstrap.sql") }); if (!boot.Ok) { _log("01_bootstrap: " + boot.Tail); return false; }
        try { await LockdownAsync(DeltaSync.Conn(_cfg, _sec), _cfg.BaseDir); } catch (Exception e) { _log("97_lockdown: " + e.Message); return false; }   // قبل أي بنية: اللي هيتعمل بعد كده يتولد مقفول
        if (!withBase) { _log("القاعدة المحلية اتعملت — مستنية البنية والبيانات من أول مزامنة"); return true; }
        var baseS = await Psql(_cfg.DbName, new[] { "-f", Path.Combine(_dbDir, "02_base_schema.sql") }); if (!baseS.Ok) { _log("02_base_schema: " + baseS.Tail); return false; }
        _log("القاعدة المحلية اتعملت (" + _cfg.DbName + ") — الأدوار والشيمات والبنية الأساسية");
        return true;
    }

    /// <summary>الدخول أوفلاين: app_login المحلي بيوقّع الرمز بـ app_secrets.jwt_secret ⇒ لازم = سر PostgREST المحلي (السحابة ما بتبعتش app_secrets أبداً).
    /// + PostgREST يعيد قراءة الدوال (اتعملت بعد ما اشتغل). بتتعمل بعد كل تشغيل/مزامنة/استرجاع — والكتابة بس لو القيمة مختلفة.</summary>
    public static async Task EnsureLocalAsync(MirrorConfig cfg, LocalSecrets sec)
    {
        await LockdownAsync(DeltaSync.Conn(cfg, sec), cfg.BaseDir);   // الأول — وفشله بيوقف التشغيل (ما بنفتحش PostgREST على صلاحيات مش مقفولة)
        await using var c = new Npgsql.NpgsqlConnection(DeltaSync.Conn(cfg, sec)); await c.OpenAsync();
        await using (var q = new Npgsql.NpgsqlCommand("select to_regclass('public.app_secrets') is not null", c)) if (await q.ExecuteScalarAsync() is not true) return;
        await using (var u = new Npgsql.NpgsqlCommand("insert into public.app_secrets (k, v) values ('jwt_secret', $1) on conflict (k) do update set v = excluded.v where app_secrets.v is distinct from excluded.v", c)) { u.Parameters.AddWithValue(sec.JwtSecret); await u.ExecuteNonQueryAsync(); }
        var ro = Path.Combine(cfg.BaseDir, "db", "98_read_only.sql");   // الكتابة من الواجهة على القاعدة المحلية ممنوعة لحد مرحلة الكتابة أوفلاين
        if (File.Exists(ro)) await using (var g = new Npgsql.NpgsqlCommand(await File.ReadAllTextAsync(ro), c)) await g.ExecuteNonQueryAsync();
        await SeedPropsAsync(c, File.Exists(Path.Combine(cfg.EngineDirR, "src.txt")));
        // الكتابة أوفلاين: الإعداد مفتوح، أو مقفول وفيه أوراق لسه مستنية (حمايتها ما بتقفش مع الإعداد)
        var offw = Offw.Create(cfg, sec, _ => { }); var os = Path.Combine(cfg.BaseDir, "db", "96_offw.sql");
        if (File.Exists(os) && (cfg.OfflineWrites || offw.HasOpen))
        {
            await using (var g = new Npgsql.NpgsqlCommand(await File.ReadAllTextAsync(os), c) { CommandTimeout = 120 }) await g.ExecuteNonQueryAsync();
            await offw.ReconcileAsync();
        }
        await using (var n = new Npgsql.NpgsqlCommand("notify pgrst, 'reload schema'", c)) await n.ExecuteNonQueryAsync();
    }
    // gas_props فيها أسرار ⇒ عمرها ما بتتنقل من السحابة. دي مفاتيح تشغيل ثابتة (من غير أسرار ولا بيانات شغل) الواجهة ودوال القراءة بيسألوا عنها؛ من غيرها الشاشات بتدوّر على Apps Script.
    public static readonly string[] OnFlags = { "ACC_REM_PG", "AI_CHATS_MIGRATED", "AUD_DB", "DV_PG_SEEDED", "GL_ENGINE_AG", "GL_ENGINE_CL", "GL_ENGINE_CT", "GL_ENGINE_HB", "GL_ENGINE_MF", "HB_SNAP", "HB_SNAP_READ", "SUPA_AUD_FULL", "SUPA_AUD_OK", "SUPA_CFG_OK", "SUPA_ENABLED", "SUPA_GAS_OK", "SUPA_GLK_OK", "SUPA_KV_OK",
        "SUPA_W_BK", "SUPA_W_GL", "SUPA_W_MF", "SUPA_W_VZ", "TRIPSNAP_PG", "USERS_SOT" };
    static readonly string[] Groups = { "ministry", "core", "acc", "bookings", "visa", "misc", "glaux", "glcore", "hb", "cfg", "glkick", "audit", "audfull", "kv", "bots", "wmf", "wvz", "wbk", "wusr", "wgl" };
    /// <summary>engine = محرك الحسابات موجود مع البرنامج ⇒ مجموعة 'gas' (الواجهة تحسب بيه جوه المتصفح بدل Apps Script).</summary>
    public static async Task SeedPropsAsync(Npgsql.NpgsqlConnection c, bool engine)
    {
        await using (var q = new Npgsql.NpgsqlCommand("select to_regclass('public.gas_props') is not null", c)) if (await q.ExecuteScalarAsync() is not true) return;
        var kv = OnFlags.ToDictionary(k => k, _ => "1"); kv["APP_TZ"] = "Africa/Cairo"; kv["GL_STORE"] = "supabase"; kv["GL_SPREADSHEET_ID"] = "local"; kv["STORE_TABLES"] = "all";   // المحرك بيطلب أي قيمة علشان يعرف إن الملف «متجهّز»؛ القراءة نفسها من القاعدة ⇒ مش بننسخ رقم الشيت الحقيقي
        kv["STORE_INFO"] = System.Text.Json.JsonSerializer.Serialize(new { glStore = true, store = new { dv = true, groups = engine ? Groups.Append("gas").ToArray() : Groups } });
        await using var u = new Npgsql.NpgsqlCommand("insert into public.gas_props (k, v) select * from unnest($1::text[], $2::text[]) on conflict (k) do update set v = excluded.v where gas_props.v is distinct from excluded.v", c);
        u.Parameters.AddWithValue(kv.Keys.ToArray()); u.Parameters.AddWithValue(kv.Values.ToArray()); await u.ExecuteNonQueryAsync();
    }
    /// <summary>db/97_lockdown.sql: يسحب كل الصلاحيات ويرجّع المعروف من السحابة (mirror.acl) بس. الملف ناقص ⇒ خطأ (مش سكوت).</summary>
    public static async Task LockdownAsync(string conn, string baseDir)
    {
        var sql = await File.ReadAllTextAsync(Path.Combine(baseDir, "db", "97_lockdown.sql"));
        await using var c = new Npgsql.NpgsqlConnection(conn); await c.OpenAsync();
        await using var cmd = new Npgsql.NpgsqlCommand(sql, c) { CommandTimeout = 300 }; await cmd.ExecuteNonQueryAsync();
    }
    /// <summary>صلاحيات الدوال وصلت من السحابة؟ (من غيرها الدخول شغال والشاشات مقفولة)</summary>
    public async Task<bool> RightsKnownAsync() { try { return await ScalarAsync("select exists (select 1 from mirror.acl)") == "t"; } catch { return false; } }
    /// <summary>المخطط جه من السحابة خلاص؟ (قبلها ملفات sql\ ما تتطبّقش فوق قاعدة فاضية)</summary>
    /// <summary>وقت آخر مزامنة ناجحة (القاهرة) — علشان الشاشة تعرضه بعد إعادة الفتح.</summary>
    public async Task<string> LastSyncAsync() { try { return await ScalarAsync("select v #>> '{}' from mirror.state where k = 'last_ok'"); } catch { return ""; } }
    public async Task MarkSyncAsync(string at) { try { await ScalarAsync("insert into mirror.state (k, v, at) values ('last_ok', to_jsonb('" + at.Replace("'", "") + "'::text), now()) on conflict (k) do update set v = excluded.v, at = now()"); } catch { } }
    public async Task<bool> SchemaSeededAsync() { try { return await ScalarAsync("select count(*) from mirror.state where k = 'schema_seed'") == "1"; } catch { return false; } }

    public sealed record ReplayResult(int Ok, int Failed, int Skipped, List<(string File, string Err)> Failures);
    /// <summary>كل ملفات الترحيل اللي مش في mirror.applied — بترتيب الاسم (LC_ALL=C) زي ops/apply/queue.txt.</summary>
    public async Task<ReplayResult> ApplyNewAsync(IProgress<string>? progress = null)
    {
        var dir = _cfg.MigrationsDirR;
        if (!Directory.Exists(dir)) { _log("فولدر ملفات الترحيل مش موجود: " + dir); return new ReplayResult(0, 0, 0, new()); }
        var done = (await ScalarAsync("select string_agg(file, E'\\n') from mirror.applied where ok")).Split('\n', StringSplitOptions.RemoveEmptyEntries).ToHashSet(StringComparer.Ordinal);
        var files = Directory.GetFiles(dir, "*.sql").Select(Path.GetFileName).Where(f => f != null && Regex.IsMatch(f, "^[0-9]")).Select(f => f!).OrderBy(f => f, StringComparer.Ordinal).ToList();
        int ok = 0, fail = 0, skip = 0; var fails = new List<(string, string)>();
        foreach (var f in files)
        {
            if (done.Contains(f)) { skip++; continue; }
            var t0 = DateTime.UtcNow; var mode = "tx";
            var r = await Psql(_cfg.DbName, new[] { "-1", "-f", _cfg.Tool(Path.Combine(dir, f)) });
            if (!r.Ok && Regex.IsMatch(r.Err, "cannot run inside a transaction block|VACUUM cannot run inside|cannot be executed from a function")) { mode = "notx"; r = await Psql(_cfg.DbName, new[] { "-f", _cfg.Tool(Path.Combine(dir, f)) }); }
            var ms = (int)(DateTime.UtcNow - t0).TotalMilliseconds;
            var err = r.Ok ? "" : (Regex.Match(r.Err, "(ERROR|FATAL).*").Value is { Length: > 0 } m ? m : r.Tail);
            if (err.Length > 400) err = err[..400];
            await Psql(_cfg.DbName, new[] { "-c", $"insert into mirror.applied (file, ms, ok, err, mode) values ($${f}$$, {ms}, {(r.Ok ? "true" : "false")}, nullif($${err}$$, ''), '{mode}') on conflict (file) do update set applied_at = now(), ms = excluded.ms, ok = excluded.ok, err = excluded.err, mode = excluded.mode" });
            if (r.Ok) ok++; else { fail++; fails.Add((f, err)); }
            progress?.Report((r.Ok ? "✓ " : "✖ ") + f + (r.Ok ? "" : " — " + err));
        }
        _log($"ملفات الترحيل: اتطبّق {ok} · فشل {fail} · متطبّق قبل كده {skip}");
        if (ok > 0 || fail > 0) { var post = await Psql(_cfg.DbName, new[] { "-f", Path.Combine(_dbDir, "99_post_replay.sql") }); if (!post.Ok) _log("99_post_replay: " + post.Tail); }
        return new ReplayResult(ok, fail, skip, fails);
    }
}
