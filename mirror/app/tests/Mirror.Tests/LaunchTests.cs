// (0.3.4) أوضاع التشغيل (--app / --tray / الإعدادات) واختصارات سطح المكتب — من غير ويندوز (كاتب اختصارات وهمي)
using Mirror;
using Xunit;

public class LaunchArgsTests
{
    [Theory]
    [InlineData(LaunchMode.Settings)] [InlineData(LaunchMode.Settings, "--foo")] [InlineData(LaunchMode.Tray, "--tray")] [InlineData(LaunchMode.App, "--app")]
    [InlineData(LaunchMode.App, "--APP")] [InlineData(LaunchMode.App, "/app")] [InlineData(LaunchMode.App, "--tray", "--app")] [InlineData(LaunchMode.App, "--app", "--tray")]
    public void ModeFromArgs(LaunchMode want, params string[] args) => Assert.Equal(want, LaunchArgs.Parse(args));
    [Fact]
    public void NullArgsIsSettings() => Assert.Equal(LaunchMode.Settings, LaunchArgs.Parse(null));
    [Fact]
    public void AppModeNeedsFirstRunAndCloud()
    {
        var c = new MirrorConfig();
        Assert.Contains("إعدادات Smart Manager", LaunchArgs.SetupProblem(c, cloudConfigured: true)!);
        c.FirstRunDone = true;
        Assert.NotNull(LaunchArgs.SetupProblem(c, cloudConfigured: false));
        Assert.Null(LaunchArgs.SetupProblem(c, cloudConfigured: true));
    }
}

public class ShortcutTests
{
    sealed class FakeWriter : IShortcutWriter { public readonly Dictionary<string, ShortcutSpec> Files = new(); public int Calls; public string? FailOn; public void Write(ShortcutSpec s) { Calls++; if (FailOn != null && s.File.Contains(FailOn)) throw new IOException("x"); Files[s.File] = s; } }
    const string Exe = @"D:\برنامج المدير الذكي\Smart Manager\SmartManagerMirror.exe", Desk = @"C:\Users\u\Desktop";

    [Fact]
    public void TwoShortcutsAppAndSettings()
    {
        var p = Shortcuts.Plan(Exe, Desk, @"D:\برنامج المدير الذكي\Smart Manager\settings.ico");
        Assert.Equal(2, p.Count);
        var app = p[0]; var set = p[1];
        Assert.Equal(Path.Combine(Desk, "Smart Manager.lnk"), app.File); Assert.Equal(Exe, app.Target); Assert.Equal("--app", app.Arguments); Assert.Equal(Exe + ",0", app.IconLocation);
        Assert.Equal(Path.Combine(Desk, "إعدادات Smart Manager.lnk"), set.File); Assert.Equal(Exe, set.Target); Assert.Equal("", set.Arguments); Assert.EndsWith("settings.ico,0", set.IconLocation);
        Assert.All(p, s => Assert.Equal(Path.GetDirectoryName(Exe), s.WorkingDir));
        Assert.Equal("\"" + Exe + "\" --app", Shortcuts.CommandLine(app)); Assert.Equal("\"" + Exe + "\"", Shortcuts.CommandLine(set));
        // الاختصار بيشغّل الملف بنفس الوسائط ⇒ نفس الوضع اللي Program.Main هيقرأه
        Assert.Equal(LaunchMode.App, LaunchArgs.Parse(app.Arguments.Split(' ', StringSplitOptions.RemoveEmptyEntries))); Assert.Equal(LaunchMode.Settings, LaunchArgs.Parse(set.Arguments.Split(' ', StringSplitOptions.RemoveEmptyEntries)));
    }
    [Fact]
    public void NoSettingsIconFallsBackToExe() { var set = Shortcuts.Plan(Exe, Desk, null)[1]; Assert.Equal(Exe + ",0", set.IconLocation); }
    [Fact]
    public void CreateIsIdempotent()
    {
        var w = new FakeWriter();
        Assert.Equal(2, Shortcuts.Create(w, Exe, Desk, null)); Assert.Equal(2, Shortcuts.Create(w, Exe, Desk, null));
        Assert.Equal(2, w.Files.Count); Assert.Equal(4, w.Calls);
    }
    [Fact]
    public void OneFailureDoesNotStopTheOther()
    {
        var w = new FakeWriter { FailOn = "إعدادات" }; var logs = new List<string>();
        Assert.Equal(1, Shortcuts.Create(w, Exe, Desk, null, logs.Add));
        Assert.Single(w.Files); Assert.Contains(logs, l => l.Contains("إعدادات Smart Manager"));
    }
}
