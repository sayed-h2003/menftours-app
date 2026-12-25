// Smart Manager Local Mirror — (0.3.7) محرك التحويل المحلي: WebView2 **مخفي** (نفس مكوّن العرض بتاع نافذة البرنامج) بيفتح المستند من البوابة (http://127.0.0.1:<port>/_mirror/render/doc/<id>)
// وبيطلّع PDF (Page.printToPDF بـ preferCSSPageSize ⇒ @page بتاعة القالب — A4 وهوامشه؛ احتياطاً PrintToPdfStreamAsync بإعدادات A4) أو PNG (Page.captureScreenshot على كامل الصفحة
// بعرض ومقياس زي محوّل السحابة: 900×3 للبوتات، و3840/العرض لصور الواجهة). الطابور والمهلة والفحص في Mirror.Core/Render.cs — هنا تنفيذ واحد في الوقت على خيط الواجهة.
// النافذة المخفية: بلا إطار، خارج الشاشة، WS_EX_TOOLWINDOW|WS_EX_NOACTIVATE، وبيئة WebView2 منفصلة (data\webview2-render) بمعاملات تمنع إيقاف الرسم للنوافذ غير الظاهرة،
// ومن غير WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS الموروث (منفذ التشخيص بتاع نافذة البرنامج). المحرك بيتعمل lazy عند أول طلب تحويل (MainForm) مش عند بدء البرنامج.
//   untested-here: بيتبني على لينكس بالـSDK بس؛ الإثبات في بناء ويندوز (e2e_app.cjs: %PDF- / PNG > 10 KB).
using System.Drawing;
using System.Text.Json;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
using Mirror;

namespace Mirror.App;

sealed class RenderEngine : IDisposable
{
    readonly MirrorConfig _cfg; readonly Action<string> _log; readonly Control _ui;
    RenderForm? _form; WebView2? _web; CoreWebView2Environment? _env; bool _busy;
    public RenderEngine(MirrorConfig cfg, Control ui, Action<string> log) { _cfg = cfg; _ui = ui; _log = log; }

    /// <summary>WebView2 Runtime موجود على الجهاز؟ (من غيره نافذة البرنامج نفسها بتفتح في المتصفح والتحويل مش متاح)</summary>
    public static bool Supported() { try { return !string.IsNullOrEmpty(CoreWebView2Environment.GetAvailableBrowserVersionString()); } catch { return false; } }

    /// <summary>من أي خيط: التنفيذ على خيط الواجهة، والإلغاء (مهلة Render.cs) بيوقف التصفح ويرمي OperationCanceledException.</summary>
    public Task<byte[]?> RenderAsync(RenderJob job, string docUrl, CancellationToken ct)
    {
        var tcs = new TaskCompletionSource<byte[]?>(TaskCreationOptions.RunContinuationsAsynchronously);
        ct.Register(() => { tcs.TrySetCanceled(ct); try { _ui.BeginInvoke(new Action(() => { try { _web?.CoreWebView2?.Stop(); } catch { } })); } catch { } });
        try { _ui.BeginInvoke(new Action(async () => { try { tcs.TrySetResult(await OnUiAsync(job, docUrl, ct)); } catch (Exception e) { tcs.TrySetException(e); Reset("خطأ: " + e.GetType().Name); } })); }
        catch (Exception e) { tcs.TrySetException(e); }
        return tcs.Task;
    }

    async Task<byte[]?> OnUiAsync(RenderJob job, string docUrl, CancellationToken ct)
    {
        if (_busy) throw new InvalidOperationException("render busy");   // Render.cs بيسلسل أصلاً — حماية زيادة
        _busy = true;
        try
        {
            var web = await EnsureAsync();
            await NavigateAsync(web, docUrl, ct);
            await ReadyAsync(web, ct);
            byte[]? bytes = job.As == "png" ? await PngAsync(web, job, ct) : await PdfAsync(web, job, ct);
            try { web.CoreWebView2.Navigate("about:blank"); } catch { }
            return bytes;
        }
        finally { _busy = false; }
    }

