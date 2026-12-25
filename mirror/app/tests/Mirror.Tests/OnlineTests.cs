// مؤشر الاتصال (0.3.4): التلات حالات — سحابة شغالة · النت شغال والسحابة/القاعدة واقعة · مفيش إنترنت — والرجوع التلقائي
using System.Net;
using System.Text;
using Mirror;
using Xunit;

/// <summary>سحابة وهمية بخادمين: السحابة نفسها (app + rest) وفحص النت (/_net). «واقع» = الخادم واقف فعلاً (الاتصال مرفوض) زي المضيف الميت.</summary>
public sealed class FakeCloud : IDisposable
{
    sealed class Srv : IDisposable
    {
        readonly HttpListener _l = new(); readonly Func<HttpListenerContext, Task> _h; public readonly string Url;
        public Srv(Func<HttpListenerContext, Task> h) { _h = h; Url = "http://127.0.0.1:" + (20000 + Random.Shared.Next(1000, 20000)) + "/"; _l.Prefixes.Add(Url); Start(); }
        public void Start() { if (_l.IsListening) return; _l.Start(); _ = Task.Run(async () => { while (_l.IsListening) { HttpListenerContext c; try { c = await _l.GetContextAsync(); } catch { return; } _ = Task.Run(() => _h(c)); } }); }
        public void Stop() { if (_l.IsListening) _l.Stop(); }
        public void Dispose() { try { _l.Close(); } catch { } }
    }
    readonly Srv _cloud, _net; string _mode = "ok"; public int Hits; public string Url => _cloud.Url; public string NetUrl => _net.Url + "_net";
    public FakeCloud() { _cloud = new Srv(Serve); _net = new Srv(async c => { Interlocked.Increment(ref Hits); await Out(c, 200, "Microsoft Connect Test"); }); }
    public string Mode { get => _mode; set { _mode = value; if (value is "down" or "nonet") _cloud.Stop(); else _cloud.Start(); if (value == "nonet") _net.Stop(); else _net.Start(); } }
    static async Task Out(HttpListenerContext c, int st, string body) { c.Response.StatusCode = st; var b = Encoding.UTF8.GetBytes(body); if (c.Request.HttpMethod != "HEAD") { c.Response.ContentLength64 = b.Length; await c.Response.OutputStream.WriteAsync(b); } c.Response.Close(); }
    async Task Serve(HttpListenerContext c)
    {
        Interlocked.Increment(ref Hits); var p = c.Request.Url!.AbsolutePath; var m = _mode;
        if (m == "slow") { await Task.Delay(8000); await Out(c, 200, "{}"); return; }
        if (m == "503") { await Out(c, 503, "{\"message\":\"Service Unavailable\"}"); return; }
        if (p.StartsWith("/functions/v1/app")) { await Out(c, 200, "{\"v\":\"4.999\",\"min\":\"\"}"); return; }
        if (p.StartsWith("/rest/v1/")) { if (m == "dbdown") await Out(c, 503, "{\"code\":\"PGRST001\"}"); else await Out(c, c.Request.Headers["Authorization"] == null ? 401 : 200, ""); return; }
        await Out(c, 404, "");
    }
    public void Dispose() { _cloud.Dispose(); _net.Dispose(); }
}

public class OnlineTests
{
    static MirrorConfig Cfg(FakeCloud f) => new() { CloudUrl = f.Url.TrimEnd('/'), CloudAnon = "anon.jwt.x", NetProbeUrl = f.NetUrl };

    [Fact]
    public async Task ThreeStatesAreDistinguished()
    {
        using var f = new FakeCloud(); var cfg = Cfg(f); var changes = new List<NetState>(); var onOff = new List<bool>();
        using var on = new OnlineMonitor(cfg, b => onOff.Add(b)) { StateChanged = s => changes.Add(s) };
        Assert.True(await on.CheckAsync()); Assert.Equal(NetState.Ok, on.State); Assert.Equal("4.999", on.CloudVersion); Assert.Equal("", on.Why);
        f.Mode = "dbdown"; Assert.False(await on.CheckAsync()); Assert.Equal(NetState.CloudDown, on.State); Assert.Contains("rest 503", on.Why);   // (ب) دالة app شغالة والقاعدة واقعة
        f.Mode = "503"; await on.CheckAsync(); Assert.Equal(NetState.CloudDown, on.State); Assert.Contains("app 503", on.Why);                    // مشروع موقوف
        f.Mode = "down"; await on.CheckAsync(); Assert.True(NetState.CloudDown == on.State, "down ⇒ " + on.State + " " + on.Why); Assert.Contains("HttpRequestException", on.Why);                                                        // المضيف مش بيرد والنت شغال
        f.Mode = "nonet"; await on.CheckAsync(); Assert.Equal(NetState.NoInternet, on.State);                                                      // (أ)
        f.Mode = "ok"; Assert.True(await on.CheckAsync()); Assert.Equal(NetState.Ok, on.State);                                                    // الرجوع من أول فحص ناجح
        Assert.Equal(new[] { NetState.Ok, NetState.CloudDown, NetState.NoInternet, NetState.Ok }, changes);
        Assert.Equal(new[] { true, false, true }, onOff);
    }

    [Fact]
    public async Task OneSlowAnswerIsRetriedBeforeGoingOffline()
    {
        using var f = new FakeCloud(); var cfg = Cfg(f); using var on = new OnlineMonitor(cfg);
        f.Mode = "503"; var t0 = DateTime.UtcNow; await on.CheckAsync(); Assert.Equal(NetState.CloudDown, on.State);
        Assert.True(f.Hits >= 5, "app + rest ثم إعادة الاتنين ثم فحص النت = 5 طلبات على الأقل، حصل " + f.Hits);   // المحاولة التانية حصلت
        Assert.True(DateTime.UtcNow - t0 >= TimeSpan.FromSeconds(1.4));
    }

    [Fact]
    public void NoCloudUrlMeansUnsetAndOffline()
    {
        using var on = new OnlineMonitor(new MirrorConfig()); Assert.Equal(NetState.Unset, on.State); Assert.False(on.Online);
        Assert.Equal("unset", OnlineMonitor.Key(NetState.Unset)); Assert.Contains("مش بترد", OnlineMonitor.Text(NetState.CloudDown)); Assert.Contains("مفيش إنترنت", OnlineMonitor.Text(NetState.NoInternet));
    }
}
