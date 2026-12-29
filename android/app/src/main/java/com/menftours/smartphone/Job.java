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
  /** المهمة ما بدأتش أو وقعت برّه Node ⇒ بنقفلها في السحابة بنفس مفتاحها علشان ما تفضلش محجوزة */
  static void fail(JSONObject j, String why) {
    if (j == null || j.has("test")) return;
    new Thread(() -> { for (int i = 0; i < 3; i++) try {
      java.net.HttpURLConnection c = (java.net.HttpURLConnection) new java.net.URL(j.getString("url") + "/done").openConnection(); c.setRequestMethod("POST"); c.setConnectTimeout(10000); c.setReadTimeout(15000); c.setDoOutput(true);
      c.setRequestProperty("Authorization", "Bearer " + j.getString("key")); c.setRequestProperty("Content-Type", "application/json");
      c.getOutputStream().write(new JSONObject().put("ok", false).put("rc", 1).put("err", "app " + why).toString().getBytes("UTF-8")); if (c.getResponseCode() < 500) return;
    } catch (Exception e) { try { Thread.sleep(1500); } catch (InterruptedException x) { return; } } }).start();
  }
  /** أندرويد قفل عملية البنك في نص المهمة ⇒ نقفل المهمة في السحابة فوراً ونبلّغ الشاشة (بدل انتظار 3 دقايق) */
  private static ServiceConnection w; private static volatile boolean alive;   // alive = المهمة دي بعتت أي رسالة
  private static void watch(Context c, JSONObject j, ResultReceiver r) {
    if (w != null) return;   // مهمة شغالة ومتراقبة ⇒ الخدمة بترفض الجديدة بنفسها
    ServiceConnection x = new ServiceConnection() {
      @Override public void onServiceConnected(ComponentName n, IBinder b) { /* */ }
      @Override public void onServiceDisconnected(ComponentName n) {
        if (w != this) return;
        // العملية القديمة بتقفل بعد مهمتها ⇒ أندرويد بيبدأ الجديدة لوحده؛ نستنى 25 ث قبل ما نحكم
        if (!alive) { new Handler(Looper.getMainLooper()).postDelayed(() -> { if (w == this && !alive) dead(); }, 25000); return; } dead();
      }
      void dead() {
        ended(c); fail(j, "killed"); String s = "{\"ev\":\"done\",\"kind\":\"" + j.optString("kind") + "\",\"ok\":false,\"rc\":9,\"err\":\"killed\"}";
        if (BuildConfig.DEBUG) android.util.Log.i("SMPHOST", s); if (r != null) { Bundle b = new Bundle(); b.putString("m", s); r.send(1, b); }
      }
    };
    alive = false; w = x; if (!c.bindService(new Intent(c, BankService.class), x, 0)) w = null;
  }
  static void ended(Context c) { ServiceConnection x = w; w = null; if (x != null) try { c.unbindService(x); } catch (Exception e) { /* */ } }
  static void start(Context c, JSONObject j, ResultReceiver r) {
    ResultReceiver r0 = r; Context ac = c.getApplicationContext();
    r = new ResultReceiver(new Handler(Looper.getMainLooper())) { @Override protected void onReceiveResult(int k, Bundle b) { String s = b == null ? "" : String.valueOf(b.getString("m")); alive = true; if (s.contains("\"ev\":\"done\"")) ended(ac); if (r0 != null) r0.send(k, b); } };
    Intent i = new Intent(c, BankService.class).setAction("run").putExtra("job", j.toString());
    { Parcel p = Parcel.obtain(); r.writeToParcel(p, 0); p.setDataPosition(0); i.putExtra("r", ResultReceiver.CREATOR.createFromParcel(p)); p.recycle(); }   // نسخة عامة تعدّي بين العمليتين
    c.startForegroundService(i); watch(ac, j, r0);
  }
}
