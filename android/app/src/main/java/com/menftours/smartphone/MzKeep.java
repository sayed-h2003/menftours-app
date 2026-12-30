package com.menftours.smartphone;

import android.app.*; import android.content.*; import android.os.*; import android.util.Log;

/** (0.1.6) مزامنة مسار والشاشة مقفولة: إشعار ظاهر + قفل معالج طالما جلسة مسار شغالة. الجلسة انتهت (10 دقائق من غير اتصال ناجح) ⇒ تنبيه وتقف لوحدها. */
public class MzKeep extends Service {
  static final int ID = 6; static final long DEAD = 600_000L; static volatile boolean up; static volatile long last; PowerManager.WakeLock l; final Handler h = new Handler(Looper.getMainLooper());
  static boolean on(Context c) { return Masar.p(c).getBoolean("bg", true); }
  static void ok(Context c) { last = SystemClock.elapsedRealtime(); c.getSystemService(NotificationManager.class).cancel(ID + 1); if (!up) start(c); }
  static void start(Context c) { if (!on(c)) return; try { c.startForegroundService(new Intent(c, MzKeep.class)); } catch (Exception e) { Log.w("SMPhone", "mzkeep " + e.getClass().getSimpleName()); } }   // الشاشة اتقفلت قبل البداية ⇒ المحاولة مع الاتصال الجاي
  static void stop(Context c) { if (up) c.stopService(new Intent(c, MzKeep.class)); }
  static PendingIntent open(Context c) { return PendingIntent.getActivity(c, 6, new Intent(c, Masar.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT).setData(android.net.Uri.parse("https://" + Masar.MZ + "/")), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT); }
  Notification note(String ti, String tx, boolean live) {
    NotificationManager n = getSystemService(NotificationManager.class); String ch = live ? "mzbg" : "mzend"; n.createNotificationChannel(new NotificationChannel(ch, live ? "مزامنة مسار في الخلفية" : "انتهاء جلسة مسار", live ? NotificationManager.IMPORTANCE_LOW : NotificationManager.IMPORTANCE_DEFAULT));
    Notification.Builder b = new Notification.Builder(this, ch).setSmallIcon(android.R.drawable.stat_notify_sync_noanim).setContentTitle(ti).setContentText(tx).setContentIntent(open(this)).setAutoCancel(!live).setOnlyAlertOnce(live);
    if (live) b.addAction(new Notification.Action.Builder(null, "إيقاف", PendingIntent.getService(this, 6, new Intent(this, MzKeep.class).setAction("off"), PendingIntent.FLAG_IMMUTABLE)).build()); return b.build();
  }
  @Override public IBinder onBind(Intent i) { return null; }
  @Override public int onStartCommand(Intent i, int f, int id) {
    if (i != null && "off".equals(i.getAction())) { Masar.p(this).edit().putBoolean("bg", false).apply(); stopSelf(); return START_NOT_STICKY; }
    startForeground(ID, note("مزامنة مسار شغالة", "تستمر والشاشة مقفولة — اضغط لفتح مسار", true)); if (up) return START_NOT_STICKY; up = true;
    l = getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "smp:masar"); l.setReferenceCounted(false); h.post(chk); return START_NOT_STICKY;
  }
  final Runnable chk = new Runnable() { @Override public void run() {
    if (SystemClock.elapsedRealtime() - last > DEAD) { getSystemService(NotificationManager.class).notify(ID + 1, note("جلسة مسار انتهت", "سجّل الدخول من جديد لتستمر المزامنة", false)); stopSelf(); return; }
    l.acquire(180_000L); h.postDelayed(this, 60_000L); } };   // القفل بيتجدد كل دقيقة وبيقع لوحده لو الخدمة وقفت
  @Override public void onTaskRemoved(Intent i) { stopSelf(); }
  @Override public void onDestroy() { up = false; h.removeCallbacks(chk); if (l != null && l.isHeld()) l.release(); super.onDestroy(); }
}
