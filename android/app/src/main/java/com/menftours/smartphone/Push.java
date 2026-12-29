package com.menftours.smartphone;

import android.content.*; import android.util.Log;
import com.google.firebase.*; import com.google.firebase.messaging.*;
import org.json.*;

/** (0.1.4) الإشعار اللحظي: السحابة بتبعت عن طريق جوجل إشارة «فيه جديد» من غير محتوى ⇒ هنا بنجيب التفاصيل من السحابة بمفتاح الجهاز (Agent.tick). الإعدادات بتيجي من السحابة، فمفيش ملف Firebase جوه التطبيق. */
public class Push extends FirebaseMessagingService {
  static synchronized boolean init(Context c) {
    if (!FirebaseApp.getApps(c).isEmpty()) return true;
    try { JSONObject f = new JSONObject(Agent.p(c).getString("fcm", "{}")); if (f.length() == 0) return false;
      FirebaseApp.initializeApp(c.getApplicationContext(), new FirebaseOptions.Builder().setProjectId(f.getString("p")).setGcmSenderId(f.getString("s")).setApplicationId(f.getString("a")).setApiKey(f.getString("k")).build()); return true;
    } catch (Exception e) { Log.w("SMPhone", "fcm init " + e.getClass().getSimpleName()); return false; }
  }
  /** رد السحابة فيه إعدادات Firebase (أو من غيرها ⇒ اللحظي مقفول) */
  static void cfg(Context c, JSONObject f) {
    if (f == null) return; String s = f.toString(), old = Agent.p(c).getString("fcm", ""); if (!s.equals(old)) { Agent.p(c).edit().putString("fcm", s).remove("tok").apply(); synchronized (Push.class) { for (FirebaseApp a : FirebaseApp.getApps(c)) a.delete(); } }
    if (Agent.p(c).getString("tok", "").isEmpty() && init(c)) try { FirebaseMessaging.getInstance().getToken().addOnCompleteListener(t -> { if (t.isSuccessful() && t.getResult() != null) save(c, t.getResult()); else Log.w("SMPhone", "fcm token fail"); }); } catch (Exception e) { Log.w("SMPhone", "fcm " + e.getClass().getSimpleName()); }
  }
  /** الرمز مات عند جوجل ⇒ رمز جديد (مرة كل ساعة بالكتير) */
  static void renew(Context c, JSONObject f) {
    long now = System.currentTimeMillis(); if (now - Agent.p(c).getLong("renew", 0) < 3600_000L || !init(c)) return; Agent.p(c).edit().putLong("renew", now).apply();
    try { FirebaseMessaging.getInstance().deleteToken().addOnCompleteListener(t -> { Agent.p(c).edit().remove("tok").apply(); cfg(c, f); }); } catch (Exception e) { Log.w("SMPhone", "fcm renew " + e.getClass().getSimpleName()); }
  }
  static void save(Context c, String t) { if (!Agent.has(c) || t.equals(Agent.p(c).getString("tok", ""))) return; Agent.p(c).edit().putString("tok", t).apply(); new Thread(() -> Agent.tick(c, false)).start(); }
  @Override public void onNewToken(String t) { save(getApplicationContext(), t); }
  @Override public void onMessageReceived(RemoteMessage m) {   // بيشتغل على خيط خلفي ومعاه وقت كافي لنداءين
    Context c = getApplicationContext(); if (!Agent.has(c)) return; String a = Agent.p(c).getString("ack", ""); Agent.tick(c, Spare.up && !Job.running()); if (!a.equals(Agent.p(c).getString("ack", "")) && !Spare.up) Agent.tick(c, false);   // تأكيد الاستلام فوراً
  }
}
