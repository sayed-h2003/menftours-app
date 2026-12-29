// Smart Manager Local Mirror — مؤشر الاتصال: بيفرّق بين تلات حالات (0.3.4)
//   Ok          = دالة «app» (?v=1 ≈100 بايت) ردّت + قاعدة السحابة ردّت (HEAD خفيف على PostgREST: أي رد < 500 معناه إن الـAPI والقاعدة وصلوا)
//   CloudDown   = النت شغال (فحص اتصال ويندوز نفسه msftconnecttest) لكن السحابة/القاعدة مش بترد: 5xx، مهلة، مشروع موقوف، DNS المضيف
//   NoInternet  = مفيش إنترنت أصلاً
//   Unset       = مفيش CloudUrl متضبّط (النسخة المحلية بس)
// Online = (State == Ok). الفحص كل 30 ث من غير قاعدة بيانات محلية. قبل ما نعلن «أوفلاين» بنعيد المحاولة مرة بعد 1.5 ث (علشان رد بطيء واحد ما يقلبش الوضع)،
// والرجوع لـ Ok من أول فحص ناجح (تلقائي). مفيش CloudUrl ⇒ Online=false دايماً.
using System.Net.NetworkInformation;
namespace Mirror;

public enum NetState { Unset, Ok, CloudDown, NoInternet }

public sealed class OnlineMonitor : IDisposable
{
    readonly MirrorConfig _cfg; readonly Action<bool>? _changed; readonly HttpClient _http = new() { Timeout = TimeSpan.FromSeconds(5) };
    readonly CancellationTokenSource _cts = new(); Task? _loop;
    public bool Online => State == NetState.Ok;
    public NetState State { get; private set; } = NetState.Unset;
    /// <summary>سبب قصير للسجل والبطاقة (من غير روابط): مثلاً «app 503 · rest 503» أو «مهلة».</summary>
    public string Why { get; private set; } = "";
    public string CloudVersion { get; private set; } = "";
    public DateTime LastCheck { get; private set; }
    /// <summary>بيتنادى لما الحالة تتغيّر (مش بس Online) — للشريط.</summary>
    public Action<NetState>? StateChanged { get; set; }
    /// <summary>(0.4.5) الحالة كلها في مكان واحد: برنامج ويندوز كان بينقل Online بس من غير Net ⇒ عامل البنوك وتنزيل المرفقات كانوا مستنيين «متصل» للأبد.</summary>
    public void Fill(GatewayState s) { s.Online = Online; s.Net = State; s.NetWhy = Why; }
    public OnlineMonitor(MirrorConfig cfg, Action<bool>? changed = null) { _cfg = cfg; _changed = changed; }
    public void Start(int everySec = 30) { _loop ??= Task.Run(async () => { while (!_cts.IsCancellationRequested) { await CheckAsync(); try { await Task.Delay(TimeSpan.FromSeconds(everySec), _cts.Token); } catch { } } }); }

    /// <summary>نص الشريط فوق نافذة البرنامج حسب الحالة.</summary>
    public static string Text(NetState s) => s switch
    {
        NetState.Ok => "🟢 متصل — السحابة شغالة",
        NetState.CloudDown => "🟠 النت شغال لكن السحابة (قاعدة البيانات) مش بترد — بتشتغل على نسخة الجهاز، وهنرجع للسحابة تلقائياً أول ما ترد",
        NetState.NoInternet => "🔴 مفيش إنترنت — بتشتغل على نسخة الجهاز، وهنرجع للسحابة تلقائياً أول ما النت يرجع",
        _ => "⚪ رابط السحابة مش متضبّط — النسخة المحلية بس",
    };
    public static string Key(NetState s) => s switch { NetState.Ok => "ok", NetState.CloudDown => "cloud_down", NetState.NoInternet => "no_internet", _ => "unset" };
    public string Text() => Text(State);

    string RestBase => string.IsNullOrWhiteSpace(_cfg.CloudRestUrl) ? _cfg.CloudUrl.TrimEnd('/') + "/rest/v1" : _cfg.CloudRestUrl.TrimEnd('/');

