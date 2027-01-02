package com.test.fakebank;
import android.app.Activity; import android.os.Bundle; import android.text.InputType; import android.view.*; import android.widget.*; import java.util.Locale;
/** كشف حساب وهمي ببيانات مخترعة (tools/phone/read_test.mjs): 41 معاملة بالتمرير (الـ6 والـ7 متطابقتين بالظبط) + خانتين فيهم نص مميز ما ينفعش يتقري */
public class Statement extends Activity {
  static final int N = 41;
  @Override protected void onCreate(Bundle b) {
    super.onCreate(b); LinearLayout l = new LinearLayout(this); l.setOrientation(LinearLayout.VERTICAL); l.setFocusableInTouchMode(true); l.setPadding(0, 100, 0, 0);
    l.addView(t("كشف حساب تجريبي", Gravity.CENTER)); l.addView(t("الرصيد المتاح: 9,999.00 EGP", Gravity.CENTER)); LinearLayout f = new LinearLayout(this);
    EditText p = new EditText(this), s = new EditText(this); p.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD); p.setText("SECRETMARK77"); s.setText("TYPEDMARK88"); s.setSingleLine(true); if (!getIntent().getBooleanExtra("plain", false)) f.addView(p, new LinearLayout.LayoutParams(0, -2, 1)); f.addView(s, new LinearLayout.LayoutParams(0, -2, 1)); l.addView(f);
    ListView v = new ListView(this); v.setAdapter(new BaseAdapter() {
      public int getCount() { return N; } public Object getItem(int i) { return i; } public long getItemId(int i) { return i; }
      public View getView(int i, View o, ViewGroup g) {
        int k = i > 5 ? i - 1 : i, c = 100000 + k * 707; LinearLayout r = new LinearLayout(Statement.this); r.setOrientation(LinearLayout.VERTICAL); r.setPadding(30, 24, 30, 24);
        r.addView(row("TEST SHOP " + k, (k % 3 == 0 ? "+" : "-") + String.format(Locale.ROOT, "%,d.%02d EGP", c / 100, c % 100))); r.addView(row(String.format(Locale.ROOT, "%02d Dec 2026", 1 + k % 28), "الرصيد: " + String.format(Locale.ROOT, "%,d.00", 50000 + k))); return r;
      } }); l.addView(v, new LinearLayout.LayoutParams(-1, 0, 1)); l.addView(t("الرئيسية", Gravity.CENTER)); setContentView(l);
  }
  private TextView t(String s, int g) { TextView v = new TextView(this); v.setText(s); v.setTextSize(16); v.setGravity(g); return v; }
  private LinearLayout row(String a, String b) { LinearLayout r = new LinearLayout(this); r.addView(t(a, Gravity.LEFT), new LinearLayout.LayoutParams(0, -2, 1)); r.addView(t(b, Gravity.RIGHT), new LinearLayout.LayoutParams(0, -2, 1)); return r; }
}
