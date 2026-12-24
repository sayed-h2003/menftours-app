// Smart Manager Local Mirror — اختبارات: حقنة الواجهة (زي دالة Edge «app»)، تبديل الـCDN، JWT المحلي، الاحتفاظ بالنسخ، والمزامنة على قاعدة محلية حقيقية
// اختبارات المزامنة بتتعدّى لو SMM_TEST_CONN مش متضبّط (قاعدة Postgres محلية فيها schema mirror من 01_bootstrap.sql)
using System.Text.Json;
using Mirror;
using Npgsql;
using Xunit;

public class HtmlTests
{
    [Fact]
    public void InjectsSupaPubBeforeFirstTitleOnly()
    {
        var html = "<html><head><link rel=\"stylesheet\" href=\"https://cdn.jsdelivr.net/npm/bootstrap@5.3.2/dist/css/bootstrap.rtl.min.css\"><title>A</title></head><body><script>var s='<title>x</title>';</script></body></html>";
        var out1 = Gateway.PrepareHtml(html, "http://127.0.0.1:18766/", "tok<en");
        Assert.Contains("<script>window.__SUPA_PUB={\"url\":\"http://127.0.0.1:18766\",\"anon\":\"tok\\u003cen\"};window.__AS_EXEC__=\"\";", out1);
        var ti = out1.IndexOf("<title>"); Assert.True(ti > 0 && out1[..ti].EndsWith("</script>") && out1.IndexOf("<script>window.__SUPA_PUB") < ti);   // لازقة قبل أول <title> بالظبط
        Assert.Single(System.Text.RegularExpressions.Regex.Matches(out1, "window.__SUPA_PUB="));          // مرة واحدة بس (String.replace في JS)
        Assert.Contains("http://127.0.0.1:18766/vendor/jsdelivr/bootstrap@5.3.2/dist/css/bootstrap.rtl.min.css", out1);
        Assert.DoesNotContain("cdn.jsdelivr.net", out1);
    }
    [Fact]
    public void RewritesAllCdnHosts()
    {
        var html = "<title></title>" + string.Join("\n", new[] { "https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js", "https://fonts.googleapis.com/css2?family=Cairo:wght@400;600&display=swap", "<link rel=\"preconnect\" href=\"https://fonts.gstatic.com\">", "var CDN = 'https://cdnjs.cloudflare.com/ajax/libs/';" });
        var o = Gateway.PrepareHtml(html, "http://127.0.0.1:1", "a");
        foreach (var h in new[] { "cdn.jsdelivr.net", "cdnjs.cloudflare.com", "fonts.googleapis.com", "fonts.gstatic.com" }) Assert.DoesNotContain(h, o);
        Assert.Contains("http://127.0.0.1:1/vendor/fonts/css2?family=Cairo", o);
        Assert.Contains("var CDN = 'http://127.0.0.1:1/vendor/cdnjs/';", o);
    }
}

public class JwtTests
{
    [Fact]
    public void SignAndVerifyRoundTrip()
    {
        var t = LocalJwt.Sign("0123456789abcdef0123456789abcdef0123456789abcdef", "anon", TimeSpan.FromDays(1));
        Assert.True(LocalJwt.Verify("0123456789abcdef0123456789abcdef0123456789abcdef", t, out var p));
        Assert.Equal("anon", p.GetProperty("role").GetString());
        Assert.False(LocalJwt.Verify("wrong-secret-wrong-secret-wrong-secret-wrong", t, out _));
    }
    [Fact]
    public void SecretsAreGeneratedOnceAndReloaded()
    {
        var p = Path.Combine(Path.GetTempPath(), "smm_test_" + Guid.NewGuid().ToString("N") + ".dat");
        var a = LocalSecrets.LoadOrCreate(p, new PlainFileProtector()); var b = LocalSecrets.LoadOrCreate(p, new PlainFileProtector());
        Assert.Equal(a.JwtSecret, b.JwtSecret); Assert.True(a.JwtSecret.Length >= 64); Assert.NotEqual(a.AuthenticatorPw, a.MirrorPw);
        File.Delete(p);
    }
}

