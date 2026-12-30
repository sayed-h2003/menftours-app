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
  static boolean has(Context c) { return Masar.p(c).contains("lg"); }
  static boolean put(Context c, String u, String p) {
    try { Cipher x = Cipher.getInstance("AES/GCM/NoPadding"); x.init(Cipher.ENCRYPT_MODE, key(true)); byte[] b = x.doFinal((u + "\n" + p).getBytes("UTF-8")); return Masar.p(c).edit().putString("lg", Base64.encodeToString(x.getIV(), Base64.NO_WRAP) + "." + Base64.encodeToString(b, Base64.NO_WRAP)).commit(); } catch (Exception e) { return false; }
  }
  static String[] get(Context c) {
    try { String[] s = Masar.p(c).getString("lg", "").split("\\."); if (s.length != 2) return null; Cipher x = Cipher.getInstance("AES/GCM/NoPadding"); x.init(Cipher.DECRYPT_MODE, key(false), new GCMParameterSpec(128, Base64.decode(s[0], Base64.NO_WRAP))); String[] o = new String(x.doFinal(Base64.decode(s[1], Base64.NO_WRAP)), "UTF-8").split("\n", 2); return o.length == 2 ? o : null; } catch (Exception e) { clear(c); return null; }
  }
  static boolean same(Context c, String u, String p) { String[] o = get(c); return o != null && o[0].equals(u) && o[1].equals(p); }
  static void clear(Context c) { Masar.p(c).edit().remove("lg").apply(); try { KeyStore s = KeyStore.getInstance("AndroidKeyStore"); s.load(null); s.deleteEntry(K); } catch (Exception e) { /* */ } }
}
