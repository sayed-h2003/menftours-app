// Smart Manager Local Mirror — مسارات ويندوز الآمنة لأدوات Postgres
//   أدوات Postgres على ويندوز بتقرا سطر الأوامر بترميز ANSI ⇒ فولدر اسمه عربي على ويندوز إنجليزي بيوصلها «????» وinitdb بيفشل.
//   الحل: وصلة فولدر (junction — من غير صلاحيات مدير) باسم إنجليزي ثابت بتشاور على الفولدر العربي، والأدوات بتتنادى من خلالها.
//   لو الوصلة مش ممكنة: الاسم القصير 8.3 · وإلا المسار زي ما هو مع تنبيه في السجل. المسافات عادي. على لينكس: مفيش تغيير.
using System.Collections.Concurrent;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;

namespace Mirror;

public static class WinPath
{
    static readonly ConcurrentDictionary<string, string> Cache = new(StringComparer.OrdinalIgnoreCase);
    public static Action<string>? Warn { get; set; }
    public static bool IsAscii(string s) => s.All(c => c >= 32 && c < 127);
    public static string LinkName(string dir) => "m" + Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(dir.TrimEnd('\\', '/').ToUpperInvariant())))[..10].ToLowerInvariant();

    /// <summary>مسار ملف/فولدر يصلح لأدوات Postgres. لو تحت baseDir بيتحوّل من وصلة baseDir نفسها (وصلة واحدة للبرنامج كله).</summary>
    public static string Map(string path, string baseDir)
    {
        if (!OperatingSystem.IsWindows() || IsAscii(path)) return path;
        var full = Path.GetFullPath(path); var b = Path.GetFullPath(baseDir).TrimEnd('\\', '/');
        if (full.Equals(b, StringComparison.OrdinalIgnoreCase)) return Safe(b);
        if (full.StartsWith(b + "\\", StringComparison.OrdinalIgnoreCase)) return Path.Combine(Safe(b), full[(b.Length + 1)..]);
        return Directory.Exists(full) ? Safe(full) : Path.Combine(Safe(Path.GetDirectoryName(full)!), Path.GetFileName(full));
    }

    static string Safe(string dir) => Cache.GetOrAdd(dir, d =>
    {
        if (IsAscii(d)) return d;
        foreach (var root in new[] { Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData) })
        {
            if (string.IsNullOrEmpty(root) || !IsAscii(root)) continue;
            try
            {
                var parent = Path.Combine(root, "SmartManagerMirror", "links"); Directory.CreateDirectory(parent);
                var link = Path.Combine(parent, LinkName(d));
                if (Works(link, d)) return link;
                if (new DirectoryInfo(link).Attributes is var a && (int)a != -1 && a.HasFlag(FileAttributes.ReparsePoint)) Directory.Delete(link);   // وصلة قديمة لفولدر اتشال (بيمسح الوصلة بس)
                var psi = new ProcessStartInfo("cmd.exe") { Arguments = "/d /s /c \"mklink /J \"" + link + "\" \"" + d + "\"\"", UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true, RedirectStandardError = true };
                using (var p = Process.Start(psi)) { p?.WaitForExit(10000); }
                if (Works(link, d)) return link;
            }
            catch (Exception e) { Warn?.Invoke("وصلة الفولدر: " + e.Message); }
        }
        var sb = new StringBuilder(1024); var n = GetShortPathName(d, sb, sb.Capacity);
        if (n > 0 && n < sb.Capacity && IsAscii(sb.ToString())) return sb.ToString();
        Warn?.Invoke("⚠ اسم الفولدر فيه حروف عربي ومقدرناش نعمل له اسم بديل — لو القاعدة ما اشتغلتش انقل البرنامج لفولدر اسمه إنجليزي زي D:\\SmartManagerMirror");
        return d;
    });
    /// <summary>الوصلة شغالة وبتشاور على نفس الفولدر فعلاً (ملف علامة مؤقت بيتكتب من ناحية وبيتقرا من الناحية التانية).</summary>
    static bool Works(string link, string target)
    {
        if (!Directory.Exists(link)) return false;
        var probe = ".link_" + Guid.NewGuid().ToString("N");
        try { File.WriteAllText(Path.Combine(target, probe), "x"); return File.Exists(Path.Combine(link, probe)); }
        catch { return false; }
        finally { try { File.Delete(Path.Combine(target, probe)); } catch { } }
    }
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern int GetShortPathName(string l, StringBuilder s, int n);
}
