package com.menftours.smartphone;

import android.app.Activity; import android.content.*; import android.net.Uri; import android.os.Bundle; import android.view.*; import android.widget.*;

/** «حول التطبيق»: الاسم والإصدار وحقوق الملكية — من ضغطة مطوّلة على الأيقونة، أو من إعدادات التطبيق في أندرويد. من غير أي بيانات شغل. */
public class About extends Activity {
  @Override protected void onCreate(Bundle b) {
    super.onCreate(b); float d = getResources().getDisplayMetrics().density; int p = (int) (28 * d);
    LinearLayout l = new LinearLayout(this); l.setOrientation(LinearLayout.VERTICAL); l.setGravity(Gravity.CENTER); l.setPadding(p, p, p, p); l.setLayoutDirection(View.LAYOUT_DIRECTION_RTL); l.setBackgroundColor(0xffffffff);
    ImageView i = new ImageView(this); i.setImageResource(R.mipmap.ic); l.addView(i, new LinearLayout.LayoutParams((int) (96 * d), (int) (96 * d)));
    add(l, getString(R.string.app), 22, 0xff0f172a, true, d); add(l, "الإصدار " + BuildConfig.VERSION_NAME, 14, 0xff64748b, false, d); Button u = new Button(this); u.setText("البحث عن تحديث"); u.setMinHeight((int) (48 * d)); u.setOnClickListener(v -> Update.now(this)); LinearLayout.LayoutParams up = new LinearLayout.LayoutParams(-2, -2); up.topMargin = (int) (12 * d); l.addView(u, up);
    Button k = new Button(this); k.setText("🏦 دخول البنك"); k.setMinHeight((int) (48 * d)); k.setOnClickListener(v -> startActivity(new Intent(this, Bank.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP))); l.addView(k, new LinearLayout.LayoutParams(-2, -2));
    CheckBox c = new CheckBox(this); c.setText("تحديث التطبيق تلقائياً"); c.setMinHeight((int) (48 * d)); c.setChecked(Update.auto(this)); c.setOnCheckedChangeListener((v, on) -> Update.dev(this).edit().putBoolean("autoupd", on).commit()); l.addView(c, new LinearLayout.LayoutParams(-2, -2));
    String ul = Update.dev(this).getString("updlast", ""); if (!ul.isEmpty()) add(l, "آخر محاولة تحديث: " + ul, 12, 0xffb45309, false, d);
    add(l, getString(R.string.owner), 16, 0xff0f172a, true, d); add(l, getString(R.string.rights), 13, 0xff475569, false, d);
    TextView w = add(l, "للتواصل: 01002864926 (واتساب)", 15, 0xff0f766e, false, d); w.setMinHeight((int) (48 * d)); w.setOnClickListener(v -> { try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse("https://wa.me/201002864926"))); } catch (Exception e) { /* مفيش متصفح */ } });
    ScrollView s = new ScrollView(this); s.setFillViewport(true); s.addView(l); setContentView(s);
  }
  TextView add(LinearLayout l, String t, int sp, int c, boolean bold, float d) { TextView v = new TextView(this); v.setText(t); v.setTextSize(sp); v.setTextColor(c); v.setGravity(Gravity.CENTER); v.setPadding(0, (int) (10 * d), 0, 0); if (bold) v.setTypeface(null, android.graphics.Typeface.BOLD); l.addView(v); return v; }
}
