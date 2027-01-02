package com.menftours.smartphone;

import android.accessibilityservice.*; import android.content.*; import android.graphics.*; import android.graphics.drawable.GradientDrawable; import android.os.*; import android.provider.Settings; import android.text.InputType; import android.view.*; import android.view.accessibility.*; import android.widget.*;
import java.time.LocalDate; import java.util.List;

/** (0.1.13 تجريبي) قراءة كشف الحساب من شاشة تطبيق البنك المختار بس، ولما المستخدم يضغط «اقرأ الشاشة» بس.
 *  (0.1.16) «اقرأ الكشف كله» بطلب المالك 31/12: تمرير القايمة لتحت بس (سحبة رأسية جوه حدود القايمة) لحد آخرها، وبيقف مع أي لمسة أو خروج من تطبيق البنك.
 *  ما فيش أي ضغط على زرار أو كتابة أو لقطة شاشة، وما بنسمعش غير «شاشة اتفتحت» من تطبيق البنك (packageNames). خانات الكتابة وكلمة المرور ما بتتقريش أصلاً.
 *  (0.1.18) بطلب المالك 2/1/2027: القراءة بتبدأ لوحدها لما صفحة فيها 3 معاملات أو أكتر (ومن غير خانة كلمة مرور) تفضل قدام فحصين ورا بعض — الإيقاف: إعداد read_auto.
 *  ولو السحبة ما حرّكتش القايمة: سحبة أبطأ من غير تثبيت ⇒ أمر «مرّر للأمام» بتاع أندرويد ⇒ بعدها بس نعتبر الكشف خلص. وسبب التوقف بيتسجّل في أول «شكل الشاشة» (من غير أي نص من الكشف).
 *  اللي اتقرا في الذاكرة بس: ما بيتكتبش في ملف ولا سجل ولا بيتبعت، وبيتمسح مع قفل الشاشة أو إيقاف الإذن. */
public class Read extends AccessibilityService {
  static final String NONE = "com.menftours.smartphone.none";   // null = كل التطبيقات ⇒ حزمة وهمية لحد ما يتحدد تطبيق البنك
  static Read me; private static Stmt.Acc acc; private static String shape = ""; static org.json.JSONObject out; static long outAt;   // «إرسال للبرنامج»: مستني الصفحة تستلم
  static Stmt.Acc acc() { return acc; } static String shape() { return diag.isEmpty() || shape.isEmpty() ? shape : diag + "\n" + shape; } private static String diag = "";
  static boolean autoOn(Context c) { return c.getSharedPreferences("read", 0).getBoolean("read_auto", true); }
  static void clear() { acc = null; shape = ""; diag = ""; if (me != null) { me.gen++; if (me.auto) me.stop(null, false); me.label(); } }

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
  private int hits, probes; private long probeAt, stopAt;   // قراءة قديمة واقفة من أكتر من 10 دقايق ما بتمنعش بداية جديدة private boolean probe, ran, byAuto, edits;
  private void tick() { h.removeCallbacks(tick); boolean f = front() != null; if (f) show(); else { hide(); ran = false; hits = probes = 0; }
    if (f && !auto && !busy && !ran && (acc == null || SystemClock.elapsedRealtime() - stopAt > 600000) && SystemClock.elapsedRealtime() >= probeAt && autoOn(this)) { probeAt = SystemClock.elapsedRealtime() + (probes++ < 25 ? 2200 : 6000); probe = true; read(); } if (f || SystemClock.elapsedRealtime() < until) h.postDelayed(tick, f ? 600 : 300); }
  private AccessibilityWindowInfo front() { if (win < 0) return null; for (AccessibilityWindowInfo w : getWindows()) if (w.getId() == win && w.getType() == AccessibilityWindowInfo.TYPE_APPLICATION && (w.isFocused() || w.isActive())) return w; return null; }

