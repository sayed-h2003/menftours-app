// منطق اتضاف مع بناء ويندوز (mirror944): الكتابة المحلية ممنوعة · اكتشاف السحابة من رابط البرنامج · أسماء الفولدرات العربي · إخراج psql على ويندوز
using System.Net;
using Mirror;
using Xunit;

public class ReadOnlyTests
{
    [Theory]
    [InlineData("POST", "rpc/rw_call")] [InlineData("POST", "rpc/acc_link_save")] [InlineData("PATCH", "clients")] [InlineData("DELETE", "clients")] [InlineData("POST", "clients")]
    public void WritesAreRefused(string m, string r) => Assert.True(Gateway.IsWrite(m, r));
    [Theory]
    [InlineData("GET", "clients")] [InlineData("POST", "rpc/app_login")] [InlineData("POST", "rpc/app_boot")] [InlineData("POST", "rpc/app_store_info")] [InlineData("POST", "rpc/app_save_ui_pref")] [InlineData("POST", "rpc/cs_fix_state_u")] [InlineData("POST", "rpc/masar_kpi_link")] [InlineData("POST", "rpc/masar_applyall_set")]
    public void ReadsPass(string m, string r) => Assert.False(Gateway.IsWrite(m, r));
}

public class CloudDiscoveryTests
{
    sealed class Fake : HttpMessageHandler
    {
        public string Page = "<script>var F='https://abcdefghij.supabase.co/functions/v1/app'</script>", Pub = "{\"url\":\"https://abcdefghij.supabase.co\",\"anon\":\"pub.key.x\"}";
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage r, CancellationToken ct) =>
            Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent(r.RequestUri!.Host == "example.test" ? Page : Pub) });
    }
    [Fact]
    public async Task FindsCloudFromDailyLink()
    {
        var f = await CloudDiscovery.FindAsync(" example.test/umrah/ ", new Fake());
        Assert.Equal("https://abcdefghij.supabase.co", f.CloudUrl); Assert.Equal("pub.key.x", f.Anon); Assert.StartsWith("https://example.test/umrah", f.PageUrl);
    }
    [Fact]
    public async Task WrongPageGivesArabicMessage()
    {
        var e = await Assert.ThrowsAsync<InvalidOperationException>(() => CloudDiscovery.FindAsync("https://example.test/", new Fake { Page = "<h1>hi</h1>" }));
        Assert.Contains("مش صفحة البرنامج", e.Message);
    }
    [Fact]
    public void OnlyHttpsOrLoopback() { Assert.True(CloudDiscovery.UrlOk("https://x.y")); Assert.True(CloudDiscovery.UrlOk("http://127.0.0.1:1/")); Assert.False(CloudDiscovery.UrlOk("http://x.y")); Assert.False(CloudDiscovery.UrlOk("file:///c:/x")); }
    [Fact]
    public void ServiceRoleKeyDetected() { Assert.True(CloudDiscovery.IsServiceRole(LocalJwt.Sign(new string('s', 40), "service_role", TimeSpan.FromDays(1)))); Assert.False(CloudDiscovery.IsServiceRole(LocalJwt.Sign(new string('s', 40), "anon", TimeSpan.FromDays(1)))); }
}

public class WinPathTests
{
    [Fact]
    public void AsciiPathUntouched() => Assert.Equal("/a/b c", WinPath.Map("/a/b c", "/a"));
    [SkippableFact]
    public void ArabicFolderGetsAsciiAlias()
    {
        Skip.IfNot(OperatingSystem.IsWindows(), "ويندوز بس");
        var dir = Path.Combine(Path.GetTempPath(), "برنامج المدير " + Guid.NewGuid().ToString("N")[..6]); Directory.CreateDirectory(Path.Combine(dir, "data")); File.WriteAllText(Path.Combine(dir, "data", "t.txt"), "ok");
        try { var m = WinPath.Map(Path.Combine(dir, "data", "t.txt"), dir); Assert.True(WinPath.IsAscii(m), m); Assert.Equal("ok", File.ReadAllText(m)); }
        finally { Directory.Delete(dir, true); }
    }
}

public class ProcTests
{
    [SkippableFact]
    public async Task CrlfOutputIsNormalized()
    {
        Skip.IfNot(OperatingSystem.IsWindows(), "ويندوز بس");
        var r = await Proc.RunAsync("cmd.exe", new[] { "/c", "echo a&echo b" }); Assert.Equal(new[] { "a", "b" }, r.Out.Trim().Split('\n'));
    }
    [Fact]
    public void FreePortSkipsTaken() { var p = Proc.FreePort(45110, 45110, 45111); Assert.True(p >= 45112); }
}
