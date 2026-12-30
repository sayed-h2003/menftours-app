// Smart Manager Local Mirror — برنامج ويندوز: نافذة الحالة + أيقونة جنب الساعة + الإعدادات + نافذة البرنامج (WebView2) على البوابة المحلية
// نفس أسلوب برنامج التوقيع (signer/src/SmartSigner.App/Program.cs): WinForms بس، Mutex نسخة واحدة، RightToLeft، كحلي/دهبي، DPAPI للأسرار.
// (0.3.4) أيقونتين: SmartManagerMirror.exe --app = نافذة البرنامج مباشرة (أي مستخدم) · من غير وسائط = الإعدادات ولوحة الحالة (أول مرة بس) — Mirror.Core/Launch.cs
// (0.3.6) الإعدادات من جوه البرنامج: MainForm بينفّذ IMirrorHost (Mirror.Core/Admin.cs) ⇒ البوابة بتنفّذ أوامر «🖥️ نسخة الجهاز» (للمدير) في نفس العملية زي زراير اللوحة — واللوحة دي فضلت للتجهيز الأول
// (0.3.7) التحويل المحلي: MainForm بينفّذ IMirrorHost.CanRender/RenderAsync عبر RenderEngine.cs (WebView2 مخفي) ⇒ PDF/الصورة من الجهاز لما الصفحة من البوابة المحلية (Mirror.Core/Render.cs)
// (0.3.5) تلات حالات اتصال (Mirror.Core/Online.cs: ok · cloud_down · no_internet): نص الشريط من OnlineMonitor.Text، ونافذة البرنامج بتتحوّل لوحدها لنسخة الجهاز لما السحابة ما تردش وبترجع لوحدها — في وضع --app كمان
// (0.1.0 · المرحلة 1) قراءة فقط: Postgres محمول + PostgREST + البوابة ⇒ الواجهة زي ما هي أوفلاين · مزامنة ليلية من bak.delta · نسخة يومية pg_dump
//   untested-here: المشروع ده بيتبني على ويندوز (أو بـ SDK مايكروسوفت على لينكس) — المنطق كله في Mirror.Core واتبنى واتاختبر على لينكس.
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Windows.Forms;
using Microsoft.Web.WebView2.WinForms;
using Mirror;

namespace Mirror.App;

static class Program
{
    public const string ShowEvent = "SmartManagerMirror.Show", AppEvent = "SmartManagerMirror.App";   // (0.3.4) AppEvent: أيقونة «Smart Manager» والبرنامج شغال ⇒ افتح نافذة البرنامج بس
    [STAThread]
    static void Main(string[] args)
    {
        // (0.3.4) أوضاع التشغيل: من غير وسائط = الإعدادات/لوحة الحالة · --tray = مع ويندوز جنب الساعة · --app = نافذة البرنامج مباشرة (أيقونة سطح المكتب لكل المستخدمين)
        var mode = LaunchArgs.Parse(args); bool quiet = mode != LaunchMode.Settings;
        // (0.4.0) بعد «تحديث النسخة»: النسخة القديمة لسه بتقفل ⇒ نستناها قبل قفل النسخة الواحدة
        if (AppUpdater.WaitPid(args) is > 0 and var oldPid) { try { using var op = System.Diagnostics.Process.GetProcessById(oldPid); op.WaitForExit(90000); } catch { } }
        using var mx = new Mutex(true, "SmartManagerMirror.Single", out var first);
        if (!first) { if (mode != LaunchMode.Tray) { try { using var ev = EventWaitHandle.OpenExisting(mode == LaunchMode.App ? AppEvent : ShowEvent); ev.Set(); } catch { } } return; }
        // التواريخ في أسماء الملفات والسجل ميلادي دايماً مهما كانت لغة ويندوز (بعض الإعدادات العربي تقويمها هجري)
        System.Globalization.CultureInfo.DefaultThreadCurrentCulture = System.Globalization.CultureInfo.CurrentCulture = System.Globalization.CultureInfo.InvariantCulture;
        ApplicationConfiguration.Initialize();
        var home = AppContext.BaseDirectory;
        if (!Directory.Exists(Path.Combine(home, "db")) || !File.Exists(Path.Combine(home, "app", "index_web.html")) || !File.Exists(Path.Combine(home, "pgsql", "bin", "postgres.exe")))
        {
            // أشهر غلطة: فتح البرنامج من جوه الملف المضغوط من غير فك
            MessageBox.Show("ملفات البرنامج مش كاملة جنبه.\n\nغالباً البرنامج اتفتح من جوه الملف المضغوط. اقفل الرسالة دي، واضغط على الملف المضغوط بزرار الماوس اليمين واختار «استخراج الكل» (Extract All)، وبعدين افتح البرنامج من الفولدر الجديد.",
                Theme.Name, MessageBoxButtons.OK, MessageBoxIcon.Warning, MessageBoxDefaultButton.Button1, MessageBoxOptions.RtlReading | MessageBoxOptions.RightAlign);
            return;
        }
        var cfg = MirrorConfig.Load();
        if (mode == LaunchMode.App)
        {
            // التجهيز (الرابط + مستخدم المزامنة) بيتعمل مرة واحدة من أيقونة الإعدادات — من غيره نافذة البرنامج مفيش وراها بيانات
            string? problem; try { var sec = LocalSecrets.LoadOrCreate(Path.Combine(cfg.BaseDir, "secrets.dat"), new Dpapi(), _ => { }); problem = LaunchArgs.SetupProblem(cfg, CloudSync.Configured(cfg, sec)); } catch (Exception e) { problem = LaunchArgs.SetupProblem(cfg, false) + "\n\n(" + e.Message + ")"; }
            if (problem != null) { MessageBox.Show(problem, Theme.Name, MessageBoxButtons.OK, MessageBoxIcon.Information, MessageBoxDefaultButton.Button1, MessageBoxOptions.RtlReading | MessageBoxOptions.RightAlign); mode = LaunchMode.Settings; quiet = false; }
        }
        // (0.4.5) جهاز متجهّز ⇒ أي فتح بيروح لنافذة البرنامج بكلمة السر، ولوحة النسخة بتظهر لوحدها بس لو الخدمات ما قامتش
        bool bare = false; if (mode == LaunchMode.Settings) { bool ready = false; try { ready = LaunchArgs.SetupProblem(cfg, CloudSync.Configured(cfg, LocalSecrets.LoadOrCreate(Path.Combine(cfg.BaseDir, "secrets.dat"), new Dpapi(), _ => { }))) == null; } catch { } if (LaunchArgs.Effective(mode, ready) != mode) { bare = quiet = true; mode = LaunchMode.App; } }
        Application.Run(new MainForm(cfg, quiet, mode == LaunchMode.App, afterUpdate: AppUpdater.WaitPid(args) > 0, panelOnFail: bare, startMin: LaunchArgs.Minimized(args)));   // (0.4.1) أول فتح بعد التحديث ⇒ إشعار «اتحدّث البرنامج إلى …»
    }
}

/// <summary>(0.3.4) اختصارات سطح المكتب عبر WScript.Shell (COM، من غير صلاحيات مدير) — المنطق والأسماء في Mirror.Core/Launch.cs.</summary>
sealed class WshShortcutWriter : IShortcutWriter
{
    // IShellLinkW + IPersistFile مباشرة (من غير dynamic/WScript.Shell): شغّال في النشر self-contained ومن غير ربط ديناميكي
    [System.Runtime.InteropServices.ComImport, System.Runtime.InteropServices.Guid("00021401-0000-0000-C000-000000000046")] class ShellLink { }
    [System.Runtime.InteropServices.ComImport, System.Runtime.InteropServices.InterfaceType(System.Runtime.InteropServices.ComInterfaceType.InterfaceIsIUnknown), System.Runtime.InteropServices.Guid("000214F9-0000-0000-C000-000000000046")]
    interface IShellLinkW
    {
        void GetPath([System.Runtime.InteropServices.MarshalAs(System.Runtime.InteropServices.UnmanagedType.LPWStr)] System.Text.StringBuilder pszFile, int cch, IntPtr pfd, uint fFlags);
        void GetIDList(out IntPtr ppidl); void SetIDList(IntPtr pidl);
        void GetDescription([System.Runtime.InteropServices.MarshalAs(System.Runtime.InteropServices.UnmanagedType.LPWStr)] System.Text.StringBuilder pszName, int cch);
        void SetDescription([System.Runtime.InteropServices.MarshalAs(System.Runtime.InteropServices.UnmanagedType.LPWStr)] string pszName);
        void GetWorkingDirectory([System.Runtime.InteropServices.MarshalAs(System.Runtime.InteropServices.UnmanagedType.LPWStr)] System.Text.StringBuilder pszDir, int cch);
        void SetWorkingDirectory([System.Runtime.InteropServices.MarshalAs(System.Runtime.InteropServices.UnmanagedType.LPWStr)] string pszDir);
        void GetArguments([System.Runtime.InteropServices.MarshalAs(System.Runtime.InteropServices.UnmanagedType.LPWStr)] System.Text.StringBuilder pszArgs, int cch);
        void SetArguments([System.Runtime.InteropServices.MarshalAs(System.Runtime.InteropServices.UnmanagedType.LPWStr)] string pszArgs);
        void GetHotkey(out ushort pwHotkey); void SetHotkey(ushort wHotkey);
        void GetShowCmd(out int piShowCmd); void SetShowCmd(int iShowCmd);
        void GetIconLocation([System.Runtime.InteropServices.MarshalAs(System.Runtime.InteropServices.UnmanagedType.LPWStr)] System.Text.StringBuilder pszIconPath, int cch, out int piIcon);
        void SetIconLocation([System.Runtime.InteropServices.MarshalAs(System.Runtime.InteropServices.UnmanagedType.LPWStr)] string pszIconPath, int iIcon);
        void SetRelativePath([System.Runtime.InteropServices.MarshalAs(System.Runtime.InteropServices.UnmanagedType.LPWStr)] string pszPathRel, uint dwReserved);
        void Resolve(IntPtr hwnd, uint fFlags);
        void SetPath([System.Runtime.InteropServices.MarshalAs(System.Runtime.InteropServices.UnmanagedType.LPWStr)] string pszFile);
    }
    [System.Runtime.InteropServices.ComImport, System.Runtime.InteropServices.InterfaceType(System.Runtime.InteropServices.ComInterfaceType.InterfaceIsIUnknown), System.Runtime.InteropServices.Guid("0000010b-0000-0000-C000-000000000046")]
    interface IPersistFile
    {
        void GetClassID(out Guid pClassID); [System.Runtime.InteropServices.PreserveSig] int IsDirty();
        void Load([System.Runtime.InteropServices.MarshalAs(System.Runtime.InteropServices.UnmanagedType.LPWStr)] string pszFileName, uint dwMode);
        void Save([System.Runtime.InteropServices.MarshalAs(System.Runtime.InteropServices.UnmanagedType.LPWStr)] string pszFileName, [System.Runtime.InteropServices.MarshalAs(System.Runtime.InteropServices.UnmanagedType.Bool)] bool fRemember);
        void SaveCompleted([System.Runtime.InteropServices.MarshalAs(System.Runtime.InteropServices.UnmanagedType.LPWStr)] string pszFileName);
        void GetCurFile([System.Runtime.InteropServices.MarshalAs(System.Runtime.InteropServices.UnmanagedType.LPWStr)] out string ppszFileName);
    }
    public void Write(ShortcutSpec s)
    {
        var link = (IShellLinkW)new ShellLink();
        try
        {
            link.SetPath(s.Target); link.SetArguments(s.Arguments); link.SetWorkingDirectory(s.WorkingDir); link.SetDescription(s.Description); link.SetShowCmd(1);
            var ico = s.IconLocation; int idx = 0; var k = ico.LastIndexOf(','); if (k > 0 && int.TryParse(ico[(k + 1)..], out var i)) { idx = i; ico = ico[..k]; }
            link.SetIconLocation(ico, idx);
            Directory.CreateDirectory(Path.GetDirectoryName(s.File)!);
            ((IPersistFile)link).Save(s.File, true);
        }
        finally { try { System.Runtime.InteropServices.Marshal.ReleaseComObject(link); } catch { } }
    }
    /// <summary>أيقونة البرنامج على سطح مكتب مستخدم ويندوز الحالي (0.4.0: واحدة بس).</summary>
    public static int CreateDesktop(MirrorConfig cfg, Action<string> log)
    {
        var exe = Environment.ProcessPath ?? Application.ExecutablePath;
        var desk = Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory);
        if (string.IsNullOrEmpty(desk)) { log("اختصارات سطح المكتب: مفيش فولدر سطح مكتب للمستخدم ده"); return 0; }
        var n = Shortcuts.Create(new WshShortcutWriter(), exe, desk, log); var ok = n == Shortcuts.Count;
        if (ok && Shortcuts.DropOldSettings(desk)) log("أيقونة «" + Shortcuts.SettingsName + "» القديمة اتشالت — اللوحة بقت من جوه البرنامج (للمدير)");
        log(ok ? "أيقونة سطح المكتب اتعملت ✓ («" + Shortcuts.AppName + "»)" : "أيقونة سطح المكتب ما اتعملتش");
        return n;
    }
}

/// <summary>(0.3.4) شاشة صغيرة «جارٍ التشغيل…» لوضع --app لحد ما الخدمات تقوم ونافذة البرنامج تفتح.</summary>
sealed class SplashForm : Form
{
    readonly Label _l;
    public SplashForm()
    {
        Theme.Rtl(this); int P(int v) => Theme.P(v);
        FormBorderStyle = FormBorderStyle.None; ShowInTaskbar = true; TopMost = true; ClientSize = new Size(P(420), P(150)); BackColor = Color.White; Text = "Smart Manager — جارٍ التشغيل";
        var logo = new PictureBox { Image = Theme.Logo, SizeMode = PictureBoxSizeMode.Zoom, Bounds = new Rectangle(P(420 - 16 - 64), P(28), P(64), P(64)) };
        _l = new Label { Text = "جارٍ التشغيل…", Font = Theme.Big, ForeColor = Theme.Navy, Bounds = new Rectangle(P(16), P(34), P(420 - 16 - 64 - 28), P(30)), TextAlign = ContentAlignment.MiddleRight };
        var sub = new Label { Text = "بنجهّز بيانات الجهاز — ثواني", Font = Theme.Small, ForeColor = Theme.Muted, Bounds = new Rectangle(P(16), P(68), P(420 - 16 - 64 - 28), P(24)), TextAlign = ContentAlignment.MiddleRight };
        var bar = new ProgressBar { Style = ProgressBarStyle.Marquee, MarqueeAnimationSpeed = 30, Bounds = new Rectangle(P(16), P(118), P(388), P(10)) };
        Controls.Add(logo); Controls.Add(_l); Controls.Add(sub); Controls.Add(bar);
        Paint += (_, e) => { using var pen = new Pen(Theme.Gold, P(3)); e.Graphics.DrawRectangle(pen, 1, 1, Width - 3, Height - 3); };
    }
    public void Say(string t) { _l.Text = t; }
}

