// Smart Manager Local Mirror — الأسرار المحلية (secrets.dat): سر JWT المحلي + كلمة سر authenticator + كلمة سر mirror (Postgres المحلي)
// بتتولّد مرة واحدة على الجهاز وما بتطلعش منه: على ويندوز متشفّرة بـ DPAPI لمستخدم ويندوز الحالي (Mirror.App يمرّر Dpapi) —
// على لينكس (اختبار بس) ملف بصلاحيات 600 من غير تشفير (TODO: libsecret/keyring لو احتجنا تشغيل فعلي على لينكس).
// لا يوجد هنا أي سر سحابي: service_role ما بيتخزنش على الجهاز أبداً.
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace Mirror;

public interface ISecretProtector { byte[] Protect(byte[] data, byte[] entropy); byte[] Unprotect(byte[] data, byte[] entropy); }

/// <summary>لينكس/اختبار: من غير تشفير (الملف 600). ويندوز لازم يمرّر DPAPI.</summary>
public sealed class PlainFileProtector : ISecretProtector
{
    public byte[] Protect(byte[] data, byte[] entropy) => data;
    public byte[] Unprotect(byte[] data, byte[] entropy) => data;
}

public sealed class LocalSecrets
{
    public string JwtSecret { get; set; } = "";        // ≥ 32 بايت hex — توقيع رموز المستخدمين (app_login) والمفتاح العام المحلي — البوابة بتتحقق منه
    public string GatewaySecret { get; set; } = "";    // سر البوابة ⇔ PostgREST بس: رمز المستخدم لوحده ما بيفتحش منفذ PostgREST مباشرة
    public string AuthenticatorPw { get; set; } = "";  // PostgREST ⇒ Postgres
    public string MirrorPw { get; set; } = "";         // المزامنة والنسخة (دور mirror)
    public string CloudToken { get; set; } = "";       // JWT بدور mirror من mirror_login (12 ساعة) — بيتجدد تلقائياً
    public string MirrorUser { get; set; } = "";       // مستخدم app_users اللي عنده صلاحية mirror (أو admin)
    public string MirrorHash { get; set; } = "";       // sha256(hex) لكلمة سره — نفس اللي app_login بيستقبله؛ كلمة السر نفسها ما بتتخزنش
    [System.Text.Json.Serialization.JsonIgnore] public bool CloudReady => MirrorUser.Length > 0 && MirrorHash.Length == 64;
    public static string Sha256Hex(string s) => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(s))).ToLowerInvariant();
    static readonly byte[] Ent = Encoding.UTF8.GetBytes("SmartManagerMirror.v1");

    public static LocalSecrets LoadOrCreate(string path, ISecretProtector p, Action<string>? log = null)
    {
        LocalSecrets s;
        if (File.Exists(path))
        {
            try { s = JsonSerializer.Deserialize<LocalSecrets>(Encoding.UTF8.GetString(p.Unprotect(File.ReadAllBytes(path), Ent))) ?? new LocalSecrets(); }
            catch (Exception e) { log?.Invoke("⚠ secrets.dat مش بيتقرا (" + e.Message + ") — هيتعمل جديد؛ القاعدة المحلية محتاجة إعادة تهيئة"); s = new LocalSecrets(); }
        }
        else s = new LocalSecrets();
        bool changed = false;
        if (s.JwtSecret.Length < 64) { s.JwtSecret = Hex(RandomNumberGenerator.GetBytes(48)); changed = true; }
        if (s.GatewaySecret.Length < 64) { s.GatewaySecret = Hex(RandomNumberGenerator.GetBytes(48)); changed = true; }
        if (s.AuthenticatorPw.Length < 24) { s.AuthenticatorPw = Hex(RandomNumberGenerator.GetBytes(18)); changed = true; }
        if (s.MirrorPw.Length < 24) { s.MirrorPw = Hex(RandomNumberGenerator.GetBytes(18)); changed = true; }
        if (changed || !File.Exists(path)) s.Save(path, p);
        return s;
    }
    public void Save(string path, ISecretProtector p)
    {
        var bytes = p.Protect(Encoding.UTF8.GetBytes(JsonSerializer.Serialize(this)), Ent);
        var tmp = path + ".tmp"; File.WriteAllBytes(tmp, bytes);
        if (!OperatingSystem.IsWindows()) { try { File.SetUnixFileMode(tmp, UnixFileMode.UserRead | UnixFileMode.UserWrite); } catch { } }
        File.Move(tmp, path, true);
    }
    static string Hex(byte[] b) => Convert.ToHexString(b).ToLowerInvariant();
}

