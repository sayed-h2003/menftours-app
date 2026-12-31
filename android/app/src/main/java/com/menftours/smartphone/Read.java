package com.menftours.smartphone;

import android.accessibilityservice.*; import android.content.*; import android.graphics.*; import android.graphics.drawable.GradientDrawable; import android.os.*; import android.provider.Settings; import android.text.InputType; import android.view.*; import android.view.accessibility.*; import android.widget.*;
import java.time.LocalDate; import java.util.List;

/** (0.1.13 تجريبي) قراءة كشف الحساب من شاشة تطبيق البنك المختار بس، ولما المستخدم يضغط «اقرأ الشاشة» بس.
 *  قراءة نصوص وخلاص: ما فيش أي ضغط أو تمرير أو كتابة أو لقطة شاشة، وما بنسمعش غير «شاشة اتفتحت» من تطبيق البنك (packageNames). خانات الكتابة وكلمة المرور ما بتتقريش أصلاً.
 *  اللي اتقرا في الذاكرة بس: ما بيتكتبش في ملف ولا سجل ولا بيتبعت، وبيتمسح مع قفل الشاشة أو إيقاف الإذن. */
public class Read extends AccessibilityService {
  static final String NONE = "com.menftours.smartphone.none";   // null = كل التطبيقات ⇒ حزمة وهمية لحد ما يتحدد تطبيق البنك
  static Read me; private static Stmt.Acc acc; private static String shape = "";
  static Stmt.Acc acc() { return acc; } static String shape() { return shape; }
  static void clear() { acc = null; shape = ""; if (me != null) { me.gen++; me.label(); } }

  static boolean on(Context c) { String s = Settings.Secure.getString(c.getContentResolver(), Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES); if (s != null) for (String x : s.split(":")) { ComponentName n = ComponentName.unflattenFromString(x); if (n != null && n.equals(new ComponentName(c, Read.class))) return true; } return false; }
  /** تطبيق البنك اتغيّر ⇒ نسمع للجديد بس */
  static void sync() { clear(); if (me != null) me.scope(); }
  private void scope() { hide(); win = -1; AccessibilityServiceInfo i = getServiceInfo(); if (i == null) return; String a = Bl.app(this); i.packageNames = new String[]{!a.isEmpty() && Bl.ours(this, a) ? a : NONE}; setServiceInfo(i); }

  private final Handler h = new Handler(Looper.getMainLooper()); private int win = -1, gen; private long until; private boolean busy;
  private final BroadcastReceiver off = new BroadcastReceiver() { @Override public void onReceive(Context c, Intent i) { clear(); hide(); } };
  private boolean reg;
  @Override protected void onServiceConnected() { me = this; if (!reg) { reg = true; registerReceiver(off, new IntentFilter(Intent.ACTION_SCREEN_OFF)); } scope(); }
  private void end() { if (reg) { reg = false; unregisterReceiver(off); } h.removeCallbacksAndMessages(null); hide(); if (me == this) { clear(); me = null; } }
  @Override public boolean onUnbind(Intent i) { end(); return super.onUnbind(i); }
  @Override public void onDestroy() { end(); super.onDestroy(); }
  @Override public void onInterrupt() { }

  @Override public void onAccessibilityEvent(AccessibilityEvent e) {   // نوع واحد بس (typeWindowStateChanged)، ورقم الشاشة بس هو اللي بيتاخد منه
    if (e.getEventType() != AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED || e.getPackageName() == null || !Bl.ours(this, e.getPackageName().toString())) return;
    if (e.getWindowId() < 0) return; win = e.getWindowId(); until = SystemClock.elapsedRealtime() + 5000; h.removeCallbacks(tick); h.postDelayed(tick, 150);
  }
  /** الزرار يفضل ظاهر طول ما شاشة البنك هي اللي قدام. بنقارن رقم الشاشة بس، من غير ما نقرا أي حاجة من تطبيق تاني */
  private final Runnable tick = this::tick;
  private void tick() { h.removeCallbacks(tick); boolean f = front() != null; if (f) show(); else hide(); if (f || SystemClock.elapsedRealtime() < until) h.postDelayed(tick, f ? 600 : 300); }
  private AccessibilityWindowInfo front() { if (win < 0) return null; for (AccessibilityWindowInfo w : getWindows()) if (w.getId() == win && w.getType() == AccessibilityWindowInfo.TYPE_APPLICATION && (w.isFocused() || w.isActive())) return w; return null; }

