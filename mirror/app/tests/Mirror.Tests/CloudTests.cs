// اختبارات المصدر السحابي بخادم HTTP وهمي — من غير شبكة ولا قاعدة
using System.Net;
using System.Text;
using System.Text.Json;
using Mirror;
using Xunit;

public sealed class FakeRpc : HttpMessageHandler
{
    public readonly List<(string fn, JsonElement args, string auth)> Calls = new();
    public Func<string, JsonElement, string> Answer = (_, _) => "null";
    protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage req, CancellationToken ct)
    {
        var fn = req.RequestUri!.AbsolutePath.Split("/rpc/")[1];
        var args = JsonDocument.Parse(await req.Content!.ReadAsStringAsync(ct)).RootElement.Clone();
        Calls.Add((fn, args, req.Headers.Authorization?.Parameter ?? ""));
        Assert.Equal("anon-key", req.Headers.GetValues("apikey").Single());
        var body = Answer(fn, args);
        if (body == "ERR57014") return new HttpResponseMessage(HttpStatusCode.InternalServerError) { Content = new StringContent("{\"code\":\"57014\",\"message\":\"canceling statement due to statement timeout\"}", Encoding.UTF8, "application/json") };
        if (body == "ERR404") return new HttpResponseMessage(HttpStatusCode.NotFound) { Content = new StringContent("{\"code\":\"PGRST202\",\"message\":\"no function\"}", Encoding.UTF8, "application/json") };
        return body.StartsWith("ERR") ? new HttpResponseMessage(HttpStatusCode.Forbidden) { Content = new StringContent("{\"message\":\"nope\"}", Encoding.UTF8, "application/json") }
                                      : new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent(body, Encoding.UTF8, "application/json") };
    }
}

public class CloudSourceTests
{
    static string Jwt(long expIn) => LocalJwt.Sign("s", "mirror", TimeSpan.FromSeconds(expIn));
    static (CloudDeltaSource src, FakeRpc rpc, LocalSecrets sec, int saves) Make(Func<string, JsonElement, string> answer)
    {
        var rpc = new FakeRpc { Answer = answer };
        var api = new CloudApi("https://x.example/rest/v1", "anon-key", rpc);
        var sec = new LocalSecrets { MirrorUser = "u", MirrorHash = new string('a', 64) };
        int saves = 0;
        var auth = new MirrorAuth(api, sec, () => saves++, _ => { });
        return (new CloudDeltaSource(api, auth, _ => { }, page: 500), rpc, sec, saves);
    }

    [Fact]
    public async Task LoginOnceThenPagesConcatenated()
    {
        // 3 صفحات: المغلق (del) ⇒ المغلق الباقي + أول put ⇒ باقي put — بنفس مؤشر (op,t,k) اللي السحابة بترجّعه
        var pages = new Dictionary<string, string>
        {
            ["del||"] = "{\"day\":\"2026-12-20\",\"end\":[{\"t\":\"b\",\"k\":\"8\"},{\"t\":\"b\",\"k\":\"9\"}],\"put\":[],\"n\":2,\"next\":{\"op\":\"del\",\"t\":\"b\",\"k\":\"9\"}}",
            ["del|b|9"] = "{\"day\":\"2026-12-20\",\"end\":[{\"t\":\"c\",\"k\":\"1\"}],\"put\":[{\"t\":\"a\",\"k\":\"1\",\"r\":{\"id\":1}}],\"n\":2,\"next\":{\"op\":\"put\",\"t\":\"a\",\"k\":\"1\"}}",
            ["put|a|1"] = "{\"day\":\"2026-12-20\",\"end\":[],\"put\":[{\"t\":\"a\",\"k\":\"2\",\"r\":{\"id\":2}},{\"t\":\"c\",\"k\":\"1\",\"r\":{\"id\":3}}],\"n\":2,\"next\":null}",
        };
        var (src, rpc, sec, _) = Make((fn, a) => fn == "mirror_login" ? "{\"success\":true,\"token\":\"" + Jwt(3600) + "\"}"
                                                : pages[a.GetProperty("p_op").GetString() + "|" + a.GetProperty("p_t").GetString() + "|" + a.GetProperty("p_k").GetString()]);
        using var d = await src.DeltaAsync(new DateOnly(2026, 12, 20), default);
        Assert.Equal(3, d.RootElement.GetProperty("put").GetArrayLength());
        Assert.Equal(3, d.RootElement.GetProperty("end").GetArrayLength());
        Assert.Equal("c", d.RootElement.GetProperty("put")[2].GetProperty("t").GetString());
        Assert.Equal("c", d.RootElement.GetProperty("end")[2].GetProperty("t").GetString());
        Assert.Equal(new[] { "mirror_login", "mirror_pull", "mirror_pull", "mirror_pull" }, rpc.Calls.Select(c => c.fn).ToArray());
        Assert.Equal(500, rpc.Calls[1].args.GetProperty("p_size").GetInt32());
        Assert.Equal(sec.CloudToken, rpc.Calls[1].auth);          // الصفحات بتوكن mirror
        Assert.Equal("anon-key", rpc.Calls[0].auth);               // الدخول بالمفتاح العام
        Assert.True(MirrorAuth.Fresh(sec.CloudToken));
    }