    async Task<WebView2> EnsureAsync()
    {
        if (_web?.CoreWebView2 != null) return _web;
        Reset(null);
        var form = new RenderForm(); form.Show();   // لازم تكون ظاهرة للنظام (WS_VISIBLE) علشان Chromium يرسم — لكنها خارج الشاشة ومن غير تفعيل
        var web = new WebView2 { Dock = DockStyle.Fill }; form.Controls.Add(web);
        var opt = new CoreWebView2EnvironmentOptions { AdditionalBrowserArguments = "--disable-features=CalculateNativeWinOcclusion,IntensiveWakeUpThrottling --disable-backgrounding-occluded-windows --disable-renderer-backgrounding --hide-scrollbars --lang=ar" };
        // WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS (مثلاً --remote-debugging-port=9222 في اختبار e2e) مخصوص لنافذة البرنامج بس: لو المحرك ورثه هو اللي ياخد المنفذ والاختبار/التشخيص يتصل بالبراوزر الغلط ⇒ بنشيله مؤقتاً وقت إنشاء بيئة المحرك
        const string EnvVar = "WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS"; var inherited = Environment.GetEnvironmentVariable(EnvVar);
        try { if (!string.IsNullOrEmpty(inherited)) Environment.SetEnvironmentVariable(EnvVar, null); _env = await CoreWebView2Environment.CreateAsync(null, Path.Combine(_cfg.BaseDir, "data", "webview2-render"), opt); }
        finally { if (!string.IsNullOrEmpty(inherited)) Environment.SetEnvironmentVariable(EnvVar, inherited); }
        await web.EnsureCoreWebView2Async(_env);
        var s = web.CoreWebView2.Settings; s.IsStatusBarEnabled = false; s.AreDefaultContextMenusEnabled = false; s.AreDevToolsEnabled = false; s.IsZoomControlEnabled = false; s.AreBrowserAcceleratorKeysEnabled = false;
        web.CoreWebView2.NewWindowRequested += (_, e) => e.Handled = true;
        _form = form; _web = web; _log("محرك التحويل المحلي جاهز (WebView2 " + (_env.BrowserVersionString ?? "") + ")");
        return web;
    }
    void Reset(string? why)
    {
        if (why != null && (_web != null || _form != null)) _log("محرك التحويل المحلي اتقفل وهيتعاد إنشاؤه — " + why);
        try { _web?.Dispose(); } catch { } try { _form?.Close(); _form?.Dispose(); } catch { } _web = null; _form = null;
    }