// DPAPI (CurrentUser) من crypt32 مباشرة — زي signer (1.0.2): الأسرار المحلية ما تتفكش إلا لمستخدم ويندوز ده على الجهاز ده
sealed class Dpapi : ISecretProtector
{
    [System.Runtime.InteropServices.StructLayout(System.Runtime.InteropServices.LayoutKind.Sequential)]
    struct Blob { public int Len; public IntPtr Ptr; }
    [System.Runtime.InteropServices.DllImport("crypt32.dll", SetLastError = true, CharSet = System.Runtime.InteropServices.CharSet.Unicode)]
    static extern bool CryptProtectData(ref Blob dataIn, string? desc, ref Blob entropy, IntPtr reserved, IntPtr prompt, int flags, out Blob dataOut);
    [System.Runtime.InteropServices.DllImport("crypt32.dll", SetLastError = true, CharSet = System.Runtime.InteropServices.CharSet.Unicode)]
    static extern bool CryptUnprotectData(ref Blob dataIn, IntPtr desc, ref Blob entropy, IntPtr reserved, IntPtr prompt, int flags, out Blob dataOut);
    [System.Runtime.InteropServices.DllImport("kernel32.dll")] static extern IntPtr LocalFree(IntPtr h);
    static byte[] Run(byte[] data, byte[] ent, bool protect)
    {
        var hd = System.Runtime.InteropServices.GCHandle.Alloc(data, System.Runtime.InteropServices.GCHandleType.Pinned); var he = System.Runtime.InteropServices.GCHandle.Alloc(ent, System.Runtime.InteropServices.GCHandleType.Pinned);
        try
        {
            var i = new Blob { Len = data.Length, Ptr = hd.AddrOfPinnedObject() }; var e = new Blob { Len = ent.Length, Ptr = he.AddrOfPinnedObject() };
            var ok = protect ? CryptProtectData(ref i, "SmartManagerMirror secrets", ref e, IntPtr.Zero, IntPtr.Zero, 1, out var o) : CryptUnprotectData(ref i, IntPtr.Zero, ref e, IntPtr.Zero, IntPtr.Zero, 1, out o);
            if (!ok) throw new System.ComponentModel.Win32Exception(System.Runtime.InteropServices.Marshal.GetLastWin32Error());
            try { var r = new byte[o.Len]; System.Runtime.InteropServices.Marshal.Copy(o.Ptr, r, 0, o.Len); return r; } finally { LocalFree(o.Ptr); }
        }
        finally { hd.Free(); he.Free(); }
    }
    public byte[] Protect(byte[] data, byte[] entropy) => Run(data, entropy, true);
    public byte[] Unprotect(byte[] data, byte[] entropy) => Run(data, entropy, false);
}

static class WinReg
{
    const string RunKey = @"Software\Microsoft\Windows\CurrentVersion\Run", RunName = "SmartManagerMirror";
    static string Exe => Environment.ProcessPath ?? Application.ExecutablePath;
    public static bool AutoStartOn { get { try { using var k = Microsoft.Win32.Registry.CurrentUser.OpenSubKey(RunKey); return k?.GetValue(RunName) != null; } catch { return false; } } }
    public static void AutoStart(bool on)
    {
        try
        {
            using var k = Microsoft.Win32.Registry.CurrentUser.CreateSubKey(RunKey); var v = "\"" + Exe + "\" --tray";
            if (on) { if (k.GetValue(RunName) as string != v) k.SetValue(RunName, v); } else if (k.GetValue(RunName) != null) k.DeleteValue(RunName, false);
        }
        catch { }
    }
}

enum St { Ok, Warn, Err, Busy, Off, None }
enum BtnKind { Primary, Secondary, Danger }

// ألوان وخطوط Smart Manager Pro — نفس Theme بتاع signer
static class Theme
{
    static Color C(int v) => Color.FromArgb((v >> 16) & 255, (v >> 8) & 255, v & 255);
    public static readonly Color Navy = C(0x0f2a4a), Navy2 = C(0x1d4673), Gold = C(0xd4af37), GoldSoft = C(0xeadbb0), Bg = C(0xf3f5f9), Line = C(0xdfe5ee),
        Ink = C(0x1e293b), Muted = C(0x64748b), Ok = C(0x16a34a), Warn = C(0xd97706), Err = C(0xdc2626), Busy = C(0x2563eb), Off = C(0x94a3b8), LogBg = C(0xf8fafc);
    public static readonly float S;
    static Theme() { try { using var g = Graphics.FromHwnd(IntPtr.Zero); S = g.DpiX / 96f; } catch { S = 1; } }
    public static int P(int v) => (int)Math.Round(v * S);
    static bool Has(string fam) { try { using var f = new FontFamily(fam); return true; } catch { return false; } }
    static readonly string Fam = Has("Segoe UI") ? "Segoe UI" : "Tahoma", Semi = Has("Segoe UI Semibold") ? "Segoe UI Semibold" : Fam;
    static Font F(float pt, FontStyle st = FontStyle.Regular) => new(Fam, pt, st);
    static Font SB(float pt) => Semi != Fam ? new Font(Semi, pt) : new Font(Fam, pt, FontStyle.Bold);
    public static readonly Font Body = F(10f), Bold = SB(10f), Small = F(9.5f), Title = SB(15f), Sub = F(9.5f), CardT = F(10f), CardV = SB(11.5f), Big = SB(13f), Log = F(9f);
    public static readonly Image? Logo = Res(s => Image.FromStream(s), "sh_tile.png");
    public const string Name = "S.H Smart Manager — النسخة المحلية", Brand = "Smart Software Solutions", Copy = "© S.H — Smart Software Solutions";
    public static readonly Icon AppIcon = Res(s => new Icon(s), "app.ico") ?? SystemIcons.Application;
    public static Icon TrayIcon => new(AppIcon, SystemInformation.SmallIconSize);
    static T? Res<T>(Func<Stream, T> mk, string n) where T : class { try { using var s = typeof(Theme).Assembly.GetManifestResourceStream(n); if (s == null) return null; var ms = new MemoryStream(); s.CopyTo(ms); ms.Position = 0; return mk(ms); } catch { return null; } }
    public static Color Of(St s) => s switch { St.Ok => Ok, St.Warn => Warn, St.Err => Err, St.Busy => Busy, _ => Off };
    public static GraphicsPath Round(Rectangle r, int rad)
    {
        var p = new GraphicsPath(); int d = rad * 2;
        p.AddArc(r.X, r.Y, d, d, 180, 90); p.AddArc(r.Right - d, r.Y, d, d, 270, 90); p.AddArc(r.Right - d, r.Bottom - d, d, d, 0, 90); p.AddArc(r.X, r.Bottom - d, d, d, 90, 90); p.CloseFigure(); return p;
    }
    public const TextFormatFlags R = TextFormatFlags.Right | TextFormatFlags.RightToLeft | TextFormatFlags.NoPrefix | TextFormatFlags.NoPadding;
    public static void Text(Graphics g, string t, Font f, Rectangle r, Color c, TextFormatFlags x = 0) => TextRenderer.DrawText(g, t, f, r, c, R | x);
    public static void Rtl(Form f) { f.RightToLeft = RightToLeft.Yes; f.RightToLeftLayout = false; f.Font = Body; f.BackColor = Bg; f.ForeColor = Ink; f.StartPosition = FormStartPosition.CenterScreen; f.Icon = AppIcon; f.AutoScaleMode = AutoScaleMode.None; }
    /// <summary>حجم النافذة ما يزيدش عن الشاشة (لابتوب 1366×768 أو تكبير 125%) — الزراير اللي تحت كانت هتستخبى.</summary>
    public static Size Fit(int w, int h) { var a = Screen.PrimaryScreen?.WorkingArea.Size ?? new Size(1366, 728); return new Size(Math.Min(P(w), a.Width - P(20)), Math.Min(P(h), a.Height - P(48))); }
    public static Button Btn(string text, BtnKind k, Action? a = null, int minW = 120)
    {
        var b = new Button { Text = text, FlatStyle = FlatStyle.Flat, Font = Bold, Height = P(38), Cursor = Cursors.Hand, Margin = new Padding(P(6), P(4), 0, P(4)), UseVisualStyleBackColor = false, Padding = new Padding(P(8), 0, P(8), 0) };
        b.Width = Math.Max(P(minW), TextRenderer.MeasureText(text, Bold).Width + P(32));
        var (bg, fg, bd, hv) = k switch { BtnKind.Primary => (Navy, Color.White, Navy, Navy2), BtnKind.Danger => (Color.White, Err, C(0xf3c4c4), C(0xfef2f2)), _ => (Color.White, Navy, Line, C(0xeef2f7)) };
        b.BackColor = bg; b.ForeColor = fg; b.FlatAppearance.BorderColor = bd; b.FlatAppearance.BorderSize = 1; b.FlatAppearance.MouseOverBackColor = hv; b.FlatAppearance.MouseDownBackColor = hv;
        if (a != null) b.Click += (_, _) => a();
        b.EnabledChanged += (_, _) => { b.BackColor = b.Enabled ? bg : C(0xe5e7eb); };   // زر مقفول بلون واضح (النص الغامق على الكحلي ما كانش بيتقري)
        return b;
    }
    public static DialogResult Ask(IWin32Window o, string msg, string title, MessageBoxButtons b = MessageBoxButtons.YesNo, MessageBoxIcon i = MessageBoxIcon.Question) => MessageBox.Show(o, msg, title, b, i, b == MessageBoxButtons.OK ? MessageBoxDefaultButton.Button1 : MessageBoxDefaultButton.Button2, MessageBoxOptions.RtlReading | MessageBoxOptions.RightAlign);
}

sealed class Header : Control
{
    readonly string _t, _s, _chip;
    public Header(string title, string sub, string chip) { _t = title; _s = sub; _chip = chip; Dock = DockStyle.Top; Height = Theme.P(78); DoubleBuffered = true; SetStyle(ControlStyles.ResizeRedraw, true); }
    protected override void OnPaint(PaintEventArgs e)
    {
        var g = e.Graphics; g.SmoothingMode = SmoothingMode.AntiAlias; int P(int v) => Theme.P(v); var r = ClientRectangle; if (r.Width < 2) return;
        using (var br = new LinearGradientBrush(r, Theme.Navy2, Theme.Navy, LinearGradientMode.Horizontal)) g.FillRectangle(br, r);
        using (var gb = new SolidBrush(Theme.Gold)) g.FillRectangle(gb, 0, r.Bottom - P(3), r.Width, P(3));
        int h = r.Height - P(3), tile = h - P(20), x = r.Right - P(16) - tile, y = (h - tile) / 2;
        if (Theme.Logo != null) { g.InterpolationMode = InterpolationMode.HighQualityBicubic; g.DrawImage(Theme.Logo, new Rectangle(x, y, tile, tile)); }
        int tr = x - P(14), chipW = TextRenderer.MeasureText(_chip, Theme.Small).Width + P(18), tl = P(16) + chipW + P(10);
        int th = Theme.Title.Height, sh = Theme.Sub.Height, top = (h - th - sh - P(2)) / 2;
        Theme.Text(g, _t, Theme.Title, new Rectangle(tl, top, tr - tl, th), Color.White, TextFormatFlags.EndEllipsis);
        Theme.Text(g, _s, Theme.Sub, new Rectangle(tl, top + th + P(2), tr - tl, sh), Theme.GoldSoft, TextFormatFlags.EndEllipsis);
        var cr = new Rectangle(P(16), (h - P(24)) / 2, chipW, P(24));
        using var path = Theme.Round(cr, P(12)); using var pen = new Pen(Theme.Gold, Math.Max(1, P(1))); g.DrawPath(pen, path);
        TextRenderer.DrawText(g, _chip, Theme.Small, cr, Theme.Gold, TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding);
    }
}

sealed class Card : Control
{
    readonly string _title; string _val = "", _det = ""; St _st = St.Off;
    public Card(string title) { _title = title; DoubleBuffered = true; Dock = DockStyle.Fill; BackColor = Theme.Bg; Margin = new Padding(Theme.P(6)); SetStyle(ControlStyles.ResizeRedraw, true); }
    public void Set(St st, string val, string det) { if (st == _st && val == _val && det == _det) return; _st = st; _val = val; _det = det; Invalidate(); }
    protected override void OnPaint(PaintEventArgs e)
    {
        var g = e.Graphics; g.SmoothingMode = SmoothingMode.AntiAlias; int P(int v) => Theme.P(v);
        var r = new Rectangle(0, 0, Width - 1, Height - 1); if (r.Width < 20 || r.Height < 20) return;
        using (var path = Theme.Round(r, P(10))) { g.FillPath(Brushes.White, path); using var pen = new Pen(Theme.Line); g.DrawPath(pen, path); }
        using (var acc = new SolidBrush(Theme.Of(_st))) g.FillRectangle(acc, r.Right - P(4), r.Y + P(12), P(3), r.Height - P(24));
        var inner = Rectangle.FromLTRB(r.X + P(16), r.Y + P(12), r.Right - P(20), r.Bottom - P(10)); int y = inner.Y, d = P(10);
        using (var b = new SolidBrush(Theme.Of(_st))) g.FillEllipse(b, inner.Right - d, y + (Theme.CardT.Height - d) / 2, d, d);
        Theme.Text(g, _title, Theme.CardT, new Rectangle(inner.X, y, inner.Width - d - P(8), Theme.CardT.Height), Theme.Muted, TextFormatFlags.EndEllipsis);
        y += Theme.CardT.Height + P(6);
        Theme.Text(g, _val, Theme.CardV, new Rectangle(inner.X, y, inner.Width, Theme.CardV.Height), _st is St.Err or St.Warn ? Theme.Of(_st) : Theme.Ink, TextFormatFlags.EndEllipsis);
        y += Theme.CardV.Height + P(4);
        if (y < inner.Bottom) Theme.Text(g, _det, Theme.Small, Rectangle.FromLTRB(inner.X, y, inner.Right, inner.Bottom), Theme.Muted, TextFormatFlags.WordBreak | TextFormatFlags.EndEllipsis);
    }
}

/// <summary>النافذة الرئيسية: كروت (Postgres · PostgREST · البوابة · السحابة · آخر مزامنة · آخر نسخة) + أزرار + سجل — وبتشغّل/تقفل الخدمات.</summary>
sealed class MainForm : Form, IMirrorHost
{
    readonly MirrorConfig _cfg; readonly LocalSecrets _sec; readonly NotifyIcon _tray; readonly bool _startHidden, _appMode, _panelOnFail; bool _startMin, _quit, _shownOnce, _pendingApp; SplashForm? _splash;   // (0.3.4) _appMode: اتفتح من أيقونة «Smart Manager» ⇒ نافذة البرنامج بس
    readonly Card _cPg = new("بيانات الجهاز"), _cPr = new("خدمة البيانات"), _cGw = new("شاشة البرنامج على الجهاز"), _cNet = new("البرنامج الأونلاين"), _cSync = new("آخر مزامنة"), _cBk = new("آخر نسخة يومية"), _cFl = new("المرفقات");
    readonly ListBox _log = new() { Dock = DockStyle.Fill, IntegralHeight = false, HorizontalScrollbar = true, BorderStyle = BorderStyle.None, BackColor = Theme.LogBg, ForeColor = Theme.Muted, Font = Theme.Log };
    readonly System.Windows.Forms.Timer _t = new() { Interval = 5000 };
    readonly System.Windows.Forms.Timer _verTimer = new() { Interval = 10 * 60 * 1000 };   // فحص إصدار السحابة مقابل الواجهة المحلية كل 10 دقايق
    readonly PostgresService _pg; readonly PostgrestService _pr; readonly OnlineMonitor _online; Gateway? _gw; Scheduler? _sched; readonly GatewayState _state = new();
    readonly Button _bStart, _bStop, _bOpen, _bUpd; readonly string _logPath; AppWindow? _appWin; EventWaitHandle? _showEv, _appEv;
    RenderEngine? _render; readonly bool _canRender = RenderEngine.Supported(); readonly object _rlk = new();   // (0.3.7) محرك التحويل المحلي (RenderEngine.cs) — بيتعمل عند أول طلب
    readonly UpdateWatch _uw; bool _uwStarted;   // (0.4.1) فحص نسخة ويندوز أحدث لوحده (AppUpdate.cs) — بيبدأ بعد ما الخدمات تقوم

