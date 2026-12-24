// مسار القراءة المحلي: مفاتيح التشغيل المحلية من غير أسرار · محرك الحسابات من الجهاز برمز مستخدم · أثر المزامنة على كاش الأرصدة
using System.Net;
using System.Text;
using System.Text.Json;
using Mirror;
using Npgsql;
using Xunit;

[Collection("db")]
public class LocalReadTests
{
    static readonly string? Conn = Environment.GetEnvironmentVariable("SMM_TEST_CONN");
    static async Task<string> One(NpgsqlConnection c, string sql) => (await new NpgsqlCommand(sql, c).ExecuteScalarAsync())?.ToString() ?? "";

    [Fact]
    public async Task SeedsOnlyFixedNonSecretFlags()
    {
        if (Conn == null) return; await using var c = new NpgsqlConnection(Conn); await c.OpenAsync();
        await new NpgsqlCommand("drop table if exists public.gas_props; create table public.gas_props (k text primary key, v text not null)", c).ExecuteNonQueryAsync();
        await DbInit.SeedPropsAsync(c, true); var x1 = await One(c, "select string_agg(xmin::text, ',' order by k) from gas_props"); await DbInit.SeedPropsAsync(c, true); Assert.Equal(x1, await One(c, "select string_agg(xmin::text, ',' order by k) from gas_props"));   // ما بتكتبش من غير تغيير
        Assert.Equal("", await One(c, "select string_agg(k, ',') from gas_props where k ~* '(key|secret|token|pass|cred|webhook)' or length(v) > 40 and k <> 'STORE_INFO' or v ~ 'https?:'"));
        var si = JsonDocument.Parse(await One(c, "select v from gas_props where k = 'STORE_INFO'")).RootElement; var g = si.GetProperty("store").GetProperty("groups").EnumerateArray().Select(x => x.GetString()).ToList(); Assert.Contains("gas", g); Assert.Contains("wgl", g);
        await DbInit.SeedPropsAsync(c, false); Assert.Equal("f", (await One(c, "select v::jsonb -> 'store' -> 'groups' ? 'gas' from gas_props where k = 'STORE_INFO'")).ToLowerInvariant()[..1]);
        await new NpgsqlCommand("drop table public.gas_props", c).ExecuteNonQueryAsync(); await DbInit.SeedPropsAsync(c, true);   // قاعدة من غير الجدول ⇒ من غير خطأ
    }

    [Fact]
    public async Task EngineIsServedLocallyToSignedInUserOnly()
    {
        var dir = Path.Combine(Path.GetTempPath(), "eng" + Guid.NewGuid().ToString("N")); Directory.CreateDirectory(dir); var html = Path.Combine(dir, "p.html"); await File.WriteAllTextAsync(html, "<title>x</title>");
        await File.WriteAllTextAsync(Path.Combine(dir, "ver.json"), "{\"ok\":true,\"h\":\"H1\",\"rh\":\"R1\"}"); await File.WriteAllTextAsync(Path.Combine(dir, "rt.js"), "RT"); await File.WriteAllTextAsync(Path.Combine(dir, "src.txt"), "SRC");
        var l = new System.Net.Sockets.TcpListener(IPAddress.Loopback, 0); l.Start(); var port = ((IPEndPoint)l.LocalEndpoint).Port; l.Stop(); var sec = LocalSecrets.LoadOrCreate(Path.Combine(dir, "s.dat"), new PlainFileProtector());
        await using var gw = new Gateway(new MirrorConfig { Port = port, PostgrestPort = 1, AppHtmlPath = html, EngineDir = dir }, sec, () => new GatewayState(), _ => { }); await gw.StartAsync(); using var http = new HttpClient(new HttpClientHandler { UseProxy = false });
        async Task<(HttpStatusCode st, string b, string h)> Get(string w, string? tok) { var m = new HttpRequestMessage(HttpMethod.Get, $"http://127.0.0.1:{port}/functions/v1/gas?web={w}"); if (tok != null) m.Headers.TryAddWithoutValidation("Authorization", "Bearer " + tok); var r = await http.SendAsync(m); return (r.StatusCode, await r.Content.ReadAsStringAsync(), r.Headers.TryGetValues("X-Gas-H", out var v) ? v.Single() : ""); }
        var t = LocalJwt.Sign(sec.JwtSecret, "authenticated", TimeSpan.FromMinutes(5), new Dictionary<string, object> { ["app_user"] = "u" });
        foreach (var bad in new[] { null, "x", Gateway.AnonKey(sec) }) Assert.Equal(HttpStatusCode.Unauthorized, (await Get("src", bad)).st);
        Assert.Equal((HttpStatusCode.OK, "RT", "R1"), await Get("rt", t)); Assert.Equal((HttpStatusCode.OK, "SRC", "H1"), await Get("src", t)); Assert.Equal(HttpStatusCode.OK, (await Get("ver", t)).st); Assert.Equal(HttpStatusCode.NotFound, (await Get("../s.dat", t)).st);
        await gw.DisposeAsync(); Directory.Delete(dir, true);
    }