    static Task NavigateAsync(WebView2 web, string url, CancellationToken ct)
    {
        var tcs = new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);
        void Done(object? s, CoreWebView2NavigationCompletedEventArgs e) { web.CoreWebView2.NavigationCompleted -= Done; if (e.IsSuccess) tcs.TrySetResult(true); else tcs.TrySetException(new InvalidOperationException("navigation " + e.WebErrorStatus)); }
        web.CoreWebView2.NavigationCompleted += Done; ct.Register(() => tcs.TrySetCanceled(ct));
        web.CoreWebView2.Navigate(url); return tcs.Task;
    }
    /// <summary>الصفحة اكتملت والخطوط (Cairo/Tajawal من /vendor/fonts) والصور اتحمّلت — بحد 8 ث ثم لحظة للرسم.</summary>
    static async Task ReadyAsync(WebView2 web, CancellationToken ct)
    {
        const string probe = "(function(){try{return JSON.stringify({rs:document.readyState,fs:document.fonts?document.fonts.status:'loaded',im:Array.prototype.every.call(document.images,function(i){return i.complete;})});}catch(e){return '{}';}})()";
        for (var i = 0; i < 40; i++)
        {
            ct.ThrowIfCancellationRequested();
            var js = await web.ExecuteScriptAsync(probe); string? inner = null; try { inner = JsonSerializer.Deserialize<string>(js); } catch { }
            if (inner != null) { try { using var d = JsonDocument.Parse(inner); var r = d.RootElement; if (r.TryGetProperty("rs", out var rs) && rs.GetString() == "complete" && r.TryGetProperty("fs", out var fs) && fs.GetString() == "loaded" && r.TryGetProperty("im", out var im) && im.ValueKind == JsonValueKind.True) break; } catch { } }
            await Task.Delay(200, ct);
        }
        await Task.Delay(250, ct);
    }
    static async Task<byte[]?> PdfAsync(WebView2 web, RenderJob job, CancellationToken ct)
    {
        // Page.printToPDF: preferCSSPageSize ⇒ @page{size:A4 landscape;margin:9mm} من القالب نفسه؛ ومن غيرها A4 بهامش 10 مم
        var p = JsonSerializer.Serialize(new { landscape = job.Landscape, printBackground = true, preferCSSPageSize = true, paperWidth = 8.27, paperHeight = 11.69, marginTop = 0.39, marginBottom = 0.39, marginLeft = 0.39, marginRight = 0.39, displayHeaderFooter = false, transferMode = "ReturnAsBase64" });
        try
        {
            var r = await web.CoreWebView2.CallDevToolsProtocolMethodAsync("Page.printToPDF", p).WaitAsync(ct);
            using var d = JsonDocument.Parse(r); if (d.RootElement.TryGetProperty("data", out var data) && data.ValueKind == JsonValueKind.String) { var b = Convert.FromBase64String(data.GetString()!); if (b.Length > 800) return b; }
        }
        catch (OperationCanceledException) { throw; }
        catch (Exception) { /* احتياطي تحت */ }
        var ps = web.CoreWebView2.Environment.CreatePrintSettings();
        ps.Orientation = job.Landscape ? CoreWebView2PrintOrientation.Landscape : CoreWebView2PrintOrientation.Portrait; ps.PageWidth = 8.27; ps.PageHeight = 11.69;
        ps.MarginTop = ps.MarginBottom = ps.MarginLeft = ps.MarginRight = 0.39; ps.ShouldPrintBackgrounds = true; ps.ShouldPrintHeaderAndFooter = false;
        await using var st = await web.CoreWebView2.PrintToPdfStreamAsync(ps).WaitAsync(ct);
        using var ms = new MemoryStream(); await st.CopyToAsync(ms, ct); return ms.ToArray();
    }
    static async Task<byte[]?> PngAsync(WebView2 web, RenderJob job, CancellationToken ct)
    {
        var cw = web.CoreWebView2; int W = job.Width; double SC = job.Scale;
        // الصفحة بتتخطّط على العرض المطلوب (مش على مقاس النافذة المخفية) وبمقياس الجهاز المطلوب ⇒ نفس خرج محوّل السحابة
        await cw.CallDevToolsProtocolMethodAsync("Emulation.setDefaultBackgroundColorOverride", "{\"color\":{\"r\":255,\"g\":255,\"b\":255,\"a\":1}}").WaitAsync(ct);
        await cw.CallDevToolsProtocolMethodAsync("Emulation.setDeviceMetricsOverride", JsonSerializer.Serialize(new { width = W, height = 1200, deviceScaleFactor = SC, mobile = false })).WaitAsync(ct);
        try
        {
            await Task.Delay(200, ct);
            var hj = await cw.ExecuteScriptAsync("Math.ceil(Math.max(document.documentElement.scrollHeight, document.body ? document.body.scrollHeight : 0))");
            var H = Math.Clamp((int)(double.TryParse(hj, System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out var hv) ? hv : 1200), 200, (int)Math.Floor(16000 / SC));
            var r = await cw.CallDevToolsProtocolMethodAsync("Page.captureScreenshot", JsonSerializer.Serialize(new { format = "png", captureBeyondViewport = true, fromSurface = true, clip = new { x = 0, y = 0, width = W, height = H, scale = SC } })).WaitAsync(ct);
            using var d = JsonDocument.Parse(r); return d.RootElement.TryGetProperty("data", out var data) && data.ValueKind == JsonValueKind.String ? Convert.FromBase64String(data.GetString()!) : null;
        }
        finally { try { await cw.CallDevToolsProtocolMethodAsync("Emulation.clearDeviceMetricsOverride", "{}"); } catch { } }
    }
    public void Dispose() => Reset(null);

    /// <summary>نافذة التحويل: ظاهرة للنظام (علشان الرسم) لكن خارج الشاشة، من غير شريط مهام ولا تفعيل ولا إطار.</summary>
    sealed class RenderForm : Form
    {
        public RenderForm() { FormBorderStyle = FormBorderStyle.None; ShowInTaskbar = false; StartPosition = FormStartPosition.Manual; Location = new Point(-32000, -32000); Size = new Size(1000, 1400); Text = "SmartManagerMirror.Render"; }
        protected override bool ShowWithoutActivation => true;
        protected override CreateParams CreateParams { get { var cp = base.CreateParams; cp.ExStyle |= 0x80 | 0x08000000; return cp; } }   // WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE
    }
}