    public MainForm(MirrorConfig cfg, bool startHidden, bool appMode = false, bool afterUpdate = false, bool panelOnFail = false, bool startMin = false)
    {
        _startMin = startMin; _cfg = cfg; _startHidden = startHidden; _appMode = appMode; _panelOnFail = panelOnFail; Theme.Rtl(this); int P(int v) => Theme.P(v);
        Text = Theme.Name + " " + MirrorConfig.Version; ClientSize = Theme.Fit(900, 820); MinimumSize = new Size(Math.Min(P(760), Width), Math.Min(P(560), Height));
        _logPath = Path.Combine(cfg.BaseDir, "mirror.log");
        _sec = LocalSecrets.LoadOrCreate(Path.Combine(cfg.BaseDir, "secrets.dat"), new Dpapi(), Log);
        _pg = new PostgresService(cfg, Log); _pr = new PostgrestService(cfg, Log);
        _online = new OnlineMonitor(cfg, on => { try { if (IsHandleCreated) BeginInvoke(new Action(Paint2)); } catch { }
            // الجهاز اتفتح من غير نت والمزامنة اتأجّلت ⇒ تتعمل أول ما النت يرجع (مش بكرة)
            if (on && _sched != null && !_quit && !_state.LastSync.StartsWith(Scheduler.NowCairo().ToString("yyyy-MM-dd"))) _ = Task.Run(() => RunSyncAsync(false)); });
        // (0.3.5) السجل بيقول الحالة التلاتة (مش متصل/أوفلاين بس) + السبب المختصر من غير روابط
        _online.StateChanged += st => { Log(OnlineMonitor.Text(st) + (_online.Why.Length > 0 ? " (" + _online.Why + ")" : "") + (st == NetState.Ok ? "" : cfg.OfflineWrites ? " · التسجيل متاح" : " · للعرض بس")); try { if (IsHandleCreated) BeginInvoke(new Action(Paint2)); } catch { } };
        WinPath.Warn = Log;
        if (cfg.FirstRunDone) WinReg.AutoStart(cfg.AutoStart);
        Listen(ref _showEv, Program.ShowEvent, ShowSafe); Listen(ref _appEv, Program.AppEvent, RequestApp);

        var body = new Panel { Dock = DockStyle.Fill, Padding = new Padding(P(14), P(10), P(14), P(14)), BackColor = Theme.Bg };
        var grid = new TableLayoutPanel { Dock = DockStyle.Top, Height = P(4 * 112 + 6), ColumnCount = 2, RowCount = 4, BackColor = Theme.Bg, RightToLeft = RightToLeft.Yes };
        grid.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 50)); grid.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 50));
        for (int i = 0; i < 4; i++) grid.RowStyles.Add(new RowStyle(SizeType.Absolute, P(112)));
        grid.Controls.Add(_cPg, 0, 0); grid.Controls.Add(_cPr, 1, 0); grid.Controls.Add(_cGw, 0, 1); grid.Controls.Add(_cNet, 1, 1); grid.Controls.Add(_cSync, 0, 2); grid.Controls.Add(_cBk, 1, 2); grid.Controls.Add(_cFl, 0, 3); grid.SetColumnSpan(_cFl, 2);   // (0.4.3)

        var btns = new FlowLayoutPanel { Dock = DockStyle.Top, AutoSize = true, FlowDirection = FlowDirection.LeftToRight, RightToLeft = RightToLeft.Yes, Padding = new Padding(0, P(6), 0, P(10)), BackColor = Theme.Bg, WrapContents = true };
        _bOpen = Theme.Btn("فتح البرنامج (النسخة المحلية)", BtnKind.Primary, OpenApp, 200);
        _bStart = Theme.Btn("تشغيل الخدمات", BtnKind.Secondary, () => _ = StartServicesAsync(), 130);
        _bStop = Theme.Btn("إيقاف الخدمات", BtnKind.Secondary, () => _ = StopServicesAsync(), 130);
        btns.Controls.Add(_bOpen); btns.Controls.Add(_bStart); btns.Controls.Add(_bStop);
        btns.Controls.Add(Theme.Btn("مزامنة الآن", BtnKind.Secondary, () => _ = RunSyncAsync(true), 110));
        btns.Controls.Add(Theme.Btn("فحص التطابق", BtnKind.Secondary, () => _ = RunCheckAsync(), 110));
        btns.Controls.Add(Theme.Btn("نسخة احتياطية الآن", BtnKind.Secondary, () => _ = RunBackupAsync(true), 150));
        btns.Controls.Add(Theme.Btn("تنزيل المرفقات الآن", BtnKind.Secondary, () => { var (ok, msg) = _gw?.Files.Kick() ?? (false, "شغّل الخدمات أولاً."); if (ok) Paint2(); else Theme.Ask(this, msg, "المرفقات", MessageBoxButtons.OK, MessageBoxIcon.Information); }, 150));   // (0.4.3)
        btns.Controls.Add(Theme.Btn("استرجاع نسخة…", BtnKind.Secondary, () => _ = RestoreAsync(), 120));
        btns.Controls.Add(Theme.Btn("الإعدادات", BtnKind.Secondary, () => { using var f = new SettingsForm(_cfg, _sec, SaveSecrets); if (f.ShowDialog(this) == DialogResult.OK) { _cfg.Save(); Log("الإعدادات اتحفظت ✓"); Paint2(); } }, 100));
        btns.Controls.Add(Theme.Btn("أيقونة سطح المكتب", BtnKind.Secondary, () => { var n = WshShortcutWriter.CreateDesktop(_cfg, Log); if (n == Shortcuts.Count) { _cfg.ShortcutsMade = true; _cfg.Save(); } Theme.Ask(this, n == Shortcuts.Count ? "اتعملت أيقونة «Smart Manager» على سطح المكتب — بتفتح البرنامج مباشرة لأي مستخدم.\n\nلوحة نسخة الويندوز بتتفتح من زر «⚙ لوحة نسخة الويندوز» فوق نافذة البرنامج (للمدير بس)." : "ما قدرناش نعمل الأيقونة — راجع السجل.", "اختصارات سطح المكتب", MessageBoxButtons.OK, n == Shortcuts.Count ? MessageBoxIcon.Information : MessageBoxIcon.Warning); }, 150));
        btns.Controls.Add(_bUpd = Theme.Btn("تحديث النسخة", BtnKind.Secondary, () => _ = PanelUpdateAsync(), 150));
        btns.Controls.Add(Theme.Btn("فولدر النسخ", BtnKind.Secondary, () => { try { Directory.CreateDirectory(_cfg.BackupDirR); System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo("explorer.exe", "\"" + _cfg.BackupDirR + "\"") { UseShellExecute = true }); } catch { } }, 110));
        btns.Controls.Add(Theme.Btn("خروج", BtnKind.Secondary, () => { if (Theme.Ask(this, "تقفل البرنامج خالص؟\n\nلو قفلته، المزامنة الليلية والنسخة الاحتياطية مش هيشتغلوا لحد ما تفتحه تاني.", "خروج") == DialogResult.Yes) { _quit = true; Close(); } }, 80));

        var logHead = new Label { Dock = DockStyle.Top, Height = P(24), Text = "سجل التشغيل — من غير بيانات ولا أسرار", Font = Theme.Small, ForeColor = Theme.Muted, TextAlign = ContentAlignment.MiddleLeft, BackColor = Theme.Bg };
        var logBox = new Panel { Dock = DockStyle.Fill, Padding = new Padding(1), BackColor = Theme.Line }; var logIn = new Panel { Dock = DockStyle.Fill, Padding = new Padding(P(8), P(6), P(8), P(6)), BackColor = Theme.LogBg };
        logIn.Controls.Add(_log); logBox.Controls.Add(logIn);
        body.Controls.Add(logBox); body.Controls.Add(logHead); body.Controls.Add(btns); body.Controls.Add(grid);
        Controls.Add(body);
        Controls.Add(new Label { Dock = DockStyle.Bottom, Height = P(26), Text = Theme.Copy, Font = Theme.Small, ForeColor = Theme.GoldSoft, BackColor = Theme.Navy, TextAlign = ContentAlignment.MiddleCenter, RightToLeft = RightToLeft.No });
        Controls.Add(new Header(Theme.Name, "نسخة من البرنامج على الجهاز ده — تفتح بياناتك لو النت قطع", "v" + MirrorConfig.Version));

        _tray = new NotifyIcon { Icon = Theme.TrayIcon, Text = Theme.Name, Visible = true, ContextMenuStrip = new ContextMenuStrip { RightToLeft = RightToLeft.Yes, Font = Theme.Body } };
        _tray.ContextMenuStrip.Items.Add("فتح البرنامج", null, (_, _) => RequestApp());
        // (0.4.0) اللوحة مش في قايمة «جنب الساعة»: بتتفتح من زر المدير فوق نافذة البرنامج. قبل التجهيز الأول بس بتفضل هنا
        if (!cfg.FirstRunDone) _tray.ContextMenuStrip.Items.Add("لوحة الإعداد", null, (_, _) => ShowMe());
        _tray.ContextMenuStrip.Items.Add(new ToolStripSeparator());
        _tray.ContextMenuStrip.Items.Add("خروج", null, (_, _) => { _quit = true; Close(); });
        _tray.DoubleClick += (_, _) => RequestApp();
        // (0.4.1) نسخة ويندوز أحدث: فحص بعد 30 ث ثم كل 15 دقيقة ⇒ نص الزر + بالون جنب الساعة مرة لكل رقم + شريط في الصفحة (local.js)؛ (0.5.0) ولو «تحديث تلقائي» ⇒ نفس مسار الزر من غير نوافذ لما الجهاز يفضى
        _uw = new UpdateWatch(cfg, _state, async ct => { using var up = new AppUpdater(AppContext.BaseDirectory, Log); return await up.LatestAsync(ct); }, Log) { BusyWhy = () => _upg == 1 ? "تحديث شغال بالفعل" : UpdateGate.Why(Idle()), AutoApply = async _ => { var (r, _, _, msg) = await UpdateCoreAsync(true, true); return (r, msg); } };
        _uw.Blocked += (v, why) => { void Tell() => _tray.ShowBalloonTip(10000, Theme.Name, "تعذّر التحديث التلقائي إلى " + v + " مرتين، فتوقّف لهذه النسخة. النسخة الحالية تعمل كما هي، وزر «تحديث النسخة» متاح.", ToolTipIcon.Warning); try { if (IsHandleCreated) BeginInvoke(new Action(Tell)); else Tell(); } catch { } };
        _uw.Found += v => { try { if (IsHandleCreated) BeginInvoke(new Action(() => UpdateFound(v))); } catch { } };
        _tray.BalloonTipClicked += (_, _) => { if (_state.UpdateNewer.Length > 0) ShowSafe(); };
        if (_uw.AfterUpdate(afterUpdate) is { } nv) _tray.ShowBalloonTip(6000, Theme.Name, "اتحدّث البرنامج إلى " + nv + " ✓", ToolTipIcon.Info);
        _bUpd.Text = UpdBtnText;
        _verTimer.Tick += (_, _) => { if (_online.Online && _gw != null && _online.CloudVersion.Length > 0 && UpdateService.CompareVer(_online.CloudVersion, _gw.HtmlVersion()) > 0) _ = RunUpdateAsync("إصدار جديد " + _online.CloudVersion); }; _verTimer.Start();
        _t.Tick += (_, _) => Paint2(); _t.Start(); _liveTimer.Tick += (_, _) => _ = RunLiveAsync(); _liveTimer.Start();
        Shown += (_, _) => { Paint2(); if (!FirstRun()) return; _ = StartServicesAsync(); };
        Log("البرنامج اشتغل · الإعدادات: " + cfg.Path);
    }

    public void Log(string s)
    {
        var line = DateTime.Now.ToString("HH:mm:ss") + "  " + s;
        void Add() { _log.Items.Add(line); while (_log.Items.Count > 400) _log.Items.RemoveAt(0); _log.TopIndex = _log.Items.Count - 1; }
        try { if (IsHandleCreated && InvokeRequired) BeginInvoke(new Action(Add)); else if (!IsDisposed) Add(); } catch { }
        try { var fi = new FileInfo(_logPath); if (fi.Exists && fi.Length > 2_000_000) File.Move(_logPath, _logPath + ".1", true); File.AppendAllText(_logPath, DateTime.Now.ToString("yyyy-MM-dd ") + line + Environment.NewLine); } catch { }
    }
    GatewayState State() { _online.Fill(_state); _state.PgUp = _pg.Up; _state.PostgrestUp = _pr.Up; return _state; }

    /// <summary>أول تشغيل: شاشة التجهيز. «بعدين» ⇒ البرنامج بيشتغل من غير سحابة وبتظهر تاني المرة الجاية. false = المستخدم اختار الخروج.</summary>
    bool FirstRun()
    {
        if (_cfg.FirstRunDone) return true;
        using var f = new FirstRunForm(_cfg, _sec, SaveSecrets);
        if (f.ShowDialog(this) != DialogResult.OK) { _quit = true; BeginInvoke(new Action(Close)); return false; }
        _cfg.FirstRunDone = true; _cfg.Save(); WinReg.AutoStart(_cfg.AutoStart); Log("التجهيز خلص — السحابة متضبّطة وفولدر النسخ اتحدد"); Paint2();
        return true;
    }

    /// <summary>فشل في التشغيل لازم يبان — مش سطر في السجل بس.</summary>
    void SetupFailed() { if (!_quit) Theme.Ask(this, "البرنامج ما قدرش يشغّل قاعدة البيانات على الجهاز.\n\nاقفله من «خروج» وافتحه تاني. لو اتكررت ابعت ملف mirror.log اللي جنب البرنامج للدعم (مفيش فيه بيانات ولا كلمات سر).", Text, MessageBoxButtons.OK, MessageBoxIcon.Warning); }
    int _starting;
    async Task StartServicesAsync(bool retry = true)
    {
        if (Interlocked.Exchange(ref _starting, 1) == 1) return;
        bool again = false;
        try
        {
            _bStart.Enabled = false;
            if (!_pg.Initialized)
            {
                Log("أول تشغيل: تهيئة Postgres المحلي (initdb)…");
                if (!await _pg.InitAsync(_sec.MirrorPw, Path.Combine(_cfg.BaseDir, "db", "postgresql.mirror.conf"))) { SetupFailed(); return; }
            }
            if (!_pg.Up) Npgsql.NpgsqlConnection.ClearAllPools();   // (0.3.2) اتصالات قاعدة اتقفلت قبل كده ⇒ أول أمر بعد «إيقاف ثم تشغيل» كان بيقع والبوابة ما تقومش
            if (!await _pg.StartAsync()) { SetupFailed(); return; }
            var init = new DbInit(_cfg, _sec, Log);
            if (!await init.DbExistsAsync())
            {
                Log("أول تشغيل: إنشاء القاعدة المحلية + الأدوار + الشيمات + البنية الأساسية…");
                // السحابة متضبّطة ⇒ البنية كلها من السحابة في أول مزامنة (ملفات الترحيل على قاعدة فاضية نصها بيفشل — REPLAY_NOTES)
                var cloud = CloudSync.Configured(_cfg, _sec);
                if (!await init.CreateAsync(withBase: !cloud)) { SetupFailed(); return; }
                if (!cloud) { Log("تطبيق ملفات الترحيل (supabase/NNN_*.sql) — ممكن ياخد دقايق…"); var r = await init.ApplyNewAsync(); Log($"ملفات الترحيل: {r.Ok} اتطبّق · {r.Failed} فشل (بيتعاد تلقائياً بعد المزامنة الأولى)"); }
            }
            else if (!CloudSync.Configured(_cfg, _sec)) { var r = await init.ApplyNewAsync(); if (r.Ok + r.Failed > 0) Log($"ملفات ترحيل جديدة: {r.Ok} اتطبّق · {r.Failed} فشل"); }
            await DbInit.EnsureLocalAsync(_cfg, _sec); _state.RightsKnown = await init.RightsKnownAsync();
            if (_state.LastSync.Length == 0) _state.LastSync = await init.LastSyncAsync(); _verify = await VerifyTextAsync();
            if (!await _pr.StartAsync(_sec.AuthenticatorPw, _sec.GatewaySecret)) { SetupFailed(); return; }
            if (_gw == null) { _gw = new Gateway(_cfg, _sec, State, Log, Offw.Create(_cfg, _sec, Log), this, em: Emergency.Create(_cfg, new Dpapi(), Log), opsProtector: new Dpapi()); await _gw.StartAsync(); }   // (0.3.9) أسرار عامل العمليات بـ DPAPI   // (0.3.6) الإعدادات من داخل البرنامج (IMirrorHost) + وضع الطوارئ
            _online.Start();
            if (CloudSync.Configured(_cfg, _sec) && !await init.SchemaSeededAsync())
            {
                Log("أول مزامنة: بننقل شكل القاعدة ثم أول دفعة بيانات من السحابة — ممكن تاخد كام دقيقة، سيب البرنامج مفتوح…"); Paint2();
                await RunSyncAsync(false);
                Log(await init.SchemaSeededAsync() ? "أول مزامنة خلصت ✓ — تقدر تفتح البرنامج" : "أول مزامنة ما كملتش — هتتعاد لوحدها، أو اضغط «مزامنة الآن»");
            }
            // (0.3.4) أول ما البيانات توصل: اختصارين على سطح المكتب (البرنامج · الإعدادات) — مرة واحدة، وزر في اللوحة يعيدها
            if (!_cfg.ShortcutsMade && !_quit && CloudSync.Configured(_cfg, _sec) && await init.SchemaSeededAsync()) { try { if (WshShortcutWriter.CreateDesktop(_cfg, Log) == Shortcuts.Count) { _cfg.ShortcutsMade = true; _cfg.Save(); } } catch (Exception e) { Log("اختصارات سطح المكتب: " + e.Message); } }
            // (0.4.0) جهاز متجهّز من قبل: أيقونة «إعدادات» المنفصلة تتشال (اللوحة من جوه البرنامج للمدير)
            if (_cfg.ShortcutsMade && Shortcuts.DropOldSettings(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory))) Log("أيقونة «" + Shortcuts.SettingsName + "» القديمة اتشالت — اللوحة بقت من جوه البرنامج (للمدير)");
            if (_sched == null && !_quit)
            {
                _sched = new Scheduler(_cfg, () => RunSyncAsync(false), () => RunBackupAsync(false), RunHotAsync, Log, lastBackup: LastBackupDay()) { SyncOk = () => !_syncErr };
                _sched.Start();
            }
        }
        catch (Npgsql.NpgsqlException e) when (retry && e is not Npgsql.PostgresException) { again = true; Log("الاتصال بالقاعدة اتقطع وقت التشغيل — بنحاول تاني"); }
        catch (Exception e) { Log("تشغيل الخدمات: " + e.Message); }
        finally
        {
            Interlocked.Exchange(ref _starting, 0); _bStart.Enabled = true; Paint2();
            if (!_uwStarted && !_quit) { _uwStarted = true; _uw.Start(); }   // (0.4.1) · (0.5.0) حتى لو الخدمات ما قامتش — النسخة الأحدث ممكن تكون هي الحل
            // (0.3.4) حد مستني نافذة البرنامج (أيقونة سطح المكتب): قامت ⇒ تتفتح · ما قامتش في وضع --app ⇒ الرسالة اتعرضت (SetupFailed) وبنخرج — هنا في finally لأن فشل التشغيل بيرجع من نص الدالة
            if (!again && _pendingApp && !_quit) { _pendingApp = false; CloseSplash(); if (_gw != null) OpenApp(); else if (_panelOnFail) ShowMe(); else if (_appMode) { Log("وضع التشغيل المباشر: الخدمات ما قامتش ⇒ خروج"); _quit = true; BeginInvoke(new Action(Close)); } }
        }
        if (again && !_quit) { Npgsql.NpgsqlConnection.ClearAllPools(); await Task.Delay(2000); await StartServicesAsync(false); }
    }
    /// <summary>(0.3.4) طلب فتح نافذة البرنامج (أيقونة سطح المكتب / جنب الساعة): الخدمات شغالة ⇒ فوراً، وإلا «جارٍ التشغيل…» لحد ما تقوم.</summary>
    public void RequestApp()
    {
        if (_gw != null) { OpenApp(); return; }
        _pendingApp = true;
        if (!_startMin)   // (0.5.0) راجع مصغّر بعد التحديث ⇒ من غير شاشة «جارٍ التشغيل»
        {
            if (_splash == null || _splash.IsDisposed) { _splash = new SplashForm(); _splash.Show(); }
            _splash.Say(_starting == 1 ? "جارٍ التشغيل…" : "جارٍ تشغيل الخدمات…"); _splash.Activate();
        }
        if (_starting == 0) _ = StartServicesAsync();
    }
    void CloseSplash() { try { _splash?.Close(); } catch { } _splash = null; }
    void Listen(ref EventWaitHandle? field, string name, Action act)
    {
        try { var ev = field = new EventWaitHandle(false, EventResetMode.AutoReset, name); new Thread(() => { while (true) { try { ev.WaitOne(); } catch { return; } try { if (IsHandleCreated) BeginInvoke(act); } catch { } } }) { IsBackground = true }.Start(); } catch { }
    }
    async Task StopServicesAsync()
    {
        try { _sched?.Dispose(); _sched = null; var gw = _gw; _gw = null; if (gw != null) await gw.DisposeAsync(); _pr.Stop(); await _pg.StopAsync(); Npgsql.NpgsqlConnection.ClearAllPools(); } catch (Exception e) { Log("إيقاف: " + e.Message); }
        Paint2();
    }
    DateOnly? LastBackupDay() { var f = new BackupService(_cfg, _sec, Log).LastFile(); return f != null && DateOnly.TryParseExact(Path.GetFileNameWithoutExtension(f)[4..], "yyyy-MM-dd", out var d) ? d : null; }

    void SaveSecrets() { try { _sec.Save(Path.Combine(_cfg.BaseDir, "secrets.dat"), new Dpapi()); } catch (Exception e) { Log("حفظ الأسرار: " + e.Message); } }
    /// <summary>استرجاع ملف نسخة: الأول في قاعدة جانبية ونقول فيها كام جدول وصف، وبعد الموافقة بس تبقى هي الحالية (الحالية بتفضل محفوظة).</summary>
    async Task RestoreAsync()
    {
        if (!_pg.Up) { Theme.Ask(this, "شغّل الخدمات الأول.", Text, MessageBoxButtons.OK, MessageBoxIcon.Information); return; }
        string file; using (var d = new OpenFileDialog { Title = "اختار ملف النسخة", Filter = "نسخة (smp_*.dump)|*.dump", InitialDirectory = Directory.Exists(_cfg.BackupDirR) ? _cfg.BackupDirR : "" }) { if (d.ShowDialog(this) != DialogResult.OK) return; file = d.FileName; }
        if (Interlocked.Exchange(ref _syncing, 1) == 1) { Theme.Ask(this, "المزامنة شغالة دلوقتي — استنى تخلص وجرّب تاني.", Text, MessageBoxButtons.OK, MessageBoxIcon.Information); return; }
        try
        {
            Log("الاسترجاع: بنفتح " + Path.GetFileName(file) + " ونراجعه…");
            var bs = new BackupService(_cfg, _sec, Log); var r = await bs.RestoreAsync(file);
            if (!r.Ok) { Theme.Ask(this, "الاسترجاع ما نجحش: " + r.Msg, Text, MessageBoxButtons.OK, MessageBoxIcon.Warning); return; }
            if (Theme.Ask(this, $"النسخة سليمة: {r.Tables} جدول فيهم {r.Rows:N0} صف.\n\nتستخدمها بدل البيانات اللي على الجهاز دلوقتي؟\n(ده على الجهاز ده بس — البرنامج الأونلاين ما بيتغيّرش، والبيانات الحالية بتفضل محفوظة.)", "استرجاع نسخة") != DialogResult.Yes) { Log("الاسترجاع: النسخة سليمة واتسابت من غير تبديل"); return; }
            _pr.Stop(); var (ok, msg) = await bs.SwapAsync(); await _pr.StartAsync(_sec.AuthenticatorPw, _sec.GatewaySecret);
            Theme.Ask(this, ok ? "تم — النسخة المسترجعة هي اللي شغالة دلوقتي." + (msg.Length > 0 ? "\n\n⚠ " + msg : "") : "التبديل ما نجحش والبيانات زي ما هي: " + msg, Text, MessageBoxButtons.OK, ok && msg.Length == 0 ? MessageBoxIcon.Information : MessageBoxIcon.Warning);
        }
        catch (Exception e) { Log("الاسترجاع: " + e.Message); }
        finally { Interlocked.Exchange(ref _syncing, 0); Paint2(); }
    }
    int _syncing; volatile bool _syncOk = true, _syncErr; string _verify = "";
    /// <summary>آخر فحص تطابق متسجّل ⇒ سطر على كارت «آخر مزامنة».</summary>
    async Task<string> VerifyTextAsync()
    {
        try
        {
            await using var c = new Npgsql.NpgsqlConnection(DeltaSync.Conn(_cfg, _sec)); await c.OpenAsync(); await using var cmd = new Npgsql.NpgsqlCommand("select v ->> 'bad', v ->> 'tables', v ->> 'as_of', v ->> 'missing' from mirror.state where k = 'verify'", c); await using var r = await cmd.ExecuteReaderAsync();
            if (!await r.ReadAsync()) return "";
            return r.GetString(0) == "0" ? $"✓ متطابقة مع السحابة ({r.GetString(1)} جدول) — {r.GetString(2)}" + (r.GetString(3) == "0" ? "" : $" · {r.GetString(3)} جدول مش موجود هنا") : $"⚠ {r.GetString(0)} جدول مختلف — اضغط «فحص التطابق»";
        }
        catch { return ""; }
    }
    /// <summary>زر «فحص التطابق»: عدد صفوف كل جدول هنا مقابل آخر نسخة ليلية على السحابة، وإصلاح المختلف بس.</summary>
    async Task RunCheckAsync()
    {
        if (!CloudSync.Configured(_cfg, _sec) || !_pg.Up) { Theme.Ask(this, "شغّل الخدمات واكتب بيانات السحابة في الإعدادات الأول.", "فحص التطابق", MessageBoxButtons.OK, MessageBoxIcon.Information); return; }
        if (!_online.Online && !await _online.CheckAsync()) { Theme.Ask(this, "الفحص محتاج نت.", "فحص التطابق", MessageBoxButtons.OK, MessageBoxIcon.Information); return; }
        if (Interlocked.Exchange(ref _syncing, 1) == 1) { Theme.Ask(this, "المزامنة شغالة دلوقتي — استنى تخلص وجرّب تاني.", "فحص التطابق", MessageBoxButtons.OK, MessageBoxIcon.Information); return; }
        try
        {
            Log("فحص التطابق: بنعدّ الجداول…"); var cs = new CloudSync(_cfg, _sec, Log); var r = await cs.CheckAsync(SaveSecrets);
            if (r == null) { Theme.Ask(this, "السحابة ما ردّتش بالأعداد — جرّب بعد شوية.", "فحص التطابق", MessageBoxButtons.OK, MessageBoxIcon.Warning); return; }
            if (r.Bad.Count == 0) { Theme.Ask(this, Same(r), "فحص التطابق", MessageBoxButtons.OK, MessageBoxIcon.Information); return; }
            if (r.Stale) { Theme.Ask(this, $"الجهاز لسه ما وصلش لنسخة {r.AsOf}.\n\nاضغط «مزامنة الآن» الأول، وبعدها افحص تاني.", "فحص التطابق", MessageBoxButtons.OK, MessageBoxIcon.Warning); return; }
            var list = string.Join("\n", r.Bad.Take(12).Select(b => $"• {b.Table}: هنا {Math.Max(0, b.Local):N0} — السحابة {b.Cloud:N0}")) + (r.Bad.Count > 12 ? $"\n… و{r.Bad.Count - 12} كمان" : "");
            if (Theme.Ask(this, $"{r.Tables - r.Bad.Count} جدول متطابق، و{r.Bad.Count} مختلف:\n\n{list}\n\nتصلّح المختلف دلوقتي؟", "فحص التطابق") != DialogResult.Yes) return;
            var r2 = await cs.RepairAsync(r.Bad, SaveSecrets);
            Theme.Ask(this, r2 != null && r2.Bad.Count == 0 ? "اتصلّح. " + Same(r2) : "لسه فيه اختلاف — ابعت ملف mirror.log للدعم.", "فحص التطابق", MessageBoxButtons.OK, r2 != null && r2.Bad.Count == 0 ? MessageBoxIcon.Information : MessageBoxIcon.Warning);
        }
        catch (Exception e) { Log("فحص التطابق: " + e.Message); if (!_quit) Theme.Ask(this, "الفحص ما كملش: " + e.Message, "فحص التطابق", MessageBoxButtons.OK, MessageBoxIcon.Warning); }
        finally { _verify = await VerifyTextAsync(); Interlocked.Exchange(ref _syncing, 0); Paint2(); }
        static string Same(CloudSync.Check c) => $"كل حاجة متطابقة ✓\n\n{c.Tables} جدول · {c.Rows:N0} صف — زي السحابة {c.AsOf}." + (c.Missing.Count == 0 ? "" : $"\n\nو{c.Missing.Count} جدول مش موجود على الجهاز: " + string.Join("، ", c.Missing.Take(8)));
    }
    async Task RunSyncAsync(bool manual)
    {
        for (int i = 0; _living && i < 120; i++) await Task.Delay(1000);   // دورة تحديث الدقيقة شغالة ⇒ نستناها (المزامنة ما تتفوّتش)
        if (Interlocked.Exchange(ref _syncing, 1) == 1) { if (manual) Log("المزامنة شغّالة بالفعل"); return; }
        try
        {
            if (CloudSync.Configured(_cfg, _sec))
            {
                // المرحلة 2: السحابة عبر mirror_pull — مخطط (أول مرة) ⇒ بذرة بميزانية ⇒ فرق الأيام
                if (!_online.Online && !await _online.CheckAsync()) { Log(manual ? "المزامنة: أوفلاين دلوقتي — هتتعمل أول ما النت يرجع" : "المزامنة الليلية: أوفلاين — اتأجّلت"); return; }
                _syncOk = false; _syncErr = true; var cs = new CloudSync(_cfg, _sec, Log);
                var r = await cs.RunAsync(SaveSecrets, seedBudget: manual ? _cfg.SeedRowsPerRun * 3 : null, cloudVer: _online.CloudVersion);
                for (int i = 0; manual && i < 3 && r.Error == null && r.SeedTablesLeft > 0 && !_quit; i++) { await Task.Delay(5000); r = await cs.RunAsync(SaveSecrets, cloudVer: _online.CloudVersion); }   // (0.2.5) الزر اليدوي بيكمّل لحد 3 جولات — التلقائي بميزانية ليلة واحدة علشان حصة الخروج
                _syncErr = r.Error != null; _syncOk = r.Error == null && r.SeedTablesLeft == 0; _verify = await VerifyTextAsync();
                if (_syncOk) { _state.LastSync = Scheduler.NowCairo().ToString("yyyy-MM-dd HH:mm"); var di = new DbInit(_cfg, _sec, Log); await di.MarkSyncAsync(_state.LastSync); _state.RightsKnown = await di.RightsKnownAsync(); Log($"المزامنة ✓ بذرة {r.SeedRows} صف · {r.Days} يوم فرق · {r.Calls} نداء" + (r.SeedTablesLeft > 0 ? $" · {r.SeedTablesLeft} جدول لسه" : "") + (r.Schema != null ? $" · مخطط: {r.Schema.Changed} متغيّر/{r.Schema.Failed} فشل" : "")); if (r.Schema != null) { _state.SqlFailed = r.Schema.Failed; _state.UpdateNote = r.Schema.Failed > 0 ? "مخطط: " + string.Join(" · ", r.Schema.Failures.Take(2)) : _state.UpdateNote; } if (_cfg.BackupAfterSync && !manual) _ = RunBackupAsync(false); _ = RunUpdateAsync("بعد المزامنة"); }
                else { try { _state.RightsKnown = await new DbInit(_cfg, _sec, Log).RightsKnownAsync(); } catch { } if (manual && !_quit) Theme.Ask(this, r.Error ?? "لسه فيه بيانات ما اتنقلتش — اضغط «مزامنة الآن» تاني، أو سيبها تكمل لوحدها بالليل.", "المزامنة", MessageBoxButtons.OK, MessageBoxIcon.Warning); }
                return;
            }
            await RunFileSyncAsync(manual);
        }
        finally { Interlocked.Exchange(ref _syncing, 0); Paint2(); }
    }
    int _updating;
    // (0.3.0) التحديث كل دقيقة: الإيقاع والسقف في LivePace، والمزامنة/الاسترجاع شغالين ⇒ الدورة تتأجّل
    volatile bool _living; LivePace? _pace; string _liveNote = ""; readonly System.Windows.Forms.Timer _liveTimer = new() { Interval = 20000 };
    async Task RunLiveAsync()
    {
        if (!_cfg.LiveRefresh) return; if (_pace == null) { if (!_pg.Up) return; var np = new LivePace(_cfg); try { await np.LoadAsync(DeltaSync.Conn(_cfg, _sec)); } catch { return; } _pace ??= np; }   // القاعدة لسه بتتجهّز ⇒ الدقة الجاية
        var now = Scheduler.NowCairo(); if (_quit || !_pg.Up || !_online.Online || !CloudSync.Configured(_cfg, _sec) || !_pace.Due(now) || Interlocked.Exchange(ref _syncing, 1) == 1) return;
        _living = true; bool ok = false; var cs = new CloudSync(_cfg, _sec, Log);
        try
        {
            var (r, _) = await Task.Run(() => cs.LiveAsync(SaveSecrets)); ok = r.St is "same" or "ok";
            if (r.Tables > 0) Log($"تحديث: {r.Puts} صف في {r.Tables} جدول" + (r.Dels > 0 ? $" · {r.Dels} اتحذف" : ""));
            _liveNote = ok ? (_pace.Capped ? "وصلنا لسقف التحديث النهاردة — كل 15 دقيقة" : "") : "";
        }
        catch (Exception e) { Log("تحديث كل دقيقة: " + e.Message); }
        finally { _pace.Done(Scheduler.NowCairo(), ok, cs.LiveBytes); try { if (cs.LiveBytes > 0) await _pace.SaveAsync(DeltaSync.Conn(_cfg, _sec)); } catch { } Interlocked.Exchange(ref _syncing, 0); _living = false; Paint2(); }
    }
    /// <summary>سطر «آخر تحديث» على الكارت — فاضي لو التحديث المستمر لسه ما اشتغلش من السحابة.</summary>
    string LiveText()
    {
        if (_pace?.LastOk is not DateTime at) return "";
        var s = (int)Math.Max(0, (Scheduler.NowCairo() - at).TotalSeconds); return "آخر تحديث من " + (s < 90 ? s + " ثانية" : s / 60 + " دقيقة") + (_liveNote.Length > 0 ? " · " + _liveNote : "");
    }
    /// <summary>التطابق التلقائي: بعد المزامنة الليلية وعند اكتشاف إصدار سحابي جديد — واجهة + ملفات SQL (الفشل يظهر في بطاقة البوابة والسجل).</summary>
    async Task RunUpdateAsync(string why)
    {
        if (_cfg.CloudUrl.Length == 0 || !_online.Online || Interlocked.Exchange(ref _updating, 1) == 1) return;
        try
        {
            using var up = new UpdateService(_cfg, Log, DeltaSync.Conn(_cfg, _sec));
            var r = await up.RunAsync(new DbInit(_cfg, _sec, Log), _online.CloudVersion);
            var (nf, files) = await UpdateService.FailedMigrationsAsync(DeltaSync.Conn(_cfg, _sec));
            _state.SqlFailed = Math.Max(nf, _state.SqlFailed); _state.UpdateNote = (r.HtmlChanged ? "الواجهة ⇒ " + r.HtmlVer + " · " : "") + (r.SqlAdded > 0 ? $"SQL يدوي {r.SqlAdded} (✓{r.SqlOk} ✖{r.SqlFailed}) · " : "") + r.Note;
            if (nf > 0) Log($"⚠ {nf} ملف ترحيل فاشل في القاعدة المحلية: " + string.Join(" · ", files.Take(3)) + (nf > 3 ? " …" : ""));
            if (r.HtmlChanged && _appWin != null && !_appWin.IsDisposed) Log("الواجهة المحلية اتحدّثت — اقفل نافذة البرنامج وافتحها تاني علشان تاخد الإصدار الجديد");
        }
        catch (Exception e) { Log("التحديث التلقائي (" + why + "): " + e.Message); }
        finally { Interlocked.Exchange(ref _updating, 0); Paint2(); }
    }
    async Task RunHotAsync()
    {
        if (!CloudSync.Configured(_cfg, _sec) || !_online.Online || _syncing == 1) return;
        try { await new CloudSync(_cfg, _sec, Log).HotAsync(SaveSecrets); } catch (Exception e) { Log("تحديث ساخن: " + e.Message); }
    }
    async Task RunFileSyncAsync(bool manual)
    {
        // بديل بدون سحابة: ملفات delta_*.json في data\delta (شكل bak.delta) — للاختبار أو نسخة اتسحبت باليد
        var dir = Path.Combine(_cfg.BaseDir, "data", "delta");
        if (!Directory.Exists(dir) || Directory.GetFiles(dir, "delta_*.json").Length == 0) { Log(manual ? "المزامنة: اكتب مستخدم المزامنة وكلمة سره في الإعدادات (أو حط ملفات delta في data\\delta)" : "المزامنة الليلية: مفيش مصدر — اتعدّت"); return; }
        try
        {
            var ds = new DeltaSync(DeltaSync.Conn(_cfg, _sec), _cfg.ExcludeTables, Log);
            var res = await ds.CatchUpAsync(new FileDeltaSource(dir), DateOnly.FromDateTime(Scheduler.NowCairo()));
            if (res.Count > 0) { _state.LastSync = res[^1].day.ToString("yyyy-MM-dd"); Log($"المزامنة: {res.Count} يوم اتطبّق — آخر يوم {_state.LastSync}"); }
        }
        catch (Exception e) { Log("المزامنة فشلت: " + e.Message); }
    }
    async Task RunBackupAsync(bool manual)
    {
        var (ok, msg) = await new BackupService(_cfg, _sec, Log).RunAsync(force: manual);
        if (ok) _state.LastBackup = DateTime.Now.ToString("yyyy-MM-dd HH:mm");
        if (manual && !ok && !_quit) Theme.Ask(this, msg, "النسخة الاحتياطية", MessageBoxButtons.OK, MessageBoxIcon.Warning);
        Paint2();
    }
    void OpenApp()
    {
        if (_gw == null) { if (!_appMode) Theme.Ask(this, "الخدمات لسه ما اشتغلتش — استنى شوية أو اضغط «تشغيل الخدمات».", Text, MessageBoxButtons.OK, MessageBoxIcon.Information); return; }
        CloseSplash();
        if (_appWin == null || _appWin.IsDisposed) { _appWin = new AppWindow(_cfg, _online, () => _gw?.HasPapers == true, ShowMe, () => _state.UpdateNewer); if (_startMin) _appWin.WindowState = FormWindowState.Minimized; _startMin = false; _appWin.Show(); } else { if (_appWin.WindowState == FormWindowState.Minimized) _appWin.WindowState = FormWindowState.Maximized; _appWin.Activate(); }
    }
    /// <summary>(0.4.5) طلب اللوحة من بره البرنامج: الخدمات شغالة ⇒ نافذة البرنامج بكلمة السر (والمدير يفتح اللوحة منها) · غير كده ⇒ اللوحة نفسها للإصلاح.</summary>
    void ShowSafe() { if (_gw != null && _cfg.FirstRunDone) RequestApp(); else ShowMe(); }
    public void ShowMe() { _shownOnce = true; Show(); WindowState = FormWindowState.Normal; Activate(); }
    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        if (!_quit && e.CloseReason == CloseReason.UserClosing) { e.Cancel = true; Hide(); _tray.ShowBalloonTip(3000, Theme.Name, "البرنامج لسه شغال جنب الساعة — المزامنة الليلية والنسخة اليومية بيشتغلوا من هنا.", ToolTipIcon.Info); return; }
        _quit = true; _t.Stop(); _verTimer.Stop(); _tray.Visible = false; try { _appWin?.Close(); } catch { } try { _render?.Dispose(); } catch { } CloseSplash(); Hide(); _online.Dispose(); _uw.Dispose();
        // على خيط تاني: الانتظار على خيط النافذة نفسه كان بيقفل على بعضه (deadlock) ⇒ postgres كان بيفضل شغال بعد الخروج
        try { Task.Run(StopServicesAsync).Wait(45000); } catch { }
        base.OnFormClosing(e);
    }
    protected override void SetVisibleCore(bool value)
    {
        if (_startHidden && !_shownOnce && value) { if (!IsHandleCreated) CreateHandle(); value = false; BeginInvoke(new Action(() => { Paint2(); if (_appMode) RequestApp(); else _ = StartServicesAsync(); })); }
        base.SetVisibleCore(value);
    }
    // ── (0.4.0) تحديث النسخة: AppUpdate.cs بينزّل ويطابق ويبدّل؛ هنا إيقاف الخدمات وإعادة الفتح ──
    int _upg;
    async Task<(bool ok, bool newer, string msg)> AppUpdateAsync(bool apply) { var (_, ok, newer, msg) = await UpdateCoreAsync(apply, false); return (ok, newer, msg); }
    [System.Runtime.InteropServices.StructLayout(System.Runtime.InteropServices.LayoutKind.Sequential)] struct LastInput { public uint Size, Time; }
    [System.Runtime.InteropServices.DllImport("user32.dll")] static extern bool GetLastInputInfo(ref LastInput i);
    /// <summary>(0.5.0) حالة الجهاز لـ UpdateGate. own = إحنا اللي ماسكين _syncing/_starting (لحظة التبديل).</summary>
    IdleState Idle(bool own = false)
    {
        var now = DateTime.UtcNow; var li = new LastInput { Size = 8 }; DateTime? input = GetLastInputInfo(ref li) ? now.AddMilliseconds(-(double)unchecked((uint)Environment.TickCount - li.Time)) : null;
        return (_gw?.Idle(now) ?? new IdleState { Utc = now }) with { Cairo = Scheduler.NowCairo(), Host = (!own && (_syncing == 1 || _starting == 1)) || _updating == 1 || _sched?.Busy == true, Backup = BackupService.Running, InputAt = input, Window = Visible || _appWin is { IsDisposed: false } };
    }
    async Task<(AutoResult r, bool ok, bool newer, string msg)> UpdateCoreAsync(bool apply, bool auto)
    {
        if (Interlocked.Exchange(ref _upg, 1) == 1) return (AutoResult.Busy, false, false, "التحديث شغّال بالفعل — تابع السجل.");
        bool go = false;
        try
        {
            var up = new AppUpdater(AppContext.BaseDirectory, Log); var (rel, err) = await up.LatestAsync(); if (rel == null) { up.Dispose(); return (AutoResult.Retry, false, false, err); }
            _uw.Record(UpdateWatch.Newer(rel)); try { BeginInvoke(new Action(() => _bUpd.Text = UpdBtnText)); } catch { }   // (0.4.1) الفحص من الزر/الصفحة بيحدّث الحالة برضه
            if (!AppUpdater.Newer(rel)) { up.Dispose(); return (AutoResult.Retry, true, false, "النسخة الحالية " + MirrorConfig.Version + " هي الأحدث ✓"); }
            if (!apply) { up.Dispose(); return (AutoResult.Retry, true, true, "متاح إصدار " + rel.Ver + " (الحالي " + MirrorConfig.Version + ") — حجم التنزيل " + rel.Size / 1048576 + " م.ب."); }
            // المزامنة شغالة؟ التنزيل ما بيتعارضش معاها، والتبديل (تحت) بيستناها تخلص
            Log("تحديث النسخة: بننزّل " + rel.Ver + "…");
            var why = await Task.Run(() => up.DownloadAsync(rel, _cfg.DataDirR, pc => { if (pc % 10 == 0) { Log("تحديث النسخة: " + pc + "%"); } try { BeginInvoke(new Action(() => _bUpd.Text = "تحديث " + pc + "%")); } catch { } }));
            if (why != null) { up.Dispose(); if (!auto && !up.NetFail) _uw.Fail(rel.Ver, why); return (up.NetFail ? AutoResult.Retry : AutoResult.Failed, false, true, why); }
            if (auto && UpdateGate.Why(Idle()) is { } busy) { up.Dispose(); return (AutoResult.Busy, false, true, busy); }   // (0.5.0) حد رجع على الجهاز وقت التنزيل — الملفات متجهّزة ومش هتتنزّل تاني
            BeginInvoke(new Action(() => _ = SwapAndRestartAsync(up, rel.Ver, auto))); go = true;
            return (AutoResult.Started, true, true, "نزل إصدار " + rel.Ver + " واكتملت مطابقته. سيُغلق البرنامج ويُفتح تلقائياً خلال دقيقة، وبيانات الجهاز وإعداداته كما هي.");
        }
        catch (Exception e) { Log("تحديث النسخة: " + e.Message); return (AutoResult.Failed, false, false, "تعذّر التحديث: " + e.Message); }
        finally { if (!go) { Interlocked.Exchange(ref _upg, 0); try { BeginInvoke(new Action(() => _bUpd.Text = UpdBtnText)); } catch { } } }
    }
    /// <summary>auto (0.5.0): من غير نوافذ ⇒ انشغال = تأجيل، وفشل = سطر في السجل وعدّاد (UpdateWatch.Fail).</summary>
    async Task SwapAndRestartAsync(AppUpdater up, string ver, bool auto)
    {
        using (up)
        {
            await Task.Delay(1500);   // الرد يوصل للصفحة الأول
            bool got = false, said = false;
            for (int i = 0; i < (auto ? 60 : 1800) && !_quit; i++)   // لحد نص ساعة: مزامنة/نسخة احتياطية/تشغيل خدمات ⇒ نستنى دورنا
            {
                if (Interlocked.Exchange(ref _syncing, 1) == 0) { if (Interlocked.Exchange(ref _starting, 1) == 0) { got = true; break; } Interlocked.Exchange(ref _syncing, 0); }
                if (!said) { said = true; Log("تحديث النسخة: مستنيين العملية الشغالة تخلص…"); } await Task.Delay(1000);
            }
            if (!got) { Interlocked.Exchange(ref _upg, 0); _uw.Postpone(); if (_quit) return; Log("تحديث النسخة: العملية الشغالة طوّلت — اتأجّل"); _bUpd.Text = UpdBtnText; if (!auto) Theme.Ask(this, "البرنامج مشغول بعملية طويلة، والتحديث اتأجّل. جرّب تاني بعد شوية.", "تحديث النسخة", MessageBoxButtons.OK, MessageBoxIcon.Information); return; }
            if (auto)   // (0.5.0) العمال يقفوا عن أخد شغل جديد، وبعدها آخر فحص ⇒ مفيش تحويل بنك أو طلب ضرائب يتقطع في النص
            {
                var gw = _gw; string? why = null; try { why = gw == null || await gw.HoldWorkersAsync(TimeSpan.FromSeconds(40)) ? UpdateGate.Why(Idle(own: true)) : "مهمة شغالة"; } catch (Exception e) { why = e.Message; }
                if (why != null || _quit) { gw?.ReleaseWorkers(); Interlocked.Exchange(ref _syncing, 0); Interlocked.Exchange(ref _starting, 0); Interlocked.Exchange(ref _upg, 0); _uw.Postpone(); if (_quit) return; Log("التحديث التلقائي اتأجّل: " + why); _bUpd.Text = UpdBtnText; return; }
            }
            var exe = Path.Combine(AppContext.BaseDirectory, "SmartManagerMirror.exe"); bool app = _appWin is { IsDisposed: false }, shown = Visible || app, min = shown && (!app || _appWin!.WindowState == FormWindowState.Minimized) && (!Visible || WindowState == FormWindowState.Minimized); string? err;
            try { Log("تحديث النسخة: بنقفل الخدمات ونبدّل لـ " + ver + "…"); try { _appWin?.Close(); } catch { } try { _render?.Dispose(); _render = null; } catch { } await StopServicesAsync(); await Task.Delay(800); _uw.MarkPending(ver); err = await Task.Run(() => up.Swap()); }
            catch (Exception e) { err = e.Message; Log("تحديث النسخة: " + e.Message); }
            if (err == null)
            {
                try
                {
                    // (0.5.0) النسخة الجديدة بتستنى القديمة تقفل (WaitPid: لحد 90 ث) ⇒ لو قفلت هي الأول يبقى وقعت فور فتحها
                    using var np = System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(exe, LaunchArgs.Relaunch(shown, min) + " " + AppUpdater.AfterSwitch + " " + Environment.ProcessId) { WorkingDirectory = AppContext.BaseDirectory, UseShellExecute = false }) ?? throw new InvalidOperationException("ما اتفتحتش");
                    bool died = false; using (var w = new CancellationTokenSource(TimeSpan.FromSeconds(8))) try { await np.WaitForExitAsync(w.Token); died = true; } catch { }
                    if (died) err = "النسخة الجديدة أغلقت فور فتحها (رمز " + np.ExitCode + ")";
                }
                catch (Exception e) { err = "النسخة الجديدة لم تُفتح: " + e.Message; }
                if (err == null) { Log("تحديث النسخة: اتبدّلت ✓ — بنفتح " + ver); _quit = true; Close(); return; }   // بره الـtry: خطأ وقت القفل ما يرجّعش نسخة شغالة
                var bad = await Task.Run(() => up.Undo()); err += bad == 0 ? " — وعادت النسخة السابقة كما هي." : " — و" + bad + " عنصر في update\\old يحتاج إعادة يدوية.";
            }
            Interlocked.Exchange(ref _syncing, 0); Interlocked.Exchange(ref _starting, 0); if (_quit) return;
            Interlocked.Exchange(ref _upg, 0); _uw.Fail(ver, err); _bUpd.Text = UpdBtnText; await StartServicesAsync();
            if (!auto) Theme.Ask(this, err, "تحديث النسخة", MessageBoxButtons.OK, MessageBoxIcon.Warning); else if (app && _gw != null && !_quit) { _startMin = min; OpenApp(); }   // النافذة كانت مفتوحة ⇒ ترجع
        }
    }
    /// <summary>(0.4.1) نص الزر: «تحديث النسخة (0.4.1 متاحة)» لما الفحص يلاقي أحدث.</summary>
    string UpdBtnText => _state.UpdateNewer.Length > 0 ? "تحديث النسخة (" + _state.UpdateNewer + " متاحة)" : "تحديث النسخة";
    /// <summary>(0.4.1) الفحص لقى أحدث: نص الزر دايماً، وبالون جنب الساعة مرة واحدة لكل رقم (UpdateNotified في mirror.json).</summary>
    void UpdateFound(string v)
    {
        if (_upg == 0) _bUpd.Text = UpdBtnText;
        if (_cfg.UpdateNotified == v) return; _cfg.UpdateNotified = v; _cfg.SaveUpdate();
        _tray.ShowBalloonTip(8000, Theme.Name, "نسخة ويندوز جديدة " + v + " متاحة — " + (_cfg.AutoUpdate && !_uw.IsBlocked(v) ? "هتتنزّل وتتبدّل لوحدها أول ما الجهاز يفضى." : "اضغط هنا لفتح اللوحة ثم «تحديث النسخة»، أو من البرنامج: الإعدادات ← نسخة الجهاز."), ToolTipIcon.Info);
    }
    async Task PanelUpdateAsync()
    {
        _bUpd.Enabled = false;
        try
        {
            var (ok, newer, msg) = await AppUpdateAsync(false);
            if (!ok || !newer) { Theme.Ask(this, msg, "تحديث النسخة", MessageBoxButtons.OK, ok ? MessageBoxIcon.Information : MessageBoxIcon.Warning); return; }
            if (Theme.Ask(this, msg + "\n\nالبرنامج هيقفل ويفتح لوحده بعد التنزيل. بيانات الجهاز والإعدادات والنسخ الاحتياطية ما بتتلمسش.\n\nتحدّث دلوقتي؟", "تحديث النسخة") != DialogResult.Yes) return;
            (ok, _, msg) = await AppUpdateAsync(true); if (!ok) Theme.Ask(this, msg, "تحديث النسخة", MessageBoxButtons.OK, MessageBoxIcon.Warning);
        }
        finally { _bUpd.Enabled = true; }
    }
    void IMirrorHost.ShowPanel() { try { BeginInvoke(new Action(ShowMe)); } catch { } }
    Task<(bool ok, bool newer, string msg)> IMirrorHost.AppUpdateAsync(bool apply) => AppUpdateAsync(apply);
    // ── (0.3.6) IMirrorHost: نفس الزراير بس من صفحة الإعدادات جوه البرنامج (Admin.cs بيتحقق من المدير قبل ما يوصل هنا) ──
    void IMirrorHost.SyncNow() => _ = RunSyncAsync(true);
    Task<(bool ok, string msg)> IMirrorHost.BackupNowAsync() => new BackupService(_cfg, _sec, Log).RunAsync(force: true).ContinueWith(t => { if (t.Result.ok) _state.LastBackup = DateTime.Now.ToString("yyyy-MM-dd HH:mm"); Paint2(); return t.Result; });
    async Task<string?> IMirrorHost.CheckAsync()
    {
        if (!CloudSync.Configured(_cfg, _sec) || !_pg.Up || (!_online.Online && !await _online.CheckAsync()) || Interlocked.Exchange(ref _syncing, 1) == 1) return null;
        try { var r = await new CloudSync(_cfg, _sec, Log).CheckAsync(SaveSecrets); if (r == null) return "لم تردّ السحابة بالأعداد — حاول بعد قليل."; if (r.Stale) return $"الجهاز لم يصل بعد إلى نسخة {r.AsOf} — نفّذ «مزامنة الآن» أولاً."; return r.Bad.Count == 0 ? $"كل الجداول متطابقة ✓ ({r.Tables} جدول · {r.Rows:N0} صف — كما في السحابة {r.AsOf})" : $"⚠ {r.Bad.Count} جدول مختلف من {r.Tables}: " + string.Join("، ", r.Bad.Take(8).Select(b => b.Table)) + " — افتح «فحص التطابق» من لوحة الحالة للإصلاح."; }
        catch (Exception e) { Log("فحص التطابق: " + e.Message); return "لم يكتمل الفحص: " + e.Message; }
        finally { _verify = await VerifyTextAsync(); Interlocked.Exchange(ref _syncing, 0); Paint2(); }
    }
    void IMirrorHost.RestartServices() => _ = Task.Run(async () => { await Task.Delay(400); await StopServicesAsync(); await StartServicesAsync(); });
    int IMirrorHost.CreateShortcuts() { int n = 0; Invoke(new Action(() => n = WshShortcutWriter.CreateDesktop(_cfg, Log))); return n; }
    void IMirrorHost.SetAutoStart(bool on) => WinReg.AutoStart(on);
    bool IMirrorHost.AutoStartOn => WinReg.AutoStartOn;
    void IMirrorHost.SaveSecrets() => SaveSecrets();
    bool IMirrorHost.Busy => _syncing == 1;
    // (0.3.7) التحويل المحلي: Render.cs (البوابة) بيسلسل ويحدّد المهلة؛ هنا WebView2 المخفي على خيط الواجهة
    bool IMirrorHost.CanRender => _canRender;
    Task<byte[]?> IMirrorHost.RenderAsync(RenderJob job, string docUrl, CancellationToken ct) { lock (_rlk) _render ??= new RenderEngine(_cfg, this, Log); return _render.RenderAsync(job, docUrl, ct); }
    async Task<BackupService.RestoreInfo> IMirrorHost.RestorePreviewAsync(string file)
    {
        if (!_pg.Up) return new(false, "شغّل الخدمات أولاً.", 0, 0);
        if (Interlocked.Exchange(ref _syncing, 1) == 1) return new(false, "المزامنة تعمل الآن.", 0, 0);
        try { Log("الاسترجاع: بنفتح " + Path.GetFileName(file) + " ونراجعه…"); return await new BackupService(_cfg, _sec, Log).RestoreAsync(file); } finally { Interlocked.Exchange(ref _syncing, 0); }
    }
    async Task<(bool ok, string msg)> IMirrorHost.RestoreApplyAsync()
    {
        if (Interlocked.Exchange(ref _syncing, 1) == 1) return (false, "المزامنة تعمل الآن.");
        try { _pr.Stop(); var r = await new BackupService(_cfg, _sec, Log).SwapAsync(); await _pr.StartAsync(_sec.AuthenticatorPw, _sec.GatewaySecret); return r; } finally { Interlocked.Exchange(ref _syncing, 0); Paint2(); }
    }
    void Paint2()
    {
        if (IsDisposed || Disposing) return;
        if (InvokeRequired) { try { BeginInvoke(new Action(Paint2)); } catch { } return; }
        _cPg.Set(_pg.Up ? St.Ok : _pg.Initialized ? St.Err : St.Warn, _pg.Up ? "شغالة" : _pg.Initialized ? "واقفة" : "لسه ما اتهيّأتش", "محفوظة جنب البرنامج في فولدر data · منفذ " + _cfg.PgPort);
        _cPr.Set(_pr.Up ? St.Ok : St.Off, _pr.Up ? "شغال" : "واقف", "بتوصّل الشاشة بالبيانات · منفذ " + _cfg.PostgrestPort);
        _cGw.Set(_gw == null ? St.Off : !_state.RightsKnown || _state.SqlFailed > 0 ? St.Warn : St.Ok, _gw != null ? (!_state.RightsKnown ? "شغالة · الشاشات مقفولة (صلاحياتها لسه ما وصلتش من السحابة)" : _state.SqlFailed > 0 ? $"شغالة · {_state.SqlFailed} عنصر مخطط/SQL فاشل" : "شغالة") : "واقفة",
            _cfg.LocalUrl + (_gw != null && _gw.HtmlVersion().Length > 0 ? " · واجهة " + _gw.HtmlVersion() : "") + (_online.CloudVersion.Length > 0 ? " · السحابة " + _online.CloudVersion : "") + (_state.UpdateNote.Length > 0 ? " · " + _state.UpdateNote : ""));
        // (0.3.5) الكارت بيفرّق: متصل · السحابة مش بترد (النت شغال) · مفيش إنترنت · لسه بنفحص
        var ns = _online.State;
        _cNet.Set(_cfg.CloudUrl.Length == 0 ? St.Warn : ns == NetState.Ok ? St.Ok : ns == NetState.CloudDown ? St.Warn : ns == NetState.NoInternet ? St.Err : St.Busy,
            _cfg.CloudUrl.Length == 0 ? "مش متضبّطة" : ns == NetState.Ok ? "متصل" : ns == NetState.CloudDown ? "السحابة مش بترد" : ns == NetState.NoInternet ? "مفيش إنترنت" : "بنفحص…",
            _cfg.CloudUrl.Length == 0 ? "افتح «الإعدادات» واكتب رابط البرنامج" : ns == NetState.Ok ? (_cfg.LiveRefresh ? "نسخة الجهاز بتتحدّث كل دقيقة" : "نسخة الجهاز بتتحدّث كل ليلة") + (_online.CloudVersion.Length > 0 ? " · إصدار السحابة " + _online.CloudVersion : "")
            : ns == NetState.Unset ? "أول فحص للسحابة لسه ما خلصش" : (ns == NetState.CloudDown ? "النت شغال لكن السحابة/قاعدتها مش بترد" + (_online.Why.Length > 0 ? " (" + _online.Why + ")" : "") + " · " : "") + (_cfg.OfflineWrites ? "التسجيل متاح على الجهاز ويُرفع عند عودة السحابة" : "عرض بس من بيانات الجهاز لحد ما السحابة ترجع") + " — بنرجع تلقائياً");
        _cSync.Set(_state.LastSync.Length > 0 ? St.Ok : St.Warn, _state.LastSync.Length > 0 ? "حتى " + _state.LastSync : "لسه", _verify.Length > 0 || LiveText().Length > 0 ? string.Join(" · ", new[] { LiveText(), _verify }.Where(x => x.Length > 0)) : "لوحدها كل ليلة الساعة " + _cfg.SyncTime + "، أو أول ما تفتح الجهاز");
        var lb = LastBackupDay();
        _cBk.Set(lb == null ? St.Warn : lb == DateOnly.FromDateTime(DateTime.Now) ? St.Ok : St.Warn, lb?.ToString("yyyy-MM-dd") ?? "لسه مفيش", _cfg.BackupDirR);
        var fl = _gw?.Files; _cFl.Set(fl == null || !_cfg.FilesSync ? St.Off : fl.Running ? St.Busy : fl.Serving ? St.Ok : St.Warn, fl == null ? "الخدمات متوقفة" : !_cfg.FilesSync ? "موقوفة" : fl.Running ? "جارٍ التنزيل" : fl.Serving ? "تُفتح من الجهاز دون اتصال" : "لم تُنزَّل بعد", fl?.Line() ?? "");   // (0.4.3)
        _bStop.Enabled = _gw != null || _pg.Up; _bOpen.Enabled = _gw != null;
    }
}

