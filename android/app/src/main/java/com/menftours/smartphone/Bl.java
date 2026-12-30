package com.menftours.smartphone;

import android.app.*; import android.content.*; import android.content.pm.*; import android.os.SystemClock; import android.security.keystore.*; import android.util.Base64;
import java.security.*; import java.util.*; import javax.crypto.*; import javax.crypto.spec.GCMParameterSpec; import org.json.*;

/** (0.1.11) بيانات دخول تطبيق البنك: على الموبايل ده بس، مشفّرة بمفتاح جوه Android Keystore ما بيشتغلش غير بعد بصمة/قفل الشاشة. ما بتتبعتش لأي سيرفر، والصفحة (WebView) ما بتوصلهاش.
 *  البيانات بتتكتب في تطبيق واحد بس: اللي المالك اختاره، وبنفس توقيعه وقت الاختيار. */
final class Bl {
  static final String K = "smp_bank_login"; static final long LIVE = 180_000L;
  static final class One { String n, u, p; One(String n, String u, String p) { this.n = n; this.u = u; this.p = p; } }
  /** الشركة اللي المستخدم اختارها دلوقتي (في الذاكرة بس، 3 دقايق) */
  private static One pick; private static long until;
  static synchronized void pick(One o) { pick = o; grant = false; until = SystemClock.elapsedRealtime() + LIVE; }
  /** (0.1.12) تصريح دخول تلقائي لمرة واحدة، بيتحرق أول ما يتاخد: اختيار شركة واحد = محاولة دخول واحدة بالكتير */
  private static boolean grant;
  static synchronized void pick(One o, boolean auto) { pick(o); grant = auto; }
  static synchronized One grant() { One o = grant ? pick() : null; grant = false; return o; }
  static boolean auto(Context c) { return p(c).getBoolean("auto", true); }
  static synchronized One pick() { if (pick != null && SystemClock.elapsedRealtime() > until) pick = null; return pick; }

  static SharedPreferences p(Context c) { return c.getSharedPreferences("bl", Context.MODE_PRIVATE); }
  static SecretKey key(boolean make) throws Exception {
    KeyStore s = KeyStore.getInstance("AndroidKeyStore"); s.load(null); SecretKey k = (SecretKey) s.getKey(K, null); if (k != null || !make) return k;
    KeyGenerator g = KeyGenerator.getInstance("AES", "AndroidKeyStore"); g.init(new KeyGenParameterSpec.Builder(K, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT).setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).setUserAuthenticationRequired(true).setUserAuthenticationValidityDurationSeconds(300).build()); return g.generateKey();
  }
  static List<One> all(Context c) throws Exception {
    List<One> l = new ArrayList<>(); String[] s = p(c).getString("d", "").split("\\."); if (s.length != 2) return l;
    SecretKey k = key(false); if (k == null) throw new KeyPermanentlyInvalidatedException();
    Cipher x = Cipher.getInstance("AES/GCM/NoPadding"); x.init(Cipher.DECRYPT_MODE, k, new GCMParameterSpec(128, Base64.decode(s[0], Base64.NO_WRAP)));
    JSONArray a = new JSONArray(new String(x.doFinal(Base64.decode(s[1], Base64.NO_WRAP)), "UTF-8")); for (int i = 0; i < a.length(); i++) { JSONArray o = a.getJSONArray(i); l.add(new One(o.getString(0), o.getString(1), o.getString(2))); } return l;
  }
  static void save(Context c, List<One> l) throws Exception {
    JSONArray a = new JSONArray(); for (One o : l) a.put(new JSONArray().put(o.n).put(o.u).put(o.p));
    Cipher x = Cipher.getInstance("AES/GCM/NoPadding"); x.init(Cipher.ENCRYPT_MODE, key(true)); byte[] b = x.doFinal(a.toString().getBytes("UTF-8"));
    if (!p(c).edit().putString("d", Base64.encodeToString(x.getIV(), Base64.NO_WRAP) + "." + Base64.encodeToString(b, Base64.NO_WRAP)).commit()) throw new java.io.IOException("save");
  }
  /** قفل الشاشة اتشال/اتغيّر نوعه ⇒ أندرويد بيلغي المفتاح ⇒ البيانات ما بترجعش */
  static void wipe(Context c) { pick(null); p(c).edit().remove("d").commit(); try { KeyStore s = KeyStore.getInstance("AndroidKeyStore"); s.load(null); s.deleteEntry(K); } catch (Exception e) { /* */ } }

  static String sig(Context c, String pkg) {
    try { SigningInfo s = c.getPackageManager().getPackageInfo(pkg, PackageManager.GET_SIGNING_CERTIFICATES).signingInfo; android.content.pm.Signature[] g = s.hasMultipleSigners() ? s.getApkContentsSigners() : s.getSigningCertificateHistory(); return Base64.encodeToString(MessageDigest.getInstance("SHA-256").digest(g[0].toByteArray()), Base64.NO_WRAP); } catch (Exception e) { return ""; }   // g[0] = أول شهادة في التاريخ ⇒ ثابتة لو البنك غيّر مفتاحه رسمياً
  }
  static String app(Context c) { return p(c).getString("app", ""); }
  static void app(Context c, String pkg) { p(c).edit().putString("app", pkg).putString("sig", sig(c, pkg)).commit(); }
  static boolean ours(Context c, String pkg) { String a = app(c), g = p(c).getString("sig", ""); return !a.isEmpty() && a.equals(pkg) && !g.isEmpty() && g.equals(sig(c, pkg)); }
}
