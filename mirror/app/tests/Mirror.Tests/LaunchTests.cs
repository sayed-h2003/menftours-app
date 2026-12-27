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
        Assert.Contains("إعداد أول مرة", LaunchArgs.SetupProblem(c, cloudConfigured: true)!);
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
    public void OneShortcutOnly()
    {
        var app = Assert.Single(Shortcuts.Plan(Exe, Desk));
        Assert.Equal(Path.Combine(Desk, "Smart Manager.lnk"), app.File); Assert.Equal(Exe, app.Target); Assert.Equal("--app", app.Arguments); Assert.Equal(Exe + ",0", app.IconLocation); Assert.Equal(Path.GetDirectoryName(Exe), app.WorkingDir);
        Assert.Equal("\"" + Exe + "\" --app", Shortcuts.CommandLine(app)); Assert.Equal(LaunchMode.App, LaunchArgs.Parse(app.Arguments.Split(' ')));
    }
    [Fact]
    public void CreateIsIdempotentAndReportsFailure()
    {
        var w = new FakeWriter(); Assert.Equal(1, Shortcuts.Create(w, Exe, Desk)); Assert.Equal(1, Shortcuts.Create(w, Exe, Desk)); Assert.Single(w.Files); Assert.Equal(2, w.Calls);
        var bad = new FakeWriter { FailOn = "Smart" }; var logs = new List<string>(); Assert.Equal(0, Shortcuts.Create(bad, Exe, Desk, logs.Add)); Assert.Single(logs);
    }
    [Fact]
    public void OldSettingsIconRemovedOnlyWhenAppIconExists()
    {
        var d = Directory.CreateTempSubdirectory("desk").FullName; var set = Path.Combine(d, "إعدادات Smart Manager.lnk"); File.WriteAllText(set, "x"); File.WriteAllText(Path.Combine(d, "other.lnk"), "x");
        Assert.False(Shortcuts.DropOldSettings(d)); Assert.True(File.Exists(set));
        File.WriteAllText(Path.Combine(d, "Smart Manager.lnk"), "x"); Assert.True(Shortcuts.DropOldSettings(d)); Assert.False(File.Exists(set)); Assert.Equal(2, Directory.GetFiles(d).Length); Assert.False(Shortcuts.DropOldSettings(d)); Directory.Delete(d, true);
    }
}