    // دالة app: 2xx = شغالة. بتقرا رقم الإصدار كمان.
    async Task<(bool ok, string why)> EdgeAsync()
    {
        try
        {
            using var r = await _http.GetAsync(_cfg.CloudUrl.TrimEnd('/') + "/functions/v1/app?v=1", _cts.Token);
            if (r.IsSuccessStatusCode) { try { var j = System.Text.Json.JsonDocument.Parse(await r.Content.ReadAsStringAsync(_cts.Token)); if (j.RootElement.TryGetProperty("v", out var v)) CloudVersion = v.GetString() ?? ""; } catch { } return (true, ""); }
            return (false, "app " + (int)r.StatusCode);
        }
        catch (OperationCanceledException) { return (false, "app مهلة"); }
        catch (Exception e) { return (false, "app " + e.GetType().Name); }
    }
    // القاعدة: HEAD على جدول صغير بالمفتاح العام. 2xx/4xx = PostgREST وصل للقاعدة ورد (حتى لو الصلاحية مرفوضة) · 5xx/مهلة = القاعدة أو المشروع واقف
    async Task<(bool ok, string why)> DbAsync()
    {
        try
        {
            using var q = new HttpRequestMessage(HttpMethod.Head, RestBase + "/app_config?select=key&limit=1");
            if (_cfg.CloudAnon.Length > 0) { q.Headers.TryAddWithoutValidation("apikey", _cfg.CloudAnon); q.Headers.TryAddWithoutValidation("Authorization", "Bearer " + _cfg.CloudAnon); }
            using var r = await _http.SendAsync(q, _cts.Token);
            return (int)r.StatusCode < 500 ? (true, "") : (false, "rest " + (int)r.StatusCode);
        }
        catch (OperationCanceledException) { return (false, "rest مهلة"); }
        catch (Exception e) { return (false, "rest " + e.GetType().Name); }
    }
    // النت نفسه: الشبكة موجودة؟ ثم نفس فحص ويندوز (NCSI). الرابط من الإعدادات علشان الاختبار؛ فاضي = ما نفحصش ⇒ CloudDown لو الشبكة موجودة
    public async Task<bool> InternetAsync()
    {
        try { if (!NetworkInterface.GetIsNetworkAvailable()) return false; } catch { }
        var u = _cfg.NetProbeUrl; if (string.IsNullOrWhiteSpace(u)) return true;
        try { using var r = await _http.GetAsync(u, _cts.Token); return (int)r.StatusCode < 500; } catch { return false; }
    }

    public async Task<bool> CheckAsync()
    {
        NetState st; string why = "";
        if (!CloudDiscovery.UrlOk(_cfg.CloudUrl)) st = NetState.Unset;
        else
        {
            var te = EdgeAsync(); var td = DbAsync(); var (e, ew) = await te; var (d, dw) = await td;   // الاتنين مع بعض ⇒ أسوأ حالة ≈ 5 + 1.5 + 5 ث
            if (!(e && d) && !_cts.IsCancellationRequested)
            {   // رد واحد بطيء/فاشل ما يقلبش الوضع: محاولة تانية بعد 1.5 ث للجزء اللي فشل بس
                try { await Task.Delay(1500, _cts.Token); } catch { }
                var re = e ? null : EdgeAsync(); var rd = d ? null : DbAsync(); if (re != null) (e, ew) = await re; if (rd != null) (d, dw) = await rd;
            }
            if (e && d) st = NetState.Ok;
            else { why = string.Join(" · ", new[] { ew, dw }.Where(x => x.Length > 0)); st = await InternetAsync() ? NetState.CloudDown : NetState.NoInternet; }
        }
        LastCheck = DateTime.Now;
        var was = State; var wasOn = Online; State = st; Why = why;
        if (st != was) { try { StateChanged?.Invoke(st); } catch { } }
        if (Online != wasOn) _changed?.Invoke(Online);
        return Online;
    }
    public void Dispose() { _cts.Cancel(); _http.Dispose(); }
}
