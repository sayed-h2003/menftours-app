package com.menftours.smartphone;

import android.app.*; import android.content.DialogInterface; import android.graphics.Color; import android.graphics.Typeface; import android.graphics.drawable.*; import android.text.InputType; import android.view.*; import android.view.inputmethod.EditorInfo; import android.webkit.*; import android.widget.*;

/** (0.1.7) شكل واحد لكل رسايل التطبيق: تنبيه وتأكيد وإدخال من البرنامج أو مسار، ورسايل التطبيق نفسه. بدل رسالة أندرويد اللي عنوانها about:srcdoc */
final class Msg {
  interface Cb { void on(boolean yes, String text); }
  static final int NAVY = 0xff1e3d59, RED = 0xffb91c1c;

  /** كل WebView: القديم بيتورّث منه */
  static class Chrome extends WebChromeClient {
    private final Activity a; private final String site;   // site = اسم موقع خارجي (مسار) ⇒ يظهر في العنوان علشان يبان إن الرسالة مش من برنامجنا
    Chrome(Activity a, String site) { this.a = a; this.site = site; }
    String t(String m, String ar, String en) { return site != null ? "رسالة من " + site : arab(m) ? ar : en; }
    @Override public boolean onJsAlert(WebView v, String u, String m, JsResult r) { boolean ar = arab(m); show(a, t(m, "تنبيه", "Notice"), m, null, ar ? "موافق" : "OK", null, false, (y, x) -> r.confirm()); return true; }
    @Override public boolean onJsConfirm(WebView v, String u, String m, JsResult r) { boolean ar = arab(m); show(a, t(m, "تأكيد", "Confirm"), m, null, ar ? "موافق" : "OK", ar ? "إلغاء" : "Cancel", danger(m), (y, x) -> { if (y) r.confirm(); else r.cancel(); }); return true; }
    @Override public boolean onJsPrompt(WebView v, String u, String m, String d, JsPromptResult r) { boolean ar = arab(m); show(a, t(m, "إدخال", "Input"), m, d == null ? "" : d, ar ? "موافق" : "OK", ar ? "إلغاء" : "Cancel", danger(m), (y, x) -> { if (y) r.confirm(x); else r.cancel(); }); return true; }
    @Override public boolean onJsBeforeUnload(WebView v, String u, String m, JsResult r) { show(a, site != null ? "رسالة من " + site : "مغادرة الشاشة؟", "قد تفقد أي تغييرات لم تُحفظ.", null, "مغادرة", "البقاء", true, (y, x) -> { if (y) r.confirm(); else r.cancel(); }); return true; }
  }
  static boolean arab(String m) { if (m == null || m.trim().isEmpty()) return true; for (int i = 0; i < m.length(); i++) { char c = m.charAt(i); if (c >= 0x0600 && c <= 0x06FF) return true; } return false; }
  static boolean danger(String m) { return m != null && java.util.regex.Pattern.compile("حذف|مسح|إلغاء|إفراغ|افراغ|⛔|\\b[Dd]elete\\b").matcher(m).find(); }

