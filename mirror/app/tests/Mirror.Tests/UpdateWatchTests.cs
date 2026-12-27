// (0.4.1) الفحص الدوري لنسخة ويندوز أحدث (UpdateWatch): التسجيل في الحالة وmirror.json · من غير نت سطر واحد · الاسترجاع عند الفتح · التحديث التلقائي عند الفتح بس لما مفتاحه شغال (سيرفر على 127.0.0.1 زي SMM_UPDATE_URL) · إشعار «اتحدّث إلى …» مرة واحدة
using System.Net;
using System.Text;
using Mirror;
using Xunit;

public sealed class UpdateWatchTests : IDisposable
{
    readonly string _d = Directory.CreateTempSubdirectory("uw").FullName; readonly List<string> _log = new(); readonly GatewayState _st = new(); readonly MirrorConfig _cfg;
    public UpdateWatchTests() { _cfg = MirrorConfig.Load(Path.Combine(_d, "mirror.json")); }
    public void Dispose() { try { Directory.Delete(_d, true); } catch { } }
    static AppRelease Rel(string v) => AppUpdater.Parse("{\"ver\":\"" + v + "\",\"file\":\"SmartManagerMirror-" + v + ".zip\",\"size\":5000,\"sha256\":\"" + new string('a', 64) + "\",\"pg\":17}")!;
    UpdateWatch W(Func<(AppRelease? rel, string err)> latest) => new(_cfg, _st, _ => Task.FromResult(latest()), _log.Add);

