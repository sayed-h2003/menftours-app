// (0.4.0) «تحديث النسخة»: بيانات النسخة · التنزيل والبصمة · التبديل من غير لمس بيانات الجهاز · الرجوع لو أي عنصر ما اتبدّلش
using System.IO.Compression;
using System.Net;
using System.Security.Cryptography;
using Mirror;
using Xunit;

public sealed class AppUpdateTests : IDisposable
{
    sealed class Fake : HttpMessageHandler { public readonly Dictionary<string, byte[]> F = new(); public readonly List<string> Asked = new(); protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage r, CancellationToken c) { var u = r.RequestUri!.ToString(); Asked.Add(u); return Task.FromResult(F.TryGetValue(Path.GetFileName(u), out var b) ? new HttpResponseMessage(HttpStatusCode.OK) { Content = new ByteArrayContent(b) } : new HttpResponseMessage(HttpStatusCode.NotFound)); } }
    readonly string _d = Directory.CreateTempSubdirectory("upd").FullName; readonly Fake _f = new(); readonly List<string> _log = new();
    public void Dispose() { try { Directory.Delete(_d, true); } catch { } }
    string P(params string[] x) => Path.Combine(new[] { _d }.Concat(x).ToArray());
    void W(string rel, string t) { var p = P(rel.Split('/')); Directory.CreateDirectory(Path.GetDirectoryName(p)!); File.WriteAllText(p, t); }
    static string Html(string v) => "<title>x</title><script>var APP_VERSION = \"" + v + "\";</script>" + new string(' ', 2000);
    AppRelease Pack(string ver = "9.0.0", string htmlVer = "4.900", bool full = true, string? sha = null, string extra = "")
    {
        using var ms = new MemoryStream();
        using (var z = new ZipArchive(ms, ZipArchiveMode.Create, true)) { void A(string n, string t) { using var w = new StreamWriter(z.CreateEntry(n).Open()); w.Write(t); } A("SmartManagerMirror.exe", "new-exe"); A("db/a.sql", "new"); A("app/index_web.html", Html(htmlVer)); if (full) A("pgsql/bin/postgres.exe", "new-pg"); A("tools/x.mjs", "new"); A("mirror.json", "evil"); A("data/pg/x", "evil"); if (extra != "") A(extra, "zz"); }
        var b = ms.ToArray(); var h = sha ?? Convert.ToHexString(SHA256.HashData(b)).ToLowerInvariant(); _f.F["SmartManagerMirror-" + ver + ".zip"] = b;
        _f.F["manifest.json"] = System.Text.Encoding.UTF8.GetBytes($"{{\"ver\":\"{ver}\",\"file\":\"SmartManagerMirror-{ver}.zip\",\"size\":{b.Length},\"sha256\":\"{h}\",\"pg\":17}}"); return AppUpdater.Parse(System.Text.Encoding.UTF8.GetString(_f.F["manifest.json"]))!;
    }
    void Install() { W("SmartManagerMirror.exe", "old-exe"); W("db/a.sql", "old"); W("app/index_web.html", Html("4.985")); W("pgsql/bin/postgres.exe", "old-pg"); W("mirror.json", "cfg"); W("secrets.dat", "sec"); W("data/pg/PG_VERSION", "17"); W("backups/smp.dump", "bk"); W("sql/1.sql", "s"); W("runtime/node", "n"); W("mirror.log", "l"); W("settings.ico", "i"); }
    AppUpdater U(string? url = null) => new(_d, _log.Add, _f, url);

    [Fact]
    public void ManifestIsStrict()
    {
        var ok = "{\"ver\":\"0.5.0\",\"file\":\"SmartManagerMirror-0.5.0.zip\",\"size\":5000,\"sha256\":\"" + new string('a', 64) + "\",\"pg\":17}"; Assert.NotNull(AppUpdater.Parse(ok));
        foreach (var bad in new[] { "", "{}", ok.Replace("SmartManagerMirror-0.5.0.zip", "../x.zip"), ok.Replace("SmartManagerMirror-0.5.0.zip", "http://e/x.zip"), ok.Replace("aaaa", "zzzz"), ok.Replace("5000", "5"), ok.Replace("\"0.5.0\"", "\"x\"") }) Assert.Null(AppUpdater.Parse(bad));
        Assert.True(AppUpdater.Newer(AppUpdater.Parse(ok)!, "0.4.0")); Assert.False(AppUpdater.Newer(AppUpdater.Parse(ok)!, "0.5.0")); Assert.False(AppUpdater.Newer(AppUpdater.Parse(ok)!, "0.10.0"));
        Assert.Equal(77, AppUpdater.WaitPid(new[] { "--app", "--after-update", "77" })); Assert.Equal(0, AppUpdater.WaitPid(new[] { "--app" }));
    }
    [Fact]
    public async Task OnlyLoopbackOverridesTheAddress()
    {
        await U("http://evil.example/").LatestAsync(); Assert.StartsWith("https://github.com/sayed-h2003/menftours-app/releases/download/win-latest/", _f.Asked.Last()); await U("http://127.0.0.1:9/z").LatestAsync(); Assert.Equal("http://127.0.0.1:9/z/manifest.json", _f.Asked.Last());
        Assert.Contains("لا توجد نسخة", (await U().LatestAsync()).err);
    }
    [Fact]
    public async Task UpdateReplacesProgramAndKeepsDeviceData()
    {
        Install(); Pack(); var u = U(); var (rel, err) = await u.LatestAsync(); Assert.Equal("", err); var pcs = new List<int>(); Assert.Null(await u.DownloadAsync(rel!, P("data", "pg"), pcs.Add)); Assert.Equal(100, pcs.Last()); Assert.Equal("old-exe", File.ReadAllText(P("SmartManagerMirror.exe")));
        Assert.Null(u.Swap(2, 1));
        Assert.Equal("new-exe", File.ReadAllText(P("SmartManagerMirror.exe"))); Assert.Equal("new-pg", File.ReadAllText(P("pgsql", "bin", "postgres.exe"))); Assert.Equal("new", File.ReadAllText(P("tools", "x.mjs"))); Assert.Contains("4.985", File.ReadAllText(P("app", "index_web.html")));   // الصفحة المحلية الأحدث فضلت
        foreach (var (f, t) in new[] { ("mirror.json", "cfg"), ("secrets.dat", "sec"), ("data/pg/PG_VERSION", "17"), ("backups/smp.dump", "bk"), ("sql/1.sql", "s"), ("runtime/node", "n"), ("mirror.log", "l"), ("settings.ico", "i") }) Assert.Equal(t, File.ReadAllText(P(f.Split('/')))); Assert.False(File.Exists(P("data", "pg", "x")));
        Assert.Equal("old-exe", File.ReadAllText(P("update", "old", "SmartManagerMirror.exe"))); Assert.False(File.Exists(P("update", "pkg.zip")));
        Pack("9.1.0", "4.999"); (rel, _) = await u.LatestAsync(); Assert.Null(await u.DownloadAsync(rel!, P("data", "pg"))); Assert.Null(u.Swap(2, 1)); Assert.Contains("4.999", File.ReadAllText(P("app", "index_web.html"))); Assert.Equal("new-exe", File.ReadAllText(P("update", "old", "SmartManagerMirror.exe")));   // تحديث تاني فوقه
    }
    [Fact]
    public async Task BadPackagesChangeNothing()
    {
        Install(); var u = U(); var r = Pack(sha: new string('b', 64)); Assert.Contains("غير مطابق", await u.DownloadAsync(r, P("data", "pg"))); r = Pack(full: false); Assert.Contains("غير كاملة", await u.DownloadAsync(r, P("data", "pg"))); Assert.Contains("غير مطابق", await u.DownloadAsync(r with { Size = r.Size - 1 }, P("data", "pg")));
        r = Pack(extra: "../../evil.txt"); Assert.NotNull(await u.DownloadAsync(r, P("data", "pg"))); Assert.False(File.Exists(Path.Combine(Path.GetDirectoryName(_d)!, "evil.txt")));
        r = Pack(); Assert.Contains("إصدار قاعدة البيانات", await u.DownloadAsync(r with { Pg = 18 }, P("data", "pg"))); Assert.Equal("old-exe", File.ReadAllText(P("SmartManagerMirror.exe")));
    }
    [Fact]
    public async Task FailedSwapRollsBack()
    {
        Install(); var u = U(); Assert.Null(await u.DownloadAsync(Pack(), P("data", "pg")));
        foreach (var at in new[] { 3, 6 })   // 3 = قبل عنصر · 6 = بعد ما القديم اتشال وقبل ما الجديد يتحط
        {
            int k = 0; u.BeforeMove = _ => { if (++k == at) throw new IOException("locked"); }; var err = u.Swap(1, 1);
        Assert.Contains("عادت النسخة الحالية", err); Assert.Equal("old-exe", File.ReadAllText(P("SmartManagerMirror.exe"))); Assert.Equal("old-pg", File.ReadAllText(P("pgsql", "bin", "postgres.exe"))); Assert.Equal("old", File.ReadAllText(P("db", "a.sql")));
        }
        u.BeforeMove = null; Assert.Null(u.Swap(1, 1)); Assert.Equal("new-exe", File.ReadAllText(P("SmartManagerMirror.exe")));   // المحاولة التانية بتكمّل من نفس التنزيل
    }
    /// <summary>(0.5.0) اتأجّل بعد التنزيل ⇒ المحاولة الجاية من غير تنزيل · والنسخة الجديدة ما قامتش ⇒ Undo بيرجّع كل حاجة.</summary>
    [Fact]
    public async Task ReadyPackageIsReusedAndUndoRestoresAfterAGoodSwap()
    {
        Install(); var rel = Pack(); var u = U(); Assert.False(u.Ready(rel)); Assert.Null(await u.DownloadAsync(rel, P("data", "pg"))); Assert.True(u.Ready(rel)); int Zips() => _f.Asked.Count(x => x.EndsWith(".zip")); var n = Zips();
        Assert.Null(await U().DownloadAsync(rel, P("data", "pg"))); Assert.Equal(n, Zips()); Assert.False(u.Ready(rel with { Sha = new string('b', 64) }));
        Assert.Null(u.Swap(1, 1)); Assert.False(u.Ready(rel)); Assert.Equal("new-exe", File.ReadAllText(P("SmartManagerMirror.exe")));
        Assert.Equal(0, u.Undo(1, 1)); Assert.Equal("old-exe", File.ReadAllText(P("SmartManagerMirror.exe"))); Assert.Equal("old-pg", File.ReadAllText(P("pgsql", "bin", "postgres.exe"))); Assert.Equal("old", File.ReadAllText(P("db", "a.sql"))); Assert.False(Directory.Exists(P("tools"))); Assert.Equal("cfg", File.ReadAllText(P("mirror.json")));
        Assert.Null(await u.DownloadAsync(rel, P("data", "pg"))); Assert.Equal(n + 1, Zips()); Assert.False(u.NetFail);
        _f.F.Remove(rel.File); u = U(); Directory.Delete(P("update"), true); Assert.Contains("404", await u.DownloadAsync(rel, P("data", "pg"))); Assert.True(u.NetFail);   // الشبكة ⇒ ما بيتحسبش على الرقم
    }
}
