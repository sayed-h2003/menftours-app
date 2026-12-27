// الكتابة أوفلاين — المرحلة 1: سجل الأوامر، التتبّع والرجوع، حماية المزامنة، الاسترجاع، البوابة. (SMM_TEST_CONN) · الدوال الحقيقية: tools/offw_pg/run.sh ⇒ SMM_OFFW_REAL
using System.Net;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using Mirror;
using Npgsql;
using Xunit;

public class OffwPureTests
{
    static string Tmp() => Path.Combine(Path.GetTempPath(), "offw" + Guid.NewGuid().ToString("N"), "journal.dat");
    [Fact]
    public void JournalSurvivesTornLineAndWrongKey()
    {
        var p = Tmp(); var j = new OffwJournal(p, "k1"); j.Append(new { e = "add", rid = "a", v = "سر واضح" }); j.Append(new { e = "add", rid = "b" }); j.Append(new { e = "end", rid = "a", st = "cancelled" });
        Assert.DoesNotContain("سر", File.ReadAllText(p)); File.AppendAllText(p, "AAAA");   // فصل كهربا في نص سطر
        j.Append(new { e = "add", rid = "c" }); var (open, ended, bad) = j.State(); Assert.Equal(new[] { "b", "c" }, open.Select(o => (string)o["rid"]!)); Assert.Equal("cancelled", ended["a"]); Assert.Equal(1, bad);
        Assert.Equal(5, new OffwJournal(p, "k2").Read().bad); Assert.Empty(new OffwJournal(p + ".x", "k1").Read().ev);
    }
    static JsonElement J(string s) => JsonDocument.Parse(s).RootElement;
    [Fact]
    public void IdMapReplacesOnlyWhatIsCertain()
    {
        var m = new IdMap(); Func<string, string[]> pk = t => t == "e" ? new[] { "id" } : t == "bk" ? new[] { "no" } : Array.Empty<string>();
        m.Pair(new[] { ("e", J("{\"id\":\"JE-9000001\",\"seq\":2000000005,\"day\":\"2026-12-01\",\"amt\":1500}")), ("bk", J("{\"no\":\"4521\"}")), ("s", J("{\"raw\":[\"Pmf3k21a77\",\"عميل\",{\"$d\":1700000000000}]}")) },
               new[] { ("e", J("{\"id\":\"JE-010052\",\"seq\":10052,\"day\":\"2026-12-02\",\"amt\":1700}")), ("bk", J("{\"no\":\"4530\"}")), ("s", J("{\"raw\":[\"Pzz9k21b10\",\"عميل\",{\"$d\":1700000000999}]}")) }, pk);
        var (a, u) = m.Apply(JsonNode.Parse("{\"id\":\"JE-9000001\",\"n\":2000000005,\"ref\":\"CUST:Pmf3k21a77:x\",\"amt\":1500,\"d\":\"2026-12-01\",\"Pmf3k21a77\":1}"));
        Assert.Empty(u); Assert.Equal("{\"id\":\"JE-010052\",\"n\":10052,\"ref\":\"CUST:Pzz9k21b10:x\",\"amt\":1500,\"d\":\"2026-12-01\",\"Pzz9k21b10\":1}", a!.ToJsonString());
        Assert.Equal(new IdMap.Doubt("/0", "4521", "4530"), Assert.Single(m.Apply(JsonNode.Parse("[\"4521\", 77]")).unsure)); var pk1 = m.Apply(JsonNode.Parse("[\"4521\", \"4521\"]"), new Dictionary<string, bool> { ["/0"] = true, ["/1"] = false }); Assert.Empty(pk1.unsure); Assert.Equal("[\"4530\",\"4521\"]", pk1.args!.ToJsonString());   // رقم قصير ممكن يكون مبلغ ⇒ يقف لمراجعة
        var z = new IdMap(); z.Pair(new[] { ("e", J("{\"id\":\"JE-9000009\"}")) }, Array.Empty<(string, JsonElement)>(), pk); Assert.Single(z.Apply(JsonNode.Parse("[\"JE-9000009\"]")).unsure);
    }
    /// <summary>قايمة «الجداول المساعدة» لازم تبقى واحدة على الجهاز وفي 804 — اختلافها يخلّي ورقة سليمة تترفض أو تغيير يتساب.</summary>
    [Fact]
    public void SoftListMatchesCloudFile()
    {
        var root = Path.GetFullPath(Path.Combine(DbDir(), "..", "..")); var f = Path.Combine(root, "supabase", "804_offw.sql"); if (!File.Exists(f)) return;   // الريبو العام من غير ملفات SQL
        static string Rx(string s, string a, string b) { int i = s.IndexOf(a, StringComparison.Ordinal) + a.Length; return s[i..s.IndexOf(b, i, StringComparison.Ordinal)]; }
        Assert.Equal(Rx(File.ReadAllText(Path.Combine(root, "mirror/app/src/Mirror.Core/Offw.cs")), "Soft = new(@\"", "\""), Rx(File.ReadAllText(f), "select t ~ '", "'"));
        var sql = File.ReadAllText(f); string[] Q(string t) => System.Text.RegularExpressions.Regex.Matches(t, "'([^']+)'").Select(m => m.Groups[1].Value).ToArray();
        // قايمة السماح في 804 = ok + special (من غير file) في offw_policy.json، بالاسم
        using var pj = JsonDocument.Parse(File.ReadAllText(Path.Combine(DbDir(), "offw_policy.json"))); var want = pj.RootElement.GetProperty("ok").EnumerateArray().Select(x => x.GetString()!).Concat(pj.RootElement.GetProperty("special").EnumerateObject().Where(x => x.Value.GetString() != "file").Select(x => x.Name)).OrderBy(x => x, StringComparer.Ordinal);
        Assert.Equal(want, Q(Rx(sql, "function _offw_fns()", "$$;")).OrderBy(x => x, StringComparer.Ordinal));
        // كل جدول ممنوع على السحابة الجهاز لازم يعرفه، وإلا ورقته تترفض للأبد
        foreach (var t in Q(Rx(sql, "function _offw_deny(", "$$;")).Concat(Q(Rx(File.ReadAllText(Path.Combine(root, "supabase/782_mirror_live.sql")), "function _mirror_live_skip(", "$$;")))) Assert.Contains(t, Offw.Blind);
    }
    public static string DbDir([System.Runtime.CompilerServices.CallerFilePath] string f = "") => Path.GetFullPath(Path.Combine(Path.GetDirectoryName(f)!, "..", "..", "..", "db"));
    [Fact]
    public void PolicyCoversTheThreeGroupsAndUnknownStaysClosed()
    {
        var p = OffwPolicy.Load(Path.Combine(DbDir(), "offw_policy.json")); Assert.True(p.Count > 350);
        foreach (var k in new[] { "rw:glsaveentry", "rw:savebookingtoserver", "rw:saveaccpayment", "payroll_save_u", "rw:deletetrip", "hbk" }) Assert.Equal(OffwKind.Run, p.Of(k).kind);
        foreach (var k in new[] { "bm_tx_out_save", "vat_job_req", "rw:changeuserpassword", "masar_push", "einv_rjob_create", "rw:glcustsheetsync" }) Assert.Equal(OffwKind.Net, p.Of(k).kind);
        Assert.Equal((OffwKind.Net, "cfg"), p.Of("ksw_set_u")); Assert.Contains("مفاتيح تشغيل النظام", OffwPolicy.NetMsg("cfg"));
        Assert.Equal(OffwKind.File, p.Of("gl_att_add").kind); Assert.Equal(OffwKind.Sys, p.Of("app_pulse").kind); Assert.Equal(OffwKind.Unknown, p.Of("rw:newthing").kind);
        Assert.Equal("rw:glsaveentry", OffwPolicy.Key("rw_call", J("{\"p_fn\":\"glSaveEntry\"}")));
    }
}