    [Fact]
    public async Task SameAndPendingAndOff()
    {
        var mode = "same";
        var (src, _, sec, _) = Make((fn, _) => fn == "mirror_login" ? "{\"success\":true,\"token\":\"" + Jwt(3600) + "\"}" : "{\"day\":\"2026-12-20\",\"" + mode + "\":true}");
        using (var d = await src.DeltaAsync(new DateOnly(2026, 12, 20), default)) Assert.Equal(0, d.RootElement.GetProperty("put").GetArrayLength());
        mode = "pending"; using (var d = await src.DeltaAsync(new DateOnly(2026, 12, 20), default)) Assert.True(d.RootElement.TryGetProperty("pending", out _));
        mode = "off"; using (var d = await src.DeltaAsync(new DateOnly(2026, 12, 20), default)) Assert.True(d.RootElement.TryGetProperty("off", out _));
    }

    [Fact]
    public async Task ExpiredTokenIsRenewedAndSaved()
    {
        int logins = 0;
        var (src, rpc, sec, _) = Make((fn, _) => fn == "mirror_login" ? (++logins, "{\"success\":true,\"token\":\"" + Jwt(3600) + "\"}").Item2 : "{\"as_of\":\"2026-12-19\",\"tables\":[{\"t\":\"b\",\"n\":1},{\"t\":\"a\",\"n\":2}]}");
        sec.CloudToken = Jwt(60);   // باقي دقيقة بس ⇒ يتجدد
        var ts = await src.SeedTablesAsync(default);
        Assert.Equal(new[] { "a", "b" }, ts); Assert.Equal(new DateOnly(2026, 12, 19), src.AsOf); Assert.Equal(1, logins);
        await src.SeedTablesAsync(default); Assert.Equal(1, logins);   // التوكن الجديد صالح ⇒ مفيش دخول تاني
    }

    [Fact]
    public async Task TimeoutShrinksPageAndRetries()
    {
        int calls = 0;
        var (src, rpc, _, _) = Make((fn, a) => fn == "mirror_login" ? "{\"success\":true,\"token\":\"" + Jwt(3600) + "\"}"
                                             : (++calls == 1 ? "ERR57014" : "{\"t\":\"a\",\"n\":0,\"rows\":[],\"next\":null}"));
        using var d = await src.SeedPageAsync("a", "", 1000, default);
        Assert.Equal(0, d.RootElement.GetArrayLength());
        Assert.Equal(500, rpc.Calls[1].args.GetProperty("p_size").GetInt32());   // الافتراضي 500
        Assert.Equal(250, rpc.Calls[2].args.GetProperty("p_size").GetInt32());   // بعد 57014 ⇒ النص
        Assert.Equal(250, src.PageSize);
    }

    // (0.2.5) مهلة/عطل مؤقت في السحابة ⇒ إعادة محاولة · الخطأ الحقيقي بيرجع على طول
    [Fact]
    public async Task TransientTimeoutRetriesTableListAndSchema()
    {
        int a1 = 0, a2 = 0;
        var (src, _, _, _) = Make((fn, _) => fn == "mirror_login" ? "{\"success\":true,\"token\":\"" + Jwt(3600) + "\"}"
            : fn == "mirror_seed_tables" ? (++a1 < 3 ? "ERR57014" : "{\"as_of\":\"2026-12-19\",\"tables\":[{\"t\":\"a\",\"n\":7}]}")
            : (++a2 < 8 ? "ERR57014" : "{\"items\":[{\"n\":\"a\",\"d\":\"x\"}],\"next\":null}"));
        src.RetryBaseMs = 1;
        Assert.Equal(new[] { "a" }, await src.SeedTablesAsync(default)); Assert.Equal(7, src.Counts["a"]);
        Assert.Single(await src.SchemaAsync("fn", default));   // 500→250→125→62→31→25 وبعدها إعادات بنفس الحجم
        a1 = -99; await Assert.ThrowsAsync<CloudApiException>(() => src.SeedTablesAsync(default)); Assert.Equal(-95, a1);   // 4 محاولات وبس
    }

