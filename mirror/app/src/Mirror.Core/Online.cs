// Smart Manager Local Mirror — مؤشر متصل/أوفلاين: طلب خفيف لدالة «app» (?v=1، ≈100 بايت) كل 30 ث — من غير قاعدة بيانات.
// Online = آخر طلب نجح خلال مهلة 5 ث. لو مفيش CloudUrl متضبّط ⇒ Online=false دايماً (النسخة المحلية بس).
namespace Mirror;

public sealed class OnlineMonitor : IDisposable
{
    readonly MirrorConfig _cfg; readonly Action<bool>? _changed; readonly HttpClient _http = new() { Timeout = TimeSpan.FromSeconds(5) };
    readonly CancellationTokenSource _cts = new(); Task? _loop;
    public bool Online { get; private set; }
    public string CloudVersion { get; private set; } = "";
    public DateTime LastCheck { get; private set; }
    public OnlineMonitor(MirrorConfig cfg, Action<bool>? changed = null) { _cfg = cfg; _changed = changed; }
    public void Start(int everySec = 30) { _loop ??= Task.Run(async () => { while (!_cts.IsCancellationRequested) { await CheckAsync(); try { await Task.Delay(TimeSpan.FromSeconds(everySec), _cts.Token); } catch { } } }); }
    public async Task<bool> CheckAsync()
    {
        bool ok = false;
        if (CloudDiscovery.UrlOk(_cfg.CloudUrl))
        {
            try
            {
                using var r = await _http.GetAsync(_cfg.CloudUrl.TrimEnd('/') + "/functions/v1/app?v=1", _cts.Token);
                ok = r.IsSuccessStatusCode;
                if (ok) { try { var j = System.Text.Json.JsonDocument.Parse(await r.Content.ReadAsStringAsync()); if (j.RootElement.TryGetProperty("v", out var v)) CloudVersion = v.GetString() ?? ""; } catch { } }
            }
            catch { ok = false; }
        }
        LastCheck = DateTime.Now;
        if (ok != Online) { Online = ok; _changed?.Invoke(ok); }
        return ok;
    }
    public void Dispose() { _cts.Cancel(); _http.Dispose(); }
}