  // ───── القراءة
  private int seen; private long dead; private boolean part;
  void read() {
    if (busy) return; AccessibilityWindowInfo w = front(); if (w == null) { hide(); return; } busy = true; int g = gen; label();
    new Thread(() -> {
      Stmt.Node n = null; seen = 0; part = false; edits = false; dead = SystemClock.elapsedRealtime() + 6000;
      try { if (Build.VERSION.SDK_INT >= 33) clearCache(); AccessibilityNodeInfo r = w.getRoot(); if (r != null && Build.VERSION.SDK_INT < 33) r.refresh();   // أندرويد بيحتفظ بنسخة قديمة من الشاشة، وإحنا مش بنسمع لحدث التمرير ⇒ لازم نطلب الحالي
        String p = r == null || r.getPackageName() == null ? "" : r.getPackageName().toString(); if (Bl.ours(this, p)) n = walk(r, p, 0); } catch (RuntimeException e) { n = null; }
      Stmt.Node o = n; h.post(() -> { busy = false; if (g == gen && me == this) done(o); else label(); });
    }).start();
  }
  /** خانة كتابة أو كلمة مرور أو شاشة تطبيق تاني ⇒ تتساب بكل اللي جواها قبل ما نلمس نصها */
  private Stmt.Node walk(AccessibilityNodeInfo n, String pkg, int d) {
    if (n == null) return null; if (++seen > 5000 || d > 70 || SystemClock.elapsedRealtime() > dead) { part = true; return null; }
    String c = n.getClassName() == null ? "" : n.getClassName().toString(); if (n.isVisibleToUser() && n.isPassword()) edits = true;   // شاشة فيها كلمة مرور ⇒ مفيش بداية تلقائية
    if (n.isPassword() || n.isEditable() || n.getInputType() != InputType.TYPE_NULL || c.endsWith("EditText") || !n.isVisibleToUser() || n.getPackageName() == null || !pkg.contentEquals(n.getPackageName())) return null;
    Stmt.Node o = new Stmt.Node(); Rect r = new Rect(); n.getBoundsInScreen(r); o.cls = c; o.l = r.left; o.t = r.top; o.r = r.right; o.b = r.bottom; o.scroll = n.isScrollable();
    for (int i = 0, k = n.getChildCount(); i < k; i++) { AccessibilityNodeInfo q = n.getChild(i); if (q != null && Build.VERSION.SDK_INT < 33 && !q.refresh()) continue; Stmt.Node x = walk(q, pkg, d + 1); if (x != null) o.kids.add(x); }
    CharSequence t = n.getText(); if ((t == null || t.length() == 0) && !texts(o)) t = n.getContentDescription(); if (t != null && t.length() > 0) o.text = t.length() > 600 ? t.toString().substring(0, 600) : t.toString(); return o;
  }
  private static boolean texts(Stmt.Node n) { for (Stmt.Node k : n.kids) if (k.text != null || texts(k)) return true; return false; }
  private void done(Stmt.Node n) {
    if (probe) { probe = false; label(); if (auto) return; int k = 0; if (n != null && !edits && !part) { Stmt.Acc t = new Stmt.Acc(LocalDate.now()); t.add(n); k = t.tx().size(); }
      hits = k >= 3 ? hits + 1 : 0; if (hits >= 2 && front() != null) { hits = 0; begin(true); say("بدأت قراءة الكشف تلقائياً — أي لمسة توقفها"); } return; }
    if (auto && n == null) { stop("تعذّرت قراءة هذه الشاشة", false); return; }
    if (n == null) { label(); say("تعذّرت قراءة هذه الشاشة"); return; } if (acc != null && acc.size() > 3000) { label(); if (auto) { stop("الكشف طويل: تمت قراءة جزء منه", true); return; } say("القراءة طويلة: راجعها ثم امسحها قبل المتابعة"); return; }
    if (acc == null) acc = new Stmt.Acc(LocalDate.now()); int r = acc.add(n); shape = Stmt.sample(n); label(); if (auto) { next(r); return; }
    say(r == Stmt.EMPTY ? "لا توجد نصوص يمكن قراءتها في هذه الشاشة" : part ? "الشاشة طويلة ولم تُقرأ كاملة" : r == Stmt.SAME ? "لا سطور جديدة. مرّر الكشف ثم اضغط مرة أخرى" : r == Stmt.GAP ? "لا يوجد سطر مشترك مع القراءة السابقة. مرّر نصف شاشة تقريباً في كل مرة" : "تمت القراءة. مرّر الكشف ثم اضغط مرة أخرى");
  }
  // ───── الكشف كله: قراءة ⇒ سحبة ثلث القايمة وتثبيت (من غير اندفاع) ⇒ قراءة … لحد ما مفيش جديد 3 مرات
  boolean auto; private boolean gest;   // gest = السحبة بتاعتنا شغالة
  private int same, pages; private long t0; private static final int MAX = 500; private static final long LONG = 12 * 60_000L;
  void all() { if (auto) { stop("توقفت القراءة", true); return; } if (busy) return; if (front() == null) { hide(); return; } begin(false); }
  private int cancels, mode; private boolean simple; private String used = "";
  private void begin(boolean by) { clear(); auto = true; ran = true; byAuto = by; gest = simple = false; same = pages = cancels = 0; used = ""; t0 = SystemClock.elapsedRealtime(); awake(true); read(); if (!busy) stop("تعذّرت قراءة هذه الشاشة", false); }
  /** لمسة المستخدم: لو القراءة بدأت لوحدها ولسه في أول صفحة ⇒ من غير فتح المراجعة (غالباً كان بيتنقّل) */
  private void touched() { boolean early = byAuto && pages <= 1; stop("توقفت القراءة", !early); if (early) clear(); }
  private void stop(String why, boolean open) { if (!auto) return; if (BuildConfig.DEBUG) android.util.Log.i("SMPhone", "auto stop " + gest); auto = false; stopAt = SystemClock.elapsedRealtime(); awake(false); if (why != null) diag = "stop=" + why + " | pages=" + pages + " same=" + same + " modes=" + used + " cancels=" + cancels + " list=" + (acc == null ? "-" : acc.top + ".." + acc.bot) + " lines=" + (acc == null ? 0 : acc.size()) + " gaps=" + (acc == null ? 0 : acc.gaps) + " auto=" + byAuto + " sdk=" + Build.VERSION.SDK_INT; label(); if (why != null) say(why); if (open && acc != null && acc.size() > 0) review(); }
  private void next(int r) {
    if (pages == 0 && (acc == null || acc.tx().isEmpty())) { stop("افتح صفحة كشف الحساب أولاً", false); clear(); return; }
    if (r == Stmt.GAP) { stop("توقفت القراءة: القائمة تحركت بسرعة", true); return; } if (part) { stop("الشاشة طويلة ولم تُقرأ كاملة", true); return; }
    same = r == Stmt.SAME || r == Stmt.EMPTY ? same + 1 : 0; if (same >= 4) { stop("تمت قراءة الكشف حتى آخره", true); return; } if (++pages > MAX || SystemClock.elapsedRealtime() - t0 > LONG) { stop("الكشف طويل: تمت قراءة جزء منه", true); return; }
    int g = gen; h.postDelayed(() -> { if (auto && g == gen) scroll(); }, same > 0 ? 900 : 60);
  }
  private void scroll() {
    AccessibilityWindowInfo w = front(); if (w == null) { stop("توقفت القراءة: خرجت من تطبيق البنك", false); return; } int H = acc.bot - acc.top, W = getResources().getDisplayMetrics().widthPixels; if (H < 300) { stop("لم أجد قائمة يمكن تمريرها", true); return; }
    float x = W * .72f, y = acc.top + H * .75f, z = y - H * .33f; if (box != null && x >= at.x - 20 && x <= at.x + box.getWidth() + 20) x = W * .28f; Path p = new Path(), q = new Path(); p.moveTo(x, y); p.lineTo(x, z); q.moveTo(x, z); q.lineTo(x, z - 1); int g = gen;
    mode = same >= 2 ? 2 : same == 1 || simple ? 1 : 0; if (used.length() < 60) used += mode;
    if (mode == 2) { if (forward(w)) { h.postDelayed(() -> { if (auto && g == gen) read(); }, 700); return; } mode = 1; }
    if (mode == 1) {   // سحبة واحدة أبطأ ومسافتها أكبر شوية، من غير تثبيت (أجهزة بتلغي السحبة المتصلة أو تطبيقات ما بتتحركش بيها)
      Path s = new Path(); float z1 = y - H * .42f; s.moveTo(x, y); s.lineTo(x, z1); gest = true;
      boolean ok1 = dispatchGesture(new GestureDescription.Builder().addStroke(new GestureDescription.StrokeDescription(s, 0, 950)).build(), new GestureResultCallback() {
        @Override public void onCancelled(GestureDescription d) { gest = false; if (g == gen) touched(); }
        @Override public void onCompleted(GestureDescription d) { gest = false; h.postDelayed(() -> { if (!auto || g != gen) return; if (front() == null) { stop("توقفت القراءة: خرجت من تطبيق البنك", false); return; } read(); }, 750); } }, h);
      if (!ok1) stop("لم يسمح أندرويد بالتمرير: أوقف الإذن ثم فعّله من جديد", true); return; }
    gest = true; GestureDescription.StrokeDescription a = new GestureDescription.StrokeDescription(p, 0, 380, true); boolean ok = dispatchGesture(new GestureDescription.Builder().addStroke(a).build(), new GestureResultCallback() {
      @Override public void onCancelled(GestureDescription d) { if (g == gen) again(g); }
      @Override public void onCompleted(GestureDescription d) { if (!auto || g != gen) return; dispatchGesture(new GestureDescription.Builder().addStroke(a.continueStroke(q, 0, 160, false)).build(), new GestureResultCallback() {   // تثبيت الإصبع ⇒ سرعة صفر
          @Override public void onCancelled(GestureDescription d) { if (g == gen) again(g); }
          @Override public void onCompleted(GestureDescription d) { gest = false; h.postDelayed(() -> { if (!auto || g != gen) return; if (front() == null) { stop("توقفت القراءة: خرجت من تطبيق البنك", false); return; } read(); }, 380); } }, h); }
    }, h); if (!ok) stop("لم يسمح أندرويد بالتمرير: أوقف الإذن ثم فعّله من جديد", true);
  }
  /** السحبة المتصلة اتلغت: أول مرة ⇒ نجرّب السحبة البسيطة (أجهزة بتلغيها من غير لمسة). تاني مرة ⇒ لمسة مستخدم ⇒ وقوف */
  private void again(int g) { gest = false; if (!auto) return; if (++cancels > 1) { touched(); return; } simple = true; h.postDelayed(() -> { if (auto && g == gen) scroll(); }, 350); }
  /** أمر التمرير بتاع أندرويد على أكبر قايمة معلنة في شاشة البنك (لو موجودة) */
  private boolean forward(AccessibilityWindowInfo w) { try { AccessibilityNodeInfo r = w.getRoot(); if (r == null) return false; AccessibilityNodeInfo[] best = {null}; long[] area = {0}; big(r, 0, best, area); return best[0] != null && best[0].performAction(AccessibilityNodeInfo.ACTION_SCROLL_FORWARD); } catch (RuntimeException e) { return false; } }
  private void big(AccessibilityNodeInfo n, int d, AccessibilityNodeInfo[] best, long[] area) { if (n == null || d > 40 || !n.isVisibleToUser()) return; if (n.isScrollable()) { Rect r = new Rect(); n.getBoundsInScreen(r); long a = (long) r.width() * r.height(); if (r.height() > r.width() / 2 && a > area[0]) { area[0] = a; best[0] = n; } } for (int i = 0; i < n.getChildCount() && i < 200; i++) big(n.getChild(i), d + 1, best, area); }
  private void awake(boolean on) { if (at == null) return; int f = WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON; at.flags = on ? at.flags | f : at.flags & ~f; if (box != null) try { getSystemService(WindowManager.class).updateViewLayout(box, at); } catch (RuntimeException e) { /* */ } }
  private void review() { startActivity(new Intent(this, Review.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP)); }
  private void say(String t) { Toast.makeText(this, t, Toast.LENGTH_SHORT).show(); }

