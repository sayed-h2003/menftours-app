package com.menftours.smartphone;

import android.content.*; import android.net.Uri; import android.os.*;
import org.json.*; import java.util.*;

/** مهمة بنك: بتوصل من البرنامج بمفتاح مؤقت (بيموت مع المهمة). مفيش أي سر بيتخزّن على الموبايل. */
final class Job {
  static final Set<String> KINDS = new HashSet<>(Arrays.asList("balance", "transfer"));
  static String worker(Context c) {
    SharedPreferences p = c.getSharedPreferences("dev", 0); String w = p.getString("w", null);
    if (w == null) { w = "ph:" + UUID.randomUUID().toString().replace("-", "").substring(0, 16); p.edit().putString("w", w).apply(); }
    return w;
  }
  static String check(JSONObject j) {
    Uri u = Uri.parse(j.optString("url")); String h = u.getHost() == null ? "" : u.getHost();
    boolean ok = "https".equals(u.getScheme()) && h.matches("[a-z0-9]{20}\\.supabase\\.co") && "/functions/v1/bm/ops".equals(u.getPath());
    if (BuildConfig.DEBUG && "http".equals(u.getScheme()) && h.equals("127.0.0.1")) ok = true;
    if (!ok) return "url"; if (!KINDS.contains(j.optString("kind"))) return "kind";
    if (!BuildConfig.DEBUG && !j.optString("key").matches("[a-f0-9]{64}")) return "key"; return null;
  }
  static void start(Context c, JSONObject j, ResultReceiver r) {
    Intent i = new Intent(c, BankService.class).setAction("run").putExtra("job", j.toString());
    if (r != null) { Parcel p = Parcel.obtain(); r.writeToParcel(p, 0); p.setDataPosition(0); i.putExtra("r", ResultReceiver.CREATOR.createFromParcel(p)); p.recycle(); }   // نسخة عامة تعدّي بين العمليتين
    c.startForegroundService(i);
  }
}
