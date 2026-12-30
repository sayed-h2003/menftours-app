package com.menftours.smartphone;
import android.content.*; import android.view.View; import java.io.FileOutputStream; import org.json.*;
/** نسخة الاختبار بس (مش في نسخة التشغيل): حالة «قراءة كشف الحساب» لـ tools/phone/read_test.mjs. لازم من جوه التطبيق لأن uiautomator بيوقف خدمات إمكانية الوصول وقت ما يشتغل. do=read ⇒ محاولة قراءة مباشرة */
public class ReadTest extends BroadcastReceiver {
  private static JSONArray at(View v) { int[] p = new int[2]; v.getLocationOnScreen(p); return new JSONArray().put(p[0] + v.getWidth() / 2).put(p[1] + v.getHeight() / 2); }
  @Override public void onReceive(Context c, Intent i) {
    try {
      Read r = Read.me; if ("read".equals(i.getStringExtra("do")) && r != null) r.read();
      JSONObject o = new JSONObject().put("n", i.getStringExtra("n")).put("on", r != null).put("shown", r != null && r.box != null).put("shape", Read.shape()); if (r != null) o.put("pk", new JSONArray(r.getServiceInfo().packageNames)); if (r != null && r.box != null) o.put("read", at(r.read)).put("view", at(r.view)).put("t1", r.read.getText().toString()).put("t2", r.view.getVisibility() == View.VISIBLE ? r.view.getText().toString() : "");
      Stmt.Acc a = Read.acc(); JSONArray t = new JSONArray(), l = new JSONArray(); if (a != null) { for (Stmt.Tx x : a.tx()) t.put(x.date + "|" + x.desc + "|" + x.amount + x.cur + "|" + x.dir + "|" + x.balance); for (Stmt.Line n : a.a) l.put(n.text()); for (Stmt.Line n : a.rest) l.put(n.text()); o.put("gaps", a.gaps); } o.put("tx", t).put("lines", l);
      try (FileOutputStream f = c.openFileOutput("read_test.json", 0)) { f.write(o.toString().getBytes("UTF-8")); }
    } catch (Exception e) { android.util.Log.e("SMPhone", "rt " + e.getClass().getSimpleName()); }
  }
}