/// <summary>نافذة البرنامج نفسه: WebView2 على البوابة المحلية (السحابة مش بترد / مفيش نت) أو على رابط السحابة (ok) حسب Mode — مع شريط حالة فوق.
/// (0.3.5) التحويل تلقائي في الاتجاهين مع تغيّر حالة OnlineMonitor (ok ⇄ cloud_down/no_internet)؛ الضغط على الشريط خيار يدوي تاني (محاولة فورية / مراجعة الأوراق).</summary>
sealed class AppWindow : Form
{
    readonly MirrorConfig _cfg; readonly OnlineMonitor _online; readonly WebView2 _web = new() { Dock = DockStyle.Fill }; readonly Label _bar; bool _onCloud, _review, _checking; readonly Func<bool> _papers; readonly System.Windows.Forms.Timer _t = new() { Interval = 5000 };
    readonly Action<NetState> _onState;
    readonly Button _panel; readonly Label _ver; readonly Func<string> _newer; readonly System.Windows.Forms.Timer _adm = new() { Interval = 3000 };
    public AppWindow(MirrorConfig cfg, OnlineMonitor online, Func<bool> papers, Action showPanel, Func<string> newer)
    {
        _papers = papers; _newer = newer; _cfg = cfg; _online = online; Theme.Rtl(this); int P(int v) => Theme.P(v);
        Text = "Smart Manager Pro — " + Theme.Name; ClientSize = Theme.Fit(1280, 820); WindowState = FormWindowState.Maximized;
        _bar = new Label { Dock = DockStyle.Top, Height = P(28), TextAlign = ContentAlignment.MiddleCenter, Font = Theme.Small, RightToLeft = RightToLeft.Yes };
        // (0.4.0) لوحة نسخة الويندوز من جوه البرنامج: الزر بيظهر والمستخدم اللي داخل مدير بس (الصفحة نفسها بتقول، وبيتأكد تاني عند الضغط)
        var top = new Panel { Dock = DockStyle.Top, Height = P(28) }; _bar.Dock = DockStyle.Fill;
        _panel = new Button { Text = "⚙ لوحة نسخة الويندوز", Dock = DockStyle.Left, Width = P(190), FlatStyle = FlatStyle.Flat, Font = Theme.Small, BackColor = Theme.Navy, ForeColor = Color.White, Cursor = Cursors.Hand, Visible = false, TabStop = false };
        _panel.FlatAppearance.BorderSize = 0; _panel.Click += async (_, _) => { if (await IsAdminAsync()) showPanel(); else _panel.Visible = false; };
        // (0.4.2) رقم نسخة الويندوز ظاهر دايماً في طرف الشريط (بنفس ألوان الحالة)، ومعاه رقم النسخة الأحدث لو متاحة
        _ver = new Label { Dock = DockStyle.Right, AutoSize = false, Width = P(210), TextAlign = ContentAlignment.MiddleCenter, Font = Theme.Small, RightToLeft = RightToLeft.Yes, Text = PanelGate.VerText(_newer()) };
        _bar.BackColorChanged += (_, _) => _ver.BackColor = _bar.BackColor; _bar.ForeColorChanged += (_, _) => _ver.ForeColor = _bar.ForeColor;
        top.Controls.Add(_bar); top.Controls.Add(_panel); top.Controls.Add(_ver); Controls.Add(_web); Controls.Add(top);
        _adm.Tick += async (_, _) => { var a = await IsAdminAsync(); if (!IsDisposed && _panel.Visible != a) _panel.Visible = a; if (!IsDisposed) { var v = PanelGate.VerText(_newer()); if (_ver.Text != v) _ver.Text = v; } }; _adm.Start(); FormClosed += (_, _) => _adm.Dispose();
        Load += async (_, _) =>
        {
            try
            {
                var env = await Microsoft.Web.WebView2.Core.CoreWebView2Environment.CreateAsync(null, Path.Combine(cfg.BaseDir, "data", "webview2"));
                await _web.EnsureCoreWebView2Async(env);
                _web.CoreWebView2.Settings.IsStatusBarEnabled = false; _web.CoreWebView2.Settings.IsPasswordAutosaveEnabled = false;
                await _web.CoreWebView2.AddScriptToExecuteOnDocumentCreatedAsync(PanelGate.LockJs);   // (0.4.5) كل فتح للنافذة ⇒ شاشة الدخول
                _web.CoreWebView2.NavigationCompleted += (_, e) => { if (!e.IsSuccess && _onCloud) { if (!_online.Online) Navigate(false); else _ = _online.CheckAsync(); } else if (e.IsSuccess) _localTry = 0; else if (!_onCloud && _localTry < 5) { _localTry++; _ = RetryLocalAsync(); } };   // الصفحة ما فتحتش على السحابة ⇒ المحلي لو الحالة مش ok، وإلا نفحص فوراً (مش نستنى الـ30 ث)
                Navigate();
            }
            catch (Exception)
            {
                // ويندوز من غير WebView2 ⇒ نفس الصفحة في المتصفح العادي
                _bar.Text = "مكوّن العرض (WebView2) مش موجود على الجهاز — البرنامج اتفتح في المتصفح. لتثبيته: ابحث عن Microsoft Edge WebView2 Runtime"; _bar.BackColor = Theme.Err; _bar.ForeColor = Color.White;
                try { System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(ShouldUseCloud() ? _cfg.AppPageUrl : _cfg.LocalUrl + "/") { UseShellExecute = true }); } catch { }
            }
        };
        // (0.3.5) التحويل تلقائي: الحالة اتغيّرت (OnlineMonitor بيعيد المحاولة قبل ما يعلن، فقطعة نت قصيرة ما بتقلبش) ⇒ المحلي لما السحابة ما تردش، والرجوع للسحابة أول ما ترد
        _onState = _ => { try { if (IsHandleCreated && !IsDisposed) BeginInvoke(new Action(AutoSwitch)); } catch { } };
        _online.StateChanged += _onState;
        // الضغط على الشريط = الخيار اليدوي التاني: مراجعة الأوراق وانت أونلاين، أو محاولة فورية للسحابة من غير انتظار الفحص الجاي
        _bar.Cursor = Cursors.Hand; _bar.Click += (_, _) => { if (_review) _review = false; else if (_onCloud && ShouldUseCloud() && _papers()) _review = true; else if (!_onCloud && !_online.Online && _cfg.Mode == "auto") { _ = RetryNowAsync(); return; } if (ShouldUseCloud() != _onCloud) Navigate(ShouldUseCloud()); else PaintBar(); };
        _t.Tick += (_, _) => AutoSwitch(); _t.Start(); FormClosed += (_, _) => { _online.StateChanged -= _onState; _t.Dispose(); };
    }
    async Task<bool> IsAdminAsync()
    {
        try { return _web.CoreWebView2 != null && await _web.CoreWebView2.ExecuteScriptAsync(PanelGate.AdminJs) == "true"; }
        catch { return false; }
    }
    bool ShouldUseCloud() => !_review && _cfg.AppPageUrl.Length > 0 && (_cfg.Mode == "cloud" || (_cfg.Mode == "auto" && _online.Online));
    /// <summary>الحالة تقول مكان غير اللي النافذة عليه ⇒ انتقل؛ وإلا حدّث الشريط بس.</summary>
    void AutoSwitch() { if (_web.CoreWebView2 == null) return; if (ShouldUseCloud() != _onCloud) Navigate(ShouldUseCloud()); else PaintBar(); }
    async Task RetryNowAsync()
    {
        if (_checking) return; _checking = true;
        try { _bar.Text = "⏳ بنجرّب السحابة دلوقتي…"; await _online.CheckAsync(); } catch { } finally { _checking = false; }
        AutoSwitch();
    }
    // (0.4.3) الشاشة المحلية ما فتحتش من أول مرة ⇒ إعادة بعد ثانية (5 مرات بالكتير) بدل ما النافذة تفضل واقفة على رسالة الخطأ
    int _localTry;
    async Task RetryLocalAsync() { await Task.Delay(1000); if (!IsDisposed && !_onCloud) Navigate(ShouldUseCloud()); }
    void Navigate() => Navigate(ShouldUseCloud());
    void Navigate(bool cloud)
    {
        if (_web.CoreWebView2 == null) return;
        _onCloud = cloud;
        // «متصل» ⇒ نفس صفحة البرنامج اللي بتتفتح كل يوم (دالة app نفسها بترجّع نص مش صفحة) · «أوفلاين» ⇒ البوابة المحلية
        _web.CoreWebView2.Navigate(_onCloud ? _cfg.AppPageUrl : _cfg.LocalUrl + "/");
        PaintBar();
    }
    static readonly Color BgRed = Color.FromArgb(0xfe, 0xe2, 0xe2), BgGreen = Color.FromArgb(0xdc, 0xfc, 0xe7), BgAmber = Color.FromArgb(0xfe, 0xf3, 0xc7), BgOrange = Color.FromArgb(0xff, 0xed, 0xd5);
    void PaintBar()
    {
        if (_web.CoreWebView2 == null || _checking) return;
        if (ShouldUseCloud() != _onCloud)
        {   // لحظة التحويل (AutoSwitch بينقل فوراً؛ لو اتأخر لأي سبب الضغط على الشريط بينقل)
            _bar.Text = _onCloud ? OnlineMonitor.Text(_online.State) + " — بنحوّل لنسخة الجهاز… (أو اضغط هنا)" : "🟢 السحابة رجعت — بنرجع للبرنامج الأونلاين… (أو اضغط هنا)";
            _bar.BackColor = _onCloud ? BgRed : BgGreen; _bar.ForeColor = _onCloud ? Theme.Err : Theme.Ok; return;
        }
        // الأوراق بتتراجع وتترفع من الصفحة المحلية ⇒ الشريط هو الباب ليها وانت أونلاين
        if (_review) { _bar.Text = "مراجعة الأوراق المسجّلة دون اتصال. اضغط هنا للعودة إلى البرنامج عبر الإنترنت"; _bar.BackColor = Color.FromArgb(0xfe, 0xf3, 0xc7); _bar.ForeColor = Theme.Warn; return; }
        if (_onCloud && _papers()) { _bar.Text = "🟢 متصل. توجد أوراق مسجّلة دون اتصال لم تُرفع بعد، اضغط هنا لمراجعتها ورفعها"; _bar.BackColor = Color.FromArgb(0xfe, 0xf3, 0xc7); _bar.ForeColor = Theme.Warn; return; }
        if (_onCloud) { _bar.Text = "🟢 متصل — بتشتغل على السحابة · النسخة المحلية بتتحدّث في الخلفية"; _bar.BackColor = BgGreen; _bar.ForeColor = Theme.Ok; return; }
        var offw = _cfg.OfflineWrites ? " · ما تسجّله يُحفظ على هذا الجهاز ثم يُرفع بعد مراجعتك" : " · للعرض بس من بيانات الجهاز";
        if (_online.Online || _cfg.Mode != "auto") { _bar.Text = "🟡 النسخة المحلية (وضع محلي)" + offw; _bar.BackColor = BgAmber; _bar.ForeColor = Theme.Warn; return; }
        // (0.3.5) السحابة مش بترد (برتقاني) ≠ مفيش إنترنت (أحمر): النص من Online.cs نفسه، والرجوع تلقائي — والضغط بيجرّب فوراً
        var st = _online.State; _bar.Text = (st == NetState.Unset && _cfg.CloudUrl.Length > 0 ? "⏳ بنفحص الاتصال بالسحابة…" : OnlineMonitor.Text(st)) + offw + " · اضغط هنا للمحاولة دلوقتي";
        _bar.BackColor = st == NetState.CloudDown ? BgOrange : st == NetState.NoInternet ? BgRed : BgAmber; _bar.ForeColor = st == NetState.NoInternet ? Theme.Err : Theme.Warn;
    }
}

