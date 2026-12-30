package com.menftours.smartphone;

import android.app.*; import android.app.job.*; import android.content.*; import android.content.pm.PackageInstaller; import android.net.Uri; import android.os.*; import android.provider.Settings; import android.util.Log; import android.widget.Toast;
import org.json.JSONObject; import java.io.*; import java.net.*; import java.security.MessageDigest;

/** تحديث التطبيق من جواه: manifest.json بجنب ملف التثبيت {code, ver, sha256, size, notes, file} ⇒ إشعار + شاشة ⇒ تنزيل بالبصمة ⇒ مثبّت أندرويد (بيرفض أي ملف مش بنفس توقيعنا). */
public class Update extends JobService {
  static final String CH = "upd"; static final int NU = 3; static final Handler UI = new Handler(Looper.getMainLooper());
  static JSONObject avail; static volatile boolean busy; static long asked;

  // ── الفحص: مع فتح التطبيق (كل 6 ساعات) + كل 12 ساعة في الخلفية ──
  static void schedule(Context c) {
    JobScheduler s = c.getSystemService(JobScheduler.class); if (s.getPendingJob(31) != null) return;
    s.schedule(new JobInfo.Builder(31, new ComponentName(c, Update.class)).setPeriodic(12 * 3600_000L).setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).build());
  }
  @Override public boolean onStartJob(JobParameters p) {
    if (p.getJobId() == 33 && avail != null) { put(this); return false; }
    new Thread(() -> { JSONObject m = fetch(); if (m != null && m.length() > 0) { avail = m; if (!can(this, m) || !file(this).exists() && getSystemService(android.net.ConnectivityManager.class).isActiveNetworkMetered() || !pull(this, m, null)) note(this, m); else UI.post(() -> put(this)); } jobFinished(p, false); }).start(); return true;   // في الخلفية: التنزيل على واي فاي بس
  }
  @Override public boolean onStopJob(JobParameters p) { return false; }
  // ── التلقائي (0.1.6): مع كل فتح بيبحث وينزّل ويثبّت لوحده. المستخدم بدأ يشتغل أو مهمة بنك/مزامنة مسار شغالة ⇒ بيستنى لحد ما يسيب التطبيق 10 دقائق (أو الفتحة الجاية) علشان ما يضيّعش شغله ──
  static final long AWAY = BuildConfig.DEBUG ? 20_000L : 600_000L;
  static volatile boolean touched, ready; static int front; static long last;
  static SharedPreferences dev(Context c) { return c.getSharedPreferences("dev", 0); }
  static boolean auto(Context c) { return dev(c).getBoolean("autoupd", true); }
  /** (0.1.10) OPPO/realme/OnePlus بيعلّقوا التثبيت الصامت من غير رد ⇒ أي تثبيت بعده بيقف لحد إعادة التشغيل. هناك بنسأل ونفتح شاشة التثبيت العادية. وأي موبايل تاني محاولته الصامتة ما ردّتش (qpend) ⇒ نفس المعاملة */
  static boolean silent(Context c) { SharedPreferences d = dev(c); if (!busy && d.getInt("qpend", 0) == BuildConfig.VERSION_CODE) d.edit().putBoolean("nosilent", true).remove("qpend").commit(); return !d.getBoolean("nosilent", false) && !(Build.MANUFACTURER + " " + Build.BRAND).toLowerCase(java.util.Locale.ROOT).matches(".*(oppo|realme|oneplus).*"); }
  static boolean can(Context c, JSONObject m) { return silent(c) && auto(c) && c.getPackageManager().canRequestPackageInstalls() && dev(c).getInt("try" + m.optInt("code"), 0) < 3; }   // 3 محاولات فاشلة ⇒ يرجع يسأل
  static void tried(Context c, JSONObject m) { String k = "try" + m.optInt("code"); dev(c).edit().putInt(k, dev(c).getInt(k, 0) + 1).commit(); }
  static File file(Context c) { return new File(c.getCacheDir(), "update.apk"); }
  static void check(Activity a) {
    if (viewing > 0) return; if (ready && avail != null && can(a, avail)) { put(a); return; } if (avail != null && !can(a, avail)) { ask(a); return; }
    long now = SystemClock.elapsedRealtime(); if (last > 0 && now - last < 900_000L) return; last = now;
    new Thread(() -> { JSONObject m = fetch(); if (m == null) { last = 0; return; } if (m.length() == 0) return; avail = m; if (can(a, m)) { if (pull(a.getApplicationContext(), m, null)) UI.post(() -> put(a)); } else { note(a, m); UI.post(() -> ask(a)); } }).start();
  }
  /** التثبيت لو الوقت مناسب (على الخيط الرئيسي) */
  static void put(Context c) { put(c, false); }
  static void put(Context c, boolean now) {
    JSONObject m = avail; Log.i("SMPhone", "upd put r=" + ready + " b=" + busy + " f=" + front + " t=" + touched); if (!ready || busy || manual || viewing > 0 || m == null || !can(c, m) || Job.running() || MzKeep.up) return;
    if (front > 0 && touched && !now) {   // (0.1.9) سؤال واضح بدل رسالة بتعدّي: يثبّت دلوقتي أو يستنى لما يسيب التطبيق
      if (!told) { told = true; if (c instanceof Activity && !((Activity) c).isFinishing()) Msg.show((Activity) c, "التحديث جاهز للتثبيت", "الإصدار " + m.optString("ver") + " نزل على موبايلك. التثبيت يستغرق لحظات ويغلق التطبيق — احفظ ما تعمل عليه أولاً.\nإذا اخترت «لاحقاً» يُثبَّت تلقائياً بعد أن تترك التطبيق 10 دقائق.", null, "تثبيت الآن", "لاحقاً", false, (y, x) -> { if (y) put(c, true); });
        else toast(c, "نزل تحديث التطبيق وسيُثبَّت تلقائياً بعد أن تنتهي وتخرج"); }
      return;
    }
    if (front > 0) toast(c, "جارٍ تثبيت تحديث التطبيق — افتحه من جديد بعد لحظات"); busy = true; tried(c, m); dev(c).edit().putBoolean("autodone", true).putInt("qpend", BuildConfig.VERSION_CODE).commit(); Context x = c.getApplicationContext();
    new Thread(() -> { try { install(x, true); UI.postDelayed(() -> busy = false, 120_000L); } catch (Exception e) { Log.w("SMPhone", "upd " + e); busy = false; } }).start();   // التثبيت شغال ⇒ محاولة تانية ما تلغيهوش
  }
  static boolean told; static long gone;
  static void seen(boolean in, Context c) {
    JobScheduler s = c.getSystemService(JobScheduler.class); if (in) { if (front++ == 0) { s.cancel(33); if (gone > 0 && SystemClock.elapsedRealtime() - gone > AWAY) { touched = false; told = false; } } return; }   // (0.1.9) رجع بعد 10 دقائق = فتحة جديدة (العملية بتفضل عايشة مع الإشعارات فالعلامة ما كانتش بتتمسح أبداً ⇒ التحديث ما كانش بيتثبّت)
    if (front > 0 && --front == 0) gone = SystemClock.elapsedRealtime(); if (front == 0 && ready) s.schedule(new JobInfo.Builder(33, new ComponentName(c, Update.class)).setMinimumLatency(600_000L).setOverrideDeadline(1200_000L).build());
  }
  /** بعد التحديث: إشعار للفتح (أندرويد ما بيسمحش للتطبيق يفتح نفسه) */
  static void done(Context c) {
    if (!dev(c).getBoolean("autodone", false)) return; dev(c).edit().remove("autodone").apply(); NotificationManager n = c.getSystemService(NotificationManager.class); n.createNotificationChannel(new NotificationChannel(CH, "تحديثات التطبيق", NotificationManager.IMPORTANCE_DEFAULT));
    n.notify(NU, new Notification.Builder(c, CH).setSmallIcon(android.R.drawable.stat_sys_download_done).setContentTitle("تم تحديث التطبيق").setContentText("الإصدار " + BuildConfig.VERSION_NAME + " — اضغط للفتح").setContentIntent(PendingIntent.getActivity(c, 33, new Intent(c, MainActivity.class), PendingIntent.FLAG_IMMUTABLE)).setAutoCancel(true).build());
  }
  /** زرار «البحث عن تحديث» في «حول التطبيق»: من غير انتظار الـ6 ساعات */
  static void now(Activity a) {
    toast(a, "جارٍ البحث عن تحديث…"); new Thread(() -> { JSONObject m = fetch(); UI.post(() -> { if (a.isFinishing()) return; if (m == null) toast(a, "تعذّر الاتصال — أعد المحاولة"); else if (m.length() == 0) toast(a, "لديك أحدث إصدار"); else if (busy) toast(a, "التحديث قيد التثبيت الآن — انتظر دقيقتين ثم أعد المحاولة"); else { avail = m; asked = 0; ask(a); } }); }).start();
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
    Msg.show(a, "يوجد تحديث للتطبيق", "الإصدار " + avail.optString("ver") + " (الحالي " + BuildConfig.VERSION_NAME + ")" + (nt.isEmpty() ? "" : "\n\n" + nt), null, "تحديث الآن", "لاحقاً", false, (y, x) -> { if (y) go(a); });
  }

  // ── (0.1.9) ضغطة «تحديث الآن» لازم يبقى ليها نتيجة ظاهرة: السبب + بديل من المتصفح ──
  static java.lang.ref.WeakReference<Activity> top; static boolean manual, waiting; static volatile Msg.Bar bar;
  static void fail(Context c, String t) {
    asked = 0; boolean m = manual; manual = false; waiting = false; dev(c).edit().putString("updlast", new java.text.SimpleDateFormat("d/M HH:mm", java.util.Locale.ROOT).format(new java.util.Date()) + " — " + t).apply(); Log.i("SMPhone", "upd fail " + t);
    Activity a = top == null ? null : top.get(); if (!m || a == null || a.isFinishing() || front == 0) { toast(c, t); return; }
    Msg.show(a, "لم يكتمل التحديث", t + "\n\nيمكنك تنزيل ملف التحديث من المتصفح ثم فتحه وتثبيته. بياناتك وإعداداتك تبقى كما هي.", null, "تنزيل من المتصفح", "إغلاق", false, (y, x) -> { if (y) try { a.startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url(avail)))); } catch (Exception e) { toast(c, "لا يوجد متصفح على الجهاز"); } });
  }
  static String url(JSONObject m) { return BuildConfig.UPD.substring(0, BuildConfig.UPD.lastIndexOf('/') + 1) + (m == null ? "SmartManager.apk" : m.optString("file")); }

  // ── التنزيل والتثبيت ──
  static void go(Activity a) {
    if (Job.running()) { toast(a, "توجد مهمة بنك تعمل الآن — حدّث التطبيق بعد انتهائها"); asked = 0; return; }
    if (!a.getPackageManager().canRequestPackageInstalls()) { asked = 0; toast(a, "فعّل «السماح من هذا المصدر» ثم ارجع واضغط تحديث"); a.startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + a.getPackageName()))); return; }
    if (busy) { toast(a, "التحديث قيد التنزيل بالفعل"); return; } JSONObject m = avail; Context c = a.getApplicationContext();
    manual = true; Msg.Bar d = Msg.bar(a, "جارٍ تنزيل التحديث…"); bar = d;   // تنزيل تلقائي شغال من قبل ⇒ نسبته بتظهر هنا بدل ما تقف على صفر
    new Thread(() -> {
      String err = null; try { if (!pull(c, m, d)) err = "sha".equals(why) ? "ملف التحديث غير سليم — أعد المحاولة" : "تعذّر تنزيل التحديث — تأكد من الإنترنت وأعد المحاولة"; else UI.post(() -> open(a)); } catch (Exception e) { Log.w("SMPhone", "upd " + e); err = "تعذّر تثبيت التحديث — أعد المحاولة"; }
      String e1 = err; bar = null; UI.post(() -> { d.close(); if (e1 != null) fail(c, e1); });
    }).start();
  }
  /** (0.1.10) نفس طريق فتح الملف من المتصفح: شاشة تثبيت أندرويد العادية. مفيش شاشة ⇒ الطريقة القديمة */
  static long viewing;
  static void open(Activity a) {
    Context c = a.getApplicationContext(); PackageInstaller pi = c.getPackageManager().getPackageInstaller(); for (PackageInstaller.SessionInfo z : pi.getMySessions()) try { pi.abandonSession(z.getSessionId()); } catch (Exception e) { /* */ }
    try {
      Uri u = new Uri.Builder().scheme("content").authority(Out.AUTH).appendPath("apk").appendPath("SmartManager.apk").build();
      a.startActivity(new Intent(Intent.ACTION_VIEW).setDataAndType(u, "application/vnd.android.package-archive").addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)); viewing = SystemClock.elapsedRealtime(); Log.i("SMPhone", "upd view");
    } catch (RuntimeException e) {
      Log.w("SMPhone", "upd view " + e); waiting = true; UI.postDelayed(() -> { if (waiting) fail(c, "لم يرد مثبّت أندرويد على طلب التحديث"); }, 60_000L);
      new Thread(() -> { try { install(c, false); } catch (Exception x) { UI.post(() -> fail(c, "تعذّر تثبيت التحديث — أعد المحاولة")); } }).start();
    }
  }
  /** رجع من شاشة التثبيت والتطبيق لسه نفس الإصدار (لو اتثبّت كانت العملية اتقفلت) */
  static void back(Activity a) {
    if (viewing == 0 || SystemClock.elapsedRealtime() - viewing < 1200) return; Context c = a.getApplicationContext();
    UI.postDelayed(() -> { if (viewing == 0 || front == 0) return; viewing = 0; fail(c, "لم يكتمل التثبيت. إذا توقفت شاشة «جارٍ التثبيت» فأعد تشغيل الموبايل ثم حاول مرة أخرى"); }, 2500);
  }
  static volatile String why = "";
  static String sha(File f) throws Exception { MessageDigest h = MessageDigest.getInstance("SHA-256"); byte[] b = new byte[131072]; try (InputStream i = new FileInputStream(f)) { for (int n; (n = i.read(b)) > 0; ) h.update(b, 0, n); } StringBuilder x = new StringBuilder(); for (byte y : h.digest()) x.append(String.format(java.util.Locale.ROOT, "%02x", y)); return x.toString(); }
  /** تنزيل ببصمة. الملف بيفضل محفوظ: لو التثبيت اتأجل ما بيتنزّلش تاني */
  static synchronized boolean pull(Context c, JSONObject m, Msg.Bar d) {
    File f = file(c), t = new File(c.getCacheDir(), "update.part"); why = "";
    try {
      String want = m.getString("sha256"); if (f.exists() && sha(f).equals(want)) return ready = true; ready = false; f.delete(); long size = m.optLong("size"), got = 0; byte[] b = new byte[131072];
      try (InputStream i = open(BuildConfig.UPD.substring(0, BuildConfig.UPD.lastIndexOf('/') + 1) + m.getString("file")); OutputStream o = new FileOutputStream(t)) {
        for (int n; (n = i.read(b)) > 0; ) { o.write(b, 0, n); got += n; if (got > 300L << 20) throw new IOException("size"); int pc = size > 0 ? (int) (got * 100 / size) : 0; Msg.Bar q = d != null ? d : bar; if (q != null) UI.post(() -> q.set(pc)); }
      }
      if (!sha(t).equals(want)) { if (d == null) tried(c, m); throw new IOException("sha"); } if (!t.renameTo(f)) throw new IOException("ren"); return ready = true;
    } catch (Exception e) { why = String.valueOf(e.getMessage()); Log.w("SMPhone", "upd " + e); t.delete(); return false; }
  }
  static void install(Context c, boolean quiet) throws Exception {
    File f = file(c); byte[] b = new byte[131072]; PackageInstaller pi = c.getPackageManager().getPackageInstaller(); for (PackageInstaller.SessionInfo z : pi.getMySessions()) try { pi.abandonSession(z.getSessionId()); } catch (Exception e) { /* */ }
    PackageInstaller.SessionParams sp = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL); sp.setAppPackageName(c.getPackageName()); if (quiet && Build.VERSION.SDK_INT >= 31) sp.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED);
    try (PackageInstaller.Session s = pi.openSession(pi.createSession(sp))) {
      try (OutputStream o = s.openWrite("a", 0, f.length()); InputStream i = new FileInputStream(f)) { for (int n; (n = i.read(b)) > 0; ) o.write(b, 0, n); s.fsync(o); }
      s.commit(PendingIntent.getBroadcast(c, 32, new Intent(c, Result.class), PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0)).getIntentSender());
    }
  }
  /** رد مثبّت أندرويد: محتاج ضغطة «تثبيت» من المستخدم، أو فشل بسببه */
  public static class Result extends BroadcastReceiver { @Override public void onReceive(Context c, Intent i) { status(c, i); } }   // مش مفتوح لأي تطبيق تاني (exported=false)
  static void status(Context a, Intent i) {
    int s = i.getIntExtra(PackageInstaller.EXTRA_STATUS, -99); busy = false; waiting = false; dev(a).edit().remove("qpend").apply(); Log.i("SMPhone", "upd st " + s);
    if (s == PackageInstaller.STATUS_PENDING_USER_ACTION) { Intent k = i.getParcelableExtra(Intent.EXTRA_INTENT); if (k != null && front > 0) try { Activity t = top == null ? null : top.get(); if (t != null && !t.isFinishing()) t.startActivity(k); else a.startActivity(k.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); } catch (RuntimeException e) { fail(a, "تعذّر فتح شاشة التثبيت (" + e.getClass().getSimpleName() + ")"); } else if (avail != null) note(a, avail); }   // موبايل قديم أو أندرويد طلب موافقة والتطبيق مقفول ⇒ إشعار
    else if (s != PackageInstaller.STATUS_SUCCESS) { asked = 0; if (s != -99 && (manual || s != PackageInstaller.STATUS_FAILURE_ABORTED)) fail(a, s == PackageInstaller.STATUS_FAILURE_ABORTED ? "أُلغي التثبيت أو منعه الموبايل" : s == PackageInstaller.STATUS_FAILURE_CONFLICT || s == PackageInstaller.STATUS_FAILURE_INCOMPATIBLE ? "النسخة الجديدة بتوقيع مختلف — احذف التطبيق وثبّته من صفحة التحميل" : "لم يكتمل تثبيت التحديث (" + s + ")"); }
  }
  static void toast(Context c, String t) { Toast.makeText(c, t, Toast.LENGTH_LONG).show(); }
}