public class BackupRetentionTests
{
    [Fact]
    public void KeepsRecentDaysAndMonthlyFirsts()
    {
        var dir = Path.Combine(Path.GetTempPath(), "smm_bk_" + Guid.NewGuid().ToString("N")); Directory.CreateDirectory(dir);
        var cfgPath = Path.Combine(dir, "mirror.json"); var cfg = MirrorConfig.Load(cfgPath); cfg.BackupDir = dir; cfg.RetentionDays = 30; cfg.MonthlyKeepMonths = 12;
        var today = new DateOnly(2026, 12, 23);
        foreach (var d in new[] { today, today.AddDays(-29), today.AddDays(-31), new DateOnly(2026, 11, 1), new DateOnly(2026, 6, 1), new DateOnly(2025, 11, 1), new DateOnly(2026, 6, 2) }) File.WriteAllText(Path.Combine(dir, BackupService.FileName(d)), "x");
        var n = new BackupService(cfg, new LocalSecrets(), _ => { }).Prune(today);
        var left = Directory.GetFiles(dir, "*.dump").Select(Path.GetFileName).OrderBy(x => x).ToArray();
        Assert.Equal(3, n);
        Assert.Equal(new[] { "smp_2026-06-01.dump", "smp_2026-11-01.dump", "smp_2026-11-24.dump", "smp_2026-12-23.dump" }, left);
        Directory.Delete(dir, true);
    }
}

public class SchedulerTests
{
    [Fact]
    public void SyncDueOnlyAfterTimeAndOncePerDay()
    {
        var cfg = new MirrorConfig { SyncTime = "03:15" };
        var s = new Scheduler(cfg, () => Task.CompletedTask, () => Task.CompletedTask, null, _ => { });
        Assert.False(s.SyncDue(new DateTime(2026, 12, 23, 2, 0, 0)));
        Assert.True(s.SyncDue(new DateTime(2026, 12, 23, 3, 16, 0)));
        Assert.True(s.SyncDue(new DateTime(2026, 12, 23, 14, 0, 0)));   // الجهاز كان قافل الساعة 3 ⇒ عند أول فتح
        int runs = 0; var sr = new Scheduler(new MirrorConfig { SyncTime = "00:00", BackupAfterSync = false }, () => { runs++; return Task.CompletedTask; }, () => Task.CompletedTask, null, _ => { }) { SyncOk = () => false };
        sr.TickAsync().Wait(); sr.TickAsync().Wait(); Assert.Equal(1, runs); Assert.Null(sr.LastSyncDay);   // (0.2.5) فشلت ⇒ مستنية 10 دقايق ولسه مستحقة
        var s2 = new Scheduler(cfg, () => Task.CompletedTask, () => Task.CompletedTask, null, _ => { }, lastSync: new DateOnly(2026, 12, 23));
        Assert.False(s2.SyncDue(new DateTime(2026, 12, 23, 14, 0, 0)));
    }
}