/// <summary>الإعدادات: فولدر النسخة اليومية (داخلي/هارد خارجي)، الاحتفاظ، وقت المزامنة، رابط السحابة والمفتاح العام، الوضع، التشغيل مع ويندوز.</summary>
sealed class SettingsForm : Form
{
    readonly MirrorConfig _cfg; readonly LocalSecrets _sec; readonly Action _saveSec;
    readonly TextBox _dir = new(), _page = new(), _url = new(), _anon = new(), _time = new(), _muser = new(), _mpw = new() { UseSystemPasswordChar = true }; readonly NumericUpDown _days = new() { Minimum = 3, Maximum = 3650 }, _months = new() { Minimum = 0, Maximum = 120 };
    readonly ComboBox _mode = new() { DropDownStyle = ComboBoxStyle.DropDownList }; readonly CheckBox _auto = new() { Text = "تشغيل تلقائي مع ويندوز (جنب الساعة)", AutoSize = true }, _missed = new() { Text = "لو الجهاز كان قافل وقت المزامنة ⇒ اعملها عند أول فتح", AutoSize = true }, _bkAfter = new() { Text = "النسخة اليومية بعد المزامنة مباشرة", AutoSize = true }, _live = new() { Text = "تحديث بيانات الجهاز كل دقيقة أثناء الاتصال", AutoSize = true }, _offw = new() { Text = "السماح بالتسجيل دون اتصال (للمالك والمدير)", AutoSize = true }, _autoUpd = new() { Text = "تحديث النسخة تلقائياً لما الجهاز يفضى", AutoSize = true }, _files = new() { Text = "تنزيل مرفقات البرنامج إلى هذا الجهاز لتُفتح دون اتصال", AutoSize = true };   // (0.4.1)
    public SettingsForm(MirrorConfig cfg, LocalSecrets sec, Action saveSec)
    {
        _cfg = cfg; _sec = sec; _saveSec = saveSec; Theme.Rtl(this); int P(int v) => Theme.P(v);
        Text = "إعدادات النسخة المحلية"; FormBorderStyle = FormBorderStyle.FixedDialog; MaximizeBox = MinimizeBox = false; ClientSize = Theme.Fit(700, 640);
        var g = new TableLayoutPanel { Dock = DockStyle.Fill, ColumnCount = 3, Padding = new Padding(P(16)), RightToLeft = RightToLeft.Yes, AutoScroll = true };
        g.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute, P(170))); g.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100)); g.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute, P(90)));
        void Row(string label, Control c, Control? extra = null, string? hint = null)
        {
            int r = g.RowCount++; g.RowStyles.Add(new RowStyle(SizeType.AutoSize));
            g.Controls.Add(new Label { Text = label, AutoSize = true, Font = Theme.Bold, Margin = new Padding(P(4), P(10), P(4), 0) }, 0, r);
            c.Dock = DockStyle.Fill; c.Margin = new Padding(P(4), P(6), P(4), 0); g.Controls.Add(c, 1, r);
            if (extra != null) { extra.Margin = new Padding(P(4), P(4), P(4), 0); g.Controls.Add(extra, 2, r); }
            if (hint != null) { int r2 = g.RowCount++; g.RowStyles.Add(new RowStyle(SizeType.AutoSize)); var l = new Label { Text = hint, AutoSize = true, Font = Theme.Small, ForeColor = Theme.Muted, Margin = new Padding(P(4), 0, P(4), P(4)) }; g.Controls.Add(l, 1, r2); g.SetColumnSpan(l, 2); }
        }
        _dir.Text = cfg.BackupDir; _page.Text = cfg.AppPageUrl; _url.Text = cfg.CloudUrl; _anon.Text = cfg.CloudAnon; _time.Text = cfg.SyncTime; _days.Value = Math.Clamp(cfg.RetentionDays, 3, 3650); _months.Value = Math.Clamp(cfg.MonthlyKeepMonths, 0, 120);
        _mode.Items.AddRange(new object[] { "auto — متصل: السحابة · أوفلاين: المحلي", "local — المحلي دايماً (قراءة فقط)", "cloud — السحابة دايماً" }); _mode.SelectedIndex = cfg.Mode == "local" ? 1 : cfg.Mode == "cloud" ? 2 : 0;
        _auto.Checked = cfg.AutoStart; _missed.Checked = cfg.SyncOnStartIfMissed; _bkAfter.Checked = cfg.BackupAfterSync; _live.Checked = cfg.LiveRefresh; _offw.Checked = cfg.OfflineWrites; _autoUpd.Checked = cfg.AutoUpdate; _files.Checked = cfg.FilesSync;
        var browse = Theme.Btn("اختيار…", BtnKind.Secondary, () => { using var d = new FolderBrowserDialog { Description = "فولدر النسخة اليومية (داخلي أو هارد خارجي)", UseDescriptionForTitle = true, SelectedPath = Directory.Exists(_dir.Text) ? _dir.Text : "" }; if (d.ShowDialog(this) == DialogResult.OK) _dir.Text = d.SelectedPath; }, 80);
        Row("فولدر النسخة اليومية", _dir, browse, "فاضي = فولدر backups جنب البرنامج · هارد خارجي: لو مش متوصل بيتسجّل تنبيه وبنعيد المحاولة");
        Row("الاحتفاظ (يوم)", _days, null, "النسخ الأقدم بتتمسح — عدا نسخة أول كل شهر");
        Row("نسخة أول الشهر (شهر)", _months);
        Row("وقت المزامنة (القاهرة)", _time, null, "بعد النسخة الليلية في السحابة (02:40) — الافتراضي 03:15");
        Row("رابط البرنامج", _page, null, "الرابط اللي بتفتح منه البرنامج كل يوم — ومنه بيتعرف الباقي لوحده");
        Row("عنوان السحابة", _url, null, "للدعم الفني بس — بيتكتب لوحده من رابط البرنامج");
        Row("المفتاح العام", _anon, null, "للدعم الفني بس — بيتكتب لوحده من رابط البرنامج");
        _muser.Text = sec.MirrorUser; _mpw.PlaceholderText = sec.MirrorHash.Length == 64 ? "محفوظة ✓ — اكتب بس لو عايز تغيّرها" : "";
        Row("مستخدم المزامنة", _muser, null, "مستخدم من البرنامج عنده صلاحية mirror (أو admin) — بيسحب الفرق اليومي بس (دالة mirror_pull، قراءة فقط)");
        Row("كلمة سره", _mpw, null, "بتتخزن بصمتها (sha256) بس، مشفّرة بحساب ويندوز (DPAPI) — ما بتتبعتش لأي مكان غير دالة الدخول");
        Row("وضع التشغيل", _mode);
        Row("", _auto); Row("", _missed); Row("", _bkAfter);
        Row("", _live, null, "يعمل بعد تفعيله على السحابة أيضاً، وإلا يبقى التحديث الليلي كما هو");
        Row("", _offw, null, "تُحفظ العمليات على الجهاز بأرقام مؤقتة، ثم تُراجع وتُرفع عند عودة الإنترنت");
        Row("", _files, null, "تُنزَّل المرفقات الجديدة فقط في الخلفية بعد كل مزامنة، وتُحفظ مع النسخة اليومية. الإيقاف يوقف التنزيل فقط ولا يحذف الملفات الموجودة.");   // (0.4.3)
        Row("", _autoUpd, null, "فحص كل 15 دقيقة، ولو فيه نسخة ويندوز أحدث تتنزّل وتتبدّل لوحدها والبرنامج مفتوح لما محدش يكون شغال عليه (البيانات والإعدادات كما هي). مقفول ⇒ إشعار وزر «تحديث الآن» بس");   // (0.4.1)
        { int r = g.RowCount++; g.RowStyles.Add(new RowStyle(SizeType.AutoSize)); var l = new Label { Text = "يمكنك أيضاً إدارة هذه الإعدادات من داخل البرنامج: الإعدادات ← نسخة الجهاز (للمدير)", AutoSize = true, Font = Theme.Small, ForeColor = Theme.Navy, Margin = new Padding(P(4), P(12), P(4), P(4)) }; g.Controls.Add(l, 0, r); g.SetColumnSpan(l, 3); }   // (0.3.6)
        var ok = Theme.Btn("حفظ", BtnKind.Primary, () => _ = SaveAsync(), 120); var no = Theme.Btn("إلغاء", BtnKind.Secondary, null, 100); no.DialogResult = DialogResult.Cancel;
        var lnk = Theme.Btn("إنشاء أيقونة سطح المكتب", BtnKind.Secondary, () => { var n = WshShortcutWriter.CreateDesktop(_cfg, _ => { }); if (n == Shortcuts.Count) { _cfg.ShortcutsMade = true; _cfg.Save(); } Theme.Ask(this, n == Shortcuts.Count ? "اتعملت أيقونة «Smart Manager» على سطح المكتب — بتفتح البرنامج مباشرة لأي مستخدم.\n\nلوحة نسخة الويندوز بتتفتح من زر «⚙ لوحة نسخة الويندوز» فوق نافذة البرنامج (للمدير بس)." : "ما قدرناش نعمل الأيقونة — راجع سجل التشغيل في اللوحة.", Text, MessageBoxButtons.OK, n == Shortcuts.Count ? MessageBoxIcon.Information : MessageBoxIcon.Warning); }, 180);   // (0.3.4)
        var bar = new FlowLayoutPanel { Dock = DockStyle.Bottom, Height = P(62), FlowDirection = FlowDirection.LeftToRight, RightToLeft = RightToLeft.Yes, Padding = new Padding(P(18), P(10), P(18), P(10)), BackColor = Color.White };
        bar.Controls.Add(ok); bar.Controls.Add(no); bar.Controls.Add(lnk);
        Controls.Add(g); Controls.Add(bar); Controls.Add(new Header("الإعدادات", Theme.Name, "v" + MirrorConfig.Version));
        CancelButton = no;
    }
    async Task SaveAsync()
    {
        if (!TimeOnly.TryParse(_time.Text.Trim(), out _)) { Theme.Ask(this, "وقت المزامنة لازم يكون بالشكل HH:mm", Text, MessageBoxButtons.OK, MessageBoxIcon.Warning); return; }
        if (_page.Text.Trim() != _cfg.AppPageUrl && _page.Text.Trim().Length > 0)
        {
            try { UseWaitCursor = true; var f = await CloudDiscovery.FindAsync(_page.Text); _page.Text = f.PageUrl; _url.Text = f.CloudUrl; _anon.Text = f.Anon; }
            catch (Exception e) { Theme.Ask(this, e.Message, Text, MessageBoxButtons.OK, MessageBoxIcon.Warning); return; }
            finally { UseWaitCursor = false; }
        }
        var url = _url.Text.Trim().TrimEnd('/');
        if (url.Length > 0 && !CloudDiscovery.UrlOk(url)) { Theme.Ask(this, "عنوان السحابة لازم يبدأ بـ https://", Text, MessageBoxButtons.OK, MessageBoxIcon.Warning); return; }
        var an = _anon.Text.Trim();
        // رفض مفتاح service_role حتى لو المالك لصقه بالغلط
        if (CloudDiscovery.IsServiceRole(an)) { Theme.Ask(this, "ده المفتاح السري للسيرفر — ممنوع يتحط على الجهاز. امسحه واكتب رابط البرنامج بس.", Text, MessageBoxButtons.OK, MessageBoxIcon.Error); return; }
        if (!FirstRunForm.FolderOk(_dir.Text.Trim(), out var why)) { Theme.Ask(this, why, Text, MessageBoxButtons.OK, MessageBoxIcon.Warning); return; }
        _cfg.BackupDir = _dir.Text.Trim(); _cfg.RetentionDays = (int)_days.Value; _cfg.MonthlyKeepMonths = (int)_months.Value; _cfg.SyncTime = _time.Text.Trim();
        _cfg.AppPageUrl = _page.Text.Trim(); _cfg.CloudUrl = url; _cfg.CloudAnon = an; _cfg.Mode = _mode.SelectedIndex == 1 ? "local" : _mode.SelectedIndex == 2 ? "cloud" : "auto";
        _cfg.AutoStart = _auto.Checked; _cfg.SyncOnStartIfMissed = _missed.Checked; _cfg.BackupAfterSync = _bkAfter.Checked; _cfg.LiveRefresh = _live.Checked; _cfg.OfflineWrites = _offw.Checked; _cfg.AutoUpdate = _autoUpd.Checked; _cfg.FilesSync = _files.Checked;
        var mu = _muser.Text.Trim(); var mp = _mpw.Text;
        if (mu != _sec.MirrorUser || mp.Length > 0) { _sec.MirrorUser = mu; if (mp.Length > 0) _sec.MirrorHash = LocalSecrets.Sha256Hex(mp); if (mu.Length == 0) _sec.MirrorHash = ""; _sec.CloudToken = ""; _saveSec(); }
        WinReg.AutoStart(_cfg.AutoStart);
        DialogResult = DialogResult.OK; Close();
    }
}

