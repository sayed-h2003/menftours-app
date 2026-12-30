package com.menftours.smartphone;

import android.content.Intent;  import android.os.SystemClock; import android.text.InputType; import android.inputmethodservice.InputMethodService; import android.view.*; import android.view.inputmethod.*; import android.widget.*;

/** (0.1.11) كيبورد «دخول البنك» لتطبيق البنك المختار بس: زرار واحد يكتب اسم المستخدم وبعده كلمة المرور، وبيرجّع الكيبورد العادي لوحده. أي تطبيق تاني ⇒ الكيبورد العادي فوراً. الضغط على «دخول» دايماً من المستخدم. */
public class Keys extends InputMethodService {
  @Override public View onCreateInputView() { return view(getCurrentInputEditorInfo()); }
  @Override public void onStartInputView(EditorInfo i, boolean again) { super.onStartInputView(i, again); boolean ok = i != null && i.packageName != null && Bl.ours(this, i.packageName);
    if (!ok) { armed = 0; if (i != null && i.inputType != 0 && switchToPreviousInputMethod()) return; }   // من غير خانة كتابة (التنقل بين الشاشات) ⇒ ما يرجّعش بدري
    setInputView(view(i)); if (ok && pass(i) && SystemClock.elapsedRealtime() < armed && who != null && who == Bl.pick()) put(true);
  }
  private long armed; private Bl.One who;   // «املأ البيانات» كتب اسم المستخدم ⇒ كلمة المرور تتكتب أول ما خانتها تتفتح (دقيقة بالكتير)
  private static boolean pass(EditorInfo i) { int k = i.inputType & InputType.TYPE_MASK_CLASS, v = i.inputType & InputType.TYPE_MASK_VARIATION; return k == InputType.TYPE_CLASS_TEXT && (v == InputType.TYPE_TEXT_VARIATION_PASSWORD || v == InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD || v == InputType.TYPE_TEXT_VARIATION_WEB_PASSWORD) || k == InputType.TYPE_CLASS_NUMBER && v == InputType.TYPE_NUMBER_VARIATION_PASSWORD; }
  private void fill() { EditorInfo i = getCurrentInputEditorInfo(); if (i == null) return; if (pass(i)) { put(true); return; } put(false); who = Bl.pick(); armed = SystemClock.elapsedRealtime() + 60_000L; InputConnection c = getCurrentInputConnection(); if (c != null && (i.imeOptions & EditorInfo.IME_MASK_ACTION) == EditorInfo.IME_ACTION_NEXT) c.performEditorAction(EditorInfo.IME_ACTION_NEXT); }
  @Override public boolean onEvaluateFullscreenMode() { return false; }
  private View view(EditorInfo i) {
    float d = getResources().getDisplayMetrics().density; int p = (int) (10 * d); LinearLayout l = new LinearLayout(this); l.setOrientation(LinearLayout.VERTICAL); l.setLayoutDirection(View.LAYOUT_DIRECTION_RTL); l.setBackgroundColor(0xffe2e8f0); l.setPadding(p, p, p, (int) (28 * d));
    boolean ok = i != null && i.packageName != null && Bl.ours(this, i.packageName); Bl.One o = ok ? Bl.pick() : null; TextView t = new TextView(this); t.setTextSize(17); t.setTextColor(0xff0f172a); t.setGravity(Gravity.CENTER); t.setPadding(p, p, p, p); t.setText(!ok ? "هذا الكيبورد لتطبيق البنك فقط" : o == null ? "اختر الشركة أولاً" : "🏦 " + o.n); l.addView(t);
    if (o != null) { l.addView(btn("املأ البيانات", d, this::fill), new LinearLayout.LayoutParams(-1, -2)); LinearLayout r = new LinearLayout(this); r.addView(btn("اسم المستخدم", d, () -> put(false))); r.addView(btn("كلمة المرور", d, () -> put(true))); l.addView(r); }
    else if (ok) l.addView(btn("اختيار الشركة", d, () -> startActivity(new Intent(this, Bank.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))), new LinearLayout.LayoutParams(-1, -2));
    l.addView(btn("⌨️ الكيبورد العادي", d, () -> { if (!switchToPreviousInputMethod()) ((InputMethodManager) getSystemService(INPUT_METHOD_SERVICE)).showInputMethodPicker(); }), new LinearLayout.LayoutParams(-1, -2)); return l;
  }
  private void put(boolean pass) {   // بيتأكد من التطبيق والشركة تاني وقت الضغط
    EditorInfo i = getCurrentInputEditorInfo(); InputConnection c = getCurrentInputConnection(); Bl.One o = Bl.pick(); if (i == null || c == null || o == null || !Bl.ours(this, i.packageName)) { setInputView(view(i)); return; }
    if (pass && !pass(i)) { Toast.makeText(this, "المس خانة كلمة المرور أولاً", Toast.LENGTH_LONG).show(); return; }   // كلمة المرور ما بتتكتبش في خانة ظاهرة
    c.beginBatchEdit(); c.performContextMenuAction(android.R.id.selectAll); c.commitText(pass ? o.p : o.u, 1); c.endBatchEdit(); if (pass) { armed = 0; who = null; getWindow().getWindow().getDecorView().postDelayed(this::switchToPreviousInputMethod, 400); }
  }
  private Button btn(String t, float d, Runnable go) { Button b = new Button(this); b.setText(t); b.setAllCaps(false); b.setTextSize(17); b.setMinHeight((int) (54 * d)); b.setLayoutParams(new LinearLayout.LayoutParams(0, -2, 1)); b.setOnClickListener(v -> go.run()); return b; }
}
