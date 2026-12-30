package com.test.fakebank;
import android.app.Activity; import android.os.Bundle; import android.text.InputType; import android.view.inputmethod.EditorInfo; import android.widget.*;
/** خانتين دخول + زرار «state» بيكتب اللي وصل (طول كلمة السر بس). clicks = عدد مرات الدخول («LOGIN» أو أمر الإدخال من خانة كلمة السر) */
public class Main extends Activity {
  int clicks;
  @Override protected void onCreate(Bundle b) {
    super.onCreate(b); LinearLayout l = new LinearLayout(this); l.setOrientation(LinearLayout.VERTICAL); l.setPadding(40, 300, 40, 40);
    EditText u = new EditText(this), p = new EditText(this); u.setHint("UserBox"); u.setSingleLine(true); p.setHint("PassBox"); p.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD); p.setImeOptions(EditorInfo.IME_ACTION_DONE); p.setOnEditorActionListener((v, a, e) -> { if (a != EditorInfo.IME_ACTION_DONE) return false; clicks++; return true; }); l.addView(u); l.addView(p);
    TextView t = new TextView(this); t.setText("state:"); Button go = new Button(this), st = new Button(this); go.setText("LOGIN"); st.setText("SHOW"); go.setOnClickListener(v -> clicks++); st.setOnClickListener(v -> t.setText("state:" + u.getText() + "|" + Integer.toHexString(p.getText().toString().hashCode()) + "|" + clicks)); l.addView(go); l.addView(st); l.addView(t); setContentView(l);
  }
}
