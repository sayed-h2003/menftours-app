// Smart Manager Local Mirror — الجدولة داخل البرنامج (مش pg_cron ولا Task Scheduler): كل دقيقة بيبص
//   • المزامنة الليلية عند SyncTime (03:15 القاهرة بعد bak.run 02:40) — أو عند أول فتح لو الجهاز كان قافل وقتها (SyncOnStartIfMissed)
//   • النسخة اليومية بعد المزامنة مباشرة (BackupAfterSync) — ولو المزامنة مش متاحة (مفيش مفتاح سحابة) النسخة بتتعمل برضه مرة في اليوم
//   • (اختياري) التحديث الساخن كل ساعة — المرحلة 1: الخطاف موجود بس
namespace Mirror;

public sealed class Scheduler : IDisposable
{
    readonly MirrorConfig _cfg; readonly Func<Task> _sync; readonly Func<Task> _backup; readonly Func<Task>? _hot; readonly Action<string> _log;
    readonly CancellationTokenSource _cts = new(); Task? _loop; readonly SemaphoreSlim _busy = new(1, 1);
    public DateOnly? LastSyncDay { get; private set; } public DateOnly? LastBackupDay { get; private set; } DateTime _lastHot = DateTime.MinValue;
    /// <summary>(0.2.5) المزامنة اللي فاتت كملت؟ لأ ⇒ تتعاد بعد 10 دقايق (3 مرات بالكتير في اليوم) بدل ما تستنى بكرة.</summary>
    public Func<bool>? SyncOk { get; set; } DateTime _retryAt = DateTime.MinValue; int _retries;
    public bool Busy => _busy.CurrentCount == 0;
    public Scheduler(MirrorConfig cfg, Func<Task> sync, Func<Task> backup, Func<Task>? hot, Action<string> log, DateOnly? lastSync = null, DateOnly? lastBackup = null)
    { _cfg = cfg; _sync = sync; _backup = backup; _hot = hot; _log = log; LastSyncDay = lastSync; LastBackupDay = lastBackup; }

    public static TimeZoneInfo Cairo => TimeZoneInfo.FindSystemTimeZoneById(OperatingSystem.IsWindows() ? "Egypt Standard Time" : "Africa/Cairo");
    public static DateTime NowCairo() { try { return TimeZoneInfo.ConvertTime(DateTime.UtcNow, Cairo); } catch { return DateTime.Now; } }

    /// <summary>المزامنة مستحقة لو عدّى وقت SyncTime النهاردة (القاهرة) ولسه ما اتعملتش النهاردة.</summary>
    public bool SyncDue(DateTime nowCairo) => TimeOnly.FromDateTime(nowCairo) >= _cfg.SyncAt && LastSyncDay != DateOnly.FromDateTime(nowCairo);
    public bool BackupDue(DateTime nowCairo) => TimeOnly.FromDateTime(nowCairo) >= _cfg.SyncAt && LastBackupDay != DateOnly.FromDateTime(nowCairo);

    public void Start() => _loop ??= Task.Run(async () =>
    {
        if (!_cfg.SyncOnStartIfMissed) { try { await Task.Delay(TimeSpan.FromSeconds(20), _cts.Token); } catch { return; } }
        while (!_cts.IsCancellationRequested)
        {
            try { await TickAsync(); } catch (Exception e) { _log("الجدولة: " + e.Message); }
            try { await Task.Delay(TimeSpan.FromSeconds(60), _cts.Token); } catch { break; }
        }
    });
    public async Task TickAsync()
    {
        var now = NowCairo(); var today = DateOnly.FromDateTime(now);
        if (SyncDue(now) && DateTime.UtcNow >= _retryAt) await RunAsync(async () => { await _sync(); if ((SyncOk?.Invoke() ?? true) || ++_retries > 3) { LastSyncDay = today; _retries = 0; } else _retryAt = DateTime.UtcNow.AddMinutes(10); if (_cfg.BackupAfterSync && LastBackupDay != today) { await _backup(); LastBackupDay = today; } });
        else if (BackupDue(now)) await RunAsync(async () => { await _backup(); LastBackupDay = today; });
        else if (_hot != null && _cfg.HotRefresh && (DateTime.UtcNow - _lastHot).TotalMinutes >= _cfg.HotRefreshMinutes) await RunAsync(async () => { _lastHot = DateTime.UtcNow; await _hot(); });
    }
    public async Task RunAsync(Func<Task> work)
    {
        if (!await _busy.WaitAsync(0)) { _log("الجدولة: مهمة شغالة — استنى"); return; }
        try { await work(); } finally { _busy.Release(); }
    }
    public void Dispose() { _cts.Cancel(); }
}
