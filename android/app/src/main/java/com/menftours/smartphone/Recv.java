package com.menftours.smartphone;

import android.content.*; import android.database.Cursor; import android.net.Uri; import android.os.*; import android.provider.OpenableColumns; import android.util.Base64; import android.util.Log;
import org.json.*; import java.io.*; import java.util.*;

/** (0.1.8) «مشاركة» إيصال من أي تطبيق (البنك، واتساب، المعرض) ⇒ البرنامج بيفتح «تحويل بين طرفين» والإيصال مرفق. بيتقرا مرة واحدة في الذاكرة ويتبعت لصفحة البرنامج بس، ومفيش حاجة بتتسجل لوحدها */
final class Recv {
  static final int MAX = 15 << 20, ALL = 25 << 20, N = 5;
  static JSONObject last; static long at;   // مستني الصفحة تأكد الاستلام

  static boolean is(Intent i) { return i != null && (Intent.ACTION_SEND.equals(i.getAction()) || Intent.ACTION_SEND_MULTIPLE.equals(i.getAction())) && (i.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) == 0; }
  /** القراءة في الخلفية، والإذن المؤقت للملف شغال طول ما الشاشة موجودة */
  static void take(MainActivity a, Intent i) {
    Update.touched = true; List<Uri> l = new ArrayList<>(); CharSequence tx = null;   // تحديث التطبيق يستنى
    try {
      if (Intent.ACTION_SEND_MULTIPLE.equals(i.getAction())) { ArrayList<Uri> z = i.getParcelableArrayListExtra(Intent.EXTRA_STREAM); if (z != null) l.addAll(z); } else { Uri u = i.getParcelableExtra(Intent.EXTRA_STREAM); if (u != null) l.add(u); }
      tx = i.getCharSequenceExtra(Intent.EXTRA_TEXT);
    } catch (RuntimeException e) { Log.w("SMPhone", "share " + e.getClass().getSimpleName()); }
    String text = tx == null ? "" : tx.toString().substring(0, Math.min(tx.length(), 4000)), hint = i.getType(); Context c = a.getApplicationContext(); Handler ui = new Handler(Looper.getMainLooper());
    new Thread(() -> {
      JSONArray f = new JSONArray(); int sum = 0; String err = l.size() > N ? "يُستلم " + N + " ملفات فقط في المرة" : null;
      for (Uri u : l.subList(0, Math.min(N, l.size()))) try {
        if (!"content".equals(u.getScheme()) || String.valueOf(u.getAuthority()).replaceFirst("^\\d+@", "").startsWith(c.getPackageName())) throw new IOException("uri");   // ملفات تطبيقنا الداخلية ممنوعة: تطبيق تاني ما يقدرش يخلينا نبعتها
        String nm = name(c, u), mm = mime(c.getContentResolver().getType(u), hint, nm); if (mm == null) { err = "الإيصال صورة أو PDF فقط"; continue; }
        ByteArrayOutputStream o = new ByteArrayOutputStream(); byte[] b = new byte[65536]; try (InputStream s = c.getContentResolver().openInputStream(u)) { for (int n; (n = s.read(b)) > 0; ) { o.write(b, 0, n); if (o.size() > MAX || sum + o.size() > ALL) throw new IOException("size"); } }
        if (o.size() == 0) throw new IOException("empty"); sum += o.size(); f.put(new JSONObject().put("name", nm).put("mime", mm).put("data", Base64.encodeToString(o.toByteArray(), Base64.NO_WRAP)));
      } catch (Exception | OutOfMemoryError e) { err = "size".equals(e.getMessage()) ? "الملف أكبر من 15 ميجا" : "تعذّر فتح الملف المشارَك"; Log.w("SMPhone", "share " + e.getClass().getSimpleName() + " " + ("uri".equals(e.getMessage()) ? "uri" : "")); }
      String e1 = err; ui.post(() -> {
        if (e1 != null) MainActivity.toast(a, e1); if (f.length() == 0 && text.trim().isEmpty()) { if (e1 == null) MainActivity.toast(a, "لا يوجد ملف في المشاركة"); return; }
        try { last = new JSONObject().put("ev", "share").put("id", UUID.randomUUID().toString()).put("files", f).put("text", f.length() > 0 ? "" : text); at = SystemClock.elapsedRealtime(); } catch (JSONException e) { return; }
        Log.i("SMPhone", "share in " + f.length()); a.pushShare();
      });
    }).start();
  }
  static String name(Context c, Uri u) {
    String n = null; try (Cursor q = c.getContentResolver().query(u, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) { if (q != null && q.moveToFirst()) n = q.getString(0); } catch (RuntimeException e) { /* مزوّد من غير اسم */ }
    n = n == null ? "" : n.replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]", "_").trim(); return n.isEmpty() ? "إيصال" : n.length() > 120 ? n.substring(n.length() - 120) : n;
  }
  static String mime(String m, String hint, String n) {
    for (String x : new String[]{m, hint}) if (x != null && x.toLowerCase(Locale.ROOT).matches("application/pdf|image/(jpe?g|png|gif|webp|bmp|tiff|heic|heif|avif)")) return x.toLowerCase(Locale.ROOT);
    java.util.regex.Matcher r = java.util.regex.Pattern.compile("\\.(pdf|jpe?g|png|webp)$").matcher(n.toLowerCase(Locale.ROOT)); return !r.find() ? null : r.group(1).equals("pdf") ? "application/pdf" : "image/" + (r.group(1).equals("jpg") ? "jpeg" : r.group(1));
  }
}
