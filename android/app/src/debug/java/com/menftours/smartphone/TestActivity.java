package com.menftours.smartphone;
import android.app.Activity; import android.os.Bundle; import android.util.Base64; import android.util.Log; import org.json.JSONObject;
/** نسخة الاختبار بس (مش في نسخة التشغيل): بتشغّل مهمة على البنك الوهمي من adb. */
public class TestActivity extends Activity {
  @Override protected void onCreate(Bundle b) { super.onCreate(b); try { JSONObject j = new JSONObject(new String(Base64.decode(getIntent().getStringExtra("job"), Base64.DEFAULT), "UTF-8")); String bad = Job.check(j); if (bad != null) Log.e("SMPHOST", "{\"ev\":\"refused\",\"why\":\"" + bad + "\"}"); else Job.start(this, j, null); } catch (Exception e) { Log.e("SMPHOST", "{\"ev\":\"refused\",\"why\":\"" + e + "\"}"); } finish(); }
}
