package com.menftours.smartphone;

import android.content.Context; import android.security.keystore.*; import android.util.Base64;
import java.security.KeyStore; import javax.crypto.*; import javax.crypto.spec.GCMParameterSpec;

/** (0.1.6) بيانات دخول مسار: على الموبايل ده بس، مشفّرة بمفتاح جوه Android Keystore (ما بيطلعش من الجهاز)، وما بتتبعتش لأي سيرفر. */
class Cred {
  static final String K = "smp_masar_login";
  static SecretKey key(boolean make) throws Exception {
    KeyStore s = KeyStore.getInstance("AndroidKeyStore"); s.load(null); SecretKey k = (SecretKey) s.getKey(K, null); if (k != null || !make) return k;
    KeyGenerator g = KeyGenerator.getInstance("AES", "AndroidKeyStore"); g.init(new KeyGenParameterSpec.Builder(K, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT).setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build()); return g.generateKey();
  }
  /** (0.1.14) بيانات لكل وكيل: "lg" = القديم من غير وكيل، و"lg:كود" لكل وكيل */
  static String slot(String ag) { return ag == null || ag.isEmpty() ? "lg" : "lg:" + ag; }
  static boolean has(Context c) { for (String k : Masar.p(c).getAll().keySet()) if (k.equals("lg") || k.startsWith("lg:")) return true; return false; }
  static boolean has(Context c, String ag) { return Masar.p(c).contains(slot(ag)); }
  static boolean put(Context c, String ag, String u, String p) {
    try { Cipher x = Cipher.getInstance("AES/GCM/NoPadding"); x.init(Cipher.ENCRYPT_MODE, key(true)); byte[] b = x.doFinal((u + "\n" + p).getBytes("UTF-8")); return Masar.p(c).edit().putString(slot(ag), Base64.encodeToString(x.getIV(), Base64.NO_WRAP) + "." + Base64.encodeToString(b, Base64.NO_WRAP)).commit(); } catch (Exception e) { return false; }
  }
  static String[] get(Context c, String ag) {
    try { String[] s = Masar.p(c).getString(slot(ag), "").split("\\."); if (s.length != 2) return null; Cipher x = Cipher.getInstance("AES/GCM/NoPadding"); x.init(Cipher.DECRYPT_MODE, key(false), new GCMParameterSpec(128, Base64.decode(s[0], Base64.NO_WRAP))); String[] o = new String(x.doFinal(Base64.decode(s[1], Base64.NO_WRAP)), "UTF-8").split("\n", 2); return o.length == 2 ? o : null; } catch (Exception e) { clear(c); return null; }
  }
  static boolean same(Context c, String ag, String u, String p) { String[] o = get(c, ag); return o != null && o[0].equals(u) && o[1].equals(p); }
  static void clear(Context c) { android.content.SharedPreferences.Editor e0 = Masar.p(c).edit(); for (String k : Masar.p(c).getAll().keySet()) if (k.equals("lg") || k.startsWith("lg:")) e0.remove(k); e0.apply(); try { KeyStore s = KeyStore.getInstance("AndroidKeyStore"); s.load(null); s.deleteEntry(K); } catch (Exception e) { /* */ } }
}
