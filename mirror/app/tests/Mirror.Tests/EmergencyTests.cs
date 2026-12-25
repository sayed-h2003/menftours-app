// وضع الطوارئ (0.3.6 · Emergency.cs): مخزن الأسرار، البوابة الحارسة (ok/no_internet/cloud_down×مقفول ⇒ أبداً · cloud_down×مفتوح ⇒ مباشر ومسجّل)، السجل ورفعه — بخوادم وهمية جوه العملية
using System.Net;
using System.Text;
using System.Text.Json;
using Mirror;
using Xunit;

/// <summary>تشفير وهمي (XOR) — يكفي علشان نتأكد إن الملف ما فيهش السر واضح وإن الفك بيرجّعه.</summary>
sealed class XorProtector : ISecretProtector
{
    public byte[] Protect(byte[] d, byte[] e) => d.Select((b, i) => (byte)(b ^ e[i % e.Length] ^ 0x5a)).ToArray();
    public byte[] Unprotect(byte[] d, byte[] e) => Protect(d, e);
}
/// <summary>خدمة خارجية وهمية جوه العملية: بتسجّل كل طلب (المسار من غير المفتاح) وبترد بحسب المسار.</summary>
sealed class FakeHttp : HttpMessageHandler
{
    public readonly List<string> Urls = new(); public readonly List<string> Bodies = new(); public Func<HttpRequestMessage, string, (int st, string body)> On = (_, _) => (404, "{}");
    protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage r, CancellationToken ct)
    {
        var body = r.Content == null ? "" : await r.Content.ReadAsStringAsync(ct); lock (Urls) { Urls.Add(r.Method + " " + r.RequestUri!.GetLeftPart(UriPartial.Path)); Bodies.Add(body); }
        var (st, b) = On(r, body); return new HttpResponseMessage((HttpStatusCode)st) { Content = new StringContent(b, Encoding.UTF8, "application/json") };
    }
}

