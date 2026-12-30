package com.menftours.smartphone;

import android.content.Intent; import android.os.*; import android.text.InputType; import android.inputmethodservice.InputMethodService; import android.view.*; import android.view.inputmethod.*; import android.widget.*;

/** (0.1.11) كيبورد «دخول البنك» لتطبيق البنك المختار بس: زرار واحد يكتب اسم المستخدم وبعده كلمة المرور، وبيرجّع الكيبورد العادي لوحده. أي تطبيق تاني ⇒ الكيبورد العادي فوراً.
 *  (0.1.12) بعد اختيار الشركة من «دخول البنك» (والمفتاح شغال): اسم المستخدم ⇒ كلمة المرور ⇒ أمر الإدخال، مرة واحدة ومن غير أي إعادة (الحساب بيتقفل عند البنك). الزراير اليدوية ما بتدخلش لوحدها أبداً. */
public class Keys extends InputMethodService {
  @Override public View onCreateInputView() { return view(getCurrentInputEditorInfo()); }
  @Override public void onStartInputView(EditorInfo i, boolean again) { super.onStartInputView(i, again); boolean ok = i != null && i.packageName != null && Bl.ours(this, i.packageName);
    if (!ok) { stop(); if (i != null && i.inputType != 0) Bl.grant(); if (i != null && i.inputType != 0 && switchToPreviousInputMethod()) return; }   // من غير خانة كتابة (التنقل بين الشاشات) ⇒ ما يرجّعش بدري
    setInputView(view(i)); if (!ok) return;
    if (pass(i)) {
      boolean enter = go; go = false;   // بيتحرق قبل الكتابة والإدخال
      if (auto && !hidden(i)) return;
      if (SystemClock.elapsedRealtime() < armed && who != null && who == Bl.pick()) { if (enter) login(i.fieldId); else put(true); }
      else if (hidden(i) && Bl.grant() != null) put(true);   // كلمة المرور الأول: الاسم الظاهر ممكن يكون لشركة تانية ⇒ «دخول» من المستخدم
    } else if (auto) { if (i.fieldId != field) stop(); }   // راح لخانة تانية غير كلمة المرور ⇒ مش شاشة دخول
    else { Bl.One o = Bl.pick(); if (o != null && user(i, o.u) && Bl.grant() != null) name(i.fieldId, o); }
  }
  /** الدخول التلقائي: auto = اسم المستخدم اتكتب بالتصريح · go = اتأكدنا إنه اتكتب لوحده في الخانة ⇒ مسموح أمر إدخال واحد */
  private boolean auto, go; private int field; private final Handler h = new Handler(Looper.getMainLooper());
  private void stop() { armed = 0; who = null; auto = go = false; h.removeCallbacksAndMessages(null); }
  @Override public void onDestroy() { stop(); super.onDestroy(); }
  private static boolean hidden(EditorInfo i) { return pass(i) && !((i.inputType & InputType.TYPE_MASK_CLASS) == InputType.TYPE_CLASS_TEXT && (i.inputType & InputType.TYPE_MASK_VARIATION) == InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD); }   // «ظاهرة» بتتستخدم كتير لاسم المستخدم ⇒ مفيش كتابة تلقائية فيها
  private static boolean user(EditorInfo i, String u) { int k = i.inputType & InputType.TYPE_MASK_CLASS; return k == InputType.TYPE_CLASS_TEXT ? (i.inputType & InputType.TYPE_TEXT_FLAG_MULTI_LINE) == 0 : k == InputType.TYPE_CLASS_NUMBER && u.matches("[0-9]+"); }
  /** الخانة اللي لسه كاتبين فيها: فيها اللي كتبناه بس؟ (مقارنة فقط، من غير حفظ ولا سجل) */
  private static boolean only(InputConnection c, String v, boolean pass) { CharSequence a = c.getTextBeforeCursor(v.length() + 1, 0), b = c.getTextAfterCursor(1, 0); return a != null && b != null && b.length() == 0 && (pass ? a.length() == v.length() : v.equalsIgnoreCase(a.toString())); }
  private boolean same(int f, Bl.One o) { EditorInfo i = getCurrentInputEditorInfo(); return i != null && i.fieldId == f && getCurrentInputConnection() != null && o == Bl.pick() && Bl.ours(this, i.packageName); }
  private void name(int f, Bl.One o) {
    who = o; auto = true; go = false; field = f; armed = SystemClock.elapsedRealtime() + 60_000L; put(false);
    h.postDelayed(() -> { if (!same(f, o)) return; EditorInfo i = getCurrentInputEditorInfo(); if (pass(i)) return; InputConnection c = getCurrentInputConnection(); go = only(c, o.u, false); next(i, c); }, 300);
  }
  private void login(int f) {
    Bl.One o = who; auto = false; put(true, false);
    h.postDelayed(() -> {
      if (same(f, o) && hidden(getCurrentInputEditorInfo()) && only(getCurrentInputConnection(), o.p, true)) {
        int a = getCurrentInputEditorInfo().imeOptions & EditorInfo.IME_MASK_ACTION;
        if (a == EditorInfo.IME_ACTION_GO || a == EditorInfo.IME_ACTION_DONE || a == EditorInfo.IME_ACTION_SEND || a == EditorInfo.IME_ACTION_NEXT) getCurrentInputConnection().performEditorAction(a); else sendDownUpKeyEvents(KeyEvent.KEYCODE_ENTER);
      }
      h.postDelayed(this::switchToPreviousInputMethod, 500);
    }, 400);
  }
  private static void next(EditorInfo i, InputConnection c) { if (c != null && (i.imeOptions & EditorInfo.IME_MASK_ACTION) == EditorInfo.IME_ACTION_NEXT) c.performEditorAction(EditorInfo.IME_ACTION_NEXT); }
  private void hand(Runnable r) { stop(); Bl.grant(); r.run(); }   // أي ضغطة يدوية بتلغي التلقائي
  private long armed; private Bl.One who;   // «املأ البيانات» كتب اسم المستخدم ⇒ كلمة المرور تتكتب أول ما خانتها تتفتح (دقيقة بالكتير)
  private static boolean pass(EditorInfo i) { int k = i.inputType & InputType.TYPE_MASK_CLASS, v = i.inputType & InputType.TYPE_MASK_VARIATION; return k == InputType.TYPE_CLASS_TEXT && (v == InputType.TYPE_TEXT_VARIATION_PASSWORD || v == InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD || v == InputType.TYPE_TEXT_VARIATION_WEB_PASSWORD) || k == InputType.TYPE_CLASS_NUMBER && v == InputType.TYPE_NUMBER_VARIATION_PASSWORD; }
  private void fill() { EditorInfo i = getCurrentInputEditorInfo(); if (i == null) return; if (pass(i)) { put(true); return; } put(false); who = Bl.pick(); armed = SystemClock.elapsedRealtime() + 60_000L; next(i, getCurrentInputConnection()); }
  @Override public boolean onEvaluateFullscreenMode() { return false; }
  private View view(EditorInfo i) {
    float d = getResources().getDisplayMetrics().density; int p = (int) (10 * d); LinearLayout l = new LinearLayout(this); l.setOrientation(LinearLayout.VERTICAL); l.setLayoutDirection(View.LAYOUT_DIRECTION_RTL); l.setBackgroundColor(0xffe2e8f0); l.setPadding(p, p, p, (int) (28 * d));
    boolean ok = i != null && i.packageName != null && Bl.ours(this, i.packageName); Bl.One o = ok ? Bl.pick() : null; TextView t = new TextView(this); t.setTextSize(17); t.setTextColor(0xff0f172a); t.setGravity(Gravity.CENTER); t.setPadding(p, p, p, p); t.setText(!ok ? "هذا الكيبورد لتطبيق البنك فقط" : o == null ? "اختر الشركة أولاً" : "🏦 " + o.n); l.addView(t);
    if (o != null) { l.addView(btn("املأ البيانات", d, () -> hand(this::fill)), new LinearLayout.LayoutParams(-1, -2)); LinearLayout r = new LinearLayout(this); r.addView(btn("اسم المستخدم", d, () -> hand(() -> put(false)))); r.addView(btn("كلمة المرور", d, () -> hand(() -> put(true)))); l.addView(r); }
    else if (ok) l.addView(btn("اختيار الشركة", d, () -> startActivity(new Intent(this, Bank.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP))), new LinearLayout.LayoutParams(-1, -2));
    l.addView(btn("⌨️ الكيبورد العادي", d, () -> { if (!switchToPreviousInputMethod()) ((InputMethodManager) getSystemService(INPUT_METHOD_SERVICE)).showInputMethodPicker(); }), new LinearLayout.LayoutParams(-1, -2)); return l;
  }
  private void put(boolean pass) { put(pass, true); }
  private void put(boolean pass, boolean back) {   // بيتأكد من التطبيق والشركة تاني وقت الضغط
    EditorInfo i = getCurrentInputEditorInfo(); InputConnection c = getCurrentInputConnection(); Bl.One o = Bl.pick(); if (i == null || c == null || o == null || !Bl.ours(this, i.packageName)) { setInputView(view(i)); return; }
    if (pass && !pass(i)) { Toast.makeText(this, "المس خانة كلمة المرور أولاً", Toast.LENGTH_LONG).show(); return; }   // كلمة المرور ما بتتكتبش في خانة ظاهرة
    c.beginBatchEdit(); c.performContextMenuAction(android.R.id.selectAll); c.commitText(pass ? o.p : o.u, 1); c.endBatchEdit(); if (pass) { armed = 0; who = null; if (back) getWindow().getWindow().getDecorView().postDelayed(this::switchToPreviousInputMethod, 400); }
  }
  private Button btn(String t, float d, Runnable go) { Button b = new Button(this); b.setText(t); b.setAllCaps(false); b.setTextSize(17); b.setMinHeight((int) (54 * d)); b.setLayoutParams(new LinearLayout.LayoutParams(0, -2, 1)); b.setOnClickListener(v -> go.run()); return b; }
}
