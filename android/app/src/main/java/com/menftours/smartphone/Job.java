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
  /** مراقبة لكل مهمة لوحدها: أندرويد قفل عملية البنك في نص المهمة ⇒ نقفلها في السحابة فوراً ونبلّغ الشاشة (بدل انتظار 3 دقايق) */
  private static final class Watch implements ServiceConnection {
    final Context c; final JSONObject j; final ResultReceiver r; final Handler ui = new Handler(Looper.getMainLooper()); boolean alive, over;
    Watch(Context c, JSONObject j, ResultReceiver r) { this.c = c; this.j = j; this.r = r; }
    void msg(Bundle b) {
      String s = b == null ? "" : String.valueOf(b.getString("m")); alive = true; if (over) return;
      if (s.contains("\"ev\":\"done\"") || s.contains("\"ev\":\"refused\"")) end(); if (r != null) r.send(1, b);
    }
    void end() { over = true; try { c.unbindService(this); } catch (Exception e) { /* */ } if (cur == this) cur = null; }
    @Override public void onServiceConnected(ComponentName n, IBinder b) { /* */ }
    // التطبيق في الخلفية بيتجمّد ⇒ «خلصت» ممكن توصل بعد قفل العملية بلحظة · والعملية القديمة بتقفل بعد مهمتها فأندرويد بيبدأ الجديدة لوحده ⇒ نستنى قبل ما نحكم
    @Override public void onServiceDisconnected(ComponentName n) { boolean a = alive; ui.postDelayed(() -> { if (!over && (a || !alive)) dead(); }, a ? 2500 : 25000); }
    void dead() {
      String s = "{\"ev\":\"done\",\"kind\":\"" + j.optString("kind") + "\",\"ok\":false,\"rc\":9,\"err\":\"killed\"}"; end(); fail(j, "killed");
      if (BuildConfig.DEBUG) android.util.Log.i("SMPHOST", s); if (r != null) { Bundle b = new Bundle(); b.putString("m", s); r.send(1, b); }
    }
  }
  private static Watch cur;
  static boolean running() { return cur != null; }
  static void start(Context c, JSONObject j, ResultReceiver r) {
    Watch w = new Watch(c.getApplicationContext(), j, r); if (cur == null) cur = w;
    ResultReceiver rr = new ResultReceiver(w.ui) { @Override protected void onReceiveResult(int k, Bundle b) { w.msg(b); } };
    Parcel p = Parcel.obtain(); rr.writeToParcel(p, 0); p.setDataPosition(0);   // نسخة عامة تعدّي بين العمليتين
    Intent i = new Intent(c, BankService.class).setAction("run").putExtra("job", j.toString()).putExtra("r", ResultReceiver.CREATOR.createFromParcel(p)); p.recycle();
    c.startForegroundService(i); w.c.bindService(new Intent(w.c, BankService.class), w, 0);
  }
}