  // ───── الزرار العايم
  LinearLayout box; Button all, read, view; private WindowManager.LayoutParams at;
  private void show() {
    if (box != null) return; float d = getResources().getDisplayMetrics().density; box = new LinearLayout(this); box.setOrientation(LinearLayout.VERTICAL); GradientDrawable g = new GradientDrawable(); g.setColor(0xf01e3d59); g.setCornerRadius(14 * d); box.setBackground(g); int p = (int) (4 * d); box.setPadding(p, p, p, p);
    all = btn(d); all.setTypeface(null, android.graphics.Typeface.BOLD); all.setOnClickListener(v -> all()); drag(all, d); box.addView(all); read = btn(d); view = btn(d); view.setOnClickListener(v -> review()); box.addView(read); box.addView(view); read.setOnClickListener(v -> read()); drag(read, d); drag(view, d);
    if (at == null) { at = new WindowManager.LayoutParams(-2, -2, WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY, WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL | WindowManager.LayoutParams.FLAG_WATCH_OUTSIDE_TOUCH, PixelFormat.TRANSLUCENT); at.gravity = Gravity.TOP | Gravity.LEFT; at.x = (int) (8 * d); at.y = getResources().getDisplayMetrics().heightPixels * 2 / 5; at.setTitle("smp-read"); }
    box.setOnTouchListener((v, e) -> { if (e.getAction() == MotionEvent.ACTION_OUTSIDE && auto && BuildConfig.DEBUG) android.util.Log.i("SMPhone", "auto outside " + gest); if (e.getAction() == MotionEvent.ACTION_OUTSIDE && auto && !gest) touched(); return false; });   // لمسة بين سحبتين (وقت السحبة نفسها أندرويد بيلغيها ⇒ onCancelled)
    label(); try { getSystemService(WindowManager.class).addView(box, at); } catch (RuntimeException e) { box = null; }
  }
  void hide() { if (box == null) return; try { getSystemService(WindowManager.class).removeViewImmediate(box); } catch (RuntimeException e) { /* */ } box = null; }
  private void label() { if (box == null) return; int n = acc == null ? 0 : acc.size(); all.setText(auto ? "⏹ إيقاف · " + n + " سطر" : "📖 اقرأ الكشف كله"); read.setVisibility(auto ? View.GONE : View.VISIBLE); read.setText(busy && !probe ? "جارٍ القراءة…" : "📖 اقرأ الشاشة"); view.setText(n + " سطر · ✔ مراجعة"); view.setVisibility(n > 0 && !auto ? View.VISIBLE : View.GONE); }
  private Button btn(float d) { Button b = new Button(this); b.setAllCaps(false); b.setTextSize(14); b.setTextColor(0xffffffff); b.setBackgroundColor(0); b.setMinHeight((int) (48 * d)); b.setPadding((int) (12 * d), 0, (int) (12 * d), 0); return b; }
  /** يتسحب من مكانه لو مغطي على حاجة */
  private void drag(View v, float d) { float[] s = new float[4]; boolean[] m = {false}; v.setOnTouchListener((w, e) -> { if (e.getAction() == MotionEvent.ACTION_DOWN) { s[0] = e.getRawX(); s[1] = e.getRawY(); s[2] = at.x; s[3] = at.y; m[0] = false; } else if (e.getAction() == MotionEvent.ACTION_MOVE) { float x = e.getRawX() - s[0], y = e.getRawY() - s[1]; if (m[0] || Math.hypot(x, y) > 12 * d) { m[0] = true; w.setPressed(false); at.x = Math.max(0, (int) (s[2] + x)); at.y = Math.max(0, (int) (s[3] + y)); if (box != null) getSystemService(WindowManager.class).updateViewLayout(box, at); return true; } } else if (e.getAction() == MotionEvent.ACTION_UP && m[0]) { w.cancelPendingInputEvents(); w.setPressed(false); return true; } return false; }); }
}
