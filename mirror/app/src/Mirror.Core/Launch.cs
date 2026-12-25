// Smart Manager Local Mirror — (0.3.4) أوضاع التشغيل واختصارات سطح المكتب
//   أيقونتين: «Smart Manager» (SmartManagerMirror.exe --app ⇒ نافذة البرنامج مباشرة، من غير شاشة الإعدادات) و«إعدادات Smart Manager» (نفس الملف من غير وسائط ⇒ لوحة الحالة والإعدادات)
//   المنطق هنا علشان يتاختبر على لينكس؛ الكتابة الفعلية للاختصار (WScript.Shell COM) في Mirror.App ورا IShortcutWriter.
namespace Mirror;

public enum LaunchMode { Settings, Tray, App }

public static class LaunchArgs
{
    public const string AppSwitch = "--app", TraySwitch = "--tray";
    /// <summary>--app يغلب --tray (اختصار سطح المكتب بيبعت --app بس؛ التشغيل مع ويندوز بيبعت --tray).</summary>
    public static LaunchMode Parse(IEnumerable<string>? args)
    {
        var a = (args ?? Array.Empty<string>()).Select(x => x.Trim().ToLowerInvariant()).ToList();
        if (a.Contains(AppSwitch) || a.Contains("/app")) return LaunchMode.App;
        if (a.Contains(TraySwitch) || a.Contains("/tray")) return LaunchMode.Tray;
        return LaunchMode.Settings;
    }
    /// <summary>وضع --app محتاج تجهيز أول مرة من أيقونة الإعدادات: null = تمام، وإلا الرسالة اللي تتعرض قبل الخروج.</summary>
    public static string? SetupProblem(MirrorConfig cfg, bool cloudConfigured)
    {
        if (!cfg.FirstRunDone || !cloudConfigured) return "البرنامج محتاج إعداد أول مرة من أيقونة «إعدادات Smart Manager».\n\nافتح الإعدادات مرة واحدة، اكتب رابط البرنامج واسم المستخدم وكلمة السر، واستنى «أول مزامنة خلصت ✓» — وبعدها شغّل البرنامج من أيقونة «Smart Manager».";
        return null;
    }
}

/// <summary>مواصفات اختصار .lnk — من غير أي اعتماد على ويندوز.</summary>
public sealed record ShortcutSpec(string File, string Target, string Arguments, string WorkingDir, string IconLocation, string Description);

public interface IShortcutWriter
{
    /// <summary>يكتب الاختصار (بيستبدل الموجود — إعادة التشغيل ما بتعملش نسخ مكررة).</summary>
    void Write(ShortcutSpec spec);
}

public static class Shortcuts
{
    public const string AppName = "Smart Manager", SettingsName = "إعدادات Smart Manager";
    public const string SettingsIconFile = "settings.ico";   // بيتكتب جنب البرنامج من المورد المضمّن (الاختصار بيشاور عليه)
    /// <summary>الاختصارين: البرنامج (أيقونة الملف التنفيذي نفسه) والإعدادات (أيقونة الترس لو موجودة، وإلا نفس أيقونة الملف).</summary>
    public static IReadOnlyList<ShortcutSpec> Plan(string exePath, string desktopDir, string? settingsIcon)
    {
        var dir = Path.GetDirectoryName(exePath) ?? "";
        var exeIcon = exePath + ",0";
        return new[]
        {
            new ShortcutSpec(Path.Combine(desktopDir, AppName + ".lnk"), exePath, LaunchArgs.AppSwitch, dir, exeIcon, "Smart Manager Pro — تشغيل البرنامج"),
            new ShortcutSpec(Path.Combine(desktopDir, SettingsName + ".lnk"), exePath, "", dir, string.IsNullOrEmpty(settingsIcon) ? exeIcon : settingsIcon + ",0", "Smart Manager Pro — الإعدادات ولوحة الحالة (أول مرة بس)"),
        };
    }
    /// <summary>بيعمل الاختصارين وبيرجّع عددهم؛ أي خطأ بيتبلّغ عن طريق log ومش بيوقف الباقي.</summary>
    public static int Create(IShortcutWriter w, string exePath, string desktopDir, string? settingsIcon, Action<string>? log = null)
    {
        int n = 0;
        foreach (var s in Plan(exePath, desktopDir, settingsIcon))
        {
            try { w.Write(s); n++; } catch (Exception e) { log?.Invoke("اختصار " + Path.GetFileNameWithoutExtension(s.File) + ": " + e.Message); }
        }
        return n;
    }
    /// <summary>سطر الوسائط اللي ويندوز هيشغّل بيه الاختصار — للفحص والسجل.</summary>
    public static string CommandLine(ShortcutSpec s) => "\"" + s.Target + "\"" + (s.Arguments.Length > 0 ? " " + s.Arguments : "");
}
