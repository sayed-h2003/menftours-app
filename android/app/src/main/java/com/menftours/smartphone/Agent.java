package com.menftours.smartphone;

import android.app.*; import android.app.job.*; import android.content.*; import android.os.*; import android.util.Log;
import org.json.*; import java.io.*; import java.net.*; import java.util.*;

/** (928) التطبيق في الخلفية: بيسأل السحابة بمفتاح الجهاز (بيقرا تنبيهات صاحبه بس) ⇒ إشعارات. ولو «الموبايل الاحتياطي» شغال (Spare) بياخد مهمة البنك بمفتاحها المؤقت. */
public class Agent extends JobService {
  static final String CH = "ntf"; static final int JOB = 41;
  static SharedPreferences p(Context c) { return c.getSharedPreferences("agent", 0); }
  static boolean has(Context c) { return p(c).getString("key", "").matches("[a-f0-9]{64}"); }
  static boolean spare(Context c) { return has(c) && p(c).getBoolean("spare", false); }
  static boolean free(Context c) { return c.getSystemService(PowerManager.class).isIgnoringBatteryOptimizations(c.getPackageName()); }

  /** إعدادات من البرنامج: {on, url, key?, spare, hide} */
  static void set(Context c, JSONObject m) {
    if (!m.optBoolean("on")) { clear(c); return; }
    JSONObject t = new JSONObject(); try { t.put("url", m.optString("url")).put("kind", "balance").put("key", m.optString("key", p(c).getString("key", ""))); } catch (JSONException e) { return; }
    if (Job.check(t) != null || !t.optString("key").matches("[a-f0-9]{64}")) return;
    p(c).edit().putString("url", t.optString("url")).putString("key", t.optString("key")).putBoolean("spare", m.optBoolean("spare")).putBoolean("hide", m.optBoolean("hide", true)).apply();
    plan(c); new Thread(() -> { if (!Spare.up) tick(c, false); }).start();   // أول اتصال فوراً ⇒ الإشعار اللحظي بيتجهّز
  }
  static void clear(Context c) { p(c).edit().clear().apply(); c.getSystemService(JobScheduler.class).cancel(JOB); c.stopService(new Intent(c, Spare.class)); Spare.alarm(c, 0); }
  static void plan(Context c) {
    if (!has(c)) return; JobScheduler s = c.getSystemService(JobScheduler.class);
    if (s.getPendingJob(JOB) == null) s.schedule(new JobInfo.Builder(JOB, new ComponentName(c, Agent.class)).setPeriodic(15 * 60_000L).setPersisted(true).setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).build());
    if (spare(c)) Spare.start(c); else c.stopService(new Intent(c, Spare.class));
  }
  static JSONObject state(Context c) throws JSONException { return new JSONObject().put("key", has(c)).put("spare", spare(c)).put("batt", free(c)).put("hide", p(c).getBoolean("hide", true)).put("push", !p(c).getString("tok", "").isEmpty()).put("ntf", c.getSystemService(NotificationManager.class).areNotificationsEnabled()); }

  @Override public boolean onStartJob(JobParameters j) { new Thread(() -> { try { if (spare(this) && !Spare.up) plan(this); if (!Spare.up) tick(this, false); } catch (Exception e) { Log.w("SMPhone", "agent " + e); } jobFinished(j, false); }).start(); return true; }
  @Override public boolean onStopJob(JobParameters j) { return false; }

  /** نداء واحد ⇒ ثواني لحد اللي بعده */
  static synchronized int tick(Context c, boolean ready) {
    String rd = p(c).getString("rd", ""), key = p(c).getString("key", ""), url = p(c).getString("url", ""); if (!has(c)) return 0;
    try {
      HttpURLConnection h = (HttpURLConnection) new URL(url + "/agent").openConnection(); h.setRequestMethod("POST"); h.setConnectTimeout(15000); h.setReadTimeout(25000); h.setDoOutput(true); h.setUseCaches(false);
      h.setRequestProperty("Authorization", "Bearer " + key); h.setRequestProperty("Content-Type", "application/json"); h.getOutputStream().write(new JSONObject().put("ready", ready).put("tok", p(c).getString("tok", "")).put("ack", new JSONObject(p(c).getString("ack", "{}")).put("rd", rd).put("sh", shown(c))).toString().getBytes("UTF-8"));
      InputStream i = h.getResponseCode() < 400 ? h.getInputStream() : h.getErrorStream(); if (i == null) return 120;
      ByteArrayOutputStream o = new ByteArrayOutputStream(); byte[] b = new byte[8192]; for (int n; (n = i.read(b)) > 0 && o.size() < 262144; ) o.write(b, 0, n); i.close();
      JSONObject r = new JSONObject(o.toString("UTF-8"));
      if ("key".equals(r.optString("why"))) { if (key.equals(p(c).getString("key", ""))) clear(c); return 0; }   // اتلغى من البرنامج
      if (!r.optBoolean("ok")) return 120; if (r.optBoolean("retok")) Push.renew(c, r.optJSONObject("fcm")); else Push.cfg(c, r.optJSONObject("fcm"));
      if (r.optBoolean("rdok")) rdDone(c, rd); JSONArray g = r.optJSONArray("gone"); if (g != null) for (int x = 0; x < g.length(); x++) hide(c, g.optString(x));   // اتقرا من مكان تاني
      JSONArray a = r.optJSONArray("news"); if (a != null) for (int x = 0; x < a.length(); x++) { JSONObject n = a.getJSONObject(x); show(c, n.optString("id"), n.optString("k"), n.optString("t"), n.optString("r")); }
      if (r.optInt("more") > 0) show(c, "more" + r.optJSONObject("ack"), "", "يوجد " + r.optInt("more") + " تنبيه آخر في الجرس"); if (r.has("ack")) p(c).edit().putString("ack", r.getJSONObject("ack").toString()).apply();   // استلمنا ⇒ التأكيد مع السؤال الجاي
      JSONObject j = r.optJSONObject("job"); if (j != null) { j.put("url", url); String bad = Job.check(j); if (bad != null) Job.fail(j, bad); else new Handler(Looper.getMainLooper()).post(() -> { try { Job.start(c, j, null); } catch (Exception e) { Log.w("SMPhone", "spare run " + e); Job.fail(j, "bg"); } }); }
      return Math.max(30, Math.min(3600, r.optInt("next", 900)));
    } catch (Exception e) { Log.w("SMPhone", "tick " + e.getClass().getSimpleName()); return 120; }
  }

  // ── «تمت القراءة» (زي واتساب) ──
  static void hide(Context c, String id) { c.getSystemService(NotificationManager.class).cancel("n" + id, 5); }
  /** أرقام الإشعارات الظاهرة دلوقتي ⇒ السحابة بترد باللي اتقرا من مكان تاني */
  static String shown(Context c) { StringBuilder s = new StringBuilder(); for (android.service.notification.StatusBarNotification n : c.getSystemService(NotificationManager.class).getActiveNotifications()) if (n.getId() == 5 && n.getTag() != null && n.getTag().startsWith("n") && !n.getTag().startsWith("nmore")) s.append(s.length() > 0 ? "," : "").append(n.getTag().substring(1)); return s.toString(); }
  /** من البرنامج: ["id",…] أو ["*"] */
  static void seen(Context c, JSONArray a) { if (a == null) return; if ("*".equals(a.optString(0))) { for (android.service.notification.StatusBarNotification n : c.getSystemService(NotificationManager.class).getActiveNotifications()) if (n.getId() == 5 && n.getTag() != null && !n.getTag().matches("n(msg|F)\\d+")) c.getSystemService(NotificationManager.class).cancel(n.getTag(), 5); return; } for (int x = 0; x < a.length(); x++) hide(c, a.optString(x)); }
  static void rdAdd(Context c, String id) { synchronized (Read.class) { String z = p(c).getString("rd", ""); if (("," + z + ",").contains("," + id + ",")) return; String[] l = (id + (z.isEmpty() ? "" : "," + z)).split(","); p(c).edit().putString("rd", String.join(",", l.length > 50 ? Arrays.copyOf(l, 50) : l)).commit(); } }
  static void rdDone(Context c, String sent) { synchronized (Read.class) { List<String> l = new ArrayList<>(Arrays.asList(p(c).getString("rd", "").split(","))); l.removeAll(Arrays.asList(sent.split(","))); p(c).edit().putString("rd", String.join(",", l)).commit(); } }
  /** زرار الإشعار: يختفي فوراً ويتسجّل مقروء (من غير نت ⇒ بيتبعت مع أول اتصال) */
  public static class Read extends BroadcastReceiver { @Override public void onReceive(Context c, Intent i) {
    String id = i.getStringExtra("id"); if (id == null || !i.getAction().startsWith("read.")) return; hide(c, id); if (id.startsWith("more")) return; rdAdd(c, id);
    PendingResult r = goAsync(); Context x = c.getApplicationContext(); new Thread(() -> { try { tick(x, Spare.up && !Job.running()); } finally { r.finish(); } }).start();
  } }

  /** كل تنبيه بيظهر مرة واحدة سواء جه من الخلفية أو من البرنامج وهو مفتوح */
  static synchronized void show(Context c, String id, String k, String t) { show(c, id, k, t, ""); }
  static synchronized void show(Context c, String id, String k, String t, String r) {
    if (id.isEmpty() || t.isEmpty()) return; id = id.replaceAll("[^A-Za-z0-9_.:-]", ""); String z = p(c).getString("seen", ""); if (("," + z + ",").contains("," + id + ",")) return;
    String[] l = (id + "," + z).split(","); p(c).edit().putString("seen", String.join(",", Arrays.copyOf(l, Math.min(l.length, 80), String[].class)).replaceAll(",null", "")).apply();
    NotificationManager n = c.getSystemService(NotificationManager.class); n.createNotificationChannel(new NotificationChannel(CH, "تنبيهات البرنامج", NotificationManager.IMPORTANCE_DEFAULT));
    PendingIntent pi = PendingIntent.getActivity(c, id.hashCode(), new Intent(c, MainActivity.class).setAction("ntf." + id).putExtra("nid", id).putExtra("nk", k).putExtra("nt", t).putExtra("nr", r), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    boolean hide = p(c).getBoolean("hide", true); String s = t.replaceAll("\\s+", " ").trim();
    Notification pub = new Notification.Builder(c, CH).setSmallIcon(android.R.drawable.ic_popup_reminder).setContentTitle("Smart Manager").setContentText("لديك تنبيه جديد").build();
    n.notify("n" + id, 5, new Notification.Builder(c, CH).setSmallIcon(android.R.drawable.ic_popup_reminder).setContentTitle("Smart Manager").setContentText(s).setStyle(new Notification.BigTextStyle().bigText(s)).setContentIntent(pi).setAutoCancel(true)
      .addAction(new Notification.Action.Builder(null, "تمت القراءة", PendingIntent.getBroadcast(c, id.hashCode(), new Intent(c, Read.class).setAction("read." + id).putExtra("id", id), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT)).build())
      .setVisibility(hide ? Notification.VISIBILITY_PRIVATE : Notification.VISIBILITY_PUBLIC).setPublicVersion(pub).build());
  }
}