  // ───── القراءة
  private int seen; private long dead; private boolean part;
  void read() {
    if (busy) return; AccessibilityWindowInfo w = front(); if (w == null) { hide(); return; } busy = true; int g = gen; label();
    new Thread(() -> {
      Stmt.Node n = null; seen = 0; part = false; dead = SystemClock.elapsedRealtime() + 6000;
      try { if (Build.VERSION.SDK_INT >= 33) clearCache(); AccessibilityNodeInfo r = w.getRoot(); if (r != null && Build.VERSION.SDK_INT < 33) r.refresh();   // أندرويد بيحتفظ بنسخة قديمة من الشاشة، وإحنا مش بنسمع لحدث التمرير ⇒ لازم نطلب الحالي
        String p = r == null || r.getPackageName() == null ? "" : r.getPackageName().toString(); if (Bl.ours(this, p)) n = walk(r, p, 0); } catch (RuntimeException e) { n = null; }
      Stmt.Node o = n; h.post(() -> { busy = false; if (g == gen && me == this) done(o); else label(); });
    }).start();
  }
  /** خانة كتابة أو كلمة مرور أو شاشة تطبيق تاني ⇒ تتساب بكل اللي جواها قبل ما نلمس نصها */
  private Stmt.Node walk(AccessibilityNodeInfo n, String pkg, int d) {
    if (n == null) return null; if (++seen > 5000 || d > 70 || SystemClock.elapsedRealtime() > dead) { part = true; return null; }
    String c = n.getClassName() == null ? "" : n.getClassName().toString(); if (n.isPassword() || n.isEditable() || n.getInputType() != InputType.TYPE_NULL || c.endsWith("EditText") || !n.isVisibleToUser() || n.getPackageName() == null || !pkg.contentEquals(n.getPackageName())) return null;
    Stmt.Node o = new Stmt.Node(); Rect r = new Rect(); n.getBoundsInScreen(r); o.cls = c; o.l = r.left; o.t = r.top; o.r = r.right; o.b = r.bottom; o.scroll = n.isScrollable();
    for (int i = 0, k = n.getChildCount(); i < k; i++) { AccessibilityNodeInfo q = n.getChild(i); if (q != null && Build.VERSION.SDK_INT < 33 && !q.refresh()) continue; Stmt.Node x = walk(q, pkg, d + 1); if (x != null) o.kids.add(x); }
    CharSequence t = n.getText(); if ((t == null || t.length() == 0) && !texts(o)) t = n.getContentDescription(); if (t != null && t.length() > 0) o.text = t.length() > 600 ? t.toString().substring(0, 600) : t.toString(); return o;
  }
  private static boolean texts(Stmt.Node n) { for (Stmt.Node k : n.kids) if (k.text != null || texts(k)) return true; return false; }
  private void done(Stmt.Node n) {
    if (n == null) { label(); say("تعذّرت قراءة هذه الشاشة"); return; } if (acc != null && acc.size() > 3000) { label(); say("القراءة طويلة: راجعها ثم امسحها قبل المتابعة"); return; }
    if (acc == null) acc = new Stmt.Acc(LocalDate.now()); int r = acc.add(n); shape = Stmt.sample(n); label();
    say(r == Stmt.EMPTY ? "لا توجد نصوص يمكن قراءتها في هذه الشاشة" : part ? "الشاشة طويلة ولم تُقرأ كاملة" : r == Stmt.SAME ? "لا سطور جديدة. مرّر الكشف ثم اضغط مرة أخرى" : r == Stmt.GAP ? "لا يوجد سطر مشترك مع القراءة السابقة. مرّر نصف شاشة تقريباً في كل مرة" : "تمت القراءة. مرّر الكشف ثم اضغط مرة أخرى");
  }
  private void say(String t) { Toast.makeText(this, t, Toast.LENGTH_SHORT).show(); }

  // ───── الزرار العايم
  LinearLayout box; Button read, view; private WindowManager.LayoutParams at;
  private void show() {
    if (box != null) return; float d = getResources().getDisplayMetrics().density; box = new LinearLayout(this); box.setOrientation(LinearLayout.VERTICAL); GradientDrawable g = new GradientDrawable(); g.setColor(0xf01e3d59); g.setCornerRadius(14 * d); box.setBackground(g); int p = (int) (4 * d); box.setPadding(p, p, p, p);
    read = btn(d); view = btn(d); view.setOnClickListener(v -> startActivity(new Intent(this, Review.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP))); box.addView(read); box.addView(view); read.setOnClickListener(v -> read()); drag(read, d); drag(view, d);
    if (at == null) { at = new WindowManager.LayoutParams(-2, -2, WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY, WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL, PixelFormat.TRANSLUCENT); at.gravity = Gravity.TOP | Gravity.LEFT; at.x = (int) (8 * d); at.y = getResources().getDisplayMetrics().heightPixels * 2 / 5; at.setTitle("smp-read"); }
    label(); try { getSystemService(WindowManager.class).addView(box, at); } catch (RuntimeException e) { box = null; }
  }
  void hide() { if (box == null) return; try { getSystemService(WindowManager.class).removeViewImmediate(box); } catch (RuntimeException e) { /* */ } box = null; }
  private void label() { if (box == null) return; read.setText(busy ? "جارٍ القراءة…" : "📖 اقرأ الشاشة"); int n = acc == null ? 0 : acc.size(); view.setText(n + " سطر · ✔ مراجعة"); view.setVisibility(n > 0 ? View.VISIBLE : View.GONE); }
  private Button btn(float d) { Button b = new Button(this); b.setAllCaps(false); b.setTextSize(14); b.setTextColor(0xffffffff); b.setBackgroundColor(0); b.setMinHeight((int) (48 * d)); b.setPadding((int) (12 * d), 0, (int) (12 * d), 0); return b; }
  /** يتسحب من مكانه لو مغطي على حاجة */
  private void drag(View v, float d) { float[] s = new float[4]; boolean[] m = {false}; v.setOnTouchListener((w, e) -> { if (e.getAction() == MotionEvent.ACTION_DOWN) { s[0] = e.getRawX(); s[1] = e.getRawY(); s[2] = at.x; s[3] = at.y; m[0] = false; } else if (e.getAction() == MotionEvent.ACTION_MOVE) { float x = e.getRawX() - s[0], y = e.getRawY() - s[1]; if (m[0] || Math.hypot(x, y) > 12 * d) { m[0] = true; w.setPressed(false); at.x = Math.max(0, (int) (s[2] + x)); at.y = Math.max(0, (int) (s[3] + y)); if (box != null) getSystemService(WindowManager.class).updateViewLayout(box, at); return true; } } else if (e.getAction() == MotionEvent.ACTION_UP && m[0]) { w.cancelPendingInputEvents(); w.setPressed(false); return true; } return false; }); }
}
