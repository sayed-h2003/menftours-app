// (0.3.0) التحديث كل دقيقة على قاعدتين حقيقيتين: cloud (فيها 782) وجهاز — tools/mlive782_pg/run.sh
using System.Diagnostics;
using System.Text.Json;
using Mirror;
using Npgsql;
using Xunit;

[Collection("db")]
public class LiveTests
{
    static readonly string? Local = Environment.GetEnvironmentVariable("SMM_TEST_CONN"), Cloud = Environment.GetEnvironmentVariable("SMM_LIVE_CLOUD");
    readonly List<string> _log = new(); int _rows, _keys, _timeouts, _slowMax; string _last = "", _slowT = "";
    static async Task X(string conn, string sql) { await using var c = new NpgsqlConnection(conn); await c.OpenAsync(); await using (var cmd = new NpgsqlCommand(sql, c)) await cmd.ExecuteNonQueryAsync(); if (conn == Cloud) { try { await using var f = new NpgsqlCommand("select pg_stat_force_next_flush()", c); await f.ExecuteNonQueryAsync(); } catch { } } }
    static async Task<string> S(string conn, string sql) { await using var c = new NpgsqlConnection(conn); await c.OpenAsync(); await using var cmd = new NpgsqlCommand(sql, c); return (await cmd.ExecuteScalarAsync())?.ToString() ?? ""; }

    // PostgREST وهمي: دالة السحابة الحقيقية بدور mirror
    string Rpc(string fn, JsonElement a)
    {
        if (fn == "mirror_login") return "{\"success\":true,\"token\":\"" + LocalJwt.Sign("s", "mirror", TimeSpan.FromHours(1)) + "\"}";
        if (fn == "mirror_schema") return "{\"items\":[],\"next\":null}";
        if (fn == "mirror_seed_tables") return "{\"as_of\":\"2026-12-20\",\"tables\":[]}";
        if (fn == "mirror_pull") return "{\"pending\":true}";
        if (fn == "mirror_live_rows") { _rows++; if (_slowT == "*" || a.GetProperty("p_t").GetString() == _slowT) if (a.GetProperty("p_k").GetArrayLength() > _slowMax) return "ERR57014"; } if (fn == "mirror_live_keys") _keys++; if (fn == "mirror_live" && _timeouts > 0) { _timeouts--; return "ERR57014"; }
        using var c = new NpgsqlConnection(Cloud); c.Open();
        using (var s = new NpgsqlCommand("set role mirror; select set_config('request.jwt.claims', '{\"role\":\"mirror\"}', false)", c)) s.ExecuteNonQuery();
        using var cmd = new NpgsqlCommand($"select {fn}({string.Join(", ", a.EnumerateObject().Select((p, i) => p.Name + " => $" + (i + 1) + (p.Name == "p" ? "::jsonb" : "")))})::text", c);
        foreach (var p in a.EnumerateObject())
            cmd.Parameters.AddWithValue(p.Name switch
            {
                "p" => p.Value.GetRawText(), "p_nb" => p.Value.GetInt32(), "p_b" => p.Value.EnumerateArray().Select(x => x.GetInt32()).ToArray(),
                "p_k" => p.Value.EnumerateArray().Select(x => x.GetString()!).ToArray(),
                "p_only" => p.Value.ValueKind == JsonValueKind.Null ? DBNull.Value : p.Value.EnumerateArray().Select(x => x.GetString()!).ToArray(), _ => p.Value.GetString()!
            });
        foreach (NpgsqlParameter p in cmd.Parameters) if (p.Value is DBNull) p.NpgsqlDbType = NpgsqlTypes.NpgsqlDbType.Array | NpgsqlTypes.NpgsqlDbType.Text;
        var res = (string)cmd.ExecuteScalar()!; if (fn == "mirror_live") _last += res; return res;
    }
    CloudSync Sync() => new(new MirrorConfig { LiveRefresh = true }, new LocalSecrets { MirrorUser = "u", MirrorHash = new string('a', 64) }, _log.Add, Local!, () => new CloudApi("https://x.example/rest/v1", "anon-key", new FakeRpc { Answer = Rpc }));