/// <summary>JWT HS256 محلي — نفس الشكل اللي PostgREST بيتحقق منه (role claim)؛ anon JWT طويل الأجل زي مفتاح Supabase العام.</summary>
public static class LocalJwt
{
    public static string Sign(string secret, string role, TimeSpan life, IDictionary<string, object>? extra = null)
    {
        var now = DateTimeOffset.UtcNow.ToUnixTimeSeconds();
        var claims = new Dictionary<string, object> { ["role"] = role, ["iss"] = "smart-manager-mirror", ["iat"] = now, ["exp"] = now + (long)life.TotalSeconds };
        if (extra != null) foreach (var kv in extra) claims[kv.Key] = kv.Value;
        string B64(byte[] b) => Convert.ToBase64String(b).TrimEnd('=').Replace('+', '-').Replace('/', '_');
        var h = B64(Encoding.UTF8.GetBytes("{\"alg\":\"HS256\",\"typ\":\"JWT\"}"));
        var p = B64(JsonSerializer.SerializeToUtf8Bytes(claims));
        var sig = B64(HMACSHA256.HashData(Encoding.UTF8.GetBytes(secret), Encoding.ASCII.GetBytes(h + "." + p)));
        return h + "." + p + "." + sig;
    }
    /// <summary>رمز مستخدم للواجهة: توقيع سليم + دور authenticated + مدة لسه ما خلصتش. أي حاجة تانية (المفتاح العام، دور تاني، من غير exp، نص مكسور) ⇒ false.</summary>
    public static bool VerifyUser(string secret, string token, out JsonElement payload) => VerifyLive(secret, token, out payload) && payload.TryGetProperty("role", out var r) && r.ValueKind == JsonValueKind.String && r.GetString() == "authenticated";
    static bool VerifyLive(string secret, string token, out JsonElement payload)
    {
        payload = default;
        try { return Verify(secret, token, out payload) && payload.ValueKind == JsonValueKind.Object && payload.TryGetProperty("exp", out var e) && e.TryGetInt64(out var x) && x > DateTimeOffset.UtcNow.ToUnixTimeSeconds(); }
        catch (Exception e) when (e is FormatException or JsonException or InvalidOperationException) { return false; }
    }
    /// <summary>نفس محتوى الرمز بتوقيع سر تاني (البوابة ⇒ PostgREST) — المدة والصلاحيات زي ما هي.</summary>
    public static string Resign(string secret, string token) { var b = token[..token.LastIndexOf('.')]; return b + "." + Convert.ToBase64String(HMACSHA256.HashData(Encoding.UTF8.GetBytes(secret), Encoding.ASCII.GetBytes(b))).TrimEnd('=').Replace('+', '-').Replace('/', '_'); }
    public static bool Verify(string secret, string token, out JsonElement payload)
    {
        payload = default;
        var parts = token.Split('.'); if (parts.Length != 3) return false;
        var sig = Convert.ToBase64String(HMACSHA256.HashData(Encoding.UTF8.GetBytes(secret), Encoding.ASCII.GetBytes(parts[0] + "." + parts[1]))).TrimEnd('=').Replace('+', '-').Replace('/', '_');
        if (!CryptographicOperations.FixedTimeEquals(Encoding.ASCII.GetBytes(sig), Encoding.ASCII.GetBytes(parts[2]))) return false;
        var p = parts[1].Replace('-', '+').Replace('_', '/'); p = p.PadRight(p.Length + (4 - p.Length % 4) % 4, '=');
        payload = JsonDocument.Parse(Convert.FromBase64String(p)).RootElement; return true;
    }
}
