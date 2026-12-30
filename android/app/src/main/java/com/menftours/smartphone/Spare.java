package com.menftours.smartphone;

import android.app.*; import android.content.*; import android.os.*; import android.util.Log;

/** (928) «الموبايل الاحتياطي»: إشعار ثابت + سؤال السحابة كل شوية (المنبّه بيصحّي الموبايل وقت السؤال بس — مفيش قفل دائم للبطارية). */
public class Spare extends Service {
  static volatile boolean up; static final int ID = 4; volatile boolean run;
  static void start(Context c) { if (!Agent.spare(c)) return; try { if (up) c.startService(new Intent(c, Spare.class)); else c.startForegroundService(new Intent(c, Spare.class)); } catch (Exception e) { Log.w("SMPhone", "spare " + e.getClass().getSimpleName()); } }   // أندرويد رفض من الخلفية ⇒ الفحص الدوري بيجرّب تاني
  static void alarm(Context c, int sec) {
    AlarmManager m = c.getSystemService(AlarmManager.class); PendingIntent p = PendingIntent.getBroadcast(c, 42, new Intent(c, Wake.class).setAction("tick"), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    m.cancel(p); if (sec <= 0) return; long at = SystemClock.elapsedRealtime() + sec * 1000L;
    try { m.setExactAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, at, p); } catch (SecurityException e) { m.setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, at, p); }
  }
  /** المنبّه · إعادة تشغيل الموبايل · تحديث التطبيق */
  public static class Wake extends BroadcastReceiver { @Override public void onReceive(Context c, Intent i) { if ("tick".equals(i.getAction())) start(c); else { if (Intent.ACTION_MY_PACKAGE_REPLACED.equals(i.getAction())) Update.done(c); Agent.plan(c); } } }

  @Override public IBinder onBind(Intent i) { return null; }
  @Override public int onStartCommand(Intent i, int f, int id) {
    NotificationManager n = getSystemService(NotificationManager.class); n.createNotificationChannel(new NotificationChannel("spare", "الموبايل الاحتياطي", NotificationManager.IMPORTANCE_MIN));
    // الإشعار بيظهر مرة مع بداية الخدمة، والمستخدم يقدر يسحبه (الخدمة بتكمّل) وما بيرجعش مع كل فحص · «إخفاء دائماً» ⇒ إعدادات قناته
    if (!up) startForeground(ID, new Notification.Builder(this, "spare").setSmallIcon(android.R.drawable.stat_notify_sync_noanim).setContentTitle("الموبايل الاحتياطي لمهام البنك").setContentText("جاهز لو جهاز المكتب مقفول")
      .setContentIntent(PendingIntent.getActivity(this, 0, new Intent(this, MainActivity.class), PendingIntent.FLAG_IMMUTABLE))
      .addAction(new Notification.Action.Builder(null, "إخفاء دائماً", PendingIntent.getActivity(this, 1, new Intent(android.provider.Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS).putExtra(android.provider.Settings.EXTRA_APP_PACKAGE, getPackageName()).putExtra(android.provider.Settings.EXTRA_CHANNEL_ID, "spare"), PendingIntent.FLAG_IMMUTABLE)).build()).build());
    if (!Agent.spare(this)) { stopSelf(); return START_NOT_STICKY; }
    up = true; if (run) return START_STICKY; run = true;
    PowerManager.WakeLock w = getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "smp:spare"); w.acquire(60_000L);
    new Thread(() -> { int s = 120; try { s = Agent.tick(this, Agent.free(this) && !Job.running()); } finally { run = false; if (s <= 0 || !Agent.spare(this)) stopSelf(); else alarm(this, s); if (w.isHeld()) w.release(); } }).start();
    return START_STICKY;
  }
  @Override public void onDestroy() { up = false; super.onDestroy(); }
}