    [Fact]
    public async Task ShortSeedPageWithNextIsNotTheEnd()
    {
        var next = "\"k1\"";
        var (src, _, _, _) = Make((fn, _) => fn == "mirror_login" ? "{\"success\":true,\"token\":\"" + Jwt(3600) + "\"}" : "{\"rows\":[{\"k\":\"k1\",\"r\":{}}],\"next\":" + next + "}");
        using (await src.SeedPageAsync("a", "", 500, default)) Assert.True(src.SeedMore);
        next = "null"; using (await src.SeedPageAsync("a", "k1", 500, default)) Assert.False(src.SeedMore);
    }

    [Fact]
    public async Task LoginFailureIsExplained()
    {
        var (src, _, _, _) = Make((fn, _) => "{\"success\":false,\"noperm\":true}");
        var e = await Assert.ThrowsAsync<InvalidOperationException>(() => src.SeedTablesAsync(default));
        Assert.Contains("mirror", e.Message);
        var (src2, _, _, _) = Make((fn, _) => fn == "mirror_login" ? "{\"success\":true,\"token\":\"" + Jwt(3600) + "\"}" : "ERR");
        var e2 = await Assert.ThrowsAsync<CloudApiException>(() => src2.SeedTablesAsync(default));
        Assert.Equal(403, e2.Status); Assert.DoesNotContain("anon-key", e2.Message);
    }

    [Fact]
    public async Task HotAndSchemaPaging()
    {
        var (src, rpc, _, _) = Make((fn, a) => fn switch
        {
            "mirror_login" => "{\"success\":true,\"token\":\"" + Jwt(3600) + "\"}",
            "mirror_hot" => a.GetProperty("p_known").GetProperty("trips").GetString() == "t1" ? "{\"same\":true}" : "{\"ver\":{\"trips\":\"t1\"},\"changed\":[\"trips\"]}",
            "mirror_schema" => a.GetProperty("p_after").GetString() == "" ? "{\"kind\":\"tables\",\"n\":1,\"items\":[{\"n\":\"a\",\"d\":\"create table a();\"}],\"next\":\"a\"}" : "{\"kind\":\"tables\",\"n\":1,\"items\":[{\"n\":\"b\",\"d\":\"create table b();\"}],\"next\":null}",
            _ => "null"
        });
        Assert.Null(await src.HotAsync(new() { ["trips"] = "t1" }, default));
        var r = await src.HotAsync(new() { ["trips"] = "t0" }, default);
        Assert.Equal(new[] { "trips" }, r!.Value.changed); Assert.Equal("t1", r.Value.ver["trips"]);
        var items = await src.SchemaAsync("tables", default);
        Assert.Equal(new[] { "a", "b" }, items.Select(i => i.n).ToArray());
        Assert.Equal(new[] { "ext", "types", "seq", "tables", "idx", "fn", "views", "fk", "trg", "pol" }, SchemaSeed.Kinds);
    }

    [Fact]
    public void ConfiguredNeedsUrlAnonAndCredentials()
    {
        var cfg = new MirrorConfig { CloudUrl = "https://x.example", CloudAnon = "k" }; var sec = new LocalSecrets();
        Assert.False(CloudSync.Configured(cfg, sec));
        sec.MirrorUser = "u"; sec.MirrorHash = LocalSecrets.Sha256Hex("pw"); Assert.Equal(64, sec.MirrorHash.Length);
        Assert.True(CloudSync.Configured(cfg, sec));
        Assert.Equal("5e884898da28047151d0e56f8dc6292773603d0d6aabbdd62a11ef721d1542d8", LocalSecrets.Sha256Hex("password"));   // نفس sha256 اللي الواجهة بتبعته لـ app_login
    }
}