    [Fact]
    public async Task ReadOnlyLetsDerivedCachesThroughAndSyncRefreshesBalances()
    {
        if (Conn == null) return; var name = "lr_" + Guid.NewGuid().ToString("N")[..8]; await using (var a = new NpgsqlConnection(Conn)) { await a.OpenAsync(); await new NpgsqlCommand("create database " + name, a).ExecuteNonQueryAsync(); }
        try
        {
            await using var c = new NpgsqlConnection(new NpgsqlConnectionStringBuilder(Conn) { Database = name, Pooling = false }.ToString()); await c.OpenAsync();
            await new NpgsqlCommand(@"create schema mirror; create sequence gl_chg_seq; create table gl_chg_meta (id int primary key, horizon bigint not null); insert into gl_chg_meta values (1, 0); create table glx_balc (one boolean primary key, tok text);
                create table gl_entries (id text primary key, chg bigint); create table gl_lines (id text primary key, chg bigint); create table msg_rcpt (id int primary key);", c).ExecuteNonQueryAsync();
            var ro = await File.ReadAllTextAsync(Path.Combine(Root(), "mirror", "db", "98_read_only.sql")); for (var i = 0; i < 2; i++) await new NpgsqlCommand(ro, c).ExecuteNonQueryAsync();
            await new NpgsqlCommand("select set_config('request.method', 'POST', false), set_config('request.path', '/rpc/x', false)", c).ExecuteNonQueryAsync();
            await new NpgsqlCommand("insert into glx_balc values (true, 'old')", c).ExecuteNonQueryAsync();   // كاش الأرصدة وقت القراءة
            foreach (var t in new[] { "gl_entries values ('a', 1)", "msg_rcpt values (1)" }) { var e = await Assert.ThrowsAsync<PostgresException>(() => new NpgsqlCommand("insert into " + t, c).ExecuteNonQueryAsync()); Assert.Equal("P0001", e.SqlState); }
            await new NpgsqlCommand("select set_config('request.path', '/rpc/msg_get', false)", c).ExecuteNonQueryAsync(); await new NpgsqlCommand("insert into msg_rcpt values (1)", c).ExecuteNonQueryAsync(); Assert.Equal("0", await One(c, "select count(*) from msg_rcpt"));   // القراءة تكمّل والأثر ما يتكتبش
            await new NpgsqlCommand("begin; set local session_replication_role = replica; insert into gl_lines values ('l', 700); commit", c).ExecuteNonQueryAsync();
            Assert.Equal("2701|700|0", await One(c, "select (select last_value from gl_chg_seq) || '|' || (select horizon from gl_chg_meta) || '|' || (select count(*) from glx_balc)"));
        }
        finally { await using var a = new NpgsqlConnection(Conn); await a.OpenAsync(); await new NpgsqlCommand("drop database " + name + " with (force)", a).ExecuteNonQueryAsync(); }
    }
    static string Root() { var d = new DirectoryInfo(AppContext.BaseDirectory); while (d != null && !File.Exists(Path.Combine(d.FullName, "mirror", "db", "98_read_only.sql"))) d = d.Parent; return d!.FullName; }
}