[Collection("db")]
public sealed class OffwDbTests : IAsyncLifetime
{
    static readonly string? Conn = Environment.GetEnvironmentVariable("SMM_TEST_CONN");
    readonly List<string> _log = new(); readonly string _dir = Path.Combine(Path.GetTempPath(), "offwdb" + Guid.NewGuid().ToString("N")); MirrorConfig _cfg = null!; Offw _o = null!;
    static async Task X(string sql) { await using var c = new NpgsqlConnection(Conn); await c.OpenAsync(); await new NpgsqlCommand(sql, c).ExecuteNonQueryAsync(); }
    static async Task<string> S(string sql) { await using var c = new NpgsqlConnection(Conn); await c.OpenAsync(); return (await new NpgsqlCommand(sql, c).ExecuteScalarAsync())?.ToString() ?? ""; }
    static JsonElement J(string s) => JsonDocument.Parse(s).RootElement;
    static readonly JsonElement Me = J("{\"role\":\"authenticated\",\"app_user\":\"u1\",\"perms\":[]}");
    const string Snap = "select md5(coalesce((select string_agg(to_jsonb(t)::text, '|' order by id) from ow_doc t), '') || coalesce((select string_agg(to_jsonb(t)::text, '|' order by k) from ow_set t), '') || coalesce((select string_agg(to_jsonb(t)::text, '|' order by to_jsonb(t)::text) from ow_nopk t), '') || coalesce((select string_agg(to_jsonb(t)::text, '|' order by a, b) from ow_two t), ''))";
    public async Task InitializeAsync()
    {
        if (Conn == null) return; Directory.CreateDirectory(_dir); _cfg = MirrorConfig.Load(Path.Combine(_dir, "mirror.json")); _cfg.OfflineWrites = true;
        await X(@"do $$ begin if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if; end $$; create schema if not exists mirror; create table if not exists mirror.state (k text primary key, v jsonb not null, at timestamptz not null default now()); create table if not exists mirror.sync_log (id bigserial primary key, at timestamptz not null default now(), day date, kind text, puts int, dels int, skipped int, ms int, note text);
            drop table if exists mirror.offw_q, mirror.offw_chg; delete from mirror.state;" + Drop + @"
            create table ow_doc (id bigint generated always as identity primary key, no text, name text, amt numeric(18,2), dbl numeric generated always as (amt * 2) stored, at timestamptz default now()); create table ow_set (k text primary key, v text); create table ow_nopk (c text, v int); create table ow_two (a int, b timestamptz, v text, primary key (a, b)); create table ow_free (id int primary key, v text);
            insert into ow_doc (no, name, amt) select 'D-' || g, 'n' || g, g from generate_series(1, 5) g; insert into ow_set values ('seq', '5'), ('x', '1'); insert into ow_nopk values ('c1', 1), ('c2', 2); insert into ow_two values (1, '2026-01-01T10:00:00Z', 'v'); insert into ow_free values (1, 'a');
            grant usage on schema public to authenticated;
            create function ow_user() returns text language sql stable as $$ select nullif(current_setting('request.jwt.claims', true)::jsonb ->> 'app_user', '') $$;
            create function ow_add(p_name text, p_amt numeric default 0) returns jsonb language plpgsql security definer set search_path = public as $$ declare i bigint; begin
              if p_amt < 0 then raise exception 'المبلغ سالب' using errcode = 'P0001'; end if; if p_amt = 0 then return '{""success"": false, ""error"": ""فاضي""}'; end if;
              insert into ow_doc (no, name, amt) values ('D-' || ((select v from ow_set where k = 'seq')::int + 1), p_name || '/' || ow_user(), p_amt) returning id into i; update ow_set set v = (v::int + 1)::text where k = 'seq'; return jsonb_build_object('success', true, 'id', i); end $$;
            create function ow_edit(p jsonb) returns jsonb language plpgsql security definer set search_path = public as $$ begin update ow_doc set name = p ->> 'name' where id = (p ->> 'id')::bigint; if not found then raise exception 'مش موجود'; end if; return '{""ok"": true}'; end $$;
            create function ow_mix() returns void language plpgsql security definer set search_path = public as $$ begin update ow_set set k = 'y' where k = 'x'; delete from ow_nopk where c = 'c1'; update ow_nopk set v = 9; insert into ow_nopk values ('c3', 3); update ow_two set v = 'w'; delete from ow_doc where id = 2; update ow_doc set amt = amt + 1 where id = 3; update ow_doc set amt = amt + 1 where id = 3; insert into ow_two values (2, now(), 'n'); delete from ow_two where a = 2; end $$;
            create function ow_far() returns void language plpgsql security definer set search_path = public as $$ begin update ow_free set v = 'z'; raise exception 'خدمة برّه' using errcode = '0A000'; end $$;
            create function ow_priv() returns void language sql as $$ select 1 $$; revoke execute on function ow_priv() from public;
            create function ow_many(p_ids int[]) returns setof ow_doc language sql stable security definer set search_path = public as $$ select * from ow_doc where id = any (p_ids) order by id $$;
            grant execute on function ow_add(text, numeric), ow_edit(jsonb), ow_mix(), ow_far(), ow_many(int[]) to authenticated;");
        foreach (var f in new[] { "98_read_only.sql", "96_offw.sql", "96_offw.sql" }) await X(await File.ReadAllTextAsync(Path.Combine(OffwPureTests.DbDir(), f)));
        _o = New();
    }
    const string Drop = " drop function if exists ow_user(), ow_add(text, numeric), ow_edit(jsonb), ow_mix(), ow_far(), ow_priv(), ow_many(int[]); drop table if exists ow_doc, ow_set, ow_nopk, ow_two, ow_free cascade; ";
    Offw New(string file = "journal.dat") => new(Conn!, _cfg, OffwPolicy.Load(Path.Combine(OffwPureTests.DbDir(), "offw_policy.json")), new OffwJournal(Path.Combine(_dir, file), "k"), _log.Add);
    public async Task DisposeAsync()
    {
        if (Conn == null) return;   // التريجرات تتشال علشان باقي الاختبارات على نفس القاعدة
        await X("drop table if exists mirror.offw_q, mirror.offw_chg; delete from mirror.state; drop function if exists mirror._offw_cap(), mirror._offw_lock(), mirror._ro() cascade;" + Drop); Directory.Delete(_dir, true);
    }
    async Task<Offw.Reply> Add(string n, int amt) => await _o.ExecAsync("ow_add", J($"{{\"p_name\":\"{n}\",\"p_amt\":{amt}}}"), Me);
    static long Id(Offw.Reply r) => J(r.Json).GetProperty("id").GetInt64();

    /// <summary>27/12 جهاز المالك: الإعداد اتفتح والبرنامج شغال ⇒ 96_offw.sql ما اتنفّذش. أول نداء (قراية أو كتابة) لازم يجهّز بنفسه.</summary>
    [SkippableFact]
    public async Task TurningTheSettingOnWhileRunningPreparesTheTablesOnFirstCall()
    {
        Skip.If(Conn == null); await X("drop table mirror.offw_q, mirror.offw_chg; drop function mirror._offw_cap() cascade; drop function mirror._offw_lock() cascade; drop function mirror.offw_seq(bigint); drop sequence mirror.offw_ord; select setval(pg_get_serial_sequence('ow_doc', 'id'), 1, false)");
        Directory.CreateDirectory(Path.Combine(_cfg.BaseDir, "db")); File.Copy(Path.Combine(OffwPureTests.DbDir(), "96_offw.sql"), Path.Combine(_cfg.BaseDir, "db", "96_offw.sql"), true);
        var rs = await Task.WhenAll(_o.ExecAsync("ow_many", J("{\"p_ids\":[1,2]}"), Me), Add("أ", 10), Add("ب", 5)); Assert.All(rs, r => Assert.Equal(200, r.Status));
        Assert.True(Id(rs[1]) > 2_000_000_000); Assert.Equal(2, (await _o.ListAsync()).Count); Assert.Equal("2", await S("select count(*) from ow_doc where id > 2000000000")); Assert.Single(_log, l => l.Contains("اتجهّزت"));
    }

    [SkippableFact]
    public async Task CommandRunsAsTheUserAndOnlyRealChangesBecomePapers()
    {
        Skip.If(Conn == null); var r = await Add("أ", 10); Assert.Equal(200, r.Status); Assert.NotNull(r.Rid); Assert.True(Id(r) > 2_000_000_000);   // رقم مؤقت برّه مدى السحابة
        Assert.Equal("أ/u1", await S("select name from ow_doc order by id desc limit 1"));
        Assert.Null((await Add("ب", 0)).Rid); var e = await Add("ج", -1); Assert.Equal(400, e.Status); Assert.Equal("P0001", J(e.Json).GetProperty("code").GetString()); Assert.Contains("المبلغ سالب", J(e.Json).GetProperty("message").GetString());
        var far = await _o.ExecAsync("ow_far", J("{}"), Me); Assert.Contains("إنترنت", J(far.Json).GetProperty("message").GetString()); Assert.Equal("a", await S("select v from ow_free"));
        Assert.Equal(403, (await _o.ExecAsync("ow_priv", J("{}"), Me)).Status); Assert.Equal(404, (await _o.ExecAsync("ow_add", J("{\"p_nam\":\"x\"}"), Me)).Status); Assert.Equal(404, (await _o.ExecAsync("nope", J("{}"), Me)).Status);
        var m = J((await _o.ExecAsync("ow_many", J("{\"p_ids\":[1,2]}"), Me)).Json); Assert.Equal(2, m.GetArrayLength());
        Assert.Single(await _o.ListAsync()); Assert.Empty(await _o.ListAsync("other")); Assert.Equal("1", await S("select count(*) from mirror.offw_q"));
        // الواجهة مباشرة (من غير أمر) لسه مقفولة
        var ro = await Assert.ThrowsAsync<PostgresException>(() => X("select set_config('request.method', 'POST', false); update ow_doc set name = 'x' where id = 1")); Assert.Equal("P0001", ro.SqlState);
    }

    [SkippableFact]
    public async Task CancelRestoresEveryRowAndRespectsDependents()
    {
        Skip.If(Conn == null); var s0 = await S(Snap); var mix = await _o.ExecAsync("ow_mix", J("{}"), Me); Assert.Equal(200, mix.Status); Assert.NotEqual(s0, await S(Snap));
        Assert.True((await _o.CancelAsync(mix.Rid!, "u1")).ok); Assert.Equal(s0, await S(Snap));   // مفتاح اتغيّر + جدول من غير مفتاح + حذف + تعديل مرتين + إضافة وحذف + عمود محسوب
        var a = await Add("أ", 1); var b = await _o.ExecAsync("ow_edit", J($"{{\"p\":{{\"id\":{Id(a)},\"name\":\"z\"}}}}"), Me);
        var (ok, msg) = await _o.CancelAsync(a.Rid!, null); Assert.False(ok); Assert.Contains("بعدها", msg); Assert.False((await _o.CancelAsync(b.Rid!, "someone")).ok);
        Assert.True((await _o.CancelAsync(b.Rid!, null)).ok); Assert.True((await _o.CancelAsync(a.Rid!, null)).ok); Assert.False((await _o.CancelAsync(a.Rid!, null)).ok); Assert.Equal(s0, await S(Snap)); Assert.Empty(await _o.ListAsync());
    }

    [SkippableFact]
    public async Task ParallelCommandsKeepOrderAndCounters()
    {
        Skip.If(Conn == null); var rs = await Task.WhenAll(Enumerable.Range(1, 12).Select(i => Add("p" + i, i))); Assert.All(rs, r => Assert.NotNull(r.Rid));
        Assert.Equal("17", await S("select v from ow_set where k = 'seq'")); var l = await _o.ListAsync(); Assert.Equal(12, l.Count); Assert.Equal(12, l.Select(x => x.Ord).Distinct().Count()); Assert.Equal("t", (await S("select count(distinct no) = 17 from ow_doc")).ToLower()[..1]);
        await X("update mirror.offw_q set at = now() - interval '8 days' where ord = (select min(ord) from mirror.offw_q)"); var stop = await Add("زيادة", 1); Assert.Equal(400, stop.Status); Assert.Contains("بلغت الحد", J(stop.Json).GetProperty("message").GetString()); Assert.Equal(12, (await _o.ListAsync()).Count);
    }

    [SkippableFact]
    public async Task SyncNeverOverwritesPendingTables()
    {
        Skip.If(Conn == null); await X("insert into mirror.state (k, v) values ('sync_cursor', '{\"day\":\"2026-12-19\"}'), ('live:ow_doc', '{\"c\":\"1\",\"x\":\"5\"}')"); var a = await Add("أ", 7);
        var ds = new DeltaSync(Conn!, _cfg.ExcludeTables, _log.Add); var day = new DateOnly(2026, 12, 20); var src = Path.Combine(_dir, "src"); Directory.CreateDirectory(src);
        File.WriteAllText(Path.Combine(src, "delta_2026-12-20.json"), "{\"put\":[{\"t\":\"ow_free\",\"k\":\"1\",\"r\":{\"id\":1,\"v\":\"cloud\"}},{\"t\":\"ow_doc\",\"k\":\"1\",\"r\":{\"id\":1,\"no\":\"D-1\",\"name\":\"cloud\",\"amt\":1}}],\"end\":[]}"); File.WriteAllText(Path.Combine(src, "seed_ow_doc.json"), "[{\"k\":\"1\",\"r\":{\"id\":1,\"name\":\"seed\"}}]");
        Assert.Empty(await ds.CatchUpAsync(new FileDeltaSource(src), day)); Assert.Equal("2026-12-19", (await ds.CursorAsync())!.Value.ToString("yyyy-MM-dd")); Assert.Equal("a", await S("select v from ow_free"));   // يوم كامل أو ولا حاجة
        Assert.False((await ds.SeedTableAsync(new FileDeltaSource(src), "ow_doc")).done); await Assert.ThrowsAsync<OffwHoldException>(() => ds.ResetSeedAsync("ow_doc", true)); Assert.Equal("n1", await S("select name from ow_doc where id = 1"));
        // كل دقيقة: الجدول النضيف يتحدّث، والمعلّق يستنى ومؤشره الحقيقي ما يتحركش، ومن غير ما يتطلب تاني كل دقيقة
        var asked = new List<string>(); int n = 0; Task<JsonDocument> Rpc(string fn, object args)
        {
            asked.Add(JsonSerializer.Serialize(args)); n++; return Task.FromResult(JsonDocument.Parse("{\"tabs\":[{\"t\":\"ow_doc\",\"c\":\"2\",\"x\":\"9\",\"rows\":[{\"k\":\"1\",\"r\":{\"id\":1,\"no\":\"D-1\",\"name\":\"cloud\",\"amt\":1}}]},{\"t\":\"ow_free\",\"c\":\"2\",\"x\":\"9\",\"rows\":[{\"k\":\"1\",\"r\":{\"id\":1,\"v\":\"live\"}}]}],\"more\":false}"));
        }
        var lv = new LiveSync(Conn!, _cfg.ExcludeTables, _log.Add); await lv.RunAsync(Rpc, nowCairo: new DateTime(2026, 12, 20, 10, 0, 0)); Assert.Equal("live", await S("select v from ow_free")); Assert.Equal("n1", await S("select name from ow_doc where id = 1")); Assert.Equal("5", await S("select v ->> 'x' from mirror.state where k = 'live:ow_doc'"));
        await lv.RunAsync(Rpc, nowCairo: new DateTime(2026, 12, 20, 10, 0, 0)); Assert.Contains("\"ow_doc\":{\"c\":\"2\",\"x\":\"9\"}", asked[^1]);
        Assert.True((await _o.CancelAsync(a.Rid!, null)).ok); await lv.RunAsync(Rpc, nowCairo: new DateTime(2026, 12, 20, 10, 0, 0)); Assert.Contains("\"ow_doc\":{\"c\":\"1\",\"x\":\"5\"}", asked[^1]); Assert.Equal("cloud", await S("select name from ow_doc where id = 1"));   // اتفكّ ⇒ يرجع من مؤشره الحقيقي
        Assert.Single(await ds.CatchUpAsync(new FileDeltaSource(src), day));
    }

    [SkippableFact]
    public async Task OldBackupComesBackWithoutLosingOrDoublingPapers()
    {
        Skip.If(Conn == null); var clean = await S(Snap); var old = await Add("قديمة", 3);
        // «النسخة» = القاعدة وفيها ورقة واحدة · بعدها اتلغت واتسجّل غيرها ورقتين معتمدين على بعض
        await X("drop schema if exists ow_bak cascade; create schema ow_bak; create table ow_bak.d as select * from ow_doc; create table ow_bak.s as select * from ow_set; create table ow_bak.q as select * from mirror.offw_q; create table ow_bak.c as select * from mirror.offw_chg");
        Assert.True((await _o.CancelAsync(old.Rid!, null)).ok); var a = await Add("أ", 10); await _o.ExecAsync("ow_edit", J($"{{\"p\":{{\"id\":{Id(a)},\"name\":\"معدّلة\"}}}}"), Me); await Add("ب", 20); var want = await S("select string_agg(no || name || amt, ',' order by id) from ow_doc");
        async Task Restore() => await X("set session_replication_role = replica; delete from ow_doc; insert into ow_doc (id, no, name, amt, at) overriding system value select id, no, name, amt, at from ow_bak.d; delete from ow_set; insert into ow_set select * from ow_bak.s; delete from mirror.offw_q; delete from mirror.offw_chg; insert into mirror.offw_q select * from ow_bak.q; insert into mirror.offw_chg select * from ow_bak.c");
        await Restore(); var (stuck, _) = await _o.ReconcileAsync(); Assert.Equal(3, stuck); Assert.Equal(clean, await S(Snap)); Assert.Empty(await Offw.DirtyAsync(Conn!));   // القاعدة رجعت نضيفة ⇒ المزامنة تعدّي
        Assert.Equal((3, 0), await _o.ReapplyAsync()); Assert.Equal(want, await S("select string_agg(no || name || amt, ',' order by id) from ow_doc")); Assert.All(await _o.ListAsync(), x => Assert.Equal("pending", x.St)); Assert.Equal(3, (await _o.ListAsync()).Count);   // التعديل راح للرقم الجديد
        Assert.Equal((0, ""), await _o.ReconcileAsync()); Assert.Equal((0, 0), await _o.ReapplyAsync());
        // الورقة الأولى اترفضت وقت الإعادة ⇒ اللي بعدها يستنى، ومفيش حاجة ضاعت
        await Restore(); await _o.ReconcileAsync(); await X("create or replace function ow_add(p_name text, p_amt numeric default 0) returns jsonb language plpgsql as $$ begin raise exception 'الفترة مقفلة'; end $$"); Assert.Equal((0, 3), await _o.ReapplyAsync()); Assert.Contains((await _o.ListAsync())[0].Err!, "الفترة مقفلة"); Assert.Equal(clean, await S(Snap));
        // السجل اتعدّل على السحابة من وقت الورقة ⇒ تقف وما تكتبش فوقه
        var o3 = New("c.dat"); await X("delete from mirror.offw_q; delete from mirror.offw_chg"); var e = await o3.ExecAsync("ow_edit", J("{\"p\":{\"id\":1,\"name\":\"محلي\"}}"), Me); Assert.True((await o3.ListAsync()).Count == 1);
        await X("set session_replication_role = replica; delete from mirror.offw_q; delete from mirror.offw_chg; update ow_doc set name = 'سحابة' where id = 1"); await o3.ReconcileAsync(); Assert.Equal((0, 1), await o3.ReapplyAsync()); Assert.Contains("تغيّر", (await o3.ListAsync())[0].Err); Assert.Equal("سحابة", await S("select name from ow_doc where id = 1")); Assert.True((await o3.CancelAsync(e.Rid!, null)).ok);
        await X("delete from mirror.offw_q"); await _o.ReconcileAsync();
        // الملف ضاع والقاعدة سليمة ⇒ بيتكتب من جديد
        var o2 = New("new.dat"); Assert.Equal(3, (await o2.ReconcileAsync()).stuck); Assert.True(o2.HasOpen); await X("drop schema ow_bak cascade");
    }

    [SkippableFact]
    public async Task GatewayIsClosedByDefaultAndRoutesByPolicyWhenOpen()
    {
        Skip.If(Conn == null); var sec = LocalSecrets.LoadOrCreate(Path.Combine(_dir, "s.dat"), new PlainFileProtector()); var html = Path.Combine(_dir, "p.html"); File.WriteAllText(html, "<title>x</title>"); _cfg.AppHtmlPath = html; _cfg.PostgrestPort = 1;
        File.WriteAllText(Path.Combine(_dir, "pol.json"), "{\"ok\":[\"ow_add\"],\"special\":{\"ow_att_add\":\"file\"},\"net\":{\"bm_tx_out_save\":\"bank\"},\"sys\":[]}"); var o = new Offw(Conn!, _cfg, OffwPolicy.Load(Path.Combine(_dir, "pol.json")), new OffwJournal(Path.Combine(_dir, "g.dat"), "k"), _log.Add);
        var l = new System.Net.Sockets.TcpListener(IPAddress.Loopback, 0); l.Start(); _cfg.Port = ((IPEndPoint)l.LocalEndpoint).Port; l.Stop(); using var http = new HttpClient(new HttpClientHandler { UseProxy = false });
        string Tok(string u, params string[] perms) => LocalJwt.Sign(sec.JwtSecret, "authenticated", TimeSpan.FromMinutes(5), new Dictionary<string, object> { ["app_user"] = u, ["perms"] = perms });
        async Task<(int st, string b)> Call(string m, string p, string? tok, string body = "{}", string? origin = null) { var q = new HttpRequestMessage(new HttpMethod(m), _cfg.LocalUrl + p); if (m == "POST") q.Content = new StringContent(body, Encoding.UTF8, "application/json"); if (tok != null) q.Headers.TryAddWithoutValidation("Authorization", "Bearer " + tok); if (origin != null) q.Headers.TryAddWithoutValidation("Origin", origin); var r = await http.SendAsync(q); return ((int)r.StatusCode, await r.Content.ReadAsStringAsync()); }
        _cfg.OfflineWrites = false;
        await using (var gw = new Gateway(_cfg, sec, () => new GatewayState(), _log.Add, o))
        {
            await gw.StartAsync(); var r = await Call("POST", "/rest/v1/rpc/ow_add", Tok("u1"), "{\"p_name\":\"x\",\"p_amt\":5}"); Assert.Equal(400, r.st); Assert.Contains("P0001", r.b); Assert.Equal(404, (await Call("GET", "/_mirror/offw/list", Tok("u1"))).st); Assert.DoesNotContain("offw.js", (await Call("GET", "/", null)).b); Assert.Equal("5", await S("select count(*) from ow_doc"));
        }
        _cfg.OfflineWrites = true;
        await using (var gw = new Gateway(_cfg, sec, () => new GatewayState(), _log.Add, o))
        {
            await gw.StartAsync(); Assert.Contains("offw.js", (await Call("GET", "/", null)).b); Assert.Contains("OFFW_", (await Call("GET", "/_mirror/offw.js", null)).b);
            Assert.Equal(401, (await Call("POST", "/rest/v1/rpc/ow_add", null)).st); Assert.Equal(401, (await Call("POST", "/rest/v1/rpc/ow_add", Gateway.AnonKey(sec))).st); Assert.Equal(403, (await Call("POST", "/rest/v1/rpc/ow_add", Tok("u1"), "{\"p_name\":\"x\",\"p_amt\":5}", "https://evil.example")).st);
            Assert.Equal(403, (await Call("POST", "/rest/v1/rpc/ow_add", Tok("u1"), "{\"p_name\":\"x\",\"p_amt\":5}")).st); Assert.Equal("5", await S("select count(*) from ow_doc"));   // المالك بس
            var r = await Call("POST", "/rest/v1/rpc/ow_add", Tok("u1", "admin"), "{\"p_name\":\"x\",\"p_amt\":5}"); Assert.Equal(200, r.st); Assert.Contains("\"success\":", r.b.Replace(" ", ""));
            foreach (var (f, w) in new[] { ("bm_tx_out_save", "البنك"), ("ow_att_add", "المرفقات"), ("zz_save", "غير متاحة") }) { var x = await Call("POST", "/rest/v1/rpc/" + f, Tok("u1", "admin")); Assert.Equal(400, x.st); Assert.Contains(w, J(x.b).GetProperty("message").GetString()); }
            Assert.Equal(400, (await Call("POST", "/rest/v1/ow_doc", Tok("u1"))).st);   // كتابة مباشرة على جدول لسه ممنوعة
            Assert.Equal(401, (await Call("GET", "/_mirror/offw/list", null)).st); Assert.Equal(0, J((await Call("GET", "/_mirror/offw/list", Tok("u2"))).b).GetProperty("items").GetArrayLength()); var it = J((await Call("GET", "/_mirror/offw/list", Tok("boss", "admin"))).b).GetProperty("items"); Assert.Equal(1, it.GetArrayLength());
            var rid = it[0].GetProperty("rid").GetString(); Assert.False(J((await Call("POST", "/_mirror/offw/cancel", Tok("u2"), $"{{\"rid\":\"{rid}\"}}")).b).GetProperty("ok").GetBoolean()); Assert.True(J((await Call("POST", "/_mirror/offw/cancel", Tok("u1"), $"{{\"rid\":\"{rid}\"}}")).b).GetProperty("ok").GetBoolean()); Assert.Equal("5", await S("select count(*) from ow_doc"));
        }
    }
}
