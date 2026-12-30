// Smart Manager Local Mirror — (0.3.4) أوضاع التشغيل واختصارات سطح المكتب
//   (0.4.0) أيقونة واحدة «Smart Manager» (SmartManagerMirror.exe --app ⇒ نافذة البرنامج مباشرة). لوحة الحالة = نفس الملف من غير وسائط، وبتتفتح عادةً من زر المدير جوه نافذة البرنامج.
//   المنطق هنا علشان يتاختبر على لينكس؛ الكتابة الفعلية للاختصار (WScript.Shell COM) في Mirror.App ورا IShortcutWriter.
namespace Mirror;

public enum LaunchMode { Settings, Tray, App }

/// <summary>(0.4.2) زر «لوحة نسخة الويندوز» ورقم النسخة فوق نافذة البرنامج.</summary>
public static class PanelGate
{
    /// <summary>هل المستخدم اللي داخل مدير؟ الصفحة المحلية = البرنامج نفسه، أما الأونلاين فالبرنامج جوه إطار الغلاف (iframe#app srcdoc، نفس الأصل) ⇒ بنسأل الاتنين.</summary>
    public const string AdminJs = "(function(){function a(w){try{return !!w&&!!w.authToken&&typeof w.hasPermission==='function'&&w.hasPermission('admin')===true}catch(e){return false}}if(a(window))return true;try{var f=document.getElementById('app');return !!f&&a(f.contentWindow)}catch(e){return false}})()";
    /// <summary>(0.4.5) كل نافذة برنامج جديدة بتبدأ بشاشة الدخول: الجلسة المحفوظة ومفتاح «تذكّر الجهاز» بيتشالوا مرة واحدة قبل ما الصفحة تشتغل.
    ///   العلامة في sessionStorage بتاعة النافذة نفسها ⇒ التحديث والتنقل جوه نفس النافذة ما بيطلبوش كلمة السر تاني. المسودات وباقي التخزين زي ما هم.</summary>
    public const string LockJs = "(function(){try{if(sessionStorage.getItem('smwOpen')==='1')return;['smartManagerUser','authToken','mfDevKey'].forEach(function(k){try{localStorage.removeItem(k)}catch(e){}try{sessionStorage.removeItem(k)}catch(e){}});sessionStorage.setItem('smwOpen','1')}catch(e){}})()";
    public static string VerText(string? newer) => "نسخة الويندوز " + MirrorConfig.Version + (string.IsNullOrEmpty(newer) ? "" : " (متاح " + newer + ")");
}

public static class LaunchArgs
{
    public const string AppSwitch = "--app", TraySwitch = "--tray", MinSwitch = "--min";
    /// <summary>--app يغلب --tray (اختصار سطح المكتب بيبعت --app بس؛ التشغيل مع ويندوز بيبعت --tray).</summary>
    public static LaunchMode Parse(IEnumerable<string>? args)
    {
        var a = (args ?? Array.Empty<string>()).Select(x => x.Trim().ToLowerInvariant()).ToList();
        if (a.Contains(AppSwitch) || a.Contains("/app")) return LaunchMode.App;
        if (a.Contains(TraySwitch) || a.Contains("/tray")) return LaunchMode.Tray;
        return LaunchMode.Settings;
    }
    /// <summary>(0.4.5) فتح الملف من غير وسائط على جهاز متجهّز ⇒ نافذة البرنامج (بكلمة السر) مش لوحة النسخة؛ اللوحة من جوه البرنامج للمدير، أو لو الخدمات ما قامتش.</summary>
    public static LaunchMode Effective(LaunchMode m, bool configured) => m == LaunchMode.Settings && configured ? LaunchMode.App : m;
    /// <summary>(0.4.5) الفتح بعد التحديث: البرنامج كان ظاهر ⇒ نافذته · كان في الخلفية جنب الساعة ⇒ يرجع في الخلفية.</summary>
    public static string Relaunch(bool visible) => visible ? AppSwitch : TraySwitch;
    /// <summary>(0.5.0) وكان مصغّر في شريط المهام ⇒ يرجع مصغّر برضه.</summary>
    public static string Relaunch(bool visible, bool minimized) => Relaunch(visible) + (visible && minimized ? " " + MinSwitch : "");
    public static bool Minimized(IEnumerable<string> args) => args.Any(x => x.Trim().Equals(MinSwitch, StringComparison.OrdinalIgnoreCase));
    /// <summary>وضع --app محتاج تجهيز أول مرة من أيقونة الإعدادات: null = تمام، وإلا الرسالة اللي تتعرض قبل الخروج.</summary>
    public static string? SetupProblem(MirrorConfig cfg, bool cloudConfigured)
    {
        if (!cfg.FirstRunDone || !cloudConfigured) return "البرنامج محتاج إعداد أول مرة على الجهاز ده.\n\nهتتفتح لوحة الإعداد دلوقتي: اكتب رابط البرنامج واسم المستخدم مرة واحدة.";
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
    public const int Count = 1;
    /// <summary>(0.4.0) أيقونة واحدة: البرنامج. لوحة نسخة الويندوز بتتفتح من جوه البرنامج للمدير بس.</summary>
    public static IReadOnlyList<ShortcutSpec> Plan(string exePath, string desktopDir)
    {
        var dir = Path.GetDirectoryName(exePath) ?? "";
        return new[] { new ShortcutSpec(Path.Combine(desktopDir, AppName + ".lnk"), exePath, LaunchArgs.AppSwitch, dir, exePath + ",0", "Smart Manager Pro — تشغيل البرنامج") };
    }
    /// <summary>(0.4.0) أيقونة الإعدادات القديمة (إحنا اللي عملناها): اللوحة بقت بتتفتح من جوه البرنامج للمدير ⇒ تتشال، بشرط إن أيقونة البرنامج موجودة.</summary>
    public static bool DropOldSettings(string desktopDir)
    {
        try { var f = Path.Combine(desktopDir, SettingsName + ".lnk"); if (!File.Exists(f) || !File.Exists(Path.Combine(desktopDir, AppName + ".lnk"))) return false; File.Delete(f); return true; } catch { return false; }
    }
    /// <summary>بيعمل الاختصار وبيرجّع العدد؛ أي خطأ بيتبلّغ عن طريق log ومش بيوقف الباقي.</summary>
    public static int Create(IShortcutWriter w, string exePath, string desktopDir, Action<string>? log = null)
    {
        int n = 0;
        foreach (var s in Plan(exePath, desktopDir))
        {
            try { w.Write(s); n++; } catch (Exception e) { log?.Invoke("اختصار " + Path.GetFileNameWithoutExtension(s.File) + ": " + e.Message); }
        }
        return n;
    }
    /// <summary>سطر الوسائط اللي ويندوز هيشغّل بيه الاختصار — للفحص والسجل.</summary>
    public static string CommandLine(ShortcutSpec s) => "\"" + s.Target + "\"" + (s.Arguments.Length > 0 ? " " + s.Arguments : "");
}
