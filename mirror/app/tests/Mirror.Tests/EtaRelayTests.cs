// (0.4.9) EtaRelay: بياخد الطلب ويبعته لموقع الضرائب زي ما هو ويرجّع الرد · مضيف غريب ⇒ ولا نداء · off/standby/فشل دخول ⇒ توقف · السجل من غير مسار ولا أسرار
using System.Net;
using System.Text;
using System.Text.Json;
using Mirror;
using Xunit;

public sealed class EtaRelayTests
{
    sealed class Fake : HttpMessageHandler
    {
        public readonly List<(string fn, JsonElement a)> Rpc = new(); public readonly List<(string m, string url, string body, string auth, string ct, string ck)> Eta = new(); public Queue<string> Take = new(); public bool Net = true, LoginFail;
        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage q, CancellationToken ct)
        {
            var u = q.RequestUri!.ToString(); HttpResponseMessage J(string b) => new(HttpStatusCode.OK) { Content = new StringContent(b, Encoding.UTF8, "application/json") };
            if (!u.Contains("cloud.test"))
            {
                var qb = q.Content == null ? "" : await q.Content.ReadAsStringAsync(ct); lock (Eta) Eta.Add((q.Method.Method, u, qb, q.Headers.Authorization?.ToString() ?? "", q.Content?.Headers.ContentType?.ToString() ?? "", q.Headers.TryGetValues("cookie", out var ck) ? string.Join(";", ck) : ""));
                if (!Net) throw new HttpRequestException("x", new System.Net.Sockets.SocketException(10054));
                var r = new HttpResponseMessage(HttpStatusCode.Found) { Content = new ByteArrayContent(Encoding.UTF8.GetBytes("أهلا")) }; r.Headers.Location = new Uri("https://invoicing.eta.gov.eg/cb#x"); r.Headers.TryAddWithoutValidation("set-cookie", new[] { "a=1; path=/", "b=2; expires=Wed, 01 Jan 2027 00:00:00 GMT" }); r.Headers.TryAddWithoutValidation("x-other", "z"); return r;
            }
            var fn = u.Split("/rpc/")[1]; var ar = JsonDocument.Parse(await q.Content!.ReadAsStringAsync(ct)).RootElement.Clone(); lock (Rpc) Rpc.Add((fn, ar));
            return J(fn switch { "mirror_login" => LoginFail ? "{\"success\":false,\"locked\":true}" : "{\"success\":true,\"token\":\"" + LocalJwt.Sign("s", "mirror", TimeSpan.FromHours(8)) + "\"}", "eta_rel_take" => Take.Count > 0 ? Take.Dequeue() : "{\"jobs\":[]}", _ => "{\"ok\":true}" });
        }
    }
    static (EtaRelay w, Fake c, List<string> log, MirrorConfig cfg, GatewayState st) Make()
    {
        var dir = Path.Combine(Path.GetTempPath(), "er" + Guid.NewGuid().ToString("N")); Directory.CreateDirectory(dir);
        var cfg = MirrorConfig.Load(Path.Combine(dir, "mirror.json")); cfg.CloudUrl = "https://cloud.test"; cfg.CloudAnon = "anon-key"; var sec = new LocalSecrets { MirrorUser = "mir", MirrorHash = new string('a', 64) };
        var c = new Fake(); var st = new GatewayState { Net = NetState.Ok, Online = true, PgUp = true, PostgrestUp = true }; var log = new List<string>();
        return (new EtaRelay(cfg, sec, () => st, log.Add, null, c) { Worker = "pc:T-1" }, c, log, cfg, st);
    }
    static string Job(string url, string m = "GET", string? body = null) => JsonSerializer.Serialize(new { jobs = new[] { new { id = "11111111-2222-4333-8444-555555555555", req = new { u = url, m, h = new[] { new[] { "authorization", "Bearer SECRET" }, new[] { "content-type", "application/x-www-form-urlencoded" }, new[] { "cookie", "s=9" }, new[] { "host", "evil" } }, b = body == null ? null : Convert.ToBase64String(Encoding.UTF8.GetBytes(body)) } } } });
    static JsonElement Done(Fake c) => c.Rpc.Single(x => x.fn == "eta_rel_done").a.GetProperty("p_res");

    [Fact]
    public async Task ForwardsRequestAndReturnsReply()
    {
        var (w, c, log, _, _) = Make(); c.Take.Enqueue(Job("https://id.eta.gov.eg/Account/Login?tok=PATHSECRET", "POST", "u=1&p=كلمة")); Assert.Equal(1, await w.TickAsync());
        var e = c.Eta.Single(); Assert.Equal(("POST", "u=1&p=كلمة", "Bearer SECRET", "application/x-www-form-urlencoded", "s=9"), (e.m, e.body, e.auth, e.ct, e.ck));
        var r = Done(c); Assert.Equal(302, r.GetProperty("st").GetInt32()); Assert.Equal("أهلا", Encoding.UTF8.GetString(Convert.FromBase64String(r.GetProperty("b").GetString()!)));
        var h = r.GetProperty("h").EnumerateArray().Select(x => x[0].GetString() + "=" + x[1].GetString()).ToArray(); Assert.Equal(2, h.Count(x => x.StartsWith("set-cookie="))); Assert.Contains("location=https://invoicing.eta.gov.eg/cb#x", h); Assert.DoesNotContain(h, x => x.StartsWith("x-other"));
        Assert.Contains(log, l => l.Contains("POST id.eta.gov.eg 302")); Assert.DoesNotContain(log, l => l.Contains("SECRET") || l.Contains("كلمة="));
        await w.TickAsync(); Assert.Equal(3000, c.Rpc.Last(x => x.fn == "eta_rel_take").a.GetProperty("p_ms").GetInt32());
    }
    [Theory]
    [InlineData("https://eta.gov.eg.evil.com/")] [InlineData("http://id.eta.gov.eg/")] [InlineData("https://id.eta.gov.eg:8443/")] [InlineData("https://u@id.eta.gov.eg/")] [InlineData("https://127.0.0.1/")]
    public async Task RefusesOtherHosts(string url) { var (w, c, _, _, _) = Make(); c.Take.Enqueue(Job(url)); await w.TickAsync(); Assert.Empty(c.Eta); Assert.Equal(0, Done(c).GetProperty("st").GetInt32()); }
    [Fact]
    public async Task NetworkFailureIsReported() { var (w, c, _, _, _) = Make(); c.Net = false; c.Take.Enqueue(Job("https://id.eta.gov.eg/")); await w.TickAsync(); var r = Done(c); Assert.Equal(0, r.GetProperty("st").GetInt32()); Assert.NotEqual("", r.GetProperty("err").GetString()); Assert.Single(c.Eta); }
    [Fact]
    public async Task OffStandbyAuthPause()
    {
        foreach (var (b, why) in new[] { ("{\"off\":true}", "switch-off"), ("{\"standby\":true}", "standby") }) { var (w, c, _, _, _) = Make(); c.Take.Enqueue(b); await w.TickAsync(); Assert.False(w.Ready(out var y)); Assert.Equal(why, y); }
        { var (w, c, _, _, _) = Make(); c.LoginFail = true; await w.TickAsync(); Assert.False(w.Ready(out var y)); Assert.Equal("auth", y); }
        { var (w, _, _, cfg, st) = Make(); Assert.True(w.Ready(out _)); st.Net = NetState.CloudDown; Assert.False(w.Ready(out _)); st.Net = NetState.Ok; cfg.EtaRelay = false; Assert.False(w.Ready(out var y)); Assert.Equal("off", y); }
    }
}
