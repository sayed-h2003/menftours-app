package com.menftours.smartphone;

import android.content.Intent; import android.inputmethodservice.InputMethodService; import android.view.*; import android.view.inputmethod.*; import android.widget.*;

/** (0.1.11) كيبورد احتياطي لو تطبيق البنك ما قبلش الملء التلقائي: زرار يكتب اسم المستخدم وزرار يكتب كلمة المرور، في تطبيق البنك المختار بس. */
public class Keys extends InputMethodService {
  @Override public View onCreateInputView() { return view(getCurrentInputEditorInfo()); }
  @Override public void onStartInputView(EditorInfo i, boolean again) { super.onStartInputView(i, again); setInputView(view(i)); }
  @Override public boolean onEvaluateFullscreenMode() { return false; }
  private View view(EditorInfo i) {
    float d = getResources().getDisplayMetrics().density; int p = (int) (10 * d); LinearLayout l = new LinearLayout(this); l.setOrientation(LinearLayout.VERTICAL); l.setLayoutDirection(View.LAYOUT_DIRECTION_RTL); l.setBackgroundColor(0xffe2e8f0); l.setPadding(p, p, p, (int) (28 * d));
    boolean ok = i != null && i.packageName != null && Bl.ours(this, i.packageName); Bl.One o = ok ? Bl.pick() : null; TextView t = new TextView(this); t.setTextSize(17); t.setTextColor(0xff0f172a); t.setGravity(Gravity.CENTER); t.setPadding(p, p, p, p); t.setText(!ok ? "هذا الكيبورد لتطبيق البنك فقط" : o == null ? "اختر الشركة أولاً" : "🏦 " + o.n); l.addView(t);
    if (o != null) { LinearLayout r = new LinearLayout(this); r.addView(btn("اسم المستخدم", d, () -> put(false))); r.addView(btn("كلمة المرور", d, () -> put(true))); l.addView(r); }
    else if (ok) l.addView(btn("اختيار الشركة", d, () -> startActivity(new Intent(this, Bank.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))), new LinearLayout.LayoutParams(-1, -2));
    l.addView(btn("⌨️ الكيبورد العادي", d, () -> { if (!switchToPreviousInputMethod()) ((InputMethodManager) getSystemService(INPUT_METHOD_SERVICE)).showInputMethodPicker(); }), new LinearLayout.LayoutParams(-1, -2)); return l;
  }
  private void put(boolean pass) {   // بيتأكد من التطبيق والشركة تاني وقت الضغط
    EditorInfo i = getCurrentInputEditorInfo(); InputConnection c = getCurrentInputConnection(); Bl.One o = Bl.pick(); if (i == null || c == null || o == null || !Bl.ours(this, i.packageName)) { setInputView(view(i)); return; }
    c.beginBatchEdit(); c.performContextMenuAction(android.R.id.selectAll); c.commitText(pass ? o.p : o.u, 1); c.endBatchEdit();
  }
  private Button btn(String t, float d, Runnable go) { Button b = new Button(this); b.setText(t); b.setAllCaps(false); b.setTextSize(17); b.setMinHeight((int) (54 * d)); b.setLayoutParams(new LinearLayout.LayoutParams(0, -2, 1)); b.setOnClickListener(v -> go.run()); return b; }
}
