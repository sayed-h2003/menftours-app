package com.menftours.smartphone;

import android.app.*; import android.app.job.*; import android.content.*; import android.content.pm.PackageInstaller; import android.net.Uri; import android.os.*; import android.provider.Settings; import android.util.Log; import android.widget.Toast;
import org.json.JSONObject; import java.io.*; import java.net.*; import java.security.MessageDigest;

/** تحديث التطبيق من جواه: manifest.json بجنب ملف التثبيت {code, ver, sha256, size, notes, file} ⇒ إشعار + شاشة ⇒ تنزيل بالبصمة ⇒ مثبّت أندرويد (بيرفض أي ملف مش بنفس توقيعنا). */
public class Update extends JobService {
  static final String CH = "upd"; static final int NU = 3; static final Handler UI = new Handler(Looper.getMainLooper());
  static JSONObject avail; static boolean busy; static long asked;

  // ── الفحص: مع فتح التطبيق (كل 6 ساعات) + كل 12 ساعة في الخلفية ──
  static void schedule(Context c) {
    JobScheduler s = c.getSystemService(JobScheduler.class); if (s.getPendingJob(31) != null) return;
    s.schedule(new JobInfo.Builder(31, new ComponentName(c, Update.class)).setPeriodic(12 * 3600_000L).setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).build());
  }
  @Override public boolean onStartJob(JobParameters p) { new Thread(() -> { JSONObject m = fetch(); if (m != null) note(this, m); jobFinished(p, false); }).start(); return true; }
  @Override public boolean onStopJob(JobParameters p) { return false; }
  static void check(Activity a) {
    SharedPreferences p = a.getSharedPreferences("dev", 0); long now = System.currentTimeMillis();
    if (avail != null) { ask(a); return; }
    if (Math.abs(now - p.getLong("upd", 0)) < (BuildConfig.DEBUG ? 0 : 6 * 3600_000L)) return;
    new Thread(() -> { JSONObject m = fetch(); if (m == null) return; p.edit().putLong("upd", now).apply(); if (m.length() == 0) return; avail = m; note(a, m); UI.post(() -> ask(a)); }).start();
  }
  /** زرار «البحث عن تحديث» في «حول التطبيق»: من غير انتظار الـ6 ساعات */
  static void now(Activity a) {
    toast(a, "جارٍ البحث عن تحديث…"); new Thread(() -> { JSONObject m = fetch(); UI.post(() -> { if (a.isFinishing()) return; if (m == null) toast(a, "تعذّر الاتصال — أعد المحاولة"); else if (m.length() == 0) toast(a, "لديك أحدث إصدار"); else { avail = m; asked = 0; ask(a); } }); }).start();
  }
  /** null = فشل الاتصال · {} = مفيش جديد */
  static JSONObject fetch() {
    try (InputStream i = open(BuildConfig.UPD)) {
      ByteArrayOutputStream o = new ByteArrayOutputStream(); byte[] b = new byte[4096]; for (int n; (n = i.read(b)) > 0 && o.size() < 65536; ) o.write(b, 0, n);
      JSONObject m = new JSONObject(o.toString("UTF-8")); return m.getInt("code") > BuildConfig.VERSION_CODE && m.getString("sha256").matches("[a-f0-9]{64}") && m.getString("file").matches("[A-Za-z0-9._-]+\\.apk") ? m : new JSONObject();
    } catch (Exception e) { Log.w("SMPhone", "upd " + e); return null; }
  }
  static InputStream open(String u) throws IOException {
    HttpURLConnection c = (HttpURLConnection) new URL(u).openConnection(); c.setConnectTimeout(15000); c.setReadTimeout(30000); c.setUseCaches(false);
    if (c.getResponseCode() != 200) throw new IOException("http " + c.getResponseCode()); return c.getInputStream();
  }
  static void note(Context c, JSONObject m) {
    if (m.length() == 0) return; NotificationManager n = c.getSystemService(NotificationManager.class); n.createNotificationChannel(new NotificationChannel(CH, "تحديثات التطبيق", NotificationManager.IMPORTANCE_DEFAULT));
    PendingIntent p = PendingIntent.getActivity(c, 31, new Intent(c, MainActivity.class).putExtra("upd", true), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    n.notify(NU, new Notification.Builder(c, CH).setSmallIcon(android.R.drawable.stat_sys_download_done).setContentTitle("يوجد تحديث للتطبيق").setContentText("الإصدار " + m.optString("ver") + " — اضغط للتحديث").setContentIntent(p).setAutoCancel(true).setOnlyAlertOnce(true).build());
  }
  static void ask(Activity a) {
    if (a.isFinishing() || busy || avail == null || System.currentTimeMillis() - asked < 6 * 3600_000L) return; asked = System.currentTimeMillis(); String nt = avail.optString("notes");
    new AlertDialog.Builder(a).setTitle("يوجد تحديث للتطبيق").setMessage("الإصدار " + avail.optString("ver") + " (الحالي " + BuildConfig.VERSION_NAME + ")" + (nt.isEmpty() ? "" : "\n\n" + nt))
      .setPositiveButton("تحديث الآن", (d, w) -> go(a)).setNegativeButton("لاحقاً", null).show();
  }

  // ── التنزيل والتثبيت ──
  static void go(Activity a) {
    if (Job.running()) { toast(a, "توجد مهمة بنك تعمل الآن — حدّث التطبيق بعد انتهائها"); asked = 0; return; }
    if (!a.getPackageManager().canRequestPackageInstalls()) { asked = 0; toast(a, "فعّل «السماح من هذا المصدر» ثم ارجع واضغط تحديث"); a.startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + a.getPackageName()))); return; }
    if (busy) return; busy = true; JSONObject m = avail; Context c = a.getApplicationContext();
    ProgressDialog d = new ProgressDialog(a); d.setMessage("جارٍ تنزيل التحديث…"); d.setProgressStyle(ProgressDialog.STYLE_HORIZONTAL); d.setMax(100); d.setCancelable(false); d.show();
    new Thread(() -> {
      String err = null; File f = new File(c.getCacheDir(), "update.apk");
      try {
        MessageDigest h = MessageDigest.getInstance("SHA-256"); long size = m.optLong("size"), got = 0; byte[] b = new byte[131072];
        try (InputStream i = open(BuildConfig.UPD.substring(0, BuildConfig.UPD.lastIndexOf('/') + 1) + m.getString("file")); OutputStream o = new FileOutputStream(f)) {
          for (int n; (n = i.read(b)) > 0; ) { o.write(b, 0, n); h.update(b, 0, n); got += n; if (got > 300L << 20) throw new IOException("size"); int pc = size > 0 ? (int) (got * 100 / size) : 0; UI.post(() -> d.setProgress(pc)); }
        }
        StringBuilder x = new StringBuilder(); for (byte y : h.digest()) x.append(String.format(java.util.Locale.ROOT, "%02x", y)); if (!x.toString().equals(m.getString("sha256"))) throw new IOException("sha");
        PackageInstaller pi = c.getPackageManager().getPackageInstaller(); PackageInstaller.SessionParams sp = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL); sp.setAppPackageName(c.getPackageName());
        int id = pi.createSession(sp);
        try (PackageInstaller.Session s = pi.openSession(id)) {
          try (OutputStream o = s.openWrite("a", 0, f.length()); InputStream i = new FileInputStream(f)) { for (int n; (n = i.read(b)) > 0; ) o.write(b, 0, n); s.fsync(o); }
          s.commit(PendingIntent.getBroadcast(c, 32, new Intent(c, Result.class), PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0)).getIntentSender());
        }
      } catch (Exception e) { Log.w("SMPhone", "upd " + e); err = "sha".equals(e.getMessage()) ? "ملف التحديث غير سليم — أعد المحاولة" : "تعذّر تنزيل التحديث — تأكد من الإنترنت وأعد المحاولة"; }
      f.delete(); String e1 = err; UI.post(() -> { busy = false; try { d.dismiss(); } catch (Exception e) { /* */ } if (e1 != null) { asked = 0; toast(c, e1); } });
    }).start();
  }
  /** رد مثبّت أندرويد: محتاج ضغطة «تثبيت» من المستخدم، أو فشل بسببه */
  public static class Result extends BroadcastReceiver { @Override public void onReceive(Context c, Intent i) { status(c, i); } }   // مش مفتوح لأي تطبيق تاني (exported=false)
  static void status(Context a, Intent i) {
    int s = i.getIntExtra(PackageInstaller.EXTRA_STATUS, -99);
    if (s == PackageInstaller.STATUS_PENDING_USER_ACTION) { Intent k = i.getParcelableExtra(Intent.EXTRA_INTENT); if (k != null) a.startActivity(k.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); }
    else if (s != PackageInstaller.STATUS_SUCCESS) { asked = 0; if (s != PackageInstaller.STATUS_FAILURE_ABORTED && s != -99) toast(a, s == PackageInstaller.STATUS_FAILURE_CONFLICT || s == PackageInstaller.STATUS_FAILURE_INCOMPATIBLE ? "النسخة الجديدة بتوقيع مختلف — احذف التطبيق وثبّته من صفحة التحميل" : "لم يكتمل تثبيت التحديث (" + s + ")"); }
  }
  static void toast(Context c, String t) { Toast.makeText(c, t, Toast.LENGTH_LONG).show(); }
}