/// <summary>أول تشغيل: 3 خانات بس — رابط البرنامج، اسم المستخدم وكلمة السر، فولدر النسخ. بيتأكد إن كله شغال قبل ما يكمّل.</summary>
sealed class FirstRunForm : Form
{
    readonly MirrorConfig _cfg; readonly LocalSecrets _sec; readonly Action _saveSec;
    readonly TextBox _link = new() { Name = "link", RightToLeft = RightToLeft.No }, _user = new() { Name = "user" }, _pw = new() { Name = "pw", UseSystemPasswordChar = true, RightToLeft = RightToLeft.No }, _dir = new() { Name = "dir" };
    readonly Label _msg; readonly Button _go;
    public FirstRunForm(MirrorConfig cfg, LocalSecrets sec, Action saveSec)
    {
        _cfg = cfg; _sec = sec; _saveSec = saveSec; Theme.Rtl(this); int P(int v) => Theme.P(v);
        Text = "تجهيز أول مرة"; FormBorderStyle = FormBorderStyle.FixedDialog; MaximizeBox = MinimizeBox = false; StartPosition = FormStartPosition.CenterParent; ClientSize = Theme.Fit(680, 570);
        var g = new TableLayoutPanel { Dock = DockStyle.Fill, ColumnCount = 2, Padding = new Padding(P(22), P(10), P(22), P(6)), RightToLeft = RightToLeft.Yes, BackColor = Theme.Bg, AutoScroll = true };
        g.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100)); g.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute, P(100)));
        void Line(Control c, int span = 2, int col = 0) { if (col == 0) { g.RowCount++; g.RowStyles.Add(new RowStyle(SizeType.AutoSize)); } g.Controls.Add(c, col, g.RowCount - 1); if (span > 1) g.SetColumnSpan(c, span); }
        Label L(string t, Font f, Color c, int top) => new() { Text = t, AutoSize = true, MaximumSize = new Size(P(630), 0), Font = f, ForeColor = c, Margin = new Padding(P(2), P(top), P(2), P(2)) };
        void Box(TextBox t, string name) { t.Dock = DockStyle.Fill; t.Font = Theme.Body; t.Margin = new Padding(P(2), P(2), P(2), P(2)); t.AccessibleName = name; }
        Box(_link, "رابط البرنامج"); Box(_user, "اسم المستخدم"); Box(_pw, "كلمة السر"); Box(_dir, "فولدر النسخ");
        Line(L("١) رابط البرنامج", Theme.Bold, Theme.Navy, 6)); Line(_link);
        Line(L("افتح البرنامج في المتصفح زي كل يوم، وانسخ الرابط من فوق والصقه هنا.", Theme.Small, Theme.Muted, 0));
        Line(L("٢) اسمك وكلمة السر في البرنامج", Theme.Bold, Theme.Navy, 12)); Line(L("اسم المستخدم (حساب المدير)", Theme.Small, Theme.Muted, 0)); Line(_user); Line(L("كلمة السر", Theme.Small, Theme.Muted, 2)); Line(_pw);
        Line(L("كلمة السر نفسها ما بتتحفظش على الجهاز — بصمتها بس، ومشفّرة.", Theme.Small, Theme.Muted, 0));
        Line(L("٣) تتحفظ النسخة الاحتياطية فين؟", Theme.Bold, Theme.Navy, 12)); Line(_dir, 1);
        var br = Theme.Btn("اختيار…", BtnKind.Secondary, () => { using var d = new FolderBrowserDialog { Description = "فولدر النسخة الاحتياطية", UseDescriptionForTitle = true, SelectedPath = Directory.Exists(_dir.Text) ? _dir.Text : "" }; if (d.ShowDialog(this) == DialogResult.OK) _dir.Text = d.SelectedPath; }, 90); br.Height = P(30); br.Margin = new Padding(P(2), P(1), P(2), 0); Line(br, 1, 1);
        Line(L("الأحسن هارد خارجي أو قرص تاني. لو مش متأكد سيبها زي ما هي.", Theme.Small, Theme.Muted, 0));
        _msg = L("", Theme.Bold, Theme.Err, 10); _msg.Name = "msg"; Line(_msg);
        _link.Text = cfg.AppPageUrl; _user.Text = sec.MirrorUser; _dir.Text = cfg.BackupDirR;
        _go = Theme.Btn("ابدأ", BtnKind.Primary, () => _ = GoAsync(), 150); var no = Theme.Btn("خروج", BtnKind.Secondary, null, 100); no.DialogResult = DialogResult.Cancel;
        var bar = new FlowLayoutPanel { Dock = DockStyle.Bottom, Height = P(60), FlowDirection = FlowDirection.LeftToRight, RightToLeft = RightToLeft.Yes, Padding = new Padding(P(18), P(8), P(18), P(8)), BackColor = Color.White };
        bar.Controls.Add(_go); bar.Controls.Add(no);
        Controls.Add(g); Controls.Add(bar); Controls.Add(new Header("أهلاً بيك — تجهيز أول مرة", "٣ حاجات بس وبعدها البرنامج بيكمّل لوحده", "v" + MirrorConfig.Version));
        AcceptButton = _go; CancelButton = no; Shown += (_, _) => _link.Focus();
    }
    /// <summary>فولدر النسخ بيتكتب فيه فعلاً (فاضي = الافتراضي جنب البرنامج).</summary>
    public static bool FolderOk(string dir, out string why)
    {
        why = ""; if (dir.Length == 0) return true;
        try { if (!Path.IsPathFullyQualified(dir)) throw new IOException(); Directory.CreateDirectory(dir); var p = Path.Combine(dir, ".smm_test"); File.WriteAllText(p, "x"); File.Delete(p); return true; }
        catch { why = "الفولدر ده مش قادر أحفظ فيه: " + dir + "\nاختار فولدر تاني (ولو هارد خارجي اتأكد إنه متوصل)."; return false; }
    }
    async Task GoAsync()
    {
        void Say(string t, bool err) { _msg.ForeColor = err ? Theme.Err : Theme.Busy; _msg.Text = t; }
        if (_link.Text.Trim().Length == 0) { Say("اكتب رابط البرنامج الأول.", true); _link.Focus(); return; }
        if (_user.Text.Trim().Length == 0 || _pw.Text.Length == 0) { Say("اكتب اسم المستخدم وكلمة السر.", true); (_user.Text.Trim().Length == 0 ? _user : _pw).Focus(); return; }
        if (!FolderOk(_dir.Text.Trim(), out var why)) { Say(why, true); return; }
        _go.Enabled = false; UseWaitCursor = true;
        try
        {
            Say("بنوصل للبرنامج…", false);
            var f = await CloudDiscovery.FindAsync(_link.Text);
            Say("بنتأكد من الاسم وكلمة السر…", false);
            var probe = new MirrorConfig { CloudUrl = f.CloudUrl, CloudAnon = f.Anon }; var sec = new LocalSecrets { MirrorUser = _user.Text.Trim(), MirrorHash = LocalSecrets.Sha256Hex(_pw.Text) };
            using (var api = new CloudApi(probe)) await new MirrorAuth(api, sec, () => { }, _ => { }).TokenAsync();
            _sec.MirrorUser = sec.MirrorUser; _sec.MirrorHash = sec.MirrorHash; _sec.CloudToken = sec.CloudToken; _saveSec();
            _cfg.AppPageUrl = f.PageUrl; _cfg.CloudUrl = f.CloudUrl; _cfg.CloudAnon = f.Anon;
            var dir = _dir.Text.Trim(); _cfg.BackupDir = dir == Path.Combine(_cfg.BaseDir, "backups") ? "" : dir; _cfg.Save();
            DialogResult = DialogResult.OK; Close();
        }
        catch (Exception e) { Say(e is InvalidOperationException ? e.Message : "ما قدرناش نكمّل: " + (e is HttpRequestException or TaskCanceledException ? "النت أو السيرفر مش بيرد — جرّب بعد دقيقة." : e.Message), true); }
        finally { if (!IsDisposed) { _go.Enabled = true; UseWaitCursor = false; } }
    }
}