public class EmergencyPureTests
{
    static string Tmp() => Path.Combine(Path.GetTempPath(), "em" + Guid.NewGuid().ToString("N"));
    [Fact]
    public void SecretsAreWriteOnlyAndNeverPlainOnDisk()
    {
        var dir = Tmp(); var p = Path.Combine(dir, "emergency.dat"); var x = new XorProtector();
        var s = EmergencySecrets.LoadOrCreate(p, x); Assert.False(s.Enabled); Assert.False(s.TgReady); Assert.Empty(s.GeminiKeys);
        Assert.True(s.Apply(JsonDocument.Parse("{\"enabled\":true,\"tgToken\":\"123456789:AAtokentokentokentoken\",\"tgChat\":\"-1001234567890\",\"geminiKey\":\"AIzaSyFAKEKEY1234\",\"euUser\":\"a@b.c\",\"euPass\":\"pw-secret\"}").RootElement)); s.Save(p, x);
        var raw = File.ReadAllText(p, Encoding.Latin1); foreach (var sec in new[] { "AAtokentoken", "AIzaSyFAKEKEY", "pw-secret", "a@b.c" }) Assert.DoesNotContain(sec, raw);
        var s2 = EmergencySecrets.LoadOrCreate(p, x); Assert.True(s2.Enabled); Assert.True(s2.TgReady); Assert.True(s2.EuReady); Assert.Equal("AIzaSyFAKEKEY1234", s2.GeminiKey);
        var m = JsonSerializer.Serialize(s2.Masked()); Assert.DoesNotContain("AAtoken", m); Assert.DoesNotContain("pw-secret", m); using var md = JsonDocument.Parse(m); Assert.Equal("••••1234", md.RootElement.GetProperty("geminiKey").GetString()); Assert.Equal("محفوظة", md.RootElement.GetProperty("euPass").GetString()); Assert.True(md.RootElement.GetProperty("tgReady").GetBoolean());
        // فاضي أو «••••» ما بيمسحش · clear بيمسح · التفعيل لوحده
        Assert.False(s2.Apply(JsonDocument.Parse("{\"tgToken\":\"\",\"geminiKey\":\"••••1234\"}").RootElement)); Assert.Equal("AIzaSyFAKEKEY1234", s2.GeminiKey);
        Assert.True(s2.Apply(JsonDocument.Parse("{\"clear\":[\"tg\"],\"enabled\":false}").RootElement)); Assert.False(s2.TgReady); Assert.Equal("", s2.TgToken); Assert.False(s2.Enabled); Assert.True(s2.EuReady);
        Assert.False(new EmergencySecrets().Apply(JsonDocument.Parse("[]").RootElement));
        // ملف مكسور ⇒ أسرار فاضية ومقفول (مش استثناء)
        File.WriteAllText(p, "garbage"); var s3 = EmergencySecrets.LoadOrCreate(p, x, _ => { }); Assert.False(s3.Enabled); Assert.Equal("", s3.GeminiKey);
        Directory.Delete(dir, true);
    }
    [Fact]
    public void GateIsCloudDownAndEnabledOnly()
    {
        foreach (var n in new[] { NetState.Ok, NetState.NoInternet, NetState.Unset }) { Assert.False(Emergency.Gate(n, true)); Assert.False(Emergency.Gate(n, false)); }
        Assert.False(Emergency.Gate(NetState.CloudDown, false)); Assert.True(Emergency.Gate(NetState.CloudDown, true));
        Assert.Contains("يلزم الاتصال بالإنترنت", Emergency.NetMsg(NetState.NoInternet, true)); Assert.Contains("السحابة لا تستجيب", Emergency.NetMsg(NetState.CloudDown, false)); Assert.Contains("تفعيل وضع الطوارئ", Emergency.NetMsg(NetState.CloudDown, false)); Assert.Contains("ليست ضمن وضع الطوارئ", Emergency.NetMsg(NetState.CloudDown, true));
    }
    [Fact]
    public void JournalKeepsNoSecretsAndTracksUpload()
    {
        var dir = Tmp(); var j = new EmergencyJournal(Path.Combine(dir, "log.jsonl"));
        var e1 = j.Add("u1", "tg", "send", false, "HTTP 401 https://api.telegram.org/bot123456789:AAxxxxxxxxxxxxxxxxxxxxxx/sendMessage key=AIzaSyAAAAAAAAAAAAAAAAAAAAAA mail a@b.com", 120); j.Add("u1", "gemini", "passport", true, "", 900);
        Assert.DoesNotContain("AAxxxx", e1.Err); Assert.DoesNotContain("AIza", e1.Err); Assert.DoesNotContain("a@b.com", e1.Err); Assert.DoesNotContain("AAxxxx", File.ReadAllText(j.FilePath));
        Assert.Equal(2, j.Pending().Count); Assert.Equal("gemini", j.Last(1)[0].Service);
        File.AppendAllText(j.FilePath, "{broken\n"); var j2 = new EmergencyJournal(j.FilePath); Assert.Equal(2, j2.Count);   // سطر مكسور بيتعدّى
        j2.MarkUp(new[] { e1.Id }); Assert.Single(j2.Pending()); Assert.Single(new EmergencyJournal(j.FilePath).Pending());
        Directory.Delete(dir, true);
    }
    [Fact]
    public void PassportParsingMatchesServerShape()
    {
        var r = JsonSerializer.Serialize(Emergency.ParsePersons("```json\n{\"persons\":[{\"docType\":\"passport\",\"name\":\"أحمد محمد\",\"latinName\":\"AHMED MOHAMED\",\"passport\":\"A1234567\",\"gender\":\"m\",\"birthDate\":\"01/01/1990\",\"militaryStatus\":\"في سن التجنيد\",\"visaType\":\"\"},{\"docType\":\"visa\",\"name\":\"سارة\",\"gender\":\"F\",\"birthDate\":\"05/05/2020\",\"visaType\":\"Personal Visit\"}]}\n```"));
        using var d = JsonDocument.Parse(r); var o = d.RootElement;
        Assert.True(o.GetProperty("success").GetBoolean()); Assert.Equal("أحمد محمد", o.GetProperty("name").GetString()); Assert.Equal("ذكر", o.GetProperty("type").GetString()); Assert.Equal("مطلوب تصريح سفر", o.GetProperty("militaryNote").GetString()); Assert.Equal("A1234567", o.GetProperty("passport").GetString());
        var p2 = o.GetProperty("persons")[1]; Assert.Equal("طفل", p2.GetProperty("type").GetString()); Assert.Equal("زيارة شخصية", p2.GetProperty("visaType").GetString()); Assert.True(o.GetProperty("emergency").GetBoolean());
        Assert.False(JsonDocument.Parse(JsonSerializer.Serialize(Emergency.ParsePersons("{\"persons\":[]}"))).RootElement.GetProperty("success").GetBoolean());
        Assert.False(JsonDocument.Parse(JsonSerializer.Serialize(Emergency.ParsePersons("not json"))).RootElement.GetProperty("success").GetBoolean());
    }
    [Fact]
    public void EuAccessKeyIsDoubleBase64OfAesCbc()
    {
        var k = Emergency.EuAccessKey("2026-12-25 10:00:00", "sk-const", "iv-const");
        var inner = Convert.FromBase64String(Encoding.ASCII.GetString(Convert.FromBase64String(k)));
        using var aes = System.Security.Cryptography.Aes.Create(); aes.Mode = System.Security.Cryptography.CipherMode.CBC; aes.Key = Encoding.UTF8.GetBytes(Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(Encoding.UTF8.GetBytes("sk-const"))).ToLowerInvariant()[..32]); aes.IV = Encoding.UTF8.GetBytes(Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(Encoding.UTF8.GetBytes("iv-const"))).ToLowerInvariant()[..16]);
        Assert.Equal("2026-12-25 10:00:00", Encoding.UTF8.GetString(aes.CreateDecryptor().TransformFinalBlock(inner, 0, inner.Length)));
    }
}