/// <summary>المزامنة على Postgres حقيقي: جدولين تجريبيين (بمفتاح أساسي ومن غيره) + جدول مستبعد — شكل bak.delta بالظبط.</summary>
[Collection("db")]
public class DeltaSyncDbTests : IAsyncLifetime
{
    static readonly string? Conn = Environment.GetEnvironmentVariable("SMM_TEST_CONN");
    readonly List<string> _log = new();
    public async Task InitializeAsync()
    {
        if (Conn == null) return;
        await using var c = new NpgsqlConnection(Conn); await c.OpenAsync();
        await new NpgsqlCommand(@"create schema if not exists mirror;
            create table if not exists mirror.state (k text primary key, v jsonb not null, at timestamptz not null default now());
            create table if not exists mirror.sync_log (id bigserial primary key, at timestamptz not null default now(), day date, kind text, puts int, dels int, skipped int, ms int, note text);
            drop table if exists public.t_sync_pk, public.t_sync_nopk, public.t_sync_excl, public.t_sync_pk2, public.t_sync_ident, public.t_sync_ident2;
            create table public.t_sync_ident (id bigint generated always as identity primary key, name text);
            create table public.t_sync_ident2 (code text primary key, n bigint generated always as identity, name text);
            create table public.t_sync_pk (id bigint primary key, name text, amt numeric(18,2), tags jsonb, updated_at timestamptz default now());
            create table public.t_sync_pk2 (a text not null, b int not null, v text, primary key (a, b));
            create table public.t_sync_nopk (code text, label text);
            create table public.t_sync_excl (id int primary key, v text);
            create or replace function public.t_sync_boom() returns trigger language plpgsql as $$ begin raise exception 'trigger must not fire under replica'; end $$;
            create trigger t_sync_boom before insert or update or delete on public.t_sync_pk for each row execute function public.t_sync_boom();
            delete from mirror.state where k like 'sync_cursor' or k like 'seed:t_sync%'; delete from mirror.sync_log where day between '2026-12-20' and '2026-12-21';", c).ExecuteNonQueryAsync();
    }
    public async Task DisposeAsync()
    {
        if (Conn == null) return;
        await using var c = new NpgsqlConnection(Conn); await c.OpenAsync();
        await new NpgsqlCommand("drop table if exists public.t_sync_pk, public.t_sync_nopk, public.t_sync_excl, public.t_sync_pk2, public.t_sync_ident, public.t_sync_ident2; drop function if exists public.t_sync_boom(); delete from mirror.state where k = 'sync_cursor' or k like 'seed:t_sync%'", c).ExecuteNonQueryAsync();
    }
    static JsonElement J(string s) => JsonDocument.Parse(s).RootElement;
    async Task<T> Scalar<T>(string sql) { await using var c = new NpgsqlConnection(Conn); await c.OpenAsync(); return (T)(await new NpgsqlCommand(sql, c).ExecuteScalarAsync())!; }

    [SkippableFact]
    public async Task AppliesPutsAndEndsLikeBakDelta()
    {
        Skip.If(Conn == null, "SMM_TEST_CONN not set");
        var ds = new DeltaSync(Conn!, new[] { "t_sync_excl" }, _log.Add);
        // اليوم 1: صفين + صف مركّب + صف من غير مفتاح + جدول مستبعد + جدول مش موجود
        var d1 = J(@"{""put"":[
            {""t"":""t_sync_pk"",""k"":""1"",""r"":{""id"":1,""name"":""أحمد"",""amt"":10.5,""tags"":[""a""],""updated_at"":""2026-12-20T10:00:00+02:00""}},
            {""t"":""t_sync_pk"",""k"":""2"",""r"":{""id"":2,""name"":""منى"",""amt"":null,""tags"":null,""updated_at"":""2026-12-20T11:00:00+02:00""}},
            {""t"":""t_sync_pk2"",""k"":""x|7"",""r"":{""a"":""x"",""b"":7,""v"":""v1""}},
            {""t"":""t_sync_nopk"",""k"":""" + Md5("{\"code\": \"c1\", \"label\": \"l1\"}") + @"#1"",""r"":{""code"":""c1"",""label"":""l1""}},
            {""t"":""t_sync_excl"",""k"":""1"",""r"":{""id"":1,""v"":""secret-ish""}},
            {""t"":""t_sync_missing"",""k"":""1"",""r"":{""id"":1}}],
          ""end"":[]}");
        var s1 = await ds.ApplyDeltaAsync(d1, new DateOnly(2026, 12, 20));
        Assert.Equal(4, s1.Puts); Assert.Equal(0, s1.Deletes); Assert.Equal(2, s1.Skipped);
        Assert.Equal(2L, await Scalar<long>("select count(*) from public.t_sync_pk"));
        Assert.Equal(0L, await Scalar<long>("select count(*) from public.t_sync_excl"));
        Assert.Equal("أحمد", await Scalar<string>("select name from public.t_sync_pk where id = 1"));
        Assert.Equal(new DateOnly(2026, 12, 20), await ds.CursorAsync());
        // اليوم 2: الصف 1 اتغيّر (end للقديم + put للجديد بنفس k) · الصف 2 اتحذف (end من غير put) · صف جديد 3 · حذف الصف من غير مفتاح
        var d2 = J(@"{""put"":[
            {""t"":""t_sync_pk"",""k"":""1"",""r"":{""id"":1,""name"":""أحمد علي"",""amt"":99,""tags"":{""x"":1},""updated_at"":""2026-12-21T09:00:00+02:00""}},
            {""t"":""t_sync_pk"",""k"":""3"",""r"":{""id"":3,""name"":""سعيد"",""amt"":1,""tags"":[],""updated_at"":""2026-12-21T09:00:00+02:00""}}],
          ""end"":[{""t"":""t_sync_pk"",""k"":""1""},{""t"":""t_sync_pk"",""k"":""2""},{""t"":""t_sync_pk2"",""k"":""x|7""},
                   {""t"":""t_sync_nopk"",""k"":""" + Md5("{\"code\": \"c1\", \"label\": \"l1\"}") + @"#1""}]}");
        var s2 = await ds.ApplyDeltaAsync(d2, new DateOnly(2026, 12, 21));
        Assert.Equal(2, s2.Puts); Assert.Equal(4, s2.Deletes);   // end قبل put لنفس المفتاح (1) ⇒ بيتحسب حذف ثم كتابة
        Assert.Equal("أحمد علي", await Scalar<string>("select name from public.t_sync_pk where id = 1"));
        Assert.Equal(0L, await Scalar<long>("select count(*) from public.t_sync_pk where id = 2"));
        Assert.Equal(2L, await Scalar<long>("select count(*) from public.t_sync_pk"));
        Assert.Equal(0L, await Scalar<long>("select count(*) from public.t_sync_pk2"));
        Assert.Equal(0L, await Scalar<long>("select count(*) from public.t_sync_nopk"));
        // إعادة تطبيق نفس اليوم = نفس النتيجة (idempotent)
        var s3 = await ds.ApplyDeltaAsync(d2, new DateOnly(2026, 12, 21));
        Assert.Equal(2L, await Scalar<long>("select count(*) from public.t_sync_pk")); Assert.Equal(2, s3.Puts);
        Assert.Equal(2L, await Scalar<long>("select count(*) from mirror.sync_log where day = '2026-12-21'"));
    }

    [SkippableFact]
    public async Task SeedPagesOverNightsWithCursor()
    {
        Skip.If(Conn == null, "SMM_TEST_CONN not set");
        var dir = Path.Combine(Path.GetTempPath(), "smm_seed_" + Guid.NewGuid().ToString("N")); Directory.CreateDirectory(dir);
        var rows = Enumerable.Range(1, 45).Select(i => $"{{\"k\":\"{i:D4}\",\"r\":{{\"id\":{i},\"name\":\"n{i}\",\"amt\":{i}.5,\"tags\":null,\"updated_at\":\"2026-12-01T00:00:00Z\"}}}}");
        File.WriteAllText(Path.Combine(dir, "seed_t_sync_pk.json"), "[" + string.Join(",", rows) + "]");
        var src = new FileDeltaSource(dir); var ds = new DeltaSync(Conn!, Array.Empty<string>(), _log.Add);
        var (n1, done1) = await ds.SeedTableAsync(src, "t_sync_pk", maxRows: 20, page: 10);   // الليلة الأولى: ميزانية 20 صف
        Assert.Equal(20, n1); Assert.False(done1); Assert.Equal(20L, await Scalar<long>("select count(*) from public.t_sync_pk"));
        var (n2, done2) = await ds.SeedTableAsync(src, "t_sync_pk", maxRows: 1000, page: 10);  // الليلة التانية: الباقي
        Assert.Equal(25, n2); Assert.True(done2); Assert.Equal(45L, await Scalar<long>("select count(*) from public.t_sync_pk"));
        var (n3, done3) = await ds.SeedTableAsync(src, "t_sync_pk", maxRows: 1000, page: 10);  // خلصت ⇒ ولا حاجة
        Assert.Equal(0, n3); Assert.True(done3);
        Directory.Delete(dir, true);
    }
    // (0.2.4) 23502: عمود NOT NULL بقيمة افتراضية اتضاف للسحابة بعد النسخة الليلية ⇒ الصف جاي من غيره
    [SkippableFact]
    public async Task MissingColumnUsesDefaultAndKeepsLocalValue()
    {
        Skip.If(Conn == null, "SMM_TEST_CONN not set");
        await Scalar<int>("alter table public.t_sync_pk2 add column src text not null default 'bank', add column note text; alter table public.t_sync_nopk add column f boolean not null default false; insert into public.t_sync_pk2 (a, b, v, src) values ('y', 1, 'old', 'local'); select 1;");
        var ds = new DeltaSync(Conn!, Array.Empty<string>(), _log.Add);
        var d = J(@"{""put"":[
            {""t"":""t_sync_pk2"",""k"":""x|1"",""r"":{""a"":""x"",""b"":1,""v"":""v1""}},
            {""t"":""t_sync_pk2"",""k"":""y|1"",""r"":{""a"":""y"",""b"":1,""v"":""new""}},
            {""t"":""t_sync_pk2"",""k"":""z|1"",""r"":{""a"":""z"",""b"":1,""v"":null,""src"":""local"",""note"":""n""}},
            {""t"":""t_sync_nopk"",""k"":""q#1"",""r"":{""code"":""c9"",""label"":null}}],""end"":[]}");
        Assert.Equal(4, (await ds.ApplyDeltaAsync(d, new DateOnly(2026, 12, 20))).Puts);
        Assert.Equal("x:v1:bank,y:new:local,z:-:local", await Scalar<string>("select string_agg(a || ':' || coalesce(v, '-') || ':' || src, ',' order by a) from public.t_sync_pk2"));
        await ds.ApplyDeltaAsync(d, new DateOnly(2026, 12, 20));
        Assert.Equal(1L, await Scalar<long>("select count(*) from public.t_sync_nopk where code = 'c9' and not f"));
    }

    // (0.2.5) كل المسار بسحابة وهمية: الصفحات المقصوصة ما بتوقفش البذرة · جدول «خلص» ناقص من نسخة قديمة بيتكمّل · الباقي بس بيتنقل · الفرق اليومي وفحص التطابق بيشتغلوا · الإصلاح
    [SkippableFact]
    public async Task UpgradeResumesRepairsAndVerifies()
    {
        Skip.If(Conn == null, "SMM_TEST_CONN not set");
        await Scalar<int>("create table if not exists mirror.acl (obj text primary key, priv jsonb not null); delete from mirror.state where k in ('schema_sync', 'schema_seed', 'verify'); insert into public.t_sync_pk2 (a, b, v) values ('a001', 1, 'x'); insert into public.t_sync_ident2 (code) values ('s1'); insert into mirror.state (k, v) values ('sync_cursor', '{\"day\": \"2026-12-20\"}'), ('seed:t_sync_pk2', '{\"k\": \"\uffff\", \"done\": true}'), ('seed:t_sync_ident2', '{\"k\": \"\uffff\", \"done\": true}'); select 1");
        var cb = new NpgsqlConnectionStringBuilder(Conn); var seeded = new List<string>(); bool seedTimeout = false;
        string Ans(string fn, JsonElement a)
        {
            if (fn == "mirror_login") return "{\"success\":true,\"token\":\"" + LocalJwt.Sign("s", "mirror", TimeSpan.FromHours(1)) + "\"}";
            if (fn.StartsWith("mirror_live")) return "ERR404";   // سحابة من غير 782 ⇒ الفحص بنسخة الليلة
            if (fn == "mirror_schema") return "{\"items\":[],\"next\":null}";
            if (fn == "mirror_seed_tables") return seedTimeout ? "ERR57014" : "{\"as_of\":\"2026-12-21\",\"tables\":[{\"t\":\"t_sync_pk\",\"n\":3},{\"t\":\"t_sync_pk2\",\"n\":7},{\"t\":\"t_sync_ident2\",\"n\":1},{\"t\":\"t_gone\",\"n\":4}]}";
            if (fn == "mirror_pull") return a.GetProperty("p_day").GetString() == "2026-12-21" ? "{\"day\":\"2026-12-21\",\"end\":[],\"put\":[{\"t\":\"t_sync_pk\",\"k\":\"3\",\"r\":{\"id\":3,\"name\":\"جديد\"}}],\"next\":null}" : "{\"pending\":true}";
            var t = a.GetProperty("p_tbl").GetString()!; var after = a.GetProperty("p_after").GetString()!; if (after == "") seeded.Add(t);
            var all = t == "t_sync_pk2" ? Enumerable.Range(1, 7).Select(i => (k: $"a{i:000}|1", r: $"{{\"a\":\"a{i:000}\",\"b\":1,\"v\":\"n\"}}")) : t == "t_sync_pk" ? Enumerable.Range(1, 3).Select(i => (k: i.ToString(), r: $"{{\"id\":{i},\"name\":\"n\"}}")) : Enumerable.Empty<(string k, string r)>();
            var pg = all.Where(x => string.CompareOrdinal(x.k, after) > 0).ToList(); var two = pg.Take(2).ToList();   // السحابة بتقصّ كل صفحة لصفين
            return "{\"rows\":[" + string.Join(",", two.Select(x => $"{{\"k\":\"{x.k}\",\"r\":{x.r}}}")) + "],\"next\":" + (pg.Count > 2 ? $"\"{two[^1].k}\"" : "null") + "}";
        }
        var api = () => new CloudApi("https://x.example/rest/v1", "anon-key", new FakeRpc { Answer = Ans });
        var sec = new LocalSecrets { MirrorUser = "u", MirrorHash = new string('a', 64) };
        var cs = new CloudSync(new MirrorConfig(), sec, _log.Add, Conn!, api);
        var r = await cs.RunAsync(() => { }, withSchema: false);
        Assert.Null(r.Error); Assert.Equal(0, r.SeedTablesLeft); Assert.Equal(1, r.Days);
        Assert.Equal(7L, await Scalar<long>("select count(*) from public.t_sync_pk2")); Assert.Equal(3L, await Scalar<long>("select count(*) from public.t_sync_pk"));
        Assert.DoesNotContain("t_sync_ident2", seeded);   // كامل ⇒ ما اتنقلش تاني
        Assert.Equal("0", await Scalar<string>("select v ->> 'bad' from mirror.state where k = 'verify'")); Assert.Equal("1", await Scalar<string>("select v ->> 'missing' from mirror.state where k = 'verify'"));
        // ناقص في جدول وزيادة في جدول ⇒ الفحص يمسكهم، والإصلاح يظبطهم هما بس
        await Scalar<int>("delete from public.t_sync_pk2 where a > 'a005'; set session_replication_role = replica; insert into public.t_sync_pk (id) values (99); select 1"); seeded.Clear();
        var c = await cs.CheckAsync(() => { }); Assert.Equal(new[] { "t_sync_pk", "t_sync_pk2" }, c!.Bad.Select(b => b.Table)); Assert.False(c.Stale);
        var c2 = await cs.RepairAsync(c.Bad, () => { }); Assert.Empty(c2!.Bad); Assert.Equal(new[] { "t_sync_pk", "t_sync_pk2" }, seeded);
        // العدّ في السحابة واقف بالمهلة ⇒ المزامنة تكمل بقايمة المرة اللي فاتت
        seedTimeout = true; r = await cs.RunAsync(() => { }, withSchema: false); Assert.Null(r.Error); Assert.Equal(0, r.SeedTablesLeft);
    }

    // (0.2.3) 428C9: جداول identity GENERATED ALWAYS كانت بتوقف البذرة والفرق
    [SkippableFact]
    public async Task IdentityAlwaysTablesSeedAndDelta()
    {
        Skip.If(Conn == null, "SMM_TEST_CONN not set");
        var dir = Path.Combine(Path.GetTempPath(), "smm_ident_" + Guid.NewGuid().ToString("N")); Directory.CreateDirectory(dir);
        File.WriteAllText(Path.Combine(dir, "seed_t_sync_ident.json"), @"[{""k"":""7"",""r"":{""id"":7,""name"":""س""}},{""k"":""9"",""r"":{""id"":9,""name"":""ص""}}]");
        File.WriteAllText(Path.Combine(dir, "seed_t_sync_ident2.json"), @"[{""k"":""a"",""r"":{""code"":""a"",""n"":55,""name"":""س""}}]");
        var ds = new DeltaSync(Conn!, Array.Empty<string>(), _log.Add); var src = new FileDeltaSource(dir);
        Assert.Equal((2, true), await ds.SeedTableAsync(src, "t_sync_ident")); Assert.Equal((1, true), await ds.SeedTableAsync(src, "t_sync_ident2"));
        Assert.Equal("7,9", await Scalar<string>("select string_agg(id::text, ',' order by id) from public.t_sync_ident")); Assert.Equal(55L, await Scalar<long>("select n from public.t_sync_ident2"));
        var s = await ds.ApplyDeltaAsync(J(@"{""put"":[{""t"":""t_sync_ident"",""k"":""7"",""r"":{""id"":7,""name"":""جديد""}},{""t"":""t_sync_ident"",""k"":""12"",""r"":{""id"":12,""name"":""ع""}},
            {""t"":""t_sync_ident2"",""k"":""a"",""r"":{""code"":""a"",""n"":55,""name"":""جديد""}}],""end"":[{""t"":""t_sync_ident"",""k"":""9""}]}"), new DateOnly(2026, 12, 21));
        Assert.Equal(3, s.Puts); Assert.Equal("7جديد,12ع", await Scalar<string>("select string_agg(id || name, ',' order by id) from public.t_sync_ident"));
        Assert.Equal("55جديد", await Scalar<string>("select n || name from public.t_sync_ident2"));   // upsert من غير end ما بيلمسش عمود always
        Directory.Delete(dir, true);
    }
    static string Md5(string s) => Convert.ToHexString(System.Security.Cryptography.MD5.HashData(System.Text.Encoding.UTF8.GetBytes(s))).ToLowerInvariant();
}
