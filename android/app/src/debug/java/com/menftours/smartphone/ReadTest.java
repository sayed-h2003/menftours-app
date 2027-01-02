package com.menftours.smartphone;
import android.content.*; import android.view.View; import java.io.FileOutputStream; import org.json.*;
/** نسخة الاختبار بس (مش في نسخة التشغيل): حالة «قراءة كشف الحساب» لـ tools/phone/read_test.mjs. لازم من جوه التطبيق لأن uiautomator بيوقف خدمات إمكانية الوصول وقت ما يشتغل. do=read ⇒ محاولة قراءة مباشرة */
public class ReadTest extends BroadcastReceiver {
  private static JSONArray at(View v) { int[] p = new int[2]; v.getLocationOnScreen(p); return new JSONArray().put(p[0] + v.getWidth() / 2).put(p[1] + v.getHeight() / 2); }
  @Override public void onReceive(Context c, Intent i) {
    try {
      Read r = Read.me; String w = i.getStringExtra("do"); if ("read".equals(w) && r != null) r.read(); if ("clear".equals(w)) Read.clear(); if ("auto0".equals(w) || "auto1".equals(w)) c.getSharedPreferences("read", 0).edit().putBoolean("read_auto", "auto1".equals(w)).commit();
      JSONObject o = new JSONObject().put("n", i.getStringExtra("n")).put("on", r != null).put("shown", r != null && r.box != null).put("shape", Read.shape()).put("auto", r != null && r.auto).put("out", Read.out == null ? 0 : Read.out.getJSONArray("rows").length()).put("bad", Read.out == null ? -1 : Read.out.getInt("bad")); if (r != null) o.put("pk", new JSONArray(r.getServiceInfo().packageNames)); if (r != null && r.box != null) o.put("all", at(r.all)).put("t0", r.all.getText().toString()).put("read", at(r.read)).put("view", at(r.view)).put("t1", r.read.getText().toString()).put("t2", r.view.getVisibility() == View.VISIBLE ? r.view.getText().toString() : "");
      Stmt.Acc a = Read.acc(); JSONArray t = new JSONArray(), l = new JSONArray(); if (a != null) { for (Stmt.Tx x : a.tx()) t.put(x.date + "|" + x.desc + "|" + x.amount + x.cur + "|" + x.dir + "|" + x.balance); for (Stmt.Line n : a.a) l.put(n.text()); for (Stmt.Line n : a.rest) l.put(n.text()); o.put("gaps", a.gaps); } o.put("tx", t).put("lines", l);
      try (FileOutputStream f = c.openFileOutput("read_test.json", 0)) { f.write(o.toString().getBytes("UTF-8")); }
    } catch (Exception e) { android.util.Log.e("SMPhone", "rt " + e.getClass().getSimpleName()); }
  }
}