    const string Ddl = "drop table if exists lv_a, lv_big, lv_page, lv_nopk cascade; create table lv_a (id bigint primary key, name text, amt numeric(18,2), at timestamptz default now()); create table lv_big (k1 text, k2 int, body text, primary key (k1, k2)); create table lv_page (id int primary key, v text); create table lv_nopk (v text);";
    static async Task<bool> Same() { foreach (var t in new[] { "lv_a", "lv_big", "lv_page" }) { var q = $"set timezone = 'UTC'; select count(*) || ':' || coalesce(md5(string_agg(x, '|' order by x)), '') from (select to_jsonb(t)::text x from {t} t) z"; if (await S(Local!, q) != await S(Cloud!, q)) return false; } return true; }

    [SkippableFact]
    public async Task MinuteRefreshFollowsTheCloud()
    {
        Skip.If(Local == null || Cloud == null, "SMM_LIVE_CLOUD not set");
        await X(Local!, Ddl + "create schema if not exists mirror; create table if not exists mirror.state (k text primary key, v jsonb, at timestamptz default now()); create table if not exists data_versions (group_name text primary key, token text, updated_at timestamptz default now()); create table if not exists mirror.acl (obj text primary key, priv jsonb not null); delete from mirror.state;");
        await X(Cloud!, Ddl + "truncate bak.log; insert into lv_a (id, name, amt) select g, 'n' || g, g from generate_series(1, 1500) g; insert into lv_big select 'b' || g, g, repeat(md5(g::text), 400) from generate_series(1, 5) g; insert into lv_page select g, 'p' from generate_series(1, 2600) g");
        Assert.Equal("wait", (await Sync().LiveAsync(() => { })).r.St);   // مفيش مزامنة ليلية لسه
        // وضع الليلة: الجهاز = السحابة، والمؤشر على اليوم ده
        await X(Local!, "insert into mirror.state (k, v) values ('sync_cursor', '{\"day\": \"2026-12-20\"}')");
        Assert.Equal("wait", (await Sync().LiveAsync(() => { })).r.St);   // السحابة ما عندهاش سجل الليلة
        await X(Cloud!, "insert into bak.log (day, tbl) values ('2026-12-20', '*')");
        var (r1, bytes) = await Sync().LiveAsync(() => { }); Assert.Equal("ok", r1.St); Assert.True(bytes > 0); Assert.True(await Same(), string.Join("\n", _log));   // جهاز فاضي ⇒ المفاتيح الناقصة كلها وصلت (صفحات)
        await Task.Delay(1200); await Sync().LiveAsync(() => { }); var (r2, b2) = await Sync().LiveAsync(() => { });
        Assert.Equal("same", r2.St); Assert.Equal(1, r2.Calls); Assert.True(b2 < 500, "bytes " + b2);

        // إضافة/تعديل/حذف/تغيير مفتاح + صف كبير متلمس من غير تغيير ⇒ ما يتنزّلش
        _rows = 0; await X(Cloud!, "insert into lv_a (id, name) values (9001, 'عميل'); update lv_a set name = 'x' where id = 7; delete from lv_a where id between 20 and 40; update lv_page set id = 50000 where id = 3; update lv_big set body = body where k2 = 1");
        var (r3, _) = await Sync().LiveAsync(() => { }); Assert.True(await Same(), string.Join("\n", _log)); Assert.Equal(0, _rows); Assert.Equal(22, r3.Dels);
        await X(Cloud!, "update lv_big set body = body || 'z' where k2 = 2"); await Sync().LiveAsync(() => { }); Assert.True(await Same()); Assert.Equal(1, _rows);

        // تعديل عادي (HOT) ⇒ من غير بصمة مفاتيح خالص · مهلة السحابة ⇒ الصفحة تصغر والدورة تكمل
        await Task.Delay(1200); await Sync().LiveAsync(() => { }); _keys = 0; await X(Cloud!, "vacuum lv_a"); await X(Cloud!, "update lv_a set name = 'hot' where id = 9001"); _last = ""; await Sync().LiveAsync(() => { }); Assert.True(await Same()); Assert.Contains("9001", _last); Assert.DoesNotContain("\"nb\"", _last);
        _timeouts = 2; await X(Cloud!, "update lv_a set name = 'y' where id < 700"); await Sync().LiveAsync(() => { }); Assert.True(await Same(), string.Join("\n", _log)); Assert.Equal(250, LiveSync.PageSize); await Sync().LiveAsync(() => { }); Assert.Equal(500, LiveSync.PageSize);

        // معاملة مفتوحة وقت الدورة ⇒ صفوفها توصل بعد ما تقفل، ولو العدّاد ما اتغيّرش بعدها
        await using (var c = new NpgsqlConnection(Cloud)) { await c.OpenAsync(); await using var tx = await c.BeginTransactionAsync(); await new NpgsqlCommand("insert into lv_a (id, name) values (9100, 'open')", c, tx).ExecuteNonQueryAsync(); await X(Cloud!, "insert into lv_a (id, name) values (9101, 'z')"); await Sync().LiveAsync(() => { }); Assert.Equal("0", await S(Local!, "select count(*) from lv_a where id = 9100")); await tx.CommitAsync(); await using var f = new NpgsqlCommand("select pg_stat_force_next_flush()", c); await f.ExecuteNonQueryAsync(); }
        await Sync().LiveAsync(() => { }); Assert.True(await Same());

        // truncate · وجدول 5000 صف محذوف منه نص
        await X(Cloud!, "truncate lv_page"); await Sync().LiveAsync(() => { }); Assert.True(await Same());

        // فحص التطابق مع السحابة الحية + إصلاح المختلف بس
        await X(Local!, "delete from lv_a where id < 6; insert into lv_big values ('zz', 1, '')"); await Task.Delay(1200);
        var ck = await Sync().CheckAsync(() => { }); Assert.True(ck!.Live); Assert.Equal(new[] { "lv_a", "lv_big" }, ck.Bad.Select(b => b.Table)); Assert.DoesNotContain("app_secrets", ck.Missing);
        var fx = await Sync().RepairAsync(ck.Bad, () => { }); Assert.Empty(fx!.Bad); Assert.True(await Same());

        // (I1) مهلة في الصفوف بس: الدفعة تتقسم وتكمل · جدول فاشل حتى بصف واحد ⇒ هو بس يتأجّل، والباقي يوصل
        await X(Local!, "delete from lv_a where id between 100 and 160"); await X(Cloud!, "insert into lv_a (id, name) values (9200, 's')"); _slowT = "lv_a"; _slowMax = 10; await Sync().LiveAsync(() => { }); Assert.True(await Same(), string.Join("\n", _log)); Assert.Empty(LiveSync.Deferred);
        await X(Local!, "delete from lv_a where id between 100 and 160"); await X(Cloud!, "insert into lv_a (id, name) values (9201, 's'); insert into lv_page values (70000, 'ok')"); _slowMax = 0; var (rd, _) = await Sync().LiveAsync(() => { });
        Assert.Equal("ok", rd.St); Assert.Equal(new[] { "lv_a" }, LiveSync.Deferred); Assert.Equal("ok", await S(Local!, "select v from lv_page where id = 70000")); Assert.Equal("0", await S(Local!, "select count(*) from lv_a where id = 9201"));
        _slowT = ""; LiveSync.ClearDeferred(); await Sync().LiveAsync(() => { }); Assert.True(await Same(), string.Join("\n", _log));

        // (I2) أول دورة بعد الليلي ما تشتغلش 1–5 العصر، وبعد ما تكمل مرة اللي بعدها عادي
        var ls = new LiveSync(Local!, new MirrorConfig().ExcludeTables, _log.Add); Task<JsonDocument> Call(string fn, object x) { using var d = JsonDocument.Parse(JsonSerializer.Serialize(x)); return Task.FromResult(JsonDocument.Parse(Rpc(fn, d.RootElement))); } var pk = new DateTime(2026, 12, 24, 14, 0, 0);
        Assert.NotEqual("wait", (await ls.RunAsync(Call, nowCairo: pk)).St); await X(Local!, "create table if not exists lv_keep as select * from mirror.state; delete from mirror.state where k like 'live:%'");
        Assert.Equal("wait", (await ls.RunAsync(Call, nowCairo: pk)).St); Assert.NotEqual("wait", (await ls.RunAsync(Call, nowCairo: pk.AddHours(3))).St); Assert.NotEqual("wait", (await ls.RunAsync(Call, nowCairo: pk)).St); await X(Local!, "drop table lv_keep");

        // (I4) عدّاد السقف محفوظ
        var pa = new LivePace(new MirrorConfig { LiveRefresh = true, LiveDailyMb = 1 }); pa.Due(pk); pa.Done(pk, true, 2_000_000); await pa.SaveAsync(Local!); var pb = new LivePace(new MirrorConfig { LiveRefresh = true, LiveDailyMb = 1 }); await pb.LoadAsync(Local!); Assert.True(pb.Due(pk.AddMinutes(1))); Assert.True(pb.Capped); Assert.Equal(2_000_000, pb.BytesToday); pb.Due(pk.AddDays(1)); Assert.False(pb.Capped);

        // مفتاح الإيقاف · والدالة مش موجودة على السحابة ⇒ off من غير خطأ
        await X(Cloud!, "update app_config set value = value - 'mirror_live' where key = 'p2'"); Assert.Equal("off", (await Sync().LiveAsync(() => { })).r.St); Assert.Null(await Sync().CheckAsync(() => { })); await X(Cloud!, "update app_config set value = value || '{\"mirror_live\": true}' where key = 'p2'");

        // قياس: 23 ألف صف (زي store_rows) اتغيّر فيه صف واحد
        await X(Cloud!, "insert into lv_page select g, repeat('v', 300) from generate_series(1, 23000) g"); await Sync().LiveAsync(() => { }); Assert.True(await Same());
        await X(Cloud!, "vacuum analyze lv_page"); await X(Cloud!, "update lv_page set v = 'w' where id = 5"); var sw = Stopwatch.StartNew(); var (r9, b9) = await Sync().LiveAsync(() => { }); sw.Stop(); Assert.True(await Same());
        Console.WriteLine($"LIVE 23k rows, 1 changed: {sw.ElapsedMilliseconds} ms · {b9} bytes · {r9.Calls} calls"); Assert.True(b9 < 20000, "bytes " + b9);
    }

    [Fact]
    public void PaceNightCapAndBackoff()
    {
        var p = new LivePace(new MirrorConfig { LiveRefresh = true, LiveDailyMb = 1 }); var d = new DateTime(2026, 12, 24, 12, 0, 0);
        Assert.True(p.Due(d)); p.Done(d, true, 10); Assert.False(p.Due(d.AddSeconds(30))); Assert.True(p.Due(d.AddSeconds(60)));
        p.Done(d, false, 0); Assert.False(p.Due(d.AddSeconds(100))); Assert.True(p.Due(d.AddSeconds(120)));
        p.Done(d, true, 2_000_000); Assert.True(p.Capped); Assert.False(p.Due(d.AddMinutes(10))); Assert.True(p.Due(d.AddMinutes(15)));
        var n = d.Date.AddDays(1).AddHours(2); Assert.True(p.Due(n)); Assert.False(p.Capped); p.Done(n, true, 0); Assert.False(p.Due(n.AddMinutes(4))); Assert.True(p.Due(n.AddMinutes(5)));
    }
}