/// <summary>البوابة + Emergency بخدمات وهمية: الحالة هي اللي بتحكم، مش المفتاح ولا الرمز.</summary>
public sealed class EmergencyGatewayTests : IAsyncLifetime
{
    readonly string _dir = Path.Combine(Path.GetTempPath(), "emg" + Guid.NewGuid().ToString("N")); readonly HttpClient _http = new(new HttpClientHandler { AllowAutoRedirect = false, UseProxy = false });
    LocalSecrets _sec = null!; MirrorConfig _cfg = null!; Gateway _gw = null!; Emergency _em = null!; EmergencySecrets _es = null!; readonly GatewayState _state = new(); readonly FakeHttp _ext = new(); int _saves; string Me => "http://127.0.0.1:" + _cfg.Port;
    public async Task InitializeAsync()
    {
        Directory.CreateDirectory(_dir); var html = Path.Combine(_dir, "p.html"); await File.WriteAllTextAsync(html, "<title>x</title>");
        _sec = LocalSecrets.LoadOrCreate(Path.Combine(_dir, "s.dat"), new PlainFileProtector()); _sec.MirrorUser = "mir"; _sec.MirrorHash = new string('a', 64);
        _cfg = MirrorConfig.Load(Path.Combine(_dir, "mirror.json")); _cfg.Port = Free(); _cfg.PostgrestPort = 1; _cfg.AppHtmlPath = html; _cfg.CloudUrl = "https://cloud.invalid"; _cfg.CloudAnon = "anon";
        _es = new EmergencySecrets(); _em = new Emergency(_cfg, _es, () => _saves++, _ => { }, Path.Combine(_dir, "log.jsonl"), _ext) { TgBase = "https://tg.test", GeminiBase = "https://gem.test", EuBase = "https://eu.test" };
        _ext.On = (r, body) =>
        {
            var u = r.RequestUri!.ToString();
            if (u.Contains("tg.test") && u.EndsWith("/getMe")) return (200, "{\"ok\":true,\"result\":{\"username\":\"smbot\"}}");
            if (u.Contains("tg.test") && u.EndsWith("/sendMessage")) return body.Contains("\"chat_id\":\"-100777\"") ? (200, "{\"ok\":true}") : (400, "{\"ok\":false,\"description\":\"chat not found\"}");
            if (u.Contains("gem.test")) return body.Contains("inline_data") ? (200, "{\"modelVersion\":\"gemini-2.5-flash\",\"candidates\":[{\"content\":{\"parts\":[{\"text\":\"{\\\"persons\\\":[{\\\"name\\\":\\\"محمد علي\\\",\\\"passport\\\":\\\"B7\\\",\\\"gender\\\":\\\"M\\\"}]}\"}]}}]}") : (200, "{\"candidates\":[{\"content\":{\"parts\":[{\"text\":\"القيد المزدوج: كل مدين يقابله دائن.\"}]}}]}");
            return (404, "{}");
        };
        _gw = new Gateway(_cfg, _sec, () => _state, _ => { }, null, em: _em); await _gw.StartAsync();
    }
    static int Free() { var l = new System.Net.Sockets.TcpListener(IPAddress.Loopback, 0); l.Start(); var p = ((IPEndPoint)l.LocalEndpoint).Port; l.Stop(); return p; }
    public async Task DisposeAsync() { await _gw.DisposeAsync(); _http.Dispose(); Directory.Delete(_dir, true); }
    string Tok(params string[] perms) => LocalJwt.Sign(_sec.JwtSecret, "authenticated", TimeSpan.FromMinutes(10), new Dictionary<string, object> { ["app_user"] = perms.Contains("admin") ? "boss" : "staff", ["perms"] = perms });
    async Task<(int st, JsonElement j)> Post(string path, string tok, object body) { var m = new HttpRequestMessage(HttpMethod.Post, Me + path) { Content = new StringContent(JsonSerializer.Serialize(body), Encoding.UTF8, "application/json") }; m.Headers.TryAddWithoutValidation("Authorization", "Bearer " + tok); var r = await _http.SendAsync(m); return ((int)r.StatusCode, JsonDocument.Parse(await r.Content.ReadAsStringAsync()).RootElement); }
    async Task<(int st, JsonElement j)> Get(string path, string? tok = null) { var m = new HttpRequestMessage(HttpMethod.Get, Me + path); if (tok != null) m.Headers.TryAddWithoutValidation("Authorization", "Bearer " + tok); var r = await _http.SendAsync(m); return ((int)r.StatusCode, JsonDocument.Parse(await r.Content.ReadAsStringAsync()).RootElement); }
    void Net(NetState n) { _state.Net = n; _state.Online = n == NetState.Ok; }
    int Ext(string host) { lock (_ext.Urls) return _ext.Urls.Count(u => u.Contains(host)); }
    void Arm() { _es.Enabled = true; _es.TgToken = "123456789:AAfaketoken"; _es.TgChat = "-100777"; _es.GeminiKey = "AIzaFAKE1"; }