    [Fact]
    public async Task NewerIsRecordedOnceAndOlderClearsIt()
    {
        var found = new List<string>(); var w = W(() => (Rel("9.0.0"), "")); w.Found += found.Add;
        Assert.Equal("9.0.0", await w.CheckAsync()); Assert.Equal("9.0.0", _st.UpdateNewer); Assert.NotEqual("", _st.UpdateChecked); Assert.Equal("9.0.0", _cfg.UpdateNewer); Assert.Contains("9.0.0", await File.ReadAllTextAsync(_cfg.UpdatePath)); Assert.DoesNotContain("9.0.0", await File.ReadAllTextAsync(_cfg.Path));   // (0.4.1b) الحالة في الملف الجانبي، وmirror.json ما اتلمسش
        Assert.Equal("9.0.0", await w.CheckAsync()); Assert.Equal(2, found.Count); Assert.Single(_log, l => l.Contains("9.0.0"));   // الإشعار لكل فحص (اللوحة بتفلتره بـ UpdateNotified)، والسجل والملف مرة لكل رقم
        var same = W(() => (Rel(MirrorConfig.Version), "")); Assert.Null(await same.CheckAsync()); Assert.Equal("", _st.UpdateNewer); Assert.Equal("", _cfg.UpdateNewer); Assert.Contains(_log, l => l.Contains("هي الأحدث"));
        Assert.Null(UpdateWatch.Newer(null)); Assert.Null(UpdateWatch.Newer(Rel("0.1.0"))); Assert.Equal("0.4.2", UpdateWatch.Newer(Rel("0.4.2"), "0.4.1"));
    }
    [Fact]
    public async Task OfflineLogsOneShortLineAndChangesNothing()
    {
        _cfg.UpdateNewer = "9.0.0"; _cfg.SaveUpdate(); var w = W(() => (null, "تعذّر الوصول إلى صفحة النسخ — تأكد من الإنترنت."));
        Assert.Equal("9.0.0", _st.UpdateNewer);   // اللي اتلقى في تشغيل سابق بيظهر قبل أول فحص
        Assert.Null(await w.CheckAsync()); Assert.Null(await w.CheckAsync()); Assert.Null(await w.CheckAsync());
        Assert.Single(_log); Assert.Contains("تأكد من الإنترنت", _log[0]); Assert.Equal("9.0.0", _st.UpdateNewer); Assert.Equal("9.0.0", _cfg.UpdateNewer);
        var boom = W(() => throw new HttpRequestException("x")); Assert.Null(await boom.CheckAsync()); Assert.Equal(2, _log.Count);
        _cfg.UpdateNewer = "0.0.1"; var stale = W(() => (null, "")); Assert.Equal("", _cfg.UpdateNewer);   // رقم أقدم من الحالية (اتحدّثنا) ⇒ بيتمسح عند الفتح
    }
    [Fact]
    public async Task AutoApplyRunsOnlyWhenEnabledAndOnlyOnFirstCheck()
    {
        // سيرفر على 127.0.0.1 زي SMM_UPDATE_URL: manifest فيه نسخة أحدث
        using var l = new HttpListener(); var port = Free(); l.Prefixes.Add($"http://127.0.0.1:{port}/"); l.Start(); int hits = 0;
        _ = Task.Run(async () => { while (l.IsListening) { HttpListenerContext c; try { c = await l.GetContextAsync(); } catch { return; } Interlocked.Increment(ref hits); var b = Encoding.UTF8.GetBytes("{\"ver\":\"9.0.0\",\"file\":\"SmartManagerMirror-9.0.0.zip\",\"size\":5000,\"sha256\":\"" + new string('a', 64) + "\",\"pg\":17}"); c.Response.OutputStream.Write(b); c.Response.Close(); } });
        using var up = new AppUpdater(_d, _log.Add, url: $"http://127.0.0.1:{port}/");
        int applied = 0; UpdateWatch Mk() => new(_cfg, _st, ct => up.LatestAsync(ct), _log.Add) { FirstDelay = TimeSpan.Zero, Every = TimeSpan.FromMilliseconds(40), AutoApply = v => { Interlocked.Increment(ref applied); Assert.Equal("9.0.0", v); return Task.CompletedTask; } };
        using (var w = Mk()) { w.Start(); await Until(() => w.Checks >= 3); Assert.Equal(0, applied); Assert.Equal("9.0.0", _st.UpdateNewer); }   // المفتاح مقفول ⇒ إشعار بس
        _cfg.AutoUpdateOnStart = true;
        using (var w = Mk()) { w.Start(); await Until(() => w.Checks >= 3); Assert.Equal(1, applied); Assert.Contains(_log, x => x.Contains("تلقائياً عند الفتح")); }   // مرة واحدة في التشغيل مهما اتكرر الفحص
        Assert.True(hits >= 6); l.Stop();
    }
    [Fact]
    public void AfterUpdateNoticeIsShownOnce()
    {
        var w = W(() => (null, "")); Assert.Null(w.AfterUpdate(false)); Assert.Equal("", _st.UpdatedTo);
        w.MarkPending(MirrorConfig.Version); Assert.Equal(MirrorConfig.Version, _cfg.UpdatePending); _cfg.UpdateNewer = MirrorConfig.Version; _st.UpdateNewer = MirrorConfig.Version;
        Assert.Equal(MirrorConfig.Version, w.AfterUpdate(false)); Assert.Equal(MirrorConfig.Version, _st.UpdatedTo); Assert.Equal("", _cfg.UpdatePending); Assert.Equal("", _cfg.UpdateNewer); Assert.Equal("", _st.UpdateNewer); Assert.Single(_log, l => l.Contains("اتحدّث البرنامج إلى " + MirrorConfig.Version));
        Assert.Null(w.AfterUpdate(false));   // مرة واحدة
        Assert.Equal(MirrorConfig.Version, w.AfterUpdate(true));   // --after-update من غير علامة في الملف (نسخة أقدم بدّلت) ⇒ برضه إشعار
        w.MarkPending("9.9.9"); Assert.Null(w.AfterUpdate(true)); Assert.Equal("", _cfg.UpdatePending); Assert.Contains(_log, l => l.Contains("كان المتوقع 9.9.9"));   // التبديل ما وصلش للرقم المتوقع ⇒ من غير إشعار كدب
        w.MarkPending("1.0.0"); w.ClearPending(); Assert.Equal("", _cfg.UpdatePending);
    }
    static int Free() { var l = new System.Net.Sockets.TcpListener(IPAddress.Loopback, 0); l.Start(); var p = ((IPEndPoint)l.LocalEndpoint).Port; l.Stop(); return p; }
    static async Task Until(Func<bool> f) { for (int i = 0; i < 200 && !f(); i++) await Task.Delay(25); Assert.True(f(), "timeout"); }
}
