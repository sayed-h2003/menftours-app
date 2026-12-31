package com.menftours.smartphone;

import android.app.*; import android.content.*; import android.os.Bundle; import android.view.*; import android.widget.*;
import java.util.List;

/** (0.1.13 تجريبي) مراجعة اللي اتقرا من كشف الحساب: عرض بس. مفيش حفظ ولا إرسال، ومفيش تصوير للشاشة، والشاشة بتقفل أول ما تتساب. */
public class Review extends Activity {
  private float d;
  @Override protected void onCreate(Bundle b) { super.onCreate(b); getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE); d = getResources().getDisplayMetrics().density; draw(); }
  @Override protected void onNewIntent(Intent i) { super.onNewIntent(i); draw(); }
  @Override protected void onStop() { super.onStop(); if (!isChangingConfigurations()) finish(); }

  private void draw() {
    Stmt.Acc a = Read.acc(); int p = (int) (16 * d); LinearLayout l = new LinearLayout(this); l.setOrientation(LinearLayout.VERTICAL); l.setLayoutDirection(View.LAYOUT_DIRECTION_RTL); l.setBackgroundColor(0xffffffff); l.setPadding(p, p, p, p);
    text(l, "📖 مراجعة كشف الحساب", 21, 0xff1e3d59, true); TextView w = text(l, "لا يُحفظ أي شيء ولا يُرسل قبل أن تضغط «إرسال للبرنامج». المعاملات في ذاكرة الموبايل فقط، وتُمسح عند قفل الشاشة.", 14, 0xff166534, true); w.setBackgroundColor(0xffdcfce7); w.setPadding(p / 2, p / 2, p / 2, p / 2);
    if (a == null || a.size() == 0) { text(l, "لا توجد قراءة. افتح كشف الحساب في تطبيق البنك واضغط «اقرأ الكشف كله».", 15, 0xff475569, false); l.addView(btn("رجوع", this::finish)); show(l); return; }
    List<Stmt.Tx> t = a.tx(); int bad = 0; for (Stmt.Tx x : t) if (!x.ok()) bad++;
    text(l, t.size() + " معاملة" + (bad > 0 ? " · " + bad + " تحتاج مراجعة (عليها «؟»)" : ""), 16, 0xff0f172a, true);
    if (a.gaps > 0) warn(l, "بعض القراءات ليس بينها سطر مشترك (" + a.gaps + "): قد تكون هناك معاملات ناقصة أو مكررة. مرّر نصف شاشة تقريباً في كل مرة.");
    if (a.twins > 0) warn(l, "توجد معاملات متطابقة عند حد الصفحة: تأكد من عددها في تطبيق البنك.");
    text(l, "التواريخ الرقمية تُقرأ يوم/شهر/سنة.", 12.5f, 0xff475569, false);
    if (bad < t.size()) { Button b = btn("📤 إرسال للبرنامج (" + (t.size() - bad) + " معاملة)", this::send); b.setTypeface(null, android.graphics.Typeface.BOLD); l.addView(b); text(l, "يفتح البرنامج، فتختار الحساب وتراجع الجديد قبل الحفظ.", 12.5f, 0xff475569, false); }
    if (!t.isEmpty()) {
      TableLayout g = new TableLayout(this); g.setLayoutDirection(View.LAYOUT_DIRECTION_RTL); g.setColumnShrinkable(1, true); g.setColumnStretchable(1, true); row(g, 0xffe2e8f0, true, "التاريخ", "الوصف", "المبلغ", "الاتجاه", "الرصيد");
      for (Stmt.Tx x : t) row(g, x.ok() ? 0xffffffff : 0xfffef3c7, false, x.date.isEmpty() ? "؟" : x.date, (x.desc.isEmpty() ? "—" : x.desc) + (x.odd.isEmpty() ? "" : "\n؟ أرقام لم تُفهم: " + x.odd), (x.amount == null ? "؟" : x.amount.toPlainString()) + (x.cur.isEmpty() ? "" : "\n" + x.cur), x.dir < 0 ? "مدين −" : x.dir > 0 ? "دائن +" : "؟", x.balance == null ? "—" : x.balance.toPlainString()); l.addView(g);
    }
    l.addView(btn("العودة إلى تطبيق البنك", this::finish)); l.addView(btn("مسح القراءة", () -> { Read.clear(); draw(); })); l.addView(btn("نسخ عيّنة بدون بيانات", this::sample));
    text(l, "شكل الشاشة فقط لضبط القراءة: كل رقم يصبح 9، وكل اسم أو كلمة غير معروفة تصبح «س».", 12.5f, 0xff475569, false);
    text(l, "السطور كما قُرئت", 16, 0xff1e3d59, true); text(l, "السطور ذات العلامة «؟» لم تُفهم بالكامل.", 12.5f, 0xff475569, false); raw(l, a.a); if (!a.rest.isEmpty()) { text(l, "نصوص خارج القائمة", 14, 0xff1e3d59, true); for (Stmt.Line n : a.rest) line(l, n.text(), 0xff64748b); } show(l);
  }
  private void raw(LinearLayout l, List<Stmt.Line> a) { for (Stmt.Line n : a) { if (n.brk) line(l, "— فجوة بين قراءتين —", 0xffb45309); line(l, (n.ok ? "" : "؟ ") + n.text(), n.ok ? 0xff334155 : 0xffb45309); } }
  /** المكتمل بس. في الذاكرة لحد ما صفحة البرنامج تستلمه، والحفظ هناك بتأكيد المستخدم */
  private void send() {
    Stmt.Acc a = Read.acc(); if (a == null) { draw(); return; } org.json.JSONArray r = new org.json.JSONArray(); int bad = 0;
    try { for (Stmt.Tx x : a.tx()) { String[] p = x.date.split("/"); if (!x.ok() || x.cur.isEmpty() || p.length != 3) { bad++; continue; } r.put(new org.json.JSONObject().put("d", p[2] + "-" + p[1] + "-" + p[0]).put("desc", x.desc).put("amt", x.amount.toPlainString()).put("dir", x.dir).put("cur", x.cur)); }
      if (r.length() == 0) { Toast.makeText(this, "لا توجد معاملات مكتملة للإرسال", Toast.LENGTH_LONG).show(); return; }
      Read.out = new org.json.JSONObject().put("ev", "stmt").put("id", java.util.UUID.randomUUID().toString()).put("rows", r).put("bad", bad).put("gaps", a.gaps); Read.outAt = android.os.SystemClock.elapsedRealtime(); } catch (org.json.JSONException e) { return; }
    startActivity(new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP).putExtra("stmt", true)); finish();
  }
  private void sample() {
    String s = Read.shape(); if (s.isEmpty()) { Toast.makeText(this, "لا توجد قراءة", Toast.LENGTH_SHORT).show(); return; }
    AlertDialog g = new AlertDialog.Builder(this).setTitle("العيّنة قبل النسخ").setMessage(s).setPositiveButton("نسخ", (x, i) -> { getSystemService(ClipboardManager.class).setPrimaryClip(ClipData.newPlainText("sample", s)); Toast.makeText(this, "تم نسخ العيّنة", Toast.LENGTH_SHORT).show(); }).setNegativeButton("إلغاء", null).create(); g.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE); g.show();
  }
  private void show(LinearLayout l) { ScrollView s = new ScrollView(this); s.setFillViewport(true); s.addView(l); setContentView(s); }
  private void row(TableLayout g, int bg, boolean head, String... c) { TableRow r = new TableRow(this); r.setBackgroundColor(bg); int p = (int) (5 * d); for (String s : c) { TextView v = new TextView(this); v.setText(s); v.setTextSize(12); v.setTextColor(s.equals("؟") ? 0xffb91c1c : 0xff0f172a); v.setPadding(p, p, p, p); if (head) v.setTypeface(null, android.graphics.Typeface.BOLD); r.addView(v); } g.addView(r); }
  private void line(LinearLayout l, String t, int c) { TextView v = new TextView(this); v.setText(t); v.setTextSize(12.5f); v.setTextColor(c); v.setPadding(0, (int) (3 * d), 0, (int) (3 * d)); l.addView(v); }
  private void warn(LinearLayout l, String t) { TextView v = text(l, "⚠ " + t, 14, 0xff92400e, false); int p = (int) (8 * d); v.setBackgroundColor(0xfffef3c7); v.setPadding(p, p, p, p); }
  private Button btn(String t, Runnable go) { Button b = new Button(this); b.setText(t); b.setAllCaps(false); b.setTextSize(16); b.setMinHeight((int) (52 * d)); b.setOnClickListener(v -> go.run()); return b; }
  private TextView text(LinearLayout l, String t, float sp, int c, boolean bold) { TextView v = new TextView(this); v.setText(t); v.setTextSize(sp); v.setTextColor(c); v.setPadding(0, (int) (10 * d), 0, (int) (4 * d)); if (bold) v.setTypeface(null, android.graphics.Typeface.BOLD); l.addView(v); return v; }
}