    [Fact]
    public async Task OnlyCloudDownPlusEnabledGoesDirect()
    {
        var pass = new { fn = "extractPassportData", args = new[] { "aGVsbG8=", "image/jpeg" } }; var tok = Tok("pass");
        // ok ⇒ مش هنا (السحابة بتخدم) — في الاختبار CloudUrl وهمي فالبوابة بترد 503 من غير ما تنادي أي خدمة
        Arm(); Net(NetState.Ok); _cfg.CloudUrl = ""; var (st, j) = await Post("/functions/v1/gas", tok, pass); Assert.Equal(503, st); Assert.False(j.GetProperty("emergency").GetBoolean()); _cfg.CloudUrl = "https://cloud.invalid";
        // مفيش إنترنت ⇒ أبداً، حتى والوضع مفتوح
        Net(NetState.NoInternet); (st, j) = await Post("/functions/v1/gas", tok, pass); Assert.Equal(503, st); Assert.Contains("يلزم الاتصال بالإنترنت", j.GetProperty("msg").GetString()); Assert.False(j.GetProperty("emergency").GetBoolean());
        // السحابة واقعة والوضع مقفول ⇒ أبداً + الرسالة بتقول إن المدير يقدر يفتحه
        _es.Enabled = false; Net(NetState.CloudDown); (st, j) = await Post("/functions/v1/gas", tok, pass); Assert.Equal(503, st); Assert.Contains("السحابة لا تستجيب", j.GetProperty("msg").GetString()); Assert.Contains("تفعيل وضع الطوارئ", j.GetProperty("msg").GetString()); Assert.False(j.GetProperty("emergency").GetBoolean());
        Assert.Equal(0, Ext("gem.test")); Assert.Equal(0, Ext("tg.test")); Assert.Empty(_em.Journal.Pending());
        // السحابة واقعة والوضع مفتوح ⇒ مباشر + مسجّل
        _es.Enabled = true; (st, j) = await Post("/functions/v1/gas", tok, pass); Assert.Equal(200, st); Assert.True(j.GetProperty("ok").GetBoolean()); var d = j.GetProperty("d"); Assert.True(d.GetProperty("success").GetBoolean()); Assert.Equal("محمد علي", d.GetProperty("name").GetString()); Assert.Equal("ذكر", d.GetProperty("type").GetString()); Assert.True(j.GetProperty("emergency").GetBoolean());
        Assert.Equal(1, Ext("gem.test")); var e = Assert.Single(_em.Journal.Pending()); Assert.Equal("gemini", e.Service); Assert.Equal("passport", e.Action); Assert.True(e.Ok); Assert.Equal("staff", e.Usr); Assert.DoesNotContain("AIza", File.ReadAllText(_em.Journal.FilePath));
        lock (_ext.Urls) Assert.All(_ext.Bodies, b => Assert.DoesNotContain("AIzaFAKE1", b));   // المفتاح في الرابط مش في الجسم، والسجل ما بيحفظش الروابط
        // صلاحية ناقصة ⇒ رفض من غير نداء · دالة مش من الطوارئ ⇒ 503 بعلامة emergency=true (الوضع شغال بس الخدمة دي برّه)
        (st, j) = await Post("/functions/v1/gas", Tok("bookings.view"), pass); Assert.Equal(200, st); Assert.False(j.GetProperty("ok").GetBoolean()); Assert.Equal(1, Ext("gem.test"));
        (st, j) = await Post("/functions/v1/gas", tok, new { fn = "htmlToPdfText", args = new[] { "<b>x</b>" } }); Assert.Equal(503, st); Assert.True(j.GetProperty("emergency").GetBoolean()); Assert.Contains("ليست ضمن وضع الطوارئ", j.GetProperty("msg").GetString());
        // من غير رمز مستخدم ⇒ 503 عادي (مفيش خدمة من غير دخول)
        (st, _) = await Post("/functions/v1/gas", Gateway.AnonKey(_sec), pass); Assert.Equal(503, st); Assert.Equal(1, Ext("gem.test"));
        // الحالة في /_mirror/status من غير أسرار
        var (_, s) = await Get("/_mirror/status"); var em = s.GetProperty("emergency"); Assert.True(em.GetProperty("on").GetBoolean()); Assert.True(em.GetProperty("active").GetBoolean()); Assert.Equal(1, em.GetProperty("pending").GetInt32()); Assert.DoesNotContain("AAfake", s.GetRawText()); Assert.DoesNotContain("-100777", s.GetRawText());
        Net(NetState.Ok); var (_, s2) = await Get("/_mirror/status"); Assert.False(s2.GetProperty("emergency").GetProperty("active").GetBoolean());
    }
    [Fact]
    public async Task TelegramEuAndChatRoutes()
    {
        Arm(); Net(NetState.CloudDown); var adm = Tok("admin"); var usr = Tok("ai.use");
        var (st, j) = await Post("/functions/v1/tg", adm, new { emergency = "send", text = "تنبيه" }); Assert.Equal(200, st); Assert.True(j.GetProperty("ok").GetBoolean()); Assert.Equal(1, Ext("tg.test")); using (var tb = JsonDocument.Parse(_ext.Bodies.Last())) { Assert.Equal("-100777", tb.RootElement.GetProperty("chat_id").GetString()); Assert.Equal("تنبيه", tb.RootElement.GetProperty("text").GetString()); }
        (st, j) = await Post("/functions/v1/tg", usr, new { emergency = "send", text = "x" }); Assert.Equal(403, st); Assert.Equal(1, Ext("tg.test"));
        (st, j) = await Post("/functions/v1/tg", adm, new { tgFix = 1 }); Assert.Equal(503, st);   // إصلاح الويب هوك = سحابة
        (st, j) = await Post("/functions/v1/gas", adm, new { fn = "testTgNoticeBot", args = Array.Empty<string>() }); Assert.Equal(200, st); var ch = j.GetProperty("d").GetProperty("checks"); Assert.True(ch[0].GetProperty("ok").GetBoolean()); Assert.Contains("@smbot", ch[0].GetProperty("detail").GetString()); Assert.True(ch[1].GetProperty("ok").GetBoolean()); Assert.False(ch[2].GetProperty("ok").GetBoolean());
        // المحاسب الذكي: سؤال ⇒ رد من Gemini (من غير أدوات) · المحادثة في الذاكرة بس · ملاحظة الطوارئ أول عنصر
        (st, j) = await Post("/functions/v1/gas", usr, new { fn = "aiChatSend", args = new[] { "", "ما هو القيد المزدوج؟" } }); Assert.Equal(200, st); var d = j.GetProperty("d"); Assert.True(d.GetProperty("success").GetBoolean()); Assert.Equal("done", d.GetProperty("status").GetString()); var id = d.GetProperty("id").GetString()!; Assert.StartsWith("EM-", id);
        var items = d.GetProperty("items"); Assert.Equal("note", items[0].GetProperty("t").GetString()); Assert.Equal("u", items[1].GetProperty("t").GetString()); Assert.Equal("a", items[2].GetProperty("t").GetString()); Assert.Contains("القيد المزدوج", items[2].GetProperty("text").GetString());
        (st, j) = await Post("/functions/v1/gas", usr, new { fn = "aiChatList", args = Array.Empty<string>() }); Assert.Equal(id, j.GetProperty("d").GetProperty("chats")[0].GetProperty("id").GetString());
        (st, j) = await Post("/functions/v1/gas", adm, new { fn = "aiChatOpen", args = new[] { id } }); Assert.False(j.GetProperty("d").GetProperty("success").GetBoolean());   // مستخدم تاني ما يشوفش محادثة غيره
        (st, j) = await Post("/functions/v1/gas", Tok("bookings.view"), new { fn = "aiChatSend", args = new[] { "", "س" } }); Assert.False(j.GetProperty("ok").GetBoolean());
        // بوابة العمرة: المزامنة ✘ بوضوح · التجربة من غير حساب ⇒ رسالة
        (st, j) = await Post("/functions/v1/eu", adm, new { action = "sync", id = 1 }); Assert.Equal(200, st); Assert.False(j.GetProperty("ok").GetBoolean()); Assert.Contains("غير متاحة في وضع الطوارئ", j.GetProperty("error").GetString());
        (st, j) = await Post("/functions/v1/eu", adm, new { action = "test", id = 1 }); Assert.False(j.GetProperty("ok").GetBoolean()); Assert.Contains("غير مضبوط", j.GetProperty("err").GetString()); Assert.Equal(0, Ext("eu.test"));
        (st, _) = await Post("/functions/v1/eu", usr, new { action = "test", id = 1 }); Assert.Equal(403, st);
        var log = _em.Journal.Last(20); Assert.Contains(log, e => e.Service == "tg" && e.Action == "send" && e.Ok); Assert.Contains(log, e => e.Service == "gemini" && e.Action == "chat" && e.Ok); Assert.Contains(log, e => e.Service == "eu" && !e.Ok);
        Assert.All(log, e => { Assert.DoesNotContain("AAfake", e.Err); Assert.DoesNotContain("القيد", e.Err); });
    }
    [Fact]
    public async Task AdminApiIsWriteOnlyAndUploadMarksRows()
    {
        Net(NetState.Ok); var adm = Tok("admin"); var usr = Tok("bookings.view");
        var (st, j) = await Get("/_mirror/emergency/info"); Assert.Equal(401, st);
        (st, j) = await Get("/_mirror/emergency/info", usr); Assert.Equal(200, st); Assert.False(j.GetProperty("admin").GetBoolean()); Assert.False(j.TryGetProperty("sec", out _)); Assert.False(j.TryGetProperty("log", out _));
        (st, _) = await Post("/_mirror/emergency/save", usr, new { enabled = true }); Assert.Equal(403, st); Assert.False(_es.Enabled);
        (st, j) = await Post("/_mirror/emergency/save", adm, new { enabled = true, tgToken = "123456789:AAsaved", tgChat = "-100777", geminiKey = "AIzaSaved" }); Assert.Equal(200, st); Assert.True(_es.Enabled); Assert.Equal(1, _saves);
        var raw = j.GetRawText(); Assert.DoesNotContain("AAsaved", raw); Assert.DoesNotContain("AIzaSaved", raw); Assert.Equal("••••aved", j.GetProperty("sec").GetProperty("tgToken").GetString());
        (st, j) = await Get("/_mirror/emergency/info", adm); Assert.True(j.GetProperty("admin").GetBoolean()); Assert.True(j.GetProperty("on").GetBoolean()); Assert.False(j.GetProperty("active").GetBoolean()); Assert.DoesNotContain("AAsaved", j.GetRawText());
        // اختبار صريح من المدير (بيتسجّل) — والرفع للسحابة بهوية مستخدم المزامنة لما ترجع
        (st, j) = await Post("/_mirror/emergency/test", adm, new { what = "tg" }); Assert.Equal(200, st); Assert.True(j.GetProperty("ok").GetBoolean()); Assert.True(_em.Journal.Pending().Count >= 2);
        var cloud = new FakeHttp(); int pushed = 0;
        cloud.On = (r, body) =>
        {
            var u = r.RequestUri!.AbsolutePath;
            if (u.EndsWith("/rpc/mirror_login")) return (200, "{\"success\":true,\"token\":\"" + LocalJwt.Sign("cs", "mirror", TimeSpan.FromHours(8)) + "\"}");
            if (u.EndsWith("/rpc/emergency_log_push")) { Assert.Equal("Bearer " + _sec.CloudToken, r.Headers.Authorization!.ToString()); using var d = JsonDocument.Parse(body); var rows = d.RootElement.GetProperty("p").GetProperty("rows"); pushed += rows.GetArrayLength(); Assert.All(rows.EnumerateArray(), x => { Assert.DoesNotContain("AAsaved", x.GetRawText()); Assert.True(x.TryGetProperty("service", out _)); }); return (200, "{\"ok\":true,\"n\":" + rows.GetArrayLength() + "}"); }
            return (404, "{}");
        };
        var n = await _em.UploadAsync(() => new CloudApi("https://cloud.test/rest/v1", "anon", cloud), _sec); Assert.True(n >= 2); Assert.Equal(n, pushed); Assert.Empty(_em.Journal.Pending()); Assert.Equal("", _em.UpNote);
        Assert.Equal(0, await _em.UploadAsync(() => new CloudApi("https://cloud.test/rest/v1", "anon", cloud), _sec));   // مفيش جديد ⇒ ولا نداء
        // السحابة لسه ما عندهاش 852 ⇒ ملاحظة من غير استثناء، والسطور تفضل مستنية
        _em.Journal.Add("boss", "tg", "send", true, "", 5); var c404 = new FakeHttp { On = (r, _) => r.RequestUri!.AbsolutePath.EndsWith("/rpc/mirror_login") ? (200, "{\"success\":true,\"token\":\"" + LocalJwt.Sign("cs", "mirror", TimeSpan.FromHours(8)) + "\"}") : (404, "{\"code\":\"PGRST202\",\"message\":\"no function\"}") };
        _sec.CloudToken = ""; Assert.Equal(0, await _em.UploadAsync(() => new CloudApi("https://cloud.test/rest/v1", "anon", c404), _sec)); Assert.Contains("852", _em.UpNote); Assert.Single(_em.Journal.Pending());
    }
}