  /** no = null ⇒ زرار واحد · def = null ⇒ من غير خانة كتابة. الرد بيوصل مرة واحدة دايماً (رجوع/قفل الشاشة = إلغاء) علشان الصفحة ما تفضلش واقفة */
  static Dialog show(Activity a, String title, String msg, String def, String yes, String no, boolean red, Cb cb) {
    if (a.isFinishing() || a.isDestroyed()) { cb.on(false, null); return null; }
    float d = a.getResources().getDisplayMetrics().density; int col = red ? RED : NAVY; boolean ar = arab(title + msg); boolean[] done = {false};
    Dialog g = new Dialog(a); g.requestWindowFeature(Window.FEATURE_NO_TITLE); LinearLayout l = card(a, title, red, ar, d);
    if (msg != null && !msg.trim().isEmpty()) { TextView m = new TextView(a); m.setText(msg.trim()); m.setTextSize(15.5f); m.setTextColor(0xff1f2937); m.setLineSpacing(0, 1.3f); m.setTextDirection(View.TEXT_DIRECTION_FIRST_STRONG); m.setTextAlignment(View.TEXT_ALIGNMENT_VIEW_START); m.setTextIsSelectable(true); m.setPadding((int) (20 * d), (int) (14 * d), (int) (20 * d), (int) (6 * d)); ScrollView s = new ScrollView(a); s.addView(m); l.addView(s, new LinearLayout.LayoutParams(-1, -2, 1)); }
    EditText[] in = {null};
    if (def != null) {
      EditText e = in[0] = new EditText(a); boolean many = def.indexOf('\n') >= 0; e.setInputType(InputType.TYPE_CLASS_TEXT | (many ? InputType.TYPE_TEXT_FLAG_MULTI_LINE : 0)); if (many) e.setMaxLines(6); else { e.setSingleLine(true); e.setImeOptions(EditorInfo.IME_ACTION_DONE); }
      e.setText(def); e.setSelectAllOnFocus(!many); e.setTextSize(17); e.setTextColor(0xff0f172a); e.setTextDirection(View.TEXT_DIRECTION_FIRST_STRONG); e.setTextAlignment(View.TEXT_ALIGNMENT_VIEW_START); e.setBackground(box(0xffffffff, 0xff94a3b8, 10 * d, d)); e.setPadding((int) (12 * d), (int) (10 * d), (int) (12 * d), (int) (10 * d)); e.setMinHeight((int) (48 * d));
      e.setOnEditorActionListener((v, k, ev) -> { if (k != EditorInfo.IME_ACTION_DONE) return false; done[0] = true; g.dismiss(); cb.on(true, e.getText().toString()); return true; });
      LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(-1, -2); p.setMargins((int) (20 * d), (int) (8 * d), (int) (20 * d), 0); l.addView(e, p);
    }
    LinearLayout r = new LinearLayout(a); r.setPadding((int) (15 * d), (int) (14 * d), (int) (15 * d), (int) (16 * d)); r.addView(btn(a, yes, Color.WHITE, box(col, 0, 10 * d, d), d, () -> { done[0] = true; String x = in[0] == null ? null : in[0].getText().toString(); g.dismiss(); cb.on(true, x); }));
    if (no != null) r.addView(btn(a, no, 0xff334155, box(0xfff1f5f9, 0xffcbd5e1, 10 * d, d), d, g::dismiss)); l.addView(r, new LinearLayout.LayoutParams(-1, -2));
    g.setOnDismissListener((DialogInterface z) -> { if (!done[0]) { done[0] = true; cb.on(false, null); } }); g.setCanceledOnTouchOutside(false); open(g, l, d); if (in[0] != null) { in[0].requestFocus(); g.getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_STATE_VISIBLE | WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE); }
    return g;
  }
  /** شريط تقدّم التنزيل */
  static final class Bar { Dialog g; ProgressBar b; TextView t; void set(int p) { b.setProgress(p); t.setText(p + "%"); } void close() { try { g.dismiss(); } catch (Exception e) { /* الشاشة اتقفلت */ } } }
  static Bar bar(Activity a, String title) {
    float d = a.getResources().getDisplayMetrics().density; Bar x = new Bar(); x.g = new Dialog(a); x.g.requestWindowFeature(Window.FEATURE_NO_TITLE); LinearLayout l = card(a, title, false, true, d);
    x.b = new ProgressBar(a, null, android.R.attr.progressBarStyleHorizontal); x.b.setMax(100); x.b.setProgressTintList(android.content.res.ColorStateList.valueOf(NAVY)); LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(-1, (int) (24 * d)); p.setMargins((int) (20 * d), (int) (16 * d), (int) (20 * d), 0); l.addView(x.b, p);
    x.t = new TextView(a); x.t.setText("0%"); x.t.setGravity(Gravity.CENTER); x.t.setTextColor(0xff475569); x.t.setTextSize(15); x.t.setPadding(0, (int) (6 * d), 0, (int) (18 * d)); l.addView(x.t, new LinearLayout.LayoutParams(-1, -2)); x.g.setCancelable(false); open(x.g, l, d); return x;
  }

  private static LinearLayout card(Activity a, String title, boolean red, boolean ar, float d) {
    LinearLayout l = new LinearLayout(a); l.setOrientation(LinearLayout.VERTICAL); l.setLayoutDirection(ar ? View.LAYOUT_DIRECTION_RTL : View.LAYOUT_DIRECTION_LTR); l.setBackground(box(0xffffffff, 0, 16 * d, d)); l.setClipToOutline(true);
    TextView t = new TextView(a); t.setText(title); t.setTextSize(18); t.setTypeface(null, Typeface.BOLD); t.setTextColor(red ? RED : NAVY); t.setBackgroundColor(red ? 0xfffef2f2 : 0xffeff6ff); t.setTextAlignment(View.TEXT_ALIGNMENT_VIEW_START); t.setPadding((int) (20 * d), (int) (15 * d), (int) (20 * d), (int) (13 * d)); l.addView(t, new LinearLayout.LayoutParams(-1, -2)); return l;
  }
  private static GradientDrawable box(int fill, int line, float rad, float d) { GradientDrawable g = new GradientDrawable(); g.setColor(fill); g.setCornerRadius(rad); if (line != 0) g.setStroke(Math.max(1, (int) d), line); return g; }
  private static Button btn(Activity a, String t, int c, Drawable bg, float d, Runnable go) {
    Button b = new Button(a); b.setText(t); b.setAllCaps(false); b.setTextSize(16); b.setTypeface(null, Typeface.BOLD); b.setTextColor(c); b.setBackground(new RippleDrawable(android.content.res.ColorStateList.valueOf(0x33000000), bg, null)); b.setStateListAnimator(null); b.setMinHeight((int) (48 * d)); b.setOnClickListener(v -> go.run());
    LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(0, -2, 1); p.setMargins((int) (5 * d), 0, (int) (5 * d), 0); b.setLayoutParams(p); return b;
  }
  private static void open(Dialog g, View v, float d) {
    g.setContentView(v); Window w = g.getWindow(); w.setBackgroundDrawable(new ColorDrawable(0)); w.setDimAmount(.55f); w.addFlags(WindowManager.LayoutParams.FLAG_DIM_BEHIND); g.show(); w.setLayout(Math.min((int) (440 * d), v.getResources().getDisplayMetrics().widthPixels - (int) (32 * d)), -2);
  }
}
