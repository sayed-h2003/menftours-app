// (0.4.1) الفحص الدوري لنسخة ويندوز أحدث (UpdateWatch): التسجيل في الحالة وmirror.json · من غير نت سطر واحد · الاسترجاع عند الفتح · (0.5.0) التحديث التلقائي لما مفتاحه شغال والجهاز فاضي (سيرفر على 127.0.0.1 زي SMM_UPDATE_URL) · وقوفه بعد فشلين · إشعار «اتحدّث إلى …» مرة واحدة
using System.Collections.Concurrent;
using System.Net;
using System.Text;
using Mirror;
using Xunit;

public sealed class UpdateWatchTests : IDisposable
{
    readonly string _d = Directory.CreateTempSubdirectory("uw").FullName; readonly ConcurrentQueue<string> _log = new(); readonly GatewayState _st = new(); readonly MirrorConfig _cfg;
    public UpdateWatchTests() { _cfg = MirrorConfig.Load(Path.Combine(_d, "mirror.json")); }
    public void Dispose() { try { Directory.Delete(_d, true); } catch { } }
    static AppRelease Rel(string v) => AppUpdater.Parse("{\"ver\":\"" + v + "\",\"file\":\"SmartManagerMirror-" + v + ".zip\",\"size\":5000,\"sha256\":\"" + new string('a', 64) + "\",\"pg\":17}")!;
    UpdateWatch W(Func<(AppRelease? rel, string err)> latest) => new(_cfg, _st, _ => Task.FromResult(latest()), _log.Enqueue);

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
        Assert.Single(_log); Assert.Contains("تأكد من الإنترنت", _log.First()); Assert.Equal("9.0.0", _st.UpdateNewer); Assert.Equal("9.0.0", _cfg.UpdateNewer);
        var boom = W(() => throw new HttpRequestException("x")); Assert.Null(await boom.CheckAsync()); Assert.Equal(2, _log.Count);
        _cfg.UpdateNewer = "0.0.1"; var stale = W(() => (null, "")); Assert.Equal("", _cfg.UpdateNewer);   // رقم أقدم من الحالية (اتحدّثنا) ⇒ بيتمسح عند الفتح
    }
    [Fact]
    public async Task AutoApplyRunsOnlyWhenEnabledAndOnlyOnce()
    {
        // سيرفر على 127.0.0.1 زي SMM_UPDATE_URL: manifest فيه نسخة أحدث
        using var l = new HttpListener(); var port = Free(); l.Prefixes.Add($"http://127.0.0.1:{port}/"); l.Start(); int hits = 0;
        _ = Task.Run(async () => { while (l.IsListening) { HttpListenerContext c; try { c = await l.GetContextAsync(); } catch { return; } Interlocked.Increment(ref hits); try { var b = Encoding.UTF8.GetBytes("{\"ver\":\"9.0.0\",\"file\":\"SmartManagerMirror-9.0.0.zip\",\"size\":5000,\"sha256\":\"" + new string('a', 64) + "\",\"pg\":17}"); c.Response.OutputStream.Write(b); c.Response.Close(); } catch { } } });   // العميل قفل وسط الرد ⇒ السيرفر يكمّل
        using var up = new AppUpdater(_d, _log.Enqueue, url: $"http://127.0.0.1:{port}/");
        int applied = 0; string got = ""; UpdateWatch Mk() => new(_cfg, _st, ct => up.LatestAsync(ct), _log.Enqueue) { FirstDelay = TimeSpan.Zero, Every = TimeSpan.FromMilliseconds(40), AutoApply = v => { got = v; Interlocked.Increment(ref applied); return Task.FromResult((AutoResult.Started, "")); } };
        // Checks = الفحوص اللي خلصت ⇒ كل واحد منهم وصل السيرفر فعلاً (كان بيتعدّ وقت ما يبدأ، والقفل بعد «التالت» كان بيلغيه قبل ما يوصل ⇒ hits أقل من 6)
        _cfg.AutoUpdate = false;
        using (var w = Mk()) { w.Start(); await Until(() => w.Checks >= 3); Assert.Equal(0, applied); Assert.Equal("9.0.0", _st.UpdateNewer); }   // المفتاح مقفول ⇒ إشعار بس
        _cfg.AutoUpdate = true;
        using (var w = Mk()) { w.Start(); await Until(() => w.Checks >= 3); Assert.Equal(1, applied); Assert.Equal("9.0.0", got); Assert.Contains(_log, x => x.Contains("تلقائياً ⇒ 9.0.0")); }   // التبديل بدأ ⇒ مرة واحدة مهما اتكرر الفحص
        Assert.True(Volatile.Read(ref hits) >= 6); l.Stop();
    }
    [Fact]
    public async Task WaitsForIdleThenAppliesWithoutNewCheck()
    {
        string? busy = "مزامنة"; int applied = 0, asked = 0;
        using var w = W(() => (Rel("9.0.0"), "")); w.FirstDelay = TimeSpan.Zero; w.Every = TimeSpan.FromMinutes(15); w.BusyEvery = TimeSpan.FromMilliseconds(15); w.BusyWhy = () => { Interlocked.Increment(ref asked); return Volatile.Read(ref busy); };
        w.AutoApply = _ => { Interlocked.Increment(ref applied); return Task.FromResult((AutoResult.Started, "")); };
        w.Start(); await Until(() => Volatile.Read(ref asked) >= 4); Assert.Equal(0, applied); Volatile.Write(ref busy, null); await Until(() => Volatile.Read(ref applied) == 1); Assert.Equal(1, w.Checks); Assert.Single(_log, x => x.Contains("مستني الجهاز يفضى"));
    }
    [Fact]
    public async Task TwoFailuresStopAutoForThatVersionOnlyAndSurviveRestart()
    {
        var res = (AutoResult.Failed, "x"); int applied = 0; var told = new List<string>(); UpdateWatch Mk() { var w = W(() => (null, "")); w.AutoApply = _ => { applied++; return Task.FromResult(res); }; w.Blocked += (v, _) => told.Add(v); return w; }
        var a = Mk(); await a.AutoAsync("9.0.0"); Assert.Empty(told); Assert.False(a.IsBlocked("9.0.0"));
        var c2 = MirrorConfig.Load(_cfg.Path); Assert.Equal(("9.0.0", 1), (c2.UpdateFailVer, c2.UpdateFails));   // العدّاد بيعدّي إعادة الفتح
        a = Mk(); await a.AutoAsync("9.0.0"); Assert.Equal(new[] { "9.0.0" }, told); await a.AutoAsync("9.0.0"); Assert.Equal(2, applied);
        a.Fail("9.0.0", "يدوي"); Assert.Single(told);   // الزر اليدوي بيجرّب وبيفشل ⇒ من غير إشعار تاني
        res = (AutoResult.Started, ""); await a.AutoAsync("9.0.1"); Assert.Equal(3, applied);   // رقم أحدث ⇒ بيتجرّب
        a.Postpone(); await a.AutoAsync("9.0.1"); Assert.Equal(4, applied); Assert.False(a.IsBlocked("9.0.1"));   // اتأجّل ⇒ مش فشل
    }
    [Fact]
    public async Task NetworkTroubleIsNotCountedAndBusyAsksAgain()
    {
        var r = AutoResult.Busy; int applied = 0; var w = W(() => (null, "")); w.AutoApply = _ => { applied++; return Task.FromResult((r, "m")); };
        Assert.True(await w.AutoAsync("9.0.0")); r = AutoResult.Retry; Assert.False(await w.AutoAsync("9.0.0")); Assert.False(await w.AutoAsync("9.0.0")); Assert.Equal(2, applied);   // بعد Retry بيستنى RetryAfter
        Assert.Equal(0, _cfg.UpdateFails);
    }
    [Fact]
    public void SwappedButStillOldVersionCountsAsFailureSoNoLoop()
    {
        var told = new List<string>(); for (int i = 1; i <= 2; i++) { var w = W(() => (null, "")); w.Blocked += (v, _) => told.Add(v); w.MarkPending("9.9.9"); Assert.Null(w.AfterUpdate(true)); Assert.Equal(i, _cfg.UpdateFails); }
        Assert.Equal(new[] { "9.9.9" }, told); Assert.True(W(() => (null, "")).IsBlocked("9.9.9"));
        var ok = W(() => (null, "")); ok.MarkPending(MirrorConfig.Version); ok.AfterUpdate(true); Assert.Equal(0, _cfg.UpdateFails); Assert.False(File.Exists(_cfg.UpdatePath));   // نجاح ⇒ العدّاد بيتصفّر
    }
    [Fact]
    public void AutoUpdateIsOnEvenIfTheOldKeyWasStoredOff()
    {
        var p = Path.Combine(_d, "old.json"); File.WriteAllText(p, "{\"autoUpdateOnStart\": false}"); Assert.True(MirrorConfig.Load(p).AutoUpdate);
        File.WriteAllText(p, "{\"autoUpdate\": false}"); Assert.False(MirrorConfig.Load(p).AutoUpdate);
    }
    [Fact]
    public void IdleGate()
    {
        var now = new DateTime(2026, 12, 30, 12, 0, 0, DateTimeKind.Utc); DateTime Ago(double m) => now.AddMinutes(-m); var day = new DateTime(2026, 12, 30, 14, 0, 0);
        var s = new IdleState { Utc = now, Cairo = day, InputAt = Ago(20) }; Assert.Null(UpdateGate.Why(s));
        foreach (var b in new[] { s with { Host = true }, s with { Backup = true }, s with { Ops = true }, s with { Render = true }, s with { Pending = true }, s with { EtaAt = Ago(2.9) } }) Assert.NotNull(UpdateGate.Why(b));
        Assert.Null(UpdateGate.Why(s with { EtaAt = Ago(3) })); Assert.Null(UpdateGate.Why(s with { EtaAt = Ago(-60) }));   // ساعة الجهاز اترجّعت
        foreach (var (h, m, free) in new[] { (2, 29, true), (2, 30, false), (3, 14, false), (3, 15, true) }) Assert.Equal(free, UpdateGate.Why(s with { Cairo = new DateTime(2026, 12, 30, h, m, 0) }) == null);
        // المستخدم: طلب من قريب وحد على الجهاز (أو مش معروف) ⇒ مشغول · الشاشة المفتوحة بتسأل لوحدها ومفيش حد ⇒ فاضي
        Assert.NotNull(UpdateGate.Why(s with { UserAt = Ago(4), InputAt = null })); Assert.NotNull(UpdateGate.Why(s with { UserAt = Ago(4), InputAt = Ago(1) })); Assert.Null(UpdateGate.Why(s with { UserAt = Ago(0), InputAt = Ago(5) })); Assert.Null(UpdateGate.Why(s with { UserAt = Ago(5), InputAt = null }));
        // نافذة على البرنامج الأونلاين (مفيش طلبات على البوابة) وحد شغال ⇒ مشغول · من غير نافذة ⇒ فاضي
        Assert.NotNull(UpdateGate.Why(s with { Window = true, InputAt = Ago(1) })); Assert.Null(UpdateGate.Why(s with { InputAt = Ago(1) })); Assert.NotNull(UpdateGate.Why(s with { Window = true, InputAt = Ago(6) })); Assert.Null(UpdateGate.Why(s with { Window = true, InputAt = Ago(31) }));
    }
    [Fact]
    public void InteractiveRequestsAndWorkGate()
    {
        foreach (var (m, p, want) in new[] { ("POST", "/rest/v1/rpc/x", true), ("GET", "/storage/v1/object/a", true), ("POST", "/functions/v1/gas", true), ("POST", "/_mirror/offw/upload", true), ("GET", "/functions/v1/app", false), ("GET", "/_mirror/status", false), ("GET", "/_mirror/offw/list", false), ("POST", "/_mirror/log", false), ("GET", "/", false), ("GET", "/vendor/x.js", false) }) Assert.True(want == Gateway.Interactive(m, p), p);
        var g = new WorkGate(); Assert.True(g.Enter()); g.Hold(true); Assert.False(g.Empty); Assert.False(g.Enter()); g.Exit(); Assert.True(g.Empty); g.Hold(false); Assert.True(g.Enter());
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
